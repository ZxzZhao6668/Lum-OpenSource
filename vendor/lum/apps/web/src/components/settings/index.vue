<template>
  <el-dialog v-model="visible" title="设置" width="min(1080px, calc(100vw - 32px))" alignCenter appendToBody>
    <div class="settings">
      <aside class="sidebar" aria-label="设置分类">
        <template v-for="item in settingsPanels" :key="item.id">
          <h3 v-if="item.groupLabel" class="settingsGroupLabel">{{ item.groupLabel }}</h3>
          <button
            class="settingsItem"
            :title="item.label"
            type="button"
            :aria-label="item.id === 'about' && hasDesktopUpdate ? `${item.label}，有新版本可用` : item.label"
            :aria-pressed="activePanel.id === item.id"
            @click="activePanel = item">
            <el-badge class="panelIcon" isDot :hidden="item.id !== 'about' || !hasDesktopUpdate">
              <component :is="item.icon" :size="18" aria-hidden="true" />
            </el-badge>
            <span>{{ item.label }}</span>
          </button>
        </template>
      </aside>
      <section class="content" :aria-label="activePanel.label" tabindex="0">
        <h2 class="panelTitle">{{ activePanel.label }}</h2>
        <select v-model="activePanel" class="panelSelector" aria-label="设置分类">
          <option v-for="item in settingsPanels" :key="item.id" :value="item">
            {{ item.label }}{{ item.id === 'about' && hasDesktopUpdate ? ' · 有新版本可用' : '' }}
          </option>
        </select>
        <div ref="panelContent" class="panelContent">
          <transition name="el-fade-in" mode="out-in">
            <keep-alive include="personalization">
              <component :is="activePanel.component" v-bind="panelProps" />
            </keep-alive>
          </transition>
        </div>
      </section>
    </div>
  </el-dialog>
</template>

<script setup lang="ts">
import { computed, defineAsyncComponent, shallowRef, watch } from "vue";
import { hasDesktopUpdate } from "@/stores/desktopUpdate";
import { isLocalWorkspacePage, isMobile } from "@/lib/platform";
import {
  IconSettings,
  IconPhotoVideo,
  IconBuildingStore,
  IconInfoCircle,
  IconCode,
  IconPlugConnected,
  IconUserCog,
  IconSubtitlesAi,
  IconDevices,
  IconNetwork,
} from "@tabler/icons-vue";

const settingsPanels = [
  { id: "general", label: "通用设置", icon: IconSettings, component: defineAsyncComponent(() => import("./panels/general/index.vue")) },
  {
    id: "languageModel",
    label: "文本模型",
    icon: IconSubtitlesAi,
    groupLabel: "第三方模型",
    component: defineAsyncComponent(() => import("./panels/languageModel/index.vue")),
  },
  { id: "mediaModel", label: "媒体模型", icon: IconPhotoVideo, component: defineAsyncComponent(() => import("./panels/mediaModel/index.vue")) },
  ...(!isMobile && isLocalWorkspacePage
    ? [{ id: "chineseClip", label: "Chinese-CLIP", groupLabel: "本地模型", icon: IconPhotoVideo, component: defineAsyncComponent(() => import("./panels/chineseClip/index.vue")) }]
    : []),
  {
    id: "pluginMarket",
    label: "插件市场",
    icon: IconBuildingStore,
    groupLabel: "市场",
    component: defineAsyncComponent(() => import("./panels/pluginMarket/index.vue")),
  },
  { id: "mcp", label: "MCP", icon: IconPlugConnected, groupLabel: "通讯", component: defineAsyncComponent(() => import("./panels/mcp/index.vue")) },
  { id: "network", label: "网络设置", icon: IconNetwork, component: defineAsyncComponent(() => import("./panels/network/index.vue")) },
  ...(!isMobile
    ? [{ id: "deviceLink", label: "设备互联", icon: IconDevices, component: defineAsyncComponent(() => import("./panels/deviceLink/index.vue")) }]
    : []),
  {
    id: "personalization",
    label: "个性化",
    icon: IconUserCog,
    groupLabel: "其他",
    component: defineAsyncComponent(() => import("./panels/personalization/index.vue")),
  },
  { id: "developer", label: "开发者选项", icon: IconCode, component: defineAsyncComponent(() => import("./panels/developer/index.vue")) },
  { id: "about", label: "关于", icon: IconInfoCircle, component: defineAsyncComponent(() => import("./panels/about/index.vue")) },
];
const activePanel = shallowRef(settingsPanels[0]!);
const panelContent = shallowRef<HTMLElement>();
const visible = defineModel<boolean>({ default: false });
const startOnInstalledSkills = shallowRef(false);
const panelProps = computed(() => {
  const id = activePanel.value.id;
  if (id === "general") return { onOpenSkills: openSkills };
  if (id === "pluginMarket") return { visible: visible.value, startOnInstalledSkills: startOnInstalledSkills.value };
  return ["chineseClip", "languageModel", "mediaModel", "personalization", "deviceLink", "about"].includes(id) ? { visible: visible.value } : {};
});
watch(activePanel, panel => {
  if (panel.id !== "pluginMarket") startOnInstalledSkills.value = false;
  panelContent.value?.scrollTo({ top: 0, behavior: "instant" });
});

function openSkills() {
  startOnInstalledSkills.value = true;
  openPanel("pluginMarket");
}

function openPanel(id: string) {
  const panel = settingsPanels.find(item => item.id === id);
  if (!panel) return false;
  activePanel.value = panel;
  visible.value = true;
  return true;
}

defineExpose({ openPanel });
</script>

<style lang="scss" scoped>
.settings {
  display: grid;
  grid-template-columns: clamp(156px, 19%, 192px) minmax(0, 1fr);
  height: min(780px, 80dvh, calc(100dvh - 112px));
  border-top: 1px solid var(--lum-line);
  color: var(--lum-text);
  --settingsSecondary: color-mix(in srgb, var(--lum-text) 22%, var(--lum-muted));
  overflow: hidden;

  .sidebar {
    min-height: 0;
    overflow-y: auto;
    padding: 15px 12px 12px 0;
    border-inline-end: 1px solid var(--lum-line);
    scrollbar-width: thin;
    overscroll-behavior: contain;

    .settingsGroupLabel {
      margin: 16px 12px 5px;
      color: var(--settingsSecondary);
      font-size: 12px;
      font-weight: 400;
      line-height: 1.5;
    }

    .settingsItem {
      display: flex;
      align-items: center;
      gap: 10px;
      width: 100%;
      padding: 9px 12px;
      margin-bottom: 2px;
      min-height: 37px;
      transition: background var(--lum-motion-duration) var(--lum-ease);
      border: 0;
      border-radius: var(--el-border-radius-base);
      background: transparent;
      color: var(--el-text-color-regular);
      font: inherit;
      text-align: start;
      cursor: pointer;

      .panelIcon {
        display: inline-flex;
        flex-shrink: 0;
        color: var(--settingsSecondary);
      }

      > span {
        min-width: 0;
        overflow-wrap: anywhere;
      }

      &:hover {
        background: var(--el-fill-color-light);
      }

      &[aria-pressed="true"] {
        font-weight: 600;
        background: var(--lum-accent-soft);
        color: var(--lum-text);
        .panelIcon { color: var(--lum-link); }
      }

      &:focus-visible {
        outline: 2px solid var(--lum-link);
        outline-offset: -2px;
      }
    }
  }

  .content {
    display: flex;
    flex-direction: column;
    min-height: 0;
    min-width: 0;
    padding: 0 0 0 clamp(12px, 2vw, 24px);
    overflow: hidden;

    .panelTitle {
      flex-shrink: 0;
      margin: 0;
      padding: 18px 4px;
      font-size: 19px;
      font-weight: 600;
      line-height: 1.4;
    }

    .panelSelector { display: none; }

    .panelContent {
      flex: 1;
      min-height: 0;
      overflow-x: hidden;
      overflow-y: auto;
      overscroll-behavior: contain;
      padding: 3px 12px 24px 4px;
      scrollbar-width: thin;
      scrollbar-gutter: stable;
      --el-text-color-secondary: var(--settingsSecondary);

      overflow-wrap: anywhere;

      :deep(.el-button) { max-width: 100%; height: auto; min-height: var(--el-component-size); white-space: normal; }
      :deep(.el-button > span) { min-width: 0; white-space: normal; overflow-wrap: anywhere; }
      :deep(.el-form-item__content) { min-width: 0; }
      :deep(pre) { max-width: 100%; white-space: pre-wrap; overflow-wrap: anywhere; }

      > :deep(.el-fade-in-enter-active),
      > :deep(.el-fade-in-leave-active) {
        transition-duration: 100ms;
      }
    }
  }

  @media (max-width: 700px) {
    grid-template-columns: minmax(0, 1fr);
    height: calc(100dvh - 116px);
    .sidebar { display: none; }
    .content {
      padding: 0;
      .panelTitle { display: none; }
      .panelSelector {
        flex: none;
        display: inline-flex;
        align-items: center;
        margin: 12px 2px;
        padding: 8px 12px;
        color: var(--lum-text);
        background: var(--lum-panel);
        font: inherit;
        font-weight: 600;
        border: 1px solid var(--lum-line);
        border-radius: var(--lum-control-radius);
      }
      .panelContent { padding-inline: 4px; scrollbar-gutter: auto; }
    }
  }
}
</style>
