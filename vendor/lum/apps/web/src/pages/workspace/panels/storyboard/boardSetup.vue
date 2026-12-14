<template>
  <section class="boardSetup" :class="{ setupInDialog: inDialog }" aria-label="新建分镜作品">
    <form class="setupForm" @submit.prevent="submit">
      <header v-if="!inDialog">
        <h2><icon-movie :size="24" aria-hidden="true" /> 新建分镜作品</h2>
        <button class="openButton" type="button" :disabled="busy" @click="emit('open')" title="重新读取当前项目中的分镜作品"><icon-refresh :size="15" aria-hidden="true" /> 重新读取</button>
      </header>
      <fieldset :disabled="busy">
        <div class="workFields">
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
                @click="draft.kind = kind.id"><component :is="kind.id === 'film' ? IconMovie : IconStack2" :size="16" aria-hidden="true" />{{ kind.label }}</button>
            </div>
          </div>
          <label class="fieldGroup synopsis"><span>故事梗概 <small>选填</small></span>
            <textarea v-model="draft.synopsis" rows="4" placeholder="故事发生在哪里？主角想要什么？" />
          </label>
        </div>
        <div class="fieldGroup styleField">
          <span :id="styleLabel">作品风格</span>
          <p v-if="projectArt" class="styleDescription">项目当前使用「{{ projectArt }}」。在视觉导演中将项目美术风格改为「沿用原设置」，即可使用下方选择的作品风格。</p>
          <div class="styleChoices" role="group" :aria-labelledby="styleLabel">
            <button v-for="style in boardStyles" :key="style.id" type="button" :title="style.prompt"
              :aria-pressed="draft.styleId === style.id" @click="draft.styleId = style.id">
              <img v-if="style.image" :src="style.image" alt="" loading="lazy" />
              <span v-else class="artSwatch" :class="style.id" aria-hidden="true"></span>
              <icon-check v-if="draft.styleId === style.id" class="check" :size="13" aria-hidden="true" />
              <span>{{ style.name }}</span>
            </button>
            <button class="customStyle" type="button" :aria-pressed="custom" @click="draft.styleId=boardCustomStyleId">
              <span class="customIcon"><icon-pencil :size="22" aria-hidden="true" /></span><span>自定义风格</span>
            </button>
          </div>
          <label v-if="custom" class="fieldGroup"><span>自定义风格描述</span>
            <textarea v-model="draft.customStyle" rows="4" required :maxlength="boardCustomStyleLimit" placeholder="例如：低饱和暖灰色，窗边自然柔光，35mm 胶片颗粒，人物肤色真实" />
          </label>
          <p v-else class="styleDescription" aria-live="polite">{{ selectedStyle?.prompt }}</p>
        </div>
        <p v-if="error" class="setupError" role="alert">{{ error }}</p>
        <footer>
          <button v-if="inDialog" type="button" class="cancelButton" @click="emit('cancel')">取消</button>
          <button class="createButton" type="submit" :disabled="!canCreate">{{ busy ? '正在处理…' : '创建作品' }}<icon-arrow-right v-if="!busy" :size="16" aria-hidden="true" /></button>
        </footer>
      </fieldset>
    </form>
  </section>
</template>

<script setup lang="ts">
import { computed, reactive, useId } from "vue";
import { IconArrowRight, IconCheck, IconMovie, IconPencil, IconRefresh, IconStack2 } from "@tabler/icons-vue";
import { useFilmMemory } from "@lum/node-shared/useFilmMemory";
import { boardArt, boardCustomStyleId, boardCustomStyleLimit, boardRatios, boardStyles, type BoardSetupInput } from "./boardProject";

const props = defineProps<{ busy?: boolean; error?: string; initialTitle?: string; inDialog?: boolean }>();
const emit = defineEmits<{ create: [input: BoardSetupInput]; open: []; cancel: [] }>();
const kindLabel = useId(), styleLabel = useId();
const kinds = [{ id: "film", label: "单片" }, { id: "series", label: "剧集" }] as const;
const draft = reactive<BoardSetupInput>({ title: props.initialTitle ?? "", synopsis: "", kind: "film", ratio: "16:9", styleId: boardStyles[0]!.id, customStyle: "" });
const selectedStyle = computed(() => boardStyles.find(style => style.id === draft.styleId));
const film = useFilmMemory();
const projectArt = computed(() => boardArt(null, film.art()).name);

const custom = computed(() => draft.styleId === boardCustomStyleId);
const canCreate = computed(() => !!draft.title.trim() && (!custom.value || !!draft.customStyle?.trim()));

function submit() {
  if (!props.busy && canCreate.value) emit("create", { ...draft, title: draft.title.trim(), synopsis: draft.synopsis.trim(), customStyle: custom.value ? draft.customStyle?.trim() : undefined });
}
</script>

<style scoped lang="scss">
.boardSetup {
  --lum-text: var(--studio-ink);
  --lum-muted: var(--studio-muted);
  --lum-line: var(--studio-line);
  --lum-link: var(--studio-accent);
  --lum-input: var(--studio-soft);
  --lum-surface: var(--studio-solid);
  --lum-accent: var(--studio-accent);
  --lum-accent-soft: var(--studio-tint);
  --lum-on-accent: var(--studio-solid);
  container: setup / inline-size;
  width: min(100%, 1140px);
  margin-inline: auto;
  box-sizing: border-box;
  color: var(--lum-text);
  font-size: 14px;
  &:not(.setupInDialog) {
    border: 1px solid var(--studio-edge);
    border-radius: 20px;
    background: var(--studio-pane);
    backdrop-filter: var(--studio-blur);
    box-shadow: var(--studio-shadow);
  }
  .setupForm {
    padding: clamp(16px, 3cqw, 34px);
    button, input, select, textarea { box-sizing: border-box; font: inherit; color: inherit; }
    button { cursor: pointer; display: inline-flex; align-items: center; justify-content: center; gap: 6px; }
    button:disabled { cursor: default; opacity: .55; }
    :is(button, input, select, textarea):focus-visible { outline: 2px solid var(--lum-link); outline-offset: 2px; }
    header, footer { display: flex; align-items: center; gap: 12px; flex-wrap: wrap; }
    header {
      justify-content: space-between;
      padding-bottom: 18px;
      border-bottom: 1px solid var(--lum-line);
      h2 {
        display: flex; align-items: center; gap: 12px; margin: 0; font-size: 21px; font-weight: 650;
        svg { color:var(--studio-accent); }
      }
      .openButton {
        padding: 5px 0;
        border: 0;
        background: transparent;
        color: var(--lum-muted);
        font-size: 13px;
        &:hover:enabled { color: var(--lum-link); }
      }
    }
    fieldset {
      display: grid;
      gap: 22px clamp(20px, 4cqw, 48px);
      grid-template-columns: minmax(0, 1fr);
      margin: 22px 0 0;
      padding: 0;
      min-width: 0;
      border: 0;
    }
    .workFields { display: flex; flex-direction: column; gap: 20px; min-width: 0; }
    .formRow { display: grid; grid-template-columns: minmax(0, 1fr) minmax(88px, 25%); gap: 12px; }
    .fieldGroup {
      display: grid;
      grid-template-columns: minmax(0, 1fr);
      align-content: start;
      gap: 9px;
      min-width: 0;
      > span { font-size: 13px; font-weight: 600; }
      small { margin-left: 4px; color: var(--lum-muted); font-weight: 400; }
      input, select, textarea {
        width: 100%;
        min-width: 0;
        padding: 9px 10px;
        border: 1px solid var(--lum-line);
        border-radius: 10px;
        background: var(--lum-input);
        &::placeholder { opacity:1; color:var(--studio-muted); }
        &:focus { background:var(--studio-paper); }
        option { color:var(--studio-ink); background:var(--studio-solid); }
      }
      textarea { resize: vertical; min-height: 84px; line-height: 1.7; }
      .kindChoices {
        display: flex;
        gap: 8px;
        button {
          flex: 1;
          padding: 9px;
          border: 1px solid var(--lum-line);
          border-radius: 7px;
          background: var(--lum-input);
          &:hover:enabled { border-color: var(--lum-muted); }
          &[aria-pressed="true"] { border-color: var(--lum-link); background: var(--lum-accent-soft); color: var(--lum-link); font-weight: 600; }
        }
      }
      .styleChoices {
        display: grid;
        grid-template-columns: repeat(5, minmax(0, 1fr));
        gap: 12px 10px;
        button {
          display: flex;
          flex-direction: column;
          position: relative;
          align-items: stretch;
          justify-content: flex-start;
          gap: 7px;
          padding: 0;
          background: none;
          border: 0;
          border-radius: 7px;
          text-align: left;
          font-size: 12px;
          color: var(--lum-muted);
          img, .artSwatch, .customIcon {
            display: block;
            width: 100%;
            aspect-ratio: 2 / 1;
            object-fit: cover;
            border-radius: 9px;
            background: var(--lum-panel);
            box-sizing: border-box;
          }
          .customIcon { display: grid; place-items: center; border: 1px dashed var(--lum-faint); }
          .check {
            position: absolute;
            top: 4px;
            right: 4px;
            padding: 2px;
            border-radius: 50%;
            background: var(--lum-accent);
            color: var(--lum-on-accent);
            box-shadow: 0 1px 5px #0003;
          }
          &:hover:enabled, &[aria-pressed="true"] { color: var(--lum-text); }
          &:hover:enabled > :first-child { box-shadow: 0 0 0 1px var(--lum-muted); }
          &[aria-pressed="true"] {
            font-weight: 650;
            color:var(--studio-accent);
            > :first-child { box-shadow: 0 0 0 2px var(--lum-surface), 0 0 0 4px var(--lum-link); }
          }
          // 复用视觉导演的九格示例，保留每个画风的固定位置。
          .artSwatch {
            background: url("/director/artExamples.webp") no-repeat;
            background-size: 300% 400%;
            background-position: 0 5.55%;
            &.cartoon3d { background-position: 100% 5.55%; }
            &.anime { background-position: 0 50%; }
            &.western { background-position: 100% 50%; }
            &.toon3d { background-position: 50% 94.45%; }
            &.clay { background-position: 100% 94.45%; }
          }
        }
      }
      .styleDescription { margin: 0; font-size: 12px; color: var(--lum-muted); line-height: 1.6; overflow-wrap: anywhere; }
    }
    .setupError { grid-column: 1/-1; margin: 0; color: var(--el-color-danger); }
    footer { grid-column: 1/-1; justify-content: flex-end; border-top: 1px solid var(--lum-line); padding-top: 18px; }
    .createButton {
      border: 0;
      border-radius: 11px;
      padding: 11px 22px;
      background: var(--lum-accent);
      color: var(--lum-on-accent);
      font-weight: 600;
      &:hover:enabled { background: color-mix(in srgb, var(--lum-accent) 90%, var(--lum-surface)); }
    }
    .cancelButton { border: 1px solid var(--lum-line); border-radius: 7px; padding: 9px 14px; background: var(--lum-panel); }
    @container setup (min-width: 846px) {
      fieldset { grid-template-columns: minmax(0, 1fr) minmax(0, 1.65fr); }
      .synopsis { flex: 1; align-content: stretch; grid-template-rows: auto minmax(156px, 1fr); }
    }
    @container setup (max-width: 580px) {
      .fieldGroup .styleChoices { grid-template-columns: repeat(3, minmax(0, 1fr)); }
    }
    @container setup (max-width: 350px) {
      .fieldGroup .styleChoices { grid-template-columns: repeat(2, minmax(0, 1fr)); }
    }
  }
  &.setupInDialog {
    max-height: min(70vh, 640px);
    overflow: auto;
    .setupForm {
      padding: 4px 4px 0;
      fieldset { margin-top: 0; }
      footer { position: sticky; bottom: 0; padding-block: 10px; background: var(--lum-surface); }
    }
  }
}
</style>
