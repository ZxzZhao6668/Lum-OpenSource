import type { CatalogSources } from "./index";
import en from "./locales/en.json";

// 旧插件名称映射会同步查询英文表，其他界面语言按需加载。
export const catalogs: CatalogSources = {
  en,
  "zh-TW": () => import("./locales/zhTw.json"),
  ja: () => import("./locales/ja.json"),
  ru: () => import("./locales/ru.json"),
  vi: () => import("./locales/vi.json"),
  th: () => import("./locales/th.json"),
  ko: () => import("./locales/ko.json"),
  hi: () => import("./locales/hi.json"),
  id: () => import("./locales/id.json"),
  ms: () => import("./locales/ms.json"),
  fil: () => import("./locales/fil.json"),
  bn: () => import("./locales/bn.json"),
  ur: () => import("./locales/ur.json"),
  ta: () => import("./locales/ta.json"),
  te: () => import("./locales/te.json"),
  mr: () => import("./locales/mr.json"),
  pa: () => import("./locales/pa.json"),
  ar: () => import("./locales/ar.json"),
  fa: () => import("./locales/fa.json"),
  tr: () => import("./locales/tr.json"),
};
