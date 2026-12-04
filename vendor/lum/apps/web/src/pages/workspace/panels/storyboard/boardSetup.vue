<template>
  <section class="boardSetup" :class="{ setupInDialog: inDialog }" aria-label="新建分镜作品">
    <form class="setupForm" @submit.prevent="submit">
      <header v-if="!inDialog">
        <h2>新建分镜作品</h2>
        <button class="openButton" type="button" :disabled="busy" @click="emit('open')">打开当前项目作品</button>
      </header>
      <fieldset :disabled="busy">
        <div class="formRow">
          <label class="fieldGroup"><span>作品名称</span>
            <input v-model="draft.title" required autocomplete="off" placeholder="输入作品名称" />
          </label>
          <label class="fieldGroup"><span>画幅</span>
            <select v-model="draft.ratio">
              <option v-for="ratio in boardRatios" :key="ratio" :value="ratio">{{ ratio }}</option>
            </select>
          </label>
        </div>
        <div class="fieldGroup">
          <span :id="kindLabel">作品类型</span>
          <div class="kindChoices" role="group" :aria-labelledby="kindLabel">
            <button v-for="kind in kinds" :key="kind.id" type="button" :aria-pressed="draft.kind === kind.id"
              @click="draft.kind = kind.id">{{ kind.label }}</button>
          </div>
        </div>
        <label class="fieldGroup"><span>故事梗概</span>
          <textarea v-model="draft.synopsis" rows="2" placeholder="故事发生在哪里？主角想要什么？" />
        </label>
        <div class="fieldGroup">
          <span :id="styleLabel">作品风格</span>
          <div class="styleChoices" role="group" :aria-labelledby="styleLabel">
            <button v-for="style in boardStyles" :key="style.id" type="button" :title="style.prompt"
              :aria-pressed="draft.styleId === style.id" @click="draft.styleId = style.id">
              <img :src="style.image" alt="" loading="lazy" />
              <span>{{ style.name }}</span>
            </button>
            <button class="customStyle" type="button" :aria-pressed="custom" @click="draft.styleId=boardCustomStyleId">
              <icon-pencil :size="22" aria-hidden="true" /><span>自定义风格</span>
            </button>
          </div>
          <label v-if="custom" class="fieldGroup"><span>自定义风格描述</span>
            <textarea v-model="draft.customStyle" rows="4" required :maxlength="boardCustomStyleLimit" placeholder="例如：低饱和暖灰色，窗边自然柔光，35mm 胶片颗粒，人物肤色真实" />
          </label>
          <p v-else class="styleDescription">{{ selectedStyle?.prompt }}</p>
        </div>
        <p v-if="error" class="setupError" role="alert">{{ error }}</p>
        <footer>
          <button v-if="inDialog" type="button" class="cancelButton" @click="emit('cancel')">取消</button>
          <button class="createButton" type="submit" :disabled="!canCreate">{{ busy ? '正在处理…' : '创建作品' }}</button>
        </footer>
      </fieldset>
    </form>
  </section>
</template>

<script setup lang="ts">
import { computed, reactive, useId } from "vue";
import { IconPencil } from "@tabler/icons-vue";
import { boardCustomStyleId, boardCustomStyleLimit, boardRatios, boardStyles, type BoardSetupInput } from "./boardProject";

const props = defineProps<{ busy?: boolean; error?: string; initialTitle?: string; inDialog?: boolean }>();
const emit = defineEmits<{ create: [input: BoardSetupInput]; open: []; cancel: [] }>();
const kindLabel = useId(), styleLabel = useId();
const kinds = [{ id: "film", label: "单片" }, { id: "series", label: "剧集" }] as const;
const draft = reactive<BoardSetupInput>({ title: props.initialTitle ?? "", synopsis: "", kind: "film", ratio: "16:9", styleId: boardStyles[0]!.id, customStyle: "" });
const selectedStyle = computed(() => boardStyles.find(style => style.id === draft.styleId));

const custom = computed(() => draft.styleId === boardCustomStyleId);
const canCreate = computed(() => !!draft.title.trim() && (!custom.value || !!draft.customStyle?.trim()));

function submit() {
  if (!props.busy && canCreate.value) emit("create", { ...draft, title: draft.title.trim(), synopsis: draft.synopsis.trim(), customStyle: custom.value ? draft.customStyle?.trim() : undefined });
}
</script>

<style scoped lang="scss">
.boardSetup {
  box-sizing: border-box;
  width: 100%;
  min-height: 0;
  height: 100%;
  overflow: auto;
  color: var(--el-text-color-primary);

  &:not(.setupInDialog) {
    background: var(--lum-glass-sheen, none), var(--lum-glass, var(--el-bg-color));
    border: 1px solid var(--lum-glass-line, var(--el-border-color));
    border-radius: max(16px, var(--lum-radius, 16px));
    box-shadow: var(--lum-glass-shadow, var(--el-box-shadow-light));
    backdrop-filter: var(--lum-glass-filter, none);
  }

  .setupForm {
    box-sizing: border-box;
    max-width: 780px;
    margin: auto;
    padding: clamp(18px, 4vw, 44px);
    button, input, select, textarea { box-sizing: border-box; font: inherit; color: inherit; }
    button { cursor: pointer; }
    button:disabled { cursor: default; opacity: .55; }
    button:focus-visible, select:focus-visible, input:focus-visible, textarea:focus-visible {
      outline: 2px solid var(--el-color-primary);
      outline-offset: 2px;
    }
    header, footer { display: flex; align-items: center; gap: 12px; }
    header {
      justify-content: space-between;
      flex-wrap: wrap;
      padding-bottom: 16px;
      border-bottom: 1px solid var(--el-border-color);
      h2 { margin: 0; font-size: 21px; font-weight: 650; }
      .openButton { padding: 4px 0; border: 0; background: transparent; color: var(--el-color-primary); }
    }
    fieldset { display: grid; gap: 20px; margin: 20px 0 0; padding: 0; min-width: 0; border: 0; }
    .formRow { display: grid; grid-template-columns: minmax(0, 1fr) minmax(74px, 24%); gap: 14px; }
    .fieldGroup {
      display: grid;
      align-content: start;
      gap: 8px;
      min-width: 0;
      > span { font-weight: 600; font-size: 13px; }
      input, select, textarea {
        width: 100%;
        padding: 8px 10px;
        border: 1px solid var(--el-border-color);
        border-radius: 6px;
        background: var(--el-fill-color-blank);
      }
      textarea { resize: vertical; min-height: 60px; }
      .kindChoices {
        display: flex;
        gap: 8px;
        button {
          padding: 6px 18px;
          border: 1px solid var(--el-border-color);
          border-radius: 5px;
          background: var(--el-bg-color);
          &[aria-pressed="true"] { border-color: var(--el-color-primary); color: var(--el-color-primary); }
        }
      }
      .styleChoices {
        display: grid;
        grid-template-columns: repeat(auto-fit, minmax(min(126px, 100%), 1fr));
        gap: 9px;
        button {
          padding: 0;
          overflow: hidden;
          border: 1px solid var(--el-border-color);
          border-radius: 6px;
          background: var(--el-fill-color-light);
          text-align: left;
          &[aria-pressed="true"] { outline: 2px solid var(--el-color-primary); outline-offset: -2px; color: var(--el-color-primary); }
          &:focus-visible { outline-offset: 2px; }
          img { display: block; width: 100%; aspect-ratio: 2.15; object-fit: cover; }
          span { display: block; padding: 5px 9px; font-size: 12px; }
        }
      }
      .customStyle svg { display: block; margin: 16px auto 12px; color: var(--el-text-color-secondary); }
      .styleDescription { margin: 0; font-size: 12px; color: var(--el-text-color-secondary); line-height: 1.5; }
    }
    .setupError { margin: 0; color: var(--el-color-danger); }
    footer { justify-content: flex-end; }
    .createButton {
      border: 0;
      border-radius: 6px;
      padding: 8px 22px;
      background: var(--lum-accent, var(--el-color-primary));
      color: var(--lum-on-accent, var(--el-color-white));
    }
    .cancelButton { border: 1px solid var(--el-border-color); border-radius: 6px; padding: 7px 14px; background: var(--el-bg-color); }
  }
  &.setupInDialog {
    max-height: min(70vh, 640px);
    .setupForm {
      padding: 4px 3px;
      fieldset { margin-top: 0; }
    }
  }
}
</style>
