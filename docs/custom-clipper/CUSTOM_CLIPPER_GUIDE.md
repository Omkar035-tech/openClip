# Custom Clipper Editor — Functionality & User Workflow

The **Custom Clipper** is an independent, non-linear video clipping and editing workspace in **openClip**, kept separate from the automated **Shorts Studio**. It lets creators scrub long-form videos, preview final aspect ratios and split layouts in real time, inspect voice energy, and edit multi-track Captions, VFX, and SFX before rendering.

---

## 1. Frontend Architecture & Components

| Component | File | Responsibility |
| :--- | :--- | :--- |
| **Main Workspace** | [`CustomClipper.jsx`](../../frontend/src/components/CustomClipper.jsx) | Video player, live canvas compositor, dual-handle trimmer, playback toolbar, render queue, and state wiring |
| **Left Config Sidebar** | [`StudioConfigPanel.jsx`](../../frontend/src/components/StudioConfigPanel.jsx) | Aspect ratio, Streamer Split & manual cam/game crop boxes, caption styling, OST selection, and social promos |
| **AI Effects & Preview** | [`EffectsStudioSection.jsx`](../../frontend/src/components/EffectsStudioSection.jsx) | Auto-detect toggle, target layer (`Facecam` / `Full` / `Both`), mood profile, animated 8-frame & live webcam preview, 19 VFX toggles, and SFX audition |
| **Multi-Track NLE** | [`NleTimelineEditor.jsx`](../../frontend/src/components/NleTimelineEditor.jsx) | 4-track timeline (`Video`, `Captions`, `VFX`, `Audio/SFX`) with drag-to-move, edge-resize handles, zoom (`1x–3x`), and Layer Inspector |
| **Energy Timeline** | [`EnergyTimelineGraph.jsx`](../../frontend/src/components/EnergyTimelineGraph.jsx) | Optional 0–100 smooth voice energy curve (`Hype` / `Normal` / `Idle`) synchronized with the main playhead |

---

## 2. Live Output Layout Preview

Above the video player in [`CustomClipper.jsx`](../../frontend/src/components/CustomClipper.jsx), a mode switcher toggles between **Output Layout** (default) and **Source**:

- **Zero-Render Canvas Compositor (`drawLayoutPreview`)**: Renders directly to an HTML5 `<canvas>` as you play or scrub:
  - **Aspect Ratios**: `9:16` (`270x480` preview), `4:5` (`360x450`), `1:1` (`420x420`), `16:9` (`640x360`).
  - **Streamer Split (`webcamSplit`)**: Draws a blurred/darkened background, crops the webcam region (`manualCamBox` or default top-left) onto the `top` or `bottom` (`camPlacement`), and fits the gameplay region (`manualGameBox` or full frame) into the remaining space.
  - **Active VFX & Captions**: Previews placed `manual_effects` (zooms, shakes, magnifying lens, horror/night-vision/VHS grades, vignettes, speedlines, flashes) and active `nleCaptions` styled with the selected font, color, and stroke.

---

## 3. Dual-Handle Scrubber & Playback Toolbar

- **Range Scrubber**: Thin `w-1.5` Start and End handles (`dragStart` / `dragEnd`) select `[selStart, selEnd]` on the full source timeline; clicking the track seeks the video.
- **Toolbar Controls**:
  - `Play` / `Pause` (Space)
  - `Set Start (I)` and `Set End (O)`
  - `Preview Loop` (loops playback within `[selStart, selEnd]`)
  - `Energy Timeline` toggle (defaults to **off**, persisted in `sessionStorage` under `openclip_energy_timeline`)

---

## 4. Hype & Idle Energy Timeline

When **Energy Timeline** is toggled on, [`EnergyTimelineGraph.jsx`](../../frontend/src/components/EnergyTimelineGraph.jsx) renders immediately above the dual-handle scrubber:

- **Smooth Curve & Regions**: Uses a Catmull-Rom cubic Bezier SVG path on a `0–100` scale with a vertical gradient fill:
  - **Hype (`66–100`)**: Red / Orange
  - **Normal (`31–65`)**: Violet / Purple
  - **Idle (`0–30`)**: Blue / Muted Slate
- **Synchronized Interaction**:
  - **Click**: Seeks the main video player to the clicked timestamp (`seekTo`).
  - **Playhead**: Vertical playhead line and active dot track `currentTime` in real time.
  - **Hover Tooltip**: Displays `MM:SS.s` timestamp, `0–100` score, and classification badge (`Hype` / `Normal` / `Idle`).
- **Data Source**: Queries `POST /api/custom-clips/energy-timeline`; if audio extraction is unavailable, falls back to a smooth deterministic sample curve.

---

## 5. Multi-Track NLE Timeline

Located below the playback toolbar in [`NleTimelineEditor.jsx`](../../frontend/src/components/NleTimelineEditor.jsx):

1. **Tracks**:
   - **Video**: Displays the active aspect ratio and split/vertical layout across the clip duration (`selEnd - selStart`).
   - **Captions**: Phrase blocks from Whisper or manual entry.
   - **VFX**: Visual effect blocks (body drag to move, left/right edge handles to resize).
   - **Audio/SFX**: Background OST bar plus draggable/resizable SFX blocks.
2. **Auto-Populate AI Layers**: Calls `POST /api/custom-clips/analyze-timeline` to populate `captions`, `vfx`, and `sfx` blocks automatically for `[selStart, selEnd]`.
3. **Layer Inspector**: Selecting any block opens controls to edit `Start (s)`, `End (s)`, `Caption Text`, `Visual Effect` (19 types), `Target Layer` (`Facecam Only` / `Full Video` / `Both`), `Sound Effect` (7 types), `Gain (dB)`, or delete the block.
