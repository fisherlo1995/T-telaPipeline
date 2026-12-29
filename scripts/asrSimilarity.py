# -*- coding: utf-8 -*-
"""T-008 台詞相似度（升級 2026-12-25；2026-12-29 加粵語模式）：
- 預設（華語）：繁簡正規化；逐字用「帶聲調拼音＋多音字集合」比對，聲調不同（如 困 kùn→坤 kūn）不再算同音；LCS 回報 lcs、expectedPinyin、heardPinyin、mismatches、missingCount。
- 2026-12-28：阿拉伯數字按中文讀音比對（0→零 líng、9→九 jiǔ、4→四 sì…），避免劇本「UL94-V0」被 ASR 寫成「UL94V零」時把正確讀音誤判成錯讀；真讀錯（如 3C→飛C）仍 FAIL。
- 2026-12-29 粵語模式（mode=cantonese 或 --cantonese；專案 language 以 yue 開頭時由 auditIntegrityCheck 啟用）：
  Whisper/faster-whisper 的粵語轉寫常把香港口語「書面語化」（佢→他、仲→還、唔→不、返→回、嚟→來、咩→嗎、呢→這、嘅→的、咗→了、攞→拿、喺→在、哋→們、冇→沒…），
  故先做通用粵語書面↔口語詞彙正規化，再以 ToJyutping 的粵拼（去聲調，因 ASR 聲調不穩）做 LCS；回傳 lcs、expectedPinyin（粵拼）、heardPinyin、mismatches、missingCount。
  只做通用詞彙正規化，不逐句硬改；低分（<0.70）或漏讀過多仍 FAIL，mismatches 會列出供人工覆核。
stdin JSON: {"expected":"...","heard":"..."}（粵語可加 {"mode":"cantonese"} 或 CLI --cantonese）
stdout JSON: {"lcs":0.0-1.0,"expectedPinyin":"...","heardPinyin":"...","mismatches":[{"expected":"困(kun4)","heard":"坤(kun1)"}],"missingCount":0,"extraCount":0}
"""
import json, re, sys
from zhconv import convert

DIGIT_PY = {
    "0": "ling2", "1": "yi1", "2": "er4", "3": "san1", "4": "si4",
    "5": "wu3", "6": "liu4", "7": "qi1", "8": "ba1", "9": "jiu3",
}
DIGIT_JY = {
    "0": "ling4", "1": "jat1", "2": "ji6", "3": "saam1", "4": "sei3",
    "5": "ng5", "6": "luk6", "7": "cat1", "8": "baat3", "9": "gau2",
}

# 通用粵語口語↔書面語詞彙/虛詞對等（只用於粵語模式；較長詞先替換）
YUE_EQUIV = [
    ("游泳時", "游水嗰陣"), ("遊泳時", "游水嗰陣"), ("的時候", "嗰陣"), ("什麼", "咩"), ("哪裡", "邊度"),
    ("游泳", "游水"), ("遊泳", "游水"), ("回來", "返嚟"), ("發現", "見到"), ("馬上", "即刻"),
    ("突然", "忽然"), ("裏面", "入面"), ("裡面", "入面"), ("這間", "呢間"),
    ("店", "舖頭"), ("還", "仲"), ("不", "唔"), ("他", "佢"), ("她", "佢"), ("它", "佢"),
    ("這", "呢"), ("嗎", "咩"), ("麼", "咩"), ("的", "嘅"), ("了", "咗"),
    ("拿", "攞"), ("在", "喺"), ("看", "睇"), ("給", "俾"), ("們", "哋"),
    ("沒", "冇"), ("回", "返"), ("來", "嚟"), ("傷", "親"),
]


def tokens(text):
    """華語：回傳 [{'ch': 原字, 'set': 可接受帶調拼音集合, 'py': 主讀音}]"""
    from pypinyin import pinyin, Style
    s = convert(str(text or ""), "zh-hant").lower()
    out = []
    for ch in s:
        if "\u4e00" <= ch <= "\u9fff":
            try:
                py = pinyin(ch, style=Style.TONE3, heteronym=True, neutral_tone_with_five=True)[0]
            except Exception:
                py = []
            py = [str(x).lower() for x in py if x]
            if not py:
                py = [ch]
            out.append({"ch": ch, "set": set(py), "py": py[0]})
        elif ch in DIGIT_PY:
            t = ch.lower()
            out.append({"ch": ch, "set": {t, DIGIT_PY[t]}, "py": DIGIT_PY[t]})
        elif ch.isalnum():
            t = ch.lower()
            out.append({"ch": ch, "set": {t}, "py": t})
    return out


def norm_yue(text):
    s = convert(str(text or ""), "zh-hant").lower()
    for a, b in YUE_EQUIV:
        s = s.replace(a, b)
    return re.sub(r"[^a-z0-9\u4e00-\u9fff]", "", s)


def yue_tokens(text):
    """粵語：先做通用口語正規化，再用 ToJyutping 取粵拼；回傳 [{'ch','full','base'}]"""
    from ToJyutping import get_jyutping_list
    s = norm_yue(text)
    out = []
    for ch, jp in get_jyutping_list(s):
        if ch and "\u4e00" <= ch <= "\u9fff":
            full = (jp or "").split()[0].lower() if jp else ch
            base = re.sub(r"[1-6]$", "", full)
            out.append({"ch": ch, "full": full, "base": base})
        elif ch and ch in DIGIT_JY:
            full = DIGIT_JY[ch]
            out.append({"ch": ch, "full": full, "base": re.sub(r"[1-6]$", "", full)})
        elif ch and ch.isalnum():
            out.append({"ch": ch.lower(), "full": ch.lower(), "base": ch.lower()})
    return out


def same(a, b):
    return bool(a["set"] & b["set"])


def align(a, b, key=None):
    m, n = len(a), len(b)
    dp = [[0] * (n + 1) for _ in range(m + 1)]
    eq = (lambda x, y: x.get("base") == y.get("base")) if key else same
    for i in range(1, m + 1):
        ai = a[i - 1]
        for j in range(1, n + 1):
            if eq(ai, b[j - 1]):
                dp[i][j] = dp[i - 1][j - 1] + 1
            else:
                dp[i][j] = dp[i - 1][j] if dp[i - 1][j] >= dp[i][j - 1] else dp[i][j - 1]
    # backtrack
    i, j = m, n
    pairs = []
    while i > 0 and j > 0:
        if eq(a[i - 1], b[j - 1]) and dp[i][j] == dp[i - 1][j - 1] + 1:
            pairs.append((i - 1, j - 1))
            i -= 1
            j -= 1
        elif dp[i - 1][j] >= dp[i][j - 1]:
            i -= 1
        else:
            j -= 1
    pairs.reverse()
    return dp[m][n], pairs


data = json.loads(sys.stdin.buffer.read().decode("utf-8"))
cantonese = ("--cantonese" in sys.argv) or str(data.get("mode", "")).lower() == "cantonese" or str(data.get("language", "")).lower().startswith("yue")
a = yue_tokens(data.get("expected", "")) if cantonese else tokens(data.get("expected", ""))
b = yue_tokens(data.get("heard", "")) if cantonese else tokens(data.get("heard", ""))
matched, pairs = align(a, b, key="base" if cantonese else None)
ma = {p[0] for p in pairs}
mb = {p[1] for p in pairs}
un_a = [i for i in range(len(a)) if i not in ma]
un_b = [j for j in range(len(b)) if j not in mb]
mismatches = []
for k in range(max(len(un_a), len(un_b))):
    ea = a[un_a[k]] if k < len(un_a) else None
    hb = b[un_b[k]] if k < len(un_b) else None
    if cantonese:
        mismatches.append({
            "expected": f"{ea['ch']}({ea['full']})" if ea else "(缺)",
            "heard": f"{hb['ch']}({hb['full']})" if hb else "(漏讀)",
        })
    else:
        mismatches.append({
            "expected": f"{ea['ch']}({ea['py']})" if ea else "(缺)",
            "heard": f"{hb['ch']}({hb['py']})" if hb else "(漏讀)",
        })
# Cantonese: tone differences on matched syllables are reported separately (ASR tone unreliable; base-syllable match used for LCS)
tone_diffs = []
if cantonese:
    for i, j in pairs:
        if a[i]["full"] != b[j]["full"] and a[i]["base"] == b[j]["base"]:
            tone_diffs.append(f"{a[i]['ch']}({a[i]['full']})↔{b[j]['ch']}({b[j]['full']})")
denom = max(len(a), len(b)) or 1
out = {
    "lcs": matched / denom,
    "expectedPinyin": " ".join(x["full"] if cantonese else x["py"] for x in a),
    "heardPinyin": " ".join(x["full"] if cantonese else x["py"] for x in b),
    "mismatches": mismatches,
    "missingCount": len(un_a),
    "extraCount": len(un_b),
}
if cantonese:
    out["mode"] = "cantonese"
    out["toneDiffs"] = tone_diffs
print(json.dumps(out, ensure_ascii=False))