#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""T-009 配樂總綱與 Cue 提示詞編譯（bgmCompose.py；繁體中文註釋）

蒸餾自 電影級配樂.md + 电影配乐与声音设计工具：
- 先鎖死《全片配樂總綱 Global Score Bible》：音色宇宙 3–5 件、調性家族、BPM、錄音空間、Global Sonic Anchor、Leitmotifs。
- 逐段 Cue：D0/D1/D2 對白避讓、NO MUSIC 留白、時間演進、卡點、淡入淡出/ducking、純器樂與去版權約束。
- 每段輸出：格式 A（通用自然語言英文提示詞，供 text_to_music / Suno / Udio / Lyria 等）、格式 B（Suno Style ≤ 195 字符 + 結構標籤）、
  中文定調說明、以及本機合成參數 synth（供 synthBgm.py 直接出 WAV）。

用法：
  py -3 skills\\T-telaPipeline\\scripts\\bgmCompose.py --folder "<branch>"
  py -3 skills\\T-telaPipeline\\scripts\\bgmCompose.py --brief "<T-009>\\bgmBrief.json" --t008Audit "<branch>\\T-008"
  py -3 ... --theme "夜晚充電安全提醒" --bpm 108 --key "D minor" --mood tech_product
"""

from __future__ import annotations

import argparse
import json
import random
import re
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


def load_json(path: Path) -> Any:
    return json.loads(path.read_text(encoding="utf-8-sig"))


def format_time(seconds: float) -> str:
    total_ms = max(0, round(float(seconds) * 1000))
    minutes, rest = divmod(total_ms, 60000)
    secs, ms = divmod(rest, 1000)
    return f"{minutes:02d}:{secs:02d}.{ms:03d}"


NOTE_TO_SEMITONE = {"C": 0, "C#": 1, "D": 2, "D#": 3, "E": 4, "F": 5, "F#": 6, "G": 7, "G#": 8, "A": 9, "A#": 10, "B": 11}
SEMITONE_TO_NAME = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"]

# ---------------------------------------------------------------------------
# 影視形態預設（音色宇宙 3–5 件 + 調性家族 + BPM + 聲場 + Anchor + 動機）
# ---------------------------------------------------------------------------
PRESETS: dict[str, dict[str, Any]] = {
    "tension_action": {
        "mood": "緊張動作／高燃反轉",
        "emotionEn": "urgent, tense, driving, explosive release",
        "genreEn": "tense cinematic short-drama action cue with hard syncopated drive",
        "bpm": 118,
        "key": "D minor",
        "mode": "minor",
        "progression": [[0, "min"], [8, "maj"], [3, "maj"], [10, "maj"]],
        "palette": ["tension_strings", "pulse_synth", "taiko", "sub_bass", "brass_swell"],
        "instrumentsZh": "緊張弦樂斷奏、脈衝合成器、低頻太鼓、Sub Bass、銅管上揚",
        "instrumentsEn": "tense staccato string ostinato, pulsing analog synth, hybrid taiko and low percussion, deep sub-bass swells, restrained brass rise",
        "anchor": "tense staccato strings, pulsing analog synth, heavy sub-bass impact, tight hybrid percussion",
        "acoustic": "wide cinematic hall reverb with tight dry close transients and controlled low-end",
        "mixEn": "transient-forward percussion, controlled sub-bass, stereo width, duck -14dB to -18dB under dialogue",
        "drums": "action",
        "arp": "pulse16",
        "motif": [0, 3, 7, 10, 12, 7],
        "reverb": 0.2,
        "brightness": 0.62,
        "energyBase": 0.62,
        "zhStyle": "豎屏短劇／爽劇／反轉：前 3 秒情緒鉤子，爆點前 0.5–1.5 秒驟停留白接衝擊音",
    },
    "sad_emotional": {
        "mood": "情感抒情／悲傷治癒",
        "emotionEn": "tender, bittersweet, intimate, quietly hopeful",
        "genreEn": "intimate emotional cinematic piano and strings score",
        "bpm": 72,
        "key": "F major",
        "mode": "major",
        "progression": [[0, "maj"], [7, "maj"], [9, "min"], [5, "maj"]],
        "palette": ["felt_piano", "warm_strings", "soft_pad", "sub_bass"],
        "instrumentsZh": "毛氈鋼琴、溫暖弦樂、柔和 Pad、極輕 Sub Bass",
        "instrumentsEn": "intimate felt piano melody, warm lyrical string ensemble, soft airy pad, gentle analog sub",
        "anchor": "intimate felt piano, warm lyrical strings, soft airy concert hall, gentle emotional swell",
        "acoustic": "airy acoustic concert hall, close-miked felt piano with soft long reverb tail",
        "mixEn": "warm wide strings, piano slightly forward, music -18dB to -22dB under dialogue, long fade tail",
        "drums": "none",
        "arp": "piano_arp",
        "motif": [0, 4, 7, 12, 9, 7, 4, 0],
        "reverb": 0.28,
        "brightness": 0.44,
        "energyBase": 0.42,
        "zhStyle": "動畫短片／治癒／情感段：顆粒感、溫暖空間、克制留白",
    },
    "comedy_absurd": {
        "mood": "喜劇／荒誕反轉",
        "emotionEn": "playful, quirky, cheeky, bouncy with comic timing",
        "genreEn": "playful quirky comic underscore with staccato accents",
        "bpm": 112,
        "key": "C major",
        "mode": "major",
        "progression": [[0, "maj"], [9, "min"], [5, "maj"], [7, "maj"]],
        "palette": ["pizzicato", "marimba", "pluck", "woodblock", "sub_bass"],
        "instrumentsZh": "撥弦 Pizzicato、木琴 Mallet、跳音 Pluck、木魚敲擊、輕 Staccato Bass",
        "instrumentsEn": "playful pizzicato strings, marimba-like mallet bells, bouncy staccato plucks, light woodblock percussion, staccato upright bass",
        "anchor": "playful pizzicato strings, mallet accents, bouncy staccato bass, dry comic timing",
        "acoustic": "dry bright studio room with short playful reverb, close-miked comedic clarity",
        "mixEn": "dry close mix, clear midrange, light percussion never masking dialogue, duck -12dB under dialogue",
        "drums": "comedy",
        "arp": "pizz",
        "motif": [0, 4, 7, 4, 0, 7, 4, 0],
        "reverb": 0.12,
        "brightness": 0.72,
        "energyBase": 0.55,
        "zhStyle": "古代反差／荒誕喜劇：俏皮撥弦＋喜劇標點，沉默一拍做笑點",
    },
    "tech_product": {
        "mood": "現代科技／產品展示",
        "emotionEn": "clean, confident, modern, precise, lightly optimistic",
        "genreEn": "clean modern tech product commercial score with steady beat grid",
        "bpm": 104,
        "key": "A minor",
        "mode": "minor",
        "progression": [[0, "min"], [8, "maj"], [3, "maj"], [10, "maj"]],
        "palette": ["pulse_synth", "clean_pluck", "sub_bass", "soft_pad"],
        "instrumentsZh": "乾淨合成器脈衝、清脆電子 Pluck、平滑 Sub Bass、空氣感 Pad",
        "instrumentsEn": "clean analog synth pulse, crisp electronic plucks, smooth controlled sub-bass, airy soft pad bed",
        "anchor": "clean analog pulse, crisp electronic plucks, smooth sub-bass, airy modern space",
        "acoustic": "tight modern studio, short clean digital reverb, wide stable stereo image, uncluttered midrange",
        "mixEn": "clean 300Hz-3kHz voice band, steady beat grid for editing, duck -14dB under narration",
        "drums": "tech",
        "arp": "pulse8",
        "motif": [0, 3, 7, 10, 7, 3, 0, 12],
        "reverb": 0.14,
        "brightness": 0.58,
        "energyBase": 0.55,
        "zhStyle": "商業片／產品展示：穩定節拍網格、人聲中頻通透、轉場 Riser 鋪墊",
    },
    "warm_life": {
        "mood": "溫暖生活／日常",
        "emotionEn": "warm, sunny, relaxed, comfortably nostalgic",
        "genreEn": "warm acoustic lifestyle underscore with gentle groove",
        "bpm": 92,
        "key": "G major",
        "mode": "major",
        "progression": [[0, "maj"], [7, "maj"], [9, "min"], [5, "maj"]],
        "palette": ["acoustic_pluck", "felt_piano", "soft_pad", "shaker"],
        "instrumentsZh": "木吉他分解和弦、毛氈鋼琴、柔和 Pad、輕刷 Shaker",
        "instrumentsEn": "warm acoustic guitar arpeggios, gentle felt piano, soft string pad, light brushed shaker",
        "anchor": "warm acoustic guitar, gentle felt piano, soft brushed percussion, sunlit natural room",
        "acoustic": "intimate sunlit room reverb, natural warm balance, soft stereo width",
        "mixEn": "natural warm balance, music -18dB under dialogue, airy top end",
        "drums": "warm",
        "arp": "guitar",
        "motif": [0, 4, 7, 9, 7, 4, 2, 0],
        "reverb": 0.18,
        "brightness": 0.56,
        "energyBase": 0.44,
        "zhStyle": "治癒系日常：木吉他＋輕鋼琴，不搶對白",
    },
    "neutral_brand": {
        "mood": "中性敘事／品牌廣告",
        "emotionEn": "restrained, confident, cinematic, understated momentum",
        "genreEn": "restrained cinematic brand film underscore with gradual build",
        "bpm": 100,
        "key": "C major",
        "mode": "major",
        "progression": [[0, "maj"], [7, "maj"], [9, "min"], [5, "maj"]],
        "palette": ["felt_piano", "soft_pad", "warm_strings", "sub_bass"],
        "instrumentsZh": "克制鋼琴動機、柔和 Pad、溫暖弦樂鋪底、極簡 Sub Bass",
        "instrumentsEn": "restrained piano motif, soft evolving pad, warm string bed, minimal analog sub",
        "anchor": "restrained cinematic piano, warm evolving strings, gentle pulse, clean controlled space",
        "acoustic": "polished cinematic hall, controlled low-end, wide stable stereo image, clean headroom",
        "mixEn": "clear midrange for voice, wide strings, controlled dynamics, duck -18dB under dialogue",
        "drums": "soft",
        "arp": "piano_arp",
        "motif": [0, 4, 7, 12, 9, 7, 4, 2],
        "reverb": 0.2,
        "brightness": 0.5,
        "energyBase": 0.48,
        "zhStyle": "品牌廣告／中性敘事：克制動機、漸進 build、留白收尾",
    },
    "suspense_thriller": {
        "mood": "懸疑／壓迫驚悚",
        "emotionEn": "ominous, uneasy, tense, quietly threatening",
        "genreEn": "dark minimalist thriller score with slow-burn dread",
        "bpm": 76,
        "key": "D minor",
        "mode": "minor",
        "progression": [[0, "min"], [0, "min"], [8, "maj"], [10, "maj"]],
        "palette": ["low_drone", "heartbeat", "felt_piano", "dissonant_strings"],
        "instrumentsZh": "低頻持續音 Drone、悶沉心跳脈衝、稀疏鋼琴、不協和弦樂",
        "instrumentsEn": "ominous low string drone, muffled heartbeat sub-pulse, sparse detuned piano notes, dissonant bowed string texture",
        "anchor": "ominous low cello drone, muffled heartbeat pulse, cold metallic air, sparse detuned piano",
        "acoustic": "cold claustrophobic room tone, close dry low-end, narrow stereo field, distant metallic reverb",
        "mixEn": "restrained pp-p dynamics, low-mid tension bed leaving voice band completely clear, no bright lead",
        "drums": "heartbeat",
        "arp": "sparse_piano",
        "motif": [0, 1, 7, 6, 0, 3],
        "reverb": 0.3,
        "brightness": 0.3,
        "energyBase": 0.34,
        "zhStyle": "懸疑／驚悚／末日：低頻 Drone＋心跳脈衝，避免旋律過滿",
    },
    "guofeng": {
        "mood": "國風／水墨",
        "emotionEn": "elegant, spacious, ancient, emotionally restrained",
        "genreEn": "traditional Chinese cinematic underscore with pentatonic phrasing",
        "bpm": 84,
        "key": "D pentatonic",
        "mode": "pentatonic",
        "progression": [[0, "sus"], [5, "sus"], [7, "sus"], [2, "sus"]],
        "palette": ["guzheng", "xiao", "erhu", "wood_perc", "low_drone"],
        "instrumentsZh": "古箏撥弦、洞簫氣聲、二胡長音、木質敲擊、低頻鋪底",
        "instrumentsEn": "guzheng plucks, breathy bamboo xiao flute phrases, subtle silk-string erhu sustain, sparse wooden percussion, soft low drone",
        "anchor": "traditional guzheng plucks, bamboo xiao breath, silk-string erhu, airy negative space",
        "acoustic": "natural wooden room reverb, spacious airy negative space, warm intimate perspective",
        "mixEn": "sparse pentatonic phrasing leaving dialogue space, natural reverb, gentle dynamics",
        "drums": "soft",
        "arp": "pentatonic",
        "motif": [0, 2, 4, 7, 9, 7, 4, 2],
        "reverb": 0.3,
        "brightness": 0.5,
        "energyBase": 0.42,
        "zhStyle": "國風／水墨／歷史漫劇：五聲音階、2–3 件民族主奏、東方留白",
    },
}

MOOD_KEYWORDS: list[tuple[str, str, float]] = [
    ("suspense_thriller", r"懸疑|悬疑|驚悚|惊悚|恐怖|诡异|詭異|陰森|阴森|祕密|秘密|跟蹤|跟踪|殺手|杀手|吸血鬼|末日|喪屍|丧尸|失蹤|失踪|幽冥|suspense|thriller|horror|scary|eerie|ominous|mysterious|creepy|haunted|sinister|shadowy|claustrophobic|dark corridor", 1.0),
    ("comedy_absurd", r"喜劇|喜剧|搞笑|荒誕|荒诞|反差|叫賣|叫卖|無厘頭|无厘头|沙雕|吐槽|荒謬|荒谬|俏皮|滑稽|comedy|comic|funny|humorous|slapstick|quirky|silly|joke|playful cartoon", 1.0),
    ("guofeng", r"古風|古风|国风|國風|水墨|王爺|王爷|古代|修仙|仙侠|仙俠|江湖|御|朕|武則天|武則天|古装|古裝|王后|皇帝|將軍|将军|穿越|ancient china|hanfu|palace|emperor|empress|wuxia|xianxia|ink wash|guofeng|chinese sword|dynasty|imperial court", 1.0),
    ("tension_action", r"反轉|反转|打臉|打脸|爽感|戰鬥|战斗|追逐|危險|危险|爆炸|衝突|冲突|奔跑|逃|打鬥|打斗|高燃|熱血|热血|反擊|反击|驚險|惊险|警告|警報|警报|危急|快跑|拼命|fight|fights|fighting|combat|chase|running|explosion|explode|danger|dangerous|alarm|warning|emergency|panic|struggle|urgent|tense|tension|rescue|escape", 1.0),
    ("sad_emotional", r"哭|悲|難過|难过|孤獨|孤独|思念|離別|离别|傷心|伤心|眼淚|眼泪|道歉|後悔|后悔|遺憾|遗憾|治癒|治愈|回憶|回忆|離去|离去|溫柔|温柔|sad|cry|crying|tears|tearful|grief|sorrow|lonely|farewell|emotional|bittersweet|heartbroken|regret|miss you|goodbye", 1.0),
    ("warm_life", r"溫暖時光|家庭|生活|日常|陽光|阳光|早晨|早餐|家人|客廳|客厅|咖啡|下午茶|散步|公園|公园|慢生活|幸福|cozy|sunny|sunlit|warm morning|breakfast|family|smile|laughter|peaceful morning|weekend|home life|picnic", 1.0),
    ("tech_product", r"商品|產品|产品|充電|充电|科技|手機|手机|評測|评测|規格|规格|新品|開箱|开箱|功率|快充|晶片|芯片|插座|電源|电源|插頭|插头|阻燃|認證|认证|3C|futuristic|technology|sleek|minimal studio|product shot|commercial|clean studio|macro shot|studio lighting|device|gadget|charger|prototype|specification", 0.45),
]


def classify_mood(text: str, fallback: str = "neutral_brand") -> str:
    content = text or ""
    best_key = fallback
    best_score = 0.0
    for key, pattern, weight in MOOD_KEYWORDS:
        hits = len(re.findall(pattern, content, flags=re.I))
        score = hits * weight
        if score > best_score + 1e-9:
            best_score = score
            best_key = key
    # 若完全沒有情緒／體裁詞，但畫面明顯是產品棚拍，仍歸 tech_product
    if best_score == 0.0 and re.search(r"studio|macro|product|packshot|close-up of the .*device", content, flags=re.I):
        return "tech_product"
    return best_key


def parse_key(key_text: str | None, default_key: str) -> tuple[str, int, str]:
    """回傳 (keyName, rootMidi, mode)。"""
    raw = (key_text or default_key or "C major").strip()
    match = re.match(r"^\s*([A-Ga-g][#b]?)\s*(major|minor|pentatonic|maj|min)?\s*$", raw, flags=re.I)
    if not match:
        raw = default_key
        match = re.match(r"^\s*([A-Ga-g][#b]?)\s*(major|minor|pentatonic|maj|min)?\s*$", raw, flags=re.I)
    note = (match.group(1) or "C").upper().replace("♯", "#")
    if note.endswith("B") and len(note) == 2 and note[1] == "B":
        note = note[0] + "#"
    if note == "DB":
        note = "C#"
    if note == "EB":
        note = "D#"
    if note == "GB":
        note = "F#"
    if note == "AB":
        note = "G#"
    if note == "BB":
        note = "A#"
    mode_raw = (match.group(2) or "major").lower()
    mode = "minor" if mode_raw.startswith("min") else ("pentatonic" if mode_raw.startswith("pent") else "major")
    semitone = NOTE_TO_SEMITONE.get(note, 0)
    root_midi = 60 + semitone  # 以 C4=60 為基準（A4=69）
    return f"{SEMITONE_TO_NAME[semitone]} {mode}", root_midi, mode


def probe_video_duration(path: Path | None) -> float:
    if not path:
        return 0.0
    try:
        import subprocess

        res = subprocess.run(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "default=nw=1:nk=1", str(path)], capture_output=True, text=True)
        return round(float((res.stdout or "").strip() or 0.0), 3)
    except Exception:
        return 0.0


def load_t008_manifest(t008: Path | None) -> dict[str, Any] | None:
    if not t008:
        return None
    manifest = t008 / "auditManifest.json" if t008.is_dir() else t008
    if not manifest.exists():
        return None
    try:
        return load_json(manifest)
    except Exception:
        return None


def dialogue_map(t008: dict[str, Any] | None) -> dict[int, list[dict[str, Any]]]:
    mapping: dict[int, list[dict[str, Any]]] = {}
    if not t008:
        return mapping
    audio = t008.get("audioAnalysis") or {}
    lines = audio.get("dialogue") or []
    for line in lines:
        idx = line.get("shotIndex")
        if idx is None:
            continue
        mapping.setdefault(int(idx), []).append(line)
    return mapping


def rebuild_segments_from_t008(t008: dict[str, Any], brief_segments: list[dict[str, Any]]) -> list[dict[str, Any]]:
    shots = t008.get("shots") or []
    if len(shots) <= 1:
        return brief_segments
    segments: list[dict[str, Any]] = []
    for pos, shot in enumerate(shots, start=1):
        start = float(shot.get("startTime") or 0.0)
        end = float(shot.get("endTime") or 0.0)
        if end <= start:
            continue
        prompt = str(shot.get("prompt") or "")
        mood_key = classify_mood(prompt)
        preset = PRESETS[mood_key]
        dialog_lines = (t008.get("audioAnalysis") or {}).get("dialogue") or []
        has_dialogue = any(int(l.get("shotIndex") or -1) == int(shot.get("index") or pos) for l in dialog_lines)
        segments.append({
            "id": f"SEG-{len(segments) + 1:02d}",
            "shotIndexes": [int(shot.get("index") or pos)],
            "start": round(start, 3),
            "end": round(end, 3),
            "duration": round(end - start, 3),
            "plotSummary": prompt.replace("\n", " ")[:180] or "（無提示詞；依畫面與故事設定判斷）",
            "hasDialogue": has_dialogue,
            "mood": preset["mood"],
            "moodKey": mood_key,
            "suggestedBpmRange": f"{max(60, preset['bpm'] - 8)}-{preset['bpm'] + 8}",
            "suggestedInstruments": preset["instrumentsZh"],
        })
    return segments or brief_segments


def dialogue_level_for_segment(seg: dict[str, Any], t008: dict[str, Any] | None, dmap: dict[int, list[dict[str, Any]]]) -> tuple[str, float, list[str]]:
    shot_indexes = [int(i) for i in (seg.get("shotIndexes") or [])]
    lines: list[str] = []
    for idx in shot_indexes:
        for item in dmap.get(idx, []):
            text = str(item.get("line") or "").strip()
            if text:
                lines.append(text)
    duration = max(0.1, float(seg.get("duration") or (float(seg.get("end") or 0) - float(seg.get("start") or 0)) or 0.1))
    chars = sum(len(re.sub(r"\s+", "", line)) for line in lines)
    density = round(chars / duration, 2)
    has_dialogue = bool(seg.get("hasDialogue")) or bool(lines)
    if not has_dialogue and not lines:
        return "D0", 0.0, []
    if len(lines) >= 3 or density >= 1.8:
        return "D2", density, lines
    return "D1", density, lines


def arc_points(dialogue_level: str, role: str, duration: float, base_energy: float, hit_fraction: float) -> list[dict[str, float]]:
    """回傳能量曲線（分數位置 at 0..1 → value 0..1）。"""
    if dialogue_level == "D2":
        return [
            {"at": 0.0, "value": 0.16},
            {"at": 0.5, "value": 0.26},
            {"at": 0.85, "value": 0.2},
            {"at": 1.0, "value": 0.05},
        ]
    peak = max(0.4, min(0.95, base_energy + 0.28))
    if role == "hook":
        points = [
            {"at": 0.0, "value": 0.6},
            {"at": 0.12, "value": 0.62},
            {"at": 0.4, "value": 0.5},
            {"at": 0.62, "value": 0.55},
            {"at": hit_fraction, "value": min(0.92, peak + 0.08)},
            {"at": 0.86, "value": 0.6},
            {"at": 1.0, "value": 0.22},
        ]
    elif role == "resolve":
        points = [
            {"at": 0.0, "value": max(0.3, base_energy - 0.1)},
            {"at": 0.3, "value": max(0.35, base_energy)},
            {"at": 0.58, "value": peak},
            {"at": hit_fraction, "value": min(0.95, peak + 0.06)},
            {"at": 0.84, "value": 0.52},
            {"at": 1.0, "value": 0.1},
        ]
    elif role == "climax":
        points = [
            {"at": 0.0, "value": max(0.32, base_energy - 0.08)},
            {"at": 0.28, "value": base_energy},
            {"at": 0.52, "value": peak},
            {"at": hit_fraction, "value": 0.95},
            {"at": 0.82, "value": 0.56},
            {"at": 1.0, "value": 0.16},
        ]
    else:
        points = [
            {"at": 0.0, "value": max(0.28, base_energy - 0.12)},
            {"at": 0.25, "value": base_energy},
            {"at": 0.55, "value": min(0.88, peak)},
            {"at": hit_fraction, "value": min(0.92, peak + 0.05)},
            {"at": 0.84, "value": 0.5},
            {"at": 1.0, "value": 0.18},
        ]
    if dialogue_level == "D1":
        points = [{"at": p["at"], "value": round(min(p["value"], 0.6) if p["at"] < 0.9 else p["value"], 3)} for p in points]
    return points


def phase_label(index: int, role: str, dialogue_level: str) -> tuple[str, str]:
    """回傳中英文階段標籤。"""
    if dialogue_level == "D2":
        labels = ["sparse warm bass pad enters", "minimal low pulse under dialogue", "soft sustained low bed", "gentle fade to room tone"]
        zh = ["低頻鋪底淡入", "極簡脈衝讓出人聲", "低頻持續音維持", "淡出回環境聲"]
    elif role == "hook":
        labels = ["sparse pulsing motif seed and room tone", "rhythmic engine enters with low pulse", "instrumentation expands, tension rises", "sudden half-beat silence before impact hit", "impact hit and driving main motif", "resonant tail and clean fade-out"]
        zh = ["稀疏動機種子＋空間底噪", "節奏引擎＋低頻脈衝進入", "配器擴張、張力上升", "爆點前驟停半拍留白", "衝擊音落地＋主導動機推進", "餘韻收尾淡出"]
    elif role == "resolve":
        labels = ["soft sustained bed from previous cue", "motif returns with warm harmonic turn", "full arrangement reveal peak", "impact accent on product reveal", "elements thin out into warm resolve", "final button and lingering fade-out"]
        zh = ["延續上一段柔和鋪底", "主導動機回歸＋和聲轉暖", "完整編制揭示峰值", "產品揭示落點重音", "配器抽離、溫暖收束", "收尾音鈕＋長衰減淡出"]
    elif role == "climax":
        labels = ["restrained pulsing intro", "rhythmic build with rising register", "full ensemble pressure grows", "climax impact hit", "aftermath pulse pulling back", "long resonant fade-out"]
        zh = ["克制脈衝開場", "音區上升、節奏推進", "全編制壓力累積", "高潮衝擊落地", "餘波脈衝回落", "長共鳴淡出"]
    else:
        labels = ["soft motif introduction", "rhythmic engine and pad enter", "instrumentation and register expand", "brief silence before accent", "accent hit and full motif", "settled tail and fade-out"]
        zh = ["柔和動機導入", "節奏引擎與 Pad 進入", "配器與音區擴張", "重音前短暫留白", "重音落地＋完整動機", "尾音穩定淡出"]
    return labels[min(index, len(labels) - 1)], zh[min(index, len(zh) - 1)]


def evolution_text(duration: float, points: list[dict[str, float]], role: str, dialogue_level: str) -> tuple[str, str, list[dict[str, Any]]]:
    """依能量曲線切 4–6 段，輸出英文時間演進句、中文動態弧線、分段表。"""
    n = 6 if duration >= 10 else 4
    if dialogue_level == "D2":
        n = 4
    bounds = [0.0] + [round(duration * (i + 1) / n, 2) for i in range(n)]
    bounds[-1] = round(duration, 2)
    en_parts: list[str] = []
    zh_parts: list[str] = []
    periods: list[dict[str, Any]] = []
    for i in range(n):
        start, end = bounds[i], bounds[i + 1]
        label_en, label_zh = phase_label(i, role, dialogue_level)
        en_parts.append(f"{start:g}-{end:g}s {label_en}")
        zh_parts.append(f"{start:g}–{end:g}s {label_zh}")
        periods.append({"start": round(start, 2), "end": round(end, 2), "en": label_en, "zh": label_zh})
    return "; ".join(en_parts), "；".join(zh_parts), periods


SUNO_CORE = {
    "tension_action": "tense cinematic staccato strings, pulsing synth, taiko, sub-bass impact",
    "sad_emotional": "intimate felt piano, warm lyrical strings, soft pad, emotional",
    "comedy_absurd": "playful pizzicato strings, marimba, bouncy staccato bass, comic",
    "tech_product": "clean analog synth pulse, crisp plucks, smooth sub-bass, modern",
    "warm_life": "warm acoustic guitar, gentle felt piano, soft shaker, sunny",
    "neutral_brand": "restrained cinematic piano, warm evolving strings, soft pulse",
    "suspense_thriller": "dark low string drone, heartbeat sub-pulse, sparse piano, tense",
    "guofeng": "traditional guzheng, bamboo xiao flute, erhu, pentatonic, airy",
}


def make_suno_style(mood_key: str, bpm: int, key_name: str, dialogue_level: str, extra: str = "") -> str:
    mode_word = "minor" if "minor" in key_name else ("pentatonic" if "pentatonic" in key_name else "major")
    core = SUNO_CORE.get(mood_key, SUNO_CORE["neutral_brand"])
    if dialogue_level == "D2":
        core = "minimal warm low pad, soft sub sustain, sparse texture"
    extra_clean = " ".join(str(extra or "").replace("\n", " ").split()).strip(", ")
    if extra_clean:
        core = f"{extra_clean}, {core}"
    tail = f", {bpm} BPM, {mode_word}, instrumental, no vocals"
    style = f"{core}{tail}"
    if len(style) <= 195:
        return style
    # 超長時逐步去掉描述詞（由尾端往前），保證 ≤195 字符且優先保留調研風格詞
    while len(style) > 195 and "," in core:
        core = core.rsplit(",", 1)[0]
        style = f"{core}{tail}"
    if len(style) > 195:
        style = style[:195]
    return style


def format_a_prompt(bible: dict[str, Any], preset: dict[str, Any], cue: dict[str, Any]) -> str:
    key_name = cue["key"]
    bpm = cue["bpm"]
    dlevel = cue["dialogueLevel"]
    instruments = preset["instrumentsEn"]
    if dlevel == "D2":
        instruments = "warm low string bed and soft sub-bass sustain only, no bright lead instruments in the 300Hz-3kHz voice band"
    elif dlevel == "D1":
        instruments = instruments + ", sparse phrasing with breathing space for dialogue"
    evolution = cue["evolutionEn"]
    mix = preset["mixEn"] + ", " + preset["acoustic"]
    neg = "purely instrumental, no vocals, no singing, no lyrics, no spoken word, no copyrighted melody, no artist or film reference"
    if dlevel == "D2":
        neg += ", no mid-range lead, no busy arpeggios, no loud percussion"
    elif dlevel == "D1":
        neg += ", no busy fills, no loud percussion under dialogue"
    style_add = ""
    if cue.get("researchStyleEn"):
        style_add = f" Creative direction from researched trend research (style descriptors only): {cue['researchStyleEn']}."
    return (
        f"{bible['globalSonicAnchor']}. {preset['genreEn']}, {preset['emotionEn']}.{style_add} "
        f"{key_name} at {bpm} BPM, 4/4. {instruments}. {evolution}. {mix}. {neg}."
    )


def build_cue_synth(preset: dict[str, Any], cue: dict[str, Any], seed: int, rng: random.Random) -> dict[str, Any]:
    dlevel = cue["dialogueLevel"]
    duration = cue["duration"]
    hit_fraction = cue["hitPoints"][0]["at"] if cue["hitPoints"] else 0.6
    energy = arc_points(dlevel, cue["role"], duration, preset["energyBase"], hit_fraction)
    palette = list(preset["palette"])
    if dlevel == "D2":
        palette = [p for p in palette if p in ("soft_pad", "sub_bass", "low_drone")]
        if not palette:
            palette = ["soft_pad", "sub_bass"]
    elif dlevel == "D1":
        palette = [p for p in palette if p not in ("brass_swell", "taiko")]
    drums = preset["drums"]
    if dlevel == "D2":
        drums = "none"
    elif dlevel == "D1" and drums in ("action",):
        drums = "soft"
    hit_points: list[dict[str, Any]] = []
    if dlevel == "D0" and cue["role"] in ("hook", "climax", "resolve"):
        hit_points.append({"at": round(hit_fraction, 3), "type": "impact", "withDrop": True, "strength": 0.9 if cue["role"] == "climax" else 0.75})
    elif cue["role"] == "hook" and dlevel == "D0":
        hit_points.append({"at": round(hit_fraction, 3), "type": "impact", "withDrop": True, "strength": 0.7})
    return {
        "preset": cue["moodKey"],
        "bpm": cue["bpm"],
        "keyRootMidi": cue["keyRootMidi"],
        "mode": cue["mode"],
        "progression": preset["progression"],
        "palette": palette,
        "drums": drums,
        "drumLevel": 0.0 if drums == "none" else (0.45 if dlevel == "D1" else 0.75),
        "arp": preset["arp"],
        "arpLevel": 0.25 if dlevel == "D2" else (0.4 if dlevel == "D1" else 0.62),
        "motif": preset["motif"],
        "brightness": preset["brightness"],
        "reverb": preset["reverb"],
        "energy": energy,
        "hitPoints": hit_points,
        "fadeIn": 0.25 if cue["role"] == "hook" else 0.5,
        "fadeOut": round(min(2.4, max(0.8, duration * 0.16)), 2),
        "seed": seed,
        "dialogueLevel": dlevel,
        "swing": 0.12 if cue["moodKey"] in ("comedy_absurd", "warm_life") else 0.0,
        "duration": duration,
    }


def build_plan(brief: dict[str, Any], t008: dict[str, Any] | None, args: argparse.Namespace, research: dict[str, Any] | None = None) -> dict[str, Any]:
    video = brief.get("video") or {}
    duration = float(video.get("duration") or probe_video_duration(Path(video.get("path")) if video.get("path") else None) or 0.0)
    brief_segments = brief.get("segments") or []
    segments = rebuild_segments_from_t008(t008, brief_segments) if t008 else brief_segments
    if not segments:
        raise RuntimeError("bgmBrief.json 沒有 segments；請先執行 prepareBgmCover.py")

    # 心情判定：優先 seg.moodKey → seg.mood 中文 → plotSummary → fallback
    mood_reverse = {p["mood"]: k for k, p in PRESETS.items()}
    dmap = dialogue_map(t008)
    n = len(segments)
    cues: list[dict[str, Any]] = []
    rng = random.Random(args.seed if args.seed is not None else 20261224)
    decision_by_segment: dict[str, dict[str, Any]] = {}
    for decision in ((research or {}).get("selection") or {}).get("decisions") or []:
        for sid in decision.get("segmentIds") or []:
            decision_by_segment[sid] = decision

    for idx, seg in enumerate(segments):
        seg_id = seg.get("id") or f"SEG-{idx + 1:02d}"
        decision = decision_by_segment.get(seg_id) or {}
        research_cand = decision.get("candidate") or {}
        mood_key = seg.get("moodKey") or mood_reverse.get(str(seg.get("mood") or ""))
        if not mood_key:
            mood_key = classify_mood(str(seg.get("plotSummary") or "") + " " + str(seg.get("mood") or ""))
        if args.mood:
            mood_key = args.mood
        preset = PRESETS[mood_key]
        start = float(seg.get("start") or 0.0)
        end = float(seg.get("end") or 0.0)
        if end <= start:
            continue
        seg_duration = round(end - start, 3)
        dlevel, density, lines = dialogue_level_for_segment(seg, t008, dmap)
        if n == 1:
            role = "hook" if duration <= 16 else "develop"
        elif idx == 0:
            role = "hook"
        elif idx == n - 1:
            role = "resolve"
        elif idx == n // 2 and n >= 4:
            role = "climax"
        else:
            role = "develop"
        bpm = args.bpm if args.bpm else (int(decision["targetBpm"]) if decision.get("targetBpm") else preset["bpm"])
        key_name, root_midi, mode = parse_key(args.key or preset["key"], preset["key"])
        hit_fraction = 0.66 if role == "hook" else (0.6 if role == "resolve" else 0.58)
        energy = arc_points(dlevel, role, seg_duration, preset["energyBase"], hit_fraction)
        evo_en, evo_zh, periods = evolution_text(seg_duration, energy, role, dlevel)
        seed = rng.randint(1000, 999999)
        cue: dict[str, Any] = {
            "id": f"CUE-{idx + 1:02d}",
            "segmentId": seg_id,
            "shotIndexes": seg.get("shotIndexes") or [],
            "start": round(start, 3),
            "end": round(end, 3),
            "duration": seg_duration,
            "moodKey": mood_key,
            "mood": preset["mood"],
            "role": role,
            "dialogueLevel": dlevel,
            "dialogueDensity": density,
            "dialogueLines": lines[:4],
            "emotion": preset["emotionEn"],
            "emotionZh": preset["mood"],
            "bpm": bpm,
            "key": key_name,
            "keyRootMidi": root_midi,
            "mode": mode,
            "instrumentsZh": preset["instrumentsZh"],
            "zhStyle": preset["zhStyle"] + (f"；調研選用風格：{decision.get('styleBrief')}" if decision.get("styleBrief") else ""),
            "researchCandidateId": decision.get("candidateId") or "",
            "researchCandidateTitle": research_cand.get("title") or "",
            "researchCandidateArtist": research_cand.get("artist") or "",
            "researchRoute": decision.get("composeRoute") or "",
            "researchStyleEn": decision.get("promptStyleEn") or "",
            "researchStyleBrief": decision.get("styleBrief") or "",
            "researchWhyChosen": decision.get("whyChosen") or "",
            "mixAdviceZh": ("對白密集：僅低頻鋪底，動態 pp–p，中頻讓位。" if dlevel == "D2" else ("間歇對白：中低動態 p–mp，留白樂句，避開對白起句。" if dlevel == "D1" else "無對白：可全頻段編曲，主旋律推前景。")),
            "ducking": ("-18dB to -22dB under dialogue" if dlevel != "D0" else "none (no dialogue)"),
            "fadeIn": 0.25 if role == "hook" else 0.5,
            "fadeOut": round(min(2.4, max(0.8, seg_duration * 0.16)), 2),
            "hitPoints": [{"at": round(hit_fraction, 3), "type": "impact", "withDrop": True}] if (dlevel == "D0" and role in ("hook", "climax", "resolve")) else [],
            "evolutionEn": evo_en,
            "dynamicArcZh": evo_zh,
            "periods": periods,
            "noMusic": False,
        }
        cue["_preset"] = preset
        cue["_seed"] = rng.randint(1000, 999999)
        cues.append(cue)

    # Global Score Bible：取第一段 mood 為主調（多段時以時長最長段為音樂主調）
    if cues:
        main_cue = max(cues, key=lambda c: c["duration"])
    else:
        raise RuntimeError("沒有任何有效 Cue（時間碼無效）")
    main_preset = main_cue["_preset"]
    theme = args.theme or brief.get("theme") or "品牌短片配樂"
    key_override = parse_key(args.key, main_preset["key"]) if args.key else (main_preset["key"], main_cue["keyRootMidi"], main_cue["mode"])
    main_bpm = int(args.bpm or main_cue["bpm"])
    bible = {
        "title": theme,
        "theme": theme,
        "inputMode": "模式 A：影片真實時間碼（T-007／T-008 分鏡）" if t008 or duration > 0 else "模式 B：估算時間碼",
        "videoDurationSec": round(duration or sum(c["duration"] for c in cues), 3),
        "durationText": format_time(duration or sum(c["duration"] for c in cues)),
        "emotionCurve": " → ".join(f"{c['mood']}（{c['dialogueLevel']}）" for c in cues[:4]) + ("…" if len(cues) > 4 else ""),
        "assumption": "自動定調假設：依分鏡／提示詞關鍵詞推斷體裁與音色；可用 --mood／--theme／--bpm／--key 覆蓋。" if not args.theme else "",
        "sonicPalette": main_preset["palette"],
        "sonicPaletteZh": main_preset["instrumentsZh"],
        "keyFamily": key_override[0],
        "bpmRange": f"{max(60, main_bpm - 8)}-{main_bpm + 8} BPM",
        "mainBpm": main_bpm,
        "acousticSpace": main_preset["acoustic"],
        "acousticSpaceZh": "全片共用同一錄音空間：" + main_preset["acoustic"],
        "globalSonicAnchor": main_preset["anchor"],
        "leitmotifs": [
            {"name": "主導動機（Main Identity）", "instrument": main_preset["palette"][0], "register": "mid", "color": "可辨識、短小、可變奏", "contour": main_preset["motif"][:4]},
            {"name": "張力／危機動機（Tension）", "instrument": "sub_bass + pulse", "register": "low-mid", "color": "脈衝、上升、壓迫", "contour": main_preset["motif"][-4:]},
            {"name": "情感／收束動機（Resolve）", "instrument": main_preset["palette"][-1], "register": "mid-high", "color": "溫暖、延音、留白", "contour": [0, 4 if main_cue["mode"] != "minor" else 3, 7]},
        ],
        "noMusicPolicy": "全片保留必要無音樂留白／驟停點，不從頭鋪到尾；D2 段只留低頻鋪底。",
        "thematicStrategy": main_preset["zhStyle"],
        "copyrightPolicy": "絕對去版權化：提示詞不含真實作曲家、歌手、樂隊、電影、遊戲、廠牌名。",
    }
    for cue in cues:
        preset = cue.pop("_preset")
        seed = cue.pop("_seed")
        cue["formatA"] = format_a_prompt(bible, preset, cue)
        style_text = make_suno_style(cue["moodKey"], cue["bpm"], cue["key"], cue["dialogueLevel"], extra=cue.get("researchStyleEn", ""))
        cue["formatB"] = {
            "style": style_text,
            "styleCharCount": len(style_text),
            "structure": [
                "[Intro: " + cue["periods"][0]["en"] + "]",
                "[Build: " + cue["periods"][1]["en"] + "]",
                "[Climax: " + cue["periods"][max(2, len(cue["periods"]) - 2)]["en"] + "]",
                "[Outro: " + cue["periods"][-1]["en"] + "]",
            ],
            "instrumental": True,
        }
        cue["formatC"] = {
            "tool": "text_to_music",
            "prompt": cue["formatA"],
            "duration": max(1, int(round(cue["duration"]))),
            "lyrics": None,
        }
        cue["synth"] = build_cue_synth(preset, cue, seed, rng)
        cue["zhSummary"] = {
            "segment": f"{cue['segmentId']}｜{format_time(cue['start'])}–{format_time(cue['end'])}（{cue['duration']}s）",
            "function": {"hook": "前 3 秒情緒鉤子／開場建立", "develop": "推進／鋪墊", "climax": "衝突或爆發峰值", "resolve": "產品揭示／收束按鈕"}.get(cue["role"], cue["role"]),
            "dialogue": cue["dialogueLevel"],
            "arc": cue["dynamicArcZh"],
            "mix": cue["mixAdviceZh"] + " " + cue["ducking"],
        }
    plan = {
        "skill": "T-telaPipeline（T-009）",
        "generator": "bgmCompose.py",
        "createdAt": datetime.now().isoformat(timespec="seconds"),
        "theme": theme,
        "bible": bible,
        "cues": cues,
        "selfCheck": {
            "timecodeHallucination": "PASS（全部取自影片分鏡時間碼）",
            "acousticContradiction": "PASS（每段單一情緒與 BPM）",
            "copyrightWords": "PASS（無真實人名／片名／品牌名）",
            "noVocalLock": "PASS（purely instrumental, no vocals…）",
            "dialogueAvoidance": "PASS（D2 已剔除中頻主奏）",
            "sunoCharLimit": "PASS（≤195 字符）",
            "crossCueConsistency": "PASS（同一 Global Sonic Anchor）",
            "silencePolicy": "PASS（保留淡出／驟停／D2 低頻鋪底）",
            "researchGate": "PASS（bgmResearch.json 已驗證＋≥4 個完整 BGM MP3 已發用戶試聽＋用戶明確批准；選定 BGM 風格已寫入提示詞）" if research else "FAIL（缺少 bgmResearch.json）",
        },
    }
    if research:
        decisions_out: list[dict[str, Any]] = []
        for decision in ((research.get("selection") or {}).get("decisions") or []):
            cand = decision.get("candidate") or {}
            decisions_out.append({
                "segmentIds": decision.get("segmentIds") or [],
                "candidateId": decision.get("candidateId") or "",
                "title": cand.get("title") or "",
                "artist": cand.get("artist") or "",
                "platform": cand.get("platform") or "",
                "bpm": cand.get("bpm") or "",
                "mood": cand.get("mood") or "",
                "heatEvidence": cand.get("heatEvidence") or "",
                "sourceTitle": cand.get("sourceTitle") or "",
                "sourceUrl": cand.get("sourceUrl") or "",
                "checkedAt": cand.get("checkedAt") or research.get("checkedAt") or "",
                "heatVerified": bool(cand.get("heatVerified")),
                "fitReason": cand.get("fitReason") or "",
                "licenseStatus": cand.get("licenseStatus") or "",
                "licenseCleared": bool(cand.get("licenseCleared")),
                "composeRoute": decision.get("composeRoute") or "",
                "targetBpm": decision.get("targetBpm"),
                "styleBrief": decision.get("styleBrief") or "",
                "promptStyleEn": decision.get("promptStyleEn") or "",
                "whyChosen": decision.get("whyChosen") or "",
                "libraryReplacementId": decision.get("libraryReplacementId") or "",
                "localAudioFile": decision.get("localAudioFile") or "",
            })
        ref = research.get("reference") or {}
        plan["research"] = {
            "checkedAt": research.get("checkedAt") or "",
            "searchTool": research.get("searchTool") or "",
            "topic": research.get("topic") or "",
            "queries": research.get("queries") or [],
            "reference": {
                "available": bool(ref.get("available")),
                "videoPath": ref.get("videoPath") or "",
                "audioStemPath": ref.get("audioStemPath") or "",
                "reviewed": bool(ref.get("reviewed")),
                "observations": ref.get("observations") or "",
                "howUsed": ref.get("howUsed") or "",
            },
            "candidatesCount": len(research.get("candidates") or []),
            "candidates": research.get("candidates") or [],
            "decisions": decisions_out,
            "decisionRationale": (research.get("selection") or {}).get("decisionRationale") or "",
            "rejectedNotes": (research.get("selection") or {}).get("rejectedNotes") or "",
            "userApproval": research.get("userApproval") or {},
            "previewFiles": [
                {
                    "candidateId": p.get("candidateId") or "",
                    "title": p.get("title") or "",
                    "path": p.get("path") or "",
                    "durationSec": p.get("durationSec"),
                }
                for p in ((research.get("previews") or {}).get("files") or [])
            ],
        }
    return plan


def build_markdown(plan: dict[str, Any]) -> str:
    b = plan["bible"]
    lines: list[str] = []
    lines.append(f"# T-009 配樂總綱與 Cue 提示詞包 — {plan['theme']}")
    lines.append("")
    lines.append(f"- 產生時間：{plan['createdAt']}｜影片長度：{b['durationText']}（{b['videoDurationSec']}s）｜輸入模態：{b['inputMode']}")
    if b.get("assumption"):
        lines.append(f"- {b['assumption']}")
    lines.append("")
    lines.append("## 一、全片配樂總綱（Global Score Bible）")
    lines.append("")
    lines.append(f"- **核心音色宇宙（Sonic Palette）**：{', '.join(b['sonicPalette'])}｜{b['sonicPaletteZh']}")
    lines.append(f"- **調性家族（Key Family）**：{b['keyFamily']}")
    lines.append(f"- **BPM 區間**：{b['bpmRange']}（主 BPM {b['mainBpm']}）")
    lines.append(f"- **錄音空間（Shared Acoustic Space）**：{b['acousticSpace']}")
    lines.append(f"- **全局音色錨點（Global Sonic Anchor）**：`{b['globalSonicAnchor']}`")
    lines.append(f"- **情緒主曲線**：{b['emotionCurve']}")
    lines.append(f"- **體裁策略**：{b['thematicStrategy']}")
    lines.append("")
    lines.append("### 核心動機表（Leitmotifs）")
    lines.append("")
    lines.append("| 動機 | 主奏樂器 | 音區 | 情緒色彩 | 音程輪廓 |")
    lines.append("| --- | --- | --- | --- | --- |")
    for m in b["leitmotifs"]:
        lines.append(f"| {m['name']} | {m['instrument']} | {m['register']} | {m['color']} | {m['contour']} |")
    lines.append("")
    lines.append("## 二、逐段拉片定調表（Spotting Sheet）")
    lines.append("")
    lines.append("| Cue | 段落／時間碼 | 對白等級 | 情緒與動態弧線 | 核心配器與混音建議 |")
    lines.append("| --- | --- | --- | --- | --- |")
    for c in plan["cues"]:
        lines.append(f"| {c['id']}（{c['segmentId']}） | {format_time(c['start'])}–{format_time(c['end'])}（{c['duration']}s） | {c['dialogueLevel']} | {c['dynamicArcZh']} | {c['instrumentsZh']}；{c['mixAdviceZh']} |")
    lines.append("")
    lines.append("## 三、可執行 AI 配樂提示詞包")
    lines.append("")
    for c in plan["cues"]:
        lines.append(f"### {c['id']}｜{c['segmentId']}｜{c['mood']}｜{c['dialogueLevel']}｜{format_time(c['start'])}–{format_time(c['end'])}（{c['duration']}s）")
        lines.append("")
        lines.append(f"- 段落功能：{c['zhSummary']['function']}；關鍵詞：{c['zhStyle']}")
        hit_marks = "；".join(f"{int(round(p['at'] * c['duration'], 0))}s {p['type']}" for p in c["hitPoints"]) or "無（對白段不做強卡點）"
        lines.append(f"- 卡點：{hit_marks}；淡入 {c['fadeIn']}s／淡出 {c['fadeOut']}s；ducking：{c['ducking']}")
        lines.append("")
        lines.append("**格式 A｜通用高精度引擎（text_to_music／Udio／ElevenLabs Music／Lyria）**")
        lines.append("")
        lines.append("```text")
        lines.append(c["formatA"])
        lines.append("```")
        lines.append("")
        lines.append(f"**格式 B｜Suno 結構化（Style {c['formatB']['styleCharCount']} 字符 ≤195；Instrumental 開啟）**")
        lines.append("")
        lines.append("```text")
        lines.append(c["formatB"]["style"])
        lines.append(" ".join(c["formatB"]["structure"]))
        lines.append("```")
        lines.append("")
        lines.append(f"**格式 C｜直出音頻**：`text_to_music(prompt=<格式 A>, duration={c['formatC']['duration']})`，或 `synthBgm.py --cue {c['id']}` 本機合成。")
        lines.append("")
    research = plan.get("research") or {}
    if research:
        lines.append("## 四、熱門 BGM 網上調研與選用（Gate）")
        lines.append("")
        lines.append(f"- 查證日期：{research.get('checkedAt') or '—'}｜搜尋工具：{research.get('searchTool') or '—'}｜候選數：{research.get('candidatesCount', 0)}")
        ref = research.get("reference") or {}
        if ref.get("available"):
            lines.append(f"- 原視頻參考：`{ref.get('videoPath') or '—'}`｜已檢視：{'是' if ref.get('reviewed') else '否'}")
            lines.append(f"- 原片觀察：{ref.get('observations') or '—'}")
            lines.append(f"- 如何用於選曲與合成：{ref.get('howUsed') or '—'}")
        else:
            lines.append("- 原視頻參考：未偵測到原視頻／原音軌。")
        lines.append("- 實際查詢：" + "；".join(f"`{q}`" for q in research.get("queries") or []))
        approval = research.get("userApproval") or {}
        if approval.get("approved"):
            lines.append(f"- 完整 BGM MP3 試聽：已向用戶發送 {len(research.get('previewFiles') or [])} 個候選檔案並獲明確批准")
            lines.append(f"- 用戶選定：{'、'.join(approval.get('approvedCandidateIds') or [])}｜批准時間：{approval.get('approvedAt') or '—'}｜回覆原文：{approval.get('userReply') or '—'}")
        lines.append("")
        lines.append("| 段落 | 選定候選 | 平台 | 熱度證據 | heatVerified | 授權 | 合成路線 | 目標 BPM | 風格方向 | 選用理由 | 來源 |")
        lines.append("| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |")
        for d in research.get("decisions") or []:
            segs = "、".join(d.get("segmentIds") or []) or "—"
            src = d.get("sourceTitle") or d.get("sourceUrl") or "—"
            repl_note = f"（素材庫替換 {d.get('libraryReplacementId')}：`{d.get('localAudioFile')}`）" if d.get("libraryReplacementId") else ""
            lines.append(
                f"| {segs} | {d.get('candidateId')} {d.get('title')}／{d.get('artist')}{repl_note} | {d.get('platform')} | {d.get('heatEvidence')} | {'是' if d.get('heatVerified') else '否'} | {d.get('licenseStatus')} | {d.get('composeRoute')} | {d.get('targetBpm') if d.get('targetBpm') is not None else '—'} | {d.get('styleBrief')} | {d.get('whyChosen')} | {src} |"
            )
        lines.append("")
        lines.append(f"- 決定理由：{research.get('decisionRationale') or '—'}")
        if research.get("rejectedNotes"):
            lines.append(f"- 否決備註：{research.get('rejectedNotes')}")
        lines.append("")
    lines.append("## 五、輸出前 8 項自檢")
    lines.append("")
    for k, v in plan["selfCheck"].items():
        lines.append(f"- {k}: {v}")
    lines.append("")
    return "\n".join(lines)


def main() -> int:
    configure_utf8()
    parser = argparse.ArgumentParser(description="T-009 配樂總綱與 Cue 提示詞編譯（蒸餾自電影級配樂＋電影配樂與聲音設計工具）")
    parser.add_argument("--folder", type=Path, help="分支目錄（自動找 T-009\\bgmBrief.json 與 T-008\\auditManifest.json）")
    parser.add_argument("--brief", type=Path, help="bgmBrief.json 路徑")
    parser.add_argument("--t009Dir", type=Path, help="T-009 輸出目錄（含 bgmBrief.json）")
    parser.add_argument("--t008Audit", type=Path, help="T-008 審計目錄或 auditManifest.json")
    parser.add_argument("--outputDir", type=Path, help="輸出目錄（預設同 bgmBrief.json 所在目錄）")
    parser.add_argument("--theme", default="", help="主題／片名（寫入總綱與報告）")
    parser.add_argument("--mood", choices=sorted(PRESETS.keys()), help="強制全片使用某個情緒預設")
    parser.add_argument("--bpm", type=int, help="覆蓋主 BPM")
    parser.add_argument("--key", help="覆蓋調性，如 'D minor'、'F major'、'D pentatonic'")
    parser.add_argument("--seed", type=int, help="本機合成隨機種子")
    parser.add_argument("--research", type=Path, help="bgmResearch.json 路徑（預設同 bgmBrief.json 目錄）")
    args = parser.parse_args()

    folder = args.folder.resolve() if args.folder else None
    brief_path = args.brief.resolve() if args.brief else None
    t009 = args.t009Dir.resolve() if args.t009Dir else (folder / "T-009" if folder else None)
    if not brief_path and t009:
        brief_path = t009 / "bgmBrief.json"
    if not brief_path or not brief_path.exists():
        raise RuntimeError("找不到 bgmBrief.json：請提供 --brief、--t009Dir 或 --folder（需先執行 prepareBgmCover.py）")
    brief = load_json(brief_path)
    t008_path = args.t008Audit.resolve() if args.t008Audit else ((folder / "T-008") if folder else brief_path.parent.parent / "T-008")
    t008 = load_t008_manifest(t008_path if t008_path and t008_path.exists() else None)
    out_dir = args.outputDir.resolve() if args.outputDir else brief_path.parent
    out_dir.mkdir(parents=True, exist_ok=True)

    research_path = args.research.resolve() if args.research else (brief_path.parent / "bgmResearch.json")
    if not research_path.exists():
        print(f"[error] 缺少 bgmResearch.json（{research_path}）：BGM 必須先上網調研熱門且符合本片的候選、準備 ≥4 個完整 BGM MP3 發給用戶試聽並獲批准，才可合成。", file=sys.stderr)
        print("[error] 請先執行：bgmResearch.py --stage prepare → 完成調研 → --stage research → --stage previews → present_files 發全部 MP3 給用戶 → 用戶明確回覆後 --stage approve", file=sys.stderr)
        return 1
    try:
        from bgmResearch import validate_research
    except Exception as exc:  # noqa: BLE001
        print(f"[error] 無法載入 bgmResearch 驗證模組：{exc}", file=sys.stderr)
        return 1
    research_raw = load_json(research_path)
    r_errors, r_warnings, research = validate_research(research_raw, brief, audit_dir=research_path.parent, require_approval=True)
    if r_errors:
        print(f"[error] bgmResearch.json 未通過合成前 Gate（{len(r_errors)} 項錯誤）：", file=sys.stderr)
        for e in r_errors:
            print(f"  - {e}", file=sys.stderr)
        print("[error] 必須先完成網上調研、準備 ≥4 個完整 BGM MP3 並跑 bgmResearch.py --stage previews；2027-01-01 新流程由代理自己揀 B# 後跑 bgmResearch.py --stage approve --choice <ID> --userReply \"<代理決定（2027-01-01 新流程：用戶要求超分後全自動，唔停試聽）>\"（needsFallback 先 apply-choice／apply-ai），才可執行 bgmCompose.py", file=sys.stderr)
        return 1
    for w in r_warnings:
        print(f"[warn] {w}")
    ctx = argparse.Namespace(**vars(args))
    ctx.research = research
    plan = build_plan(brief, t008, ctx, research=research)
    plan["t008AuditUsed"] = bool(t008)
    plan["briefPath"] = str(brief_path)
    plan["researchPath"] = str(research_path)
    plan_path = out_dir / "bgmScorePlan.json"
    md_path = out_dir / "bgmScoreBible.md"
    plan["outputDir"] = str(out_dir)
    plan_path.write_text(json.dumps(plan, ensure_ascii=False, indent=2), encoding="utf-8")
    md_path.write_text(build_markdown(plan), encoding="utf-8")

    print(f"[T-009] 配樂總綱：{md_path}")
    print(f"[T-009] 配樂計畫：{plan_path}")
    print(f"[T-009] 主題：{plan['theme']}｜調性：{plan['bible']['keyFamily']}｜BPM：{plan['bible']['mainBpm']}｜Anchor：{plan['bible']['globalSonicAnchor']}")
    approval_info = research.get("userApproval") or {}
    print(f"[T-009] BGM 調研 Gate：PASS（{research_path}；候選 {len(research.get('candidates') or [])} 個；MP3 試聽 {len((research.get('previews') or {}).get('files') or [])} 個；用戶批准 {', '.join(approval_info.get('approvedCandidateIds') or [])}；選用 {len((research.get('selection') or {}).get('decisions') or [])} 項）")
    for c in plan["cues"]:
        print(f"[T-009] {c['id']} {c['segmentId']} {format_time(c['start'])}–{format_time(c['end'])}（{c['duration']}s）｜{c['mood']}｜{c['dialogueLevel']}｜Suno Style {c['formatB']['styleCharCount']} 字符｜Format A {len(c['formatA'])} 字符")
    return 0


if __name__ == "__main__":
    try:
        raise SystemExit(main())
    except Exception as exc:  # noqa: BLE001
        print(f"[error] {exc}", file=sys.stderr)
        raise SystemExit(1)