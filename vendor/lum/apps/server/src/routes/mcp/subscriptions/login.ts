import { Router } from "express";
import { z } from "zod";
import { validateFields } from "@/lib/middleware";
import { success } from "@/lib/responseFormat";
import { localModelSettings } from "@/utils/mcp/localSettings";
import { loginGeminiSubscription } from "@/utils/mcp/geminiSubscription";

let authorizing = false;
export default Router().post("/", localModelSettings, validateFields({id: z.literal("gemini")}), async (_req, res) => {
  if (authorizing) throw Object.assign(new Error("Google 登录已打开，请完成当前授权。"), { status: 409 });
  authorizing = true;
  const controller = new AbortController();
  const close = () => controller.abort();
  res.once("close", close);
  try {
    await loginGeminiSubscription(AbortSignal.any([controller.signal, AbortSignal.timeout(5 * 60_000)]));
    res.json(success(null));
  } finally {
    res.off("close", close);
    authorizing = false;
  }
});
