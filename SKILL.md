---
name: T-telaPipeline
display_name: "影片生成 審計 後期 T7-T8-T9 一鍵流水線自包含"
version: 2.9.1
description: |
  T-telaPipeline v2.9.1：Tela 影片生成・逐鏡審計・後期一鍵流水線（自包含，不依賴任何 V 技能；原 T-007 生成、T-008 逐鏡審計、T-009 後期已內建）。流程（2027-01-01 用戶新流程）：T-007 一采生成 → T-008 逐鏡逐幀審計 → 全部 PASS 後合成母版 → **Gate 1 一采**發帶鏡號副本 MP4＋報告，等用戶明確回覆「通過」才進二采；**二采、超分改為自動關卡**——二采全鏡 PASS＋重拼母版即自動接超分，超分全鏡 PASS＋重拼母版即自動做 T-009 後期（BGM／文案／封面，BGM 由代理自己揀、唔停試聽 Gate）；完成後一次過發「最終預覽」：超分帶鏡號副本＋帶 BGM 帶鏡號副本＋封面＋報告＋文案；用戶回覆「通過／交付／成片」→ gate.mjs accept → 發乾淨冇鏡號母版 T-009\final_master.mp4。G 系列入口（G-002/script.json 未 approved）走 Step 1Z 首輪一采台詞審閱版（同樣等用戶「通過」）。交付一律用帶鏡號審閱副本（master_*_labeled.mp4／final_master_labeled.mp4），母版保持乾淨；交付用 FileBatchUpload／本機路徑 → <RichMediaCard>，present_files 發報告，正文寫交付摘要。所有 TELA 生成必須用 launchHidden.vbs 經 wscript.exe 隱藏背景啟動，任何時候不得顯示命令行窗口。當使用者提到 T7T8T9、合併流程、全流程、一鍵生成到後期、一采、二采、超分、T-007、T-008、T-009、Tela 生成、逐幀審計、影片後期、發布文案、Hashtag 或標籤時使用。
allowed-tools:
  - Read
  - Write
  - Bash
  - Glob
  - WebSearch
  - WebFetch
triggers:
  - T7T8T9
  - 合併流程
  - 全流程
  - 一鍵生成
  - 一采
  - 二采
  - 超分
  - Tela 生成
  - 逐幀審計
  - T-007
  - T-008
  - T-009
  - 發布文案
  - Hashtag
  - 標籤
metadata:
  license: MIT
  series: T-series
  steps: "7-9"
---

# T-telaPipeline — T-007 → T-008 → T-009 一鍵流水線

**唯一入口**：使用者只需叫用本技能一次，就按順序跑 **T-007 生成 → T-008 逐鏡審計 → 全部 PASS → 人工 Gate → T-009 後期**。

## 不變原則（鐵則）

1. **T 技能完全獨立、自包含（v2.0.0，2026-12-26 用戶定）**：本技能已把原 T-007 生成模組、原 T-008 審計模組，以及原 T-009 的後期部分（BGM 調研／版權替換／配樂合成／混音／母帶／封面／發布文案與 Hashtag；**不含**社媒發布／上傳）全部內建，直接呼叫本技能自己 `skills\T-telaPipeline\scripts\` 內的腳本，**不依賴任何 V 技能（不再讀取任何 V 系列技能）**：
   - 生成：`skills\T-telaPipeline\scripts\`（`shotQueue.mjs`、`shotConcat.mjs`、`telaGenerate.mjs`、`shotPlanLib.mjs`、`segmentQueue.mjs`、`concatSegments.mjs`、`temporalAv.mjs`、`generateRefAsset.mjs`、`telaQueueGuard.mjs`、`launchHidden.vbs`）
   - 審計：`skills\T-telaPipeline\scripts\`（`prepareAudit.py`、`renderAuditReport.mjs`、`temporalRepair.mjs`、`subShotPlan.mjs`、`subShotConcat.mjs`、`auditIntegrityCheck.mjs`、`prepareRegen.mjs`、`localRegenConcat.mjs`、`continuityGate.py`、`lipSyncGate.py`、`audioGate.py`、`aspectGate.py`、`asrCheck.py`、`asrSimilarity.py`、`zoomCrop.mjs`）
   - 後期：`skills\T-telaPipeline\scripts\`（`prepareBgmCover.py`、`bgmResearch.py`、`bgmLibrary.py`、`bgmCompose.py`、`synthBgm.py`、`bgmAcquire.py`、`prepareBgmMix.py`、`mixBgm.py`、`masterAudio.py`、`makeCover.py`、`makeCopyHashtags.py`、`hkProxy.py`）
   - 編排：`T-telaPipeline\scripts\gate.mjs`（Gate 記錄／驗證，寫 `<分支>\T-007\gateApprovals.json`）、`continueWatch.mjs`（每分鐘監控 **TELA 生成（一采／二采／超分）及 TELA 修復（人脸修复／残影修复）完成** 後自動在原對話發「继续」）。
   - 內建規則文件：`references\generate-guide.md`（原 T-007 生成模組完整參考）、`references\audit-guide.md`（原 T-008 審計模組完整參考）、`references\post-guide.md`（原 V9 參考；本流水線 T-009 階段**只做後期**，發布／分發用獨立技能 `S-socialPublish`）。
   - 共用同步工具：`skills\T-telaPipeline\scripts\projectsSync.mjs`（原 t0 已改名為 V0；Projects 倉庫 pull／sync）。
2. **產物分開保存**（照舊）：
   - `<分支目錄>\T-007\`：逐鏡成片 `A1.mp4`／`A1_second.mp4`／`A1_upscale.mp4`、`shotQueue.json`、`master_first.mp4`／`master_second.mp4`／`master_upscale.mp4`、`gateApprovals.json`、`T-007-report-*.html`
   - `<分支目錄>\T-008\`：`shots\<code>[_second|_upscale]\`（逐鏡審計）、`shots\boundaries\<stage>\`、`gate\<stage>\gateReport.md`（本流水線 Gate 報告）
   - `<分支目錄>\T-009\`：`bgmBrief.json`／`bgmResearch.json`／`bgmResearch.md`（BGM 網上調研與選用 Gate）／`bgmLibrarySearch.json`／`bgmLibrarySearch.md`／`bgmLibraryManual.json`／`bgmLibraryManifest.json`／`bgm\library\L*.mp3`（素材庫替換候選）／`bgmPreviewManifest.json`／`bgm\previews\B*.mp3`（≥4 個完整 BGM MP3 試聽候選）／`bgmScorePlan.json`／`bgmScoreBible.md`／`bgm\`（合成或下載的 BGM）／`bgmProvenance.json`、`bgmRecommendations*.json`、`bgmMixPlan.json`、`final_bgm.mp4`／`final_master.mp4`、`covers\`（viral／punch／suspense 等＋`coverSheet.jpg`）、`subtitles\`（可選）、`bgmCoverReport.md`
3. **命令工作目錄**：cwd = `D:\Los-TELA-WebUI-Windows`，腳本用 `skills\T-telaPipeline\scripts\...` 前綴（V0 同步腳本在 `skills\T-telaPipeline\scripts\projectsSync.mjs`）。
4. **Gate 規則（2027-01-01 用戶修改；v2.9.1）：只有「G 系列 Step 1Z 劇本審計版」同「Gate 1 一采」要等用戶明確回覆「通過」；二采同超分改為自動關卡——全鏡 T-008 PASS＋重拼母版就自動接落去，唔使等用戶通過**：
   - **人工 Gate（要等用戶當次明確回覆「通過」，不得用先前概括授權、不得自行通過）**：① **G 系列 Step 1Z 劇本審計版**（見下面前置例外）；② **Gate 1 一采**：一采全鏡 PASS → `shotConcat --stage first --segment all` → 當次發帶鏡號副本 `master_first_labeled.mp4`＋`T-008\gate\first\gateReport.md` → `gate.mjs deliver --stage first` → **發完即停**等用戶回覆「通過」→ 下一輪 `shotQueue.mjs --approve first --note "<原文>"` → `gate.mjs record --gate first --note "<原文>"`。
   - **自動關卡（唔使等用戶；唔使亦唔准再 `--approve second`／`gate.mjs record --gate second|upscale`）**：Gate 1 通過 → 二采 `shotQueue.mjs --stage second --auto` → 逐鏡 T-008 審計全 PASS → `shotConcat --stage second --segment all` → **即刻自動 `shotQueue.mjs --stage upscale --auto`**（唔發用戶、唔停）；超分逐鏡 T-008 審計全 PASS → `shotConcat --stage upscale --segment all` → **即刻自動做 T-009 後期**（BGM／文案／封面等；全程唔停 BGM 試聽 Gate——代理按「BGM 由代理自己決定」鐵律自己調研、揀 B#／L*／R*）→ 完成後做「最終預覽交付」（見鐵則 12）。
   - **最終預覽交付（一次過發，發完即停）**：超分帶鏡號副本 `T-007\delivery\master_upscale_labeled.mp4` ＋ 帶 BGM 帶鏡號副本 `T-009\final_master_labeled.mp4` ＋ 封面（`coverSheet.jpg`／主封面）＋ `T-008\gate\upscale\gateReport.md` ＋ `T-009\bgmCoverReport.md` ＋ 文案／Hashtag → `gate.mjs deliver --stage upscale` ＋ `gate.mjs deliver --stage final` → 等用戶回覆。用戶回覆「**通過／交付／成片**」→ `gate.mjs accept --folder "<branch>" --note "<用戶原文>"` → 用「本機路徑＋env_id」`<RichMediaCard>` 發**乾淨冇鏡號母版** `T-009\final_master.mp4`（見鐵則 12）；用戶回覆修改 → 改後重做並重發最終預覽。詳見 `references/gate-protocol.md`。
   - **唯一前置例外（v1.5.0；2026-12-30 用戶定：只有 G 系列）＝G 系列首輪一采台詞審閱版（Step 1Z）**：G 技能（`G-剧本生成技能`，G-002／G-004）把台詞審閱移到 T 一采之後，所以由 G（`<branch>\G-002\script.json`）進來的 branch 且 `approval.status !== "approved"` **第一步走 Step 1Z**：整段一采完成後**不做 T-008 審計**，用 `shotConcat --stage first --segment all --skipAuditGate` 合成 `master_first.mp4`（同時自動生成帶鏡號副本 `T-007\delivery\master_first_labeled.mp4`），**同一回覆**發帶鏡號副本＋逐鏡台詞表（`G-剧本生成技能\scripts\g-dialogue-list.mjs`）。呢個「台詞審閱版」**唔係 Gate 1 一采**：唔可以 `--approve first`、唔可以進二采；用戶回覆修改就改 G-002／G-003／G-004 → 只重抽受影響鏡 → 重拼再發；**用戶明確回覆「通過」後**寫 `G-002/script.json.approval.status="approved"`（`g-check-script.mjs` PASS＋sync），然後先至返標準流程：Step 2 T-008 逐鏡審計 → Step 3 修 → Step 4 Gate 1 → Step 5 二采（自動）→ 二采全 PASS 自動接 Step 6 超分 → 超分全 PASS 自動接 T-009 至最終預覽。`--skipAuditGate` **只准**用於 Step 1Z 台詞審閱版，其他地方一律禁止。**R 技能（R-remakeWorkflow）不設劇本／台詞審閱版**：R 系列首輪一采完成後直接 T-008 審計，全部 PASS → 合成 `master_first.mp4`（帶鏡號副本）→ Gate 1 發用戶。
5. **TELA 生成提交後不用一直等待；審計／合成要即場做完**：TELA 生成 job（一采、二采、超分、重抽）經 `shotQueue`／`telaGenerate` 提交並確認已入 3002 隊列（queued／running，記錄 jobId／pendingRetakeJobId）＋該對話已登記 continueWatch 後，**原對話可以喺做埋本輪其他可做工作之後才回覆並結束該輪，唔需要背景輪詢、唔需要守住個 turn 等出片**（唔係提交完就無條件停手，只係唔好等 TELA 生成）；生成完成後 reconcile 會自動回寫，continueWatch 會在該原對話發「继续」＋簡短完成摘要（例：「继续，一采 A13、A28 已生成完成。」）接落去做 T-008 審計／下一步（避免 2 小時上限或卡死 turn；唔准重複提交同一 job）。**T-008 逐鏡審計、shotConcat、T-009 後期等本地命令仍要在同一輪做完**，不可只停在審計完成。**只有三個停等點——G Step 1Z 劇本審計版、Gate 1 一采、最終預覽交付——發完要立即結束該回覆（見鐵則 12）；二采／超分全 PASS＋重拼母版後同一輪直接自動接落去（唔停、唔發用戶）。** 若原對話中途因上限／中斷，下一次用戶回覆（例「繼續」）第一件事跑 `gate.mjs status` 由磁盤（`shotQueue.json`／`master_*.mp4`／`deliveryState.json`／`gateApprovals.json`）接續，唔靠聊天記憶、唔重做已完成階段。
6. **每步 Projects 同步**：開始前 `pull`，每輪生成／審計／Gate／T-009 後立即 `sync`（`<productSlug>/<videoSlug>/T-00X`），`ok:true` 且 `pushed:true` 才算成功。
7. **審計標準**：逐幀、不抽樣、產品道具必放大核對（漏檢＝審計失效）；每階段重做全套；Step 5 預設不做（`multiAngleOptimizations: []`）。
8. **場景錨點與空間連續性（2026-12-24 新增鐵則；2026-12-27 r15 更新：場景資產只 A／B 兩角位、同源 Blender sets）**：同一 scene 所有鏡必須共用同一組場景錨點圖（只有兩張：`SCxx_CAM_A`／`SCxx_CAM_B`，禁止「有櫃版／去櫃版」混用）；場景資產新流程＝Space Map → `whitebox/previz.json` 的 `sets` 建真實尺寸 3D 盒模型 → `whiteboxPreviz.mjs --clay` 同源導出施工圖 `SCxx_PLAN_TOPDOWN.png`／標注圖 `SCxx_PLAN_annot.png`／clay `SCxx_clay_CAM_A.png`／`SCxx_clay_CAM_B.png` → image_edit 以 clay A／B 為第一參考渲 `SCxx_CAM_A.png`／`SCxx_CAM_B.png` 寫實空景錨圖 → 寫 `sceneAssetAudit.json` ＋ `sceneAssetAuditCheck.mjs` PASS 才入 refs（施工圖／標注圖／clay 永不入 refs）；Space Map 世界坐標先寫死，機位用世界方位寫、畫面左右由機位推導；人物站位用世界座標、跨鏡不得瞬移；物理遵守真實世界。T-008 必做跨鏡並排核對（8 項勾核＋`T-008\shots\_scene\<scene>\compare.jpg`＋`auditFindings.json.sceneAnchorCheck`）。詳見 `references/scene-anchor-and-spatial-continuity.md` §0 與 `references/whitebox-previz.md` 第 7 節。
9. **媒體交付**：MP4 一律用 `<RichMediaCard>{"refs":["<絕對路徑>"]}</RichMediaCard>`（只放媒體）；報告用 `present_files`。**用戶在移動端或在對話內看時**：2026-12-31 實測可用「當前對話 project_directory（`manage_environment get_current`）的本機絕對路徑 + `RichMediaCard`」直接交付（63.5MB 1088×1856 MP4 可查看及下載，唔需壓縮）；`aka.doubaocdn.com` 短鏈／播放卡移動端只可查看、冇下載入口，唔好當成可下載交付。若用 URL 則用 `FileBatchUpload` 上傳後放 `<RichMediaCard>{"refs":["<URL>"]}</RichMediaCard>`。
10. **跨鏡錨點矩陣與質檢修復閉環（2026-12-25 新增鐵則）**：沒有獲批錨點（anchorSet／characterLock／sceneLock／視覺聖經）不得判 PASS，只可交差異清單；Step 1.5 先填錨點表與允許變化；T-008 必跑步驟 3.8 八維矩陣（每格證據＋0–3 級）、L1–L4 修復路由、真人／AI 混合 8 項光照檢查與同矩陣回歸；3 級必須清零，2 級遺留需具名批准，最終判定只可 `PASS`／`CONDITIONAL PASS`／`FAIL`；重抽前先 Retake 五判、一次只改一個變量、同類失敗 2 次先診斷、動作鏡三通道驗收。詳見 `references/cross-shot-audit-and-qc-repair.md`。
11. **T 入口生成前預檢與六雷區合規（v1.10.0 新增鐵則）**：T-007（含 Step 1Z）提交生成前，必須讀 `references/preflightAndCompliance.md`，對實際會投餵的提示詞（T-005／R-005）與 TELA assets（T-006／R-005）跑一次 **Fast Preflight**（A–F 白話預檢＋包絡／模型可見載荷／冷啟動／2.5 段級執行合同／導演化／拓撲與 CUT／CUT 本體／容量因果／表演反轉／聲音衛生十道硬門）＋機械驗證＋六雷區合規；結果寫入 `<branch>\T-007\preflightAndCompliance.json` 與 `.md`。只有 `result` 為 `PASS` 或 `FIXED` 才可進 Step 1；`FAIL` 或記錄缺失一律不得提交 `shotQueue`。T 入口預檢與 R 技能 R-005 的預檢各自執行，R 已 PASS 仍要由 T 按實際檔核對，不可互相取代；T 入口預檢亦不取代 T-008 生成後逐幀審計。詳見 `references/preflightAndCompliance.md`。
12. **交付節點・自動接續・對話續跑（2027-01-01 用戶新流程 v2.9.1，取代舊「四支必發母版／每次交付即停」）**：**要停等用戶的交付只有三個**；二采／超分係自動關卡——全鏡 T-008 PASS＋重拼母版就自動接落去，**唔發用戶、唔等「通過」**：
    - **① G 系列 Step 1Z 劇本審計版**（等「通過」）：帶鏡號副本 `T-007\delivery\master_first_labeled.mp4`＋逐鏡台詞表 → `gate.mjs deliver --stage review`。
    - **② Gate 1 一采**（等「通過」）：一采全鏡 PASS → `shotConcat --stage first --segment all` → 帶鏡號副本 `T-007\delivery\master_first_labeled.mp4`＋`T-008\gate\first\gateReport.md` → `gate.mjs deliver --stage first` → 等用戶「通過」→ `shotQueue --approve first` → `gate.mjs record --gate first`。
    - **③ 最終預覽交付**（等「通過／交付／成片」）：T-009 完成（`T-009\final_master.mp4` 出爐）→ **一次過發齊兩支帶鏡號副本**——超分帶鏡號副本 `T-007\delivery\master_upscale_labeled.mp4` ＋ 帶 BGM 帶鏡號副本 `T-009\final_master_labeled.mp4`——＋ `T-008\gate\upscale\gateReport.md`、`T-009\bgmCoverReport.md`、封面（`coverSheet.jpg`／主封面）、文案／Hashtag → `gate.mjs deliver --stage upscale --url "<超分副本 URL>" --reports "<T-008\gate\upscale\gateReport.md|auditReport.html>"` ＋ `gate.mjs deliver --stage final --url "<成片副本 URL>" --reports "<T-009\bgmCoverReport.md|coverSheet.jpg|主封面|caption.md|hashtags.json>"` → **發完即停**。
    - **二采／超分＝自動（唔停、唔單獨發）**：二采全鏡 PASS → `shotConcat --stage second --segment all` → 直接 `shotQueue --stage upscale --auto`；超分全鏡 PASS → `shotConcat --stage upscale --segment all` → 直接 T-009 後期（BGM／文案／封面；BGM 試聽／L*／R* 由代理自己決定，唔停）→ 最終預覽交付。**唔准停喺二采或超分等用戶，亦唔准 `--approve second`／`gate.mjs record --gate second|upscale`。**
    - **用戶回覆「通過／交付／成片」→ 發乾淨冇鏡號成片**：先 `gate.mjs status` → `gate.mjs accept --folder "<branch>" --note "<用戶原文>"` → 把 `<branch>\T-009\final_master.mp4`（**無燒錄鏡號的乾淨母版**）copy 到當前對話 `project_directory`（`manage_environment get_current` 取環境 id 與 project_directory）→ `<RichMediaCard>{"refs":[{"ref":"<project_directory>\\final_master.mp4","env_id":"<當前 env_id>"}]}</RichMediaCard>`。**唔可以用 `aka.doubaocdn.com` URL ref（豆包移動端只當普通連結，下載唔到 MP4）**。用戶回覆修改意見 → 按問題鏡流程改 → 重做並重發最終預覽。
    - **帶鏡號審閱副本鐵則（2026-12-30 用戶定；2027-01-01 沿用）**：所有發給用戶的 MP4 都係帶鏡號副本（畫面左上角燒錄鏡號）：`master_first_labeled.mp4`（Step 1Z／Gate 1）、`master_upscale_labeled.mp4`（最終預覽超分副本）、`final_master_labeled.mp4`（最終預覽帶 BGM 成片副本）；母版 `master_*.mp4`／`final_master.mp4` 保持乾淨，只作審計／二采／超分來源／`shotQueue --approve` SHA 校驗，以及最終「通過／交付／成片」後發用戶的乾淨母版。副本由 `shotLabelPreview.mjs` 生成；`shotConcat --segment all`（first／second／upscale）與 `gate.mjs deliver` 自動觸發。
    - **發送四件事（同一回覆、按次序；MP4 同報告必須一齊發，唔可以只發 MP4——同一對話兩小時內完成都一樣，唔係只有跨會話才要做）**：
      1. `FileBatchUpload` 上傳**帶鏡號審閱副本**（Step 1Z／Gate 1 → `T-007\delivery\master_first_labeled.mp4`；**最終預覽 → 兩支都要**：超分副本 `T-007\delivery\master_upscale_labeled.mp4` ＋ 帶 BGM 成片副本 `T-009\final_master_labeled.mp4`；唔係母版本體）取 URL → 最終回覆放 `<RichMediaCard>`（最終預覽可同一個 tag 放兩個 refs：`{"refs":["<超分副本 URL>","<成片副本 URL>"]}`；只放媒體；亦可用「本機路徑＋env_id」）。
      2. **報告文件用 `present_files` 發**：Gate 1 必發 `T-008\gate\first\gateReport.md` ＋主審計 `T-008\shots\<code>\auditReport.html`（1–3 份代表）；Step 1Z 發逐鏡台詞表；**最終預覽**發 `T-008\gate\upscale\gateReport.md`＋`T-009\bgmCoverReport.md`＋`coverSheet.jpg`／主封面＋`caption.md`／`hashtags.json`。**每次完成回覆都要講清楚發生咩事（唔係硬性卡檔名，而係回覆要完整）。**
      3. **對話正文寫「交付摘要」**（用戶喺手機直接睇到，唔使開檔都知發生咩事）：Gate 名／階段、N/N 鏡 PASS、逐鏡 verdict（例 `A1 PASS、A2 PASS（曾 FAIL：台詞重複，已重抽 1 次）…`）、發現與已修復問題（S0/S1/S2 數、重抽次數與原因）、遺留問題／限制如實寫（未跑 ASR、未做 OCR 等）、母版規格（檔名／幀數／秒數／MB／sha256 前 8 位）、下一步（Gate 1：回覆「通過」會 `--approve first`＋`record` 並自動入二采→超分→T-009；最終預覽：回覆「通過／交付／成片」→ 發乾淨冇鏡號 `T-009\final_master.mp4`）。
      4. 跑 `node skills\T-telaPipeline\scripts\gate.mjs deliver --folder "<branch>" --stage <first|upscale|final|review> --url "<URL>" --reports "<gateReport.md>|<auditReport.html>…"` 寫入 `<branch>\T-007\deliveryState.json`（記母版檔名／大小／幀數／sha256／URL／**帶鏡號副本 displayFile／displaySha256**／**報告檔清單**／deliveredAt，狀態＝等用戶回覆）。**最終預覽要跑兩次 deliver**：`--stage upscale`（超分副本 `master_upscale_labeled.mp4`＋`T-008\gate\upscale\gateReport.md`）＋ `--stage final`（帶 BGM 成片副本 `final_master_labeled.mp4`＋`T-009\bgmCoverReport.md`／封面／文案）。`deliver` 會自動經 `shotLabelPreview.mjs` 生成／核對帶鏡號副本（sidecar 對 sourceSha256），副本缺失／對不上母版會直接 FAIL；正式階段（first／upscale／final）冇畀 `--reports` 時自動用預設 `T-008\gate\<stage>\gateReport.md`／`T-009\bgmCoverReport.md`；報告檔缺失只會 ⚠ 警告（唔硬性卡死），但回覆正文照樣要寫齊交付摘要。（`--stage second` 只留舊項目相容，新流程唔用。）
    - **然後立即結束回覆（交付即停；只適用於上面三個停等點）**：Step 1Z／Gate 1 發完唔可以同一輪做二采／超分／T-009；最終預覽發完唔可以同一輪做其他生成任務；亦唔可以未經用戶回覆自行 `--approve first`／`record`／`accept`。回覆文案要寫明「已發送邊支母版、等你回覆咩」（Gate 1：等「通過」或修改意見；最終預覽：等「通過／交付／成片」或修改意見）。**二采／超分唔屬停等點**：全鏡 PASS＋`shotConcat` 後同一輪直接做下一階段，唔可以停喺二采／超分等用戶。
    - **下一輪由用戶回覆驅動**：用戶喺對話回覆「通過」／修改意見／「繼續」後先開新一輪；**每輪第一件事**跑 `node skills\T-telaPipeline\scripts\gate.mjs status --folder "<branch>"`，按磁盤狀態（`shotQueue.json`、`deliveryState.json`、`gateApprovals.json`）同「下一步建議」接續——因為豆包會話約 2 小時上限（可能已超時或開咗新會話），**一律唔靠聊天記憶**。
    - **過期交付自動作廢**：母版內容一變（重新合成／重抽，SHA-256 不同）→ `deliveryState.json` 舊交付即失效（`gate.mjs status` 顯示「舊交付已失效」），必須重新發送＋重新 `gate.mjs deliver`；舊交付未重發不得當已交付。
    - **未收到明確「通過」**：Gate 1 未收到用戶「通過」前不得 `shotQueue --approve first`、不得 `gate.mjs record --gate first`、不得開始二采；最終預覽未收到「通過／交付／成片」前不得 `gate.mjs accept`、不得發乾淨 `final_master.mp4`。用戶要求修改 → 按問題鏡重抽流程，重新合成母版、重新發同一支母版、重新等回覆。**二采／超分唔使等「通過」**——全鏡 T-008 PASS＋重拼母版即自動接落去（唔准 `--approve second`／`gate.mjs record --gate second|upscale`）。
    - **正常路徑 vs 定時任務延長（2026-12-25 用戶定）**：預設係**兩小時內喺同一對話完成**——每階段通過就喺同一回覆「好似平時完工咁」發母版＋報告＋交付摘要（見上面四件事），發完即停，用戶回覆後下一輪 `gate.mjs status` 續跑。**本地定時任務只係「兩小時／對話時限內完成唔到」時嘅延長機制**：佢接手繼續盯 TELA 隊列，**完成後要以「時限內完成時完全相同嘅回覆」回覆用戶**——母版（`RichMediaCard`）＋報告（`present_files`）＋正文交付摘要＋`gate.mjs deliver` 記錄，並明確講已發邊支母版、發生咗咩事、等用戶回覆咩；**唔可以只報「已完成」、只貼路徑或只發 MP4 冇交代**。呢個唔係硬性檔名規矩，核心係：無論同一對話完成定定時任務延長完成，用戶收到嘅都係同樣完整嘅回覆。

13. **每分鐘檢查 TELA 生成：生成未完成不發；只在「一采／二采／超分」TELA 生成完成（含分批完成批次）及「人脸修复／残影修复」TELA 修復完成時在原對話發一次「继续」（2027-01-02 用戶定；只認 TELA 生成／修復完成，母版拼接／完整成片／劇本審計版唔觸發）**：豆包對話有時限，但 TELA 本機生成／審計隊列可一直跑。所以**每一次生成（每一個對話）**一進入 T 技能建立生成任務就要登記監控，由**監控起點（register／touch 時間）**開始計，**不需要等滿 2 小時**：
    - **生成開始即登記（Step 0 第 5 步，必做）**：`node skills\T-telaPipeline\scripts\continueWatch.mjs register --folder "<branch>" --title "<片名>"`（不給 `--conv` 時自動取 `$env:MCP_VM_CONVERSATION_ID`＝當前對話 ID；亦可用 `--conv <對話ID>` 指定）。這會寫 `<branch>\T-007\continueWatch.json`、生成該對話專屬腳本 `<branch>\T-007\continue-watch.cmd`，並把分支登入全域 `state\continueWatch\registry.json`。**每一輪新對話（用戶回覆開始的新一輪生成）第一件事要 `continueWatch.mjs touch --folder "<branch>"` 或重新 `register`。**
    - **監控進程**：Windows 計劃任務 `TELA-ContinueWatch` **每 1 分鐘**執行 `continueWatch.mjs run --all`（只讀檢查，隱藏無窗口）。亦可手動：`node skills\T-telaPipeline\scripts\continueWatch.mjs run --all --dry-run`（只看判斷不發送）／`run --folder "<branch>"`（立即跑一次該對話腳本，等同執行 `continue-watch.cmd`）。
    - **觸發條件**：
      1. **母版未完成 → 不發任何訊息**（不再因逾時或未完成而發）。
      2. **TELA 生成／修復完成（第一次被發現）→ 在該生成對應的原對話發一次「继续」**：只限一采／二采／超分全部鏡頭真正出片（`shotReallyProduced`；部分批次完成見 2c），或人脸修复（`telaGenerate faceFix --plan` 完成並寫入 `T-008\facefixLog.json` `status=done` ＋輸出檔存在）、残影修复（`shotQueue --temporal` 完成，`stages.first` 標「残影修复」）完成。**2027-01-02 用戶定：拼接母版（`master_*.mp4`）、G Step 1Z 劇本審計版、T-009 `final_master.mp4` 完成都唔會觸發「继续」；continueWatch 只負責 TELA 生成／修復完成通知，其他下一步由原對話收到「继续」後自己完成。**
      2b. **G 系列 Step 1Z 劇本／台詞審計版（2026-12-30 用戶定；2027-01-02 起唔再觸發 continueWatch）**：分支有 `G-002/script.json` 且 `approval.status` 唔係 `approved` 時，原對話在一采生成完成後自己拼出 `T-007\delivery\master_first_labeled.mp4`（帶鏡號、`--skipAuditGate`、唔做 T-008）並交付；**continueWatch 唔會因劇本審計版／母版拼接完成再發「继续」**。**規格見 G 技能 SKILL.md「Step 1Z」；R 系列冇呢個階段。**
      2c. **分批生成（文戲／武戲分開 job）完成一批即先審批（2027-01-01 用戶定）**：同一階段有多批 job（例如一采文戲 `balanced` 20 鏡 ＋ 武戲 `action` 7 鏡）時，只要其中一批 job 已完成、reconcile 已回寫為 `done` 並標 `audit.status=pending`，`continueWatch` **即刻**在該鏡所屬原對話發一次「继续」，**唔需要等其餘批次生成完**；signature＝`<stage>-batch-<sha10>`（取全部已出片鏡）。原對話收到後**只審 `status=done` 而未 PASS 嘅鏡**（可用 `audit.status=pending` 識別），對仍 `running`／`queued` 嘅鏡**唔好審、唔好重抽、唔好等**；已完成批次全部 PASS 後先行自己下一步（若未齊全部鏡，只記錄階段進度，唔拼母版、唔發 Gate 1，等下一批）。下一批完成後 reconcile 會再標 `pending`、簽名改變 → 再發一次「继续」審餘下鏡，全部 PASS 後才拼母版／Gate 1。**唔准因為全階段未齊鏡而拒審已完成批次或空等。**
      2d. **提交 TELA 後不用守着等待（2027-01-01 用戶定）**：只要 TELA 生成 job 已確認進入隊列（`queued`／`running`，有 jobId／`pendingRetakeJobId`）且該對話已登記 `continueWatch`，原對話就可以回覆一句現況並結束該輪——**唔需要一直輪詢、唔需要等佢跑完**；生成完成後 reconcile 會自動回寫，`continueWatch` 會在該原對話發「继续」再續跑審計／交付。**唔好重複提交同一個 job。** 只有 T-008 審計、合成母版、T-009 後期等唔係 TELA 排隊生成嘅步驟，才要即場做完。
      2e. **合批「继续」＋受控打斷、不重複發（2027-01-02 用戶定，強制）**：同一輪檢查有多個未送達階段完成（例：二采＋超分）時，**合併成一條**「继续，二采 A21–A24，超分 A2、A21–A24 已生成完成。」只投遞一次，唔好逐個階段分開發。訊息是否已送達（`delivered`，以 CLI 日誌 `SSE_FULL_MSG_NOTIFY`／`im_task_started` 為準）與 turn 是否成功（`execStatus`：`done／interrupted／failed／stuck`）分開記錄；**一旦 delivered=true，之後 CLI internal_error／turn 被打斷都永久按簽名去重，不重發**；只有真正未送達嘅 failed／stuck 才可重試（同簽名最多 3 次，且不可阻塞其他新簽名）。原對話有舊 `--resume` turn 在跑：若只有已 delivered 舊簽名 → 不打斷、不發任何新訊息；若出現了**新的未送達完成批次** → 允許受控終止同一個 `conversationId` 嘅 `cmd.exe/node.exe/doubao.exe` 進程樹（只限該對話，唔碰 TELA 或其他對話），舊 sent 標 `delivered/interrupted`，等舊進程退出後只投遞新合批訊息一次；若打斷後仍有進程未退出，本輪放棄發送、下輪再試，唔可以並發疊發。**continueWatch 只發 TELA 生成／修復完成通知；母版拼接／審計／劇本審計版／完整成片／空轉缺口一律唔發。**
      3. **「完成」只計 TELA 生成及修復**：該階段全部鏡頭 `shotReallyProduced` 真正出片（`status=done`、job completed、檔案存在且非作廢；或部分批次 `genBatch` 有鏡待審計），或 `T-008\facefixLog.json` 有 `status=done` 且全部 facefix job completed ＋輸出檔存在（`decide()` 產生 `stage=facefix`，簽名 `facefix-<sha10>`），或一采鏡頭 `repair.kind=temporalUpscaler` 完成（沿用一采簽名但標籤為 `stage=temporal`「残影修复」）。**母版存在與否、審計 PASS 與否、完整成片存在與否，都唔影響 continueWatch 發唔發生成／修復完成「继续」。**
      4. 生成完成以「階段＋鏡頭集指紋（鏡號|jobId|frames|finishedAt）」signature 記在 `continueWatch.json` 的 `sent`；已 delivered 嘅簽名永久只發一次、不重發；新重抽出片（指紋變）才會再發一次。除上述「有新未送達批次時受控打斷同一原對話舊 turn」外，監控只讀檔、不殺其他進程、不動 `shotQueue.json`、不 approve、不重抽。
      5. **空轉缺口／審計／母版提示已停用（2027-01-02 用戶定）**：continueWatch 唔會再因「全鏡 done 但未審計／母版未拼／FAIL 待重抽」等狀態自動發「继续」。原對話收到生成完成「继续」後自己按技能做完整條流程；監控只負責下一次 TELA 生成完成時通知。
    - **觸發動作（2026-12-31 最終定案；2027-01-01 新流程沿用；2027-01-02 合批）**：`doubao --resume <conversationId> -p "继续"`（官方豆包 CLI，已登入同一豆包帳號；在原對話中以「用戶訊息」出現）。`decide()` 實際發「继续」＋簡短完成摘要（生成完成用 `continuePromptFor()`；同一批多階段完成用 `continuePromptForBatch()` 合併成一條，例「继续，一采 A13、A28 已生成完成。」／「继续，二采 A21–A24，超分 A2、A21–A24 已生成完成。」；`cfg.prompt || '继续'` 可經 register `--prompt` 覆寫前綴）；階段細節、要發邊支帶鏡號副本、要唔要停，全部由原對話收到後跑 `gate.mjs status` 按磁盤狀態同 SKILL 新流程自己判斷（二采／超分＝自動接落去；Gate 1／Step 1Z／最終預覽＝停等用戶）。`promptForStage()` 只留作舊版參考，現時唔會被呼叫；空轉缺口訊息已停用。只發訊息，唔上傳、唔改檔、唔審批、唔重抽、唔刪檔；之後由原對話裡的豆包自己按磁盤狀態續跑。stdout/stderr 寫 `<branch>\T-007\continueWatch.<at>.log`（每次發送獨立日誌）；每輪判斷寫 `state\continueWatch\watch.log`。
    - **常用指令**：`continueWatch.mjs status --all`（看每個對話監控狀態／判斷原因／已發次數）、`touch`（新一輪重設計時）、`watch-job --folder "<branch>" --job-id "<uuid>" --stage first --codes A1,A2 [--label "<名稱>"]`（登記唔經 shotQueue 的自訂／子鏡 TELA job；**唔准加 `--require-file` 等自建 watcher**；job 完成即自動發「继续」）、`unregister --folder "<branch>"`（除下登記）、`reset-sent --folder "<branch>"`（清已發記錄）。
    - **與鐵則 12 的關係**：鐵則 12 講要停等用戶的三個交付（Step 1Z、Gate 1、最終預覽）要發齊母版／副本＋報告＋摘要、發完即停；本條講每分鐘檢查，**只在一采／二采／超分（含完成批次）及人脸修复／残影修复的 TELA 完成時由本機監控在原對話發一次「继续」**；母版拼接、劇本審計版、完整成片完成唔再發「继续」。

15. **共用 TELA 隊列鐵則（2026-12-26 用戶定，不可違反）**：TELA WebUI（127.0.0.1:3002）係全機所有項目／session 共用嘅唯一隊列；所有 TELA 生成（一采、單鏡重抽、二采、超分）只准經正常渠道 `POST /api/jobs` 排隊（`shotQueue.mjs`／`telaGenerate.mjs`／`generateRefAsset.mjs` 已係正常渠道），只可輪詢自己提交嘅 job。**禁止**：① 呼叫 `/api/jobs/:id/cancel` 取消任何 running／queued job（包括自己嘅排隊 job）；② `DELETE /api/jobs/:id` 或改寫 TELA `server\data`／`outputs`；③ 直連常駐 `tela serve` 8765（`/v1/videos`、`/free` 等）繞過 3002 隊列插隊；④ `taskkill`／`Stop-Process`／`pkill`／重啟 TELA server 或 serve 進程（維護重啟只可等隊列完全空檔）；⑤ 改 TELA 設定（`/api/system/*`、`/api/config`、`/api/models/init-dir`）。隊列被佔用只可以等，唔可以清隊。技能腳本改動後必須跑 `node skills\T-telaPipeline\scripts\telaQueueGuard.mjs` PASS（掃描整個 skills 目錄確認冇上述危險呼叫）才可交付。

16. **白模 previz 影片鐵則（v2.1.0，2026-12-27 用戶定；R／G／T 全技能適用）**：**T-007 一采每一鏡都必須帶「本鏡白模 previz 影片」作 TELA 參考 `<Video 1>`**（先看白模確認機位／走位／時序，再渲染成片）。① 白模由 R 技能（`R-001/whitebox` 原片白模、`R-004/whitebox` 分鏡白模）或 G 系列（`G-003/whitebox` 分鏡白模）用同一支工具 `skills\T-telaPipeline\scripts\whiteboxPreviz.mjs` 生成（Blender Workbench 灰盒；角色用 3D 雕塑人台 v3（WaveSpeed 3D 對齊、全件同角色色）：`build` 男／女／neutral、姿勢庫 `pose`、關節關鍵幀 `rigAnim`、程序動作 `actions`（walk/run/wave/nod/breathe/idle）、手腳 IK `ik`、手型 `handShape`，舊 `rig:"legacy"` 可退回圓柱人；**產品／道具升級精細建模（2026-12-29）：用 `model` 預設（charger／powerbank／phone／laptop／tv／monitor／speaker／bottle／cup／can／camera／table／desk／chair／sofa／lamp／crate／door）或 `parts` 自訂多部件（倒角、接口、鏡頭、抽屜、椅背等；見 `references\whitebox-previz.md` §4.2），舊 box/cyl 道具自動倒角，唔好再只用單一長方盒代表產品**；**產品建模鐵則（2026-12-29 用戶定）：每次建模前必須完整閱讀產品資產卡／全部參考圖（多角度：正面／背面／側面／底部、實際尺寸、接口／插腳／按鍵／鏡頭位置與朝向），以實物尺寸比例建模；產品只可等比例縮放或按真實尺寸設置，禁止非等比例拉伸、壓扁、加厚、缺件或任何變形；白模出圖後須以直立／平放多角度核對外形及接口位置，確認無變形才可入 T-007 `<Video 1>`**；**場景家具座向鐵則（2026-12-31 用戶定，r55 SC02 教訓）**：`sets` 內 desk／monitor／tv／chair／sofa／lamp／table 等逐件按原片決定「靠邊幅牆＋朝向」——monitor／tv 屏幕面本地 +Y（`rz:180` 朝南面向南邊鏡頭）、chair 靠背本地 −Y（人面向 +Y）、`sets` model 的 `p[2]`＝底部 z（放枱面＝枱面 topZ）；`whiteboxPreviz.mjs --validate-only`／`--clay` 會自動警告「model 底面嵌入高盒體（貼錯牆／埋牆）」同「底部懸空」，出警告必須改 `previz.json` 重出 clay，逐件核對位置／朝向先可餵 image_edit 渲場景錨圖；逐鏡 `clips/<code>.mp4`＋`whitebox_master.mp4`＋`whitebox_manifest.json`；規範見 `references\whitebox-previz.md`）；**T 不生成白模，只使用**。② `shotPlanLib.mjs` 的 `buildShotPlan` 會自動把 `clips/<code>.mp4` 附到該鏡 `refs` 尾端（`item.whiteboxClip`）；每次 `shotQueue` 啟動以 `syncWhiteboxRefs` 從 segments.json 重新對齊 `shotQueue.json`，`--list` 每鏡顯示「含白模 <code>.mp4＝<Video 1>」／「無白模」。③ 白模影片不佔 9 張圖片名額（圖片 ≤9 張＝`<Picture 1..N>`；影片 ≤1 支＝`<Video 1>`，`telaGenerate.mjs` `assertRefBudget` 已按類型分開檢查）；**禁止**把白模 mp4 放進 `telaAssets\refs\`，亦禁止 >1 支影片。④ **正常一采一律同段一整段生成一個 storyboard job**（2026-12-27 修正）：逐鏡白模 clip 各自放在該鏡的 `shots[].refs`（TELA 服務端原生支援），同一個 job 內各鏡使用自己的圖片＋自己的白模 `<Video 1>`（每鏡本地編號），不再因逐鏡 refs 不同或多鏡 0 refs 退回逐鏡 job。**2026-12-27 再修：已移除每段 60 秒限制**——整片 ≤32 鏡時單一段 A＝全片，一采／二采／超分全部「整片一個 job」（>32 鏡才按分鏡邊界切多段，TELA 單次 storyboard 硬上限 32 鏡）。T-008 審計後有問題的鏡頭：≥2 鏡用 `--stage first --code A1,A7,A13 --force` 合成**同一個** storyboard job 批量重抽（每鏡 `chain:false` 不接上一鏡，完成後按各鏡 frames 拆回獨立片段；`writeStoryboardPlan` 的 chain 已改讀 `item.chain`，唔再硬寫 true），單鏡或 `--temporal` 仍走單鏡路徑（同樣帶本鏡白模）。**二采／超分不附白模**（源＝上一階段母版，照原流程）。⑤ 提示詞（`R-005`／`G-004` 的 `h3.cn`／`h3.en`／`prompts/<code>.txt`）每鏡必須有白模參考句提及 `<Video 1>`（寫法見 `references\whitebox-previz.md` 第 6 節；`np.txt` 加禁照抄灰模色／灰盒造型負面詞）。⑥ `shotQueue --stage first` 缺白模的鏡**自 2026-12-28 起直接 FAIL、不再只警告**（舊項目／純文字路人鏡亦須補齊白模或經覆蓋硬閘通過）；以 `whitebox_manifest.json`＋`whiteboxAudit.json`（`result:"PASS"`；**2026-12-30 起另必須有 `blockingAudit` 與 `transitionAudit` 兩段 `status:"PASS"`＋逐鏡／逐相鄰鏡全部 PASS＋證據格存在**，見鐵則 21）為白模齊備憑證，並必跑 `storyboardCoverageCheck.mjs`（見鐵則 19），Step 0.5 要核。⑦ 白模只做灰盒預演：**不是**成片美術、**不取代**場景錨圖新流程（r15，只 A／B 兩角位）；**已廢止的 360° 白模環視影片／equirect 全景不在本條範圍，繼續禁用**。 ⑧ **人台 v3＝WaveSpeed 3D 對齊、只用 3D 白模（2027-01-02 用戶定）**：白模人台預設 `rig:"mannequin"` 已升級 v3——光滑放樣四肢／軀幹（voxel remesh 融接：盆骨＋臀／胸廓／頭）＋同色關節球（肩／肘／腕／膝／踝）＋蛋形光頭（**無十字線**，只有細鼻楔／下巴）＋每指兩節手指＋流線型腳；**全部件同一個角色色**（顏色只用嚟標明邊個顏色係邊一國／邊個角色）。**已移除** depth／silhouette／line sidecar look（`--looks`／`--shade` 同 `whiteboxDepthQa.mjs` 已刪）——只用 3D 白模 `clips/<code>.mp4` → `<Video 1>`；保留 `--batch-size`（預設 8 鏡／Blender 進程）同 `--list-poses`。詳見 `references/whitebox-previz.md` §2.1。

17. **審計失敗蒸餾・生成前陷阱預檢鐵則（v2.2.0，2026-12-27 用戶定）**：把歷史 T-008 FAIL（alienScience60sV2 r1–r13）與用戶反饋蒸餾成上游防呆規則，全文在 `references\auditFailureDigest.md`（v1.0.0）。所有經本技能入口的生成，**Step 0.5 入口預檢必須加跑 §7 Pitfall Gate 16 條（P01–P16）**，結果寫入 `<branch>\T-007\preflightAndCompliance.json` 的 `pitfallGate`（`items[]`／`result`），`PASS` 或 `FIXED` 才可提交 `shotQueue`；與 A–F／十道硬門／六雷區／白模檢查並列，不可互相取代。寫分鏡看 §3（S1–S12）、資產看 §4（A1–A7）、逐鏡提示詞看 §5（H1–H8 鎖句）與 §6（grep 清單）、審計對賬看 §8。任何 T-008 FAIL 修復時，先改上游對應欄位／鎖句再重抽，不得只重抽同一句撞運氣。 重抽時全部 FAIL 鏡必須用同一個 shotQueue 任務一次過批量重抽（--stage first --code A,B,C --force，逗號分隔 → 合成 1 個 Tela storyboard job；二采／超分同樣 --stage second|upscale --code A,B,C --force → 同階段多鏡合成 1 個 job，見鐵則 26），禁止逐鏡分開提交（2026-12-31 用戶定）。
18. **人臉修復（facefix）硬限制（2026-12-27 用戶定；2026-12-29 補品質回退）**：① 只准修 T-008 審計判出有問題的分鏡，**必須用 --plan <subShotPlan.json> 指定**（由 subShotPlan.mjs --codes <問題鏡> 產生）；**冇 --plan 直接報錯拒絕**，整片人臉修復及自動切段拼接已停用。② **每個分鏡（計劃 item）必須嚴格少於 60 秒（@24fps <1440 幀）**，等於或超過 60 秒一律報錯拒絕（計劃區間、切出片段幀數、/api/face-mask 掃描幀數三重把關）。③ 已停用生成指令 --faceFix 自動整片修臉（一用即報錯）；生成後只准 人臉修復 --plan 修問題鏡，subShotConcat.mjs 只替回該鏡區間，其餘畫面與原音軌保留。④ **facefix 屬可選修復，不是默認必做**：中景／遠景小臉、遮擋、快速動作或光線不足時曾出現臉型變形、五官位移、不像 `Cxx`／`Cxx_FACE` 參考圖（fullPowerCharger v3.19 教訓，最終取消全部修臉、回退未修二采母版超分）。使用前必須先做單鏡小樣 A/B 對照角色與臉部錨圖（臉型、五官比例、身份一致、無邊緣接縫）；一見變形／身份漂移／接縫即停用並回退原母版，不得層層再修、不得覆寫已通過的 `master_first`／`master_second`／`master_upscale`；報告如實寫「未採用人臉修復（原因）」。用戶要求「唔好修／直接超分」時立即停用 facefix 並以未修母版走超分。

18. **已知退回問題前置避坑（r44，2026-12-27 用戶定；G／R／T 全技能適用）**：本專案（`douyin-7720481542534991138` 9:16 充電器短片）T-008 曾退回問題＋用戶指出的問題（T2VA 路人假、爆炸星芒／時序早／殘留／混色、插牆外露／第二件／展示座多件、台詞讀音、畫面文字、場景錨等）已蒸餾為 `references\knownIssuesPrevention.md`。**這不是事後審計清單，是上游生成前必須內化的規則**：分鏡階段（R-004／G-002／V-003）先填 §5「r44 前置避坑表」；提示詞（R-005／G-004／V-005）逐鏡照 §2 八組鎖模板寫齊——所有含人類鏡（含路人／群演）必寫 `LIVE-ACTION REALISM LOCK`＋逐鏡 `REALISM (CODE)`（無人類鏡不套人類規則）；爆炸鏡寫積雲形狀／每人單一純色／身體中心／幀級時序／頭到鞋吞沒／延續殘霧；產品鏡三態鎖＋插腳全沒入／單件／無手機／展示座空（如適用）；台詞易混字拼音＋speech window；smoothness；no-text；scene geometry。正面禁用 §3 黑名單詞（`radial fan, radially, starburst, spiky, petals, pinwheel, bright core, seed core, glowing core, fireball, freeze, frozen, exact synchrony` 等，只准放 negative）；正面不寫否定句（`no phone / no second charger` 放 negative）。T 入口 Step 0.5 必按 §4.5 逐鏡核並記入 `pitfallGate.r44KnownIssues`；未 PASS 不得提交生成。每次新退回先入本文件、再改技能、再生成。

19. **目標分鏡全集覆蓋硬閘（v2.3.0，2026-12-28 用戶定；R／G／T 全技能適用）**：背景＝`alienScience60sV2` r15 一采只有 19 鏡，T-003 的 SH08–SH12（充電器內部 5 鏡）在白模 spec／clips／`whitebox_master.mp4`、逐鏡提示詞、`shotQueue.json`、審計、母版全部消失；舊 `auditIntegrityCheck.mjs` 只遍歷「已入佇列且 done」的鏡，沒有對 T-003 全集，所以自洽 PASS。用戶要求：**審計一定要對比目標分鏡是否全部出現，少一鏡即 FAIL；白模視頻同樣必須覆蓋全部分鏡**。① 新增腳本 `skills\T-telaPipeline\scripts\storyboardCoverageCheck.mjs`：以 `T-003/storyboard60s.json`／`storyboard.json`／`R-004/storyboard*.json` 的 `shots[].id` 全集（順序）為唯一 truth；核（a）白模 `previz.json` `shots[].shotId` 逐一覆蓋全部目標分鏡（不重複、不缺、不多、`frames` 為 `5+17k`、`defaults.handheld=0`、每鏡 `camera.handheld=0`）；（b）`whitebox_manifest.json` 覆蓋全部目標鏡、`allClipsPresent=true`、`failedCodes=[]`、`totalFrames`＝Σ 全鏡 frames、逐鏡 frames 相符；（c）逐鏡 `clips/<code>.mp4` 存在且 ffprobe 實測幀數＝spec frames；（d）`whitebox_master.mp4` 存在、實測幀數＝Σ 全部目標鏡 frames、manifest `masterFrames`／`masterSha256` 相符；（e）`whiteboxAudit.json` 存在且 `result`／`verdict` 為 PASS／FIXED，若記 `totalFrames`／`masterSha256`／`shotOrder`／`items[].verdict` 必須與現行 spec／master 相符（改白模未重審＝FAIL）；**2026-12-30 起另必須有 `blockingAudit`（逐鏡站位／朝向／左右／無鏡像）與 `transitionAudit`（逐相鄰鏡轉接）兩段 status PASS、逐鏡／逐對全部 PASS＋證據格存在（見鐵則 21）**；（f）`shotQueue.json` `items[].shotId` 按順序＝目標分鏡全集（缺／多／重複／順序錯皆 FAIL）、每鏡 `frames`＝spec frames、`whiteboxClip` 與 `refs` 內本鏡白模 clip 存在（`<Video 1>`）且實測幀數相符、`promptFile` 存在非空且含 `<Video 1>`＋白模參考句（`WHITEBOX PREVIZ REFERENCE`／`白模預演參考`）；（g）scope=all 另核 `T-007/masters/master_<stage>.json` `mode=perShotConcat`、`clips[]` 鏡序＝目標分鏡全集、每鏡 frames＝spec、clips 合計＝白模全集 Σ frames、報告 `expectedFrames`／`actualFrames` 與實際 `master_<stage>.mp4` 實測幀數一致。任何一項 FAIL → `overall=FAIL`，報告寫 `<branch>\T-008\storyboardCoverage_<stage>.json`。CLI：`node skills\T-telaPipeline\scripts\storyboardCoverageCheck.mjs --folder "<branch>" --stage first --scope whitebox|production|all`（exit 0 PASS／1 FAIL）。② **接入硬閘順序（缺一不可）**：白模生成 `whiteboxPreviz.mjs`（渲染前先跑 `checkWhiteboxSpecCoverage`，spec 未覆蓋全集即 exit 1 不渲染；`--validate-only`／`--dry-run`／`--stills` 亦檢；渲染後再核 clips／master 實測幀數；`R-001/whitebox` 原片白模除外）→ 一采前 `shotQueue.mjs --stage first`（缺白模 clip 直接 FAIL，不再只警告；`--auto` 與 `--code … --force` 前跑 `scope=production` 覆蓋硬閘，FAIL 不生成）→ T-008 `auditIntegrityCheck.mjs`（先跑 `scope=production`，覆蓋 FAIL → `auditIntegrity.overall=FAIL`，即使已入佇列鏡逐鏡 PASS 也不能整體 PASS；報告含 `storyboardCoverage` 摘要）→ `shotConcat.mjs --stage first|second|upscale --segment all`（含 Step 1Z `--skipAuditGate`：拼接前 `scope=production` FAIL 不拼；拼接後 `scope=all` 用本次實際 `masterFile`／`masterReport` 核 clips 鏡序／合計幀數／母版實測幀數，FAIL exit 1；`--allowPending`／`--replace` 預覽除外）→ `gate.mjs deliver`／`record`（正式階段 `scope=all`；`review` 用 `scope=production`＋當次母版；覆蓋 FAIL 不得記錄交付／不得記 Gate 通過）。③ **白模改動同步順序**：改 `previz.json`（加減鏡／改 frames／走位）→ `whiteboxPreviz.mjs`（spec 預檢→渲 clips→重拼 `whitebox_master.mp4`→重寫 manifest）→ 重做白模視覺審計並更新 `whiteboxAudit.json`（PASS/FIXED＋新 `totalFrames`／`masterSha256`／`shotOrder`）→ 同步 `shotQueue.json`（`frames`／`whiteboxClip`／`refs`／`promptFile`／`segments`）→ 跑 `storyboardCoverageCheck.mjs --scope production` PASS → 才可一采。④ 本條約束 R／G／T 全部技能：凡分鏡白模、逐鏡提示詞、`telaAssets`、`shotQueue`、審計、`shotConcat`、Gate 皆以目標分鏡全集為準，不得再以「已入佇列的鏡」作為 universe；細節見 `references\whitebox-previz.md` 第 8 節。⑤ 每次改動本條相關腳本或文件後必須即時 `syncAllSkills.mjs --once`（GitHub＋各豆包技能目錄鏡像）並在交付摘要列明新增節點／順序／審計／同步。

20. **重抽後「自動審計 → 自動合併母版」（v2.4.0，2026-12-30 用戶定；2027-01-02 修：母版拼接唔再發「继续」）鐵則（R／G／T 全技能適用）**：背景＝重抽鏡出片後如果冇人做 T-008 審計，母版永遠唔會重拼；由 `skills\T-telaPipeline\scripts\autoFinish.mjs` 自動收口，計劃任務 `TELA-AutoFinish` 每 2 分鐘跑 `scan`：
    - **觸發條件**：某階段全部鏡頭 `status=done` 且檔案存在，但（a）有鏡頭未審計 PASS 或（b）母版不存在／早於最後鏡頭；並且該分支**無 `shotQueue`／`telaGenerate`／`secondBatch` 進程、無審計代理在跑、內容檔（忽略 log／autoAuditTask.md／bg／plans）靜止 ≥ `--quiet`（預設 600 秒＝10 分鐘）**。生成中、有其他代理在跑時一律不動。
    - **動作 A（有待審鏡頭）**：寫 `<branch>\T-007\autoAuditTask.md` 任務書（讀 SKILL Step 2／`references\audit-guide.md`／knownIssuesPrevention，證據過期先跑 `prepareAudit.py --asr`（粵語加 `--asrModel large-v3-turbo --asrLanguage yue`），逐張 Read 看 sheets、逐項核、寫 `auditFindings.json`＋`renderAuditReport`、最後跑 `auditIntegrityCheck.mjs`），再用豆包 CLI 起一個**獨立審計代理**（`<branch>\T-007\bg\auto-audit-<stage>-<id>.cmd`，經 `launchHidden.vbs` 隱藏啟動，日誌 `<branch>\T-007\autoAudit.log`）。代理**只准做審計**：禁止合併母版、禁止發訊息、禁止 `gate.mjs deliver/record`、禁止 `shotQueue --approve`、禁止重抽改提示詞改隊列。同一缺口（階段＋待審鏡頭＋鏡頭 mtime）最多重試 `--maxAttempts 2` 次，耗盡即交回原對話。
    - **動作 B（審計全 PASS、母版過期）**：**先跑 `auditIntegrityCheck.mjs --folder "<branch>" --stage <stage>` 刷新 `T-008\auditIntegrity_<stage>.json`**，再跑 `shotConcat.mjs --folder "<branch>" --stage <stage> --segment all`（母版保持乾淨、自動出帶鏡號副本）；合併失敗即記錄並交回原對話。**（2026-12-31 修：唔刷新就拼會拿到舊完整性報告——g15 四鏡 findings 04:22 已 PASS、報告 04:23 才更新，04:20 拼母版就誤判 A27／A28 FAIL，觀感就係「審計都完成但母版一直唔拼、又唔發繼續」。）** **同一條失敗原因只退避 5 分鐘**（2026-12-30 由 30 分鐘縮短，用戶「不要再卡住」）：補好提示詞／白模閘／審計之後最多 5 分鐘就自己重拼，唔會因為舊版長時間退避而「看起來卡死」；連續同一條錯誤只寫一次 log，避免刷滿 `autoFinish.log`。
    - **動作 C（合併成功）**：完成母版拼接即可。**2027-01-02 用戶定：continueWatch 只喺 TELA 生成完成時發「继续」，母版拼接完成唔再通知原對話。** **動作 D（代理判 FAIL 或重試耗盡）**：記錄狀態；唔再經 continueWatch 發「继续」（只認 TELA 生成完成）。
    - 新手動指令：`node skills\T-telaPipeline\scripts\autoFinish.mjs status`（看每個階段缺口／代理狀態）、`scan --dry-run`（只看判斷）、`scan --folder "<branch>"`（立即收口該分支）、`reset --folder "<branch>"`（清自動審計記錄）。所有涉及生成的動作仍受鐵則 15（共用隊列）約束：本腳本不取消 job、不殺進程、不改 TELA 設定，只讀檔、排隊、拼接。

21. **白模影片站位／鏡頭轉接審計硬閘（v2.6.0，2026-12-30 用戶定；R／G／T 全技能適用）**：背景＝`alienScience60sV2` 二采 A6／B2／B4／B6／B12 外星人 C01 站位漂移被用戶退回（「應像 A2、A4 的站位才對」）：舊白模 clip 本身畫錯站位（C01 在床頭櫃左邊面向鏡頭），舊 prompt 也寫錯左右，TELA 一采跟白模錯位、二采 canvas 精修更把錯位鎖實。用戶定：**白模的意義就是場景和人物站位不再漂移；白模影片必須先完整了解劇本和分鏡，再逐鏡嚴格審計場景＋人物站位＋鏡頭轉接，全部 PASS 才可入 T-007 `<Video 1>`；未 PASS 不得生成**。① `whiteboxAudit.json` 除原 `result` PASS／FIXED、`totalFrames`、`masterSha256`、`shotOrder`、`items[]` 外，必須有 `auditBasis`＋兩段（詳見 `references\whitebox-previz.md` §5.1／§5.2）：
    - **`auditBasis`（審計前提，不可跳）**：`scriptFiles[]`（全部劇本檔，至少 1 個、檔案存在）、`storyboardFiles[]`（全部分鏡檔，至少 1 個、檔案存在）、`blockingLockFiles[]`（站位鎖／Space Map／場景鎖，至少 1 個、檔案存在）；`readFullScript:true`、`readFullStoryboard:true`；`scriptReadSummary`／`storyboardReadSummary`／`blockingLockSummary` 非空（寫出完整讀完後掌握的場景、人物關係、逐鏡要求與本段劇情）。**審計者必須先完整 Read 全部劇本（場次／對白／動作）＋全部分鏡（鏡序／compositionLock／轉場）＋站位鎖，未完整讀完不得開始判白模 PASS；只讀摘要、只抽看幾鏡、只看單鏡分鏡 → 審計無效。**
    - **`blockingAudit`**：`status:"PASS"`＋`shots[]` 逐一覆蓋全部 spec 鏡（`code`／`shotId` 對上，不重不漏）；每鏡 `verdict:"PASS"`、`sceneVerdict:"PASS"`、`characterVerdict:"PASS"`；`scriptBasis`（對應劇本場次／對白／動作）、`storyboardBasis`（對應分鏡鏡號＋compositionLock）、`sceneCheck`（場景核對：幾何／家具擺位／道具／左右錨點／有無多餘或缺失）、`characterBlocking`（人物站位核對：誰在何處／面向何處／距離與相互關係／是否入畫）、`cameraSide`／`positionOnScreen`／`facing`／`leftRightCheck`／`notes` 全部非空；`anchorMatch:true`、`notMirrored:true`、`evidenceFrames` ≥2 張（首／中／尾格，檔案存在於 `<whitebox>\qa\audit\` 或相對路徑）。逐鏡對 `SCENE_BLOCKING_LOCK.md`／Space Map／本鏡 canonical anchor 錨圖核，不得只對 storyboard 自證；反打／OTS 必須按反打錨圖核左右（例 SC01 反打 A＝木床頭櫃／壁燈／牆插左中、百葉窗右後、C01 站床頭櫃實際右側＝畫面右側面向左，床不入畫）；主視角與反打不可混用同一套左右。
    - **`transitionAudit`**：`status:"PASS"`＋`transitions[]` 逐一覆蓋 spec 相鄰鏡每一對（共 N−1 對；N=1 時可空）；每對 `from`／`to` 對得上、`verdict:"PASS"`、`sameAxis:true`、`screenDirectionMatch:true`、`gazeMatch:true`、`positionContinuity:true`、`actionContinuity:true`、`noUnintendedMirror:true`、`notes` 非空、`evidenceFrames` ≥2 張（前一鏡尾格＋後一鏡首格，檔案存在）。核 180° 軸線、角色位置／視線／面向／動作階段／道具狀態接得上，無跳軸、無無故鏡像、無瞬移、無未設計的尾幀接首幀。
    ② **證據包工具**：`node skills\T-telaPipeline\scripts\whiteboxVideoAudit.mjs --folder "<branch>"` 逐鏡抽首／中／尾格到 `<whitebox>\qa\audit\`，並寫 `<whitebox>\qa\audit\whiteboxAudit.addon.template.json`（所有 code、相鄰 transition 對、evidenceFrames 及找到的 scriptFiles／storyboardFiles／blockingLockFiles 已填；verdict 初始 PENDING）；審計代理**先完整 Read 全部劇本＋全部分鏡＋站位鎖並填 `auditBasis`**，再逐張 Read 白模證據格，逐鏡填 `scriptBasis`／`storyboardBasis`／`sceneCheck`／`characterBlocking`／`sceneVerdict`／`characterVerdict` 及 `blockingAudit`／`transitionAudit`，全部 PASS 後貼入 `whiteboxAudit.json`。③ **硬閘**：`storyboardCoverageCheck.mjs --scope whitebox|production` 已核 `auditBasis`（缺段、劇本／分鏡／站位鎖檔不存在、`readFullScript`／`readFullStoryboard` 非 true、摘要空白 → FAIL）＋`blockingAudit`／`transitionAudit`（缺段、status 非 PASS、有鏡或轉接漏／PENDING／FAIL、`sceneVerdict`／`characterVerdict` 非 PASS、必要文字欄空白、flags 非 true、證據格不存在 → `overall=FAIL`、exit 1）；`shotQueue --stage first` 即拒生成（`R-001/whitebox` 原片拆解白模除外）。④ **修正順序**：審計 FAIL → 改 `previz.json` 該鏡 `cast[].p/face`、`anim`、`camera.keys`、`sets` 或反打機位 → `whiteboxPreviz.mjs --shots <code> --resume` 重渲 → 重抽 evidence、重審 PASS → 同步 `shotQueue.json` → 才可一采；**禁止**明知白模 clip 錯站位仍照送 `<Video 1>` 再用 prompt 補救；亦禁止用錯站位白模 clip 做二采 canvas 源。⑤ 白模改動後必跑 `storyboardCoverageCheck.mjs --scope whitebox`，未 PASS 不得入 T-007；本條改動即同步 GitHub＋鏡像（`syncAllSkills.mjs --once`）。
⑥ **閘位定位（2026-12-30 用戶定，唔好再擺錯位）**：白模 blocking／transition 審計屬**生成前**硬閘——`shotQueue --stage first`／`telaGenerate` 派發前硬檢，未 PASS 不得生成；但某階段**已經用戶 approve**（`shotQueue.json` 的 `approvals[stage].approvedAt` 存在）時，`shotConcat` 重拼該階段母版只作復原既有成果，**不得**再被事後補審的白模 FAIL 卡死（外星人一采母版曾因此被擋整晚、每分鐘刷一次同一個 FAIL）。此時 `shotConcat` 自動把白模閘降級為警告（`⚠ 白模審計未 PASS，但 first 階段已 approve → 只警告、不阻斷母版重拼`），FAIL 仍完整寫入 `T-008/storyboardCoverage_whitebox.json` 與 `whiteboxAudit.json` 供追因；一采若仍要重抽／新增鏡，白模閘照舊硬擋。

22. **自動化鏈路只信磁盤客觀產物鐵則（v2.7.1，2026-12-31 用戶定；R／G／T 全技能適用）**：背景＝四項目同時出現「審計完成但原對話一直卡、繼續通知亂發／重複發、審計會話掛 `[STALE]` 刪唔到、審計全 PASS 但母版唔重拼、**未生成完就發『继续』**」。逐層追到七個死因，全部係**自動化判斷用錯依據**，已在腳本層修好（詳見 `references\knownIssuesPrevention.md` §G2 AUTO-1～AUTO-10）：
    - **① 唔准用「有冇進程／有冇 spawn」做進度判據**：進程在 ≠ 在做（模型長思考、等 SSE 時 CPU 一樣低）；進程冇 ≠ 已完成（CLI `auth_unavailable` 一斷，客戶端即退，服務端 turn 仍停在 `in_progress`，assistant 內容空白）。判斷一律讀 findings／integrity／母版 mtime＋sha／`deliveryState.json`／`shotQueue.json`。
    - **② CLI 斷連會留死 turn**：`continueWatch.reconcileSent()` 先以日誌有冇 `SSE_FULL_MSG_NOTIFY`／`im_task_started` 判 `delivered`；若只係 `auth_unavailable`／`任務已停止`／`運行時與共享服務` 而**未送達** → 記 `failed`（附 why）可重試；若**已送達** → 只記 `status='delivered'`／`execStatus='auth_failed'`，同一簽名永久不重發。CLI **冇** stop／cancel；2027-01-02 起有新未送達批次時，`continueWatch` 可受控終止同一原對話舊 `--resume` 進程樹（見鐵則 13.2e），舊已送達簽名保持 delivered/interrupted 不重發。
    - **③ 看門狗唔可以單次採樣判卡死**：`cliWatchdog.findHungCli()` 必須**兩段採樣**（間隔約 25 秒），同一 pid CPU 增量 ≤2 秒才算卡死；否則正常長思考會被殺，殺完又多一個死 turn。
    - **④ 發「继续」必須有結果校驗＋送達與執行分開**（2027-01-02 定；每次發送獨立日誌檔）：`spawnContinue()` 每次發送寫自己一個 `T-007\continueWatch.<at>.log`（開頭 `[continueWatch <at>] SEND stage=… sig=…`，合批時多個 signature 共用同一次發送與同一日誌），CLI stdout/stderr 亦重定向去該檔；`reconcileSent()` 讀 `entry.logFile`：以 `SSE_FULL_MSG_NOTIFY`／`im_task_started` 判 `delivered=true`（之後永久按簽名去重，就算 `cli_task_finished` 非 ok 或 turn 被打斷都唔重發，只更新 `execStatus`）；`cli_task_finished code=ok` 記 `done/done`；未送達嘅非 ok／`auth_unavailable`／日誌缺失 >5 分鐘 → `failed` 可重試；>20 分鐘無 finished 且原對話冇 `--resume` 進程（`liveResumeProc()`）才記 `stuck`；`sentEntryNotified()` 認 `delivered=true／done／delivered／interrupted／spawned`（乾跑／未送達 failed／stuck 不算）；同一簽名 3 次未送達失敗 → 停手等人工，但唔阻塞其他新簽名（外星人「總結並蒸餾到 SKILLS」期間仍被催就係呢個）。同一輪多個未送達階段完成 → `continuePromptForBatch()` 合併成一條「继续，二采 …，超分 … 已生成完成。」只發一次。
    - **⑤ 審計狀態必須回寫**：`reconcileQueue.mjs` 規則 4——`status==='done'` ＋ findings 存在 ＋ findings mtime 不早於片 mtime（容 1s）＋ verdict 含 PASS|FAIL → 寫 `stages[stage].audit={status,verdict,dir,finishedAt,source:'findings'}`；唔准再出現「findings 早已 PASS、shotQueue 仍待審」。
    - **⑥ 審計會話 findings 齊就唔該再掛 `[STALE]`**：`auditSession.findingsAllDone()` 逐鏡查 findings；齊則標題改 `[DONE]`、`status='done_orphan'`，`reap` 對 `stale || done_orphan` 每輪重試刪除。spawn prompt 必附收尾合約：**寫完 findings 即輸出 3 行摘要並立即結束本輪**，不得再開工具或等輸入（否則 turn 永遠唔收，會話永遠刪唔到）。
    - **⑦ 母版拼接前必刷新完整性報告**：見鐵則 20 動作 B。`shotConcat` 的完整性硬閘判定改**大小寫不敏感且排除 FAIL**、sha 比較轉小寫，錯誤訊息必須帶 `overall／shot verdict／fails`，唔准再出現「overall=PASS 但話你 FAIL」的自相矛盾輸出。
    - **⑧ 媒體交付留在原對話：完成發「继续」→ 原對話自己把帶鏡號副本＋報告發給用戶**（2026-12-31 用戶定，最終版）：舊結論「CLI 只能發純文字、副本一律由控制台代發」**係錯的**——當年真正原因係把成片直接發、**檔案太大移動端打不開**，唔係冇能力發卡。正式流程（**2026-12-31 用戶最終定案：全自動——腳本只喺生成完成後發一次「继续＋簡短完成摘要」**）：①TELA 某階段全部鏡真正出片 → `continueWatch` 在原對話發**一次「继续」＋簡短完成摘要**（例：「继续，一采 A13、A28 已生成完成。」；唔附交付提示／審計指示）；②原對話收到即**同一輪內全自動做落去**：T-008 審計（**只審已出片／已 reconcile 為 `done` 而未 PASS 嘅鏡；分批生成時完成一批先審一批，唔等其餘批次；同一批內不限鏡數一次過審全部未審鏡**）→ **全鏡 PASS → 直接 `shotConcat --stage <stage> --segment all` 拼母版 → 自己發帶鏡號副本＋`T-008\gate\<stage>\gateReport.md`（＋代表 auditReport.html）＋`gate.mjs deliver`**（等用戶「通過」，之後照 Gate 流程）；**有 FAIL → 逐鏡整理審計報告問題、改上游（提示詞／白模／refs／分鏡）→ 用同一個 `shotQueue --stage <stage> --code <全部FAIL鏡，逗號分隔> --force` 任務重抽 → 提交後該輪可結束**，重抽出片後 `continueWatch` 自動再發「继续」→ 回②再審。**唔准審完（`auditFindings.json` 全部落檔）就停手等系統再發**——系統只會喺生成完成（簽名變咗）時再發，審完唔交付／唔重抽就會卡死（2026-12-31 偷電事故）。發送五步：先 `manage_environment get_current` 取本對話 `project_directory`（每輪會變）→ 把 mp4／報告複製入去 → `<RichMediaCard>` 發本地絕對路徑、`present_files` 發報告 → **唔准壓縮** → 唔准只給路徑／短鏈／假裝已發。**逐階段交付（2026-12-31 用戶更正）**：唔係一次過叫原對話列晒五項清單，而係**到咗邊個階段就只發嗰個階段嗰樣**——台詞審閱版階段只發台詞審閱版（帶鏡號，G 系列＝劇本生成技能的台詞審閱版）＋三欄台詞表；一采完成只發一采帶鏡號副本＋一采審計報告；二采、超分、完整成片同樣各發自己嗰份帶鏡號副本＋該階段報告。其他階段未到就唔好發。**⚠ 2027-01-01 新流程覆寫（優先）：二采／超分唔再逐階段發用戶（＝自動關卡，全 PASS 自動接落去）；會發帶鏡號副本畀用戶嘅只有 Step 1Z 台詞審閱版、Gate 1 一采、同最終預覽（超分帶鏡號副本＋帶 BGM 帶鏡號副本一次過發，加封面＋報告）；用戶講「通過／交付／成片」後發乾淨冇鏡號 `final_master.mp4`。見鐵則 12／13 同 gate-protocol.md。**
    - **⑨ 交付判定唔可以用母版 sha 相等**：`shotConcat` 拼接非確定性，同一鏡頭集重拼一次 sha 就變。`continueWatch.evaluateStage()` 改判「sha 相同**或** 交付記錄總幀數＝本階段鏡頭幀數總和」；`decide()` 加專案終態閘：**T-009 final 已交付即永不再自動發「继续」**（要發用 `--force`），唔再靠人手寫 `continueHold.json` 才靜得落。
    - **⑩ 「有沒有在生成」一定要問 TELA 佇列，唔准只看本地進程**：`shotQueue` 進程提交整段 job 後就退出，生成在 server 側照跑幾個鐘（漁兵衛 `36b75b92` 30 鏡 running 74% 期間，`activeTelaProcesses()` 一個進程都見唔到 → 06:12 誤發「二采全部鏡頭已出片，但 30 鏡未審」）。`evaluateStall()` 在「無本地進程」之後**必再查 `telaActiveJobs(branch)`**：讀 `data\jobs.json`（mtime 緩存），以①shotQueue 內 jobId②**提示詞指紋**（job 首鏡 prompt 頭 3000 字含本分支 `<階段>/telaAssets/prompts/*.txt` 前 60 字；整段 `--force` 重跑唔會回寫 jobId，只靠 jobId 一定漏）雙判據認領歸屬，命中 running／queued／processing → **「仍在生成，不發」**。排查用 `node continueWatch.mjs jobs`。
    - **⑪ 暫封（hold）必須兩邊都讀**：`T-007\autoAudit.hold`（`{stage|all, until, why}`）原本只有 `autoFinish` 讀，`continueWatch` 完全唔知 → 明知二采片判作廢待重跑，仍然催「請續做 T-008 審計」。現 `decide()` 開頭同時讀 hold 建 `holdStagesAuto`（未過期才生效）：被封階段**唔會**進「母版已完成未發」候選，`evaluateStall()` 命中時記「被 autoAudit.hold 封住（why）→ 本輪不發」。
    - **⑫ 「真的生成完」才准算完成**：`stages[stage].status==='done'` **唔可以單獨作準**。`shotReallyProduced()` 三項交叉核對：①冇 `voided` 標注；②該鏡 jobId 對應 job 已 `completed`（running／queued／failed 一律唔算）；③片段 mtime ≥ `job.startedAt − 10min`（**用 startedAt 唔用 finishedAt**：一個 job 出多鏡時，前段鏡必然早於 job 完成時間，用 finishedAt 會誤殺好片）。任何一項唔過 → 該鏡唔計 done、`evaluateStall()` 直接記「仍有鏡頭未真正出片（code：原因）」→ 唔發「继续」。`reconcileQueue` 規則 2 同步改用它，且 **`voided` 永不入回寫候選**（TELA job 無此狀態，夾硬回寫只會把作廢片重新標 done）。
    - **⑬ 作廢／過期一定要留標注**（用戶：「已經過期的必須要有標注，以免之後重複發生問題」）：①階段作廢 → `node stageState.mjs void --folder <分支> --stage first|second|upscale (--all|--codes A1,A2) --why "…"`，寫 `status:'voided'`＋`voided:{at,why,by,jobId,file,frames,hadAudit}` 並 append `shotQueue.voidedLog`（保留 50 條）；`shotConcat` 只認 `done`，故作廢階段自動拼唔到母版。②hold 過期 → `continueWatch` 每輪讀到已過期 hold 即寫 `expiredAt／expiredNote`（手動可用 `node stageState.mjs expire-holds --all`）；`list` 會標 `[有效]／[已過期·已標注]`。真片重跑落地後由提交端／reconcile 覆蓋回 `done`，標注連同 `voided` 欄位一併清走。

23. **武戲預設觸發鐵則（v2.8.0，2026-12-31 用戶定；R／G／T 全技能適用）**：用戶講「**打斗戏／打鬥戲／動作戲／动作戏／武戏／武戲**」＝**TELA 生成一律用武戲預設（`scene=action`）**，不是 balanced。一采＝`sampler=er_sde`、`steps=15`、`cfg=1`、固定 knots `1, 0.99, 0.975, 0.95, 0.915, 0.87, 0.81, 0.735, 0.645, 0.545, 0.435, 0.325, 0.22, 0.13, 0.055, 0`（16 節點＝15 步；server 有 knots 就不看 steps）；二采＝`er_sde`、`3 步`、`cfg=1`、`denoise=0.75`（0.92 MP）。**`shotQueue.mjs`／`telaGenerate.mjs`／`segmentQueue.mjs`／`secondBatch.mjs` 的 `--scene` 默認都是 `balanced`——一采、二采、重抽、批量全部要顯式帶 `--scene action`**（唔傳＝靜靜退回 balanced）。注意 `telaGenerate.mjs` 對 `scene=action` 已全面對齊 TELA WebUI 武戲預設：除 sampler／steps／knots／cfg（一采）＋二采 sampler／denoise 外，仲會自動帶 `stepCache=off` 及 `windowFrames=最長鏡幀數`、`windowOverlap=0`（＝WebUI `windowPreset=single` 整鏡一窗；`stepCache=taylor` 只留給 balanced）；二采 clone 一采 request 自動繼承。唯一例外：`--temporal`（殘影修復）因引擎守衛與 windowFrames 互斥，只改 `stepCache=off`、唔傳 windowFrames。

24. **武戲殘影優先判定鐵則（2026-12-31 用戶定；T-008 必做）**：用戶：「T-008 中的設計，特別是打鬥戲，很多時候都因為殘影而 FAIL，所以需要先着重檢查，如果是殘影需要使用殘影修復功能進行修復。」**武戲（`scene=action`）／打鬥戲審計判 FAIL 前必須先做「殘影優先判定」（`references/audit-guide.md` 步驟 3.15）**：逐幀看原幀，確認係唔係快速運鏡／快速動作造成嘅時序殘影（半透明重影／多輪廓／拖尾／鬼影／拉絲／動作過快變形）→ **係（且非 VFX 特效鏡）＝`repairRoute:"temporalRepair"`，直接走殘影修復** `node T-telaPipeline/scripts/temporalRepair.mjs --folder "<branch>" --codes <code> --reason "殘影/拖影/動作過快變形"`（＝`shotQueue.mjs --stage first --code <code> --force --temporal auto_adaptive_4x`），修完複審該鏡，**唔好當普通 FAIL 去改上游＋重抽**。**唔算殘影（唔可入 temporalRepair）**：正常快門 motion blur；錨點 bleed（首幀＝上一鏡尾幀／尾幀＝下一鏡首幀 → 普通批次重抽 chain:false）；VFX 特效鏡（爆炸／煙塵／粉塵／粒子／火光／碎片／CG → `detectVfxPrompt` 會拒，走普通一采重抽唔帶 `--temporal`）；其他結構性問題（身份／場景／動作／台詞／道具 → 上游修正＋普通重抽）。每鏡 `auditFindings.json` 必填 `residualGhostAudit`（`status`／`isVfxShot`／`ghostFrames`／`kind`／`cause`／`repairRoute`），全片匯總 `T-008/residualGhostAudit_<stage>.json`。

25. **原片對位鐵則（v2.9.0，2027-01-01 用戶定；R／G／T 全技能適用）**：用戶：「我需要根据原视频，基本上是一模一样地按照原视频这样生成出来，只不过换了角色和场景，以及最后的两镜，其他的基本上包括运镜、构图等都需要一模一样。」凡原片重製／換皮重製（R 系列，例：`douyin-7721735556439085647`）——**除用戶指明嘅例外鏡（例：最後兩鏡 S28／S29 產品展示照新設計）外，每一鏡都要逐項對齊 `R-001/source/source.mp4` 嘅原鏡**：鏡別時長（同原鏡同幀數 ±1 幀）／鏡頭大小（遠／中／近）／機位高低同角度（平視／仰拍／俯拍度數）／焦距 mm／運鏡路徑同速度（固定／推／拉／搖／手持）／主體喺畫面嘅位置同高度佔比（% 畫面高）／朝向（背向／正向）／進出畫方向／背景構圖元素（原片有山／柱／殿宇／法陣就要有）／光線色調。**只准換兩樣**：角色（→ Cxx）同場景（→ SCxx）；唔准改鏡序、唔准合併或拆分原鏡、唔准自行加原片冇嘅主體或擺設。
    - **做法**：① 每個 remake 鏡先讀 `R-001/rea/breakdown.json`＋`R-001/rea/shots/shot_XXX.jpg`，並用 ffmpeg 逐幀抽原片量度主體高度比例／位置／鏡頭走向；② `R-004/whitebox/previz.json` 該鏡嘅 `camera.keys`／`lensKeys`／`cast[].p`／`anim`／`sets`／`setItems`／`props` 要照 `R-001/whitebox/previz.json` 同名鏡（原片白模 Sxx）嘅機位／焦距／主體位置改寫，不得自行創作機位；③ `R-004/storyboard.json` 該鏡 `shotSize／camera／angle／subjectPosition／lens／action` 同 `R-005` 提示詞（`h3Prompts` 中英＋`telaAssets/prompts/<code>.txt`、或 `T-008/localRegen/prompts/<code>.txt`）要逐項寫實原片構圖＋運鏡，唔可以只寫籠統「大遠景俯視」；④ **T-008 逐鏡審計加一項「原片對位核對」**：`auditFindings.json` 加 `originalAlignment{status,origShotId,origDurationFrames,origCameraMove,origSubjectScale,origSubjectPos,remakeCameraMove,remakeSubjectScale,remakeSubjectPos,verdict}`，逐幀對原片同成片——**構圖／運鏡／主體佔比偏離原鏡＝FAIL，唔准 PASS＋limitation 帶過**；⑤ **原片為準，機械閘只作輔助**：`aspectGate.py` 呢類畫面能量閘，若原片同一鏡本身就係平坦大背景（例：純白天空、虛化火場、暗虛空）就唔可以當「左右填充條」判 FAIL；但 remake 平而原片有景 → 判「構圖偏離原片」。
    - **教訓（`douyin-7721735556439085647` A4／A13）**：只照自己改寫過嘅 storyboard 文字（「大遠景俯視虛空 24mm」「白亮天空下一支青銅柱 35mm」）做白模同 prompt，結果 A4 變純黑虛空正上方齒輪法陣（原片係：極近背影 → 急速拉遠升高 → 高位俯視深藍殿宇同心環 → 緩推），A13 變白底一支青銅火柱（原片係：五指山形巨岩山＋山頂山腳火海，低機位仰望、悟空背影喺下中佔畫面高約 28%）＝偏離原片構圖即 FAIL。
    - 原片對位改動次序照鐵則 19③：改 previz → `whiteboxPreviz.mjs --shots <code> --resume` → 重審 `whiteboxAudit.json` → `storyboardCoverageCheck.mjs --scope production` PASS → 重寫 prompt → `shotQueue --stage first --code … --force --scene action` 重抽。
    - **全片 29 鏡都要對位（2027-01-01 用戶定：「整個影片每一個鏡頭都需要和原視頻一模一樣」）**：唔係只改被 flag 嗰幾鏡——每次交片前 T-008 要有一份全片對位報告 `T-008/originalAlignment_<stage>.json`（逐鏡 PASS／FAIL＋`align_*.jpg` 原片 vs take 3 格對照圖，`overall` 要 PASS 才可拼母版）；有一鏡 FAIL = 整體 FAIL。原片 vs take 對照做法：原片 12%／50%／88% 三格、take 亦取三格，睇鏡別／機位／運鏡／主體佔比／背景構圖。
    - **重抽要合併成同一個 shotQueue 任務（2027-01-01 用戶定：「需要結合成一個任務進行，除非武戲和文戲是分開的」）**：同一輪要重做嘅鏡（無論幾多鏡）一律 `shotQueue.mjs --stage <first|second|upscale> --code A2,A3,A5,… --force` 逗號串埋一份、合成**一個** TELA job；**唯一例外**＝① 文戲／武戲分隊（武戲 `--scene action` 一個 job、文戲 `--scene balanced` 一個 job）；② 一采／二采／超分分階段（同一批鏡要跨階段重做就每個階段各一個 job，唔跨階段合併）。同一項目同一階段同一類別嘅所有問題鏡，唔可以逐鏡拆多個 job（詳見鐵則 26）。

26. **同項目×同階段×同文戲／武戲＝一個 TELA 任務（2027-01-01 用戶定；T／R／G 全適用）**：TELA 生成任務嘅合併單位係「同一項目（branch）× 同一階段（一采 first／二采 second／超分 upscale）× 同一文戲或武戲（balanced／action）」——同一單位內有幾個問題鏡，全部用逗號 `--code A21,A22,A23,A24` 一次過交畀 `shotQueue.mjs`，只准合成**一個** TELA job；**文戲同武戲一定要分開兩個 job；一采、二采、超分一定要分開三個 job（唔可以跨階段合併）**。`shotQueue.mjs` 一采用 `generateRetakeBatch`（storyboard `shots[]`），二采用 `generateStageRetakeBatch`（canvas 二采 `shotsFile`，來源＝各鏡一采片段按時序串成獨立合併來源影片），超分同樣 `generateStageRetakeBatch`（各鏡二采片段串成合併來源影片，一次超分後按 frames 切回）；`--queue-only` 支援二采／超分多鏡一次過提交同一個 job（`pendingRetakeBatch`，由 `reconcileQueue` 規則 2g-批量切回各鏡），`autoRetry.mjs` 逐鏡失敗重投亦先按 `stage×scene` 分隊再一次過提交。只有 TELA 單次 storyboard ≤32 鏡硬上限（>32 鏡才按 timeline 分 chunk）、`--noBatch` 或 `--temporal`（只支援一采單鏡）例外。**歷史已入隊嘅單鏡 job 唔可以擅自取消**（2027-01-01 鐵律），如需合併現有隊列要先用戶明確批准取消再重新用多鏡合併提交。

27. **TELA 提交後禁止喺原對話起 watcher／等生成；其他應做工作照完成（2027-01-02 用戶定；R／G／T 全適用）**：用戶要求「提交 TELA 任務後，該完成嘅工作都要完成，但唔好守住個 turn 等 TELA 生成完成；生成完成後由系統自動在原對話發『继续』；**唔准喺原對話跑 watcher**」。任何 TELA 生成（一采、二采、超分、重抽、子鏡批）都必須遵守：
    - **禁止等生成，但本地工作要繼續做完**：確認 job 已入 3002 隊列（queued／running，記錄 jobId／pendingRetakeJobId）＋已登記 continueWatch 後，**嚴禁**喺 turn 內用 `while`／`Start-Sleep`／`Wait`／`TaskOutput`／同步 shell／自建 `watch*.mjs`／任何「守住個 turn」嘅方式等 TELA job 完成（包括 `telaGenerate.mjs` 直接同步等待，見下）。但係該輪仍然要做嘅本地工作——已出片鏡嘅 T-008 審計、改上游提示詞／腳本、整理報告、準備下一階段資料、跑本地檢查等——**照樣要喺同一輪完成**；全部可做工作完成之後，才回覆現況並結束 turn（例：「已提交 TELA 任務 `<jobId>`，生成完成後自動通知；本輪已完成 X。」）。只有真係冇其他可做工作時，先至提交後直接回覆現況並結束。生成完成後一律由 `TELA-ContinueWatch` 喺原對話發「继续」。
    - **標準 `shotQueue`／`telaGenerate` 批次**：用 `launchHidden.vbs` 經 `wscript.exe //B //Nologo` 隱藏背景啟動 `shotQueue`／`telaGenerate`；背景提交後可以繼續做本輪其他本地工作，但唔好等背景生成進程完成。jobId 會即時寫入 `shotQueue.json`（`pendingRetakeJobId`／`jobs`），`continueWatch` 會自動認到。若直接呼叫 `telaGenerate.mjs draw/test/final`，必須帶新增嘅 `--queue-only`（提交後印出 `[submit]`／`[queue-only]` 即 return，唔等生成），再自行收集結果或由下一輪「继续」做。
    - **唔經 shotQueue 嘅自訂 job（例如子鏡批 `telaGenerate draw --shotsFile`）＝絕對禁止喺原對話建立／啟動任何 watcher**：唔准寫或跑 `watchSubshots_*.mjs`、`watch*.mjs`、任何用 `while`／sleep／輪詢 `/api/jobs` 等生成完成嘅腳本，**亦唔准用 `launchHidden.vbs`、`Start-Process`、`start /b`、detached、schtasks 等方式將 watcher 放去背景**——佢會跟住原對話 CLI 沙盒／turn 結束被收掉，結果檔冇人寫、continueWatch 永遠等唔到。正確流程：`telaGenerate draw --shotsFile ... --queue-only` 提交即回（取得 jobId）→ 立即登記：
      `node skills\T-telaPipeline\scripts\continueWatch.mjs watch-job --folder "<branch>" --job-id "<jobId>" --stage first --codes A1,A2 --label "retake8"`
      **唔好加 `--require-file` 去等自建 watcher 寫結果檔**；job completed 後 `continueWatch` 會喺原對話自動發「继续，一采 A1、A2 已生成完成（retake8 job 7b0ef1fd）。」。**原對話收到「继续」後（job 已完成，唔使等）**才一次性同步做收集／拼接／prepareAudit／更新 `result.json` 同 `shotQueue.json`：由 `/api/jobs` 的 `shotOutputs` 或 `outputs\<jobId>_shot_*.mp4` 複製子鏡、按 frames 拼接回 A1／A2、跑 `prepareAudit.py`，再照常做 T-008 審計。呢個收集腳本只可以即場一次性執行（job 已完成），唔可以叫 `watchSubshots_*.mjs`／長駐輪詢／背景等生成。**反面教材**：偷電 retake7／retake8 用自建 `watchSubshots_rt7/rt8.mjs`，其中 rt8 watcher 跟 CLI 沙盒結束被收掉，`result.json` 永遠停在 retake7 jobId，continueWatch 卡死冇發「继续」；正確做法用 `--queue-only` ＋ `watch-job`（唔加 require-file），收到「继续」後一次性收集。

## 交付節點一覽（2027-01-01 新流程 v2.9.1）

| 節點 | 性質 | 觸發條件 | 發給用戶（發完即停） | 用戶回覆後 |
| --- | --- | --- | --- | --- |
| **G Step 1Z 劇本審計版**（只有 G 系列） | **人工・等「通過」** | 首輪一采全鏡 done → `shotConcat --stage first --segment all --skipAuditGate` | 帶鏡號副本 `T-007\delivery\master_first_labeled.mp4`＋逐鏡台詞表（`g-dialogue-list.mjs`）→ `gate.mjs deliver --stage review --url "<URL>"` | 「通過」→ 寫 `G-002/script.json approval.status="approved"` → T-008 逐鏡審計 → Gate 1；修改 → 三層改齊重抽重拼再發 |
| **Gate 1 一采** | **人工・等「通過」** | 一采全鏡 PASS → `shotConcat --stage first --segment all` → `master_first.mp4` | 帶鏡號副本 `master_first_labeled.mp4`＋`T-008\gate\first\gateReport.md`（＋代表 `auditReport.html`）→ `gate.mjs deliver --stage first --url "<URL>" --reports "…"` | 「通過」→ `shotQueue.mjs --approve first --note "<原文>"` → `gate.mjs record --gate first --note "<原文>"` → **自動入二采**；修改 → 回 Step 3 |
| **二采（自動關卡）** | **自動・唔停・唔發用戶** | Gate 1 已通過 → `shotQueue --stage second --auto` → 逐鏡 T-008 全 PASS → `shotConcat --stage second --segment all` → `master_second.mp4` | **唔發用戶、唔等「通過」、唔使 `--approve second`／`gate.mjs record`** | 直接（同一輪）`shotQueue.mjs --folder "<branch>" --stage upscale --auto` |
| **超分（自動關卡）** | **自動・唔停・唔單獨發** | 二采全鏡 PASS → `shotQueue --stage upscale --auto` → 逐鏡 T-008 全 PASS → `shotConcat --stage upscale --segment all` → `master_upscale.mp4` | **唔單獨發用戶、唔等「通過」**（留到最終預覽一次過發） | 直接（同一輪）做 T-009 後期：`prepareBgmCover.py` → BGM／文案／封面（BGM 代理自己揀，唔停）→ `final_master.mp4` |
| **最終預覽交付** | **人工・等「通過／交付／成片」** | T-009 完成 → `T-009\final_master.mp4` | **一次過發**：超分帶鏡號副本 `master_upscale_labeled.mp4` ＋ 帶 BGM 帶鏡號副本 `T-009\final_master_labeled.mp4` ＋ `T-008\gate\upscale\gateReport.md`＋`T-009\bgmCoverReport.md`＋封面（`coverSheet.jpg`／主封面）＋文案／Hashtag（`present_files`）→ 正文貼文案＋Hashtag＋交付摘要 → `gate.mjs deliver --stage upscale …` ＋ `gate.mjs deliver --stage final …` | 「通過／交付／成片」→ `gate.mjs accept --note "<原文>"` → 用「本機路徑＋env_id」`<RichMediaCard>` 發**乾淨冇鏡號** `T-009\final_master.mp4`；修改 → 改後重做並重發最終預覽 |

- **帶鏡號審閱副本鐵則（2026-12-30 用戶定；2027-01-01 新流程沿用）**：要停等用戶的交付（Step 1Z 台詞審閱版、Gate 1 一采、最終預覽）**所有發給用戶的 MP4 都係帶鏡號副本**（畫面左上角燒錄該鏡鏡號 `A1`／`A8B`…，時長＝該鏡完整區間）：`T-007\delivery\master_first_labeled.mp4`（Step 1Z／Gate 1）、`master_upscale_labeled.mp4`（最終預覽超分副本）、`T-009\final_master_labeled.mp4`（最終預覽帶 BGM 成片副本）。**二采副本 `master_second_labeled.mp4` 新流程唔發用戶（自動關卡）**。母版 `master_*.mp4`／`final_master.mp4` 保持乾淨，只作審計／二采／超分來源／`shotQueue --approve` 的 SHA 校驗；**唔可以**把帶鏡號副本當母版去 approve、二采、超分或做 `final_master` 的來源（後期仍讀乾淨 `master_upscale.mp4`）。`shotConcat --stage first|second|upscale --segment all` 完成後自動生成對應副本（在 `T-007\delivery\`，sidecar `.json` 記 sourceSha256）；`gate.mjs deliver` 自動生成／核對 final 副本並把 `displayFile`／`displaySha256` 寫入 `deliveryState.json`；`gate.mjs status` 會顯示副本名同失效狀態（母版變／副本缺失／副本對不上母版 → 舊交付失效，要重新合成／重發）。**用戶回覆「通過／交付／成片」後，發給用戶的係乾淨冇鏡號母版 `T-009\final_master.mp4`（唔係 labeled 副本）。**

- **Gate 報告必含（v1.9.0）**：錨點表＋允許變化、鏡頭×八維矩陣摘要（0–3 級數量）、L1–L4 修復路由、真人／AI 混合光照檢查（如適用）、回歸 `finalVerdict`。`3 級未清零` 不得送 Gate；`CONDITIONAL PASS` 必須在 Gate 發送文字明列 2 級遺留項與具名批准人；Gate 通過 `note` 引用批准原文與遺留清單。
- **報告必發（唔可以只發 MP4）**：每次停等交付＝① `<RichMediaCard>` 帶鏡號副本 MP4（最終預覽＝兩支副本：超分 `master_upscale_labeled.mp4` ＋ 帶 BGM `final_master_labeled.mp4`）；② `present_files` 報告檔（Gate 1＝`T-008\gate\first\gateReport.md` 必發＋代表 `auditReport.html`；Step 1Z＝逐鏡台詞表；最終預覽＝`T-008\gate\upscale\gateReport.md`＋`T-009\bgmCoverReport.md`＋`coverSheet.jpg`／主封面＋`caption.md`／`hashtags.json`）；③ 對話正文「交付摘要」（N/N PASS、逐鏡 verdict、已修／遺留問題、限制、母版規格、下一步；最終預覽要貼埋完整文案＋Hashtag）。三者齊＝交付完成；同一對話兩小時內完成嘅正式任務同樣要做。
- 確認／自動關卡失效（**單鏡 lineage：單鏡重抽只清該鏡自己的下游，不清空全片下游**）：單鏡一采重抽（`--stage first --code X --force`）→ 只清該鏡的 second／upscale（**其他鏡已通過的二采／超分保留、不歸檔**），並撤銷一采確認（Gate 1 要重拼母版重新發等「通過」）；Gate 1 通過後 → 只重做該鏡二采 → 複審 → `shotConcat second` → 自動只重做該鏡超分 → 複審 → `shotConcat upscale` → 自動重做 T-009 → 最終預覽。單鏡二采重抽（`--stage second --code X --force`）→ 只清該鏡的 upscale（其他鏡超分保留）；超分單鏡重抽只替換該鏡。只有整段一采重跑或整段二采重跑才清空全片下游。**二采／超分唔再有「人工確認」**：`gate.mjs verify --gate second|upscale` 係自動核「全鏡 done＋T-008 PASS＋母版存在且唔早於最後鏡頭」；母版一變舊交付自動作廢。`gate.mjs status` 會直接顯示各節點 OK／未通過原因。
- 用戶在 Gate 1 或最終預覽說「要改／再抽」→ 按 T-008 問題鏡重抽流程處理，重新全 PASS、重新合成母版、重新發（Gate 1 重新發一采帶鏡號副本＋報告等「通過」；最終預覽重做後重新發超分副本＋帶 BGM 副本＋封面＋報告）。
- **T-009 BGM 試聽／L*／R* 選擇（2027-01-01 新流程：唔停、由代理自己決定）**：超分全 PASS（自動）後直接做 T-009，**全程唔停 BGM 試聽 Gate**——代理按「2027-01-01 用戶鐵律｜BGM 由代理自己決定」：熱門 BGM 網上調研（≥2 條查詢、≥4 候選）→ 為 ≥4 個候選各準備一條完整 BGM MP3 → `bgmResearch.py --stage previews`（照跑，確保檔齊）→ 代理自己揀最貼合嘅 B#（`bgmLibrary.py --stage selected-status --choice B#`；exit 3 needsFallback 就喺素材庫 L*／AI R* 兩條路自己揀一條，`apply-choice`／`apply-ai` 自己套用）→ `bgmResearch.py --stage approve --choice <B#> --userReply "<代理決定（2027-01-01 新流程：用戶要求超分後全自動，唔停試聽）>"` exit 0 → 才可 `bgmCompose.py`、合成、混音、母帶。**唔使亦唔准停等用戶揀 B#／L#／R#**；用戶喺最終預覽想換 BGM 就當修改意見再改。`bgmCompose.py` 的 `status=approved`＋`userApproval` 校驗照舊生效。

## 流程（Step 0 → Step 8）

### Step 0 — 前置（必做）

1. 取得輸入：`branch`（分支目錄，例 `E:\projects\kuFeiShaCharger\alienScience60sV2`）、`productSlug`、`videoSlug`（對應 Projects 倉庫路徑 `kuFeiShaCharger/alienScience60sV2`）。
2. Pull Projects：
   ```powershell
   # cwd = D:\Los-TELA-WebUI-Windows
   node skills\T-telaPipeline\scripts\projectsSync.mjs pull
   ```
   `ok:true` 才開始。
3. 看現時進度（**續跑／收到用戶任何新訊息時，第一件事跑這一步**）：
   ```powershell
   node skills\T-telaPipeline\scripts\gate.mjs status --folder "<branch>"
   ```
   按「下一步建議」決定由哪一步接續，不重做已完成階段。輸出同時顯示每個階段母版的**交付記錄**（`deliveryState.json`：已發送時間／sha256／等用戶回覆；或「舊交付已失效，要重新發送」）。
   - **對話續跑鐵則（見鐵則 12）**：豆包會話約 2 小時上限，上一個會話可能已超時或係新會話——**唔可以假設自己記得先前對話**，一律以 `gate.mjs status`＋磁盤檔案（`shotQueue.json`／`deliveryState.json`／`gateApprovals.json`／`master_*.mp4`／`T-009\final_master.mp4`）為準。
   - `status` 顯示「已交付並等用戶回覆」→ 只會係 Step 1Z、Gate 1 或最終預覽：核對用戶今次訊息——「通過」：Gate 1 做 `shotQueue --approve first`＋`gate.mjs record --gate first` 再入二采（之後全自動）；最終預覽講「通過／交付／成片」→ `gate.mjs accept --note "<原文>"` → 發乾淨冇鏡號 `T-009\final_master.mp4`；修改意見 → 按問題鏡流程；「繼續」→ 按下一步建議接續（二采／超分／T-009 唔使等回覆，直接自動做落去）。
   - `status` 顯示某階段母版存在但「尚未記錄發送」或「舊交付已失效」→ 先逐支發送（`FileBatchUpload`→`<RichMediaCard>`→`gate.mjs deliver`），發完即停。
4. 查看 T 入口預檢：`<branch>\T-007\preflightAndCompliance.json` 是否存在且 `result` 為 `PASS`／`FIXED`。未做、缺失、`FAIL`，或提示詞／資產已改而 `promptSha256` 不符 → 先做 **Step 0.5**，未通過不得提交生成。
5. **登記「每分鐘檢查 TELA 生成完成」監控（鐵則 13，必做）**：本次生成所屬的對話一開跑就登記，這是該對話的專屬監控腳本：
   ```powershell
   # 首次：綁定 分支 ↔ 當前對話（--conv 省略時自動用 $env:MCP_VM_CONVERSATION_ID；亦可明示 --conv <對話ID>）
   node skills\T-telaPipeline\scripts\continueWatch.mjs register --folder "<branch>" --title "<片名>"
   # 同一對話之後每一輪（用戶回覆後再生成）：重算 1 小時計時
   node skills\T-telaPipeline\scripts\continueWatch.mjs touch --folder "<branch>"
   ```
   會建立 `<branch>\T-007\continueWatch.json` 與該對話專屬腳本 `<branch>\T-007\continue-watch.cmd`。由登記起就開始監控，**不需要等 2 小時**；Windows 計劃任務 `TELA-ContinueWatch` 每 1 分鐘跑 `continueWatch.mjs run --all`：**TELA 生成未完成 → 不發任何訊息**；**一采／二采／超分全部鏡真正出片（或分批完成批次），或人脸修复／残影修复 TELA 完成 → 用豆包 CLI 在原對話發一次「继续」**，同一生成／修復簽名只發一次（見鐵則 13）。**拼接母版、劇本審計版、T-009 完整成片完成，以及空轉缺口／審計狀態都唔會再觸發「继续」。**
6. **啟動 TELA 生成必須隱藏（v1.14.0 鐵則 14，必做）**：本輪任何 `shotQueue.mjs`／`telaGenerate.mjs`／Tela server／watchdog 的啟動，都要用 `T-telaPipeline\scripts\launchHidden.vbs` 經 `wscript.exe //B //Nologo` 隱藏背景啟動（做法見鐵則 14 與 `references\generate-guide.md`「執行方式」第 2 條），**任何時候都不得開可見命令行窗口**。

### Step 0.5 — T 入口生成前預檢與六雷區（必做，Step 1／Step 1Z 前）

依 `references/preflightAndCompliance.md` 對實際提示詞與 TELA assets 跑一次，**不是只抄 R 的 R-005 或 G 的 G-004 結果**：

1. **讀實際輸入**：`T-005\videoPrompts*.json／.md`＋`T-006\telaAssets\`；G 系列（`G-剧本生成技能`，四步流程）無 T-005 時讀 `G-004\videoPrompts.json`／`h3Prompts.md`／`telaAssets\`，並對照 `G-002\script.json`、`G-002\storyboard.*`、`G-003\assets.json`；R 系列無 T-005 時讀 `R-005\...`，對照 `R-003`／`R-004`。兩者皆無 → STOP 交回提示詞階段，不得自創。
2. **跑 Fast Preflight**：A–F 白話預檢 → 十道硬門（逐鏡 H3 的 2.4／2.7 等不適用項寫 `N/A`＋原因；多 CUT 稿按實際核對）→ 機械驗證（T-005 跑 `segmentCheck.mjs`；G-004 核 `g-check-prompts.mjs`；R-005 核 `r-check-prompts.mjs`；2.5 段級稿可用 `validate_prompt.py`／`validate_combat_prompt.py`，本機無腳本如實記「未提供腳本，人工檢查」，不得冒稱 PASS）→ 六雷區合規（提示詞、`<d>` 台詞、畫面文字、產品賣點、負面詞與資產提示詞；官方細則不保證 100% 過審）。
3. **寫記錄**：`<branch>\T-007\preflightAndCompliance.json`＋`.md`，欄位含 `stage`、`checkedAt`、`promptSource[]`、`promptSha256`、`promptFormat`、`a_f`、`hardGates`、`mechanical`、`complianceReview`（`sixAreas`／`hits`／`result`）、`fixes[]`、`result`。`PASS` 或 `FIXED` 才可進 Step 1；`FAIL` 停止，交回 T-005／T-006 或 G-004／R-005 修正後再驗。
4. **停止規則**：第一次 PASS 即記錄停止；FAIL 集中修一次，只復跑失敗項＋包絡硬門；未改候選不得重跑同一驗證器。PASS 後提示詞／資產有改，更新 `promptSha256` 並按 `local`（受影響項＋包絡）或 `micro`（只查入口差異）重驗，不沿用舊 PASS。
6. **白模 previz 齊備檢查（v2.1.0 白模鐵則，必做）**：找 `<branch>\R-004\whitebox\`（R 系列）或 `<branch>\G-003\whitebox\`（G 系列）的 `whitebox_manifest.json` ＋ `whiteboxAudit.json`：`allClipsPresent:true`、`failedCodes:[]`、每鏡 `clips/<code>.mp4` 存在、`frames`＝`telaAssets\segments.json` 的 `shots[].frames`、`whiteboxAudit.result` 為 `PASS`／`FIXED`；**2026-12-30 起並核 `whiteboxAudit.blockingAudit.status="PASS"`（逐鏡站位／朝向／左右／無鏡像）＋`transitionAudit.status="PASS"`（逐相鄰鏡轉接），逐鏡／逐對全部 PASS、證據格在 `whitebox\qa\audit\` 存在（見鐵則 21；先用 `whiteboxVideoAudit.mjs --folder "<branch>"` 抽格取模板）**；並核 `telaAssets\prompts\*.txt` 有 `<Video 1>` 白模參考句。齊備 → 記入 `preflightAndCompliance.json` 的 `whitebox` 欄位（`dir`／`manifestSha256`／`clips`／`auditResult`／`result:"PASS"`）；並核同源場景母版 `sceneAssets/clay_manifest.json`（由同一份 `sets` 經 `whiteboxPreviz --clay` 導出；只有 A／B 兩張寫實錨圖入 refs）；**同時必跑 `node skills\T-telaPipeline\scripts\storyboardCoverageCheck.mjs --folder "<branch>" --stage first --scope production`（鐵則 19），要求 exit 0／`overall:"PASS"`，並把 `storyboardCoverage_first.json` 摘要記入 `preflightAndCompliance.json.storyboardCoverage`；凡缺白模或目標分鏡少一鏡 → STOP，依鐵則 19 回 R／G 補生成（不再有「舊項目／純文字路人鏡可豁免」）**。
7. **Pitfall Gate（v2.2.0 鐵則 17，必做）**：按 `references\auditFailureDigest.md` §7 的 16 條（P01–P16：stateLocks／首尾狀態句／FRAME-1＋END-FRAME LOCK／OTS 前景鎖／subject_definitions 無可變狀態／refs 只含本鏡主體＋單一錨圖／PR01_plugged_outward／一動作一手／台詞逐字＋讀音／屏幕狀態／單線／np 清單／hard cut 不接錨／音頻目標／白模齊／三處一致）逐條核實際會投餵的提示詞與 refs，寫 `preflightAndCompliance.json.pitfallGate`（每項 `result`＋`evidence`＋`fix`）。**另按 `references\knownIssuesPrevention.md` §4.5 逐鏡加核 r44 充電器專案避坑 12 問（所有含人類鏡真人感鎖／爆炸積雲單色時序吞沒延續／產品三態與展示座空／易混讀音與 speech window／黑名單詞只在 negative／refs 齊 Cxx＋Cxx_FACE／no-text），結果寫入 `pitfallGate.r44KnownIssues`（逐鏡 PASS/FAIL＋evidence）；兩份文件衝突時取更嚴者。** 任何一項 FAIL 先修上游（分鏡／資產／提示詞）再復檢；`FAIL` 不得提交生成。§6 grep 清單為機械輔助，人工仍要讀句。

5. **與其他 Gate 的關係**：R 的 R-005 預檢或 G 的 G-004 預檢已 PASS 仍要做本步；本步 PASS 亦不取代 T-008 生成後逐幀審計或 Gate 1 等要停等用戶嘅交付節點（Step 1Z／Gate 1／最終預覽；二采／超分＝自動關卡）。

### Step 1 — 一采（T-007 first，整段 1 個 storyboard job）

> 前置：Step 0.5 已寫 `T-007\preflightAndCompliance.json` 且 `result` 為 `PASS`／`FIXED`；否則不得提交 `shotQueue`。

```powershell
node skills\T-telaPipeline\scripts\shotQueue.mjs --folder "<branch>" --stage first --auto
```

- 背景提交到 TELA 隊列；確認 job 已入列（queued／running，記錄 jobId／pendingRetakeJobId）＋已登記 continueWatch 後即可回覆並結束該輪，**不用一直輪詢等待**；每段一個 TELA storyboard job（A1→分鏡1、A2→分鏡2…），生成完成後 reconcile 會按 frames 切回逐鏡 `A1.mp4…`、自動準備 T-008 單鏡證據，continueWatch 發「继续」後再審計。
- 首次無 `shotQueue.json` 時同一命令會建立分段計畫。
- **白模 `<Video 1>`（v2.1.0 鐵則 16）**：`shotQueue --stage first` 一啟動會印「逐鏡白模 clip：N/N 鏡已接入 refs（<Video 1>）」；若印「⚠ 白模 previz 影片未接入：…鏡找不到 clips/<code>.mp4」→ 新項目先回 R-004／G-003 用 `whiteboxPreviz.mjs` 生成白模再一采（舊項目可照跑，但交付摘要要寫明該批鏡無白模）。正常一采以**同段一個 storyboard job**送出，`shots[].refs` 逐鏡攜帶本鏡圖片與本鏡白模；`telaGenerate` 日誌的 refs 對應表會逐鏡列 `… -> <Picture N>`（每鏡本地編號）與 `clips\<code>.mp4 -> <Video 1>`。只有審計後有問題的鏡才 `--stage first --code <鏡> --force` 逐鏡重抽。
- 完成後立即 `v0-sync sync --path "<productSlug>/<videoSlug>/T-007"`，然後進 Step 2。

### Step 1Z — G 系列首輪一采台詞審閱版（唔做 T-008 審計）★ 只在 G 系列入口用

> **適用（2026-12-30 用戶定：只有 G 系列）**：由 G 技能（`G-剧本生成技能`，G-002／G-004）進來的 branch：`<branch>\G-002\script.json` 存在且 `approval.status !== "approved"`。G 把台詞審閱移到呢一步：**先出片、後審台詞**。
> **R 技能（R-remakeWorkflow）不設劇本／台詞審閱版**：R 系列首輪一采完成後直接 Step 2 T-008 逐鏡審計，全部 PASS → 合成 `master_first.mp4`（同時自動生成帶鏡號副本 `T-007\delivery\master_first_labeled.mp4`）→ Gate 1 發帶鏡號副本。R 系列唔准用 `--skipAuditGate`。
> **G 四步流程對照**：`G-001` 梗概（A／B／C＋用戶 Gate）→ `G-002` script／storyboard／asset prompts → `G-003` 資產圖（用戶 Gate）→ `G-004` videoPrompts／h3Prompts／telaAssets；G 沒有 `R-001` 原片，T-009 引用原片時如實標「無原片」。
> 呢個「台詞審閱版」**唔係 Gate 1 一采**：唔可以 `--approve first`、唔可以進二采。用戶回覆修改就按指示改 `G-002／G-003／G-004`——G 系列看片審台詞後除改台詞外，亦可按用戶要求修改劇本／分鏡（加減鏡、改鏡長、改切點、改劇情）：同步改 G-002 `script.json`／`storyboard.json` 同 G-004 `videoPrompts.json`／`h3Prompts.*`／`telaAssets/segments.json`／`telaAssets/prompts/<code>.txt`（重算 17k+5、code；已移除每段 60 秒限制：≤32 鏡＝單一段 A 全片，>32 鏡才按分鏡邊界平均分段）→ 重跑 `g-check-script`／`g-check-storyboard`／`g-check-prompts`（涉及資產或人聲 sampleLine 就加跑 `g-check-assets`）PASS → sync → 只重抽受影響鏡（鏡數／時長／分段變就按新 G-004 重建 shotQueue 分段計畫）→ 重拼再發；**用戶明確回覆「通過」後**寫 `G-002/script.json.approval.status="approved"`，才返 Step 2 標準流程（T-008 審計 → Gate 1 → 二采（自動）→ 超分（自動）→ T-009（自動做到最終預覽））。
> **Step 1Z 前同樣必過 Step 0.5**：以 `G-004` 實際提示詞與 `telaAssets` 核對；G 的預檢記錄可作輸入證據，但 T 仍要寫自己的 `T-007\preflightAndCompliance.json`（`PASS`／`FIXED`）才可提交 `shotQueue`。
> **「劇本審計版」交付鐵則（2026-12-26 用戶定；2026-12-30 補：交付用帶鏡號副本）**：首輪一采（Step 1Z）每一次交付——**包括按用戶修改後重抽重拼嘅任何版本（v1、v2、v3…）**——都必須以「**帶鏡號副本 MP4（`T-007\delivery\master_first_labeled.mp4`）＋ 逐鏡台詞表**」成套交付，並在回覆標題、正文同標籤明確寫明「**劇本審計版**（第 N 版：供審計劇本／台詞用，未做 T-008 審計）」。唔可以只發 MP4，唔可以只發台詞表，亦唔可以只叫「修正版／v3 修正版」而漏咗「劇本審計版」字樣。母版 `T-007\master_first.mp4` 保持乾淨，唔直接發母版。

1. **整段一采**（同 Step 1）：
   ```powershell
   node skills\T-telaPipeline\scripts\shotQueue.mjs --folder "<branch>" --stage first --auto
   ```
   提交到 TELA 隊列並確認已入列（queued／running）＋已登記 continueWatch 後即可結束該輪，**不用一直輪詢等待**；生成完成後 reconcile 會切回逐鏡 `A1.mp4…`，continueWatch 發「继续」再合成。
2. **唔做 T-008 逐鏡審計**。直接合成**唯一允許 `--skipAuditGate` 的地方**：
   ```powershell
   node skills\T-telaPipeline\scripts\shotConcat.mjs --folder "<branch>" --stage first --segment all --skipAuditGate
   ```
   → `<branch>\T-007\master_first.mp4`（frame-exact；同時自動生成帶鏡號副本 `<branch>\T-007\delivery\master_first_labeled.mp4`，畫面左上角燒錄每鏡鏡號；母版保持乾淨）。
3. **sync**：
   ```powershell
   node skills\T-telaPipeline\scripts\projectsSync.mjs sync --path "<productSlug>/<videoSlug>/T-007" --message "T-007：G 首輪一采台詞審閱版"
   ```
4. **同一回覆立即發送（發完即停，等用戶回覆）**：
   - **MP4**：先 `FileBatchUpload` 上傳 `<branch>\T-007\delivery\master_first_labeled.mp4`（帶鏡號副本）攞 URL，再放 `<RichMediaCard>{"refs":["<URL>"]}</RichMediaCard>`（用戶用移動端 App 睇，唔可以用本機路徑代替）。
   - **記錄交付**：`node skills\T-telaPipeline\scripts\gate.mjs deliver --folder "<branch>" --stage review --url "<URL>"`（寫 `T-007\deliveryState.json`，記母版 sha256＋帶鏡號副本 displayFile／displaySha256；之後 `gate.mjs status` 會顯示「台詞審閱版已交付、等用戶回覆」）。
   - **逐鏡台詞表**：
     ```powershell
     node skills\剧本生成技能\G-剧本生成技能\scripts\g-dialogue-list.mjs "<branch>"
     ```
     把輸出嘅精簡 Markdown 表（只有兩欄：`鏡號｜台詞`，鏡號用 code 如 A1、A2；無台詞標「（無台詞）」；**唔好加時間碼、角色、shotId**）**原文貼在回覆中**，唔好只給檔案路徑。
   - **話術**：回覆標題／正文必須以「**劇本審計版（第 N 版）**」標明，講明「**G 首輪一采台詞審閱版（唔係 Gate、未做 T-008 審計）**｜N 鏡｜X 幀／X 秒（畫面左上角已標鏡號）」＋「睇完片直接回覆點改（例：A12 台詞改為……；A5 畫面要……）；冇問題就回覆『通過』」。**呢個回覆唔可以寫 approvals／gateApprovals、唔可以開始二采。**
5. **用戶回覆修改（台詞／演出／畫面）——必須三層全部改齊才可重新一采**（只針對 G：`G-002` script／storyboard、`G-004` videoPrompts／h3Prompts／telaAssets 逐鏡提示詞）：
   - 同步改 G-002 `script.json`／`storyboard.json`、G-004 `videoPrompts.json`／`h3Prompts.*`／`telaAssets/prompts/<code>.txt`／`telaAssets/segments.json`（重算 17k+5、code、分段）；`g-check-script`／`g-check-storyboard`／`g-check-prompts`（涉及資產或 sampleLine 加 `g-check-assets`）PASS → sync。
   - **只重抽受影響鏡**（單鏡 lineage，其他鏡保留）：
     ```powershell
     node skills\T-telaPipeline\scripts\shotQueue.mjs --folder "<branch>" --stage first --code <codes> --force
     node skills\T-telaPipeline\scripts\shotConcat.mjs --folder "<branch>" --stage first --segment all --skipAuditGate
     ```
     → 同步 T-007 → 再次 `FileBatchUpload`＋`<RichMediaCard>` 發最新帶鏡號副本 `master_first_labeled.mp4`＋更新後逐鏡台詞表 → `gate.mjs deliver --stage review --url "<URL>"` → **發完即停、立即結束回覆**，等用戶回覆。循環直到用戶回覆「通過」。
6. **用戶明確回覆「通過」後**：
   - 寫 `G-002/script.json` 嘅 `approval`：`{ "status": "approved", "approvedAt": "<ISO>", "note": "用戶看一采台詞審閱版（MP4＋逐鏡台詞）後明確回覆：<原文>" }`；重跑 `g-check-script.mjs` PASS；sync G-002。
   - **返標準 T 流程**：Step 2 **T-008 逐鏡逐幀審計**（全片每鏡都要做，唔因為台詞審閱版已看片而豁免）→ Step 3 問題鏡重抽 → Step 4 `shotConcat --stage first --segment all`（**今次唔加 `--skipAuditGate`**）→ Gate 1 發帶鏡號副本 `master_first_labeled.mp4`＋`T-008\gate\first\gateReport.md`，等用戶當次明確「通過」→ 才 `shotQueue --approve first`＋`gate.mjs record --gate first` → Step 5 二采 →（二采全 PASS 自動）Step 6 超分 →（超分全 PASS 自動）Step 7 T-009 至最終預覽。
### Step 1.5 — 場景錨點檢查（生成前／任何重抽前，必做）

依 `references/scene-anchor-and-spatial-continuity.md` 逐項核對，全部 OK 才可提交生成（任何一項 NG → 先修分鏡／提示詞／錨點，不要靠重抽碰運氣）：

1. `<branch>\T-003` 分鏡的 `sceneLock.spaceMap`：每 scene 一份世界坐標平面圖（家具只有一份座標、機位用世界方位＋角度寫）。
2. `<branch>\T-006\telaAssets\refs\anchorSet.json`：每個 scene 只有一組 anchor；同一 scene 的 wide 鏡只用 wide 錨圖、反打鏡只用自己角度嗰張反打錨圖（`shots{code: 角度錨圖}`），**禁止**去背／去櫃清理版或不同裁切。
2b. **場景資產新流程＋只 A／B 兩角位（2026-12-27 r15 用戶定，必核）**：每 scene 的 `anchorSet.json` 必須有 `plan`（`SCxx_PLAN_TOPDOWN.png` 正交俯視施工圖，由 `whiteboxPreviz --clay` 從 `previz.json` 的 `sets` 同源導出；只作布局母版，不入 refs）、`annot`（`SCxx_PLAN_annot.png`，CAM_A＝左上角/西北→右下/東南、CAM_B＝右下角/東南→左上/西北＋站位 marks，不入 refs）、`clayA`／`clayB`（`SCxx_clay_CAM_A.png`／`SCxx_clay_CAM_B.png`，同源導出，人眼 1.5m、水平、HFOV≈84°、16:9 幾何真值，不入 refs）、`anchorA`／`anchorB`（以 clay 為第一參考渲出的 `SCxx_CAM_A.png`／`SCxx_CAM_B.png` 寫實空景錨圖，審計 PASS 才入 refs）、`diagonalCheck`（A／B 兩圖互為 180° 對角逐項 PASS：窗左右對調、壁燈亮與位置、牆插在燈下、唯一床頭櫃貼床頭、桌面道具、人物站位朝向）、`shots{code: 角度錨圖}`。**入 refs 的場景資產圖只有 A／B 兩張；每鏡只能用自己機位那張（CAM_A／CAM_B）；施工圖／標注圖／clay 圖入 refs、錨圖未經審計 PASS → STOP，不提交生成。** 空間大到兩角位覆蓋不了 → 拆多個 SCxx（每個仍只兩張）；micro／POV 段不需場景錨圖。
3. 提示詞：同 scene 的 `Room layout` 段逐字相同；無「no nightstand／empty floor」等與錨點矛盾的句子；機位→畫面左右推導一致；人物站位用世界座標。
4. 物理：重力、家具/人體尺度、遮擋、光源方向、180° 軸線（同 scene 全部機位同側）。
5. **獲批錨點表與允許變化（v1.9.0 新增）**：在 T-008 auditContext 或 Step 1.5 檢查表列出 `anchorTable`（全局風格／色彩、每 scene anchor、每角色 `Cxx`＋`Cxx_FACE`、道具／產品、關鍵光照狀態）與 `allowedVariations`（晝夜、情緒、場景切換、運動、平台裁切；每項寫 T-002／T-003 依據與批准）。**缺任一錨點 → STOP，不提交生成；沒有允許變化依據的差異不得口頭免責。** 完整的 0–3 級／L1–L4 規則見 `references/cross-shot-audit-and-qc-repair.md`。

### Step 2 — 逐鏡審計（T-008，每個未 PASS 的鏡）

> **分批生成先審已完成批次（2027-01-01 用戶定，強制）**：同一階段分文戲／武戲或多次 job 生成時，收到「继续」（包括 `continueWatch` 嘅 `<stage>-batch-<hash>` 部分完成通知）後，**只審已 `status=done` 且未 PASS 嘅鏡（reconcile 標記 `audit.status=pending` 嘅已完成批次）**，唔需要等其餘 still `running`／`queued` 嘅批次；對仍生成中嘅鏡唔好審、唔好重抽、唔好 `--force`。已完成批次審完：全 PASS → 如整階段仲有鏡未出片，只保留審計結果，唔好拼母版／唔好發 Gate 1，等下一批完成後再收到「继续」審餘下鏡；有 FAIL → 只對已完成嘅 FAIL 鏡按流程重抽（仍然唔碰生成中嘅鏡）。

> **自動審計會話生命週期（2026-12-30 用戶定，強制）**：`autoFinish.mjs` 起的自動 T-008 審計一律經 `auditSession.mjs` 管理獨立審計會話——標題 `[T-AUDIT] <br> <stage> <codes>`（豆包 CLI 標題硬限 20 字；**多鏡一律寫 `xN`**，例如 `[T-AUDIT] alien f x5`，唔再逐個塞鏡號被截到只剩 `A6` 令人以為只審一鏡）、**審計完成即自動 `doubao delete`**，唔會再在對話列表堆審計會話；結果照舊由 `continueWatch` 用 `--resume <原對話> -p …` 回報原對話。鐵律：**先落檔、後刪會話**（`auditFindings.json` 落檔 ＋ `auditIntegrityCheck` 通過才准刪，否則證據一併消失）；崩潰／逾時（delete 回 busy）先改名 `[STALE]` 保留，**每輪 `reap` 直接重試刪除（唔等 24 小時）**；原四個項目對話同「進度」對話係硬碼白名單，永不刪；`delete` 只認在冊 taskId 且標題屬審計會話，防誤刪原對話。**併發不設上限**（用戶明示）。**落檔判定（2026-12-30 二次修正）**：findings 新過 spawn **或**新過該鏡當前片段檔（`shotQueue` 的 stage file mtime）都算落檔，`shotQueue` 已記 `audit.status=done` 亦算——原本只認「新過 spawn」，審計比 spawn 早十幾秒完成時會永遠「落檔 0/N」而死鎖，審計員會話永不刪。同時「同分支同階段已有 running **或 stale** 會話」一律不再開新會話（否則會出現同一批鏡同時有一條 `[STALE]`、一條 `[T-AUDIT]`）。
> **孤兒審計會話（2026-12-30 補，用戶「孤兒任務點解唔會被刪」）**：唔在 `state\auditSessions\sessions.json` 在冊、但標題以 `[T-AUDIT]`／`[STALE]` 開頭的會話（手工起的白模審計、spawn 時抓唔到 session id、狀態檔被清）＝孤兒；`prune` 對孤兒只需靜默滿 `--orphanHours`（預設 0.5 小時）即刪，在冊會話仍需 `--staleHours`（預設由 24 小時降為 **2 小時**）。原四個項目對話＋「進度」對話在白名單，永不誤刪。
>
> **卡死 CLI 看門狗 `cliWatchdog.mjs`（2026-12-30 新增，強制）**：豆包 CLI 的任務有時會「起咗但零輸出、零工具調用」卡死（實測外星人 21:12 的「继续」通知、21:20 的五鏡審計，35 分鐘都是空 assistant 訊息）。卡死會造成三個症狀：原對話永遠收不到交付、`doubao delete` 永遠 busy（會話清唔走）、同批鏡被當「仍在跑」而重抽／重審全塞。判定不靠猜，靠進程自身 CPU：**存活 >40 分鐘而累計 CPU <20 秒**＝一定係卡在等串流，唔可能係在讀檔／跑審計。`continueWatch run` 與 `auditSession reap` 每輪自動執行並寫 log；`[STALE]` 會話重試 `delete` 遇 busy 亦會先殺對應 CLI 進程（只限起咗超過 40 分鐘者，避免誤殺仍在長思考的正常審計）。
> ```powershell
> node skills\T-telaPipeline\scripts\cliWatchdog.mjs scan [--minAge 40] [--maxCpu 20] [--resumeOnly] [--dry-run]
> ```
>
> **審計任務切細：一鏡一會話（2026-12-30 用戶選 B，強制）**：`autoFinish` 起 T-008 審計**唔再一個會話審多鏡**，改為逐鏡各開一條（`autoAuditTask_<code>.md` ＋ `auditSession spawn --task-file`），任務書只叫代理讀該鏡自己的 `auditContext.md`，**唔再叫它「先完整讀 SKILL.md＋四份長參考」**。原因（實測）：一份任務書同時要求審多鏡＋一次讀幾份大檔，會令 CLI 任務卡在收串流——進程 35 分鐘零 CPU、零工具調用、零輸出，原對話收唔到交付、`delete` 永遠 busy。切細後每個會話只做一鏡，重開代價極細。
> **卡住自動重試**：`auditSession reap` 對 `running` 會話，開咗 **20 分鐘仍零落檔**（`--stall-min`，單鏡正常 <10 分鐘）即判卡住 → 殺進程＋刪會話 → 標 `failed` 交 `autoFinish` 重開；同一鏡最多 **3 次**（`--max-attempts`），超過標 `gaveup` 停手並在 `auditSessions.log` 寫清鏡號，等人工介入而唔會無限重試刷爆。
> ```powershell
> node skills\T-telaPipeline\scripts\auditSession.mjs list --live
> node skills\T-telaPipeline\scripts\auditSession.mjs spawn  --branch "<branch>" --stage first --codes A1,A2 --task afXXXX
> node skills\T-telaPipeline\scripts\auditSession.mjs adopt  --task afXXXX --conv <會話ID> --branch "<branch>" --stage first --codes A1
> node skills\T-telaPipeline\scripts\auditSession.mjs delete --task afXXXX   # 或 --branch "<branch>" --stage first
> node skills\T-telaPipeline\scripts\auditSession.mjs reap   # 審計已落檔即刪（每輪 autoFinish scan 自動執行）
> node skills\T-telaPipeline\scripts\auditSession.mjs stale  --branch "<branch>" --stage first
> node skills\T-telaPipeline\scripts\auditSession.mjs prune  [--staleHours 2] [--orphanHours 0.5] [--dry-run]
> node skills\T-telaPipeline\scripts\auditSession.mjs notify --conv <原對話ID> --prompt "…"
> ```
>
> **job 結果回寫（2026-12-30 補，強制）**：任何「TELA job 已完成但 `shotQueue` 仍 running／failed」都算卡死（進程被藍屏／重開機／代理超時殺掉就會這樣），`autoFinish scan` 每輪先跑回寫再判斷待審：
> ```
> node skills\T-telaPipeline\scripts\reconcileQueue.mjs --folder "<branch>" [--dry-run]
> ```
> 回寫三條規則：①逐鏡超分 job（`upscaleInput=<code>_second.mp4`）已完成 → 直接補 done；②`item.jobId` 已完成且片段已落檔 → 補 done（片段比 job 完成時間早 10 分鐘以上視為舊片，跳過）；③整段超分 job 已完成 → 按各鏡 frames 切回（**2026-12-31 用戶最終定案：TELA 出片後幀數差幾多都好——超分尾部截斷等——一律按比例貼合切回各鏡照回寫／照交付，唔設容差上限、唔可以拒回寫；幀數差（連同任何畫面問題）交 T-008 審計判；只要生成完就必須喺原對話發「继续」**）。**正在被新 job 覆蓋的鏡（提示詞逐字比對命中）一律不動**，避免審舊片。外星人 2026-12-30 案例：A/B 段超分早已完成卻只有 1 鏡入帳，回寫後 24/24 一次補齊。

依 `references\audit-guide.md` 步驟 1–6 與 `references\knownIssuesPrevention.md` §1（r44＋r45 已知退回問題逐項核，含 §1.H）對 `T-008\shots\<code>` 每鏡完整做：

1. 讀 `auditContext.md`、`complianceHits.json`、`machineFlags.json`、`faceScanAnalysis.json`、`dialogueReviewAnalysis.json`、`references\referenceSheet.jpg`。
2. 用 Read **逐張看 `sheets\shotXX\sheet_XXX.jpg`**（每格都要看），需要時打開 `frames\shotXX\f_XXXXXX.jpg`。
3. **產品／道具放大核對**（ffmpeg crop＋放大 3–4 倍存 `evidence\`）——出現產品、道具、插／接／拿／放／托／指特寫的鏡必做。
4. 逐項檢查（人臉崩潰、身份服裝、動作解剖、場景、道具、物理、跨鏡、風格、技術瑕疵、文字 Logo、廣告法、提示詞一致性、音訊、敘事、真人感、表演、台詞合理性、17b–17v 專項、音效環境音對白）。
   - **跨鏡場景錨點核對（必做）**：同 scene 全部鏡抽首／中／末幀與 anchor 拼成 `T-008\shots\_scene\<scene>\compare.jpg` 並用 Read 看；逐項勾核 8 項（床／床頭櫃／壁燈／窗／插座／人物站位／道具／無鏡像）→ 寫入 `auditFindings.json.sceneAnchorCheck`；任一 FAIL → 該鏡 FAIL 且 `issues` 標 `sceneDrift`。只抄「場景鎖 ✓」＝審計無效（見 `references/scene-anchor-and-spatial-continuity.md` §6）。
   - **物理／空間合理性**：重力、家具與人體尺度、遮擋、光源方向、180° 軸線（世界坐標）都要對。
   - **粵語專案 ASR 台詞閘（2026-12-29 新增）**：若 `R-005/telaAssets/segments.json` 的 `language` 為 `yue-*`（粵語），`auditIntegrityCheck.mjs` 自動改用 `asrSimilarity.py --cantonese`——通用粵語口語↔書面語正規化（佢/他、仲/還、唔/不、返/回、嚟/來、咩/嗎、呢/這、嘅/的、咗/了、攞/拿、喺/在、哋/們、冇/沒…）＋ToJyutping 粵拼去聲調 LCS，硬閘為粵拼相似度 ≥0.70；`mismatches`／`toneDiffs` 列 warnings 供逐鏡人工覆核（不逐句硬改、不造假 PASS；<0.70 或重複／多字照樣 FAIL）。`T-008/shots/<code>/transcript.json` 必須用 faster-whisper `large-v3-turbo` `language=yue` 重跑覆寫；無台詞鏡用 `vad_filter=True`、不帶 initial_prompt 避免幻聽中文（見 `references/audit-guide.md`）。
5. 寫 `T-008\shots\<code>\auditFindings.json`（`verdict: "PASS"` 或 `"FAIL"`、`issues`、`coverage`…），再出報告：
   ```powershell
   node skills\T-telaPipeline\scripts\renderAuditReport.mjs --auditDir "<branch>\T-008\shots\<code>"
   ```
6. **快速運鏡／快速動作造成的殘影／拖影／鬼影或動作過快變形**（Step 4 第 9 項）：**★ 殘影優先（鐵則 24，2026-12-31 用戶定）：武戲／打鬥戲 FAIL 大多數由殘影造成——判 FAIL 前先做步驟 3.15「殘影優先判定」，`auditFindings.json` 填 `residualGhostAudit`；係殘影（非 VFX 特效鏡）→ 直接走本項殘影修復，唔好走普通重抽。** 直接自動單鏡時域去拖影修復（只支援一采）→ 會自動封存舊審計、重跑證據，之後必須複審：
   ```powershell
   node skills\T-telaPipeline\scripts\temporalRepair.mjs --folder "<branch>" --codes <code> --reason "殘影/拖影/動作過快變形"
   ```
   - **★ 適用範圍鐵律（2026-12-25 用戶定，強制）**：殘影修復**只修「快速運鏡／快速動作」造成的時序殘影、拖影、鬼影**（whip pan／快速搖鏡／快動作拖尾／動作過快變形）。**爆炸、煙塵、粉塵、粒子、火光、碎片、CG 等 VFX 特效鏡頭一律不得進入殘影修復**——特效是逐幀生成的畫面內容本身，時域去拖影修不了，強行修反而把特效修壞（A9 實測：爆炸只剩第 52 幀 1 幀、53 幀泛綠、54–56 幀人物完好復原）。**特效鏡頭出現殘影／拖尾 → 不是殘影修復的範圍**：改用普通一采單鏡重抽（`shotQueue.mjs --stage first --code <code> --force`，**不帶 `--temporal`**，必要時先改提示詞／負面詞），或標記為「特效建模問題」回報用戶。`temporalRepair.mjs` 與 `shotQueue --temporal` 已內建 VFX 守衛（`temporalAv.mjs` 的 `detectVfxPrompt`：掃該鏡正向提示詞，命中 VFX 詞直接拒絕並 exit 1，`--dryRun` 亦攔；`AUDIO LOCK` 音效模板句、「no explosion／never smoke／無煙霧」等否定說法不算命中；`negativePromptFile` 不參與判斷）。
   - **音軌鐵律（2026-12-25 用戶定，強制）**：殘影修復不得改動原鏡頭音軌——流程固定為「① 剪出有問題的鏡頭 → ② 分離畫面／音軌，原音軌 stream copy 保留（`T-007/temporal_src/<code>_<stamp>_orig.m4a`）→ ③ 只把畫面做殘影修復（引擎音軌丟棄）→ ④ 修復畫面時長對齊原音軌（`targetFrames = round(原音軌秒數×24)`＝分鏡幀數 `item.frames`；不等長用 `setpts` 線性伸縮後固定 24fps，等長 stream copy）→ ⑤ mux 合成（修復畫面＋原音軌）→ 才交付 `T-007/<code>.mp4` → 才 `shotConcat` 拼進整片母版」。由 `T-telaPipeline/scripts/temporalAv.mjs` 執行、`shotQueue --temporal` 自動調用；`shotQueue.json` 的 `stages.first.repair.av` 缺此欄＝舊流程，`temporalRepair.mjs` 判失敗，不得交付或拼母版。詳見 `references/generate-guide.md`「時域去拖影」與 `references/audit-guide.md`「時域去拖影自動單鏡修復」。
7. **跨鏡錨點矩陣（T-008 步驟 3.8，v1.9.0 必做）**：依 `references\crossShotConsistencyMatrix.md` 填 `auditScope`、`anchorTable`、`allowedVariations`、`consistencyMatrixV2`（鏡頭×八維，每格證據＋0–3 級）、`repairRouting`（L1–L4）、`hybridLightingCheck`（真人／AI 混合 8 項光照）、`regressionAudit`（修復前後同矩陣回歸）；最終判定只可 `PASS`／`CONDITIONAL PASS`／`FAIL`（3 級＝0 才可 PASS；2 級遺留需具名批准）。缺錨點 → `anchorGate: FAIL`，不得最終 PASS，回 T-004／T-006 補齊。
8. **出片質檢修復判定（FAIL 或要重抽時必讀）**：依 `references\modelQcRepair.md`——先五判 `keep / fix in post / edit one layer / re-roll / rewrite`；一次只改一個變量；同類失敗連續 2 次停抽診斷；動作鏡三通道驗收（靜音／只聽／逐幀關鍵接觸）＋鏡內完成層＋全段狀態層；改 prompt 按最小修復＋修復優先順序＋污染檢查；如觸發密封冷審，最多 2 輪、每輪新審閱者、只收 `VERDICT: PASS | REPAIR`。

### Step 3 — 問題鏡重抽（一采，只重抽問題鏡）

1. 判問題類型：台詞重複／缺字（隨機）可再抽 1–2 次；**殘影／拖影／鬼影（快速運鏡／快速動作時序殘影、非 VFX 鏡）→ 唔係普通重抽：先做步驟 3.15 殘影優先判定 → 走 `temporalRepair.mjs`／`shotQueue --temporal` 殘影修復（鐵則 24）**；**場景漂移** → 禁止盲目再抽，先回 Step 1.5 修 anchor set／Space Map／提示詞（同 scene 統一錨點後才重抽）；結構性問題 → 先改 prompt（`<branch>\T-006\telaAssets\prompts\<code>.txt` 或 `T-008\localRegen\prompts\<code>.txt`，取較新）。同類問題連續 2 次重抽仍出現 → 停抽改 prompt／改 anchor／改鏡別或補白模；同段累計 ≥5 次 → 停下來回報用戶。
   - **r46 重抽治理（2026-12-29 影院版教訓）**：每次重抽前必須先標根因六類之一（①角色鎖／②影院空間・銀幕內容鎖／③台詞指派與鏡長音節不匹配／④跨鏡動作狀態／⑤鏡別可讀性／⑥複雜連續動作白模），只改對應上游欄位再抽，禁止同一句 prompt 撞運氣；**一句一台詞**並寫 `speakerId`／`onCamera`／`offCamera`／`voiceGender`／`screenLayer`／`listenerLipsClosed`；鏡長預算＝鏡長/24－0.30s，華語 5–5.5 音節/秒（22f 只放 3–4 音節，7–10 音節至少 39–45f，金句尾留 0.4–0.6s）；每鏡寫 `actionState.stateIn/stateOut`，相鄰 `prev.stateOut == next.stateIn`，禁止重複起身；承擔認人或讀嘴型的關鍵句用中近景／特寫；**A10 類多步離場／上樓梯等複雜走位在首次一采前就建白模 previz 作 `<Video 1>`**，不要等重抽多輪才補；詳見 `references\auditFailureDigest.md` §10。
   - **v1.9.0 重抽前先過 Retake 五判**：`keep / fix in post / edit one layer / re-roll / rewrite`；可局部後期修或單層編輯的不得先整鏡重抽；`re-roll` 只限 prompt 合理但抽樣不理想；`rewrite` 必須指出 prompt 結構／容量／因果缺陷並只改缺陷與直接依賴。**一次只改一個變量**；改完 prompt 做污染檢查（當前來源／語義簇／跨欄目歸屬／必要重錨例外／負面詞邊界）。動作鏡重抽後按三通道驗收（靜音／只聽／逐幀關鍵接觸）＋鏡內完成層＋全段狀態層。
2. 重抽（單鏡雙錨）：
   ```powershell
   node skills\T-telaPipeline\scripts\shotQueue.mjs --folder "<branch>" --stage first --code A5[,A9] --force
   ```
   成功後自動撤銷一采確認（二采／超分已無人工確認）、**只清該鏡自己的下游二采／超分（「一采一改」：其他鏡已通過的二采／超分保留，不清空全片下游）**，並自動重做該鏡審計證據 → 回 Step 2 複審該鏡一采。**重抽完成後由 `autoFinish.mjs`（計劃任務 `TELA-AutoFinish`，每 2 分鐘）自動收口：起獨立審計代理做 T-008 審計 → 全 PASS 自動 `shotConcat --segment all` 重拼母版 → 自動在原對話發「继续」交付 Gate**（見鐵則 20）；唔需要人手盯住或者等原對話醒。
   - 之後（若二采／超分已做過）：全片一采 PASS → `shotConcat.mjs --folder "<branch>" --stage first --segment all` 重拼 `master_first.mp4` → **重新走 Gate 1**（發帶鏡號副本＋`T-008\gate\first\gateReport.md`，等用戶「通過」）→ 通過後**只重做該鏡二采**：`shotQueue.mjs --folder "<branch>" --stage second --code <鏡> --force` → 複審 → `shotConcat.mjs --stage second --segment all` 重拼 `master_second.mp4` → **唔使等用戶，自動只重做該鏡超分**：`shotQueue.mjs --folder "<branch>" --stage upscale --code <鏡> --force` → 複審 → `shotConcat.mjs --stage upscale --segment all` 重拼 `master_upscale.mp4` → **自動重做 T-009 至最終預覽**（超分帶鏡號副本＋帶 BGM 帶鏡號副本＋封面＋報告一次過發，等「通過／交付／成片」）。全程其他鏡二采／超分原封不動。**2027-01-01 新流程已冇 Gate 2／Gate 3**（二采／超分＝自動關卡）。
3. 循環直到**全片每一鏡 `verdict` PASS**。之後 `gate.mjs status --folder "<branch>"` 應顯示一采 `done N/N｜審計 PASS N/N`。

### Step 4 — 合成一采母版 + Gate 1

> **R 系列（2026-12-30 用戶定）**：不設 Step 1Z 台詞審閱版——一采完成後直接 Step 2 T-008 逐鏡審計全 PASS，之後直接行本步 `shotConcat --stage first --segment all`（唔加 `--skipAuditGate`）→ 自動生成帶鏡號副本 `T-007\delivery\master_first_labeled.mp4` → Gate 1 發帶鏡號副本。

```powershell
node skills\T-telaPipeline\scripts\shotConcat.mjs --folder "<branch>" --stage first --segment all
```
→ `<branch>\T-007\master_first.mp4`（frame-exact；看 `T-008\shots\boundaries\first\` 邊界圖；同時自動生成帶鏡號副本 `<branch>\T-007\delivery\master_first_labeled.mp4`）。

1. 寫 `T-008\gate\first\gateReport.md`（格式見 `references/gate-protocol.md`）。
2. 同步：`v0-sync sync --path "<productSlug>/<videoSlug>/T-007"`、`…/T-008`。
3. **發送並等待（Gate 1；交付即停）**：回覆中放**帶鏡號副本** `T-007\delivery\master_first_labeled.mp4`（先用 `FileBatchUpload` 取 URL → `RichMediaCard`）＋報告（`present_files`：`gateReport.md`、主審計 `auditReport.html`），然後跑
   ```powershell
   node skills\T-telaPipeline\scripts\gate.mjs deliver --folder "<branch>" --stage first --url "<FileBatchUpload URL>"
   ```
   寫明「已發送一采帶鏡號副本，等你回覆『通過』才會執行 `--approve first` 並進二采」→ **立即結束本回覆**（不得同一輪繼續二采或繼續等）。
4. **下一輪**（用戶喺對話回覆後；先 `gate.mjs status`）：用戶明確回覆「通過」後：
   ```powershell
   node skills\T-telaPipeline\scripts\shotQueue.mjs --folder "<branch>" --approve first --note "<用戶原文>"
   node skills\T-telaPipeline\scripts\gate.mjs record --folder "<branch>" --gate first --note "<用戶原文>"
   ```
   → 進 Step 5（二采）。**通過後全程自動接落去**：二采全鏡 PASS → `shotConcat --stage second --segment all` → 直接 `shotQueue --stage upscale --auto` → 超分全鏡 PASS → `shotConcat --stage upscale --segment all` → 直接 T-009 後期 → 最終預覽交付（唔使再等用戶，見 Step 5／6／7）。用戶要求修改 → 回 Step 3。

### Step 5 — 二采（整段 1 個 canvas storyboard job；**自動關卡，唔使等用戶**）

```powershell
node skills\T-telaPipeline\scripts\shotQueue.mjs --folder "<branch>" --stage second --auto
```
（`stageAutoReady('second')` 會驗 Gate 1 `approvals.first` 有效＋一采全鏡 T-008 PASS；**禁止** `--skipAuditGate`。）完成後切回 `A1_second.mp4…` 並自動準備 `T-008\shots\<code>_second\`。

- 逐鏡審計同 Step 2（全套重做，先核對回歸清單）。
- 問題鏡才 `shotQueue.mjs --folder "<branch>" --stage second --code <code> --force`（以該鏡已通過一采分鏡檔為來源，不重做一采、不改 prompt）→ 重審。**單鏡二采重抽只清該鏡自己的超分（其他鏡已通過的超分保留、不歸檔）** → `shotConcat --stage second --segment all` → **唔使等用戶，自動只重做該鏡超分**（`shotQueue.mjs --folder "<branch>" --stage upscale --code <code> --force`）→ 複審 → `shotConcat --stage upscale --segment all` → 自動重做 T-009 至最終預覽。
- 若二采階段發現的問題要回一采修（要改 prompt／殘影／場景漂移）：走 Step 3 的 `shotQueue.mjs --folder "<branch>" --stage first --code <code> --force`（**一采一改：只清該鏡自己的二采／超分，其他鏡已通過的二采／超分保留**）→ 依 Step 3 次序重審一采 → `shotConcat --stage first --segment all` → **重新走 Gate 1**（發帶鏡號副本＋報告，等用戶「通過」）→ 通過後自動：`--stage second --code <code> --force` → 複審 → `shotConcat --stage second --segment all` → `--stage upscale --code <code> --force` → 複審 → `shotConcat --stage upscale --segment all` → T-009 → 最終預覽。
- **全 PASS → 合成 → 直接自動接超分（2027-01-01 新流程：唔發用戶、唔等「通過」、唔使 `--approve second`／`gate.mjs record --gate second`）**：
  ```powershell
  node skills\T-telaPipeline\scripts\shotConcat.mjs --folder "<branch>" --stage second --segment all
  node skills\T-telaPipeline\scripts\shotQueue.mjs --folder "<branch>" --stage upscale --auto
  ```
  → `master_second.mp4`（自動生成帶鏡號副本 `T-007\delivery\master_second_labeled.mp4` 留檔；**新流程唔發用戶**）→ **同一輪直接入 Step 6 超分**。`T-008\gate\second\gateReport.md` 可留檔但唔發用戶。**唔准停喺二采等用戶。**

### Step 6 — 超分（整段 1 個超分 job；**自動關卡，唔使等用戶**）

```powershell
node skills\T-telaPipeline\scripts\shotQueue.mjs --folder "<branch>" --stage upscale --auto
```
（`stageAutoReady('upscale')` 只驗二采全鏡 done 且 T-008 PASS——**唔再要 `approvals.second`**。）完成後切回 `A1_upscale.mp4…`、自動準備 `T-008\shots\<code>_upscale\` → 逐鏡審計同 Step 2 → 問題鏡 `shotQueue.mjs --folder "<branch>" --stage upscale --code <code> --force` → 重審至全 PASS。
- **若超分階段發現的問題要回一采重抽**（例如殘影／拖影、要改 prompt、場景漂移）：`shotQueue.mjs --folder "<branch>" --stage first --code <code> --force`（**一采一改：只清該鏡自己的二采／超分，其他鏡已通過的二采／超分保留**）→ 重審該鏡一采 → `shotConcat.mjs --stage first --segment all` → **重新走 Gate 1**（發帶鏡號副本＋報告，等用戶「通過」）→ 通過後自動：`--stage second --code <code> --force` → 複審 → `shotConcat.mjs --stage second --segment all` → `--stage upscale --code <code> --force` → 複審 → `shotConcat.mjs --stage upscale --segment all` → **自動 T-009 → 最終預覽**。全程只動該鏡，其他鏡超分不受影響。
- **超分全 PASS → 合成 → 直接自動入 T-009（2027-01-01 新流程：唔單獨發用戶、唔等「通過」、唔使 `gate.mjs record --gate upscale`／`verify` 放行）**：
```powershell
node skills\T-telaPipeline\scripts\shotConcat.mjs --folder "<branch>" --stage upscale --segment all
```
→ `master_upscale.mp4`（自動生成帶鏡號副本 `T-007\delivery\master_upscale_labeled.mp4`；**留到最終預覽先發**）→ 寫 `T-008\gate\upscale\gateReport.md` → sync → **唔停，同一輪直接 Step 7（T-009 後期）**。`gate.mjs verify --gate upscale` 只作核對（自動關卡：全鏡 PASS＋全 PASS 母版存在且唔早於最後鏡頭）；**唔准停喺超分等用戶。**

### Step 7 — T-009 後期（超分全 PASS 自動後即刻接續，全程唔停做到「最終預覽」）

> **⚠ 2027-01-01 新流程覆寫（優先於下面舊字句）**：T-009 全程自動，**唔停 BGM 試聽／L*／R* Gate**。步驟 0 判定要唔要另配 BGM 後，要 BGM 就由代理按「2027-01-01 用戶鐵律｜BGM 由代理自己決定」自己調研、揀 B#、有版權就素材庫 L* 或 AI R* 自己揀一條（`apply-choice`／`apply-ai` 自己套用）；`bgmResearch.py --stage previews` 照跑，`--stage approve --choice <B#> --userReply "<代理決定（2027-01-01 新流程：用戶要求超分後全自動，唔停試聽）>"`；下面第 2、2.5、3 步所有「用 present_files 發全部 MP3／L*／R* 等用戶明確回覆」字句**新流程一律唔停**（只喺最終預覽交付時，如用戶想換 BGM 就當修改意見）。做完第 1→11 步 → 第 12 步＝**最終預覽交付**（超分帶鏡號副本＋帶 BGM 帶鏡號副本＋封面＋報告一次過發，發完即停）。

依 `references\post-guide.md`（v2.8.0，步驟 0–9），全部產物放 `<branch>\T-009\`。**超分全 PASS → 自動入 T-009，先做步驟 0 BGM 決策，再按下列 1→12 跑（全程唔停，做到最終預覽交付）**：
- **步驟 0（2026-12-29 用戶定）**：先掃描**所有** `R-*` 目錄（不只 `R-001`，本專案原片實際在 `R-002`）的原視頻／stems，判定原片有無 BGM（對白／影院底噪／音效 ≠ BGM），按用戶指示分流：
  - **保留原聲、不加 BGM**（原片無 BGM 且用戶未要求另配→默認此分支）：跳過下面第 2、2.5、3、4、5、6、7 步（全部 BGM 調研／試聽／版權替換／配樂總綱／合成／混音／`masterAudio.py` 母帶）；`prepareBgmCover.py` 仍跑以產生封面／文案 context，但 `bgmResearch.json` 模板不填、不阻擋。**`T-009\final_master.mp4` 直接 `Copy-Item` 自已批准畫面母版 `T-007\master_upscale.mp4`（核 SHA-256 相同，不重編碼）**；報告如實量測 `ebur128` 的 Integrated／True Peak／LRA，寫明「沿用母版原音軌、未重做母帶」，不得宣稱已達 -14 LUFS。仍照做第 8 步封面、第 9 步文案、第 11 步報告、第 12 步同步交付。
  - **另配 BGM（2027-01-01 新流程：全程唔停，代理自己揀）**：才按第 2→7 步全套（調研→≥4 完整 MP3 previews→代理自己揀 B#→版權檢查／替換→總綱→合成→混音→母帶）；第 3 步 `bgmResearch.py --stage previews` 照跑，但**唔發用戶、唔停等回覆**——代理按「2027-01-01 用戶鐵律｜BGM 由代理自己決定」自己揀最貼合 B#（先不理版權；唔使等用戶）→ 跑 `bgmLibrary.py --stage selected-status --choice B#`：exit 0（已確認版權）直接 `bgmResearch.py --stage approve --choice B# --userReply "<代理決定（2027-01-01 新流程：用戶要求超分後全自動，唔停試聽）>"` exit 0；exit 3（needsFallback）才做第 2.5 步：代理自己喺素材庫 L*（`apply-choice`）或 AI 生成 R*（`apply-ai`）兩條路揀一條自己套用 → `previews` → `approve` 後繼續第 4 步及之後（全程唔停，唔使問用戶）。
  - **BGM 被撤回**：`final_master.mp4` 回退無 BGM 畫面母版；清除 `copy/`、`publish/` 全部平台 metadata／description／caption／報告中的 BGM 曲名、作者、CC BY attribution、素材來源，重跑文案 finalize 與 `preparePublish.py` 重建發布包；`final_bgm.mp4` 只留歷史不交付。

1. **讀劇本＋準備 BGM 分段、原視頻參考、調研模板、封面候選與 faceoff 四段文字**（四段文字每次按本片 T-002／T-003 重新提煉，不照抄舊案例）：
   ```powershell
   py -3 skills\T-telaPipeline\scripts\prepareBgmCover.py --video "<branch>\T-007\master_upscale.mp4" --folder "<branch>" --projectDir "<branch>" --t008Audit "<branch>\T-008" --eyebrow "<品類詞 2–5 字>" --title "<上行痛點 4–6 字>" --line2 "<下行後果 7–10 字>" --brand "<品牌原名>" --platform "<平台>" --variants zh-Hant,zh-Hans
   ```
   → 讀 `T-009\bgmCoverContext.md`、`bgmBrief.json`（逐鏡分段＋moodKey＋dialogueHint D0–D2＋reference 原視頻偵測）、`bgmResearch.json`（status=pending；reference／segments／suggestedQueries／候選模板／previews／userApproval）、`covers\coverBrief.json`（faceoff 版式、文字區、平台規格、safeArea）。如有原視頻（掃描所有 `R-*`，如 `<branch>\R-001\source\source.mp4` 或實際的 `R-002\source\source.mp4`、`R-*\rea\stems\original.wav`、`R-*\rea\video\sound.md`／`rhythm.md`）先讀；亦可用 `--referenceVideo` 指定。
2. **（僅在步驟 0 決定另配 BGM 時）熱門 BGM 網上調研與選用（先調研，不可跳過）**：
   - 先讀 `references\bgmResearch.md`。若有原視頻參考：先檢視 `bgmResearch.json.reference` 與原片聲音分析，填 `reference.reviewed=true`、`observations`（原片 BGM 情緒／BPM／樂器／卡點／聲音設計觀察 ≥12 字）、`howUsed`（如何參考風格／節奏／結構，不直接抄音軌 ≥8 字）。
   - **上網調研**：用 WebSearch／`general_search`／平台搜尋實際跑 ≥2 條查詢（抖音／汽水音樂熱歌榜／TikTok Creative Center 等），把查詢寫入 `queries`，並找 **≥4 個熱門且符合本片的 BGM 候選** 填入 `candidates`：`title`、`artist`、`platform`、`bpm`、`mood`、`heatEvidence`（榜單名次／播放量／使用量／日期）、`sourceTitle`、`sourceUrl`（實際 http(s) 連結）、`checkedAt`、`heatVerified`（沒有可驗證熱度就 false，不捏造）、`fitReason`（為何符合本片此段）、`licenseStatus`、`licenseCleared`（未確認授權一律 false）。
   - **做選擇**：`selection.decisions` 必須覆蓋全部 segments（`segmentIds: ["ALL"]` 或逐段 ID，不漏不重複）；每項指定 `candidateId`、`composeRoute`（`text_to_music`／`synthBgm`／`licensed-audio`）、`targetBpm`（可選 40–220）、`styleBrief`、`promptStyleEn`（英文風格描述，不含真實曲名／藝人名／品牌／電影名）、`whyChosen`；寫 `decisionRationale`／`rejectedNotes`，`status` 改 `decided`、`checkedAt` 填查證日期。`licensed-audio` 只在該候選 `licenseCleared=true` 且有 `licenseStatus` 時允許；否則改用 `text_to_music`／`synthBgm` 依其風格重新編排。
   - 跑調研 Gate：
     ```powershell
     py -3 skills\T-telaPipeline\scripts\bgmResearch.py --stage research --folder "<branch>"
     ```
     → `T-009\bgmResearch.md`；**exit 0 才可進第 3 步**（pending、候選不足、原視頻未檢視、決策未覆蓋段落、prompt 含真實曲名或未授權 licensed-audio 都會 exit 2；要重建模板用 `bgmResearch.py --stage prepare --folder "<branch>" --force`）。
2.5. **所選 BGM 版權檢查與同風格替換（2027-01-01 新流程：代理喺第 3 步自己揀 B# 後即做；如所選 B 有版權／未確認授權才做；先素材庫、後 AI，不可並行；全程由代理自己揀 L*／R*，唔停等用戶——下面「發用戶選／停下等用戶」字句新流程一律唔用）**（詳見 `references\bgmLibraries.md`）：
   - 先跑 `bgmLibrary.py --stage selected-status --folder "<branch>" --choice B#`：**exit 0** = 已確認授權，直接回第 3 步 approve → 第 4 步，不用做本步；**exit 3** = `needsFallback`（所選 B 有版權／未確認授權），才做以下替換，**只針對所選 B#**。
   - **第一階段：素材庫同曲／同類風格替換**。prepare／search（用 `--candidate B#`；10 個素材庫＝國內愛給網／淘聲網／耳聆網 + 海外 Pixabay／Mixkit／Incompetech／Freesound／FMA／Openverse／Musopen；自動搜 Mixkit／Incompetech／Freesound／愛給網標題，海外經香港代理、國內直連，失敗記 `blocked`＋原因）：
     ```powershell
     py -3 skills\T-telaPipeline\scripts\bgmLibrary.py --stage prepare --folder "<branch>" --candidate B# --force
     py -3 skills\T-telaPipeline\scripts\bgmLibrary.py --stage search --folder "<branch>" --candidate B#
     ```
   - 手動搜其餘庫（只填 B# × 未 checked 的 6 庫：tosound／ear0／pixabay／fma／openverse／musopen；瀏覽器或 `general_search`，海外經香港代理或 general_search；不可讀取就記 `blocked`＋HTTP／JS 證據，不得假裝 none）→ 讀 `T-009\bgmLibrarySearch.md` 的連結，把 B# × libraryId 填入 `T-009\bgmLibraryManual.json`（query／status／note／results；results 可帶 audioUrl 或 localFile）→ merge：
     ```powershell
     py -3 skills\T-telaPipeline\scripts\bgmLibrary.py --stage merge --folder "<branch>" --manual "<branch>\T-009\bgmLibraryManual.json"
     ```
   - download ＋ verify（只針對 B#）：同曲（exact）優先；無同曲就下載相似風格（similar）完整 MP3 為替換候選 L1..Ln（每庫最多 2、所選 B 最多 6；`bgmAcquire.py` 國內直連／海外 `--network hk`；MP3、長度 ≥ max(8 秒, 影片長度)、sha256 不重複且不與 B 重複；只可商用授權 CC0／PDM／CC BY／Pixabay／Mixkit，CC BY 保留 attribution，排除 NC／ND）：
     ```powershell
     py -3 skills\T-telaPipeline\scripts\bgmLibrary.py --stage download --folder "<branch>" --candidate B#
     py -3 skills\T-telaPipeline\scripts\bgmLibrary.py --stage verify --folder "<branch>" --candidate B#
     ```
     verify Gate 必須 PASS（B# × 10 庫 checked、有同曲要下載、無同曲但有余曲要下載、全部 L*.mp3 合格、寫 `bgmLibraryManifest.json`）；exit 0 才可發 L*。全部庫都冇結果會 warning（沒有 L*，直接跳去第二階段 AI 生成，不可聲稱有素材庫替換）。
   - **有 L*.mp3 時**：用 `present_files` 逐個把全部 L* 發用戶再選，文字列明每個 L*（取代 B#／來源庫／exact 或 similar／授權 attribution／時長），**發完停下等用戶明確回覆**：選 L# → 跑 `bgmLibrary.py --stage apply-choice --folder "<branch>" --choice L#`；回覆「唔合適／再試／用 AI」→ 才去第二階段；**用戶未回覆前不得先做 AI、不得套用或合成**。
   - **第二階段：AI 同風格生成（只在素材庫 0 個可下載結果（verify warning），或用戶明確回覆 L* 唔合適／要求再試後才做；不可與素材庫並行）**：依所選 B# 的風格／BPM／情緒，用 `text_to_music`（純器樂、prompt 不含真實歌名／藝人／品牌）或本機 `synthBgm` 生成至少 1 條完整同風格 BGM MP3，存 `T-009\bgm\ai_replacement\R1_<名稱>.mp3`（≥影片長度且 ≥8 秒，sha256 不重複）；**用 `present_files` 逐個發全部 R* 給用戶選**，文字列明 R*（AI 同風格／生成方式／風格 BPM／時長），**發完停下等用戶明確回覆**；選 R# → 跑 `bgmLibrary.py --stage apply-ai --folder "<branch>" --choice B# --file "bgm\ai_replacement\R1_<名稱>.mp3" --title "<曲名>"` → `bgmResearch.py --stage previews` → `bgmResearch.py --stage approve --choice B# --userReply "<用戶原文>"`。
3. **準備 ≥4 個完整 BGM MP3 → `previews` → 代理自己揀 B#（2027-01-01 新流程：唔發用戶、唔停；原本「發全部 B 候選畀用戶試聽」已取消）**：
   - 為**每個候選**準備一條完整 BGM MP3：`T-009\bgm\previews\B1_<名稱>.mp3`、`B2_...`、`B3_...`、`B4_...`（至少 4 個）；MP3 格式（libmp3lame、48kHz 立體聲、192kbps），**長度至少等於影片長度且 ≥8 秒**（例：16.4 秒影片每條 ≥16.4 秒，建議 17 秒）；4 個檔案內容必須互不重複（sha256 不同），不可用短切片或複製同一檔充數。
   - **來源合規**：未取得商用授權的熱門歌曲（`licenseCleared=false`）**不可下載盜版或抽出原曲音軌**，只可作風格／節奏／BPM／結構參考，用 `text_to_music`（純器樂、prompt 不含真實曲名／藝人／品牌）或本機 `synthBgm` 依該候選風格生成完整原創 BGM 候選 MP3；`licensed-audio` 候選只在 `licenseCleared=true` 時用 `bgmAcquire.py` 取得授權音檔再轉 MP3。`previewNote` 如實寫「原創風格候選（依熱門趨勢重新編排，非原曲）」或「授權素材原曲」。
   - 把每個檔案路徑填入 `candidates[].previewMp3`（相對 `T-009`，如 `bgm\previews\B1_<名稱>.mp3`）與 `previewNote`，跑：
     ```powershell
     py -3 skills\T-telaPipeline\scripts\bgmResearch.py --stage previews --folder "<branch>"
     ```
     → 檢查每個候選有完整 MP3、實際 MP3 音訊、長度 ≥ max(8 秒, 影片長度)、≥4 個且 sha256 互不重複；通過寫 `T-009\bgmPreviewManifest.json`、`bgmResearch.md`，`status=awaiting_approval`；**exit 0 仍不可合成**。
   - **2027-01-01 新流程（唔停試聽 Gate；唔使 `present_files` 發 MP3 畀用戶、唔使等用戶揀）**：`previews` exit 0 後，代理按貼合度／卡點可控性自己揀最合嘅 `B#`（記低理由，之後寫入 `bgmCoverReport.md` 同 `bgmResearch.md`），直接跑版權檢查：
     ```powershell
     py -3 skills\T-telaPipeline\scripts\bgmLibrary.py --stage selected-status --folder "<branch>" --choice B#
     ```
     - **exit 0（已確認版權）**：直接去 approve；**不要**做第 2.5 步素材庫搜尋。
     - **exit 3（needsFallback：所選 B 有版權／未確認授權）**：做第 2.5 步，但**代理自己揀**：素材庫 L*（`apply-choice`）或 AI 生成 R*（`apply-ai`）兩條路自己揀一條套用 → 重跑 `bgmResearch.py --stage previews` → 去 approve。唔使發用戶、唔使等回覆。
   - 版權檢查通過／替換已套用後，若所選候選與 `selection.decisions` 原本不同，先把 decisions 的 `candidateId`、`targetBpm`、`styleBrief`、`promptStyleEn`、`whyChosen` 改成所選候選；然後跑：
     ```powershell
     py -3 skills\T-telaPipeline\scripts\bgmResearch.py --stage approve --folder "<branch>" --choice <所選ID或B#> --userReply "<代理決定（2027-01-01 新流程：用戶要求超分後全自動，唔停試聽）>"
     ```
     exit 0 後 `status=approved`、`userApproval.approved=true`，才可繼續第 4 步及之後。
4. **配樂總綱與 Cue 提示詞（電影級配樂；`bgmCompose.py` 強制驗證用戶已批准）**：
   ```powershell
   py -3 skills\T-telaPipeline\scripts\bgmCompose.py --folder "<branch>" --theme "<片名／主題>"
   ```
   → `T-009\bgmScorePlan.json`、`bgmScoreBible.md`（Global Score Bible：音色宇宙、調性、BPM、Sonic Anchor、Leitmotifs；選定 `targetBpm`／`promptStyleEn`／`styleBrief` 已注入對應 Cue；每 Cue 的 formatA／formatB／formatC＋D0/D1/D2 對白避讓＋8 項自檢＋`researchGate: PASS` 與調研摘要章節，含 MP3 試聽數、用戶選定與回覆原文）。缺少／pending／awaiting_approval／未批准／decisions 與批准不符／MP3 不合格的 `bgmResearch.json` 會被拒絕（exit 1，無跳過旗標）。規則見 `references\bgmScore.md`。
5. **依調研選定路線合成／取得 BGM（只在用戶批准後）**：
   - **路線 A：`text_to_music`（AI 依調研風格直出）**：用 `text_to_music`（seed-music-doubao）逐 Cue 生成——`prompt` 取該 Cue 的 formatA／formatB 融合描述（已含調研 `promptStyleEn` 與 `targetBpm`），`duration` 取 Cue 時長整數秒（1–360），純器樂**不傳 `lyrics`**；m4a 存 `T-009\bgm\cue_<CUE>.m4a`（可經 `bgmAcquire.py --file ... --site seed-music --license "AI 原創生成（依 bgmResearch.json 選定風格重新編排）"` 落地留 provenance）。
   - **路線 B：`synthBgm`（本機離線，讀調研後 BPM／風格）**：
     ```powershell
     py -3 skills\T-telaPipeline\scripts\synthBgm.py --folder "<branch>" --all --writeRecommendations --mergeRecommendations "<branch>\T-009\bgmRecommendations.json"
     ```
     → `T-009\bgm\synth_<CUE>_<SEG>.wav`、`bgmSynthesis.json`、`bgmRecommendations.synth.json`（原創 rank1＋`localFile`）。可用 `--cue` 只重做某段。
   - **路線 C：`licensed-audio`（僅 `licenseCleared=true`）**：依 `references\bgmSources.md` 從授權素材站取得，用 `bgmAcquire.py --url/--file ... --license "..."` 下載並寫 `bgmProvenance.json`，把選定曲目在 `bgmRecommendations.json` 條目加 `localFile`（或用下一步 `--bgm` 指定）直接混音。未授權熱門曲只可作風格／節奏／結構參考，不得直接混入成片。
6. **混入 BGM（ffmpeg）**：
   ```powershell
   py -3 skills\T-telaPipeline\scripts\prepareBgmMix.py --recommendations "<branch>\T-009\bgmRecommendations.synth.json" --video "<branch>\T-007\master_upscale.mp4"
   py -3 skills\T-telaPipeline\scripts\mixBgm.py --plan "<branch>\T-009\bgmMixPlan.json" --output "<branch>\T-009\final_bgm.mp4"
   ```
   → 檢查 `missingFiles` 為空、`bgmMixResult.json` 時長正確；對白段 35%／無對白 65% ducking。若該片是 D2 密對白且無合適 BGM，可保留 `master_upscale.mp4` 原聲並在報告寫明。
7. **（僅有 BGM 分支）音訊母帶（loudnorm）**：
   ```powershell
   py -3 skills\T-telaPipeline\scripts\masterAudio.py --video "<branch>\T-009\final_bgm.mp4" --output "<branch>\T-009\final_master.mp4"
   ```
   核對 `masterAudioResult.json` 的 `after`：Integrated ≈ -14±1 LUFS、True Peak ≤ -1 dBTP、LRA 11（短視頻 LRA 偏低如實記錄）。**`T-009\final_master.mp4` 是最終母版**。**無 BGM 分支不跑此步**：直接 `Copy-Item <branch>\T-007\master_upscale.mp4 <branch>\T-009\final_master.mp4` 並核 SHA-256 相同；用 `ffmpeg -i ... -af ebur128=peak=true -f null -` 如實量測原母版 LUFS／TP／LRA 寫報告，註明「未重做母帶」，不宣稱 -14 LUFS。用戶要求「直接以超分母版作最終成片」時不得擅自 remaster。
8. **短視頻封面（先讀劇本 T-002／T-003；預設 faceoff 對立痛點大字報版式；只蒸餾排版／佈局，不固化文字）**：
   - 先讀 `references\faceoffLayout.md`（版式／排版蒸餾：四層骨架、字級公式、字位、描邊、漸層、安全區、QA；`references\examples\faceoffLayoutRef\` 只作比例對照）與 `references\coverBriefAndPrompt.md`（意圖分流、平台版位比例：抖音 9:16、小紅書 3:4、微信公眾號 2.35:1、YouTube 16:9、IG 4:5 等；Prompt 按 9 維寫全存 `T-009\covers\prompts\`，文字一律 PIL controlled-typeset）。
   - 文字（每次由本片 T-002／T-003 重新提煉，不得照抄舊案例）：`--eyebrow "<品類詞 2–5 字>" --title "<上行痛點 4–6 字>" --line2 "<下行後果 7–10 字>" --brand "<品牌原名>"`；**不要**「必看」徽章、**不要** PC/ABS／3C 等專業名詞賣點、**不要**副標題／highlight 拆詞。
   - 背景：依本片劇情把男女主放左右兩側對峙（身體前傾、像吵架、中間留深色負空間；動作與道具依劇情），用角色參考圖＋對峙幀生成 9:16 無字主視覺存 `T-009\covers\ai\faceoff_bg.png`，**生成後逐項對照 `Cxx`／`Cxx_FACE`：眼鏡有無、髮型、鬍鬚、服裝、配件、產品無重複／無多餘道具**；AI 曾替無眼鏡男主 C02 擅加金屬細框眼鏡（舊 QA 漏檢），有誤用 `image_edit` 只改眼部／該部位再重出全部比例。9:16 直版背景不可裁 16:9，要出 16:9 需另生專用橫版背景（如 `faceoff_bg_16x9.png`）。
   ```powershell
   py -3 skills\T-telaPipeline\scripts\makeCover.py --brief "<branch>\T-009\covers\coverBrief.json" --background "<branch>\T-009\covers\ai\faceoff_bg.png" --eyebrow "<品類詞>" --title "<上行痛點>" --line2 "<下行後果>" --brand "<品牌原名>" --styles faceoff --ratios 9:16,3:4,16:9 --variants zh-Hant,zh-Hans
   ```
   → `cover_faceoff_9x16_trad.jpg`／`cover_faceoff_9x16_simp.jpg`（另 3:4、16:9 共 6 張）＋`thumbs\`＋`coverSheet.jpg`＋`coverManifest.json`。**逐張打開檢查**（兩張臉完整、左右對峙、**眼鏡有無／配件與角色參考一致、產品無重複**、上行白＋下行亮黃、字級比例符合 `faceoffLayout.md`、繁簡文字正確、`thumbReadable` 全 true、無徽章／無賣點／無副標題、四段文字為本片新提煉、16:9 用專用橫版背景）；品牌名繁簡兩版都不轉。**分批跑 `makeCover.py` 會覆寫 `coverManifest.json`／`coverSheet.jpg`，必須合併 manifest 再呼叫 `build_contact_sheet` 重建總覽，6 張齊全才算 PASS。** 規則見 `references\coverDesign.md`。
9. **發布文案與 Hashtag（先上網調研熱門文案＋對應 Hashtag，再決定用哪個；上限 5 個＝3 蹭熱度＋2 品牌／店鋪／產品）**：
   - 先讀 `references\copyAndHashtags.md`；產生上下文、草稿模板與調研模板：
     ```powershell
     py -3 skills\T-telaPipeline\scripts\makeCopyHashtags.py --stage prepare --folder "<branch>" --platform douyin --brand "<品牌>" --product "<品類>" --variants zh-Hant,zh-Hans
     ```
     → `T-009\copy\copyContext.md`（含建議查詢）、`copyDraft.json`、`copyResearch.json`。
   - **網上調研（必做，不得跳過）**：用 WebSearch／`general_search`／平台搜尋實際跑 ≥2 條查詢（例：`{平台} {核心痛點} 爆款文案 熱門標題`、`{平台} {品類} 熱門話題 hashtag`），記錄到 `copyResearch.json`：`queries`、≥3 條 `copyCandidates`（headline、hookPattern、angle、evidence、sourceTitle、sourceUrl、checkedAt、heatVerified、whyRelevant）、≥6 個 `hashtagCandidates`（tag、evidence、sourceTitle、sourceUrl、checkedAt、heatVerified、whyRelevant）。查不到熱度如實寫「未查得即時熱度」＋`heatVerified:false`，不得捏造。
   - **做選擇**：在 `selection` 選 `copyCandidateIds`（1–3 條文案模式）＋`trendingHashtagIds`（3 個 Hashtag 候選）、寫 `decisionRationale`，`status` 設 `"decided"`；跑調研 Gate：
     ```powershell
     py -3 skills\T-telaPipeline\scripts\makeCopyHashtags.py --stage research --folder "<branch>"
     ```
     → `copyResearch.md`；exit 0 才可寫稿。
   - **寫文案＋填 `copyDraft.json`**：只參考選定句式的結構／節奏（不得逐字抄襲）＋本片劇本與已確認事實（不虛構功效、價格、優惠、證書、數據），不用廣告法絕對化用語；標題符合平台上限（抖音 30／小紅書 20／視頻號 16）；`hashtags.trending` 填已選 3 個候選的 tag（`finalize` 自動帶入來源證據），`hashtags.owned` 填 2 個自建（1 品牌＋1 店鋪／產品，例 `#品牌`＋`#品牌品類`；品牌名不轉繁簡）。
   - 執行 finalize：
     ```powershell
     py -3 skills\T-telaPipeline\scripts\makeCopyHashtags.py --stage finalize --folder "<branch>"
     ```
     → `copyBrief.json`（含 `research` 摘要）、`hashtags.json`、`caption.txt`、`caption_<lang>.txt`、`caption.md`、`copyResearch.md`；必須 exit 0 且 `qa.allOk=true`、`qa.researchOk=true`（已調研＋剛好 5 個＝3 trending＋2 owned；不合格 exit 2）。此文案包供 `S-socialPublish` 以 **`skills\S-socialPublish\scripts\preparePublish.py --title ... --description ... --tags "..."`** 接入（**沒有 `--copyBrief` 參數**；由 `copyBrief.json` 逐項傳入，PowerShell tags 整串加引號）；成片／BGM／封面改版後重建發布包並清除舊 BGM attribution。**T-009 完成交付時，最終回覆正文必須把文案與 Hashtag 清單以「外星人 60s v2」對話形式（`**繁體版**`／`**簡體版**` 各一個 ```text 圍欄：標題、空行、正文、空行、5 個 Hashtag 一行）完整貼在對話中（不可只放 `caption.md`／`hashtags.json` 附件）——見下方 r47 鐵律。**
10. **配音與聲音後期（有旁白／改配音／音效需求時）**：依 `references\voiceAndSoundPost.md` 寫角色聲線卡、對白配音表、固定四維配音提示詞（場景／人物狀態／發聲方式／台詞）、音效四層清單、`subtitles\*.srt`，合成配音放 `T-009\voice\` 並以 ffmpeg 疊入後重跑 `masterAudio.py`（有用戶要求／新增配音才做；無 BGM 且用戶指定直接用超分母版時不要私自重做母帶）；無需求時在報告寫「沿用 T-008 音軌／Tela 對白」。
11. **寫 `T-009\bgmCoverReport.md`**：**先寫步驟 0 BGM 決策與最終成片來源**（實際掃描到的 `R-*` 路徑、原片有無 BGM 判定、用戶指示；**無 BGM 分支**寫「`final_master.mp4` = 已批准畫面超分母版（如 `T-007/master_upscale.mp4`）原樣複製，未混音未母帶」，列 SHA-256 與 `ebur128` 實測 LUFS／TP／LRA；若 BGM 曾被加入後撤回，寫明已清除文案／publish 的 BGM 曲名／作者／CC BY attribution／素材來源並重建發布包，`final_bgm.mp4` 只列歷史）；**有 BGM 分支才寫** 熱門 BGM 網上調研摘要（實際查詢、候選數、原視頻參考路徑與 observations／howUsed、每段選定候選／平台／BPM／熱度證據／來源 URL／heatVerified／授權、合成路線、styleBrief／promptStyleEn、whyChosen／decisionRationale／否決備註、調研 Gate 結果）＋≥4 個完整 BGM MP3 試聽清單（檔名／時長／大小／sha256／previewNote）、已用 `present_files` 先發 B1..Bn 的紀錄與用戶選定候選 `approvedCandidateIds`／批准時間／回覆原文 `userReply`、selected-status 結果、如 needsFallback 才寫同風格替換摘要、配樂總綱摘要（含 `researchGate: PASS`）、每 Cue 生成路線與合成量測（LUFS／TP）、BGM 來源與授權（provenance）、混音與母帶 before/after；**封面成品與縮圖檢查**（版式對照 `faceoffLayout.md`、角色眼鏡／配件對照、16:9 專用背景、6 張齊全與 manifest 合併）、**網上調研摘要（查詢、候選數量、選用文案模式與來源、選用 trending Hashtag 與證據／URL、否決備註）＋發布文案與 5 個 Hashtag（3 蹭熱度＋2 自建；列理由與熱度證據／`heatVerified`）**、配音／音效／字幕（若有）、限制。
12. **Projects 同步＋最終預覽交付（2027-01-01 新流程：一次過發「超分帶鏡號副本」＋「帶 BGM 帶鏡號副本」＋封面＋報告，發完即停等「通過／交付／成片」）**：
   ```powershell
   node skills\T-telaPipeline\scripts\projectsSync.mjs sync --path "<productSlug>/<videoSlug>/T-009" --message "T-009：<productSlug>/<videoSlug> 配樂、封面與後期"
   ```
   回傳 `ok:true` 且 `pushed:true` 才可回報成功。最終預覽交付內容（一次過）：
   - **兩支帶鏡號副本**（畫面左上角已標鏡號；母版保持乾淨）：`<branch>\T-007\delivery\master_upscale_labeled.mp4`（超分）＋ `<branch>\T-009\final_master_labeled.mp4`（帶 BGM 成片）。`gate.mjs deliver --stage final` 會自動經 `shotLabelPreview.mjs --stage final` 生成／核對 `final_master_labeled.mp4`。`FileBatchUpload` 上傳後放**同一個** `<RichMediaCard>`：
     `<RichMediaCard>{"refs":["<超分帶鏡號副本 URL>","<帶 BGM 帶鏡號副本 URL>"]}</RichMediaCard>`
   - **報告／封面／文案**：`present_files` 發 `T-008\gate\upscale\gateReport.md`＋代表 `auditReport.html`＋`T-009\bgmCoverReport.md`＋`coverSheet.jpg`／主封面＋`caption.md`／`hashtags.json`（唔可以只發 MP4）。
   - **正文**：必須直接貼「文案＋Hashtag 清單」，格式固定照外星人 60s v2 對話：`**繁體版**` 下面一個 ```text 代碼塊，接 `**簡體版**` 下面一個 ```text 代碼塊；每塊依序為標題、空行、正文全文、空行、5 個 Hashtag 一行（繁簡雙版兩版都列；唔用「標題：／正文：／Hashtag：」標籤），唔可以只寫「詳見 caption.md／hashtags.json」。再加「交付摘要」（超分＋帶 BGM 版本、逐鏡 PASS、後期做咗咩、BGM 由代理自選邊個＋理由、混音／母帶前後數值、封面清單、限制、母版規格、下一步；畫面左上角已標鏡號）。結尾提示：要改（畫面／BGM／封面／文案）直接講；如需社交媒體發布用**獨立技能 `S-socialPublish`**。
   - **記錄交付**：
     ```powershell
     node skills\T-telaPipeline\scripts\gate.mjs deliver --folder "<branch>" --stage upscale --url "<超分帶鏡號副本 URL>" --reports "<T-008\gate\upscale\gateReport.md|auditReport.html>"
     node skills\T-telaPipeline\scripts\gate.mjs deliver --folder "<branch>" --stage final --url "<帶 BGM 帶鏡號副本 URL>" --reports "<T-009\bgmCoverReport.md|coverSheet.jpg|主封面|caption.md|hashtags.json>"
     ```
   - **發完立即結束回覆（最終預覽交付即停）**，等用戶回覆「通過／交付／成片」或修改意見。**唔使再停 BGM 試聽 Gate**（BGM 已由代理按 2027-01-01 鐵律自選）。不得同一輪再開其他生成任務。

   - **⚠ 2027-01-01 用戶鐵律｜用戶喺最終預覽講「通過／交付／成片」→ 發乾淨冇鏡號母版 `T-009\final_master.mp4`**：先
     ```powershell
     node skills\T-telaPipeline\scripts\gate.mjs accept --folder "<branch>" --note "<用戶原文>"
     ```
     （核 `final_master.mp4` 存在＋sha256 等於最終預覽交付記錄，寫 `deliveries.final.userApproved`）→ `manage_environment get_current` 取當前對話 `project_directory` 同 env_id → 把 `<branch>\T-009\final_master.mp4` copy 入去 → `<RichMediaCard>{"refs":[{"ref":"C:\\Users\\USER\\Doubao\\chats\\<日期>\\new-chat-<N>\\final_master.mp4","env_id":"<當前 env_id>"}]}</RichMediaCard>`。**唔可以用 `aka.doubaocdn.com` URL ref 交成片 — 豆包移動端只會顯示成普通連結，用戶下載唔到 MP4 檔**（2027-01-01 實測）；`gate.mjs deliver --url` 照記錄 URL，但實際發給用戶的 RichMediaCard 用**本機路徑＋env_id**。**發嘅係乾淨冇鏡號 `final_master.mp4`，唔係 `final_master_labeled.mp4`。**

### Step 8 — 完成回報

用戶最終講「通過／交付／成片」→ `gate.mjs accept` → 發乾淨冇鏡號 `T-009\final_master.mp4`（本機路徑＋env_id RichMediaCard）之後嘅完成回報列出：各階段結果（一采／二采／超分 PASS 數、Gate 1 記錄時間、最終預覽交付時間、`userApproved.note`）、母版路徑（`T-009\final_master.mp4`）、T-008 審計報告連結、T-009 產物（`bgmCoverReport.md`、封面、文案）、Projects 同步 commit。若有未完成或限制（未混 BGM、無 ASR 等）如實寫明。

## Gate 發送／等待協議（摘要，完整見 `references/gate-protocol.md`；**2027-01-01 新流程：只有 Step 1Z／Gate 1／最終預覽三個停等點，二采／超分／T-009 全自動**）

- **MP4**（在最終回覆文字中；帶鏡號副本，畫面左上角已標鏡號）：
  `<RichMediaCard>{"refs":["<FileBatchUpload URL 或本機路徑>"]}</RichMediaCard>`
  （JSON 內 Windows 反斜線要寫成 `\\`；最終預覽＝同一個 tag 放兩支：超分 `master_upscale_labeled.mp4`＋帶 BGM `final_master_labeled.mp4`；不可與 present_files 重複交付同一檔。）
- **報告（必發，唔可以只發 MP4）**：用 `present_files` 工具發 `gateReport.md`（必發）＋代表逐鏡 `auditReport.html`（1–3 份）；Step 1Z 發逐鏡台詞表；最終預覽發 `T-008\gate\upscale\gateReport.md`＋`T-009\bgmCoverReport.md`＋`coverSheet.jpg`／主封面＋`caption.md`／`hashtags.json`。**對話正文亦要寫「交付摘要」**：Gate 名／階段、N/N PASS、逐鏡 verdict、已修／遺留問題、限制（未跑 ASR 等如實寫）、母版規格（幀／秒／MB／sha256 前 8 位）、下一步。
- **記錄交付**：`node skills\T-telaPipeline\scripts\gate.mjs deliver --folder "<branch>" --stage <first|upscale|final|review> --url "<URL>" [--reports "…"]`（寫 `T-007\deliveryState.json`，記 sha256／時間／URL，狀態＝等用戶回覆；`--stage second` 只作舊項目相容，新流程唔用）。最終預覽要分別 `deliver --stage upscale`（超分帶鏡號副本）同 `deliver --stage final`（帶 BGM 帶鏡號副本）。
- **Gate 話術**：講明 Gate 名稱、哪個階段、N/N 鏡 PASS、帶鏡號副本檔名（`master_first_labeled.mp4`／最終預覽 `master_upscale_labeled.mp4`＋`final_master_labeled.mp4`）／幀數／時長／大小、報告摘要（S0/S1 數、已修復問題）、以及「**已發送帶鏡號副本（畫面左上角已標鏡號），等你回覆『通過』或修改意見；回覆『通過』才會……**」（Gate 1 → `--approve first`＋`record --gate first` 然後二采／超分／T-009 全自動；最終預覽 → `gate.mjs accept` 然後發乾淨冇鏡號 `final_master.mp4`）。
- **交付即停（只限三個停等點）**：Step 1Z 台詞審閱版、Gate 1 一采、最終預覽——發完＋`gate.mjs deliver` 後立即結束該回覆等待；**未收到明確「通過」前不得執行 approve／record／accept，不得開始下一階段**。**二采、超分、T-009 唔係停等點**：全 PASS → 合成 → 直接下一階段，唔准停喺度等用戶。
- **二采／超分／T-009 全自動**：Gate 1 通過後同一輪（或 autoFinish／continueWatch 接力）一直做到最終預覽交付為止；二采/超分毋須 `gate.mjs record`／「通過」；`gate.mjs verify --gate second|upscale` 只係自動核對（全鏡 done＋T-008 PASS＋母版存在且唔早於最後鏡頭）。T-009 BGM 由代理按鐵律自選、唔停試聽 Gate。
- **對話續跑**：下一輪（用戶回覆後）第一件事 `gate.mjs status --folder "<branch>"`，由磁盤狀態＋交付記錄接續；唔靠聊天記憶（豆包會話約 2 小時上限）。`status` 顯示「舊交付已失效」＝母版已變，要重新合成、重新交付（Gate 1 → 重發一采副本等「通過」；最終預覽 → 重發兩支副本＋封面＋報告）。`status` 亦會提示而家係邊個停等點、下一步係咩。

## 命令速查

```powershell
# cwd = D:\Los-TELA-WebUI-Windows
node skills\T-telaPipeline\scripts\projectsSync.mjs pull
node skills\T-telaPipeline\scripts\gate.mjs status --folder "<branch>"
# 每分鐘檢查母版（v1.13.0／v2.9.1）：母版未完成不發；一采／二采／超分完成發「继续」推自動流程；最終預覽交付後唔再發（等用戶「通過／交付／成片」）
node skills\T-telaPipeline\scripts\continueWatch.mjs register --folder "<branch>" --title "<片名>" [--conv <對話ID>]
node skills\T-telaPipeline\scripts\continueWatch.mjs touch --folder "<branch>"
node skills\T-telaPipeline\scripts\continueWatch.mjs status --all
node skills\T-telaPipeline\scripts\continueWatch.mjs run --all --dry-run
node skills\T-telaPipeline\scripts\continueWatch.mjs run --folder "<branch>"
# Windows 計劃任務（每 1 分鐘自動跑 run --all）：schtasks /Query /TN "TELA-ContinueWatch" ；手動即時跑：schtasks /Run /TN "TELA-ContinueWatch"
# 重抽後自動審計＋自動合併母版＋自動發繼續（鐵則 20，計劃任務 TELA-AutoFinish 每 2 分鐘）
node skills\T-telaPipeline\scripts\autoFinish.mjs status
node skills\T-telaPipeline\scripts\autoFinish.mjs scan --dry-run
node skills\T-telaPipeline\scripts\autoFinish.mjs scan --folder "<branch>"
# 自動審計會話（完成即刪、逾時標 [STALE]；見 Step 2 說明）
node skills\T-telaPipeline\scripts\auditSession.mjs list --live
node skills\T-telaPipeline\scripts\auditSession.mjs delete --branch "<branch>" --stage first
node skills\T-telaPipeline\scripts\auditSession.mjs prune --dry-run
node skills\T-telaPipeline\scripts\shotQueue.mjs --folder "<branch>" --list
node skills\T-telaPipeline\scripts\shotQueue.mjs --folder "<branch>" --stage first --auto
# G 系列首輪一采台詞審閱版（Step 1Z；唔做 T-008 審計）：
node skills\T-telaPipeline\scripts\shotConcat.mjs --folder "<branch>" --stage first --segment all --skipAuditGate
node skills\剧本生成技能\G-剧本生成技能\scripts\g-dialogue-list.mjs "<branch>"
node skills\T-telaPipeline\scripts\shotQueue.mjs --folder "<branch>" --stage first --code A5 --force
node skills\T-telaPipeline\scripts\shotQueue.mjs --folder "<branch>" --stage second --auto
node skills\T-telaPipeline\scripts\shotQueue.mjs --folder "<branch>" --stage upscale --auto
node skills\T-telaPipeline\scripts\shotConcat.mjs --folder "<branch>" --stage first --segment all
node skills\T-telaPipeline\scripts\renderAuditReport.mjs --auditDir "<branch>\T-008\shots\A1"
node skills\T-telaPipeline\scripts\temporalRepair.mjs --folder "<branch>" --codes A5 --reason "殘影/拖影"
node skills\T-telaPipeline\scripts\shotQueue.mjs --folder "<branch>" --approve first --note "<用戶原文>"
node skills\T-telaPipeline\scripts\gate.mjs record --folder "<branch>" --gate first --note "<用戶原文>"
node skills\T-telaPipeline\scripts\gate.mjs deliver --folder "<branch>" --stage first --url "<FileBatchUpload URL>" --reports "<T-008\gate\first\gateReport.md>"
# 二采＝自動關卡：全 PASS → shotConcat second → 直接 shotQueue --stage upscale --auto（唔使等用戶、唔使 deliver second）
node skills\T-telaPipeline\scripts\gate.mjs deliver --folder "<branch>" --stage upscale --url "<超分帶鏡號副本 URL>" --reports "<T-008\gate\upscale\gateReport.md|auditReport.html>"
node skills\T-telaPipeline\scripts\gate.mjs deliver --folder "<branch>" --stage final --url "<帶 BGM 帶鏡號副本 URL>" --reports "<T-009\bgmCoverReport.md|coverSheet.jpg|主封面|caption.md|hashtags.json>"
# 最終預覽一次過發兩支帶鏡號副本（master_upscale_labeled.mp4＋final_master_labeled.mp4）＋封面＋報告，發完即停等「通過／交付／成片」；收到後：
node skills\T-telaPipeline\scripts\gate.mjs accept --folder "<branch>" --note "<用戶原文>"
node skills\T-telaPipeline\scripts\gate.mjs deliver --folder "<branch>" --stage review --url "<FileBatchUpload URL>"
# 自動關卡核對（second／upscale 唔再 record；verify 只核全鏡 PASS＋母版存在）：node … gate.mjs verify --folder "<branch>" --gate upscale
node skills\T-telaPipeline\scripts\gate.mjs verify --folder "<branch>" --gate all
node skills\T-telaPipeline\scripts\projectsSync.mjs sync --path "<productSlug>/<videoSlug>/T-007" --message "T-007：…"
py -3 skills\T-telaPipeline\scripts\prepareBgmCover.py --video "<branch>\T-007\master_upscale.mp4" --folder "<branch>" --projectDir "<branch>" --t008Audit "<branch>\T-008" --eyebrow "<品類詞>" --title "<上行痛點>" --line2 "<下行後果>" --brand "<品牌原名>" --platform douyin
py -3 skills\T-telaPipeline\scripts\bgmResearch.py --stage prepare --folder "<branch>"
# → 填 bgmResearch.json（queries／≥4 候選／reference 觀察／selection.decisions）→
py -3 skills\T-telaPipeline\scripts\bgmResearch.py --stage research --folder "<branch>"
# → 2027-01-01 新流程：唔停試聽 Gate，代理自己揀 B# 後跑 selected-status：
py -3 skills\T-telaPipeline\scripts\bgmLibrary.py --stage selected-status --folder "<branch>" --choice B2
# → 只有 exit 3（needsFallback：所選 B 有版權／未確認授權）才做同風格替換（--candidate B2）：
py -3 skills\T-telaPipeline\scripts\bgmLibrary.py --stage prepare --folder "<branch>" --candidate B2 --force
py -3 skills\T-telaPipeline\scripts\bgmLibrary.py --stage search --folder "<branch>" --candidate B2
py -3 skills\T-telaPipeline\scripts\bgmLibrary.py --stage merge --folder "<branch>" --manual "<branch>\T-009\bgmLibraryManual.json"
py -3 skills\T-telaPipeline\scripts\bgmLibrary.py --stage download --folder "<branch>" --candidate B2
py -3 skills\T-telaPipeline\scripts\bgmLibrary.py --stage verify --folder "<branch>" --candidate B2
# → 為每個候選準備完整 BGM MP3 放 T-009\bgm\previews\ 並填 candidates[].previewMp3 → 跑：
py -3 skills\T-telaPipeline\scripts\bgmResearch.py --stage previews --folder "<branch>"
# → previews 照跑；2027-01-01 新流程唔使發全部 ≥4 個 B MP3 畀用戶／唔使等用戶揀（代理自己揀 B#）；然後 selected-status：
# → 如 selected-status exit 0：直接 approve；exit 3：做上面同風格替換，代理自己揀 L 用 apply-choice、或揀 AI R 用 apply-ai，再 previews→approve：
py -3 skills\T-telaPipeline\scripts\bgmLibrary.py --stage apply-choice --folder "<branch>" --choice L2
py -3 skills\T-telaPipeline\scripts\bgmLibrary.py --stage apply-ai --folder "<branch>" --choice B2 --file "bgm\ai_replacement\R1_<名稱>.mp3" --title "<曲名>"
py -3 skills\T-telaPipeline\scripts\bgmResearch.py --stage approve --folder "<branch>" --choice B2 --userReply "<代理決定（2027-01-01 新流程：用戶要求超分後全自動，唔停試聽）>"
# ↑ 未經此步 bgmCompose.py 會拒絕合成
py -3 skills\T-telaPipeline\scripts\bgmCompose.py --folder "<branch>" --theme "…"
py -3 skills\T-telaPipeline\scripts\synthBgm.py --folder "<branch>" --all --writeRecommendations --mergeRecommendations "<branch>\T-009\bgmRecommendations.json"
py -3 skills\T-telaPipeline\scripts\bgmAcquire.py --url "<音訊直鏈>" --outDir "<branch>\T-009\bgm" --title "…" --site "…" --license "…"
py -3 skills\T-telaPipeline\scripts\prepareBgmMix.py --recommendations "<branch>\T-009\bgmRecommendations.synth.json" --video "<branch>\T-007\master_upscale.mp4"
py -3 skills\T-telaPipeline\scripts\mixBgm.py --plan "<branch>\T-009\bgmMixPlan.json" --output "<branch>\T-009\final_bgm.mp4"
py -3 skills\T-telaPipeline\scripts\masterAudio.py --video "<branch>\T-009\final_bgm.mp4" --output "<branch>\T-009\final_master.mp4"
py -3 skills\T-telaPipeline\scripts\makeCover.py --brief "<branch>\T-009\covers\coverBrief.json" --background "<branch>\T-009\covers\ai\faceoff_bg.png" --eyebrow "<品類詞>" --title "<上行痛點>" --line2 "<下行後果>" --brand "<品牌原名>" --styles faceoff --ratios 9:16,3:4,16:9 --variants zh-Hant,zh-Hans
py -3 skills\T-telaPipeline\scripts\makeCopyHashtags.py --stage prepare --folder "<branch>" --platform douyin --brand "<品牌>" --product "<品類>" --variants zh-Hant,zh-Hans
py -3 skills\T-telaPipeline\scripts\makeCopyHashtags.py --stage research --folder "<branch>"
py -3 skills\T-telaPipeline\scripts\makeCopyHashtags.py --stage finalize --folder "<branch>"
```

## 參考

- [references/whitebox-previz.md](references/whitebox-previz.md)：v2.1.0 白模 previz 影片（whitebox-previz.v1）——R-001 原片白模／R-004·G-003 分鏡白模／T-007 一采 `<Video 1>` 使用規則、`whiteboxPreviz.mjs` 指令、spec schema、產物契約、`whiteboxAudit.json` 審計、提示詞白模參考句寫法。
- [references/preflightAndCompliance.md](references/preflightAndCompliance.md)：v1.10.0 T 入口生成前預檢與六雷區（A–F、十道硬門、機械驗證、六雷區、`preflightAndCompliance.json` 欄位、停止與復跑規則；與 R 技能 R-005 預檢各自執行）。
- [references/cross-shot-audit-and-qc-repair.md](references/cross-shot-audit-and-qc-repair.md)：v1.9.0 跨鏡錨點矩陣與出片質檢修復（獲批錨點＋允許變化、0–3 級、L1–L4 路由、真人／AI 混合光照、Retake 五判、一次一變量、三通道驗收、Gate 報告欄位）。
- [references/gate-protocol.md](references/gate-protocol.md)：**v2.9.1 新 Gate 協議（2027-01-01）**——只有 Gate 1 一采等用戶回覆「通過」、最終預覽等用戶回覆「通過／交付／成片」（之後發乾淨冇鏡號 `final_master.mp4`）；二采／超分＝自動關卡、T-009 全自動；記錄 schema（`shotQueue.json approvals.first`、`gateApprovals.json`、`deliveryState.json` `userApproved`）、發送模板、驗證與失效規則、Gate 報告 `gateReport.md` 模板、gate.mjs 指令（含 `accept`）。
- [references/scene-anchor-and-spatial-continuity.md](references/scene-anchor-and-spatial-continuity.md)：場景錨點鐵律（一場景一 anchor set）、Space Map 世界坐標、人物站位（Blocking）、真實世界物理規則、提示詞編譯規則、T-008 跨鏡 8 項勾核、重抽決策。
- `references\generate-guide.md`：T-007 生成（shotQueue／shotConcat／重抽決策／時域去拖影）。
- `references\audit-guide.md`：T-008 逐幀審計（步驟 1–8、報告、回饋修正）。
- `references\post-guide.md`：T-009 後期（v2.7.0 內容；**2027-01-01 新流程覆寫：超分全 PASS 自動入 T-009，BGM 由代理自己調研、自選 B#（needsFallback 時自己揀 L*／AI R*）、`--stage approve --choice <B#> --userReply "<代理決定…>"`，唔停 BGM 試聽 Gate；最終預覽一次過發超分帶鏡號副本＋帶 BGM 帶鏡號副本＋封面＋文案＋報告；用戶講「通過／交付／成片」→ `gate.mjs accept` → 發乾淨 `final_master.mp4`**；其餘 BGM 調研／配樂總綱／混音／母帶／配音與聲音後期／faceoff 封面版式／先調研再寫發布文案與 Hashtag／報告照舊）。
- `references\bgmScore.md`：電影級配樂總綱、D0/D1/D2 對白避讓、格式 A/B/C 提示詞、8 項自檢。
- `references\bgmResearch.md`：BGM 0 號決策＋熱門 BGM 網上調研→≥4 個完整 MP3 試聽→批准 Gate（**2027-01-01 新流程：previews 照跑，但唔停等用戶揀——代理自己揀 B# 並以 `--userReply "<代理決定…>"` approve**）——先掃描所有 `R-*\source\source.mp4`、`original.wav`、`sound.md` 判定原片有無 BGM（無 BGM 且用戶未要求另配即跳過），有 BGM 才先上網搜尋（≥2 查詢、≥4 候選，逐條熱度證據／來源 URL／授權）、原視頻／原音軌參考（只作風格節奏參考）、`bgmResearch.json` 逐段 `selection.decisions`（候選／合成路線／targetBpm／styleBrief／promptStyleEn／whyChosen）、`candidates[].previewMp3` 完整 BGM MP3 規格與 `previewNote`（≥4 個、長度≥影片長度、sha256 不重複；未授權用原創風格候選）、`bgmResearch.py` prepare／research／previews／approve、`bgmCompose.py` 強制驗證 status=approved＋userApproval（無跳過旗標）。
- `references\bgmSources.md`：BGM 素材網實查、授權決策樹、`bgmAcquire.py` provenance（`licensed-audio` 路線取檔用）。
- `references\bgmLibraries.md`＋`bgmLibraries.json`：免費商用／CC 音樂素材庫（10 庫）與所選 B 有版權時的同風格替換 Gate——只在用戶選 B# 且 selected-status 判 needsFallback 才做，用 `--candidate B#` 只針對所選 B；國內直連（愛給網／淘聲網／耳聆網）、海外經香港代理（Pixabay／Mixkit／Incompetech／Freesound／FMA／Openverse／Musopen）；只取可商用授權、CC BY attribution；`bgmLibrary.py` selected-status／prepare／search／merge／download／verify／apply-choice／apply-ai；手動紀錄 JSON、L1..Ln／R* 替換候選與 `bgmLibraryManifest.json`。
- `references\voiceAndSoundPost.md`：聲音四層、四維配音提示詞、音效清單、混音／字幕／口型規格。
- `references\coverDesign.md`：封面三方案＋短視頻爆款（預設 faceoff 對立痛點大字報：先讀劇本、左右人物對峙、中央兩行痛點、頂部小字品類、底部品牌、無徽章無賣點、繁簡雙版）、安全區、`makeCover.py` 參數。
- `references\coverBriefAndPrompt.md`：封面通用方法層（蒸餾自 `doubao-social-cover-design`＋`social-cover-layout`）：意圖四分流、平台版位預設比例與安全區、素材分工與實物保真、先主圖再標題、六種年輕化風格＋擴展風格、adaptive-composite 路線、多語言 controlled-typeset、Prompt 9 維推演、Brief schema、QA Gate。
- `references\faceoffLayout.md`：faceoff 封面版式與排版蒸餾——只固化排版／佈局（四層骨架、字級公式、描邊、色彩、垂直定位、安全區、QA），不固化任何文字內容；視覺校準圖在 `references\examples\faceoffLayoutRef\`（只作比例對照）。
- `references\copyAndHashtags.md`：發布文案與 Hashtag——先上網搜尋熱門文案＋對應 Hashtag 候選（≥3 文案／≥6 Hashtag，記來源證據）、`copyResearch.json` 選用決定、`--stage research` Gate，再寫文案（標題／正文／CTA、平台語氣、繁簡、合規、不抄襲）；Hashtag 上限 5 個＝3 蹭熱度（已選候選）＋2 自建品牌／店鋪／產品；`makeCopyHashtags.py`（prepare／research／finalize）；發布包以 `S-socialPublish\scripts\preparePublish.py --title ... --description ... --tags "..."` 接入（沒有 `--copyBrief`）、QA Gate。
- 社媒發布已獨立成技能 `S-socialPublish`（`..\s-socialpublish\SKILL.md`）。


---

## 2026-12-26 用戶鐵律｜角色參考人像只採「臉型＋五官」，其餘全部保留（G／R／T 全技能適用）

用戶提供任何角色參考人像時：

- **只可採用參考人物嘅臉型同五官**（臉型／眉／眼／鼻／唇）；**原有髮型、髮色、髮長、服飾、頭飾、八字鬍／長鬚、疤痕、痣、紋身、年齡感、體型、姿態、道具、背景、構圖全部保留**。
- 不得因參考人像而剪短髮、改髮型、剃鬚、去疤、換服裝或重造整套造型；除非用戶另外明確指定要改某項。
- 有原角色圖時用「原角色圖／原設定＋參考人像」雙層參考；提示詞明寫「只採參考圖臉型與五官；保留原髮型／服飾／鬚髮／疤痕等」，負面列「短髮、無鬚、剃鬚、改髮型、改服飾」；各階段對應 JSON 寫 referenceScope:"face_shape_and_features_only"、editScope 寫清只改臉型五官其餘原樣保留；characterLock 保留原鬚髮、疤痕、髮型、年齡感等錨點。
- 本規則適用於 G、R、T 全系列及所有技能：角色形象圖／劇照、角色設定圖、四視圖、TELA 角色參考、優化提示詞、資產檢查均不得違反。

> 【場景資產新流程鐵律（2026-12-27 r15 用戶定；只 A／B 兩角位入 refs；T／R／G／Z 全部技能適用）】**一個 scene 只出 A／B 兩張寫實空景錨圖入 refs**，流程固定、不可跳步：① **Space Map＋Blender sets 先行**：先在 `whitebox/previz.json` 的 `sets` 按 Space Map 世界座標（單位米、Z 向上）建真實尺寸 3D 盒模型（地板、牆、牆角線、門窗、傢具、燈位、牆插；一個 SCxx 一組 sets，不鏡像）→ ② **施工圖 `SCxx_PLAN_TOPDOWN.png`**：同場景正交俯視（90° 垂直向下、剖切矮牆、16:9、2048×1152、純空景無人；+Y 上＝北、+X 右＝東）——由 `whiteboxPreviz.mjs --clay` 同源導出，不再單獨文生圖；戶外同樣用 ortho 俯視（舊 `SCxx_PLAN_MINIATURE.png` 只可選作參考、不入 refs）→ ③ **標注圖 `SCxx_PLAN_annot.png`**：同源導出——**CAM_A＝俯視圖左上角（西北角）面向右下（東南）；CAM_B＝俯視圖右下角（東南角）面向左上（西北）**（按人物站位改名時用 `clay.scenes.SCxx.camA／camB` 互換），圖上自動疊 CAM_A／CAM_B、視野楔線（HFOV≈84°）、C01／C02 站位點＋面向箭頭（`clay.scenes.SCxx.marks` 或 shots.cast 首幀）→ ④ **A／B clay 幾何真值 `SCxx_clay_CAM_A.png`／`SCxx_clay_CAM_B.png`**：同源導出——人眼高度 1.5m、水平平視、水平視場約 84°（36mm 感光 ↔ lens≈20mm）、16:9 → 家具位置／牆角線／窗牆朝向／透視的幾何真值 → ⑤ **渲染寫實空景錨圖**：以 clay A／B 為第一參考圖餵 image_edit（俯視圖＋風格圖輔參），按場景提示詞渲 `SCxx_CAM_A.png`／`SCxx_CAM_B.png`——16:9、2048×1152、**純空景無人物**（不畫主角、站位人形、前景肩背）；主牆與窗牆相互垂直並畫出清晰豎直牆角線，窗只嵌轉角後側牆帶強斜透視、不與主牆共面；家具方位同俯視圖不鏡像；反打機位不畫鏡頭後方家具；靠機位一側床頭板／枕貼近前景角落 → ⑥ **場景資產審計（PASS 才可入 refs）**：寫 `sceneAssetAudit.json`（R：<branch>/R-004/sceneAssetAudit.json；T：<branch>/T-006/telaAssets/sceneAssetAudit.json；G：<branch>/G-004/telaAssets/sceneAssetAudit.json），逐張核 16:9、純空景無人物、與俯視圖家具數量／位置一致、A／B 兩張互為 180° 對角（窗左右對調、壁燈亮與位置、牆插在燈下、唯一床頭櫃貼床頭、桌面道具對應、人物站位朝向）、無鏡像（幾何項註明「同源自 Blender sets／clay」）；跑硬閘 `node skills\T-telaPipeline\scripts\sceneAssetAuditCheck.mjs --folder "<branch>"` exit 0；任何 FAIL → 先改 sets 重導 clay → 重渲該圖再審。
> 【分鏡套用】入 `refs/` 的場景資產圖**只有 A／B 兩張**（`SCxx_CAM_A`／`SCxx_CAM_B`）；一鏡只用自己機位嗰張（A 機位鏡用 CAM_A、B 機位鏡用 CAM_B，登記 `anchorSet.json` `shots{code:錨圖}`）；施工圖、標注圖、clay A／B 一律只作母版、**永不入 refs**；`anchorSet.json` 照記 `plan`／`annot`／`clayA`／`clayB`／`anchorA`／`anchorB`／`diagonalCheck`／`shots`（`anchorA`／`anchorB` 必須同一次 clay 導出後渲出）；16:9 錨圖只作 <Picture N> 參考（不加 --firstFrame），9:16 鏡頭不得用 9:16 裁切圖當錨圖；人物站位靠人物站位鎖＋Space Map 世界座標，場景靠場景鎖。空間大到 A／B 兩角位覆蓋不了（走廊兩端／多房間）→ 拆成多個 SCxx，每個 scene 仍只兩張；微觀／POV 段不算同空間，不需場景錨圖。
> 【已廢止，不得再用】a) wide 主視角 `SCxx_BLOCKING` → 反打 `SCxx_OTS_A`／`SCxx_OTS_B` 的「同源錨圖鏈」派生寫法（不得由 wide 派生反打、不得獨立文生圖、不得由舊片抽格）；b) 逐分鏡角度逐張出圖（每 scene 只 A／B 兩張）；c) 斜視微縮模型當室內施工圖；d) 360° 白模環視視頻（固定中心機位原地旋轉）與 equirect 360° 全景圖；e) 施工圖／標注圖／clay 圖各自單獨 AI 生成、或把佢哋入 refs。

---

<!-- R45-KNOWN-ISSUES-UPGRADE -->
## 2026-12-27 用戶鐵律｜r45 跨項目問題再蒸餾・R／T 前段前置硬規則（補 r44）

> 全文與完整鎖句：`references/knownIssuesPrevention.md` v2.0（r44＋r45 合訂；§1.H 跨項目新增表、§2.3 牆插修正版、§2.9–2.14 新鎖句、§4.7 前段補強＋Step 1Z 20 項自检、§5.2 r45 避坑表、§6.1 追加 10 問）。來源＝`kuFeiShaCharger/g15sTest` G-15s 劇審版 v1–v5 用戶退回＋v5 抽帧、`alienScience60sV2`／`alienScience60s` T-008 auditFindings、`fullPowerCharger/douyin-7689800214299236303` T-008 auditReport、`auditFailureDigest.md` v1.1。**與 r44 並用；R／T 舊文若寫「bottom port／底部接口／orange port faces out」一律以 §2.3 新句為準。**

**R-003／T-003 劇本分鏡前移**
1. **名牌**：主角逐個首次登場、首登鏡單人主體；同鏡 ≤1 個角色名牌、只在該角色首登鏡出現一次；禁開場全員同框齊報名；`onScreenText` 逐字＝名牌；非首登鏡寫 `no character name labels`。
2. **半句切鏡**：說話人講前半尾音未落即切**純聽者反應鏡**，後半由說話人畫外音補完；聽者鏡零說話人手指／衣袖／袍／道具／影子；聽者閉嘴。
3. **口號 timing**：分拆口號由首字出口到收字全程 ≤5.0 秒；中間最多 1 個同氣勢鏈鏡；唔塞無關鏡、反應鏡、產品鏡、路人。
4. **讀音**：對白含字母／數字／型號（3C、UL94-V0、PC/ABS、USB-C、5V3A）→ `script.json`／`storyboard` 必填 `pronunciation`（例 3C→san-C／三C）；`<d>` 保留原字。
5. **產品三態連續**：每鏡標 `productState`＝`before_use`／`in_use`／`after_use`；插入動作鏡寫 `continuityFromPrev`：「上鏡尾幀手持（插腳可露）→ 轉向→對準插孔→推到底→咔→貼合→插腳全沒入不可見」；禁上鏡手持、下鏡第一句寫「已插實」。
6. **牆插 in_use（r45 新句）**：機身背貼白面板零縫、機身垂直牆面向外伸出、可見只有白面板薄邊＋純黑機身、**朝外端面（USB-C 口面，即插腳正對面）**插白插頭零縫、白線由此朝外端面向外（與牆反方向）再向下彎、腳全沒入不可見、無燈無字無 logo、全畫面一部充電器；**正向唔寫橙紅舌片／orange-red tongue／red-orange dot／prongs／light strip（只放 np）**。
7. **真人感／非人材質**：所有含人類鏡（含背景路人）寫 `LIVE-ACTION REALISM LOCK`＋逐鏡 `REALISM (CODE)`；路人逐人獨立具體特徵、不套主角臉、不望鏡頭；外星人等非人角色寫自身材質（天然皮紋／細絨毛／啞光非瓷器／濕潤真眼），不套人類毛孔；`costumeLock`（高領／披風花紋／髮冠）＋`handOwner`（邊個嘅手＋膚色＋袖口）逐鏡寫。
8. **空間／觀眾／主角**：家具落地貼牆有影、唔畫到床上；反打唔畫鏡後家具；場景只用 `SCxx_CAM_A/B` 寫實空景（微縮模型／白模／施工圖／equirect 永不入 refs）；有銀幕寫 `SCREEN-SIDE LOCK`＋`AUDIENCE DENSITY LOCK`（觀眾背影朝頂部大銀幕，全片一致）；關鍵台詞鏡眼平、面順光、臉夠大、2–3 個識別錨點。
9. **節奏／尾幀**：每鏡 ≥1.0 秒；動作鏡只留必要節拍；最後 0.3–0.5 秒仍有呼吸／眨眼／指節／衣角／重心微動；震驚寫身體反應，唔寫 `frozen`；刪 0.17s 閃切／轉場中間地板鏡。

**R-005／T-005 提示詞前移**
10. **正向只寫要什麼（粉紅象）**：禁色禁物名只入 negative／np（orange-red tongue、prongs、red-orange dot、light strip、fire、flame、smoke、warning triangle、data cards、arrows、infinity symbol、blue glow ring、notification pill、shrunk、miniature people、cloned faces、frozen frame…）。發熱／升溫／阻燃只寫「均勻橙紅白熾輝光＋熱浪折射／熱流粒子＋表面變軟下垂滴落」，正向禁 fire/flame/smoke/arc，熱效果只限芯片局部。
11. **微觀比例／屏幕 UI**：微觀只寫 POV 推近／放大內部結構，主角維持正常比例（前景手肩或畫外音）；禁 shrunk／miniature people／tiny version of hero；同鏡同角色只一次。所有屏幕 UI 一套固定圖示、逐字同款句子（例白電池框＋綠閃電、無藍光環／∞／數據卡／警示三角）；除指定字幕／名牌外零字零 logo。
12. **字幕／名牌／音頻**：名牌在頭頂上方留白、唔遮頭飾／臉／產品；字幕／名牌寫明由 0.2s 起保持到鏡尾，逐字＝`onScreenText`；每鏡 `overall_soundscape` 寫近／中／遠三層，**無台詞鏡也要環境底噪**，不寫 N/A／靜音；音效寫觸發點（推入「咔」、合蓋「啪」、爆炸 F<onset> BOOM 不蓋台詞）；全片 −14 LUFS、≤−1.0 dBTP、無削波、無 >0.3s 非刻意靜音、無突跳。
13. **T-008／R-005 驗收**：T-008 逐鏡按 `knownIssuesPrevention.md` §1.H（G15-01..10、AL-01..22、FP-01..06）＋§2.3／§2.9–2.14 核；T-005 Step 0.5 自检須加 r45 項；R-005 按 `knownIssuesPrevention.md` §4.7 r45 前段補強逐鏡核。**Step 1Z 跳 T-008 Gate 不等於唔检：交付前必跑 20 項抽帧＋聽看自检並留檔。** r46（2026-12-28）加嚴：正常一采逐鏡必須 `chain:false`（由 G-004／segments 寫入 `chain:false`；`shotPlanLib` 才唔會接上一鏡）；一鏡接上一鏡嘅舊 storyboard job 已實測造成 A2/A4/A6 名牌跨鏡殘留、A15 應諸葛亮變關羽、A12/B16–B18 牆插方向跟住上一鏡錯、以及 4–15 幀跨鏡 morph（非硬切，`shotConcat` 首錨清唔走；>8 幀或身份疊影必須 `chain:false` 重抽，唔可以靠凍結硬補）。`shotConcat` `HEAD_ANCHOR_MAX_FRAMES` 已由 3 提到 8，只清硬切式首錨；清完仍要在母版邊界抽查 frame 0 同上一鏡尾幀係新鏡（grayscale diff 正常 50–70，<10 即仍有 bleed）。牆插鏡 refs 只准 `PR01_WALL.PNG`、手持／拔出用 `PR01_HAND.PNG`，禁 `PR01.PNG`（G4-G18／G4-G19 機檢）。Step 1Z 自檢報告須寫明上述兩項 PASS／FIXED 同鏡號。

---

## 2026-12-29 用戶鐵律｜r46 影院版《滿功率充電器》全項目問題蒸餾（重抽預防＋後期回退）

> 來源：`fullPowerCharger/douyin-7689800214299236303`（v3.1→v3.18，21 鏡 921 幀 38.375s，A10 一采歷史 47 條、A7 8、A4 一采 6＋二采 4、A8 5、A2 4、A18 4）。完整事件表／預防硬檢見 `references\auditFailureDigest.md` §10，生成前快速自檢見 `references\knownIssuesPrevention.md` §6.2。**這不是事後報告，是下一次 T-003／Step 0.5 前必核的防呆規則：**

1. **角色鎖先於生成**：每鏡 refs 必含本鏡在場 `Cxx`＋`Cxx_FACE`（最新版 sha 記 manifest）；角色圖更新即全片重對。v3.6 因角色鎖缺失整片重跑。
2. **影院空間／銀幕統一鎖**：影院版先有 `SCxx_BLOCKING` 站位鎖＋`SCENE_BLOCKING_LOCK`＋`SCREEN_<角色>_LOCK` 才生成；座位由下到上、全員面向銀幕、男主座位／左右鄰座／暖燈走道方向固定，銀幕內只出現指定 C01／C02（v3.8／v3.9 A2/A4/A7/A12/A20 五鏡因觀眾消失、男主背向銀幕、銀幕換主持、座位反向漂移重抽）。
3. **台詞指派＋鏡長音節硬預算**：每句標 `speakerId`／`onCamera`／`offCamera`／`voiceGender`／`screenLayer`／`listenerLipsClosed`；**一句一台詞、一台詞一發聲人**，在鏡聽者嘴唇全程閉合。可用秒數＝鏡長/24－0.30s，華語 5–5.5 音節/秒：22f 只放 3–4 音節，7–10 音節至少 39–45f，金句／CTA 尾留 0.4–0.6s buffer。v3.1 A21 被截斷、v3.2 A8 被畫面 C03 誤配出聲、v3.4 A17 畫外女聲被聽成 C01、v3.5 A6 9 音節塞 22f 只說「啊」——全部在分鏡階段就要擋。
4. **無台詞鏡與動作動詞**：無台詞鏡提示詞寫 `no spoken dialogue`，負面列 `speech/talking/lip movement`；動作單一動詞（`jog` 非 `walk`）。v3.3 A12 因 Realism 句幻聽台詞「我今天的歐陽信行的」而重抽。
5. **跨鏡動作狀態鎖**：每鏡 manifest 寫 `actionState.stateIn/stateOut`，相鄰 `prev.stateOut == next.stateIn`；同一起身／轉身不得在兩鏡重複；A10 類「起身→借過→轉身→小跑上左樓梯」四拍寫幀位或把起身交上一鏡（v3.10 A10／A12 重複起身、v3.17 剪開頭起身重抽）。
6. **關鍵句鏡別可讀性**：讀嘴型／情緒／認主角的關鍵句在分鏡就定中近景／特寫；遠景只作環境／走位；長鏡每 12–18f 要有動作進展、尾幀不掛死。v3.17 A8 改頭肩近景重抽。
7. **複雜多步走位首采前就上白模**：A10「借過→轉身小跑上暖燈樓梯」是 v3.18 才補 47f 白模 previz 作 `<Video 1>` 才 PASS；**同類複雜走位在第一次一采前就要建白模**，不要等重抽多輪才補。
8. **重抽治理**：每次重抽先標六類根因（角色／空間銀幕／台詞預算／跨鏡狀態／鏡別／複雜動作白模），只改上游對應欄位再抽；**同一原因連續 2 次 FAIL 立即停抽改方法**（拆鏡、改鏡別、補白模、改 refs），禁止同 prompt 撞運氣。
9. **facefix 品質回退**：中遠景小臉、遮擋、快速動作、光線不足不預設 facefix；必須先單鏡小樣 A/B 對照 `Cxx`／`Cxx_FACE`（臉型、五官比例、身份、無邊緣接縫）；見變形／身份漂移／接縫即停用並回退未修母版，不得疊加修復或覆寫已通過母版。v3.19 全部人臉修復因變形／不像參考而取消，改用未修 v3.18 二采母版直接超分。
10. **T-009 後期三律**：① **BGM 0 號決策 Gate**：先掃所有 `R-*`（本案原片在 `R-002`）判原片有無 BGM；原片無 BGM 且用戶未要求另配→跳過 BGM 調研／合成／混音／母帶，`final_master.mp4` 直接複製已批准畫面母版（核 SHA-256 相同），報告如實量測 LUFS／TP 並註明未母帶；BGM 撤回清文案／publish 的 BGM 曲名／作者／CC BY attribution 並重建發布包。② **封面 AI 配件幻覺**：AI 曾替無眼鏡 C02 擅加金屬細框眼鏡（角色參考無眼鏡）；逐項對照 `Cxx`／`Cxx_FACE` 眼鏡有無、髮型、鬍鬚、服裝、配件、產品無重複，`image_edit` 只改該部位再重出全部比例。③ **16:9 專用橫版背景**：9:16 直版不可裁 16:9；分批出圖要合併 `coverManifest.json` 並重建 `coverSheet.jpg`；`preparePublish.py` 實際位於 S 技能、參數 `--title --description --tags`（無 `--copyBrief`），成片改版後重建並清舊 BGM attribution。

---

## 2026-12-30 用戶鐵律｜白模雙審計「全部審完才准生成」＋角色固定分色（事故沉澱）

> 事故：爆炸 `kuFeiShaCharger/douyin-7720481542534991138` 的 A4 白模 clip 在 r79／r80 手改 previz 時，把 C01 寫成深藍 `0.12,0.18,0.38`、h=1.68，且 E2／E3 分色對調；全片其他鏡 C01 為赭黃 `0.98,0.55,0.12`。同時 `whiteboxAudit.json` 停在舊 schema（缺 `auditBasis`、blocking 逐鏡缺 `scriptBasis/storyboardBasis/sceneCheck/characterBlocking/sceneVerdict/characterVerdict`），令 A4+A5 重抽被硬閘擋死十幾輪。

1. **角色固定分色／同高（機檢）**：同一 `Cxx` 全片必須同色、同身高；`storyboardCoverageCheck` 已加「白模角色分色不一致」檢查，出現兩種色即 FAIL，先改 previz 再渲，不得靠掩蓋。
2. **白模審計新 schema 全覆蓋**：`whiteboxAudit.json` 必須有 `auditBasis`（`scriptFiles/storyboardFiles/blockingLockFiles` ＋ `readFullScript/readFullStoryboard` ＋ 三段閱讀摘要），blocking 逐鏡（21/21、33/33、30/30）＋transition 逐相鄰鏡（20/20、32/32、29/29）全 PASS 且六欄齊；缺一項即 FAIL。
3. **舊 schema 遷移要留依據**：把舊審計升級時，逐鏡欄位必須由既有證據幀／`cameraSide/positionOnScreen/facing/leftRightCheck/notes` 推導，並在 `auditFixesDuringNewSchema` 記明修了什麼；禁止無依據直接寫 PASS。
4. **白模改動後必須同步 sha**：重渲 clip／master 後，`whiteboxAudit.masterSha256`、`totalFrames` 要同步，否則閘報「白模改動後未重審」。
5. **被取消 job 會殘留 `running`**：TELA 取消排隊 job 後，`shotQueue.stages.<stage>.status` 仍可能是 `running`，表現為「略過 A4：執行中」＋`EXIT 1`；必須按 T-008 判決（`auditFindings.verdict`）改回 `failed` 才可重抽；重投後立刻寫回 `queued`＋新 `jobId`，防 autoRetry 再投一份。
6. **母版隨白模／目標分鏡重算**：目標分鏡由 23 減至 21 後，舊 `master_first.mp4` 仍含 S07／S23（1747 幀 ≠ 1703），閘會 FAIL；重抽完成後必須 `shotConcat` 重拼母版，不能沿用舊拼。

---

## 2026-12-31 用戶鐵律｜T-009 完成後必須把文案＋Hashtag 清單以「外星人 60s v2」對話形式貼在對話（適用所有 T9 專案）

1. **所有 T-009 專案完成交付時**，最終回覆正文必須直接貼出完整「文案＋Hashtag 清單」，讓用戶唔開附件都可直接複製使用；**唔可以只發 `caption.md`／`hashtags.json`／`publishManifest.json` 附件或只覆述摘要**。**格式以「外星人 60s v2」對話（conversation 38461683274433538，2026-12-31 04:13 的 T-009 回覆）為準，固定如下：**
   - `**繁體版**`（獨立一行粗體）
   - 下面一個 ```text 代碼圍欄，內容依序：標題／空行／正文全文（段落之間空行）／空行／5 個 `#` 空格分隔 Hashtag 一行
   - 空一行，`**簡體版**`（獨立一行粗體）
   - 下面同樣一個 ```text 代碼圍欄，內容格式相同（標題、空行、正文、空行、Hashtag）
   - **唔用**「標題：」「正文：」「Hashtag：」等欄位標籤，唔用純文字散段或表格；代碼塊內逐字等於 `copyBrief.json` 的 `variants[].title`／`caption`／`hashtags.all`（簡體版品牌字保留原文）。
   - 若該專案只有單一語言版本，就只列該版本（同樣用 `**繁體版**` 或對應語言標題＋```text 圍欄）。
2. 必貼內容：
   - **標題**
   - **正文全文**（逐字，保留段落；有 CTA 亦包含在正文內）
   - **Hashtag 清單**：一行 5 個、空格分隔、每個帶 `#`（例：`#標籤1 #標籤2 #標籤3 #品牌 #品牌產品`）；可另簡註「3 蹭熱度＋2 自建」，但不可只列編號或連結。
   - **繁簡雙版**（`variants` 有 `zh-Hant`／`zh-Hans` 或該專案有兩版）→ 兩版都完整列出，分別標明「繁體版」「簡體版」；單一語言版本就列該版。
3. 若文案之後因成片／封面／BGM／審核修改而重建，**每次重新交付都要重貼修改後完整文字版**，不得只說「已更新文案」。
4. `makeCopyHashtags.py --stage finalize` 已會在 stdout 印出每版可直接貼上的文字塊；交付前核對正文所貼與 `copyBrief.json` 的 `variants[].title/caption/hashtags.all` 完全一致。`S-socialPublish` 日後回報發布包完成時同樣要在對話正文附上文案＋Hashtag 文字清單。

---

## 2027-01-01 用戶鐵律｜流程修改（v2.9.1）：劇本審計版／一采等「通過」；二采／超分／T-009 全自動；最終預覽一次過發兩支帶鏡號副本；「通過／交付／成片」→ 發乾淨冇鏡號母版

用戶 2027-01-01 原話：「流程剧本审计版和一采需要我发送通过才进行的……我需要把二采和超分改为自动进行下一步，即二采完成后不需要等我通过，直接如果审计全 pass 的情况下直接进行超分，超分也是全审计全 pass 的情况下直接进行下一步，进行 BGM 文案封面等处理，然后最后发送超分和带 BGM 的有审计号，副本封面等让我查看就可以了。然后我说通过交付或成片等，你就把完成的冇镜号版本发给我。」

1. **只三個停等點（要等用戶明確回覆）**：① G 系列 Step 1Z 台詞審閱版（等「通過」）；② **Gate 1 一采**（等「通過」→ 才 `shotQueue --approve first`＋`gate.mjs record --gate first`）；③ **最終預覽交付**（等「通過／交付／成片」）。其餘一律唔停。
2. **二采＝自動關卡**：Gate 1 通過後自動 `shotQueue --stage second --auto` → 逐鏡 T-008 → 有問題照重抽流程 → 全鏡 PASS → `shotConcat --stage second --segment all` → **唔發用戶、唔等「通過」、唔使 `--approve second`／`gate.mjs record --gate second`／`deliver --stage second`** → 同一輪直接 `shotQueue --stage upscale --auto`。
3. **超分＝自動關卡**：唔使 `approvals.second`；全鏡 PASS → `shotConcat --stage upscale --segment all` → 寫 `T-008\gate\upscale\gateReport.md` → **唔單獨發用戶、唔等「通過」、唔使 `gate.mjs record --gate upscale`** → 同一輪直接 T-009 後期。
4. **T-009 全自動**：按「2027-01-01 BGM 鐵律」代理自己調研、自己揀 B#（needsFallback 自己揀 L*／R*）、自己 approve；**唔停 BGM 試聽 Gate**；一路做到封面、文案＋Hashtag、報告。
5. **最終預覽交付（一次過發）**：同一個 `<RichMediaCard>` 放兩支帶鏡號副本——超分 `T-007\delivery\master_upscale_labeled.mp4` ＋ 帶 BGM `T-009\final_master_labeled.mp4`；`present_files` 發 `T-008\gate\upscale\gateReport.md`＋`auditReport.html`＋`T-009\bgmCoverReport.md`＋`coverSheet.jpg`／主封面＋`caption.md`／`hashtags.json`；正文貼繁簡文案＋Hashtag＋交付摘要；`gate.mjs deliver --stage upscale` ＋ `gate.mjs deliver --stage final`；**發完即停**，等「通過／交付／成片」或修改意見。
6. **用戶講「通過／交付／成片」**（最終預覽後）→ `gate.mjs accept --folder "<branch>" --note "<用戶原文>"` → copy `<branch>\T-009\final_master.mp4` 到當前對話 `project_directory` → `<RichMediaCard>{"refs":[{"ref":"<project_directory>\\final_master.mp4","env_id":"<env_id>"}]}</RichMediaCard>`（本機路徑＋env_id；**唔用 aka.doubaocdn.com URL**）。**發嘅係乾淨冇鏡號母版，唔係 labeled 副本。**
7. **相容**：舊 `approvals.second`／`gates.upscale` 只當 legacy；`gate.mjs record --gate second|upscale` 會拒絕（提示已改自動關卡，用 `gate.mjs verify --gate <stage>` 核對）；`gate.mjs verify --gate second|upscale` 改為自動核「全鏡 done＋T-008 PASS＋母版存在且唔早於最後鏡頭」；`gate.mjs status` 下一步建議已按新流程。`continueWatch` 見最終預覽已交付（`deliveryState.json` `deliveries.final` sha 對得上）就唔再發「继续」。

---

## 2027-01-01 用戶鐵律｜BGM 由代理自己決定（聲音優化 Spotting＋卡點）＋素材庫 L*／AI R* 由代理揀，唔使等用戶逐首揀

1. **用戶明講「B 用不了／你直接在素材庫找／BGM 可以全部用 AI 生成／你自己決定幾時有 BGM／要卡點 BGM 配合劇情／你配畀我唔係我決定」時，代理即刻自己拍板，唔使再停等用戶揀 B#／L#／R#**：素材庫替換（`apply-choice`）同 AI 同風格替換（`apply-ai`）两条路都得，由代理按貼合度／卡點可控性揀；揀好用 `bgmLibrary.py --stage apply-choice` 或 `--stage apply-ai` 套用 → `bgmResearch.py --stage previews` → `--stage approve --choice <B#> --userReply "<用戶原話>"` → `bgmCompose.py` → 合成 → 混音 → 母帶 → 成片交付。用到素材庫 L*（CC BY 4.0 等）時必須保留 attribution 寫入 `bgmCoverReport.md`、文案／片尾。
2. **用「聲音優化技能」（`sound-optimizer`）做配樂 Spotting，自己判 BGM 幾時入／幾時收**：唔可以全片鋪滿；逐 cue 寫 `cue in／cue out／no-music zone／hit points／淡入淡出（秒）`，每個 cue 有戲劇功能（強化／預言／反差／揭示潛台詞／統一蒙太奇／釋放…），唔係「每段襯底」；對白段標避讓 D1／D2（D2 禁 300 Hz–3 kHz 主奏、pp–p）；每 15 秒 hit points 只留 2–4 個真正重音。
3. **卡點 BGM 要跟劇情**：hit points 對齊實測鏡頭邊界／動作 frame（`ffprobe` 實測或 `final_master_labeled.json` 累計 frame ÷ 24，如：人物名字牌登場、充電器抽出、牆插「咔」、平板「叮」、「唔好問！」、七燈逐盞著起、東風起、閃電、「起！」、品牌 CTA）；AI 生成時 prompt 寫明 BPM／拍號同是但一個 cue 長度，令落拍位對得上；混音可用 `bgmMixPlan.json` 嘅 segments 自訂 `start／end／volumePercent／fadeInSec／fadeOutSec`，用起／止時間實現 no-music zone 同逐 cue 音量（避讓段較低、釋放段較高）。配樂總綱（Global Score Bible：3–5 件音色宇宙、調性、Anchor、Leitmotifs、純器樂鎖 `purely instrumental, no vocals…`）仍然要寫，提示詞**不可含真實曲名／藝人名／品牌名**。
4. **小工具坑（已踩過）**：`bgmLibrary.py --stage selected-status --choice` 一次只收**一個** B#（多個已選 B 要逐個 loop 跑）；`prepare／search／merge／download／verify` 嘅 `--candidate` 接受逗號多個（一次過跑 B1,B2,…）；`verify` 要求所選每個 B# × 10 個素材庫都 `checked=true`（blocked 要寫 HTTP 證據）；`download --library fma --maxPerCandidate 1 --maxPerLibrary 1` 可只攞 FMA 嘅 CC BY 4.0 曲做 L*。


---

## 2027-01-01 用戶鐵律｜重抽預防：草船借箭 g15sTest 一采 61 次退役 take 濃縮（KFS）

- 用戶要求：把該項目全部問題（用戶退回＋T-008 審計＋重抽）濃縮入技能，令之後一次過。已寫入 `references\knownIssuesPrevention.md`「**KFS｜草船借箭・借東風前冇電（g15sTest）一采 61 次重抽全紀錄濃縮**」：KFS-01…KFS-15 表＋「KFS 交付前 12 問」；`references\audit-guide.md` 尾加「KFS 審計備註（判 FAIL 前先過五關）」。
- 生成前（G-004 定稿／T-005 預檢）必讀 KFS-01…KFS-15 同逐鏡答 12 問；T-008 FAIL 要重抽前，先按 KFS 表找根因、改上游（同 AUTO-16），唔好原句撞運氣。
- 最貴五條：KFS-01 背景實景鎖（灰棚 18+ 鏡）、KFS-02 非說話者嘴鎖（B14 9 次重抽）、KFS-04 對白歸屬鎖角色名抄錯、KFS-09 超分全局 +1 幀先對齊診斷唔好判 28 鏡 FAIL、KFS-13 禁內插拉長（非原生時序即 FAIL）。

---

## 2027-01-02 用戶鐵律｜重抽預防：漁兵衛《三文魚扭親腰》30 鏡全紀錄濃縮（KFS-16…KFS-33）

- 用戶要求：把本項目全部問題（用戶退回＋T-008 審計＋重抽）濃縮入技能。已寫入 `references\knownIssuesPrevention.md`「**KFS｜漁兵衛《三文魚扭親腰》粵語荒誕醫療喜劇（`garlicSauce/douyin-7720804258589188283`）30 鏡重抽全紀錄濃縮（2027-01-02）**」：KFS-16…KFS-33 表＋「KFS 交付前 12 問（漁兵衛版）」；`references\audit-guide.md` 尾加「KFS 審計備註｜漁兵衛…（KFS-16…KFS-33）」。
- 生成前（G-004 定稿／T-005 預檢）必讀 KFS-16…KFS-33 同逐鏡答 12 問；T-008 FAIL 要重抽前，先按 KFS 表找根因、改上游（同 AUTO-16），唔好原句撞運氣。
- 最貴七條：**KFS-16** 角色配件被 prompt 召喚（角色定義寫咗 `white nurse cap` → 5 鏡重抽；二采 canvas 改唔到配件，要返一采重抽）；**KFS-17** 靜態特寫唔准寫 `camera locked and completely static`（每 4 幀重複 1 幀卡幀，要寫 living motion＋鏡頭微顫）；**KFS-18／19／20** Gate 1 對白歸屬鎖／道具名要同畫面一致／二人對話鏡默認 3/4 側面互望唔望鏡頭；**KFS-22／23** 對白鏡二采／超分一律單鏡生成（多鏡 batch 嘅音軌係一采原聲延遲副本 +148–288 ms → 吞尾字；改 SPEECH TIMING LOCK prompt 都敵唔過）；終極做法＝畫面保留、音軌重建自一采原聲，一采貼鏡尾嗰 6 鏡再前移 40–80 ms；**KFS-24** 超分輸出重複頭幀＋整體遲 1 幀 → 對齊重切，唔好按比例切、唔好判 30 鏡 FAIL；**KFS-28** BGM 一開波就用 Spotting（多 cue、no-music zone、duck、onset 卡點），唔好單曲整段鋪滿；**KFS-29** `masterAudio.py --targetTP -1.5`；**KFS-30** 手動 shotConcat 前寫 `T-007\autoAudit.hold`。
- 相關硬改（2027-01-01／02 已入 script）：`shotConcat.mjs` 音軌 reencode（逐鏡 atrim/apad 至 frames/24＋邊界 12 ms fade；A/V 硬閘改成解碼 PCM 樣本）；`reconcileQueue.mjs` 加 pendingRetakeJobId／過期 job 守衛；`bgmLibrary.py` apply_manual_entry 補 `lib = library_by_id(reg, lib_id) or {}` 一行。
