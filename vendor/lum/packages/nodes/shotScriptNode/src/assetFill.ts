import type { AssetPicture } from "./assetTransfer";
import type { ShotAsset } from "./shotData";

/** 只为脚本已有的空槽匹配图片。主名称优先，默认妆造等别名仅用于回退。 */
export function planAssetFill(assets: ShotAsset[], images: AssetPicture[], busy: ReadonlySet<string>) {
  const matches: { asset: ShotAsset; image: AssetPicture }[] = [];
  let existing = 0, processing = 0, conflicts = 0, missing = 0, invalid = 0;
  for (const asset of assets) {
    if (busy.has(asset.id)) { processing++; continue; }
    if (asset.image) { existing++; continue; }
    const name = asset.name.trim();
    if (!name || assets.some(other => other !== asset && other.kind === asset.kind && other.name.trim() === name)) {
      conflicts++;
      continue;
    }
    const sameKind = images.filter(image => image.kind === asset.kind);
    const exact = sameKind.filter(image => image.name.trim() === name);
    const choices = exact.length ? exact : sameKind.filter(image => image.aliases?.some(alias => alias.trim() === name));
    const image = choices[0];
    if (!image) { missing++; continue; }
    if (choices.some(item => item.path !== image.path || item.mimeType !== image.mimeType)) { conflicts++; continue; }
    // 与 normalizeShotDocument 的字段长度保持一致，避免重新打开时路径被截断。
    if (choices.some(item => item.unavailable) || !image.path || image.path.length > 500 ||
      !image.mimeType.startsWith("image/") || image.mimeType.length > 80) {
      invalid++;
      continue;
    }
    matches.push({ asset, image });
  }
  return { matches, existing, processing, conflicts, missing, invalid };
}
