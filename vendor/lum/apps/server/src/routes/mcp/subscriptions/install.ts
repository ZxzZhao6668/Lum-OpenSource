import { Router } from "express";
import { z } from "zod";
import { validateFields } from "@/lib/middleware";
import { error, success } from "@/lib/responseFormat";
import { localModelSettings } from "@/utils/mcp/localSettings";
import { startGeminiInstall } from "@/utils/mcp/geminiInstaller";

export default Router().post("/", localModelSettings, validateFields({ id: z.literal("gemini") }), async (req, res) => {
  if (Object.keys(req.body).length !== 1) return res.status(400).json(error("安装请求仅接受客户端 ID。", null, 400));
  res.json(success(await startGeminiInstall()));
});
