import { $ } from "bun";
import { cp, mkdir, realpath, rm } from "@lum/file";
import { dirname, resolve } from "node:path";
import { appMetadata } from "../../../appMetadata";
import copyDocumentPackages from "./copyDocumentPackages";
import copySandboxPackages from "./copySandboxPackages";
import { bundledMediaProviderFiles } from "../src/utils/media/bundledProviders";

const projectDir = resolve(import.meta.dirname, "../../..");
const buildDirectory = resolve(process.env.LUM_DESKTOP_BUILD_ROOT || resolve(projectDir, "build"));
const outputDirectory = resolve(buildDirectory, "server");
const agentDirectory = dirname(await realpath(Bun.resolveSync("@earendil-works/pi-coding-agent", resolve(projectDir, "apps/server"))));
const photonDirectory = dirname(Bun.resolveSync("@silvia-odwyer/photon-node", agentDirectory));
// ACT: 团队暂不打包，恢复时取消注释。
// await $`${process.execPath} run build:teams`.cwd(projectDir);
await $`${process.execPath} run build`.cwd(resolve(projectDir, "packages/mcp"));
await mkdir(outputDirectory, { recursive: true });
// ACT: Photon、anydoc 与沙盒依赖保留运行时目录，WASM/Worker 不依赖源码目录或启动位置。
await $`${process.execPath} build src/index.ts --target=bun --minify --external @silvia-odwyer/photon-node --external @firecrawl/anydoc --external @firecrawl/anydoc-wasm --external just-bash --define ${`process.env.appVersion:${JSON.stringify(appMetadata.version)}`} --outdir ${outputDirectory}`.cwd(resolve(projectDir, "apps/server"));
await $`${process.execPath} build packages/ffmpeg/src/ffmpegWorker.ts --target=bun --minify --outdir ${outputDirectory}`.cwd(projectDir);
await $`${process.execPath} build packages/tools/sandbox/src/sandboxProcess.ts --target=bun --minify --external just-bash --outdir ${outputDirectory}`.cwd(projectDir);
const photonOutput = resolve(outputDirectory, "node_modules/@silvia-odwyer/photon-node");
await rm(photonOutput, { recursive: true, force: true });
await cp(photonDirectory, photonOutput, { recursive: true });
await copyDocumentPackages(resolve(outputDirectory, "node_modules"));
await copySandboxPackages(resolve(outputDirectory, "node_modules"));
const skillsOutput = resolve(buildDirectory, "skills");
await rm(skillsOutput, { recursive: true, force: true });
await cp(resolve(projectDir, "packages/skills"), skillsOutput, { recursive: true });
const providersOutput = resolve(buildDirectory, "providers");
await rm(providersOutput, { recursive: true, force: true });
await cp(resolve(projectDir, "packages/providers/src/language"), resolve(providersOutput, "language"), { recursive: true });
const mediaOutput = resolve(providersOutput, "media");
await mkdir(mediaOutput, { recursive: true });
for (const file of bundledMediaProviderFiles) {
  await cp(resolve(projectDir, "packages/providers/src/media", file), resolve(mediaOutput, file));
}
