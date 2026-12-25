"""FastAPI routes for the Custom Clipper (manual moment selection & trimming)."""

import json
import subprocess
import sys
import threading
import time
from pathlib import Path
from typing import Any, Dict, List

import numpy as np
import yaml
from fastapi import APIRouter, File, HTTPException, UploadFile
from fastapi.responses import FileResponse

from clipper import strip_emojis
from clipper.custom_clip import run_custom_clip_pipeline, resolve_source_video
from clipper.custom_nle_export import (
    delete_nle_project,
    list_nle_projects,
    load_nle_project,
    run_nle_export_pipeline,
    save_nle_project,
)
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

nle_export_state: Dict[str, Any] = {
    "status": "idle",
    "stage": "Ready to export",
    "progress": 0,
    "logs": [],
    "output_url": None,
    "output_path": None,
    "error_message": None,
}
nle_cancel_event = threading.Event()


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


@router.post("/energy-timeline")
async def get_energy_timeline(payload: Dict[str, Any]):
    """Compute smoothed 0-100 voice energy curve (Idle/Normal/Hype) across the full source video."""
    try:
        v_path = resolve_source_video(payload.get("video_path", ""), BASE_DIR)
        num_points = max(60, min(300, int(payload.get("num_points", 180))))

        cmd = [
            "ffmpeg", "-y",
            "-i", str(v_path),
            "-vn", "-ac", "1", "-ar", "8000",
            "-f", "s16le", "-",
        ]
        proc = subprocess.run(cmd, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, timeout=30)
        if proc.returncode != 0 or not proc.stdout:
            raise HTTPException(status_code=422, detail="Could not extract audio stream for energy analysis.")

        pcm = np.frombuffer(proc.stdout, dtype=np.int16).astype(np.float32) / 32768.0
        total_samples = len(pcm)
        duration = total_samples / 8000.0
        if total_samples < 800:
            return {"duration": round(duration, 2), "source": "audio_rms", "points": []}

        step = max(1, total_samples // num_points)
        usable = (total_samples // step) * step
        buckets = pcm[:usable].reshape(-1, step)
        rms = np.sqrt(np.mean(buckets ** 2, axis=1) + 1e-10)

        # Smooth with a 5-point triangular/Gaussian-like kernel to prevent noisy spikes
        kernel = np.array([0.1, 0.2, 0.4, 0.2, 0.1], dtype=np.float32)
        if len(rms) >= 5:
            rms = np.convolve(rms, kernel, mode="same")

        p5 = float(np.percentile(rms, 5))
        p95 = float(np.percentile(rms, 96))
        span = max(1e-4, p95 - p5)

        points: List[Dict[str, Any]] = []
        n_pts = len(rms)
        for i, val in enumerate(rms):
            score = int(round(max(0.0, min(100.0, ((float(val) - p5) / span) * 100.0))))
            label = "Hype" if score >= 66 else ("Normal" if score >= 31 else "Idle")
            t_sec = (i / max(1, n_pts - 1)) * duration
            points.append({
                "t": round(t_sec, 2),
                "score": score,
                "label": label,
            })

        return {"duration": round(duration, 2), "source": "audio_rms", "points": points}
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



def _log_nle_event(message: str) -> None:
    timestamp = time.strftime("%H:%M:%S")
    safe_msg = strip_emojis(str(message))
    entry = f"[{timestamp}] {safe_msg}"
    nle_export_state["logs"].append(entry)
    if len(nle_export_state["logs"]) > 100:
        nle_export_state["logs"] = nle_export_state["logs"][-100:]


@router.post("/nle/projects")
async def save_nle_project_route(payload: Dict[str, Any]):
    """Save or auto-save an NLE EditorProject JSON to disk."""
    if not isinstance(payload, dict):
        raise HTTPException(status_code=400, detail="Project payload must be a JSON object.")
    meta = save_nle_project(BASE_DIR, payload)
    return {"success": True, **meta}


@router.get("/nle/projects")
async def list_nle_projects_route():
    """List saved NLE projects."""
    return {"projects": list_nle_projects(BASE_DIR)}


@router.get("/nle/projects/{project_id}")
async def load_nle_project_route(project_id: str):
    """Restore a saved NLE project by ID."""
    proj = load_nle_project(BASE_DIR, project_id)
    if proj is None:
        raise HTTPException(status_code=404, detail="NLE project not found.")
    return proj


@router.delete("/nle/projects/{project_id}")
async def delete_nle_project_route(project_id: str):
    """Delete a saved NLE project."""
    ok = delete_nle_project(BASE_DIR, project_id)
    if not ok:
        raise HTTPException(status_code=404, detail="NLE project not found.")
    return {"success": True}


@router.post("/nle/upload-media")
def upload_nle_media(file: UploadFile = File(...)):
    """Spool on a worker thread and publish only complete, uniquely named assets."""
    from uuid import uuid4
    from shutil import copyfileobj

    media_dir = BASE_DIR / "uploads" / "nle_media"
    media_dir.mkdir(parents=True, exist_ok=True)
    safe_name = Path(file.filename or "asset.bin").name
    uid = uuid4().hex
    suffix = Path(safe_name).suffix.lower()
    if not suffix[1:].isalnum() or len(suffix) > 12:
        raise HTTPException(400, "Invalid media extension")
    dest = media_dir / (uid + suffix)
    partial = dest.with_suffix(".part")
    duration = None
    try:
        with partial.open("xb") as output:
            copyfileobj(file.file, output, length=1024 * 1024)
        probe = subprocess.run(
            ["ffprobe", "-v", "error", "-show_entries", "format=duration",
             "-of", "json", str(partial)], capture_output=True, timeout=45,
        )
        if probe.returncode:
            raise HTTPException(422, "Cannot read media")
        value = json.loads(probe.stdout).get("format", {}).get("duration")
        if value and value != "N/A":
            duration = float(value)
        partial.replace(dest)
    except subprocess.TimeoutExpired:
        raise HTTPException(408, "Media analysis timed out")
    finally:
        partial.unlink(missing_ok=True)
    ext = dest.suffix.lower()
    kind = "audio" if ext in (".mp3", ".wav", ".ogg", ".m4a", ".aac", ".flac") else (
        "image" if ext in (".png", ".jpg", ".jpeg", ".webp", ".gif") else "video"
    )
    return {
        "id": f"asset_{uid}",
        "duration": duration,
        "name": safe_name,
        "type": kind,
        "path": str(dest),
        "stream_url": f"/api/custom-clips/nle/media-stream?path={dest.name}",
    }


@router.api_route("/nle/media-stream", methods=["GET", "HEAD"])
async def stream_nle_media(path: str):
    """Stream an imported NLE media asset."""
    safe_name = Path(path).name
    cand = (BASE_DIR / "uploads" / "nle_media" / safe_name).resolve()
    if not cand.exists():
        cand2 = (BASE_DIR / "uploads" / safe_name).resolve()
        if cand2.exists():
            cand = cand2
    if not cand.exists():
        raise HTTPException(status_code=404, detail="Media asset not found.")
    return FileResponse(cand)


@router.post("/nle/export")
async def start_nle_export(payload: Dict[str, Any]):
    """Start multi-track NLE export & video concatenation."""
    if nle_export_state["status"] == "processing":
        raise HTTPException(status_code=400, detail="An NLE export is already in progress.")
    project = payload.get("project")
    if not isinstance(project, dict) or not project.get("tracks"):
        raise HTTPException(status_code=400, detail="Valid NLE project with tracks is required.")

    nle_cancel_event.clear()
    nle_export_state["status"] = "processing"
    nle_export_state["stage"] = "Initializing NLE export..."
    nle_export_state["progress"] = 5
    nle_export_state["logs"] = []
    nle_export_state["output_url"] = None
    nle_export_state["output_path"] = None
    nle_export_state["error_message"] = None

    thread = threading.Thread(
        target=run_nle_export_pipeline,
        args=(payload, BASE_DIR, nle_export_state, nle_cancel_event, _log_nle_event),
        daemon=True,
    )
    thread.start()
    return {"success": True, "message": "NLE export started."}


@router.get("/nle/export-status")
async def get_nle_export_status():
    return nle_export_state


@router.post("/nle/export-stop")
async def stop_nle_export():
    if nle_export_state["status"] != "processing":
        return {"success": False, "message": "No NLE export is running."}
    nle_cancel_event.set()
    nle_export_state["stage"] = "Cancelling NLE export..."
    return {"success": True}
