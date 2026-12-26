#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""T-009 影片封面排版工具（繁體中文註釋）

以 coverBrief.json 的候選影格與標題為基礎，產生多風格封面：
- 既有三風格：classic（經典敘事）／impact（情緒衝擊）／concept（隱喻概念）
- 短視頻爆款三風格（封面.md 蒸餾升級）：
  * viral    爆款大字報：頂部鉤子＋底部超大字＋關鍵詞高亮＋粗黑描邊＋陰影＋徽章＋深漸層
  * punch    強對比衝擊：主體 1.26× 放大＋高飽和對比＋白字黑描邊＋強調色外描邊「貼紙字」＋斜徽章
  * suspense 懸念電影感：冷調暗角＋中央堆疊巨字＋紅色關鍵詞＋眉題細線
文字一律由 PIL 排版（避免 AI 生成亂碼）；AI 生成圖只作 --background 無字背景。
輸出 cover_<style>_<ratio>.jpg、thumbs/thumb_*.jpg、coverSheet.jpg、coverManifest.json。
"""

from __future__ import annotations

import argparse
import json
import math
import sys
from datetime import datetime
from pathlib import Path
from typing import Any

try:
    from PIL import Image, ImageDraw, ImageEnhance, ImageFilter, ImageFont
except Exception as exc:  # pragma: no cover
    print(f"[error] 缺少 Pillow：{exc}\n請執行：py -3 -m pip install Pillow", file=sys.stderr)
    raise SystemExit(1)


RATIOS = {
    "16:9": (1920, 1080),
    "9:16": (1080, 1920),
    "3:4": (1200, 1600),
    "4:5": (1080, 1350),
    "1:1": (1440, 1440),
    "2.35:1": (1080, 460),
    "21:9": (1080, 463),
    "1.91:1": (1080, 565),
}
LEGACY_STYLES = {"classic", "impact", "concept"}
VIRAL_STYLES = {"viral", "punch", "suspense"}
CONFRONT_STYLES = {"faceoff"}
ALL_STYLES = ["faceoff", "viral", "punch", "suspense", "classic", "impact", "concept"]
DEFAULT_HIGHLIGHT = (255, 225, 77)
DEFAULT_ACCENT = (255, 59, 48)


def configure_utf8() -> None:
    for stream in (sys.stdout, sys.stderr):
        reconfigure = getattr(stream, "reconfigure", None)
        if callable(reconfigure):
            try:
                reconfigure(encoding="utf-8", errors="replace")
            except (LookupError, OSError):
                pass


def parse_color(value: str | None, fallback: tuple[int, int, int] = DEFAULT_ACCENT) -> tuple[int, int, int]:
    text = (value or "").strip().lstrip("#")
    if len(text) == 3:
        text = "".join(ch * 2 for ch in text)
    if len(text) != 6:
        return fallback
    try:
        return (int(text[0:2], 16), int(text[2:4], 16), int(text[4:6], 16))
    except ValueError:
        return fallback


def load_font(size: int, bold: bool = False, custom: str | None = None) -> ImageFont.FreeTypeFont | ImageFont.ImageFont:
    candidates: list[Path] = []
    if custom:
        candidates.append(Path(custom))
    # 爆款封面優先更粗字重
    if bold:
        candidates.extend([
            Path("C:/Windows/Fonts/msyhbd.ttc"),
            Path("C:/Windows/Fonts/msyhbd.ttf"),
            Path("C:/Windows/Fonts/simhei.ttf"),
            Path("C:/Windows/Fonts/msyh.ttc"),
            Path("C:/Windows/Fonts/simsun.ttc"),
            Path("C:/Windows/Fonts/arialbd.ttf"),
            Path("C:/Windows/Fonts/impact.ttf"),
        ])
    else:
        candidates.extend([
            Path("C:/Windows/Fonts/msyh.ttc"),
            Path("C:/Windows/Fonts/simhei.ttf"),
            Path("C:/Windows/Fonts/simsun.ttc"),
            Path("C:/Windows/Fonts/arial.ttf"),
        ])
    for candidate in candidates:
        if candidate.exists():
            try:
                return ImageFont.truetype(str(candidate), size=size)
            except OSError:
                continue
    return ImageFont.load_default()


def wrap_text(text: str, font: ImageFont.FreeTypeFont | ImageFont.ImageFont, max_width: int) -> list[str]:
    if not text:
        return []
    lines: list[str] = []
    current = ""
    for char in text:
        if char == "\n":
            lines.append(current)
            current = ""
            continue
        trial = current + char
        bbox = font.getbbox(trial)
        if bbox and (bbox[2] - bbox[0]) > max_width and current:
            lines.append(current)
            current = char
        else:
            current = trial
    if current:
        lines.append(current)
    return lines


def fit_text_block(text: str, max_width: int, max_height: int, start_size: int, min_size: int, bold: bool = True, custom_font: str | None = None, max_lines: int = 4, line_spacing: float = 1.25):
    size = start_size
    while size >= min_size:
        font = load_font(size, bold=bold, custom=custom_font)
        lines = wrap_text(text, font, max_width)
        if len(lines) <= max_lines:
            line_height = int(size * line_spacing)
            total_height = line_height * len(lines)
            if total_height <= max_height:
                return font, lines, line_height, total_height
        size -= 4
    font = load_font(min_size, bold=bold, custom=custom_font)
    lines = wrap_text(text, font, max_width)[:max_lines]
    line_height = int(min_size * line_spacing)
    return font, lines, line_height, line_height * len(lines)


def wrap_text_highlight(text: str, highlight: str, font, max_width: int) -> list[str]:
    """換行時把 highlight 當成不可切開的整體，避免高亮詞被拆到兩行而失效。"""
    if not text:
        return []
    if not highlight or highlight not in text:
        return wrap_text(text, font, max_width)
    idx = text.index(highlight)
    tokens: list[str] = list(text[:idx]) + [highlight] + list(text[idx + len(highlight):])
    lines: list[str] = []
    current = ""
    for tok in tokens:
        if tok == "\n":
            lines.append(current)
            current = ""
            continue
        trial = current + tok
        if font.getlength(trial) > max_width and current:
            lines.append(current)
            current = tok
        else:
            current = trial
    if current:
        lines.append(current)
    return lines


def segment_line(line: str, highlight: str, base_color: tuple[int, int, int], hl_color: tuple[int, int, int]) -> list[tuple[str, tuple[int, int, int]]]:
    if not highlight or highlight not in line:
        return [(line, base_color)]
    parts = line.split(highlight)
    segs: list[tuple[str, tuple[int, int, int]]] = []
    for i, part in enumerate(parts):
        if part:
            segs.append((part, base_color))
        if i < len(parts) - 1:
            segs.append((highlight, hl_color))
    return segs


def fit_rich_block(text: str, highlight: str, max_width: int, max_height: int, start_size: int, min_size: int, custom_font: str | None = None, max_lines: int = 3, line_spacing: float = 1.12, base_color: tuple[int, int, int] = (255, 255, 255), hl_color: tuple[int, int, int] = DEFAULT_HIGHLIGHT):
    size = start_size
    while size >= min_size:
        font = load_font(size, bold=True, custom=custom_font)
        lines = wrap_text_highlight(text, highlight, font, max_width)
        if len(lines) <= max_lines:
            line_height = int(size * line_spacing)
            total_height = line_height * len(lines)
            if total_height <= max_height:
                break
        size -= 4
    else:
        size = min_size
        font = load_font(size, bold=True, custom=custom_font)
        lines = wrap_text_highlight(text, highlight, font, max_width)[:max_lines]
        line_height = int(size * line_spacing)
        total_height = line_height * len(lines)
    seg_lines = [segment_line(line, highlight, base_color, hl_color) for line in lines]
    return font, seg_lines, line_height, total_height, size


def segments_width(font: ImageFont.FreeTypeFont | ImageFont.ImageFont, segs: list[tuple[str, tuple[int, int, int]]]) -> float:
    return sum(font.getlength(text) for text, _ in segs)


def draw_rich_line(draw: ImageDraw.ImageDraw, x: float, y: float, segs: list[tuple[str, tuple[int, int, int]]], font, stroke_width: int = 0, stroke_fill=(0, 0, 0, 255), shadow: tuple[float, float] | None = None, shadow_fill=(0, 0, 0, 170), shadow_stroke=(0, 0, 0, 200), outer_stroke: tuple[int, tuple[int, int, int, int]] | None = None) -> None:
    # 1) 外描邊（貼紙字用）：先以強調色粗描邊整行
    if outer_stroke and outer_stroke[0] > 0:
        ox, oy = shadow or (0, 0)
        cx = x + ox
        for text, _ in segs:
            draw.text((cx, y + oy), text, font=font, fill=outer_stroke[1], stroke_width=outer_stroke[0], stroke_fill=outer_stroke[1])
            cx += font.getlength(text)
    # 2) 投影
    if shadow and not outer_stroke:
        cx = x + shadow[0]
        cy = y + shadow[1]
        for text, _ in segs:
            draw.text((cx, cy), text, font=font, fill=shadow_fill, stroke_width=stroke_width, stroke_fill=shadow_stroke)
            cx += font.getlength(text)
    # 3) 主文字＋描邊
    cx = x
    for text, color in segs:
        draw.text((cx, y), text, font=font, fill=(*color, 255), stroke_width=stroke_width, stroke_fill=stroke_fill)
        cx += font.getlength(text)


def crop_cover(image: Image.Image, target_w: int, target_h: int, zoom: float = 1.0, focus: tuple[float, float] = (0.5, 0.5)) -> Image.Image:
    image = image.convert("RGB")
    src_w, src_h = image.size
    target_ratio = target_w / target_h
    src_ratio = src_w / src_h
    if src_ratio > target_ratio:
        crop_h = src_h / zoom
        crop_w = crop_h * target_ratio
    else:
        crop_w = src_w / zoom
        crop_h = crop_w / target_ratio
    crop_w = min(src_w, crop_w)
    crop_h = min(src_h, crop_h)
    cx = src_w * focus[0]
    cy = src_h * focus[1]
    left = max(0, min(src_w - crop_w, cx - crop_w / 2))
    top = max(0, min(src_h - crop_h, cy - crop_h / 2))
    cropped = image.crop((int(left), int(top), int(left + crop_w), int(top + crop_h)))
    return cropped.resize((target_w, target_h), Image.Resampling.LANCZOS)


def vertical_gradient(size: tuple[int, int], top_alpha: int, bottom_alpha: int) -> Image.Image:
    width, height = size
    overlay = Image.new("RGBA", size, (0, 0, 0, 0))
    draw = ImageDraw.Draw(overlay)
    for y in range(height):
        ratio = y / max(1, height - 1)
        alpha = int(top_alpha + (bottom_alpha - top_alpha) * ratio)
        draw.line([(0, y), (width, y)], fill=(0, 0, 0, max(0, min(255, alpha))))
    return overlay


def band_gradient(size: tuple[int, int], y0_frac: float, y1_frac: float, a0: int, a1: int, curve: float = 1.0) -> Image.Image:
    """在 y0..y1 區間做 alpha 漸變，區間外透明。"""
    width, height = size
    overlay = Image.new("RGBA", size, (0, 0, 0, 0))
    draw = ImageDraw.Draw(overlay)
    y_start = int(max(0.0, min(1.0, y0_frac)) * height)
    y_end = int(max(0.0, min(1.0, y1_frac)) * height)
    span = max(1, y_end - y_start)
    for y in range(height):
        if y < y_start or y > y_end:
            alpha = 0
        else:
            u = (y - y_start) / span
            u = u ** curve
            alpha = int(a0 + (a1 - a0) * u)
        if alpha:
            draw.line([(0, y), (width, y)], fill=(0, 0, 0, max(0, min(255, alpha))))
    return overlay


def horizontal_gradient(size: tuple[int, int], left_alpha: int, right_alpha: int) -> Image.Image:
    width, height = size
    overlay = Image.new("RGBA", size, (0, 0, 0, 0))
    draw = ImageDraw.Draw(overlay)
    for x in range(width):
        ratio = x / max(1, width - 1)
        alpha = int(left_alpha + (right_alpha - left_alpha) * ratio)
        draw.line([(x, 0), (x, height)], fill=(0, 0, 0, max(0, min(255, alpha))))
    return overlay


def add_vignette(base: Image.Image, strength: float = 0.6) -> Image.Image:
    width, height = base.size
    small = 64
    mask = Image.new("L", (small, small), 0)
    px = mask.load()
    for yy in range(small):
        for xx in range(small):
            dx = (xx / (small - 1) - 0.5) * 2.0
            dy = (yy / (small - 1) - 0.5) * 2.0
            dist = math.sqrt(dx * dx + dy * dy) / 1.4142
            val = max(0.0, (dist - 0.35) / 0.65)
            px[xx, yy] = int(min(1.0, val ** 1.6) * 255)
    mask = mask.resize((width, height), Image.Resampling.BICUBIC)
    mask = mask.point(lambda v: int(v * strength))
    dark = Image.new("RGBA", (width, height), (0, 0, 0, 255))
    dark.putalpha(mask)
    return Image.alpha_composite(base.convert("RGBA"), dark)


def draw_badge(canvas: Image.Image, text: str, position: str, margin: int, accent: tuple[int, int, int], custom_font: str | None, unit: int, text_color: tuple[int, int, int] = (255, 255, 255), angle: float = -4.0) -> None:
    if not text.strip():
        return
    size = max(34, int(unit * 0.052))
    font = load_font(size, bold=True, custom=custom_font)
    text_w = font.getlength(text)
    pad_x = int(size * 0.55)
    pad_y = int(size * 0.30)
    tile_w = int(text_w + pad_x * 2)
    tile_h = int(size * 1.42 + pad_y)
    tile = Image.new("RGBA", (tile_w + 12, tile_h + 12), (0, 0, 0, 0))
    td = ImageDraw.Draw(tile)
    td.rounded_rectangle([6, 6, tile_w + 6, tile_h + 6], radius=int(tile_h * 0.28), fill=(*accent, 255), outline=(255, 255, 255, 235), width=max(3, int(size * 0.07)))
    tb = font.getbbox(text)
    th = tb[3] - tb[1]
    td.text((6 + pad_x, 6 + (tile_h - th) / 2 - tb[1]), text, font=font, fill=(*text_color, 255))
    if abs(angle) > 0.1:
        tile = tile.rotate(angle, expand=True, resample=Image.Resampling.BICUBIC)
    width, height = canvas.size
    if position == "top-right":
        x = width - margin - tile.width
        y = int(margin * 0.9)
    else:
        x = margin - 6
        y = int(margin * 0.9)
    canvas.alpha_composite(tile, (max(0, int(x)), max(0, int(y))))


def draw_hook_bar(canvas: Image.Image, hook: str, margin: int, top_y: int, max_width: int, custom_font: str | None, accent: tuple[int, int, int], hl_color: tuple[int, int, int], unit: int) -> int:
    """頂部鉤子：左側強調色豎條＋半透明深色底板＋粗體淺色字；回傳佔用高度。"""
    if not hook.strip():
        return 0
    size = max(34, int(unit * 0.046))
    font = load_font(size, bold=True, custom=custom_font)
    lines = wrap_text(hook, font, max_width - int(size * 1.2))
    line_h = int(size * 1.22)
    box_h = line_h * len(lines) + int(size * 0.42)
    box = Image.new("RGBA", (max_width, box_h), (0, 0, 0, 0))
    bd = ImageDraw.Draw(box)
    bd.rounded_rectangle([0, 0, max_width - 1, box_h - 1], radius=int(box_h * 0.22), fill=(8, 10, 16, 178))
    bd.rounded_rectangle([0, 0, int(size * 0.28), box_h - 1], radius=int(size * 0.14), fill=(*accent, 255))
    y = int(size * 0.21)
    for line in lines:
        bd.text((int(size * 0.62), y), line, font=font, fill=(*hl_color, 255), stroke_width=max(2, int(size * 0.045)), stroke_fill=(0, 0, 0, 235))
        y += line_h
    canvas.alpha_composite(box, (margin, top_y))
    return box_h


def paste_logo(image: Image.Image, logo_path: str | None, brand: str, position: str, max_height: int, margin: int, font_custom: str | None, accent: tuple[int, int, int]) -> None:
    draw = ImageDraw.Draw(image, "RGBA")
    if logo_path and Path(logo_path).exists():
        try:
            logo = Image.open(logo_path).convert("RGBA")
            ratio = max_height / max(1, logo.height)
            logo = logo.resize((max(1, int(logo.width * ratio)), max_height), Image.Resampling.LANCZOS)
            if position == "top-right":
                x = image.width - margin - logo.width
                y = margin
            elif position == "top-left":
                x = margin
                y = margin
            elif position == "bottom-right":
                x = image.width - margin - logo.width
                y = image.height - margin - logo.height
            else:
                x = margin
                y = image.height - margin - logo.height
            image.paste(logo, (x, y), logo)
            return
        except Exception:
            pass
    if not brand:
        return
    font = load_font(max(18, int(max_height * 0.7)), bold=True, custom=font_custom)
    bbox = font.getbbox(brand)
    text_w = bbox[2] - bbox[0]
    text_h = bbox[3] - bbox[1]
    if position == "top-right":
        x = image.width - margin - text_w
        y = margin
    elif position == "top-left":
        x = margin
        y = margin
    elif position == "bottom-right":
        x = image.width - margin - text_w
        y = image.height - margin - text_h - 10
    else:
        x = margin
        y = image.height - margin - text_h - 10
    draw.rectangle([x - 12, y - 6, x + text_w + 12, y + text_h + 12], fill=(0, 0, 0, 110))
    draw.text((x, y), brand, fill=(255, 255, 255, 240), font=font)
    draw.rectangle([x - 12, y + text_h + 8, x - 12 + max(28, text_w // 4), y + text_h + 11], fill=(*accent, 255))


def render_legacy(frame: Image.Image, ratio: str, style: str, title: str, subtitle: str, brand: str, logo_path: str | None, custom_font: str | None, accent: tuple[int, int, int]) -> Image.Image:
    """既有 classic／impact／concept 三風格（行為保持不變）。"""
    width, height = RATIOS[ratio]
    margin = int(min(width, height) * 0.06)
    if style == "impact":
        base = crop_cover(frame, width, height, zoom=1.12, focus=(0.5, 0.48))
        base = ImageEnhance.Contrast(base).enhance(1.12)
        base = ImageEnhance.Color(base).enhance(1.08)
        base = ImageEnhance.Sharpness(base).enhance(1.18)
    elif style == "concept":
        base = crop_cover(frame, width, height, zoom=1.0, focus=(0.5, 0.5))
        base = ImageEnhance.Color(base).enhance(0.72)
        base = ImageEnhance.Contrast(base).enhance(1.1)
        base = ImageEnhance.Brightness(base).enhance(0.86)
    else:
        base = crop_cover(frame, width, height, zoom=1.0, focus=(0.5, 0.5))
        base = ImageEnhance.Contrast(base).enhance(1.05)
        base = ImageEnhance.Color(base).enhance(1.04)
        base = ImageEnhance.Sharpness(base).enhance(1.08)
    canvas = base.convert("RGBA")

    if style == "impact":
        canvas = Image.alpha_composite(canvas, vertical_gradient((width, height), 60, 225))
        title_width = width - margin * 2
        title_font, title_lines, title_lh, title_h = fit_text_block(title or "封面標題", title_width, int(height * 0.28), int(min(width, height) * 0.11), int(min(width, height) * 0.055), bold=True, custom_font=custom_font, max_lines=3)
        sub_font, sub_lines, sub_lh, sub_h = fit_text_block(subtitle, title_width, int(height * 0.12), int(min(width, height) * 0.034), int(min(width, height) * 0.022), bold=False, custom_font=custom_font, max_lines=2)
        total_h = title_h + (12 if subtitle else 0) + sub_h
        start_y = height - margin - total_h
        draw = ImageDraw.Draw(canvas, "RGBA")
        draw.rectangle([margin, start_y - 22, margin + max(80, int(width * 0.12)), start_y - 14], fill=(*accent, 255))
        y = start_y
        for line in title_lines:
            bbox = title_font.getbbox(line)
            line_w = bbox[2] - bbox[0]
            x = (width - line_w) // 2
            draw.text((x + 4, y + 4), line, fill=(0, 0, 0, 180), font=title_font)
            draw.text((x, y), line, fill=(255, 255, 255, 255), font=title_font)
            y += title_lh
        if subtitle:
            y += 12
            for line in sub_lines:
                bbox = sub_font.getbbox(line)
                line_w = bbox[2] - bbox[0]
                x = (width - line_w) // 2
                draw.text((x + 2, y + 2), line, fill=(0, 0, 0, 170), font=sub_font)
                draw.text((x, y), line, fill=(240, 240, 240, 245), font=sub_font)
                y += sub_lh
        paste_logo(canvas, logo_path, brand, "top-right", int(height * 0.065), margin, custom_font, accent)
    elif style == "concept":
        canvas = Image.alpha_composite(canvas, horizontal_gradient((width, height), 190, 40))
        canvas = Image.alpha_composite(canvas, vertical_gradient((width, height), 40, 150))
        max_text_width = int(width * 0.68)
        title_font, title_lines, title_lh, title_h = fit_text_block(title or "封面標題", max_text_width, int(height * 0.42), int(min(width, height) * 0.1), int(min(width, height) * 0.05), bold=True, custom_font=custom_font, max_lines=4)
        sub_font, sub_lines, sub_lh, sub_h = fit_text_block(subtitle, max_text_width, int(height * 0.16), int(min(width, height) * 0.032), int(min(width, height) * 0.02), bold=False, custom_font=custom_font, max_lines=3)
        draw = ImageDraw.Draw(canvas, "RGBA")
        y = margin + int(height * 0.04)
        draw.rectangle([margin, y, margin + max(64, int(width * 0.08)), y + 6], fill=(*accent, 255))
        y += 28
        for line in title_lines:
            draw.text((margin + 3, y + 3), line, fill=(0, 0, 0, 160), font=title_font)
            draw.text((margin, y), line, fill=(255, 255, 255, 250), font=title_font)
            y += title_lh
        if subtitle:
            y += 16
            for line in sub_lines:
                draw.text((margin, y), line, fill=(235, 235, 235, 235), font=sub_font)
                y += sub_lh
        paste_logo(canvas, logo_path, brand, "bottom-left", int(height * 0.06), margin, custom_font, accent)
    else:
        canvas = Image.alpha_composite(canvas, vertical_gradient((width, height), 0, 235))
        max_text_width = int(width * 0.76)
        title_font, title_lines, title_lh, title_h = fit_text_block(title or "封面標題", max_text_width, int(height * 0.24), int(min(width, height) * 0.095), int(min(width, height) * 0.05), bold=True, custom_font=custom_font, max_lines=3)
        sub_font, sub_lines, sub_lh, sub_h = fit_text_block(subtitle, max_text_width, int(height * 0.1), int(min(width, height) * 0.032), int(min(width, height) * 0.02), bold=False, custom_font=custom_font, max_lines=2)
        draw = ImageDraw.Draw(canvas, "RGBA")
        total_h = title_h + (12 if subtitle else 0) + sub_h
        y = height - margin - total_h
        draw.rectangle([margin, y - 20, margin + max(72, int(width * 0.09)), y - 13], fill=(*accent, 255))
        for line in title_lines:
            draw.text((margin + 3, y + 3), line, fill=(0, 0, 0, 170), font=title_font)
            draw.text((margin, y), line, fill=(255, 255, 255, 255), font=title_font)
            y += title_lh
        if subtitle:
            y += 12
            for line in sub_lines:
                draw.text((margin + 2, y + 2), line, fill=(0, 0, 0, 160), font=sub_font)
                draw.text((margin, y), line, fill=(238, 238, 238, 245), font=sub_font)
                y += sub_lh
        paste_logo(canvas, logo_path, brand, "top-right", int(height * 0.06), margin, custom_font, accent)
    return canvas.convert("RGB")


def _safe_bottom(height: int, ratio: str, style: str) -> int:
    if ratio == "9:16":
        return int(height * (0.16 if style in ("viral", "punch") else 0.15))
    if ratio == "3:4":
        return int(height * 0.10)
    if ratio == "4:5":
        return int(height * 0.11)
    if ratio == "16:9":
        return int(height * 0.065)
    if ratio in ("2.35:1", "21:9", "1.91:1"):
        return int(height * 0.06)
    return int(height * 0.09)


def render_viral(frame: Image.Image, ratio: str, title: str, subtitle: str, brand: str, logo_path: str | None, custom_font: str | None, accent: tuple[int, int, int], hl_color: tuple[int, int, int], highlight: str, badge: str, hook: str, focus: tuple[float, float]) -> Image.Image:
    width, height = RATIOS[ratio]
    unit = min(width, height)
    margin = int(width * 0.055)
    right_reserve = int(width * 0.12) if ratio == "9:16" else 0
    base = crop_cover(frame, width, height, zoom=1.16, focus=focus)
    base = ImageEnhance.Contrast(base).enhance(1.18)
    base = ImageEnhance.Color(base).enhance(1.18)
    base = ImageEnhance.Brightness(base).enhance(1.03)
    base = ImageEnhance.Sharpness(base).enhance(1.25)
    canvas = base.convert("RGBA")
    canvas = Image.alpha_composite(canvas, band_gradient((width, height), 0.0, 0.30, 175, 0, curve=0.85))
    canvas = Image.alpha_composite(canvas, band_gradient((width, height), 0.36, 1.0, 0, 250, curve=1.35))

    # 徽章（左上）＋鉤子
    top_cursor = int(margin * 0.95)
    draw_badge(canvas, badge, "top-left", margin, accent, custom_font, unit, angle=-4.0)
    if badge.strip():
        top_cursor += int(unit * 0.095)
    content_w = width - margin * 2 - right_reserve
    hook_h = draw_hook_bar(canvas, hook, margin, top_cursor, content_w, custom_font, accent, hl_color, unit)

    # 品牌（右上小字）
    if brand:
        bfont = load_font(max(24, int(unit * 0.028)), bold=True, custom=custom_font)
        bw = bfont.getlength(brand)
        bx = width - margin - (right_reserve * 0.35) - bw
        by = int(margin * 1.05)
        tmp = ImageDraw.Draw(canvas, "RGBA")
        tmp.rounded_rectangle([bx - 16, by - 8, bx + bw + 16, by + int(unit * 0.028) * 1.45], radius=12, fill=(0, 0, 0, 120))
        tmp.text((bx, by), brand, font=bfont, fill=(255, 255, 255, 232))

    # 標題＋副標題
    safe_bottom = _safe_bottom(height, ratio, "viral")
    bottom_y = height - safe_bottom - int(margin * 0.30)
    title_max_w = content_w
    title_max_h = int(height * 0.30)
    title_font, seg_lines, title_lh, title_h, title_size = fit_rich_block(title or "封面標題", highlight, title_max_w, title_max_h, int(unit * 0.132), int(unit * 0.072), custom_font=custom_font, max_lines=3, line_spacing=1.10, base_color=(255, 255, 255), hl_color=hl_color)
    sub_font, sub_lines, sub_lh, sub_h = fit_text_block(subtitle, title_max_w, int(height * 0.10), int(unit * 0.041), int(unit * 0.026), bold=True, custom_font=custom_font, max_lines=2, line_spacing=1.18)
    gap = int(unit * 0.030) if subtitle else 0
    total_h = title_h + gap + sub_h
    y = bottom_y - total_h
    draw = ImageDraw.Draw(canvas, "RGBA")
    stroke_w = max(4, int(title_size * 0.085))
    center_x = margin + content_w / 2.0
    for segs in seg_lines:
        lw = segments_width(title_font, segs)
        x = center_x - lw / 2.0
        draw_rich_line(draw, x, y, segs, title_font, stroke_width=stroke_w, stroke_fill=(0, 0, 0, 255), shadow=(0, int(title_size * 0.055)), shadow_fill=(0, 0, 0, 170), shadow_stroke=(0, 0, 0, 200))
        y += title_lh
    if subtitle:
        y += gap
        # 強調色短線
        bar_w = int(unit * 0.085)
        draw.rounded_rectangle([center_x - bar_w / 2, y - int(gap * 0.45), center_x + bar_w / 2, y - int(gap * 0.45) + max(5, int(unit * 0.007))], radius=3, fill=(*accent, 255))
        for line in sub_lines:
            lw = sub_font.getlength(line)
            x = center_x - lw / 2.0
            draw.text((x + 2, y + 2), line, font=sub_font, fill=(0, 0, 0, 190), stroke_width=2, stroke_fill=(0, 0, 0, 200))
            draw.text((x, y), line, font=sub_font, fill=(238, 240, 246, 250), stroke_width=2, stroke_fill=(0, 0, 0, 210))
            y += sub_lh
    # 左下小標（非必要時不遮主體）
    if brand and not badge.strip():
        pass
    return canvas.convert("RGB")


def render_punch(frame: Image.Image, ratio: str, title: str, subtitle: str, brand: str, logo_path: str | None, custom_font: str | None, accent: tuple[int, int, int], hl_color: tuple[int, int, int], highlight: str, badge: str, hook: str, focus: tuple[float, float]) -> Image.Image:
    width, height = RATIOS[ratio]
    unit = min(width, height)
    margin = int(width * 0.055)
    right_reserve = int(width * 0.10) if ratio == "9:16" else 0
    base = crop_cover(frame, width, height, zoom=1.26, focus=focus)
    base = ImageEnhance.Contrast(base).enhance(1.22)
    base = ImageEnhance.Color(base).enhance(1.30)
    base = ImageEnhance.Brightness(base).enhance(1.02)
    base = ImageEnhance.Sharpness(base).enhance(1.32)
    canvas = add_vignette(base, 0.42)
    canvas = Image.alpha_composite(canvas, band_gradient((width, height), 0.40, 1.0, 0, 238, curve=1.25))

    # 右上斜徽章（黃底黑字）
    draw_badge(canvas, badge, "top-right", margin, hl_color, custom_font, unit, text_color=(16, 16, 18), angle=6.0)

    content_w = width - margin * 2 - right_reserve
    title_font, seg_lines, title_lh, title_h, title_size = fit_rich_block(title or "封面標題", highlight, content_w, int(height * 0.33), int(unit * 0.150), int(unit * 0.080), custom_font=custom_font, max_lines=3, line_spacing=1.08, base_color=(255, 255, 255), hl_color=hl_color)
    sub_font, sub_lines, sub_lh, sub_h = fit_text_block(subtitle, content_w, int(height * 0.10), int(unit * 0.042), int(unit * 0.026), bold=True, custom_font=custom_font, max_lines=2, line_spacing=1.18)
    gap = int(unit * 0.026) if subtitle else 0
    total_h = title_h + gap + sub_h
    safe_bottom = _safe_bottom(height, ratio, "punch")
    y = height - safe_bottom - int(margin * 0.30) - total_h
    draw = ImageDraw.Draw(canvas, "RGBA")
    inner_stroke = max(4, int(title_size * 0.060))
    outer_stroke = max(8, int(title_size * 0.125))
    # 斜切強調色底條（標題區）
    bar_top = y - int(unit * 0.030)
    draw.polygon([(margin - 10, bar_top), (margin + int(content_w * 0.36), bar_top), (margin + int(content_w * 0.36) - 26, bar_top + max(10, int(unit * 0.014))), (margin - 10, bar_top + max(10, int(unit * 0.014)))], fill=(*accent, 255))
    for segs in seg_lines:
        lw = segments_width(title_font, segs)
        draw_rich_line(draw, margin, y, segs, title_font, stroke_width=inner_stroke, stroke_fill=(0, 0, 0, 255), outer_stroke=(outer_stroke, (*accent, 255)))
        y += title_lh
    if subtitle:
        y += gap
        for line in sub_lines:
            draw.text((margin + 2, y + 2), line, font=sub_font, fill=(0, 0, 0, 200), stroke_width=3, stroke_fill=(0, 0, 0, 210))
            draw.text((margin, y), line, font=sub_font, fill=(255, 255, 255, 250), stroke_width=3, stroke_fill=(0, 0, 0, 220))
            y += sub_lh
    if brand:
        paste_logo(canvas, logo_path, brand, "top-left", int(height * 0.052), margin, custom_font, accent)
    return canvas.convert("RGB")


def render_suspense(frame: Image.Image, ratio: str, title: str, subtitle: str, brand: str, logo_path: str | None, custom_font: str | None, accent: tuple[int, int, int], hl_color: tuple[int, int, int], highlight: str, badge: str, hook: str, focus: tuple[float, float]) -> Image.Image:
    width, height = RATIOS[ratio]
    unit = min(width, height)
    margin = int(width * 0.06)
    right_reserve = int(width * 0.10) if ratio == "9:16" else 0
    base = crop_cover(frame, width, height, zoom=1.08, focus=focus)
    base = ImageEnhance.Color(base).enhance(0.70)
    base = ImageEnhance.Contrast(base).enhance(1.20)
    base = ImageEnhance.Brightness(base).enhance(0.80)
    base = ImageEnhance.Sharpness(base).enhance(1.10)
    # 冷色調
    cool = Image.new("RGB", base.size, (12, 28, 44))
    base = Image.blend(base, cool, 0.16)
    canvas = add_vignette(base, 0.78)
    canvas = Image.alpha_composite(canvas, band_gradient((width, height), 0.45, 1.0, 0, 225, curve=1.3))

    red = (255, 70, 60)
    draw_badge(canvas, badge, "top-left", margin, accent, custom_font, unit, angle=-3.0)

    content_w = width - margin * 2 - right_reserve
    center_x = margin + content_w / 2.0

    # 頂部眉題／鉤子
    eyebrow = hook or brand
    if eyebrow:
        efont = load_font(max(28, int(unit * 0.032)), bold=True, custom=custom_font)
        lines = wrap_text(eyebrow, efont, content_w - 80)
        ey = int(margin * 1.0)
        edraw = ImageDraw.Draw(canvas, "RGBA")
        for line in lines:
            lw = efont.getlength(line)
            edraw.text((center_x - lw / 2 + 2, ey + 2), line, font=efont, fill=(0, 0, 0, 190))
            edraw.text((center_x - lw / 2, ey), line, font=efont, fill=(226, 232, 240, 230))
            ey += int(unit * 0.044)
        edraw.rectangle([center_x - int(unit * 0.03), ey + 6, center_x + int(unit * 0.03), ey + 6 + max(3, int(unit * 0.005))], fill=(*red, 255))

    title_font, seg_lines, title_lh, title_h, title_size = fit_rich_block(title or "封面標題", highlight, content_w, int(height * 0.36), int(unit * 0.128), int(unit * 0.072), custom_font=custom_font, max_lines=4, line_spacing=1.14, base_color=(245, 247, 250), hl_color=red)
    sub_font, sub_lines, sub_lh, sub_h = fit_text_block(subtitle, content_w, int(height * 0.10), int(unit * 0.036), int(unit * 0.024), bold=False, custom_font=custom_font, max_lines=2, line_spacing=1.22)
    gap = int(unit * 0.030) if subtitle else 0
    total_h = title_h + gap + sub_h
    anchor = int(height * 0.58)
    y = anchor - total_h // 2
    y = max(int(height * 0.26), min(y, height - _safe_bottom(height, ratio, "suspense") - margin - total_h))
    draw = ImageDraw.Draw(canvas, "RGBA")
    stroke_w = max(3, int(title_size * 0.05))
    # 上方細強調線
    draw.rectangle([center_x - int(unit * 0.055), y - int(unit * 0.035), center_x + int(unit * 0.055), y - int(unit * 0.035) + max(4, int(unit * 0.006))], fill=(*red, 240))
    for segs in seg_lines:
        lw = segments_width(title_font, segs)
        draw_rich_line(draw, center_x - lw / 2.0, y, segs, title_font, stroke_width=stroke_w, stroke_fill=(0, 0, 0, 255), shadow=(0, int(title_size * 0.05)), shadow_fill=(0, 0, 0, 150), shadow_stroke=(0, 0, 0, 180))
        y += title_lh
    if subtitle:
        y += gap
        for line in sub_lines:
            lw = sub_font.getlength(line)
            draw.text((center_x - lw / 2 + 2, y + 2), line, font=sub_font, fill=(0, 0, 0, 200))
            draw.text((center_x - lw / 2, y), line, font=sub_font, fill=(205, 216, 228, 240))
            y += sub_lh
    if brand and brand != eyebrow:
        bfont = load_font(max(22, int(unit * 0.024)), bold=True, custom=custom_font)
        bw = bfont.getlength(brand)
        draw.text((center_x - bw / 2, height - int(margin * 1.05)), brand, font=bfont, fill=(210, 218, 228, 170))
    return canvas.convert("RGB")


def fit_single_line(text: str, max_width: int, start_size: int, min_size: int, bold: bool = True, custom_font: str | None = None) -> tuple[Any, int]:
    """單行字級擬合：由 start_size 每次 -4px 直到寬度不超過 max_width。"""
    size = start_size
    while size > min_size:
        font = load_font(size, bold=bold, custom=custom_font)
        if font.getlength(text) <= max_width:
            break
        size -= 4
    size = max(min_size, size)
    return load_font(size, bold=bold, custom=custom_font), size


def convert_variant(text: str, variant: str) -> str:
    """簡繁轉換（zhconv 優先；無套件時退回小型字元表）。品牌名不呼叫此函式。"""
    if not text:
        return text
    if variant not in ("zh-Hant", "zh-Hans"):
        return text
    target = "zh-cn" if variant == "zh-Hans" else "zh-hant"
    try:
        import zhconv  # type: ignore
        return zhconv.convert(text, target)
    except Exception:
        pass
    try:
        import opencc  # type: ignore
        cc = opencc.OpenCC("t2s" if variant == "zh-Hans" else "s2t")
        return cc.convert(text)
    except Exception:
        pass
    fallback_t2s = str.maketrans("別蓋電費這說會過還進開關頭體國際認證殼層熱溫柔點擊選單雙擊", "别盖电费这说会过还进开关头体国际认证壳层热温柔点击选单双击")
    if variant == "zh-Hans":
        return text.translate(fallback_t2s)
    return text


def render_faceoff(frame: Image.Image, ratio: str, title: str, line2: str, eyebrow: str, brand: str, logo_path: str | None, custom_font: str | None, accent: tuple[int, int, int], hl_color: tuple[int, int, int], focus: tuple[float, float] | None = None) -> tuple[Image.Image, dict[str, Any]]:
    """對立大字報（faceoff）：左右人物對峙背景＋頂部小字品類＋中央兩行痛點巨字＋底部品牌；無徽章、無賣點副標。"""
    width, height = RATIOS[ratio]
    unit = min(width, height)
    margin = int(width * 0.055)
    content_w = width - margin * 2
    default_focus = {"9:16": (0.5, 0.50), "3:4": (0.5, 0.42), "4:5": (0.5, 0.45), "16:9": (0.5, 0.33), "1:1": (0.5, 0.36), "2.35:1": (0.5, 0.33), "21:9": (0.5, 0.33), "1.91:1": (0.5, 0.33)}.get(ratio, (0.5, 0.5))
    used_focus = focus or default_focus
    base = crop_cover(frame, width, height, zoom=1.0, focus=used_focus)
    base = ImageEnhance.Contrast(base).enhance(1.12)
    base = ImageEnhance.Color(base).enhance(1.12)
    base = ImageEnhance.Sharpness(base).enhance(1.18)
    canvas = add_vignette(base, 0.32)
    canvas = Image.alpha_composite(canvas, band_gradient((width, height), 0.0, 0.16, 110, 0))
    canvas = Image.alpha_composite(canvas, band_gradient((width, height), 0.40, 0.62, 0, 110))
    canvas = Image.alpha_composite(canvas, band_gradient((width, height), 0.62, 1.0, 110, 228, curve=1.15))
    draw = ImageDraw.Draw(canvas, "RGBA")
    center_x = width / 2.0

    # 頂部小字分類標籤（如「充電器」）
    top_y = int(height * 0.066)
    eyebrow_bottom = top_y
    if eyebrow.strip():
        e_size = max(30, int(unit * 0.050))
        e_font = load_font(e_size, bold=True, custom=custom_font)
        spacing = int(e_size * 0.22)
        chars = [c for c in eyebrow.strip() if not c.isspace()]
        widths = [e_font.getlength(ch) for ch in chars]
        total_w = sum(widths) + spacing * max(0, len(chars) - 1)
        ex = center_x - total_w / 2.0
        for ch, cw in zip(chars, widths):
            draw.text((ex + 2, top_y + 2), ch, font=e_font, fill=(0, 0, 0, 200))
            draw.text((ex, top_y), ch, font=e_font, fill=(255, 255, 255, 242))
            ex += cw + spacing
        line_w = int(unit * 0.075)
        line_h = max(3, int(unit * 0.0045))
        ly = top_y + int(e_size * 0.55)
        gap = int(unit * 0.020)
        draw.rectangle([center_x - total_w / 2 - gap - line_w, ly, center_x - total_w / 2 - gap, ly + line_h], fill=(255, 255, 255, 155))
        draw.rectangle([center_x + total_w / 2 + gap, ly, center_x + total_w / 2 + gap + line_w, ly + line_h], fill=(255, 255, 255, 155))
        draw.rectangle([center_x - max(3, int(unit * 0.006)), top_y + int(e_size * 1.16), center_x + max(3, int(unit * 0.006)), top_y + int(e_size * 1.16) + max(3, int(unit * 0.004))], fill=(*accent, 240))
        eyebrow_bottom = top_y + int(e_size * 1.40)

    # 中央兩行痛點大字
    line1 = (title or "").strip()
    line2 = (line2 or "").strip()
    size1_start = int(unit * (0.215 if ratio != "16:9" else 0.190))
    font1, size1 = fit_single_line(line1, content_w, size1_start, int(unit * 0.130), custom_font=custom_font)
    font2, size2 = (None, 0)
    if line2:
        size2_start = int(unit * (0.110 if ratio != "16:9" else 0.100))
        font2, size2 = fit_single_line(line2, content_w, size2_start, int(unit * 0.066), custom_font=custom_font)
    lh1 = int(size1 * 1.06)
    lh2 = int(size2 * 1.14) if font2 else 0
    gap = int(size1 * 0.10) if font2 else 0
    total_h = lh1 + gap + lh2
    anchor_frac = {"9:16": 0.690, "3:4": 0.655, "4:5": 0.680, "16:9": 0.600, "1:1": 0.650, "2.35:1": 0.610, "21:9": 0.610, "1.91:1": 0.610}.get(ratio, 0.650)
    y = int(height * anchor_frac) - total_h // 2
    min_y = eyebrow_bottom + int(height * 0.035)
    max_y = height - int(height * 0.118) - total_h
    y = max(min_y, min(y, max_y))

    def draw_center_line(text: str, font: Any, size: int, cy: int, fill: tuple[int, int, int], stroke_ratio: float = 0.085) -> None:
        tw = font.getlength(text)
        x = center_x - tw / 2.0
        sw = max(4, int(size * stroke_ratio))
        sh = max(3, int(size * 0.050))
        draw.text((x, cy + sh), text, font=font, fill=(0, 0, 0, 195), stroke_width=sw, stroke_fill=(0, 0, 0, 215))
        draw.text((x, cy), text, font=font, fill=(*fill, 255), stroke_width=sw, stroke_fill=(0, 0, 0, 255))

    draw_center_line(line1, font1, size1, y, (255, 255, 255), 0.085)
    y += lh1
    if font2:
        y += gap
        draw_center_line(line2, font2, size2, y, hl_color, 0.095)

    # 底部品牌（固定不變）
    if brand.strip():
        b_size = max(24, int(unit * 0.032))
        b_font = load_font(b_size, bold=True, custom=custom_font)
        bw = b_font.getlength(brand)
        bx = center_x - bw / 2.0
        by = height - int(height * 0.042) - b_size
        draw.rectangle([center_x - int(unit * 0.055), by - int(unit * 0.020), center_x + int(unit * 0.055), by - int(unit * 0.020) + max(3, int(unit * 0.004))], fill=(255, 255, 255, 125))
        draw.text((bx + 2, by + 2), brand, font=b_font, fill=(0, 0, 0, 190))
        draw.text((bx, by), brand, font=b_font, fill=(255, 255, 255, 236))
    meta = {"titleFontPx": size1, "line2FontPx": size2, "titleLineCount": 2 if font2 else 1, "focus": used_focus}
    return canvas.convert("RGB"), meta


def render_style(frame: Image.Image, ratio: str, style: str, title: str, subtitle: str, brand: str, logo_path: str | None, custom_font: str | None, accent: tuple[int, int, int], *, hl_color: tuple[int, int, int] = DEFAULT_HIGHLIGHT, highlight: str = "", badge: str = "", hook: str = "", focus: tuple[float, float] | None = None, line2: str = "", eyebrow: str = "") -> tuple[Image.Image, dict[str, Any]]:
    width, height = RATIOS[ratio]
    meta: dict[str, Any] = {}
    if style == "faceoff":
        return render_faceoff(frame, ratio, title, line2, eyebrow, brand, logo_path, custom_font, accent, hl_color, focus)
    if style in LEGACY_STYLES:
        return render_legacy(frame, ratio, style, title, subtitle, brand, logo_path, custom_font, accent), meta
    if style == "viral":
        f = focus or (0.5, 0.42)
        img = render_viral(frame, ratio, title, subtitle, brand, logo_path, custom_font, accent, hl_color, highlight, badge, hook, f)
        # 取標題字級供縮圖檢查
        title_font, _segs, _lh, _h, size = fit_rich_block(title or "封面標題", highlight, width - int(width * 0.055) * 2 - (int(width * 0.12) if ratio == "9:16" else 0), int(height * 0.30), int(min(width, height) * 0.132), int(min(width, height) * 0.072), custom_font=custom_font, max_lines=3, line_spacing=1.10)
        meta.update({"titleFontPx": size, "titleLineCount": len(_segs), "focus": f})
        return img, meta
    if style == "punch":
        f = focus or (0.5, 0.36)
        img = render_punch(frame, ratio, title, subtitle, brand, logo_path, custom_font, accent, hl_color, highlight, badge, hook, f)
        title_font, _segs, _lh, _h, size = fit_rich_block(title or "封面標題", highlight, width - int(width * 0.055) * 2 - (int(width * 0.10) if ratio == "9:16" else 0), int(height * 0.33), int(min(width, height) * 0.150), int(min(width, height) * 0.080), custom_font=custom_font, max_lines=3, line_spacing=1.08)
        meta.update({"titleFontPx": size, "titleLineCount": len(_segs), "focus": f})
        return img, meta
    if style == "suspense":
        f = focus or (0.5, 0.45)
        img = render_suspense(frame, ratio, title, subtitle, brand, logo_path, custom_font, accent, hl_color, highlight, badge, hook, f)
        title_font, _segs, _lh, _h, size = fit_rich_block(title or "封面標題", highlight, width - int(width * 0.06) * 2 - (int(width * 0.10) if ratio == "9:16" else 0), int(height * 0.36), int(min(width, height) * 0.128), int(min(width, height) * 0.072), custom_font=custom_font, max_lines=4, line_spacing=1.14)
        meta.update({"titleFontPx": size, "titleLineCount": len(_segs), "focus": f})
        return img, meta
    raise ValueError(f"unknown style: {style}")


def build_contact_sheet(outputs: list[dict[str, Any]], out_path: Path, custom_font: str | None) -> str | None:
    items = [o for o in outputs if Path(o["path"]).exists()]
    if not items:
        return None
    thumb_h = 400
    cells: list[tuple[Image.Image, str]] = []
    for o in items:
        im = Image.open(o["path"]).convert("RGB")
        ratio = thumb_h / im.height
        im = im.resize((max(1, int(im.width * ratio)), thumb_h), Image.Resampling.LANCZOS)
        cells.append((im, f"{o['style']} · {o['ratio']}"))
    pad = 18
    label_h = 44
    cols = min(4, len(cells))
    rows = math.ceil(len(cells) / cols)
    col_widths = []
    for c in range(cols):
        col_items = cells[c::cols]
        col_widths.append(max(im.width for im, _ in col_items))
    sheet_w = sum(col_widths) + pad * (cols + 1)
    sheet_h = rows * (thumb_h + label_h + pad) + pad
    sheet = Image.new("RGB", (sheet_w, sheet_h), (18, 19, 23))
    draw = ImageDraw.Draw(sheet)
    font = load_font(22, bold=True, custom=custom_font)
    for idx, (im, label) in enumerate(cells):
        r = idx % rows
        c = idx // rows
        x = pad + sum(col_widths[:c]) + pad * c + (col_widths[c] - im.width) // 2
        y = pad + r * (thumb_h + label_h + pad)
        sheet.paste(im, (x, y))
        draw.text((x, y + thumb_h + 8), label, font=font, fill=(226, 230, 238))
    sheet.save(out_path, quality=90, optimize=True)
    return str(out_path)


def main() -> int:
    configure_utf8()
    parser = argparse.ArgumentParser(description="T-009 封面排版：classic／impact／concept＋短視頻爆款 viral／punch／suspense 多比例封面。")
    parser.add_argument("--brief", type=Path, help="coverBrief.json 路徑")
    parser.add_argument("--outDir", type=Path, help="封面輸出目錄；預設 coverBrief 所在目錄")
    parser.add_argument("--frame", type=Path, help="指定候選影格（覆寫 brief）")
    parser.add_argument("--background", type=Path, help="AI 生成／自訂無字背景圖（覆寫候選影格；文字仍由 PIL 排版）")
    parser.add_argument("--title", default=None, help="封面主標題（覆寫 brief；短視頻建議 4–10 字）")
    parser.add_argument("--subtitle", default=None, help="封面副標題（覆寫 brief）")
    parser.add_argument("--brand", default=None, help="品牌名（覆寫 brief）")
    parser.add_argument("--logo", type=Path, help="品牌 Logo 圖片路徑（覆寫 brief）")
    parser.add_argument("--highlight", default=None, help="主標題中要放大的關鍵詞（2–4 字；覆寫 brief）")
    parser.add_argument("--badge", default=None, help="徽章短語（2–4 字，如 必看／反轉／避坑；覆寫 brief）")
    parser.add_argument("--hook", default=None, help="頂部鉤子（≤12 字，如 沒想到結局是…；覆寫 brief）")
    parser.add_argument("--eyebrow", default=None, help="頂部小字分類標籤（faceoff 用，如 充電器；覆寫 brief）")
    parser.add_argument("--line2", default=None, help="第二行痛點大字（faceoff 用，如 枕頭蓋一晚會出事；覆寫 brief）")
    parser.add_argument("--variants", default="", help="簡繁版本：zh-Hant,zh-Hans（可簡寫 trad,simp）；多版本時輸出 _trad／_simp 後綴")
    parser.add_argument("--styles", default="faceoff,viral,punch,suspense", help="風格列表，逗號分隔，或 all")
    parser.add_argument("--ratios", default="", help="比例列表，逗號分隔；預設 brief 建議比例")
    parser.add_argument("--accent", default=None, help="強調色 hex（預設 brief accentColor 或 #ff3b30；舊三風格預設 #c8a24a）")
    parser.add_argument("--highlightColor", default=None, help="關鍵詞高亮色 hex（預設 brief highlightColor 或 #ffe14d）")
    parser.add_argument("--focus", default="", help="裁切焦點 x,y（0–1；例 0.5,0.40）；省略時各風格用預設焦點")
    parser.add_argument("--font", help="自訂中文字型路徑")
    parser.add_argument("--noThumbs", action="store_true", help="不輸出 200px 縮圖預覽")
    args = parser.parse_args()

    if not args.brief:
        raise RuntimeError("需要 --brief <coverBrief.json>（由 prepareBgmCover.py 產生）")
    brief_path = args.brief.resolve()
    if not brief_path.exists():
        raise RuntimeError(f"找不到 coverBrief.json：{brief_path}")
    brief = json.loads(brief_path.read_text(encoding="utf-8-sig"))
    out_dir = args.outDir.resolve() if args.outDir else brief_path.parent
    make_out = out_dir / "covers" if out_dir.name.lower() != "covers" else out_dir
    make_out.mkdir(parents=True, exist_ok=True)

    frame_path: Path | None = args.background.resolve() if args.background else (args.frame.resolve() if args.frame else None)
    if not frame_path:
        recommended = brief.get("recommendedFrame") or {}
        if recommended.get("path"):
            frame_path = Path(recommended["path"])
        elif brief.get("candidateFrames"):
            frame_path = Path(brief["candidateFrames"][0]["path"])
    if not frame_path or not frame_path.exists():
        raise RuntimeError("找不到封面候選影格：請提供 --frame 或確認 coverBrief.json 的 candidateFrames")

    title = args.title if args.title is not None else brief.get("title", "")
    subtitle = args.subtitle if args.subtitle is not None else brief.get("subtitle", "")
    brand = args.brand if args.brand is not None else brief.get("brand", "")
    highlight = args.highlight if args.highlight is not None else brief.get("highlight", "")
    badge = args.badge if args.badge is not None else brief.get("badge", "")
    hook = args.hook if args.hook is not None else brief.get("hook", "")
    eyebrow = args.eyebrow if args.eyebrow is not None else brief.get("eyebrow", "")
    line2 = args.line2 if args.line2 is not None else brief.get("line2", "")
    variants_raw = args.variants or brief.get("variants") or "zh-Hant"
    if isinstance(variants_raw, list):
        variant_tokens = [str(v) for v in variants_raw]
    else:
        variant_tokens = [v.strip() for v in str(variants_raw).split(",") if v.strip()]
    variants: list[str] = []
    for v in variant_tokens:
        vl = v.lower()
        if vl in ("zh-hans", "zh-cn", "hans", "simp", "s", "簡", "简"):
            variants.append("zh-Hans")
        elif vl in ("zh-hant", "zh-tw", "zh-hk", "hant", "trad", "t", "繁"):
            variants.append("zh-Hant")
    variants = list(dict.fromkeys(variants)) or ["zh-Hant"]
    logo_path = str(args.logo.resolve()) if args.logo else brief.get("logoPath")
    if not title:
        title = "影片標題"
    styles_raw = args.styles.strip()
    styles = ALL_STYLES[:] if styles_raw == "all" else [s.strip() for s in styles_raw.split(",") if s.strip()]
    styles = [s for s in styles if s in ALL_STYLES]
    ratios = [r.strip() for r in args.ratios.split(",") if r.strip()] if args.ratios else (brief.get("suggestedRatios") or ["9:16", "3:4", "16:9"])
    ratios = [r for r in ratios if r in RATIOS]
    accent_viral = parse_color(args.accent or brief.get("accentColor") or "#ff3b30")
    accent_legacy = parse_color(args.accent or "#c8a24a", fallback=(200, 162, 74))
    hl_color = parse_color(args.highlightColor or brief.get("highlightColor") or "#ffe14d", fallback=DEFAULT_HIGHLIGHT)
    focus: tuple[float, float] | None = None
    if args.focus.strip():
        try:
            fx, fy = [float(v.strip()) for v in args.focus.split(",")[:2]]
            focus = (max(0.0, min(1.0, fx)), max(0.0, min(1.0, fy)))
        except Exception:
            focus = None

    frame = Image.open(frame_path).convert("RGB")
    outputs: list[dict[str, Any]] = []
    thumbs_dir = make_out / "thumbs"
    if not args.noThumbs:
        thumbs_dir.mkdir(parents=True, exist_ok=True)
    for style in styles:
        accent = accent_legacy if style in LEGACY_STYLES else accent_viral
        for ratio in ratios:
            for variant in variants:
                v_title = convert_variant(title, variant)
                v_line2 = convert_variant(line2, variant)
                v_eyebrow = convert_variant(eyebrow, variant)
                v_subtitle = convert_variant(subtitle, variant)
                v_badge = convert_variant(badge, variant)
                v_hook = convert_variant(hook, variant)
                try:
                    result, meta = render_style(frame, ratio, style, v_title, v_subtitle, brand, logo_path, args.font, accent, hl_color=hl_color, highlight=convert_variant(highlight, variant), badge=v_badge, hook=v_hook, focus=focus, line2=v_line2, eyebrow=v_eyebrow)
                except Exception as exc:  # noqa: BLE001
                    print(f"[warn] 風格 {style}／{ratio} 生成失敗：{exc}", file=sys.stderr)
                    continue
                safe_ratio = ratio.replace(":", "x")
                suffix = ""
                if len(variants) > 1:
                    suffix = "_trad" if variant == "zh-Hant" else "_simp"
                target = make_out / f"cover_{style}_{safe_ratio}{suffix}.jpg"
                result.save(target, quality=93, optimize=True)
                item: dict[str, Any] = {"style": style, "ratio": ratio, "variant": variant, "path": str(target), "width": result.width, "height": result.height, "title": v_title, "line2": v_line2, "eyebrow": v_eyebrow}
                item.update(meta)
                if not args.noThumbs:
                    thumb_w = 200
                    thumb_h = max(1, int(result.height * thumb_w / result.width))
                    thumb = result.resize((thumb_w, thumb_h), Image.Resampling.LANCZOS)
                    thumb_path = thumbs_dir / f"thumb_{style}_{safe_ratio}{suffix}.jpg"
                    thumb.save(thumb_path, quality=88, optimize=True)
                    item["thumbPath"] = str(thumb_path)
                    title_px = item.get("titleFontPx")
                    if title_px:
                        px_at_thumb = round(title_px * thumb_w / result.width, 1)
                        item["thumbTitlePx"] = px_at_thumb
                        item["titleSizeRatio"] = round(title_px / min(result.width, result.height), 4)
                        item["thumbReadable"] = (title_px / min(result.width, result.height)) >= 0.08
                        if item.get("line2FontPx"):
                            item["line2SizeRatio"] = round(item["line2FontPx"] / min(result.width, result.height), 4)
                outputs.append(item)
                vtag = f"｜{variant}" if len(variants) > 1 else ""
                print(f"[T-009] 封面：{target}（{result.width}×{result.height}）{vtag}" + (f"｜標題字級 {item.get('titleFontPx')}px｜縮圖可讀 {item.get('thumbReadable')}" if item.get("titleFontPx") else ""))

    sheet_path = build_contact_sheet(outputs, make_out / "coverSheet.jpg", args.font)
    manifest = {
        "skill": "T-telaPipeline（T-009）",
        "generator": "makeCover.py",
        "generatedAt": datetime.now().isoformat(timespec="seconds"),
        "frame": str(frame_path),
        "title": title,
        "subtitle": subtitle,
        "brand": brand,
        "highlight": highlight,
        "eyebrow": eyebrow,
        "line2": line2,
        "variants": variants,
        "badge": badge,
        "hook": hook,
        "accent": "#%02x%02x%02x" % accent_viral,
        "highlightColor": "#%02x%02x%02x" % hl_color,
        "focus": focus,
        "outputs": outputs,
        "contactSheet": sheet_path,
        "safeArea": {"vertical": {"bottomReserve": "15–16%", "rightReserve": "12%"}, "note": "viral／punch／suspense／faceoff 已按比例預留平台 UI 安全區"},
    }
    (make_out / "coverManifest.json").write_text(json.dumps(manifest, ensure_ascii=False, indent=2), encoding="utf-8")
    print(f"[T-009] 封面清單：{make_out / 'coverManifest.json'}")
    if sheet_path:
        print(f"[T-009] 封面總覽：{sheet_path}")
    return 0


if __name__ == "__main__":
    try:
        raise SystemExit(main())
    except Exception as exc:  # noqa: BLE001
        print(f"[error] {exc}", file=sys.stderr)
        raise SystemExit(1)