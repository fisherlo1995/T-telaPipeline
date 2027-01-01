# 免費商用／CC 音樂素材庫搜尋、下載與替換 Gate（T-009，2026-12-24 調研；2026-12-24 改為「先選 B，所選 B 有版權才替換」＋「先素材庫、後 AI」順序 Gate）

> **⚠ 2027-01-01 新流程覆寫（v2.9.1）**：素材庫替換（L*）同 AI 同風格替換（R*）**由代理自己揀、唔停等用戶**——`selected-status` exit 3（needsFallback）時，代理先睇素材庫 L* 結果自己揀一條 `apply-choice --choice L#`；素材庫 0 結果才 AI 生成 R* 自己 `apply-ai`；之後 `bgmResearch.py --stage previews` → `--stage approve --choice B# --userReply "<代理決定（2027-01-01 新流程：用戶要求超分後全自動，唔停試聽）>"`。下文「用 present_files 發 L*／R* 畀用戶選、等用戶明確回覆」字句新流程**一律唔用**。授權／CC BY attribution 照寫入 `bgmCoverReport.md`。

> 重要法律用語：網上所說「無版權音樂」多半不是真的沒有著作權，而是作者以 CC0／公共領域／CC-BY／平台授權容許免費使用；免版稅（royalty-free）亦不等於免費或無條件。**每個檔案下載前必須以該曲目詳情頁當下的授權為準**；只准下載可商用且允許改作／影片同步的曲目（CC0、PDM、CC BY、Pixabay Content License、Mixkit Stock Music Free License），**CC BY-NC、CC BY-ND、Sampling+ 一律不可下載或混入成片**。CC-BY 必須保留署名（技能會寫入 `bgmLibrarySearch.json`、`bgmLibrarySearch.md`、`bgmCoverReport.md` 及發布文案附註）。

## 1. 已整合的素材庫（registry：`references/bgmLibraries.json`）

### 國內（`network=direct`，直連下載，不使用香港代理）

| ID | 素材庫 | 搜尋入口 | 授權／商用 | 自動化與 2026-12-24 實測 |
| --- | --- | --- | --- | --- |
| `aigei` | 愛給網 CC 配樂區 | `https://www.aigei.com/music/cc`；`https://www.aigei.com/s?q={q}&type=music` | CC0／CC BY 4.0／PDM 逐曲；只限「CC 配樂」免費商用區，**版權配樂（付費）及未標註協議作品不可用**；CC BY 需署名。授權說明：<https://m.aigei.com/about/license>、<https://m.aigei.com/about/copyright> | 搜索頁可直連抓到標題清單（`autoSearch`）；音檔要在瀏覽器逐曲核對許可協議後手動下載（`autoDownload=false`），不得爬取音檔。 |
| `tosound` | 淘聲網 | `https://www.tosound.com/search/word-{q}` | 聚合 CC0／CC-BY，逐條看授權標籤 | 2026-12-24 實測站點回 HTTP 521；保留為國內聚合庫，使用時先瀏覽器重試，仍不可用就在紀錄標 `blocked` 並用其他庫。 |
| `ear0` | 耳聆網 | `https://www.ear0.com/search?keyword={q}` | CC0／CC BY／CC BY-NC 逐曲；只取 CC0／BY，NC 不可商用 | 2026-12-24 實測站點回 HTTP 521；下載原檔需登入；以環境聲／短錄音為主，完整 BGM 較少。 |

### 海外（`network=hkProxy`，全部經香港伺服器 SOCKS5 代理，見 `hkProxy.py`）

| ID | 素材庫 | 搜尋入口 | 授權／商用 | 自動化與 2026-12-24 實測 |
| --- | --- | --- | --- | --- |
| `mixkit` | Mixkit Free Stock Music | `https://mixkit.co/free-stock-music/discover/{q}/` | **Mixkit Stock Music Free License**：可商用、免署名；**只限線上影片／社群／部落格／播客／線上廣告**，排除 CD/DVD、遊戲、電視電台廣播。<https://mixkit.co/license/#musicFree> | **全自動**：搜尋頁 JSON-LD `MusicPlaylist` 直接有曲名、作者、時長、MP3 URL、授權；`assets.mixkit.co` MP3 經 HK 代理 HTTP 200。建議作為主力下載庫。 |
| `incompetech` | Incompetech（Kevin MacLeod） | `https://incompetech.com/music/royalty-free/music.html`（底層 `pieces.json`） | **CC BY 4.0**：可商用但**必須署名**：`"{title}" Kevin MacLeod (incompetech.com), Licensed under Creative Commons: By Attribution 4.0 License, http://creativecommons.org/licenses/by/4.0/`。<https://incompetech.com/music/royalty-free/licenses/> | **全自動**：`pieces.json` 1443 首含 title／filename／length／instruments／bpm／description／feel；MP3 在 `/music/royalty-free/mp3-royaltyfree/{filename}`，經 HK 代理 HTTP 200。作品偏管弦／電子／氛圍。 |
| `freesound` | Freesound（freesound.org） | `https://freesound.org/search/?q={q}` | CC0／CC BY 4.0 逐曲；**BY-NC、Sampling+ 不可用**。<https://freesound.org/help/faq/> | 搜尋頁可經 HK 代理抓 `data-mp3` 試聽連結，詳情頁可抓 `duration` 與 CC 授權；**原檔下載需登入／OAuth**，本技能只下載公開低碼率 preview MP3 作試聽；正式採用要另取原檔或改用他庫。 |
| `pixabay` | Pixabay Music | `https://pixabay.com/music/search/{q}/` | **Pixabay Content License**：可商用、免署名、可修改；**不得把曲目單獨再分發、轉售或當商標**。<https://pixabay.com/service/license-summary/> | 腳本直連及經 HK 代理都 HTTP 403（Cloudflare）；用瀏覽器／`general_search` 找曲目頁，再把音檔直鏈交 `bgmLibrary.py` 經 HK 代理下載（CDN 403 時瀏覽器手動下載，檔案放 `T-009\bgm\library\` 再記 manual）。官方 API 沒有音樂端點。 |
| `fma` | Free Music Archive | `https://freemusicarchive.org/search?quicksearch={q}` | 逐曲 CC（CC0／CC BY／BY-SA／BY-ND／BY-NC）；**只取 CC0／CC BY**，排除 NC／ND／SA。<https://freemusicarchive.org/License_Guide> | 搜尋頁回 200 但結果前端 JS 載入，需瀏覽器或 `general_search`；找到曲目頁的直接音檔 URL 記 manual，再由 `bgmLibrary.py` 經 HK 代理下載。 |
| `openverse` | Openverse Audio（聚合） | `https://openverse.org/search/audio?q={q}&license=cc0,by,pdm`；API `https://api.openverse.org/v1/audio/?q={q}&license=cc0,by,pdm` | 聚合 FMA／Freesound／Wikimedia／Jamendo 等，逐條 CC0／PDM／CC BY | API 經 HK 代理實測 403；用瀏覽器／`general_search` 搜尋並記原始來源與原始授權 URL；只作搜尋入口，不可只記 Openverse 摘要。 |
| `musopen` | Musopen | `https://musopen.org/search/?q={q}` | 公共領域／逐曲錄音授權；免費帳戶約 5 次下載/日、無損需會員。<https://musopen.org/faq/> | 搜尋頁經 HK 代理 403；用瀏覽器／`general_search`；以古典、鋼琴、管弦為主，風格吻合才下載。 |

### 不納入（`excluded`，亦寫在 JSON）

- **Pexels**：官方只有圖片與影片，沒有音樂庫。
- **FreePD**：2026 資料顯示已關閉／不再維護。
- **FREESOUND 飛聲（freesound.cn）**：可回 200 但只有 JS 殼，找不到可核驗的官方授權頁；不當作可驗證素材庫。
- **曲多多／猴子音悅／Epidemic Sound／Artlist 等**：付費授權／訂閱制，不是免費庫；客戶有預算時另走 `licensed-audio` 購買授權流程。

## 2. 流程（先讓用戶選 B；只有所選 B 有版權／未確認授權才啟動本節替換；先素材庫 L* 發用戶選，仍唔合適才 AI R*）

```
bgmResearch.py --stage research PASS（已選出 ≥4 個熱門 BGM 候選 B1..B4）
        ↓
準備 ≥4 個完整 B 候選 MP3 → bgmResearch.py --stage previews PASS
        ↓
用 present_files 只把 B1..B4 全部 MP3 發給用戶試聽（先不理版權、不先搜素材庫／不先做 AI 替換）
        ↓
等用戶明確選定 B# →
bgmLibrary.py --stage selected-status --choice B#
        ├─ exit 0（licenseCleared=true）→ bgmResearch.py --stage approve --choice B# → bgmCompose.py
        └─ exit 3（needsFallback：有版權／未確認授權）→ 只針對 B# 做同風格替換（第一階段：素材庫，不可並行 AI）：
             bgmLibrary.py --stage prepare --candidate B# --force
             bgmLibrary.py --stage search --candidate B#
             + 手動搜其餘 6 庫（B# × 6）填 bgmLibraryManual.json
             bgmLibrary.py --stage merge --manual <branch>\T-009\bgmLibraryManual.json
             bgmLibrary.py --stage download --candidate B#   # exact 優先；無同曲下載 similar L1..Ln
             bgmLibrary.py --stage verify --candidate B#     # PASS 寫 bgmLibraryManifest.json
             ↓
             ├─ 有 L*.mp3：用 present_files 只把全部 L1..Ln 發用戶再選（逐首列取代 B#／來源庫／授權 attribution／時長／相似理由）
             │    ↓ 停下等用戶明確回覆
             │    ├─ 選 L# → bgmLibrary.py --stage apply-choice --choice L# → previews → approve → bgmCompose.py
             │    └─ 回覆「L* 唔合適／再試／用 AI」→ 才進第二階段 AI（下方）
             └─ 0 個 L*（全部庫 none／blocked 並有證據，verify warning）→ 直接進第二階段 AI（下方）
                    ↓
             第二階段（只在素材庫 0 結果或用戶回覆 L* 唔合適後才做）：用 text_to_music／synthBgm 生成同風格 AI 替換
             R1..Rn 存 bgm\ai_replacement\ → 用 present_files 只把全部 R1..Rn 發用戶選
             → 停下等用戶明確選定 R# →
             bgmLibrary.py --stage apply-ai --choice B# --file "bgm\ai_replacement\R1_<名稱>.mp3" --title "<曲名>"
             → bgmResearch.py --stage previews → approve --choice B# --userReply "<原文>" → bgmCompose.py
```

- **先選後查**：未收到用戶明確選定 B# 前，不要跑本節 prepare／search／download，不要做 AI 替換，不要用素材庫結果干擾第一次 B 試聽。
- **所選 B 已確認版權**：`selected-status` exit 0 時不做素材庫搜尋、不虛構 L*；直接 approve → `bgmCompose.py`。
- **所選 B 有版權／未確認授權**：`selected-status` exit 3 才觸發；只搜所選 B#（`--candidate B#`），不重搜其他 B。
- **先素材庫、後 AI（嚴格順序，不可並行）**：素材庫有 L* 時，必須先只發 L* 給用戶選並停下等回覆，**不得同一輪先做 AI 或把 L*＋R* 一起發**；只有 verify warning（0 個 L*）或用戶明確回覆 L* 唔合適／要求再試，才做 AI 生成 R* 並單獨發 R* 等用戶選。所選 B# 在素材庫有 exact／similar 可下載結果時，冇理由跳去 AI。

### 每個熱門 BGM 候選要搜什麼

- **先找同曲（exact）**：用 `曲名`、`曲名 + 藝人` 在全部 10 個素材庫搜，看是否有同一首（或版權方授權的免費版本）。結果記 `matchType: "exact"`；找到可下載同曲就下載。
- **同曲不存在 ⇒ 下載相似風格（similar）**：用候選的 `mood`、`bpm`、`styleBrief`、`promptStyleEn` 產生中文（國內庫）及英文（海外庫）風格查詢；逐庫搜尋，將相似風格結果下載為 `T-009\bgm\library\L*.mp3` 完整 MP3，發用戶看能否取代。
- **所選 B# × 全部 10 個素材庫都要有紀錄**：`--candidate B#` 下每個 `candidateId × libraryId` 都要 `checked=true`，狀態 `exact`／`similar`／`none`／`blocked`，寫 `searchedQueries`、`checkedAt`、`note`；`blocked` 要寫 HTTP 錯誤或站點 521 等證據。網站被封／JS 載入時可用 `general_search`（query 如 `site:pixabay.com/music {style}`、`site:freemusicarchive.org {style}`）輔助找頁，仍要記實際頁面 URL。

## 3. 網路規則（用戶 2026-12-24 指定）

- **國內站點**（`region=domestic`：aigei／tosound／ear0）：**直連**下載，`network=direct`，不經香港代理。
- **海外站點**（`region=overseas`：pixabay／mixkit／incompetech／freesound／fma／openverse／musopen）：**一律經香港伺服器代理**，`bgmLibrary.py` 與 `bgmAcquire.py --network hk` 會先 `hkProxy.ensure_tunnel()` 取得 `socks5h://127.0.0.1:10808`，再用 SOCKS5 遠端 DNS 下載。
- 香港通道由 `scripts/hkProxy.py` 管理（`py -3 hkProxy.py status`／`ensure`／`stop`）；憑證與 host 在 `data/hkProxy.json`，不可寫入技能文件或輸出。
- 若某海外站點經 HK 仍 403（目前 Pixabay 搜尋頁、Openverse API、Musopen 搜尋頁），在紀錄寫 `blocked` 及 HTTP 403，改用其他海外庫（Mixkit／Incompetech／Freesound）或瀏覽器手動下載後記 manual；**不可改用直連繞過規則**。

## 4. `bgmLibrary.py` 指令

```powershell
# 0) 用戶選定 B# 後、先查版權（exit 0 已授權可直接 approve；exit 3 needsFallback 才做下面替換）
py -3 skills\T-telaPipeline\scripts\bgmLibrary.py --stage selected-status --folder "<branch>" --choice B2

# 1) 只針對所選 B# 產生搜尋清單（讀 T-009\bgmResearch.json；--force 重設）
py -3 skills\T-telaPipeline\scripts\bgmLibrary.py --stage prepare --folder "<branch>" --candidate B2 --force

# 2) 自動搜尋可解析的庫（默認 mixkit,incompetech,freesound,aigei；海外自動走 HK）
py -3 skills\T-telaPipeline\scripts\bgmLibrary.py --stage search --folder "<branch>" --candidate B2
#   只搜某些庫：--library mixkit,incompetech,freesound

# 3) 瀏覽器／general_search 搜完的庫（只填 B2 × 6 庫），填 bgmLibraryManual.json 後合併
py -3 skills\T-telaPipeline\scripts\bgmLibrary.py --stage merge --folder "<branch>" --manual "<branch>\T-009\bgmLibraryManual.json"

# 4) 下載同曲／相似風格替換 MP3（L1..Ln；只針對 B2；海外 HK、國內直連）
py -3 skills\T-telaPipeline\scripts\bgmLibrary.py --stage download --folder "<branch>" --candidate B2
#   可選：--maxPerLibrary 2 --maxPerCandidate 6 --library mixkit,incompetech

# 5) 驗證所選 B# × 10 庫搜尋覆蓋與替換檔；PASS 後才可發替換 MP3
py -3 skills\T-telaPipeline\scripts\bgmLibrary.py --stage verify --folder "<branch>" --candidate B2

# 6a) 用戶選了素材庫替換 L2（取代 B2）時，先套用進 bgmResearch.json
py -3 skills\T-telaPipeline\scripts\bgmLibrary.py --stage apply-choice --folder "<branch>" --choice L2

# 6b) 用戶選了 AI 同風格替換 R1（取代 B2）時，先套用進 bgmResearch.json
py -3 skills\T-telaPipeline\scripts\bgmLibrary.py --stage apply-ai --folder "<branch>" --choice B2 --file "bgm\ai_replacement\R1_<名稱>.mp3" --title "<曲名>"
#    之後重跑 previews（讓 B2 指向 L2／R1 的 MP3）→ approve --choice B2 --userReply "<用戶原文>"
```

### `bgmLibraryManual.json` 格式

`prepare` 會生成 skeleton；每個要手動記錄的 `(candidateId, libraryId)` 加一筆 entry：

```json
{
  "entries": [
    {
      "candidateId": "B1",
      "libraryId": "pixabay",
      "query": "cyberpunk tech pulse",
      "queryType": "similar",
      "status": "similar",
      "note": "站點搜尋頁 403，改用 general_search site:pixabay.com/music 找到曲目頁",
      "results": [
        {
          "title": "Neon Circuit",
          "artist": "Pixabay 用戶名",
          "pageUrl": "https://pixabay.com/music/.../",
          "audioUrl": "https://cdn.pixabay.com/download/audio/....mp3",
          "license": "Pixabay Content License（可商用、免署名）",
          "licenseUrl": "https://pixabay.com/service/license-summary/",
          "matchType": "similar",
          "licenseCommercialOk": true,
          "attributionRequired": false,
          "attribution": ""
        }
      ]
    }
  ]
}
```

- `status` 只能是 `exact`、`similar`、`none`、`blocked`。同一 `(candidateId, libraryId)` 可有多筆 entry（例如先 exact 再 similar），`merge` 會累加 `searchedQueries`／results。
- `matchedQuery` 可省略，`query` 必填；`audioUrl` 必須是直接音訊連結（不是播放頁）；找不到直接音檔但想記搜尋結果就 `audioUrl=""` 並在 `note` 寫「需瀏覽器手動下載」。
- 想手動放已下載檔案：把檔案放 `T-009\bgm\library\`，在 `manual.json` 的 result 加 `localFile: "bgm\\library\\<檔名>.mp3"`，`download` 會驗證並加入替換清單（仍需 licenseCommercialOk=true）。

## 5. Gate 規則（`--stage verify --candidate B#` 必須 exit 0）

1. 所選 `B#` × 10 個 registry 庫都有 `checked=true` 紀錄，且 `searchedQueries` 非空、`checkedAt` 有效、`status` 合法；`blocked`／`none` 必須有 `note` 或 HTTP 錯誤證據。其他未選中的 B 不在本次 fallback scope 內。
2. 若任何庫找到 `exact` 結果且帶 `audioUrl`：至少下載 1 首同曲為替換（`matchType=exact`）。
3. 若沒有可下載同曲：凡有 `similar` 結果帶 `audioUrl` 的所選候選，至少下載 1 首（默認最多 2 首/庫、6 首/候選）相似風格替換；若有 L* 就必須先發全部 L* 等用戶選，**不得先做 AI 或並行發 R***。只有所有庫都真的沒有可下載相似曲（0 個 L*），全部紀錄為 `none`／`blocked` 並寫明證據，Gate 給 warning 但不阻擋，此時才**必須**進入第二階段做 AI 同風格生成 R*.mp3 並發用戶選，不可只回報無替換。
4. 每個替換 MP3（L*）：存在、`.mp3`、有效 MP3 音訊、長度 ≥ max(8 秒, 影片長度)、與其他替換檔及 B 候選檔 sha256 不重複；`licenseCommercialOk=true`；`pageUrl`／`licenseUrl` 必為 http(s)，`audioUrl` 或 `localFile` 至少一個。AI 替換（R*）由 `apply-ai` 驗證 MP3、時長並寫入 `licensed-audio`。
5. `bgmLibraryManifest.json` 寫入 `verifyScope`（所選 B#）、每個 L 的 `replacesCandidateId`、`libraryId`、`title`、`artist`、`localMp3`（相對 T-009）、`durationSec`、`bytes`、`sha256`、`license`、`attribution`。
6. 有 L* 時：未把所選 B# 的全部 `L1..Ln` 用 `present_files` 發給用戶並收到明確回覆前，不得 `apply-choice`、不得先做 AI、不得 `bgmResearch.py --stage approve`、不得 `bgmCompose.py`。只有 0 個 L* 或用戶明確回覆 L* 唔合適後，才可 AI 生成 R* 並把全部 `R1..Rn` 用 `present_files` 發用戶、等明確選定 R# 後才 `apply-ai`。所選 B# 已確認版權（selected-status exit 0）時直接 approve，不用虛構 L／R。

## 6. 用戶選素材庫替換 L# 時（`apply-choice` 做什麼）

`bgmLibrary.py --stage apply-choice --choice L2` 會把 `T-009\bgmResearch.json` 中被取代的 `B1` 改為素材庫曲：
- 保留原熱門參考在 `candidate.libraryReplacement`（`replacementId`、`originalTitle`、`originalArtist`、`originalSourceUrl`）；
- `title/artist/platform/sourceTitle/sourceUrl/licenseStatus` 改成 L2 素材庫曲資料；`licenseCleared=true`；`previewMp3` 指向 `bgm\library\L2_...mp3`；`previewNote` 寫明「素材庫替換：Mixkit ...；授權 ...」；`localAudioFile` 指向同一 MP3；
- 原 `selection.decisions` 中所有 `candidateId=B1` 的段落改成 `composeRoute=licensed-audio`、加 `libraryReplacementId=L2`、`localAudioFile`；`styleBrief` 保持原風格描述，`promptStyleEn` 若含新曲名則改成一般風格描述（避免 AI 提示詞出現真實曲名）。
- 之後照常 `bgmResearch.py --stage previews`（重驗 4 個 MP3，B1 已換成 L2 完整檔）→ `--stage approve --choice B1 --userReply "<用戶原文>"` → `bgmCompose.py`；合成階段走 `licensed-audio`，把 `L2` 的 `localFile` 綁入 `bgmRecommendations.json`（或 `prepareBgmMix.py --bgm`）直接混音；CC-BY 曲目必須在報告／發布文案保留 `attribution`。

### 用戶選 AI 同風格替換 R# 時（`apply-ai` 做什麼）

`bgmLibrary.py --stage apply-ai --choice B2 --file "bgm\ai_replacement\R1_<名稱>.mp3" --title "<曲名>"` 會把所選 `B2` 改成該 AI 同風格替換：
- 驗證 MP3 音訊有效、時長 ≥ max(8 秒, 影片長度)（不足 exit 2）。
- 保留原熱門曲資料在 `candidate.libraryReplacement`（`aiGenerated: true`、`originalTitle` 等）；`licenseStatus` 寫「AI 原創生成（無第三方版權；依 bgmResearch.json 選定風格重新編排）」、`licenseCleared=true`、`previewMp3`／`localAudioFile` 指向 `bgm\ai_replacement\R1_...mp3`、`previewNote` 寫明取代 B2。
- 相關 `selection.decisions` 改 `composeRoute=licensed-audio`、加 `libraryReplacementId=AI`、`aiGenerationReplacement=true`、`localAudioFile`；`bgmResearch.py --stage previews` 會驗證該 MP3，合成直接使用此檔（不再重複 AI 生成）。
- 之後 `bgmResearch.py --stage previews` → `--stage approve --choice B2 --userReply "<用戶原文>"` → `bgmCompose.py`。

## 7. 常見錯誤

- 把「免費下載」當「免費商用」：愛給網版權配樂、未標註協議作品、CC BY-NC、Sampling+ 一律不可下載或混入。
- 忽略署名：Incompetech 全部 CC BY 4.0、Freesound/FMA/Openverse 的 CC BY 曲，必須在發布文案或片尾署名；`apply-choice` 會在報告保留署名，`makeCopyHashtags.py`／發布步驟要把署名欄帶入 caption 或片尾。
- Pixabay 被當公共領域：它是 Pixabay Content License（可商用、免署名，但不得單獨轉售）；不是 CC0。
- Mixkit 被用於遊戲／電視廣播：Mixkit 免費授權只限線上影片等，遊戲、CD/DVD、電視電台廣播不可用。
- 直接抓音檔：愛給網／Freesound 原檔需登入，不可繞過；愛給網只用 HTML 搜尋標題，下載走瀏覽器手動或改用其他庫；Freesound 只用公開 preview 作試聽，正式用要取原檔。
- 海外站用直連：所有 `region=overseas` 的搜尋及下載必須經 `hkProxy.py`（`bgmLibrary.py`／`bgmAcquire.py --network hk` 已內建）；若 403 記 `blocked`，不可直連繞過。
- 下載短 preview 當替換：替換檔長度必須 ≥ 影片長度且 ≥ 8 秒；不足的檔案會被 Gate 拒絕。