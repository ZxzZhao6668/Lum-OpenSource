import axios from "axios";
import type { AgentConversation } from "./types";

export function isCanvasCodex(value?: string) {
  return !!value?.startsWith('["lum-codex","');
}

export function codexDraftKey(directory: string, file: string) {
  return JSON.stringify([directory, file]);
}

export function agentSessionScope(directory: string, canvasId?: string) {
  return canvasId ? { directory, canvasId, providerId: "lum-codex" } : { directory };
}

export async function readConversation(
  { directory, canvasId, sessionFile }: { directory: string; canvasId?: string; sessionFile?: string },
  signal?: AbortSignal,
) {
  const { data } = await axios.get<{ code: number; data: AgentConversation; message?: string }>("/api/agent/get", {
    params: { ...agentSessionScope(directory, canvasId), sessionFile }, headers: { "x-lum-workspace": "1" }, signal,
  });
  if (data.code !== 200) throw new Error(data.message || "读取对话失败");
  if (canvasId && (data.data.providerId !== "lum-codex" || !data.data.file || (sessionFile && data.data.file !== sessionFile))) {
    throw new Error("对话不属于当前画布");
  }
  return data.data;
}
