#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""T-009 發布文案與 Hashtag 工具（繁體中文註釋）

功能：
- prepare：讀 T-002 劇本／T-003 分鏡／封面，產出 copyContext.md、copyDraft.json 與 copyResearch.json 調研模板。
- research：驗證 copyResearch.json（已上網搜尋熱門文案＋對應 Hashtag 並做出選擇），產出 copyResearch.md。
- finalize：驗證並輸出最終文案包（copyBrief.json、hashtags.json、caption.txt、caption_<lang>.txt、caption.md）。

硬性規則（用戶 2026-12-24 指定）：
- 先上網搜尋熱門文案與對應 Hashtag，記錄候選（文案 ≥3、Hashtag ≥6），再決定用哪個；不得憑空寫「熱門」。
- Hashtag 上限 5 個，必須剛好 5 個＝3 個蹭熱度（trending，從調研候選選出且符合本片）＋2 個自建（owned：品牌／店鋪／產品）。
- 未完成 copyResearch.json 調研、多一個、少一個、名額錯、重複、格式錯、廣告法絕對化用語都會被擋下（exit 2）。
"""

from __future__ import annotations

import argparse
import json
import re
import sys
from datetime import datetime
from pathlib import Path
from typing import Any

try:  # 簡繁轉換（makeCover.py 已使用）
    from zhconv import convert as zh_convert  # type: ignore
except Exception:  # pragma: no cover
    zh_convert = None

MAX_HASHTAGS = 5
TRENDING_COUNT = 3
OWNED_COUNT = 2
OWNED_TYPES = ("brand", "shop", "product")
MIN_COPY_CANDIDATES = 3
MIN_HASHTAG_CANDIDATES = 6
RESEARCH_SCHEMA = "t9-copy-research-v1"
TAG_RE = re.compile(r"^[0-9A-Za-z_\u3400-\u4dbf\u4e00-\u9fff\u3040-\u30ff\uac00-\ud7af]+$")

PLATFORMS: dict[str, dict[str, Any]] = {
    "douyin": {"name": "抖音", "titleLimit": 30, "captionLimit": 1000},
    "xiaohongshu": {"name": "小紅書", "titleLimit": 20, "captionLimit": 1000},
    "wechatChannels": {"name": "微信視頻號", "titleLimit": 16, "captionLimit": 1000},
    "bilibili": {"name": "嗶哩嗶哩", "titleLimit": 80, "captionLimit": 2000},
    "youtube": {"name": "YouTube / Shorts", "titleLimit": 100, "captionLimit": 5000},
    "facebook": {"name": "Facebook", "titleLimit": 100, "captionLimit": 5000},
    "tiktok": {"name": "TikTok", "titleLimit": 100, "captionLimit": 2200},
    "instagram": {"name": "Instagram Reels", "titleLimit": 100, "captionLimit": 2200},
}
PLATFORM_ALIASES = {
    "xhs": "xiaohongshu",
    "redbook": "xiaohongshu",
    "shipinhao": "wechatChannels",
    "wechat": "wechatChannels",
    "wechat_channels": "wechatChannels",
    "b站": "bilibili",
    "bili": "bilibili",
    "yt": "youtube",
    "shorts": "youtube",
    "fb": "facebook",
    "ig": "instagram",
    "reels": "instagram",
    "tiktok": "tiktok",
}

AD_LAW_TERMS = [
    "第一品牌", "全國第一", "全国第一", "世界第一", "排名第一", "唯一", "絕對", "绝对",
    "頂級", "顶级", "國家級", "国家级", "世界級", "世界级", "最佳", "最好", "最強", "最强",
    "最低", "最高", "100%", "永久", "終身", "终身", "根治", "包治", "防爆", "永不發熱",
    "永不发热", "絕對安全", "绝对安全", "零風險", "零风险", "無副作用", "无副作用",
]

LANG_SUFFIX = {
    "zh-Hant": "trad", "zh-hant": "trad", "trad": "trad", "traditional": "trad",
    "zh-Hans": "simp", "zh-hans": "simp", "simp": "simp", "simplified": "simp",
    "en": "en", "ja": "ja", "ko": "ko",
}


def configure_utf8() -> None:
    for stream in (sys.stdout, sys.stderr):
        reconfigure = getattr(stream, "reconfigure", None)
        if callable(reconfigure):
            try:
                reconfigure(encoding="utf-8", errors="replace")
            except (LookupError, OSError):
                pass


def norm_lang(value: str) -> str:
    v = (value or "").strip()
    low = v.lower()
    if low in ("zh-hant", "zh_hant", "trad", "traditional", "繁體", "繁体", "繁"):
        return "zh-Hant"
    if low in ("zh-hans", "zh_hans", "simp", "simplified", "簡體", "简体", "简"):
        return "zh-Hans"
    if low in ("en", "en-us", "en-gb", "english"):
        return "en"
    if low in ("ja", "ja-jp", "jp", "japanese"):
        return "ja"
    if low in ("ko", "ko-kr", "kr", "korean"):
        return "ko"
    return v or "zh-Hant"


def lang_suffix(lang: str) -> str:
    return LANG_SUFFIX.get(lang, LANG_SUFFIX.get(lang.lower(), re.sub(r"[^0-9A-Za-z]+", "_", lang).strip("_") or "alt"))


def norm_platform(value: str | None, default: str = "douyin") -> str:
    raw = (value or default).strip()
    if raw in PLATFORMS:
        return raw
    low = raw.lower()
    if low in PLATFORM_ALIASES:
        return PLATFORM_ALIASES[low]
    for key in PLATFORMS:
        if key.lower() == low:
            return key
    raise ValueError(f"未知平台：{raw}；可用：{', '.join(PLATFORMS)}")


def parse_list(value: str | None) -> list[str]:
    if not value:
        return []
    return [p.strip() for p in re.split(r"[,，、;；\n]+", value) if p.strip()]


def read_json(path: Path) -> dict[str, Any]:
    return json.loads(path.read_text(encoding="utf-8"))


def write_json(path: Path, data: Any) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(data, ensure_ascii=False, indent=2), encoding="utf-8")


def is_http_url(value: str) -> bool:
    return bool(re.match(r"^https?://\S+", (value or "").strip(), re.I))


def suggested_queries(platform: str, topic: str, product: str = "", brand: str = "") -> list[str]:
    spec = PLATFORMS.get(platform, {"name": platform})
    pname = spec["name"]
    subject = " ".join(x for x in [brand, product] if x).strip() or topic or "本片主題"
    topic_q = topic or product or brand or "本片主題"
    return [
        f"{pname} {topic_q} 爆款文案 熱門標題",
        f"{pname} {subject} 熱門文案 鉤子 開頭",
        f"{pname} {topic_q} 熱門話題 hashtag",
        f"{pname} {subject} 熱門標籤 話題 播放量",
        f"{pname} {topic_q} 爆款選題 痛點文案",
    ]


def research_template(platform: str, language: str, topic: str, brand: str = "", product: str = "", shop: str = "") -> dict[str, Any]:
    return {
        "schemaVersion": RESEARCH_SCHEMA,
        "status": "pending",
        "platform": platform,
        "language": language,
        "topic": topic,
        "brand": brand,
        "product": product,
        "shop": shop,
        "checkedAt": "",
        "searchTool": "",
        "queries": [],
        "suggestedQueries": suggested_queries(platform, topic, product, brand),
        "copyCandidates": [
            {
                "id": "c1",
                "platform": platform,
                "headline": "",
                "hookPattern": "",
                "angle": "",
                "evidence": "",
                "sourceTitle": "",
                "sourceUrl": "",
                "checkedAt": "",
                "heatVerified": False,
                "whyRelevant": "",
            },
            {
                "id": "c2",
                "platform": platform,
                "headline": "",
                "hookPattern": "",
                "angle": "",
                "evidence": "",
                "sourceTitle": "",
                "sourceUrl": "",
                "checkedAt": "",
                "heatVerified": False,
                "whyRelevant": "",
            },
            {
                "id": "c3",
                "platform": platform,
                "headline": "",
                "hookPattern": "",
                "angle": "",
                "evidence": "",
                "sourceTitle": "",
                "sourceUrl": "",
                "checkedAt": "",
                "heatVerified": False,
                "whyRelevant": "",
            },
        ],
        "hashtagCandidates": [
            {
                "id": f"h{i}",
                "tag": "",
                "evidence": "",
                "sourceTitle": "",
                "sourceUrl": "",
                "checkedAt": "",
                "heatVerified": False,
                "whyRelevant": "",
            }
            for i in range(1, MIN_HASHTAG_CANDIDATES + 1)
        ],
        "selection": {
            "copyCandidateIds": [],
            "trendingHashtagIds": [],
            "decisionRationale": "",
            "rejectedNotes": "",
        },
    }


def resolve_research_path(out_dir: Path, draft: dict[str, Any] | None = None, explicit: Path | None = None, draft_path: Path | None = None) -> Path:
    if explicit:
        return explicit.resolve()
    raw = str((draft or {}).get("researchFile") or "").strip()
    if raw:
        p = Path(raw)
        if p.is_absolute():
            return p
        if draft_path:
            candidate = (draft_path.parent / p)
            if candidate.exists():
                return candidate.resolve()
        return (out_dir / p).resolve()
    return (out_dir / "copyResearch.json").resolve()


def validate_research(research: dict[str, Any], expected_platform: str | None = None) -> tuple[list[str], list[str], dict[str, Any]]:
    """驗證 copyResearch.json：必須真的上網搜尋、記錄熱門文案與對應 Hashtag 候選，並選定要用哪個。"""
    errors: list[str] = []
    warnings: list[str] = []

    status = str(research.get("status") or "").strip().lower()
    if status != "decided":
        errors.append("調研 status 必須為 'decided'：請先上網搜尋熱門文案與對應 Hashtag 候選，填好 copyResearch.json 並在 selection 做決定")

    platform_raw = str(research.get("platform") or "").strip()
    try:
        platform = norm_platform(platform_raw or "douyin")
    except ValueError as exc:
        errors.append(str(exc))
        platform = platform_raw or "douyin"
    if not platform_raw:
        errors.append("copyResearch.json 的 platform 不可為空")
    if expected_platform:
        try:
            exp = norm_platform(expected_platform)
        except ValueError:
            exp = expected_platform
        if platform_raw and exp != platform:
            errors.append(f"調研平台（{platform_raw}）與文案平台（{exp}）不一致；熱門文案與 Hashtag 必須按同一平台搜尋")

    top_checked = str(research.get("checkedAt") or "").strip()
    today = datetime.now().strftime("%Y-%m-%d")

    raw_queries = research.get("queries")
    if isinstance(raw_queries, str):
        queries = [q.strip() for q in re.split(r"[\n;；]+", raw_queries) if q.strip()]
    elif isinstance(raw_queries, list):
        queries = [str(q).strip() for q in raw_queries if str(q).strip()]
    else:
        queries = []
    if len(queries) < 2:
        errors.append(f"queries 必須記錄至少 2 條實際搜尋過的查詢（目前 {len(queries)} 條）；不得只寫建議查詢")

    any_checked = bool(top_checked)

    # ---- 熱門文案候選 ----
    copy_raw = research.get("copyCandidates")
    if not isinstance(copy_raw, list):
        copy_raw = []
    if len(copy_raw) < MIN_COPY_CANDIDATES:
        errors.append(f"copyCandidates 至少要有 {MIN_COPY_CANDIDATES} 條上網搜到的熱門文案候選，目前 {len(copy_raw)} 條")
    copy_candidates: list[dict[str, Any]] = []
    copy_ids: set[str] = set()
    for i, item in enumerate(copy_raw):
        if not isinstance(item, dict):
            errors.append(f"copyCandidates[{i + 1}] 必須是物件")
            continue
        cid = str(item.get("id") or "").strip() or f"c{i + 1}"
        if cid in copy_ids:
            errors.append(f"copyCandidates id 重複：{cid}")
        copy_ids.add(cid)
        headline = str(item.get("headline") or item.get("title") or "").strip()
        hook_pattern = str(item.get("hookPattern") or item.get("pattern") or "").strip()
        angle = str(item.get("angle") or "").strip()
        evidence = str(item.get("evidence") or item.get("whyPopular") or "").strip()
        source_title = str(item.get("sourceTitle") or "").strip()
        source_url = str(item.get("sourceUrl") or item.get("url") or "").strip()
        checked_at = str(item.get("checkedAt") or "").strip() or top_checked
        why_relevant = str(item.get("whyRelevant") or item.get("why") or "").strip()
        heat_verified = bool(item.get("heatVerified"))
        if not headline:
            errors.append(f"copyCandidates[{cid}] 缺少 headline（搜到的熱門標題／鉤子原文或摘要）")
        if not hook_pattern:
            errors.append(f"copyCandidates[{cid}] 缺少 hookPattern（可複用的句式／結構分析）")
        if not evidence:
            errors.append(f"copyCandidates[{cid}] 缺少 evidence（看到的熱度證據：點讚／播放／留言／榜單等）")
        if not source_url:
            errors.append(f"copyCandidates[{cid}] 缺少 sourceUrl（實際搜尋結果連結）")
        elif not is_http_url(source_url):
            errors.append(f"copyCandidates[{cid}] sourceUrl 不是有效 http(s) 連結：{source_url}")
        if not source_title:
            errors.append(f"copyCandidates[{cid}] 缺少 sourceTitle（來源標題）")
        if not checked_at:
            errors.append(f"copyCandidates[{cid}] 缺少 checkedAt（查證日期）")
        else:
            any_checked = True
        if not why_relevant:
            errors.append(f"copyCandidates[{cid}] 缺少 whyRelevant（為何適合本片）")
        copy_candidates.append({
            "id": cid, "platform": str(item.get("platform") or platform), "headline": headline,
            "hookPattern": hook_pattern, "angle": angle, "evidence": evidence,
            "sourceTitle": source_title, "sourceUrl": source_url, "checkedAt": checked_at,
            "heatVerified": heat_verified, "whyRelevant": why_relevant,
        })

    # ---- Hashtag 候選 ----
    hashtag_raw = research.get("hashtagCandidates")
    if not isinstance(hashtag_raw, list):
        hashtag_raw = []
    if len(hashtag_raw) < MIN_HASHTAG_CANDIDATES:
        errors.append(f"hashtagCandidates 至少要有 {MIN_HASHTAG_CANDIDATES} 個上網搜到的 Hashtag 候選，目前 {len(hashtag_raw)} 個")
    hashtag_candidates: list[dict[str, Any]] = []
    hashtag_ids: set[str] = set()
    seen_tags: dict[str, str] = {}
    for i, item in enumerate(hashtag_raw):
        if not isinstance(item, dict):
            errors.append(f"hashtagCandidates[{i + 1}] 必須是物件")
            continue
        hid = str(item.get("id") or "").strip() or f"h{i + 1}"
        if hid in hashtag_ids:
            errors.append(f"hashtagCandidates id 重複：{hid}")
        hashtag_ids.add(hid)
        tag = normalize_tag(str(item.get("tag") or ""))
        if not tag:
            errors.append(f"hashtagCandidates[{hid}] tag 為空")
        elif not TAG_RE.match(tag):
            errors.append(f"hashtagCandidates[{hid}] tag「{tag}」含空格或標點／emoji，只允許中英數與底線")
        elif len(tag) < 2 or len(tag) > 20:
            errors.append(f"hashtagCandidates[{hid}] tag「{tag}」長度需 2–20 字")
        key = tag.casefold()
        if tag and key in seen_tags:
            errors.append(f"hashtagCandidates tag 重複：「{tag}」見於 {seen_tags[key]} 與 {hid}")
        if tag:
            seen_tags[key] = hid
        evidence = str(item.get("evidence") or "").strip()
        source_title = str(item.get("sourceTitle") or "").strip()
        source_url = str(item.get("sourceUrl") or item.get("url") or "").strip()
        checked_at = str(item.get("checkedAt") or "").strip() or top_checked
        why_relevant = str(item.get("whyRelevant") or item.get("why") or "").strip()
        heat_verified = bool(item.get("heatVerified"))
        if not evidence:
            errors.append(f"hashtagCandidates[{hid}] 缺少 evidence（話題頁／榜單／貼文數／播放量等）")
        if not source_url:
            errors.append(f"hashtagCandidates[{hid}] 缺少 sourceUrl（實際搜尋結果連結）")
        elif not is_http_url(source_url):
            errors.append(f"hashtagCandidates[{hid}] sourceUrl 不是有效 http(s) 連結：{source_url}")
        if not source_title:
            errors.append(f"hashtagCandidates[{hid}] 缺少 sourceTitle（來源標題）")
        if not checked_at:
            errors.append(f"hashtagCandidates[{hid}] 缺少 checkedAt（查證日期）")
        else:
            any_checked = True
        if not why_relevant:
            errors.append(f"hashtagCandidates[{hid}] 缺少 whyRelevant（為何符合本片）")
        hashtag_candidates.append({
            "id": hid, "tag": tag, "evidence": evidence, "sourceTitle": source_title,
            "sourceUrl": source_url, "checkedAt": checked_at, "heatVerified": heat_verified,
            "whyRelevant": why_relevant,
        })

    if not top_checked and not any_checked:
        errors.append("checkedAt 不可為空：請填上實際查證日期（YYYY-MM-DD）")
    if not top_checked:
        top_checked = today

    copy_by_id = {c["id"]: c for c in copy_candidates}
    hashtag_by_id = {h["id"]: h for h in hashtag_candidates}

    # ---- 選用決定 ----
    selection_raw = research.get("selection")
    if not isinstance(selection_raw, dict):
        selection_raw = {}
    copy_sel_raw = selection_raw.get("copyCandidateIds")
    if isinstance(copy_sel_raw, str):
        copy_sel_ids = [x.strip() for x in re.split(r"[,，、\s]+", copy_sel_raw) if x.strip()]
    elif isinstance(copy_sel_raw, list):
        copy_sel_ids = [str(x).strip() for x in copy_sel_raw if str(x).strip()]
    else:
        copy_sel_ids = []
    if not copy_sel_ids:
        errors.append("selection.copyCandidateIds 必須至少選 1 條文案候選（決定用哪個爆款句式／角度作參考）")
    if len(set(copy_sel_ids)) != len(copy_sel_ids):
        errors.append("selection.copyCandidateIds 不可重複")
    if len(copy_sel_ids) > 3:
        errors.append("selection.copyCandidateIds 最多選 3 條（聚焦 1–3 個可複用模式）")
    for cid in copy_sel_ids:
        if cid not in copy_by_id:
            errors.append(f"selection.copyCandidateIds 指向不存在的文案候選：{cid}")

    trend_sel_raw = selection_raw.get("trendingHashtagIds")
    if isinstance(trend_sel_raw, str):
        trend_sel_ids = [x.strip() for x in re.split(r"[,，、\s]+", trend_sel_raw) if x.strip()]
    elif isinstance(trend_sel_raw, list):
        trend_sel_ids = [str(x).strip() for x in trend_sel_raw if str(x).strip()]
    else:
        trend_sel_ids = []
    if len(trend_sel_ids) != TRENDING_COUNT:
        errors.append(f"selection.trendingHashtagIds 必須剛好選 {TRENDING_COUNT} 個 Hashtag 候選（目前 {len(trend_sel_ids)} 個）")
    if len(set(trend_sel_ids)) != len(trend_sel_ids):
        errors.append("selection.trendingHashtagIds 不可重複")
    for hid in trend_sel_ids:
        if hid not in hashtag_by_id:
            errors.append(f"selection.trendingHashtagIds 指向不存在的 Hashtag 候選：{hid}")

    rationale = str(selection_raw.get("decisionRationale") or "").strip()
    if not rationale:
        errors.append("selection.decisionRationale 不可為空：請寫明為何選這些文案模式與 Hashtag（以及為何否決其他候選）")
    rejected_notes = str(selection_raw.get("rejectedNotes") or "").strip()

    selected_copy = [copy_by_id[c] for c in copy_sel_ids if c in copy_by_id]
    selected_trending = [hashtag_by_id[h] for h in trend_sel_ids if h in hashtag_by_id]
    if selected_copy and not any(c["heatVerified"] for c in selected_copy):
        warnings.append("所選文案候選全部 heatVerified=false（未看到可驗證熱度數字）；請確認有實際搜尋證據，不要標成已驗證")
    if selected_trending and len(selected_trending) == TRENDING_COUNT and not any(h["heatVerified"] for h in selected_trending):
        warnings.append("所選 3 個 trending Hashtag 全部 heatVerified=false；若搜尋結果確有熱度證據（播放量／話題頁／貼文數）請如實補上 evidence 並標 true")

    normalized = {
        "schemaVersion": str(research.get("schemaVersion") or RESEARCH_SCHEMA),
        "status": status or "pending",
        "platform": platform,
        "language": str(research.get("language") or "zh-Hant"),
        "topic": str(research.get("topic") or ""),
        "brand": str(research.get("brand") or ""),
        "product": str(research.get("product") or ""),
        "shop": str(research.get("shop") or ""),
        "checkedAt": top_checked,
        "searchTool": str(research.get("searchTool") or "").strip(),
        "queries": queries,
        "copyCandidates": copy_candidates,
        "hashtagCandidates": hashtag_candidates,
        "selection": {
            "copyCandidateIds": copy_sel_ids,
            "trendingHashtagIds": trend_sel_ids,
            "decisionRationale": rationale,
            "rejectedNotes": rejected_notes,
        },
        "selectedCopyCandidates": selected_copy,
        "selectedTrendingCandidates": selected_trending,
    }
    return errors, warnings, normalized


def build_research_md(research: dict[str, Any], errors: list[str], warnings: list[str]) -> str:
    md: list[str] = ["# T-009 文案與 Hashtag 網上調研紀錄", ""]
    md.append(f"- 平台：{research.get('platform', '')}")
    md.append(f"- 主題：{research.get('topic', '')}")
    md.append(f"- 狀態：{research.get('status', '')}")
    md.append(f"- 查證日期：{research.get('checkedAt', '') or '—'}")
    md.append(f"- 搜尋工具：{research.get('searchTool', '') or '—'}")
    md.append(f"-  QA：{'PASS' if not errors else 'FAIL'}")
    md.append("")
    md.append("## 實際搜尋查詢")
    md.append("")
    queries = research.get("queries") or []
    if queries:
        for q in queries:
            md.append(f"- `{q}`")
    else:
        md.append("（未記錄查詢）")
    md.append("")
    md.append("## 熱門文案候選")
    md.append("")
    md.append("| ID | 選用 | 熱門標題／鉤子 | 可複用句式 | 角度 | 熱度證據 | 來源 |")
    md.append("| --- | --- | --- | --- | --- | --- | --- |")
    chosen_ids = set((research.get("selection") or {}).get("copyCandidateIds") or [])
    for c in research.get("copyCandidates") or []:
        src = c.get("sourceTitle", "")
        if c.get("sourceUrl"):
            src = f"[{src or c['sourceUrl']}]({c['sourceUrl']})"
        md.append(f"| {c.get('id', '')} | {'✅' if c.get('id') in chosen_ids else '—'} | {c.get('headline', '')} | {c.get('hookPattern', '')} | {c.get('angle', '')} | {c.get('evidence', '')} | {src} |")
    md.append("")
    md.append("## Hashtag 候選")
    md.append("")
    md.append("| ID | 選用 | Hashtag | 熱度證據 | heatVerified | 為何符合本片 | 來源 |")
    md.append("| --- | --- | --- | --- | --- | --- | --- |")
    chosen_tags = set((research.get("selection") or {}).get("trendingHashtagIds") or [])
    for h in research.get("hashtagCandidates") or []:
        src = h.get("sourceTitle", "")
        if h.get("sourceUrl"):
            src = f"[{src or h['sourceUrl']}]({h['sourceUrl']})"
        md.append(f"| {h.get('id', '')} | {'✅' if h.get('id') in chosen_tags else '—'} | #{h.get('tag', '')} | {h.get('evidence', '')} | {'是' if h.get('heatVerified') else '否'} | {h.get('whyRelevant', '')} | {src} |")
    md.append("")
    md.append("## 選用決定")
    md.append("")
    sel = research.get("selection") or {}
    md.append(f"- 選用文案候選：{', '.join(sel.get('copyCandidateIds') or []) or '—'}")
    md.append(f"- 選用 trending Hashtag 候選：{', '.join(sel.get('trendingHashtagIds') or []) or '—'}")
    md.append(f"- 決定理由：{sel.get('decisionRationale') or '—'}")
    if sel.get("rejectedNotes"):
        md.append(f"- 否決備註：{sel.get('rejectedNotes')}")
    md.append("")
    if warnings:
        md.append("## 警告")
        md.append("")
        for w in warnings:
            md.append(f"- {w}")
        md.append("")
    if errors:
        md.append("## 錯誤")
        md.append("")
        for e in errors:
            md.append(f"- {e}")
        md.append("")
    return "\n".join(md)


def find_script(folder: Path | None) -> Path | None:
    if not folder:
        return None
    t002 = folder / "T-002"
    if not t002.is_dir():
        return None
    candidates = sorted(t002.glob("*.md"))
    if not candidates:
        return None
    for p in candidates:
        name = p.name.lower()
        if "candidate" not in name and ("script" in name or "劇本" in p.name or "剧本" in p.name):
            return p
    for p in candidates:
        if "candidate" not in p.name.lower():
            return p
    return candidates[0]


def find_storyboard(folder: Path | None) -> Path | None:
    if not folder:
        return None
    t003 = folder / "T-003"
    if not t003.is_dir():
        return None
    for pattern in ("*storyboard*.md", "*Storyboard*.md", "*.md"):
        found = sorted(t003.glob(pattern))
        for p in found:
            if "candidate" not in p.name.lower():
                return p
    return None


def find_cover(folder: Path | None) -> dict[str, Any]:
    if not folder:
        return {}
    t009 = folder / "T-009"
    for rel in ("covers/coverBrief.json", "covers/coverManifest.json"):
        p = t009 / rel
        if p.exists():
            try:
                data = read_json(p)
                data["_path"] = str(p)
                return data
            except Exception:
                continue
    return {}


def section(text: str, heading: str, max_lines: int = 60) -> str:
    lines = text.splitlines()
    out: list[str] = []
    started = False
    for line in lines:
        if line.strip().startswith("## ") and heading in line:
            started = True
            out.append(line)
            continue
        if started:
            if line.strip() == "---" or (line.strip().startswith("## ") and heading not in line):
                break
            out.append(line)
            if len(out) >= max_lines:
                break
    return "\n".join(out).strip()


def bullet(text: str, key: str) -> str:
    m = re.search(rf"^\s*-\s*\*\*{re.escape(key)}[^*]*\*\*[：:]\s*(.+)$", text, re.M)
    return m.group(1).strip() if m else ""


def build_context(folder: Path | None, platform: str = "douyin", brand: str = "", product: str = "", shop: str = "", topic_arg: str = "") -> tuple[str, dict[str, str]]:
    script_path = find_script(folder)
    storyboard_path = find_storyboard(folder)
    cover = find_cover(folder)
    script_text = script_path.read_text(encoding="utf-8", errors="replace") if script_path else ""
    storyboard_text = storyboard_path.read_text(encoding="utf-8", errors="replace") if storyboard_path else ""

    info = {
        "scriptPath": str(script_path) if script_path else "",
        "storyboardPath": str(storyboard_path) if storyboard_path else "",
        "coverBriefPath": str(cover.get("_path") or ""),
        "product": bullet(script_text, "產品"),
        "topic": bullet(script_text, "核心痛點"),
        "sellingPoints": bullet(script_text, "核心賣點"),
        "storyOneLine": bullet(script_text, "一句話故事"),
        "characters": bullet(script_text, "雙主角"),
    }

    lines: list[str] = ["# T-009 文案與 Hashtag 上下文", ""]
    lines.append(f"- 分支目錄：`{folder}`" if folder else "- 分支目錄：（未提供）")
    lines.append(f"- T-002 劇本：`{script_path or '找不到'}`")
    lines.append(f"- T-003 分鏡：`{storyboard_path or '找不到'}`")
    lines.append(f"- 封面信息：`{cover.get('_path') or '找不到 coverBrief.json／coverManifest.json'}`")
    lines.append("")
    lines.append("## 1. 劇本速覽（先讀完再寫文案）")
    lines.append("")
    overview = section(script_text, "全片速覽", 80)
    if overview:
        lines.append(overview)
    else:
        lines.append("（找不到 T-002 劇本；請手動補上產品、痛點、賣點與金句。）")
    lines.append("")
    dialogue = section(script_text, "對話台詞表", 45)
    if dialogue:
        lines.append("## 2. 對話台詞節錄（文案引用金句要逐字）")
        lines.append("")
        lines.append(dialogue)
        lines.append("")
    lines.append("## 3. 已通過封面文字（文案鉤子要與封面一致）")
    lines.append("")
    if cover:
        lines.append(f"- 標題：{cover.get('title') or ''}")
        lines.append(f"- 頂部小字：{cover.get('eyebrow') or ''}")
        lines.append(f"- 中央下行：{cover.get('line2') or ''}")
        lines.append(f"- 品牌：{cover.get('brand') or ''}")
        lines.append(f"- 風格／平台：{cover.get('route') or cover.get('style') or ''} ／ {cover.get('platform') or ''}")
    else:
        lines.append("（尚未生成 coverBrief；沿用用戶提供的標題與品牌。）")
    lines.append("")
    lines.append("## 4. 分鏡檔案摘要")
    lines.append("")
    lines.append(f"`{storyboard_path or '未找到 T-003 分鏡'}`")
    if storyboard_text:
        lines.append("")
        lines.append("```text")
        lines.extend(storyboard_text.splitlines()[:40])
        lines.append("```")
    lines.append("")
    topic = topic_arg or info.get("topic", "")
    lines.append("## 5. 下一步（必須先上網調研，再寫文案）")
    lines.append("")
    lines.append("> **鐵則**：不得憑空寫「熱門文案」或「熱門 Hashtag」。先上網搜尋熱門文案與對應 Hashtag 候選，記下來源／證據，再決定用哪個。")
    lines.append("")
    lines.append("1. **網上調研（先做）**：用 WebSearch／`general_search` 或平台搜尋跑下列建議查詢，將實際用過的查詢寫入 `copyResearch.json` 的 `queries`：")
    for q in suggested_queries(platform, topic, product, brand):
        lines.append(f"   - `{q}`")
    lines.append("2. 在 `copyResearch.json` 記錄 **至少 3 條熱門文案候選**（`copyCandidates`：headline、hookPattern、angle、evidence、sourceTitle、sourceUrl、checkedAt、heatVerified、whyRelevant）與 **至少 6 個 Hashtag 候選**（`hashtagCandidates`：tag、evidence、sourceTitle、sourceUrl、checkedAt、heatVerified、whyRelevant）；`sourceUrl` 必須是實際搜尋結果的 http(s) 連結，不得捏造。")
    lines.append("3. 做決定：在 `copyResearch.json` 的 `selection` 選 `copyCandidateIds`（1–3 條文案模式）＋`trendingHashtagIds`（3 個 Hashtag 候選），寫明 `decisionRationale`（為何選它們、否決了什麼），並把 `status` 改為 `decided`。")
    lines.append("4. 執行 `makeCopyHashtags.py --stage research --folder \"<branch>\"`；exit 0 才可進入寫稿。")
    lines.append("5. 按 `references/copyAndHashtags.md` 與已選定的爆款句式（參考模式、不得逐字抄襲）寫 `title`、`caption`、`cta`（不得虛構功效、價格、數據）；用已選 3 個 trending＋2 個自建 `owned`（`brand`／`shop`／`product`，品牌名不轉繁簡）填 `copyDraft.json`。")
    lines.append("6. 執行 `makeCopyHashtags.py --stage finalize --folder \"<branch>\"`；exit 0 且 `qa.allOk=true` 才完成。")
    lines.append("")
    lines.append("> 硬性規則：Hashtag 剛好 5 個＝3 個 trending（從調研候選選出且符合本片）＋2 個 owned（品牌／店鋪／產品）。")
    return "\n".join(lines), info


def draft_template(platform: str, language: str, brand: str, product: str, shop: str, variants: list[str]) -> dict[str, Any]:
    return {
        "schemaVersion": "t9-copy-draft-v1",
        "platform": platform,
        "language": language,
        "variants": variants or [language],
        "topic": "",
        "title": "",
        "caption": "",
        "cta": "",
        "brand": brand,
        "product": product,
        "shop": shop,
        "researchFile": "copyResearch.json",
        "hashtags": {
            "trending": [
                {"tag": "", "why": "", "evidence": "", "sourceUrl": "", "checkedAt": "", "heatVerified": False},
                {"tag": "", "why": "", "evidence": "", "sourceUrl": "", "checkedAt": "", "heatVerified": False},
                {"tag": "", "why": "", "evidence": "", "sourceUrl": "", "checkedAt": "", "heatVerified": False},
            ],
            "owned": [
                {"tag": "", "type": "brand", "why": ""},
                {"tag": "", "type": "product", "why": ""},
            ],
        },
    }


def normalize_tag(raw: str) -> str:
    tag = (raw or "").strip().strip("\"'“”‘’").strip()
    while tag.startswith("#") or tag.startswith("＃"):
        tag = tag[1:].strip()
    return tag


def clean_tag_from_name(value: str) -> str:
    """把品牌／產品／店鋪名轉成可用 hashtag 字串（取第一段、移除非標籤字元）。"""
    value = (value or "").strip()
    if not value:
        return ""
    first = value.split()[0]
    cleaned = re.sub(r"[^0-9A-Za-z_\u3400-\u4dbf\u4e00-\u9fff\u3040-\u30ff\uac00-\ud7af]", "", first)
    return cleaned[:20]


def auto_owned(brand: str, product: str, shop: str) -> list[dict[str, str]]:
    brand_tag = clean_tag_from_name(brand)
    if not brand_tag:
        raise ValueError("缺少品牌名，無法自動生成 owned hashtag；請用 --owned 指定 2 個自建 Hashtag")
    owned = [{"tag": brand_tag, "type": "brand", "why": "品牌自建 Hashtag"}]
    if shop:
        shop_tag = clean_tag_from_name(shop)
        if shop_tag and shop_tag.lower() != brand_tag.lower():
            owned.append({"tag": shop_tag, "type": "shop", "why": "店鋪自建 Hashtag"})
            return owned
    if product:
        product_tag = clean_tag_from_name(product)
        if product_tag:
            if product_tag.lower() == brand_tag.lower():
                product_tag = brand_tag + "好物"
            elif not product_tag.startswith(brand_tag):
                product_tag = brand_tag + product_tag
            owned.append({"tag": product_tag[:20], "type": "product", "why": "產品自建 Hashtag（品牌＋品類）"})
            return owned
    raise ValueError("缺少店鋪或產品名，無法生成第 2 個 owned hashtag；請用 --owned 指定 2 個自建 Hashtag")


def build_draft_from_args(args: argparse.Namespace) -> dict[str, Any]:
    platform = norm_platform(args.platform)
    language = norm_lang(args.language)
    variants = [norm_lang(v) for v in parse_list(args.variants)] or [language]
    if language not in variants:
        variants.insert(0, language)
    trending_raw = parse_list(args.trending)
    trending = []
    for tag in trending_raw:
        trending.append({
            "tag": normalize_tag(tag), "why": "待補充：請說明此熱詞與本片劇情／痛點的關係",
            "evidence": "", "sourceUrl": "", "checkedAt": "", "heatVerified": False,
        })
    owned_raw = parse_list(args.owned)
    if owned_raw:
        types = parse_list(args.ownedTypes)
        owned = []
        for i, tag in enumerate(owned_raw):
            typ = types[i] if i < len(types) else ("brand" if i == 0 else ("product" if args.product else "shop"))
            owned.append({"tag": normalize_tag(tag), "type": typ, "why": "自建 Hashtag"})
    else:
        owned = auto_owned(args.brand, args.product, args.shop)
    return {
        "schemaVersion": "t9-copy-draft-v1",
        "platform": platform,
        "language": language,
        "variants": variants,
        "topic": args.topic or "",
        "title": args.title or "",
        "caption": args.caption or "",
        "cta": args.cta or "",
        "brand": args.brand or "",
        "product": args.product or "",
        "shop": args.shop or "",
        "researchFile": str(args.research) if getattr(args, "research", None) else "copyResearch.json",
        "hashtags": {"trending": trending, "owned": owned},
    }


def validate_draft(draft: dict[str, Any], research: dict[str, Any] | None = None, research_errors: list[str] | None = None, research_warnings: list[str] | None = None) -> tuple[list[str], list[str], dict[str, Any]]:
    """回傳 (errors, warnings, normalized)。errors 非空即不合格。"""
    errors: list[str] = []
    warnings: list[str] = []
    if research_errors:
        errors.extend(research_errors)
    if research_warnings:
        warnings.extend(research_warnings)
    research = research or {}

    platform = norm_platform(str(draft.get("platform") or "douyin"))
    spec = PLATFORMS[platform]
    language = norm_lang(str(draft.get("language") or "zh-Hant"))
    variants = [norm_lang(v) for v in (draft.get("variants") or [language])]
    if language not in variants:
        variants.insert(0, language)

    title = str(draft.get("title") or "").strip()
    caption = str(draft.get("caption") or "").strip()
    cta = str(draft.get("cta") or "").strip()
    if not title:
        errors.append("title 不可為空")
    if not caption:
        errors.append("caption 不可為空")
    if cta and cta not in caption:
        caption = (caption + "\n" + cta).strip()

    raw_tags = draft.get("hashtags") or {}
    trending_raw = list(raw_tags.get("trending") or [])
    owned_raw = list(raw_tags.get("owned") or [])

    if len(trending_raw) != TRENDING_COUNT:
        errors.append(f"蹭熱度 Hashtag 必須剛好 {TRENDING_COUNT} 個，目前 {len(trending_raw)} 個")
    if len(owned_raw) != OWNED_COUNT:
        errors.append(f"自建 Hashtag 必須剛好 {OWNED_COUNT} 個，目前 {len(owned_raw)} 個")

    trending: list[dict[str, Any]] = []
    owned: list[dict[str, Any]] = []
    seen: dict[str, str] = {}
    today = datetime.now().strftime("%Y-%m-%d")

    def check_tag(raw: Any, role: str, idx: int) -> str | None:
        tag = normalize_tag(str(raw or ""))
        if not tag:
            errors.append(f"{role}[{idx}] hashtag 為空")
            return None
        if not TAG_RE.match(tag):
            errors.append(f"{role}[{idx}] hashtag「{tag}」含空格或標點／emoji，只允許中英數與底線")
            return None
        if len(tag) < 2:
            errors.append(f"{role}[{idx}] hashtag「{tag}」過短（至少 2 字）")
        if len(tag) > 20:
            errors.append(f"{role}[{idx}] hashtag「{tag}」過長（最多 20 字）")
        key = tag.casefold()
        if key in seen:
            errors.append(f"hashtag 重複：「{tag}」同時出現在 {seen[key]} 與 {role}[{idx}]")
        seen[key] = f"{role}[{idx}]"
        return tag

    selected_trending = {h["tag"].casefold(): h for h in research.get("selectedTrendingCandidates", []) if h.get("tag")}
    has_research_selection = bool(research.get("selectedTrendingCandidates"))
    for i, item in enumerate(trending_raw):
        item = item if isinstance(item, dict) else {"tag": item}
        tag = check_tag(item.get("tag"), "trending", i + 1)
        why = str(item.get("why") or "").strip()
        evidence = str(item.get("evidence") or "").strip()
        source_url = str(item.get("sourceUrl") or item.get("url") or "").strip()
        checked_at = str(item.get("checkedAt") or "").strip()
        heat_verified = bool(item.get("heatVerified"))
        research_id = ""
        source_title = ""
        matched = selected_trending.get((tag or "").casefold()) if tag else None
        if matched:
            # 以調研紀錄為準（sourceUrl／evidence／checkedAt／heatVerified）
            research_id = matched.get("id", "")
            source_title = matched.get("sourceTitle", "")
            evidence = matched.get("evidence", "") or evidence
            source_url = matched.get("sourceUrl", "") or source_url
            checked_at = matched.get("checkedAt", "") or checked_at
            heat_verified = bool(matched.get("heatVerified"))
            why = why or matched.get("whyRelevant", "")
        elif tag and research.get("selection"):
            errors.append(f"trending「{tag}」不在 copyResearch.json 的 selection.trendingHashtagIds 已選 3 個候選中；請先上網調研並選定，或改用已選的 3 個")
        if not why:
            warnings.append(f"trending「{tag or i + 1}」缺少 why（為何符合本片），請補上相關性理由")
        if heat_verified:
            if not evidence or not source_url:
                heat_verified = False
                warnings.append(f"trending「{tag}」標 heatVerified=true 但缺 evidence／sourceUrl，已降為 false")
        if heat_verified and not checked_at:
            checked_at = today
        if not heat_verified and not evidence:
            evidence = "未查得即時熱度（作常青主題詞）"
        if not checked_at:
            checked_at = today
        entry = {
            "slot": i + 1, "role": "trending", "type": "trending", "tag": tag or "",
            "why": why, "evidence": evidence, "sourceUrl": source_url,
            "checkedAt": checked_at, "heatVerified": heat_verified,
        }
        if research_id:
            entry["researchId"] = research_id
        if source_title:
            entry["sourceTitle"] = source_title
        trending.append(entry)

    for i, item in enumerate(owned_raw):
        item = item if isinstance(item, dict) else {"tag": item}
        tag = check_tag(item.get("tag"), "owned", i + 1)
        typ = str(item.get("type") or "").strip().lower()
        if typ not in OWNED_TYPES:
            errors.append(f"owned[{i + 1}] type 必須是 brand／shop／product，目前「{typ or '空'}」")
        why = str(item.get("why") or "").strip() or f"自建 {typ or 'owned'} Hashtag"
        owned.append({"slot": TRENDING_COUNT + i + 1, "role": "owned", "type": typ or "product", "tag": tag or "", "why": why})

    all_tags = [h["tag"] for h in trending + owned if h.get("tag")]
    total = len(all_tags)
    if total != MAX_HASHTAGS:
        # 前面的名額錯誤已列；這裡補總數錯誤訊息
        errors.append(f"Hashtag 總數必須剛好 {MAX_HASHTAGS} 個，目前合計 {total} 個")

    # 廣告法檢查（標題、正文、CTA、所有 hashtag）
    joined = "\n".join([title, caption, cta] + all_tags)
    ad_hits = [term for term in AD_LAW_TERMS if term in joined]

    title_len = len(title)
    caption_len = len(caption)
    if title and title_len > spec["titleLimit"]:
        warnings.append(f"標題 {title_len} 字超過 {spec['name']} 上限 {spec['titleLimit']} 字；發布時會被截斷為「{title[:max(1, spec['titleLimit'] - 1)]}…」")
    if caption and caption_len > spec["captionLimit"]:
        warnings.append(f"文案 {caption_len} 字超過 {spec['name']} 上限 {spec['captionLimit']} 字；發布時會被截斷")

    normalized = {
        "platform": platform, "platformName": spec["name"], "language": language, "variants": variants,
        "topic": str(draft.get("topic") or "").strip(),
        "brand": str(draft.get("brand") or "").strip(),
        "product": str(draft.get("product") or "").strip(),
        "shop": str(draft.get("shop") or "").strip(),
        "title": title, "caption": caption, "cta": cta,
        "trending": trending, "owned": owned, "all": all_tags,
        "adLawHits": ad_hits,
        "research": research,
        "limits": {"titleLimit": spec["titleLimit"], "titleLength": title_len, "captionLimit": spec["captionLimit"], "captionLength": caption_len},
    }
    if ad_hits:
        errors.append(f"文案／Hashtag 命中廣告法絕對化用語：{'、'.join(ad_hits)}")
    return errors, warnings, normalized


def convert_preserving(text: str, lang: str, protect: list[str]) -> str:
    if not text or zh_convert is None:
        return text
    code = "zh-hant" if lang == "zh-Hant" else ("zh-hans" if lang == "zh-Hans" else None)
    if not code:
        return text
    protected = sorted([p for p in protect if p], key=len, reverse=True)
    tokens: dict[str, str] = {}
    out = text
    for i, term in enumerate(protected):
        token = f"ZQPROTECT{i}QXZ"
        if term in out:
            out = out.replace(term, token)
            tokens[token] = term
    out = zh_convert(out, code)
    for token, term in tokens.items():
        out = out.replace(token, term)
    return out


def build_variant(base: dict[str, Any], lang: str, protect: list[str]) -> dict[str, Any]:
    title = convert_preserving(base["title"], lang, protect)
    caption = convert_preserving(base["caption"], lang, protect)
    cta = convert_preserving(base["cta"], lang, protect)
    hashtags: list[dict[str, Any]] = []
    for item in base["trending"] + base["owned"]:
        entry = dict(item)
        entry["tag"] = convert_preserving(item["tag"], lang, protect)
        if entry.get("why"):
            entry["why"] = convert_preserving(entry["why"], lang, protect)
        hashtags.append(entry)
    all_tags = [h["tag"] for h in hashtags]
    tag_line = " ".join(f"#{t}" for t in all_tags)
    caption_with_tags = (caption + ("\n\n" + tag_line if tag_line else "")).strip()
    trending = [h for h in hashtags if h["role"] == "trending"]
    owned = [h for h in hashtags if h["role"] == "owned"]
    return {
        "language": lang,
        "suffix": lang_suffix(lang),
        "title": title,
        "caption": caption,
        "cta": cta,
        "captionWithHashtags": caption_with_tags,
        "hashtags": {
            "limit": MAX_HASHTAGS,
            "total": len(all_tags),
            "strategy": "3 trending + 2 owned（品牌／店鋪／產品）",
            "trending": trending,
            "owned": owned,
            "all": all_tags,
        },
    }


def build_qa(base: dict[str, Any], errors: list[str], warnings: list[str]) -> dict[str, Any]:
    all_tags = base["all"]
    keys = [t.casefold() for t in all_tags]
    duplicates = sorted({t for t in all_tags if keys.count(t.casefold()) > 1})
    invalid = [t for t in all_tags if not TAG_RE.match(t)]
    heat_unverified = [h["tag"] for h in base["trending"] if not h.get("heatVerified")]
    research = base.get("research") or {}
    sel = research.get("selection") or {}
    research_ok = (
        research.get("status") == "decided"
        and len(research.get("selectedCopyCandidates") or []) >= 1
        and len(research.get("selectedTrendingCandidates") or []) == TRENDING_COUNT
        and len(research.get("copyCandidates") or []) >= MIN_COPY_CANDIDATES
        and len(research.get("hashtagCandidates") or []) >= MIN_HASHTAG_CANDIDATES
    )
    qa = {
        "allOk": not errors,
        "researchOk": research_ok,
        "hashtagCountOk": len(all_tags) == MAX_HASHTAGS,
        "strategyOk": len(base["trending"]) == TRENDING_COUNT and len(base["owned"]) == OWNED_COUNT,
        "totalHashtags": len(all_tags),
        "trendingCount": len(base["trending"]),
        "ownedCount": len(base["owned"]),
        "duplicates": duplicates,
        "invalid": invalid,
        "adLawHits": base["adLawHits"],
        "titleWithinLimit": base["limits"]["titleLength"] <= base["limits"]["titleLimit"],
        "captionWithinLimit": base["limits"]["captionLength"] <= base["limits"]["captionLimit"],
        "heatUnverified": heat_unverified,
        "researchCheckedAt": research.get("checkedAt", ""),
        "researchQueries": len(research.get("queries") or []),
        "copyCandidatesCount": len(research.get("copyCandidates") or []),
        "hashtagCandidatesCount": len(research.get("hashtagCandidates") or []),
        "selectedCopyCandidateIds": sel.get("copyCandidateIds") or [],
        "selectedTrendingHashtagIds": sel.get("trendingHashtagIds") or [],
        "errors": errors,
        "warnings": warnings,
    }
    return qa


def write_outputs(out_dir: Path, draft: dict[str, Any], base: dict[str, Any], errors: list[str], warnings: list[str]) -> dict[str, Any]:
    out_dir.mkdir(parents=True, exist_ok=True)
    protect = [base["brand"], base["shop"]] + [tok for tok in re.split(r"\s+", base["brand"]) if len(tok) >= 2]
    variants_out = [build_variant(base, lang, protect) for lang in base["variants"]]
    primary = variants_out[0]

    qa = build_qa(base, errors, warnings)
    research = base.get("research") or {}
    research_summary: dict[str, Any] | None = None
    if research:
        sel = research.get("selection") or {}
        research_summary = {
            "file": "copyResearch.json",
            "status": research.get("status", ""),
            "platform": research.get("platform", ""),
            "checkedAt": research.get("checkedAt", ""),
            "searchTool": research.get("searchTool", ""),
            "queries": research.get("queries") or [],
            "candidateCounts": {
                "copyCandidates": len(research.get("copyCandidates") or []),
                "hashtagCandidates": len(research.get("hashtagCandidates") or []),
            },
            "selectedCopyCandidateIds": sel.get("copyCandidateIds") or [],
            "selectedTrendingHashtagIds": sel.get("trendingHashtagIds") or [],
            "decisionRationale": sel.get("decisionRationale", ""),
            "rejectedNotes": sel.get("rejectedNotes", ""),
            "selectedCopyCandidates": research.get("selectedCopyCandidates") or [],
            "hashtagCandidates": research.get("hashtagCandidates") or [],
        }

    # hashtags.json：頂層為主要語言 5 個，variants 為各語言版本
    hashtags_json = {
        "schemaVersion": "t9-hashtags-v1",
        "generatedAt": datetime.now().isoformat(timespec="seconds"),
        "limit": MAX_HASHTAGS,
        "strategy": "3 trending（蹭熱度、符合本片） + 2 owned（品牌／店鋪／產品）",
        "primaryLanguage": base["language"],
        "count": len(primary["hashtags"]["all"]),
        "hashtags": primary["hashtags"]["trending"] + primary["hashtags"]["owned"],
        "variants": {v["language"]: v["hashtags"]["trending"] + v["hashtags"]["owned"] for v in variants_out},
    }
    write_json(out_dir / "hashtags.json", hashtags_json)

    copy_brief = {
        "schemaVersion": "t9-copy-brief-v1",
        "generatedAt": datetime.now().isoformat(timespec="seconds"),
        "generator": "makeCopyHashtags.py",
        "platform": base["platform"],
        "platformName": base["platformName"],
        "primaryLanguage": base["language"],
        "topic": base["topic"],
        "brand": base["brand"],
        "product": base["product"],
        "shop": base["shop"],
        # 頂層欄位＝主要語言（供 S-socialPublish/scripts/preparePublish.py 以 --title/--description/--tags 讀取）
        "title": primary["title"],
        "caption": primary["caption"],
        "cta": primary["cta"],
        "captionWithHashtags": primary["captionWithHashtags"],
        "hashtags": primary["hashtags"],
        "variants": variants_out,
        "research": research_summary,
        "limits": base["limits"],
        "warnings": warnings,
        "qa": qa,
    }
    write_json(out_dir / "copyBrief.json", copy_brief)

    # caption.txt（主語言）＋其他語言版本
    def caption_file_text(v: dict[str, Any]) -> str:
        parts = [v["title"], "", v["caption"], "", " ".join(f"#{t}" for t in v["hashtags"]["all"])]
        return "\n".join(parts).strip() + "\n"

    (out_dir / "caption.txt").write_text(caption_file_text(primary), encoding="utf-8")
    for v in variants_out[1:]:
        (out_dir / f"caption_{v['suffix']}.txt").write_text(caption_file_text(v), encoding="utf-8")

    # caption.md（人讀總覽）
    md: list[str] = ["# T-009 發布文案與 Hashtag", ""]
    md.append(f"- 平台：{base['platformName']}（`{base['platform']}`）")
    md.append(f"- 主要語言：{base['language']}；版本：{', '.join(v['language'] for v in variants_out)}")
    md.append(f"- 產生時間：{copy_brief['generatedAt']}")
    md.append(f"- QA：{'PASS' if qa['allOk'] else 'FAIL'}（Hashtag {qa['totalHashtags']} 個＝{qa['trendingCount']} trending＋{qa['ownedCount']} owned）")
    md.append("")
    for v in variants_out:
        md.append(f"## 文案（{v['language']}）")
        md.append("")
        md.append(f"**標題**：{v['title']}")
        md.append("")
        md.append("**正文**：")
        md.append("")
        for line in v["caption"].splitlines():
            md.append(f"> {line}" if line.strip() else ">")
        md.append("")
        md.append("**Hashtags（5 個＝3 蹭熱度＋2 自建）**：")
        md.append("")
        md.append("```text")
        md.append(" ".join(f"#{t}" for t in v["hashtags"]["all"]))
        md.append("```")
        md.append("")
        md.append("| 順位 | Hashtag | 角色 | 類型 | 理由 | 熱度證據（checkedAt） |")
        md.append("| --- | --- | --- | --- | --- | --- |")
        for h in v["hashtags"]["trending"] + v["hashtags"]["owned"]:
            if h["role"] == "trending":
                evidence = h.get("evidence") or "—"
                if h.get("sourceUrl"):
                    evidence += f"（{h['sourceUrl']}）"
                evidence += f"｜{'已驗證' if h.get('heatVerified') else '未驗證・常青詞'}"
                evidence += f"｜{h.get('checkedAt', '')}"
            else:
                evidence = "自建（品牌／店鋪／產品）"
            md.append(f"| {h['slot']} | #{h['tag']} | {h['role']} | {h.get('type', '')} | {h.get('why', '')} | {evidence} |")
        md.append("")
    md.append("## 網上熱門調研與選用決定")
    md.append("")
    if research_summary:
        md.append(f"- 調研狀態：{research_summary.get('status', '')}；查證日期：{research_summary.get('checkedAt', '') or '—'}；平台：{research_summary.get('platform', '')}")
        if research_summary.get("searchTool"):
            md.append(f"- 搜尋工具：{research_summary['searchTool']}")
        md.append(f"- 實際查詢（{len(research_summary.get('queries') or [])} 條）：" + "；".join(f"`{q}`" for q in (research_summary.get("queries") or [])))
        md.append(f"- 候選數量：熱門文案 {research_summary['candidateCounts']['copyCandidates']} 條、Hashtag {research_summary['candidateCounts']['hashtagCandidates']} 個")
        md.append(f"- 選用文案候選：{', '.join(research_summary.get('selectedCopyCandidateIds') or []) or '—'}；選用 trending Hashtag 候選：{', '.join(research_summary.get('selectedTrendingHashtagIds') or []) or '—'}")
        md.append("")
        md.append("### 選用的熱門文案模式（參考結構，不逐字抄襲）")
        md.append("")
        md.append("| ID | 熱門標題／鉤子 | 可複用句式 | 為何適合本片 | 熱度證據 | 來源 |")
        md.append("| --- | --- | --- | --- | --- | --- |")
        for c in research_summary.get("selectedCopyCandidates") or []:
            src = f"[{c.get('sourceTitle') or c.get('sourceUrl', '')}]({c.get('sourceUrl', '')})"
            md.append(f"| {c.get('id', '')} | {c.get('headline', '')} | {c.get('hookPattern', '')} | {c.get('whyRelevant', '')} | {c.get('evidence', '')} | {src} |")
        md.append("")
        md.append("### Hashtag 調研候選")
        md.append("")
        md.append("| ID | 選用 | Hashtag | 證據 | heatVerified | 來源 |")
        md.append("| --- | --- | --- | --- | --- | --- |")
        chosen_h = set(research_summary.get("selectedTrendingHashtagIds") or [])
        for h in research_summary.get("hashtagCandidates") or []:
            src = f"[{h.get('sourceTitle') or h.get('sourceUrl', '')}]({h.get('sourceUrl', '')})"
            md.append(f"| {h.get('id', '')} | {'✅' if h.get('id') in chosen_h else '—'} | #{h.get('tag', '')} | {h.get('evidence', '')} | {'是' if h.get('heatVerified') else '否'} | {src} |")
        md.append("")
        md.append(f"**決定理由**：{research_summary.get('decisionRationale') or '—'}")
        if research_summary.get("rejectedNotes"):
            md.append("")
            md.append(f"**否決備註**：{research_summary['rejectedNotes']}")
    else:
        md.append("（缺少 copyResearch.json：未完成上網調研）")
    md.append("")
    md.append("## QA 結果")
    md.append("")
    md.append(f"- 網上調研：{'OK' if qa['researchOk'] else 'FAIL'}（文案候選 {qa['copyCandidatesCount']} 條、Hashtag 候選 {qa['hashtagCandidatesCount']} 個、查詢 {qa['researchQueries']} 條）")
    md.append(f"- Hashtag 總數＝5：{'OK' if qa['hashtagCountOk'] else 'FAIL'}（目前 {qa['totalHashtags']}）")
    md.append(f"- 名額 3 trending＋2 owned：{'OK' if qa['strategyOk'] else 'FAIL'}")
    md.append(f"- 重複：{', '.join(qa['duplicates']) or '無'}")
    md.append(f"- 廣告法命中：{', '.join(qa['adLawHits']) or '無'}")
    md.append(f"- 標題長度：{base['limits']['titleLength']}／{base['limits']['titleLimit']}（{'OK' if qa['titleWithinLimit'] else '超限，發布時截斷'}）")
    if warnings:
        md.append("")
        md.append("### 警告")
        md.append("")
        for w in warnings:
            md.append(f"- {w}")
    if errors:
        md.append("")
        md.append("### 錯誤")
        md.append("")
        for e in errors:
            md.append(f"- {e}")
    md.append("")
    md.append("## 下一步")
    md.append("")
    md.append("```powershell")
    md.append('py -3 skills\\S-socialPublish\\scripts\\preparePublish.py --video "<branch>\\T-009\\final_master.mp4" --cover "<branch>\\T-009\\covers\\cover_faceoff_9x16_trad.jpg" --title "<copyBrief.title>" --description "<copyBrief 正文>" --tags "#tag1 #tag2 #tag3 #tag4 #tag5"')
    md.append("```")
    md.append("")
    md.append("> `preparePublish.py` 沒有 `--copyBrief`；請由 `copyBrief.json` 逐項傳入 `--title`／`--description`／`--tags`（PowerShell 整串 tags 加引號）。若最終移除 BGM，重建發布包時同步清掉任何 BGM 曲名／作者／CC BY attribution。")
    md.append("")
    (out_dir / "caption.md").write_text("\n".join(md) + "\n", encoding="utf-8")
    return copy_brief


def main() -> int:
    configure_utf8()
    parser = argparse.ArgumentParser(description="T-009 發布文案與 Hashtag（先上網調研熱門文案＋Hashtag；Hashtag 3 蹭熱度＋2 品牌／店鋪／產品，上限 5）")
    parser.add_argument("--stage", choices=["prepare", "research", "finalize"], default="finalize")
    parser.add_argument("--folder", type=Path, help="分支目錄（讀 T-002／T-003／T-009；預設輸出 <folder>\\T-009\\copy）")
    parser.add_argument("--outDir", type=Path, help="輸出目錄（預設 <folder>\\T-009\\copy）")
    parser.add_argument("--draft", type=Path, help="copyDraft.json 路徑（finalize 預設 <outDir>\\copyDraft.json）")
    parser.add_argument("--research", type=Path, help="copyResearch.json 路徑（預設 <outDir>\\copyResearch.json；research／finalize 用）")
    parser.add_argument("--platform", default="douyin", help="平台：douyin／xiaohongshu／wechatChannels／bilibili／youtube／facebook／tiktok／instagram")
    parser.add_argument("--language", default="zh-Hant", help="主要語言：zh-Hant／zh-Hans／en／ja／ko")
    parser.add_argument("--variants", default="", help="語言版本，逗號分隔，如 zh-Hant,zh-Hans")
    parser.add_argument("--brand", default="", help="品牌名（owned hashtag 自建與繁簡保護用）")
    parser.add_argument("--product", default="", help="產品名（owned hashtag 自建用）")
    parser.add_argument("--shop", default="", help="店鋪名（owned hashtag 自建用）")
    parser.add_argument("--topic", default="", help="影片主題一句話")
    parser.add_argument("--title", default="", help="標題（--stage finalize 快速模式）")
    parser.add_argument("--caption", default="", help="文案正文（--stage finalize 快速模式）")
    parser.add_argument("--cta", default="", help="結尾 CTA（--stage finalize 快速模式）")
    parser.add_argument("--trending", default="", help="3 個蹭熱度 Hashtag，逗號分隔（快速模式）")
    parser.add_argument("--owned", default="", help="2 個自建 Hashtag，逗號分隔（省略時由 --brand／--product／--shop 自動生成）")
    parser.add_argument("--ownedTypes", default="", help="自建 Hashtag 類型，逗號分隔：brand,shop,product")
    parser.add_argument("--force", action="store_true", help="prepare 時覆寫已存在的 copyDraft.json／copyResearch.json")
    args = parser.parse_args()

    folder = args.folder.resolve() if args.folder else None
    out_dir = args.outDir.resolve() if args.outDir else ((folder / "T-009" / "copy") if folder else Path.cwd() / "T-009" / "copy")

    if args.stage == "prepare":
        out_dir.mkdir(parents=True, exist_ok=True)
        platform = norm_platform(args.platform)
        language = norm_lang(args.language)
        variants = [norm_lang(v) for v in parse_list(args.variants)] or [language]
        if language not in variants:
            variants.insert(0, language)
        context_md, info = build_context(folder, platform, args.brand, args.product, args.shop, args.topic)
        (out_dir / "copyContext.md").write_text(context_md, encoding="utf-8")
        topic = args.topic or info.get("topic", "")
        draft_path = out_dir / "copyDraft.json"
        if draft_path.exists() and not args.force:
            print(f"[T-009] 已存在草稿，保留不覆寫（--force 可覆寫）：{draft_path}")
        else:
            template = draft_template(platform, language, args.brand, args.product, args.shop, variants)
            template["topic"] = topic
            write_json(draft_path, template)
            print(f"[T-009] 文案草稿模板：{draft_path}")
        research_path = args.research.resolve() if args.research else (out_dir / "copyResearch.json")
        if research_path.exists() and not args.force:
            print(f"[T-009] 已存在調研檔，保留不覆寫（--force 可覆寫）：{research_path}")
        else:
            write_json(research_path, research_template(platform, language, topic, args.brand, args.product, args.shop))
            print(f"[T-009] 調研模板：{research_path}")
        print(f"[T-009] 文案上下文：{out_dir / 'copyContext.md'}")
        print("[T-009] 下一步：先用 WebSearch／general_search 上網搜尋熱門文案與對應 Hashtag，填 copyResearch.json 並做 selection → --stage research → 再寫 copyDraft.json → --stage finalize")
        return 0

    if args.stage == "research":
        out_dir.mkdir(parents=True, exist_ok=True)
        research_path = args.research.resolve() if args.research else (out_dir / "copyResearch.json")
        if not research_path.exists():
            print(f"[error] 找不到調研檔：{research_path}；請先跑 --stage prepare 並完成網上調研", file=sys.stderr)
            return 2
        try:
            research_raw = read_json(research_path)
        except Exception as exc:
            print(f"[error] copyResearch.json 解析失敗：{exc}", file=sys.stderr)
            return 2
        expected_platform = args.platform if args.platform != parser.get_default("platform") else None
        r_errors, r_warnings, r_norm = validate_research(research_raw, expected_platform=expected_platform)
        md = build_research_md(r_norm, r_errors, r_warnings)
        md_path = out_dir / "copyResearch.md"
        md_path.write_text(md, encoding="utf-8")
        print(f"[T-009] 調研紀錄：{md_path}")
        print(f"[T-009] 調研狀態：{r_norm.get('status')}；查詢 {len(r_norm.get('queries') or [])} 條；文案候選 {len(r_norm.get('copyCandidates') or [])} 條、Hashtag 候選 {len(r_norm.get('hashtagCandidates') or [])} 個")
        sel = r_norm.get("selection") or {}
        print(f"[T-009] 選用文案：{', '.join(sel.get('copyCandidateIds') or []) or '—'}")
        print("[T-009] 選用 Hashtag：" + (" ".join(f"#{h['tag']}" for h in r_norm.get("selectedTrendingCandidates") or []) or "—"))
        for w in r_warnings:
            print(f"[warn] {w}")
        if r_errors:
            for e in r_errors:
                print(f"[error] {e}", file=sys.stderr)
            print(f"[T-009] 調研 FAIL：共 {len(r_errors)} 項錯誤；請補齊 copyResearch.json 後重跑 --stage research", file=sys.stderr)
            return 2
        print("[T-009] 調研 PASS：已上網搜尋候選並做出選用決定，可開始寫文案 → --stage finalize")
        return 0

    # finalize：決定資料來源（CLI 快速模式 > draft 檔）
    draft_path = args.draft.resolve() if args.draft else (out_dir / "copyDraft.json")
    direct = any([args.title, args.caption, args.trending, args.owned])
    if direct:
        try:
            draft = build_draft_from_args(args)
        except ValueError as exc:
            print(f"[error] {exc}", file=sys.stderr)
            return 2
    else:
        if not draft_path.exists():
            print(f"[error] 找不到草稿：{draft_path}；請先跑 --stage prepare 並填好文案／Hashtag", file=sys.stderr)
            return 2
        try:
            draft = read_json(draft_path)
        except Exception as exc:
            print(f"[error] 草稿 JSON 解析失敗：{exc}", file=sys.stderr)
            return 2
        if args.platform and args.platform != parser.get_default("platform"):
            draft["platform"] = args.platform
        if args.brand and not draft.get("brand"):
            draft["brand"] = args.brand
        if args.product and not draft.get("product"):
            draft["product"] = args.product
        if args.shop and not draft.get("shop"):
            draft["shop"] = args.shop

    research_explicit = args.research.resolve() if args.research else None
    research_path = resolve_research_path(out_dir, draft, research_explicit, draft_path)
    research_errors: list[str] = []
    research_warnings: list[str] = []
    research_norm: dict[str, Any] = {}
    if not research_path.exists():
        research_errors.append(
            f"缺少 copyResearch.json（{research_path}）：必須先上網搜尋熱門文案與對應 Hashtag 候選，填好 copyResearch.json 並用 selection 決定用哪個（--stage research）"
        )
    else:
        try:
            research_raw = read_json(research_path)
        except Exception as exc:
            research_errors.append(f"copyResearch.json 解析失敗：{exc}")
        else:
            draft_platform = str(draft.get("platform") or "douyin")
            research_errors, research_warnings, research_norm = validate_research(research_raw, expected_platform=draft_platform)
            (out_dir / "copyResearch.md").write_text(build_research_md(research_norm, research_errors, research_warnings), encoding="utf-8")

    try:
        errors, warnings, base = validate_draft(draft, research_norm, research_errors, research_warnings)
    except Exception as exc:
        print(f"[error] {exc}", file=sys.stderr)
        return 2

    result = write_outputs(out_dir, draft, base, errors, warnings)

    print(f"[T-009] 文案包：{out_dir}")
    print(f"[T-009] 標題：{base['title']}（{base['limits']['titleLength']}／{base['limits']['titleLimit']} 字）")
    research_info = base.get("research") or {}
    if research_info:
        sel = research_info.get("selection") or {}
        print(f"[T-009] 網上調研：{research_info.get('status')}；查詢 {len(research_info.get('queries') or [])} 條；文案候選 {len(research_info.get('copyCandidates') or [])} 條、Hashtag 候選 {len(research_info.get('hashtagCandidates') or [])} 個")
        print(f"[T-009] 選用文案模式：{', '.join(sel.get('copyCandidateIds') or []) or '—'}；選用 trending Hashtag ID：{', '.join(sel.get('trendingHashtagIds') or []) or '—'}")
    print(f"[T-009] Hashtag：{result['hashtags']['total']} 個＝{len(result['hashtags']['trending'])} trending＋{len(result['hashtags']['owned'])} owned")
    for v in result["variants"]:
        print(f"[T-009] {v['language']}：{' '.join('#' + t for t in v['hashtags']['all'])}")
    for w in warnings:
        print(f"[warn] {w}")
    if errors:
        for e in errors:
            print(f"[error] {e}", file=sys.stderr)
        print(f"[T-009] QA FAIL：共 {len(errors)} 項錯誤；請修正 copyResearch.json／copyDraft.json 後重跑 finalize", file=sys.stderr)
        return 2
    print("[T-009] QA PASS：網上調研完成＋5 個 Hashtag（3 蹭熱度＋2 品牌／店鋪／產品）")
    print("[T-009] 對話交付文字（所有 T-009 完成後，必須把以下文案＋Hashtag 清單直接貼在回覆正文，格式照外星人 60s v2 對話，不可只發附件）：")
    for v in result["variants"]:
        hashtags_line = " ".join("#" + t for t in v["hashtags"]["all"])
        lang_label = "繁體版" if v["language"].lower().startswith("zh-hant") else ("簡體版" if v["language"].lower().startswith("zh-hans") else v["language"])
        print("")
        print(f"**{lang_label}**")
        print("```text")
        print(v["title"])
        print("")
        print(v["caption"])
        print("")
        print(hashtags_line)
        print("```")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())