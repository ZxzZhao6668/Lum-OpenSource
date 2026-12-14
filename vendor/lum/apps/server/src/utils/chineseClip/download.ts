import { createHash, randomUUID } from "node:crypto";
import { dirname, join } from "node:path";
import { Readable, Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import { createReadStream, createWriteStream, lstat, mkdir, readFile, readdir, rename, unlink, writeAtomic } from "@lum/file";
import conf from "@/utils/conf";
import { ensureClipRuntime, getClipRuntimeStatus } from "./runtime";
import { clipModels } from "./catalog";

type Model = (typeof clipModels)[number];
interface Job { controller: AbortController; received: number; done: Promise<void> }
const jobs = new Map<string, Job>();
const failures = new Map<string, string>();
const checked = new Map<string, { stamp: string; valid: Promise<boolean> }>();
const directory = join(dirname(conf.path), "models", "chineseClip");

async function checkDirectory(create = false) {
  for (const path of [dirname(directory), directory]) {
    if (create) await mkdir(path).catch((err: NodeJS.ErrnoException) => { if (err.code !== "EEXIST") throw err; });
    const info = await lstat(path).catch((err: NodeJS.ErrnoException) => { if (err.code !== "ENOENT") throw err; });
    if (!info) return false;
    if (!info.isDirectory() || info.isSymbolicLink()) throw new Error("模型目录必须是本地普通目录。");
  }
  return true;
}

async function installed(model: Model) {
  if (!await checkDirectory()) return false;
  const path = join(directory, model.fileName);
  const info = await lstat(path).catch((err: NodeJS.ErrnoException) => { if (err.code !== "ENOENT") throw err; });
  if (!info) return false;
  if (!info.isFile() || info.isSymbolicLink()) throw new Error("模型目标必须是普通文件。");
  if (info.size !== model.bytes) return false;
  const stamp = [info.dev, info.ino, info.size, info.ctimeMs, info.mtimeMs].join(":");
  const cache = checked.get(model.id);
  if (cache?.stamp === stamp) return cache.valid;
  const valid = (async () => {
    const hash = createHash("sha256");
    for await (const chunk of createReadStream(path)) hash.update(chunk);
    return hash.digest("hex") === model.sha256.toLowerCase();
  })();
  checked.set(model.id, { stamp, valid });
  try { return await valid; }
  catch (err) { if (checked.get(model.id)?.valid === valid) checked.delete(model.id); throw err; }
}

async function currentDefault() {
  if (!await checkDirectory()) return null;
  const raw = await readFile(join(directory, "default.json"), "utf8").catch((err: NodeJS.ErrnoException) => { if (err.code !== "ENOENT") throw err; });
  if (!raw) return null;
  const id: unknown = JSON.parse(raw).id;
  const model = clipModels.find(item => item.id === id);
  return model && await installed(model) ? model.id : null;
}

let selectionQueue = Promise.resolve();
function saveSelection(model: Model, explicit: boolean) {
  const update = selectionQueue.then(async () => {
    if (!explicit && await currentDefault()) return;
    if (!await installed(model)) throw Object.assign(new Error("请先安装此模型。"), {status: 409});
    await writeAtomic(join(directory, "default.json"), JSON.stringify({id: model.id}), {mode: 0o600});
  });
  selectionQueue = update.catch(() => {});
  return update;
}

export async function selectModel(id: string) {
  const model = clipModels.find(item => item.id === id);
  if (!model) throw Object.assign(new Error("未知的 Chinese-CLIP 模型。"), {status: 400});
  await saveSelection(model, true);
  return modelStatus();
}

async function clearAbandoned(model: Model) {
  const prefix = model.fileName + ".part-";
  for (const name of await readdir(directory)) {
    if (!name.startsWith(prefix)) continue;
    const match = /^(\d+)-[0-9a-f-]{36}$/.exec(name.slice(prefix.length));
    if (!match) continue;
    try { process.kill(Number(match[1]), 0); }
    catch (err) {
      if ((err as NodeJS.ErrnoException).code === "ESRCH")
        await unlink(join(directory, name)).catch((e: NodeJS.ErrnoException) => { if (e.code !== "ENOENT") throw e; });
    }
  }
}

async function openModelDownload(url: string, signal: AbortSignal) {
  let target = new URL(url);
  for (let hop = 0; hop <= 5; hop++) {
    const trusted = ["modelscope.cn", "huggingface.co", "hf.co"].some(host =>
      target.hostname === host || target.hostname.endsWith("." + host));
    if (target.protocol !== "https:" || target.username || target.password || target.port || !trusted) {
      throw new Error("模型下载跳转到未知的地址。");
    }
    const response = await fetch(target, { redirect: "manual", signal });
    if (response.status === 200 && response.body) return Readable.from(response.body, { objectMode: false });
    await response.body?.cancel();
    const location = response.headers.get("location");
    if (![301, 302, 303, 307, 308].includes(response.status) || !location) {
      throw new Error(`模型下载失败（HTTP ${response.status}）。`);
    }
    target = new URL(location, target);
  }
  throw new Error("模型下载重定向次数过多。");
}

async function transfer(model: Model, job: Job) {
  await checkDirectory(true);
  await clearAbandoned(model);
  let reason = "没有可用的官方模型下载地址。";
  for (const url of model.urls) {
    job.controller.signal.throwIfAborted();
    job.received = 0;
    const temporary = join(directory, model.fileName + ".part-" + process.pid + "-" + randomUUID());
    const idle = new AbortController();
    const signal = AbortSignal.any([job.controller.signal, idle.signal, AbortSignal.timeout(4 * 60 * 60 * 1000)]);
    const timer = setTimeout(() => idle.abort(), 90000);
    try {
      const response = await openModelDownload(url, signal);
      const hash = createHash("sha256");
      await pipeline(response, new Transform({
        transform(chunk: Buffer, _encoding, callback) {
          timer.refresh();
          if (job.received + chunk.length > model.bytes) return callback(new Error("模型文件超过官方标注大小。"));
          hash.update(chunk);
          job.received += chunk.length;
          callback(null, chunk);
        }
      }), createWriteStream(temporary, {flags: "wx", mode: 0o600}), {signal});
      if (job.received !== model.bytes || hash.digest("hex") !== model.sha256.toLowerCase())
        throw new Error("模型文件长度或 SHA-256 校验失败。");
      signal.throwIfAborted();
      await rename(temporary, join(directory, model.fileName));
      checked.delete(model.id);
      return;
    } catch (err) {
      job.controller.signal.throwIfAborted();
      reason = signal.aborted ? "下载超时。" : err instanceof Error ? err.message : "模型下载失败。";
    } finally {
      clearTimeout(timer);
      await unlink(temporary).catch((err: NodeJS.ErrnoException) => { if (err.code !== "ENOENT") throw err; });
    }
  }
  throw new Error(reason);
}

export async function modelStatus() {
  const models = await Promise.all(clipModels.map(async model => {
    const {id, label, bytes} = model;
    const job = jobs.get(id);
    if (job) return {id, label, bytes, status: "downloading", receivedBytes: job.received};
    if (await installed(model)) return {id, label, bytes, status: "installed", receivedBytes: bytes};
    const error = failures.get(id);
    return {id, label, bytes, status: error ? "failed" : "available", receivedBytes: 0, ...(error ? {error} : {})};
  }));
  return {models, defaultModelId: await currentDefault(), runtime: await getClipRuntimeStatus()};
}

export async function changeDownload(id: string, cancel: boolean) {
  const model = clipModels.find(m => m.id === id);
  if (!model) throw Object.assign(new Error("未知的 Chinese-CLIP 模型。"), {status: 400});
  if (!cancel) void ensureClipRuntime().catch(() => {});
  if (cancel) {
    const job = jobs.get(id);
    job?.controller.abort();
    await job?.done;
  } else if (!jobs.has(id) && !await installed(model) && !jobs.has(id)) {
    failures.delete(id);
    const job: Job = {controller: new AbortController(), received: 0, done: Promise.resolve()};
    jobs.set(id, job);
    job.done = transfer(model, job).then(() => saveSelection(model, false)).catch((err: unknown) => {
      if (!job.controller.signal.aborted) failures.set(id, err instanceof Error ? err.message : "模型下载失败。");
    }).finally(() => jobs.delete(id));
  }
  return modelStatus();
}
