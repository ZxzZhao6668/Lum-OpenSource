<template>
  <aside class="sceneTree" aria-label="场次与分镜">
    <header><h2>场次与分镜</h2><button type="button" title="从剧本导入分镜" @click="emit('import')"><icon-file-import :size="16" />导入</button></header>
    <select v-if="series" :value="episode.id" aria-label="选择剧集" @change="emit('episode', ($event.target as HTMLSelectElement).value)">
      <option v-for="item in episodes" :key="item.id" :value="item.id">{{ item.name }}</option>
    </select>
    <nav aria-label="场次分支">
      <div v-for="(group, i) in episode.scenes" :key="group.id" class="sceneBranch">
        <div class="sceneNode">
          <button class="tile" :aria-label="'展开'+group.name" @click="openScene(group)">
            <mentionThumbnail v-if="thumbnail(group.shots[0])" :directory="directory" :thumbnail="thumbnail(group.shots[0])" /><icon-movie v-else :size="24" />
          </button>
          <button type="button" class="removeScene" :aria-label="'删除场景「'+group.name+'」'"
            :disabled="!!removeSceneReason(group)" :title="removeSceneReason(group) ?? '删除场景'" @click="emit('removeScene',group)">
            <icon-trash :size="15" aria-hidden="true" />
          </button>
          <button class="caption" :title="'重命名场次 · '+group.name" @click="emit('rename',group,'场次')"><b>{{ number(i) }}场</b><span>{{ group.name }}</span><icon-pencil :size="11" /></button>
          <button type="button" class="openingBlocking" :aria-label="group.name + '的开场走位'"
            :disabled="openingBlockingDisabled" @click="emit('editOpeningBlocking', group)">
            {{ group.openingBlocking?.trim() ? "已确认走位" : "开场走位" }}
          </button>
          <select v-if="i < episode.scenes.length-1" class="transition" :aria-label="group.name+'到下一场的转场'" :value="group.transition || '无转场'" @change="group.transition = ($event.target as HTMLSelectElement).value">
            <option v-for="item in transitions" :key="item">{{ item }}</option>
          </select>
        </div>
        <div class="joint"><button :aria-expanded="expanded.has(group.id)" :aria-label="(expanded.has(group.id)?'收起':'展开')+group.name+'的分镜'" @click="toggle(group.id)">
          <icon-chevron-down v-if="expanded.has(group.id)" :size="12" /><icon-chevron-right v-else :size="12" /></button></div>
        <div class="shotBranch">
          <template v-if="expanded.has(group.id)">
            <div v-for="(item, n) in group.shots" :key="item.id" class="shotNode">
              <button class="tile" :aria-current="item.id===shotId ? 'true' : undefined" :aria-label="group.name+' · '+item.name" @click="emit('select',group,item)">
                <mentionThumbnail v-if="thumbnail(item)" :directory="directory" :thumbnail="thumbnail(item)" /><icon-movie v-else :size="23" />
                <span class="tileDuration">{{ item.duration }}s</span>
              </button>
              <button class="caption" :title="'重命名分镜 · '+item.name" @click="emit('rename',item,'分镜')"><b>{{ number(n) }}镜</b><span>{{ item.name }}</span><icon-pencil :size="11" /></button>
              <button v-if="n < group.shots.length-1" class="insert" :aria-label="'在'+item.name+'后插入分镜'" @click="emit('addShot',group,n+1)">＋</button>
            </div>
            <div class="shotNode"><button class="tile add" :aria-label="'给'+group.name+'添加分镜'" @click="emit('addShot',group,group.shots.length)"><icon-plus :size="22" /><span>添加分镜</span></button></div>
          </template>
          <button v-else class="tile folded" @click="openScene(group)"><icon-stack-2 :size="20" /><span>全部分镜</span><small>{{ group.shots.length }} 镜</small></button>
        </div>
      </div>
      <div class="sceneBranch addScene"><button class="tile add" aria-label="添加场次" @click="emit('addScene')"><icon-plus :size="22" /><span>添加场次</span></button></div>
    </nav>
  </aside>
</template>
<script setup lang="ts">
import { ref, watch } from "vue";
import { IconChevronDown, IconChevronRight, IconMovie, IconFileImport, IconPencil, IconPlus, IconStack2, IconTrash } from "@tabler/icons-vue";
import mentionThumbnail from "@/components/agent/mentionThumbnail.vue";
import { mediaMimeTypes } from "@lum/node-shared/mediaTypes";
import type { BoardEpisode, BoardScene, BoardShot, BoardAsset } from "./boardProject";

const props = defineProps<{ directory: string; episodes: BoardEpisode[]; episode: BoardEpisode; sceneId?: string; shotId?: string; assets: BoardAsset[]; series: boolean; removeSceneReason: (scene: BoardScene) => string | undefined; openingBlockingDisabled: boolean }>();
const emit = defineEmits<{
  select: [scene: BoardScene, shot: BoardShot]; selectScene: [scene: BoardScene]; rename: [item: BoardScene | BoardShot, label: string];
  addShot: [scene: BoardScene, at: number]; addScene: []; removeScene: [scene: BoardScene]; import: []; episode: [id: string];
  editOpeningBlocking: [scene: BoardScene];
}>();
const expanded = ref(new Set<string>());
const transitions = ["无转场","硬切","淡入淡出","叠化"];
watch(() => props.episode.id, () => expanded.value.clear());
watch(() => [props.sceneId, props.shotId], () => { if (props.sceneId) expanded.value.add(props.sceneId); }, { immediate: true });

function number(index: number) { return String(index+1).padStart(2,"0"); }
function toggle(id: string) {
  if (expanded.value.has(id)) expanded.value.delete(id);
  else expanded.value.add(id);
}
function openScene(scene: BoardScene) {
  expanded.value.add(scene.id);
  if (scene.id !== props.sceneId) emit("selectScene",scene);
}
function thumbnail(shot?: BoardShot) {
  if (!shot) return;
  const adopted = shot.video?.versions.find(v => v.id === shot.video?.adoptedId && v.state === "ready");
  if (adopted?.path && adopted.mimeType) return { url: adopted.path, mimeType: adopted.mimeType };
  const path = shot.segments.find(item => item.imagePath)?.imagePath;
  if (path) return { url: path, mimeType: mediaMimeTypes[path.split(".").pop()?.toLowerCase() ?? ""] ?? "image/png" };
  const asset = props.assets.find(item => item.id === shot.frames.first);
  if (asset) return { url: asset.path, mimeType: asset.mimeType };
}
</script>
<style scoped lang="scss">
.sceneTree {
  display:flex; flex-direction:column; overflow:hidden; min-width:0;
  header { display:flex; flex-wrap:wrap; justify-content:space-between; align-items:center; gap:6px; min-height:58px; box-sizing:border-box; padding:12px; border-bottom:1px solid var(--studio-line); }
  h2 { font-size:15px; margin:0; }
  button,select { font:inherit; color:inherit; cursor:pointer; background:transparent; border:1px solid transparent; }
  header button,.caption,.tile,.joint button { display:flex; align-items:center; justify-content:center; }
  header button {
    gap:4px; min-height:30px; padding:4px 8px; font-size:12px; color:var(--studio-accent);
    background:var(--studio-tint); border-radius:8px;
  }
  button:enabled:hover {background:var(--studio-hover);}
  @container storyWork (max-width:1120px) {header {padding-inline:9px;}}
  :is(button,select):focus-visible {outline:2px solid var(--studio-accent);outline-offset:1px;}
  button:enabled:hover,button:focus-visible { color:var(--studio-accent); }
  select:not(.transition) {
    margin:12px 12px 0; min-width:0; padding:7px 8px; text-overflow:ellipsis; font-size:13px;
    border:1px solid var(--studio-line); border-radius:8px; background:var(--studio-paper);
  }
  option {background:var(--studio-solid);color:var(--studio-ink);}
  nav { container-type:inline-size; padding:16px 8px; min-height:0; overflow:auto; scrollbar-width:thin; }
  .sceneBranch { --gap:clamp(24px,17cqw,40px); --tile:min(88px,calc((100cqw - var(--gap)) / 2)); display:grid; grid-template-columns:var(--tile) var(--gap) var(--tile); justify-content:center; position:relative; }
  .sceneNode,.shotNode,.joint { position:relative; }
  .sceneNode::before { content:""; position:absolute; top:var(--tile); bottom:0; left:50%; border-left:1px dashed color-mix(in srgb,var(--studio-muted) 70%,transparent); opacity:.6; }
  .tile { position:relative; flex-direction:column; gap:3px; width:100%; aspect-ratio:1; border:1px solid var(--studio-line); border-radius:10px; background:var(--studio-soft); color:var(--studio-muted); overflow:hidden; padding:0;
    &:hover { border-color:var(--studio-accent); }
    &[aria-current="true"] { background:var(--studio-tint);color:var(--studio-accent); }
    &[aria-current="true"]::after { content:""; position:absolute; inset:0; border:2px solid var(--board-mark,var(--studio-accent)); border-radius:inherit; pointer-events:none; }
    &[aria-current="true"] + .caption {color:var(--studio-accent);font-weight:600;}
    :deep(.mentionThumbnail) { width:100%;height:100%; }
  }
  .removeScene {
    position:absolute; z-index:1; top:3px; right:3px; width:24px; height:24px; padding:0; display:grid; place-items:center;
    border-radius:6px; border-color:var(--studio-line); color:var(--studio-ink); background:var(--studio-paper);
    &:enabled:hover {background:var(--studio-solid);}
    svg {pointer-events:none;}
    &:not(:disabled):is(:hover,:focus-visible) {color:var(--el-color-danger);}
    &:focus-visible {outline:2px solid var(--studio-accent);outline-offset:2px;}
    &:disabled {opacity:.55;cursor:not-allowed;}
  }
  .tileDuration { position:absolute; right:4px; bottom:4px; font-size:10px; font-variant-numeric:tabular-nums; color:white; background:#101216ca; border-radius:3px; padding:1px 4px; }
  .caption { position:relative; width:100%; margin:4px 0 12px; min-height:24px; padding:2px 0; gap:3px; font-size:12px; background:transparent; border-radius:6px;
    b {flex:none;font-weight:600} span {white-space:nowrap;text-overflow:ellipsis;overflow:hidden;} svg {flex:none;opacity:.65}
  }
  .sceneNode .caption { margin-bottom:3px; }
  .openingBlocking,.transition { position:relative; display:block; width:100%; min-height:24px; font-size:11px; background:var(--studio-paper); border:1px solid var(--studio-line); border-radius:5px; }
  .openingBlocking {
    padding:3px 0;
    &:disabled {opacity:.55;cursor:not-allowed;}
    &:focus-visible {outline:2px solid var(--studio-accent);outline-offset:2px;}
  }
  .transition { margin:7px 0 9px; padding:1px 5px; white-space:nowrap; }
  .joint::before,.shotNode::after { content:""; position:absolute; top:calc(var(--tile) / 2); height:1px; background:color-mix(in srgb,var(--studio-muted) 70%,transparent); opacity:.68; }
  .joint::before { left:0; right:0; }
  .joint button,.insert { position:absolute; z-index:1; top:calc(var(--tile) / 2); left:50%; transform:translate(-50%,-50%); width:22px; height:22px; padding:0; border-radius:50%; background:var(--studio-solid); border:1px solid color-mix(in srgb,var(--studio-muted) 55%,transparent); }
  .shotNode { padding-bottom:7px; }
  .shotNode::after { left:calc(-1 * var(--gap) / 2); width:calc(var(--gap) / 2); }
  .shotNode:not(:last-child)::before { content:"";position:absolute;left:calc(-1 * var(--gap) / 2);top:calc(var(--tile) / 2);height:100%;border-left:1px solid color-mix(in srgb,var(--studio-muted) 70%,transparent);opacity:.68; }
  .insert { left:calc(-1 * var(--gap) / 2); top:auto; bottom:0; transform:translateX(-50%); font-size:12px; line-height:14px; color:var(--studio-accent); }
  .add,.folded { font-size:12px; }
  .tile.add {border-style:dashed;border-color:color-mix(in srgb,var(--studio-accent) 36%,var(--studio-line));}
  @container (max-width:170px) {
    .caption,.add,.folded {font-size:11px;}
    .transition {font-size:10px;padding-inline:1px;}
  }
  .shotBranch { padding-bottom:25px; }
  .addScene { padding-top:2px; }
}
</style>
