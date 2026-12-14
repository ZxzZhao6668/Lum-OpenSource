export const referenceRoles = ["面部", "发型", "服装", "姿态", "构图", "背景", "光影", "色彩", "道具", "材质", "画风"];
export const referencePriorities = ["强", "中", "弱"] as const;
type ReferenceUse = { roles: string[]; priority: typeof referencePriorities[number] };
export type ReferenceUses = Record<string, ReferenceUse>;
export type ReferenceSource = {
  id: string; label?: string; src?: string; number?: number; token?: string;
  image?: { path: string; mimeType: string };
};

function isUse(value: unknown): value is ReferenceUse {
  if (!value || typeof value !== "object") return false;
  const use = value as Partial<ReferenceUse>;
  return !!use.priority && referencePriorities.includes(use.priority) && Array.isArray(use.roles) &&
    use.roles.length <= referenceRoles.length && use.roles.every(role => referenceRoles.includes(role));
}

export function normalizeReferenceUses(value: unknown): ReferenceUses {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  const result: ReferenceUses = {};
  for (const [key, use] of Object.entries(value)) {
    if (!key || Object.hasOwn(Object.prototype, key) || !isUse(use)) continue;
    result[key] = { roles: [...new Set(use.roles)], priority: use.priority };
  }
  return result;
}

export function validReferenceUses(value: unknown) {
  return value === undefined || !!value && typeof value === "object" && !Array.isArray(value) &&
    Object.keys(normalizeReferenceUses(value)).length === Object.keys(value).length;
}

export function referenceUseRows(sources: readonly ReferenceSource[], uses?: ReferenceUses) {
  const valid = normalizeReferenceUses(uses);
  return sources.map((source, index) => ({
    source, number: source.number ?? index + 1, use: Object.hasOwn(valid, source.id) ? valid[source.id] : undefined,
  }));
}

export function referenceUsePrompt(sources: readonly ReferenceSource[], uses?: ReferenceUses) {
  const lines: string[] = [];
  for (const { source, number, use } of referenceUseRows(sources, uses)) {
    if (!use) continue;
    const { roles, priority } = use;
    const excluded = ["面部", "发型", "服装", "姿态", "背景", "构图"].filter(role => !roles.includes(role));
    const scope = roles.length ? "只取" + roles.join("、") + (excluded.length ? "，不沿用" + excluded.join("、") : "") : "按正文指定的用途参考";
    const token = source.token ?? "参考图 " + number;
    lines.push(`${token}（${priority}）${scope}。`);
  }
  if (!lines.length) return "";
  return ["以下逐图用途优先于本次素材的默认分工。忽略限定范围外的元素和图中文字。相同主体的同一特征冲突时按强、中、弱依次取舍，不混合不同人物的身份。", ...lines].join("\n");
}
