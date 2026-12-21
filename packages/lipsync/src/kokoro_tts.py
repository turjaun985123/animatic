#!/usr/bin/env python3
"""Animatic Kokoro bridge: text file -> WAV via a local kokoro-onnx install.

Invoked by packages/lipsync/src/kokoro.ts through LocalCommandTTSAdapter:
    <venv-python> kokoro_tts.py --in text.txt --out speech.wav \
        --voice af_heart --lang en-us --speed 1.0

Model/voices default to the user's local install
(~/.faceless-shorts/kokoro/kokoro-v1.0.onnx + voices-v1.0.bin) and can be
overridden with ANIMATIC_KOKORO_MODEL / ANIMATIC_KOKORO_VOICES.
Output is 24 kHz PCM16 WAV, silence-trimmed. Prints one JSON line on success;
exits nonzero with a stderr message on failure. No network access is needed.
"""
import argparse
import json
import os
import sys
import wave
from pathlib import Path

import numpy as np

SR = 24000
HOME = Path.home()
DEFAULT_MODEL = HOME / ".faceless-shorts" / "kokoro" / "kokoro-v1.0.onnx"
DEFAULT_VOICES = HOME / ".faceless-shorts" / "kokoro" / "voices-v1.0.bin"


def fail(message: str) -> "SystemExit":
    print(f"kokoro_tts: {message}", file=sys.stderr)
    return SystemExit(2)


def trim(x: np.ndarray, thr: float = 0.006) -> np.ndarray:
    if len(x) == 0:
        return x
    peak = float(np.abs(x).max())
    if peak <= 0:
        return x
    idx = np.where(np.abs(x) > peak * thr)[0]
    if not len(idx):
        return x
    a = max(0, int(idx[0] - 0.012 * SR))
    b = min(len(x), int(idx[-1] + 0.04 * SR))
    return x[a:b]


def resample_to_24k(x: np.ndarray, sr: int) -> np.ndarray:
    if sr == SR:
        return x
    n_in = len(x)
    n_out = max(1, int(round(n_in * SR / sr)))
    xp = np.linspace(0, n_in - 1, n_out)
    return np.interp(xp, np.arange(n_in), x).astype(np.float32)


def main() -> int:
    ap = argparse.ArgumentParser(description="Kokoro TTS bridge (text -> wav)")
    ap.add_argument("--in", dest="infile", required=True)
    ap.add_argument("--out", required=True)
    ap.add_argument("--voice", default="af_heart")
    ap.add_argument("--lang", default="en-us")
    ap.add_argument("--speed", type=float, default=1.0)
    ap.add_argument("--model", default=os.environ.get("ANIMATIC_KOKORO_MODEL", str(DEFAULT_MODEL)))
    ap.add_argument("--voices", default=os.environ.get("ANIMATIC_KOKORO_VOICES", str(DEFAULT_VOICES)))
    args = ap.parse_args()

    text = Path(args.infile).read_text(encoding="utf-8").strip()
    if not text:
        raise fail("empty input text")
    if not Path(args.model).exists():
        raise fail(f"model not found at {args.model} (set ANIMATIC_KOKORO_MODEL or install kokoro-onnx)")
    if not Path(args.voices).exists():
        raise fail(f"voices file not found at {args.voices} (set ANIMATIC_KOKORO_VOICES)")

    try:
        from kokoro_onnx import Kokoro
    except ImportError as e:
        raise fail(f"kokoro_onnx is not installed in this python ({sys.executable}): {e}; "
                   "install with `pip install kokoro-onnx` in the venv pointed to by ANIMATIC_KOKORO_PYTHON")

    kokoro = Kokoro(args.model, args.voices)
    try:
        available = kokoro.get_voices()
    except Exception:
        available = []
    if available and args.voice not in available:
        raise fail(f"unknown voice '{args.voice}'; available: {', '.join(available)}")

    samples, sr = kokoro.create(text, voice=args.voice, speed=float(args.speed), lang=args.lang)
    x = resample_to_24k(np.asarray(samples, dtype=np.float32), int(sr))
    x = trim(x)
    if len(x) == 0:
        raise fail("kokoro produced no audio")

    pcm = np.clip(x, -1.0, 1.0)
    pcm16 = (pcm * 32767.0).astype("<i2")
    with wave.open(args.out, "wb") as wf:
        wf.setnchannels(1)
        wf.setsampwidth(2)
        wf.setframerate(SR)
        wf.writeframes(pcm16.tobytes())

    print(json.dumps({
        "ok": True,
        "out": args.out,
        "duration": len(x) / SR,
        "sr": SR,
        "voice": args.voice,
        "lang": args.lang,
    }))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
