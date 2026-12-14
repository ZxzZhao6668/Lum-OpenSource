<template>
  <section v-show="active" class="writingPanel" aria-label="写作工作区" @keydown.ctrl.s.prevent.stop="save" @keydown.meta.s.prevent.stop="save">
    <div v-if="choosing" class="bookPicker">
      <div :aria-busy="loading">
        <h2><icon-books :size="25" aria-hidden="true" />{{ choices.length || problem || loading ? "选择项目稿件" : "新建写作项目" }}</h2>
        <p>改动会自动保存到项目原稿，送入脚本时才会更新工作流。</p>
        <div v-if="problem" role="alert">{{ problem }}<button type="button" @click="choose()">刷新列表</button></div>
        <nav v-if="choices.length" aria-label="项目稿件">
          <button v-for="item of choices" :key="item.id" type="button" :disabled="loading" :title="item.name"
            :aria-current="item.id === bookId ? 'true' : undefined" @click="choose({ projectId: item.id })">
            <icon-notebook :size="18" aria-hidden="true" /><strong>{{ item.name }}</strong>
            <small>{{ item.id === bookId ? "当前项目" : item.kind === "novel" ? "小说" : "剧本" }}</small><icon-chevron-right :size="16" aria-hidden="true" />
          </button>
        </nav>
        <form @submit.prevent="newBook">
          <input v-model="projectName" placeholder="输入新项目名称" aria-label="新项目名称" maxlength="120" :disabled="loading" />
          <select v-model="kind" aria-label="项目类型" :disabled="loading"><option value="script">剧本</option><option value="novel">小说</option></select>
          <button type="submit" :disabled="loading || !projectName.trim()">新建项目</button>
        </form>
        <button v-if="bookId" type="button" :disabled="loading" @click="choosing = false; problem = ''">返回当前稿件</button>
        <p v-if="loading" role="status">正在打开…</p>
      </div>
    </div>
    <div v-else-if="!current" class="opening" role="status">
      {{ problem || "正在打开文稿…" }}
      <el-button v-if="problem" @click="load">重新读取</el-button>
    </div>
    <div v-else class="writingDesk">
      <aside v-if="showIndex" aria-label="章节目录">
        <button v-if="writingHost" class="bookSwitch" type="button" :disabled="locked" :title="bookName + ' · 切换写作项目'" aria-label="切换写作项目" @click="switchBook">
          <icon-books :size="18" /><strong>{{ bookName }}</strong><icon-chevron-down :size="16" />
        </button>
        <header>
          <icon-notebook :size="18" aria-hidden="true" />章节目录<span>{{ chapters.length }}</span>
          <button type="button" class="iconControl" title="新建章节" aria-label="新建章节" :disabled="locked" @click="create">
            <icon-plus :size="18" />
          </button>
        </header>
        <nav ref="catalog" aria-label="切换章节">
          <button v-for="(row, i) of chapters" :key="row.id" type="button" :aria-current="row.id === current.id ? 'page' : undefined"
            :disabled="locked" :title="row.title || '未命名'" @click="select(row.id)">
            <span>{{ String(i + 1).padStart(2, '0') }}</span>
            <strong>{{ row.title || '未命名' }}</strong>
          </button>
        </nav>
        <div class="imports">
          <button type="button" :disabled="locked" @click="localFile?.click()"><icon-upload :size="17" />导入本地文稿</button>
        </div>
      </aside>
      <article class="manuscript" aria-label="章节编辑">
        <header class="writingTools">
          <button type="button" class="iconControl" :title="showIndex ? '收起目录' : '展开目录'" aria-label="章节目录" :aria-expanded="showIndex" @click="showIndex = !showIndex">
            <icon-layout-sidebar :size="18" />
          </button>
          <select class="mobileChapters" aria-label="选择章节" :value="current.id" :disabled="locked" @change="select(($event.target as HTMLSelectElement).value)">
            <option v-for="row in chapters" :key="row.id" :value="row.id">{{ row.title || '未命名' }}</option>
          </select>
          <button class="mobileAdd iconControl" type="button" aria-label="新建章节" :disabled="locked" @click="create"><icon-plus :size="17" /></button>
          <button v-if="writingHost && !showIndex" type="button" class="collapsedSwitch" :title="bookName + ' · 切换写作项目'" :disabled="locked" @click="switchBook">
            <span>{{ bookName }}</span><icon-chevron-down :size="15" aria-hidden="true" />
          </button>
          <span class="status" role="status"><icon-check v-if="!dirty && !problem && !loading" :size="15" aria-hidden="true" />
            {{ problem ? "保存异常" : loading ? "读取中…" : saving ? "保存中…" : dirty ? "尚未保存" : writingHost ? "已保存" : "自动保存" }}
          </span>
          <div class="mainActions">
            <button type="button" class="iconControl" aria-label="下载本章" title="下载本章 TXT" :disabled="!current.text && !current.outline" @click="downloadDraft(current.title, chapterText(current))">
              <icon-download :size="17" />
            </button>
            <button type="button" class="assist" :aria-expanded="!!assistant" :disabled="locked && !assistant" @click="openAssistant">
              <icon-sparkles :size="16" />AI 写作
            </button>
            <button type="button" class="primary" :disabled="locked || !current.text.trim() || !!problem" title="将本章正文放入工作流并连接脚本节点" @click="send">
              <icon-script :size="16" />{{ sending ? "送入中…" : "送入脚本" }}
            </button>
          </div>
        </header>
        <div v-if="problem" class="warning" role="alert">
          {{ problem }}
          <button type="button" @click="downloadDraft('全部写作稿件', chapters.map(chapterText).join('\n\n'))">下载全部</button>
          <button type="button" :disabled="loading" @click="conflict || !dirty ? reload() : save()">{{ conflict || !dirty ? '重新载入' : '重试保存' }}</button>
        </div>
        <div class="paper">
          <input ref="heading" v-model="current.title" class="chapterTitle" placeholder="章节标题" aria-label="章节标题" :readonly="locked" maxlength="120" @keydown.enter.prevent="editor?.focus()" />
          <div class="sheetTools" role="group" aria-label="切换正文或大纲">
            <button v-for="tab in sections" :key="tab.id" :aria-pressed="part === tab.id" type="button" :disabled="locked" @click="part = tab.id">{{ tab.name }}</button>
            <span>{{ count.toLocaleString() }} 字</span>
          </div>
          <textarea ref="editor" :key="current.id + part" v-model="current[part]" class="prose" :readonly="locked" spellcheck="false"
            :aria-label="part === 'text' ? '本章正文' : '本章大纲'"
            :placeholder="part === 'text' ? '从第一场戏开始写，或粘贴已有的原稿…' : '记下本章的情节、人物动机和转折。AI 写作时会参考这里的内容。'" />
          <writingAssistant v-if="assistant" v-bind="assistant" :directory="directory" @close="closeAssistant" @apply="applySuggestion" />
          <footer v-else>
            <span class="writingHint">
              <icon-info-circle :size="15" aria-hidden="true" />
              <template v-if="part === 'text'">{{ current.text ? '选中一段文字，可单独续写或润色' : writingHost ? '正文和大纲将自动保存在所选项目中' : '写作内容保存在当前画布项目' }}</template>
              <template v-else>送入脚本时只使用正文</template>
            </span>
            <button v-if="writingHost" type="button" class="mobileImport" :title="bookName + ' · 切换写作项目'" :disabled="locked" @click="switchBook">
              <span>{{ bookName }}</span><icon-chevron-down :size="15" aria-hidden="true" />
            </button>
            <button type="button" class="mobileImport" :disabled="locked" @click="localFile?.click()"><icon-upload :size="15" aria-hidden="true" />导入本地文稿</button>
          </footer>
        </div>
      </article>
    </div>
    <input ref="localFile" type="file" hidden accept=".txt,.md" @change="readFile" />
  </section>
</template>

<script setup lang="ts">
import { computed, nextTick, onScopeDispose, ref, shallowRef, watch } from "vue";
import { IconBooks, IconCheck, IconChevronRight, IconChevronDown, IconDownload, IconInfoCircle, IconLayoutSidebar, IconNotebook, IconPlus, IconScript, IconSparkles, IconUpload } from "@tabler/icons-vue";
import { ElMessage, ElMessageBox } from "element-plus";
import writingAssistant from "./writingAssistant.vue";
import { useWritingProject, type Chapter } from "./useWritingProject";
import { downloadDraft, readLocalDraft, writingHost } from "./writingImport";

const props = defineProps<{
  active: boolean; directory: string; sendChapter: (directory: string, chapter: Chapter) => Promise<void>;
}>();
const { chapters, current, currentId, choices, choosing, choose, bookName, bookId, loading, dirty, saving, problem, conflict, append, flushSave, verifyChapter, load } = useWritingProject(props.directory);
const showIndex = ref(true), sending = ref(false), importing = ref(false);
const catalog = ref<HTMLElement>(), editor = ref<HTMLTextAreaElement>(), heading = ref<HTMLInputElement>(), localFile = ref<HTMLInputElement>();
const sections = [{ id: "text", name: "正文" }, { id: "outline", name: "大纲" }] as const;
const part = ref<"text" | "outline">("text");
const count = computed(() => current.value?.[part.value].replace(/\s/g, "").length ?? 0);
const assistant = shallowRef<(Chapter & { start: number; end: number })>();
const locked = computed(() => importing.value || loading.value || sending.value || !!assistant.value);
const chapterText = (row: Chapter) => [row.title, row.outline && "大纲\n" + row.outline, row.text].filter(Boolean).join("\n\n");
const projectName = ref(""), kind = ref<"script" | "novel">("script");
let disposed = false;

async function switchBook() {
  if (locked.value) return;
  try {
    await flushSave();
    if (props.active && !disposed) await choose();
  } catch (error) { report(error); }
}
async function newBook() {
  if (!projectName.value.trim() || loading.value) return;
  await choose({ name: projectName.value.trim(), kind: kind.value });
  if (!choosing.value) projectName.value = "";
}
watch(bookId, () => { part.value = "text"; revealCurrent(); });

function select(id: string) {
  if (locked.value) return;
  currentId.value = id;
  part.value = current.value?.text || !current.value?.outline ? "text" : "outline";
}
function revealCurrent() {
  void nextTick(() => catalog.value?.querySelector('[aria-current="page"]')?.scrollIntoView({ block: "nearest" }));
}
function create() {
  try {
    append([{ title: "第 " + (chapters.value.length + 1) + " 集", outline: "", text: "" }]);
    part.value = "text";
    revealCurrent();
    void nextTick(() => heading.value?.select());
  } catch (error) { report(error); }
}
function report(error: unknown) { ElMessage.error(error instanceof Error ? error.message : "写作操作失败"); }
function save() { void flushSave().catch(report); }
async function reload() {
  if (dirty.value && !await ElMessageBox.confirm("重新载入会放弃当前未保存的更改。请先下载全部文稿备份。", "重新载入文稿", {
    confirmButtonText: "放弃更改并载入", cancelButtonText: "取消", type: "warning",
  }).then(() => true, () => false)) return;
  await load();
}
async function readFile() {
  const file = localFile.value?.files?.[0];
  if (localFile.value) localFile.value.value = "";
  if (!file || locked.value || !props.active) return;
  importing.value = true;
  try {
    const draft = await readLocalDraft(file);
    if (disposed || !props.active) return;
    append([{ ...draft, title: draft.title.slice(0, 120) || "未命名" }], true);
    part.value = "text";
    revealCurrent();
    await flushSave();
    if (!disposed) ElMessage.success("已将本地文稿添加为章节。");
  } catch (error) { if (!disposed) report(error); }
  finally { importing.value = false; }
}
function openAssistant() {
  if (assistant.value) { closeAssistant(); return; }
  if (locked.value || !current.value) return;
  const source = part.value === "text" ? editor.value : undefined;
  assistant.value = { ...current.value, start: source?.selectionStart ?? 0, end: source?.selectionEnd ?? 0 };
  part.value = "text";
}
function closeAssistant() {
  assistant.value = undefined;
  void nextTick(() => editor.value?.focus());
}
function applySuggestion(change: { start: number; end: number; text: string }) {
  const row = current.value;
  if (!row || assistant.value?.id !== row.id || assistant.value.text !== row.text) {
    ElMessage.warning("原稿已变化。请先复制预览内容，再重新打开 AI 写作。");
    return;
  }
  row.text = row.text.slice(0, change.start) + change.text + row.text.slice(change.end);
  closeAssistant();
  void nextTick(() => editor.value?.setSelectionRange(change.start, change.start + change.text.length));
}
// 不同项目的第一集通常都叫 ep_001，关联节点时把项目也纳入标识。
async function chapterKey(project: string, episode: string) {
  const bytes = new TextEncoder().encode(JSON.stringify([project, episode]));
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  return Array.from(digest, n => n.toString(16).padStart(2, "0")).join("");
}
async function send() {
  const row = current.value;
  if (locked.value || !row?.text.trim()) return;
  sending.value = true;
  try {
    const id = bookId.value ? await chapterKey(bookId.value, row.id) : row.id;
    await verifyChapter(row);
    if (disposed || !props.active) return;
    await props.sendChapter(props.directory, { ...row, id, title: row.title.trim() || "未命名" });
  } catch (error) { report(error); }
  finally { sending.value = false; }
}
watch(() => props.active, active => {
  if (active && !locked.value && !dirty.value && !choosing.value) void load();
});
function refreshBook() {
  if (!document.hidden && writingHost && props.active && !locked.value && !dirty.value && !choosing.value && bookId.value) void load();
}
function bookChanged(event: MessageEvent) {
  if (!writingHost || event.origin !== writingHost || event.source !== window.parent) return;
  if (event.data?.type !== "lum:writingBookChanged" || event.data.projectId !== bookId.value) return;
  // 输入法组词期间 v-model 还未标脏，不能用其他窗口的稿件替换输入框。
  if (document.hasFocus() && (document.activeElement === editor.value || document.activeElement === heading.value)) return;
  refreshBook();
}
window.addEventListener("message", bookChanged);
document.addEventListener("visibilitychange", refreshBook);
onScopeDispose(() => {
  disposed = true;
  window.removeEventListener("message", bookChanged);
  document.removeEventListener("visibilitychange", refreshBook);
});
defineExpose({ flushSave });
</script>

<style scoped lang="scss" src="./writingPanel.scss"></style>
