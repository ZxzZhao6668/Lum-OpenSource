import { headingText } from "./originalLayout";
import { originalField } from "./originalField";
import type { AssetKind, ShotAsset } from "./shotData";

type CatalogAsset = Pick<ShotAsset, "kind" | "name" | "description">;
// CH-01 和 CHR-01 可以在同一份稿中代表不同角色，保留前缀作为编号的一部分。
const assetKinds: Record<string, AssetKind> = { CH: "character", CHR: "character", SCN: "scene", PRP: "prop" };
const catalogHeading = /^\[ASSETS_REF\]\s*[:：]?$/i;
const groupHeading = /^(?:CHARACTERS|SCENES|PROPS|人物|角色|场景|道具)\s*[:：]?$/i;
const entryPattern = /^(?:[-*•]\s*)?(?:\[((?:CHR?|SCN|PRP)[-_]\d+)\]|((?:CHR?|SCN|PRP)[-_]\d+))(?=\s|[:：]|$)\s*[:：]?\s*(.*)$/i;
export const assetCodePattern = /\[?(?:CHR?|SCN|PRP)[-_]\d+\]?/gi;

function assetCode(code: string) {
  return code.toUpperCase().replace("_", "-");
}

function readAsset(text: string, code: string): CatalogAsset {
  // 括注可能出现在组合道具名称中间，闭括号之后的部分仍属于名称。
  const notes: string[] = [];
  let name = "", depth = 0, from = 0;
  for (let i = 0; i < text.length; i++) {
    const char = text[i]!;
    if (char === "（" || char === "(") {
      if (!depth) { name += text.slice(from, i); from = i + 1; }
      depth++;
    } else if ((char === "）" || char === ")") && depth) {
      if (!--depth) { notes.push(text.slice(from, i)); from = i + 1; }
    }
  }
  if (depth) throw Error("资产 " + code + " 的描述括号未闭合。");
  name = (name + text.slice(from)).trim();
  const description = notes.join("；");
  if (!name || name.length > 80 || description.length > 2000) throw Error("资产 " + code + " 缺少名称或超过名称、描述的容量限制。");
  return { kind: assetKinds[code.slice(0, code.indexOf("-"))]!, name, description };
}

/** 识别镜头前明确声明的字典，返回仍属于片名或全局设定的其余行。 */
export function originalAssetCatalog(intro: string[]) {
  const assets = new Map<string, CatalogAsset>();
  const start = intro.findIndex(line => catalogHeading.test(headingText(line)));
  if (start < 0) return { assets, intro };
  const names = new Set<string>();
  let end = start + 1;
  for (; end < intro.length; end++) {
    const line = headingText(intro[end]!).replace(/^\*\*([^*]+)\*\*/, "$1");
    if (!line || /^(?:={3,}|-{3,}|\*{3,})$/.test(line) || groupHeading.test(line.replace(/^\[(.+)\]$/, "$1"))) continue;
    const entry = entryPattern.exec(line);
    if (!entry) {
      if (/^(?:[-*•]\s*)?\[?(?:CHR?|SCN|PRP)[-_]/i.test(line)) throw Error("资产字典条目格式有误：" + line);
      break;
    }
    const code = assetCode((entry[1] ?? entry[2])!);
    if (assets.has(code)) throw Error("资产字典重复声明了 " + code + "。");
    const asset = readAsset(entry[3]!, code);
    if (names.has(asset.name)) throw Error("资产字典中多个编号使用同名「" + asset.name + "」，请为它们分别命名。");
    assets.set(code, asset);
    names.add(asset.name);
    if (assets.size > 200) throw Error("一张镜头表最多容纳 200 项资产。");
  }
  if (!assets.size) throw Error("ASSETS_REF 中没有可识别的角色、场景或道具条目。");
  return { assets, intro: [...intro.slice(0, start), ...intro.slice(end)] };
}

export function originalAssetRefs(line: string) {
  const field = originalField(headingText(line).replace(/^[-*•]\s*(?=ASSETS|关联资产)/i, ""));
  return field && /^(?:ASSETS|关联资产)$/i.test(field.name) ? field.content : "";
}

/** 绑定本镜明确列出的资产。台词与拍摄说明中提到的编号保留在原文。 */
export function originalAssetNames(body: string[], catalog: ReadonlyMap<string, CatalogAsset>, tag: string, requireCatalog: boolean) {
  const names = new Set<string>();
  if (!catalog.size && !requireCatalog) return [];
  for (const line of body) {
    const refs = originalAssetRefs(line);
    if (!refs || /^(?:无|无资产|none|[-—])$/i.test(refs)) continue;
    if (!catalog.size) {
      if (refs.match(assetCodePattern)) throw Error(tag + " 引用了资产编号，请在第一镜之前补充 [ASSETS_REF] 资产字典");
      continue;
    }
    for (const token of refs.replace(/\]\s*\[/g, "],[").split(/[\s,，、;；/]+/).filter(Boolean)) {
      const code = assetCode(token.replace(/^\[([^\]]+)\]$/, "$1"));
      const asset = catalog.get(code);
      if (!asset) throw Error(tag + " 的「关联资产」找不到编号 " + token + "。请核对首镜前 [ASSETS_REF] 中的编号和名称，或修正本镜引用。");
      names.add(asset.name);
    }
  }
  if (names.size > 150) throw Error(tag + " 的关联资产超过 150 项。");
  return [...names];
}
