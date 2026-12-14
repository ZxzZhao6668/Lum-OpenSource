const { flipFuses, FuseVersion, FuseV1Options } = require('@electron/fuses');
const { statSync } = require('node:fs');
const path = require('node:path');
module.exports = async context => {
  const resources = path.join(context.appOutDir, 'resources');
  const required = [
    'app.asar', 'payload/revision.txt', 'payload/lumService.exe', 'payload/bun.exe',
    'payload/web/index.html', 'payload/tools/trumanMap.tool.js', 'payload/mcp/stdio.js',
    'payload/providers/media/a7w.ts', 'payload/providers/media/a7wSeedance25.ts', 'payload/providers/media/starcubeTopaz.ts',
    'payload/providers/media/valeClouds.ts', 'payload/providers/media/lingjing.ts', 'payload/providers/media/yunwenke.ts',
    'payload/nodes/videoNode.umd.js', 'payload/nodes/videoGenerationNode.umd.js',
    'payload/ffmpegWorker.js', 'payload/sandboxProcess.js', 'payload/blender/blender.exe',
    'payload/mediaTools/ffmpeg.exe', 'payload/mediaTools/ffprobe.exe',
  ];
  for (const dependency of ['@silvia-odwyer/photon-node', '@firecrawl/anydoc', '@firecrawl/anydoc-wasm', 'just-bash']) {
    required.push(`payload/node_modules/${dependency}/package.json`);
  }
  for (const relative of required) {
    const file = path.join(resources, relative);
    const stat = statSync(file, { throwIfNoEntry: false });
    if (!stat?.isFile() || !stat.size) throw new Error(`Missing or empty packaged file: ${file}`);
  }
  await flipFuses(path.join(context.appOutDir, 'Lum.exe'), {
    version: FuseVersion.V1,
    [FuseV1Options.RunAsNode]: false,
    [FuseV1Options.EnableNodeOptionsEnvironmentVariable]: false,
    [FuseV1Options.EnableNodeCliInspectArguments]: false,
    [FuseV1Options.EnableEmbeddedAsarIntegrityValidation]: true,
    [FuseV1Options.OnlyLoadAppFromAsar]: true,
  });
};
