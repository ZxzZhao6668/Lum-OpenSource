<template>
  <div class="editorEmpty" aria-label="文档空状态">
    <div class="emptyContent">
      <div class="emptyIcon" aria-hidden="true"><icon-file-text :size="40" stroke="1.4" /></div>
      <h2>打开项目文档</h2>
      <p>从文件树选择文件或画布节点</p>
      <div v-if="tools" class="emptyActions">
        <button type="button" aria-keyshortcuts="Control+P Meta+P" @click="tools.quickOpen">
          <icon-folder-open :size="17" aria-hidden="true" />快速打开<kbd>Ctrl P</kbd>
        </button>
        <button type="button" aria-keyshortcuts="Control+Shift+F Meta+Shift+F" @click="tools.search">
          <icon-search :size="17" aria-hidden="true" />全文搜索<kbd>Ctrl Shift F</kbd>
        </button>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { inject } from "vue";
import { IconFileText, IconFolderOpen, IconSearch } from "@tabler/icons-vue";
const tools = inject<{ quickOpen: () => void; search: () => void }>("lumDocumentTools");
</script>

<style scoped lang="scss">
.editorEmpty {
  container-type: inline-size;
  display: flex;
  width: 100%;
  height: 100%;
  overflow: auto;
  color: var(--studio-ink);
  text-align: center;

  .emptyContent {
    box-sizing: border-box;
    margin: auto;
    width: min(352px, 100%);
    padding: 28px 16px;
    .emptyIcon {
      position: relative;
      isolation: isolate;
      display: grid;
      place-items: center;
      width: 58px;
      height: 68px;
      margin: 0 auto 24px;
      color: var(--studio-accent);
      &::before, &::after {
        content: "";
        position: absolute;
        inset: 0;
        z-index: -1;
        border-radius: 10px;
        border: 1px solid var(--studio-edge);
        background: var(--studio-paper);
      }
      &::before {
        transform: translate(-8px, 2px) rotate(-12deg);
        border-color: var(--studio-line);
        background: var(--studio-tint);
      }
    }
    h2 { margin: 0 0 8px; font-size: clamp(19px, 5cqi, 24px); font-weight: 600; letter-spacing: .03em; }
    p { margin: 0; font-size: 14px; line-height: 1.65; color: var(--studio-muted); }
  }

  .emptyActions {
    display: grid;
    gap: 8px;
    margin-top: 28px;
    pointer-events: auto;
    button {
      display: flex;
      align-items: center;
      gap: 12px;
      min-height: 48px;
      padding: 10px 16px;
      border: 1px solid var(--studio-edge);
      border-radius: 12px;
      background: var(--studio-soft);
      color: inherit;
      font: inherit;
      font-size: 14px;
      font-weight: 500;
      cursor: pointer;
      &:hover, &:focus-visible { background: var(--studio-hover); border-color: var(--studio-line); }
      &:active { background: var(--studio-tint); }
      &:focus-visible { outline: 2px solid var(--studio-accent); outline-offset: 2px; }
      svg { flex-shrink: 0; color: var(--studio-accent); }
      kbd {
        margin-left: auto;
        padding: 2px 6px;
        border: 1px solid var(--studio-line);
        border-radius: 5px;
        font: 11px/1.5 system-ui, sans-serif;
        color: var(--studio-muted);
        background: var(--studio-paper);
      }
    }
  }
  @container (max-width: 264px) {
    .emptyActions button {
      justify-content: center;
      padding-inline: 4px;
      kbd { display: none; }
    }
  }
}
</style>
