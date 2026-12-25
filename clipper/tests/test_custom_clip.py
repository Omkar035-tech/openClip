"""Unit and route tests for the Custom Clipper module."""

import json
import sys
from pathlib import Path

from fastapi.testclient import TestClient

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "src"))

from clipper.custom_clip import (
    apply_render_config,
    build_custom_clip_meta,
    find_next_clip_index,
    parse_clip_index,
)
from clipper.server import app


def test_build_custom_clip_meta_slices_words_and_sets_defaults():
    words = [
        {"word": "hello", "start": 1.0, "end": 1.5},
        {"word": "world", "start": 5.0, "end": 5.6},
        {"word": "here", "start": 12.0, "end": 12.4},
        {"word": "later", "start": 25.0, "end": 25.5},
    ]
    meta = build_custom_clip_meta(
        {"start": 4.5, "end": 15.0, "title": "My Hook"},
        display_idx=1,
        all_transcript_words=words,
        default_margin_sec=0.0,
        selected_track_id="track_1",
    )
    assert meta["start"] == 4.5
    assert meta["end"] == 15.0
    assert meta["duration"] == 10.5
    assert meta["suggested_title"] == "My Hook"
    assert meta["text"] == "world here"
    assert len(meta["words"]) == 2
    assert meta["custom_track_id"] == "track_1"


def test_find_next_clip_index_and_parse(tmp_path):
    assert find_next_clip_index(tmp_path) == 1
    (tmp_path / "short_01_manifest.json").write_text("{}", encoding="utf-8")
    (tmp_path / "short_04_manifest.json").write_text("{}", encoding="utf-8")
    assert find_next_clip_index(tmp_path) == 5
    assert parse_clip_index("short_02") == 2
    assert parse_clip_index("invalid") is None


def test_apply_render_config_preserves_streamer_and_captions():
    cfg = apply_render_config(
        {},
        {
            "aspect_ratio": "9:16",
            "streamer_layout_enabled": True,
            "cam_placement": "bottom",
            "manual_cam_box": [1, 2, 3, 4],
            "font_file": "Anton-Regular.ttf",
            "include_captions": False,
        },
    )
    assert cfg["clip"]["layout"] == "streamer_split"
    assert cfg["clip"]["cam_placement"] == "bottom"
    assert cfg["clip"]["manual_cam_box"] == [1, 2, 3, 4]
    assert cfg["captions"]["enabled"] is False
    assert cfg["captions"]["font_file"] == "Anton-Regular.ttf"


def test_custom_clip_routes_mounted_and_validated():
    client = TestClient(app)

    status_resp = client.get("/api/custom-clips/status")
    assert status_resp.status_code == 200
    assert "status" in status_resp.json()

    bad_resp = client.post("/api/custom-clips/render", json={"video_path": "x.mp4", "segments": []})
    assert bad_resp.status_code == 400

    bad_range = client.post(
        "/api/custom-clips/render",
        json={"video_path": "x.mp4", "segments": [{"start": 10, "end": 5}]},
    )
    assert bad_range.status_code == 400



def test_nle_project_persistence_and_routes(tmp_path):
    from clipper.custom_nle_export import (
        delete_nle_project,
        list_nle_projects,
        load_nle_project,
        save_nle_project,
    )

    sample = {
        "id": "test_proj_1",
        "name": "Test NLE Project",
        "aspectRatio": "9:16",
        "duration": 12.5,
        "tracks": [],
        "assets": [],
    }
    meta = save_nle_project(tmp_path, sample)
    assert meta["id"] == "test_proj_1"
    listed = list_nle_projects(tmp_path)
    assert any(p["id"] == "test_proj_1" for p in listed)
    loaded = load_nle_project(tmp_path, "test_proj_1")
    assert loaded is not None and loaded["name"] == "Test NLE Project"
    assert delete_nle_project(tmp_path, "test_proj_1") is True
    assert load_nle_project(tmp_path, "test_proj_1") is None

    client = TestClient(app)
    resp = client.get("/api/custom-clips/nle/projects")
    assert resp.status_code == 200
    assert "projects" in resp.json()


def test_nle_video_concatenation_and_energy_timeline(tmp_path):
    import subprocess
    import threading
    from clipper.custom_nle_export import run_nle_export_pipeline
    from clipper.sfx import ensure_sfx_library

    clip_a = tmp_path / "clip_a.mp4"
    clip_b = tmp_path / "clip_b.mp4"
    for p, color in [(clip_a, "blue"), (clip_b, "red")]:
        subprocess.run(
            [
                "ffmpeg", "-y",
                "-f", "lavfi", "-i", f"color=c={color}:s=320x240:d=1.5",
                "-f", "lavfi", "-i", "sine=frequency=440:duration=1.5",
                "-c:v", "libx264", "-pix_fmt", "yuv420p", "-c:a", "aac",
                str(p),
            ],
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
            check=True,
        )

    base_dir = Path(__file__).resolve().parent.parent
    ensure_sfx_library(base_dir)

    project = {
        "id": "concat_test",
        "name": "ConcatTest",
        "aspectRatio": "9:16",
        "frameRate": 24,
        "assets": [
            {"id": "a1", "name": "A", "type": "video", "path": str(clip_a)},
            {"id": "a2", "name": "B", "type": "video", "path": str(clip_b)},
            {"id": "sfx1", "name": "Whoosh", "type": "audio", "src": "/api/sfx/whoosh_fast.wav"},
        ],
        "tracks": [
            {
                "id": "V1",
                "type": "video",
                "visible": True,
                "muted": False,
                "clips": [
                    {"id": "c1", "assetId": "a1", "timelineStart": 0.0, "sourceStart": 0.0, "sourceEnd": 1.5, "duration": 1.5, "speed": 1.0, "volume": 1.0},
                    {"id": "c2", "assetId": "a2", "timelineStart": 1.5, "sourceStart": 0.0, "sourceEnd": 1.5, "duration": 1.5, "speed": 1.0, "volume": 1.0},
                ],
            },
            {
                "id": "T1",
                "type": "text",
                "visible": True,
                "clips": [
                    {"id": "t1", "text": "CONCAT TEST", "timelineStart": 0.2, "duration": 1.0, "xPct": 50, "yPct": 50, "fontSize": 36, "color": "#FFFFFF", "strokeColor": "#000000"},
                ],
            },
            {
                "id": "A3",
                "type": "audio",
                "visible": True,
                "muted": False,
                "clips": [
                    {"id": "s1", "assetId": "sfx1", "timelineStart": 1.3, "sourceStart": 0.0, "duration": 0.6, "volume": 0.7},
                ],
            },
        ],
    }

    state = {"status": "processing", "stage": "", "progress": 0, "logs": []}
    cancel_ev = threading.Event()
    run_nle_export_pipeline(
        {"project": project, "export_settings": {"resolution": "720p", "fps": 24}},
        base_dir,
        state,
        cancel_ev,
        lambda _m: None,
    )
    assert state["status"] == "completed", f"Export failed: {state.get('error_message')}"
    out_path = Path(state["output_path"])
    assert out_path.exists() and out_path.stat().st_size > 1000

    # Verify concatenated duration (~3.0s)
    probe = subprocess.run(
        ["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", str(out_path)],
        stdout=subprocess.PIPE,
        text=True,
        check=True,
    )
    dur_val = float(probe.stdout.strip())
    assert 2.7 <= dur_val <= 3.3, f"Unexpected concatenated duration: {dur_val}"
    out_path.unlink(missing_ok=True)

    # Test energy-timeline endpoint on clip_a
    client = TestClient(app)
    en_resp = client.post("/api/custom-clips/energy-timeline", json={"video_path": str(clip_a), "num_points": 60})
    assert en_resp.status_code == 200
    en_data = en_resp.json()
    assert len(en_data["points"]) >= 10
    assert all(0 <= p["score"] <= 100 and p["label"] in ("Idle", "Normal", "Hype") for p in en_data["points"])
