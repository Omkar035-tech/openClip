import * as React from "react"
import { Activity } from "lucide-react"

function formatTimestamp(sec) {
  const s = Math.max(0, Number(sec) || 0)
  const mins = Math.floor(s / 60)
  const rem = (s % 60).toFixed(1).padStart(4, "0")
  return `${String(mins).padStart(2, "0")}:${rem}`
}

export function classifyEnergy(score) {
  if (score >= 66) return { label: "Hype", color: "#f97316", badgeClass: "bg-orange-500/20 text-orange-400 border-orange-500/40" }
  if (score >= 31) return { label: "Normal", color: "#8b5cf6", badgeClass: "bg-violet-500/20 text-violet-400 border-violet-500/40" }
  return { label: "Idle", color: "#64748b", badgeClass: "bg-slate-500/20 text-slate-400 border-slate-500/40" }
}

/** Generate smooth deterministic sample/mock energy data when real audio analysis is unavailable. */
function buildMockEnergyPoints(durationSec, count = 140) {
  const dur = Math.max(10, Number(durationSec) || 60)
  const pts = []
  for (let i = 0; i < count; i++) {
    const p = i / Math.max(1, count - 1)
    const raw =
      42 +
      24 * Math.sin(p * Math.PI * 5.2) +
      18 * Math.cos(p * Math.PI * 11.7 + 0.8) +
      14 * Math.sin(p * Math.PI * 2.3 - 0.5)
    const score = Math.round(Math.max(4, Math.min(98, raw)))
    pts.push({
      t: Number((p * dur).toFixed(2)),
      score,
      label: classifyEnergy(score).label,
    })
  }
  return pts
}

/** Convert (x, y) points into a smooth Catmull-Rom cubic Bezier SVG path. */
function buildSmoothSvgPath(coords) {
  if (!coords || coords.length === 0) return ""
  if (coords.length === 1) return `M ${coords[0].x} ${coords[0].y}`

  let d = `M ${coords[0].x.toFixed(2)} ${coords[0].y.toFixed(2)}`
  for (let i = 0; i < coords.length - 1; i++) {
    const p0 = coords[Math.max(0, i - 1)]
    const p1 = coords[i]
    const p2 = coords[i + 1]
    const p3 = coords[Math.min(coords.length - 1, i + 2)]

    const cp1x = p1.x + (p2.x - p0.x) / 6
    const cp1y = p1.y + (p2.y - p0.y) / 6
    const cp2x = p2.x - (p3.x - p1.x) / 6
    const cp2y = p2.y - (p3.y - p1.y) / 6

    d += ` C ${cp1x.toFixed(2)} ${cp1y.toFixed(2)}, ${cp2x.toFixed(2)} ${cp2y.toFixed(2)}, ${p2.x.toFixed(2)} ${p2.y.toFixed(2)}`
  }
  return d
}

export function EnergyTimelineGraph({
  videoPath,
  duration = 0,
  currentTime = 0,
  selStart = 0,
  selEnd = 0,
  onSeek,
}) {
  const containerRef = React.useRef(null)
  const [points, setPoints] = React.useState([])
  const [dataSource, setDataSource] = React.useState("sample")
  const [loading, setLoading] = React.useState(false)
  const [hoverInfo, setHoverInfo] = React.useState(null) // { xPct, t, score, label, color, badgeClass }

  const totalDur = Math.max(1, Number(duration) || 0)

  React.useEffect(() => {
    let active = true
    if (!videoPath || totalDur <= 1) {
      setPoints(buildMockEnergyPoints(totalDur))
      setDataSource("sample")
      return
    }

    setLoading(true)
    fetch("/api/custom-clips/energy-timeline", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ video_path: videoPath, num_points: 180 }),
    })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!active) return
        if (data && Array.isArray(data.points) && data.points.length >= 10) {
          setPoints(data.points)
          setDataSource(data.source || "audio_rms")
        } else {
          setPoints(buildMockEnergyPoints(totalDur))
          setDataSource("sample")
        }
      })
      .catch(() => {
        if (!active) return
        setPoints(buildMockEnergyPoints(totalDur))
        setDataSource("sample")
      })
      .finally(() => {
        if (active) setLoading(false)
      })

    return () => {
      active = false
    }
  }, [videoPath, totalDur])

  const W = 1000
  const H = 100
  const PAD_Y = 6

  const coords = React.useMemo(() => {
    if (!points.length) return []
    return points.map((pt, idx) => {
      const x = (idx / Math.max(1, points.length - 1)) * W
      const normY = Math.max(0, Math.min(100, Number(pt.score) || 0)) / 100
      const y = H - PAD_Y - normY * (H - PAD_Y * 2)
      return { x, y, t: pt.t, score: pt.score }
    })
  }, [points])

  const linePath = React.useMemo(() => buildSmoothSvgPath(coords), [coords])
  const areaPath = React.useMemo(() => {
    if (!linePath || coords.length === 0) return ""
    return `${linePath} L ${coords[coords.length - 1].x.toFixed(2)} ${H} L ${coords[0].x.toFixed(2)} ${H} Z`
  }, [linePath, coords])

  const playheadPct = Math.max(0, Math.min(100, (currentTime / totalDur) * 100))
  const startPct = Math.max(0, Math.min(100, (selStart / totalDur) * 100))
  const endPct = Math.max(0, Math.min(100, (selEnd / totalDur) * 100))

  // Active energy at current playhead
  const activePoint = React.useMemo(() => {
    if (!points.length) return null
    const idx = Math.min(points.length - 1, Math.max(0, Math.round((playheadPct / 100) * (points.length - 1))))
    return points[idx]
  }, [points, playheadPct])

  const activeY = React.useMemo(() => {
    if (!activePoint) return H / 2
    return H - PAD_Y - (Math.max(0, Math.min(100, activePoint.score)) / 100) * (H - PAD_Y * 2)
  }, [activePoint])

  const handlePointer = (clientX, shouldSeek = false) => {
    const el = containerRef.current
    if (!el || !points.length) return
    const rect = el.getBoundingClientRect()
    const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / Math.max(1, rect.width)))
    const t = ratio * totalDur
    const idx = Math.min(points.length - 1, Math.max(0, Math.round(ratio * (points.length - 1))))
    const pt = points[idx]
    const cls = classifyEnergy(pt.score)
    setHoverInfo({
      xPct: ratio * 100,
      t,
      score: pt.score,
      ...cls,
    })
    if (shouldSeek && onSeek) {
      onSeek(t)
    }
  }

  return (
    <div className="rounded-lg border border-[var(--color-line)] bg-[var(--color-surface)] p-2 space-y-1.5">
      {/* Compact Header & Legend */}
      <div className="flex flex-wrap items-center justify-between gap-2 text-[10px]">
        <div className="flex items-center gap-1.5">
          <Activity className="w-3 h-3 text-[var(--color-accent)]" />
          <span className="font-bold uppercase tracking-wider text-[var(--color-text)]">
            Voice Energy Timeline
          </span>
          {loading && <span className="text-[9px] text-[var(--color-muted)] animate-pulse">Analyzing audio...</span>}
          {!loading && (
            <span className="text-[9px] text-[var(--color-muted)]">
              ({dataSource === "audio_rms" ? "Audio RMS" : "Sample Curve"})
            </span>
          )}
        </div>
        <div className="flex items-center gap-2.5 text-[9px] font-semibold">
          <span className="flex items-center gap-1 text-orange-400">
            <span className="w-2 h-2 rounded-full bg-orange-500" /> Hype (66–100)
          </span>
          <span className="flex items-center gap-1 text-violet-400">
            <span className="w-2 h-2 rounded-full bg-violet-500" /> Normal (31–65)
          </span>
          <span className="flex items-center gap-1 text-slate-400">
            <span className="w-2 h-2 rounded-full bg-slate-500" /> Idle (0–30)
          </span>
        </div>
      </div>

      {/* Interactive SVG Energy Curve */}
      <div
        ref={containerRef}
        onPointerMove={(e) => handlePointer(e.clientX, false)}
        onPointerLeave={() => setHoverInfo(null)}
        onPointerDown={(e) => handlePointer(e.clientX, true)}
        className="relative h-20 w-full rounded-md bg-[var(--color-card)] border border-[var(--color-line)] cursor-pointer select-none overflow-hidden"
      >
        {/* Selected Clip Region Highlight */}
        <div
          className="absolute top-0 bottom-0 bg-[var(--color-accent)]/10 border-x border-[var(--color-accent)]/40 pointer-events-none"
          style={{ left: `${startPct}%`, width: `${Math.max(0, endPct - startPct)}%` }}
        />

        <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" className="w-full h-full block">
          <defs>
            {/* Vertical gradient mapped to 0-100 thresholds (top=100 Hype, mid=Normal, bottom=0 Idle) */}
            <linearGradient id="energyStrokeGrad" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#ef4444" />
              <stop offset="34%" stopColor="#f97316" />
              <stop offset="36%" stopColor="#8b5cf6" />
              <stop offset="68%" stopColor="#7c3aed" />
              <stop offset="70%" stopColor="#3b82f6" />
              <stop offset="100%" stopColor="#64748b" />
            </linearGradient>
            <linearGradient id="energyFillGrad" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#ef4444" stopOpacity="0.42" />
              <stop offset="34%" stopColor="#f97316" stopOpacity="0.28" />
              <stop offset="52%" stopColor="#8b5cf6" stopOpacity="0.22" />
              <stop offset="72%" stopColor="#3b82f6" stopOpacity="0.14" />
              <stop offset="100%" stopColor="#64748b" stopOpacity="0.04" />
            </linearGradient>
          </defs>

          {/* Threshold guide lines (66 & 31) */}
          <line x1="0" y1={H * 0.34} x2={W} y2={H * 0.34} stroke="currentColor" strokeOpacity="0.12" strokeDasharray="4 4" />
          <line x1="0" y1={H * 0.69} x2={W} y2={H * 0.69} stroke="currentColor" strokeOpacity="0.12" strokeDasharray="4 4" />

          {areaPath && <path d={areaPath} fill="url(#energyFillGrad)" />}
          {linePath && (
            <path
              d={linePath}
              fill="none"
              stroke="url(#energyStrokeGrad)"
              strokeWidth="2.5"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          )}

          {/* Active Playhead Dot */}
          {activePoint && (
            <circle
              cx={(playheadPct / 100) * W}
              cy={activeY}
              r="4.5"
              fill={classifyEnergy(activePoint.score).color}
              stroke="#ffffff"
              strokeWidth="1.5"
            />
          )}
        </svg>

        {/* Playhead Line */}
        <div
          className="absolute top-0 bottom-0 w-0.5 bg-white/90 pointer-events-none"
          style={{ left: `${playheadPct}%` }}
        />

        {/* Hover Line & Tooltip */}
        {hoverInfo && (
          <>
            <div
              className="absolute top-0 bottom-0 w-px bg-[var(--color-muted)]/60 pointer-events-none"
              style={{ left: `${hoverInfo.xPct}%` }}
            />
            <div
              className="absolute top-1.5 z-30 pointer-events-none px-2 py-1 rounded-md bg-[var(--color-card)]/95 border border-[var(--color-line)] shadow-lg text-[10px] whitespace-nowrap flex items-center gap-1.5"
              style={{
                left: `${Math.min(78, Math.max(2, hoverInfo.xPct))}%`,
                transform: hoverInfo.xPct > 70 ? "translateX(-85%)" : "translateX(6px)",
              }}
            >
              <span className="font-mono font-bold text-[var(--color-text)]">
                {formatTimestamp(hoverInfo.t)}
              </span>
              <span className="text-[var(--color-muted)]">·</span>
              <span className="font-mono font-bold">{hoverInfo.score}/100</span>
              <span className={`px-1.5 py-0.2 rounded border text-[9px] font-bold ${hoverInfo.badgeClass}`}>
                {hoverInfo.label}
              </span>
            </div>
          </>
        )}
      </div>
    </div>
  )
}
