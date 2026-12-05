---
name: build-apk
description: >
  Build the Infinite mobile Android APK with Gradle — debug (assembleDebug) or
  release (assembleRelease) depending on what the user asks — and send it to the
  owner's phone over Tailscale. Use when the user says "build apk", "buat apk",
  "build release", "build debug", "kirim apk ke hp", "deploy ke xiaomi",
  "assembleDebug"/"assembleRelease", or asks to get the mobile app onto the phone.
---

# Build APK & kirim ke HP (Tailscale)

Default target: **Xiaomi 14T** (tailnet name `xiaomi-14t`). Override with the 2nd arg
to `send.sh` or the `KIRIM_DEVICE` env var.

## 1. Build (debug atau release)

Pilih varian sesuai permintaan user (default **debug** kalau tidak disebut):

```bash
bash .opencode/skills/build-apk/scripts/build.sh debug     # default
bash .opencode/skills/build-apk/scripts/build.sh release   # bila user minta release
```

`build.sh` meng-`cd` ke `apps/mobile/android`, memuat nvm bila `node` belum ada di PATH,
menyetel `ANDROID_HOME` (default `$HOME/Android/Sdk`), lalu `./gradlew assemble<Variant>`.
Build bisa beberapa menit — jalankan dengan timeout besar (atau background), tunggu selesai.

APK:
- debug → `apps/mobile/android/app/build/outputs/apk/debug/app-debug.apk`
- release → `apps/mobile/android/app/build/outputs/apk/release/app-release.apk`

Catatan: release di repo ini di-sign dengan debug keystore (lihat `app/build.gradle`),
jadi tetap bisa di-install/update tanpa uninstall; ukurannya lebih kecil dari debug.

## 2. Kirim ke HP

```bash
bash .opencode/skills/build-apk/scripts/send.sh \
  apps/mobile/android/app/build/outputs/apk/debug/app-debug.apk
```

Untuk release, ganti path-nya:
```bash
bash .opencode/skills/build-apk/scripts/send.sh \
  apps/mobile/android/app/build/outputs/apk/release/app-release.apk
```

`send.sh` me-resolve IP device dari `tailscale status --json` (cocokkan nama; fallback
ke peer android yang namanya mengandung "xiaomi"), lalu `tailscale file cp <apk> <ip>:`.

Device lain: `KIRIM_DEVICE="Redmi Pad" bash .../send.sh <apk>`.

## 3. Di HP

Buka app **Tailscale → Files** untuk menerima file, lalu install (izinkan "install
unknown apps" saat diminta). APK debug ditandatangani debug keystore, jadi menimpa
install debug sebelumnya tanpa uninstall.

## Jika gagal

- Device offline → cek `tailscale status` (harus ada `xiaomi-14t ... android`).
- `gradlew` error → butuh JDK 17 + `ANDROID_HOME`; bila `apps/mobile/android/` belum ada,
  jalankan `cd apps/mobile && npx expo prebuild -p android` dulu.
- File tidak masuk → aktifkan Taildrop di app Tailscale Android.
