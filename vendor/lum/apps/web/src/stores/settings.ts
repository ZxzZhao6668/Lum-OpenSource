import axios from "axios";
import { normalizeLocale } from "@lum/i18n";
import { computed, nextTick, ref, watch } from "vue";
import { ElMessage } from "element-plus";
import { invalidateNodeModels } from "@lum/nodes-scaffold/nodeAi";
import { canvasShortcutFields, defaultCanvasShortcuts, getShortcutBindings, isShortcutAllowed, normalizeShortcut, type CanvasShortcuts } from "@/lib/canvasShortcuts";
import { normalizeNodeMenu, type StoredNodeMenuItem } from "@lum/server/nodeMenu";
import { nodeToolPermissionsSchema } from "@lum/tool-canvas/runtime";
import type { ReasoningEfforts, ThinkingLevel } from "@lum/server/modelReasoning";
import "element-plus/es/components/message/style/css";

export const settings = ref<Record<string, unknown>>({});
export const agentNodeToolPermissions = computed(() => nodeToolPermissionsSchema.parse(settings.value.agentNodeTools ?? {}));
// ACT: 页面在 loadSettings 完成后才挂载，加载标记仅保留在设置初始化与自动保存内部。
let settingsReady = false;
let saveQueue = Promise.resolve();
let applyingSettings = false;

export const settingsStorage = {
  getItem(key: string) {
    const stores = settings.value.stores as Record<string, unknown> | undefined;
    if (stores && Object.hasOwn(stores, key)) return JSON.stringify(stores[key]);
    const legacyKey = key.replace(/^lum(?=[.:])/, "toonflow");
    if (legacyKey !== key && stores && Object.hasOwn(stores, legacyKey)) return JSON.stringify(stores[legacyKey]);
    // ACT: 只迁移当前来源可读取的旧缓存，保留原值；不同端口的 localStorage 不能互读。
    const value = localStorage.getItem(key) ?? (legacyKey === key ? null : localStorage.getItem(legacyKey));
    if (value !== null) settingsStorage.setItem(key, value);
    return value;
  },
  setItem(key: string, value: string) {
    settings.value.stores = { ...(settings.value.stores as Record<string, unknown> | undefined), [key]: JSON.parse(value) };
  },
};

export const defaultUiSettings = { theme: "light", language: "system", primaryColor: "#b7f45a", fontScale: 100, mobileScale: 75, radius: 12, startupAnimation: true, lumPalette: "lime", lumMotion: "full", lumGlass: true };
export const uiSettings = computed(() => {
  const raw = settings.value.ui;
  const ui = raw && typeof raw === "object" && !Array.isArray(raw) ? raw as Record<string, unknown> : {};
  return {
    language: normalizeLocale(ui.language) ?? "system" as const,
    theme: ui.theme === "light" || ui.theme === "dark" || ui.theme === "system" ? ui.theme : defaultUiSettings.theme,
    primaryColor: typeof ui.primaryColor === "string" && /^#[\da-f]{6}$/i.test(ui.primaryColor) && !(ui.lumPalette === undefined && ui.primaryColor.toLowerCase() === "#1a4a35") ? ui.primaryColor : defaultUiSettings.primaryColor,
    lumPalette: ui.lumPalette === "mono" ? "mono" : "lime",
    lumMotion: ui.lumMotion === "gentle" || ui.lumMotion === "off" ? ui.lumMotion : "full",
    lumGlass: ui.lumGlass !== false,
    fontScale: typeof ui.fontScale === "number" && Number.isFinite(ui.fontScale) ? Math.min(125, Math.max(85, ui.fontScale)) : defaultUiSettings.fontScale,
    mobileScale: typeof ui.mobileScale === "number" && Number.isFinite(ui.mobileScale) ? Math.min(100, Math.max(50, ui.mobileScale)) : defaultUiSettings.mobileScale,
    radius: typeof ui.radius === "number" && Number.isFinite(ui.radius) ? Math.min(16, Math.max(0, ui.radius)) : defaultUiSettings.radius,
    startupAnimation: ui.startupAnimation !== false,
  };
});

export function updateUiSettings(patch: Partial<typeof defaultUiSettings>) {
  const current = settings.value.ui;
  settings.value = { ...settings.value, ui: { ...(current && typeof current === "object" && !Array.isArray(current) ? current : {}), ...patch } };
}

export const generalSettings = computed(() => {
  const raw = settings.value.general;
  const general = raw && typeof raw === "object" && !Array.isArray(raw) ? raw as Record<string, unknown> : {};
  const shortcuts = general.canvasShortcuts && typeof general.canvasShortcuts === "object" && !Array.isArray(general.canvasShortcuts)
    ? general.canvasShortcuts as Record<string, unknown> : {};
  const savedBindings = new Map(canvasShortcutFields.flatMap(field => {
    const value = shortcuts[field.id];
    const binding = typeof value === "string" ? normalizeShortcut(value) : undefined;
    return binding !== undefined && isShortcutAllowed(field, binding) ? [[field.id, binding] as const] : [];
  }));
  return {
    nodeMenu: normalizeNodeMenu(general.nodeMenu),
    agentAutoSkillsEnabled: general.agentAutoSkillsEnabled !== false,
    agentNotificationsEnabled: general.agentNotificationsEnabled !== false,
    canvasCompositingEnabled: general.canvasCompositingEnabled === true,
    canvasEdgeAnimationEnabled: general.canvasEdgeAnimationEnabled !== false,
    canvasEdgeColorMode: general.canvasEdgeColorMode === "none" || general.canvasEdgeColorMode === "custom" ? general.canvasEdgeColorMode : "theme",
    canvasEdgeColor: typeof general.canvasEdgeColor === "string" && /^#[\da-f]{6}$/i.test(general.canvasEdgeColor) ? general.canvasEdgeColor : defaultUiSettings.primaryColor,
    canvasShortcuts: Object.fromEntries(canvasShortcutFields.map(field => {
      if (savedBindings.has(field.id)) return [field.id, savedBindings.get(field.id)];
      const binding = defaultCanvasShortcuts[field.id];
      const conflicts = canvasShortcutFields.some(other => other.gesture === field.gesture
        && getShortcutBindings(savedBindings.get(other.id) ?? "").some(value => getShortcutBindings(binding).includes(value)));
      return [field.id, conflicts ? "" : binding];
    })) as CanvasShortcuts,
  };
});

export function updateGeneralSettings(patch: Omit<Partial<typeof generalSettings.value>, "nodeMenu"> & { nodeMenu?: StoredNodeMenuItem[] }) {
  const current = settings.value.general;
  settings.value = { ...settings.value, general: { ...(current && typeof current === "object" && !Array.isArray(current) ? current : {}), ...patch } };
}

export type CustomProviderModel = { id: string; label: string; contextWindow?: number; maxOutputTokens?: number; reasoningEfforts?: ReasoningEfforts };
export type CustomProvider = { id: string; label: string; icon?: string; version?: string; apiUrl: string; apiKey: string; protocol: string; models: CustomProviderModel[] };
export const lumAccountToken = computed(() => {
  const account = settings.value.lumAccount as { token?: unknown } | null | undefined;
  return typeof account?.token === "string" ? account.token.trim() : "";
});
export const customProviders = computed<CustomProvider[]>(() => {
  const providers = Array.isArray(settings.value.customProviders) ? settings.value.customProviders : [];
  return providers.filter((item): item is CustomProvider => !!item && typeof item.id === "string" && typeof item.label === "string" && Array.isArray(item.models)
    && item.models.every((model: CustomProviderModel) => !!model && typeof model.id === "string" && typeof model.label === "string"));
});

type ResolvedAiModel = {
  providerId: string; providerLabel: string; modelId: string; label: string; protocol: string;
  contextWindow?: number; reasoningLevels: ThinkingLevel[]; isDefault?: boolean; supportsTools?: boolean; codexEfforts?: string[];
};
const resolvedModels = ref<ResolvedAiModel[]>([]);
let catalogRequest = 0;
const textChoices = computed(() => resolvedModels.value.map(model => ({
  ...model, value: JSON.stringify([model.providerId, model.modelId]),
})));
// 项目对话和子 Agent 没有独立的画布上下文，只有画布对话可以附加 Codex 选项。
export const modelChoices = computed(() => textChoices.value.filter(model => model.protocol !== "lum-codex"));
export const codexTextModels = computed(() => textChoices.value.filter(model => model.protocol === "lum-codex"));

async function loadModelCatalog() {
  const request = ++catalogRequest;
  const { data } = await axios.get<{ code: number; data: ResolvedAiModel[] }>(
    "/api/ai/models", { headers: { "Cache-Control": "no-cache", "x-lum-workspace": "1" } },
  );
  if (data.code !== 200 || !Array.isArray(data.data)) throw new Error("读取模型列表失败");
  if (request === catalogRequest) resolvedModels.value = data.data;
}

export function refreshMcpModels() {
  invalidateNodeModels("language");
  invalidateNodeModels("media");
  window.dispatchEvent(new Event("lum:provider-config-changed"));
  void loadModelCatalog().catch(() => ElMessage.error("刷新模型列表失败，请重新打开页面"));
}

export async function loadSettings() {
  if (settingsReady) return;
  const { data } = await axios.get("/api/settings/get", { headers: { "Cache-Control": "no-cache", "x-lum-workspace": "1" } });
  if (settingsReady) return;
  if (data.code !== 200 || !data.data || typeof data.data !== "object" || Array.isArray(data.data)) {
    throw new Error("读取设置失败");
  }
  settings.value = data.data;
  await loadModelCatalog();
  // 等初始化引发的监听执行完，再允许自动保存。
  await nextTick();
  settingsReady = true;
}

export function saveSettings(update?: (current: Record<string, unknown>) => Record<string, unknown> | undefined) {
  // ACT: 队列内读取最新配置再计算变更，确认成功后发布；仅协调当前页面的保存。
  const saving = saveQueue.then(async () => {
    const patch = update?.(settings.value);
    if (update && !patch) return false;
    const requestedSettings = { ...settings.value, ...patch };
    const providerFields = ["customProviders", "mediaProviderConfigs"] as const;
    const requestedProviders = providerFields.map(field => JSON.stringify(requestedSettings[field]));
    const requestedNodeMenu = JSON.stringify(((patch?.general ?? settings.value.general) as { nodeMenu?: unknown } | undefined)?.nodeMenu);
    const catalogVersion = catalogRequest;
    const { data } = await axios.put<{ code: number; data: { customProviders?: CustomProvider[]; mediaProviderConfigs?: Record<string, unknown>; nodeMenu?: StoredNodeMenuItem[] | null; aiModels?: ResolvedAiModel[] } | null }>(
      "/api/settings/save", { settings: requestedSettings }, { headers: { "x-lum-workspace": "1" } },
    );
    if (data.code !== 200) throw new Error("保存设置失败");
    if (data.data?.aiModels) {
      if (catalogVersion === catalogRequest) {
        ++catalogRequest;
        resolvedModels.value = data.data.aiModels;
      } else {
        void loadModelCatalog().catch(() => ElMessage.error("刷新模型列表失败，请重新打开页面"));
      }
    }
    const savedPatch = { ...patch };
    providerFields.forEach((field, index) => {
      const value = data.data?.[field];
      const current = JSON.stringify(settings.value[field]);
      const changed = Object.hasOwn(savedPatch, field);
      if (value !== undefined && (changed || current === requestedProviders[index])
        && JSON.stringify(changed ? savedPatch[field] : settings.value[field]) !== JSON.stringify(value)) savedPatch[field] = value;
    });
    if (Object.keys(savedPatch).length) {
      applyingSettings = true;
      try { settings.value = { ...settings.value, ...savedPatch }; }
      finally { applyingSettings = false; }
    }
    if (data.data && Object.hasOwn(data.data, "nodeMenu")
      && requestedNodeMenu === JSON.stringify((settings.value.general as { nodeMenu?: unknown } | undefined)?.nodeMenu)
      && requestedNodeMenu !== JSON.stringify(data.data.nodeMenu ?? undefined)) {
      applyingSettings = true;
      try {
        const general = { ...(settings.value.general as Record<string, unknown> | undefined) };
        if (data.data.nodeMenu?.length) general.nodeMenu = data.data.nodeMenu;
        else delete general.nodeMenu;
        settings.value = { ...settings.value, general };
      } finally { applyingSettings = false; }
    }
    if (Object.hasOwn(savedPatch, "customProviders")) invalidateNodeModels("language");
    if (Object.hasOwn(savedPatch,"modelDefaults")) {invalidateNodeModels("language");invalidateNodeModels("media");}
    if (Object.hasOwn(savedPatch, "mediaProviderConfigs") || Object.hasOwn(savedPatch,"modelDefaults")) {
      window.dispatchEvent(new Event("lum:provider-config-changed"));
    }
    return true;
  });
  saveQueue = saving.then(() => {}, () => {});
  return saving;
}

watch(settings, () => {
  if (!settingsReady || applyingSettings) return;
  void saveSettings().catch(() => { ElMessage.error("设置保存失败，请稍后重试"); });
}, { deep: true, flush: "sync" });
