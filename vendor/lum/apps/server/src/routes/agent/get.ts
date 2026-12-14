import { Router } from "express";
import { z } from "zod";
import u from "@/utils";
import { codexCanvasId, codexProviderId, getCodexConversation, requireLocalCodex } from "@/agent/runtime/codexConversation";
import { validateFields } from "@/lib/middleware";
import { success } from "@/lib/responseFormat";

export default Router().get("/", validateFields({
  directory: z.string().min(1).max(4096), sessionFile: z.string().regex(/^[\w-]+\.jsonl$/).optional(),
  providerId: z.literal(codexProviderId).optional(), canvasId: codexCanvasId.optional(),
}, "query"), async (req, res) => {
  const { directory, sessionFile, canvasId, providerId } = req.query as { directory: string; sessionFile?: string; canvasId?: string; providerId?: string };
  if (providerId === codexProviderId) {
    requireLocalCodex(req);
    const cwd = await u.workspace.resolveWorkspace(req, directory);
    return res.set("Cache-Control", "no-store").json(success(await getCodexConversation(cwd, canvasId ?? "", sessionFile)));
  }
  if (!sessionFile) throw Object.assign(new Error("请指定对话文件"), { status: 400 });
  const { directory: cwd, path } = await u.workspaceFile.resolveWorkspaceFile(req, directory, `.agent/sessions/${sessionFile}`);
  res.set("Cache-Control", "no-store").json(success(await u.agent.getAgentSession(cwd, path)));
});
