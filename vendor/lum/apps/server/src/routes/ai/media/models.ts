import { Router } from "express";
import { success } from "@/lib/responseFormat";
import u from "@/utils";

export default Router().get("/", async (req, res) => {
  const operation = req.query.operation;
  const filter = operation === "upscale" || operation === "edit" || operation === "generate" ? operation : undefined;
  const warnings: string[] = [];
  const models = await u.mediaGeneration.listMediaModels(filter, warnings, u.workspace.isLocalCodexRequest(req));
  res.set("Cache-Control", "no-store");
  res.json(success(filter === "upscale" && req.query.catalog === "1" ? { models, warnings } : models));
});
