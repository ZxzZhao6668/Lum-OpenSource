<template>
  <div class="storyMap">
    <div v-if="view === 'graph'" class="storyGraph">
      <nav aria-label="故事图谱">
        <button v-for="item in tabs" :key="item.key" type="button" :aria-pressed="tab === item.key" @click="tab = item.key">
          <component :is="item.icon" :size="16" />{{ item.title }}
        </button>
      </nav>
      <template v-if="tab === 'relation'">
        <div class="controls">
          <label v-if="people.length">
            以谁为中心
            <select v-model="focusName" aria-label="中心人物">
              <option v-for="name in people" :key="name" :value="name">{{ name }}</option>
            </select>
          </label>
          <div class="add">
            <button type="button" :disabled="locked" @click="emit('create', 'character')"><icon-plus :size="14" />人物</button>
            <button type="button" :disabled="locked" @click="emit('create', 'relation')"><icon-plus :size="14" />关系</button>
          </div>
        </div>
        <div v-if="links.length" class="graphScroll">
          <svg class="network" :viewBox="'0 0 600 ' + graphHeight" aria-label="人物关系图" role="group">
            <g v-for="(link, index) in links" :key="link.note.id" :transform="'translate(0,' + (index * 72 + 36) + ')'">
              <path :d="'M 150 ' + (graphHeight / 2 - index * 72 - 36) + ' C 194 ' + (graphHeight / 2 - index * 72 - 36) + ' 170 0 217 0 H 455'" />
              <g class="node edge" role="button" tabindex="0" :aria-label="'编辑关系 ' + link.note.title"
                @click="emit('open', link.note.id)" @keydown.enter="emit('open', link.note.id)" @keydown.space.prevent="emit('open', link.note.id)">
                <title>{{ link.note.title || '未命名关系' }}</title>
                <rect x="216" y="-15" width="176" height="30" rx="15" />
                <text x="304" y="5">{{ short(link.note.title || '未命名关系', 10) }}</text>
              </g>
              <g class="node" role="button" tabindex="0" :aria-label="'查看人物 ' + link.peer"
                @click="focusName = link.peer" @keydown.enter="focusName = link.peer" @keydown.space.prevent="focusName = link.peer">
                <title>{{ link.peer }}</title>
                <rect x="446" y="-21" width="144" height="42" rx="10" />
                <text x="518" y="5">{{ short(link.peer, 8) }}</text>
              </g>
            </g>
            <g class="centerNode" :transform="'translate(10,' + graphHeight / 2 + ')'">
              <rect y="-22" width="142" height="44" rx="10" />
              <text x="71" y="5">{{ short(person, 8) }}</text>
            </g>
          </svg>
        </div>
        <p v-else class="empty">{{ person ? '还没有这位人物的关系，创建关系时填入双方姓名。' : '先建立人物或关系，图中会展示彼此的联系。' }}</p>
        <div v-if="selectedPerson" class="controls">
          <button type="button" @click="emit('open', selectedPerson.id)"><icon-user :size="15" />查看人物设定</button>
        </div>
        <div v-if="relations.length" class="noteList">
          <h3>全部关系 · {{ relations.length }}</h3>
          <button v-for="note in relations" :key="note.id" type="button" class="note" @click="emit('open', note.id)">
            <small>{{ note.from || '待补人物' }} · {{ note.to || '待补人物' }}</small>
            <strong>{{ note.title || '未命名关系' }}</strong>
            <p v-if="note.body">{{ note.body }}</p>
          </button>
        </div>
      </template>
      <template v-else-if="tab === 'event'">
        <div class="controls">
          <span>按分集顺序排列</span>
          <button type="button" :disabled="locked" @click="emit('create', 'event')"><icon-plus :size="14" />事件</button>
        </div>
        <div v-if="timeline.length" class="timeline">
          <section v-for="group in timeline" :key="group.id" class="noteList">
            <h3>{{ group.label }}</h3>
            <button v-for="note in group.notes" :key="note.id" type="button" class="note" @click="emit('open', note.id)">
              <strong>{{ note.title || '未命名事件' }}</strong>
              <p v-if="note.body">{{ note.body }}</p>
            </button>
          </section>
        </div>
        <p v-else class="empty">还没有剧情事件。添加事件并关联集数，就能在这里按顺序查看。</p>
      </template>
      <template v-else-if="tab === 'emotion'">
        <div class="controls">
          <span>每集情绪强度 · 1 分平静，10 分激烈</span>
          <small>空心点为未评分</small>
        </div>
        <div class="graphScroll">
          <svg class="curve" :style="{ minWidth: chartWidth + 'px' }" :viewBox="'0 0 ' + chartWidth + ' 242'" role="img" aria-label="各集情绪强度曲线">
            <g v-for="score in [1, 4, 7, 10]" :key="score">
              <text x="14" :y="y(score) + 4">{{ score }}</text>
              <line x1="34" :x2="chartWidth - 15" :y1="y(score)" :y2="y(score)" />
            </g>
            <polyline :points="points" />
            <g v-for="dot in ratings" :key="dot.id">
              <title>{{ dot.title }} · {{ dot.hasValue ? dot.score + ' 分' : '未评分' }}</title>
              <circle :cx="dot.x" :cy="dot.y" r="5" :class="{ rated: dot.hasValue }" />
              <text v-if="dot.hasValue" :x="dot.x" :y="dot.y - 12">{{ dot.score }}</text>
              <text :x="dot.x" y="224">{{ dot.index + 1 }}</text>
            </g>
          </svg>
        </div>
        <div v-for="dot in ratings" :key="dot.id" class="rateRow">
          <label :title="dot.title">
            <span>{{ dot.index + 1 }} · {{ dot.title }}</span>
            <input type="range" min="1" max="10" step="1" :disabled="locked" :value="dot.score"
              @input="rate(dot.id, ($event.target as HTMLInputElement).valueAsNumber)" />
          </label>
          <button type="button" :title="dot.hasValue ? '清除评分' : '以 5 分记录'" :disabled="locked"
            @click="rate(dot.id, dot.hasValue ? undefined : dot.score)">
            {{ dot.hasValue ? dot.score + " 分" : "记 5 分" }}<icon-x v-if="dot.hasValue" :size="12" />
          </button>
        </div>
      </template>
      <template v-else>
        <div class="controls">
          <label>
            <select v-model="clueFilter" aria-label="按回收状态筛选">
              <option value="all">全部伏笔 · {{ clues.length }}</option>
              <option value="pending">待回收 · {{ pendingCount }}</option>
              <option value="done">已回收 · {{ clues.length - pendingCount }}</option>
            </select>
          </label>
          <button type="button" :disabled="locked" @click="emit('create', 'clue')"><icon-plus :size="14" />伏笔</button>
        </div>
        <div v-if="visibleClues.length" class="noteList">
          <div v-for="note in visibleClues" :key="note.id" class="clue">
            <button type="button" class="note" @click="emit('open', note.id)">
              <small>{{ note.chapterId ? '埋设于 ' + chapterName(note.chapterId) : '埋设集数待定' }}</small>
              <strong>{{ note.title || '未命名伏笔' }}</strong>
              <p v-if="note.body">{{ note.body }}</p>
            </button>
            <label>回收于
              <select :aria-label="note.title + '回收集数'" :disabled="locked" :value="note.resolvedAt || ''"
                @change="resolveClue(note, ($event.target as HTMLSelectElement).value)">
                <option value="">待回收</option>
                <option v-if="note.resolvedAt && !chapterIds.has(note.resolvedAt)" :value="note.resolvedAt">原集已删除</option>
                <option v-for="item in chapters" :key="item.id" :value="item.id">{{ chapterName(item.id) }}</option>
              </select>
            </label>
          </div>
        </div>
        <p v-else class="empty">{{ clues.length ? '当前筛选下没有伏笔。' : '记录伏笔并标注埋设集数，揭晓时选择回收集数。' }}</p>
      </template>
    </div>
    <div v-else-if="view === 'scenes'" class="sceneCards">
      <div class="controls"><strong>{{ chapter.title }} · {{ scenes.length }} 场</strong></div>
      <p v-if="scenes.length < 2" class="empty">请把场次标题单独写一行，如「第 1 场 雨夜车站」「2-3 内景 书房」或「INT. STATION - NIGHT」。至少两场就能调整顺序。</p>
      <p v-else class="hint">拖动场次卡或使用箭头调整正文顺序。前言和原场次编号会保留。</p>
      <details v-if="prefix.trim() && scenes.length" class="prefix">
        <summary>前言 · 固定在开头</summary>
        <p>{{ prefix }}</p>
      </details>
      <article v-for="(scene, index) in scenes" :key="index" class="scene"
        :class="{ source: drag?.index === index, destination: hover === index && drag?.index !== index }"
        :draggable="!locked && scenes.length > 1"
        @dragstart.stop="startDrag(index, $event)" @dragend.stop="resetDrag"
        @dragover.stop.prevent="drag && (hover = index)" @drop.stop.prevent="drop(index)">
        <div class="sceneTitle">
          <icon-grip-vertical :size="16" />
          <small>{{ String(index + 1).padStart(2, '0') }}</small>
          <strong>{{ scene.title }}</strong>
          <button type="button" :disabled="locked || !index" title="上移一场" aria-label="上移一场" @click="move(index, index - 1)"><icon-arrow-up :size="16" /></button>
          <button type="button" :disabled="locked || index + 1 === scenes.length" title="下移一场" aria-label="下移一场" @click="move(index, index + 1)"><icon-arrow-down :size="16" /></button>
        </div>
        <p v-if="scene.body">{{ scene.body }}</p>
      </article>
    </div>
    <div v-else class="scriptPage">
      <h2>{{ chapter.title }}</h2>
      <p v-if="!chapter.text.trim()" class="empty">填写剧本正文后，即可预览场次、动作与对白排版。</p>
      <template v-for="(line, index) in scriptLines" :key="index">
        <h3 v-if="line.heading">{{ line.text }}</h3>
        <p v-else-if="line.speaker" class="dialogue"><strong>{{ line.speaker }}</strong>{{ line.text }}</p>
        <p v-else :class="{ direction: line.direction }">{{ line.text }}</p>
      </template>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, ref, shallowRef, watch } from "vue";
import {
  IconActivity, IconArrowDown, IconArrowUp, IconFlag, IconGripVertical, IconPlus, IconSitemap, IconTimeline, IconUser, IconX,
} from "@tabler/icons-vue";
import type { Chapter } from "./useWritingProject";
import type { NoteKind, StudioNote, WritingStudio } from "./writingStudio";

const props = defineProps<{
  view: "graph" | "scenes" | "preview";
  studio: WritingStudio;
  chapters: Chapter[];
  chapter: Chapter;
  locked: boolean;
}>();
const emit = defineEmits<{ open: [id: string]; create: [kind: NoteKind]; reorder: [text: string] }>();
const tabs = [
  { key: "relation", icon: IconSitemap, title: "人物关系" },
  { key: "event", icon: IconTimeline, title: "事件时间线" },
  { key: "emotion", icon: IconActivity, title: "情绪曲线" },
  { key: "clue", icon: IconFlag, title: "伏笔" },
] as const;
const tab = ref<(typeof tabs)[number]["key"]>("relation");

const chapterIds = computed(() => new Map(props.chapters.map((chapter, i) => [chapter.id, chapter.title || "第 " + (i + 1) + " 集"])));
const chapterName = (id: string) => chapterIds.value.get(id) || "原集已删除";
const relations = computed(() => props.studio.notes.filter(n => n.kind === "relation"));
const characters = computed(() => props.studio.notes.filter(n => n.kind === "character" && n.title.trim()));
const people = computed(() => {
  const names = relations.value.flatMap(n => [n.from?.trim() || "", n.to?.trim() || ""]);
  return [...new Set([...names.filter(Boolean), ...characters.value.map(n => n.title.trim())])];
});
const focusName = ref("");
const person = computed(() => people.value.includes(focusName.value) ? focusName.value : people.value[0] ?? "");
watch(person, value => { focusName.value = value; }, { immediate: true });
const selectedPerson = computed(() => characters.value.find(n => n.title.trim() === person.value));
const links = computed(() => relations.value.flatMap(note => {
  const from = note.from?.trim(), to = note.to?.trim();
  const peer = from === person.value ? to : to === person.value ? from : undefined;
  return peer && peer !== person.value ? [{ peer, note }] : [];
}));
const graphHeight = computed(() => Math.max(1, links.value.length) * 72);
function short(text: string, max: number) {
  const chars = Array.from(text);
  return chars.length > max ? chars.slice(0, max).join("") + "…" : text;
}

const timeline = computed(() => {
  const events = new Map<string, StudioNote[]>();
  for (const note of props.studio.notes) {
    if (note.kind !== "event") continue;
    const key = note.chapterId && chapterIds.value.has(note.chapterId) ? note.chapterId : "";
    if (!events.has(key)) events.set(key, []);
    events.get(key)!.push(note);
  }
  return [...chapterIds.value.keys(), ""].flatMap(id => {
    const notes = events.get(id);
    return notes ? [{ id, label: id ? chapterName(id) : "未关联集数", notes }] : [];
  });
});
const clues = computed(() => props.studio.notes.filter(n => n.kind === "clue"));
const pendingCount = computed(() => clues.value.filter(n => !n.resolvedAt).length);
const clueFilter = ref("all");
const visibleClues = computed(() => clues.value.filter(n => clueFilter.value === "all" || !!n.resolvedAt === (clueFilter.value === "done")));
function resolveClue(note: StudioNote, id: string) {
  if (props.locked || id && !chapterIds.value.has(id)) return;
  note.resolvedAt = id || undefined;
}

const chartWidth = computed(() => Math.max(400, props.chapters.length * 48 + 45));
const y = (score: number) => 198 - (score - 1) * 19;
const ratings = computed(() => {
  const byId = new Map(props.studio.emotion.map(item => [item.chapterId, item.value]));
  const step = (chartWidth.value - 45) / Math.max(1, props.chapters.length);
  return props.chapters.map(({ id }, index) => {
    const score = Math.min(10, Math.max(1, Math.round(byId.get(id) ?? 5)));
    return { id, index, title: chapterName(id), score, hasValue: byId.has(id), x: 32 + (index + 0.5) * step, y: y(score) };
  });
});
const points = computed(() => ratings.value.map(dot => dot.x + "," + dot.y).join(" "));
function rate(id: string, value?: number) {
  if (props.locked || !chapterIds.value.has(id)) return;
  const list = props.studio.emotion;
  const index = list.findIndex(item => item.chapterId === id);
  if (value === undefined) {
    if (index >= 0) list.splice(index, 1);
  } else if (Number.isInteger(value) && value >= 1 && value <= 10) {
    if (index >= 0) list[index]!.value = value;
    else list.push({ chapterId: id, value });
  }
}

// 只在行首识别独立场记，避免把对白内提到的场次当成分隔符。
const numeral = "[0-9０-９一二三四五六七八九十百零〇两]+";
const sceneNumber = new RegExp("^(?:第\\s*" + numeral + "\\s*场(?!景)|(?:场次?|场景|SCENE|S)[ 　:#：]*" + numeral + "(?![\\w])|" + numeral + "[-－—.]" + numeral + "(?=[\\s.、:：\\]】]|$))", "i");
function isHeading(line: string) {
  const clean = line.trimStart().replace(/^(?:#{1,6}\s*)?(?:\*\*)?(?:[【\[(（]\s*)?/, "");
  return sceneNumber.test(clean) || /^(?:(?:INT\.?\/EXT|INT|EXT)\.|内景|外景|内外景|内|外)(?:[\s.、:：-]|$)/i.test(clean);
}
const sceneOffsets = computed(() => {
  const starts: number[] = [];
  for (const line of props.chapter.text.matchAll(/[^\r\n]+/g)) {
    if (isHeading(line[0])) starts.push(line.index!);
  }
  return starts;
});
const prefix = computed(() => props.chapter.text.slice(0, sceneOffsets.value[0] ?? 0));
const scenes = computed(() => sceneOffsets.value.map((offset, i, starts) => {
  const chunk = props.chapter.text.slice(offset, starts[i + 1]);
  // 只交换场次内容，段间和文件尾的 CRLF / LF 仍留在原位置。
  const separator = chunk.match(/[\r\n]+$/)?.[0] || "";
  const text = chunk.slice(0, chunk.length - separator.length);
  const title = text.match(/^[^\r\n]*/)?.[0] || "";
  return { title: title.trim(), text, separator, body: text.slice(title.length).trim() };
}));
const drag = shallowRef<{ index: number; id: string; text: string }>();
const hover = ref(-1);
function startDrag(index: number, event: DragEvent) {
  if (props.locked || !event.dataTransfer || scenes.value.length < 2) { event.preventDefault(); return; }
  drag.value = { index, id: props.chapter.id, text: props.chapter.text };
  event.dataTransfer.effectAllowed = "move";
  event.dataTransfer.setData("application/x-lum-scene", String(index));
}
function resetDrag() {
  drag.value = undefined;
  hover.value = -1;
}
function drop(target: number) {
  const original = drag.value;
  resetDrag();
  if (original && original.id === props.chapter.id && original.text === props.chapter.text) move(original.index, target);
}
function move(from: number, to: number) {
  const slots = scenes.value;
  if (props.locked || from === to || !slots[from] || !slots[to]) return;
  const texts = slots.map(scene => scene.text);
  const [moved] = texts.splice(from, 1);
  texts.splice(to, 0, moved!);
  emit("reorder", prefix.value + texts.map((text, i) => text + slots[i]!.separator).join(""));
}

const scriptLines = computed(() => props.chapter.text.split(/\r\n?|\n/).map(text => {
  const heading = isHeading(text);
  const speaker = heading ? "" : text.match(/^\s*[^:：\s，。！？、]{1,12}(?:[（(][^()（）]{1,14}[）)])?\s*[:：]/)?.[0] || "";
  return { text: text.slice(speaker.length), speaker, heading, direction: /^\s*[（(△▲]/.test(text) };
}));
</script>

<style scoped lang="scss">
.storyMap {
  --ink: var(--wText, var(--studio-ink));
  --sub: var(--wSub, var(--studio-muted));
  --accent: var(--wAccent, var(--studio-accent));
  --line: var(--wLine, var(--studio-line));
  --fill: var(--wFill, var(--studio-soft));
  --tint: color-mix(in srgb, var(--accent) 11%, transparent);
  min-height: 0;
  min-width: 0;
  flex: 1;
  height: 100%;
  padding: 20px clamp(14px, 3%, 36px) 40px;
  overflow: auto;
  overscroll-behavior: contain;
  scrollbar-width: thin;
  color: var(--ink);
  font-size: 14px;
  line-height: 1.65;
  overflow-wrap: anywhere;
  &, * { box-sizing: border-box; }
  h2, h3, p { margin: 0; }
  > div { margin-inline: auto; max-width: 930px; }
  button, select {
    display: inline-flex;
    gap: 6px;
    align-items: center;
    cursor: pointer;
    font: inherit;
    font-size: 13px;
    color: inherit;
    background: transparent;
    border: 1px solid transparent;
    border-radius: 8px;
    padding: 5px 9px;
  }
  select {
    min-width: 0;
    max-width: 200px;
    background: var(--fill);
    border-color: var(--line);
    text-overflow: ellipsis;
  }
  option { background: var(--el-bg-color); color: var(--el-text-color-primary); }
  button:not(:disabled):hover { color: var(--accent); background: var(--fill); }
  button:disabled, select:disabled, input:disabled { opacity: .48; cursor: not-allowed; }
  :focus-visible { outline: 2px solid var(--accent); outline-offset: -1px; }
  label { display: flex; gap: 9px; align-items: center; font-size: 13px; }
  .controls, nav, .add {
    display: flex;
    gap: 6px;
    align-items: center;
    flex-wrap: wrap;
    button { color: var(--sub); }
  }
  nav {
    padding-bottom: 12px;
    border-bottom: 1px solid var(--line);
    button[aria-pressed=true] { color: var(--accent); background: var(--tint); }
  }
  .controls {
    justify-content: space-between;
    color: var(--sub);
    padding: 16px 0;
    font-size: 13px;
    strong { color: var(--ink); font-size: 15px; }
    button { border-color: var(--line); color: var(--ink); }
    label { flex-wrap: wrap; min-width: 0; }
    .add { margin-left: auto; }
  }
  .empty, .hint { color: var(--sub); font-size: 13px; }
  .empty { padding: 30px 16px; background: var(--fill); border-radius: 12px; text-align: center; }
  .hint { margin-bottom: 15px; }
  .graphScroll {
    overflow-x: auto;
    padding: 14px;
    border-radius: 12px;
    background: var(--fill);
    scrollbar-width: thin;
  }
  .network, .curve {
    display: block;
    width: 100%;
    margin-inline: auto;
    text { fill: var(--ink); text-anchor: middle; font-size: 14px; }
  }
  .network {
    min-width: 460px;
    max-width: 690px;
    path { fill: none; stroke: var(--accent); stroke-opacity: .45; stroke-width: 1.5; }
    rect { stroke: var(--line); fill: var(--fill); }
    .centerNode rect { stroke: var(--accent); fill: var(--tint); }
    .centerNode text { fill: var(--accent); font-weight: 600; }
    .node {
      cursor: pointer;
      &:hover rect, &:focus-visible rect { stroke: var(--accent); fill: var(--tint); }
      &.edge rect { fill: var(--el-bg-color); }
      &.edge text { fill: var(--el-text-color-regular); font-size: 13px; }
    }
  }
  .curve {
    max-width: 760px;
    line { stroke: var(--line); stroke-dasharray: 3 4; }
    text { fill: var(--sub); font-size: 11px; }
    polyline { fill: none; stroke: var(--accent); stroke-width: 1.7; stroke-linejoin: round; }
    circle { stroke: var(--accent); stroke-width: 1.5; fill: var(--el-bg-color); }
    circle.rated { fill: var(--accent); }
  }
  .rateRow {
    display: flex;
    align-items: center;
    gap: 12px;
    padding: 12px 0;
    border-bottom: 1px solid var(--line);
    button { justify-content: center; width: 64px; padding-inline: 2px; font-size: 12px; color: var(--sub); }
    label { flex: 1; min-width: 0; }
    span { flex: 1; min-width: 0; text-overflow: ellipsis; overflow: hidden; white-space: nowrap; }
    input { flex: 1; min-width: 0; accent-color: var(--accent); }
  }
  .noteList {
    display: grid;
    gap: 10px;
    grid-template-columns: minmax(0, 1fr);
    margin: 10px 0 18px;
    h3 { font-size: 14px; font-weight: 600; }
    .note {
      display: grid;
      grid-template-columns: minmax(0, 1fr);
      gap: 3px;
      padding: 10px 14px;
      border: 1px solid var(--line);
      text-align: left;
      white-space: normal;
      small { font-size: 12px; color: var(--accent); }
      strong { font-size: 14px; font-weight: 600; }
      p { color: var(--sub); }
    }
    .clue {
      border: 1px solid var(--line);
      border-radius: 10px;
      .note { border: none; width: 100%; }
      label { padding: 8px 14px 13px; font-size: 12px; color: var(--sub); }
      select { flex: 1; }
    }
  }
  .timeline {
    border-left: 1px solid var(--line);
    margin-left: 7px;
    padding-left: 20px;
    h3 { position: relative; }
    h3::before { content: ""; width: 9px; height: 9px; position: absolute; top: 7px; left: -25px; border-radius: 50%; background: var(--accent); }
  }
  .prefix, .scene {
    border: 1px solid var(--line);
    border-radius: 12px;
    margin: 12px 0;
    padding: 13px 15px;
    summary { cursor: pointer; color: var(--sub); font-size: 13px; }
    p { white-space: pre-wrap; margin-top: 8px; font-size: 13px; color: var(--sub); }
  }
  .scene {
    &[draggable=true] { cursor: grab; }
    &.source { opacity: .5; }
    &.destination { border-color: var(--accent); background: var(--tint); }
    .sceneTitle { display: flex; align-items: center; gap: 7px; }
    small { color: var(--accent); }
    strong { font-size: 14px; font-weight: 600; margin-right: auto; }
    button { padding: 5px; }
    svg { flex: none; color: var(--sub); }
    p { margin-left: 24px; -webkit-line-clamp: 4; }
  }
  .scene p, .noteList .note p {
    display: -webkit-box;
    overflow: hidden;
    -webkit-box-orient: vertical;
  }
  .noteList .note p { -webkit-line-clamp: 2; }
  .scriptPage {
    max-width: 740px;
    padding: 18px clamp(6px, 3%, 30px);
    font-size: 16px;
    line-height: 1.95;
    h2 { font-weight: 600; font-size: 23px; margin-bottom: 32px; text-align: center; }
    h3 { margin: 24px 0 13px; padding-bottom: 7px; border-bottom: 1px solid var(--line); color: var(--accent); font-size: 17px; }
    p { min-height: 1em; white-space: pre-wrap; }
    .dialogue { margin: 10px 9%; }
    .direction { color: var(--sub); }
  }
}
</style>
