<template>
  <details class="stageCasting" @toggle="toggle">
    <summary>
      <strong>角色绑定</strong>
      <span>{{ uploading ? "上传中…" : cast?.reference?.name || (referenceOnly ? "资产图" : cast?.rig ? "已绑模型" : "资产图 · GLB") }}</span>
    </summary>
    <div v-if="opened" class="controls">
      <div class="row">
        <strong>导演手册 / 资产中心角色图</strong>
        <button v-if="readCharacters" type="button" :disabled="loading || disabled || uploading || !!pendingId" @click="loadCharacters">刷新</button>
      </div>
      <select v-if="readCharacters" aria-label="绑定角色图" :value="pendingId || cast?.reference?.id || ''"
        :disabled="disabled || uploading || loading || !characters?.length" @change="chooseImage">
        <option value="" disabled>{{ loading ? "正在读取角色…" : characters?.length ? "选择角色或妆造" : "暂无已采用的角色图" }}</option>
        <option v-if="cast?.reference && !listed" :value="cast.reference.id" disabled>{{ cast.reference.name }}（已绑定）</option>
        <option v-for="item in characters" :key="item.id" :value="item.id">{{ item.name }}{{ item.id.startsWith("film:") ? " · 导演手册" : "" }}</option>
      </select>
      <p v-else>请在项目画布中打开资产中心角色列表。</p>
      <p v-if="catalogError" role="alert">{{ catalogError }}</p>
      <p v-else-if="characters && !characters.length">请先给手册角色设置定妆图，或在资产中心采用角色图。</p>
      <p v-else-if="characters && cast?.reference && !listed">来源已移除，保留原图绑定。可另选角色图或解绑。</p>
      <div v-if="updatedReference" class="row">
        <span>该角色已有新造型</span>
        <button type="button" :disabled="disabled || uploading || !!pendingId" @click="bindImage(updatedReference)">更新绑定</button>
      </div>
      <p v-else-if="roleNote">{{ roleNote }}</p>
      <div v-if="pendingId" class="row" role="status">
        <span>正在读取角色图…</span>
        <button type="button" :disabled="disabled" @click="resetPreview">取消选择</button>
      </div>
      <div v-if="cast?.reference" class="row">
        <img v-if="imageUrl" :src="imageUrl" :alt="cast.reference.name + ' 参考图'" />
        <span class="fileLabel" :title="cast.reference.name">{{ cast.reference.name }}</span>
        <button type="button" :disabled="disabled || uploading" @click="clearImage">解绑图片</button>
      </div>
      <p v-if="imageError" role="alert">{{ imageError }}</p>
      <div v-if="!referenceOnly" class="model">
        <strong>骨骼模型</strong>
        <div v-if="cast?.rig" class="row">
          <span class="fileLabel" :title="cast.fileName">{{ cast.fileName || '已绑定 GLB' }}</span>
          <button type="button" :disabled="disabled || uploading" @click="clearRig">解绑模型</button>
        </div>
        <input ref="picker" hidden type="file" accept=".glb" :disabled="disabled || uploading || !!pendingId" @change="upload" />
        <button type="button" :disabled="disabled || uploading || !!pendingId" @click="picker?.click()">
          {{ uploading ? '正在校验并上传…' : cast?.rig ? '更换 GLB 模型' : '上传本地 GLB 模型' }}
        </button>
        <progress v-if="uploading" aria-label="上传骨骼模型中" />
        <p v-if="rigError" role="alert">{{ rigError }}</p>
        <p>请使用带人形骨骼、贴图内嵌的 GLB，最多 48 MiB。</p>
      </div>
      <p v-if="referenceOnly" class="hint">角色图用于核对身份。非人替身沿用模型和走位轨道，不使用人形骨架。</p>
      <p v-else class="hint">角色图用于核对造型。实时预览使用人偶。Blender 渲染时，已绑定的 GLB 跟随人物动作，「精细白模」使用粘土材质，「电影彩模」保留模型自带贴图。未绑定 GLB 时使用内置角色。</p>
    </div>
  </details>
</template>

<script setup lang="ts">
import { computed, inject, onBeforeUnmount, ref, shallowRef, watch } from "vue";
import { stageCharactersKey, type StageCharacter } from "@lum/node-shared/stageCharacters";
import { appearanceFields, stageCastList } from "@lum/node-shared/filmMemory";
import { useFilmMemory } from "@lum/node-shared/useFilmMemory";
import type { StageCast } from "./stageOutput";

type Reference = NonNullable<StageCast["reference"]>;
const props = defineProps<{
  actorId: string;
  referenceOnly?: boolean;
  cast?: StageCast;
  disabled: boolean;
  readImage: (image: Reference) => Promise<Blob>;
  uploadRig: (file: File) => Promise<string>;
}>();
const emit = defineEmits<{ update: [value: StageCast]; pending: [active: boolean] }>();
const readCharacters = inject(stageCharactersKey, undefined);
const characters = shallowRef<StageCharacter[]>();
const listed = computed(() => characters.value?.some(item => item.id === props.cast?.reference?.id));
const updatedReference = computed(() => characters.value?.find(item => item.id === props.cast?.reference?.id &&
  (item.path !== props.cast.reference.path || item.name !== props.cast.reference.name)));
const film = useFilmMemory();
const roleNote = computed(() => {
  const id = props.cast?.reference?.id;
  if (!id?.startsWith("film:") || !listed.value) return "";
  const role = stageCastList(film.read()).find(item=>item.id===id)?.role;
  if (!role) return "";

  if (role.image?.path !== props.cast?.reference?.path) return "当前造型已变化，请刷新确认。";
  const stage = role.stages?.find(item => item.id === role.activeStage);
  const fields = role.appearance?.fields;
  return [stage?.name, stage?.note, ...appearanceFields.map(([key, label]) => fields?.[key] && label + " " + fields[key])].filter(Boolean).join(" · ");
});
const picker = ref<HTMLInputElement>();
const opened = ref(false), loading = ref(false), uploading = ref(false);
const catalogError = ref(""), imageError = ref(""), rigError = ref("");
const imageUrl = ref(""), pendingId = ref("");
watch([uploading, pendingId], ([sending, reading]) => emit("pending", sending || !!reading), { flush: "sync" });
let disposed = false, previewPath = "", imageRequest = 0, rigRequest = 0;

function toggle(event: Event) {
  opened.value = (event.currentTarget as HTMLDetailsElement).open;
  if (opened.value && !characters.value) void loadCharacters();
}
async function loadCharacters() {
  if (!readCharacters || loading.value || disposed) return;
  loading.value = true;
  catalogError.value = "";
  try {
    const items = await readCharacters();
    if (!disposed) characters.value = items;
  } catch (cause) {
    if (!disposed) catalogError.value = cause instanceof Error ? cause.message : "角色列表读取失败，请刷新重试。";
  } finally {
    if (!disposed) loading.value = false;
  }
}
function releaseImage() {
  if (imageUrl.value) URL.revokeObjectURL(imageUrl.value);
  imageUrl.value = "";
  previewPath = "";
}
function resetPreview() {
  imageRequest++;
  pendingId.value = "";
  imageError.value = "";
  const reference = props.cast?.reference;
  if (opened.value && reference && previewPath === reference.path) return;
  releaseImage();
  if (opened.value && reference) void preview(reference, false);
}
watch([opened, () => props.actorId, () => props.cast?.reference?.id, () => props.cast?.reference?.path], resetPreview);
function chooseImage(event: Event) {
  if (props.disabled || uploading.value) return;
  const id = (event.target as HTMLSelectElement).value;
  const image = characters.value?.find(item => item.id === id);
  if (!image || id === props.cast?.reference?.id) return resetPreview();
  bindImage(image);
}
function bindImage(image: StageCharacter) {
  const { mimeType } = image;
  if (mimeType !== "image/png" && mimeType !== "image/jpeg" && mimeType !== "image/webp") {
    imageError.value = "请选择 PNG、JPEG 或 WebP 角色图";
    return;
  }
  void preview({ ...image, mimeType }, true);
}
async function preview(reference: Reference, bind: boolean) {
  const request = ++imageRequest;
  const actorId = props.actorId;
  pendingId.value = bind ? reference.id : "";
  imageError.value = "";
  try {
    const blob = await props.readImage(reference);
    if (request !== imageRequest || actorId !== props.actorId || !opened.value || (bind && props.disabled)) return;
    releaseImage();
    imageUrl.value = URL.createObjectURL(blob);
    previewPath = reference.path;
    if (bind) emit("update", { ...props.cast, id: actorId, reference: { ...reference } });
  } catch (cause) {
    if (request === imageRequest) imageError.value = cause instanceof Error ? cause.message : "角色图读取失败，请重新选择。";
  } finally {
    if (request === imageRequest) pendingId.value = "";
  }
}
function clearImage() {
  if (!props.cast || props.disabled || uploading.value) return;
  imageRequest++;
  const { reference, ...rest } = props.cast;
  emit("update", { ...rest, id: props.actorId });
}
function clearRig() {
  if (!props.cast || props.disabled || uploading.value) return;
  const { rig, fileName, ...rest } = props.cast;
  emit("update", { ...rest, id: props.actorId });
}
watch([() => props.actorId, () => props.cast?.rig], () => {
  rigRequest++;
  uploading.value = false;
  rigError.value = "";
});
async function upload(event: Event) {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0];
  input.value = "";
  if (!file || disposed || props.disabled || uploading.value || pendingId.value) return;
  const request = ++rigRequest;
  const actorId = props.actorId;
  rigError.value = "";
  uploading.value = true;
  try {
    if (!/\.glb$/i.test(file.name) || !file.size || file.size > 48 * 1024 * 1024) throw new Error("请选择非空且不超过 48 MiB 的 GLB 文件。");
    const rig = await props.uploadRig(file);
    if (request !== rigRequest || props.actorId !== actorId || props.disabled) return;
    if (!/^[a-f0-9]{64}$/.test(rig)) throw new Error("上传返回的模型标识无效，请重试。");
    emit("update", { ...props.cast, id: actorId, rig, fileName: file.name });
  } catch (cause) {
    if (request === rigRequest) rigError.value = cause instanceof Error ? cause.message : "模型上传失败，请重试。";
  } finally {
    if (request === rigRequest) uploading.value = false;
  }
}
onBeforeUnmount(() => {
  disposed = true;
  emit("pending", false);
  imageRequest++;
  rigRequest++;
  releaseImage();
});
</script>

<style scoped lang="scss">
.stageCasting {
  margin: 10px 0;
  padding: 9px 10px;
  border: 1px solid var(--stageLine, #647188);
  border-radius: 12px;
  background: var(--lum-input, #ffffff08);
  font-size: 12px;
  summary {
    cursor: pointer;
    font-size: 13px;
    span { float: right; max-width: 52%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  }
  .controls, .model { display: grid; grid-template-columns: minmax(0, 1fr); gap: 7px; }
  .controls { margin-top: 10px; }
  .model { border-top: 1px solid var(--stageLine); padding-top: 9px; }
  .row {
    display: flex; align-items: center; justify-content: space-between; gap: 7px;
    img { width: 64px; height: 68px; object-fit: contain; border-radius: 6px; background: #0002; }
    button { flex: none; }
    .fileLabel { flex: 1; min-width: 0; overflow-wrap: anywhere; }
  }
  button, select {
    background: var(--stageGlass, #273446); border: 1px solid var(--stageLine, #647188); color: inherit;
    font: inherit; cursor: pointer; min-width: 0; border-radius: 8px; padding: 6px 8px;
    &:disabled { cursor: default; opacity: .5; }
  }
  select, progress { width: 100%; }
  option { color: var(--el-text-color-primary, #f1f4fa); background: var(--el-bg-color, #263342); }
  :is(button, select, summary):focus-visible { outline: 2px solid var(--el-color-primary, #8cafff); outline-offset: 2px; }
  p { margin: 0; line-height: 1.55; overflow-wrap: anywhere; }
  .hint { border-left: 2px solid var(--el-color-primary, #8cafff); padding-left: 8px; }
  [role=alert] { color: var(--el-color-danger, #ffb4b4); }
}
</style>
