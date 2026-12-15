import subprocess
import numpy as np
import os
import sys
import json
import time
import shutil
import threading
import concurrent.futures
from pathlib import Path
from typing import Dict, List, Any, Optional

import uvicorn
from fastapi import FastAPI, UploadFile, File, Form, BackgroundTasks, HTTPException
from fastapi.responses import HTMLResponse, JSONResponse, FileResponse, StreamingResponse, Response
import cv2
from fastapi.staticfiles import StaticFiles
from fastapi.middleware.cors import CORSMiddleware
import yaml

BASE_DIR = Path(__file__).resolve().parent.parent.parent
sys.path.insert(0, str(BASE_DIR / "src"))

from clipper.cache import compute_file_hash, CacheManager
from clipper.transcribe import transcribe_video
from clipper.audio_features import compute_audio_features
from clipper.pick import select_and_rank_clips
from clipper.render import render_short_clip
from clipper.music import load_music_library, add_track_to_library, fetch_github_music_catalog, download_remote_track
from clipper.hardware import detect_hardware
from clipper.health import check_groq_health, check_gemini_health
from clipper.llm import get_llm_router
from clipper import strip_emojis
from clipper.editor_routes import router as long_form_router
from clipper.custom_clip_routes import router as custom_clip_router

try:
    from dotenv import load_dotenv
    load_dotenv(BASE_DIR / ".env")
except Exception:
    pass

app = FastAPI(title="Clipper Studio API", version="1.0.0")

# Mount React built assets if available
dist_dir = Path(__file__).resolve().parent / "web" / "dist"
if dist_dir.exists():
    app.mount("/dist", StaticFiles(directory=dist_dir, html=False), name="dist")
    assets_dir = dist_dir / "assets"
    if assets_dir.exists():
        app.mount("/assets", StaticFiles(directory=assets_dir, html=False), name="assets")

# Mount fonts directory for web preview
fonts_dir = BASE_DIR / "fonts"
if fonts_dir.exists():
    app.mount("/fonts", StaticFiles(directory=fonts_dir, html=False), name="fonts")

# Mount music library for direct browser audio preview
music_lib_dir = BASE_DIR / "music_library"
if music_lib_dir.exists():
    app.mount("/music", StaticFiles(directory=music_lib_dir, html=False), name="music")

# Mount promo assets for custom social promo icons
promo_assets_dir = BASE_DIR / "promo_assets"
promo_assets_dir.mkdir(parents=True, exist_ok=True)
app.mount("/promo-assets", StaticFiles(directory=promo_assets_dir, html=False), name="promo-assets")


app.include_router(long_form_router)
app.include_router(custom_clip_router)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Global Studio State
studio_state = {
    "status": "idle", # idle, processing, completed, error, cancelled
    "stage": "Ready for input",
    "progress": 0,
    "current_clip": "",
    "logs": [],
    "candidates": [],
    "completed_clips": [],
    "error_message": None
}
pipeline_cancel_event = threading.Event()

def _check_cancelled():
    if pipeline_cancel_event.is_set():
        raise InterruptedError("Clipping process stopped by user.")

def log_event(message: str):
    timestamp = time.strftime("%H:%M:%S")
    # Clean emojis from log messages to prevent Windows charmap crashes
    safe_msg = strip_emojis(str(message))
    entry = f"[{timestamp}] {safe_msg}"
    studio_state["logs"].append(entry)
    if len(studio_state["logs"]) > 100:
        studio_state["logs"] = studio_state["logs"][-100:]
    try:
        sys.stdout.write(entry + "\n")
        sys.stdout.flush()
    except Exception:
        safe_entry = entry.encode("ascii", errors="replace").decode("ascii")
        try:
            sys.stdout.write(safe_entry + "\n")
            sys.stdout.flush()
        except Exception:
            pass

def load_config() -> dict:
    cfg_path = BASE_DIR / "config.yaml"
    if cfg_path.exists():
        with open(cfg_path, "r", encoding="utf-8") as f:
            return yaml.safe_load(f)
    return {}

@app.get("/", response_class=HTMLResponse)
async def serve_studio_ui():
    dist_index = Path(__file__).resolve().parent / "web" / "dist" / "index.html"
    if dist_index.exists():
        with open(dist_index, "r", encoding="utf-8") as f:
            return HTMLResponse(f.read())
    index_file = Path(__file__).resolve().parent / "web" / "index.html"
    if not index_file.exists():
        return HTMLResponse("<h2>Clipper Studio UI not found.</h2>")
    with open(index_file, "r", encoding="utf-8") as f:
        return HTMLResponse(f.read())

@app.get("/favicon.svg")
@app.get("/favicon.ico")
async def serve_favicon():
    fav = Path(__file__).resolve().parent / "web" / "favicon.svg"
    if fav.exists():
        return FileResponse(fav, media_type="image/svg+xml")
    raise HTTPException(status_code=404, detail="Favicon not found")

@app.get("/logo.svg")
async def serve_logo():
    logo = Path(__file__).resolve().parent / "web" / "logo.svg"
    if logo.exists():
        return FileResponse(logo, media_type="image/svg+xml")
    raise HTTPException(status_code=404, detail="Logo not found")

@app.post("/api/health/groq")
async def api_check_groq_health(payload: Dict[str, Any]):
    key = payload.get("api_key") or os.getenv("GROQ_API_KEY", "")
    return check_groq_health(key)

@app.post("/api/health/gemini")
async def api_check_gemini_health(payload: Dict[str, Any]):
    key = payload.get("api_key") or os.getenv("GEMINI_API_KEY", "")
    return check_gemini_health(key)

@app.post("/api/promos/upload-icon")
async def api_upload_promo_icon(file: UploadFile = File(...)):
    import uuid
    ext = Path(file.filename or "icon.png").suffix.lower()
    if ext not in (".png", ".jpg", ".jpeg", ".webp", ".gif"):
        raise HTTPException(status_code=400, detail="Unsupported icon format. Use PNG, JPG, WEBP, or GIF.")
    safe_stem = "".join(c for c in Path(file.filename or "icon").stem if c.isalnum() or c in ("-", "_"))[:32] or "icon"
    out_name = f"{safe_stem}_{uuid.uuid4().hex[:8]}{ext}"
    out_path = promo_assets_dir / out_name
    content = await file.read()
    if len(content) > 5 * 1024 * 1024:
        raise HTTPException(status_code=400, detail="Icon file exceeds 5 MB limit.")
    with open(out_path, "wb") as f:
        f.write(content)
    return {"status": "ok", "filename": out_name, "url": f"/promo-assets/{out_name}"}


@app.get("/api/llm/providers")
async def api_llm_providers():
    router = get_llm_router(load_config())
    return router.get_all_providers_status()

@app.get("/api/llm/health")
async def api_llm_health():
    router = get_llm_router(load_config())
    return router.get_all_providers_status()

@app.post("/api/llm/providers/{provider}/key")
async def api_llm_save_key(provider: str, payload: Dict[str, Any]):
    api_key = str(payload.get("api_key", "")).strip()
    if not api_key:
        raise HTTPException(status_code=400, detail="api_key is required")
    try:
        router = get_llm_router(load_config())
        res = router.set_key_and_validate(provider, api_key)
        log_event(f"[LLM] Saved key for {provider} ({res['key_masked']}), probe={res['probe']['status']}")
        return res
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))

@app.delete("/api/llm/providers/{provider}/key")
async def api_llm_delete_key(provider: str):
    try:
        router = get_llm_router(load_config())
        res = router.remove_key(provider)
        log_event(f"[LLM] Removed key for {provider}")
        return res
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))

@app.get("/api/llm/providers/{provider}/models")
async def api_llm_models(provider: str, refresh: int = 0):
    try:
        router = get_llm_router(load_config())
        models = router.list_models(provider, refresh=bool(refresh))
        return {"provider": provider, "models": models}
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))

@app.post("/api/llm/providers/{provider}/select")
async def api_llm_select_models(provider: str, payload: Dict[str, Any]):
    models = payload.get("models")
    if models is None and payload.get("model"):
        models = [payload["model"]]
    if not isinstance(models, list):
        raise HTTPException(status_code=400, detail="model or models list is required")
    try:
        router = get_llm_router(load_config())
        return router.select_models(provider, models)
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))

@app.post("/api/llm/priority")
async def api_llm_set_priority(payload: Dict[str, Any]):
    prio = payload.get("priority")
    if not isinstance(prio, list):
        raise HTTPException(status_code=400, detail="priority list is required")
    router = get_llm_router(load_config())
    return {"priority": router.set_priority(prio)}

@app.post("/api/llm/providers/{provider}/test")
async def api_llm_test_provider(provider: str, payload: Dict[str, Any] = None):
    payload = payload or {}
    try:
        router = get_llm_router(load_config())
        return router.test_provider(
            provider,
            model=payload.get("model"),
            prompt=payload.get("prompt"),
            force=bool(payload.get("force", False)),
        )
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))

@app.post("/api/llm/providers/{provider}/reset")
async def api_llm_reset_provider(provider: str):
    try:
        router = get_llm_router(load_config())
        return router.reset_provider(provider)
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))

@app.get("/api/hardware")
async def get_hardware():
    return {"hardware": detect_hardware()}

@app.get("/api/config")
async def get_studio_config():
    cfg = load_config()
    tracks, licenses = load_music_library(str(BASE_DIR / "music_library"))
    
    # List available fonts in clipper/fonts
    fonts_dir = BASE_DIR / "fonts"
    font_files = [f.name for f in fonts_dir.glob("*.ttf")] + [f.name for f in fonts_dir.glob("*.otf")]
    
    return {
        "config": cfg,
        "tracks": tracks,
        "fonts": font_files,
        "status": studio_state
    }

@app.get("/api/status")
async def get_status():
    return studio_state

@app.post("/api/upload-ost")
async def upload_custom_ost(
    file: UploadFile = File(...),
    title: str = Form(""),
    artist: str = Form("Custom Artist"),
    mood: str = Form("custom, upbeat")
):
    """Uploads a custom OST track and indexes it into the music library."""
    tracks_dir = BASE_DIR / "music_library" / "tracks"
    tracks_dir.mkdir(parents=True, exist_ok=True)
    
    dest_path = tracks_dir / file.filename
    with open(dest_path, "wb") as f:
        shutil.copyfileobj(file.file, f)
        
    t_title = title if title.strip() else dest_path.stem
    mood_tags = [m.strip() for m in mood.split(",") if m.strip()]
    
    log_event(f"Indexing custom OST: '{t_title}' by {artist}...")
    add_track_to_library(str(dest_path), t_title, artist, mood_tags, "User Upload (Commercial Permitted)", str(BASE_DIR / "music_library"))
    
    tracks, _ = load_music_library(str(BASE_DIR / "music_library"))
    return {"success": True, "message": f"Added '{t_title}' to music library", "tracks": tracks}

@app.get("/api/music/library")
async def api_music_library(refresh: int = 0, include_github: int = 1):
    tracks, _ = load_music_library(str(BASE_DIR / "music_library"))
    local_tracks = [
        {
            **t,
            "stream_url": f"/music/{t['file']}",
            "source": "local",
        }
        for t in tracks
    ]
    remote_tracks = fetch_github_music_catalog(refresh=bool(refresh)) if include_github else []
    return {"local_tracks": local_tracks, "github_tracks": remote_tracks}

@app.post("/api/music/download")
async def api_music_download(payload: Dict[str, Any]):
    url = str(payload.get("url", "")).strip()
    if not url:
        raise HTTPException(status_code=400, detail="url is required")
    try:
        track = download_remote_track(
            url,
            title=str(payload.get("title", "")),
            artist=str(payload.get("artist", "GitHub Free Audio")),
            moods=payload.get("moods"),
            library_dir=str(BASE_DIR / "music_library"),
        )
        return {"success": True, "track": {**track, "stream_url": f"/music/{track['file']}", "source": "local"}}
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Failed to download track: {e}")

@app.post("/api/captions/auto-detect")
async def auto_detect_caption_emphasis(payload: Dict[str, Any]):
    """Analyzes sample text and wraps high-impact viral words in {{...}} emphasis tags."""
    text = payload.get("text", "").strip()
    if not text:
        return {"highlighted_text": "", "emphasis_words": []}
        
    import re
    # Patterns to auto-detect: numbers, brand entities, emotional superlatives, power words
    power_keywords = [
        "seven 11", "7 11", "7-eleven", "7-11", "10,000", "10000", "million", "billion", "dollars",
        "impossible", "conqueror", "strength", "discipline", "warrior", "suffer", "pain", "obsessed",
        "never quit", "hack", "fucking suck", "truth", "mindset", "secret", "biggest mistake",
        "life changing", "conquer", "destroy", "failure"
    ]
    
    highlighted = text
    found_words = []
    
    # 1. Multi-word phrase matches first
    for kw in power_keywords:
        pattern = re.compile(re.escape(kw), re.IGNORECASE)
        if pattern.search(highlighted):
            found_words.append(kw)
            highlighted = pattern.sub(f"{{{{{kw}}}}}", highlighted)
            
    # 2. Single word matches if no phrase was matched
    if not found_words:
        words = text.split()
        for w in words:
            clean_w = w.strip(" ,.!?\"'")
            if (len(clean_w) >= 6 and clean_w.isupper()) or clean_w.lower() in ["never", "crazy", "truth", "power", "money", "mind", "hate", "fight"]:
                found_words.append(clean_w)
                highlighted = highlighted.replace(clean_w, f"{{{{{clean_w}}}}}")
                break
                
    return {"highlighted_text": highlighted, "emphasis_words": found_words}

@app.post("/api/captions/save-style")
async def save_captions_style(payload: Dict[str, Any]):
    """Saves custom caption playground styling into config.yaml."""
    cfg = load_config()
    if "captions" not in cfg:
        cfg["captions"] = {}
        
    cfg["captions"]["font_file"] = payload.get("font_file", "Montserrat-ExtraBold.ttf")
    cfg["captions"]["font_size"] = int(payload.get("font_size", 68))
    cfg["captions"]["primary_color"] = payload.get("primary_color", "#FFFFFF")
    cfg["captions"]["active_color"] = payload.get("active_color", "#FFD400")
    cfg["captions"]["emphasis_color"] = payload.get("emphasis_color", "#FFD400")
    cfg["captions"]["stroke_color"] = payload.get("stroke_color", "#000000")
    cfg["captions"]["stroke_width"] = int(payload.get("stroke_width", 7))
    cfg["captions"]["rotation_angle"] = float(payload.get("rotation_angle", 0.0))
    cfg["captions"]["random_flip"] = bool(payload.get("random_flip", False))
    cfg["captions"]["bg_mode"] = payload.get("bg_mode", "none")
    cfg["captions"]["bg_color"] = payload.get("bg_color", "rgba(0,0,0,0.65)")
    cfg["captions"]["bg_radius"] = int(payload.get("bg_radius", 14))
    cfg["captions"]["fade_duration"] = float(payload.get("fade_duration", 0.12))
    cfg["captions"]["auto_detect_emphasis"] = bool(payload.get("auto_detect_emphasis", True))
    
    cfg_path = BASE_DIR / "config.yaml"
    with open(cfg_path, "w", encoding="utf-8") as f:
        yaml.safe_dump(cfg, f, sort_keys=False)
        
    log_event(f"Applied new caption style from Playground (Rotation: {cfg['captions']['rotation_angle']}°, Font: {cfg['captions']['font_file']})")
    return {"success": True, "message": "Caption style saved to config and active for all renders."}

def run_pipeline_thread(payload: Dict[str, Any]):
    try:
        pipeline_cancel_event.clear()
        studio_state["status"] = "processing"
        studio_state["error_message"] = None
        studio_state["progress"] = 5
        studio_state["completed_clips"] = []
        
        raw_video_path = payload.get("video_path", "").strip().strip('"').strip("'")
        if not raw_video_path:
            raise FileNotFoundError("No video path provided")
            
        # Cross-platform path resolution (Windows backslashes / POSIX slashes)
        v_path = Path(raw_video_path).expanduser().resolve()
        if not v_path.exists():
            alt_candidates = [
                BASE_DIR / "uploads" / v_path.name,
                BASE_DIR / raw_video_path,
                Path.home() / "Downloads" / v_path.name,
                Path.home() / "Videos" / v_path.name,
                Path.home() / "Movies" / v_path.name,
                Path.home() / "Desktop" / v_path.name,
            ]
            found_alt = next((c for c in alt_candidates if c.exists()), None)
            if found_alt:
                v_path = found_alt.resolve()
            else:
                raise FileNotFoundError(f"Video file not found: {raw_video_path}")
        config = load_config()
        
        # Apply user knobs
        n_clips = min(10, max(1, int(payload.get("n_clips", 5))))
        max_duration = float(payload.get("max_duration", 75.0))
        min_duration = min(max_duration - 10.0, 35.0)
        
        config["general"]["n_clips"] = n_clips
        config["clip"]["layout"] = payload.get("layout", "podcast_vertical")
        config["clip"]["max_duration"] = max_duration
        config["clip"]["min_duration"] = min_duration
        config["clip"]["target_duration"] = min(75.0, max_duration - 5.0)
        
        # Caption customization from playground / UI
        config["captions"]["font_file"] = payload.get("font_file", "Montserrat-ExtraBold.ttf")
        config["captions"]["font_size"] = int(payload.get("font_size", 68))
        config["captions"]["primary_color"] = payload.get("primary_color", "#FFFFFF")
        config["captions"]["active_color"] = payload.get("active_color", "#FFD400")
        config["captions"]["emphasis_color"] = payload.get("emphasis_color", payload.get("active_color", "#FFD400"))
        config["captions"]["stroke_color"] = payload.get("stroke_color", "#000000")
        config["captions"]["stroke_width"] = int(payload.get("stroke_width", 7))
        config["captions"]["rotation_angle"] = float(payload.get("rotation_angle", 0.0))
        config["captions"]["random_flip"] = bool(payload.get("random_flip", False))
        config["captions"]["bg_mode"] = payload.get("bg_mode", "none")
        config["captions"]["bg_color"] = payload.get("bg_color", "rgba(0,0,0,0.65)")
        config["captions"]["bg_radius"] = int(payload.get("bg_radius", 14))
        config["captions"]["fade_duration"] = float(payload.get("fade_duration", 0.12))
        config["captions"]["auto_detect_emphasis"] = bool(payload.get("auto_detect_emphasis", True))

        # Social Promos overlay customization
        promo_payload = payload.get("promo_config")
        if isinstance(promo_payload, dict):
            config["promos"] = promo_payload
        
        # Aspect ratio customization (16:9, 1:1, 4:5, 2:3, 9:16)
        if "clip" not in config:
            config["clip"] = {}
        config["clip"]["aspect_ratio"] = payload.get("aspect_ratio", "4:5")
        
        # Streamer webcam split layout customization
        is_streamer = bool(payload.get("streamer_layout_enabled", False))
        if is_streamer:
            config["clip"]["layout"] = "streamer_split"
            config["clip"]["cam_placement"] = payload.get("cam_placement", "top")
            config["clip"]["streamer_mode"] = payload.get("streamer_mode", "auto")
            manual_box = payload.get("manual_cam_box")
            if manual_box and isinstance(manual_box, list) and len(manual_box) == 4:
                config["clip"]["manual_cam_box"] = [int(v) for v in manual_box]
            else:
                config["clip"]["manual_cam_box"] = None

            manual_g_box = payload.get("manual_game_box")
            if manual_g_box and isinstance(manual_g_box, list) and len(manual_g_box) == 4:
                config["clip"]["manual_game_box"] = [int(v) for v in manual_g_box]
            else:
                config["clip"]["manual_game_box"] = None
        else:
            config["clip"]["layout"] = payload.get("layout", "podcast_vertical")

        # Effects customization
        config["effects"]["white_flash"] = bool(payload.get("effects_flash", True))
        config["effects"]["progress_bar"] = bool(payload.get("effects_progress", True))
        config["effects"]["vignette"] = bool(payload.get("effects_vignette", True))
        if isinstance(payload.get("effects_config"), dict):
            config["effects"].update(payload["effects_config"])
        config["camera"]["hook_zoom"] = float(payload.get("hook_zoom", 1.12))
        
        # Architecture & Model Engine Selection (Groq Cloud -> Gemini -> Heuristic Fallback)
        config["engine_architecture"] = payload.get("engine_architecture", "openclip_standard")
        config["wayin_prompt"] = payload.get("wayin_prompt")
        
        if "models" not in config:
            config["models"] = {}
        if payload.get("groq_api_key"):
            config["models"]["groq_api_key"] = payload.get("groq_api_key").strip()
        if payload.get("groq_model"):
            config["models"]["groq_model"] = payload.get("groq_model").strip()
        if payload.get("gemini_api_key"):
            config["models"]["gemini_api_key"] = payload.get("gemini_api_key").strip()

        # Performance & Hardware Customization (GPU/CPU selection per module)
        if "performance" not in config:
            config["performance"] = {}
        config["performance"]["whisper_hardware"] = payload.get("whisper_hardware", "auto")
        config["performance"]["render_hardware"] = payload.get("render_hardware", "auto")
        config["performance"]["cpu_threads"] = int(payload.get("cpu_threads", os.cpu_count() or 4))
        # Keep concurrent render workers at 1 to prevent multi-GB RAM spikes and GPU VRAM contention on Windows
        render_workers = max(1, min(2, int(payload.get("render_workers", 1))))

        # Face Tracking & Camera Customization
        if "camera" not in config:
            config["camera"] = {}
        config["camera"]["smoothing_alpha"] = float(payload.get("face_alpha", 0.08))
        config["camera"]["deadband_px"] = int(payload.get("face_deadband", 16))

        # Music customization
        music_mode = payload.get("music_mode", "auto")
        selected_track_id = payload.get("selected_track_id", "none")
        if music_mode == "off" or selected_track_id == "none":
            config["music"]["enabled"] = False
        else:
            config["music"]["enabled"] = True
            config["music"]["level_db"] = float(payload.get("music_level_db", -22.0))
            
        # Lead-in margin (pre-roll context in seconds)
        clip_margin = float(payload.get("clip_margin", 5.0))
        config["clip"]["margin_sec"] = clip_margin
            
        # 1. Video Hashing & Cache (5% - 15%)
        studio_state["stage"] = "Validating cache & extracting audio"
        studio_state["progress"] = 10
        log_event(f"Starting pipeline for '{v_path.name}'...")
        
        cache_mgr = CacheManager(str(BASE_DIR / config.get("general", {}).get("cache_dir", "cache")))
        t_hash = time.perf_counter()
        v_hash = compute_file_hash(str(v_path))
        cache_dir = cache_mgr.get_cache_dir(v_hash)
        log_event(f"[TIMING] Hash: {time.perf_counter() - t_hash:.2f}s | Video Hash: {v_hash[:16]} (Cache: {cache_dir.name})")
        _check_cancelled()
        
        # 2. Transcription (15% - 30%)
        studio_state["stage"] = "Transcribing with GPU speech recognition"
        studio_state["progress"] = 20
        log_event("Transcribing speech with word-level timestamps...")
        t_transcribe = time.perf_counter()
        transcript = transcribe_video(str(v_path), cache_dir, config)
        log_event(f"[TIMING] Transcribe: {time.perf_counter() - t_transcribe:.2f}s ({len(transcript)} segments).")
        _check_cancelled()
        
        # 3. Audio Energy & Features (30% - 40%)
        studio_state["stage"] = "Analyzing acoustic signals & emotional energy"
        studio_state["progress"] = 35
        log_event("Analyzing RMS volume, speech tempo, and pitch variance...")
        wav_path = cache_dir / "audio_16k.wav"
        t_audio_feat = time.perf_counter()
        features = compute_audio_features(str(wav_path), transcript, cache_dir)
        log_event(f"[TIMING] Audio features: {time.perf_counter() - t_audio_feat:.2f}s")
        _check_cancelled()
        
        # Check if shuffle/new clips requested or previous clips exist
        is_shuffle = bool(payload.get("shuffle", False))
        config["shuffle"] = is_shuffle
        
        out_dir = BASE_DIR / config.get("general", {}).get("output_dir", "out") / v_path.stem
        out_dir.mkdir(parents=True, exist_ok=True)

        excluded_intervals = []
        next_clip_offset = 0

        # Scan existing rendered manifests in output folder
        existing_manifests = list(out_dir.glob("short_*_manifest.json"))
        if existing_manifests:
            for mf in existing_manifests:
                try:
                    with open(mf, "r", encoding="utf-8") as f:
                        m_data = json.load(f)
                        s_start = float(m_data.get("source_start", 0.0))
                        s_end = float(m_data.get("source_end", 0.0))
                        if s_end > s_start:
                            excluded_intervals.append({"start": s_start, "end": s_end})
                except Exception:
                    pass
            # Find the highest existing short number (e.g. short_05 -> 5)
            existing_indices = []
            for mf in existing_manifests:
                try:
                    num_str = mf.stem.replace("short_", "").replace("_manifest", "")
                    existing_indices.append(int(num_str))
                except Exception:
                    pass
            if existing_indices:
                next_clip_offset = max(existing_indices)

        if is_shuffle:
            log_event(f"🎲 Shuffle mode active: Found {len(excluded_intervals)} existing clips. Generating fresh, non-repeated clips (starting at #{next_clip_offset + 1})...")
            # Invalidate cached ranked.json so fresh selection runs
            (cache_dir / "ranked.json").unlink(missing_ok=True)
        else:
            # If not shuffle mode, only invalidate if clip count differs
            ranked_cached = cache_dir / "ranked.json"
            if ranked_cached.exists():
                try:
                    with open(ranked_cached, "r", encoding="utf-8") as rf:
                        cached_data = json.load(rf)
                        if isinstance(cached_data, list) and len(cached_data) != n_clips:
                            ranked_cached.unlink(missing_ok=True)
                except Exception:
                    pass

        # 4. Multimodal Selection & Viral Hook Scoring (40% - 50%)
        studio_state["stage"] = "AI Semantic & Viral Moment Detection"
        studio_state["progress"] = 45
        if config.get("engine_architecture") in ("wayin_2_0", "wayin"):
            log_event("[openClip 2.0 (Beta)] Running Wayin.ai Hierarchical Funnel (Hook-First 1-3s Saliency + Gemini Reasoning)...")
        else:
            log_event("[openClip Standard] Scanning dialogue for curiosity hooks, comedy banter, and punchlines...")
        
        t_select = time.perf_counter()
        ranked_clips = select_and_rank_clips(
            transcript,
            features,
            config,
            cache_dir,
            excluded_intervals=excluded_intervals if is_shuffle else None
        )
        log_event(f"[TIMING] Selection: {time.perf_counter() - t_select:.2f}s ({len(ranked_clips)} clips)")
        studio_state["candidates"] = [
            {
                "index": i + 1,
                "title": c["suggested_title"],
                "start": c["start"],
                "end": c["end"],
                "duration": c["duration"],
                "score": c["score_total"],
                "mood": c["mood"]["primary_mood"],
                "text": c["text"][:160] + "..."
            }
            for i, c in enumerate(ranked_clips)
        ]
        log_event(f"Identified top {len(ranked_clips)} viral moments.")
        _check_cancelled()
        
        # 5. Video Rendering & Compositing (50% - 95%)
        excluded_music = []
        # If user picked a specific OST
        selected_track_id = payload.get("selected_track_id")
        
        total_clips = len(ranked_clips)
        start_index = (next_clip_offset + 1) if is_shuffle else 1
        log_event(f"Starting hardware-accelerated concurrent render of {total_clips} shorts (#{start_index} to #{start_index + total_clips - 1}) with {render_workers} workers...")
        
        # Prepare render tasks
        # Extract full transcript words so pre-roll margin can display words if present
        all_transcript_words = []
        for seg in transcript:
            all_transcript_words.extend(seg.get("words", []))

        render_jobs = []
        for i, clip_meta in enumerate(ranked_clips):
            job_idx = start_index + i
            c_meta = dict(clip_meta)
            c_meta["all_transcript_words"] = all_transcript_words
            c_meta["margin_sec"] = clip_margin
            if selected_track_id:
                c_meta["custom_track_id"] = selected_track_id
            render_jobs.append((job_idx, c_meta))
            
        completed_count = 0
        
        def render_worker(job):
            _check_cancelled()
            idx, c_meta = job
            log_event(f"[Worker] Launching render for Short #{idx}: '{c_meta['suggested_title']}' ({c_meta['duration']}s)...")
            manifest = render_short_clip(str(v_path), c_meta, idx, out_dir, config, excluded_music, cancel_event=pipeline_cancel_event)
            return idx, c_meta, manifest

        with concurrent.futures.ThreadPoolExecutor(max_workers=render_workers) as executor:
            future_to_job = {executor.submit(render_worker, job): job for job in render_jobs}
            for future in concurrent.futures.as_completed(future_to_job):
                _check_cancelled()
                idx, c_meta, manifest = future.result()
                completed_count += 1
                
                # Register completed clip in studio state
                clip_file = f"short_{idx:02d}.mp4"
                studio_state["completed_clips"].append({
                    "clip_id": f"short_{idx:02d}",
                    "title": c_meta["suggested_title"],
                    "duration": c_meta["duration"],
                    "score": c_meta["score_total"],
                    "time_range": f"{c_meta['start']:.1f}s - {c_meta['end']:.1f}s",
                    "mp4_url": f"/api/videos/{v_path.stem}/{clip_file}",
                    "srt_url": f"/api/videos/{v_path.stem}/short_{idx:02d}.srt",
                    "text": c_meta["text"],
                    "mood": c_meta["mood"]["primary_mood"]
                })
                # Keep clips ordered 1 -> 5 in preview UI
                studio_state["completed_clips"].sort(key=lambda x: x["clip_id"])
                
                pct = 50 + int(45 * completed_count / total_clips)
                studio_state["progress"] = pct
                studio_state["stage"] = f"Rendered {completed_count}/{total_clips} shorts ({pct}%)"
                log_event(f"Successfully finished Short #{idx} (1080x1920 @ 30fps) - {completed_count}/{total_clips} ready.")
            
        studio_state["stage"] = "All shorts rendered successfully!"
        studio_state["progress"] = 100
        studio_state["status"] = "completed"
        log_event(f"Production finished! All {len(ranked_clips)} shorts are ready for preview.")
        
    except InterruptedError:
        studio_state["status"] = "cancelled"
        studio_state["error_message"] = None
        studio_state["stage"] = "Stopped by user"
        log_event("Clipping process stopped by user.")

    except Exception as e:
        import traceback
        traceback.print_exc()
        studio_state["status"] = "error"
        studio_state["error_message"] = str(e)
        studio_state["stage"] = f"Error: {e}"
        log_event(f"Error during production: {e}")

@app.post("/api/generate")
async def start_generation(payload: Dict[str, Any], background_tasks: BackgroundTasks):
    if studio_state["status"] == "processing":
        raise HTTPException(status_code=400, detail="A clipping generation task is already in progress.")
        
    pipeline_cancel_event.clear()
    studio_state["status"] = "processing"
    studio_state["logs"] = []
    studio_state["candidates"] = []
    studio_state["completed_clips"] = []
    log_event("Received generation request from Studio UI...")
    
    thread = threading.Thread(target=run_pipeline_thread, args=(payload,), daemon=True)
    thread.start()
    
    return {"success": True, "message": "Generation started"}

@app.post("/api/stop")
async def stop_generation():
    if studio_state["status"] != "processing":
        return {"success": False, "message": "No clipping process is currently running."}
    pipeline_cancel_event.set()
    studio_state["stage"] = "Stopping clipping process..."
    log_event("Stop requested by user. Terminating active tasks...")
    return {"success": True, "message": "Stop signal sent"}

@app.api_route("/api/videos/{video_name}/{filename}", methods=["GET", "HEAD"])
async def stream_output_video(video_name: str, filename: str):
    import urllib.parse
    decoded_name = urllib.parse.unquote(video_name)
    file_path = BASE_DIR / "out" / decoded_name / filename
    if not file_path.exists():
        file_path = BASE_DIR / "out" / video_name / filename
    if not file_path.exists():
        # Fallback to brave-bell output directory
        file_path = BASE_DIR.parent / "output" / filename
    if not file_path.exists():
        raise HTTPException(status_code=404, detail="Video file not found")
        
    media_type = "video/mp4" if filename.endswith(".mp4") else "text/plain"
    return FileResponse(file_path, media_type=media_type)

@app.get("/api/gallery")
async def get_rendered_gallery():
    """
    Returns hierarchical folder-based structure of all rendered video projects and their shorts.
    """
    import urllib.parse
    out_dir = BASE_DIR / "out"
    projects = []
    
    if out_dir.exists():
        for p in sorted(out_dir.iterdir(), key=lambda d: d.stat().st_mtime if d.is_dir() else 0, reverse=True):
            if not p.is_dir() or p.name.startswith("."):
                continue
                
            mp4_files = sorted(list(p.glob("short_*.mp4")), key=lambda f: f.name)
            if not mp4_files:
                continue
                
            # Clean display name
            display_name = (
                p.name
                .replace("vidssave.com _", "")
                .replace("_ Grilling with Castillo 720P", " (Castillo Interview)")
                .replace("(1080p, en)", "")
                .strip()
            )
            
            clips = []
            for idx, mp4_file in enumerate(mp4_files, 1):
                base_name = mp4_file.stem
                manifest_file = p / f"{base_name}_manifest.json"
                desc_file = p / f"{base_name}_description.txt"
                
                manifest_data = {}
                if manifest_file.exists():
                    try:
                        with open(manifest_file, "r", encoding="utf-8") as mf:
                            manifest_data = json.load(mf)
                    except Exception:
                        pass
                        
                desc_text = ""
                if desc_file.exists():
                    try:
                        with open(desc_file, "r", encoding="utf-8") as df:
                            desc_text = df.read()
                    except Exception:
                        pass
                        
                title = manifest_data.get("title", f"Short #{idx}")
                dur = round(float(manifest_data.get("duration", 60.0)), 1)
                t_start = manifest_data.get("source_start", 0.0)
                t_end = manifest_data.get("source_end", dur)
                music = manifest_data.get("music_track", "Carefree (CC-BY)")
                score = manifest_data.get("scores", {}).get("total", 96.0)
                
                encoded_folder = urllib.parse.quote(p.name)
                clips.append({
                    "id": idx,
                    "clip_id": base_name,
                    "title": title,
                    "duration": dur,
                    "time_range": f"{t_start:.1f}s - {t_end:.1f}s ({dur}s)",
                    "music": music,
                    "score": f"{score:.1f} / 100",
                    "file": f"/api/videos/{encoded_folder}/{mp4_file.name}",
                    "srt": f"/api/videos/{encoded_folder}/{base_name}.srt",
                    "description": desc_text or f"Highlights from {display_name}",
                    "excerpt": (desc_text.splitlines()[0] if desc_text else title).strip()
                })
                
            projects.append({
                "folder_name": p.name,
                "display_name": display_name,
                "clip_count": len(clips),
                "clips": clips
            })
            
    return {"projects": projects}

@app.post("/api/upload-video")
async def upload_source_video(file: UploadFile = File(...)):
    """
    Handles upload of source videos (.mp4, .mkv, .mov, .webm) into local workspace uploads directory.
    """
    allowed_exts = {".mp4", ".mkv", ".mov", ".webm", ".avi", ".m4v"}
    ext = Path(file.filename).suffix.lower()
    if ext not in allowed_exts:
        raise HTTPException(status_code=400, detail=f"Unsupported format {ext}. Allowed: {', '.join(allowed_exts)}")
        
    uploads_dir = BASE_DIR / "uploads"
    uploads_dir.mkdir(parents=True, exist_ok=True)
    
    clean_filename = Path(file.filename).name
    dest_path = uploads_dir / clean_filename
    
    total_bytes = 0
    with open(dest_path, "wb") as f:
        while chunk := await file.read(1024 * 1024):
            f.write(chunk)
            total_bytes += len(chunk)
            
    size_mb = round(total_bytes / (1024 * 1024), 2)
    log_event(f"Uploaded source video: {clean_filename} ({size_mb} MB) -> {dest_path}")
    
    return {
        "success": True,
        "filename": clean_filename,
        "path": str(dest_path.resolve()),
        "size_mb": size_mb
    }

@app.get("/api/local-videos")
async def list_local_videos():
    """
    Scans uploads and common local directories for ready-to-clip .mp4 and .mkv videos.
    """
    found = []
    seen_paths = set()
    
    scan_dirs = [
        ("Uploads", BASE_DIR / "uploads"),
        ("Downloads", Path.home() / "Downloads"),
        ("Movies", Path.home() / "Movies"),
        ("Videos", Path.home() / "Videos"),
        ("Desktop", Path.home() / "Desktop")
    ]
    
    for label, folder in scan_dirs:
        if not folder.exists():
            continue
        try:
            for item in folder.glob("*.*"):
                if item.is_file() and item.suffix.lower() in [".mp4", ".mkv", ".mov"]:
                    full_p = str(item.resolve())
                    if full_p not in seen_paths and item.stat().st_size > 1024 * 1024:
                        seen_paths.add(full_p)
                        size_mb = round(item.stat().st_size / (1024 * 1024), 1)
                        found.append({
                            "name": item.name,
                            "path": full_p,
                            "size_mb": size_mb,
                            "source": label
                        })
        except Exception:
            pass
            
    return {"videos": found[:20]}

@app.api_route("/api/music/{filename}", methods=["GET", "HEAD"])
async def stream_music_track(filename: str):
    track_path = BASE_DIR / "music_library" / "tracks" / filename
    if not track_path.exists():
        raise HTTPException(status_code=404, detail="Track not found")
    return FileResponse(track_path, media_type="audio/mpeg")

@app.api_route("/api/source-video-stream", methods=["GET", "HEAD"])
async def stream_source_video(path: str):
    """Streams a source video file (supporting range requests via FileResponse) for UI preview playback."""
    if not path or not path.strip():
        raise HTTPException(status_code=400, detail="Path parameter is required")
    v_path = Path(path.strip().strip('"').strip("'")).expanduser().resolve()
    if not v_path.exists():
        cand = (BASE_DIR / "uploads" / v_path.name).resolve()
        if cand.exists():
            v_path = cand
    if not v_path.exists():
        raise HTTPException(status_code=404, detail="Source video file not found")
    media_type = "video/mp4" if v_path.suffix.lower() == ".mp4" else "video/webm"
    return FileResponse(v_path, media_type=media_type)

@app.get("/api/video/frame")
async def get_video_frame(path: str, timestamp: float = 2.0):
    """Extracts a single frame from the video as JPEG for previewing and manual crop area selection."""
    if not path or not path.strip():
        raise HTTPException(status_code=400, detail="Video path parameter is required")
        
    raw_path_str = path.strip().strip('"').strip("'")
    v_path = Path(raw_path_str)
    
    # Try various resolution strategies
    if not v_path.exists():
        # Try relative to BASE_DIR
        candidate1 = (BASE_DIR / raw_path_str).resolve()
        if candidate1.exists():
            v_path = candidate1
        else:
            # Try searching inside uploads/
            candidate2 = (BASE_DIR / "uploads" / Path(raw_path_str).name).resolve()
            if candidate2.exists():
                v_path = candidate2
            else:
                # Try matching without exact special characters
                cleaned_name = "".join(c for c in Path(raw_path_str).name if c.isalnum() or c in " ._-")
                match_found = None
                for uf in (BASE_DIR / "uploads").glob("*.*"):
                    uf_clean = "".join(c for c in uf.name if c.isalnum() or c in " ._-")
                    if cleaned_name and cleaned_name in uf_clean:
                        match_found = uf.resolve()
                        break
                if match_found:
                    v_path = match_found
                else:
                    raise HTTPException(status_code=404, detail=f"Video file not found: {raw_path_str}")

    cap = cv2.VideoCapture(str(v_path))
    ret, frame = False, None
    duration_sec = 0.0
    if cap.isOpened():
        fps = cap.get(cv2.CAP_PROP_FPS) or 25.0
        total_frames = cap.get(cv2.CAP_PROP_FRAME_COUNT) or 0
        if fps > 0 and total_frames > 0:
            duration_sec = round(float(total_frames / fps), 1)
        frame_idx = max(0, int(timestamp * fps))
        cap.set(cv2.CAP_PROP_POS_FRAMES, frame_idx)
        ret, frame = cap.read()
        if not ret:
            # Fallback to reading first available frame
            cap.set(cv2.CAP_PROP_POS_FRAMES, 0)
            ret, frame = cap.read()
        cap.release()

    # If cv2 fails (e.g. Unicode path or unusual container format), fallback to ffmpeg pipe
    if not ret or frame is None:
        try:
            cmd = [
                "ffmpeg", "-y",
                "-ss", str(max(0.0, timestamp)),
                "-i", str(v_path),
                "-vframes", "1",
                "-f", "image2pipe",
                "-vcodec", "mjpeg",
                "-"
            ]
            proc = subprocess.run(cmd, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, timeout=10)
            if proc.returncode == 0 and len(proc.stdout) > 0:
                frame = cv2.imdecode(np.frombuffer(proc.stdout, np.uint8), cv2.IMREAD_COLOR)
                if frame is not None:
                    ret = True
        except Exception as e:
            pass
    
    if not ret or frame is None:
        raise HTTPException(status_code=500, detail="Could not extract video frame")
        
    h, w = frame.shape[:2]
    # Check if face can be auto-detected to return suggested box
    cascade_path = BASE_DIR / "assets" / "haarcascade_frontalface_default.xml"
    detected_box = None
    if cascade_path.exists():
        face_cascade = cv2.CascadeClassifier(str(cascade_path.resolve()))
        scale = 960.0 / float(w)
        detect_h = int(h * scale)
        small = cv2.resize(frame, (960, detect_h), interpolation=cv2.INTER_LINEAR)
        gray = cv2.equalizeHist(cv2.cvtColor(small, cv2.COLOR_BGR2GRAY))
        faces = face_cascade.detectMultiScale(gray, 1.10, 4, minSize=(20, 20))
        if len(faces) > 0:
            faces = sorted(faces, key=lambda b: b[2] * b[3], reverse=True)
            bx, by, bw, bh = faces[0]
            bx, by, bw, bh = bx / scale, by / scale, bw / scale, bh / scale
            fcx, fcy = bx + bw / 2.0, by + bh / 2.0
            cam_w = int(max(bw * 3.2, w * 0.28))
            cam_h = int(cam_w * 0.65)
            cx1 = max(0, min(w - cam_w, int(fcx - cam_w / 2.0)))
            cy1 = max(0, min(h - cam_h, int(fcy - cam_h * 0.48)))
            detected_box = [cx1, cy1, cam_w, cam_h]
            
    success, buffer = cv2.imencode(".jpg", frame, [cv2.IMWRITE_JPEG_QUALITY, 85])
    if not success:
        raise HTTPException(status_code=500, detail="Encoding frame failed")
        
    return Response(
        content=buffer.tobytes(),
        media_type="image/jpeg",
        headers={
            "X-Video-Width": str(w),
            "X-Video-Height": str(h),
            "X-Video-Duration": str(duration_sec),
            "X-Detected-Cam-Box": json.dumps(detected_box) if detected_box else "null"
        }
    )

@app.get("/api/effects/catalog")
async def get_effects_catalog():
    """Return available VFX, SFX, and mood preset definitions."""
    from .effects_engine import EFFECT_CATALOG
    from .effects_planner import EVENT_PRESETS
    from .sfx import get_sfx_catalog
    return {
        "vfx": EFFECT_CATALOG,
        "sfx": get_sfx_catalog(BASE_DIR),
        "presets": list(EVENT_PRESETS.keys()),
    }


@app.api_route("/api/sfx/{filename}", methods=["GET", "HEAD"])
async def stream_sfx_clip(filename: str):
    """Stream procedural CC0 SFX WAVs for UI preview."""
    from .sfx import ensure_sfx_library
    sfx_dir = ensure_sfx_library(BASE_DIR)
    safe_name = Path(filename).name
    sfx_path = sfx_dir / safe_name
    if not sfx_path.exists():
        raise HTTPException(status_code=404, detail="SFX file not found")
    return FileResponse(sfx_path, media_type="audio/wav")


def _build_sample_preview_frame() -> np.ndarray:
    """Create a synthetic 640x360 studio + facecam sample frame when no video is loaded."""
    frame = np.zeros((360, 640, 3), dtype=np.uint8)
    for y in range(360):
        frame[y, :, 0] = int(35 + 35 * (y / 360.0))
        frame[y, :, 1] = int(28 + 22 * (y / 360.0))
        frame[y, :, 2] = int(42 + 48 * (y / 360.0))
    # Simulated gameplay grid
    for x in range(0, 640, 40):
        cv2.line(frame, (x, 0), (x, 360), (60, 55, 75), 1)
    for y in range(0, 360, 40):
        cv2.line(frame, (0, y), (640, y), (60, 55, 75), 1)
    # Simulated facecam box (top-right)
    cv2.rectangle(frame, (40, 40), (260, 220), (45, 50, 62), -1)
    cv2.circle(frame, (150, 118), 42, (175, 195, 225), -1)
    cv2.circle(frame, (135, 110), 6, (30, 30, 35), -1)
    cv2.circle(frame, (165, 110), 6, (30, 30, 35), -1)
    cv2.ellipse(frame, (150, 132), (16, 8), 0, 0, 180, (40, 40, 55), 2)
    cv2.ellipse(frame, (150, 200), (55, 32), 0, 180, 360, (95, 110, 145), -1)
    cv2.putText(frame, "FACECAM", (52, 64), cv2.FONT_HERSHEY_SIMPLEX, 0.5, (0, 212, 255), 1)
    return frame


@app.post("/api/effects/preview")
async def preview_effect_frame(payload: Dict[str, Any]):
    """Render a live JPEG preview of a VFX on the user's video/facecam or a sample frame."""
    from .effects_engine import render_effect_sample_preview

    effect_id = str(payload.get("effect_id") or "zoom_in")
    target_scope = str(payload.get("target_scope") or "facecam")
    intensity = float(payload.get("intensity", 0.85))
    timestamp = float(payload.get("timestamp", 5.0))
    raw_path = str(payload.get("video_path") or "").strip().strip('"').strip("'")
    raw_cam_box = payload.get("cam_box")

    frame = None
    cam_box = None
    if isinstance(raw_cam_box, list) and len(raw_cam_box) == 4:
        cam_box = tuple(int(v) for v in raw_cam_box)

    if raw_path:
        v_path = Path(raw_path)
        if not v_path.exists():
            cand = (BASE_DIR / "uploads" / v_path.name).resolve()
            if cand.exists():
                v_path = cand
        if v_path.exists():
            cap = cv2.VideoCapture(str(v_path))
            if cap.isOpened():
                fps = cap.get(cv2.CAP_PROP_FPS) or 30.0
                cap.set(cv2.CAP_PROP_POS_FRAMES, max(0, int(timestamp * fps)))
                ret, f = cap.read()
                if ret and f is not None:
                    frame = f
                cap.release()

    if frame is None:
        frame = _build_sample_preview_frame()
        if cam_box is None:
            cam_box = (40, 40, 220, 180)
    elif cam_box is None and target_scope == "facecam":
        h, w = frame.shape[:2]
        cam_box = (int(w * 0.25), int(h * 0.15), int(w * 0.5), int(h * 0.55))

    rendered, face_detected = render_effect_sample_preview(
        frame,
        effect_id=effect_id,
        target_scope=target_scope,
        cam_box=cam_box,
        intensity=intensity,
        progress=float(payload.get("progress", 0.45)),
        frame_idx=int(payload.get("frame_idx", 12)),
    )
    # Resize for fast UI preview
    rh, rw = rendered.shape[:2]
    if rw > 720:
        scale = 720.0 / rw
        rendered = cv2.resize(rendered, (720, int(rh * scale)), interpolation=cv2.INTER_AREA)

    ok, buf = cv2.imencode(".jpg", rendered, [cv2.IMWRITE_JPEG_QUALITY, 86])
    if not ok:
        raise HTTPException(status_code=500, detail="Failed to encode effect preview")
    return Response(
        content=buf.tobytes(),
        media_type="image/jpeg",
        headers={"X-Face-Detected": "true" if face_detected else "false"},
    )


@app.post("/api/effects/preview-sequence")
async def preview_effect_sequence(payload: Dict[str, Any]):
    """Render an 8-frame animated preview sequence (or live webcam+gameplay composite) as base64 JPEGs."""
    import base64
    from .effects_engine import render_effect_sample_preview

    effect_id = str(payload.get("effect_id") or "zoom_in")
    target_scope = str(payload.get("target_scope") or "facecam")
    intensity = float(payload.get("intensity", 0.85))
    timestamp = float(payload.get("timestamp", 5.0))
    raw_path = str(payload.get("video_path") or "").strip().strip('"').strip("'")
    raw_cam_box = payload.get("cam_box")
    webcam_b64 = payload.get("webcam_data_url")

    frame = None
    cam_box = tuple(int(v) for v in raw_cam_box) if isinstance(raw_cam_box, list) and len(raw_cam_box) == 4 else None

    if webcam_b64 and isinstance(webcam_b64, str) and "," in webcam_b64:
        try:
            raw_bytes = base64.b64decode(webcam_b64.split(",", 1)[1])
            arr = np.frombuffer(raw_bytes, dtype=np.uint8)
            wb_img = cv2.imdecode(arr, cv2.IMREAD_COLOR)
            if wb_img is not None:
                # Build a 640x360 gameplay+webcam composite with live webcam on top-left
                base = _build_sample_preview_frame()
                wb_resized = cv2.resize(wb_img, (220, 180), interpolation=cv2.INTER_AREA)
                base[40:220, 40:260] = wb_resized
                frame = base
                cam_box = (40, 40, 220, 180)
        except Exception:
            frame = None

    if frame is None and raw_path:
        v_path = Path(raw_path)
        if not v_path.exists():
            cand = (BASE_DIR / "uploads" / v_path.name).resolve()
            if cand.exists():
                v_path = cand
        if v_path.exists():
            cap = cv2.VideoCapture(str(v_path))
            if cap.isOpened():
                fps = cap.get(cv2.CAP_PROP_FPS) or 30.0
                cap.set(cv2.CAP_PROP_POS_FRAMES, max(0, int(timestamp * fps)))
                ret, f = cap.read()
                if ret and f is not None:
                    frame = f
                cap.release()

    if frame is None:
        frame = _build_sample_preview_frame()
        if cam_box is None:
            cam_box = (40, 40, 220, 180)
    elif cam_box is None and target_scope == "facecam":
        h, w = frame.shape[:2]
        cam_box = (int(w * 0.25), int(h * 0.15), int(w * 0.5), int(h * 0.55))

    frames_out: List[str] = []
    face_detected_any = False
    num_steps = 8
    for i in range(num_steps):
        prog = i / float(num_steps - 1)
        rendered, fdet = render_effect_sample_preview(
            frame,
            effect_id=effect_id,
            target_scope=target_scope,
            cam_box=cam_box,
            intensity=intensity,
            progress=prog,
            frame_idx=i * 3,
        )
        if fdet:
            face_detected_any = True
        rh, rw = rendered.shape[:2]
        if rw > 640:
            rendered = cv2.resize(rendered, (640, int(rh * (640.0 / rw))), interpolation=cv2.INTER_AREA)
        ok, buf = cv2.imencode(".jpg", rendered, [cv2.IMWRITE_JPEG_QUALITY, 80])
        if ok:
            frames_out.append("data:image/jpeg;base64," + base64.b64encode(buf.tobytes()).decode("ascii"))

    return {"frames": frames_out, "face_detected": face_detected_any}


@app.post("/api/youtube/prepare")
async def prepare_youtube_short(payload: Dict[str, Any]):
    """Prepares YouTube Shorts metadata ready for API upload."""
    title = payload.get("title", "Viral Podcast Short")[:100]
    desc = payload.get("description", "")
    tags = payload.get("tags", ["shorts", "podcast", "viral", "interview"])
    
    formatted_desc = f"{desc}\n\n#shorts #podcast #interview #viral\n\nAutomated by Clipper Studio"
    
    return {
        "status": "ready_for_upload",
        "snippet": {
            "title": f"{title} #shorts",
            "description": formatted_desc,
            "tags": tags,
            "categoryId": "24" # Entertainment
        },
        "status_setting": {
            "privacyStatus": "public",
            "selfDeclaredMadeForKids": False
        },
        "message": "Metadata formatted for YouTube Data API v3 Shorts upload."
    }

def start_server(port: int = 8080):
    # On Windows Python 3.8+, suppress benign connection reset noise (WinError 10054)
    if sys.platform == "win32":
        try:
            asyncio.set_event_loop_policy(asyncio.WindowsSelectorEventLoopPolicy())
        except Exception:
            pass
    print(f"Starting Clipper Studio on http://localhost:{port}...")
    uvicorn.run(app, host="0.0.0.0", port=port, log_level="warning")

if __name__ == "__main__":
    start_server(8080)
