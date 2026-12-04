<template>
  <el-dialog v-model="visible" title="剧本设定器" width="min(1240px, calc(100vw - 32px))" alignCenter appendToBody class="scriptSetupDialog" :showClose="false">
    <div class="setupLayout">
      <aside v-if="showPresets" class="presetPanel" aria-label="爆款预设">
        <h3>爆款预设 Top 8</h3>
        <div class="presetList">
          <button v-for="(preset, index) in presets" :key="preset.label" type="button" class="presetItem" :class="{ active: activePreset === preset.label }" :aria-pressed="activePreset === preset.label" @click="applyPreset(preset.label)">
            <span class="presetBackdrop" :style="presetArtStyle(index)" aria-hidden="true"></span>
            <span class="rank" aria-hidden="true">{{ index + 1 }}</span>
            <span class="presetLabel">{{ preset.label }}</span>
          </button>
        </div>
      </aside>
      <section class="setupMain">
        <header class="setupHeader">
          <h2>剧本设定器</h2>
          <el-button class="closeButton" text :icon="IconX" aria-label="关闭剧本设定器" @click="visible = false" />
        </header>
        <div class="genreStage">
          <genreWheel class="mainWheel" side="left" label="主题材" :selected="mainGenre.label" :options="mainOptions" :artUrl="artUrl" @select="selectMain" />
          <div class="genrePreview" :class="{ hasFusion: fusionGenre }">
            <genreFusion v-if="fusionGenre" :key="fusionKey" :mainImage="artUrl(mainGenre)" :fusionImage="artUrl(fusionGenre)"
              :label="describeGenre(mainGenre) + '，融合' + describeGenre(fusionGenre)">
              <button type="button" ref="fusionAction" class="removeFusion" aria-label="取消融合" title="取消融合" @click="toggleFusion">
                <icon-minus :size="15" aria-hidden="true" />
              </button>
            </genreFusion>
            <template v-else>
              <div class="mainCover">
                <div class="genreOrb"><img :src="artUrl(mainGenre)" :alt="describeGenre(mainGenre)" :title="describeGenre(mainGenre)" /></div>
              </div>
              <button type="button" ref="fusionAction" class="addFusion" aria-label="添加融合题材" title="添加融合题材" @click="toggleFusion">
                <icon-plus :size="24" aria-hidden="true" />
              </button>
            </template>
          </div>
          <genreWheel class="fusionWheel" side="right" label="副题材" :selected="fusionGenre?.label ?? noFusion.label" :options="fusionOptions" :artUrl="artUrl" @select="selectFusion" />
        </div>
        <div class="settingCards">
          <el-popover v-for="field in fields" :key="field.key" trigger="click" placement="top" width="min(380px, calc(100vw - 32px))">
            <template #reference>
              <button type="button" class="settingCard" :title="field.summary()">
                <span class="settingIcon" aria-hidden="true"><component :is="field.icon" :size="17" /></span>
                <span class="settingLabel"><small>{{ field.label }}</small><strong>{{ field.summary() }}</strong></span>
              </button>
            </template>
            <div class="fieldPopover">
              <header><strong>{{ field.label }}</strong><small>{{ field.limit ? `至多 ${field.limit} 项` : "单选" }}</small></header>
              <template v-if="field.key === 'structure'">
                <label>集数 <el-slider v-model="value.episodes" :min="1" :max="30" showInput size="small" /></label>
                <label>每集分钟 <el-slider v-model="value.episodeMinutes" :min="1" :max="15" showInput size="small" /></label>
                <div class="tagList">
                  <button v-for="item in structures" :key="item" type="button" class="tagChoice" :aria-pressed="value.structure === item" @click="value.structure = item">{{ item }}</button>
                </div>
              </template>
              <template v-else-if="field.key === 'style'">
                <div class="styleList" :style="{ '--style-thumbnails': `url(${styleThumbnails})` }">
                  <button v-for="item in styles" :key="item.label" type="button" class="styleItem" :aria-pressed="value.style === item.label" @click="value.style = value.style === item.label ? '' : item.label">
                    <span class="styleThumbnail" :style="{ backgroundPosition: styleThumbnailPosition(item.thumbnailIndex) }" aria-hidden="true"></span>
                    <span class="styleLabel">{{ item.label }}</span>
                  </button>
                </div>
                <el-input v-model="customStyle" size="small" placeholder="其他：自己描述画风，回车确定" aria-label="自定义画风" @keydown.enter="useCustomStyle" />
              </template>
              <template v-else>
                <div class="tagList">
                  <button v-for="item in field.options" :key="item.label" type="button" class="tagChoice" :aria-pressed="value[field.key].includes(item.label)" @click="toggle(field.key, item.label)">{{ item.label }}</button>
                  <button v-for="item in value[field.key].filter(item => !field.options!.some(option => option.label === item))" :key="item" type="button" class="tagChoice" aria-pressed="true" @click="toggle(field.key, item)">{{ item }}</button>
                </div>
                <el-input v-model="custom[field.key]" size="small" placeholder="其他：自己填写，回车添加" :aria-label="'自定义' + field.label" @keydown.enter="addCustom(field.key, $event)" />
              </template>
            </div>
          </el-popover>
        </div>
        <el-input v-model="extra" type="textarea" :autosize="{ minRows: 1, maxRows: 3 }" placeholder="补充一句（可选）：例如主角是谁、想要的结局、必须出现的桥段" aria-label="补充要求" />
        <footer class="setupFooter">
          <label class="presetSwitch"><el-switch v-model="showPresets" size="small" />展示爆款预设</label>
          <span class="spacer" />
          <el-button @click="visible = false">取消</el-button>
          <el-button type="primary" @click="confirm">确认</el-button>
        </footer>
      </section>
    </div>
  </el-dialog>
</template>

<script setup lang="ts">
import { computed, nextTick, reactive, ref, watch } from "vue";
import { IconClockHour4, IconMinus, IconMovie, IconPalette, IconPlus, IconSparkles, IconUsers, IconUserCircle, IconX } from "@tabler/icons-vue";
import genreFusion from "./genreFusion.vue";
import genreWheel from "./genreWheel.vue";
import presetArt from "./presetArt.webp";
import styleThumbnails from "./styleThumbnails.webp";
import { audiences, emptySetup, eras, genres, highlights, limits, presets, roles, structures, styles, toScriptSetup, type SetupOption, type SetupValue } from "./scriptSetupCatalog";

const visible = defineModel<boolean>({ default: false });
const emit = defineEmits<{ confirm: [payload: { setup: ReturnType<typeof toScriptSetup>; value: SetupValue; extra: string }] }>();
const value = reactive<SetupValue>({ ...emptySetup(), genres: [genres[0]!.label] });
const showPresets = ref(true);
const activePreset = ref("");
const extra = ref("");
const customStyle = ref("");
const custom = reactive<Record<string, string>>({});
type ListKey = "audience" | "roles" | "era" | "highlights";

const genreArt = import.meta.glob<string>("./genreArt/*.webp", { eager: true, import: "default", query: "?url" });
const artUrl = (item: SetupOption) => genreArt[`./genreArt/${item.label}.webp`];
const presetArtStyle = (index: number) => ({
  backgroundImage: `url("${presetArt}")`,
  backgroundPosition: `${index % 2 * 100}% ${Math.floor(index / 2) / 3 * 100}%`,
});
const styleThumbnailPosition = (index: number) => `${(index % 4) / 3 * 100}% ${Math.floor(index / 4) * 50}%`;
const describeGenre = (item: SetupOption) => `${item.label} · ${item.hint}`;
const noFusion = { label: "无融合", hint: "仅使用主题材" };
const mainGenre = computed(() => genres.find(item => item.label === value.genres[0])!);
const fusionGenre = computed(() => genres.find(item => item.label === value.genres[1]));
const fusionAction = ref<HTMLButtonElement>();
const fusionKey = computed(() => value.genres.join("|"));
const mainOptions = computed(() => genres.filter(item => item.label !== value.genres[1]));
const fusionOptions = computed(() => [noFusion, ...genres.filter(item => item.label !== value.genres[0])]);
const nextFusion = computed(() => genres[(genres.indexOf(mainGenre.value) + 1) % genres.length]!.label);
function selectMain(label: string) {
  value.genres = fusionGenre.value ? [label, fusionGenre.value.label] : [label];
}
function selectFusion(label: string) {
  value.genres = label === noFusion.label ? [mainGenre.value.label] : [mainGenre.value.label, label];
}
async function toggleFusion() {
  const restoreFocus = document.activeElement === fusionAction.value;
  selectFusion(fusionGenre.value ? noFusion.label : nextFusion.value);
  if (!restoreFocus) return;
  await nextTick();
  fusionAction.value?.focus({ preventScroll: true });
}
// 同步清除手动编辑后的高亮，应用预设时再在所有字段填充完成后选中。
watch(value, () => { activePreset.value = ""; }, { flush: "sync" });

const auto = (items: string[]) => items.length ? items.join("、") : "自动";
const fields: { key: ListKey | "style" | "structure"; label: string; icon: unknown; limit?: number; options?: SetupOption[]; summary: () => string }[] = [
  { key: "audience", label: "目标受众", icon: IconUsers, limit: limits.audience, options: audiences, summary: () => auto(value.audience) },
  { key: "roles", label: "角色设定", icon: IconUserCircle, limit: limits.roles, options: roles, summary: () => auto(value.roles) },
  { key: "era", label: "时代背景", icon: IconClockHour4, limit: limits.era, options: eras, summary: () => auto(value.era) },
  { key: "highlights", label: "核心看点", icon: IconSparkles, limit: limits.highlights, options: highlights, summary: () => auto(value.highlights) },
  { key: "style", label: "画风", icon: IconPalette, summary: () => value.style || "自动" },
  { key: "structure", label: "剧本结构", icon: IconMovie, summary: () => `${value.episodes} 集 · ${value.structure}` },
];
function toggle(key: ListKey, label: string) {
  const list = value[key];
  if (list.includes(label)) { value[key] = list.filter(item => item !== label); return; }
  const limit = limits[key];
  value[key] = list.length >= limit ? [...list.slice(1), label] : [...list, label];
}
function addCustom(key: ListKey, event: Event) {
  if (!(event instanceof KeyboardEvent) || event.isComposing || event.keyCode === 229) return;
  event.preventDefault();
  const label = custom[key]?.trim().slice(0, 20);
  if (!label) return;
  if (!value[key].includes(label)) toggle(key, label);
  custom[key] = "";
}
function useCustomStyle(event: Event) {
  if (!(event instanceof KeyboardEvent) || event.isComposing || event.keyCode === 229) return;
  event.preventDefault();
  const label = customStyle.value.trim().slice(0, 60);
  if (!label) return;
  value.style = label;
  customStyle.value = "";
}
function applyPreset(label: string) {
  const preset = presets.find(item => item.label === label);
  if (!preset) return;
  Object.assign(value, structuredClone(preset.value));
  activePreset.value = label;
}
const payload = computed(() => {
  const plain = JSON.parse(JSON.stringify(value)) as SetupValue;
  return { setup: toScriptSetup(plain, extra.value), value: plain, extra: extra.value.trim() };
});
function confirm() {
  emit("confirm", payload.value);
  visible.value = false;
}
</script>

<style lang="scss" scoped>
:global(.scriptSetupDialog) {
  padding: 0;
  border-radius: 0;
  background: transparent;
  box-shadow: none;
}

:global(.scriptSetupDialog > .el-dialog__header) { display: none; }

.setupLayout {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 12px;
  max-height: calc(100dvh - 32px);
  padding: 2px;
  overflow: auto;
  overscroll-behavior: contain;

  &:has(.presetPanel) { grid-template-columns: clamp(180px, 18vw, 232px) minmax(0, 1fr); }

  .presetPanel, .setupMain {
    min-width: 0;
    border: 1px solid var(--el-border-color);
    border-radius: 16px;
    background: var(--el-bg-color-overlay);
  }

  .presetPanel {
    padding: 16px;
    align-content: start;

    h3 { margin: 0 0 14px; font-size: 15px; font-weight: 650; }

    .presetList {
      display: grid;
      gap: 7px;

      .presetItem {
        position: relative;
        isolation: isolate;
        display: flex;
        align-items: center;
        gap: 9px;
        min-width: 0;
        height: 54px;
        padding: 0 9px;
        overflow: hidden;
        border: 1px solid rgb(255 255 255 / 13%);
        border-radius: 8px;
        background: #23262b;
        color: #f6f7fa;
        font: inherit;
        font-size: 13px;
        font-weight: 600;
        text-align: left;
        cursor: pointer;

        .presetBackdrop {
          position: absolute;
          z-index: -2;
          top: 50%;
          left: 50%;
          width: max(100%, 162px);
          transform: translate(-50%, -50%);
          aspect-ratio: 3;
          background-repeat: no-repeat;
          background-size: 200% 400%;
          pointer-events: none;
        }

        &::after {
          position: absolute;
          z-index: -1;
          inset: 0;
          background: linear-gradient(90deg, rgb(11 13 17 / 93%) 3%, rgb(11 13 17 / 76%) 55%, rgb(11 13 17 / 25%));
          content: "";
          pointer-events: none;
        }

        .rank {
          display: inline-grid;
          flex: 0 0 22px;
          place-items: center;
          height: 22px;
          border: 1px solid rgb(255 255 255 / 22%);
          border-radius: 6px;
          background: rgb(21 25 31 / 72%);
          font-size: 11px;
        }

        .presetLabel { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }

        &:hover, &.active { border-color: var(--el-color-primary-light-3); }
        &:focus-visible { outline: 2px solid var(--el-color-primary); outline-offset: 2px; }
        &.active .rank { border-color: var(--el-color-primary); }
      }
    }
  }

  .setupMain {
    --setupSecondaryText: color-mix(in srgb, var(--el-text-color-secondary) 85%, var(--el-text-color-primary));
    container-type: inline-size;
    display: flex;
    flex-direction: column;
    gap: 16px;
    padding: 17px clamp(12px, 3vw, 22px) 18px;

    .setupHeader {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 10px;

      h2 { margin: 0; color: var(--el-text-color-primary); font-size: 18px; }
      .closeButton { flex: 0 0 34px; height: 34px; padding: 0; border-radius: 8px; }
    }

    .genreStage {
      display: grid;
      grid-template-columns: clamp(64px, 21cqw, 232px) minmax(0, 1fr) clamp(64px, 21cqw, 232px);
      align-items: center;
      flex: 1;
      gap: clamp(5px, 2cqw, 25px);
      padding: 12px 0 20px;
      border-bottom: 1px solid var(--el-border-color-lighter);

      .genrePreview {
        display: flex;
        align-items: center;
        justify-content: center;
        gap: clamp(4px, 0.8vw, 12px);
        min-width: 0;
        padding: 24px clamp(0px, 1cqw - 4px, 5px);

        &.hasFusion { padding-block: 0; }

        .mainCover, .addFusion {
          flex: none;
          aspect-ratio: 1;
          border-radius: 50%;
        }

        .mainCover {
          width: 52%;
          max-width: 215px;
        }

        .genreOrb {
          position: relative;
          width: 100%;
          height: 100%;
          overflow: hidden;
          border-radius: 50%;
          background: var(--el-fill-color-light);
          box-shadow: 0 10px 24px rgb(0 0 0 / 26%), 0 0 15px rgb(153 204 240 / 19%);

          img { display: block; width: 100%; height: 100%; object-fit: cover; }

          &::before {
            position: absolute;
            inset: 0;
            border: 1px solid rgb(194 225 248 / 43%);
            border-radius: inherit;
            background:
              radial-gradient(ellipse 56% 26% at 25% 11%, rgb(240 250 255 / 63%), transparent 78%),
              radial-gradient(ellipse at 48% 43%, transparent 59%, rgb(3 17 32 / 41%) 100%);
            box-shadow: inset 2px 4px 8px rgb(222 242 255 / 43%), inset -2px -4px 9px rgb(81 161 215 / 46%);
            content: "";
            pointer-events: none;
          }
        }

        .addFusion, .removeFusion {
          display: grid;
          place-items: center;
          padding: 0;
          border-radius: 50%;
          cursor: pointer;
          &:hover { border-color: var(--el-color-primary); color: var(--el-color-primary); }
          &:focus-visible { outline: 2px solid var(--el-color-primary); outline-offset: 3px; }
        }

        .addFusion {
          width: 42%;
          max-width: 176px;
          border: 1px dashed var(--el-border-color-dark);
          background: radial-gradient(ellipse at 26% 18%, rgb(129 188 224 / 14%), transparent 63%), var(--el-fill-color-lighter);
          color: var(--el-text-color-regular);
          box-shadow: inset 0 2px 8px rgb(173 211 238 / 15%);
        }

        .removeFusion {
          width: clamp(26px, 5cqw, 30px);
          height: clamp(26px, 5cqw, 30px);
          border: 1px solid rgb(174 218 246 / 44%);
          background: rgb(19 35 51 / 74%);
          color: #e0eef7;
          box-shadow: inset 0 1px 3px rgb(188 222 246 / 25%);
        }
      }
    }

    .settingCards {
      display: grid;
      grid-template-columns: repeat(6, minmax(0, 1fr));
      gap: 7px;

      .settingCard {
        display: flex;
        align-items: center;
        gap: 7px;
        min-width: 0;
        min-height: 60px;
        padding: 8px;
        border: 1px solid var(--el-border-color);
        border-radius: 9px;
        background: var(--el-fill-color-lighter);
        color: var(--el-text-color-primary);
        font: inherit;
        text-align: left;
        cursor: pointer;

        .settingIcon {
          display: grid;
          flex: 0 0 29px;
          place-items: center;
          height: 29px;
          border-radius: 7px;
          background: var(--el-fill-color);
          color: var(--el-text-color-regular);
        }
        .settingLabel { display: flex; flex: 1; flex-direction: column; min-width: 0; gap: 4px; }
        small, strong { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
        small { color: var(--setupSecondaryText); font-size: 11px; }
        strong { font-size: 12px; }
        &:hover { border-color: var(--el-color-primary-light-3); }
        &:focus-visible { outline: 2px solid var(--el-color-primary); outline-offset: 2px; }
      }
    }

    .setupFooter {
      display: flex;
      align-items: center;
      gap: 8px;
      margin-top: auto;

      .presetSwitch { display: flex; align-items: center; gap: 8px; color: var(--el-text-color-regular); }
      .spacer { flex: 1; }
    }
  }
}

@container (max-width: 730px) {
  .setupLayout .setupMain .settingCards { grid-template-columns: repeat(3, minmax(0, 1fr)); }
}

@container (max-width: 430px) {
  .setupLayout .setupMain .settingCards { grid-template-columns: repeat(2, minmax(0, 1fr)); }
}
.fieldPopover {
  display: flex;
  flex-direction: column;
  gap: 10px;

  header { display: flex; align-items: baseline; gap: 8px; small { color: var(--el-text-color-regular); } }
  label { display: flex; flex-direction: column; gap: 4px; color: var(--el-text-color-regular); font-size: 12px; }
  .tagList {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;

    .tagChoice {
      min-height: 28px;
      padding: 4px 8px;
      border: 1px solid var(--el-border-color-light);
      background: var(--el-fill-color-light);
      color: var(--el-text-color-regular);
      font: inherit;
      font-size: 12px;
      cursor: pointer;

      &:hover { border-color: var(--el-color-primary-light-3); }
      &[aria-pressed="true"] {
        border-color: var(--el-color-primary-light-5);
        background: var(--el-color-primary-light-9);
        color: var(--el-text-color-primary);
      }
    }
  }

  button:focus-visible {
    outline: 2px solid var(--el-color-primary);
    outline-offset: -2px;
  }

  .styleList {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 6px;
    max-height: min(320px, 52dvh);
    overflow-y: auto;
    overscroll-behavior: contain;
    scrollbar-width: thin;

    .styleItem {
      display: flex;
      align-items: center;
      min-width: 0;
      gap: 8px;
      padding: 4px 7px;
      border: 1px solid var(--el-border-color-lighter);
      border-radius: 8px;
      background: transparent;
      color: var(--el-text-color-primary);
      font: inherit;
      font-size: 13px;
      text-align: left;
      cursor: pointer;

      .styleThumbnail {
        flex: 0 0 38px;
        height: 38px;
        border-radius: 5px;
        background: var(--el-fill-color-darker) var(--style-thumbnails) no-repeat;
        background-size: 400% 300%;
      }

      .styleLabel { min-width: 0; overflow-wrap: anywhere; }
      &:hover { border-color: var(--el-color-primary-light-3); }
      &[aria-pressed="true"] { border-color: var(--el-color-primary); background: var(--el-color-primary-light-9); }
    }
  }
}

@media (max-width: 850px) {
  .setupLayout {
    &:has(.presetPanel) { grid-template-columns: minmax(0, 1fr); }
    .presetPanel {
      padding: 12px;
      h3 { margin-bottom: 9px; }
      .presetList {
        grid-auto-flow: column;
        grid-auto-columns: 176px;
        padding: 3px 2px 6px;
        overflow-x: auto;
        overscroll-behavior-inline: contain;
      }
    }
  }
}

@media (max-width: 560px) {
  .setupLayout .setupMain {
    gap: 12px;
    padding-block: 12px;
    .setupFooter { flex-wrap: wrap; }
  }
}
</style>
