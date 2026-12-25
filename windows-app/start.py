import os, sys, traceback, ctypes
from pathlib import Path

root = Path(__file__).resolve().parent
os.chdir(root / "clipper")
sys.path.insert(0, str(root / "clipper" / "src"))
os.environ["PATH"] = str(root / "runtime") + os.pathsep + os.environ["PATH"]
sys.stdout = sys.stderr = open(root / "studio.log", "a", encoding="utf8", buffering=1)
try:
    from clipper.desktop import launch_desktop_app
    launch_desktop_app()
except Exception:
    traceback.print_exc()
    ctypes.windll.user32.MessageBoxW(0, f"Startup failed. Check WebView2 and {root / 'studio.log'}", "openClip Studio", 16)
    raise
