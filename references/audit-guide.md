---
name: T-telaPipeline（T-008）
version: 1.10.0
description: T-008 廣告影片逐幀審計與回饋修正閉環：對 T-007 分段 storyboard 生成後切回的逐鏡成片逐幀抽幀、建立聯繫表並逐張查看，檢查人臉崩潰、身份／場景／道具連續性、產品使用狀態、17b–17v 專項（台詞完整性、口型／畫外音、場景佈局、轉場跳幀、構圖等）與廣告法絕對化用語；**新增跨鏡錨點矩陣（先鎖獲批錨點與允許變化、八維矩陣、0–3 級嚴重度、L1–L4 修復路由、同矩陣回歸審計、真人／AI 混合強制光照檢查）與出片質檢修復（Retake 五判、一次只改一變量、動作三通道驗收、模型預算、故障修復矩陣、幾何審查、污染檢查、密封冷審邊界）**；輸出逐鏡 verdict、auditFindings.json 與 auditReport.md／html；一采全 PASS 合成 master_first 發用戶確認（--approve first）才進二采；二采／超分＝自動關卡（全鏡 PASS＋重拼母版即自動接超分、再接 T-009，唔使等用戶通過）；最終預覽一次過發超分＋帶 BGM 帶鏡號副本＋封面＋報告，用戶講「通過／交付／成片」→ gate.mjs accept → 發乾淨冇鏡號 final_master.mp4；問題鏡才單鏡重抽。Step 5 指定技能優化預設不做：只有用戶明確指定技能＋reference 才優化，否則 multiAngleOptimizations 為 []。當用戶提到審計 T-007 成片、逐幀審計、影片質檢、人臉崩潰、跨鏡一致性、廣告法檢查或 T-008 時使用。
allowed-tools:
  - Read
  - Write
  - Bash
  - Glob
  - WebSearch
  - WebFetch
triggers:
  - 逐幀審計
  - 影片審計
  - 審計成片
  - 影片質檢
  - 人臉崩潰
  - 跨鏡一致性
  - 廣告法檢查
  - T-008
metadata:
  license: MIT
  series: T-series
  step: 8
---

> **2027-01-01 新流程覆寫（v2.9.1｜優先於下文舊字句）**：**只有 Gate 1 一采**要等用戶明確「通過」（一采全 PASS → `shotConcat --stage first --segment all` → 發帶鏡號副本＋`gateReport.md` → `--approve first` → `gate.mjs record --gate first`）。**二采、超分＝自動關卡**：逐鏡 T-008 全 PASS ＋ `shotConcat --stage <stage> --segment all` 重拼母版後**同一輪直接下一階段**（二采→`shotQueue --stage upscale --auto`；超分→T-009 後期），**唔發用戶、唔等「通過」、唔使 `--approve second`／`gate.mjs record --gate upscale`**。最終預覽一次過發超分帶鏡號副本＋帶 BGM 帶鏡號副本＋封面＋報告；用戶講「通過／交付／成片」→ `gate.mjs accept` → 發乾淨冇鏡號 `final_master.mp4`。T-008 審計標準、逐幀要求、殘影優先判定全部不變。

# T-telaPipeline（T-008） — 廣告影片逐幀審計

本 Skill 用於審計 **T-telaPipeline（T-007）** 生成的廣告影片（或任何本機影片）。它不是只看摘要或抽樣，而是：

1. 先把影片拆成每個分鏡的**全部影格**（不抽幀、不跳過重複幀），建立時間戳與聯繫表。
2. 掃描提示詞／素材文字中的廣告法絕對化用語。
3. 由審計者（Agent）**逐張查看所有聯繫表**，必要時打開單幀原圖，找出所有不合理之處。
4. 輸出逐條問題報告：**分鏡編號、時間範圍、幀範圍、問題類別、嚴重度、詳細描述、證據、修復建議**。
5. **可選 Step 5 指定技能優化（預設不優化）**：只有使用者明確叫你在 Step 5 使用某個技能（或把子技能放進 Step 5）時，才依該指定技能＋使用者創作的 reference 做優化；若使用者沒有叫你使用技能，Step 5 不做任何優化，也不要自行套用 `references/multiAngleReview.md` 的自動多視角優化清單。
6. 產出 **TVC-skills 風格互動 HTML 報告**（`auditReport.html`）與 Markdown 報告（`auditReport.md`）。
7. **審計回饋修正閉環（需使用者確認）**：報告出爐後，**先提交審計報告並詢問使用者是否要依報告修正上游**；只有使用者明確同意，才依問題清單回饋修正 **T-002 → T-006**（修改／修正／重新生成），再重新執行 **T-007** 並重新審計複審，直到 S0／S1 清零或使用者接受（詳見步驟 7、8 與 `references/feedbackLoop.md`）。未經確認不得自動修改上游或重跑 T-007。


## 審計完整性硬閘（2026-12-25 用戶定）⛔ 不可跳過、不可模板灌 PASS

> 背景：2026-12-24 本輪 B 段 12 鏡冇一條 `transcript.json`（prepareAudit 冇帶 `--asr`），`auditFindings.json` 卻被腳本批量寫成 `asrChecked:true`、全部 PASS；結果產品變形（B5/B10/B12）、B9–B12 場景漂回軟包床頭板＋床頭櫃貼床頭、「3C」讀成「飛C」全部漏檢。以下每條為硬規則，違反即不可 PASS：

1. **prepareAudit 必須帶 `--asr`**（`shotQueue.mjs` 已強制）；沒有 `transcript.json`（status=completed；有台詞鏡 segments 必須非空；無台詞鏡 segments 可為空，但若轉出 ≥2 字中文則當幻聽對白 FAIL；音樂／環境音造成的短英文幻聽只記 warning）→ `dialogueReview` 不可 PASS。
2. **禁止用腳本／模板批量生成 `auditFindings.json`**。每鏡 findings 必須由審計者睇完該鏡全部聯繫表＋原幀後親手寫（`verdict`、`issues`、`coverage`、`faceCrashReview`、`dialogueReview`、`audioReview`、`characterLockAudit`、`shotNotes` 一律人手填，數值要對得上該鏡實際 frame/sheet 數）。
3. **每鏡必寫 `auditEvidence`**（`prepareAudit.py` 模板已加）：
   - `shotFileSha256`＝當前 `T-007/<code>.mp4` 的 sha256（換片即失效）；
   - `reviewedFrames` ≥ 3 張（路徑相對審計目錄，檔案必須存在）；
   - `layoutCheck`：與 `SC01_1.PNG` 的並排對照圖（存 `evidence/`）＋逐項 notes（床左／木床頭板／唯一床頭櫃右下／壁燈右上／百葉窗右後／站位）；見到軟包床頭板、床頭櫃貼床頭、左右鏡像 → FAIL；
   - `productCheck`：該鏡 props 含 PR01 時 `applicable:true`，與乾淨產品正／側參考圖並排（`evidence/`）＋逐項 notes（單塊圓角長方體、亮面頂半＋啞面下帶、底部橙紅 USB-C 口；頭身兩截／頂蓋外挑／比例失衡 → FAIL）。
4. **台詞必須同 ASR 對得上（2026-12-25 升級：帶聲調）**：storyboard 該鏡 dialogue（無 T-003 時 fallback 讀 `R-004/storyboard_v3.json`；`（無）` 視為無台詞）與 ASR 全文做**繁簡正規化＋帶聲調拼音＋多音字集合** LCS：相似度 < 0.70 **或任何應讀音節對不上（missingCount>0）** → FAIL（例：「3C」讀成「飛C」音不同 FAIL；「困 kùn」讀成「坤 kūn」聲調不同 FAIL；「厚 hòu／后 hòu」、「積 jī／雞 jī」同音同調可接受；著 zhu4／着 zhe5 這類異讀集合有交集可接受）。拼音比對由 `scripts/asrSimilarity.py`（zhconv＋pypinyin，回傳 lcs／mismatches／missingCount）執行。
5. **審計時間必須晚於成片 mtime**：重抽後舊 findings 即失效（`shotQueue` 會自動封存為 `auditFindings.superseded.vN.json`）。
6. **PASS 條件**：`verdict` 純 PASS（`CONDITIONAL PASS` 不算）、無 S0/S1/S2 issue、`continuityGate` 該鏡＋overall PASS 且 findings.continuityGate 對得上、`faceCrashReview`／`dialogueReview` PASS、`audioReview.loudnessOk`＋`dialogueSynced` 為 true、`characterLockAudit.status` PASS、`semanticStagingAudit.status` PASS（見步驟 3.9）、`blockingAudit`／`screenContentAudit`（manifest 有 `sceneLock`／`screenContentAuditRequired` 的鏡頭必填，見步驟 3.10；銀幕鎖圖只作審計對照、不可入生成 refs）、`craftAudit` 必查項全 PASS（見第 10 條）、`coverage.sheetsReviewed ≥ sheetsTotal` 且 `framesReviewed ≥ framesTotal`。
6.1 **角色登場時序硬規則（2026-12-29 用戶抓 A7 充電器內出現男主後新增）**：審計基準是 **T-003 分鏡＋T-005 該鏡 action／首幀描述**，不是 prompt；不得只寫「與 prompt 完全一致」就 PASS。逐鏡先核「本鏡該有誰、誰不入畫、誰下一鏡才登場」——例如 A7（SH07）只准 C01 開頭前景肩影掠過，入內後必須 100% 空景，C02 是 SH08 才被拉進微觀世界；若審計 summary／characterLockAudit.notes 把不該入畫的角色寫成在場（或畫面／聯繫表真有該角色）→ 立即 S1 FAIL，並先回查 T-003／T-005／T-006 prompt 是否把下一鏡人物寫進本鏡、refs 是否多帶該角色參考圖、np 是否反向強制該角色在場（A7 r15 即 prompt 誤寫「C01 牽 C02 入內」＋refs 帶 C02.PNG＋np 寫「male lead missing in micro world」→ 白模本身正確只有 C01，生成卻多出 C02，T-008 又照錯 prompt 放行）。修正時四層（T-003 segmentTailState／T-005 action／T-006 prompt＋np／T-006 manifest refs）要一起改齊。
7. **審計後必跑完整性硬閘**（exit 0 才可拼接）：
   ```powershell
   node D:\Los-TELA-WebUI-Windows\skills\T-telaPipeline\scripts\auditIntegrityCheck.mjs --folder "<分支目錄>" --stage first
   ```
   輸出 `T-008/auditIntegrity_<stage>.json`；`shotConcat.mjs` 已硬性要求該檔 `overall=PASS` 且每鏡 `videoSha256` 與當前成片一致，否則拒絕拼接。`auditIntegrityCheck.mjs` 會由 `T-006/telaAssets/telaAssetManifest.json` 的 `refs`／`roleLocks` 判定該鏡是否需要 `faceCrashReview`／`characterLockAudit`（帶 C01/C02 參考）與 `productCheck`（帶 PR01 參考），並逐鏡硬檢 `semanticStagingAudit` 五欄非空、`primaryFramesReviewed` ≥2 張實檔、`faceJumpFrames` 為陣列；缺即 FAIL。
8. **唔可以靠 `--skipAuditGate`／`--allowPending` 出交付母版**：只准用於預覽；交付前一律跑完整 T-008 流程。
9. **台詞讀音硬閘（帶聲調，2026-12-25 用戶退回「熱坤」後新增）**：見第 4 條；`auditIntegrityCheck.mjs` 會把 `asrSimilarity.py` 的 `mismatches`／`missingCount` 直接當 FAIL 理由，任何聲調不符（困 kùn→坤 kūn）不得再以同音放行。台詞原文本身有錯字／語病（如「熱困裡面」）必須先改 T-002 劇本、T-003 分鏡、T-005 提示詞、T-006 `prompts/*.txt` 四層再重抽。
10. **手工藝硬閘 `craftAudit`（2026-12-25 用戶退回中指／插腳外露／觸角僵硬後新增）**：`T-008/auditRequirements.json` 逐鏡列出必查項，`auditFindings.json` 必須有 `craftAudit` 區塊，必查項須 `verdict:"PASS"` 且 `notes` 寫明幀號證據，缺一即 FAIL：
    - `fingerGesture`（分鏡含「食指／指尖／指向／指著」）：必須寫明哪隻手、食指伸直指向、拇指與其餘三指收攏、全程無豎中指／握拳豎中指；見到中指 → S1 FAIL。
    - `plugOrientation`（分鏡含「牆插／牆上充電器」）：除舊有「插腳面貼牆插入、兩片銀插腳完全沒入插座孔、任何角度都不見插腳」外，**r8（2026-12-25 用戶退回插牆方向錯）起必須再報三項並全為 true**：`prongFaceOnWall:true`（插腳面貼牆、金屬 0 可見）、`portFaceOutward:true`（USB-C 端口面＝插腳正對面，朝外朝房間／鏡頭，不是朝下或朝側）、`cableFromOutwardFace:true`（白插頭插在朝外面、線由該面先朝外再下垂，不是由機身底部或側面出線）。`notes` 要寫明機身是否垂直牆面向外伸出、靠牆半亮面黑靠外半啞面灰。**任何一幀見到寬面貼牆／機身橫躺貼牆／端口朝下／線從機身底部垂落 → S1 FAIL**。牆插鏡 refs 只能用 `T-006/telaAssets/refs/PR01_plugged_outward.png`（唯一正確使用狀態錨點）；**`PR01_plugged_clean.png`／`PR01_plugged.png` 已作廢移入 `_deprecated/`，job refs 若仍含它們 `auditIntegrityCheck.mjs` 直接 FAIL**。
    - `antennaLife`（C01 觸角入鏡的鏡）：必須寫 `twitchFrames:[...]`（至少 1 個、在鏡長範圍內）＋`notes` 寫明每約 2 秒一次可見的觸角彈動／擺動（跨幀對照觸角尖端位置有變）；全程硬直如鐵線、跨幀無位移 → S1 FAIL。用戶 2026-12-25 定：「女外星人頭上的觸角每 2 秒需要動一下，這是活靈感（活生生）的表現」。
      **r8.2 裁決（2026-12-25，用戶接受）**：Tela 對細小附肢獨立彈動能力有限（prompt 已寫 ANTENNA LIFE LOCK，A4/A6/B9/B11/B12 六幀放大對照仍只隨頭部剛性移動、無獨立彈動）→ 用戶選擇接受「隨頭部自然小幅擺動」為合格。`craftAudit.antennaLife` 兩種合格寫法二擇一：① 舊制 `twitchFrames` 達次數；② 新制 `naturalSwayWithHead:true` ＋ `attachmentIntact:true`（附著完好、不穿模不脫落）＋ `noDeformation:true`（不彎折變形）＋ `swaysWithHead:true`（隨頭部運動自然小幅擺動）＋ `swayEvidenceFrames:[…≥2]` ＋ `notes`。兩制都要放大裁切逐幀核對並把裁切圖存 `evidence/`。
11. **肉眼放大核對（縮圖易漏項）**：手指手勢、牆插插腳方向、觸角位移三類必須由審計者裁切原幀放大對照（裁切圖存 `T-008/shots/<code>/evidence/` 並列入 `reviewedFrames`），只掃聯繫表縮圖就簽 PASS＝審計失效。
12. **場景鎖＋人物站位鎖（room profile；2026-12-25 r8 用戶退回「場景漂移／站位漂移／真實世界突然出現或消失」後新增，不可跳）**：`T-008/auditRequirements.json` 每鏡 `blockingLock:true`（`blockingProfile:"room"` 或省略）即必須在 `auditFindings.json` 寫 `blockingAudit`（schema 見步驟 3.10 第 6 點），`auditIntegrityCheck.mjs` 硬檢：`status=PASS`；`geometry` 非空；`furniture.nightstands=1`、`lamps=1`、`sockets=1`、`windows=1`（任何 >1 即 FAIL：多一個床頭櫃／多一盞壁燈／多一塊牆插面板／多一扇窗）；`c01Position`、`c02Position`、`propStates` 非空；`crossShotConsistent=true`；`framesReviewed≥2` 實檔存在；`notes` 非空。同時硬檢 `T-007/shotQueue.json` 該鏡 `refs` 必須含站位鎖圖（`SC01_BLOCKING.PNG`）或 9:16 空景錨點（`SC01_1_916.PNG`），且不得再含 `PR01_plugged_clean.png`／`PR01_plugged.png`。**家具數量不符、家具左右鏡像（床跑到右）、窗跑到床頭後牆、軟包床頭板、C01/C02 左右對調、A 段 C02 站起（B9 前）、同一 staging group 內站位不一致 → 一律 S1/S0 FAIL，不得用 S3「觀感可接受」放行**。**場景資產新流程硬檢（2026-12-27 r15 用戶定；只 A／B 兩角位）**：`T-006/telaAssets/refs/anchorSet.json` 必須有 `plan`（`SCxx_PLAN_TOPDOWN.png` 正交俯視施工圖；由 `whiteboxPreviz --clay` 從 `previz.json` 的 `sets` 同源導出，只作布局母版、不入 refs）、`annot`（`SCxx_PLAN_annot.png`：CAM_A＝左上角/西北→東南、CAM_B＝右下角/東南→西北＋站位 marks，不入 refs）、`clayA`／`clayB`（`SCxx_clay_CAM_A/B.png` 同源幾何真值，不入 refs）、`anchorA`／`anchorB`（`SCxx_CAM_A`／`SCxx_CAM_B` 寫實空景錨圖，審計 PASS 才入 refs）、`shots{code: 角度錨圖}`；**一個 scene 只有 A／B 兩張入 refs**；`auditFindings.json.blockingAudit` 必須加 `diagonalCheck`（A／B 兩張錨圖互為 180° 對角逐項 PASS：窗左右對調、壁燈全程亮與位置對應、牆插在燈下、唯一床頭櫃貼床頭、桌面固定道具、人物站位朝向），並核對該鏡 refs 用嘅係自己機位嗰張錨圖（按 `shots` 對應 CAM_A／CAM_B）——**施工圖／標注圖／clay 圖入 refs、錨圖未審計 PASS、鏡用錨圖唔對自己機位 → FAIL**。
13. **上游物理錨點同步**：凡下游出現「產品使用方向／姿態」錯誤（如插牆方向錯、線從錯的面出線），除改下游提示詞外，必須回退補 `P-001` 使用狀態錨點（`inUseState`＋`prongFaceOnWall／portFaceOutward／cableFromOutwardFace／bodyProjection`）、`T-004` 產品鎖使用姿態圖、`T-005` 使用狀態鎖句三層，並在 `T-006/prompts/*.txt` 正面提示詞清除直立方位詞（`bottom end face`／`port facing down`／`cable straight down from the bottom` 等只可放負面詞）。只改 `T-006` 提示詞不算修好上游。
14. **口型真量測硬閘（2026-12-25 用戶退回「男主說話沒有對口型」後新增）**：manifest `lipSyncRequired:true` 的鏡必須跑 `scripts/lipSyncGate.py --folder "<分支>" --stage first`，產生 `T-008/lipSyncGate_<stage>.json` 且 overall PASS；`auditFindings.json` 必須有 `lipSyncAudit`（`status=PASS`、`mode`、`faceCoverageDuringSpeech`、`mouthEyeRatio`、至少 2 張嘴部放大原幀 `framesReviewed` 實檔、`notes` 寫明語音段起訖與嘴形幀號），`auditIntegrityCheck.mjs` 核對真量測數字（±容差）與 `videoSha256`，對不上即 FAIL。禁止只手寫「口型對齊」布爾。
15. **跨鏡動作狀態硬閘（2026-12-25 用戶退回「起身後又重生起身」後新增）**：manifest 每鏡有 `actionState:{character,stateIn,stateOut,note}`，`auditFindings.json` 必須有 `actionStateAudit`（欄位見步驟 3.12），`auditIntegrityCheck.mjs` 沿時間軸檢查角色動作鏈：上一在鏡鏡 standing／moving 後，本鏡 stateIn／postureStart 不得 seated／rising，否則 FAIL。A7→A10→A12 必須 standing→standing→aisle。
16. **主角銀幕覆蓋＋畫外音批准硬閘（2026-12-25 新增，2026-12-27 v3.14 修訂）**：`auditIntegrityCheck.mjs` 讀 `R-004/storyboard_v3.json` + manifest 硬檢：① 同一鏡 speaker 用箭頭 `→` 串成畫外→在鏡輪流說話 → FAIL；**唯一例外（用戶 2026-12-27 明確要求：A10 先由 C02 在鏡說「借過借過」、再由 C01 畫外問「你去哪？」）**：同鏡在鏡句＋畫外句必須同时滿足——(a) `storyboard.lipSyncSegments` 與 `T-006/telaAssets/telaAssetManifest.json` 同步聲明 `lipSyncSegments:[{speaker,text,onCamera}]`（至少一句 onCamera:true＋一句 onCamera:false），(b) `storyboard.dialogue` 等於兩句文字串接（不含說話人標籤），`storyboard.speaker` 標明「畫外」，(c) manifest `voiceOverApproved:true` 明確批准，(d) `lipSyncGate.py` 以 `mode=mixed` 只量在鏡句台詞的口型（faceCoverage≥0.95、mouth≥4.0、mouth/eye≥1.08），並確認畫外句在 ASR 檢出且開始時間不早於在鏡句結束（`offCameraLineVerified:true`）；缺一即 FAIL；② C01／C02 畫外音台詞未在 manifest `voiceOverApproved:true` 批准 → FAIL；③ C01 在鏡台詞鏡 refs 必須同時含 `C01.PNG`、`C01_FACE.PNG`、`SC02*.PNG`。審計報告要逐句列「台詞→說話人→在鏡鏡號／開口幀號→畫外批准理由」。

17. **畫幅鎖＋假填充條硬閘（2026-12-25 用戶退回「9:16 專案混入 16:9 再展開」後新增）**：`auditIntegrityCheck.mjs` 讀 `segments.json` 的 `aspect`，逐鏡跑 `scripts/aspectGate.py`；實測尺寸／比例不符或偵測到上下／左右模糊或純色填充條（16:9 內容硬塞進 9:16、或反過來）→ 直接 FAIL，不得進拼接。`shotQueue.mjs` 也加了畫幅鎖：`--aspect` 與專案 aspect 不一致直接拒跑；禁止用 `shotConcat --allowPending` 繞過後再後製裁切／填充交付。
18. **未授權外語／重複台詞硬閘（2026-12-25 用戶退回「我要採訪全世界後重複英文台詞」後新增）**：ASR 除了原本帶調拼音比對，另加 ① 劇本沒有 Latin 詞卻轉出英文／外語詞（≥2 字母）→ FAIL；② 中文轉出字數 > 劇本 1.35 倍＋2 字，或出現連續重複 3–6 字片段 → FAIL「重複／多餘台詞」。提示詞只准寫 `<d>[Mandarin] …</d>`，禁止在台詞後附英文翻譯、英文 caption 指令。
19. **爆炸目標清單硬閘（2026-12-25 用戶退回「奶茶女生沒爆炸」後新增）**：凡分鏡屬「誰撒謊誰爆炸」類，`R-004/storyboard.json` 每鏡必須寫 `explosionTargets:[...]`，列明本鏡所有要爆炸／消失的人；`auditFindings.json` 必須有 `explosionReview.targets[]`，逐目标填 `verdict:"PASS"`、`burstFrame`（首爆格）、`coveredOnBurst:true`、`disappearedByEnd:true`、`evidenceFrames:[...]`（至少首爆格＋末幀原幀）；漏目標／未完全覆蓋／結尾殘留／沒有證據 → `auditIntegrityCheck.mjs` FAIL。編劇／分鏡時必須把每個說謊者都列入，包括同一鏡多位台詞人。
## V 系列 Projects 同步（每步開始 pull、完成 push）⛔ 不可跳

> 所有 V 系列產物都在 **Projects 倉庫** `fisherlo1995/projects`：本機 Windows `E:\projects`。詳細規則見 `v0-projectsSync/SKILL.md`。
>
> 1. **開始 T-008 前必做（pull）**：先拉取 GitHub 最新版（檢查 T-007 最新生成產物與其他新 commit），`ok:true` 才開始：
>    ```powershell
>    # cwd = D:\Los-TELA-WebUI-Windows
>    node skills\T-telaPipeline\scripts\projectsSync.mjs pull
>    ```
>    回傳 `ok:false` 先停低如實報告並解決，未同步不得開始。
> 2. **T-008 完成後必做（sync）**：審計報告（`auditReport.md`／`.json`／`.html` 等報告見步驟 6）出齊後，立即把 `<productSlug>/<videoSlug>/T-008` commit＋push：
>    ```powershell
>    node skills\T-telaPipeline\scripts\projectsSync.mjs sync --path "<productSlug>/<videoSlug>/T-008" --message "T-008：<productSlug>/<videoSlug> 審計完成"
>    ```
>    回傳 `ok:true` 且 `pushed:true` 才算同步成功，回覆要報 commit 短碼與連結。

## 使用時機

- 使用者說「幫我審計 T-007 生成的影片」、「逐幀檢查這支廣告片」、「找出不合理的地方」、「檢查跨鏡一致性」、「檢查第一／唯一／絕對等廣告用語」。
- 使用者提供 T-007 任務 ID（jobId）、`outputs/*.mp4` 路徑或素材資料夾。
- 使用者說「依審計報告修正 T-002～T-006」、「回饋修正上游」、「修正後重跑 T-007」、「審計後重新生成」。

## 執行流程

### 步驟 1：準備逐幀證據

使用 `py -3`（Windows 若 `python` 是 Microsoft Store 別名，必須用 `py -3`）：

```bash
py -3 T-telaPipeline/scripts/prepareAudit.py --jobId <T-007任務ID> [--folder "<素材資料夾或分支目錄>"] [--projectDir "<分支目錄>"]
```

> 專案模式（新目錄結構）：以提示詞來源為準——若 `--folder` 指向 `E:/projects/kuFeiShaCharger/alienScience60s/...`，或影片位於 `<repo>/<分支目錄>/T-007/`，或提供 `--projectDir E:/projects/kuFeiShaCharger/alienScience60s`，所有審計產物（逐幀影格、聯繫表、JSON、`auditReport.md`、`auditReport.html`）會保存到同一分支目錄的 `<分支目錄>/T-008/`（例如 `alienScience60s/T-008/`）。舊結構 `<專案>/videos/T-007/` 仍支援，輸出到 `<專案>/videos/T-008/`。若用 jobId 而原始輸出在 `outputs/`，請同時提供 `--folder`（提示詞所在分支目錄）或 `--projectDir`。

或直接指定影片：

```bash
py -3 T-telaPipeline/scripts/prepareAudit.py --video "D:\Los-TELA-WebUI-Windows\outputs\xxx.mp4" [--folder "<素材資料夾>"]
```

常用選項：

| 選項 | 說明 |
| --- | --- |
| `--jobId <id>` | 從本機 Tela WebUI 取得 T-007 任務的分鏡、提示詞、shotOutputs、refs；省略時取最新完成 MP4 |
| `--video <path>` | 指定本機影片；可搭配 `--jobId` 取得提示詞 |
| `--folder <path>` | T-007 素材資料夾（A/B/C、NP），補充掃描廣告用語 |
| `--output <dir>` | 審計輸出目錄；預設若在專案內則為 `<分支目錄>/T-008`（舊結構為 `<專案>/videos/T-008`），否則 `outputs/audits/<jobId或檔名>_<時間>` |
| `--projectDir <dir>` | 指定分支／輸出根目錄（例如 `E:/projects/kuFeiShaCharger/alienScience60s`），所有審計產物與 HTML 報告保存到 `<projectDir>/T-008` |
| `--analysisHeight 480` | 逐幀分析圖高度；不改變幀數、順序、時間戳 |
| `--sheetCols 6 --sheetRows 6` | 聯繫表每張 36 幀，可按解析度調整 |
| `--noSheets` | 不產生聯繫表（仍匯出全部影格） |
| `--skipMetrics` | 跳過亮度／差分機器預掃描 |
| `--ocr` | 若已安裝 RapidOCR，逐幀 OCR（可選、較慢） |
| `--asr` | **必填（2026-12-25 起）**：轉寫音軌寫 `transcript.json`；冇 `transcript.json` → `auditIntegrityCheck.mjs` 硬閘 FAIL |
| `--server <url>` | Tela WebUI 位址，預設 `http://127.0.0.1:3002` |

腳本會產生：

```text
<auditDir>/
  （專案模式：<分支目錄>/T-008/，舊結構為 <project>/videos/T-008/；非專案模式：outputs/audits/<jobId或檔名>_<時間>/）
  auditContext.md          ← 先讀這份（分鏡表、提示詞、廣告用語命中、機器旗標、聯繫表清單）
  auditManifest.json
  auditFindings.template.json ← 問題／矩陣／多視角優化填寫模板
  frameIndex.json          ← 每一幀的鏡號／時間／幀號／圖片／聯繫表位置
  complianceHits.json      ← 廣告用語命中明細
  machineFlags.json        ← 黑幀、白閃、動態跳變、靜止段
  frames/shotXX/f_XXXXXX.jpg   ← 全部影格（480p 分析代理）
  sheets/shotXX/sheet_XXX.jpg  ← 帶影格編號＋時間戳的聯繫表
  references/referenceSheet.jpg ← 任務圖片參考對照表（若有）
  audio/original_48k.wav   ← 原始 48k 音軌（響度／波形量測）
  audio/audio.wav          ← 16k 單聲道 WAV（ASR／回聽）
  audioAnalysis.json       ← 響度、靜音、波形、對白、soundscape、預期聲音事件
```

> 若腳本回報 OCR／ASR 未安裝，這是正常限制：畫面文字與廣告用語仍由逐幀目視檢查；語音內容需人工回聽或用 `--asr` 補查，不可聲稱已聽過音訊。

> **逐鏡審計（分段 storyboard 生成之後，現行標準）**：T-007 `shotQueue.mjs --stage first|second|upscale --auto` 每段（A、B…）先送 **一個 TELA storyboard job** 整段生成（`A1→分鏡1、A2→分鏡2…`），完成後才按 frames 切回逐鏡檔 `T-007/<code>[_second|_upscale].mp4`，並自動以 `prepareAudit.py --video "<該鏡成片>" --folder "<分支目錄>" --projectDir "<分支目錄>" --output "<分支目錄>/T-008/shots/<code>[_second|_upscale]"` 準備單鏡證據（聯繫表／影格／音訊；日誌 `auditRun.log`）。**生成階段不再逐鏡開任務；生成完成後才逐鏡審計。**
> - 每鏡完成後依本 SKILL 逐幀審計該鏡（`--output` 目錄），把結論寫入該目錄 `auditFindings.json` 的 `verdict`（`PASS` 或 `FAIL`；只有首行 verdict 為 PASS 且無 FAIL 才算通過）並以 `renderAuditReport.mjs --auditDir "<該鏡審計目錄>"` 出單鏡報告。
> - **T-008 審計後只重抽問題鏡（電影式）**：審計到該段有 3 鏡有問題→只修那 3 鏡提示詞（`T-006/telaAssets/prompts/<code>.txt` 或 `T-008/localRegen/prompts/<code>.txt`），再 `shotQueue.mjs --folder "<分支目錄>" --stage first --code A5,A8,A12 --force` 只把 3 個問題鏡各排 1 個單鏡雙錨重抽（上一鏡已通過成片尾幀作 `--firstFrame`、下一鏡已通過成片首幀作 `--lastFrame`）；成功後**自動撤銷一采／二采用戶確認，但只清空該鏡自己的下游二采／超分（「一采一改」規則：其他已通過鏡的二采／超分保留）**，其他已通過鏡保持不動。`subShotPlan.mjs` 可先產出計畫與錨點副本（見下）。
> - **人工確認 Gate（必做，不可自動跳過；交付即停）**：
>   1. 一采**全部**分鏡 PASS → `shotConcat.mjs --folder "<分支目錄>" --stage first --segment all` 合成 `T-007/master_first.mp4` → **把整段／全片影片發給用戶確認**（`FileBatchUpload`→`<RichMediaCard>` 發 MP4 **＋ `present_files` 發 `T-008\gate\first\gateReport.md`＋代表 `auditReport.html`＋正文寫「交付摘要」（N/N PASS、逐鏡 verdict、已修／遺留問題、限制、母版規格、下一步）**→`gate.mjs deliver --stage first --url "<URL>" --reports "<gateReport.md|auditReport.html>"`；唔可以只發 MP4）→ **立即結束回覆，等用戶回覆** → 用戶明確說「確定／通過」後（下一輪先 `gate.mjs status`）執行 `shotQueue.mjs --folder "<分支目錄>" --approve first --note "<用戶確認原文>"`；未記錄確認不得進入二采。
>   2. 二采**全部**分鏡 PASS → `shotConcat.mjs --folder "<分支目錄>" --stage second --segment all` 合成 `T-007/master_second.mp4` → **發給用戶審批**（`FileBatchUpload`→`<RichMediaCard>` 發 MP4 **＋ `present_files` 發 `T-008\gate\second\gateReport.md`＋代表 `auditReport.html`＋正文寫「交付摘要」**→`gate.mjs deliver --stage second --url "<URL>" --reports "<gateReport.md|auditReport.html>"`；唔可以只發 MP4）→ **立即結束回覆，等用戶回覆** → 用戶明確說「通過」後（下一輪先 `gate.mjs status`）執行 `shotQueue.mjs --folder "<分支目錄>" --approve second --note "<用戶確認原文>"`；未記錄通過不得進入超分。
>   3. 超分**全部**分鏡 PASS → `shotConcat.mjs --folder "<分支目錄>" --stage upscale --segment all` 合成 `T-007/master_upscale.mp4` → **發給用戶確認**（`FileBatchUpload`→`<RichMediaCard>` 發 MP4 **＋ `present_files` 發 `T-008\gate\upscale\gateReport.md`＋代表 `auditReport.html`＋正文寫「交付摘要」**→`gate.mjs deliver --stage upscale --url "<URL>" --reports "<gateReport.md|auditReport.html>"`；唔可以只發 MP4）→ **立即結束回覆** → 用戶「通過」後（下一輪先 `gate.mjs status`）`gate.mjs record --gate upscale` → `gate.mjs verify --gate upscale`；完整成片 `T-009\final_master.mp4` 亦要發＋`gate.mjs deliver --stage final`＋發完即停。
>   4. 一采問題鏡重抽或二采問題鏡重抽後，需重新逐鏡審計、重新合成對應母版並重新向用戶取得確認；`shotQueue.mjs` 會以 `masterSha256`＋分鏡狀態 digest 拒絕過期確認。母版 SHA-256 一變，`deliveryState.json` 舊交付自動作廢，要重新發送＋重新 `deliver`。
> - **二采／超分只重做該階段**：一采全片 PASS 且 `--approve first` 後才 `--stage second --auto`（每段 1 個整段 canvas storyboard 二采 job，來源＝該段一采母版 `A_first.mp4`）；二采問題鏡才 `--stage second --code <鏡…> --force`（來源＝該鏡已通過一采分鏡檔，不重做一采）；二采全片 PASS 且 `--approve second` 後才 `--stage upscale --auto`（每段 1 個整段超分 job，來源＝該段二采母版 `A_second.mp4`）；超分問題鏡才 `--stage upscale --code <鏡…> --force`（來源＝該鏡已通過二采分鏡檔，不重做一采／二采）。二采是精修、超分是放大，**不另改 prompt**。
> - **閘門與拼接**：`shotQueue.mjs --stage second --auto`／`--stage upscale --auto` 會檢查全片前一階段所有鏡 done＋審計 PASS＋用戶確認（`approvals.first`／`approvals.second`）且母版未變，未通過即拒絕；每階段完成或問題鏡重抽後以 `shotConcat.mjs --folder "<分支目錄>" --stage <stage> [--segment A|B|all]` 做 frame-exact 拼接（0 幀重疊、Σ frames 驗證）並看邊界圖 `T-008/shots/boundaries/<stage>/`，再對母版做最終審計。
> - **舊 15 秒段模式（只供舊專案相容）**：`segmentQueue.mjs` 的 `T-008/segments/<Vxx>` 目錄與 `--enqueueFix` 流程保留但新專案不使用。

### 步驟 2：先讀上下文

1. 讀 `<auditDir>/auditContext.md`。
2. 讀 `<auditDir>/complianceHits.json`（廣告用語命中與上下文）。
3. 看 `<auditDir>/machineFlags.json` 的重點旗標（黑幀、白閃、動態跳變、連續靜止），這些只是**優先複核線索**，不是結論。
4. 看 `references/referenceSheet.jpg`（若有），把角色、服裝、道具、場景參考記在心裡，作為跨鏡比對錨點；**並回讀 `T-004/assetExtraction.md`（角色身高／比例鎖、外星人外觀鎖）、`T-003/storyboard*.json`（每鏡 `characters`／`speaker`／動作）、`T-005/videoPrompts*.json`（`<d>` 台詞歸屬、特效描述、產品使用）與 `T-006/telaAssets/refs/` 參考圖**，把「人物比例鎖、參考圖基準、說話人歸屬、特效語義、電器使用」逐一列成比對表；**參考圖與 T-004 角色卡優先於提示詞文字**。
5. 讀 `<auditDir>/faceScanAnalysis.json`（Tela 人臉偵測預掃描：有臉幀／無臉段／軌跡中斷／大小突變／位置跳動／多臉幀），把可疑幀列為人臉崩潰專項優先回看清單；預掃描只是線索，必須回看原圖確認。
6. 讀 `<auditDir>/dialogueReviewAnalysis.json`（台詞合理性預掃描：跨句重複短語、同句重複詞、高頻關鍵詞），把重複台詞列為台詞合理性專項優先檢查清單。
7. **鎖定跨鏡錨點（步驟 3.8 前提）**：讀 `T-006/telaAssets/refs/anchorSet.json`、`T-004` 的 `characterLock`／`sceneAnchors`／視覺聖經與已批准主視覺；列成 `anchorTable` 與 `allowedVariations`（依 T-002／T-003 的晝夜、情緒、場景切換、鏡頭運動）。**沒有獲批錨點／視覺聖經 → 不得給最終 PASS，只能交差異清單並回 T-004／T-006 補**（詳見 `references/crossShotConsistencyMatrix.md` §2）。

### 步驟 3：逐幀查看全部聯繫表（不可抽樣）

- 依分鏡順序，用 Read 工具**逐張查看 `sheets/shotXX/sheet_XXX.jpg`**，每一張的每一格都要看。
- 不可只讀 `auditContext.md` 或只讀機器旗標就下結論；不可跳過任何聯繫表。
- 聯繫表每格標有 `F#### mm:ss.mmm`（該鏡局部幀號與全局時間戳）；需要精細判斷（人臉、手指、文字、Logo、遮擋、穿模）時，打開對應的 `frames/shotXX/f_XXXXXX.jpg` 原圖。
- 同一鏡內的連續變化要逐幀對照（例如臉部在 F120–F135 逐漸崩壞、手部多指、道具消失）；跨鏡切點要對照前後鏡的尾幀／首幀。
- 把已查看的鏡號與聯繫表範圍記在心裡，最後在報告中寫明覆蓋率（已看 N/N 張聯繫表、N/N 幀）。
- **人臉崩潰專項回看**：每個有臉鏡頭至少打開 3 張人臉原圖（`frames/shotXX/f_XXXXXX.jpg`），並逐項回看 `faceScanAnalysis.json` 列出的可疑幀；確認五官是否完整、是否換臉、是否融化或比例突變。

### 步驟 3.5 — 產品與道具放大核對（Zoom Crop，必做；漏檢＝審計失效）

> 來源：34 輪審計中出現過「二采把充電器畫成插腳朝上／下方露插腳」「Shot 6 變成木質火柴棒」等問題——聯繫表縮圖看不出來，直到使用者放大才發現。**只掃聯繫表不算審計完成**：凡畫面出現產品或關鍵道具，必須裁切放大核對。

1. **哪些鏡頭必做**：任何出現產品（`PRxx`／產品別名）、舊道具（舊充電器、拖板、手機、線材、枕頭）、材質測試物（阻燃塊、塑膠塊、外殼剖面）的鏡頭，以及任何含「插／接／拿／放／托／指」動作的特寫。
2. **做法**（Windows，ffmpeg）：先抽原幀，再裁切放大 3–4 倍，存到 `<auditDir>/evidence/zoom_<時間>_<對象>.jpg`。本機範例如下：
   ```bash
   ffmpeg -hide_banner -loglevel error -y -ss 3.7 -i "<影片>" -frames:v 1 -q:v 2 "<auditDir>/evidence/f_3_7.jpg"
   ffmpeg -hide_banner -loglevel error -y -i "<auditDir>/evidence/f_3_7.jpg" -vf "crop=280:300:330:700,scale=700:750:flags=lanczos" -q:v 2 "<auditDir>/evidence/zoom_3_7_charger.jpg"
   ```
   （`crop=w:h:x:y` 依分析幀或原片座標調整；不確定位置先看原幀再定座標。）
3. **放大後逐項核對清單**（每項寫 PASS／FAIL＋證據檔名）：
   - 插腳：方向（朝下／朝上／朝牆內）、數量（寬扁 1 片 vs 細腳 2 根）、是否外露、是否完全沒入、外露金屬是否為 0。
   - 機身與插座：是否零縫隙貼合、是否懸空、是否插反、接口面是否朝外。
   - 線材：條數（1 條 vs 2 條）、端點（是否只接一端）、走向（垂直向下 vs 斜出畫）。
   - 數量：是否多出第二個插頭、第二條線、第二盞燈、第二件產品。
   - 材質狀態：阻燃塊是否乾燥啞光（無熔滴、無發光滴）、塑膠塊是否融化滴落、外殼剖面形狀是否正確。
   - 火源：火苗是否直接從指尖冒出（無火柴棒／棒狀物）。
   - 文字／Logo：是否多出、變形、亂碼。
4. **寫進 coverage**：`coverage.zoomCrops` 列出所有放大核對檔與對應時間點；`fullResFramesReviewed` 加入 zoom 檔；summary 註明「已放大核對 N 處產品細節」。
5. **階段獨立審計（不可沿用上一階段結論）**：一采、二采、超分是三次不同生成，**每個階段都要重做全套審計**（ASR＋聯繫表＋放大）。二采／超分最常見「回歸」：插腳朝上、火柴棒、枕頭／道具位置漂移、牆插重現、多餘線材。
6. **回歸清單**：每段維護「高風險回歸項」（從該段歷史 FAIL 與 P-001 `forbidden` 抄來），下一階段審計先逐項核對，全部 PASS 才看其他項目。**常見回歸項示例**：多餘線材、手機位置、充電器底座位置、多餘插頭、插腳朝上、火柴棒、枕頭位置漂移、牆插重現、第二個床頭櫃／第二盞燈、胸口以下特寫、台詞重複／漏字——開抽前先列成該段清單逐項核對。

### 步驟 3.6 — 連續性硬閘門（continuityGate.py；沒跑＝審計無效）

> **背景（2026-12-24 用戶抓到第 8 輪漏檢）**：A1 一采改完後用戶指出「A1 和 A2 的鏡頭動作連接並不連貫、人物站位還是會變化」。回查發現 V01（A1–A7）中 **A2 F1–F6＝上一鏡 A1 尾幀、A2 F51–F56＝下一鏡 A3 首幀、A4 F51–F56＝A5 首幀、A5 F50–F56＝A6 首幀**——都是單鏡重抽時首/尾錨把別鏡的畫面「凍住幾幀再切走」的錨點 bleed；而且 A2 中段還整段 180° 翻到另一越肩角度。舊版 prepareAudit 的 machineFlags（64×36 RGB、threshold=max(22,p98)）完全漏報（motionSpike 0），逐鏡 auditFindings 也照樣寫 PASS——**屬審計失效，不是模型偶然**。以下閘門自此為硬規則。

**命令（一采／二采各跑一次；拼接母版前、寫任何 PASS 之前必跑）**：

```powershell
python skills\T-telaPipeline\scripts\continuityGate.py --folder "<分支目錄>" --stage first|second [--maxBleed 1]
```

- 輸出 `<分支目錄>/T-008/continuityGate_<stage>.json`；**exit code 0 且 verdict=PASS 才可繼續**；任何一鏡 FAIL → 該鏡 verdict 必須寫 FAIL（S1），不得拼接母版、不得送用戶 Gate、不得進入下一階段。
- 判定（136×232 灰度帧差）：① `cutFrames`：某幀幀差 > max(14.0, 4.0×全鏡中位數) 且 > 3.0×前後 2 幀最大值 → 鏡頭內剪接／閃切；② `headBleed`：開頭 ≥2 幀與上一鏡尾幀 MAD<3.0；③ `tailBleed`：末尾 ≥2 幀與下一鏡首幀 MAD<3.0；④ `stutterFrames`：單幀幀差 ≥6.0 且 ≥2.5×前後 2 幀幀差中位數 → 停滯多幀後單幀跳姿勢的「卡頓尖峰」（第 7 輪 A1 型：F1–F19 差 1.0–2.2、F19→F20 跳 17.3，即使未達 cut 門檻也算 FAIL）；⑤ `frozenRun`（**硬閘 FAIL**，2026-12-24 用戶退回後恢復嚴格規則＋局部運動修正）：連續 ≥4 幀「全幀灰階差<0.8 **且** 所有 8×8 區塊平均差<3.0」→ 真定格（pause-hold／靜態煙霧底板／定格補停頓）即 FAIL；`longestStillRun` 不再只是提示。只看全幀平均會把「只有嘴／手在動」的對白鏡誤判成定格，故同時看區塊最大運動量（`localMotionMedianInStill` ≥3.0 視為有局部運動，不算定格；`stillRunGlobalInfo` 仍記全幀近乎靜止長度供覆核）。`lowMotionAdvisory`：連續 ≥12 幀幀差<0.8 → 近乎靜止，**對白鏡必須把臉部裁切放大逐幀看**（`%TEMP%` 或 `evidence/` 留 `*_face_zoom.jpg`）確認口型／表情有連續開合，嘴形全程不變＝口型同步 FAIL（S1）；⑥ `--maxBleed` 預設 1（只容忍 shotConcat 已用凍結補幀處理掉的 1 幀尾錨）。
- `boundaries[].tailVsHeadMad` 只做線索：MAD 異常低（<3）＝兩鏡畫面幾乎相同（多半是 bleed 或誤用同錨）；異常高（>25）＝邊界跳景別／跳角度，必須開邊界圖目視複核（見下）。

**寫進審計檔案**：每鏡 `auditFindings.json` 必加 `continuityGate` 區塊（該鏡 cutFrames/stutterFrames/longestStillRun/lowMotionAdvisory/headBleed/tailBleed/verdict 與全片 overall）；若 FAIL，`issues` 必須逐條開 S1「鏡頭內剪接／錨點 bleed／卡頓尖峰」（含幀號、幀差、成因、修法），`verdict` 只能是 FAIL；另必加 `motionContinuityCheck`（diffMin/mean/median/max/longestFrozenRun/worstSpikeRatio/verdict）與 `boundaryContinuity`（前後兩對邊界四問答案＋PASS/FAIL）。auditReport 的最終 PASS 必須同時引用 continuityGate overall=PASS。

**修法（重抽設定）**：錨點 bleed 的根因＝錨點畫面（上一鏡尾幀或下一鏡首幀）與提示詞描述的角度不同（正/反越肩對切）→ 模型先凍結錨點數幀再切走。因此：反向角度鏡（越過另一人肩）**禁止**用上一鏡尾幀當 firstFrame —— 單鏡重抽一律 `--noChain`（無錨），或只用與提示詞同角度的自選錨；提示詞必須明寫「one continuous take from frame 1 to the last frame、第一幀已在此角度、never cuts / never flips to the opposite angle / never returns to the earlier shot」；重抽後重跑 continuityGate.py 至 PASS，再逐鏡重審。

**邊界動作／站位連續性（人工，必做，逐對核對 6 張邊界圖）**：每對相鄰鏡（A1→A2、A2→A3…）必須開 `T-008/shots/boundaries/<stage>/<A>_<B>.png`；把四問答案寫進當輪 `T-008/continuityGate_<stage>.json` 旁的 `boundaryContinuity`（或該階段審計總結）並判定 PASS/FAIL：
1. **過肩前景**：前景虛化的是誰（C01 銀白編髮／C02 黑短髮黑肩）、在畫面左下還是右下、方向是否與上一鏡一致。
2. **人物站位**：C02 是否仍在床沿右側（床頭櫃左側）、C01 是否仍站在床頭櫃右側（櫃與百葉窗之間）面向左；誰坐誰站、身高差、頭頂高度是否穩定；不得一鏡坐床中央抱枕、下一鏡又換位。
3. **道具狀態**：枕頭（在床頭櫃上蓋住排插／在誰手上／在腿上）、充電器（在排插上／發光／未發光）、手機、線材、牆插是否同一狀態；不得跨鏡瞬間轉移。
4. **動作／視線承接**：上一鏡尾幀的手勢／視線／身體朝向能否自然接到下一鏡首幀（例如上一鏡手掌壓枕 → 下一鏡同一隻手仍壓在枕上或正被掀開；不得手已抬起、道具已移位）。切反打是正常電影語法（镜头角度可換），但**動作狀態、道具狀態、站位必須承接**；任一项對不上＝boundary FAIL＝S1，不得 PASS。

> 以上任一 FAIL 都不得以「聯繫表看起來差不多」、「S3 觀感可接受」、「正常過渡」放行（同 2026-12-24 去跳幀規則）。

### 步驟 3.7 — 角色鎖與跨鏡臉部一致性硬閘門（CHARACTER LOCK；2026-12-24 用戶定，不可跳）

> **背景**：2026-12-24 用戶發現 A3 之後女主在連續鏡頭中突然換臉；`faceScanAnalysis` 的 positionJump／sizeJump／gap 全為 0、PTS 也連續，但逐鏡比對參考臉發現 A6 等的 C01 臉型／劉海／眼型已漂移。**預掃描沒有跳動不等於臉沒換**——必須做身分比對。

1. **先驗角色鎖配置（配置 FAIL）**：每個含 `Cxx`（男女主優先）的鏡，檢查 T-005／T-006 的 prompt 是否有 `角色鎖（Cxx）：`／`CHARACTER LOCK (Cxx):`、`refs` 是否同時含 `Cxx` 基準圖＋`Cxx_FACE.PNG` 專用正面臉部錨定參考、`segmentCheck.mjs` T5-G18 是否 PASS；缺任一 → 在 `auditFindings.json` 記 `characterLockAudit.status="FAIL"`（S1，主角鏡 S0），不得以成片「看起來还可以」放行，先回 T-004／T-005／T-006 修上游再重抽。
2. **每鏡對參考臉（必做）**：對每個有臉的 `Cxx` 鏡，打開至少 3 張臉部原圖，與 `T-006/telaAssets/refs/Cxx_FACE.PNG`（及 `Cxx.PNG`）並排核對 7 項：臉型臉廓、劉海／髮際線／髮長、眼型眼距眉形、鼻樑鼻頭、唇形唇色、膚色膚質、妝容與年齡感。任兩項明顯不同即為角色鎖失效（S1；主角換臉 S0）。
3. **跨鏡同角色比對（不只切點）**：把同一角色在**所有鏡頭**的最清晰正臉幀抽出做並排拼圖（如 `characterLock_<Cxx>.jpg`），逐對核對相鄰同角色鏡頭（例如 A3→A6→A9→A11→A14…）與所有特寫；**不得只看單鏡聯繫表、不得只看切點邊界圖**。連續鏡頭內突然變臉或跨鏡臉型／劉海／眼距明顯改變 → **直接 FAIL（S1，主角臉變另一人 S0）**，不得以「正常過渡」「觀感連貫」「S3 輕微」放行。
4. **重抽後複審**：角色臉 FAIL 的鏡依 T-007 單鏡重抽，prompt 必須保有與其他已通過鏡逐字相同的角色鎖段與 `Cxx_FACE.PNG`；重抽後先與相鄰已通過同角色鏡並排比對臉，再重跑本閘門；不一致不得進母版。
5. **寫入審計檔**：`auditFindings.json` 必須有 `characterLockAudit: { status, referenceFaces, shots: [{ code, characterId, faceRef, consistency, notes }] }`；任何 FAIL 的 `issues` 必須列 S0／S1「角色鎖失效／跨鏡換臉」，寫明鏡號、幀號、與哪張參考／哪一鏡不同、修法。報告 5.18 節引用該區塊。

### 步驟 3.8 — 跨鏡錨點矩陣（0–3 級 / L1–L4；必做，蒸餾自 5-其他/跨镜头一致性审计工具）

> 逐幀清單找「這一幀哪裡壞」；本閘門找「整組鏡頭是否仍屬於同一世界」。**先有獲批錨點，才可判合格／不合格**；沒有錨點只交差異清單，不得給 PASS。詳見 `references/crossShotConsistencyMatrix.md`。

1. **鎖定範圍與觀看條件**：全部鏡頭（含一采／二采／超分各自版本）、正確順序、鏡號、版本、來源；在**同一顯示變換、色彩空間、解析度／縮放、播放速度**下建立 contact sheet 與時間線，先排除代理壓縮、錯誤 LUT、縮放造成的假差異。寫入 `auditScope`。
2. **錨點表與允許變化**：`anchorTable` 列全局風格／色彩、每 scene 空間與光照（`anchorSet.json`＋`spaceMap`）、每角色（`characterLock`／`Cxx_FACE.PNG`）、道具／產品（`PRxx`／`inUseState`）、關鍵光照狀態；`allowedVariations` 列 T-002／T-003 的晝夜、情緒、場景切換、運動、平台裁切（需有依據）。**缺錨點 → `anchorGate: FAIL`，不得最終 PASS，先回 T-004／T-003／T-006 補。**
3. **八維矩陣 × 每鏡每格**：身份與狀態／空間與連續性／光照／色彩與調性／材質與細節／成像與風格／運動與時間／品牌文字（不適用寫 `N/A`，不可跳過）。每格寫證據註釋＋0–3 級，不以一條總評代替矩陣。寫入 `consistencyMatrixV2`（並保留既有 `consistencyMatrix` 的人物比例、服裝、手部、場景位置、道具、說話人、讀音等欄位）。
4. **0–3 級嚴重度**：`0 匹配`；`1 有意／可容忍差異`（有敘事／平台依據，記錄理由不修）；`2 可局部修復漂移`（局部後期／定向匹配，遺留需具名批准）；`3 身份／敘事／空間衝突`（換臉、角色漂移、軸線錯亂、道具消失／穿模、場景矛盾 → 不得交付，必須重建／重抽至清零）。與 S0–S3 對照並在 `issues[]` 互相引用。
5. **L1–L4 修復路由**：`L1 局部後期`（調色、遮罩、局部合成）／`L2 定向匹配`（參考幀遷移、分層 relight、接觸陰影、狀態資產替換）／`L3 約束重建`（回 T-004／T-003／T-006 修 prompt、anchor、spaceMap 後重抽）／`L4 敘事裁決`（具名導演／美術／品牌負責人裁決，不得演算法折中）。每個問題一個主路由、負責人、代價、複審條件，寫入 `repairRouting`。**可局部修的不得先整鏡重抽。**
6. **真人／AI 混合強制光照檢查**：主光方向、填充與光比、反彈光、遮擋與接觸陰影、環境反射、空氣層、景深關係、邊緣融合 8 項逐鏡核對；**同一 LUT 不等於光照匹配**；主體「貼上去」→ 重建光照／合成關係，不得加銳化顆粒蓋過。寫入 `hybridLightingCheck`（不適用時記 `N/A` 並說明）。
7. **同矩陣回歸審計**：修復後以相同錨點、相同觀看條件、相同矩陣重評（不得換標準）；3 級清零才可交付，2 級遺留需具名批准，1 級註明有意變化。寫入 `regressionAudit = { round, before, after, cleared3, remaining2, approvals, finalVerdict }`；`finalVerdict` 只用 `PASS`／`CONDITIONAL PASS`／`FAIL`，`CONDITIONAL PASS` 必須在 Gate 報告明列遺留項與批准人。
8. **輸出契約**：`auditScope`＋`anchorTable`＋`allowedVariations`＋`consistencyMatrixV2`＋`repairRouting`＋`hybridLightingCheck`＋`regressionAudit` 七項齊；缺一不算完成矩陣審計。矩陣拼圖存 `T-008/shots/_matrix/`，並在報告第 6 節與 Gate 報告摘要（3 級／2 級數量、遺留批准、finalVerdict）。

### 步驟 3.9 — 戲劇語意與場面調度硬閘門（SEMANTIC STAGING GATE；2026-12-25 用戶退回後新增，不可跳）

> **背景**：影院《滿功率充電器》v3.7 的 `continuityGate` 22/22 PASS、`audioGate` PASS、角色鎖 PASS，用戶仍一眼退回 5 類問題：① 開場觀眾鏡（A2/A4）整個戲院認不出男主 C02；② A7 起身後座位不是空的、身邊/身後被觀眾填滿；③ A12 73 幀太長，只應「起身走出排道＋小跑落樓梯」；④ A20 只有一排觀眾且面向鏡頭像「反向、不是面對銀幕」；⑤ 審計完全沒查語意與調度。**像素運動／響度／角色鎖全綠 ≠ 戲劇語意 PASS**：本閘門要求審計者把 T-002/T-003/T-005 的敘事要求逐條對回實際聯繫表與原幀，以下任一 FAIL 即該鏡 FAIL（不得以 S3／觀感可接受放行）：

1. **主角在鏡與景別可辨（LEAD VISIBILITY）**：凡分鏡／劇本要求 C01／C02 在鏡，首／中／尾幀都必須看到同一角色，可用正面或側面臉部＋指定服裝一眼辨認；中景及更近時主角臉部高度須 ≥ 畫面高度 1/10 且可與 `Cxx_FACE.PNG` 對照；開場與每次切回觀眾席的鏡頭，男主 C02 不得變成遠處細小白衣人／淹沒在群眾中；主角缺席、不可辨、只佔角落幾像素＝S1（主角被替換／消失 S0）。
2. **座位與道具狀態連續（SEAT / PROP STATE）**：角色起身／離開後，剛坐的座位必須清楚空著（椅背翻起／座墊可見、身旁與身後指定空位不被新觀眾佔據）；不得起身後原位仍坐人、憑空多出不存在的觀眾填滿空椅；對照前鏡座位排號、人物位置、手持物／桌面／螢幕內外產品狀態；空位不明顯或被遮到看不出＝S1，重抽 prompt 必須把「vacated seat clearly empty、no one sits there」寫成畫面主體之一（不能只寫在 soundscape）。
3. **鏡長與動作覆蓋（DURATION–ACTION FIT）**：鏡頭 frames 必須容納劇本指定的完整動作，且不得多出用戶／分鏡不需要的長走道巡遊、原地徘徊、重複張望。用戶要求「起身走出來＋小跑落樓梯」→ 鏡頭只保留這兩個節拍（前 1/3 起身出排、後 2/3 小跑落樓梯），超過／動作未完成／中途停下＝S1/S2；需改 frames 時必須同步重算 `shotQueue.json` items（frames/alignedSec/timelineStartFrame/EndFrame）、segments、manifest 及下游鏡時間軸，不可只改 prompt。審計記錄動作開始／完成幀與實際鏡長。
4. **觀眾／群演朝向與銀幕空間（SCREEN ORIENTATION LOCK）**：先判定此鏡的機位與銀幕方向，再逐幀核對：
   - **screen-side 回望鏡**（銀幕側拍觀眾）：銀幕在攝影機後方、觀眾面向鏡頭＝面向銀幕；不得有人背對銀幕。
   - **越肩／後排看銀幕鏡**：攝影機在觀眾後方，看到**多排**觀眾後腦／肩背，觀眾全部面向畫面上方的發光銀幕；座椅向銀幕遞降，銀幕不可失蹤或被頭遮住；禁止只拍單排正面觀眾卻宣稱他們在看背後銀幕、禁止觀眾反向面對鏡頭、禁止銀幕位在觀眾背後。
   - A19（wide 正面觀眾）接 A20（觀眾反應）不可同構圖重複造成 jump cut；A20 類反應鏡用後排越肩多排背影看銀幕，兼顧空間真實與明顯換景別。觀眾排數 <2 排、銀幕未入畫且腳本要求看銀幕、觀眾朝向錯＝S1。
5. **說話人與身份歸屬（SPEAKER / IDENTITY）**：逐句核對 T-005 `<d>` 與畫面開口者／聲線；畫外音時畫面人物閉嘴；C02 的台詞不得變成 C01／路人；男主臉與聲線必須對得上 `C02_FACE.PNG`；錯配＝S1。
6. **重抽回歸核對（RETake REGRESSION）**：任何單鏡重抽後除修復項外，必核對四件事（見經驗 `t7-t8-retake-regression-and-audit-asr-integrity`）：產品外形（有 PR01 時與正／側視參考並排）、場景錨點（與 `SC01_1.PNG`／`SC02_WIDE.PNG` 並排）、上位鏡銜接（動作／視線／位置承接）、台詞讀音（ASR 相似度 ≥0.70；無 `transcript.json` 即 dialogueReview FAIL）。只驗「這次修的那一點」＝審計失效。
7. **輸出契約**：每鏡 `auditFindings.json` 必須有 `semanticStagingAudit: { status, leadVisible, leadFaceHeightPct, primaryFramesReviewed[], seatPropState, durationActionFit, screenOrientation, audienceRows, speakerMatch, faceJumpFrames[], notes }`；任何 FAIL 必須在 `issues[]` 開 S1/S0 並寫明幀號／證據路徑／修法（回 T-006 prompt 並重抽）。報告第 5.19 節列出逐鏡 6 項結論與 PASS/FAIL；未填此區塊不得簽最終 PASS。

### 步驟 3.10 — 場景鎖＋人物站位鎖＋銀幕內容鎖硬閘門（SCENE / BLOCKING / SCREEN CONTENT LOCK GATE；2026-12-25 用戶退回後新增，不可跳）

> **背景**：影院《滿功率充電器》v3.8 一采母版經 22/22 審計 PASS 後，用戶仍指出：A20 33 秒銀幕出現白西裝女主持而不是女主 C01；A7 11 秒全場觀眾消失；男主座位一時像最前排、一時在最側邊，左右鄰座一時空一時有人、一時換人；不同鏡的走道左右方向相反。根因：審計只查單鏡「有沒有觀眾／朝向對不對」，沒有跨鏡核對**同一場景鎖定圖、同一座位、同一鄰座、同一觀眾密度、同一走道方向、同一銀幕內容**，也沒有把站位鎖參考圖放進 refs。**凡 T-006 manifest 該鏡有 `sceneLock` 或 `screenContentAuditRequired` 欄位，審計必須逐項核對並寫入 `auditFindings.json`，缺任一欄位即 FAIL（`auditIntegrityCheck.mjs` 已硬檢）**：

1. **站位鎖審計 `blockingAudit`（screen-side 觀眾席鏡 A2/A7/A10/A12 等）**：先讀 `T-006/telaAssets/SCENE_BLOCKING_LOCK.md` 與 `refs/SC03_BLOCKING.PNG`，逐幀對照片中主角座位與鄰座：
   - `seat`：C02 必須固定在四排七座、畫面中右、中排；前景底部要有前 1–3 排椅背／後腦勺；**主角像第一排、像最側邊、靠走道位、或換排換座＝S1**。
   - `leftNeighbour`／`rightNeighbour`：screen-left 鄰座＝約 30 歲深色及肩長髮、黑框眼鏡、米白色拉鍊連帽外套灰上衣女性；screen-right 鄰座＝約 30 歲短黑髮、黑框眼鏡、白色圓領 T 恤男性；兩人同排緊鄰、中間無插入其他人；衣著／性別／髮型任一漂移＝S1。
   - `neighbourSeatsOccupied` 必須 `true`：左右鄰座全程有人，不得一時空一時有人；只有 A7 允許 C02 自己剛坐的座位翻起留空（`vacatedSeatEmpty: true`），**其他座位必須仍有人**。
   - `crowdDensity`：後方多排滿座、與 `SC03_BLOCKING.PNG`／`C04.PNG` 同密度；全空、稀疏、只剩一排、觀眾中途消失＝S0/S1。
   - `aisleSide`：screen-side 鏡頭暖燈走道在畫面**左側**（house-right）；後排往銀幕看（rear view）在畫面**右側**；方向反了＝S1。
   - `framesReviewed` 至少列首、中、尾 2 張以上原幀路徑（相對 auditDir，檔案必須存在）、`notes` 寫明核對結果與幀號。
2. **銀幕內容審計 `screenContentAudit`（A20 等銀幕入畫鏡）**：以 `C01.PNG`／`C01_FACE.PNG`／`PR01.PNG` 為角色與產品基準（`SCREEN_C01_LOCK.PNG` 只作審計對照，**不得放入生成 refs**），逐張核對開頭／中段／結尾至少 3 張原幀的銀幕區域（必要時裁切放大）：
   - `screenContent`：銀幕只顯示青藍 bokeh 前 C01 拿 PR01 的近景特寫。
   - `presenterIdentity`：銀幕上的女主持必須與 `C01_FACE.PNG`／`C01.PNG` 同一張臉——年輕東亞女性、深色長髮過肩、前額稀疏捲曲碎劉海、奶油白針織圓領上衣；出現其他女主持、成熟女性、白西裝／套裝女主持、新聞主播、第二個人＝S0。
   - `productOnScreen`：PR01 清楚可辨（黑色亮面上段、深灰啞光下段、兩片扁平金屬插腳），不得換成其他產品或變形。
   - `noOtherHost`／`noOnScreenText`：不得有第二主持或任何螢幕文字、標題、字幕、促銷標語、QR code、Logo（用戶要求乾淨 C01＋PR01 畫面）。
   - `framesReviewed` 至少 3 張原幀（相對 auditDir，檔案存在）、`notes` 寫明幀號與觀察。
3. **跨鏡站位矩陣**：把 A2/A7/A10/A12（＋A4/A5/A19 對照）的座位、左鄰、右鄰、觀眾密度、走道方向排成矩陣；任兩鏡互相矛盾（例如 A2 左鄰連帽女、A12 左鄰變兩位眼鏡女）即 S1，不得只在單鏡內看「有觀眾」就 PASS。
4. **重抽後回歸**：修站位鎖／銀幕鎖後，除本項外仍須回歸角色臉（C01/C02 對 `Cxx_FACE.PNG`）、台詞與 ASR、口型、場景錨點、前後鏡接點；不得只驗「這次改的那一點」。若連續兩次重抽仍無法同時滿足站位鎖＋動作，先改 prompt／鎖定圖再抽，第 5 次同類失敗停下來回報用戶。
5. **輸出契約（cinema）**：`blockingAudit: { status, seat, leftNeighbour, rightNeighbour, neighbourSeatsOccupied, vacatedSeatEmpty, crowdDensity, aisleSide, framesReviewed[], notes }`；`screenContentAudit: { status, screenContent, presenterIdentity, productOnScreen, noOtherHost, noOnScreenText, framesReviewed[], notes }`。報告第 5.20 節列出逐鏡結論。

#### 3.10.6 — room profile（臥室 SC01 等「真實房間」場景；r8 2026-12-25 新增）

> **背景**：`alienScience60sV2` r7 母版，用戶指出同一個臥室出現兩個床頭櫃、兩盞壁燈、窗戶跑到床頭後牆、家具位置跨鏡漂移——「真實世界突然之間出現和發生漂移」。根因：T-006 只帶 16:9 空景 `SC01_1.PNG`，沒有站位鎖圖、沒有 `SCENE_BLOCKING_LOCK.md`、auditRequirements 沒有 `blockingLock`、`auditIntegrityCheck` 的 blockingAudit 只認 cinema 的 `SC03_BLOCKING`。所以 room profile 必須：

1. **先讀鎖檔**：`T-006/telaAssets/SCENE_BLOCKING_LOCK.md`（第 1 節幾何表、第 2 節站位鎖、第 6 節審計硬規則）＋ `refs/SC01_BLOCKING.PNG`（或 B 段 `refs/SC01_1_916.PNG`＋`refs/PR01_plugged_outward.png`）。**過肩（OTS）鏡例外（2026-12-25 r8.1c）**：`refs/SC01_BLOCKING_OTS.PNG` 是同房間站位鎖的 OTS 派生錨圖（由正確 OTS 構圖首幀落盤，家具幾何與 SC01_BLOCKING 相同；寬景鎖圖當 opening-frame 參考會誘導 Tela 先渲寬景再硬切，A2 三投皆因 F1–F10 寬景 F11 硬切 FAIL）：OTS 鏡 refs 可用 `SC01_BLOCKING_OTS.PNG` 取代 `SC01_BLOCKING.PNG`（auditIntegrityCheck 以 `sc01_blocking*` 前綴認可），但 blockingAudit 的 room 欄位、家具清點、站位核對全部照舊不得放寬。
1b. **場景資產新流程＋只 A／B 兩角位＋180° 對角（2026-12-27 r15 用戶定）**：先讀 `anchorSet.json` 嘅 `plan`（`SCxx_PLAN_TOPDOWN.png` 正交俯視施工圖，`whiteboxPreviz --clay` 同源導出）、`annot`（`SCxx_PLAN_annot.png`：CAM_A＝左上角/西北→東南、CAM_B＝右下角/東南→西北）、`clayA`／`clayB`（`SCxx_clay_CAM_A/B.png` 同源幾何真值）、`anchorA`／`anchorB`（`SCxx_CAM_A`／`SCxx_CAM_B` 寫實空景錨圖）同 `shots{code}`；逐鏡確認 refs 用嘅係自己機位嗰張錨圖（對照 shots）而且**一個 scene 只有 A／B 兩張入 refs**；施工圖／標注圖／clay 圖入 refs → FAIL；再用 A／B 兩張錨圖＋俯視圖並排做 180° 對角核對（窗左右對調、壁燈亮與位置、牆插在燈下、唯一床頭櫃貼床頭、桌面固定道具、門窗、人物站位朝向），結果寫入 `blockingAudit.diagonalCheck{verdict,items[],compareImage}`；任何一項對唔上＝S1 FAIL。
2. **逐項核對**（每鏡至少首／中／尾 ≥2 張原幀，逐格清點家具，不得只看一張）：
   - `geometry`：床在畫面左側（深木平板床頭板）、唯一木質床頭櫃在畫面右下（床右側）、唯一壁燈在床頭櫃正上方木飾板牆（畫面右上）、唯一白色牆插面板在壁燈正下方（A、B1–B8 空著；B9–B12 插 PR01）、唯一百葉窗在右牆最右後（畫面右緣）、左牆素灰、天花無吊燈、不鏡像。
   - `furniture`：`{ nightstands, lamps, sockets, windows }` 全部必須等於 1。看到背景一個＋前景／面前又多一個櫃、床頭上方多一盞燈、床頭板旁邊多一塊白板、床頭後牆多一扇窗 → 該項 >1 → S1 FAIL。
   - `c01Position`／`c02Position`：對照第 2 節站位鎖（A、B1–B8：C02 坐床沿右側＝櫃左側面朝鏡頭、C01 站櫃右側＝畫面右側面向左；B9–B11：C02 站櫃前面牆插、C01 左前景 OTS 肩背；B12：C01 站櫃左前 45° 面向鏡頭）。左右對調、C02 提前站起、C01 跑到床左＝S1。
   - `propStates`：櫃面拖板／舊白方糖／手機各只有一件，位置不變；不得兩個方糖、拖板上多一個插頭。
   - `crossShotConsistent`：與前一鏡、後一鏡對照（床頭櫃銀幕位置、壁燈位置、面板位置、人物站位），任一漂移＝S1。
   - `nightstandAtBedHead`／`bedFootClear`（2026-12-25 r8.1 用戶定「床頭櫃＝床頭旁」）：`nightstandAtBedHead:true` = 床頭櫃貼住床頭板（床頭端、壁燈正下方）＋床尾端空地（無第二櫃／無桌／無燈／無拖板）；`bedFootClear:true` = 每一張受檢幀床尾都無家具；兩項任何一項 false 或缺失＝S1（即使用戶只說「衣櫃不在床尾」都算漂移）。攝影機站位也必須在床頭端：prompt 若同時寫「camera at the foot of the bed」＋「cabinet closer to the camera than the bed」＝把床頭櫃搬去床尾，直接 S0 退回重抽。
   - `framesReviewed`≥2 張實檔（相對 auditDir，建議首／尾原幀，另附 `layout_vs_SC01_BLOCKING.png` 並排圖）、`notes` 寫明看到了什麼（含幀號）。
3. **輸出契約（room）**：`blockingAudit: { status:"PASS", geometry:"...", furniture:{nightstands:1,lamps:1,sockets:1,windows:1}, nightstandAtBedHead:true, bedFootClear:true, c01Position:"...", c02Position:"...", propStates:"...", crossShotConsistent:true, framesReviewed:[...], notes:"..." }`（cinema 欄位與 room 欄位可並存於同一 blockingAudit，但不得以 cinema 欄位代替 room 欄位）。
4. **插牆方向**（B9–B12）：同時看 `craftAudit.plugOrientation`（步驟 3.10 與第 10 條硬閘）：`prongFaceOnWall`／`portFaceOutward`／`cableFromOutwardFace` 三項必 true；並與 `PR01_plugged_outward.png` 並排對照（存 `evidence/product_vs_outward.png`）。
5. `auditIntegrityCheck.mjs` 已硬檢上述全部欄位（`blockingLock` 由 `auditRequirements.json` 每鏡 `blockingLock:true` 驅動，不需要 manifest `sceneLock`；B 段 manifest 未列亦可檢）。

### 步驟 3.11 — 口型硬閘（LIPSYNC GATE；2026-12-25 用戶退回 v3.9「男主說話沒有對口型／審計為何會通過」後新增，不可跳）

> **背景**：v3.9 A10 的 `auditFindings.json` 手寫「F25–F56 口型與語句節拍對齊」「F31–F42 同步」，但實際上字句節拍與嘴部開合不符、舊版還把 C01 畫外音和 C02 在鏡台詞混在同一鏡；舊審計只有手寫布爾，沒有真量測所以放行。**凡 manifest `lipSyncRequired:true` 的鏡，必須跑 `lipSyncGate.py` 真量測並在 `auditFindings.json` 寫 `lipSyncAudit`，兩者對不上即 FAIL**：
1. 執行（先完成 prepareAudit --asr，確保該鏡 `transcript.json` 有 segments）：
   ```powershell
   py -3 D:\Los-TELA-WebUI-Windows\skills\T-telaPipeline\scripts\lipSyncGate.py --folder "<分支目錄>" --stage first [--codes A9,A10]
   ```
   輸出 `T-008/lipSyncGate_<stage>.json`（每鏡 verdict／fails／metrics／videoSha256）。
2. 工具做什麼：上傳成片到 Tela `/api/face-mask` 取逐幀人臉框（0..1 正規化），用 ASR segments 定位語音段，在語音中段揀最大人臉作說話者並逐幀追蹤（不跳到其他觀眾臉）；量測 `faceCoverageDuringSpeech`（說話期間說話者臉在畫框內比例）、`mouthMotionMean`（嘴部 ROI 逐幀運動）、`eyeMotionMean`（眼部 ROI baseline）、`mouthEyeRatio`。**on-camera 說話者**：`faceCoverageDuringSpeech >= 0.95`、`mouthMotionMean >= 4.0`、`mouthEyeRatio >= 1.08` 全部成立才 PASS；off-camera（speaker 標畫外／旁白）只記錄 mode=off_camera，台詞仍由 ASR 帶調比對硬檢。舊 v3.9 A10 實測 ratio≈0.905 FAIL、舊 A9 螢幕女主 ratio≈1.25 PASS（門檻不得為放行而調鬆）。
3. `auditFindings.json` 必填 `lipSyncAudit: { status:"PASS", mode, faceCoverageDuringSpeech, mouthEyeRatio, framesReviewed:[至少 2 張嘴部放大原幀，檔案存在], notes:"寫明語音段起訖秒、說話者哪一幀開口／合唇、對應畫面幀號" }`；`auditIntegrityCheck.mjs` 會核對 `lipSyncGate` 該鏡 PASS、`videoSha256` 與當前成片一致、findings 數值與真量測一致（faceCoverage ±0.05、mouthEyeRatio ±0.12）、`framesReviewed` 實檔存在。
4. **審計者仍要逐幀看嘴部放大圖**：工具通過只是底線；若嘴形像在念別的字、嘴角抽動、牙齒糊、配音與嘴形明顯錯位，仍要開 S1 FAIL 並重抽，不得全靠 ratio 放行。

### 步驟 3.12 — 跨鏡動作狀態硬閘（ACTION STATE GATE；2026-12-25 用戶退回「男主起身後下兩個鏡頭又重新起身」後新增，不可跳）

> **背景**：A7 已完整起身，A10 與 A12 卻又從坐姿開始重新起身；單鏡看「有起身」好像合理，但跨鏡身體狀態矛盾。**凡 manifest 該鏡有 `actionState: {character, stateIn, stateOut, note}`，必須在 `auditFindings.json` 寫 `actionStateAudit`**：
1. 先讀 `T-006/telaAssets/telaAssetManifest.json` 的 actionState 鏈（例：A7 seated_row4→standing_row4；A10 standing_row4→standing_row4_stepping_left；A12 in_left_aisle_mid_stride→climbing_left_aisle_stairs_toward_exit），逐幀對照上一在鏡鏡尾幀、本鏡首幀、中段、尾幀。
2. `auditFindings.json` 必填 `actionStateAudit: { status:"PASS", character:"C02", stateIn, stateOut, postureStart, postureEnd, continuityFromPrev:true, framesReviewed:[首/中/尾至少 2 張原幀，檔案存在], notes:"寫明 F1 姿勢、是否已在走道、有無重新坐下／起身，對照上一鏡尾幀" }`；`stateIn/stateOut` 必須逐字等於 manifest。
3. `auditIntegrityCheck.mjs` 會沿時間軸連成角色動作鏈：上一在鏡鏡 `stateOut` 屬 standing／moving 時，本鏡 `stateIn` 或 `postureStart` 若屬 seated／rising（坐姿／半坐／重新起身）→ 直接 FAIL（`跨鏡動作狀態斷裂`）；`continuityFromPrev` 非 true、缺 framesReviewed 實檔即 FAIL。A7→A10→A12 的例子：A10 F1 必須已直立、椅翻起空白、整鏡不再坐下或起身；A12 F1 必須已在左側走道、沒有座位在腳下，直接小跑上樓梯。
4. 重抽判斷：動作鏈斷裂不是「重抽同一 prompt 碰運氣」——先改 T-006 prompt 的 `STATE IN LOCK` 段與負面詞（`sitting`, `sitting down`, `pushing up from seat`, `standing up again`, `repeated stand-up` 等），同步 R-004 分鏡 `action`，再重抽；仍失敗回報用戶。


### 步驟 3.12.1 — F1 開場姿勢逐幀硬檢（2026-12-26 A10 r2 教訓，不可跳）

> **背景**：A10 r2 的 prompt 已寫「AT FRAME 1 ALREADY FULLY STANDING / NO sitting」，但站位鎖圖 SC03_BLOCKING.PNG 上 C02 是坐姿，Tela 仍把開場渲染成 C02 坐在四排七座（F1–F5 坐著、F6–F12 起身），之後才站立說話；只靠 prompt 的 STATE IN LOCK 不可靠。

1. **逐幀核對 F1–F8**：凡 `actionState.stateIn` 屬 standing／moving／aisle 的鏡，審計必須打開 F1–F8 原幀（不是只看中段聯繫表）：F1 或任何前段若主角仍坐於座位、或出現由坐到站的起身動作（推扶手、身體升起、椅背在身後降至腰位）＝**S1 FAIL**，`actionStateAudit.status` 必須記 `FAIL`、`postureStart` 寫明「F1 坐姿／重新起身」，`issues[]` 開 S1，不得以「之後已站起來」「台詞口型正確」放行。
2. **修法**：回 T-007 以站姿首幀硬錨 `shotQueue.mjs --stage first --code <鏡> --force --noChain --firstFrame <stand_anchor.png>` 重抽（錨圖取自已通過站立鏡原幀，不得由坐姿站位鎖圖裁切），prompt 加寫「SC03_BLOCKING 只作佈局，圖中 C02 坐姿不是姿勢參考」；負面詞保留 `C02 seated at start / C02 sitting / C02 rising from seat / repeated stand-up / seated-to-standing transition`。重抽後連同站位鎖、口型、ASR、角色臉一併回歸審計。

### 步驟 3.13 — 主角銀幕在鏡覆蓋＋畫外音批准硬閘（LEAD SCREEN COVERAGE GATE；2026-12-25 用戶退回「應有女主在屏幕的鏡頭」後新增，不可跳）

> **背景**：v3.9 A10 把 C01 金句「你就是較真精！」當成畫外音、與 C02 的「借過借過」塞在同一鏡，女主只在聲音裡、沒有銀幕鏡頭；`speaker` 欄寫成 `C01（畫外）→C02` 卻照樣 PASS。
1. **禁止混合說話人鏡**：`storyboard.speaker` 同時含畫外／旁白＋箭頭 `→`（如同一鏡 `C01（畫外）→C02`）→ S1 FAIL；畫外音台詞與在鏡主角台詞必須拆成獨立鏡；主角 C01 金句若要放在銀幕，必須有 C01 正面／四分之三在鏡的銀幕鏡（C01＋C01_FACE＋SC02 參考）。
2. **畫外音批准制**：分鏡 speaker 為 C01／C02 且標畫外／旁白時，manifest 必須明寫 `voiceOverApproved:true`（例：A2 女主畫外喊人、A7 女主畫外調侃、A8 男主畫外自嘲）；未經批准 → FAIL，要先回 R-004／T-006 拆鏡重抽，不得在 findings 只手寫「已覆蓋」。　**同鏡在鏡＋畫外雙句（v3.14 A10）**：另須 `lipSyncSegments`（storyboard 與 manifest 同步）＋lipSyncGate `mode=mixed`＋`offCameraLineVerified:true`，只量在鏡句口型；詳見第 16 條。
3. **C01 在鏡台詞鏡 refs 檢**：speaker 是 C01 且在鏡（非畫外）→ manifest refs 必須同時含 `C01.PNG`、`C01_FACE.PNG`、`SC02*.PNG`，否則 FAIL。
4. 以上三項由 `auditIntegrityCheck.mjs` 直接讀 `R-004/storyboard_v3.json`＋manifest 硬檢，不需另填 findings 區塊；惟審計報告要逐句列出「台詞→說話人→畫面哪一鏡／哪一幀開口→是否在鏡」，畫外音那句要寫明批准理由。

### 步驟 3.14 — 鏡頭連貫性＋動作／敘事邏輯硬閘（LOGIC-CONTINUITY GATE；2026-12-29 用戶退回「台詞一直重複、鏡頭轉接和動作唔合邏輯、H3 提示詞台詞要入括號」後新增，不可跳）

> **背景（漁兵衛三文魚廣告一采）**：A1/A2/A3 連續三次講「硬都硬唔返」、A14/A15 重複「準備內固定」、A25/A26 重複「仲爭最後一步」；A13 魚似橡膠被拉長彈回、A16 三文魚被豎起、A24 男主任面貼魚肉似啃魚、A25 只冰蘿蔔絲而 A26 突然出現厚切魚片、A29 魚肉出現金屬異物、A30 硬切招牌。舊 T-008 只逐鏡看臉／場景／口型，每鏡單看都「合理」所以全部 PASS，冇人沿時間軸查「上一鏡講完，下一鏡仲講同一句？」「呢個動作嘅因果／道具狀態接得上嗎？」「H3 prompt 有冇逐句 `(Sx)` 說話人括號＋`<d>` 台詞？」。**由本輪起，T-008 逐鏡審計必須同時審「鏡頭連貫性」和「動作／敘事邏輯」，缺一即該鏡 FAIL，不得只在 summary 寫「自然承接」。**

1. **H3 提示詞台詞格式（先審 prompt，再審成片）**：逐鏡讀 `R-005/telaAssets/prompts/<code>.txt`，每句對白只能是 `<Subject N> (Sx) says: <d>[Cantonese] …</d>` 或 `says in an off-screen voiceover:`，`<d>` 前必須有緊貼的說話人括號 `(S1)/(S2)/(S3)`（不是語氣形容詞塞入括號）；C01 男主任＝S1、C02 女助理＝S2、片尾招牌畫外＝S3；同一角色跨鏡不得轉 speaker ID。C02 女聲必須在 voice assignment 及每次 C02 台詞前寫明 `sweet, soft, warm young female voice, gentle and rounded, never sharp, shrill or piercing`，不得只寫「女聲」或「興奮」。格式不符即 FAIL 並回 R-005 改 prompt 重抽。
2. **台詞重複／說話人／語意（對 ASR＋R-003/R-004/R-002）**：逐鏡把計劃台詞、R-004 `dialogue`、R-002 `dialogueMap`、Qwen 粵語 ASR 四者並排；① 同一句／同一短語（≥4 字）不得在前後相鄰鏡或同一鏡重複（刻意首尾呼應需在 R-004 註明，否則 S1 FAIL）；② 上一鏡已講完的句子，下一鏡不得再講或加尾巴；③ 說話人必須與畫面開口人物一致，畫外音須有 `speakerName`／表演註記支持；④ 對白與畫面動作、道具、因果一致；⑤ 每鏡 ASR 字數不得超過計劃 1.35 倍或出現連續重複。任何一項 FAIL 即寫入 `issues` S1，先改 R-002／R-003／R-004／R-005 再重抽受影響鏡。
3. **鏡頭轉接連貫性（沿時間軸逐對邊界＋鏡內）**：每鏡核 `cutFromPrev`／`cutToNext`：① 前鏡尾動作→本鏡首動作有因果承接（例如 A1 推床走來→A2 俯身按住魚→A3 主任上前接手）；② 同一場景軸線／人物左右／視線方向不跳；③ 道具與食材狀態承接：A13 魚身全程平直剛性只輕拉 2–3cm 不拉伸、A16 魚平躺不豎起、A24 臉距魚一掌閉唇用鼻聞不貼近不啃、A25→A26 紫蘇葉墊底→放上厚切橙紅三文魚刺身（A25 不可只餘碎冰蘿蔔絲）、A27 蘿蔔絲鋪上、A28 檸檬片、A29 滴檸檬汁（乾淨去皮去骨無魚皮／骨／金屬異物）、A30 由成品特寫單鏡連續拉遠＋右移帶出招牌（`continuityGate` cutFrames 必須空，不得硬切／溶接）。④ 白模本身是否已誤導：若成片動作出錯，必回查 `R-004/whitebox/previz.json` 及 `whiteboxAudit.json`，分清「白模錯」還是「prompt 錯」；白模要改時同輪重渲 clips／重拼 whitebox_master／更新 audit 與 coverage。
4. **動作／敘事邏輯**：逐鏡寫 `stateIn`→`stateOut`，沿時間軸驗證：角色姿勢、位置、手持物、魚／食材／器械狀態不可無故重置或跳變；物理合理（魚肉不似橡膠、不漂浮、不穿模、器械接觸點合理、手勢指向符合物件）；醫療戲仿嘅荒謬點只限「把三文魚當病人」的前提，手法本身要合乎現實因果（照 X 光→剪刀鉗開背→夾子夾異物→牽引→內固定竹籤→紫蘇葉外敷碎冰加壓→急凍→切片→蘿蔔絲「消毒」→檸檬汁「滴注」→門店招牌）。「只為好笑而角色做無動機動作」「上鏡做完下鏡重新做」「物件突然出現／消失」一律 S1 FAIL。
5. **逐鏡必填 `auditFindings.json.logicContinuityAudit`**（人手按實際聯繫表／原幀填，不准模板灌 PASS）：

```json
{
  "status": "PASS",
  "engine": "T-008 logic-continuity gate v1",
  "dialogue": {
    "planned": "劇本台詞（無對白寫 \"\"）",
    "asr": "Qwen 粵語 ASR 原文（無對白寫 \"\"）",
    "speaker": "C02/(S2)",
    "expectedSpeaker": "C02/(S2)",
    "speakerMatch": true,
    "repetitionFree": true,
    "femaleVoiceSweet": true,
    "notes": "台詞與前後鏡不重複、女聲甜美圓潤唔尖的證據"
  },
  "camera": {
    "cutFromPrev": "承接上一鏡的內容",
    "cutToNext": "交給下一鏡的內容",
    "axisMatch": true,
    "noJumpOrBleed": true,
    "logicOk": true,
    "notes": "鏡頭運動／景別／視線／道具狀態承接證據＋幀號"
  },
  "action": {
    "stateIn": "...",
    "stateOut": "...",
    "stateChainOk": true,
    "physicalPlausibility": true,
    "propContinuity": true,
    "causeEffectOk": true,
    "notes": "動作因果、物理、道具／食材連續性的證據（含幀號）"
  },
  "evidenceFrames": ["frames/shot01/f_000001.jpg", "frames/shot01/f_000054.jpg"],
  "issues": []
}
```

6. **全片匯總 `T-008/logicContinuity_<stage>.json`**：由各鏡人手 findings 匯總，必含 `overall`（PASS／FAIL）、`shots[]`（`code`、`verdict`、`videoSha256`、`summary`、`issues`）、`dialogueMatrix[]`（每句計劃 vs ASR vs 說話人 vs 是否重複）、`continuityChain[]`（A1→A2→…→A30 的 stateOut→stateIn 與 cut 類型）、`fails[]`。`auditIntegrityCheck.mjs` 見到此檔即硬檢：每鏡 `logicContinuityAudit.status=PASS`、各項 boolean 全 true、`evidenceFrames≥2` 實檔存在、summary 每鏡 PASS 且 `videoSha256` 對當前成片；缺／FAIL → 該鏡 FAIL、overall FAIL，gate 不得 PASS。
7. **Gate 報告**：Gate 1／二采交付報告必加「鏡頭連貫性＋動作邏輯」一節（H3 `(Sx)` 格式核對結果、逐鏡台詞矩陣（重複=0）、動作邏輯逐鏡 PASS、白模 vs prompt 根因註記），並同 `auditReport.html` 一併交付。

### 步驟 3.15 — 殘影優先判定硬閘（RESIDUAL-GHOST FIRST GATE；2026-12-31 用戶定，武戲／打鬥戲必做，不可跳）

> **背景（2026-12-31 用戶定）**：「T-008 中的設計，特別是打鬥戲，很多時候都因為殘影而 FAIL，所以需要先着重檢查，如果是殘影需要使用殘影修復功能進行修復。」武戲（`scene=action`）的快動作（揮棍／刀劍／拳腳／奔跑／甩鏡 whip pan）最常出現**時序殘影（ghosting）**；殘影係 T-008 內建可修復項，一判到就應該用**殘影修復**（`temporalRepair.mjs`／`shotQueue --temporal`），唔好當普通 FAIL 去改上游＋普通重抽。

**A. 每一鏡判 FAIL 之前，先做「殘影優先判定」（先於其他 FAIL 分類）**：
1. 對每鏡（尤其武戲／動作鏡）**逐幀看原幀 `frames/shotXX/f_XXXXXX.jpg`（唔可以只睇 sheet 縮圖）**，覆蓋快速動作段：兵器接觸前後 ±4 幀、揮動／身體快速位移／甩鏡的全部幀。
2. **殘影（residual ghost）定義**：相鄰幀或同一幀出現主體或兵器的**半透明重影、多輪廓、拖尾、鬼影、拉絲（smear）**——例：一根棍同時出現兩個位置、手／腳多咗半透明副本、臉／身體邊緣殘留前一姿態。判定句：**係唔係「快速運鏡／快速動作」造成嘅時序殘影（ghost／拖影／鬼影／動作過快變形）？**
3. **唔算殘影（唔可入 temporalRepair）**：
   - 正常快門 motion blur（連續、方向一致、無另一個可辨輪廓）；
   - **錨點 bleed**（首幀＝上一鏡尾幀／尾幀＝下一鏡首幀，headBleed／tailBleed）＝接鏡／chain 問題 → 返 Step 3 普通重抽（批次 `chain:false`），唔係時序殘影；
   - **VFX 特效鏡（爆炸／煙塵／粉塵／粒子／火光／碎片／CG）** → 即使睇落似殘影都唔准入 temporalRepair（`detectVfxPrompt` 守衛），改普通一采單鏡重抽（不帶 `--temporal`）；
   - 其他結構性問題（身份漂移、場景漂移、動作／台詞錯、道具缺失／變形…）→ 上游修正＋普通重抽。

**B. FAIL 分流（repairRoute）**：

| FAIL 主因 | repairRoute | 動作 |
| --- | --- | --- |
| 殘影（非 VFX 鏡） | `temporalRepair` | **優先**走殘影修復：`node T-telaPipeline/scripts/temporalRepair.mjs --folder "<branch>" --codes <code> --reason "殘影/拖影/動作過快變形"`（預設 `auto_adaptive_4x`；自動 A/V 分離保留原音軌、封存舊審計、重跑 `prepareAudit.py` 證據），修完必須複審該鏡 |
| 殘影＋其他問題並存 | 先 `temporalRepair` | 先修殘影→複審；其他問題仍在 → 再按原流程上游修正＋普通重抽 |
| VFX 鏡殘影／其他結構性 FAIL | `normalRetake` | 按 Step 3 上游修正＋`shotQueue.mjs --stage first --code … --force --scene action`（非 VFX 鏡；武戲重抽要帶 `--scene action`） |

**C. 寫入 `auditFindings.json`**：每鏡必填 `residualGhostAudit`（人手按原幀填，不准灌 PASS）：

```json
{
  "status": "PASS | FAIL | N/A",
  "isVfxShot": false,
  "ghostFrames": [12, 13],
  "kind": "motionGhost | dragGhost | smear | afterimage",
  "cause": "快速揮棍時序殘影",
  "repairRoute": "temporalRepair | normalRetake | none"
}
```

FAIL 時 `issues` 必須有一條 `failureClass:"residualGhost"`（S1）＋`repairRoute:"temporalRepair"`（非 VFX 鏡）並註明幀號；`auditReport` 要寫「殘影優先判定」一節。

**D. 全片匯總** `T-008/residualGhostAudit_<stage>.json`：`{ overall, shots: [{ code, verdict, status, ghostFrames, repairRoute }] }`；凡 `repairRoute:"temporalRepair"` 的鏡未經 `temporalRepair.mjs` 修復＋複審 PASS，唔得 gate PASS。

### 步驟 4：逐項檢查（詳見 `references/auditChecklist.md`）

至少檢查以下大類，**每一類都要主動找問題**，不要只找明顯大錯：

1. **人臉崩潰專項（詳見 `references/faceCrashChecklist.md`）**：人臉崩潰／融化／換臉、五官漂移、眼睛／牙齒／耳朵異常、年齡或性別變化、表情僵硬、口型不同步、多人臉混淆、臉部消失或比例突變。先讀 `faceScanAnalysis.json` 的可疑幀（無臉段、軌跡中斷、大小突變、位置跳動、多臉幀），逐項回看對應人臉原圖確認；每個有臉鏡頭至少回看 3 張人臉原圖；**另必讀步驟 3.7 角色鎖閘門**：與 `Cxx_FACE.PNG` 及同角色其他鏡頭並排比對，`faceScanAnalysis` 沒跳動≠沒換臉；在 `auditFindings.json` 填 `faceCrashReview`（逐鏡檢查表＋PASS/FAIL）與 `characterLockAudit`（角色鎖配置＋跨鏡臉部一致性）。
2. **角色身份與服裝**：髮型、髮色、臉型、身形比例、膚色、服裝款式／顏色／花紋／配件、傷口或污漬狀態在不同鏡頭漂移。
3. **人物動作與解剖**：多手多指、斷肢、關節反折、肢體穿模、手腳與身體比例錯誤、動作不連貫、行走滑步、接觸錯誤。
4. **場景與環境**：同一場景的佈局、門窗、家具、背景建築、天氣、時間（晝夜）、光源方向、色溫、陰影、反射、地面材質在不同鏡頭不一致；場景不合理（例如通道突然消失、空間透視矛盾）。
5. **道具與產品**：道具／商品外形、顏色、Logo、文字、大小、位置、數量、握持手、使用方式、狀態（開封／破損／液面）跨鏡不一致；商品憑空出現／消失／變形／穿模；商品使用方式不符合現實或廣告邏輯。
6. **物理與空間規則**：重力、碰撞、遮擋、前後景關係、透視、比例、影子方向、反射、液體／火焰／煙霧／布料／頭髮運動不合理；物體漂浮、穿透、瞬間移動、門窗方向錯亂、人物空間位置跳變。
7. **跨鏡連續性**：軸線／180 度規則、視線方向、螢幕方向、動作承接、出入畫方向、位置承接、鏡頭切換是否跳軸；分鏡銜接是否突兀、上一鏡尾幀與下一鏡首幀是否斷裂。
8. **風格與質感**：寫實／動畫／CG 風格混用、材質塑料感、過度磨皮、油膩高光、顆粒／銳度／飽和度／對比度跳變、AI 感、邊緣融合、合成感。
9. **畫面技術瑕疵**：閃爍、抖動、鬼影、殘影、重影、撕裂、噪點突變、壓縮塊、局部馬賽克、解析度／畫幅異常、黑幀、白閃、定格過久、非預期凍結、字幕／UI 錯位。（**★ 武戲／打鬥戲先做步驟 3.15「殘影優先判定」：FAIL 主因係殘影＝先列 `repairRoute:"temporalRepair"` 走殘影修復，唔好當普通 FAIL 重抽**。**可修復項（自動單鏡修復，僅限快速運鏡／快速動作殘影）**：若判定某分鏡因**快速運鏡／快速動作**出現**殘影／拖影／鬼影**，或**動作過快導致的變形**，把該分鏡列入 `--codes` 直接自動執行 `node T-telaPipeline/scripts/temporalRepair.mjs --folder "<分支目錄>" --codes <code>[,<code>] --reason "殘影/拖影/動作過快變形"`（預設 `auto_adaptive_4x`；必要時 `--motion`／`--steps`）——此修復不需另等用戶確認，只對該分鏡做一采時域去拖影單鏡重抽（不重跑整片、不改其他鏡；TELA 0.5.26 已接入、預設關閉、僅審計檢出才用）；修復必須走 A/V 分離流程（剪出問題鏡→分離畫面／音軌並保留原音軌→只修畫面→修復畫面時長對齊原音軌→mux 合成，見下方「音軌鐵律」）；修復完成後 shotQueue 已自動封存舊審計並重跑 `prepareAudit.py` 證據，必須重跑本項複審 PASS，母版已存在時須重新 `shotConcat --stage first --segment all` 並重新發用戶確認。**⚠ VFX 特效鏡頭（爆炸／煙塵／粉塵／粒子／火光／碎片／CG）禁止走此修復**：時域去拖影修不了特效，強行修會把特效修壞（A9 實測：爆炸只剩 1 幀並回彈）；特效鏡頭的問題改普通一采單鏡重抽（不加 `--temporal`，先改提示詞／負面詞）或回報用戶；`temporalRepair.mjs`／`shotQueue --temporal` 已內建 `detectVfxPrompt` 守衛，命中即拒絕。）
10. **文字、Logo 與品牌**：畫面文字亂碼、錯字、缺字、字體不一致、Logo 變形／錯色／消失、產品包裝文字錯誤、字幕不同步、品牌元素跨鏡漂移、侵權或誤導性標示。
11. **廣告法與合規**：提示詞／文案／畫面文字／字幕／語音中是否出現「第一、唯一、絕對、頂級、極致、最佳、最、國家級、100%、根治、無副作用、純天然、零風險、完美、冠軍、領導者、遙遙領先、首選、獨家、NO.1」等絕對化或高風險用語；是否有虛假／無法驗證的功效、醫療、金融、比較、排名、價格承諾；是否涉及未成年人、敏感題材、品牌侵權。完整詞表與判斷規則見 `references/adComplianceTerms.md`。
12. **提示詞與敘事一致性**：實際畫面是否忠於分鏡提示詞與參考素材（角色、動作、道具、場景、鏡頭運動、音效描述）；是否漏掉關鍵動作、加入不存在的角色／物品、分鏡順序或時長錯亂。
13. **音訊與節奏（如可取得）**：若有音軌或 ASR，檢查對白與口型、字幕、畫面動作是否同步；音樂／音效是否突然中斷、爆音、循環突兀；**未實際聽過或未取得轉寫時必須在報告中明確標示「未核對語音」**。
14. **廣告敘事與資訊層級**：前 3 秒鉤子、產品露出時機、品牌／產品名辨識度、賣點是否清楚、是否有誤導性前後對比、結尾 CTA 是否合理（依廣告需求檢查）。
15. **真人質感專項**（依 `references/realPersonVfxChecklist.md`）：皮膚、眼睛、頭髮、手與肢體、服裝、光影一致、鏡頭景深、環境交互、身份一致、整體攝影感，10 項各 0–2 分共 20 分；臉不能比環境亮、冷環境暖膚色錨點、抓拍感、環境痕跡、發色層次、極簡妝、光源統一、虛構光有照明與反射。
16. **表演專項**：目標／障礙／賭注／策略／節拍／潛台詞、傾聽與反應、手上動作、空間距離、地位、眼部動態、語音；20 種情緒肌肉→視覺對照、真笑／假笑、隱忍、厭惡鼻部、悲傷八字眉、情緒轉換肌肉對抗、呼吸控制；以 0–5 表演量表評分，排查 15 種糟糕表演（強行指示、等待台詞、單一策略、手勢圖解、死魚眼、特寫過載等）。
17. **台詞合理性專項（詳見 `references/dialogueReasonablenessChecklist.md`）**：檢查重複（同一短語跨句重複 ≥2 次、同句重複詞、語意重複）、前後矛盾、與畫面／道具不符、資訊冗餘、語速與時長是否合理、口語自然度。先讀 `dialogueReviewAnalysis.json` 的重複短語與同句重複清單，再逐句判斷是否為刻意首尾呼應；重複台詞（例如「三層隔熱」被反覆說了 3 次）必須列為問題並提出修正後台詞。在 `auditFindings.json` 填 `dialogueReview`（逐條問題＋PASS/FAIL）。
17. **專項檢查（17b–17z，逐項必查；完整細則見 `references/auditChecklist.md` 第 7 節）**：

- **17b 特效與打鬥（VFX 因果鏈、打鬥五問、衝擊幀六口徑）**
- **17c 一鏡一主體、同鏡重複人物與參考圖一致性**
- **17d 人物身高與比例鎖**
- **17e 微觀穿越與尺度轉換連續性**
- **17f 特效語義正確性（發熱≠著火）**
- **17g 台詞說話人歸屬（Speaker Attribution）**
- **17h 電器／充電器使用物理正確性（插腳三步）**
- **17i 非人角色（外星人）真人感**
- **17j 電影感八要素（鏡頭理由）**
- **17k 場景位置與家具道具鎖**
- **17l 手部與局部特寫角色歸屬**
- **17m 微觀世界表現方式（POV／放大，不縮小角色）**
- **17n 專有名詞／縮寫讀音**
- **17o 參考圖類型與場景錨定正確性（微縮模型不得單獨作場景錨定）**
- **17p 產品使用狀態與錨點（放大核對見步驟 3.5）**
- **17q 轉場連續性／跳幀（scene score 峰值 > 0.08 抽原幀）**
- **17r 專有名詞讀音判定（跨輪同一錯聽＝讀音不清）**
- **17s 場景佈局與站位（切鏡第一幀看原圖）**
- **17t 台詞完整性（缺字／重複／錯序）**
- **17u 口型／畫外音歸屬（出鏡有口型、VO 全程閉口）**
- **17v 構圖：前景肩影占比（≤1/4）與胸口以下特寫**
- **17w 爆炸時序（完整說完台詞→閉口→自然延續的停半拍→才爆炸；粉霧不得早於台詞結束；ASR 實測 speech_end + 0.04s；禁止對任何台詞（含畫外音）後期 atempo／剪接／移位改速；**禁止 pause-hold 定格補停頓**（2026-12-24 用戶退回：定格＝爆炸卡住 FAIL），停頓必須由原生連續動作出來）**
- **17x 爆炸消失完整性（尾幀被炸角色臉／髮／衣／身體／腿鞋／圍裙／剪影全部不可見，不得只罩頭或只遮半邊）**
- **17y 爆炸音效與延續鏡（起始格大聲厚實 BOOM；延續鏡首幀即濃煙、無乾淨重置／無被炸角色重現；近靜音判 FAIL）**
- **17z 路人主體鏡零參考圖（B1/B2 型：shotQueue refs=[]、chain=false、prompt 無四圖池、專屬 negative、路人逐人描述、不得像 C01／C12）**
- **17aa 角色鎖與跨鏡臉部一致性（步驟 3.7）：每鏡 prompt 有逐字角色鎖段、refs 有 Cxx＋Cxx_FACE；每鏡對 Cxx_FACE.PNG 核對 7 項；同角色跨鏡臉部並排比對，臉一變即 FAIL（S1，主角換臉 S0），不得以 faceScan 無跳動或 S3 放行**
- **17af 戲劇語意與場面調度（步驟 3.9；2026-12-25 新增）：主角在鏡可辨（開場觀眾鏡不能變萬人大遠景）、起身／離開後原位空椅清楚可見、鏡長只覆蓋指定動作（起身出排＋小跑落樓梯，不得拖長巡遊）、觀眾席／銀幕朝向空間正確（screen-side 面向鏡頭 vs 越肩多排背影面向畫面上方銀幕，禁止單排正面觀眾假裝看背後銀幕）、說話人歸屬、重抽四項回歸（產品／場景錨點／前後鏡／ASR 讀音）；每鏡必填 `semanticStagingAudit`，gate 全綠但此項 FAIL 即該鏡 FAIL。**
- **17ag 場景鎖／人物站位鎖／銀幕內容鎖（步驟 3.10；2026-12-25 新增）：screen-side 觀眾席鏡要對 `SC03_BLOCKING.PNG` 核對主角固定座位（四排七座中右、非首排非最側）、左右鄰座固定有人（米白連帽眼鏡女／白 T 眼鏡男）、後方滿座觀眾密度、暖燈走道在畫面左側；A7 起身後只准自己座位留空；A20 銀幕內容必須逐幀對 `C01.PNG`／`C01_FACE.PNG`／`PR01.PNG` 核對 C01＋PR01、無其他主持、無文字（`SCREEN_C01_LOCK.PNG` 只作審計對照，不得放入生成 refs）；manifest 有 `sceneLock`／`screenContentAuditRequired` 的鏡頭必須填 `blockingAudit`／`screenContentAudit`，缺一即 FAIL。**
- **17ab 音畫口型同步（Lip-Sync，必查；2026-12-24 音畫錯位退回後新增）：有出鏡說話人的鏡頭必須用原生台詞音軌與口型逐幀對位（嘴唇開合／語音包絡 ±0.08s，最後一字收音時嘴已閉合、停頓期間嘴不動）；凡用 atempo／剪接／平移重組過台詞音軌（含畫外音）即自動 FAIL（S1）並重抽；ASR 通過不等於口型同步，未逐幀看嘴型就簽 PASS＝審計失效；A9/A11/A12/A13 等 pause-hold 只可定格畫面補停頓，台詞音軌必須原生 passthrough 並記錄 postProcessedDialogueAudio=false**
- **17ac 爆炸起爆中心（Center-of-Body Origin，必查；2026-12-24 用戶定）：起爆前 1–2 幀與起爆後 1–3 幀原圖必須看到首個亮核／粉霧核心位於被炸角色胸／軀幹正中央（身體中線），由內而外向四周對稱擴散；從畫面側邊／邊緣先出現、桌側、車側、只有背後或肩背起爆即 FAIL（S1）重抽；不得以「後期切全屏粉霧」當成合規。**禁止任何後期覆蓋／溶接／定格補丁**（3 幀整幅溶接、靜態濃煙微推、pause-hold、徑向雲遮罩均已被用戶否決＝爆炸卡住／跳幀 FAIL）；起爆中心不合格必須改 prompt 重抽，起爆 0–2 幀不得覆蓋或重畫亮核。prompt 與 negative 必含 center 條款**
- **17ae 音頻硬閘 audioGate（2026-12-24 用戶退回後新增）：每鏡必跑 `scripts/audioGate.py`，PASS 條件：無削波（|x|≥0.97 為 0 sample）、峰值 ≤ -0.5 dBFS、對白 p90 RMS ≥ -18 dB、中位 RMS ≥ -35 dB、近靜音（峰值<-15dB）FAIL、>6kHz 能量佔比 ≤20%（雜聲／嘶聲 FAIL）；全片 `audioGate_<stage>.json` 必須 PASS 才可合成母版。**
- **17ad 母版 A/V 時長同步硬閘（整片層，必查；2026-12-24 全片音畫錯位真因）：交付／approve／發布前必 `ffprobe` 母版 video 與 audio stream duration：`|audio−video|≤0.05s`、`audio=Σframes/24±0.08s`；差 >0.1s 即 FAIL（S1），即使逐鏡審計全 PASS 也不得放行。必須整片開頭／中段／結尾各抽至少一段台詞核對口型與聲音（或整片 ASR 對時間軸），不可只驗單鏡；`masters/<name>.json` 必須有 `outputVideoDurationSec`／`outputAudioDurationSec`／`concatMode`。根因：`concat -c copy` 逐鏡累加 AAC padding（本專案 23 鏡漂移 18.485s：影片 72.792s／音軌 91.277s）；已修 shotConcat 必須逐鏡 atrim/apad 至 frames/24 再 concat filter 重編碼。多爆點鏡每爆點各一 BOOM；延續鏡 frame0 已爆即 frame0 起不得見人物。**

- 每項違反的嚴重度（S0–S3）與回饋路由見 `references/auditChecklist.md` 第 7 節；一采就要查，唔好只查二采／超分。

18. **音效／環境音／對白專項**（由 T-009 移入，詳見 `references/audioChecklist.md`）：
    - 技術量測：Integrated LUFS（目標約 -14）、True Peak（≤ -1 dBTP）、LRA、RMS、Peak、Clipping、聲道平衡、靜音段、突然音量跳變、音訊起點是否對齊。
    - L1 對白：清楚可懂、與口型／字幕同步、逐字符合腳本、角色聲線一致、多人可區分、有無廣告法絕對化用語；未回聽且 ASR 未完成時明確標示「語音內容未核實」。
    - L2 動作音效：插入、線材、手機震動、腳步、門、衣物、碰撞、道具接觸等是否在接觸點附近（誤差 ≤2 幀／約 80ms），有無缺失或罐頭音效。
    - L3 環境音：室內底噪、風雨、鳥、街聲、人群、電器嗡鳴是否匹配場景；同場景切鏡連續；空間混響合理。
    - L4 配樂／混音：是否搶對白、蓋動作聲、全程鋪滿、突然中斷；對白段 ducking 6–10 dB；聲橋／J-L cut／先靜後說／衝擊後抽空。
    - 四維配音：場景、人物狀態、發聲方式、台詞的因果鏈；有無播音腔、朗誦腔、機械音、過度情緒。
    - 動作節奏：蓄力→加速→接觸／峰值→受體反應→收勢→制動→恢復；剪點與聲音卡點。

19. **跨鏡錨點矩陣（步驟 3.8；詳見 `references/crossShotConsistencyMatrix.md`）**：八維矩陣每格有證據與 0–3 級；3 級身份／敘事／空間衝突不得交付；2 級可 L1–L2 局部修，遺留需具名批准；1 級記錄有意變化；缺錨點不得 PASS；真人／AI 混合做 8 項光照檢查（同一 LUT ≠ 光照匹配）；修復後同矩陣回歸，`finalVerdict` 只用 PASS／CONDITIONAL PASS／FAIL。
20. **出片質檢修復判定（詳見 `references/modelQcRepair.md`）**：審計 FAIL 或決定重抽前，先按 Retake 五判 `keep / fix in post / edit one layer / re-roll / rewrite`；可局部修的不得先整鏡重抽；改 prompt 一次只改一個變量，同類失敗連續 2 次先診斷不盲抽。動作鏡必做三通道驗收（靜音觀看／只聽聲音／逐幀看關鍵接觸）＋鏡內完成層＋全段狀態層。提示詞修改依「最小修復＋修復優先順序」，並做污染檢查（只用當前來源、按語義簇、跨欄目歸屬、必要重錨例外、負面詞邊界）。如觸發密封冷審：最多兩輪、每輪新審閱者、不得新增劇情／角色／道具／台詞，`VERDICT: PASS | REPAIR`；無獨立審閱能力時如實標「內部審核」。
21. **鏡頭連貫性＋動作／敘事邏輯（步驟 3.14；2026-12-29 漁兵衛三文魚廣告退回後新增，必查）**：每鏡 `auditFindings.json` 必填 `logicContinuityAudit`（H3 `(Sx)`＋`<d>` 台詞格式、計劃 vs Qwen ASR、前後鏡不重複台詞、說話人正確、C02 女聲甜美唔尖、鏡頭／軸線／道具狀態承接、動作物理因果）；全片出 `T-008/logicContinuity_<stage>.json`；`auditIntegrityCheck.mjs` 見此檔即硬檢每鏡 PASS＋sha 對當前成片；有重複台詞、甩接、橡膠魚／豎魚／啃魚／異物／硬切、道具食材跳接、H3 漏 `(Sx)` 括號即 S1 FAIL 重抽，不得以「觀感自然」放行。

### 步驟 5：指定技能優化（只有使用者明確叫用技能才做；預設不做）

**預設規則（最重要）**：如果使用者沒有叫你使用技能，**Step 5 不進行任何優化**——不要自行依 `references/multiAngleReview.md` 跑 8 個視角，也不要生成 `multiAngleOptimizations` 的建議；在 `auditFindings.json` 寫 `"multiAngleOptimizations": []`，並可加 `"step5Optimization": { "skipped": true, "reason": "使用者未指定技能，不進行優化" }`。審計本身（步驟 1–4、問題清單、PASS/FAIL）照常完整執行，不受影響。

**只有當使用者明確指定時才做**：
- 使用者會在 Step 5 指定要用的技能（可能直接把子技能放在 Step 5／指定技能名稱／指定資料夾，例如 `T-telaPipeline（T-008）/step5/<skill>/`），並可能提供他自己創作的 **reference**（參考規範／範例／`references/` 文件／風格或品質基準）。
- 只使用**使用者指定的那個（些）技能**，依 **使用者創作的 reference** 對本次影片做該部分的優化；不要混入未指定的其他視角／技能，也不要自行擴大範圍。
- 先完整讀取指定技能與 reference，再逐幀對照；把每條優化寫入 `auditFindings.json` 的 `multiAngleOptimizations`（或指定技能要求的欄位），每條必須標明 `skillSource`（使用者指定的技能名）、`reference`（使用的用戶 reference 檔名／段落）、`perspective`、`priority`（P0/P1/P2）、鏡號、時間、`current`、`issue`、`optimization`、可選 `promptPatch`、`expectedGain`。沒有問題的項目也要如實寫已檢查或無優化；不要只寫「更有電影感」這類空泛建議。
- 若使用者只指定技能但尚未提供 reference：只套用該技能本身規則；若技能需要 reference 才能判斷，明確向使用者索取，不要自創 reference 冒充使用者的標準。
- 若使用者要求調整／更換 Step 5 技能或 reference：以最新指定為準重做 Step 5 該部分，不改動步驟 1–4 的審計證據與問題清單。

> `references/multiAngleReview.md` 只是可選參考；**未經使用者指定，不可自動啟用**。

### 步驟 6：輸出最終報告（Markdown + HTML）

1. 複製 `auditFindings.template.json` 為 `auditFindings.json` 並填入：
   - `verdict`、`summary`、`coverage`
   - `issues`（逐條問題；17c–17i 專項結果都要建立正式 `ISSUE-xxx`，category 使用固定名稱如「人物比例鎖」「同鏡重複人物」「微觀轉場」「特效語義」「說話人歸屬」「電器使用」「外星人參考圖」「外星人真人感」）
   - `adCompliance`（畫面文字／語音命中）
   - `auditScope`、`anchorTable`、`allowedVariations`（跨鏡錨點表；缺錨點 → `anchorGate: "FAIL"`，不得 PASS）
   - `consistencyMatrixV2`（鏡頭 × 八維，每格證據＋0–3 級）、`repairRouting`（L1–L4）、`hybridLightingCheck`（真人／AI 混合）、`regressionAudit`（同矩陣回歸，含 `finalVerdict`）
   - `consistencyMatrix`（跨鏡矩陣，含人物比例、說話人歸屬欄）
   - `realPersonVfx`（真人質感 20 分、外星人真人感 20 分 `nonHumanRealism`、表演 0–5、特效／打鬥 gates 含語義正確性與專項發現）
   - `faceCrashReview`（人臉崩潰、比例突變、同鏡重複人物）
   - `dialogueReview`（重複、矛盾、與畫面不符、說話人錯配、資訊冗餘、語速、口語）
   - `audioReview`（響度、對白同步、動作音效同步、環境音一致與音訊問題列表）
   - `retakeReview`（如本次有 FAIL／重抽：`decision` keep/fix in post/edit one layer/re-roll/rewrite、`singleVariable`、`diagnosis`、`channels` 靜音／只聽／逐幀、`protectedFacts`）
   - `multiAngleOptimizations`（**只有使用者明確指定 Step 5 技能時才填**；未指定技能一律 `[]`，並可加 `step5Optimization.skipped=true`）
   - `shotNotes`、`limitations`
2. 產生 TVC-skills 風格的互動 HTML 報告：
   ```bash
   node T-telaPipeline/scripts/renderAuditReport.mjs --auditDir "<auditDir>"
   ```
   輸出 `<auditDir>/auditReport.html`，包含：KPI 卡片、問題嚴重度／分類／鏡號／搜尋篩選、證據縮圖與燈箱放大、跨鏡矩陣、廣告合規表、多視角優化卡片（可複製提示詞修改片段）、逐鏡聯繫表畫廊、覆蓋率與限制、下載 JSON／列印 PDF。
3. 同時在 `<auditDir>/auditReport.md` 寫入完整 Markdown 報告（可另存 `issues.json`）。報告必須包含：

1. **基本資訊**：任務 ID／影片路徑、規格（解析度、fps、總幀數、時長）、分鏡數、審計時間。
2. **覆蓋率聲明**：已查看聯繫表 N/N 張、已查看影格 N/N 幀、是否回看原圖；若未完整覆蓋，必須如實寫「未完成」，不得宣稱 PASS。
3. **總覽**：問題總數、按嚴重度／類別統計、最終判定（`PASS`／`CONDITIONAL PASS`／`FAIL`）。
4. **問題清單**（核心）：每條問題必須有：
   - 問題 ID（如 `ISSUE-001`）
   - 嚴重度（`S0`／`S1`／`S2`／`S3`，定義見下）
   - **分鏡編號**（鏡 1、鏡 2…；若跨鏡請寫明兩個鏡號）
   - **時間範圍**（全局 `mm:ss.mmm–mm:ss.mmm`）與**幀範圍**（如 `F0120–F0138`；跨鏡標明各鏡局部幀號）
   - 問題類別（人臉崩潰／角色漂移／道具不一致／物理錯誤／風格不符／廣告用語／台詞重複或矛盾…）
   - **詳細描述**：看到什麼、在哪裡、如何錯、影響什麼（不要只寫「臉怪怪的」）
   - **證據**：聯繫表路徑＋格位置、對應原圖路徑
   - 可能原因（提示詞缺失／分鏡續接／參考不足／模型漂移／後期壓縮…）
   - 建議修復（重抽該鏡／局部重繪／後期遮罩／調色／補參考圖／改文案…）
5. **廣告法用語檢查表**：列出所有命中詞、來源（提示詞／畫面文字／語音）、分鏡與時間、等級、上下文、建議替換或刪除；若某來源未掃描（例如 OCR／ASR 未執行），明確寫明。
5.5 **人臉崩潰專項**：逐鏡檢查表（人臉數、身份一致、崩潰幀、備註）、findings、PASS/FAIL 結論；引用 `faceScanAnalysis.json` 的預掃描統計與人工回看原圖結果。
5.6 **台詞合理性專項**：列出重複短語／同句重複詞、問題台詞、問題類型（重複／矛盾／與畫面不符／說話人錯配／資訊冗餘／語速過快／口語不自然）與修正建議、PASS/FAIL 結論；引用 `dialogueReviewAnalysis.json`。
5.7 **人物比例鎖與同鏡重複人物專項**：逐鏡列出角色身高、頭身比、身高差、與道具比例、是否出現同角色分身／雙胞胎、與參考圖是否一致；PASS/FAIL 結論（17c／17d）。
5.8 **微觀穿越與轉場連續性專項**：進出微觀／場景轉換的角色去向、過渡動作、首尾幀承接；PASS/FAIL 結論（17e）。
5.9 **特效語義正確性專項**：逐個特效列出畫面現象、是否對應正確物理（發熱≠著火）、光源互動；PASS/FAIL 結論（17f）。
5.10 **台詞說話人歸屬專項**：逐句核對 T-002／T-003 `speaker` 與實際開口者、聲線、鏡頭主體；錯配清單與修正建議；PASS/FAIL 結論（17g）。
5.11 **電器／充電器使用物理專項**：產品與舊充電器的插腳入座、接口方向（插腳反方向）、線材兩端連接；PASS/FAIL 結論（17h）。
5.12 **外星人參考圖與真人感專項**：外星人外觀逐項對照參考圖、10 項 20 分真人感評分與常見 CG／塑膠感檢查；PASS/FAIL 結論（17c／17i）。
5.13 **場景位置與家具道具鎖專項**：逐鏡列出人物站位、道具所在家具、動作發生家具、家具是否合理落地（床不得掛牆）；錯位清單與修正建議；PASS/FAIL 結論（17k）。
5.14 **手部與局部特寫角色歸屬專項**：逐鏡列出特寫手部所屬角色、膚色／袖口是否一致、是否有外星人動作配人類膚色手；PASS/FAIL 結論（17l）。
5.15 **微觀世界表現方式專項**：逐鏡列出微觀段是 POV／微距放大還是縮小人物、主角是否保持正常比例、是否變形、是否出現自己與縮小版對話；PASS/FAIL 結論（17e／17m）。
5.16 **專有名詞讀音專項**：列出 3C／UL94-V0／PC/ABS／USB-C 等讀音核對結果（3C 必須讀「三C」）、是否經 ASR／回聽核實；PASS/FAIL 結論（17n）。
5.17 **參考圖類型正確性專項**：逐張列出 `refs/` 圖像類型（角色設定／場景 CAM_A／CAM_B 寫實空景錨圖／鳥瞰俯視施工圖／微縮模型圖／白模圖／標注圖／四宮格／產品圖）、是否誤把微縮模型當場景、對應成片受影響段落；PASS/FAIL 結論（17o）。
5.18 **角色鎖與跨鏡臉部一致性專項**：列出每鏡角色鎖配置（`Cxx`＋`Cxx_FACE.PNG`、H3 角色鎖段、T5-G18）、每鏡對 `Cxx_FACE.PNG` 的 7 項臉部核對、同角色跨鏡正臉拼圖比對、`characterLockAudit` 結論；PASS/FAIL 結論（17aa）。
6. **跨鏡一致性矩陣**：以鏡頭為列、身份／服裝／道具／場景／光線／色調／風格／空間／動作等為欄，標記 `OK`／`注意`／`問題 ISSUE-xxx`／`N/A`。另附**錨點表＋允許變化表＋鏡頭×八維證據矩陣（每格 0–3 級）＋L1–L4 修復路由＋真人／AI 混合光照檢查＋回歸結果**（`finalVerdict`）；3 級不得交付，2 級遺留需列具名批准；缺錨點須寫明 `anchorGate: FAIL` 與需補的上游檔案。
7. **逐幀覆蓋與限制**：列出每個鏡頭已查看的聯繫表與幀範圍；說明音訊／ASR／OCR 是否可用、未完成項目。
8. **修復優先順序**：先列 S0／S1，再列 S2／S3；標明哪些必須重抽、哪些可局部修。

嚴重度定義：

| 等級 | 定義 | 例子 |
| --- | --- | --- |
| `S0` 致命 | 不可交付：廣告法絕對化用語、品牌／產品錯誤、嚴重人臉崩潰、違法或安全事故 | 「唯一」「絕對」「第一」出現在畫面／語音／文案；產品 Logo 錯誤；人臉完全變另一人 |
| `S1` 嚴重 | 明顯破壞廣告可信度或跨鏡敘事 | 主角換臉／服裝漂移、同一場景明顯不同、道具消失或穿模、物理空間嚴重錯誤、風格突變 |
| `S2` 中等 | 局部可見瑕疵，需修但不一定整鏡重做 | 短暫多指／手部變形、輕微閃爍、局部背景扭曲、短暫表情不自然、字幕小錯 |
| `S3` 輕微 | 質感／構圖／節奏微調或建議 | 輕微顆粒不一致、構圖可優化、非關鍵道具細節 |

報告最後提供成片與報告連結：

```markdown
[HTML 審計報告](computer:///<auditDir>/auditReport.html)
[Markdown 審計報告](computer:///<auditDir>/auditReport.md)
```

### 步驟 6.5 — Projects 同步（必做）

報告（Markdown＋HTML）出齊後，立即同步 T-008 目錄到 `fisherlo1995/projects`：

```powershell
# cwd = D:\Los-TELA-WebUI-Windows
node skills\T-telaPipeline\scripts\projectsSync.mjs sync --path "<productSlug>/<videoSlug>/T-008" --message "T-008：<productSlug>/<videoSlug> 審計完成"
```

- 回傳要 `ok:true` 同 `pushed:true`（有 `commit` 短碼／`commitUrl`）；未同步成功不算完成，如實報告錯誤。
- 同步成功後先好向用戶提交審計報告並問步驟 7 是否修正。

## 步驟 7：審計回饋修正（T-002 → T-006）— 需使用者確認後才啟動

> **先報告、後詢問、再修正**：步驟 6 報告完成後，**必須先向使用者提交審計報告**（判定、S0/S1/S2/S3 統計、主要問題、`[HTML 審計報告](computer:///...)` 與 `[Markdown 審計報告](computer:///...)` 連結），然後**明確詢問**：「是否需要根據這份報告回饋修正上游 T-002～T-006，並重新執行 T-007？」。
> 在收到使用者明確同意之前，**不得**修改 T-002～T-006 任何檔案、不得建立 `feedbackPlan.md` 以外的修正、不得重跑 T-007；若使用者只要求報告，流程到步驟 6 即結束。

使用者同意後，依問題清單建立 `feedbackPlan.md`（模板見 `references/feedbackLoop.md` §7），把每條 issue 對應到應修正層級，從最上游開始改：**完整「問題類型 → 修正層級」對照表見 `references/feedbackLoop.md` §4**。重點：
- 台詞內容／時長節奏／S1 鉤子／廣告法／敘事結構 → **T-002**（依分類對應 `舊 T-002 外星人60秒模組`／`ancientCommerce`／`shortDramaCommerce`）
- 角色造型／服裝／場景布局／道具／產品外觀與比例鎖 → **T-004** → **T-003** → **T-005**；分鏡／鏡頭語言／跨鏡銜接 → **T-003**；H3 提示詞／反向詞／`<Picture N>` → **T-005**
- 場景位置錯位、手部歸屬、微觀縮小、讀音、場景參考圖類型、素材缺口 → 依 §4 對應列（T-004／T-003／T-005／T-006）
- 成片音訊響度／母帶、BGM、封面、發布包 → **T-009**（後期）或回寫 T-005 soundscape 後重跑 T-007

**修正模式（三選一，寫進 feedbackPlan）**：① 修改（文字級，直接改源檔→機檢→重渲）；② 修正（局部重生成＋合成，預設，流程見 §5.5）；③ 重新生成（劇本結構／時長／台詞大改，依序重跑 T-002→…→T-007）。

**重抽前先過 Retake 五判（`references/modelQcRepair.md`）**：逐 issue 標 `keep / fix in post / edit one layer / re-roll / rewrite`；可局部後期修或單層編輯的不得先整鏡重抽；`re-roll` 只限 prompt 合理但抽樣不理想；`rewrite` 必須指出 prompt 結構／容量／因果缺陷並只改缺陷與直接依賴。**一次只改一個變量**（一句 prompt／一個參考素材／一個 seed／一個分段策略），同類失敗連續 2 次先停抽診斷，不得盲抽；改完的 prompt 做污染檢查（當前來源、語義簇、跨欄目歸屬、必要重錨例外、負面詞邊界）。動作鏡重抽後按三通道驗收（靜音／只聽／逐幀關鍵接觸）＋鏡內完成層＋全段狀態層；如入口觸發密封冷審，最多兩輪、每輪新審閱者、不新增劇情／角色／道具／台詞，只收 `VERDICT: PASS | REPAIR`。

**硬規則**：修改前先備份到 `versions/round<N>-<時間>/`；必須落到源檔（不只改報告數字）；依序機檢（指令見 `references/feedbackLoop.md` §8）；上游改動必須往下游傳遞；每次回饋後建立 `firstPass-N`／`secondPass-N` 重新抽卡檔包（`prepareRegen.mjs`，T-007 用 `--promptFile`／`--negativePromptFile`）；所有產物在 `<repo>/<分支目錄>/T-00X`。

### 局部重生成與合成（逐鏡 Local Regen & Concat，預設修復路徑）

> 原則：只重抽有問題的那一顆分鏡該階段，其餘已通過鏡頭一幀不動；二采是精修、超分是放大，不另改 prompt；拼接 0 幀重疊、frame-exact（總幀數＝Σ各鏡 frames）。完整指令與說明見 `references/feedbackLoop.md` §5.5、§9。

1. **單鏡計畫**：`node T-telaPipeline/scripts/subShotPlan.mjs --branchDir "<分支目錄>" --codes A5,A9 --stage first`（或 `--at "11,36"`）→ `T-008/localRegen/subShotPlan.json`（含 `queueCommand`／`concatCommand`）。
2. **修上游受影響鏡**：改 `T-006/telaAssets/prompts/<code>.txt` 或 `T-008/localRegen/prompts/<code>.txt`（取較新）；二采／超分不改 prompt。
3. **排隊重抽（只重抽問題鏡）**：一采 `node T-telaPipeline/scripts/shotQueue.mjs --folder "<分支目錄>" --stage first --code A5 --force`（單鏡雙錨：上一鏡尾幀＋下一鏡首幀；成功後自動撤銷一采／二采確認，但只清該鏡自己的下游二采／超分，其他鏡二采／超分保留）；二采／超分 `--stage second|upscale --code A5,A9 --force`（只以該鏡已通過的上一階段分鏡檔為來源，不重跑上一階段；二采單鏡重抽只清該鏡超分，其他鏡超分保留；二采改動會被 `approvals.first` Gate 檢查，超分改動需 `approvals.second` 有效）。
4. **拼接**：`node T-telaPipeline/scripts/shotConcat.mjs --folder "<分支目錄>" --stage first|second|upscale --segment A|all`（`-c copy`，總幀數不符自動重編）。
5. **人臉**：可選用 `telaGenerate.mjs 人臉修復 --plan "<subShotPlan.json>"`（必須 `--plan` 只列有問題分鏡；每鏡嚴格 <60 秒＝<1440 幀，等於 60 秒也拒絕；整片／自動 `--faceFix` 已停用）；**但中遠景小臉、遮擋、快速動作、光線不足不預設使用——fullPowerCharger 教訓是 facefix 曾令男主臉型變形、不像 `C02`／`C02_FACE` 參考，最後取消全部修復並回退未修二采母版超分。使用前先單鏡小樣 A/B 對照角色與臉部錨圖；見臉型變形／五官位移／身份漂移／邊緣接縫即停用並回退原母版，不得覆寫已通過母版。** **FL2VA 已移除（禁止）**；連續 2–3 次單鏡重抽失敗 → 回 T-004／T-003／T-005 修提示詞與參考圖。
6. **複審**：`prepareAudit.py --video "<T-007/<code>[_suffix].mp4>" --folder "<分支目錄>" --projectDir "<分支目錄>" --output "<分支目錄>/T-008/shots/<code>[_suffix]"`；母版出爐後再跑最終審計。
7. **分階段 Gate（含人工確認）**：一采全片逐鏡 PASS → `shotConcat --stage first --segment all` → **發 `master_first.mp4` 給用戶確認** → 用戶明確說確定／通過後 `shotQueue.mjs --approve first --note "用戶確認…"` → 二采 `--stage second --auto`（整段一個 job）→ 二采全 PASS → `shotConcat --stage second --segment all` → **發 `master_second.mp4` 給用戶審批** → 用戶明確說通過後 `shotQueue.mjs --approve second --note "用戶確認…"` → 超分 `--stage upscale --auto`（整段一個 job）。未過審計或用戶確認 Gate 不得進下一階段；一采改動清空全片下游二采／超分並撤銷確認，二采改動清空全片超分並撤銷二采確認。

### 時域去拖影自動單鏡修復（T-008 第 9 項專用，不需另等用戶確認）

> 用戶明確要求（2026-12-24）：T-008 審計檢出殘影／拖影／鬼影或動作過快變形的分鏡，**自動進行單鏡時域去拖影修復**（功能拉滿）；此項屬 T-008 審計內建的單鏡修復，不動 T-002～T-006 上游、不改其他分鏡、不改 prompt，因此不需要先等步驟 7 的「是否修正上游」確認；但修復後必複審，且更新母版後仍須重新發用戶確認（人工 Gate 不變）。

- **★ 適用範圍鐵律（2026-12-25 用戶定，強制；`temporalAv.mjs` 的 `detectVfxPrompt` 已做守衛）**：本修復**只修「快速運鏡／快速動作」造成的時序殘影、拖影、鬼影**（whip pan／快速搖鏡／快動作拖尾／動作過快變形）。**爆炸、煙塵、粉塵、粒子、火光、碎片、CG 等 VFX 特效鏡頭禁止進入**：特效是逐幀生成的內容本身，時域去拖影修不了，強行修反而把特效修壞（A9 實測：爆炸只剩第 52 幀 1 幀、53 幀泛綠、54–56 幀人物完好復原）。**特效鏡頭出現殘影／拖尾＝特效建模問題，不屬本修復範圍** → 改走普通一采單鏡重抽（不加 `--temporal`，必要時先改提示詞／負面詞）或回報用戶；Step4 第 9 項判特效問題時**不得**把該鏡列進 `--codes`／`temporalRepairPlan.json`。守衛掃該鏡正向 `promptFile`：命中 VFX 詞（explosion／blast／dust cloud／powder cloud／particles／debris／flames／smoke／shockwave／爆炸／煙霧／粉塵／粒子／火花…）即 `exit 1` 拒絕（`--dryRun` 亦攔；`AUDIO LOCK` 音效模板句與 `no explosion／never smoke／無煙霧` 等否定說法不算；`negativePromptFile` 不參與判斷）。
- **指令（自動入口）**：`node T-telaPipeline/scripts/temporalRepair.mjs --folder "<分支目錄>" --codes A5[,A9] --reason "殘影/拖影/動作過快變形" [--motion auto_adaptive_4x] [--steps 2] [--dryRun]`
- **等價底層**：`node T-telaPipeline/scripts/shotQueue.mjs --folder "<分支目錄>" --stage first --code A5 --force --temporal auto_adaptive_4x`（只支援一采；`--temporal` 自動停用前後幀錨點，因引擎守衛禁止與 firstFrame／lastFrame、二采、超分、空間放大、canvas、facefix、RefMod 同用；二采／超分帶 `--temporal` 會直接拒絕）。
- **模組接線**：`telaGenerate.mjs 抽卡 --promptFile … --temporal <motion> [--temporalSteps 1|2] [--temporalModel <stem>]` 才在 WebUI `/api/jobs` 請求加 `temporalUpscaler: {model, motion, steps}`（模型由 `/api/models` 的 `temporalUpscalers` 解析，目錄 `D:\models\h3_temporal_models`）；不帶 `--temporal` 時請求完全不含時域欄位。
- **音軌鐵律（2026-12-25 用戶定，強制；`T-telaPipeline/scripts/temporalAv.mjs` 已接線）**：殘影修復**只修畫面、不動原音軌**，固定五步：
  1. 剪出有問題的鏡頭 → 快照 `T-007/temporal_src/<code>_<stamp>_src.mp4`；
  2. 分離畫面與音軌：原音軌 `-vn -map 0:a:0 -c:a copy` → `<code>_<stamp>_orig.m4a`（保留原音軌）；無聲畫面 `-an -map 0:v:0 -c:v copy` → `<code>_<stamp>_orig_video.mp4`；`targetFrames = round(原音軌秒數 × 24)`＝分鏡幀數 `item.frames`（差 ≤1 幀屬 AAC 顆粒度；差 >1 幀寫警告）；
  3. 只取殘影修復輸出的**畫面軌**（引擎生成／拉伸／截斷過的音軌一律丟棄；TELA 0.5.26 實測會膨脹時間軸後截前 N 幀＋音軌壓縮，畫面重複、音軌不可信）；
  4. 修復後畫面時長對齊原音軌（幀數 ≠ `targetFrames` → `setpts` 線性壓／拉 + `fps=24` 抽回剛好 `targetFrames` 幀；等長則 stream copy），校驗幀數＝分鏡幀數、音軌時長＝原音軌（誤差 ≤0.08s），否則拒絕交付；
  5. mux 合成（修復畫面＋原音軌，`-c:v copy -c:a copy -movflags +faststart`）→ `T-007/temporal_src/<code>_<stamp>_av.mp4` → 交付 `T-007/<code>.mp4` → 之後才 `shotConcat` 拼進整片母版。
  - 明細記在 `shotQueue.json` 的 `stages.first.repair.av` 與 `T-008/temporalRepairLog.json` 的 `av`（`audioFile`／`audioSec`／`framesBefore`／`framesAfter`／`conformMode`／`audioDurationAfterSec`）。
  - `temporalRepair.mjs` 只認新流程：修復後 `repair.av` 缺失（舊版整鏡時間軸膨脹截斷流程）一律判 `failed`，不得交付、不得拿去拼母版。
- **完成後**：`T-008/temporalRepairLog.json` 記錄每次修復（舊 jobId／新 jobId／motion／steps／審計目錄／`av` 音軌保留與時長對齊明細）；`shotQueue` 自動把舊版本入 history、封存舊 `auditFindings.json`（`auditFindings.superseded.vN.json`）、撤銷 approvals、清空下游二采／超分（全片 lineage）、重跑 `prepareAudit.py` 產生新審計證據。
- **複審與母版**：回到步驟 3 對該鏡逐幀複審（Step4 全部 1–17 項，特別是第 9 項）PASS；若母版已存在，重跑 `shotConcat.mjs --folder "<分支目錄>" --stage first --segment all` 重新合成 `master_first.mp4` 並重新發用戶確認，未經確認不得 `--approve first`、不得進入二采。
- **批次寫法**：在 `<分支目錄>/T-008/temporalRepairPlan.json` 放 `{ "shots": [{ "code": "A5", "reason": "殘影" }, { "code": "A9", "motion": "full_3x" }] }`，執行 `temporalRepair.mjs --folder "<分支目錄>" --plan "<分支目錄>/T-008/temporalRepairPlan.json"`（省略 `--plan` 時自動讀此檔）。
- **二采／超分才發現**：`--temporal` 不能與二采／超分同用（引擎守衛），退回一采對該鏡做時域修復（單鏡 lineage：只清該鏡自己的下游，其他鏡二采／超分保留，撤銷一采／二采確認），一采複審 PASS 後再依 Gate 只重做該鏡二采 → 超分。

### 舊段式局部重抽（Legacy，僅舊 15 秒 Vxx 專案）

> 舊格式（T-005 只有 `segments[]`、T-007 `segmentQueue.json`）：`subShotPlan.mjs --at` 產生段內 `[Shot k]` 映射→`telaGenerate 試片 --promptFile --firstFrame`→`subShotConcat.mjs --baseJobId <舊jobId> --regen SH06=<mp4> [--newAudio]` 裁／補到原區間替換（輸出 `<舊jobId>_subshotfix_N.mp4`＋`localRegenReport.json`）；整個 15 秒段都壞才 `--onlyShot <K>`＋`localRegenConcat.mjs`。逐鏡專案不使用此路徑。

## 步驟 8：重跑 T-007（局部重生成＋合成優先）與 T-008 複審（需使用者確認後才啟動）

> 本步驟僅在步驟 7 已獲使用者同意修正上游、且 T-002～T-006 修正與機檢完成後執行；提交新的生成任務前再次確認使用者同意（生成耗時較長）。

1. **備份舊審計**：把本輪 `auditReport.html`、`auditReport.md`、`auditFindings.json`、`complianceHits.json` 複製到 `<分支目錄>/T-008/rounds/round<N>/`，再開始下一輪。
2. **局部重生成＋合成（預設）**：依上方「局部重生成與合成」執行逐鏡重抽（`subShotPlan.mjs --codes/--at --stage` → 修 `T-006/.../prompts/<code>.txt` → `shotQueue.mjs --stage first|second|upscale --code <鏡> --force` → `shotConcat.mjs` 只替換問題鏡 → 重新逐鏡審計）；二采／超分問題只重做該階段不重做上游；重新合成母版後**必須重新發給用戶確認**（一采 `--approve first`／二采 `--approve second`）才可進下一階段；只有劇本大改或整段多數鏡失效才整片重跑：
   ```bash
   node T-telaPipeline/scripts/telaGenerate.mjs 試片 --repo "https://github.com/<owner>/<repo>/tree/main/<分支目錄>" --aspect <比例> --duration <秒>
   ```
   新成片與分鏡保存到 `<分支目錄>/T-007/`（保留舊成片，report.html 更新為最新）。若只是音訊母帶／BGM／封面問題，可先由 T-009 後期處理，不必重生成。
3. **重新審計**：局部合成片用 `--video "<新成片>"`（整片重跑用 `--jobId <新任務ID>`）執行 `prepareAudit.py --folder "<分支目錄>" --projectDir "<分支目錄>"`，逐幀審計並輸出第二輪報告。
4. **收斂條件**：S0＝0 且 S1＝0（或剩餘 S1 經使用者書面接受）；S2 已修復或記錄原因。矩陣層：`3 級＝0`（身份／敘事／空間衝突清零），`2 級` 遺留必須具名批准，`1 級` 註明有意變化；`regressionAudit.finalVerdict` 只可 `PASS` 或經批准之 `CONDITIONAL PASS`。未達標則重複步驟 7–8，並在 `feedbackPlan.md` 記錄每輪 issue 狀態（`open`／`fixed`／`accepted`／`regenerated`）。
5. **完成後**：回報新舊成片、`localRegenReport.md`（若有）、`feedbackPlan.md`、最新 `auditReport.html`，再進入 T-009。

## 重要原則

- **漏檢＝審計失效**：審計標準是「使用者會逐幀放大看」；凡產品、道具、文字、手指等細節，只看聯繫表縮圖就下 PASS，等於沒審。必做放大核對（步驟 3.5）、角色鎖（3.7）、語意場面調度（3.9）未做時，不得宣稱 PASS。**ASR 時序通過不代表口型同步；口型未逐幀對位、起爆中心未看起爆原圖、主角在鏡／空位狀態／觀眾朝向未對回劇本，不得簽 PASS。**
- **每階段重做全套**：一采 PASS 不等於二采／超分 PASS；每個階段獨立重做 ASR＋聯繫表＋放大核對，並先核對回歸清單。
- **先證據、後結論**：每個問題都要能指向具體聯繫表格位／幀圖；不要憑提示詞或機器指標臆測畫面。
- **先錨點、後判定**：沒有獲批錨點（anchorSet、characterLock、sceneLock、視覺聖經）不得判 PASS／合格，只可交差異清單；錨點與允許變更先寫表，再評 0–3 級。
- **回歸用同一把尺**：修復後以相同錨點、觀看條件、矩陣重評；3 級必須清零，2 級遺留需具名批准，禁止換標準放行。
- **可局部修不重抽；一次只改一個變量**：先 Retake 五判；同類失敗連續 2 次先診斷。動作鏡必須三通道驗收（靜音／只聽／逐幀關鍵接觸）。
- **逐幀、不抽樣**：腳本匯出全部影格；審計時必須逐張看聯繫表；重複靜止幀也要看，只是可以合併描述。
- **區分有意變化與錯誤**：晝夜、情緒、場景切換、鏡頭運動造成的變化若符合分鏡／廣告邏輯，標為有意變化，不要誤報。
- **不偽造已完成的檢查**：若沒有實際聽音、沒有 OCR/ASR、沒有看完所有聯繫表，必須在報告中明確標示限制。
- **廣告合規从严**：不確定是否為廣告宣稱時，標為「需人工複核」並給出來源與上下文，不要直接忽略。
- **不要把機器指標當問題**：`motionSpike`、`static`、`black` 等只是線索；要回看該幀判斷是正常轉場、黑場設計還是瑕疵。
- **先報告、後詢問、再修正**：每次使用 T-008，先完成審計並提交報告，然後詢問使用者是否需要依報告修正上游 T-002～T-006 並重跑 T-007；未獲明確同意前，不改上游檔案、不重跑生成。
- **回饋修正必須落到源檔與機檢**：T-002～T-006 的修正不得只改報告；每層改完要跑對應檢查腳本並重渲 HTML，再重跑 T-007。
- **不覆蓋舊版**：修正前備份舊檔與舊審計報告（`versions/`、`rounds/`）；新成片與舊成片並存，回報時列明版本。

## 參考文件

- [references/auditChecklist.md](references/auditChecklist.md)：完整檢查清單、跨鏡矩陣與報告模板。
- [references/crossShotConsistencyMatrix.md](references/crossShotConsistencyMatrix.md)：跨鏡錨點矩陣（獲批錨點＋允許變化、八維矩陣、0–3 級、L1–L4 修復路由、真人／AI 混合光照檢查、同矩陣回歸、最終判定契約）。
- [references/modelQcRepair.md](references/modelQcRepair.md)：出片質檢修復（Retake 五判、一次一變量、三通道動作驗收、模型預算、故障修復矩陣、幾何審查、提示詞污染檢查、密封冷審邊界）。
- [references/adComplianceTerms.md](references/adComplianceTerms.md)：廣告法絕對化／高風險用語詞表與判斷規則。
- [references/multiAngleReview.md](references/multiAngleReview.md)：從 `skills/` 蒸餾的 12 個導演／技能視角、判準、審計問題與可執行優化。
- [references/realPersonVfxChecklist.md](references/realPersonVfxChecklist.md)：真人質感 20 分表、表演 0–5 量表、20 情緒肌肉對照、VFX／打鬥／衝擊幀 gates、動作節奏與聲音同步。
- [references/audioChecklist.md](references/audioChecklist.md)：音效／環境音／對白／配樂混音檢查（由 T-009 移入）：聲音層級、響度、四維配音、音效四層、BGM 混音、聲橋與靜默、T-008 音訊檢查項目。
- [references/feedbackLoop.md](references/feedbackLoop.md)：審計回饋修正閉環——問題 → T-002～T-006 修正層對照表、分支分類對應、版本備份、feedbackPlan 模板、機檢與重渲指令、重跑 T-007 與複審流程。
- `scripts/renderAuditReport.mjs`：TVC-skills 風格互動 HTML 報告產生器（零依賴）。

## 交付回覆補充（2026-12-25 用戶定）

- **同一對話 2 小時內完成**係主路徑：每支母版通過就喺同一回覆發「母版 MP4（<RichMediaCard>）＋報告（present_files）＋正文交付摘要」→ 發完即停，等用戶喺同一對話回覆再續跑。
- **本地定時任務只係超過 2 小時／對話時限時嘅延長機制**：佢接手盯 TELA 隊列，**延長監控完成嘅回覆要同「時限內完成」嘅正常回覆一模一樣**（母版＋報告＋交付摘要＋gate.mjs deliver，講清楚發生咩事、等用戶回覆咩），唔可以只報「已完成」或只貼路徑。報告檔缺失只會警告（
eportsMissing），唔硬性卡死檔名。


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

## 2026-12-30／2027-01-01 KFS 審計備註｜草船借箭 g15sTest 重抽事故後補（判 FAIL 前先過五關）

> 對應 `knownIssuesPrevention.md`「KFS｜草船借箭…一采 61 次重抽全紀錄濃縮」KFS-01…KFS-15。以下係審計判讀口徑，避免誤判 FAIL 再引發無謂重抽。

1. **非說話者口型（KFS-02）**：畫外音鏡，畫面人物係純聽者 → 逐幀放大嘴部（`extractFrames` ±局部 crop）核：「上下唇有冇一絲張開、嘴角有冇動、有冇露齒」。**唔可以由 prompt 文字「嘴唇閉合」推定 PASS**；但亦唔可以只憑「似講緊嘢」感覺判 FAIL——要見到唇線張開／露齒／跟節奏開合。negative 要見 `parted lips, open mouth, mouth moving, lip movement, lip sync, speaking, jaw moving, teeth showing`。
2. **單鏡響度／削波唔判 FAIL（KFS-11）**：`peak −0.08 dBFS`、`true peak 3.06 dBTP`、`integrated −9.12 LUFS`、`clipped samples 74` 屬單鏡原始混音（動作／群聲峰值），交母版 `masterAudio` loudnorm 校準；審計只記 `limitations/audioNotes`，**唔係 S0–S3 畫面／對白缺陷**。只有「對白重複／疊句」「真・全程靜音（環境聲都冇）」才判 FAIL；後者可用同場景 room tone 後期疊補（視頻流不變）→ 唔重抽。
3. **ASR raw ≠ 定論（KFS-12）**：raw ASR 只作線索。粵語短句／品牌／專名易誤聽（「呢嚿」→「呢個／Liggoo」0.75、「咩嚟」→「Melee」、「起！」→「切／T!」、「酷飛鯊」→「福飛莎」）。判 FAIL 前：① 用 Qwen3-ASR＋熱詞 context 覆核（≥0.70 accept；例「酷飛鯊」context 1.00）；② 人耳對口型核唇形；③ 無對白鏡嘅短幻聽（Sa!／SILENCIA／AHAHAHA／Hahahaha）直接忽略。真・誤讀（例「關將軍」讀成「關張根」）→ 後期重配（同長度）或重抽。
4. **整段超分／二采幀數對唔上：先診斷，後判（KFS-09）**：輸出幀數 ≠ 預期，**先做逐幀全局對齊掃描**（每幀 vs 原母版 MAD／PSNR，睇 U[i] 對應 I[i−k] 定分鏡邊界錯位）；確認係「全局 +1 幀延遲／缺尾」→ 走對齊重切（`trim start_frame=cum+1`、audio `atrim`、重編碼）＋缺尾嗰 1 鏡單鏡重抽，**唔好把 28/31 鏡判 FAIL 更唔好提交整批重抽**。只有逐鏡本身爛（殘影／構圖錯）才逐鏡 FAIL。
5. **「後期加工」上限（KFS-13）**：只接受 ① 同長度音軌替換（已 PASS 音軌／TTS 重配）② 官方 `facefix` ③ 官方 `shotQueue` 重抽。一見「silent take 尾段 N 幀線性混合內插拉長（frame interpolation／blend／2.2× 慢鏡）」「前 N 幀被丟」「cross-dissolve 鬼影」→ 直接 FAIL（非 Tela 原生時序，S1），唔使再審畫面其他項。
6. **並發損毀先重跑（KFS-10）**：同設定輸出得超短幀數（例 280 幀 vs 1362）而其他鏡無異 → 睇有冇多進程／多 turn／他項目同時寫同一母版；同設定重跑一次並比 SHA，兩次一致就當第一次係並發損毀，**唔好當母版壞重做或重抽鏡**。

---

## 2027-01-02 KFS 審計備註｜漁兵衛《三文魚扭親腰》重抽事故後補（KFS-16…KFS-33）

> 對應 `knownIssuesPrevention.md`「KFS｜漁兵衛《三文魚扭親腰》…30 鏡重抽全紀錄濃縮」KFS-16…KFS-33。以下係審計判讀口徑，避免誤判 FAIL 或放過真缺陷。

1. **吞尾字／尾音被切（KFS-22／23／27）**：唔可以只憑「時長對齊」講冇事（1425 幀＝59.375 s 係 frame-exact，唔代表內容冇被剪）。判 FAIL 前量三樣：① 該鏡音軌 vs 一采原聲 FFT 互相關 lag（>30 ms＝batch 延遲）；② 尾 20／40 ms 電平（>−40 dB 即係未收聲）；③ Qwen 粵語 ASR 全句齊唔齊字。**有出鏡說話人鏡頭唔准用 atempo／剪接／平移補救（S1 FAIL）**；正路係單鏡重抽或「音軌重建自一采原聲」（KFS-22 ②）＋重跑 ASR。
2. **超分幀數少／整體遲 1 幀（KFS-24）**：輸出幀數 ≠ Σ分鏡，先做逐幀全局對齊掃描（同索引 vs 移 1 幀 MAD／PSNR）。「重複頭幀＋整體遲 1 幀」→ 棄頭幀按分鏡切、缺尾幀 Lanczos 補，**唔好把 29–30 鏡判 FAIL、唔好按比例切**。批量超分（2–6 鏡）同樣會出重複頭幀＋缺全批最後一幀，要逐幀對位驗（同索引 MAD < 移幀 MAD）。
3. **超分／二采片係唔係新片（KFS-25）**：回寫後一定核 mtime／sha／內容（帽有冇、幀數）；帶 pendingRetakeJobId 嘅鏡，舊 job 切分唔算數（曾發生 5 條 upscale 係舊片：A21 仍戴護士帽、A22 只 72 幀）。舊 findings／舊 gateReport／舊 labeled sourceSha 對唔上新母版 sha → 一律要重出。
4. **動態卡幀「每 4 幀重複 1 幀」（KFS-17）**：判 FAIL 前先跑逐幀 diff（`stutter_scan`）分清係一采源特性定後期拼接；呢類源頭在一采（二采 canvas 繼承、超分照抄）；「減半」唔收貨（用戶明確否決）；要清零或明列 S3 等用戶接受（本例 A2 列 S3 ISSUE-001）。
5. **二采批量輸出＝一采複本（KFS-21）**：二采應 1248×736、vs 一采 MAE 明顯 >0；見到二采 928×544／MAE 0.8–1.6＝整批作廢（30 鏡 voided），唔好逐鏡審。
6. **聲音卡／AAC padding（KFS-26）**：拼接一律 reencode 音軌（逐鏡 atrim/apad 到 frames/24＋邊界 12 ms fade）；審計要 decode PCM 數樣本 == frames/24（±0.05 s），唔信 ffprobe 容器 duration。
7. **並發／損毀（KFS-30）**：一次性怪結果（幀數超短、解碼錯）先睇有冇兩個 shotConcat／autoFinish 撞檔；同設定重跑比 sha（延續草船 KFS-10）。
8. **ASR 同音字同審計時間戳（KFS-31）**：A11「Kim」→ 正規化「鉗」（保留 rawModelText）；A24「呀」vs「喇」同韻可 accept；無對白鏡幻聽（「我哋嘅生活」）忽略唔判 FAIL；patch findings 後 `reviewedAt` 必須 ≥ 母版 mtime，否則 auditIntegrity 全部「審計早於當前成片」FAIL。
