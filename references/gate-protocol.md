# Gate 協議（T-telaPipeline）

三個人工 Gate 都必須：**該階段全部鏡 PASS → 合成母版 → 同步 Projects → 發 MP4＋報告 → 等用戶當次明確回覆「通過」→ 記錄確認 → 才進下一階段**。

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
node skills\T-telaPipeline\scripts\gate.mjs status --folder "<branch>"          # 進度／確認狀態／下一步建議（唯讀）
node skills\T-telaPipeline\scripts\gate.mjs record --folder "<branch>" --gate first|second|upscale --note "<用戶原文>"
node skills\T-telaPipeline\scripts\gate.mjs verify --folder "<branch>" --gate first|second|upscale|all
node skills\T-telaPipeline\scripts\gate.mjs revoke --folder "<branch>" --gate upscale
```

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

## 3.1 Z 系列首輪一采台詞審閱版（唔屬於三個人工 Gate；v1.5.0／R-remakeWorkflow v3.6.0）

Z 技能已把**台詞審閱**由 `Z-003` 移到 T 技能首輪一采之後。由 Z 進來的 branch（`<branch>\Z-003\script.json` 存在且 `approval.status !== "approved"`）先走 **Step 1Z**：

1. `shotQueue.mjs --folder "<branch>" --stage first --auto`（整段一采，持續輪詢到完成）。
2. **唔做 T-008 審計**：`shotConcat.mjs --folder "<branch>" --stage first --segment all --skipAuditGate` → `master_first.mp4`（`--skipAuditGate` **唯一允許**嘅地方就係呢步）。
3. **同一回覆**發送：`FileBatchUpload` 上傳 `master_first.mp4` 取 URL → `<RichMediaCard>{"refs":["<URL>"]}</RichMediaCard>` ＋ `node skills\R-remakeWorkflow\scripts\z-dialogue-list.mjs "<branch>"` 輸出嘅逐鏡台詞表（原文貼對話）。
4. 用戶回覆修改 → 改 `Z-003/script.*`、`Z-004/storyboard.*`、`Z-005/videoPrompts.json`＋`telaAssets/prompts/<code>.txt`／`h3Prompts.*` → `z-check-script`／`z-check-storyboard`／`z-check-prompts` PASS → sync → `shotQueue.mjs --stage first --code <codes> --force` → `shotConcat.mjs --stage first --segment all --skipAuditGate` → 再發最新 MP4＋台詞表。循環到用戶明確回覆「通過」。
5. 用戶「通過」後：寫 `Z-003/script.json.approval = { "status": "approved", "approvedAt": "<ISO>", "note": "…" }` → `z-check-script.mjs` PASS → sync → **回標準 T 流程**：Step 2 T-008 逐鏡審計 → Step 3 修 → Step 4 `shotConcat --stage first --segment all`（**唔加 `--skipAuditGate`**）→ **Gate 1**（照 §1／§4 發 MP4＋`gateReport.md`，等用戶當次「通過」→ `--approve first` → `gate.mjs record`）→ 二采 → Gate 2 → 超分 → Gate 3 → T-009。

- 台詞審閱版**唔可以**寫 `approvals.first`／`gateApprovals.gates.first`、**唔可以**進二采；佢只係 Gate 1 之前嘅審片步驟。
- `gate.mjs status` 會自動認得呢個狀態並提示「Z 系列首輪一采台詞審閱版 — 唔做 T-008 審計」。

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
- 本階段重抽次數：N（鏡號與原因）
- 時域去拖影修復：無／鏡號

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