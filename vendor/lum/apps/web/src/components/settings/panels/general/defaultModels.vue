<template>
  <section class="defaultModels" aria-label="全局默认模型">
    <header>
      <h3>全局默认模型</h3>
      <el-button :icon="IconRefresh" text :loading="loading" :disabled="saving" @click="load">刷新模型</el-button>
    </header>
    <p>新节点和跟随默认设置的节点会使用这些模型，也可在节点内单独选择。</p>
    <template v-for="kind in kinds" :key="kind.id">
      <label>
        <span>{{ kind.label }}</span>
        <el-select :modelValue="selected(kind.id)" filterable :loading="loading" :disabled="saving" :aria-label="kind.label" @update:modelValue="value => save(kind.id, value)">
          <el-option value="" label="未设置 · 单独选择" />
          <el-option v-if="selected(kind.id) && !options(kind.id).some(model => key(model) === selected(kind.id))" :value="selected(kind.id)" label="已选模型不可用，请重新选择" disabled />
          <el-option v-for="model in options(kind.id)" :key="key(model)" :value="key(model)" :label="modelLabel(model)" />
        </el-select>
      </label>
      <label v-if="kind.id === 'language' && levels.length">
        <span>Codex 推理档位</span>
        <el-select :modelValue="defaultLevel" :disabled="saving || loading" aria-label="默认 Codex 推理档位" @update:modelValue="level => save('language', selected('language'), level)">
          <el-option value="" label="跟随本机 Codex" />
          <el-option v-for="level in levels" :key="level" :label="thinkingLevelLabels[level] ?? level" :value="level" />
        </el-select>
      </label>
    </template>
    <p v-if="usingCodex">使用本机登录的 Codex 账号。节点单独选择的模型和推理档位优先。</p>
    <p v-if="status" role="status">{{ status }}</p>
  </section>
</template>

<script setup lang="ts">
import {computed,onMounted,ref} from "vue";
import { IconRefresh } from "@tabler/icons-vue";
import {ElButton,ElSelect,ElOption} from "element-plus";
import {useNodeAi,type NodeAiModel,type NodeMediaModel} from "@lum/nodes-scaffold/runtime";
import { invalidateNodeModels } from "@lum/nodes-scaffold/nodeAi";
import { thinkingLevelLabels } from "@lum/node-shared/useTextModel";
import {settings,saveSettings} from "@/stores/settings";
const kinds=[{id:"language",label:"默认语言模型"},{id:"image",label:"默认图片模型"},{id:"video",label:"默认视频模型"},{id:"videoUpscale",label:"默认视频超分模型"},{id:"videoEdit",label:"默认视频编辑模型"}] as const;
type Kind=typeof kinds[number]["id"];
type Choice={providerId:string;modelId:string;thinkingLevel?:string};
const ai=useNodeAi(),language=ref<NodeAiModel[]>([]),media=ref<NodeMediaModel[]>([]),loading=ref(false),saving=ref(false),status=ref("");
const key=(value:Choice)=>JSON.stringify([value.providerId,value.modelId]);
const defaults = computed(() => settings.value.modelDefaults as Partial<Record<Kind, Choice>> | undefined);
const selected=(kind:Kind)=>{const value=defaults.value?.[kind];return value?.providerId&&value.modelId?key(value):"";};
function modelLabel(model: Choice & { providerLabel: string; label?: string }) {
  const name = model.label || model.modelId;
  return model.providerId === "lum-codex" && name.startsWith("Codex") ? name : `${model.providerLabel} · ${name}`;
}
const usingCodex = computed(() => [defaults.value?.language, defaults.value?.image].some(item => item?.providerId === "lum-codex"));
const levels = computed(() => language.value.find(item => item.protocol === "lum-codex" && key(item) === selected("language"))?.reasoningLevels ?? []);
const defaultLevel = computed(() => {
  const value = defaults.value?.language?.thinkingLevel;
  return value && levels.value.includes(value) ? value : "";
});
const options=(kind:Kind)=>kind==="language"?language.value:media.value.filter(model=>{const type=kind.startsWith("image")?"image":"video";const operation=kind.endsWith("Upscale")?"upscale":kind.endsWith("Edit")?"edit":"generate";return model.type===type&&(model.operation??"generate")===operation;});
async function load(){
  loading.value=true;status.value="";
  try {
    invalidateNodeModels("language");
    invalidateNodeModels("media");
    const [languages,generate,edit,upscale]=await Promise.allSettled([ai.getModels(),ai.getMediaModels(),ai.getMediaModels(undefined,"edit"),ai.getMediaModels(undefined,"upscale")]);
    if(languages.status==="fulfilled") language.value=languages.value;
    media.value=[generate,edit,upscale].flatMap(result=>result.status==="fulfilled"?result.value:[]);
    const failed=[languages,generate,edit,upscale].find(result=>result.status==="rejected");
    if(failed?.status==="rejected") status.value=failed.reason instanceof Error?failed.reason.message:"部分模型读取失败";
  }finally{loading.value=false;}
}
async function save(kind:Kind,value:string,thinkingLevel?:string){
  if (thinkingLevel === undefined && value === selected(kind)) return;
  const model=options(kind).find(item=>key(item)===value);if(value&&!model)return;
  if(thinkingLevel && (kind!=="language" || !levels.value.includes(thinkingLevel))) return;
  saving.value=true;status.value="";
  const choice=model?{providerId:model.providerId,modelId:model.modelId,...(thinkingLevel?{thinkingLevel}:{})}:null;
  try{await saveSettings(current=>({modelDefaults:{...(current.modelDefaults as object??{}),[kind]:choice}}));status.value="默认模型已保存。节点手动选择仍可覆盖本次生成。";}
  catch(error){status.value=error instanceof Error?error.message:"保存失败，原设置保留";}finally{saving.value=false;}
}
onMounted(load);
</script>

<style scoped lang="scss">
.defaultModels {
  padding: 12px 18px 8px;
  border-radius: var(--lum-radius);
  border: 1px solid var(--lum-line);
  background: var(--lum-panel);
  header {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    h3 { margin: 0; font-size: 15px; }
    .el-button { font-size: 13px; color: var(--lum-link); }
  }
  p { margin: 4px 0 12px; font-size: 12px; color: var(--el-text-color-secondary); line-height: 1.7; }
  label {
    display: grid;
    grid-template-columns: minmax(120px, 20%) minmax(0, 1fr);
    gap: 12px;
    align-items: center;
    margin: 10px 0;
    font-size: 13px;
    .el-select { min-width: 0; width: 100%; }
  }
  @media (max-width: 600px) {
    padding-inline: 12px;
    label { grid-template-columns: minmax(0, 1fr); gap: 6px; }
  }
}
</style>
