#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""T-009 BGM 混音計畫準備工具（ffmpeg；繁體中文註釋）

把 bgmRecommendations.json 的推薦結果轉成 ffmpeg 混音計畫：
- 讀取 bgmRecommendations.json（必要）與同目錄的 bgmCoverManifest.json／bgmBrief.json（取段落時間碼與對白資訊）
- 綁定各段 BGM 音訊檔（--bgm "SEG-01=<絕對路徑>;SEG-02=<路徑>" 或推薦條目的 localFile／bgmFile 欄位）
- 產生 bgmMixPlan.json（段落時間碼、音量、淡入淡出、輸出檔路徑、mixCommand）
- 產生 bgmMixTask.md（段落表與 mixBgm.py 執行指令）

用法範例：
  py -3 T-telaPipeline/scripts/prepareBgmMix.py \
    --recommendations "<bgmCoverDir>/bgmRecommendations.json" \
    --video "<成片.mp4>" \
    --bgm "SEG-01=D:\\music\\bgm1.mp3;SEG-02=D:\\music\\bgm2.mp3"
"""

from __future__ import annotations

import argparse
import json
import math
import re
import sys
from datetime import datetime
from pathlib import Path
from typing import Any

TIMECODE_RE = re.compile(r"(\d{1,2}):(\d{2})(?:[.,](\d{1,3}))?")


def configure_utf8() -> None:
    for stream in (sys.stdout, sys.stderr):
        reconfigure = getattr(stream, "reconfigure", None)
        if callable(reconfigure):
            try:
                reconfigure(encoding="utf-8", errors="replace")
            except (LookupError, OSError):
                pass


def format_time(seconds: float) -> str:
    seconds = max(0.0, float(seconds))
    minutes = int(seconds // 60)
    rest = seconds - minutes * 60
    return f"{minutes:02d}:{rest:06.3f}"


def parse_timecode(text: str) -> float | None:
    match = TIMECODE_RE.search(text or "")
    if not match:
        return None
    minutes = int(match.group(1))
    seconds = float(match.group(2) + ("." + match.group(3) if match.group(3) else ""))
    return minutes * 60 + seconds


def parse_assignments(values: list[str] | None) -> dict[str, str]:
    mapping: dict[str, str] = {}
    for raw in values or []:
        for part in str(raw).replace("\n", ";").split(";"):
            part = part.strip()
            if not part:
                continue
            if "=" not in part:
                raise RuntimeError(f"參數格式需為 KEY=VALUE：{part}")
            key, value = part.split("=", 1)
            mapping[key.strip()] = value.strip().strip('"')
    return mapping


def load_json(path: Path) -> Any:
    return json.loads(path.read_text(encoding="utf-8-sig"))


def load_timeline(rec_dir: Path, explicit: Path | None) -> dict[str, dict[str, Any]]:
    """讀取 bgmCoverManifest.json／bgmBrief.json，回傳 segmentId → {start,end,hasDialogue,mood}。"""
    timeline: dict[str, dict[str, Any]] = {}
    candidates: list[Path] = []
    if explicit:
        candidates.append(explicit)
    candidates.extend([rec_dir / "bgmCoverManifest.json", rec_dir / "bgmBrief.json"])
    for file in candidates:
        if not file.exists():
            continue
        try:
            data = load_json(file)
        except (OSError, json.JSONDecodeError):
            continue
        segments = data.get("bgmSegments") if isinstance(data, dict) else None
        if not segments and isinstance(data, dict):
            segments = data.get("segments")
        if isinstance(segments, list) and segments:
            for seg in segments:
                seg_id = str(seg.get("id") or seg.get("segmentId") or "").strip()
                if not seg_id:
                    continue
                timeline[seg_id] = {
                    "start": float(seg.get("start") or 0.0),
                    "end": float(seg.get("end") or 0.0),
                    "hasDialogue": bool(seg.get("hasDialogue")),
                    "mood": seg.get("mood") or "",
                    "source": str(file),
                }
            if timeline:
                break
    return timeline


def resolve_video(args: argparse.Namespace, rec_dir: Path) -> Path:
    if args.video:
        return args.video.resolve()
    manifest = rec_dir / "bgmCoverManifest.json"
    if manifest.exists():
        try:
            data = load_json(manifest)
            video = (data.get("video") or {}).get("path") if isinstance(data, dict) else None
            if video and Path(video).exists():
                return Path(video).resolve()
        except (OSError, json.JSONDecodeError):
            pass
    brief = rec_dir / "bgmBrief.json"
    if brief.exists():
        try:
            data = load_json(brief)
            video = (data.get("video") or {}).get("path") if isinstance(data, dict) else None
            if video and Path(video).exists():
                return Path(video).resolve()
        except (OSError, json.JSONDecodeError):
            pass
    raise RuntimeError("找不到影片：請提供 --video，或確認 bgmRecommendations.json 同目錄有 bgmCoverManifest.json／bgmBrief.json")


def probe_duration(video_path: Path) -> float:
    try:
        import subprocess
        result = subprocess.run(
            ["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "default=nw=1:nk=1", str(video_path)],
            capture_output=True, text=True, encoding="utf-8", errors="replace",
        )
        if result.returncode == 0:
            return round(float(result.stdout.strip() or 0.0), 3)
    except Exception:
        pass
    return 0.0


def pick_recommendation(recs: list[dict[str, Any]], index: int) -> dict[str, Any] | None:
    if not recs:
        return None
    ordered = sorted(recs, key=lambda r: int(r.get("rank") or 999))
    if 1 <= index <= len(ordered):
        return ordered[index - 1]
    return ordered[0]


def rec_file_path(rec: dict[str, Any], rec_dir: Path) -> Path | None:
    for key in ("localFile", "bgmFile", "file", "audioPath"):
        value = rec.get(key)
        if isinstance(value, str) and value.strip():
            path = Path(value.strip()).expanduser()
            if not path.is_absolute():
                path = rec_dir / path
            return path.resolve()
    return None


def build_markdown(plan: dict[str, Any]) -> str:
    lines = [
        "# T-009 BGM 混音計畫（ffmpeg）",
        "",
        f"- 產生時間：{plan['createdAt']}",
        f"- 成片：`{plan['videoPath']}`（{plan['video']['durationSec']} 秒）",
        f"- 計畫檔：`bgmMixPlan.json`",
        f"- 預計輸出：`{plan['outputPath']}`",
        f"- 未綁定 BGM 的段落：{'、'.join(plan['missingFiles']) or '無'}",
        "",
        "## 段落計畫",
        "",
        "| 段落 | 時間碼 | 情緒 | 對白 | BGM 標題 | BGM 檔案 | 音量 | 淡入／淡出 |",
        "| --- | --- | --- | --- | --- | --- | --- | --- |",
    ]
    for seg in plan["segments"]:
        lines.append(
            f"| {seg['segmentId']} | {seg['startTimecode']}–{seg['endTimecode']} | {seg.get('mood') or '-'} | "
            f"{'有' if seg.get('hasDialogue') else '無'} | {seg.get('title') or '-'} | "
            f"{Path(seg['bgmFile']).name if seg.get('bgmFile') else '（待補）'} | {seg['volumePercent']}% | "
            f"{seg['fadeInSec']}s／{seg['fadeOutSec']}s |"
        )
    lines.extend([
        "",
        "## 執行混音",
        "",
        "```bash",
        plan["mixCommand"],
        "```",
        "",
        "- 影片串流以 `-c:v copy` 直接複製，不重新編碼畫面；音訊重新編碼為 AAC 192k。",
        "- 各段 BGM 依時間碼延遲對齊、裁切、套用音量與淡入淡出，`amix` 後以 `alimiter` 防止削波。",
        "- 有對白段落 BGM 音量較低（`--dialogueVolume`，預設 35%）；無對白段落用 `--musicVolume`（預設 65%）。",
        "- 完成後輸出 `bgmMixResult.json`；請試聽對白段，確認 BGM 沒有蓋過人聲。",
        "",
    ])
    return "\n".join(lines)


def main() -> int:
    configure_utf8()
    parser = argparse.ArgumentParser(description="T-009 BGM 混音計畫：由 bgmRecommendations.json 產生 ffmpeg 混音計畫（bgmMixPlan.json）。")
    parser.add_argument("--recommendations", type=Path, required=True, help="bgmRecommendations.json 路徑")
    parser.add_argument("--video", type=Path, help="成片路徑；省略時讀同目錄 bgmCoverManifest.json／bgmBrief.json")
    parser.add_argument("--timeline", type=Path, help="指定 bgmCoverManifest.json 或 bgmBrief.json 取得段落時間")
    parser.add_argument("--bgm", action="append", help='各段 BGM 檔案："SEG-01=D:\\music\\a.mp3;SEG-02=..."（可重複指定）')
    parser.add_argument("--pick", action="append", help='選用第 N 首推薦："SEG-01=2"（預設第 1 首）')
    parser.add_argument("--dialogueVolume", type=int, default=35, help="有對白段落的 BGM 音量百分比（預設 35）")
    parser.add_argument("--musicVolume", type=int, default=65, help="無對白段落的 BGM 音量百分比（預設 65）")
    parser.add_argument("--fadeIn", type=float, default=0.8, help="每段 BGM 淡入秒數（預設 0.8）")
    parser.add_argument("--fadeOut", type=float, default=1.2, help="每段 BGM 淡出秒數（預設 1.2）")
    parser.add_argument("--outputDir", type=Path, help="輸出目錄；預設與 bgmRecommendations.json 同目錄")
    args = parser.parse_args()

    rec_path = args.recommendations.resolve()
    if not rec_path.exists():
        raise RuntimeError(f"找不到 bgmRecommendations.json：{rec_path}")
    rec_dir = rec_path.parent
    recommendations = load_json(rec_path)
    rec_segments = recommendations.get("segments") if isinstance(recommendations, dict) else None
    if not isinstance(rec_segments, list) or not rec_segments:
        raise RuntimeError("bgmRecommendations.json 沒有 segments（請先完成 BGM 推薦）")

    video_path = resolve_video(args, rec_dir)
    if not video_path.exists():
        raise RuntimeError(f"找不到影片：{video_path}")
    duration = probe_duration(video_path)

    timeline = load_timeline(rec_dir, args.timeline.resolve() if args.timeline else None)
    bgm_overrides = parse_assignments(args.bgm)
    pick_map = {k: int(v) for k, v in parse_assignments(args.pick).items()}

    plan_segments: list[dict[str, Any]] = []
    missing: list[str] = []
    warnings: list[str] = []
    for item in rec_segments:
        seg_id = str(item.get("segmentId") or item.get("id") or "").strip()
        if not seg_id:
            continue
        recs = item.get("recommendations") or []
        chosen = pick_recommendation([r for r in recs if isinstance(r, dict)], pick_map.get(seg_id, 1))
        info = timeline.get(seg_id, {})
        start = float(info.get("start", 0.0) or 0.0)
        end = float(info.get("end", 0.0) or 0.0)
        if not (end > start) and isinstance(chosen, dict):
            stamps = [parse_timecode(m.group(0)) for m in TIMECODE_RE.finditer(str(chosen.get("usage") or ""))]
            stamps = [s for s in stamps if s is not None]
            if len(stamps) >= 2:
                start, end = stamps[0], stamps[1]
        if end <= start:
            warnings.append(f"{seg_id} 缺少可用時間碼，已略過（請補 --timeline 或於 bgmCoverManifest.json 提供 start／end）。")
            missing.append(seg_id)
            continue
        has_dialogue = bool(info.get("hasDialogue"))
        if "hasDialogue" not in info and isinstance(chosen, dict):
            has_dialogue = bool(re.search(r"ducking|對白", str(chosen.get("usage") or "")))
        bgm_path: Path | None = None
        if seg_id in bgm_overrides and bgm_overrides[seg_id]:
            candidate = bgm_overrides[seg_id]
            if candidate.lower() in ("none", "null", "-"):
                candidate = ""
            if candidate:
                p = Path(candidate).expanduser()
                bgm_path = p.resolve() if p.is_absolute() else (rec_dir / p).resolve()
        elif isinstance(chosen, dict):
            bgm_path = rec_file_path(chosen, rec_dir)
        file_exists = bool(bgm_path and bgm_path.is_file())
        if not file_exists:
            missing.append(seg_id)
        volume = args.dialogueVolume if has_dialogue else args.musicVolume
        volume = max(1, min(200, int(volume)))
        volume_db = round(20 * math.log10(volume / 100.0), 1)
        plan_segments.append({
            "segmentId": seg_id,
            "start": round(start, 3),
            "end": round(end, 3),
            "startTimecode": format_time(start),
            "endTimecode": format_time(end),
            "durationSec": round(end - start, 3),
            "mood": item.get("mood") or info.get("mood") or "",
            "hasDialogue": has_dialogue,
            "title": (chosen or {}).get("title") or "",
            "artist": (chosen or {}).get("artist") or "",
            "bgmFile": str(bgm_path) if file_exists else None,
            "bgmFileDeclared": str(bgm_path) if bgm_path else None,
            "volumePercent": volume,
            "volumeDb": volume_db,
            "fadeInSec": max(0.0, float(args.fadeIn)),
            "fadeOutSec": max(0.0, float(args.fadeOut)),
            "usage": (chosen or {}).get("usage") or "",
            "license": (chosen or {}).get("license") or "",
        })

    plan_segments.sort(key=lambda s: s["start"])
    if not plan_segments:
        raise RuntimeError("沒有任何可用段落（時間碼或推薦內容不足）。")

    out_dir = args.outputDir.resolve() if args.outputDir else rec_dir
    out_dir.mkdir(parents=True, exist_ok=True)
    plan_path = out_dir / "bgmMixPlan.json"
    output_path = video_path.with_name(f"{video_path.stem}_bgm.mp4")
    plan = {
        "skill": "T-telaPipeline（T-009）",
        "createdAt": datetime.now().isoformat(timespec="seconds"),
        "recommendationsPath": str(rec_path),
        "planPath": str(plan_path),
        "videoPath": str(video_path),
        "video": {"path": str(video_path), "durationSec": duration},
        "outputPath": str(output_path),
        "segments": plan_segments,
        "missingFiles": missing,
        "warnings": warnings,
        "options": {
            "dialogueVolume": int(args.dialogueVolume),
            "musicVolume": int(args.musicVolume),
            "fadeInSec": max(0.0, float(args.fadeIn)),
            "fadeOutSec": max(0.0, float(args.fadeOut)),
            "audioBitrate": "192k",
        },
        "mixCommand": f'py -3 T-telaPipeline/scripts/mixBgm.py --plan "{plan_path}"',
    }
    plan_path.write_text(json.dumps(plan, ensure_ascii=False, indent=2), encoding="utf-8")
    (out_dir / "bgmMixTask.md").write_text(build_markdown(plan), encoding="utf-8")

    print(f"[T-009] BGM 混音計畫：{plan_path}")
    print(f"[T-009] 任務說明：{out_dir / 'bgmMixTask.md'}")
    print(f"[T-009] 預計輸出：{output_path}")
    print(f"[T-009] 段落：{len(plan_segments)}；已綁定 BGM 音訊檔：{len([s for s in plan_segments if s.get('bgmFile')])}／{len(plan_segments)}")
    if missing:
        print(f"[warn] 尚未綁定 BGM 檔案或時間碼的段落：{', '.join(missing)}")
    for warning in warnings:
        print(f"[warn] {warning}")
    return 0


if __name__ == "__main__":
    try:
        raise SystemExit(main())
    except Exception as exc:
        print(f"[error] {exc}", file=sys.stderr)
        raise SystemExit(1)