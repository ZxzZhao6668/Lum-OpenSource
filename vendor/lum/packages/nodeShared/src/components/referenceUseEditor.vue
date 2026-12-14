<template>
  <details v-if="rows.length" class="referenceUseEditor nodrag nowheel" @pointerdown.stop @keydown.stop>
    <summary>参考图用途与优先级 · {{ configured ? configured + '/' + rows.length + ' 已指定' : '按原提示词' }}<span v-if="conflicts.length"> · 用途重叠</span></summary>
    <small>用途可多选。强、中、弱写入提示词，实际遵循程度由模型决定。</small>
    <p v-if="conflicts.length" role="status">同级用途可能冲突。{{ conflicts.join('；') }}。若是同一主体，请调整优先级。不同人物可在提示词里注明图号。</p>
    <fieldset v-for="{source, number, use} in rows" :key="source.id" :disabled="disabled">
      <legend>图 {{ number }} {{ source.label }}</legend>
      <div class="useSettings">
        <img v-if="source.src" :src="source.src" alt="" draggable="false" />
        <button v-if="onDirect" type="button" @click="onDirect(source)">视觉导演</button>
        <select :aria-label="'图 ' + number + ' 优先级'" :value="use?.priority ?? ''" @change="setPriority(source, use, $event)">
          <option value="">默认</option>
          <option v-for="value in referencePriorities" :key="value" :value="value">优先级 · {{ value }}</option>
        </select>
        <button v-if="use" type="button" @click="update(source)">重置</button>
      </div>
      <div class="roleOptions" role="group" :aria-label="'图 ' + number + ' 参考用途'">
        <button v-for="role in referenceRoles" :key="role" type="button" :aria-pressed="use?.roles.includes(role) ?? false"
          @click="toggleRole(source, use, role)">{{ role }}</button>
      </div>
    </fieldset>
  </details>
</template>

<script setup lang="ts">
import { computed } from "vue";
import { referenceUseRows, referenceRoles, referencePriorities, normalizeReferenceUses, type ReferenceSource, type ReferenceUses } from "../referenceUse";

type Use = ReferenceUses[string];
const props = defineProps<{ sources: readonly ReferenceSource[]; disabled?: boolean; onDirect?: (source: ReferenceSource) => void }>();
const uses = defineModel<ReferenceUses>();
const rows = computed(() => referenceUseRows(props.sources, uses.value));
const configured = computed(() => rows.value.filter(row => row.use).length);
const conflicts = computed(() => {
  const groups = new Map<string, number[]>();
  for (const { number, use } of rows.value) {
    if (!use) continue;
    for (const role of use.roles) {
      const key = role + "（" + use.priority + "）";
      groups.set(key, [...groups.get(key) ?? [], number]);
    }
  }
  return [...groups].flatMap(([role, numbers]) => numbers.length > 1 ? ["图 " + numbers.join("、") + " 均指定了" + role] : []);
});

function update(source: ReferenceSource, use?: Use) {
  const next = normalizeReferenceUses(uses.value);
  if (use) next[source.id] = use;
  else delete next[source.id];
  uses.value = next;
}
function setPriority(source: ReferenceSource, use: Use | undefined, event: Event) {
  const priority = referencePriorities.find(value => value === (event.target as HTMLSelectElement).value);
  update(source, priority ? { priority, roles: use?.roles ?? [] } : undefined);
}
function toggleRole(source: ReferenceSource, use: Use | undefined, role: string) {
  const roles = new Set(use?.roles);
  if (!roles.delete(role)) roles.add(role);
  update(source, roles.size ? { roles: [...roles], priority: use?.priority ?? "中" } : undefined);
}
</script>

<style scoped>
.referenceUseEditor {
  box-sizing: border-box;
  min-width: 0;
  width: 100%;
  font-size: 12px;
  line-height: 1.55;
  text-align: left;
  overflow-wrap: anywhere;
  color: var(--lum-text, inherit);
  summary { cursor: pointer; padding: 5px 0; font-weight: 550; }
  summary span, p { color: var(--el-color-warning, #cc8936); }
  small { color: var(--lum-muted, inherit); font-size: 11px; }
  fieldset {
    display: grid;
    min-width: 0;
    margin: 8px 0;
    padding: 6px 8px 8px;
    gap: 7px;
    border: 1px solid var(--lum-border, #85858555);
    border-radius: 7px;
    legend { max-width: 100%; padding: 0 4px; font-weight: 550; }
    .useSettings, .roleOptions { display: flex; align-items: center; flex-wrap: wrap; gap: 5px; }
    img { width: 38px; height: 38px; border-radius: 4px; object-fit: cover; }
    select, button {
      width: auto;
      min-height: 25px;
      padding: 2px 7px;
      border: 1px solid var(--lum-border, #85858555);
      border-radius: 5px;
      background: var(--lum-panel, transparent);
      font: inherit;
      color: inherit;
      cursor: pointer;
      &:disabled { cursor: default; opacity: .65; }
      &:hover:enabled { border-color: var(--lum-accent, #468eda); }
      &[aria-pressed="true"] {
        background: color-mix(in srgb, var(--lum-accent, #468eda) 20%, transparent);
        border-color: var(--lum-accent, #468eda);
      }
    }
  }
}
</style>
