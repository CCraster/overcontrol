#!/usr/bin/env python3
"""
HD-2D Chroma-Key Extraction, Spill Suppression & Frame-Alignment Pipeline for OVERCONTROL.

Uses ffmpeg (decode/encode PNG & WebP) + numpy + scipy.ndimage (zero Pillow dependency).
Produces crisp, halo-free, baseline-aligned RGBA WebP sprite atlases in public/assets/hd2d/
plus dark-checkerboard visual audit sheets in a scratch directory.
"""
from __future__ import annotations

import json
import os
import subprocess
import sys
from pathlib import Path
from typing import Dict, List, Tuple

import numpy as np
from scipy import ndimage

FFMPEG = os.environ.get("OVERCONTROL_FFMPEG", "ffmpeg")
FFPROBE = os.environ.get("OVERCONTROL_FFPROBE", "ffprobe")


def probe_image_size(path: Path) -> Tuple[int, int]:
    cmd = [
        FFPROBE,
        "-v",
        "error",
        "-select_streams",
        "v:0",
        "-show_entries",
        "stream=width,height",
        "-of",
        "csv=p=0:s=x",
        str(path),
    ]
    out = subprocess.check_output(cmd, text=True).strip()
    w, h = out.split("x")
    return int(w), int(h)


def load_rgb(path: Path) -> np.ndarray:
    w, h = probe_image_size(path)
    cmd = [
        FFMPEG,
        "-v",
        "error",
        "-i",
        str(path),
        "-f",
        "rawvideo",
        "-pix_fmt",
        "rgb24",
        "-",
    ]
    raw = subprocess.check_output(cmd)
    arr = np.frombuffer(raw, dtype=np.uint8).reshape((h, w, 3))
    return arr


def save_rgba(arr: np.ndarray, out_path: Path, quality: int = 92, lossless: bool = False) -> None:
    out_path.parent.mkdir(parents=True, exist_ok=True)
    h, w, c = arr.shape
    assert c == 4
    cmd = [
        FFMPEG,
        "-y",
        "-v",
        "error",
        "-f",
        "rawvideo",
        "-pix_fmt",
        "rgba",
        "-s",
        f"{w}x{h}",
        "-i",
        "-",
    ]
    if out_path.suffix.lower() == ".webp":
        cmd += ["-c:v", "libwebp"]
        if lossless:
            cmd += ["-lossless", "1", "-compression_level", "5"]
        else:
            cmd += ["-lossless", "0", "-quality", str(quality), "-compression_level", "5"]
    else:
        cmd += ["-c:v", "png"]
    cmd.append(str(out_path))
    subprocess.run(cmd, input=arr.astype(np.uint8).tobytes(), check=True)


def chroma_key_green(rgb_u8: np.ndarray, lo: float = 0.09, hi: float = 0.30) -> np.ndarray:
    """
    Broadcast-grade green screen extraction + edge green-spill neutralization.
    Protects cyan LEDs (b >= g), amber hardhats (r > g), crimson optics (r > g),
    and weathered ceramic/steel (r ~= g ~= b).
    """
    rgb = rgb_u8.astype(np.float32) / 255.0
    r = rgb[:, :, 0]
    g = rgb[:, :, 1]
    b = rgb[:, :, 2]

    rb_max = np.maximum(r, b)
    g_excess = g - rb_max

    # Smooth matte ramp from pure #00FF00 background (g_excess ~= 1.0) to dark ink edge
    alpha = np.clip((hi - g_excess) / max(1e-5, hi - lo), 0.0, 1.0)

    # Also treat strongly bright green JPEG ringing near edges as transparent
    very_green = (g_excess > 0.22) & (g > 0.45)
    alpha = np.where(very_green, 0.0, alpha)

    # Remove tiny isolated speckle islands in the background
    fg_mask = alpha > 0.25
    labeled, num = ndimage.label(fg_mask)
    if num > 1:
        sizes = ndimage.sum(fg_mask, labeled, range(1, num + 1))
        min_keep = max(400, int(rgb.shape[0] * rgb.shape[1] * 0.0005))
        keep_ids = np.where(np.asarray(sizes) >= min_keep)[0] + 1
        clean_fg = np.isin(labeled, keep_ids)
        # Dilate clean_fg by 2px so soft anti-aliased fringes around valid sprites stay intact
        clean_fg_dilated = ndimage.binary_dilation(clean_fg, iterations=2)
        alpha = np.where(clean_fg_dilated, alpha, 0.0)

    # Identify pixels near any transparency (within 4px) for aggressive green-spill removal
    bg_region = alpha < 0.65
    near_bg = ndimage.binary_dilation(bg_region, iterations=4)

    # Spill suppression: clamp green channel cleanly to max(r, b) along outer & interior cutout borders,
    # and softly suppress any subtle green bounce globally.
    g_clamped = np.minimum(g, rb_max * 0.98)
    g_soft = np.minimum(g, rb_max + 0.04)
    g_out = np.where(near_bg, g_clamped, np.where(g_excess > 0.04, g_soft, g))

    # For semi-transparent ink-border pixels, neutralize green-screen RGB contamination
    # so the dark ink contour stays deep neutral charcoal instead of pale washed-out grey.
    edge_band = (alpha > 0.01) & (alpha < 0.92)
    r_out = np.where(edge_band, r * (0.35 + 0.65 * alpha), r)
    g_out = np.where(edge_band, g_out * (0.30 + 0.70 * alpha), g_out)
    b_out = np.where(edge_band, b * (0.35 + 0.65 * alpha), b)

    # Zero RGB on fully transparent pixels so bilinear texture sampling never bleeds hidden green!
    opaque_any = alpha > 0.02
    r_out = np.where(opaque_any, r_out, 0.0)
    g_out = np.where(opaque_any, g_out, 0.0)
    b_out = np.where(opaque_any, b_out, 0.0)
    alpha = np.where(opaque_any, alpha, 0.0)

    rgba = np.stack([r_out, g_out, b_out, alpha], axis=-1)
    return np.clip(np.round(rgba * 255.0), 0, 255).astype(np.uint8)


def resize_rgba(img: np.ndarray, new_w: int, new_h: int) -> np.ndarray:
    """Premultiplied-alpha high-quality bicubic resize using scipy.ndimage.zoom."""
    h, w, _ = img.shape
    if w == new_w and h == new_h:
        return img.copy()
    f = img.astype(np.float32) / 255.0
    a = f[:, :, 3:4]
    premul = np.concatenate([f[:, :, :3] * a, a], axis=-1)
    zy = new_h / float(h)
    zx = new_w / float(w)
    zoomed = ndimage.zoom(premul, (zy, zx, 1.0), order=3, mode="nearest")
    zoomed = np.clip(zoomed, 0.0, 1.0)
    za = zoomed[:, :, 3:4]
    rgb = np.where(za > 0.015, zoomed[:, :, :3] / np.maximum(za, 0.015), 0.0)
    rgb = np.clip(rgb, 0.0, 1.0)
    za = np.where(za > 0.015, za, 0.0)
    out = np.concatenate([rgb, za], axis=-1)
    return np.clip(np.round(out * 255.0), 0, 255).astype(np.uint8)


def split_horizontal_frames(rgba: np.ndarray, expected_count: int) -> List[Tuple[int, int, int, int]]:
    """Find N cleanly separated horizontal sprite bounding boxes (x0, y0, x1, y1)."""
    alpha = rgba[:, :, 3] > 28
    col_has = alpha.sum(axis=0) > 4

    # Close tiny 1-2px horizontal gaps inside a single character
    col_has = ndimage.binary_closing(col_has, structure=np.ones(9))
    spans: List[Tuple[int, int]] = []
    in_span = False
    start = 0
    for x, val in enumerate(col_has):
        if val and not in_span:
            in_span = True
            start = x
        elif not val and in_span:
            in_span = False
            if x - start > 30:
                spans.append((start, x))
    if in_span and len(col_has) - start > 30:
        spans.append((start, len(col_has)))

    # Fallback: if two adjacent sprites barely touched, split by local minima around expected bands
    if len(spans) != expected_count:
        w = rgba.shape[1]
        step = w / expected_count
        spans = []
        col_density = alpha.sum(axis=0).astype(np.float32)
        cuts = [0]
        for k in range(1, expected_count):
            center = int(round(k * step))
            lo = max(1, int(center - step * 0.22))
            hi = min(w - 1, int(center + step * 0.22))
            cut = lo + int(np.argmin(col_density[lo:hi]))
            cuts.append(cut)
        cuts.append(w)
        for k in range(expected_count):
            sub = alpha[:, cuts[k] : cuts[k + 1]]
            xs = np.where(sub.any(axis=0))[0]
            if len(xs) > 0:
                spans.append((cuts[k] + int(xs[0]), cuts[k] + int(xs[-1]) + 1))

    boxes: List[Tuple[int, int, int, int]] = []
    for x0, x1 in spans:
        sub = alpha[:, x0:x1]
        ys = np.where(sub.any(axis=1))[0]
        xs = np.where(sub.any(axis=0))[0]
        if len(ys) == 0 or len(xs) == 0:
            continue
        bx0 = x0 + int(xs[0])
        bx1 = x0 + int(xs[-1]) + 1
        by0 = int(ys[0])
        by1 = int(ys[-1]) + 1
        boxes.append((bx0, by0, bx1, by1))
    return boxes


def pack_uniform_sheet(
    rgba: np.ndarray,
    boxes: List[Tuple[int, int, int, int]],
    cell_w: int,
    cell_h: int,
    align_mode: str = "foot_com",
    margin_ratio: float = 0.05,
) -> np.ndarray:
    """
    Pack N sprite frames into (N * cell_w) x cell_h sheet using ONE uniform scale across all frames
    so characters never pop or resize between frames, with consistent baseline & horizontal anchor.
    """
    max_bw = max(b[2] - b[0] for b in boxes)
    max_bh = max(b[3] - b[1] for b in boxes)

    usable_w = cell_w * (1.0 - 2 * margin_ratio)
    usable_h = cell_h * (1.0 - 2 * margin_ratio)
    scale = min(usable_w / max_bw, usable_h / max_bh)

    sheet = np.zeros((cell_h, cell_w * len(boxes), 4), dtype=np.uint8)
    bottom_target = int(round(cell_h * (1.0 - margin_ratio)))

    for idx, (x0, y0, x1, y1) in enumerate(boxes):
        crop = rgba[y0:y1, x0:x1]
        cw, ch = x1 - x0, y1 - y0
        nw = max(1, int(round(cw * scale)))
        nh = max(1, int(round(ch * scale)))
        resized = resize_rgba(crop, nw, nh)

        if align_mode == "foot_com":
            # Align horizontal center-of-mass of upper torso (top 55% of sprite) so rifle barrel or kicking leg
            # doesn't cause horizontal jitter across frames!
            upper_a = resized[: max(1, int(nh * 0.55)), :, 3].astype(np.float32)
            xs = np.arange(nw, dtype=np.float32)[None, :]
            total = float(upper_a.sum())
            com_x = float((upper_a * xs).sum() / total) if total > 1 else nw * 0.5
            dx = int(round(cell_w * 0.5 - com_x))
            dx = max(2, min(cell_w - nw - 2, dx))
            dy = max(2, min(cell_h - nh - 2, bottom_target - nh))
        else:
            # Geometric center (ideal for symmetrical circular eye / vertical pod / symmetrical spider)
            dx = (cell_w - nw) // 2
            dy = bottom_target - nh if align_mode == "foot_center" else (cell_h - nh) // 2
            dx = max(0, min(cell_w - nw, dx))
            dy = max(0, min(cell_h - nh, dy))

        ox = idx * cell_w + dx
        sheet[dy : dy + nh, ox : ox + nw] = resized

    return sheet


def make_checker_preview(rgba: np.ndarray, tile: int = 24) -> np.ndarray:
    """Composite RGBA onto a dark slate checkerboard so green halos or clipping pop out immediately."""
    h, w, _ = rgba.shape
    yy, xx = np.indices((h, w))
    chk = (((xx // tile) + (yy // tile)) % 2).astype(np.float32)
    bg = np.where(chk[:, :, None] > 0.5, np.array([26, 32, 42], dtype=np.float32), np.array([15, 19, 27], dtype=np.float32))
    a = rgba[:, :, 3:4].astype(np.float32) / 255.0
    comp = rgba[:, :, :3].astype(np.float32) * a + bg * (1.0 - a)
    out = np.concatenate([comp, np.full((h, w, 1), 255.0, dtype=np.float32)], axis=-1)
    return np.clip(np.round(out), 0, 255).astype(np.uint8)


def analyze_gantry_sockets(rgba: np.ndarray) -> Dict[str, float]:
    """Locate the dark obsidian central eye socket center & radius in normalized UV space."""
    h, w, _ = rgba.shape
    a = rgba[:, :, 3]
    rgb = rgba[:, :, :3].astype(np.float32)
    luma = 0.299 * rgb[:, :, 0] + 0.587 * rgb[:, :, 1] + 0.114 * rgb[:, :, 2]

    # Search central zone (x in [0.38..0.62], y in [0.30..0.72]) for dark opaque black circle
    x0, x1 = int(w * 0.38), int(w * 0.62)
    y0, y1 = int(h * 0.30), int(h * 0.72)
    sub_dark = (a[y0:y1, x0:x1] > 200) & (luma[y0:y1, x0:x1] < 22)
    labeled, num = ndimage.label(sub_dark)
    cx_norm, cy_norm, r_norm = 0.5, 0.52, 0.095
    if num > 0:
        sizes = ndimage.sum(sub_dark, labeled, range(1, num + 1))
        best_id = int(np.argmax(sizes)) + 1
        ys, xs = np.where(labeled == best_id)
        cx_norm = (x0 + float(xs.mean())) / w
        cy_norm = (y0 + float(ys.mean())) / h
        r_px = np.sqrt(len(xs) / np.pi)
        r_norm = float(r_px / h)
    return {
        "width": w,
        "height": h,
        "aspect": round(w / float(h), 4),
        "eyeCenterU": round(cx_norm, 4),
        "eyeCenterVFromTop": round(cy_norm, 4),
        "eyeRadiusByHeight": round(r_norm, 4),
    }


def main() -> None:
    app_dir = Path(__file__).resolve().parents[1]
    artifact_dir = Path(os.environ.get("OVERCONTROL_ARTIFACT_DIR", app_dir / ".artifacts"))
    out_dir = app_dir / "public" / "assets" / "hd2d"
    preview_dir = artifact_dir / "scratch" / "hd2d_previews"
    out_dir.mkdir(parents=True, exist_ok=True)
    preview_dir.mkdir(parents=True, exist_ok=True)

    meta: Dict[str, object] = {}

    # 1. SQ-00 Engineer 4-frame running sheet
    eng_src = artifact_dir / "sq00_engineer_run_back_sheet_final_1797310177747.jpg"
    print(f"[1/5] Processing SQ-00 Engineer: {eng_src.name}")
    eng_rgba = chroma_key_green(load_rgb(eng_src))
    eng_boxes = split_horizontal_frames(eng_rgba, 4)
    print("  Engineer boxes:", eng_boxes)
    eng_sheet = pack_uniform_sheet(eng_rgba, eng_boxes, 512, 512, align_mode="foot_com", margin_ratio=0.04)
    save_rgba(eng_sheet, out_dir / "engineer_run_sheet.webp", quality=93)
    save_rgba(make_checker_preview(eng_sheet), preview_dir / "preview_engineer_run_sheet.png")
    meta["engineer"] = {"frames": 4, "size": [eng_sheet.shape[1], eng_sheet.shape[0]], "boxes": eng_boxes}

    # 2. OMNI-404 Hunter Spider 2-frame scuttling sheet
    spi_src = artifact_dir / "omni404_spider_sprite_sheet_v3_1797310183989.jpg"
    print(f"[2/5] Processing OMNI-404 Spider: {spi_src.name}")
    spi_rgba = chroma_key_green(load_rgb(spi_src))
    spi_boxes = split_horizontal_frames(spi_rgba, 2)
    print("  Spider boxes:", spi_boxes)
    spi_sheet = pack_uniform_sheet(spi_rgba, spi_boxes, 512, 512, align_mode="foot_center", margin_ratio=0.05)
    save_rgba(spi_sheet, out_dir / "spider_walk_sheet.webp", quality=93)
    save_rgba(make_checker_preview(spi_sheet), preview_dir / "preview_spider_walk_sheet.png")
    meta["spider"] = {"frames": 2, "size": [spi_sheet.shape[1], spi_sheet.shape[0]], "boxes": spi_boxes}

    # 3. ROUTE-01 Boss Overhead Gantry
    gan_src = artifact_dir / "route01_gantry_boss_1797310090907.jpg"
    print(f"[3/5] Processing ROUTE-01 Gantry: {gan_src.name}")
    gan_rgba = chroma_key_green(load_rgb(gan_src))
    a = gan_rgba[:, :, 3] > 28
    ys = np.where(a.any(axis=1))[0]
    xs = np.where(a.any(axis=0))[0]
    pad = 8
    y0 = max(0, int(ys[0]) - pad)
    y1 = min(gan_rgba.shape[0], int(ys[-1]) + 1 + pad)
    x0 = max(0, int(xs[0]) - pad)
    x1 = min(gan_rgba.shape[1], int(xs[-1]) + 1 + pad)
    gan_crop = gan_rgba[y0:y1, x0:x1]
    target_w = 1408
    target_h = int(round(gan_crop.shape[0] * (target_w / float(gan_crop.shape[1]))))
    # Ensure even height
    target_h += target_h % 2
    gan_final = resize_rgba(gan_crop, target_w, target_h)
    save_rgba(gan_final, out_dir / "boss_route01_gantry.webp", quality=94)
    save_rgba(make_checker_preview(gan_final), preview_dir / "preview_boss_gantry.png")
    gantry_info = analyze_gantry_sockets(gan_final)
    print("  Gantry socket analysis:", gantry_info)
    meta["boss_gantry"] = gantry_info

    # 4. ROUTE-01 Eye Core & Heat Capacitor Pod
    parts_src = artifact_dir / "boss_modular_parts_sheet_1797310089093.jpg"
    print(f"[4/5] Processing ROUTE-01 Eye & Capacitor: {parts_src.name}")
    parts_rgba = chroma_key_green(load_rgb(parts_src))
    part_boxes = split_horizontal_frames(parts_rgba, 2)
    print("  Boss part boxes:", part_boxes)
    eye_cell = pack_uniform_sheet(parts_rgba, [part_boxes[0]], 512, 512, align_mode="center", margin_ratio=0.04)
    cap_cell = pack_uniform_sheet(parts_rgba, [part_boxes[1]], 512, 512, align_mode="center", margin_ratio=0.05)
    save_rgba(eye_cell, out_dir / "boss_route01_eye.webp", quality=94)
    save_rgba(cap_cell, out_dir / "boss_route01_capacitor.webp", quality=94)
    parts_preview = np.concatenate([make_checker_preview(eye_cell), make_checker_preview(cap_cell)], axis=1)
    save_rgba(parts_preview, preview_dir / "preview_boss_parts.png")
    meta["boss_eye"] = {"size": [512, 512]}
    meta["boss_capacitor"] = {"size": [512, 512]}

    # 5. Optional OMNI-403 Shieldbot if already generated in artifact dir
    shield_candidates = sorted(artifact_dir.glob("*shieldbot*.jpg"))
    if shield_candidates:
        sh_src = shield_candidates[-1]
        print(f"[5/5] Processing OMNI-403 Shieldbot: {sh_src.name}")
        sh_rgba = chroma_key_green(load_rgb(sh_src))
        sh_boxes = split_horizontal_frames(sh_rgba, 2)
        print("  Shieldbot boxes:", sh_boxes)
        sh_sheet = pack_uniform_sheet(sh_rgba, sh_boxes, 512, 512, align_mode="foot_center", margin_ratio=0.05)
        save_rgba(sh_sheet, out_dir / "shieldbot_walk_sheet.webp", quality=93)
        save_rgba(make_checker_preview(sh_sheet), preview_dir / "preview_shieldbot_walk_sheet.png")
        meta["shieldbot"] = {"frames": 2, "size": [sh_sheet.shape[1], sh_sheet.shape[0]], "boxes": sh_boxes}
    else:
        print("[5/5] Shieldbot raw sheet not present yet; skipping for now.")

    (preview_dir / "hd2d_meta.json").write_text(json.dumps(meta, indent=2), encoding="utf-8")
    print("DONE! Outputs in:", out_dir)
    for p in sorted(out_dir.glob("*.webp")):
        print(f"  {p.name}: {p.stat().st_size / 1024:.1f} KB")


if __name__ == "__main__":
    main()
