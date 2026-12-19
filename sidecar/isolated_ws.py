"""UNIX domain socket bridge for isolated `skydive-agent` user mode.

The isolated agent runs as a separate Linux user (`skydive-agent`) with its
own Wayland session. This module runs a UNIX domain socket server that the
Rust core connects to, forwarding commands and results between the main
Tauri app and the isolated sidecar.
"""

from __future__ import annotations

import asyncio
import json
import logging
import os
from pathlib import Path

logger = logging.getLogger(__name__)

DEFAULT_SOCKET_PATH = "/run/skydive-agent/skydive.sock"


class IsolatedSocketServer:
    """UNIX domain socket server for isolated agent communication."""

    def __init__(self, socket_path: str = DEFAULT_SOCKET_PATH) -> None:
        self.socket_path = socket_path
        self._server: asyncio.Server | None = None
        self._clients: set[asyncio.StreamWriter] = set()
        self._handler: callable | None = None

    def set_handler(self, handler: callable) -> None:
        """Set the message handler: handler(dict) -> dict (or None for no reply)."""
        self._handler = handler

    async def start(self) -> None:
        """Start listening on the UNIX domain socket."""
        path = Path(self.socket_path)
        path.parent.mkdir(parents=True, exist_ok=True)

        # Remove stale socket
        if path.exists():
            path.unlink()

        self._server = await asyncio.start_unix_server(self._client_connected, path)
        logger.info("Isolated socket server listening on %s", self.socket_path)

    async def stop(self) -> None:
        """Stop the server and close all clients."""
        for writer in list(self._clients):
            try:
                writer.close()
                await writer.wait_closed()
            except Exception:  # noqa: BLE001
                pass
        self._clients.clear()
        if self._server is not None:
            self._server.close()
            await self._server.wait_closed()
        try:
            Path(self.socket_path).unlink(missing_ok=True)  # type: ignore[attr-defined]
        except Exception:  # noqa: BLE001
            pass
        logger.info("Isolated socket server stopped")

    async def _client_connected(
        self, reader: asyncio.StreamReader, writer: asyncio.StreamWriter
    ) -> None:
        self._clients.add(writer)
        logger.info("Isolated client connected")
        try:
            while True:
                line = await reader.readline()
                if not line:
                    break
                line = line.strip()
                if not line:
                    continue
                try:
                    message = json.loads(line.decode("utf-8"))
                except json.JSONDecodeError as exc:
                    logger.warning("Invalid JSON from client: %s", exc)
                    await self._send(writer, {"ok": False, "error": "invalid json"})
                    continue

                if self._handler is not None:
                    try:
                        reply = self._handler(message)
                        if reply is not None:
                            await self._send(writer, reply)
                    except Exception as exc:  # noqa: BLE001
                        logger.error("Handler error: %s", exc)
                        await self._send(writer, {"ok": False, "error": str(exc)})
                else:
                    await self._send(writer, {"ok": False, "error": "no handler"})
        except (ConnectionResetError, BrokenPipeError, asyncio.IncompleteReadError):
            pass
        finally:
            self._clients.discard(writer)
            try:
                writer.close()
                await writer.wait_closed()
            except Exception:  # noqa: BLE001
                pass
            logger.info("Isolated client disconnected")

    async def _send(self, writer: asyncio.StreamWriter, message: dict) -> None:
        data = (json.dumps(message) + "\n").encode("utf-8")
        writer.write(data)
        await writer.drain()

    async def broadcast(self, message: dict) -> None:
        """Send a message to all connected clients."""
        data = (json.dumps(message) + "\n").encode("utf-8")
        for writer in list(self._clients):
            try:
                writer.write(data)
                await writer.drain()
            except Exception:  # noqa: BLE001
                self._clients.discard(writer)


class IsolatedSocketClient:
    """UNIX domain socket client (used by Rust core / main sidecar)."""

    def __init__(self, socket_path: str = DEFAULT_SOCKET_PATH) -> None:
        self.socket_path = socket_path

    async def send(self, message: dict, timeout_s: float = 10.0) -> dict | None:
        """Send a JSON message and wait for a reply."""
        try:
            reader, writer = await asyncio.open_unix_connection(self.socket_path)
        except (ConnectionRefusedError, FileNotFoundError) as exc:
            logger.error("Cannot connect to isolated socket: %s", exc)
            return {"ok": False, "error": f"socket unavailable: {exc}"}

        try:
            data = (json.dumps(message) + "\n").encode("utf-8")
            writer.write(data)
            await writer.drain()

            try:
                line = await asyncio.wait_for(reader.readline(), timeout=timeout_s)
            except asyncio.TimeoutError:
                return {"ok": False, "error": "timeout waiting for reply"}

            if not line:
                return {"ok": False, "error": "connection closed"}

            return json.loads(line.decode("utf-8"))
        except json.JSONDecodeError as exc:
            return {"ok": False, "error": f"invalid reply: {exc}"}
        finally:
            try:
                writer.close()
                await writer.wait_closed()
            except Exception:  # noqa: BLE001
                pass
