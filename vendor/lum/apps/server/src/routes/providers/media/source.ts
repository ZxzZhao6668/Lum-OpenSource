import { raw, Router } from "express";
import { z } from "zod";
import u from "@/utils";
import { validateFields } from "@/lib/middleware";
import { success } from "@/lib/responseFormat";
import { readDocument } from "@/utils/documents";

export default Router().get("/", validateFields({
  fileName: u.mediaProvider.mediaProviderFileSchema,
}, "query"), async (req, res) => {
  u.mcpControl.assertAppRequest(req);
  res.set("Cache-Control", "no-store").json(success(await u.mediaProvider.getMediaProviderSource(req.query.fileName as string)));
}).post("/reference", (req, _res, next) => {
  u.mcpControl.assertAppRequest(req);
  next();
}, validateFields({ name: z.string().min(1).max(255).regex(/^[^/\\\x00-\x1f]+\.(?:docx|pdf|md|txt|json|yaml|yml|csv|xml)$/i, "请选择支持的接口文档") }, "query"),
raw({ type: "application/octet-stream", limit: "8mb", inflate: false }), async (req, res) => {
  if (!Buffer.isBuffer(req.body) || !req.body.length) throw Object.assign(new Error("请选择含有接口正文的文件"), { status: 400 });
  const document = await readDocument(String(req.query.name), req.body).catch((error: unknown) => {
    throw Object.assign(new Error(error instanceof Error ? error.message : "无法读取接口文档"), { status: 422 });
  });
  const text = document.toString("utf8").trim();
  if (!text || text.includes("\u0000")) throw Object.assign(new Error("没有提取到可读的接口正文，请粘贴文档中的相关章节"), { status: 422 });
  if (text.length > 90000) throw Object.assign(new Error("附件正文超过 90000 字，请粘贴与本次接入有关的接口章节"), { status: 413 });
  res.set("Cache-Control", "no-store").json(success({ text }));
});
