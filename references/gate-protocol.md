# Gate 協議（T-telaPipeline）

三個人工 Gate 都必須：**該階段全部鏡 PASS → 合成母版 → 同步 Projects → 發 MP4＋報告 → `gate.mjs deliver` 記錄交付 → 立即結束回覆（交付即停）→ 等用戶當次明確回覆「通過」→ 下一輪先 `gate.mjs status` → 記錄確認 → 才進下一階段**。完整成片 `T-009\final_master.mp4` 同樣要發＋`deliver --stage final`＋發完即停（見 §4.1）。

## 1. 確認的權威記錄

| Gate | 權威記錄檔案 | 欄位 | 寫入者 |
| --- | --- | --- | --- |
| Gate 1 一采 | `<branch>\T-007\shotQueue.json` → `approvals.first` | `approvedAt`、`note`、`masterFile`、`masterFrames`、`totalFrames`、`masterSha256`、`shotDigest`、`shotStates[]` | `shotQueue.mjs --approve first --note "…"` |
| Gate 2 二采 | `<branch>\T-007\shotQueue.json` → `approvals.second` | 同上 | `shotQueue.mjs --approve second --note "…"` |
| Gate 3 超分 | `<branch>\T-007\gateApprovals.json` → `gates.upscale` | 見下方 schema | `gate.mjs record --gate upscale --note "…"` |

`shotQueue.mjs --approve` 只支援 `first`／`second`（原腳本未改），所以超分 Gate 由 `gate.mjs` 寫 `gateApprovals.json`。`gate.mjs record --gate first|second` 只是把 `shotQueue.json` 已記錄的確認**鏡像**到 `gateApprovals.json`，方便一次看三個 Gate 狀態。

### `gateApprovals.json` schema（例）

```json
{
  "version": 1,
  "branchDir": "E:\\projects\\kuFeiShaCharger\\alienScience60sV2",
  "updatedAt": "2026-12-24T03:10:00.000Z",
  "gates": {
    "first": {
      "approvedAt": "2026-12-24T01:00:00.000Z",
      "note": "用戶回覆：一采通過",
      "masterFile": "E:\\projects\\kuFeiShaCharger\\alienScience60sV2\\T-007\\master_first.mp4",
      "masterFrames": 392,
      "masterSha256": "<sha256>",
      "shotDigest": "<stageStateDigest(first)>",
      "recordedAt": "2026-12-24T01:00:05.000Z",
      "source": "shotQueue.approvals.first"
    },
    "second": { "…": "同上欄位，source = shotQueue.approvals.second" },
    "upscale": {
      "approvedAt": "2026-12-24T03:09:58.000Z",
      "note": "用戶回覆：超分通過",
      "masterFile": "E:\\projects\\kuFeiShaCharger\\alienScience60sV2\\T-007\\master_upscale.mp4",
      "masterFrames": 392,
      "masterBytes": 27445926,
      "masterSha256": "<sha256>",
      "shotDigest": "<stageStateDigest(upscale)>",
      "secondMasterSha256": "<approvals.second.masterSha256>",
      "recordedAt": "2026-12-24T03:09:58.000Z",
      "source": "pipeline.gate.mjs record"
    }
  }
}
```

## 2. gate.mjs 指令（cwd = `D:\Los-TELA-WebUI-Windows`）

```powershell
node skills\T-telaPipeline\scripts\gate.mjs status --folder "<branch>"          # 進度／確認狀態／交付狀態／下一步建議（唯讀）
node skills\T-telaPipeline\scripts\gate.mjs record --folder "<branch>" --gate first|second|upscale --note "<用戶原文>"
node skills\T-telaPipeline\scripts\gate.mjs verify --folder "<branch>" --gate first|second|upscale|all
node skills\T-telaPipeline\scripts\gate.mjs revoke --folder "<branch>" --gate upscale
node skills\T-telaPipeline\scripts\gate.mjs deliver --folder "<branch>" --stage first|second|upscale|final|review --url "<FileBatchUpload URL>" [--note "…"]
```

- `deliver`：把「該母版已用 `<RichMediaCard>` 發給用戶、等用戶回覆」寫入 `<branch>\T-007\deliveryState.json`（記 `file`／`bytes`／`frames`／`sha256`／`url`／`deliveredAt`／`awaiting:"user-reply"`）。`first`／`second`／`upscale` 對應 `master_<stage>.mp4`；`review` 對應 G／Z 系列 Step 1Z 台詞審閱版（同 `master_first.mp4`）；`final` 對應 `<branch>\T-009\final_master.mp4`。母版內容一變（sha256 不同）→ 舊交付自動作廢，`status` 顯示「舊交付已失效，要重新發送」。

- `record` 必須帶 `--note`（非空）；`--gate upscale` 會驗：全部超分鏡 `done` 且 T-008 PASS、`approvals.second` 有效、`master_upscale.mp4` 存在，才寫入。
- `verify` 失敗（exit code 1）＝確認已失效，需重新合成母版、重新發用戶確認。
- `revoke` 只刪 `gateApprovals.json` 的記錄；`first`／`second` 的確認失效由 `shotQueue.mjs` 自身處理。
- 建議在 `shotQueue --approve first|second` 之後立刻跑 `gate.mjs record` 鏡像一份。

## 3. 驗證與失效規則

`gate.mjs verify` 檢查：

| Gate | 檢查 |
| --- | --- |
| first／second | `approvals[gate]` 存在；`master_<gate>.mp4` 存在；`masterSha256`＝現時檔案 SHA-256；`shotDigest`＝現時 `stageStateDigest(state, gate)`（分鏡檔案／job／finishedAt 一致） |
| upscale | `gates.upscale` 存在；`master_upscale.mp4` 存在且 SHA-256 一致；`secondMasterSha256`＝現時 `approvals.second.masterSha256`；`shotDigest`＝現時超分 digest；全部超分鏡審計 PASS |

失效情境（**單鏡 lineage：單鏡重抽只清該鏡自己的下游，不清空全片下游**；需要重做的 Gate 都要先重合成母版、重新發同一 Gate）：

- 一采**單鏡**重抽（`--stage first --code X --force`，含時域修復）→ 只清該鏡自己的二采／超分（其他鏡已通過的二采／超分保留、不歸檔）；撤銷一采＋二采確認 → 重拼 `master_first` → 重新 Gate 1 → 只重做該鏡二采 → 重拼 `master_second` → 重新 Gate 2 → 只重做該鏡超分 → 重拼 `master_upscale` → 重新 Gate 3。
- 二采**單鏡**重抽（`--stage second --code X --force`）→ 只清該鏡自己的超分（其他鏡超分保留）；撤銷二采確認 → 重拼 `master_second` → 重新 Gate 2 → 只重做該鏡超分 → 重拼 `master_upscale` → 重新 Gate 3。
- **整段**一采重跑（`--stage first --auto --force`）或**整段**二采重跑（`--stage second --auto --force`）→ 清空全片下游（整段一采：全片二采＋超分；整段二采：全片超分）並撤銷相應確認。
- 超分問題鏡重抽（`--stage upscale --code X --force`）→ 只替換該鏡；超分 digest 改變 → Gate 3 失效（`gate.mjs verify` FAIL），需要重新 `shotConcat --stage upscale --segment all` → 重新發用戶確認 → 重新 `record --gate upscale`。
- 超分階段發現問題要回一采：`--stage first --code X --force`（只清該鏡二采／超分，其他鏡保留）→ 重審 → 重拼 `master_first` → Gate 1 → `--stage second --code X --force` → 重審 → 重拼 `master_second` → Gate 2 → `--stage upscale --code X --force` → 重審 → 重拼 `master_upscale` → Gate 3。
- 母版重新合成內容不同（即使分鏡沒變）→ SHA-256 不同 → 該 Gate 失效。

## 3.1 G／Z 系列首輪一采台詞審閱版（唔屬於三個人工 Gate；v1.5.0／R-remakeWorkflow v3.6.0／G 系列同）

G 技能（`G-剧情带货15秒技能`）與 Z 技能（`R-remakeWorkflow`）都已把**台詞審閱**由 `*-003` 移到 T 技能首輪一采之後。由 G（`<branch>\G-002\script.json`）或 Z（`<branch>\Z-003\script.json`）進來的 branch 且 `approval.status !== "approved"` 先走 **Step 1Z**；G 四步流程：`G-001` 梗概（A／B／C＋用戶 Gate）→ `G-002` script／storyboard／asset prompts → `G-003` 資產圖（用戶 Gate）→ `G-004` videoPrompts／h3Prompts／telaAssets；G 系列路徑換成 `G-002/script`、`G-002/storyboard`、`G-003/assets`、`G-004/telaAssets`，`z-check-*`／`z-dialogue-list.mjs` 換成 `G-剧情带货15秒技能\scripts\g-check-*`／`g-dialogue-list.mjs`（沒有 G-001 原片）：

1. `shotQueue.mjs --folder "<branch>" --stage first --auto`（整段一采，持續輪詢到完成）。
2. **唔做 T-008 審計**：`shotConcat.mjs --folder "<branch>" --stage first --segment all --skipAuditGate` → `master_first.mp4`（`--skipAuditGate` **唯一允許**嘅地方就係呢步）。
3. **同一回覆**發送：`FileBatchUpload` 上傳 `master_first.mp4` 取 URL → `<RichMediaCard>{"refs":["<URL>"]}</RichMediaCard>` ＋ `node skills\R-remakeWorkflow\scripts\z-dialogue-list.mjs "<branch>"` 輸出嘅逐鏡台詞表（原文貼對話）。
4. 用戶回覆修改 → 改 `Z-003/script.*`、`Z-004/storyboard.*`、`Z-005/videoPrompts.json`＋`telaAssets/prompts/<code>.txt`／`h3Prompts.*` → `z-check-script`／`z-check-storyboard`／`z-check-prompts` PASS → sync → `shotQueue.mjs --stage first --code <codes> --force` → `shotConcat.mjs --stage first --segment all --skipAuditGate` → 再發最新 MP4＋台詞表。循環到用戶明確回覆「通過」。
   - **G 系列（G 支援改劇本／分鏡）**：看片審台詞後用戶可要求改台詞，也可要求修改劇本／分鏡（加減鏡、改鏡長、改切點、改劇情）。按指示同步改 `G-002/script.json`／`storyboard.json`＋`G-004/videoPrompts.json`／`h3Prompts.*`／`telaAssets/segments.json`／`telaAssets/prompts/<code>.txt`（鏡數不限；每鏡重新按 17k+5 算 frames、按 R 式分鏡邊界平均分段每段 <60s 算 code 與 `segments[]`；同一 segment refs 共用）→ `g-check-script`／`g-check-storyboard`／`g-check-prompts` PASS（涉及資產／人聲 sampleLine 加跑 `g-check-assets`）→ `t0-sync` sync → 只重抽受影響鏡（鏡數／時長／分段變就按新 G-004 重建 `shotQueue` 分段計畫）→ `shotConcat --stage first --segment all --skipAuditGate` → 再發最新 MP4＋`g-dialogue-list.mjs` 台詞表。循環到用戶明確回覆「通過」。
5. 用戶「通過」後：寫 `Z-003/script.json.approval = { "status": "approved", "approvedAt": "<ISO>", "note": "…" }` → `z-check-script.mjs` PASS → sync → **回標準 T 流程**：Step 2 T-008 逐鏡審計 → Step 3 修 → Step 4 `shotConcat --stage first --segment all`（**唔加 `--skipAuditGate`**）→ **Gate 1**（照 §1／§4 發 MP4＋`gateReport.md`，等用戶當次「通過」→ `--approve first` → `gate.mjs record`）→ 二采 → Gate 2 → 超分 → Gate 3 → T-009。

- 台詞審閱版**唔可以**寫 `approvals.first`／`gateApprovals.gates.first`、**唔可以**進二采；佢只係 Gate 1 之前嘅審片步驟。
- `gate.mjs status` 會自動認得呢個狀態（G 或 Z）並提示「G／Z 系列首輪一采台詞審閱版 — 唔做 T-008 審計」。

## 4. Gate 發送模板

**最終回覆**（一次只發當前 Gate；Gate 訊息發完就停，等用戶回覆）：

```text
**Gate 1（一采）— 等你確認**

- 狀態：一采 7/7 鏡 PASS（S0=0、S1=0、S2=2 已處理）
- 母版：`E:\projects\...\T-007\master_first.mp4`｜392 幀｜16.3 秒｜4.2 MB
- 報告：T-008\gate\first\gateReport.md（逐鏡 verdict 與問題清單）、各鏡 auditReport.html

（MP4：）
<RichMediaCard>{"refs":["E:\\projects\\...\\T-007\\master_first.mp4"]}</RichMediaCard>

回覆「通過」後我才會執行 `shotQueue --approve first` 並進入二采；如要修改，直接講要改哪一鏡。
```

規則：

- **MP4 只透過 `<RichMediaCard>`**（`refs` 為母版絕對路徑；JSON 內 `\` 寫 `\\`；一個 tag 最多 6 個 refs，Gate 只放 1 個）。
- **報告用 `present_files` 工具**：至少 `gateReport.md`；可加 `T-008\shots\<code>\auditReport.html`（1–3 份代表）。
- 不要在同一回覆用 Markdown 連結或 `present_files` 重複交付 MP4。
- 若 `present_files` 不可用，才退而用 `[Gate 報告](computer:///<絕對路徑>)` 連結。
- 不可尚未收到明確「通過」就執行 `--approve`／`record`；「先做住」「應該可以」不算通過。

## 4.1 交付即停・對話續跑（v1.11.0；2026-12-25 用戶定，硬規則）

> 背景：豆包對話約有 2 小時時長上限，但 TELA 生成排隊／抽卡喺本機唔限時。所以流程改成「每支母版一通過就發、發完即停、等用戶喺對話回覆再開下一輪」；會話超時都唔會丟進度，因為狀態全部落盤。

### 4.1.1 四支必發母版

| 順序 | 母版 | 何時發 | `deliver --stage` | 發完之後 |
| --- | --- | --- | --- | --- |
| 1 | `T-007\master_first.mp4`（一采母版；G／Z 系列首輪台詞審閱版 Step 1Z 都係呢支） | 一采全鏡 PASS → `shotConcat --stage first --segment all` → sync → 寫報告 | `first`（Step 1Z 用 `review`） | 立即結束回覆，等用戶「通過」／修改／（Step 1Z）台詞意見 |
| 2 | `T-007\master_second.mp4`（二采母版） | 二采全鏡 PASS → `shotConcat --stage second --segment all` → sync → 寫報告 | `second` | 立即結束回覆，等用戶「通過」 |
| 3 | `T-007\master_upscale.mp4`（超分母版） | 超分全鏡 PASS → `shotConcat --stage upscale --segment all` → sync → 寫報告 | `upscale` | 立即結束回覆，等用戶「通過」 |
| 4 | `T-009\final_master.mp4`（完整成片） | T-009 後期完成（配樂／混音／母帶）→ sync → 寫 `bgmCoverReport.md` | `final` | 立即結束回覆，等用戶回覆（修改／通過） |

### 4.1.2 每次發送固定四件事（同一回覆、按次序；MP4 同報告必須一齊發，唔可以只發 MP4）

1. `FileBatchUpload` 上傳母版檔案 → 取得可喺移動端播放嘅 URL。
2. 最終回覆放 `<RichMediaCard>{"refs":["<URL>"]}</RichMediaCard>`（只放媒體；唔可以 Markdown 連結／`present_files` 重複交付同一支 MP4）。
3. **報告文件用 `present_files` 發**：Gate 階段必發 `T-008\gate\<stage>\gateReport.md` ＋代表 `T-008\shots\<code>\auditReport.html`（1–3 份）；Step 1Z 發逐鏡台詞表；完整成片發 `T-009\bgmCoverReport.md`＋`coverSheet.jpg`／主封面＋文案／Hashtag。
4. **對話正文寫「交付摘要」**（手機直接睇到，唔使開檔都知發生咩事）：Gate 名／階段、N/N 鏡 PASS、逐鏡 verdict、發現與已修復問題（S0/S1/S2、重抽次數與原因）、遺留問題／限制如實寫（未跑 ASR／未做 OCR 等）、母版規格（檔名／幀數／秒數／MB／sha256 前 8 位）、下一步。
5. 跑 `node skills\T-telaPipeline\scripts\gate.mjs deliver --folder "<branch>" --stage <first|second|upscale|final|review> --url "<URL>" --reports "<gateReport.md>|<auditReport.html>…"` → 寫入 `T-007\deliveryState.json`（母版＋**報告檔清單**＋sha256＋時間）。省略 `--reports` 時自動用預設 `T-008\gate\<stage>\gateReport.md`／`T-009\bgmCoverReport.md`；報告檔缺失只會 ⚠ 警告並記入 `reportsMissing`（唔硬性卡死檔名），但回覆正文照樣要寫齊交付摘要——重點係用戶收到完整回覆，唔係形式主義。

### 4.1.2.1 兩小時內（同一對話）＝主路徑；定時任務＝延長機制

- **預設**：生成喺兩小時內完成 → 每一階段通過，就喺**同一對話嘅回覆**發 MP4＋報告（上面四件事）→ 發完即停 → 用戶喺同一對話回覆「通過」／修改 → 下一輪 `gate.mjs status` 續跑。**同一對話內完成嘅正式任務一樣要發報告，唔係只發 MP4。**
- **延長**：只有預期／已經超過豆包約 2 小時對話上限（排隊／生成仲未完成）時，才用**本地定時任務**（`runtime_type=2`）接手繼續盯 TELA 隊列；**完成後回覆要同「時限內完成」嘅正常回覆一模一樣**——母版（`RichMediaCard`）＋報告（`present_files`）＋正文交付摘要＋`gate.mjs deliver`，講清楚已發邊支母版、發生咩事、等用戶回覆咩。唔可以只報「已完成」、只貼路徑或只發 MP4 冇交代。定時任務係 fallback 延長機制，唔會取代同一對話內嘅正常交付。

### 4.1.3 發完即停（硬性）

- 發送＋`deliver` 之後**立即結束該回覆**：唔可以喺同一回覆／同一輪繼續輪詢下一階段、唔可以跟住做二采／超分／T-009、唔可以自己 `--approve`／`record`、唔可以自行宣稱「通過」。
- 回覆文字要寫明：已發送邊支母版（檔名／幀數／秒數／MB／sha256 前 16 位）、等用戶回覆「通過」或修改意見、回覆之後嘅下一步（例：Gate 1 → 二采）。
- 一輪只交付一支階段母版（用戶回覆驅動下一輪）。

### 4.1.4 對話續跑（新一輪第一件事）

- 用戶喺對話回覆（「通過」／修改意見／「繼續」）之後，**第一件事**跑 `node skills\T-telaPipeline\scripts\gate.mjs status --folder "<branch>"`，用磁盤狀態接續：
  - `shotQueue.json`：逐鏡 done／審計 PASS
  - `deliveryState.json`：邊支母版已交付（`deliveredAt`／`sha256`）、等緊用戶回覆；sha 唔同＝舊交付失效要重發
  - `gateApprovals.json`／`approvals.*`：已記錄確認
  - `T-009\final_master.mp4`：完整成片是否存在／已交付
- **唔可以靠聊天記憶**（豆包會話可能已超時或係新會話）；唔可以重做已完成階段；`status` 的「下一步建議」已包含「已交付並等用戶回覆」分支，照住行。
- 生成／審計輪詢途中會話到 2 小時上限而中斷：TELA 本機隊列照跑；用戶下次回覆時由 `gate.mjs status` 接返，唔使重抽。

### 4.1.5 過期交付

- 母版重新合成／問題鏡重抽令母版內容一變（SHA-256 不同）→ `deliveryState.json` 舊交付即失效（`gate.mjs status` 顯示「舊交付已失效」）；必須重新 `FileBatchUpload` → `<RichMediaCard>` → 重新 `gate.mjs deliver`，先算已交付。舊交付未重發不得當已交付、不得進下一階段（`verify` 亦會 FAIL）。

## 5. `gateReport.md` 模板

路徑：`<branch>\T-008\gate\<first|second|upscale>\gateReport.md`（每個 Gate 一份）

```markdown
# Gate <N>｜<一采|二采|超分> 母版報告

- 分支目錄：<branch>
- 生成時間：<iso>
- 母版：T-007\master_<stage>.mp4｜<幀數> 幀｜<秒數> 秒｜<MB> MB｜SHA-256 <前 16 位>…
- 分鏡數：N｜done N/N｜審計 PASS N/N

## 逐鏡結果

| 鏡 | 檔案 | verdict | 主要問題（已修復） | 備註 |
| --- | --- | --- | --- | --- |
| A1 | A1.mp4 | PASS | — | 放大核對 2 處 |
| A2 | A2.mp4 | PASS | 曾 FAIL：台詞重複（已重抽 1 次） | … |

## 問題統計

- S0=0｜S1=0｜S2=…｜S3=…
- 矩陣：3 級=0｜2 級=…（具名批准：…）｜1 級=…（有意變化：…）｜finalVerdict=PASS／CONDITIONAL PASS
- 本階段重抽次數：N（鏡號與原因；Retake 五判結果）
- 時域去拖影修復：無／鏡號

## 跨鏡錨點矩陣

- 錨點表：anchorSet／characterLock／sceneLock／視覺聖經（版本）
- 允許變化：編號＋T-002／T-003 依據＋批准
- 八維矩陣摘要（每格 0–3 級；詳見 auditReport.html 跨鏡矩陣）
- L1–L4 修復路由與遺留 2 級批准
- 真人／AI 混合光照檢查：N/A 或 PASS（8 項）
- 同矩陣回歸：round N｜before→after｜3 級清零｜finalVerdict

## 覆蓋率與限制

- 已看聯繫表 N/N 張、影格 N/N 幀、產品放大核對 N 處
- 未執行項目（如 OCR／ASR）與原因

## 邊界圖

- T-008\shots\boundaries\<stage>\（N 張）

## 待用戶決定

回覆「通過」＝執行 <approve 指令> 並進入 <下一階段>；回覆修改意見＝重抽指定鏡後重新出報告。
```

## 6. 常見錯誤

- 用 `--skipAuditGate` 繞過審計 Gate → **禁止**（**唯一例外**：Z 系列首輪一采台詞審閱版 Step 1Z，未經 T-008 審計只作台詞／畫面審閱，不得據此 `--approve first` 或跳過 Gate 1；Gate 1／2／3 一律要 `shotConcat` 唔加 `--skipAuditGate`）。
- 未 `shotConcat … --segment all` 就直接 `--approve` → 會因母版不存在或舊於最新分鏡被拒。
- 重抽問題鏡後忘記重新 `shotConcat`、重新發 Gate → 舊確認自動作廢，`verify` 會 FAIL。
- Gate 3 只做 `gate.mjs record` 但沒有重新 `verify` → 必須 verify OK 才進 T-009。
- 用先前對話的概括授權（例如「之後直通」）代替當次 Gate → **禁止**，每個 Gate 都要當次明確回覆。
- Gate 回覆只貼連結冇 `<RichMediaCard>` → 用戶在移動端看不到片。
- 發完母版冇跑 `gate.mjs deliver --stage …` → 下次 `gate.mjs status` 唔知已交付，會重複發送或誤以為未發；亦唔可以口頭當已記錄。
- 發完母版仲喺同一輪繼續輪詢／做二采／超分／T-009 → 違反「交付即停」；用戶未回覆前不得繼續。
- 舊會話超時後憑記憶繼續、唔跑 `gate.mjs status` → 可能重做已完成階段或漏發母版；一律以磁盤狀態為準。

> 【場景資產圖 16:9＋自動生成＋審計閘門鐵律（2026-12-26 用戶定；T 技能、R 技能、Z 技能全部適用）】1) 所有場景圖（場景資產圖：施工圖、wide 主視角、每張反打圖）一律 16:9 橫式（2048×1152）生成，不得用 9:16 直式裁切圖當場景錨圖；9:16 影片鏡頭生成時，16:9 錨圖只作 <Picture N> 參考（不加 --firstFrame）。2) 場景圖由管線自動生成：T-004／Z-004 依「施工圖（室內＝微縮模型圖／戶外＝鳥瞰俯視圖）→ wide 主視角 → 反打圖」同源 image-to-image 自動產出，不必等用戶手動出圖。3) 場景圖生成後必須進行審計：逐張寫入 sceneAssetAudit.json（T 系列：<branch>/T-006/telaAssets/sceneAssetAudit.json；Z 系列：<branch>/Z-004/sceneAssetAudit.json），逐項核 16:9、純空景無人物、牆面幾何（反打圖必須畫出兩面牆的豎直牆角線；窗等側牆構件只嵌在所屬側牆上、斜向透視，絕不與床頭牆／主牆共面）、家具位置（床頭櫃貼床頭不漂到床尾）、壁燈亮、牆插空、道具齊、180° 對應；全部 PASS 才可寫入 refs 並進 T-005／T-007／Z-005；任何 FAIL → 自動重生該圖再審。4) 審計硬閘：node skills/videoSkills/t4-assetExtraction/scripts/sceneAssetAuditCheck.mjs --folder <branch>（exit 0 才可入 refs／進下一階段）。
