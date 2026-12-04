<template>
  <section class="clientSubscriptions" aria-label="客户端订阅">
    <div class="sectionHeader">
      <h3>客户端订阅</h3>
      <el-button text :icon="IconRefresh" :loading="loading" :disabled="!!pendingClient || loggingIn" @click="refresh">重新检测</el-button>
    </div>
    <p class="sectionHint">连接这台电脑上的个人账号，启用后即可在画布中选择对应模型。额度由各客户端的账号方案决定。</p>
    <el-alert v-if="statusError" type="error" :title="statusError" :closable="false" showIcon />
    <div v-else-if="loading && !clients.length" class="sectionHint" role="status">正在检测本机客户端…</div>
    <ul v-else class="clientList" :aria-busy="loading">
      <li v-for="client in clients" :key="client.id">
        <div class="clientHeader">
          <div class="clientName">
            <strong>{{ client.label }}</strong>
            <span>{{ client.installed === null ? '暂无订阅连接' : !client.installed ? '未检测到客户端' : client.authenticated === true ? '已登录' : client.authenticated === false ? '未登录' : '已检测到客户端 · 登录状态未知' }}</span>
          </div>
          <label v-if="client.id === 'chatgpt' || (client.id === 'gemini' && (client.chat || client.image || client.enabled))" class="clientToggle">
            <span>{{ pendingClient === client.id ? "更新中" : client.enabled ? "已启用" : "已停用" }}</span>
            <el-switch :modelValue="client.enabled" :loading="pendingClient === client.id" :disabled="loading || loggingIn || !!pendingClient || (!client.enabled && (!client.installed || client.authenticated !== true || !(client.chat || client.image)))"
              :aria-label="`启用 ${client.label} 客户端订阅`" @change="setEnabled(client.id, $event === true)" />
          </label>
        </div>
        <p v-if="pendingClient === client.id || loading" class="clientDetail" role="status">正在核对订阅状态…</p>
        <template v-else>
          <div v-if="client.chat || client.image" class="capabilities">
            <el-tag v-if="client.chat" size="small" type="info" effect="plain">文本对话</el-tag>
            <el-tag v-if="client.image" size="small" type="info" effect="plain">{{ client.id === 'gemini' ? '尝试生图（依账号权限）' : '图片生成' }}</el-tag>
          </div>
          <p v-if="client.detail" class="clientDetail">{{ client.detail }}</p>
        </template>
        <template v-if="client.id === 'gemini'">
          <p class="clientDetail">Google 的 AI Credit Overages 若设为 Always，套餐用尽后可扣额外积分。请在官方客户端选择 Never。Lum 也会为每次对话请求关闭额外积分。</p>
          <el-space wrap>
            <el-button v-if="client.installed === false && client.canInstall" :loading="installBusy" :disabled="loading" size="small" type="primary" plain @click="install">安装 Google 连接工具（约 239 MiB）</el-button>
            <el-button v-if="!client.installed" tag="a" href="https://antigravity.google/docs/getting-started?tab=cli" target="_blank" rel="noopener noreferrer" size="small" text type="primary">Google 官方下载与安装</el-button>
            <el-button v-else-if="!client.chat" :loading="loggingIn" :disabled="loading || !!pendingClient" size="small" type="primary" plain @click="login">用个人 Google 账户登录</el-button>
            <el-button tag="a" href="https://antigravity.google/docs/plans" target="_blank" rel="noopener noreferrer" size="small" text>Google 订阅额度说明</el-button>
          </el-space>
          <div v-if="client.installed === false && installation?.state === 'downloading'" class="installProgress" role="status">
            <el-progress :percentage="Math.min(100, Math.floor(installation.received * 100 / installation.total))" />
            <p class="clientDetail">正在下载并校验 Google 官方程序。关闭设置后，下载会在 Lum 运行期间继续。</p>
          </div>
          <el-alert v-if="client.installed === false && installation?.state === 'failed'" :title="installation.message || '安装失败，请重试'" type="error" :closable="false" showIcon />
          <p v-if="loggingIn" class="clientDetail" role="status">请在 Google 打开的官方登录页面完成授权。</p>
          <p v-if="client.installed && !client.chat && !loggingIn" class="clientDetail">也可在本机终端运行 agy，选择个人 Google 账户登录，然后点“重新检测”。</p>
        </template>
        <el-button v-if="client.id === 'doubao'" tag="a" href="https://open.doubao.com/document/store-app-development" target="_blank" rel="noopener noreferrer" size="small" text>豆包官方接入说明</el-button>
      </li>
    </ul>
    <el-alert v-if="actionError" type="error" :title="actionError" :closable="false" showIcon />
  </section>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from "vue";
import axios from "axios";
import { IconRefresh } from "@tabler/icons-vue";
import { translate } from "@lum/i18n/vue";
import { refreshMcpModels } from "@/stores/settings";

type Client = {
  id: "chatgpt" | "gemini" | "doubao"; label: string; installed: boolean | null; authenticated: boolean | null;
  chat: boolean; image: boolean; enabled: boolean; detail: string; canInstall?: boolean;
};
type InstallState = { state: "idle" | "downloading" | "ready" | "failed"; total: number; received: number; message?: string };
const clients = ref<Client[]>([]);
const loading = ref(false);
const pendingClient = ref<Client["id"]>();
const loggingIn = ref(false);
const installation = ref<InstallState>();
const startingInstall = ref(false);
const installBusy = computed(() => startingInstall.value || installation.value?.state === "downloading");
let installTimer: ReturnType<typeof setTimeout>;
let installRequest = 0;
const statusError = ref("");
const actionError = ref("");
const controller = new AbortController();
const headers = { "x-lum-workspace": "1" };
onBeforeUnmount(() => { clearTimeout(installTimer); controller.abort(); });
onMounted(refresh);

function errorMessage(error: unknown) {
  return axios.isAxiosError<{ message?: string }>(error) ? error.response?.data?.message || error.message : error instanceof Error ? error.message : translate("操作失败");
}

async function refresh() {
  if (loading.value || controller.signal.aborted) return;
  loading.value = true;
  statusError.value = "";
  try {
    const { data } = await axios.post<{ code: number; data: { clients: Client[] }; message?: string }>(
      "/api/mcp/subscriptions/status", {}, { headers, signal: controller.signal },
    );
    if (data.code !== 200 || !Array.isArray(data.data?.clients)) throw new Error(data.message || "读取客户端订阅状态失败");
    clients.value = data.data.clients;
    if (clients.value.some(client => client.id === "gemini" && client.canInstall && client.installed === false)) await readInstallStatus();
  } catch (error) {
    if (!controller.signal.aborted) statusError.value = axios.isAxiosError(error) && error.response?.status === 404
      ? translate("画布服务仍在运行旧版本。请先保存当前工作，关闭并重新启动 Lum，再点“重新检测”。")
      : errorMessage(error);
  } finally { loading.value = false; }
}

async function readInstallStatus() {
  clearTimeout(installTimer);
  const request = ++installRequest;
  try {
    const { data } = await axios.get<{ code: number; data: InstallState; message?: string }>("/api/mcp/subscriptions/installStatus", { headers, signal: controller.signal });
    if (request !== installRequest || controller.signal.aborted) return;
    if (data.code !== 200) throw new Error(data.message || "读取下载进度失败");
    const wasDownloading = installation.value?.state === "downloading";
    installation.value = data.data;
    if (data.data.state === "downloading") installTimer = setTimeout(readInstallStatus, 1500);
    else if (wasDownloading && data.data.state === "ready") installTimer = setTimeout(refresh, 0);
  } catch (error) {
    if (request === installRequest && !controller.signal.aborted) {
      installation.value = undefined;
      actionError.value = errorMessage(error);
    }
  }
}

async function install() {
  if (installBusy.value || loading.value) return;
  startingInstall.value = true;
  actionError.value = "";
  try {
    const { data } = await axios.post<{ code: number; data: InstallState; message?: string }>("/api/mcp/subscriptions/install", { id: "gemini" }, { headers, signal: controller.signal });
    if (data.code !== 200) throw new Error(data.message || "启动下载失败");
    installation.value = data.data;
    if (data.data.state === "ready") await refresh();
    else await readInstallStatus();
  } catch (error) {
    if (!controller.signal.aborted) actionError.value = errorMessage(error);
  } finally { startingInstall.value = false; }
}

async function setEnabled(id: Client["id"], enabled: boolean) {
  if (pendingClient.value || loading.value || id === "doubao") return;
  pendingClient.value = id;
  actionError.value = "";
  try {
    const { data } = await axios.post("/api/mcp/subscriptions/enable", { id, enabled }, { headers });
    if (data.code !== 200) throw new Error(data.message || "更新客户端订阅失败");
    refreshMcpModels();
  } catch (error) {
    if (!controller.signal.aborted) {
      const values = { client: clients.value.find(client => client.id === id)?.label ?? id, message: errorMessage(error) };
      actionError.value = enabled ? translate("上次启用 {client} 失败：{message}", values) : translate("上次停用 {client} 失败：{message}", values);
    }
  } finally {
    await refresh();
    pendingClient.value = undefined;
  }
}

async function login() {
  if (loggingIn.value || pendingClient.value || loading.value) return;
  loggingIn.value = true;
  actionError.value = "";
  try {
    const { data } = await axios.post("/api/mcp/subscriptions/login", { id: "gemini" }, { headers, signal: controller.signal });
    if (data.code !== 200) throw new Error(data.message || "Google 登录失败");
  } catch (error) {
    if (!controller.signal.aborted) actionError.value = errorMessage(error);
  } finally {
    loggingIn.value = false;
    await refresh();
    if (!controller.signal.aborted) refreshMcpModels();
  }
}
</script>

<style lang="scss" scoped>
.clientSubscriptions {
  min-width: 0;
  .sectionHeader, .clientHeader { display: flex; justify-content: space-between; align-items: center; gap: 12px; }
  .sectionHeader h3 { margin: 0; font-size: 14px; font-weight: 600; color: var(--el-text-color-primary); }
  .sectionHint, .clientDetail { margin: 6px 0; font-size: 12px; line-height: 1.6; color: var(--el-text-color-secondary); }
  .clientList {
    list-style: none; margin: 10px 0 0; padding: 0;
    li { padding: 10px 0; border-top: 1px solid var(--el-border-color-lighter); }
    .clientHeader { flex-wrap: wrap; }
    .clientName, .clientToggle, .capabilities { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
    .clientName strong { font-size: 13px; }
    .clientName span, .clientToggle span { font-size: 12px; color: var(--el-text-color-secondary); }
    .capabilities { margin-top: 6px; }
    .clientDetail { margin-bottom: 0; overflow-wrap: anywhere; }
  }
}
</style>
