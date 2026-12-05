#!/usr/bin/env bash
set -euo pipefail

APK="${1:-}"
DEVICE="${2:-${KIRIM_DEVICE:-Xiaomi 14T}}"

if [[ -z "$APK" || ! -f "$APK" ]]; then
  echo "usage: send.sh <file> [device-name]  (file not found: '${APK}')" >&2
  exit 1
fi

if ! command -v tailscale >/dev/null 2>&1; then
  echo "tailscale is not installed or not in PATH." >&2
  exit 1
fi

IP="$(tailscale status --json 2>/dev/null | python3 -c '
import sys, json
want = sys.argv[1].strip().lower()
data = json.load(sys.stdin)
exact, android = [], []
for p in (data.get("Peer") or {}).values():
    if not p.get("Online"):
        continue
    ip = (p.get("TailscaleIPs") or [""])[0]
    if not ip:
        continue
    host = (p.get("HostName") or "").lower()
    dns = (p.get("DNSName") or "").split(".")[0].lower()
    if want and (want == host or want == dns or want in host or want in dns):
        exact.append(ip)
    if p.get("OS") == "android" and "xiaomi" in host:
        android.append(ip)
print((exact or android or [""])[0])
' "$DEVICE")"

if [[ -z "$IP" ]]; then
  echo "Device '${DEVICE}' not found or offline on the tailnet." >&2
  echo "Online peers:" >&2
  tailscale status 2>/dev/null >&2 || true
  exit 1
fi

SIZE="$(du -h "$APK" | cut -f1)"
echo "→ Sending $(basename "$APK") (${SIZE}) to ${DEVICE} (${IP}) ..."
tailscale file cp "$APK" "${IP}:"
echo "✓ Sent. Accept it in the Tailscale app on the phone, then install."
