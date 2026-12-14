<template>
  <nav v-if="context" class="canvasProjectTools" :class="{ expanded }" aria-label="项目工具" @keydown.esc.stop.prevent="closeMenu">
    <button ref="launcher" type="button" class="canvasProjectToolsToggle" aria-label="项目工具"
      :aria-expanded="expanded" :aria-controls="menuId" title="项目工具" @click="expanded = !expanded">
      <svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
        <rect x="3" y="4.5" width="18" height="15" rx="2.5" />
        <path d="M9 4.5v15M13 9h4m-4 4h4" />
      </svg>
      <span>项目工具</span>
    </button>
    <div :id="menuId" class="canvasProjectToolsMenu" :hidden="!expanded">
      <button type="button" class="canvasProjectTrigger" aria-haspopup="dialog" :title="context.projectName" @click="requestAction('projects', $event)">
        <icon-folders :size="16" /><span>{{ context.projectName }}</span><icon-chevron-down :size="14" />
      </button>
      <button type="button" @click="requestAction('home', $event)"><icon-home :size="16" />项目首页</button>
      <button type="button" :aria-expanded="context.materialsOpen" @click="requestAction('manuscripts', $event)"><icon-file-text :size="16" />引用项目稿件</button>
      <button v-if="context.canOpenStoryboard" type="button" title="打开当前剧集的分镜" @click="requestAction('storyboard', $event)">分镜</button>
    </div>
  </nav>
</template>

<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, shallowRef, useId } from "vue";
import { IconChevronDown, IconFileText, IconFolders, IconHome } from "@tabler/icons-vue";

const props = defineProps<{ origin: string }>();
const context = shallowRef<{ projectName: string; canOpenStoryboard: boolean; materialsOpen: boolean }>();
const expanded = ref(false);
const menuId = useId();
const launcher = ref<HTMLButtonElement>();

function dismiss(event: Event) {
  if (expanded.value && event.target instanceof Node && !launcher.value?.parentElement?.contains(event.target)) expanded.value = false;
}

function closeMenu() {
  if (!expanded.value) return;
  expanded.value = false;
  launcher.value?.focus();
}

function requestAction(action: "projects" | "home" | "manuscripts" | "storyboard", event: MouseEvent) {
  if (!(event.currentTarget instanceof HTMLButtonElement)) return;
  const anchorBottom = event.currentTarget.getBoundingClientRect().bottom;
  closeMenu();
  window.parent.postMessage({ type: "lum:projectToolsAction", action, anchorBottom }, props.origin);
}

function receiveContext(event: MessageEvent) {
  if (event.origin !== props.origin || event.source !== window.parent) return;
  const data = event.data;
  if (data?.type === "lum:focusProjectTools") {
    launcher.value?.focus();
    return;
  }
  if (data?.type !== "lum:projectToolsContext" || typeof data.projectName !== "string"
    || typeof data.canOpenStoryboard !== "boolean" || typeof data.materialsOpen !== "boolean") return;
  context.value = { projectName: data.projectName, canOpenStoryboard: data.canOpenStoryboard, materialsOpen: data.materialsOpen };
}

onMounted(() => {
  window.addEventListener("message", receiveContext);
  document.addEventListener("pointerdown", dismiss, true);
  document.addEventListener("focusin", dismiss);
  window.parent.postMessage({ type: "lum:projectToolsMounted", visible: true }, props.origin);
});
onBeforeUnmount(() => {
  window.removeEventListener("message", receiveContext);
  document.removeEventListener("pointerdown", dismiss, true);
  document.removeEventListener("focusin", dismiss);
  window.parent.postMessage({ type: "lum:projectToolsMounted", visible: false }, props.origin);
});
</script>

<style scoped lang="scss">
.canvasProjectTools {
  position: absolute;
  inset-block: 12px 8px;
  inset-inline-end: 12px;
  z-index: 6;
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  gap: 6px;
  inline-size: min(208px, calc(100% - 24px));
  pointer-events: none;
  color: var(--lum-text, var(--el-text-color-primary));
  font-size: 13px;
}

// The open menu sits between the floating chat (1001) and the dialog layer.
.canvasProjectTools.expanded { z-index: 1002; }

.canvasProjectToolsToggle, .canvasProjectToolsMenu {
  box-sizing: border-box;
  border: 1px solid var(--lum-line, var(--el-border-color));
  border-radius: 10px;
  background: var(--lum-surface, var(--el-bg-color));
  box-shadow: var(--lum-shadow, var(--el-box-shadow-light));
  pointer-events: auto;
}

.canvasProjectToolsToggle {
  display: inline-flex;
  flex: none;
  align-items: center;
  justify-content: center;
  gap: 6px;
  min-block-size: 34px;
  padding: 5px 8px;
  color: inherit;
  font: inherit;
  cursor: pointer;
  svg { flex: none; }
}

.canvasProjectToolsToggle:hover,
.canvasProjectToolsToggle[aria-expanded="true"] { background: var(--lum-hover, var(--el-fill-color)); }

.canvasProjectToolsMenu {
  inline-size: 100%;
  min-block-size: 0;
  padding: 6px;
  overflow: auto;
  &:not([hidden]) { display: grid; gap: 2px; }

  > button {
    display: flex;
    align-items: center;
    min-inline-size: 0;
    min-block-size: 36px;
    gap: 10px;
    svg { color: var(--lum-muted); flex-shrink: 0; }
    padding: 6px 8px;
    border: 0;
    border-radius: 7px;
    background: transparent;
    color: inherit;
    font: inherit;
    text-align: start;
    cursor: pointer;

    &:hover, &[aria-expanded="true"] { background: var(--lum-hover, var(--el-fill-color)); }
  }
}

.canvasProjectToolsMenu .canvasProjectTrigger {
  justify-content: space-between;
  gap: 8px;
  font-weight: 600;

  span { flex: 1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
}

@media (max-width: 480px) {
  .canvasProjectToolsToggle { inline-size: 34px; padding: 0; }
  .canvasProjectToolsToggle span { display: none; }
}

@media (max-width: 350px) {
  .canvasProjectTools { inset-inline-end: 4px; }
}
</style>

<style>
body:has(.el-overlay:not([style*="display: none"]) .el-dialog.is-fullscreen) .canvasProjectTools {
  visibility: hidden;
}
</style>
