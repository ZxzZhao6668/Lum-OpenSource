import { Router } from "express";
import { z } from "zod";
import u from "@/utils";
import { codexCanvasId, codexProviderId, listCodexConversations, requireLocalCodex } from "@/agent/runtime/codexConversation";
import { validateFields } from "@/lib/middleware";
import { success } from "@/lib/responseFormat";

export default Router().get("/", validateFields({
  directory: z.string().min(1).max(4096), providerId: z.literal(codexProviderId).optional(), canvasId: codexCanvasId.optional(),
}, "query"), async (req, res) => {
  const codex = req.query.providerId === codexProviderId;
  if (codex) requireLocalCodex(req);
  const cwd = await u.workspace.resolveWorkspace(req, req.query.directory as string);
  res.set("Cache-Control", "no-store");
  if (codex) return res.json(success(await listCodexConversations(cwd, String(req.query.canvasId ?? ""))));
  try {
    const { path } = await u.workspaceFile.resolveWorkspacePath(cwd, ".agent/sessions");
    res.json(success(await u.agent.listAgentSessions(cwd, path)));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    res.json(success([]));
  }
});
