"""Unit tests for screen diff detection in vision pipeline."""

import numpy as np
import pytest

from sidecar.vision import Observation, UIElement, VisionPipeline


def _make_observation(image_b64: str, ocr_text: str = "") -> Observation:
    return Observation(
        image_b64=image_b64,
        image_width=100,
        image_height=100,
        ui_tree=[],
        ocr_text=ocr_text,
        timestamp_ms=0,
    )


def _make_image_b64(arr: np.ndarray) -> str:
    import base64
    import io
    from PIL import Image

    img = Image.fromarray(arr)
    buf = io.BytesIO()
    img.save(buf, format="PNG")
    return base64.b64encode(buf.getvalue()).decode("ascii")


def test_diff_no_change_returns_false():
    """Two identical frames should report no change."""
    pipeline = VisionPipeline()
    arr = np.full((100, 100, 3), 128, dtype=np.uint8)
    b64 = _make_image_b64(arr)
    obs1 = pipeline.observe(image_b64=b64)
    obs2 = _make_observation(b64, obs1.ocr_text)

    result = pipeline.diff(obs2)

    assert result.changed is False
    assert result.ocr_changed is False


def test_diff_different_image_returns_true():
    """Two clearly different frames should report change."""
    pipeline = VisionPipeline()
    arr1 = np.full((100, 100, 3), 0, dtype=np.uint8)
    arr2 = np.full((100, 100, 3), 255, dtype=np.uint8)
    b64_1 = _make_image_b64(arr1)
    b64_2 = _make_image_b64(arr2)

    pipeline.observe(image_b64=b64_1)
    prev_ocr = pipeline._prev_observation.ocr_text
    result = pipeline.diff(_make_observation(b64_2, prev_ocr))

    assert result.changed is True


def test_diff_ocr_change_detected():
    """OCR text change should be detected even if image is similar."""
    pipeline = VisionPipeline()
    arr = np.full((100, 100, 3), 128, dtype=np.uint8)
    b64 = _make_image_b64(arr)
    obs1 = pipeline.observe(image_b64=b64)
    other_text = "world" if obs1.ocr_text != "world" else "hello"
    obs2 = _make_observation(b64, other_text)

    result = pipeline.diff(obs2)

    assert result.changed is True
    assert result.ocr_changed is True


def test_ui_diff_detects_added_element():
    """A new UI element should be detected as added."""
    pipeline = VisionPipeline()
    arr = np.full((100, 100, 3), 128, dtype=np.uint8)
    b64 = _make_image_b64(arr)
    obs1 = pipeline.observe(image_b64=b64)

    elem = UIElement(
        role="button",
        name="OK",
        description=None,
        x=10,
        y=10,
        width=50,
        height=20,
        visible=True,
        enabled=True,
        focused=False,
    )
    obs2 = _make_observation(b64, obs1.ocr_text)
    obs2.ui_tree = [elem]

    result = pipeline.diff(obs2)

    assert result.changed is True
    assert len(result.ui_added) == 1
    assert result.ui_added[0].name == "OK"
