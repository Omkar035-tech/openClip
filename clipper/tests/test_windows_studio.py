"""Desktop regressions using generated media, independent of user projects."""
from pathlib import Path
import subprocess

from fastapi.testclient import TestClient
from clipper import custom_clip_routes
from clipper.desktop import app


def test_editor_import_and_range(tmp_path, monkeypatch):
    monkeypatch.setattr(custom_clip_routes, "BASE_DIR", tmp_path)
    client = TestClient(app)
    video = tmp_path / "sample.mp4"
    subprocess.run(["ffmpeg", "-loglevel", "error", "-f", "lavfi", "-i",
                    "testsrc2=size=640x360:rate=24", "-t", "18", "-c:v",
                    "libx264", "-preset", "ultrafast", "-crf", "17", str(video)], check=True)
    assert video.stat().st_size > 3 * 1024 * 1024
    endpoint = "/api/custom-clips/nle/upload-media"
    assets = []
    for _ in range(2):
        with video.open("rb") as source:
            response = client.post(endpoint, files={"file": ("A & B #1.mp4", source, "video/mp4")})
        assert response.status_code == 200, response.text
        asset = response.json()
        assert asset["duration"] == 18
        assert Path(asset["path"]).stat().st_size == video.stat().st_size
        preview = client.get(asset["stream_url"], headers={"Range": "bytes=1024-2047"})
        assert preview.status_code == 206
        with video.open("rb") as source:
            source.seek(1024)
            assert preview.content == source.read(1024)
        assets.append(asset)
    assert assets[0]["id"] != assets[1]["id"]
    assert assets[0]["path"] != assets[1]["path"]
    assert client.post(endpoint, files={"file": ("bad.mp4", b"bad")}).status_code == 422
    assert not list(tmp_path.rglob("*.part"))
