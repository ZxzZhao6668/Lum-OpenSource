<template>
  <nodeSkeleton
    v-bind="nodeProps"
    :topVisible="node.selected"
    :bottomVisible="node.selected"
    :bottomWidth="actions?.mode === 'speed' ? 440 : 660"
    topWidth="max-content"
    :downloadUrl="previewUrl"
    :downloadName="outputFile?.url.split(/[\\/]/).at(-1)"
    :fullscreenVisible="false"
    style="width: 360px">
    <template #topActions>
      <el-button :icon="IconTextRecognition" :loading="transcribing" :disabled="busy || !outputFile" text title="音频转文本" aria-label="音频转文本" @click.stop="transcribe">转文本</el-button>
      <el-button v-if="transcribing" :icon="IconPlayerStop" text title="取消转文本" aria-label="取消转文本" @click.stop="cancelTranscription">取消</el-button>
      <el-button :disabled="busy || !previewUrl" text title="台词时间轴与视频同步预览" @click.stop="actions?.open('timeline')">台词时间轴</el-button>
      <el-button :icon="IconScissors" :disabled="busy || !previewUrl" text title="截取音频" aria-label="截取音频" @click.stop="actions?.open('clip')">截取</el-button>
      <el-button :icon="IconGauge" :disabled="busy || !previewUrl" text title="音频变速" aria-label="音频变速" @click.stop="actions?.open('speed')">变速</el-button>
      <el-button :icon="IconTransfer" :loading="uploading" :disabled="inputDisabled" text title="替换音频" aria-label="替换音频" @click.stop="fileInput?.click()">替换音频</el-button>
    </template>
    <input ref="fileInput" type="file" accept="audio/*" hidden aria-label="选择音频" :disabled="inputDisabled" @change="uploadAudio" />
    <generationNotice v-slot="{ waitText }" :notice="submissionNotice" :generating="generating" :uploading="uploading" mediaLabel="音频">
      <div v-loading="generating || uploading" class="audioContent nopan" :aria-busy="generating || uploading"
        :data-lum-activity="uploading ? 'uploading' : generating ? 'generating' : undefined" :aria-label="waitText || '音频预览'"
        element-loading-custom-class="generationWait nodrag nopan" :element-loading-text="waitText">
        <audioPlayer v-if="previewUrl" ref="player" v-model:pcmOptions="pcmOptions" class="audioPreview" :src="previewUrl" :mimeType="outputFile?.mimeType" @loadedmetadata="updateNodeInternals" />
      </div>
    </generationNotice>
    <template #bottom>
      <div v-if="actions?.mode === 'speed'" ref="speedTarget" />
      <mediaPanel v-else kind="音频" :hasOutput="!!outputFile" :forceOpen="generating || !!pendingRecovery" v-slot="{ expanded }">
        <el-card v-if="expanded" class="promptCard" shadow="never" :bodyStyle="{ padding: '14px 16px 12px' }">
          <referenceItem v-if="refList.length" v-model="refList" @preview="setReferencePreview" @remove="removeReference" />
          <promptInput v-model="data.promptModel" v-model:text="data.prompt" :references="referenceMentions" :materials="materialMentions" :selectMaterial="selectMaterialReference" :selectAsset="selectAssetReference" placeholder="描述您想要的音频效果或输入待朗读文本" expandable />
          <div class="speechSettings nodrag nopan nowheel">
            <label><input v-model="data.speechOnly" type="checkbox" :disabled="busy || !!pendingRecovery" /> 纯台词</label>
            <el-select v-model="data.speakerId" aria-label="角色音色" clearable filterable size="small" placeholder="角色音色" style="width:168px" :disabled="busy || !!pendingRecovery">
              <el-option v-for="role in roles" :key="role.id" :label="role.name" :value="role.id" />
            </el-select>
            <el-select v-model="data.voiceOverride" aria-label="供应商音色" size="small" clearable filterable :allowCreate="!voices.length"
              :placeholder="speaker?.voiceId || (voices.length ? '模型默认音色' : '音色 ID 回车确认')" style="width:208px" :disabled="busy || !!pendingRecovery">
              <el-option v-for="voice in voices" :key="voice.voice" :label="voice.title" :value="voice.voice" />
            </el-select>
            <small v-if="speaker?.voice">{{ speaker.voice }}</small>
            <small v-if="voiceError" class="voiceError" role="alert">{{ voiceError }}</small>
          </div>
          <details class="speechPreview nodrag nopan nowheel" :open="data.speechOnly">
            <summary>提交文字预览 · {{ generationPrompt.length }} 字{{ voiceId ? ' · 音色 ' + voiceId : '' }}</summary>
            <small v-if="data.speechOnly">去掉引用编号和常见角色标签。已选角色只读该角色标注的台词，无角色标签的正文整段保留，请核对。</small>
            <pre>{{ generationPrompt || '没有可朗读内容' }}</pre>
          </details>
          <div class="promptFooter">
            <el-select
              :modelValue="selectedModel ? data.model : ''"
              class="modelSelect"
              filterable
              :loading="modelsLoading"
              :disabled="busy"
              placeholder="选择模型"
              aria-label="音频生成模型"
              noDataText="请先在设置中添加音频模型"
              placement="top-start"
              @update:modelValue="data.model = $event"
              @visible-change="visible => visible && loadModels().catch(error => showNodeError(error, '模型读取失败'))">
              <template v-if="!selectedModel" #prefix><icon-music-bolt :size="17" /></template>
              <template #label="{ label }"><modelLabel :label="label" :providerId="selectedModel?.providerId" :modelId="selectedModel?.modelId" /></template>
              <el-option-group v-for="provider in modelGroups" :key="provider.id" :label="provider.label">
                <el-option v-for="item in provider.models" :key="item.modelId" :label="item.label" :value="JSON.stringify([item.providerId, item.modelId])">
                  <modelLabel :label="item.label" :providerId="item.providerId" :modelId="item.modelId" />
                </el-option>
              </el-option-group>
            </el-select>
            <generationSettings v-model:language="data.language" v-model:sampleRate="data.sampleRate" v-model:format="data.format" v-model:other="data.other" :model="selectedModel" :disabled="busy || !selectedModel" />
            <div class="generationActions">
              <mediaPrice v-if="generationInput" :input="{ ...generationInput, mediaType: 'audio' }" :supported="selectedModel?.supportsPrice === true" />
              <el-button v-if="pendingRecovery" class="sendButton" :icon="IconPlayerStop" :loading="cancelling" :disabled="deleting || uploading || transcribing || actions?.processing" title="放弃任务" aria-label="放弃任务" @click="generationState.cancel().catch(error => showNodeError(error, '停止生成失败'))" />
              <el-button
                class="sendButton"
                :icon="generating ? IconPlayerStop : IconArrowUp"
                :disabled="cancelling || deleting || uploading || transcribing || actions?.processing || (!generating && !pendingRecovery && (!generationPrompt || !selectedModel || !!voiceError))"
                :title="generating ? '停止生成' : pendingRecovery ? '复查任务' : '生成音频'"
                :aria-label="generating ? '停止生成' : pendingRecovery ? '复查任务' : '生成音频'"
                @click="generating ? generationState.cancel().catch(error => showNodeError(error, '停止生成失败')) : startGeneration().catch(error => showNodeError(error, '音频生成失败'))" />
            </div>
          </div>
        </el-card>
      </mediaPanel>
    </template>
  </nodeSkeleton>
  <audioActions ref="actions" :duration="player?.duration" :script="data.spokenSource?.url === outputFile?.url ? data.spokenSource?.text : undefined" v-model:pcmOptions="pcmOptions" :file="outputFile" :src="previewUrl" :target="speedTarget" :disabled="generating || deleting || uploading || transcribing" @pause="player?.pause()" />
</template>

<script setup lang="ts">
import { computed, onMounted, onScopeDispose, ref, shallowRef, watch } from "vue";
import { ElButton, ElCard, ElLoading, ElOption, ElOptionGroup, ElSelect } from "element-plus";
import { IconArrowUp, IconGauge, IconMusicBolt, IconPlayerStop, IconScissors, IconTransfer, IconTextRecognition } from "@tabler/icons-vue";
import { getTargetValues, isTypeCompatible, nodeSkeleton, nodeTools, useNode, z, type NodeAudioRequest, type NodeHandle, type NodeInputValue, type NodeMediaModel } from "@lum/nodes-scaffold/runtime";
import { groupNodeModels } from "@lum/node-shared/groupNodeModels";
import generationNotice from "@lum/node-shared/generationNotice";
import modelLabel from "@lum/node-shared/modelLabel";
import { showNodeError } from "@lum/node-shared/showNodeError";
import { registerGenerationPreview, useNodeGeneration } from "@lum/node-shared/useNodeGeneration";
import { useAudioTranscription } from "@lum/node-shared/useAudioTranscription";
import mediaPanel from "@lum/node-shared/mediaPanel";
import { useAudioInput } from "@lum/node-audio/useAudioInput";
import type { PcmOptions } from "@lum/node-shared/pcmPreview";
import { useNodeReferences } from "@lum/node-shared/useNodeReferences";
import { useFilmMemory } from "@lum/node-shared/useFilmMemory";
import { useModelForm } from "@lum/node-shared/useModelForm";
import audioPlayer from "@lum/node-audio/audioPlayer";
import audioActions from "@lum/node-audio/audioActions";
import promptInput from "@lum/node-shared/promptInput";
import referenceItem from "@lum/node-shared/referenceItem";
import mediaPrice from "@lum/node-shared/mediaPrice";
import generationSettings from "./components/generationSettings.vue";
import { formatOptions, languageOptions, sampleRateOptions } from "./audioSettings";

defineOptions({
  inheritAttrs: false,
  icon: IconMusicBolt,
  handles: [
    { id: "in", type: "target", dataType: ["IMAGE", "AUDIO", "STRING"], label: "图片或音频限1个，文本不限" },
    { id: "audio", type: "source", dataType: "AUDIO", label: "音频输出" },
  ] satisfies NodeHandle[],
});
const vLoading = ElLoading.directive;
const { id, node, nodeProps, nodeEvent, outputs, files, ai, updateNodeInternals } = useNode({ label: "音频" });
type PromptModel = NonNullable<InstanceType<typeof promptInput>["$props"]["modelValue"]>;
const data = computed(() => node.data as { spokenSource?: { url: string; text: string }; speechOnly?:boolean; speakerId?:string; voiceOverride?:string; prompt: string; promptModel: PromptModel; model: string; language: string; sampleRate: number; format: string; other: Record<string, unknown> });
data.value.prompt ??= "";
data.value.promptModel ??= [];
data.value.model ??= "";
data.value.language ??= "zh-CN";
data.value.sampleRate ??= 24000;
data.value.format ??= "wav";
data.value.other ??= {};
const { refList, referenceMentions, materialMentions, selectMaterialReference, selectAssetReference, setReferencePreview, removeReference } = useNodeReferences();
const models = shallowRef<NodeMediaModel[]>([]);
const modelsLoading = ref(false);
const deleting = ref(false);
const fileInput = ref<HTMLInputElement>();
const player = ref<InstanceType<typeof audioPlayer>>();
const actions = ref<InstanceType<typeof audioActions>>();
const speedTarget = ref<HTMLElement>();
const outputFile = computed(() => outputs.value.audio?.dataType === "AUDIO" ? outputs.value.audio.value : undefined);
const pcmOptions = ref<Partial<PcmOptions>>({});
watch(() => outputFile.value?.url, () => { pcmOptions.value = {}; }, { flush: "sync" });
const { processing: transcribing, transcribe, cancel: cancelTranscription, cancelAndWait: cancelTranscriptionAndWait } = useAudioTranscription(outputFile);
let disposed = false;
let generationController: AbortController | undefined;
let generation: Promise<void> | undefined;
let modelsRequest: Promise<void> | undefined;
let modelsRefreshPending = false;
function rememberSpokenSource(url: string, text: unknown) {
  if (typeof text === "string" && text) data.value.spokenSource = { url, text };
  else delete data.value.spokenSource;
}
const generationState = useNodeGeneration(outputs, () => generationController?.abort(), {
  ai,
  restoreOutputs(results, task) {
    const result = results[0];
    if (task.mediaType === "audio" && result?.mediaType === "audio") {
      // 恢复时上游文本可能已经更改，使用提交时提取的台词。
      rememberSpokenSource(result.path, (task.recoveryData as { spokenText?: unknown } | undefined)?.spokenText);
    }
    return false;
  },
});
const { generating, pendingRecovery, cancelling, submissionNotice } = generationState;
const processing = computed(() => generating.value || cancelling.value || deleting.value || transcribing.value || !!actions.value?.processing);
const { uploading, disabled: inputDisabled, uploadAudio } = useAudioInput(files, () => processing.value || !!pendingRecovery.value, file => {
  Object.assign(node.data, { mediaImported: true });
  outputs.value.audio = { dataType: "AUDIO", value: file };
  delete data.value.spokenSource;
});
const busy = computed(() => processing.value || uploading.value);
watch(busy, value => { if (!value && modelsRefreshPending) void refreshProviderModels(); });
const selectedModel = computed(() => models.value.find(item => JSON.stringify([item.providerId, item.modelId]) === data.value.model));
useModelForm(data, selectedModel);
const modelGroups = computed(() => groupNodeModels(models.value));
const film = useFilmMemory();
const roles = computed(() => film.read().entries.filter(item => item.kind === "角色"));
const speaker = computed(() => roles.value.find(role=>role.id === data.value.speakerId));
const voices = computed(() => selectedModel.value?.voices ?? []);
watch([() => data.value.model, () => data.value.speakerId], () => { delete data.value.voiceOverride; }, {flush:"sync"});
const voiceId = computed(() => data.value.voiceOverride?.trim() || speaker.value?.voiceId?.trim() || "");
const voiceError = computed(() => {
  if (data.value.speakerId && !speaker.value) return "角色已移除，请重新选择。";
  if (data.value.speakerId && !voiceId.value) return "请选择供应商音色或填写角色音色 ID。";
  if (voiceId.value.length > 256) return "音色 ID 最多 256 字";
  if (voiceId.value && voices.value.length && !voices.value.some(v=>v.voice===voiceId.value)) return "模型未列出该角色音色，请手选一个音色。";
  return "";
});
function spokenText(text:string) {
  const parts = text.replace(/\{\{\s*ref\s+\d+\s*\}\}/gi,"").replace(/\*\*/g,"").split(/\r?\n/);
  const lines:string[] = [], tagged:string[] = [];
  let name="";
  for (const part of parts) {
    let line = part.trim().replace(/^[-•]\s*/, "")
      .replace(/^【([^】]{1,32})】\s*[：:]?\s*/, "$1：")
      .replace(/^(?:(?:参考\s*\d+|台词|对白|对话)[：:]\s*)+/, "");
    if (!line || /^(?:#|△|(?:镜头|画面|动作|音效|配乐|运镜|字幕|场景|环境音|景别|光影|备注|声音设计|镜头参数|运镜调度|画面构图与视觉细节|动作与微表情|动作与物理细节)[：:]|CLIP\s*\d|\d\d?:\d\d[:.,]|\[\d|（[^）]*）$)/i.test(line)) continue;
    const match = line.match(/^@?([^：:\s（）()]{1,32})(?:[（(][^）)]*[）)])?\s*[：:]\s*(.*)$/);
    if (match) { name = match[1]; line = match[2].replace(/^[（(][^）)]*[）)]\s*/, ""); }
    if (!line) continue;
    lines.push(line);
    if (!speaker.value || name===speaker.value.name) tagged.push(line);
  }
  return (name ? tagged : lines).join("\n");
}
const generationPrompt = computed(() => data.value.speechOnly
  ? [data.value.prompt,...refList.value.flatMap(item=>item.dataType==="STRING" && item.value ? [item.value] : [])].map(spokenText).filter(Boolean).join("\n")
  : [data.value.prompt.trim(), ...refList.value.flatMap((item, index) =>
  item.dataType === "STRING" && item.value?.trim() ? [`参考 ${index + 1}：\n${item.value.trim()}`] : [])].filter(Boolean).join("\n\n"));
const generationInput = computed<Omit<NodeAudioRequest, "directory"> | undefined>(() => {
  const choice = selectedModel.value;
  if (!choice) return;
  return {
    providerId: choice.providerId,
    modelId: choice.modelId,
    prompt: generationPrompt.value,
    voice: voiceId.value || undefined,
    language: data.value.language,
    sampleRate: data.value.sampleRate,
    format: data.value.format,
    other: Object.keys(data.value.other).length ? { ...data.value.other } : undefined,
    outputDirectory: `assets/${id}`,
    images: refList.value.flatMap(item => item.dataType === "IMAGE" && item.value ? [{ path: item.value.url, mimeType: item.value.mimeType }] : []),
    audios: refList.value.flatMap(item => item.dataType === "AUDIO" && item.value ? [{ path: item.value.url, mimeType: item.value.mimeType }] : []),
  };
});
const previewUrl = files.useFileUrl(outputFile, error => showNodeError(error, "音频读取失败"));

function referencesAllowed(values: NodeInputValue[]) {
  return values.filter(item => isTypeCompatible(item.dataType, ["IMAGE", "AUDIO"])).length <= 1;
}

nodeEvent.on("canConnect", (connection, context) => {
  // ACT: 重验已有连线时不重复计数；未产出内容的来源仍按声明类型占位。
  const edges = context.edges.filter(edge => edge.source !== connection.source || edge.sourceHandle !== connection.sourceHandle
    || edge.target !== connection.target || edge.targetHandle !== connection.targetHandle);
  return referencesAllowed(getTargetValues(id, "in", context.nodes, [...edges, connection]));
});

onMounted(() => {
  window.addEventListener("lum:plugin-installed", refreshProviderModels);
  window.addEventListener("lum:provider-config-changed", refreshProviderModels);
  void refreshProviderModels();
});
onScopeDispose(() => {
  disposed = true;
  window.removeEventListener("lum:plugin-installed", refreshProviderModels);
  window.removeEventListener("lum:provider-config-changed", refreshProviderModels);
  generationController?.abort();
});

async function refreshProviderModels(event?: Event) {
  if (event?.type === "lum:plugin-installed" && (event as CustomEvent<{ type?: string }>).detail?.type !== "provider") return;
  modelsRefreshPending = true;
  if (disposed || busy.value) return;
  try {
    await modelsRequest;
    if (disposed || busy.value) return;
    modelsRefreshPending = false;
    await loadModels();
  } catch (error) {
    if (!disposed) showNodeError(error, "模型读取失败");
  }
}

function loadModels() {
  if (modelsRequest) return modelsRequest;
  modelsLoading.value = true;
  modelsRequest = ai.getMediaModels().then(items => {
    if (disposed) return;
    if (busy.value) {
      modelsRefreshPending = true;
      return;
    }
    models.value = items.filter(item => item.type === "audio");
    // ACT: 仅空配置选择默认模型，临时不可用的模型保持原选择，避免静默换供应商。
    if (!data.value.model) {
      const first = modelGroups.value[0]?.models[0];
      data.value.model = first ? JSON.stringify([first.providerId, first.modelId]) : "";
    }
  }).finally(() => {
    modelsLoading.value = false;
    modelsRequest = undefined;
  });
  return modelsRequest;
}

async function startGeneration() {
  if (cancelling.value) throw new Error("任务正在取消，请稍后重试");
  if (busy.value || disposed) throw new Error("音频正在处理或节点已关闭，请稍后重试");
  if (pendingRecovery.value) {
    generation = generationState.resume().catch(error => showNodeError(error, "音频任务复查失败"));
    return { status: "generating" };
  }
  const input = generationInput.value;
  if (!input) throw new Error("请先选择音频模型");
  if (voiceError.value) throw Error(voiceError.value);
  if (!generationPrompt.value) throw new Error("请输入生成提示词或待朗读文本");
  if (!referencesAllowed(refList.value)) throw new Error("图片和音频不能同时引用，且合计最多引用一个；文本数量不限");
  if (refList.value.some(item => item.value === undefined)) throw new Error("引用节点暂无内容，请先补充引用内容");
  if (!languageOptions.some(item => item.value === data.value.language) || !sampleRateOptions.includes(data.value.sampleRate) || !formatOptions.includes(data.value.format)) throw new Error("请重新选择有效的语种、采样率和输出格式");
  const workspace = files.getWorkspaceFiles();
  const controller = new AbortController();
  const speechOnly = data.value.speechOnly;
  generationController = controller;
  generation = generationState.run(async () => {
    const { directory } = await workspace.list();
    controller.signal.throwIfAborted();
    const [result] = await generationState.generate("audio", { ...input, directory }, controller.signal, speechOnly ? { spokenText: input.prompt } : undefined);
    controller.signal.throwIfAborted();
    if (!result) throw new Error("供应商未返回音频");
    outputs.value.audio = { dataType: "AUDIO", value: { url: result.path, mimeType: result.mimeType } };
    rememberSpokenSource(result.path, speechOnly ? input.prompt : undefined);
  }).catch(error => showNodeError(error, "音频生成失败")).finally(() => {
    generationController = undefined;
  });
  return { status: "generating" };
}

nodeEvent.on("save", reason => {
  if (reason === "leave" && uploading.value) throw new Error("音频正在替换，请完成后再离开项目");
  if (reason === "reload" && busy.value) throw new Error("音频处理中，请完成或取消后再刷新节点");
});
nodeEvent.on("delete", async () => {
  if (uploading.value) throw new Error("音频正在替换，请稍后删除节点");
  deleting.value = true;
  try {
    await generationState.cancel(false);
    await Promise.all([generation, actions.value?.cancelAndWait(), cancelTranscriptionAndWait()]);
    await files.removeNodeFiles();
  } finally {
    deleting.value = false;
  }
});

registerGenerationPreview(ai, () => generationInput.value && { ...generationInput.value, mediaType: "audio" }, () => selectedModel.value?.supportsPrice === true);

function getConfig() {
  return {
    config: { speechOnly:!!data.value.speechOnly, speakerId:data.value.speakerId, voice:voiceId.value, submittedText:generationPrompt.value, providerId: selectedModel.value?.providerId ?? "", modelId: selectedModel.value?.modelId ?? "", language: data.value.language, sampleRate: data.value.sampleRate, format: data.value.format, other: { ...data.value.other } },
    models: models.value,
    roles: roles.value.map(({id,name,voiceId})=>({id,name,voiceId})),
    languages: languageOptions,
    sampleRates: sampleRateOptions,
    formats: formatOptions,
    inputLimits: { text: "unlimited", imageOrAudio: 1 },
  };
}

nodeTools.register({
  name: "getConfig",
  description: "读取此音频生成节点的配置、可选音频模型、语种、采样率、输出格式与输入数量限制，不含密钥；文本不限，图片与音频互斥且合计最多一个，具体模型能力由供应商校验",
  parameters: z.strictObject({}),
  async execute(_args, { signal }) {
    signal?.throwIfAborted();
    await loadModels();
    signal?.throwIfAborted();
    return getConfig();
  },
});
nodeTools.register({
  name: "setConfig",
  description: "修改音频生成模型、语种、采样率或格式；先用 getConfig 查询选项，providerId 与 modelId 必须同时提供；不修改提示词、不启动生成",
  parameters: z.strictObject({
    providerId: z.string().min(1).optional(),
    modelId: z.string().min(1).optional(),
    language: z.string().optional(),
    speechOnly:z.boolean().optional(), speakerId:z.string().optional(), voice:z.string().max(256).optional(),
    sampleRate: z.number().int().positive().optional(),
    format: z.string().optional(),
  }).refine(args => (args.providerId === undefined) === (args.modelId === undefined), "providerId 与 modelId 必须同时提供"),
  async execute(args, { signal }) {
    signal?.throwIfAborted();
    if (busy.value || disposed) throw new Error("音频正在处理或节点已关闭，请稍后修改配置");
    await loadModels();
    signal?.throwIfAborted();
    if (busy.value || disposed) throw new Error("音频正在处理或节点已关闭，请稍后修改配置");
    const choice = args.modelId === undefined ? selectedModel.value : models.value.find(item => item.providerId === args.providerId && item.modelId === args.modelId);
    if (!choice) throw new Error("请选择 getConfig 返回的有效音频模型");
    if (args.language !== undefined && !languageOptions.some(item => item.value === args.language)) throw new Error("请选择 getConfig 返回的有效语种");
    if (args.sampleRate !== undefined && !sampleRateOptions.includes(args.sampleRate)) throw new Error("请选择 getConfig 返回的有效采样率");
    if (args.format !== undefined && !formatOptions.includes(args.format)) throw new Error("请选择 getConfig 返回的有效输出格式");
    if (args.speakerId && !roles.value.some(role=>role.id===args.speakerId)) throw Error("请选择导演手册中的角色");
    data.value.model = JSON.stringify([choice.providerId, choice.modelId]);
    if (args.speechOnly !== undefined) data.value.speechOnly=args.speechOnly;
    if (args.speakerId !== undefined) data.value.speakerId=args.speakerId;
    if (args.voice !== undefined) data.value.voiceOverride=args.voice;
    if (args.language !== undefined) data.value.language = args.language;
    if (args.sampleRate !== undefined) data.value.sampleRate = args.sampleRate;
    if (args.format !== undefined) data.value.format = args.format;
    return getConfig();
  },
});
nodeTools.register({
  name: "setPrompt",
  description: "修改此节点的音频生成提示词或待朗读文本，仅接收 prompt，支持 {{ref 1}} 等参考标记；语种 language、采样率 sampleRate、格式 format 等配置须先用 node:getConfig 查询能力，再单独调用 node:setConfig；不启动生成",
  parameters: z.strictObject({ prompt: z.string(), expectedText: z.string().optional() }),
  execute({ prompt, expectedText }) {
    if (expectedText !== undefined && expectedText !== data.value.prompt) throw new Error("提示词已变化，请重新预览修改");
    if (deleting.value || disposed) throw new Error("节点正在删除或已关闭，请稍后修改");
    data.value.prompt = prompt;
    data.value.promptModel = prompt.split("\n").map(text => [{ type: "Write", text }]);
    return { prompt };
  },
});
nodeTools.register({
  name: "generateAudio",
  description: "使用当前提示词、模型、语种、采样率、格式和可选参考图片或音频启动后台生成；图片与音频互斥且合计最多一个，文本不限；立即返回已开始，用 getGenerationStatus 查询结果、cancelGeneration 停止",
  parameters: z.strictObject({}),
  execute(_args, { signal }) {
    signal?.throwIfAborted();
    return startGeneration();
  },
});
</script>

<style scoped lang="scss">
.speechSettings { display:flex; align-items:center; gap:10px; flex-wrap:wrap; font-size:13px; margin:10px 0;
  .voiceError { color:var(--el-color-danger); }
}
.speechPreview { font-size:12px; color:var(--el-text-color-secondary); margin:8px 0;
  summary { cursor:pointer; }
  pre { max-height:112px; overflow:auto; margin:6px 0; white-space:pre-wrap; overflow-wrap:anywhere; font:inherit; color:var(--el-text-color-primary); }
}
.audioContent {
  position: relative;
  min-height: 144px;
  display: flex;
  align-items: center;
  justify-content: center;

  .nodeSkeleton.resized & {
    height: 100%;
    min-height: 0;
    align-items: flex-start;
  }

  .audioPreview { display: block; width: 100%; border-radius: var(--el-border-radius-base); }
  :deep(.el-loading-mask) { pointer-events: none; }
}
.promptCard {
  .promptFooter {
    display: flex;
    align-items: center;
    gap: 12px;

    .modelSelect {
      width: 280px;
      min-width: 0;
      &:deep(.el-select__wrapper) { gap: 6px; padding: 0; box-shadow: none; background: transparent; }
    }
    .generationActions {
      display: flex;
      align-items: center;
      gap: 8px;
      margin-left: auto;

      .sendButton {
        width: 32px;
        height: 32px;
        margin-left: 0;
        padding: 0;
        --el-button-bg-color: var(--el-text-color-primary);
        --el-button-border-color: transparent;
        --el-button-text-color: var(--el-bg-color);
        --el-button-hover-bg-color: var(--el-text-color-regular);
        --el-button-hover-border-color: transparent;
        --el-button-hover-text-color: var(--el-bg-color);
      }
    }
  }
}
</style>
