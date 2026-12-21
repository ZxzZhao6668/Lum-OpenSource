<template>
  <el-popover v-if="readCharacters" v-model:visible="opened" trigger="click" :placement="menu ? 'left' : 'bottom-start'"
    :appendTo="menu" :width="280" :persistent="false" :disabled="disabled" :popperStyle="{ maxWidth: 'calc(100vw - 24px)' }">
    <template #reference>
      <button ref="trigger" type="button" class="actorTrigger" :class="{ bound: binding, warning }"
        :disabled="disabled" :title="title" :aria-label="title" :aria-expanded="opened">
        <icon-user-check v-if="binding" :size="16" /><span>{{ binding?.name || "绑定角色" }}</span>
      </button>
    </template>
    <div class="actorOptions" @keydown.esc.stop="opened = false" @keydown.stop>
      <div class="actorRow">
        <strong>角色与妆造</strong>
        <el-button text size="small" :disabled="disabled || loading" @click="refresh++">刷新</el-button>
      </div>
      <p v-if="binding" :class="{ warning }" role="status">{{ title }}</p>
      <p v-if="catalogError" class="warning" role="alert">{{ catalogError }}</p>
      <p v-else-if="!loading && !characters?.length">请在导演手册为角色设置定妆图，或在资产中心采用角色图。</p>
      <el-select v-if="loading || characters?.length" v-model="selectedId" filterable :teleported="false" :loading="loading" :disabled="disabled || loading"
        aria-label="选择角色或妆造" placeholder="选择角色或妆造">
        <el-option v-for="item in characters" :key="item.id" :value="item.id" :label="item.name + (item.id.startsWith('film:') ? ' · 导演手册' : item.id.startsWith('script:') ? ' · 脚本' : '')" />
      </el-select>
      <template v-if="selected">
        <p v-if="roleNote">{{ roleNote }}</p>
        <img v-if="imageUrl" :src="imageUrl" :alt="selected.name + ' 参考图'" />
        <p v-else-if="imageError" class="warning" role="alert">{{ imageError }}</p>
        <p v-else role="status">正在读取角色图…</p>
      </template>
      <div v-if="binding || selected" class="actorRow">
        <el-button v-if="binding" text size="small" :disabled="disabled" @click="unbind">解除绑定</el-button>
        <el-button v-if="selected && !sameJson(binding, selected)" type="primary" size="small" :disabled="disabled || !imageUrl" @click="bind">
          {{ binding ? "更新绑定" : "绑定角色" }}
        </el-button>
      </div>
    </div>
  </el-popover>
</template>

<script setup lang="ts">
import { computed, inject, ref, shallowRef, watch } from "vue";
import { ElButton, ElOption, ElPopover, ElSelect } from "element-plus";
import { IconUserCheck } from "@tabler/icons-vue";
import { stageCharactersKey, type StageCharacter } from "@lum/node-shared/stageCharacters";
import { appearanceFields, stageCastList } from "@lum/node-shared/filmMemory";
import { useFilmMemory } from "@lum/node-shared/useFilmMemory";
import { useNodeFiles, type WorkspaceFiles } from "@lum/nodes-scaffold/runtime";
import { isCastAsset, nextActorColor, type SceneObject } from "./sceneDocument";
import { actorBindingSchema } from "./sceneValidation";
import { sameJson } from "./sameJson";

const props = defineProps<{ object: SceneObject; objects: SceneObject[]; disabled: boolean }>();
const emit = defineEmits<{ change: [patch: Partial<SceneObject>] }>();
const readCharacters = inject(stageCharactersKey, undefined);
const files = useNodeFiles();
let workspace: WorkspaceFiles | undefined;
const trigger = ref<HTMLButtonElement>();
// 导出菜单里打开的选角弹层留在菜单内，点击选项时不会被父弹层当作外部点击。
const menu = computed(() => trigger.value?.closest<HTMLElement>(".exportMenuPopover") ?? undefined);
const opened = ref(false), loading = ref(false), refresh = ref(0);
const characters = shallowRef<StageCharacter[]>();
const selectedId = ref(""), imageUrl = ref(""), catalogError = ref(""), imageError = ref("");
const failedPath = ref("");
const binding = computed(() => props.object.actorBinding);
const listed = computed(() => characters.value?.find(item => item.id === binding.value?.id));
const selected = computed(() => characters.value?.find(item => item.id === selectedId.value));
const film = useFilmMemory();
const roleNote = computed(() => {
  const id = selected.value?.id;
  if (!id?.startsWith("film:")) return "";
  const role = stageCastList(film.read()).find(item=>item.id===id)?.role;
  if (!role) return "手册角色已移除，请刷新后重选。";

  if (selected.value?.path !== role.image?.path) return "手册造型已变化，请刷新后重选。";
  const stage = role.stages?.find(item => item.id === role.activeStage);
  const fields = role.appearance?.fields;
  return [stage?.name, stage?.note, ...appearanceFields.map(([key, label]) => fields?.[key] && label + " " + fields[key])].filter(Boolean).join(" · ");
});
const warning = computed(() => {
  if (!binding.value) return "";
  if (characters.value && !listed.value) return "绑定已失效，请重新选择";
  if (listed.value && !sameJson(binding.value, listed.value)) return "角色图有更新";
  return failedPath.value === binding.value.path ? "原角色图无法读取" : "";
});
const title = computed(() => binding.value ? (warning.value || "已绑定") + " · " + binding.value.name : "绑定导演手册、脚本或资产中心角色图");

watch([() => props.disabled, () => props.object.id], () => { opened.value = false; });
watch([opened, refresh], async ([open], _previous, onCleanup) => {
  if (!open || !readCharacters) return;
  let active = true;
  onCleanup(() => { active = false; workspace = undefined; });
  loading.value = true;
  catalogError.value = "";
  characters.value = undefined;
  selectedId.value = "";
  try {
    workspace = files.getWorkspaceFiles();
    const items = await readCharacters();
    if (!active) return;
    characters.value = items.flatMap(item => {
      const result = actorBindingSchema.safeParse(item);
      return result.success ? [result.data] : [];
    });
    if (characters.value.length !== items.length) catalogError.value = "部分角色资料无效，已跳过。";
    selectedId.value = listed.value?.id ?? "";
  } catch (error) {
    if (active) catalogError.value = error instanceof Error ? error.message : "角色列表读取失败，请刷新重试。";
  } finally {
    if (active) loading.value = false;
  }
});

// 只预览当前项目已采用的素材，场景里保存的旧路径不直接作为读取目标。
watch([opened, selected], async ([open, item], _previous, onCleanup) => {
  imageUrl.value = "";
  imageError.value = "";
  if (!open || !item) return;
  let active = true;
  try {
    const handle = workspace?.acquireUrl?.(item.path, item.mimeType, undefined, 20 * 1024 * 1024);
    if (!handle) { imageError.value = "当前画布不支持角色图预览。"; return; }
    onCleanup(() => { active = false; handle.release(); });
    const url = await handle.url;
    if (!active) return;
    const image = new Image();
    image.src = url;
    await image.decode();
    if (!active) return;
    if (failedPath.value === item.path) failedPath.value = "";
    imageUrl.value = url;
  } catch {
    if (!active) return;
    if (item.path === binding.value?.path) failedPath.value = item.path;
    imageError.value = "角色图无法读取，请检查图片是否有效且不超过 20 MB。";
  }
});

function bind() {
  const item = selected.value;
  if (props.disabled || !item || !imageUrl.value) return;
  const { object, objects } = props;
  const patch: Partial<SceneObject> = { actorBinding: { ...item } };
  if (object.name === object.asset.name || object.name === binding.value?.name.slice(0, 160)) patch.name = item.name.slice(0, 160);
  const duplicate = objects.some(other => other.id !== object.id && isCastAsset(other.asset) && other.color.toLowerCase() === object.color.toLowerCase());
  if (duplicate || (!binding.value && object.color.toLowerCase() === "#bac5d3")) patch.color = nextActorColor(objects, object.id);
  emit("change", patch);
  opened.value = false;
}
function unbind() {
  if (props.disabled || !binding.value) return;
  const { object } = props;
  emit("change", { actorBinding: undefined, ...(object.name === binding.value.name.slice(0, 160) ? { name: object.asset.name } : {}) });
  opened.value = false;
}
</script>

<style scoped lang="scss">
.actorTrigger {
  display: inline-flex; align-items: center; gap: 4px; flex-shrink: 0; max-width: 110px;
  border: 0; border-radius: 7px; background: transparent; color: inherit; padding: 5px 7px;
  font: inherit; font-size: 12px; cursor: pointer;
  span { overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
  svg { flex-shrink: 0; }
  &.bound { color: var(--el-color-primary); }
  &.warning { color: var(--el-color-warning); }
  &:hover:not(:disabled) { background: var(--el-fill-color); }
  &:disabled { cursor: default; opacity: .4; }
}
.actorOptions {
  display: grid; grid-template-columns: minmax(0, 1fr); gap: 8px; font-size: 12px;
  .actorRow { display: flex; align-items: center; justify-content: space-between; gap: 6px; }
  img { width: 100%; height: 132px; object-fit: contain; border-radius: 7px; background: var(--el-fill-color-light); }
  p { margin: 0; line-height: 1.5; overflow-wrap: anywhere; color: var(--el-text-color-regular); }
  .warning { color: var(--el-color-warning); }
}
</style>
