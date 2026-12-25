# openClip Studio for Windows x64

## Test a build

Choose one file in the build directory.

* Run openClipStudio.exe directly. A first run extracts about 4 GB into %LOCALAPPDATA%\openClipStudio\1.0. Keep the EXE to launch it again.
* Install openClipStudio.msi for the current user and launch openClip Studio from Start. The MSI installs the same EXE and uses the same data as the direct launch.

Use Windows 10/11 x64 with the Microsoft Edge WebView2 runtime and .NET Framework 4.8. Allow at least 10 GB free for setup plus space for your source copies, projects, model downloads, caches and renders. Both files are unsigned test builds. First launch can take several minutes. No separate Python, Node or FFmpeg installation is needed.

Open Custom Editor, choose Import in Media, select one or more videos, and click Add beside each file. By default clips append in order. Uncheck Append to track to place them at the playhead. Save named projects before switching workspaces. Resume opens the latest local draft. Quick Clip keeps the manual selection and batch queue.

The editor copies imports into the app workspace. Preserve the entire extracted directory when backing up projects. The MSI uninstall removes the launcher and Start shortcut, leaving runtime and user data in place. Avoid deleting the extracted directory while projects are still needed. Logs are in studio.log next to the runtime folder.

This build does not migrate the development checkout's .env, uploads, projects, database or model cache. Configure provider keys in Settings. First model use may need network access. The editor's existing export path concatenates visible video segments. Layered video, effects and timeline gaps may differ from preview.

## Build from source

Use PowerShell with the project's populated clipper/.venv (CPython 3.13 x64, pywebview, pytest and httpx), frontend/node_modules, FFmpeg and FFprobe on PATH. Run ./windows-app/build.ps1 from the repository root. It tests the backend, builds React, downloads the WiX SDK, compiles the host and creates the two files. Use a clean Windows virtual environment and review dependency and media redistribution licenses before public distribution. The build copies installed Python packages and the local music library. WiX has a 2 GB single-file limit, so recheck the payload when dependencies change.

After launching the EXE once, run both checks from the repository root.

~~~powershell
$python = "$env:LOCALAPPDATA/openClipStudio/1.0/runtime/python.exe"
& $python -I -B (Resolve-Path windows-app/smoke.py)
& $python -I -B (Resolve-Path windows-app/ui_smoke.py)
~~~

