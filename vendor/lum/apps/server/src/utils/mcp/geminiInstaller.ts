import { createHash, randomUUID } from "node:crypto";
import { dirname, join } from "node:path";
import { createWriteStream, link, lstat, mkdir, readdir, unlink } from "@lum/file";
import { Readable, Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import { canInstallGemini, defaultGeminiExecutable, findGeminiExecutable } from "./geminiSubscription";

// Google 官方 windows_amd64 发布清单的固定版本。升级时同时核对 URL、大小及 SHA-512。
const url = "https://storage.googleapis.com/antigravity-public/antigravity-cli/1.5.22-5241614164164608/windows-x64/cli_windows_x64.exe";
const total = 250377928;
const expectedHash = "635c1024383e3779f3590a0e4462bc9ff1585c2eec4d6090f60ae5652f3a3b72d176449fbb064ec303e8c5df8785f8c7296fa85744ec929af334075b55f9b824";
type InstallState = { state: "idle" | "downloading" | "ready" | "failed"; received: number; total: number; message?: string };
let progress: InstallState = { state: "idle", received: 0, total };

export function geminiInstallStatus() { return { ...progress }; }

async function download() {
  const target = defaultGeminiExecutable();
  const directory = dirname(target);
  for (const folder of [dirname(directory), directory]) {
    await mkdir(folder).catch((error: NodeJS.ErrnoException) => { if (error.code !== "EEXIST") throw error; });
    const info = await lstat(folder);
    if (!info.isDirectory() || info.isSymbolicLink()) throw new Error("Google 安装目录须为本机普通目录。");
  }
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const match = /^\.lum-agy-(\d+)-[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}\.part$/.exec(entry.name);
    if (!match || !entry.isFile()) continue;
    try { process.kill(Number(match[1]), 0); }
    catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ESRCH") await unlink(join(directory, entry.name)).catch((reason: NodeJS.ErrnoException) => {
        if (reason.code !== "ENOENT") throw reason;
      });
    }
  }
  const temporary = join(directory, `.lum-agy-${process.pid}-${randomUUID()}.part`);
  const controller = new AbortController();
  const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(2 * 60 * 60_000)]);
  const idle = setTimeout(() => controller.abort(), 120_000);
  let created = false;
  try {
    const response = await fetch(url, { redirect: "error", signal });
    const contentLength = response.headers.get("content-length");
    if (response.status !== 200 || !response.body || contentLength !== null && Number(contentLength) !== total) {
      await response.body?.cancel();
      throw new Error("Google 下载响应异常，请重新尝试或使用官方下载链接。");
    }
    const hash = createHash("sha512");
    const output = createWriteStream(temporary, { flags: "wx", mode: 0o600 });
    output.once("open", () => { created = true; });
    await pipeline(Readable.fromWeb(response.body), new Transform({
      transform(chunk: Buffer, _encoding, callback) {
        idle.refresh();
        progress.received += chunk.length;
        if (progress.received > total) return callback(new Error("下载内容超出官方文件大小。"));
        hash.update(chunk);
        callback(null, chunk);
      },
    }), output, { signal });
    if (progress.received !== total || hash.digest("hex") !== expectedHash) throw new Error("Google 连接工具校验失败，请重试下载。");
    signal.throwIfAborted();
    // 同目录硬链接仅在目标不存在时发布完整文件，多个 Lum 实例也不会覆盖对方的安装。
    await link(temporary, target).catch(async (error: NodeJS.ErrnoException) => {
      if (error.code !== "EEXIST" || !(await lstat(target)).isFile()) throw error;
    });
  } finally {
    clearTimeout(idle);
    controller.abort();
    if (created) await unlink(temporary).catch((error: NodeJS.ErrnoException) => {
      if (error.code !== "ENOENT") console.warn("Google 下载临时文件清理失败", error.code);
    });
  }
}

export async function startGeminiInstall() {
  if (!canInstallGemini()) throw Object.assign(new Error("此平台请使用 Google 官方安装方式。"), { status: 409 });
  if (progress.state === "downloading") return geminiInstallStatus();
  const existing = await findGeminiExecutable();
  // 磁盘查询期间，另一请求可能已开始下载。共享任务只在这里启动一次。
  if (geminiInstallStatus().state === "downloading") return geminiInstallStatus();
  if (existing) {
    progress = { state: "ready", received: total, total };
    return geminiInstallStatus();
  }
  progress = { state: "downloading", received: 0, total };
  void download().then(() => {
    progress = { state: "ready", received: total, total };
  }, error => {
    progress = { ...progress, state: "failed", message: error instanceof Error ? error.message : "下载失败，可重新安装。" };
  });
  return geminiInstallStatus();
}
