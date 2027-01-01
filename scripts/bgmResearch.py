#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""T-009 熱門 BGM 網上調研與選用 Gate（繁體中文註釋）

功能：
- prepare：讀 T-009\\bgmBrief.json（逐鏡分段、mood、BPM、對白提示、建議查詢），自動偵測所有 R-* 目錄（R-001／R-002…）的原視頻／原音軌參考（如 R-002\\source\\source.mp4、R-002\\rea\\stems\\original.wav、R-002\\rea\\video\\sound.md），
  產出 bgmResearch.json 調研模板（status=pending）。
- research：驗證 bgmResearch.json 已完成網上搜尋熱門 BGM、記錄來源證據、參考原視頻（如有）並選定每段用哪個 BGM／合成路線；輸出 bgmResearch.md。
- previews：驗證 ≥4 個「完整 BGM MP3」候選試聽檔（實際存在、MP3 音訊、長度足夠、不是重複檔），寫 bgmPreviewManifest.json，status → awaiting_approval；之後必須把全部 ≥4 個 MP3 發給用戶試聽。
- approve：在用戶明確回覆選定哪個（或通過哪些）之後記錄 userApproval（approvedCandidateIds／approvedAt／userReply），status → approved；未經此步 bgmCompose.py 一律拒絕。
  未通過驗證（exit 2）不得進入 bgmCompose.py 合成。

硬性規則（用戶 2026-12-24 指定）：
- BGM 必須先上網調研熱門且符合本片的候選（≥2 條實際查詢、≥4 個候選，逐條記 heatEvidence／sourceUrl／checkedAt／heatVerified／licenseStatus／fitReason），不可憑空寫「熱門」。
- 有原視頻可作參考：若偵測到原視頻／原音軌，必須檢視並記錄 observations（情緒／節奏／BGM 風格／聲音設計）與 howUsed（如何影響選曲與合成；只作風格參考，不得未經授權直接抄用音軌）。
- 調研完成後必須為每個候選準備「完整 BGM MP3」（非短切片；長度至少等於影片長度，≥4 個且檔案內容不可重複），用 present_files 把全部 ≥4 個 MP3 發給用戶選擇；**用戶明確回覆選定／通過後**才可記錄 approve 並進行合成／混音。
- selection.decisions 必須覆蓋 bgmBrief.json 全部 segments；每項指定 candidateId、composeRoute（text_to_music／synthBgm／licensed-audio）、styleBrief、promptStyleEn、whyChosen，選用 licensed-audio 必須 licenseCleared=true。
- bgmCompose.py 會強制讀取並驗證本檔，且必須已 status=approved＋userApproval.approved=true；未 PASS 不可產生配樂總綱。
"""

from __future__ import annotations

import argparse
import hashlib
import json
import re
import shutil
import subprocess
import sys
from datetime import datetime
from pathlib import Path
from typing import Any

RESEARCH_SCHEMA = "t9-bgm-research-v1"
MIN_QUERIES = 2
MIN_BGM_CANDIDATES = 4
MIN_PREVIEW_SECONDS = 8.0
COMPOSE_ROUTES = ("text_to_music", "synthBgm", "licensed-audio")
ALLOWED_STATUSES = ("decided", "awaiting_approval", "approved")


def configure_utf8() -> None:
    for stream in (sys.stdout, sys.stderr):
        reconfigure = getattr(stream, "reconfigure", None)
        if callable(reconfigure):
            try:
                reconfigure(encoding="utf-8", errors="replace")
            except (LookupError, OSError):
                pass


def load_json(path: Path) -> dict[str, Any]:
    return json.loads(path.read_text(encoding="utf-8-sig"))


def write_json(path: Path, data: Any) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(data, ensure_ascii=False, indent=2), encoding="utf-8")


def clean_text(value: Any) -> str:
    return str(value or "").strip()


def is_http_url(value: str) -> bool:
    return bool(re.match(r"^https?://\S+", clean_text(value), re.I))


def resolve_brief_path(folder: Path | None, brief: Path | None) -> Path | None:
    if brief:
        return brief.resolve()
    if folder:
        candidate = folder.resolve() / "T-009" / "bgmBrief.json"
        if candidate.exists():
            return candidate
    return None


def probe_media(path: Path | None) -> dict[str, Any]:
    info: dict[str, Any] = {"durationSec": None, "hasAudio": None}
    if not path or not path.exists():
        return info
    if not shutil.which("ffprobe"):
        return info
    try:
        proc = subprocess.run(
            ["ffprobe", "-v", "error", "-show_entries", "format=duration:stream=codec_type", "-of", "json", str(path)],
            capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=30,
        )
        if proc.returncode != 0:
            return info
        payload = json.loads(proc.stdout or "{}")
        dur = ((payload.get("format") or {}).get("duration"))
        if dur not in (None, ""):
            info["durationSec"] = round(float(dur), 3)
        streams = payload.get("streams") or []
        info["hasAudio"] = any(str(s.get("codec_type") or "").lower() == "audio" for s in streams)
    except Exception:
        pass
    return info


def probe_audio(path: Path) -> dict[str, Any]:
    """用 ffprobe 檢查是否 MP3 且為可播放音訊；回傳 format/duration/streams。"""
    info: dict[str, Any] = {"durationSec": None, "formatName": "", "hasAudio": False, "codec": ""}
    if not path or not path.exists() or not path.is_file():
        return info
    if not shutil.which("ffprobe"):
        return info
    try:
        proc = subprocess.run(
            ["ffprobe", "-v", "error", "-show_entries", "format=duration,format_name:stream=codec_type,codec_name", "-of", "json", str(path)],
            capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=30,
        )
        if proc.returncode != 0:
            return info
        payload = json.loads(proc.stdout or "{}")
        fmt = payload.get("format") or {}
        info["formatName"] = str(fmt.get("format_name") or "")
        dur = fmt.get("duration")
        if dur not in (None, ""):
            info["durationSec"] = round(float(dur), 3)
        streams = payload.get("streams") or []
        audio = next((s for s in streams if str(s.get("codec_type") or "").lower() == "audio"), None)
        info["hasAudio"] = audio is not None
        if audio:
            info["codec"] = str(audio.get("codec_name") or "")
    except Exception:
        pass
    return info


def file_sha256(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as fh:
        for chunk in iter(lambda: fh.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


def resolve_preview_path(audit_dir: Path | None, preview_mp3: str) -> Path | None:
    raw = clean_text(preview_mp3)
    if not raw:
        return None
    p = Path(raw)
    if not p.is_absolute() and audit_dir is not None:
        p = audit_dir / p
    return p.resolve()


def validate_previews(research: dict[str, Any], audit_dir: Path | None, brief: dict[str, Any] | None = None) -> tuple[list[str], list[str], dict[str, Any]]:
    """驗證 ≥4 個完整 BGM MP3 候選檔：存在、MP3 音訊、長度足夠、內容不重複。"""
    errors: list[str] = []
    warnings: list[str] = []
    files: list[dict[str, Any]] = []
    candidates = research.get("candidates") or []
    if len(candidates) < MIN_BGM_CANDIDATES:
        errors.append(f"完整 BGM MP3 候選至少要有 {MIN_BGM_CANDIDATES} 個（目前 {len(candidates)} 個）")
    video_duration = 0.0
    video = (brief or {}).get("video") or research.get("video") or {}
    try:
        video_duration = float(video.get("duration") or video.get("durationSec") or 0.0)
    except (TypeError, ValueError):
        video_duration = 0.0
    required_duration = max(MIN_PREVIEW_SECONDS, video_duration) if video_duration > 0 else MIN_PREVIEW_SECONDS
    seen_hashes: dict[str, str] = {}
    for i, cand in enumerate(candidates):
        if not isinstance(cand, dict):
            continue
        cid = clean_text(cand.get("id")) or f"B{i + 1}"
        preview = clean_text(cand.get("previewMp3") or cand.get("previewFile"))
        if not preview:
            errors.append(f"candidates[{cid}] 缺少 previewMp3：請為每個候選準備完整 BGM MP3（例如 bgm\\previews\\{cid}_<名稱>.mp3）")
            continue
        path = resolve_preview_path(audit_dir, preview)
        if not path or not path.exists() or not path.is_file():
            errors.append(f"candidates[{cid}] 的 previewMp3 找不到檔案：{preview}（相對路徑以 T-009 目錄為準）")
            continue
        if path.suffix.lower() != ".mp3":
            errors.append(f"candidates[{cid}] 的 previewMp3 必須是 .mp3 檔案：{path.name}")
        probe = probe_audio(path)
        if not probe.get("hasAudio"):
            errors.append(f"candidates[{cid}] 的 previewMp3 不是有效音訊檔：{path.name}")
            continue
        if "mp3" not in str(probe.get("formatName") or "").lower():
            errors.append(f"candidates[{cid}] 的 previewMp3 實際格式不是 MP3（format={probe.get('formatName') or '未知'}）：{path.name}")
        duration = probe.get("durationSec")
        if duration is None:
            errors.append(f"candidates[{cid}] 的 previewMp3 無法讀取時長：{path.name}")
        elif duration < required_duration - 0.05:
            errors.append(f"candidates[{cid}] 的 BGM MP3 長度 {duration:.2f}s 不足（需 ≥ {required_duration:.2f}s＝影片長度且至少 {MIN_PREVIEW_SECONDS:.0f}s）；請提供完整 BGM，不可用短切片")
        sha = file_sha256(path)
        if sha in seen_hashes:
            errors.append(f"candidates[{cid}] 與 {seen_hashes[sha]} 的 BGM MP3 內容完全相同（相同 sha256），不可用同一檔案充當多個候選")
        else:
            seen_hashes[sha] = cid
        try:
            rel = str(path.relative_to(audit_dir.resolve())) if audit_dir else str(path)
        except ValueError:
            rel = str(path)
        files.append({
            "candidateId": cid,
            "title": clean_text(cand.get("title")),
            "artist": clean_text(cand.get("artist")),
            "previewNote": clean_text(cand.get("previewNote")),
            "path": str(path),
            "relativePath": rel,
            "durationSec": duration,
            "bytes": path.stat().st_size,
            "sha256": sha,
            "codec": probe.get("codec") or "",
        })
    unique_ok = len({f["sha256"] for f in files})
    if len(files) < MIN_BGM_CANDIDATES:
        errors.append(f"有效且互不重複的完整 BGM MP3 候選只有 {len(files)} 個（至少需要 {MIN_BGM_CANDIDATES} 個）")
    elif unique_ok < MIN_BGM_CANDIDATES:
        errors.append(f"有效且互不重複的完整 BGM MP3 候選只有 {unique_ok} 個（至少需要 {MIN_BGM_CANDIDATES} 個）")
    manifest = {
        "verifiedAt": datetime.now().isoformat(timespec="seconds"),
        "videoDurationSec": round(video_duration, 3),
        "requiredDurationSec": round(required_duration, 3),
        "minCandidates": MIN_BGM_CANDIDATES,
        "uniqueCount": unique_ok,
        "files": files,
    }
    return errors, warnings, manifest


def detect_reference(folder: Path | None, explicit_video: str = "") -> dict[str, Any]:
    """尋找所有 R-* 目錄（R-001／R-002…）的原視頻／原音軌與已拆解的聲音資料；存在時作為 BGM 調研參考。"""
    ref: dict[str, Any] = {
        "available": False,
        "videoPath": "",
        "audioStemPath": "",
        "analysisDocs": [],
        "durationSec": None,
        "hasAudio": None,
        "reviewed": False,
        "observations": "",
        "howUsed": "",
    }
    if explicit_video:
        p = Path(explicit_video)
        if p.exists():
            ref["videoPath"] = str(p.resolve())
    if folder and folder.exists():
        base = folder.resolve()
        r_dirs = sorted(
            [d for d in base.iterdir() if d.is_dir() and re.fullmatch(r"R-\d+", d.name, re.I)],
            key=lambda d: int(d.name.split("-", 1)[1]),
        )
        if not ref["videoPath"]:
            video_candidates: list[Path] = []
            # 先掃所有 R-* 目錄（不假定原片一定在 R-001），按 R 編號順序取第一個有片者
            for rdir in r_dirs:
                for pattern in ("source/source.mp4", "source/*.mp4", "source/*.mov", "source/*.mkv"):
                    video_candidates.extend(sorted(rdir.glob(pattern)))
            # 舊項目／非標準放置 fallback
            if not video_candidates:
                for pattern in (
                    "reference/*.mp4",
                    "reference/*.mov",
                    "reference/*.mkv",
                    "source/*.mp4",
                ):
                    video_candidates.extend(sorted(base.glob(pattern)))
            video_candidates = [p for p in video_candidates if p.is_file()]
            if video_candidates:
                ref["videoPath"] = str(video_candidates[0].resolve())
        if not ref["audioStemPath"]:
            for rdir in r_dirs:
                stem = rdir / "rea" / "stems" / "original.wav"
                if stem.exists():
                    ref["audioStemPath"] = str(stem.resolve())
                    break
        if not ref["audioStemPath"]:
            stem = base / "R-001" / "rea" / "stems" / "original.wav"
            if stem.exists():
                ref["audioStemPath"] = str(stem.resolve())
        docs: list[str] = []
        for rdir in r_dirs:
            for rel in (
                "rea/video/sound.md",
                "rea/video/rhythm.md",
                "rea/VIDEO.md",
                "teardown.md",
                "source/metadata.json",
            ):
                p = rdir / rel
                if p.exists():
                    sp = str(p.resolve())
                    if sp not in docs:
                        docs.append(sp)
        if not docs:
            # 舊項目沒有 R-* 目錄時 fallback R-001 路徑
            for rel in (
                "R-001/rea/video/sound.md",
                "R-001/rea/video/rhythm.md",
                "R-001/rea/VIDEO.md",
                "R-001/teardown.md",
                "R-001/source/metadata.json",
            ):
                p = base / rel
                if p.exists():
                    sp = str(p.resolve())
                    if sp not in docs:
                        docs.append(sp)
        ref["analysisDocs"] = docs
    probe_target = Path(ref["videoPath"]) if ref["videoPath"] else (Path(ref["audioStemPath"]) if ref["audioStemPath"] else None)
    if probe_target:
        probe = probe_media(probe_target)
        ref["durationSec"] = probe.get("durationSec")
        ref["hasAudio"] = probe.get("hasAudio")
        ref["available"] = True
    return ref


def unique_list(items: list[str]) -> list[str]:
    seen: set[str] = set()
    out: list[str] = []
    for item in items:
        key = item.strip()
        if not key or key in seen:
            continue
        seen.add(key)
        out.append(key)
    return out


def collect_segments(brief: dict[str, Any]) -> list[dict[str, Any]]:
    segments: list[dict[str, Any]] = []
    for i, seg in enumerate(brief.get("segments") or []):
        if not isinstance(seg, dict):
            continue
        segments.append({
            "segmentId": clean_text(seg.get("id")) or f"SEG-{i + 1:02d}",
            "start": seg.get("start", 0),
            "end": seg.get("end", 0),
            "duration": seg.get("duration", 0),
            "mood": clean_text(seg.get("mood")),
            "dialogueHint": clean_text(seg.get("dialogueHint")),
            "searchQueries": [clean_text(q) for q in (seg.get("searchQueries") or []) if clean_text(q)],
        })
    return segments


def build_template(brief: dict[str, Any], folder: Path | None = None, explicit_reference: str = "") -> dict[str, Any]:
    segments = collect_segments(brief)
    suggested: list[str] = []
    for seg in segments:
        suggested.extend(seg["searchQueries"])
    fallback_mood = next((s["mood"] for s in segments if s["mood"]), "本片情緒")
    suggested.extend([
        f"抖音 熱門 BGM {fallback_mood} 卡點 2026",
        f"汽水音樂 熱歌榜 {fallback_mood} BGM 2026",
        f"抖音 短劇 廣告 {fallback_mood} 熱門 BGM",
    ])
    suggested = unique_list(suggested)[:14]
    reference = detect_reference(folder, explicit_reference)
    video_info = brief.get("video") or {}
    topic = clean_text(brief.get("theme")) or clean_text(brief.get("topic"))
    if not topic and folder:
        topic = folder.resolve().name
    return {
        "schemaVersion": RESEARCH_SCHEMA,
        "status": "pending",
        "createdAt": datetime.now().isoformat(timespec="seconds"),
        "checkedAt": "",
        "searchTool": "",
        "topic": topic,
        "video": {
            "path": clean_text(video_info.get("path")),
            "durationSec": video_info.get("duration"),
        },
        "reference": reference,
        "segments": segments,
        "queries": [],
        "suggestedQueries": suggested,
        "candidates": [
            {
                "id": f"B{i}",
                "title": "",
                "artist": "",
                "platform": "",
                "bpm": "",
                "mood": "",
                "heatEvidence": "",
                "sourceTitle": "",
                "sourceUrl": "",
                "checkedAt": "",
                "heatVerified": False,
                "fitReason": "",
                "licenseStatus": "",
                "licenseCleared": False,
                "previewMp3": "",
                "previewNote": "",
                "localAudioFile": "",
                "libraryReplacement": {},
            }
            for i in range(1, MIN_BGM_CANDIDATES + 1)
        ],
        "previews": {
            "verifiedAt": "",
            "files": [],
        },
        "userApproval": {
            "approved": False,
            "approvedCandidateIds": [],
            "approvedAt": "",
            "userReply": "",
        },
        "selection": {
            "decisions": [
                {
                    "segmentIds": ["ALL"],
                    "candidateId": "",
                    "composeRoute": "text_to_music",
                    "targetBpm": None,
                    "styleBrief": "",
                    "promptStyleEn": "",
                    "whyChosen": "",
                }
            ],
            "decisionRationale": "",
            "rejectedNotes": "",
        },
    }


def ensure_template(audit_dir: Path, folder: Path | None, brief: dict[str, Any], explicit_reference: str = "", overwrite: bool = False) -> tuple[Path, bool]:
    path = audit_dir / "bgmResearch.json"
    if path.exists() and not overwrite:
        return path, False
    write_json(path, build_template(brief, folder, explicit_reference))
    return path, True


def validate_research(
    research: dict[str, Any],
    brief: dict[str, Any] | None = None,
    audit_dir: Path | None = None,
    require_previews: bool = False,
    require_approval: bool = False,
) -> tuple[list[str], list[str], dict[str, Any]]:
    """驗證 bgmResearch.json；回傳 (errors, warnings, normalized)。

    require_previews=True 時檢查 ≥4 個完整 BGM MP3 候選檔；
    require_approval=True（bgmCompose 強制）時額外要求 status=approved、userApproval.approved=true、
    approvedCandidateIds 涵蓋全部 decisions 的 candidateId。
    """
    errors: list[str] = []
    warnings: list[str] = []

    if not isinstance(research, dict):
        return ["bgmResearch.json 必須是 JSON 物件"], warnings, {}

    status = clean_text(research.get("status")).lower()
    if status not in ALLOWED_STATUSES:
        errors.append("BGM 調研 status 必須為 'decided'（完成網上調研）／'awaiting_approval'（已驗證 ≥4 個 MP3 候選待用戶試聽）／'approved'（用戶已選定）；請先完成調研並把 status 改 decided")

    # 實際查詢
    raw_queries = research.get("queries")
    if isinstance(raw_queries, str):
        queries = [q.strip() for q in re.split(r"[\n;；]+", raw_queries) if q.strip()]
    elif isinstance(raw_queries, list):
        queries = [clean_text(q) for q in raw_queries if clean_text(q)]
    else:
        queries = []
    if len(queries) < MIN_QUERIES:
        errors.append(f"queries 必須記錄至少 {MIN_QUERIES} 條實際搜尋過的查詢（目前 {len(queries)} 條）；不得只寫建議查詢")

    top_checked = clean_text(research.get("checkedAt"))
    any_checked = bool(top_checked)

    # 原視頻參考（如有）
    ref_raw = research.get("reference") if isinstance(research.get("reference"), dict) else {}
    ref = {
        "available": bool(ref_raw.get("available")),
        "videoPath": clean_text(ref_raw.get("videoPath")),
        "audioStemPath": clean_text(ref_raw.get("audioStemPath")),
        "analysisDocs": [clean_text(x) for x in (ref_raw.get("analysisDocs") or []) if clean_text(x)],
        "durationSec": ref_raw.get("durationSec"),
        "hasAudio": ref_raw.get("hasAudio"),
        "reviewed": bool(ref_raw.get("reviewed")),
        "observations": clean_text(ref_raw.get("observations")),
        "howUsed": clean_text(ref_raw.get("howUsed")),
    }
    if ref["available"]:
        if not ref["reviewed"]:
            errors.append("偵測到原視頻／原音軌參考（reference.available=true），必須檢視並把 reference.reviewed 設為 true")
        if len(ref["observations"]) < 12:
            errors.append("reference.observations 不可為空：請記錄原視頻／原音軌的 BGM 情緒、節奏／BPM、樂器、聲音設計或卡點觀察（至少 12 字）")
        if len(ref["howUsed"]) < 8:
            errors.append("reference.howUsed 不可為空：請說明原視頻參考如何影響選曲與合成（例如沿用節奏感但重新編排；不得未經授權直接抄用音軌）")

    # 候選
    cand_raw = research.get("candidates")
    if not isinstance(cand_raw, list):
        cand_raw = []
    if len(cand_raw) < MIN_BGM_CANDIDATES:
        errors.append(f"candidates 至少要有 {MIN_BGM_CANDIDATES} 個上網搜到的熱門 BGM 候選（目前 {len(cand_raw)} 個）")
    candidates: list[dict[str, Any]] = []
    by_id: dict[str, dict[str, Any]] = {}
    seen_title_artist: dict[str, str] = {}
    for i, item in enumerate(cand_raw):
        if not isinstance(item, dict):
            errors.append(f"candidates[{i + 1}] 必須是物件")
            continue
        cid = clean_text(item.get("id")) or f"B{i + 1}"
        if cid in by_id:
            errors.append(f"candidates id 重複：{cid}")
        title = clean_text(item.get("title"))
        artist = clean_text(item.get("artist"))
        platform = clean_text(item.get("platform"))
        bpm_raw = item.get("bpm")
        bpm = clean_text(bpm_raw)
        mood = clean_text(item.get("mood"))
        heat_evidence = clean_text(item.get("heatEvidence") or item.get("evidence"))
        source_title = clean_text(item.get("sourceTitle"))
        source_url = clean_text(item.get("sourceUrl") or item.get("url"))
        checked_at = clean_text(item.get("checkedAt")) or top_checked
        why_fit = clean_text(item.get("fitReason") or item.get("whyRelevant"))
        license_status = clean_text(item.get("licenseStatus") or item.get("license"))
        license_cleared = bool(item.get("licenseCleared"))
        heat_verified = bool(item.get("heatVerified"))
        preview_mp3 = clean_text(item.get("previewMp3") or item.get("previewFile"))
        preview_note = clean_text(item.get("previewNote"))
        if not title:
            errors.append(f"candidates[{cid}] 缺少 title（曲名）")
        if not artist:
            errors.append(f"candidates[{cid}] 缺少 artist（藝人／音樂來源）")
        if not platform:
            errors.append(f"candidates[{cid}] 缺少 platform（抖音／汽水音樂／Spotify／YouTube 等）")
        if not bpm:
            errors.append(f"candidates[{cid}] 缺少 bpm（歌曲或風格 BPM）")
        if not mood:
            errors.append(f"candidates[{cid}] 缺少 mood（情緒／風格關鍵詞）")
        if not heat_evidence:
            errors.append(f"candidates[{cid}] 缺少 heatEvidence（榜單排名／使用量／播放量／按讚等熱度證據）")
        if not source_title:
            errors.append(f"candidates[{cid}] 缺少 sourceTitle（來源標題）")
        if not source_url:
            errors.append(f"candidates[{cid}] 缺少 sourceUrl（實際搜尋結果連結）")
        elif not is_http_url(source_url):
            errors.append(f"candidates[{cid}] sourceUrl 不是有效 http(s) 連結：{source_url}")
        if not checked_at:
            errors.append(f"candidates[{cid}] 缺少 checkedAt（查證日期 YYYY-MM-DD）")
        else:
            any_checked = True
        if not why_fit:
            errors.append(f"candidates[{cid}] 缺少 fitReason（為何符合本片劇情／情緒／節奏）")
        if not license_status:
            errors.append(f"candidates[{cid}] 缺少 licenseStatus（商用授權狀態／是否只可作風格參考）")
        if title and artist:
            key = f"{title.casefold()}|{artist.casefold()}"
            if key in seen_title_artist:
                errors.append(f"candidates 重複：同一曲目「{title}／{artist}」見於 {seen_title_artist[key]} 與 {cid}")
            seen_title_artist[key] = cid
        local_audio = clean_text(item.get("localAudioFile"))
        library_replacement = item.get("libraryReplacement") if isinstance(item.get("libraryReplacement"), dict) else {}
        normalized_cand = {
            "id": cid, "title": title, "artist": artist, "platform": platform, "bpm": bpm, "mood": mood,
            "heatEvidence": heat_evidence, "sourceTitle": source_title, "sourceUrl": source_url,
            "checkedAt": checked_at, "heatVerified": heat_verified, "fitReason": why_fit,
            "licenseStatus": license_status, "licenseCleared": license_cleared,
            "previewMp3": preview_mp3, "previewNote": preview_note,
            "localAudioFile": local_audio, "libraryReplacement": library_replacement,
        }
        candidates.append(normalized_cand)
        by_id[cid] = normalized_cand

    if not top_checked and not any_checked:
        errors.append("checkedAt 不可為空：請填上實際查證日期（YYYY-MM-DD）")
    if not top_checked and any_checked:
        top_checked = next((c["checkedAt"] for c in candidates if c.get("checkedAt")), "")

    # 段落清單（以 bgmBrief 為準）
    brief_segments = collect_segments(brief or {}) or collect_segments({"segments": research.get("segments") or []})
    segment_ids = [s["segmentId"] for s in brief_segments]
    valid_ids = set(segment_ids)

    # 選用決定
    sel_raw = research.get("selection") if isinstance(research.get("selection"), dict) else {}
    decisions_raw = sel_raw.get("decisions")
    if not isinstance(decisions_raw, list):
        decisions_raw = []
    if not decisions_raw:
        errors.append("selection.decisions 不可為空：至少 1 項選用決定，指定用哪個 BGM 候選／合成路線")
    decisions: list[dict[str, Any]] = []
    covered: dict[str, int] = {}
    for idx, item in enumerate(decisions_raw):
        if not isinstance(item, dict):
            errors.append(f"selection.decisions[{idx + 1}] 必須是物件")
            continue
        raw_ids = item.get("segmentIds", item.get("segments"))
        if isinstance(raw_ids, str):
            raw_ids_list = [x.strip() for x in re.split(r"[,，、\s]+", raw_ids) if x.strip()]
        elif isinstance(raw_ids, list):
            raw_ids_list = [clean_text(x) for x in raw_ids if clean_text(x)]
        else:
            raw_ids_list = []
        if any(x.upper() == "ALL" for x in raw_ids_list):
            seg_ids = list(segment_ids)
        else:
            seg_ids = raw_ids_list
        if not seg_ids:
            errors.append(f"selection.decisions[{idx + 1}].segmentIds 不可為空（可填 ['ALL'] 或段落 ID 清單）")
        if valid_ids:
            for sid in seg_ids:
                if sid not in valid_ids:
                    errors.append(f"selection.decisions[{idx + 1}] 指向不存在的段落：{sid}")
                elif sid in covered:
                    errors.append(f"段落 {sid} 被多項 selection.decisions 重複覆蓋（decisions[{covered[sid]}] 與 [{idx + 1}]）")
                else:
                    covered[sid] = idx + 1
        cid = clean_text(item.get("candidateId"))
        candidate = by_id.get(cid)
        if not cid:
            errors.append(f"selection.decisions[{idx + 1}] 缺少 candidateId（從 candidates 選定用哪個 BGM／風格）")
        elif not candidate:
            errors.append(f"selection.decisions[{idx + 1}] 指向不存在的 candidateId：{cid}")
        route = clean_text(item.get("composeRoute"))
        if route not in COMPOSE_ROUTES:
            errors.append(f"selection.decisions[{idx + 1}].composeRoute 必須為 {' / '.join(COMPOSE_ROUTES)} 之一（目前：{route or '空'}）")
        style_brief = clean_text(item.get("styleBrief"))
        prompt_style_en = clean_text(item.get("promptStyleEn"))
        why_chosen = clean_text(item.get("whyChosen"))
        if len(style_brief) < 6:
            errors.append(f"selection.decisions[{idx + 1}] 缺少 styleBrief（如何把選定 BGM 的 BPM／樂器／能量／結構轉成此段配樂，至少 6 字）")
        if len(prompt_style_en) < 6:
            errors.append(f"selection.decisions[{idx + 1}] 缺少 promptStyleEn（給 AI 音樂提示詞的英文風格方向，至少 6 字）")
        if candidate:
            for name_field, name_label in (("title", "曲名"), ("artist", "藝人名")):
                blocked = clean_text(candidate.get(name_field)).casefold()
                if len(blocked) >= 2 and blocked in prompt_style_en.casefold():
                    errors.append(f"selection.decisions[{idx + 1}].promptStyleEn 不可寫入真實{name_label}「{candidate.get(name_field)}」；AI 配樂提示詞絕對去版權化，只可寫風格／節奏／樂器／情緒描述")
        if len(why_chosen) < 6:
            errors.append(f"selection.decisions[{idx + 1}] 缺少 whyChosen（為何選它符合本片此段）")
        target_bpm = item.get("targetBpm")
        norm_bpm: int | None = None
        if target_bpm not in (None, ""):
            try:
                norm_bpm = int(round(float(target_bpm)))
                if not (40 <= norm_bpm <= 220):
                    errors.append(f"selection.decisions[{idx + 1}].targetBpm 需在 40–220（目前 {target_bpm}）")
            except (TypeError, ValueError):
                errors.append(f"selection.decisions[{idx + 1}].targetBpm 必須是數字（目前 {target_bpm!r}）")
        local_audio = clean_text(item.get("localAudioFile") or (candidate or {}).get("localAudioFile"))
        if route == "licensed-audio" and candidate:
            if not candidate.get("licenseCleared"):
                errors.append(f"selection.decisions[{idx + 1}] 選用 licensed-audio，但候選 {cid} 的 licenseCleared 不是 true；未確認商用授權不可直接混入，請改用 text_to_music／synthBgm 依其風格重新合成，或先取得授權")
            if not candidate.get("licenseStatus"):
                errors.append(f"selection.decisions[{idx + 1}] 選用 licensed-audio，但候選 {cid} 缺少 licenseStatus")
            if local_audio:
                lp = Path(local_audio)
                if not lp.is_absolute() and audit_dir is not None:
                    lp = audit_dir / lp
                if not lp.exists():
                    errors.append(f"selection.decisions[{idx + 1}] 的素材庫替換音檔不存在：{local_audio}（相對路徑以 T-009 為準）")
        if candidate and isinstance(candidate.get("libraryReplacement"), dict) and candidate.get("libraryReplacement"):
            if route != "licensed-audio":
                errors.append(f"selection.decisions[{idx + 1}] 選用素材庫替換曲（{candidate['libraryReplacement'].get('replacementId') or 'L?'}），composeRoute 必須改為 licensed-audio")
        decisions.append({
            "segmentIds": seg_ids,
            "candidateId": cid,
            "composeRoute": route,
            "targetBpm": norm_bpm,
            "styleBrief": style_brief,
            "promptStyleEn": prompt_style_en,
            "whyChosen": why_chosen,
            "libraryReplacementId": clean_text(item.get("libraryReplacementId")),
            "localAudioFile": local_audio,
            "candidate": candidate or {},
        })
    missing = [sid for sid in segment_ids if sid not in covered]
    if valid_ids and missing:
        errors.append(f"selection.decisions 未覆蓋以下段落：{', '.join(missing)}；請為每段指定候選與合成路線（或用 ['ALL'] 統一選用）")

    rationale = clean_text(sel_raw.get("decisionRationale"))
    if not rationale:
        errors.append("selection.decisionRationale 不可為空：請寫明為何選這些 BGM 候選與合成路線（如何符合本片＋熱門），以及否決了什麼")
    rejected_notes = clean_text(sel_raw.get("rejectedNotes"))

    selected_candidates = [d["candidate"] for d in decisions if d.get("candidate")]
    if selected_candidates and not any(c.get("heatVerified") for c in selected_candidates):
        warnings.append("所選 BGM 候選全部 heatVerified=false（未看到可驗證熱度數字）；請確認有實際搜尋證據，不要標成已驗證熱度")
    if ref["available"] and ref["reviewed"] and ref["observations"] and ref["howUsed"]:
        pass
    elif ref["available"]:
        pass  # errors already recorded above

    normalized = {
        "schemaVersion": clean_text(research.get("schemaVersion")) or RESEARCH_SCHEMA,
        "status": status or "pending",
        "checkedAt": top_checked,
        "searchTool": clean_text(research.get("searchTool")),
        "topic": clean_text(research.get("topic")),
        "video": research.get("video") or {},
        "reference": ref,
        "segments": brief_segments,
        "queries": queries,
        "candidates": candidates,
        "previews": research.get("previews") if isinstance(research.get("previews"), dict) else {},
        "userApproval": {},
        "selection": {
            "decisions": decisions,
            "decisionRationale": rationale,
            "rejectedNotes": rejected_notes,
        },
        "selectedCandidates": selected_candidates,
    }

    # 完整 BGM MP3 候選試聽檔（≥4 個）
    need_previews = require_previews or require_approval or status in ("awaiting_approval", "approved")
    if need_previews:
        preview_errors, preview_warnings, preview_manifest = validate_previews(normalized, audit_dir, brief)
        errors.extend(preview_errors)
        warnings.extend(preview_warnings)
        if not preview_errors:
            normalized["previews"] = preview_manifest

    # 用戶明確批准（選定哪個候選）——bgmCompose 強制
    approval_raw = research.get("userApproval") if isinstance(research.get("userApproval"), dict) else {}
    approved_raw = approval_raw.get("approvedCandidateIds")
    if isinstance(approved_raw, str):
        approved_ids = [x.strip() for x in re.split(r"[,，、\s]+", approved_raw) if x.strip()]
    elif isinstance(approved_raw, list):
        approved_ids = [clean_text(x) for x in approved_raw if clean_text(x)]
    else:
        approved_ids = []
    approved_ids = unique_list(approved_ids)
    user_reply = clean_text(approval_raw.get("userReply"))
    approved_at = clean_text(approval_raw.get("approvedAt"))
    approved_flag = bool(approval_raw.get("approved"))
    normalized["userApproval"] = {
        "approved": approved_flag,
        "approvedCandidateIds": approved_ids,
        "approvedAt": approved_at,
        "userReply": user_reply,
    }
    need_approval = require_approval or status == "approved"
    if need_approval:
        if status != "approved":
            errors.append("BGM 尚未批准（status 必須為 'approved'）：2027-01-01 新流程唔使等用戶試聽——代理自己揀 B# 後執行 bgmResearch.py --stage approve --choice <候選ID> --userReply \"<代理決定（2027-01-01 新流程：用戶要求超分後全自動，唔停試聽）>\"（needsFallback 先 bgmLibrary.py apply-choice／apply-ai → previews → approve）")
        if not approved_flag:
            errors.append("userApproval.approved 必須為 true：未收到用戶明確批准前不可合成")
        if not approved_ids:
            errors.append("userApproval.approvedCandidateIds 不可為空：請記錄用戶選定的候選 ID（例如 [\"B2\"]）")
        for aid in approved_ids:
            if aid not in by_id:
                errors.append(f"userApproval.approvedCandidateIds 指向不存在的候選：{aid}")
        if len(user_reply) < 2:
            errors.append("userApproval.userReply 不可為空：請保留用戶明確選擇／通過的原文（至少 2 字）")
        if not approved_at:
            errors.append("userApproval.approvedAt 不可為空：請記錄用戶批准時間")
        if approved_ids:
            unapproved = sorted({d["candidateId"] for d in decisions if d.get("candidateId") and d["candidateId"] not in approved_ids})
            if unapproved:
                errors.append(f"selection.decisions 仍選用未獲用戶批准的候選：{', '.join(unapproved)}；已批准：{', '.join(approved_ids)}。請把 decisions 改成用戶選定的候選後重跑 --stage approve")
    return errors, warnings, normalized


def build_markdown(research: dict[str, Any], errors: list[str], warnings: list[str]) -> str:
    lines: list[str] = ["# T-009 熱門 BGM 網上調研與選用紀錄", ""]
    lines.append(f"- 主題：{research.get('topic') or '—'}")
    lines.append(f"- 狀態：{research.get('status') or '—'}")
    lines.append(f"- 查證日期：{research.get('checkedAt') or '—'}")
    lines.append(f"- 搜尋工具：{research.get('searchTool') or '—'}")
    lines.append(f"- QA：{'PASS' if not errors else 'FAIL'}")
    lines.append("")
    ref = research.get("reference") or {}
    lines.append("## 原視頻／原音軌參考")
    lines.append("")
    if ref.get("available"):
        lines.append(f"- 原視頻：`{ref.get('videoPath') or '—'}`")
        if ref.get("audioStemPath"):
            lines.append(f"- 原音軌：`{ref.get('audioStemPath')}`")
        if ref.get("analysisDocs"):
            lines.append("- 分析文件：" + "、".join(f"`{p}`" for p in ref["analysisDocs"]))
        lines.append(f"- 已檢視：{'是' if ref.get('reviewed') else '否'}")
        lines.append(f"- 觀察（情緒／節奏／BGM 風格／聲音設計）：{ref.get('observations') or '—'}")
        lines.append(f"- 如何用於選曲與合成：{ref.get('howUsed') or '—'}")
    else:
        lines.append("- 未偵測到原視頻／原音軌，本次不強制使用原片參考。")
    lines.append("")
    lines.append("## 實際搜尋查詢")
    lines.append("")
    for q in research.get("queries") or []:
        lines.append(f"- `{q}`")
    if not research.get("queries"):
        lines.append("（未記錄查詢）")
    lines.append("")
    lines.append("## 熱門 BGM 候選")
    lines.append("")
    selected_ids = {d.get("candidateId") for d in (research.get("selection") or {}).get("decisions") or []}
    lines.append("| ID | 選用 | 曲名／藝人 | 平台 | BPM | 情緒 | 熱度證據 | heatVerified | 授權 | 為何符合本片 | 來源 | MP3 |")
    lines.append("| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |")
    for c in research.get("candidates") or []:
        src = c.get("sourceTitle", "")
        if c.get("sourceUrl"):
            src = f"[{src or c['sourceUrl']}]({c['sourceUrl']})"
        preview = c.get("previewMp3") or "—"
        lines.append(
            f"| {c.get('id', '')} | {'✅' if c.get('id') in selected_ids else '—'} | {c.get('title', '')}／{c.get('artist', '')} | {c.get('platform', '')} | {c.get('bpm', '')} | {c.get('mood', '')} | {c.get('heatEvidence', '')} | {'是' if c.get('heatVerified') else '否'} | {c.get('licenseStatus', '')} | {c.get('fitReason', '')} | {src} | {preview} |"
        )
    lines.append("")
    lines.append("## 完整 BGM MP3 候選試聽（≥4 個）")
    lines.append("")
    previews = research.get("previews") if isinstance(research.get("previews"), dict) else {}
    preview_files = previews.get("files") or []
    if preview_files:
        lines.append(f"- 已驗證時間：{previews.get('verifiedAt') or '—'}｜影片長度：{previews.get('videoDurationSec') or '—'}s｜最低要求：{previews.get('requiredDurationSec') or '—'}s｜互不重複：{previews.get('uniqueCount') or len(preview_files)}")
        lines.append("")
        lines.append("| ID | 曲名／藝人 | MP3 | 時長 | 大小 | sha256 | 備註 |")
        lines.append("| --- | --- | --- | --- | --- | --- | --- |")
        for f in preview_files:
            mb = (float(f.get("bytes") or 0)) / (1024 * 1024)
            lines.append(f"| {f.get('candidateId', '')} | {f.get('title', '')}／{f.get('artist', '')} | `{f.get('relativePath') or f.get('path', '')}` | {f.get('durationSec', '—')}s | {mb:.2f} MB | `{str(f.get('sha256') or '')[:12]}` | {f.get('previewNote') or '—'} |")
    else:
        lines.append("（尚未驗證；請為全部候選準備完整 BGM MP3 並跑 `bgmResearch.py --stage previews`，再用 `present_files` 把全部 MP3 發給用戶）")
    lines.append("")
    approval = research.get("userApproval") if isinstance(research.get("userApproval"), dict) else {}
    lines.append("## 用戶試聽選擇與批准")
    lines.append("")
    if approval.get("approved"):
        lines.append(f"- 已批准：是｜選定候選：{', '.join(approval.get('approvedCandidateIds') or [])}｜時間：{approval.get('approvedAt') or '—'}")
        lines.append(f"- 用戶回覆原文：{approval.get('userReply') or '—'}")
    else:
        lines.append("- 尚未批准（2027-01-01 新流程：唔使等用戶試聽；代理自己揀 B# 後執行 `bgmResearch.py --stage approve --choice <ID> --userReply \"<代理決定（2027-01-01 新流程：用戶要求超分後全自動，唔停試聽）>\"` 才可合成）")
    lines.append("")
    lines.append("## 逐段選用與合成路線")
    lines.append("")
    lines.append("| 段落 | 選用候選 | 合成路線 | 目標 BPM | 風格方向（中） | 提示詞風格（英） | 選用理由 |")
    lines.append("| --- | --- | --- | --- | --- | --- | --- |")
    for d in (research.get("selection") or {}).get("decisions") or []:
        segs = "、".join(d.get("segmentIds") or []) or "—"
        cand = d.get("candidate") or {}
        repl_id = clean_text(d.get("libraryReplacementId"))
        label = f"{d.get('candidateId') or '—'}" + (f"（{cand.get('title')}／{cand.get('artist')}）" if cand.get("title") else "") + (f"＋素材庫替換 {repl_id}" if repl_id else "")
        lines.append(f"| {segs} | {label} | {d.get('composeRoute') or '—'} | {d.get('targetBpm') if d.get('targetBpm') is not None else '—'} | {d.get('styleBrief') or '—'} | {d.get('promptStyleEn') or '—'} | {d.get('whyChosen') or '—'} |")
    lines.append("")
    lines.append("## 選用決定")
    lines.append("")
    sel = research.get("selection") or {}
    lines.append(f"- 決定理由：{sel.get('decisionRationale') or '—'}")
    if sel.get("rejectedNotes"):
        lines.append(f"- 否決備註：{sel.get('rejectedNotes')}")
    lines.append("")
    if warnings:
        lines.append("## 警告")
        lines.append("")
        for w in warnings:
            lines.append(f"- {w}")
        lines.append("")
    if errors:
        lines.append("## 錯誤")
        lines.append("")
        for e in errors:
            lines.append(f"- {e}")
        lines.append("")
    return "\n".join(lines)


def main() -> int:
    configure_utf8()
    parser = argparse.ArgumentParser(description="T-009 熱門 BGM 網上調研、4 個完整 MP3 候選試聽與用戶批准 Gate")
    parser.add_argument("--stage", choices=["prepare", "research", "previews", "approve"], default="prepare", help="prepare 產出模板；research 驗證網上調研；previews 驗證 ≥4 個完整 BGM MP3 候選；approve 記錄用戶明確選定（approve 後才可 bgmCompose）")
    parser.add_argument("--folder", type=Path, help="分支目錄（自動找 T-009\\bgmBrief.json）")
    parser.add_argument("--brief", type=Path, help="bgmBrief.json 路徑（省略時用 <folder>\\T-009\\bgmBrief.json）")
    parser.add_argument("--referenceVideo", default="", help="原視頻路徑（可選；省略時自動偵測 R-001\\source\\source.mp4 等）")
    parser.add_argument("--force", action="store_true", help="prepare 時覆寫既有 bgmResearch.json")
    parser.add_argument("--choice", default="", help="approve：用戶選定的候選 ID（可多個用逗號分隔，如 B2 或 B1,B3）")
    parser.add_argument("--userReply", default="", help="approve：用戶明確選擇／通過的回覆原文（不可代寫或捏造）")
    args = parser.parse_args()

    folder = args.folder.resolve() if args.folder else None
    brief_path = resolve_brief_path(folder, args.brief)
    if not brief_path or not brief_path.exists():
        print("[error] 找不到 bgmBrief.json：請先執行 prepareBgmCover.py（或提供 --folder／--brief）", file=sys.stderr)
        return 2
    brief = load_json(brief_path)
    audit_dir = brief_path.parent
    research_path = audit_dir / "bgmResearch.json"
    md_path = audit_dir / "bgmResearch.md"

    if args.stage == "prepare":
        path, created = ensure_template(audit_dir, folder, brief, args.referenceVideo, overwrite=args.force)
        print(f"[T-009] {'已建立' if created else '已存在（未覆寫；要重設用 --force）'}：{path}")
        if created:
            print("[T-009] 下一步：先讀 bgmBrief.json、原視頻參考（如有）與 bgmResearch.md 方法，用 WebSearch／general_search 上網搜尋熱門且符合本片的 BGM，填 candidates／queries／selection → status 改 decided → --stage research")
        return 0

    if not research_path.exists():
        print(f"[error] 缺少 bgmResearch.json（{research_path}）：請先跑 --stage prepare 並完成網上調研", file=sys.stderr)
        return 2
    research = load_json(research_path)

    def emit_markdown(data: dict[str, Any], errs: list[str], warns: list[str]) -> None:
        md_path.write_text(build_markdown(data, errs, warns), encoding="utf-8")
        print(f"[T-009] BGM 調研紀錄：{md_path}")

    def merged_for_md(source: dict[str, Any], norm: dict[str, Any]) -> dict[str, Any]:
        return {
            **source,
            "candidates": norm.get("candidates", source.get("candidates") or []),
            "selection": norm.get("selection", source.get("selection") or {}),
            "previews": norm.get("previews", source.get("previews") or {}),
            "userApproval": norm.get("userApproval", source.get("userApproval") or {}),
        }

    if args.stage == "research":
        errors, warnings, normalized = validate_research(research, brief, audit_dir=audit_dir)
        emit_markdown(merged_for_md(research, normalized), errors, warnings)
        for w in warnings:
            print(f"[warn] {w}")
        if errors:
            for e in errors:
                print(f"[error] {e}", file=sys.stderr)
            print(f"[T-009] BGM 調研 FAIL：共 {len(errors)} 項錯誤；請修正 bgmResearch.json 後重跑 --stage research", file=sys.stderr)
            return 2
        sel = normalized.get("selection") or {}
        decisions = sel.get("decisions") or []
        print(f"[T-009] BGM 調研 PASS：已上網搜尋 {len(normalized.get('queries') or [])} 條查詢、{len(normalized.get('candidates') or [])} 個候選；選用決定 {len(decisions)} 項；原視頻參考：{'有並已檢視' if normalized.get('reference', {}).get('available') else '無'}")
        for d in decisions:
            segs = "、".join(d.get("segmentIds") or [])
            cand = d.get("candidate") or {}
            print(f"[T-009] {segs} → {d.get('candidateId')} {cand.get('title', '')}／{cand.get('artist', '')}｜路線 {d.get('composeRoute')}｜BPM {d.get('targetBpm') or '依總綱'}｜{d.get('styleBrief')}")
        status_now = clean_text(normalized.get("status"))
        if status_now == "approved":
            print("[T-009] 下一步：已獲用戶批准，可執行 bgmCompose.py 產生配樂總綱與 Cue 提示詞")
        elif status_now == "awaiting_approval":
            print("[T-009] 下一步：2027-01-01 新流程——由代理自己揀最貼合 B#（唔使 present_files 發 MP3 畀用戶、唔使等回覆），跑 bgmLibrary.py --stage selected-status --choice B#（exit 3 就先 apply-choice L*／apply-ai R* → previews），再 --stage approve --choice <ID> --userReply \"<代理決定（2027-01-01 新流程：用戶要求超分後全自動，唔停試聽）>\"")
        else:
            print("[T-009] 下一步：為每個候選準備完整 BGM MP3（≥4 個、長度至少等於影片長度、內容互不重複；在 candidates[].previewMp3 填路徑，如 bgm\\previews\\B1_<名稱>.mp3）→ 跑 --stage previews → 由代理自己揀 B# 並 --stage approve（2027-01-01 新流程：唔停試聽 Gate，唔使發 MP3 畀用戶），才可 bgmCompose.py")
        return 0

    if args.stage == "previews":
        errors, warnings, normalized = validate_research(research, brief, audit_dir=audit_dir, require_previews=True)
        for w in warnings:
            print(f"[warn] {w}")
        if errors:
            emit_markdown(merged_for_md(research, normalized), errors, warnings)
            for e in errors:
                print(f"[error] {e}", file=sys.stderr)
            print(f"[T-009] BGM 候選 MP3 驗證 FAIL：共 {len(errors)} 項錯誤；請修正 candidates[].previewMp3 的完整 MP3 後重跑 --stage previews", file=sys.stderr)
            return 2
        manifest = normalized.get("previews") or {}
        updated = {
            **research,
            "status": "awaiting_approval",
            "previews": manifest,
            "userApproval": {"approved": False, "approvedCandidateIds": [], "approvedAt": "", "userReply": ""},
        }
        write_json(research_path, updated)
        manifest_path = audit_dir / "bgmPreviewManifest.json"
        write_json(manifest_path, {
            "schemaVersion": "t9-bgm-preview-manifest-v1",
            "candidateId": "",
            "status": "awaiting_approval",
            **manifest,
            "delivery": {
                "method": "present_files",
                "delivered": False,
                "instruction": "2027-01-01 新流程：唔使發 MP3 畀用戶、唔使等用戶揀；代理自己揀 B# 後執行 --stage approve --choice <ID> --userReply \"<代理決定（2027-01-01 新流程：用戶要求超分後全自動，唔停試聽）>\" 才可合成",
            },
        })
        final_norm = validate_research(updated, brief, audit_dir=audit_dir)[2]
        emit_markdown(merged_for_md(updated, final_norm), [], warnings)
        print(f"[T-009] BGM 候選 MP3 驗證 PASS：{manifest.get('uniqueCount')} 個互不重複完整 MP3（每檔 ≥ {manifest.get('requiredDurationSec')}s）")
        for f in manifest.get("files") or []:
            mb = float(f.get("bytes") or 0) / (1024 * 1024)
            print(f"[T-009] {f.get('candidateId')}｜{f.get('title')}／{f.get('artist')}｜{f.get('durationSec')}s｜{mb:.2f} MB｜{f.get('path')}")
        print(f"[T-009] 試聽清單：{manifest_path}")
        print("[T-009] 下一步（必須）：首次 previews＝用 present_files 把全部 ≥4 個 B 候選 MP3 發用戶試聽（先不理版權、逐個列名稱與說明）；用戶選 B# 後先跑 bgmLibrary.py --stage selected-status，有版權／未確認才替換：先只搜素材庫 L* 並發用戶選；只有素材庫 0 結果或用戶回覆 L* 唔合適，才 AI 生成 R* 再發用戶選；選定並用 apply-choice／apply-ai 套用後，確認該替換 MP3 已發用戶並等明確批准。之後才可跑：")
        print("[T-009]   bgmResearch.py --stage approve --folder \"<branch>\" --choice <用戶選的ID或B#> --userReply \"<用戶原文>\"（選 L 先 apply-choice；選 AI R 先 apply-ai）")
        print("[T-009] 用戶未明確批准前，不得執行 bgmCompose.py 或任何合成步驟。")
        return 0

    # stage == approve：必須先有用戶明確回覆
    errors, warnings, normalized = validate_research(research, brief, audit_dir=audit_dir, require_previews=True)
    choices = unique_list([x.strip() for x in re.split(r"[,，、\s]+", args.choice or "") if x.strip()])
    by_id = {c["id"]: c for c in (normalized.get("candidates") or []) if c.get("id")}
    if not choices:
        errors.append("approve 需要 --choice <候選ID>：請填入用戶明確選定的候選（例如 --choice B2）")
    for cid in choices:
        if cid not in by_id:
            errors.append(f"--choice 指向不存在的候選：{cid}（可用：{', '.join(by_id)}）")
    user_reply = clean_text(args.userReply)
    if len(user_reply) < 2:
        errors.append("approve 需要 --userReply \"<用戶原文>\"：必須保留用戶明確選擇／通過的原話，不可自行代寫或未經同意先合成")
    decisions = (normalized.get("selection") or {}).get("decisions") or []
    if choices:
        unapproved = sorted({d.get("candidateId") for d in decisions if d.get("candidateId") and d.get("candidateId") not in choices})
        if unapproved:
            errors.append(f"selection.decisions 仍選用 {', '.join(unapproved)}，不在用戶選定 {', '.join(choices)} 之內；先把 decisions 的 candidateId（連同 styleBrief／promptStyleEn／whyChosen）改成用戶選定的候選，再重跑 --stage approve")
    if errors:
        for e in errors:
            print(f"[error] {e}", file=sys.stderr)
        print(f"[T-009] BGM 用戶批准 FAIL：共 {len(errors)} 項錯誤", file=sys.stderr)
        return 2
    updated = {
        **research,
        "status": "approved",
        "userApproval": {
            "approved": True,
            "approvedCandidateIds": choices,
            "approvedAt": datetime.now().isoformat(timespec="seconds"),
            "userReply": user_reply,
        },
    }
    write_json(research_path, updated)
    final_errors, final_warnings, final_norm = validate_research(updated, brief, audit_dir=audit_dir, require_approval=True)
    emit_markdown(merged_for_md(updated, final_norm), final_errors, final_warnings)
    if final_errors:
        for e in final_errors:
            print(f"[error] {e}", file=sys.stderr)
        return 2
    print(f"[T-009] BGM 用戶批准 PASS：{', '.join(choices)}｜回覆原文：{user_reply}｜{updated['userApproval']['approvedAt']}")
    print("[T-009] 下一步：可執行 bgmCompose.py 產生配樂總綱與 Cue 提示詞（會強制驗證 status=approved 與用戶批准），之後才合成／混音")
    return 0


if __name__ == "__main__":
    try:
        raise SystemExit(main())
    except Exception as exc:  # noqa: BLE001
        print(f"[error] {exc}", file=sys.stderr)
        raise SystemExit(1)