<template>
  <el-dialog v-model="visible" title="导演手册" class="directorDialog handbookDialog" alignCenter width="min(1040px, 95vw)"
    appendToBody destroyOnClose :closeOnClickModal="false">
    <template #header="{ titleId }">
      <div class="directorHeading">
        <icon-book-2 :size="20" aria-hidden="true" />
        <h2 :id="titleId">导演手册</h2>
        <span class="subtitle">画布与故事板共享项目设定</span>
        <el-button class="analysisButton" :disabled="saving || loading || broken || extracting" :icon="IconSparkles" @click="analyzing=true">
          AI 分析填写
        </el-button>
      </div>
    </template>
    <div v-loading="loading" class="book">
      <aside class="directory">
        <div class="titleLine directoryTitle"><h3>设定目录</h3><small>{{ draft.entries.length }} / 100</small></div>
        <nav aria-label="手册章节">
          <button class="chapter general" :aria-current="!current ? 'page' : undefined" @click="selected=''">
            <icon-book-2 :size="17" />全片设定
          </button>
          <div v-for="group of chapters" :key="group.kind" class="group">
            <button class="category" :title="'新建'+group.kind+'设定'" :aria-label="'新建'+group.kind+'设定'" :disabled="draft.entries.length>=100" @click="add(undefined,group.kind)">
              <component :is="kindIcons[group.kind]" :size="17" />
              {{ group.kind }}<small>{{ group.entries.length }}</small><icon-plus class="add" :size="16" />
            </button>
            <button v-for="entry of group.entries" :key="entry.id" class="chapter" :title="entry.name || '未命名'"
              :aria-current="current===entry ? 'page' : undefined" @click="selected=entry.id">
              <mentionThumbnail v-if="entry.image" :directory="directory" :thumbnail="{url:entry.image.path,mimeType:entry.image.mimeType}" />
              <span v-else class="initial" aria-hidden="true">{{ entry.name.trim().slice(0,1) || '·' }}</span>
              <span class="caption">{{ entry.name || '未命名' }}</span>
            </button>
          </div>
        </nav>
        <div class="mobileIndex">
          <select v-model="selected" aria-label="设定目录">
            <option value="">全片设定</option>
            <option v-for="entry of draft.entries" :key="entry.id" :value="entry.id">{{ entry.kind }} · {{ entry.name || '未命名' }}</option>
          </select>
          <button aria-label="新建设定" title="新建设定" :disabled="draft.entries.length>=100" @click="add()"><icon-plus :size="17" /></button>
        </div>
        <label class="assetPicker" :title="pictures.length ? '从资产中心加入设定' : '打开故事板后可从资产中心加入'">
          <icon-photo-plus :size="16" />
          <select aria-label="从资产中心加入" value="" :disabled="!pictures.length || draft.entries.length>=100" @change="add(($event.target as HTMLSelectElement).value)">
            <option disabled value="">从资产中心加入</option>
            <option v-for="item of pictures" :key="item.id" :value="item.id">{{ kindOf(item) }} · {{ item.name }}</option>
          </select>
        </label>
        <div class="scope">
          <h3>应用范围</h3>
          <label>Agent 与脚本创作 <el-switch v-model="draft.enabled" size="small" aria-label="在本项目的 Agent 和脚本创作中使用" /></label>
          <label :class="{ inactive: !draft.enabled }">生图和视频提示词 <el-switch v-model="draft.media" size="small" :disabled="!draft.enabled" aria-label="也用于生图和视频提示词" /></label>
        </div>
        <button class="directorLink" :disabled="saving" aria-label="视觉导演与审美偏好" @click="film.direct()">
          <span class="directorStill" aria-hidden="true" />
          <span>视觉导演<small>风格与审美偏好</small></span>
          <icon-chevron-right :size="16" />
        </button>
      </aside>
      <div class="page">
        <div v-if="error" role="alert" class="notice problem">
          <icon-alert-circle :size="17" />{{ error }}
          <el-button size="small" :disabled="saving" @click="reload">重新读取并放弃修改</el-button>
        </div>
        <div v-else-if="analyzed" role="status" class="notice"><icon-check :size="16" />{{ analyzed }}</div>
        <div :key="selected" class="editor">
          <template v-if="current">
            <div class="titleLine">
              <h3>{{ current.kind }}设定</h3>
              <el-button type="danger" text size="small" :icon="IconTrash" @click="remove(current.id)">移除此条</el-button>
            </div>
            <div class="identity">
              <div class="portrait">
                <mentionThumbnail v-if="current.image" :key="current.image.path" :directory="directory"
                  :thumbnail="{url:current.image.path,mimeType:current.image.mimeType}" zoomLabel="查看设定参考图" />
                <div v-else><icon-photo :size="23" stroke="1.5" /><small>{{ current.kind==='角色' ? '定妆图' : '参考图' }}</small></div>
                <select aria-label="关联参考图" :value="current.image?.path ?? ''" :disabled="extracting" @change="link(current,($event.target as HTMLSelectElement).value)">
                  <option value="">{{ current.image ? '无参考图' : '选择参考图' }}</option>
                  <option v-if="current.image && !pictures.some(a=>a.path===current?.image?.path)" :value="current.image.path">{{ current.image.path }}</option>
                  <option v-for="item of pictures" :key="item.id" :value="item.path">{{ item.name }}</option>
                </select>
              </div>
              <div class="bio">
                <div class="pair">
                  <label>设定类型<select v-model="current.kind" aria-label="设定类型"><option v-for="kind of memoryKinds" :key="kind">{{ kind }}</option></select></label>
                  <label>名称<input v-model="current.name" aria-label="名称" maxlength="100" :placeholder="entryHints[current.kind].name" /></label>
                </div>
                <label>别名与关键词<input v-model="current.keywords" maxlength="250" placeholder="用逗号分隔，只填能识别这条设定的词" /></label>
              </div>
            </div>
            <label>连续性要求<textarea v-model="current.text" maxlength="1200" rows="3" :placeholder="entryHints[current.kind].detail" /></label>
            <characterAppearance v-if="visible && current.kind==='角色'" :key="current.id" v-model="current.appearance"
              v-model:busy="extracting" :image="current.image" :directory="directory" :mediaEnabled="draft.enabled && draft.media" />
            <small v-else-if="current.appearance">外观锁仅适用于角色。保存其他类型后将移除此条的外观锁。</small>
            <section v-if="current.kind==='角色'" class="stages">
              <h4><icon-microphone :size="17" />声音与剧情造型</h4>
              <div class="pair">
                <label>角色声线<input v-model="current.voice" aria-label="角色声线" maxlength="180" placeholder="温和低沉，句尾轻收" /></label>
                <label>音色 ID<input v-model="current.voiceId" aria-label="音色 ID" maxlength="180" placeholder="供应商提供的音色 ID（选填）" /></label>
              </div>
              <div class="pair stageChoice">
                <label>默认造型
                  <select v-model="current.activeStage" aria-label="默认造型">
                    <option :value="undefined">基础造型</option>
                    <option v-for="stage in current.stages" :key="stage.id" :value="stage.id">{{ stage.name }}</option>
                  </select>
                </label>
                <el-button :icon="IconPlus" :disabled="(current.stages?.length || 0)>=20" @click="addStage(current)">新增造型</el-button>
              </div>
              <small>沿用基础脸型与身材。换装、受伤等变化单独保存为造型，在生图或视频节点按镜选择。</small>
              <details v-for="stage in current.stages" :key="stage.id" :open="stage.id === editingStage">
                <summary>{{ stage.name || '新造型' }}{{ current.activeStage === stage.id ? ' · 默认' : '' }}</summary>
                <div class="stageDetails">
                  <div class="pair">
                    <input v-model="stage.name" maxlength="60" placeholder="造型名称，如少年时期" aria-label="造型名称" />
                    <el-button text type="danger" size="small" @click="removeStage(current,stage.id)">移除造型</el-button>
                  </div>
                  <div class="pair">
                    <label>发型<input v-model="stage.hair" aria-label="阶段发型" maxlength="56" placeholder="留空沿用基础发型" /></label>
                    <label>服饰<input v-model="stage.costume" aria-label="阶段服饰" maxlength="56" placeholder="留空沿用基础服饰" /></label>
                  </div>
                  <textarea v-model="stage.note" maxlength="320" rows="2" aria-label="阶段状态" placeholder="第 3 集雨夜，左袖湿透，走路稍慢" />
                  <div class="pair">
                    <mentionThumbnail v-if="stage.image" :key="stage.image.path" :directory="directory" :thumbnail="{url:stage.image.path,mimeType:stage.image.mimeType}" zoomLabel="查看造型定妆图" />
                    <select aria-label="造型定妆图" :value="stage.image?.path || ''" @change="link(stage,($event.target as HTMLSelectElement).value)">
                      <option value="">沿用基础定妆图</option>
                      <option v-if="stage.image && !pictures.some(a=>a.path===stage.image?.path)" :value="stage.image.path">{{ stage.image.path }}</option>
                      <option v-for="item of pictures" :key="item.id" :value="item.path">{{ item.name }}</option>
                    </select>
                  </div>
                </div>
              </details>
            </section>
          </template>
          <template v-else>
            <div>
              <div class="titleLine"><h3>全片设定</h3><small>已填写 {{ completed }} / {{ globals.length }}</small></div>
              <p>启用后，每个镜头都会参考以下设定。只与某个角色或场景有关的内容，单独建条目。</p>
            </div>
            <div class="globalFields">
              <label v-for="field in globals" :key="field.key">
                <span><component :is="fieldIcons[field.key]" :size="17" />{{ field.label }}<small v-if="draft[field.key]">{{ draft[field.key].length }} / 1200</small></span>
                <textarea v-model="draft[field.key]" :aria-label="field.label" :placeholder="fieldHints[field.key]" maxlength="1200" rows="4" />
              </label>
            </div>
          </template>
          <section class="match">
            <h4><icon-focus-2 :size="17" />镜头匹配预览<small>仅本地预览</small></h4>
            <input v-model="example" aria-label="试一段镜头描述" placeholder="试写一段镜头描述，例如林夏在码头等船" />
            <small role="status">{{ example ? '匹配到的设定 · '+(matches.join('、') || '仅全片设定') : '按名称、别名和关键词查找本镜会用到的设定。' }}</small>
            <details v-if="draft.enabled && example && draft.media">
              <summary>生成时附加的文字</summary>
              <pre>{{ formatFilmMemory(draft,example,'media',4800) || '暂无文字设定' }}</pre>
              <small>实际长度受模型限制，优先保留原提示词和角色外观。</small>
            </details>
          </section>
        </div>
      </div>
    </div>
    <template #footer>
      <div class="directorFooter handbookFooter">
        <span><icon-shield-lock :size="16" />定妆图仅在主动提取、确认检查或选作生成参考时发送。</span>
        <el-button :disabled="saving" @click="visible=false">取消</el-button>
        <el-button class="directorPrimary" type="primary" :loading="saving" :disabled="loading || broken || extracting" @click="save">保存手册</el-button>
      </div>
    </template>
  </el-dialog>
  <filmAnalysis v-if="visible && analyzing" :directory="directory" :draft="draft" :currentWork="currentWork"
    :readNodes="readNodes" @close="analyzing=false" @apply="applyAnalysis" />
</template>

<script setup lang="ts">
import { computed, ref, shallowRef, onScopeDispose } from "vue";
import { ElMessage } from "element-plus";
import { emptyFilmMemory, filmMemoryPath, filmMemoryMaxBytes, parseFilmMemory, matchingFilmEntries, formatFilmMemory, memoryKinds, type FilmEntry } from "@lum/node-shared/filmMemory";
import useWorkspaceFiles, { type TextSnapshot } from "@/lib/workspaceFiles";
import mentionThumbnail from "@/components/agent/mentionThumbnail.vue";
import {
  IconAlertCircle, IconBan, IconBook2, IconBox, IconCheck, IconChevronRight, IconFileText, IconFocus2,
  IconMapPin, IconMicrophone, IconPalette, IconPhoto, IconPhotoPlus, IconPlus, IconShieldLock, IconSparkles,
  IconTrash, IconUser, IconUsers, IconWorld,
} from "@tabler/icons-vue";
import type { BoardAsset, BoardProject } from "../panels/storyboard/boardProject";
import { mergeWritingHandbook, type WritingProduction } from "../panels/writing/writingProduction";
import type { listFilmSources } from "./filmSources";
import { filmFields as globals } from "./filmAnalysis";
import filmAnalysis from "./filmAnalysis.vue";
import characterAppearance from "./characterAppearance.vue";
import { useFilmMemory } from "@lum/node-shared/useFilmMemory";
const film = useFilmMemory();

const props = defineProps<{
  directory: string; assets: BoardAsset[]; currentWork?: BoardProject; readNodes: Parameters<typeof listFilmSources>[1];
}>();
const files = useWorkspaceFiles(props.directory);
const saved = shallowRef(emptyFilmMemory()), draft = ref(emptyFilmMemory());
const visible = ref(false), loading = ref(false), saving = ref(false), broken = ref(false), error = ref("");
const selected = ref(""), example = ref("");
const analyzing=ref(false), analyzed=ref(""), extracting=ref(false);
function applyAnalysis(next: typeof draft.value, count: number) {
  draft.value=next;
  selected.value="";
  analyzed.value="已填入 "+count+" 项草稿，核对后请保存手册。";
}
const matches = computed(() => matchingFilmEntries(draft.value,example.value).map(entry => entry.name));
const current = computed(() => draft.value.entries.find(item=>item.id===selected.value));
const kindIcons = { 角色: IconUser, 场景: IconMapPin, 道具: IconBox, 剧情: IconFileText };
const entryHints = {
  角色: { name: "林夏", detail: "记录性格、动机和前后镜头要延续的动作或状态" },
  场景: { name: "渡船码头", detail: "记录空间布局、光线方向、天气和出入口" },
  道具: { name: "旧怀表", detail: "记录材质、磨损、归属和摆放位置" },
  剧情: { name: "最后一班船", detail: "记录已发生的事件，以及每个人此时掌握的信息" },
};
const fieldIcons = { world: IconWorld, story: IconUsers, style: IconPalette, avoid: IconBan };
const fieldHints = {
  world: "故事发生在哪里、哪个年代？写下这个世界必须遵守的规则。",
  story: "主角想得到什么？写下人物之间的关系、矛盾和已发生的转折。",
  style: "例如低饱和冷色调，侧逆光勾勒轮廓，近景保留自然肤质。",
  avoid: "列出需要避开的元素，如现代路牌、错误年代的服装或多余字幕。",
};
const chapters = computed(() => memoryKinds.map(kind => ({ kind, entries: draft.value.entries.filter(entry => entry.kind === kind) })));
const completed = computed(() => globals.filter(field => draft.value[field.key].trim()).length);
const editingStage = ref("");
function addStage(entry:FilmEntry) {
  const stages=entry.stages ??= [];
  if (stages.length>=20) return;
  editingStage.value=crypto.randomUUID();
  stages.push({id:editingStage.value,name:"造型 "+(stages.length+1),costume:"",hair:"",note:""});
}
function removeStage(entry:FilmEntry, id:string) {
  entry.stages=entry.stages?.filter(stage=>stage.id!==id);
  if(entry.activeStage===id) delete entry.activeStage;
}
const pictures = computed(() => props.assets.filter(item=>/^image\/(png|jpeg|webp|gif|avif|bmp)$/i.test(item.mimeType) && item.path));
const kindOf = (item?: BoardAsset) => item?.kind==="scene" ? "场景" : item?.kind==="prop" ? "道具" : "角色";
let snapshot: TextSnapshot | undefined;
const lifetime = new AbortController();
onScopeDispose(()=>lifetime.abort());
function reset() {
  analyzing.value=false;
  analyzed.value="";
  draft.value = structuredClone(saved.value);
  selected.value = example.value = "";
}
async function reload() {
  if (loading.value || saving.value) return;
  loading.value = true;
  error.value = "";
  try {
    const { signal } = lifetime;
    const exists = (await files.list("",signal)).entries.some(file=>file.name===filmMemoryPath);
    snapshot = exists ? await files.readTextSnapshot(filmMemoryPath,{maxBytes:filmMemoryMaxBytes,signal}) : undefined;
    saved.value = snapshot ? parseFilmMemory(snapshot.text) : emptyFilmMemory();
    broken.value = false;
    reset();
  } catch {
    saved.value = emptyFilmMemory();
    broken.value = true;
    error.value = "无法读取项目手册。请检查 filmMemory.json 是否完整，文件不会被覆盖。";
  } finally { loading.value = false; }
}
function link(entry: Pick<FilmEntry,"image">, path: string) {
  const asset = pictures.value.find(pic=>pic.path===path);
  entry.image = asset ? {path:asset.path,mimeType:asset.mimeType} : undefined;
}
function add(assetId?: string, kind: FilmEntry["kind"] = "角色") {
  const item = pictures.value.find(pic=>pic.id===assetId);
  const existing = item && draft.value.entries.find(entry=>entry.image?.path===item.path);
  if (existing) { selected.value=existing.id; return; }
  const entry: FilmEntry = { id:crypto.randomUUID(), kind:item ? kindOf(item) : kind, name:item?.name.slice(0,100) ?? "", keywords:"", text:"" };
  if (item) link(entry,item.path);
  draft.value.entries.push(entry);
  selected.value=entry.id;
}
function remove(id: string) {
  draft.value.entries = draft.value.entries.filter(item=>item.id!==id);
  selected.value="";
}
async function save() {
  if (saving.value || loading.value || broken.value || extracting.value) return;
  const unnamed = draft.value.entries.find(item=>item.kind==="角色" && item.stages?.some(stage=>!stage.name.trim()));
  if(unnamed){selected.value=unnamed.id;error.value="请填写造型名称";return;}
  const invalid = draft.value.entries.find(item=>!item.name.trim() || (!item.text.trim() && !item.image && !(item.kind==="角色" && (item.voice?.trim() || item.voiceId?.trim() || item.stages?.length))
    && !(item.kind === "角色" && item.appearance && Object.values(item.appearance.fields).some(value => value?.trim()))));
  if (invalid) { selected.value=invalid.id; error.value="请填写名称，并补充设定、角色外观或关联参考图。"; return; }
  saving.value=true;
  try {
    const next = parseFilmMemory(JSON.stringify(draft.value));
    const text = JSON.stringify(next,null,2);
    if (new TextEncoder().encode(text).length>filmMemoryMaxBytes) { error.value="手册超过 512 KB，请精简内容。"; return; }
    if (snapshot) {
      const revision = await files.writeTextSnapshot(filmMemoryPath,text,snapshot);
      snapshot={...snapshot,revision,text};
    } else {
      await files.writeJson(filmMemoryPath,next,true);
      snapshot=await files.readTextSnapshot(filmMemoryPath,{maxBytes:filmMemoryMaxBytes});
      if (JSON.stringify(parseFilmMemory(snapshot.text))!==JSON.stringify(next)) { broken.value=true; throw new Error(); }
    }
    if (lifetime.signal.aborted) return;
    saved.value=next;
    error.value="";
    visible.value=false;
    if (!syncingWriting) ElMessage.success("导演手册已保存");
    return true;
  } catch {
    error.value="保存失败，项目手册可能已被其他窗口修改。请先保留本次编辑，再重新读取。";
  } finally { saving.value=false; }
}
let syncingWriting = false;
async function importWritingSettings(data: WritingProduction) {
  if (visible.value || syncingWriting || loading.value || saving.value || extracting.value) {
    throw Error("导演手册正在使用，请先完成编辑后再同步。");
  }
  syncingWriting = true;
  try {
    await reload();
    if (broken.value) throw Error(error.value);
    lifetime.signal.throwIfAborted();
    const { book, added, report } = mergeWritingHandbook(saved.value, data);
    if (added) {
      draft.value = book;
      if (!await save()) throw Error(error.value || "请打开导演手册核对保存结果。");
    }
    return report;
  } finally {
    syncingWriting = false;
  }
}
void reload();
window.addEventListener("focus", () => {
  if (!visible.value) void reload();
}, { signal: lifetime.signal });
defineExpose({
  importWritingSettings,
  read: () => saved.value,
  open: () => {
    if (syncingWriting) { ElMessage.info("正在同步编剧资料，请稍后打开手册。"); return; }
    if (!visible.value) {
      visible.value=true;
      reset();
      void reload();
    }
  },
});
</script>

<style scoped lang="scss">
.directorHeading .analysisButton {
  color: var(--directorLink);
  border-color: var(--directorBorder);
  background: var(--directorSubtle);
  font-size: 13px;
  &:enabled:hover { border-color: var(--directorLink); }
}
.book {
  flex: 1;
  min-height: 0;
  display: grid;
  grid-template-columns: 246px minmax(0, 1fr);
  h3, h4, p, pre { margin: 0; }
  h3 { font-weight: 650; font-size: 17px; }
  h4 { display: flex; align-items: center; gap: 8px; font-size: 14px; font-weight: 600; }
  h4 svg, .globalFields svg { color: var(--directorLink); }
  small, p { font-size: 12px; color: var(--directorMuted); overflow-wrap: anywhere; font-weight: 400; }
  p { margin-top: 5px; font-size: 13px; }
  .titleLine { display: flex; align-items: center; justify-content: space-between; }
  .titleLine small, .globalFields small { font-variant-numeric: tabular-nums; }
  .directory, .page { display: flex; flex-direction: column; min-height: 0; min-width: 0; }
  .directory {
    padding: 21px 14px 14px;
    border-right: 1px solid var(--directorBorder);
    background: color-mix(in srgb, var(--directorFill) 52%, transparent);
    overflow-y: auto;
    h3 { font-size: 13px; }
    .directoryTitle { padding: 0 9px 11px; }
    button {
      display: flex;
      align-items: center;
      gap: 9px;
      width: 100%;
      background: none;
      color: inherit;
      padding: 8px 10px;
      border: 0;
      border-radius: 8px;
      font: inherit;
      text-align: left;
      &:hover:enabled { background: var(--lum-hover); }
      &:disabled { opacity: .55; cursor: default; }
    }
    nav {
      flex: 1;
      min-height: 142px;
      overflow: auto;
      scrollbar-width: thin;
      padding: 3px;
      margin: -3px;
    }
    .chapter {
      font-size: 13px;
      padding-block: 6px;
      .caption { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
      .initial, .mentionThumbnail {
        width: 26px;
        height: 26px;
        flex: none;
        border-radius: 6px;
      }
      .initial {
        display: grid;
        place-items: center;
        font-size: 12px;
        color: var(--directorMuted);
        background: var(--directorBorder);
      }
      &.general { padding-block: 10px; font-weight: 550; margin-bottom: 7px; }
      &[aria-current=page] {
        background: var(--directorSubtle);
        color: var(--directorLink);
        font-weight: 650;
      }
    }
    .group + .group { margin-top: 3px; }
    .category {
      font-weight: 550;
      .add { margin-left: auto; color: var(--directorMuted); }
      &:hover:enabled .add { color: var(--directorText); }
    }
    .assetPicker {
      position: relative;
      display: flex;
      align-items: center;
      margin-block: 15px 0;
      svg { position: absolute; left: 10px; color: var(--directorMuted); pointer-events: none; }
      select { padding-left: 32px; font-size: 13px; }
    }
    .scope {
      margin: 18px 6px 14px;
      padding-top: 16px;
      border-top: 1px solid var(--directorBorder);
      display: grid;
      gap: 6px;
      label { display: flex; align-items: center; justify-content: space-between; gap: 7px; cursor: pointer; font-weight: 400; }
      .inactive { color: var(--directorMuted); cursor: default; }
      .el-switch { --el-switch-on-color: var(--directorAccent); }
      .el-switch.is-checked :deep(.el-switch__action) { background: var(--directorOnAccent); }
    }
    .directorLink {
      border-top: 1px solid var(--directorBorder);
      border-radius: 0;
      padding: 14px 0 0;
      justify-content: space-between;
      font-weight: 600;
      flex-shrink: 0;
      &:hover:enabled { color: var(--directorLink); background: none; }
      small { display: block; margin-top: 2px; }
    }
    .mobileIndex { display: none; }
  }
  input, select, textarea {
    width: 100%;
    box-sizing: border-box;
    padding: 8px 10px;
    border-radius: 8px;
    border: 1px solid var(--directorBorder);
    color: var(--directorText);
    background: var(--directorFill);
    min-width: 0;
    font: inherit;
    font-weight: 400;
    font-size: 13px;
    &:hover:enabled { border-color: color-mix(in srgb, var(--directorText) 30%, var(--directorBorder)); }
    &:disabled { opacity: .6; }
  }
  input, select { height: 36px; }
  select { text-overflow: ellipsis; option { background: var(--lum-surface); } }
  textarea { resize: vertical; line-height: 1.75; }
  .editor {
    display: flex;
    flex-direction: column;
    gap: 20px;
    padding: 21px var(--directorGutter) 24px;
    overflow-y: auto;
    scrollbar-width: thin;
    overscroll-behavior: contain;
    > * { flex: none; }
    label { display: grid; gap: 6px; min-width: 0; font-weight: 550; }
    small, p, pre { line-height: 1.65; }
    summary { font-weight: 550; overflow-wrap: anywhere; }
    .globalFields {
      display: grid;
      grid-template-columns: repeat(2, minmax(0,1fr));
      gap: 18px;
      label { font-size: 14px; align-content: start; gap: 9px; }
      span { display: flex; align-items: center; gap: 8px; }
      small { margin-left: auto; font-size: 11px; }
      textarea { padding: 11px 13px; min-height: clamp(94px, 15dvh, 140px); }
    }
    section { border-top: 1px solid var(--directorBorder); padding-top: 17px; }
    .match {
      display: grid;
      gap: 8px;
      h4 small { margin-left: auto; }
      pre { margin-block: 9px; padding: 10px; background: var(--directorFill); white-space: pre-wrap; overflow-wrap: anywhere; font-family: inherit; }
    }
    .pair {
      display: flex;
      align-items: center;
      gap: 12px;
      min-width: 0;
      > :is(label, input, select) { flex: 1; }
      .mentionThumbnail { width: 86px; height: 62px; }
    }
    .identity {
      display: grid;
      grid-template-columns: 122px minmax(0,1fr);
      gap: 18px;
      .portrait {
        display: grid;
        gap: 6px;
        > div, .mentionThumbnail {
          width: 100%;
          height: 94px;
          border-radius: 8px;
          background: var(--directorFill);
          color: var(--directorMuted);
          :deep(img) { object-fit: contain; }
        }
        > div { display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 6px; }
        select { padding-inline: 7px; }
      }
      .bio { display: grid; gap: 12px; }
      .pair > label:first-child { flex: 0 0 30%; }
    }
    .stages {
      display: grid;
      gap: 12px;
      .stageChoice { align-items: flex-end; }
      .stageChoice button { height: 36px; }
      details { padding: 10px 12px; border-radius: 8px; background: var(--directorFill); }
      .stageDetails {
        display: grid;
        gap: 10px;
        padding-top: 10px;
        :is(input,textarea,select) { background: var(--lum-surface); }
      }
    }
  }
  .notice {
    padding: 9px var(--directorGutter);
    display: flex;
    align-items: center;
    gap: 8px;
    color: var(--directorLink);
    background: var(--directorSubtle);
    svg { flex-shrink: 0; }
    button { margin-left: auto; }
    &.problem { color: var(--el-color-danger); background: var(--el-color-danger-light-9); }
  }
}
.handbookFooter > span {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  margin-right: auto;
  color: var(--directorMuted);
  font-size: 12px;
  line-height: 1.5;
  svg { flex-shrink: 0; }
}
@media (max-width: 880px) {
  .book {
    grid-template-columns: 208px minmax(0, 1fr);
    .directory .directorLink small { display: none; }
    .editor .globalFields { gap: 14px; }
  }
}
@media (max-width: 720px) {
  .book {
    display: flex;
    flex-direction: column;
    .directory {
      display: grid;
      align-items: center;
      grid-template-columns: 1fr 1fr auto;
      gap: 10px;
      padding: 10px var(--directorGutter);
      border: 0;
      border-bottom: 1px solid var(--directorBorder);
      flex: none;
      .directoryTitle, nav, .scope h3 { display: none; }
      .mobileIndex { display: flex; min-width: 0; gap: 4px; }
      .mobileIndex button { width: auto; padding: 5px; }
      .assetPicker { margin: 0; min-width: 0; }
      .directorLink {
        padding: 6px;
        border: none;
        flex-wrap: nowrap;
        white-space: nowrap;
        .directorStill, svg { display: none; }
      }
      .scope { grid-row: 2; grid-column: 1/-1; display: flex; gap: 12px; justify-content: space-between; margin: 0; padding: 0; border: none; }
      .scope label { font-size: 12px; gap: 4px; }
    }
    .page { flex: 1; }
    .editor {
      padding-block: 15px;
      gap: 15px;
      .identity { grid-template-columns: 98px minmax(0,1fr); gap: 10px; }
      .identity .pair > label:first-child { flex-basis: 42%; }
    }
    .notice { flex-wrap: wrap; }
  }
}
@media (max-width: 520px) {
  .book {
    .directory {
      gap: 7px;
      .assetPicker { justify-self: center; }
      .assetPicker select { padding-inline: 5px; }
      .assetPicker svg { display: none; }
    }
    .editor .globalFields { grid-template-columns: minmax(0, 1fr); }
    .editor .pair { gap: 7px; }
  }
  .handbookFooter > span { flex-basis: 100%; }
}
</style>
