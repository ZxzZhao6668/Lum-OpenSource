import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { dirname, join, resolve } from "node:path";
import { lstat, mkdir, readFile, readdir, rm, writeAtomic } from "@lum/file";
import conf from "@/utils/conf";

// SHA-256 values published by PyPI for the pinned CPython 3.13 Windows x64 wheels.
const requirements = [
  "cn-clip==1.5.1 --hash=sha256:cfb27ffd9fac52da75cd6fd02245b29837dd6a80279055bf1a4f22a83fc24460",
  "colorama==0.4.6 --hash=sha256:4f1d9991f5acc0ca119f9d443620b77f9d6b33703e51011c16baf57afb285fc6",
  "filelock==3.20.3 --hash=sha256:4b0dda527ee31078689fc205ec4f1c1bf7d56cf88b6dc9426c4f230e46c2dce1",
  "fsspec==2025.9.0 --hash=sha256:530dc2a2af60a414a832059574df4a6e10cce927f6f4a78209390fe38955cfb7",
  "jinja2==3.1.6 --hash=sha256:85ece4451f492d0c13c5dd7c13a64681a86afae63a5f347908daf103ce6d2f67",
  "markupsafe==3.0.3 --hash=sha256:9a1abfdc021a164803f4d485104931fb8f8c1efd55bc6b748d2f5774e78b62c5",
  "mpmath==1.3.0 --hash=sha256:a0b2b9fe80bbcd81a6647ff13108738cfb482d481d826cc0e02f5b35e5c88d2c",
  "networkx==3.5 --hash=sha256:0030d386a9a06dee3565298b4a734b68589749a544acbb6c412dc9e2489ec6ec",
  "numpy==2.2.6 --hash=sha256:b0544343a702fa80c95ad5d3d608ea3599dd54d4632df855e4c8d24eb6ecfa1c",
  "pillow==11.3.0 --hash=sha256:0bce5c4fd0921f99d2e858dc4d4d64193407e1b99478bc5cacecba2311abde51",
  "setuptools==80.9.0 --hash=sha256:062d34222ad13e0cc312a4c02d73f059e86a4acbfbdea8f8f76b28c99f306922",
  "six==1.17.0 --hash=sha256:4721f391ed90541fddacab5acf947aa0d3dc7d27b2e1e8eda2be8970586c3274",
  "sympy==1.14.0 --hash=sha256:e091cc3e99d2141a0ba2847328f5479b05d94a6635cb96148ccb3f34671bd8f5",
  "torch==2.8.0 --hash=sha256:659df54119ae03e83a800addc125856effda88b016dfc54d9f65215c3975be16",
  "torchvision==0.23.0 --hash=sha256:07d069cb29691ff566e3b7f11f20d91044f079e1dbdc9d72e0655899a9b06938",
  "tqdm==4.67.1 --hash=sha256:26445eca388f82e72884e0d580d5464cd801a3ea01e63e5601bdff9ba6a48de2",
  "typing-extensions==4.15.0 --hash=sha256:f0fa19c6845758ab08074a0cfa8b7aecb71c999ca73d62883bc25cc018c4e548",
].join("\n");
const directory = join(dirname(conf.path), "models", "chineseClip", "runtime");
const manifest = join(directory, "current.json");
const revision = requirements;
interface Runtime { python: string; site: string }
type Status = {status: "available" | "preparing" | "ready" | "failed"; error?: string};
let state: Status = {status: "available"};
let ready: Runtime | undefined;
let task: Promise<Runtime> | undefined;

function execute(python: string, args: string[], timeout: number) {
  return new Promise<void>((accept, reject) => {
    const child = spawn(python, ["-I", ...args], {windowsHide: true, shell: false, stdio: ["ignore", "ignore", "pipe"]});
    let output = "";
    child.stderr.on("data", data => { output = (output + data.toString()).slice(-1600); });
    const timer = setTimeout(() => child.kill(), timeout);
    child.once("error", err => { clearTimeout(timer); reject(err); });
    child.once("close", code => {
      clearTimeout(timer);
      if (code === 0) accept();
      else reject(new Error("推理环境准备失败：" + (output.trim().replace(/https?:\/\/\S+/g, "[下载地址]") || "进程已停止，请重试。")));
    });
  });
}

async function findPython() {
  if (process.platform !== "win32" || process.arch !== "x64") throw new Error("当前自动配置支持 Windows x64 版 Lum。");
  const roots = new Set<string>();
  if (process.env.LUM_RESOURCE_ROOT) roots.add(join(process.env.LUM_RESOURCE_ROOT, "blender"));
  if (process.env.BLENDER_PATH) roots.add(dirname(process.env.BLENDER_PATH));
  const source = resolve(import.meta.dir, import.meta.path.endsWith(".ts") ? "../../../../../../.." : "../../../..");
  roots.add(join(source, "runtime", "blender"));
  roots.add(join(source, "desktop", "payload", "blender"));
  for (const root of roots) {
    const versions = await readdir(root).catch(() => [] as string[]);
    for (const version of versions.filter(v => /^\d+\.\d+$/.test(v)).sort((a,b) => b.localeCompare(a, "en", {numeric:true}))) {
      const python = join(root, version, "python", "bin", "python.exe");
      if (!(await lstat(python).catch(() => undefined))?.isFile()) continue;
      try {
        await execute(python, ["-c", "import sys,ssl,pip;sys.exit(0 if sys.version_info[:2] == (3,13) else 1)"], 15000);
        return python;
      } catch { /* Try another bundled Blender version. */ }
    }
  }
  throw new Error("未找到 Lum 自带的 Blender Python 3.13，请修复 Lum 的 Blender 组件后重试。");
}

async function savedSite() {
  const raw = await readFile(manifest, "utf8").catch(() => "");
  try {
    const saved = JSON.parse(raw);
    if (saved.revision !== revision || typeof saved.folder !== "string" || !/^[0-9a-f-]{36}$/.test(saved.folder)) return;
    const site = join(directory, saved.folder);
    if ((await lstat(site)).isDirectory() && (await lstat(join(site, "cn_clip", "clip", "model.py"))).isFile()) return site;
  } catch { /* Missing or damaged installations can be prepared again. */ }
}

async function verify(python: string, site: string) {
  await execute(python, ["-c", "import sys;sys.path.insert(0,sys.argv[1]);import torch,torchvision,PIL,cn_clip.clip;assert torch.version.cuda is None;cn_clip.clip.tokenize(['test'])", site], 120000);
}

async function prepare(): Promise<Runtime> {
  const python = await findPython();
  for (const root of [dirname(dirname(directory)), dirname(directory), directory]) {
    await mkdir(root).catch((err: NodeJS.ErrnoException) => { if (err.code !== "EEXIST") throw err; });
    if (!(await lstat(root)).isDirectory()) throw new Error("推理环境目录必须是普通本地目录。");
  }
  const existing = await savedSite();
  if (existing) {
    try { await verify(python, existing); return {python, site: existing}; }
    catch { /* Build a fresh generation; active readers keep their old directory. */ }
  }
  const folder = randomUUID();
  const site = join(directory, folder);
  await mkdir(site);
  try {
    const pins = join(site, "requirements.txt");
    await writeAtomic(pins, requirements);
    const indexes = ["https://pypi.tuna.tsinghua.edu.cn/simple", "https://pypi.org/simple"];
    for (const index of indexes) {
      try {
        await execute(python, ["-m", "pip", "--isolated", "install", "--disable-pip-version-check", "--no-input", "--no-compile",
          "--only-binary=:all:", "--no-deps", "--require-hashes", "--retries", "1", "--timeout", "40", "--index-url", index,
          "--target", site, "-r", pins], 35 * 60 * 1000);
        break;
      } catch (err) { if (index === indexes.at(-1)) throw err; }
    }
    await verify(python, site);
    await writeAtomic(manifest, JSON.stringify({folder, revision}));
    return {python, site};
  } catch (err) {
    await rm(site, {recursive: true, force: true});
    throw err;
  }
}

export function ensureClipRuntime(): Promise<Runtime> {
  if (ready) return Promise.resolve(ready);
  if (task) return task;
  state = {status: "preparing"};
  task = prepare().then(value => {
    ready = value;
    state = {status: "ready"};
    return value;
  }).catch((err: unknown) => {
    state = {status: "failed", error: err instanceof Error ? err.message : "推理环境准备失败，请重试。"};
    throw err;
  }).finally(() => { task = undefined; });
  return task;
}

export async function getClipRuntimeStatus(): Promise<Status> {
  if (state.status === "available" && await savedSite()) void ensureClipRuntime().catch(() => {});
  return state;
}
