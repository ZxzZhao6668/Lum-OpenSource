import { z } from "zod";
import { validateFields } from "@/lib/middleware";
import { registerLibTvMedia } from "@/utils/libtv/media";
import { Router } from "express";
import { execFile } from "node:child_process";
import { homedir } from "node:os";
import { join } from "node:path";
import { success, error } from "@/lib/responseFormat";
import { isLocalWorkspaceRequest } from "@/utils/workspace";

const executable = join(homedir(), ".libtv", process.platform === "win32" ? "libtv.exe" : "libtv");
let busy = false;
class PreviewError extends Error {
  constructor(readonly status: number, message: string) { super(message); }
}

function query(args: string[], timeout: number, signal: AbortSignal): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const child = execFile(executable, args, { cwd: homedir(), signal, timeout, windowsHide: true, maxBuffer: 4 * 1024 * 1024 }, (err, stdout, stderr) => {
      if (err) {
        if (err.code === "ENOENT") return reject(new PreviewError(503, "请在本机安装 LibTV 官方 CLI，然后重试。"));
        if (/401|AUTH_|未登录|not logged|log in|用户未授权|未授权登录/i.test(stderr + stdout)) return reject(new PreviewError(403, "请在本机 PowerShell 运行 & \"$HOME\\.libtv\\libtv.exe\" login web --open，在浏览器授权有权访问画布的账户，然后重新读取。"));
        if (/403|404|forbidden|not found|无权|不存在|无权限/i.test(stderr + stdout)) return reject(new PreviewError(403, "当前账户无法读取此画布。请检查分享权限，或在 LibTV 复制到我的画布后粘贴副本链接。"));
        return reject(new PreviewError(502, "LibTV CLI 读取失败，请检查网络、CLI 登录状态及画布访问权限。"));
      }
      try { resolve(JSON.parse(stdout)); } catch { reject(new PreviewError(502, "LibTV CLI 返回了无法识别的画布数据。")); }
    });
    child.stdin?.end();
  });
}

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
}
function parseCanvasLink(input: string): { id: string } | { message: string } {
  let url: URL;
  try { url = new URL(input); } catch { return { message: "请粘贴完整的 LibTV 画布链接。" }; }
  if (!["https://www.liblib.tv", "https://www.libtv.com"].includes(url.origin) || url.username || url.password)
    return { message: "请使用 www.libtv.com 或 www.liblib.tv 的 HTTPS 画布链接。" };
  if (!["/canvas", "/canvas/share"].includes(url.pathname))
    return { message: "请在 LibTV 打开具体画布，再复制画布或分享链接。" };
  const ids = url.searchParams.getAll("projectId");
  const id = ids[0];
  if (!id || ids.length !== 1 || !/^(?:[a-f\d]{32}|[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12})$/i.test(id))
    return { message: "链接中的画布编号（projectId）缺失、重复或不完整，请重新复制完整分享链接。" };
  return { id };
}

export default Router().post("/", validateFields({ url: z.string().min(1).max(2048), ids: z.array(z.string().min(1).max(160)).min(1).max(32).optional() }), async (req, res) => {
  res.set("Cache-Control", "no-store");
  if (!isLocalWorkspaceRequest(req)) return res.status(403).json(error("请从本机 Lum 读取 LibTV 画布。", null, 403));
  const parsed = parseCanvasLink(req.body.url);
  if ("message" in parsed) return res.status(400).json(error(parsed.message, null, 400));
  const { id } = parsed;
  if (busy) return res.status(429).json(error("已有 LibTV 画布正在读取，请稍后重试。", null, 429));
  busy = true;
  const controller = new AbortController();
  res.once("close", () => controller.abort());
  try {
    const graph = record(await query(["project", id], 12000, controller.signal));
    if (!Array.isArray(graph.nodes) || !Array.isArray(graph.edges)) throw new PreviewError(502, "无法识别 CLI 返回的节点或连线列表。");
    if (graph.nodes.length > 2000 || graph.edges.length > 10000) throw new PreviewError(413, "画布超过预览容量。");
    const ids = new Set<string>();
    const nodes = graph.nodes.map(value => {
      const n = record(value), pos = record(n.position);
      const key = n.id ?? n.nodeKey, kind = n.type ?? n.nodeType, name = n.name ?? n.displayName;
      if (typeof key !== "string" || ids.has(key)) throw new PreviewError(502, "CLI 返回了无效或重复的节点编号。");
      ids.add(key);
      const x = pos.x ?? n.x, y = pos.y ?? n.y;
      return { id: key, parentId: typeof n.parentId === "string" ? n.parentId : undefined, width: typeof n.width === "number" ? n.width : undefined, height: typeof n.height === "number" ? n.height : undefined, mediaTicket: undefined as string | undefined, detailStatus: "未读取", content: undefined as string | undefined, prompt: undefined as string | undefined, action: undefined as string | undefined, kind: typeof kind === "string" ? kind : "unknown", title: typeof name === "string" ? name : undefined, x: typeof x === "number" ? x : undefined, y: typeof y === "number" ? y : undefined, hasGenerationSettings: undefined as boolean | undefined, hasAsset: undefined as boolean | undefined, text: undefined as string | undefined };
    });
    const positions = new Map(nodes.map(n => [n.id, {x:n.x, y:n.y, parentId:n.parentId}]));
    for (const n of nodes) {
      const seen = new Set([n.id]);
      let parentId = n.parentId;
      while (parentId) {
        const parent = positions.get(parentId);
        if (!parent || seen.has(parentId)) { n.x = n.y = undefined; break; }
        seen.add(parentId);
        n.x = n.x !== undefined && parent.x !== undefined ? n.x + parent.x : undefined;
        n.y = n.y !== undefined && parent.y !== undefined ? n.y + parent.y : undefined;
        parentId = parent.parentId;
      }
    }
    const edges = graph.edges.map(value => {
      const {source, target} = record(value);
      if (typeof source !== "string" || typeof target !== "string" || !ids.has(source) || !ids.has(target)) throw new PreviewError(502, "CLI 返回了无法对应到节点的连线。");
      return {source, target};
    });
    const requested = req.body.ids as string[] | undefined;
    if (requested?.some(key => !ids.has(key))) throw new PreviewError(400, "指定节点不在当前画布。");
    const selected = requested ? new Set(requested) : undefined;
    const queue = selected ? nodes.filter(n => selected.has(n.id)) : nodes;
    const deadline = Date.now() + 120000;
    let next = 0;
    let textBudget = 4_000_000;
    async function readDetails() {
      while (!controller.signal.aborted && next < queue.length) {
        const remaining = deadline - Date.now();
        if (remaining <= 0) break;
        const n = queue[next++];
        if (!/^[a-zA-Z0-9_][a-zA-Z0-9_-]{0,159}$/.test(n.id) || /^(?:create|delete|list|help|completion)$/i.test(n.id)) {
          n.detailStatus = "不支持的节点编号";
          continue;
        }
        try {
          const detail = record(await query(["node", "-p", id, "--", n.id], Math.min(6000, remaining), controller.signal));
          if (detail.nodeKey !== n.id) { n.detailStatus = "节点编号不匹配"; continue; }
          const data = record(detail.data);
          const params = record(data.params);
          n.action = typeof data.action === "string" ? data.action : undefined;
          n.hasGenerationSettings = n.action?.endsWith("_resource") ? false : n.action?.endsWith("_generate") || Object.keys(params).length > 0;
          if (n.kind === "group" && Array.isArray(data.childNodeIds)) { n.detailStatus = "已读取"; continue; }
          n.hasAsset = [data.url, data.originalUrl].some(v => Array.isArray(v) && v.some(u => typeof u === "string" && u.trim()));
          for (const urls of [data.originalUrl, data.url]) {
            if (!Array.isArray(urls)) continue;
            for (const url of urls) {
              n.mediaTicket = registerLibTvMedia(n.kind, url);
              if (n.mediaTicket) break;
            }
            if (n.mediaTicket) break;
          }
          const content = Array.isArray(data.content) ? data.content : [data.content];
          const texts = [...content, params.prompt].filter((v): v is string => typeof v === "string" && !!v.trim());
          const text = [...new Set(texts)].join("\n\n");
          if (text.length > textBudget) { n.detailStatus = "超过本次文本容量"; continue; }
          textBudget -= text.length;
          n.content = content.filter((v): v is string => typeof v === "string" && !!v.trim()).join("\n\n") || undefined;
          n.prompt = typeof params.prompt === "string" && params.prompt.trim() ? params.prompt : undefined;
          n.text = text || undefined;
          n.detailStatus = n.text || n.hasAsset || n.hasGenerationSettings ? "已读取" : "无可识别的正文、提示词或素材";
        } catch (cause) {
          n.detailStatus = cause instanceof PreviewError ? cause.message : "节点详情读取失败";
        }
      }
    }
    await Promise.all([readDetails(), readDetails(), readDetails()]);
    if (controller.signal.aborted) return;
    const missing = queue.filter(n => n.detailStatus !== "已读取");
    for (const n of missing) if (n.detailStatus === "未读取") n.detailStatus = "本次读取已超时";
    const warnings = missing.length ? [`本次 ${queue.length} 个节点中，${missing.length} 个仅有结构摘要。详情状态已逐项标记。`] : [];
    return res.json(success({nodes, edges, warnings}));
  } catch (cause) {
    const failure = cause instanceof PreviewError ? cause : new PreviewError(502, "无法读取 LibTV 画布。");
    return res.status(failure.status).json(error(failure.message, null, failure.status));
  } finally { busy = false; }
});
