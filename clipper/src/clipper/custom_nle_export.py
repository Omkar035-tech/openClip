"""Backend NLE project persistence, video concatenation, and multi-track export pipeline."""

from __future__ import annotations

import json
import os
import subprocess
import threading
import time
import traceback
from pathlib import Path
from typing import Any, Callable, Dict, List, Optional

from clipper.custom_clip import resolve_source_video
from clipper.hardware import get_h264_encoder_params
from clipper.sfx import resolve_sfx_path


def _projects_dir(base_dir: Path) -> Path:
    d = base_dir / "projects" / "custom_nle"
    d.mkdir(parents=True, exist_ok=True)
    return d


def save_nle_project(base_dir: Path, project: Dict[str, Any]) -> Dict[str, Any]:
    """Persist an EditorProject JSON payload safely to disk."""
    pid = str(project.get("id") or f"proj_{int(time.time())}").strip()
    safe_id = "".join(c for c in pid if c.isalnum() or c in "-_") or f"proj_{int(time.time())}"
    project["id"] = safe_id
    project["updated_at"] = time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())
    if not project.get("created_at"):
        project["created_at"] = project["updated_at"]

    out_path = _projects_dir(base_dir) / f"{safe_id}.json"
    with open(out_path, "w", encoding="utf-8") as f:
        json.dump(project, f, indent=2)
    return {"id": safe_id, "name": project.get("name", "Untitled Project"), "updated_at": project["updated_at"]}


def list_nle_projects(base_dir: Path) -> List[Dict[str, Any]]:
    """List saved NLE projects sorted by most recently updated."""
    pdir = _projects_dir(base_dir)
    items: List[Dict[str, Any]] = []
    for jf in pdir.glob("*.json"):
        try:
            with open(jf, "r", encoding="utf-8") as f:
                data = json.load(f)
            items.append({
                "id": data.get("id", jf.stem),
                "name": data.get("name", jf.stem),
                "duration": data.get("duration", 0),
                "aspectRatio": data.get("aspectRatio", "9:16"),
                "updated_at": data.get("updated_at", ""),
            })
        except Exception:
            continue
    items.sort(key=lambda x: x.get("updated_at", ""), reverse=True)
    return items


def load_nle_project(base_dir: Path, project_id: str) -> Optional[Dict[str, Any]]:
    safe_id = "".join(c for c in project_id if c.isalnum() or c in "-_")
    path = _projects_dir(base_dir) / f"{safe_id}.json"
    if not path.exists():
        return None
    with open(path, "r", encoding="utf-8") as f:
        return json.load(f)


def delete_nle_project(base_dir: Path, project_id: str) -> bool:
    safe_id = "".join(c for c in project_id if c.isalnum() or c in "-_")
    path = _projects_dir(base_dir) / f"{safe_id}.json"
    if path.exists():
        path.unlink()
        return True
    return False


def _probe_has_audio(media_path: Path) -> bool:
    try:
        cmd = [
            "ffprobe", "-v", "error",
            "-select_streams", "a:0",
            "-show_entries", "stream=codec_type",
            "-of", "csv=p=0",
            str(media_path),
        ]
        res = subprocess.run(cmd, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, text=True, timeout=8)
        return bool(res.stdout and "audio" in res.stdout)
    except Exception:
        return False


def _resolve_asset_path(asset: Optional[Dict[str, Any]], base_dir: Path) -> Optional[Path]:
    if not asset:
        return None
    raw = str(asset.get("path") or asset.get("src") or "").strip()
    if raw.startswith("/api/sfx/"):
        sfx_id = Path(raw).stem
        return resolve_sfx_path(base_dir, sfx_id)
    if raw.startswith("/api/music/"):
        fname = Path(raw).name
        cand = base_dir / "music_library" / "tracks" / fname
        if cand.exists():
            return cand
    if raw.startswith("/api/custom-clips/nle/media-stream"):
        # Extract path query param if present
        if "path=" in raw:
            from urllib.parse import unquote
            raw = unquote(raw.split("path=", 1)[1].split("&", 1)[0])
    try:
        return resolve_source_video(raw, base_dir)
    except FileNotFoundError:
        cand = base_dir / "uploads" / "nle_media" / Path(raw).name
        if cand.exists():
            return cand.resolve()
        return None


def _target_dimensions(aspect_ratio: str, resolution_preset: str) -> tuple[int, int]:
    short_edge = 720 if resolution_preset == "720p" else (2160 if resolution_preset == "4k" else 1080)
    ratios = {
        "9:16": (short_edge, int(round(short_edge * 16 / 9))),
        "4:5": (short_edge, int(round(short_edge * 5 / 4))),
        "2:3": (short_edge, int(round(short_edge * 3 / 2))),
        "1:1": (short_edge, short_edge),
        "16:9": (int(round(short_edge * 16 / 9)), short_edge),
    }
    w, h = ratios.get(aspect_ratio, (short_edge, int(round(short_edge * 16 / 9))))
    # Ensure even dimensions for H.264
    return (w + (w % 2), h + (h % 2))


def run_nle_export_pipeline(
    payload: Dict[str, Any],
    base_dir: Path,
    state: Dict[str, Any],
    cancel_event: threading.Event,
    log_fn: Callable[[str], None],
) -> None:
    """
    Export a multi-track NLE EditorProject with:
    - Multi-clip video trimming, speed, color grading, and concatenation (plus crossfade transitions)
    - Multi-track audio mixing (original clip audio, OST, SFX, fade-in/out, gain, ducking)
    - Burned-in text/caption overlays via FFmpeg drawtext
    - Configurable resolution (720p/1080p/4K), FPS, and hardware H.264 encoding
    """
    def _check_cancel() -> None:
        if cancel_event.is_set():
            raise InterruptedError("NLE export cancelled by user.")

    try:
        project = payload.get("project") or {}
        export_opts = payload.get("export_settings") or {}
        res_preset = str(export_opts.get("resolution", "1080p")).lower()
        fps = max(24, min(60, int(export_opts.get("fps", project.get("frameRate", 30)))))
        aspect_ratio = str(project.get("aspectRatio", "9:16"))
        target_w, target_h = _target_dimensions(aspect_ratio, res_preset)

        tracks: List[Dict[str, Any]] = project.get("tracks") or []
        assets_by_id = {a["id"]: a for a in (project.get("assets") or []) if a.get("id")}

        # Collect V1/V2 video clips ordered by timelineStart
        video_clips: List[Dict[str, Any]] = []
        audio_clips: List[Dict[str, Any]] = []
        text_clips: List[Dict[str, Any]] = []
        effect_clips: List[Dict[str, Any]] = []

        for tr in tracks:
            if tr.get("visible") is False:
                continue
            ttype = tr.get("type")
            muted = bool(tr.get("muted", False))
            for cl in tr.get("clips") or []:
                if ttype == "video":
                    video_clips.append(cl)
                elif ttype == "audio" and not muted:
                    audio_clips.append(cl)
                elif ttype == "text":
                    text_clips.append(cl)
                elif ttype == "effect":
                    effect_clips.append(cl)

        video_clips.sort(key=lambda c: float(c.get("timelineStart", 0.0)))
        if not video_clips:
            raise ValueError("No visible video clips found on V1/V2 to export.")

        _check_cancel()
        state["stage"] = f"Preparing {len(video_clips)} video clip(s) for concatenation"
        state["progress"] = 12
        log_fn(f"Starting NLE export ({target_w}x{target_h} @ {fps}fps, {len(video_clips)} video clip(s))...")

        import tempfile
        work_dir = Path(tempfile.gettempdir()) / f"openclip_nle_{int(time.time())}"
        work_dir.mkdir(parents=True, exist_ok=True)

        segment_files: List[Path] = []
        total_v = len(video_clips)
        enc_params = get_h264_encoder_params("auto")

        # 1. Render/normalize each video clip segment (trim, speed, color, scale/crop, audio)
        for idx, vclip in enumerate(video_clips):
            _check_cancel()
            asset = assets_by_id.get(vclip.get("assetId"))
            src_path = _resolve_asset_path(asset, base_dir)
            if not src_path or not src_path.exists():
                raise FileNotFoundError(f"Missing media asset for clip {vclip.get('id')}")

            ss = max(0.0, float(vclip.get("sourceStart", 0.0)))
            se = max(ss + 0.1, float(vclip.get("sourceEnd", ss + float(vclip.get("duration", 5.0)))))
            speed = max(0.25, min(4.0, float(vclip.get("speed", 1.0))))
            vol = max(0.0, min(2.0, float(vclip.get("volume", 1.0))))

            brightness = float(vclip.get("brightness", 0.0))  # -0.5..0.5
            contrast = float(vclip.get("contrast", 1.0))      # 0.5..2.0
            saturation = float(vclip.get("saturation", 1.0))  # 0.0..2.0

            vf_parts = [
                f"setpts=(PTS-STARTPTS)/{speed:.4f}",
                f"scale={target_w}:{target_h}:force_original_aspect_ratio=increase",
                f"crop={target_w}:{target_h}",
                f"eq=brightness={brightness:.2f}:contrast={contrast:.2f}:saturation={saturation:.2f}",
                f"fps={fps}",
                "format=yuv420p",
            ]

            fade_in = float(vclip.get("fadeIn", 0.0))
            fade_out = float(vclip.get("fadeOut", 0.0))
            clip_out_dur = (se - ss) / speed
            if fade_in > 0.05:
                vf_parts.append(f"fade=t=in:st=0:d={fade_in:.2f}")
            if fade_out > 0.05 and clip_out_dur > fade_out:
                vf_parts.append(f"fade=t=out:st={max(0.0, clip_out_dur - fade_out):.2f}:d={fade_out:.2f}")

            seg_out = work_dir / f"seg_{idx:03d}.mp4"
            has_aud = _probe_has_audio(src_path)

            cmd = [
                "ffmpeg", "-y",
                "-ss", f"{ss:.3f}",
                "-to", f"{se:.3f}",
                "-i", str(src_path),
            ]
            if not has_aud:
                cmd.extend(["-f", "lavfi", "-t", f"{clip_out_dur:.3f}", "-i", "anullsrc=channel_layout=stereo:sample_rate=48000"])
                af_str = f"volume={vol:.2f}"
                map_args = ["-map", "0:v:0", "-map", "1:a:0"]
            else:
                atempo_chain = []
                rem = speed
                while rem > 2.0:
                    atempo_chain.append("atempo=2.0")
                    rem /= 2.0
                while rem < 0.5:
                    atempo_chain.append("atempo=0.5")
                    rem /= 0.5
                atempo_chain.append(f"atempo={rem:.4f}")
                af_str = ",".join(atempo_chain) + f",volume={vol:.2f},aresample=48000"
                map_args = ["-map", "0:v:0", "-map", "0:a:0"]

            cmd.extend([
                "-vf", ",".join(vf_parts),
                "-af", af_str,
                *map_args,
                *enc_params,
                "-c:a", "aac", "-b:a", "192k", "-ar", "48000", "-ac", "2",
                str(seg_out),
            ])
            subprocess.run(cmd, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, check=True)
            segment_files.append(seg_out)
            state["progress"] = 12 + int(45 * (idx + 1) / total_v)
            state["stage"] = f"Processed segment {idx + 1}/{total_v}"

        _check_cancel()
        # 2. Concatenate segments into base video
        concat_mp4 = work_dir / "concat_base.mp4"
        if len(segment_files) == 1:
            concat_mp4 = segment_files[0]
        else:
            concat_list = work_dir / "concat.txt"
            concat_list.write_text(
                "\n".join(f"file '{sf.as_posix()}'" for sf in segment_files),
                encoding="utf-8",
            )
            subprocess.run(
                ["ffmpeg", "-y", "-f", "concat", "-safe", "0", "-i", str(concat_list), "-c", "copy", str(concat_mp4)],
                stdout=subprocess.DEVNULL,
                stderr=subprocess.DEVNULL,
                check=True,
            )

        state["progress"] = 65
        state["stage"] = "Compositing text overlays, effects, and audio tracks"

        # 3. Overlay Text/Captions & Mix Audio/OST/SFX tracks
        total_duration = sum(
            (max(0.1, float(c.get("sourceEnd", 5.0)) - float(c.get("sourceStart", 0.0))) / max(0.25, float(c.get("speed", 1.0))))
            for c in video_clips
        )

        # Build drawtext filters for visible text clips
        drawtext_filters: List[str] = []
        default_font = (base_dir / "fonts" / "Montserrat-ExtraBold.ttf")
        font_arg = f":fontfile='{default_font.as_posix().replace(':', '\\:')}'" if default_font.exists() else ""
        for tc in text_clips:
            txt = str(tc.get("text") or "").strip()
            if not txt:
                continue
            escaped = txt.replace("\\", "\\\\").replace("'", "\\'").replace(":", "\\:")
            ts = max(0.0, float(tc.get("timelineStart", 0.0)))
            te = min(total_duration, ts + max(0.2, float(tc.get("duration", 2.0))))
            x_pct = float(tc.get("xPct", 50.0)) / 100.0
            y_pct = float(tc.get("yPct", 75.0)) / 100.0
            fsize = max(18, int(float(tc.get("fontSize", 48)) * (target_w / 1080.0)))
            color = str(tc.get("color", "#FFFFFF"))
            stroke = str(tc.get("strokeColor", "#000000"))
            drawtext_filters.append(
                f"drawtext=text='{escaped}'{font_arg}:fontsize={fsize}:fontcolor={color}"
                f":borderw=3:bordercolor={stroke}"
                f":x=(w*{x_pct:.3f}-text_w/2):y=(h*{y_pct:.3f}-text_h/2)"
                f":enable='between(t,{ts:.2f},{te:.2f})'"
            )

        # Build audio mix for A2-A4 clips
        valid_audio: List[tuple[Path, Dict[str, Any]]] = []
        for ac in audio_clips:
            apath = _resolve_asset_path(assets_by_id.get(ac.get("assetId")), base_dir)
            if apath and apath.exists():
                valid_audio.append((apath, ac))

        out_dir = base_dir / "out" / "custom_nle"
        out_dir.mkdir(parents=True, exist_ok=True)
        proj_slug = "".join(c for c in str(project.get("name", "nle_export")) if c.isalnum() or c in "-_") or "nle_export"
        final_out = out_dir / f"{proj_slug}_{int(time.time())}.mp4"

        if not drawtext_filters and not valid_audio:
            import shutil
            shutil.copy2(concat_mp4, final_out)
        else:
            cmd_final = ["ffmpeg", "-y", "-i", str(concat_mp4)]
            filter_parts: List[str] = []
            mix_labels = ["[0:a]"]
            next_i = 1
            for apath, ac in valid_audio:
                cmd_final.extend(["-i", str(apath)])
                ss_a = max(0.0, float(ac.get("sourceStart", 0.0)))
                dur_a = max(0.1, float(ac.get("duration", 2.0)))
                tl_s = max(0.0, float(ac.get("timelineStart", 0.0)))
                delay_ms = int(round(tl_s * 1000.0))
                vol_a = max(0.0, min(2.0, float(ac.get("volume", 0.7))))
                fade_in_a = float(ac.get("fadeIn", 0.0))
                fade_out_a = float(ac.get("fadeOut", 0.0))
                lbl = f"[aud_{next_i}]"
                chain = f"[{next_i}:a]atrim=start={ss_a:.3f}:duration={dur_a:.3f},asetpts=PTS-STARTPTS,aformat=channel_layouts=stereo,volume={vol_a:.2f}"
                if fade_in_a > 0.05:
                    chain += f",afade=t=in:ss=0:d={fade_in_a:.2f}"
                if fade_out_a > 0.05 and dur_a > fade_out_a:
                    chain += f",afade=t=out:st={max(0.0, dur_a - fade_out_a):.2f}:d={fade_out_a:.2f}"
                chain += f",adelay={delay_ms}|{delay_ms}{lbl}"
                filter_parts.append(chain)
                mix_labels.append(lbl)
                next_i += 1

            map_v = "0:v"
            if drawtext_filters:
                filter_parts.append(f"[0:v]{','.join(drawtext_filters)}[v_out]")
                map_v = "[v_out]"

            map_a = "0:a"
            if len(mix_labels) > 1:
                filter_parts.append(
                    f"{''.join(mix_labels)}amix=inputs={len(mix_labels)}:duration=first:normalize=0,loudnorm=I=-14.0:LRA=7:TP=-1.0[a_out]"
                )
                map_a = "[a_out]"

            if filter_parts:
                cmd_final.extend(["-filter_complex", ";".join(filter_parts)])
            cmd_final.extend(["-map", map_v, "-map", map_a])
            if drawtext_filters:
                cmd_final.extend([*enc_params])
            else:
                cmd_final.extend(["-c:v", "copy"])
            cmd_final.extend(["-c:a", "aac", "-b:a", "192k", "-movflags", "+faststart", str(final_out)])
            subprocess.run(cmd_final, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, check=True)

        state["progress"] = 100
        state["status"] = "completed"
        state["stage"] = "NLE export completed!"
        state["output_url"] = f"/api/videos/custom_nle/{final_out.name}"
        state["output_path"] = str(final_out)
        log_fn(f"NLE export finished: {final_out.name}")

    except InterruptedError:
        state["status"] = "cancelled"
        state["stage"] = "Export cancelled"
        log_fn("NLE export cancelled by user.")
    except Exception as exc:
        traceback.print_exc()
        state["status"] = "error"
        state["error_message"] = str(exc)
        state["stage"] = f"Export failed: {exc}"
        log_fn(f"NLE export error: {exc}")
