<template>
  <div ref="pickerRoot" v-click-outside="() => close()" class="directorPicker" @keydown.esc="escapePicker">
    <div class="directorChip" :class="{ isSelected: !!modelValue }">
      <button
        ref="trigger"
        class="directorTrigger"
        type="button"
        :disabled="disabled"
        :aria-expanded="visible"
        :aria-controls="visible ? pickerId : undefined"
        :aria-label="modelValue ? `选择导演，当前 ${chipLabel}` : '导演执行'"
        :title="chipLabel"
        @click="visible ? close(true) : open()">
        <icon-chair-director :size="15" aria-hidden="true" />
        <span>{{ chipLabel }}</span>
        <icon-chevron-down :size="13" aria-hidden="true" />
      </button>
      <button v-if="modelValue" class="directorRemove" type="button" aria-label="关闭导演执行" :disabled="disabled" @click="choose(undefined)">
        <icon-x :size="14" aria-hidden="true" />
      </button>
    </div>

    <section v-if="visible" :id="pickerId" class="directorPopup" :aria-labelledby="`${pickerId}-title`" :style="{ maxHeight: popupHeight + 'px' }">
      <div class="directorHeader">
        <strong :id="`${pickerId}-title`">导演执行</strong>
        <button class="directorImport" type="button" :disabled="disabled || importing" title="支持 JSON、Markdown 或 TXT" @click="fileInput?.click()">
          <icon-upload :size="14" aria-hidden="true" />
          {{ importing ? "正在导入…" : "导入导演" }}
        </button>
        <input ref="fileInput" type="file" accept=".json,.md,.markdown,.txt" hidden :disabled="disabled || importing" @change="selectFile" />
      </div>

      <button class="directorOption directorAuto" type="button" :aria-pressed="modelValue === 'auto'" @click="choose('auto')">
        <directorAvatar class="directorOptionAvatar" directorId="auto" />
        <span class="directorOptionText"><strong>自动匹配</strong><small>根据本轮任务挑选合适的导演角色</small></span>
        <icon-check v-if="modelValue === 'auto'" :size="16" aria-hidden="true" />
      </button>

      <input ref="searchInput" v-model="query" class="directorSearch" type="search" aria-label="搜索导演" placeholder="搜索导演名称、类型或用途" />
      <p v-if="error" class="directorError" role="alert">{{ error }}</p>

      <div class="directorOptions">
        <p v-if="!profileGroups.size" class="directorEmpty" role="status">没有匹配的导演</p>
        <div v-for="[category, members] in profileGroups" :key="category" class="directorGroup" role="group" :aria-label="category">
          <div class="directorCategory" aria-hidden="true">{{ category }}</div>
          <button v-for="profile in members" :key="profile.id" class="directorOption" type="button" :aria-pressed="modelValue === profile.id" @click="choose(profile.id)">
            <directorAvatar class="directorOptionAvatar" :directorId="profile.id" />
            <span class="directorOptionText"><strong>{{ profile.name }}</strong><small>{{ profile.description }}</small></span>
            <icon-check v-if="modelValue === profile.id" :size="16" aria-hidden="true" />
          </button>
        </div>
      </div>
    </section>
  </div>
</template>

<script setup lang="ts">
import { computed, nextTick, ref, useId, watch } from "vue";
import { IconChairDirector, IconCheck, IconChevronDown, IconUpload, IconX } from "@tabler/icons-vue";
import { ClickOutside as vClickOutside } from "element-plus";
import directorAvatar from "./directorAvatar.vue";
import type { DirectorProfile } from "./directorProfiles";

const props = defineProps<{ profiles: readonly DirectorProfile[]; disabled?: boolean; importing?: boolean; error?: string }>();
const modelValue = defineModel<string>();
const emit = defineEmits<{ import: [file: File] }>();
const pickerId = useId();
const visible = ref(false);
const query = ref("");
const popupHeight = ref(260);
const pickerRoot = ref<HTMLElement>();
const trigger = ref<HTMLButtonElement>();
const searchInput = ref<HTMLInputElement>();
const fileInput = ref<HTMLInputElement>();

const chipLabel = computed(() => {
  if (modelValue.value === "auto") return "导演执行 · 自动匹配";
  return props.profiles.find(profile => profile.id === modelValue.value)?.name ?? "导演执行";
});

const profileGroups = computed(() => {
  const groups = new Map<string, DirectorProfile[]>();
  const search = query.value.trim().toLowerCase();
  for (const profile of props.profiles) {
    if (search && ![profile.name, profile.category, profile.description, ...profile.keywords].some(text => text.toLowerCase().includes(search))) continue;
    const group = groups.get(profile.category) ?? [];
    group.push(profile);
    groups.set(profile.category, group);
  }
  return groups;
});

function open() {
  if (props.disabled) return;
  visible.value = true;
  void nextTick(() => {
    if (popupHeight.value >= 150) searchInput.value?.focus({ preventScroll: true });
  });
}

function close(restoreFocus = false) {
  visible.value = false;
  query.value = "";
  if (restoreFocus) trigger.value?.focus();
}

function escapePicker(event: KeyboardEvent) {
  if (!visible.value || event.isComposing) return;
  event.preventDefault();
  event.stopPropagation();
  close(true);
}

function choose(id: string | undefined) {
  modelValue.value = id;
  close(true);
}

function selectFile(event: Event) {
  const input = event.currentTarget as HTMLInputElement;
  const file = input.files?.[0];
  input.value = "";
  if (file && !props.disabled && !props.importing) emit("import", file);
}

watch(visible, (isOpen, _previous, onCleanup) => {
  const root = pickerRoot.value;
  const conversation = root?.closest(".agentConversation");
  const composer = root?.closest(".messageInput");
  if (!isOpen || !root || !conversation || !composer) return;
  const fitPopup = () => {
    const room = root.getBoundingClientRect().top - conversation.getBoundingClientRect().top;
    popupHeight.value = Math.max(36, Math.floor(room - 16));
  };
  fitPopup();
  const observer = new ResizeObserver(fitPopup);
  observer.observe(conversation);
  observer.observe(composer);
  onCleanup(() => observer.disconnect());
});
watch(() => props.disabled, disabled => { if (disabled) close(); });
defineExpose({ open });
</script>

<style lang="scss" scoped>
.directorPicker {
  position: relative;
  min-width: 0;
  padding: 4px 8px 0;

  button:focus-visible, input:focus-visible {
    outline: 2px solid var(--el-color-primary);
    outline-offset: -2px;
  }

  .directorChip {
    display: inline-flex;
    align-items: stretch;
    max-width: 100%;
    border: 1px solid var(--el-border-color-light);
    border-radius: var(--el-border-radius-base);
    background: var(--el-fill-color-light);

    &.isSelected {
      border-color: var(--el-color-primary-light-7);
      background: var(--el-color-primary-light-9);
    }

    .directorTrigger, .directorRemove {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      min-height: 28px;
      padding: 0 6px;
      border: 0;
      border-radius: var(--el-border-radius-base);
      background: transparent;
      color: var(--el-text-color-primary);
      font: inherit;
      font-size: 12px;
      cursor: pointer;

      &:hover:not(:disabled) { background: var(--el-fill-color); }
      &:disabled { color: var(--el-text-color-disabled); cursor: not-allowed; }
      svg { flex-shrink: 0; }
    }

    .directorTrigger {
      gap: 4px;
      min-width: 0;
      span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    }

    .directorRemove { width: 28px; flex-shrink: 0; color: var(--el-text-color-secondary); }
  }

  .directorPopup {
    position: absolute;
    z-index: 22;
    right: 0;
    bottom: calc(100% + 8px);
    left: 0;
    display: flex;
    flex-direction: column;
    box-sizing: border-box;
    gap: 8px;
    overflow: auto;
    padding: 8px;
    border: 1px solid var(--el-border-color-light);
    border-radius: calc(var(--el-border-radius-base) * 2);
    background: var(--el-bg-color-overlay);
    box-shadow: var(--el-box-shadow-light);
    color: var(--el-text-color-primary);
    font-size: 13px;

    > :not(.directorOptions) { flex-shrink: 0; }

    .directorHeader {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      padding: 0 4px;

      .directorImport {
        display: inline-flex;
        align-items: center;
        gap: 4px;
        min-height: 28px;
        padding: 0 8px;
        border: 1px solid var(--el-border-color-light);
        border-radius: var(--el-border-radius-base);
        background: var(--el-fill-color-light);
        color: inherit;
        font: inherit;
        font-size: 12px;
        cursor: pointer;

        &:hover:not(:disabled) { background: var(--el-fill-color); }
        &:disabled { color: var(--el-text-color-disabled); cursor: not-allowed; }
      }
    }

    .directorSearch {
      width: 100%;
      min-height: 32px;
      box-sizing: border-box;
      padding: 4px 8px;
      border: 1px solid var(--el-border-color-light);
      border-radius: var(--el-border-radius-base);
      background: var(--el-fill-color-light);
      color: inherit;
      font: inherit;

      &::placeholder { color: var(--el-text-color-secondary); }
    }

    .directorOption {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      width: 100%;
      padding: 6px 8px;
      border: 1px solid transparent;
      border-radius: var(--el-border-radius-base);
      background: transparent;
      color: inherit;
      font: inherit;
      text-align: left;
      cursor: pointer;

      &:hover { background: var(--el-fill-color-light); }
      &[aria-pressed="true"] {
        border-color: var(--el-color-primary-light-7);
        background: var(--el-color-primary-light-9);
        > svg { flex-shrink: 0; color: var(--el-color-primary); }
        .directorOptionAvatar { border-color: var(--el-color-primary-light-5); }
      }

      .directorOptionText {
        display: grid;
        flex: 1;
        gap: 2px;
        min-width: 0;
        overflow-wrap: anywhere;

        small { color: var(--el-text-color-secondary); font-size: 12px; }
      }
    }

    .directorAuto { border-color: var(--el-border-color-light); }
    .directorError, .directorEmpty { margin: 0; padding: 4px 8px; color: var(--el-text-color-secondary); }
    .directorError { color: var(--el-color-danger); }

    .directorOptions {
      min-height: 52px;
      max-height: min(300px, 42dvh);
      overflow: auto;
      overscroll-behavior: contain;

      .directorGroup + .directorGroup { margin-top: 8px; }
      .directorCategory { padding: 4px 8px; color: var(--el-text-color-secondary); font-size: 12px; }
    }
  }
}
</style>
