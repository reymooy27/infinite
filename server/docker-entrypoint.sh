#!/bin/sh
set -e
# Drop root before running the app so files written into the mounted project
# tree are owned by the host user, not root. A fresh /data volume is created
# root-owned, so fix it first — then re-exec as PUID:PGID.
if [ "$(id -u)" = "0" ]; then
  PUID="${PUID:-1000}"
  PGID="${PGID:-1000}"
  mkdir -p /data
  chown -R "$PUID:$PGID" /data 2>/dev/null || true
  exec su-exec "$PUID:$PGID" "$@"
fi
exec "$@"