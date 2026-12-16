<template>
  <el-dialog :modelValue="true" title="AI 片场" width="min(980px, 96vw)" appendToBody alignCenter
    :closeOnClickModal="false" @close="emit('close')">
    <section class="planner nodrag nopan" @pointerdown.stop @keydown.stop @wheel.stop>
      <header>
        <div>
          <strong>按场景安排机位</strong>
          <p>打开片场，在鸟瞰图上取景。锁定机位并分配镜头后，回到这里应用。</p>
        </div>
        <el-button :disabled="!link.count.value" @click="emit('review')">场景一致性检查</el-button>
      </header>
      <div v-if="current" class="split">
        <nav aria-label="本集场景">
          <button v-for="group in groups" :key="group.id" :aria-pressed="group.id === current.id" type="button"
            :disabled="link.busy.value" @click="selection = group.id">
            <span class="thumb"><assetThumb :image="group.stage?.overview ?? group.asset?.image ?? null" :alt="group.name"><icon-map-2 :size="20" /></assetThumb></span>
            <span><b>{{ group.name }}</b><small>{{ group.rows.length }} 镜 · {{ group.stage ? group.stage.views.length + ' 个定版机位' : '待建片场' }}</small></span>
          </button>
        </nav>
        <div class="detail">
          <div class="scene">
            <div><strong>{{ current.name }}</strong><p>{{ status }}</p></div>
            <el-button type="primary" :loading="link.busy.value" :disabled="locked" @click="open()">
              {{ !current.stage ? '创建片场' : !current.connected || needsSync ? '同步脚本并取景' : '打开片场' }}
            </el-button>
          </div>
          <div v-if="!current.nodeId && link.connectedStages.value.length" class="connected">
            <span>或使用已连线的片场</span>
            <el-button v-for="item in link.connectedStages.value" :key="item.id" size="small" :disabled="locked || link.busy.value"
              @click="open(item.id)">{{ item.name }}</el-button>
          </div>
          <div class="list">
            <article v-for="row in current.rows" :key="row.shot.id">
              <span class="still"><assetThumb :image="row.view?.image ?? null" :alt="row.view?.name"><icon-camera :size="21" /></assetThumb></span>
              <div class="info">
                <b>第 {{ row.shot.number }} 镜 · {{ row.view?.name || '未分配机位' }}<small v-if="row.inherited"> · 场景沿用上镜</small></b>
                <p :title="row.shot.description">{{ row.shot.description || row.shot.camera || row.shot.shotSize }}</p>
              </div>
              <div class="state">
                <span :class="{ready: row.active, warn: row.lock && !row.active}">
                  {{ row.active ? '已应用' : row.ready ? row.lock ? '有变化 · 待确认' : '待应用' : row.lock ? '待重新核对' : current.stage && !row.updated ? '待同步' : '沿用原资产' }}
                </span>
                <button v-if="row.lock" type="button" :disabled="locked || link.busy.value" @click="release(row.shot.id)">解除引用</button>
              </div>
            </article>
          </div>
          <footer>
            <button v-if="current.nodeId" type="button" @click="emit('locate', current.nodeId)">定位节点</button>
            <button type="button" :disabled="locked || link.busy.value" title="生成本场的三维白模预演，可从 TrumanMap 导出分镜到画布作构图参考" @click="emit('previs', current.shots.map(shot => shot.id))">本场白模预演</button>
            <el-button type="primary" :disabled="locked || !pending || link.busy.value" @click="apply()">应用到 {{ pending }} 镜</el-button>
          </footer>
        </div>
      </div>
      <p v-if="message" role="alert">{{ message }}</p>
      <p v-else>应用后，宫格、分镜和视频下次创建时优先引用本镜定版图。已生成的画面保留。机位变化后需重新核对。</p>
    </section>
  </el-dialog>
</template>

<script setup lang="ts">
import { computed, ref } from "vue";
import { ElButton, ElDialog, ElMessage, ElMessageBox } from "element-plus";
import { IconMap2, IconCamera } from "@tabler/icons-vue";
import assetThumb from "./assetThumb.vue";
import type { SceneLink } from "./sceneLink";

const props = defineProps<{ link: SceneLink; locked: boolean }>();
const emit = defineEmits<{ close: []; locate: [id: string]; review: []; previs: [ids: string[]] }>();
const selection = ref(""), message = ref("");
const groups = computed(() => props.link.groups.value);
const current = computed(() => groups.value.find(group => group.id === selection.value) ?? groups.value[0]);
const pending = computed(() => current.value?.rows.filter(row => row.ready && !row.active).length ?? 0);
const needsSync = computed(() => current.value?.rows.some(row => !row.updated) || current.value?.stage?.shots.length !== current.value?.shots.length);
const status = computed(() => {
  const group = current.value;
  if (!group?.stage) return "为本场共用一张总览，同一机位只需定版一次。";
  if (!group.connected || needsSync.value) return "镜头信息或连接已变化，请先同步。";
  return (group.stage.mode === "precise" ? "精细模式" : "普通模式") + " · 已应用 " + group.rows.filter(row => row.active).length + " / " + group.rows.length + " 镜";
});

async function open(existingId?: string) {
  if (!current.value) return;
  message.value = "";
  try { await props.link.open(current.value.id, existingId); }
  catch (error) { message.value = error instanceof Error ? error.message : "打开片场失败"; }
}
async function apply(releaseId?: string) {
  if (!current.value) return;
  message.value = "";
  try {
    const count = await props.link.apply(current.value.id, releaseId);
    ElMessage.success(releaseId ? "本镜已恢复使用脚本资产" : "已应用 " + count + " 镜，已生成的画面保持不变");
  } catch (error) { message.value = error instanceof Error ? error.message : "保存机位关联失败"; }
}
async function release(id: string) {
  const group = current.value?.id;
  if (await ElMessageBox.confirm("本镜下次创建节点时将使用脚本中的原场景资产。已有图片和片场保留。", "解除机位引用",
    { confirmButtonText: "解除", cancelButtonText: "取消" }).then(() => true, () => false) && current.value?.id === group) await apply(id);
}
</script>

<style scoped lang="scss">
.planner {
  --line: color-mix(in srgb, currentColor 13%, transparent);
  --tint: color-mix(in srgb, currentColor 5%, transparent);
  color: var(--el-text-color-primary);
  font-size: 13px;
  p, small { color: var(--el-text-color-regular); font-size: 12px; line-height: 1.6; margin: 4px 0 0; }
  > p { margin: 12px 0 0; &[role="alert"] { color: var(--el-color-danger); } }
  strong { font-size: 15px; overflow-wrap: anywhere; }
  header, .scene, footer { display: flex; align-items: center; justify-content: space-between; gap: 10px; }
  header { padding: 0 0 16px; }
  button:not(.el-button) {
    font: inherit; color: inherit; border: 1px solid transparent; background: transparent; cursor: pointer;
    &:hover { background: var(--tint); }
    &:disabled { opacity: .55; cursor: default; }
  }
  .split {
    display: grid;
    grid-template-columns: minmax(190px, 26%) minmax(0, 1fr);
    border: 1px solid var(--line);
    border-radius: 15px; overflow: hidden;
    background: linear-gradient(140deg, #65c5b215, transparent 52%), var(--tint);
    backdrop-filter: blur(16px);
    height: min(490px, 58vh);
  }
  nav {
    padding: 9px; overflow-y: auto; border-right: 1px solid var(--line);
    button {
      width: 100%; display: flex; align-items: center; padding: 9px; gap: 10px; border-radius: 10px; text-align: left;
      &[aria-pressed="true"] { border-color: #5cbaa882; background: #53ad9c21; }
      .thumb { flex: 0 0 50px; height: 46px; }
      span { min-width: 0; }
      b, small { display: block; white-space: nowrap; text-overflow: ellipsis; overflow: hidden; }
    }
  }
  .thumb, .still { overflow: hidden; border-radius: 7px; background: var(--tint); }
  .detail {
    min-height: 0; display: flex; flex-direction: column;
    .scene, footer { padding: 16px; }
    .connected { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; padding: 0 16px 12px; }
    .list {
      border-block: 1px solid var(--line); overflow-y: auto; flex: 1; padding: 0 16px;
      article {
        display: flex; align-items: center; gap: 13px; padding: 12px 0;
        & + article { border-top: 1px solid var(--line); }
        .still { width: 98px; height: 58px; flex-shrink: 0; }
        .info { flex: 1; min-width: 0; }
        b, p { display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; overflow: hidden; overflow-wrap: anywhere; }
        .state { display: grid; gap: 5px; text-align: right; font-size: 12px; }
        button { padding: 0; color: var(--el-text-color-secondary); }
        .ready { color: var(--el-color-success); }
        .warn { color: var(--el-color-warning); }
      }
    }
    footer { justify-content: flex-end; flex-wrap: wrap; button:not(.el-button) { padding: 4px 6px; border-radius: 5px; } }
  }
  @media (max-width: 700px) {
    .split { grid-template-columns: 1fr; grid-template-rows: auto minmax(0, 1fr); }
    nav { display: flex; overflow-x: auto; padding: 4px; button { flex: 0 0 170px; } }
    .detail .list article .still { width: 60px; height: 40px; }
  }
}
</style>
