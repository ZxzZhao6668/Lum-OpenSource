import { Router } from "express";
import { success } from "@/lib/responseFormat";
import { localModelSettings } from "@/utils/mcp/localSettings";
import { z } from "zod";
import { validateFields } from "@/lib/middleware";
import { enableSubscription } from "@/utils/mcp/subscriptions";

export default Router().post("/", localModelSettings, validateFields({id: z.enum(["chatgpt", "gemini"]), enabled: z.boolean()}), async (req, res) => {
  await enableSubscription(req.body.id, req.body.enabled);
  res.json(success(null));
});
