#!/usr/bin/env bash
# Portable API app and runtime; never package deployment environment variables.
set -euo pipefail
output=${1:?Usage: package.sh OUTPUT_DIRECTORY [LINUX_NODE_BINARY]}
node_binary=${2:-$(node -p 'process.execPath')}
[[ $(node -p 'process.versions.node.split(".")[0]') == 22 ]]
mkdir -p "$output"
output=$(cd "$output" && pwd)
stage=$(mktemp -d)
trap 'rm -rf "$stage"' EXIT
pnpm --filter @sportos/api build
pnpm --filter @sportos/api deploy --prod "$stage/apps/api"
python3 - "$stage" <<'PYLINKS'
import os, sys
from pathlib import Path
root = Path(sys.argv[1]).resolve()
source = (Path.cwd() / 'apps/api').resolve()
for path in root.rglob('*'):
    if path.is_symlink():
        target = path.resolve()
        if target == source:
            path.unlink()
            path.symlink_to(os.path.relpath(root / 'apps/api', path.parent))
        elif not target.is_relative_to(root):
            raise SystemExit('External package link: ' + str(path.relative_to(root)))
    if path.name in ('.env',) or path.name.startswith(('.env.', 'gha-creds-')):
        raise SystemExit('Private configuration in API package')
    if path.suffix == '.node' and sys.platform != 'linux':
        raise SystemExit('Native dependency requires Linux packaging')
PYLINKS
mkdir -p "$stage/runtime"
cp -L "$node_binary" "$stage/runtime/node"
chmod +x "$stage/runtime/node"
cp "$(dirname "$(dirname "$node_binary")")/LICENSE" "$stage/runtime/NODE-LICENSE"
git rev-parse HEAD > "$stage/REVISION"
tar -czf "$output/api.tar.gz" -C "$stage" .
python3 - "$output/api.tar.gz" <<'PYHASH'
import hashlib,sys
from pathlib import Path
p = Path(sys.argv[1]); p.with_suffix('.gz.sha256').write_text(hashlib.file_digest(p.open('rb'), 'sha256').hexdigest() + '  api.tar.gz\n')
PYHASH
