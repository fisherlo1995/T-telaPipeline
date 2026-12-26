#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""V-009 音訊母帶／響度正規化工具（ffmpeg loudnorm；繁體中文註釋）

用途：把成片（V-007 生成、V-008 審計後、或 mixBgm.py 混音後）的音訊軌做 EBU R128 響度母帶：
- 兩段式 loudnorm（先量測，再用 measured_* 做線性校正），畫面以 -c:v copy 不重編碼
- 預設目標：I=-14 LUFS、TP=-1 dBTP、LRA=11（V-008 audioChecklist 標準）
- 對應 V-008 審計最常見的 S3：響度偏高（-8～-11 LUFS）、True Peak > 0 dBTP、削波

用法：
  py -3 T-telaPipeline/scripts/masterAudio.py --video "<final.mp4>"
  py -3 T-telaPipeline/scripts/masterAudio.py --video "..." --output "D:\\...\\final_master.mp4"
  py -3 T-telaPipeline/scripts/masterAudio.py --video "..." --targetI -14 --targetTP -1
"""

from __future__ import annotations

import argparse
import json
import re
import shutil
import subprocess
import sys
from datetime import datetime
from pathlib import Path
from typing import Any


def configure_utf8() -> None:
    for stream in (sys.stdout, sys.stderr):
        reconfigure = getattr(stream, "reconfigure", None)
        if callable(reconfigure):
            try:
                reconfigure(encoding="utf-8", errors="replace")
            except (LookupError, OSError):
                pass


def run_cmd(args: list[str], *, check: bool = True) -> subprocess.CompletedProcess[str]:
    result = subprocess.run(args, capture_output=True, text=True, encoding="utf-8", errors="replace")
    if check and result.returncode != 0:
        raise RuntimeError(f"指令失敗（{args[0]}）：{result.stderr[-800:]}")
    return result


def probe_duration(path: Path) -> float:
    result = run_cmd(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "default=nw=1:nk=1", str(path)])
    try:
        return float(result.stdout.strip() or 0.0)
    except ValueError:
        return 0.0


def has_audio_stream(path: Path) -> bool:
    result = run_cmd(["ffprobe", "-v", "error", "-select_streams", "a", "-show_entries", "stream=index", "-of", "csv=p=0", str(path)])
    return bool(result.stdout.strip())


def measure_loudness(ffmpeg_exe: str, video: Path, target_i: float, target_tp: float, target_lra: float) -> dict[str, Any]:
    """第一段：loudnorm 量測（只分析音訊，不輸出檔案）。"""
    args = [
        ffmpeg_exe, "-hide_banner", "-nostats", "-i", str(video),
        "-vn", "-af", f"loudnorm=I={target_i}:TP={target_tp}:LRA={target_lra}:print_format=json",
        "-f", "null", "-",
    ]
    result = run_cmd(args)
    stderr = result.stderr or ""
    match = re.search(r"\{\s*\"input_i\".*?\}", stderr, re.S)
    if not match:
        raise RuntimeError("無法從 ffmpeg loudnorm 輸出解析量測 JSON")
    data = json.loads(match.group(0))
    return data


def fmt(value: Any, default: str = "0") -> str:
    text = str(value if value is not None else default).strip()
    try:
        float(text)
    except ValueError:
        return default
    return text


def main() -> int:
    configure_utf8()
    parser = argparse.ArgumentParser(description="V-009 音訊母帶：以 ffmpeg loudnorm 兩段式把成片音訊正規化到目標響度（畫面 -c:v copy）。")
    parser.add_argument("--video", type=Path, required=True, help="輸入影片路徑")
    parser.add_argument("--output", type=Path, help="輸出 MP4 路徑；預設輸入同目錄 <檔名>_master.mp4")
    parser.add_argument("--targetI", type=float, default=-14.0, help="目標 Integrated LUFS（預設 -14）")
    parser.add_argument("--targetTP", type=float, default=-1.0, help="目標 True Peak dBTP（預設 -1）")
    parser.add_argument("--targetLRA", type=float, default=11.0, help="目標 LRA（預設 11）")
    parser.add_argument("--audioBitrate", default="192k", help="AAC 音訊位元率（預設 192k）")
    parser.add_argument("--dryRun", action="store_true", help="只量測與列印計畫，不輸出檔案")
    args = parser.parse_args()

    video = args.video.resolve()
    if not video.is_file():
        raise RuntimeError(f"找不到影片：{video}")
    ffmpeg_exe = shutil.which("ffmpeg")
    if not ffmpeg_exe:
        raise RuntimeError("找不到 ffmpeg；請確認已安裝或整合包 bin/ffmpeg 已加入 PATH")
    if not has_audio_stream(video):
        raise RuntimeError(f"影片沒有音訊串流：{video}")

    duration = probe_duration(video)
    before = measure_loudness(ffmpeg_exe, video, args.targetI, args.targetTP, args.targetLRA)

    output = args.output.resolve() if args.output else video.with_name(f"{video.stem}_master.mp4")
    if output == video:
        raise RuntimeError("輸出路徑不可與原始影片相同，請用 --output 指定其他檔名")
    output.parent.mkdir(parents=True, exist_ok=True)

    measured = {
        "measured_I": fmt(before.get("input_i")),
        "measured_TP": fmt(before.get("input_tp")),
        "measured_LRA": fmt(before.get("input_lra")),
        "measured_thresh": fmt(before.get("input_thresh")),
        "offset": fmt(before.get("target_offset")),
    }
    loudnorm_filter = (
        f"loudnorm=I={args.targetI}:TP={args.targetTP}:LRA={args.targetLRA}:"
        f"measured_I={measured['measured_I']}:measured_TP={measured['measured_TP']}:"
        f"measured_LRA={measured['measured_LRA']}:measured_thresh={measured['measured_thresh']}:"
        f"offset={measured['offset']}:linear=true:print_format=json"
    )
    cmd = [
        ffmpeg_exe, "-hide_banner", "-nostats", "-y", "-i", str(video),
        "-map", "0:v:0", "-map", "0:a:0",
        "-c:v", "copy",
        "-af", loudnorm_filter,
        "-c:a", "aac", "-b:a", args.audioBitrate, "-ar", "48000",
        "-movflags", "+faststart",
        str(output),
    ]

    result: dict[str, Any] = {
        "ok": False,
        "script": "masterAudio.py",
        "timestamp": datetime.now().isoformat(timespec="seconds"),
        "inputPath": str(video),
        "outputPath": str(output),
        "durationSec": round(duration, 3),
        "target": {"I": args.targetI, "TP": args.targetTP, "LRA": args.targetLRA},
        "before": {
            "input_i": before.get("input_i"),
            "input_tp": before.get("input_tp"),
            "input_lra": before.get("input_lra"),
            "input_thresh": before.get("input_thresh"),
        },
    }

    if args.dryRun:
        result["ok"] = True
        result["dryRun"] = True
        result["command"] = cmd
        print(json.dumps(result, ensure_ascii=False, indent=2))
        return 0

    run_cmd(cmd)
    after = measure_loudness(ffmpeg_exe, output, args.targetI, args.targetTP, args.targetLRA)
    result["after"] = {
        "input_i": after.get("input_i"),
        "input_tp": after.get("input_tp"),
        "input_lra": after.get("input_lra"),
    }
    result["ok"] = True
    result_path = output.with_name("masterAudioResult.json")
    result_path.write_text(json.dumps(result, ensure_ascii=False, indent=2), encoding="utf-8")
    result["resultPath"] = str(result_path)
    print(json.dumps(result, ensure_ascii=False, indent=2))
    return 0


if __name__ == "__main__":
    try:
        raise SystemExit(main())
    except Exception as exc:  # noqa: BLE001
        print(json.dumps({"ok": False, "error": str(exc)}, ensure_ascii=False))
        raise SystemExit(1)