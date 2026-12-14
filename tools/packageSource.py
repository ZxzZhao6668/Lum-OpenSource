"""Create a portable source archive without local runtime data or dependencies."""
import hashlib
import json
import os
import sys
import time
import zipfile
from pathlib import Path

root = Path(__file__).resolve().parent.parent
destination = Path(sys.argv[1]).resolve()
excludedDirs = {'node_modules', '.git', '.cache', '__pycache__', '.superpowers', '.hutch',
                '.cottontail-tmp', '.vite', '.vite-temp', '.tmp', '.playwright-mcp',
                'playwright-report', 'test-results', 'coverage'}
# Match generated directories by location: src/agent/runtime is application source.
excludedPaths = {
    'vendor/toonflow', 'runtime', 'backups', 'dist', 'build', 'release', 'out', 'payload', 'data',
    'ui',  # Local screenshots, browser captures, exported test documents and generated visual comparisons.
    'app/dist', 'app/build', 'desktop/out', 'desktop/payload', 'desktop/release',
    'desktop/electron-runtime-cache',
    'vendor/lum/build', 'vendor/lum/dist', 'vendor/lum/out',
    'vendor/lum/release', 'vendor/lum/data', 'vendor/lum/work', 'vendor/lum/backup',
    'vendor/lum/compat/macIntel/generated', 'vendor/lum/apps/updateServer/build',
    'vendor/lum/apps/updateServer/public', 'vendor/lum/apps/updateServer/releases',
}
excludedSuffixes = {'.log', '.tsbuildinfo', '.db', '.sqlite', '.sqlite3', '.pem', '.key', '.pfx', '.p12', '.keystore', '.jks', '.ppk', '.kdbx', '.p8', '.keychain', '.keychain-db', '.dmp', '.pyc'}
privateFiles = {'vendor/lum/apps/web/src/assets/wechatContact.png', 'app/public/brand/lumHomeBackground.mp4', 'app/public/brand/lumHomePoster.jpg'}
files = []
for base, dirs, names in os.walk(root):
    dirs[:] = sorted(d for d in dirs if d not in excludedDirs
                     and not (Path(base) == root / 'desktop' and d.startswith('release-'))
                     and Path(base, d).relative_to(root).as_posix() not in excludedPaths
                     and not Path(base, d).is_symlink())
    for name in sorted(names):
        path = Path(base, name)
        if path.relative_to(root).as_posix() in privateFiles:
            continue
        if path.parent == root and name in {'sourceManifest.json', '源码包说明.txt'}:
            continue  # Regenerated below; do not duplicate metadata from an older archive.
        if path.is_symlink() or path.suffix.lower() in excludedSuffixes or name.startswith('.tmp'):
            continue
        if name.startswith('.env') and not name.endswith(('.example', '.sample')):
            continue
        if name in {'settings.json', 'credentials.json', '.DS_Store'}:
            continue
        files.append(path)

destination.parent.mkdir(parents=True, exist_ok=True)
temporary = destination.with_suffix('.zip.partial')
manifest = []
with zipfile.ZipFile(temporary, 'w', compression=zipfile.ZIP_DEFLATED, compresslevel=6) as archive:
    for path in files:
        relative = path.relative_to(root).as_posix()
        data = path.read_bytes()
        archive.writestr('影纪Lum/' + relative, data)
        manifest.append({'path': relative, 'bytes': len(data), 'sha256': hashlib.sha256(data).hexdigest()})
    archive.writestr('影纪Lum/源码包说明.txt', '影纪 Lum 项目源码\n\n包含写作前端、Lum 画布与服务源码、技能、Logo、主页视频、构建配置和依赖锁文件。\n不含 node_modules、构建产物、runtime 用户数据、模型密钥、旧备份与运行日志。\n这是开发源码包，不是免安装软件；解压后需要安装开发依赖并构建。\n桌面壳若已完成，构建与运行说明位于 desktop 目录。\n请保留各第三方组件附带的 LICENSE 与 NOTICE。\n'.encode('utf-8-sig'))
    archive.writestr('影纪Lum/sourceManifest.json', json.dumps(manifest, ensure_ascii=False, indent=2))
with zipfile.ZipFile(temporary) as archive:
    corrupt = archive.testzip()
    if corrupt:
        raise RuntimeError('ZIP integrity failed: ' + corrupt)
    for required in ['app/src/App.tsx', 'app/public/brand/lumLogo.png', 'app/src/assets/projectHorizon.webp', 'vendor/lum/package.json', 'vendor/lum/apps/server/src/agent/runtime/index.ts', 'vendor/lum/apps/server/src/agent/runtime/model.ts', 'vendor/lum/apps/server/src/agent/runtime/types.ts', 'tools/startWorkspace.ps1']:
        if '影纪Lum/' + required not in archive.namelist():
            raise RuntimeError('Missing source: ' + required)
if destination.exists():
    destination.rename(destination.with_name(destination.stem + '-备份-' + time.strftime('%Y%m%d-%H%M%S') + '.zip'))
temporary.rename(destination)
print(json.dumps({'archive': str(destination), 'files': len(files), 'bytes': destination.stat().st_size, 'integrity': 'passed'}, ensure_ascii=False))
