#!/bin/sh
set -e
# Drop root before running the app so files written into the mounted project
# tree are owned by the host user, not root. A fresh /data volume is created
# root-owned, so fix it first — then re-exec as PUID:PGID.
MODEL_PATH="${WHISPER_MODEL_PATH:-/app/tinyasr/models/id-ms.tzf}"
MODEL_DIR="$(dirname "$MODEL_PATH")"

download_model() {
  # tinyasr needs the recognizer and its VAD side by side.
  if [ -f "$MODEL_PATH" ] && [ -f "$MODEL_DIR/silero_vad.onnx" ]; then
    return 0
  fi
  echo "[tinyasr] models not found at $MODEL_PATH — downloading..."
  if (cd /app && node /app/scripts/setup-whisper.mjs --models-only --model-dir "$MODEL_DIR"); then
    return 0
  fi
  echo "[tinyasr] model download failed; voice input stays disabled until the model is available"
  return 1
}

if [ "$(id -u)" = "0" ]; then
  PUID="${PUID:-1000}"
  PGID="${PGID:-1000}"
  mkdir -p /data "$MODEL_DIR"
  chown -R "$PUID:$PGID" /data "$MODEL_DIR" 2>/dev/null || true
  if [ ! -f "$MODEL_PATH" ] || [ ! -f "$MODEL_DIR/silero_vad.onnx" ]; then
    (cd /app && su-exec "$PUID:$PGID" node /app/scripts/setup-whisper.mjs --models-only --model-dir "$MODEL_DIR") || \
      echo "[tinyasr] model download failed; voice input stays disabled until the model is available"
  fi
  exec su-exec "$PUID:$PGID" "$@"
fi
if [ ! -f "$MODEL_PATH" ] || [ ! -f "$MODEL_DIR/silero_vad.onnx" ]; then
  download_model || true
fi
exec "$@"
