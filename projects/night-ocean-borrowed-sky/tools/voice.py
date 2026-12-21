#!/usr/bin/env python3
"""Voice + word timing for "The Night the Ocean Borrowed the Sky".

- Voice: Kokoro-82M (kokoro-onnx) from the local faceless-shorts environment.
- Word timing: faster-whisper small.en (local).

Reads film.json, schedules every dialogue line inside its shot, writes
out/voice/lines/<id>.wav and out/voice/timing.json (line starts relative to
the shot, word times relative to the line).  No network access is needed.
"""
import hashlib
import json
import re
import subprocess
import sys
from difflib import SequenceMatcher
from pathlib import Path

import numpy as np
from scipy.io import wavfile
from scipy.signal import resample_poly

HOME = Path.home() / ".faceless-shorts"
KDIR = HOME / "kokoro"
PROJECT = Path(__file__).resolve().parents[1]
OUT = PROJECT / "out" / "voice"
CACHE = OUT / "cache"
LINES = OUT / "lines"
SR = 24000


def norm(w: str) -> str:
    return re.sub(r"[^a-z0-9']", "", w.lower())


def trim(x: np.ndarray, thr: float = 0.006) -> np.ndarray:
    peak = float(np.abs(x).max()) if len(x) else 0.0
    if peak <= 0:
        return x
    idx = np.where(np.abs(x) > peak * thr)[0]
    if not len(idx):
        return x
    a = max(0, int(idx[0] - 0.012 * SR))
    b = min(len(x), int(idx[-1] + 0.04 * SR))
    return x[a:b]


class Voices:
    def __init__(self):
        from kokoro_onnx import Kokoro

        self.k = Kokoro(str(KDIR / "kokoro-v1.0.onnx"), str(KDIR / "voices-v1.0.bin"))

    def say(self, text: str, voice: str, speed: float) -> np.ndarray:
        lang = "en-gb" if voice.startswith("b") else "en-us"
        samples, sr = self.k.create(text, voice=voice, speed=float(speed), lang=lang)
        x = np.asarray(samples, dtype=np.float64)
        if sr != SR:
            x = resample_poly(x, SR, sr)
        return trim(x)


class Whisper:
    def __init__(self):
        from faster_whisper import WhisperModel

        self.model = WhisperModel("small.en", device="cpu", compute_type="int8")

    def words(self, samples: np.ndarray) -> list[dict]:
        pcm = resample_poly(samples.astype(np.float32), 16000, SR).astype(np.float32)
        segs, _ = self.model.transcribe(pcm, word_timestamps=True, vad_filter=False, language="en")
        heard = []
        for s in segs:
            for w in s.words or []:
                tok = norm(w.word)
                if tok:
                    heard.append({"w": tok, "s": float(w.start) + 0.03, "e": float(w.end)})
        return heard


def align_words(text: str, heard: list[dict], duration: float) -> tuple[list[dict], str]:
    """Align script words to Whisper word times.  Unmatched words are spread."""
    script = [w for w in text.split() if norm(w)]
    if not script:
        return [], "empty"
    script_norm = [norm(w) for w in script]
    heard_norm = [h["w"] for h in heard]
    anchors: dict[int, tuple[float, float]] = {}
    if heard_norm:
        sm = SequenceMatcher(None, script_norm, heard_norm, autojunk=False)
        for tag, i1, i2, j1, j2 in sm.get_opcodes():
            if tag == "equal":
                for k in range(i2 - i1):
                    b = min(j2 - 1, j1 + k)
                    anchors[i1 + k] = (heard[b]["s"], heard[b]["e"])
            elif tag == "replace":
                # same-size replacement: keep timing when counts match
                if (i2 - i1) == (j2 - j1):
                    for k in range(i2 - i1):
                        anchors[i1 + k] = (heard[j1 + k]["s"], heard[j1 + k]["e"])
    if len(anchors) == 0:
        return _proportional(script, duration), "fallback"

    # Interpolate unmatched runs between anchors; anchor known word times.
    times: list[tuple[float, float]] = [(0.0, 0.0)] * len(script)
    for idx, (s, e) in anchors.items():
        times[idx] = (max(0.0, min(duration, s)), max(0.0, min(duration, e)))
    i = 0
    while i < len(script):
        if i in anchors:
            i += 1
            continue
        j = i
        while j < len(script) and j not in anchors:
            j += 1
        prev_end = times[i - 1][1] if i > 0 else 0.0
        next_start = times[j][0] if j < len(script) else duration
        span = max(0.05, next_start - prev_end)
        weights = [max(1.0, len(script_norm[k]) + 1.5) for k in range(i, j)]
        total = sum(weights) or 1.0
        cur = prev_end
        for k in range(i, j):
            d = span * weights[k - i] / total
            gap = min(0.03, d * 0.12)
            times[k] = (cur + gap, cur + d - gap * 0.5)
            cur += d
        i = j
    # Sanity: enforce non-decreasing
    last = 0.0
    for k in range(len(times)):
        s, e = times[k]
        s = max(s, last)
        e = max(e, s + 0.04)
        if e > duration:
            e = duration
        times[k] = (s, e)
        last = e
    return [
        {"w": script[k], "s": round(times[k][0], 3), "e": round(times[k][1], 3)}
        for k in range(len(script))
    ], "whisper"


def _proportional(script: list[str], duration: float) -> list[dict]:
    weights = [max(1.0, len(norm(w)) + 1.5) for w in script]
    total = sum(weights) or 1.0
    cur = 0.0
    out = []
    for w, wt in zip(script, weights):
        d = duration * wt / total
        out.append({"w": w, "s": round(cur, 3), "e": round(min(duration, cur + d * 0.94), 3)})
        cur += d
    return out


def main() -> None:
    film = json.loads((PROJECT / "film.json").read_text())
    voices_cfg = film["voices"]
    OUT.mkdir(parents=True, exist_ok=True)
    CACHE.mkdir(parents=True, exist_ok=True)
    LINES.mkdir(parents=True, exist_ok=True)

    shots = [sh for sc in film["scenes"] for sh in sc["shots"]]
    # Collect dialogue entries per shot.
    per_shot = []
    for sc in film["scenes"]:
        for sh in sc["shots"]:
            if sh.get("dialogue"):
                per_shot.append((sc, sh))

    v = Voices()
    w = Whisper()
    cache_index_path = CACHE / "index.json"
    cache_index: dict[str, dict] = json.loads(cache_index_path.read_text()) if cache_index_path.exists() else {}

    def render_line(item: dict, speed: float) -> tuple[np.ndarray, list[dict], str]:
        who = item["who"]
        text = item["text"]
        cfg = voices_cfg[who]
        key = hashlib.sha1(f"{cfg['voice']}|{speed:.3f}|{text}".encode()).hexdigest()[:16]
        wav_path = CACHE / f"{key}.wav"
        words_path = CACHE / f"{key}.words.json"
        if key in cache_index and wav_path.exists() and words_path.exists():
            sr, pcm = wavfile.read(wav_path)
            samples = pcm.astype(np.float64) / 32767.0
            words = json.loads(words_path.read_text())
            return samples, words["words"], words["source"]
        samples = v.say(text, cfg["voice"], speed)
        duration = len(samples) / SR
        heard = w.words(samples)
        words, source = align_words(text, heard, duration)
        wavfile.write(wav_path, SR, (np.clip(samples, -1, 1) * 32767).astype(np.int16))
        words_path.write_text(json.dumps({"words": words, "source": source, "heard": heard}, indent=1))
        cache_index[key] = {"text": text, "who": who, "speed": speed, "source": source}
        cache_index_path.write_text(json.dumps(cache_index, indent=1))
        return samples, words, source

    timing = {"engine": {"voice": "kokoro-82m (kokoro-onnx)", "alignment": "faster-whisper small.en"}, "lines": {}, "shots": {}}
    problems = []

    for sc, sh in per_shot:
        items = sh["dialogue"]
        shot_dur = float(sh["duration"])
        max_end = shot_dur - 0.45
        gap = 0.24
        speeds = [float(voices_cfg[it["who"]]["speed"]) for it in items]
        rendered = None
        schedule = None
        for attempt in range(5):
            rendered = [render_line(it, speeds[i]) for i, it in enumerate(items)]
            cursor = 0.0
            schedule = []
            for i, it in enumerate(items):
                dur = len(rendered[i][0]) / SR
                at = max(float(it.get("at", 0.6)), cursor)
                if i > 0:
                    at = max(at, schedule[-1]["end"] + gap)
                schedule.append({"start": at, "end": at + dur, "dur": dur})
                cursor = at + dur
            last_end = schedule[-1]["end"]
            if last_end <= max_end or attempt == 4:
                break
            # Scale speeds to fit available time, keep order.
            avail = max(0.5, max_end - schedule[0]["start"])
            used = last_end - schedule[0]["start"]
            factor = (used / avail) * 1.04 * float(1.04 ** attempt)
            speeds = [min(1.7, s * factor) for s in speeds]
        if schedule[-1]["end"] > max_end:
            problems.append(f"{sh['id']}: dialogue ends at {schedule[-1]['end']:.2f}s > {max_end:.2f}s (speed capped)")
        for i, it in enumerate(items):
            samples, words, source = rendered[i]
            dur = len(samples) / SR
            wav = LINES / f"{it['id']}.wav"
            wavfile.write(wav, SR, (np.clip(samples, -1, 1) * 32767).astype(np.int16))
            rec = {
                "id": it["id"], "shot": sh["id"], "who": it["who"], "text": it["text"],
                "emotion": it.get("emotion", "neutral"),
                "voiceOver": bool(it.get("voiceOver", False)),
                "file": f"out/voice/lines/{it['id']}.wav",
                "speed": round(speeds[i], 3),
                "start": round(schedule[i]["start"], 3),
                "end": round(schedule[i]["start"] + dur, 3),
                "duration": round(dur, 3),
                "words": words, "alignSource": source,
            }
            timing["lines"][it["id"]] = rec
            print(f"  {sh['id']} {it['id']} {it['who']:5s} {rec['start']:5.2f}-{rec['end']:5.2f}s x{rec['speed']:.2f} [{source}] {it['text'][:52]}")
        timing["shots"][sh["id"]] = {"duration": shot_dur, "dialogueEnd": round(schedule[-1]["end"], 3)}
    timing["problems"] = problems
    (OUT / "timing.json").write_text(json.dumps(timing, indent=1))
    print(f"timing: {len(timing['lines'])} lines, {len(problems)} problems")
    for p in problems:
        print("  WARN", p)


if __name__ == "__main__":
    main()
