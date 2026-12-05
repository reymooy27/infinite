#!/usr/bin/env bash
set -euo pipefail

VARIANT="${1:-debug}"
case "$VARIANT" in
  debug|release) ;;
  *)
    echo "usage: build.sh [debug|release]" >&2
    exit 1
    ;;
esac

ROOT="$(git rev-parse --show-toplevel 2>/dev/null || pwd)"
cd "$ROOT/apps/mobile/android"

if ! command -v node >/dev/null 2>&1 && [ -s "$HOME/.nvm/nvm.sh" ]; then
  # shellcheck disable=SC1091
  . "$HOME/.nvm/nvm.sh"
fi

export ANDROID_HOME="${ANDROID_HOME:-${ANDROID_SDK_ROOT:-$HOME/Android/Sdk}}"

if [[ "$VARIANT" == release ]]; then
  ./gradlew assembleRelease --console=plain
else
  ./gradlew assembleDebug --console=plain
fi

echo "APK: $ROOT/apps/mobile/android/app/build/outputs/apk/$VARIANT/app-$VARIANT.apk"
