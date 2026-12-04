import { Router } from "express";
import { z } from "zod";
import { validateFields } from "@/lib/middleware";
import { t } from "@/lib/i18n";
import { error, success } from "@/lib/responseFormat";
import u from "@/utils";

export default Router().get("/", validateFields({
  view: z.enum(["overview", "models", "price", "task"]),
  days: z.enum(["1", "7", "30"]).optional(),
  modelId: u.a7wAccount.modelIdSchema.optional(),
  taskId: u.a7wAccount.taskIdSchema.optional(),
}, "query"), async (req, res) => {
  u.mcpControl.assertAppRequest(req);
  res.set("Cache-Control", "no-store");
  const { view, days, modelId, taskId } = req.query;
  if (view === "models") return res.json(success(await u.a7wAccount.models()));
  if (view === "price" && typeof modelId === "string") return res.json(success(await u.a7wAccount.price(modelId.trim())));
  if (view === "task" && typeof taskId === "string") return res.json(success(await u.a7wAccount.task(taskId)));
  if (view === "overview") return res.json(success(await u.a7wAccount.overview(days === "7" ? 7 : days === "30" ? 30 : 1)));
  return res.status(400).json(error(t`请填写有效的查询模型或任务 ID`));
});
