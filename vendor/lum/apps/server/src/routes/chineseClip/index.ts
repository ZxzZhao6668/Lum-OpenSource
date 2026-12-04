import { Router } from "express";
import { lstat, withFileAccess } from "@lum/file";
import { dirname, relative, resolve } from "node:path";
import { z } from "zod";
import { validateFields } from "@/lib/middleware";
import { error, success } from "@/lib/responseFormat";
import { isLocalWorkspaceRequest, resolveWorkspace } from "@/utils/workspace";
import { resolveWorkspacePath } from "@/utils/workspace/files";
import { rankClipImages } from "@/utils/chineseClip/inference";
import { changeDownload, modelStatus, selectModel } from "@/utils/chineseClip/download";

import { ensureClipRuntime } from "@/utils/chineseClip/runtime";

const router = Router();
router.use((req, res, next) => {
  res.set("Cache-Control", "no-store");
  if (!isLocalWorkspaceRequest(req)) return res.status(403).json(error("请从本机 Lum 管理模型。", null, 403));
  next();
});
router.get("/status", async (_req, res) => res.json(success(await modelStatus())));
router.post("/prepare", async (_req, res) => {
  void ensureClipRuntime().catch(() => {});
  res.json(success(await modelStatus()));
});
for (const action of ["download", "cancel", "select"] as const) {
  router.post("/" + action, validateFields({id: z.string().min(1).max(100)}), async (req, res) => {
    const state = action === "select" ? await selectModel(req.body.id) : await changeDownload(req.body.id, action === "cancel");
    res.json(success(state));
  });
}
router.post("/search", validateFields({
  directory: z.string().min(1).max(4096),
  query: z.string().trim().min(1).max(2048),
  items: z.array(z.object({ id: z.string().min(1).max(256), path: z.string().min(1).max(4096) })).max(2048),
}), async (req, res) => {
  const controller = new AbortController();
  const { signal } = controller;
  const cancel = () => controller.abort();
  res.once("close", cancel);
  try {
    if (res.destroyed) controller.abort();
    signal.throwIfAborted();
    const root = await resolveWorkspace(req, req.body.directory);
    const items: { id: string; path: string }[] = req.body.items;
    const images: typeof items = [];
    const readPaths = new Set<string>();
    for (const item of items) {
      signal.throwIfAborted();
      try {
        const { path } = await resolveWorkspacePath(root, item.path);
        if (relative(resolve(root, item.path), path)) {
          throw Object.assign(new Error("不能通过符号链接读取图片"), { status: 403 });
        }
        if (!/\.(?:png|jpe?g|webp|gif|avif|bmp)$/i.test(path) || !(await lstat(path)).isFile()) continue;
        images.push({ id: item.id, path });
        for (let parent = path; parent !== root && !readPaths.has(parent); parent = dirname(parent)) {
          readPaths.add(parent);
          if (parent === dirname(parent)) break;
        }
      } catch (err) {
        if (["ENOENT", "ENOTDIR", "EACCES"].includes((err as NodeJS.ErrnoException).code ?? "")) continue;
        throw err;
      }
    }
    const { defaultModelId } = await modelStatus();
    if (!defaultModelId) throw Object.assign(new Error("请先在设置中下载并选择 Chinese-CLIP 模型。"), { status: 409 });
    const result = await withFileAccess([...readPaths], "read", async () => {
      for (const image of images) {
        signal.throwIfAborted();
        const current = await resolveWorkspacePath(root, relative(root, image.path));
        if (relative(image.path, current.path)) throw Object.assign(new Error("图片路径已改变，请重新搜索"), { status: 409 });
      }
      return rankClipImages({ modelId: defaultModelId, query: req.body.query.trim(), images, signal });
    }, signal);
    signal.throwIfAborted();
    res.json(success({ matches: result.matches, skipped: items.length - images.length + result.skipped }));
  } finally {
    res.off("close", cancel);
  }
});
export default router;
