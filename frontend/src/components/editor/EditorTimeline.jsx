import * as React from "react"
import {
  Scissors,
  Copy,
  ClipboardPaste,
  Trash2,
  Magnet,
  ZoomIn,
  ZoomOut,
  Volume2,
  VolumeX,
  Lock,
  Unlock,
  Eye,
  EyeOff,
  Activity,
  CopyPlus,
} from "lucide-react"
import { Button } from "@/components/ui/button"
import { Switch } from "@/components/ui/switch"
import { EnergyTimelineGraph } from "@/components/EnergyTimelineGraph"

const TRACK_COLORS = {
  video: "bg-sky-500/80 text-white border-sky-300/60",
  audio: "bg-purple-500/80 text-white border-purple-300/60",
  text: "bg-amber-400/90 text-black border-amber-200/70",
  effect: "bg-emerald-500/85 text-black border-emerald-200/70",
}

export function EditorTimeline({
  project,
  totalDuration,
  currentTime,
  selectedClipIds = [],
  onSelectClips,
  onSeek,
  onSplitAtPlayhead,
  onDeleteSelected,
  onRippleDelete,
  onDuplicateSelected,
  onCopySelected,
  onPasteAtPlayhead,
  onUpdateClip,
  onMoveClipToTrack,
  onToggleTrackProp,
  showEnergyTimeline,
  onToggleEnergyTimeline,
  primaryVideoPath,
}) {
  const [zoom, setZoom] = React.useState(1)
  const [snapEnabled, setSnapEnabled] = React.useState(true)
  const [dragState, setDragState] = React.useState(null)
  const tracksContainerRef = React.useRef(null)

  const dur = Math.max(10, totalDuration)

  // Collect snap points (playhead + all clip edges)
  const snapPoints = React.useMemo(() => {
    const pts = [0, currentTime]
    for (const tr of project.tracks || []) {
      for (const cl of tr.clips || []) {
        pts.push(cl.timelineStart, cl.timelineStart + cl.duration)
      }
    }
    return pts
  }, [project.tracks, currentTime])

  const applySnap = React.useCallback(
    (tSec) => {
      if (!snapEnabled) return tSec
      const threshold = 0.25 / zoom
      for (const sp of snapPoints) {
        if (Math.abs(tSec - sp) <= threshold) return sp
      }
      return tSec
    },
    [snapEnabled, snapPoints, zoom]
  )

  React.useEffect(() => {
    if (!dragState) return
    const onMove = (e) => {
      const el = tracksContainerRef.current
      if (!el) return
      const rect = el.getBoundingClientRect()
      const dxPct = (e.clientX - dragState.startX) / Math.max(1, rect.width)
      const dxSec = dxPct * dur

      if (dragState.mode === "move") {
        let nextStart = Math.max(0, dragState.origStart + dxSec)
        nextStart = applySnap(nextStart)
        // Check if pointer moved vertically onto another compatible track
        const trackEls = el.querySelectorAll("[data-track-id]")
        let targetTrackId = dragState.trackId
        trackEls.forEach((node) => {
          const r = node.getBoundingClientRect()
          if (e.clientY >= r.top && e.clientY <= r.bottom) {
            const tType = node.getAttribute("data-track-type")
            const tid = node.getAttribute("data-track-id")
            if (tType === dragState.trackType && tid) targetTrackId = tid
          }
        })
        if (targetTrackId !== dragState.trackId) {
          onMoveClipToTrack?.(dragState.clipId, targetTrackId, nextStart)
          setDragState((prev) => (prev ? { ...prev, trackId: targetTrackId } : null))
        } else {
          onUpdateClip?.(dragState.clipId, { timelineStart: Number(nextStart.toFixed(2)) }, false)
        }
      } else if (dragState.mode === "trim_left") {
        const maxLeft = dragState.origStart + dragState.origDuration - 0.2
        const newStart = Math.max(0, Math.min(maxLeft, applySnap(dragState.origStart + dxSec)))
        const delta = newStart - dragState.origStart
        onUpdateClip?.(
          dragState.clipId,
          {
            timelineStart: Number(newStart.toFixed(2)),
            duration: Number((dragState.origDuration - delta).toFixed(2)),
            sourceStart: Number(Math.max(0, dragState.origSourceStart + delta).toFixed(2)),
          },
          false
        )
      } else if (dragState.mode === "trim_right") {
        const newDur = Math.max(0.25, dragState.origDuration + dxSec)
        onUpdateClip?.(
          dragState.clipId,
          {
            duration: Number(newDur.toFixed(2)),
            sourceEnd: Number((dragState.origSourceStart + newDur).toFixed(2)),
          },
          false
        )
      }
    }
    const onUp = () => setDragState(null)
    window.addEventListener("pointermove", onMove)
    window.addEventListener("pointerup", onUp)
    return () => {
      window.removeEventListener("pointermove", onMove)
      window.removeEventListener("pointerup", onUp)
    }
  }, [dragState, dur, applySnap, onUpdateClip, onMoveClipToTrack])

  const handleRulerPointerDown = (e) => {
    const el = tracksContainerRef.current
    if (!el) return
    const rect = el.getBoundingClientRect()
    const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / Math.max(1, rect.width)))
    onSeek?.(Number((ratio * dur).toFixed(2)))
  }

  return (
    <div className="rounded-xl bg-[var(--color-card)] border border-[var(--color-line)] p-2.5 space-y-2">
      {/* Timeline Action Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 pb-1 border-b border-[var(--color-line)]">
        <div className="flex flex-wrap items-center gap-1">
          <Button type="button" size="sm" variant="secondary" onClick={onSplitAtPlayhead} disabled={!selectedClipIds.length} title="Split at Playhead (S)" className="h-7 px-2 text-[11px]">
            <Scissors className="w-3 h-3 mr-1" /> Split
          </Button>
          <Button type="button" size="sm" variant="outline" onClick={onDuplicateSelected} disabled={!selectedClipIds.length} title="Duplicate (Ctrl+D)" className="h-7 px-2 text-[11px]">
            <CopyPlus className="w-3 h-3 mr-1" /> Duplicate
          </Button>
          <Button type="button" size="sm" variant="outline" onClick={onCopySelected} disabled={!selectedClipIds.length} title="Copy (Ctrl+C)" className="h-7 px-2 text-[11px]">
            <Copy className="w-3 h-3" />
          </Button>
          <Button type="button" size="sm" variant="outline" onClick={onPasteAtPlayhead} title="Paste (Ctrl+V)" className="h-7 px-2 text-[11px]">
            <ClipboardPaste className="w-3 h-3" />
          </Button>
          <Button type="button" size="sm" variant="outline" onClick={onDeleteSelected} disabled={!selectedClipIds.length} title="Delete (Del)" className="h-7 px-2 text-[11px] text-rose-400">
            <Trash2 className="w-3 h-3 mr-1" /> Delete
          </Button>
          <Button type="button" size="sm" variant="outline" onClick={onRippleDelete} disabled={!selectedClipIds.length} title="Ripple Delete" className="h-7 px-2 text-[11px]">
            Ripple Del
          </Button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <label className="flex items-center gap-1.5 px-2 py-0.5 rounded border border-[var(--color-line)] bg-[var(--color-surface)] text-[10px] font-semibold cursor-pointer">
            <Activity className="w-3 h-3 text-[var(--color-accent)]" />
            <span>Energy Timeline</span>
            <Switch checked={showEnergyTimeline} onCheckedChange={onToggleEnergyTimeline} />
          </label>

          <button
            type="button"
            onClick={() => setSnapEnabled((s) => !s)}
            className={`h-7 px-2 rounded border text-[10px] font-semibold flex items-center gap-1 ${
              snapEnabled
                ? "bg-[var(--color-accent-soft)] border-[var(--color-accent)] text-[var(--color-accent)]"
                : "bg-[var(--color-surface)] border-[var(--color-line)] text-[var(--color-muted)]"
            }`}
            title="Magnetic Snapping"
          >
            <Magnet className="w-3 h-3" /> Snap
          </button>

          <div className="flex items-center gap-1 border border-[var(--color-line)] rounded-md px-1.5 h-7 bg-[var(--color-surface)]">
            <button type="button" onClick={() => setZoom((z) => Math.max(1, z - 0.5))} title="Zoom Out (-)">
              <ZoomOut className="w-3 h-3 text-[var(--color-muted)] hover:text-white" />
            </button>
            <span className="text-[10px] font-mono px-1">{zoom}x</span>
            <button type="button" onClick={() => setZoom((z) => Math.min(4, z + 0.5))} title="Zoom In (+)">
              <ZoomIn className="w-3 h-3 text-[var(--color-muted)] hover:text-white" />
            </button>
          </div>
        </div>
      </div>

      {/* Optional Synchronized Voice Energy Timeline */}
      {showEnergyTimeline && (
        <EnergyTimelineGraph
          videoPath={primaryVideoPath}
          duration={dur}
          currentTime={currentTime}
          selStart={0}
          selEnd={dur}
          onSeek={onSeek}
        />
      )}

      {/* Multi-Track Timeline Grid */}
      <div className="flex rounded-lg border border-[var(--color-line)] bg-black/35 overflow-hidden">
        {/* Track Controls Column */}
        <div className="w-40 shrink-0 border-r border-[var(--color-line)] bg-[var(--color-surface)] divide-y divide-[var(--color-line)]">
          <div className="h-6 px-2 flex items-center text-[9px] font-bold uppercase text-[var(--color-muted)]">
            Tracks
          </div>
          {(project.tracks || []).map((tr) => (
            <div key={tr.id} className="px-2 flex items-center justify-between gap-1 text-[10px]" style={{ height: tr.height || 42 }}>
              <span className="font-semibold truncate">{tr.name}</span>
              <div className="flex items-center gap-1 shrink-0 text-[var(--color-muted)]">
                {tr.type === "audio" && (
                  <button type="button" onClick={() => onToggleTrackProp(tr.id, "muted")} title="Mute Track">
                    {tr.muted ? <VolumeX className="w-3 h-3 text-rose-400" /> : <Volume2 className="w-3 h-3 hover:text-white" />}
                  </button>
                )}
                <button type="button" onClick={() => onToggleTrackProp(tr.id, "visible")} title="Toggle Visibility">
                  {tr.visible === false ? <EyeOff className="w-3 h-3 text-rose-400" /> : <Eye className="w-3 h-3 hover:text-white" />}
                </button>
                <button type="button" onClick={() => onToggleTrackProp(tr.id, "locked")} title="Lock Track">
                  {tr.locked ? <Lock className="w-3 h-3 text-amber-400" /> : <Unlock className="w-3 h-3 hover:text-white" />}
                </button>
              </div>
            </div>
          ))}
        </div>

        {/* Scrollable Tracks Canvas */}
        <div className="flex-1 overflow-x-auto">
          <div ref={tracksContainerRef} className="relative divide-y divide-[var(--color-line)]" style={{ width: `${zoom * 100}%`, minWidth: "100%" }}>
            {/* Playhead */}
            <div
              className="absolute top-0 bottom-0 w-0.5 bg-white z-30 pointer-events-none"
              style={{ left: `${(currentTime / dur) * 100}%` }}
            />

            {/* Ruler */}
            <div
              onPointerDown={handleRulerPointerDown}
              className="h-6 bg-black/50 flex items-center justify-between px-1.5 text-[9px] font-mono text-[var(--color-muted)] cursor-pointer select-none"
            >
              <span>0.0s</span>
              <span>{(dur * 0.25).toFixed(1)}s</span>
              <span>{(dur * 0.5).toFixed(1)}s</span>
              <span>{(dur * 0.75).toFixed(1)}s</span>
              <span>{dur.toFixed(1)}s</span>
            </div>

            {/* Tracks */}
            {(project.tracks || []).map((tr) => (
              <div
                key={tr.id}
                data-track-id={tr.id}
                data-track-type={tr.type}
                className={`relative bg-black/20 ${tr.locked ? "opacity-60" : ""}`}
                style={{ height: tr.height || 42 }}
              >
                {(tr.clips || []).map((cl) => {
                  const leftPct = Math.max(0, Math.min(99, (cl.timelineStart / dur) * 100))
                  const widthPct = Math.max(1.5, Math.min(100 - leftPct, (cl.duration / dur) * 100))
                  const isSel = selectedClipIds.includes(cl.id)
                  const colorCls = TRACK_COLORS[tr.type] || TRACK_COLORS.video
                  return (
                    <div
                      key={cl.id}
                      onPointerDown={(e) => {
                        e.stopPropagation()
                        if (e.shiftKey) {
                          onSelectClips?.((prev) => (prev.includes(cl.id) ? prev : [...prev, cl.id]))
                        } else {
                          onSelectClips?.([cl.id])
                        }
                        if (tr.locked) return
                        setDragState({
                          mode: "move",
                          clipId: cl.id,
                          trackId: tr.id,
                          trackType: tr.type,
                          startX: e.clientX,
                          origStart: cl.timelineStart,
                          origDuration: cl.duration,
                          origSourceStart: cl.sourceStart || 0,
                        })
                      }}
                      className={`absolute top-1 bottom-1 rounded border flex items-center justify-between px-1.5 text-[10px] font-semibold cursor-grab active:cursor-grabbing select-none ${colorCls} ${
                        isSel ? "ring-2 ring-white z-20" : "z-10"
                      }`}
                      style={{ left: `${leftPct}%`, width: `${widthPct}%` }}
                    >
                      {!tr.locked && (
                        <div
                          onPointerDown={(e) => {
                            e.stopPropagation()
                            onSelectClips?.([cl.id])
                            setDragState({
                              mode: "trim_left",
                              clipId: cl.id,
                              trackId: tr.id,
                              trackType: tr.type,
                              startX: e.clientX,
                              origStart: cl.timelineStart,
                              origDuration: cl.duration,
                              origSourceStart: cl.sourceStart || 0,
                            })
                          }}
                          className="w-1.5 h-full cursor-ew-resize -ml-1 hover:bg-white/50 rounded-l shrink-0"
                        />
                      )}
                      <span className="truncate flex-1 text-center px-0.5">{cl.label || cl.text || cl.effect_id || cl.id}</span>
                      {/* Keyframe diamond markers */}
                      {(cl.keyframes || []).map((kf) => (
                        <span
                          key={kf.id}
                          title={`${kf.property} @ ${kf.time}s`}
                          className="absolute bottom-0.5 w-1.5 h-1.5 bg-cyan-300 rotate-45 pointer-events-none"
                          style={{ left: `${Math.min(95, Math.max(5, (kf.time / Math.max(0.1, cl.duration)) * 100))}%` }}
                        />
                      ))}
                      {!tr.locked && (
                        <div
                          onPointerDown={(e) => {
                            e.stopPropagation()
                            onSelectClips?.([cl.id])
                            setDragState({
                              mode: "trim_right",
                              clipId: cl.id,
                              trackId: tr.id,
                              trackType: tr.type,
                              startX: e.clientX,
                              origStart: cl.timelineStart,
                              origDuration: cl.duration,
                              origSourceStart: cl.sourceStart || 0,
                            })
                          }}
                          className="w-1.5 h-full cursor-ew-resize -mr-1 hover:bg-white/50 rounded-r shrink-0"
                        />
                      )}
                    </div>
                  )
                })}
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  )
}
