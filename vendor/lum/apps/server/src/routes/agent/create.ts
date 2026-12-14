import { Router } from "express";
import { z } from "zod";
import u from "@/utils";
import { codexCanvasId, codexProviderId, createCodexConversation, requireLocalCodex } from "@/agent/runtime/codexConversation";
import { validateFields } from "@/lib/middleware";
import { success } from "@/lib/responseFormat";

export default Router().post("/", validateFields({
  directory: z.string().min(1).max(4096), providerId: z.literal(codexProviderId).optional(), canvasId: codexCanvasId.optional(),
}), async (req, res) => {
  const { directory, providerId, canvasId } = req.body;
  const codex = providerId === codexProviderId;
  if (codex) requireLocalCodex(req);
  const cwd = await u.workspace.resolveWorkspace(req, directory);
  if (codex) return res.json(success(await createCodexConversation(cwd, canvasId ?? "")));
  res.json(success(await u.agent.createAgentConversation(cwd)));
});
