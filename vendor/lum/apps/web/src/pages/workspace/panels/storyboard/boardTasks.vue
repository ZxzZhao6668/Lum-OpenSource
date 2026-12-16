<template>
  <el-dialog v-model="open" title="任务中心" width="min(680px, 94vw)" appendToBody destroyOnClose>
    <section class="boardTasks" aria-label="当前作品的生成任务">
      <div v-if="!entries.length && !assetTasks.length" class="emptyTasks">
        <icon-inbox :size="32" stroke="1.5" />
        <strong>还没有生成任务</strong>
        <span>在资产中心或故事板发起生成后，可以在这里查看进度和结果。</span>
      </div>
      <h3 v-if="assetTasks.length">资产 <span>{{ assetTasks.length }}</span></h3>
      <article v-for="{item,record,state} in assetTasks" :key="item.id+record.id">
        <header>
          <strong>{{ entryLabels[item.kind] }} · {{ item.name }}</strong>
          <span :data-state="state">{{ states[state] }}</span>
        </header>
        <p v-if="record.message">{{ record.message }}</p>
        <footer>
          <small>{{ record.at ? new Date(record.at).toLocaleString() : "已导入" }}</small>
          <button @click="open=false;emit('asset',item.id,record.id)">查看资产记录 <icon-chevron-right :size="14" /></button>
        </footer>
      </article>
      <h3 v-if="entries.length">分镜图与视频 <span>{{ entries.length }}</span></h3>
      <article v-for="entry in entries" :key="entry.id">
        <header>
          <strong>{{ entry.label }}</strong>
          <span :data-state="entry.state">{{ states[entry.state] }}</span>
        </header>
        <small>{{ entry.episode.name }} / {{ entry.scene.name }} / {{ entry.shot.name }}</small>
        <code :title="entry.id">{{ entry.id }}</code>
        <p v-if="entry.message">{{ entry.message }}</p>
        <footer>
          <small>{{ entry.date ? new Date(entry.date).toLocaleString() : "" }}</small>
          <button @click="locate(entry)">查看{{ entry.frameId ? "分镜格" : "视频记录" }} <icon-chevron-right :size="14" /></button>
        </footer>
      </article>
    </section>
  </el-dialog>
</template>
<script setup lang="ts">
import { IconChevronRight, IconInbox } from "@tabler/icons-vue";
import { computed } from "vue";
import { ElDialog } from "element-plus";
import { entryLabels } from "./boardAssetCatalog";
import { useAssetJobs } from "./boardAssetJobs";
import { visibleMediaState } from "./boardFrameJobs";
import { boardCardNumber } from "./boardCard";
import { boardImageRecords } from "./boardTimelineModel";
import type { BoardEpisode, BoardProject, BoardScene, BoardShot } from "./boardProject";

const open = defineModel<boolean>({ required:true });
const props = defineProps<{ project:BoardProject; tracking:ReadonlySet<string> }>();
const assetJobs = useAssetJobs();
const assetTasks = computed(() => (props.project.assetCatalog ?? []).flatMap(item => item.records.map(record => ({
  item, record, state: visibleMediaState(record.state, assetJobs.isTracking(record.id)),
}))).sort((a, b) => b.record.at.localeCompare(a.record.at)));
const emit = defineEmits<{ asset:[id:string,recordId:string]; locate:[episode:BoardEpisode, scene:BoardScene, shot:BoardShot, frameId:string|undefined, taskId:string] }>();
interface Entry { id:string; label:string; state:keyof typeof states; date:string; message?:string; episode:BoardEpisode; scene:BoardScene; shot:BoardShot; frameId?:string }
const states = { pending:"进行中", interrupted:"待复查", failed:"失败", ready:"已完成" };
const entries = computed(() => {
  const list:Entry[] = [];
  for (const episode of props.project.episodes) for (const scene of episode.scenes) for (const shot of scene.shots) {
    for (const version of shot.video?.versions ?? []) list.push({ episode,scene,shot,id:version.id,label:"分镜视频 · "+version.modelLabel,state:visibleMediaState(version.state, props.tracking.has(version.id)),date:version.createdAt,message:version.message });
    shot.segments.forEach((frame,index) => {
      for (const record of boardImageRecords(frame)) list.push({
        episode, scene, shot, id: record.id, frameId: frame.id,
        label: (record.stylization ? "分镜风格化 · " : "分镜图 · ") + boardCardNumber(index),
        date: record.at, message: record.message, state: visibleMediaState(record.state, props.tracking.has(record.id)),
      });
    });
  }
  return list.sort((a,b)=>b.date.localeCompare(a.date));
});
function locate(entry:Entry) { open.value=false; emit("locate",entry.episode,entry.scene,entry.shot,entry.frameId,entry.id); }
</script>
<style scoped lang="scss">
.boardTasks {
  max-height: 65vh;
  overflow: auto;
  scrollbar-width: thin;
  font-size: 13px;
  line-height: 1.5;
  color: var(--studio-ink);
  .emptyTasks {
    display: grid;
    justify-items: center;
    padding: 52px 18px;
    text-align: center;
    gap: 8px;
    color: var(--studio-muted);
    strong { font-size: 15px;color: var(--studio-ink); }
  }
  h3 {
    position: sticky;
    top: 0;
    margin: 0;
    padding: 9px 12px;
    font-size: 13px;
    border-radius: 6px;
    background: var(--studio-solid);
    span { margin-left: 6px;color: var(--studio-muted);font-variant-numeric: tabular-nums; }
  }
  article {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    gap: 5px;
    padding: 14px 12px 10px;
    overflow-wrap: anywhere;
    & + article { border-top: 1px solid var(--studio-line); }
  }
  header, footer { display: flex;align-items: center;justify-content: space-between;gap: 8px; }
  header { align-items: baseline; }
  footer { flex-wrap: wrap; }
  small, code, [data-state] { font-size: 12px;color: var(--studio-muted); }
  code { user-select: text; }
  [data-state] {
    flex: none;
    &::before { content: "";display: inline-block;width: 6px;height: 6px;border-radius: 50%;background: currentColor;margin: 0 6px 2px 0; }
    &[data-state="pending"] { color: var(--studio-accent); }
    &[data-state="failed"] { color: var(--el-color-danger); }
    &[data-state="interrupted"] { color: var(--el-color-warning); }
    &[data-state="ready"]::before { background: var(--el-color-success); }
  }
  p { margin: 2px 0;white-space: pre-wrap;user-select: text; }
  button {
    display: inline-flex;
    align-items: center;
    gap: 3px;
    padding: 5px 8px;
    margin-right: -8px;
    font-size: 12px;
    border: 0;
    border-radius: 6px;
    background: transparent;
    color: var(--studio-accent);
    cursor: pointer;
    &:hover, &:focus-visible { background: var(--studio-tint); }
  }
}
</style>
