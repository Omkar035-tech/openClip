import * as React from "react"
import { Download, Square, CheckCircle2, AlertCircle } from "lucide-react"
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Button } from "@/components/ui/button"
import { Progress } from "@/components/ui/progress"

export function EditorExportModal({ open, onOpenChange, project }) {
  const [resolution, setResolution] = React.useState("1080p")
  const [fps, setFps] = React.useState(30)
  const [exportState, setExportState] = React.useState({
    status: "idle",
    stage: "Ready to export",
    progress: 0,
    logs: [],
    output_url: null,
    error_message: null,
  })
  const pollRef = React.useRef(null)

  const stopPolling = () => {
    if (pollRef.current) {
      clearInterval(pollRef.current)
      pollRef.current = null
    }
  }

  React.useEffect(() => () => stopPolling(), [])

  const startPolling = () => {
    stopPolling()
    pollRef.current = setInterval(async () => {
      try {
        const res = await fetch("/api/custom-clips/nle/export-status")
        if (res.ok) {
          const data = await res.json()
          setExportState(data)
          if (["completed", "error", "cancelled"].includes(data.status)) {
            stopPolling()
          }
        }
      } catch {
        /* ignore */
      }
    }, 800)
  }

  const handleStartExport = async () => {
    try {
      const res = await fetch("/api/custom-clips/nle/export", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          project,
          export_settings: { resolution, fps, format: "mp4", codec: "h264" },
        }),
      })
      const data = await res.json()
      if (!res.ok) {
        setExportState((p) => ({ ...p, status: "error", error_message: data.detail || "Export failed" }))
        return
      }
      setExportState((p) => ({ ...p, status: "processing", progress: 5, stage: "Starting NLE export..." }))
      startPolling()
    } catch (err) {
      setExportState((p) => ({ ...p, status: "error", error_message: String(err) }))
    }
  }

  const handleCancel = async () => {
    await fetch("/api/custom-clips/nle/export-stop", { method: "POST" }).catch(() => {})
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md bg-[var(--color-card)] border border-[var(--color-line)]">
        <DialogHeader>
          <DialogTitle className="text-sm font-bold flex items-center gap-2">
            <Download className="w-4 h-4 text-[var(--color-accent)]" />
            Export NLE Composition ({project.aspectRatio})
          </DialogTitle>
        </DialogHeader>

        <div className="space-y-3 text-xs">
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="text-[10px] text-[var(--color-muted)] block mb-1">Resolution</label>
              <select
                value={resolution}
                onChange={(e) => setResolution(e.target.value)}
                disabled={exportState.status === "processing"}
                className="w-full h-8 rounded-md border border-[var(--color-line)] bg-[var(--color-surface)] px-2 text-xs"
              >
                <option value="720p">720p HD</option>
                <option value="1080p">1080p Full HD</option>
                <option value="4k">4K Ultra HD</option>
              </select>
            </div>
            <div>
              <label className="text-[10px] text-[var(--color-muted)] block mb-1">Frame Rate</label>
              <select
                value={fps}
                onChange={(e) => setFps(Number(e.target.value))}
                disabled={exportState.status === "processing"}
                className="w-full h-8 rounded-md border border-[var(--color-line)] bg-[var(--color-surface)] px-2 text-xs"
              >
                <option value={24}>24 fps</option>
                <option value={30}>30 fps</option>
                <option value={60}>60 fps</option>
              </select>
            </div>
          </div>

          {exportState.status !== "idle" && (
            <div className="p-2.5 rounded-lg bg-[var(--color-surface)] border border-[var(--color-line)] space-y-2">
              <div className="flex items-center justify-between text-[11px]">
                <span className="font-semibold truncate">{exportState.stage}</span>
                <span className="font-mono">{exportState.progress}%</span>
              </div>
              <Progress value={exportState.progress} />
              {exportState.status === "error" && (
                <div className="text-rose-400 flex items-center gap-1 text-[11px]">
                  <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                  <span>{exportState.error_message}</span>
                </div>
              )}
              {exportState.status === "completed" && exportState.output_url && (
                <div className="flex items-center justify-between pt-1">
                  <span className="text-emerald-400 flex items-center gap-1 font-semibold">
                    <CheckCircle2 className="w-3.5 h-3.5" /> Ready!
                  </span>
                  <a
                    href={exportState.output_url}
                    download
                    target="_blank"
                    rel="noreferrer"
                    className="px-2.5 py-1 rounded bg-[var(--color-accent)] text-black font-semibold text-[11px]"
                  >
                    Download MP4
                  </a>
                </div>
              )}
            </div>
          )}

          <div className="flex items-center justify-end gap-2 pt-1">
            {exportState.status === "processing" ? (
              <Button type="button" variant="destructive" size="sm" onClick={handleCancel}>
                <Square className="w-3 h-3 mr-1 fill-current" /> Cancel Export
              </Button>
            ) : (
              <Button type="button" size="sm" onClick={handleStartExport}>
                <Download className="w-3.5 h-3.5 mr-1" /> Render &amp; Concatenate MP4
              </Button>
            )}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  )
}
