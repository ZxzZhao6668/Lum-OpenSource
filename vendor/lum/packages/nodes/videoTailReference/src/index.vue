<template>
  <nodeSkeleton v-bind="nodeProps" :style="{ width:'360px' }">
    <section class="tailReference nodrag nowheel" @pointerdown.stop @keydown.stop>
      <div v-if="imageUrl || videoUrl" class="preview">
        <img v-if="imageUrl" :src="imageUrl" alt="原片最后一帧" />
        <video v-if="videoUrl" :src="videoUrl" controls playsinline preload="metadata" />
      </div>
      <span v-else>{{ source ? '已连接 ' + source.url.split('/').at(-1) : '请连接一个上游视频' }}</span>
      <el-select v-model="data.referenceModel" :emptyValues="[null,undefined]" aria-label="参考模型" size="small" :disabled="busy" filterable>
        <el-option label="自动跟随下游模型" value="" />
        <el-option v-for="m in models" :key="modelKey(m)" :value="modelKey(m)"
          :label="m.label + ' · ' + (limit(m) ? '视频 ×' + limit(m) : acceptsImage(m) ? '仅图片参考' : '无图像参考')" />
      </el-select>
      <div class="line">
        <label>末尾秒数</label>
        <el-input-number v-model="data.tailSeconds" aria-label="末尾秒数" :disabled="busy" size="small" :min="0.5" :max="10" :step="0.5" :precision="3" :valueOnClear="3" />
        <el-button size="small" text :disabled="busy" @click="clear">清除</el-button>
      </div>
      <p>{{ gate.allowed ? gate.model.label + ' · 视频参考上限 ' + gate.model.videoReference.limit + ' 段 · 短片取实际长度' : gate.reason + frameAdvice }}</p>
      <div class="line">
        <el-button type="primary" size="small" :disabled="!source" :loading="busy" @click="run('auto')">按模型提取</el-button>
        <el-button size="small" :disabled="!source || busy" @click="run('frame')">提取尾帧</el-button>
        <el-button size="small" :disabled="!source || busy || !gate.allowed" @click="run('clip')">截取片段</el-button>
      </div>
      <p v-if="error" role="alert" class="error">{{ error }}</p>
      <p v-else role="status">{{ data.lastStatus }}</p>
    </section>
  </nodeSkeleton>
</template>

<script setup lang="ts">
import { computed, onMounted, onScopeDispose, ref, shallowRef, watch } from "vue";
import { useVueFlow } from "@vue-flow/core";
import { ElSelect, ElOption, ElButton, ElInputNumber } from "element-plus";
import { IconVideo } from "@tabler/icons-vue";
import { nodeSkeleton, nodeTools, useNode, useNodeInputs, z, type NodeHandle, type NodeMediaModel } from "@lum/nodes-scaffold/runtime";
import { useNodePersistence } from "@lum/nodes-scaffold/nodeDocument";
import { modelKey } from "@lum/node-shared/useMediaModels";
import { probeMedia, processVideo, normalizeVideoPath } from "@lum/node-video/videoProcessing";
import { extractVideoTailFrame, readVideoClip } from "@lum/node-video/videoContinuationPlan";

defineOptions({
  inheritAttrs: false, icon: IconVideo,
  handles: [
    { id: "in", type: "target", dataType: "VIDEO", label: "上游视频" },
    { id: "image", type: "source", dataType: "IMAGE", label: "尾帧图片" },
    { id: "video", type: "source", dataType: "VIDEO", label: "末尾片段" },
  ] satisfies NodeHandle[],
});

const { node, nodeProps, id, files, ai, ffmpeg, outputs, nodeEvent } = useNode({ label:"视频尾部参考" });
const data = computed(() => node.data as { referenceModel: string; tailSeconds: number; lastMode?: "frame" | "clip"; lastStatus?: string;
  lastProducedAt?: number; tailSource?: string; clipSeconds?: number; sourceInfo?: {duration:number;width:number;height:number} });
const flow = useVueFlow(), inputs = useNodeInputs(flow), persistence = useNodePersistence();
const models = shallowRef<NodeMediaModel[]>([]);
const error = ref(""), modelsError = ref(""), busy = ref(false);
let revision = 0;
let current: AbortController | undefined;
const seconds = (n: unknown) => typeof n === "number" && Number.isFinite(n) ? Math.min(10,Math.max(0.5,Math.round(n*1000)/1000)) : 3;
data.value.referenceModel ??= "";
data.value.tailSeconds = seconds(data.value.tailSeconds);
const connected = computed(() => inputs.getTargetValues(id, "in").flatMap(item => item.dataType==="VIDEO" && item.value ? [item.value] : []));
const source = computed(() => connected.value.length === 1 ? connected.value[0] : undefined);
const image = computed(() => outputs.value.image?.dataType === "IMAGE" ? outputs.value.image.value : undefined);
const video = computed(() => outputs.value.video?.dataType === "VIDEO" ? outputs.value.video.value : undefined);
const imageUrl = files.useFileUrl(image, e => { error.value=String(e); });
const videoUrl = files.useFileUrl(video, e => { error.value=String(e); });

async function load(signal?: AbortSignal) {
  const version = ++revision;
  try {
    const all = await ai.getMediaModels(signal);
    if (version !== revision) return;
    models.value = all.filter(item => item.type==="video");
    modelsError.value = "";
  } catch(e) {
    if (version === revision && !signal?.aborted) modelsError.value = e instanceof Error ? e.message : String(e);
  }
}
const findModel = (key: string) => models.value.find(item => modelKey(item)===key || (item.providerId==="multiTenant"
  && "routeId" in item && typeof item.routeId==="string" && JSON.stringify([item.providerId,item.routeId])===key));
function limit(model: NodeMediaModel) {
  const values = (model.mode ?? []).flatMap(mode => (Array.isArray(mode) ? mode : [mode])
    .flatMap(rule => /^videoReference:[1-9]\d*$/.test(rule) ? [Number(rule.split(":")[1])] : []));
  return Math.max(0,...values);
}
function acceptsImage(model: NodeMediaModel) {
  return model.mode?.some(mode => Array.isArray(mode)
    ? mode.some(rule => /^imageReference:[1-9]/.test(rule))
    : ["singleImage","startEndRequired","startFrameOptional","endFrameOptional"].includes(mode));
}
function describe(model: NodeMediaModel) {
  const count = limit(model);
  return { key:modelKey(model), label:model.label, providerId:model.providerId, modelId:model.modelId, videoReference:{ supported:count>0, limit:count } };
}
const downstream = computed(() => flow.getEdges.value.filter(e => e.source===id && e.sourceHandle==="video")
  .map(e => flow.findNode(e.target)).filter(n => n?.type==="remote-videoGenerationNode")
  .map(n => findModel(n!.data.model)));
function control(key: string) {
  const chosen = findModel(key);
  const fail = (code:string,reason:string) => ({allowed:false as const, code, reason});
  if (modelsError.value || !models.value.length) return fail("models-empty", "暂时无法读取视频模型");
  if (key && !chosen) return fail("invalid-selection","所选模型已不可用");
  if (chosen && !limit(chosen)) return fail("selected-unsupported","所选模型不接收视频");
  const targets = downstream.value;
  if (targets.some(m=>!m)) return fail("no-model","下游模型尚未就绪");
  const incompatible = targets.find(m=>m && !limit(m));
  if (incompatible) return fail("downstream-unsupported","下游「"+incompatible.label+"」不接收视频，片段已停用");
  const choices = [...targets,chosen].filter((item): item is NodeMediaModel => !!item);
  if (!choices.length) return fail("no-model","未连接下游视频模型，可手选参考模型");
  const matching = choices.reduce((a,b)=>limit(a)<=limit(b)?a:b);
  return {allowed:true as const, source:chosen?"selected":"downstream", model:describe(matching)};
}
const gate = computed(()=>control(data.value.referenceModel));
const frameAdvice = computed(()=>{
  const targets = [...downstream.value, findModel(data.value.referenceModel)].filter((model):model is NodeMediaModel => !!model);
  if (targets.some(model=>!acceptsImage(model))) return "。可单独保存尾帧，无法接收图片的模型需另选。";
  return "。可从尾帧图片端口连接支持图片的模型。";
});
function clear() {
  if (busy.value) throw Error("请等待当前提取完成");
  outputs.value.image = undefined;
  outputs.value.video = undefined;
  delete data.value.tailSource;
  delete data.value.sourceInfo;
  delete data.value.clipSeconds;
  error.value = "";
  data.value.lastStatus = "已清除输出，工作区文件保留";
  return { cleared:true };
}

watch([()=>source.value?.url,()=>data.value.tailSeconds,gate], ([url,duration,state], last) => {
  const old = data.value.tailSource;
  if ((url && old && old!==url) || (last?.[0] && last[0]!==url)) {
    current?.abort();
    outputs.value.image=undefined;
    outputs.value.video=undefined;
    delete data.value.sourceInfo;
    data.value.lastStatus="原片已变化，请重新提取";
  }
  if (url) data.value.tailSource=url;
  if (video.value && ((data.value.clipSeconds !== undefined && data.value.clipSeconds!==duration)
    || (!state.allowed && state.code!=="models-empty" && state.code!=="no-model"))) {
    outputs.value.video=undefined;
    data.value.lastStatus="已停用旧片段，尾帧保留";
  }
}, {immediate:true,flush:"sync"});

async function extract(mode:"auto"|"frame"|"clip", signal?: AbortSignal) {
  if (busy.value) throw Error("正在提取尾部参考");
  if (!source.value) throw Error("请连接一个有效的原片视频");
  const context = persistence?.();
  const rawSource = source.value.url;
  const sourcePath = normalizeVideoPath(rawSource);
  const length = seconds(data.value.tailSeconds);
  const task = current = new AbortController();
  const abort = () => task.abort();
  signal?.throwIfAborted();
  signal?.addEventListener("abort",abort,{once:true});
  busy.value=true;
  error.value="";
  const check = () => {
    const active=persistence?.();
    task.signal.throwIfAborted();
    if (source.value?.url!==rawSource || context?.directory!==active?.directory || context?.canvasPath!==active?.canvasPath ||
      flow.findNode(id)!==node || data.value.tailSeconds!==length) throw Error("画布、原片或时长发生变化，请重新提取");
  };
  try {
    if (mode!=="frame") await load(task.signal);
    check();
    if (mode==="clip" && !gate.value.allowed) return { gated:false,code:gate.value.code,reason:gate.value.reason };
    const factory = await ffmpeg(task.signal);
    const workspace = files.getWorkspaceFiles();
    const folder = "assets/"+id;
    check();
    for (const part of ["assets",folder]) {
      await workspace.mkdir(part).catch((cause:{response?:{data?:{data?:{code?:string}}}})=>{
        if (cause.response?.data?.data?.code!=="EEXIST") throw cause;
      });
      check();
    }
    const path = folder+"/"+crypto.randomUUID();
    if (mode!=="clip") {
      const frame = await extractVideoTailFrame(factory,sourcePath,path+".png",{signal:task.signal});
      check();
      const meta = {duration:frame.clip.duration, width:frame.clip.width,height:frame.clip.height};
      Object.assign(data.value,{lastProducedAt:Date.now(),lastStatus:"已提取最后一帧",lastMode:"frame",sourceInfo:meta});
      outputs.value.image={dataType:"IMAGE",value:{url:frame.path,mimeType:"image/png"}};
      if (mode==="frame" || !gate.value.allowed) {
        if (mode==="auto") outputs.value.video=undefined;
        return {path:frame.path, mimeType:"image/png",...meta,sourceDuration:meta.duration,time:frame.time};
      }
    }
    const probe = await probeMedia(factory, sourcePath, task.signal);
    const clip = readVideoClip(probe);
    const end=Math.min(clip.duration,Number(probe.format.duration ?? clip.duration));
    const start=Math.max(0,end-length);
    const videoPath=path+".mp4";
    check();
    const result=await processVideo(factory,sourcePath,{action:"trim",start,end,videoPath},task.signal);
    check();
    if (!gate.value.allowed) throw Error("当前模型不接收视频片段，未传递结果");
    Object.assign(data.value,{lastMode:"clip",lastStatus:"已截取末尾 "+result.duration.toFixed(2)+" 秒",lastProducedAt:Date.now(),
      clipSeconds:length, sourceInfo:{duration:clip.duration,width:clip.width,height:clip.height}});
    outputs.value.video={dataType:"VIDEO",value:{url:videoPath,mimeType:"video/mp4"}};
    return {gated:true,model:gate.value.model,sourceDuration:clip.duration,path:videoPath,mimeType:"video/mp4",...result,start,end};
  } catch(e) {
    error.value=e instanceof Error ? e.message : String(e);
    throw e;
  } finally {
    signal?.removeEventListener("abort",abort);
    busy.value=false;
    current=undefined;
  }
}
function run(mode:"auto"|"frame"|"clip") {
  void extract(mode).catch(e=>{error.value=e instanceof Error?e.message:String(e);});
}
function state() {
  const selected = findModel(data.value.referenceModel);
  const groups = new Map<string, {providerId:string;label:string;models:ReturnType<typeof describe>[]}>();
  for(const item of models.value) {
    const group = groups.get(item.providerId) ?? {providerId:item.providerId,label:item.providerLabel||item.providerId,models:[] as ReturnType<typeof describe>[]};
    group.models.push(describe(item));
    groups.set(item.providerId,group);
  }
  return {nodeId:id,connected:!!source.value,upstreamCount:connected.value.length,
    source:source.value ? {path:source.value.url,mimeType:source.value.mimeType,...data.value.sourceInfo}:null,
    tailSeconds:data.value.tailSeconds,referenceModel:selected?describe(selected):null,autoFollowDownstream:!data.value.referenceModel,
    downstreamModels:downstream.value.flatMap(m=>m?[describe(m)]:[]),gate:gate.value,models:[...groups.values()],
    modelsError:modelsError.value,stale:!!video.value && !gate.value.allowed,outputs:{image:image.value??null,video:video.value??null},busy:busy.value,status:data.value.lastStatus,error:error.value};
}
const keys = {providerId:z.string().min(1).optional(),modelId:z.string().min(1).optional(),modelKey:z.string().min(1).optional()};
async function configure(args:{providerId?:string;modelId?:string;modelKey?:string;autoFollowDownstream?:boolean;tailSeconds?:number}, signal?:AbortSignal) {
  if (busy.value) throw Error("正在提取尾部素材");
  if (!!args.providerId!==!!args.modelId || (args.modelId && args.modelKey)) throw Error("请同时提供 providerId 和 modelId，或单独提供 modelKey");
  const key = args.modelKey || (args.providerId && args.modelId ? JSON.stringify([args.providerId,args.modelId]) : "");
  if (key) {
    await load(signal);
    signal?.throwIfAborted();
    if (!findModel(key) || busy.value) throw Error("参考模型不可用或节点正在处理");
    data.value.referenceModel=key;
  } else if (args.autoFollowDownstream) data.value.referenceModel="";
  if (args.tailSeconds!==undefined) data.value.tailSeconds=seconds(args.tailSeconds);
  return state();
}
nodeTools.register({name:"getConfig",description:"读取原片、模型、视频参考上限和输出",parameters:z.strictObject({}),async execute(_,{signal}){
  await load(signal);
  signal?.throwIfAborted();
  return state();
}});
nodeTools.register({name:"setConfig",description:"选择参考模型或自动跟随，调整末尾秒数",parameters:z.strictObject({...keys,autoFollowDownstream:z.boolean().optional(),tailSeconds:z.number().positive().optional()}),execute(args,{signal}){return configure(args,signal);}});
nodeTools.register({name:"extractTailFrame",description:"提取原片最后一帧",parameters:z.strictObject({}),execute(_,{signal}){return extract("frame",signal);}});
nodeTools.register({name:"extractTailVideo",description:"仅下游支持时截取末尾视频。指定模型和时长会同步更新节点选项。",parameters:z.strictObject({...keys,seconds:z.number().positive().optional()}),async execute(args,{signal}){
  await configure({...args,tailSeconds:args.seconds},signal);
  return extract("clip",signal);
}});
nodeTools.register({name:"clearOutputs",description:"清除尾帧和片段输出，保留文件",parameters:z.strictObject({}),execute:clear});
nodeEvent.on("save", action=>{if(action==="reload" && busy.value)throw Error("请等待尾部提取完成");});
nodeEvent.on("delete",async()=>{if(busy.value)throw Error("请等待尾部提取完成");await files.removeNodeFiles();});
function refresh() { void load(); }
onMounted(()=>{
  window.addEventListener("lum:provider-config-changed",refresh);
  window.addEventListener("lum:plugin-installed",refresh);
  refresh();
});
onScopeDispose(()=>{
  revision++;
  current?.abort();
  window.removeEventListener("lum:provider-config-changed",refresh);
  window.removeEventListener("lum:plugin-installed",refresh);
});
</script>

<style scoped lang="scss">
.tailReference {
  display:grid;gap:9px;padding:12px;font-size:12px;
  .line,.preview {display:flex;align-items:center;gap:6px;justify-content:space-between;}
  .line .el-button {margin:0;}
  .preview video,.preview img {min-width:0;max-width:100%;max-height:180px;object-fit:contain;flex:1;}
  p,span {margin:0;overflow-wrap:anywhere;color:var(--el-text-color-secondary);}
  .error {color:var(--el-color-danger);}
}
</style>
