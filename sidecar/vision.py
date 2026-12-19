"""Vision pipeline: screen capture, AT-SPI UI tree, OCR, and frame diffing.

Captures the desktop via ScreenCast portal (base64 JPEG over WebSocket from
frontend), reads the structural UI tree via AT-SPI, runs OCR for text
extraction, and detects changes between consecutive observations.
"""

from __future__ import annotations

import base64
import io
import logging
import time
from dataclasses import dataclass, field
from typing import Any

import numpy as np
from PIL import Image

logger = logging.getLogger(__name__)


@dataclass
class UIElement:
    """A single element from the AT-SPI UI tree."""

    role: str
    name: str | None
    description: str | None
    x: int
    y: int
    width: int
    height: int
    visible: bool
    enabled: bool
    focused: bool
    children: list["UIElement"] = field(default_factory=list)


@dataclass
class Observation:
    """A single desktop observation: image + UI tree + OCR text."""

    image_b64: str
    image_width: int
    image_height: int
    ui_tree: list[UIElement]
    ocr_text: str
    timestamp_ms: int


@dataclass
class DiffResult:
    """Result of comparing two observations."""

    changed: bool
    changed_regions: list[tuple[int, int, int, int]] = field(default_factory=list)
    ui_added: list[UIElement] = field(default_factory=list)
    ui_removed: list[UIElement] = field(default_factory=list)
    ocr_changed: bool = False


class ScreenCapture:
    """Captures desktop screenshots from base64 JPEG payloads.

    In production the base64 JPEG arrives from the frontend over WebSocket
    (ScreenCast portal). In tests a synthetic image can be injected.
    """

    def __init__(self, max_bytes: int = 4_000_000) -> None:
        self.max_bytes = max_bytes
        self._last_image: np.ndarray | None = None

    def decode(self, image_b64: str) -> np.ndarray:
        """Decode a base64 JPEG string into an RGB numpy array."""
        raw = base64.b64decode(image_b64)
        if len(raw) > self.max_bytes:
            raise ValueError(f"image too large: {len(raw)} bytes > {self.max_bytes}")
        img = Image.open(io.BytesIO(raw)).convert("RGB")
        return np.array(img)

    def capture(self) -> np.ndarray | None:
        """Return the last captured image, or None if none captured yet."""
        return self._last_image

    def store(self, image: np.ndarray) -> None:
        """Store an image as the current frame."""
        self._last_image = image


class ATSPITree:
    """Reads the structural UI tree via AT-SPI.

    Uses pyatspi when available. Falls back to an empty tree when AT-SPI is
    not available (e.g., in headless test environments).
    """

    def __init__(self) -> None:
        self._available = self._check_availability()

    def _check_availability(self) -> bool:
        try:
            import pyatspi  # noqa: F401
            return True
        except ImportError:
            return False

    def is_available(self) -> bool:
        return self._available

    def get_tree(self) -> list[UIElement]:
        """Return the current desktop UI tree, or empty list if unavailable."""
        if not self._available:
            logger.debug("AT-SPI not available, returning empty tree")
            return []
        try:
            import pyatspi

            desktop = pyatspi.Registry.getDesktop()
            return [self._element_from_accessible(desktop)]
        except Exception as exc:  # noqa: BLE001
            logger.warning("AT-SPI tree read failed: %s", exc)
            return []

    def _element_from_accessible(self, accessible: Any) -> UIElement:
        try:
            role = str(accessible.getRole())
            name = accessible.getName() or None
            description = accessible.getDescription() or None
            x, y = (0, 0)
            if hasattr(accessible, "getScreenCoords"):
                x, y = accessible.getScreenCoords()
            width, height = 0, 0
            if hasattr(accessible, "getSize"):
                width, height = accessible.getSize()
            visible = accessible.getShowing()
            enabled = accessible.getState().contains(pyatspi.STATE_ENABLED)
            focused = accessible.getState().contains(pyatspi.STATE_FOCUSED)
        except Exception:  # noqa: BLE001
            role, name, description = "unknown", None, None
            x, y, width, height = 0, 0, 0, 0
            visible, enabled, focused = False, False, False

        children: list[UIElement] = []
        try:
            for i in range(accessible.getChildCount()):
                children.append(self._element_from_accessible(accessible.getChildAtIndex(i)))
        except Exception:  # noqa: BLE001
            pass

        return UIElement(
            role=role,
            name=name,
            description=description,
            x=x,
            y=y,
            width=width,
            height=height,
            visible=visible,
            enabled=enabled,
            focused=focused,
            children=children,
        )


class OCRReader:
    """OCR text extraction from images.

    Uses pytesseract when available, otherwise returns empty string.
    """

    def __init__(self) -> None:
        self._available = self._check_availability()

    def _check_availability(self) -> bool:
        try:
            import pytesseract  # noqa: F401
            from PIL import Image  # noqa: F401
            return True
        except ImportError:
            return False

    def read_text(self, image: np.ndarray) -> str:
        """Extract text from an image. Returns empty string if OCR unavailable."""
        if not self._available:
            return ""
        try:
            import pytesseract
            from PIL import Image

            img = Image.fromarray(image)
            return pytesseract.image_to_string(img).strip()
        except Exception as exc:  # noqa: BLE001
            logger.warning("OCR failed: %s", exc)
            return ""


class VisionPipeline:
    """Combines screen capture, AT-SPI tree, OCR, and frame diffing."""

    def __init__(self) -> None:
        self.screen = ScreenCapture()
        self.atspi = ATSPITree()
        self.ocr = OCRReader()
        self._prev_observation: Observation | None = None

    def observe(self, image_b64: str | None = None, image: np.ndarray | None = None) -> Observation:
        """Produce a new observation from an image (base64 or numpy array)."""
        if image is None:
            if image_b64 is None:
                raise ValueError("either image_b64 or image must be provided")
            image = self.screen.decode(image_b64)

        self.screen.store(image)
        ui_tree = self.atspi.get_tree()
        ocr_text = self.ocr.read_text(image)
        h, w = image.shape[:2]

        observation = Observation(
            image_b64=image_b64 or "",
            image_width=w,
            image_height=h,
            ui_tree=ui_tree,
            ocr_text=ocr_text,
            timestamp_ms=int(time.time() * 1000),
        )
        self._prev_observation = observation
        return observation

    def diff(self, current: Observation) -> DiffResult:
        """Compare current observation against the previous one."""
        result = DiffResult(changed=False)

        if self._prev_observation is None:
            self._prev_observation = current
            return result

        prev = self._prev_observation

        # Image diff: downscaled grayscale mean absolute difference
        img_changed, regions = self._image_diff(prev, current)
        if img_changed:
            result.changed = True
            result.changed_regions.extend(regions)

        # UI tree diff
        ui_added, ui_removed = self._ui_diff(prev.ui_tree, current.ui_tree)
        if ui_added or ui_removed:
            result.changed = True
            result.ui_added.extend(ui_added)
            result.ui_removed.extend(ui_removed)

        # OCR text diff
        if prev.ocr_text != current.ocr_text:
            result.changed = True
            result.ocr_changed = True

        self._prev_observation = current
        return result

    def _image_diff(
        self, prev: Observation, current: Observation
    ) -> tuple[bool, list[tuple[int, int, int, int]]]:
        """Downscaled grayscale mean absolute difference between two frames."""
        if not prev.image_b64 or not current.image_b64:
            return False, []

        try:
            arr_prev = self.screen.decode(prev.image_b64)
            arr_curr = self.screen.decode(current.image_b64)
        except Exception:  # noqa: BLE001
            return False, []

        small_prev = Image.fromarray(arr_prev).convert("L").resize((64, 64))
        small_curr = Image.fromarray(arr_curr).convert("L").resize((64, 64))
        a = np.array(small_prev, dtype=np.int16)
        b = np.array(small_curr, dtype=np.int16)
        mad = float(np.mean(np.abs(a - b)))

        if mad < 5.0:
            return False, []

        h, w = arr_curr.shape[:2]
        return True, [(0, 0, w, h)]

    def _ui_diff(
        self, prev_tree: list[UIElement], curr_tree: list[UIElement]
    ) -> tuple[list[UIElement], list[UIElement]]:
        """Flatten trees and compare by (role, name, x, y) signature."""

        def flatten(tree: list[UIElement]) -> list[UIElement]:
            out: list[UIElement] = []
            stack = list(tree)
            while stack:
                el = stack.pop()
                out.append(el)
                stack.extend(el.children)
            return out

        prev_flat = flatten(prev_tree)
        curr_flat = flatten(curr_tree)

        prev_sigs = {(e.role, e.name, e.x, e.y) for e in prev_flat}
        curr_sigs = {(e.role, e.name, e.x, e.y) for e in curr_flat}

        added = [e for e in curr_flat if (e.role, e.name, e.x, e.y) not in prev_sigs]
        removed = [e for e in prev_flat if (e.role, e.name, e.x, e.y) not in curr_sigs]

        return added, removed
