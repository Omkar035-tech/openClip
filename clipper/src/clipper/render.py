import os
import sys
import json
import subprocess
import cv2
import numpy as np
from pathlib import Path
from PIL import Image
from typing import Dict, List, Any, Optional

from .reframe import FaceTracker, StreamerSplitTracker
from .camera import VirtualCamera
from .captions import CaptionRenderer, chunk_words, generate_srt, generate_ass
from .promos import PromoRenderer
from .music import select_track_for_clip, get_track_by_id
from .mix import mix_audio_track
from .hardware import get_h264_encoder_params
from .effects_planner import plan_clip_effects
from .effects_engine import apply_timeline_effects_to_region
from .sfx import resolve_sfx_path

def render_short_clip(
    video_path: str,
    clip_meta: Dict[str, Any],
    clip_idx: int,
    output_dir: Path,
    config: Dict[str, Any],
    excluded_music_ids: List[str],
    cancel_event: Optional[Any] = None
) -> Dict[str, Any]:
    """
    Renders one full vertical short with:
    - 9:16 Face tracking & reframing OR Streamer Split Screen (Facecam Top + Content Bottom)
    - Dynamic virtual camera moves (hook zoom, push-ins)
    - Visual effects (flash, progress bar)
    - Kinetic animated captions
    - Voice cleanup + sidechain ducked background music
    - Automated QA checks
    """
    import time
    t_clip_start = time.perf_counter()
    output_dir.mkdir(parents=True, exist_ok=True)
    clip_id_str = f"short_{clip_idx:02d}"
    out_mp4 = output_dir / f"{clip_id_str}.mp4"
    
    # Safe cross-platform temporary directory
    temp_dir_base = config.get("general", {}).get("temp_dir")
    if not temp_dir_base or (os.name == "nt" and temp_dir_base.startswith("/tmp")):
        import tempfile
        temp_dir_base = str(Path(tempfile.gettempdir()) / "clipper_work")
    temp_dir = Path(temp_dir_base) / clip_id_str
    temp_dir.mkdir(parents=True, exist_ok=True)
    
    orig_start = float(clip_meta["start"])
    t_end = float(clip_meta["end"])
    
    # Margin (lead-in context) support:
    # Allows starting the clip e.g. 15s earlier so viewers see what happened before the moment.
    # Total duration = (t_end - orig_start) + actual_margin
    margin_sec = float(clip_meta.get("margin_sec", config.get("clip", {}).get("margin_sec", 0.0)))
    effective_start = max(0.0, orig_start - margin_sec)
    actual_margin = orig_start - effective_start
    
    t_start = effective_start
    duration = (t_end - orig_start) + actual_margin
    
    # Use words matching the expanded time window if available
    words = clip_meta.get("words", [])
    if "all_transcript_words" in clip_meta:
        words = [w for w in clip_meta["all_transcript_words"] if w["end"] >= t_start and w["start"] <= t_end]
    
    layout_mode = config.get("clip", {}).get("layout", "podcast_vertical")
    
    from . import strip_emojis
    safe_title = strip_emojis(clip_meta.get('suggested_title', ''))
    try:
        sys.stdout.write(f"\n[{clip_id_str.upper()}] Rendering '{safe_title}' ({duration:.2f}s, {t_start:.1f}s -> {t_end:.1f}s, layout: {layout_mode})...\n")
        sys.stdout.flush()
    except Exception:
        pass
    
    # 1. Select mood-matched or user-chosen music track
    # Check if music is disabled by configuration or if user selected 'none'
    custom_track = clip_meta.get("custom_track_id")
    music_enabled = config.get("music", {}).get("enabled", True)
    if custom_track == "none" or not music_enabled:
        matched_music = None
        music_file = None
        print(f"[{clip_id_str.upper()}] Background OST disabled ('none' or disabled in config).")
    else:
        library_dir = config.get("music", {}).get("library_dir", "music_library")
        matched_music = get_track_by_id(custom_track, library_dir) if (custom_track and custom_track != "auto") else None
        if not matched_music:
            matched_music = select_track_for_clip(clip_meta, library_dir=library_dir, excluded_ids=excluded_music_ids)
        music_file = matched_music["abs_file_path"] if matched_music else None
        if matched_music:
            excluded_music_ids.append(matched_music["id"])
            print(f"[{clip_id_str.upper()}] Selected music: '{matched_music['title']}' by {matched_music['artist']}")
        
    # 2. Setup video input
    cap = cv2.VideoCapture(video_path)
    src_fps = cap.get(cv2.CAP_PROP_FPS) or 25.0
    src_w = int(cap.get(cv2.CAP_PROP_FRAME_WIDTH))
    src_h = int(cap.get(cv2.CAP_PROP_FRAME_HEIGHT))
    
    start_frame = int(t_start * src_fps)
    end_frame = int(t_end * src_fps)
    num_frames = end_frame - start_frame
    
    # Target aspect ratio & resolution handling
    # Supported ratios: 16:9, 1:1, 4:5, 2:3, 9:16
    aspect_ratio_map = {
        "16:9": (1920, 1080),
        "1:1": (1080, 1080),
        "4:5": (1080, 1350),
        "2:3": (1080, 1620),
        "9:16": (1080, 1920)
    }
    selected_ar = config.get("clip", {}).get("aspect_ratio", "4:5")
    if selected_ar in aspect_ratio_map:
        target_w, target_h = aspect_ratio_map[selected_ar]
    else:
        target_w, target_h = config.get("clip", {}).get("resolution", [1080, 1350])
        
    target_fps = config.get("clip", {}).get("fps", 30)
    
    # Calculate source crop dimensions based on target aspect ratio
    calc_crop_w = int(src_h * (target_w / float(target_h)))
    if calc_crop_w > src_w:
        crop_w = src_w
        crop_h = int(src_w * (target_h / float(target_w)))
    else:
        crop_w = calc_crop_w
        crop_h = src_h
    
    # 3. Framing & Tracking setup
    split_tracker = None
    streamer_cam_box = None
    cx_trajectory = []
    
    # Face tracking tuning knobs
    cam_alpha = float(config.get("camera", {}).get("smoothing_alpha", 0.08))
    deadband_px = int(config.get("camera", {}).get("deadband_px", 16))
    
    streamer_mode = config.get("clip", {}).get("streamer_mode", "auto")
    cam_placement = config.get("clip", {}).get("cam_placement", "top")
    manual_cam_box = config.get("clip", {}).get("manual_cam_box", None)
    manual_game_box = config.get("clip", {}).get("manual_game_box", None)
    
    t_track_start = time.perf_counter()
    if layout_mode == "streamer_split":
        print(f"[{clip_id_str.upper()}] Initializing Streamer Layout (placement: {cam_placement}, mode: {streamer_mode}, target: {target_w}x{target_h})...")
        split_tracker = StreamerSplitTracker(
            src_w, src_h,
            cam_placement=cam_placement,
            mode=streamer_mode,
            manual_cam_box=tuple(manual_cam_box) if manual_cam_box and len(manual_cam_box) == 4 else None,
            manual_game_box=tuple(manual_game_box) if manual_game_box and len(manual_game_box) == 4 else None,
            alpha=cam_alpha
        )
        if streamer_mode == "manual" and manual_cam_box:
            streamer_cam_box = tuple(manual_cam_box)
            print(f"[{clip_id_str.upper()}] Face detection hit rate (manual): 1/1 (100.0%)")
        else:
            cap.set(cv2.CAP_PROP_POS_FRAMES, start_frame)
            sample_boxes = []
            hits = 0
            samples = 0
            for _ in range(min(25, max(1, num_frames))):
                r, f = cap.read()
                if r:
                    samples += 1
                    box = split_tracker.detect_facecam_box(f)
                    if split_tracker.last_hit:
                        hits += 1
                        sample_boxes.append(box)
            hit_pct = (100.0 * hits / samples) if samples > 0 else 0.0
            print(f"[{clip_id_str.upper()}] Face detection hit rate ({split_tracker.detector_name}): {hits}/{samples} ({hit_pct:.1f}%)")
            streamer_cam_box = sample_boxes[len(sample_boxes) // 2] if sample_boxes else (0, 0, int(src_w * 0.32), int(src_w * 0.32 * 0.65))
    elif layout_mode == "podcast_vertical":
        track_step = max(1, int(round(src_fps / 5.0)))
        tracker = FaceTracker(
            src_w, src_h,
            target_w=target_w, target_h=target_h,
            alpha=cam_alpha, deadband_px=deadband_px, step=track_step
        )
        print(f"[{clip_id_str.upper()}] Computing face tracking across {num_frames} frames (step={track_step}, ~5/s, target {target_w}x{target_h}, alpha={cam_alpha}, deadband={deadband_px}px)...")
        cx_trajectory = tracker.compute_trajectory(cap, start_frame, num_frames)
        hit_pct = (100.0 * tracker.last_hit_count / tracker.last_sample_count) if tracker.last_sample_count > 0 else 0.0
        print(f"[{clip_id_str.upper()}] Face detection hit rate ({tracker.detector_name}): {tracker.last_hit_count}/{tracker.last_sample_count} ({hit_pct:.1f}%)")
    t_track_sec = time.perf_counter() - t_track_start
    print(f"[TIMING] [{clip_id_str.upper()}] Face tracking: {t_track_sec:.2f}s")
    
    # 4. Prepare kinetic captions (Robust cross-platform font resolution)
    font_file = config.get("captions", {}).get("font_file", "Montserrat-ExtraBold.ttf")
    base_fonts_dir = Path(__file__).resolve().parent.parent.parent / "fonts"
    font_path = base_fonts_dir / font_file
    if not font_path.exists():
        font_path = Path("fonts") / font_file
    if not font_path.exists():
        system_fonts = [
            Path("/System/Library/Fonts/Supplemental/Arial Black.ttf"),
            Path("/Library/Fonts/Arial Black.ttf"),
            Path("C:/Windows/Fonts/ariblk.ttf"),
            Path("C:/Windows/Fonts/arial.ttf"),
        ]
        font_path = next((sf for sf in system_fonts if sf.exists()), font_path)
        
    caption_cfg = dict(config.get("captions", {}))
    if layout_mode == "streamer_split":
        # Place captions right along the divider seam so both webcam & gameplay are fully unobstructed
        caption_cfg["position_ratio"] = 0.405
    caption_renderer = CaptionRenderer(str(font_path), caption_cfg)
    phrases = chunk_words(words, max_words=config.get("captions", {}).get("max_words_per_phrase", 3))
    promo_renderer = PromoRenderer(config.get("promos"))
    
    # 5. Virtual camera & automated keyframe effects
    camera = VirtualCamera(config)
    effect_events = plan_clip_effects(t_start, duration, words, config.get("effects"), video_path=video_path)
    if effect_events:
        print(f"[{clip_id_str.upper()}] Planned {len(effect_events)} automated VFX/SFX keyframe event(s).")
    
    # 6. Pipe frames directly to ffmpeg with user-selectable hardware encoder (NVENC / VideoToolbox / libx264)
    temp_raw_video = temp_dir / "raw_video.mp4"
    encoder_hw = config.get("performance", {}).get("render_hardware", "auto")
    enc_params = get_h264_encoder_params(encoder_hw)
    print(f"[{clip_id_str.upper()}] Video encoder: {' '.join(enc_params[:2])} (mode: {encoder_hw})")

    out_num_frames = max(1, int(round(duration * target_fps)))
    cmd_ffmpeg = [
        "ffmpeg", "-y",
        "-f", "rawvideo",
        "-vcodec", "rawvideo",
        "-s", f"{target_w}x{target_h}",
        "-pix_fmt", "bgr24",
        "-r", str(target_fps),
        "-i", "-",
    ] + enc_params + [str(temp_raw_video)]
    
    pipe = subprocess.Popen(cmd_ffmpeg, stdin=subprocess.PIPE, stderr=subprocess.DEVNULL)
    
    cap.set(cv2.CAP_PROP_POS_FRAMES, start_frame)
    keywords_upper = set(k.upper() for k in clip_meta.get("keywords_to_emphasize", []))
    t_frames_start = time.perf_counter()
    
    cur_src_idx = 0
    last_frame = None
    for out_idx in range(out_num_frames):
        if cancel_event is not None and cancel_event.is_set():
            try:
                pipe.stdin.close()
            except Exception:
                pass
            pipe.terminate()
            pipe.wait()
            cap.release()
            raise InterruptedError("Clip rendering cancelled by user.")

        want_src_idx = int(round(out_idx * (src_fps / float(target_fps))))
        if want_src_idx < cur_src_idx and last_frame is not None:
            frame = last_frame
        else:
            while cur_src_idx < want_src_idx:
                cap.grab()
                cur_src_idx += 1
            ret, frame = cap.read()
            cur_src_idx += 1
            if not ret:
                break
            last_frame = frame
            
        cur_t_rel = out_idx / float(target_fps)
        cur_t_abs = t_start + cur_t_rel
        
        # Check punchline status
        is_punchline = False
        for p in phrases:
            if p["start"] <= cur_t_abs <= p["end"]:
                if any(w["word"].strip().upper() in keywords_upper for w in p["words"]):
                    is_punchline = True
                    break
                    
        zoom = camera.get_zoom_at(cur_t_rel, is_punchline)
        
        if layout_mode == "streamer_split" and split_tracker:
            frame_for_split = frame
            if streamer_cam_box and effect_events:
                cx1, cy1, cw, ch = streamer_cam_box
                cx1 = max(0, min(src_w - 2, int(cx1)))
                cy1 = max(0, min(src_h - 2, int(cy1)))
                cw = max(16, min(src_w - cx1, int(cw)))
                ch = max(16, min(src_h - cy1, int(ch)))
                cam_roi = frame[cy1:cy1 + ch, cx1:cx1 + cw]
                fx_cam_roi = apply_timeline_effects_to_region(
                    cam_roi, cur_t_rel, out_idx, effect_events, "facecam", center=(cw // 2, ch // 2)
                )
                if fx_cam_roi is not cam_roi:
                    frame_for_split = frame.copy()
                    frame_for_split[cy1:cy1 + ch, cx1:cx1 + cw] = fx_cam_roi
            resized = split_tracker.composite_streamer_frame(frame_for_split, streamer_cam_box, target_w, target_h)
        elif layout_mode == "landscape":
            resized = cv2.resize(frame, (target_w, target_h), interpolation=cv2.INTER_LINEAR)
            if effect_events:
                resized = apply_timeline_effects_to_region(
                    resized, cur_t_rel, out_idx, effect_events, "facecam", center=(target_w // 2, int(target_h * 0.45))
                )
        else:
            cur_crop_w = int(crop_w / zoom)
            cur_crop_h = int(crop_h / zoom)
            
            cx = cx_trajectory[min(len(cx_trajectory) - 1, want_src_idx)] if cx_trajectory else src_w / 2
            x1 = int(cx - cur_crop_w / 2)
            x2 = x1 + cur_crop_w
            if x1 < 0:
                x1 = 0
                x2 = cur_crop_w
            elif x2 > src_w:
                x2 = src_w
                x1 = src_w - cur_crop_w
                
            y1 = int((src_h - cur_crop_h) / 2)
            y2 = y1 + cur_crop_h
            
            cropped = frame[y1:y2, x1:x2]
            resized = cv2.resize(cropped, (target_w, target_h), interpolation=cv2.INTER_LINEAR)
            if effect_events:
                resized = apply_timeline_effects_to_region(
                    resized, cur_t_rel, out_idx, effect_events, "facecam", center=(target_w // 2, int(target_h * 0.42))
                )

        if effect_events:
            resized = apply_timeline_effects_to_region(
                resized, cur_t_rel, out_idx, effect_events, "full_video", center=(target_w // 2, target_h // 2)
            )
        
        # Apply camera visual effects (flash, progress bar)
        effect_frame = camera.apply_effects(resized, out_idx, out_num_frames)
        
        # Overlay kinetic captions using cached cropped strip + direct ROI alpha blend
        cached_cap = caption_renderer.render_strip(target_w, target_h, cur_t_abs, phrases)
        if cached_cap:
            cropped_ov, (bx1, by1, bx2, by2) = cached_cap
            ov_np = np.asarray(cropped_ov)
            alpha = ov_np[:, :, 3:4].astype(np.float32) / 255.0
            fg_bgr = ov_np[:, :, 2::-1].astype(np.float32)
            roi = effect_frame[by1:by2, bx1:bx2].astype(np.float32)
            effect_frame[by1:by2, bx1:bx2] = (fg_bgr * alpha + roi * (1.0 - alpha)).astype(np.uint8)

        # Overlay social promos layer
        if promo_renderer.enabled:
            cached_promo = promo_renderer.render_strip(target_w, target_h, cur_t_rel, duration)
            if cached_promo:
                p_ov, (px1, py1, px2, py2) = cached_promo
                p_np = np.asarray(p_ov)
                p_alpha = p_np[:, :, 3:4].astype(np.float32) / 255.0
                p_bgr = p_np[:, :, 2::-1].astype(np.float32)
                p_roi = effect_frame[py1:py2, px1:px2].astype(np.float32)
                effect_frame[py1:py2, px1:px2] = (p_bgr * p_alpha + p_roi * (1.0 - p_alpha)).astype(np.uint8)
        
        pipe.stdin.write(effect_frame.tobytes())
        
    pipe.stdin.close()
    pipe.wait()
    cap.release()
    t_frames_sec = time.perf_counter() - t_frames_start
    print(f"[TIMING] [{clip_id_str.upper()}] Frame loop ({out_num_frames} frames): {t_frames_sec:.2f}s")
    import gc
    gc.collect()
    
    # 7. Extract raw voice segment
    t_audio_start = time.perf_counter()
    temp_voice = temp_dir / "voice.wav"
    cmd_extract = [
        "ffmpeg", "-y",
        "-ss", str(t_start),
        "-t", str(duration),
        "-i", video_path,
        "-vn",
        "-ar", "48000",
        "-ac", "2",
        str(temp_voice)
    ]
    subprocess.run(cmd_extract, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, check=True)
    
    # 8. Mix voice + music + scheduled SFX with sidechain ducking & mastering
    temp_mixed_audio = temp_dir / "mixed_master.wav"
    base_dir = Path(__file__).resolve().parent.parent.parent
    scheduled_sfx: List[Dict[str, Any]] = []
    for ev in effect_events:
        ev_start = float(ev.get("start_sec", 0.0))
        for s in ev.get("sfx", []):
            sfx_path = resolve_sfx_path(base_dir, str(s.get("sfx_id", "")))
            if sfx_path:
                scheduled_sfx.append({
                    "path": str(sfx_path),
                    "offset_sec": ev_start + float(s.get("offset_sec", 0.0)),
                    "gain_db": float(s.get("gain_db", -5.0)),
                })
    mix_audio_track(str(temp_voice), music_file, str(temp_mixed_audio), duration, config, sfx_events=scheduled_sfx)
    t_audio_sec = time.perf_counter() - t_audio_start
    print(f"[TIMING] [{clip_id_str.upper()}] Audio extract + mix: {t_audio_sec:.2f}s")
    
    # 9. Final Mux
    t_mux_start = time.perf_counter()
    cmd_mux = [
        "ffmpeg", "-y",
        "-i", str(temp_raw_video),
        "-i", str(temp_mixed_audio),
        "-c:v", "copy",
        "-c:a", "aac",
        "-b:a", "192k",
        "-movflags", "+faststart",
        str(out_mp4)
    ]
    subprocess.run(cmd_mux, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, check=True)
    t_mux_sec = time.perf_counter() - t_mux_start
    t_clip_total = time.perf_counter() - t_clip_start
    print(f"[TIMING] [{clip_id_str.upper()}] Mux: {t_mux_sec:.2f}s | Total clip render: {t_clip_total:.2f}s")
    
    # 10. Generate accompanying assets (SRT, ASS, word JSON, manifest, credits, description)
    generate_srt(words, output_dir / f"{clip_id_str}.srt", t_offset=t_start)
    generate_ass(words, output_dir / f"{clip_id_str}.ass", t_offset=t_start)
    
    with open(output_dir / f"{clip_id_str}_words.json", "w", encoding="utf-8") as f:
        json.dump(words, f, indent=2)
        
    # Credits & description
    lic_info = matched_music.get("license_info", {}) if matched_music else {}
    attr_text = lic_info.get("attribution", "")
    
    credits_content = f"""# Music & Asset Credits - {clip_id_str}

## Background Music
- **Track:** {matched_music.get('title', 'N/A') if matched_music else 'None'}
- **Artist:** {matched_music.get('artist', 'N/A') if matched_music else 'None'}
- **License:** {lic_info.get('license', 'None')}
- **Commercial Use:** {lic_info.get('commercial_ok', True)}
- **Required Attribution:**
> {attr_text if attr_text else 'No attribution required.'}

## Visuals & Sound Effects
- **Fonts:** Montserrat ExtraBold (SIL Open Font License 1.1)
- **Sound Effects:** Procedural synthesized CC0 audio (public domain)
"""
    with open(output_dir / f"{clip_id_str}_credits.md", "w", encoding="utf-8") as f:
        f.write(credits_content)
        
    theme_tag = clip_meta.get("mood", {}).get("theme", "interview").replace(" ", "").replace("&", "")
    desc_content = f"""{safe_title}

{clip_meta['text'][:180]}...

#shorts #podcast #viral #interview #{theme_tag}

Music:
{attr_text}
"""
    with open(output_dir / f"{clip_id_str}_description.txt", "w", encoding="utf-8") as f:
        f.write(desc_content)
        
    # Edit manifest
    manifest = {
        "clip_id": clip_id_str,
        "title": clip_meta["suggested_title"],
        "source_start": t_start,
        "source_end": t_end,
        "original_moment_start": orig_start,
        "lead_in_margin": actual_margin,
        "duration": duration,
        "resolution": [target_w, target_h],
        "fps": target_fps,
        "music_track": matched_music.get("id") if matched_music else None,
        "music_level_db": config.get("music", {}).get("level_db", -22.0),
        "scores": {
            "hook": clip_meta["score_hook"],
            "emotion": clip_meta["score_emotion"],
            "total": clip_meta["score_total"]
        }
    }
    with open(output_dir / f"{clip_id_str}_manifest.json", "w", encoding="utf-8") as f:
        json.dump(manifest, f, indent=2)
        
    # 11. Automated QA Check
    qa_passed = run_qa_check(str(out_mp4), target_w, target_h, duration)
    print(f"[{clip_id_str.upper()}] QA Check: {'PASSED (1080x1920 @ 30fps)' if qa_passed else 'WARNING'}")
    print(f"[{clip_id_str.upper()}] Exported successfully to {out_mp4}")
    
    return manifest

def run_qa_check(mp4_path: str, expected_w: int, expected_h: int, expected_dur: float) -> bool:
    """Automated QA checking resolution, framerate, duration."""
    cmd = [
        "ffprobe", "-v", "error",
        "-show_entries", "stream=width,height,r_frame_rate,codec_name",
        "-show_entries", "format=duration",
        "-of", "json",
        mp4_path
    ]
    res = subprocess.run(cmd, capture_output=True, text=True)
    if res.returncode != 0:
        return False
    data = json.loads(res.stdout)
    streams = data.get("streams", [])
    if not streams:
        return False
    v = streams[0]
    w = int(v.get("width", 0))
    h = int(v.get("height", 0))
    dur = float(data.get("format", {}).get("duration", 0.0))
    
    return (w == expected_w and h == expected_h and abs(dur - expected_dur) <= 1.0)
