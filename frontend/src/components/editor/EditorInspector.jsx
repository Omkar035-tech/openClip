import * as React from "react"
import { Sliders, Diamond, Trash2, Plus } from "lucide-react"
import { Input } from "@/components/ui/input"
import { Slider } from "@/components/ui/slider"
import { Button } from "@/components/ui/button"

export function EditorInspector({
  project,
  selectedClipIds = [],
  currentTime = 0,
  onUpdateClip,
  onDeleteSelected,
}) {
  const [kfEasing, setKfEasing] = React.useState("ease_in_out")
  const [kfProp, setKfProp] = React.useState("scale")

  const selectedEntry = React.useMemo(() => {
    if (!selectedClipIds.length) return null
    const targetId = selectedClipIds[0]
    for (const tr of project.tracks || []) {
      const cl = tr.clips.find((c) => c.id === targetId)
      if (cl) return { track: tr, clip: cl }
    }
    return null
  }, [project.tracks, selectedClipIds])

  if (!selectedEntry) {
    return (
      <div className="rounded-xl bg-[var(--color-card)] border border-[var(--color-line)] p-4 h-[540px] flex flex-col items-center justify-center text-center gap-2">
        <Sliders className="w-6 h-6 text-[var(--color-muted)]" />
        <div className="text-xs font-semibold text-[var(--color-text)]">Properties Inspector</div>
        <p className="text-[11px] text-[var(--color-muted)]">
          Select any video, audio, text, or effect clip on the timeline or canvas to edit its properties and keyframes.
        </p>
      </div>
    )
  }

  const { track, clip } = selectedEntry
  const ttype = track.type
  const relTime = Math.max(0, Number((currentTime - clip.timelineStart).toFixed(2)))

  const update = (patch) => onUpdateClip?.(clip.id, patch, true)

  const handleAddKeyframe = () => {
    const valMap = {
      xPct: clip.xPct ?? 50,
      yPct: clip.yPct ?? 50,
      scale: clip.scale ?? 1,
      rotation: clip.rotation ?? 0,
      opacity: clip.opacity ?? 1,
      volume: clip.volume ?? 1,
    }
    const existing = (clip.keyframes || []).filter(
      (k) => !(k.property === kfProp && Math.abs(k.time - relTime) < 0.08)
    )
    const nextKf = {
      id: `kf_${Date.now()}`,
      property: kfProp,
      time: relTime,
      value: Number(valMap[kfProp] ?? 1),
      easing: kfEasing,
    }
    update({ keyframes: [...existing, nextKf] })
  }

  const handleRemoveKeyframe = (kfId) => {
    update({ keyframes: (clip.keyframes || []).filter((k) => k.id !== kfId) })
  }

  return (
    <div className="rounded-xl bg-[var(--color-card)] border border-[var(--color-line)] h-[540px] flex flex-col overflow-hidden">
      <div className="px-3 py-2 border-b border-[var(--color-line)] bg-[var(--color-surface)] flex items-center justify-between">
        <div className="flex items-center gap-1.5 min-w-0">
          <Sliders className="w-3.5 h-3.5 text-[var(--color-accent)] shrink-0" />
          <span className="text-[11px] font-bold uppercase tracking-wider truncate">
            {track.name} · {clip.label || clip.text || clip.effect_id || clip.id}
          </span>
        </div>
        <button type="button" onClick={onDeleteSelected} className="text-rose-400 hover:text-rose-300 p-1" title="Delete Clip (Del)">
          <Trash2 className="w-3.5 h-3.5" />
        </button>
      </div>

      <div className="flex-1 overflow-y-auto p-3 space-y-3 text-xs">
        {/* Timing */}
        <div className="grid grid-cols-2 gap-2">
          <div>
            <label className="text-[10px] text-[var(--color-muted)] block mb-0.5">Start (s)</label>
            <Input
              type="number"
              step="0.1"
              min="0"
              value={clip.timelineStart}
              onChange={(e) => update({ timelineStart: Math.max(0, Number(e.target.value) || 0) })}
              className="h-7 text-xs"
            />
          </div>
          <div>
            <label className="text-[10px] text-[var(--color-muted)] block mb-0.5">Duration (s)</label>
            <Input
              type="number"
              step="0.1"
              min="0.2"
              value={clip.duration}
              onChange={(e) => update({ duration: Math.max(0.2, Number(e.target.value) || 0.5) })}
              className="h-7 text-xs"
            />
          </div>
        </div>

        {/* Text Controls */}
        {ttype === "text" && (
          <div className="space-y-2 pt-2 border-t border-[var(--color-line)]">
            <div className="text-[10px] font-bold uppercase text-[var(--color-muted)]">Text &amp; Style</div>
            <Input
              value={clip.text || ""}
              onChange={(e) => update({ text: e.target.value, label: e.target.value })}
              placeholder="Caption / Title text..."
              className="h-8 text-xs"
            />
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="text-[10px] text-[var(--color-muted)] block mb-0.5">Font Size: {clip.fontSize || 48}px</label>
                <Slider min={18} max={96} step={2} value={clip.fontSize || 48} onValueChange={(v) => update({ fontSize: v })} />
              </div>
              <div className="flex items-end gap-2">
                <div className="flex-1">
                  <label className="text-[10px] text-[var(--color-muted)] block mb-0.5">Fill</label>
                  <input type="color" value={clip.color || "#FFFFFF"} onChange={(e) => update({ color: e.target.value })} className="w-full h-7 rounded cursor-pointer bg-transparent" />
                </div>
                <div className="flex-1">
                  <label className="text-[10px] text-[var(--color-muted)] block mb-0.5">Stroke</label>
                  <input type="color" value={clip.strokeColor || "#000000"} onChange={(e) => update({ strokeColor: e.target.value })} className="w-full h-7 rounded cursor-pointer bg-transparent" />
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Transform Controls (Video & Text) */}
        {(ttype === "video" || ttype === "text") && (
          <div className="space-y-2 pt-2 border-t border-[var(--color-line)]">
            <div className="text-[10px] font-bold uppercase text-[var(--color-muted)]">Transform</div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="text-[10px] text-[var(--color-muted)] block mb-0.5">Pos X: {clip.xPct ?? 50}%</label>
                <Slider min={0} max={100} step={1} value={clip.xPct ?? 50} onValueChange={(v) => update({ xPct: v })} />
              </div>
              <div>
                <label className="text-[10px] text-[var(--color-muted)] block mb-0.5">Pos Y: {clip.yPct ?? 50}%</label>
                <Slider min={0} max={100} step={1} value={clip.yPct ?? 50} onValueChange={(v) => update({ yPct: v })} />
              </div>
              <div>
                <label className="text-[10px] text-[var(--color-muted)] block mb-0.5">Scale: {Number(clip.scale ?? 1).toFixed(2)}x</label>
                <Slider min={25} max={250} step={5} value={Math.round((clip.scale ?? 1) * 100)} onValueChange={(v) => update({ scale: v / 100 })} />
              </div>
              <div>
                <label className="text-[10px] text-[var(--color-muted)] block mb-0.5">Rotation: {clip.rotation ?? 0}°</label>
                <Slider min={-180} max={180} step={1} value={clip.rotation ?? 0} onValueChange={(v) => update({ rotation: v })} />
              </div>
            </div>
            <div>
              <label className="text-[10px] text-[var(--color-muted)] block mb-0.5">Opacity: {Math.round((clip.opacity ?? 1) * 100)}%</label>
              <Slider min={0} max={100} step={5} value={Math.round((clip.opacity ?? 1) * 100)} onValueChange={(v) => update({ opacity: v / 100 })} />
            </div>
          </div>
        )}

        {/* Video Speed & Color Grading */}
        {ttype === "video" && (
          <div className="space-y-2 pt-2 border-t border-[var(--color-line)]">
            <div className="text-[10px] font-bold uppercase text-[var(--color-muted)]">Speed &amp; Color</div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="text-[10px] text-[var(--color-muted)] block mb-0.5">Speed: {clip.speed ?? 1}x</label>
                <Slider min={25} max={300} step={25} value={Math.round((clip.speed ?? 1) * 100)} onValueChange={(v) => update({ speed: v / 100 })} />
              </div>
              <div>
                <label className="text-[10px] text-[var(--color-muted)] block mb-0.5">Saturation: {Number(clip.saturation ?? 1).toFixed(2)}</label>
                <Slider min={0} max={200} step={5} value={Math.round((clip.saturation ?? 1) * 100)} onValueChange={(v) => update({ saturation: v / 100 })} />
              </div>
              <div>
                <label className="text-[10px] text-[var(--color-muted)] block mb-0.5">Brightness: {Number(clip.brightness ?? 0).toFixed(2)}</label>
                <Slider min={-50} max={50} step={5} value={Math.round((clip.brightness ?? 0) * 100)} onValueChange={(v) => update({ brightness: v / 100 })} />
              </div>
              <div>
                <label className="text-[10px] text-[var(--color-muted)] block mb-0.5">Contrast: {Number(clip.contrast ?? 1).toFixed(2)}</label>
                <Slider min={50} max={200} step={5} value={Math.round((clip.contrast ?? 1) * 100)} onValueChange={(v) => update({ contrast: v / 100 })} />
              </div>
            </div>
          </div>
        )}

        {/* Audio Volume & Fades */}
        {(ttype === "audio" || ttype === "video") && (
          <div className="space-y-2 pt-2 border-t border-[var(--color-line)]">
            <div className="text-[10px] font-bold uppercase text-[var(--color-muted)]">Audio</div>
            <div>
              <label className="text-[10px] text-[var(--color-muted)] block mb-0.5">Volume: {Math.round((clip.volume ?? 1) * 100)}%</label>
              <Slider min={0} max={200} step={5} value={Math.round((clip.volume ?? 1) * 100)} onValueChange={(v) => update({ volume: v / 100 })} />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="text-[10px] text-[var(--color-muted)] block mb-0.5">Fade In (s)</label>
                <Input type="number" step="0.1" min="0" value={clip.fadeIn ?? 0} onChange={(e) => update({ fadeIn: Math.max(0, Number(e.target.value) || 0) })} className="h-7 text-xs" />
              </div>
              <div>
                <label className="text-[10px] text-[var(--color-muted)] block mb-0.5">Fade Out (s)</label>
                <Input type="number" step="0.1" min="0" value={clip.fadeOut ?? 0} onChange={(e) => update({ fadeOut: Math.max(0, Number(e.target.value) || 0) })} className="h-7 text-xs" />
              </div>
            </div>
          </div>
        )}

        {/* Keyframe Animation System */}
        <div className="space-y-2 pt-2 border-t border-[var(--color-line)]">
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-bold uppercase text-[var(--color-muted)] flex items-center gap-1">
              <Diamond className="w-3 h-3 text-cyan-400" /> Keyframes (@ {relTime}s)
            </span>
          </div>
          <div className="grid grid-cols-5 gap-1">
            <select value={kfProp} onChange={(e) => setKfProp(e.target.value)} className="col-span-2 h-7 rounded border border-[var(--color-line)] bg-[var(--color-surface)] px-1 text-[10px]">
              <option value="scale">Scale</option>
              <option value="xPct">Pos X</option>
              <option value="yPct">Pos Y</option>
              <option value="rotation">Rotation</option>
              <option value="opacity">Opacity</option>
              <option value="volume">Volume</option>
            </select>
            <select value={kfEasing} onChange={(e) => setKfEasing(e.target.value)} className="col-span-2 h-7 rounded border border-[var(--color-line)] bg-[var(--color-surface)] px-1 text-[10px]">
              <option value="linear">Linear</option>
              <option value="ease_in">Ease In</option>
              <option value="ease_out">Ease Out</option>
              <option value="ease_in_out">Ease In Out</option>
            </select>
            <Button type="button" size="sm" onClick={handleAddKeyframe} className="h-7 px-1 text-[10px]">
              <Plus className="w-3 h-3" />
            </Button>
          </div>

          {(clip.keyframes || []).length > 0 && (
            <div className="space-y-1 max-h-24 overflow-y-auto">
              {(clip.keyframes || []).map((kf) => (
                <div key={kf.id} className="flex items-center justify-between px-2 py-1 rounded bg-[var(--color-surface)] text-[10px] font-mono">
                  <span>{kf.time}s · {kf.property}={kf.value} ({kf.easing})</span>
                  <button type="button" onClick={() => handleRemoveKeyframe(kf.id)} className="text-rose-400">×</button>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
