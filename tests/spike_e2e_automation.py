#!/usr/bin/env python3
"""SkyDive Linux — Gerçek Otomasyon Akışı Spike'ı (Task C).

Bu spike, Python sidecar'ı başlatır, WebSocket üzerinden bağlanır ve
gerçek bir sistem komutu çalıştırır (executor.run_command → terminal PTY).
Amaç: sidecar → executor → terminal → komut çıkışı boru hattının
gerçekten çalıştığını doğrulamak.

Güvenli komut (yazma yok, ağ yok): `whoami` ve `echo "skydive-e2e-ok"`.

Çalıştırma:
    cd /home/ilkaycan/Belgeler/Varsayılan Proje/skydive-linux
    PYTHONPATH=sidecar:$PYTHONPATH python tests/spike_e2e_automation.py
"""

from __future__ import annotations

import asyncio
import json
import logging
import subprocess
import sys
import time

import websockets

logging.basicConfig(level=logging.INFO, format="%(levelname)s: %(message)s")
logger = logging.getLogger("spike-e2e")

SIDECAR_PORT = 8765
WS_URL = f"ws://127.0.0.1:{SIDECAR_PORT}/ws"

# Komutlar: güvenli, salt-okunur, ağa ihtiyaç duymayan.
# whoami mevcut kullanıcı adını döner; echo sabit bir metin döner.
TEST_COMMANDS = [
    ("whoami", None),  # çıktının boş olmaması yeterli
    ("echo 'skydive-e2e-ok'", "skydive-e2e-ok"),
]


async def send_action(websocket, action: str, params: dict) -> dict:
    """WebSocket üzerinden bir action gönderir ve yanıtı döndürür."""
    message = {"action": action, "params": params}
    await websocket.send(json.dumps(message))
    raw = await websocket.recv()
    return json.loads(raw)


async def main() -> int:
    # 1. Python sidecar'ı alt işlem olarak başlat.
    logger.info("Python sidecar başlatılıyor: sidecar/main.py")
    sidecar_proc = subprocess.Popen(
        [sys.executable, "sidecar/main.py"],
        cwd="/home/ilkaycan/Belgeler/Varsayılan Proje/skydive-linux",
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
        text=True,
    )

    # Sidecar'ın portu açması için kısa bekle.
    await asyncio.sleep(2.0)

    if sidecar_proc.poll() is not None:
        out, err = sidecar_proc.communicate()
        logger.error(f"Sidecar başlatılamadı. stdout={out}, stderr={err}")
        return 1

    try:
        # 2. WebSocket bağlantısı.
        logger.info(f"WebSocket bağlanılıyor: {WS_URL}")
        async with websockets.connect(WS_URL) as websocket:
            # Ping testi.
            res = await send_action(websocket, "ping", {})
            assert res.get("success") is True, f"ping başarısız: {res}"
            logger.info("✓ ping başarılı")

            # config.dry_run=False — gerçek komut çalıştırmaya izin ver.
            # whoami salt-okunur bir komuttur, güvenlidir.
            res = await send_action(websocket, "config.dry_run", {"enabled": False})
            assert res.get("success") is True, f"dry_run kapatılamadı: {res}"
            logger.info("✓ config.dry_run=False (gerçek mod etkin)")

            # 3. Gerçek komut çalıştırma (executor.run_command).
            for cmd, expected_contains in TEST_COMMANDS:
                logger.info(f"Komut çalıştırılıyor: {cmd}")
                res = await send_action(
                    websocket, "executor.run_command", {"command": cmd}
                )
                logger.info(f"  yanıt: {res}")
                assert res.get("success") is True, f"komut başarısız: {cmd} → {res}"
                detail = res.get("detail") or ""
                assert detail.strip(), f"'{cmd}' boş çıktı verdi: {res}"
                if expected_contains is not None:
                    assert expected_contains in detail, (
                        f"'{cmd}' çıkışı '{expected_contains}' içermiyor: {detail}"
                    )
                logger.info(f"✓ '{cmd}' → '{detail.strip()}'")

            logger.info("\n🎉 Tüm spike testleri geçti — otomasyon boru hattı çalışıyor.")
            return 0

    finally:
        # Sidecar'ı durdur.
        logger.info("Sidecar durduruluyor...")
        sidecar_proc.terminate()
        try:
            sidecar_proc.wait(timeout=5)
        except subprocess.TimeoutExpired:
            sidecar_proc.kill()


if __name__ == "__main__":
    raise SystemExit(asyncio.run(main()))
