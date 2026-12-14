<template>
  <div class="creationTools" :class="{ highlighted: open || taskLabel }">
    <el-dropdown
      ref="dropdown"
      trigger="click"
      placement="top-start"
      :disabled="disabled"
      :showArrow="false"
      maxHeight="min(300px, calc(100dvh - 32px))"
      popperClass="creationToolsPopup"
      @visibleChange="open = $event">
      <button
        ref="trigger"
        type="button"
        class="toolsTrigger"
        :disabled="disabled"
        :aria-label="taskLabel ? '创作工具，当前' + taskLabel : '创作工具'"
        @keydown.esc="closeOnEscape">
        <icon-edit v-if="task === 'adaptation'" :size="16" aria-hidden="true" />
        <icon-movie v-else-if="task === 'review'" :size="16" aria-hidden="true" />
        <icon-script v-else-if="taskLabel" :size="16" aria-hidden="true" />
        <icon-layout-grid v-else :size="16" aria-hidden="true" />
        <span>{{ taskLabel || "创作工具" }}</span>
        <icon-chevron-down v-if="open && !taskLabel" :size="13" aria-hidden="true" />
        <icon-chevron-up v-else-if="!taskLabel" :size="13" aria-hidden="true" />
      </button>
      <template #dropdown>
        <el-dropdown-menu>
          <el-dropdown-item @click="emit('original')">
            <icon-script :size="17" aria-hidden="true" />剧本原创<icon-chevron-right class="toolMark" :size="14" aria-hidden="true" />
          </el-dropdown-item>
          <el-dropdown-item @click="emit('choose', 'adaptation')">
            <icon-edit :size="17" aria-hidden="true" />剧本改编<icon-check v-if="task === 'adaptation'" class="toolMark" :size="15" aria-hidden="true" />
          </el-dropdown-item>
          <el-dropdown-item v-if="codexChat" title="对照选中或 @ 的素材审片，仅预览修改" @click="emit('choose', 'review')">
            <icon-movie :size="17" aria-hidden="true" />智能审片<icon-check v-if="task === 'review'" class="toolMark" :size="15" aria-hidden="true" />
          </el-dropdown-item>
          <el-dropdown-item divided @click="emit('director')">
            <icon-chair-director :size="17" aria-hidden="true" />导演组与岗位<icon-chevron-right class="toolMark" :size="14" aria-hidden="true" />
          </el-dropdown-item>
        </el-dropdown-menu>
      </template>
    </el-dropdown>
    <button v-if="taskLabel" type="button" class="removeTask" :aria-label="'移除' + taskLabel" :disabled="disabled" @click="clearTask"><icon-x :size="14" aria-hidden="true" /></button>
  </div>
</template>

<script setup lang="ts">
import { ref, watch } from "vue";
import { IconChairDirector, IconCheck, IconChevronDown, IconChevronRight, IconChevronUp, IconEdit, IconLayoutGrid, IconMovie, IconScript, IconX } from "@tabler/icons-vue";
import type { DropdownInstance } from "element-plus";

const props = defineProps<{ task?: string; taskLabel?: string; disabled: boolean; codexChat?: boolean }>();
const emit = defineEmits<{ original: []; choose: [task: "adaptation" | "review"]; director: []; clear: [] }>();
const open = ref(false);
const dropdown = ref<DropdownInstance>();
const trigger = ref<HTMLButtonElement>();

watch(() => props.disabled, disabled => {
  if (disabled) dropdown.value?.handleClose();
});

function closeOnEscape(event: KeyboardEvent) {
  if (!open.value) return;
  event.stopPropagation();
  dropdown.value?.handleClose();
}

function clearTask() {
  dropdown.value?.handleClose();
  emit("clear");
  trigger.value?.focus({ preventScroll: true });
}
</script>

<style lang="scss">
.creationTools, .creationToolsPopup {
  --tools-accent: #15685a;
  :root[data-lum-theme="black"] & { --tools-accent: #a9e6d6; }
}
.agentConversation .creationTools {
  display: inline-flex;
  align-items: center;
  flex: none;
  border-radius: 8px;
  border: 1px solid var(--lum-line);
  background: color-mix(in srgb, var(--lum-text) 4%, transparent);
  color: var(--lum-text);
  &.highlighted {
    background: color-mix(in srgb, var(--tools-accent) 10%, transparent);
    border-color: color-mix(in srgb, var(--tools-accent) 28%, transparent);
    color: var(--tools-accent);
  }
  .el-dropdown { color: inherit; font: inherit; }
  button {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    min-height: 29px;
    padding: 0 8px;
    color: inherit;
    background: none;
    border: 0;
    font: inherit;
    font-weight: 550;
    white-space: nowrap;
    cursor: pointer;
    &:focus-visible { outline: 2px solid var(--tools-accent); }
    &:enabled:hover { background: color-mix(in srgb, var(--lum-text) 6%, transparent); }
    &:disabled { opacity: .6; cursor: not-allowed; }
  }
  .removeTask { padding: 0 6px; }
  @container composer (max-width: 354px) {
    button { padding: 0 5px; gap: 3px; }
  }
}
.creationToolsPopup.el-popper {
  .el-dropdown-menu { width: min(226px, calc(100vw - 26px)); padding: 7px; box-sizing: border-box; }
  .el-dropdown-menu .el-dropdown-menu__item {
    gap: 10px;
    margin: 0;
    padding: 0 10px;
    min-height: 37px;
    color: var(--lum-text);
    font-size: 13px;
    svg { flex: none; margin: 0; }
    .toolMark { margin-left: auto; }
    &.is-disabled { opacity: .6; }
    &:not(.is-disabled):is(:hover, :focus, :focus-visible) {
      color: var(--tools-accent);
      background: color-mix(in srgb, var(--tools-accent) 12%, transparent);
      box-shadow: none;
    }
  }
}
</style>
