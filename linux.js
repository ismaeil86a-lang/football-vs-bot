// Linux: some systems (Ubuntu 24.04 and newer) do not let an AppImage use the sandbox of Chromium, and the game would not open at all.
// A small starter asks first, and only there it starts the game without that sandbox. The game shows nothing but its own files anyway.
const fs = require('fs'), path = require('path');
exports.default = async c => {
  if (c.electronPlatformName !== 'linux') return;
  const f = path.join(c.appOutDir, c.packager.executableName);
  fs.renameSync(f, f + '.bin');
  fs.writeFileSync(f, `#!/bin/sh
me=$(readlink -f "$0")
if [ "$(id -u)" != 0 ] && unshare -Ur true 2>/dev/null; then exec "$me.bin" "$@"; else exec "$me.bin" --no-sandbox "$@"; fi
`, { mode: 0o755 });
};
