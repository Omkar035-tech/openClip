import * as React from "react"
import {
  Scissors,
  Play,
  Pause,
  Plus,
  Trash2,
  Folder,
  Square,
  RotateCcw,
  Sparkles,
  Check,
  Repeat,
  Clock,
  Edit3,
  Activity
} from "lucide-react"
import { Button } from "@/components/ui/button"
import { Card, CardContent } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Badge } from "@/components/ui/badge"
import { Switch } from "@/components/ui/switch"
import { Progress } from "@/components/ui/progress"
import { StudioConfigPanel } from "@/components/StudioConfigPanel"
import { NleTimelineEditor } from "@/components/NleTimelineEditor"
import { EnergyTimelineGraph } from "@/components/EnergyTimelineGraph"
import { AdvancedVideoEditor } from "@/components/editor/AdvancedVideoEditor"

function formatTime(sec) {
  const s = Math.max(0, Number(sec) || 0)
  const mins = Math.floor(s / 60)
  const rem = (s % 60).toFixed(1).padStart(4, "0")
  return `${String(mins).padStart(2, "0")}:${rem}`
}

export function CustomClipper({
  videoPath,
  setVideoPath,
  sourceFileName,
  setSourceFileName,
  onOpenLocalVideos,
  aspectRatio,
  setAspectRatio,
  fallbackLayout,
  setFallbackLayout,
  webcamSplit,
  setWebcamSplit,
  camPlacement,
  setCamPlacement,
  streamerMode,
  setStreamerMode,
  manualCamBox,
  setManualCamBox,
  manualGameBox,
  setManualGameBox,
  availableFonts = [],
  fontFamily,
  setFontFamily,
  fontSize,
  setFontSize,
  primaryColor,
  setPrimaryColor,
  activeColor,
  setActiveColor,
  emphasisColor,
  setEmphasisColor,
  strokeColor,
  setStrokeColor,
  rotationAngle,
  setRotationAngle,
  randomFlip,
  setRandomFlip,
  bgMode,
  setBgMode,
  strokeWidth,
  setStrokeWidth,
  autoEmphasis,
  setAutoEmphasis,
  ostSelect,
  setOstSelect,
  musicLevel,
  setMusicLevel,
  fxFlash,
  setFxFlash,
  fxProgress,
  setFxProgress,
  fxZoom,
  setFxZoom,
  effectsConfig,
  setEffectsConfig,
  promoConfig,
  setPromoConfig,
  onOpenCaptionPlayground,
  onOpenPromoPlayground,
  galleryProjects = [],
  onRefreshGallery,
}) {
  const videoRef = React.useRef(null)
  const layoutCanvasRef = React.useRef(null)
  const fxTrackRef = React.useRef(null)
  const timelineRef = React.useRef(null)
  const pollRef = React.useRef(null)
  const [previewLayoutMode, setPreviewLayoutMode] = React.useState("output") // "output" | "source"
  const [editorMode, setEditorMode] = React.useState("advanced") // "quick" | "advanced"
  const [nleCaptions, setNleCaptions] = React.useState([])
  const [nleSfx, setNleSfx] = React.useState([])
  const [showEnergyTimeline, setShowEnergyTimeline] = React.useState(() => {
    try {
      return sessionStorage.getItem("openclip_energy_timeline") === "true"
    } catch {
      return false
    }
  })

  const handleToggleEnergyTimeline = (checked) => {
    setShowEnergyTimeline(checked)
    try {
      sessionStorage.setItem("openclip_energy_timeline", checked ? "true" : "false")
    } catch {
      /* ignore */
    }
  }

  const [duration, setDuration] = React.useState(0)
  const [currentTime, setCurrentTime] = React.useState(0)
  const [isPlaying, setIsPlaying] = React.useState(false)
  const [loopSelection, setLoopSelection] = React.useState(false)

  // Active selection range
  const [selStart, setSelStart] = React.useState(0)
  const [selEnd, setSelEnd] = React.useState(30)
  const [selTitle, setSelTitle] = React.useState("")
  const [editingQueueId, setEditingQueueId] = React.useState(null)
  const [overwriteClipId, setOverwriteClipId] = React.useState(null)
  const [overwriteOriginal, setOverwriteOriginal] = React.useState(false)

  // Queue of manual segments
  const [queue, setQueue] = React.useState([])

  // Custom render options
  const [includeCaptions, setIncludeCaptions] = React.useState(true)
  const [manualMargin, setManualMargin] = React.useState(0)

  // Existing clips loader (for editing start/end of previously rendered clips)
  const [selectedFolder, setSelectedFolder] = React.useState("")
  const [projectClips, setProjectClips] = React.useState([])

  // Dragging state on dual-handle timeline
  const [draggingHandle, setDraggingHandle] = React.useState(null) // 'start' | 'end' | 'seek' | null

  // Render status
  const [renderState, setRenderState] = React.useState({
    status: "idle",
    stage: "Ready for manual selection",
    progress: 0,
    logs: [],
    completed_clips: [],
    error_message: null,
  })

  const streamUrl = videoPath
    ? `/api/source-video-stream?path=${encodeURIComponent(videoPath)}`
    : ""

  // Cleanup polling on unmount
  React.useEffect(() => {
    return () => {
      if (pollRef.current) clearInterval(pollRef.current)
    }
  }, [])

  // Fetch existing clips for selected gallery project
  React.useEffect(() => {
    if (!selectedFolder) {
      setProjectClips([])
      return
    }
    fetch(`/api/custom-clips/project-clips?folder=${encodeURIComponent(selectedFolder)}`)
      .then((r) => (r.ok ? r.json() : { clips: [] }))
      .then((data) => setProjectClips(data.clips || []))
      .catch(() => setProjectClips([]))
  }, [selectedFolder])

  // Keyboard shortcuts: Space (play/pause), I (mark start), O (mark end)
  React.useEffect(() => {
    const onKeyDown = (e) => {
      const tag = (e.target?.tagName || "").toLowerCase()
      if (tag === "input" || tag === "textarea" || tag === "select") return
      if (!videoRef.current) return

      if (e.code === "Space") {
        e.preventDefault()
        togglePlay()
      } else if (e.key === "i" || e.key === "I") {
        e.preventDefault()
        markStartAtCurrent()
      } else if (e.key === "o" || e.key === "O") {
        e.preventDefault()
        markEndAtCurrent()
      }
    }
    window.addEventListener("keydown", onKeyDown)
    return () => window.removeEventListener("keydown", onKeyDown)
  })

  const togglePlay = () => {
    const v = videoRef.current
    if (!v) return
    if (v.paused) {
      if (loopSelection && (v.currentTime < selStart || v.currentTime >= selEnd)) {
        v.currentTime = selStart
      }
      v.play().catch(() => {})
    } else {
      v.pause()
    }
  }

  const seekTo = (t) => {
    const v = videoRef.current
    const clamped = Math.max(0, Math.min(duration || 99999, Number(t) || 0))
    setCurrentTime(clamped)
    if (v) v.currentTime = clamped
  }

  const markStartAtCurrent = () => {
    const t = Number(currentTime.toFixed(1))
    setSelStart(t)
    if (selEnd <= t) {
      setSelEnd(Math.min(duration || t + 30, Number((t + 15).toFixed(1))))
    }
  }

  const markEndAtCurrent = () => {
    const t = Number(currentTime.toFixed(1))
    if (t <= selStart) {
      setSelStart(Math.max(0, Number((t - 15).toFixed(1))))
    }
    setSelEnd(t)
  }

  const handleTimeUpdate = () => {
    const v = videoRef.current
    if (!v) return
    const t = v.currentTime
    setCurrentTime(t)
    if (loopSelection && !v.paused && t >= selEnd) {
      v.currentTime = selStart
    }
  }

  const handleLoadedMetadata = () => {
    const v = videoRef.current
    if (!v) return
    const dur = Number(v.duration) || 0
    setDuration(dur)
    if (dur > 0) {
      setSelStart(0)
      setSelEnd(Math.min(dur, 30))
    }
  }

  // Timeline drag logic
  const timeFromPointer = (clientX) => {
    const el = timelineRef.current
    if (!el || !duration) return 0
    const rect = el.getBoundingClientRect()
    const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width))
    return Number((ratio * duration).toFixed(1))
  }

  React.useEffect(() => {
    if (!draggingHandle) return
    const onMove = (e) => {
      const t = timeFromPointer(e.clientX)
      if (draggingHandle === "start") {
        setSelStart(Math.min(t, Math.max(0, selEnd - 0.5)))
      } else if (draggingHandle === "end") {
        setSelEnd(Math.max(t, Math.min(duration, selStart + 0.5)))
      } else if (draggingHandle === "seek") {
        seekTo(t)
      }
    }
    const onUp = () => setDraggingHandle(null)
    window.addEventListener("pointermove", onMove)
    window.addEventListener("pointerup", onUp)
    return () => {
      window.removeEventListener("pointermove", onMove)
      window.removeEventListener("pointerup", onUp)
    }
  }, [draggingHandle, selStart, selEnd, duration])

  const addOrUpdateSegment = () => {
    const s = Math.max(0, Number(selStart) || 0)
    const e = Number(selEnd) || 0
    if (e <= s) {
      alert("End time must be greater than Start time.")
      return
    }

    if (editingQueueId) {
      setQueue((prev) =>
        prev.map((item) =>
          item.id === editingQueueId
            ? {
                ...item,
                start: s,
                end: e,
                title: selTitle.trim() || item.title,
                overwrite_clip_id: overwriteClipId,
                overwrite: overwriteOriginal,
              }
            : item
        )
      )
      setEditingQueueId(null)
      setSelTitle("")
      setOverwriteClipId(null)
      setOverwriteOriginal(false)
      return
    }

    const nextNum = queue.length + 1
    setQueue((prev) => [
      ...prev,
      {
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        start: s,
        end: e,
        title: selTitle.trim() || `Custom Clip #${nextNum}`,
        overwrite_clip_id: overwriteClipId,
        overwrite: overwriteOriginal,
      },
    ])
    setSelTitle("")
    setOverwriteClipId(null)
    setOverwriteOriginal(false)
  }

  const loadQueueItemIntoEditor = (item) => {
    setEditingQueueId(item.id)
    setSelStart(item.start)
    setSelEnd(item.end)
    setSelTitle(item.title)
    setOverwriteClipId(item.overwrite_clip_id || null)
    setOverwriteOriginal(Boolean(item.overwrite))
    seekTo(item.start)
  }

  const loadExistingManifest = (clip) => {
    setSelStart(Number(clip.source_start.toFixed(1)))
    setSelEnd(Number(clip.source_end.toFixed(1)))
    setSelTitle(clip.title || clip.clip_id)
    setOverwriteClipId(clip.clip_id)
    setOverwriteOriginal(false)
    setEditingQueueId(null)
    seekTo(clip.source_start)
  }

  const resolveFontFile = () => {
    const fontMapping = {
      Montserrat: "Montserrat-ExtraBold.ttf",
      Anton: "Anton-Regular.ttf",
      "Bebas Neue": "BebasNeue-Regular.ttf",
      Poppins: "Poppins-ExtraBold.ttf",
      Inter: "Inter-Bold.ttf",
    }
    const matched = availableFonts.find((f) => {
      const fam = f
        .replace(/\.(ttf|otf)$/i, "")
        .replace(/-(Regular|Bold|ExtraBold)$/i, "")
        .replace(/([a-z])([A-Z])/g, "$1 $2")
      return f === fontFamily || fam === fontFamily
    })
    return matched || fontMapping[fontFamily] || (fontFamily?.endsWith(".ttf") ? fontFamily : "Montserrat-ExtraBold.ttf")
  }

  const pollCustomStatus = () => {
    if (pollRef.current) clearInterval(pollRef.current)
    pollRef.current = setInterval(async () => {
      try {
        const res = await fetch("/api/custom-clips/status")
        const data = await res.json()
        setRenderState(data)
        if (data.status === "completed" || data.status === "error" || data.status === "cancelled") {
          clearInterval(pollRef.current)
          pollRef.current = null
          if (data.status === "completed" && onRefreshGallery) {
            onRefreshGallery()
          }
        }
      } catch (err) {
        console.error("Custom status poll error:", err)
      }
    }, 1000)
  }

  const startCustomRender = async () => {
    if (!videoPath) {
      alert("Please select a source video first.")
      return
    }

    const segmentsToRender =
      queue.length > 0
        ? queue.map((q) => ({
            start: q.start,
            end: q.end,
            title: q.title,
            margin_sec: manualMargin,
            overwrite_clip_id: q.overwrite_clip_id || null,
            overwrite: Boolean(q.overwrite),
          }))
        : [
            {
              start: Number(selStart) || 0,
              end: Number(selEnd) || 0,
              title: selTitle.trim() || "Custom Clip #1",
              margin_sec: manualMargin,
              overwrite_clip_id: overwriteClipId,
              overwrite: overwriteOriginal,
            },
          ]

    const sfxAsManual = nleSfx.map((s) => ({
      id: s.id,
      start_sec: s.start_sec,
      end_sec: s.end_sec,
      event_type: "custom",
      target: "full_video",
      vfx: [],
      sfx: [{ sfx_id: s.sfx_id, offset_sec: 0.0, gain_db: s.gain_db ?? -5.0 }],
    }))
    const mergedEffectsConfig = {
      ...(effectsConfig || {}),
      manual_effects: [...(effectsConfig?.manual_effects || []), ...sfxAsManual],
    }

    const payload = {
      video_path: videoPath,
      segments: segmentsToRender,
      include_captions: includeCaptions,
      caption_overrides: includeCaptions && nleCaptions.length > 0 ? nleCaptions : undefined,
      clip_margin: manualMargin,
      layout: webcamSplit ? "streamer_split" : fallbackLayout,
      aspect_ratio: aspectRatio,
      streamer_layout_enabled: webcamSplit,
      cam_placement: camPlacement,
      streamer_mode: streamerMode,
      manual_cam_box: streamerMode === "manual" ? manualCamBox : null,
      manual_game_box: streamerMode === "manual" ? manualGameBox : null,
      font_file: resolveFontFile(),
      font_size: fontSize,
      primary_color: primaryColor,
      active_color: activeColor,
      emphasis_color: emphasisColor,
      stroke_color: strokeColor,
      stroke_width: parseInt(strokeWidth, 10) || 2,
      rotation_angle: rotationAngle,
      random_flip: randomFlip,
      bg_mode: bgMode,
      auto_detect_emphasis: autoEmphasis,
      selected_track_id: ostSelect,
      music_level_db: musicLevel,
      effects_flash: fxFlash,
      effects_progress: fxProgress,
      hook_zoom: fxZoom ? 1.12 : 1.0,
      effects_config: mergedEffectsConfig,
      promo_config: promoConfig,
    }

    try {
      const res = await fetch("/api/custom-clips/render", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      })
      const data = await res.json()
      if (!res.ok) {
        alert(data.detail || "Failed to start custom clip render.")
        return
      }
      setRenderState((prev) => ({
        ...prev,
        status: "processing",
        stage: "Starting custom render...",
        progress: 5,
      }))
      pollCustomStatus()
    } catch (err) {
      alert("Failed to start custom render: " + err)
    }
  }

  const stopCustomRender = async () => {
    try {
      await fetch("/api/custom-clips/stop", { method: "POST" })
    } catch (err) {
      console.error("Failed to stop custom render:", err)
    }
  }

  const startPct = duration > 0 ? (selStart / duration) * 100 : 0
  const endPct = duration > 0 ? (selEnd / duration) * 100 : 0

  // Real-time Clip Configuration + Active Effects Layout Preview Renderer
  const drawLayoutPreview = React.useCallback(() => {
    const video = videoRef.current
    const canvas = layoutCanvasRef.current
    if (!video || !canvas || previewLayoutMode !== "output" || video.readyState < 2) return
    const vw = video.videoWidth || 1920
    const vh = video.videoHeight || 1080

    const ratioMap = {
      "9:16": [270, 480],
      "4:5": [360, 450],
      "1:1": [420, 420],
      "16:9": [640, 360],
    }
    const [cw, ch] = ratioMap[aspectRatio] || [270, 480]
    if (canvas.width !== cw) canvas.width = cw
    if (canvas.height !== ch) canvas.height = ch

    const ctx = canvas.getContext("2d")
    ctx.clearRect(0, 0, cw, ch)

    const relT = (video.currentTime || 0) - selStart
    const activeManual = (effectsConfig?.manual_effects || []).filter(
      (ev) => relT >= Number(ev.start_sec) && relT <= Number(ev.end_sec)
    )

    const computeFxTransform = (scope) => {
      let zoom = 1.0
      let shakeX = 0
      let shakeY = 0
      let rotRad = 0
      let filterParts = []
      let overlay = null
      let magnify = false
      let speedlines = false

      for (const ev of activeManual) {
        if (ev.target !== "both" && ev.target !== scope) continue
        const dur = Math.max(0.1, Number(ev.end_sec) - Number(ev.start_sec))
        const p = Math.max(0, Math.min(1, (relT - Number(ev.start_sec)) / dur))
        const eid = ev.effect_id || "zoom_in"
        if (eid === "zoom_in" || eid === "crash_zoom") {
          const ease = p < 0.75 ? Math.sin((p / 0.75) * (Math.PI / 2)) : 1 - (p - 0.75) / 0.25
          zoom = Math.max(zoom, 1 + (eid === "crash_zoom" ? 0.38 : 0.25) * ease)
        } else if (eid === "magnifying" || eid === "big_face_pop") {
          magnify = true
        } else if (eid === "camera_shake" || eid === "shockwave_ripple") {
          shakeX += Math.sin(relT * 45) * 6
          shakeY += Math.cos(relT * 52) * 6
        } else if (eid === "dutch_tilt") {
          rotRad = Math.sin(p * Math.PI) * 0.14
        } else if (eid === "horror_grade") {
          filterParts.push("saturate(0.35) contrast(1.25) brightness(0.85)")
        } else if (eid === "night_vision") {
          filterParts.push("sepia(1) hue-rotate(70deg) saturate(2.5) contrast(1.2)")
        } else if (eid === "hype_glow") {
          filterParts.push("saturate(1.45) contrast(1.1) brightness(1.08)")
        } else if (eid === "vhs_retro" || eid === "rgb_glitch") {
          filterParts.push("contrast(1.18) saturate(1.25)")
          shakeX += Math.sin(relT * 60) * 3
        } else if (eid === "vignette") {
          overlay = "vignette"
        } else if (eid === "red_horror_vignette") {
          overlay = "red_vignette"
        } else if (eid === "white_flash" && p < 0.35) {
          overlay = "white_flash"
        } else if (eid === "invert_flash" && p < 0.35) {
          filterParts.push("invert(1)")
        } else if (eid === "speedlines") {
          speedlines = true
        }
      }
      return { zoom, shakeX, shakeY, rotRad, filterStr: filterParts.join(" ") || "none", overlay, magnify, speedlines }
    }

    const drawRegionWithFx = (sx, sy, sw, sh, dx, dy, dw, dh, fx) => {
      ctx.save()
      ctx.beginPath()
      ctx.rect(dx, dy, dw, dh)
      ctx.clip()
      ctx.filter = fx.filterStr
      const cx = dx + dw / 2 + fx.shakeX
      const cy = dy + dh / 2 + fx.shakeY
      ctx.translate(cx, cy)
      if (fx.rotRad) ctx.rotate(fx.rotRad)
      if (fx.zoom !== 1.0) ctx.scale(fx.zoom, fx.zoom)
      const cover = Math.max(dw / Math.max(1, sw), dh / Math.max(1, sh))
      const rw = sw * cover
      const rh = sh * cover
      ctx.drawImage(video, sx, sy, sw, sh, -rw / 2, -rh / 2, rw, rh)
      ctx.restore()

      if (fx.magnify) {
        const rad = Math.min(dw, dh) * 0.28
        const mx = dx + dw / 2
        const my = dy + dh / 2
        ctx.save()
        ctx.beginPath()
        ctx.arc(mx, my, rad, 0, Math.PI * 2)
        ctx.clip()
        const cover = Math.max(dw / Math.max(1, sw), dh / Math.max(1, sh)) * 1.65
        const rw = sw * cover
        const rh = sh * cover
        ctx.drawImage(video, sx, sy, sw, sh, mx - rw / 2, my - rh / 2, rw, rh)
        ctx.restore()
        ctx.save()
        ctx.strokeStyle = "#ffffff"
        ctx.lineWidth = 2.5
        ctx.beginPath()
        ctx.arc(mx, my, rad, 0, Math.PI * 2)
        ctx.stroke()
        ctx.restore()
      }

      if (fx.speedlines) {
        const mx = dx + dw / 2
        const my = dy + dh / 2
        ctx.save()
        ctx.strokeStyle = "rgba(255,255,255,0.45)"
        ctx.lineWidth = 1.5
        for (let i = 0; i < 24; i++) {
          const ang = (i / 24) * Math.PI * 2 + relT * 3
          ctx.beginPath()
          ctx.moveTo(mx + Math.cos(ang) * Math.min(dw, dh) * 0.28, my + Math.sin(ang) * Math.min(dw, dh) * 0.28)
          ctx.lineTo(mx + Math.cos(ang) * dw, my + Math.sin(ang) * dh)
          ctx.stroke()
        }
        ctx.restore()
      }

      if (fx.overlay === "vignette" || fx.overlay === "red_vignette") {
        const grad = ctx.createRadialGradient(dx + dw / 2, dy + dh / 2, Math.min(dw, dh) * 0.2, dx + dw / 2, dy + dh / 2, Math.max(dw, dh) * 0.65)
        grad.addColorStop(0, "rgba(0,0,0,0)")
        grad.addColorStop(1, fx.overlay === "red_vignette" ? "rgba(180,0,0,0.75)" : "rgba(0,0,0,0.82)")
        ctx.fillStyle = grad
        ctx.fillRect(dx, dy, dw, dh)
      } else if (fx.overlay === "white_flash") {
        ctx.fillStyle = "rgba(255,255,255,0.55)"
        ctx.fillRect(dx, dy, dw, dh)
      }
    }

    if (webcamSplit) {
      ctx.save()
      ctx.filter = "blur(10px) brightness(0.42)"
      const bgScale = Math.max(cw / vw, ch / vh)
      const bw = vw * bgScale
      const bh = vh * bgScale
      ctx.drawImage(video, (cw - bw) / 2, (ch - bh) / 2, bw, bh)
      ctx.restore()

      const camBox = Array.isArray(manualCamBox) && manualCamBox.length === 4
        ? manualCamBox
        : [0, 0, Math.round(vw * 0.28), Math.round(vh * 0.30)]
      const gameBox = Array.isArray(manualGameBox) && manualGameBox.length === 4
        ? manualGameBox
        : [0, 0, vw, vh]

      const camH = Math.round(ch * 0.36)
      const gameH = ch - camH
      const camY = camPlacement === "bottom" ? gameH : 0
      const gameY = camPlacement === "bottom" ? 0 : camH

      const [gx, gy, gw, gh] = gameBox
      const [cx, cy, camW, camSrcH] = camBox
      drawRegionWithFx(gx, gy, gw, gh, 0, gameY, cw, gameH, computeFxTransform("full_video"))
      drawRegionWithFx(cx, cy, camW, camSrcH, 0, camY, cw, camH, computeFxTransform("facecam"))

      ctx.fillStyle = "rgba(255,255,255,0.22)"
      ctx.fillRect(0, camPlacement === "bottom" ? gameH - 1 : camH - 1, cw, 2)
    } else {
      const fx = computeFxTransform("facecam")
      const fullFx = computeFxTransform("full_video")
      const mergedFx = activeManual.some((e) => e.target === "facecam" || e.target === "both") ? fx : fullFx
      drawRegionWithFx(0, 0, vw, vh, 0, 0, cw, ch, mergedFx)
    }

    // Live NLE Captions overlay on Output Layout canvas
    if (includeCaptions && nleCaptions.length > 0) {
      const activeCap = nleCaptions.find((c) => relT >= Number(c.start_sec) && relT <= Number(c.end_sec))
      if (activeCap?.text) {
        const capY = webcamSplit ? Math.round(ch * 0.405) : Math.round(ch * 0.72)
        const scaledFont = Math.max(14, Math.round((Number(fontSize) || 68) * (cw / 1080)))
        ctx.save()
        ctx.font = `900 ${scaledFont}px ${fontFamily || "Montserrat"}, sans-serif`
        ctx.textAlign = "center"
        ctx.textBaseline = "middle"
        ctx.lineJoin = "round"
        ctx.lineWidth = Math.max(2, Math.round((Number(strokeWidth) || 4) * 0.8))
        ctx.strokeStyle = strokeColor || "#000000"
        ctx.strokeText(activeCap.text.toUpperCase(), cw / 2, capY, cw - 24)
        ctx.fillStyle = primaryColor || "#FFFFFF"
        ctx.fillText(activeCap.text.toUpperCase(), cw / 2, capY, cw - 24)
        ctx.restore()
      }
    }
  }, [previewLayoutMode, aspectRatio, webcamSplit, camPlacement, manualCamBox, manualGameBox, selStart, effectsConfig, includeCaptions, nleCaptions, fontFamily, fontSize, primaryColor, strokeColor, strokeWidth])

  React.useEffect(() => {
    drawLayoutPreview()
  }, [drawLayoutPreview, currentTime])

  React.useEffect(() => {
    if (!isPlaying || previewLayoutMode !== "output") return
    let rafId = 0
    const tick = () => {
      drawLayoutPreview()
      rafId = requestAnimationFrame(tick)
    }
    rafId = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(rafId)
  }, [isPlaying, previewLayoutMode, drawLayoutPreview])
  const playheadPct = duration > 0 ? (currentTime / duration) * 100 : 0
  const selDuration = Math.max(0, selEnd - selStart)

  return (
    <div className="flex-1 overflow-y-auto p-4 space-y-3">
      {/* Header Row */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <Scissors className="w-5 h-5 text-[var(--color-accent)]" />
            <h1 className="text-xl font-bold tracking-tight">Custom Editor</h1>
            <Badge variant="outline" className="text-[10px]">
              {editorMode === "advanced" ? "Multi-track" : "Manual selection"}
            </Badge>
          </div>
          <p className="text-xs text-[var(--color-muted)] mt-1">
            {editorMode === "advanced" ? "Import media, arrange tracks and export your sequence." : "Mark moments and render individual clips with your studio presets."}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1 bg-[var(--color-surface)] p-1 rounded-lg border border-[var(--color-line)]">
            <button
              type="button"
              onClick={() => setEditorMode("quick")}
              className={`px-3 py-1 rounded-md text-xs font-semibold transition ${
                editorMode === "quick"
                  ? "bg-[var(--color-accent)] text-black shadow-sm"
                  : "text-[var(--color-muted)] hover:text-[var(--color-text)]"
              }`}
            >
              Quick Clip
            </button>
            <button
              type="button"
              onClick={() => setEditorMode("advanced")}
              className={`px-3 py-1 rounded-md text-xs font-semibold transition ${
                editorMode === "advanced"
                  ? "bg-[var(--color-accent)] text-black shadow-sm"
                  : "text-[var(--color-muted)] hover:text-[var(--color-text)]"
              }`}
            >
              Video Editor
            </button>
          </div>
          <Button variant="outline" size="sm" onClick={onOpenLocalVideos}>
            <Folder className="w-4 h-4 mr-2" />
            {sourceFileName ? `Source: ${sourceFileName}` : "Select Source Video"}
          </Button>
        </div>
      </div>

      {editorMode === "advanced" ? (
        <AdvancedVideoEditor
          initialVideoPath={videoPath}
          initialSourceName={sourceFileName}
          initialAspectRatio={aspectRatio}
          initialSelStart={selStart}
          initialSelEnd={selEnd}
          initialDuration={duration}
          initialCaptions={nleCaptions}
          initialEffects={effectsConfig?.manual_effects || []}
          showEnergyTimeline={showEnergyTimeline}
          onToggleEnergyTimeline={handleToggleEnergyTimeline}
        />
      ) : (
        <>

      {/* Main Grid: Studio Config (Left 3) + Video Trimmer (Center 5) + Queue & Render Controls (Right 4) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
        <div className="lg:col-span-3">
          <StudioConfigPanel
            videoPath={videoPath}
            aspectRatio={aspectRatio}
            setAspectRatio={setAspectRatio}
            fallbackLayout={fallbackLayout}
            setFallbackLayout={setFallbackLayout}
            webcamSplit={webcamSplit}
            setWebcamSplit={setWebcamSplit}
            camPlacement={camPlacement}
            setCamPlacement={setCamPlacement}
            streamerMode={streamerMode}
            setStreamerMode={setStreamerMode}
            manualCamBox={manualCamBox}
            setManualCamBox={setManualCamBox}
            manualGameBox={manualGameBox}
            setManualGameBox={setManualGameBox}
            availableFonts={availableFonts}
            fontFamily={fontFamily}
            setFontFamily={setFontFamily}
            fontSize={fontSize}
            setFontSize={setFontSize}
            primaryColor={primaryColor}
            setPrimaryColor={setPrimaryColor}
            activeColor={activeColor}
            setActiveColor={setActiveColor}
            emphasisColor={emphasisColor}
            setEmphasisColor={setEmphasisColor}
            strokeColor={strokeColor}
            setStrokeColor={setStrokeColor}
            rotationAngle={rotationAngle}
            setRotationAngle={setRotationAngle}
            randomFlip={randomFlip}
            setRandomFlip={setRandomFlip}
            bgMode={bgMode}
            setBgMode={setBgMode}
            strokeWidth={strokeWidth}
            setStrokeWidth={setStrokeWidth}
            autoEmphasis={autoEmphasis}
            setAutoEmphasis={setAutoEmphasis}
            ostSelect={ostSelect}
            setOstSelect={setOstSelect}
            musicLevel={musicLevel}
            setMusicLevel={setMusicLevel}
            fxFlash={fxFlash}
            setFxFlash={setFxFlash}
            fxProgress={fxProgress}
            setFxProgress={setFxProgress}
            fxZoom={fxZoom}
            setFxZoom={setFxZoom}
            effectsConfig={effectsConfig}
            setEffectsConfig={setEffectsConfig}
            playheadRelSec={Math.max(0, currentTime - selStart)}
            promoConfig={promoConfig}
            setPromoConfig={setPromoConfig}
            onOpenCaptionPlayground={onOpenCaptionPlayground}
            onOpenPromoPlayground={onOpenPromoPlayground}
          />
        </div>

        {/* Center 5 cols: Video Player + Dual-Handle Timeline + Start/End Editor */}
        <Card className="lg:col-span-5 border-[var(--color-line)] bg-[var(--color-card)]">
          <CardContent className="p-4 space-y-4">
            {!videoPath ? (
              <div className="aspect-video rounded-xl border border-dashed border-[var(--color-line)] bg-[var(--color-surface)] flex flex-col items-center justify-center gap-3 p-6 text-center">
                <Scissors className="w-8 h-8 text-[var(--color-muted)]" />
                <div className="text-sm font-medium">No source video selected</div>
                <p className="text-xs text-[var(--color-muted)] max-w-sm">
                  Pick a local video or paste its path below to scrub and select custom clip moments.
                </p>
                <div className="flex items-center gap-2 w-full max-w-md">
                  <Input
                    placeholder="Paste full path to video.mp4..."
                    value={videoPath}
                    onChange={(e) => {
                      setVideoPath(e.target.value)
                      const parts = e.target.value.split(/[\\/]/)
                      setSourceFileName(parts[parts.length - 1] || "")
                    }}
                  />
                  <Button size="sm" onClick={onOpenLocalVideos}>
                    Browse
                  </Button>
                </div>
              </div>
            ) : (
              <>
                {/* Source / Live Layout Video Player */}
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-[10px]">
                    <span className="font-semibold text-[var(--color-muted)]">
                      {previewLayoutMode === "output"
                        ? `Live Preview: ${aspectRatio}${webcamSplit ? ` · Streamer Split (${camPlacement} cam)` : ` · ${fallbackLayout || "Vertical Crop"}`}`
                        : "Source Video (Original)"}
                    </span>
                    <div className="flex items-center gap-1 bg-[var(--color-surface)] p-0.5 rounded-md border border-[var(--color-line)]">
                      <button
                        type="button"
                        onClick={() => setPreviewLayoutMode("output")}
                        className={`px-2 py-0.5 rounded text-[10px] font-semibold transition ${
                          previewLayoutMode === "output"
                            ? "bg-[var(--color-accent)] text-black"
                            : "text-[var(--color-muted)] hover:text-[var(--color-text)]"
                        }`}
                      >
                        Output Layout
                      </button>
                      <button
                        type="button"
                        onClick={() => setPreviewLayoutMode("source")}
                        className={`px-2 py-0.5 rounded text-[10px] font-semibold transition ${
                          previewLayoutMode === "source"
                            ? "bg-[var(--color-accent)] text-black"
                            : "text-[var(--color-muted)] hover:text-[var(--color-text)]"
                        }`}
                      >
                        Source
                      </button>
                    </div>
                  </div>
                  <div className="relative rounded-xl overflow-hidden bg-black aspect-video flex items-center justify-center">
                    <video
                      ref={videoRef}
                      src={streamUrl}
                      className={`w-full h-full object-contain ${previewLayoutMode === "output" ? "opacity-0 pointer-events-none absolute inset-0" : ""}`}
                      onLoadedMetadata={() => {
                        handleLoadedMetadata()
                        drawLayoutPreview()
                      }}
                      onTimeUpdate={handleTimeUpdate}
                      onSeeked={drawLayoutPreview}
                      onPlay={() => setIsPlaying(true)}
                      onPause={() => setIsPlaying(false)}
                      controls={false}
                    />
                    {previewLayoutMode === "output" && (
                      <canvas
                        ref={layoutCanvasRef}
                        className="max-w-full max-h-full h-full object-contain rounded-lg shadow-lg"
                      />
                    )}
                    <div className="absolute bottom-2 left-2 px-2 py-1 rounded bg-black/70 text-[11px] font-mono text-white">
                      {formatTime(currentTime)} / {formatTime(duration)}
                    </div>
                  </div>
                </div>

                {/* Optional Hype & Idle Energy Timeline Layer */}
                {showEnergyTimeline && (
                  <EnergyTimelineGraph
                    videoPath={videoPath}
                    duration={duration}
                    currentTime={currentTime}
                    selStart={selStart}
                    selEnd={selEnd}
                    onSeek={seekTo}
                  />
                )}

                {/* Interactive Dual-Handle Range Scrubber */}
                <div className="space-y-2">
                  <div
                    ref={timelineRef}
                    onPointerDown={(e) => {
                      if (e.target === timelineRef.current) {
                        setDraggingHandle("seek")
                        seekTo(timeFromPointer(e.clientX))
                      }
                    }}
                    className="relative h-9 rounded-lg bg-[var(--color-surface)] border border-[var(--color-line)] cursor-pointer select-none overflow-hidden"
                  >
                    {/* Selected Region Highlight */}
                    <div
                      className="absolute top-0 bottom-0 bg-[var(--color-accent)]/25 border-x-2 border-[var(--color-accent)] pointer-events-none"
                      style={{
                        left: `${startPct}%`,
                        width: `${Math.max(0, endPct - startPct)}%`,
                      }}
                    />

                    {/* Start Handle */}
                    <div
                      onPointerDown={(e) => {
                        e.stopPropagation()
                        setDraggingHandle("start")
                      }}
                      title="Drag Start (In)"
                      className="absolute top-0 bottom-0 w-1.5 -ml-[3px] bg-[var(--color-accent)] hover:w-2 hover:-ml-1 transition-all cursor-ew-resize flex items-center justify-center z-10"
                      style={{ left: `${startPct}%` }}
                    >
                      <span className="w-px h-3.5 bg-white/90 rounded" />
                    </div>

                    {/* End Handle */}
                    <div
                      onPointerDown={(e) => {
                        e.stopPropagation()
                        setDraggingHandle("end")
                      }}
                      title="Drag End (Out)"
                      className="absolute top-0 bottom-0 w-1.5 -ml-[3px] bg-[var(--color-accent)] hover:w-2 hover:-ml-1 transition-all cursor-ew-resize flex items-center justify-center z-10"
                      style={{ left: `${endPct}%` }}
                    >
                      <span className="w-px h-3.5 bg-white/90 rounded" />
                    </div>

                    {/* Playhead */}
                    <div
                      className="absolute top-0 bottom-0 w-0.5 bg-white pointer-events-none z-20"
                      style={{ left: `${playheadPct}%` }}
                    />
                  </div>

                  {/* Playback & Mark In/Out Toolbar */}
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5">
                      <Button size="sm" variant="secondary" onClick={togglePlay}>
                        {isPlaying ? <Pause className="w-3.5 h-3.5 mr-1" /> : <Play className="w-3.5 h-3.5 mr-1" />}
                        {isPlaying ? "Pause" : "Play"}
                      </Button>
                      <Button size="sm" variant="outline" onClick={markStartAtCurrent} title="Shortcut: I">
                        Set Start (I)
                      </Button>
                      <Button size="sm" variant="outline" onClick={markEndAtCurrent} title="Shortcut: O">
                        Set End (O)
                      </Button>
                      <Button
                        size="sm"
                        variant={loopSelection ? "default" : "outline"}
                        onClick={() => {
                          const next = !loopSelection
                          setLoopSelection(next)
                          if (next) {
                            seekTo(selStart)
                            videoRef.current?.play().catch(() => {})
                          }
                        }}
                      >
                        <Repeat className="w-3.5 h-3.5 mr-1" />
                        Preview Loop
                      </Button>
                    </div>

                    <div className="flex items-center gap-2">
                      <label className="flex items-center gap-1.5 px-2 py-1 rounded-md border border-[var(--color-line)] bg-[var(--color-surface)] text-[11px] font-medium cursor-pointer select-none">
                        <Activity className="w-3.5 h-3.5 text-[var(--color-accent)]" />
                        <span>Energy Timeline</span>
                        <Switch
                          checked={showEnergyTimeline}
                          onCheckedChange={handleToggleEnergyTimeline}
                        />
                      </label>
                      <Badge variant="secondary" className="font-mono text-xs">
                        <Clock className="w-3 h-3 mr-1" />
                        Selected: {selDuration.toFixed(1)}s
                      </Badge>
                    </div>
                  </div>
                </div>

                {/* Multi-Track NLE Video Editor Timeline */}
                <NleTimelineEditor
                  videoPath={videoPath}
                  selStart={selStart}
                  selEnd={selEnd}
                  currentTime={currentTime}
                  onSeekClipRel={(relSec) => seekTo(selStart + relSec)}
                  aspectRatio={aspectRatio}
                  webcamSplit={webcamSplit}
                  camPlacement={camPlacement}
                  ostSelect={ostSelect}
                  includeCaptions={includeCaptions}
                  effectsConfig={effectsConfig}
                  setEffectsConfig={setEffectsConfig}
                  nleCaptions={nleCaptions}
                  setNleCaptions={setNleCaptions}
                  nleSfx={nleSfx}
                  setNleSfx={setNleSfx}
                />

                {/* Manual Start / End Numeric Trim Controls */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-[var(--color-line)]">
                  <div className="space-y-1.5">
                    <label className="text-[11px] font-semibold text-[var(--color-muted)]">
                      Start Time (seconds) — {formatTime(selStart)}
                    </label>
                    <div className="flex items-center gap-1">
                      <Button size="sm" variant="outline" onClick={() => setSelStart(Math.max(0, Number((selStart - 1).toFixed(1))))}>-1s</Button>
                      <Button size="sm" variant="outline" onClick={() => setSelStart(Math.max(0, Number((selStart - 0.1).toFixed(1))))}>-0.1</Button>
                      <Input
                        type="number"
                        step="0.1"
                        min={0}
                        max={selEnd}
                        value={selStart}
                        onChange={(e) => setSelStart(Math.max(0, Number(e.target.value) || 0))}
                        className="font-mono text-xs"
                      />
                      <Button size="sm" variant="outline" onClick={() => setSelStart(Math.min(selEnd - 0.5, Number((selStart + 0.1).toFixed(1))))}>+0.1</Button>
                      <Button size="sm" variant="outline" onClick={() => setSelStart(Math.min(selEnd - 0.5, Number((selStart + 1).toFixed(1))))}>+1s</Button>
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <label className="text-[11px] font-semibold text-[var(--color-muted)]">
                      End Time (seconds) — {formatTime(selEnd)}
                    </label>
                    <div className="flex items-center gap-1">
                      <Button size="sm" variant="outline" onClick={() => setSelEnd(Math.max(selStart + 0.5, Number((selEnd - 1).toFixed(1))))}>-1s</Button>
                      <Button size="sm" variant="outline" onClick={() => setSelEnd(Math.max(selStart + 0.5, Number((selEnd - 0.1).toFixed(1))))}>-0.1</Button>
                      <Input
                        type="number"
                        step="0.1"
                        min={selStart}
                        max={duration || undefined}
                        value={selEnd}
                        onChange={(e) => setSelEnd(Number(e.target.value) || 0)}
                        className="font-mono text-xs"
                      />
                      <Button size="sm" variant="outline" onClick={() => setSelEnd(Math.min(duration || 99999, Number((selEnd + 0.1).toFixed(1))))}>+0.1</Button>
                      <Button size="sm" variant="outline" onClick={() => setSelEnd(Math.min(duration || 99999, Number((selEnd + 1).toFixed(1))))}>+1s</Button>
                    </div>
                  </div>
                </div>

                {/* Title & Add to Queue */}
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <Input
                    placeholder="Optional clip title (e.g. Funny Story Hook)"
                    value={selTitle}
                    onChange={(e) => setSelTitle(e.target.value)}
                    className="flex-1 min-w-[180px]"
                  />
                  {overwriteClipId && (
                    <label className="flex items-center gap-1.5 text-xs text-[var(--color-muted)] cursor-pointer">
                      <Switch checked={overwriteOriginal} onCheckedChange={setOverwriteOriginal} />
                      Overwrite {overwriteClipId}
                    </label>
                  )}
                  <Button onClick={addOrUpdateSegment}>
                    {editingQueueId ? <Check className="w-4 h-4 mr-1.5" /> : <Plus className="w-4 h-4 mr-1.5" />}
                    {editingQueueId ? "Update Selection" : "Add Moment to Queue"}
                  </Button>
                  {editingQueueId && (
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => {
                        setEditingQueueId(null)
                        setSelTitle("")
                        setOverwriteClipId(null)
                        setOverwriteOriginal(false)
                      }}
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                    </Button>
                  )}
                </div>
              </>
            )}
          </CardContent>
        </Card>

        {/* Right 4 cols: Edit Existing Clip + Queue + Render */}
        <div className="lg:col-span-4 space-y-4">
          {/* Load Existing Clip Boundaries to Edit */}
          {galleryProjects.length > 0 && (
            <Card className="border-[var(--color-line)] bg-[var(--color-card)]">
              <CardContent className="p-4 space-y-2.5">
                <div className="flex items-center gap-2 text-xs font-semibold">
                  <Edit3 className="w-3.5 h-3.5 text-[var(--color-accent)]" />
                  <span>Edit Existing Clip Start / End</span>
                </div>
                <div className="flex gap-2">
                  <select
                    className="flex-1 h-8 rounded-md border border-[var(--color-line)] bg-[var(--color-surface)] px-2 text-xs"
                    value={selectedFolder}
                    onChange={(e) => setSelectedFolder(e.target.value)}
                  >
                    <option value="">Select project folder...</option>
                    {galleryProjects.map((p) => (
                      <option key={p.folder_name} value={p.folder_name}>
                        {p.display_name} ({p.clip_count})
                      </option>
                    ))}
                  </select>
                </div>
                {projectClips.length > 0 && (
                  <div className="max-h-28 overflow-y-auto space-y-1 pr-1">
                    {projectClips.map((c) => (
                      <button
                        key={c.clip_id}
                        onClick={() => loadExistingManifest(c)}
                        className="w-full flex items-center justify-between text-left px-2.5 py-1.5 rounded-lg bg-[var(--color-surface)] hover:bg-[var(--color-accent)]/15 text-xs transition"
                      >
                        <span className="truncate font-medium">{c.clip_id}: {c.title}</span>
                        <span className="font-mono text-[10px] text-[var(--color-muted)] shrink-0 ml-2">
                          {c.source_start.toFixed(1)}s - {c.source_end.toFixed(1)}s
                        </span>
                      </button>
                    ))}
                  </div>
                )}
              </CardContent>
            </Card>
          )}

          {/* Queued Moments */}
          <Card className="border-[var(--color-line)] bg-[var(--color-card)]">
            <CardContent className="p-4 space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-sm font-semibold">
                  Selected Moments ({queue.length})
                </span>
                {queue.length > 0 && (
                  <Button variant="ghost" size="sm" onClick={() => setQueue([])}>
                    Clear All
                  </Button>
                )}
              </div>

              {queue.length === 0 ? (
                <p className="text-xs text-[var(--color-muted)] py-3 text-center border border-dashed border-[var(--color-line)] rounded-lg">
                  Queue is empty — clicking <b>Create Custom Clips</b> will render your current [{formatTime(selStart)} – {formatTime(selEnd)}] selection directly, or add multiple moments to batch-render.
                </p>
              ) : (
                <div className="space-y-2 max-h-56 overflow-y-auto pr-1">
                  {queue.map((item, idx) => (
                    <div
                      key={item.id}
                      className="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-[var(--color-surface)] border border-[var(--color-line)]"
                    >
                      <button
                        onClick={() => loadQueueItemIntoEditor(item)}
                        className="text-left flex-1 min-w-0"
                        title="Click to edit start/end in player"
                      >
                        <div className="text-xs font-semibold truncate">
                          #{idx + 1} {item.title}
                        </div>
                        <div className="text-[11px] font-mono text-[var(--color-muted)]">
                          {formatTime(item.start)} → {formatTime(item.end)} ({(item.end - item.start).toFixed(1)}s)
                          {item.overwrite && item.overwrite_clip_id ? ` • Overwrites ${item.overwrite_clip_id}` : ""}
                        </div>
                      </button>
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => setQueue((prev) => prev.filter((q) => q.id !== item.id))}
                      >
                        <Trash2 className="w-3.5 h-3.5 text-rose-400" />
                      </Button>
                    </div>
                  ))}
                </div>
              )}

              {/* Inherited Studio Settings + Options */}
              <div className="pt-2 border-t border-[var(--color-line)] space-y-2.5">
                <div className="flex items-center justify-between text-xs">
                  <span>Include Kinetic Captions</span>
                  <Switch checked={includeCaptions} onCheckedChange={setIncludeCaptions} />
                </div>

                <div className="flex items-center justify-between text-xs">
                  <span>Lead-in Margin (seconds)</span>
                  <Input
                    type="number"
                    min={0}
                    max={25}
                    step={0.5}
                    value={manualMargin}
                    onChange={(e) => setManualMargin(Math.max(0, Number(e.target.value) || 0))}
                    className="w-20 h-7 text-xs font-mono"
                  />
                </div>

                <div className="text-[11px] text-[var(--color-muted)] bg-[var(--color-surface)] rounded-lg p-2">
                  Active Studio Preset: <b>{aspectRatio}</b> •{" "}
                  <b>{webcamSplit ? "Streamer Split" : fallbackLayout}</b> • Font{" "}
                  <b>{fontFamily}</b> • Music <b>{ostSelect}</b>
                </div>
              </div>

              {/* Action Button */}
              {renderState.status === "processing" ? (
                <Button variant="destructive" className="w-full" onClick={stopCustomRender}>
                  <Square className="w-4 h-4 mr-2" />
                  Stop Rendering
                </Button>
              ) : (
                <Button className="w-full" onClick={startCustomRender} disabled={!videoPath}>
                  <Sparkles className="w-4 h-4 mr-2" />
                  Create Custom {queue.length > 1 ? `Clips (${queue.length})` : "Clip"}
                </Button>
              )}

              {/* Progress & Logs */}
              {(renderState.status !== "idle" || renderState.logs?.length > 0) && (
                <div className="space-y-2 pt-2 border-t border-[var(--color-line)]">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-medium truncate">{renderState.stage}</span>
                    <span className="font-mono text-[11px]">{renderState.progress}%</span>
                  </div>
                  <Progress value={renderState.progress} />
                  {renderState.logs?.length > 0 && (
                    <div className="max-h-28 overflow-y-auto rounded-lg bg-black/40 p-2 font-mono text-[10px] text-[var(--color-muted)] space-y-0.5">
                      {renderState.logs.slice(-15).map((line, i) => (
                        <div key={i}>{line}</div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </CardContent>
          </Card>
        </div>
      </div>

      {/* Rendered Custom Clips Preview */}
      {renderState.completed_clips?.length > 0 && (
        <div className="space-y-3">
          <h2 className="text-sm font-semibold">Rendered Custom Clips</h2>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {renderState.completed_clips.map((clip) => (
              <Card key={clip.clip_id} className="border-[var(--color-line)] bg-[var(--color-card)] overflow-hidden">
                <video src={clip.mp4_url} controls className="w-full aspect-[9/16] max-h-72 bg-black object-contain" />
                <CardContent className="p-3 space-y-1">
                  <div className="text-xs font-semibold truncate">{clip.title}</div>
                  <div className="text-[11px] font-mono text-[var(--color-muted)]">
                    {clip.clip_id} • {clip.time_range} ({Number(clip.duration).toFixed(1)}s)
                  </div>
                </CardContent>
              </Card>
            ))}
          </div>
        </div>
      )}
        </>
      )}
    </div>
  )
}
