import { Router } from "express";
import { success } from "@/lib/responseFormat";
import u from "@/utils";
import { refreshEnabledSubscriptions } from "@/utils/mcp/subscriptions";

export default Router().get("/", async (req, res) => {
  const operation = req.query.operation;
  const filter = operation === "upscale" || operation === "edit" || operation === "generate" ? operation : undefined;
  if (filter !== "upscale") await refreshEnabledSubscriptions();
  const warnings: string[] = [];
  const models = await u.mediaGeneration.listMediaModels(filter, warnings);
  res.json(success(filter === "upscale" && req.query.catalog === "1" ? { models, warnings } : models));
});
