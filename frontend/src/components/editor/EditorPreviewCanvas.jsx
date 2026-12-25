import * as React from "react"
import { Play, Pause, SkipBack, SkipForward, ChevronLeft, ChevronRight } from "lucide-react"
import { Button } from "@/components/ui/button"
import { evaluateClipKeyframes } from "./useNleStore"

function formatTimecode(sec) {
  const s = Math.max(0, Number(sec) || 0)
  const m = Math.floor(s / 60)
  const rem = (s % 60).toFixed(2).padStart(5, "0")
  return `${String(m).padStart(2, "0")}:${rem}`
}

export function EditorPreviewCanvas({
  project,
  totalDuration,
  currentTime,
  isPlaying,
  playbackRate,
  previewQuality,
  selectedClipIds,
  onTogglePlay,
  onSeek,
  onChangePlaybackRate,
  onSelectClip,
  onUpdateClip,
}) {
  const canvasRef = React.useRef(null)
  const videoElsRef = React.useRef({}) // assetId -> HTMLVideoElement
  const [draggingOverlayId, setDraggingOverlayId] = React.useState(null)

  const assetsById = React.useMemo(() => {
    const map = {}
    for (const a of project.assets || []) map[a.id] = a
    return map
  }, [project.assets])

  // Find active video clip on V1 / V2 at currentTime
  const activeVideoClip = React.useMemo(() => {
    for (const tid of ["V1", "V2"]) {
      const tr = (project.tracks || []).find((t) => t.id === tid && t.visible !== false)
      if (!tr) continue
      const cl = tr.clips.find(
        (c) => currentTime >= c.timelineStart && currentTime <= c.timelineStart + c.duration
      )
      if (cl) return cl
    }
    return null
  }, [project.tracks, currentTime])

  const activeTextClips = React.useMemo(() => {
    const list = []
    for (const tr of project.tracks || []) {
      if (tr.type !== "text" || tr.visible === false) continue
      for (const cl of tr.clips) {
        if (currentTime >= cl.timelineStart && currentTime <= cl.timelineStart + cl.duration) {
          list.push(cl)
        }
      }
    }
    return list
  }, [project.tracks, currentTime])

  const activeEffectClips = React.useMemo(() => {
    const list = []
    for (const tr of project.tracks || []) {
      if (tr.type !== "effect" || tr.visible === false) continue
      for (const cl of tr.clips) {
        if (currentTime >= cl.timelineStart && currentTime <= cl.timelineStart + cl.duration) {
          list.push(cl)
        }
      }
    }
    return list
  }, [project.tracks, currentTime])

  // Sync hidden video elements to active clip source time
  React.useEffect(() => {
    for (const [id, video] of Object.entries(videoElsRef.current)) {
      if (id !== activeVideoClip?.assetId) {
        video.pause()
        video.removeAttribute("src")
        video.load()
        delete videoElsRef.current[id]
      }
    }
    if (!activeVideoClip) return
    const asset = assetsById[activeVideoClip.assetId]
    if (!asset?.src) return

    let vid = videoElsRef.current[asset.id]
    if (!vid) {
      vid = document.createElement("video")
      vid.src = asset.src
      vid.crossOrigin = "anonymous"
      vid.playsInline = true
      vid.preload = "metadata"
      videoElsRef.current[asset.id] = vid
    }
    const relT = Math.max(0, currentTime - activeVideoClip.timelineStart)
    const targetSrcTime = (activeVideoClip.sourceStart || 0) + relT * (activeVideoClip.speed || 1)
    vid.volume = Math.max(0, Math.min(1, activeVideoClip.volume ?? 1))
    vid.playbackRate = playbackRate * (activeVideoClip.speed || 1)

    if (Math.abs((vid.currentTime || 0) - targetSrcTime) > (isPlaying ? 0.18 : 0.001)) {
      try {
        vid.currentTime = targetSrcTime
      } catch {
        /* ignore */
      }
    }
    if (isPlaying && vid.paused) {
      vid.play().catch(() => {})
    } else if (!isPlaying && !vid.paused) {
      vid.pause()
    }
  }, [activeVideoClip, assetsById, currentTime, isPlaying, playbackRate])

  // Pause all videos when playback stops
  React.useEffect(() => {
    if (isPlaying) return
    Object.values(videoElsRef.current).forEach((v) => {
      if (v && !v.paused) v.pause()
    })
  }, [isPlaying])

  // Draw composition frame
  const drawFrame = React.useCallback(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const scaleFactor = previewQuality === "half" ? 0.65 : 1.0
    const dimsMap = {
      "9:16": [324, 576],
      "4:5": [400, 500],
      "2:3": [360, 540],
      "1:1": [460, 460],
      "16:9": [640, 360],
    }
    const [bw, bh] = dimsMap[project.aspectRatio] || [324, 576]
    const cw = Math.round(bw * scaleFactor)
    const ch = Math.round(bh * scaleFactor)
    if (canvas.width !== cw) canvas.width = cw
    if (canvas.height !== ch) canvas.height = ch

    const ctx = canvas.getContext("2d")
    ctx.fillStyle = "#08090d"
    ctx.fillRect(0, 0, cw, ch)

    if (activeVideoClip) {
      const asset = assetsById[activeVideoClip.assetId]
      const vid = asset ? videoElsRef.current[asset.id] : null
      if (vid && vid.readyState >= 2) {
        const relT = Math.max(0, currentTime - activeVideoClip.timelineStart)
        const kf = evaluateClipKeyframes(activeVideoClip, relT)
        let extraZoom = 1.0
        let shakeX = 0
        let shakeY = 0
        let filterParts = [
          `brightness(${1 + (activeVideoClip.brightness || 0)})`,
          `contrast(${activeVideoClip.contrast ?? 1})`,
          `saturate(${activeVideoClip.saturation ?? 1})`,
        ]
        for (const fx of activeEffectClips) {
          const eid = fx.effect_id
          if (eid === "zoom_in" || eid === "crash_zoom") extraZoom = Math.max(extraZoom, 1.22)
          if (eid === "camera_shake" || eid === "shockwave_ripple") {
            shakeX += Math.sin(currentTime * 45) * 5
            shakeY += Math.cos(currentTime * 52) * 5
          }
          if (eid === "horror_grade") filterParts.push("saturate(0.35) contrast(1.2)")
          if (eid === "night_vision") filterParts.push("sepia(1) hue-rotate(70deg) saturate(2.4)")
          if (eid === "hype_glow") filterParts.push("saturate(1.4) brightness(1.08)")
        }

        ctx.save()
        ctx.globalAlpha = Math.max(0, Math.min(1, kf.opacity))
        ctx.filter = filterParts.join(" ")
        ctx.translate((kf.xPct / 100) * cw + shakeX, (kf.yPct / 100) * ch + shakeY)
        if (kf.rotation) ctx.rotate((kf.rotation * Math.PI) / 180)
        const totalScale = kf.scale * extraZoom
        ctx.scale(totalScale, totalScale)

        const vw = vid.videoWidth || 1920
        const vh = vid.videoHeight || 1080
        const cover = Math.max(cw / vw, ch / vh)
        const dw = vw * cover
        const dh = vh * cover
        ctx.drawImage(vid, -dw / 2, -dh / 2, dw, dh)
        ctx.restore()
      }
    }

    // Draw active Text / Overlay layers + selection outlines
    for (const tc of activeTextClips) {
      const relT = Math.max(0, currentTime - tc.timelineStart)
      const kf = evaluateClipKeyframes(tc, relT)
      const tx = (kf.xPct / 100) * cw
      const ty = (kf.yPct / 100) * ch
      const fsize = Math.max(12, Math.round((tc.fontSize || 48) * (cw / 1080) * kf.scale))

      ctx.save()
      ctx.globalAlpha = Math.max(0, Math.min(1, kf.opacity))
      ctx.translate(tx, ty)
      if (kf.rotation) ctx.rotate((kf.rotation * Math.PI) / 180)
      ctx.font = `900 ${fsize}px Montserrat, sans-serif`
      ctx.textAlign = tc.align || "center"
      ctx.textBaseline = "middle"
      ctx.lineJoin = "round"
      ctx.lineWidth = Math.max(2, Math.round(fsize * 0.1))
      ctx.strokeStyle = tc.strokeColor || "#000000"
      ctx.strokeText(tc.text || "", 0, 0, cw - 20)
      ctx.fillStyle = tc.color || "#FFFFFF"
      ctx.fillText(tc.text || "", 0, 0, cw - 20)

      if (selectedClipIds.includes(tc.id)) {
        const metrics = ctx.measureText(tc.text || "")
        const bw = Math.min(cw - 16, metrics.width + 16)
        const bh = fsize + 14
        ctx.strokeStyle = "#22d3ee"
        ctx.lineWidth = 1.5
        ctx.setLineDash([4, 3])
        ctx.strokeRect(-bw / 2, -bh / 2, bw, bh)
      }
      ctx.restore()
    }
  }, [
    project.aspectRatio,
    previewQuality,
    activeVideoClip,
    activeTextClips,
    activeEffectClips,
    assetsById,
    currentTime,
    selectedClipIds,
  ])

  React.useEffect(() => {
    drawFrame()
    const video = videoElsRef.current[activeVideoClip?.assetId]
    if (!video) return
    video.addEventListener("loadeddata", drawFrame)
    video.addEventListener("seeked", drawFrame)
    return () => {
      video.removeEventListener("loadeddata", drawFrame)
      video.removeEventListener("seeked", drawFrame)
    }
  }, [drawFrame, activeVideoClip])

  React.useEffect(() => {
    const videos = videoElsRef.current
    return () => Object.values(videos).forEach(video => {
      video.pause()
      video.removeAttribute("src")
      video.load()
    })
  }, [])

  React.useEffect(() => {
    if (!isPlaying) return
    let raf = 0
    const loop = () => {
      drawFrame()
      raf = requestAnimationFrame(loop)
    }
    raf = requestAnimationFrame(loop)
    return () => cancelAnimationFrame(raf)
  }, [isPlaying, drawFrame])

  const handleCanvasPointerDown = (e) => {
    const canvas = canvasRef.current
    if (!canvas) return
    const rect = canvas.getBoundingClientRect()
    const xPct = ((e.clientX - rect.left) / Math.max(1, rect.width)) * 100
    const yPct = ((e.clientY - rect.top) / Math.max(1, rect.height)) * 100

    // Hit-test active text/overlay clips
    const hit = activeTextClips.find(
      (tc) => Math.abs((tc.xPct ?? 50) - xPct) < 22 && Math.abs((tc.yPct ?? 50) - yPct) < 12
    )
    if (hit) {
      onSelectClip?.(hit.id)
      setDraggingOverlayId(hit.id)
    } else if (activeVideoClip) {
      onSelectClip?.(activeVideoClip.id)
    }
  }

  React.useEffect(() => {
    if (!draggingOverlayId) return
    const onMove = (e) => {
      const canvas = canvasRef.current
      if (!canvas) return
      const rect = canvas.getBoundingClientRect()
      const xPct = Math.max(5, Math.min(95, ((e.clientX - rect.left) / Math.max(1, rect.width)) * 100))
      const yPct = Math.max(5, Math.min(95, ((e.clientY - rect.top) / Math.max(1, rect.height)) * 100))
      onUpdateClip?.(draggingOverlayId, { xPct: Math.round(xPct), yPct: Math.round(yPct) }, false)
    }
    const onUp = () => setDraggingOverlayId(null)
    window.addEventListener("pointermove", onMove)
    window.addEventListener("pointerup", onUp)
    return () => {
      window.removeEventListener("pointermove", onMove)
      window.removeEventListener("pointerup", onUp)
    }
  }, [draggingOverlayId, onUpdateClip])

  const frameStep = 1 / (project.frameRate || 30)

  return (
    <div className="rounded-xl bg-[var(--color-card)] border border-[var(--color-line)] flex flex-col h-[540px] overflow-hidden">
      {/* Canvas Area */}
      <div className="flex-1 bg-black/90 flex items-center justify-center p-3 overflow-hidden relative">
        <canvas
          ref={canvasRef}
          onPointerDown={handleCanvasPointerDown}
          className="max-h-full max-w-full rounded-lg shadow-2xl border border-white/10 cursor-crosshair"
        />
        {!activeVideoClip && (
          <div className="absolute inset-0 pointer-events-none flex items-center justify-center text-xs text-[var(--color-muted)]">
            Add or import a video clip onto V1 to preview composition
          </div>
        )}
      </div>

      {/* Transport Bar */}
      <div className="px-3 py-2 border-t border-[var(--color-line)] bg-[var(--color-surface)] flex flex-wrap items-center justify-between gap-2">
        <div className="font-mono text-xs text-[var(--color-text)]">
          {formatTimecode(currentTime)} <span className="text-[var(--color-muted)]">/ {formatTimecode(totalDuration)}</span>
        </div>

        <div className="flex items-center gap-1">
          <Button type="button" size="sm" variant="ghost" onClick={() => onSeek(0)} title="Go to Start (Home)" className="h-7 px-2">
            <SkipBack className="w-3.5 h-3.5" />
          </Button>
          <Button type="button" size="sm" variant="ghost" onClick={() => onSeek(Math.max(0, currentTime - frameStep))} title="Previous Frame (Left Arrow)" className="h-7 px-2">
            <ChevronLeft className="w-3.5 h-3.5" />
          </Button>
          <Button type="button" size="sm" onClick={onTogglePlay} title="Play / Pause (Space)" className="h-7 px-3">
            {isPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
          </Button>
          <Button type="button" size="sm" variant="ghost" onClick={() => onSeek(Math.min(totalDuration, currentTime + frameStep))} title="Next Frame (Right Arrow)" className="h-7 px-2">
            <ChevronRight className="w-3.5 h-3.5" />
          </Button>
          <Button type="button" size="sm" variant="ghost" onClick={() => onSeek(totalDuration)} title="Go to End (End)" className="h-7 px-2">
            <SkipForward className="w-3.5 h-3.5" />
          </Button>
        </div>

        <select
          value={playbackRate}
          onChange={(e) => onChangePlaybackRate(Number(e.target.value))}
          className="h-7 rounded-md border border-[var(--color-line)] bg-[var(--color-card)] px-2 text-xs font-mono"
          title="Playback Speed"
        >
          <option value={0.5}>0.5x</option>
          <option value={1}>1.0x</option>
          <option value={1.5}>1.5x</option>
          <option value={2}>2.0x</option>
        </select>
      </div>
    </div>
  )
}
