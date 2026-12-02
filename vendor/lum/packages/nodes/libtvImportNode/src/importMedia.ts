import type { WorkspaceFiles } from "@lum/nodes-scaffold/runtime";
import type { ImportGraph } from "./importGraph";

export type SourceNode = ImportGraph["nodes"][number] & { mediaTicket?: string; hasAsset?: boolean; detailStatus?: string };
export type SourceGraph = { nodes: SourceNode[]; edges: ImportGraph["edges"] };

const extensions: Record<string, string> = {
  "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "image/gif": "gif", "image/avif": "avif",
  "image/bmp": "bmp", "image/tiff": "tif", "audio/aac": "aac", "audio/webm": "webm", "audio/opus": "opus",
  "video/ogg": "ogv", "video/x-matroska": "mkv", "audio/x-flac": "flac", "audio/x-m4a": "m4a",
  "video/mp4": "mp4", "video/webm": "webm", "video/quicktime": "mov", "audio/wav": "wav",
  "audio/x-wav": "wav", "audio/mpeg": "mp3", "audio/ogg": "ogg", "audio/mp4": "m4a", "audio/flac": "flac",
};

function alreadyExists(error: unknown) {
  return (error as { response?: { data?: { data?: { code?: string } } } })?.response?.data?.data?.code === "EEXIST";
}

export async function copyMedia(graph: SourceGraph, files: WorkspaceFiles, outside: AbortSignal, progress: (done: number, total: number) => void) {
  const items = graph.nodes.filter(n => n.mediaTicket);
  const failures: { id: string; title: string; reason: string }[] = [];
  if (!items.length) return failures;
  const stop = new AbortController();
  const signal = AbortSignal.any([outside, stop.signal]);
  for (const folder of ["assets", "assets/libtv"]) {
    try { await files.mkdir(folder); } catch (error) { if (!alreadyExists(error)) throw error; }
  }
  let done = items.filter(n => n.media).length;
  const pending = items.filter(n => !n.media);
  progress(done, items.length);
  let next = 0;
  async function copyNext() {
    while (next < pending.length) {
      signal.throwIfAborted();
      const node = pending[next++];
      let bytes: ArrayBuffer;
      let mimeType: string;
      try {
        const response = await fetch("/api/libtv/media", { method: "POST", signal,
          headers: { "Content-Type": "application/json", "x-lum-workspace": "1" },
          body: JSON.stringify({ token: node.mediaTicket }),
        });
        if (!response.ok) {
          const message = (await response.json().catch(() => null))?.message;
          throw new Error(message || `素材下载失败（HTTP ${response.status}）`);
        }
        mimeType = response.headers.get("content-type")?.split(";")[0].trim().toLowerCase() ?? "";
        if (!Object.hasOwn(extensions, mimeType)) throw new Error(`Lum 无法保存这种素材格式（${mimeType}）。`);
        const family = node.kind.toLowerCase().replace(/generation(node)?$/, "").replace(/node$/, "");
        if (["image", "video", "audio"].includes(family) && !mimeType.startsWith(family + "/")) throw new Error(`素材类型 ${mimeType} 与 ${family} 节点不符。`);
        bytes = await response.arrayBuffer();
        if (!bytes.byteLength) throw new Error("素材内容为空。");
      } catch (error) {
        signal.throwIfAborted();
        failures.push({ id: node.id, title: node.title || node.kind, reason: error instanceof Error ? error.message : "素材下载失败。" });
        progress(++done, items.length);
        continue;
      }
      const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
      const hash = Array.from(digest, byte => byte.toString(16).padStart(2, "0")).join("");
      const path = `assets/libtv/${hash}.${extensions[mimeType]}`;
      signal.throwIfAborted();
      try { await files.write(path, bytes, true); } catch (error) {
        if (!alreadyExists(error)) throw new Error(`工作区素材写入失败：${error instanceof Error ? error.message : String(error)}`);
        const existing = await files.inspectBinary(path, signal);
        if (existing.sha256.toLowerCase() !== hash) throw new Error("工作区的同名素材与下载内容不一致。");
      }
      node.media = { path, mimeType };
      progress(++done, items.length);
    }
  }
  // Let in-flight writes settle before exposing a retry.
  const workers = Array.from({ length: Math.min(2, pending.length) }, () => copyNext().catch(error => { stop.abort(error); throw error; }));
  await Promise.allSettled(workers);
  signal.throwIfAborted();
  return failures;
}
