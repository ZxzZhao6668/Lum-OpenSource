<template>
  <el-button class="addButton" :icon="IconPlugConnected" @click="open = true">客户端订阅与 MCP 模型</el-button>
  <el-dialog v-model="open" title="客户端订阅与 MCP 模型" width="min(780px, calc(100vw - 32px))" alignCenter appendToBody destroyOnClose>
    <el-scrollbar maxHeight="66dvh">
      <template v-if="open">
        <clientSubscriptions />
        <el-divider />
        <mcpServers :initialKind="kind" />
      </template>
    </el-scrollbar>
  </el-dialog>
</template>

<script setup lang="ts">
import { defineAsyncComponent, ref } from "vue";
import { IconPlugConnected } from "@tabler/icons-vue";

defineProps<{ kind: "chat" | "image" }>();
const open = ref(false);
const clientSubscriptions = defineAsyncComponent(() => import("../mcp/clientSubscriptions.vue"));
const mcpServers = defineAsyncComponent(() => import("./mcpServers.vue"));
</script>
