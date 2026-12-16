import { defineStore } from "pinia";
import { computed, ref } from "vue";
import axios from "axios";
import type { AgentAttachment } from "@/components/agent/types";

export type Project = {
  directory: string;
  name: string;
  lastOpenedAt: number;
};

export const useWorkspaceStore = defineStore("workspace", () => {
  const standaloneProject = ref<Project | null>(null);
  const embeddedProject = ref<Project | null>(null);
  const embeddedNameEditable = ref(false);
  const savingName = ref(false);
  let pendingRename: Promise<void> | undefined;
  const project = computed(() => embeddedProject.value ?? standaloneProject.value);
  const projectList = ref<Project[]>([]);
  const projectLoading = ref(false);
  const projectLoadingDrawn = ref(false);
  const projectLoadingVisible = ref(false);
  // submit 为 false 时只填入输入框，由用户补充后自己发送（剧本设定器、选区「添加到聊天」）。
  const pendingAgentMessage = ref<{ directory: string; source?: "canvas"; prompt: string; attachments?: AgentAttachment[]; model?: string; reasoningEffort?: string; submit?: boolean } | null>(null);

  async function validateProjectDirectory(path: string, signal?: AbortSignal) {
    const { data } = await axios.get<{ code: number; data?: { directory: string }; message?: string }>("/api/workspaces/check", {
      params: { directory: path }, headers: { "x-lum-workspace": "1" }, signal,
    });
    signal?.throwIfAborted();
    if (data.code !== 200 || !data.data?.directory) throw new Error(data.message || "工作目录校验失败");
    return data.data.directory;
  }

  function recordProject(checkedDirectory: string, previousDirectory: string, name?: string) {
    const existing = projectList.value.find(project => project.directory === previousDirectory)
      ?? projectList.value.find(project => project.directory === checkedDirectory);
    const added = { directory: checkedDirectory, name: name?.trim() || existing?.name || checkedDirectory.split(/[\\/]/).filter(Boolean).at(-1) || checkedDirectory, lastOpenedAt: Date.now() };
    projectList.value = [
      added,
      ...projectList.value.filter(item => item.directory !== previousDirectory && item.directory !== checkedDirectory),
    ];
    return added;
  }

  async function addProject(path: string, name?: string, signal?: AbortSignal, previousDirectory = path) {
    return recordProject(await validateProjectDirectory(path, signal), previousDirectory, name);
  }

  async function openProject(path: string, previousDirectory = path, signal?: AbortSignal) {
    activateProject(await validateProjectDirectory(path, signal), previousDirectory);
  }

  function activateProject(directory: string, previousDirectory = directory) {
    standaloneProject.value = recordProject(directory, previousDirectory);
    embeddedProject.value = null;
    pendingAgentMessage.value = null;
  }

  function activateEmbeddedProject(directory: string) {
    const folder = directory.split(/[\\/]/).filter(Boolean).at(-1);
    const savedName = projectList.value.find(project => project.directory === directory)?.name.trim();
    // 关联项目的目录末段是内部编号，名称由主界面或已保存的项目记录提供。
    const name = savedName && savedName !== folder ? savedName : "";
    embeddedProject.value = { directory, name, lastOpenedAt: Date.now() };
    pendingAgentMessage.value = null;
  }

  function renameProject(path: string, name: string) {
    if (!name.trim()) return;
    if (embeddedProject.value?.directory === path) {
      embeddedProject.value = { ...embeddedProject.value, name: name.trim() };
      return;
    }
    const target = projectList.value.find(item => item.directory === path);
    if (!target) return;
    target.name = name.trim();
    if (standaloneProject.value?.directory === path) standaloneProject.value = target;
  }

  function saveProjectName(path: string, name: string, origin: string, projectId: string) {
    if (pendingRename) return pendingRename;
    const target = project.value;
    if (!target || path !== target.directory || !name.trim() || target.name === name.trim()) return;
    if (!embeddedProject.value) return renameProject(path, name);
    if (!origin || !embeddedNameEditable.value || path.split(/[\\/]/).at(-1) !== projectId) return;
    savingName.value = true;
    pendingRename = new Promise<void>((resolve, reject) => {
      const { port1, port2 } = new MessageChannel();
      function warn(event: BeforeUnloadEvent) {
        event.preventDefault();
        event.returnValue = "";
      }
      function close() {
        window.clearTimeout(timer);
        window.removeEventListener("beforeunload", warn);
        port1.close();
      }
      const timer = window.setTimeout(() => {
        close();
        reject(Error("未收到项目改名结果，请回到项目列表核对名称"));
      }, 10000);
      window.addEventListener("beforeunload", warn);
      port1.onmessage = ({ data }) => {
        close();
        if (data?.name !== name.trim()) return reject(Error(data?.error || "修改项目名称失败"));
        if (embeddedProject.value?.directory === path) renameProject(path, data.name);
        resolve();
      };
      window.parent.postMessage({ type: "lum:renameProject", projectId, name, previousName: target.name }, origin, [port2]);
    }).finally(() => {
      savingName.value = false;
      pendingRename = undefined;
    });
    return pendingRename;
  }

  function removeProject(path: string) {
    projectList.value = projectList.value.filter(item => item.directory !== path);
    if (standaloneProject.value?.directory === path) standaloneProject.value = null;
  }

  return { project, standaloneProject, embeddedProject, projectList, projectLoading, projectLoadingDrawn, projectLoadingVisible, pendingAgentMessage, addProject, openProject, validateProjectDirectory, activateProject, activateEmbeddedProject, renameProject, removeProject, embeddedNameEditable, savingName, saveProjectName, flushProjectName: () => pendingRename };
}, {
  persist: {
    key: "lum.projectList",
    pick: ["standaloneProject", "projectList"],
    storage: {
      getItem: key => localStorage.getItem(key),
      setItem(key, value) {
        // Host frames must not overwrite the standalone catalog with a stale snapshot.
        if (window.parent === window || !new URLSearchParams(location.search).has("project")) {
          localStorage.setItem(key, value);
        }
      },
    },
    beforeHydrate({ store }) {
      // Keep the last standalone project from the old persistence format.
      try {
        const saved = JSON.parse(localStorage.getItem("lum.projectList") ?? "null");
        if (saved && !("standaloneProject" in saved) && saved.project) store.$patch({ standaloneProject: saved.project });
      } catch { /* A malformed saved entry is ignored by the storage plugin. */ }
    },
  },
});
