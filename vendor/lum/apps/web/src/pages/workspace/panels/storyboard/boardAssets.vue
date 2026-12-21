<template>
  <el-dialog v-if="!pickerOnly" v-model="visible" title="资产中心" class="boardAssetCenter" modalClass="boardAssetShade" appendToBody :closeOnClickModal="true" :showClose="true">
    <nav class="assetTabs" aria-label="资产分类">
      <button v-for="tab in assetTabs" :key="tab.kind" class="categoryButton" :aria-label="tab.label" :aria-pressed="category===tab.kind" @click="selectTab(tab.kind)">
        <component :is="icons[tab.kind]" :size="16" aria-hidden="true" />{{ tab.label }}<small>{{ catalog.filter(item => item.kind === tab.kind).length }}</small>
      </button>
      <div class="catalogActions">
        <div v-if="assetBridge" class="assetTransfer" role="group" aria-label="本作品全部已采用图">
          <small>全部已采用图</small>
          <button type="button" :disabled="!!sending" title="用本作品全部已采用图补齐脚本中同类同名的缺图资产" @click="sendAssets('script')">
            <icon-file-text :size="16" aria-hidden="true" />{{ sending === "script" ? "放入中…" : "一键放入脚本" }}
          </button>
          <button type="button" :disabled="!!sending" title="将本作品全部已采用图放入当前工作流画布" @click="sendAssets('canvas')">
            <icon-layout-grid :size="16" aria-hidden="true" />{{ sending === "canvas" ? "放入中…" : "一键放入画布" }}
          </button>
        </div>
        <button v-if="!active" class="assetAgentButton" @click="openAgent"><icon-sparkles :size="15" /> AI 编剧</button>
        <button v-if="roots.length" class="createAsset" @click="addRoot"><icon-plus :size="15" />新增{{ entryLabels[category] }}</button>
      </div>
    </nav>
    <div class="assetBody" :class="{editing:!!active}">
      <div class="catalogScroll">
        <div v-if="!roots.length" class="emptyCatalog">
          <component :is="icons[category]" :size="34" stroke="1.5" aria-hidden="true" />
          <strong>还没有{{ entryLabels[category] }}资产</strong>
          <p>新建后可以生成图片，也可以导入本地或画布中的成图。</p>
          <button class="createAsset" @click="addRoot"><icon-plus :size="16" />新增{{ entryLabels[category] }}</button>
        </div>
        <div v-else class="catalogGrid">
          <article v-for="item in roots" :key="item.id" class="family" :class="item.kind">
            <boardAssetTile :entry="item" :directory="directory" :selected="item.id===active?.id" :portrait="item.kind==='character'" v-on="tileEvents" />
            <div v-if="item.kind==='character'" class="children">
              <div class="lookList">
                <boardAssetTile v-for="child in children(item)" :key="child.id" :entry="child" :directory="directory" :selected="child.id===active?.id" v-on="tileEvents" />
              </div>
              <button class="addTile" @click="addChild(item)"><b>＋</b>新增妆造</button>
            </div>
            <div v-else-if="item.kind==='scene'" class="children">
              <boardAssetTile v-for="child in children(item)" :key="child.id" :entry="child" :directory="directory" :selected="child.id===active?.id" v-on="tileEvents" />
              <button class="addTile" @click="addChild(item)"><b>＋</b>新增机位</button>
            </div>
          </article>
        </div>
      </div>
      <boardAssetEditor v-if="active" :key="active.id" ref="inspector" :entry="active" :parent="parent" :recordId="initialRecord" :listCanvasImages="listCanvasImages" :directory="directory" :project="project" :shot="shot" :persist="persist"
        @close="editingId=''" @preview="preview" @reference="chooseReference" @chooseCamera="chooseCamera" @editCharacter="edit">
        <template #agent>
          <button type="button" @click="openAgent"><icon-sparkles :size="14" /> AI 编剧</button>
        </template>
      </boardAssetEditor>
    </div>
    <div ref="agentMount" class="agentMount"></div>
    <div class="drawerHandles"><button aria-pressed="true" @click="visible=false">资产中心</button><button @click="emit('tasks')">任务中心</button></div>
  </el-dialog>
  <el-dialog v-if="scriptTarget" :modelValue="true" title="选择接收资产图的脚本" width="min(460px, 94vw)" appendToBody @close="scriptTarget=undefined">
    <section class="refPicker scriptPicker">
      <p>画布「{{ scriptTarget.name }}」 · 仅补齐同类同名的缺图资产</p>
      <div class="pickerList">
        <button v-for="(script,index) in scriptTarget.scripts" :key="script.id" type="button" :disabled="!!sending" @click="sendAssets('script',script.id)">
          <span>{{ index + 1 }}. {{ script.label || "脚本" }} · {{ script.id.slice(-6) }}</span>
          <strong v-if="shot.scriptSource?.canvasPath === scriptTarget.canvasPath && shot.scriptSource.nodeId === script.id">本镜来源</strong>
        </button>
      </div>
    </section>
  </el-dialog>
  <el-dialog v-model="pickerOpen" title="引用本作品资产" width="min(610px, 94vw)" appendToBody @closed="closedPicker">
    <section class="refPicker">
      <input v-model="search" type="search" aria-label="搜索角色、机位或道具" placeholder="搜索角色、机位或道具" />
      <div class="pickerList"><button v-for="{asset,selected} in choices" :key="asset.id" @click="useRef(asset)" :aria-pressed="!!selected">
        <mentionThumbnail v-if="asset.mimeType.startsWith('image/')" :directory="directory" :thumbnail="{url:asset.path,mimeType:asset.mimeType}"/>
        <span>{{ asset.name }}</span><strong>{{ selected?'✓':'＋' }}</strong></button></div>
      <p v-if="!choices.length" role="status">{{ search.trim() ? '没有找到匹配的资产。' : familyFilter ? '这个资产还没有可引用的成图。' : '暂无可引用的成图。可以从下方添加素材。' }}</p>
      <div class="row"><button @click="pickerOpen=false;pickerOnly=false">打开资产中心</button>
        <button :disabled="busy" @click="upload?.click()">从本地添加</button><button :disabled="busy" @click="library=true">从素材库添加</button></div>
      <input ref="upload" type="file" multiple hidden accept="image/*,video/*,audio/*" @change="uploadFiles" />
      <details><summary>首尾帧素材</summary><div class="row"><label v-for="role in frameRoles" :key="role.key">{{ role.label }}
        <select :value="shot.frames[role.key]" @change="assignFrame(role.key,($event.target as HTMLSelectElement).value)"><option value="">未指定</option>
          <option v-for="a in mediaChoices.filter(a=>a.mimeType.startsWith('image/'))" :key="a.id" :value="a.id">{{ a.name }}</option></select></label></div></details>
      <p v-if="busy" role="status">正在导入素材，关闭窗口后仍会绑定到本镜。</p>
      <p v-if="error || jobs.errors.get('importMedia')" role="alert">{{ error || jobs.errors.get('importMedia') }}</p>
    </section>
  </el-dialog>
  <el-dialog v-if="library" v-model="library" title="从 Lum 素材库添加" appendToBody destroyOnClose width="min(960px,95vw)">
    <assetLibrary v-model="library" expanded :directory="directory" :canSelect="canSelect" :selecting="busy" @select="importLibrary" />
  </el-dialog>
  <el-image-viewer v-if="previewUrl" :urlList="[previewUrl]" teleported hideOnClickModal @close="closePreview">
    <template #toolbar="{actions,reset}"><span class="previewTools">
      <button @click="actions('zoomOut')">缩小</button><button @click="actions('zoomIn')">放大</button>
      <button @click="actions('anticlockwise')">左转</button><button @click="actions('clockwise')">右转</button>
      <button @click="reset">适应 / 原始大小</button><button @click="download">下载</button></span></template>
  </el-image-viewer>
</template>
<script setup lang="ts">
import { computed, inject, nextTick, onScopeDispose, ref, shallowRef, watch } from "vue";
import axios from "axios";
import { ElMessage, ElMessageBox } from "element-plus";
import { IconUserSquare, IconBuildingCastle, IconBox, IconPlus, IconSparkles, IconFileText, IconLayoutGrid } from "@tabler/icons-vue";
import { getMediaMimeType } from "@lum/node-shared/mediaTypes";
import useWorkspaceFiles from "@/lib/workspaceFiles";
import saveFile from "@/lib/saveFile";
import mentionThumbnail from "@/components/agent/mentionThumbnail.vue";
import assetLibrary from "../canvas/components/assetLibrary.vue";
import boardAssetTile from "./boardAssetTile.vue";
import type { ListCanvasImages } from "../canvas/canvasFiles";
import boardAssetEditor from "./boardAssetEditor.vue";
import { adoptedRecord, assetTabs, availableAssets, shotAssetOptions, bindShotAssets, characterReferenceAsset, createAssetFamily, entryLabels, importLegacyEntries, newAssetEntry, type AssetEntry, type AssetMedia, type AssetTab } from "./boardAssetCatalog";
import { storeAssetBlob } from "./boardAssetImages";
import { useAssetJobs } from "./boardAssetJobs";
import { insertManualPromptReference } from "./boardAutoReferences";
import type { BoardAsset, BoardProject, BoardShot } from "./boardProject";
import type { BoardShotJobs } from "./boardFrameJobs";
import { useBoardAgent } from "./boardAgentContext";
import { boardAssetSource, type BoardAssetBridge } from "./boardAssetTransfer";

const props=defineProps<{directory:string;project:BoardProject;shot:BoardShot;jobs:BoardShotJobs;referenceIds:string[];persist:()=>Promise<void>;listCanvasImages:ListCanvasImages;startPicker?:boolean;initialId?:string;initialRecord?:string}>();
const visible=defineModel<boolean>({required:true}),emit=defineEmits<{tasks:[]}>();
importLegacyEntries(props.project);
const catalog=computed(()=>props.project.assetCatalog!);
const category=ref<AssetTab>("character"),editingId=ref("");
const roots=computed(()=>catalog.value.filter(item=>item.kind===category.value));
const active=computed(()=>catalog.value.find(i=>i.id===editingId.value));
const inspector=ref<InstanceType<typeof boardAssetEditor>>();
const parent=computed(()=>catalog.value.find(i=>i.id===active.value?.parentId));
const agent=useBoardAgent();
const assetJobs=useAssetJobs();
const agentMount=ref<HTMLElement>();
const agentScope=computed(()=>({
  kind:category.value,id:active.value?.id,
  label:[entryLabels[category.value],parent.value?.name,active.value?.name].filter(Boolean).join(" / "),
}));
const children=(item:AssetEntry)=>catalog.value.filter(c=>c.parentId===item.id);
const icons={character:IconUserSquare,scene:IconBuildingCastle,prop:IconBox};
const files=useWorkspaceFiles(props.directory), busy=computed(()=>props.jobs.active.has("importMedia")),error=ref(""),library=ref(false);
const pickerOnly=ref(!!props.startPicker),pickerOpen=ref(pickerOnly.value),search=ref("");
const assetBridge = inject<BoardAssetBridge>("boardAssetBridge");
const scriptTarget = shallowRef<ReturnType<BoardAssetBridge["target"]>>();
const sending = ref<"script" | "canvas">();
watch([visible, () => props.directory, () => props.project], () => { scriptTarget.value = undefined; }, { flush: "sync" });
async function sendAssets(destination: "script" | "canvas", scriptId?: string) {
  if (!assetBridge || sending.value || !visible.value) return;
  const selected = scriptTarget.value;
  scriptTarget.value = undefined;
  try {
    const target = assetBridge.target();
    if (!target) return ElMessage.warning("请先在工作流中打开目标画布，待加载完成后再放入图片。");
    if (scriptId && (selected?.canvasPath !== target.canvasPath || !target.scripts.some(item => item.id === scriptId))) {
      return ElMessage.warning("目标画布或脚本已切换，请重新选择。");
    }
    const source = boardAssetSource(props.project);
    if (!source.images.length) return ElMessage.info("本作品还没有已采用的图片，请先在资产中心采用成图。");
    if (destination === "script" && !scriptId) {
      if (!target.scripts.length) return ElMessage.warning("请先在工作流画布「" + target.name + "」中添加脚本节点。");
      if (target.scripts.length > 1) {
        scriptTarget.value = target;
        return;
      }
      scriptId = target.scripts[0]!.id;
    }
    sending.value = destination;
    const summary = await assetBridge.send(props.directory, target.canvasPath, source, scriptId);
    ElMessage.success(summary);
  } catch (cause) {
    ElMessage.error(cause instanceof Error ? cause.message : String(cause));
  } finally { sending.value = undefined; }
}
watch([agentScope,agentMount],([target,mount])=>{
  if(visible.value && !pickerOnly.value && mount) agent.follow(target,mount);
},{immediate:true,flush:"post"});
function openAgent(){agent.open(agentScope.value,agentMount.value);}
const upload=ref<HTMLInputElement>(), familyFilter=ref("");
const mediaChoices=computed(()=>availableAssets(props.project,props.shot));
const boundReferences=computed(()=>mediaChoices.value.filter(asset=>props.referenceIds.includes(asset.id)));
function selectedReference(asset:BoardAsset) {
  const bound=boundReferences.value.find(item=>item.id===asset.id);
  if(bound || asset.kind!=="character" || !asset.mimeType.startsWith("image/")) return bound;
  return boundReferences.value.find(item=>item.kind==="character" && item.path===asset.path && item.mimeType.startsWith("image/"));
}
const choices=computed(()=>{
  const root=familyFilter.value;
  const ids=root?new Set(catalog.value.filter(e=>e.parentId===root).flatMap(e=>adoptedRecord(e)?.ids??[])):undefined;
  const query=search.value.trim().toLocaleLowerCase();
  return shotAssetOptions(props.project)
    .filter(asset=>(!ids || ids.has(asset.id)) && asset.name.toLocaleLowerCase().includes(query))
    .map(asset=>({asset,selected:selectedReference(asset)}));
});
const previewUrl=ref(""), previewMedia=ref<AssetMedia>();
let imageHandle:ReturnType<typeof files.acquireUrl>|undefined;
const frameRoles=[{key:"first",label:"首帧"},{key:"last",label:"尾帧"}] as const;
const tileEvents={edit,remove,preview,reference:chooseReference};
function selectTab(kind:AssetTab) {category.value=kind;editingId.value="";}
function edit(entry:AssetEntry) {
  const root=catalog.value.find(e=>e.id===entry.parentId)??entry;
  category.value=root.kind as AssetTab;editingId.value=entry.id;
}
if(props.initialId){const entry=catalog.value.find(e=>e.id===props.initialId);if(entry)edit(entry);}
function addRoot(){
  const kind=category.value, family=createAssetFamily(kind,"新"+entryLabels[kind]);
  catalog.value.push(...family);editingId.value=family[0]!.id;
}
function addChild(root:AssetEntry){
  const kind=root.kind==="scene"?"camera":"look";
  const child=newAssetEntry(kind,entryLabels[kind]+(children(root).length+1),root.id);
  catalog.value.push(child);
  if (kind==="camera" && adoptedRecord(root)?.image) void openCamera(child);
  else edit(child);
}
async function openCamera(camera:AssetEntry) {
  edit(camera);
  await nextTick();
  if (editingId.value===camera.id) inspector.value?.openCapture();
}
function chooseCamera(scene:AssetEntry) {
  const unused=children(scene).find(item=>item.kind==="camera" && !item.capture && !item.records.length);
  if (unused) void openCamera(unused);
  else addChild(scene);
}
function closePreview(){
  previewUrl.value="";
  previewMedia.value=undefined;
  imageHandle?.release();
  imageHandle=undefined;
}
onScopeDispose(closePreview);
async function preview(media:AssetMedia,item?:AssetEntry){
  closePreview();
  const characterImage=item && (item.kind==="character" || item.kind==="look")
    ? characterReferenceAsset(props.project,item) ?? adoptedRecord(item)?.sheet
    : undefined;
  const source=characterImage ?? media;
  const handle=files.acquireUrl(source.path,source.mimeType);
  imageHandle=handle;
  try {
    const url=await handle.url;
    if (handle!==imageHandle) return;
    previewMedia.value=source;
    previewUrl.value=url;
  } catch(cause) {
    if (handle!==imageHandle) return;
    closePreview();
    ElMessage.error(String(cause));
  }
}
async function download(){
  const m=previewMedia.value;if(!m)return;
  try{await saveFile(new Blob([await files.read(m.path)],{type:m.mimeType}),m.path.split("/").at(-1)!);}catch(cause){ElMessage.error(String(cause));}
}
function chooseReference(entry:AssetEntry, withPlan = false){
  if(entry.kind==="character" || entry.kind==="look"){
    const reference=characterReferenceAsset(props.project,entry);
    if(reference)void useRef(reference);
    else ElMessage.info("请先生成或导入"+entryLabels[entry.kind]+"图片");
    return;
  }
  if(entry.kind==="scene" && !withPlan){
    const variants=children(entry);
    if(!variants.some(v=>adoptedRecord(v)?.ids.length)){
      const old=adoptedRecord(entry), media=old?.at===""?props.project.assets.find(a=>a.id===old.ids[0]):undefined;
      if(media){void useRef(media);return;}
      if(variants[0])edit(variants[0]);else addChild(entry);
      ElMessage.info("先为本镜选用的机位生成或导入图片");return;
    }
    familyFilter.value=entry.id;search.value="";pickerOpen.value=true;return;
  }
  const id=adoptedRecord(entry)?.ids[0], asset=props.project.assets.find(a=>a.id===id);
  if(asset)void useRef(asset, withPlan);
}
function closedPicker(){familyFilter.value="";if(pickerOnly.value) visible.value=false;}
function syncFrameMode(shot: BoardShot, selecting = false) {
  const video = shot.video;
  if (!video || !selecting && video.workflow === "multi") return;
  const first = shot.frames.first || video.cardFirst, last = shot.frames.last || video.cardLast;
  if (selecting || video.workflow === "both" && !last || video.workflow === "first" && !first) {
    video.workflow = last ? "both" : first ? "first" : "multi";
  }
}
async function useRef(asset:BoardAsset, withPlan = false){
  const shot=props.shot;
  const reference=selectedReference(asset) ?? asset;
  try {
    const wasKeyframe = shot.frames.first === reference.id || shot.frames.last === reference.id;
    bindShotAssets(props.project,shot,[reference.id]);
    if (withPlan) shot.directedAsset = reference.id;
    if (wasKeyframe) syncFrameMode(shot);
    shot.prompt = insertManualPromptReference(props.project, shot, reference);
  } catch (cause) { ElMessage.warning(String(cause)); return; }
  try{await props.persist();ElMessage.success("已引用 "+reference.name);visible.value=false;}catch(cause){ElMessage.error(String(cause));}
}
async function assignFrame(role:"first"|"last", id:string){
  const shot=props.shot;shot.frames[role]=id;
  if(shot.video){
    if(role==="first"){shot.video.cardFirst="";delete shot.video.cardFirstPath;}
    else{shot.video.cardLast="";delete shot.video.cardLastPath;}
    syncFrameMode(shot, !!id);
  }
  if(id)shot.refs=shot.refs.filter(x=>x!==id);
  if (id === shot.directedAsset) delete shot.directedAsset;
  try{await props.persist();}catch(cause){error.value=String(cause);}
}
function removableFamily(entry:AssetEntry) {
  if (!catalog.value.includes(entry)) return;
  const entries=[entry,...children(entry)], ids=new Set(entries.flatMap(e=>e.records.flatMap(r=>r.ids)));
  const shotUsesAsset = (shot: typeof props.shot): boolean =>
    [...shot.refs, shot.frames.first, shot.frames.last].some(id => ids.has(id)) ||
    (shot.mergedFrom?.some(shotUsesAsset) ?? false);
  const used=props.project.episodes.some(ep=>ep.scenes.some(sc=>sc.shots.some(shotUsesAsset)));
  if (used || entries.some(e => assetJobs.isCameraQueued(e.id) || e.records.some(r => r.state === "pending"))) {
    ElMessage.warning(used ? "素材正在被分镜引用，请先移除镜头引用" : "该资产有待完成的生成任务");
    return;
  }
  return { entries, ids };
}
async function remove(entry:AssetEntry){
  if (!removableFamily(entry)) return;
  const ok=await ElMessageBox.confirm("将从本作品资产列表移除「"+entry.name+"」及其子项。原图片文件保留。","移除资产",{type:"warning",confirmButtonText:"移除",cancelButtonText:"取消"}).then(()=>true,()=>false);
  if(!ok)return;
  const family = removableFamily(entry);
  if (!family) return;
  const { entries, ids } = family;
  const removed=new Set(entries.map(e=>e.id));
  props.project.assetCatalog=catalog.value.filter(e=>!removed.has(e.id));
  props.project.assets=props.project.assets.filter(a=>!ids.has(a.id));
  if(removed.has(editingId.value))editingId.value="";
  try{await props.persist();}catch(cause){ElMessage.error(String(cause));}
}
const canSelect=(entry:{type:string;name:string})=>entry.type==="file" && /^(image|video|audio)\//.test(getMediaMimeType({name:entry.name,type:""}));
async function importBlobs(load:()=>Promise<{name:string;blob:Blob}[]>){
  if(busy.value)return;
  error.value="";
  const { shot, project, jobs, persist } = props;
  await jobs.run("importMedia", async () => {
    const list=await load();
    jobs.verify();
    if(shot.refs.length+list.length>64)throw Error("每镜最多可引用 64 个素材");
    for(const {name,blob} of list){
      const mime=getMediaMimeType({name,type:blob.type});
      if(!blob.size || !/^(image|video|audio)\//.test(mime))throw Error("请选择有效的图片、视频或音频");
      const media=await storeAssetBlob(files,new Blob([blob],{type:mime}),/\.([a-z0-9]{1,10})$/i.exec(name)?.[1]??"bin");
      jobs.verify();
      if (shot.refs.length >= 64) throw Error("本镜引用已满，后续素材未绑定。");
      const id=crypto.randomUUID();project.assets.push({...media,id,name:name.replace(/\.[^.]+$/,"")||name,kind:"reference"});
      shot.refs.push(id);await persist();
    }
    library.value=false;
  });
  const failure = jobs.errors.get("importMedia");
  if (failure) ElMessage.error("「" + shot.name + "」导入素材失败：" + failure);
}
function uploadFiles(event:Event){const input=event.target as HTMLInputElement,list=Array.from(input.files??[]);input.value="";if(list.length)void importBlobs(async()=>list.map(blob=>({name:blob.name,blob})));}
function importLibrary(entry:{name:string;path:string}){return importBlobs(async()=>{const {data}=await axios.get<Blob>("/api/assets/read",{params:{path:entry.path},responseType:"blob"});return [{name:entry.name,blob:data}];});}
</script>
<style lang="scss">
html[data-lum-theme] .boardAssetShade.el-overlay {
  background:rgb(10 26 29 / 32%);
  > .el-overlay-dialog {backdrop-filter:none;}
}
html[data-lum-theme] .el-dialog.boardAssetCenter {
  width:min(calc(100vw - 104px),1560px);
  height:calc(100dvh - 64px);
  margin:32px auto;
  padding:0;
  display:flex;
  flex-direction:column;
  color:var(--studio-ink);
  background:var(--studio-paper);
  border:1px solid var(--studio-edge);
  border-radius:16px;
  backdrop-filter:var(--studio-blur);
  box-shadow:var(--studio-shadow);
  .el-dialog__header {padding:18px 48px 0 20px;}
  .el-dialog__title {color:inherit;font-size:18px;font-weight:650;}
  .el-dialog__body {display:flex;flex-direction:column;min-height:0;flex:1;color:inherit;}
  .assetInspector {background:var(--studio-soft);border-bottom-right-radius:16px;}
  .assetTabs {
    display:flex;
    align-items:center;
    flex-wrap:wrap;
    gap:8px 16px;
    padding:10px 20px 0;
    border-bottom:1px solid var(--studio-line);
    button {display:inline-flex;align-items:center;gap:7px;cursor:pointer;font:inherit;}
    .categoryButton {
      align-self:stretch;
      min-height:42px;
      padding:0 3px;
      border:0;
      border-bottom:2px solid transparent;
      background:transparent;
      color:var(--studio-muted);
      small {font-size:12px;font-variant-numeric:tabular-nums;}
      &:hover {color:var(--studio-ink);}
      &[aria-pressed="true"] {border-color:var(--studio-accent);color:var(--studio-accent);font-weight:650;}
    }
    .catalogActions {display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin-left:auto;padding-bottom:8px;min-width:0;}
    .assetTransfer {
      display:flex;align-items:center;gap:8px;flex-wrap:wrap;
      small {color:var(--studio-muted);font-size:12px;}
      button:disabled {cursor:wait;opacity:.65;}
    }
    .assetAgentButton,.assetTransfer button {
      white-space:nowrap;background:var(--studio-soft);border:1px solid var(--studio-line);border-radius:7px;padding:6px 10px;color:inherit;font-size:13px;
      &:hover:enabled {border-color:var(--studio-muted);}
    }
  }
  .assetTabs .createAsset,.emptyCatalog .createAsset {
    display:inline-flex;align-items:center;gap:6px;padding:7px 12px;border:0;border-radius:7px;
    background:var(--studio-accent);color:var(--studio-solid);font-size:13px;font-weight:600;cursor:pointer;
    &:hover {background:color-mix(in srgb,var(--studio-accent) 90%,var(--studio-paper));}
  }
  .assetBody {
    min-height:0;
    flex:1;
    display:grid;
    grid-template-columns:minmax(0,1fr);
    grid-template-rows:minmax(0,1fr);
    &.editing {grid-template-columns:minmax(0,1fr) clamp(340px,30vw,470px);}
  }
  .catalogScroll {
    min-width:0;
    overflow:auto;
    padding:clamp(12px,1.4vw,22px);
    scrollbar-width:thin;
    background:var(--studio-soft);
    border-radius:0 0 16px 16px;
    container:assetCatalog / inline-size;
  }
  .emptyCatalog {
    display:grid;align-content:center;justify-items:center;gap:10px;
    min-height:100%;text-align:center;
    svg,p {color:var(--studio-muted);}
    strong {font-size:16px;}
    p {margin:0 0 8px;font-size:13px;line-height:1.6;}
    button svg {color:inherit;}
  }
  .catalogGrid {display:grid;align-content:start;grid-template-columns:repeat(auto-fill,minmax(min(100%,334px),1fr));gap:12px;}
  .family {
    display:grid;gap:6px;padding:6px;min-width:0;
    background:var(--studio-paper);border:1px solid var(--studio-line);border-radius:12px;
    &:has(.assetTile.selected) {border-color:color-mix(in srgb,var(--studio-accent) 52%,var(--studio-line));}
  }
  .character {grid-template-columns:minmax(0,1.04fr) minmax(0,1fr);aspect-ratio:1.09;}
  .children {display:flex;gap:5px;overflow:auto;scrollbar-width:thin;overscroll-behavior-inline:contain;}
  .character .children {
    display:grid;grid-template-rows:minmax(0,1fr) minmax(0,1fr);overflow:hidden;min-height:0;
    .lookList {
      display:grid;grid-auto-rows:100%;gap:5px;overflow:auto;scrollbar-width:thin;
      scroll-snap-type:y proximity;
      .assetTile {scroll-snap-align:start;}
    }
  }
  .scene {
    grid-template-columns:minmax(0,1fr);
    > .assetTile {aspect-ratio:2.28;}
    .children > * {flex:0 0 37%;aspect-ratio:1.68;}
  }
  .prop > .assetTile {aspect-ratio:1.75;}
  .addTile {
    min-width:0;display:flex;align-items:center;justify-content:center;flex-direction:column;gap:5px;
    color:var(--studio-muted);font-size:12px;border:1px dashed var(--studio-line);border-radius:7px;background:var(--studio-paper);cursor:pointer;
    b {color:var(--studio-accent);font-size:23px;font-weight:400;line-height:1;}
    &:hover {color:var(--studio-accent);border-color:var(--studio-accent);background:var(--studio-tint);}
  }
  .drawerHandles {
    position:absolute;left:100%;top:50%;transform:translateY(-50%);display:grid;gap:4px;
    button {writing-mode:vertical-rl;letter-spacing:3px;padding:15px 8px;color:var(--studio-ink);background:var(--studio-solid);border:1px solid var(--studio-line);border-radius:0 9px 9px 0;cursor:pointer;}
    button:first-child {background:var(--studio-accent);color:var(--studio-solid);}
  }
  :is(.assetTabs,.catalogScroll,.drawerHandles) button:focus-visible {outline:2px solid var(--studio-accent);outline-offset:2px;}
  @container assetCatalog (min-width:510px) and (max-width:680px) {
    .catalogGrid {grid-template-columns:repeat(2,minmax(0,1fr));}
  }
  @media (max-width:860px) {
    width:calc(100vw - 20px);
    height:calc(100dvh - 28px);
    margin:14px auto;
    .drawerHandles {
      left:auto;right:44px;top:13px;transform:none;
      button:first-child {display:none;}
      button {writing-mode:horizontal-tb;letter-spacing:normal;padding:5px 10px;border-radius:6px;font-size:12px;}
    }
    .catalogScroll {padding:10px;}
  }
  @media (max-width:720px) {
    .assetBody.editing {grid-template-columns:minmax(0,1fr);grid-template-rows:minmax(80px,.7fr) minmax(130px,1.5fr);overflow-y:auto;}
    .assetInspector {border-left:0;border-top:1px solid var(--studio-line);}
    .assetTabs {
      padding-inline:12px;gap:6px 12px;
      .catalogActions {order:-1;width:100%;padding:0;}
      .catalogActions:empty {display:none;}
    }
  }
  @media (max-width:400px) {
    .assetTabs .assetTransfer small {flex-basis:100%;}
  }
}
.refPicker {
  display:grid;grid-template-columns:minmax(0,1fr);gap:12px;
  &.scriptPicker {
    p {margin:0;overflow-wrap:anywhere;}
    strong {white-space:nowrap;color:var(--studio-accent);font-size:12px;}
  }
  input,select,button {min-width:0;color:var(--studio-ink);background:var(--studio-soft);border:1px solid var(--studio-line);border-radius:7px;padding:8px;font:inherit;}
  button,summary {cursor:pointer;}
  input,select {background:var(--studio-paper);}
  :is(input,select,button,summary):focus-visible {outline:2px solid var(--studio-accent);outline-offset:2px;}
  button:hover:enabled {border-color:var(--studio-accent);}
  .pickerList {
    max-height:48vh;overflow:auto;display:grid;grid-template-columns:minmax(0,1fr);gap:5px;scrollbar-width:thin;
    button {display:flex;align-items:center;gap:8px;text-align:left;}
    button[aria-pressed=true] {border-color:var(--studio-accent);background:var(--studio-tint);}
    span {overflow-wrap:anywhere;}
    strong {margin-left:auto;}
  }
  p {text-align:center;color:var(--studio-muted);}
  p[role=alert] {color:var(--el-color-danger);}
  .row {display:flex;align-items:center;gap:8px;flex-wrap:wrap;}
  select {max-width:180px;overflow:hidden;text-overflow:ellipsis;}
}
.previewTools button {background:transparent;border:0;color:#fff;cursor:pointer;padding:4px;}
</style>
