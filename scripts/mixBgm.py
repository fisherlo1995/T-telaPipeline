#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""T-009 BGM 混音工具（ffmpeg；繁體中文註釋）

用途：依 bgmMixPlan.json 用 ffmpeg 把各段 BGM 混入成片：
- 每段依 start／end 時間碼延遲對齊、裁切到段長、套用音量（volumePercent）與淡入／淡出
- 保留原片畫面（-c:v copy，不重新編碼）與原聲；音訊以 amix 疊加並用 alimiter 防止爆音
- 有對白段落已在計畫中設定較低 BGM 音量（等效靜態 ducking）；完成後請人工試聽平衡

用法：
  py -3 T-telaPipeline/scripts/mixBgm.py --plan "<bgmCoverDir>/bgmMixPlan.json"
  py -3 T-telaPipeline/scripts/mixBgm.py --plan "..." --output "D:\\...\\final_bgm.mp4"
"""

from __future__ import annotations

import argparse
import json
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


def build_filter(segments: list[dict[str, Any]], video_duration: float, video_has_audio: bool) -> str:
    lines: list[str] = []
    if video_has_audio:
        lines.append("[0:a]aresample=48000,aformat=sample_fmts=fltp:channel_layouts=stereo[base0]")
    else:
        lines.append(f"anullsrc=r=48000:cl=stereo,atrim=duration={video_duration:.3f},asetpts=PTS-STARTPTS[base0]")
    mix_labels = ["[base0]"]
    for index, seg in enumerate(segments, start=1):
        dur = max(0.05, float(seg["end"]) - float(seg["start"]))
        volume = max(0.0, float(seg.get("volumePercent") or 100) / 100.0)
        fade_in = min(max(0.0, float(seg.get("fadeInSec") or 0.0)), dur)
        fade_out = min(max(0.0, float(seg.get("fadeOutSec") or 0.0)), dur)
        chain = [
            f"[{index}:a]atrim=0:{dur:.3f}",
            "asetpts=PTS-STARTPTS",
            "aresample=48000",
            "aformat=sample_fmts=fltp:channel_layouts=stereo",
            f"volume={volume:.3f}",
        ]
        if fade_in > 0:
            chain.append(f"afade=t=in:st=0:d={fade_in:.3f}")
        if fade_out > 0:
            fade_out_start = max(0.0, dur - fade_out)
            if fade_out_start < dur:
                chain.append(f"afade=t=out:st={fade_out_start:.3f}:d={fade_out:.3f}")
        delay_ms = int(round(max(0.0, float(seg["start"])) * 1000))
        chain.append(f"adelay={delay_ms}:all=1")
        label = f"bgm{index}"
        lines.append(",".join(chain) + f"[{label}]")
        mix_labels.append(f"[{label}]")
    mix = (
        "".join(mix_labels)
        + f"amix=inputs={len(mix_labels)}:duration=first:dropout_transition=0:normalize=0,"
        + "alimiter=limit=0.95:level=false,"
        + f"atrim=0:{video_duration:.3f}[aout]"
    )
    lines.append(mix)
    return ";".join(lines)


def main() -> int:
    configure_utf8()
    parser = argparse.ArgumentParser(description="T-009 BGM 混音（ffmpeg）：依 bgmMixPlan.json 用 ffmpeg 將各段 BGM 混入成片。")
    parser.add_argument("--plan", type=Path, required=True, help="bgmMixPlan.json 路徑")
    parser.add_argument("--output", type=Path, help="輸出 MP4 路徑；預設成片同目錄 <檔名>_bgm.mp4")
    parser.add_argument("--audioBitrate", default="192k", help="AAC 音訊位元率（預設 192k）")
    parser.add_argument("--dryRun", action="store_true", help="只印出 ffmpeg 指令，不實際執行")
    args = parser.parse_args()

    plan_path = args.plan.resolve()
    if not plan_path.exists():
        raise RuntimeError(f"找不到計畫檔：{plan_path}")
    plan = json.loads(plan_path.read_text(encoding="utf-8-sig"))
    video_path = Path(plan.get("videoPath") or (plan.get("video") or {}).get("path") or "")
    if not video_path.is_file():
        raise RuntimeError(f"找不到影片：{video_path}")
    segments = [s for s in (plan.get("segments") or []) if s.get("bgmFile") and Path(s["bgmFile"]).is_file()]
    if not segments:
        raise RuntimeError("計畫內沒有可用的 BGM 檔案（bgmFile）；請先以 prepareBgmMix.py --bgm 綁定音訊檔")

    ffmpeg_exe = shutil.which("ffmpeg")
    if not ffmpeg_exe:
        raise RuntimeError("找不到 ffmpeg；請確認已安裝或整合包 bin/ffmpeg 已加入 PATH")
    duration = probe_duration(video_path) or float((plan.get("video") or {}).get("durationSec") or 0.0)
    if duration <= 0:
        raise RuntimeError(f"無法讀取影片長度：{video_path}")
    video_has_audio = has_audio_stream(video_path)
    filter_complex = build_filter(segments, duration, video_has_audio)

    output = args.output.resolve() if args.output else video_path.with_name(f"{video_path.stem}_bgm.mp4")
    if output == video_path:
        raise RuntimeError("輸出路徑不可與原始影片相同，請用 --output 指定其他檔名")
    output.parent.mkdir(parents=True, exist_ok=True)

    cmd = [ffmpeg_exe, "-hide_banner", "-loglevel", "error", "-y", "-i", str(video_path)]
    for seg in segments:
        cmd.extend(["-i", str(seg["bgmFile"])])
    cmd.extend([
        "-filter_complex", filter_complex,
        "-map", "0:v:0", "-map", "[aout]",
        "-c:v", "copy",
        "-c:a", "aac", "-b:a", args.audioBitrate, "-ar", "48000",
        "-movflags", "+faststart",
        str(output),
    ])
    if args.dryRun:
        print(" ".join(cmd))
        return 0

    print(f"[T-009] 混入 {len(segments)} 段 BGM（原聲：{'有' if video_has_audio else '無，補靜音底'}）……")
    run_cmd(cmd)
    if not output.exists() or output.stat().st_size == 0:
        raise RuntimeError("ffmpeg 未產生有效輸出檔")
    result = {
        "createdAt": datetime.now().isoformat(timespec="seconds"),
        "planPath": str(plan_path),
        "videoPath": str(video_path),
        "output": str(output),
        "durationSec": duration,
        "segments": [
            {k: s.get(k) for k in ("segmentId", "start", "end", "title", "bgmFile", "volumePercent", "fadeInSec", "fadeOutSec")}
            for s in segments
        ],
    }
    (output.parent / "bgmMixResult.json").write_text(json.dumps(result, ensure_ascii=False, indent=2), encoding="utf-8")
    print(f"[T-009] 完成：{output}")
    print(f"[T-009] 結果紀錄：{output.parent / 'bgmMixResult.json'}")
    return 0


if __name__ == "__main__":
    try:
        raise SystemExit(main())
    except Exception as exc:
        print(f"[error] {exc}", file=sys.stderr)
        raise SystemExit(1)