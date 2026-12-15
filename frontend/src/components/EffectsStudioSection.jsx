import * as React from "react"
import {
  Wand2,
  Eye,
  Volume2,
  Play,
  Square,
  User,
  Monitor,
  Layers,
  RefreshCw,
  Camera,
  Plus,
  Trash2,
  Clock,
} from "lucide-react"
import { Switch } from "@/components/ui/switch"
import { Slider } from "@/components/ui/slider"
import { Select } from "@/components/ui/select"
import { Badge } from "@/components/ui/badge"
import { Input } from "@/components/ui/input"
import { Button } from "@/components/ui/button"

export const DEFAULT_EFFECTS_CONFIG = {
  auto_effects_enabled: true,
  target_scope: "both", // "facecam" | "full_video" | "both"
  mood_profile: "auto", // "auto" | "horror" | "hype" | "reveal" | "glitch"
  intensity: 0.85,
  sfx_enabled: true,
  max_events: 4,
  enabled_vfx: [
    "zoom_in",
    "crash_zoom",
    "magnifying",
    "big_face_pop",
    "face_spotlight",
    "hype_glow",
    "speedlines",
    "radial_blur",
    "shockwave_ripple",
    "camera_shake",
    "dutch_tilt",
    "vignette",
    "red_horror_vignette",
    "horror_grade",
    "night_vision",
    "vhs_retro",
    "rgb_glitch",
    "invert_flash",
    "white_flash",
  ],
  manual_effects: [],
}

const FALLBACK_VFX = [
  { id: "zoom_in", name: "Dynamic Zoom-In", category: "camera", description: "Smooth eased punch-in locked onto face." },
  { id: "crash_zoom", name: "Crash Snap Zoom", category: "camera", description: "Ultra-fast snap zoom on impact." },
  { id: "magnifying", name: "Magnifying Lens", category: "face", description: "1.8x circular lens locked onto face." },
  { id: "big_face_pop", name: "Big Face Pop", category: "face", description: "Pops & enlarges the detected face." },
  { id: "face_spotlight", name: "Face Spotlight", category: "face", description: "Dims background, illuminates face." },
  { id: "hype_glow", name: "Hype Aura Glow", category: "face", description: "Vibrant saturation + neon bloom." },
  { id: "speedlines", name: "Anime Speedlines", category: "hype", description: "Radial anime action streaks." },
  { id: "radial_blur", name: "Radial Zoom Blur", category: "motion", description: "Hyperspace outward zoom blur." },
  { id: "shockwave_ripple", name: "Shockwave Impact", category: "motion", description: "Expanding ring + micro shake." },
  { id: "camera_shake", name: "Impact Shake", category: "motion", description: "Directional shake for hits/scares." },
  { id: "dutch_tilt", name: "Dutch Angle Tilt", category: "camera", description: "Slanted camera tilt for tension." },
  { id: "vignette", name: "Horror Vignette", category: "horror", description: "Dark radial falloff around edges." },
  { id: "red_horror_vignette", name: "Crimson Scare Pulse", category: "horror", description: "Pulsing red edge vignette." },
  { id: "horror_grade", name: "Cold Horror Grade", category: "horror", description: "Cold desaturated teal contrast." },
  { id: "night_vision", name: "Night Vision Cam", category: "horror", description: "Green phosphor night vision." },
  { id: "vhs_retro", name: "VHS Retro Tape", category: "distortion", description: "Scanlines, jitter & RGB bleed." },
  { id: "rgb_glitch", name: "RGB Glitch Split", category: "distortion", description: "Digital chromatic channel split." },
  { id: "invert_flash", name: "Negative Flash", category: "transition", description: "Brief high-contrast invert flash." },
  { id: "white_flash", name: "White Flash", category: "transition", description: "Crisp decaying white flash." },
]

export function EffectsStudioSection({
  effectsConfig = DEFAULT_EFFECTS_CONFIG,
  setEffectsConfig,
  videoPath = "",
  manualCamBox = null,
  playheadRelSec = null,
}) {
  const [catalog, setCatalog] = React.useState({ vfx: FALLBACK_VFX, sfx: [] })
  const [activePreviewId, setActivePreviewId] = React.useState("magnifying")
  const [previewFrames, setPreviewFrames] = React.useState([])
  const [frameIdx, setFrameIdx] = React.useState(0)
  const [faceDetected, setFaceDetected] = React.useState(false)
  const [previewLoading, setPreviewLoading] = React.useState(false)

  // Live webcam preview state
  const [webcamOn, setWebcamOn] = React.useState(false)
  const [webcamError, setWebcamError] = React.useState(null)
  const webcamVideoRef = React.useRef(null)
  const webcamCanvasRef = React.useRef(null)
  const webcamStreamRef = React.useRef(null)

  // Manual keyframe builder state
  const [kfStart, setKfStart] = React.useState(2.0)
  const [kfEnd, setKfEnd] = React.useState(3.8)
  const [kfEffectId, setKfEffectId] = React.useState("zoom_in")
  const [kfSfxId, setKfSfxId] = React.useState("whoosh_fast")
  const [kfTarget, setKfTarget] = React.useState("facecam")

  // Audio SFX audition
  const [playingSfxId, setPlayingSfxId] = React.useState(null)
  const sfxAudioRef = React.useRef(null)

  const cfg = { ...DEFAULT_EFFECTS_CONFIG, ...(effectsConfig || {}) }

  const updateCfg = (patch) => {
    if (!setEffectsConfig) return
    setEffectsConfig((prev) => ({ ...DEFAULT_EFFECTS_CONFIG, ...(prev || {}), ...patch }))
  }

  React.useEffect(() => {
    let mounted = true
    fetch("/api/effects/catalog")
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (mounted && data && Array.isArray(data.vfx) && data.vfx.length > 0) {
          setCatalog({ vfx: data.vfx, sfx: data.sfx || [] })
        }
      })
      .catch(() => {})
    return () => {
      mounted = false
    }
  }, [])

  // Animate preview frames at ~7 fps
  React.useEffect(() => {
    if (previewFrames.length <= 1) return
    const timer = setInterval(() => {
      setFrameIdx((prev) => (prev + 1) % previewFrames.length)
    }, 140)
    return () => clearInterval(timer)
  }, [previewFrames])

  // Manage browser webcam stream
  const stopWebcam = React.useCallback(() => {
    if (webcamStreamRef.current) {
      webcamStreamRef.current.getTracks().forEach((t) => t.stop())
      webcamStreamRef.current = null
    }
    setWebcamOn(false)
  }, [])

  const toggleWebcam = async () => {
    if (webcamOn) {
      stopWebcam()
      return
    }
    setWebcamError(null)
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: { width: 320, height: 240 }, audio: false })
      webcamStreamRef.current = stream
      if (webcamVideoRef.current) {
        webcamVideoRef.current.srcObject = stream
        await webcamVideoRef.current.play()
      }
      setWebcamOn(true)
    } catch {
      setWebcamError("Webcam permission denied or unavailable.")
    }
  }

  React.useEffect(() => {
    return () => stopWebcam()
  }, [stopWebcam])

  const captureWebcamDataUrl = () => {
    if (!webcamOn || !webcamVideoRef.current || !webcamCanvasRef.current) return null
    const v = webcamVideoRef.current
    if (v.readyState < 2) return null
    const c = webcamCanvasRef.current
    c.width = 320
    c.height = 240
    const ctx = c.getContext("2d")
    ctx.drawImage(v, 0, 0, 320, 240)
    return c.toDataURL("image/jpeg", 0.8)
  }

  const loadSamplePreview = React.useCallback(
    async (effectId = activePreviewId) => {
      setPreviewLoading(true)
      try {
        const webcamDataUrl = captureWebcamDataUrl()
        const res = await fetch("/api/effects/preview-sequence", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            video_path: webcamDataUrl ? "" : videoPath || "",
            timestamp: 8.0,
            effect_id: effectId,
            target_scope: cfg.target_scope === "full_video" ? "full_video" : "facecam",
            cam_box: manualCamBox,
            intensity: cfg.intensity,
            webcam_data_url: webcamDataUrl,
          }),
        })
        if (!res.ok) return
        const data = await res.json()
        if (Array.isArray(data.frames) && data.frames.length > 0) {
          setPreviewFrames(data.frames)
          setFrameIdx(0)
          setFaceDetected(Boolean(data.face_detected))
        }
      } catch {
        /* ignore */
      } finally {
        setPreviewLoading(false)
      }
    },
    [activePreviewId, videoPath, cfg.target_scope, cfg.intensity, manualCamBox, webcamOn]
  )

  React.useEffect(() => {
    loadSamplePreview(activePreviewId)
  }, [activePreviewId, cfg.target_scope, webcamOn, loadSamplePreview])

  const toggleVfxId = (id) => {
    const current = new Set(cfg.enabled_vfx || [])
    if (current.has(id)) current.delete(id)
    else current.add(id)
    updateCfg({ enabled_vfx: Array.from(current) })
  }

  const toggleSfxPreview = (sfx) => {
    const audio = sfxAudioRef.current
    if (!audio) return
    if (playingSfxId === sfx.id) {
      audio.pause()
      setPlayingSfxId(null)
      return
    }
    audio.src = sfx.preview_url
    audio.volume = 0.7
    audio.play().catch(() => {})
    setPlayingSfxId(sfx.id)
  }

  const addManualKeyframe = () => {
    const s = Math.max(0, Number(kfStart) || 0)
    const e = Math.max(s + 0.5, Number(kfEnd) || s + 1.5)
    const newEv = {
      id: `kf_${Date.now()}`,
      start_sec: Number(s.toFixed(2)),
      end_sec: Number(e.toFixed(2)),
      event_type: "custom",
      target: kfTarget,
      intensity: cfg.intensity,
      effect_id: kfEffectId,
      sfx_id: kfSfxId === "none" ? null : kfSfxId,
    }
    updateCfg({ manual_effects: [...(cfg.manual_effects || []), newEv] })
  }

  const removeManualKeyframe = (id) => {
    updateCfg({ manual_effects: (cfg.manual_effects || []).filter((x) => x.id !== id) })
  }

  const setFromPlayhead = () => {
    const t = Math.max(0, Number(playheadRelSec) || 0)
    setKfStart(Number(t.toFixed(1)))
    setKfEnd(Number((t + 1.8).toFixed(1)))
  }

  const currentImg = previewFrames[frameIdx] || null

  return (
    <div className="p-3.5 rounded-2xl bg-[var(--color-card)] border border-[var(--color-line)] shadow-sm space-y-3">
      <audio ref={sfxAudioRef} onEnded={() => setPlayingSfxId(null)} className="hidden" />
      <video ref={webcamVideoRef} playsInline muted className="hidden" />
      <canvas ref={webcamCanvasRef} className="hidden" />

      {/* Header */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          <Wand2 className="w-3.5 h-3.5 text-[var(--color-accent)]" />
          <span className="text-[11px] font-bold text-[var(--color-text)] uppercase tracking-wider">
            AI Keyframe Effects &amp; SFX
          </span>
        </div>
        <div className="flex items-center gap-1.5">
          <span className="text-[10px] text-[var(--color-muted)]">Auto-Detect</span>
          <Switch
            checked={cfg.auto_effects_enabled}
            onCheckedChange={(v) => updateCfg({ auto_effects_enabled: v })}
          />
        </div>
      </div>

      {/* Target Scope + Mood Profile */}
      <div className="grid grid-cols-2 gap-2">
        <div>
          <label className="text-[10px] text-[var(--color-muted)] block mb-1">Target Layer</label>
          <div className="grid grid-cols-3 gap-1 bg-[var(--color-surface)] p-0.5 rounded-lg border border-[var(--color-line)]">
            {[
              { id: "facecam", label: "Facecam", icon: User },
              { id: "full_video", label: "Full", icon: Monitor },
              { id: "both", label: "Both", icon: Layers },
            ].map((opt) => {
              const Icon = opt.icon
              const active = cfg.target_scope === opt.id
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => updateCfg({ target_scope: opt.id })}
                  className={`py-1 px-1 rounded-md text-[10px] font-semibold flex items-center justify-center gap-1 transition ${
                    active
                      ? "bg-[var(--color-accent)] text-black shadow-sm"
                      : "text-[var(--color-muted)] hover:text-[var(--color-text)]"
                  }`}
                >
                  <Icon className="w-2.5 h-2.5" />
                  <span>{opt.label}</span>
                </button>
              )
            })}
          </div>
        </div>

        <div>
          <label className="text-[10px] text-[var(--color-muted)] block mb-1">Event Mood</label>
          <Select
            value={cfg.mood_profile}
            onChange={(e) => updateCfg({ mood_profile: e.target.value })}
            className="h-7 text-[11px] font-semibold"
          >
            <option value="auto">Auto (Audio Spike + AI)</option>
            <option value="horror">Horror &amp; Suspense</option>
            <option value="hype">Hype &amp; Climax</option>
            <option value="reveal">Magnify &amp; Reveal</option>
            <option value="glitch">Digital Glitch</option>
          </Select>
        </div>
      </div>

      {/* Intensity & Max Events */}
      <div className="grid grid-cols-2 gap-3 pt-0.5">
        <div>
          <div className="flex justify-between text-[10px] mb-1">
            <span className="text-[var(--color-muted)]">Intensity</span>
            <span className="font-mono font-bold text-[var(--color-accent)]">
              {Math.round(cfg.intensity * 100)}%
            </span>
          </div>
          <Slider
            min={30}
            max={100}
            step={5}
            value={Math.round(cfg.intensity * 100)}
            onValueChange={(v) => updateCfg({ intensity: v / 100 })}
          />
        </div>
        <div>
          <div className="flex justify-between text-[10px] mb-1">
            <span className="text-[var(--color-muted)]">Auto Keyframes</span>
            <span className="font-mono font-bold text-[var(--color-accent)]">{cfg.max_events}</span>
          </div>
          <Slider
            min={1}
            max={8}
            step={1}
            value={cfg.max_events}
            onValueChange={(v) => updateCfg({ max_events: v })}
          />
        </div>
      </div>

      {/* Animated Sample Preview + Live Webcam + Gameplay Toggle */}
      <div className="rounded-xl bg-[var(--color-surface)] border border-[var(--color-line)] overflow-hidden">
        <div className="flex items-center justify-between px-2.5 py-1.5 border-b border-[var(--color-line)] gap-1">
          <div className="flex items-center gap-1.5 min-w-0">
            <Eye className="w-3 h-3 text-[var(--color-accent)] shrink-0" />
            <span className="text-[10px] font-bold text-[var(--color-text)] truncate">
              {catalog.vfx.find((v) => v.id === activePreviewId)?.name || activePreviewId}
            </span>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={toggleWebcam}
              className={`px-1.5 py-0.5 rounded text-[9px] font-semibold flex items-center gap-1 border transition ${
                webcamOn
                  ? "bg-emerald-500/20 border-emerald-400 text-emerald-300"
                  : "bg-[var(--color-card)] border-[var(--color-line)] text-[var(--color-muted)] hover:text-[var(--color-text)]"
              }`}
            >
              <Camera className="w-2.5 h-2.5" />
              <span>{webcamOn ? "Webcam Live" : "Test Webcam"}</span>
            </button>
            <button
              type="button"
              onClick={() => loadSamplePreview(activePreviewId)}
              className="text-[10px] text-[var(--color-muted)] hover:text-[var(--color-accent)] flex items-center gap-1"
            >
              <RefreshCw className={`w-2.5 h-2.5 ${previewLoading ? "animate-spin" : ""}`} />
            </button>
          </div>
        </div>
        {webcamError && <div className="px-2.5 py-1 text-[9px] text-rose-400">{webcamError}</div>}
        <div className="relative bg-black/85 aspect-video flex items-center justify-center">
          {currentImg ? (
            <img src={currentImg} alt="Animated effect preview" className="w-full h-full object-contain" />
          ) : (
            <span className="text-[10px] text-[var(--color-muted)]">Loading animated preview...</span>
          )}
          <div className="absolute bottom-1.5 right-1.5 flex items-center gap-1">
            <Badge
              className={`text-[9px] border ${
                faceDetected
                  ? "bg-emerald-950/80 text-emerald-300 border-emerald-500/50"
                  : "bg-black/70 text-zinc-300 border-white/15"
              }`}
            >
              {faceDetected ? "Face Locked" : "Center Fallback"}
            </Badge>
            <Badge className="text-[9px] bg-black/70 text-white border border-white/15">
              {cfg.target_scope === "full_video" ? "Full Frame" : "Facecam + Gameplay"}
            </Badge>
          </div>
        </div>
      </div>

      {/* 19 Viral VFX Grid */}
      <div>
        <div className="flex items-center justify-between mb-1.5">
          <span className="text-[10px] text-[var(--color-muted)] font-semibold">
            Visual Effects ({catalog.vfx.length} available — eye to preview)
          </span>
          <span className="text-[9px] text-[var(--color-muted)]">
            {cfg.enabled_vfx?.length || 0} active
          </span>
        </div>
        <div className="grid grid-cols-2 gap-1.5 max-h-44 overflow-y-auto pr-0.5">
          {catalog.vfx.map((fx) => {
            const enabled = (cfg.enabled_vfx || []).includes(fx.id)
            const isPreviewing = activePreviewId === fx.id
            return (
              <div
                key={fx.id}
                className={`flex items-center justify-between gap-1 px-2 py-1.5 rounded-lg border text-[10px] transition ${
                  enabled
                    ? "bg-[var(--color-accent-soft)] border-[var(--color-accent)]/50 text-[var(--color-text)]"
                    : "bg-[var(--color-surface)] border-[var(--color-line)] text-[var(--color-muted)] opacity-70"
                }`}
              >
                <button
                  type="button"
                  onClick={() => {
                    toggleVfxId(fx.id)
                    setActivePreviewId(fx.id)
                  }}
                  className="flex-1 text-left truncate font-semibold"
                  title={fx.description}
                >
                  {fx.name}
                </button>
                <button
                  type="button"
                  onClick={() => setActivePreviewId(fx.id)}
                  title="Preview this effect"
                  className={`p-0.5 rounded hover:bg-black/20 ${
                    isPreviewing ? "text-[var(--color-accent)]" : "text-[var(--color-muted)]"
                  }`}
                >
                  <Eye className="w-3 h-3" />
                </button>
              </div>
            )
          })}
        </div>
      </div>

      {/* Custom Keyframe Timing Builder */}
      <div className="pt-2 border-t border-[var(--color-line)] space-y-2">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-1.5">
            <Clock className="w-3 h-3 text-[var(--color-accent)]" />
            <span className="text-[10px] font-bold text-[var(--color-text)] uppercase tracking-wider">
              Manual Keyframe Timing
            </span>
          </div>
          {playheadRelSec !== null && (
            <button
              type="button"
              onClick={setFromPlayhead}
              className="text-[9px] font-semibold text-[var(--color-accent)] hover:underline"
            >
              Use Playhead ({Number(playheadRelSec).toFixed(1)}s)
            </button>
          )}
        </div>

        <div className="grid grid-cols-4 gap-1.5 text-[10px]">
          <div>
            <label className="text-[9px] text-[var(--color-muted)] block mb-0.5">Start (s)</label>
            <Input
              type="number"
              step="0.1"
              min="0"
              value={kfStart}
              onChange={(e) => setKfStart(e.target.value)}
              className="h-7 text-[10px] px-1.5"
            />
          </div>
          <div>
            <label className="text-[9px] text-[var(--color-muted)] block mb-0.5">End (s)</label>
            <Input
              type="number"
              step="0.1"
              min="0.2"
              value={kfEnd}
              onChange={(e) => setKfEnd(e.target.value)}
              className="h-7 text-[10px] px-1.5"
            />
          </div>
          <div className="col-span-2">
            <label className="text-[9px] text-[var(--color-muted)] block mb-0.5">Effect</label>
            <Select
              value={kfEffectId}
              onChange={(e) => {
                setKfEffectId(e.target.value)
                setActivePreviewId(e.target.value)
              }}
              className="h-7 text-[10px]"
            >
              {catalog.vfx.map((fx) => (
                <option key={fx.id} value={fx.id}>
                  {fx.name}
                </option>
              ))}
            </Select>
          </div>
        </div>

        <div className="grid grid-cols-5 gap-1.5">
          <Select value={kfTarget} onChange={(e) => setKfTarget(e.target.value)} className="h-7 text-[10px] col-span-2">
            <option value="facecam">Facecam Only</option>
            <option value="full_video">Full Video</option>
            <option value="both">Both</option>
          </Select>
          <Select value={kfSfxId} onChange={(e) => setKfSfxId(e.target.value)} className="h-7 text-[10px] col-span-2">
            <option value="none">No SFX</option>
            {catalog.sfx.map((s) => (
              <option key={s.id} value={s.id}>
                {s.title}
              </option>
            ))}
          </Select>
          <Button type="button" size="sm" onClick={addManualKeyframe} className="h-7 px-2 text-[10px]">
            <Plus className="w-3 h-3 mr-0.5" /> Add
          </Button>
        </div>

        {(cfg.manual_effects || []).length > 0 && (
          <div className="space-y-1 max-h-28 overflow-y-auto">
            {(cfg.manual_effects || []).map((ev) => (
              <div
                key={ev.id}
                className="flex items-center justify-between px-2 py-1 rounded-lg bg-[var(--color-surface)] border border-[var(--color-line)] text-[10px]"
              >
                <span className="truncate font-mono">
                  {ev.start_sec}s–{ev.end_sec}s · <b>{ev.effect_id}</b> ({ev.target})
                  {ev.sfx_id ? ` + ${ev.sfx_id}` : ""}
                </span>
                <button
                  type="button"
                  onClick={() => removeManualKeyframe(ev.id)}
                  className="text-rose-400 hover:text-rose-300 p-0.5"
                >
                  <Trash2 className="w-3 h-3" />
                </button>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Background SFX Audition */}
      <div className="pt-1 border-t border-[var(--color-line)] space-y-1.5">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-1.5">
            <Volume2 className="w-3 h-3 text-[var(--color-accent)]" />
            <span className="text-[10px] font-bold text-[var(--color-text)] uppercase tracking-wider">
              Keyframe Sound Effects (SFX)
            </span>
          </div>
          <Switch
            checked={cfg.sfx_enabled}
            onCheckedChange={(v) => updateCfg({ sfx_enabled: v })}
          />
        </div>
        {cfg.sfx_enabled && catalog.sfx.length > 0 && (
          <div className="flex flex-wrap gap-1.5">
            {catalog.sfx.map((sfx) => {
              const isPlaying = playingSfxId === sfx.id
              return (
                <button
                  key={sfx.id}
                  type="button"
                  onClick={() => toggleSfxPreview(sfx)}
                  title={sfx.description}
                  className={`px-2 py-1 rounded-md border text-[10px] flex items-center gap-1 transition ${
                    isPlaying
                      ? "bg-[var(--color-accent)] text-black border-[var(--color-accent)] font-semibold"
                      : "bg-[var(--color-surface)] border-[var(--color-line)] text-[var(--color-text)] hover:border-[var(--color-accent)]"
                  }`}
                >
                  {isPlaying ? (
                    <Square className="w-2.5 h-2.5 fill-current" />
                  ) : (
                    <Play className="w-2.5 h-2.5 fill-current" />
                  )}
                  <span>{sfx.title}</span>
                </button>
              )
            })}
          </div>
        )}
      </div>
    </div>
  )
}
