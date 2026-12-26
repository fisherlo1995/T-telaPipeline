#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""T-008 台詞 ASR 核對（繁體中文註釋）
用法：py -3 T-telaPipeline/scripts/asrCheck.py --video <mp4> --auditDir <dir> --branch <branch> --startSec <段起始> --endSec <段結束>
以 faster-whisper（CPU int8）轉寫整段音訊，輸出 transcript.json，並與 V-003 分鏡劇本台詞逐句比對（正規化後的字元序列比對）。
"""
import argparse
import json
import re
import sys
from pathlib import Path


def normalize(text: str) -> str:
    # 去除標點、空白與全半角差異，只保留中英數字
    return re.sub(r"[^\u4e00-\u9fffA-Za-z0-9]", "", text or "").lower()


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--video", required=True)
    ap.add_argument("--auditDir", required=True)
    ap.add_argument("--branch", required=True)
    ap.add_argument("--startSec", type=float, required=True)
    ap.add_argument("--endSec", type=float, required=True)
    ap.add_argument("--model", default="small")
    args = ap.parse_args()

    from faster_whisper import WhisperModel

    model = WhisperModel(args.model, device="cpu", compute_type="int8")
    segments, info = model.transcribe(args.video, language="zh", vad_filter=True)
    # ASR 常輸出簡體，轉為繁體再與劇本比對（無 zhconv 時維持原樣）
    try:
        from zhconv import convert as to_trad
    except Exception:
        to_trad = lambda s: s
    rows = []
    for seg in segments:
        rows.append({"start": round(float(seg.start), 3), "end": round(float(seg.end), 3), "text": to_trad(seg.text.strip(), "zh-hant")})

    # 讀取分鏡劇本台詞（落在本段時間範圍內的鏡頭）
    sb = Path(args.branch) / "V-003" / "storyboard60s.json"
    expected = []
    if sb.exists():
        data = json.loads(sb.read_text(encoding="utf-8"))
        for shot in data.get("shots", []):
            st = float(shot.get("startSec", 0))
            if args.startSec - 0.001 <= st < args.endSec - 0.001 and shot.get("dialogue"):
                expected.append({
                    "shotId": shot.get("id"),
                    "startSec": st,
                    "speaker": shot.get("speaker") or shot.get("characters"),
                    "dialogue": shot["dialogue"],
                })

    full = "".join(r["text"] for r in rows)
    norm_full = normalize(full)
    checks = []
    for item in expected:
        needle = normalize(item["dialogue"])
        pos = norm_full.find(needle)
        checks.append({**item, "normalized": needle, "exactMatch": pos >= 0, "position": pos})

    out_dir = Path(args.auditDir)
    out_dir.mkdir(parents=True, exist_ok=True)
    payload = {
        "status": "completed",
        "language": getattr(info, "language", "zh"),
        "model": args.model,
        "segments": rows,
        "expected": checks,
        "fullText": full,
    }
    (out_dir / "transcript.json").write_text(json.dumps(payload, ensure_ascii=False, indent=2), encoding="utf-8")

    print("=== ASR 轉寫 ===")
    for r in rows:
        print(f"{r['start']:6.2f} - {r['end']:6.2f}  {r['text']}")
    print("=== 與劇本台詞比對 ===")
    for c in checks:
        print(f"{c['shotId']} [{c['startSec']}s] {'OK ' if c['exactMatch'] else 'MISS'} 劇本：{c['dialogue']}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
