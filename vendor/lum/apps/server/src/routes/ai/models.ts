import { Router } from "express";
import { success } from "@/lib/responseFormat";
import u from "@/utils";
import { refreshEnabledSubscriptions } from "@/utils/mcp/subscriptions";

export default Router().get("/", async (_req, res) => {
  await refreshEnabledSubscriptions();
  res.json(success(u.ai.listAiModels()));
});
