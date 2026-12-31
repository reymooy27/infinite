# Infinite Mobile

Android front end for Infinite **focus mode** (Agent · Terminal · Git · Code), no canvas.
Pure client to the existing `server/` on `:7891`. See [`DESIGN.md`](./DESIGN.md).

## Prerequisites

- Node 20+ (nvm is fine)
- JDK 17 + Android SDK (`ANDROID_HOME`) for the native build
- Server running and reachable from the device (same Wi‑Fi / Tailscale)

## Run

```bash
npm install
npx expo prebuild -p android      # generates android/ (Hermes, New Arch)
npx expo run:android              # build + install to emulator/device
```

Release APK:

```bash
cd android && ./gradlew assembleRelease
```

## Point at the server

Settings → **Server API URL** (persisted), or set `EXPO_PUBLIC_API_URL`.
Empty → auto-uses the Metro packager host on port `7891`.

## Status

Wiring in place: REST client, `/ws/ssh` socket, store, navigation, per-feature
screens. Agent tab is live: OpenCode chat over SSE (sessions, streaming,
permissions, questions, plan, model picker, slash commands, @mentions, session
diff). The composer microphone streams raw 16 kHz PCM via `expo-audio` to the
server's `/ws/voice` endpoint (local `tinyasr`), with live committed/
tentative transcript; it does not use the OS/Google speech recognizer. Docker
bakes tinyasr-serve into the server image (models download on first start); native dev runs
`npm run setup:whisper` once. Rebuild the native app after changing
`expo-audio` (`npx expo prebuild -p android`). Code tab is live: lazy file tree
(search, create/rename/delete), a CodeMirror 6 editor in a WebView
(`npm run build:editor` regenerates `src/code/editorHtml.ts`), git diff
overlay, and persisted session. Files screen is live: SFTP upload/download over
`/ws/sftp` — pick files with the document picker to upload, browse the remote
tree and download to a SAF folder (folders arrive as `.tar.gz`). Terminal tab
uses `expo-libghostty` in `src/terminal/TerminalView.tsx` (requires a native
build / dev client; test IME on a real Android device).
