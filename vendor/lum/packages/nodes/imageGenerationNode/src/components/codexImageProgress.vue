<template>
  <div class="codexProgress" :class="{ delayed }">
    <div class="progressBody">
      <div class="identity">
        <modelLabel modelId="codex-image" label="Codex" />
        <span class="elapsed" role="timer"><span class="prefix">{{ activity.startedAt ? "已用时" : "本次等待" }}</span>{{ elapsed }}</span>
      </div>
      <div class="currentStep">{{ label }}</div>
      <div class="steps" aria-hidden="true">
        <template v-if="step >= 0">
          <div v-for="(item, index) in steps" :key="item.stage" class="step" :class="{ done: index < step, active: index === step }">
            <div class="track" /><span>{{ item.name }}</span>
          </div>
        </template>
        <div v-else class="step active"><div class="track" /></div>
      </div>
      <div v-if="batch || hint" class="detail"><span v-if="batch">{{ batch }}</span><span v-if="hint" role="status">{{ hint }}</span></div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, onScopeDispose, ref } from "vue";
import modelLabel from "@lum/node-shared/modelLabel";
import type { CodexImageActivity } from "@lum/node-shared/useNodeGeneration";

const props = defineProps<{ activity: CodexImageActivity; label: string; batch: string }>();
const steps = [
  { stage: "preparing", name: "准备" }, { stage: "connecting", name: "连接" },
  { stage: "generating", name: "绘图" }, { stage: "saving", name: "保存" },
];
const step = computed(() => steps.findIndex(item => item.stage === (props.activity.stage === "waiting" ? "connecting" : props.activity.stage)));
const openedAt = Date.now();
const now = ref(openedAt);
const timer = setInterval(() => { now.value = Date.now(); }, 1000);
onScopeDispose(() => clearInterval(timer));
const seconds = computed(() => Math.max(0, Math.floor((now.value - (props.activity.startedAt ?? openedAt)) / 1000)));
const elapsed = computed(() => [Math.floor(seconds.value / 60), seconds.value % 60].map(n => String(n).padStart(2, "0")).join(":"));
// 正常等待与状态查询失联分开提示，不因用时较长而重发请求。
const delayed = computed(() => !!props.activity.delayed);
const hint = computed(() => delayed.value ? "状态更新延迟" : seconds.value >= 120 ? "用时较长" : "");
</script>

<style scoped lang="scss">
.codexProgress {
  position: absolute;
  inset: 0;
  z-index: 4;
  container-type: size;
  display: grid;
  place-items: center;
  color: #f5f7f7;
  background: radial-gradient(ellipse at 12% 0%, #58d9b512, transparent 76%), #171a1cee;
  backdrop-filter: blur(8px);
  font: 12px/1.35 var(--lum-font-ui, sans-serif);
  --glow: #80ebcd;

  .progressBody {
    width: min(264px, 86%);
    display: grid;
    gap: clamp(6px, 6cqh, 14px);
    .identity, .detail { display: flex; align-items: center; justify-content: space-between; gap: 4px; }
    .identity {
      font-weight: 600;
      :deep(.modelIcon) { filter: brightness(0) invert(1); }
      .elapsed { font-weight: 400; color: #c0cbcf; font-variant-numeric: tabular-nums; }
      .prefix { margin-right: 5px; }
    }
    .currentStep { font-size: 14px; font-weight: 600; }
    .steps {
      display: flex;
      gap: 5px;
      .step {
        flex: 1;
        text-align: center;
        color: #a7b2ba;
        span { display: block; margin-top: 5px; font-size: 11px; }
        .track { height: 4px; border-radius: 4px; background: #ffffff24; }
        &.done .track { background: var(--glow); }
        &.active {
          color: var(--glow);
          .track {
            background: linear-gradient(100deg, #ffffff28 25%, var(--glow) 50%, #ffffff28 75%);
            background-size: 240% 100%;
            animation: codexFlow 1.85s ease-in-out infinite;
          }
        }
      }
    }
    .detail { font-size: 11px; color: #c0cbcf; font-variant-numeric: tabular-nums; }
  }
  &.delayed { --glow: #f5c272; .detail { color: var(--glow); } }
}
@keyframes codexFlow { from { background-position: 100% 0; } to { background-position: 0 0; } }
@container (max-width: 184px) {
  .codexProgress .progressBody .identity .prefix { display: none; }
}
@container (max-height: 112px) or (max-width: 155px) {
  .codexProgress .progressBody {
    gap: 4px;
    .steps .step span { display: none; }
    .currentStep { font-size: 12px; }
    .detail { flex-wrap: wrap; }
  }
}
@container (max-height: 70px) {
  .codexProgress .progressBody {
    .identity .prefix, .identity :deep(.modelIcon), .detail { display: none; }
  }
}
</style>
