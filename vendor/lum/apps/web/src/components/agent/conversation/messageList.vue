<template>
  <div class="messageViewport t-chat t-chat--normal">
    <div ref="messageList" class="messageList t-chat__list" role="region" aria-label="对话消息" tabindex="0">
      <section
        v-if="!messages.length && !disabled"
        class="welcomeMessage"
        :class="{ canvasWelcome: directorAvailable, directorWelcome: directorAvailable && directorLabel }"
        :aria-label="directorAvailable && directorLabel ? '导演执行' : '开始新对话'">
        <template v-if="directorAvailable && directorLabel">
          <slot name="directorSelector">
            <header class="welcomeHeader">
              <icon-movie class="directorGlyph" :size="36" aria-hidden="true" />
              <h2>{{ directorLabel }}</h2>
            </header>
          </slot>
          <button v-if="directorChoosing" type="button" class="directorPicker" :disabled="locked" @click="emit('openDirector')">全部导演 / 导入</button>
          <ul class="welcomeSuggestions" role="list">
            <li v-for="item in directorActions" :key="item.mode">
              <button type="button" class="welcomeSuggestion" :disabled="locked" @click="emit('directorPrompt', item.mode)">
                <component :is="item.icon" :size="16" aria-hidden="true" />
                <span>{{ item.label }}</span>
                <icon-chevron-right class="suggestionArrow" :size="15" aria-hidden="true" />
              </button>
            </li>
          </ul>
        </template>
        <template v-else-if="directorAvailable">
          <header class="welcomeHeader">
            <img class="welcomeLogo" src="/brand/lumLogo.png" alt="Lum 影纪" width="160" height="80" />
            <h2>今天想拍什么？</h2>
          </header>
          <ul class="welcomeSuggestions" role="list">
            <li v-for="item in canvasActions" :key="item.label">
              <button type="button" class="welcomeSuggestion" :disabled="locked" @click="item.action">
                <component :is="item.icon" :size="16" aria-hidden="true" />
                <span>{{ item.label }}</span>
                <icon-chevron-right class="suggestionArrow" :size="15" aria-hidden="true" />
              </button>
            </li>
          </ul>
        </template>
        <template v-else>
          <header class="welcomeHeader">
            <img class="welcomeLogo" src="/brand/lumLogo.png" alt="Lum 影纪" width="88" height="44" />
            <h2>今天想创作什么？</h2>
            <p>把故事、镜头和素材连到画布上</p>
          </header>
          <ul class="welcomeSuggestions" role="list">
            <li v-for="item in welcomeSuggestions" :key="item.label">
              <button type="button" class="welcomeSuggestion" :disabled="locked" @click="emit('fillPrompt', item.prompt)">
                <span class="suggestionIcon" aria-hidden="true"><component :is="item.icon" :size="18" /></span>
                <span class="suggestionContent"><strong>{{ item.label }}</strong><span>{{ item.description }}</span></span>
                <icon-chevron-right class="suggestionArrow" :size="16" aria-hidden="true" />
              </button>
            </li>
          </ul>
        </template>
      </section>
      <div v-else class="messageSpace" :style="{ height: `${messageVirtualizer.getTotalSize()}px` }">
        <div
          v-for="{ item, row } in visibleMessages"
          :key="item.id"
          :ref="measureMessage"
          :data-index="row.index"
          :data-message-id="item.id"
          :data-live-message="item.streaming || item.id === browserMessages.liveMessageId || undefined"
          class="messageRow"
          :style="{ transform: `translateY(${row.start}px)` }"
          :class="{ userMessage: item.role === 'user', editingMessage: editingId === item.id }">
          <chat-item :role="item.role" :variant="item.role === 'user' ? 'base' : 'text'" :textLoading="!!item.streaming && !compacting && !item.parts?.some(part => part.type === 'tool' || part.content)" animation="moving" @vue:mounted="measureMessage($event.el?.parentElement ?? null)" @vue:updated="measureMessage($event.el?.parentElement ?? null)">
            <template #content>
              <div class="messageContent">
                <details v-if="skillReads.has(item.id)" class="frameSummary">
                  <summary><icon-books :size="14" aria-hidden="true" />本轮读取 · {{ skillReads.get(item.id)?.names.size }} 项技能</summary>
                  <div>{{ [...(skillReads.get(item.id)?.names ?? [])].join('\n') }}</div>
                  <toolMessage v-for="read in skillReads.get(item.id)?.parts" :key="read.id" v-model:collapsed="read.collapsed" :tool="read.tool" :directory="directory" @copy="emit('copy', $event)" />
                </details>
                <span v-if="item.role === 'user' && item.delivery?.mode === 'steer'" class="steeringLabel" title="当前任务的补充引导，已完成的操作不会撤销"><icon-corner-down-right :size="14" aria-hidden="true" />引导</span>
                <div v-if="item.report" class="reportHeader"><icon-users-group :size="14" />{{ item.report.name }} 上报</div>
                <div v-if="item.agentMessage" class="reportHeader"><icon-users-group :size="14" />来自 {{ item.agentMessage.fromName }} 的消息</div>
                <template v-for="part in item.parts" :key="part.id">
                  <chat-reasoning v-if="part.type === 'thinking' && part.content" class="messageReasoning" :collapsed="part.collapsed ?? true" expandIconPlacement="left" @update:collapsed="part.collapsed = $event">
                    <template #expandIcon><component :is="(part.collapsed ?? true) ? IconChevronRight : IconChevronDown" :size="14" aria-hidden="true" /></template>
                    <template #header>
                      <span class="reasoningHeader">
                        <icon-atom :size="14" />
                        <span>思考</span>
                        <span v-if="part.duration !== undefined" class="thinkingDuration">{{ part.duration.toFixed(1) }} 秒</span>
                      </span>
                    </template>
                    <messageMarkdown v-if="!(part.collapsed ?? true)" :content="part.content" :streaming="!!item.streaming" :directory="directory" />
                  </chat-reasoning>
                  <p v-else-if="part.type === 'tool' && part.tool.name === projectProgressToolName && part.tool.status === 'error'" class="messageError" role="status">本次进度更新失败，仍保留上一次进度。</p>
                  <template v-else-if="part.type === 'tool' && part.tool.name === 'readLumSkill'">
                    <details v-if="part.tool.result && part.tool.result !== '未匹配到合适的技能'" class="frameSummary">
                      <summary><icon-books :size="14" aria-hidden="true" />{{ part.tool.result.includes('\n') ? part.tool.result.split('\n')[0] : '本轮技能' }}</summary>
                      <div>{{ part.tool.result.slice(part.tool.result.indexOf('\n') + 1) }}</div>
                    </details>
                  </template>
                  <details v-else-if="codexChat && part.type === 'tool' && part.tool.name === 'readLumFrames'" class="frameSummary">
                    <summary>{{ part.tool.result?.split('\n')[0] }} · 查看本轮资料</summary>
                    <div>{{ part.tool.result?.split('\n').slice(1).join('\n') }}</div>
                  </details>
                  <toolMessage v-else-if="part.type === 'tool' && part.tool.name !== projectProgressToolName && !isBrowserTool(part.tool) && !skillReads.get(item.id)?.parts.includes(part)" v-model:collapsed="part.collapsed" :tool="part.tool" :directory="directory" @copy="emit('copy', $event)" />
                  <messageMarkdown v-else-if="part.type === 'text' && part.content" :content="part.content" :streaming="!!item.streaming" :directory="directory" />
                </template>
                <attachmentList v-if="item.attachments?.length" :attachments="item.attachments" :directory="directory" :localPreviewOnly="codexChat" />
                <div v-if="item.role === 'user'" class="messageText"><mentionContent :content="item.content" :mentions="item.mentions" :directory="directory" /></div>
                <div v-if="item.error" class="messageError" role="alert">{{ item.error }}</div>
              </div>
            </template>
          </chat-item>
          <div v-if="!item.streaming" class="messageActions">
            <template v-if="editingId === item.id">
              <el-button text size="small" :disabled="busy || deletingId !== undefined || voiceActive" @click="emit('cancelEdit')"><icon-x :size="14" />取消</el-button>
              <span class="editingHint">正在下方编辑</span>
            </template>
            <template v-else>
              <el-button v-if="item.content" class="messageAction" text circle aria-label="复制消息" title="复制消息" @click="emit('copy', mentionPlainText(item.content, item.mentions))"><icon-copy :size="14" /></el-button>
              <template v-if="!codexChat && item.role === 'user'">
                <span v-if="item.revisionRequestId" class="editingHint">如需再次修改，请在画布中重新选择目标</span>
                <el-button v-else class="messageAction" text circle :disabled="locked || remoteRunning" aria-label="编辑消息" title="编辑消息" @click="emit('edit', item)"><icon-pencil :size="14" /></el-button>
              </template>
              <el-button v-if="!codexChat && !item.report && !item.agentMessage" class="messageAction" text circle :loading="branchingId === item.id" :disabled="locked || remoteRunning || !(item.entryId || item.replyTo)" aria-label="从此消息创建分支" title="从此消息创建分支" @click="emit('branch', item)"><icon-arrow-fork v-if="branchingId !== item.id" :size="14" style="transform: rotate(90deg)" aria-hidden="true" /></el-button>
              <el-button v-if="!codexChat && !item.report && !item.agentMessage" class="messageAction" text circle :loading="deletingId === item.id" :disabled="locked || remoteRunning" aria-label="删除消息" title="删除消息" @click="emit('delete', item)"><icon-trash v-if="deletingId !== item.id" :size="14" /></el-button>
            </template>
          </div>
          <browserPanel v-if="browserMessages.tools.has(item.id)" class="browserPreview" :tools="browserMessages.tools.get(item.id)!" :directory="directory" :active="active" :live="item.id === browserMessages.liveMessageId" />
        </div>
      </div>
    </div>
    <el-button v-if="messages.length && !atLatestMessage" class="scrollBottom" circle aria-label="回到最新消息" title="回到最新消息" @click="messageVirtualizer.scrollToEnd()"><icon-arrow-down :size="18" /></el-button>
  </div>
</template>

<script setup lang="ts">
import { computed, defineAsyncComponent, nextTick, onUpdated, ref, watch, type ComponentPublicInstance } from "vue";
import { defaultRangeExtractor, observeElementRect, useVirtualizer } from "@tanstack/vue-virtual";
import { IconArrowDown, IconArrowFork, IconAtom, IconBooks, IconChevronDown, IconChevronRight, IconCopy, IconCornerDownRight, IconFileImport, IconLayoutCollage, IconMovie, IconPencil, IconPhoto, IconScript, IconTrash, IconUsersGroup, IconVector, IconWand, IconX } from "@tabler/icons-vue";
import browserPanel from "@lum/tool-browser/panel";
import { isBrowserTool } from "@lum/tool-browser/client";
import type { AgentToolCall } from "@lum/server/agent/types";
import { projectProgressToolName } from "@lum/server/agent/projectProgress";
import chatReasoning from "@tdesign-vue-next/chat/es/chat-reasoning";
import messageMarkdown from "@/components/messageMarkdown.vue";
import attachmentList from "../attachmentList.vue";
import mentionContent from "../mentionContent.vue";
import { mentionPlainText } from "../mentionText";
import toolMessage from "../toolMessage.vue";
import type { AgentMessage, AgentMessagePart } from "../types";
import "tdesign-vue-next/es/style/index.css";
import "@tdesign-vue-next/chat/es/style/index.css";

const chatItem = defineAsyncComponent(() => import("@tdesign-vue-next/chat/es/chat-item"));
const props = defineProps<{ messages: AgentMessage[]; codexChat?: boolean; directory?: string; active: boolean; disabled: boolean; locked: boolean; busy: boolean; remoteRunning: boolean; compacting: boolean; editingId?: string; deletingId?: string; branchingId?: string; voiceActive: boolean; directorAvailable: boolean; directorLabel?: string; directorChoosing?: boolean }>();
const emit = defineEmits<{
  fillPrompt: [prompt: string];
  startScript: [];
  importStory: [];
  batchStoryboard: [];
  openDirector: [];
  directorPrompt: [mode: "refine" | "storyboard"];
  copy: [content: string];
  edit: [message: AgentMessage];
  branch: [message: AgentMessage];
  delete: [message: AgentMessage];
  cancelEdit: [];
}>();
const skillReads = computed(() => {
  type ToolPart = Extract<AgentMessagePart, { type: "tool" }>;
  const groups = new Map<string, { names: Set<string>; parts: ToolPart[] }>();
  if (props.codexChat) return groups;
  for (const message of props.messages) {
    for (const part of message.parts ?? []) {
      if (part.type !== "tool" || part.tool.name !== "skillOperator" || part.tool.status !== "success") continue;
      const args = part.tool.args;
      if (args?.action !== "read" || typeof args.name !== "string" || (args.path && args.path !== "SKILL.md")) continue;
      const group = groups.get(message.id) ?? { names: new Set<string>(), parts: [] as ToolPart[] };
      group.names.add(args.name);
      group.parts.push(part);
      groups.set(message.id, group);
    }
  }
  return groups;
});
const browserMessages = computed(() => {
  const groups = new Map<string, { id: string; tools: AgentToolCall[] }>();
  const taskIds = new Map<string, string>();
  let turnId: string | undefined;
  let liveMessageId: string | undefined;
  for (const message of props.messages) {
    if (message.role === "user") {
      const userId = message.entryId ?? message.id;
      const taskId = message.delivery?.taskMessageId ?? userId;
      taskIds.set(userId, taskId);
      if (taskId !== turnId) {
        turnId = taskId;
        liveMessageId = undefined;
      }
      continue;
    }
    const taskId = message.delivery?.taskMessageId ?? (message.replyTo ? taskIds.get(message.replyTo) ?? message.replyTo : undefined);
    if (taskId && taskId !== turnId) {
      turnId = taskId;
      liveMessageId = undefined;
    }
    const tools = message.parts?.flatMap(part => part.type === "tool" && isBrowserTool(part.tool) ? [part.tool] : []);
    if (!tools?.length) continue;
    const replyId = turnId ?? message.id;
    let group = groups.get(replyId);
    if (!group) { group = { id: message.id, tools: [] }; groups.set(replyId, group); }
    group.tools.push(...tools);
    liveMessageId = group.id;
  }
  return { tools: new Map([...groups.values()].map(group => [group.id, group.tools])), liveMessageId };
});
// 同轮浏览器调用共用该轮首条浏览器消息底部的画面，原始工具记录仍完整保留。
const displayedMessages = computed(() => props.messages.filter(message => browserMessages.value.tools.has(message.id) || message.role === "user" || message.error || message.report || message.agentMessage || message.attachments?.length ||
  !message.parts?.length || message.parts.some(part => part.type !== "tool" || !isBrowserTool(part.tool))));
const messageList = ref<HTMLDivElement>();
const atLatestMessage = ref(true);
let messageListInitialized = false;
let messageScrollOffset = 0;
const messageKeys = computed(() => displayedMessages.value.map(item => item.id));
// ACT: 只常驻当前轮的实时画面，历史浏览器消息仍按需挂载，避免长对话累积连接和 DOM。
const retainedMessages = computed(() => displayedMessages.value.flatMap((item, index) => item.streaming || item.id === props.editingId || item.id === browserMessages.value.liveMessageId ? [index] : []));
const messageVirtualizer = useVirtualizer<HTMLDivElement, HTMLDivElement>(computed(() => {
  const keys = messageKeys.value;
  const retained = retainedMessages.value;
  return {
    count: keys.length,
    getScrollElement: () => messageList.value ?? null,
    getItemKey: (index: number) => keys[index]!,
    estimateSize: () => 240,
    overscan: 3,
    paddingStart: 12,
    anchorTo: "end" as const,
    followOnAppend: true,
    scrollEndThreshold: 48,
    measureElement: (element, _entry, instance) => {
      const height = props.active ? element.offsetHeight : 0;
      if (height) return height;
      // active 先于祖先 v-show 恢复；隐藏时不能把零高度写入缓存。
      const index = instance.indexFromElement(element);
      return instance.itemSizeCache.get(instance.options.getItemKey(index)) ?? instance.options.estimateSize(index);
    },
    // ACT: v-show 隐藏时保留视口与行高，避免零尺寸清空正在输入的工具表单。
    observeElementRect: (instance, onChange) => observeElementRect(instance, rect => { if (rect.height) onChange(rect); }),
    rangeExtractor: range => [...new Set([...defaultRangeExtractor(range), ...retained])].sort((left, right) => left - right),
    onChange(instance) {
      if (!messageListInitialized || !props.active || !messageList.value?.clientHeight) return;
      atLatestMessage.value = instance.isAtEnd();
      messageScrollOffset = instance.scrollOffset ?? 0;
    },
  };
}));
const visibleMessages = computed(() => messageVirtualizer.value.getVirtualItems().map(row => ({ row, item: displayedMessages.value[row.index]! })));
// Vue 适配层未在尺寸更新后调用此钩子；占位高度提交后补偿被浏览器截断的滚动。
onUpdated(() => messageVirtualizer.value._willUpdate());
let messageMeasurePending = false;

function measureMessage(element: Element | ComponentPublicInstance | null) {
  const instance = messageVirtualizer.value;
  if (!(element instanceof HTMLDivElement) || !props.active || !element.offsetHeight || !atLatestMessage.value || !element.dataset.liveMessage) {
    instance.measureElement(element instanceof HTMLDivElement ? element : null);
    return;
  }
  const index = instance.indexFromElement(element);
  const height = element.offsetHeight;
  const changed = instance.itemSizeCache.get(instance.options.getItemKey(index)) !== height;
  instance.measureElement(element);
  // 滚动期间库可能跳过同步测量；在本次 DOM 提交内校正，避免画面随换行先下移再被拉回。
  instance.resizeItem(index, height);
  if (!changed || messageMeasurePending) return;
  messageMeasurePending = true;
  void nextTick(() => {
    messageMeasurePending = false;
    if (props.active && atLatestMessage.value) instance.scrollToEnd();
  });
}

watch([() => props.active, messageList], async ([active, element]) => {
  if (!active || !element) return;
  await nextTick();
  if (!props.active) return;
  if (!messageListInitialized || atLatestMessage.value) messageVirtualizer.value.scrollToEnd();
  else messageVirtualizer.value.scrollToOffset(messageScrollOffset);
  messageListInitialized = true;
}, { immediate: true, flush: "post" });
const canvasActions = [
  { label: "用预设写剧本", icon: IconScript, action: () => emit("startScript") },
  { label: "导入故事改编", icon: IconFileImport, action: () => emit("importStory") },
  { label: "批量创建分镜", icon: IconLayoutCollage, action: () => emit("batchStoryboard") },
];
const directorActions = [
  { label: "优化镜头语言", icon: IconWand, mode: "refine" },
  { label: "一句话生成分镜", icon: IconLayoutCollage, mode: "storyboard" },
] as const;
const welcomeSuggestions = [
  { label: "搭建创作画布", description: "把创意串成清晰的节点流程", icon: IconVector, prompt: "帮我搭建一个创作画布，先和我确认需要的节点与流程。" },
  { label: "梳理故事分镜", description: "拆解故事，安排画面与镜头", icon: IconMovie, prompt: "帮我把故事整理成分镜，先和我确认故事内容、时长和画面风格。" },
  { label: "生成图片素材", description: "为角色和场景寻找视觉方向", icon: IconPhoto, prompt: "帮我生成图片素材，先和我确认画面内容、风格和使用的模型。" },
];
</script>

<style lang="scss">
.agentConversation {
  .messageViewport {
    flex: 1;
    min-height: 0;

    .messageList {
      overflow-anchor: none;
      scrollbar-gutter: stable both-edges;
      scrollbar-width: thin;
      overscroll-behavior: contain;

      .welcomeMessage {
        display: flex;
        flex-direction: column;
        justify-content: center;
        box-sizing: border-box;
        width: 100%;
        max-width: 384px;
        min-height: 100%;
        margin-inline: auto;
        padding: 24px 20px;
        color: var(--el-text-color-primary);

        .welcomeHeader {
          margin-bottom: 20px;
          text-align: center;

          .welcomeLogo {
            display: block;
            margin: 0 auto 8px;
            object-fit: contain;
          }

          h2 { margin: 0; font-size: 20px; font-weight: 600; line-height: 1.4; }
          p { margin: 4px 0 0; font-size: 12px; line-height: 1.5; color: var(--el-text-color-regular); }
        }

        .welcomeSuggestions {
          display: grid;
          gap: 4px;
          padding: 0;
          margin: 0;
          list-style: none;

          .welcomeSuggestion {
            display: flex;
            align-items: center;
            gap: 10px;
            box-sizing: border-box;
            width: 100%;
            min-height: 48px;
            padding: 6px 8px;
            border: 1px solid transparent;
            border-radius: var(--ui-radius);
            background: transparent;
            color: inherit;
            font: inherit;
            text-align: left;
            cursor: pointer;

            &:enabled:hover {
              border-color: var(--el-border-color-lighter);
              background: var(--el-fill-color-light);
            }

            &:focus-visible { outline: 2px solid var(--lum-link); outline-offset: -2px; }
            &:disabled { opacity: 0.55; cursor: not-allowed; }

            .suggestionIcon {
              display: grid;
              flex: 0 0 32px;
              place-items: center;
              height: 32px;
              border: 1px solid var(--el-border-color-lighter);
              border-radius: var(--ui-radius);
              background: var(--el-fill-color-lighter);
              color: var(--el-text-color-regular);
            }

            .suggestionContent {
              display: flex;
              flex: 1;
              flex-direction: column;
              min-width: 0;
              overflow-wrap: anywhere;
              line-height: 1.45;

              strong { font-size: 13px; font-weight: 600; }
              span { font-size: 12px; color: var(--el-text-color-regular); }
            }

            .suggestionArrow { flex-shrink: 0; color: var(--el-text-color-secondary); }
          }
        }

        &.canvasWelcome {
          gap: 16px;
          max-width: 100%;
          padding: 20px 16px;

          &:not(.directorWelcome) { padding-bottom: clamp(20px, 5dvh, 52px); }

          .welcomeHeader {
            margin: 0;

            .welcomeLogo {
              width: min(50%, 112px);
              height: auto;
              margin-bottom: 10px;
            }
          }

          .welcomeSuggestions {
            align-self: center;
            width: min(100%, 276px);
            gap: 6px;

            .welcomeSuggestion {
              min-height: 40px;
              padding: 8px 12px;
              border: 1px solid var(--lum-line);
              background: color-mix(in srgb, var(--lum-surface) 75%, transparent);
              font-size: 13px;
              font-weight: 500;

              svg { flex-shrink: 0; color: var(--lum-link); }
              .suggestionArrow { color: var(--el-text-color-secondary); }
              &:enabled:hover {
                border-color: color-mix(in srgb, var(--lum-link) 35%, var(--lum-line));
                background: var(--lum-accent-soft);
              }
              span { flex: 1; min-width: 0; overflow-wrap: anywhere; }
            }
          }
        }

        &.directorWelcome {
          gap: 8px;
          padding-inline: 12px;

          .welcomeHeader .directorGlyph {
            display: block;
            margin: 0 auto 6px;
            color: var(--el-text-color-regular);
          }

          .directorPicker {
            align-self: center;
            padding: 6px 8px;
            border: 0;
            border-radius: var(--ui-radius);
            background: transparent;
            color: var(--el-text-color-regular);
            font: inherit;
            font-size: 12px;
            cursor: pointer;

            &:enabled:hover { background: var(--el-fill-color-light); }
            &:focus-visible { outline: 2px solid var(--lum-link); outline-offset: -2px; }
            &:disabled { opacity: 0.55; cursor: not-allowed; }
          }
        }
      }
    }

    .messageSpace {
      position: relative;
      width: 100%;
    }

    .scrollBottom {
      position: absolute;
      right: 16px;
      bottom: 12px;
      z-index: 1;
    }

    .messageRow {
      position: absolute;
      top: 0;
      left: 0;
      width: 100%;
      box-sizing: border-box;
      padding: 0 12px 12px;

      @media (hover: hover) {
        &:not(:hover):not(:has(:focus-visible)) {
          .messageActions {
            opacity: 0;
            pointer-events: none;
          }
        }
      }

      .messageActions {
        display: flex;
        align-items: center;
        gap: 4px;
        margin-top: 4px;

        .el-button {
          margin: 0;

          .tabler-icon {
            flex-shrink: 0;
          }
        }

        .messageAction {
          width: 24px;
          height: 24px;
          padding: 0;
          color: var(--el-text-color-secondary);
        }
      }

      .browserPreview { margin-top: 6px; }

      &.userMessage .messageActions {
        justify-content: flex-end;
      }

      &.editingMessage .t-chat__inner.user .t-chat__content .t-chat__detail {
        width: 100%;
        max-width: 100%;
        padding: 0;
        background: transparent;
      }
    }

    .t-chat__inner {
      margin-bottom: 0;

      .t-chat__content {
        min-width: 0;
        padding-top: 0;

        .t-chat__detail {
          width: 100%;
          max-width: 100%;
          padding: 0;
        }
      }

      &.user .t-chat__content .t-chat__detail {
        width: auto;
        box-sizing: border-box;
        max-width: 86%;
        padding: 8px 12px;
        border-radius: var(--lum-radius) var(--lum-radius) 4px var(--lum-radius);
        background: var(--lum-accent-soft);
      }
    }

    .messageContent {
      display: flex;
      flex-direction: column;
      gap: 4px;
      min-width: 0;
      overflow-wrap: anywhere;
      color: var(--el-text-color-primary);

      .steeringLabel {
        display: inline-flex;
        align-items: center;
        gap: 4px;
        align-self: flex-start;
        color: var(--el-text-color-secondary);
        font-size: 12px;
        line-height: 18px;
      }

      .messageReasoning {
        padding-top: 0;

        .t-collapse-panel__wrapper {
          background: transparent;

          .t-collapse-panel__header {
            padding: 2px 0;
            font-size: 13px;
            line-height: 20px;
          }

          .t-collapse-panel__icon {
            width: 16px;
            height: 20px;
            margin-right: 6px;
            color: var(--el-text-color-secondary);
          }

          .t-collapse-panel__body {
            background: transparent;

            .t-collapse-panel__content {
              padding: 4px 0 4px 22px;
              background: transparent;
              color: var(--el-text-color-secondary);
            }
          }
        }
      }

      .reasoningHeader {
        display: inline-flex;
        align-items: center;
        gap: 6px;
        color: var(--el-text-color-secondary);

        .thinkingDuration {
          font-variant-numeric: tabular-nums;
        }
      }

      .messageText {
        white-space: pre-wrap;
        font-size: 13px;
        line-height: 1.6;
      }

      .messageError {
        margin-top: 4px;
        padding: 8px 10px;
        border-inline-start: 2px solid var(--el-color-danger);
        border-radius: 4px;
        background: color-mix(in srgb, var(--el-color-danger) 7%, var(--lum-panel));
        color: var(--lum-text);
        font-size: 12px;
        line-height: 1.65;
        white-space: pre-wrap;
        user-select: text;
      }

      .reportHeader {
        display: flex;
        align-items: center;
        gap: 6px;
        color: var(--el-text-color-secondary);
        font-size: 12px;
      }

      .messageMarkdown {
        display: block;
        min-width: 0;
        max-width: 100%;
        font-size: 13px;
        line-height: 1.7;
        pre, table { overflow-x: auto; max-width: 100%; scrollbar-width: thin; }
        table { display: block; }
        img { max-width: 100%; height: auto; }
      }
    }
  }
}
.frameSummary {
  margin-block:6px; font-size:12px; color:var(--el-text-color-secondary);
  summary {
    cursor: pointer;
    svg { vertical-align: -2px; margin-right: 5px; }
    &:hover { color: var(--lum-text); }
  }
  > div { margin:5px 0; padding:8px; border-radius:8px; background:var(--lum-glass-input); white-space:pre-line; overflow-wrap:anywhere; }
}
</style>
