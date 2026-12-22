"""SkyDive Linux Python FastAPI sidecar.

Communicates with Tauri core over WebSocket.
Exposes actions: vision capture, executor, terminal, browser, stt, package_mgr.
"""

from __future__ import annotations

from fastapi import FastAPI, WebSocket, WebSocketDisconnect
from fastapi.responses import JSONResponse
import base64
import logging
import shutil
import subprocess
import tempfile
import uvicorn

from vision import VisionPipeline
from executor import Executor
from terminal import TerminalManager
from browser import Browser
from stt import STT
from package_mgr import PackageManager

logging.basicConfig(level=logging.INFO)
logger = logging.getLogger("skydive-sidecar")

app = FastAPI(title="SkyDive Sidecar", version="0.1.0")

# Shared sidecar state (dry_run by default; Rust core toggles real mode)
_vision = VisionPipeline()
_executor = Executor(dry_run=True)
_terminal = TerminalManager()
_browser = Browser()
_stt = STT()
_packages = PackageManager(dry_run=True)


def _capture_screen(quality: int = 80) -> dict:
    """Gerçek ekran görüntüsü: grim (Wayland) -> PIL ile JPEG'e çevir.

    grim yoksa veya başarısız olursa Türkçe hata döner; asla exception fırlatmaz.
    """
    grim = shutil.which("grim")
    if not grim:
        return {
            "action": "capture_screen",
            "success": False,
            "error": "Ekran yakalama kullanılamıyor: grim bulunamadı. Kurulum: sudo dnf install grim",
        }
    png_path = None
    try:
        with tempfile.NamedTemporaryFile(suffix=".png", delete=False) as tmp:
            png_path = tmp.name
        proc = subprocess.run(
            [grim, png_path], capture_output=True, timeout=10, text=True
        )
        if proc.returncode != 0 or not png_path:
            return {
                "action": "capture_screen",
                "success": False,
                "error": f"Ekran yakalama kullanılamıyor: grim başarısız oldu ({(proc.stderr or '').strip()[:200]})",
            }
        from PIL import Image
        import io

        with Image.open(png_path) as img:
            rgb = img.convert("RGB")
            buf = io.BytesIO()
            rgb.save(buf, format="JPEG", quality=max(1, min(100, quality)))
        b64 = base64.b64encode(buf.getvalue()).decode("ascii")
        return {"action": "capture_screen", "success": True, "image_b64": b64}
    except Exception as exc:  # noqa: BLE001 - sidecar asla çökmemeli
        return {
            "action": "capture_screen",
            "success": False,
            "error": f"Ekran yakalama kullanılamıyor: {exc}",
        }
    finally:
        if png_path:
            try:
                import os

                os.unlink(png_path)
            except OSError:
                pass


def _run(cmd: list[str], timeout: int = 10) -> tuple[bool, str, str]:
    """Komut çalıştır, (ok, stdout, stderr) döner; exception fırlatma."""
    try:
        proc = subprocess.run(cmd, capture_output=True, timeout=timeout, text=True)
        return proc.returncode == 0, proc.stdout.strip(), proc.stderr.strip()
    except FileNotFoundError:
        return False, "", f"komut bulunamadı: {cmd[0]}"
    except subprocess.TimeoutExpired:
        return False, "", f"komut zaman aşımına uğradı: {cmd[0]}"
    except Exception as exc:  # noqa: BLE001
        return False, "", str(exc)


def _input_tool() -> str | None:
    """Girdi simülasyon aracını bul: ydotool (Wayland), yoksa None."""
    if shutil.which("ydotool"):
        return "ydotool"
    if shutil.which("wtype"):
        return "wtype"
    return None


class _ActionResult:
    def __init__(self, ok: bool, detail: str, error: str | None = None):
        self.ok = ok
        self.detail = detail
        self.error = error


def _input_move(x: int, y: int) -> _ActionResult:
    tool = _input_tool()
    if not tool:
        return _ActionResult(
            False,
            "girdi aracı yok",
            "ydotool veya wtype kurulu değil. Kurulum: sudo dnf install ydotool (ydotoold çalışmalı)",
        )
    if tool == "ydotool":
        ok, out, err = _run(["ydotool", "mousemove", "-a", f"{x}", f"{y}"], 5)
        if ok:
            return _ActionResult(True, f"fare hareket ettirildi ({x},{y})")
        return _ActionResult(False, "fare hareketi başarısız", err)
    # wtype sadece klavye, fare için yok
    return _ActionResult(False, "wtype fareyi desteklemez", "ydotool gerekli")


def _input_click(x: int, y: int, button: str) -> _ActionResult:
    tool = _input_tool()
    if not tool:
        return _ActionResult(
            False,
            "girdi aracı yok",
            "ydotool kurulu değil. Kurulum: sudo dnf install ydotool (ydotoold çalışmalı)",
        )
    if tool == "ydotool":
        # ydotool click: önce hareket ettir, sonra tıkla
        _run(["ydotool", "mousemove", "-a", f"{x}", f"{y}"], 5)
        btn_map = {"left": "left", "right": "right", "middle": "middle"}
        btn = btn_map.get(button, "left")
        ok, out, err = _run(["ydotool", "click", f"{btn}"], 5)
        if ok:
            return _ActionResult(True, f"fare tıklandı ({x},{y},{btn})")
        return _ActionResult(False, "fare tıkla başarısız", err)
    return _ActionResult(False, "wtype tıklamayı desteklemez", "ydotool gerekli")


def _input_type(text: str) -> _ActionResult:
    tool = _input_tool()
    if not tool:
        return _ActionResult(
            False,
            "girdi aracı yok",
            "ydotool veya wtype kurulu değil. Kurulum: sudo dnf install ydotool (ydotoold çalışmalı)",
        )
    if tool == "ydotool":
        ok, out, err = _run(["ydotool", "type", text], 10)
        if ok:
            return _ActionResult(True, f"yazı yazıldı: {text[:50]}{'...' if len(text) > 50 else ''}")
        return _ActionResult(False, "yazı yazma başarısız", err)
    if tool == "wtype":
        ok, out, err = _run(["wtype", text], 10)
        if ok:
            return _ActionResult(True, f"yazı yazıldı (wtype): {text[:50]}{'...' if len(text) > 50 else ''}")
        return _ActionResult(False, "wtype yazı yazma başarısız", err)
    return _ActionResult(False, "bilinmeyen arac", "")


def _input_press(key: str) -> _ActionResult:
    tool = _input_tool()
    if not tool:
        return _ActionResult(
            False,
            "girdi aracı yok",
            "ydotool veya wtype kurulu değil. Kurulum: sudo dnf install ydotool (ydotoold çalışmalı)",
        )
    # ydotool key: tek tuş (ör. "enter", "escape", "a")
    if tool == "ydotool":
        ok, out, err = _run(["ydotool", "key", key], 5)
        if ok:
            return _ActionResult(True, f"tuş basıldı: {key}")
        return _ActionResult(False, "tuş basma başarısız", err)
    if tool == "wtype":
        ok, out, err = _run(["wtype", key], 5)
        if ok:
            return _ActionResult(True, f"tuş basıldı (wtype): {key}")
        return _ActionResult(False, "wtype tuş basma başarısız", err)
    return _ActionResult(False, "bilinmeyen arac", "")


@app.get("/health")
async def health():
    return {"status": "ok", "stt_available": _stt.is_available(), "browser_available": _browser.is_available()}


@app.websocket("/ws")
async def websocket_endpoint(websocket: WebSocket):
    await websocket.accept()
    logger.info("WebSocket connected")
    try:
        while True:
            data = await websocket.receive_json()
            action = data.get("action", "")
            params = data.get("params") or data.get("payload") or {}
            result = {"action": action, "success": False, "error": "unknown action"}

            try:
                if action == "ping":
                    result = {"action": "ping", "success": True, "pong": True}
                elif action == "health":
                    result = {"action": "health", "success": True, "status": "ok"}
                elif action == "capture_screen":
                    result = _capture_screen(int(params.get("quality", 80)))

                # --- Vision ---
                elif action == "vision.observe":
                    image_b64 = params.get("image_b64", "")
                    obs = _vision.observe(image_b64=image_b64)
                    result = {
                        "action": "vision.observe",
                        "success": True,
                        "image_width": obs.image_width,
                        "image_height": obs.image_height,
                        "ui_tree": [
                            {
                                "role": e.role,
                                "name": e.name,
                                "description": e.description,
                                "x": e.x,
                                "y": e.y,
                                "width": e.width,
                                "height": e.height,
                                "visible": e.visible,
                                "enabled": e.enabled,
                                "focused": e.focused,
                            }
                            for e in obs.ui_tree
                        ],
                        "ocr_text": obs.ocr_text,
                        "timestamp_ms": obs.timestamp_ms,
                    }
                elif action == "vision.diff":
                    image_b64 = params.get("image_b64", "")
                    obs = _vision.observe(image_b64=image_b64)
                    diff = _vision.diff(obs)
                    result = {
                        "action": "vision.diff",
                        "success": True,
                        "changed": diff.changed,
                        "changed_regions": diff.changed_regions,
                        "ui_added_count": len(diff.ui_added),
                        "ui_removed_count": len(diff.ui_removed),
                        "ocr_changed": diff.ocr_changed,
                    }

                # --- Executor ---
                elif action == "executor.click":
                    res = _executor.click(params["x"], params["y"], params.get("button", "left"))
                    result = {"action": "executor.click", "success": res.ok, "detail": res.detail, "error": res.error}
                elif action == "executor.type_text":
                    res = _executor.type_text(params["text"])
                    result = {"action": "executor.type_text", "success": res.ok, "detail": res.detail, "error": res.error}
                elif action == "executor.hotkey":
                    res = _executor.hotkey(*params["keys"])
                    result = {"action": "executor.hotkey", "success": res.ok, "detail": res.detail, "error": res.error}
                elif action == "executor.launch_app":
                    res = _executor.launch_app(params["app_name"])
                    result = {"action": "executor.launch_app", "success": res.ok, "detail": res.detail, "error": res.error}
                elif action == "executor.run_command":
                    res = _executor.run_command(params["command"], params.get("cwd"))
                    result = {"action": "executor.run_command", "success": res.ok, "detail": res.detail, "error": res.error}
                elif action == "executor.read_file":
                    res = _executor.read_file(params["path"])
                    result = {"action": "executor.read_file", "success": res.ok, "detail": res.detail, "error": res.error}
                elif action == "executor.write_file":
                    res = _executor.write_file(params["path"], params["content"])
                    result = {"action": "executor.write_file", "success": res.ok, "detail": res.detail, "error": res.error}
                elif action == "executor.delete_file":
                    res = _executor.delete_file(params["path"])
                    result = {"action": "executor.delete_file", "success": res.ok, "detail": res.detail, "error": res.error}
                elif action == "executor.history":
                    result = {
                        "action": "executor.history",
                        "success": True,
                        "history": [
                            {"ok": h.ok, "action": h.action, "detail": h.detail, "error": h.error}
                            for h in _executor.history()
                        ],
                    }
                # --- Input: fare ve klavye (Wayland/X11) ---
                elif action == "executor.mouse_move":
                    x = int(params.get("x", 0))
                    y = int(params.get("y", 0))
                    res = _input_move(x, y)
                    result = {
                        "action": "executor.mouse_move",
                        "success": res.ok,
                        "detail": res.detail,
                        "error": res.error,
                    }
                elif action == "executor.mouse_click":
                    x = int(params.get("x", 0))
                    y = int(params.get("y", 0))
                    button = str(params.get("button", "left"))
                    res = _input_click(x, y, button)
                    result = {
                        "action": "executor.mouse_click",
                        "success": res.ok,
                        "detail": res.detail,
                        "error": res.error,
                    }
                elif action == "executor.keyboard_type":
                    text = str(params.get("text", ""))
                    res = _input_type(text)
                    result = {
                        "action": "executor.keyboard_type",
                        "success": res.ok,
                        "detail": res.detail,
                        "error": res.error,
                    }
                elif action == "executor.keyboard_press":
                    key = str(params.get("key", ""))
                    res = _input_press(key)
                    result = {
                        "action": "executor.keyboard_press",
                        "success": res.ok,
                        "detail": res.detail,
                        "error": res.error,
                    }

                # --- Terminal ---
                elif action == "terminal.spawn":
                    session = await _terminal.spawn(params.get("session_id", "default"), params.get("cwd"))
                    result = {"action": "terminal.spawn", "success": True, "session_id": session.pid, "cwd": session.cwd}
                elif action == "terminal.send":
                    ok = _terminal.send(params["session_id"], params["data"])
                    result = {"action": "terminal.send", "success": ok, "detail": "sent" if ok else "failed"}
                elif action == "terminal.read":
                    output = _terminal.read_available(params["session_id"], params.get("timeout_ms", 100))
                    result = {"action": "terminal.read", "success": True, "output": output}
                elif action == "terminal.close":
                    ok = _terminal.close(params["session_id"])
                    result = {"action": "terminal.close", "success": ok}
                elif action == "terminal.list":
                    result = {"action": "terminal.list", "success": True, "sessions": _terminal.list_sessions()}

                # --- Browser ---
                elif action == "browser.launch":
                    ok = _browser.launch(params.get("browser", "firefox"), params.get("headless", False))
                    result = {"action": "browser.launch", "success": ok}
                elif action == "browser.navigate":
                    ok = _browser.navigate(params["url"])
                    result = {"action": "browser.navigate", "success": ok}
                elif action == "browser.click":
                    ok = _browser.click(params["selector"])
                    result = {"action": "browser.click", "success": ok}
                elif action == "browser.type":
                    ok = _browser.type(params["selector"], params["text"])
                    result = {"action": "browser.type", "success": ok}
                elif action == "browser.get_text":
                    text = _browser.get_text(params["selector"])
                    result = {"action": "browser.get_text", "success": True, "text": text}
                elif action == "browser.screenshot":
                    img = _browser.screenshot()
                    result = {"action": "browser.screenshot", "success": img is not None, "image_b64": img or ""}
                elif action == "browser.close":
                    _browser.close()
                    result = {"action": "browser.close", "success": True}

                # --- STT ---
                elif action == "stt.load_model":
                    ok = _stt.load_model()
                    result = {"action": "stt.load_model", "success": ok, "available": _stt.is_available()}
                elif action == "stt.transcribe_file":
                    text = _stt.transcribe_file(params["path"])
                    result = {"action": "stt.transcribe_file", "success": True, "text": text}

                # --- Package Manager ---
                elif action == "pkg.install_dnf":
                    res = _packages.install_dnf(params["package"])
                    result = {"action": "pkg.install_dnf", "success": res.ok, "detail": res.detail, "error": res.error}
                elif action == "pkg.install_flatpak":
                    res = _packages.install_flatpak(params["package"], params.get("remote", "flathub"))
                    result = {"action": "pkg.install_flatpak", "success": res.ok, "detail": res.detail, "error": res.error}
                elif action == "pkg.install_rpm":
                    res = _packages.install_rpm(params["rpm_path"])
                    result = {"action": "pkg.install_rpm", "success": res.ok, "detail": res.detail, "error": res.error}
                elif action == "pkg.clone_github":
                    res = _packages.clone_github(params["repo_url"], params.get("dest"))
                    result = {"action": "pkg.clone_github", "success": res.ok, "detail": res.detail, "error": res.error}

                # --- Config ---
                elif action == "config.dry_run":
                    enabled = bool(params.get("enabled", True))
                    _executor.dry_run = enabled
                    _packages.dry_run = enabled
                    result = {"action": "config.dry_run", "success": True, "dry_run": enabled}
                elif action == "config.history":
                    result = {
                        "action": "config.history",
                        "success": True,
                        "executor_history": [
                            {"ok": h.ok, "action": h.action, "detail": h.detail, "error": h.error}
                            for h in _executor.history()
                        ],
                    }

                else:
                    result["error"] = f"action '{action}' not implemented yet"

            except KeyError as exc:
                result = {"action": action, "success": False, "error": f"missing parameter: {exc}"}
            except Exception as exc:  # noqa: BLE001
                logger.exception("action %s failed", action)
                result = {"action": action, "success": False, "error": str(exc)}

            await websocket.send_json(
                {
                    "action": result.get("action", action),
                    "request_id": data.get("request_id"),
                    "success": bool(result.get("success", False)),
                    "data": result,
                    "error": result.get("error"),
                }
            )
    except WebSocketDisconnect:
        logger.info("WebSocket disconnected")


if __name__ == "__main__":
    uvicorn.run(app, host="127.0.0.1", port=8765)
