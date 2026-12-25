import * as React from "react"

export const DEFAULT_TRACKS = [
  { id: "V2", type: "video", name: "V2 Overlay", muted: false, locked: false, visible: true, solo: false, height: 48, clips: [] },
  { id: "V1", type: "video", name: "V1 Main", muted: false, locked: false, visible: true, solo: false, height: 54, clips: [] },
  { id: "T2", type: "text", name: "T2 Titles", muted: false, locked: false, visible: true, solo: false, height: 40, clips: [] },
  { id: "T1", type: "text", name: "T1 Captions", muted: false, locked: false, visible: true, solo: false, height: 40, clips: [] },
  { id: "E1", type: "effect", name: "E1 VFX / Trans", muted: false, locked: false, visible: true, solo: false, height: 38, clips: [] },
  { id: "A2", type: "audio", name: "A2 OST / Music", muted: false, locked: false, visible: true, solo: false, height: 42, clips: [] },
  { id: "A3", type: "audio", name: "A3 SFX", muted: false, locked: false, visible: true, solo: false, height: 40, clips: [] },
]

export function createInitialProject(overrides = {}) {
  return {
    id: `nle_${Date.now()}`,
    name: "Untitled Edit",
    aspectRatio: "9:16",
    frameRate: 30,
    resolution: { width: 1080, height: 1920 },
    tracks: DEFAULT_TRACKS.map((t) => ({ ...t, clips: [] })),
    assets: [],
    ...overrides,
  }
}

function easeValue(p, easing = "linear") {
  const t = Math.max(0, Math.min(1, p))
  if (easing === "ease_in") return t * t
  if (easing === "ease_out") return 1 - (1 - t) * (1 - t)
  if (easing === "ease_in_out") return 0.5 * (1 - Math.cos(Math.PI * t))
  return t
}

/** Evaluate interpolated keyframe properties for a clip at `relTime` (seconds from clip start). */
export function evaluateClipKeyframes(clip, relTime) {
  const base = {
    xPct: clip.xPct ?? 50,
    yPct: clip.yPct ?? 50,
    scale: clip.scale ?? 1,
    rotation: clip.rotation ?? 0,
    opacity: clip.opacity ?? 1,
    volume: clip.volume ?? 1,
  }
  const kfs = clip.keyframes || []
  if (!kfs.length) return base

  const props = ["xPct", "yPct", "scale", "rotation", "opacity", "volume"]
  for (const prop of props) {
    const list = kfs.filter((k) => k.property === prop).sort((a, b) => a.time - b.time)
    if (!list.length) continue
    if (relTime <= list[0].time) {
      base[prop] = list[0].value
    } else if (relTime >= list[list.length - 1].time) {
      base[prop] = list[list.length - 1].value
    } else {
      for (let i = 0; i < list.length - 1; i++) {
        const k0 = list[i]
        const k1 = list[i + 1]
        if (relTime >= k0.time && relTime <= k1.time) {
          const span = Math.max(0.001, k1.time - k0.time)
          const p = easeValue((relTime - k0.time) / span, k1.easing || "linear")
          base[prop] = k0.value + (k1.value - k0.value) * p
          break
        }
      }
    }
  }
  return base
}

export function computeProjectDuration(project) {
  let maxT = 10
  for (const tr of project.tracks || []) {
    for (const cl of tr.clips || []) {
      const end = Number(cl.timelineStart || 0) + Number(cl.duration || 0)
      if (end > maxT) maxT = end
    }
  }
  return Number(maxT.toFixed(2))
}

export function useNleStore(initialProject) {
  const [history, setHistory] = React.useState(() => ({
    past: [],
    present: initialProject || createInitialProject(),
    future: [],
  }))
  const [selectedClipIds, setSelectedClipIds] = React.useState([])
  const [clipboard, setClipboard] = React.useState([])
  const [saveStatus, setSaveStatus] = React.useState("saved") // saved | saving | unsaved | failed

  const project = history.present
  const canUndo = history.past.length > 0
  const canRedo = history.future.length > 0

  const commit = React.useCallback((updater, recordHistory = true) => {
    setHistory((prev) => {
      const next = typeof updater === "function" ? updater(prev.present) : updater
      if (next === prev.present) return prev
      if (!recordHistory) return { ...prev, present: next }
      return {
        past: [...prev.past.slice(-49), prev.present],
        present: next,
        future: [],
      }
    })
    setSaveStatus("unsaved")
  }, [])

  const undo = React.useCallback(() => {
    setHistory((prev) => {
      if (!prev.past.length) return prev
      const previous = prev.past[prev.past.length - 1]
      return {
        past: prev.past.slice(0, -1),
        present: previous,
        future: [prev.present, ...prev.future],
      }
    })
    setSaveStatus("unsaved")
  }, [])

  const redo = React.useCallback(() => {
    setHistory((prev) => {
      if (!prev.future.length) return prev
      const next = prev.future[0]
      return {
        past: [...prev.past, prev.present],
        present: next,
        future: prev.future.slice(1),
      }
    })
    setSaveStatus("unsaved")
  }, [])

  const addAsset = React.useCallback((asset) => {
    commit((p) => {
      if (p.assets.some((a) => a.id === asset.id || (asset.path && a.path === asset.path))) return p
      return { ...p, assets: [...p.assets, asset] }
    }, false)
  }, [commit])

  const addClip = React.useCallback((trackId, clip) => {
    const newClip = {
      id: clip.id || `clip_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      timelineStart: 0,
      sourceStart: 0,
      sourceEnd: clip.duration || 5,
      duration: 5,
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
      ...clip,
    }
    commit((p) => ({
      ...p,
      tracks: p.tracks.map((t) => (t.id === trackId ? { ...t, clips: [...t.clips, newClip] } : t)),
    }))
    setSelectedClipIds([newClip.id])
    return newClip.id
  }, [commit])

  const updateClip = React.useCallback((clipId, patch, recordHistory = true) => {
    commit(
      (p) => ({
        ...p,
        tracks: p.tracks.map((t) => ({
          ...t,
          clips: t.clips.map((c) => (c.id === clipId ? { ...c, ...patch } : c)),
        })),
      }),
      recordHistory
    )
  }, [commit])

  const moveClipToTrack = React.useCallback((clipId, targetTrackId, newTimelineStart) => {
    commit((p) => {
      let moving = null
      const stripped = p.tracks.map((t) => {
        const found = t.clips.find((c) => c.id === clipId)
        if (found) moving = found
        return { ...t, clips: t.clips.filter((c) => c.id !== clipId) }
      })
      if (!moving) return p
      const updated = { ...moving, timelineStart: Math.max(0, Number(newTimelineStart.toFixed(2))) }
      return {
        ...p,
        tracks: stripped.map((t) => (t.id === targetTrackId ? { ...t, clips: [...t.clips, updated] } : t)),
      }
    })
  }, [commit])

  const deleteClips = React.useCallback((ids = selectedClipIds, ripple = false) => {
    if (!ids.length) return
    const idSet = new Set(ids)
    commit((p) => ({
      ...p,
      tracks: p.tracks.map((t) => {
        if (!ripple) {
          return { ...t, clips: t.clips.filter((c) => !idSet.has(c.id)) }
        }
        const removed = t.clips.filter((c) => idSet.has(c.id))
        let remaining = t.clips.filter((c) => !idSet.has(c.id))
        for (const r of removed) {
          remaining = remaining.map((c) =>
            c.timelineStart > r.timelineStart
              ? { ...c, timelineStart: Math.max(0, Number((c.timelineStart - r.duration).toFixed(2))) }
              : c
          )
        }
        return { ...t, clips: remaining }
      }),
    }))
    setSelectedClipIds([])
  }, [commit, selectedClipIds])

  const splitClipAt = React.useCallback((clipId, playheadSec) => {
    commit((p) => ({
      ...p,
      tracks: p.tracks.map((t) => {
        const target = t.clips.find((c) => c.id === clipId)
        if (!target) return t
        const offset = playheadSec - target.timelineStart
        if (offset <= 0.15 || offset >= target.duration - 0.15) return t
        const left = {
          ...target,
          duration: Number(offset.toFixed(2)),
          sourceEnd: Number((target.sourceStart + offset * (target.speed || 1)).toFixed(2)),
        }
        const right = {
          ...target,
          id: `clip_${Date.now()}_split`,
          timelineStart: Number(playheadSec.toFixed(2)),
          sourceStart: left.sourceEnd,
          duration: Number((target.duration - offset).toFixed(2)),
        }
        return {
          ...t,
          clips: t.clips.flatMap((c) => (c.id === clipId ? [left, right] : [c])),
        }
      }),
    }))
  }, [commit])

  const duplicateClips = React.useCallback((ids = selectedClipIds) => {
    if (!ids.length) return
    const idSet = new Set(ids)
    commit((p) => ({
      ...p,
      tracks: p.tracks.map((t) => {
        const extras = t.clips
          .filter((c) => idSet.has(c.id))
          .map((c) => ({
            ...c,
            id: `clip_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
            timelineStart: Number((c.timelineStart + c.duration + 0.1).toFixed(2)),
          }))
        return extras.length ? { ...t, clips: [...t.clips, ...extras] } : t
      }),
    }))
  }, [commit, selectedClipIds])

  const copyClips = React.useCallback((ids = selectedClipIds) => {
    const idSet = new Set(ids)
    const copied = []
    for (const tr of project.tracks) {
      for (const cl of tr.clips) {
        if (idSet.has(cl.id)) copied.push({ trackId: tr.id, clip: { ...cl } })
      }
    }
    setClipboard(copied)
  }, [project.tracks, selectedClipIds])

  const pasteClips = React.useCallback((playheadSec = 0) => {
    if (!clipboard.length) return
    commit((p) => ({
      ...p,
      tracks: p.tracks.map((t) => {
        const toAdd = clipboard
          .filter((item) => item.trackId === t.id)
          .map((item, i) => ({
            ...item.clip,
            id: `clip_${Date.now()}_${i}`,
            timelineStart: Number((playheadSec + i * 0.2).toFixed(2)),
          }))
        return toAdd.length ? { ...t, clips: [...t.clips, ...toAdd] } : t
      }),
    }))
  }, [clipboard, commit])

  const toggleTrackProp = React.useCallback((trackId, prop) => {
    commit((p) => ({
      ...p,
      tracks: p.tracks.map((t) => (t.id === trackId ? { ...t, [prop]: !t[prop] } : t)),
    }))
  }, [commit])

  const saveProjectToServer = React.useCallback(async (overrideName) => {
    setSaveStatus("saving")
    try {
      const payload = {
        ...project,
        name: overrideName || project.name,
        duration: computeProjectDuration(project),
      }
      const res = await fetch("/api/custom-clips/nle/projects", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      })
      if (!res.ok) throw new Error("Save failed")
      localStorage.setItem("openclip_nle_autosave", JSON.stringify(payload))
      setSaveStatus("saved")
      return true
    } catch {
      setSaveStatus("failed")
      return false
    }
  }, [project])

  const loadProjectData = React.useCallback((loaded) => {
    if (!loaded || !Array.isArray(loaded.tracks)) return
    setHistory({ past: [], present: loaded, future: [] })
    setSelectedClipIds([])
    setSaveStatus("saved")
  }, [])

  // Flush the latest draft when changing workspaces or closing the window.
  const latest = React.useRef()
  React.useEffect(() => { latest.current = {project, saveStatus} }, [project, saveStatus])
  React.useEffect(() => {
    const flush = () => {
      if (!latest.current || latest.current.saveStatus === "saved") return
      try { localStorage.setItem("openclip_nle_autosave", JSON.stringify(latest.current.project)) } catch {}
    }
    window.addEventListener("pagehide", flush)
    return () => { window.removeEventListener("pagehide", flush); flush() }
  }, [])

  React.useEffect(() => {
    if (saveStatus !== "unsaved") return
    const timer = setTimeout(() => {
      try {
        localStorage.setItem("openclip_nle_autosave", JSON.stringify(project))
      } catch {
        /* ignore */
      }
    }, 1500)
    return () => clearTimeout(timer)
  }, [project, saveStatus])

  return {
    project,
    commit,
    undo,
    redo,
    canUndo,
    canRedo,
    selectedClipIds,
    setSelectedClipIds,
    saveStatus,
    addAsset,
    addClip,
    updateClip,
    moveClipToTrack,
    deleteClips,
    splitClipAt,
    duplicateClips,
    copyClips,
    pasteClips,
    toggleTrackProp,
    saveProjectToServer,
    loadProjectData,
  }
}
