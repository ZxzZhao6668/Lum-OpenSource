<template>
  <div class="canvasEmpty">
    <div class="emptyHint">
      <icon-click :size="20" stroke="1.7" aria-hidden="true" />
      <span>双击画布 自由生成节点</span>
    </div>
    <div class="emptyActions">
      <button
        v-for="(item, index) in actions"
        :key="item.type"
        class="emptyAction"
        type="button"
        :style="{ '--enterOrder': index }"
        :disabled="!availableNodes.some(node => node.type === (item.nodeType ?? item.type))"
        @pointerenter="moveEdgeGlow"
        @pointermove="moveEdgeGlow"
        @pointerleave="clearEdgeGlow"
        @pointercancel="clearEdgeGlow"
        @pointerdown.stop
        @dblclick.stop
        @click.stop="emit('create', item.type)">
        <component :is="item.icon" class="actionIcon" :size="22" stroke="1.7" aria-hidden="true" focusable="false" />
        <span class="actionLabel" :title="item.label">{{ item.label }}</span>
      </button>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed } from "vue";
import { createVueComponent, IconBox, IconClick, IconFileText, IconPhoto, IconWaveSine } from "@tabler/icons-vue";
import { generalSettings } from "@/stores/settings";
import { mediaNodeMenu } from "../mediaNodeMenu";

const props = defineProps<{ availableNodes: { type: string; label: string }[] }>();
const emit = defineEmits<{ create: [type: string] }>();
const IconFilmSlate = createVueComponent("outline", "film-slate", "FilmSlate", [
  ["path", { d: "M4 11h16v7a2 2 0 0 1 -2 2H6a2 2 0 0 1 -2 -2z" }],
  ["path", { d: "m4 11 -1 -4 15.5 -4 1 4z" }],
  ["path", { d: "m8 5.7 2.1 3m4.1 -4.6 2.1 3" }],
]);
// scriptSetup 打开剧本设定器，确认后创建剧本节点。
const actions = computed<{ type: string; label: string; nodeType?: string; icon: typeof IconFileText }[]>(() => [
  { type: "scriptSetup", label: "剧本生成", nodeType: "remote-scriptNode", icon: IconFileText },
  ...mediaNodeMenu(generalSettings.value.nodeMenu, props.availableNodes).media.map(item => ({
    ...item,
    icon: item.kind === "image" ? IconPhoto : item.kind === "video" ? IconFilmSlate : IconWaveSine,
  })),
  { type: "remote-trumanMap", label: "白模预演", icon: IconBox },
]);

function moveEdgeGlow(event: PointerEvent) {
  const button = event.currentTarget as HTMLButtonElement;
  if (event.pointerType === "touch" || button.disabled) return;
  const bounds = button.getBoundingClientRect();
  button.style.setProperty("--edgeGlowAt", `${(event.clientX - bounds.left) / bounds.width * 100}% ${(event.clientY - bounds.top) / bounds.height * 100}%`);
}

function clearEdgeGlow(event: PointerEvent) {
  const button = event.currentTarget as HTMLButtonElement;
  button.style.removeProperty("--edgeGlowAt");
}
</script>

<style scoped lang="scss">
.canvasEmpty {
  position: absolute;
  inset: 0 var(--canvasFloatGutter, 0px) 0 0;
  z-index: 4;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 32px;
  padding: 24px;
  pointer-events: none;
  user-select: none;

  .emptyHint {
    display: flex;
    align-items: center;
    gap: 12px;
    color: var(--el-text-color-secondary);
    font-size: 14px;
    font-weight: 500;
    animation: emptyEnter 0.32s var(--lum-ease, ease-out) backwards;
  }

  .emptyActions {
    display: flex;
    flex-wrap: wrap;
    justify-content: center;
    gap: 8px;
    max-width: 100%;

    .emptyAction {
      position: relative;
      display: flex;
      align-items: center;
      gap: 12px;
      width: 200px;
      max-width: 100%;
      min-height: 56px;
      padding: 6px 16px;
      border: 1px solid var(--el-border-color-light);
      border-radius: 16px;
      background: var(--el-fill-color-light);
      color: var(--el-text-color-primary);
      font: inherit;
      font-size: 14px;
      font-weight: 600;
      text-align: left;
      cursor: pointer;
      pointer-events: auto;
      // 入场按顺序错开；位移用 translate、scale 独立属性，不和入场动画抢 transform。
      animation: emptyEnter 0.36s var(--lum-ease, ease-out) backwards;
      animation-delay: calc(60ms + var(--enterOrder, 0) * 45ms);
      transition: background-color 0.18s, border-color 0.18s, box-shadow 0.22s, translate 0.22s var(--lum-ease, ease-out), scale 0.14s var(--lum-ease, ease-out);

      @media (any-hover: hover) and (any-pointer: fine) and (prefers-reduced-motion: no-preference) {
        &:hover:not(:disabled)::before {
          content: "";
          position: absolute;
          inset: -1px;
          padding: 1px;
          border-radius: inherit;
          pointer-events: none;
          background: radial-gradient(88px circle at var(--edgeGlowAt), color-mix(in srgb, var(--el-text-color-primary) 48%, transparent), transparent 100%);
          mask: linear-gradient(white 0 0) content-box exclude, linear-gradient(white 0 0);
        }
      }

      &:hover:not(:disabled) {
        background: var(--el-fill-color);
        border-color: var(--el-border-color-darker);
        box-shadow: var(--lum-float-shadow, 0 8px 24px rgb(0 0 0 / 0.12));
        translate: 0 -2px;

        .actionIcon { color: var(--el-text-color-primary); }
      }

      &:active:not(:disabled) {
        translate: 0 0;
        scale: 0.98;
        box-shadow: none;
      }

      &:focus-visible {
        outline: 2px solid var(--el-color-primary);
        outline-offset: 3px;
        .actionIcon { color: var(--el-text-color-primary); }
      }

      &:disabled {
        opacity: 0.45;
        cursor: not-allowed;
      }

      .actionLabel {
        overflow: hidden;
        white-space: nowrap;
        text-overflow: ellipsis;
      }

      .actionIcon {
        flex: none;
        width: 22px;
        height: 22px;
        color: var(--el-text-color-regular);
        pointer-events: none;
        transition: color 0.18s ease;
      }
    }
  }
}

@media (max-height: 450px) {
  .canvasEmpty {
    gap: 10px;
    padding: 12px;

    .emptyHint { font-size: 12px; }
    .emptyActions {
      gap: 4px;
      .emptyAction {
        flex-direction: column;
        justify-content: center;
        gap: 2px;
        width: clamp(52px, calc((100vw - 40px) / 5), 112px);
        min-height: 40px;
        padding: 3px;
        border-radius: 10px;
        font-size: 11px;
        white-space: nowrap;

        .actionIcon {
          width: 18px;
          height: 18px;
        }
      }
    }
  }
}

.workspacePage[data-agent-compact] .canvasEmpty {
  inset: var(--agentRailTop) auto var(--agentRailBottom) 0;
  box-sizing: border-box;
  width: var(--agentRailWidth);
  padding: 0 4px;
  gap: 0;

  .emptyHint { display: none; }
  .emptyActions {
    display: grid;
    width: 100%;
    height: min(100%, 93px);
    grid-template-columns: repeat(2, minmax(0, 1fr));
    grid-auto-rows: minmax(0, 1fr);
    gap: 3px;

    .emptyAction {
      flex-direction: column;
      justify-content: center;
      gap: 1px;
      width: 100%;
      min-height: 0;
      padding: 1px 0;
      border-radius: 8px;
      font-size: 10px;
      white-space: nowrap;

      .actionIcon {
        width: 15px;
        height: 15px;
      }
    }
  }

  @media (max-height: 450px) {
    .emptyActions {
      display: flex;
      flex-flow: column nowrap;
      justify-content: safe center;
      box-sizing: border-box;
      height: auto;
      max-height: 100%;
      padding: 2px;
      overflow: auto;
      overscroll-behavior: contain;
      scrollbar-width: thin;
      pointer-events: auto;

      .emptyAction {
        flex: 0 0 auto;
        flex-direction: row;
        justify-content: flex-start;
        gap: 4px;
        min-height: 26px;
        padding-inline: 4px;
        touch-action: pan-y;
        animation: none;

        &:hover:not(:disabled) { translate: none; }
        &:focus-visible { outline-offset: -2px; }
      }
    }
  }

  @media (min-height: 451px) {
    padding-inline: 8px;

    .emptyActions {
      height: min(100%, 169px);
      gap: 5px;

      .emptyAction {
        font-size: 11px;

        .actionIcon { width: 21px; height: 21px; }
      }
    }
  }
}

// 只写起点：终点取元素自身的样式，禁用项的半透明不会被动画盖掉。
@keyframes emptyEnter {
  from { opacity: 0; transform: translateY(8px); }
}
</style>
