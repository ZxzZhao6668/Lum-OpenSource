import type { AssetPicture, AssetSource } from "@lum/node-shot-script/assetTransfer";
import axios from "axios";
import useWorkspaceFiles from "@/lib/workspaceFiles";
import { adoptedRecord, assetReferenceName, characterReferenceAsset, importLegacyEntries } from "./boardAssetCatalog";
import { isBoardAssetPath, type BoardProject } from "./boardProject";

export type BoardAssetBridge = {
  target: () => { canvasPath: string; name: string; scripts: { id: string; label: string }[] } | undefined;
  send: (directory: string, canvasPath: string, source: AssetSource, scriptId?: string) => Promise<string>;
};

// 同一目录只读一次。保留失效图的名称，避免同名资产因缺文件而被误判为唯一匹配。
export async function checkAssetPictures(directory: string, images: AssetPicture[], signal: AbortSignal) {
  const files = useWorkspaceFiles(directory);
  const folders = new Map<string, Set<string>>();
  for (const image of images) {
    if (!isBoardAssetPath(image.path) || !/^image\/[a-z0-9.+-]+$/i.test(image.mimeType)) continue;
    const folder = image.path.slice(0, image.path.lastIndexOf("/") + 1);
    if (!folders.has(folder)) folders.set(folder, new Set());
    folders.get(folder)!.add(image.path);
  }
  const pending = [...folders];
  const available = new Set<string>();
  async function inspect() {
    for (let job = pending.pop(); job; job = pending.pop()) {
      signal.throwIfAborted();
      const [folder, paths] = job;
      try {
        const { entries } = await files.list(folder.slice(0, -1), signal);
        for (const entry of entries) {
          const path = folder + entry.name;
          if (entry.type === "file" && paths.has(path)) available.add(path);
        }
      } catch (error) {
        if (!axios.isAxiosError(error) || error.response?.status !== 404) throw error;
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(4, pending.length) }, inspect));
  signal.throwIfAborted();
  return images.map(image => available.has(image.path) && /^image\/[a-z0-9.+-]+$/i.test(image.mimeType)
    ? image : { ...image, unavailable: true });
}

export function boardAssetSource(project: BoardProject): AssetSource {
  // 老作品的独立图片只在本次读取的目录副本中补成资产条目。
  const view = { ...project, assetCatalog: [...(project.assetCatalog ?? [])] };
  importLegacyEntries(view);
  const pictures = new Map<string, AssetPicture>();
  for (const entry of view.assetCatalog) {
    const record = adoptedRecord(entry);
    if (record?.state !== "ready") continue;
    const kind = entry.kind === "look" ? "character" : entry.kind === "camera" ? "scene" : entry.kind;
    const image = kind === "character" ? characterReferenceAsset(view, entry) ?? record.sheet ?? record.image : record.image;
    if (!image || !isBoardAssetPath(image.path) || !image.mimeType.startsWith("image/")) continue;
    pictures.set(entry.id, {
      kind, name: assetReferenceName(view, entry, 0, true).trim(), path: image.path, mimeType: image.mimeType,
    });
  }

  // 默认妆造可能与角色共用整张定妆表。保留两种叫法，独立版本仍可分别匹配。
  const entries = new Map(view.assetCatalog.map(entry => [entry.id, entry]));
  for (const entry of view.assetCatalog) {
    if (!entry.parentId) continue;
    const root = entries.get(entry.parentId);
    const child = pictures.get(entry.id);
    if (!child || root?.defaultChildId !== entry.id) continue;
    const parent = pictures.get(root.id);
    if (!parent) child.aliases = [root.name.trim()];
    else if (parent.path === child.path) {
      parent.aliases = [child.name];
      pictures.delete(entry.id);
    }
  }
  return { id: project.id, title: project.title, images: [...pictures.values()] };
}
