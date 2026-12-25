"""Exercise the extracted runtime without inheriting the development Python path."""
import os, sys, shutil, subprocess, re
from pathlib import Path

root = Path(sys.executable).parent.parent
os.chdir(root / "clipper")
os.environ["PATH"] = str(root / "runtime") + os.pathsep + os.environ["SystemRoot"] + r"\System32"
sys.path.insert(0, str(root / "clipper/src"))
from clipper.desktop import app
from fastapi.testclient import TestClient
import cv2, faster_whisper, librosa, torch
for tool in ("ffmpeg", "ffprobe"):
    assert Path(shutil.which(tool)).parent == root / "runtime"
    subprocess.run([tool, "-version"], check=True, stdout=subprocess.DEVNULL)
with TestClient(app) as client:
    page = client.get("/")
    assert page.status_code == 200
    assets = re.findall(r'"/assets/([^"]+)"', page.text)
    assert len(assets) >= 2
    for asset in assets:
        assert client.get("/assets/" + asset).status_code == 200
    for url in ("/api/custom-clips/nle/projects", "/api/long-form/projects", "/api/effects/catalog"):
        assert client.get(url).status_code == 200, url
print("Packaged media runtime, UI assets and project APIs passed")
