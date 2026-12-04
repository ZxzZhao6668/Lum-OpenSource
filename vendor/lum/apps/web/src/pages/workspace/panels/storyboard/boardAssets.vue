<template>
  <el-dialog v-if="!pickerOnly" v-model="visible" title="资产中心" class="boardAssetCenter" modalClass="boardAssetShade" appendToBody :closeOnClickModal="true" :showClose="true">
    <nav class="assetTabs" aria-label="资产分类"><button v-for="tab in assetTabs" :key="tab.kind" :aria-pressed="category===tab.kind" @click="selectTab(tab.kind)">
      <component :is="icons[tab.kind]" :size="15" />{{ tab.label }}</button>
      <button v-if="!active" class="assetAgentButton" @click="openAgent"><icon-sparkles :size="15" /> AI 编剧</button>
    </nav>
    <div class="assetBody" :class="{editing:!!active}">
      <div class="catalogScroll"><div class="catalogGrid">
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
        <button class="addTile addFamily" @click="addRoot"><b>＋</b>新增{{ entryLabels[category] }}</button>
      </div></div>
      <boardAssetEditor v-if="active" :key="active.id" ref="inspector" :entry="active" :parent="parent" :recordId="initialRecord" :directory="directory" :project="project" :shot="shot" :persist="persist"
        @close="editingId=''" @preview="preview" @reference="chooseReference" @chooseCamera="chooseCamera">
        <template #agent>
          <button type="button" @click="openAgent"><icon-sparkles :size="14" /> AI 编剧</button>
        </template>
      </boardAssetEditor>
    </div>
    <div ref="agentMount" class="agentMount"></div>
    <div class="drawerHandles"><button aria-pressed="true" @click="visible=false">资产中心</button><button @click="emit('tasks')">任务中心</button></div>
  </el-dialog>
  <el-dialog v-model="pickerOpen" title="引用本作品资产" width="min(610px, 94vw)" appendToBody @closed="closedPicker">
    <section class="refPicker">
      <input v-model="search" type="search" aria-label="搜索角色、机位或道具" placeholder="搜索角色、机位或道具" />
      <div class="pickerList"><button v-for="{asset,selected} in choices" :key="asset.id" @click="useRef(asset)" :aria-pressed="!!selected">
        <mentionThumbnail v-if="asset.mimeType.startsWith('image/')" :directory="directory" :thumbnail="{url:asset.path,mimeType:asset.mimeType}"/>
        <span>{{ asset.name }}</span><strong>{{ selected?'✓':'＋' }}</strong></button></div>
      <p v-if="!choices.length && familyFilter">这个资产还没有可引用的成图。</p>
      <div class="row"><button @click="pickerOpen=false;pickerOnly=false">打开资产中心</button>
        <button :disabled="busy" @click="upload?.click()">从本地添加</button><button :disabled="busy" @click="library=true">从素材库添加</button></div>
      <input ref="upload" type="file" multiple hidden accept="image/*,video/*,audio/*" @change="uploadFiles" />
      <details><summary>首尾帧素材</summary><div class="row"><label v-for="role in frameRoles" :key="role.key">{{ role.label }}
        <select :value="shot.frames[role.key]" @change="assignFrame(role.key,($event.target as HTMLSelectElement).value)"><option value="">未指定</option>
          <option v-for="a in mediaChoices.filter(a=>a.mimeType.startsWith('image/'))" :key="a.id" :value="a.id">{{ a.name }}</option></select></label></div></details>
      <p v-if="error" role="alert">{{ error }}</p>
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
import { computed, nextTick, onScopeDispose, ref, watch } from "vue";
import axios from "axios";
import { ElMessage, ElMessageBox } from "element-plus";
import { IconUserSquare, IconBuildingCastle, IconBox, IconSparkles } from "@tabler/icons-vue";
import { getMediaMimeType } from "@lum/node-shared/mediaTypes";
import useWorkspaceFiles from "@/lib/workspaceFiles";
import saveFile from "@/lib/saveFile";
import mentionThumbnail from "@/components/agent/mentionThumbnail.vue";
import assetLibrary from "../canvas/components/assetLibrary.vue";
import boardAssetTile from "./boardAssetTile.vue";
import boardAssetEditor from "./boardAssetEditor.vue";
import { adoptedRecord, assetTabs, availableAssets, shotAssetOptions, bindShotAssets, characterReferenceAsset, createAssetFamily, entryLabels, importLegacyEntries, newAssetEntry, type AssetEntry, type AssetMedia, type AssetTab } from "./boardAssetCatalog";
import { storeAssetBlob } from "./boardAssetImages";
import { useAssetJobs } from "./boardAssetJobs";
import { insertManualPromptReference } from "./boardAutoReferences";
import type { BoardAsset, BoardProject, BoardShot } from "./boardProject";
import { useBoardAgent } from "./boardAgentContext";

const props=defineProps<{directory:string;project:BoardProject;shot:BoardShot;persist:()=>Promise<void>;startPicker?:boolean;initialId?:string;initialRecord?:string}>();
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
const files=useWorkspaceFiles(props.directory), busy=ref(false),error=ref(""),library=ref(false);
const pickerOnly=ref(!!props.startPicker),pickerOpen=ref(pickerOnly.value),search=ref("");
watch([agentScope,agentMount],([target,mount])=>{
  if(visible.value && !pickerOnly.value && mount) agent.follow(target,mount);
},{immediate:true,flush:"post"});
function openAgent(){agent.open(agentScope.value,agentMount.value);}
const upload=ref<HTMLInputElement>(), familyFilter=ref("");
const mediaChoices=computed(()=>availableAssets(props.project,props.shot));
const boundReferences=computed(()=>mediaChoices.value.filter(asset=>props.shot.refs.includes(asset.id)));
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
function chooseReference(entry:AssetEntry){
  if(entry.kind==="character" || entry.kind==="look"){
    const reference=characterReferenceAsset(props.project,entry);
    if(reference)void useRef(reference);
    else ElMessage.info("请先生成或导入"+entryLabels[entry.kind]+"图片");
    return;
  }
  if(entry.kind==="scene"){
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
  if(asset)void useRef(asset);
}
function closedPicker(){familyFilter.value="";if(pickerOnly.value) visible.value=false;}
async function useRef(asset:BoardAsset){
  const shot=props.shot;
  const reference=selectedReference(asset) ?? asset;
  try {
    bindShotAssets(props.project,shot,[reference.id]);
    shot.prompt = insertManualPromptReference(props.project, shot, reference);
  } catch (cause) { ElMessage.warning(String(cause)); return; }
  try{await props.persist();ElMessage.success("已引用 "+reference.name);visible.value=false;}catch(cause){ElMessage.error(String(cause));}
}
async function assignFrame(role:"first"|"last", id:string){
  const shot=props.shot;shot.frames[role]=id;
  if(shot.video){
    if(role==="first"){shot.video.cardFirst="";delete shot.video.cardFirstPath;}
    else{shot.video.cardLast="";delete shot.video.cardLastPath;}
    if(id)shot.video.workflow=role==="last"||shot.frames.last||shot.video.cardLast?"both":"first";
  }
  if(id)shot.refs=shot.refs.filter(x=>x!==id);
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
  busy.value=true;error.value="";
  const shot=props.shot,project=props.project;
  try {
    const list=await load();
    if(shot.refs.length+list.length>64)throw Error("每镜最多可引用 64 个素材");
    for(const {name,blob} of list){
      const mime=getMediaMimeType({name,type:blob.type});
      if(!blob.size || !/^(image|video|audio)\//.test(mime))throw Error("请选择有效的图片、视频或音频");
      const media=await storeAssetBlob(files,new Blob([blob],{type:mime}),/\.([a-z0-9]{1,10})$/i.exec(name)?.[1]??"bin");
      const id=crypto.randomUUID();project.assets.push({...media,id,name:name.replace(/\.[^.]+$/,"")||name,kind:"reference"});
      shot.refs.push(id);await props.persist();
    }
    library.value=false;
  }catch(cause){error.value=String(cause);}finally{busy.value=false;}
}
function uploadFiles(event:Event){const input=event.target as HTMLInputElement,list=Array.from(input.files??[]);input.value="";if(list.length)void importBlobs(async()=>list.map(blob=>({name:blob.name,blob})));}
function importLibrary(entry:{name:string;path:string}){return importBlobs(async()=>{const {data}=await axios.get<Blob>("/api/assets/read",{params:{path:entry.path},responseType:"blob"});return [{name:entry.name,blob:data}];});}
</script>
<style lang="scss">
.boardAssetShade {backdrop-filter:blur(6px);background:rgb(12 15 16 / 42%);}
.el-dialog.boardAssetCenter {width:min(80vw,1440px);height:calc(100dvh - 82px);margin:60px 0 22px 12px;padding:0;display:flex;flex-direction:column;
  color:var(--lum-text);background:var(--lum-glass-sheen),var(--lum-glass);backdrop-filter:var(--lum-glass-filter);border:1px solid var(--lum-glass-line);border-radius:var(--lum-radius);box-shadow:var(--lum-glass-shadow);
  .el-dialog__header {padding:13px 44px;text-align:center;} .el-dialog__title {color:inherit;font-size:15px;font-weight:700;}
  .el-dialog__body {display:flex;flex-direction:column;min-height:0;flex:1;color:inherit;}
  .assetTabs {display:flex;flex-wrap:wrap;padding:0 22px;border-bottom:1px solid var(--lum-glass-line);}
  .assetTabs button {display:inline-flex;gap:5px;align-items:center;justify-content:center;min-width:82px;padding:7px 12px;border:1px solid var(--lum-glass-line);border-bottom:0;background:var(--lum-glass-input);border-radius:7px 7px 0 0;color:var(--lum-muted);cursor:pointer;}
  .assetTabs button[aria-pressed="true"] {background:#b7e96e;color:#202518;font-weight:700;}
  .assetTabs .assetAgentButton {margin-left:auto;white-space:nowrap;}
  .assetBody {min-height:0;flex:1;display:grid;grid-template-columns:minmax(0,1fr);} .assetBody.editing {grid-template-columns:minmax(0,2.1fr) minmax(275px,1fr);}
  .catalogScroll {min-width:0;overflow:auto;padding:22px;scrollbar-width:thin;container:assetCatalog / inline-size;} .catalogGrid {display:grid;align-content:start;grid-template-columns:repeat(3,minmax(0,1fr));gap:12px;}
  .editing .catalogGrid {grid-template-columns:repeat(2,minmax(0,1fr));}
  .family {display:grid;gap:4px;padding:4px;background:var(--lum-glass-panel);border:1px solid var(--lum-glass-line);border-radius:9px;min-width:0;}
  .character {grid-template-columns:minmax(0,1.04fr) minmax(0,1fr);aspect-ratio:1.09;}
  .children {display:flex;gap:4px;overflow:auto;scrollbar-width:thin;}
  .character .children {
    display:grid;grid-template-rows:minmax(0,1fr) minmax(0,1fr);overflow:hidden;min-height:0;
    .lookList {
      display:grid;grid-auto-rows:100%;gap:4px;overflow:auto;scrollbar-width:thin;
      scroll-snap-type:y proximity;
      .assetTile {scroll-snap-align:start;}
    }
  }
  .scene {grid-template-rows:auto auto;} .scene>.assetTile {aspect-ratio:2.28;} .scene .children>* {flex:0 0 37%;aspect-ratio:1.68;}
  .prop>.assetTile {aspect-ratio:1.75;}
  .addTile {min-width:0;display:flex;align-items:center;justify-content:center;flex-direction:column;gap:6px;color:var(--lum-muted);font-size:12px;border:1px solid var(--lum-glass-line);border-radius:7px;background:var(--lum-glass-input);cursor:pointer;}
  .addTile b {font-size:25px;font-weight:400;line-height:30px;width:32px;border:1px solid currentColor;border-radius:4px;} .addFamily {min-height:160px;}
  .drawerHandles {position:absolute;left:100%;top:48%;display:grid;gap:4px;} .drawerHandles button {writing-mode:vertical-rl;letter-spacing:3px;padding:15px 8px;color:var(--lum-text);background:var(--lum-glass-panel);border:1px solid var(--lum-glass-line);border-radius:0 9px 9px 0;cursor:pointer;} .drawerHandles button:first-child {background:#a5d76a;color:#1d281b;}

  @container assetCatalog (max-width:470px) {
    .catalogGrid:has(.character) {grid-template-columns:1fr;}
  }
}
.refPicker {display:grid;gap:12px;
  input,select,button {color:var(--lum-text);background:var(--lum-glass-input);border:1px solid var(--lum-glass-line);border-radius:6px;padding:7px;font:inherit;} button,summary {cursor:pointer;}
  .pickerList {max-height:48vh;overflow:auto;display:grid;gap:5px;} .pickerList button,.row {display:flex;align-items:center;gap:8px;} .pickerList strong {margin-left:auto;} .row {flex-wrap:wrap;} select {max-width:180px;}
}
.previewTools button {background:transparent;border:0;color:#fff;cursor:pointer;padding:4px;}
@media(max-width:1100px){.el-dialog.boardAssetCenter {width:calc(100vw - 66px);.catalogScroll{padding:12px;}}}
@media(max-width:740px){.el-dialog.boardAssetCenter {width:calc(100vw - 18px);height:calc(100dvh - 36px);margin:18px 8px;.assetBody.editing{grid-template-columns:1fr;grid-template-rows:minmax(90px,.7fr) minmax(230px,1.5fr);}.catalogGrid{grid-template-columns:repeat(2,minmax(0,1fr));}.assetInspector{border-left:0;border-top:1px solid var(--lum-glass-line);}.drawerHandles{display:none;}.catalogScroll{padding:8px;}.assetTabs {padding:0 8px;}}}
</style>
