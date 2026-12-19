# Infinite Mobile — Design

Front end Android (Expo React Native) untuk **focus mode** Infinite, **tanpa kanvas**.
App mobile = client murni ke backend yang sudah ada (`server/`, `:7891`); server tidak diubah.

- Target: Android (build lokal: `expo prebuild` + Gradle / Android SDK).
- Referensi web: `src/` (focus mode = `src/components/FocusModeLayout.tsx`).

---

## 1. Scope

Masuk:
- **Agent** (OpenCode chat) — panel utama.
- **Terminal** SSH (multi-tab, tmux).
- **Git** — status, diff, stage/commit/push/pull, AI commit message.
- **Code editor** — file tree, baca/edit/simpan, overlay diff.
- **System monitor** — CPU/mem/net/disk/proses/port + disk cleanup.
- **Docker manager** — containers/images/volumes/networks + log/inspect.
- **Connections** (SSH) & **Projects** & **Settings**.
- **Voice input** — raw PCM 16 kHz dari `expo-audio` (`useAudioStream`) lewat
  `/ws/voice`, transkripsi lokal Whisper di server (bukan Google/OS recognizer).
- **Notifications**.

Di luar scope: kanvas, drag/resize window, relay agent UI (tetap jalan di server), dev-browser tunnel (fase lanjut).

---

## 2. Topologi & jaringan

```
HP Android (Expo app)                        Host (server sekarang, :7891)
├─ REST  http://<ip>:7891/api/*        ───▶  Express routes
├─ WS    ws://<ip>:7891/ws/ssh         ───▶  ssh2 + PTY
├─ WS    ws://<ip>:7891/ws/voice       ───▶  local whisper.cpp (+ Silero VAD)
└─ SSE   /api/opencode/:pid/proxy/event ───▶ opencode serve (via hostd)
```

- Backend tanpa auth (mode `local-user`), CORS `origin:true` → bisa konek langsung dari LAN.
- Base URL di-resolve dari `EXPO_PUBLIC_API_URL` (lihat `src/config.ts`). Kosong → fallback dev.
- Node `server.listen(PORT)` sudah bind semua interface.
- **Keamanan**: jangan ekspos `:7891` ke internet. Untuk akses di luar LAN → Tailscale / Cloudflare Tunnel / reverse proxy + auth. Wajib sebelum dipakai nyata.
- Android dev pakai cleartext HTTP → `app.json` `android.usesCleartextTraffic: true` (dev). Produksi → HTTPS + matikan cleartext.

---

## 3. Struktur monorepo

```
infinite/
├─ server/                     # TIDAK diubah
├─ src/                        # web (TIDAK diubah)
├─ packages/shared/            # kontrak data murni (dipakai mobile; web opsional menyusul)
│   └─ src/{index,types,git-types}.ts
└─ apps/mobile/                # app Expo
    ├─ app/                    # expo-router
    │   ├─ _layout.tsx
    │   ├─ (tabs)/{_layout,index,terminal,git,code}.tsx
    │   ├─ monitor.tsx  docker.tsx  connections.tsx  settings.tsx
    ├─ src/
    │   ├─ config.ts           # resolve base URL
    │   ├─ api/{client,endpoints}.ts
    │   ├─ ws/sshClient.ts     # /ws/ssh client
    │   ├─ stores/useAppStore.ts
    │   ├─ terminal/TerminalView.tsx   # seam libghostty (BYO-PTY)
    │   ├─ theme.ts  components/Screen.tsx
    ├─ metro.config.js  babel.config.js  app.json  tsconfig.json
```

Pemakaian tanpa npm-workspace root (agar `npm install` web tidak terganggu): `apps/mobile` mereferensi shared via `file:../../packages/shared` + `extraNodeModules`/`watchFolders` di Metro. Web tetap pakai `src/`.

---

## 4. Kontrak data (`packages/shared`)

Sumber kebenaran tetap `server/`. Shared memuat salinan tipe yang stabil:
`SSHConnection`, `Project`, `SshSession`; `SysStats`; `Docker{Container,Image,Volume,Network}`; `GitStatusPayload`/`GitAction`/`GitChange`; `OcSession`/`OcPart` (ringkas).

---

## 5. Fitur

### 5.1 Terminal (decision: libghostty, BYO-PTY)

- Engine: **`expo-libghostty`** (libghostty — engine yang sama dipakai Termius sejak Android 8.0.0). Alternatif/fallback: `@xterm/headless` + renderer RN; fallback terakhir: xterm di `react-native-webview`.
- Backend sudah menyediakan PTY byte via `ws://…/ws/ssh`. View hanya: terima byte → render; kirim input/resize.

Protokol (sama seperti web `src/apps/registry.tsx`):
```
client → server : {"type":"data","data":"..."}  | {"type":"resize","cols","rows"}
                  {"type":"ping"} tiap 20s        | {"type":"cleanup"}
server → client : binary ArrayBuffer (PTY output) | {"type":"error","message"}
```
Mapping ke `expo-libghostty`:
```
ws.onmessage(arrayBuffer) → terminal.current.write(base64)
onInput({data})           → ws.send({type:"data",data})
onResize({cols,rows})     → ws.send({type:"resize",cols,rows})
onTitleChange/onBell/onDirectoryChange → header/notifikasi/cwd
```
- **Multi-tab**: `useWindowStore`-like tab state → satu socket per tab.
- **tmux keypad + quick-bar**: overlay RN, kirim `{type:"data"}` (prefix `\x02`); reuse pref `quickBarSlots`.
- **Reconnect**: replay N baris terakhir (port `terminalBufferCache`).
- Catatan: `expo-libghostty` butuh dev client / prebuild (native), ABI arm64-v8a/x86_64. Cek kompatibilitas SDK 58 saat install.

### 5.2 Agent (OpenCode)

- Semua lewat proxy, kontrak identik web: `POST /api/opencode/:pid/start|stop`, `GET …/status`; `…/proxy/session`, `…/proxy/session/:sid/message`, `…/command`, `…/provider`, `…/find/file`, `…/permission/:id/reply`, `…/question/:id/reply`.
- Streaming: `GET …/proxy/event` → **SSE**; pakai `react-native-sse` (EventSource polyfill). Parsing event → `packages/shared` (`opencode-parts` menyusul).
- UI: `FlatList` inverted, markdown (`react-native-markdown-display`), code block + copy, komposer, lampiran (`expo-image-picker`), plan checklist, prompt permission/ask inline, model picker.
- Voice: `expo-speech-recognition` (STT on-device) → teks → `/api/voice/translate`.

### 5.3 Git

- Data: `GET /api/projects/:id/git-status` (`GitStatusPayload`), `GET …/git/diff`, `GET …/git/commit-diff`, `GET …/git/commit-details`, `POST …/git/action` (`GitAction`), `POST …/git/generate-commit-message`.
- UI: status tree (staged/unstaged/untracked/conflicted), diff viewer (`FlatList` virtualized untuk diff besar), aksi stage/unstage/discard/commit/branch/push/pull/stash, daftar commit + file, tombol GitHub, AI commit message.

### 5.4 Code editor (decision: CodeMirror 6 via Expo DOM; native opsional)

Monaco tidak punya RN. Pilihan:
1. **CodeMirror 6 di WebView / Expo DOM component** ⭐ — ~200KB vs Monaco 3–5MB, offline, IME Android sudah dibereskan oleh `@actualwave/react-native-codeditor`. RN ⇄ editor: `files/read` masuk, `onChange` (uncontrolled) keluar, `files/write` simpan.
2. Monaco di WebView — faithful tapi berat; tidak disarankan mobile.
3. **`react-native-codepad`** (native C++/tree-sitter, tanpa WebView) — target upgrade; sangat baru.

- Overlay diff: `GET …/git/file-head` (HEAD) vs konten buffer.
- File tree: `GET …/files`, `…/files/read|write|create|rename`, `…/files/search`.
- Untuk file besar: pakai `onChange` (delta), hindari copy seluruh dokumen tiap keystroke.

### 5.5 System monitor

- Data: `GET /api/sysmon/:cid/stats` (`SysStats`), `POST …/kill`, `GET|POST …/disk-cleanup`.
- UI: meter CPU (total+per-core), mem/swap, net rx/tx, disks, `FlatList` proses (sort server-side via param), ports; aksi kill (SIGTERM/SIGKILL); disk-cleanup scan → pilih → hapus → tampilkan `before→after`.
- Render: view RN native + `react-native-svg` untuk meter/sparkline.

### 5.6 Docker manager

- Data: `GET /api/docker/:cid/{containers,images,volumes,networks}`, `POST …/containers/:action`, `GET …/containers/:id/logs|inspect`, `POST …/{images/remove,volumes/remove,networks/remove,prune}`.
- UI: segmented tab per resource; row → `BottomSheet` aksi (start/stop/restart/pause/remove); modal log & inspect; stats CPU/mem sudah ikut di `/containers`.

### 5.7 Connections / Projects / Settings

- Connections: `GET/POST/DELETE /api/connections` (kredensial dienkripsi server-side).
- Projects: `GET/POST /api/projects`; project = working dir + connection.
- Settings (mobile): base URL server, font terminal/chat, quick-bar slots, auto-tmux, tema. Simpan di `AsyncStorage`.

### 5.8 Voice & notifikasi

- Voice: `expo-speech-recognition` → `/api/voice/translate`.
- Notifikasi: `expo-notifications` (bell terminal → notif lokal; push web tetap di server).

---

## 6. Cross-cutting

- **Navigasi**: `expo-router`. Tabs: `Agent · Terminal · Git · Code`; layar stack: `monitor`, `docker`, `connections`, `settings`.
- **State**: Zustand + persist `AsyncStorage` (port store web yang DOM-free).
- **Theming**: `src/theme.ts` token (bg `#0a0a0a`, fg `#e0e0e0`, aksen), font mono JetBrains. NativeWind opsional menyusul (hindari kombinasi Tailwind v4/NativeWind v4 yang belum stabil).
- **Data layer**: satu `apiClient` (fetch). Streaming hanya terminal (WS) & agent (SSE).
- **UI kit bersama**: Screen, Panel, Segmented, BottomSheet, DiffView, StatusBadge.

---

## 7. Build & release (lokal, Android SDK)

Prasyarat: JDK 17 + Android SDK (`ANDROID_HOME`) + `expo` CLI.

```bash
cd apps/mobile
npm install
npx expo prebuild -p android          # generate android/ (gradle, Hermes, New Arch)
npx expo run:android                  # dev ke emulator/device
cd android && ./gradlew assembleRelease   # APK rilis (butuh keystore)
```
Signing: isi `android/app/build.gradle` `signingConfigs.release` + `keystore.properties`.

---

## 8. Risiko & fallback

| Risiko | Mitigasi |
|---|---|
| `expo-libghostty` belum matang / SDK mismatch | fallback `@xterm/headless` + renderer; terakhir WebView xterm |
| Code editor via DOM berat | CodeMirror 6 (bukan Monaco); kurangi fitur (tanpa IntelliSense) |
| IME terminal Android | libghostty sudah handle; uji di device nyata |
| Backend tanpa auth | tunnel/proxy + auth sebelum akses jarak jauh |
| Diff besar lambat | virtualized list + delta, bukan render penuh |

---

## 9. Roadmap & estimasi (1 dev)

| Fase | Isi | Estimasi |
|---|---|---|
| F0 | Monorepo + scaffold + koneksi REST | 1–2 hari |
| F1 (MVP) | Terminal (libghostty) + Agent (proxy+SSE) | 1,5–2 minggu |
| F2 | Git + Files + Connections/Projects | 5–7 hari |
| F3 | Code editor + Docker + System monitor | 6–8 hari |
| F4 | Voice, notifikasi, polish, tema | 3–5 hari |
| F5 | Build & release APK | 1–2 hari |

Total ~4–6 minggu (MVP ~2 minggu).
