import type { NodeInputValue, NodeMediaModel, WorkspaceFiles } from "@lum/nodes-scaffold/runtime";
import { getPromptText } from "@lum/node-shared/promptText";
import { trumanCastBindings, type TrumanCast } from "@lum/node-shared/trumanCast";
import { videoReferenceKey } from "./videoPromptContext";

export function validateTrumanPrompt(cast: TrumanCast, model: Parameters<typeof getPromptText>[0], inputs: NodeInputValue[]) {
  const bindings = trumanCastBindings(cast);
  const connected = new Map<string, NodeInputValue>();
  for (const item of inputs) {
    const id = videoReferenceKey(item);
    if (connected.has(id)) throw Error("同一素材重复连入了白模镜头，请移除重复连线。");
    connected.set(id, item);
  }
  // 只认编辑器中带来源 ID 的 @ 标签。显示序号可能刚被拖动重排，不能用来核对身份。
  const text = getPromptText(model, id => `{{${id}}}`);
  const lines = text.split("\n").map(line => ({
    text: line.replace(/\s/g, ""),
    mentions: [...line.matchAll(/\{\{([^{}]+)\}\}/g)].map(match => match[1]),
  }));
  for (const [index, binding] of bindings.entries()) {
    const input = connected.get(binding.id);
    if (!input) throw Error(`「${binding.label}」已断开，请重新连接原素材。`);
    if (input.dataType !== (index ? "IMAGE" : "VIDEO") || !input.value) throw Error(`「${binding.label}」缺少有效的${index ? "角色图" : "白模视频"}。`);
    if (input.value.url !== binding.path) throw Error(`「${binding.label}」已被替换，请恢复原素材或重新导出本镜。`);
    const actor = cast.actors[index - 1];
    const matches = actor
      ? lines.filter(line => line.text.toLowerCase().includes(actor.color.toLowerCase()) && line.text.includes(binding.label.replace(/\s/g, "")))
      : lines.filter(line => line.mentions.includes(binding.id));
    if (matches.length !== 1 || matches[0].mentions.length !== 1 || matches[0].mentions[0] !== binding.id) {
      throw Error(`白模提示词的对应关系已变化。请单独一行写“${binding.cue}”，并在该行仅 @「${binding.label}」。`);
    }
  }
  if (/\{\{\s*ref|@(图片|视频|音频)\s*\d/i.test(text)) throw Error("白模提示词含手写素材编号，请改用 @ 选择对应素材。");
}

export async function verifyTrumanFiles(cast: TrumanCast, files: WorkspaceFiles, signal: AbortSignal) {
  const seen = new Map<string, string>();
  for (const { path, label } of trumanCastBindings(cast)) {
    signal.throwIfAborted();
    const media = await files.inspectBinary(path, signal).catch(error => {
      signal.throwIfAborted();
      throw Error(`无法读取「${label}」的参考文件，请恢复素材或重新导出本镜。`, { cause: error });
    });
    if (!media.size) throw Error(`「${label}」的参考文件为空，请重新导出本镜。`);
    if (seen.has(media.sha256)) throw Error(`「${label}」和「${seen.get(media.sha256)}」使用了相同的素材，请分开绑定后重新导出。`);
    seen.set(media.sha256, label);
  }
}

export function referenceCounts(references: NodeInputValue[]) {
  return {
    image: references.filter(item => item.dataType === "IMAGE").length,
    video: references.filter(item => item.dataType === "VIDEO").length,
    audio: references.filter(item => item.dataType === "AUDIO").length,
  };
}

export function referenceLimits(mode: string[]) {
  const count = (kind: string) => Number(mode.find(item => item.startsWith(`${kind}Reference:`))?.split(":")[1] ?? 0);
  return { image: count("image"), video: count("video"), audio: count("audio") };
}

type Counts = ReturnType<typeof referenceCounts>;

export function fitsReferences(count: Counts, limits: Counts) {
  return count.image <= limits.image && count.video <= limits.video && count.audio <= limits.audio;
}

export function referenceSummary(count: Counts) {
  return `${count.video} 段视频、${count.image} 张图` + (count.audio ? `、${count.audio} 段音频` : "");
}

export function trumanModelInfo(choice: NodeMediaModel, needs: Counts) {
  const limits = (choice.mode ?? []).filter(Array.isArray).map(referenceLimits).filter(item => item.video > 0);
  const supported = limits.some(limit => fitsReferences(needs, limit));
  const label = limits.length ? `上限 ${limits.map(referenceSummary).join(" 或 ")}` : "不支持视频参考";
  return { label, supported };
}
