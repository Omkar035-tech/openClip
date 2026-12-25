import * as React from "react"
import { 
  Sparkles, 
  Shuffle, 
  Play, 
  Pause, 
  Volume2, 
  VolumeX, 
  Maximize2, 
  Upload, 
  Folder, 
  Check, 
  ChevronRight,
  Music,
  Share2,
  Trash2,
  RotateCcw,
  Sliders,
  Crop,
  Zap,
  Square,
  ChevronDown,
  RefreshCw,
  Download,
  CircleChevronsRight,
  Plus
} from "lucide-react"
import {
  SocialPlatformIcon,
  PROMO_POSITION_PRESETS,
  fontFileToCssFamily,
  DEFAULT_PROMO_CONFIG
} from "@/components/PromoPlaygroundModal"
import { EffectsStudioSection, DEFAULT_EFFECTS_CONFIG } from "@/components/EffectsStudioSection"
import { Button } from "@/components/ui/button"
import { Card, CardContent } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Select } from "@/components/ui/select"
import { Slider } from "@/components/ui/slider"
import { Switch } from "@/components/ui/switch"
import { Badge } from "@/components/ui/badge"
import { Popover, PopoverTrigger, PopoverContent } from "@/components/ui/popover"

export function ShortsStudio({
  videoPath,
  setVideoPath,
  sourceFileName,
  setSourceFileName,
  onOpenLocalVideos,
  aspectRatio,
  setAspectRatio,
  clipCount,
  setClipCount,
  maxDuration,
  setMaxDuration,
  clipMargin = 5,
  setClipMargin,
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
  onTriggerClipping,
  onStopClipping,
  generationState,
  onOpenCaptionPlayground,
  promoConfig = DEFAULT_PROMO_CONFIG,
  setPromoConfig,
  onOpenPromoPlayground,
  panel, setPanel,
  onOpenYouTubeModal,
  galleryProjects,
  activeProjectIdx,
  setActiveProjectIdx,
  activeClip,
  setActiveClip,
  onRefreshGallery
}) {
  const fileInputRef = React.useRef(null)
  const videoPlayerRef = React.useRef(null)
  const cropWrapperRef = React.useRef(null)
  const audioPreviewRef = React.useRef(null)
  const [isPlaying, setIsPlaying] = React.useState(false)
  const [isMuted, setIsMuted] = React.useState(false)
  const [progressPct, setProgressPct] = React.useState(0)
  const [currentTimecode, setCurrentTimecode] = React.useState("00:00 / 00:00")
  const [uploadProgress, setUploadProgress] = React.useState({ show: false, pct: 0, status: "" })
  const [simulatedFlip, setSimulatedFlip] = React.useState(false)

  // Processing Elapsed & Estimated Time Remaining (min:sec)
  const procStartMsRef = React.useRef(null)
  const smoothedEtaRef = React.useRef(null)
  const lastProgressRef = React.useRef(0)
  const [procElapsedSec, setProcElapsedSec] = React.useState(0)
  const [procEtaSec, setProcEtaSec] = React.useState(null)

  React.useEffect(() => {
    const status = generationState?.status
    const pct = Number(generationState?.progress || 0)

    if (status === 'processing') {
      if (!procStartMsRef.current) {
        procStartMsRef.current = Date.now()
        smoothedEtaRef.current = null
        lastProgressRef.current = pct
        setProcElapsedSec(0)
        setProcEtaSec(null)
      }

      if (pct > lastProgressRef.current && pct > 0 && pct < 100 && procStartMsRef.current) {
        const elapsed = Math.max(1, (Date.now() - procStartMsRef.current) / 1000)
        const rawEta = Math.max(0, elapsed * ((100 - pct) / pct))
        smoothedEtaRef.current =
          smoothedEtaRef.current === null
            ? rawEta
            : smoothedEtaRef.current * 0.45 + rawEta * 0.55
        lastProgressRef.current = pct
        setProcEtaSec(Math.max(0, Math.round(smoothedEtaRef.current)))
      }
    } else if (status === 'completed') {
      if (procStartMsRef.current) {
        setProcElapsedSec(Math.max(0, Math.round((Date.now() - procStartMsRef.current) / 1000)))
      }
      setProcEtaSec(0)
      procStartMsRef.current = null
      smoothedEtaRef.current = null
      lastProgressRef.current = 0
    } else {
      procStartMsRef.current = null
      smoothedEtaRef.current = null
      lastProgressRef.current = 0
      setProcEtaSec(null)
    }
  }, [generationState?.status, generationState?.progress])

  React.useEffect(() => {
    if (generationState?.status !== 'processing') return
    const timer = setInterval(() => {
      if (procStartMsRef.current) {
        setProcElapsedSec(Math.max(0, Math.floor((Date.now() - procStartMsRef.current) / 1000)))
      }
      if (smoothedEtaRef.current !== null && smoothedEtaRef.current > 0) {
        smoothedEtaRef.current = Math.max(0, smoothedEtaRef.current - 1)
        setProcEtaSec(Math.round(smoothedEtaRef.current))
      }
    }, 1000)
    return () => clearInterval(timer)
  }, [generationState?.status])

  const formatMinSec = (sec) => {
    if (sec === null || sec === undefined || !Number.isFinite(sec)) return "--:--"
    const s = Math.max(0, Math.floor(sec))
    const m = Math.floor(s / 60)
    const r = s % 60
    return `${String(m).padStart(2, "0")}:${String(r).padStart(2, "0")}`
  }

  // OST Popover & Preview State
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

  React.useEffect(() => {
    setProgressPct(0)
    setIsPlaying(false)
    setCurrentTimecode("00:00 / 00:00")
  }, [activeClip?.file, videoPath])

  const formatTimecode = (c, d) => {
    const safeC = Number.isFinite(c) ? c : 0
    const safeD = Number.isFinite(d) && d > 0 ? d : 0
    const cm = Math.floor(safeC / 60)
    const cs = Math.floor(safeC % 60)
    const dm = Math.floor(safeD / 60)
    const ds = Math.floor(safeD % 60)
    return `${String(cm).padStart(2, '0')}:${String(cs).padStart(2, '0')} / ${String(dm).padStart(2, '0')}:${String(ds).padStart(2, '0')}`
  }

  const toggleAudioPreview = (track, e) => {
    e.stopPropagation()
    const audio = audioPreviewRef.current
    if (!audio) return
    if (previewTrackId === track.id) {
      audio.pause()
      setPreviewTrackId(null)
      return
    }
    audio.src = track.stream_url
    audio.play().then(() => setPreviewTrackId(track.id)).catch(() => setPreviewTrackId(null))
  }

  const selectOstTrack = async (track) => {
    if (audioPreviewRef.current) {
      audioPreviewRef.current.pause()
      setPreviewTrackId(null)
    }
    if (track.source === 'github') {
      setDownloadingTrackId(track.id)
      try {
        const res = await fetch('/api/music/download', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ url: track.download_url, title: track.title, artist: track.artist, moods: track.moods })
        })
        const data = await res.json()
        if (res.ok && data.track) {
          setOstSelect(data.track.id)
          fetchMusicLibrary(false)
          setOstOpen(false)
        }
      } finally {
        setDownloadingTrackId(null)
      }
    } else {
      setOstSelect(track.id)
      setOstOpen(false)
    }
  }

  // In preview canvas, toggle flip every 1.5s when randomFlip is active
  React.useEffect(() => {
    if (!randomFlip) {
      setSimulatedFlip(false)
      return
    }
    const timer = setInterval(() => {
      setSimulatedFlip(prev => !prev)
    }, 1500)
    return () => clearInterval(timer)
  }, [randomFlip])

  const effectiveRotationAngle = randomFlip ? (simulatedFlip ? -rotationAngle : rotationAngle) : rotationAngle

  // Manual Crop Box State
  const [previewTimestamp, setPreviewTimestamp] = React.useState(2.0)
  const [previewFrameUrl, setPreviewFrameUrl] = React.useState(null)
  const [frameLoading, setFrameLoading] = React.useState(false)
  const [videoNaturalDims, setVideoNaturalDims] = React.useState({ width: 1920, height: 1080 })
  const [videoTotalDuration, setVideoTotalDuration] = React.useState(120.0)
  const [activeCropTarget, setActiveCropTarget] = React.useState('cam') // 'cam' or 'game'
  const [isDraggingCrop, setIsDraggingCrop] = React.useState(false)
  const [dragStart, setDragStart] = React.useState({ x: 0, y: 0, boxX: 0, boxY: 0, target: 'cam' })

  // Style Presets definitions
  const PRESETS = {
    mrbeast: {
      font: "Montserrat",
      size: 68,
      primary: "#FFFFFF",
      active: "#FFD400",
      emphasis: "#00FFCC",
      stroke: "#000000",
      strokeWidth: "2",
      rotation: -4,
      bgMode: "emphasis"
    },
    cyberpunk: {
      font: "Anton",
      size: 72,
      primary: "#00F0FF",
      active: "#FFE600",
      emphasis: "#FF0055",
      stroke: "#000000",
      strokeWidth: "4",
      rotation: 0,
      bgMode: "word"
    },
    hormozi: {
      font: "Montserrat",
      size: 68,
      primary: "#FFFFFF",
      active: "#22C55E",
      emphasis: "#22C55E",
      stroke: "#000000",
      strokeWidth: "4",
      rotation: 0,
      bgMode: "word"
    },
    cleanbox: {
      font: "Montserrat",
      size: 60,
      primary: "#FFFFFF",
      active: "#38BDF8",
      emphasis: "#38BDF8",
      stroke: "#000000",
      strokeWidth: "2",
      rotation: 0,
      bgMode: "phrase"
    },
    hotred: {
      font: "The Bold Font",
      size: 70,
      primary: "#FFFFFF",
      active: "#EF4444",
      emphasis: "#F97316",
      stroke: "#000000",
      strokeWidth: "4",
      rotation: -5,
      bgMode: "emphasis"
    },
    goldpop: {
      font: "Bebas Neue",
      size: 74,
      primary: "#FFFFFF",
      active: "#F59E0B",
      emphasis: "#FCD34D",
      stroke: "#000000",
      strokeWidth: "4",
      rotation: 2,
      bgMode: "word"
    }
  }

  const applyQuickPreset = (name) => {
    const p = PRESETS[name]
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

  // Load Video Frame for Manual Crop Preview
  const loadCropFrame = async (time = previewTimestamp, autoDetect = true) => {
    if (!videoPath) {
      alert("Please select or upload a video first to extract frames for cropping.")
      return
    }
    setFrameLoading(true)
    try {
      const res = await fetch(`/api/video/frame?path=${encodeURIComponent(videoPath)}&timestamp=${encodeURIComponent(time)}`)
      if (!res.ok) throw new Error("Could not extract frame")

      const w = parseInt(res.headers.get('X-Video-Width') || '1920')
      const h = parseInt(res.headers.get('X-Video-Height') || '1080')
      const dur = parseFloat(res.headers.get('X-Video-Duration') || '0')
      setVideoNaturalDims({ width: w, height: h })
      if (dur > 0) setVideoTotalDuration(dur)

      if (autoDetect) {
        const detectedHeader = res.headers.get('X-Detected-Cam-Box')
        if (detectedHeader && detectedHeader !== 'null') {
          try {
            const detected = JSON.parse(detectedHeader)
            setManualCamBox([
              Math.round(detected[0]),
              Math.round(detected[1]),
              Math.round(detected[2]),
              Math.round(detected[3])
            ])
          } catch (e) {}
        }
      }

      const blob = await res.blob()
      if (previewFrameUrl) URL.revokeObjectURL(previewFrameUrl)
      setPreviewFrameUrl(URL.createObjectURL(blob))
    } catch (err) {
      console.error("Frame extraction error:", err)
      alert("Failed to grab video frame: " + err.message)
    } finally {
      setFrameLoading(false)
    }
  }

  // Auto-fetch frame when switching to manual crop method
  React.useEffect(() => {
    if (webcamSplit && streamerMode === 'manual' && videoPath && !previewFrameUrl) {
      loadCropFrame(previewTimestamp, true)
    }
  }, [webcamSplit, streamerMode, videoPath])

  const handleFileUpload = (e) => {
    const file = e.target.files[0]
    if (!file) return

    setUploadProgress({ show: true, pct: 0, status: `Uploading ${file.name}...` })
    const formData = new FormData()
    formData.append('file', file)

    const xhr = new XMLHttpRequest()
    xhr.open('POST', '/api/upload-video', true)

    xhr.upload.onprogress = (ev) => {
      if (ev.lengthComputable) {
        const pct = Math.round((ev.loaded / ev.total) * 100)
        setUploadProgress({ show: true, pct, status: `Uploading ${file.name} (${pct}%)` })
      }
    }

    xhr.onload = () => {
      if (xhr.status === 200) {
        try {
          const data = JSON.parse(xhr.responseText)
          if (data.success) {
            setUploadProgress({ show: true, pct: 100, status: `Uploaded ${data.filename} (${data.size_mb} MB)` })
            setVideoPath(data.path)
            setSourceFileName(data.filename)
            setTimeout(() => setUploadProgress({ show: false, pct: 0, status: "" }), 2500)
            if (webcamSplit && streamerMode === 'manual') {
              loadCropFrame(2.0, true)
            }
          }
        } catch (err) {
          setUploadProgress({ show: false, pct: 0, status: "" })
        }
      } else {
        setUploadProgress({ show: true, pct: 0, status: `Upload failed: ${xhr.statusText}` })
      }
    }

    xhr.onerror = () => {
      setUploadProgress({ show: true, pct: 0, status: "Network error during upload" })
    }

    xhr.send(formData)
  }

  const togglePlay = () => {
    if (!videoPlayerRef.current) return
    if (videoPlayerRef.current.paused) {
      videoPlayerRef.current.play()
      setIsPlaying(true)
    } else {
      videoPlayerRef.current.pause()
      setIsPlaying(false)
    }
  }

  const toggleMute = () => {
    if (!videoPlayerRef.current) return
    videoPlayerRef.current.muted = !videoPlayerRef.current.muted
    setIsMuted(videoPlayerRef.current.muted)
  }

  // Active word color resolution
  const resolvedActiveColor = autoEmphasis ? emphasisColor : activeColor

  // Calculate scaled manual crop box overlay coordinates inside wrapper
  const camBox = manualCamBox || [0, 60, 380, 260]
  const [cbX, cbY, cbW, cbH] = camBox

  const gameBox = manualGameBox || [380, 0, 1540, 1080]
  const [gbX, gbY, gbW, gbH] = gameBox

  // Mouse handlers for dragging & resizing manual crop boxes (Webcam or Game)
  const handleCropMouseDown = (e, target = 'cam', mode = 'move') => {
    e.preventDefault()
    e.stopPropagation()
    setActiveCropTarget(target)
    setIsDraggingCrop(true)
    const activeBox = target === 'cam' ? camBox : gameBox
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

    const scaleX = videoNaturalDims.width / wrapW
    const scaleY = videoNaturalDims.height / wrapH
    const dxPx = Math.round(dx * scaleX)
    const dyPx = Math.round(dy * scaleY)
    const natW = videoNaturalDims.width
    const natH = videoNaturalDims.height
    const MIN_W = 80
    const MIN_H = 60

    const mode = dragStart.mode || 'move'
    const origX = dragStart.boxX ?? 0
    const origY = dragStart.boxY ?? 0
    const origW = dragStart.boxW ?? (dragStart.target === 'cam' ? cbW : gbW)
    const origH = dragStart.boxH ?? (dragStart.target === 'cam' ? cbH : gbH)

    let newX = origX
    let newY = origY
    let newW = origW
    let newH = origH

    if (mode === 'move') {
      newX = Math.max(0, Math.min(natW - origW, origX + dxPx))
      newY = Math.max(0, Math.min(natH - origH, origY + dyPx))
    } else {
      if (mode.includes('e')) {
        newW = Math.max(MIN_W, Math.min(natW - origX, origW + dxPx))
      }
      if (mode.includes('s')) {
        newH = Math.max(MIN_H, Math.min(natH - origY, origH + dyPx))
      }
      if (mode.includes('w')) {
        const clampedX = Math.max(0, Math.min(origX + origW - MIN_W, origX + dxPx))
        newW = origX + origW - clampedX
        newX = clampedX
      }
      if (mode.includes('n')) {
        const clampedY = Math.max(0, Math.min(origY + origH - MIN_H, origY + dyPx))
        newH = origY + origH - clampedY
        newY = clampedY
      }
    }

    if (dragStart.target === 'cam') {
      setManualCamBox([newX, newY, newW, newH])
    } else {
      setManualGameBox([newX, newY, newW, newH])
    }
  }

  const handleCropMouseUp = () => {
    if (isDraggingCrop) setIsDraggingCrop(false)
  }

  return (
    <div
      className="flex-1 flex flex-col overflow-hidden p-4 space-y-4"
      onMouseMove={handleCropMouseMove}
      onMouseUp={handleCropMouseUp}
    >
      {/* Top 3-Column Studio Grid */}
      <div id="studio-grid" className="flex-1 grid grid-cols-1 lg:grid-cols-12 gap-4 overflow-y-auto custom-scrollbar min-h-0">
        
        {/* ========================================================
            LEFT COLUMN (3 cols): Source Video, Clip Config, Captions
            ======================================================== */}
        <div className="lg:col-span-4 min-w-0 space-y-3.5 flex flex-col justify-start">
          
          <div className="sticky top-0 z-20 grid grid-cols-3 gap-1 rounded-lg border border-[var(--color-line)] bg-[var(--color-card)] p-1">
            {["Source","Clips","Captions","Audio","Effects","Promos"].map(name => (
              <button key={name} type="button" aria-pressed={panel === name}
                onClick={() => {setPanel(name); document.getElementById("studio-grid").scrollTop = 0}}
                className="rounded-md py-2 text-xs font-medium text-[var(--color-muted)] hover:bg-[var(--color-surface)] aria-pressed:bg-[var(--color-surface)] aria-pressed:text-[var(--color-accent)]">{name}</button>
            ))}
          </div>
          <div hidden={panel !== "Source"}>
          {/* 1. Source Video Card */}
          <div className="p-4 rounded-2xl bg-[var(--color-card)] border border-[var(--color-line)] space-y-3 shadow-sm">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-[var(--color-text)] flex items-center gap-1.5">
                <span>1. Source Video</span>
              </span>
              <span className={`w-2 h-2 rounded-full ${videoPath ? "bg-emerald-400" : "bg-amber-400"}`}></span>
            </div>

            {/* Video Preview Info */}
            <div className="p-2.5 rounded-xl bg-[var(--color-surface)] border border-[var(--color-line)] flex items-center gap-3">
              <div className="w-12 h-10 rounded-lg bg-black/60 flex items-center justify-center text-[var(--color-accent)] shrink-0 overflow-hidden">
                <svg className="w-5 h-5 fill-current" viewBox="0 0 24 24">
                  <path d="M4 6.5A2.5 2.5 0 0 1 6.5 4h11A2.5 2.5 0 0 1 20 6.5v11a2.5 2.5 0 0 1-2.5 2.5h-11A2.5 2.5 0 0 1 4 17.5v-11z" />
                </svg>
              </div>
              <div className="flex-1 min-w-0">
                <div className="text-xs font-semibold text-[var(--color-text)] truncate">
                  {sourceFileName || "Select a video"}
                </div>
                <div className="text-[10px] text-[var(--color-muted)] font-mono truncate">
                  {videoPath ? videoPath.split('\\').pop().split('/').pop() : "No video loaded"}
                </div>
              </div>
            </div>

            {/* Hidden Input & Upload Action Buttons */}
            <input
              type="file"
              ref={fileInputRef}
              accept=".mp4,.mkv,.mov,.webm,.avi"
              className="hidden"
              onChange={handleFileUpload}
            />
            <div className="grid grid-cols-2 gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={onOpenLocalVideos}
                className="w-full h-8 rounded-xl border-[var(--color-line)] bg-[var(--color-surface)] text-[var(--color-text)] text-xs font-medium"
              >
                <Folder className="w-3.5 h-3.5 mr-1 text-[var(--color-accent)]" />
                <span>Library</span>
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => fileInputRef.current && fileInputRef.current.click()}
                className="w-full h-8 rounded-xl border-[var(--color-line)] bg-[var(--color-surface)] text-[var(--color-text)] text-xs font-medium"
              >
                <Upload className="w-3.5 h-3.5 mr-1" />
                <span>Change Video</span>
              </Button>
            </div>

            {/* Video Path Manual Input */}
            <Input
              type="text"
              placeholder="Or enter local file path..."
              value={videoPath}
              onChange={(e) => setVideoPath(e.target.value)}
              className="h-8 text-xs font-mono bg-[var(--color-surface)] border-[var(--color-line)] text-[var(--color-text)] rounded-xl"
            />

            {/* Upload Progress Bar */}
            {uploadProgress.show && (
              <div className="p-2 rounded-xl bg-[var(--color-surface)] border border-[var(--color-accent)]/40 space-y-1">
                <div className="flex justify-between text-[10px]">
                  <span className="text-[var(--color-accent)] font-medium truncate">{uploadProgress.status}</span>
                  <span className="font-mono font-bold text-[var(--color-text)]">{uploadProgress.pct}%</span>
                </div>
                <div className="w-full bg-[var(--color-line)] h-1.5 rounded-full overflow-hidden">
                  <div
                    className="bg-[var(--color-accent)] h-full transition-all duration-150"
                    style={{ width: `${uploadProgress.pct}%` }}
                  />
                </div>
              </div>
            )}
          </div>

          </div>
          <div hidden={panel !== "Clips"}>
          {/* 2. Clip Configuration Card */}
          <div className="p-4 rounded-2xl bg-[var(--color-card)] border border-[var(--color-line)] space-y-3 shadow-sm">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-[var(--color-text)]">2. Clip Configuration</span>
              <span className="text-[10px] text-[var(--color-muted)] cursor-pointer" title="Configure output aspect ratio, duration, and fallback crop">ⓘ</span>
            </div>

            {/* Aspect Ratio Buttons Group */}
            <div>
              <label className="text-[10px] font-semibold text-[var(--color-muted)] block mb-1.5 uppercase tracking-wider">
                Aspect Ratio
              </label>
              <div className="grid grid-cols-5 gap-1.5">
                {[
                  { ratio: "9:16", w: "w-3.5", h: "h-6", desc: "9:16 Vertical Reel: Smartphone format for Reels, TikTok & Shorts." },
                  { ratio: "4:5", w: "w-4", h: "h-5", desc: "4:5 Portrait: Ideal for Instagram portrait feeds." },
                  { ratio: "1:1", w: "w-4", h: "h-4", desc: "1:1 Square: Balanced square format for Instagram & LinkedIn." },
                  { ratio: "16:9", w: "w-6", h: "h-3.5", desc: "16:9 Widescreen: Standard landscape for YouTube." },
                  { ratio: "2:3", w: "w-4", h: "h-6", desc: "2:3 Classic: Traditional portrait ratio." },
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

            {/* Clip Count (1-10) & Max Clip Duration Slider */}
            <div className="grid grid-cols-2 gap-2 pt-1">
              <div>
                <label className="text-[10px] font-semibold text-[var(--color-muted)] block mb-1">Clip Count</label>
                <Select
                  value={clipCount}
                  onChange={(e) => setClipCount(parseInt(e.target.value))}
                  className="h-8 text-xs font-semibold"
                >
                  {[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((n) => (
                    <option key={n} value={n}>{n} {n === 1 ? 'Clip' : 'Clips'}</option>
                  ))}
                </Select>
              </div>

              <div>
                <div className="flex justify-between items-center mb-1">
                  <label className="text-[10px] font-semibold text-[var(--color-muted)]">Max Duration</label>
                  <span className="text-[10px] text-[var(--color-accent)] font-mono font-bold">{maxDuration}s</span>
                </div>
                <Slider
                  min={20}
                  max={180}
                  step={5}
                  value={maxDuration}
                  onValueChange={(val) => setMaxDuration(val)}
                  className="mt-2"
                />
              </div>
            </div>

            {/* Lead-in Margin (Pre-roll Context in seconds) */}
            <div className="pt-1">
              <div className="flex justify-between items-center mb-1">
                <div className="flex items-center gap-1">
                  <label className="text-[10px] font-semibold text-[var(--color-muted)]">Pre-Roll Margin</label>
                  <span className="text-[9px] text-[var(--color-muted)] font-normal" title="Starts the clip earlier so viewers see what led up to the viral moment (Duration = Margin + Selected)">
                    (Context lead-in)
                  </span>
                </div>
                <span className="text-[10px] text-[var(--color-accent)] font-mono font-bold">
                  {clipMargin}s lead-in
                </span>
              </div>
              <Slider
                min={0}
                max={25}
                step={1}
                value={clipMargin}
                onValueChange={(val) => setClipMargin && setClipMargin(val)}
                className="mt-1"
              />
              <div className="flex justify-between text-[9px] text-[var(--color-muted)] mt-1 font-mono">
                <span>0s (exact hook)</span>
                <span>Default: 5s</span>
                <span>Max: 25s</span>
              </div>
            </div>

            {/* Fallback Layout Mode & Webcam Split Switch */}
            <div className="space-y-2 pt-1">
              <div>
                <label className="text-[10px] font-semibold text-[var(--color-muted)] block mb-1">Fallback Layout</label>
                <Select
                  value={fallbackLayout}
                  onChange={(e) => setFallbackLayout(e.target.value)}
                  className="h-8 text-xs"
                >
                  <option value="face_centered">Face Centered (Smart Centering)</option>
                  <option value="face_tight">Face Tight (Portrait Zoom)</option>
                  <option value="padded">Letterbox / Pillarbox (Keep Full 16:9)</option>
                  <option value="blurred_bg">Blurred Background Border</option>
                </Select>
              </div>

              {/* Webcam Split Toggle */}
              <div className="flex items-center justify-between p-2 rounded-xl bg-[var(--color-surface)] border border-[var(--color-line)]">
                <div>
                  <span className="text-xs font-semibold text-[var(--color-text)] block">Webcam Split</span>
                  <span className="text-[9px] text-[var(--color-muted)]">Split facecam + gameplay view</span>
                </div>
                <Switch
                  checked={webcamSplit}
                  onCheckedChange={setWebcamSplit}
                />
              </div>

              {/* Webcam Split Options */}
              {webcamSplit && (
                <div className="space-y-2 pt-2 border-t border-[var(--color-line)]">
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="text-[10px] text-[var(--color-muted)] block mb-1">Camera Position</label>
                      <Select
                        value={camPlacement}
                        onChange={(e) => setCamPlacement(e.target.value)}
                        className="h-7 text-xs"
                      >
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
                          if (newMode === 'manual' && videoPath) {
                            loadCropFrame(previewTimestamp, true)
                          }
                        }}
                        className="h-7 text-xs font-semibold"
                      >
                        <option value="auto">Auto Face Detect</option>
                        <option value="manual">Manual Box (Interactive)</option>
                      </Select>
                    </div>
                  </div>

                  {/* Manual Crop Box Interactive Window */}
                  {streamerMode === 'manual' && (
                    <div className="p-2.5 rounded-xl bg-[var(--color-card)] border border-[var(--color-line)] space-y-2 animate-in fade-in-0 duration-150">
                      {/* Top Bar: Selector for Webcam Box vs Game Region Box */}
                      <div className="flex items-center justify-between gap-1">
                        <div className="flex items-center bg-[var(--color-surface)] p-0.5 rounded-lg border border-[var(--color-line)]">
                          <button
                            type="button"
                            onClick={() => setActiveCropTarget('cam')}
                            className={`px-2 py-0.5 rounded text-[10px] font-semibold transition ${
                              activeCropTarget === 'cam'
                                ? 'bg-[var(--color-accent)] text-white shadow-xs'
                                : 'text-[var(--color-muted)] hover:text-[var(--color-text)]'
                            }`}
                          >
                            Webcam Region
                          </button>
                          <button
                            type="button"
                            onClick={() => setActiveCropTarget('game')}
                            className={`px-2 py-0.5 rounded text-[10px] font-semibold transition ${
                              activeCropTarget === 'game'
                                ? 'bg-cyan-500 text-white shadow-xs'
                                : 'text-[var(--color-muted)] hover:text-[var(--color-text)]'
                            }`}
                          >
                            Game Region
                          </button>
                        </div>

                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          disabled={frameLoading}
                          onClick={() => loadCropFrame(previewTimestamp, false)}
                          className="h-6 px-2 text-[10px] rounded-lg border-[var(--color-line)] bg-[var(--color-surface)] text-[var(--color-text)] shrink-0"
                        >
                          {frameLoading ? "Grabbing..." : "Grab Frame"}
                        </Button>
                      </div>

                      {/* Frame seek slider */}
                      <div className="flex items-center gap-2">
                        <Slider
                          min={0}
                          max={Math.ceil(videoTotalDuration)}
                          step={0.5}
                          value={previewTimestamp}
                          onValueChange={(val) => {
                            setPreviewTimestamp(val)
                          }}
                          onChange={() => {
                            loadCropFrame(previewTimestamp, false)
                          }}
                          className="flex-1"
                        />
                        <span className="text-[10px] font-mono text-[var(--color-accent)] font-bold shrink-0">{previewTimestamp.toFixed(1)}s</span>
                      </div>

                      {/* Interactive Crop Canvas Wrapper */}
                      <div
                        ref={cropWrapperRef}
                        className="relative w-full aspect-video bg-black rounded-lg overflow-hidden border border-[var(--color-line)] flex items-center justify-center select-none"
                      >
                        {previewFrameUrl ? (
                          <img
                            src={previewFrameUrl}
                            alt="Crop Preview Frame"
                            className="w-full h-full object-contain pointer-events-none"
                          />
                        ) : (
                          <div className="text-[10px] text-[var(--color-muted)] italic text-center p-2">
                            {frameLoading ? "Loading frame..." : "Click Grab Frame to preview bounds"}
                          </div>
                        )}

                        {/* Draggable & Resizable Webcam Box (Purple) */}
                        {cropWrapperRef.current && (
                          <div
                            onMouseDown={(e) => handleCropMouseDown(e, 'cam', 'move')}
                            className={`absolute border-2 cursor-move transition-shadow hover:shadow-lg ${
                              activeCropTarget === 'cam'
                                ? 'border-[var(--color-accent)] bg-[var(--color-accent-soft)] z-20 shadow-md ring-1 ring-[var(--color-accent)]'
                                : 'border-[var(--color-accent)]/60 bg-[var(--color-accent-soft)]/40 z-10'
                            }`}
                            style={{
                              left: `${(cbX / videoNaturalDims.width) * (cropWrapperRef.current.clientWidth || 280)}px`,
                              top: `${(cbY / videoNaturalDims.height) * (cropWrapperRef.current.clientHeight || 160)}px`,
                              width: `${(cbW / videoNaturalDims.width) * (cropWrapperRef.current.clientWidth || 280)}px`,
                              height: `${(cbH / videoNaturalDims.height) * (cropWrapperRef.current.clientHeight || 160)}px`,
                            }}
                          >
                            <span className="absolute top-0.5 left-1 text-[8px] font-mono font-bold text-white bg-purple-900/80 px-1 rounded pointer-events-none border border-purple-500/50">
                              Cam Box
                            </span>
                            {/* Edge & Corner Resize Handles */}
                            <div onMouseDown={(e) => handleCropMouseDown(e, 'cam', 'n')} className="absolute -top-1 left-2 right-2 h-2 cursor-ns-resize" />
                            <div onMouseDown={(e) => handleCropMouseDown(e, 'cam', 's')} className="absolute -bottom-1 left-2 right-2 h-2 cursor-ns-resize" />
                            <div onMouseDown={(e) => handleCropMouseDown(e, 'cam', 'w')} className="absolute top-2 bottom-2 -left-1 w-2 cursor-ew-resize" />
                            <div onMouseDown={(e) => handleCropMouseDown(e, 'cam', 'e')} className="absolute top-2 bottom-2 -right-1 w-2 cursor-ew-resize" />
                            <div onMouseDown={(e) => handleCropMouseDown(e, 'cam', 'nw')} className="absolute -top-1 -left-1 w-2.5 h-2.5 rounded-full bg-purple-400 border border-white cursor-nwse-resize" />
                            <div onMouseDown={(e) => handleCropMouseDown(e, 'cam', 'ne')} className="absolute -top-1 -right-1 w-2.5 h-2.5 rounded-full bg-purple-400 border border-white cursor-nesw-resize" />
                            <div onMouseDown={(e) => handleCropMouseDown(e, 'cam', 'sw')} className="absolute -bottom-1 -left-1 w-2.5 h-2.5 rounded-full bg-purple-400 border border-white cursor-nesw-resize" />
                            <div onMouseDown={(e) => handleCropMouseDown(e, 'cam', 'se')} className="absolute -bottom-1 -right-1 w-2.5 h-2.5 rounded-full bg-purple-400 border border-white cursor-nwse-resize" />
                          </div>
                        )}

                        {/* Draggable & Resizable Gameplay Region Box (Cyan) */}
                        {cropWrapperRef.current && (
                          <div
                            onMouseDown={(e) => handleCropMouseDown(e, 'game', 'move')}
                            className={`absolute border-2 cursor-move transition-shadow hover:shadow-lg ${
                              activeCropTarget === 'game'
                                ? 'border-cyan-400 bg-cyan-500/20 z-20 shadow-md ring-1 ring-cyan-400'
                                : 'border-cyan-500/60 bg-cyan-500/10 z-10'
                            }`}
                            style={{
                              left: `${(gbX / videoNaturalDims.width) * (cropWrapperRef.current.clientWidth || 280)}px`,
                              top: `${(gbY / videoNaturalDims.height) * (cropWrapperRef.current.clientHeight || 160)}px`,
                              width: `${(gbW / videoNaturalDims.width) * (cropWrapperRef.current.clientWidth || 280)}px`,
                              height: `${(gbH / videoNaturalDims.height) * (cropWrapperRef.current.clientHeight || 160)}px`,
                            }}
                          >
                            <span className="absolute top-0.5 left-1 text-[8px] font-mono font-bold text-white bg-cyan-900/80 px-1 rounded pointer-events-none border border-cyan-500/50">
                              Game Region
                            </span>
                            {/* Edge & Corner Resize Handles */}
                            <div onMouseDown={(e) => handleCropMouseDown(e, 'game', 'n')} className="absolute -top-1 left-2 right-2 h-2 cursor-ns-resize" />
                            <div onMouseDown={(e) => handleCropMouseDown(e, 'game', 's')} className="absolute -bottom-1 left-2 right-2 h-2 cursor-ns-resize" />
                            <div onMouseDown={(e) => handleCropMouseDown(e, 'game', 'w')} className="absolute top-2 bottom-2 -left-1 w-2 cursor-ew-resize" />
                            <div onMouseDown={(e) => handleCropMouseDown(e, 'game', 'e')} className="absolute top-2 bottom-2 -right-1 w-2 cursor-ew-resize" />
                            <div onMouseDown={(e) => handleCropMouseDown(e, 'game', 'nw')} className="absolute -top-1 -left-1 w-2.5 h-2.5 rounded-full bg-cyan-400 border border-white cursor-nwse-resize" />
                            <div onMouseDown={(e) => handleCropMouseDown(e, 'game', 'ne')} className="absolute -top-1 -right-1 w-2.5 h-2.5 rounded-full bg-cyan-400 border border-white cursor-nesw-resize" />
                            <div onMouseDown={(e) => handleCropMouseDown(e, 'game', 'sw')} className="absolute -bottom-1 -left-1 w-2.5 h-2.5 rounded-full bg-cyan-400 border border-white cursor-nesw-resize" />
                            <div onMouseDown={(e) => handleCropMouseDown(e, 'game', 'se')} className="absolute -bottom-1 -right-1 w-2.5 h-2.5 rounded-full bg-cyan-400 border border-white cursor-nwse-resize" />
                          </div>
                        )}
                      </div>

                      {/* Active Box Coordinates (Cam or Game) */}
                      <div className="space-y-1">
                        <div className="flex items-center justify-between text-[9px] text-[var(--color-muted)] font-mono">
                          <span className={activeCropTarget === 'cam' ? 'text-[var(--color-accent)] font-bold' : 'text-cyan-400 font-bold'}>
                            Editing: {activeCropTarget === 'cam' ? 'Webcam (Purple)' : 'Game Region (Cyan)'}
                          </span>
                          <span className="italic">Drag box on frame or enter px</span>
                        </div>

                        {activeCropTarget === 'cam' ? (
                          <div className="grid grid-cols-4 gap-1 text-[10px] font-mono">
                            <div>
                              <label className="text-[9px] text-[var(--color-muted)] block text-center">Cam X</label>
                              <Input
                                type="number"
                                value={cbX}
                                onChange={(e) => setManualCamBox([parseInt(e.target.value) || 0, cbY, cbW, cbH])}
                                className="h-6 text-[10px] font-mono px-1 py-0 text-center"
                              />
                            </div>
                            <div>
                              <label className="text-[9px] text-[var(--color-muted)] block text-center">Cam Y</label>
                              <Input
                                type="number"
                                value={cbY}
                                onChange={(e) => setManualCamBox([cbX, parseInt(e.target.value) || 0, cbW, cbH])}
                                className="h-6 text-[10px] font-mono px-1 py-0 text-center"
                              />
                            </div>
                            <div>
                              <label className="text-[9px] text-[var(--color-muted)] block text-center">Width</label>
                              <Input
                                type="number"
                                value={cbW}
                                onChange={(e) => setManualCamBox([cbX, cbY, parseInt(e.target.value) || 100, cbH])}
                                className="h-6 text-[10px] font-mono px-1 py-0 text-center"
                              />
                            </div>
                            <div>
                              <label className="text-[9px] text-[var(--color-muted)] block text-center">Height</label>
                              <Input
                                type="number"
                                value={cbH}
                                onChange={(e) => setManualCamBox([cbX, cbY, cbW, parseInt(e.target.value) || 100])}
                                className="h-6 text-[10px] font-mono px-1 py-0 text-center"
                              />
                            </div>
                          </div>
                        ) : (
                          <div className="grid grid-cols-4 gap-1 text-[10px] font-mono">
                            <div>
                              <label className="text-[9px] text-[var(--color-muted)] block text-center">Game X</label>
                              <Input
                                type="number"
                                value={gbX}
                                onChange={(e) => setManualGameBox([parseInt(e.target.value) || 0, gbY, gbW, gbH])}
                                className="h-6 text-[10px] font-mono px-1 py-0 text-center border-cyan-500/40"
                              />
                            </div>
                            <div>
                              <label className="text-[9px] text-[var(--color-muted)] block text-center">Game Y</label>
                              <Input
                                type="number"
                                value={gbY}
                                onChange={(e) => setManualGameBox([gbX, parseInt(e.target.value) || 0, gbW, gbH])}
                                className="h-6 text-[10px] font-mono px-1 py-0 text-center border-cyan-500/40"
                              />
                            </div>
                            <div>
                              <label className="text-[9px] text-[var(--color-muted)] block text-center">Width</label>
                              <Input
                                type="number"
                                value={gbW}
                                onChange={(e) => setManualGameBox([gbX, gbY, parseInt(e.target.value) || 100, gbH])}
                                className="h-6 text-[10px] font-mono px-1 py-0 text-center border-cyan-500/40"
                              />
                            </div>
                            <div>
                              <label className="text-[9px] text-[var(--color-muted)] block text-center">Height</label>
                              <Input
                                type="number"
                                value={gbH}
                                onChange={(e) => setManualGameBox([gbX, gbY, gbW, parseInt(e.target.value) || 100])}
                                className="h-6 text-[10px] font-mono px-1 py-0 text-center border-cyan-500/40"
                              />
                            </div>
                          </div>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>

          </div>
          <div hidden={panel !== "Captions"}>
          {/* 3. Captions Style Card */}
          <div className="p-4 rounded-2xl bg-[var(--color-card)] border border-[var(--color-line)] space-y-3 shadow-sm">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-[var(--color-text)] flex items-center gap-1.5">
                <span className="w-5 h-5 rounded-md bg-[var(--color-accent-soft)] text-[var(--color-accent)] flex items-center justify-center font-serif font-black text-xs">Aa</span>
                <span>3. Captions Style</span>
              </span>
              <button
                type="button"
                onClick={onOpenCaptionPlayground}
                className="text-[10px] font-semibold text-[var(--color-accent)] hover:underline"
              >
                Full Studio ↗
              </button>
            </div>

            {/* Quick Presets Bar (All 6 Pro Presets) */}
            <div>
              <label className="text-[9px] font-semibold text-[var(--color-muted)] block mb-1 uppercase tracking-wider">Style Presets</label>
              <div className="grid grid-cols-3 gap-1.5 text-[10px]">
                <button
                  type="button"
                  onClick={() => applyQuickPreset('mrbeast')}
                  className="py-1 px-1.5 rounded-lg bg-[var(--color-surface)] hover:bg-[var(--color-card)] border border-[var(--color-line)] hover:border-[var(--color-accent)] text-[var(--color-text)] font-semibold truncate transition text-center flex items-center justify-center gap-1"
                >
                  <Zap className="w-3 h-3 text-amber-400 shrink-0" />
                  <span>MrBeast</span>
                </button>
                <button
                  type="button"
                  onClick={() => applyQuickPreset('cyberpunk')}
                  className="py-1 px-1.5 rounded-lg bg-[var(--color-surface)] hover:bg-[var(--color-card)] border border-[var(--color-line)] hover:border-cyan-400 text-[var(--color-text)] font-semibold truncate transition text-center flex items-center justify-center gap-1"
                >
                  <Sparkles className="w-3 h-3 text-cyan-400 shrink-0" />
                  <span>Cyberpunk</span>
                </button>
                <button
                  type="button"
                  onClick={() => applyQuickPreset('hormozi')}
                  className="py-1 px-1.5 rounded-lg bg-[var(--color-surface)] hover:bg-[var(--color-card)] border border-[var(--color-line)] hover:border-emerald-400 text-[var(--color-text)] font-semibold truncate transition text-center flex items-center justify-center gap-1"
                >
                  <Zap className="w-3 h-3 text-emerald-400 shrink-0" />
                  <span>Hormozi</span>
                </button>
                <button
                  type="button"
                  onClick={() => applyQuickPreset('cleanbox')}
                  className="py-1 px-1.5 rounded-lg bg-[var(--color-surface)] hover:bg-[var(--color-card)] border border-[var(--color-line)] hover:border-blue-400 text-[var(--color-text)] font-semibold truncate transition text-center flex items-center justify-center gap-1"
                >
                  <Sliders className="w-3 h-3 text-blue-400 shrink-0" />
                  <span>Clean Box</span>
                </button>
                <button
                  type="button"
                  onClick={() => applyQuickPreset('hotred')}
                  className="py-1 px-1.5 rounded-lg bg-[var(--color-surface)] hover:bg-[var(--color-card)] border border-[var(--color-line)] hover:border-red-400 text-[var(--color-text)] font-semibold truncate transition text-center flex items-center justify-center gap-1"
                >
                  <Sparkles className="w-3 h-3 text-red-400 shrink-0" />
                  <span>Red Punch</span>
                </button>
                <button
                  type="button"
                  onClick={() => applyQuickPreset('goldpop')}
                  className="py-1 px-1.5 rounded-lg bg-[var(--color-surface)] hover:bg-[var(--color-card)] border border-[var(--color-line)] hover:border-amber-400 text-[var(--color-text)] font-semibold truncate transition text-center flex items-center justify-center gap-1"
                >
                  <Sparkles className="w-3 h-3 text-amber-400 shrink-0" />
                  <span>Gold Pop</span>
                </button>
              </div>
            </div>

            {/* Font Family & Font Size */}
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="text-[10px] font-semibold text-[var(--color-muted)] block mb-1">Font Family</label>
                <Select
                  value={fontFamily}
                  onChange={(e) => setFontFamily(e.target.value)}
                  className="h-8 text-xs font-semibold"
                >
                  {availableFonts.length > 0 ? (
                    availableFonts.map((f) => {
                      const fam = f.replace(/\.(ttf|otf)$/i, '').replace(/-(Regular|Bold|ExtraBold)$/i, '').replace(/([a-z])([A-Z])/g, '$1 $2')
                      const label = f.replace(/\.(ttf|otf)$/i, '').replace(/-/g, ' ').replace(/([a-z])([A-Z])/g, '$1 $2')
                      return <option key={f} value={fam}>{label}</option>
                    })
                  ) : (
                    <>
                      <option value="Montserrat">Montserrat ExtraBold</option>
                      <option value="Anton">Anton Impact</option>
                      <option value="Bebas Neue">Bebas Neue Bold</option>
                      <option value="Poppins">Poppins Heavy</option>
                      <option value="Inter">Inter Black</option>
                    </>
                  )}
                </Select>
              </div>
              <div>
                <div className="flex justify-between items-center mb-1">
                  <label className="text-[10px] font-semibold text-[var(--color-muted)]">Font Size</label>
                  <span className="text-[10px] font-mono text-[var(--color-accent)] font-bold">{fontSize}px</span>
                </div>
                <Slider
                  min={40}
                  max={84}
                  step={2}
                  value={fontSize}
                  onValueChange={(val) => setFontSize(val)}
                  className="mt-2"
                />
              </div>
            </div>

            {/* 4 Live Color Palettes: Text Color, Active Pop, Emphasis Tag, Stroke Outline */}
            <div className="grid grid-cols-4 gap-1.5">
              <div>
                <label className="text-[9px] text-[var(--color-muted)] block mb-1 truncate">Text Color</label>
                <div className="flex items-center gap-1 p-1 bg-[var(--color-surface)] rounded-lg border border-[var(--color-line)]">
                  <input
                    type="color"
                    value={primaryColor}
                    onChange={(e) => setPrimaryColor(e.target.value)}
                    className="w-4 h-4 rounded cursor-pointer bg-transparent border-0"
                  />
                  <span className="text-[9px] font-mono text-[var(--color-text)] uppercase">{primaryColor}</span>
                </div>
              </div>
              <div>
                <label className="text-[9px] text-[var(--color-muted)] block mb-1 truncate">Active Pop</label>
                <div className="flex items-center gap-1 p-1 bg-[var(--color-surface)] rounded-lg border border-[var(--color-line)]">
                  <input
                    type="color"
                    value={activeColor}
                    onChange={(e) => setActiveColor(e.target.value)}
                    className="w-4 h-4 rounded cursor-pointer bg-transparent border-0"
                  />
                  <span className="text-[9px] font-mono text-[var(--color-text)] uppercase">{activeColor}</span>
                </div>
              </div>
              <div>
                <label className="text-[9px] text-[var(--color-muted)] block mb-1 truncate">Emphasis</label>
                <div className="flex items-center gap-1 p-1 bg-[var(--color-surface)] rounded-lg border border-[var(--color-line)]">
                  <input
                    type="color"
                    value={emphasisColor}
                    onChange={(e) => setEmphasisColor(e.target.value)}
                    className="w-4 h-4 rounded cursor-pointer bg-transparent border-0"
                  />
                  <span className="text-[9px] font-mono text-[var(--color-text)] uppercase">{emphasisColor}</span>
                </div>
              </div>
              <div>
                <label className="text-[9px] text-[var(--color-muted)] block mb-1 truncate">Stroke</label>
                <div className="flex items-center gap-1 p-1 bg-[var(--color-surface)] rounded-lg border border-[var(--color-line)]">
                  <input
                    type="color"
                    value={strokeColor}
                    onChange={(e) => setStrokeColor(e.target.value)}
                    className="w-4 h-4 rounded cursor-pointer bg-transparent border-0"
                  />
                  <span className="text-[9px] font-mono text-[var(--color-text)] uppercase">{strokeColor}</span>
                </div>
              </div>
            </div>

            {/* Tilt Angle & Background Style & Stroke Width */}
            <div className="grid grid-cols-3 gap-2">
              <div>
                <div className="flex justify-between items-center mb-1">
                  <label className="text-[9px] text-[var(--color-muted)]">Tilt</label>
                  <span className="text-[9px] font-mono text-[var(--color-accent)] font-bold">{rotationAngle}°</span>
                </div>
                <Slider
                  min={-12}
                  max={12}
                  step={1}
                  value={rotationAngle}
                  onValueChange={(val) => setRotationAngle(val)}
                  className="mt-1"
                />
              </div>
              <div>
                <label className="text-[9px] text-[var(--color-muted)] block mb-1">Background</label>
                <Select
                  value={bgMode}
                  onChange={(e) => setBgMode(e.target.value)}
                  className="h-7 text-xs px-1.5"
                >
                  <option value="none">None</option>
                  <option value="word">Active Word</option>
                  <option value="emphasis">Emphasis Pill</option>
                  <option value="phrase">Full Box</option>
                </Select>
              </div>
              <div>
                <label className="text-[9px] text-[var(--color-muted)] block mb-1">Stroke Width</label>
                <Select
                  value={strokeWidth}
                  onChange={(e) => setStrokeWidth(e.target.value)}
                  className="h-7 text-xs px-1.5"
                >
                  <option value="0">None</option>
                  <option value="2">2px Outline</option>
                  <option value="4">4px Heavy</option>
                </Select>
              </div>
            </div>

            {/* Random Flip Option */}
            <div className="flex items-center justify-between p-2 rounded-xl bg-[var(--color-surface)] border border-[var(--color-line)]">
              <div className="flex items-center gap-2">
                <Shuffle className="w-3.5 h-3.5 text-[var(--color-accent)]" />
                <div>
                  <span className="text-xs font-semibold text-[var(--color-text)] block">Random Flip Angle</span>
                  <span className="text-[9px] text-[var(--color-muted)]">Randomly flips +{rotationAngle}° and -{rotationAngle}°</span>
                </div>
              </div>
              <Switch
                checked={randomFlip}
                onCheckedChange={setRandomFlip}
              />
            </div>

            {/* Auto-Detect Emphasis Toggle */}
            <div className="flex items-center justify-between p-2 rounded-xl bg-[var(--color-surface)] border border-[var(--color-line)]">
              <div>
                <span className="text-xs font-semibold text-[var(--color-text)] block">Auto-Detect Emphasis</span>
                <span className="text-[9px] text-[var(--color-muted)]">Color keywords & punchlines</span>
              </div>
              <Switch
                checked={autoEmphasis}
                onCheckedChange={setAutoEmphasis}
              />
            </div>

            {/* Interactive Subtitle Canvas Display Preview */}
            <div className="p-3 rounded-xl bg-black border border-[var(--color-line)] flex flex-col items-center justify-center overflow-hidden min-h-[90px] relative select-none">
              <span className="text-[9px] uppercase tracking-wider text-[var(--color-muted)] absolute top-1.5 left-2.5 font-mono">
                Interactive Subtitle Canvas
              </span>
              <div
                className={`text-base font-black tracking-wide uppercase transition-all duration-300 inline-block mt-2 ${
                  bgMode === 'phrase' ? 'bg-black/80 px-3 py-1.5 rounded-xl border border-white/20' : ''
                }`}
                style={{
                  fontFamily: fontFamily,
                  transform: `rotate(${effectiveRotationAngle}deg)`,
                  color: primaryColor,
                  textShadow: `
                    -${strokeWidth}px -${strokeWidth}px 0 ${strokeColor},  ${strokeWidth}px -${strokeWidth}px 0 ${strokeColor},
                    -${strokeWidth}px  ${strokeWidth}px 0 ${strokeColor},  ${strokeWidth}px  ${strokeWidth}px 0 ${strokeColor},
                     0px 3px 6px rgba(0,0,0,0.8)
                  `
                }}
              >
                <span>I WORKED AT </span>
                <span
                  className={`inline-block transform scale-105 px-1.5 py-0.5 rounded-lg ${
                    bgMode === 'word' || (bgMode === 'emphasis' && autoEmphasis)
                      ? 'bg-black/80 border border-white/25 shadow-lg'
                      : ''
                  }`}
                  style={{
                    color: resolvedActiveColor,
                    textShadow: `
                      -${strokeWidth}px -${strokeWidth}px 0 ${strokeColor},  ${strokeWidth}px -${strokeWidth}px 0 ${strokeColor},
                      -${strokeWidth}px  ${strokeWidth}px 0 ${strokeColor},  ${strokeWidth}px  ${strokeWidth}px 0 ${strokeColor},
                       0px 3px 6px rgba(0,0,0,0.9)
                    `
                  }}
                >
                  SEVEN 11
                </span>
                <span> TO SURVIVE</span>
              </div>
            </div>
          </div>

          </div>
          <div hidden={panel !== "Audio"}>
          {/* Background Music & FX */}
          <div className="p-3.5 rounded-2xl bg-[var(--color-card)] border border-[var(--color-line)] space-y-2 shadow-sm text-xs">
            <div className="flex justify-between items-center">
              <span className="text-xs font-semibold text-[var(--color-text)]">Background Music & FX</span>
              <span
                className="text-[10px] text-[var(--color-muted)] hover:text-[var(--color-accent)] cursor-pointer"
                onClick={() => setOstOpen(true)}
              >
                + Add Music
              </span>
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
                      {ostSelect === 'none'
                        ? 'No Background OST'
                        : ostSelect === 'auto'
                        ? 'Auto Mood-Match (AI)'
                        : (musicLib.local_tracks.find((t) => t.id === ostSelect)?.title || ostSelect)}
                    </span>
                    <ChevronDown className="w-3.5 h-3.5 shrink-0 text-[var(--color-muted)]" />
                  </button>
                </PopoverTrigger>
                <PopoverContent className="w-72 p-2 max-h-80 overflow-y-auto space-y-1 bg-[var(--color-card)] border border-[var(--color-line)]" align="start">
                  <div className="flex items-center justify-between px-1.5 pb-1 border-b border-[var(--color-line)]">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-[var(--color-muted)]">Select &amp; Preview OST</span>
                    <button
                      type="button"
                      onClick={() => fetchMusicLibrary(true)}
                      className="text-[10px] text-[var(--color-muted)] hover:text-[var(--color-accent)] flex items-center gap-1"
                    >
                      <RefreshCw className={`w-3 h-3 ${loadingMusic ? 'animate-spin' : ''}`} />
                      <span>Refresh</span>
                    </button>
                  </div>

                  <button
                    type="button"
                    onClick={() => { setOstSelect('none'); setOstOpen(false) }}
                    className={`w-full text-left px-2 py-1.5 rounded-lg text-xs flex items-center justify-between hover:bg-[var(--color-surface)] ${ostSelect === 'none' ? 'bg-[var(--color-accent-soft)] text-[var(--color-accent)] font-semibold' : ''}`}
                  >
                    <span>No Background OST</span>
                    {ostSelect === 'none' && <Check className="w-3.5 h-3.5" />}
                  </button>

                  <button
                    type="button"
                    onClick={() => { setOstSelect('auto'); setOstOpen(false) }}
                    className={`w-full text-left px-2 py-1.5 rounded-lg text-xs flex items-center justify-between hover:bg-[var(--color-surface)] ${ostSelect === 'auto' ? 'bg-[var(--color-accent-soft)] text-[var(--color-accent)] font-semibold' : ''}`}
                  >
                    <span>Auto Mood-Match (AI)</span>
                    {ostSelect === 'auto' && <Check className="w-3.5 h-3.5" />}
                  </button>

                  <div className="text-[9px] font-bold uppercase tracking-wider text-[var(--color-muted)] px-1.5 pt-1">
                    Local Library ({musicLib.local_tracks.length})
                  </div>
                  {musicLib.local_tracks.map((t) => (
                    <div
                      key={t.id}
                      onClick={() => selectOstTrack(t)}
                      className={`px-2 py-1.5 rounded-lg text-xs flex items-center justify-between gap-2 cursor-pointer hover:bg-[var(--color-surface)] ${ostSelect === t.id ? 'bg-[var(--color-accent-soft)] text-[var(--color-accent)] font-semibold' : ''}`}
                    >
                      <button
                        type="button"
                        onClick={(e) => toggleAudioPreview(t, e)}
                        title={previewTrackId === t.id ? 'Stop preview' : 'Preview track'}
                        className="h-6 w-6 rounded-md bg-[var(--color-surface)] border border-[var(--color-line)] flex items-center justify-center shrink-0 hover:border-[var(--color-accent)]"
                      >
                        {previewTrackId === t.id ? <Square className="w-2.5 h-2.5 fill-current text-[var(--color-accent)]" /> : <Play className="w-2.5 h-2.5 fill-current" />}
                      </button>
                      <div className="min-w-0 flex-1">
                        <div className="truncate">{t.title}</div>
                        <div className="text-[9px] text-[var(--color-muted)] truncate">{t.artist} · {(t.moods || []).slice(0, 2).join(', ')}</div>
                      </div>
                      {ostSelect === t.id && <Check className="w-3.5 h-3.5 shrink-0" />}
                    </div>
                  ))}

                  {musicLib.github_tracks.length > 0 && (
                    <>
                      <div className="text-[9px] font-bold uppercase tracking-wider text-[var(--color-muted)] px-1.5 pt-1.5">
                        GitHub Free Audio ({musicLib.github_tracks.length})
                      </div>
                      {musicLib.github_tracks.map((t) => (
                        <div
                          key={t.id}
                          onClick={() => selectOstTrack(t)}
                          className="px-2 py-1.5 rounded-lg text-xs flex items-center justify-between gap-2 cursor-pointer hover:bg-[var(--color-surface)]"
                        >
                          <button
                            type="button"
                            onClick={(e) => toggleAudioPreview(t, e)}
                            title={previewTrackId === t.id ? 'Stop preview' : 'Preview track'}
                            className="h-6 w-6 rounded-md bg-[var(--color-surface)] border border-[var(--color-line)] flex items-center justify-center shrink-0 hover:border-[var(--color-accent)]"
                          >
                            {previewTrackId === t.id ? <Square className="w-2.5 h-2.5 fill-current text-[var(--color-accent)]" /> : <Play className="w-2.5 h-2.5 fill-current" />}
                          </button>
                          <div className="min-w-0 flex-1">
                            <div className="truncate">{t.title}</div>
                            <div className="text-[9px] text-[var(--color-muted)] truncate">{t.artist}</div>
                          </div>
                          {downloadingTrackId === t.id ? (
                            <RefreshCw className="w-3 h-3 animate-spin shrink-0 text-[var(--color-accent)]" />
                          ) : (
                            <Download className="w-3 h-3 shrink-0 text-[var(--color-muted)]" />
                          )}
                        </div>
                      ))}
                    </>
                  )}
                </PopoverContent>
              </Popover>
              <Select
                value={musicLevel}
                onChange={(e) => setMusicLevel(parseFloat(e.target.value))}
                className="h-7 text-xs"
              >
                <option value="-18">Auto-Ducking (-18dB)</option>
                <option value="-24">Quiet Background (-24dB)</option>
                <option value="-12">High Energy (-12dB)</option>
              </Select>
            </div>
            <div className="flex items-center justify-between text-[10px] text-[var(--color-muted)] pt-1">
              <label className="flex items-center gap-1 cursor-pointer">
                <input
                  type="checkbox"
                  checked={fxFlash}
                  onChange={(e) => setFxFlash(e.target.checked)}
                  className="accent-[var(--color-accent)]"
                />
                <span>Flash Cut</span>
              </label>
              <label className="flex items-center gap-1 cursor-pointer">
                <input
                  type="checkbox"
                  checked={fxProgress}
                  onChange={(e) => setFxProgress(e.target.checked)}
                  className="accent-[var(--color-accent)]"
                />
                <span>Progress Bar</span>
              </label>
              <label className="flex items-center gap-1 cursor-pointer">
                <input
                  type="checkbox"
                  checked={fxZoom}
                  onChange={(e) => setFxZoom(e.target.checked)}
                  className="accent-[var(--color-accent)]"
                />
                <span>Hook Zoom</span>
              </label>
            </div>
          </div>

          </div>
          <div hidden={panel !== "Effects"}>
          {/* 4b. Dedicated AI Keyframe Effects & SFX Section */}
          <EffectsStudioSection
            effectsConfig={effectsConfig}
            setEffectsConfig={setEffectsConfig}
            videoPath={videoPath}
            manualCamBox={manualCamBox}
          />

          </div>
          <div hidden={panel !== "Promos"}>
          {/* 5. Social Promos Overlay */}
          <div className="p-3 rounded-2xl bg-[var(--color-card)] border border-[var(--color-line)] shadow-sm space-y-2.5">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-1.5">
                <Sparkles className="w-3.5 h-3.5 text-[var(--color-accent)]" />
                <span className="text-[11px] font-bold text-[var(--color-text)] uppercase tracking-wider">Social Promos</span>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={onOpenPromoPlayground}
                  className="text-[10px] font-semibold text-[var(--color-accent)] hover:underline"
                >
                  Preview ↗
                </button>
                <Switch
                  checked={Boolean(promoConfig?.enabled)}
                  onCheckedChange={(v) => setPromoConfig?.((prev) => ({ ...prev, enabled: v }))}
                />
              </div>
            </div>

            {promoConfig?.enabled ? (
              <div className="space-y-2">
                {/* Quick Editable Handles */}
                <div className="space-y-1 max-h-36 overflow-y-auto pr-0.5">
                  {(promoConfig.items || []).map((it) => (
                    <div key={it.id} className="flex items-center gap-1.5">
                      <input
                        type="checkbox"
                        checked={it.enabled}
                        onChange={(e) =>
                          setPromoConfig?.((prev) => ({
                            ...prev,
                            items: (prev.items || []).map((x) => (x.id === it.id ? { ...x, enabled: e.target.checked } : x))
                          }))
                        }
                        className="accent-[var(--color-accent)] cursor-pointer shrink-0"
                      />
                      <SocialPlatformIcon platform={it.platform} customIconUrl={it.custom_icon_url} size={16} />
                      <Input
                        value={it.username}
                        onChange={(e) =>
                          setPromoConfig?.((prev) => ({
                            ...prev,
                            items: (prev.items || []).map((x) => (x.id === it.id ? { ...x, username: e.target.value } : x))
                          }))
                        }
                        placeholder={`${it.label} handle`}
                        className="h-6 text-[10px] px-2 flex-1"
                      />
                    </div>
                  ))}
                </div>

                {/* Position & Font */}
                <div className="grid grid-cols-2 gap-1.5">
                  <Select
                    value={promoConfig.position_preset || "top_center"}
                    onChange={(e) => {
                      const p = PROMO_POSITION_PRESETS.find((pr) => pr.id === e.target.value)
                      if (p && p.x !== null) {
                        setPromoConfig?.((prev) => ({ ...prev, position_preset: p.id, x_pct: p.x, y_pct: p.y }))
                      } else {
                        setPromoConfig?.((prev) => ({ ...prev, position_preset: e.target.value }))
                      }
                    }}
                    className="h-7 text-[10px]"
                  >
                    {PROMO_POSITION_PRESETS.map((p) => (
                      <option key={p.id} value={p.id}>{p.label}</option>
                    ))}
                  </Select>
                  <Select
                    value={promoConfig.font_file || "Montserrat-ExtraBold.ttf"}
                    onChange={(e) => setPromoConfig?.((prev) => ({ ...prev, font_file: e.target.value }))}
                    className="h-7 text-[10px]"
                  >
                    {availableFonts.length > 0 ? (
                      availableFonts.map((f) => (
                        <option key={f} value={f}>{fontFileToCssFamily(f)}</option>
                      ))
                    ) : (
                      <option value="Montserrat-ExtraBold.ttf">Montserrat ExtraBold</option>
                    )}
                  </Select>
                </div>

                {/* Promo Font Size */}
                <div className="flex items-center gap-2 px-0.5">
                  <span className="text-[10px] text-[var(--color-muted)] shrink-0">Size: {promoConfig.font_size ?? 24}px</span>
                  <Slider
                    min={14}
                    max={72}
                    step={1}
                    value={promoConfig.font_size ?? 24}
                    onValueChange={(v) => setPromoConfig?.((prev) => ({ ...prev, font_size: v }))}
                    className="flex-1"
                  />
                </div>

                {/* 3-Phase Animation Combo */}
                <div className="grid grid-cols-3 gap-1">
                  <Select
                    value={promoConfig.fade_in || "fade"}
                    onChange={(e) => setPromoConfig?.((prev) => ({ ...prev, fade_in: e.target.value }))}
                    className="h-6 text-[9px] px-1"
                    title="Fade In Animation"
                  >
                    <option value="fade">In: Fade</option>
                    <option value="slide_up">In: Slide Up</option>
                    <option value="slide_down">In: Slide Dn</option>
                    <option value="none">In: None</option>
                  </Select>
                  <Select
                    value={promoConfig.middle_anim || "float"}
                    onChange={(e) => setPromoConfig?.((prev) => ({ ...prev, middle_anim: e.target.value }))}
                    className="h-6 text-[9px] px-1"
                    title="Middle Animation"
                  >
                    <option value="float">Mid: Float</option>
                    <option value="pulse">Mid: Pulse</option>
                    <option value="none">Mid: None</option>
                  </Select>
                  <Select
                    value={promoConfig.fade_out || "fade"}
                    onChange={(e) => setPromoConfig?.((prev) => ({ ...prev, fade_out: e.target.value }))}
                    className="h-6 text-[9px] px-1"
                    title="Fade Out Animation"
                  >
                    <option value="fade">Out: Fade</option>
                    <option value="slide_up">Out: Slide Up</option>
                    <option value="slide_down">Out: Slide Dn</option>
                    <option value="none">Out: None</option>
                  </Select>
                </div>

                {/* Border Toggle + Add Custom + Preview Button */}
                <div className="flex items-center justify-between pt-0.5 text-[10px]">
                  <label className="flex items-center gap-1 cursor-pointer text-[var(--color-muted)]">
                    <input
                      type="checkbox"
                      checked={Boolean(promoConfig.border_enabled)}
                      onChange={(e) => setPromoConfig?.((prev) => ({ ...prev, border_enabled: e.target.checked }))}
                      className="accent-[var(--color-accent)]"
                    />
                    <span>Border</span>
                  </label>
                  <button
                    type="button"
                    onClick={() =>
                      setPromoConfig?.((prev) => ({
                        ...prev,
                        items: [
                          ...(prev.items || []),
                          {
                            id: `custom_${Date.now()}`,
                            platform: "custom",
                            label: "Custom",
                            username: "@custom_promo",
                            enabled: true,
                            custom_icon_url: ""
                          }
                        ]
                      }))
                    }
                    className="text-[10px] text-[var(--color-muted)] hover:text-[var(--color-accent)] inline-flex items-center gap-0.5"
                  >
                    <Plus className="w-3 h-3" /> Custom
                  </button>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={onOpenPromoPlayground}
                    className="h-6 px-2 text-[10px] border-[var(--color-accent)]/40 text-[var(--color-accent)]"
                  >
                    Studio &amp; Drag ↗
                  </Button>
                </div>
              </div>
            ) : (
              <div className="text-[10px] text-[var(--color-muted)] italic">
                None (Promos hidden on rendered reels)
              </div>
            )}
          </div>

          </div>
        </div>

        {/* ========================================================
            CENTER PREVIEW MONITOR (6 cols) - Visual Hero Centerpiece
            ======================================================== */}
        <div className="lg:col-span-5 min-w-0 flex flex-col justify-start space-y-3 min-h-[460px]">
          
          {/* Monitor Header */}
          <div className="flex items-center justify-between px-1">
            <div className="flex items-center gap-2">
              <div className="px-2.5 py-1 rounded-lg bg-[var(--color-surface)] border border-[var(--color-line)] text-xs font-semibold text-[var(--color-text)] flex items-center gap-1">
                <span>{aspectRatio}</span>
                <span className="text-[9px] text-[var(--color-muted)]">Reel</span>
              </div>
              <div className="px-2.5 py-1 rounded-lg bg-[var(--color-surface)] border border-[var(--color-line)] text-xs font-semibold text-emerald-400 flex items-center gap-1.5">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse"></span>
                <span>Preview</span>
              </div>
            </div>

            <div className="flex items-center gap-2 text-xs font-mono text-[var(--color-muted)]">
              <span>{currentTimecode}</span>
              <span className="px-1.5 py-0.5 rounded bg-[var(--color-surface)] border border-[var(--color-line)] text-[10px] text-[var(--color-text)]">
                1080p
              </span>
            </div>
          </div>

          {/* Central Video Player */}
          <div className="flex-1 bg-black rounded-3xl border-2 border-[var(--color-line)] overflow-hidden relative shadow-2xl flex items-center justify-center min-h-[380px] max-h-[560px]">
            <div className="relative w-full h-full bg-black flex items-center justify-center overflow-hidden">
              <video
                ref={videoPlayerRef}
                playsInline
                preload="metadata"
                src={activeClip ? activeClip.file : (videoPath ? `/api/source-video-stream?path=${encodeURIComponent(videoPath)}` : undefined)}
                className="w-full h-full object-contain bg-black"
                onPlay={() => setIsPlaying(true)}
                onPause={() => setIsPlaying(false)}
                onEnded={() => {
                  setIsPlaying(false)
                  setProgressPct(100)
                }}
                onLoadedMetadata={() => {
                  if (videoPlayerRef.current) {
                    const d = videoPlayerRef.current.duration || 0
                    setProgressPct(0)
                    setCurrentTimecode(formatTimecode(0, d))
                  }
                }}
                onTimeUpdate={() => {
                  if (videoPlayerRef.current) {
                    const c = videoPlayerRef.current.currentTime || 0
                    const d = videoPlayerRef.current.duration || 0
                    setCurrentTimecode(formatTimecode(c, d))
                    setProgressPct(d > 0 ? Math.min(100, (c / d) * 100) : 0)
                  }
                }}
              />
            </div>

            {/* Floating Viral Hook Score Badge */}
            <div className="absolute top-4 left-4 z-10">
              <span className="text-[10px] font-bold uppercase tracking-wider text-[var(--color-accent)] bg-[var(--color-accent-soft)] px-2.5 py-1 rounded-full border border-[var(--color-accent)]/40 backdrop-blur-md">
                Viral Score: {activeClip ? activeClip.score : "98.5"}
              </span>
            </div>
          </div>

          {/* Transport Control Bar */}
          <div className="p-3 rounded-2xl bg-[var(--color-card)] border border-[var(--color-line)] flex items-center justify-between gap-3 shadow-sm">
            <div className="flex items-center gap-1.5">
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  if (videoPlayerRef.current) videoPlayerRef.current.currentTime -= 5
                }}
                className="h-8 px-2.5 rounded-xl border-[var(--color-line)] bg-[var(--color-surface)] text-[var(--color-text)] text-xs"
                title="Rewind 5s"
              >
                <CircleChevronsRight className="w-4 h-4 rotate-180" />
              </Button>
              <Button
                size="sm"
                onClick={togglePlay}
                className="h-8 px-3 rounded-xl bg-gradient-to-r from-purple-600 to-indigo-600 hover:from-purple-500 hover:to-indigo-500 text-white text-xs font-bold flex items-center justify-center shadow"
                title={isPlaying ? "Pause" : "Play"}
              >
                {isPlaying ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4" />}
              </Button>
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  if (videoPlayerRef.current) videoPlayerRef.current.currentTime += 5
                }}
                className="h-8 px-2.5 rounded-xl border-[var(--color-line)] bg-[var(--color-surface)] text-[var(--color-text)] text-xs"
                title="Forward 5s"
              >
                <CircleChevronsRight className="w-4 h-4" />
              </Button>
            </div>

            {/* Playhead Scrubber */}
            <div className="flex-1 mx-2">
              <Slider
                min={0}
                max={100}
                step={0.2}
                value={progressPct}
                onValueChange={(val) => {
                  const pct = Array.isArray(val) ? val[0] : val
                  setProgressPct(pct)
                  if (videoPlayerRef.current && videoPlayerRef.current.duration) {
                    const nextT = (pct / 100) * videoPlayerRef.current.duration
                    videoPlayerRef.current.currentTime = nextT
                    setCurrentTimecode(formatTimecode(nextT, videoPlayerRef.current.duration))
                  }
                }}
              />
            </div>

            <div className="flex items-center gap-2">
              <Button
                variant="ghost"
                size="icon"
                onClick={toggleMute}
                className="h-8 w-8 rounded-xl text-[var(--color-muted)] hover:text-[var(--color-text)] hover:bg-[var(--color-surface)]"
              >
                {isMuted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
              </Button>
              <Button
                variant="ghost"
                size="icon"
                onClick={() => {
                  if (videoPlayerRef.current && videoPlayerRef.current.requestFullscreen) {
                    videoPlayerRef.current.requestFullscreen()
                  }
                }}
                className="h-8 w-8 rounded-xl text-[var(--color-muted)] hover:text-[var(--color-text)] hover:bg-[var(--color-surface)]"
              >
                <Maximize2 className="w-4 h-4" />
              </Button>
            </div>
          </div>

          {/* Clip Info Card */}
          <div className="p-3 rounded-2xl bg-[var(--color-card)] border border-[var(--color-line)] flex items-center justify-between text-xs">
            <div className="min-w-0 flex-1 pr-3">
              <h4 className="font-bold text-[var(--color-text)] truncate">
                {activeClip ? activeClip.title : "Select a clip to preview"}
              </h4>
              <p className="text-[11px] text-[var(--color-muted)] italic truncate mt-0.5">
                {activeClip ? `"${activeClip.excerpt}"` : "Viral excerpts and spoken hooks will appear here."}
              </p>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <span className="text-[10px] font-mono text-[var(--color-muted)] hidden sm:inline">
                Track: {activeClip ? activeClip.music : "None"}
              </span>
              {activeClip && (
                <a
                  href={activeClip.file}
                  download={`${activeClip.clip_id}.mp4`}
                  className="px-3 py-1.5 rounded-xl border border-[var(--color-line)] bg-[var(--color-surface)] text-[var(--color-text)] text-xs font-medium hover:border-[var(--color-accent)]"
                >
                  Download
                </a>
              )}
              <Button
                size="sm"
                onClick={onOpenYouTubeModal}
                className="h-7 px-3 rounded-xl bg-red-600 hover:bg-red-500 text-white font-medium text-xs flex items-center gap-1 shadow"
              >
                <Share2 className="w-3 h-3" />
                <span>Post</span>
              </Button>
            </div>
          </div>

        </div>

        {/* ========================================================
            RIGHT COLUMN (3 cols): Action Buttons, Progress, Engine Logs
            ======================================================== */}
        <div className="lg:col-span-3 space-y-3.5 flex flex-col justify-start">
          
          {/* Action Buttons: Generate & Shuffle */}
          <div className="space-y-2">
            <Button
              onClick={() => onTriggerClipping(false)}
              disabled={generationState.status === 'processing'}
              className="w-full h-12 rounded-2xl bg-gradient-to-r from-purple-600 via-indigo-600 to-purple-600 hover:from-purple-500 hover:to-indigo-500 text-white text-sm font-bold flex items-center justify-center gap-2 shadow-lg shadow-purple-500/20"
            >
              <Sparkles className="w-4 h-4 fill-current" />
              <span>Generate {clipCount} Clips</span>
            </Button>

            <Button
              onClick={() => onTriggerClipping(true)}
              disabled={generationState.status === 'processing'}
              variant="outline"
              className="w-full h-9 rounded-2xl border-[var(--color-line)] bg-[var(--color-surface)] hover:bg-[var(--color-card)] text-[var(--color-text)] text-xs font-semibold flex items-center justify-center gap-1.5 transition"
            >
              <Shuffle className="w-3.5 h-3.5 text-[var(--color-accent)]" />
              <span>Shuffle &amp; Generate New Clips</span>
            </Button>

            {generationState.status === 'processing' && (
              <Button
                onClick={onStopClipping}
                variant="destructive"
                className="w-full h-10 rounded-2xl bg-red-600 hover:bg-red-500 text-white text-xs font-bold flex items-center justify-center gap-2 shadow-lg shadow-red-500/20"
              >
                <Square className="w-3.5 h-3.5 fill-current" />
                <span>Stop Clipping Process</span>
              </Button>
            )}
          </div>

          {/* Generation Progress Card */}
          <div className="p-4 rounded-2xl bg-[var(--color-card)] border border-[var(--color-line)] space-y-3.5 shadow-sm">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-[var(--color-text)]">Generation Progress</span>
              <span className="text-sm font-mono font-bold text-[var(--color-accent)]">{generationState.progress}%</span>
            </div>

            {/* Main gradient progress bar */}
            <div className="w-full bg-[var(--color-surface)] h-2.5 rounded-full overflow-hidden border border-[var(--color-line)]">
              <div
                className="bg-gradient-to-r from-purple-500 via-indigo-500 to-[var(--color-accent)] h-full transition-all duration-300"
                style={{ width: `${generationState.progress}%` }}
              />
            </div>

            {(generationState.status === 'processing' || (generationState.status === 'completed' && procElapsedSec > 0)) && (
              <div className="flex items-center justify-between text-[11px] font-mono px-2.5 py-1.5 rounded-xl bg-[var(--color-surface)] border border-[var(--color-line)]">
                <span className="text-[var(--color-muted)]">
                  {generationState.status === 'processing' ? 'Est. Time:' : 'Total Time:'}{' '}
                  <strong className="text-[var(--color-accent)]">
                    {generationState.status === 'processing' ? formatMinSec(procEtaSec) : formatMinSec(procElapsedSec)}
                  </strong>
                </span>
                <span className="text-[var(--color-muted)]">
                  Elapsed: <strong className="text-[var(--color-text)]">{formatMinSec(procElapsedSec)}</strong>
                </span>
              </div>
            )}

            <p className="text-xs font-medium text-[var(--color-muted)]">{generationState.stage}</p>

            {/* 5-Stage Stepper */}
            <div className="space-y-2 pt-1 border-t border-[var(--color-line)] text-xs">
              {[
                { stage: "Analyzing Video", threshold: 15 },
                { stage: "Transcribing Audio", threshold: 35 },
                { stage: "Detecting Moments", threshold: 60 },
                { stage: "Generating Clips", threshold: 85 },
                { stage: "Rendering & Finalizing", threshold: 100 },
              ].map((step, idx) => {
                const isDone = generationState.progress >= step.threshold
                const isCurrent = !isDone && (idx === 0 || generationState.progress >= [0, 15, 35, 60, 85][idx])
                return (
                  <div key={step.stage} className="flex items-center gap-2.5">
                    <span
                      className={`w-4 h-4 rounded-full flex items-center justify-center text-[10px] font-bold ${
                        isDone
                          ? "bg-emerald-500/20 text-emerald-400"
                          : isCurrent
                          ? "bg-[var(--color-accent-soft)] text-[var(--color-accent)] animate-pulse"
                          : "bg-[var(--color-surface)] text-[var(--color-muted)]"
                      }`}
                    >
                      {isDone ? (
                        <Check className="w-3 h-3 text-emerald-400" />
                      ) : isCurrent ? (
                        <span className="w-1.5 h-1.5 rounded-full bg-[var(--color-accent)]" />
                      ) : (
                        <span className="w-1.5 h-1.5 rounded-full bg-[var(--color-muted)]/40" />
                      )}
                    </span>
                    <span
                      className={`${
                        isCurrent
                          ? "text-[var(--color-text)] font-semibold"
                          : "text-[var(--color-muted)]"
                      }`}
                    >
                      {step.stage}
                    </span>
                  </div>
                )
              })}
            </div>
          </div>

          {/* Engine Logs Terminal */}
          <div className="p-4 rounded-2xl bg-[var(--color-card)] border border-[var(--color-line)] space-y-2.5 shadow-sm flex-1 flex flex-col min-h-[160px]">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse"></span>
                <span className="text-xs font-bold text-[var(--color-text)]">Engine Logs</span>
              </div>
              <span className="text-[9px] font-mono px-2 py-0.5 rounded bg-emerald-500/10 text-emerald-400 border border-emerald-500/20 font-bold">
                Live
              </span>
            </div>
            <div className="flex-1 bg-black/60 rounded-xl p-3 border border-[var(--color-line)] overflow-y-auto custom-scrollbar font-mono text-[11px] text-[var(--color-muted)] space-y-1 select-text">
              <div className="text-emerald-400 font-semibold">[Ready] openClip AI Engine initialized.</div>
              {generationState.logs && generationState.logs.length > 0 ? (
                generationState.logs.map((log, i) => (
                  <div key={i} className="leading-snug">{log}</div>
                ))
              ) : (
                <div>Awaiting media input...</div>
              )}
            </div>
          </div>

        </div>

      </div>

      {/* ========================================================
          BOTTOM PANEL: Generated Clips & Timeline Gallery
          ======================================================== */}
      <div className="h-44 bg-[var(--color-card)] border border-[var(--color-line)] rounded-2xl p-3 flex flex-col justify-between shadow-sm shrink-0">
        
        {/* Header Bar */}
        <div className="flex items-center justify-between pb-2 border-b border-[var(--color-line)]">
          <div className="flex items-center gap-3">
            <button className="text-xs font-bold text-[var(--color-text)] flex items-center gap-1.5 pb-0.5 border-b-2 border-[var(--color-accent)]">
              <span>Generated Clips</span>
              <span className="text-[10px] font-mono px-2 py-0.2 rounded-full bg-[var(--color-accent-soft)] text-[var(--color-accent)] font-bold">
                {galleryProjects[activeProjectIdx]?.clips?.length || 0}
              </span>
            </button>
            <span className="text-xs font-medium text-[var(--color-muted)] cursor-pointer hover:text-[var(--color-text)]">
              Timeline Mode
            </span>

            {/* Folder selection pills */}
            {galleryProjects.length > 0 && (
              <div className="hidden sm:flex items-center gap-1.5 pl-2 border-l border-[var(--color-line)] overflow-x-auto max-w-2xl custom-scrollbar">
                {galleryProjects.map((p, idx) => (
                  <button
                    key={p.folder_name}
                    onClick={() => setActiveProjectIdx(idx)}
                    className={`px-2.5 py-1 rounded-xl text-[10px] font-medium border transition shrink-0 flex items-center gap-1.5 ${
                      idx === activeProjectIdx
                        ? "bg-[var(--color-accent)] text-white border-[var(--color-accent)] font-bold shadow-xs"
                        : "bg-[var(--color-surface)] border-[var(--color-line)] text-[var(--color-muted)] hover:text-[var(--color-text)]"
                    }`}
                  >
                    <Folder className="w-3 h-3 text-[var(--color-accent)]" />
                    <span>{p.display_name} ({p.clip_count})</span>
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Action buttons: Refresh, Export All */}
          <div className="flex items-center gap-2 text-xs">
            <Button
              variant="outline"
              size="sm"
              onClick={onRefreshGallery}
              className="h-7 px-2.5 rounded-xl border-[var(--color-line)] bg-[var(--color-surface)] text-xs text-[var(--color-muted)] hover:text-[var(--color-text)]"
              title="Refresh Gallery"
            >
              <RotateCcw className="w-3.5 h-3.5" />
            </Button>
            <Button
              size="sm"
              onClick={onOpenYouTubeModal}
              className="h-7 px-3 rounded-xl bg-gradient-to-r from-purple-600 to-indigo-600 hover:from-purple-500 hover:to-indigo-500 text-white text-xs font-semibold shadow"
            >
              <span>Export All ↗</span>
            </Button>
          </div>
        </div>

        {/* Horizontal Strip of Generated Clips */}
        <div className="flex-1 flex items-center gap-3 overflow-x-auto pt-2 custom-scrollbar">
          {galleryProjects[activeProjectIdx]?.clips?.map((clip, cIdx) => {
            const isSelected = activeClip?.file === clip.file
            return (
              <div
                key={clip.id}
                onClick={() => setActiveClip(clip)}
                className={`shrink-0 w-40 h-28 rounded-xl bg-[var(--color-surface)] border p-2 flex flex-col justify-between cursor-pointer transition relative group overflow-hidden ${
                  isSelected
                    ? "border-[var(--color-accent)] ring-1 ring-[var(--color-accent)] shadow-md shadow-[var(--color-accent-glow)]"
                    : "border-[var(--color-line)] hover:border-[var(--color-accent)]/60"
                }`}
              >
                <div className="flex items-center justify-between">
                  <span className="text-[10px] font-mono font-bold text-[var(--color-accent)]">Clip {clip.id}</span>
                  <span className="text-[9px] font-mono px-1.5 py-0.5 rounded bg-black/60 text-white">
                    {clip.duration}s
                  </span>
                </div>
                <div className="text-xs font-semibold text-[var(--color-text)] truncate">
                  {clip.title}
                </div>
                <div className="flex items-center justify-between text-[9px] text-[var(--color-muted)]">
                  <span>Score: {clip.score}</span>
                  <span className="text-emerald-400 font-semibold">1080p</span>
                </div>
              </div>
            )
          })}

          {/* Add to project card */}
          <div
            onClick={() => fileInputRef.current && fileInputRef.current.click()}
            className="shrink-0 w-36 h-28 rounded-xl bg-[var(--color-surface)] border border-dashed border-[var(--color-line)] p-2 flex flex-col justify-center items-center text-center cursor-pointer hover:border-[var(--color-accent)] transition"
          >
            <span className="text-xl text-[var(--color-accent)] mb-1">+</span>
            <span className="text-xs font-semibold text-[var(--color-text)]">Add Video</span>
            <span className="text-[10px] text-[var(--color-muted)]">Upload source</span>
          </div>
        </div>

      </div>

    </div>
  )
}
