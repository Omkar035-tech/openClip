"""FastAPI routes for the Custom Clipper (manual moment selection & trimming)."""

import json
import sys
import threading
import time
from pathlib import Path
from typing import Any, Dict, List

import yaml
from fastapi import APIRouter, HTTPException

from clipper import strip_emojis
from clipper.custom_clip import run_custom_clip_pipeline, resolve_source_video
from clipper.cache import CacheManager, compute_file_hash
from clipper.transcribe import transcribe_video
from clipper.captions import chunk_words
from clipper.effects_planner import plan_clip_effects

BASE_DIR = Path(__file__).resolve().parent.parent.parent

router = APIRouter(prefix="/api/custom-clips", tags=["Custom Clipper"])

custom_clip_state: Dict[str, Any] = {
    "status": "idle",  # idle, processing, completed, error, cancelled
    "stage": "Ready for manual selection",
    "progress": 0,
    "logs": [],
    "completed_clips": [],
    "error_message": None,
}
custom_cancel_event = threading.Event()


def _load_config() -> dict:
    cfg_path = BASE_DIR / "config.yaml"
    if cfg_path.exists():
        with open(cfg_path, "r", encoding="utf-8") as f:
            return yaml.safe_load(f) or {}
    return {}


def _log_event(message: str) -> None:
    timestamp = time.strftime("%H:%M:%S")
    safe_msg = strip_emojis(str(message))
    entry = f"[{timestamp}] {safe_msg}"
    custom_clip_state["logs"].append(entry)
    if len(custom_clip_state["logs"]) > 100:
        custom_clip_state["logs"] = custom_clip_state["logs"][-100:]
    try:
        sys.stdout.write(entry + "\n")
        sys.stdout.flush()
    except Exception:
        pass


@router.post("/render")
async def start_custom_render(payload: Dict[str, Any]):
    """Render one or more manually selected [start, end] clips."""
    if custom_clip_state["status"] == "processing":
        raise HTTPException(status_code=400, detail="A custom clipping job is already in progress.")

    segments = payload.get("segments")
    if not isinstance(segments, list) or len(segments) == 0:
        raise HTTPException(status_code=400, detail="At least one [start, end] segment is required.")

    for idx, seg in enumerate(segments, 1):
        try:
            start = float(seg.get("start", -1))
            end = float(seg.get("end", -1))
        except (TypeError, ValueError):
            raise HTTPException(status_code=400, detail=f"Segment #{idx} has non-numeric start/end.")
        if start < 0 or end <= start:
            raise HTTPException(
                status_code=400,
                detail=f"Segment #{idx} must satisfy 0 <= start < end (got {start}..{end}).",
            )

    custom_cancel_event.clear()
    custom_clip_state["status"] = "processing"
    custom_clip_state["stage"] = "Initializing custom clip render..."
    custom_clip_state["progress"] = 5
    custom_clip_state["logs"] = []
    custom_clip_state["completed_clips"] = []
    custom_clip_state["error_message"] = None

    thread = threading.Thread(
        target=run_custom_clip_pipeline,
        args=(payload, BASE_DIR, _load_config, custom_clip_state, custom_cancel_event, _log_event),
        daemon=True,
    )
    thread.start()

    return {"success": True, "message": "Custom clip rendering started."}


@router.get("/status")
async def get_custom_render_status():
    """Return live progress and logs for the active custom clipping job."""
    return custom_clip_state


@router.post("/stop")
async def stop_custom_render():
    """Signal cancellation for the active custom clipping job."""
    if custom_clip_state["status"] != "processing":
        return {"success": False, "message": "No custom clipping job is currently running."}
    custom_cancel_event.set()
    custom_clip_state["stage"] = "Stopping custom clipping..."
    _log_event("Stop requested by user.")
    return {"success": True, "message": "Stop signal sent."}


@router.post("/analyze-timeline")
async def analyze_nle_timeline(payload: Dict[str, Any]):
    """Auto-populate editable NLE tracks (captions, VFX, SFX) for a [start, end] clip range."""
    try:
        v_path = resolve_source_video(payload.get("video_path", ""), BASE_DIR)
        start = max(0.0, float(payload.get("start", 0.0)))
        end = float(payload.get("end", start + 30.0))
        if end <= start:
            raise HTTPException(status_code=400, detail="Invalid start/end range.")
        dur = end - start
        cfg = _load_config()

        cache_mgr = CacheManager(str(BASE_DIR / cfg.get("general", {}).get("cache_dir", "cache")))
        v_hash = compute_file_hash(str(v_path))
        cache_dir = cache_mgr.get_cache_dir(v_hash)

        all_words: List[Dict[str, Any]] = []
        if bool(payload.get("include_captions", True)):
            transcript = transcribe_video(str(v_path), cache_dir, cfg)
            for seg in transcript:
                all_words.extend(seg.get("words", []))

        clip_words = [w for w in all_words if w.get("end", 0.0) >= start and w.get("start", 0.0) <= end]
        phrases = chunk_words(clip_words, max_words=cfg.get("captions", {}).get("max_words_per_phrase", 3))
        caption_blocks = []
        for idx, ph in enumerate(phrases, 1):
            c_s = max(0.0, float(ph.get("start", start)) - start)
            c_e = min(dur, max(c_s + 0.25, float(ph.get("end", start + 0.5)) - start))
            text = " ".join(str(w.get("word", "")).strip() for w in ph.get("words", [])).strip()
            if text:
                caption_blocks.append({
                    "id": f"cap_{idx}",
                    "start_sec": round(c_s, 2),
                    "end_sec": round(c_e, 2),
                    "text": text,
                })

        effects_cfg = dict(payload.get("effects_config") or {})
        effects_cfg["auto_effects_enabled"] = True
        planned = plan_clip_effects(start, dur, clip_words, effects_cfg, video_path=str(v_path))

        vfx_blocks = []
        sfx_blocks = []
        for idx, ev in enumerate(planned, 1):
            ev_s = float(ev.get("start_sec", 0.0))
            ev_e = float(ev.get("end_sec", ev_s + 1.5))
            vfx_list = ev.get("vfx") or []
            primary_vfx = vfx_list[0].get("type", "zoom_in") if vfx_list else "zoom_in"
            vfx_blocks.append({
                "id": f"vfx_{idx}",
                "start_sec": round(ev_s, 2),
                "end_sec": round(ev_e, 2),
                "effect_id": primary_vfx,
                "target": ev.get("target", "both"),
                "intensity": float(ev.get("intensity", 0.85)),
                "trigger_word": ev.get("trigger_word", ""),
            })
            for s_idx, s in enumerate(ev.get("sfx") or [], 1):
                s_start = max(0.0, min(dur - 0.2, ev_s + float(s.get("offset_sec", 0.0))))
                sfx_blocks.append({
                    "id": f"sfx_{idx}_{s_idx}",
                    "start_sec": round(s_start, 2),
                    "end_sec": round(min(dur, s_start + 0.9), 2),
                    "sfx_id": str(s.get("sfx_id", "whoosh_fast")),
                    "gain_db": float(s.get("gain_db", -5.0)),
                })

        return {
            "duration": round(dur, 2),
            "captions": caption_blocks,
            "vfx": vfx_blocks,
            "sfx": sfx_blocks,
        }
    except HTTPException:
        raise
    except Exception as exc:
        raise HTTPException(status_code=500, detail=str(exc))


@router.get("/project-clips")
async def list_project_manifests(folder: str):
    """List rendered clips and their source_start/source_end for manual editing."""
    project_dir = (BASE_DIR / "out" / folder).resolve()
    out_root = (BASE_DIR / "out").resolve()
    if out_root not in project_dir.parents or not project_dir.is_dir():
        raise HTTPException(status_code=404, detail="Project folder not found.")

    items: List[Dict[str, Any]] = []
    for mp4_file in sorted(project_dir.glob("short_*.mp4"), key=lambda p: p.name):
        clip_id = mp4_file.stem
        manifest_path = project_dir / f"{clip_id}_manifest.json"
        manifest: Dict[str, Any] = {}
        if manifest_path.exists():
            try:
                with open(manifest_path, "r", encoding="utf-8") as f:
                    manifest = json.load(f)
            except Exception:
                manifest = {}

        items.append({
            "clip_id": clip_id,
            "title": manifest.get("title", clip_id),
            "source_start": float(manifest.get("source_start", 0.0)),
            "source_end": float(manifest.get("source_end", manifest.get("duration", 0.0))),
            "original_moment_start": float(manifest.get("original_moment_start", manifest.get("source_start", 0.0))),
            "lead_in_margin": float(manifest.get("lead_in_margin", 0.0)),
            "duration": float(manifest.get("duration", 0.0)),
        })

    return {"folder": folder, "clips": items}
