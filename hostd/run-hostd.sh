#!/bin/sh
# Launcher for the OpenCode host daemon. Resolves `node` at service start
# instead of baking an absolute path into the systemd unit, so the daemon
# survives node being moved/upgraded (system node removed, nvm switch, ...).
# Pin a specific binary with OPENCODE_HOSTD_NODE if needed.
set -eu

node="${OPENCODE_HOSTD_NODE:-}"
if [ -z "$node" ] || [ ! -x "$node" ]; then
  node=""
  for c in \
    "$(command -v node 2>/dev/null || true)" \
    "$HOME"/.nvm/versions/node/*/bin/node \
    /usr/local/bin/node \
    /usr/bin/node \
    "$HOME"/.opencode/bin/node; do
    if [ -n "$c" ] && [ -x "$c" ]; then
      node="$c"
      break
    fi
  done
fi
if [ -z "$node" ]; then
  echo "infinite-opencode-hostd: no node found; set OPENCODE_HOSTD_NODE" >&2
  exit 127
fi
exec "$node" "$(dirname "$0")/opencode-hostd.mjs" "$@"
