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
