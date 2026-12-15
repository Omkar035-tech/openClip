"""Frame-level VFX engine with real YuNet/Haar face detection and 19 viral short-form effects."""

from __future__ import annotations

import math
from typing import Any, Dict, List, Optional, Tuple

import cv2
import numpy as np

from .reframe import FaceTracker

EFFECT_CATALOG: List[Dict[str, Any]] = [
    {"id": "zoom_in", "name": "Dynamic Zoom-In", "category": "camera", "moods": ["hype", "horror"], "description": "Smooth eased punch-in locked onto the detected face."},
    {"id": "crash_zoom", "name": "Crash Snap Zoom", "category": "camera", "moods": ["hype", "comedy"], "description": "Ultra-fast snap zoom with slight overshoot on impact."},
    {"id": "magnifying", "name": "Magnifying Lens", "category": "face", "moods": ["reveal", "comedy"], "description": "Circular 1.8x magnifying glass locked onto the detected face."},
    {"id": "big_face_pop", "name": "Big Face Pop", "category": "face", "moods": ["comedy", "hype"], "description": "Pops and enlarges the detected face region with a clean outline."},
    {"id": "face_spotlight", "name": "Face Spotlight", "category": "face", "moods": ["reveal", "horror"], "description": "Dims surroundings while keeping the detected face illuminated."},
    {"id": "hype_glow", "name": "Hype Aura Glow", "category": "face", "moods": ["hype", "climax"], "description": "Vibrant saturation boost with soft neon bloom."},
    {"id": "speedlines", "name": "Anime Speedlines", "category": "hype", "moods": ["hype", "climax"], "description": "Radial anime action streaks rushing around the frame edges."},
    {"id": "radial_blur", "name": "Radial Zoom Blur", "category": "motion", "moods": ["hype", "reveal"], "description": "Hyperspace-style outward radial blur keeping center sharp."},
    {"id": "shockwave_ripple", "name": "Shockwave Impact", "category": "motion", "moods": ["hype", "scare"], "description": "Expanding shockwave ring paired with micro impact shake."},
    {"id": "camera_shake", "name": "Impact Shake", "category": "motion", "moods": ["hype", "horror"], "description": "High-energy directional camera shake for hits and screams."},
    {"id": "dutch_tilt", "name": "Dutch Angle Tilt", "category": "camera", "moods": ["horror", "hype"], "description": "Dynamic slanted camera tilt for tension or frantic energy."},
    {"id": "vignette", "name": "Horror Vignette", "category": "horror", "moods": ["horror", "suspense"], "description": "Dark radial falloff around frame edges."},
    {"id": "red_horror_vignette", "name": "Crimson Scare Pulse", "category": "horror", "moods": ["horror", "scare"], "description": "Pulsing blood-red edge vignette for danger or jump scares."},
    {"id": "horror_grade", "name": "Cold Horror Grade", "category": "horror", "moods": ["horror", "suspense"], "description": "Desaturated cold teal-dark contrast grade."},
    {"id": "night_vision", "name": "Night Vision Cam", "category": "horror", "moods": ["horror", "scare"], "description": "Eerie green phosphor night-vision tint with film grain."},
    {"id": "vhs_retro", "name": "VHS Retro Tape", "category": "distortion", "moods": ["horror", "retro"], "description": "Analog scanlines, tracking jitter, and RGB bleed."},
    {"id": "rgb_glitch", "name": "RGB Glitch Split", "category": "distortion", "moods": ["horror", "glitch"], "description": "Digital chromatic split with horizontal glitch bands."},
    {"id": "invert_flash", "name": "Negative Impact Flash", "category": "transition", "moods": ["hype", "scare"], "description": "Brief high-contrast inverted flash on peak impact."},
    {"id": "white_flash", "name": "Impact White Flash", "category": "transition", "moods": ["hype", "reveal"], "description": "Crisp decaying white flash on keyframe onset."},
]

_VIGNETTE_CACHE: Dict[Tuple[int, int, float], np.ndarray] = {}
_FACE_TRACKER_CACHE: Dict[Tuple[int, int], FaceTracker] = {}


def detect_face_in_frame(frame_bgr: np.ndarray) -> Optional[Tuple[int, int, int]]:
    """Detect primary face (cx, cy, face_w) in `frame_bgr` using YuNet with Haar fallback."""
    if frame_bgr is None or frame_bgr.size == 0:
        return None
    h, w = frame_bgr.shape[:2]
    key = (w, h)
    tracker = _FACE_TRACKER_CACHE.get(key)
    if tracker is None:
        tracker = FaceTracker(src_w=w, src_h=h)
        _FACE_TRACKER_CACHE[key] = tracker
    res = tracker.detect_face_center(frame_bgr, detect_w=min(640, w))
    if res is None:
        return None
    cx, cy, fw = res
    return (int(cx), int(cy), max(24, int(fw)))


def _ease_in_out(p: float) -> float:
    p = max(0.0, min(1.0, p))
    return 0.5 * (1.0 - math.cos(math.pi * p))


def _get_vignette_mask(h: int, w: int, strength: float) -> np.ndarray:
    key = (h, w, round(strength, 2))
    cached = _VIGNETTE_CACHE.get(key)
    if cached is not None:
        return cached
    y, x = np.ogrid[:h, :w]
    cy, cx = h / 2.0, w / 2.0
    norm = np.sqrt(((x - cx) / max(1.0, cx)) ** 2 + ((y - cy) / max(1.0, cy)) ** 2)
    mask = np.clip(1.0 - np.clip(norm - 0.35, 0.0, 1.5) * strength * 0.78, 0.12, 1.0)
    mask_3 = np.dstack([mask, mask, mask]).astype(np.float32)
    _VIGNETTE_CACHE[key] = mask_3
    return mask_3


def apply_zoom_in(frame: np.ndarray, scale: float, center: Optional[Tuple[int, int]] = None) -> np.ndarray:
    if scale <= 1.001:
        return frame
    h, w = frame.shape[:2]
    cx, cy = center if center is not None else (w // 2, h // 2)
    cx = max(0, min(w - 1, int(cx)))
    cy = max(0, min(h - 1, int(cy)))
    mat = cv2.getRotationMatrix2D((cx, cy), 0.0, float(scale))
    return cv2.warpAffine(frame, mat, (w, h), flags=cv2.INTER_LINEAR, borderMode=cv2.BORDER_REFLECT)


def apply_magnifying_lens(
    frame: np.ndarray,
    center: Optional[Tuple[int, int]] = None,
    zoom: float = 1.8,
    radius_ratio: float = 0.24,
) -> np.ndarray:
    h, w = frame.shape[:2]
    cx, cy = center if center is not None else (w // 2, h // 2)
    cx = max(0, min(w - 1, int(cx)))
    cy = max(0, min(h - 1, int(cy)))
    radius = max(32, int(min(w, h) * radius_ratio))

    src_r = max(14, int(radius / max(1.1, zoom)))
    x1, y1 = max(0, cx - src_r), max(0, cy - src_r)
    x2, y2 = min(w, cx + src_r), min(h, cy + src_r)
    if x2 - x1 < 8 or y2 - y1 < 8:
        return frame

    patch = cv2.resize(frame[y1:y2, x1:x2], (radius * 2, radius * 2), interpolation=cv2.INTER_CUBIC)
    out = frame.copy()

    ox1, oy1, ox2, oy2 = cx - radius, cy - radius, cx + radius, cy + radius
    dx1, dy1, dx2, dy2 = max(0, ox1), max(0, oy1), min(w, ox2), min(h, oy2)
    if dx2 <= dx1 or dy2 <= dy1:
        return frame

    px1, py1 = dx1 - ox1, dy1 - oy1
    px2, py2 = px1 + (dx2 - dx1), dy1 - oy1 + (dy2 - dy1)

    yy, xx = np.ogrid[: radius * 2, : radius * 2]
    circle_mask = (np.sqrt((xx - radius) ** 2 + (yy - radius) ** 2) <= radius).astype(np.float32)[py1:py2, px1:px2, None]
    roi = out[dy1:dy2, dx1:dx2].astype(np.float32)
    p_roi = patch[py1:py2, px1:px2].astype(np.float32)
    out[dy1:dy2, dx1:dx2] = (p_roi * circle_mask + roi * (1.0 - circle_mask)).astype(np.uint8)
    cv2.circle(out, (cx, cy), radius, (255, 255, 255), 3, lineType=cv2.LINE_AA)
    cv2.circle(out, (cx, cy), radius + 3, (15, 15, 15), 2, lineType=cv2.LINE_AA)
    return out


def apply_big_face_pop(frame: np.ndarray, center: Optional[Tuple[int, int]] = None, scale: float = 1.45) -> np.ndarray:
    return apply_magnifying_lens(frame, center=center, zoom=scale, radius_ratio=0.28)


def apply_camera_shake(frame: np.ndarray, frame_idx: int, amplitude_px: float = 14.0) -> np.ndarray:
    h, w = frame.shape[:2]
    dx = math.sin(frame_idx * 2.1) * amplitude_px + math.cos(frame_idx * 3.4) * (amplitude_px * 0.45)
    dy = math.cos(frame_idx * 2.5) * amplitude_px + math.sin(frame_idx * 3.9) * (amplitude_px * 0.45)
    mat = np.float32([[1.0, 0.0, dx], [0.0, 1.0, dy]])
    return cv2.warpAffine(frame, mat, (w, h), borderMode=cv2.BORDER_REFLECT)


def apply_dutch_tilt(frame: np.ndarray, angle_deg: float = 8.0, center: Optional[Tuple[int, int]] = None) -> np.ndarray:
    h, w = frame.shape[:2]
    cx, cy = center if center is not None else (w // 2, h // 2)
    # Slight scale up prevents corner artifacts
    mat = cv2.getRotationMatrix2D((cx, cy), angle_deg, 1.12)
    return cv2.warpAffine(frame, mat, (w, h), flags=cv2.INTER_LINEAR, borderMode=cv2.BORDER_REFLECT)


def apply_vignette(frame: np.ndarray, strength: float = 0.7) -> np.ndarray:
    h, w = frame.shape[:2]
    mask = _get_vignette_mask(h, w, strength)
    return np.clip(frame.astype(np.float32) * mask, 0, 255).astype(np.uint8)


def apply_red_horror_vignette(frame: np.ndarray, progress: float, strength: float = 0.8) -> np.ndarray:
    h, w = frame.shape[:2]
    mask = _get_vignette_mask(h, w, strength)
    edge = 1.0 - mask[:, :, 0]
    pulse = 0.55 + 0.45 * abs(math.sin(progress * math.pi * 3.0))
    out = frame.astype(np.float32)
    out[:, :, 2] = np.clip(out[:, :, 2] + edge * 170.0 * pulse * strength, 0, 255)
    out[:, :, 1] = np.clip(out[:, :, 1] * (1.0 - 0.55 * edge * pulse), 0, 255)
    out[:, :, 0] = np.clip(out[:, :, 0] * (1.0 - 0.55 * edge * pulse), 0, 255)
    return out.astype(np.uint8)


def apply_rgb_glitch(frame: np.ndarray, frame_idx: int, shift_px: int = 12) -> np.ndarray:
    out = frame.copy()
    s = max(3, int(shift_px * (0.6 + 0.4 * abs(math.sin(frame_idx * 1.9)))))
    b, g, r = cv2.split(out)
    r_shifted = np.roll(r, s, axis=1)
    b_shifted = np.roll(b, -s, axis=1)
    out = cv2.merge([b_shifted, g, r_shifted])
    out[::4, :, :] = (out[::4, :, :].astype(np.float32) * 0.80).astype(np.uint8)
    return out


def apply_vhs_retro(frame: np.ndarray, frame_idx: int, intensity: float = 0.8) -> np.ndarray:
    h, w = frame.shape[:2]
    out = apply_rgb_glitch(frame, frame_idx, shift_px=max(3, int(7 * intensity)))
    # Horizontal tracking jitter band
    band_y = int(((frame_idx * 29) % max(1, h - 24)))
    band_h = min(18, h - band_y)
    if band_h > 2:
        out[band_y : band_y + band_h] = np.roll(out[band_y : band_y + band_h], int(10 * math.sin(frame_idx)), axis=1)
    # Warm faded analog tint
    out = cv2.convertScaleAbs(out, alpha=0.92, beta=8)
    return out


def apply_horror_grade(frame: np.ndarray, intensity: float = 0.8) -> np.ndarray:
    hsv = cv2.cvtColor(frame, cv2.COLOR_BGR2HSV).astype(np.float32)
    hsv[:, :, 1] *= max(0.2, 1.0 - 0.65 * intensity)
    hsv[:, :, 2] *= max(0.5, 1.0 - 0.25 * intensity)
    graded = cv2.cvtColor(np.clip(hsv, 0, 255).astype(np.uint8), cv2.COLOR_HSV2BGR).astype(np.float32)
    graded[:, :, 0] = np.clip(graded[:, :, 0] * (1.0 + 0.16 * intensity), 0, 255)
    graded[:, :, 2] = np.clip(graded[:, :, 2] * (1.0 - 0.14 * intensity), 0, 255)
    return graded.astype(np.uint8)


def apply_night_vision(frame: np.ndarray, frame_idx: int, intensity: float = 0.85) -> np.ndarray:
    gray = cv2.cvtColor(frame, cv2.COLOR_BGR2GRAY).astype(np.float32)
    rng = np.random.default_rng(frame_idx + 101)
    noise = rng.normal(0, 14.0 * intensity, gray.shape).astype(np.float32)
    g_chan = np.clip(gray * 1.18 + noise, 0, 255)
    b_chan = np.clip(g_chan * 0.28, 0, 255)
    r_chan = np.clip(g_chan * 0.22, 0, 255)
    nv = cv2.merge([b_chan, g_chan, r_chan]).astype(np.uint8)
    return apply_vignette(nv, strength=0.65)


def apply_hype_glow(frame: np.ndarray, intensity: float = 0.8) -> np.ndarray:
    hsv = cv2.cvtColor(frame, cv2.COLOR_BGR2HSV).astype(np.float32)
    hsv[:, :, 1] = np.clip(hsv[:, :, 1] * (1.0 + 0.4 * intensity), 0, 255)
    boosted = cv2.cvtColor(hsv.astype(np.uint8), cv2.COLOR_HSV2BGR)
    blur = cv2.GaussianBlur(boosted, (0, 0), sigmaX=12)
    return cv2.addWeighted(boosted, 1.0, blur, 0.32 * intensity, 0)


def apply_speedlines(frame: np.ndarray, frame_idx: int, center: Optional[Tuple[int, int]] = None, intensity: float = 0.85) -> np.ndarray:
    h, w = frame.shape[:2]
    cx, cy = center if center is not None else (w // 2, h // 2)
    out = frame.copy()
    num_lines = 44
    max_r = math.hypot(w, h)
    inner_r = min(w, h) * 0.26
    for i in range(num_lines):
        ang = (2.0 * math.pi * i / num_lines) + (frame_idx * 0.17)
        r_start = inner_r + ((i * 19 + frame_idx * 13) % int(max(20, inner_r * 0.45)))
        x1 = int(cx + math.cos(ang) * r_start)
        y1 = int(cy + math.sin(ang) * r_start)
        x2 = int(cx + math.cos(ang) * max_r)
        y2 = int(cy + math.sin(ang) * max_r)
        thick = 1 if i % 3 else 2
        cv2.line(out, (x1, y1), (x2, y2), (255, 255, 255), thick, lineType=cv2.LINE_AA)
    return cv2.addWeighted(frame, 1.0 - 0.55 * intensity, out, 0.55 * intensity, 0)


def apply_radial_blur(frame: np.ndarray, center: Optional[Tuple[int, int]] = None, intensity: float = 0.85) -> np.ndarray:
    h, w = frame.shape[:2]
    cx, cy = center if center is not None else (w // 2, h // 2)
    acc = frame.astype(np.float32)
    steps = 5
    for i in range(1, steps):
        scale = 1.0 + i * 0.018 * intensity
        mat = cv2.getRotationMatrix2D((cx, cy), 0.0, scale)
        acc += cv2.warpAffine(frame, mat, (w, h), borderMode=cv2.BORDER_REFLECT).astype(np.float32)
    return np.clip(acc / float(steps), 0, 255).astype(np.uint8)


def apply_shockwave_ripple(frame: np.ndarray, progress: float, frame_idx: int, center: Optional[Tuple[int, int]] = None, intensity: float = 0.85) -> np.ndarray:
    h, w = frame.shape[:2]
    cx, cy = center if center is not None else (w // 2, h // 2)
    shaken = apply_camera_shake(frame, frame_idx, amplitude_px=12.0 * intensity * (1.0 - progress))
    radius = int(max(12, progress * math.hypot(w, h) * 0.65))
    ring = shaken.copy()
    cv2.circle(ring, (cx, cy), radius, (255, 240, 200), max(2, int(8 * (1.0 - progress))), lineType=cv2.LINE_AA)
    return cv2.addWeighted(shaken, 0.65, ring, 0.35, 0)


def apply_face_spotlight(frame: np.ndarray, center: Optional[Tuple[int, int]] = None, strength: float = 0.72) -> np.ndarray:
    h, w = frame.shape[:2]
    cx, cy = center if center is not None else (w // 2, h // 2)
    y, x = np.ogrid[:h, :w]
    radius = max(40.0, min(w, h) * 0.28)
    dist = np.sqrt((x - cx) ** 2 + (y - cy) ** 2)
    spot = np.clip(1.0 - np.clip((dist - radius * 0.5) / radius, 0.0, 1.0) * strength * 0.75, 0.22, 1.0)
    mask = np.dstack([spot, spot, spot]).astype(np.float32)
    return np.clip(frame.astype(np.float32) * mask, 0, 255).astype(np.uint8)


def apply_white_flash(frame: np.ndarray, progress: float, strength: float = 0.6) -> np.ndarray:
    alpha = max(0.0, (1.0 - min(1.0, progress * 2.5)) * strength)
    if alpha <= 0.01:
        return frame
    return cv2.addWeighted(frame, 1.0 - alpha, np.full_like(frame, 255), alpha, 0)


def apply_invert_flash(frame: np.ndarray, progress: float, strength: float = 0.85) -> np.ndarray:
    if progress > 0.35:
        return frame
    alpha = max(0.0, (1.0 - progress / 0.35) * strength)
    inv = 255 - frame
    return cv2.addWeighted(frame, 1.0 - alpha, inv, alpha, 0)


def apply_vfx_spec(
    frame: np.ndarray,
    vfx_spec: Dict[str, Any],
    progress: float,
    frame_idx: int,
    center: Optional[Tuple[int, int]] = None,
    intensity: float = 0.85,
) -> np.ndarray:
    vtype = vfx_spec.get("type", "")
    eased = _ease_in_out(progress)

    if vtype == "zoom_in":
        from_s = float(vfx_spec.get("from_scale", 1.0))
        to_s = float(vfx_spec.get("to_scale", 1.0 + 0.28 * intensity))
        p = _ease_in_out(progress / 0.75) if progress < 0.75 else 1.0 - _ease_in_out((progress - 0.75) / 0.25)
        return apply_zoom_in(frame, from_s + (to_s - from_s) * p, center=center)
    if vtype == "crash_zoom":
        p = min(1.0, progress * 3.0) if progress < 0.75 else max(0.0, 1.0 - (progress - 0.75) * 4.0)
        return apply_zoom_in(frame, 1.0 + 0.42 * intensity * p, center=center)
    if vtype == "magnifying":
        return apply_magnifying_lens(frame, center=center, zoom=float(vfx_spec.get("zoom", 1.65 + 0.3 * intensity)))
    if vtype == "big_face_pop":
        return apply_big_face_pop(frame, center=center, scale=1.3 + 0.25 * intensity)
    if vtype == "face_spotlight":
        return apply_face_spotlight(frame, center=center, strength=0.75 * intensity)
    if vtype == "hype_glow":
        return apply_hype_glow(frame, intensity=intensity)
    if vtype == "speedlines":
        return apply_speedlines(frame, frame_idx, center=center, intensity=intensity)
    if vtype == "radial_blur":
        return apply_radial_blur(frame, center=center, intensity=intensity)
    if vtype == "shockwave_ripple":
        return apply_shockwave_ripple(frame, progress, frame_idx, center=center, intensity=intensity)
    if vtype == "camera_shake":
        amp = float(vfx_spec.get("amplitude_px", 15.0 * intensity))
        return apply_camera_shake(frame, frame_idx, amplitude_px=amp * (1.0 - 0.5 * eased))
    if vtype == "dutch_tilt":
        angle = math.sin(progress * math.pi) * 10.0 * intensity
        return apply_dutch_tilt(frame, angle_deg=angle, center=center)
    if vtype == "vignette":
        return apply_vignette(frame, strength=float(vfx_spec.get("strength", 0.72 * intensity)))
    if vtype == "red_horror_vignette":
        return apply_red_horror_vignette(frame, progress, strength=0.85 * intensity)
    if vtype == "horror_grade":
        return apply_horror_grade(frame, intensity=intensity)
    if vtype == "night_vision":
        return apply_night_vision(frame, frame_idx, intensity=intensity)
    if vtype == "vhs_retro":
        return apply_vhs_retro(frame, frame_idx, intensity=intensity)
    if vtype == "rgb_glitch":
        return apply_rgb_glitch(frame, frame_idx, shift_px=int(vfx_spec.get("shift_px", max(4, int(13 * intensity)))))
    if vtype == "invert_flash":
        return apply_invert_flash(frame, progress, strength=intensity)
    if vtype == "white_flash":
        return apply_white_flash(frame, progress, strength=0.6 * intensity)
    return frame


def apply_timeline_effects_to_region(
    frame: np.ndarray,
    t_rel: float,
    frame_idx: int,
    events: List[Dict[str, Any]],
    region_scope: str,
    center: Optional[Tuple[int, int]] = None,
    auto_detect_face: bool = True,
) -> np.ndarray:
    """Apply all active EffectEvents matching `region_scope`, locking onto detected face when available."""
    out = frame
    detected_center: Optional[Tuple[int, int]] = None
    face_checked = False

    for ev in events:
        start = float(ev.get("start_sec", 0.0))
        end = float(ev.get("end_sec", 0.0))
        if not (start <= t_rel <= end) or end <= start:
            continue
        ev_target = ev.get("target", "both")
        if ev_target != "both" and ev_target != region_scope:
            continue

        if auto_detect_face and not face_checked and (region_scope == "facecam" or ev_target in ("facecam", "both")):
            face_checked = True
            det = detect_face_in_frame(out)
            if det is not None:
                detected_center = (det[0], det[1])

        active_center = detected_center if detected_center is not None else center
        progress = (t_rel - start) / (end - start)
        intensity = float(ev.get("intensity", 0.85))
        for vfx_spec in ev.get("vfx", []):
            spec_target = vfx_spec.get("target", ev_target)
            if spec_target != "both" and spec_target != region_scope:
                continue
            out = apply_vfx_spec(
                out,
                vfx_spec,
                progress=progress,
                frame_idx=frame_idx,
                center=active_center,
                intensity=intensity,
            )
    return out


def render_effect_sample_preview(
    frame_bgr: np.ndarray,
    effect_id: str,
    target_scope: str = "facecam",
    cam_box: Optional[Tuple[int, int, int, int]] = None,
    intensity: float = 0.85,
    progress: float = 0.42,
    frame_idx: int = 12,
) -> Tuple[np.ndarray, bool]:
    """
    Render a sample preview frame for the Studio Effects UI using real face detection.
    Returns (rendered_frame_bgr, face_detected).
    """
    h, w = frame_bgr.shape[:2]
    out = frame_bgr.copy()
    spec = {"type": effect_id}
    face_detected = False

    if target_scope == "facecam" and cam_box is not None:
        cx1, cy1, cw, ch = cam_box
        cx1 = max(0, min(w - 2, int(cx1)))
        cy1 = max(0, min(h - 2, int(cy1)))
        cw = max(16, min(w - cx1, int(cw)))
        ch = max(16, min(h - cy1, int(ch)))
        roi = out[cy1 : cy1 + ch, cx1 : cx1 + cw]
        det = detect_face_in_frame(roi)
        if det is not None:
            face_detected = True
            center = (det[0], det[1])
        else:
            center = (cw // 2, ch // 2)
        fx_roi = apply_vfx_spec(roi, spec, progress=progress, frame_idx=frame_idx, center=center, intensity=intensity)
        out[cy1 : cy1 + ch, cx1 : cx1 + cw] = fx_roi
        cv2.rectangle(out, (cx1, cy1), (cx1 + cw, cy1 + ch), (0, 212, 255), 3)
        if face_detected:
            cv2.circle(out, (cx1 + center[0], cy1 + center[1]), 6, (0, 255, 140), -1)
        return out, face_detected

    det = detect_face_in_frame(out)
    if det is not None:
        face_detected = True
        center = (det[0], det[1])
    elif cam_box is not None:
        cx1, cy1, cw, ch = cam_box
        center = (int(cx1 + cw / 2), int(cy1 + ch / 2))
    else:
        center = (w // 2, h // 2)

    rendered = apply_vfx_spec(out, spec, progress=progress, frame_idx=frame_idx, center=center, intensity=intensity)
    if face_detected:
        cv2.circle(rendered, center, 6, (0, 255, 140), -1)
    return rendered, face_detected
