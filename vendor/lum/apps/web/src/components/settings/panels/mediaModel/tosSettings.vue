<template>
  <el-card class="tosSettings" shadow="never">
    <details>
      <summary>
        <strong>火山引擎 TOS</strong>
        <el-text v-if="loaded" type="info" size="small">{{ configured ? '已保存' : '未设置' }}</el-text>
      </summary>
      <p>使用星立方超分时，提交后会将没有公网链接的原片上传到此存储桶。</p>
      <p v-if="error" class="failure" role="alert">{{ error }}</p>
      <el-button v-if="!loaded" :loading="busy" @click="read">重新读取</el-button>
      <form v-else autocomplete="off" @submit.prevent="save(false)">
        <div class="fields">
          <label>地域 (Region)
            <select v-model="region" dir="ltr" required :disabled="busy">
              <option disabled value="">—</option>
              <option v-for="item in regions" :key="item" :value="item">{{ item }}</option>
            </select>
          </label>
          <label>存储桶 (Bucket)<el-input v-model.trim="bucket" dir="ltr" required :disabled="busy" /></label>
          <label>对象前缀 (Prefix)<el-input v-model.trim="prefix" dir="ltr" :disabled="busy" /></label>
        </div>
        <div class="fields">
          <label>Access Key ID<el-input v-model.trim="accessKeyId" type="password" dir="ltr" autocomplete="new-password" :required="!configured" :disabled="busy" /></label>
          <label>Secret Access Key<el-input v-model.trim="secretAccessKey" type="password" dir="ltr" autocomplete="new-password" :required="!configured" :disabled="busy" /></label>
        </div>
        <el-text v-if="configured" type="info" size="small">两项密钥留空可沿用已保存的凭据。</el-text>
        <div class="actions">
          <el-button type="primary" nativeType="submit" :disabled="busy || !region || !bucket || (!configured && (!accessKeyId || !secretAccessKey))">保存</el-button>
          <el-popconfirm v-if="configured" title="移除 TOS 配置并停用自动上传？" confirmButtonText="移除配置" cancelButtonText="取消" @confirm="save(true)">
            <template #reference><el-button text :disabled="busy">移除配置</el-button></template>
          </el-popconfirm>
        </div>
      </form>
    </details>
  </el-card>
</template>

<script setup lang="ts">
import { onMounted, onScopeDispose, ref } from "vue";
import { ElMessage } from "element-plus";
import { translate } from "@lum/i18n/vue";
import http from "@/lib/http";

type TosStatus = { region: string; bucket: string; prefix: string; configured: boolean };
const regions = ["cn-beijing", "cn-guangzhou", "cn-shanghai", "cn-hongkong", "ap-southeast-1", "ap-southeast-3"];
const region = ref(""), bucket = ref(""), prefix = ref("");
const accessKeyId = ref(""), secretAccessKey = ref("");
const configured = ref(false), loaded = ref(false), busy = ref(false), error = ref("");
const lifetime = new AbortController();
onScopeDispose(() => lifetime.abort());

function applyStatus(status: TosStatus) {
  region.value = status.region;
  bucket.value = status.bucket;
  prefix.value = status.prefix;
  configured.value = status.configured;
  accessKeyId.value = secretAccessKey.value = "";
  loaded.value = true;
  window.dispatchEvent(new CustomEvent("lum:tos-config-changed", { detail: { configured: status.configured } }));
}

async function read() {
  if (busy.value) return;
  busy.value = true;
  error.value = "";
  try {
    applyStatus(await http<TosStatus>({ method: "POST", url: "/api/config/tos/read", data: {}, signal: lifetime.signal }));
  } catch {
    if (!lifetime.signal.aborted) error.value = translate("读取失败，请重试");
  } finally { busy.value = false; }
}
onMounted(read);

async function save(clear: boolean) {
  if (busy.value) return;
  busy.value = true;
  error.value = "";
  try {
    const data = clear ? { clear: true } : { region: region.value, bucket: bucket.value, prefix: prefix.value,
      ...(accessKeyId.value ? { accessKeyId: accessKeyId.value } : {}), ...(secretAccessKey.value ? { secretAccessKey: secretAccessKey.value } : {}) };
    applyStatus(await http<TosStatus>({ method: "POST", url: "/api/config/tos/save", data }));
    ElMessage.success("已保存");
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : translate("保存失败，请重试");
    if (lifetime.signal.aborted) ElMessage.error(error.value);
  } finally { busy.value = false; }
}
</script>

<style lang="scss" scoped>
.tosSettings {
  margin-bottom: 12px;
  summary {
    cursor: pointer;
    strong { margin-inline-end: 12px; }
    &:focus-visible { outline: 2px solid var(--el-color-primary); outline-offset: 3px; }
  }
  p { font-size: 13px; color: var(--el-text-color-secondary); }
  .failure { color: var(--el-color-danger); }
  form {
    display: grid;
    gap: 12px;
    .fields {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(min(100%, 155px), 1fr));
      gap: 12px;
      label { display: grid; gap: 4px; min-width: 0; }
      select {
        min-width: 0; height: var(--el-component-size, 32px); padding-inline: 8px;
        border: 1px solid var(--el-border-color); border-radius: var(--el-border-radius-base);
        background: var(--el-fill-color-blank); color: var(--el-text-color-regular); font: inherit;
        &:focus-visible { outline: 2px solid var(--el-color-primary); }
      }
    }
    .actions { display: flex; flex-wrap: wrap; gap: 8px; }
  }
}
</style>
