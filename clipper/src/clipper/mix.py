import os
import subprocess
from pathlib import Path
from typing import Dict, Any, List, Optional

def mix_audio_track(
    voice_wav: str,
    music_mp3: Optional[str],
    output_wav: str,
    duration: float,
    config: Dict[str, Any],
    sfx_events: Optional[List[Dict[str, Any]]] = None,
) -> str:
    """
    Mixes voice, mood-matched background music, and scheduled SFX events:
    - Voice cleanup: Highpass 80Hz, light compression
    - Music EQ: Highpass 60Hz, -3.5dB pocket dip at 2.5kHz
    - Music ducking: ffmpeg sidechaincompress keyed by speech (threshold -30dB, ratio 7:1)
    - Scheduled SFX: Delayed via adelay and mixed cleanly prior to EBU R128 mastering
    - Fade in 0.5s, Fade out 1.2s landing at the end
    - Final mastering: EBU R128 loudnorm (-14.0 LUFS, -1.0 dBTP)
    """
    music_cfg = config.get("music", {})
    audio_cfg = config.get("audio", {})
    
    target_lufs = audio_cfg.get("target_lufs", -14.0)
    max_tp = audio_cfg.get("max_true_peak", -1.0)
    music_level_db = music_cfg.get("level_db", -22.0)

    valid_sfx = [
        s for s in (sfx_events or [])
        if s.get("path") and os.path.exists(str(s["path"])) and 0.0 <= float(s.get("offset_sec", 0.0)) < duration
    ]
    has_music = bool(music_mp3 and os.path.exists(music_mp3) and music_cfg.get("enabled", True))
    
    if not has_music and not valid_sfx:
        # Voice-only mastering
        print("Mixing voice-only track (music disabled)...")
        filter_str = (
            f"highpass=f=80, acompressor=threshold=-20dB:ratio=3:attack=10:release=100,"
            f"loudnorm=I={target_lufs}:LRA=7:TP={max_tp}"
        )
        cmd = [
            "ffmpeg", "-y",
            "-i", voice_wav,
            "-af", filter_str,
            "-ar", "48000",
            "-ac", "2",
            output_wav
        ]
        subprocess.run(cmd, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, check=True)
        return output_wav

    cmd: List[str] = ["ffmpeg", "-y", "-i", voice_wav]
    filter_parts: List[str] = []
    mix_labels: List[str] = []
    next_idx = 1

    if has_music:
        print(f"Mixing voice with background track ({os.path.basename(music_mp3)}) with sidechain ducking...")
        cmd.extend(["-stream_loop", "-1", "-i", str(music_mp3)])
        music_idx = next_idx
        next_idx += 1
        fade_out_start = max(0.0, duration - 1.2)
        filter_parts.append(
            "[0:a]highpass=f=80,acompressor=threshold=-18dB:ratio=3:attack=10:release=100,asplit=2[v_main][v_key]"
        )
        filter_parts.append(
            f"[{music_idx}:a]atrim=0:{duration},highpass=f=60,equalizer=f=2500:t=q:w=1:g=-3.5,"
            f"volume={music_level_db}dB,afade=t=in:ss=0:d=0.5,afade=t=out:st={fade_out_start:.2f}:d=1.2[music_eq]"
        )
        filter_parts.append(
            "[music_eq][v_key]sidechaincompress=threshold=-30dB:ratio=7:attack=20:release=300[music_ducked]"
        )
        mix_labels.extend(["[v_main]", "[music_ducked]"])
    else:
        filter_parts.append(
            "[0:a]highpass=f=80,acompressor=threshold=-18dB:ratio=3:attack=10:release=100[v_main]"
        )
        mix_labels.append("[v_main]")

    for i, sfx in enumerate(valid_sfx):
        cmd.extend(["-i", str(sfx["path"])])
        sfx_idx = next_idx
        next_idx += 1
        delay_ms = max(0, int(round(float(sfx.get("offset_sec", 0.0)) * 1000.0)))
        gain_db = float(sfx.get("gain_db", -5.0))
        lbl = f"[sfx_{i}]"
        filter_parts.append(
            f"[{sfx_idx}:a]aformat=channel_layouts=stereo,volume={gain_db}dB,adelay={delay_ms}|{delay_ms}{lbl}"
        )
        mix_labels.append(lbl)

    amix_inputs = "".join(mix_labels)
    filter_parts.append(
        f"{amix_inputs}amix=inputs={len(mix_labels)}:duration=first:normalize=0:dropout_transition=2,"
        f"loudnorm=I={target_lufs}:LRA=7:TP={max_tp}[out]"
    )

    cmd.extend([
        "-filter_complex", ";".join(filter_parts),
        "-map", "[out]",
        "-ar", "48000",
        "-ac", "2",
        output_wav
    ])
    subprocess.run(cmd, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, check=True)
    return output_wav
