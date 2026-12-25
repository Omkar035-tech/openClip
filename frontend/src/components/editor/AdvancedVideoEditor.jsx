import * as React from "react"
import { computeProjectDuration, createInitialProject, useNleStore } from "./useNleStore"
import { EditorTopToolbar } from "./EditorTopToolbar"
import { EditorAssetPanel } from "./EditorAssetPanel"
import { EditorPreviewCanvas } from "./EditorPreviewCanvas"
import { EditorInspector } from "./EditorInspector"
import { EditorTimeline } from "./EditorTimeline"
import { EditorExportModal } from "./EditorExportModal"

export function AdvancedVideoEditor({
  initialVideoPath = "",
  initialSourceName = "",
  initialAspectRatio = "9:16",
  initialSelStart = 0,
  initialSelEnd = 30,
  initialDuration = 30,
  initialCaptions = [],
  initialEffects = [],
  showEnergyTimeline = false,
  onToggleEnergyTimeline,
}) {
  const seededProject = React.useMemo(() => {
    const proj = createInitialProject({
      name: initialSourceName ? `${initialSourceName} Edit` : "Custom NLE Project",
      aspectRatio: initialAspectRatio || "9:16",
    })
    if (initialVideoPath) {
      const assetId = "src_main_video"
      const streamSrc = `/api/source-video-stream?path=${encodeURIComponent(initialVideoPath)}`
      const clipDur = Math.max(2, (initialSelEnd || initialDuration || 30) - (initialSelStart || 0))
      proj.assets.push({
        id: assetId,
        name: initialSourceName || "Source Video",
        type: "video",
        path: initialVideoPath,
        src: streamSrc,
        duration: initialDuration || clipDur,
      })
      const v1 = proj.tracks.find((t) => t.id === "V1")
      if (v1) {
        v1.clips.push({
          id: "v1_main_1",
          assetId,
          label: initialSourceName || "Main Clip",
          timelineStart: 0,
          sourceStart: initialSelStart || 0,
          sourceEnd: (initialSelStart || 0) + clipDur,
          duration: clipDur,
          volume: 1,
          speed: 1,
          opacity: 1,
          scale: 1,
          rotation: 0,
          xPct: 50,
          yPct: 50,
          brightness: 0,
          contrast: 1,
          saturation: 1,
          fadeIn: 0,
          fadeOut: 0,
          keyframes: [],
        })
      }
      const t1 = proj.tracks.find((t) => t.id === "T1")
      if (t1 && Array.isArray(initialCaptions)) {
        for (const c of initialCaptions) {
          t1.clips.push({
            id: c.id || `cap_${Math.random().toString(36).slice(2, 6)}`,
            label: c.text,
            text: c.text,
            timelineStart: Number(c.start_sec || 0),
            duration: Math.max(0.3, Number(c.end_sec || 1) - Number(c.start_sec || 0)),
            fontSize: 52,
            color: "#FFFFFF",
            strokeColor: "#000000",
            xPct: 50,
            yPct: 75,
            scale: 1,
            rotation: 0,
            opacity: 1,
            keyframes: [],
          })
        }
      }
      const e1 = proj.tracks.find((t) => t.id === "E1")
      if (e1 && Array.isArray(initialEffects)) {
        for (const fx of initialEffects) {
          e1.clips.push({
            id: fx.id || `fx_${Math.random().toString(36).slice(2, 6)}`,
            label: fx.effect_id || "VFX",
            effect_id: fx.effect_id || "zoom_in",
            target: fx.target || "both",
            intensity: fx.intensity ?? 0.85,
            timelineStart: Number(fx.start_sec || 0),
            duration: Math.max(0.4, Number(fx.end_sec || 1.5) - Number(fx.start_sec || 0)),
            keyframes: [],
          })
        }
      }
    }
    return proj
  }, [initialVideoPath, initialSourceName, initialAspectRatio, initialSelStart, initialSelEnd, initialDuration, initialCaptions, initialEffects])

  const store = useNleStore(seededProject)
  const { project } = store

  const [currentTime, setCurrentTime] = React.useState(0)
  const [isPlaying, setIsPlaying] = React.useState(false)
  const [playbackRate, setPlaybackRate] = React.useState(1)
  const [previewQuality, setPreviewQuality] = React.useState("full")
  const [exportOpen, setExportOpen] = React.useState(false)

  const totalDuration = React.useMemo(() => computeProjectDuration(project), [project])

  // Playback loop
  React.useEffect(() => {
    if (!isPlaying) return
    let lastTs = performance.now()
    let raf = 0
    const tick = (now) => {
      const dt = ((now - lastTs) / 1000) * playbackRate
      lastTs = now
      setCurrentTime((prev) => {
        const next = prev + dt
        if (next >= totalDuration) {
          setIsPlaying(false)
          return totalDuration
        }
        return next
      })
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [isPlaying, playbackRate, totalDuration])

  // Keyboard shortcuts
  React.useEffect(() => {
    const onKeyDown = (e) => {
      const tag = (e.target?.tagName || "").toUpperCase()
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || e.target?.isContentEditable) return

      if (e.code === "Space") {
        e.preventDefault()
        setIsPlaying((p) => !p)
      } else if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === "z") {
        e.preventDefault()
        store.redo()
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") {
        e.preventDefault()
        store.undo()
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "c") {
        e.preventDefault()
        store.copyClips()
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "v") {
        e.preventDefault()
        store.pasteClips(currentTime)
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "d") {
        e.preventDefault()
        store.duplicateClips()
      } else if (e.key.toLowerCase() === "s" && !e.ctrlKey && !e.metaKey) {
        if (store.selectedClipIds.length) {
          e.preventDefault()
          store.splitClipAt(store.selectedClipIds[0], currentTime)
        }
      } else if (e.key === "Delete" || e.key === "Backspace") {
        if (store.selectedClipIds.length) {
          e.preventDefault()
          store.deleteClips(store.selectedClipIds, false)
        }
      } else if (e.key === "ArrowLeft") {
        e.preventDefault()
        setCurrentTime((t) => Math.max(0, t - 1 / (project.frameRate || 30)))
      } else if (e.key === "ArrowRight") {
        e.preventDefault()
        setCurrentTime((t) => Math.min(totalDuration, t + 1 / (project.frameRate || 30)))
      } else if (e.key === "Home") {
        e.preventDefault()
        setCurrentTime(0)
      } else if (e.key === "End") {
        e.preventDefault()
        setCurrentTime(totalDuration)
      }
    }
    window.addEventListener("keydown", onKeyDown)
    return () => window.removeEventListener("keydown", onKeyDown)
  }, [store, currentTime, project.frameRate, totalDuration])

  const [draft, setDraft] = React.useState(() => {
    try {
      const saved = JSON.parse(localStorage.getItem("openclip_nle_autosave"))
      return Array.isArray(saved?.tracks) ? saved : null
    } catch { return null }
  })
  const [focus, setFocus] = React.useState("all")
  const primaryVideoAsset = (project.assets || []).find((a) => a.type === "video")

  return (
    <div className="space-y-3">
      <EditorTopToolbar
        project={project}
        onChangeName={(name) => store.commit((p) => ({ ...p, name }))}
        onChangeAspectRatio={(aspectRatio) => store.commit((p) => ({ ...p, aspectRatio }))}
        previewQuality={previewQuality}
        onChangePreviewQuality={setPreviewQuality}
        saveStatus={store.saveStatus}
        onSaveProject={store.saveProjectToServer}
        onLoadProject={store.loadProjectData}
        canUndo={store.canUndo}
        canRedo={store.canRedo}
        onUndo={store.undo}
        onRedo={store.redo}
        onOpenExport={() => setExportOpen(true)}
      />

      <div className="flex items-center gap-2 text-xs">
        {draft && store.saveStatus === "saved" && draft.id !== project.id &&
          <button className="text-[var(--color-accent)] max-w-48 truncate" onClick={() => {
            setIsPlaying(false); setCurrentTime(0); store.loadProjectData(draft); setDraft(null)
          }}>Resume {draft.name}</button>}
        <span className="text-[var(--color-muted)]">Workspace</span>
        {Object.entries({all:"Full studio", media:"Media & preview", inspect:"Preview & inspector", cut:"Preview & timeline"}).map(([key,label]) => (
          <button key={key} aria-pressed={focus===key} onClick={() => setFocus(key)}
            className="rounded-md px-3 py-1.5 hover:bg-[var(--color-surface)] aria-pressed:bg-[var(--color-card)] aria-pressed:text-[var(--color-accent)]">{label}</button>
        ))}
      </div>
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 items-stretch">
        <div className={["inspect","cut"].includes(focus) ? "hidden" : "lg:col-span-3"}>
          <EditorAssetPanel
            tracks={project.tracks}
            assets={project.assets}
            playheadSec={Number(currentTime.toFixed(2))}
            onAddAsset={store.addAsset}
            onUploadMedia={(asset) => {
              if (asset.stream_url) {
                store.addAsset({ ...asset, src: asset.stream_url })
              }
            }}
            onAddClipToTimeline={store.addClip}
          />
        </div>

        <div className={focus==="all" ? "lg:col-span-6" : focus==="cut" ? "lg:col-span-12" : "lg:col-span-9"}>
          <EditorPreviewCanvas
            project={project}
            totalDuration={totalDuration}
            currentTime={currentTime}
            isPlaying={isPlaying}
            playbackRate={playbackRate}
            previewQuality={previewQuality}
            selectedClipIds={store.selectedClipIds}
            onTogglePlay={() => setIsPlaying((p) => !p)}
            onSeek={(t) => setCurrentTime(Math.max(0, Math.min(totalDuration, t)))}
            onChangePlaybackRate={setPlaybackRate}
            onSelectClip={(id) => store.setSelectedClipIds([id])}
            onUpdateClip={store.updateClip}
          />
        </div>

        <div className={["media","cut"].includes(focus) ? "hidden" : "lg:col-span-3"}>
          <EditorInspector
            project={project}
            selectedClipIds={store.selectedClipIds}
            currentTime={currentTime}
            onUpdateClip={store.updateClip}
            onDeleteSelected={() => store.deleteClips(store.selectedClipIds, false)}
          />
        </div>
      </div>

      {/* Multi-Track NLE Timeline + Energy Timeline */}
      <EditorTimeline
        project={project}
        totalDuration={totalDuration}
        currentTime={currentTime}
        selectedClipIds={store.selectedClipIds}
        onSelectClips={store.setSelectedClipIds}
        onSeek={(t) => setCurrentTime(Math.max(0, Math.min(totalDuration, t)))}
        onSplitAtPlayhead={() => {
          if (store.selectedClipIds.length) store.splitClipAt(store.selectedClipIds[0], currentTime)
        }}
        onDeleteSelected={() => store.deleteClips(store.selectedClipIds, false)}
        onRippleDelete={() => store.deleteClips(store.selectedClipIds, true)}
        onDuplicateSelected={() => store.duplicateClips(store.selectedClipIds)}
        onCopySelected={() => store.copyClips(store.selectedClipIds)}
        onPasteAtPlayhead={() => store.pasteClips(currentTime)}
        onUpdateClip={store.updateClip}
        onMoveClipToTrack={store.moveClipToTrack}
        onToggleTrackProp={store.toggleTrackProp}
        showEnergyTimeline={showEnergyTimeline}
        onToggleEnergyTimeline={onToggleEnergyTimeline}
        primaryVideoPath={primaryVideoAsset?.path || initialVideoPath}
      />

      <EditorExportModal open={exportOpen} onOpenChange={setExportOpen} project={project} />
    </div>
  )
}
