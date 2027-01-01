#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Aspect / artificial-reframing gate for T-008.

Blocks:
  1) 16:9 (or any non-project-aspect) clips mixed into a 9:16 project.
  2) 16:9 content pasted into 9:16 with blurred / solid top-bottom bars.
  3) 9:16 content pasted into 16:9 with blurred / solid side bars.
"""
import argparse, json, os, shutil, subprocess, sys, tempfile
from pathlib import Path
import numpy as np
from PIL import Image


def find_tool(name):
    env = os.environ.get(name.upper())
    cands = [env, shutil.which(name),
             rf"C:\Users\USER\AppData\Local\Microsoft\WinGet\Links\{name}.exe"]
    for p in cands:
        if p and Path(p).exists():
            return p
    raise RuntimeError(f"cannot find {name}")


def probe(video):
    fp = find_tool("ffprobe")
    r = subprocess.run([fp, "-v", "error", "-select_streams", "v:0",
                        "-show_entries", "stream=width,height,duration,nb_frames",
                        "-of", "json", video], capture_output=True, text=True, check=True)
    st = json.loads(r.stdout)["streams"][0]
    return int(st["width"]), int(st["height"]), float(st.get("duration", 0) or 0), st.get("nb_frames")


def edge_map(a):
    g = a.astype(np.float32).mean(axis=2)
    dx = np.abs(np.diff(g, axis=1))[:-1, :]
    dy = np.abs(np.diff(g, axis=0))[:, :-1]
    return dx + dy


def check(video, aspect):
    w, h, dur, nb = probe(video)
    want = {"9:16": 9 / 16, "16:9": 16 / 9, "1:1": 1.0}.get(aspect)
    if want is None:
        return {"verdict": "FAIL", "fails": [f"不支援的 aspect={aspect}"], "width": w, "height": h}
    fails = []
    ratio = w / h
    # TELA 以 32 對齊輸出（16:9 一采 928x544=1.706；16:9 二采 720P 1248x736=1.696），
    # 容差需覆蓋 32 對齊捨入（1248x736 與名義 16:9 相差 0.082），但仍遠小於錯方向（16:9↔9:16 差 >1.1）
    ratio_ok = abs(ratio - want) <= 0.09
    if not ratio_ok:
        fails.append(f"畫幅不符：實測 {w}x{h}={ratio:.3f}，專案 aspect={aspect}（要求 {want:.3f}）")

    ff = find_tool("ffmpeg")
    td = tempfile.mkdtemp(prefix="aspectGate_")
    png = os.path.join(td, "f.png")
    t = max(0.05, min(dur * 0.5, max(0.0, dur - 0.1))) if dur else 0.0
    subprocess.run([ff, "-y", "-loglevel", "error", "-ss", f"{t:.3f}", "-i", video,
                    "-frames:v", "1", png], check=True)
    im = np.asarray(Image.open(png).convert("RGB"))
    e = edge_map(im)
    eh, ew = e.shape

    def band(y0, y1, x0, x1):
        return float(e[int(eh * y0):int(eh * y1), int(ew * x0):int(ew * x1)].mean())

    center = band(0.32, 0.68, 0.32, 0.68)
    metrics = {"centerEdge": round(center, 3)}
    if w < h:  # vertical: look for top/bottom bars
        top = band(0.0, 0.11, 0.10, 0.90)
        bot = band(0.89, 1.0, 0.10, 0.90)
        metrics.update({"topEdge": round(top, 3), "bottomEdge": round(bot, 3)})
        if not ratio_ok and center > 0.5 and top < 0.15 * center and bot < 0.15 * center:
            fails.append(f"偵測到上下模糊/純色填充條（top={top:.2f}, bottom={bot:.2f}, center={center:.2f}）：16:9 內容被展開到 9:16，禁止交付")
    elif w > h:  # horizontal: look for left/right bars
        left = band(0.10, 0.90, 0.0, 0.11)
        right = band(0.10, 0.90, 0.89, 1.0)
        metrics.update({"leftEdge": round(left, 3), "rightEdge": round(right, 3)})
        # 只有畫幅比例本身不符時才用條帶啟發式判「內容被展開」；比例已符合 target 時，
        # 左右／上下暗位（夜景牆、黑邊佈景）唔應被誤判成填充條（鐵則 25：機械閘只作輔助）。
        if not ratio_ok and center > 0.5 and left < 0.15 * center and right < 0.15 * center:
            fails.append(f"偵測到左右模糊/純色填充條（left={left:.2f}, right={right:.2f}, center={center:.2f}）：9:16 內容被展開到 16:9，禁止交付")
    try:
        os.remove(png); os.rmdir(td)
    except OSError:
        pass
    return {
        "verdict": "PASS" if not fails else "FAIL",
        "aspect": aspect, "width": w, "height": h, "ratio": round(ratio, 4),
        "frames": int(nb) if nb and str(nb).isdigit() else None,
        "metrics": metrics, "fails": fails,
    }


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--video", required=True)
    ap.add_argument("--aspect", default="9:16")
    ap.add_argument("--out")
    a = ap.parse_args()
    try:
        rep = check(a.video, a.aspect)
    except Exception as ex:
        rep = {"verdict": "FAIL", "fails": [f"aspectGate 執行失敗：{ex}"], "aspect": a.aspect}
    if a.out:
        Path(a.out).write_text(json.dumps(rep, ensure_ascii=False, indent=2), encoding="utf-8")
    print(json.dumps(rep, ensure_ascii=False))
    sys.exit(0 if rep.get("verdict") == "PASS" else 1)


if __name__ == "__main__":
    main()