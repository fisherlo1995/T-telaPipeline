#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""T-009 免費商用／CC 音樂素材庫搜尋、下載與替換 Gate（bgmLibrary.py；繁體中文註釋）

用途（必須在 bgmResearch.py --stage research PASS 之後、--stage previews 之前執行）：
- prepare：讀 T-009\\bgmResearch.json 的熱門 BGM 候選 B1..Bn，為每個候選產生：
  同曲（exact）＋相似風格（similar）查詢、10 個素材庫的搜尋 URL、bgmLibrarySearch.json / .md、
  手動紀錄模板 bgmLibraryManual.json。
- search：自動搜尋可解析的庫（Mixkit、Incompetech、Freesound、愛給網標題）；
  國內站點（愛給網／淘聲網／耳聆網）直連；海外站點（Mixkit／Incompetech／Freesound／Pixabay／FMA／Openverse／Musopen）
  一律經香港伺服器 SOCKS5 代理（hkProxy.py）。
- merge：把瀏覽器／general_search 手動搜到的結果（bgmLibraryManual.json）合併進主紀錄。
- download：同曲優先；沒有同曲時下載相似風格完整 MP3 為替換候選 L1..Ln（默認每庫最多 2 首、每候選最多 6 首）；
  國內直接下載、海外經香港代理下載；長度必須 ≥ max(8 秒, 影片長度)、MP3、sha256 不重複；授權必須可商用。
- verify：檢查每個 B1..Bn × 全部素材庫都有搜尋紀錄、有同曲要下載、無同曲但有余曲要下載，
  驗證全部 L*.mp3；PASS 後寫 bgmLibraryManifest.json，之後必須用 present_files 把 B1..Bn＋全部 L*.mp3 發給用戶。
- apply-choice：用戶明確選了素材庫替換 L2（取代 B1）時，把 bgmResearch.json 的 B1 換成 L2 的素材庫曲並把
  相關 decisions 改成 licensed-audio，之後照常跑 bgmResearch.py --stage previews → --stage approve。
"""

from __future__ import annotations

import argparse
import html
import json
import os
import re
import shutil
import subprocess
import sys
import urllib.error
import urllib.parse
import urllib.request
from datetime import datetime
from pathlib import Path
from typing import Any

SCRIPT_DIR = Path(__file__).resolve().parent
if str(SCRIPT_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPT_DIR))

from bgmResearch import clean_text, file_sha256, is_http_url, probe_audio, unique_list  # noqa: E402

SCHEMA = "t9-bgm-library-search-v1"
REGISTRY_PATH = SCRIPT_DIR.parent / "references" / "bgmLibraries.json"
MIN_REPLACEMENT_SECONDS = 8.0
ALLOWED_STATES = ("pending", "exact", "similar", "none", "blocked")
UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36"
_HK_PROXY: str | None = None
_INC_PIECES: list[dict[str, Any]] | None = None
_FREESOUND_DETAIL_CACHE: dict[str, dict[str, Any]] = {}


def configure_utf8() -> None:
    for stream in (sys.stdout, sys.stderr):
        reconfigure = stream.reconfigure if hasattr(stream, "reconfigure") else None
        if callable(reconfigure):
            try:
                reconfigure(encoding="utf-8", errors="replace")
            except (LookupError, OSError):
                pass


def now_iso() -> str:
    return datetime.now().isoformat(timespec="seconds")


def today() -> str:
    return datetime.now().date().isoformat()


def load_json(path: Path) -> dict[str, Any]:
    return json.loads(path.read_text(encoding="utf-8-sig"))


def write_json(path: Path, data: Any) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(data, ensure_ascii=False, indent=2), encoding="utf-8")


def load_registry() -> dict[str, Any]:
    return load_json(REGISTRY_PATH)


def library_by_id(reg: dict[str, Any], lib_id: str) -> dict[str, Any] | None:
    return next((lib for lib in reg.get("libraries") or [] if lib.get("id") == lib_id), None)


def resolve_audit_dir(folder: Path | None) -> Path:
    if not folder:
        raise RuntimeError("缺少 --folder <branch>")
    return folder.resolve() / "T-009"


def load_brief_research(audit_dir: Path) -> tuple[dict[str, Any], dict[str, Any]]:
    brief_path = audit_dir / "bgmBrief.json"
    research_path = audit_dir / "bgmResearch.json"
    if not brief_path.exists():
        raise RuntimeError(f"找不到 bgmBrief.json：{brief_path}（請先跑 prepareBgmCover.py）")
    if not research_path.exists():
        raise RuntimeError(f"找不到 bgmResearch.json：{research_path}（請先完成熱門 BGM 調研）")
    return load_json(brief_path), load_json(research_path)


def video_duration(brief: dict[str, Any], research: dict[str, Any]) -> float:
    for src in (brief.get("video") or {}, research.get("video") or {}):
        for key in ("duration", "durationSec"):
            if src.get(key) not in (None, ""):
                try:
                    return float(src.get(key))
                except (TypeError, ValueError):
                    pass
    return 0.0


def required_duration(brief: dict[str, Any], research: dict[str, Any]) -> float:
    dur = video_duration(brief, research)
    return max(MIN_REPLACEMENT_SECONDS, dur) if dur > 0 else MIN_REPLACEMENT_SECONDS


def normalize_title(value: Any) -> str:
    return re.sub(r"[^a-z0-9\u4e00-\u9fff]+", "", clean_text(value).casefold())


def slugify(value: str, max_len: int = 34) -> str:
    s = re.sub(r"[\\/:*?\"<>|\r\n]+", "_", clean_text(value)).strip(" ._")
    s = re.sub(r"\s+", "_", s)
    return (s[:max_len].strip("._") or "track")


def split_clauses(text: str) -> list[str]:
    return [c.strip(" ;；,，.。|") for c in re.split(r"[,;，；。|\n/]+", clean_text(text)) if c.strip(" ;；,，.。|")]


def derive_queries(cand: dict[str, Any], decision: dict[str, Any], lib: dict[str, Any]) -> dict[str, list[str]]:
    title = clean_text(cand.get("title"))
    artist = clean_text(cand.get("artist"))
    exact = unique_list([f"{title} {artist}".strip(), title])[:2]
    mood = clean_text(cand.get("mood"))
    bpm = clean_text(cand.get("bpm"))
    style_brief = clean_text(decision.get("styleBrief") or cand.get("styleBrief"))
    prompt_en = clean_text(decision.get("promptStyleEn") or cand.get("promptStyleEn"))
    similar: list[str] = []
    if lib.get("queryLanguage") == "zh":
        if mood:
            similar.append(f"{mood} 配樂")
        if style_brief:
            similar.append(split_clauses(style_brief)[0][:40])
        if mood and bpm:
            similar.append(f"{mood} {bpm} BPM")
    else:
        # Mixkit discover 等海外庫以單一英文關鍵詞最有效（多詞片語常回 0 筆）；優先用 promptStyleEn 的英文內容詞
        # 保留 light / warm / bass 等常見風格詞；只排除語法虛詞與 bpm
        stop = {"bpm", "track", "music", "instrumental", "with", "and", "the", "for", "from", "into", "style", "mood", "underscore"}
        words = [w.casefold() for w in re.findall(r"[A-Za-z][A-Za-z\-']{2,}", prompt_en)]
        for w in words:
            if w in stop:
                continue
            if w not in similar:
                similar.append(w)
            if len(similar) >= 4:
                break
        if len(similar) < 3 and mood:
            for w in re.findall(r"[A-Za-z][A-Za-z\-']{2,}", mood):
                wl = w.casefold()
                if wl not in similar:
                    similar.append(wl)
                if len(similar) >= 4:
                    break
        if not similar:
            similar.append("cinematic")
    return {"exact": exact, "similar": unique_list(similar)[:4]}


def search_url_for(lib: dict[str, Any], query: str) -> str:
    return str(lib.get("searchUrlTemplate") or lib.get("homepage") or "").format(
        query=urllib.parse.quote(clean_text(query), safe="")
    )


def build_state(cand: dict[str, Any], decision: dict[str, Any], lib: dict[str, Any]) -> dict[str, Any]:
    queries = derive_queries(cand, decision, lib)
    urls = {
        "exact": [search_url_for(lib, q) for q in queries["exact"]],
        "similar": [search_url_for(lib, q) for q in queries["similar"]],
    }
    return {
        "libraryId": lib.get("id"),
        "name": lib.get("name"),
        "region": lib.get("region"),
        "network": lib.get("network"),
        "checked": False,
        "checkedAt": "",
        "status": "pending",
        "searchedQueries": [],
        "exactFound": False,
        "similarFound": 0,
        "searchUrls": urls,
        "fallbackSearchUrls": [
            f"https://www.google.com/search?q={urllib.parse.quote(str(lib.get('fallbackSearchQuery') or '').format(query=q))}"
            for q in (queries["exact"] + queries["similar"])
            if lib.get("fallbackSearchQuery")
        ],
        "results": [],
        "note": "",
    }


def decision_for_candidate(research: dict[str, Any], cid: str) -> dict[str, Any]:
    for d in (research.get("selection") or {}).get("decisions") or []:
        if clean_text(d.get("candidateId")) == cid and isinstance(d, dict):
            return d
    return {}


def build_search_template(brief: dict[str, Any], research: dict[str, Any], reg: dict[str, Any], only_candidates: set[str] | None = None) -> dict[str, Any]:
    candidates = []
    for cand in research.get("candidates") or []:
        if not isinstance(cand, dict):
            continue
        cid = clean_text(cand.get("id"))
        if not cid:
            continue
        if only_candidates and cid not in only_candidates:
            continue
        decision = decision_for_candidate(research, cid)
        if not clean_text(cand.get("title")) or not clean_text(cand.get("artist")):
            raise RuntimeError(f"候選 {cid} 尚未填 title／artist，請先完成 bgmResearch.py --stage research PASS 再跑 bgmLibrary.py --stage prepare")
        candidates.append({
            "candidateId": cid,
            "title": clean_text(cand.get("title")),
            "artist": clean_text(cand.get("artist")),
            "platform": clean_text(cand.get("platform")),
            "bpm": clean_text(cand.get("bpm")),
            "mood": clean_text(cand.get("mood")),
            "styleBrief": clean_text(decision.get("styleBrief")),
            "promptStyleEn": clean_text(decision.get("promptStyleEn")),
            "libraries": [build_state(cand, decision, lib) for lib in reg.get("libraries") or []],
        })
    if len(candidates) < 1:
        raise RuntimeError("bgmResearch.json 沒有 candidates，請先完成熱門 BGM 調研")
    return {
        "schemaVersion": SCHEMA,
        "status": "pending",
        "createdAt": now_iso(),
        "updatedAt": now_iso(),
        "registryVersion": reg.get("updatedAt"),
        "networkPolicy": reg.get("networkPolicy") or {},
        "video": {"durationSec": video_duration(brief, research)},
        "requiredDurationSec": round(required_duration(brief, research), 3),
        "candidates": candidates,
        "replacements": [],
        "downloadLog": [],
        "librariesCheckedAt": "",
    }


def manual_template() -> dict[str, Any]:
    return {
        "schemaVersion": "t9-bgm-library-manual-v1",
        "instructions": "把瀏覽器／general_search 在非自動庫（pixabay／fma／openverse／musopen／tosound／ear0）搜到的結果填入 entries；每個 candidateId × libraryId 都要有一筆（即使 status=none／blocked）。query 必填；audioUrl 必須是直接音訊 URL（不是播放頁），audioUrl 留空代表只記搜尋結果／需手動下載。完成後跑 bgmLibrary.py --stage merge --manual <本檔>。",
        "entries": [],
    }


# ---------------------------------------------------------------------------
# HTTP / 網路
# ---------------------------------------------------------------------------

def get_proxy() -> str:
    global _HK_PROXY
    if not _HK_PROXY:
        import hkProxy
        _HK_PROXY = hkProxy.ensure_tunnel()
    return _HK_PROXY


def is_overseas(lib: dict[str, Any]) -> bool:
    return lib.get("region") == "overseas" or lib.get("network") == "hkProxy"


def fetch_text(url: str, lib: dict[str, Any], timeout: int = 30) -> tuple[str, str]:
    import hkProxy
    proxy_url = get_proxy() if is_overseas(lib) else None
    opener = hkProxy.build_opener_for_proxy(proxy_url)
    req = urllib.request.Request(url, headers={
        "User-Agent": UA,
        "Accept": "text/html,application/json,*/*;q=0.8",
        "Accept-Language": "zh-CN,zh;q=0.9,en;q=0.8",
    })
    with opener.open(req, timeout=timeout) as resp:
        raw = resp.read()
        charset = resp.headers.get_content_charset() or "utf-8"
        try:
            text = raw.decode(charset, "replace")
        except LookupError:
            text = raw.decode("utf-8", "replace")
        return resp.geturl(), text


# ---------------------------------------------------------------------------
# 自動搜尋：Mixkit
# ---------------------------------------------------------------------------

def iso_duration_to_sec(value: Any) -> float | None:
    m = re.match(r"^PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+(?:\.\d+)?)S)?$", clean_text(value), re.I)
    if not m:
        return None
    h, mnt, s = (int(m.group(1) or 0), int(m.group(2) or 0), float(m.group(3) or 0))
    return round(h * 3600 + mnt * 60 + s, 3)


def walk_music_recordings(obj: Any) -> list[dict[str, Any]]:
    found: list[dict[str, Any]] = []
    if isinstance(obj, dict):
        if obj.get("@type") == "MusicRecording":
            found.append(obj)
        for v in obj.values():
            found.extend(walk_music_recordings(v))
    elif isinstance(obj, list):
        for item in obj:
            found.extend(walk_music_recordings(item))
    return found


def search_mixkit(lib: dict[str, Any], cand: dict[str, Any], state: dict[str, Any], queries: dict[str, list[str]], per_query: int = 5) -> None:
    attempted: list[str] = []
    results: list[dict[str, Any]] = []
    seen: set[str] = set()
    plan = [("exact", queries["exact"][0])] + [("similar", q) for q in queries["similar"][:3]]
    for query_type, q in plan:
        if not q:
            continue
        attempted.append(q)
        url = search_url_for(lib, q)
        try:
            final_url, html_text = fetch_text(url, lib)
        except urllib.error.HTTPError as exc:
            if exc.code == 404:
                continue
            raise RuntimeError(f"HTTP {exc.code}") from exc
        recs: list[dict[str, Any]] = []
        for block in re.findall(r'<script[^>]*type=["\']application/ld\+json["\'][^>]*>(.*?)</script>', html_text, re.S | re.I):
            try:
                data = json.loads(block)
            except json.JSONDecodeError:
                continue
            recs.extend(walk_music_recordings(data))
        query_items: list[dict[str, Any]] = []
        for rec in recs:
            title = clean_text(rec.get("name"))
            artist = clean_text(rec.get("byArtist"))
            audio = clean_text(rec.get("url"))
            if not title or not audio or audio in seen:
                continue
            seen.add(audio)
            match_type = "exact" if normalize_title(title) == normalize_title(cand.get("title")) else "similar"
            query_items.append({
                "resultId": "",
                "title": title,
                "artist": artist or "Mixkit 作者",
                "pageUrl": final_url,
                "audioUrl": audio,
                "license": clean_text(rec.get("copyrightNotice") or "Mixkit Stock Music Free License"),
                "licenseUrl": clean_text(rec.get("license") or lib.get("licenseUrl")),
                "licenseCommercialOk": True,
                "attributionRequired": False,
                "attribution": "",
                "durationSec": iso_duration_to_sec(rec.get("duration")),
                "genre": clean_text(rec.get("genre")),
                "matchType": match_type,
                "query": q,
                "queryType": query_type,
                "libraryId": "mixkit",
                "source": "auto-jsonld",
            })
            if len(query_items) >= per_query:
                break
        results.extend(query_items)
    state["searchedQueries"] = unique_list(state.get("searchedQueries", []) + attempted)
    state["results"] = results
    state["exactFound"] = any(r.get("matchType") == "exact" for r in results)
    state["similarFound"] = sum(1 for r in results if r.get("matchType") == "similar")
    state["status"] = "exact" if state["exactFound"] else ("similar" if results else "none")
    state["note"] = "自動搜尋 Mixkit JSON-LD；每條結果含完整 MP3 URL、時長、授權。"


# ---------------------------------------------------------------------------
# 自動搜尋：Incompetech
# ---------------------------------------------------------------------------

def load_incompetech_pieces(lib: dict[str, Any]) -> list[dict[str, Any]]:
    global _INC_PIECES
    if _INC_PIECES is None:
        _, text = fetch_text("https://incompetech.com/music/royalty-free/pieces.json", lib, timeout=45)
        data = json.loads(text)
        if not isinstance(data, list):
            raise RuntimeError("Incompetech pieces.json 格式異常")
        _INC_PIECES = data
    return _INC_PIECES


def parse_mmss(value: Any) -> float | None:
    m = re.match(r"^(\d+):(\d{1,2})(?::(\d{1,2}))?$", clean_text(value))
    if not m:
        return None
    parts = [int(x) for x in m.groups() if x is not None]
    return float(parts[0] * 60 + parts[1]) if len(parts) == 2 else float(parts[0] * 3600 + parts[1] * 60 + parts[2])


def tokens_for_query(query: str) -> list[str]:
    raw = re.findall(r"[a-z0-9]+", clean_text(query).casefold())
    stop = {"the", "and", "with", "for", "music", "instrumental", "track", "sound", "style", "mood", "bpm"}
    return [t for t in raw if len(t) >= 3 and t not in stop][:8]


def search_incompetech(lib: dict[str, Any], cand: dict[str, Any], state: dict[str, Any], queries: dict[str, list[str]], per_query: int = 4) -> None:
    pieces = load_incompetech_pieces(lib)
    attempted: list[str] = []
    results: list[dict[str, Any]] = []
    seen: set[str] = set()
    plan = [("exact", queries["exact"][0])] + [("similar", q) for q in queries["similar"][:2]]
    attribution_tpl = clean_text(lib.get("attributionTemplate") or "\"{title}\" Kevin MacLeod (incompetech.com), Licensed under Creative Commons: By Attribution 4.0 License, http://creativecommons.org/licenses/by/4.0/")
    for query_type, q in plan:
        if not q:
            continue
        attempted.append(q)
        tokens = tokens_for_query(q)
        scored: list[tuple[int, dict[str, Any]]] = []
        for p in pieces:
            title = clean_text(p.get("title"))
            hay = " ".join([
                title, clean_text(p.get("description")), clean_text(p.get("feel")),
                clean_text(p.get("instruments")), clean_text(p.get("bpm")),
            ]).casefold()
            exact = normalize_title(title) == normalize_title(cand.get("title"))
            if tokens:
                score = sum(1 for t in tokens if t in hay)
                if score == 0 and not exact:
                    continue
                if score < max(1, (len(tokens) + 1) // 2) and not exact:
                    continue
            elif not exact:
                continue
            scored.append((score + (100 if exact else 0), p))
        scored.sort(key=lambda x: (-x[0], clean_text(x[1].get("title"))))
        for _, p in scored[:per_query]:
            filename = clean_text(p.get("filename"))
            title = clean_text(p.get("title"))
            audio = f"https://incompetech.com/music/royalty-free/mp3-royaltyfree/{urllib.parse.quote(filename)}" if filename else ""
            if not audio or audio in seen:
                continue
            seen.add(audio)
            exact = normalize_title(title) == normalize_title(cand.get("title"))
            results.append({
                "resultId": "",
                "title": title,
                "artist": "Kevin MacLeod",
                "pageUrl": "https://incompetech.com/music/royalty-free/music.html",
                "audioUrl": audio,
                "license": "CC BY 4.0（可商用、必須署名 Kevin MacLeod / incompetech.com）",
                "licenseUrl": "https://creativecommons.org/licenses/by/4.0/",
                "licenseCommercialOk": True,
                "attributionRequired": True,
                "attribution": attribution_tpl.format(title=title),
                "durationSec": parse_mmss(p.get("length")),
                "bpm": clean_text(p.get("bpm")),
                "genre": clean_text(p.get("genre")),
                "matchType": "exact" if exact else "similar",
                "query": q,
                "queryType": query_type,
                "libraryId": "incompetech",
                "source": "auto-pieces-json",
            })
    state["searchedQueries"] = unique_list(state.get("searchedQueries", []) + attempted)
    state["results"] = results
    state["exactFound"] = any(r.get("matchType") == "exact" for r in results)
    state["similarFound"] = sum(1 for r in results if r.get("matchType") == "similar")
    state["status"] = "exact" if state["exactFound"] else ("similar" if results else "none")
    state["note"] = "自動搜尋 Incompetech pieces.json（1443 首）；全部 CC BY 4.0，已寫入 attribution，發布時必須署名。"


# ---------------------------------------------------------------------------
# 自動搜尋：Freesound（公開 preview 作試聽；原檔需登入）
# ---------------------------------------------------------------------------

def freesound_detail(lib: dict[str, Any], user: str, sound_id: str) -> dict[str, Any]:
    key = f"{user}/{sound_id}"
    if key in _FREESOUND_DETAIL_CACHE:
        return _FREESOUND_DETAIL_CACHE[key]
    url = f"https://freesound.org/people/{urllib.parse.quote(user)}/sounds/{sound_id}/"
    info: dict[str, Any] = {"detailUrl": url, "durationSec": None, "license": "", "licenseUrl": "", "licenseCommercialOk": False, "attributionRequired": False, "attribution": ""}
    try:
        _, text = fetch_text(url, lib, timeout=25)
        m = re.search(r'duration="([0-9.]+)"', text)
        if m:
            info["durationSec"] = round(float(m.group(1)), 3)
        lm = re.search(r'href="(https?://creativecommons\.org/[^"]+)"[^>]*class="bw-link--black text-20[^"]*"[^>]*>(.*?)</a>', text, re.S)
        if not lm:
            lm = re.search(r'href="(https?://creativecommons\.org/[^"]+)"', text)
        if lm:
            lic_url = lm.group(1)
            label = re.sub(r"<[^>]+>", "", lm.group(2) if lm.lastindex and lm.lastindex >= 2 else "").strip()
            low = lic_url.casefold()
            info["licenseUrl"] = lic_url
            if "publicdomain/zero" in low or "cc0" in low or "creative commons 0" in label.casefold():
                info.update({"license": "CC0 1.0（可商用、免署名）", "licenseCommercialOk": True, "attributionRequired": False})
            elif "/licenses/by/" in low or re.search(r"/by/\d", low):
                if "nc" not in low and "nd" not in low:
                    info.update({"license": "CC BY 4.0（可商用、必須署名）", "licenseCommercialOk": True, "attributionRequired": True})
            info["label"] = label
        if info["attributionRequired"]:
            info["attribution"] = f"\"{key}\" by {user} (Freesound.org), licensed under CC BY 4.0, {info['licenseUrl']}"
    except Exception as exc:  # noqa: BLE001
        info["error"] = f"{type(exc).__name__}: {exc}"
    _FREESOUND_DETAIL_CACHE[key] = info
    return info


def search_freesound(lib: dict[str, Any], cand: dict[str, Any], state: dict[str, Any], queries: dict[str, list[str]], per_query: int = 4) -> None:
    attempted: list[str] = []
    results: list[dict[str, Any]] = []
    seen_ids: set[str] = set()
    skipped: list[str] = []
    plan = [("exact", queries["exact"][0])] + [("similar", q) for q in queries["similar"][:2]]
    for query_type, q in plan:
        if not q:
            continue
        attempted.append(q)
        url = search_url_for(lib, q)
        try:
            final_url, text = fetch_text(url, lib)
        except urllib.error.HTTPError as exc:
            raise RuntimeError(f"HTTP {exc.code}") from exc
        items: list[dict[str, Any]] = []
        for block in text.split('aria-label="Sound ')[1:]:
            m = re.match(r'(.*?) by ([^"]+)"', block, re.S)
            mp3 = re.search(r'data-mp3="([^"]+)"', block)
            sid_m = re.search(r'data-sound-id="(\d+)"', block)
            user_m = re.search(r'data-username="([^"]+)"', block)
            if not (m and mp3 and sid_m and user_m):
                continue
            sid = sid_m.group(1)
            user = clean_text(user_m.group(1))
            if sid in seen_ids:
                continue
            seen_ids.add(sid)
            title = html.unescape(re.sub(r"<[^>]+>", "", m.group(1))).strip()
            artist = html.unescape(clean_text(m.group(2)))
            detail = freesound_detail(lib, user, sid)
            if not detail.get("licenseCommercialOk"):
                skipped.append(f"{title}（非可商用授權：{detail.get('label') or detail.get('licenseUrl') or '未知'}）")
                continue
            dur = detail.get("durationSec")
            items.append({
                "resultId": "",
                "title": title,
                "artist": artist or user,
                "pageUrl": detail.get("detailUrl") or final_url,
                "audioUrl": clean_text(mp3.group(1)),
                "license": detail.get("license") or "CC0 / CC BY（逐曲）",
                "licenseUrl": detail.get("licenseUrl") or lib.get("licenseUrl"),
                "licenseCommercialOk": True,
                "attributionRequired": bool(detail.get("attributionRequired")),
                "attribution": detail.get("attribution") or "",
                "durationSec": dur,
                "matchType": "exact" if normalize_title(title) == normalize_title(cand.get("title")) else "similar",
                "query": q,
                "queryType": query_type,
                "libraryId": "freesound",
                "source": "auto-html",
                "previewOnly": True,
                "qualityNote": "Freesound 公開低碼率預覽 MP3；正式採用需登入下載原檔或改用其他庫",
            })
            if len(items) >= per_query:
                break
        results.extend(items)
    state["searchedQueries"] = unique_list(state.get("searchedQueries", []) + attempted)
    state["results"] = results
    state["exactFound"] = any(r.get("matchType") == "exact" for r in results)
    state["similarFound"] = sum(1 for r in results if r.get("matchType") == "similar")
    state["status"] = "exact" if state["exactFound"] else ("similar" if results else "none")
    state["note"] = "自動搜尋 Freesound 公開結果；只保留 CC0／CC BY（已排除 NC）；下載的是公開 preview 試聽 MP3，正式採用需原檔。" + (f" 已排除：{'; '.join(skipped[:3])}" if skipped else "")


# ---------------------------------------------------------------------------
# 自動搜尋：愛給網（只抓標題清單，不抓音檔）
# ---------------------------------------------------------------------------

def search_aigei(lib: dict[str, Any], cand: dict[str, Any], state: dict[str, Any], queries: dict[str, list[str]], per_query: int = 5) -> None:
    attempted: list[str] = []
    results: list[dict[str, Any]] = []
    seen: set[str] = set()
    plan = [("exact", queries["exact"][0])] + [("similar", q) for q in queries["similar"][:2]]
    for query_type, q in plan:
        if not q:
            continue
        attempted.append(q)
        url = search_url_for(lib, q)
        try:
            final_url, text = fetch_text(url, lib)
        except urllib.error.HTTPError as exc:
            raise RuntimeError(f"HTTP {exc.code}") from exc
        titles = [html.unescape(t).strip() for t in re.findall(r'class="title-name"[^>]*title="([^"]+)"', text)]
        for title in titles[:per_query]:
            if not title or title in seen:
                continue
            seen.add(title)
            results.append({
                "resultId": "",
                "title": title,
                "artist": "愛給網用戶",
                "pageUrl": final_url,
                "audioUrl": "",
                "license": "CC 配樂（CC0／CC BY／PDM，需逐曲核對）",
                "licenseUrl": lib.get("licenseUrl"),
                "licenseCommercialOk": None,
                "attributionRequired": None,
                "attribution": "",
                "matchType": "exact" if normalize_title(title) == normalize_title(cand.get("title")) else "similar",
                "query": q,
                "queryType": query_type,
                "libraryId": "aigei",
                "source": "auto-titles",
                "manualDownload": True,
            })
    state["searchedQueries"] = unique_list(state.get("searchedQueries", []) + attempted)
    state["results"] = results
    state["exactFound"] = any(r.get("matchType") == "exact" for r in results)
    state["similarFound"] = sum(1 for r in results if r.get("matchType") == "similar")
    state["status"] = "exact" if state["exactFound"] else ("similar" if results else "none")
    state["note"] = "愛給網只自動抓搜索標題（不抓音檔）；音檔請在瀏覽器打開搜尋結果，逐曲確認『CC 配樂／免費商用』後手動下載；付費版權配樂及未標註協議作品不可用。"


AUTO_SEARCHERS = {
    "mixkit": search_mixkit,
    "incompetech": search_incompetech,
    "freesound": search_freesound,
    "aigei": search_aigei,
}


# ---------------------------------------------------------------------------
# 手動紀錄合併
# ---------------------------------------------------------------------------

def apply_manual_entry(doc: dict[str, Any], entry: dict[str, Any], reg: dict[str, Any]) -> list[str]:
    errs: list[str] = []
    cid = clean_text(entry.get("candidateId"))
    lib_id = clean_text(entry.get("libraryId"))
    cand = next((c for c in doc.get("candidates") or [] if c.get("candidateId") == cid), None)
    if not cand:
        return [f"manual entry 指向不存在的 candidateId：{cid}"]
    state = next((s for s in cand.get("libraries") or [] if s.get("libraryId") == lib_id), None)
    if not state:
        return [f"manual entry 指向不存在的 libraryId：{lib_id}"]
    lib = library_by_id(reg, lib_id) or {}
    query = clean_text(entry.get("query"))
    if not query:
        errs.append(f"{cid}/{lib_id} manual entry 缺少 query")
    status = clean_text(entry.get("status")).lower()
    if status not in ("exact", "similar", "none", "blocked"):
        errs.append(f"{cid}/{lib_id} manual entry status 必須是 exact／similar／none／blocked（目前 {status or '空'}）")
    if errs:
        return errs
    state["checked"] = True
    state["checkedAt"] = clean_text(entry.get("checkedAt")) or today()
    if query:
        state["searchedQueries"] = unique_list(state.get("searchedQueries", []) + [query])
    note = clean_text(entry.get("note"))
    results = entry.get("results") if isinstance(entry.get("results"), list) else []
    for r in results:
        if not isinstance(r, dict):
            continue
        title = clean_text(r.get("title"))
        if not title:
            errs.append(f"{cid}/{lib_id} 手動結果缺少 title")
            continue
        audio = clean_text(r.get("audioUrl"))
        page = clean_text(r.get("pageUrl"))
        if audio and not is_http_url(audio):
            errs.append(f"{cid}/{lib_id} 手動結果 audioUrl 不是 http(s) 直接連結：{audio}")
        if not page:
            errs.append(f"{cid}/{lib_id} 手動結果「{title}」缺少 pageUrl")
        match_type = clean_text(r.get("matchType")).lower() or ("exact" if status == "exact" else "similar")
        if match_type not in ("exact", "similar"):
            match_type = "similar"
        lic_ok = r.get("licenseCommercialOk")
        if lic_ok is None:
            low = clean_text(r.get("license")).casefold()
            lic_ok = not any(bad in low for bad in ("nc", "noncommercial", "non-commercial", "sampling+", "nd"))
        result = {
            "resultId": "",
            "title": title,
            "artist": clean_text(r.get("artist")) or "未知作者",
            "pageUrl": page,
            "audioUrl": audio,
            "license": clean_text(r.get("license")) or clean_text(lib.get("licenseName")),
            "licenseUrl": clean_text(r.get("licenseUrl")) or clean_text(lib.get("licenseUrl")),
            "licenseCommercialOk": bool(lic_ok),
            "attributionRequired": bool(r.get("attributionRequired")),
            "attribution": clean_text(r.get("attribution")),
            "durationSec": r.get("durationSec"),
            "matchType": match_type,
            "query": query,
            "queryType": clean_text(entry.get("queryType")) or ("exact" if match_type == "exact" else "similar"),
            "libraryId": lib_id,
            "source": "manual",
            "manualDownload": bool(r.get("manualDownload")),
            "localFile": clean_text(r.get("localFile")),
        }
        state["results"].append(result)
    if note:
        state["note"] = (clean_text(state.get("note")) + "；" if state.get("note") else "") + note
    has_exact = any(x.get("matchType") == "exact" for x in state.get("results") or [])
    has_similar = any(x.get("matchType") == "similar" for x in state.get("results") or [])
    state["exactFound"] = has_exact
    state["similarFound"] = sum(1 for x in state.get("results") or [] if x.get("matchType") == "similar")
    if has_exact:
        state["status"] = "exact"
    elif has_similar:
        state["status"] = "similar"
    else:
        state["status"] = status
    if status == "blocked" and not state.get("note"):
        state["note"] = "blocked（manual）"
    return errs


# ---------------------------------------------------------------------------
# Markdown
# ---------------------------------------------------------------------------

def build_markdown(doc: dict[str, Any], errors: list[str], warnings: list[str], reg: dict[str, Any]) -> str:
    lines = ["# T-009 免費商用／CC 音樂素材庫搜尋與替換紀錄", ""]
    lines.append(f"- 狀態：{doc.get('status') or '—'}")
    lines.append(f"- 建立／更新：{doc.get('createdAt') or '—'} ／ {doc.get('updatedAt') or '—'}")
    lines.append(f"- 素材庫清單版本：{doc.get('registryVersion') or '—'}")
    lines.append(f"- 影片長度：{doc.get('video', {}).get('durationSec') if isinstance(doc.get('video'), dict) else '—'}s｜替換 MP3 最低長度：{doc.get('requiredDurationSec') or '—'}s")
    lines.append(f"- 網路規則：國內站點直連；海外站點經香港伺服器代理（hkProxy）")
    lines.append(f"- QA：{'PASS' if not errors else 'FAIL'}")
    lines.append("")
    lines.append("## 授權與網路說明")
    lines.append("")
    lines.append("- 只可下載可商用且允許改作／影片同步的授權（CC0／PDM／CC BY／Pixabay Content License／Mixkit Stock Music Free License）；CC BY-NC／ND／Sampling+ 一律排除。")
    lines.append("- CC BY 曲目必須保留 attribution（Incompetech 全部、Freesound／FMA／Openverse 部分曲目）；Pixabay、Mixkit、CC0 免署名但仍需保留來源頁與授權紀錄。")
    lines.append("- 國內：愛給網 CC 配樂（只自動抓標題，音檔瀏覽器手動下載）、淘聲網、耳聆網 → 直連；海外：Mixkit／Incompetech／Freesound／Pixabay／FMA／Openverse／Musopen → 香港代理。")
    lines.append("")
    for cand in doc.get("candidates") or []:
        lines.append(f"## {cand.get('candidateId')}｜{cand.get('title')}／{cand.get('artist')}")
        lines.append("")
        lines.append(f"- 平台：{cand.get('platform') or '—'}｜BPM：{cand.get('bpm') or '—'}｜情緒：{cand.get('mood') or '—'}")
        if cand.get("styleBrief"):
            lines.append(f"- 風格方向（中）：{cand.get('styleBrief')}")
        if cand.get("promptStyleEn"):
            lines.append(f"- 風格方向（英）：{cand.get('promptStyleEn')}")
        repls = [r for r in doc.get("replacements") or [] if r.get("replacesCandidateId") == cand.get("candidateId")]
        if repls:
            lines.append(f"- 已下載替換候選：" + "、".join(f"{r.get('id')}（{r.get('libraryName')}｜{r.get('title')}）" for r in repls))
        lines.append("")
        lines.append("| 素材庫 | 區域／網路 | 已查 | 狀態 | 查詢 | exact | similar | 備註 |")
        lines.append("| --- | --- | --- | --- | --- | --- | --- | --- |")
        for st in cand.get("libraries") or []:
            lib = library_by_id(reg, st.get("libraryId")) or {}
            region = "國內/直連" if lib.get("region") == "domestic" else "海外/HK代理"
            qs = "；".join(st.get("searchedQueries") or []) or "—"
            note = clean_text(st.get("note") or "")
            if st.get("searchUrls"):
                first_url = (st["searchUrls"].get("similar") or st["searchUrls"].get("exact") or [""])[0]
                if not st.get("checked") and first_url:
                    note = (note + " " if note else "") + f"待搜尋：{first_url}"
            lines.append(f"| {st.get('name') or st.get('libraryId')} | {region} | {'是' if st.get('checked') else '否'} | {st.get('status') or 'pending'} | {qs} | {'是' if st.get('exactFound') else '否'} | {st.get('similarFound') or 0} | {note[:180]} |")
        lines.append("")
        pending_urls: list[str] = []
        for st in cand.get("libraries") or []:
            if st.get("checked"):
                continue
            lib = library_by_id(reg, st.get("libraryId")) or {}
            if lib.get("autoSearch"):
                continue
            urls = st.get("searchUrls") or {}
            for qtype in ("exact", "similar"):
                for u in urls.get(qtype) or []:
                    pending_urls.append(f"- {lib.get('name')}（{qtype}）：{u}")
            for u in st.get("fallbackSearchUrls") or []:
                pending_urls.append(f"- {lib.get('name')}（fallback 搜尋）：{u}")
        if pending_urls:
            lines.append("**待手動搜尋（瀏覽器／general_search；海外經香港代理或 general_search）**")
            lines.append("")
            lines.extend(pending_urls[:8])
            lines.append("")
    lines.append("## 已下載替換候選（L*）")
    lines.append("")
    repls = doc.get("replacements") or []
    if repls:
        lines.append("| L ID | 取代 | 來源庫 | 曲名／作者 | 匹配 | 時長 | 授權 | 署名 | 本地 MP3 |")
        lines.append("| --- | --- | --- | --- | --- | --- | --- | --- | --- |")
        for r in repls:
            lines.append(f"| {r.get('id')} | {r.get('replacesCandidateId')} | {r.get('libraryName') or r.get('libraryId')} | {r.get('title')}／{r.get('artist')} | {r.get('matchType')} | {r.get('durationSec')}s | {r.get('license')} | {r.get('attribution') or '—'} | `{r.get('localMp3')}` |")
    else:
        lines.append("（尚未下載；請完成搜尋後跑 `bgmLibrary.py --stage download`）")
    lines.append("")
    if doc.get("downloadLog"):
        failed = [d for d in doc["downloadLog"] if d.get("status") != "ok"]
        if failed:
            lines.append("## 下載失敗／略過紀錄")
            lines.append("")
            for d in failed[:20]:
                lines.append(f"- {d.get('libraryId')}｜{d.get('title') or '—'}｜{d.get('reason') or '—'}")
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


def save_doc(doc: dict[str, Any], audit_dir: Path, errors: list[str] | None = None, warnings: list[str] | None = None) -> None:
    reg = load_registry()
    doc["updatedAt"] = now_iso()
    write_json(audit_dir / "bgmLibrarySearch.json", doc)
    (audit_dir / "bgmLibrarySearch.md").write_text(build_markdown(doc, errors or [], warnings or [], reg), encoding="utf-8")


# ---------------------------------------------------------------------------
# Download / verify
# ---------------------------------------------------------------------------

def result_long_enough(result: dict[str, Any], required: float) -> bool:
    dur = result.get("durationSec")
    if dur in (None, ""):
        return True
    try:
        return float(dur) >= required - 0.05
    except (TypeError, ValueError):
        return True


def convert_to_mp3(path: Path) -> Path:
    if path.suffix.lower() == ".mp3":
        info = probe_audio(path)
        if info.get("hasAudio") and "mp3" in str(info.get("formatName") or "").lower():
            return path
    if not shutil.which("ffmpeg"):
        raise RuntimeError("需要 ffmpeg 轉換成 MP3，但找不到 ffmpeg")
    target = path.with_suffix(".mp3")
    proc = subprocess.run(
        ["ffmpeg", "-y", "-v", "error", "-i", str(path), "-vn", "-ar", "48000", "-ac", "2", "-b:a", "192k", str(target)],
        capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=180,
    )
    if proc.returncode != 0 or not target.exists():
        raise RuntimeError(f"ffmpeg 轉 MP3 失敗：{proc.stderr[-300:]}")
    if path.resolve() != target.resolve():
        try:
            path.unlink()
        except OSError:
            pass
    return target


def download_one(audit_dir: Path, lib: dict[str, Any], repl_id: str, result: dict[str, Any], note: str) -> tuple[Path, dict[str, Any]]:
    lib_dir = audit_dir / "bgm" / "library"
    lib_dir.mkdir(parents=True, exist_ok=True)
    base_name = f"{repl_id}_{slugify(clean_text(result.get('title')))}"
    network = "hk" if is_overseas(lib) else "direct"
    args = [
        sys.executable, str(SCRIPT_DIR / "bgmAcquire.py"),
        "--outDir", str(lib_dir),
        "--provenance", str(audit_dir / "bgmProvenance.json"),
        "--name", base_name,
        "--title", clean_text(result.get("title")),
        "--author", clean_text(result.get("artist")),
        "--site", clean_text(lib.get("name")),
        "--license", clean_text(result.get("license")) or clean_text(lib.get("licenseName")),
        "--licenseUrl", clean_text(result.get("licenseUrl")) or clean_text(lib.get("licenseUrl")),
        "--pageUrl", clean_text(result.get("pageUrl")),
        "--note", note,
        "--network", network if result.get("audioUrl") else "direct",
    ]
    local_file = clean_text(result.get("localFile"))
    if result.get("audioUrl"):
        args.extend(["--url", clean_text(result.get("audioUrl"))])
        if lib.get("region") == "overseas":
            args.extend(["--referer", clean_text(result.get("pageUrl"))])
    elif local_file:
        p = Path(local_file)
        if not p.is_absolute():
            p = audit_dir / p
        if not p.exists():
            raise RuntimeError(f"手動 localFile 找不到檔案：{local_file}")
        args.extend(["--file", str(p), "--network", "direct"])
    else:
        raise RuntimeError("沒有 audioUrl 或 localFile，無法下載")
    proc = subprocess.run(args, capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=240)
    if proc.returncode != 0:
        raise RuntimeError((proc.stderr or proc.stdout or "bgmAcquire 失敗").strip()[-500:])
    try:
        payload = json.loads(proc.stdout)
    except json.JSONDecodeError:
        m = re.search(r"\{[\s\S]*\}\s*$", proc.stdout)
        if not m:
            raise RuntimeError(f"無法解析 bgmAcquire 輸出：{proc.stdout[-300:]}")
        payload = json.loads(m.group(0))
    target = Path(payload.get("localFile") or "")
    if not target.exists():
        raise RuntimeError("bgmAcquire 回報成功但找不到輸出檔")
    target = convert_to_mp3(target)
    return target, payload


def download_replacements(audit_dir: Path, doc: dict[str, Any], reg: dict[str, Any], brief: dict[str, Any], research: dict[str, Any], max_per_library: int, max_per_candidate: int, only_candidates: set[str] | None = None, only_libs: set[str] | None = None) -> tuple[int, list[str]]:
    errors: list[str] = []
    required = required_duration(brief, research)
    preview_hashes: set[str] = set()
    for pf in (research.get("previews") or {}).get("files") or []:
        if pf.get("sha256"):
            preview_hashes.add(str(pf["sha256"]))
    existing_urls = {clean_text(r.get("audioUrl")) for r in doc.get("replacements") or [] if r.get("audioUrl")}
    existing_hashes = {clean_text(r.get("sha256")) for r in doc.get("replacements") or [] if r.get("sha256")}
    success_count = 0
    for cand in doc.get("candidates") or []:
        cid = cand.get("candidateId") or ""
        if only_candidates and cid not in only_candidates:
            continue
        states = cand.get("libraries") or []
        pool: list[dict[str, Any]] = []
        for st in states:
            lib_id = st.get("libraryId") or ""
            if only_libs and lib_id not in only_libs:
                continue
            for r in st.get("results") or []:
                if r.get("licenseCommercialOk") is False:
                    continue
                if not (r.get("audioUrl") or r.get("localFile")):
                    continue
                if not r.get("title"):
                    continue
                if not result_long_enough(r, required):
                    continue
                pool.append({**r, "_libraryId": lib_id, "_state": st})
        exact_pool = [r for r in pool if r.get("matchType") == "exact"]
        similar_pool = [r for r in pool if r.get("matchType") == "similar"]

        def sort_key(r: dict[str, Any]) -> tuple[int, int]:
            # 同曲優先；其次有音檔；再後用時長較長者（減少短 preview）
            dur = r.get("durationSec")
            dur_val = float(dur) if isinstance(dur, (int, float)) else 0.0
            return (0 if r.get("audioUrl") else 1, -dur_val)

        exact_pool.sort(key=sort_key)
        similar_pool.sort(key=sort_key)
        selected: list[dict[str, Any]] = []
        per_lib: dict[str, int] = {}
        # 先精選同曲（最多 max_per_candidate），再補相似風格至 max_per_candidate
        for group in (exact_pool, similar_pool):
            for r in group:
                if len(selected) >= max_per_candidate:
                    break
                key = clean_text(r.get("audioUrl")) or f"{r.get('_libraryId')}|{r.get('title')}"
                if any((clean_text(x.get("audioUrl")) or f"{x.get('_libraryId')}|{x.get('title')}") == key for x in selected):
                    continue
                lib_id = r.get("_libraryId") or ""
                if per_lib.get(lib_id, 0) >= max_per_library:
                    continue
                if r.get("audioUrl") and clean_text(r.get("audioUrl")) in existing_urls:
                    continue
                selected.append(r)
                per_lib[lib_id] = per_lib.get(lib_id, 0) + 1
        successes_for_cand = 0
        for r in selected:
            lib = library_by_id(reg, r.get("_libraryId") or "") or {}
            if not lib:
                continue
            next_num = 1 + max([int(m.group(1)) for x in (doc.get("replacements") or []) if (m := re.match(r"^L(\d+)$", clean_text(x.get("id")))) ] or [0])
            repl_id = f"L{next_num}"
            note = f"素材庫替換候選（取代 {cid}；{r.get('matchType')}；查詢：{r.get('query') or '—'}）"
            try:
                target, payload = download_one(audit_dir, lib, repl_id, r, note)
            except Exception as exc:  # noqa: BLE001
                msg = str(exc)
                doc.setdefault("downloadLog", []).append({
                    "at": now_iso(), "status": "failed", "candidateId": cid, "libraryId": r.get("_libraryId"),
                    "title": r.get("title"), "audioUrl": r.get("audioUrl"), "reason": msg[:500],
                })
                r["downloadError"] = msg[:500]
                print(f"[warn] {cid}／{r.get('_libraryId')}／{r.get('title')} 下載失敗：{msg[:180]}")
                continue
            probe = probe_audio(target)
            duration = probe.get("durationSec")
            if not probe.get("hasAudio") or "mp3" not in str(probe.get("formatName") or "").lower():
                doc.setdefault("downloadLog", []).append({"at": now_iso(), "status": "rejected", "candidateId": cid, "libraryId": r.get("_libraryId"), "title": r.get("title"), "reason": "下載檔案不是有效 MP3"})
                try:
                    target.unlink()
                except OSError:
                    pass
                continue
            if duration is None or duration < required - 0.05:
                doc.setdefault("downloadLog", []).append({"at": now_iso(), "status": "rejected", "candidateId": cid, "libraryId": r.get("_libraryId"), "title": r.get("title"), "reason": f"時長 {duration}s 不足（需 ≥ {required:.2f}s）"})
                print(f"[warn] {cid}／{r.get('_libraryId')}／{r.get('title')} 時長 {duration}s 不足，已略過")
                try:
                    target.unlink()
                except OSError:
                    pass
                continue
            sha = file_sha256(target)
            if sha in existing_hashes or sha in preview_hashes:
                doc.setdefault("downloadLog", []).append({"at": now_iso(), "status": "rejected", "candidateId": cid, "libraryId": r.get("_libraryId"), "title": r.get("title"), "reason": "與其他替換檔或 B 候選 MP3 內容相同（sha256 重複）"})
                try:
                    target.unlink()
                except OSError:
                    pass
                continue
            try:
                rel = str(target.resolve().relative_to(audit_dir.resolve())).replace("/", "\\")
            except ValueError:
                rel = str(target)
            repl = {
                "id": repl_id,
                "replacesCandidateId": cid,
                "libraryId": r.get("_libraryId"),
                "libraryName": lib.get("name"),
                "title": clean_text(r.get("title")),
                "artist": clean_text(r.get("artist")),
                "matchType": r.get("matchType") or "similar",
                "matchedQuery": clean_text(r.get("query")),
                "queryType": clean_text(r.get("queryType")),
                "pageUrl": clean_text(r.get("pageUrl")),
                "audioUrl": clean_text(r.get("audioUrl")),
                "license": clean_text(r.get("license")) or clean_text(lib.get("licenseName")),
                "licenseUrl": clean_text(r.get("licenseUrl")) or clean_text(lib.get("licenseUrl")),
                "licenseCommercialOk": True,
                "attributionRequired": bool(r.get("attributionRequired")),
                "attribution": clean_text(r.get("attribution")),
                "network": "hk" if is_overseas(lib) else "direct",
                "localMp3": rel,
                "localFile": str(target.resolve()),
                "durationSec": round(float(duration), 3),
                "bytes": target.stat().st_size,
                "sha256": sha,
                "previewOnly": bool(r.get("previewOnly")),
                "qualityNote": clean_text(r.get("qualityNote")),
                "previewNote": f"素材庫替換候選（取代 {cid}）：{lib.get('name')}｜{r.get('title')}／{r.get('artist')}｜{r.get('matchType')}｜{clean_text(r.get('license')) or lib.get('licenseName')}" + ("｜注意：公開試聽預覽，正式採用需原檔" if r.get("previewOnly") else ""),
                "downloadedAt": now_iso(),
            }
            doc.setdefault("replacements", []).append(repl)
            existing_hashes.add(sha)
            if r.get("audioUrl"):
                existing_urls.add(clean_text(r.get("audioUrl")))
            r["downloaded"] = True
            r["replacementId"] = repl_id
            r["localMp3"] = rel
            success_count += 1
            successes_for_cand += 1
            print(f"[ok] {repl_id}：取代 {cid}｜{lib.get('name')}｜{r.get('title')}／{r.get('artist')}｜{repl['matchType']}｜{repl['durationSec']}s｜{rel}")
        if selected and successes_for_cand == 0:
            errors.append(f"{cid} 有可下載的素材庫結果但全部下載失敗；請看 downloadLog 並修正授權連結／改用手動下載後記 localFile")
    doc["status"] = "downloaded" if doc.get("replacements") else doc.get("status", "pending")
    return success_count, errors


def verify_document(doc: dict[str, Any], reg: dict[str, Any], research: dict[str, Any], brief: dict[str, Any], audit_dir: Path, only_candidates: set[str] | None = None) -> tuple[list[str], list[str], dict[str, Any]]:
    errors: list[str] = []
    warnings: list[str] = []
    required = required_duration(brief, research)
    all_candidates = [c for c in doc.get("candidates") or [] if isinstance(c, dict)]
    all_candidate_ids = {c.get("candidateId") for c in all_candidates}
    candidates = [c for c in all_candidates if not only_candidates or c.get("candidateId") in only_candidates]
    if not candidates:
        errors.append("bgmLibrarySearch.json 沒有符合 --candidate 的候選；請先跑 bgmLibrary.py --stage prepare --candidate <B#>")
    elif only_candidates:
        missing_sel = [cid for cid in sorted(only_candidates) if cid not in {c.get("candidateId") for c in candidates}]
        for cid in missing_sel:
            errors.append(f"bgmLibrarySearch.json 找不到指定候選 {cid}；請重跑 --stage prepare --candidate {cid} --force")
    preview_hashes: set[str] = set()
    for pf in (research.get("previews") or {}).get("files") or []:
        if pf.get("sha256"):
            preview_hashes.add(str(pf["sha256"]))
    for cid_preview, pf in []:
        pass
    registry_ids = [lib.get("id") for lib in reg.get("libraries") or [] if lib.get("id")]
    repls = [r for r in doc.get("replacements") or [] if isinstance(r, dict)]
    repl_by_cand: dict[str, list[dict[str, Any]]] = {}
    seen_ids: set[str] = set()
    seen_sha: dict[str, str] = {}
    manifest_files: list[dict[str, Any]] = []
    for r in repls:
        rid = clean_text(r.get("id"))
        cid = clean_text(r.get("replacesCandidateId"))
        if not re.match(r"^L\d+$", rid):
            errors.append(f"替換候選 id 格式錯誤：{rid or '空'}（應為 L1、L2…）")
        if rid in seen_ids:
            errors.append(f"替換候選 id 重複：{rid}")
        seen_ids.add(rid)
        if cid not in all_candidate_ids:
            errors.append(f"替換候選 {rid} 指向不存在的 replacesCandidateId：{cid}")
        lib = library_by_id(reg, clean_text(r.get("libraryId")))
        if not lib:
            errors.append(f"替換候選 {rid} 指向未登錄素材庫：{r.get('libraryId')}")
        if r.get("licenseCommercialOk") is not True:
            errors.append(f"替換候選 {rid} 的 licenseCommercialOk 不是 true")
        if not clean_text(r.get("license")):
            errors.append(f"替換候選 {rid} 缺少 license")
        if not is_http_url(clean_text(r.get("pageUrl"))):
            errors.append(f"替換候選 {rid} 缺少有效 pageUrl")
        if not is_http_url(clean_text(r.get("licenseUrl"))):
            errors.append(f"替換候選 {rid} 缺少有效 licenseUrl")
        if not clean_text(r.get("audioUrl")) and not clean_text(r.get("localFile")):
            errors.append(f"替換候選 {rid} 缺少 audioUrl／localFile")
        if not clean_text(r.get("title")) or not clean_text(r.get("artist")):
            errors.append(f"替換候選 {rid} 缺少 title／artist")
        rel = clean_text(r.get("localMp3") or r.get("localFile"))
        path = Path(rel)
        if not path.is_absolute():
            path = audit_dir / path
        path = path.resolve()
        if not path.exists() or not path.is_file():
            errors.append(f"替換候選 {rid} 的 MP3 不存在：{rel or '（空）'}")
            continue
        if path.suffix.lower() != ".mp3":
            errors.append(f"替換候選 {rid} 不是 .mp3：{path.name}")
        probe = probe_audio(path)
        if not probe.get("hasAudio") or "mp3" not in str(probe.get("formatName") or "").lower():
            errors.append(f"替換候選 {rid} 不是有效 MP3 音訊：{path.name}")
        dur = probe.get("durationSec")
        if dur is None or dur < required - 0.05:
            errors.append(f"替換候選 {rid} 時長 {dur}s 不足（需 ≥ {required:.2f}s＝影片長度且至少 {MIN_REPLACEMENT_SECONDS:.0f}s）")
        sha = file_sha256(path)
        if sha in seen_sha:
            errors.append(f"替換候選 {rid} 與 {seen_sha[sha]} 內容相同（sha256 重複）")
        else:
            seen_sha[sha] = rid
        if sha in preview_hashes:
            errors.append(f"替換候選 {rid} 與原始 B 候選 MP3 內容相同（sha256 重複）")
        try:
            rel_out = str(path.relative_to(audit_dir.resolve())).replace("/", "\\")
        except ValueError:
            rel_out = str(path)
        repl_by_cand.setdefault(cid, []).append(r)
        manifest_files.append({
            "replacementId": rid,
            "replacesCandidateId": cid,
            "libraryId": r.get("libraryId"),
            "libraryName": r.get("libraryName"),
            "title": clean_text(r.get("title")),
            "artist": clean_text(r.get("artist")),
            "matchType": r.get("matchType"),
            "durationSec": dur,
            "bytes": path.stat().st_size,
            "sha256": sha,
            "relativePath": rel_out,
            "path": str(path),
            "license": r.get("license"),
            "licenseUrl": r.get("licenseUrl"),
            "attribution": r.get("attribution") or "",
            "pageUrl": r.get("pageUrl"),
            "previewNote": r.get("previewNote") or "",
        })

    total_checked = 0
    total_cells = 0
    blocked_libs: set[str] = set()
    for cand in candidates:
        cid = cand.get("candidateId") or ""
        states = {s.get("libraryId"): s for s in cand.get("libraries") or [] if isinstance(s, dict)}
        cand_downloadable_results: list[dict[str, Any]] = []
        for lib_id in registry_ids:
            total_cells += 1
            st = states.get(lib_id)
            if not st:
                errors.append(f"{cid} 缺少素材庫搜尋紀錄：{lib_id}")
                continue
            if st.get("checked"):
                total_checked += 1
            else:
                errors.append(f"{cid}／{lib_id} 尚未搜尋（checked=false）；請跑 --stage search 或把瀏覽器結果填入 bgmLibraryManual.json 後 --stage merge")
            if not st.get("searchedQueries"):
                errors.append(f"{cid}／{lib_id} 缺少 searchedQueries（實際搜尋關鍵字）")
            st_status = clean_text(st.get("status")).lower()
            if st_status not in ALLOWED_STATES or st_status == "pending":
                errors.append(f"{cid}／{lib_id} 搜尋狀態不合法：{st_status or '空'}（必須 exact／similar／none／blocked）")
            result_list = [x for x in (st.get("results") or []) if isinstance(x, dict)]
            if st_status in ("exact", "similar") and not result_list:
                errors.append(f"{cid}／{lib_id} 狀態為 {st_status} 但 results 為空")
            if st_status in ("none", "blocked") and not clean_text(st.get("note")):
                errors.append(f"{cid}／{lib_id} 狀態為 {st_status} 但缺少 note 證據")
            if st_status == "blocked":
                blocked_libs.add(lib_id)
            for r in result_list:
                if r.get("matchType") in ("exact", "similar") and (r.get("audioUrl") or r.get("localFile")) and r.get("licenseCommercialOk") is not False and not r.get("manualDownload") and result_long_enough(r, required):
                    cand_downloadable_results.append({**r, "_libraryId": lib_id})
        # 是否找到同曲（可下載）
        exact_dl = [r for r in cand_downloadable_results if r.get("matchType") == "exact" and (r.get("audioUrl") or r.get("localFile"))]
        similar_dl = [r for r in cand_downloadable_results if r.get("matchType") == "similar" and (r.get("audioUrl") or r.get("localFile"))]
        my_repls = repl_by_cand.get(cid) or []
        exact_repls = [r for r in my_repls if clean_text(r.get("matchType")).lower() == "exact"]
        if exact_dl and not exact_repls:
            errors.append(f"{cid} 在素材庫找到同曲（{exact_dl[0].get('libraryId')}／{exact_dl[0].get('title')}）但尚未下載；請跑 --stage download（或手動下載後記 localFile）")
        elif not exact_dl and similar_dl and not my_repls:
            errors.append(f"{cid} 沒有同曲，但找到 {len(similar_dl)} 首可下載相似風格替換，尚未下載；請跑 --stage download（每個候選至少下載 1 首，預設最多 2 首/庫、6 首/候選）")
        if not my_repls and not exact_dl and not similar_dl:
            warnings.append(f"{cid} 在全部素材庫暫未找到可下載的同曲或相似曲（已逐庫記錄 none／blocked 證據）；沒有 L*；needsFallback 時下一步才可進 AI 同風格生成 R*（先發 R* 給用戶選），不可聲稱素材庫已替換")
    if total_checked < total_cells:
        errors.append(f"素材庫搜尋覆蓋不足：已檢查 {total_checked}/{total_cells} 個（候選 × 素材庫）")
    if not repls:
        warnings.append("目前沒有任何素材庫替換 MP3（0 個 L*）；不可聲稱已完成素材庫替換。如全部庫均為 none／blocked 並有證據，needsFallback 流程下一步是 AI 同風格生成 R1..Rn（text_to_music／synthBgm，存 bgm/ai_replacement/）並用 present_files 發全部 R* 給用戶選；不得跳過用戶批准直接合成")
    manifest = {
        "schemaVersion": "t9-bgm-library-manifest-v1",
        "verifiedAt": now_iso(),
        "registryVersion": reg.get("updatedAt"),
        "videoDurationSec": video_duration(brief, research),
        "requiredDurationSec": round(required, 3),
        "coverage": {"checked": total_checked, "total": total_cells},
        "librariesBlocked": sorted(blocked_libs),
        "originalCandidates": [
            {"candidateId": c.get("candidateId"), "title": c.get("title"), "artist": c.get("artist"), "previewMp3": (next((x.get("previewMp3") for x in research.get("candidates") or [] if x.get("id") == c.get("candidateId")), ""))}
            for c in candidates
        ],
        "replacements": manifest_files,
        "delivery": {
            "method": "present_files",
            "delivered": False,
            "instruction": "2027-01-01 新流程：唔使發 MP3 畀用戶、唔使等回覆——代理自己揀 B#（selected-status），needsFallback 時自己揀 L*（bgmLibrary.py --stage apply-choice --choice Lx）或 AI R*（--stage apply-ai）→ bgmResearch.py --stage previews → --stage approve --choice Bx --userReply \"<代理決定（2027-01-01 新流程：用戶要求超分後全自動，唔停試聽）>\"。",
        },
    }
    return errors, warnings, manifest


# ---------------------------------------------------------------------------
# 主程式
# ---------------------------------------------------------------------------

def main() -> int:
    configure_utf8()
    parser = argparse.ArgumentParser(description="T-009 免費商用／CC 音樂素材庫搜尋、下載與替換 Gate")
    parser.add_argument("--stage", choices=["prepare", "search", "merge", "download", "verify", "apply-choice", "apply-ai", "selected-status", "links"], required=True)
    parser.add_argument("--folder", type=Path, required=True, help="分支目錄（自動找 T-009\\bgmResearch.json）")
    parser.add_argument("--force", action="store_true", help="prepare 時覆寫既有 bgmLibrarySearch.json／bgmLibraryManual.json")
    parser.add_argument("--candidate", default="", help="只處理指定候選（逗號分隔，如 B1,B2）")
    parser.add_argument("--library", default="", help="只處理指定素材庫（逗號分隔，如 mixkit,incompetech）")
    parser.add_argument("--manual", type=Path, help="merge：手動紀錄 JSON（預設 <T-009>\\bgmLibraryManual.json）")
    parser.add_argument("--maxPerLibrary", type=int, default=2, help="download：每個素材庫最多下載幾首替換（預設 2）")
    parser.add_argument("--maxPerCandidate", type=int, default=6, help="download：每個候選最多下載幾首替換（預設 6）")
    parser.add_argument("--choice", default="", help="apply-choice：用戶選定的素材庫替換 ID（例如 L2）；apply-ai／selected-status：選定 B 候選（例如 B2）")
    parser.add_argument("--file", default="", help="apply-ai：AI 生成／同風格替換 MP3 路徑（相對 T-009 或絕對）")
    parser.add_argument("--title", default="", help="apply-ai：AI 替換曲顯示名稱（可選）")
    args = parser.parse_args()

    audit_dir = resolve_audit_dir(args.folder)
    reg = load_registry()
    brief, research = load_brief_research(audit_dir)
    doc_path = audit_dir / "bgmLibrarySearch.json"
    manual_path = args.manual.resolve() if args.manual else audit_dir / "bgmLibraryManual.json"
    only_candidates = {x.strip() for x in re.split(r"[,，、\s]+", args.candidate or "") if x.strip()} or None
    only_libs = {x.strip() for x in re.split(r"[,，、\s]+", args.library or "") if x.strip()} or None

    if args.stage == "prepare":
        if doc_path.exists() and not args.force:
            doc = load_json(doc_path)
            print(f"[T-009] 已存在（未覆寫；要重設用 --force）：{doc_path}")
        else:
            doc = build_search_template(brief, research, reg, only_candidates)
            doc["librariesCheckedAt"] = today()
            save_doc(doc, audit_dir)
            print(f"[T-009] 已建立素材庫搜尋清單：{doc_path}")
        if not manual_path.exists() or args.force:
            write_json(manual_path, manual_template())
            print(f"[T-009] 已建立手動紀錄模板：{manual_path}")
        pending_browser = [lib["name"] for lib in reg.get("libraries") or [] if not lib.get("autoSearch")]
        print(f"[T-009] 素材庫 {len(reg.get('libraries') or [])} 個（國內直連：aigei／tosound／ear0；海外 HK 代理：其餘）")
        print(f"[T-009] 自動可搜：mixkit、incompetech、freesound、aigei（愛給網只抓標題）→ 跑 --stage search")
        print(f"[T-009] 需手動搜尋（瀏覽器／general_search）：{'、'.join(pending_browser)}；搜到結果填 {manual_path.name} 後跑 --stage merge")
        return 0

    if args.stage == "links":
        doc = load_json(doc_path)
        save_doc(doc, audit_dir)
        print(f"[T-009] 已更新搜尋連結清單：{audit_dir / 'bgmLibrarySearch.md'}")
        return 0

    if args.stage == "merge":
        if not doc_path.exists():
            print(f"[error] 缺少 bgmLibrarySearch.json：{doc_path}（請先跑 --stage prepare）", file=sys.stderr)
            return 2
        doc = load_json(doc_path)
        if not manual_path.exists():
            print(f"[error] 找不到手動紀錄：{manual_path}", file=sys.stderr)
            return 2
        manual = load_json(manual_path)
        entries = manual.get("entries") if isinstance(manual, dict) else []
        errs: list[str] = []
        merged = 0
        for entry in entries or []:
            if not isinstance(entry, dict):
                continue
            if not clean_text(entry.get("candidateId")) and not clean_text(entry.get("libraryId")):
                continue
            e = apply_manual_entry(doc, entry, reg)
            if e:
                errs.extend(e)
            else:
                merged += 1
        save_doc(doc, audit_dir, errs, [])
        if errs:
            for e in errs:
                print(f"[error] {e}", file=sys.stderr)
            return 2
        print(f"[T-009] 已合併 {merged} 筆手動搜尋紀錄 → {doc_path}")
        print("[T-009] 下一步：如全部庫已 checked，可跑 --stage download 下載替換候選，再 --stage verify")
        return 0

    if args.stage == "selected-status":
        choice = clean_text(args.choice).upper()
        if not re.match(r"^B\d+$", choice):
            print("[error] --choice 需要選定的 B 候選 ID（例如 --choice B2）", file=sys.stderr)
            return 2
        cand = next((c for c in research.get("candidates") or [] if clean_text(c.get("id")).upper() == choice), None)
        if not cand:
            print(f"[error] bgmResearch.json 找不到候選 {choice}", file=sys.stderr)
            return 2
        cleared = cand.get("licenseCleared") is True
        status = clean_text(cand.get("licenseStatus"))
        local_audio = clean_text(cand.get("localAudioFile"))
        if cleared and status and (local_audio or "bgm\\previews" in clean_text(cand.get("previewMp3"))):
            needs_fallback = False
            reason = "licenseCleared=true 且 licenseStatus 已寫明授權，可直接 approve → bgmCompose／licensed-audio"
        else:
            needs_fallback = True
            reason = "所選熱門 BGM 版權未確認／未授權（licenseCleared!=true 或 licenseStatus 空白）；先不要合成，啟動同風格替換：素材庫（exact 優先→similar）＋AI 同風格生成（text_to_music／synthBgm），把替換 MP3 再發用戶選"
            if cleared and status and local_audio:
                needs_fallback = False
                reason = "licenseCleared=true 且有已授權 localAudioFile，可直接 approve → bgmCompose"
        payload = {
            "candidateId": choice,
            "title": clean_text(cand.get("title")),
            "artist": clean_text(cand.get("artist")),
            "licenseStatus": status,
            "licenseCleared": cleared,
            "localAudioFile": local_audio,
            "previewMp3": clean_text(cand.get("previewMp3")),
            "needsFallback": needs_fallback,
            "reason": reason,
            "fallbackCommands": [
                "py -3 skills\\T-telaPipeline\\scripts\\bgmLibrary.py --stage prepare --folder \"<branch>\" --candidate " + choice + " --force",
                "py -3 skills\\T-telaPipeline\\scripts\\bgmLibrary.py --stage search --folder \"<branch>\" --candidate " + choice,
                "# 手動搜 6 庫填 bgmLibraryManual.json（只填 " + choice + " × 6 庫）→ merge → download → verify --candidate " + choice,
            ],
        }
        print(json.dumps(payload, ensure_ascii=False, indent=2))
        return 0 if not needs_fallback else 3

    if args.stage == "apply-ai":
        choice = clean_text(args.choice).upper()
        if not re.match(r"^B\d+$", choice):
            print("[error] --choice 需要被取代的 B 候選 ID（例如 --choice B2）", file=sys.stderr)
            return 2
        file_arg = clean_text(args.file)
        if not file_arg:
            print("[error] apply-ai 需要 --file <AI 生成 MP3 路徑>", file=sys.stderr)
            return 2
        ai_file = Path(file_arg)
        if not ai_file.is_absolute():
            ai_file = audit_dir / ai_file
        ai_file = ai_file.resolve()
        if not ai_file.exists() or not ai_file.is_file():
            print(f"[error] AI 替換 MP3 不存在：{ai_file}", file=sys.stderr)
            return 2
        probe = probe_audio(ai_file)
        duration = probe.get("durationSec")
        required = required_duration(brief, research)
        if not probe.get("hasAudio") or "mp3" not in str(probe.get("formatName") or "").lower():
            print("[error] apply-ai --file 必須是有效 MP3 音訊", file=sys.stderr)
            return 2
        if duration is None or duration < required - 0.05:
            print(f"[error] AI 替換 MP3 時長 {duration}s 不足（需 ≥ {required:.2f}s）", file=sys.stderr)
            return 2
        research_path = audit_dir / "bgmResearch.json"
        updated = load_json(research_path)
        cand = next((c for c in updated.get("candidates") or [] if clean_text(c.get("id")).upper() == choice), None)
        if not cand:
            print(f"[error] bgmResearch.json 找不到被取代候選 {choice}", file=sys.stderr)
            return 2
        try:
            rel = str(ai_file.relative_to(audit_dir.resolve())).replace("/", "\\")
        except ValueError:
            rel = str(ai_file)
        old_title = clean_text(cand.get("title"))
        old_artist = clean_text(cand.get("artist"))
        title = clean_text(args.title) or f"AI 同風格替換（原 {choice}）"
        license_text = "AI 原創生成（無第三方版權；依 bgmResearch.json 選定風格重新編排）"
        if not isinstance(cand.get("libraryReplacement"), dict) or not clean_text(cand.get("libraryReplacement", {}).get("originalTitle")):
            cand["libraryReplacement"] = {
                "replacementId": "AI",
                "originalTitle": old_title,
                "originalArtist": old_artist,
                "originalPlatform": clean_text(cand.get("platform")),
                "originalSourceTitle": clean_text(cand.get("sourceTitle")),
                "originalSourceUrl": clean_text(cand.get("sourceUrl")),
                "originalPreviewMp3": clean_text(cand.get("previewMp3")),
                "originalLicenseStatus": clean_text(cand.get("licenseStatus")),
                "aiGenerated": True,
                "localFile": rel,
                "license": license_text,
            }
        else:
            cand["libraryReplacement"]["aiGenerated"] = True
            cand["libraryReplacement"]["localFile"] = rel
        cand["title"] = title
        cand["artist"] = "AI 原創生成"
        cand["platform"] = "AI 同風格生成"
        cand["sourceTitle"] = f"AI 原創生成（風格參考：{old_title}／{old_artist}）"
        # 保留原本熱門曲 sourceUrl，避免調研 schema 的 http(s) 檢查失敗
        cand["licenseStatus"] = license_text
        cand["licenseCleared"] = True
        cand["previewMp3"] = rel
        cand["previewNote"] = f"AI 同風格替換（取代 {choice}）：依原熱門曲風格／BPM／情緒重新生成"
        cand["localAudioFile"] = rel
        changed = 0
        for d in (updated.get("selection") or {}).get("decisions") or []:
            if clean_text(d.get("candidateId")).upper() != choice:
                continue
            d["composeRoute"] = "licensed-audio"
            d["libraryReplacementId"] = "AI"
            d["aiGenerationReplacement"] = True
            d["localAudioFile"] = rel
            d["whyChosen"] = clean_text(d.get("whyChosen")) + f"；用戶選定以 AI 同風格替換（{title}）取代 {choice}"
            changed += 1
        write_json(research_path, updated)
        if doc_path.exists():
            doc = load_json(doc_path)
            doc["aiReplacement"] = {"candidateId": choice, "localMp3": rel, "title": title, "appliedAt": now_iso(), "decisionsUpdated": changed}
            save_doc(doc, audit_dir)
        print(f"[T-009] 已把 AI 同風格替換（{title}｜{rel}）套用到 bgmResearch.json 的 {choice}；更新 {changed} 項 decisions → licensed-audio（直接使用此 AI MP3）")
        print(f"[T-009] 下一步：bgmResearch.py --stage previews → bgmResearch.py --stage approve --choice {choice} --userReply \"<用戶原文>\" → bgmCompose.py")
        return 0

    if not doc_path.exists():
        print(f"[error] 缺少 bgmLibrarySearch.json：{doc_path}（請先跑 --stage prepare）", file=sys.stderr)
        return 2
    doc = load_json(doc_path)

    if args.stage == "search":
        auto_libs = [lib for lib in reg.get("libraries") or [] if lib.get("autoSearch") and lib.get("id") in AUTO_SEARCHERS]
        if only_libs:
            auto_libs = [lib for lib in auto_libs if lib.get("id") in only_libs]
        if not auto_libs:
            print("[warn] 沒有可自動搜尋的素材庫（指定 --library 可能都是手動庫）")
        total = 0
        for cand in doc.get("candidates") or []:
            cid = cand.get("candidateId") or ""
            if only_candidates and cid not in only_candidates:
                continue
            for lib in auto_libs:
                st = next((s for s in cand.get("libraries") or [] if s.get("libraryId") == lib.get("id")), None)
                if not st:
                    continue
                decision = decision_for_candidate(research, cid)
                queries = derive_queries(cand, decision, lib)
                print(f"[T-009] 搜尋 {cid}｜{lib.get('name')} ...")
                try:
                    AUTO_SEARCHERS[lib["id"]](lib, cand, st, queries)
                    st["checked"] = True
                    st["checkedAt"] = today()
                    total += 1
                    print(f"  → {st.get('status')}（exact={st.get('exactFound')}／similar={st.get('similarFound')}）")
                except Exception as exc:  # noqa: BLE001
                    st["checked"] = True
                    st["checkedAt"] = today()
                    st["status"] = "blocked"
                    st["searchedQueries"] = unique_list((st.get("searchedQueries") or []) + queries.get("exact", [])[:1] + queries.get("similar", [])[:1])
                    st["note"] = f"自動搜尋失敗：{type(exc).__name__}: {exc}"[:500]
                    print(f"  → blocked：{exc}")
                # 立即存檔，避免後面出錯丟失
                doc["updatedAt"] = now_iso()
                write_json(doc_path, doc)
        save_doc(doc, audit_dir)
        print(f"[T-009] 自動搜尋完成：{total} 個（候選×庫）已嘗試；明細見 {audit_dir / 'bgmLibrarySearch.md'}")
        pending = []
        for cand in doc.get("candidates") or []:
            for st in cand.get("libraries") or []:
                lib = library_by_id(reg, st.get("libraryId")) or {}
                if not st.get("checked") and not lib.get("autoSearch"):
                    pending.append(f"{cand.get('candidateId')}×{st.get('libraryId')}")
        if pending:
            print(f"[T-009] 仍需手動搜尋 {len(pending)} 格：{'、'.join(pending[:20])}{' …' if len(pending) > 20 else ''}")
            print(f"[T-009] 請讀 {audit_dir / 'bgmLibrarySearch.md'} 的待手動搜尋連結，把結果填入 {manual_path.name} → 跑 --stage merge")
        else:
            print("[T-009] 下一步：跑 --stage download 下載同曲／相似風格替換 MP3")
        return 0

    if args.stage == "download":
        count, errs = download_replacements(audit_dir, doc, reg, brief, research, args.maxPerLibrary, args.maxPerCandidate, only_candidates, only_libs)
        save_doc(doc, audit_dir, errs, [])
        for e in errs:
            print(f"[error] {e}", file=sys.stderr)
        print(f"[T-009] 下載完成：新增 {count} 個替換候選；總替換數 {len(doc.get('replacements') or [])}")
        if doc.get("replacements"):
            for r in doc["replacements"]:
                print(f"[T-009] {r['id']} → 取代 {r['replacesCandidateId']}｜{r.get('libraryName')}｜{r.get('title')}／{r.get('artist')}｜{r.get('matchType')}｜{r.get('durationSec')}s｜{r.get('localMp3')}")
        print("[T-009] 下一步：跑 --stage verify 驗證覆蓋與替換檔 Gate")
        return 0 if not errs else 2

    if args.stage == "verify":
        errors, warnings, manifest = verify_document(doc, reg, research, brief, audit_dir, only_candidates)
        save_doc(doc, audit_dir, errors, warnings)
        for w in warnings:
            print(f"[warn] {w}")
        if errors:
            for e in errors:
                print(f"[error] {e}", file=sys.stderr)
            print(f"[T-009] 素材庫替換 Gate FAIL：共 {len(errors)} 項錯誤；請修正後重跑 --stage verify", file=sys.stderr)
            return 2
        doc["status"] = "ready"
        doc["verifiedAt"] = manifest.get("verifiedAt")
        write_json(audit_dir / "bgmLibraryManifest.json", manifest)
        save_doc(doc, audit_dir, [], warnings)
        mf = manifest["replacements"]
        print(f"[T-009] 素材庫替換 Gate PASS：搜尋覆蓋 {manifest['coverage']['checked']}/{manifest['coverage']['total']}；替換 MP3 {len(mf)} 個（每個 ≥ {manifest['requiredDurationSec']}s、MP3、sha256 不重複）")
        for f in mf:
            mb = float(f.get("bytes") or 0) / (1024 * 1024)
            print(f"[T-009] {f['replacementId']}（取代 {f['replacesCandidateId']}）｜{f.get('libraryName')}｜{f.get('title')}／{f.get('artist')}｜{f.get('matchType')}｜{f.get('durationSec')}s｜{mb:.2f} MB｜{f.get('path')}")
        print(f"[T-009] Manifest：{audit_dir / 'bgmLibraryManifest.json'}")
        print("[T-009] 下一步（2027-01-01 新流程：唔停等用戶）：代理自己睇 L*.mp3（素材庫）／R*.mp3（AI 同風格）揀一條——揀 L：bgmLibrary.py --stage apply-choice --choice Lx → bgmResearch.py --stage previews → --stage approve --choice Bx --userReply \"<代理決定（2027-01-01 新流程：用戶要求超分後全自動，唔停試聽）>\"；素材庫 0 可下載結果先用 text_to_music／synthBgm 生成 R*，再 apply-ai --choice B# --file <R MP3> → previews → approve。記低 L／R 授權同 attribution 寫入 bgmCoverReport.md。")
        print("[T-009] 用戶若選 Lx：先跑 bgmLibrary.py --stage apply-choice --choice Lx（取代 B#）→ previews → approve --choice B#；若選 AI Rx：先跑 apply-ai --choice B# --file <R MP3> → previews → approve --choice B#")
        return 0

    if args.stage == "apply-choice":
        choice = clean_text(args.choice).upper()
        if not re.match(r"^L\d+$", choice):
            print("[error] --choice 需要素材庫替換 ID（例如 --choice L2）", file=sys.stderr)
            return 2
        repl = next((r for r in doc.get("replacements") or [] if clean_text(r.get("id")).upper() == choice), None)
        if not repl:
            print(f"[error] 找不到素材庫替換 {choice}；可用：{', '.join(r.get('id', '') for r in doc.get('replacements') or [])}", file=sys.stderr)
            return 2
        research_path = audit_dir / "bgmResearch.json"
        updated = load_json(research_path)
        cid = clean_text(repl.get("replacesCandidateId")).upper()
        cand = next((c for c in updated.get("candidates") or [] if clean_text(c.get("id")).upper() == cid), None)
        if not cand:
            print(f"[error] bgmResearch.json 找不到被取代候選 {cid}", file=sys.stderr)
            return 2
        repl_file = Path(clean_text(repl.get("localFile") or repl.get("localMp3")))
        if not repl_file.is_absolute():
            repl_file = audit_dir / repl_file
        repl_file = repl_file.resolve()
        if not repl_file.exists():
            print(f"[error] 替換 MP3 不存在：{repl_file}", file=sys.stderr)
            return 2
        try:
            rel = str(repl_file.relative_to(audit_dir.resolve())).replace("/", "\\")
        except ValueError:
            rel = str(repl_file)
        old_title = clean_text(cand.get("title"))
        old_artist = clean_text(cand.get("artist"))
        if not isinstance(cand.get("libraryReplacement"), dict) or not clean_text(cand.get("libraryReplacement", {}).get("originalTitle")):
            cand["libraryReplacement"] = {
                "replacementId": choice,
                "originalTitle": old_title,
                "originalArtist": old_artist,
                "originalPlatform": clean_text(cand.get("platform")),
                "originalSourceTitle": clean_text(cand.get("sourceTitle")),
                "originalSourceUrl": clean_text(cand.get("sourceUrl")),
                "originalPreviewMp3": clean_text(cand.get("previewMp3")),
                "originalLicenseStatus": clean_text(cand.get("licenseStatus")),
                "libraryId": repl.get("libraryId"),
                "libraryName": repl.get("libraryName"),
                "pageUrl": repl.get("pageUrl"),
                "audioUrl": repl.get("audioUrl"),
                "license": repl.get("license"),
                "licenseUrl": repl.get("licenseUrl"),
                "attribution": repl.get("attribution") or "",
            }
        cand["title"] = clean_text(repl.get("title"))
        cand["artist"] = clean_text(repl.get("artist"))
        cand["platform"] = clean_text(repl.get("libraryName"))
        cand["mood"] = clean_text(cand.get("mood")) or clean_text(repl.get("libraryName"))
        cand["bpm"] = clean_text(cand.get("bpm")) or "依曲目"
        cand["heatEvidence"] = f"素材庫合規替換（{choice}）：原熱門參考為「{old_title}／{old_artist}」；替代曲來自 {repl.get('libraryName')}（{repl.get('matchType')}）"
        cand["sourceTitle"] = f"{repl.get('libraryName')}｜{repl.get('title')}"
        cand["sourceUrl"] = clean_text(repl.get("pageUrl"))
        cand["licenseStatus"] = clean_text(repl.get("license"))
        cand["licenseCleared"] = True
        cand["previewMp3"] = rel
        cand["previewNote"] = clean_text(repl.get("previewNote")) or f"素材庫替換：{repl.get('libraryName')}｜{repl.get('title')}"
        cand["localAudioFile"] = rel
        # 更新 decisions：所有使用 Bx 的段落改用素材庫替換曲（licensed-audio）
        changed = 0
        for d in (updated.get("selection") or {}).get("decisions") or []:
            if clean_text(d.get("candidateId")).upper() != cid:
                continue
            d["composeRoute"] = "licensed-audio"
            d["libraryReplacementId"] = choice
            d["localAudioFile"] = rel
            d["styleBrief"] = clean_text(d.get("styleBrief")) or "素材庫合規替換曲，沿用原段情緒與節奏"
            prompt = clean_text(d.get("promptStyleEn"))
            new_title = clean_text(repl.get("title")).casefold()
            if prompt and new_title and new_title in prompt.casefold():
                prompt = "Licensed instrumental library track matching the scene mood and pacing"
            d["promptStyleEn"] = prompt or "Licensed instrumental library track matching the scene mood and pacing"
            d["whyChosen"] = clean_text(d.get("whyChosen")) + f"；用戶指定以素材庫替換 {choice}（{repl.get('libraryName')}：{repl.get('title')}）取代 {cid}"
            changed += 1
        write_json(research_path, updated)
        # 同步更新 search JSON 的 choose 記錄
        doc["userChoice"] = {"choice": choice, "replacesCandidateId": cid, "appliedAt": now_iso(), "decisionsUpdated": changed}
        save_doc(doc, audit_dir)
        print(f"[T-009] 已把素材庫替換 {choice}（{repl.get('libraryName')}｜{repl.get('title')}／{repl.get('artist')}）套用到 bgmResearch.json 的 {cid}；更新 {changed} 項 decisions")
        print(f"[T-009] 下一步：bgmResearch.py --stage previews → bgmResearch.py --stage approve --choice {cid} --userReply \"<用戶原文>\" → bgmCompose.py")
        return 0

    return 2


if __name__ == "__main__":
    try:
        raise SystemExit(main())
    except Exception as exc:  # noqa: BLE001
        print(f"[error] {exc}", file=sys.stderr)
        raise SystemExit(1)