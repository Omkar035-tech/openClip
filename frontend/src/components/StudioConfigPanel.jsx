import * as React from "react"
import {
  Sparkles,
  Play,
  Sliders,
  Crop,
  Zap,
  Square,
  ChevronDown,
  RefreshCw,
  Download,
  Music,
  Check,
  Plus,
  RotateCcw
} from "lucide-react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Select } from "@/components/ui/select"
import { Slider } from "@/components/ui/slider"
import { Switch } from "@/components/ui/switch"
import { Popover, PopoverTrigger, PopoverContent } from "@/components/ui/popover"
import {
  SocialPlatformIcon,
  PROMO_POSITION_PRESETS,
  fontFileToCssFamily,
  DEFAULT_PROMO_CONFIG
} from "@/components/PromoPlaygroundModal"
import { EffectsStudioSection, DEFAULT_EFFECTS_CONFIG } from "@/components/EffectsStudioSection"

/**
 * Shared Studio Configuration Panel (Clip Configuration, Caption Styling, Background Music & FX, Social Promos).
 * Used in CustomClipper so manual clipping exposes the exact same pipeline controls as ShortsStudio.
 */
export function StudioConfigPanel({
  videoPath,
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
  effectsConfig = DEFAULT_EFFECTS_CONFIG,
  setEffectsConfig,
  playheadRelSec = null,
  promoConfig = DEFAULT_PROMO_CONFIG,
  setPromoConfig,
  onOpenCaptionPlayground,
  onOpenPromoPlayground,
}) {
  const cropWrapperRef = React.useRef(null)
  const audioPreviewRef = React.useRef(null)

  // Manual Crop Box State
  const [previewFrameUrl, setPreviewFrameUrl] = React.useState(null)
  const [frameLoading, setFrameLoading] = React.useState(false)
  const [previewTimestamp, setPreviewTimestamp] = React.useState(10)
  const [videoTotalDuration, setVideoTotalDuration] = React.useState(1800)
  const [videoNaturalDims, setVideoNaturalDims] = React.useState({ width: 1920, height: 1080 })
  const [activeCropTarget, setActiveCropTarget] = React.useState("cam")
  const [isDraggingCrop, setIsDraggingCrop] = React.useState(false)
  const [dragStart, setDragStart] = React.useState({ x: 0, y: 0, boxX: 0, boxY: 0, boxW: 380, boxH: 260, target: "cam", mode: "move" })

  // Music library preview
  const [ostOpen, setOstOpen] = React.useState(false)
  const [musicLib, setMusicLib] = React.useState({ local_tracks: [], github_tracks: [] })
  const [previewTrackId, setPreviewTrackId] = React.useState(null)
  const [downloadingTrackId, setDownloadingTrackId] = React.useState(null)
  const [loadingMusic, setLoadingMusic] = React.useState(false)

  const fetchMusicLibrary = React.useCallback(async (refresh = false) => {
    setLoadingMusic(true)
    try {
      const res = await fetch(`/api/music/library?refresh=${refresh ? 1 : 0}&include_github=1`)
      if (res.ok) {
        const data = await res.json()
        setMusicLib({
          local_tracks: data.local_tracks || [],
          github_tracks: data.github_tracks || []
        })
      }
    } catch { /* ignore */ } finally {
      setLoadingMusic(false)
    }
  }, [])

  React.useEffect(() => {
    fetchMusicLibrary(false)
  }, [fetchMusicLibrary])

  React.useEffect(() => {
    if (!ostOpen && audioPreviewRef.current) {
      audioPreviewRef.current.pause()
      setPreviewTrackId(null)
    }
  }, [ostOpen])

  const toggleAudioPreview = (track, e) => {
    e.stopPropagation()
    const audio = audioPreviewRef.current
    if (!audio) return
    const src = track.preview_url || track.download_url
    if (!src) return
    if (previewTrackId === track.id) {
      audio.pause()
      setPreviewTrackId(null)
      return
    }
    audio.src = src
    audio.volume = 0.5
    audio.play().catch(() => {})
    setPreviewTrackId(track.id)
  }

  const selectOstTrack = async (track) => {
    if (track.source === "github") {
      setDownloadingTrackId(track.id)
      try {
        const res = await fetch("/api/music/download", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(track)
        })
        const data = await res.json()
        if (res.ok && data.track) {
          await fetchMusicLibrary(false)
          setOstSelect(data.track.id)
          setOstOpen(false)
        }
      } catch { /* ignore */ } finally {
        setDownloadingTrackId(null)
      }
    } else {
      setOstSelect(track.id)
      setOstOpen(false)
    }
  }

  const loadCropFrame = async (time = previewTimestamp, autoDetect = true) => {
    if (!videoPath) {
      alert("Please select or upload a video first to extract frames for cropping.")
      return
    }
    setFrameLoading(true)
    try {
      const res = await fetch(`/api/video/frame?path=${encodeURIComponent(videoPath)}&timestamp=${encodeURIComponent(time)}`)
      if (!res.ok) throw new Error("Could not extract frame")
      const w = parseInt(res.headers.get("X-Video-Width") || "1920", 10)
      const h = parseInt(res.headers.get("X-Video-Height") || "1080", 10)
      const dur = parseFloat(res.headers.get("X-Video-Duration") || "0")
      setVideoNaturalDims({ width: w, height: h })
      if (dur > 0) setVideoTotalDuration(dur)

      if (autoDetect) {
        const detectedHeader = res.headers.get("X-Detected-Cam-Box")
        if (detectedHeader && detectedHeader !== "null") {
          try {
            const detected = JSON.parse(detectedHeader)
            setManualCamBox([
              Math.round(detected[0]),
              Math.round(detected[1]),
              Math.round(detected[2]),
              Math.round(detected[3])
            ])
          } catch { /* ignore */ }
        }
      }
      const blob = await res.blob()
      if (previewFrameUrl) URL.revokeObjectURL(previewFrameUrl)
      setPreviewFrameUrl(URL.createObjectURL(blob))
    } catch (err) {
      alert("Failed to grab video frame: " + err.message)
    } finally {
      setFrameLoading(false)
    }
  }

  React.useEffect(() => {
    if (webcamSplit && streamerMode === "manual" && videoPath && !previewFrameUrl) {
      loadCropFrame(previewTimestamp, true)
    }
  }, [webcamSplit, streamerMode, videoPath])

  const camBox = manualCamBox || [0, 60, 380, 260]
  const [cbX, cbY, cbW, cbH] = camBox
  const gameBox = manualGameBox || [380, 0, 1540, 1080]
  const [gbX, gbY, gbW, gbH] = gameBox

  const handleCropMouseDown = (e, target = "cam", mode = "move") => {
    e.preventDefault()
    e.stopPropagation()
    setActiveCropTarget(target)
    setIsDraggingCrop(true)
    const activeBox = target === "cam" ? camBox : gameBox
    setDragStart({
      x: e.clientX,
      y: e.clientY,
      boxX: activeBox[0],
      boxY: activeBox[1],
      boxW: activeBox[2],
      boxH: activeBox[3],
      target,
      mode
    })
  }

  const handleCropMouseMove = (e) => {
    if (!isDraggingCrop || !cropWrapperRef.current) return
    const dx = e.clientX - dragStart.x
    const dy = e.clientY - dragStart.y
    const wrapW = cropWrapperRef.current.clientWidth || 300
    const wrapH = cropWrapperRef.current.clientHeight || 170
    const dxPx = Math.round(dx * (videoNaturalDims.width / wrapW))
    const dyPx = Math.round(dy * (videoNaturalDims.height / wrapH))
    const natW = videoNaturalDims.width
    const natH = videoNaturalDims.height
    const MIN_W = 80
    const MIN_H = 60

    const mode = dragStart.mode || "move"
    const origX = dragStart.boxX ?? 0
    const origY = dragStart.boxY ?? 0
    const origW = dragStart.boxW ?? (dragStart.target === "cam" ? cbW : gbW)
    const origH = dragStart.boxH ?? (dragStart.target === "cam" ? cbH : gbH)

    let newX = origX
    let newY = origY
    let newW = origW
    let newH = origH

    if (mode === "move") {
      newX = Math.max(0, Math.min(natW - origW, origX + dxPx))
      newY = Math.max(0, Math.min(natH - origH, origY + dyPx))
    } else {
      if (mode.includes("e")) newW = Math.max(MIN_W, Math.min(natW - origX, origW + dxPx))
      if (mode.includes("s")) newH = Math.max(MIN_H, Math.min(natH - origY, origH + dyPx))
      if (mode.includes("w")) {
        const clampedX = Math.max(0, Math.min(origX + origW - MIN_W, origX + dxPx))
        newW = origX + origW - clampedX
        newX = clampedX
      }
      if (mode.includes("n")) {
        const clampedY = Math.max(0, Math.min(origY + origH - MIN_H, origY + dyPx))
        newH = origY + origH - clampedY
        newY = clampedY
      }
    }

    if (dragStart.target === "cam") setManualCamBox([newX, newY, newW, newH])
    else setManualGameBox([newX, newY, newW, newH])
  }

  const handleCropMouseUp = () => {
    if (isDraggingCrop) setIsDraggingCrop(false)
  }

  const applyQuickPreset = (presetKey) => {
    const presets = {
      mrbeast: { font: "Montserrat", size: 68, primary: "#FFFFFF", active: "#FFD400", emphasis: "#00FFCC", stroke: "#000000", strokeWidth: "4", rotation: -4, bgMode: "emphasis" },
      cyberpunk: { font: "Anton", size: 72, primary: "#00F0FF", active: "#FFE600", emphasis: "#FF0055", stroke: "#000000", strokeWidth: "4", rotation: 0, bgMode: "word" },
      hormozi: { font: "Montserrat", size: 68, primary: "#FFFFFF", active: "#22C55E", emphasis: "#22C55E", stroke: "#000000", strokeWidth: "4", rotation: 0, bgMode: "word" },
      cleanbox: { font: "Montserrat", size: 60, primary: "#FFFFFF", active: "#38BDF8", emphasis: "#38BDF8", stroke: "#000000", strokeWidth: "2", rotation: 0, bgMode: "phrase" },
      hotred: { font: "Montserrat", size: 70, primary: "#FFFFFF", active: "#EF4444", emphasis: "#F97316", stroke: "#000000", strokeWidth: "4", rotation: -5, bgMode: "emphasis" },
      goldpop: { font: "Bebas Neue", size: 74, primary: "#FFFFFF", active: "#F59E0B", emphasis: "#FCD34D", stroke: "#000000", strokeWidth: "4", rotation: 2, bgMode: "word" }
    }
    const p = presets[presetKey]
    if (!p) return
    setFontFamily(p.font)
    setFontSize(p.size)
    setPrimaryColor(p.primary)
    setActiveColor(p.active)
    setEmphasisColor(p.emphasis)
    setStrokeColor(p.stroke)
    setStrokeWidth(p.strokeWidth)
    setRotationAngle(p.rotation)
    setBgMode(p.bgMode)
  }

  return (
    <div
      className="space-y-3.5 flex flex-col justify-start"
      onMouseMove={handleCropMouseMove}
      onMouseUp={handleCropMouseUp}
    >
      {/* 1. Clip Configuration */}
      <div className="p-3.5 rounded-2xl bg-[var(--color-card)] border border-[var(--color-line)] shadow-sm space-y-3">
        <div className="flex items-center gap-1.5 pb-1 border-b border-[var(--color-line)]">
          <Sliders className="w-3.5 h-3.5 text-[var(--color-accent)]" />
          <span className="text-[11px] font-bold text-[var(--color-text)] uppercase tracking-wider">Clip Configuration</span>
        </div>

        {/* Aspect Ratio */}
        <div>
          <label className="text-[10px] font-semibold text-[var(--color-muted)] block mb-1.5 uppercase tracking-wider">
            Aspect Ratio
          </label>
          <div className="grid grid-cols-5 gap-1.5">
            {[
              { ratio: "9:16", w: "w-3.5", h: "h-6" },
              { ratio: "4:5", w: "w-4", h: "h-5" },
              { ratio: "1:1", w: "w-4", h: "h-4" },
              { ratio: "16:9", w: "w-6", h: "h-3.5" },
              { ratio: "2:3", w: "w-4", h: "h-6" }
            ].map((item) => {
              const isSelected = aspectRatio === item.ratio
              return (
                <button
                  key={item.ratio}
                  type="button"
                  onClick={() => setAspectRatio(item.ratio)}
                  className={`py-2 px-1 text-center rounded-xl border text-xs font-bold flex flex-col items-center transition ${
                    isSelected
                      ? "border-[var(--color-accent)] bg-[var(--color-accent-soft)] text-[var(--color-accent)] shadow-sm"
                      : "border-[var(--color-line)] bg-[var(--color-surface)] text-[var(--color-muted)] hover:border-[var(--color-accent)]"
                  }`}
                >
                  <span className={`${item.w} ${item.h} rounded border border-current mb-1`}></span>
                  <span className="text-[9px]">{item.ratio}</span>
                </button>
              )
            })}
          </div>
        </div>

        {/* Fallback Layout & Webcam Split */}
        <div className="space-y-2 pt-1">
          <div>
            <label className="text-[10px] font-semibold text-[var(--color-muted)] block mb-1">Fallback Layout</label>
            <Select value={fallbackLayout} onChange={(e) => setFallbackLayout(e.target.value)} className="h-8 text-xs">
              <option value="face_centered">Face Centered (Smart Centering)</option>
              <option value="face_tight">Face Tight (Portrait Zoom)</option>
              <option value="padded">Letterbox / Pillarbox (Keep Full 16:9)</option>
              <option value="blurred_bg">Blurred Background Border</option>
            </Select>
          </div>

          <div className="flex items-center justify-between p-2 rounded-xl bg-[var(--color-surface)] border border-[var(--color-line)]">
            <div>
              <span className="text-xs font-semibold text-[var(--color-text)] block">Webcam Split</span>
              <span className="text-[9px] text-[var(--color-muted)]">Split facecam + gameplay view</span>
            </div>
            <Switch checked={webcamSplit} onCheckedChange={setWebcamSplit} />
          </div>

          {webcamSplit && (
            <div className="space-y-2 pt-2 border-t border-[var(--color-line)]">
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="text-[10px] text-[var(--color-muted)] block mb-1">Camera Position</label>
                  <Select value={camPlacement} onChange={(e) => setCamPlacement(e.target.value)} className="h-7 text-xs">
                    <option value="top">Top Half</option>
                    <option value="bottom">Bottom Half</option>
                  </Select>
                </div>
                <div>
                  <label className="text-[10px] text-[var(--color-muted)] block mb-1">Crop Method</label>
                  <Select
                    value={streamerMode}
                    onChange={(e) => {
                      const newMode = e.target.value
                      setStreamerMode(newMode)
                      if (newMode === "manual" && videoPath) loadCropFrame(previewTimestamp, true)
                    }}
                    className="h-7 text-xs font-semibold"
                  >
                    <option value="auto">Auto Face Detect</option>
                    <option value="manual">Manual Box (Interactive)</option>
                  </Select>
                </div>
              </div>

              {streamerMode === "manual" && (
                <div className="p-2.5 rounded-xl bg-[var(--color-surface)] border border-[var(--color-line)] space-y-2">
                  <div className="flex items-center justify-between gap-1">
                    <div className="flex items-center bg-[var(--color-card)] p-0.5 rounded-lg border border-[var(--color-line)]">
                      <button
                        type="button"
                        onClick={() => setActiveCropTarget("cam")}
                        className={`px-2 py-0.5 rounded text-[10px] font-semibold transition ${
                          activeCropTarget === "cam" ? "bg-[var(--color-accent)] text-white" : "text-[var(--color-muted)]"
                        }`}
                      >
                        Webcam
                      </button>
                      <button
                        type="button"
                        onClick={() => setActiveCropTarget("game")}
                        className={`px-2 py-0.5 rounded text-[10px] font-semibold transition ${
                          activeCropTarget === "game" ? "bg-cyan-600 text-white" : "text-[var(--color-muted)]"
                        }`}
                      >
                        Game
                      </button>
                    </div>
                    <Button type="button" variant="outline" size="sm" onClick={() => loadCropFrame(previewTimestamp, false)} disabled={frameLoading} className="h-6 text-[10px] px-2">
                      <RotateCcw className={`w-3 h-3 mr-1 ${frameLoading ? "animate-spin" : ""}`} /> Grab
                    </Button>
                  </div>

                  <div className="flex items-center gap-2">
                    <Slider min={0} max={Math.max(60, Math.floor(videoTotalDuration))} step={1} value={previewTimestamp} onValueChange={(v) => setPreviewTimestamp(v)} onValueCommit={(v) => loadCropFrame(v, false)} className="flex-1" />
                    <span className="text-[10px] font-mono text-[var(--color-accent)] font-bold shrink-0">{previewTimestamp.toFixed(0)}s</span>
                  </div>

                  <div ref={cropWrapperRef} className="relative w-full aspect-video bg-black rounded-lg overflow-hidden border border-[var(--color-line)] flex items-center justify-center select-none">
                    {previewFrameUrl ? (
                      <img src={previewFrameUrl} alt="Crop Preview Frame" className="w-full h-full object-contain pointer-events-none" />
                    ) : (
                      <div className="text-[10px] text-[var(--color-muted)] italic p-2">{frameLoading ? "Loading frame..." : "Click Grab to preview bounds"}</div>
                    )}

                    {cropWrapperRef.current && (
                      <div
                        onMouseDown={(e) => handleCropMouseDown(e, "cam", "move")}
                        className={`absolute border-2 cursor-move ${activeCropTarget === "cam" ? "border-[var(--color-accent)] bg-[var(--color-accent-soft)] z-20" : "border-[var(--color-accent)]/60 bg-[var(--color-accent-soft)]/40 z-10"}`}
                        style={{
                          left: `${(cbX / videoNaturalDims.width) * (cropWrapperRef.current.clientWidth || 280)}px`,
                          top: `${(cbY / videoNaturalDims.height) * (cropWrapperRef.current.clientHeight || 160)}px`,
                          width: `${(cbW / videoNaturalDims.width) * (cropWrapperRef.current.clientWidth || 280)}px`,
                          height: `${(cbH / videoNaturalDims.height) * (cropWrapperRef.current.clientHeight || 160)}px`
                        }}
                      >
                        <span className="absolute top-0.5 left-1 text-[8px] font-mono font-bold text-white bg-purple-900/80 px-1 rounded pointer-events-none">Cam</span>
                        <div onMouseDown={(e) => handleCropMouseDown(e, "cam", "n")} className="absolute -top-1 left-2 right-2 h-2 cursor-ns-resize" />
                        <div onMouseDown={(e) => handleCropMouseDown(e, "cam", "s")} className="absolute -bottom-1 left-2 right-2 h-2 cursor-ns-resize" />
                        <div onMouseDown={(e) => handleCropMouseDown(e, "cam", "w")} className="absolute top-2 bottom-2 -left-1 w-2 cursor-ew-resize" />
                        <div onMouseDown={(e) => handleCropMouseDown(e, "cam", "e")} className="absolute top-2 bottom-2 -right-1 w-2 cursor-ew-resize" />
                        <div onMouseDown={(e) => handleCropMouseDown(e, "cam", "nw")} className="absolute -top-1 -left-1 w-2.5 h-2.5 rounded-full bg-purple-400 border border-white cursor-nwse-resize" />
                        <div onMouseDown={(e) => handleCropMouseDown(e, "cam", "ne")} className="absolute -top-1 -right-1 w-2.5 h-2.5 rounded-full bg-purple-400 border border-white cursor-nesw-resize" />
                        <div onMouseDown={(e) => handleCropMouseDown(e, "cam", "sw")} className="absolute -bottom-1 -left-1 w-2.5 h-2.5 rounded-full bg-purple-400 border border-white cursor-nesw-resize" />
                        <div onMouseDown={(e) => handleCropMouseDown(e, "cam", "se")} className="absolute -bottom-1 -right-1 w-2.5 h-2.5 rounded-full bg-purple-400 border border-white cursor-nwse-resize" />
                      </div>
                    )}

                    {cropWrapperRef.current && (
                      <div
                        onMouseDown={(e) => handleCropMouseDown(e, "game", "move")}
                        className={`absolute border-2 cursor-move ${activeCropTarget === "game" ? "border-cyan-400 bg-cyan-500/20 z-20" : "border-cyan-500/60 bg-cyan-500/10 z-10"}`}
                        style={{
                          left: `${(gbX / videoNaturalDims.width) * (cropWrapperRef.current.clientWidth || 280)}px`,
                          top: `${(gbY / videoNaturalDims.height) * (cropWrapperRef.current.clientHeight || 160)}px`,
                          width: `${(gbW / videoNaturalDims.width) * (cropWrapperRef.current.clientWidth || 280)}px`,
                          height: `${(gbH / videoNaturalDims.height) * (cropWrapperRef.current.clientHeight || 160)}px`
                        }}
                      >
                        <span className="absolute top-0.5 left-1 text-[8px] font-mono font-bold text-white bg-cyan-900/80 px-1 rounded pointer-events-none">Game</span>
                        <div onMouseDown={(e) => handleCropMouseDown(e, "game", "n")} className="absolute -top-1 left-2 right-2 h-2 cursor-ns-resize" />
                        <div onMouseDown={(e) => handleCropMouseDown(e, "game", "s")} className="absolute -bottom-1 left-2 right-2 h-2 cursor-ns-resize" />
                        <div onMouseDown={(e) => handleCropMouseDown(e, "game", "w")} className="absolute top-2 bottom-2 -left-1 w-2 cursor-ew-resize" />
                        <div onMouseDown={(e) => handleCropMouseDown(e, "game", "e")} className="absolute top-2 bottom-2 -right-1 w-2 cursor-ew-resize" />
                        <div onMouseDown={(e) => handleCropMouseDown(e, "game", "nw")} className="absolute -top-1 -left-1 w-2.5 h-2.5 rounded-full bg-cyan-400 border border-white cursor-nwse-resize" />
                        <div onMouseDown={(e) => handleCropMouseDown(e, "game", "ne")} className="absolute -top-1 -right-1 w-2.5 h-2.5 rounded-full bg-cyan-400 border border-white cursor-nesw-resize" />
                        <div onMouseDown={(e) => handleCropMouseDown(e, "game", "sw")} className="absolute -bottom-1 -left-1 w-2.5 h-2.5 rounded-full bg-cyan-400 border border-white cursor-nesw-resize" />
                        <div onMouseDown={(e) => handleCropMouseDown(e, "game", "se")} className="absolute -bottom-1 -right-1 w-2.5 h-2.5 rounded-full bg-cyan-400 border border-white cursor-nwse-resize" />
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* 2. Caption Styling */}
      <div className="p-3.5 rounded-2xl bg-[var(--color-card)] border border-[var(--color-line)] shadow-sm space-y-2.5">
        <div className="flex items-center justify-between pb-1 border-b border-[var(--color-line)]">
          <div className="flex items-center gap-1.5">
            <Sparkles className="w-3.5 h-3.5 text-[var(--color-accent)]" />
            <span className="text-[11px] font-bold text-[var(--color-text)] uppercase tracking-wider">Caption Styling</span>
          </div>
          <button type="button" onClick={onOpenCaptionPlayground} className="text-[10px] font-semibold text-[var(--color-accent)] hover:underline">
            Full Studio ↗
          </button>
        </div>

        <div className="grid grid-cols-3 gap-1.5 text-[10px]">
          {[
            { k: "mrbeast", label: "MrBeast" },
            { k: "cyberpunk", label: "Cyberpunk" },
            { k: "hormozi", label: "Hormozi" },
            { k: "cleanbox", label: "Clean Box" },
            { k: "hotred", label: "Red Punch" },
            { k: "goldpop", label: "Gold Pop" }
          ].map((p) => (
            <button
              key={p.k}
              type="button"
              onClick={() => applyQuickPreset(p.k)}
              className="py-1 px-1.5 rounded-lg bg-[var(--color-surface)] hover:bg-[var(--color-card)] border border-[var(--color-line)] hover:border-[var(--color-accent)] font-semibold truncate transition flex items-center justify-center gap-1"
            >
              <Zap className="w-2.5 h-2.5 text-amber-400 shrink-0" />
              <span>{p.label}</span>
            </button>
          ))}
        </div>

        <div className="grid grid-cols-2 gap-2">
          <div>
            <label className="text-[10px] text-[var(--color-muted)] block mb-1">Font Family</label>
            <Select value={fontFamily} onChange={(e) => setFontFamily(e.target.value)} className="h-8 text-xs font-semibold">
              {availableFonts.length > 0 ? (
                availableFonts.map((f) => {
                  const fam = fontFileToCssFamily(f)
                  const label = f.replace(/\.(ttf|otf)$/i, "").replace(/-/g, " ").replace(/([a-z])([A-Z])/g, "$1 $2")
                  return <option key={f} value={fam}>{label}</option>
                })
              ) : (
                <option value="Montserrat">Montserrat ExtraBold</option>
              )}
            </Select>
          </div>
          <div>
            <div className="flex justify-between items-center mb-1">
              <label className="text-[10px] text-[var(--color-muted)]">Font Size</label>
              <span className="text-[10px] font-mono text-[var(--color-accent)] font-bold">{fontSize}px</span>
            </div>
            <Slider min={40} max={84} step={2} value={fontSize} onValueChange={setFontSize} className="mt-2" />
          </div>
        </div>

        <div className="grid grid-cols-4 gap-1.5">
          {[
            { label: "Text", val: primaryColor, set: setPrimaryColor },
            { label: "Pop", val: activeColor, set: setActiveColor },
            { label: "Emph", val: emphasisColor, set: setEmphasisColor },
            { label: "Stroke", val: strokeColor, set: setStrokeColor }
          ].map((c) => (
            <div key={c.label}>
              <label className="text-[9px] text-[var(--color-muted)] block mb-1 truncate">{c.label}</label>
              <div className="flex items-center gap-1 p-1 bg-[var(--color-surface)] rounded-lg border border-[var(--color-line)]">
                <input type="color" value={c.val} onChange={(e) => c.set(e.target.value)} className="w-4 h-4 rounded cursor-pointer bg-transparent border-0" />
                <span className="text-[8px] font-mono uppercase truncate">{c.val}</span>
              </div>
            </div>
          ))}
        </div>

        <div className="grid grid-cols-3 gap-2 text-[10px]">
          <div>
            <label className="text-[9px] text-[var(--color-muted)] block mb-1">Background</label>
            <Select value={bgMode} onChange={(e) => setBgMode(e.target.value)} className="h-7 text-[10px]">
              <option value="none">None</option>
              <option value="word">Word Pill</option>
              <option value="emphasis">Emph Pill</option>
              <option value="phrase">Full Box</option>
            </Select>
          </div>
          <div>
            <label className="text-[9px] text-[var(--color-muted)] block mb-1">Stroke: {strokeWidth}px</label>
            <Slider min={0} max={8} step={1} value={Number(strokeWidth) || 2} onValueChange={(v) => setStrokeWidth(String(v))} className="mt-2" />
          </div>
          <div>
            <label className="text-[9px] text-[var(--color-muted)] block mb-1">Tilt: {rotationAngle}°</label>
            <Slider min={-12} max={12} step={1} value={rotationAngle} onValueChange={setRotationAngle} className="mt-2" />
          </div>
        </div>
      </div>

      {/* 3. Background Music & FX */}
      <div className="p-3.5 rounded-2xl bg-[var(--color-card)] border border-[var(--color-line)] shadow-sm space-y-2.5">
        <div className="flex items-center gap-1.5">
          <Music className="w-3.5 h-3.5 text-[var(--color-accent)]" />
          <span className="text-[11px] font-bold text-[var(--color-text)] uppercase tracking-wider">Background Music &amp; FX</span>
        </div>
        <div className="grid grid-cols-2 gap-2">
          <audio ref={audioPreviewRef} onEnded={() => setPreviewTrackId(null)} className="hidden" />
          <Popover open={ostOpen} onOpenChange={setOstOpen}>
            <PopoverTrigger asChild>
              <button
                type="button"
                className="h-7 px-2.5 rounded-md border border-[var(--color-line)] bg-[var(--color-surface)] text-[var(--color-text)] text-xs flex items-center justify-between gap-1.5 hover:border-[var(--color-accent)] truncate"
              >
                <span className="truncate">
                  {ostSelect === "none" ? "No Background OST" : ostSelect === "auto" ? "Auto Mood-Match (AI)" : (musicLib.local_tracks.find((t) => t.id === ostSelect)?.title || ostSelect)}
                </span>
                <ChevronDown className="w-3.5 h-3.5 shrink-0 text-[var(--color-muted)]" />
              </button>
            </PopoverTrigger>
            <PopoverContent className="w-72 p-2 max-h-80 overflow-y-auto space-y-1 bg-[var(--color-card)] border border-[var(--color-line)]" align="start">
              <div className="flex items-center justify-between px-1.5 pb-1 border-b border-[var(--color-line)]">
                <span className="text-[10px] font-bold uppercase tracking-wider text-[var(--color-muted)]">Select &amp; Preview OST</span>
                <button type="button" onClick={() => fetchMusicLibrary(true)} className="text-[10px] text-[var(--color-muted)] hover:text-[var(--color-accent)] flex items-center gap-1">
                  <RefreshCw className={`w-3 h-3 ${loadingMusic ? "animate-spin" : ""}`} />
                  <span>Refresh</span>
                </button>
              </div>
              <button type="button" onClick={() => { setOstSelect("none"); setOstOpen(false) }} className={`w-full text-left px-2 py-1.5 rounded-lg text-xs flex items-center justify-between hover:bg-[var(--color-surface)] ${ostSelect === "none" ? "bg-[var(--color-accent-soft)] text-[var(--color-accent)] font-semibold" : ""}`}>
                <span>No Background OST</span>
                {ostSelect === "none" && <Check className="w-3.5 h-3.5" />}
              </button>
              <button type="button" onClick={() => { setOstSelect("auto"); setOstOpen(false) }} className={`w-full text-left px-2 py-1.5 rounded-lg text-xs flex items-center justify-between hover:bg-[var(--color-surface)] ${ostSelect === "auto" ? "bg-[var(--color-accent-soft)] text-[var(--color-accent)] font-semibold" : ""}`}>
                <span>Auto Mood-Match (AI)</span>
                {ostSelect === "auto" && <Check className="w-3.5 h-3.5" />}
              </button>
              {musicLib.local_tracks.map((t) => (
                <div key={t.id} onClick={() => selectOstTrack(t)} className={`px-2 py-1.5 rounded-lg text-xs flex items-center justify-between gap-2 cursor-pointer hover:bg-[var(--color-surface)] ${ostSelect === t.id ? "bg-[var(--color-accent-soft)] text-[var(--color-accent)] font-semibold" : ""}`}>
                  <button type="button" onClick={(e) => toggleAudioPreview(t, e)} className="h-6 w-6 rounded-md bg-[var(--color-surface)] border border-[var(--color-line)] flex items-center justify-center shrink-0">
                    {previewTrackId === t.id ? <Square className="w-2.5 h-2.5 fill-current text-[var(--color-accent)]" /> : <Play className="w-2.5 h-2.5 fill-current" />}
                  </button>
                  <div className="min-w-0 flex-1"><div className="truncate">{t.title}</div></div>
                  {ostSelect === t.id && <Check className="w-3.5 h-3.5 shrink-0" />}
                </div>
              ))}
              {musicLib.github_tracks.map((t) => (
                <div key={t.id} onClick={() => selectOstTrack(t)} className="px-2 py-1.5 rounded-lg text-xs flex items-center justify-between gap-2 cursor-pointer hover:bg-[var(--color-surface)]">
                  <button type="button" onClick={(e) => toggleAudioPreview(t, e)} className="h-6 w-6 rounded-md bg-[var(--color-surface)] border border-[var(--color-line)] flex items-center justify-center shrink-0">
                    {previewTrackId === t.id ? <Square className="w-2.5 h-2.5 fill-current text-[var(--color-accent)]" /> : <Play className="w-2.5 h-2.5 fill-current" />}
                  </button>
                  <div className="min-w-0 flex-1"><div className="truncate">{t.title}</div></div>
                  {downloadingTrackId === t.id ? <RefreshCw className="w-3 h-3 animate-spin shrink-0 text-[var(--color-accent)]" /> : <Download className="w-3 h-3 shrink-0 text-[var(--color-muted)]" />}
                </div>
              ))}
            </PopoverContent>
          </Popover>
          <Select value={musicLevel} onChange={(e) => setMusicLevel(parseFloat(e.target.value))} className="h-7 text-xs">
            <option value="-18">Auto-Ducking (-18dB)</option>
            <option value="-24">Quiet Background (-24dB)</option>
            <option value="-12">High Energy (-12dB)</option>
          </Select>
        </div>
        <div className="flex items-center justify-between text-[10px] text-[var(--color-muted)] pt-1">
          <label className="flex items-center gap-1 cursor-pointer"><input type="checkbox" checked={fxFlash} onChange={(e) => setFxFlash(e.target.checked)} className="accent-[var(--color-accent)]" /><span>Flash Cut</span></label>
          <label className="flex items-center gap-1 cursor-pointer"><input type="checkbox" checked={fxProgress} onChange={(e) => setFxProgress(e.target.checked)} className="accent-[var(--color-accent)]" /><span>Progress Bar</span></label>
          <label className="flex items-center gap-1 cursor-pointer"><input type="checkbox" checked={fxZoom} onChange={(e) => setFxZoom(e.target.checked)} className="accent-[var(--color-accent)]" /><span>Hook Zoom</span></label>
        </div>
      </div>

      {/* 3b. Dedicated AI Keyframe Effects & SFX Section */}
      <EffectsStudioSection
        effectsConfig={effectsConfig}
        setEffectsConfig={setEffectsConfig}
        videoPath={videoPath}
        manualCamBox={manualCamBox}
        playheadRelSec={playheadRelSec}
      />

      {/* 4. Social Promos */}
      <div className="p-3 rounded-2xl bg-[var(--color-card)] border border-[var(--color-line)] shadow-sm space-y-2.5">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-1.5">
            <Sparkles className="w-3.5 h-3.5 text-[var(--color-accent)]" />
            <span className="text-[11px] font-bold text-[var(--color-text)] uppercase tracking-wider">Social Promos</span>
          </div>
          <div className="flex items-center gap-2">
            <button type="button" onClick={onOpenPromoPlayground} className="text-[10px] font-semibold text-[var(--color-accent)] hover:underline">
              Preview ↗
            </button>
            <Switch checked={Boolean(promoConfig?.enabled)} onCheckedChange={(v) => setPromoConfig?.((prev) => ({ ...prev, enabled: v }))} />
          </div>
        </div>

        {promoConfig?.enabled ? (
          <div className="space-y-2">
            <div className="space-y-1 max-h-32 overflow-y-auto pr-0.5">
              {(promoConfig.items || []).map((it) => (
                <div key={it.id} className="flex items-center gap-1.5">
                  <input
                    type="checkbox"
                    checked={it.enabled}
                    onChange={(e) => setPromoConfig?.((prev) => ({ ...prev, items: (prev.items || []).map((x) => (x.id === it.id ? { ...x, enabled: e.target.checked } : x)) }))}
                    className="accent-[var(--color-accent)] cursor-pointer shrink-0"
                  />
                  <SocialPlatformIcon platform={it.platform} customIconUrl={it.custom_icon_url} size={16} />
                  <Input
                    value={it.username}
                    onChange={(e) => setPromoConfig?.((prev) => ({ ...prev, items: (prev.items || []).map((x) => (x.id === it.id ? { ...x, username: e.target.value } : x)) }))}
                    placeholder={`${it.label} handle`}
                    className="h-6 text-[10px] px-2 flex-1"
                  />
                </div>
              ))}
            </div>

            <div className="grid grid-cols-2 gap-1.5">
              <Select
                value={promoConfig.position_preset || "top_center"}
                onChange={(e) => {
                  const p = PROMO_POSITION_PRESETS.find((pr) => pr.id === e.target.value)
                  if (p && p.x !== null) setPromoConfig?.((prev) => ({ ...prev, position_preset: p.id, x_pct: p.x, y_pct: p.y }))
                  else setPromoConfig?.((prev) => ({ ...prev, position_preset: e.target.value }))
                }}
                className="h-7 text-[10px]"
              >
                {PROMO_POSITION_PRESETS.map((p) => (<option key={p.id} value={p.id}>{p.label}</option>))}
              </Select>
              <Select value={promoConfig.font_file || "Montserrat-ExtraBold.ttf"} onChange={(e) => setPromoConfig?.((prev) => ({ ...prev, font_file: e.target.value }))} className="h-7 text-[10px]">
                {availableFonts.length > 0 ? availableFonts.map((f) => <option key={f} value={f}>{fontFileToCssFamily(f)}</option>) : <option value="Montserrat-ExtraBold.ttf">Montserrat ExtraBold</option>}
              </Select>
            </div>

            <div className="flex items-center gap-2 px-0.5">
              <span className="text-[10px] text-[var(--color-muted)] shrink-0">Size: {promoConfig.font_size ?? 24}px</span>
              <Slider min={14} max={72} step={1} value={promoConfig.font_size ?? 24} onValueChange={(v) => setPromoConfig?.((prev) => ({ ...prev, font_size: v }))} className="flex-1" />
            </div>

            <div className="flex items-center justify-between pt-0.5 text-[10px]">
              <label className="flex items-center gap-1 cursor-pointer text-[var(--color-muted)]">
                <input type="checkbox" checked={Boolean(promoConfig.border_enabled)} onChange={(e) => setPromoConfig?.((prev) => ({ ...prev, border_enabled: e.target.checked }))} className="accent-[var(--color-accent)]" />
                <span>Border</span>
              </label>
              <Button type="button" size="sm" variant="outline" onClick={onOpenPromoPlayground} className="h-6 px-2 text-[10px] border-[var(--color-accent)]/40 text-[var(--color-accent)]">
                Studio &amp; Drag ↗
              </Button>
            </div>
          </div>
        ) : (
          <div className="text-[10px] text-[var(--color-muted)] italic">None (Promos hidden on rendered reels)</div>
        )}
      </div>
    </div>
  )
}
