"""PTY-based terminal execution with output streaming.

Spawns a bash process in a pseudo-terminal, streams output line-by-line via
an async queue, and supports sending input back to the process.
"""

from __future__ import annotations

import asyncio
import logging
import os
import pty
import select
from dataclasses import dataclass
from typing import Any

logger = logging.getLogger(__name__)


@dataclass
class TerminalSession:
    """A single PTY terminal session."""

    pid: int
    fd: int
    cwd: str
    alive: bool = True


class TerminalManager:
    """Manages PTY terminal sessions."""

    def __init__(self) -> None:
        self._sessions: dict[str, TerminalSession] = {}

    async def spawn(self, session_id: str, cwd: str | None = None) -> TerminalSession:
        """Spawn a bash PTY session."""
        cwd = cwd or os.path.expanduser("~")
        pid, fd = pty.fork()
        if pid == 0:
            # Child process
            os.chdir(cwd)
            os.execvp("bash", ["bash"])
            os._exit(1)
        # Parent
        session = TerminalSession(pid=pid, fd=fd, cwd=cwd)
        self._sessions[session_id] = session
        logger.info("Spawned terminal session %s (pid=%d, cwd=%s)", session_id, pid, cwd)
        return session

    def send(self, session_id: str, data: str) -> bool:
        """Send input to a terminal session."""
        session = self._sessions.get(session_id)
        if session is None or not session.alive:
            return False
        try:
            os.write(session.fd, data.encode("utf-8"))
            return True
        except OSError as exc:  # noqa: BLE001
            logger.warning("Failed to send to session %s: %s", session_id, exc)
            session.alive = False
            return False

    def read_available(self, session_id: str, timeout_ms: int = 100) -> str:
        """Read available output from a terminal session without blocking."""
        session = self._sessions.get(session_id)
        if session is None:
            return ""
        try:
            ready, _, _ = select.select([session.fd], [], [], timeout_ms / 1000.0)
            if not ready:
                return ""
            data = os.read(session.fd, 4096)
            return data.decode("utf-8", errors="replace")
        except OSError as exc:  # noqa: BLE001
            logger.warning("Failed to read from session %s: %s", session_id, exc)
            session.alive = False
            return ""

    def close(self, session_id: str) -> bool:
        """Close a terminal session."""
        session = self._sessions.pop(session_id, None)
        if session is None:
            return False
        try:
            os.close(session.fd)
        except OSError:  # noqa: BLE001
            pass
        try:
            os.kill(session.pid, 15)  # SIGTERM
        except ProcessLookupError:  # noqa: BLE001
            pass
        session.alive = False
        return True

    def list_sessions(self) -> list[str]:
        """List active session IDs."""
        return list(self._sessions.keys())

    def is_alive(self, session_id: str) -> bool:
        """Check if a session is alive."""
        session = self._sessions.get(session_id)
        return session is not None and session.alive
