import * as React from "react"
import {
  Film,
  Music,
  Type,
  Wand2,
  ArrowRightLeft,
  Sticker,
  Upload,
  Plus,
  Search,
  Play,
  Square,
} from "lucide-react"
import { Input } from "@/components/ui/input"
import { Button } from "@/components/ui/button"

const TABS = [
  { id: "media", label: "Media", icon: Film },
  { id: "audio", label: "Audio", icon: Music },
  { id: "text", label: "Text", icon: Type },
  { id: "effects", label: "Effects", icon: Wand2 },
  { id: "transitions", label: "Trans", icon: ArrowRightLeft },
  { id: "overlays", label: "Stickers", icon: Sticker },
]

const TEXT_PRESETS = [
  { id: "heading", label: "Bold Heading", text: "WAIT FOR IT", fontSize: 64, color: "#FFFFFF", yPct: 22 },
  { id: "subtitle", label: "Kinetic Subtitle", text: "Subtitle text here", fontSize: 52, color: "#FFD400", yPct: 75 },
  { id: "lower_third", label: "Lower Third", text: "@creator · Live Clip", fontSize: 36, color: "#FFFFFF", yPct: 86 },
  { id: "callout", label: "Hype Callout", text: "NO WAY!!", fontSize: 72, color: "#FF4D4D", yPct: 45 },
]

const TRANSITION_PRESETS = [
  { id: "fade", name: "Fade In / Out", duration: 0.8 },
  { id: "cross_dissolve", name: "Cross Dissolve", duration: 1.0 },
  { id: "zoom_transition", name: "Zoom Whip", duration: 0.6 },
  { id: "swipe", name: "Slide Swipe", duration: 0.7 },
  { id: "glitch_transition", name: "Glitch Cut", duration: 0.5 },
]

const STICKER_PRESETS = [
  { id: "emoji_fire", label: "🔥 Fire", text: "🔥", fontSize: 84 },
  { id: "emoji_skull", label: "💀 Skull", text: "💀", fontSize: 84 },
  { id: "emoji_shock", label: "😱 Shock", text: "😱", fontSize: 84 },
  { id: "emoji_100", label: "💯 100%", text: "💯", fontSize: 84 },
  { id: "badge_live", label: "🔴 LIVE", text: "● LIVE", fontSize: 38 },
  { id: "badge_rec", label: "REC", text: "REC ●", fontSize: 38 },
]

export function EditorAssetPanel({
  assets = [],
  onUploadMedia,
  onAddClipToTimeline,
  onAddAsset,
  playheadSec = 0,
  tracks = [],
}) {
  const [tab, setTab] = React.useState("media")
  const [append, setAppend] = React.useState(true)
  const [query, setQuery] = React.useState("")
  const [vfxList, setVfxList] = React.useState([])
  const [sfxList, setSfxList] = React.useState([])
  const [ostList, setOstList] = React.useState([])
  const [playingId, setPlayingId] = React.useState(null)
  const audioRef = React.useRef(null)
  const fileInputRef = React.useRef(null)

  React.useEffect(() => {
    fetch("/api/effects/catalog")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (d) {
          setVfxList(d.vfx || [])
          setSfxList(d.sfx || [])
        }
      })
      .catch(() => {})

    fetch("/api/music/library?include_github=0")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (d?.local_tracks) setOstList(d.local_tracks)
      })
      .catch(() => {})
  }, [])

  const [importStatus, setImportStatus] = React.useState("")
  const handleFileChange = async (e) => {
    const files = Array.from(e.target.files)
    e.target.value = ""
    const errors = []
    for (const [index, file] of files.entries()) {
    setImportStatus(`Importing ${index+1}/${files.length} · ${file.name}`)
    const form = new FormData()
    form.append("file", file)
    try {
      const res = await fetch("/api/custom-clips/nle/upload-media", { method: "POST", body: form })
      if (res.ok) {
        const asset = await res.json()
        onUploadMedia?.(asset)
      } else errors.push(file.name)
    } catch {
      errors.push(file.name)
    }
    }
    setImportStatus(errors.length ? "Import failed: " + errors.join(", ") : "")

  }

  const togglePreviewAudio = (id, url, e) => {
    e.stopPropagation()
    const aud = audioRef.current
    if (!aud) return
    if (playingId === id) {
      aud.pause()
      setPlayingId(null)
      return
    }
    aud.src = url
    aud.volume = 0.65
    aud.play().catch(() => {})
    setPlayingId(id)
  }

  const q = query.trim().toLowerCase()

  return (
    <div className="rounded-xl bg-[var(--color-card)] border border-[var(--color-line)] flex flex-col h-[540px] overflow-hidden">
      <audio ref={audioRef} onEnded={() => setPlayingId(null)} className="hidden" />
      {importStatus && <p role="status" className="text-xs p-2 break-all">{importStatus}</p>}
      {tab === "media" && <label className="flex gap-2 p-2 text-xs">
        <input type="checkbox" checked={append} onChange={event => setAppend(event.target.checked)} />
        {append ? "Append to track" : "Insert at playhead"}
      </label>}
      <input multiple ref={fileInputRef} type="file" accept="video/*,audio/*,image/*" onChange={handleFileChange} className="hidden" />

      {/* Tab Strip */}
      <div className="grid grid-cols-3 gap-1 p-1.5 border-b border-[var(--color-line)] bg-[var(--color-surface)]">
        {TABS.map((t) => {
          const Icon = t.icon
          const active = tab === t.id
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={`py-1.5 px-1 rounded-lg text-[10px] font-semibold flex items-center justify-center gap-1 transition ${
                active
                  ? "bg-[var(--color-accent)] text-black shadow-sm"
                  : "text-[var(--color-muted)] hover:text-[var(--color-text)]"
              }`}
            >
              <Icon className="w-3 h-3" />
              <span>{t.label}</span>
            </button>
          )
        })}
      </div>

      {/* Search + Import */}
      <div className="p-2 border-b border-[var(--color-line)] flex items-center gap-1.5">
        <div className="relative flex-1">
          <Search className="w-3 h-3 absolute left-2 top-2 text-[var(--color-muted)]" />
          <Input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={`Search ${tab}...`}
            className="h-7 pl-6 text-[11px]"
          />
        </div>
        {(tab === "media" || tab === "audio" || tab === "overlays") && (
          <Button type="button" size="sm" variant="outline" onClick={() => fileInputRef.current?.click()} className="h-7 px-2 text-[10px]">
            <Upload className="w-3 h-3 mr-1" /> Import
          </Button>
        )}
      </div>

      {/* Content List */}
      <div className="flex-1 overflow-y-auto p-2 space-y-1.5">
        {tab === "media" && (
          <>
            {assets.filter((a) => !q || a.name?.toLowerCase().includes(q)).length === 0 ? (
              <div className="text-[11px] text-[var(--color-muted)] text-center py-8">
                Import videos, audio, or images to add to your timeline.
              </div>
            ) : (
              assets
                .filter((a) => !q || a.name?.toLowerCase().includes(q))
                .map((asset) => (
                  <div
                    key={asset.id}
                    className="p-2 rounded-lg bg-[var(--color-surface)] border border-[var(--color-line)] flex items-center justify-between gap-2 text-xs"
                  >
                    <div className="min-w-0">
                      <div className="font-semibold truncate">{asset.name}</div>
                      <div className="text-[10px] text-[var(--color-muted)] uppercase">{asset.type || "video"}</div>
                    </div>
                    <Button
                      type="button"
                      size="sm"
                      onClick={() => {
                        const targetTrack = asset.type === "audio" ? "A2" : "V1"
                        onAddClipToTimeline(targetTrack, {
                          assetId: asset.id,
                          label: asset.name,
                          timelineStart: append ? (tracks.find(t => t.id === targetTrack)?.clips || [])
                            .reduce((end, clip) => Math.max(end, Number(clip.timelineStart) + Number(clip.duration)), 0) : playheadSec,
                          sourceStart: 0,
                          sourceEnd: asset.duration || 10,
                          duration: asset.duration || 10,
                        })
                      }}
                      className="h-6 px-2 text-[10px] shrink-0"
                    >
                      <Plus className="w-3 h-3 mr-0.5" /> Add
                    </Button>
                  </div>
                ))
            )}
          </>
        )}

        {tab === "audio" && (
          <div className="space-y-2">
            <div className="text-[10px] font-bold uppercase text-[var(--color-muted)] px-1">Sound Effects (SFX)</div>
            {sfxList
              .filter((s) => !q || s.title.toLowerCase().includes(q))
              .map((sfx) => (
                <div key={sfx.id} className="p-1.5 rounded-lg bg-[var(--color-surface)] border border-[var(--color-line)] flex items-center justify-between gap-1.5 text-[11px]">
                  <button
                    type="button"
                    onClick={(e) => togglePreviewAudio(sfx.id, sfx.preview_url, e)}
                    className="h-6 w-6 rounded bg-[var(--color-card)] border border-[var(--color-line)] flex items-center justify-center shrink-0"
                  >
                    {playingId === sfx.id ? <Square className="w-2.5 h-2.5 fill-current text-[var(--color-accent)]" /> : <Play className="w-2.5 h-2.5 fill-current" />}
                  </button>
                  <span className="truncate flex-1 font-medium">{sfx.title}</span>
                  <Button
                    type="button"
                    size="sm"
                    onClick={() => {
                      const asset = { id: `sfx_${sfx.id}`, name: sfx.title, type: "audio", src: sfx.preview_url, path: sfx.path }
                      onAddAsset?.(asset)
                      onAddClipToTimeline("A3", {
                        assetId: asset.id,
                        label: sfx.title,
                        sfx_id: sfx.id,
                        timelineStart: playheadSec,
                        sourceStart: 0,
                        sourceEnd: sfx.duration || 1.0,
                        duration: sfx.duration || 1.0,
                      })
                    }}
                    className="h-6 px-2 text-[10px]"
                  >
                    <Plus className="w-3 h-3" />
                  </Button>
                </div>
              ))}

            <div className="text-[10px] font-bold uppercase text-[var(--color-muted)] px-1 pt-2">Background Music (OST)</div>
            {ostList
              .filter((t) => !q || t.title.toLowerCase().includes(q))
              .map((track) => (
                <div key={track.id} className="p-1.5 rounded-lg bg-[var(--color-surface)] border border-[var(--color-line)] flex items-center justify-between gap-1.5 text-[11px]">
                  <button
                    type="button"
                    onClick={(e) => togglePreviewAudio(track.id, track.preview_url, e)}
                    className="h-6 w-6 rounded bg-[var(--color-card)] border border-[var(--color-line)] flex items-center justify-center shrink-0"
                  >
                    {playingId === track.id ? <Square className="w-2.5 h-2.5 fill-current text-[var(--color-accent)]" /> : <Play className="w-2.5 h-2.5 fill-current" />}
                  </button>
                  <span className="truncate flex-1 font-medium">{track.title}</span>
                  <Button
                    type="button"
                    size="sm"
                    onClick={() => {
                      const asset = { id: `ost_${track.id}`, name: track.title, type: "audio", src: track.preview_url, path: track.file }
                      onAddAsset?.(asset)
                      onAddClipToTimeline("A2", {
                        assetId: asset.id,
                        label: track.title,
                        timelineStart: playheadSec,
                        sourceStart: 0,
                        sourceEnd: 15,
                        duration: 15,
                        volume: 0.35,
                      })
                    }}
                    className="h-6 px-2 text-[10px]"
                  >
                    <Plus className="w-3 h-3" />
                  </Button>
                </div>
              ))}
          </div>
        )}

        {tab === "text" &&
          TEXT_PRESETS.filter((p) => !q || p.label.toLowerCase().includes(q)).map((tp) => (
            <div key={tp.id} className="p-2 rounded-lg bg-[var(--color-surface)] border border-[var(--color-line)] flex items-center justify-between gap-2 text-xs">
              <div className="min-w-0">
                <div className="font-semibold truncate">{tp.label}</div>
                <div className="text-[10px] text-[var(--color-muted)] truncate">&quot;{tp.text}&quot;</div>
              </div>
              <Button
                type="button"
                size="sm"
                onClick={() =>
                  onAddClipToTimeline("T2", {
                    label: tp.label,
                    text: tp.text,
                    fontSize: tp.fontSize,
                    color: tp.color,
                    strokeColor: "#000000",
                    yPct: tp.yPct,
                    xPct: 50,
                    timelineStart: playheadSec,
                    duration: 2.5,
                  })
                }
                className="h-6 px-2 text-[10px]"
              >
                <Plus className="w-3 h-3 mr-0.5" /> Add
              </Button>
            </div>
          ))}

        {tab === "effects" &&
          vfxList
            .filter((v) => !q || v.name.toLowerCase().includes(q))
            .map((fx) => (
              <div key={fx.id} className="p-2 rounded-lg bg-[var(--color-surface)] border border-[var(--color-line)] flex items-center justify-between gap-2 text-xs">
                <div className="min-w-0">
                  <div className="font-semibold truncate">{fx.name}</div>
                  <div className="text-[10px] text-[var(--color-muted)] truncate">{fx.description}</div>
                </div>
                <Button
                  type="button"
                  size="sm"
                  onClick={() =>
                    onAddClipToTimeline("E1", {
                      label: fx.name,
                      effect_id: fx.id,
                      target: "both",
                      intensity: 0.85,
                      timelineStart: playheadSec,
                      duration: 1.8,
                    })
                  }
                  className="h-6 px-2 text-[10px] shrink-0"
                >
                  <Plus className="w-3 h-3 mr-0.5" /> Add
                </Button>
              </div>
            ))}

        {tab === "transitions" &&
          TRANSITION_PRESETS.filter((tr) => !q || tr.name.toLowerCase().includes(q)).map((tr) => (
            <div key={tr.id} className="p-2 rounded-lg bg-[var(--color-surface)] border border-[var(--color-line)] flex items-center justify-between gap-2 text-xs">
              <div className="min-w-0">
                <div className="font-semibold truncate">{tr.name}</div>
                <div className="text-[10px] text-[var(--color-muted)]">{tr.duration}s</div>
              </div>
              <Button
                type="button"
                size="sm"
                onClick={() =>
                  onAddClipToTimeline("E1", {
                    label: tr.name,
                    transition_id: tr.id,
                    effect_id: tr.id === "glitch_transition" ? "rgb_glitch" : "white_flash",
                    timelineStart: playheadSec,
                    duration: tr.duration,
                  })
                }
                className="h-6 px-2 text-[10px]"
              >
                <Plus className="w-3 h-3 mr-0.5" /> Add
              </Button>
            </div>
          ))}

        {tab === "overlays" &&
          STICKER_PRESETS.filter((st) => !q || st.label.toLowerCase().includes(q)).map((st) => (
            <div key={st.id} className="p-2 rounded-lg bg-[var(--color-surface)] border border-[var(--color-line)] flex items-center justify-between gap-2 text-xs">
              <span className="font-semibold">{st.label}</span>
              <Button
                type="button"
                size="sm"
                onClick={() =>
                  onAddClipToTimeline("T2", {
                    label: st.label,
                    text: st.text,
                    fontSize: st.fontSize,
                    color: "#FFFFFF",
                    strokeColor: "#000000",
                    xPct: 50,
                    yPct: 35,
                    timelineStart: playheadSec,
                    duration: 2.0,
                  })
                }
                className="h-6 px-2 text-[10px]"
              >
                <Plus className="w-3 h-3 mr-0.5" /> Add
              </Button>
            </div>
          ))}
      </div>
    </div>
  )
}
