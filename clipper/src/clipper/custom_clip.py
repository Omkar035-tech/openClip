"""Custom manual clipping pipeline.

Allows users to manually select and edit [start, end] video segments and render
them through the existing `render_short_clip` pipeline without altering AI
auto-selection (`pick.py`) or `server.py` generation logic.
"""

import concurrent.futures
import json
import os
import threading
import time
import traceback
from pathlib import Path
from typing import Any, Callable, Dict, List, Optional

from clipper.cache import CacheManager, compute_file_hash
from clipper.render import render_short_clip
from clipper.transcribe import transcribe_video


def resolve_source_video(raw_video_path: str, base_dir: Path) -> Path:
    """Resolve a user-supplied video path against common local directories."""
    cleaned = str(raw_video_path or "").strip().strip('"').strip("'")
    if not cleaned:
        raise FileNotFoundError("No video path provided.")

    v_path = Path(cleaned)
    if v_path.exists():
        return v_path.resolve()

    alt_candidates = [
        base_dir / "uploads" / v_path.name,
        base_dir / cleaned,
        Path.home() / "Downloads" / v_path.name,
        Path.home() / "Videos" / v_path.name,
        Path.home() / "Movies" / v_path.name,
        Path.home() / "Desktop" / v_path.name,
    ]
    for candidate in alt_candidates:
        if candidate.exists():
            return candidate.resolve()

    raise FileNotFoundError(f"Video file not found: {raw_video_path}")


def apply_render_config(base_config: Dict[str, Any], payload: Dict[str, Any]) -> Dict[str, Any]:
    """Apply Studio UI rendering options onto a loaded config dictionary."""
    config = dict(base_config or {})

    clip_cfg = dict(config.get("clip", {}))
    clip_cfg["aspect_ratio"] = payload.get("aspect_ratio", clip_cfg.get("aspect_ratio", "9:16"))
    clip_cfg["margin_sec"] = float(payload.get("clip_margin", 0.0))

    is_streamer = bool(payload.get("streamer_layout_enabled", False))
    if is_streamer:
        clip_cfg["layout"] = "streamer_split"
        clip_cfg["cam_placement"] = payload.get("cam_placement", "top")
        clip_cfg["streamer_mode"] = payload.get("streamer_mode", "auto")
        manual_box = payload.get("manual_cam_box")
        clip_cfg["manual_cam_box"] = (
            [int(v) for v in manual_box]
            if isinstance(manual_box, list) and len(manual_box) == 4
            else None
        )
        manual_g_box = payload.get("manual_game_box")
        clip_cfg["manual_game_box"] = (
            [int(v) for v in manual_g_box]
            if isinstance(manual_g_box, list) and len(manual_g_box) == 4
            else None
        )
    else:
        clip_cfg["layout"] = payload.get("layout", clip_cfg.get("layout", "podcast_vertical"))
    config["clip"] = clip_cfg

    captions_cfg = dict(config.get("captions", {}))
    captions_cfg["enabled"] = bool(payload.get("include_captions", True))
    captions_cfg["font_file"] = payload.get("font_file", captions_cfg.get("font_file", "Montserrat-ExtraBold.ttf"))
    captions_cfg["font_size"] = int(payload.get("font_size", captions_cfg.get("font_size", 68)))
    captions_cfg["primary_color"] = payload.get("primary_color", captions_cfg.get("primary_color", "#FFFFFF"))
    captions_cfg["active_color"] = payload.get("active_color", captions_cfg.get("active_color", "#FFD400"))
    captions_cfg["emphasis_color"] = payload.get(
        "emphasis_color", payload.get("active_color", captions_cfg.get("emphasis_color", "#FFD400"))
    )
    captions_cfg["stroke_color"] = payload.get("stroke_color", captions_cfg.get("stroke_color", "#000000"))
    captions_cfg["stroke_width"] = int(payload.get("stroke_width", captions_cfg.get("stroke_width", 7)))
    captions_cfg["rotation_angle"] = float(payload.get("rotation_angle", captions_cfg.get("rotation_angle", 0.0)))
    captions_cfg["random_flip"] = bool(payload.get("random_flip", captions_cfg.get("random_flip", False)))
    captions_cfg["bg_mode"] = payload.get("bg_mode", captions_cfg.get("bg_mode", "none"))
    captions_cfg["bg_color"] = payload.get("bg_color", captions_cfg.get("bg_color", "rgba(0,0,0,0.65)"))
    captions_cfg["bg_radius"] = int(payload.get("bg_radius", captions_cfg.get("bg_radius", 14)))
    captions_cfg["fade_duration"] = float(payload.get("fade_duration", captions_cfg.get("fade_duration", 0.12)))
    captions_cfg["auto_detect_emphasis"] = bool(
        payload.get("auto_detect_emphasis", captions_cfg.get("auto_detect_emphasis", True))
    )
    config["captions"] = captions_cfg

    promo_payload = payload.get("promo_config")
    if isinstance(promo_payload, dict):
        config["promos"] = promo_payload

    effects_cfg = dict(config.get("effects", {}))
    effects_cfg["white_flash"] = bool(payload.get("effects_flash", True))
    effects_cfg["progress_bar"] = bool(payload.get("effects_progress", True))
    effects_cfg["vignette"] = bool(payload.get("effects_vignette", True))
    if isinstance(payload.get("effects_config"), dict):
        effects_cfg.update(payload["effects_config"])
    config["effects"] = effects_cfg

    camera_cfg = dict(config.get("camera", {}))
    camera_cfg["hook_zoom"] = float(payload.get("hook_zoom", 1.12))
    camera_cfg["smoothing_alpha"] = float(payload.get("face_alpha", 0.08))
    camera_cfg["deadband_px"] = int(payload.get("face_deadband", 16))
    config["camera"] = camera_cfg

    perf_cfg = dict(config.get("performance", {}))
    perf_cfg["whisper_hardware"] = payload.get("whisper_hardware", "auto")
    perf_cfg["render_hardware"] = payload.get("render_hardware", "auto")
    perf_cfg["cpu_threads"] = int(payload.get("cpu_threads", os.cpu_count() or 4))
    config["performance"] = perf_cfg

    music_cfg = dict(config.get("music", {}))
    music_mode = payload.get("music_mode", "auto")
    selected_track_id = payload.get("selected_track_id", "none")
    if music_mode == "off" or selected_track_id == "none":
        music_cfg["enabled"] = False
    else:
        music_cfg["enabled"] = True
        music_cfg["level_db"] = float(payload.get("music_level_db", -22.0))
    config["music"] = music_cfg

    return config


def find_next_clip_index(out_dir: Path) -> int:
    """Return the next available 1-based clip index in `out_dir`."""
    existing_indices: List[int] = []
    for mf in out_dir.glob("short_*_manifest.json"):
        try:
            num_str = mf.stem.replace("short_", "").replace("_manifest", "")
            existing_indices.append(int(num_str))
        except ValueError:
            continue
    return (max(existing_indices) + 1) if existing_indices else 1


def parse_clip_index(clip_id: Optional[str]) -> Optional[int]:
    """Extract numeric index from a clip ID like 'short_02'."""
    if not clip_id or not isinstance(clip_id, str):
        return None
    cleaned = clip_id.strip().replace("short_", "")
    try:
        val = int(cleaned)
        return val if val >= 1 else None
    except ValueError:
        return None


def build_custom_clip_meta(
    segment: Dict[str, Any],
    display_idx: int,
    all_transcript_words: List[Dict[str, Any]],
    default_margin_sec: float,
    selected_track_id: Optional[str],
) -> Dict[str, Any]:
    """Build a `clip_meta` dictionary compatible with `render_short_clip`."""
    start = max(0.0, float(segment["start"]))
    end = float(segment["end"])
    if end <= start:
        raise ValueError(f"Segment #{display_idx} has invalid range: start={start:.2f}s, end={end:.2f}s.")

    margin_sec = float(segment.get("margin_sec", default_margin_sec))
    margin_sec = max(0.0, margin_sec)
    effective_start = max(0.0, start - margin_sec)

    words = [w for w in all_transcript_words if w.get("end", 0.0) >= effective_start and w.get("start", 0.0) <= end]
    snippet_text = " ".join(str(w.get("word", "")).strip() for w in words).strip()
    if not snippet_text:
        snippet_text = f"Custom clip ({start:.1f}s - {end:.1f}s)"

    title = str(segment.get("title") or "").strip() or f"Custom Clip #{display_idx}"

    meta: Dict[str, Any] = {
        "start": start,
        "end": end,
        "duration": round(end - start, 3),
        "suggested_title": title,
        "text": snippet_text,
        "words": words,
        "all_transcript_words": all_transcript_words,
        "margin_sec": margin_sec,
        "mood": {"primary_mood": "custom", "theme": "custom"},
        "score_hook": 100.0,
        "score_emotion": 100.0,
        "score_total": 100.0,
    }
    if selected_track_id:
        meta["custom_track_id"] = selected_track_id
    return meta


def run_custom_clip_pipeline(
    payload: Dict[str, Any],
    base_dir: Path,
    load_config_fn: Callable[[], Dict[str, Any]],
    state: Dict[str, Any],
    cancel_event: threading.Event,
    log_fn: Callable[[str], None],
) -> None:
    """Execute manual custom-clip rendering in a background worker thread."""

    def _check_cancelled() -> None:
        if cancel_event.is_set():
            raise InterruptedError("Custom clipping process stopped by user.")

    try:
        raw_segments = payload.get("segments") or []
        if not isinstance(raw_segments, list) or len(raw_segments) == 0:
            raise ValueError("At least one [start, end] segment is required.")

        v_path = resolve_source_video(payload.get("video_path", ""), base_dir)
        config = apply_render_config(load_config_fn(), payload)

        state["stage"] = "Validating cache & source video"
        state["progress"] = 10
        log_fn(f"Starting Custom Clipper for '{v_path.name}' ({len(raw_segments)} manual segment(s))...")

        cache_mgr = CacheManager(str(base_dir / config.get("general", {}).get("cache_dir", "cache")))
        v_hash = compute_file_hash(str(v_path))
        cache_dir = cache_mgr.get_cache_dir(v_hash)
        _check_cancelled()

        include_captions = bool(payload.get("include_captions", True))
        caption_overrides = payload.get("caption_overrides")
        all_transcript_words: List[Dict[str, Any]] = []
        if include_captions and isinstance(caption_overrides, list) and len(caption_overrides) > 0:
            # Build word-level entries directly from user-edited NLE Captions track
            first_seg_start = max(0.0, float(raw_segments[0].get("start", 0.0)) - float(payload.get("clip_margin", 0.0)))
            for cap_item in caption_overrides:
                txt = str(cap_item.get("text") or "").strip()
                if not txt:
                    continue
                cs = first_seg_start + float(cap_item.get("start_sec", 0.0))
                ce = first_seg_start + float(cap_item.get("end_sec", cs + 0.5))
                tokens = txt.split()
                step = max(0.05, (ce - cs) / max(1, len(tokens)))
                for ti, tok in enumerate(tokens):
                    all_transcript_words.append({
                        "start": cs + ti * step,
                        "end": cs + (ti + 1) * step,
                        "word": tok,
                    })
            log_fn(f"Using {len(caption_overrides)} NLE-edited caption block(s).")
        elif include_captions:
            state["stage"] = "Loading word-level transcript for captions"
            state["progress"] = 25
            log_fn("Loading/generating transcript for kinetic captions (cached per video)...")
            transcript = transcribe_video(str(v_path), cache_dir, config)
            for seg in transcript:
                all_transcript_words.extend(seg.get("words", []))
            log_fn(f"Transcript ready ({len(all_transcript_words)} words).")
        else:
            log_fn("Captions disabled for this custom batch; skipping transcription.")
        _check_cancelled()

        out_dir = base_dir / config.get("general", {}).get("output_dir", "out") / v_path.stem
        out_dir.mkdir(parents=True, exist_ok=True)

        next_idx = find_next_clip_index(out_dir)
        default_margin = float(payload.get("clip_margin", 0.0))
        selected_track_id = payload.get("selected_track_id")

        render_jobs = []
        for i, seg in enumerate(raw_segments):
            overwrite_id = parse_clip_index(seg.get("overwrite_clip_id")) if seg.get("overwrite") else None
            if overwrite_id is not None:
                job_idx = overwrite_id
            else:
                job_idx = next_idx
                next_idx += 1

            c_meta = build_custom_clip_meta(
                seg,
                display_idx=i + 1,
                all_transcript_words=all_transcript_words,
                default_margin_sec=default_margin,
                selected_track_id=selected_track_id,
            )
            render_jobs.append((job_idx, c_meta))

        total_clips = len(render_jobs)
        render_workers = max(1, min(2, int(payload.get("render_workers", 1))))
        excluded_music: List[str] = []
        completed_count = 0

        state["stage"] = f"Rendering {total_clips} custom clip(s)"
        state["progress"] = 40
        log_fn(f"Rendering {total_clips} custom clip(s) with {render_workers} worker(s)...")

        def render_worker(job):
            _check_cancelled()
            idx, c_meta = job
            log_fn(f"[Custom Worker] Rendering Short #{idx}: '{c_meta['suggested_title']}' ({c_meta['start']:.1f}s -> {c_meta['end']:.1f}s)...")
            manifest = render_short_clip(
                str(v_path),
                c_meta,
                idx,
                out_dir,
                config,
                excluded_music,
                cancel_event=cancel_event,
            )
            return idx, c_meta, manifest

        with concurrent.futures.ThreadPoolExecutor(max_workers=render_workers) as executor:
            future_to_job = {executor.submit(render_worker, job): job for job in render_jobs}
            for future in concurrent.futures.as_completed(future_to_job):
                _check_cancelled()
                idx, c_meta, manifest = future.result()
                completed_count += 1

                clip_file = f"short_{idx:02d}.mp4"
                state["completed_clips"].append({
                    "clip_id": f"short_{idx:02d}",
                    "title": c_meta["suggested_title"],
                    "duration": manifest.get("duration", c_meta["duration"]),
                    "score": 100.0,
                    "time_range": f"{manifest.get('source_start', c_meta['start']):.1f}s - {manifest.get('source_end', c_meta['end']):.1f}s",
                    "mp4_url": f"/api/videos/{v_path.stem}/{clip_file}",
                    "srt_url": f"/api/videos/{v_path.stem}/short_{idx:02d}.srt",
                    "text": c_meta["text"],
                    "mood": "custom",
                })
                state["completed_clips"].sort(key=lambda x: x["clip_id"])

                pct = 40 + int(55 * completed_count / total_clips)
                state["progress"] = pct
                state["stage"] = f"Rendered {completed_count}/{total_clips} custom clips ({pct}%)"
                log_fn(f"Finished Short #{idx} ({completed_count}/{total_clips} ready).")

        state["stage"] = "All custom clips rendered successfully!"
        state["progress"] = 100
        state["status"] = "completed"
        log_fn(f"Custom clipping finished! {total_clips} clip(s) ready in gallery.")

    except InterruptedError:
        state["status"] = "cancelled"
        state["error_message"] = None
        state["stage"] = "Stopped by user"
        log_fn("Custom clipping stopped by user.")

    except Exception as exc:
        traceback.print_exc()
        state["status"] = "error"
        state["error_message"] = str(exc)
        state["stage"] = f"Error: {exc}"
        log_fn(f"Error during custom clipping: {exc}")
