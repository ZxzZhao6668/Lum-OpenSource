<template>
  <el-dialog v-model="open" title="A7W 算力集市" width="min(790px, calc(100vw - 24px))" top="min(6vh, 48px)"
    appendToBody destroyOnClose :closeOnClickModal="!changingKey" :closeOnPressEscape="!changingKey" :showClose="!changingKey">
    <div class="accountPanel">
      <header class="accountHeader">
        <div>
          <strong>账号与用量</strong>
          <p>{{ bound ? translate("已绑定 API Key") : translate("尚未绑定 API Key") }}</p>
          <p v-if="bound && upscaleReady">Topaz 视频超分已启用</p>
        </div>
        <div class="accountActions">
          <el-button :icon="IconUserCircle" text @click="portalOpen = true">登录 / 注册 A7W</el-button>
          <el-button v-if="bound" :icon="IconRefresh" :disabled="busy || changingKey" @click="refresh">刷新当前页</el-button>
          <el-button v-if="bound && !upscaleReady" :disabled="changingKey" :loading="installing" @click="installUpscale">启用 Topaz 视频超分</el-button>
          <el-popconfirm v-if="bound" title="从 Lum 解除此 API Key 的绑定？" confirmButtonText="解除绑定" cancelButtonText="取消" @confirm="changeKey('')">
            <template #reference><el-button text type="danger" :disabled="changingKey || installing">解除绑定</el-button></template>
          </el-popconfirm>
        </div>
      </header>
      <form class="keyForm" @submit.prevent="keyDraft.trim() && changeKey(keyDraft)">
        <label for="a7wAccountKey">API Key</label>
        <el-input id="a7wAccountKey" v-model="keyDraft" type="password" autocomplete="new-password" :maxlength="1024"
          :placeholder="bound ? translate('输入新的 API Key') : translate('粘贴在 A7W 创建的 API Key')" :disabled="changingKey || installing" />
        <el-button type="primary" nativeType="submit" :disabled="!keyDraft.trim() || installing" :loading="changingKey">{{ bound ? translate("更换") : translate("验证并绑定") }}</el-button>
      </form>
      <p v-if="!bound" class="accountHint">在 A7W 用户中心登录或注册，再到「API 密钥」创建凭证并返回绑定。</p>
      <p v-if="bindingError" class="accountError" role="alert">{{ bindingError }}</p>
      <p v-if="installError" class="accountError" role="alert">{{ installError }}</p>

      <el-tabs v-if="bound" v-model="tab" class="accountTabs">
        <el-tab-pane name="overview" label="总览">
          <dl v-if="summary" class="metrics">
            <div v-for="metric in summary" :key="metric.label">
              <dt>{{ metric.label }}</dt>
              <dd>{{ metric.value }} <small v-if="metric.unit && metric.value !== '—'">{{ metric.unit }}</small></dd>
            </div>
          </dl>
        </el-tab-pane>
        <el-tab-pane name="usage" label="用量" lazy>
          <form class="usageFilters" @submit.prevent="refresh">
            <label>统计范围
              <select v-model="usageDays" :disabled="busy">
                <option value="1">最近 1 天</option>
                <option value="7">最近 7 天</option>
                <option value="30">最近 30 天</option>
              </select>
            </label>
            <el-button nativeType="submit" :loading="busy">查询用量</el-button>
          </form>
          <template v-if="usage">
            <p class="accountHint">{{ translate("最近 {days} 天", { days: usage.days }) }}</p>
            <dl class="metrics">
              <div v-for="metric in usageMetrics" :key="metric.label">
                <dt>{{ metric.label }}</dt>
                <dd>{{ metric.value }}</dd>
              </div>
            </dl>
          </template>
        </el-tab-pane>
        <el-tab-pane name="models" label="模型列表" lazy>
          <el-input v-model="modelSearch" clearable :prefixIcon="IconSearch" placeholder="搜索模型 ID 或渠道" aria-label="搜索模型 ID 或渠道" />
          <div v-if="filteredModels.length" class="modelTable">
            <table>
              <thead><tr><th scope="col">模型 ID</th><th scope="col">渠道</th><th scope="col">点数报价</th></tr></thead>
              <tbody>
                <tr v-for="model in visibleModels" :key="model.id">
                  <th scope="row">{{ model.id }}</th>
                  <td>{{ model.channel || "—" }}</td>
                  <td>
                    <span v-if="prices.has(model.id)">{{ formatPrice(model.id) }}</span>
                    <el-button v-else text size="small" :disabled="!!priceLoading" :loading="priceLoading === model.id" @click="readPrice(model.id)">查看价格</el-button>
                  </td>
                </tr>
              </tbody>
            </table>
            <el-pagination v-if="filteredModels.length > pageSize" v-model:currentPage="modelPage" small layout="prev, pager, next"
              :pageSize="pageSize" :total="filteredModels.length" :pagerCount="5" />
          </div>
          <p v-else-if="modelsLoaded && !busy" class="accountHint">{{ modelSearch.trim() ? translate("未找到匹配的模型") : translate("A7W 未返回可用模型") }}</p>
          <p v-if="priceError" class="accountError" role="alert">{{ priceError }}</p>
        </el-tab-pane>
        <el-tab-pane name="task" label="复查任务" lazy>
          <p class="accountHint">输入 A7W 任务 ID，可重新查看状态和结果。</p>
          <form class="taskForm" @submit.prevent="refresh">
            <el-input v-model="taskId" aria-label="A7W 任务 ID" placeholder="粘贴原任务 ID" :maxlength="128" :disabled="busy" @input="task = null" />
            <el-button nativeType="submit" :disabled="!taskId.trim()" :loading="busy">查询原任务</el-button>
          </form>
          <dl v-if="task" class="taskDetails">
            <dt>任务 ID</dt><dd>{{ task.taskId }}</dd>
            <dt>模型</dt><dd>{{ task.model || "—" }}</dd>
            <dt>状态</dt><dd>{{ taskStatus(task.status) }}</dd>
            <dt v-if="task.createdAt">创建时间</dt><dd v-if="task.createdAt">{{ task.createdAt }}</dd>
            <dt v-if="task.completedAt">完成时间</dt><dd v-if="task.completedAt">{{ task.completedAt }}</dd>
            <dt v-if="task.points !== null">消耗点数</dt><dd v-if="task.points !== null">{{ number(task.points) }}</dd>
          </dl>
          <el-link v-if="resultUrl" :href="resultUrl" target="_blank" rel="noopener noreferrer" type="primary">打开结果视频</el-link>
        </el-tab-pane>
      </el-tabs>
      <p v-if="busy" class="accountHint" role="status">正在从 A7W 读取数据…</p>
      <p v-if="error" class="accountError" role="alert">{{ error }}</p>
    </div>
  </el-dialog>
  <el-dialog v-model="portalOpen" title="A7W 用户中心" class="a7wPortal" width="min(1100px, calc(100vw - 24px))"
    top="min(4vh, 32px)" appendToBody :closeOnClickModal="false">
    <iframe src="https://api.a7w.cn/user-center.html" :title="translate('A7W 官方登录与注册')" class="a7wPortalFrame"
      sandbox="allow-forms allow-scripts allow-same-origin allow-modals" referrerpolicy="no-referrer" />
  </el-dialog>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from "vue";
import { IconExternalLink, IconRefresh, IconSearch, IconUserCircle } from "@tabler/icons-vue";
import { translate } from "@lum/i18n/vue";
import { ElMessage } from "element-plus";
import { invalidateNodeModels } from "@lum/nodes-scaffold/nodeAi";
import http from "@/lib/http";
import { saveSettings, settings } from "@/stores/settings";

type Tab = "overview" | "usage" | "models" | "task";
type Usage = { days: number; calls: number; chargedPoints: number; refundedPoints: number; netPoints: number };
type Overview = { bound: boolean; balance: number | null; usage: Usage | null; usageUnavailable: boolean };
type Model = { id: string; channel: string };
type Task = {
  taskId: string; model: string; status: "pending" | "processing" | "completed" | "failed" | "cancelled";
  createdAt: string | null; completedAt: string | null; points: number | null; videoUrl: string | null;
};

const props = defineProps<{ upscaleInstalled: boolean }>();
const emit = defineEmits<{ installed: [] }>();
const open = defineModel<boolean>({ required: true });
const portalOpen = ref(false);
const tab = ref<Tab>("overview");
const keyDraft = ref("");
const changingKey = ref(false);
const installing = ref(false);
const installed = ref(false);
const installError = ref("");
const upscaleReady = computed(() => props.upscaleInstalled || installed.value);
const bindingError = ref("");
const busy = ref(false);
const error = ref("");
const priceError = ref("");
const priceLoading = ref("");
const overview = ref<Overview | null>(null);
const usage = ref<Usage | null>(null);
const models = ref<Model[]>([]);
const modelsLoaded = ref(false);
const prices = ref(new Map<string, number | null>());
const modelSearch = ref("");
const modelPage = ref(1);
const pageSize = 12;
const taskId = ref("");
const task = ref<Task | null>(null);
const usageDays = ref<"1" | "7" | "30">("7");
const endpoint = "/api/providers/media/a7wAccount";
const formatNumber = new Intl.NumberFormat(undefined, { maximumFractionDigits: 6 });
let pending: AbortController | undefined;
let pendingPrice: AbortController | undefined;
let pendingVerification: AbortController | undefined;
let pendingInstall: AbortController | undefined;

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
}

function storedKey(current: Record<string, unknown>) {
  const key = record(record(current.mediaProviderConfigs).a7w).apiKey;
  return typeof key === "string" ? key.trim() : "";
}

const bound = computed(() => !!storedKey(settings.value));
const summary = computed(() => overview.value ? [
  { label: translate("可用点数"), value: number(overview.value.balance) },
  { label: translate("近 1 天调用"), value: number(overview.value.usage?.calls), unit: translate("次") },
  { label: translate("近 1 天净消耗"), value: number(overview.value.usage?.netPoints), unit: translate("点") },
] : null);
const usageMetrics = computed(() => usage.value ? [
  { label: translate("总调用"), value: number(usage.value.calls) },
  { label: translate("扣除点数"), value: number(usage.value.chargedPoints) },
  { label: translate("退回点数"), value: number(usage.value.refundedPoints) },
  { label: translate("净消耗点数"), value: number(usage.value.netPoints) },
] : []);
const filteredModels = computed(() => {
  const query = modelSearch.value.trim().toLowerCase();
  return models.value.filter(model => model.id.toLowerCase().includes(query) || model.channel.toLowerCase().includes(query));
});
const visibleModels = computed(() => filteredModels.value.slice((modelPage.value - 1) * pageSize, modelPage.value * pageSize));
const resultUrl = computed(() => {
  if (task.value?.status !== "completed" || !task.value.videoUrl) return "";
  const url = URL.parse(task.value.videoUrl);
  return url?.protocol === "https:" && !url.username && !url.password ? url.href : "";
});

function number(value: number | null | undefined) {
  return value == null ? "—" : formatNumber.format(value);
}

function formatPrice(id: string) {
  const price = prices.value.get(id);
  return price == null ? translate("暂无点数报价") : translate("{price} 点", { price: number(price) });
}

function taskStatus(status: Task["status"]) {
  switch (status) {
    case "pending": return translate("排队中");
    case "processing": return translate("处理中");
    case "completed": return translate("已完成");
    case "failed": return translate("失败");
    case "cancelled": return translate("已取消");
  }
}

function message(cause: unknown, fallback: string) {
  return cause instanceof Error && cause.message ? cause.message : fallback;
}

function cancelReads() {
  pending?.abort();
  pending = undefined;
  pendingPrice?.abort();
  pendingPrice = undefined;
  busy.value = false;
  priceLoading.value = "";
}

function resetData() {
  cancelReads();
  overview.value = null;
  usage.value = null;
  models.value = [];
  modelsLoaded.value = false;
  prices.value.clear();
  task.value = null;
  taskId.value = "";
  error.value = "";
  priceError.value = "";
}

watch(modelSearch, () => { modelPage.value = 1; });
watch([open, () => storedKey(settings.value)], ([visible]) => {
  resetData();
  if (!visible) {
    pendingVerification?.abort();
    keyDraft.value = "";
    bindingError.value = "";
    tab.value = "overview";
  } else void refresh();
}, { immediate: true });
watch(tab, () => {
  cancelReads();
  error.value = "";
  if (open.value && tab.value !== "task") void refresh();
});
onBeforeUnmount(() => {
  cancelReads();
  pendingVerification?.abort();
  pendingInstall?.abort();
});

async function installUpscale() {
  if (!open.value || !bound.value || changingKey.value || installing.value) return;
  installing.value = true;
  installError.value = "";
  const controller = new AbortController();
  pendingInstall = controller;
  try {
    await http<{ installed: boolean }>({ method: "POST", url: "/api/providers/media/a7wInstall", signal: controller.signal });
    if (controller.signal.aborted) return;
    installed.value = true;
    invalidateNodeModels("media");
    emit("installed");
    ElMessage.success(translate("可以在画布的视频超分面板选择 A7W · Topaz"));
  } catch (cause) {
    if (!controller.signal.aborted) installError.value = message(cause, translate("启用视频超分失败"));
  } finally {
    if (pendingInstall === controller) pendingInstall = undefined;
    installing.value = false;
  }
}

async function changeKey(value: string) {
  if (!open.value || changingKey.value || installing.value || (value && !value.trim())) return;
  const key = value.trim();
  const previous = storedKey(settings.value);
  if (!key && !previous) return;
  changingKey.value = true;
  bindingError.value = "";
  const controller = new AbortController();
  pendingVerification = controller;
  try {
    if (key) await http<{ balance: number }>({ method: "POST", url: endpoint + "Verify", data: { apiKey: key }, signal: controller.signal });
    if (controller.signal.aborted || !open.value) return;
    const saved = await saveSettings(current => {
      if (controller.signal.aborted || storedKey(current) !== previous) return;
      const configs = { ...record(current.mediaProviderConfigs) };
      const a7w = { ...record(configs.a7w) };
      if (key) a7w.apiKey = key;
      else delete a7w.apiKey;
      if (Object.keys(a7w).length) configs.a7w = a7w;
      else delete configs.a7w;
      return { mediaProviderConfigs: configs };
    });
    if (!saved) throw new Error(translate("凭证已发生变化，请重试"));
    invalidateNodeModels("media");
    keyDraft.value = "";
    if (key === previous) void refresh();
  } catch (cause) {
    if (!controller.signal.aborted) bindingError.value = message(cause, translate("API Key 更新失败"));
  } finally {
    if (pendingVerification === controller) pendingVerification = undefined;
    changingKey.value = false;
  }
}

async function refresh() {
  if (!open.value || !bound.value) return;
  const target = tab.value;
  const id = taskId.value.trim();
  if (target === "task" && !/^[A-Za-z0-9_-]{1,128}$/.test(id)) {
    if (id) error.value = translate("请输入有效的 A7W 任务 ID");
    return;
  }
  pending?.abort();
  const controller = new AbortController();
  pending = controller;
  busy.value = true;
  error.value = "";
  if (target === "task") task.value = null;
  try {
    const get = <T,>(params: Record<string, string>) => http<T>({ method: "GET", url: endpoint, params, signal: controller.signal });
    if (target === "models") {
      const result = await get<{ bound: boolean; models: Model[] }>({ view: "models" });
      if (!controller.signal.aborted) {
        models.value = result.models;
        modelsLoaded.value = true;
        modelPage.value = 1;
      }
    } else if (target === "task") {
      const result = await get<Task>({ view: "task", taskId: id });
      if (!controller.signal.aborted) task.value = result;
    } else {
      const days = target === "overview" ? "1" : usageDays.value;
      const result = await get<Overview>({ view: "overview", days });
      if (controller.signal.aborted) return;
      if (target === "overview") overview.value = result;
      else usage.value = result.usage;
      if (result.usageUnavailable) error.value = translate("暂时无法读取 A7W 用量，请稍后刷新");
    }
  } catch (cause) {
    if (!controller.signal.aborted) error.value = message(cause, translate("读取 A7W 数据失败"));
  } finally {
    if (pending === controller) {
      pending = undefined;
      busy.value = false;
    }
  }
}

async function readPrice(id: string) {
  if (!open.value || !bound.value || priceLoading.value) return;
  const controller = new AbortController();
  pendingPrice = controller;
  priceLoading.value = id;
  priceError.value = "";
  try {
    const result = await http<{ modelId: string; points: number | null }>({
      method: "GET", url: endpoint, params: { view: "price", modelId: id }, signal: controller.signal,
    });
    if (!controller.signal.aborted) prices.value.set(id, result.points);
  } catch (cause) {
    if (!controller.signal.aborted) priceError.value = message(cause, translate("读取模型价格失败"));
  } finally {
    if (pendingPrice === controller) {
      pendingPrice = undefined;
      priceLoading.value = "";
    }
  }
}
</script>

<style scoped lang="scss">
.a7wPortalFrame {
  display: block;
  width: 100%;
  height: min(75dvh, 760px);
  border: 1px solid var(--el-border-color);
  border-radius: var(--el-border-radius-base);
  background: #fff;
}

.accountPanel {
  color: var(--el-text-color-primary);

  .accountHeader {
    display: flex;
    flex-wrap: wrap;
    justify-content: space-between;
    align-items: center;
    gap: 12px;
    padding: 16px;
    border: 1px solid var(--el-border-color-light);
    border-radius: var(--el-border-radius-base);
    background: var(--el-fill-color-light);

    strong { font-size: 16px; }
    p { margin: 4px 0 0; color: var(--el-text-color-secondary); }
  }

  .accountActions { display: flex; flex-wrap: wrap; gap: 8px; }
  .accountActions :deep(.el-button + .el-button) { margin-left: 0; }

  .keyForm {
    display: grid;
    grid-template-columns: max-content minmax(0, 1fr) max-content;
    gap: 10px;
    align-items: center;
    margin-top: 14px;
  }

  .accountHint { margin: 10px 0; color: var(--el-text-color-secondary); line-height: 1.55; }
  .accountError { margin: 10px 0; color: var(--el-color-danger); line-height: 1.55; }
  .accountTabs { margin-top: 18px; }

  .metrics {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(145px, 1fr));
    gap: 10px;
    margin: 8px 0 0;

    > div {
      padding: 12px 14px;
      border: 1px solid var(--el-border-color-light);
      border-radius: var(--el-border-radius-base);
      background: var(--el-fill-color-blank);
    }
    dt { color: var(--el-text-color-secondary); }
    dd { margin: 5px 0 0; font-size: 21px; font-weight: 600; font-variant-numeric: tabular-nums; overflow-wrap: anywhere; }
    small { color: var(--el-text-color-secondary); font-size: 12px; font-weight: 400; }
  }

  .usageFilters {
    display: flex;
    flex-wrap: wrap;
    align-items: end;
    gap: 10px;

    label { display: grid; gap: 5px; }
    select {
      box-sizing: border-box;
      min-width: 0;
      min-height: 32px;
      padding: 4px 8px;
      color: var(--el-text-color-primary);
      background: var(--el-fill-color-blank);
      border: 1px solid var(--el-border-color);
      border-radius: var(--el-border-radius-base);
      font: inherit;
    }
  }

  .modelTable {
    margin-top: 8px;
    overflow-x: auto;

    table { width: 100%; border-collapse: collapse; text-align: left; }
    th, td { padding: 8px; border-bottom: 1px solid var(--el-border-color-lighter); overflow-wrap: anywhere; }
    th[scope="row"] { font-weight: 500; }
    :deep(.el-pagination) { justify-content: center; margin-top: 8px; }
  }

  .taskForm { display: grid; grid-template-columns: minmax(0, 1fr) max-content; gap: 10px; }
  .taskDetails {
    display: grid;
    grid-template-columns: max-content minmax(0, 1fr);
    gap: 8px 16px;
    margin: 14px 0;

    dt { color: var(--el-text-color-secondary); }
    dd { margin: 0; overflow-wrap: anywhere; }
  }

  @media (max-width: 520px) {
    .keyForm > label { grid-column: 1 / -1; }
    .keyForm { grid-template-columns: minmax(0, 1fr) max-content; }
    .metrics { grid-template-columns: repeat(auto-fit, minmax(115px, 1fr)); }
  }
}
</style>
