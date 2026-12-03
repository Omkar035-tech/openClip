import * as React from "react"
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Select } from "@/components/ui/select"
import { Slider } from "@/components/ui/slider"
import { Switch } from "@/components/ui/switch"
import { Badge } from "@/components/ui/badge"
import {
  Sparkles,
  X,
  Play,
  Pause,
  RotateCcw,
  Plus,
  Trash2,
  Upload,
  Move,
  Check,
  EyeOff
} from "lucide-react"

export const PROMO_POSITION_PRESETS = [
  { id: "top_center", label: "Top Center", x: 0.5, y: 0.10 },
  { id: "top_left", label: "Top Left", x: 0.28, y: 0.10 },
  { id: "top_right", label: "Top Right", x: 0.72, y: 0.10 },
  { id: "upper_third", label: "Upper Third", x: 0.5, y: 0.22 },
  { id: "middle_center", label: "Middle Center", x: 0.5, y: 0.50 },
  { id: "above_captions", label: "Above Captions", x: 0.5, y: 0.58 },
  { id: "bottom_center", label: "Bottom Center", x: 0.5, y: 0.88 },
  { id: "bottom_left", label: "Bottom Left", x: 0.28, y: 0.88 },
  { id: "bottom_right", label: "Bottom Right", x: 0.72, y: 0.88 },
  { id: "custom", label: "Custom (Drag & Drop)", x: null, y: null }
]

export const DEFAULT_PROMO_CONFIG = {
  enabled: true,
  layout_style: "row",
  item_gap: 16,
  separator: "|",
  font_file: "Montserrat-ExtraBold.ttf",
  font_size: 24,
  text_color: "#FFFFFF",
  bg_enabled: true,
  bg_color: "rgba(15,15,24,0.78)",
  bg_hex: "#0F0F18",
  bg_opacity: 0.78,
  border_enabled: true,
  border_color: "#A855F7",
  border_width: 2,
  border_radius: 16,
  position_preset: "top_center",
  x_pct: 0.5,
  y_pct: 0.12,
  fade_in: "fade",
  middle_anim: "float",
  fade_out: "fade",
  fade_in_sec: 0.6,
  fade_out_sec: 0.6,
  cycle_sec: 3.5,
  items: [
    { id: "twitch", platform: "twitch", label: "Twitch", username: "twitch.tv/ayo_its_yog", enabled: true, custom_icon_url: "" },
    { id: "discord", platform: "discord", label: "Discord", username: "discord.gg/5SJGzHkZt", enabled: true, custom_icon_url: "" },
    { id: "instagram", platform: "instagram", label: "Instagram", username: "instagram.com/ayo_yog.irl", enabled: true, custom_icon_url: "" },
    { id: "tiktok", platform: "tiktok", label: "TikTok", username: "tiktok.com/@ayo_its_yog", enabled: true, custom_icon_url: "" },
    { id: "youtube", platform: "youtube", label: "YouTube", username: "youtube.com/@ayo_its_yog", enabled: false, custom_icon_url: "" }
  ]
}

export function hexOpacityToRgba(hex, opacity) {
  const clean = (hex || "#0F0F18").replace("#", "")
  const full = clean.length === 3 ? clean.split("").map(c => c + c).join("") : clean.padEnd(6, "0")
  const r = parseInt(full.slice(0, 2), 16) || 15
  const g = parseInt(full.slice(2, 4), 16) || 15
  const b = parseInt(full.slice(4, 6), 16) || 24
  return `rgba(${r},${g},${b},${Number(opacity ?? 0.78).toFixed(2)})`
}

export function fontFileToCssFamily(fontFile) {
  if (!fontFile) return "Montserrat"
  return fontFile
    .replace(/\.(ttf|otf)$/i, "")
    .replace(/-(Regular|Bold|ExtraBold)$/i, "")
    .replace(/([a-z])([A-Z])/g, "$1 $2")
}

export function SocialPlatformIcon({ platform, customIconUrl, size = 18 }) {
  if (customIconUrl) {
    return (
      <img
        src={customIconUrl}
        alt={platform || "promo"}
        style={{ width: size, height: size }}
        className="rounded-md object-cover shrink-0"
      />
    )
  }

  const p = (platform || "custom").toLowerCase()
  const style = { width: size, height: size }

  if (p === "twitch") {
    return (
      <span style={style} className="rounded-md bg-[#9146FF] text-white inline-flex items-center justify-center shrink-0">
        <svg viewBox="0 0 24 24" className="w-[65%] h-[65%] fill-current">
          <path d="M4 2L2 6v14h5v2h3l2-2h4l6-6V2H4zm16 11l-3 3h-5l-3 3v-3H5V4h15v9zM15 7h2v5h-2V7zm-5 0h2v5h-2V7z" />
        </svg>
      </span>
    )
  }
  if (p === "discord") {
    return (
      <span style={style} className="rounded-md bg-[#5865F2] text-white inline-flex items-center justify-center shrink-0">
        <svg viewBox="0 0 24 24" className="w-[68%] h-[68%] fill-current">
          <path d="M19.5 6.2A16.5 16.5 0 0 0 15.3 5l-.5 1a15 15 0 0 0-5.6 0L8.7 5a16.5 16.5 0 0 0-4.2 1.2C2 10 1.4 13.7 1.7 17.3a16.8 16.8 0 0 0 5.1 2.6l1.1-1.7a10.6 10.6 0 0 1-1.7-.8l.4-.3a11.8 11.8 0 0 0 10.8 0l.4.3a10.6 10.6 0 0 1-1.7.8l1.1 1.7a16.8 16.8 0 0 0 5.1-2.6c.4-4.2-.6-7.8-2.8-11.1zM9.2 14.8c-1 0-1.8-.9-1.8-2s.8-2 1.8-2 1.8.9 1.8 2-.8 2-1.8 2zm5.6 0c-1 0-1.8-.9-1.8-2s.8-2 1.8-2 1.8.9 1.8 2-.8 2-1.8 2z" />
        </svg>
      </span>
    )
  }
  if (p === "instagram") {
    return (
      <span
        style={{
          ...style,
          background: "linear-gradient(135deg, #f09433 0%, #e6683c 25%, #dc2743 50%, #cc2366 75%, #bc1888 100%)"
        }}
        className="rounded-md text-white inline-flex items-center justify-center shrink-0"
      >
        <svg viewBox="0 0 24 24" className="w-[66%] h-[66%] fill-none stroke-current" strokeWidth="2.2">
          <rect x="3" y="3" width="18" height="18" rx="5" />
          <circle cx="12" cy="12" r="4" />
          <circle cx="17.5" cy="6.5" r="1" className="fill-current stroke-none" />
        </svg>
      </span>
    )
  }
  if (p === "tiktok") {
    return (
      <span style={style} className="rounded-md bg-[#121216] border border-white/20 text-white inline-flex items-center justify-center shrink-0">
        <svg viewBox="0 0 24 24" className="w-[65%] h-[65%] fill-current">
          <path d="M19.3 7.5a5.2 5.2 0 0 1-3.3-1.2 5.1 5.1 0 0 1-1.6-2.9V3h-3.1v12.2a2.6 2.6 0 1 1-2.6-2.6c.3 0 .6.1.9.2V9.6a5.8 5.8 0 0 0-.9-.1 5.7 5.7 0 1 0 5.7 5.7V9.4a8.2 8.2 0 0 0 4.9 1.6V7.5z" />
        </svg>
      </span>
    )
  }
  if (p === "youtube") {
    return (
      <span style={style} className="rounded-md bg-[#FF0000] text-white inline-flex items-center justify-center shrink-0">
        <svg viewBox="0 0 24 24" className="w-[65%] h-[65%] fill-current">
          <path d="M8 5v14l11-7z" />
        </svg>
      </span>
    )
  }
  return (
    <span style={style} className="rounded-md bg-purple-600 text-white inline-flex items-center justify-center shrink-0">
      <Sparkles className="w-[65%] h-[65%]" />
    </span>
  )
}

export function PromoPlaygroundModal({
  open,
  onClose,
  promoConfig,
  onApplyPromoConfig,
  aspectRatio = "9:16",
  availableFonts = []
}) {
  const [draft, setDraft] = React.useState(() => ({ ...DEFAULT_PROMO_CONFIG, ...(promoConfig || {}) }))
  const [isPlaying, setIsPlaying] = React.useState(true)
  const [simTime, setSimTime] = React.useState(0)
  const DEMO_DURATION = 8.0 // seconds simulated clip
  const stageRef = React.useRef(null)
  const draggingRef = React.useRef(false)
  const [uploadingId, setUploadingId] = React.useState(null)

  React.useEffect(() => {
    if (open) {
      setDraft({ ...DEFAULT_PROMO_CONFIG, ...(promoConfig || {}) })
      setSimTime(0)
      setIsPlaying(true)
    }
  }, [open, promoConfig])

  // Animation playback loop (60fps smooth preview)
  React.useEffect(() => {
    if (!open || !isPlaying) return
    let rafId = null
    let last = performance.now()
    const tick = (now) => {
      const dt = (now - last) / 1000
      last = now
      setSimTime((prev) => (prev + dt) % DEMO_DURATION)
      rafId = requestAnimationFrame(tick)
    }
    rafId = requestAnimationFrame(tick)
    return () => {
      if (rafId) cancelAnimationFrame(rafId)
    }
  }, [open, isPlaying])

  const updateDraft = (patch) => {
    setDraft((prev) => ({ ...prev, ...patch }))
  }

  const updateItem = (id, patch) => {
    setDraft((prev) => ({
      ...prev,
      items: (prev.items || []).map((it) => (it.id === id ? { ...it, ...patch } : it))
    }))
  }

  const addCustomItem = () => {
    const uid = `custom_${Date.now()}`
    setDraft((prev) => ({
      ...prev,
      items: [
        ...(prev.items || []),
        { id: uid, platform: "custom", label: "Custom", username: "@your_custom_handle", enabled: true, custom_icon_url: "" }
      ]
    }))
  }

  const removeItem = (id) => {
    setDraft((prev) => ({
      ...prev,
      items: (prev.items || []).filter((it) => it.id !== id)
    }))
  }

  const handleUploadIcon = async (id, file) => {
    if (!file) return
    setUploadingId(id)
    try {
      const fd = new FormData()
      fd.append("file", file)
      const res = await fetch("/api/promos/upload-icon", { method: "POST", body: fd })
      const data = await res.json()
      if (res.ok && data.url) {
        updateItem(id, { custom_icon_url: data.url })
      } else {
        alert(data.detail || "Failed to upload icon")
      }
    } catch (e) {
      alert("Upload error: " + e.message)
    } finally {
      setUploadingId(null)
    }
  }

  // Drag & Drop positioning on aspect-ratio stage
  const updatePositionFromPointer = (clientX, clientY) => {
    const el = stageRef.current
    if (!el) return
    const rect = el.getBoundingClientRect()
    const nx = Math.max(0.08, Math.min(0.92, (clientX - rect.left) / rect.width))
    const ny = Math.max(0.05, Math.min(0.95, (clientY - rect.top) / rect.height))
    updateDraft({
      x_pct: Number(nx.toFixed(3)),
      y_pct: Number(ny.toFixed(3)),
      position_preset: "custom"
    })
  }

  const handlePointerDown = (e) => {
    e.preventDefault()
    draggingRef.current = true
    e.currentTarget.setPointerCapture?.(e.pointerId)
    updatePositionFromPointer(e.clientX, e.clientY)
  }

  const handlePointerMove = (e) => {
    if (!draggingRef.current) return
    updatePositionFromPointer(e.clientX, e.clientY)
  }

  const handlePointerUp = () => {
    draggingRef.current = false
  }

  // Compute live animation transform & opacity from simTime
  const activeItems = (draft.items || []).filter((it) => it.enabled && it.username.trim())
  const fadeInSec = Math.max(0.1, Number(draft.fade_in_sec || 0.6))
  const fadeOutSec = Math.max(0.1, Number(draft.fade_out_sec || 0.6))

  let alphaIn = 1.0
  let dyIn = 0
  if (draft.fade_in !== "none" && simTime < fadeInSec) {
    const p = Math.max(0, Math.min(1, simTime / fadeInSec))
    alphaIn = p
    if (draft.fade_in === "slide_up") dyIn = (1 - p) * 18
    else if (draft.fade_in === "slide_down") dyIn = -(1 - p) * 18
  }

  let alphaOut = 1.0
  let dyOut = 0
  const rem = DEMO_DURATION - simTime
  if (draft.fade_out !== "none" && rem < fadeOutSec) {
    const p = Math.max(0, Math.min(1, rem / fadeOutSec))
    alphaOut = p
    if (draft.fade_out === "slide_up") dyOut = -(1 - p) * 18
    else if (draft.fade_out === "slide_down") dyOut = (1 - p) * 18
  }

  const animOpacity = draft.enabled ? Math.min(alphaIn, alphaOut) : 0
  let dyMid = 0
  let scaleMid = 1.0
  if (draft.middle_anim === "float") {
    dyMid = Math.sin(simTime * 2.5) * 4
  } else if (draft.middle_anim === "pulse") {
    scaleMid = 1.0 + 0.035 * Math.sin(simTime * 3.5)
  }

  const visibleItems =
    draft.layout_style === "cycle" && activeItems.length > 1
      ? [activeItems[Math.floor(simTime / (draft.cycle_sec || 3.5)) % activeItems.length]]
      : activeItems

  const TARGET_RESOLUTIONS = {
    "16:9": [1920, 1080],
    "1:1": [1080, 1080],
    "4:5": [1080, 1350],
    "2:3": [1080, 1620],
    "9:16": [1080, 1920]
  }
  const [targetW, targetH] = TARGET_RESOLUTIONS[aspectRatio] || [1080, 1920]
  const isHorizontal = draft.layout_style === "row" || draft.layout_style === "beside"
  const stageDims = React.useMemo(() => {
    const ratio = targetW / targetH
    if (ratio >= 1.2) {
      const w = 380
      const h = Math.round(w / ratio)
      return { w, h, scale: w / targetW }
    }
    const h = 420
    const w = Math.round(h * ratio)
    return { w, h, scale: w / targetW }
  }, [targetW, targetH])
  const stageSize = { width: `${stageDims.w}px`, height: `${stageDims.h}px` }
  const trueIconSize = Math.max(24, Math.round(draft.font_size * 1.18))
  const bgRgba = hexOpacityToRgba(draft.bg_hex, draft.bg_opacity)

  const handleApply = () => {
    const finalCfg = {
      ...draft,
      bg_color: hexOpacityToRgba(draft.bg_hex, draft.bg_opacity)
    }
    if (onApplyPromoConfig) onApplyPromoConfig(finalCfg)
    onClose()
  }

  return (
    <Dialog open={open} onOpenChange={onClose}>
      <DialogContent className="max-w-5xl max-h-[92vh] overflow-y-auto">
        <DialogHeader>
          <div className="flex items-center justify-between w-full">
            <DialogTitle className="flex items-center gap-2">
              <Sparkles className="w-5 h-5 text-[var(--color-accent)]" />
              <span>Social Promos Studio &amp; Playground</span>
              <Badge variant="outline" className="text-[10px] text-[var(--color-accent)] border-[var(--color-accent)]/30">
                {aspectRatio} Interactive Stage
              </Badge>
            </DialogTitle>
            <Button variant="ghost" size="icon" onClick={onClose} className="h-7 w-7 rounded-lg">
              <X className="w-4 h-4" />
            </Button>
          </div>
        </DialogHeader>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 py-2">
          {/* Left Column: Handles, Styling, Border, Animation */}
          <div className="lg:col-span-7 space-y-3">
            {/* Master Enable / None */}
            <div className="flex items-center justify-between p-2.5 rounded-xl bg-[var(--color-surface)] border border-[var(--color-line)]">
              <div className="flex items-center gap-2">
                {draft.enabled ? (
                  <Sparkles className="w-4 h-4 text-[var(--color-accent)]" />
                ) : (
                  <EyeOff className="w-4 h-4 text-[var(--color-muted)]" />
                )}
                <div>
                  <span className="text-xs font-bold block">Show Promos Layer on Reel</span>
                  <span className="text-[10px] text-[var(--color-muted)]">
                    Toggle off to set promo to None (hidden in render)
                  </span>
                </div>
              </div>
              <Switch checked={draft.enabled} onCheckedChange={(v) => updateDraft({ enabled: v })} />
            </div>

            {/* Social Handles & Custom Promos */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <label className="text-[10px] font-bold text-[var(--color-muted)] uppercase tracking-wider">
                  Social Handles &amp; Custom Promos
                </label>
                <Button type="button" size="sm" variant="outline" onClick={addCustomItem} className="h-6 text-[10px] px-2">
                  <Plus className="w-3 h-3 mr-1" /> Add Custom Promo
                </Button>
              </div>
              <div className="space-y-1.5 max-h-44 overflow-y-auto pr-1">
                {(draft.items || []).map((it) => (
                  <div
                    key={it.id}
                    className="flex items-center gap-2 p-1.5 rounded-xl bg-[var(--color-surface)] border border-[var(--color-line)]"
                  >
                    <input
                      type="checkbox"
                      checked={it.enabled}
                      onChange={(e) => updateItem(it.id, { enabled: e.target.checked })}
                      className="accent-[var(--color-accent)] cursor-pointer shrink-0"
                    />
                    <SocialPlatformIcon platform={it.platform} customIconUrl={it.custom_icon_url} size={22} />
                    <span className="text-[10px] font-semibold w-16 truncate text-[var(--color-muted)]">{it.label}</span>
                    <Input
                      value={it.username}
                      onChange={(e) => updateItem(it.id, { username: e.target.value })}
                      placeholder="username or link..."
                      className="h-7 text-xs flex-1"
                    />
                    <label
                      title="Upload custom icon image"
                      className="h-7 px-2 rounded-lg border border-[var(--color-line)] bg-[var(--color-card)] hover:border-[var(--color-accent)] cursor-pointer inline-flex items-center gap-1 text-[10px] shrink-0"
                    >
                      <Upload className="w-3 h-3" />
                      <span>{uploadingId === it.id ? "..." : "Img"}</span>
                      <input
                        type="file"
                        accept="image/png,image/jpeg,image/webp,image/gif"
                        className="hidden"
                        onChange={(e) => handleUploadIcon(it.id, e.target.files?.[0])}
                      />
                    </label>
                    {it.id.startsWith("custom_") && (
                      <button
                        type="button"
                        onClick={() => removeItem(it.id)}
                        className="text-red-400 hover:text-red-300 p-1"
                        title="Remove promo"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                ))}
              </div>
            </div>

            {/* Layout, Gap, Separator, Font, Size */}
            <div className="grid grid-cols-3 gap-2">
              <div>
                <label className="text-[10px] text-[var(--color-muted)] block mb-1">Layout Mode</label>
                <Select
                  value={draft.layout_style}
                  onChange={(e) => updateDraft({ layout_style: e.target.value })}
                  className="h-8 text-xs"
                >
                  <option value="row">Beside (Horizontal)</option>
                  <option value="stack">Below (Vertical Stack)</option>
                  <option value="cycle">Cycle One-by-One</option>
                </Select>
              </div>
              <div>
                <label className="text-[10px] text-[var(--color-muted)] block mb-1">Separator</label>
                <Select
                  value={draft.separator ?? "|"}
                  onChange={(e) => updateDraft({ separator: e.target.value })}
                  className="h-8 text-xs"
                >
                  <option value="|">Pipe ( | )</option>
                  <option value="•">Dot ( • )</option>
                  <option value="/">Slash ( / )</option>
                  <option value="-">Dash ( - )</option>
                  <option value="">None (Space only)</option>
                </Select>
              </div>
              <div>
                <label className="text-[10px] text-[var(--color-muted)] block mb-1">
                  Item Gap: {draft.item_gap ?? 16}px
                </label>
                <Slider
                  min={4}
                  max={36}
                  step={2}
                  value={draft.item_gap ?? 16}
                  onValueChange={(v) => updateDraft({ item_gap: v })}
                  className="py-2"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="text-[10px] text-[var(--color-muted)] block mb-1">Font Family</label>
                <Select
                  value={draft.font_file}
                  onChange={(e) => updateDraft({ font_file: e.target.value })}
                  className="h-8 text-xs"
                >
                  {availableFonts.length > 0 ? (
                    availableFonts.map((f) => (
                      <option key={f} value={f}>
                        {fontFileToCssFamily(f)}
                      </option>
                    ))
                  ) : (
                    <option value="Montserrat-ExtraBold.ttf">Montserrat ExtraBold</option>
                  )}
                </Select>
              </div>
              <div>
                <label className="text-[10px] text-[var(--color-muted)] block mb-1">
                  Font Size: {draft.font_size}px
                </label>
                <Slider
                  min={14}
                  max={72}
                  step={1}
                  value={draft.font_size}
                  onValueChange={(v) => updateDraft({ font_size: v })}
                  className="py-2"
                />
              </div>
            </div>

            {/* Border & Background Controls */}
            <div className="p-2.5 rounded-xl bg-[var(--color-surface)] border border-[var(--color-line)] space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-[10px] font-bold uppercase tracking-wider text-[var(--color-muted)]">
                  Border &amp; Pill Background
                </span>
                <div className="flex items-center gap-3 text-[10px]">
                  <label className="flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={draft.border_enabled}
                      onChange={(e) => updateDraft({ border_enabled: e.target.checked })}
                      className="accent-[var(--color-accent)]"
                    />
                    <span>Border</span>
                  </label>
                  <label className="flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={draft.bg_enabled}
                      onChange={(e) => updateDraft({ bg_enabled: e.target.checked })}
                      className="accent-[var(--color-accent)]"
                    />
                    <span>Background</span>
                  </label>
                </div>
              </div>
              <div className="grid grid-cols-4 gap-2">
                <div>
                  <label className="text-[9px] text-[var(--color-muted)] block mb-1">Text Color</label>
                  <div className="flex items-center gap-1 p-1 bg-[var(--color-card)] rounded-lg border border-[var(--color-line)]">
                    <input
                      type="color"
                      value={draft.text_color}
                      onChange={(e) => updateDraft({ text_color: e.target.value })}
                      className="w-4 h-4 rounded cursor-pointer bg-transparent border-0"
                    />
                    <span className="text-[9px] font-mono uppercase">{draft.text_color}</span>
                  </div>
                </div>
                <div>
                  <label className="text-[9px] text-[var(--color-muted)] block mb-1">Border Color</label>
                  <div className="flex items-center gap-1 p-1 bg-[var(--color-card)] rounded-lg border border-[var(--color-line)]">
                    <input
                      type="color"
                      value={draft.border_color}
                      onChange={(e) => updateDraft({ border_color: e.target.value })}
                      className="w-4 h-4 rounded cursor-pointer bg-transparent border-0"
                    />
                    <span className="text-[9px] font-mono uppercase">{draft.border_color}</span>
                  </div>
                </div>
                <div>
                  <label className="text-[9px] text-[var(--color-muted)] block mb-1">
                    Border Width: {draft.border_width}px
                  </label>
                  <Slider
                    min={1}
                    max={6}
                    step={1}
                    value={draft.border_width}
                    onValueChange={(v) => updateDraft({ border_width: v })}
                    className="py-2"
                  />
                </div>
                <div>
                  <label className="text-[9px] text-[var(--color-muted)] block mb-1">
                    Radius: {draft.border_radius}px
                  </label>
                  <Slider
                    min={0}
                    max={32}
                    step={2}
                    value={draft.border_radius}
                    onValueChange={(v) => updateDraft({ border_radius: v })}
                    className="py-2"
                  />
                </div>
              </div>
            </div>

            {/* 3-Phase Animation Combo + Position Preset */}
            <div className="grid grid-cols-4 gap-2">
              <div>
                <label className="text-[10px] text-[var(--color-muted)] block mb-1">Fade In (Start)</label>
                <Select
                  value={draft.fade_in}
                  onChange={(e) => updateDraft({ fade_in: e.target.value })}
                  className="h-8 text-xs"
                >
                  <option value="fade">Fade In (0→1)</option>
                  <option value="slide_up">Slide Up + Fade</option>
                  <option value="slide_down">Slide Down + Fade</option>
                  <option value="none">None (Instant)</option>
                </Select>
              </div>
              <div>
                <label className="text-[10px] text-[var(--color-muted)] block mb-1">Middle Anim</label>
                <Select
                  value={draft.middle_anim}
                  onChange={(e) => updateDraft({ middle_anim: e.target.value })}
                  className="h-8 text-xs"
                >
                  <option value="float">Gentle Float</option>
                  <option value="pulse">Soft Pulse</option>
                  <option value="none">None (Static)</option>
                </Select>
              </div>
              <div>
                <label className="text-[10px] text-[var(--color-muted)] block mb-1">Fade Out (End)</label>
                <Select
                  value={draft.fade_out}
                  onChange={(e) => updateDraft({ fade_out: e.target.value })}
                  className="h-8 text-xs"
                >
                  <option value="fade">Fade Out (1→0)</option>
                  <option value="slide_up">Slide Up + Fade</option>
                  <option value="slide_down">Slide Down + Fade</option>
                  <option value="none">None (Stay)</option>
                </Select>
              </div>
              <div>
                <label className="text-[10px] text-[var(--color-muted)] block mb-1">Position Preset</label>
                <Select
                  value={draft.position_preset}
                  onChange={(e) => {
                    const p = PROMO_POSITION_PRESETS.find((pr) => pr.id === e.target.value)
                    if (p && p.x !== null) {
                      updateDraft({ position_preset: p.id, x_pct: p.x, y_pct: p.y })
                    } else {
                      updateDraft({ position_preset: e.target.value })
                    }
                  }}
                  className="h-8 text-xs"
                >
                  {PROMO_POSITION_PRESETS.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.label}
                    </option>
                  ))}
                </Select>
              </div>
            </div>
          </div>

          {/* Right Column: Interactive Aspect-Ratio Drag & Drop Stage + Animation Playback */}
          <div className="lg:col-span-5 flex flex-col items-center justify-between bg-black/50 rounded-2xl border border-[var(--color-line)] p-3">
            <div className="w-full flex items-center justify-between mb-2">
              <span className="text-[10px] font-bold text-[var(--color-muted)] flex items-center gap-1">
                <Move className="w-3.5 h-3.5 text-[var(--color-accent)]" />
                Drag promo anywhere ({Math.round(draft.x_pct * 100)}%, {Math.round(draft.y_pct * 100)}%)
              </span>
              <div className="flex items-center gap-1">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => setIsPlaying((p) => !p)}
                  className="h-6 px-2 text-[10px]"
                >
                  {isPlaying ? <Pause className="w-3 h-3 mr-1" /> : <Play className="w-3 h-3 mr-1" />}
                  {isPlaying ? "Pause" : "Play"}
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  onClick={() => { setSimTime(0); setIsPlaying(true) }}
                  className="h-6 px-2 text-[10px]"
                  title="Replay Animation"
                >
                  <RotateCcw className="w-3 h-3" />
                </Button>
              </div>
            </div>

            {/* Aspect Ratio Stage */}
            <div className="w-full flex-1 flex items-center justify-center py-1">
              <div
                ref={stageRef}
                onPointerDown={handlePointerDown}
                onPointerMove={handlePointerMove}
                onPointerUp={handlePointerUp}
                style={stageSize}
                className="relative shrink-0 rounded-xl overflow-hidden border-2 border-[var(--color-accent)]/40 bg-gradient-to-b from-slate-900 via-slate-950 to-black shadow-2xl cursor-crosshair select-none"
              >
                {/* Exact 1:1 target-resolution canvas scaled down to fit the stage */}
                <div
                  style={{
                    width: `${targetW}px`,
                    height: `${targetH}px`,
                    transform: `scale(${stageDims.scale})`,
                    transformOrigin: "top left"
                  }}
                  className="relative pointer-events-none"
                >
                  {/* Mockup guide grid & Safe Zones based on aspectRatio */}
                  <div className="absolute inset-0 opacity-20 bg-[radial-gradient(circle_at_center,_#a855f7_0%,_transparent_65%)]" />

                  {targetW / targetH >= 1.2 ? (
                    <>
                      {/* Landscape (16:9) Safe Zones */}
                      <div className="absolute inset-[6%] rounded-2xl border-4 border-dashed border-sky-400/25 flex items-start justify-end p-6">
                        <span className="px-4 py-2 rounded-lg bg-black/55 text-[28px] font-bold text-sky-300/70 uppercase tracking-wider">
                          Video Safe Zone
                        </span>
                      </div>
                      <div className="absolute top-[8%] left-[5%] w-[26%] h-[32%] rounded-2xl border-4 border-dashed border-emerald-400/35 bg-emerald-500/5 flex items-center justify-center">
                        <span className="text-[28px] font-bold text-emerald-300/70 uppercase tracking-wider text-center px-2">
                          Facecam
                        </span>
                      </div>
                    </>
                  ) : (
                    <>
                      {/* Vertical / Square Safe Zones (9:16, 4:5, 2:3, 1:1) */}
                      <div className="absolute top-[5%] left-[8%] right-[8%] h-[31%] rounded-2xl border-4 border-dashed border-emerald-400/30 bg-emerald-500/5 flex items-center justify-center">
                        <span className="px-5 py-2 rounded-lg bg-black/50 text-[28px] font-bold text-emerald-300/70 uppercase tracking-widest">
                          Facecam Safe Zone
                        </span>
                      </div>
                      <div className="absolute top-[41%] left-[8%] right-[8%] bottom-[16%] rounded-2xl border-4 border-dashed border-sky-400/25 bg-sky-500/5 flex items-center justify-center">
                        <span className="px-5 py-2 rounded-lg bg-black/50 text-[28px] font-bold text-sky-300/70 uppercase tracking-widest">
                          Video Safe Zone
                        </span>
                      </div>
                    </>
                  )}

                  <div className="absolute left-0 right-0 top-[70%] -translate-y-1/2 flex justify-center">
                    <span className="px-5 py-2 rounded-lg bg-black/55 text-[26px] font-bold text-amber-300/65 border-2 border-amber-400/25 uppercase tracking-widest">
                      Captions Safe Zone
                    </span>
                  </div>

                  {/* Live Draggable & Animated Promo Overlay at 1:1 Native Resolution */}
                  {draft.enabled && visibleItems.length > 0 && (
                    <div
                      style={{
                        left: `${draft.x_pct * 100}%`,
                        top: `${draft.y_pct * 100}%`,
                        transform: `translate(-50%, -50%) translateY(${(dyIn + dyMid + dyOut) * 3}px) scale(${scaleMid})`,
                        opacity: animOpacity,
                        fontFamily: fontFileToCssFamily(draft.font_file),
                        fontSize: `${draft.font_size}px`,
                        color: draft.text_color,
                        backgroundColor: draft.bg_enabled ? bgRgba : "transparent",
                        border: draft.border_enabled ? `${draft.border_width}px solid ${draft.border_color}` : "none",
                        borderRadius: `${draft.border_radius}px`,
                        padding: "10px 16px",
                        gap: `${draft.item_gap ?? 16}px`,
                        maxWidth: `${Math.round(targetW * 0.96)}px`
                      }}
                      className={`absolute w-max shadow-2xl ${
                        draft.layout_style === "stack" || draft.layout_style === "below"
                          ? "flex flex-col items-start"
                          : "flex flex-nowrap items-center justify-center whitespace-nowrap overflow-hidden"
                      }`}
                    >
                      {visibleItems.map((it, idx) => (
                        <React.Fragment key={it.id}>
                          {idx > 0 && isHorizontal && draft.separator && (
                            <span className="opacity-55 font-bold select-none shrink-0">{draft.separator}</span>
                          )}
                          <div className="inline-flex items-center gap-[8px] whitespace-nowrap font-extrabold leading-none shrink-0">
                            <SocialPlatformIcon
                              platform={it.platform}
                              customIconUrl={it.custom_icon_url}
                              size={trueIconSize}
                            />
                            <span className="drop-shadow-[0_2px_4px_rgba(0,0,0,0.9)]">{it.username}</span>
                          </div>
                        </React.Fragment>
                      ))}
                    </div>
                  )}
                </div>

                {!draft.enabled && (
                  <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
                    <span className="px-3 py-1 rounded-full bg-black/70 text-white/60 text-xs font-semibold">
                      Promo Hidden (None)
                    </span>
                  </div>
                )}
              </div>
            </div>

            {/* Simulated Timeline Scrubber */}
            <div className="w-full mt-2 space-y-1">
              <div className="flex items-center justify-between text-[10px] font-mono text-[var(--color-muted)]">
                <span>{simTime.toFixed(1)}s / {DEMO_DURATION.toFixed(1)}s</span>
                <span>
                  {simTime < fadeInSec && draft.fade_in !== "none"
                    ? "Phase: Fade In"
                    : DEMO_DURATION - simTime < fadeOutSec && draft.fade_out !== "none"
                    ? "Phase: Fade Out"
                    : `Phase: Middle (${draft.middle_anim})`}
                </span>
              </div>
              <input
                type="range"
                min={0}
                max={DEMO_DURATION}
                step={0.05}
                value={simTime}
                onChange={(e) => {
                  setIsPlaying(false)
                  setSimTime(parseFloat(e.target.value))
                }}
                className="w-full accent-[var(--color-accent)] h-1.5 cursor-pointer"
              />
            </div>
          </div>
        </div>

        <DialogFooter>
          <Button variant="outline" size="sm" onClick={onClose} className="h-8">Cancel</Button>
          <Button
            size="sm"
            onClick={handleApply}
            className="h-8 bg-gradient-to-r from-purple-600 to-indigo-600 text-white font-bold"
          >
            <Check className="w-3.5 h-3.5 mr-1" /> Apply Promo Settings
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
