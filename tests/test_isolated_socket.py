#!/usr/bin/env python3
"""SkyDive Linux — Isolated Socket Test (Task B).

UNIX domain socket sunucusu ve istemcisi arasındaki iletişimi test eder.
Gerçek `skydive-agent` kullanıcısı ile aynı mekanizmayı kullanır,
fakat test dizini (/tmp) üzerinden çalışır (root gerektirmez).

Çalıştırma:
    cd /home/ilkaycan/Belgeler/Varsayılan Proje/skydive-linux
    PYTHONPATH=sidecar:$PYTHONPATH python tests/test_isolated_socket.py
"""

from __future__ import annotations

import asyncio
import json
import logging
import sys

logging.basicConfig(level=logging.INFO, format="%(levelname)s: %(message)s")
logger = logging.getLogger("test-isolated-socket")

SOCKET_PATH = "/tmp/skydive_agent_test.sock"


async def main() -> int:
    from isolated_ws import IsolatedSocketServer, IsolatedSocketClient

    received_messages: list[dict] = []

    def handler(message: dict) -> dict | None:
        """Sunucu tarafı handler: gelen mesajı işler ve yanıt döndürür."""
        received_messages.append(message)
        action = message.get("action", "unknown")
        if action == "ping":
            return {"ok": True, "pong": True, "echo": message}
        if action == "run_command":
            return {"ok": True, "detail": f"would run: {message.get('command')}"}
        return {"ok": False, "error": f"unknown action: {action}"}

    # 1. Sunucuyu başlat.
    server = IsolatedSocketServer(socket_path=SOCKET_PATH)
    server.set_handler(handler)
    await server.start()
    logger.info(f"✓ Socket sunucusu başlatıldı: {SOCKET_PATH}")

    try:
        # 2. İstemciyle bağlan ve mesaj gönder.
        client = IsolatedSocketClient(socket_path=SOCKET_PATH)

        # Ping testi.
        reply = await client.send({"action": "ping", "data": "test-123"})
        assert reply is not None, "ping yanıtı yok"
        assert reply.get("ok") is True, f"ping başarısız: {reply}"
        assert reply.get("pong") is True, f"pong eksik: {reply}"
        logger.info(f"✓ ping/isolate yanıtı: {reply}")

        # run_command testi.
        reply = await client.send({"action": "run_command", "command": "whoami"})
        assert reply is not None, "run_command yanıtı yok"
        assert reply.get("ok") is True, f"run_command başarısız: {reply}"
        assert "whoami" in reply.get("detail", ""), f"detail eksik: {reply}"
        logger.info(f"✓ run_command isolate yanıtı: {reply}")

        # 3. Sunucu tarafında mesajların alındığını doğrula.
        assert len(received_messages) == 2, f"2 mesaj bekleniyor, {len(received_messages)} geldi"
        assert received_messages[0]["action"] == "ping"
        assert received_messages[1]["action"] == "run_command"
        logger.info("✓ Sunucu tüm mesajları aldı")

        # 4. Bağlantı kesildiğinde temizlik.
        await server.stop()
        logger.info("✓ Sunucu durduruldu")

        logger.info("\n🎉 Tüm isolated socket testleri geçti.")
        return 0

    finally:
        # Sunucuyu her durumda durdur.
        try:
            await server.stop()
        except Exception:  # noqa: BLE001
            pass


if __name__ == "__main__":
    raise SystemExit(asyncio.run(main()))
