import { thinkingLevels } from "@/lib/modelReasoning";
import { codexEfforts, readCodexModels, runCodexSession, type TextRun } from "./codexCanvas";

async function loadModels() {
  const models = await readCodexModels(AbortSignal.timeout(4500));
  const choices = models.map(model => {
    const efforts = codexEfforts(model);
    return {
      modelId: String(model.slug), label: String(model.display_name || model.slug),
      codexEfforts: efforts, reasoningLevels: thinkingLevels.filter(item => efforts.includes(item)),
      contextWindow: typeof model.context_window === "number" ? model.context_window : undefined,
    };
  });
  const common = choices[0]?.reasoningLevels.filter(level => choices.every(item => item.reasoningLevels.includes(level))) ?? [];
  return [{ modelId: "codex", label: "Codex（本机默认）", reasoningLevels: common, codexEfforts: common }, ...choices];
}

let catalog: { expires: number; pending: ReturnType<typeof loadModels> } | undefined;
export function listCodexModels() {
  if (!catalog || catalog.expires <= Date.now()) {
    const pending = loadModels();
    catalog = { expires: Date.now() + 60000, pending };
    void pending.catch(() => {
      if (catalog?.pending === pending) catalog.expires = Date.now() + 5000;
    });
  }
  return catalog.pending;
}

export function runCodexText(options: TextRun) {
  return runCodexSession({ ...options, mode: "text" });
}
