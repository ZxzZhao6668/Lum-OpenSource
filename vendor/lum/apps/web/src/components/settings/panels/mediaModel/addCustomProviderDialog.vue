<template>
  <el-dialog
    v-model="visible"
    :title="provider ? `编辑供应商代码：${provider.label}` : '添加自定义媒体供应商'"
    width="min(760px, 94vw)"
    alignCenter
    appendToBody
    destroyOnClose
    :closeOnClickModal="false"
    :closeOnPressEscape="!saving"
    :showClose="!saving">
    <el-scrollbar maxHeight="min(65dvh, calc(100dvh - 160px))">
      <div v-loading="loadingSource" class="dialogContent">
        <el-form class="importForm" labelPosition="top" :disabled="saving || loadingSource || (!!provider && !revision)" @submit.prevent>
          <el-form-item v-if="!provider" class="methodField" label="添加方式">
            <el-segmented v-model="activeTab" :options="addMethods" block ariaLabel="添加方式">
              <template #default="{ item }">
                <span class="methodOption">
                  <component :is="item.icon" :size="16" aria-hidden="true" />
                  {{ item.label }}
                </span>
              </template>
            </el-segmented>
          </el-form-item>
          <el-form-item v-if="activeTab === 'file'" class="sourceField" label="供应商文件">
            <div class="fileImport">
              <div class="fileSource">
                <!-- ACT: Android 会把 .ts 识别为视频，选中后再校验扩展名和大小。 -->
                <input ref="fileInput" type="file" :accept="actualPlatform.isMobile ? undefined : '.ts'" hidden :disabled="saving" @change="readSourceFile" />
                <el-input :modelValue="fileName" :prefixIcon="IconFileCode" placeholder="尚未选择文件" readonly aria-label="已选择的供应商文件" />
                <el-button :icon="IconFolderOpen" @click="fileInput?.click()">选择文件</el-button>
              </div>
              <el-text class="fieldHint" type="info" size="small">支持 .ts 文件，最大 1 MB。</el-text>
            </div>
          </el-form-item>
          <el-form-item v-else-if="activeTab === 'code'" class="sourceField" label="供应商代码">
            <el-input v-model="code" class="sourceInput" type="textarea" dir="ltr" :rows="10" resize="none" aria-label="供应商代码" />
          </el-form-item>
          <el-form-item v-else-if="activeTab === 'url'" class="sourceField" label="供应商文件链接">
            <div class="urlImport">
              <el-input v-model="sourceUrl" type="url" dir="ltr" :prefixIcon="IconLink" placeholder="请输入供应商 .ts 文件的直接下载链接" aria-label="供应商文件链接" />
              <div class="urlHint" role="note" aria-label="文件链接填写说明">
                <div class="urlHintHeader">
                  <span class="urlHintTitle"><icon-file-code :size="16" aria-hidden="true" />供应商 .ts 文件直链</span>
                  <span class="urlHintMeta">HTTP/HTTPS · 最大 1 MB</span>
                </div>
                <p><strong>不要填写中转站地址或 API Base URL</strong>，网页、文档及登录页无法导入。</p>
              </div>
            </div>
          </el-form-item>
        </el-form>
        <section v-if="activeTab === 'ai' || provider" class="providerTips" aria-label="使用 AI 生成供应商">
            <fieldset v-if="!provider" class="mediaTargets">
              <legend>要接入的画布功能</legend>
              <el-checkbox-group v-model="selectedUses" aria-label="目标画布节点">
                <el-checkbox v-for="item in mediaUses" :key="item" :value="item">{{ translate(item) }}</el-checkbox>
              </el-checkbox-group>
              <el-text size="small" type="info">可多选，留空时由助手根据接口文档判断。</el-text>
            </fieldset>
            <div class="apiReference">
              <span>{{ provider ? '修改要求与接口资料' : '接口资料' }}</span>
              <el-input v-model="apiReference" type="textarea" :rows="4" maxlength="90000" placeholder="粘贴实际平台的接口文档、脱敏请求和响应，或选择文档提取正文" aria-label="接口资料" />
              <div><input ref="referenceInput" type="file" multiple accept=".docx,.pdf,.md,.txt,.json,.yaml,.yml,.csv,.xml" hidden @change="readReferenceFiles" />
                <el-button :loading="readingReferences" :icon="IconFolderOpen" @click="referenceInput?.click()">读取接口文档</el-button>
              </div>
              <el-text size="small" type="info">支持 Word（.docx）、PDF、文本和 JSON 等接口文档，每份最多 8 MB。发送前可编辑正文并删去真实密钥。</el-text>
            </div>
          <div class="assistantActions">
            <el-button type="primary" :icon="IconSparkles" :loading="openingAgent" :disabled="!modelChoices.length || saving || loadingSource || readingReferences || (!!provider && !revision)" @click="openAgent">{{ provider ? 'AI 修改供应商' : 'AI 生成供应商' }}</el-button>
            <el-button :icon="IconCopy" :disabled="loadingSource || readingReferences || (!!provider && !revision)" @click="copyPrompt">复制提示词给其他 AI</el-button>
          </div>
          <el-text v-if="!modelChoices.length" class="fieldHint" type="info" size="small">请先在文本模型设置中配置模型。</el-text>
          <details class="promptDetails" :open="promptExpanded" @toggle="promptExpanded = ($event.target as HTMLDetailsElement).open">
            <summary>查看完整提示词</summary>
            <el-input v-if="promptExpanded" :modelValue="developmentPrompt" type="textarea" :rows="10" resize="none" readonly aria-label="供应商开发提示词" />
          </details>
        </section>
        <el-alert v-if="formError" class="formError" :title="formError" type="error" :closable="false" showIcon />
      </div>
    </el-scrollbar>
    <template #footer>
      <el-button :disabled="saving" @click="visible = false">取消</el-button>
      <el-button v-if="activeTab !== 'ai'" type="primary" :loading="saving" :disabled="loadingSource || (!!provider && !revision) || !(isUrlImport ? sourceUrl : source).trim()" @click="addProvider">{{ provider ? '保存修改' : '确定添加供应商' }}</el-button>
    </template>
  </el-dialog>
  <component v-if="providerAgentDialog" :is="providerAgentDialog" v-model="agentVisible" :askUserEnabled="askUserEnabled" :browserEnabled="browserEnabled" :initialMessage="generationBrief" :targets="selectedUses" :provider="provider" :source="code" @generated="useGeneratedSource" />
</template>

<script setup lang="ts">
import { translate } from "@lum/i18n/vue";
import axios from "axios";
import { computed, defineAsyncComponent, onBeforeUnmount, ref, shallowRef, watch, type Component } from "vue";
import { IconFileCode, IconCode, IconFolderOpen, IconCopy, IconSparkles, IconLink } from "@tabler/icons-vue";
import { ElMessage } from "element-plus";
import { invalidateNodeModels } from "@lum/nodes-scaffold/nodeAi";
import type { MediaProvider } from "./types";
import { providerPrompt } from "./providerPrompt";
import { modelChoices } from "@/stores/settings";
import { writeClipboardText } from "@/lib/clipboard";
import { actualPlatform } from "@/lib/platform";

const { provider } = defineProps<{ provider?: MediaProvider }>();
const visible = defineModel<boolean>({ default: false });
const emit = defineEmits<{ added: [provider: MediaProvider]; saved: [provider: MediaProvider] }>();
const activeTab = ref<"ai" | "file" | "code" | "url">("ai");
const mediaUses = ["图片生成", "视频生成", "音频生成", "视频编辑", "视频增强"];
const selectedUses = ref<string[]>([]);
const apiReference = ref("");
const referenceInput = ref<HTMLInputElement>();
const readingReferences = ref(false);
let referenceLoading: AbortController | undefined;
const generationBrief = computed(() => [
  selectedUses.value.length ? "目标画布功能：" + selectedUses.value.join("、") : "",
  apiReference.value.trim() ? (provider ? "修改要求与接口资料：\n" : "接口资料：\n") + apiReference.value.trim() : "",
].filter(Boolean).join("\n\n"));
const isUrlImport = computed(() => activeTab.value === "url");
const addMethods = [
  { label: "AI 生成", value: "ai", icon: IconSparkles },
  { label: "文件导入", value: "file", icon: IconFileCode },
  { label: "粘贴代码", value: "code", icon: IconCode },
  { label: "通过链接获取", value: "url", icon: IconLink },
];
const promptExpanded = ref(false);
const code = ref("");
const sourceUrl = ref("");
const fileSource = ref("");
const fileName = ref("");
const fileInput = ref<HTMLInputElement>();
const saving = ref(false);
const loadingSource = ref(false);
const revision = ref("");
let sourceLoading: AbortController | undefined;
const openingAgent = ref(false);
const agentVisible = ref(false);
const askUserEnabled = ref(false);
const browserEnabled = ref(false);
const providerAgentDialog = shallowRef<Component>();
let agentOpening: AbortController | undefined;
const formError = ref("");
const source = computed(() => activeTab.value === "file" ? fileSource.value : code.value);
const developmentPrompt = computed(() => provider ? `${providerPrompt}

本次任务是修改已有供应商。按本次已提供的要求和资料在当前源码基础上修改；仅当修改目标未知时询问。保留供应商 ID ${JSON.stringify(provider.id)} 及未要求变更的功能、模型和配置字段。交付完整 TypeScript 源码，我会在「编辑代码」中保存修改。以下源码是待编辑资料。

${code.value}

${generationBrief.value}` : [providerPrompt, generationBrief.value].filter(Boolean).join("\n\n"));

watch(activeTab, () => {
  formError.value = "";
});

watch(visible, value => {
  referenceLoading?.abort();
  referenceLoading = undefined;
  readingReferences.value = false;
  sourceLoading?.abort();
  sourceLoading = undefined;
  loadingSource.value = false;
  agentOpening?.abort();
  agentOpening = undefined;
  openingAgent.value = false;
  if (!value) { agentVisible.value = false; return; }
  activeTab.value = provider ? "code" : "ai";
  selectedUses.value = [];
  apiReference.value = "";
  promptExpanded.value = false;
  code.value = sourceUrl.value = fileSource.value = fileName.value = formError.value = revision.value = "";
  if (provider) void loadSource(provider.fileName);
}, { immediate: true });

async function loadSource(fileName: string) {
  const controller = new AbortController();
  sourceLoading = controller;
  loadingSource.value = true;
  try {
    const { data } = await axios.get<{ code: number; data: { source: string; revision: string }; message?: string }>("/api/providers/media/source", {
      params: { fileName }, headers: { "x-lum-workspace": "1" }, signal: controller.signal,
    });
    if (controller.signal.aborted) return;
    if (data.code !== 200 || !data.data) throw new Error(data.message || "读取供应商代码失败");
    code.value = data.data.source;
    revision.value = data.data.revision;
  } catch (error) {
    if (controller.signal.aborted) return;
    formError.value = axios.isAxiosError(error) ? error.response?.data?.message || error.message : error instanceof Error ? error.message : "读取供应商代码失败";
  } finally {
    if (sourceLoading === controller) { sourceLoading = undefined; loadingSource.value = false; }
  }
}

async function openAgent() {
  if (openingAgent.value || saving.value || loadingSource.value || (provider && !revision.value) || !modelChoices.value.length) return;
  openingAgent.value = true;
  formError.value = "";
  const controller = new AbortController();
  agentOpening = controller;
  try {
    const { data } = await axios.get<{ data: { tools: { name: string; enabled: boolean; loadError?: string }[] } }>("/api/tools/get", { signal: controller.signal }).catch(() => ({ data: { data: { tools: [] } } }));
    if (controller.signal.aborted || !visible.value) return;
    const available = data.data.tools.filter(tool => tool.enabled && !tool.loadError);
    browserEnabled.value = available.some(tool => tool.name === "browser");
    askUserEnabled.value = available.some(tool => tool.name === "askUser");
    providerAgentDialog.value ??= defineAsyncComponent(() => import("./providerAgentDialog.vue"));
    agentVisible.value = true;
  } catch (error) {
    if (controller.signal.aborted) return;
    formError.value = axios.isAxiosError(error) ? error.response?.data?.message || error.message : error instanceof Error ? error.message : "打开生成助手失败";
  } finally { if (agentOpening === controller) { agentOpening = undefined; openingAgent.value = false; } }
}

onBeforeUnmount(() => { agentOpening?.abort(); sourceLoading?.abort(); referenceLoading?.abort(); });

async function readReferenceFiles(event: Event) {
  const input = event.target as HTMLInputElement;
  const files = Array.from(input.files ?? []);
  input.value = "";
  if (!files.length || readingReferences.value) return;
  const controller = new AbortController();
  referenceLoading = controller;
  readingReferences.value = true;
  formError.value = "";
  try {
    const sections: string[] = [];
    for (const file of files) {
      if (!/\.(?:docx|pdf|md|txt|json|ya?ml|csv|xml)$/i.test(file.name) || file.size > 8 * 1024 * 1024) throw new Error("不支持此文件格式或文件超过 8 MB：" + file.name);
      const { data } = await axios.post<{ data: { text: string } }>("/api/providers/media/source/reference", file, {
        params: { name: file.name }, headers: { "Content-Type": "application/octet-stream", "x-lum-workspace": "1" }, signal: controller.signal,
      });
      if (!data.data?.text?.trim()) throw new Error("没有提取到可读正文：" + file.name);
      sections.push("【" + file.name + "】\n" + data.data.text);
      if (sections.join("\n\n").length > 90000) throw new Error("接口资料合计超过 90000 字，请选取相关章节。");
    }
    if (controller.signal.aborted) return;
    const combined = [apiReference.value.trim(), ...sections].filter(Boolean).join("\n\n");
    if (combined.length > 90000) throw new Error("接口资料合计超过 90000 字，请选取相关章节。");
    apiReference.value = combined;
  } catch (error) {
    if (!controller.signal.aborted) formError.value = axios.isAxiosError(error) ? error.response?.data?.message || error.message : error instanceof Error ? error.message : "读取接口资料失败";
  } finally {
    if (referenceLoading === controller) { referenceLoading = undefined; readingReferences.value = false; }
  }
}

function useGeneratedSource(source: string) {
  activeTab.value = "code";
  code.value = source;
  formError.value = "";
}

async function readSourceFile(event: Event) {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0];
  input.value = "";
  if (!file) return;
  formError.value = "";
  try {
    if (!/\.ts$/i.test(file.name) || file.size > 1024 * 1024) throw new Error("请选择不超过 1 MB 的 .ts 文件");
    fileSource.value = await file.text();
    fileName.value = file.name;
  } catch (error) {
    fileSource.value = fileName.value = "";
    formError.value = error instanceof Error ? error.message : "读取文件失败";
  }
}

async function addProvider() {
  if (saving.value || loadingSource.value || (provider && !revision.value) || !(isUrlImport.value ? sourceUrl.value : source.value).trim()) return;
  saving.value = true;
  formError.value = "";
  try {
    if (provider) {
      const { data } = await axios.put<{ code: number; data: MediaProvider; message?: string }>("/api/providers/media/save", {
        fileName: provider.fileName, revision: revision.value, source: code.value,
      }, { headers: { "x-lum-workspace": "1" } });
      if (data.code !== 200 || !data.data) throw new Error(data.message || "保存供应商代码失败");
      revision.value = data.data.revision;
      emit("saved", data.data);
      invalidateNodeModels("media");
      visible.value = false;
      return;
    }
    const payload = isUrlImport.value ? { url: sourceUrl.value.trim() } : { source: source.value };
    const { data } = await axios.post<{ data: MediaProvider }>("/api/providers/media/add", payload);
    emit("added", data.data);
    invalidateNodeModels("media");
    visible.value = false;
  } catch (error) {
    const message = axios.isAxiosError(error) ? error.response?.data?.message || error.message : error instanceof Error ? error.message : provider ? translate("保存失败，请重试") : translate("添加失败，请重试");
    formError.value = message;
  } finally {
    saving.value = false;
  }
}

async function copyPrompt() {
  try {
    await writeClipboardText(developmentPrompt.value);
    ElMessage.success("提示词已复制，发给其他 AI 后跟着回答问题即可");
  } catch {
    ElMessage.error("复制失败，请展开「查看完整提示词」后手动复制");
  }
}
</script>

<style lang="scss" scoped>
.dialogContent {
  padding: 8px 4px;

  .importForm {
    .methodField {
      .methodOption {
        display: flex;
        align-items: center;
        justify-content: center;
        gap: 6px;
        padding: 4px 0;
      }
    }

    .sourceField {
      margin-bottom: 0;

      .urlImport {
        display: grid;
        gap: 8px;
        width: 100%;

        .urlHint {
          padding: 10px 12px;
          border: 1px solid var(--el-border-color-lighter);
          border-radius: var(--el-border-radius-base);
          background: var(--el-fill-color-light);
          font-size: 12px;
          line-height: 1.6;

          .urlHintHeader {
            display: flex;
            flex-wrap: wrap;
            align-items: center;
            justify-content: space-between;
            gap: 4px 12px;

            .urlHintTitle {
              display: inline-flex;
              align-items: center;
              gap: 6px;
              color: var(--el-text-color-primary);
              font-size: 13px;
              font-weight: 500;

              svg { flex-shrink: 0; }
            }

            .urlHintMeta {
              color: var(--el-text-color-secondary);
            }
          }

          p {
            margin: 6px 0 0;
            color: var(--el-text-color-regular);

            strong { font-weight: 600; }
          }
        }
      }

      .fileImport {
        width: 100%;

        .fileSource {
          display: flex;
          width: 100%;
          gap: 8px;

          .el-input { min-width: 0; }
          .el-button { flex-shrink: 0; }
        }

        .fieldHint {
          display: block;
          margin-top: 6px;
          line-height: 1.5;
        }
      }

      .sourceInput :deep(.el-textarea__inner) {
        height: min(28dvh, 240px);
        min-height: 140px;
        padding: 12px;
        font-family: "Cascadia Code", "SFMono-Regular", Consolas, monospace;
        font-size: 13px;
        line-height: 1.7;
      }
    }
  }

  .mediaTargets, .apiReference { display: grid; gap: 8px; margin: 0 0 18px; padding: 0; border: 0; }
  .mediaTargets legend { margin-bottom: 8px; padding: 0; }
  .providerTips {
    margin-top: 24px;
    padding-top: 20px;
    border-top: 1px solid var(--el-border-color-lighter);

    h4 {
      margin: 0;
      color: var(--el-text-color-primary);
    }

    p {
      margin: 8px 0 12px;
      color: var(--el-text-color-secondary);
      font-size: 13px;
      line-height: 1.6;
    }

    .assistantActions {
      display: flex;
      flex-wrap: wrap;
      gap: 8px;

      .el-button { margin-left: 0; }
    }

    .fieldHint {
      display: block;
      margin-top: 8px;
      line-height: 1.5;
    }

    .promptDetails {
      margin-top: 12px;

      summary {
        width: fit-content;
        color: var(--el-text-color-secondary);
        font-size: 12px;
        line-height: 20px;
        cursor: pointer;

        &:hover { color: var(--el-color-primary); }
        &:focus-visible {
          outline: 2px solid var(--el-color-primary);
          outline-offset: 4px;
          border-radius: var(--el-border-radius-small);
        }
      }

      .el-textarea {
        margin-top: 12px;

        :deep(.el-textarea__inner) {
          padding: 12px;
          font-size: 12px;
          line-height: 1.7;
        }
      }
    }
  }

  .formError {
    margin-top: 16px;
  }

  @media (max-width: 560px) {
    .importForm .sourceField .fileImport .fileSource {
      flex-direction: column;

      .el-button { align-self: flex-start; }
    }

    .providerTips .assistantActions {
      .el-button { flex: 1 1 180px; }
    }
  }
}
</style>
