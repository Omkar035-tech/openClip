import * as React from "react"
import {
  Undo2,
  Redo2,
  Save,
  FolderOpen,
  Download,
  CheckCircle2,
  AlertCircle,
  Loader2,
  Trash2,
} from "lucide-react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Popover, PopoverTrigger, PopoverContent } from "@/components/ui/popover"

export function EditorTopToolbar({
  project,
  onChangeName,
  onChangeAspectRatio,
  previewQuality,
  onChangePreviewQuality,
  saveStatus,
  onSaveProject,
  onLoadProject,
  canUndo,
  canRedo,
  onUndo,
  onRedo,
  onOpenExport,
}) {
  const [projectsOpen, setProjectsOpen] = React.useState(false)
  const [savedProjects, setSavedProjects] = React.useState([])
  const [loadingList, setLoadingList] = React.useState(false)

  const fetchProjects = async () => {
    setLoadingList(true)
    try {
      const res = await fetch("/api/custom-clips/nle/projects")
      if (res.ok) {
        const data = await res.json()
        setSavedProjects(data.projects || [])
      }
    } catch {
      /* ignore */
    } finally {
      setLoadingList(false)
    }
  }

  const handleOpenProjects = (open) => {
    setProjectsOpen(open)
    if (open) fetchProjects()
  }

  const handleSelectProject = async (id) => {
    try {
      const res = await fetch(`/api/custom-clips/nle/projects/${encodeURIComponent(id)}`)
      if (res.ok) {
        const data = await res.json()
        onLoadProject?.(data)
        setProjectsOpen(false)
      }
    } catch {
      /* ignore */
    }
  }

  const handleDeleteProject = async (id, e) => {
    e.stopPropagation()
    try {
      await fetch(`/api/custom-clips/nle/projects/${encodeURIComponent(id)}`, { method: "DELETE" })
      setSavedProjects((prev) => prev.filter((p) => p.id !== id))
    } catch {
      /* ignore */
    }
  }

  return (
    <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-xl bg-[var(--color-card)] border border-[var(--color-line)]">
      {/* Left: Project Name + Save Status */}
      <div className="flex items-center gap-2 min-w-0">
        <Input
          value={project.name || "Untitled Edit"}
          onChange={(e) => onChangeName(e.target.value)}
          className="h-7 w-44 text-xs font-semibold bg-[var(--color-surface)]"
          aria-label="Project Name"
        />

        <span className="text-[10px] flex items-center gap-1 px-2 py-0.5 rounded-full border border-[var(--color-line)] bg-[var(--color-surface)] shrink-0">
          {saveStatus === "saving" && (
            <>
              <Loader2 className="w-3 h-3 animate-spin text-amber-400" />
              <span className="text-amber-300">Saving...</span>
            </>
          )}
          {saveStatus === "saved" && (
            <>
              <CheckCircle2 className="w-3 h-3 text-emerald-400" />
              <span className="text-emerald-300">Saved</span>
            </>
          )}
          {saveStatus === "unsaved" && (
            <>
              <span className="w-2 h-2 rounded-full bg-amber-400" />
              <span className="text-[var(--color-muted)]">Unsaved changes</span>
            </>
          )}
          {saveStatus === "failed" && (
            <>
              <AlertCircle className="w-3 h-3 text-rose-400" />
              <span className="text-rose-400">Save failed</span>
            </>
          )}
        </span>
      </div>

      {/* Center: Undo / Redo / Aspect Ratio / Preview Quality */}
      <div className="flex items-center gap-1.5">
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={!canUndo}
          onClick={onUndo}
          title="Undo (Ctrl+Z)"
          className="h-7 px-2 text-xs"
        >
          <Undo2 className="w-3.5 h-3.5" />
        </Button>
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={!canRedo}
          onClick={onRedo}
          title="Redo (Ctrl+Shift+Z)"
          className="h-7 px-2 text-xs"
        >
          <Redo2 className="w-3.5 h-3.5" />
        </Button>

        <select
          value={project.aspectRatio || "9:16"}
          onChange={(e) => onChangeAspectRatio(e.target.value)}
          className="h-7 rounded-md border border-[var(--color-line)] bg-[var(--color-surface)] px-2 text-xs font-semibold"
          title="Canvas Aspect Ratio"
        >
          <option value="9:16">9:16 Vertical</option>
          <option value="4:5">4:5 Portrait</option>
          <option value="2:3">2:3 Social</option>
          <option value="1:1">1:1 Square</option>
          <option value="16:9">16:9 Landscape</option>
        </select>

        <select
          value={previewQuality}
          onChange={(e) => onChangePreviewQuality(e.target.value)}
          className="h-7 rounded-md border border-[var(--color-line)] bg-[var(--color-surface)] px-2 text-xs"
          title="Preview Quality"
        >
          <option value="full">Full Preview</option>
          <option value="half">1/2 Fast</option>
        </select>
      </div>

      {/* Right: Save / Projects / Export */}
      <div className="flex items-center gap-1.5">
        <Popover open={projectsOpen} onOpenChange={handleOpenProjects}>
          <PopoverTrigger asChild>
            <Button type="button" size="sm" variant="outline" className="h-7 px-2.5 text-xs">
              <FolderOpen className="w-3.5 h-3.5 mr-1" />
              Projects
            </Button>
          </PopoverTrigger>
          <PopoverContent className="w-72 p-2 bg-[var(--color-card)] border border-[var(--color-line)] space-y-1.5" align="end">
            <div className="text-[10px] font-bold uppercase tracking-wider text-[var(--color-muted)] px-1">
              Saved NLE Projects
            </div>
            {loadingList ? (
              <div className="text-xs text-[var(--color-muted)] p-2">Loading...</div>
            ) : savedProjects.length === 0 ? (
              <div className="text-xs text-[var(--color-muted)] p-2">No saved projects yet.</div>
            ) : (
              <div className="max-h-56 overflow-y-auto space-y-1">
                {savedProjects.map((sp) => (
                  <div
                    key={sp.id}
                    onClick={() => handleSelectProject(sp.id)}
                    className="flex items-center justify-between px-2 py-1.5 rounded-lg hover:bg-[var(--color-surface)] cursor-pointer text-xs"
                  >
                    <div className="min-w-0">
                      <div className="font-semibold truncate">{sp.name}</div>
                      <div className="text-[10px] text-[var(--color-muted)]">{sp.aspectRatio} · {sp.duration || 0}s</div>
                    </div>
                    <button
                      type="button"
                      onClick={(e) => handleDeleteProject(sp.id, e)}
                      className="text-rose-400 hover:text-rose-300 p-1"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </PopoverContent>
        </Popover>

        <Button type="button" size="sm" variant="secondary" onClick={() => onSaveProject()} className="h-7 px-2.5 text-xs">
          <Save className="w-3.5 h-3.5 mr-1" />
          Save
        </Button>

        <Button type="button" size="sm" onClick={onOpenExport} className="h-7 px-3 text-xs font-semibold">
          <Download className="w-3.5 h-3.5 mr-1" />
          Export
        </Button>
      </div>
    </div>
  )
}
