#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""T-008 連續性硬閘門（continuityGate.py）

用途：在逐鏡審計（T-telaPipeline（T-008））中，用可量化的方式抓出兩類過去被漏檢的缺陷：
  A. 鏡頭內剪接／閃切（internal cut / anchor bleed）：一個 T-007 單鏡內出現與主鏡頭
     不同的畫面（多半是首錨＝上一鏡尾幀、尾錨＝下一鏡首幀被模型「先凍住再切」造成）。
  B. 首尾錨點 bleed：某鏡開頭 1–N 幀幾乎等於上一鏡尾幀，或末尾 1–N 幀幾乎等於下一鏡首幀。

用法：
  python continuityGate.py --folder "<分支目錄>" --stage first|second [--maxBleed 1]

判定規則（任何一項成立 → 該鏡 FAIL，閘門 exit code 1）：
  1) cutFrames 非空：某幀與前一幀的灰度差 > max(14.0, 4.0 × 全鏡中位數)，且
     同時 > 3.0 × 前後 2 幀（不含自身）的最大值的平均 → 視為鏡頭內剪接。
  2) 首幀 bleed：開頭有 ≥2 幀與上一鏡尾幀的 MAD < 3.0（幾乎是同一張圖），且其後出現
     一次 cutFrames 級的跳變 → headBleed = 連續 bleed 幀數。
  3) 尾幀 bleed：結尾有 ≥2 幀與下一鏡首幀的 MAD < 3.0 → tailBleed = 連續 bleed 幀數。
  4) stutterFrames 非空：單幀幀差 ≥ 6.0 且 ≥ 2.5 × 前後 2 幀（4 幀）幀差中位數 → 卡頓
     尖峰（停滯多幀後單幀跳姿勢，2026-12-24 第 7 輪 A1 型；即使未達 cut 門檻也算 FAIL）。
  5) maxBleed 預設 1（允許 shotConcat 已用凍結補幀處理掉的 1 幀尾錨），超過即 FAIL。
  6) lowMotionAdvisory（僅提示，不影響 exit code）：連續 ≥ 12 幀幀差 < 0.8 → 近乎靜止，
     必須人工放大臉部確認對白鏡的口型／表情有連續變化（見 SKILL 步驟 3.6）。
  6b) frozenRun（硬閘，2026-12-24 恢復嚴格規則＋局部運動修正）：連續 ≥4 幀「全幀差 < 0.8
     且所有 8x8 區塊平均差 < 3.0」→ 真定格（pause-hold／靜態底板／定格補停頓）FAIL。
     只算全幀平均會把對白鏡（只有嘴／手在動）誤判，故必須同時看區塊最大運動量；
     報表另記 stillRunGlobalInfo / localMotionMedianInStill 供人工覆核。

輸出：<branch>/T-008/continuityGate_<stage>.json，並在 stdout 印出表格。
"""
import argparse
import json
import os
import sys
from datetime import datetime

import numpy as np

try:
    import cv2
except Exception as exc:  # pragma: no cover
    print("[continuityGate] 需要 opencv-python（cv2）：%s" % exc)
    sys.exit(2)

W, H = 136, 232
CUT_ABS = 14.0
CUT_REL = 4.0
CUT_NEIGHBOR_RATIO = 3.0
BLEED_MAD = 3.0
BLEED_MIN = 2
STUTTER_ABS = 6.0
STUTTER_REL = 2.5
STILL_ABS = 0.8
FROZEN_LOCAL_ABS = 3.0  # 8x8 區塊最大平均差 < 此值才算「區塊也沒動」；對白鏡嘴／手在動時區塊值遠高於此
STILL_FAIL_RUN = 4  # 2026-12-24 restored strict rule: continuous near-static >=4 frames = freeze/stuck FAIL (pause-hold / static tail plates must not pass)
LOW_MOTION_RUN = 12


def read_frames(path):
    cap = cv2.VideoCapture(path)
    grays, colors = [], []
    while True:
        ok, frame = cap.read()
        if not ok:
            break
        small = cv2.resize(frame, (W, H), interpolation=cv2.INTER_AREA)
        grays.append(cv2.cvtColor(small, cv2.COLOR_BGR2GRAY).astype(np.float32))
        colors.append(small)
    cap.release()
    return grays, colors


def mad(a, b):
    return float(np.mean(np.abs(a - b)))


def load_vfx_frames(folder, code):
    """Documented intentional explosion VFX frames (1-based) from T-007/postfix/<code>_postfix.json.
    Only frames explicitly recorded as blast onset / multi-boom onset / tail opaque-cloud dissolve are exempt;
    undocumented jumps remain FAIL."""
    import os
    pj = os.path.join(folder, "T-007", "postfix", code + "_postfix.json")
    if not os.path.exists(pj):
        return set()
    try:
        d = json.load(open(pj, encoding="utf-8-sig"))
    except Exception:
        return set()
    fr = set()
    def add0(v):
        try:
            fr.add(int(v) + 1)  # 0-based json -> 1-based gate frame
        except Exception:
            pass
    add0(d.get("blastOnsetFrame"))
    for k in ("sequentialBlastOnsetsFrame", "boomOnsetFrames"):
        for v in (d.get(k) or []):
            add0(v)
    add0(d.get("boomOnsetFrame"))
    ts = d.get("tailPatchStartFrame")
    if isinstance(ts, int):
        ramp = d.get("tailPatchDissolveRamp") or []
        extra = max(0, len(ramp) - 1)
        for k in range(0, min(6, 1 + extra + 2)):
            add0(ts + k)
    return fr

def load_intentional_cuts(folder, code):
    """Storyboard-declared intentional hard cuts (1-based gate frame) from T-008/auditRequirements.json.
    Each entry must be {frame, reason} with a non-empty reason (e.g. S30 0.5s product close-up -> storefront sign).
    Only the declared frame is exempt from internalCut/stutterSpike; any other jump stays FAIL."""
    p = os.path.join(folder, "T-008", "auditRequirements.json")
    if not os.path.exists(p):
        return {}
    try:
        d = json.load(open(p, encoding="utf-8-sig"))
    except Exception:
        return {}
    shots = d.get("shots") if isinstance(d, dict) else None
    entry = (shots or {}).get(code) if isinstance(shots, dict) else None
    cuts = entry.get("intentionalCuts") if isinstance(entry, dict) else None
    out = {}
    if isinstance(cuts, list):
        for c in cuts:
            if not isinstance(c, dict):
                continue
            try:
                f = int(c.get("frame"))
            except Exception:
                continue
            reason = str(c.get("reason") or "").strip()
            if f >= 1 and reason:
                out[f] = reason
    return out


def analyze_shot(code, path, prev_gray, next_gray, max_bleed, vfx_frames=None, intentional_cuts=None):
    vfx_frames = vfx_frames or set()
    intentional_cuts = intentional_cuts or {}
    grays, _ = read_frames(path)
    n = len(grays)
    if n < 2:
        return None
    diffs = np.array([mad(grays[i], grays[i - 1]) for i in range(1, n)])
    # 局部運動量：8x8 像素區塊的平均灰階差取最大（136x232 → 29x17 塊）。
    # 全幀平均會把「只有嘴在動」的對白鏡誤判成定格；真定格（pause-hold／靜態底板）區域也全靜。
    blk = np.array([
        float(np.abs(grays[i] - grays[i - 1]).reshape(29, 8, 17, 8).mean(axis=(1, 3)).max())
        for i in range(1, n)
    ])
    median = float(np.median(diffs))
    cut_thr = max(CUT_ABS, CUT_REL * median)

    cut_frames = []
    vfx_exempt = []
    for i, d in enumerate(diffs):
        frame_no = i + 2  # diffs[i] = diff between frame i+1 and i+2 (1-based)
        if d <= cut_thr:
            continue
        neigh = []
        for j in (i - 2, i - 1, i + 1, i + 2):
            if 0 <= j < len(diffs):
                neigh.append(diffs[j])
        neigh_max = max(neigh) if neigh else 0.0
        if d > CUT_NEIGHBOR_RATIO * max(neigh_max, 0.5):
            if frame_no in vfx_frames:
                vfx_exempt.append({"frame": frame_no, "diff": round(float(d), 2), "type": "cut", "reason": "documented explosion blast onset / tail cloud dissolve"})
            else:
                cut_frames.append({"frame": frame_no, "diff": round(float(d), 2)})

    # stutter / freeze-then-jump (r7 A1 型：停滯多幀後單幀跳姿勢)
    # 單幀幀差 ≥ 6.0 且 ≥ 2.5× 前後 2 幀（4 幀）幀差中位數 → 卡頓尖峰（即使未達 cut 門檻）
    stutter_frames = []
    for i, d in enumerate(diffs):
        frame_no = i + 2
        neigh = [float(diffs[j]) for j in (i - 2, i - 1, i + 1, i + 2) if 0 <= j < len(diffs)]
        if not neigh:
            continue
        nb_med = float(np.median(neigh))
        if d >= STUTTER_ABS and d >= STUTTER_REL * max(nb_med, 0.5):
            if frame_no in vfx_frames:
                vfx_exempt.append({"frame": frame_no, "diff": round(float(d), 2), "neighborMedian": round(nb_med, 2), "type": "stutter", "reason": "documented explosion blast onset / tail cloud dissolve"})
            else:
                stutter_frames.append({"frame": frame_no, "diff": round(float(d), 2), "neighborMedian": round(nb_med, 2)})

    # frozen / near-static runs (info + lowMotion advisory)
    low_thr = min(1.0, max(0.25, 0.2 * median))
    longest_low, cur = 0, 0
    for d in diffs:
        if d < low_thr:
            cur += 1
            longest_low = max(longest_low, cur)
        else:
            cur = 0

    # 全幀近乎靜止的連續長度（僅資訊 / lowMotion advisory）
    still_run_global, cur = 0, 0
    for d in diffs:
        if d < STILL_ABS:
            cur += 1
            still_run_global = max(still_run_global, cur)
        else:
            cur = 0
    low_motion = still_run_global >= LOW_MOTION_RUN

    # 真定格（frozenRun，硬閘）：全幀差 < 0.8 且 所有 8x8 局部區塊都在動 < FROZEN_LOCAL_ABS
    frozen_run, cur = 0, 0
    for i, d in enumerate(diffs):
        if d < STILL_ABS and blk[i] < FROZEN_LOCAL_ABS:
            cur += 1
            frozen_run = max(frozen_run, cur)
        else:
            cur = 0
    still_run = frozen_run
    still_motion = blk[diffs < STILL_ABS]
    local_motion_in_still = round(float(np.median(still_motion)), 2) if still_motion.size else None

    head_bleed = 0
    if prev_gray is not None:
        k = min(15, n)
        for i in range(k):
            if mad(grays[i], prev_gray) < BLEED_MAD:
                head_bleed += 1
            else:
                break
        if head_bleed < BLEED_MIN:
            head_bleed = 0
    tail_bleed = 0
    if next_gray is not None:
        k = min(15, n)
        for i in range(k):
            if mad(grays[n - 1 - i], next_gray) < BLEED_MAD:
                tail_bleed += 1
            else:
                break
        if tail_bleed < BLEED_MIN:
            tail_bleed = 0

    # storyboard-declared intentional hard cut (e.g. S30 product close-up -> storefront sign): exempt only that exact frame
    intentional_exempt = []
    if intentional_cuts:
        kept_cut = []
        for c in cut_frames:
            if c["frame"] in intentional_cuts:
                intentional_exempt.append({"frame": c["frame"], "diff": c["diff"], "type": "cut", "reason": intentional_cuts[c["frame"]]})
            else:
                kept_cut.append(c)
        cut_frames = kept_cut
        kept_stutter = []
        for c in stutter_frames:
            if c["frame"] in intentional_cuts:
                intentional_exempt.append({"frame": c["frame"], "diff": c["diff"], "type": "stutter", "reason": intentional_cuts[c["frame"]]})
            else:
                kept_stutter.append(c)
        stutter_frames = kept_stutter

    fails = []
    if cut_frames:
        fails.append("internalCut:%s" % ",".join("F%d(%.1f)" % (c["frame"], c["diff"]) for c in cut_frames))
    if stutter_frames:
        fails.append("stutterSpike:%s" % ",".join("F%d(%.1f/%.1f)" % (c["frame"], c["diff"], c["neighborMedian"]) for c in stutter_frames))
    if still_run + 1 >= STILL_FAIL_RUN:
        fails.append("frozenRun:%dframes" % (still_run + 1))
    if head_bleed > max_bleed:
        fails.append("headBleed:%dframes" % head_bleed)
    if tail_bleed > max_bleed:
        fails.append("tailBleed:%dframes" % tail_bleed)

    return {
        "code": code,
        "frames": n,
        "diffMedian": round(median, 2),
        "diffMax": round(float(diffs.max()), 2),
        "diffMaxAt": int(diffs.argmax()) + 2,
        "cutThreshold": round(cut_thr, 2),
        "cutFrames": cut_frames,
        "stutterFrames": stutter_frames,
        "vfxExemptFrames": vfx_exempt,
        "intentionalCutExempt": intentional_exempt,
        "longestLowRun": int(longest_low),
        "longestStillRun": int(still_run),
        "stillRunGlobalInfo": int(still_run_global),
        "localMotionMedianInStill": local_motion_in_still,
        "lowMotionAdvisory": bool(low_motion),
        "headBleed": int(head_bleed),
        "tailBleed": int(tail_bleed),
        "headVsPrevTailMad": round(mad(grays[0], prev_gray), 2) if prev_gray is not None else None,
        "tailVsNextHeadMad": round(mad(grays[-1], next_gray), 2) if next_gray is not None else None,
        "verdict": "PASS" if not fails else "FAIL",
        "fails": fails,
    }


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--folder", required=True, help="分支目錄（含 T-007/shotQueue.json）")
    ap.add_argument("--stage", default="first", choices=["first", "second"])
    ap.add_argument("--maxBleed", type=int, default=1, help="允許的錨點 bleed 幀數上限（預設 1）")
    ap.add_argument("--out", default=None)
    args = ap.parse_args()

    folder = os.path.abspath(args.folder)
    queue_path = os.path.join(folder, "T-007", "shotQueue.json")
    with open(queue_path, "r", encoding="utf-8") as fh:
        queue = json.load(fh)
    items = queue.get("items") or []
    suffix = "" if args.stage == "first" else "_second"

    clips = []
    for item in items:
        code = item.get("code")
        if not code:
            continue
        path = os.path.join(folder, "T-007", "%s%s.mp4" % (code, suffix))
        if not os.path.exists(path):
            continue
        grays, _ = read_frames(path)
        if grays:
            clips.append({"code": code, "path": path, "grays": grays})

    results = []
    for idx, clip in enumerate(clips):
        prev_gray = clips[idx - 1]["grays"][-1] if idx > 0 else None
        next_gray = clips[idx + 1]["grays"][0] if idx + 1 < len(clips) else None
        res = analyze_shot(clip["code"], clip["path"], prev_gray, next_gray, args.maxBleed, load_vfx_frames(folder, clip["code"]), load_intentional_cuts(folder, clip["code"]))
        if res:
            results.append(res)

    boundaries = []
    for idx in range(len(clips) - 1):
        a, b = clips[idx], clips[idx + 1]
        boundaries.append({
            "pair": "%s→%s" % (a["code"], b["code"]),
            "tailVsHeadMad": round(mad(a["grays"][-1], b["grays"][0]), 2),
            "aTailVsB2Mad": round(mad(a["grays"][-1], b["grays"][1]), 2) if len(b["grays"]) > 1 else None,
            "aSecondLastVsBTailMad": round(mad(a["grays"][-1], b["grays"][-1]), 2),
        })

    overall = "PASS" if all(r["verdict"] == "PASS" for r in results) else "FAIL"
    report = {
        "skill": "T-telaPipeline（T-008）",
        "tool": "continuityGate.py",
        "generatedAt": datetime.now().strftime("%Y-%m-%dT%H:%M:%S"),
        "stage": args.stage,
        "maxBleedAllowed": args.maxBleed,
        "verdict": overall,
        "shots": results,
        "boundaries": boundaries,
    }
    out = args.out or os.path.join(folder, "T-008", "continuityGate_%s.json" % args.stage)
    os.makedirs(os.path.dirname(out), exist_ok=True)
    with open(out, "w", encoding="utf-8") as fh:
        json.dump(report, fh, ensure_ascii=False, indent=2)

    print("[continuityGate] stage=%s maxBleed=%d overall=%s" % (args.stage, args.maxBleed, overall))
    for r in results:
        print("  %-3s %-4s n=%d med=%.2f max=%.1f@F%d cut=%s stutter=%s headBleed=%d tailBleed=%d stillRun=%d lowMotion=%s %s" % (
            r["code"], r["verdict"], r["frames"], r["diffMedian"], r["diffMax"], r["diffMaxAt"],
            r["cutFrames"] or "[]", r["stutterFrames"] or "[]", r["headBleed"], r["tailBleed"],
            r["longestStillRun"], "YES" if r["lowMotionAdvisory"] else "-",
            ";".join(r["fails"])))
    for b in boundaries:
        print("  boundary %s tail→head MAD=%.2f" % (b["pair"], b["tailVsHeadMad"]))
    print("[continuityGate] report: %s" % out)
    sys.exit(0 if overall == "PASS" else 1)


if __name__ == "__main__":
    main()
