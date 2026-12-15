"""Automated keyframe event & effect planner combining acoustic RMS spikes and semantic cues."""

from __future__ import annotations

import subprocess
from typing import Any, Dict, List, Optional

import numpy as np

_HORROR_KEYWORDS = {
    "scary", "horror", "ghost", "creepy", "dark", "shadow", "blood", "scream",
    "monster", "haunted", "behind", "dead", "kill", "nightmare", "terrifying",
    "wtf", "run", "hide", "whisper", "demon", "die", "afraid", "fear",
}
_HYPE_KEYWORDS = {
    "insane", "crazy", "win", "clutch", "boom", "let's", "lets", "go", "god",
    "unreal", "massive", "viral", "record", "million", "won", "fire",
    "legend", "epic", "hype", "bro", "omg", "no way", "sick", "brooo",
}
_REVEAL_KEYWORDS = {
    "look", "watch", "secret", "actually", "truth", "fact", "percent", "million",
    "billion", "number", "hidden", "zoom", "notice", "check", "proof", "reason", "wait",
}

EVENT_PRESETS: Dict[str, Dict[str, Any]] = {
    "horror": {
        "vfx": [
            {"type": "zoom_in", "from_scale": 1.0, "to_scale": 1.30},
            {"type": "vignette", "strength": 0.75},
            {"type": "red_horror_vignette"},
            {"type": "horror_grade"},
            {"type": "dutch_tilt"},
            {"type": "camera_shake", "amplitude_px": 11.0},
        ],
        "sfx": [
            {"sfx_id": "riser_tension", "offset_sec": 0.0, "gain_db": -6.5},
            {"sfx_id": "horror_sting", "offset_sec": 0.8, "gain_db": -3.5},
        ],
    },
    "hype": {
        "vfx": [
            {"type": "crash_zoom"},
            {"type": "white_flash"},
            {"type": "speedlines"},
            {"type": "hype_glow"},
            {"type": "shockwave_ripple"},
            {"type": "camera_shake", "amplitude_px": 13.0},
        ],
        "sfx": [
            {"sfx_id": "whoosh_fast", "offset_sec": 0.0, "gain_db": -5.0},
            {"sfx_id": "impact_boom", "offset_sec": 0.2, "gain_db": -3.5},
        ],
    },
    "reveal": {
        "vfx": [
            {"type": "magnifying", "zoom": 1.8},
            {"type": "face_spotlight"},
            {"type": "radial_blur"},
        ],
        "sfx": [
            {"sfx_id": "pop_reveal", "offset_sec": 0.0, "gain_db": -4.5},
        ],
    },
    "glitch": {
        "vfx": [
            {"type": "rgb_glitch", "shift_px": 14},
            {"type": "vhs_retro"},
            {"type": "camera_shake", "amplitude_px": 9.0},
        ],
        "sfx": [
            {"sfx_id": "glitch_zap", "offset_sec": 0.0, "gain_db": -4.5},
        ],
    },
}


def _detect_acoustic_spikes(video_path: Optional[str], t_start: float, duration: float) -> List[Dict[str, Any]]:
    """Extract 16kHz mono PCM via ffmpeg and locate sharp RMS loudness spikes / silence-to-loud jumps."""
    if not video_path or duration < 2.0:
        return []
    try:
        cmd = [
            "ffmpeg", "-y",
            "-ss", str(max(0.0, t_start)),
            "-t", str(duration),
            "-i", str(video_path),
            "-vn", "-ac", "1", "-ar", "16000",
            "-f", "s16le", "-",
        ]
        proc = subprocess.run(cmd, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, timeout=15)
        if proc.returncode != 0 or not proc.stdout:
            return []
        pcm = np.frombuffer(proc.stdout, dtype=np.int16).astype(np.float32) / 32768.0
        win = 1600  # 100ms windows
        n_wins = len(pcm) // win
        if n_wins < 10:
            return []
        rms = np.sqrt(np.mean(pcm[: n_wins * win].reshape(n_wins, win) ** 2, axis=1) + 1e-9)
        med = float(np.median(rms))
        std = float(np.std(rms))
        thresh = med + max(0.03, 1.45 * std)

        peaks: List[Dict[str, Any]] = []
        for i in range(5, n_wins - 5):
            if rms[i] >= thresh and rms[i] >= rms[i - 1] and rms[i] >= rms[i + 1]:
                pre_avg = float(np.mean(rms[max(0, i - 6) : i]))
                jump_ratio = float(rms[i]) / max(1e-4, pre_avg)
                t_rel = i * 0.1
                if t_rel < 1.0 or t_rel > duration - 1.0:
                    continue
                mood = "horror" if jump_ratio >= 3.2 else "hype"
                peaks.append({
                    "t_rel": round(t_rel, 2),
                    "mood": mood,
                    "score": float(rms[i]) * (1.5 if jump_ratio >= 3.2 else 1.0),
                    "trigger_word": f"audio_spike({jump_ratio:.1f}x)",
                })
        peaks.sort(key=lambda p: p["score"], reverse=True)
        return peaks
    except Exception:
        return []


def _filter_vfx_list(vfx_list: List[Dict[str, Any]], enabled_vfx: Optional[List[str]]) -> List[Dict[str, Any]]:
    if not enabled_vfx:
        return [dict(v) for v in vfx_list]
    allowed = set(enabled_vfx)
    filtered = [dict(v) for v in vfx_list if v.get("type") in allowed]
    if filtered:
        return filtered
    return [{"type": eid} for eid in enabled_vfx[:3]]


def plan_clip_effects(
    t_start: float,
    duration: float,
    transcript_words: Optional[List[Dict[str, Any]]] = None,
    effects_config: Optional[Dict[str, Any]] = None,
    video_path: Optional[str] = None,
) -> List[Dict[str, Any]]:
    """
    Generate a timestamped EffectTimeline (relative to clip start 0..duration)
    combining manual custom-clipper keyframes, acoustic RMS spikes, and transcript cues.
    """
    cfg = effects_config or {}
    manual_list = cfg.get("manual_effects") or []
    if not cfg.get("auto_effects_enabled", True) and not manual_list:
        return []

    target_scope = cfg.get("target_scope", "both")
    mood_profile = cfg.get("mood_profile", "auto")
    intensity = float(cfg.get("intensity", 0.85))
    sfx_enabled = bool(cfg.get("sfx_enabled", True))
    enabled_vfx = cfg.get("enabled_vfx") or None
    max_events = max(1, min(8, int(cfg.get("max_events", 4))))
    min_gap_sec = max(2.5, duration / (max_events + 1.5))

    events: List[Dict[str, Any]] = []

    # 1. Explicit manual keyframe events from Custom Clipper / Studio
    for idx, m in enumerate(manual_list):
        m_start = max(0.0, min(duration - 0.3, float(m.get("start_sec", 0.0))))
        m_end = max(m_start + 0.4, min(duration, float(m.get("end_sec", m_start + 1.8))))
        ev_type = m.get("event_type", "hype")
        preset = EVENT_PRESETS.get(ev_type, EVENT_PRESETS["hype"])
        vfx = m.get("vfx")
        if not vfx and m.get("effect_id"):
            vfx = [{"type": str(m["effect_id"])}]
        if not vfx:
            vfx = _filter_vfx_list(preset["vfx"], enabled_vfx)

        sfx = m.get("sfx")
        if sfx is None and sfx_enabled:
            if m.get("sfx_id"):
                sfx = [{"sfx_id": str(m["sfx_id"]), "offset_sec": 0.0, "gain_db": -4.5}]
            else:
                sfx = list(preset["sfx"])
        elif not sfx_enabled:
            sfx = []

        events.append({
            "id": m.get("id") or f"manual_{idx + 1}",
            "start_sec": round(m_start, 2),
            "end_sec": round(m_end, 2),
            "event_type": ev_type,
            "target": m.get("target", target_scope),
            "intensity": float(m.get("intensity", intensity)),
            "vfx": vfx,
            "sfx": sfx or [],
        })

    if not cfg.get("auto_effects_enabled", True):
        events.sort(key=lambda e: e["start_sec"])
        return events

    # 2. Acoustic RMS spikes (exact reaction / scream / impact timing)
    candidates: List[Dict[str, Any]] = _detect_acoustic_spikes(video_path, t_start, duration)

    # 3. Transcript semantic cues
    t_end = t_start + duration
    for w in transcript_words or []:
        ws = float(w.get("start", 0.0))
        if ws < t_start + 1.0 or ws > t_end - 1.0:
            continue
        token = str(w.get("word", "")).strip(".,!?\"'").lower()
        if not token:
            continue

        detected_mood: Optional[str] = None
        if token in _HORROR_KEYWORDS:
            detected_mood = "horror"
        elif token in _HYPE_KEYWORDS:
            detected_mood = "hype"
        elif token in _REVEAL_KEYWORDS:
            detected_mood = "reveal"

        if detected_mood:
            candidates.append({
                "t_rel": round(ws - t_start, 2),
                "mood": detected_mood,
                "score": 0.65,
                "trigger_word": token,
            })

    # 4. Pacing fallback if no audio/text spikes were found
    if not candidates and duration >= 6.0:
        fallback_mood = mood_profile if mood_profile != "auto" else "hype"
        step = duration / (min(3, max_events) + 1)
        for i in range(1, min(3, max_events) + 1):
            candidates.append({
                "t_rel": round(i * step, 2),
                "mood": fallback_mood if i % 2 == 1 else ("reveal" if fallback_mood == "hype" else fallback_mood),
                "score": 0.3,
                "trigger_word": "pacing_peak",
            })

    # Sort by score descending, then space out by min_gap_sec
    candidates.sort(key=lambda c: float(c.get("score", 0.0)), reverse=True)
    chosen: List[Dict[str, Any]] = []
    for cand in candidates:
        if len(events) + len(chosen) >= max_events:
            break
        t_rel = float(cand["t_rel"])
        if any(abs(t_rel - c["t_rel"]) < min_gap_sec for c in chosen):
            continue
        if any((ev["start_sec"] - 0.8) <= t_rel <= (ev["end_sec"] + 0.8) for ev in events):
            continue
        chosen.append(cand)

    for cand in chosen:
        mood = cand["mood"] if mood_profile == "auto" else mood_profile
        preset = EVENT_PRESETS.get(mood, EVENT_PRESETS["hype"])
        ev_dur = 2.0 if mood == "horror" else 1.5
        ev_start = max(0.0, float(cand["t_rel"]) - 0.2)
        ev_end = min(duration, ev_start + ev_dur)
        events.append({
            "id": f"auto_{len(events) + 1}",
            "start_sec": round(ev_start, 2),
            "end_sec": round(ev_end, 2),
            "event_type": mood,
            "trigger_word": cand.get("trigger_word", ""),
            "target": target_scope,
            "intensity": intensity,
            "vfx": _filter_vfx_list(preset["vfx"], enabled_vfx),
            "sfx": list(preset["sfx"]) if sfx_enabled else [],
        })

    events.sort(key=lambda e: e["start_sec"])
    return events
