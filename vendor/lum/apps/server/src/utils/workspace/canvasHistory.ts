import { createHash, randomBytes } from "node:crypto";
import { dirname, join, relative, sep } from "node:path";
import { lstat, mkdir, readdir, readFile, withFileAccess, writeAtomic } from "@lum/file";
import { z } from "zod";
import conf from "@/utils/conf";
import { nativeCanvasKey, readCanvasDocumentKey } from "./canvasIdentity";

const digest = z.string().regex(/^[a-f0-9]{64}$/);
const bindingsSchema = z.record(digest, z.object({ hash: digest, key: digest }));

function rootName(directory: string) {
  return process.platform === "win32" ? directory.toLowerCase() : directory;
}

// 保持既有会话文件名，只有服务端确认的移动能把它关联到另一条路径。
function scopeHash(directory: string, id: string, key: string) {
  return createHash("sha256").update(JSON.stringify([rootName(directory), id, key])).digest("hex");
}

function indexPath(directory: string) {
  const workspace = createHash("sha256").update(rootName(directory)).digest("hex");
  return join(dirname(conf.path), "codexCanvas", "bindings", workspace + ".json");
}

async function readBindings(path: string) {
  const text = await readFile(path, "utf8").catch((error: NodeJS.ErrnoException) => {
    if (error.code !== "ENOENT") throw error;
  });
  if (text === undefined) return {};
  const result = bindingsSchema.safeParse(JSON.parse(text));
  if (!result.success) throw new Error("画布对话索引无效，请检查本地备份");
  return result.data;
}

export async function canvasBinding(directory: string, id: string, key: string) {
  const path = indexPath(directory);
  const hash = scopeHash(directory, id, key);
  return withFileAccess([path + ".queue"], "read", async () => {
    const bindings = await readBindings(path);
    return bindings[hash] ?? { hash, key };
  });
}

type Move = { from: string; to: string; previous: string; current: string };

async function collectMoves(directory: string, source: string, target: string, folder: boolean, moves: Move[]) {
  const from = relative(directory, source).split(sep).join("/");
  if (from.split("/").some(part => /^(?:assets|\.agent)$/i.test(part)) ||
      /^\.lumCopy[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}(?:\/|$)/i.test(from)) return;
  if (folder) {
    for (const entry of await readdir(target, { withFileTypes: true })) {
      if (entry.isDirectory() || entry.isFile() && /\.json$/i.test(entry.name)) {
        await collectMoves(directory, join(source, entry.name), join(target, entry.name), entry.isDirectory(), moves);
      }
    }
    return;
  }
  if (!/\.json$/i.test(source) || !/\.json$/i.test(target)) return;
  const current = await readCanvasDocumentKey(target).catch((error: NodeJS.ErrnoException & { status?: number }) => {
    if (!(error instanceof SyntaxError) && error.status !== 400 && error.status !== 409) throw error;
  });
  if (!current) return;
  // 单文件采用排他复制，旧空画布还没有写入固定标识。文件夹改名则保留原文件身份。
  let previous = current;
  if (nativeCanvasKey(await lstat(target)) === current) {
    const before = await lstat(source).catch((error: NodeJS.ErrnoException) => {
      if (error.code !== "ENOENT") throw error;
    });
    if (before) previous = nativeCanvasKey(before) ?? current;
  }
  moves.push({ from, to: relative(directory, target).split(sep).join("/"), previous, current });
}

export async function moveCanvasHistory(directory: string, source: string, target: string, folder: boolean, finish?: () => Promise<void>) {
  const moves: Move[] = [];
  await collectMoves(directory, source, target, folder, moves);
  if (!moves.length) return finish?.();
  // 每个项目只原子写入一次，避免文件夹改名时部分会话迁移、部分遗留。
  const path = indexPath(directory);
  await withFileAccess([path + ".queue"], "write", async () => {
    const bindings = await readBindings(path);
    const before = JSON.stringify(bindings);
    for (const move of moves) {
      const old = scopeHash(directory, move.from, move.previous);
      const binding = bindings[old] ?? { hash: old, key: move.previous };
      // 旧路径可能被同内容的副本重新占用，不能让它再命中原会话。
      const fresh = randomBytes(32).toString("hex");
      for (const key of new Set([move.previous, binding.key])) {
        bindings[scopeHash(directory, move.from, key)] = { hash: fresh, key };
      }
      for (const key of new Set([move.current, binding.key])) {
        bindings[scopeHash(directory, move.to, key)] = binding;
      }
    }
    await mkdir(dirname(path), { recursive: true });
    await writeAtomic(path, JSON.stringify(bindings));
    try { await finish?.(); }
    catch (error) {
      await writeAtomic(path, before);
      throw error;
    }
  });
}
