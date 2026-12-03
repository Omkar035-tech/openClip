import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "src"))

from PIL import Image
from clipper.promos import PromoRenderer, PROMO_ASSETS_DIR


def _base_cfg(**overrides):
    cfg = {
        "enabled": True,
        "layout_style": "row",
        "font_file": "Montserrat-ExtraBold.ttf",
        "font_size": 24,
        "text_color": "#FFFFFF",
        "bg_enabled": True,
        "bg_color": "rgba(15,15,24,0.78)",
        "border_enabled": True,
        "border_color": "#A855F7",
        "border_width": 2,
        "border_radius": 16,
        "x_pct": 0.5,
        "y_pct": 0.12,
        "fade_in": "fade",
        "middle_anim": "float",
        "fade_out": "fade",
        "fade_in_sec": 0.6,
        "fade_out_sec": 0.6,
        "items": [
            {"id": "twitch", "platform": "twitch", "label": "Twitch", "username": "twitch.tv/ayo_its_yog", "enabled": True},
            {"id": "discord", "platform": "discord", "label": "Discord", "username": "discord.gg/5SJGzHkZt", "enabled": True},
            {"id": "instagram", "platform": "instagram", "label": "Instagram", "username": "instagram.com/ayo_yog.irl", "enabled": True},
            {"id": "tiktok", "platform": "tiktok", "label": "TikTok", "username": "tiktok.com/@ayo_its_yog", "enabled": True},
        ],
    }
    cfg.update(overrides)
    return cfg


def test_disabled_or_empty_returns_none():
    r_off = PromoRenderer(_base_cfg(enabled=False))
    assert not r_off.enabled
    assert r_off.render_strip(1080, 1920, 2.0, 10.0) is None

    r_empty = PromoRenderer(_base_cfg(items=[]))
    assert not r_empty.enabled
    assert r_empty.render_strip(1080, 1920, 2.0, 10.0) is None


def test_fade_in_middle_none_and_fade_out_combo():
    # Combo: fade_in=fade, middle_anim=none, fade_out=fade
    r = PromoRenderer(_base_cfg(fade_in="fade", middle_anim="none", fade_out="fade"))
    # At t=0.0 -> alpha ~ 0 -> None
    assert r.render_strip(1080, 1920, 0.0, 10.0) is None
    # At t=0.3 -> half alpha
    mid_in = r.render_strip(1080, 1920, 0.3, 10.0)
    assert mid_in is not None
    # At t=5.0 -> full opaque
    steady = r.render_strip(1080, 1920, 5.0, 10.0)
    assert steady is not None
    img, box = steady
    assert box[0] >= 0 and box[2] <= 1080
    assert box[1] >= 0 and box[3] <= 1920
    # At t=9.7 -> fading out
    fading = r.render_strip(1080, 1920, 9.7, 10.0)
    assert fading is not None
    # At t=10.0 -> alpha ~ 0 -> None
    assert r.render_strip(1080, 1920, 10.0, 10.0) is None


def test_no_fade_in_with_middle_and_fade_out():
    # Combo: fade_in=none, middle_anim=pulse, fade_out=fade
    r = PromoRenderer(_base_cfg(fade_in="none", middle_anim="pulse", fade_out="fade"))
    start_res = r.render_strip(1080, 1920, 0.0, 10.0)
    assert start_res is not None
    assert r.render_strip(1080, 1920, 10.0, 10.0) is None


def test_layouts_stack_and_cycle_and_custom_icon(tmp_path):
    # Create a tiny dummy custom icon inside PROMO_ASSETS_DIR and clean up after
    PROMO_ASSETS_DIR.mkdir(parents=True, exist_ok=True)
    test_icon = PROMO_ASSETS_DIR / "_test_custom_promo_icon.png"
    Image.new("RGBA", (32, 32), (255, 80, 80, 255)).save(test_icon)
    try:
        items = [
            {"id": "twitch", "platform": "twitch", "username": "twitch.tv/ayo_its_yog", "enabled": True},
            {"id": "custom_1", "platform": "custom", "username": "@my_custom", "enabled": True, "custom_icon_url": "/promo-assets/_test_custom_promo_icon.png"},
        ]
        r_stack = PromoRenderer(_base_cfg(layout_style="stack", items=items))
        res_stack = r_stack.render_strip(1080, 1350, 2.0, 10.0)
        assert res_stack is not None

        r_cycle = PromoRenderer(_base_cfg(layout_style="cycle", items=items, cycle_sec=2.0))
        res_c1 = r_cycle.render_strip(1080, 1920, 1.0, 10.0)
        res_c2 = r_cycle.render_strip(1080, 1920, 3.0, 10.0)
        assert res_c1 is not None and res_c2 is not None

        r_beside_sep = PromoRenderer(_base_cfg(layout_style="row", item_gap=20, separator="|", items=items))
        res_sep = r_beside_sep.render_strip(1080, 1920, 2.0, 10.0)
        assert res_sep is not None
    finally:
        test_icon.unlink(missing_ok=True)
