#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
T-008 lipSyncGate.py — 對白口型硬閘（2026-12-25 用戶退回「男主說話沒有對口型／A10 台詞節拍與畫面不符」後新增）

做什麼（真量測，不是讀 auditFindings 的手寫布爾）：
  1. 只針對 manifest 標記 `lipSyncRequired: true` 的鏡（或 --codes 指定鏡）強制量測；
  2. 用 Tela /api/face-mask 取得逐幀人臉框（正規化 0..1），以語音段起點鎖定說話者人臉並逐幀追蹤；
  3. 語音段來自該鏡 prepareAudit --asr 產生的 transcript.json segments（沒有 transcript 直接 FAIL）；
  4. 量測「說話期間說話者臉在畫框內的比例」＋「嘴部區域運動量 vs 眼部區域運動量」：
     - 對鏡說話（on-camera）：臉部覆蓋 < 0.95、嘴部運動平均 < 4.0、或嘴/眼運動比 < 1.08 → FAIL；
     - 畫外音（off-screen）：不要求畫面人物開口，記 mode=off_camera PASS（但台詞仍由 auditIntegrity 的 ASR 帶調比對硬檢）。
  5. 輸出 `T-008/lipSyncGate_<stage>.json`；任何 FAIL 都會令 `auditIntegrityCheck.mjs` FAIL、`shotConcat` 拒拼。

用法：
  py -3 lipSyncGate.py --folder "<分支目錄>" --stage first [--codes A9,A10]
  py -3 lipSyncGate.py --video <mp4> --transcript <json> --code A10 --out <json>   # 校準/單鏡
"""
import argparse, hashlib, io, json, math, os, sys, time, urllib.request

FPS = 24.0
SERVER = os.environ.get("TELA_SERVER", "http://127.0.0.1:3002")

# 門檻（2026-12-25 校準：舊 v3.9 A9 螢幕女主 56f/口型 ok → ratio≈1.25 PASS；舊 v3.9 A10 嘴動 < 眼動 baseline → ratio≈0.91 FAIL）
MIN_FACE_COVERAGE = 0.95
MIN_MOUTH_MOTION = 4.0
MIN_MOUTH_EYE_RATIO = 1.08


def load_json(path):
    with io.open(path, "r", encoding="utf-8") as f:
        return json.load(f)


def sha256_file(path):
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def upload_file(path):
    boundary = "----t008lip%d" % int(time.time() * 1000)
    data = open(path, "rb").read()
    name = os.path.basename(path)
    head = (
        "--%s\r\nContent-Disposition: form-data; name=\"file\"; filename=\"%s\"\r\n"
        "Content-Type: application/octet-stream\r\n\r\n" % (boundary, name)
    ).encode("utf-8")
    tail = ("\r\n--%s--\r\n" % boundary).encode("utf-8")
    req = urllib.request.Request(
        SERVER + "/api/uploads", data=head + data + tail,
        headers={"Content-Type": "multipart/form-data; boundary=%s" % boundary},
    )
    with urllib.request.urlopen(req, timeout=180) as r:
        return json.loads(r.read().decode("utf-8"))


def face_boxes(path):
    up = upload_file(path)
    req = urllib.request.Request(
        SERVER + "/api/face-mask",
        data=json.dumps({"filename": up["filename"]}).encode("utf-8"),
        headers={"Content-Type": "application/json"},
    )
    with urllib.request.urlopen(req, timeout=240) as r:
        scan = json.loads(r.read().decode("utf-8"))
    boxes = scan.get("boxes") or []
    # 轉為正規化座標（Tela 回傳已是 0..1；若遇像素座標則用 width/height 正規化）
    w = float(scan.get("width") or 0) or 1.0
    h = float(scan.get("height") or 0) or 1.0
    norm = []
    for row in boxes:
        nr = []
        for f in row or []:
            x, y, fw, fh = float(f.get("x") or 0), float(f.get("y") or 0), float(f.get("w") or 0), float(f.get("h") or 0)
            if fw > 1.0 or fh > 1.0 or x > 1.0 or y > 1.0:
                x, y, fw, fh = x / w, y / h, fw / w, fh / h
            if fw > 0.004 and fh > 0.004:
                nr.append({"id": int(f.get("id") or 0), "x": x, "y": y, "w": fw, "h": fh})
        norm.append(nr)
    return norm


def iou(a, b):
    ax2, ay2 = a["x"] + a["w"], a["y"] + a["h"]
    bx2, by2 = b["x"] + b["w"], b["y"] + b["h"]
    ix = max(0.0, min(ax2, bx2) - max(a["x"], b["x"]))
    iy = max(0.0, min(ay2, by2) - max(a["y"], b["y"]))
    inter = ix * iy
    return inter / (a["w"] * a["h"] + b["w"] * b["h"] - inter + 1e-9)


def track_speaker(boxes, speech_frames):
    """在語音中段取最大人臉作說話者，前後逐幀用 IoU 追蹤；追不到即 None（不跳到其他觀眾臉）。"""
    if not speech_frames:
        return {}
    mid = speech_frames[len(speech_frames) // 3]
    if mid >= len(boxes):
        mid = max(0, len(boxes) - 1)
    tr = {}
    row = boxes[mid] if mid < len(boxes) else []
    cur = None
    if row:
        # 群像鏡（例如遠景觀眾席）：多張臉面積幾乎相同時，最大的單張臉可能只是鄰座
        # （實測 A4 v3.18：C02 與右鄰面積差 <3%，舊邏輯會誤選右鄰並量到鄰座閉嘴）。
        # 在面積 ≥ 最大臉 85% 的候選中，改選最接近畫面水平中心（0.5）的主體臉。
        max_area = max(x["w"] * x["h"] for x in row)
        main_candidates = [x for x in row if x["w"] * x["h"] >= 0.85 * max_area]
        cur = min(main_candidates, key=lambda x: abs((x["x"] + x["w"] / 2.0) - 0.5))
    tr[mid] = cur
    for i in range(mid + 1, len(boxes)):
        r = boxes[i]
        cand = None
        if cur and r:
            best = max(r, key=lambda x: iou(cur, x))
            if iou(cur, best) >= 0.15:
                cand = best
        tr[i] = cand
        if cand:
            cur = cand
    cur = tr.get(mid)
    for i in range(mid - 1, -1, -1):
        r = boxes[i]
        cand = None
        if cur and r:
            best = max(r, key=lambda x: iou(cur, x))
            if iou(cur, best) >= 0.15:
                cand = best
        tr[i] = cand
        if cand:
            cur = cand
    return tr


def norm_zh(text):
    return "".join(ch for ch in str(text or "") if "\u4e00" <= ch <= "\u9fff")

def lcs_len(a, b):
    if not a or not b:
        return 0
    m, n = len(a), len(b)
    dp = [0] * (n + 1)
    for i in range(1, m + 1):
        prev = 0
        for j in range(1, n + 1):
            cur = dp[j]
            dp[j] = prev + 1 if a[i - 1] == b[j - 1] else max(dp[j], dp[j - 1])
            prev = cur
    return dp[n]

def _pinyin_syllables(text):
    """Toneless pinyin syllables for ASR homophone tolerance (借过/接过/结果 all -> jie guo)."""
    zh = norm_zh(text)
    try:
        from pypinyin import lazy_pinyin
        return lazy_pinyin(zh)
    except Exception:
        return list(zh)

def assign_line_segments(all_segs, spec):
    """Mixed mode: assign ASR segments to declared dialogue lines by toneless-pinyin LCS (homophone tolerant)."""
    assigned = {i: [] for i in range(len(spec))}
    scores = []
    for seg in all_segs:
        heard = _pinyin_syllables(seg.get("text"))
        best_i, best_score = -1, 0.0
        for i, sp in enumerate(spec):
            want = _pinyin_syllables(sp.get("text"))
            score = lcs_len(heard, want) / max(1, len(want))
            if score > best_score:
                best_i, best_score = i, score
        scores.append(best_score)
        if best_i >= 0 and best_score >= 0.6:
            assigned[best_i].append(seg)
    return assigned, scores

def refine_segments_by_energy(video, segs):
    """Trim coarse ASR/VAD segment boundaries to the actual speech energy inside each segment.
    ASR segments often start ~0.3s before voicing and end after a cut; using raw VAD bounds would
    measure mouth/eye motion during silent head movement and miss the speaker after a cut.
    Keeps each segment's text; only tightens start/end to -12 dB below the segment's speech peak."""
    import subprocess
    import numpy as np
    SR = 16000
    try:
        raw = subprocess.run(
            ["ffmpeg", "-v", "error", "-i", video, "-vn", "-ac", "1", "-ar", str(SR), "-f", "s16le", "-"],
            check=True, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL).stdout
        pcm = np.frombuffer(raw, dtype=np.int16).astype(np.float32) / 32768.0
    except Exception:
        return segs
    if len(pcm) < SR // 10:
        return segs
    hop = SR // 100  # 10 ms
    nwin = len(pcm) // hop
    env = np.sqrt(np.mean(pcm[: nwin * hop].reshape(nwin, hop) ** 2, axis=1) + 1e-12)
    env_db = 20.0 * np.log10(env + 1e-9)
    out = []
    for s in segs:
        a = max(0, int(round(s["start"] * 100)))
        b = min(nwin, int(round(s["end"] * 100)))
        if b - a < 3:
            out.append(s)
            continue
        part = env_db[a:b]
        peak = float(np.percentile(part, 95))
        thr = peak - 12.0
        active = np.where(part >= thr)[0]
        if len(active) == 0:
            out.append(s)
            continue
        # require >=2 consecutive active windows to ignore single clicks
        mask = part >= thr
        runs = []
        st = None
        for i, v in enumerate(mask):
            if v and st is None:
                st = i
            if (not v or i == len(mask) - 1) and st is not None:
                en = i if not v else i + 1
                if en - st >= 2:
                    runs.append((st, en))
                st = None
        if not runs:
            out.append(s)
            continue
        first = a + runs[0][0]
        last = a + runs[-1][1]
        ns = dict(s)
        ns["start"] = round(first * 0.01, 3)
        ns["end"] = round(last * 0.01, 3)
        ns["vadStart"] = s["start"]
        ns["vadEnd"] = s["end"]
        out.append(ns)
    return out


def analyze_video(video, transcript, line_spec=None):
    import cv2
    import numpy as np

    cap = cv2.VideoCapture(video)
    if not cap.isOpened():
        raise RuntimeError("無法開啟影片：%s" % video)
    frames = []
    while True:
        ok, fr = cap.read()
        if not ok:
            break
        frames.append(cv2.cvtColor(fr, cv2.COLOR_BGR2GRAY))
    cap.release()
    n = len(frames)
    if not n:
        raise RuntimeError("影片沒有解出任何幀")
    H, W = frames[0].shape

    all_segs = []
    for s in (transcript.get("segments") or []):
        try:
            all_segs.append({"start": float(s.get("start") or 0), "end": float(s.get("end") or 0), "text": str(s.get("text") or "")})
        except Exception:
            pass
    all_segs = [s for s in all_segs if s["end"] > s["start"]]
    if not all_segs:
        return {"n": n, "segs": [], "error": "transcript.segments 為空（無法定位語音段）"}
    if line_spec:
        all_segs = refine_segments_by_energy(video, all_segs)
    off_segs = []
    line_assign = None
    if line_spec:
        assigned, scores = assign_line_segments(all_segs, line_spec)
        on_idx = [i for i, sp in enumerate(line_spec) if sp.get("onCamera")]
        off_idx = [i for i, sp in enumerate(line_spec) if not sp.get("onCamera")]
        segs = [x for i in on_idx for x in assigned.get(i, [])]
        off_segs = [x for i in off_idx for x in assigned.get(i, [])]
        segs.sort(key=lambda x: x["start"]); off_segs.sort(key=lambda x: x["start"])
        line_assign = {"assigned": {str(i): assigned.get(i, []) for i in range(len(line_spec))}, "scores": [round(x, 3) for x in scores]}
        if not segs:
            return {"n": n, "segs": [], "error": "混合模式：ASR 找不到在鏡台詞的語音段"}
        if not off_segs:
            return {"n": n, "segs": segs, "offCameraSegments": [], "lineAssign": line_assign, "error": "混合模式：ASR 找不到畫外台詞的語音段"}
        on_end = max(x["end"] for x in segs)
        off_start = min(x["start"] for x in off_segs)
        if off_start + 0.05 < on_end:
            return {"n": n, "segs": segs, "offCameraSegments": off_segs, "lineAssign": line_assign, "error": "混合模式：畫外台詞在在鏡台詞結束前就開始（重疊）"}
    else:
        segs = all_segs

    sf = set()
    for s in segs:
        a = max(0, int(math.floor(s["start"] * FPS)))
        b = min(n - 1, int(math.ceil(s["end"] * FPS)) - 1)
        for i in range(a, b + 1):
            sf.add(i)
    sf = sorted(sf)
    boxes = face_boxes(video)
    if len(boxes) < n:
        boxes = boxes + [[] for _ in range(n - len(boxes))]
    tr = track_speaker(boxes, sf)

    cov_n = sum(1 for i in sf if tr.get(i) is not None)
    coverage = cov_n / max(1, len(sf))
    mouth_vals, eye_vals, lines = [], [], []
    for i in sf:
        if i <= 0 or not tr.get(i) or not tr.get(i - 1):
            continue
        b = tr[i]
        mx0 = max(0, min(W - 1, int((b["x"] + 0.25 * b["w"]) * W)))
        mx1 = max(mx0 + 2, min(W, int((b["x"] + 0.75 * b["w"]) * W)))
        my0 = max(0, min(H - 1, int((b["y"] + 0.60 * b["h"]) * H)))
        my1 = max(my0 + 2, min(H, int((b["y"] + 0.95 * b["h"]) * H)))
        ex0 = max(0, min(W - 1, int((b["x"] + 0.20 * b["w"]) * W)))
        ex1 = max(ex0 + 2, min(W, int((b["x"] + 0.80 * b["w"]) * W)))
        ey0 = max(0, min(H - 1, int((b["y"] + 0.18 * b["h"]) * H)))
        ey1 = max(ey0 + 2, min(H, int((b["y"] + 0.48 * b["h"]) * H)))
        md = float(np.abs(frames[i][my0:my1, mx0:mx1].astype("float32") - frames[i - 1][my0:my1, mx0:mx1].astype("float32")).mean())
        ed = float(np.abs(frames[i][ey0:ey1, ex0:ex1].astype("float32") - frames[i - 1][ey0:ey1, ex0:ex1].astype("float32")).mean())
        mouth_vals.append(md)
        eye_vals.append(ed)
        lines.append({"frame": i + 1, "mouth": round(md, 2), "eye": round(ed, 2)})

    mouth_mean = float(np.mean(mouth_vals)) if mouth_vals else 0.0
    eye_mean = float(np.mean(eye_vals)) if eye_vals else 0.0
    ratio = mouth_mean / max(eye_mean, 1e-6)
    active = sum(1 for d in mouth_vals if d >= 4.0)
    return {
        "n": n, "width": W, "height": H, "mode": "mixed" if line_spec else "on_camera",
        "segs": segs, "offCameraSegments": off_segs, "lineAssign": line_assign,
        "onCameraSegmentCount": len(segs), "offCameraSegmentCount": len(off_segs),
        "offCameraAfterOnCamera": (not line_spec) or (bool(segs) and bool(off_segs) and min(x["start"] for x in off_segs) + 0.05 >= max(x["end"] for x in segs)),
        "speechFrames": [sf[0] + 1, sf[-1] + 1] if sf else None,
        "speechFrameCount": len(sf), "speechDurationSec": round(len(sf) / FPS, 3),
        "facePresentFrames": sum(1 for i in sf if tr.get(i) is not None),
        "faceCoverageDuringSpeech": round(coverage, 3),
        "mouthMotionMean": round(mouth_mean, 2),
        "eyeMotionMean": round(eye_mean, 2),
        "mouthEyeRatio": round(ratio, 3),
        "mouthActiveFrames": active,
        "trackedFaceXFirst": round(tr[sf[0]]["x"], 3) if sf and tr.get(sf[0]) else None,
        "trackedFaceXLast": round(tr[sf[-1]]["x"], 3) if sf and tr.get(sf[-1]) else None,
        "perFrame": lines,
    }


def classify_speaker(story):
    sp = str(story.get("speaker") or "")
    dlg = str(story.get("dialogue") or "").strip()
    if not dlg or dlg in ("（無）", "(無)", "無", "—", "-"):
        return "no_dialogue"
    if any(k in sp for k in ("畫外", "画外", "旁白", "off-screen", "offscreen", "VO")):
        return "off_camera"
    return "on_camera"


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--folder")
    ap.add_argument("--stage", default="first")
    ap.add_argument("--codes", default="")
    ap.add_argument("--video")
    ap.add_argument("--transcript")
    ap.add_argument("--code")
    ap.add_argument("--out")
    args = ap.parse_args()

    if args.video:
        tr = load_json(args.transcript)
        m = analyze_video(args.video, tr)
        fails = []
        if m.get("error"):
            fails.append(m["error"])
        else:
            if m["faceCoverageDuringSpeech"] < MIN_FACE_COVERAGE:
                fails.append("說話期間說話者臉在框比例 %.3f < %.2f" % (m["faceCoverageDuringSpeech"], MIN_FACE_COVERAGE))
            if m["mouthMotionMean"] < MIN_MOUTH_MOTION:
                fails.append("嘴部運動平均 %.2f < %.2f" % (m["mouthMotionMean"], MIN_MOUTH_MOTION))
            if m["mouthEyeRatio"] < MIN_MOUTH_EYE_RATIO:
                fails.append("嘴/眼運動比 %.3f < %.2f（嘴部沒有比眼部/鏡頭運動更活躍，口型不同步）" % (m["mouthEyeRatio"], MIN_MOUTH_EYE_RATIO))
        out = {"code": args.code or "TEST", "mode": "on_camera", "verdict": "PASS" if not fails else "FAIL", "fails": fails, "metrics": m, "video": args.video}
        print(json.dumps(out, ensure_ascii=False, indent=2)[:4000])
        if args.out:
            io.open(args.out, "w", encoding="utf-8").write(json.dumps(out, ensure_ascii=False, indent=2))
        return 0 if not fails else 1

    if not args.folder:
        ap.error("需要 --folder 或 --video")
    folder = os.path.abspath(args.folder)
    t8 = os.path.join(folder, "T-008")
    q = load_json(os.path.join(folder, "T-007", "shotQueue.json"))
    man = load_json(os.path.join(folder, "T-006", "telaAssets", "telaAssetManifest.json"))
    ms = {str(s.get("code")): s for s in (man.get("shots") or [])}
    story = {}
    for cand in ("R-004/storyboard_v3.json", "R-004/storyboard.json", "T-003/storyboard60s.json", "T-003/storyboard.json"):
        p = os.path.join(folder, cand)
        if os.path.exists(p):
            try:
                sj = load_json(p)
                if sj.get("shots"):
                    story = {str(s.get("code") or s.get("id")): s for s in sj["shots"]}
                    break
            except Exception:
                pass
    codes = [c.strip() for c in args.codes.split(",") if c.strip()]
    stage_sfx = "" if args.stage == "first" else "_" + args.stage
    results = []
    for it in q.get("items") or []:
        code = str(it.get("code"))
        mshot = ms.get(code) or {}
        if not mshot.get("lipSyncRequired") and code not in codes:
            continue
        st = (it.get("stages") or {}).get(args.stage) or {}
        if st.get("status") != "done":
            results.append({"code": code, "verdict": "FAIL", "fails": ["stage %s 尚未完成" % args.stage]})
            continue
        video = st.get("file") or os.path.join(folder, "T-007", "%s%s.mp4" % (code, stage_sfx))
        adir = os.path.join(t8, "shots", code + stage_sfx)
        tr_path = os.path.join(adir, "transcript.json")
        line_spec = None
        story_shot = story.get(code) or story.get(str(it.get("shotId") or "")) or {}
        for cand_spec in (mshot.get("lipSyncSegments"), story_shot.get("lipSyncSegments")):
            if isinstance(cand_spec, list) and cand_spec:
                line_spec = cand_spec
                break
        mode = "mixed" if line_spec else classify_speaker(story_shot)
        fails = []
        metrics = None
        if mode == "no_dialogue":
            fails.append("lipSyncRequired 但分鏡無台詞")
        if not os.path.exists(video):
            fails.append("找不到成片 %s" % video)
        if not os.path.exists(tr_path):
            fails.append("缺少 transcript.json（ASR 未跑）")
        if not fails:
            transcript = load_json(tr_path)
            if str(transcript.get("status") or "") != "completed":
                fails.append("transcript.status=%s" % transcript.get("status"))
            try:
                metrics = analyze_video(video, transcript, line_spec if mode == "mixed" else None)
            except Exception as e:  # noqa
                fails.append("量測失敗：%s" % e)
            if metrics and metrics.get("error"):
                fails.append(metrics["error"])
            elif metrics and mode in ("on_camera", "mixed"):
                if metrics["faceCoverageDuringSpeech"] < MIN_FACE_COVERAGE:
                    fails.append("說話期間說話者臉在框比例 %.3f < %.2f" % (metrics["faceCoverageDuringSpeech"], MIN_FACE_COVERAGE))
                if metrics["mouthMotionMean"] < MIN_MOUTH_MOTION:
                    fails.append("嘴部運動平均 %.2f < %.2f" % (metrics["mouthMotionMean"], MIN_MOUTH_MOTION))
                if metrics["mouthEyeRatio"] < MIN_MOUTH_EYE_RATIO:
                    fails.append("嘴/眼運動比 %.3f < %.2f（嘴部沒有比眼部/鏡頭運動更活躍，口型不同步）" % (metrics["mouthEyeRatio"], MIN_MOUTH_EYE_RATIO))
        results.append({
            "code": code, "mode": mode, "verdict": "PASS" if not fails else "FAIL",
            "offCameraLineVerified": bool(metrics and mode == "mixed" and metrics.get("offCameraSegmentCount", 0) > 0 and metrics.get("offCameraAfterOnCamera")),
            "fails": fails, "video": video, "videoSha256": sha256_file(video) if os.path.exists(video) else None,
            "metrics": {k: v for k, v in (metrics or {}).items() if k != "perFrame"} if metrics else None,
            "thresholds": {"minFaceCoverage": MIN_FACE_COVERAGE, "minMouthMotion": MIN_MOUTH_MOTION, "minMouthEyeRatio": MIN_MOUTH_EYE_RATIO},
            "measuredAt": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
        })
    overall = "PASS" if results and all(r["verdict"] == "PASS" for r in results) else "FAIL"
    out = {"skill": "T-telaPipeline（T-008）", "gate": "lipSyncGate", "stage": args.stage, "overall": overall,
           "pass": sum(1 for r in results if r["verdict"] == "PASS"), "total": len(results), "shots": results,
           "generatedAt": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())}
    out_path = args.out or os.path.join(t8, "lipSyncGate_%s.json" % args.stage)
    os.makedirs(os.path.dirname(out_path), exist_ok=True)
    io.open(out_path, "w", encoding="utf-8").write(json.dumps(out, ensure_ascii=False, indent=2))
    print("[lipSyncGate] stage=%s overall=%s PASS %d/%d -> %s" % (args.stage, overall, out["pass"], out["total"], out_path))
    for r in results:
        print("  %s %s %s %s" % (r["code"], r.get("mode"), r["verdict"], "; ".join(r.get("fails") or [])))
    return 0 if overall == "PASS" else 1


if __name__ == "__main__":
    sys.exit(main())