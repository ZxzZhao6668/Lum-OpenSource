import { execFile } from "node:child_process";
import { dirname, join } from "node:path";
import conf from "@/utils/conf";
import { clipModels } from "./catalog";
import { ensureClipRuntime, getClipRuntimeStatus } from "./runtime";
import worker from "./rankImages.py" with { type: "text" };

interface SearchInput {
  modelId: string;
  query: string;
  images: { id: string; path: string }[];
  signal: AbortSignal;
}
interface Ranking { matches: { id: string; score: number }[]; skipped: number }
let searching = false;

export async function rankClipImages({modelId, query, images, signal}: SearchInput): Promise<Ranking> {
  signal.throwIfAborted();
  const model = clipModels.find(entry => entry.id === modelId);
  if (!model) throw Object.assign(new Error("请选择已下载的 Chinese-CLIP 模型。"), {status: 409});
  if (!images.length) return {matches: [], skipped: 0};
  if ((await getClipRuntimeStatus()).status !== "ready")
    throw Object.assign(new Error("本地推理组件尚未就绪，请在设置的 Chinese-CLIP 页面查看进度或重试。"), {status: 409});
  if (searching) throw Object.assign(new Error("另一个语义搜索正在运行，请稍后再试。"), {status: 429});
  searching = true;
  try {
    const {python, site} = await ensureClipRuntime();
    signal.throwIfAborted();
    const modelDir = join(dirname(conf.path), "models", "chineseClip");
    const cachePath = join(modelDir, `imageIndex-v1-${model.sha256}.sqlite`);
    return await new Promise<Ranking>((resolve, reject) => {
      const child = execFile(python, ["-I", "-X", "utf8", "-c", worker, site], {
        windowsHide: true, signal, timeout: 60 * 60_000, maxBuffer: 6 * 1024 * 1024, encoding: "utf8",
      }, (err, stdout, stderr) => {
        if (signal.aborted) return reject(signal.reason);
        if (err) {
          const reason = stderr.trim().split(/\r?\n/).pop()?.slice(0, 320);
          return reject(new Error(`本地图片匹配失败：${reason || err.message.slice(0, 180)}`));
        }
        try { resolve(JSON.parse(stdout) as Ranking); }
        catch { reject(new Error("本地推理组件没有返回有效的匹配结果。")); }
      });
      child.stdin?.on("error", () => { /* execFile reports worker exit and cancellation. */ });
      child.stdin?.end(JSON.stringify({arch: model.arch, modelDir, cachePath, query, images}), "utf8");
    });
  } finally { searching = false; }
}
