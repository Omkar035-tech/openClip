"""Procedural CC0 SFX generator and library index for openClip."""

from __future__ import annotations

import json
import wave
from pathlib import Path
from typing import Any, Dict, List, Optional

import numpy as np

SAMPLE_RATE = 48000

SFX_CATALOG: List[Dict[str, Any]] = [
    {
        "id": "whoosh_fast",
        "title": "Fast Whoosh",
        "category": "transition",
        "moods": ["hype", "transition", "reveal"],
        "duration": 0.65,
        "description": "Aerodynamic bandpass sweep for zooms and quick cuts.",
    },
    {
        "id": "impact_boom",
        "title": "Hype Bass Drop",
        "category": "impact",
        "moods": ["hype", "climax"],
        "duration": 1.1,
        "description": "Sub-bass pitch drop with sharp transient punch.",
    },
    {
        "id": "riser_tension",
        "title": "Suspense Riser",
        "category": "riser",
        "moods": ["horror", "suspense", "hype"],
        "duration": 1.6,
        "description": "Exponential pitch swell and gated noise build-up.",
    },
    {
        "id": "horror_sting",
        "title": "Horror Sting",
        "category": "horror",
        "moods": ["horror", "scare"],
        "duration": 0.85,
        "description": "Dissonant metallic cluster with sub-thud for jump scares.",
    },
    {
        "id": "glitch_zap",
        "title": "Digital Glitch Zap",
        "category": "glitch",
        "moods": ["horror", "glitch", "hype"],
        "duration": 0.45,
        "description": "Bit-crushed static burst and frequency-modulated zap.",
    },
    {
        "id": "pop_reveal",
        "title": "Magnify Pop",
        "category": "ui_pop",
        "moods": ["reveal", "detail"],
        "duration": 0.30,
        "description": "Crisp resonant pop for magnifying lens and detail callouts.",
    },
    {
        "id": "heartbeat_pulse",
        "title": "Heartbeat Pulse",
        "category": "horror",
        "moods": ["horror", "suspense"],
        "duration": 1.2,
        "description": "Low-end double-thump pulse for tense moments.",
    },
]


def _normalize(audio: np.ndarray, peak_target: float = 0.92) -> np.ndarray:
    peak = float(np.max(np.abs(audio))) if audio.size else 0.0
    if peak > 1e-8:
        return (audio / peak) * peak_target
    return audio


def _moving_avg(x: np.ndarray, win: int) -> np.ndarray:
    if win <= 1:
        return x
    kernel = np.ones(win, dtype=np.float64) / float(win)
    return np.convolve(x, kernel, mode="same")


def _synth_whoosh(duration: float = 0.65) -> np.ndarray:
    n = int(SAMPLE_RATE * duration)
    t = np.linspace(0.0, duration, n, endpoint=False)
    rng = np.random.default_rng(42)
    noise = rng.uniform(-1.0, 1.0, n)
    # Time-varying smoothing to sweep spectral brightness
    low_passed = _moving_avg(noise, 18)
    mid_passed = _moving_avg(noise, 5) - _moving_avg(noise, 24)
    sweep = np.sin(np.pi * (t / duration)) ** 1.6
    out = (low_passed * (1.0 - sweep) * 0.5 + mid_passed * sweep * 1.4) * sweep
    return _normalize(out)


def _synth_impact_boom(duration: float = 1.1) -> np.ndarray:
    n = int(SAMPLE_RATE * duration)
    t = np.linspace(0.0, duration, n, endpoint=False)
    freqs = 34.0 + 135.0 * np.exp(-t * 6.5)
    phase = 2.0 * np.pi * np.cumsum(freqs) / SAMPLE_RATE
    sub = np.sin(phase) + 0.35 * np.tanh(2.0 * np.sin(phase * 0.5))
    rng = np.random.default_rng(7)
    transient_n = int(SAMPLE_RATE * 0.045)
    transient = rng.uniform(-1.0, 1.0, transient_n) * np.linspace(1.0, 0.0, transient_n)
    sub[:transient_n] += transient * 0.75
    env = np.exp(-t * 3.4)
    return _normalize(sub * env)


def _synth_riser(duration: float = 1.6) -> np.ndarray:
    n = int(SAMPLE_RATE * duration)
    t = np.linspace(0.0, duration, n, endpoint=False)
    f0, f1 = 85.0, 2200.0
    freqs = f0 * (f1 / f0) ** (t / duration)
    phase = 2.0 * np.pi * np.cumsum(freqs) / SAMPLE_RATE
    tone = np.sin(phase) + 0.45 * np.sin(phase * 1.007)
    rng = np.random.default_rng(13)
    noise = rng.uniform(-1.0, 1.0, n) - _moving_avg(rng.uniform(-1.0, 1.0, n), 12)
    lfo = 0.5 * (1.0 + np.cos(2.0 * np.pi * (3.0 + 22.0 * (t / duration) ** 2.5) * t))
    env = (t / duration) ** 2.0
    out = (tone * 0.6 + noise * lfo * 0.4) * env
    return _normalize(out)


def _synth_horror_sting(duration: float = 0.85) -> np.ndarray:
    n = int(SAMPLE_RATE * duration)
    t = np.linspace(0.0, duration, n, endpoint=False)
    f_sub = 72.0 * np.exp(-t * 10.0) + 28.0
    thud = np.sin(2.0 * np.pi * np.cumsum(f_sub) / SAMPLE_RATE) * np.exp(-t * 5.0)
    # Dissonant tritone + minor-second partials
    partials = [233.0, 311.0, 466.0, 622.0, 659.0]
    metal = np.zeros(n, dtype=np.float64)
    for p in partials:
        metal += np.sin(2.0 * np.pi * p * t) * np.exp(-t * 4.5)
    rng = np.random.default_rng(99)
    burst = (rng.uniform(-1.0, 1.0, n) - _moving_avg(rng.uniform(-1.0, 1.0, n), 6)) * np.exp(-t * 11.0)
    return _normalize(thud * 0.7 + metal * 0.25 + burst * 0.45)


def _synth_glitch_zap(duration: float = 0.45) -> np.ndarray:
    n = int(SAMPLE_RATE * duration)
    t = np.linspace(0.0, duration, n, endpoint=False)
    rng = np.random.default_rng(21)
    mod = np.sign(np.sin(2.0 * np.pi * 42.0 * t))
    carrier = np.sin(2.0 * np.pi * (480.0 + 320.0 * mod) * t)
    noise = rng.uniform(-1.0, 1.0, n)
    gate = (rng.uniform(0.0, 1.0, n // 300 + 1) > 0.35).repeat(300)[:n]
    env = np.exp(-t * 6.0)
    return _normalize((carrier * 0.55 + noise * 0.45) * gate * env)


def _synth_pop_reveal(duration: float = 0.30) -> np.ndarray:
    n = int(SAMPLE_RATE * duration)
    t = np.linspace(0.0, duration, n, endpoint=False)
    freqs = 380.0 + 520.0 * np.exp(-t * 28.0)
    phase = 2.0 * np.pi * np.cumsum(freqs) / SAMPLE_RATE
    pop = np.sin(phase) * np.exp(-t * 16.0)
    chime = np.sin(2.0 * np.pi * 1320.0 * t) * np.exp(-t * 12.0) * 0.35
    return _normalize(pop + chime)


def _synth_heartbeat(duration: float = 1.2) -> np.ndarray:
    n = int(SAMPLE_RATE * duration)
    t = np.linspace(0.0, duration, n, endpoint=False)
    out = np.zeros(n, dtype=np.float64)
    for beat_t, amp in [(0.05, 1.0), (0.34, 0.72)]:
        dt = np.maximum(0.0, t - beat_t)
        mask = t >= beat_t
        freqs = 38.0 + 48.0 * np.exp(-dt * 18.0)
        phase = 2.0 * np.pi * np.cumsum(freqs) / SAMPLE_RATE
        out += mask * np.sin(phase) * np.exp(-dt * 11.0) * amp
    return _normalize(out)


_SYNTH_MAP = {
    "whoosh_fast": _synth_whoosh,
    "impact_boom": _synth_impact_boom,
    "riser_tension": _synth_riser,
    "horror_sting": _synth_horror_sting,
    "glitch_zap": _synth_glitch_zap,
    "pop_reveal": _synth_pop_reveal,
    "heartbeat_pulse": _synth_heartbeat,
}


def _write_wav(path: Path, samples: np.ndarray) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    pcm = np.clip(samples * 32767.0, -32767.0, 32767.0).astype(np.int16)
    with wave.open(str(path), "wb") as wf:
        wf.setnchannels(1)
        wf.setsampwidth(2)
        wf.setframerate(SAMPLE_RATE)
        wf.writeframes(pcm.tobytes())


def ensure_sfx_library(base_dir: Path) -> Path:
    """Ensure procedural CC0 SFX WAVs and index exist under `music_library/sfx/`."""
    sfx_dir = base_dir / "music_library" / "sfx"
    sfx_dir.mkdir(parents=True, exist_ok=True)

    for item in SFX_CATALOG:
        wav_path = sfx_dir / f"{item['id']}.wav"
        if not wav_path.exists():
            synth_fn = _SYNTH_MAP.get(item["id"])
            if synth_fn:
                _write_wav(wav_path, synth_fn(float(item["duration"])))

    index_path = sfx_dir / "sfx_library.json"
    if not index_path.exists():
        with open(index_path, "w", encoding="utf-8") as f:
            json.dump({"sfx": SFX_CATALOG}, f, indent=2)

    return sfx_dir


def get_sfx_catalog(base_dir: Path) -> List[Dict[str, Any]]:
    """Return all available SFX entries with resolved file paths."""
    sfx_dir = ensure_sfx_library(base_dir)
    result: List[Dict[str, Any]] = []
    for item in SFX_CATALOG:
        entry = dict(item)
        entry["file"] = f"{item['id']}.wav"
        entry["path"] = str(sfx_dir / f"{item['id']}.wav")
        entry["preview_url"] = f"/api/sfx/{item['id']}.wav"
        result.append(entry)
    return result


def resolve_sfx_path(base_dir: Path, sfx_id: str) -> Optional[Path]:
    """Resolve an SFX ID to its WAV path on disk."""
    sfx_dir = ensure_sfx_library(base_dir)
    candidate = sfx_dir / f"{sfx_id}.wav"
    if candidate.exists():
        return candidate
    return None
