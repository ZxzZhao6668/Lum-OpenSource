<template>
  <div class="modelPanel">
    <p>Lum 自动管理 Chinese-CLIP 的本地模型文件，无需填写路径或 API 密钥。首次下载完成的版本将成为默认模型。</p>
    <div class="modelHeading">
      <strong>默认模型：{{ loaded ? defaultLabel || "未设置" : "正在读取" }}</strong>
      <el-button :disabled="!!pending" @click="request('status')">刷新状态</el-button>
    </div>
    <div v-if="runtime" class="runtimeStatus">
      <div class="modelHeading">
        <span>本地推理组件 · {{ runtimeLabels[runtime.status] }}</span>
        <el-button v-if="runtime.status === 'failed' || (runtime.status === 'available' && defaultId)" :disabled="!!pending" @click="request('prepare')">{{ runtime.status === 'failed' ? '重试配置' : '配置推理组件' }}</el-button>
      </div>
      <p v-if="runtime.error" class="failure" role="alert">{{ runtime.error }}</p>
      <p v-if="defaultId && runtime.status === 'ready'">在画布节点搜索中选择「语义」，输入描述即可查找当前画布上的图片和拉片关键帧。</p>
    </div>
    <el-alert v-if="errorText" :title="errorText" type="error" :closable="false" showIcon />
    <el-card v-for="model in models" :key="model.id" shadow="never">
      <div class="modelHeading">
        <strong>{{ model.label }}</strong>
        <el-tag :type="model.status === 'installed' ? 'success' : model.status === 'failed' ? 'danger' : 'info'">{{ labels[model.status] }}</el-tag>
      </div>
      <p>文件大小 {{ size(model.bytes) }}</p>
      <template v-if="model.status === 'downloading'">
        <el-progress :percentage="Math.min(100, Math.floor(100 * model.receivedBytes / (model.bytes || 1)))" />
        <p>已下载 {{ size(model.receivedBytes) }} / {{ size(model.bytes) }}</p>
      </template>
      <p v-if="model.status === 'failed' && model.error" class="failure" role="alert">{{ model.error }}</p>
      <el-button v-if="model.status === 'downloading'" :disabled="!!pending" @click="request('cancel', model.id)">取消下载</el-button>
      <el-button v-else-if="model.status !== 'installed'" type="primary" :disabled="!!pending" @click="request('download', model.id)">{{ model.status === 'failed' ? '重试下载' : '下载模型' }}</el-button>
      <el-button v-else-if="model.id !== defaultId" :disabled="!!pending" @click="request('select', model.id)">设为默认</el-button>
    </el-card>
  </div>
</template>

<script setup lang="ts">
import { computed, onScopeDispose, ref, watch } from "vue";
import axios from "axios";

type Status = "available" | "downloading" | "installed" | "failed";
interface Model { id: string; label: string; bytes: number; receivedBytes: number; status: Status; error?: string }
interface RuntimeState { status: "available" | "preparing" | "ready" | "failed"; error?: string }
interface ResponseBody { code: number; message?: string; data: { models: Model[]; defaultModelId: string | null; runtime: RuntimeState } }

const props = defineProps<{ visible: boolean }>();
const labels: Record<Status, string> = { available: "未安装", downloading: "下载中", installed: "已安装", failed: "下载失败" };
const runtimeLabels = { available: "尚未配置", preparing: "正在配置", ready: "已就绪", failed: "配置失败" };
const runtime = ref<RuntimeState>();
const models = ref<Model[]>([]);
const defaultId = ref<string | null>(null);
const defaultLabel = computed(() => models.value.find(model => model.id === defaultId.value)?.label);
const loaded = ref(false);
const errorText = ref("");
const pending = ref("");
let active: AbortController | undefined;
let timer: ReturnType<typeof setTimeout> | undefined;

function size(bytes: number) {
  if (bytes >= 1024 ** 3) return (bytes / 1024 ** 3).toFixed(2) + " GiB";
  return (bytes / 1024 ** 2).toFixed(1) + " MiB";
}

function stop() {
  clearTimeout(timer);
  active?.abort();
  active = undefined;
  pending.value = "";
}

async function request(action: "status" | "download" | "cancel" | "select" | "prepare", id?: string) {
  if (!props.visible || pending.value) return;
  stop();
  const controller = new AbortController();
  active = controller;
  pending.value = action === "status" ? "" : action;
  const options = { signal: controller.signal, headers: { "x-lum-workspace": "1" }, timeout: 20000 };
  try {
    const { data } = action === "status" ? await axios.get<ResponseBody>("/api/chineseClip/status", options)
      : await axios.post<ResponseBody>(`/api/chineseClip/${action}`, { id }, options);
    if (controller.signal.aborted) return;
    if (data.code !== 200 || !Array.isArray(data.data?.models)) throw new Error(data.message || "模型状态读取失败");
    models.value = data.data.models;
    runtime.value = data.data.runtime;
    defaultId.value = data.data.defaultModelId;
    loaded.value = true;
    errorText.value = "";
  } catch (error) {
    if (controller.signal.aborted) return;
    errorText.value = axios.isAxiosError(error) ? error.response?.data?.message || error.message : error instanceof Error ? error.message : "模型操作失败";
  } finally {
    if (active === controller) {
      pending.value = "";
      if (runtime.value?.status === "preparing" || models.value.some(model => model.status === "downloading")) timer = setTimeout(() => request("status"), 1200);
    }
  }
}

watch(() => props.visible, visible => { if (visible) void request("status"); else stop(); }, { immediate: true });
onScopeDispose(stop);
</script>

<style scoped lang="scss">
.modelPanel {
  display: grid;
  gap: 12px;
  p { margin: 4px 0 12px; line-height: 1.6; color: var(--el-text-color-regular); }
  .modelHeading { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 8px; }
  .failure { color: var(--el-color-danger); }
}
</style>
