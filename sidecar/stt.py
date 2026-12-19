"""Local Speech-to-Text using faster-whisper / Whisper.cpp.

Transcribes microphone audio to text using a local model. No cloud STT is
used. Falls back gracefully when the model or audio hardware is unavailable.
"""

from __future__ import annotations

import io
import logging

logger = logging.getLogger(__name__)


class STT:
    """Local speech-to-text via faster-whisper.

    load_model() loads a Whisper model from a local path or Hugging Face hub.
    transcribe_bytes() takes raw WAV/PCM audio bytes and returns text.
    """

    def __init__(self, model_name: str = "base", device: str = "cpu") -> None:
        self.model_name = model_name
        self.device = device
        self._model = None
        self._available = self._check_availability()

    def _check_availability(self) -> bool:
        try:
            import faster_whisper  # noqa: F401
            return True
        except ImportError:
            logger.warning("faster-whisper not installed; STT unavailable")
            return False

    def is_available(self) -> bool:
        return self._available and self._model is not None

    def load_model(self) -> bool:
        """Load the Whisper model. Returns True on success."""
        if not self._available:
            logger.error("faster-whisper not available; cannot load model")
            return False
        try:
            from faster_whisper import WhisperModel

            self._model = WhisperModel(self.model_name, device=self.device)
            logger.info("Loaded Whisper model %s on %s", self.model_name, self.device)
            return True
        except Exception as exc:  # noqa: BLE001
            logger.error("Failed to load Whisper model: %s", exc)
            self._model = None
            return False

    def transcribe_bytes(self, audio_bytes: bytes) -> str:
        """Transcribe raw audio bytes (WAV/PCM). Returns text or empty string."""
        if self._model is None:
            logger.warning("STT model not loaded; returning empty transcript")
            return ""
        try:
            import numpy as np

            # Decode WAV bytes to float32 mono array at 16kHz
            import wave

            buf = io.BytesIO(audio_bytes)
            with wave.open(buf, "rb") as wf:
                n_channels = wf.getnchannels()
                sample_width = wf.getsampwidth()
                framerate = wf.getframerate()
                n_frames = wf.getnframes()
                raw = wf.readframes(n_frames)

            if sample_width == 2:
                audio = np.frombuffer(raw, dtype=np.int16).astype(np.float32) / 32768.0
            elif sample_width == 4:
                audio = np.frombuffer(raw, dtype=np.int32).astype(np.float32) / 2147483648.0
            else:
                audio = np.frombuffer(raw, dtype=np.uint8).astype(np.float32) / 255.0

            if n_channels > 1:
                audio = audio.reshape(-1, n_channels).mean(axis=1)

            segments, _ = self._model.transcribe(audio, language=None)
            text = " ".join(seg.text for seg in segments).strip()
            return text
        except Exception as exc:  # noqa: BLE001
            logger.error("STT transcription failed: %s", exc)
            return ""

    def transcribe_file(self, path: str) -> str:
        """Transcribe an audio file. Returns text or empty string."""
        try:
            with open(path, "rb") as f:
                return self.transcribe_bytes(f.read())
        except Exception as exc:  # noqa: BLE001
            logger.error("Failed to read audio file %s: %s", path, exc)
            return ""
