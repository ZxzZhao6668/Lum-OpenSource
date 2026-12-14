import { lstat, readFile, open, withFileAccess } from "@lum/file";
import { file as openBunFile } from "@lum/file/bun";
import { createHash } from "node:crypto";
import { nativeCanvasKey } from "@/utils/workspace/canvasIdentity";
import { canvasBinding } from "@/utils/workspace/canvasHistory";
import { basename } from "node:path";
import { sendFile } from "@/utils/fileHttp";
import { readDocument } from "@/utils/documents";
import { Router } from "express";
import { z } from "zod";
import u from "@/utils";
import { validateFields } from "@/lib/middleware";
import { success } from "@/lib/responseFormat";

const router = Router();
const imageMetadataLimit = 100 * 1024 ** 2;
const documentSizeLimit = 100 * 1024 ** 2;

export default router.get("/", validateFields({
  directory: z.string().min(1).max(4096), path: z.string().max(4096),
  snapshot: z.enum(["true"]).optional(), canvasIdentity: z.enum(["true"]).optional(), inspect: z.enum(["true"]).optional(), imageMetadata: z.enum(["true"]).optional(),
  wordText: z.enum(["true"]).optional(),
  maxBytes: z.coerce.number().int().positive().max(20 * 1024 * 1024).optional(),
}, "query"), async (req, res, next) => {
  const { directory, path } = await u.workspaceFile.resolveWorkspaceFile(req, req.query.directory as string, req.query.path as string);
  const file = await lstat(path);
  if (!file.isFile()) throw Object.assign(new Error("只能读取文件"), { status: 400 });
  res.set("Cache-Control", "no-store");
  if (req.query.wordText === "true") {
    if (!/\.docx?$/i.test(path)) throw Object.assign(new Error("请选择 Word 文档"), { status: 415 });
    if (file.size > documentSizeLimit) throw Object.assign(new Error("文档不能超过 100 MB"), { status: 413 });
    const bytes = await openBunFile(path).slice(0, documentSizeLimit + 1).bytes();
    if (bytes.length > documentSizeLimit) throw Object.assign(new Error("文档不能超过 100 MB"), { status: 413 });
    const markdown = await readDocument(basename(path), Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength)).catch((cause: unknown) => {
      throw Object.assign(new Error(cause instanceof Error ? cause.message : "无法读取 Word 正文", { cause }), { status: 422 });
    });
    if (markdown.length > documentSizeLimit) throw Object.assign(new Error("提取的正文超过 100 MB，请分卷导入"), { status: 413 });
    res.json(success({ text: markdown.toString("utf8") }));
    return;
  }
  if (req.query.imageMetadata === "true") {
    const controller = new AbortController();
    const { signal } = controller;
    const cancel = () => controller.abort();
    const assertCurrent = async () => {
      const current = await lstat(path);
      if (!current.isFile() || current.dev !== file.dev || current.ino !== file.ino || current.size !== file.size ||
        current.mtimeMs !== file.mtimeMs || current.ctimeMs !== file.ctimeMs) {
        throw Object.assign(new Error("检查期间源文件发生变化"), { status: 409 });
      }
    };
    res.once("close", cancel);
    try {
      if (res.destroyed) controller.abort();
      const metadata = await withFileAccess([path], "read", async () => {
        await assertCurrent();
        const sizeBytes = file.size;
        if (!sizeBytes || sizeBytes > imageMetadataLimit) return { sizeBytes };
        let dimensions: { width?: number; height?: number } | undefined;
        try { dimensions = await new Bun.Image(path).metadata(); }
        catch { /* 无法识别尺寸时仍返回文件大小。 */ }
        signal.throwIfAborted();
        await assertCurrent();
        const { width, height } = dimensions ?? {};
        return { sizeBytes, width, height };
      }, signal);
      signal.throwIfAborted();
      res.json(success(metadata));
    } finally { res.off("close", cancel); }
    return;
  }
  if (req.query.inspect === "true") {
    const handle = await open(path, "r");
    const controller = new AbortController();
    const cancel = () => controller.abort();
    res.once("close", cancel);
    try {
      const before = await handle.stat();
      if (before.dev !== file.dev || before.ino !== file.ino || before.mtimeMs !== file.mtimeMs || before.ctimeMs !== file.ctimeMs) throw Object.assign(new Error("检查前源文件发生变化"), { status: 409 });
      if (!before.isFile() || before.size > 20 * 1024 ** 3) throw Object.assign(new Error("只能检查不超过 20 GiB 的普通文件"), { status: 413 });
      const hash = createHash("sha256");
      let size = 0;
      const stream = handle.createReadStream({ autoClose: false, highWaterMark: 1024 * 1024, signal: controller.signal });
      for await (const chunk of stream) {
        size += chunk.length;
        if (size > before.size) { stream.destroy(); throw Object.assign(new Error("检查期间源文件发生变化"), { status: 409 }); }
        hash.update(chunk);
      }
      const after = await handle.stat();
      const current = await lstat(path);
      if (size !== before.size || [after, current].some(value => !value.isFile() || value.dev !== before.dev || value.ino !== before.ino || value.size !== before.size || value.mtimeMs !== before.mtimeMs || value.ctimeMs !== before.ctimeMs)) {
        throw Object.assign(new Error("检查期间源文件发生变化"), { status: 409 });
      }
      res.json(success({ path: req.query.path, sha256: hash.digest("hex"), size }));
    } finally { res.off("close", cancel); await handle.close(); }
    return;
  }
  if (req.query.snapshot === "true") {
    const maxBytes = req.query.maxBytes === undefined ? undefined : Number(req.query.maxBytes);
    if (maxBytes !== undefined && file.size > maxBytes) throw Object.assign(new Error("文件超过本次文本读取的大小限制"), { status: 413 });
    let canvasFileKey: string | undefined;
    let bytes: Buffer;
    if (req.query.canvasIdentity === "true") {
      const handle = await open(path, "r");
      try {
        canvasFileKey = nativeCanvasKey(await handle.stat());
        if (canvasFileKey) canvasFileKey = (await canvasBinding(directory, req.query.path as string, canvasFileKey)).key;
        bytes = await handle.readFile();
      } finally { await handle.close(); }
    } else bytes = await readFile(path);
    if (maxBytes !== undefined && bytes.length > maxBytes) throw Object.assign(new Error("文件超过本次文本读取的大小限制"), { status: 413 });
    const encoding = bytes[0] === 0xff && bytes[1] === 0xfe ? "utf-16le"
      : bytes[0] === 0xfe && bytes[1] === 0xff ? "utf-16be"
        : bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf ? "utf-8-bom" : "utf-8";
    let text: string;
    try {
      text = new TextDecoder(encoding === "utf-8-bom" ? "utf-8" : encoding, { fatal: true }).decode(bytes);
      if (text.includes("\0")) throw new Error("binary");
    } catch {
      throw Object.assign(new Error("文件不是受支持的 UTF-8 或带 BOM 的 UTF-16 文本，请先用原编辑器转换编码后再打开，原文件未修改"), { status: 415 });
    }
    res.json(success({ text, encoding, canvasFileKey, revision: createHash("sha256").update(bytes).digest("hex") }));
    return;
  }
  await sendFile(res, path, { dotfiles: "allow" }, err => { if (err) next(err); });
});
