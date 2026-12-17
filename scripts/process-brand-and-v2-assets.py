#!/usr/bin/env python3
"""
OVERCONTROL v2.0 品牌 Logo / 应用图标套件 与 多幕 HD-2D 精灵/立绘自动化裁剪提取管线。
复用 process-hd2d-sprites.py 的无绿边 chroma-key + premultiplied-alpha 高清缩放算法。
"""
from __future__ import annotations

import importlib.util
import os
import subprocess
import sys
from pathlib import Path

import numpy as np

SCRIPT_DIR = Path(__file__).resolve().parent
_spec = importlib.util.spec_from_file_location("process_hd2d_sprites", SCRIPT_DIR / "process-hd2d-sprites.py")
assert _spec and _spec.loader
_mod = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(_mod)
FFMPEG = _mod.FFMPEG
chroma_key_green = _mod.chroma_key_green
load_rgb = _mod.load_rgb
make_checker_preview = _mod.make_checker_preview
pack_uniform_sheet = _mod.pack_uniform_sheet
resize_rgba = _mod.resize_rgba
save_rgba = _mod.save_rgba
split_horizontal_frames = _mod.split_horizontal_frames

APP_DIR = SCRIPT_DIR.parent
PUBLIC_DIR = APP_DIR / "public"
BRAND_DIR = PUBLIC_DIR / "assets" / "brand"
HD2D_DIR = PUBLIC_DIR / "assets" / "hd2d"
ARTIFACT_DIR = Path(os.environ.get("OVERCONTROL_ARTIFACT_DIR", APP_DIR / ".artifacts"))
PREVIEW_DIR = ARTIFACT_DIR / "scratch" / "v2_asset_previews"


def crop_alpha_tight(rgba: np.ndarray, pad: int = 8) -> np.ndarray:
    a = rgba[:, :, 3] > 24
    ys = np.where(a.any(axis=1))[0]
    xs = np.where(a.any(axis=0))[0]
    if len(ys) == 0 or len(xs) == 0:
        return rgba
    y0 = max(0, int(ys[0]) - pad)
    y1 = min(rgba.shape[0], int(ys[-1]) + 1 + pad)
    x0 = max(0, int(xs[0]) - pad)
    x1 = min(rgba.shape[1], int(xs[-1]) + 1 + pad)
    return rgba[y0:y1, x0:x1]


def resize_rgb_to_file(src_path: Path, out_path: Path, size: int, pad_ratio: float = 0.0, bg_hex: str = "0x111822") -> None:
    out_path.parent.mkdir(parents=True, exist_ok=True)
    if pad_ratio > 0:
        inner = max(16, int(round(size * (1.0 - 2 * pad_ratio))))
        vf = f"scale={inner}:{inner}:flags=lanczos,pad={size}:{size}:(ow-iw)/2:(oh-ih)/2:color={bg_hex}"
    else:
        vf = f"scale={size}:{size}:flags=lanczos"
    cmd = [FFMPEG, "-y", "-v", "error", "-i", str(src_path), "-vf", vf]
    if out_path.suffix.lower() == ".ico":
        png_bytes = subprocess.check_output(cmd + ["-f", "image2pipe", "-vcodec", "png", "-"])
        dim = 0 if size >= 256 else size
        ico_header = (
            b"\x00\x00\x01\x00\x01\x00"
            + bytes([dim, dim, 0, 0])
            + (1).to_bytes(2, "little")
            + (32).to_bytes(2, "little")
            + len(png_bytes).to_bytes(4, "little")
            + (22).to_bytes(4, "little")
        )
        out_path.write_bytes(ico_header + png_bytes)
        return
    if out_path.suffix.lower() == ".webp":
        cmd += ["-c:v", "libwebp", "-lossless", "0", "-quality", "92", "-compression_level", "5"]
    cmd.append(str(out_path))
    subprocess.run(cmd, check=True)


def extract_chroma_single(src_path: Path, out_path: Path, target_w: int, quality: int = 90) -> np.ndarray:
    rgba = chroma_key_green(load_rgb(src_path))
    tight = crop_alpha_tight(rgba, pad=8)
    h, w = tight.shape[:2]
    new_h = int(round(h * (target_w / float(w))))
    new_h += new_h % 2
    final = resize_rgba(tight, target_w, new_h)
    save_rgba(final, out_path, quality=quality)
    return final


def crop_square_portrait(rgb: np.ndarray, row: int, col: int, rows: int, cols: int, inset: int, out_path: Path, size: int = 256) -> None:
    h, w = rgb.shape[:2]
    ch = h // rows
    cw = w // cols
    y0 = row * ch + inset
    y1 = (row + 1) * ch - inset
    x0 = col * cw + inset
    x1 = (col + 1) * cw - inset
    crop = rgb[y0:y1, x0:x1]
    rgba = np.concatenate([crop, np.full((crop.shape[0], crop.shape[1], 1), 255, dtype=np.uint8)], axis=-1)
    resized = resize_rgba(rgba, size, size)
    save_rgba(resized, out_path, quality=90)


def main() -> None:
    BRAND_DIR.mkdir(parents=True, exist_ok=True)
    HD2D_DIR.mkdir(parents=True, exist_ok=True)
    PREVIEW_DIR.mkdir(parents=True, exist_ok=True)

    # 1. Brand Wordmark Logo (transparent RGBA WebP)
    logo_src = ARTIFACT_DIR / "overcontrol_title_wordmark_logo_1797345141708.jpg"
    if logo_src.exists():
        print("[brand] Extracting OVERCONTROL wordmark logo...")
        logo = extract_chroma_single(logo_src, BRAND_DIR / "overcontrol_logo.webp", target_w=960, quality=92)
        save_rgba(make_checker_preview(logo), PREVIEW_DIR / "preview_overcontrol_logo.png")

    # 2. Brand Square App Icon suite (iOS apple-touch-icon, PWA 192/512/maskable, favicon.ico, UI emblem)
    icon_src = ARTIFACT_DIR / "overcontrol_app_icon_v2_1797345155276.jpg"
    if icon_src.exists():
        print("[brand] Generating App Icon & Favicon suite...")
        resize_rgb_to_file(icon_src, PUBLIC_DIR / "apple-touch-icon.png", 180)
        resize_rgb_to_file(icon_src, PUBLIC_DIR / "icon-192.png", 192)
        resize_rgb_to_file(icon_src, PUBLIC_DIR / "icon-512.png", 512)
        resize_rgb_to_file(icon_src, PUBLIC_DIR / "icon-maskable-512.png", 512, pad_ratio=0.10)
        resize_rgb_to_file(icon_src, PUBLIC_DIR / "favicon.ico", 48)
        resize_rgb_to_file(icon_src, BRAND_DIR / "overcontrol_emblem.webp", 256)

    # 3. Act 2 Hero (SQ-02 Ling Gong rear hoverboard)
    ling_src = ARTIFACT_DIR / "sq02_ling_gong_hoverboard_1797345371326.jpg"
    if ling_src.exists():
        print("[hd2d] Extracting SQ-02 Ling Gong hoverboard sprite...")
        ling_rgba = chroma_key_green(load_rgb(ling_src))
        tight = crop_alpha_tight(ling_rgba, pad=6)
        packed = pack_uniform_sheet(tight, [(0, 0, tight.shape[1], tight.shape[0])], 512, 512, align_mode="foot_center", margin_ratio=0.04)
        save_rgba(packed, HD2D_DIR / "linggong_hover_hero.webp", quality=92)
        save_rgba(make_checker_preview(packed), PREVIEW_DIR / "preview_linggong_hover.png")

    # 4. Act 2 Boss (VOLT-02 Hydro-Electric Grid Archon)
    volt_src = ARTIFACT_DIR / "volt02_hydro_electric_grid_archon_1797345218074.jpg"
    if volt_src.exists():
        print("[hd2d] Extracting VOLT-02 Boss sprite...")
        v_img = extract_chroma_single(volt_src, HD2D_DIR / "boss_volt02_dynamo.webp", target_w=1280, quality=92)
        save_rgba(make_checker_preview(v_img), PREVIEW_DIR / "preview_boss_volt02.png")

    # 5. Act 3 Boss (OMNI v9.9 Singularity Core)
    omni_src = ARTIFACT_DIR / "omni_v9_9_singularity_core_boss_1797345225286.jpg"
    if omni_src.exists():
        print("[hd2d] Extracting OMNI v9.9 Boss sprite...")
        o_img = extract_chroma_single(omni_src, HD2D_DIR / "boss_omni99_core.webp", target_w=1280, quality=92)
        save_rgba(make_checker_preview(o_img), PREVIEW_DIR / "preview_boss_omni99.png")

    # 6. Act 2/3 Portraits (Ling Gong, VOLT-02, OMNI v9.9 from 2x2 grid)
    p2x2_src = ARTIFACT_DIR / "overcontrol_dialogue_portraits_2x2_1797345227114.jpg"
    if p2x2_src.exists():
        print("[hd2d] Slicing Ling Gong, VOLT-02, OMNI v9.9 portraits...")
        rgb = load_rgb(p2x2_src)
        crop_square_portrait(rgb, 0, 0, 2, 2, 22, HD2D_DIR / "portrait_linggong.webp", 256)
        crop_square_portrait(rgb, 0, 1, 2, 2, 22, HD2D_DIR / "portrait_volt02.webp", 256)
        crop_square_portrait(rgb, 1, 1, 2, 2, 22, HD2D_DIR / "portrait_omni99.webp", 256)

    # 7. Tie Shu & Su Nian clean 2x1 portrait pair (exact crop of left & right square panels!)
    ally_src = ARTIFACT_DIR / "tie_shu_su_nian_comic_portraits_1797346316874.jpg"
    if ally_src.exists():
        print(f"[hd2d] Slicing Tie Shu & Su Nian portraits from {ally_src.name}...")
        rgb = load_rgb(ally_src)
        h, w = rgb.shape[:2]
        # Find crisp inner square panels (16:9 image containing two side-by-side framed squares)
        # Left panel center ~26% w, right panel center ~74% w; inspect non-white interior bounding box
        non_white = (rgb[:, :, 0] < 240) | (rgb[:, :, 1] < 240) | (rgb[:, :, 2] < 240)
        ys = np.where(non_white.any(axis=1))[0]
        y0, y1 = int(ys[0]) + 18, int(ys[-1]) - 18
        mid = w // 2
        xs_l = np.where(non_white[y0:y1, :mid].any(axis=0))[0]
        xs_r = np.where(non_white[y0:y1, mid:].any(axis=0))[0]
        lx0, lx1 = int(xs_l[0]) + 18, int(xs_l[-1]) - 18
        rx0, rx1 = mid + int(xs_r[0]) + 18, mid + int(xs_r[-1]) - 18
        for (px0, px1, name) in ((lx0, lx1, "portrait_tieshu.webp"), (rx0, rx1, "portrait_sunian.webp")):
            crop = rgb[y0:y1, px0:px1]
            rgba = np.concatenate([crop, np.full((crop.shape[0], crop.shape[1], 1), 255, dtype=np.uint8)], axis=-1)
            save_rgba(resize_rgba(rgba, 256, 256), HD2D_DIR / name, quality=90)

    # 8. Act 1 / Act 2 / Act 3 Elites & v2.1 Act 2/3 Exclusive Regular Enemies (2-panel side-by-side sheets)
    elite_sheets = [
        ("omni_enemies_twin_shield_and_crusher_sheet_1797346330224.jpg", "elite_act1_twinshield.webp", "elite_act1_crusher.webp", "preview_act1_elites.png"),
        ("act2_elite_enemies_spritesheet_1797346404374.jpg", "elite_act2_sweeper.webp", "elite_act2_broodmother.webp", "preview_act2_elites.png"),
        ("act3_elite_sprites_chroma_1797346408283.jpg", "elite_act3_sentinel.webp", "elite_act3_mirror_mech.webp", "preview_act3_elites.png"),
        ("overcontrol_act2_enemies_spritesheet_v3_1797397930311.jpg", "enemy_act2_volt_leech.webp", "enemy_act2_capacitor_warden.webp", "preview_act2_regular_enemies.png"),
        ("act3_sanctuary_enemies_sheet_1797397843934.jpg", "enemy_act3_prism_weaver.webp", "enemy_act3_audit_drone.webp", "preview_act3_regular_enemies.png"),
    ]
    for src_name, out_left, out_right, preview_name in elite_sheets:
        el_src = ARTIFACT_DIR / src_name
        if not el_src.exists():
            continue
        print(f"[hd2d] Extracting Elites from {el_src.name}...")
        el_rgba = chroma_key_green(load_rgb(el_src))
        boxes = split_horizontal_frames(el_rgba, 2)
        if len(boxes) == 2:
            e1 = pack_uniform_sheet(el_rgba, [boxes[0]], 512, 512, align_mode="foot_center", margin_ratio=0.04)
            e2 = pack_uniform_sheet(el_rgba, [boxes[1]], 512, 512, align_mode="foot_center", margin_ratio=0.04)
            save_rgba(e1, HD2D_DIR / out_left, quality=91)
            save_rgba(e2, HD2D_DIR / out_right, quality=91)
            save_rgba(make_checker_preview(np.concatenate([e1, e2], axis=1)), PREVIEW_DIR / preview_name)

    print("Brand & v2.0 HD-2D asset extraction summary:")
    for folder in (BRAND_DIR, HD2D_DIR, PUBLIC_DIR):
        for p in sorted(folder.glob("*.webp")) + sorted(folder.glob("*.png")) + sorted(folder.glob("*.ico")):
            print(f"  {p.relative_to(PUBLIC_DIR)}: {p.stat().st_size / 1024:.1f} KB")


if __name__ == "__main__":
    main()
