import { computed, onScopeDispose, ref } from "vue";
import { nodeTools, z, type NodeMediaValue, type useNode } from "@lum/nodes-scaffold/runtime";
import { getMediaMimeType } from "@lum/node-shared/mediaTypes";
import { showNodeError } from "@lum/node-shared/showNodeError";

function validateSize(size: number) {
  if (!size || size > 100 * 1024 * 1024) throw new Error("音频不能为空且不能超过 100 MB");
}

export function useAudioInput(
  files: ReturnType<typeof useNode>["files"],
  blocked: () => boolean,
  setOutput: (file: NodeMediaValue) => void,
) {
  const uploading = ref(false);
  const disabled = computed(() => uploading.value || blocked());
  let disposed = false;
  onScopeDispose(() => { disposed = true; });

  function commit(file: NodeMediaValue) {
    if (disposed || blocked()) throw new Error("节点已关闭或正在处理其他任务，未替换音频");
    // ACT: 仅更换当前输出，原文件仍供复制节点和画布撤销使用。
    setOutput(file);
    return { dataType: "AUDIO", value: file };
  }

  nodeTools.register({
    name: "setAudio",
    description: "选择工作区内已有的音频文件作为此节点的输出，path 使用工作区相对路径",
    parameters: z.strictObject({
      path: z.string().min(1).max(4096),
      mimeType: z.string().regex(/^audio\/[a-zA-Z0-9.+-]+$/),
    }),
    async execute({ path, mimeType }, { signal }) {
      signal?.throwIfAborted();
      if (disabled.value || disposed) throw new Error("请先完成或复查当前音频任务");
      uploading.value = true;
      try {
        const content = await files.getWorkspaceFiles().read(path);
        signal?.throwIfAborted();
        validateSize(content.byteLength);
        return commit({ url: path, mimeType });
      } finally {
        uploading.value = false;
      }
    },
  });

  async function uploadAudio(event: Event) {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = "";
    if (!file || disabled.value || disposed) return;
    uploading.value = true;
    try {
      const mimeType = getMediaMimeType(file);
      if (!mimeType.startsWith("audio/")) throw new Error("请选择音频文件");
      validateSize(file.size);
      const url = await files.uploadFile(file);
      commit({ url, mimeType });
    } catch (error) {
      if (!disposed) showNodeError(error, "导入音频失败");
    } finally {
      uploading.value = false;
    }
  }

  return { uploading, disabled, uploadAudio };
}
