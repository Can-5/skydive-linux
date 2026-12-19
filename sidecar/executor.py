"""Action executor: click, type, hotkey, terminal, file ops, app launch.

All actions are dry-runnable: pass dry_run=True to validate without mutating
the system. Real mutations require permission level checks by the caller.
"""

from __future__ import annotations

import logging
import os
import shutil
import subprocess
from dataclasses import dataclass
from typing import Any

logger = logging.getLogger(__name__)


@dataclass
class ActionResult:
    """Result of executing an action."""

    ok: bool
    action: str
    detail: str
    error: str | None = None


class Executor:
    """Executes desktop actions on behalf of the AI agent."""

    def __init__(self, dry_run: bool = False) -> None:
        self.dry_run = dry_run
        self._history: list[ActionResult] = []

    def click(self, x: int, y: int, button: str = "left") -> ActionResult:
        """Click at screen coordinates (x, y)."""
        action = f"click({x},{y},{button})"
        if self.dry_run:
            res = ActionResult(True, action, "dry-run: would click", None)
            self._history.append(res)
            return res
        try:
            import pyautogui  # noqa: PLC0415

            pyautogui.click(x, y, button=button)
            res = ActionResult(True, action, "clicked", None)
        except Exception as exc:  # noqa: BLE001
            res = ActionResult(False, action, "", str(exc))
        self._history.append(res)
        return res

    def type_text(self, text: str) -> ActionResult:
        """Type text at the current focus point."""
        action = f"type({len(text)} chars)"
        if self.dry_run:
            res = ActionResult(True, action, f"dry-run: would type {len(text)} chars", None)
            self._history.append(res)
            return res
        try:
            import pyautogui  # noqa: PLC0415

            pyautogui.write(text)
            res = ActionResult(True, action, "typed", None)
        except Exception as exc:  # noqa: BLE001
            res = ActionResult(False, action, "", str(exc))
        self._history.append(res)
        return res

    def hotkey(self, *keys: str) -> ActionResult:
        """Press a hotkey combination (e.g., ctrl+c, alt+tab)."""
        action = f"hotkey({'+'.join(keys)})"
        if self.dry_run:
            res = ActionResult(True, action, f"dry-run: would press {'+'.join(keys)}", None)
            self._history.append(res)
            return res
        try:
            import pyautogui  # noqa: PLC0415

            pyautogui.hotkey(*keys)
            res = ActionResult(True, action, "pressed", None)
        except Exception as exc:  # noqa: BLE001
            res = ActionResult(False, action, "", str(exc))
        self._history.append(res)
        return res

    def launch_app(self, app_name: str) -> ActionResult:
        """Launch an application by name."""
        action = f"launch_app({app_name})"
        if self.dry_run:
            res = ActionResult(True, action, f"dry-run: would launch {app_name}", None)
            self._history.append(res)
            return res
        try:
            subprocess.Popen([app_name], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
            res = ActionResult(True, action, f"launched {app_name}", None)
        except FileNotFoundError:
            res = ActionResult(False, action, "", f"application not found: {app_name}")
        except Exception as exc:  # noqa: BLE001
            res = ActionResult(False, action, "", str(exc))
        self._history.append(res)
        return res

    def run_command(self, command: str, cwd: str | None = None) -> ActionResult:
        """Run a shell command and capture output."""
        action = f"run_command({command[:80]}...)"
        if self.dry_run:
            res = ActionResult(True, action, f"dry-run: would run {command[:80]}", None)
            self._history.append(res)
            return res
        try:
            result = subprocess.run(
                command,
                shell=True,
                cwd=cwd,
                capture_output=True,
                text=True,
                timeout=30,
            )
            output = result.stdout + result.stderr
            res = ActionResult(result.returncode == 0, action, output, None if result.returncode == 0 else output)
        except subprocess.TimeoutExpired:
            res = ActionResult(False, action, "", "command timed out")
        except Exception as exc:  # noqa: BLE001
            res = ActionResult(False, action, "", str(exc))
        self._history.append(res)
        return res

    def read_file(self, path: str) -> ActionResult:
        """Read a text file."""
        action = f"read_file({path})"
        if self.dry_run:
            res = ActionResult(True, action, f"dry-run: would read {path}", None)
            self._history.append(res)
            return res
        try:
            with open(path, "r", encoding="utf-8") as f:
                content = f.read()
            res = ActionResult(True, action, content, None)
        except Exception as exc:  # noqa: BLE001
            res = ActionResult(False, action, "", str(exc))
        self._history.append(res)
        return res

    def write_file(self, path: str, content: str) -> ActionResult:
        """Write text to a file."""
        action = f"write_file({path})"
        if self.dry_run:
            res = ActionResult(True, action, f"dry-run: would write {path}", None)
            self._history.append(res)
            return res
        try:
            os.makedirs(os.path.dirname(path) or ".", exist_ok=True)
            with open(path, "w", encoding="utf-8") as f:
                f.write(content)
            res = ActionResult(True, action, f"wrote {len(content)} bytes", None)
        except Exception as exc:  # noqa: BLE001
            res = ActionResult(False, action, "", str(exc))
        self._history.append(res)
        return res

    def delete_file(self, path: str) -> ActionResult:
        """Delete a file."""
        action = f"delete_file({path})"
        if self.dry_run:
            res = ActionResult(True, action, f"dry-run: would delete {path}", None)
            self._history.append(res)
            return res
        try:
            os.remove(path)
            res = ActionResult(True, action, f"deleted {path}", None)
        except FileNotFoundError:
            res = ActionResult(False, action, "", f"file not found: {path}")
        except Exception as exc:  # noqa: BLE001
            res = ActionResult(False, action, "", str(exc))
        self._history.append(res)
        return res

    def history(self) -> list[ActionResult]:
        """Return the action history."""
        return list(self._history)
