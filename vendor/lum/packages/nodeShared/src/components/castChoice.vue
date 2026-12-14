<template>
  <details class="castChoice nodrag nowheel" @pointerdown.stop @keydown.stop>
    <summary>角色造型 · {{ active ? (missing ? '需核对' : selected.length + ' 人') : '未启用' }}</summary>
    <div class="control">
      <small>{{ active ? '按名字匹配，锁定后本节点沿用指定造型。定妆图需另行引用。' : '在导演手册开启项目设定和生图、视频提示词。' }}</small>
      <button type="button" @click="film.open()">导演手册</button>
    </div>
    <div v-if="!active && attach && Object.keys(pictures ?? {}).length" class="control" role="alert">已停用手册，请清空附图或开启手册。<button type="button" :disabled="disabled" @click="pictures={}">清空附图</button></div>
    <template v-if="active">
      <label v-for="role in roles" :key="role.id">
        <span>{{ role.name }}<small v-if="auto.has(role.id)"> · 已匹配</small></span>
        <select :disabled="disabled" :value="choices[role.id] || ''" :aria-label="role.name + '的剧情造型'" @change="set(role.id,($event.target as HTMLSelectElement).value)">
          <option value="">跟随手册{{ role.activeStage ? ' · ' + role.stages?.find(s=>s.id===role.activeStage)?.name : '' }}</option>
          <option value="base">锁定基础造型</option>
          <option v-for="stage in role.stages" :key="stage.id" :value="stage.id">锁定 · {{ stage.name }}</option>
          <option value="off">本镜不用</option>
        </select>
      </label>
      <label v-if="available.length">添加角色
        <select value="" aria-label="添加角色" :disabled="disabled" @change="set(($event.target as HTMLSelectElement).value,'base')">
          <option disabled value="">选择手册角色</option>
          <option v-for="role in available" :key="role.id" :value="role.id">{{ role.name }}</option>
        </select>
      </label>
      <div v-if="missing" role="alert" class="control">部分造型已移除，请重新选择。<button type="button" :disabled="disabled" @click="model={}">重置绑定</button></div>
      <div v-for="item in selected" :key="item.id" class="control">
        <small>{{ item.name }} · {{ item.appearance?.enabled ? '外观锁已开启' : '按条目文字' }}</small>
        <label v-if="attach && item.image"><input type="checkbox" :disabled="disabled" :checked="pictures?.[item.id]===item.image.path"
          @change="chooseImage(item.id,item.image.path,($event.target as HTMLInputElement).checked)">附上定妆图</label>
      </div>
      <div v-if="outdated" class="control" role="alert">定妆图或角色已改变，请重新勾选。<button type="button" :disabled="disabled" @click="pictures={}">清空附图</button></div>
    </template>
  </details>
</template>
<script setup lang="ts">
import { computed } from "vue";
import { useFilmMemory } from "../useFilmMemory";
import { castForPrompt, missingCast } from "../filmMemory";
const props = defineProps<{match: string; disabled?: boolean; attach?:boolean}>();
const pictures=defineModel<Record<string,string>>("pictures");
const model = defineModel<Record<string,string>>();
const film = useFilmMemory();
const book = computed(()=>film.read());
const active = computed(()=>book.value.enabled && book.value.media);
const choices = computed(()=>model.value ?? {});
const missing = computed(()=>missingCast(book.value,choices.value));
const auto = computed(()=>new Set(castForPrompt(book.value,props.match).map(item=>item.id)));
const selected = computed(()=>castForPrompt(book.value,props.match,choices.value));
const outdated = computed(()=>props.attach && Object.keys(pictures.value ?? {}).some(id=> !selected.value.some(entry=>entry.id===id && entry.image?.path===pictures.value?.[id])));
function chooseImage(id:string,path:string,on:boolean) {
  const next={...pictures.value};
  if(on) next[id]=path;
  else delete next[id];
  pictures.value=next;
}
const roles = computed(()=>book.value.entries.filter(e=>e.kind==="角色" && (auto.value.has(e.id) || Object.hasOwn(choices.value,e.id))));
const available = computed(()=>book.value.entries.filter(e=>e.kind==="角色" && !roles.value.includes(e)));
function set(id:string, value:string) {
  if (!id || props.disabled) return;
  const next = {...choices.value};
  if (value) next[id]=value;
  else delete next[id];
  model.value=next;
  if(props.attach && pictures.value?.[id]) chooseImage(id,"",false);
}
</script>
<style scoped>
.castChoice{font-size:12px;line-height:1.55;max-height:215px;overflow:auto}
summary{cursor:pointer;padding:4px 0;font-weight:600}
.control,label{display:flex;align-items:center;justify-content:space-between;gap:10px;margin:5px 0}
select,button{border:1px solid var(--el-border-color);background:var(--el-bg-color);color:inherit;border-radius:5px;padding:4px;max-width:62%;font:inherit;cursor:pointer}
button{white-space:nowrap}small{display:block;color:var(--el-text-color-secondary)}span{overflow-wrap:anywhere}
[role=alert]{color:var(--el-color-warning)}
</style>
