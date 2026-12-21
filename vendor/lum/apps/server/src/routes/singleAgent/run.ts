import { Router } from "express";
import { z } from "zod";
import { validateFields } from "@/lib/middleware";
import { translateError } from "@/lib/i18n";
import u from "@/utils";
import { thinkingLevels } from "@/lib/modelReasoning";
import { getAgentModelConfiguration } from "@/agent/runtime/model";

const referenceImage = z.strictObject({
  type: z.literal("image"), mimeType: z.enum(["image/png", "image/jpeg", "image/webp", "image/gif"]),
  data: z.string().min(4).max(4 * Math.ceil(10 * 1024 * 1024 / 3)).base64()
    .refine(value => Buffer.byteLength(value, "base64") <= 10 * 1024 * 1024, "单张参考图不能超过 10 MiB"),
});
const inputSchema = z.strictObject({
  sessionId: z.uuid(), runId: z.uuid(), prompt: z.string().trim().min(1).max(100000),
  providerId: z.string().min(1).max(200), modelId: z.string().min(1).max(500),
  thinkingLevel: z.enum(thinkingLevels).optional(),
  images: z.array(referenceImage).max(16).refine(images =>
    images.reduce((sum, image) => sum + Buffer.byteLength(image.data, "base64"), 0) <= 64 * 1024 * 1024,
    "参考图合计不能超过 64 MiB").optional(),
  includeToolResults: z.boolean().optional(),
});

export default Router().post("/", validateFields(inputSchema.shape), async (req, res) => {
  u.mcpControl.assertAppRequest(req);
  const input = inputSchema.parse(req.body);
  if (input.providerId === u.ai.codexTextProvider) {
    if (!u.workspace.isLocalCodexRequest(req)) throw Object.assign(new Error("请在本机 Lum 中使用 Codex"), { status: 403 });
  } else getAgentModelConfiguration(input.providerId, input.modelId, input.thinkingLevel);
  const controller = new AbortController();
  const abort = () => controller.abort();
  res.once("close", abort);
  req.once("aborted", abort);
  req.socket.once("close", abort);
  let heartbeat: ReturnType<typeof setInterval> | undefined;
  try {
    await u.singleAgent.run(input, event => {
      if (!res.destroyed) res.write(`${JSON.stringify(event.type === "error" ? { ...event, message: translateError(new Error(event.message)) } : event)}\n`);
    }, controller.signal, () => {
      res.set({ "Content-Type": "application/x-ndjson; charset=utf-8", "Cache-Control": "no-store, no-transform", "X-Accel-Buffering": "no" });
      res.flushHeaders();
      heartbeat = setInterval(() => { if (!res.destroyed && !res.writableNeedDrain) res.write("\n"); }, 1000);
    });
    if (!res.destroyed) res.end();
  } finally {
    clearInterval(heartbeat);
    res.off("close", abort);
    req.off("aborted", abort);
    req.socket.off("close", abort);
  }
});
