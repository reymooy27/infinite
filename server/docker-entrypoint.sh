#!/bin/sh
set -e
# Drop root before running the app so files written into the mounted project
# tree are owned by the host user, not root. A fresh /data volume is created
# root-owned, so fix it first — then re-exec as PUID:PGID.
MODEL_PATH="${WHISPER_MODEL_PATH:-/app/whisper/models/ggml-small-id-q8_0.bin}"
MODEL_DIR="$(dirname "$MODEL_PATH")"
ENGLISH_MODEL_PATH="${WHISPER_EN_MODEL_PATH:-/app/whisper/models/ggml-base.en-q5_1.bin}"
COMMAND_MODEL_PATH="${COMMAND_MODEL_PATH:-/app/whisper/models/ec-1.5b.Q4_K_M.gguf}"
COMMAND_MODEL_DIR="$(dirname "$COMMAND_MODEL_PATH")"

download_model() {
  if [ -f "$MODEL_PATH" ] && [ -f "$ENGLISH_MODEL_PATH" ]; then
    return 0
  fi
  echo "[whisper] models not found at $MODEL_DIR — downloading..."
  if (cd /app && node /app/scripts/setup-whisper.mjs --models-only --model-dir "$MODEL_DIR"); then
    return 0
  fi
  echo "[whisper] model download failed; voice input stays disabled until the model is available"
  return 1
}

download_command_model() {
  if [ -f "$COMMAND_MODEL_PATH" ]; then
    return 0
  fi
  echo "[command-model] model not found at $COMMAND_MODEL_PATH — downloading..."
  if (cd /app && node /app/scripts/setup-command-model.mjs --models-only --model-dir "$COMMAND_MODEL_DIR"); then
    return 0
  fi
  echo "[command-model] model download failed; local voice-to-command falls back to rule/9router"
  return 1
}

if [ "$(id -u)" = "0" ]; then
  PUID="${PUID:-1000}"
  PGID="${PGID:-1000}"
  mkdir -p /data "$MODEL_DIR" "$COMMAND_MODEL_DIR"
  chown -R "$PUID:$PGID" /data "$MODEL_DIR" "$COMMAND_MODEL_DIR" 2>/dev/null || true
  if [ ! -f "$MODEL_PATH" ] || [ ! -f "$ENGLISH_MODEL_PATH" ]; then
    (cd /app && su-exec "$PUID:$PGID" node /app/scripts/setup-whisper.mjs --models-only --model-dir "$MODEL_DIR") || \
      echo "[whisper] model download failed; voice input stays disabled until the model is available"
  fi
  if [ ! -f "$COMMAND_MODEL_PATH" ]; then
    (cd /app && su-exec "$PUID:$PGID" node /app/scripts/setup-command-model.mjs --models-only --model-dir "$COMMAND_MODEL_DIR") || \
      echo "[command-model] model download failed; local voice-to-command falls back to rule/9router"
  fi
  exec su-exec "$PUID:$PGID" "$@"
fi
if [ ! -f "$MODEL_PATH" ] || [ ! -f "$ENGLISH_MODEL_PATH" ]; then
  download_model || true
fi
if [ ! -f "$COMMAND_MODEL_PATH" ]; then
  download_command_model || true
fi
exec "$@"
