#!/usr/bin/env bash
# SkyDive Linux sidecar kurulumu: izole venv oluşturur, bağımlılıkları kurar,
# systemd kullanıcı servisini etkinleştirir.
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"
VENV_DIR="${SKYDIVE_VENV:-$HOME/.local/share/skydive-linux/venv}"
SERVICE_SRC="$REPO_DIR/deploy/skydive-sidecar.service"
SERVICE_DST="$HOME/.config/systemd/user/skydive-sidecar.service"

echo "SkyDive repo : $REPO_DIR"
echo "Venv         : $VENV_DIR"

if ! command -v python3 >/dev/null 2>&1; then
  echo "HATA: python3 bulunamadı. Önce kur: sudo dnf install python3" >&2
  exit 1
fi

# grim ekran yakalama için (Wayland) — yoksa kurulum yine devam eder, uyarı basılır
if ! command -v grim >/dev/null 2>&1; then
  echo "UYARI: 'grim' bulunamadı; ekran yakalama çalışmaz. Kurmak için:"
  echo "       sudo dnf install grim"
fi

python3 -m venv "$VENV_DIR"
"$VENV_DIR/bin/pip" install --upgrade pip
"$VENV_DIR/bin/pip" install -r "$REPO_DIR/sidecar/requirements.txt"

# Servis dosyasını kullanıcı dizinine kopyala ve etkinleştir
mkdir -p "$(dirname "$SERVICE_DST")"
sed -e "s|__REPO_DIR__|$REPO_DIR|g" -e "s|__VENV_DIR__|$VENV_DIR|g" \
  "$SERVICE_SRC" > "$SERVICE_DST"

systemctl --user daemon-reload
systemctl --user enable --now skydive-sidecar.service

echo
echo "Tamam. Sidecar durumu:"
systemctl --user --no-pager status skydive-sidecar.service || true
echo
echo "Sağlık kontrolü: curl -s http://127.0.0.1:8765/health"
curl -s http://127.0.0.1:8765/health || echo "(henüz cevap yok — log: journalctl --user -u skydive-sidecar -f)"
