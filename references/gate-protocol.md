# Gate 協議（T-telaPipeline v2.9.1｜2027-01-01 用戶新流程）

> **2027-01-01 用戶鐵律（原話）**：「流程剧本审计版和一采需要我发送通过才进行的……我需要把二采和超分改为自动进行下一步，即二采完成后不需要等我通过，直接如果审计全 pass 的情况下直接进行超分，超分也是全审计全 pass 的情况下直接进行下一步，进行 BGM 文案封面等处理，然后最后发送超分和带 BGM 的有审计号，副本封面等让我查看就可以了。然后我说通过交付或成片等，你就把完成的冇镜号版本发给我。」

新流程一句講完：**只有三個停等點要等用戶回覆——① G 系列 Step 1Z 劇本審計版（等「通過」）② Gate 1 一采（等「通過」）③ 最終預覽交付（等「通過／交付／成片」）。二采、超分＝自動關卡（全鏡 T-008 PASS＋重拼母版即自動接落去，唔發用戶、唔停）；T-009 後期全自動（BGM 由代理自己揀，唔停 BGM 試聽 Gate）做到最終預覽；用戶講「通過／交付／成片」→ `gate.mjs accept` → 發乾淨冇鏡號 `T-009\final_master.mp4`。**

---

## 1. 確認／狀態的權威記錄

| 節點 | 類型 | 權威記錄檔案 | 欄位 | 寫入者 |
| --- | --- | --- | --- | --- |
| G Step 1Z 劇本審計版 | 人工停等 | `<branch>\G-002\script.json` → `approval` | `status:"approved"`、`approvedAt`、`note` | 主代理（用戶「通過」後） |
| **Gate 1 一采** | **人工 Gate（等「通過」）** | `<branch>\T-007\shotQueue.json` → `approvals.first` | `approvedAt`、`note`、`masterFile`、`masterFrames`、`totalFrames`、`masterSha256`、`shotDigest`、`shotStates[]` | `shotQueue.mjs --approve first --note "…"` |
| Gate 1 鏡像 | — | `<branch>\T-007\gateApprovals.json` → `gates.first` | 同上＋`recordedAt`、`source` | `gate.mjs record --gate first --note "…"` |
| 二采 | **自動關卡（免確認）** | `<branch>\T-007\shotQueue.json` → `stages.second`＋逐鏡審計 `T-008\shots\<code>_second` | 全部鏡 `done`＋T-008 `verdict=PASS`＋`T-007\master_second.mp4` 存在 | `shotQueue`／`shotConcat`（**冇 approvals.second**） |
| 超分 | **自動關卡（免確認）** | `<branch>\T-007\shotQueue.json` → `stages.upscale`＋`T-008\shots\<code>_upscale` | 全部鏡 `done`＋T-008 `verdict=PASS`＋`T-007\master_upscale.mp4` 存在 | `shotQueue`／`shotConcat`（**冇 gates.upscale**） |
| 交付記錄 | — | `<branch>\T-007\deliveryState.json` → `deliveries.<stage>` | `file`／`bytes`／`frames`／`durationSec`／`sha256`／`url`／`deliveredAt`／`awaiting`／`displayFile`／`displaySha256`／`reports[]`；`final` 另有 `userApproved:{at,note}`、`awaiting:"user-approved"` | `gate.mjs deliver --stage …`；`gate.mjs accept --note "…"` |

- `gate.mjs record` **只接受 `--gate first`**；`--gate second|upscale` 會直接 FAIL 並提示「2027-01-01 新流程已改自動關卡，用 `gate.mjs verify --gate <stage>` 核對」。
- `shotQueue.mjs --approve second` 仍保留舊相容，但新流程唔會用（`second` 會 log 提示已改自動關卡）。
- 舊項目若已有 `approvals.second`／`gates.upscale`：只當 legacy 讀，唔刪、唔再依賴。

### `gateApprovals.json` schema（例：Gate 1）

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
    }
  }
}
```

（`gates.second`／`gates.upscale` 只有舊項目才有，新流程唔會再寫。）

### `deliveryState.json` schema（例：最終預覽 deliver + accept）

```json
{
  "version": 1,
  "branchDir": "E:\\projects\\…\\<branch>",
  "deliveries": {
    "first": { "stage": "first", "file": "…\\T-007\\master_first.mp4", "sha256": "…", "frames": 392, "deliveredAt": "…", "awaiting": "user-reply", "displayFile": "…\\T-007\\delivery\\master_first_labeled.mp4", "displaySha256": "…", "reports": ["…\\T-008\\gate\\first\\gateReport.md"] },
    "upscale": { "stage": "upscale", "file": "…\\T-007\\master_upscale.mp4", "sha256": "…", "deliveredAt": "…", "displayFile": "…\\T-007\\delivery\\master_upscale_labeled.mp4", "displaySha256": "…", "reports": ["…\\T-008\\gate\\upscale\\gateReport.md"] },
    "final": { "stage": "final", "file": "…\\T-009\\final_master.mp4", "sha256": "…", "deliveredAt": "…", "awaiting": "user-reply", "displayFile": "…\\T-009\\final_master_labeled.mp4", "displaySha256": "…", "reports": ["…\\T-009\\bgmCoverReport.md", "…\\coverSheet.jpg"],
      "userApproved": { "at": "2027-01-01T…Z", "note": "通過" }, "awaiting": "user-approved" }
  }
}
```

---

## 2. gate.mjs 指令（cwd = `D:\Los-TELA-WebUI-Windows`）

```powershell
node skills\T-telaPipeline\scripts\gate.mjs status  --folder "<branch>"                          # 進度／各節點狀態／交付狀態／下一步建議（唯讀）
node skills\T-telaPipeline\scripts\gate.mjs record  --folder "<branch>" --gate first --note "<用戶原文>"
node skills\T-telaPipeline\scripts\gate.mjs verify  --folder "<branch>" --gate first|second|upscale|all
node skills\T-telaPipeline\scripts\gate.mjs revoke  --folder "<branch>" --gate first
node skills\T-telaPipeline\scripts\gate.mjs deliver --folder "<branch>" --stage first|upscale|final|review --url "<FileBatchUpload URL>" [--reports "<a|b|…>"] [--note "…"]
node skills\T-telaPipeline\scripts\gate.mjs accept  --folder "<branch>" --note "<用戶原文>"
```

（`--stage second` 仍存在只為舊項目相容；新流程唔用。）

- `deliver`：把「該交付副本已用 `<RichMediaCard>` 發給用戶、等用戶回覆」寫入 `<branch>\T-007\deliveryState.json`，記母版 `file`／`bytes`／`frames`／`sha256`／`url`／`deliveredAt`／`awaiting:"user-reply"`，另記帶鏡號副本 `displayFile`／`displaySha256`／`displayMeta` 同 `reports`。對應：`first`→`T-007\master_first.mp4`（副本 `T-007\delivery\master_first_labeled.mp4`）；`review`→同 `master_first`（Step 1Z 台詞審閱版）；`upscale`→`T-007\master_upscale.mp4`（副本 `T-007\delivery\master_upscale_labeled.mp4`）；`final`→`T-009\final_master.mp4`（副本 `T-009\final_master_labeled.mp4`）。`deliver` 會自動經 `shotLabelPreview.mjs` 生成／核對帶鏡號副本（sidecar `sourceSha256`＝母版 sha、`outputSha256`＝副本 sha）。母版一變或副本缺失／對不上母版 → 舊交付自動作廢，`status` 顯示「舊交付已失效，要重新發送」。
- `record`：只接受 `--gate first`；必須帶非空 `--note`；先驗 `approvals.first` 有效（`checkoutApproval(state,'first')`），才寫 `gateApprovals.json.gates.first`。
- `verify`：見 §3。`first` 係人工確認核對；`second`／`upscale` 係**自動關卡核對**（唔需要任何確認紀錄）。
- `revoke`：只刪 `gateApprovals.json` 的 `gates.first`（`--gate` 必須是 `first`）；`approvals.first` 的撤銷由 `shotQueue.mjs` 自身處理。
- `accept`（**新**）：用戶喺最終預覽明確講「通過／交付／成片」後跑；必須帶 `--note "<用戶原文>"`；核 `deliveryState.json.deliveries.final` 存在＋`T-009\final_master.mp4` 存在＋sha256 等於 `deliveries.final.sha256`（否則 FAIL「最終預覽已失效，要重新交付」）；寫 `deliveries.final.userApproved = { at, note }`、`awaiting = "user-approved"`；然後主代理 copy `final_master.mp4` 到當前對話 `project_directory` 用「本機路徑＋env_id」`<RichMediaCard>` 發俾用戶。

---

## 3. 驗證與失效規則

`gate.mjs verify` 檢查：

| 節點 | 類型 | 檢查 |
| --- | --- | --- |
| `first` | 人工 Gate | `approvals.first` 存在；`master_first.mp4` 存在；`masterSha256`＝現時檔案 SHA-256；`shotDigest`＝現時 `stageStateDigest(state,'first')`（分鏡檔案／job／finishedAt 一致）；`shotStates` 一致 |
| `second` | **自動關卡** | 全部二采鏡 `done`；全部二采鏡 T-008 審計 PASS（`total>0 && done==total && pass==total`）；`master_second.mp4` 存在；母版 mtime 唔早於最新二采鏡 mtime（+3 秒容差）→ 回 `{ok:true, auto:true, masterFile, masterFrames}` |
| `upscale` | **自動關卡** | 同上，對超分鏡／`master_upscale.mp4`（**唔再要求 `approvals.second`／`gates.upscale`**） |

`gate.mjs status` 會顯示：`Gate 1 確認（人工 Gate）…驗證：OK／失效`；`自動關卡（免人工確認）：✅ 通過（全鏡 T-008 PASS＋母版已合成）／未通過（<reason>）`。`gate.mjs verify` exit 1 ＝ 未通過（要重拼母版或重做未 PASS 鏡）。

失效情境（**單鏡 lineage：單鏡重抽只清該鏡自己的下游，不清空全片下游**）：

- 一采**單鏡**重抽（`--stage first --code X --force`，含時域修復）→ 只清該鏡自己的二采／超分（其他鏡已通過的二采／超分保留、不歸檔）；撤銷一采確認 → 重拼 `master_first` → **重新 Gate 1**（發帶鏡號副本＋報告，等用戶「通過」→ `--approve first` → `record --gate first`）→ 通過後自動：只重做該鏡二采 → 複審 → `shotConcat --stage second --segment all` → 只重做該鏡超分 → 複審 → `shotConcat --stage upscale --segment all` → 自動 T-009 → 最終預覽。
- 二采**單鏡**重抽（`--stage second --code X --force`）→ 只清該鏡自己的超分（其他鏡超分保留）；重審 → 重拼 `master_second` → **自動**只重做該鏡超分 → 重審 → 重拼 `master_upscale` → 自動 T-009 → 最終預覽（**唔使等用戶**）。
- **整段**一采重跑或**整段**二采重跑 → 清空全片下游（整段一采：全片二采＋超分；整段二采：全片超分）；整段一采重跑一樣要重新過 Gate 1（等「通過」）。
- 超分問題鏡重抽（`--stage upscale --code X --force`）→ 只替換該鏡；重審至 PASS → `shotConcat --stage upscale --segment all` → 自動重做 T-009 → 最終預覽。
- 超分階段發現問題要回一采：`--stage first --code X --force`（只清該鏡二采／超分，其他鏡保留）→ 重審 → 重拼 `master_first` → **Gate 1（等「通過」）** → 自動：`--stage second --code X --force` → 重審 → 重拼 `master_second` → `--stage upscale --code X --force` → 重審 → 重拼 `master_upscale` → T-009 → 最終預覽。
- 母版重新合成內容不同（即使分鏡沒變）→ SHA-256 不同 → 舊交付失效；`verify --gate second|upscale` 用 mtime／全 PASS 判，唔合格即 `未通過`。
- `shotQueue.json` 內 `stageAutoReady(stage)`：`second` 要 `approvalGate('first').ok`＋`allItemsStagePassed('first')`；`upscale` 只要 `allItemsStagePassed('second')`。`autoRetry.mjs` 的 `stageGateReason` 同口徑。

### 3.1 G 系列首輪一采台詞審閱版（人工停等點之一；唔屬於 Gate 1；只有 G 系列）

**只有 G 技能（`G-剧本生成技能`）** 把台詞審閱移到 T 技能首輪一采之後：由 G（`<branch>\G-002\script.json`）進來的 branch 且 `approval.status !== "approved"` 先走 **Step 1Z**。**R 技能不設劇本／台詞審閱版**：R 系列首輪一采完成後直接 Step 2 T-008 逐鏡審計，全 PASS → `shotConcat --stage first --segment all` → Gate 1（發帶鏡號副本）。`gate.mjs status` 只會對 G branch（有 `G-002/script.json` 且未 approved）提示 Step 1Z。

1. `shotQueue.mjs --folder "<branch>" --stage first --auto`（提交至 TELA 隊列並確認 queued／running＋已登記 continueWatch 後即可結束該輪；生成完 continueWatch 會發「继续」再合成，不用一直輪詢等待）。
2. **唔做 T-008 審計**：`shotConcat.mjs --folder "<branch>" --stage first --segment all --skipAuditGate` → `master_first.mp4`＋自動生成帶鏡號副本 `T-007\delivery\master_first_labeled.mp4`（`--skipAuditGate` **唯一允許**嘅地方就係呢步）。
3. **同一回覆**發送：`FileBatchUpload` 上傳**帶鏡號副本** `T-007\delivery\master_first_labeled.mp4` 取 URL → `<RichMediaCard>{"refs":["<URL>"]}</RichMediaCard>` ＋ `g-dialogue-list.mjs "<branch>"` 輸出嘅逐鏡台詞表（原文貼對話）＋ 台詞表檔用 `present_files` 發。標題寫「劇本審計版（第 N 版）」。→ `gate.mjs deliver --stage review --url "<URL>"`。**發完即停。**
4. 用戶回覆修改 → 改 `G-002/script.*`／`storyboard.*`／`G-004/videoPrompts.json`／`h3Prompts.*`／`telaAssets/prompts/<code>.txt` → `g-check-script`／`g-check-storyboard`／`g-check-prompts` PASS → sync → `shotQueue.mjs --stage first --code <codes> --force` → `shotConcat.mjs --stage first --segment all --skipAuditGate` → 再發最新帶鏡號副本＋台詞表＋`deliver --stage review`。循環到用戶明確回覆「通過」。
5. 用戶「通過」後：寫 `G-002/script.json.approval = { "status": "approved", "approvedAt": "<ISO>", "note": "…" }` → `g-check-script.mjs` PASS → sync → **回標準 T 流程**：Step 2 T-008 逐鏡審計 → Step 3 修 → Step 4 `shotConcat --stage first --segment all`（**唔加 `--skipAuditGate`**）→ **Gate 1**（發帶鏡號副本 `master_first_labeled.mp4`＋`gateReport.md`，等用戶當次「通過」→ `--approve first` → `gate.mjs record --gate first`）→ 二采（自動）→ 超分（自動）→ T-009（自動）→ 最終預覽。

- 台詞審閱版**唔可以**寫 `approvals.first`／`gateApprovals.gates.first`、**唔可以**進二采；佢只係 Gate 1 之前嘅審片步驟。

---

## 4. 發送模板

### 4.1 Gate 1 一采（人工・等「通過」）

```text
**Gate 1（一采）— 等你確認**

- 狀態：一采 7/7 鏡 PASS（S0=0、S1=0、S2=2 已處理）
- 帶鏡號副本：`…\T-007\delivery\master_first_labeled.mp4`｜392 幀｜16.3 秒｜4.2 MB（畫面左上角已標鏡號）
- 報告：T-008\gate\first\gateReport.md（逐鏡 verdict 與問題清單）、各鏡 auditReport.html

<RichMediaCard>{"refs":["<FileBatchUpload URL>"]}</RichMediaCard>

回覆「通過」後我才會執行 `shotQueue --approve first` → `gate.mjs record --gate first`，之後二采 → 超分 → T-009 全程自動做到最終預覽（唔使你再逐個階段批）；如要修改，直接講要改哪一鏡。
```

### 4.2 最終預覽交付（人工・等「通過／交付／成片」；一次過發）

```text
**最終預覽｜超分（帶鏡號）＋帶 BGM 成片（帶鏡號）＋封面＋報告**

- 超分帶鏡號副本：`…\T-007\delivery\master_upscale_labeled.mp4`｜N 幀｜X 秒｜Y MB
- 帶 BGM 帶鏡號副本：`…\T-009\final_master_labeled.mp4`｜N 幀｜X 秒｜Y MB
- 逐鏡審計：超分 N/N PASS；一采／二采 N/N PASS
- BGM：代理自選 B#（理由一句）｜混音／母帶前後：LUFS -x → -14、TP ≤ -1 dBTP
- 封面：6 張（`coverSheet.jpg`）｜文案＋5 Hashtag 見下

<RichMediaCard>{"refs":["<超分帶鏡號副本 URL>","<帶 BGM 帶鏡號副本 URL>"]}</RichMediaCard>

**繁體版**
```text
<標題>

<正文>

#t1 #t2 #t3 #品牌 #品牌品類
```

**簡體版**
```text
<標題>

<正文>

#t1 #t2 #t3 #品牌 #品牌品類
```

睇完回覆「通過」／「交付」／「成片」→ 我發乾淨冇鏡號嘅最終母版 `T-009\final_master.mp4` 畀你；要改（畫面／BGM／封面／文案）直接講。
```

（`present_files` 同時發：`T-008\gate\upscale\gateReport.md`、代表 `auditReport.html`、`T-009\bgmCoverReport.md`、`coverSheet.jpg`／主封面、`caption.md`、`hashtags.json`。）

規則：

- **MP4 只透過 `<RichMediaCard>`**（`refs` 為**帶鏡號副本**；JSON 內 `\` 寫 `\\`；一個 tag 最多 6 個 refs；最終預覽同一個 tag 放兩支副本；Gate 1／Step 1Z 放 1 個）。
- **報告用 `present_files` 工具**：Gate 1 至少 `gateReport.md`（＋1–3 份 `auditReport.html`）；Step 1Z 逐鏡台詞表；最終預覽＝`upscale\gateReport.md`＋`bgmCoverReport.md`＋`coverSheet.jpg`／主封面＋`caption.md`／`hashtags.json`。
- 不要在同一回覆用 Markdown 連結或 `present_files` 重複交付 MP4。若 `present_files` 不可用，才退而用 `[報告](computer:///<絕對路徑>)`。
- 不可尚未收到明確「通過」就執行 `--approve first`／`record`／`accept`；「先做住」「應該可以」不算通過。

---

## 4.3 交付節點一覽（新流程：五個節點、三個停等）

| # | 節點 | 類型 | 觸發 | 交付內容 | 之後 |
| --- | --- | --- | --- | --- | --- |
| 1 | G Step 1Z 劇本審計版 | **人工・等「通過」** | 首輪一采全鏡 done → `shotConcat --stage first --segment all --skipAuditGate` | 帶鏡號副本 `master_first_labeled.mp4`＋逐鏡台詞表 → `deliver --stage review` | 「通過」→ 寫 `script.json.approval` → T-008 → Gate 1 |
| 2 | **Gate 1 一采** | **人工・等「通過」** | 一采全鏡 PASS → `shotConcat --stage first --segment all` | 帶鏡號副本 `master_first_labeled.mp4`＋`T-008\gate\first\gateReport.md` → `deliver --stage first` | 「通過」→ `--approve first` → `record --gate first` → 自動入二采 |
| 3 | 二采 | **自動・唔停・唔發用戶** | Gate 1 通過 → `shotQueue --stage second --auto` → 全鏡 T-008 PASS → `shotConcat --stage second --segment all` | 唔發用戶；`master_second_labeled.mp4` 只留檔 | 同一輪自動 `shotQueue --stage upscale --auto` |
| 4 | 超分 | **自動・唔停・唔單獨發** | 二采全 PASS → `shotQueue --stage upscale --auto` → 全鏡 T-008 PASS → `shotConcat --stage upscale --segment all` | 唔單獨發；副本留到最終預覽 | 同一輪自動 T-009（BGM／文案／封面） |
| 5 | **最終預覽交付** | **人工・等「通過／交付／成片」** | T-009 完成（`final_master.mp4`＋`bgmCoverReport.md`＋封面＋文案） | 同一 tag 兩支帶鏡號副本：`master_upscale_labeled.mp4`＋`final_master_labeled.mp4`；`upscale\gateReport.md`＋`bgmCoverReport.md`＋封面＋`caption.md`／`hashtags.json`；正文貼繁簡文案＋Hashtag＋交付摘要；`deliver --stage upscale`＋`deliver --stage final` | 「通過／交付／成片」→ `gate.mjs accept --note` → 發乾淨冇鏡號 `T-009\final_master.mp4`（本機路徑＋env_id） |

### 4.3.1 交付即停（只限三個停等點）

- **Step 1Z**、**Gate 1**、**最終預覽**：發送＋`deliver` 之後**立即結束該回覆**；唔可以喺同一回覆／同一輪繼續做二采／超分／T-009，唔可以自己 `--approve first`／`record`／`accept`，唔可以自行宣稱「通過」。
- **二采、超分、T-009 唔係停等點**：全鏡 T-008 PASS ＋ `shotConcat` 之後**同一輪直接做下一階段**，唔准停喺度等用戶，唔准 `--approve second`／`record --gate second|upscale`／`deliver --stage second`。T-009 亦唔停 BGM 試聽 Gate：代理自己調研、自己揀 B#（needsFallback 自己揀 L*／R*）、`--stage approve --choice <B#> --userReply "<代理決定（2027-01-01 新流程：用戶要求超分後全自動，唔停試聽）>"`。
- 回覆文字要寫明：已發送邊支（超分副本／帶 BGM 副本）、幀數／秒數／MB、等用戶回覆咩（Gate 1：「通過」或修改意見；最終預覽：「通過／交付／成片」或修改意見）、回覆之後嘅下一步。
- 定時任務（`TELA-AutoFinish`／`continueWatch`）接力時嘅要求不變：都要發齊「副本＋報告＋交付摘要＋`deliver`」，唔可以只報「已完成」。`continueWatch` 見到最終預覽已交付（`deliveryState.json.deliveries.final.sha256`＝現時 `final_master.mp4` sha）就唔再發「继续」。

### 4.3.2 對話續跑（新一輪第一件事）

- 用戶回覆之後，**第一件事**跑 `node skills\T-telaPipeline\scripts\gate.mjs status --folder "<branch>"`，用磁盤狀態接續：
  - `shotQueue.json`：逐鏡 done／審計 PASS／`approvals.first`
  - `deliveryState.json`：邊個節點已交付（`deliveredAt`／`sha256`）／等緊用戶回覆／`final.userApproved`
  - `gateApprovals.json`：`gates.first`
  - `T-009\final_master.mp4`：最終母版是否存在／已交付
- **唔可以靠聊天記憶**（豆包會話可能已超時或係新會話）；唔可以重做已完成階段；`status` 的「下一步建議」已按新流程列出下一個停等點／下一個自動階段，照住行。
- 用戶講「通過」時要分清係邊個停等點：Step 1Z → 寫 `approval.status="approved"`；Gate 1 → `shotQueue --approve first` ＋ `gate.mjs record --gate first`；最終預覽 → `gate.mjs accept --note "<原文>"` → copy `final_master.mp4` 到 `project_directory` → `<RichMediaCard>`（本機路徑＋env_id）發乾淨母版（**唔係 labeled 副本；唔用 aka.doubaocdn.com URL**）。

### 4.3.3 過期交付

- 母版重新合成／問題鏡重抽令母版內容一變（SHA-256 不同）→ `deliveryState.json` 舊交付即失效（`gate.mjs status` 顯示「舊交付已失效」）；必須重新 `FileBatchUpload` → `<RichMediaCard>` → 重新 `gate.mjs deliver`，先算已交付。最終預覽一次過發兩支副本：`deliver --stage upscale` ＋ `deliver --stage final` 都要重跑（`upscale` 副本變就要重發；`final` 母版變就要重新合成＋重發）。

---

## 5. `gateReport.md` 模板

路徑：`<branch>\T-008\gate\<first|upscale>\gateReport.md`（`second` 可留檔，新流程唔發用戶）

```markdown
# Gate <N>｜<一采|二采|超分> 母版報告

- 分支目錄：<branch>
- 生成時間：<iso>
- 母版：T-007\master_<stage>.mp4｜<幀數> 幀｜<秒數> 秒｜<MB> MB｜SHA-256 <前 16 位>…
- 分鏡數：N｜done N/N｜審計 PASS N/N
- 關卡類型：<人工 Gate 1（等用戶「通過」）| 自動關卡（全鏡 PASS＋母版已合成，免確認）>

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

（人工 Gate）回覆「通過」＝執行 <approve／record 指令> 並進入 <下一階段>；回覆修改意見＝重抽指定鏡後重新出報告。
（自動關卡）免確認：全鏡 PASS＋母版已合成 → 直接進行 <下一階段>。
```

---

## 6. 常見錯誤

- 用 `--skipAuditGate` 繞過審計 Gate → **禁止**（**唯一例外**：G 系列首輪一采台詞審閱版 Step 1Z；R 系列不適用，R 一采後必須直接 T-008 審計）。Gate 1 一律要 `shotConcat` 唔加 `--skipAuditGate`。
- 未 `shotConcat … --segment all` 就直接 `--approve first` → 會因母版不存在或舊於最新分鏡被拒。
- **二采／超分完成後停喺度等用戶「通過」→ 錯（2027-01-01 新流程）**：二采／超分係自動關卡，全鏡 T-008 PASS＋重拼母版後直接下一階段；唔使 `--approve second`、唔使 `gate.mjs record --gate second|upscale`、唔使 `deliver --stage second`。
- **最終預覽只發一支（超分或帶 BGM）→ 錯**：要同一個 `<RichMediaCard>` 一次過發兩支帶鏡號副本（`master_upscale_labeled.mp4`＋`final_master_labeled.mp4`）＋封面＋兩份報告＋文案／Hashtag，正文貼繁簡文案＋Hashtag＋交付摘要；`deliver --stage upscale`＋`deliver --stage final` 兩次都要跑。
- **用戶講「通過／交付／成片」後仲發 `final_master_labeled.mp4` 而唔係乾淨 `final_master.mp4` → 錯**：先 `gate.mjs accept --note "<原文>"`，再 copy 乾淨冇鏡號 `T-009\final_master.mp4` 到 `project_directory`，用「本機路徑＋env_id」`<RichMediaCard>` 發；唔用 aka.doubaocdn.com URL。
- **BGM 試聽 Gate 停低等用戶揀 B# → 錯（新流程）**：代理自己調研、自己揀、needsFallback 自己揀 L*／R*、自己 `--stage approve --choice <B#> --userReply "<代理決定…>"`；`bgmCompose.py` 的 `status=approved`＋`userApproval` 校驗照舊要過。
- 重抽問題鏡後忘記重新 `shotConcat`、重新交付 → 舊交付自動作廢，`status` 會顯示失效。
- 用先前對話的概括授權（例如「之後直通」）代替 Gate 1／Step 1Z／最終預覽嘅當次明確回覆 → **禁止**。
- Gate 回覆只貼連結冇 `<RichMediaCard>` → 用戶在移動端看不到片。
- 發完副本冇跑 `gate.mjs deliver --stage …` → 下次 `gate.mjs status` 唔知已交付，會重複發送或誤以為未發；亦唔可以口頭當已記錄。**唔可以發乾淨母版代替帶鏡號副本（最終預覽前）。**
- 喺 Gate 1／Step 1Z／最終預覽發完仲喺同一輪繼續輪詢／做二采／超分／T-009 → 違反「交付即停（只限三個停等點）」；但二采／超分／T-009 之間就係要連續自動做落去。
- 舊會話超時後憑記憶繼續、唔跑 `gate.mjs status` → 可能重做已完成階段或漏發；一律以磁盤狀態為準。
