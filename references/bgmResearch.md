# T-009 熱門 BGM 網上調研、4 個完整 MP3 試聽與用戶批准（先調研→試聽→批准→合成）

> **⚠ 2027-01-01 新流程覆寫（v2.9.1｜優先於下文全部舊字句）**：T-009 由超分全 PASS 自動觸發、全程唔停。**BGM 試聽 Gate 唔再停等用戶**——`previews` exit 0 後由代理按貼合度／卡點可控性自己揀最合 B#（唔使 `present_files` 發全部 B 候選畀用戶、唔使等回覆），直接 `bgmLibrary.py --stage selected-status --choice B#`：exit 0 → `bgmResearch.py --stage approve --choice B# --userReply "<代理決定（2027-01-01 新流程：用戶要求超分後全自動，唔停試聽）>"`；exit 3 → 代理自己揀素材庫 L*（`apply-choice`）或 AI R*（`apply-ai`）套用 → `previews` → `approve`。`bgmCompose.py` 的 `status=approved`＋`userApproval` 校驗照舊。所選理由同 `userReply` 照寫入 `bgmResearch.json`／`bgmCoverReport.md`。下文「必須發 ≥4 MP3 畀用戶試聽／等用戶明確選定 B#／發完停下」一律以本覆寫為準。

> **BGM 0 號決策 Gate（2026-12-29 用戶定，先於本文件全部流程）**：T-009 第一步先掃描**所有** `R-*` 目錄（不只 `R-001`，本專案原片在 `R-002`）判定原片有無 BGM，先問用戶／按明確指示分流。**原片無 BGM 且用戶未要求另配→保留原聲、跳過本文件全部 BGM 調研／試聽／合成／混音／母帶**：`T-009\final_master.mp4` 直接 `Copy-Item` 自已批准畫面母版（如 `T-007\master_upscale.mp4`，核 SHA-256 相同），不重編碼，報告如實量測原母版 LUFS／TP／LRA 並註明未母帶。只有決定另配 BGM 才適用以下「不可跳過調研」鐵則；若 BGM 後來撤回，清除文案／publish 的 BGM 曲名、作者、CC BY attribution、素材來源並重建發布包。
> **鐵則（用戶 2026-12-24 定；僅限已決定配 BGM 的分支）**：BGM 必須先上網調研熱門且符合本片的候選；調研完成後，**必須把至少 4 個「完整 BGM」MP3 檔案全部發給用戶試聽選擇；只有用戶明確回覆選定／通過後，才可記錄批准並進行合成／混音**。不可跳過調研，也不可在用戶未批准前偷跑 `bgmCompose.py` 或任何合成步驟。
> 有原視頻（R 系列改編的來源片）可作參考：先看原片 BGM 情緒、節奏、BPM、樂器、聲音設計與卡點，再說明如何參考；**只作風格／節奏／結構參考，未經授權不得直接抄用原音軌或熱門歌曲音軌**。
> 流程：`prepareBgmCover.py`（建 `bgmResearch.json` 模板＋偵測原視頻）→ 上網調研填 `bgmResearch.json` → `bgmResearch.py --stage research` exit 0 → `--stage previews` exit 0 → **用 `present_files` 先只把全部 ≥4 個原始 B MP3 發給用戶試聽（先不理版權）** → 等用戶明確選定 B# → `bgmLibrary.py --stage selected-status --choice B#`：exit 0（已確認版權）直接 `--stage approve --choice B# --userReply "<原文>"` exit 0 → `bgmCompose.py`；exit 3（有版權／未確認授權）才做同風格替換，且先素材庫、後 AI：只針對 B# 在 10 個素材庫搜 exact 優先→similar 下載 L1..Ln；有 L* 就用 `present_files` 只發全部 L* 等用戶選（選 L 用 `apply-choice`）；只有素材庫 0 個可下載結果，或用戶明確回覆 L* 唔合適／要求再試，才 AI 生成同風格 R*.mp3 並只發 R* 等用戶選（選 R 用 `apply-ai`）→ `previews` → `approve`→ `bgmCompose.py`（強制驗證 status=approved＋用戶批准）→ 合成 → 混音。

## 1. 流程總覽

1. `prepareBgmCover.py` 產生 `T-009\bgmBrief.json`（逐鏡 segments、情緒、對白提示、建議查詢）與 `T-009\bgmResearch.json`（`status: pending`、`reference`、`segments`、`suggestedQueries`）。
2. 若有原視頻／原音軌，先讀 `bgmResearch.json` 的 `reference` 與分析文件，把觀察寫入 `observations`、如何參考寫入 `howUsed`、`reviewed: true`。
3. 用 WebSearch／`general_search`／平台搜尋實際跑 ≥2 條查詢，找熱門且符合本片的 BGM 候選（≥4 個），逐條記錄熱度證據、來源 URL、查證日期、授權狀態與為何符合本片；在 `selection.decisions` 選定每段（或 `ALL`）用哪個候選、合成路線、目標 BPM 與風格方向；`status` 改 `decided`。
4. 跑調研 Gate（metadata）：

   ```powershell
   py -3 skills\T-telaPipeline\scripts\bgmResearch.py --stage research --folder "<branch>"
   ```

   → 寫出 `T-009\bgmResearch.md`；**exit 0 才可下一步**（不合格 exit 2）。若需重建模板用 `--stage prepare --force`。

4.5 **所選 B# 版權檢查與（如需要）同風格替換（見 `bgmLibraries.md`）**：先做第 5–7 步把 ≥4 個 B 候選 MP3 發用戶選定 B#；收到選擇後跑 `bgmLibrary.py --stage selected-status --choice B#`。**exit 0**（`licenseCleared=true`）：直接 approve → `bgmCompose.py`，**不做素材庫搜尋**。**exit 3**（`needsFallback`：有版權／未確認授權）：先只做素材庫第一階段——只針對 B# 跑 `bgmLibrary.py --stage prepare --candidate B# --force → search --candidate B# → merge（手動填 B# × 6 庫）→ download --candidate B# → verify --candidate B#`（B# × 10 庫紀錄；exact 優先，無同曲下載 similar L1..Ln，MP3、長度≥影片長度且≥8 秒、sha256 不重複、可商用授權、CC BY 保留 attribution）。有 L* 時用 `present_files` 只把全部 L* 發用戶選並停下等回覆，**不得同時做 AI 或同輪發 R***；選 L# 用 `apply-choice --choice L#` → `bgmResearch.py --stage previews` → `--stage approve --choice B#`。**只有素材庫 0 個可下載結果（verify warning），或用戶明確回覆 L* 唔合適／要求再試**，才做第二階段 AI 同風格生成 R1..Rn 存 `bgm\ai_replacement\`，用 `present_files` 只發全部 R* 等用戶選；選 R# 用 `apply-ai --choice B# --file <R MP3> --title <曲名>` → `previews` → `approve`。

5. **準備 ≥4 個完整 BGM MP3 候選試聽檔**（全部候選都要有，不可只做 1 個或短切片）：
   - 每個候選存一條完整 BGM MP3：`T-009\bgm\previews\B1_<名稱>.mp3`、`B2_...`、`B3_...`、`B4_...`（至少 4 個，內容互不重複）。
   - 規格：**MP3 格式**（`libmp3lame`、48kHz 立體聲、192kbps）；長度**至少等於影片長度**（且 ≥8 秒），例如 16.4 秒影片每條要 ≥16.4 秒（建議取整 17 秒）。不可用 5 秒試聽片段。
   - 把路徑填入每個 `candidates[].previewMp3`（相對 `T-009` 目錄，或絕對路徑），`previewNote` 寫明是「原創風格候選（依熱門趨勢重新編排，非原曲）」或「授權素材原曲」。
   - **來源合規**：
     - 未取得商用授權的熱門歌曲（`licenseCleared=false`）：**不可下載盜版或直接抽出原曲音軌**；只可作風格／節奏／BPM／結構參考，用 `text_to_music`（純器樂，prompt 不含真實曲名／藝人／品牌）或本機 `synthBgm.py` 依該候選風格生成一條完整原創 BGM 候選 MP3。
     - `licensed-audio` 候選：只在 `licenseCleared=true` 且 `licenseStatus` 已寫明授權時，用 `bgmAcquire.py` 取得授權音檔，再轉成 MP3 存入 `bgm\previews\`。
     - 轉檔示例：`ffmpeg -y -i "<來源音檔>" -ac 2 -ar 48000 -codec:a libmp3lame -b:a 192k -t 17 "T-009\bgm\previews\B1_<名稱>.mp3"`（`-t` 取 ≥ 影片長度；若原曲本身已夠長可省略）。
6. 跑候選 MP3 驗證 Gate：

   ```powershell
   py -3 skills\T-telaPipeline\scripts\bgmResearch.py --stage previews --folder "<branch>"
   ```

   會檢查：每個候選都有 `previewMp3`、檔案存在、`.mp3` 且 ffprobe 確認實際 MP3 音訊、長度 ≥ max(8 秒, 影片長度)、≥4 個且 sha256 互不重複。通過後寫 `T-009\bgmPreviewManifest.json`、`bgmResearch.md`，並把 `bgmResearch.json.status` 改為 `awaiting_approval`。**exit 0 後仍不可合成**。

7. **把全部 ≥4 個 MP3 發給用戶試聽（不可省略或只給路徑）**：
   - 必須用 `present_files` 工具把全部 ≥4 個 MP3 檔案逐個發到對話中（每條一個 artifact，名稱如 `B1_<曲名>_<風格>.mp3`），不可只貼本機路徑、JSON 欄位或只發 1 個。
   - 文字逐個列：`B1` 對應熱門趨勢／風格／BPM／為何符合本片／是原創風格候選或授權原曲／檔案名；最後請用戶明確回覆選定哪個（例：「回覆 B2」或「選 B2，通過」）。
   - **發完即停下等待**；用戶未明確回覆前，不得執行 `--stage approve`、`bgmCompose.py`、`text_to_music` 正式合成、`synthBgm.py` 或 `mixBgm.py`。

8. **收到用戶明確選擇後記錄批准**：

   ```powershell
   py -3 skills\T-telaPipeline\scripts\bgmResearch.py --stage approve --folder "<branch>" --choice B2 --userReply "<用戶原文>"
   ```

   - `--choice` 是用戶選定的候選 ID（可多個用逗號分隔，如 `B1,B3`）；`--userReply` 必須保留用戶明確選擇／通過的原話（至少 2 字，不可自行代寫）。
   - 若用戶選的候選與 `selection.decisions` 原本填的不同：先把 `selection.decisions` 的 `candidateId`、`styleBrief`、`promptStyleEn`、`whyChosen`、`targetBpm` 改成用戶選定候選的內容，再跑 `--stage approve`；否則 Gate 會擋（decisions 仍選未批准候選）。
   - 通過後 `status` 改 `approved`，`userApproval` 記錄 `approved: true`、`approvedCandidateIds`、`approvedAt`、`userReply`。

9. 跑 `bgmCompose.py --folder "<branch>"`：會強制讀取並驗證 `bgmResearch.json`（必須 `status=approved`、`userApproval.approved=true`、`approvedCandidateIds` 涵蓋全部 decisions、≥4 個 MP3 仍存在且合格），把選定候選的 `targetBpm`／`styleBrief`／`promptStyleEn` 注入每段 Cue 的提示詞與配樂計畫，並在 `bgmScoreBible.md` 寫「四、熱門 BGM 網上調研與選用（Gate）」；之後才依 `composeRoute` 合成、混音。

## 2. 原視頻／原音軌參考（如有）

`prepareBgmCover.py`／`bgmResearch.py --stage prepare` 會自動掃描**所有 `R-*` 目錄**（按 R 編號順序，如 `R-001`、`R-002`…，不假定只有 `R-001`）偵測：

- 原視頻：`<分支>\R-*\source\source.mp4`（或 `R-*\source\*.mp4`／`.mov`／`.mkv`；舊項目 fallback `reference\*.mp4`）
- 原音軌：`R-*\rea\stems\original.wav`
- 已拆解聲音資料：`R-*\rea\video\sound.md`、`rhythm.md`、`R-*\rea\VIDEO.md`、`R-*\teardown.md`、`R-*\source\metadata.json`
- 也可用 `--referenceVideo "<原視頻路徑>"` 明確指定。

使用方法：

- 先讀 `sound.md`／`rhythm.md`／`teardown.md`，再用 `ffprobe` 或試聽確認：**原片到底有無 BGM**（對白／底噪／音效不算 BGM）、BGM 進入／退出時間、BPM／節奏型、樂器與音色、情緒走向、反轉／卡點／停頓／上升音效、對白期間 ducking。若原片無 BGM，如實寫「原片無 BGM，只有對白／底噪／音效」，並按 BGM 0 號決策 Gate：用戶未要求另配時直接跳過本文件全部調研／合成流程，不以無 BGM 硬造候選。
- 把觀察寫入 `bgmResearch.json` 的 `reference.observations`（至少 12 字）與 `reference.howUsed`（至少 8 字，例如「沿用前段低頻脈衝與反轉前停頓，但重新編排旋律與音色，不直接使用原音軌」）。
- 若 `reference.available=true` 且走「另配 BGM」分支，`reference.reviewed` 必須為 `true`，且 `observations`／`howUsed` 不可空，否則 Gate 不過。
- 若沒有原視頻，`reference.available=false`，不強制參考；但已決定配 BGM 時，熱門 BGM 網上調研仍必須做。

## 3. 網上調研方法

### 3.1 查詢

- 直接使用 `bgmBrief.json` 每段的 `searchQueries`／`bgmResearch.json` 的 `suggestedQueries`，至少實際執行 2 條，把真正使用的查詢寫入 `queries`（不可只抄 `suggestedQueries`）。
- 建議每段／每種情緒至少查：抖音熱門 BGM／卡點 BGM／汽水音樂熱歌榜／TikTok Creative Center 熱門音樂／YouTube 熱門／Spotify 榜單；查詢加上年份、平台、情緒、場景（例：`抖音 科技產品 短視頻 熱門 BGM 2026`、`抖音 喜劇反轉 卡點 BGM 熱門`）。
- 搜尋結果要打開或看摘要確認曲名／藝人／平台／熱度；不可只看搜尋標題就當作已驗證。

### 3.2 候選欄位（至少 4 個）

| 欄位 | 要求 |
| --- | --- |
| `id` | `B1`、`B2`… 唯一 |
| `title`／`artist` | 曲名與藝人／音樂來源，不可空白 |
| `platform` | 抖音／汽水音樂／TikTok／YouTube／Spotify／Apple Music 等 |
| `bpm` | 歌曲或風格 BPM（可數字或範圍，如 `110`／`100-115`） |
| `mood` | 情緒／風格關鍵詞（如 科技感、明亮、喜劇、懸疑、溫暖） |
| `heatEvidence` | 熱度證據：榜單名稱＋日期＋排名／播放量／使用量／按讚數等；寫明是什麼 |
| `sourceTitle`／`sourceUrl` | 實際搜尋結果／榜單頁標題與 http(s) 連結；不可捏造 |
| `checkedAt` | 查證日期 `YYYY-MM-DD`（逐條或頂層） |
| `heatVerified` | 只有看到可驗證的熱度數字／榜單位置才設 `true`；否則 `false` 並在 `heatEvidence` 如實寫「未查得即時熱度」 |
| `fitReason` | 為何符合本片此段劇情／情緒／節奏／對白（至少一句） |
| `licenseStatus` | 商用授權狀態：平台商用曲庫可授權／需取得授權／只可作風格參考等 |
| `licenseCleared` | 只有已確認可商用且可取得音檔才設 `true`；未授權一律 `false`（預設） |
| `previewMp3` | **完整 BGM MP3 候選檔路徑**（如 `bgm\previews\B1_<名稱>.mp3`；相對路徑以 `T-009` 為準）；每個候選都要有，≥4 個且檔案內容互不重複 |
| `previewNote` | 檔案性質說明，例：`原創風格候選（依熱門趨勢重新編排，非原曲）` 或 `授權素材原曲`；素材庫替換後會寫「素材庫替換候選（取代 B#）」 |
| `localAudioFile` | 素材庫替換曲的相對 MP3 路徑（`bgm\library\L*.mp3`）；由 `bgmLibrary.py --stage apply-choice` 自動填 |
| `libraryReplacement` | 若 B# 被素材庫曲取代，保存原熱門曲標題／藝人／來源與 L# 來源、授權、attribution，供報告追溯 |

### 3.3 選用決定（`selection`）

```json
{
  "selection": {
    "decisions": [
      {
        "segmentIds": ["ALL"],
        "candidateId": "B1",
        "composeRoute": "text_to_music",
        "targetBpm": 112,
        "styleBrief": "沿用該熱門候選的前段低頻脈衝、明亮撥弦與鼓點推進，反轉前留半拍停頓再上升，重新編排不抄旋律",
        "promptStyleEn": "punchy modern tech-pop underscore, tight kick, bright synth pluck, rising pre-drop energy, playful suspense",
        "whyChosen": "BPM 與低頻脈衝最貼近本片 hook，熱度有榜單證據，風格可重新編排成原創配樂"
      }
    ],
    "decisionRationale": "調研了哪幾條查詢、多少候選，為何選定此候選與路線，如何符合本片＋熱門，否決了什麼",
    "rejectedNotes": "其他候選為何不選（節奏／情緒／授權）"
  }
}
```

- `segmentIds`：可填 `["ALL"]` 全片統一，或指定段落 ID（如 `["SEG-01","SEG-02"]`）；**必須覆蓋 `bgmBrief.json` 全部 segments，且每段只被覆蓋一次**。可多段共用同一候選，也可逐段選不同候選。
- `candidateId`：必須存在於 `candidates`；**最終必須是用戶試聽後批准的那個（或那些）**。
- `composeRoute`：
  - `text_to_music`：依 `bgmCompose.py` 的格式 A／格式 C 逐段用 AI 音樂工具生成（prompt 只寫風格描述，不寫真實曲名／藝人）。
  - `synthBgm`：用本機 `synthBgm.py --all --writeRecommendations` 合成 WAV（會讀取配樂計畫的目標 BPM 與風格）。
  - `licensed-audio`：直接混入已授權音檔；**只在 `licenseCleared: true` 且 `licenseStatus` 非空時才允許**，未授權會 Gate error。
- `targetBpm`：可選；會覆蓋該段 Cue 的 BPM（40–220）；省略則用 mood preset BPM。
- `styleBrief`：中文或原文的編曲方向（如何把選定 BGM 的 BPM／樂器／能量／結構轉成此段配樂，至少 6 字）。
- `promptStyleEn`：給 AI 配樂提示詞的英文風格描述（至少 6 字）；**不得包含真實曲名、藝人名、品牌、電影／遊戲／廠牌名**（Gate 會檢查是否含所選候選 title／artist，違者 error）。
- `whyChosen`：為何選它符合本片此段（至少 6 字）。
- `decisionRationale` 必填；`rejectedNotes` 建議填寫。
- `status` 流程：`pending` → `decided` →（`--stage previews` 驗過 MP3）→ `awaiting_approval` →（用戶明確回覆後 `--stage approve`）→ `approved`。`bgmCompose.py` 只接受 `approved`＋有效 `userApproval`。

### 3.4 完整模板示例（只示範結構，內容用佔位符）

```json
{
  "schemaVersion": "t9-bgm-research-v1",
  "status": "decided",
  "checkedAt": "YYYY-MM-DD",
  "searchTool": "WebSearch／general_search",
  "topic": "<本片主題>",
  "video": {"path": "<成片路徑>", "durationSec": 0},
  "reference": {
    "available": true,
    "videoPath": "<原視頻路徑>",
    "audioStemPath": "<原音軌或留空>",
    "analysisDocs": ["<原片聲音分析文件路徑>"],
    "durationSec": 0,
    "hasAudio": true,
    "reviewed": true,
    "observations": "<原片 BGM 情緒、BPM、樂器、卡點、聲音設計觀察>",
    "howUsed": "<如何參考（風格／節奏／結構），不直接抄音軌>"
  },
  "queries": ["<實際查詢 1>", "<實際查詢 2>"],
  "candidates": [
    {
      "id": "B1", "title": "<曲名或風格候選名>", "artist": "<藝人／原創風格來源>", "platform": "<平台>",
      "bpm": "<BPM>", "mood": "<情緒／風格>",
      "heatEvidence": "<榜單名稱、日期、排名／播放量／使用量>",
      "sourceTitle": "<來源標題>", "sourceUrl": "https://...", "checkedAt": "YYYY-MM-DD",
      "heatVerified": false, "fitReason": "<為何符合本片>",
      "licenseStatus": "<商用授權狀態／只可作風格參考>", "licenseCleared": false,
      "previewMp3": "bgm\\previews\\B1_<名稱>.mp3",
      "previewNote": "原創風格候選（依熱門趨勢重新編排，非原曲）"
    },
    {
      "id": "B2", "title": "<...>", "artist": "<...>", "platform": "<...>", "bpm": "<...>", "mood": "<...>",
      "heatEvidence": "<...>", "sourceTitle": "<...>", "sourceUrl": "https://...", "checkedAt": "YYYY-MM-DD",
      "heatVerified": false, "fitReason": "<...>", "licenseStatus": "<...>", "licenseCleared": false,
      "previewMp3": "bgm\\previews\\B2_<名稱>.mp3", "previewNote": "原創風格候選（非原曲）"
    }
  ],
  "previews": {"verifiedAt": "", "files": []},
  "userApproval": {"approved": false, "approvedCandidateIds": [], "approvedAt": "", "userReply": ""},
  "selection": {
    "decisions": [
      {
        "segmentIds": ["ALL"], "candidateId": "B1", "composeRoute": "text_to_music", "targetBpm": 110,
        "styleBrief": "<如何轉成此段配樂>", "promptStyleEn": "<只寫英文音樂風格描述>", "whyChosen": "<為何選它>"
      }
    ],
    "decisionRationale": "<整體選用理由>", "rejectedNotes": "<否決備註>"
  }
}
```

`bgmResearch.py --stage prepare` 已預先填好 `segments`、`reference`、`suggestedQueries`、`previews`、`userApproval` 與 4 個空白 candidate 模板；直接在此檔填寫即可。若既有 `bgmResearch.json` 已存在，prepare 預設不覆寫（要重建用 `--force`）。

## 4. Gate 驗證規則（bgmResearch.py）

### 4.1 `--stage research`（調研 metadata）

| 檢查 | 規則；不合格 exit 2 |
| --- | --- |
| `status` | 必須 `decided`／`awaiting_approval`／`approved`（`pending` 即未調研） |
| `queries` | ≥2 條實際查詢字串 |
| `candidates` | ≥4 個；id 唯一、title／artist／platform／bpm／mood／heatEvidence／sourceTitle／sourceUrl／checkedAt／fitReason／licenseStatus 全部必填；sourceUrl 必須 http(s)；不可重複同一曲目（title+artist） |
| `checkedAt` | 頂層或逐條至少有一個實際查證日期 |
| 原視頻參考 | 若 `reference.available=true`：`reviewed=true`、`observations` ≥12 字、`howUsed` ≥8 字；無原視頻則不強制 |
| `selection.decisions` | 非空；覆蓋全部 segments 且不重複、不指向不存在 segment；候選存在；`styleBrief`／`promptStyleEn`／`whyChosen` 均 ≥6 字 |
| `targetBpm` | 有填必須是 40–220 數字 |
| `composeRoute` | 只允許 `text_to_music`／`synthBgm`／`licensed-audio`；`licensed-audio` 要求候選 `licenseCleared=true` 且 `licenseStatus` 非空 |
| 去版權化 | `promptStyleEn` 不可含所選候選的 title／artist；只可寫風格／節奏／樂器／情緒 |
| `decisionRationale` | 必填非空 |
| 警告 | 所選候選全部 `heatVerified=false` 會 warn（不擋，但要如實記錄「未驗證熱度」） |

### 4.2 `--stage previews`（≥4 個完整 BGM MP3）

| 檢查 | 規則；不合格 exit 2 |
| --- | --- |
| 候選數量 | ≥4 個候選，且每個候選都要有 `previewMp3` |
| 檔案存在 | 路徑存在（相對路徑以 `T-009` 目錄為準）、是 `.mp3` |
| 真實格式 | ffprobe 必須 detect 到音訊串流且 `format_name` 包含 `mp3` |
| 完整長度 | `durationSec ≥ max(8, 影片長度)`；例如 16.4 秒影片每條 ≥16.4 秒；短切片會被擋 |
| 雜湊不重複 | 每個檔案 sha256 不同；不可複製同一檔充當 4 個候選 |
| 結果 | 通過寫 `bgmPreviewManifest.json`、`bgmResearch.md`，`status` → `awaiting_approval`；**尚未批准，不可合成** |

### 4.3 `--stage approve`（用戶明確批准）

| 檢查 | 規則；不合格 exit 2 |
| --- | --- |
| 試聽檔 | 重新驗證 ≥4 個 MP3 仍存在且合格 |
| `--choice` | 必填；必須是存在的 candidateId；可多個用逗號分隔 |
| `--userReply` | 必填且 ≥2 字；必須是用戶明確選擇／通過的回覆原文，不可代理或捏造 |
| 與 decisions 一致 | `selection.decisions` 全部 `candidateId` 必須在 `approvedCandidateIds` 內；若用戶選 B2 但 decisions 仍 B1，先改 decisions 再 approve |
| 結果 | `status` → `approved`；`userApproval` 寫 `approved: true`、`approvedCandidateIds`、`approvedAt`、`userReply`；`bgmResearch.md` 記錄「用戶試聽選擇與批准」 |

### 4.4 `bgmCompose.py` 強制 Gate

`bgmCompose.py` 會自動讀 `<bgmBrief.json 同目錄>\bgmResearch.json`（也可 `--research <path>`）並以 `require_approval=True` 驗證：必需 `status=approved`、`userApproval.approved=true`、`approvedCandidateIds` 涵蓋全部 decisions、≥4 個完整 MP3 仍存在且合格。缺少、pending、awaiting_approval、未批准、decisions 與批准不符、MP3 不足或不合格都會拒絕產生 `bgmScorePlan.json`（exit 1）。**不提供跳過旗標**。

## 5. 調研如何影響合成

- `bgmCompose.py` 把 `selection.decisions` 套到對應段落 Cue：
  - `targetBpm` 覆蓋 Cue／Score Bible 的 BPM（`--bpm` 命令列參數仍最優先）。
  - `promptStyleEn` 寫入 Cue 的 `formatA`（通用引擎提示詞）與 `formatB`（Suno Style，仍限制 ≤195 字符），並加註「style descriptors only／no copyrighted melody」。
  - `styleBrief` 寫入 Cue 的 `zhStyle` 與 Score Bible 的調研章節。
  - `bgmScorePlan.json` 新增 `research` 摘要（queries／reference／candidates／decisions／rationale／`userApproval`／`previewFiles`），`selfCheck.researchGate = PASS`；`bgmScoreBible.md` 的調研章節列出完整 MP3 試聽數、用戶選定候選與回覆原文。
- 合成路線：
  - `text_to_music`：用 `bgmScorePlan.json` 每段 `formatC.prompt` 與 `duration` 生成；下載用 `bgmAcquire.py`，記 provenance（見 `bgmSources.md`）。
  - `synthBgm`：`synthBgm.py --all --writeRecommendations` 讀配樂計畫本機合成（含調研後 BPM／風格）。
  - `licensed-audio`：只在授權確認後用 `bgmAcquire.py` 下載或本機檔案，並在 `bgmRecommendations.json` 綁 `localFile`；接 `prepareBgmMix.py` → `mixBgm.py` → `masterAudio.py`（見 `bgmMix.md`）。若用戶選素材庫替換 L#，`apply-choice` 會把 B# 改為素材庫曲、加 `localAudioFile`／`libraryReplacementId` 並要求 decisions 用 `licensed-audio`；若選 AI 同風格替換 R#，`apply-ai` 會把該 AI MP3 寫入 `previewMp3`／`localAudioFile`、`libraryReplacement.aiGenerated=true`、`licenseStatus=AI 原創生成`，decisions 同樣用 `licensed-audio`；`bgmResearch.py --stage research` 會檢查替換音檔存在。
- 合規：熱門流行曲未取得商用授權時，**只可作風格／節奏／結構參考，不可直接混入成片**；AI 提示詞絕對不含真實曲名、藝人、品牌、電影／遊戲／廠牌名。

## 6. 查證來源與授權提醒

- 優先查官方／平台公開榜單與官方熱門音樂頁：抖音熱歌榜、汽水音樂熱歌榜、抖音創作者服務中心商用曲庫、TikTok Creative Center、YouTube 熱門音樂／觀看數、Spotify Charts／播放量、Apple Music 榜單等；也可看平台短視頻使用量、按讚數、話題頁貼文數。
- 記錄查證日期 `checkedAt` 與實際 `sourceUrl`；榜單名次與數字會變動，報告中要寫明查詢日期。
- 商用廣告／品牌片使用熱門歌必須有商用授權；首選平台商用曲庫或可授權替代曲；素材網下載要看授權範圍（見 `bgmSources.md`）。未授權時用作試聽的 MP3 必須是「依該熱門風格重新編排的原創 BGM」，不可下載盜版原曲，並在 `previewNote` 如實標明。
- 調研紀錄（`bgmResearch.json`／`bgmResearch.md`／`bgmPreviewManifest.json`）要保留在 `T-009`，最後寫入 `bgmCoverReport.md` 的調研摘要，方便審核與重現。

## 7. 常見錯誤

| 錯誤 | 修正 |
| --- | --- |
| `status 必須為 decided` | 填完 candidates／selection 後把 `status` 改 `decided`；之後由 `--stage previews`／`--stage approve` 更新 |
| `queries 至少 2 條` | 真的跑 WebSearch／general_search，貼實際查詢字串 |
| `candidates 至少 4 個`／缺欄位 | 補齊 ≥4 個候選與所有必填欄位（含 http(s) sourceUrl、checkedAt、licenseStatus） |
| `reference.reviewed 必須 true`／observations 空 | 讀原片聲音分析文件或試聽，寫出具體觀察與如何參考 |
| `未覆蓋以下段落` | 把 `segmentIds` 改 `["ALL"]` 或逐段補 decisions，覆蓋全部 SEG |
| `licensed-audio 但 licenseCleared 不是 true` | 未確認授權改用 `text_to_music`／`synthBgm` 風格重編，或先取得授權再改 true |
| `promptStyleEn 不可寫入真實曲名／藝人名` | 改寫成純風格／節奏／樂器／情緒描述 |
| `缺少 previewMp3`／`找不到檔案` | 為每個候選準備完整 BGM MP3 放 `T-009\bgm\previews\`，把路徑填進 `candidates[].previewMp3` |
| `BGM MP3 長度不足` | 用完整 BGM（≥影片長度且 ≥8 秒），不可用短試聽切片；整首原曲太短可生成更長的風格 BGM |
| `內容完全相同（相同 sha256）` | 4 個候選必須是不同 BGM 檔案；不可把同一檔複製 4 份 |
| `尚未獲用戶批准（status 必須為 approved）` | 先用 `present_files` 把全部 ≥4 個 MP3 發給用戶，等明確回覆後跑 `--stage approve --choice <ID> --userReply "<原文>"` |
| `selection.decisions 仍選用未獲批准候選` | 把 decisions 的 candidateId／風格描述改成用戶選定的候選，再跑 `--stage approve` |
| `素材庫替換音檔不存在` | 檢查 `localAudioFile`（相對 T-009）是否存在；遺失就重跑 `bgmLibrary.py --stage download` 或重新 `apply-choice` |
| `素材庫替換 B# 但 composeRoute 不是 licensed-audio` | 由 `apply-choice` 重設 decisions，或手動把 decisions 的 composeRoute 改 licensed-audio 並保留 libraryReplacementId／localAudioFile |
| `缺少 bgmResearch.json`（bgmCompose） | 先 `bgmResearch.py --stage prepare --folder "<branch>"` 再完成調研→previews→發 MP3→approve |