# T-009 發布文案與 Hashtag 方法（先網上調研熱門文案＋對應 Hashtag，再決定用哪個）

> 適用：短片／帶貨影片完成封面後，T-009 要產出可直接貼到抖音、小紅書、視頻號、B站、YouTube Shorts、TikTok、Instagram、Facebook 的**文案（標題＋正文＋CTA）**與 **Hashtag**。
>
> 硬性規則（用戶 2026-12-24 指定）：
> 1. **先上網搜尋熱門文案和對應的 Hashtag，再決定用哪個**——不得憑空寫「熱門」、不得跳過調研直接寫稿；候選與選用決定要寫入 `copyResearch.json` 並經 `makeCopyHashtags.py --stage research` 驗證。
> 2. **Hashtag 上限 5 個；必須剛好 5 個 = 3 個蹭熱度（要符合該影片，且從調研候選中選出）＋ 2 個自建 Hashtag（品牌／店鋪／產品）**。多一個、少一個、名額錯、重複、用未調研的 trending tag、未完成調研，`makeCopyHashtags.py` 都會報錯（exit 2）。
> 3. **所有 T-009 完成後，必須把文案＋Hashtag 清單以「外星人 60s v2」對話形式直接貼在回覆正文**：`**繁體版**` 下面一個 ```text 代碼塊（標題／空行／正文全文／空行／5 個 `#` 空格分隔 Hashtag），再 `**簡體版**` 下面一個同樣 ```text 代碼塊；唔用「標題：／正文：／Hashtag：」標籤；唔可以只發 `caption.md`／`hashtags.json` 附件或只寫摘要。（用戶 2026-12-31 定，見 r47）

## 1. 流程總覽（調研 Gate 不可跳）

```text
T-002 劇本 + T-003 分鏡 + 封面（coverBrief / coverManifest）
        │
        ▼
1) prepare：讀劇本 → copyContext.md（含建議查詢）+ copyDraft.json 模板 + copyResearch.json 調研模板
        │
        ▼
2) 網上調研（必做）：general_search／WebSearch／平台搜尋
   ├─ 熱門文案候選 ≥3 條：標題／鉤子、可複用句式、角度、熱度證據、來源標題、sourceUrl、checkedAt
   └─ 對應 Hashtag 候選 ≥6 個：tag、熱度證據、來源標題、sourceUrl、checkedAt、為何符合本片
        │
        ▼
3) 決定用哪個：selection 選 1–3 條文案模式 + 3 個 trending Hashtag 候選，寫 decisionRationale／否決備註
        │
        ▼
4) --stage research：驗證調研（候選數量、來源連結、選擇、理由）→ copyResearch.md；exit 0 才可寫稿
        │
        ▼
5) 撰稿：依已選爆款句式「參考結構、用自己的影片事實重寫」（不得逐字抄襲）→ 寫 title／caption／cta
   + 2 個自建 owned Hashtag（品牌／店鋪／產品）→ 填 copyDraft.json
        │
        ▼
6) --stage finalize：驗證（調研存在、trending 必須是已選 3 個候選、5＝3＋2、無重複、廣告法、標題長度）
   → copyBrief.json、hashtags.json、caption.txt、caption_<lang>.txt、caption.md、copyResearch.md
        │
        ▼
7) skills\S-socialPublish\scripts\preparePublish.py --title ... --description ... --tags "..." → 平台發布包（沒有 --copyBrief）
        │
        ▼
8) T-009 完成交付：回覆正文直接以純文字貼出完整文案＋Hashtag 清單（所有專案必做；不可只發附件）
```

## 2. 網上調研（步驟 2–3，必須真的查）

### 2.1 用什麼查

- 使用 WebSearch／`general_search` 工具，或平台內搜尋（抖音搜尋／小紅書搜尋／視頻號／B站熱門／YouTube 搜尋）；把**實際執行過**的查詢逐條寫入 `copyResearch.json.queries`（至少 2 條）。
- 建議查詢（`prepare` 會自動生成到 `suggestedQueries`；可再增減）：
  - `{平台} {核心痛點／主題} 爆款文案 熱門標題`
  - `{平台} {品牌／產品} 熱門文案 鉤子 開頭`
  - `{平台} {核心痛點／主題} 熱門話題 hashtag`
  - `{平台} {品牌／產品} 熱門標籤 話題 播放量`
  - `{平台} {核心痛點／主題} 爆款選題 痛點文案`
  - 需要時加當季／節日／平台官方活動詞（例：`{月份} {品類} 熱門話題`），並核對日期是否仍有效。
- 英文平台可用英文查詢：`{platform} viral hooks {topic}`, `{platform} trending hashtags {topic} 2026`, `{platform} top posts {category}`。
- 每條候選都必須有**實際搜尋結果的 `sourceUrl`（http/https）與 `sourceTitle`**；不可自己編 URL、不可只貼「平台首頁」充數。

### 2.2 查什麼、記什麼

**A. 熱門文案候選 `copyCandidates`（至少 3 條，建議 5–8 條）**

每條記錄：
- `id`：`c1`、`c2`…
- `headline`：搜到的熱門標題／開場鉤子原文或忠實摘要（看它怎麼起題）
- `hookPattern`：可複用的句式／結構（例：反問＋後果、先否定常識再給原因、身分反差、清單避坑、場景痛點直擊）
- `angle`：選題角度（例：居家安全痛點／懶人避坑／科普反差）
- `evidence`：看到的熱度證據（點讚／收藏／留言／播放量／榜單排名／搜尋結果摘要；有數字寫數字）
- `sourceTitle`、`sourceUrl`、`checkedAt`（YYYY-MM-DD）
- `heatVerified`：確實看到可驗證的熱度數字或榜單才 `true`；只看到貼文存在但無熱度數字如實 `false`
- `whyRelevant`：為何適合本片（對應片中哪個人物／衝突／痛點／受眾）

**B. 對應 Hashtag 候選 `hashtagCandidates`（至少 6 個，建議 8–12 個）**

每條記錄：
- `id`：`h1`、`h2`…
- `tag`：不帶 `#` 的標籤本體（中英數／底線，2–20 字）
- `evidence`：話題頁／榜單／貼文數／播放量／搜尋摘要（看到什麼寫什麼）
- `sourceTitle`、`sourceUrl`、`checkedAt`
- `heatVerified`：有真實熱度證據才 `true`；查不到即時熱度可留 `false`，但仍要對應真實來源
- `whyRelevant`：為何符合本片（必須能把 tag 貼到片中一句台詞／場景上講得通）

> 找不到熱門或熱度資料時，如實寫「未查得即時熱度」並標 `heatVerified:false`；**禁止捏造播放量、排名、貼文數或來源 URL**。

### 2.3 如何決定用哪個（`selection`）

在 `copyResearch.json` 填：
- `status: "decided"`
- `checkedAt`：調研完成日期
- `searchTool`：實際用的工具（例：`general_search`）
- `queries`：實際跑過的查詢（≥2 條）
- `selection.copyCandidateIds`：選 1–3 條文案候選（只借句式／角度，不抄句子）
- `selection.trendingHashtagIds`：從 `hashtagCandidates` 剛好選 3 個（之後 `copyDraft.json` 的 3 個 trending 必須就是這 3 個）
- `selection.decisionRationale`：說明為何選這些（與本片痛點／受眾的對應、熱度證據、平台適配），以及為何否決其他候選
- `selection.rejectedNotes`（可選）：否決了哪些熱門但唔啱本片的話題（例如硬蹭明星／災難／政治／與產品無關）

**選擇優先級**：
1. **相關性**：和本片主題／痛點／人物／受眾直接對得上（最重要；唔啱本片的熱門唔要）。
2. **真實熱度**：優先有 `evidence` 與 `heatVerified:true` 的候選；多源交叉更好；注意是否已過時（看 `checkedAt`／貼文日期）。
3. **平台匹配**：調研平台要與文案平台一致（抖音 vs 小紅書 vs YouTube 的熱詞生態不同）。
4. **可複用性**：文案句式能套用到本片事實而不失真；Hashtag 可長期搜尋、非一次性錯字詞。
5. **安全合規**：避開災難、事故、政治、宗教、性別對立、低俗、迷信、醫療療效、貶低對手；避開競品商標／品牌詞作蹭熱度。
6. **原創性**：只參考爆款句式與節奏，**不得逐字抄襲**別人的標題、正文或整句 hook；用本片人物、動作、已確認事實重寫。

### 2.4 調研例子（結構示意，不是固定內容）

| 欄位 | 示意 |
| --- | --- |
| 查詢 | `{平台} {核心痛點} 爆款文案 熱門標題`、`{平台} {品類} 熱門話題 hashtag` |
| 文案候選 c1 | headline：`（搜到的熱門標題原文）`；hookPattern：`（反问＋后果）`；evidence：`（看到嘅讚好／播放／榜單）`；sourceUrl：`https://…`；whyRelevant：`（對應本片哪個痛點）` |
| 文案候選 c2 | headline：`（另一條熱門標題）`；hookPattern：`（先否定常識再解釋）`；… |
| 文案候選 c3 | headline：`（第三條熱門標題）`；hookPattern：`（身分反差／情境對比）`；… |
| Hashtag 候選 h1–h6 | 至少 6 個真實查到的 tag，各有 evidence／sourceTitle／sourceUrl／whyRelevant；其中選 3 個入 `trendingHashtagIds` |
| 決定理由 | 例：「c1 的反問句式最貼近本片痛點；h1/h2/h3 有話題頁與播放證據且與本片直接相關；否決 h5（明星八卦，與本片無關）」 |

## 3. 文案撰寫（用調研選定的模式＋本片事實，不虛構、不抄襲）

### 3.1 讀哪些資料

- `T-002` 劇本：一句話故事、核心痛點、核心賣點、人物關係、金句（逐字引用不得改寫）。
- `T-003` 分鏡：實際畫面有出現的動作／道具／結果（沒拍的不要寫進文案）。
- `T-009\covers\coverBrief.json` 與 `coverManifest.json`：標題、`eyebrow`、`title`、`line2`、品牌；文案要與封面同一鉤子，不可封面說 A、文案說 B。
- `P-001` 產品分解（若有）：只使用已確認事實；標「待確認」的參數不得寫成肯定句。
- `copyResearch.json` 選定的文案候選：借用其**句式結構／節奏／選題角度**，內容用本片事實重寫；不可直接貼上別人的原句。

### 3.2 結構（短文四段，60–160 字為主）

1. **鉤子句（≤ 25 字）**：直接重述封面痛點／衝突，或套用選定的爆款句式（反問、反差、場景直擊）。
2. **劇情／衝突（1–2 句）**：用片中人物與動作講發生什麼。
3. **價值／轉折（1–2 句）**：用片中已出現的解法與證據；不可超出劇本台詞與已確認資料。
4. **CTA（1 句）**：可回答的問題或動作（留言／收藏／檢查提醒）。

### 3.3 平台語氣（同一事實，不同說法）

| 平台 | 標題上限 | 語氣與重點 |
| --- | --- | --- |
| 抖音／視頻號 | 30／16 字 | 口語、短句、前 3 秒鉤子；懸念或反差；可加一句「你怎麼看？」 |
| 小紅書 | 20 字 | 經驗分享／避坑筆記口吻；可加「先收藏」；少硬廣 |
| B站 | 80 字 | 資訊量與科普；可講原理與實驗邏輯；標籤對應分區 |
| YouTube Shorts | 100 字 | 標題可含關鍵詞；描述前 2 行是重點；可雙語（zh-Hans／en） |
| TikTok／IG Reels／Facebook | 100 字 | 短句、hashtag 放 caption 末尾；非 P0 語言標 `manual-review` |

### 3.4 語言版本

- 預設跟封面一致：`--variants zh-Hant,zh-Hans` 出繁／簡兩版（`caption.txt` 主版＋`caption_<lang>.txt` 另一版；`copyBrief.json` 內 `variants` 陣列齊全）。
- 品牌名、店鋪名、型號**不轉換**（程式以 placeholder 保護）。
- 英文／日文／韓文屬 P0 可由 Agent 直接撰寫；其他語言與 RTL 標 `manual-review`。

### 3.5 合規紅線（`makeCopyHashtags.py` 會擋）

- 廣告法絕對化用語：第一品牌／全國第一／世界第一／排名第一／唯一／絕對／頂級／國家級／世界級／最佳／最好／最強／最低／最高／100%／永久／終身／根治／包治／防爆／永不發熱／絕對安全／零風險／無副作用。
- 不得新增劇本沒有的功效、數據、證書編號、價格、折扣、贈品、限量、截止日期。
- 不得貶低同類產品或人身攻擊；不得用醫療／健康療效說法；不得用災難、事故、政治、低俗、迷信做蹭熱度題材。
- 標題不造謠、不誤導、不與影片內容不符（平台會限流）。
- 品牌名拼寫一致（與封面／`coverBrief.brand` 相同），不得簡繁轉換品牌字。
- 不抄襲：不得整句複製調研到的他人標題／文案；只借用句式結構，內容改用本片事實。

## 4. Hashtag 策略（上限 5：3 蹭熱度＋2 自建）

### 4.1 名額與順序（固定）

| 名額 | 類型 | 說明 |
| --- | --- | --- |
| 1–3 | `trending`（蹭熱度） | **3 個**，必須是 `copyResearch.json` 的 `selection.trendingHashtagIds` 選定、且本身符合本片主題／痛點／受眾的候選 |
| 4–5 | `owned`（自建） | **2 個**，關於品牌、店鋪、產品：預設 1 個品牌詞＋1 個產品／店鋪詞（有店鋪名可用店鋪詞，沒有店鋪名不要虛構「旗艦店」） |

- **總數必須等於 5**（上限 5、預設也是 5）。寫第 6 個就報錯；少於 5 也報錯。
- 順序：3 個 trending 在前、2 個 owned 在後；輸出時每個加 `#`、以空格分隔。
- 格式：`#`＋文字（中文／英數／底線，無空格、無標點、無 emoji、無第二個 `#`）；2–20 字；繁簡跟隨文案版本（品牌詞不轉）。
- 不得重複（跨 trending／owned 都要唯一）；不得用錯別字、誇大承諾（如 `#絕對安全`、`#永不發熱`）。

### 4.2 3 個蹭熱度 Hashtag（要符合影片且經調研選出）

- 必須先出現在 `copyResearch.json.hashtagCandidates`（有 `sourceUrl`、`evidence`、`checkedAt`、`whyRelevant`），再被 `selection.trendingHashtagIds` 選中；`copyDraft.json` 的 3 個 trending 必須與已選的 3 個**完全一致**（順序可跟 `trendingHashtagIds`，程式按 tag 比對）。
- 三個方向可互補（但每個都要貼片）：
  1. **平台當期熱門話題／挑戰／季節詞**：只收和影片內容真的對得上的（例：用電安全月、冬季充電、居家安全週）；硬蹭明星八卦、災難事故、政治、性別對立一律不用。
  2. **品類高搜索痛點／場景詞**：從 `T-002` 痛點與分鏡場景取詞（例：充電安全、床頭充電、居家用電安全、充電器發熱——按新片主題換詞）。
  3. **受眾／情緒／科普類型詞**：影片受眾會搜的詞（例：生活冷知識、外星人科普、租房日常、睡前充電、科普一下）。
- 熱度證據寫法：`evidence` 寫看到什麼（話題頁／榜單／貼文數／播放量／搜尋摘要）；`sourceUrl` 貼實際來源；`checkedAt` 寫查證日期。查不到即時熱度就標 `heatVerified:false` 並如實寫「未查得即時熱度」，不捏造。
- 相關性檢查：把 tag 貼到影片的一句台詞／場景上，講得通才留；講不通就換。

### 4.3 2 個自建 Hashtag（品牌／店鋪／產品）

- 自建不是平台熱詞，而是**我們自己創造、可累積品牌資產**的標籤；固定 2 個。
- 預設組合（依用戶指定調整）：
  1. **品牌詞**：`#品牌名`（品牌中文名；如品牌有常用英文可 `#BRAND`，但只佔 1 個名額）
  2. **產品／店鋪詞**：`#品牌＋品類`（無店鋪）或 `#店鋪名`（有店鋪名）；同一系列可固定沿用。
- 也可 `--owned` 直接指定 2 個 tag，並以 `--ownedTypes brand,product` 標註類型（或寫在 `copyDraft.json` 的 `owned[].type`：`brand|shop|product`）。
- 規則：短、可讀、可長期復用；含品牌或產品關鍵字；不與 trending 重複；不虛構未確認的店鋪名（沒有店鋪名就不要編「旗艦店」——用品牌＋品類）。

### 4.4 範例（結構示意，實際文字依本片劇本與調研替換）

| 順位 | Hashtag | 類型 | 為什麼 |
| --- | --- | --- | --- |
| 1 | `#<調研候選 h1>` | trending | 對應本片主題；調研 evidence＋sourceUrl 已記入 copyResearch.json |
| 2 | `#<調研候選 h2>` | trending | 對應本片場景痛點；調研有真實來源 |
| 3 | `#<調研候選 h3>` | trending | 對應本片受眾；調研有真實來源 |
| 4 | `#<品牌名>` | owned（brand） | 品牌自建詞，長期累積 |
| 5 | `#<品牌名><品類>` 或 `#<店鋪名>` | owned（product／shop） | 產品／店鋪自建詞 |

## 5. `makeCopyHashtags.py` 用法

### 5.1 步驟 A：prepare（產生上下文、草稿模板、調研模板）

```powershell
py -3 skills\T-telaPipeline\scripts\makeCopyHashtags.py `
  --stage prepare --folder "<branch>" --platform douyin `
  --brand "<品牌名>" --product "<品類>" --shop "" `
  --variants zh-Hant,zh-Hans
```

輸出（預設 `<branch>\T-009\copy\`）：

- `copyContext.md`：從 `T-002` 劇本／`T-003` 分鏡／`coverBrief.json` 提煉的痛點、賣點、金句、封面文字，以及**建議查詢清單**與調研步驟。
- `copyDraft.json`：待填草稿模板（含 `researchFile: "copyResearch.json"`、平台、語言、品牌、產品、店鋪）。
- `copyResearch.json`：待填調研模板（`status: "pending"`、`suggestedQueries`、3 條文案候選位、6 個 Hashtag 候選位、`selection`）。

### 5.2 步驟 B：上網搜尋 → 填 `copyResearch.json` 並決定

1. 用 WebSearch／`general_search` 跑查詢（至少 2 條，記錄到 `queries`）。
2. 把搜到的熱門文案候選（≥3 條）與對應 Hashtag 候選（≥6 個）填入，每條都要有 `sourceUrl`、`sourceTitle`、`evidence`、`checkedAt`、`whyRelevant`。
3. 在 `selection` 選 `copyCandidateIds`（1–3 條）和 `trendingHashtagIds`（3 個），寫 `decisionRationale`；把 `status` 改成 `"decided"`。

`copyResearch.json` 結構示例（`<...>` 換成實際搜尋結果，勿照抄）：

```json
{
  "schemaVersion": "t9-copy-research-v1",
  "status": "decided",
  "platform": "douyin",
  "language": "zh-Hant",
  "topic": "<本片主題／核心痛點>",
  "brand": "<品牌名>",
  "product": "<產品／品類>",
  "shop": "",
  "checkedAt": "2026-12-24",
  "searchTool": "general_search",
  "queries": [
    "抖音 <核心痛點> 爆款文案 熱門標題",
    "抖音 <品類> 熱門話題 hashtag"
  ],
  "copyCandidates": [
    {
      "id": "c1",
      "platform": "douyin",
      "headline": "<搜到的熱門標題／鉤子原文或摘要>",
      "hookPattern": "<可複用句式，例：反問＋後果>",
      "angle": "<選題角度>",
      "evidence": "<看到的點讚／播放／榜單／摘要>",
      "sourceTitle": "<來源標題>",
      "sourceUrl": "https://...",
      "checkedAt": "2026-12-24",
      "heatVerified": true,
      "whyRelevant": "<為何適合本片>"
    },
    {"id": "c2", "headline": "<...>", "hookPattern": "<...>", "angle": "<...>", "evidence": "<...>", "sourceTitle": "<...>", "sourceUrl": "https://...", "checkedAt": "2026-12-24", "heatVerified": false, "whyRelevant": "<...>"},
    {"id": "c3", "headline": "<...>", "hookPattern": "<...>", "angle": "<...>", "evidence": "<...>", "sourceTitle": "<...>", "sourceUrl": "https://...", "checkedAt": "2026-12-24", "heatVerified": false, "whyRelevant": "<...>"}
  ],
  "hashtagCandidates": [
    {"id": "h1", "tag": "<候選1>", "evidence": "<話題頁／播放／貼文數>", "sourceTitle": "<來源標題>", "sourceUrl": "https://...", "checkedAt": "2026-12-24", "heatVerified": true, "whyRelevant": "<為何符合本片>"},
    {"id": "h2", "tag": "<候選2>", "evidence": "<...>", "sourceTitle": "<...>", "sourceUrl": "https://...", "checkedAt": "2026-12-24", "heatVerified": true, "whyRelevant": "<...>"},
    {"id": "h3", "tag": "<候選3>", "evidence": "<...>", "sourceTitle": "<...>", "sourceUrl": "https://...", "checkedAt": "2026-12-24", "heatVerified": true, "whyRelevant": "<...>"},
    {"id": "h4", "tag": "<候選4>", "evidence": "<...>", "sourceTitle": "<...>", "sourceUrl": "https://...", "checkedAt": "2026-12-24", "heatVerified": false, "whyRelevant": "<...>"},
    {"id": "h5", "tag": "<候選5>", "evidence": "<...>", "sourceTitle": "<...>", "sourceUrl": "https://...", "checkedAt": "2026-12-24", "heatVerified": false, "whyRelevant": "<...>"},
    {"id": "h6", "tag": "<候選6>", "evidence": "<...>", "sourceTitle": "<...>", "sourceUrl": "https://...", "checkedAt": "2026-12-24", "heatVerified": false, "whyRelevant": "<...>"}
  ],
  "selection": {
    "copyCandidateIds": ["c1", "c2"],
    "trendingHashtagIds": ["h1", "h2", "h3"],
    "decisionRationale": "<為何選 c1/c2 的句式與 h1/h2/h3；為何否決其他候選>",
    "rejectedNotes": "<可選：否決了什麼及原因>"
  }
}
```

### 5.3 步驟 C：驗證調研 Gate

```powershell
py -3 skills\T-telaPipeline\scripts\makeCopyHashtags.py `
  --stage research --folder "<branch>"
```

- exit 0 才可開始寫文案；不合格（例如候選不足、缺 URL／證據、未選 3 個 trending、未寫決定理由）exit 2，並將錯誤列在 `copyResearch.md`。

### 5.4 步驟 D：寫文案＋填 `copyDraft.json`

- 按選定文案候選的**句式結構**（不是抄句子）＋本片劇本事實寫 `title`、`caption`、`cta`。
- `hashtags.trending` 填已選的 3 個 tag（建議直接寫 `selection.trendingHashtagIds` 對應的 tag 本體，不用自己另配 `evidence`／`sourceUrl`——`finalize` 會自動從 `copyResearch.json` 帶入並以調研為準）；`hashtags.owned` 填品牌＋店鋪／產品 2 個。

```json
{
  "schemaVersion": "t9-copy-draft-v1",
  "platform": "douyin",
  "language": "zh-Hant",
  "variants": ["zh-Hant", "zh-Hans"],
  "topic": "<本片主題／痛點>",
  "title": "<依本片劇本撰寫的標題>",
  "caption": "<鉤子＋劇情衝突＋價值／轉折＋CTA，全部基於本片已確認事實>",
  "cta": "<結尾 CTA>",
  "brand": "<品牌名>",
  "product": "<品類>",
  "shop": "",
  "researchFile": "copyResearch.json",
  "hashtags": {
    "trending": [
      {"tag": "<已選 h1 的 tag>", "why": "<為何符合本片>", "evidence": "", "sourceUrl": "", "checkedAt": "", "heatVerified": false},
      {"tag": "<已選 h2 的 tag>", "why": "<為何符合本片>", "evidence": "", "sourceUrl": "", "checkedAt": "", "heatVerified": false},
      {"tag": "<已選 h3 的 tag>", "why": "<為何符合本片>", "evidence": "", "sourceUrl": "", "checkedAt": "", "heatVerified": false}
    ],
    "owned": [
      {"tag": "<品牌名>", "type": "brand", "why": "品牌自建"},
      {"tag": "<品牌名><品類>", "type": "product", "why": "產品自建"}
    ]
  }
}
```

### 5.5 步驟 E：finalize（驗證並輸出最終文案包）

```powershell
py -3 skills\T-telaPipeline\scripts\makeCopyHashtags.py `
  --stage finalize --folder "<branch>" --draft "<branch>\T-009\copy\copyDraft.json"
```

- 可用 `--research "<路徑>"` 指定調研檔（預設讀 `copyDraft.json.researchFile` 或 `<outDir>\copyResearch.json`）。
- CLI 快速模式（`--title ... --trending ...`）仍需要同一目錄有有效 `copyResearch.json`（可用 `--research` 指定），沒有調研一律 exit 2。
- 輸出：

```text
T-009\copy\
  copyContext.md        ← prepare 產生（含劇本摘要、封面文字、建議查詢）
  copyResearch.json     ← 你填的網上調研：候選＋來源證據＋選用決定
  copyResearch.md       ← research／finalize 產生：調研總覽（候選表、選用 ✅、理由）
  copyDraft.json        ← 你填的文案草稿
  copyBrief.json        ← 最終驗證通過的文案＋Hashtag＋調研摘要（primary＋variants＋research）
  hashtags.json         ← 5 個 Hashtag（slot、role、type、why、evidence、researchId、sourceUrl、heatVerified…）
  caption.txt           ← 主語言版本：標題＋正文＋5 個 Hashtag（可直接貼）
  caption_<lang>.txt    ← 其他語言版本（如 zh-Hans）
  caption.md            ← 人讀總覽（含調研決定、QA 結果與每個 Hashtag 理由）
```

### 5.6 接入發布包

`preparePublish.py` 實際位於 **`skills\S-socialPublish\scripts\preparePublish.py`**（不在 T-telaPipeline），參數為 `--video`、`--cover`、`--title`（必填）、`--description`、`--tags`、`--platforms`、`--outDir`、`--projectDir`；**沒有 `--copyBrief`**。從 `copyBrief.json` 取出 `title`、主語言正文與 5 個 hashtags 後逐項傳入（PowerShell 的 `--tags` 整串要加引號）：

```powershell
py -3 skills\S-socialPublish\scripts\preparePublish.py `
  --video "<branch>\T-009\final_master.mp4" `
  --cover "<branch>\T-009\covers\cover_faceoff_9x16_trad.jpg" `
  --title "<copyBrief 的 title>" `
  --description "<copyBrief 的正文>" `
  --tags "#tag1 #tag2 #tag3 #tag4 #tag5" `
  --platforms douyin,xiaohongshu,wechatChannels,bilibili,youtube,tiktok,instagram
```

- 5 個 hashtags 以空格連接成一整串傳給 `--tags`（不可傳 JSON 陣列或漏引號）；`hashtagPlan` 會保留 5 個標籤與 3＋2 角色。
- 每個平台 `metadata.json` 仍會按平台上限截斷標題／描述；若平台標題上限小於文案標題（例：小紅書 20 字、視頻號 16 字），回報 `warnings` 並在報告註明截斷後文字。
- **成片改版／移除 BGM 後**：重跑 `preparePublish.py` 指向新 `final_master.mp4`；確認所有平台 metadata／description／caption 不含舊 BGM 曲名、作者、CC BY attribution、素材來源或舊成片 hash，並重建 `publishManifest.json`。

## 6. 驗證規則（`makeCopyHashtags.py` 實作）

### 6.1 調研（research／finalize 都會檢）

| 檢查 | 規則 | 不合格處理 |
| --- | --- | --- |
| 調研檔存在 | `copyResearch.json` 存在且可解析 | 錯誤退出（exit 2） |
| 狀態 | `status == "decided"` | 錯誤退出 |
| 平台一致 | 調研 `platform` 與文案平台相同 | 錯誤退出 |
| 查詢紀錄 | `queries` ≥2 條非空（實際查詢） | 錯誤退出 |
| 文案候選 | `copyCandidates` ≥3 條；每條有 headline、hookPattern、evidence、sourceTitle、sourceUrl（http）、checkedAt、whyRelevant | 錯誤退出（逐條列缺什麼） |
| Hashtag 候選 | `hashtagCandidates` ≥6 個；每條 tag 合法／唯一，有 evidence、sourceTitle、sourceUrl（http）、checkedAt、whyRelevant | 錯誤退出 |
| 選用文案 | `selection.copyCandidateIds` 1–3 條且存在 | 錯誤退出 |
| 選用 Hashtag | `selection.trendingHashtagIds` 剛好 3 個且存在、不重複 | 錯誤退出 |
| 決定理由 | `decisionRationale` 非空 | 錯誤退出 |
| 熱度如實 | `heatVerified:true` 需有 evidence＋sourceUrl；全部未驗證只發 warning，不捏造 | warning 或錯誤退出 |
| 查證日期 | `checkedAt` 不可全空（頂層或逐條） | 錯誤退出 |

### 6.2 文案與 Hashtag（finalize）

| 檢查 | 規則 | 不合格處理 |
| --- | --- | --- |
| 調研 Gate | 調研無錯誤；draft 的 3 個 trending 必須是 `selection.trendingHashtagIds` 選定的 3 個候選（按 tag 比對） | 錯誤退出 |
| 熱度資料來源 | trending 的 `evidence`／`sourceUrl`／`checkedAt`／`heatVerified` 以 `copyResearch.json` 為準帶入 | 自動帶入 |
| 總數 | `len(all) == 5` | 錯誤退出（列出實際數量與 3＋2 要求） |
| 名額 | `len(trending) == 3` 且 `len(owned) == 2` | 錯誤退出 |
| 自建類型 | owned 的 `type` ∈ `brand / shop / product` | 錯誤退出 |
| 重複 | 跨組去重（忽略大小寫與全半形） | 錯誤退出 |
| 格式 | 僅中英數／底線；無空格、標點、emoji、`#`；2–20 字 | 錯誤退出 |
| 標題 | 非空；長度 ≤ 平台標題上限（超過記 warning 並列截斷後文字） | 可通過但記警告 |
| 文案 | 非空；不超過平台描述上限 | 超長記警告 |
| 廣告法 | 禁詞表（見 §3.5） | 錯誤退出並列出命中詞 |
| 相關性 | 每個 trending 需有 `why`（缺則沿用調研 `whyRelevant`；仍空發 warning） | 警告 |

## 7. QA Gate（交付前逐項核對）

- [ ] 已實際用 WebSearch／`general_search`／平台搜尋查過熱門文案與對應 Hashtag；`copyResearch.json` 有 ≥2 條 `queries`、≥3 條文案候選、≥6 個 Hashtag 候選，每條有真實 `sourceUrl`、`sourceTitle`、`evidence`、`checkedAt`、`whyRelevant`。
- [ ] `--stage research` exit 0；`selection` 已選 1–3 條文案模式＋3 個 trending Hashtag，並寫明 `decisionRationale` 與否決備註。
- [ ] 文案是「參考選定句式、用本片劇本事實重寫」，沒有逐字抄襲他人標題／文案；內容不超出劇本與已確認事實。
- [ ] `--stage finalize` exit 0；`copyBrief.json` 的 `qa.allOk` 與 `qa.researchOk` 為 true。
- [ ] Hashtag 剛好 **5 個＝3 個 trending＋2 個 owned**；3 個 trending 與 `selection.trendingHashtagIds` 完全一致、無重複、無空格、無廣告法禁詞。
- [ ] 3 個 trending 都能對應本片劇情／痛點／受眾；沒有硬蹭無關明星、災難、政治、低俗話題。
- [ ] 2 個 owned 包含品牌＋店鋪／產品（預設 `#品牌`＋`#品牌產品` 或 `#品牌店鋪`）；品牌寫法與封面一致、繁簡不轉品牌字。
- [ ] 標題／正文／CTA 與影片事實一致；沒新增劇本沒有的功效、價格、優惠、證書編號；金句逐字引用。
- [ ] 標題長度符合目標平台；若截斷，報告列明原標題與平台版。
- [ ] 繁簡版本都正確（簡體字用 zhconv、品牌不轉）；P0 以外語言或 RTL 已標 `manual-review`。
- [ ] `skills\S-socialPublish\scripts\preparePublish.py --title ... --description ... --tags "..."` 執行成功（沒有 `--copyBrief` 參數），各平台 `caption.txt` 末尾剛好 5 個 Hashtag。
- [ ] 成片／BGM／封面改版後已重建發布包；若最終移除 BGM，所有平台文案／metadata／caption 已清除 BGM 曲名、作者、CC BY attribution 與素材來源，且指向新 `final_master.mp4` 的 hash。
- [ ] 交付時在報告列出：調研摘要（查詢、候選數量、選用文案模式與來源、選用 trending Hashtag 與證據／URL、否決備註）、最終標題、正文、5 個 hashtag（標角色／理由／熱度證據）、平台與語言版本。
- [ ] **交付回覆正文已按外星人 60s v2 格式直接貼出：`**繁體版**`＋```text 代碼塊、`**簡體版**`＋```text 代碼塊；每塊內依序是標題、空行、正文全文、空行、5 個 `#` Hashtag 一行，逐字與 `copyBrief.json` 一致；唔用欄位標籤，不是只發 `caption.md`／`hashtags.json` 附件或寫「詳見附件」。** 所有 T-009 專案（含修改後重交付）都必須這樣做。