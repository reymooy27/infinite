#!/usr/bin/env bash
# Run once as root on the SSH host you monitor from Infinite:
#   sudo ./setup-vpn-host.sh <ssh-username>
# Installs OpenVPN and grants <ssh-username> passwordless sudo for the exact
# commands server/lib/vpn.ts runs. Profiles land in /etc/openvpn/client/<name>.conf,
# which is what the stock openvpn-client@.service template reads.
set -euo pipefail

USER_NAME="${1:?usage: sudo $0 <ssh-username>}"
CONFIG_DIR="/etc/openvpn/client"
SUDOERS="/etc/sudoers.d/infinite-vpn"

if [[ $EUID -ne 0 ]]; then
  echo "Run as root (sudo $0 $USER_NAME)" >&2
  exit 1
fi

if ! id "$USER_NAME" >/dev/null 2>&1; then
  echo "User '$USER_NAME' does not exist on this host" >&2
  exit 1
fi

if ! command -v openvpn >/dev/null 2>&1; then
  if command -v apt-get >/dev/null 2>&1; then
    apt-get update && apt-get install -y openvpn
  elif command -v dnf >/dev/null 2>&1; then
    dnf install -y openvpn
  elif command -v yum >/dev/null 2>&1; then
    yum install -y openvpn
  elif command -v pacman >/dev/null 2>&1; then
    pacman -Sy --noconfirm openvpn
  else
    echo "No supported package manager; install openvpn manually" >&2
    exit 1
  fi
fi

install -d -m 750 "$CONFIG_DIR"

cat >"$SUDOERS" <<EOF
$USER_NAME ALL=(root) NOPASSWD: /usr/bin/systemctl start openvpn-client@*, /usr/bin/systemctl stop openvpn-client@*, /usr/bin/journalctl --no-pager -o cat -n * -u openvpn-client@*, /usr/bin/install -m 600 -o root -g root /tmp/.infinite-vpn-* /etc/openvpn/client/*, /usr/bin/rm -f /etc/openvpn/client/*.conf /etc/openvpn/client/*.auth
EOF
chmod 440 "$SUDOERS"
visudo -cf "$SUDOERS"

systemctl daemon-reload

echo "VPN host ready: openvpn installed, sudoers set for '$USER_NAME'."
echo "Upload a .ovpn from the mobile System Monitor → VPN → Upload .ovpn."