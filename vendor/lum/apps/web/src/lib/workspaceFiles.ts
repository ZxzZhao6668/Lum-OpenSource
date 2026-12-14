import axios from "axios";
import { actualPlatform } from "./platform";
import { toValue, type MaybeRefOrGetter } from "vue";
import { useWorkspaceStore } from "@/stores/workspace";
import { registerApiLanguage } from "@/lib/i18n";

type WorkspaceEntry = { name: string; path: string; type: "file" | "directory" };
export const boardProjectPath = "分镜作品.json";
export function isStoryboardStoragePath(path: string, directory: string) {
  const normalized = normalizePath(path);
  return (/^(?:[a-z]:[\\/]|\\\\|\/\/)/i.test(directory) ? normalized.toLowerCase() : normalized) === boardProjectPath;
}

export type TextSnapshot = { text: string; canvasFileKey?: string; revision: string; encoding: "utf-8" | "utf-8-bom" | "utf-16le" | "utf-16be" };
export type WorkspaceImageMetadata = { sizeBytes: number; width?: number; height?: number };
export class WorkspaceImageMetadataUnavailable extends Error {
  constructor() { super("当前工作区服务不支持读取图片信息"); }
}
const client = axios.create({ baseURL: "/api/workspaces/files", headers: { "x-lum-workspace": "1" } });
registerApiLanguage(client);
const fileUrls = new Map<string, { directory: string; path: string; url: Promise<string>; users: number; controller?: AbortController }>();

function normalizePath(path: string) {
  return path.replaceAll("\\", "/").split("/").filter(part => part && part !== ".").join("/");
}

export function newCanvasKey() {
  return Array.from(crypto.getRandomValues(new Uint8Array(32)), byte => byte.toString(16).padStart(2, "0")).join("");
}

function moveCanvasPreferences(directory: string, source: string, target: string) {
  const from = normalizePath(source), to = normalizePath(target);
  if (!from || from === to) return;
  try {
    for (const key of Object.keys(localStorage)) {
      const prefix = /^lum\.canvasAgent\.(model|session|effort)\./.exec(key)?.[0];
      if (!prefix) continue;
      let scope: unknown;
      try { scope = JSON.parse(key.slice(prefix.length)); } catch { continue; }
      if (!Array.isArray(scope) || scope[0] !== directory || typeof scope[1] !== "string") continue;
      if (scope[1] !== from && !scope[1].startsWith(from + "/")) continue;
      const value = localStorage.getItem(key);
      if (value === null) continue;
      scope[1] = to + scope[1].slice(from.length);
      localStorage.setItem(prefix + JSON.stringify(scope), value);
      localStorage.removeItem(key);
    }
  } catch { /* 偏好存储不可用时不能把已经完成的文件移动报告为失败。 */ }
}

function cachePath(path: string) {
  return normalizePath(path).toLowerCase();
}

function invalidateUrls(directory: string, path: string) {
  // ACT: 仅失效时保守合并路径写法；实际读取仍交服务端校验，区分大小写的文件最多多读一次。
  directory = cachePath(directory);
  path = cachePath(path);
  for (const [key, entry] of fileUrls) {
    const entryPath = cachePath(entry.path);
    if (cachePath(entry.directory) === directory && (entryPath === path || entryPath.startsWith(`${path}/`))) fileUrls.delete(key);
  }
}

export default function useWorkspaceFiles(directory?: MaybeRefOrGetter<string | undefined>) {
  const workspace = directory === undefined ? useWorkspaceStore() : undefined;
  function getDirectory() {
    const path = directory === undefined ? workspace?.project?.directory : toValue(directory);
    if (!path) throw new Error("请先选择工作目录");
    return path;
  }

  async function list(path = "", signal?: AbortSignal) {
    const { data } = await client.get<{ data: { directory: string; empty: boolean; entries: WorkspaceEntry[] } }>("/list", { params: { directory: getDirectory(), path }, signal });
    return data.data;
  }

  async function read(path: string) {
    const { data } = await client.get<ArrayBuffer>("/read", { params: { directory: getDirectory(), path }, responseType: "arraybuffer" });
    return data;
  }

  function readBlob(path: string, mimeType: string, maxBytes: number, signal: AbortSignal) {
    return readBoundedBlob(getDirectory(), path, mimeType, maxBytes, signal);
  }

  async function inspectBinary(path: string, signal?: AbortSignal): Promise<{ path: string; sha256: string; size: number }> {
    const { data } = await client.get<{ data: { path: string; sha256: string; size: number } }>("/read", { params: { directory: getDirectory(), path, inspect: true }, signal });
    return data.data;
  }

  async function readImageMetadata(path: string, signal?: AbortSignal): Promise<WorkspaceImageMetadata> {
    const query = new URLSearchParams({ directory: getDirectory(), path, imageMetadata: "true" });
    const response = await fetch(`/api/workspaces/files/read?${query}`, {
      headers: { "x-lum-workspace": "1", Accept: "application/json" }, signal,
    });
    const json = /^application\/(?:[\w.-]+\+)?json(?:\s*;|$)/i.test(response.headers.get("content-type") ?? "");
    if (!response.ok || !json) {
      await response.body?.cancel().catch(() => {});
      signal?.throwIfAborted();
      if (response.ok) throw new WorkspaceImageMetadataUnavailable();
      throw new Error(`读取图片信息失败（HTTP ${response.status}）`);
    }
    const metadata = (await response.json() as { data?: WorkspaceImageMetadata } | null)?.data;
    if (!metadata || !Number.isSafeInteger(metadata.sizeBytes) || metadata.sizeBytes < 0) throw new Error("无法读取图片信息");
    return metadata;
  }

  async function importImage(url: string) {
    const { data } = await client.post<{ data: { path: string; mimeType: string } }>("/importImage", { directory: getDirectory(), url });
    return data.data;
  }

  async function cloneProject(project: { url: string; name: string }, signal?: AbortSignal) {
    const { data } = await client.post<{ data: { directory: string } }>("/clone", { directory: getDirectory(), ...project }, { baseURL: "/api/workspaces", signal });
    return data.data;
  }

  async function exportZip(signal?: AbortSignal) {
    const { data } = await client.get<Blob>("/export", { params: { directory: getDirectory() }, responseType: "blob", signal });
    return data;
  }

  function acquireUrl(path: string, mimeType?: string, revision?: string, maxBytes?: number) {
    const directory = getDirectory();
    const key = JSON.stringify([directory, path, mimeType, revision, maxBytes]);
    let entry = fileUrls.get(key);
    if (!entry) {
      const controller = maxBytes === undefined ? undefined : new AbortController();
      const url = maxBytes === undefined ? client.get<Blob>("/read", { params: { directory, path }, responseType: "blob" })
        .then(({ data }) => URL.createObjectURL(mimeType ? new Blob([data], { type: mimeType }) : data))
        : readBoundedBlob(directory, path, mimeType, maxBytes, controller!.signal).then(blob => URL.createObjectURL(blob));
      entry = { directory, path, url, users: 0, controller };
      fileUrls.set(key, entry);
      const current = entry;
      void url.catch(() => { if (fileUrls.get(key) === current) fileUrls.delete(key); });
    }
    const current = entry;
    current.users++;
    let released = false;
    return {
      url: current.url,
      release() {
        if (released) return;
        released = true;
        if (--current.users) return;
        if (fileUrls.get(key) === current) fileUrls.delete(key);
        current.controller?.abort();
        // 等待中的读取也要在最后一个使用者离开后释放，不撤销其他节点仍使用的 URL。
        void current.url.then(url => URL.revokeObjectURL(url), () => {});
      },
    };
  }

  async function readBoundedBlob(directory: string, path: string, mimeType: string | undefined, maxBytes: number, signal: AbortSignal) {
    const query = new URLSearchParams({ directory, path });
    const response = await fetch(`/api/workspaces/files/read?${query}`, { headers: { "x-lum-workspace": "1" }, signal });
    const limitError = `文件超过本次读取上限 ${Math.floor(maxBytes / 1024 ** 2)} MB`;
    if (!response.ok || !response.body || Number(response.headers.get("content-length")) > maxBytes) {
      await response.body?.cancel();
      throw Error(response.ok ? limitError : "无法读取工作区文件");
    }
    const reader = response.body.getReader(), parts: BlobPart[] = [];
    let size = 0;
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        size += value.byteLength;
        if (size > maxBytes) throw Error(limitError);
        parts.push(value);
      }
      signal.throwIfAborted();
      if (!size) throw Error("工作区文件为空");
      return new Blob(parts, { type: mimeType ?? response.headers.get("content-type") ?? "" });
    } finally { await reader.cancel().catch(() => {}); reader.releaseLock(); }
  }

  async function readText(path: string, maxBytes?: number, signal?: AbortSignal) {
    if (maxBytes !== undefined && (!Number.isSafeInteger(maxBytes) || maxBytes < 1)) throw new Error("读取字节数必须为正整数");
    try {
      const { data } = await client.get<string>("/read", {
        params: { directory: getDirectory(), path }, responseType: "text", transformResponse: [], signal,
        headers: maxBytes === undefined ? undefined : { Range: `bytes=0-${maxBytes - 1}` },
      });
      return data;
    } catch (error) {
      if (maxBytes !== undefined && axios.isAxiosError(error) && error.response?.status === 416 && error.response.headers["content-range"] === "bytes */0") return "";
      throw error;
    }
  }

  async function readJson<T = unknown>(path: string, signal?: AbortSignal): Promise<T> {
    const text = await readText(path, undefined, signal);
    signal?.throwIfAborted();
    return JSON.parse(text);
  }

  async function readTextSnapshot(path: string, options?: { maxBytes?: number; signal?: AbortSignal; canvasIdentity?: boolean }): Promise<TextSnapshot> {
    if (options?.maxBytes !== undefined && (!Number.isSafeInteger(options.maxBytes) || options.maxBytes < 1)) throw new Error("读取字节数必须为正整数");
    const { data } = await client.get<{ data: TextSnapshot }>("/read", {
      params: { directory: getDirectory(), path, snapshot: true, canvasIdentity: options?.canvasIdentity || undefined, maxBytes: options?.maxBytes }, signal: options?.signal,
    });
    return data.data;
  }

  async function readWordText(path: string, signal?: AbortSignal): Promise<string> {
    const { data } = await client.get<{ data: { text: string } }>("/read", {
      params: { directory: getDirectory(), path, wordText: true }, signal,
    });
    if (typeof data?.data?.text !== "string") throw new Error("当前工作区服务不支持读取 Word 正文，请更新后重试");
    return data.data.text;
  }

  async function writeTextSnapshot(path: string, text: string, snapshot: Pick<TextSnapshot, "revision" | "encoding">, storage?: "storyboard") {
    const directory = getDirectory();
    const { data } = await client.put<{ data: { revision: string } }>("/write", text, {
      params: { directory, path, expectedRevision: snapshot.revision, encoding: snapshot.encoding, storage },
      headers: { "Content-Type": "application/octet-stream" },
    });
    invalidateUrls(directory, path);
    return data.data.revision;
  }

  async function write(path: string, content: string | Blob | ArrayBuffer, exclusive = false, signal?: AbortSignal) {
    const directory = getDirectory();
    await client.put("/write", content, { params: { directory, path, exclusive }, signal, headers: { "Content-Type": "application/octet-stream" } });
    invalidateUrls(directory, path);
  }

  function writeStoryboard(text: string): Promise<void>;
  function writeStoryboard(text: string, snapshot: Pick<TextSnapshot, "revision" | "encoding">): Promise<string>;
  async function writeStoryboard(text: string, snapshot?: Pick<TextSnapshot, "revision" | "encoding">): Promise<string | void> {
    if (snapshot) return writeTextSnapshot(boardProjectPath, text, snapshot, "storyboard");
    const directory = getDirectory();
    await client.put("/write", text, { params: { directory, path: boardProjectPath, exclusive: true, storage: "storyboard" }, headers: { "Content-Type": "application/octet-stream" } });
    invalidateUrls(directory, boardProjectPath);
  }

  function writeJson(path: string, data: unknown, exclusive = false) {
    if (exclusive && data && typeof data === "object" && "lumCanvas" in data && data.lumCanvas === true && !("codexCanvasKey" in data)) {
      data = { ...data, codexCanvasKey: newCanvasKey() };
    }
    return write(path, `${JSON.stringify(data, null, 2)}\n`, exclusive);
  }

  function createInitialCanvas() {
    return writeJson("画布1.json", { lumCanvas: true, nodes: [], edges: [], viewport: { x: 0, y: 0, zoom: 1 } }, true);
  }

  async function rename(path: string, target: string) {
    const directory = getDirectory();
    await client.post("/rename", { directory, path, target });
    moveCanvasPreferences(directory, path, target);
    invalidateUrls(directory, path);
    invalidateUrls(directory, target);
  }

  async function copy(path: string, target: string) {
    const directory = getDirectory();
    await client.post("/copy", { directory, path, target });
    invalidateUrls(directory, target);
  }

  async function reveal(path: string) {
    if (actualPlatform.isRemoteConnection) throw new Error("远程项目文件无法在本机文件管理器中定位，请下载或导出后查看。");
    if (actualPlatform.isMobile) throw new Error("移动端暂不支持在文件管理器中定位项目文件，请使用下载或导出保存文件。");
    await client.post("/reveal", { directory: getDirectory(), path });
  }

  async function remove(path: string, recursive = false) {
    const directory = getDirectory();
    await client.delete("/remove", { data: { directory, path, recursive } });
    invalidateUrls(directory, path);
  }

  async function mkdir(path: string) {
    await client.post("/mkdir", { directory: getDirectory(), path });
  }

  // ACT: 当前目录逐次读取；跨 await 或防抖的操作传入目录字符串，固定本次目标。
  return { list, read, readBlob, inspectBinary, readImageMetadata, importImage, cloneProject, exportZip, acquireUrl, readText, readJson, readTextSnapshot, readWordText, writeTextSnapshot, write, writeJson, writeStoryboard, createInitialCanvas, rename, copy, reveal, remove, mkdir };
}
