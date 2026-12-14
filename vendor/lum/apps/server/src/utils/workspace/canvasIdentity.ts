import { createHash } from "node:crypto";
import { open, type Stats } from "@lum/file";

export function nativeCanvasKey(info: Stats) {
  if (!info.ino && !info.birthtimeMs) return undefined;
  return createHash("sha256").update(JSON.stringify([info.dev, info.ino, info.birthtimeMs])).digest("hex");
}

function canvasDocumentKey(text: string, info: Stats) {
  const data = JSON.parse(text);
  if ((data?.lumCanvas !== true && data?.toonflowCanvas !== true) || !Array.isArray(data.nodes) || !Array.isArray(data.edges)) {
    throw Object.assign(new Error("画布文件格式无效"), { status: 400 });
  }
  if (typeof data.codexCanvasKey === "string" && /^[a-f0-9]{64}$/.test(data.codexCanvasKey)) return data.codexCanvasKey;
  // 旧画布在首次正常保存前用文件本身的身份。原子保存时将同一标识写入画布。
  const key = nativeCanvasKey(info);
  if (!key) throw Object.assign(new Error("请先保存此画布，再打开 Codex 对话"), { status: 409 });
  return key;
}

export async function readCanvasDocumentKey(path: string) {
  const handle = await open(path, "r");
  try {
    const info = await handle.stat();
    if (!info.isFile()) throw Object.assign(new Error("请选择画布文件"), { status: 400 });
    const prefix = Buffer.alloc(512);
    const { bytesRead } = await handle.read(prefix, 0, prefix.length, 0);
    const encoding = prefix[0] === 0xff && prefix[1] === 0xfe ? "utf-16le" : prefix[0] === 0xfe && prefix[1] === 0xff ? "utf-16be" : "utf-8";
    const decoder = new TextDecoder(encoding);
    const header = decoder.decode(prefix.subarray(0, bytesRead));
    const key = /^\s*\{\s*"(?:lumCanvas|toonflowCanvas)"\s*:\s*true\s*,\s*"codexCanvasKey"\s*:\s*"([a-f0-9]{64})"\s*,/.exec(header)?.[1];
    return key ?? canvasDocumentKey(decoder.decode(await handle.readFile()), info);
  } finally { await handle.close(); }
}
