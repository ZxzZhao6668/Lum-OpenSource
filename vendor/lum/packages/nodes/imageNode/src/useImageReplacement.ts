import { computed, h, inject, onScopeDispose, ref } from "vue";
import { useVueFlow } from "@vue-flow/core";
import { ElMessageBox } from "element-plus";
import { nodeTools, z, type useNode } from "@lum/nodes-scaffold/runtime";
import type { NodeMediaValue } from "@lum/nodes-scaffold/values";
import { getMediaMimeType, nodeImageSizeLimit, type OpenNodeImagePicker } from "@lum/node-shared/mediaTypes";
import { showNodeError } from "@lum/node-shared/showNodeError";

type ImageNode = Pick<ReturnType<typeof useNode>, "node" | "files" | "outputs">;

export function useImageReplacement({ node, files, outputs }: ImageNode, blocked: () => boolean) {
  const flow = useVueFlow();
  const openImagePicker = inject<OpenNodeImagePicker | null>("openNodeImagePicker", null);
  const lifetime = new AbortController();
  onScopeDispose(() => lifetime.abort());
  const fileInput = ref<HTMLInputElement>();
  const uploading = ref(false);
  const replacementBusy = computed(() => uploading.value || blocked());
  const outputFile = computed(() => outputs.value.image?.dataType === "IMAGE" ? outputs.value.image.value : undefined);

  function affectedNodes() {
    const outgoing = new Map<string, string[]>();
    for (const edge of flow.getEdges.value) {
      if (!outgoing.has(edge.source)) outgoing.set(edge.source, []);
      outgoing.get(edge.source)!.push(edge.target);
    }
    const seen = new Set([node.id]);
    const rows: string[] = [];
    for (const current of seen) for (const id of outgoing.get(current) ?? []) {
      if (seen.has(id)) continue;
      seen.add(id);
      const target = flow.findNode(id);
      if (!target) continue;
      const parent = target.parentNode && flow.findNode(target.parentNode);
      rows.push([parent && parent.data.label, target.data.label || target.type, "#" + id.slice(0, 6)].filter(Boolean).join(" · "));
    }
    return rows;
  }

  async function replace(load: () => Promise<NodeMediaValue>, signal?: AbortSignal) {
    signal?.throwIfAborted();
    lifetime.signal.throwIfAborted();
    if (replacementBusy.value) throw Error("请先完成当前图片操作或复查待确认任务，再替换图片");
    const path = outputFile.value?.url;
    const impacted = path ? affectedNodes() : [];
    const snapshot = JSON.stringify(impacted);
    function check() {
      signal?.throwIfAborted();
      lifetime.signal.throwIfAborted();
      if (blocked() || flow.findNode(node.id) !== node || path !== outputFile.value?.url || (path && JSON.stringify(affectedNodes()) !== snapshot)) {
        throw Error("图片、任务或下游连线已变化，请重新核对");
      }
    }
    uploading.value = true;
    try {
      if (impacted.length) {
        const lines = impacted.slice(0, 10).join("\n") + (impacted.length > 10 ? "\n另有 " + (impacted.length - 10) + " 个节点" : "");
        const accepted = await ElMessageBox.confirm(
          h("div", { style: { whiteSpace: "pre-wrap", overflowWrap: "anywhere" } }, "换图会影响以下 " + impacted.length + " 个下游节点。已有成片保留，不会自动重新生成。\n" + lines),
          "核对换图影响", { confirmButtonText: "继续替换", cancelButtonText: "保留原图", type: "warning" },
        ).then(() => true, () => false);
        if (!accepted) throw new DOMException("已取消换图", "AbortError");
      }
      check();
      const value = await load();
      check();
      // 只切换输出，保留历史和复制节点仍在使用的文件。
      Object.assign(node.data, { mediaImported: true });
      outputs.value.image = { dataType: "IMAGE", value };
      return outputs.value.image;
    } finally {
      uploading.value = false;
    }
  }

  async function replaceImage(file: File, signal: AbortSignal) {
    const mimeType = getMediaMimeType(file);
    if (!mimeType.startsWith("image/")) throw Error("请选择图片文件");
    if (!file.size || file.size > nodeImageSizeLimit) throw Error("图片不能为空且不能超过 100 MB");
    await replace(async () => ({ url: await files.uploadFile(file), mimeType }), signal);
  }

  function chooseReplacement() {
    if (replacementBusy.value) return;
    if (!openImagePicker) return fileInput.value?.click();
    try { openImagePicker(node.id, replaceImage, lifetime.signal); }
    catch (error) { showNodeError(error, "无法打开图片选择器"); }
  }

  async function uploadImage(event: Event) {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = "";
    if (!file) return;
    try { await replaceImage(file, lifetime.signal); }
    catch (error) { showNodeError(error, "图片替换失败"); }
  }

  async function selectHistoryImage(image: NodeMediaValue) {
    if (outputFile.value?.url === image.url) return;
    try { await replace(async () => image); }
    catch (error) { showNodeError(error, "历史图片替换失败"); }
  }

  nodeTools.register({
    name: "setImage",
    description: "选择工作区内已有的图片文件作为此节点的输出，path 使用工作区相对路径",
    parameters: z.strictObject({
      path: z.string().min(1).max(4096),
      mimeType: z.string().regex(/^image\/[a-zA-Z0-9.+-]+$/),
    }),
    execute({ path, mimeType }, { signal }) {
      return replace(async () => {
        const content = await files.getWorkspaceFiles().read(path);
        if (!content.byteLength || content.byteLength > nodeImageSizeLimit) throw Error("图片不能为空且不能超过 100 MB");
        return { url: path, mimeType };
      }, signal);
    },
  });

  return { fileInput, uploading, replacementBusy, outputFile, chooseReplacement, uploadImage, selectHistoryImage };
}
