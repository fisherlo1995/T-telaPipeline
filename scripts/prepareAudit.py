#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""T-008 Tela 影片逐幀審計準備工具（繁體中文註釋）

功能：
1. 解析 T-007 任務（jobId）或本機影片，建立分鏡時間表。
2. 匯出每個分鏡的「全部影格」（不抽幀、不跳過重複幀），並產生帶影格編號與時間戳的聯繫表。
3. 建立逐幀索引、機器預掃描指標（亮度、差分、黑幀、閃跳等）供人工／Agent 目視複核。
4. 靜態掃描提示詞與素材資料夾文字中的廣告法絕對化用語（第一、唯一、絕對等）。
5. 輸出 auditContext.md、auditManifest.json、frameIndex.json、complianceHits.json 等，供 T-008 逐幀審計使用。

注意：本腳本只做「證據準備」與機器輔助；匯出影格不等於已完成語意審閱。
"""

from __future__ import annotations

import argparse
import importlib.util
import json
import math
import os
import re
import shutil
import subprocess
import sys
import time
import urllib.error
import urllib.request
import wave
from datetime import datetime
from pathlib import Path
from typing import Any

try:
    import numpy as np
    from PIL import Image, ImageDraw, ImageFont
except Exception as exc:  # pragma: no cover - 依賴缺失時給出明確指示
    print(f"[error] 缺少 Python 套件：{exc}\n請執行：py -3 -m pip install numpy Pillow", file=sys.stderr)
    raise SystemExit(1)


SCRIPT_DIR = Path(__file__).resolve().parent
PROJECT_ROOT = SCRIPT_DIR.parents[1]
DEFAULT_SERVER = os.environ.get("TELA_WEBUI_URL", "http://127.0.0.1:3002").rstrip("/")
MEDIA_KINDS = {
    ".jpg": "image", ".jpeg": "image", ".png": "image", ".webp": "image", ".bmp": "image",
    ".mp4": "video", ".mov": "video", ".webm": "video", ".mkv": "video", ".avi": "video", ".m4v": "video",
    ".wav": "audio", ".mp3": "audio", ".flac": "audio", ".m4a": "audio", ".aac": "audio",
    ".ogg": "audio", ".opus": "audio", ".aiff": "audio",
}
PROMPT_EXTENSIONS = {".txt", ".md", ".markdown"}

# 廣告法絕對化／高風險用語規則（高風險先列；中風險需人工複核）
AD_TERM_RULES: list[dict[str, str]] = [
    {"term": "绝对/絕對", "pattern": r"绝对|絕對", "level": "high", "category": "絕對化用語", "reason": "廣告法第九條禁止使用『絕對』等絕對化用語。"},
    {"term": "唯一", "pattern": r"唯一", "level": "high", "category": "絕對化用語", "reason": "『唯一』屬絕對化用語，除非有可驗證且獲准的客觀事實依據。"},
    {"term": "第一", "pattern": r"第一(?!步|次|天|章|節|节|集|季|幕|層|层|版|部分|時間|时间|階段|阶段|個|个|種|种|條|条|句|行|段|印象|反應|反应|感覺|感觉|現場|现场|人稱|人称|視角|视角|視野|视野)", "level": "high", "category": "絕對化用語", "reason": "『第一』屬排名／絕對化宣稱；需區分『第一步／第一次』等非宣稱用法並人工複核。"},
    {"term": "顶级/頂級", "pattern": r"顶级|頂級", "level": "high", "category": "絕對化用語", "reason": "頂級屬絕對化用語。"},
    {"term": "极致/極致", "pattern": r"极致|極致", "level": "high", "category": "絕對化用語", "reason": "極致屬絕對化用語。"},
    {"term": "最佳", "pattern": r"最佳", "level": "high", "category": "絕對化用語", "reason": "最佳屬絕對化用語。"},
    {"term": "最好", "pattern": r"最好", "level": "high", "category": "絕對化用語", "reason": "最好屬絕對化用語。"},
    {"term": "最强/最強", "pattern": r"最强|最強", "level": "high", "category": "絕對化用語", "reason": "最強屬絕對化用語。"},
    {"term": "最低", "pattern": r"最低", "level": "high", "category": "絕對化用語", "reason": "最低屬絕對化用語。"},
    {"term": "最高", "pattern": r"最高", "level": "high", "category": "絕對化用語", "reason": "最高屬絕對化用語。"},
    {"term": "最先进/最先進", "pattern": r"最先进|最先進", "level": "high", "category": "絕對化用語", "reason": "最先進屬絕對化用語。"},
    {"term": "最优秀/最優秀", "pattern": r"最优秀|最優秀", "level": "high", "category": "絕對化用語", "reason": "最優秀屬絕對化用語。"},
    {"term": "最便宜", "pattern": r"最便宜", "level": "high", "category": "絕對化用語", "reason": "最便宜屬絕對化用語。"},
    {"term": "国家级/國家級", "pattern": r"国家级|國家級", "level": "high", "category": "絕對化用語", "reason": "國家級屬絕對化用語。"},
    {"term": "世界级/世界級", "pattern": r"世界级|世界級", "level": "high", "category": "絕對化用語", "reason": "世界級屬絕對化用語。"},
    {"term": "国际级/國際級", "pattern": r"国际级|國際級", "level": "high", "category": "絕對化用語", "reason": "國際級屬絕對化用語。"},
    {"term": "100%/百分百", "pattern": r"100\s*%|百分百|百分之百", "level": "high", "category": "絕對化用語", "reason": "100%／百分百屬絕對化承諾。"},
    {"term": "独一无二/獨一無二", "pattern": r"独一无二|獨一無二", "level": "high", "category": "絕對化用語", "reason": "獨一無二屬絕對化用語。"},
    {"term": "绝无仅有/絕無僅有", "pattern": r"绝无仅有|絕無僅有", "level": "high", "category": "絕對化用語", "reason": "絕無僅有屬絕對化用語。"},
    {"term": "史无前例/史無前例", "pattern": r"史无前例|史無前例", "level": "high", "category": "絕對化用語", "reason": "史無前例屬絕對化用語。"},
    {"term": "前所未有", "pattern": r"前所未有", "level": "high", "category": "絕對化用語", "reason": "前所未有屬絕對化用語。"},
    {"term": "万能/萬能", "pattern": r"万能|萬能", "level": "high", "category": "功效／絕對化", "reason": "萬能屬誇大功效與絕對化宣稱。"},
    {"term": "根治", "pattern": r"根治", "level": "high", "category": "醫療功效", "reason": "根治屬醫療功效宣稱，廣告法與醫療廣告規範高風險。"},
    {"term": "包治百病", "pattern": r"包治百病", "level": "high", "category": "醫療功效", "reason": "包治百病屬違法醫療功效宣稱。"},
    {"term": "无副作用/無副作用", "pattern": r"无副作用|無副作用", "level": "high", "category": "醫療功效", "reason": "無副作用屬絕對化醫療安全宣稱。"},
    {"term": "纯天然/純天然", "pattern": r"纯天然|純天然", "level": "high", "category": "絕對化／成分宣稱", "reason": "純天然屬高風險成分宣稱，需依規範與依據複核。"},
    {"term": "零风险/零風險", "pattern": r"零风险|零風險", "level": "high", "category": "絕對化用語", "reason": "零風險屬絕對化承諾。"},
    {"term": "完美", "pattern": r"完美", "level": "high", "category": "絕對化用語", "reason": "完美屬絕對化用語。"},
    {"term": "冠军/冠軍", "pattern": r"冠军|冠軍", "level": "high", "category": "絕對化用語", "reason": "冠軍屬排名／絕對化宣稱。"},
    {"term": "王牌", "pattern": r"王牌", "level": "high", "category": "絕對化用語", "reason": "王牌屬絕對化宣稱。"},
    {"term": "领导者/領導者", "pattern": r"领导者|領導者", "level": "high", "category": "絕對化用語", "reason": "領導者屬絕對化宣稱。"},
    {"term": "遥遥领先/遙遙領先", "pattern": r"遥遥领先|遙遙領先", "level": "high", "category": "絕對化用語", "reason": "遙遙領先屬絕對化宣稱。"},
    {"term": "销量第一/銷量第一", "pattern": r"销量第一|銷量第一|排名第一|全网第一|全網第一|行业第一|行業第一", "level": "high", "category": "排名宣稱", "reason": "排名第一類宣稱需有可驗證依據，且常被認定為絕對化用語。"},
    {"term": "全网最低/全網最低", "pattern": r"全网最低|全網最低", "level": "high", "category": "絕對化用語", "reason": "全網最低屬絕對化價格宣稱。"},
    {"term": "NO.1/TOP1", "pattern": r"\bNO\.?\s*1\b|\bTOP\s*1\b|\bnumber\s+one\b", "level": "high", "category": "排名宣稱", "reason": "NO.1／TOP1／number one 屬排名絕對化宣稱。"},
    {"term": "首选/首選", "pattern": r"首选|首選", "level": "high", "category": "絕對化用語", "reason": "首選屬絕對化／推薦宣稱。"},
    {"term": "首家", "pattern": r"首家", "level": "high", "category": "絕對化用語", "reason": "首家屬絕對化宣稱。"},
    {"term": "首个/首個", "pattern": r"首个|首個", "level": "high", "category": "絕對化用語", "reason": "首個屬絕對化宣稱。"},
    {"term": "独家/獨家", "pattern": r"独家|獨家", "level": "high", "category": "絕對化用語", "reason": "獨家屬絕對化宣稱。"},
    {"term": "最（泛用）", "pattern": r"最(?!后|後|近|初|终|終)", "level": "medium", "category": "最高級用語", "reason": "含『最』的最高級表述，需人工判斷是否為廣告宣稱。"},
    {"term": "领先/領先", "pattern": r"领先|領先", "level": "medium", "category": "比較宣稱", "reason": "領先屬比較／排名宣稱，需可驗證依據。"},
    {"term": "零添加/無添加", "pattern": r"零添加|無添加|无添加", "level": "medium", "category": "成分宣稱", "reason": "零添加／無添加需依標準與事實複核。"},
    {"term": "best", "pattern": r"\bbest\b", "level": "medium", "category": "最高級用語", "reason": "英文最高級宣稱，需人工複核語境。"},
    {"term": "absolute", "pattern": r"\babsolute(?:ly)?\b", "level": "medium", "category": "絕對化用語", "reason": "英文絕對化表述，需人工複核語境。"},
]


def configure_utf8() -> None:
    """讓 Windows 重新導向輸出時中文可讀。"""
    for stream in (sys.stdout, sys.stderr):
        reconfigure = getattr(stream, "reconfigure", None)
        if callable(reconfigure):
            try:
                reconfigure(encoding="utf-8", errors="replace")
            except (LookupError, OSError):
                pass


def run_cmd(args: list[str], *, cwd: Path | None = None, check: bool = True, timeout: int | None = None) -> subprocess.CompletedProcess[str]:
    """執行外部命令並以文字回傳。"""
    result = subprocess.run(
        args,
        cwd=str(cwd) if cwd else None,
        capture_output=True,
        text=True,
        encoding="utf-8",
        errors="replace",
        timeout=timeout,
    )
    if check and result.returncode != 0:
        raise RuntimeError(f"命令失敗（{args[0]}）：{' '.join(args[:4])}...\n{result.stderr[-2000:]}")
    return result


def fetch_json(url: str, timeout: float = 15.0) -> Any:
    """呼叫本機 Tela WebUI API。"""
    request = urllib.request.Request(url, headers={"Accept": "application/json"})
    try:
        with urllib.request.urlopen(request, timeout=timeout) as response:
            return json.loads(response.read().decode("utf-8"))
    except urllib.error.URLError as exc:
        raise RuntimeError(f"無法連接 Tela WebUI：{url}（{exc}）") from exc


def download_file(url: str, destination: Path) -> Path:
    """下載輸出影片或分鏡影片到審計目錄。"""
    destination.parent.mkdir(parents=True, exist_ok=True)
    request = urllib.request.Request(url)
    with urllib.request.urlopen(request, timeout=120) as response, open(destination, "wb") as handle:
        shutil.copyfileobj(response, handle)
    return destination


def parse_fps(value: str | None) -> float:
    """解析 ffprobe 的 r_frame_rate 分數字串。"""
    if not value or "/" not in value:
        try:
            return float(value) if value else 24.0
        except ValueError:
            return 24.0
    numerator, denominator = value.split("/", 1)
    try:
        den = float(denominator)
        return float(numerator) / den if den else 24.0
    except (ValueError, ZeroDivisionError):
        return 24.0


def probe_media(path: Path) -> dict[str, Any]:
    """使用 ffprobe 取得完整媒體資訊與影片幀數。"""
    result = run_cmd([
        "ffprobe", "-v", "error", "-print_format", "json",
        "-show_format", "-show_streams", str(path),
    ])
    data = json.loads(result.stdout or "{}")
    streams = data.get("streams") or []
    video = next((stream for stream in streams if stream.get("codec_type") == "video"), None)
    audio_streams = [stream for stream in streams if stream.get("codec_type") == "audio"]
    if not video:
        raise RuntimeError(f"找不到影片串流：{path}")
    fps = parse_fps(video.get("avg_frame_rate")) or parse_fps(video.get("r_frame_rate")) or 24.0
    frames = 0
    try:
        frames = int(video.get("nb_frames") or 0)
    except (TypeError, ValueError):
        frames = 0
    if not frames:
        counted = run_cmd([
            "ffprobe", "-v", "error", "-select_streams", "v:0", "-count_frames",
            "-show_entries", "stream=nb_read_frames", "-of", "default=nw=1:nk=1", str(path),
        ], check=False)
        try:
            frames = int((counted.stdout or "").strip().splitlines()[0])
        except (ValueError, IndexError):
            frames = 0
    duration = 0.0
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
        "duration": duration,
        "codec": video.get("codec_name"),
        "pixFmt": video.get("pix_fmt"),
        "colorSpace": video.get("color_space"),
        "colorTransfer": video.get("color_transfer"),
        "audioStreams": [
            {"index": stream.get("index"), "codec": stream.get("codec_name"), "channels": stream.get("channels"), "sampleRate": stream.get("sample_rate")}
            for stream in audio_streams
        ],
        "formatDuration": (data.get("format") or {}).get("duration"),
        "bitRate": (data.get("format") or {}).get("bit_rate"),
        "sizeBytes": int((data.get("format") or {}).get("size") or path.stat().st_size),
    }


def load_jobs(server: str) -> list[dict[str, Any]]:
    data = fetch_json(f"{server}/api/jobs")
    jobs = data.get("jobs") if isinstance(data, dict) else data
    return jobs if isinstance(jobs, list) else []


def normalize_path(path: str | Path) -> str:
    return str(Path(path).resolve()).lower()


def find_project_root(candidates: list[Path | str | None]) -> Path | None:
    """從影片／素材路徑往上尋找輸出根目錄。

    新目錄結構：<repo>/<分支目錄>/T-00x/telaAssets → 回傳分支目錄（例如 alienScience60s），
    審計產物存到 <分支目錄>/T-008。
    舊目錄結構：<專案>/videos/T-00x/telaAssets → 回傳 videos 目錄，產物存到 videos/T-008。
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


def resolve_job(args: argparse.Namespace) -> tuple[dict[str, Any] | None, list[dict[str, Any]]]:
    """依 jobId 或影片路徑解析 T-007 任務；找不到任務時仍可審計純影片。"""
    jobs: list[dict[str, Any]] = []
    try:
        jobs = load_jobs(args.server)
    except RuntimeError:
        if args.jobId:
            raise
    if args.jobId:
        match = next((job for job in jobs if job.get("id") == args.jobId), None)
        if not match:
            match = next((job for job in jobs if str(job.get("id", "")).startswith(args.jobId)), None)
        if not match:
            raise RuntimeError(f"找不到任務：{args.jobId}")
        return match, jobs
    if args.video:
        normalized = normalize_path(args.video)
        match = next((job for job in jobs if job.get("outputPath") and normalize_path(job["outputPath"]) == normalized), None)
        if not match:
            match = next((job for job in jobs if job.get("outputFilename") and job["outputFilename"].lower() == args.video.name.lower()), None)
        return match, jobs
    # 未指定時取最新完成的 MP4 任務
    match = next((job for job in jobs if job.get("status") == "completed" and str(job.get("outputFilename", "")).lower().endswith(".mp4")), None)
    if not match:
        raise RuntimeError("找不到已完成影片，請用 --jobId 或 --video 指定")
    return match, jobs


def trace_prompt_source(job: dict[str, Any] | None, jobs: list[dict[str, Any]]) -> tuple[dict[str, Any] | None, list[str]]:
    """若目前任務（如超分／二采）沒有提示詞，往回追來源任務。"""
    if not job:
        return None, []
    chain: list[str] = []
    current = job
    visited: set[str] = set()
    for _ in range(4):
        request = current.get("request") or {}
        has_prompt = bool((request.get("prompt") or "").strip()) or bool(request.get("shots"))
        if has_prompt:
            return current, chain
        source_candidates = [request.get("secondPassInput"), request.get("upscaleInput"), request.get("canvas")]
        source_job = None
        for candidate in source_candidates:
            if not candidate:
                continue
            normalized = normalize_path(candidate)
            source_job = next((item for item in jobs if item.get("outputPath") and normalize_path(item["outputPath"]) == normalized), None)
            if source_job:
                break
        if not source_job or source_job.get("id") in visited:
            break
        visited.add(str(source_job.get("id")))
        chain.append(str(source_job.get("id")))
        current = source_job
    return current, chain


def collect_folder_prompts(folder: Path | None) -> list[dict[str, Any]]:
    """讀取素材資料夾中的 A/B/C 與 NP 文字，用於廣告用語掃描。"""
    if not folder or not folder.is_dir():
        return []
    entries: list[dict[str, Any]] = []
    files = sorted(folder.iterdir(), key=lambda item: item.name.lower())
    letter_files: list[tuple[str, Path]] = []
    for path in files:
        if not path.is_file() or path.suffix.lower() not in PROMPT_EXTENSIONS:
            continue
        stem = path.stem
        if re.fullmatch(r"[A-Za-z]", stem):
            letter_files.append((stem.upper(), path))
        elif stem.lower() == "np":
            try:
                text = path.read_text(encoding="utf-8").strip()
            except UnicodeDecodeError:
                text = path.read_text(encoding="gbk", errors="replace").strip()
            if text:
                entries.append({"source": f"素材夾/{path.name}", "shotIndex": None, "text": text})
    letter_files.sort(key=lambda item: item[0])
    for index, (letter, path) in enumerate(letter_files, start=1):
        try:
            text = path.read_text(encoding="utf-8").strip()
        except UnicodeDecodeError:
            text = path.read_text(encoding="gbk", errors="replace").strip()
        if text:
            entries.append({"source": f"素材夾/{path.name}（對應鏡 {index}）", "shotIndex": index, "text": text})
    return entries


def collect_prompt_texts(prompt_job: dict[str, Any] | None, folder: Path | None) -> list[dict[str, Any]]:
    """整理所有可掃描的文字來源。"""
    entries: list[dict[str, Any]] = []
    if prompt_job:
        request = prompt_job.get("request") or {}
        if (request.get("prompt") or "").strip():
            entries.append({"source": f"任務 {prompt_job.get('id')} 主提示詞", "shotIndex": None, "text": request["prompt"].strip()})
        if (request.get("negativePrompt") or "").strip():
            entries.append({"source": f"任務 {prompt_job.get('id')} 反向提示詞", "shotIndex": None, "text": request["negativePrompt"].strip()})
        for index, shot in enumerate(request.get("shots") or [], start=1):
            if (shot.get("prompt") or "").strip():
                entries.append({"source": f"任務 {prompt_job.get('id')} 鏡 {index} 提示詞", "shotIndex": index, "text": shot["prompt"].strip()})
            if (shot.get("promptNeg") or "").strip():
                entries.append({"source": f"任務 {prompt_job.get('id')} 鏡 {index} 反向提示詞", "shotIndex": index, "text": shot["promptNeg"].strip()})
    entries.extend(collect_folder_prompts(folder))
    # 去重（相同來源＋相同文字）
    seen: set[tuple[str, str]] = set()
    unique: list[dict[str, Any]] = []
    for entry in entries:
        key = (entry["source"], entry["text"])
        if key not in seen:
            seen.add(key)
            unique.append(entry)
    return unique


def scan_ad_terms(text_sources: list[dict[str, Any]]) -> dict[str, Any]:
    """以正則表達式掃描文字中的廣告法高風險用語，保留上下文與位置。"""
    hits: list[dict[str, Any]] = []
    level_priority = {"high": 2, "medium": 1}
    for source in text_sources:
        text = source["text"]
        raw: list[dict[str, Any]] = []
        for rule in AD_TERM_RULES:
            for match in re.finditer(rule["pattern"], text, flags=re.IGNORECASE):
                raw.append({
                    "source": source["source"],
                    "shotIndex": source.get("shotIndex"),
                    "term": match.group(0),
                    "ruleTerm": rule["term"],
                    "level": rule["level"],
                    "category": rule["category"],
                    "reason": rule["reason"],
                    "start": match.start(),
                    "end": match.end(),
                    "context": text[max(0, match.start() - 24): min(len(text), match.end() + 24)].replace("\n", " "),
                })
        # 重疊匹配時保留較長、層級較高者（例如「最佳」優先於「最」）
        raw.sort(key=lambda item: (item["start"], -(item["end"] - item["start"]), -level_priority.get(item["level"], 0)))
        accepted: list[dict[str, Any]] = []
        last_end = -1
        for item in raw:
            if item["start"] < last_end:
                continue
            accepted.append(item)
            last_end = item["end"]
        hits.extend(accepted)
    return {
        "scannedSources": len(text_sources),
        "hits": hits,
        "highCount": sum(1 for hit in hits if hit["level"] == "high"),
        "mediumCount": sum(1 for hit in hits if hit["level"] == "medium"),
    }


def find_prompt_font(size: int) -> ImageFont.FreeTypeFont | ImageFont.ImageFont:
    """嘗試載入 Windows 中文字型，找不到時退回預設字型。"""
    candidates = [
        Path("C:/Windows/Fonts/msyh.ttc"),
        Path("C:/Windows/Fonts/msyhbd.ttc"),
        Path("C:/Windows/Fonts/simhei.ttf"),
        Path("C:/Windows/Fonts/simsun.ttc"),
        Path("C:/Windows/Fonts/arial.ttf"),
    ]
    for candidate in candidates:
        if candidate.exists():
            try:
                return ImageFont.truetype(str(candidate), size=size)
            except OSError:
                continue
    return ImageFont.load_default()


def format_time(seconds: float) -> str:
    total_ms = max(0, round(seconds * 1000))
    minutes, remainder = divmod(total_ms, 60_000)
    secs, millis = divmod(remainder, 1000)
    return f"{minutes:02d}:{secs:02d}.{millis:03d}"


def build_shots(job: dict[str, Any] | None, video_path: Path, main_probe: dict[str, Any], prompt_job: dict[str, Any] | None, audit_dir: Path, server: str) -> tuple[list[dict[str, Any]], list[str]]:
    """建立分鏡表：優先使用 shotOutputs，其次用任務 shots 幀數切分，最後視為單鏡。"""
    warnings: list[str] = []
    fps = main_probe.get("fps") or 24.0
    total_frames = int(main_probe.get("frames") or 0)
    job = job or {}
    request = job.get("request") or {}
    prompt_request = (prompt_job or {}).get("request") or request
    prompt_shots = prompt_request.get("shots") or request.get("shots") or []
    shot_outputs = sorted(job.get("shotOutputs") or [], key=lambda item: int(item.get("index") or 0))
    shots: list[dict[str, Any]] = []

    def prompt_for(index: int) -> tuple[str, str]:
        shot = prompt_shots[index - 1] if 0 < index <= len(prompt_shots) else {}
        prompt = (shot.get("prompt") or "").strip() or ((prompt_request.get("prompt") or request.get("prompt") or "").strip() if index == 1 or len(prompt_shots) <= 1 else "")
        neg = (shot.get("promptNeg") or "").strip() or (prompt_request.get("negativePrompt") or request.get("negativePrompt") or "").strip()
        return prompt, neg

    if shot_outputs:
        cumulative = 0
        for position, output in enumerate(shot_outputs, start=1):
            index = int(output.get("index") or position)
            filename = output.get("filename")
            shot_path = video_path.parent / filename if filename else None
            if shot_path and not shot_path.exists() and output.get("url"):
                try:
                    shot_path = download_file(f"{server}{output['url']}", audit_dir / "source" / filename)
                except Exception as exc:
                    warnings.append(f"分鏡 {index} 影片下載失敗：{exc}")
                    shot_path = None
            if not shot_path or not shot_path.exists():
                warnings.append(f"找不到分鏡 {index} 獨立影片，將改用主影片時間範圍")
                shot_path = video_path
                frames = int((prompt_shots[index - 1].get("frames") if index - 1 < len(prompt_shots) else 0) or output.get("frames") or 0)
                if not frames:
                    frames = max(1, round((main_probe.get("duration") or 0) * fps / max(1, len(shot_outputs))))
                probe = main_probe
            else:
                probe = probe_media(shot_path)
                frames = int(probe.get("frames") or output.get("frames") or 0)
            frames = max(1, frames)
            start_frame = cumulative
            end_frame = cumulative + frames - 1
            prompt, neg = prompt_for(index)
            shots.append({
                "index": index,
                "sourcePath": str(shot_path),
                "isShotOutput": bool(shot_path != video_path),
                "frames": frames,
                "fps": probe.get("fps") or fps,
                "width": probe.get("width"),
                "height": probe.get("height"),
                "duration": frames / fps,
                "startFrame": start_frame,
                "endFrame": end_frame,
                "startTime": start_frame / fps,
                "endTime": (end_frame + 1) / fps,
                "prompt": prompt,
                "negativePrompt": neg,
                "probe": probe,
            })
            cumulative += frames
        if total_frames and cumulative != total_frames:
            warnings.append(f"分鏡幀數總和 {cumulative} 與主影片幀數 {total_frames} 不一致，時間軸以分鏡幀數為準")
    elif prompt_shots:
        cumulative = 0
        for index, shot in enumerate(prompt_shots, start=1):
            frames = int(shot.get("frames") or 0) or max(1, round((main_probe.get("duration") or 0) * fps / max(1, len(prompt_shots))))
            start_frame = cumulative
            end_frame = cumulative + frames - 1
            prompt, neg = prompt_for(index)
            shots.append({
                "index": index,
                "sourcePath": str(video_path),
                "isShotOutput": False,
                "frames": frames,
                "fps": fps,
                "width": main_probe.get("width"),
                "height": main_probe.get("height"),
                "duration": frames / fps,
                "startFrame": start_frame,
                "endFrame": end_frame,
                "startTime": start_frame / fps,
                "endTime": (end_frame + 1) / fps,
                "prompt": prompt,
                "negativePrompt": neg,
                "probe": main_probe,
            })
            cumulative += frames
        if total_frames and cumulative != total_frames:
            warnings.append(f"請求分鏡幀數總和 {cumulative} 與主影片實際幀數 {total_frames} 不一致")
    else:
        frames = max(1, total_frames or round((main_probe.get("duration") or 0) * fps) or 1)
        prompt, neg = prompt_for(1)
        shots.append({
            "index": 1,
            "sourcePath": str(video_path),
            "isShotOutput": False,
            "frames": frames,
            "fps": fps,
            "width": main_probe.get("width"),
            "height": main_probe.get("height"),
            "duration": frames / fps,
            "startFrame": 0,
            "endFrame": frames - 1,
            "startTime": 0.0,
            "endTime": frames / fps,
            "prompt": prompt,
            "negativePrompt": neg,
            "probe": main_probe,
        })
    return shots, warnings


def extract_shot_frames(shot: dict[str, Any], audit_dir: Path, analysis_height: int) -> tuple[list[Path], list[str]]:
    """匯出單一分鏡全部影格（不抽幀）。"""
    warnings: list[str] = []
    frames_dir = audit_dir / "frames" / f"shot{shot['index']:02d}"
    frames_dir.mkdir(parents=True, exist_ok=True)
    source = Path(shot["sourcePath"])
    height = int(shot.get("height") or 0)
    vf_args: list[str] = []
    if analysis_height > 0 and (height == 0 or height > analysis_height):
        vf_args = ["-vf", f"scale=-2:{analysis_height}"]
    command = [
        "ffmpeg", "-hide_banner", "-loglevel", "error", "-y",
        "-i", str(source), "-fps_mode", "passthrough",
        *vf_args, "-q:v", "2", str(frames_dir / "f_%06d.jpg"),
    ]
    run_cmd(command)
    files = sorted(frames_dir.glob("f_*.jpg"))
    expected = int(shot.get("frames") or 0)
    if expected and len(files) != expected:
        warnings.append(f"鏡 {shot['index']} 匯出 {len(files)} 幀，與預期 {expected} 幀不一致")
    if not files:
        raise RuntimeError(f"鏡 {shot['index']} 沒有匯出任何影格：{source}")
    return files, warnings


def extract_main_frames_for_shots(shots: list[dict[str, Any]], video_path: Path, audit_dir: Path, analysis_height: int) -> tuple[dict[int, list[Path]], list[str]]:
    """主影片多鏡時一次匯出全部影格，再依分鏡幀範圍分配到各分鏡目錄。"""
    warnings: list[str] = []
    temp_dir = audit_dir / "frames" / "_main"
    temp_dir.mkdir(parents=True, exist_ok=True)
    height = int(shots[0].get("height") or 0) if shots else 0
    vf_args: list[str] = []
    if analysis_height > 0 and (height == 0 or height > analysis_height):
        vf_args = ["-vf", f"scale=-2:{analysis_height}"]
    run_cmd([
        "ffmpeg", "-hide_banner", "-loglevel", "error", "-y",
        "-i", str(video_path), "-fps_mode", "passthrough",
        *vf_args, "-q:v", "2", str(temp_dir / "f_%06d.jpg"),
    ])
    all_files = sorted(temp_dir.glob("f_*.jpg"))
    total_expected = sum(int(shot.get("frames") or 0) for shot in shots)
    if total_expected and len(all_files) != total_expected:
        warnings.append(f"主影片匯出 {len(all_files)} 幀，與分鏡預期總和 {total_expected} 幀不一致")
    result: dict[int, list[Path]] = {}
    cursor = 0
    for shot in shots:
        index = int(shot["index"])
        frames_dir = audit_dir / "frames" / f"shot{index:02d}"
        frames_dir.mkdir(parents=True, exist_ok=True)
        count = int(shot.get("frames") or 0)
        chunk = all_files[cursor:cursor + count]
        cursor += count
        if not chunk and cursor >= len(all_files):
            warnings.append(f"鏡 {index} 沒有分配到影格")
        moved: list[Path] = []
        for local_index, file_path in enumerate(chunk, start=1):
            destination = frames_dir / f"f_{local_index:06d}.jpg"
            os.replace(file_path, destination)
            moved.append(destination)
        result[index] = moved
        shot["frames"] = len(moved) or shot["frames"]
    try:
        temp_dir.rmdir()
    except OSError:
        pass
    return result, warnings


def compute_frame_metrics(shot_frames: dict[int, list[Path]], shots_by_index: dict[int, dict[str, Any]]) -> dict[int, list[dict[str, Any]]]:
    """以縮小影像計算每幀亮度、飽和度與相鄰差分，標記黑幀、白閃、靜止與跳變。"""
    metrics: dict[int, list[dict[str, Any]]] = {}
    for shot_index, files in shot_frames.items():
        rows: list[dict[str, Any]] = []
        previous: np.ndarray | None = None
        diffs: list[float] = []
        for local_index, path in enumerate(files, start=1):
            with Image.open(path) as image:
                small = image.convert("RGB").resize((64, 36), Image.Resampling.BILINEAR)
                array = np.asarray(small, dtype=np.float32)
            luminance = float(np.mean(array[0] * 0.299 + array[1] * 0.587 + array[2] * 0.114))
            maxc = np.max(array, axis=2)
            minc = np.min(array, axis=2)
            saturation = float(np.mean(np.where(maxc > 0, (maxc - minc) / np.maximum(maxc, 1), 0)))
            diff = 0.0 if previous is None else float(np.mean(np.abs(array - previous)))
            if previous is not None:
                diffs.append(diff)
            rows.append({
                "localFrame": local_index,
                "imagePath": str(path),
                "luminance": round(luminance, 3),
                "saturation": round(saturation, 4),
                "diff": round(diff, 3),
                "flags": [],
            })
            previous = array
        threshold = 22.0
        if diffs:
            p98 = float(np.percentile(diffs, 98))
            threshold = max(22.0, p98)
        for row in rows:
            flags: list[str] = row["flags"]
            if row["luminance"] < 8:
                flags.append("black")
            if row["luminance"] > 247:
                flags.append("white")
            if row["diff"] > threshold and row["diff"] > 18:
                flags.append("motionSpike")
            if row["localFrame"] > 1 and row["diff"] < 0.35:
                flags.append("static")
        # 標記連續靜止 >= 8 幀的區段
        run_start = None
        for index, row in enumerate(rows + [{"flags": []}]):
            is_static = "static" in row["flags"]
            if is_static and run_start is None:
                run_start = index
            elif not is_static and run_start is not None:
                if index - run_start >= 8:
                    for item in rows[run_start:index]:
                        if "freezeRun" not in item["flags"]:
                            item["flags"].append("freezeRun")
                run_start = None
        metrics[shot_index] = rows
    return metrics


def create_contact_sheets(shot: dict[str, Any], files: list[Path], rows: list[dict[str, Any]], audit_dir: Path, cols: int, rows_per_sheet: int) -> list[dict[str, Any]]:
    """把全部影格排成帶影格編號與時間戳的聯繫表（每幀都出現，不抽樣）。"""
    sheet_dir = audit_dir / "sheets" / f"shot{shot['index']:02d}"
    sheet_dir.mkdir(parents=True, exist_ok=True)
    if not files:
        return []
    with Image.open(files[0]) as first_image:
        first_width, first_height = first_image.size
    scale = min(320.0 / max(1, first_width), 320.0 / max(1, first_height))
    cell_width = max(64, int(round(first_width * scale)))
    cell_height = max(64, int(round(first_height * scale)))
    header_height = 38
    label_height = 22
    header_font = find_prompt_font(18)
    label_font = find_prompt_font(13)
    fps = float(shot.get("fps") or 24.0)
    start_time = float(shot.get("startTime") or 0.0)
    total_frames = len(files)
    per_sheet = cols * rows_per_sheet
    sheets: list[dict[str, Any]] = []
    for sheet_number, start_index in enumerate(range(0, total_frames, per_sheet), start=1):
        chunk = list(range(start_index, min(total_frames, start_index + per_sheet)))
        sheet_rows = math.ceil(len(chunk) / cols)
        width = cols * cell_width
        height = header_height + sheet_rows * cell_height
        sheet = Image.new("RGB", (width, height), (16, 16, 18))
        draw = ImageDraw.Draw(sheet, "RGBA")
        first_local = chunk[0] + 1
        last_local = chunk[-1] + 1
        header_text = (
            f"鏡 {shot['index']:02d} | 幀 {first_local}-{last_local} / {total_frames} | "
            f"{format_time(start_time + (first_local - 1) / fps)} - {format_time(start_time + last_local / fps)} | "
            f"聯繫表 {sheet_number}"
        )
        draw.text((10, 8), header_text, fill=(255, 255, 255), font=header_font)
        for cell_position, frame_index in enumerate(chunk):
            row = cell_position // cols
            col = cell_position % cols
            x = col * cell_width
            y = header_height + row * cell_height
            with Image.open(files[frame_index]) as frame_image:
                resized = frame_image.convert("RGB").resize((cell_width, cell_height), Image.Resampling.LANCZOS)
                sheet.paste(resized, (x, y))
            metric = rows[frame_index] if frame_index < len(rows) else {}
            local_frame = frame_index + 1
            timestamp = start_time + frame_index / fps
            flags = metric.get("flags") or []
            flag_text = ""
            if "black" in flags:
                flag_text += " !黑"
            if "white" in flags:
                flag_text += " !白"
            if "motionSpike" in flags:
                flag_text += " !跳"
            if "freezeRun" in flags:
                flag_text += " !靜"
            label = f"F{local_frame:04d} {format_time(timestamp)}{flag_text}"
            label_width = min(cell_width, 12 + len(label) * 8)
            draw.rectangle([x, y, x + label_width, y + label_height], fill=(0, 0, 0, 165))
            label_color = (255, 214, 102) if flags else (255, 255, 255)
            draw.text((x + 5, y + 3), label, fill=label_color, font=label_font)
            if cell_width >= 3 and cell_height >= 3:
                draw.rectangle([x, y, x + cell_width - 1, y + cell_height - 1], outline=(60, 60, 66, 255), width=1)
        sheet_path = sheet_dir / f"sheet_{sheet_number:03d}.jpg"
        sheet.save(sheet_path, quality=88, optimize=True)
        sheets.append({
            "file": str(sheet_path),
            "relativePath": str(sheet_path.relative_to(audit_dir)).replace("\\", "/"),
            "sheetNumber": sheet_number,
            "startLocalFrame": first_local,
            "endLocalFrame": last_local,
            "cols": cols,
            "rows": sheet_rows,
            "frameCount": len(chunk),
        })
    return sheets


def create_reference_sheet(prompt_job: dict[str, Any] | None, audit_dir: Path) -> list[dict[str, Any]]:
    """把任務的圖片參考素材排成一張參考對照表，方便跨鏡比對角色／道具。"""
    if not prompt_job:
        return []
    refs = (prompt_job.get("request") or {}).get("refs") or []
    images: list[dict[str, Any]] = []
    for ref in refs:
        abs_path = ref.get("absPath")
        if not abs_path:
            continue
        path = Path(abs_path)
        kind = ref.get("kind") or MEDIA_KINDS.get(path.suffix.lower(), "unknown")
        images.append({"path": path, "kind": kind, "name": path.name})
    image_refs = [item for item in images if item["kind"] == "image" and item["path"].exists()]
    if not image_refs:
        return [{"referenceSheet": None, "images": [{"path": str(item["path"]), "name": item["name"], "kind": item["kind"]} for item in images]}] if images else []
    thumb_size = 240
    cols = min(4, len(image_refs))
    rows = math.ceil(len(image_refs) / cols)
    header = 34
    sheet = Image.new("RGB", (cols * thumb_size, header + rows * (thumb_size + 26)), (16, 16, 18))
    draw = ImageDraw.Draw(sheet, "RGBA")
    font = find_prompt_font(15)
    draw.text((10, 7), f"參考素材（圖片 {len(image_refs)} 張）", fill=(255, 255, 255), font=font)
    for index, item in enumerate(image_refs):
        row = index // cols
        col = index % cols
        x = col * thumb_size
        y = header + row * (thumb_size + 26)
        try:
            with Image.open(item["path"]) as image:
                image = image.convert("RGB")
                image.thumbnail((thumb_size - 8, thumb_size - 8), Image.Resampling.LANCZOS)
                offset_x = x + (thumb_size - image.width) // 2
                offset_y = y + (thumb_size - image.height) // 2
                sheet.paste(image, (offset_x, offset_y))
        except Exception:
            draw.rectangle([x + 4, y + 4, x + thumb_size - 4, y + thumb_size - 4], outline=(120, 60, 60), width=2)
        label = f"{index + 1}. {item['name']}"
        draw.text((x + 6, y + thumb_size + 4), label[:30], fill=(230, 230, 230), font=font)
    target = audit_dir / "references" / "referenceSheet.jpg"
    target.parent.mkdir(parents=True, exist_ok=True)
    sheet.save(target, quality=88, optimize=True)
    return [{
        "referenceSheet": str(target),
        "images": [{"path": str(item["path"]), "name": item["name"], "kind": item["kind"]} for item in images],
    }]


def extract_audio(video_path: Path, audit_dir: Path, probe: dict[str, Any]) -> dict[str, Any]:
    """抽取原始 48k 音軌（量測用）與 16k 單聲道 WAV（ASR／回聽用）。"""
    audio_streams = probe.get("audioStreams") or []
    if not audio_streams:
        return {"hasAudio": False, "tracks": [], "note": "來源影片沒有音訊串流"}
    audio_dir = audit_dir / "audio"
    audio_dir.mkdir(parents=True, exist_ok=True)
    original = audio_dir / "original_48k.wav"
    target = audio_dir / "audio.wav"
    result = run_cmd([
        "ffmpeg", "-hide_banner", "-loglevel", "error", "-y", "-i", str(video_path),
        "-vn", "-acodec", "pcm_s16le", "-ar", "48000", str(original),
    ], check=False)
    if result.returncode != 0:
        return {"hasAudio": True, "tracks": [], "error": result.stderr[-800:]}
    run_cmd([
        "ffmpeg", "-hide_banner", "-loglevel", "error", "-y", "-i", str(original),
        "-acodec", "pcm_s16le", "-ar", "16000", "-ac", "1", str(target),
    ], check=False)
    return {
        "hasAudio": True,
        "tracks": [{"file": str(target), "original": str(original), "streams": audio_streams}],
        "note": "已抽取原始 48k 音軌與 16k 單聲道 WAV；ASR 結果僅供初篩，需回聽核對。",
    }


def measure_loudness(video_path: Path) -> dict[str, Any]:
    """以 ffmpeg loudnorm 量測 Integrated LUFS、True Peak 與 LRA。"""
    result = run_cmd([
        "ffmpeg", "-hide_banner", "-nostats", "-i", str(video_path), "-vn",
        "-af", "loudnorm=I=-14:TP=-1:LRA=11:print_format=json", "-f", "null", "-",
    ], check=False)
    text = (result.stderr or "") + "\n" + (result.stdout or "")
    matches = re.findall(r"\{\s*\"input_i\".*?\}", text, flags=re.S)
    if not matches:
        return {"status": "failed", "error": "無法解析 loudnorm 輸出"}
    try:
        data = json.loads(matches[-1])
        return {
            "status": "ok",
            "integratedLufs": float(data.get("input_i", "nan")),
            "truePeakDbtp": float(data.get("input_tp", "nan")),
            "lra": float(data.get("input_lra", "nan")),
            "threshold": float(data.get("input_thresh", "nan")),
        }
    except Exception as exc:
        return {"status": "failed", "error": str(exc)}


def detect_silence(audio_path: Path, noise_db: int = -40, min_duration: float = 0.35) -> dict[str, Any]:
    """以 ffmpeg silencedetect 找出靜音區間。"""
    result = run_cmd([
        "ffmpeg", "-hide_banner", "-nostats", "-i", str(audio_path), "-af",
        f"silencedetect=noise={noise_db}dB:d={min_duration}", "-f", "null", "-",
    ], check=False)
    text = (result.stderr or "") + "\n" + (result.stdout or "")
    starts = [float(x) for x in re.findall(r"silence_start:\s*([0-9.]+)", text)]
    ends = [float(x) for x in re.findall(r"silence_end:\s*([0-9.]+)", text)]
    intervals = []
    for idx, start in enumerate(starts):
        end = ends[idx] if idx < len(ends) else None
        intervals.append({"start": round(start, 3), "end": round(end, 3) if end is not None else None, "duration": round((end - start) if end is not None else 0, 3)})
    return {"noiseDb": noise_db, "minDuration": min_duration, "intervals": intervals}


def analyze_wave(audio_path: Path) -> dict[str, Any]:
    """分析音訊 RMS 包絡、峰值、削波、聲道平衡與突然音量跳變。"""
    if not audio_path.exists():
        return {"status": "missing"}
    with wave.open(str(audio_path), "rb") as wav:
        channels = wav.getnchannels()
        rate = wav.getframerate()
        frames = wav.getnframes()
        raw = wav.readframes(frames)
    data = np.frombuffer(raw, dtype=np.int16).astype(np.float32) / 32768.0
    data = data.reshape(-1, channels) if channels > 1 else data.reshape(-1, 1)
    duration = frames / rate if rate else 0.0
    mono = data.mean(axis=1)
    peak = float(np.max(np.abs(data))) if data.size else 0.0
    clipping = int(np.sum(np.abs(data) >= 0.999))
    rms_total = float(np.sqrt(np.mean(mono * mono))) if mono.size else 0.0
    rms_db = 20 * math.log10(max(rms_total, 1e-9))
    window = max(1, int(rate * 0.1))
    envelope = []
    for start in range(0, len(mono), window):
        chunk = mono[start:start + window]
        if chunk.size == 0:
            continue
        rms = float(np.sqrt(np.mean(chunk * chunk)))
        envelope.append({"time": round(start / rate, 3), "rmsDb": round(20 * math.log10(max(rms, 1e-9)), 2)})
    abrupt = []
    for prev, cur in zip(envelope, envelope[1:]):
        if abs(cur["rmsDb"] - prev["rmsDb"]) >= 18:
            abrupt.append({"time": cur["time"], "fromDb": prev["rmsDb"], "toDb": cur["rmsDb"]})
    channel_rms = [float(np.sqrt(np.mean(data[:, ch] * data[:, ch]))) for ch in range(data.shape[1])]
    channel_db = [20 * math.log10(max(v, 1e-9)) for v in channel_rms]
    balance_db = (channel_db[0] - channel_db[1]) if len(channel_db) > 1 else 0.0
    return {
        "status": "ok",
        "sampleRate": rate,
        "channels": channels,
        "duration": round(duration, 3),
        "peakDbfs": round(20 * math.log10(max(peak, 1e-9)), 2),
        "rmsDbfs": round(rms_db, 2),
        "clippingSamples": clipping,
        "channelRmsDbfs": [round(v, 2) for v in channel_db],
        "channelBalanceDb": round(balance_db, 2),
        "abruptChanges": abrupt[:50],
        "envelope": envelope,
    }


def extract_dialogue_from_texts(text_sources: list[dict[str, Any]], shots: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """從提示詞／素材文字抽取 <d> 對白或引號台詞，並對齊分鏡時間。"""
    rows: list[dict[str, Any]] = []
    seen: set[str] = set()
    for item in text_sources:
        text = item["text"]
        for match in re.finditer(r"<d>\s*\[([^\]]+)\]\s*(.*?)</d>", text, flags=re.S):
            line = re.sub(r"<[^>]+>", "", match.group(2))
            line = re.sub(r"\s+", " ", line).strip()
            if not line or line in seen:
                continue
            seen.add(line)
            shot_index = item.get("shotIndex")
            shot = next((s for s in shots if s["index"] == shot_index), None) if shot_index else None
            rows.append({
                "line": line, "language": match.group(1), "source": item["source"],
                "shotIndex": shot_index,
                "shotStart": shot["startTime"] if shot else None,
                "shotEnd": shot["endTime"] if shot else None,
                "estimatedSeconds": round(len(line) / 4.5, 2),
            })
    if not rows:
        for item in text_sources:
            for match in re.finditer(r"[「“\"]([^」”\"]{2,80})[」”\"]", item["text"]):
                line = match.group(1).strip()
                if line and line not in seen:
                    seen.add(line)
                    shot_index = item.get("shotIndex")
                    shot = next((s for s in shots if s["index"] == shot_index), None) if shot_index else None
                    rows.append({
                        "line": line, "language": "unknown", "source": item["source"],
                        "shotIndex": shot_index,
                        "shotStart": shot["startTime"] if shot else None,
                        "shotEnd": shot["endTime"] if shot else None,
                        "estimatedSeconds": round(len(line) / 4.5, 2),
                    })
    return rows


def extract_soundscape(text_sources: list[dict[str, Any]]) -> dict[str, Any]:
    """抽取提示詞中的 overall_soundscape 與 non_diegetic_music 段落。"""
    soundscape_lines: list[str] = []
    music_lines: list[str] = []
    for item in text_sources:
        text = item["text"]
        for match in re.finditer(r"overall_soundscape\s*:\s*(.*?)(?=\n\s*[A-Za-z_][A-Za-z0-9_ ]*\s*:|\Z)", text, flags=re.S | re.I):
            soundscape_lines.append(match.group(1).strip())
        for match in re.finditer(r"non_diegetic_music\s*:\s*(.*?)(?=\n\s*[A-Za-z_][A-Za-z0-9_ ]*\s*:|\Z)", text, flags=re.S | re.I):
            music_lines.append(match.group(1).strip())
    return {"soundscape": list(dict.fromkeys(x for x in soundscape_lines if x)), "music": list(dict.fromkeys(x for x in music_lines if x))}


SOUND_KEYWORDS = [
    ("plug/snap", r"\bplug(?:s|ged|ging)?\b|\bsnap(?:s|ped|ping)?\b|\bclick(?:s|ed|ing)?\b|插座|插頭|插入|咔"),
    ("phone buzz", r"\bbuzz(?:es|ed|ing)?\b|\bvibrat\w*|\bphone\b|手機|震動|提示音"),
    ("cable/cloth rustle", r"\bcable\b|\brustl\w*|\bcloth\w*|衣料|線材|摩擦"),
    ("footsteps", r"\bfootstep\w*|\bsteps?\b|\bwalk\w*|腳步|走路|鞋"),
    ("door", r"\bdoor\w*|\bopen(?:s|ed|ing)?\b|\bcloses?\b|\bclosed\b|\bopen\b|門|開門|關門"),
    ("ambience weather", r"\bwind\b|\brain\b|\bbird\w*|\bstreet\b|\btraffic\b|room tone|風|雨|鳥|街|車流|環境"),
    ("impact/explosion", r"\bimpact\b|\bhit\b|\bexplosion\b|\bsmash\w*|\bpunch\w*|撞擊|爆炸|打擊|拳"),
    ("water/fire", r"\bwater\b|\bfire\b|\bflame\w*|\bsmoke\b|水|火|煙"),
    ("breath/heartbeat", r"\bbreath\w*|\bheartbeat\b|\bsigh\w*|呼吸|心跳|嘆"),
    ("music", r"\bmusic\b|\bscore\b|\bBGM\b|配樂|音樂"),
]


def build_expected_sound_events(text_sources: list[dict[str, Any]], shots: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """以關鍵詞從提示詞／soundscape 抽取預期聲音事件（供人工回聽核對）。"""
    events: list[dict[str, Any]] = []
    for item in text_sources:
        text = item["text"]
        shot_index = item.get("shotIndex")
        shot = next((s for s in shots if s["index"] == shot_index), None) if shot_index else None
        for label, pattern in SOUND_KEYWORDS:
            for match in re.finditer(pattern, text, flags=re.I):
                start = max(0, match.start() - 24)
                end = min(len(text), match.end() + 24)
                events.append({
                    "kind": label, "source": item["source"], "shotIndex": shot_index,
                    "shotStart": shot["startTime"] if shot else None,
                    "shotEnd": shot["endTime"] if shot else None,
                    "context": text[start:end].replace("\n", " "),
                })
    unique = []
    seen = set()
    for event in events:
        key = (event["shotIndex"], event["kind"], event["context"][:40])
        if key not in seen:
            seen.add(key)
            unique.append(event)
    return unique


def maybe_transcribe_audio(audio_info: dict[str, Any], audit_dir: Path, args: argparse.Namespace) -> dict[str, Any]:
    """可選 ASR：僅在 --asr 且已安裝 faster-whisper 時執行。"""
    if not args.asr:
        return {"status": "skipped", "reason": "未指定 --asr"}
    if not audio_info.get("hasAudio") or not audio_info.get("tracks"):
        return {"status": "skipped", "reason": "沒有可用音軌"}
    if not importlib.util.find_spec("faster_whisper"):
        return {"status": "unavailable", "reason": "未安裝 faster-whisper；可執行 py -3 -m pip install faster-whisper"}
    try:
        from faster_whisper import WhisperModel  # type: ignore
        audio_file = audio_info["tracks"][0]["file"]
        # 本機 ctranslate2 缺 cublas64_12.dll，改用 CPU int8（速度足夠逐段核對台詞）
        model = WhisperModel(args.asrModel, device="cpu", compute_type="int8")
        segments, info = model.transcribe(audio_file, language=args.asrLanguage, vad_filter=True)
        rows = []
        for segment in segments:
            rows.append({"start": round(float(segment.start), 3), "end": round(float(segment.end), 3), "text": segment.text.strip()})
        payload = {"status": "completed", "language": getattr(info, "language", args.asrLanguage), "segments": rows, "provisional": True}
        (audit_dir / "transcript.json").write_text(json.dumps(payload, ensure_ascii=False, indent=2), encoding="utf-8")
        return payload
    except Exception as exc:
        return {"status": "failed", "error": str(exc)}


def maybe_ocr_frames(shot_frames: dict[int, list[Path]], audit_dir: Path, args: argparse.Namespace) -> dict[str, Any]:
    """可選 OCR：僅在 --ocr 且已安裝 RapidOCR 時逐幀辨識；未安裝時明確記錄未執行。"""
    if not args.ocr:
        return {"status": "skipped", "reason": "未指定 --ocr；畫面文字須由逐幀目視檢查"}
    if not (importlib.util.find_spec("rapidocr_onnxruntime") or importlib.util.find_spec("rapidocr")):
        return {"status": "unavailable", "reason": "未安裝 RapidOCR；畫面文字須由逐幀目視檢查"}
    try:
        try:
            from rapidocr_onnxruntime import RapidOCR  # type: ignore
        except ImportError:
            from rapidocr import RapidOCR  # type: ignore
        engine = RapidOCR()
        rows: list[dict[str, Any]] = []
        for shot_index, files in shot_frames.items():
            for local_index, path in enumerate(files, start=1):
                result, _ = engine(str(path))
                texts = []
                if result:
                    for item in result:
                        if isinstance(item, (list, tuple)) and len(item) >= 2:
                            texts.append(str(item[1]))
                if texts:
                    rows.append({"shotIndex": shot_index, "localFrame": local_index, "text": " ".join(texts)})
        payload = {"status": "completed", "rows": rows, "provisional": True, "note": "OCR 僅供定位，需回看原幀確認"}
        (audit_dir / "ocrFrames.json").write_text(json.dumps(payload, ensure_ascii=False, indent=2), encoding="utf-8")
        return payload
    except Exception as exc:
        return {"status": "failed", "error": str(exc)}


def analyze_dialogue_reasonableness(dialogue_lines: list[dict[str, Any]]) -> dict[str, Any]:
    """台詞合理性預掃描：偵測跨句重複短語、同句重複詞與高頻關鍵詞。"""
    def normalize(text: str) -> str:
        return re.sub(r"[\s，。！？、：；,.!?:;「」“”\"'（）()]", "", text)

    def ngrams(text: str, size: int) -> list[str]:
        return [text[i:i + size] for i in range(max(0, len(text) - size + 1))]

    entries: list[dict[str, Any]] = []
    for index, row in enumerate(dialogue_lines, start=1):
        line = str(row.get("line") or "").strip()
        if not line:
            continue
        entries.append({
            "index": index,
            "line": line,
            "norm": normalize(line),
            "shotIndex": row.get("shotIndex"),
        })

    # 跨句重複短語（3–6 字 n-gram，至少出現在 2 句）
    phrase_hits: dict[str, list[int]] = {}
    for entry in entries:
        grams: set[str] = set()
        for size in (3, 4, 5, 6):
            grams.update(ngrams(entry["norm"], size))
        for gram in grams:
            phrase_hits.setdefault(gram, []).append(entry["index"])
    candidates = []
    for gram, line_indexes in phrase_hits.items():
        if len(line_indexes) < 2:
            continue
        candidates.append({
            "phrase": gram,
            "count": len(line_indexes),
            "lineIndexes": line_indexes,
        })
    # 若較長短語已涵蓋相同句集合，移除較短者
    filtered = []
    for item in candidates:
        covered = any(
            item["phrase"] != other["phrase"]
            and item["phrase"] in other["phrase"]
            and set(item["lineIndexes"]) == set(other["lineIndexes"])
            for other in candidates
        )
        if not covered:
            filtered.append({
                "phrase": item["phrase"],
                "count": item["count"],
                "lines": [
                    {"index": i, "shotIndex": entries[i - 1]["shotIndex"], "text": entries[i - 1]["line"]}
                    for i in item["lineIndexes"]
                ],
            })
    filtered.sort(key=lambda item: (-len(item["phrase"]), -item["count"], item["phrase"]))

    # 同句內重複詞（2–4 字 n-gram 出現 ≥2 次）
    in_line = []
    for entry in entries:
        counts: dict[str, int] = {}
        for size in (2, 3, 4):
            for gram in ngrams(entry["norm"], size):
                counts[gram] = counts.get(gram, 0) + 1
        repeated = [gram for gram, count in counts.items() if count >= 2 and len(gram) >= 2]
        kept: list[str] = []
        for gram in sorted(repeated, key=len, reverse=True):
            if any(gram in longer for longer in kept):
                continue
            kept.append(gram)
        if kept:
            in_line.append({
                "index": entry["index"],
                "shotIndex": entry["shotIndex"],
                "text": entry["line"],
                "words": kept,
            })

    # 高頻關鍵詞（2 字詞，出現 ≥3 句）
    keyword_counts: dict[str, int] = {}
    for entry in entries:
        for gram in set(ngrams(entry["norm"], 2)):
            keyword_counts[gram] = keyword_counts.get(gram, 0) + 1
    frequent = [
        {"word": word, "lines": count}
        for word, count in sorted(keyword_counts.items(), key=lambda kv: (-kv[1], kv[0]))
        if count >= 3
    ][:12]

    suspects: list[dict[str, Any]] = []
    for item in filtered[:20]:
        suspects.append({"type": "duplicatePhrase", "phrase": item["phrase"], "count": item["count"], "lines": [x["index"] for x in item["lines"]]})
    for item in in_line[:20]:
        suspects.append({"type": "inLineRepeat", "words": item["words"], "line": item["index"], "text": item["text"]})
    return {
        "status": "completed",
        "dialogueCount": len(entries),
        "duplicatePhrases": filtered[:30],
        "inLineRepeats": in_line[:30],
        "frequentKeywords": frequent,
        "suspects": suspects,
        "notes": "重複短語以 3–6 字 n-gram 跨句偵測；同句重複以 2–4 字 n-gram 偵測；仍需人工判斷是否為刻意首尾呼應或語意重複。",
    }


def upload_file_multipart(url: str, path: Path, timeout: float = 180.0) -> dict[str, Any]:
    """以 multipart/form-data 上傳檔案到 Tela /api/uploads（僅用標準庫）。"""
    boundary = f"----t008boundary{int(time.time() * 1000)}"
    data = path.read_bytes()
    head = (
        f"--{boundary}\r\n"
        f"Content-Disposition: form-data; name=\"file\"; filename=\"{path.name}\"\r\n"
        f"Content-Type: application/octet-stream\r\n\r\n"
    ).encode("utf-8")
    tail = f"\r\n--{boundary}--\r\n".encode("utf-8")
    request = urllib.request.Request(
        url,
        data=head + data + tail,
        headers={"Content-Type": f"multipart/form-data; boundary={boundary}"},
    )
    with urllib.request.urlopen(request, timeout=timeout) as response:
        return json.loads(response.read().decode("utf-8"))


def post_json(url: str, payload: dict[str, Any], timeout: float = 180.0) -> dict[str, Any]:
    """送出 JSON POST 並回傳解析結果。"""
    request = urllib.request.Request(
        url,
        data=json.dumps(payload).encode("utf-8"),
        headers={"Content-Type": "application/json"},
    )
    with urllib.request.urlopen(request, timeout=timeout) as response:
        return json.loads(response.read().decode("utf-8"))


def analyze_face_crash(video_path: Path, audit_dir: Path, server: str, main_probe: dict[str, Any]) -> dict[str, Any]:
    """人臉崩潰預掃描：切段上傳 Tela /api/face-mask 掃描人臉軌跡，標出無臉、中斷、突變與多臉幀。"""
    face_dir = audit_dir / "faceScan"
    face_dir.mkdir(parents=True, exist_ok=True)
    duration = float(main_probe.get("duration") or 0.0)
    part_seconds = 50.0
    parts: list[Path] = []
    if duration > 55.0:
        count = int(math.ceil(duration / part_seconds))
        for index in range(count):
            start = index * part_seconds
            length = min(part_seconds, duration - start)
            if length < 0.3:
                continue
            out = face_dir / f"part_{index + 1:02d}.mp4"
            cmd = [
                "ffmpeg", "-y", "-ss", str(start), "-t", str(length), "-i", str(video_path),
                "-c:v", "libx264", "-preset", "ultrafast", "-crf", "23", "-pix_fmt", "yuv420p",
                "-c:a", "aac", "-b:a", "128k", "-movflags", "+faststart", str(out),
            ]
            result = run_cmd(cmd, check=False)
            if result.returncode == 0 and out.exists():
                parts.append(out)
    if not parts:
        parts = [video_path]

    result_parts: list[dict[str, Any]] = []
    all_suspects: list[dict[str, Any]] = []
    total_frames = 0
    frames_with_face = 0
    max_faces = 0
    track_ids: set[int] = set()
    no_face_runs = 0
    track_gaps = 0
    size_jumps = 0
    position_jumps = 0
    multi_face_frames = 0
    fps = 24.0
    for part_index, part in enumerate(parts, start=1):
        try:
            uploaded = upload_file_multipart(f"{server}/api/uploads", part)
            scan = post_json(f"{server}/api/face-mask", {"filename": uploaded.get("filename")})
        except Exception as error:  # noqa: BLE001
            result_parts.append({"part": part_index, "status": "failed", "error": str(error)})
            continue
        boxes = scan.get("boxes") or []
        part_start = (part_index - 1) * part_seconds if len(parts) > 1 else 0.0
        frame_count = len(boxes)
        total_frames += frame_count
        ids_here: set[int] = set()
        multi_positions: list[int] = []
        prev: dict[int, dict[str, float]] = {}
        for frame_index, row in enumerate(boxes):
            if not row:
                prev = {}
                continue
            frames_with_face += 1
            max_faces = max(max_faces, len(row))
            if len(row) > 2:
                multi_positions.append(frame_index)
            current: dict[int, dict[str, float]] = {}
            for face in row:
                face_id = int(face.get("id"))
                ids_here.add(face_id)
                area = float(face.get("w") or 0) * float(face.get("h") or 0)
                cx = float(face.get("x") or 0) + float(face.get("w") or 0) / 2
                cy = float(face.get("y") or 0) + float(face.get("h") or 0) / 2
                width = float(face.get("w") or 0)
                current[face_id] = {"area": area, "cx": cx, "cy": cy, "w": width}
                if face_id in prev and prev[face_id]["area"] > 0:
                    ratio = area / prev[face_id]["area"]
                    if ratio > 1.6 or ratio < 0.625:
                        size_jumps += 1
                        all_suspects.append({
                            "type": "sizeJump", "part": part_index, "localFrame": frame_index + 1,
                            "globalTime": round(part_start + frame_index / fps, 3),
                            "faceId": face_id, "ratio": round(ratio, 2),
                        })
                    jump = math.hypot(cx - prev[face_id]["cx"], cy - prev[face_id]["cy"])
                    if jump > max(24.0, prev[face_id]["w"] * 0.7):
                        position_jumps += 1
                        all_suspects.append({
                            "type": "positionJump", "part": part_index, "localFrame": frame_index + 1,
                            "globalTime": round(part_start + frame_index / fps, 3),
                            "faceId": face_id, "jumpPx": round(jump, 1),
                        })
            prev = current
        track_ids |= ids_here
        # 軌跡中斷：同一 id 首次與最後出現之間缺幀 ≥ 6
        for face_id in ids_here:
            present = [
                frame_index for frame_index, row in enumerate(boxes)
                if any(int(face.get("id")) == face_id for face in row)
            ]
            if len(present) >= 2 and (present[-1] - present[0] + 1 - len(present)) >= 6:
                track_gaps += 1
                all_suspects.append({
                    "type": "trackGap", "part": part_index, "faceId": face_id,
                    "presentFrames": len(present), "firstFrame": present[0] + 1, "lastFrame": present[-1] + 1,
                })
        # 無臉連續段 ≥ 12 幀
        run_start = None
        for frame_index in range(frame_count + 1):
            is_empty = frame_index < frame_count and not boxes[frame_index]
            if is_empty and run_start is None:
                run_start = frame_index
            elif not is_empty and run_start is not None:
                length = frame_index - run_start
                if length >= 12:
                    no_face_runs += 1
                    all_suspects.append({
                        "type": "noFaceRun", "part": part_index, "startFrame": run_start + 1,
                        "endFrame": frame_index, "startTime": round(part_start + run_start / fps, 3),
                        "lengthFrames": length,
                    })
                run_start = None
        if multi_positions:
            multi_face_frames += len(multi_positions)
            all_suspects.append({"type": "multiFace", "part": part_index, "frames": multi_positions[:20], "count": len(multi_positions)})
        max_count = max([len(row) for row in boxes] + [0])
        result_parts.append({
            "part": part_index,
            "status": "completed",
            "width": scan.get("width"),
            "height": scan.get("height"),
            "originalFrames": scan.get("originalFrames"),
            "analyzedFrames": frame_count,
            "faceCountHistogram": {str(n): sum(1 for row in boxes if len(row) == n) for n in range(0, max_count + 1)},
            "trackIds": sorted(ids_here),
            "noFaceRunCount": no_face_runs,
            "multiFaceFrames": len(multi_positions),
        })
    status = "completed" if any(part.get("status") == "completed" for part in result_parts) else "failed"
    summary = {
        "status": status,
        "totalFrames": total_frames,
        "framesWithFace": frames_with_face,
        "framesWithoutFace": total_frames - frames_with_face,
        "maxFacesPerFrame": max_faces,
        "trackCount": len(track_ids),
        "noFaceRunCount": no_face_runs,
        "trackGapCount": track_gaps,
        "sizeJumpCount": size_jumps,
        "positionJumpCount": position_jumps,
        "multiFaceFrameCount": multi_face_frames,
        "suspectCount": len(all_suspects),
    }
    return {"status": status, "summary": summary, "parts": result_parts, "suspects": all_suspects[:120]}


def build_findings_template(manifest: dict[str, Any]) -> dict[str, Any]:
    """產生 auditFindings.template.json，列出問題、矩陣與多視角優化的填寫結構。"""
    matrix_columns = [
        "角色身份", "人物比例", "服裝／配件", "場景／布局", "道具／產品", "光線／色溫",
        "色調／質感", "風格", "空間／軸線", "動作承接", "說話人歸屬", "文字／Logo",
    ]
    return {
        "skill": "T-telaPipeline（T-008）",
        "generatedAt": datetime.now().isoformat(timespec="seconds"),
        "verdict": "CONDITIONAL PASS",
        "summary": "（在此填寫整體審計摘要：主要問題、廣告合規風險、是否可交付與建議。）",
        "coverage": {
            "sheetsReviewed": 0,
            "sheetsTotal": manifest.get("sheetCount", 0),
            "framesReviewed": 0,
            "framesTotal": manifest.get("frameCount", 0),
            "fullResFramesReviewed": [],
            "audioChecked": False,
            "ocrChecked": False,
            "asrChecked": False,
            "notes": "（例如：已逐張查看全部聯繫表；音訊未回聽；OCR 未執行，畫面文字由目視檢查。）",
        },
        # 2026-12-25 新增（auditIntegrityCheck.mjs 硬閘要求）：真實審計證據，缺任一項 verdict 不得 PASS。
        "auditEvidence": {
            "shotFileSha256": "（成片 T-007/<code>.mp4 的 sha256；填錯／換片後未更新 → auditIntegrity FAIL）",
            "reviewedFrames": ["sheets/shot01/sheet_001.jpg", "frames/shot01/f_000001.jpg", "frames/shot01/f_000030.jpg"],
            "layoutCheck": {
                "anchor": "T-006/telaAssets/refs/SC01_1.PNG",
                "comparisonImage": "evidence/layout_vs_SC01_1.jpg",
                "verdict": "PASS | FAIL",
                "notes": "（場景錨點逐項對照：床在左、木床頭板、唯一木床頭櫃在右下、壁燈在右上、百葉窗右後、人物站位；並排圖存 evidence/；出現軟包床頭板／床頭櫃貼床頭／左右鏡像 → FAIL）",
            },
            "productCheck": {
                "applicable": True,
                "reference": "T-006/telaAssets/refs/PR01_front.png",
                "comparisonImage": "evidence/product_vs_PR01.jpg",
                "verdict": "PASS | FAIL",
                "notes": "（PR01 外形逐項對照：單塊圓角長方體、亮面頂半＋啞面下帶、底部橙紅 USB-C 口；頭身兩截／頂蓋外挑／比例失衡 → FAIL。本鏡 props 不含 PR01 時 applicable=false 並寫原因）",
            },
            "notes": "（證據檔一律放本鏡審計目錄 evidence/；沒有並排圖＝沒有審計）",
        },
        "issues": [
            {
                "id": "ISSUE-001",
                "severity": "S1",
                "category": "人臉崩潰／人物漂移",
                "shotIndex": 1,
                "shotIndexes": [1],
                "startTime": "00:00.000",
                "endTime": "00:00.500",
                "frames": "F0001–F0012",
                "title": "（問題標題）",
                "description": "（看到什麼、在哪裡、如何錯、影響什麼；不要只寫『臉怪怪的』）",
                "impact": "（對廣告可信度／敘事／品牌的影響）",
                "cause": "（可能原因：提示詞缺失／分鏡續接／參考不足／模型漂移等）",
                "fix": "（重抽該鏡／局部重繪／後期遮罩／調色／補參考圖等）",
                "evidence": ["sheets/shot01/sheet_001.jpg#第1行第1格", "frames/shot01/f_000001.jpg"],
                "evidenceImages": ["sheets/shot01/sheet_001.jpg", "frames/shot01/f_000001.jpg"],
            }
        ],
        "adCompliance": {
            "videoTextHits": [
                {
                    "source": "畫面文字／字幕",
                    "shotIndex": 1,
                    "time": "00:00.000–00:00.500",
                    "term": "（例如：第一／唯一／絕對）",
                    "level": "high",
                    "context": "（畫面文字上下文）",
                    "suggestion": "（刪除或改成可驗證客觀描述）",
                }
            ],
            "audioHits": [
                {
                    "source": "語音／ASR",
                    "shotIndex": 1,
                    "time": "00:00.000–00:00.500",
                    "term": "（語音中的絕對化用語）",
                    "level": "high",
                    "context": "（語音上下文）",
                    "suggestion": "（修改台詞／重新配音）",
                }
            ],
            "notes": "（說明 OCR／ASR 是否執行；未執行時畫面文字與語音如何人工核對。）",
        },
        "consistencyMatrix": {
            "columns": matrix_columns,
            "rows": [
                {
                    "shotIndex": shot["index"],
                    "cells": {column: "" for column in matrix_columns},
                }
                for shot in manifest.get("shots", [])
            ],
        },
        "realPersonVfx": {
            "realismScore": None,
            "realismMax": 20,
            "realismBreakdown": {
                "皮膚": None, "眼睛": None, "頭髮": None, "手與肢體": None, "服裝": None,
                "光影一致": None, "鏡頭景深": None, "環境交互": None, "身份一致": None, "整體攝影感": None,
            },
            "performanceScore": None,
            "nonHumanRealism": {
                "score": None,
                "max": 20,
                "breakdown": {
                    "皮膚／表層材質": None, "眼睛": None, "紋理／觸角／頭部結構": None, "手與肢體": None, "服裝": None,
                    "光影一致": None, "鏡頭景深": None, "環境交互": None, "身份一致": None, "整體攝影感": None,
                },
                "notes": "（外星人／非人角色真人感：外觀是否與參考圖一致、塑膠／玩偶／CG 感問題與修復建議；見 realPersonVfxChecklist.md 第 1.5 節）",
            },
            "vfxGate": {
                "semanticMatch": "pending", "causal": "pending", "lifecycle": "pending", "impactReadability": "pending",
                "contactAndReceiver": "pending", "lightingIntegration": "pending", "occlusion": "pending",
            },
            "notes": "（依 references/realPersonVfxChecklist.md 檢查真人質感、表演、特效、打鬥、衝擊幀與聲音同步後填寫。）",
            "findings": [],
        },
        "audioReview": {
            "loudnessOk": None,
            "dialogueSynced": None,
            "sfxSynced": None,
            "ambienceConsistent": None,
            "notes": "（依 references/audioChecklist.md 檢查音效／環境音／對白／配樂混音與同步後填寫。）",
            "findings": [
                {
                    "shotIndex": 1,
                    "time": "00:00.000–00:01.000",
                    "layer": "L2 動作音效",
                    "issue": "（例如：插頭插入聲與畫面接觸點不同步）",
                    "severity": "S1",
                    "fix": "（重配／對齊／補音效等）",
                }
            ],
        },
        "multiAngleOptimizations": [
            {
                "id": "OPT-001",
                "perspective": "攝影語言／燈光色彩",
                "skillSource": "skills/roger-摄影语言/SKILL.md",
                "priority": "P1",
                "shotIndex": 1,
                "shotIndexes": [1],
                "time": "00:00.000–00:00.500",
                "title": "（優化標題）",
                "current": "（目前畫面／做法）",
                "issue": "（從此視角看到的不足）",
                "optimization": "（具體可執行修改）",
                "promptPatch": "（可選：可直接貼回 T-007 提示詞的修改片段）",
                "expectedGain": "（預期改善）",
                "evidence": ["sheets/shot01/sheet_001.jpg"],
                "evidenceImages": ["sheets/shot01/sheet_001.jpg"],
            }
        ],
        "shotNotes": [
            {
                "shotIndex": shot["index"],
                "summary": "（此鏡整體表現摘要）",
                "strengths": ["（優點）"],
                "issues": ["（ISSUE-xxx 或無）"],
                "optimizations": ["（OPT-xxx 或無）"],
            }
            for shot in manifest.get("shots", [])
        ],
        "faceCrashReview": {
            "verdict": "PASS | FAIL",
            "checkedShots": [
                {
                    "shotIndex": shot["index"],
                    "faceCount": "（此鏡最多同時出現幾張臉）",
                    "identityConsistent": True,
                    "distortionFrames": [],
                    "notes": "（逐幀查看人臉聯繫表與原圖後填寫：五官是否崩潰／融化／換臉、眼睛牙齒耳朵是否異常、口型是否同步、比例是否突變）",
                }
                for shot in manifest.get("shots", [])
            ],
            "findings": [
                {
                    "shotIndex": 1,
                    "startTime": "00:00.000",
                    "endTime": "00:00.500",
                    "frames": "F0001–F0012",
                    "type": "五官融化／換臉／臉部消失／比例突變／多臉混淆／人物比例漂移／同鏡重複人物",
                    "description": "（看到什麼、哪一幀開始、持續多久）",
                    "evidence": ["frames/shot01/f_000001.jpg"],
                }
            ],
            "notes": "（人臉崩潰專項結論；預掃描結果見 faceScanAnalysis.json，仍需逐幀目視核實）",
        },
        "dialogueReview": {
            "verdict": "PASS | FAIL",
            "issues": [
                {
                    "lineIndex": 1,
                    "shotIndex": 1,
                    "type": "重複／矛盾／與畫面不符／說話人錯配／資訊冗餘／語速過快／口語不自然",
                    "text": "（台詞原文）",
                    "problem": "（問題描述，例如同一短語重複出現 3 次）",
                    "suggestion": "（修正後台詞或刪除建議）",
                }
            ],
            "notes": "（台詞合理性結論；重複短語預掃描見 dialogueReviewAnalysis.json）",
        },
        "limitations": manifest.get("limitations", []),
    }


def build_context_markdown(manifest: dict[str, Any], audit_dir: Path) -> str:
    """產生供 Agent 閱讀的審計上下文摘要。"""
    lines: list[str] = []
    lines.append("# T-008 影片逐幀審計上下文")
    lines.append("")
    lines.append(f"- 產生時間：{manifest['createdAt']}")
    lines.append(f"- 審計目錄：`{audit_dir}`")
    lines.append(f"- 來源影片：`{manifest['video']['path']}`")
    if manifest.get("jobId"):
        lines.append(f"- T-007 任務 ID：`{manifest['jobId']}`")
    if manifest.get("promptSourceJobId"):
        lines.append(f"- 提示詞來源任務：`{manifest['promptSourceJobId']}`")
    video = manifest["video"]
    lines.append(f"- 規格：{video['width']}×{video['height']}，{video['fps']:.3f} fps，{video['frames']} 幀，{format_time(video['duration'])}")
    lines.append(f"- 音訊串流：{len(video.get('audioStreams') or [])} 條")
    lines.append("")
    lines.append("> 重要：本檔與機器預掃描只是證據準備；必須逐張查看所有聯繫表，必要時打開對應單幀原圖，才能完成審計。")
    lines.append("")
    lines.append("## 1. 分鏡時間表")
    lines.append("")
    lines.append("| 鏡號 | 時間範圍 | 全局幀範圍 | 幀數 | 提示詞摘要 | 聯繫表數 |")
    lines.append("| --- | --- | --- | --- | --- | --- |")
    for shot in manifest["shots"]:
        prompt_excerpt = (shot.get("prompt") or "").replace("\n", " ").replace("|", "／")[:60] or "（無提示詞）"
        lines.append(
            f"| {shot['index']} | {format_time(shot['startTime'])}–{format_time(shot['endTime'])} | "
            f"{shot['startFrame'] + 1}–{shot['endFrame'] + 1} | {shot['frames']} | {prompt_excerpt} | {len(shot.get('sheets') or [])} |"
        )
    lines.append("")
    lines.append("## 2. 分鏡提示詞與反向提示詞")
    lines.append("")
    for shot in manifest["shots"]:
        lines.append(f"### 鏡 {shot['index']}")
        lines.append("")
        lines.append("**正向提示詞：**")
        lines.append("")
        lines.append(shot.get("prompt") or "（無）")
        lines.append("")
        if shot.get("negativePrompt"):
            lines.append("**反向提示詞：**")
            lines.append("")
            lines.append(shot["negativePrompt"])
            lines.append("")
    lines.append("## 3. 參考素材")
    lines.append("")
    refs = manifest.get("references") or []
    if refs:
        for group in refs:
            if group.get("referenceSheet"):
                lines.append(f"- 參考對照表：`{group['referenceSheet']}`")
            for item in group.get("images") or []:
                lines.append(f"- {item['kind']}：`{item['path']}`")
    else:
        lines.append("- 無參考素材（或任務未提供）。")
    lines.append("")
    lines.append("## 4. 廣告用語靜態掃描（提示詞／素材文字）")
    lines.append("")
    compliance = manifest.get("adCompliance") or {}
    lines.append(f"- 已掃描文字來源：{compliance.get('scannedSources', 0)} 個")
    lines.append(f"- 高風險命中：{compliance.get('highCount', 0)}；中風險／需複核：{compliance.get('mediumCount', 0)}")
    lines.append("")
    if compliance.get("hits"):
        lines.append("| 來源 | 用語 | 等級 | 上下文 | 說明 |")
        lines.append("| --- | --- | --- | --- | --- |")
        for hit in compliance["hits"]:
            context = hit["context"].replace("|", "／").replace("\n", " ")
            lines.append(f"| {hit['source']} | {hit['term']} | {hit['level']} | {context} | {hit['reason']} |")
    else:
        lines.append("（提示詞文字未命中內建詞表；仍須逐幀檢查畫面文字與聽取／轉寫語音。）")
    lines.append("")
    lines.append("## 5. 機器預掃描摘要（僅輔助定位）")
    lines.append("")
    machine = manifest.get("machineFlags") or {}
    lines.append(f"- 黑幀：{machine.get('blackCount', 0)}；白閃：{machine.get('whiteCount', 0)}；動態跳變：{machine.get('motionSpikeCount', 0)}；連續靜止段：{machine.get('freezeRunCount', 0)}")
    lines.append(f"- 聯繫表總數：{manifest.get('sheetCount', 0)}；逐幀索引：`frameIndex.json`")
    lines.append("")
    if machine.get("notableFrames"):
        lines.append("值得優先複核的機器旗標（不代表一定是錯誤）：")
        for item in machine["notableFrames"][:80]:
            lines.append(f"- 鏡 {item['shotIndex']} F{item['localFrame']:04d} {format_time(item['timestamp'])}：{', '.join(item['flags'])}")
        lines.append("")
    # 人臉崩潰預掃描（Tela 人臉偵測）
    face_scan = manifest.get("faceScan") or {}
    lines.append("## 5.1 人臉崩潰預掃描（Tela 人臉偵測）")
    lines.append("")
    if face_scan.get("status") == "completed":
        face_summary = face_scan.get("summary") or {}
        lines.append(f"- 狀態：completed；分析幀數 {face_summary.get('totalFrames', 0)}；有臉幀 {face_summary.get('framesWithFace', 0)}；無臉幀 {face_summary.get('framesWithoutFace', 0)}")
        lines.append(f"- 最多同時人臉數：{face_summary.get('maxFacesPerFrame', 0)}；軌跡數：{face_summary.get('trackCount', 0)}；無臉段：{face_summary.get('noFaceRunCount', 0)}；軌跡中斷：{face_summary.get('trackGapCount', 0)}")
        lines.append(f"- 框大小突變：{face_summary.get('sizeJumpCount', 0)}；位置跳動：{face_summary.get('positionJumpCount', 0)}；多臉幀：{face_summary.get('multiFaceFrameCount', 0)}")
        suspects = face_scan.get("suspects") or []
        if suspects:
            lines.append("")
            lines.append("可疑幀（需回看人臉原圖核實是遮擋／轉身或真正人臉崩潰）：")
            for item in suspects[:40]:
                if item.get("type") == "noFaceRun":
                    lines.append(f"- 第 {item.get('part')} 段 F{item.get('startFrame')}–F{item.get('endFrame')}（{format_time(float(item.get('startTime') or 0))} 起 {item.get('lengthFrames')} 幀無臉）")
                elif item.get("type") in ("sizeJump", "positionJump"):
                    lines.append(f"- 第 {item.get('part')} 段 F{item.get('localFrame')}（{format_time(float(item.get('globalTime') or 0))}）：{item.get('type')} 軌跡 {item.get('faceId')}")
                else:
                    detail = json.dumps({k: v for k, v in item.items() if k not in ("type", "part")}, ensure_ascii=False)
                    lines.append(f"- 第 {item.get('part')} 段：{item.get('type')} {detail[:120]}")
        else:
            lines.append("- 預掃描未發現無臉段、軌跡中斷、大小突變、位置跳動或多臉幀。")
    else:
        lines.append(f"- 狀態：{face_scan.get('status', 'skipped')}；{face_scan.get('error') or '未執行或 Tela 服務不可用'}")
    lines.append("")
    # 台詞合理性預掃描
    dialogue_review = manifest.get("dialogueReview") or {}
    lines.append("## 5.2 台詞合理性預掃描")
    lines.append("")
    if dialogue_review.get("status") == "completed":
        lines.append(f"- 台詞句數：{dialogue_review.get('dialogueCount', 0)}")
        duplicates = dialogue_review.get("duplicatePhrases") or []
        if duplicates:
            lines.append("- 跨句重複短語（需判斷是否刻意首尾呼應）：")
            for item in duplicates[:15]:
                lines.append(f"  - 「{item['phrase']}」出現 {item['count']} 次：第 {'、'.join(str(x['index']) for x in item['lines'])} 句")
        else:
            lines.append("- 未偵測到跨句重複短語。")
        in_line = dialogue_review.get("inLineRepeats") or []
        if in_line:
            lines.append("- 同句內重複詞：")
            for item in in_line[:15]:
                lines.append(f"  - 第 {item['index']} 句「{item['text']}」：{'、'.join(item['words'])}")
        frequent = dialogue_review.get("frequentKeywords") or []
        if frequent:
            keyword_text = "、".join(str(x["word"]) + "×" + str(x["lines"]) for x in frequent)
            lines.append(f"- 高頻關鍵詞（≥3 句）：{keyword_text}")
        lines.append("- 仍需人工判斷：語意重複、與畫面不符、矛盾、資訊冗餘、語速與時長是否合理。")
    else:
        lines.append(f"- 狀態：{dialogue_review.get('status', 'skipped')}")
    lines.append("")
    lines.append("## 5.5 音訊量測與對白／音效腳本")
    lines.append("")
    audio_analysis = manifest.get("audioAnalysis") or {}
    loud = audio_analysis.get("loudness") or {}
    if audio_analysis.get("hasAudio"):
        if loud.get("status") == "ok":
            lines.append(f"- Integrated loudness：{loud.get('integratedLufs'):.2f} LUFS（目標約 -14 LUFS）")
            lines.append(f"- True peak：{loud.get('truePeakDbtp'):.2f} dBTP（目標 ≤ -1 dBTP）")
            lines.append(f"- LRA：{loud.get('lra'):.2f} LU")
        wave_info = audio_analysis.get("wave") or {}
        if wave_info.get("status") == "ok":
            lines.append(f"- RMS：{wave_info.get('rmsDbfs')} dBFS；Peak：{wave_info.get('peakDbfs')} dBFS；Clipping samples：{wave_info.get('clippingSamples')}")
            lines.append(f"- 聲道 RMS：{wave_info.get('channelRmsDbfs')}；平衡差：{wave_info.get('channelBalanceDb')} dB")
            lines.append(f"- 突然音量跳變（≥18 dB / 0.1s）：{len(wave_info.get('abruptChanges') or [])} 處")
        silence = audio_analysis.get("silence") or {}
        lines.append(f"- 靜音區間（-40dB / ≥0.35s）：{len(silence.get('intervals') or [])} 段")
        for interval in (silence.get("intervals") or [])[:15]:
            lines.append(f"  - {format_time(interval['start'])}–{format_time(interval['end'] or 0)}（{interval['duration']}s）")
    else:
        lines.append("- 來源影片沒有音訊串流。")
    dialogue = audio_analysis.get("dialogue") or []
    lines.append("")
    lines.append(f"### 對白（{len(dialogue)} 句，由提示詞／素材文字抽取）")
    for item in dialogue:
        time_text = f"{format_time(item['shotStart'])}–{format_time(item['shotEnd'])}" if item.get("shotStart") is not None else "時間待對齊"
        lines.append(f"- 鏡 {item.get('shotIndex') or '?'}｜{time_text}｜{item['language']}｜「{item['line']}」｜預估 {item['estimatedSeconds']} 秒")
    if not dialogue:
        lines.append("- 未找到 `<d>...</d>` 或引號台詞；需人工回聽或使用 --asr。")
    soundscape = audio_analysis.get("soundscape") or {}
    if soundscape.get("soundscape"):
        lines.append("")
        lines.append("### overall_soundscape 原文")
        for item in soundscape["soundscape"]:
            lines.append(f"- {item}")
    if soundscape.get("music"):
        lines.append("")
        lines.append("### non_diegetic_music 原文")
        for item in soundscape["music"]:
            lines.append(f"- {item}")
    events = audio_analysis.get("expectedSoundEvents") or []
    if events:
        lines.append("")
        lines.append(f"### 預期聲音事件（{len(events)} 條，關鍵詞抽取，供回聽核對）")
        for event in events[:40]:
            lines.append(f"- 鏡 {event.get('shotIndex') or '?'}｜{event['kind']}｜{event['context']}")
    lines.append("")
    lines.append("## 6. 聯繫表清單")
    lines.append("")
    for shot in manifest["shots"]:
        lines.append(f"### 鏡 {shot['index']}（{len(shot.get('sheets') or [])} 張）")
        for sheet in shot.get("sheets") or []:
            lines.append(f"- 幀 {sheet['startLocalFrame']}–{sheet['endLocalFrame']}：`{sheet['file']}`")
        lines.append("")
    lines.append("## 7. 審計限制與待補")
    lines.append("")
    limitations = manifest.get("limitations") or []
    if limitations:
        for item in limitations:
            lines.append(f"- {item}")
    else:
        lines.append("- 無。")
    lines.append("")
    lines.append("## 8. 審計覆蓋檢查（完成後請在最終報告填寫）")
    lines.append("")
    lines.append("- [ ] 已查看全部聯繫表（逐幀，不抽樣）")
    lines.append("- [ ] 已回看所有可疑幀的原圖")
    lines.append("- [ ] 已核對跨鏡角色／服裝／場景／道具／光線／風格")
    lines.append("- [ ] 已核對物理、空間、動作與遮擋關係")
    lines.append("- [ ] 已依 references/realPersonVfxChecklist.md 檢查真人質感（10 項 20 分）、非人角色（外星人）真人感（10 項 20 分）與表演量表（0–5）")
    lines.append("- [ ] 已檢查特效語義正確性（發熱≠著火）、因果鏈、生命週期、受體／環境反應、光源互動與打鬥／衝擊幀可讀性")
    lines.append("- [ ] 已檢查人物身高比例鎖、同鏡重複人物（分身）、微觀轉場連續性、台詞說話人歸屬、電器／充電器使用物理、外星人參考圖一致性")
    lines.append("- [ ] 已依 references/audioChecklist.md 檢查音效／環境音／對白／配樂混音與同步（或明確標示未聽音／未 ASR）")
    lines.append("- [ ] 已核對畫面文字、字幕、Logo、產品與廣告法用語")
    lines.append("- [ ] 已核對提示詞要求與生成結果是否一致")
    lines.append("- [ ] 已從至少 8 個導演／技能視角（見 references/multiAngleReview.md）檢查並提出優化建議")
    lines.append("- [ ] 已說明音訊／ASR／OCR 是否可用與是否完成")
    lines.append("")
    lines.append("## 9. 下一步：完成審計與產生 HTML 報告")
    lines.append("")
    lines.append("1. 逐張查看所有聯繫表；把問題、跨鏡矩陣、廣告用語與多視角優化寫入 `auditFindings.json`（可複製 `auditFindings.template.json` 後填寫）。")
    lines.append(f'2. 執行 `node T-telaPipeline/scripts/renderAuditReport.mjs --auditDir "{audit_dir}"` 產生 `auditReport.html`。')
    lines.append("3. 同時輸出 `auditReport.md` 給閱讀與存檔。")
    lines.append("")
    return "\n".join(lines)


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(description="T-008 Tela 影片逐幀審計準備：匯出全部影格、聯繫表、廣告用語掃描與機器預掃描。")
    parser.add_argument("--jobId", "--job-id", dest="jobId", help="T-007 任務 ID；省略時可用 --video 或自動取最新完成任務")
    parser.add_argument("--video", type=Path, help="本機影片路徑（可搭配 --jobId 取得提示詞與分鏡）")
    parser.add_argument("--folder", type=Path, help="T-007 素材資料夾（補充掃描 A/B/C 與 NP 文字）")
    parser.add_argument("--output", type=Path, help="審計輸出目錄；預設若在專案內則為 <分支目錄>/T-008（舊結構為 <專案>/videos/T-008），否則 outputs/audits/<jobId或檔名>_<時間>")
    parser.add_argument("--projectDir", type=Path, help="分支／輸出根目錄（例如 E:/projects/kuFeiShaCharger/alienScience60s）；預設由影片／素材路徑自動推斷")
    parser.add_argument("--server", default=DEFAULT_SERVER, help="Tela WebUI 位址，預設 http://127.0.0.1:3002")
    parser.add_argument("--analysisHeight", type=int, default=480, help="逐幀分析圖高度，預設 480（不改變幀數與順序）")
    parser.add_argument("--sheetCols", type=int, default=6, help="聯繫表每行幀數，預設 6")
    parser.add_argument("--sheetRows", type=int, default=6, help="聯繫表每列幀數，預設 6")
    parser.add_argument("--noSheets", action="store_true", help="不產生聯繫表（仍會匯出全部影格）")
    parser.add_argument("--skipMetrics", action="store_true", help="跳過亮度／差分預掃描")
    parser.add_argument("--noFaceScan", action="store_true", help="跳過人臉崩潰預掃描（Tela 人臉偵測）")
    parser.add_argument("--ocr", action="store_true", help="若已安裝 RapidOCR，逐幀 OCR（可選，較慢）")
    parser.add_argument("--asr", action="store_true", help="若已安裝 faster-whisper，轉寫音軌（可選）")
    parser.add_argument("--asrModel", default="small", help="faster-whisper 模型名稱或本機模型目錄")
    parser.add_argument("--asrLanguage", default=None, help="ASR 語言代碼（如 zh、en；省略為自動）")
    return parser


def main() -> int:
    configure_utf8()
    parser = build_parser()
    args = parser.parse_args()
    args.server = args.server.rstrip("/")
    args.folder = args.folder.resolve() if args.folder else None

    job, jobs = resolve_job(args)
    video_path: Path | None = args.video.resolve() if args.video else None
    if job and job.get("outputPath"):
        candidate = Path(job["outputPath"])
        if candidate.exists():
            video_path = candidate
    if video_path is None and job and job.get("outputUrl"):
        filename = job.get("outputFilename") or f"{job.get('id')}.mp4"
        video_path = download_file(f"{args.server}{job['outputUrl']}", PROJECT_ROOT / "outputs" / "audits" / "_downloads" / filename)
    if not video_path or not video_path.exists():
        raise RuntimeError("找不到可審計的影片：請提供 --jobId 或 --video（且檔案必須存在）")
    video_path = video_path.resolve()

    prompt_job, source_chain = trace_prompt_source(job, jobs)
    if prompt_job and job and prompt_job.get("id") == job.get("id"):
        prompt_job = job
    stamp = datetime.now().strftime("%Y%m%d_%H%M%S")
    default_name = job.get("id") if job else video_path.stem
    project_dir = resolve_output_root(args.projectDir.resolve()) if args.projectDir else find_project_root([
        args.folder,
        args.video,
        video_path,
        prompt_job.get("outputPath") if prompt_job else None,
    ])
    if args.output:
        audit_dir = args.output.resolve()
    elif project_dir:
        audit_dir = project_dir / "T-008"
    else:
        audit_dir = PROJECT_ROOT / "outputs" / "audits" / f"{default_name}_{stamp}"
    audit_dir.mkdir(parents=True, exist_ok=True)

    main_probe = probe_media(video_path)
    shots, shot_warnings = build_shots(job, video_path, main_probe, prompt_job, audit_dir, args.server)
    warnings: list[str] = list(shot_warnings)

    # 匯出全部影格
    shot_frames: dict[int, list[Path]] = {}
    if all(shot.get("isShotOutput") for shot in shots):
        for shot in shots:
            files, frame_warnings = extract_shot_frames(shot, audit_dir, args.analysisHeight)
            shot_frames[shot["index"]] = files
            warnings.extend(frame_warnings)
            shot["frames"] = len(files)
            shot["duration"] = len(files) / float(shot.get("fps") or 24.0)
            shot["endFrame"] = shot["startFrame"] + len(files) - 1
            shot["endTime"] = (shot["endFrame"] + 1) / float(shot.get("fps") or 24.0)
    else:
        shot_frames, frame_warnings = extract_main_frames_for_shots(shots, video_path, audit_dir, args.analysisHeight)
        warnings.extend(frame_warnings)
        # 更新分鏡時間軸
        fps = main_probe.get("fps") or 24.0
        cumulative = 0
        for shot in shots:
            count = len(shot_frames.get(shot["index"], []))
            shot["frames"] = count
            shot["startFrame"] = cumulative
            shot["endFrame"] = cumulative + count - 1
            shot["startTime"] = cumulative / fps
            shot["endTime"] = (cumulative + count) / fps
            shot["duration"] = count / fps
            cumulative += count

    # 機器指標
    metrics_by_shot: dict[int, list[dict[str, Any]]] = {}
    if not args.skipMetrics:
        metrics_by_shot = compute_frame_metrics(shot_frames, {shot["index"]: shot for shot in shots})

    # 建立逐幀索引與聯繫表
    frame_index_rows: list[dict[str, Any]] = []
    global_frame = 0
    for shot in shots:
        index = int(shot["index"])
        files = shot_frames.get(index, [])
        rows = metrics_by_shot.get(index) or []
        if not rows:
            rows = [{"localFrame": position, "imagePath": str(path), "luminance": None, "saturation": None, "diff": None, "flags": []} for position, path in enumerate(files, start=1)]
        sheets = []
        if not args.noSheets:
            sheets = create_contact_sheets(shot, files, rows, audit_dir, max(1, args.sheetCols), max(1, args.sheetRows))
        shot["sheets"] = sheets
        fps = float(shot.get("fps") or 24.0)
        for position, path in enumerate(files):
            row = rows[position] if position < len(rows) else {}
            global_frame += 1
            local_frame = position + 1
            timestamp = float(shot.get("startTime") or 0.0) + position / fps
            sheet_info = next((sheet for sheet in sheets if sheet["startLocalFrame"] <= local_frame <= sheet["endLocalFrame"]), None)
            cell_position = None
            cell_row = None
            cell_col = None
            if sheet_info:
                cell_position = local_frame - sheet_info["startLocalFrame"]
                cell_row = cell_position // sheet_info["cols"] + 1
                cell_col = cell_position % sheet_info["cols"] + 1
            frame_index_rows.append({
                "shotIndex": index,
                "localFrame": local_frame,
                "globalFrame": global_frame,
                "timestamp": round(timestamp, 4),
                "timecode": format_time(timestamp),
                "imagePath": str(path),
                "sheetPath": sheet_info["file"] if sheet_info else None,
                "sheetCell": {"row": cell_row, "col": cell_col} if sheet_info else None,
                "luminance": row.get("luminance"),
                "saturation": row.get("saturation"),
                "diff": row.get("diff"),
                "flags": row.get("flags") or [],
            })

    # 機器旗標摘要
    notable: list[dict[str, Any]] = []
    for row in frame_index_rows:
        if row["flags"]:
            notable.append({
                "shotIndex": row["shotIndex"],
                "localFrame": row["localFrame"],
                "timestamp": row["timestamp"],
                "flags": row["flags"],
            })
    machine_flags = {
        "blackCount": sum(1 for row in frame_index_rows if "black" in row["flags"]),
        "whiteCount": sum(1 for row in frame_index_rows if "white" in row["flags"]),
        "motionSpikeCount": sum(1 for row in frame_index_rows if "motionSpike" in row["flags"]),
        "freezeRunCount": sum(1 for row in frame_index_rows if "freezeRun" in row["flags"]),
        "staticCount": sum(1 for row in frame_index_rows if "static" in row["flags"]),
        "notableFrames": notable,
    }

    # 文字與廣告用語掃描
    text_sources = collect_prompt_texts(prompt_job, args.folder)
    ad_compliance = scan_ad_terms(text_sources)
    ad_compliance["textSources"] = [{"source": item["source"], "shotIndex": item.get("shotIndex"), "text": item["text"]} for item in text_sources]

    # 參考素材對照表
    references = create_reference_sheet(prompt_job, audit_dir)

    # 音訊與可選 ASR / OCR
    audio_info = extract_audio(video_path, audit_dir, main_probe)
    if audio_info.get("hasAudio") and audio_info.get("tracks"):
        loudness = measure_loudness(video_path)
        original_audio = Path(audio_info["tracks"][0].get("original") or audio_info["tracks"][0]["file"])
        silence = detect_silence(Path(audio_info["tracks"][0]["file"]))
        wave_info = analyze_wave(original_audio)
    else:
        loudness = {"status": "no_audio"}
        silence = {"intervals": []}
        wave_info = {"status": "no_audio"}
    audio_analysis = {
        "hasAudio": bool(audio_info.get("hasAudio")),
        "loudness": loudness,
        "silence": silence,
        "wave": wave_info,
        "dialogue": extract_dialogue_from_texts(text_sources, shots),
        "soundscape": extract_soundscape(text_sources),
        "expectedSoundEvents": build_expected_sound_events(text_sources, shots),
    }
    transcript = maybe_transcribe_audio(audio_info, audit_dir, args)
    if transcript.get("status") == "completed":
        transcript_sources = [
            {"source": f"音訊@{format_time(seg['start'])}", "shotIndex": None, "text": seg["text"]}
            for seg in transcript.get("segments") or []
        ]
        audio_hits = scan_ad_terms(transcript_sources)
        ad_compliance["audioHits"] = audio_hits
    ocr_info = maybe_ocr_frames(shot_frames, audit_dir, args)

    # 台詞合理性預掃描與人臉崩潰預掃描（人臉掃描需 Tela 服務，失敗不中斷審計）
    dialogue_review = analyze_dialogue_reasonableness(audio_analysis.get("dialogue") or [])
    face_scan: dict[str, Any] = {"status": "skipped", "summary": {}, "parts": [], "suspects": []}
    if not getattr(args, "noFaceScan", False):
        try:
            face_scan = analyze_face_crash(video_path, audit_dir, args.server, main_probe)
        except Exception as error:  # noqa: BLE001
            face_scan = {"status": "failed", "error": str(error), "summary": {}, "parts": [], "suspects": []}

    limitations: list[str] = []
    limitations.append("逐幀匯出與機器指標不等於已完成語意審計；必須逐張查看所有聯繫表並回看可疑原圖。")
    if not audio_info.get("hasAudio"):
        limitations.append("來源影片沒有音訊串流。")
    else:
        limitations.append("音訊已抽取為 WAV；若未執行 --asr 或環境未安裝 faster-whisper，語音內容需人工回聽或用 ASR 補查。")
    if ocr_info.get("status") != "completed":
        limitations.append(f"OCR 未完成（{ocr_info.get('status')}：{ocr_info.get('reason') or ocr_info.get('error') or ''}）；畫面文字、字幕與 Logo 需逐幀目視核對。")
    if ad_compliance.get("hits"):
        limitations.append("廣告用語靜態掃描僅涵蓋提示詞／素材文字；仍須檢查畫面文字與語音中的絕對化用語。")
    limitations.append("人臉崩潰預掃描以 Tela /api/face-mask 的 CPU 人臉偵測為準，僅輔助定位；仍須逐鏡查看聯繫表與人臉原圖確認五官崩潰。")
    limitations.append("台詞合理性預掃描以重複短語與同句重複詞為主，仍需人工判斷是否為刻意首尾呼應或語意重複。")
    limitations.extend(warnings)

    manifest = {
        "skill": "T-telaPipeline（T-008）",
        "createdAt": datetime.now().isoformat(timespec="seconds"),
        "auditDir": str(audit_dir),
        "server": args.server,
        "jobId": job.get("id") if job else None,
        "jobStatus": job.get("status") if job else None,
        "promptSourceJobId": prompt_job.get("id") if prompt_job else None,
        "sourceJobChain": source_chain,
        "video": main_probe,
        "shots": shots,
        "sheetCount": sum(len(shot.get("sheets") or []) for shot in shots),
        "frameCount": len(frame_index_rows),
        "adCompliance": ad_compliance,
        "references": references,
        "audio": audio_info,
        "audioAnalysis": audio_analysis,
        "transcript": transcript,
        "ocr": ocr_info,
        "machineFlags": machine_flags,
        "faceScan": face_scan,
        "dialogueReview": dialogue_review,
        "warnings": warnings,
        "limitations": limitations,
    }

    (audit_dir / "auditManifest.json").write_text(json.dumps(manifest, ensure_ascii=False, indent=2), encoding="utf-8")
    (audit_dir / "frameIndex.json").write_text(json.dumps(frame_index_rows, ensure_ascii=False, indent=2), encoding="utf-8")
    (audit_dir / "complianceHits.json").write_text(json.dumps(ad_compliance, ensure_ascii=False, indent=2), encoding="utf-8")
    (audit_dir / "machineFlags.json").write_text(json.dumps(machine_flags, ensure_ascii=False, indent=2), encoding="utf-8")
    (audit_dir / "audioAnalysis.json").write_text(json.dumps(audio_analysis, ensure_ascii=False, indent=2), encoding="utf-8")
    (audit_dir / "faceScanAnalysis.json").write_text(json.dumps(face_scan, ensure_ascii=False, indent=2), encoding="utf-8")
    (audit_dir / "dialogueReviewAnalysis.json").write_text(json.dumps(dialogue_review, ensure_ascii=False, indent=2), encoding="utf-8")
    context_text = build_context_markdown(manifest, audit_dir)
    (audit_dir / "auditContext.md").write_text(context_text, encoding="utf-8")
    findings_template = build_findings_template(manifest)
    (audit_dir / "auditFindings.template.json").write_text(json.dumps(findings_template, ensure_ascii=False, indent=2), encoding="utf-8")

    print(f"[T-008] 審計目錄：{audit_dir}")
    print(f"[T-008] 影片：{video_path}（{main_probe['width']}×{main_probe['height']}，{main_probe['fps']:.2f} fps，{main_probe['frames']} 幀）")
    print(f"[T-008] 分鏡數：{len(shots)}；逐幀總數：{len(frame_index_rows)}；聯繫表：{manifest['sheetCount']}")
    print(f"[T-008] 廣告用語命中：高風險 {ad_compliance['highCount']}、中風險 {ad_compliance['mediumCount']}")
    face_summary = face_scan.get("summary") or {}
    print(f"[T-008] 人臉崩潰預掃描：{face_scan.get('status')}；有臉幀 {face_summary.get('framesWithFace', 0)}／{face_summary.get('totalFrames', 0)}；可疑 {face_summary.get('suspectCount', 0)} 項")
    print(f"[T-008] 台詞合理性預掃描：{dialogue_review.get('dialogueCount', 0)} 句；重複短語 {len(dialogue_review.get('duplicatePhrases') or [])} 組；同句重複 {len(dialogue_review.get('inLineRepeats') or [])} 句")
    print(f"[T-008] 上下文：{audit_dir / 'auditContext.md'}")
    if warnings:
        for warning in warnings:
            print(f"[warn] {warning}")
    return 0


if __name__ == "__main__":
    try:
        raise SystemExit(main())
    except Exception as exc:
        print(f"[error] {exc}", file=sys.stderr)
        raise SystemExit(1)
