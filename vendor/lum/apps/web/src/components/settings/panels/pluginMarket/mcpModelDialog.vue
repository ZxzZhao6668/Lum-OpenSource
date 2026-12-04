<template>
  <el-dialog v-model="open" :title="`接入为模型 · ${serverName}`" width="min(660px, calc(100vw - 32px))" alignCenter appendToBody
    :closeOnClickModal="false" :showClose="!saving" :closeOnPressEscape="!saving" @closed="emit('close')">
    <el-scrollbar maxHeight="64dvh">
      <div v-loading="loading" class="modelBindings">
        <template v-if="!form">
          <el-text v-if="!enabled" type="warning">此服务已停用。启用服务后可添加和编辑模型。</el-text>
          <p v-if="!loading && !loadError && !bindings.length">此服务尚未接入模型。</p>
          <div v-for="item in bindings" :key="item.id" class="bindingRow">
            <div class="bindingInfo">
              <strong>{{ item.label }}</strong>
              <small>{{ familyLabels[item.family] }} · {{ item.kind === "image" ? "图片模型" : item.inputs.tools ? "对话与工具调用" : "仅对话" }} · {{ item.tool }}</small>
            </div>
            <el-space wrap>
              <el-button size="small" :disabled="!enabled || loading || saving" @click="edit(item)">编辑</el-button>
              <el-popconfirm title="确认移除此模型绑定？" confirmButtonText="移除" cancelButtonText="取消" @confirm="remove(item)">
                <template #reference><el-button type="danger" size="small" text :disabled="saving || loading">移除</el-button></template>
              </el-popconfirm>
            </el-space>
          </div>
        </template>
        <el-form v-else labelPosition="top" :disabled="loading || saving" @submit.prevent="save">
          <div class="formGrid">
            <el-form-item label="用途">
              <el-select v-model="form.kind" :disabled="!!form.id" @change="changeTool">
                <el-option label="文本对话" value="chat" /><el-option label="图片生成" value="image" />
              </el-select>
            </el-form-item>
            <el-form-item label="模型系列">
              <el-select v-model="form.family">
                <el-option v-for="(label, family) in familyLabels" :key="family" :value="family" :label />
              </el-select>
            </el-form-item>
          </div>
          <el-form-item label="MCP 工具" required>
            <el-select v-model="form.tool" filterable placeholder="选择服务提供的工具" @change="changeTool">
              <el-option v-for="tool in tools" :key="tool.name" :value="tool.name" :label="tool.title ? tool.title + ' · ' + tool.name : tool.name" />
            </el-select>
            <el-text v-if="selectedTool?.description" class="hintText" size="small" type="info">{{ selectedTool.description }}</el-text>
          </el-form-item>
          <template v-if="selectedTool">
            <el-form-item label="模型显示名称" required>
              <el-input v-model="form.label" :maxlength="120" />
            </el-form-item>
            <div class="mappingHeading">
              <h4>工具参数映射</h4>
              <el-button size="small" text @click="changeTool">重新匹配</el-button>
            </div>
            <p>按工具接口选择参数。调用沿用所选 MCP 服务的登录和连接配置。</p>
            <div class="formGrid">
              <el-form-item v-for="field in fields" :key="field.key" :label="inputLabels[field.key]">
                <el-select v-model="form.inputs[field.key]" clearable placeholder="未映射">
                  <el-option v-for="name in field.options" :key="name" :value="name" :label="requiredFields.includes(name) ? name + '（必填）' : name"
                    :disabled="Object.entries(form.inputs).some(([key, value]) => key !== field.key && value === name)" />
                </el-select>
              </el-form-item>
            </div>
            <el-form-item v-if="form.inputs.model" label="调用时传入的模型 ID" required>
              <el-select v-if="modelOptions.length" v-model="form.model" filterable placeholder="选择工具支持的模型">
                <el-option v-for="id in modelOptions" :key="id" :value="id" :label="id" />
              </el-select>
              <el-input v-else v-model="form.model" :maxlength="250" autocomplete="off" placeholder="填写已开通的模型或接入点 ID" />
            </el-form-item>
            <p v-if="form.kind === 'chat'">{{ form.inputs.tools && form.inputs.messages ? "工具调用需要 MCP 服务返回 OpenAI 格式的 tool_calls。" : "仅对话。要让 Agent 调用工具，请同时映射对话消息和 Agent 工具。" }}</p>
            <p v-if="form.inputs.images">参考图按顺序以 data URL 字符串数组传给工具。</p>
          </template>
          <el-alert v-if="validation" :title="validation" type="info" :closable="false" showIcon />
        </el-form>
        <el-alert v-if="loadError" :title="loadError" type="error" :closable="false" showIcon>
          <el-button size="small" @click="form ? loadTools() : loadBindings()">重试</el-button>
        </el-alert>
        <el-alert v-if="actionError" :title="actionError" type="error" :closable="false" showIcon />
      </div>
    </el-scrollbar>
    <template #footer>
      <el-button v-if="form" :disabled="saving || loading" @click="back">返回</el-button>
      <el-button v-else :disabled="saving" @click="open = false">关闭</el-button>
      <el-button v-if="form" type="primary" :loading="saving" :disabled="loading || !!loadError || !!validation || !form.label.trim() || !selectedTool" @click="save">保存绑定</el-button>
      <el-button v-else type="primary" :disabled="loading || saving || !enabled || !!loadError" @click="edit()">添加模型绑定</el-button>
    </template>
  </el-dialog>
</template>

<script setup lang="ts">
import axios from "axios";
import { computed, onBeforeUnmount, onMounted, ref } from "vue";
import { ElMessage } from "element-plus";
import { t, translate } from "@lum/i18n/vue";
import { refreshMcpModels } from "@/stores/settings";
import { familyLabels, inputLabels, inputOptions, suggestFamily, suggestInputs, type ModelBinding, type ModelKind, type ModelTool } from "./modelMapping";

const props = defineProps<{ serverId: string; serverName: string; enabled: boolean; initialKind: ModelKind }>();
const emit = defineEmits<{ close: [] }>();
const open = ref(true);
const loading = ref(false);
const saving = ref(false);
const loadError = ref("");
const actionError = ref("");
const bindings = ref<ModelBinding[]>([]);
const tools = ref<ModelTool[]>([]);
const form = ref<ModelBinding>();
const selectedTool = computed(() => tools.value.find(tool => tool.name === form.value?.tool));
const fields = computed(() => selectedTool.value && form.value ? inputOptions(selectedTool.value, form.value.kind) : []);
const requiredFields = computed(() => selectedTool.value?.inputSchema.required ?? []);
const modelOptions = computed(() => {
  const key = form.value?.inputs.model;
  return (key && selectedTool.value?.inputSchema.properties?.[key]?.enum || []).filter((item): item is string => typeof item === "string");
});
const validation = computed(() => {
  const item = form.value;
  if (loading.value || !item || loadError.value) return "";
  if (!selectedTool.value) return tools.value.length ? translate("请选择当前服务提供的工具。") : translate("此服务没有提供工具。");
  const { prompt, messages, model } = item.inputs;
  if (item.kind === "image" && !prompt) return translate("请映射提示词参数。");
  if (item.kind === "chat" && !prompt && !messages) return translate("请映射提示词或对话消息参数。");
  if (item.inputs.tools && !messages) return translate("映射 Agent 工具时，还需映射对话消息。");
  if (model && !item.model.trim()) return translate("请填写远端模型 ID。");
  if (model && modelOptions.value.length && !modelOptions.value.includes(item.model)) return translate("请选择工具支持的模型 ID。");
  const mapped = Object.values(item.inputs).filter(Boolean);
  const missing = requiredFields.value.filter(key => !mapped.includes(key));
  if (missing.length) return t`尚未映射工具的必填参数：${missing.join("、")}`;
  if (Object.entries(item.inputs).some(([key, name]) => name && !fields.value.some(field => field.key === key && field.options.includes(name)))) {
    return translate("工具参数已更改，请重新匹配并检查映射。");
  }
  return "";
});
const controller = new AbortController();
const options = { signal: controller.signal, headers: { "x-lum-workspace": "1" } };
onBeforeUnmount(() => controller.abort());
onMounted(loadBindings);

function describe(error: unknown) {
  return axios.isAxiosError(error) ? error.response?.data?.message || error.message : error instanceof Error ? error.message : translate("操作失败");
}

async function loadBindings() {
  loading.value = true;
  loadError.value = "";
  try {
    const { data } = await axios.get<{ code: number; data: ModelBinding[]; message: string }>("/api/mcp/models/list", { ...options, params: { serverId: props.serverId } });
    if (data.code !== 200 || !Array.isArray(data.data)) throw new Error(data.message || "读取模型绑定失败");
    bindings.value = data.data;
  } catch (error) {
    if (!controller.signal.aborted) loadError.value = describe(error);
  } finally { loading.value = false; }
}

async function loadTools() {
  loading.value = true;
  loadError.value = "";
  try {
    const { data } = await axios.get<{ code: number; data: ModelTool[]; message: string }>("/api/mcp/models/tools", { ...options, params: { serverId: props.serverId } });
    if (data.code !== 200 || !Array.isArray(data.data)) throw new Error(data.message || "读取工具失败");
    tools.value = data.data;
    if (!form.value?.tool && form.value && tools.value.length === 1) {
      form.value.tool = tools.value[0]!.name;
      changeTool();
    }
  } catch (error) {
    if (!controller.signal.aborted) loadError.value = describe(error);
  } finally { loading.value = false; }
}

function edit(item?: ModelBinding) {
  form.value = item ? { ...item, inputs: { ...item.inputs } } : {
    serverId: props.serverId, kind: props.initialKind, family: suggestFamily(props.serverName), label: "", model: "", tool: "", inputs: {},
  };
  tools.value = [];
  actionError.value = "";
  void loadTools();
}

function changeTool() {
  const item = form.value;
  const tool = selectedTool.value;
  if (!item || !tool) return;
  item.inputs = suggestInputs(tool, item.kind);
  if (!item.label.trim()) item.label = (tool.title || tool.name).slice(0, 120);
  if (item.family === "custom") item.family = suggestFamily(tool.name);
  if (modelOptions.value.length === 1) item.model = modelOptions.value[0]!;
  actionError.value = "";
}

function back() {
  form.value = undefined;
  actionError.value = "";
  loadError.value = "";
}

async function save() {
  const item = form.value;
  if (!item || saving.value || loading.value || loadError.value || validation.value || !item.label.trim()) return;
  saving.value = true;
  actionError.value = "";
  try {
    const { id, serverId, kind, family, tool, inputs } = item;
    const { data } = await axios.post("/api/mcp/models/save", {
      id, serverId, kind, family, tool, label: item.label.trim(), model: inputs.model ? item.model.trim() : "",
      inputs: Object.fromEntries(Object.entries(inputs).filter(([, value]) => !!value)),
    }, options);
    if (data.code !== 200) throw new Error(data.message || "保存模型绑定失败");
    refreshMcpModels();
    back();
    ElMessage.success("模型绑定已保存");
    await loadBindings();
  } catch (error) {
    if (!controller.signal.aborted) actionError.value = describe(error);
  } finally { saving.value = false; }
}

async function remove(item: ModelBinding) {
  if (saving.value || !item.id) return;
  saving.value = true;
  actionError.value = "";
  try {
    const { data } = await axios.post("/api/mcp/models/remove", { id: item.id }, options);
    if (data.code !== 200) throw new Error(data.message || "移除模型绑定失败");
    bindings.value = bindings.value.filter(binding => binding.id !== item.id);
    refreshMcpModels();
    ElMessage.success("已移除模型绑定");
  } catch (error) {
    if (!controller.signal.aborted) actionError.value = describe(error);
  } finally { saving.value = false; }
}
</script>

<style lang="scss" scoped>
.modelBindings {
  min-height: 54px;
  padding: 4px;
  h4 { margin: 4px 0; }
  .mappingHeading { display: flex; align-items: center; justify-content: space-between; gap: 12px; }
  p, small { color: var(--el-text-color-secondary); font-size: 13px; line-height: 1.5; }
  .bindingRow {
    display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 8px;
    padding: 12px 0; border-bottom: 1px solid var(--el-border-color-lighter);
    .bindingInfo { display: grid; gap: 4px; overflow-wrap: anywhere; }
  }
  .formGrid {
    display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 0 14px;
    @media (max-width: 520px) { grid-template-columns: minmax(0, 1fr); }
  }
  .el-select { width: 100%; }
  .hintText { margin-top: 6px; line-height: 1.5; white-space: pre-line; overflow-wrap: anywhere; }
}
</style>
