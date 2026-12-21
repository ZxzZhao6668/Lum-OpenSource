import type { AssetKind } from "./shotData";

export interface AssetPicture {
  kind: AssetKind;
  name: string;
  path: string;
  mimeType: string;
  aliases?: string[];
  unavailable?: boolean;
}

export interface AssetSource {
  id: string;
  title: string;
  images: AssetPicture[];
}

export type ReadAssetSources = (directory: string, signal: AbortSignal, sourceId?: string) => Promise<AssetSource[]>;
export type ScriptAssetHandler = (images: AssetPicture[], signal: AbortSignal) => Promise<string>;
export type RegisterAssetHandler = (nodeId: string, handler: ScriptAssetHandler) => () => void;
export type PlaceAssetImages = (
  images: (AssetPicture & { assetId: string })[], ownerId: string, title: string
) => Promise<{ nodes: Map<string, string>; added: number; skipped: number }>;
