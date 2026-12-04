import { constants, copyFile, cp, mkdir, readFile, readdir, rename, unlink, writeAtomic, writeFile } from "@lum/file";
import { resolve } from "node:path";

export default async function initializePlugins(targetDirectory: string, sourceDirectory: string, fileFilter?: RegExp | readonly string[], revision?: string) {
  const marker = resolve(targetDirectory, "initialized");
  const initialized = await readFile(marker, "utf8").catch((error: NodeJS.ErrnoException) => {
    if (error.code === "ENOENT") return null;
    throw error;
  });
  if (initialized !== null && (revision === undefined || initialized === revision)) return;

  const entries = await readdir(sourceDirectory, { withFileTypes: true }).catch((error: NodeJS.ErrnoException) => {
    if (error.code === "ENOENT") return null;
    throw error;
  });
  if (!entries) return;
  await mkdir(targetDirectory, { recursive: true });
  const files = entries.filter(file => fileFilter
    ? file.isFile() && (fileFilter instanceof RegExp ? fileFilter.test(file.name) : fileFilter.includes(file.name))
    : file.isDirectory());
  if (!files.length && revision === undefined) return;
  for (const file of files) {
    const source = resolve(sourceDirectory, file.name);
    const target = resolve(targetDirectory, file.name);
    if (revision === undefined) {
      await cp(source, target, { recursive: true, force: false });
      continue;
    }
    // ACT: 版本同步仅覆盖匹配的内置单文件；同目录 rename 保留失败时的旧文件。
    const temporary = resolve(targetDirectory, `.pluginSync${crypto.randomUUID()}`);
    try {
      await copyFile(source, temporary);
      await rename(temporary, target);
    } catch (error) {
      await unlink(temporary).catch((cleanupError: NodeJS.ErrnoException) => {
        if (cleanupError.code !== "ENOENT") console.warn(`插件同步临时文件清理失败：${temporary}`, cleanupError);
      });
      throw error;
    }
  }
  // 同一构建只同步一次；安装器移除标记以支持同版本重装，构建变化支持升级和降级。
  await (revision === undefined ? writeFile(marker, "", { flag: "wx" }) : writeAtomic(marker, revision, { mode: 0o666 })).catch((error: NodeJS.ErrnoException) => {
    if (error.code !== "EEXIST") throw error;
  });
}

/** 按名称记录已提供的内置项，保留用户自行修改或删除的内容。 */
export async function installNewBuiltins(targetDirectory: string, sourceDirectory: string, fileNames?: readonly string[]) {
  const entries = await readdir(sourceDirectory, { withFileTypes: true }).catch((error: NodeJS.ErrnoException) => {
    if (error.code === "ENOENT") return null;
    throw error;
  });
  if (!entries) return;
  const seenPath = resolve(targetDirectory, ".builtinSeen");
  const seen = new Set<string>(await readFile(seenPath, "utf8").then(text => JSON.parse(text) as string[], (error: NodeJS.ErrnoException) => {
    if (error.code === "ENOENT") return [];
    throw error;
  }).catch(() => []));
  const names = entries.filter(entry => fileNames ? entry.isFile() && fileNames.includes(entry.name) : entry.isDirectory()).map(entry => entry.name);
  if (!names.length) return;
  await mkdir(targetDirectory, { recursive: true });
  let changed = false;
  for (const name of names) {
    if (seen.has(name)) continue;
    const source = resolve(sourceDirectory, name);
    const target = resolve(targetDirectory, name);
    if (fileNames) {
      await copyFile(source, target, constants.COPYFILE_EXCL).catch((error: NodeJS.ErrnoException) => {
        if (error.code !== "EEXIST") throw error;
      });
    } else {
      await cp(source, target, { recursive: true, force: false, errorOnExist: false });
    }
    seen.add(name);
    changed = true;
  }
  if (changed) await writeAtomic(seenPath, JSON.stringify([...seen].sort()), { mode: 0o666 });
}
