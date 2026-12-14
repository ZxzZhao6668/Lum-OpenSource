<template>
  <label class="sizeChoice">分辨率
    <select v-model="size" :aria-label="label" :disabled="disabled || !options.length">
      <option value="">模型默认</option>
      <option v-for="option in options" :key="option" :value="option">{{ option }}</option>
    </select>
  </label>
</template>
<script setup lang="ts">
defineProps<{ label: string; options: string[]; disabled?: boolean }>();
const size = defineModel<string>({ required: true });
</script>
<style scoped>
.sizeChoice { display: grid; gap: 4px; min-width: 0; }
select { min-width: 0; max-width: 100%; color: var(--lum-text); background: var(--lum-input); font: inherit; border: 1px solid var(--lum-line); border-radius: 6px; padding: 5px 9px; }
</style>
