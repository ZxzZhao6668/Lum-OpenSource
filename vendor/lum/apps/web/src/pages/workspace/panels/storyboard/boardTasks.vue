<template>
  <el-dialog v-model="open" title="任务中心" width="min(680px, 94vw)" appendToBody destroyOnClose>
    <section class="boardTasks" aria-label="当前作品的生成任务">
      <p v-if="!entries.length && !assetTasks.length">当前作品还没有生成任务。</p>
      <article v-for="{item,record} in assetTasks" :key="item.id+record.id">
        <header><strong>{{ entryLabels[item.kind] }} · {{ item.name }}</strong><span>{{ states[record.state] }}</span></header>
        <small>{{ record.at ? new Date(record.at).toLocaleString() : "已导入" }}</small><p v-if="record.message">{{ record.message }}</p>
        <button @click="open=false;emit('asset',item.id,record.id)">查看资产记录</button>
      </article>
      <article v-for="entry in entries" :key="entry.id">
        <header><strong>{{ entry.label }}</strong><span>{{ entry.state }}</span></header>
        <small>{{ entry.episode.name }} / {{ entry.scene.name }} / {{ entry.shot.name }}</small>
        <code>{{ entry.id }}</code><p v-if="entry.message">{{ entry.message }}</p>
        <button @click="locate(entry)">查看{{ entry.frameId ? "分镜格" : "视频记录" }}</button>
      </article>
    </section>
  </el-dialog>
</template>
<script setup lang="ts">
import { computed } from "vue";
import { ElDialog } from "element-plus";
import { entryLabels } from "./boardAssetCatalog";
import { boardCardNumber } from "./boardCard";
import { boardImageRecords } from "./boardTimelineModel";
import type { BoardEpisode, BoardProject, BoardScene, BoardShot } from "./boardProject";

const open = defineModel<boolean>({ required:true });
const props = defineProps<{ project:BoardProject }>();
const assetTasks=computed(()=>(props.project.assetCatalog??[]).flatMap(item=>item.records.map(record=>({item,record}))).sort((a,b)=>b.record.at.localeCompare(a.record.at)));
const emit = defineEmits<{ asset:[id:string,recordId:string]; locate:[episode:BoardEpisode, scene:BoardScene, shot:BoardShot, frameId:string|undefined, taskId:string] }>();
interface Entry { id:string; label:string; state:string; date:string; message?:string; episode:BoardEpisode; scene:BoardScene; shot:BoardShot; frameId?:string }
const states = { pending:"进行中", interrupted:"待复查", failed:"失败", ready:"已完成" };
const entries = computed(() => {
  const list:Entry[] = [];
  for (const episode of props.project.episodes) for (const scene of episode.scenes) for (const shot of scene.shots) {
    for (const version of shot.video?.versions ?? []) list.push({ episode,scene,shot,id:version.id,label:"分镜视频 · "+version.modelLabel,state:states[version.state],date:version.createdAt,message:version.message });
    shot.segments.forEach((frame,index) => {
      for (const record of boardImageRecords(frame)) list.push({episode,scene,shot,id:record.id,frameId:frame.id,label:"分镜图 · "+boardCardNumber(index),date:record.at,message:record.message,state:states[record.state]});
    });
  }
  return list.sort((a,b)=>b.date.localeCompare(a.date));
});
function locate(entry:Entry) { open.value=false; emit("locate",entry.episode,entry.scene,entry.shot,entry.frameId,entry.id); }
</script>
<style scoped lang="scss">
.boardTasks {
  display:grid;gap:8px;max-height:65vh;overflow:auto;
  article { display:grid;gap:5px;padding:12px;border:1px solid var(--lum-line);border-radius:8px;background:var(--lum-glass-panel); }
  header { display:flex;justify-content:space-between; } span,small,code {font-size:12px;color:var(--lum-muted);overflow-wrap:anywhere;}
  p { margin:0; } button { justify-self:end;padding:5px 10px;border:1px solid var(--lum-line);border-radius:6px;background:var(--lum-input);color:var(--lum-text);cursor:pointer; }
}
</style>
