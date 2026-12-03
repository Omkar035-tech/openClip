import math
from pathlib import Path
from typing import Dict, List, Any, Tuple, Optional
from PIL import Image, ImageDraw, ImageFont

from .captions import hex_to_rgba

BASE_DIR = Path(__file__).resolve().parent.parent.parent
FONTS_DIR = BASE_DIR / "fonts"
PROMO_ASSETS_DIR = BASE_DIR / "promo_assets"


def resolve_promo_font_path(font_name_or_file: str) -> str:
    """Resolves a font filename or family name to a valid .ttf/.otf path."""
    candidate = (font_name_or_file or "Montserrat-ExtraBold.ttf").strip()
    p = FONTS_DIR / candidate
    if p.exists():
        return str(p)

    # Try matching family name (e.g. "Montserrat" -> "Montserrat-ExtraBold.ttf")
    norm = candidate.lower().replace(" ", "").replace("-", "")
    if FONTS_DIR.exists():
        for f in sorted(FONTS_DIR.iterdir()):
            if f.suffix.lower() in (".ttf", ".otf"):
                stem_norm = f.stem.lower().replace(" ", "").replace("-", "")
                if stem_norm.startswith(norm) or norm in stem_norm:
                    return str(f)

    fallbacks = [
        FONTS_DIR / "Montserrat-ExtraBold.ttf",
        Path("fonts/Montserrat-ExtraBold.ttf"),
        Path("C:/Windows/Fonts/ariblk.ttf"),
        Path("C:/Windows/Fonts/arial.ttf"),
        Path("/System/Library/Fonts/Supplemental/Arial Black.ttf"),
    ]
    for fb in fallbacks:
        if fb.exists():
            return str(fb)
    return str(FONTS_DIR / "Montserrat-ExtraBold.ttf")


def _draw_platform_icon(platform: str, size: int) -> Image.Image:
    """
    Renders a crisp, high-DPI social platform badge icon using Pillow (supersampled 2x).
    Supported: youtube, twitch, discord, instagram, tiktok, custom.
    """
    ss = size * 2
    img = Image.new("RGBA", (ss, ss), (0, 0, 0, 0))
    draw = ImageDraw.Draw(img)
    r = max(4, int(ss * 0.24))
    plat = (platform or "custom").lower().strip()

    if plat == "twitch":
        draw.rounded_rectangle([0, 0, ss - 1, ss - 1], radius=r, fill=(145, 70, 255, 255))
        # Speech bubble body
        pad = int(ss * 0.22)
        draw.rounded_rectangle([pad, pad, ss - pad, ss - int(ss * 0.28)], radius=int(ss * 0.08), fill=(255, 255, 255, 255))
        # Eyes
        ew = max(3, int(ss * 0.08))
        eh = max(6, int(ss * 0.18))
        ey = int(ss * 0.34)
        draw.rectangle([int(ss * 0.40), ey, int(ss * 0.40) + ew, ey + eh], fill=(145, 70, 255, 255))
        draw.rectangle([int(ss * 0.56), ey, int(ss * 0.56) + ew, ey + eh], fill=(145, 70, 255, 255))
    elif plat == "discord":
        draw.rounded_rectangle([0, 0, ss - 1, ss - 1], radius=r, fill=(88, 101, 242, 255))
        # Visor shape
        draw.rounded_rectangle(
            [int(ss * 0.18), int(ss * 0.28), int(ss * 0.82), int(ss * 0.72)],
            radius=int(ss * 0.18),
            fill=(255, 255, 255, 255),
        )
        # Eyes
        er = max(3, int(ss * 0.08))
        cy = int(ss * 0.50)
        draw.ellipse([int(ss * 0.36) - er, cy - er, int(ss * 0.36) + er, cy + er], fill=(88, 101, 242, 255))
        draw.ellipse([int(ss * 0.64) - er, cy - er, int(ss * 0.64) + er, cy + er], fill=(88, 101, 242, 255))
    elif plat == "instagram":
        # Gradient-like warm magenta/orange rounded badge
        draw.rounded_rectangle([0, 0, ss - 1, ss - 1], radius=r, fill=(225, 48, 108, 255))
        lw = max(3, int(ss * 0.07))
        pad = int(ss * 0.20)
        draw.rounded_rectangle([pad, pad, ss - pad, ss - pad], radius=int(ss * 0.16), outline=(255, 255, 255, 255), width=lw)
        cr = int(ss * 0.15)
        cx = cy = ss // 2
        draw.ellipse([cx - cr, cy - cr, cx + cr, cy + cr], outline=(255, 255, 255, 255), width=lw)
        dr = max(2, int(ss * 0.045))
        draw.ellipse([int(ss * 0.67) - dr, int(ss * 0.33) - dr, int(ss * 0.67) + dr, int(ss * 0.33) + dr], fill=(255, 255, 255, 255))
    elif plat == "tiktok":
        draw.rounded_rectangle([0, 0, ss - 1, ss - 1], radius=r, fill=(18, 18, 22, 255))
        # Subtle cyan/pink offset music note
        lw = max(3, int(ss * 0.09))
        for ox, oy, col in [(-3, -2, (37, 244, 238, 230)), (3, 2, (254, 44, 85, 230)), (0, 0, (255, 255, 255, 255))]:
            nx = int(ss * 0.50) + ox
            ny = int(ss * 0.24) + oy
            draw.line([(nx, ny), (nx, int(ss * 0.66) + oy)], fill=col, width=lw)
            draw.line([(nx, ny), (int(ss * 0.72) + ox, int(ss * 0.36) + oy)], fill=col, width=lw)
            nr = int(ss * 0.13)
            cx = int(ss * 0.41) + ox
            cy = int(ss * 0.66) + oy
            draw.ellipse([cx - nr, cy - nr, cx + nr, cy + nr], fill=col)
    elif plat == "youtube":
        draw.rounded_rectangle([0, 0, ss - 1, ss - 1], radius=r, fill=(255, 0, 0, 255))
        # White play triangle
        tri = [
            (int(ss * 0.38), int(ss * 0.28)),
            (int(ss * 0.38), int(ss * 0.72)),
            (int(ss * 0.74), int(ss * 0.50)),
        ]
        draw.polygon(tri, fill=(255, 255, 255, 255))
    else:
        draw.rounded_rectangle([0, 0, ss - 1, ss - 1], radius=r, fill=(124, 58, 237, 255))
        # Sparkle / star diamond
        cx = cy = ss // 2
        d = int(ss * 0.28)
        draw.polygon([(cx, cy - d), (cx + d, cy), (cx, cy + d), (cx - d, cy)], fill=(255, 255, 255, 255))

    return img.resize((size, size), Image.Resampling.LANCZOS)


def _load_item_icon(item: Dict[str, Any], size: int) -> Image.Image:
    """Loads a custom uploaded icon if present, otherwise falls back to built-in platform icon."""
    custom_url = str(item.get("custom_icon_url") or "").strip()
    if custom_url:
        # Support /promo-assets/<filename> or bare filename inside PROMO_ASSETS_DIR
        fname = Path(custom_url.split("?")[0]).name
        candidate = PROMO_ASSETS_DIR / fname
        if candidate.exists() and candidate.is_file():
            try:
                im = Image.open(candidate).convert("RGBA")
                im = im.resize((size, size), Image.Resampling.LANCZOS)
                # Apply rounded mask for clean pill look
                mask = Image.new("L", (size, size), 0)
                mdraw = ImageDraw.Draw(mask)
                mdraw.rounded_rectangle([0, 0, size - 1, size - 1], radius=max(4, int(size * 0.22)), fill=255)
                out = Image.new("RGBA", (size, size), (0, 0, 0, 0))
                out.paste(im, (0, 0), mask)
                return out
            except Exception:
                pass
    return _draw_platform_icon(item.get("platform", "custom"), size)


class PromoRenderer:
    """
    Renders social media promo overlays (YouTube, Twitch, Discord, Instagram, TikTok, and custom promos)
    with configurable fonts, borders, positions, and 3-phase animations (fade_in + middle_anim + fade_out).
    """

    def __init__(self, promo_cfg: Optional[Dict[str, Any]]):
        self.cfg = promo_cfg or {}
        self.enabled = bool(self.cfg.get("enabled", False))
        raw_items = self.cfg.get("items") or []
        self.active_items = [
            it for it in raw_items
            if isinstance(it, dict) and it.get("enabled", True) and str(it.get("username", "")).strip()
        ]
        if not self.active_items:
            self.enabled = False

        self.layout_style = str(self.cfg.get("layout_style", "row")).lower()  # row/beside | stack/below | cycle
        self.item_gap = max(2, min(48, int(self.cfg.get("item_gap", 16))))
        self.separator = str(self.cfg.get("separator", "|") or "").strip()
        self.font_size = max(14, min(96, int(self.cfg.get("font_size", 26))))
        self.icon_size = max(16, min(112, int(self.cfg.get("icon_size", max(24, int(self.font_size * 1.18))))))
        self.font_path = resolve_promo_font_path(str(self.cfg.get("font_file", "Montserrat-ExtraBold.ttf")))
        self.font = ImageFont.truetype(self.font_path, self.font_size)

        self.text_color = hex_to_rgba(self.cfg.get("text_color", "#FFFFFF"), 255)
        self.bg_enabled = bool(self.cfg.get("bg_enabled", True))
        self.bg_color = hex_to_rgba(self.cfg.get("bg_color", "rgba(15,15,24,0.78)"), 200)
        self.border_enabled = bool(self.cfg.get("border_enabled", True))
        self.border_color = hex_to_rgba(self.cfg.get("border_color", "#A855F7"), 255)
        self.border_width = max(1, min(8, int(self.cfg.get("border_width", 2))))
        self.border_radius = max(0, min(40, int(self.cfg.get("border_radius", 16))))

        self.x_pct = max(0.05, min(0.95, float(self.cfg.get("x_pct", 0.5))))
        self.y_pct = max(0.04, min(0.96, float(self.cfg.get("y_pct", 0.12))))

        self.fade_in = str(self.cfg.get("fade_in", "fade")).lower()       # none | fade | slide_up | slide_down
        self.middle_anim = str(self.cfg.get("middle_anim", "float")).lower()  # none | float | pulse
        self.fade_out = str(self.cfg.get("fade_out", "fade")).lower()     # none | fade | slide_up | slide_down
        self.fade_in_sec = max(0.1, float(self.cfg.get("fade_in_sec", 0.6)))
        self.fade_out_sec = max(0.1, float(self.cfg.get("fade_out_sec", 0.6)))
        self.cycle_sec = max(1.5, float(self.cfg.get("cycle_sec", 3.5)))

        self._badge_cache: Dict[Tuple[int, int], Image.Image] = {}

    def _render_badge_group(self, items: List[Dict[str, Any]], max_width: int) -> Image.Image:
        """Draws a group of promo items (either single item or multi-item row/stack) onto an RGBA image."""
        pad_x = 16
        pad_y = 10
        item_gap_x = self.item_gap
        item_gap_y = max(6, self.item_gap // 2)
        icon_text_gap = 8

        sep_str = self.separator if self.layout_style in ("row", "beside") else ""
        sep_w = 0
        sep_h = 0
        sep_y_off = 0
        if sep_str:
            sb = self.font.getbbox(sep_str)
            sep_w = max(2, sb[2] - sb[0])
            sep_h = max(1, sb[3] - sb[1])
            sep_y_off = sb[1]

        measured = []
        for it in items:
            uname = str(it.get("username", "")).strip()
            icon_img = _load_item_icon(it, self.icon_size)
            tb = self.font.getbbox(uname)
            tw = max(1, tb[2] - tb[0])
            th = max(1, tb[3] - tb[1])
            iw = self.icon_size + icon_text_gap + tw
            ih = max(self.icon_size, th)
            measured.append({
                "username": uname,
                "icon": icon_img,
                "tw": tw,
                "th": th,
                "ty_offset": tb[1],
                "w": iw,
                "h": ih,
            })

        # Arrange items into rows based on layout_style and max_width
        rows: List[List[Dict[str, Any]]] = []
        if self.layout_style in ("stack", "below"):
            for m in measured:
                rows.append([m])
        else:
            # Beside (Horizontal): keep all items on a single horizontal line
            rows = [measured] if measured else []

        def _row_width(r: List[Dict[str, Any]]) -> int:
            if not r:
                return 0
            base = sum(m["w"] for m in r)
            if len(r) <= 1:
                return base
            if sep_str:
                return base + (len(r) - 1) * (item_gap_x * 2 + sep_w)
            return base + (len(r) - 1) * item_gap_x

        row_widths = [_row_width(r) for r in rows]
        row_heights = [max(m["h"] for m in r) for r in rows]

        inner_w = max(row_widths) if row_widths else 100
        inner_h = sum(row_heights) + item_gap_y * max(0, len(rows) - 1)

        bw = inner_w + pad_x * 2 + self.border_width * 2
        bh = inner_h + pad_y * 2 + self.border_width * 2

        canvas = Image.new("RGBA", (bw, bh), (0, 0, 0, 0))
        draw = ImageDraw.Draw(canvas)

        rect = [
            self.border_width // 2,
            self.border_width // 2,
            bw - 1 - self.border_width // 2,
            bh - 1 - self.border_width // 2,
        ]
        fill_col = self.bg_color if self.bg_enabled else None
        outline_col = self.border_color if self.border_enabled else None
        outline_w = self.border_width if self.border_enabled else 0
        if fill_col or outline_col:
            draw.rounded_rectangle(rect, radius=self.border_radius, fill=fill_col, outline=outline_col, width=outline_w)

        cy = self.border_width + pad_y
        sep_color = (
            self.text_color[0],
            self.text_color[1],
            self.text_color[2],
            max(100, int(self.text_color[3] * 0.55)),
        )
        for r_idx, row in enumerate(rows):
            rw = row_widths[r_idx]
            rh = row_heights[r_idx]
            cx = (bw - rw) // 2
            for idx_in_row, m in enumerate(row):
                if idx_in_row > 0:
                    if sep_str:
                        cx += item_gap_x
                        sy = cy + (rh - sep_h) // 2 - sep_y_off
                        draw.text((cx, sy), sep_str, font=self.font, fill=sep_color)
                        cx += sep_w + item_gap_x
                    else:
                        cx += item_gap_x
                iy = cy + (rh - self.icon_size) // 2
                canvas.paste(m["icon"], (cx, iy), m["icon"])
                tx = cx + self.icon_size + icon_text_gap
                ty = cy + (rh - m["th"]) // 2 - m["ty_offset"]
                draw.text((tx, ty), m["username"], font=self.font, fill=self.text_color, stroke_width=2, stroke_fill=(0, 0, 0, 220))
                cx += m["w"]
            cy += rh + item_gap_y

        # Auto-fit single-line horizontal bar to max_width so it never clips off-screen
        if self.layout_style not in ("stack", "below") and bw > max_width and max_width > 0:
            fit_scale = max_width / float(bw)
            new_w = max(2, int(round(bw * fit_scale)))
            new_h = max(2, int(round(bh * fit_scale)))
            canvas = canvas.resize((new_w, new_h), Image.Resampling.LANCZOS)

        return canvas

    def _get_cached_badge(self, img_w: int, item_idx: int) -> Image.Image:
        key = (img_w, item_idx)
        if key not in self._badge_cache:
            max_w = max(240, int(img_w * 0.96))
            if self.layout_style == "cycle" and item_idx >= 0:
                items = [self.active_items[item_idx % len(self.active_items)]]
            else:
                items = self.active_items
            self._badge_cache[key] = self._render_badge_group(items, max_w)
        return self._badge_cache[key]

    def render_strip(
        self,
        img_w: int,
        img_h: int,
        cur_t_rel: float,
        total_duration: float,
    ) -> Optional[Tuple[Image.Image, Tuple[int, int, int, int]]]:
        """
        Returns (rgba_image, (bx1, by1, bx2, by2)) for the current frame, or None if hidden.
        """
        if not self.enabled or not self.active_items:
            return None

        total_dur = max(0.5, float(total_duration))

        # 1. Fade In phase
        alpha_in = 1.0
        dy_in = 0
        if self.fade_in != "none" and cur_t_rel < self.fade_in_sec:
            p = max(0.0, min(1.0, cur_t_rel / self.fade_in_sec))
            alpha_in = p
            if self.fade_in == "slide_up":
                dy_in = int(round((1.0 - p) * 24))
            elif self.fade_in == "slide_down":
                dy_in = int(round(-(1.0 - p) * 24))

        # 2. Fade Out phase
        alpha_out = 1.0
        dy_out = 0
        rem = total_dur - cur_t_rel
        if self.fade_out != "none" and rem < self.fade_out_sec:
            p = max(0.0, min(1.0, rem / self.fade_out_sec))
            alpha_out = p
            if self.fade_out == "slide_up":
                dy_out = int(round(-(1.0 - p) * 24))
            elif self.fade_out == "slide_down":
                dy_out = int(round((1.0 - p) * 24))

        alpha = min(alpha_in, alpha_out)
        if alpha <= 0.01:
            return None

        # 3. Middle animation phase
        dy_mid = 0
        scale = 1.0
        if self.middle_anim == "float":
            dy_mid = int(round(math.sin(cur_t_rel * 2.5) * 6))
        elif self.middle_anim == "pulse":
            scale = 1.0 + 0.035 * math.sin(cur_t_rel * 3.5)

        item_idx = int(cur_t_rel // self.cycle_sec) % len(self.active_items) if self.layout_style == "cycle" else -1
        badge = self._get_cached_badge(img_w, item_idx)

        if abs(scale - 1.0) > 0.005:
            nw = max(2, int(round(badge.width * scale)))
            nh = max(2, int(round(badge.height * scale)))
            badge = badge.resize((nw, nh), Image.Resampling.BILINEAR)

        if alpha < 0.995:
            badge = badge.copy()
            r, g, b, a = badge.split()
            a = a.point(lambda v: int(v * alpha))
            badge.putalpha(a)

        cx = int(round(img_w * self.x_pct))
        cy = int(round(img_h * self.y_pct)) + dy_in + dy_mid + dy_out

        x1 = cx - badge.width // 2
        y1 = cy - badge.height // 2
        x2 = x1 + badge.width
        y2 = y1 + badge.height

        # Clamp inside canvas
        if x1 < 0:
            x1 = 0
            x2 = min(img_w, badge.width)
        elif x2 > img_w:
            x2 = img_w
            x1 = max(0, img_w - badge.width)

        if y1 < 0:
            y1 = 0
            y2 = min(img_h, badge.height)
        elif y2 > img_h:
            y2 = img_h
            y1 = max(0, img_h - badge.height)

        cw = x2 - x1
        ch = y2 - y1
        if cw <= 0 or ch <= 0:
            return None
        if cw != badge.width or ch != badge.height:
            badge = badge.crop((0, 0, cw, ch))

        return badge, (x1, y1, x2, y2)
