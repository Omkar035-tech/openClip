# Custom Clipper — Backend Pipeline, API & Effects Architecture

This document details the backend routes, audio/visual processing modules, and render flow powering the **Custom Clipper** section.

---

## 1. API Endpoints

### Custom Clipper Routes ([`custom_clip_routes.py`](../../clipper/src/clipper/custom_clip_routes.py))

| Method & Path | Purpose |
| :--- | :--- |
| `POST /api/custom-clips/render` | Validates `segments` (`0 <= start < end`) and launches `run_custom_clip_pipeline` in a background thread |
| `GET /api/custom-clips/status` | Returns live `status`, `stage`, `progress`, `logs`, `completed_clips`, and `error_message` |
| `POST /api/custom-clips/stop` | Signals `custom_cancel_event` to abort the active custom render job |
| `GET /api/custom-clips/project-clips` | Lists rendered `short_*.mp4` clips and manifests for a project folder under `out/` |
| `POST /api/custom-clips/analyze-timeline` | Auto-populates editable `captions`, `vfx`, and `sfx` blocks for `[start, end]` using cached Whisper transcripts and `plan_clip_effects` |
| `POST /api/custom-clips/energy-timeline` | Extracts 8kHz mono PCM via FFmpeg, applies 5-tap smoothing + percentile normalization (`p5`–`p96`), and returns `0–100` `Idle`/`Normal`/`Hype` points |

### Effects & SFX Preview Routes ([`server.py`](../../clipper/src/clipper/server.py))

| Method & Path | Purpose |
| :--- | :--- |
| `GET /api/effects/catalog` | Returns all 19 `vfx` definitions, 7 `sfx` definitions, and 4 mood `presets` (`horror`, `hype`, `reveal`, `glitch`) |
| `GET /api/sfx/{filename}` | Streams procedural CC0 WAV files from `clipper/music_library/sfx/` for UI audition |
| `POST /api/effects/preview` | Renders a single JPEG preview frame of an effect on the loaded video/facecam (or synthetic studio sample) |
| `POST /api/effects/preview-sequence` | Renders an 8-frame animated JPEG sequence (supporting live browser `webcam_data_url` + gameplay compositing) and returns `face_detected` |

---

## 2. Pipeline Execution Flow

```mermaid
flowchart LR
    A["UI Payload<br/>(CustomClipper.jsx)"] --> B["apply_render_config()<br/>(custom_clip.py)"]
    B --> C["Captions: NLE caption_overrides<br/>or transcribe_video()"]
    C --> D["plan_clip_effects()<br/>(effects_planner.py)"]
    D --> E["Frame Loop + Face Detection<br/>(render.py + effects_engine.py)"]
    D --> F["Audio + SFX Mixing<br/>(mix.py + sfx.py)"]
    E --> G["FFmpeg H.264 + AAC Mux<br/>(out/<video>/short_XX.mp4)"]
    F --> G
```

---

## 3. Core Backend Modules

### A. Custom Render Orchestrator ([`custom_clip.py`](../../clipper/src/clipper/custom_clip.py))
- `resolve_source_video()`: Resolves user paths against `uploads/`, `Downloads/`, `Videos/`, `Movies/`, and `Desktop/`.
- `apply_render_config()`: Maps UI options (`aspect_ratio`, `streamer_layout_enabled`, `manual_cam_box`, `manual_game_box`, `captions`, `effects_config`, `music`) into the render config dictionary.
- `run_custom_clip_pipeline()`:
  - Uses `caption_overrides` directly when the user edited captions on the NLE Captions track, or loads/caches Whisper transcripts via `transcribe_video()`.
  - Submits jobs to `render_short_clip()` in [`render.py`](../../clipper/src/clipper/render.py).

### B. Keyframe Event Planner ([`effects_planner.py`](../../clipper/src/clipper/effects_planner.py))
- `plan_clip_effects(t_start, duration, transcript_words, effects_config, video_path)`:
  1. **Manual Keyframes**: Reads `manual_effects` placed in the NLE Editor or Effects Studio.
  2. **Acoustic RMS Spikes (`_detect_acoustic_spikes`)**: Extracts 16kHz mono PCM via FFmpeg in 100ms windows and flags loudness spikes and sudden silence-to-loud jumps (`>= 3.2x` pre-window average → `horror`, else `hype`).
  3. **Semantic Transcript Cues**: Matches horror, hype, and reveal keywords against word timestamps.
  4. **Spacing & Fallback**: Enforces `min_gap_sec` between auto-placed events and provides evenly spaced pacing keyframes if no spikes/keywords are found.

### C. Face-Locked VFX Engine ([`effects_engine.py`](../../clipper/src/clipper/effects_engine.py))
- **Face Detection (`detect_face_in_frame`)**: Uses `FaceTracker.detect_face_center()` (YuNet with Haar cascade fallback from [`reframe.py`](../../clipper/src/clipper/reframe.py)) to lock face-targeted effects onto the speaker's actual face.
- **Target Scoping (`apply_timeline_effects_to_region`)**:
  - `facecam`: In `streamer_split`, applies VFX only to the `cam_box` ROI prior to compositing; in `podcast_vertical` / `landscape`, centers on the reframed speaker face.
  - `full_video`: Applies VFX to the full composited output frame.
  - `both`: Applies facecam-scoped and full-frame effects together.
- **19 Supported VFX (`EFFECT_CATALOG`)**:
  - *Camera & Face*: `zoom_in`, `crash_zoom`, `magnifying`, `big_face_pop`, `face_spotlight`, `hype_glow`, `dutch_tilt`
  - *Motion & Impact*: `speedlines`, `radial_blur`, `shockwave_ripple`, `camera_shake`, `white_flash`, `invert_flash`
  - *Horror & Distortion*: `vignette`, `red_horror_vignette`, `horror_grade`, `night_vision`, `vhs_retro`, `rgb_glitch`

### D. Procedural SFX & Audio Mastering ([`sfx.py`](../../clipper/src/clipper/sfx.py) & [`mix.py`](../../clipper/src/clipper/mix.py))
- **7 Synthesized CC0 WAVs (`music_library/sfx/`)**: `whoosh_fast`, `impact_boom`, `riser_tension`, `horror_sting`, `glitch_zap`, `pop_reveal`, `heartbeat_pulse` (48kHz mono PCM, indexed in `sfx_library.json`).
- **Audio Mixing (`mix_audio_track`)**: Delays each scheduled SFX by `int(offset_sec * 1000)` ms via FFmpeg `adelay`, mixes with `amix` alongside highpassed/compressed voice and sidechain-ducked background music, and masters to `-14.0 LUFS` (`EBU R128`).
