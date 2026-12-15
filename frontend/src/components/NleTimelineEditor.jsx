import * as React from "react"
import {
  Sparkles,
  Film,
  Type,
  Wand2,
  Volume2,
  Plus,
  Trash2,
  ZoomIn,
  ZoomOut,
  Loader2,
  Sliders,
} from "lucide-react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Badge } from "@/components/ui/badge"

const VFX_OPTIONS = [
  { id: "zoom_in", label: "Dynamic Zoom-In" },
  { id: "crash_zoom", label: "Crash Snap Zoom" },
  { id: "magnifying", label: "Magnifying Lens" },
  { id: "big_face_pop", label: "Big Face Pop" },
  { id: "face_spotlight", label: "Face Spotlight" },
  { id: "hype_glow", label: "Hype Aura Glow" },
  { id: "speedlines", label: "Anime Speedlines" },
  { id: "radial_blur", label: "Radial Zoom Blur" },
  { id: "shockwave_ripple", label: "Shockwave Impact" },
  { id: "camera_shake", label: "Impact Shake" },
  { id: "dutch_tilt", label: "Dutch Angle Tilt" },
  { id: "vignette", label: "Horror Vignette" },
  { id: "red_horror_vignette", label: "Crimson Scare Pulse" },
  { id: "horror_grade", label: "Cold Horror Grade" },
  { id: "night_vision", label: "Night Vision Cam" },
  { id: "vhs_retro", label: "VHS Retro Tape" },
  { id: "rgb_glitch", label: "RGB Glitch Split" },
  { id: "invert_flash", label: "Negative Flash" },
  { id: "white_flash", label: "White Flash" },
]

const SFX_OPTIONS = [
  { id: "whoosh_fast", label: "Fast Whoosh" },
  { id: "impact_boom", label: "Hype Bass Drop" },
  { id: "riser_tension", label: "Suspense Riser" },
  { id: "horror_sting", label: "Horror Sting" },
  { id: "glitch_zap", label: "Digital Glitch Zap" },
  { id: "pop_reveal", label: "Magnify Pop" },
  { id: "heartbeat_pulse", label: "Heartbeat Pulse" },
]

export function NleTimelineEditor({
  videoPath,
  selStart,
  selEnd,
  currentTime,
  onSeekClipRel,
  aspectRatio,
  webcamSplit,
  camPlacement,
  ostSelect,
  includeCaptions,
  effectsConfig,
  setEffectsConfig,
  nleCaptions = [],
  setNleCaptions,
  nleSfx = [],
  setNleSfx,
}) {
  const clipDur = Math.max(1, selEnd - selStart)
  const relPlayhead = Math.max(0, Math.min(clipDur, currentTime - selStart))

  const [zoom, setZoom] = React.useState(1)
  const [analyzing, setAnalyzing] = React.useState(false)
  const [selected, setSelected] = React.useState(null) // { track: "vfx" | "sfx" | "caption", id: string }
  const [dragState, setDragState] = React.useState(null)

  const tracksAreaRef = React.useRef(null)
  const vfxList = effectsConfig?.manual_effects || []

  const updateVfxList = (updater) => {
    if (!setEffectsConfig) return
    setEffectsConfig((prev) => ({
      ...(prev || {}),
      manual_effects: updater(prev?.manual_effects || []),
    }))
  }

  const handleAutoPopulate = async () => {
    if (!videoPath) {
      alert("Select a video first to auto-populate NLE layers.")
      return
    }
    setAnalyzing(true)
    try {
      const res = await fetch("/api/custom-clips/analyze-timeline", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          video_path: videoPath,
          start: selStart,
          end: selEnd,
          include_captions: includeCaptions,
          effects_config: effectsConfig,
        }),
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.detail || "Timeline analysis failed")
      if (Array.isArray(data.captions)) setNleCaptions?.(data.captions)
      if (Array.isArray(data.sfx)) setNleSfx?.(data.sfx)
      if (Array.isArray(data.vfx)) {
        updateVfxList(() =>
          data.vfx.map((v) => ({
            id: v.id,
            start_sec: v.start_sec,
            end_sec: v.end_sec,
            event_type: "custom",
            target: v.target || "both",
            intensity: v.intensity ?? 0.85,
            effect_id: v.effect_id || "zoom_in",
          }))
        )
      }
    } catch (err) {
      alert(err.message || String(err))
    } finally {
      setAnalyzing(false)
    }
  }

  const addBlockAtPlayhead = (track) => {
    const s = Number(Math.max(0, Math.min(clipDur - 0.5, relPlayhead)).toFixed(2))
    const e = Number(Math.min(clipDur, s + 1.6).toFixed(2))
    const id = `${track}_${Date.now()}`
    if (track === "vfx") {
      updateVfxList((prev) => [
        ...prev,
        { id, start_sec: s, end_sec: e, event_type: "custom", target: "facecam", intensity: 0.85, effect_id: "zoom_in" },
      ])
    } else if (track === "sfx") {
      setNleSfx?.((prev) => [...prev, { id, start_sec: s, end_sec: Number(Math.min(clipDur, s + 0.9).toFixed(2)), sfx_id: "whoosh_fast", gain_db: -5.0 }])
    } else if (track === "caption") {
      setNleCaptions?.((prev) => [...prev, { id, start_sec: s, end_sec: e, text: "New Caption" }])
    }
    setSelected({ track, id })
  }

  const deleteSelected = () => {
    if (!selected) return
    if (selected.track === "vfx") updateVfxList((prev) => prev.filter((x) => x.id !== selected.id))
    if (selected.track === "sfx") setNleSfx?.((prev) => prev.filter((x) => x.id !== selected.id))
    if (selected.track === "caption") setNleCaptions?.((prev) => prev.filter((x) => x.id !== selected.id))
    setSelected(null)
  }

  // Pointer drag/resize across all tracks
  React.useEffect(() => {
    if (!dragState) return
    const onMove = (e) => {
      const el = tracksAreaRef.current
      if (!el) return
      const rect = el.getBoundingClientRect()
      const dxPct = (e.clientX - dragState.startX) / Math.max(1, rect.width)
      const dxSec = dxPct * clipDur

      const applyDelta = (item) => {
        if (item.id !== dragState.id) return item
        const origS = dragState.origStart
        const origE = dragState.origEnd
        const dur = Math.max(0.3, origE - origS)
        if (dragState.mode === "move") {
          const ns = Math.max(0, Math.min(clipDur - dur, origS + dxSec))
          return { ...item, start_sec: Number(ns.toFixed(2)), end_sec: Number((ns + dur).toFixed(2)) }
        }
        if (dragState.mode === "left") {
          const ns = Math.max(0, Math.min(origE - 0.3, origS + dxSec))
          return { ...item, start_sec: Number(ns.toFixed(2)) }
        }
        if (dragState.mode === "right") {
          const ne = Math.min(clipDur, Math.max(origS + 0.3, origE + dxSec))
          return { ...item, end_sec: Number(ne.toFixed(2)) }
        }
        return item
      }

      if (dragState.track === "vfx") updateVfxList((prev) => prev.map(applyDelta))
      if (dragState.track === "sfx") setNleSfx?.((prev) => prev.map(applyDelta))
      if (dragState.track === "caption") setNleCaptions?.((prev) => prev.map(applyDelta))
    }
    const onUp = () => setDragState(null)
    window.addEventListener("pointermove", onMove)
    window.addEventListener("pointerup", onUp)
    return () => {
      window.removeEventListener("pointermove", onMove)
      window.removeEventListener("pointerup", onUp)
    }
  }, [dragState, clipDur])

  const startDrag = (e, track, item, mode) => {
    e.stopPropagation()
    setSelected({ track, id: item.id })
    setDragState({
      track,
      id: item.id,
      mode,
      startX: e.clientX,
      origStart: Number(item.start_sec),
      origEnd: Number(item.end_sec),
    })
  }

  const handleRulerSeek = (e) => {
    const el = tracksAreaRef.current
    if (!el || !onSeekClipRel) return
    const rect = el.getBoundingClientRect()
    const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / Math.max(1, rect.width)))
    onSeekClipRel(ratio * clipDur)
  }

  const selectedItem = React.useMemo(() => {
    if (!selected) return null
    if (selected.track === "vfx") return vfxList.find((x) => x.id === selected.id) || null
    if (selected.track === "sfx") return nleSfx.find((x) => x.id === selected.id) || null
    if (selected.track === "caption") return nleCaptions.find((x) => x.id === selected.id) || null
    return null
  }, [selected, vfxList, nleSfx, nleCaptions])

  const updateSelectedItem = (patch) => {
    if (!selected) return
    if (selected.track === "vfx") updateVfxList((prev) => prev.map((x) => (x.id === selected.id ? { ...x, ...patch } : x)))
    if (selected.track === "sfx") setNleSfx?.((prev) => prev.map((x) => (x.id === selected.id ? { ...x, ...patch } : x)))
    if (selected.track === "caption") setNleCaptions?.((prev) => prev.map((x) => (x.id === selected.id ? { ...x, ...patch } : x)))
  }

  const renderTrackBlocks = (track, items, colorClass, labelFn) =>
    items.map((item) => {
      const leftPct = Math.max(0, Math.min(98, (Number(item.start_sec) / clipDur) * 100))
      const widthPct = Math.max(3, Math.min(100 - leftPct, ((Number(item.end_sec) - Number(item.start_sec)) / clipDur) * 100))
      const isSel = selected?.track === track && selected?.id === item.id
      return (
        <div
          key={item.id}
          onPointerDown={(e) => startDrag(e, track, item, "move")}
          className={`absolute top-1 bottom-1 rounded flex items-center justify-between px-1.5 text-[9px] font-bold cursor-grab active:cursor-grabbing select-none group ${colorClass} ${
            isSel ? "ring-2 ring-white z-20" : "z-10"
          }`}
          style={{ left: `${leftPct}%`, width: `${widthPct}%` }}
          title={`${labelFn(item)} (${item.start_sec}s - ${item.end_sec}s)`}
        >
          <div
            onPointerDown={(e) => startDrag(e, track, item, "left")}
            className="w-1.5 h-full cursor-ew-resize shrink-0 -ml-1 hover:bg-white/50 rounded-l"
          />
          <span className="truncate flex-1 text-center px-0.5">{labelFn(item)}</span>
          <div
            onPointerDown={(e) => startDrag(e, track, item, "right")}
            className="w-1.5 h-full cursor-ew-resize shrink-0 -mr-1 hover:bg-white/50 rounded-r"
          />
        </div>
      )
    })

  return (
    <div className="p-3 rounded-xl bg-[var(--color-surface)] border border-[var(--color-line)] space-y-2.5">
      {/* Top NLE Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          <Film className="w-3.5 h-3.5 text-[var(--color-accent)]" />
          <span className="text-[11px] font-bold uppercase tracking-wider text-[var(--color-text)]">
            Multi-Track NLE Timeline
          </span>
          <Badge variant="secondary" className="text-[9px] font-mono">
            {relPlayhead.toFixed(1)}s / {clipDur.toFixed(1)}s
          </Badge>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={handleAutoPopulate}
            disabled={analyzing}
            className="h-6 px-2 text-[10px] border-[var(--color-accent)]/50 text-[var(--color-accent)]"
          >
            {analyzing ? <Loader2 className="w-3 h-3 mr-1 animate-spin" /> : <Sparkles className="w-3 h-3 mr-1" />}
            Auto-Populate AI Layers
          </Button>
          <Button type="button" size="sm" variant="secondary" onClick={() => addBlockAtPlayhead("vfx")} className="h-6 px-2 text-[10px]">
            <Plus className="w-2.5 h-2.5 mr-0.5" /> VFX
          </Button>
          <Button type="button" size="sm" variant="secondary" onClick={() => addBlockAtPlayhead("sfx")} className="h-6 px-2 text-[10px]">
            <Plus className="w-2.5 h-2.5 mr-0.5" /> SFX
          </Button>
          <Button type="button" size="sm" variant="secondary" onClick={() => addBlockAtPlayhead("caption")} className="h-6 px-2 text-[10px]">
            <Plus className="w-2.5 h-2.5 mr-0.5" /> Caption
          </Button>
          <div className="flex items-center gap-0.5 border border-[var(--color-line)] rounded-md px-1 bg-[var(--color-card)]">
            <button type="button" onClick={() => setZoom((z) => Math.max(1, z - 0.5))} className="p-0.5 text-[var(--color-muted)] hover:text-white">
              <ZoomOut className="w-3 h-3" />
            </button>
            <span className="text-[9px] font-mono px-1">{zoom}x</span>
            <button type="button" onClick={() => setZoom((z) => Math.min(3, z + 0.5))} className="p-0.5 text-[var(--color-muted)] hover:text-white">
              <ZoomIn className="w-3 h-3" />
            </button>
          </div>
        </div>
      </div>

      {/* Multi-Track Scrollable Container */}
      <div className="flex rounded-lg border border-[var(--color-line)] bg-black/40 overflow-hidden">
        {/* Track Labels */}
        <div className="w-24 shrink-0 border-r border-[var(--color-line)] bg-[var(--color-card)] text-[9px] font-bold uppercase text-[var(--color-muted)] divide-y divide-[var(--color-line)]">
          <div className="h-5 px-2 flex items-center">Ruler</div>
          <div className="h-7 px-2 flex items-center gap-1 text-sky-400"><Film className="w-2.5 h-2.5" /> Video</div>
          <div className="h-8 px-2 flex items-center gap-1 text-amber-400"><Type className="w-2.5 h-2.5" /> Captions</div>
          <div className="h-8 px-2 flex items-center gap-1 text-emerald-400"><Wand2 className="w-2.5 h-2.5" /> VFX</div>
          <div className="h-8 px-2 flex items-center gap-1 text-purple-400"><Volume2 className="w-2.5 h-2.5" /> Audio/SFX</div>
        </div>

        {/* Tracks Canvas */}
        <div className="flex-1 overflow-x-auto">
          <div ref={tracksAreaRef} className="relative divide-y divide-[var(--color-line)]" style={{ width: `${zoom * 100}%`, minWidth: "100%" }}>
            {/* Playhead Line */}
            <div
              className="absolute top-0 bottom-0 w-0.5 bg-white z-30 pointer-events-none"
              style={{ left: `${(relPlayhead / clipDur) * 100}%` }}
            />

            {/* Ruler */}
            <div
              onPointerDown={handleRulerSeek}
              className="h-5 bg-black/50 relative cursor-pointer flex items-center justify-between px-1 text-[8px] font-mono text-[var(--color-muted)]"
            >
              <span>0.0s</span>
              <span>{(clipDur * 0.25).toFixed(1)}s</span>
              <span>{(clipDur * 0.5).toFixed(1)}s</span>
              <span>{(clipDur * 0.75).toFixed(1)}s</span>
              <span>{clipDur.toFixed(1)}s</span>
            </div>

            {/* Track 1: Video / Crop */}
            <div className="h-7 relative bg-black/25">
              <div className="absolute inset-1 rounded bg-sky-500/25 border border-sky-400/40 px-2 flex items-center justify-between text-[9px] text-sky-200 font-semibold">
                <span className="truncate">
                  {aspectRatio} {webcamSplit ? `· Split (${camPlacement} cam)` : "· Vertical Crop"}
                </span>
                <span className="font-mono text-[8px] opacity-80">{clipDur.toFixed(1)}s</span>
              </div>
            </div>

            {/* Track 2: Captions */}
            <div className="h-8 relative bg-black/25">
              {renderTrackBlocks("caption", nleCaptions, "bg-amber-400/90 text-black", (c) => c.text)}
            </div>

            {/* Track 3: VFX */}
            <div className="h-8 relative bg-black/25">
              {renderTrackBlocks("vfx", vfxList, "bg-emerald-400/90 text-black", (v) => v.effect_id)}
            </div>

            {/* Track 4: Audio / SFX */}
            <div className="h-8 relative bg-black/25">
              {ostSelect && ostSelect !== "none" && (
                <div className="absolute inset-x-1 bottom-0.5 h-2 rounded bg-purple-500/30 border border-purple-400/30 text-[7px] text-purple-200 px-1 truncate">
                  OST: {ostSelect}
                </div>
              )}
              {renderTrackBlocks("sfx", nleSfx, "bg-purple-400/90 text-black", (s) => s.sfx_id)}
            </div>
          </div>
        </div>
      </div>

      {/* Selected Layer Inspector */}
      {selectedItem && (
        <div className="p-2.5 rounded-lg bg-[var(--color-card)] border border-[var(--color-line)] space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-bold uppercase tracking-wider text-[var(--color-accent)] flex items-center gap-1">
              <Sliders className="w-3 h-3" /> Inspector · {selected.track.toUpperCase()}
            </span>
            <Button type="button" size="sm" variant="ghost" onClick={deleteSelected} className="h-6 px-2 text-[10px] text-rose-400 hover:text-rose-300">
              <Trash2 className="w-3 h-3 mr-1" /> Delete
            </Button>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[10px]">
            <div>
              <label className="text-[9px] text-[var(--color-muted)] block mb-0.5">Start (s)</label>
              <Input
                type="number"
                step="0.1"
                min="0"
                max={clipDur}
                value={selectedItem.start_sec}
                onChange={(e) => updateSelectedItem({ start_sec: Math.max(0, Number(e.target.value) || 0) })}
                className="h-7 text-[10px]"
              />
            </div>
            <div>
              <label className="text-[9px] text-[var(--color-muted)] block mb-0.5">End (s)</label>
              <Input
                type="number"
                step="0.1"
                min="0.2"
                max={clipDur}
                value={selectedItem.end_sec}
                onChange={(e) => updateSelectedItem({ end_sec: Math.min(clipDur, Math.max(0.2, Number(e.target.value) || 0.5)) })}
                className="h-7 text-[10px]"
              />
            </div>

            {selected.track === "caption" && (
              <div className="col-span-2">
                <label className="text-[9px] text-[var(--color-muted)] block mb-0.5">Caption Text</label>
                <Input
                  value={selectedItem.text}
                  onChange={(e) => updateSelectedItem({ text: e.target.value })}
                  className="h-7 text-[10px]"
                />
              </div>
            )}

            {selected.track === "vfx" && (
              <>
                <div>
                  <label className="text-[9px] text-[var(--color-muted)] block mb-0.5">Visual Effect</label>
                  <select
                    value={selectedItem.effect_id}
                    onChange={(e) => updateSelectedItem({ effect_id: e.target.value })}
                    className="w-full h-7 rounded-md border border-[var(--color-line)] bg-[var(--color-surface)] px-1.5 text-[10px]"
                  >
                    {VFX_OPTIONS.map((o) => (
                      <option key={o.id} value={o.id}>{o.label}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="text-[9px] text-[var(--color-muted)] block mb-0.5">Target Layer</label>
                  <select
                    value={selectedItem.target || "facecam"}
                    onChange={(e) => updateSelectedItem({ target: e.target.value })}
                    className="w-full h-7 rounded-md border border-[var(--color-line)] bg-[var(--color-surface)] px-1.5 text-[10px]"
                  >
                    <option value="facecam">Facecam Only</option>
                    <option value="full_video">Full Video</option>
                    <option value="both">Both</option>
                  </select>
                </div>
              </>
            )}

            {selected.track === "sfx" && (
              <>
                <div>
                  <label className="text-[9px] text-[var(--color-muted)] block mb-0.5">Sound Effect</label>
                  <select
                    value={selectedItem.sfx_id}
                    onChange={(e) => updateSelectedItem({ sfx_id: e.target.value })}
                    className="w-full h-7 rounded-md border border-[var(--color-line)] bg-[var(--color-surface)] px-1.5 text-[10px]"
                  >
                    {SFX_OPTIONS.map((o) => (
                      <option key={o.id} value={o.id}>{o.label}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="text-[9px] text-[var(--color-muted)] block mb-0.5">Gain (dB)</label>
                  <Input
                    type="number"
                    step="1"
                    min="-24"
                    max="6"
                    value={selectedItem.gain_db ?? -5}
                    onChange={(e) => updateSelectedItem({ gain_db: Number(e.target.value) || -5 })}
                    className="h-7 text-[10px]"
                  />
                </div>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  )
}
