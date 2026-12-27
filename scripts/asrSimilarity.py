# -*- coding: utf-8 -*-
"""T-008 台詞相似度（升級 2026-12-25）：
- 繁簡正規化；逐字用「帶聲調拼音＋多音字集合」比對，聲調不同（如 困 kùn→坤 kūn）不再算同音；
- LCS 逐字比對，回報 lcs（0–1）、expectedPinyin、heardPinyin、mismatches（聽錯／漏讀的音節）。
- 2026-12-28：阿拉伯數字按中文讀音比對（0→零 líng、9→九 jiǔ、4→四 sì…），避免劇本「UL94-V0」被 ASR 寫成「UL94V零」時把正確讀音誤判成錯讀；真讀錯（如 3C→飛C）仍 FAIL。
stdin JSON: {"expected":"...","heard":"..."}
stdout JSON: {"lcs":0.0-1.0,"lcsPrimary":..., "expectedPinyin":"...","heardPinyin":"...","mismatches":[{"expected":"困(kun4)","heard":"坤(kun1)"}],"missingCount":0,"extraCount":0}
"""
import json, re, sys
from zhconv import convert
from pypinyin import pinyin, Style

DIGIT_PY = {
    "0": "ling2", "1": "yi1", "2": "er4", "3": "san1", "4": "si4",
    "5": "wu3", "6": "liu4", "7": "qi1", "8": "ba1", "9": "jiu3",
}


def tokens(text):
    """回傳 [{'ch': 原字, 'set': 可接受帶調拼音集合, 'py': 主讀音}]"""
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


def same(a, b):
    return bool(a["set"] & b["set"])


def align(a, b):
    m, n = len(a), len(b)
    dp = [[0] * (n + 1) for _ in range(m + 1)]
    for i in range(1, m + 1):
        ai = a[i - 1]
        for j in range(1, n + 1):
            if same(ai, b[j - 1]):
                dp[i][j] = dp[i - 1][j - 1] + 1
            else:
                dp[i][j] = dp[i - 1][j] if dp[i - 1][j] >= dp[i][j - 1] else dp[i][j - 1]
    # backtrack
    i, j = m, n
    pairs = []
    while i > 0 and j > 0:
        if same(a[i - 1], b[j - 1]) and dp[i][j] == dp[i - 1][j - 1] + 1:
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
a = tokens(data.get("expected", ""))
b = tokens(data.get("heard", ""))
matched, pairs = align(a, b)
ma = {p[0] for p in pairs}
mb = {p[1] for p in pairs}
un_a = [i for i in range(len(a)) if i not in ma]
un_b = [j for j in range(len(b)) if j not in mb]
mismatches = []
for k in range(max(len(un_a), len(un_b))):
    ea = a[un_a[k]] if k < len(un_a) else None
    hb = b[un_b[k]] if k < len(un_b) else None
    mismatches.append({
        "expected": f"{ea['ch']}({ea['py']})" if ea else "(缺)",
        "heard": f"{hb['ch']}({hb['py']})" if hb else "(漏讀)",
    })
denom = max(len(a), len(b)) or 1
out = {
    "lcs": matched / denom,
    "expectedPinyin": " ".join(x["py"] for x in a),
    "heardPinyin": " ".join(x["py"] for x in b),
    "mismatches": mismatches,
    "missingCount": len(un_a),
    "extraCount": len(un_b),
}
print(json.dumps(out, ensure_ascii=False))