#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""T-009 BGM 與封面準備工具（繁體中文註釋）

T-009 專注 BGM 推薦與封面製作；音效／環境音／對白檢查已移至 T-008。
**BGM 決策前置（2026-12-29）**：本腳本產生的 BGM 分段／調研模板不代表一定要配 BGM；先掃描所有 R-* 目錄判定原片有無 BGM，原片無 BGM 且用戶未要求另配時可跳過 BGM 調研／合成／混音／母帶，保留原聲並可用超分母版直接作為 final_master，封面與文案照做。
本腳本：
1. 解析 T-007 任務或影片，建立分鏡時間表與劇情摘要。
2. 產生 BGM 分段 brief 與熱門 BGM 搜尋查詢（供 WebSearch／WebFetch 查證熱度）。
3. 抽取封面候選影格並產生 coverBrief.json、coverPrompts.md。
4. 可選讀取 T-008 的 auditManifest.json，沿用其對白與分鏡資料。
"""

from __future__ import annotations

import argparse
import json
import math
import os
import re
import subprocess
import sys
import urllib.error
import urllib.request
from datetime import datetime
from pathlib import Path
from typing import Any

try:
    import numpy as np
    from PIL import Image
except Exception as exc:  # pragma: no cover
    print(f"[error] 缺少 Python 套件：{exc}\n請執行：py -3 -m pip install numpy Pillow", file=sys.stderr)
    raise SystemExit(1)


SCRIPT_DIR = Path(__file__).resolve().parent
PROJECT_ROOT = SCRIPT_DIR.parents[1]
DEFAULT_SERVER = os.environ.get("TELA_WEBUI_URL", "http://127.0.0.1:3002").rstrip("/")
PROMPT_EXTENSIONS = {".txt", ".md", ".markdown"}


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
        raise RuntimeError(f"命令失敗（{args[0]}）：{' '.join(args[:4])}...\n{result.stderr[-2000:]}")
    return result


def fetch_json(url: str, timeout: float = 15.0) -> Any:
    request = urllib.request.Request(url, headers={"Accept": "application/json"})
    try:
        with urllib.request.urlopen(request, timeout=timeout) as response:
            return json.loads(response.read().decode("utf-8"))
    except urllib.error.URLError as exc:
        raise RuntimeError(f"無法連接 Tela WebUI：{url}（{exc}）") from exc


def parse_fps(value: str | None) -> float:
    if not value or "/" not in value:
        try:
            return float(value) if value else 24.0
        except ValueError:
            return 24.0
    num, den = value.split("/", 1)
    try:
        d = float(den)
        return float(num) / d if d else 24.0
    except (ValueError, ZeroDivisionError):
        return 24.0


def probe_media(path: Path) -> dict[str, Any]:
    result = run_cmd(["ffprobe", "-v", "error", "-print_format", "json", "-show_format", "-show_streams", str(path)])
    data = json.loads(result.stdout or "{}")
    streams = data.get("streams") or []
    video = next((s for s in streams if s.get("codec_type") == "video"), None)
    if not video:
        raise RuntimeError(f"找不到影片串流：{path}")
    fps = parse_fps(video.get("avg_frame_rate")) or parse_fps(video.get("r_frame_rate")) or 24.0
    try:
        frames = int(video.get("nb_frames") or 0)
    except (TypeError, ValueError):
        frames = 0
    try:
        duration = float(video.get("duration") or (data.get("format") or {}).get("duration") or 0.0)
    except (TypeError, ValueError):
        duration = 0.0
    if not frames and duration > 0:
        frames = max(1, round(duration * fps))
    return {
        "path": str(path),
        "width": int(video.get("width") or 0),
        "height": int(video.get("height") or 0),
        "fps": fps,
        "frames": frames,
        "duration": duration or frames / fps,
        "videoCodec": video.get("codec_name"),
        "audioStreamCount": len([s for s in streams if s.get("codec_type") == "audio"]),
        "sizeBytes": int((data.get("format") or {}).get("size") or path.stat().st_size),
    }


def resolve_job(args: argparse.Namespace) -> tuple[dict[str, Any] | None, list[dict[str, Any]]]:
    jobs: list[dict[str, Any]] = []
    try:
        data = fetch_json(f"{args.server}/api/jobs")
        jobs = data.get("jobs") if isinstance(data, dict) else data
        if not isinstance(jobs, list):
            jobs = []
    except RuntimeError:
        if args.jobId:
            raise
    if args.jobId:
        match = next((j for j in jobs if j.get("id") == args.jobId), None) or next((j for j in jobs if str(j.get("id", "")).startswith(args.jobId)), None)
        if not match:
            raise RuntimeError(f"找不到任務：{args.jobId}")
        return match, jobs
    if args.video:
        target = str(args.video.resolve()).lower()
        match = next((j for j in jobs if j.get("outputPath") and str(Path(j["outputPath"]).resolve()).lower() == target), None)
        if not match:
            match = next((j for j in jobs if j.get("outputFilename") and j["outputFilename"].lower() == args.video.name.lower()), None)
        return match, jobs
    match = next((j for j in jobs if j.get("status") == "completed" and str(j.get("outputFilename", "")).lower().endswith(".mp4")), None)
    if not match:
        raise RuntimeError("找不到已完成影片，請用 --jobId 或 --video 指定")
    return match, jobs


def trace_prompt_source(job: dict[str, Any] | None, jobs: list[dict[str, Any]]) -> dict[str, Any] | None:
    if not job:
        return None
    current = job
    visited: set[str] = set()
    for _ in range(4):
        request = current.get("request") or {}
        if (request.get("prompt") or "").strip() or request.get("shots"):
            return current
        for candidate in [request.get("secondPassInput"), request.get("upscaleInput"), request.get("canvas")]:
            if not candidate:
                continue
            target = str(Path(candidate).resolve()).lower()
            source = next((j for j in jobs if j.get("outputPath") and str(Path(j["outputPath"]).resolve()).lower() == target), None)
            if source and source.get("id") not in visited:
                visited.add(str(source.get("id")))
                current = source
                break
        else:
            break
    return current


def build_shots(job: dict[str, Any] | None, probe: dict[str, Any], prompt_job: dict[str, Any] | None) -> list[dict[str, Any]]:
    fps = probe.get("fps") or 24.0
    total_frames = int(probe.get("frames") or 0)
    job = job or {}
    request = job.get("request") or {}
    prompt_request = (prompt_job or {}).get("request") or request
    prompt_shots = prompt_request.get("shots") or request.get("shots") or []
    shot_outputs = sorted(job.get("shotOutputs") or [], key=lambda item: int(item.get("index") or 0))
    shots: list[dict[str, Any]] = []

    def prompt_for(index: int) -> str:
        shot = prompt_shots[index - 1] if 0 < index <= len(prompt_shots) else {}
        return (shot.get("prompt") or "").strip() or ((prompt_request.get("prompt") or request.get("prompt") or "").strip() if index == 1 or len(prompt_shots) <= 1 else "")

    if shot_outputs:
        cumulative = 0
        for position, output in enumerate(shot_outputs, start=1):
            index = int(output.get("index") or position)
            frames = int(output.get("frames") or (prompt_shots[index - 1].get("frames") if index - 1 < len(prompt_shots) else 0) or 0)
            if not frames:
                frames = max(1, round((probe.get("duration") or 0) * fps / max(1, len(shot_outputs))))
            shots.append({"index": index, "startFrame": cumulative, "endFrame": cumulative + frames - 1, "startTime": cumulative / fps, "endTime": (cumulative + frames) / fps, "frames": frames, "prompt": prompt_for(index)})
            cumulative += frames
    elif prompt_shots:
        cumulative = 0
        for index, shot in enumerate(prompt_shots, start=1):
            frames = int(shot.get("frames") or 0) or max(1, round((probe.get("duration") or 0) * fps / max(1, len(prompt_shots))))
            shots.append({"index": index, "startFrame": cumulative, "endFrame": cumulative + frames - 1, "startTime": cumulative / fps, "endTime": (cumulative + frames) / fps, "frames": frames, "prompt": prompt_for(index)})
            cumulative += frames
    else:
        frames = max(1, total_frames or round((probe.get("duration") or 0) * fps) or 1)
        shots.append({"index": 1, "startFrame": 0, "endFrame": frames - 1, "startTime": 0.0, "endTime": frames / fps, "frames": frames, "prompt": prompt_for(1)})
    return shots


def format_time(seconds: float) -> str:
    total_ms = max(0, round(seconds * 1000))
    minutes, rest = divmod(total_ms, 60000)
    secs, ms = divmod(rest, 1000)
    return f"{minutes:02d}:{secs:02d}.{ms:03d}"


def find_project_root(candidates: list[Path | str | None]) -> Path | None:
    """從影片／素材／T-008 路徑往上尋找輸出根目錄。

    新目錄結構：<repo>/<分支目錄>/T-00x/... → 回傳分支目錄（例如 alienScience60s），
    T-009 產物存到 <分支目錄>/T-009。
    舊目錄結構：<專案>/videos/T-00x/... → 回傳 videos 目錄，產物存到 videos/T-009。
    """
    for candidate in candidates:
        if not candidate:
            continue
        path = Path(candidate).resolve()
        if path.is_file():
            path = path.parent
        for _ in range(10):
            # 目前目錄或父層為 T-00x 時，其父目錄即輸出根（分支目錄或 videos）
            if re.match(r"^T-\d+$", path.name, re.I):
                return path.parent
            if re.match(r"^T-\d+$", path.parent.name, re.I):
                return path.parent.parent
            # 目前目錄下含 T-00x 子目錄（例如分支目錄 alienScience60s 本身）
            try:
                if any(child.is_dir() and re.match(r"^T-\d+$", child.name, re.I) for child in path.iterdir()):
                    return path
            except OSError:
                pass
            if path.parent == path:
                break
            path = path.parent
    return None


def resolve_output_root(path: Path) -> Path:
    """--projectDir 可傳分支目錄本身；若傳到倉庫根且只有一個子目錄含 T-00x，自動下鑽。"""
    try:
        if any(child.is_dir() and re.match(r"^T-\d+$", child.name, re.I) for child in path.iterdir()):
            return path
        branches = [
            child for child in path.iterdir()
            if child.is_dir() and any(sub.is_dir() and re.match(r"^T-\d+$", sub.name, re.I) for sub in child.iterdir())
        ]
        if len(branches) == 1:
            return branches[0]
    except OSError:
        pass
    return path


def load_t008_audit(path: Path | None) -> dict[str, Any] | None:
    if not path:
        return None
    manifest_path = path / "auditManifest.json" if path.is_dir() else path
    if not manifest_path.exists():
        raise RuntimeError(f"找不到 T-008 auditManifest.json：{manifest_path}")
    return json.loads(manifest_path.read_text(encoding="utf-8"))


def collect_dialogue_light(prompt_job: dict[str, Any] | None, folder: Path | None) -> list[dict[str, Any]]:
    """僅用於 BGM 判斷每段是否有對白；完整對白／音效檢查由 T-008 負責。"""
    texts: list[str] = []
    if prompt_job:
        request = prompt_job.get("request") or {}
        if (request.get("prompt") or "").strip():
            texts.append(request["prompt"])
        for shot in request.get("shots") or []:
            if (shot.get("prompt") or "").strip():
                texts.append(shot["prompt"])
    if folder and folder.is_dir():
        for path in sorted(folder.iterdir()):
            if path.is_file() and path.suffix.lower() in PROMPT_EXTENSIONS:
                try:
                    texts.append(path.read_text(encoding="utf-8"))
                except UnicodeDecodeError:
                    texts.append(path.read_text(encoding="gbk", errors="replace"))
    lines: list[str] = []
    for text in texts:
        for match in re.finditer(r"<d>\s*\[[^\]]+\]\s*(.*?)</d>", text, flags=re.S):
            line = re.sub(r"<[^>]+>", "", match.group(1))
            line = re.sub(r"\s+", " ", line).strip()
            if line and line not in lines:
                lines.append(line)
    return [{"line": line} for line in lines]


MOOD_RULES: list[tuple[str, str, str, str, str, list[str]]] = [
    ("suspense_thriller", "懸疑／壓迫驚悚", "68-88", "低頻 Drone、心跳脈衝、稀疏鋼琴、不協和弦樂",
     r"懸疑|悬疑|驚悚|惊悚|恐怖|诡异|詭異|陰森|阴森|祕密|秘密|跟蹤|跟踪|殺手|杀手|末日|喪屍|丧尸|失蹤|失踪|suspense|thriller|horror|scary|eerie|ominous|mysterious|creepy",
     ["抖音热歌榜 悬疑 压迫 BGM 2026", "汽水音乐 热歌榜 悬疑 紧张 纯音乐", "Spotify Viral 50 dark thriller score 2026"]),
    ("comedy_absurd", "喜劇／荒誕反轉", "95-125", "撥弦、木管、木琴、打擊樂、俏皮合成器",
     r"comedy|absurd|funny|joke|叫賣|叫卖|搞笑|荒誕|荒诞|喜劇|喜剧|反差|無厘頭|无厘头|沙雕|吐槽|荒謬|荒谬",
     ["抖音热歌榜 搞笑 反轉 BGM 2026", "汽水音乐 热歌榜 喜劇 卡點 BGM", "YouTube trending comedic background music 2026"]),
    ("guofeng", "國風／水墨", "72-96", "古箏、洞簫、二胡、木質敲擊、低頻鋪底",
     r"古風|古风|国风|國風|水墨|王爺|王爷|古代|修仙|仙侠|仙俠|江湖|皇帝|將軍|将军|古装|古裝|武俠|武侠|hanfu|wuxia|xianxia|ink wash|guofeng",
     ["抖音热歌榜 国风 古风 BGM 2026", "汽水音乐 热歌榜 国风 纯音乐", "Spotify Viral 50 chinese traditional cinematic 2026"]),
    ("tension_action", "緊張動作／高燃反轉", "110-150", "低頻鼓、打擊樂、脈衝合成器、銅管",
     r"action|fight|combat|chase|explosion|danger|反轉|反转|打臉|打脸|爽感|戰鬥|战斗|追逐|危險|危险|爆炸|衝突|冲突|奔跑|打鬥|打斗|高燃|熱血|热血|驚險|惊险|警告|警報|警报",
     ["抖音热歌榜 高燃 动作 BGM 2026", "汽水音乐 热歌榜 战斗 卡点 BGM", "Spotify Viral 50 action trailer music 2026"]),
    ("sad_emotional", "情感抒情／悲傷治癒", "60-90", "毛氈鋼琴、弦樂、柔和 Pad、極輕 Sub Bass",
     r"cry|sad|grief|miss|lonely|tear|哭|悲|難過|难过|孤獨|孤独|思念|離別|离别|傷心|伤心|眼淚|眼泪|道歉|後悔|后悔|遺憾|遗憾|治癒|治愈|回憶|回忆|溫柔|温柔",
     ["抖音热歌榜 情感 催淚 BGM 2026", "汽水音乐 熱歌榜 抒情 鋼琴 BGM", "Spotify Viral 50 sad emotional piano 2026"]),
    ("warm_life", "溫暖生活／日常", "80-105", "木吉他、毛氈鋼琴、柔和 Pad、輕刷 Shaker",
     r"warm|family|home|morning|sunlight|life|cozy|sunny|溫暖時光|家庭|生活|日常|陽光|阳光|早晨|早餐|家人|客廳|客厅|咖啡|散步|公園|公园",
     ["抖音热歌榜 溫暖 生活 BGM 2026", "汽水音乐 熱歌榜 日常 Vlog BGM", "Spotify Viral 50 warm acoustic background music 2026"]),
    ("tech_product", "現代科技／產品展示", "90-120", "乾淨合成器脈衝、電子 Pluck、平滑 Sub Bass、空氣感 Pad",
     r"product|charger|phone|tech|device|futuristic|產品|产品|充電|充电|科技|手機|手机|評測|评测|規格|规格|新品|開箱|开箱|插座|電源|电源|插頭|插头|阻燃|認證|认证|3C",
     ["抖音热歌榜 科技感 產品 BGM 2026", "汽水音乐 熱歌榜 高級感 電子 BGM", "Spotify Viral 50 modern tech product music 2026"]),
]


def classify_mood(text: str) -> dict[str, Any]:
    lower = (text or "").lower()
    best: tuple[str, str, str, str, str, list[str]] | None = None
    best_score = 0.0
    for rule in MOOD_RULES:
        key, label, bpm_range, instruments, pattern, queries = rule
        hits = len(re.findall(pattern, lower, flags=re.I))
        weight = 0.45 if key == "tech_product" else 1.0
        score = hits * weight
        if score > best_score + 1e-9:
            best_score = score
            best = rule
    if best is None:
        return {"moodKey": "neutral_brand", "mood": "中性敘事／品牌廣告", "bpmRange": "85-115", "instruments": "輕電子、鋼琴、弦樂鋪底",
                "queries": ["抖音热歌榜 廣告 BGM 2026", "汽水音乐 熱歌榜 品牌短片 BGM", "Spotify Viral 50 cinematic advertising music 2026"]}
    key, label, bpm_range, instruments, _pattern, queries = best
    return {"moodKey": key, "mood": label, "bpmRange": bpm_range, "instruments": instruments, "queries": queries}


def build_bgm_segments(shots: list[dict[str, Any]], dialogue_lines: list[dict[str, Any]], probe: dict[str, Any]) -> list[dict[str, Any]]:
    segments: list[dict[str, Any]] = []
    source_shots = shots if len(shots) > 1 else [{"index": 1, "startTime": 0.0, "endTime": probe["duration"], "frames": probe["frames"], "prompt": shots[0].get("prompt", "") if shots else ""}]
    for idx, shot in enumerate(source_shots, start=1):
        prompt = shot.get("prompt") or ""
        mood = classify_mood(prompt)
        duration = max(0.1, float(shot.get("endTime", 0.0)) - float(shot.get("startTime", 0.0)))
        shot_lines = [d for d in dialogue_lines if str(d.get("line") or "").strip() and (d.get("shotIndex") is None or int(d.get("shotIndex") or 0) == int(shot.get("index") or idx))]
        has_dialogue = bool(shot_lines)
        chars = sum(len(re.sub(r"\s+", "", str(d.get("line") or ""))) for d in shot_lines)
        density = round(chars / duration, 2)
        if not has_dialogue:
            dialogue_hint = "D0"
        elif len(shot_lines) >= 3 or density >= 1.8:
            dialogue_hint = "D2"
        else:
            dialogue_hint = "D1"
        segments.append({
            "id": f"SEG-{idx:02d}",
            "shotIndexes": [shot["index"]],
            "start": round(shot["startTime"], 3),
            "end": round(shot["endTime"], 3),
            "duration": round(duration, 3),
            "plotSummary": (prompt[:180].replace("\n", " ") or "（無提示詞；依畫面與故事設定判斷）"),
            "hasDialogue": has_dialogue,
            "dialogueHint": dialogue_hint,
            "dialogueLines": [str(d.get("line") or "") for d in shot_lines][:4],
            "moodKey": mood["moodKey"],
            "mood": mood["mood"],
            "suggestedBpmRange": mood["bpmRange"],
            "suggestedInstruments": mood["instruments"],
            "searchQueries": mood["queries"],
            "mixNote": "此段對白密集（D2）：只留低頻鋪底，BGM 需 ducking 6–10 dB，不搶對白與關鍵動作聲。" if dialogue_hint == "D2" else ("此段間歇對白（D1）：BGM 中低動態、留白樂句，ducking 6–10 dB，不搶對白與關鍵動作聲。" if dialogue_hint == "D1" else "無對白段落（D0）：可提高音樂存在感，但保留環境與動作聲。"),
        })
    # 對齊實際影片長度：T-008 分鏡時間軸可能來自完整 60s 腳本，而手上成片只是其中一段剪輯版；
    # 若分鏡總時長超過影片，按比例縮放到影片實際長度；若短於影片，把最後一段延伸到片尾。
    video_dur = float(probe.get("duration") or 0.0)
    if segments and video_dur > 0:
        last_end = max(seg["end"] for seg in segments)
        if last_end > video_dur + 0.25:
            scale = video_dur / last_end
            for seg in segments:
                start = round(seg["start"] * scale, 3)
                end = round(seg["end"] * scale, 3)
                seg["start"], seg["end"], seg["duration"] = start, end, round(max(0.1, end - start), 3)
            segments[-1]["end"] = round(video_dur, 3)
            segments[-1]["duration"] = round(max(0.1, segments[-1]["end"] - segments[-1]["start"]), 3)
        elif last_end < video_dur - 0.25:
            segments[-1]["end"] = round(video_dur, 3)
            segments[-1]["duration"] = round(max(0.1, segments[-1]["end"] - segments[-1]["start"]), 3)
    return segments


def extract_candidate_frames(video_path: Path, audit_dir: Path, shots: list[dict[str, Any]], probe: dict[str, Any]) -> list[dict[str, Any]]:
    candidates_dir = audit_dir / "covers" / "candidates"
    candidates_dir.mkdir(parents=True, exist_ok=True)
    duration = probe.get("duration") or 0.0
    times: list[tuple[float, int | None, str]] = []
    if len(shots) > 1:
        for shot in shots:
            start, end = shot["startTime"], shot["endTime"]
            for frac, label in [(0.35, "early"), (0.65, "late")]:
                times.append((start + (end - start) * frac, shot["index"], label))
    for frac in [0.08, 0.2, 0.35, 0.5, 0.65, 0.8, 0.92]:
        times.append((duration * frac, None, "global"))
    unique: list[tuple[float, int | None, str]] = []
    for t, shot_idx, label in sorted(times):
        if t <= 0 or t >= duration:
            continue
        if any(abs(t - prev[0]) < 0.4 for prev in unique):
            continue
        unique.append((t, shot_idx, label))
    unique = unique[:16]
    rows: list[dict[str, Any]] = []
    for idx, (t, shot_idx, label) in enumerate(unique, start=1):
        target = candidates_dir / f"cand_{idx:02d}_{t:06.2f}s.jpg"
        run_cmd(["ffmpeg", "-hide_banner", "-loglevel", "error", "-y", "-ss", f"{t:.3f}", "-i", str(video_path), "-frames:v", "1", "-q:v", "1", str(target)], check=False)
        if not target.exists():
            continue
        try:
            with Image.open(target) as image:
                rgb = image.convert("RGB")
                small = rgb.resize((160, 90), Image.Resampling.BILINEAR)
                arr = np.asarray(small, dtype=np.float32)
                brightness = float(np.mean(arr[0] * 0.299 + arr[1] * 0.587 + arr[2] * 0.114))
                maxc = np.max(arr, axis=2)
                minc = np.min(arr, axis=2)
                saturation = float(np.mean(np.where(maxc > 0, (maxc - minc) / np.maximum(maxc, 1), 0)))
                contrast = float(np.std(arr[0] * 0.299 + arr[1] * 0.587 + arr[2] * 0.114))
                gray = np.asarray(rgb.convert("L").resize((320, 180), Image.Resampling.BILINEAR), dtype=np.float32)
                sharpness = float(np.mean(np.abs(np.diff(gray, axis=1))) + np.mean(np.abs(np.diff(gray, axis=0))))
                score = contrast * 0.5 + saturation * 40 + sharpness * 1.5 - abs(brightness - 128) * 0.12
                rows.append({
                    "id": f"CAND-{idx:02d}", "time": round(t, 3), "timecode": format_time(t),
                    "shotIndex": shot_idx, "label": label, "path": str(target),
                    "relativePath": str(target.relative_to(audit_dir)).replace("\\", "/"),
                    "width": rgb.width, "height": rgb.height,
                    "brightness": round(brightness, 2), "saturation": round(saturation, 4),
                    "contrast": round(contrast, 2), "sharpness": round(sharpness, 2), "score": round(score, 2),
                })
        except Exception:
            continue
    rows.sort(key=lambda item: item["score"], reverse=True)
    return rows


def _cover_prompt_seeds(title: str, subtitle: str, brand: str, highlight: str, badge: str, hook: str) -> dict[str, str]:
    return {
        "title": title or "[主標題：4–10 字，衝突／結果／利益]",
        "subtitle": subtitle or "[副標題：≤14 字補充資訊]",
        "brand": brand or "[品牌名]",
        "highlight": highlight or "[關鍵詞：主標題中 2–4 字]",
        "badge": badge or "必看",
        "hook": hook or "[頂部鉤子：≤12 字，例：沒想到結局是…]",
    }


def build_cover_prompts(title: str, subtitle: str, brand: str, highlight: str, badge: str, hook: str) -> list[dict[str, Any]]:
    """蒸餾自 封面.md：三方案 × 模型專屬語法（中文即夢／可靈、MJ、Flux、SDXL＋Negative）＋元素拆解＋防崩壞。"""
    t = _cover_prompt_seeds(title, subtitle, brand, highlight, badge, hook)
    subject = "[主角：年齡段、性別、體型儀態、五官與髮型★、主服配色★、關鍵配飾／道具★、神態★]"
    product = "[產品／核心道具：外觀、材質、顏色、標誌性細節★]"
    scene = "[核心場景：地點、時間、天氣、氛圍、前中後景層次]"
    light = "[光影：主光方向＋輪廓光＋冷暖光比]"
    palette = "[色彩：主色／輔色／點綴色（品牌色）]"
    neg_common = "text, letters, typography, watermark, logo distortion, extra fingers, deformed hands, bad anatomy, blurry, low contrast, cluttered background, plastic skin, oversaturated"
    return [
        {
            "schema": "A",
            "style": "A 經典敘事構圖",
            "goal": "主體與環境關係清楚、信息量飽滿，建立故事與品牌可信度；適合平台主封面或品牌完整敘事版。",
            "whenToUse": "需要交代『誰、在哪、發生什麼』時；產品廣告主視覺。",
            "promptZh": f"電影感商業短片主視覺，直式 9:16 構圖。{subject}，{product}，身處{scene}。中景偏廣，35mm 鏡頭，環境層次清晰、前景有輕微虛化引導視線；{light}；{palette}；主體位於畫面中上，底部保留乾淨暗部負空間給標題文字「{t['title']}」與副標題「{t['subtitle']}」排版，主體不遮擋負空間。電影寫實質感、自然膚質與材質細節、高縮圖可讀性。畫面中不出現任何文字、字母、浮水印或品牌標誌變形。",
            "promptMj": f"Cinematic commercial short-film key art, vertical 9:16 composition. {subject}, with {product}, in {scene}. Medium-wide shot, 35mm lens, strong foreground and background separation, motivated natural key light plus rim light, {light}, {palette}. Subject placed in the upper-center, clean dark negative space in the lower third for title typography, live-action photographic texture, natural skin micro-texture, high thumbnail readability. --ar 9:16 --v 6.1 --style raw --no text, letters, watermark, logo distortion, extra fingers, deformed hands, blurry, cluttered background",
            "promptFlux": f"Cinematic live-action key art in vertical 9:16 composition: {subject} with {product}, set in {scene}; medium-wide framing shot on a 35mm lens with shallow foreground blur and clear background layering; {light}; {palette}; subject positioned upper-center with generous clean dark negative space across the lower third for title typography; photorealistic material detail, natural skin texture, crisp contrast for mobile thumbnail legibility; borderless clean artwork with no text and no watermark.",
            "promptSdxl": f"(cinematic key art:1.2), (vertical 9:16 composition:1.3), {subject}, {product}, {scene}, medium-wide shot, 35mm lens, depth of field, motivated lighting, rim light, {palette}, negative space lower third, photorealistic, film grain, natural skin texture, sharp focus, high detail",
            "negative": "(text:1.5), (letters:1.5), (watermark:1.4), logo distortion, extra fingers, deformed hands, bad anatomy, blurry, low contrast, cluttered background, plastic skin, oversaturated, cartoon",
            "resolutionHint": "SDXL 2:3 832×1216；MJ --ar 9:16；即夢／可靈選 9:16 豎版",
            "breakdown": ["主體與錨點：★髮型髮色、★主服配色、★關鍵配飾／道具，跨方案不可變", "環境層次：前景虛化 → 主體中景 → 背景交代地點與時間", "光影：自然主光＋輪廓光分離主體，暗部留給標題", "構圖留白：主體上中，底部 1/4 乾淨暗部", "風格質感：電影寫實、自然膚質、35mm 景深"],
            "antiBreak": "負面詞只放在 --no／Negative／「禁止」欄，不要在正文寫「不要畫多餘手指」；用正向描述（雙手自然交握、五指清晰）。人物參考圖優先鎖臉。",
            "textZone": "底部 1/4",
        },
        {
            "schema": "B",
            "style": "B 情緒衝擊構圖",
            "goal": "近景／特寫、強烈眼神或動作爆發瞬間，手機縮圖最吸睛；短劇反轉、衝突、驚喜類首選。",
            "whenToUse": "有明確情緒峰值畫面（震驚、憤怒、委屈、得意）或產品對比衝擊時。",
            "promptZh": f"情緒衝擊特寫封面，直式 9:16 構圖。{subject}，情緒達峰值（眼神直視鏡頭、眉眼用力、嘴微張或咬牙），近景特寫，85mm 淺景深，主體佔畫面 65–75%；{product}位於前景邊緣清晰可見；{light}，背景大幅虛化並壓暗；{palette}；畫面頂部保留乾淨暗部負空間放鉤子「{t['hook']}」，底部暗部留給主標題「{t['title']}」與「{t['highlight']}」高亮字，避開右側 15% 平台按鈕區與底部 15% 安全區。電影寫實質感、眼神光清晰、皮膚自然微紋理。畫面中不出現任何文字、字母、浮水印。",
            "promptMj": f"Emotional close-up key art, vertical 9:16 composition. {subject}, at peak emotion with intense direct eye contact, 85mm lens shallow depth of field, subject fills 65-75% of frame, {product} visible in foreground edge, dramatic motivated key light with cool rim light, dark softly blurred background, {palette}. Clean dark negative space at the top for a short hook line and dark space at the bottom for title typography; subject kept out of the right 15% and bottom 15% platform UI safe zones. Live-action film still, catchlights in eyes, natural skin micro-texture, high thumbnail impact. --ar 9:16 --v 6.1 --style raw --no text, letters, watermark, logo distortion, extra fingers, deformed hands, blurry, cluttered background",
            "promptFlux": f"Emotional live-action close-up key art, vertical 9:16 composition: {subject} at peak emotion, intense direct gaze, shot on an 85mm lens with shallow depth of field, subject filling roughly 70 percent of the frame, {product} clearly visible at the foreground edge; dramatic motivated key light and cool rim light separating the face from a dark softly blurred background; {palette}; clean dark negative space at the top for a hook line and at the bottom for title typography; keep key subject content out of the right 15 percent and bottom 15 percent UI safe zones; photorealistic skin micro-texture, crisp eye catchlights, strong thumbnail contrast, borderless clean artwork free of typography and watermarks.",
            "promptSdxl": f"(emotional close-up portrait:1.3), (vertical 9:16 composition:1.3), {subject}, intense expression, direct eye contact, 85mm lens, shallow depth of field, {product} foreground edge, dramatic key light, cool rim light, dark blurred background, {palette}, eye catchlights, natural skin texture, film still, sharp focus",
            "negative": "(text:1.5), (letters:1.5), (watermark:1.4), logo distortion, extra fingers, deformed hands, bad anatomy, blurry face, cross-eyed, plastic skin, oversaturated, cluttered background, flat lighting",
            "resolutionHint": "SDXL 2:3 832×1216；MJ --ar 9:16；即夢／可靈選 9:16 豎版",
            "breakdown": ["主體與錨點：★五官情緒、★髮型、★主服領口配色、★道具", "環境層次：背景大幅虛化壓暗，只留色塊與光源方向", "光影：主光打亮面部、冷輪廓光勾邊、背景壓暗", "構圖留白：頂部鉤子區＋底部標題區，主體避開右側／底部安全區", "風格質感：85mm 淺景深、眼神光、皮膚微紋理"],
            "antiBreak": "AI 近景易崩臉：務必以候選影格作參考圖鎖臉（參考權重高），輸出後逐張檢查眼睛、手指、牙齒；崩壞即重抽或退回真實影格方案。",
            "textZone": "頂部鉤子＋底部標題",
        },
        {
            "schema": "C",
            "style": "C 隱喻／概念構圖",
            "goal": "剪影、局部特寫或超現實意象，強光影對比與高級感；適合品牌海報、懸念／高概念主題。",
            "whenToUse": "想突出主題隱喻（如『熱困在裡面』）或品牌高級感溢價時。",
            "promptZh": f"極簡概念海報主視覺，直式 9:16 構圖。以主體局部特寫或剪影呈現：{subject}與{product}形成強烈的視覺對比與象徵關係；{scene}大幅簡化為幾何色塊與光束；強烈的明暗對比與單一主光，{light}；克制配色：{palette}，只用一個品牌點綴色；畫面中央或下三分之一保留大面積乾淨負空間給主標題「{t['title']}」與「{t['highlight']}」；高級廣告海報質感、細腻材質紋理、構圖留白。畫面中不出現任何文字、字母、浮水印。",
            "promptMj": f"Minimal conceptual advertising poster, vertical 9:16 composition. Partial close-up or graphic silhouette of {subject} with {product}, forming a strong symbolic visual contrast; {scene} simplified into bold geometric shapes and a single dramatic light beam; chiaroscuro with deep shadows and one motivated key light, {light}; restrained palette {palette} with one accent brand color; large clean negative space in the lower third or center for title typography; high-end commercial poster, fine material texture, graphic composition, generous negative space. --ar 9:16 --v 6.1 --style raw --no text, letters, watermark, logo distortion, extra fingers, deformed hands, blurry, cluttered background",
            "promptFlux": f"Minimal conceptual advertising poster in vertical 9:16 composition: a partial close-up or clean graphic silhouette of {subject} paired with {product}, arranged for strong symbolic contrast; {scene} reduced to bold geometric color blocks and a single dramatic beam of light; high-contrast chiaroscuro lighting with deep shadows, {light}; restrained palette of {palette} with one accent brand color; large uncluttered negative space in the lower third or center reserved for title typography; high-end print-poster finish, fine material texture, graphic composition, borderless clean artwork free of typography and watermarks.",
            "promptSdxl": f"(minimal conceptual poster:1.3), (vertical 9:16 composition:1.3), partial close-up or silhouette, {subject}, {product}, symbolic composition, geometric shapes, single dramatic light beam, chiaroscuro, deep shadows, restrained palette, {palette}, large negative space, high-end advertising poster, fine texture, graphic design",
            "negative": "(text:1.5), (letters:1.5), (watermark:1.4), logo distortion, extra fingers, deformed hands, bad anatomy, blurry, cluttered background, busy composition, low contrast, oversaturated, messy details",
            "resolutionHint": "SDXL 2:3 832×1216；MJ --ar 9:16；即夢／可靈選 9:16 豎版",
            "breakdown": ["主體與錨點：局部特寫或剪影，只保留★髮型輪廓／★主服配色／★產品外形", "環境層次：場景簡化為幾何色塊與光束，不做寫實細節", "光影：高反差明暗、單一主光、深陰影", "構圖留白：中央或下三分之一大面積負空間", "風格質感：廣告海報、細腻材質、克制配色＋一點品牌色"],
            "antiBreak": "剪影／局部特寫也要保留 ★ 錨點（輪廓特徵、產品外形），否則觀眾認不出是誰／什麼產品；不要為了高級感把產品裁到無法辨識。",
            "textZone": "中央或下三分之一",
        },
    ]


PLATFORM_COVER_DEFAULTS: dict[str, dict[str, Any]] = {
    "douyin": {"platform": "douyin", "surface": "video-cover", "ratio": "9:16", "ratios": ["9:16", "3:4", "16:9"], "safe": {"top": "8%", "bottom": "20%", "right": "12-15%"}},
    "tiktok": {"platform": "tiktok", "surface": "video-cover", "ratio": "9:16", "ratios": ["9:16", "3:4", "16:9"], "safe": {"top": "8%", "bottom": "20%", "right": "12-15%"}},
    "shorts": {"platform": "youtube-shorts", "surface": "shorts-frame", "ratio": "9:16", "ratios": ["9:16"], "safe": {"top": "8%", "bottom": "20%", "right": "12-15%"}},
    "channels": {"platform": "wechat-channels", "surface": "video-cover", "ratio": "9:16", "ratios": ["9:16", "3:4", "16:9"], "safe": {"top": "8%", "bottom": "20%", "right": "12-15%"}},
    "xiaohongshu": {"platform": "xiaohongshu", "surface": "note-cover", "ratio": "3:4", "ratios": ["3:4", "4:5"], "safe": {"top": "8%", "bottom": "12%", "side": "6%"}},
    "wechat": {"platform": "wechat", "surface": "article-cover", "ratio": "2.35:1", "ratios": ["2.35:1", "1:1"], "safe": {"bottom": "8%", "side": "5%"}},
    "youtube": {"platform": "youtube", "surface": "thumbnail", "ratio": "16:9", "ratios": ["16:9"], "safe": {"bottomRight": "5-8%"}},
    "bilibili": {"platform": "bilibili", "surface": "video-cover", "ratio": "16:9", "ratios": ["16:9"], "safe": {"bottom": "10%", "topRight": "10%"}},
    "instagram": {"platform": "instagram", "surface": "post-image", "ratio": "4:5", "ratios": ["4:5", "9:16"], "safe": {"top": "8%", "bottom": "8%"}},
    "x": {"platform": "x", "surface": "post-image", "ratio": "16:9", "ratios": ["16:9", "1:1"], "safe": {"side": "5%"}},
    "linkedin": {"platform": "linkedin", "surface": "share-card", "ratio": "1.91:1", "ratios": ["1.91:1"], "safe": {"side": "5%"}},
}


def build_cover_brief(probe: dict[str, Any], candidates: list[dict[str, Any]], args: argparse.Namespace) -> dict[str, Any]:
    ratio = args.ratio or ("9:16" if probe["height"] > probe["width"] else "16:9")
    is_vertical = probe["height"] > probe["width"]
    platform_arg = (getattr(args, "platform", "") or "douyin").strip().lower()
    platform_info = PLATFORM_COVER_DEFAULTS.get(platform_arg, PLATFORM_COVER_DEFAULTS["douyin"])
    surface = getattr(args, "surface", "") or platform_info.get("surface", "video-cover")
    if not args.ratio and platform_arg in PLATFORM_COVER_DEFAULTS and platform_arg not in ("douyin", "tiktok", "channels"):
        ratio = platform_info.get("ratio", ratio)
    base_ratios = ["9:16", "3:4", "16:9"] if is_vertical else ["16:9", "9:16", "3:4"]
    suggested = list(dict.fromkeys([ratio] + list(platform_info.get("ratios", [])) + base_ratios))
    layout_family = "vertical" if ratio in ("9:16", "3:4", "4:5") else ("square" if ratio == "1:1" else "wide")
    purpose = getattr(args, "purpose", "") or "click"
    visual_anchor = getattr(args, "visualAnchor", "") or "person"
    text_mode = getattr(args, "textMode", "") or "controlled-typeset"
    language = getattr(args, "language", "") or "zh-Hant"
    style_direction = getattr(args, "styleDirection", "") or "情境對立大字報（高對比暗底＋白字＋亮黃下行，左右人物對峙）"
    if visual_anchor == "product":
        adaptive_route, layer_action = "proof-first", "type-over-object"
    elif visual_anchor == "person":
        adaptive_route, layer_action = "headline-first", "split-layer"
    else:
        adaptive_route, layer_action = "bridge-hybrid", "split-layer"
    title = args.title or ""
    subtitle = args.subtitle or ""
    brand = args.brand or ""
    highlight = getattr(args, "highlight", "") or ""
    badge = getattr(args, "badge", "") or ""
    hook = getattr(args, "hook", "") or ""
    eyebrow = getattr(args, "eyebrow", "") or ""
    line2 = getattr(args, "line2", "") or ""
    variants = [v.strip() for v in str(getattr(args, "variants", "") or "zh-Hant,zh-Hans").split(",") if v.strip()]
    safe_ratio = ratio.replace(":", "x")
    return {
        "schemaVersion": "t9-cover-brief-v2",
        "topic": title or "短視頻封面",
        "purpose": purpose,
        "visualAnchor": visual_anchor,
        "language": language,
        "locale": language,
        "script": "Hant" if ("Hant" in language or "tw" in language or "hk" in language) else ("Hans" if "Hans" in language or "cn" in language else "Latn"),
        "direction": "ltr",
        "textMode": text_mode,
        "breakPolicy": "semantic",
        "fontPreferences": ["msyhbd"],
        "platform": platform_info.get("platform", platform_arg),
        "surface": surface,
        "ratio": ratio,
        "layoutFamily": layout_family,
        "route": "faceoff",
        "adaptiveRoute": adaptive_route,
        "layerAction": layer_action,
        "styleDirection": style_direction,
        "colorRoute": "high-contrast",
        "painPoint": line2,
        "platformSpec": {"safeArea": platform_info.get("safe", {}), "defaultRatio": platform_info.get("ratio", ratio), "ratios": platform_info.get("ratios", [])},
        "promptFiles": [f"prompts/cover_faceoff_{safe_ratio}_trad.md", f"prompts/cover_faceoff_{safe_ratio}_simp.md"],
        "generationMode": "background-then-typeset",
        "title": title,
        "line2": line2,
        "eyebrow": eyebrow,
        "variants": variants or ["zh-Hant", "zh-Hans"],
        "subtitle": subtitle,
        "brand": brand,
        "highlight": highlight,
        "badge": badge,
        "hook": hook,
        "highlightColor": getattr(args, "highlightColor", "") or "#ffe14d",
        "accentColor": getattr(args, "accentColor", "") or "#ff3b30",
        "logoPath": str(args.logo.resolve()) if args.logo else None,
        "videoAspect": "9:16" if probe["height"] > probe["width"] else ("16:9" if probe["width"] >= probe["height"] else "1:1"),
        "suggestedRatios": suggested,
        "recommendedStyles": ["faceoff"],
        "allStyles": ["faceoff", "viral", "punch", "suspense", "classic", "impact", "concept"],
        "safeArea": {"vertical": {"bottomReserve": "15–20%（平台標題／帳號列）", "rightReserve": "12–15%（點讚／評論／分享按鈕）", "sideMargin": "≥6%"}, "horizontal": {"bottomReserve": "10%", "sideMargin": "≥5%"}},
        "viralFormulas": [
            {"style": "faceoff", "name": "對立痛點大字報（預設主推）", "formula": "先讀劇本：左右兩側角色對峙（像吵架）＋頂部小字品類＋中央兩行痛點巨字（上行白、下行黃）＋底部品牌；無徽章、無專業名詞賣點副標；必出繁／簡兩版", "useFor": "劇情衝突、人物對立、痛點反思（文字內容每片按 T-002／T-003 重新提煉）"},
            {"style": "viral", "name": "爆款大字報", "formula": "頂部鉤子＋底部超大字主標題＋關鍵詞高亮＋副標題", "useFor": "帶貨／劇情反轉／避坑種草"},
            {"style": "punch", "name": "強對比衝擊", "formula": "臉部／產品特寫超放大＋巨型貼紙字＋彩色外描邊＋斜徽章", "useFor": "衝突瞬間、驚訝表情、強情緒"},
            {"style": "suspense", "name": "懸念電影感", "formula": "頂部小眉題＋中央堆疊巨字＋暗角冷調＋紅色關鍵詞", "useFor": "懸疑／反轉／深度故事"},
        ],
        "candidateFrames": candidates,
        "recommendedFrame": candidates[0] if candidates else None,
        "designNotes": [
            "【必做】封面先讀劇本（T-002 劇本、T-003 分鏡）：找出男女主／對立角色與核心衝突，主視覺把兩人放左右兩側面對面像吵架（--title 上行痛點、--line2 下行後果、--eyebrow 頂部品類詞、--brand 底部品牌）。faceoff 只蒸餾版式（references/faceoffLayout.md），四段文字每次依本片重新提煉，不照抄舊案例。",
            "【版式蒸餾，不固化文案】faceoff 只固定排版／佈局：左右對峙背景＋頂部小字品類（2–5 字）＋中央上行白字痛點（4–6 字）＋中央下行亮黃後果（7–10 字）＋底部品牌；四段文字每次按本片 T-002／T-003 重新提煉，不得照抄舊案例字句；不要「必看」徽章、不要專業名詞賣點；繁／簡兩版都要出（--variants zh-Hant,zh-Hans）。",
            "【調研先行】發布文案與 Hashtag 必須先上網搜尋熱門文案與對應 Hashtag 候選（記來源／證據），再決定用哪個；Hashtag 剛好 5 個＝3 蹭熱度（符合本片）＋2 品牌／店鋪／產品。",
            "封面須在 160–240px 手機縮略圖下一眼看清主體與主標題；主標題 4–10 字，最多 3 行，每行 ≤ 6–8 字。",
            "短視頻爆款預設主推 faceoff（對立痛點大字報，9:16）；另出 3:4 與 16:9。其他可選：viral／punch／suspense（關鍵詞高亮、徽章、鉤子僅在非 faceoff 使用）。",
            "標題置於安全區（9:16 底部 15–20%、右側 12–15% 不放關鍵字），避開臉部、產品 Logo 與關鍵道具；預留負空間。",
            "主體與背景要有清楚明暗對比；文字一律由 makeCover.py 用 PIL 排版（描邊／陰影／漸層／高亮），AI 只重繪無字主視覺背景。",
            "AI 主視覺三方案：A 經典敘事、B 情緒衝擊、C 隱喻概念（見 coverPrompts.md 的即夢／MJ／Flux／SDXL 版本＋負面詞）。",
        ],
        "coverPrompts": build_cover_prompts(title, subtitle, brand, highlight, badge, hook),
    }


def build_cover_prompts_md(cover_brief: dict[str, Any]) -> str:
    lines = ["# T-009 封面提示詞（封面.md 蒸餾：三方案 × 模型專屬語法）", "",
             "> 蒸餾自 `参考SKILLS/封面.md`。文字一律由 `makeCover.py` 用 PIL 排版（關鍵詞高亮／粗描邊／陰影／徽章／漸層）；AI 只生成**無字主視覺背景**。",
             "> 生成方式：以候選影格作參考圖鎖定角色與產品 → 用圖像生成／編輯工具按下列提示詞生成背景 → `makeCover.py --background <圖>` 壓字。每次生成後逐張檢查臉、手指、產品／包裝與成片一致。", ""]
    seed = _cover_prompt_seeds(cover_brief.get("title", ""), cover_brief.get("subtitle", ""), cover_brief.get("brand", ""), cover_brief.get("highlight", ""), cover_brief.get("badge", ""), cover_brief.get("hook", ""))
    lines += ["## 已填參數", "",
              f"- 主標題：{seed['title']}｜高亮關鍵詞：{seed['highlight']}｜副標題：{seed['subtitle']}｜品牌：{seed['brand']}",
              f"- 頂部鉤子：{seed['hook']}｜徽章：{seed['badge']}",
              f"- 安全區：{cover_brief.get('safeArea')}", ""]
    lines += ["## 短視頻爆款版式（makeCover.py 內建）", ""]
    for f in cover_brief.get("viralFormulas", []):
        lines.append(f"- **{f['style']}（{f['name']}）**：{f['formula']}｜適合：{f['useFor']}")
    lines.append("")
    for item in cover_brief["coverPrompts"]:
        lines += [f"## {item['style']}", "", f"- **目標**：{item['goal']}", f"- **何時用**：{item['whenToUse']}", f"- **文字區**：{item['textZone']}｜{item.get('resolutionHint', '')}", ""]
        lines += ["### 即夢／可靈（中文自然語言）", "", "```text", item["promptZh"], "```", ""]
        lines += ["### Midjourney", "", "```text", item["promptMj"], "```", ""]
        lines += ["### Flux（英文高密度自然語言）", "", "```text", item["promptFlux"], "```", ""]
        lines += ["### SD / SDXL（Tag）", "", "```text", item["promptSdxl"], "```", "", "**Negative Prompt**", "", "```text", item["negative"], "```", ""]
        lines += ["### 關鍵元素拆解", ""] + [f"- {b}" for b in item["breakdown"]] + ["", f"### 防崩壞：{item['antiBreak']}", ""]
    return "\n".join(lines) + "\n"


def build_context_markdown(manifest: dict[str, Any], audit_dir: Path) -> str:
    lines: list[str] = []
    lines.append("# T-009 BGM 與封面上下文")
    lines.append("")
    lines.append(f"- 產生時間：{manifest['createdAt']}")
    lines.append(f"- 輸出目錄：`{audit_dir}`")
    lines.append(f"- 來源影片：`{manifest['video']['path']}`")
    if manifest.get("jobId"):
        lines.append(f"- T-007 任務：`{manifest['jobId']}`")
    if manifest.get("t008Audit"):
        lines.append(f"- 沿用 T-008 審計：`{manifest['t008Audit']}`")
    v = manifest["video"]
    lines.append(f"- 規格：{v['width']}×{v['height']}，{v['fps']:.2f} fps，{format_time(v['duration'])}")
    lines.append("")
    lines.append("> 音效／環境音／對白／混音檢查已移至 T-008；T-009 專注 BGM 推薦與 ffmpeg 加入 BGM、封面製作與社交媒體發布。")
    lines.append("")
    lines.append("## 1. 分鏡時間表")
    lines.append("")
    lines.append("| 鏡號 | 時間範圍 | 幀數 | 提示詞摘要 |")
    lines.append("| --- | --- | --- | --- |")
    for shot in manifest["shots"]:
        summary = (shot.get("prompt") or "").replace("\n", " ").replace("|", "／")[:80] or "（無）"
        lines.append(f"| {shot['index']} | {format_time(shot['startTime'])}–{format_time(shot['endTime'])} | {shot['frames']} | {summary} |")
    lines.append("")
    lines.append("## 2. BGM 分段與搜尋查詢")
    lines.append("")
    for seg in manifest.get("bgmSegments") or []:
        lines.append(f"### {seg['id']}（鏡 {seg['shotIndexes']}｜{format_time(seg['start'])}–{format_time(seg['end'])}｜{seg['duration']}s）")
        lines.append(f"- 情緒：{seg['mood']}；建議 BPM：{seg['suggestedBpmRange']}；樂器：{seg['suggestedInstruments']}")
        lines.append(f"- 對白：{'有' if seg['hasDialogue'] else '無'}；混音：{seg['mixNote']}")
        lines.append(f"- 劇情摘要：{seg['plotSummary']}")
        lines.append("- 搜尋查詢：")
        for query in seg["searchQueries"]:
            lines.append(f"  - `{query}`")
        lines.append("")
    lines.append("## 3. 封面候選與提示詞")
    lines.append("")
    brief = manifest.get("coverBrief") or {}
    lines.append(f"- 預設標題：{brief.get('title') or '（未提供，請依劇情補上）'}")
    lines.append(f"- 建議比例：{brief.get('suggestedRatios')}")
    for cand in (brief.get("candidateFrames") or [])[:10]:
        lines.append(f"- {cand['id']}｜{cand['timecode']}｜鏡 {cand.get('shotIndex') or '?'}｜分數 {cand['score']}｜`{cand['path']}`")
    lines.append("- 三方案封面提示詞：`coverPrompts.md`")
    lines.append("")
    lines.append("## 4. 下一步")
    lines.append("")
    lines.append("0. **先做 BGM 決策 Gate（2026-12-29，必做）**：掃描所有 `R-*` 目錄（不只 `R-001`）找原視頻／stems，判定原片有無 BGM，先問／按用戶指示選「保留原聲不加 BGM」或「另配 BGM」。**原片無 BGM 且用戶未要求另配**→保留原聲、跳過下面 BGM 調研／合成／混音／母帶步驟，`T-009\\final_master.mp4` 直接 `Copy-Item` 自已批准畫面母版（如 `T-007\\master_upscale.mp4`，核 SHA-256 相同），未重編碼、未母帶；報告如實量測原母版 LUFS／TP／LRA，不得宣稱 -14 LUFS；仍要做封面（步驟 7）、文案、報告與交付。若 BGM 後來被撤回：final_master 回退無 BGM 母版，並清除文案／publish 的 BGM 曲名、作者、CC BY attribution 與素材來源，重建發布包。")
    lines.append("> **⚠ 2027-01-01 新流程覆寫（v2.9.1｜優先於下面 1–3 步舊字句）**：超分全 PASS → 自動入 T-009，全程唔停（唔使等用戶「通過」）；**BGM 試聽／L*／R* 由代理自己決定**——`bgmResearch.py --stage previews` 照跑，但唔使 `present_files` 發全部 B 候選畀用戶、唔使等回覆；代理自己揀 B# → `bgmLibrary.py --stage selected-status --choice B#`（exit 3 needsFallback：自己揀素材庫 L* `apply-choice` 或 AI R* `apply-ai`）→ `bgmResearch.py --stage approve --choice <B#> --userReply \"<代理決定（2027-01-01 新流程：用戶要求超分後全自動，唔停試聽）>\"` exit 0 → `bgmCompose.py`。下面凡「發用戶試聽／等用戶明確回覆／發完停下」字句一律唔用。")
    lines.append("1. **若決定另配 BGM，先做熱門 BGM 網上調研（不可跳過）**：`bgmResearch.json` 已由準備步驟建立為 pending。先讀 `bgmBrief.json`、`bgmResearch.json` 的原視頻參考欄（程式已掃描所有 `R-*` 目錄，如 `R-001` 或實際的 `R-002` 之 `source\\source.mp4`、`rea\\stems\\original.wav`、`rea\\video\\sound.md`，有就檢視並填 `reference.reviewed/observations/howUsed`；若原片無 BGM 且走無 BGM 分支可跳過本步），再用 WebSearch／`general_search` 實際跑 ≥2 條查詢，填 `queries` 與 ≥4 個熱門且符合本片的 BGM `candidates`（title／artist／platform／bpm／mood／heatEvidence／sourceTitle／sourceUrl／checkedAt／heatVerified／fitReason／licenseStatus／licenseCleared），並在 `selection.decisions` 逐段（或 `ALL`）選定 `candidateId`、`composeRoute`（text_to_music／synthBgm／licensed-audio）、`targetBpm`、`styleBrief`、`promptStyleEn`、`whyChosen`，寫 `decisionRationale`，`status` 改 `decided`；跑 `py -3 skills\\T-telaPipeline\\scripts\\bgmResearch.py --stage research --folder <branch>`，exit 0 才可下一步（方法見 `references/bgmResearch.md`）。")
    lines.append("2. **先準備 ≥4 個完整 BGM MP3 候選（2027-01-01 新流程：唔停試聽）**：為每個 B 候選準備完整 BGM MP3（`T-009\\bgm\\previews\\B1_<名稱>.mp3`，≥4 個、MP3、長度 ≥ max(8 秒, 影片長度)、內容不重複；未授權熱門歌只用 text_to_music／synthBgm 生成原創風格候選；licensed-audio 只用 licenseCleared=true 音檔），填 `candidates[].previewMp3`／`previewNote`，跑 `bgmResearch.py --stage previews` exit 0；**由代理自己揀最貼合 B#（唔使 present_files 發全部 MP3 畀用戶、唔使等回覆）**，然後跑 `bgmLibrary.py --stage selected-status --choice B#`；exit 0 → `bgmResearch.py --stage approve --choice B# --userReply \"<代理決定（2027-01-01 新流程：用戶要求超分後全自動，唔停試聽）>\"` exit 0 可合成。**先不要理版權、不要先搜素材庫、不要先發 L／AI 替換。**")
    lines.append("3. **收到選定 B# 後先查版權（selected-status）；只有有版權／未確認授權才同風格替換，且先素材庫、後 AI（不可並行）**：跑 `bgmLibrary.py --stage selected-status --folder <branch> --choice B#`。exit 0（licenseCleared=true）直接 `bgmResearch.py --stage approve --choice B# --userReply \"<用戶原文>\"` exit 0 → 下一步，不用搜素材庫。exit 3（needsFallback）第一階段只做素材庫：只針對 B# 跑 `bgmLibrary.py --stage prepare --candidate B# --force → search --candidate B#`（自動搜 Mixkit／Incompetech／Freesound／愛給網標題；國內直連、海外經香港代理），讀 `T-009\\bgmLibrarySearch.md` 用瀏覽器／general_search 手動搜其餘 6 庫（tosound／ear0／pixabay／fma／openverse／musopen；不可讀取記 blocked＋證據）填 `bgmLibraryManual.json` → `--stage merge` → `--stage download --candidate B#`（同曲 exact 優先；無同曲下載相似風格 similar 完整 MP3 L1..Ln；每庫最多 2、所選 B 最多 6；MP3、長度≥影片長度、sha256 不重複、只可商用授權 CC0／PDM／CC BY／Pixabay／Mixkit，CC BY 保留 attribution）→ `--stage verify --candidate B#` 寫 `bgmLibraryManifest.json`。有 L* 時**用 `present_files` 只把全部 L*.mp3 逐個發用戶選，發完停下等回覆**；用戶選 L 跑 `bgmLibrary.py --stage apply-choice --choice L#`。**只有素材庫 0 個可下載結果（verify warning），或用戶明確回覆 L* 唔合適／要求再試，才做第二階段 AI**：用 `text_to_music`／`synthBgm` 生成同風格 AI 替換 R1..Rn（`T-009\\bgm\\ai_replacement\\R1_<名稱>.mp3`），**用 `present_files` 只把 R* 逐個發用戶選、發完停下等覆蓋**；選 R 跑 `bgmLibrary.py --stage apply-ai --choice B# --file \"bgm\\ai_replacement\\R1_<名稱>.mp3\" --title \"<曲名>\"`。套用後 `bgmResearch.py --stage previews` → `bgmResearch.py --stage approve --choice B# --userReply \"<用戶原文>\"` exit 0。詳見 `references/bgmLibraries.md`。")
    lines.append("4. 執行 `bgmCompose.py --folder <branch>` 產生配樂總綱與 Cue 提示詞（`bgmScorePlan.json`、`bgmScoreBible.md`；會強制驗證 `bgmResearch.json` 的 status=approved＋用戶批准＋完整 MP3 試聽紀錄，並把選定 BGM 的風格方向寫入提示詞；見 `references/bgmScore.md`）。")
    lines.append("5. **合成／取得選定 BGM**：依調研選定路線——`text_to_music` 用 Cue 的格式 A 逐段生成（`bgmAcquire.py` 下載）；`synthBgm` 用本機 `synthBgm.py --all --writeRecommendations` 合成 WAV；`licensed-audio` 只在 `licenseCleared=true` 時以 `bgmAcquire.py` 取得授權音檔並記 provenance（見 `references/bgmSources.md`）；熱門曲未授權只可作風格參考，不得直接抄用音軌。")
    lines.append("6. **（僅有 BGM 分支）** 執行 `prepareBgmMix.py` 產生混音計畫（推薦檔指向 `bgmRecommendations.synth.json` 或 `--bgm` 綁定），再用 `mixBgm.py` 混入成片；有混音或用戶要求時才用 `masterAudio.py` 做 loudnorm 母帶（見 `references/bgmMix.md`）；無 BGM 分支勿跑這兩個腳本。")
    lines.append("7. 依本片劇本提煉 faceoff 四段文字（--eyebrow／--title／--line2／--brand），執行 `makeCover.py --styles faceoff` 產生短視頻封面（版式見 `references/faceoffLayout.md`、方法見 `references/coverDesign.md`）；需要 AI 主視覺時用 `coverPrompts.md` 生成無字背景再 `--background` 壓字。**AI 背景生成後逐項對照角色參考：眼鏡有無、髮型、鬍鬚、服裝、配件、產品無重複；16:9 用專用橫版背景不可裁直版；分批出圖要合併 coverManifest 並重建 coverSheet.jpg。**")
    lines.append("8. 如需重新配音／補旁白／音效環境聲／字幕／口型規格，照 `references/voiceAndSoundPost.md`（角色聲線卡、對白配音表、四維配音提示詞、音效四層、混音字幕規格）。")
    lines.append("9. 使用 `skills\\S-socialPublish\\scripts\\preparePublish.py --video ... --cover ... --title ... --description ... --tags \"...\"` 產生社交媒體發布包（沒有 `--copyBrief`；tags 整串加引號）；成片／BGM 改版後重建並清掉舊 BGM attribution，再以 `uploadSocial.py`（直連失敗自動走香港伺服器代理，見 `references/hkProxy.md`）或 Chrome DevTools 瀏覽器自動化上傳（見 `references/socialPublish.md`）。**T-009 完成交付時，回覆正文必須直接照「外星人 60s v2」對話格式貼出文案＋5 個 Hashtag 清單：`**繁體版**`／`**簡體版**` 各配一個 ```text 代碼塊（標題、空行、正文全文、空行、5 個 Hashtag 一行），不可只發 `caption.md`／`hashtags.json` 附件。**")
    lines.append("10. 撰寫 `bgmCoverReport.md`（先寫 BGM 決策與最終成片來源；無 BGM 如實量測 LUFS/TP 並註明未母帶；有 BGM 才寫配樂總綱、合成、混音、母帶 before/after；封面含配件對照、發布結果與限制）。")
    lines.append("")
    return "\n".join(lines)


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(description="T-009 BGM 與封面準備：產生 BGM 分段 brief、搜尋查詢、封面候選影格與 coverBrief.json。")
    parser.add_argument("--jobId", "--job-id", dest="jobId", help="T-007 任務 ID；省略時用 --video 或自動取最新完成任務")
    parser.add_argument("--video", type=Path, help="本機影片路徑")
    parser.add_argument("--folder", type=Path, help="T-007 素材資料夾（A/B/C、NP）")
    parser.add_argument("--t008Audit", type=Path, help="T-008 審計目錄或 auditManifest.json（沿用分鏡與對白資訊）")
    parser.add_argument("--referenceVideo", default="", help="原視頻參考路徑（可選；省略時自動掃描所有 R-* 目錄的 source/source.mp4、rea/stems/original.wav 與聲音分析文件，如 R-001 或 R-002）")
    parser.add_argument("--output", type=Path, help="輸出目錄；預設若在專案內則為 <分支目錄>/T-009（舊結構為 <專案>/videos/T-009），否則 outputs/bgmCovers/<jobId或檔名>_<時間>")
    parser.add_argument("--projectDir", type=Path, help="分支／輸出根目錄（例如 E:/projects/kuFeiShaCharger/alienScience60s）；預設由影片／T-008 路徑自動推斷")
    parser.add_argument("--server", default=DEFAULT_SERVER, help="Tela WebUI 位址")
    parser.add_argument("--title", default="", help="封面主標題")
    parser.add_argument("--subtitle", default="", help="封面副標題")
    parser.add_argument("--brand", default="", help="品牌名／Logo 文字")
    parser.add_argument("--logo", type=Path, help="品牌 Logo 圖片路徑")
    parser.add_argument("--ratio", default="", help="封面主比例（16:9／9:16／3:4／1:1；預設跟隨影片）")
    parser.add_argument("--highlight", default="", help="主標題中要放大的關鍵詞（2–4 字，makeCover 以亮黃強調）")
    parser.add_argument("--badge", default="", help="徽章短語（2–4 字，如 必看／反轉／避坑）")
    parser.add_argument("--hook", default="", help="頂部鉤子（≤12 字，如 沒想到結局是…）")
    parser.add_argument("--eyebrow", default="", help="faceoff 頂部小字品類詞（2–5 字，依本片劇本提煉）")
    parser.add_argument("--line2", default="", help="faceoff 第二行痛點／後果大字（7–10 字，依本片劇本提煉）")
    parser.add_argument("--variants", default="zh-Hant,zh-Hans", help="簡繁版本（預設 zh-Hant,zh-Hans 兩版都出）")
    parser.add_argument("--platform", default="douyin", help="目標平台（douyin/tiktok/shorts/channels/xiaohongshu/wechat/youtube/bilibili/instagram/x/linkedin）")
    parser.add_argument("--surface", default="", help="版位（video-cover/note-cover/article-cover/thumbnail/post-image/shorts-frame/share-card）")
    parser.add_argument("--purpose", default="click", help="封面目的（click/save/tutorial/proof/series-recognition）")
    parser.add_argument("--visualAnchor", default="person", help="視覺主體（person/product/screenshot/hand/typography/scene）")
    parser.add_argument("--styleDirection", default="", help="風格方向（預設情境對立大字報；可填六種年輕化風格或擴展風格）")
    parser.add_argument("--textMode", default="controlled-typeset", help="文字模式：controlled-typeset（預設 PIL 壓字）／hybrid／model-rendered")
    parser.add_argument("--language", default="zh-Hant", help="主語言 locale（zh-Hant/zh-Hans/en/ja/ko…）")
    parser.add_argument("--highlightColor", default="#ffe14d", help="關鍵詞高亮色（預設 #ffe14d）")
    parser.add_argument("--accentColor", default="#ff3b30", help="徽章／強調色（預設 #ff3b30）")
    return parser


def main() -> int:
    configure_utf8()
    parser = build_parser()
    args = parser.parse_args()
    args.server = args.server.rstrip("/")
    args.folder = args.folder.resolve() if args.folder else None
    t008 = load_t008_audit(args.t008Audit.resolve() if args.t008Audit else None)

    job, jobs = resolve_job(args)
    video_path: Path | None = args.video.resolve() if args.video else None
    if job and job.get("outputPath") and Path(job["outputPath"]).exists():
        video_path = Path(job["outputPath"]).resolve()
    if not video_path and t008 and t008.get("video", {}).get("path"):
        video_path = Path(t008["video"]["path"]).resolve()
    if not video_path or not video_path.exists():
        raise RuntimeError("找不到可分析的影片：請提供 --jobId、--video 或 --t008Audit")
    prompt_job = trace_prompt_source(job, jobs)

    stamp = datetime.now().strftime("%Y%m%d_%H%M%S")
    default_name = job.get("id") if job else video_path.stem
    project_dir = resolve_output_root(args.projectDir.resolve()) if args.projectDir else find_project_root([
        args.folder,
        args.video,
        args.t008Audit,
        t008.get("video", {}).get("path") if t008 else None,
        video_path,
    ])
    if args.output:
        audit_dir = args.output.resolve()
    elif project_dir:
        audit_dir = project_dir / "T-009"
    else:
        audit_dir = PROJECT_ROOT / "outputs" / "bgmCovers" / f"{default_name}_{stamp}"
    audit_dir.mkdir(parents=True, exist_ok=True)

    probe = probe_media(video_path)
    if t008 and t008.get("shots"):
        shots = []
        for shot in t008["shots"]:
            shots.append({
                "index": shot["index"], "startFrame": shot.get("startFrame", 0), "endFrame": shot.get("endFrame", 0),
                "startTime": shot.get("startTime", 0.0), "endTime": shot.get("endTime", 0.0),
                "frames": shot.get("frames", 0), "prompt": shot.get("prompt", ""),
            })
    else:
        shots = build_shots(job, probe, prompt_job)

    dialogue_lines = []
    if t008:
        dialogue_lines = (t008.get("audioAnalysis") or {}).get("dialogue") or []
    if not dialogue_lines:
        dialogue_lines = collect_dialogue_light(prompt_job, args.folder)

    bgm_segments = build_bgm_segments(shots, dialogue_lines, probe)
    candidates = extract_candidate_frames(video_path, audit_dir, shots, probe)
    cover_brief = build_cover_brief(probe, candidates, args)
    (audit_dir / "covers").mkdir(parents=True, exist_ok=True)
    (audit_dir / "covers" / "coverBrief.json").write_text(json.dumps(cover_brief, ensure_ascii=False, indent=2), encoding="utf-8")
    (audit_dir / "coverPrompts.md").write_text(build_cover_prompts_md(cover_brief), encoding="utf-8")

    ref_root = project_dir or (audit_dir.parent if audit_dir.name == "T-009" else None)
    try:
        from bgmResearch import detect_reference, ensure_template
        reference = detect_reference(ref_root, args.referenceVideo)
    except Exception as exc:  # noqa: BLE001
        reference = {"available": False, "error": str(exc)}
        ensure_template = None  # type: ignore[assignment]
    bgm_brief = {
        "skill": "T-telaPipeline（T-009）",
        "createdAt": datetime.now().isoformat(timespec="seconds"),
        "video": probe,
        "reference": reference,
        "segments": bgm_segments,
        "searchPolicy": [
            "使用 WebSearch／WebFetch 查詢時記錄平台、榜單名稱、日期、排名／熱度指標與來源 URL。",
            "不可捏造熱度；查不到榜單依據時標記『未驗證熱度』並說明。",
            "商業廣告使用熱門歌曲需確認授權；優先推薦平台商用曲庫或可授權替代曲。",
        ],
    }
    (audit_dir / "bgmBrief.json").write_text(json.dumps(bgm_brief, ensure_ascii=False, indent=2), encoding="utf-8")
    if ensure_template is not None:
        try:
            research_path, _created = ensure_template(audit_dir, ref_root, bgm_brief, args.referenceVideo, overwrite=False)
            print(f"[T-009] BGM 調研模板：{research_path}（status=pending；先上網調研→B 候選 MP3 先發用戶選（先不理版權）→selected-status 查版權（有版權先素材庫同風格 L* 發用戶選，仍唔合適才 AI R*）→批准→bgmCompose）")
        except Exception as exc:  # noqa: BLE001
            print(f"[warn] 未能自動建立 bgmResearch.json：{exc}")
    bgm_template = {
        "skill": "T-telaPipeline（T-009）",
        "generatedAt": "",
        "segments": [
            {
                "segmentId": seg["id"],
                "mood": seg["mood"],
                "recommendations": [
                    {
                        "rank": 1, "title": "（曲名）", "artist": "（藝人／來源）", "platform": "（抖音／汽水音樂／Spotify／YouTube 等）",
                        "heatEvidence": "（榜單名稱、日期、排名／播放量／使用量等可查證指標）", "sourceUrl": "（可查證 URL）", "heatVerified": False,
                        "bpm": "（BPM）", "instruments": "（樂器／編曲）", "fitReason": "（為何符合此段劇情／情緒／節奏）",
                        "usage": "（進入／退出時間碼、ducking、剪輯卡點）", "license": "（商用授權狀態／需替換建議）",
                        "localFile": "（可選：已下載到本機的 BGM 音訊絕對路徑，供 ffmpeg 混音使用）",
                    }
                ],
            }
            for seg in bgm_segments
        ],
        "notes": "（說明查詢日期、平台、熱度證據限制與授權提醒）",
    }
    (audit_dir / "bgmRecommendations.template.json").write_text(json.dumps(bgm_template, ensure_ascii=False, indent=2), encoding="utf-8")

    manifest = {
        "skill": "T-telaPipeline（T-009）",
        "createdAt": datetime.now().isoformat(timespec="seconds"),
        "auditDir": str(audit_dir),
        "jobId": job.get("id") if job else None,
        "t008Audit": str(args.t008Audit) if args.t008Audit else None,
        "video": probe,
        "shots": shots,
        "bgmSegments": bgm_segments,
        "coverBrief": cover_brief,
    }
    (audit_dir / "bgmCoverManifest.json").write_text(json.dumps(manifest, ensure_ascii=False, indent=2), encoding="utf-8")
    (audit_dir / "bgmCoverContext.md").write_text(build_context_markdown(manifest, audit_dir), encoding="utf-8")

    print(f"[T-009] 輸出目錄：{audit_dir}")
    print(f"[T-009] 影片：{video_path}（{probe['width']}×{probe['height']}，{probe['fps']:.2f} fps，{format_time(probe['duration'])}）")
    print(f"[T-009] 分鏡：{len(shots)}；BGM 分段：{len(bgm_segments)}；封面候選：{len(candidates)}")
    print(f"[T-009] 上下文：{audit_dir / 'bgmCoverContext.md'}")
    return 0


if __name__ == "__main__":
    try:
        raise SystemExit(main())
    except Exception as exc:
        print(f"[error] {exc}", file=sys.stderr)
        raise SystemExit(1)
