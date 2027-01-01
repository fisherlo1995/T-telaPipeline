---
name: T-telaPipeline（T-007）
version: 1.10.0
description: T-007 Tela WebUI Ref2VA 影片生成技能（分段 storyboard 模式）：抽卡（一采）、試片、成片、二采、超分；每段只送 1 個 TELA storyboard job（A1→第 1 分鏡、A2→第 2 分鏡…，用 Tela 分鏡輸入各鏡提示詞，一整段生成），生成後才逐鏡 T-008 審計，問題鏡才單鏡雙錨重抽；一采全部 PASS 合成整段發給用戶確認，確認後才二采；二采／超分＝自動關卡（全鏡 PASS＋重拼母版即自動接超分、再接 T-009，唔使等用戶通過）；shotConcat frame-exact 拼接。**v1.10.0 硬規則：所有 TELA 生成（shotQueue／telaGenerate／server／watchdog）必須用 `scripts\launchHidden.vbs` 經 `wscript.exe //B //Nologo` 隱藏背景啟動，任何時候都不得開可見命令行窗口（用戶關窗會殺死子進程、打斷生成）。** 當使用者提到抽卡、試片、成片、二采、二采+超分、超分、Tela 生成、Ref2VA、storyboard、shotQueue、shotConcat、素材資料夾或 NP 反向提示詞時使用。
allowed-tools:
  - Read
  - Write
  - Bash
  - Glob
triggers:
  - 抽卡
  - 試片
  - 成片
  - 二采
  - 超分
  - Tela 生成
  - Ref2VA
  - 逐鏡生成
  - shotQueue
  - shotConcat
  - T-007
metadata:
  license: MIT
  series: T-series
  step: 7
---

# T-telaPipeline（T-007）

> **2027-01-01 新流程覆寫（v2.9.1｜優先於下文舊字句）**：**Gate 1 一采**仍然等用戶明確「通過」（一采全鏡 T-008 PASS → `shotConcat --stage first --segment all` → 發帶鏡號副本＋`gateReport.md` → 用戶「通過」→ `shotQueue --approve first` → `gate.mjs record --gate first`）。**通過後二采、超分＝自動關卡、唔使等用戶**：`shotQueue --stage second --auto` → 逐鏡 T-008 全 PASS → `shotConcat --stage second --segment all` → 同一輪直接 `shotQueue --stage upscale --auto` → 逐鏡 T-008 全 PASS → `shotConcat --stage upscale --segment all` → 直接 T-009 → 最終預覽交付。**唔准停喺二采／超分等用戶，唔使 `--approve second`、唔使 `gate.mjs record --gate second|upscale`、唔使 `deliver --stage second`**。`shotQueue.json approvals.second` 只當 legacy；`stageAutoReady('second')` 要 Gate 1 有效＋一采全 PASS，`stageAutoReady('upscale')` 只要二采全 PASS。重抽 lineage（單鏡只清該鏡下游）不變。

> **共用 TELA 隊列鐵則（2026-12-26 用戶定，不可違反）**：TELA WebUI（127.0.0.1:3002）係全機所有項目／session 共用嘅唯一隊列。所有生成（一采、單鏡重抽、二采、超分、試片）只准經正常渠道提交（`telaGenerate.mjs`／`shotQueue.mjs`／`generateRefAsset.mjs` 的 `POST /api/jobs`）並按先來後到排隊，只可以輪詢自己提交嘅 job；**禁止**：① 呼叫 `/api/jobs/:id/cancel` 取消任何 running／queued job（包括自己嘅排隊 job；要放棄只可以唔等佢）；② `DELETE /api/jobs/:id` 或改寫 TELA `server\data`／`outputs`；③ 直連常駐 `tela serve` 8765（`/v1/videos`、`/free` 等）繞過 3002 隊列插隊；④ `taskkill`／`Stop-Process`／`pkill` 或重啟 TELA server／serve 進程；⑤ 改 TELA 設定（`/api/system/*`、`/api/config`、`/api/models/init-dir`）。隊列被佔用只可以等，唔可以清隊。改技能腳本後必須跑 `node skills\T-telaPipeline\scripts\telaQueueGuard.mjs` PASS 才可交付（見「共用 TELA 隊列安全」）。


> **現行標準＝分段 storyboard 模式（`shotQueue.mjs`＋`shotConcat.mjs`）**：**每段（A、B…；每段 ≤32 鏡（已移除 60 秒限制；≤32 鏡＝單一段 A 全片）、切點只在分鏡邊界）固定送 1 個 TELA storyboard job**，把 `A1` 的提示詞放在該 job 第 1 個分鏡（shots[0]）、`A2` 第 2 個（shots[1]）…（依此類推），使用 Tela 的分鏡輸入各鏡提示詞與該鏡自己的 `shots[].refs`，一整段一次生成；同段各鏡 refs 可以不同、某些鏡 `refs` 可以為 0（典型：路人／群眾鏡純文字 T2VA、不共用主角參考圖），由 TELA 服務端逐鏡套用，不再退回逐鏡 job。生成後才逐鏡 T-008 證據／審計，**審計後有問題的分鏡才重抽**（單鏡 `--code A5 --force`；≥2 個問題鏡 `--code A1,A7,A13 --force` 合成同一個 storyboard job 批量重抽，每鏡 `chain:false` 不接上一鏡，完成後按各鏡 frames 拆回獨立片段，其餘已通過鏡頭不動）。**人工確認 Gate**：一采全部通過→合成整段 `master_first.mp4` 發給用戶→用戶確認（`--approve first --note "…"`）→才二采（每段 1 個整段 canvas storyboard job）→二采全部通過→合成 `master_second.mp4` 發用戶審批→用戶明確說「通過」（`--approve second --note "…"`）→才超分（每段 1 個整段超分 job）。詳見「執行方式 9～11」。本文件下方「15 秒分鏡／A–E 字母檔／segmentQueue」段落只供舊 V01–V04 專案相容。
>
> **角色鎖前置硬規則（CHARACTER LOCK，2026-12-24 用戶定，不可跳）**：所有含 `Cxx` 角色（**男女主優先**）的鏡頭，生成／單鏡重抽前必須同時滿足：① prompt 含 `角色鎖（Cxx）：…`／`CHARACTER LOCK (Cxx): …` 且與 T-005／T-006 原文**逐字一致**（不得每鏡改寫）；② refs 同時含 `Cxx.PNG`（基準參考圖）＋`Cxx_FACE.PNG`（專用正面臉部錨定參考）；③ prompt 含固定角色臉身份句與負向詞（`不換臉／不變臉`、`no face morph／no identity drift／no face swap／no mid-shot face change`）。`telaGenerate.mjs` 在送出前執行硬檢，缺任一即 throw 拒生成、不呼叫 TELA；`shotQueue.mjs` 每次生成前必須確認 `shotQueue.json`／storyboard 的 refs 與最新 T-006 prompts 同步（不得沿用舊版缺 `Cxx_FACE.PNG` 的 9 圖共用池）。**單鏡重抽 A5／A6… 尤其不得漏帶 `Cxx_FACE.PNG` 或重寫角色鎖**；重抽後 T-008 先與前一通過鏡／`Cxx_FACE.PNG` 並排比對臉，臉一變即 FAIL。同段各鏡 refs 不同（例如女主單人鏡只帶 C01＋C01_FACE＋場景、路人鏡 0 張）屬正常：每個鏡的 refs 各自寫入同一 storyboard job 的 `shots[].refs`，不得把無關角色參考塞進別鏡，也不必因此退回逐鏡 job。
>
> **重抽回歸＋場面調度硬規則（RETAKE REGRESSION，2026-12-25 用戶退回後定）**：單鏡重抽不能只修用戶點名的那一項；改 prompt 前先寫清楚「這次要在畫面上看到什麼」（例如：主角在鏡可辨、起身後空椅清楚可見、觀眾面向銀幕、鏡長只保留起身→小跑落樓梯）。重抽後必核對：① 角色鎖與 `Cxx_FACE.PNG`（連續鏡無臉部跳變）；② 場景錨點與前鏡一致（不得用舊記憶補背景造成佈局回漂）；③ 上位鏡／下一鏡動作、視線、座位狀態承接（起身後原位必須空著，不能被新觀眾填滿）；④ 有台詞鏡必跑 ASR 對字（`shotQueue` 已強制 `prepareAudit.py --asr`），無 `transcript.json` 不得 PASS；⑤ 產品／道具外形與狀態（PR01 正／側視比對）；⑥ 觀眾／群演朝向：screen-side 回望＝面向鏡頭（銀幕在鏡後）；越肩看銀幕＝多排背影面向畫面上方發光銀幕，禁止單排正面觀眾假裝看背後銀幕；⑦ 鏡長與動作覆蓋，多餘走道巡遊要刪。單鏡重抽的 `--aspect` 必須跟專案 `segments.json` 的 `aspect` 一致（R 系列本專案為 9:16，禁止硬寫 16:9；`shotQueue.mjs` 已加畫幅鎖，aspect 不一致直接拒跑）；反打／換機位／重抽帶 `--noChain`。若共用 `np.txt` 有與本鏡要求相反的詞（例如本鏡要觀眾背影＋銀幕入畫，但全局 negative 寫了 `audience showing backs to camera`／`rear-view back of the shirt`／`screen behind the audience`），必須為該鏡建專屬 `np_<code>.txt` 並同步 `shotQueue.json`（items[].negativePromptFile）與 manifest，唔可以照用衝突 negative。要改鏡長（frames）時：先停 shotQueue，再同步改 `shotQueue.json` 的 frames／alignedSec／timelineStartFrame／EndFrame／segments 與 T-006 manifest（及必要之上游），重算時間軸後才啟動 queue；不可跑途中改檔。重抽後母版必須重拼、邊界圖重看、T-008 語意審計（步驟 3.9）全 PASS 才可再發用戶。
>
> **場景鎖＋人物站位鎖＋銀幕內容鎖（SCENE / BLOCKING / SCREEN CONTENT LOCK，2026-12-25 用戶定，不可跳）**：凡有固定影院／觀眾席／舞台座位等會跨鏡重複出現的場景，不可只靠提示詞文字讓模型每鏡自由發揮；生成前必須先在 `T-006/telaAssets/refs/` 建立 canonical 鎖定圖，並在 `telaAssetManifest.json` 的 `sceneLocks` 與相關鏡欄位登記：① **站位主圖 `SC03_BLOCKING`（或對應場景名）**：用 `image_edit` 以最新角色參考圖（`Cxx.PNG`＋`Cxx_FACE.PNG`）、場景圖（`SCxx.PNG`）與群眾圖（`C04.PNG`）生成，畫面要清楚看到主角固定座位（如第 4 排 7 座、畫面中右、非最前排非最側）、左右鄰座（衣著、眼鏡、髮型逐項寫死）、走道方向（house-right 在 screen-side 鏡頭＝畫面左側）、滿座觀眾密度與前景排數；② **銀幕內容只作審計對照，不是生成鎖（2026-12-25 用戶定）**：不要拿其他鏡頭裁出的「銀幕內容鎖」圖放入生成 refs——它只是一個鏡頭畫面，會把生成帶偏；`SCREEN_<角色>_LOCK` 只保留在 T-008 審計時作內容對照。A20 這類銀幕入畫鏡生成時 refs 必須齊備該角色 `Cxx.PNG`＋`Cxx_FACE.PNG`、產品 `PRxx.PNG`（**不放銀幕鎖圖**），prompt 用 `SCREEN CONTENT` 段把銀幕上的人物衣著／行為、產品外形、背景（青藍 bokeh）、無文字無其他主持寫死，讓模型按角色與產品參考圖正確生成該鏡；負向寫明禁止其他主持／白西裝女主持／成熟女性／文字字幕；③ **`SCENE_BLOCKING_LOCK.md`**：用文字寫死場景幾何、座位、鄰座、觀眾朝向與逐鏡套用清單。**所有站位相關鏡的 refs 必須包含站位鎖定圖（總數 ≤9）**，prompt 必須加入 `BLOCKING LOCK` 段，逐項寫死座位、左右鄰座、觀眾密度、走道方向；角色台詞與動作不得凌駕站位鎖。**禁止再出現**：左右鄰座一時空一時有人、主角一時像最前排一時在最側邊、全場觀眾突然消失或只剩一排、銀幕突然出現其他女主持／白西裝主持／字幕文字。單鏡重抽後回歸核對新增 `blocking` 五項（座位／左鄰／右鄰／觀眾密度／走道方向）＋銀幕內容（主持身份、衣著、產品）；任一項漂移即 FAIL，不得以 S3「觀感可接受」放行。
> **場景資產新流程（SCENE ANCHOR CHAIN r15，2026-12-27 用戶定，不可跳；只 A／B 兩角位）**：一個 scene 只出 `SCxx_CAM_A`／`SCxx_CAM_B` 兩張寫實空景錨圖入 refs。流程：「① Space Map → 在 `whitebox/previz.json` 的 `sets` 按 Space Map 建真實尺寸 3D 盒模型 → ② `whiteboxPreviz.mjs --clay` 同源導出施工圖 `SCxx_PLAN_TOPDOWN.png`（正交俯視）＋標注圖 `SCxx_PLAN_annot.png`（CAM_A＝左上角/西北→東南、CAM_B＝右下角/東南→西北＋站位）＋ clay `SCxx_clay_CAM_A.png`／`SCxx_clay_CAM_B.png`（人眼 1.5m、水平、HFOV≈84°、16:9）→ ③ image_edit 以 clay A／B 為第一參考渲 `SCxx_CAM_A`／`SCxx_CAM_B` 寫實空景錨圖（16:9、2048×1152、純空景無人物、清晰豎直牆角線、窗只嵌轉角後側牆）→ ④ 場景資產審計 `sceneAssetAudit.json` ＋ `sceneAssetAuditCheck.mjs` PASS 才入 refs」。施工圖／標注圖／clay 只作母版、不得入 refs；每鏡 refs 只放自己機位嗰張（A 機位鏡用 CAM_A、B 機位鏡用 CAM_B）；wide 主視角 BLOCKING→反打 OTS_A／OTS_B 派生鏈、逐分鏡角度圖、360° 白模視頻、施工圖/clay 各自 AI 生成 一律已廢止；重投用 `--noChain --firstFrame <該機位錨圖>` 硬錨。

> **開場站姿硬錨規則（2026-12-26 用戶退回 A10 r2「F1–F12 又重新坐著起身」後定，不可跳）**：凡本鏡要求開場已站立／已起身（actionState.stateIn 為 standing／moving／aisle），而站位鎖圖（SC03_BLOCKING 等）上主角仍是坐姿時，**不得只靠 prompt 的 STATE IN LOCK 文字**——Tela 會把站位鎖圖的坐姿複製成開場：r2 即使 prompt 寫了「ALREADY FULLY STANDING / NO sitting」，成片仍在 F1–F5 坐著、F6–F12 重新起身（T-008 必須判 S1 FAIL）。必須改用**站姿首幀硬錨**：`shotQueue.mjs --stage first --code <鏡> --force --noChain --firstFrame <站姿首幀.png>`（首幀取自已通過的站立鏡原幀，或本鏡正確站姿首幀，存檔如 `T-007/logs_v36/v312_review/A10_r1_F1_anchor.png`），並在 prompt 明寫「站位鎖圖只作座位／鄰座／走道／觀眾密度佈局，圖中坐姿主角不是姿勢參考，任何一幀都不得複製其坐姿」，negative 加 `C02 seated at start / sitting up out of cinema chair / seated-to-standing transition / hands pushing on armrests`。重抽後第一幀目視若見坐姿／起身＝S1 FAIL，不接受「之後有站起來」放行。
>
> **口型＋跨鏡動作狀態＋主角銀幕覆蓋硬規則（2026-12-25 用戶退回 v3.9 後新增，不可跳）**：
> ① **口型（LIP-SYNC）**：凡主角在鏡說話的台詞鏡（正／四分之三面、近景或中景），manifest 必須標 `lipSyncRequired: true`；prompt 必須寫 `LIP-SYNC SPEECH LOCK` 段——F1 起說話者臉大、亮、清晰、正面/四分之三、全程在框且無遮掩，台詞在鏡長 80% 前講完，逐字對應嘴形開合（唇、下頜、牙齒可見），說完才收笑／停住；臉在台詞期間移出畫框、只露肩背、嘴閉著或嘴動與語音包絡不符 → 一采 FAIL 重抽。台詞不要擅自與「畫外音」混在同一鏡：**默認同一鏡只准一個說話人**；若上一句是 C01 畫外音、下一句是 C02 在鏡說話，一般要拆成兩鏡（C01 那句要有 C01 本人正面銀幕鏡）——嚴禁 `speaker:"C01（畫外）→C02"` 這種箭頭輪流混合鏡。**唯一例外（2026-12-27 用戶明確要求 A10：先 C02 在鏡「借過借過」、跑上樓梯時 C01 畫外問「你去哪？」）**：同一鏡可有在鏡句＋畫外句，但必須 `manifest.lipSyncSegments` 逐句列 speaker/text/onCamera、`voiceOverApproved:true`、`speaker` 標明畫外、`dialogue` 為兩句串接，lipSyncGate 以 mixed 模式只量在鏡句口型並驗證畫外句已檢出且不重疊。C01／C02 的畫外音台詞（例：反應句）必須在 manifest 明寫 `voiceOverApproved: true`，否則主角金句一律要有本人在鏡／銀幕鏡頭；C01 在鏡台詞鏡 refs 必須同時有 `C01.PNG`＋`C01_FACE.PNG`＋`SC02*.PNG`。畫外音時畫面人物必須嘴唇閉合、下頜不動。
> ② **跨鏡動作狀態鎖（ACTION STATE）**：凡連續出現同一角色身體動作的鏡頭，manifest 每鏡必須寫 `actionState: {character:"C02", stateIn, stateOut, note}`，prompt 必須寫 `STATE IN LOCK` 段講明 F1 起角色姿勢（例：「F1 已完全直立、自己的椅翻起留空、本鏡沒有任何坐下或起身動作」）。上一鏡 `stateOut` 是 standing／moving，下一鏡 `stateIn` 只准 standing／moving（逐字狀態鏈要能對上），**嚴禁又 seated／rising／半坐起／重新起身**；已起身後的下一個身體鏡要按上一鏡尾幀姿態起拍（A7 起身 → A10 已站立 → A12 已在走道小跑，禁止 A10/A12 回到坐姿）。改動作鏈時要同步 R-004 分鏡、T-006 manifest、T-007 shotQueue、prompt 四層，並在 T-008 `actionStateAudit` 交首／尾幀證據。
> ③ **重抽前自我回歸**：任何重抽提交前先把「這次畫面必須看到什麼」寫進 prompt：① 角色姿勢 F1 是什麼（不可與前鏡矛盾）；② 台詞由誰講、畫面哪一位開口、嘴何時停；③ 主角在鏡鏡頭是否有本人正面／四分之三臉在框；④ 銀幕內外位置與銀幕鎖；⑤ 鏡長是否容納全部動作（17k+5 對齊：22/39/56/73 幀）。T-008 會用 `lipSyncGate.py` 真量測口型、用 `auditIntegrityCheck.mjs` 硬檢 `lipSyncAudit`／`actionStateAudit`／主角畫外音批准，未 PASS 不得交付母版。

透過本機 Tela WebUI API 執行六個指令。所有指令都支援多鏡頭 `shots`、二采、超分、`saveShots`、LoRA 與 `refs`（不使用 RefMod，`refmods` 一律清空）。


## V 系列 Projects 同步（每步開始 pull、完成 push）⛔ 不可跳

> 所有 V 系列產物都在 **Projects 倉庫** `fisherlo1995/projects`：本機 Windows `E:\projects`。詳細規則見 `v0-projectsSync/SKILL.md`。
>
> 1. **開始 T-007 前必做（pull）**：先拉取 GitHub 最新版（包括上游 T-006 `telaAssets`），`ok:true` 才開始：
>    ```powershell
>    # cwd = D:\Los-TELA-WebUI-Windows
>    node skills\T-telaPipeline\scripts\projectsSync.mjs pull
>    ```
>    回傳 `ok:false`（衝突／認證）先停低如實報告並解決，未同步不得開始。
> 2. **T-007 完成後必做（sync）**：每完成一輪 run／生成（或整步完成）立即把 `<productSlug>/<videoSlug>/T-007` commit＋push 到 `fisherlo1995/projects`，回傳 `ok:true` 且 `pushed:true` 才算同步成功：
>    ```powershell
>    node skills\T-telaPipeline\scripts\projectsSync.mjs sync --path "<productSlug>/<videoSlug>/T-007" --message "T-007：<productSlug>/<videoSlug> 逐鏡生成"
>    ```
> 3. 同步後本機與 GitHub 一致；下一個 T-008 開始時會再 pull 檢查更新。

## 指令

| 指令 | 說明 | 實際流程 |
| --- | --- | --- |
| `抽卡` | 只跑一采 | Ref2VA 一采 |
| `試片` | 一采 + 二采 | Ref2VA 一采 → Latent 二采 |
| `成片` | 一采 + 二采 + 超分 | Ref2VA 一采 → 二采 → RelayVSR 超分 |
| `二采` | 只進行一鍵二采 | 對既有成片做 canvas 精修（不重跑一采、不超分） |
| `二采+超分` | 同時進行一鍵二采與超分 | 對既有成片先二采，再於同一任務接續超分 |
| `超分` | 只進行一鍵超分 | 對既有成片做像素超分（可對已超分成片再次超分） |
| `人臉修復` | 使用 Tela 高清修臉（facefix） | **只准修 T-008 審計有問題分鏡，必須加 `--plan subShotPlan.json`（無 `--plan` 直接拒絕）**；每鏡必須**嚴格少於 60 秒（<1440 幀 @24fps，等於 60 秒也拒絕）**；切出該鏡 → `/api/face-mask` 掃描 → `facefix` 局部重繪 → `subShotConcat` 替回原成片；已停用整片切段修復及生成後 `--faceFix` |

英文別名：`draw`、`test`、`final`、`secondPass`、`secondPassUpscale`、`upscale`、`faceFix`。

說明：`抽卡`／`試片`／`成片` 是生成任務；`二采`／`二采+超分`／`超分`／`人臉修復` 是對既有完成影片的後處理，不重新執行一采。

> **重要（來自 T-008 34 輪經驗）**：二采／超分只做當階段精修／放大，不重跑一采。二采／超分整段 job 讀取當下提示詞檔建立 storyboard 計畫，因此**只要改了提示詞，就必須先重抽該問題鏡一采**（`shotQueue.mjs --stage first --code A5 --force` 或整段 storyboard 重跑）→ 重新合成 `master_first.mp4` → 再請用戶確認（`--approve first`）；否則二采用了新 prompt 而來源母版仍是舊畫面，會不一致。任何一采改動都會撤銷確認；**【2026-12-24 用戶規則「一采一改」】單鏡重抽一律只清該鏡自己的下游，不清空全片下游**：單鏡一采重抽（`--stage first --code A5 --force`）只清該鏡的二采／超分（其餘鏡已通過的二采、超分全部保留、不歸檔），之後重拼 `master_first` → 重新確認一采 → 只重做該鏡二采（`--stage second --code A5 --force`）→ 重拼 `master_second` → 重新確認二采 → 只重做該鏡超分（`--stage upscale --code A5 --force`）→ 重拼 `master_upscale`；單鏡二采重抽（`--stage second --code A5 --force`）同樣只清該鏡的超分（其他鏡超分保留）；超分單鏡重抽只替換該鏡。只有整段一采重跑（`--stage first --auto --force`）或整段二采重跑（`--stage second --auto --force`）才會清空全片下游（整段二采重跑清空全片超分並撤銷二采確認）。
>
> **重抽決策規則（避免無限抽卡；2026-12-22 alienScience60sV2 實例）**：
> 1. 一采 FAIL → 先判問題類型：台詞重複／缺字（隨機）→ 可直接再抽 1–2 次；場景漂移／插腳外露／角色膚色（結構性）→ 不要盲抽，先改提示詞再抽。
> 2. 同類問題**連續 2 次重抽仍出現** → 停止抽卡，回饋 T-005 改提示詞（正面描述取代否定句、簡化背景、對齊成功鏡頭的鏡頭句）；改完再抽 1–2 次。
> 3. 同一段累計重抽 **≥5 次**仍 FAIL → 停下來回報用戶（列出各次結果與最佳版本），不要無限重抽（V01 一采曾重抽 10 次，最佳 1817bae6 僅床頭板方向仍左後）。
> 4. 每階段（一采／二采／超分）都要獨立全套審計（T-008 17p–17v）；一采 PASS 才進二采（避免把漂移帶到二采／超分）。

## 使用者輸入格式

使用者每次使用本 Skill 時會提供：**比例、指令、時長、文件夾路徑**。

| 輸入 | 是否必填 | 說明 | 對應選項 |
| --- | --- | --- | --- |
| 比例 | 選填 | 未輸入時使用 `16:9` | `--aspect` |
| 指令 | 必填 | 抽卡／試片／成片／二采／二采+超分／超分／人臉修復 | 腳本子命令 |
| 時長 | 抽卡／試片／成片必填；其餘忽略 | 總時長（秒）；二采／二采+超分／超分／人臉修復即使輸入了也不理會 | `--duration` |
| 文件夾路徑 | 必填（人臉修復可用 `--source` 取代） | 所有指令都必須提供；可為本機資料夾，或 GitHub 倉庫 URL（可含 `/tree/<分支>/<視頻目錄>`；私有倉庫使用同一 GitHub 帳戶） | `--folder`／`--repo` |

### GitHub 素材倉庫流程（新目錄結構）

同一產品不同視頻以**分支目錄**區分（例如 `alienScience60s`、`ancient30s`、`shortDrama15s`），使用者會提供類似 `https://github.com/fisherlo1995/kuFeiShaCharger/tree/main/alienScience60s` 的連結：

1. 解析 GitHub URL（含 `/tree/<分支>/<目錄>`）、`owner/repo` 或 `--repo`；`/tree/` 後的目錄自動成為 `--subdir`。
2. **拉取整個專案**：若本機快取 `E:/projects/<repo>` 不存在 → `git clone`；已存在 → `git fetch` + 切到指定分支 + `git pull --ff-only`（不要只拉子目錄）。
3. 若倉庫使用 Git LFS，自動執行 `git lfs pull`。
4. 在分支目錄內解析素材：自動尋找唯一含 `A/B/C` 提示詞的 `T-00x/telaAssets`（或由 `--subdir` 指定）。
5. 掃描該資料夾 → 上傳素材到本機 Tela → 執行指定指令 → 產物存到同一分支目錄的 `T-007`。

- 私有倉庫需要本機已有同一 GitHub 帳戶的認證（`gh auth login` 或 git credential）。
- 預設直接使用 `E:/projects/<repo>`（整個專案，例如 `E:/projects/kuFeiShaCharger`），可用 `--repoDir` 覆寫；**T-007／T-008／T-009 的產物都會保存在提示詞所在的分支目錄**：`<repo>/<分支目錄>/T-007`、`T-008`、`T-009`（舊結構 `videos/T-00X` 仍兼容）。
- GitHub 單檔上限 100MB；大型影片／模型建議不要放 GitHub，或使用 Git LFS。若掃描到 LFS 指標檔會提示先拉取。

### 素材結構（新分支目錄與舊 videos 結構）

同一產品不同視頻分支的新結構（T-007 產物放 `alienScience60s/T-007`）：

```text
E:/projects/kuFeiShaCharger/
  alienScience60s/
    T-002/ … T-005/           ← 前期腳本、分鏡、素材
    T-006/telaAssets/         ← 本次提示詞與參考素材
      prompts/a.txt … e.txt、np.txt
      refs/1.PNG … 9.PNG
    T-007/                    ← T-007 生成產物與 HTML 報告
    T-008/                    ← T-008 審計產物與報告
    T-009/                    ← T-009 BGM／封面／發布包
  ancient30s/ …
  shortDrama15s/ …
```

舊結構 `<專案>/videos/T-006/telaAssets/` 仍支援（產物存到 `<專案>/videos/T-007/`）。

G 系列分支（`<branch>/G-004/telaAssets/segments.json`＋`prompts/`＋`refs/`，`G-剧本生成技能` 四步流程）與 R 系列分支（`<branch>/R-005/...`）同樣直接支援：`shotQueue.mjs` 會讀 `G-004`（沒有才回退 `R-005`）的 `telaAssets/segments.json` 的 `shots[]`（欄位 `code`、`shotId`、`segment`、`orderInSegment`、`startSec`、`endSec`、`frames`、`alignedSec`、`promptFile`、`negativePromptFile`、`refs`），refs 解析自同目錄 `telaAssets/refs/`，產物仍存到 `<branch>/T-007/`。優先順序：T-006 manifest → T-005 `shotPrompts` → G-004 `segments.json` → R-005 `segments.json`。

- `--folder`／`--repo` 可指向：
  - 分支目錄本身（例如 `E:/projects/kuFeiShaCharger/alienScience60s`，會自動尋找唯一 `telaAssets`）
  - `telaAssets/` 或 `telaAssets/prompts/`（會自動找同層 `refs/`）
  - GitHub `/tree/<分支>/<分支目錄>` URL（會先拉取整個專案）
  - 傳統平面資料夾（A/B/C、NP、1.PNG… 在同一層）
- 提示詞字母 A、B、C… 對應分鏡 1、2、3…；`np.txt` 為反向提示詞；`refs/` 內媒體依數字排序全部放入 `refs`，`refmods` 固定 `[]`。

### 時長計算規則

- **抽卡／試片／成片**：
  - 前面分鏡預設 `15` 秒（`360` 幀；對齊 `17k+5` 後為 `362` 幀／15.08 秒）。
  - 最後一鏡目標時長 = **輸入總時長 − 15 × (分鏡數 − 1)**。
  - 若只有 1 個分鏡，最後一鏡目標時長 = 輸入總時長。
  - 計算後轉為幀數並對齊 `17k + 5`（24 FPS）；例如 `61.1` 秒、5 個分鏡 → 前 4 鏡各 15 秒、最後目標 `1.1` 秒 → 對齊後 `22` 幀（約 0.92 秒）。
  - 若總時長不足以分配給前面分鏡，腳本會報錯。
  - 可用 `--shotSeconds` 覆寫前面分鏡秒數（例如 `--shotSeconds 15.08`）。
- **二采／二采+超分／超分**：
  - 不需要時長；即使使用者輸入了時長，腳本也會忽略。

## 執行方式（重要）

1. 解析使用者輸入：
   - 比例（未輸入 → `16:9`）
   - 指令（六指令之一）
   - 時長（僅抽卡／試片／成片需要，作為總時長；其他指令忽略）
   - 文件夾路徑（必填）
   - 場景（預設 `balanced`；使用者說「武戏／武戲／打斗戏／打鬥戲／动作戏／動作戲」時一律傳 `--scene action`，一采／二采／重抽都要顯式帶，唔傳會退回 balanced）
   - 二采／二采+超分／超分的來源（可選 jobId／影片路徑；未指定時優先使用資料夾內唯一影片，否則取最新完成影片）
2. **硬規則（2026-12-26 用戶定）：所有 TELA 生成一律隱藏背景啟動，任何時候都不得顯示命令行窗口。** 不可直接用可見 `cmd.exe`／`start`／前景 `node` 視窗執行 `shotQueue.mjs`、`telaGenerate.mjs`、Tela server 或 watchdog（用戶關閉窗口會連帶殺死子進程）；必須：
   - 寫一個 `.cmd` 包裝（內含 `cd /d D:\Los-TELA-WebUI-Windows`、`set PATH=D:\Los-TELA-WebUI-Windows\bin\ffmpeg;%PATH%`、實際 node 指令、`>> 日誌 2>&1`），放在 `<branch>\T-007\bg\` 或 `D:\Los-TELA-WebUI-Windows\state\continueWatch\bg\`；
   - 用技能內的隱藏啟動器執行：`wscript.exe //B //Nologo "D:\Los-TELA-WebUI-Windows\skills\T-telaPipeline\scripts\launchHidden.vbs" "<包裝.cmd絕對路徑>"`（window style 0，不彈窗、脫離當前會話）；
   - 一次可傳多個 `.cmd` 一併在背景啟動；啟動後以讀日誌檔／檢查 `node` 進程確認，不可等待前景輸出。
   - 若已有可見窗口的生成任務，先不要直接關窗（會殺死者進程）；改為用本隱藏方式重新拉起後再處理。
   例（段一采、單鏡重抽都一樣包裝後隱藏啟動）：
   ```powershell
   # 包裝檔案 bg_q_xxx.cmd 內：
   #   @echo off
   #   cd /d D:\Los-TELA-WebUI-Windows
   #   set PATH=D:\Los-TELA-WebUI-Windows\bin\ffmpeg;%PATH%
   #   "<node.exe>" skills\T-telaPipeline\scripts\shotQueue.mjs --folder "<分支>" --stage first --auto >> "<分支>\T-007\bg\queue.log" 2>&1
   wscript.exe //B //Nologo "D:\Los-TELA-WebUI-Windows\skills\T-telaPipeline\scripts\launchHidden.vbs" "<包裝.cmd絕對路徑>"
   ```
   腳本本身仍持續在背景跑、等待生成完成才回報，不可只提交任務就回報成功；完成後再讀日誌／產物向用戶交代。
3. 服務未啟動時，腳本會自動啟動 Tela WebUI（預設 `http://127.0.0.1:3002`），無需手動啟動。
4. 生成完成後，將最終影片回報給使用者：
   - 任務 ID、狀態、耗時
   - 成片絕對路徑 `outputPath`，並以 `[成片](computer:///絕對路徑)` 連結提供，讓 TRAE 移動端可查看／下載
   - 若有 `shotOutputs`，列出各分鏡獨立影片路徑
   - 若需要，附上 `outputUrl`（本機 API URL）
5. **專案目錄保存與 HTML 報告（自動）**：
   - 若素材位於專案內，生成完成後會自動保存到提示詞所在的分支目錄 `<分支目錄>/T-007/`（例如 `E:/projects/kuFeiShaCharger/alienScience60s/T-007/`；舊結構為 `<專案>/videos/T-007/`），或依 `--projectDir` 指定輸出根，複製：
     - 完整成片（保留原檔名，例如 `<jobId>.mp4`）
     - 所有分鏡獨立影片（`shotOutputs`）
   - 同時產生：
     - `<分支目錄>/T-007/T-007-report-<jobId>.html`
     - `<分支目錄>/T-007/report.html`（最新一份）
   - HTML 報告內含可播放的完整成片 `<video controls>`、所有分鏡獨立影片播放器、各鏡提示詞、生成參數、耗時與檔案路徑；可直接在桌面或 TRAE 移動端開啟播放。
   - 回報時提供 `reportPath` 與 `[HTML 報告](computer:///...)` 連結。
6. **素材完整性檢查（生成前自動）**：
   - 生成前檢查：分鏡提示詞（A–E）、NP 反向提示詞、`refs/` 參考素材、模型與 LoRA。
   - 若缺失，腳本會停止並輸出缺失清單、T-004（`T-004/assetExtraction.md`）可用資產提示詞摘要與 JSON（`needsUserConfirm: true`）。
   - **必須詢問使用者**：「素材缺失（列出項目），是否使用 T-004 中的提示詞生成缺失素材？」
   - 使用者同意後，加 `--generateMissing` 重跑：腳本以 Tela `H3-Image` 依 T-004 提示詞生成缺失參考圖（存為 `refs/t003_<資產ID>.png`；可用 `--generateAssets C01,SC01` 指定資產）；NP 缺失則以 T-004 負面詞合併寫入 `prompts/np.txt`。
   - 分鏡提示詞（A–E）缺失時 T-004 無法補（需 T-003／T-005），腳本會報錯提示先補分鏡提示詞。
7. **人臉修復（facefix）**：
   - 獨立指令：`人臉修復 --folder <分支目錄> --source <jobId或影片路徑> --plan "<subShotPlan.json>"`（省略 `--source` 取最新完成成片；**冇 `--plan` 直接報錯拒絕**）。
   - 人臉有問題時**先評估能否局部修**；不要為人臉問題預設重抽整鏡，但**也不得假設 facefix 一定安全**（2026-12-29 fullPowerCharger 教訓：中景／遠景小臉、遮擋、快速動作或光線不足時，facefix 可能造成臉型變形、五官位移、不如 `Cxx`／`Cxx_FACE` 參考圖）。**使用前必先單鏡小樣 A/B 對照角色錨圖**（臉型、五官比例、身份一致、無邊緣接縫）；有變形或不像即停用，回退未修母版（可保留原片或直接用未修二采母版超分），不得層層再修或覆寫已通過母版；失敗如實寫入報告「未採用人臉修復」。
   - **只修有問題分鏡（唯一允許方式）**：先 `subShotPlan.mjs --codes "<問題鏡>"`（或 `--at "<秒>"`）產生 `subShotPlan.json`，必須加 `--plan "<subShotPlan.json>"`：腳本逐鏡切出 → facefix → `subShotConcat.mjs` 替回原成片（其餘保留、原音軌對齊）。
   - **硬限制（2026-12-27 用戶定；2026-12-29 補品質回退）**：只准修 `--plan` 列出的問題分鏡；每個分鏡（item）必須**嚴格少於 60 秒（<1440 幀 @24fps），等於 60 秒或以上直接報錯拒絕**（計劃 item 與切出片段、掃描幀數三重檢查）；整片模式／自動切段拼接已停用。**facefix 屬可選修復而非默認必做；中遠景小臉、遮擋、快速動作或參考不足時不要用；單鏡 A/B 發現變形／身份漂移／接縫立即停用並回退原母版；不得覆寫已通過的 `master_*`。**
   - `--faceFix` 自動整片修臉已停用；生成指令加 `--faceFix` 會直接報錯，請生成後用 `人臉修復 --plan` 只修問題分鏡。
   - 參數：`--faceFixStrength`（預設 0.45）、`--faceFixPrompt`（預設「保持人物原有五官、表情、膚色和光照，面部清晰自然。」）、`--faceFixSteps`／`--faceFixSampler`（預設沿用場景）、`--faceFixExpand`（15）、`--faceFixFeather`（16）。
   - 輸出存到 `<分支目錄>/T-007/<來源>_facefix.mp4`（單鏡模式由 `subShotConcat.mjs` 輸出，不覆蓋舊成片）。
8. **FL2VA 已移除（人物嚴重漂移，禁止使用）**：腳本已移除 `--fl2va` 選項與 FL2VA 專用 DiT 切換；分鏡重抽一律用 Ref2VA（`--promptFile`＋`--duration`，可選 `--firstFrame` 作鏡頭內引導，但不建議用於跨鏡人物替換）。WebUI 亦請勿使用 FL2VA 模式生成人物鏡頭。
9. **分階段生成流程（Gate，分段 storyboard 標準流程）**：
   - **階段 1 一采（整段 storyboard 單一 job）**：`shotQueue.mjs --stage first --auto`——每段只送 1 個 TELA storyboard job：`A1` 放第 1 分鏡、`A2` 放第 2 分鏡…，用 Tela 分鏡輸入各鏡提示詞，整段一次生成；完成後按 frames 切回各鏡 `A1.mp4…`，自動準備 T-008 逐鏡證據（生成後才逐鏡審計）。
   - **階段 2 一采問題鏡重抽（電影式，僅審計後）**：T-008 逐鏡審計只對有問題的鏡修 prompt 後 `shotQueue.mjs --stage first --code <A5,A9…> --force`（只重抽該鏡，**單錨：只取上一鏡尾幀作 --firstFrame，不再用下一鏡首幀 --lastFrame 尾錨（避免拼接跳幀）**）→ 自動封存該鏡及下游舊審計、撤銷一采/二采用戶確認，**但只清空該鏡自己的下游二采／超分（「一采一改」規則：其餘鏡的二采保留不動）** → 重新審計 → `shotConcat --stage first --segment all` 更新拼接／邊界圖 → 重新 `--approve first` → 只重做該鏡二采 → 重新 `shotConcat --stage second --segment all`，其他已通過鏡不動。
   - **階段 3 一采用戶確認 Gate（交付即停）**：一采**全部**分鏡 PASS → `shotConcat --stage first --segment all` 合成整段／全片 `master_first.mp4`（並自動生成帶鏡號副本 `T-007\delivery\master_first_labeled.mp4`）→ **把帶鏡號副本發給用戶確認**（`FileBatchUpload`→`<RichMediaCard>` 發 `master_first_labeled.mp4` **＋ `present_files` 發 `T-008\gate\first\gateReport.md`＋代表 `auditReport.html`＋正文寫「交付摘要」**→`gate.mjs deliver --stage first --url "<URL>" --reports "<gateReport.md|auditReport.html>"`；唔可以只發 MP4，亦唔可以發乾淨母版）→ **立即結束回覆，等用戶回覆** → 用戶明確說「確定／通過」後（下一輪先 `gate.mjs status`）才執行 `shotQueue.mjs --approve first --note "<用戶確認原文>"`；**未記錄確認不得進入二采**（`--stage second --auto` 會被 Gate 拒絕）。
   - **階段 4 整段一鍵二采**：`shotQueue.mjs --stage second --auto`——每段只送 1 個整段 canvas storyboard 二采 job（來源＝該段一采母版 `A_first.mp4`，`shots[]` 仍為該段各分鏡提示詞，不重跑一采）→ 完成後切回各鏡 `A1_second.mp4…` 並自動 T-008 逐鏡證據 → 逐鏡審計。
   - **階段 5 二采問題鏡重抽**：`shotQueue.mjs --stage second --code <鏡…> --force`（只以該鏡已通過一采分鏡檔重做二采，不重做一采）→ 自動撤銷二采確認，**但只清該鏡自己的超分（其他鏡已通過的超分保留、不歸檔）** → 重新審計 → `shotConcat --stage second --segment all` → 重新 `--approve second` → 只重做該鏡超分（`--stage upscale --code <鏡…> --force`）→ `shotConcat --stage upscale --segment all`。
   - **階段 6 二采用戶審批 Gate（交付即停）**：二采**全部**分鏡 PASS → `shotConcat --stage second --segment all` 合成 `master_second.mp4`（並自動生成帶鏡號副本 `T-007\delivery\master_second_labeled.mp4`）→ **發帶鏡號副本給用戶審批**（`FileBatchUpload`→`<RichMediaCard>` 發 `master_second_labeled.mp4` **＋ `present_files` 發 `T-008\gate\second\gateReport.md`＋代表 `auditReport.html`＋正文寫「交付摘要」**→`gate.mjs deliver --stage second --url "<URL>" --reports "<gateReport.md|auditReport.html>"`；唔可以只發 MP4，亦唔可以發乾淨母版）→ **立即結束回覆，等用戶回覆** → 用戶明確說「通過」後（下一輪先 `gate.mjs status`）才執行 `shotQueue.mjs --approve second --note "<用戶確認原文>"`；**未記錄通過不得進入超分**。
   - **階段 7 整段一鍵超分**：`shotQueue.mjs --stage upscale --auto`——每段只送 1 個整段超分 job（來源＝該段二采母版 `A_second.mp4`）→ 完成後按 frames 切回各鏡 `A1_upscale.mp4…` 供 T-008 逐鏡證據／審計；`shotConcat --stage upscale --segment all` 合成全片 `master_upscale.mp4`（並自動生成帶鏡號副本 `T-007\delivery\master_upscale_labeled.mp4`，Gate 3 發帶鏡號副本）。
   - **階段 8 超分問題鏡重抽**：`shotQueue.mjs --stage upscale --code <鏡…> --force`（只以該鏡已通過二采分鏡檔重做超分，不重做一采／二采）→ `shotConcat --stage upscale` 只替換該鏡。若超分發現的問題要回一采修（如殘影／要改 prompt）：`--stage first --code <鏡> --force` → 重審該鏡一采 → `shotConcat --stage first --segment all` → 重新 `--approve first` → `--stage second --code <鏡> --force` → 重審 → `shotConcat --stage second --segment all` → 重新 `--approve second` → `--stage upscale --code <鏡> --force` → 重審 → `shotConcat --stage upscale --segment all`；全程只動該鏡（一采一改），其他鏡已通過的二采／超分保留。
   - `成片`（一采+二采+超分一鍵）只在舊段式／明確無需修復且用戶已事先確認全部階段時使用；**不得跳過任何審計或用戶確認 Gate**。
10. **生成完成後自動 T-008（預設開啟）**：
   - 一采／二采／超分完成並保存專案產物後，腳本自動逐鏡呼叫 `T-telaPipeline/scripts/prepareAudit.py --video <該鏡分鏡檔> --folder <分支目錄> --projectDir <分支目錄> --output <T-008/shots/<code><suffix>>`，產生逐鏡審計證據（影格、聯繫表、音訊、人臉崩潰預掃描、台詞合理性預掃描）。
   - 之後**必須自動接續執行 T-008 流程**（逐張查看聯繫表、必要時回看原圖、輸出審計報告），不可只停在生成完成。
   - 可用 `--noAutoAudit` 關閉自動 T-008。
11. **分段 storyboard 佇列（`shotQueue.mjs`，現行標準）：一整段＝一個 Tela storyboard job、A1→第 1 分鏡／A2→第 2 分鏡…、生成後才逐鏡審計與問題鏡重抽、兩道人工確認 Gate**
   - 依據：`T-005` `shotPrompts[]` → `T-006` `prompts/A1.txt…`＋`telaAssetManifest.json` `shots[]`（每鏡 frames／refs；**每鏡自己的 refs 寫入 storyboard 的 `shots[].refs`，各鏡可不同、可 0 張；每鏡圖片 ≤9 張、影片 ≤1 支**）。T-007 把全片按原順序**平均分段（已移除 60 秒限制：≤32 鏡時單一段 A＝全片；>32 鏡才按分鏡邊界平均切多段）、切點只在分鏡邊界**（例 63.792 秒＝1531 幀、≤32 鏡→單一段 A）；`A1`＝第一段第一個分鏡；`A1` 提示詞放 Tela 分鏡第 1 鏡、`A2` 第 2 鏡…。**已移除「每段不得少於 5 秒」規則**（TELA 最短 5 幀）。
   - 佇列狀態存 `<分支目錄>/T-007/shotQueue.json`（version 4、mode `storyboard`：`segments[]`、`segmentStages`、`approvals{first,second}`、逐鏡 `items[]`）；逐鏡成片命名：一采 `A1.mp4`、二采 `A1_second.mp4`、超分 `A1_upscale.mp4`；段 job 原片 `T-007/segments/<seg>_<stage>_job.mp4`；storyboard 計畫 `T-007/plans/<seg>_<stage>_storyboard.json`；母版 `T-007/master_first.mp4`／`master_second.mp4`／`master_upscale.mp4`（段母版 `A_first.mp4`…）；審計目錄 `<分支目錄>/T-008/shots/<A1>／<A1_second>／<A1_upscale>`。
   - **一采（整段 storyboard 單一 job）**：
     ```bash
     node T-telaPipeline/scripts/shotQueue.mjs --folder "<分支目錄>" --list
     node T-telaPipeline/scripts/shotQueue.mjs --folder "<分支目錄>" --stage first --auto
     node T-telaPipeline/scripts/shotQueue.mjs --folder "<分支目錄>" --stage first --segment A --force   # 重跑整段 storyboard
     ```
     每段呼叫 `telaGenerate 抽卡 --folder <分支> --shotsFile <seg_first_storyboard.json> --refs <段共用≤9張> --aspect <比例> --duration <段秒數> --mp 0.5 --scene balanced --noAutoAudit`（**用戶講「打斗戏／打鬥戲／动作戏／動作戲」→ 呢個 `--scene balanced` 要改做 `--scene action`，二采／重抽同樣帶 `--scene action`**）；`shotsFile` 的 `shots[]` 依序為 `A1/A2…` 的提示詞全文與 frames，TELA 以原生 storyboard `--shots` **一個 job 一次生成整段**（`saveShots:true` 回傳逐鏡 `shotOutputs`）；沒有 shotOutputs 時本地 ffmpeg 按 frames 精準切分作為保險。每鏡完成自動準備 T-008 單鏡證據。
   - **單鏡重抽（電影式，僅審計後問題鏡）**：T-008 審計到某鏡有問題→只改該鏡 `prompts/<code>.txt` 或 `T-008/localRegen/prompts/<code>.txt`→執行 `--stage first --code <鏡> --force`（**只有問題鏡**各自 1 個單鏡 job；不是初次生成流程）：自動抽**同段上一鏡已通過一采成片最後一幀（frame N-1）→ `--firstFrame`**（**單錨；不再自動抽下一鏡首幀 `--lastFrame`，2026-12-24 起避免尾錨幀拼接跳幀**）。成功後自動**撤銷一采及二采用戶確認**、**只清空該鏡自己的下游二采／超分**（舊版本歸檔該鏡 `history`；**其他鏡的二采全部保留——「一采一改」規則，不清空全片二采**），並把該鏡舊 `auditFindings.json` 封存為 `auditFindings.superseded.v<n>.json`。段 job 狀態標 `mixed`（分鏡已被單鏡重抽替換）。
   - **一采用戶確認 Gate（硬 Gate；交付即停）**：一采全片所有分鏡 `first` done 且 T-008 審計 PASS 後：
     ```bash
     node T-telaPipeline/scripts/shotConcat.mjs --folder "<分支目錄>" --stage first --segment all   # → T-007/master_first.mp4（＋自動生成 T-007\delivery\master_first_labeled.mp4）
     # 把帶鏡號副本 T-007\delivery\master_first_labeled.mp4 發給用戶確認（FileBatchUpload→RichMediaCard）＋ present_files 發 T-008\gate\first\gateReport.md＋代表 auditReport.html＋正文寫「交付摘要」→ gate.mjs deliver --stage first --url "<URL>" --reports "<gateReport.md|auditReport.html>" → 立即結束回覆（交付即停）
     # 下一輪（先 gate.mjs status）用戶明確說確定／通過後：
     node T-telaPipeline/scripts/shotQueue.mjs --folder "<分支目錄>" --approve first --note "用戶確認一采整段"
     ```
     `--approve` 會驗證全鏡 PASS、母版存在且不比最新分鏡舊、母版幀數＝Σframes，並把母版 SHA-256、分鏡狀態 digest、note、時間寫入 `approvals.first`。未確認或確認後任何分鏡／母版變動 → `--stage second` 一律拒絕。**發完母版未等用戶回覆不得繼續輪詢或開始二采；母版重拼後 SHA-256 變 → 舊交付自動作廢，要重新發送＋重新 `deliver`。**
   - **整段一鍵二采（Gate）**：一采確認有效才可：
     ```bash
     node T-telaPipeline/scripts/shotQueue.mjs --folder "<分支目錄>" --stage second --auto
     ```
     每段先以 `shotConcat --stage first --segment <seg>` 重建該段一采母版 `A_first.mp4`，再呼叫 `telaGenerate 二采 --folder <分支> --source <A_first.mp4> --shotsFile <seg_second_storyboard.json> --refs <段共用≤9張> --noAutoAudit`——**整段一個 canvas storyboard 二采 job**（TELA 內部以 shots[] 逐鏡 canvas 精修後合成，不重跑一采），完成後切回 `A1_second.mp4…` 並逐鏡 T-008 審計。二采問題鏡才 `--stage second --code A5,A9 --force`：以該鏡已通過一采分鏡檔 `A5.mp4` 為來源做單鏡二采（`--promptFile`＋`--duration`＋`--refs`），不重做一采；成功後撤銷二采確認、**只清該鏡自己的超分（其他鏡已通過的超分保留）**。
   - **二采用戶審批 Gate（硬 Gate；交付即停）**：二采全片所有分鏡 PASS 後：
     ```bash
     node T-telaPipeline/scripts/shotConcat.mjs --folder "<分支目錄>" --stage second --segment all  # → T-007/master_second.mp4（＋自動生成 T-007\delivery\master_second_labeled.mp4）
     # 把帶鏡號副本 T-007\delivery\master_second_labeled.mp4 發給用戶審批（FileBatchUpload→RichMediaCard）＋ present_files 發 T-008\gate\second\gateReport.md＋代表 auditReport.html＋正文寫「交付摘要」→ gate.mjs deliver --stage second --url "<URL>" --reports "<gateReport.md|auditReport.html>" → 立即結束回覆（交付即停）
     # 下一輪（先 gate.mjs status）用戶明確說「通過」後：
     node T-telaPipeline/scripts/shotQueue.mjs --folder "<分支目錄>" --approve second --note "用戶確認二采整段"
     ```
     未記錄 `approvals.second` 或任何二采分鏡／母版變動 → `--stage upscale` 一律拒絕。
   - **整段一鍵超分（Gate）**：二采確認有效才可：
     ```bash
     node T-telaPipeline/scripts/shotQueue.mjs --folder "<分支目錄>" --stage upscale --auto
     ```
     每段以 `shotConcat --stage second --segment <seg>` 重建 `A_second.mp4`，呼叫 `telaGenerate 超分 --folder <分支> --source <A_second.mp4> --noAutoAudit`——**整段一個超分 job**；完成後按 frames 切回 `A1_upscale.mp4…` 供 T-008 逐鏡審計。超分問題鏡才 `--stage upscale --code A5 --force`（來源＝該鏡已通過二采分鏡檔 `A5_second.mp4`，單鏡超分），其餘鏡不動。
   - **全片母版拼接（0 幀重疊、frame-exact）**：`shotConcat.mjs` 把目前佇列中各鏡該階段成片按 A1→A2→…→B1… 順序直接首尾相加（與 TELA `--shots` 相同：無重疊幀、不丟幀、不 crossfade；總幀數驗證＝Σ 各鏡 `frames`）：
     ```bash
     node T-telaPipeline/scripts/shotConcat.mjs --folder "<分支目錄>" --stage first --segment all       # → T-007/master_first.mp4（發帶鏡號副本 T-007\delivery\master_first_labeled.mp4）
     node T-telaPipeline/scripts/shotConcat.mjs --folder "<分支目錄>" --stage second --segment all      # → T-007/master_second.mp4（發帶鏡號副本 T-007\delivery\master_second_labeled.mp4）
     node T-telaPipeline/scripts/shotConcat.mjs --folder "<分支目錄>" --stage upscale --segment all     # → T-007/master_upscale.mp4（Gate 3 發帶鏡號副本 master_upscale_labeled.mp4）
     ```
     段母版：`--segment A` → `A_first.mp4`／`A_second.mp4`／`A_upscale.mp4`（供整段二采／超分 job 作來源）。拼接同時抽邊界檢查圖到 `T-008/shots/boundaries/<stage>/`，報告存 `T-007/masters/<name>.json`。**只重做問題鏡該階段後，重新 `shotConcat --stage <該階段>` 即只替換該鏡**（其他鏡成片保持不變）。
   - **lineage 與確認失效**：逐鏡 `stages.first/second/upscale` 記錄 `jobId`、`segmentJobId`、`origin`（`segmentJob`／`perShot`）、`sourceFile`、`file`、`frames`、`audit`、`history`；`segmentStages.<seg>.<stage>` 記錄整段 job（`jobId`／`file`／`planFile`／`sourceFile`／`history`）；`approvals.first/second` 記錄 `approvedAt`、`note`、`masterFile`、`masterSha256`、`shotDigest`。**單鏡重抽一律只清該鏡自己的下游（單鏡 lineage）**：一采單鏡重抽 → 只清該鏡 second／upscale（其餘鏡二采、超分保留）；二采單鏡重抽 → 只清該鏡 upscale（其餘鏡超分保留，撤銷二采確認）；超分單鏡重抽只替換該鏡，不影響其他鏡。整段一采重跑→全片二采／超分 reset、撤銷一采＋二采確認；整段二采重跑→全片超分 reset、撤銷二采確認。段階段狀態被標 `mixed`（該段有鏡被單鏡重抽／補做）後，未加 `--force` 的 `--stage <stage> --auto` 會被 `shotQueue` 拒絕（防整段重跑覆蓋其他鏡），請改用 `--code <鏡> --force` 只補該鏡。
   - **初批舊佇列遷移**：舊 `version:3 / mode:perShot` 的 `shotQueue.json` 載入時自動升級欄位（不刪舊資料）；要改用新分段 storyboard 流程時執行 `--stage first --auto --force`（或 `--reset` 重建後 `--stage first --auto`）。
   - **舊路徑（只供 V01–V04 等舊 15 秒段專案相容）**：`segmentQueue.mjs`／`concatSegments.mjs` 仍保留，新專案不再使用；不要再問 2–3 鏡做「15 秒段生成 vs 單鏡生成」A/B。

## 素材資料夾規則

```text
<素材資料夾>/
  A.txt 或 A.md      → 分鏡 1 正向提示詞
  B.txt 或 B.md      → 分鏡 2 正向提示詞
  C.txt 或 C.md      → 分鏡 3 正向提示詞
  NP.txt 或 NP.md    → 共用反向提示詞（可省略）
  1.PNG  1.MP3       → 編號 1 的圖片與音訊
  2.PNG  2.MP3       → 編號 2 的圖片與音訊
  4.mp4              → 可選影片參考（<Video N>，有音軌會自動產生 <Audio N>）
```

- 提示詞字母依 A、B、C 順序對應分鏡 1、2、3；超過 1 個分鏡時會建立 `shots` 陣列。
- 只有 A 一個提示詞檔時，作為單一影片提示詞，不建立多鏡頭。
- 前面分鏡固定 `362` 幀（`15.08` 秒），最後一鏡依「總時長 − 前面各鏡時長」計算，`shots[].chain = true`。
- 媒體檔依檔名開頭數字排序上傳，全部放入 `refs`；`refmods` 固定送出 `[]`。
- 編號規則與提示詞佔位符對應請參考專案根目錄的 [telaRefMapping.md](../telaRefMapping.md)；腳本執行時也會印出實際的 `<Picture N>`／`<Video N>`／`<Audio N>` 對應表，並檢查提示詞是否引用不存在的編號。

### 分鏡鏈式續接與視覺參考（TELA `--shots` chain 的真正實現）

TELA 的「接上一分鏡」**不是重疊幀**——重疊 0 幀。`shots[].chain = true`（或 `first_frame: "prev"/"chain"`）時，TELA 把**上一鏡成片的最後一幀（frame N-1）抽成 PNG，作為下一鏡的 `first_frame` keyframe（frame_index = 0）**；下一鏡仍是完整 `17k+5` 幀獨立生成，最後把所有鏡**整段首尾 concat**（總幀數＝各鏡幀數直接相加，無丟幀、無重疊、無 crossfade、邊界硬切；音軌各自生成後順序接）。這屬**軟錨**（官方 FL2VA 基準首幀 PSNR≈32.6 dB／SSIM≈0.916；V1 實測 shot_01 尾幀 vs shot_02 首幀 PSNR≈30.9 dB／SSIM≈0.912），不是像素複製。TELA 本身支援 `--first-frame`／`--last-frame` 與 `--ref` 並用（`--first-frame`＝frame 0、`--last-frame`＝frame N-1，皆 center-crop 到畫幅），本 Skill 已確保 WebUI 後端 Ref2VA 不做 FL2VA 且保留全部視覺參考。
- **逐鏡重抽的錨點（2026-12-24 修正：只用首錨，不用尾錨）**：`--firstFrame`＝上一鏡已通過成片最後一幀（frame N-1），是軟錨；**不再自動用 `--lastFrame` 指向下一鏡首幀**——TELA 的錨點會把錨點畫面寫進本鏡開頭或末尾 1–3 幀：尾錨會把末尾寫成「下一鏡畫面」，首錨則把開頭寫成「上一鏡尾幀」（A12 二采 F1 就是上一鏡 A11 的銀幕女主特寫，F2 才切回男主小跑，玩家看到的就是女主閃一格後跳成男主＝角色／場景漂移）。`shotQueue.mjs` 已移除自動尾錨；`--lastFrame` 只保留手動指定。
- **拼接去跳幀（`shotConcat.mjs` 預設開啟，首錨＋尾錨都清）**：拼接時逐鏡自動偵測兩類跳幀：①**尾錨**「末尾 1–3 幀其實是下一鏡畫面」；②**首錨**「開頭 1–3 幀其實是上一鏡尾幀」（開頭與第 2 幀之間有硬跳變、首幀明顯更接近上一鏡尾幀而非本鏡內容）。命中即以**凍結相鄰真實格**補回相同幀數（首錨→把第 2 幀凍結回第 1 幀；尾錨→把倒數第二格凍結補尾；不改總幀數／時間軸／音軌，無需重抽），報告 `masters/<name>.json` 的 `headClean`／`tailClean` 欄與 console 逐條列出。`--noHeadClean`／`--noTailClean` 可停用；邊界圖以清理後實際首尾幀輸出，可直接核對接縫。注意：T-008 審計 S3 過去把首錨 bleed 註記為「正常過渡」而放行（A12 ISSUE-A12S-01），自 2026-12-24 起首錨／尾錨 bleed 一律視為需清理的跳幀，不可再以「觀感近乎連貫」PASS。
- **拼接**：沿用 TELA 原生行為——各鏡 clip 首尾直接相加（frame-exact），不做 overlap／crossfade。`shotConcat.mjs` 會驗證總幀數＝Σ各鏡 frames，並輸出 boundary 對照圖（上一鏡最後一幀 vs 下一鏡首幀）供確認軟錨接縫。
- 注意：`--window-frames`／`--window-overlap` 是**單次 render 內長片上下文窗口**混合機制，與 `--shots` 分鏡 chain／逐鏡拼接無關。

### 局部重抽（只生成指定分鏡）

- **重抽 prompt 最低要求（2026-12-25 影院 v3.7 退回後定）**：① 主角鏡的 `[Shot 1]` 必須寫明主角在畫面的可見度（如 `C02 fills the centre of the frame from the chest up, face large and sharp`；禁止只寫 `Near shot of audience rows` 而讓模型生成萬人大遠景）；② 動作完成後的可見狀態要寫進畫面主體（起身鏡：`the vacated seat flips up and stays clearly empty beside him`；小跑鏡：`rise and step out in first third, jog down stairs in last two thirds`），不要只寫「起身」；③ 觀眾席鏡要明確寫攝影機與銀幕方向（screen-side vs over-the-shoulder-to-screen），越肩鏡用 `three to four tiered rows seen from behind, backs of heads and shoulders toward camera, glowing screen visible in upper third`；④ 同段既有 `np.txt` 若與新鏡頭要求衝突，改用該鏡專屬 negative 檔；⑤ 重抽後必須看全部聯繫表與原幀，按 T-008 步驟 3.9 六項語意清單逐項寫 `semanticStagingAudit`，不是只量 gate。

- **分段 storyboard 模式（現行，2026-12-27 修正）**：初次一采一律 `shotQueue.mjs --stage first --auto --segment A`——**每段固定整段一個 storyboard job**，同段每鏡自己的 `shots[].refs`（各鏡圖片不同、含白模 clip、甚至 0 refs）由同一 job 內的逐鏡 refs 原生傳給 TELA，不再退回逐鏡 job；這樣也避免整段共用一組全域 refs 把主角圖送給路人鏡。T-008 審計後的問題鏡：單鏡用 `shotQueue.mjs --stage first --code A5 --force`（單錨，不自動尾錨）；**≥2 鏡（例 A1,A7,A13）用 `--stage first --code A1,A7,A13 --force` 合成同一個 storyboard job 批量重抽（每鏡 chain:false 不接上一鏡，完成後按各鏡 frames 拆回，各自單鏡 lineage；已無 60 秒限制，只受 TELA ≤32 鏡上限）**；二采／超分問題鏡用 `--stage second|upscale --code A5 --force` 只重做該鏡該階段；提示詞改 `<分支目錄>/T-006/telaAssets/prompts/A5.txt` 或 `T-008/localRegen/prompts/A5.txt`（取較新）；不要用舊 `--onlyShot 15 秒段` 整段重抽。
- **逐鏡 refs／路人鏡硬規則（2026-12-24 用戶定）**：
  - 每鏡 `refs` 0–9 張，只列本鏡實際使用的圖；**禁止「Fixed four-image reference pool（C01/C12/SC09/PR01）」或列出未使用圖名**——每鏡 refs 只跟本鏡提示詞對應；故事版 job 內各鏡 refs 不同時透過 `shots[].refs` 逐鏡傳入，不可把主角圖塞給路人鏡。
  - **含路人、群眾、店員群、同伴的鏡**：`refs` 不得包含主角參考圖；沒有本鏡角色資產時 `refs: []`，`telaGenerate` 會自動用 `mode:'T2VA'` 純文字生成（已實測 A2 73 幀）；每個路人要有獨立外貌描述（年齡／臉型／髮型／身高體型／衣著顏色款式／配件／舉止）與 `Background extras lock:`，負面詞含 `background extras cloned from reference faces`、`lead face duplicated on any extra`、`background people resembling C01 or C12`、`crowd wearing white aprons copied from character sheets`、`duplicated faces`、`cloned people` 等。
  - 路人鏡與主角鏡之間、以及主角鏡與路人鏡之間，`chain` 應設 `false`（不取上一鏡尾幀作 firstFrame），避免路人鏡被主角尾幀軟錨污染或主角鏡混入上一鏡路人臉。
  - **路人主體鏡零污染（2026-12-24 二次退回後強制）**：台詞屬於路人、路人是鏡頭主體的鏡（如 B1 年輕情侶「我今年才二十岁。」、B2 延續爆炸鏡、排隊路人特寫），`shotQueue.json` 的 `refs` 必須為 `[]` 且 `chain=false`，`negativePromptFile` 必須是該鏡專屬 negative（含 `passersby cloned from C01 or C12 reference`、`young couple faces copied from character sheets`、`background extras with lead actor faces`、`duplicated faces` 等）；`segments[].refs` 與 prompt 內文不得再出現 `Fixed four-image reference pool`、`<Picture 1>`、C01／C12 等四圖池殘留。**送一采前先 `--list` 核對該鏡 refs=0**；整段 storyboard job 內該鏡的 `shots[].refs=[]`，TELA 對該鏡使用純文字（不套用同段其他鏡的 refs），嚴禁讓 B1/B2 吃到 C01/C12 參考圖。
  - `telaGenerate.mjs` 已允許逐鏡 `refs` 省略／0 張：某鏡有 refs → 該鏡用提供的 refs；某鏡 0 refs → 該鏡純文字；同段可混合不同 refs 與 0 refs，仍以單一 storyboard job 整段生成。
- **舊 15 秒段模式（相容）**：`--onlyShot <N[,M]>`＋`--firstFrame`＋`--duration <原總時長>`，產物再由 `localRegenConcat.mjs` 合成。

## 爆炸／粉霧吞沒鏡生成與重抽硬規則（2026-12-24 用戶退回後定）

1. **鏡長要夠**：爆炸消失鏡的 frames 必須容納「完整台詞＋停半拍（0.15–0.25s）＋爆炸吞噬（2–3 幀起爆、尾幀完全消失）」；原鏡一句話被硬塞進 2 秒、模型就會邊說邊爆或講完即黑。需要加長時，改 nearest `17k+5` 幀（24fps），同步更新 `shotQueue.json` `frames/alignedSec/timelineStartFrame/EndFrame`、`R-005/telaAssets/segments.json`、`videoPrompts.json`、`R-003/script.json`、`R-004/storyboard.json`，並重跑 `r-check-prompts.mjs` PASS（2026-12-27 起已移除 60 秒限制：≤32 鏡時單一段 A＝全片，無需再分 A/B；>32 鏡才按分鏡邊界平均切多段）。**edit queue 前先停掉正在跑的 shotQueue**——shotQueue 啟動時把 frames 讀進記憶體，跑途中改檔之後仍會用舊 frames 生成。
2. **錨點**：爆炸起爆鏡（角色被炸沒）`chain` 可 `false`（避免上一鏡角色／尾幀污染，尤其上鏡是不同人物）；爆炸延續鏡（同場景、同位置、上一鏡已完全炸沒）必須用上一鏡「濃煙尾幀」作 `--firstFrame` 錨點（`--refs` 同時只放該尾幀、切勿放主角參考圖）自然接續。**教訓（2026-12-24 A10）**：延續鏡若用 T2VA 無錨生成，即使 prompt 寫了 `CONTINUITY LOCK`／`Reference images supplied: none`，模型仍會從乾淨畫面重置、把已炸沒的人重新生成出來；拍板驗收必須看「第 1 幀」是否已濃煙全屏，首幀乾淨即 FAIL。`--firstFrame` 只支援 Ref2VA，單放 `--refs <上一鏡尾幀.png>`＋`--firstFrame <同一張>`，prompt 的 reference 段改寫「`<Picture 1>` is ONLY the previous shot's final smoke frame (continuity anchor, no face, no person); never bring back the muscular man」；`shotQueue` 對延續鏡 `chain=true` 也要核對送出的 refs 只有尾幀圖。**不得**用 `--lastFrame` 指向下一鏡（避免尾錨跳幀）。
3. **提示詞**：必須含 T-005 `Step 3c` 五鎖（Speech→Pause→Blast 時序鎖／Total Erasure 消失鎖／Audible BOOM 音效鎖／Post-blast Continuity 延續鎖／Center-of-Body Origin 起爆中心鎖），`overall_soundscape` 寫清 `one loud punchy explosion BOOM ... at the exact burst onset`，negative 必須是該鏡專屬爆炸 negative（見 T-005 Step 3c），不可只共用一條 A_negative。
4. **重抽批次**：只重抽審計 FAIL 或爆炸／路人硬規則不符的鏡（`--stage first --code ... --force`）；一批 10+ 鏡時背景執行、逐 job 監控；**不要中途改 frames/refs 後仍用同一 shotQueue 進程**（見第 1 條），要改就先停進程、改完 `r-check-prompts` PASS 再重啟批次。
5. **音效驗收**：TELA 生成後若爆炸鏡 LUFS 低於周圍正常台詞鏡明顯偏低（例 < -20 LUFS）、音軌近靜音或只有悶響，T-008 判 FAIL，不可放行；後期用 T-009／合成 SFX 在爆炸起始格補 `BOOM（低頻 thump＋air blast＋debris）`，不得蓋台詞、不得蓋下句；延續鏡（如 A10）保留 boom 尾音＋room tone，不能乾淨重置成靜音。合成 BOOM 驗收：爆炸起爆後 0.4s 內 RMS 需明顯高於台詞段（實測 A4 原音 explosion/dialogue≈0.5 不合格，補 boom 後 explosion RMS≈0.39 vs dialogue≈0.12），峰值 limiter ≤ -0.5 dBFS，不得 clipping。
6. **台詞時序、口型同步與禁止後期改速（ASR＋Lip-Sync 硬驗收，2026-12-24 音畫錯位教訓）**：TELA 的畫面爆炸時間與語音長度常不一致——長台詞塞短幀數時，視覺已起爆但 ASR 顯示最後一字落在爆炸後（A2 原版語音到 3.32s、爆炸 2.79s；A7 原版語音 2.02s、爆炸 1.33s）。**ASR 實測只證明語音內容與時間，不代表口型同步**：每個爆炸鏡用 `faster_whisper`（CPU int8、word_timestamps）量 `speech_end_sec`，要求 `blast_sec（起爆幀/24） ≥ speech_end_sec + 0.04s`（理想 +0.1–0.25s）。**絕對禁止**對有可見說話人（on-screen lips）的鏡頭做後期 `atempo`／剪接／平移／變速重組台詞音軌——這會令嘴型與聲音完全對不上（A2 後期把原音切出、atempo=1.22、提前到 0.18s，正是用戶退回的主因）；`ASR 通過` 不能當成口型同步。時序不合格的處理次序：① 改 prompt 加入幀級 `TIMING LOCK (N frames / X.XXXs): line occupies frames A–B ONLY; lips close frame B+1; silent pause frames B+1–C; explosion begins at frame C+1 and NOT earlier`（A2 90 幀寫 frames 2–66 台詞、67–72 靜默、73 起爆），保持原鏡長重抽；② 同類問題連續 2 次仍 FAIL 才考慮加長 frames（nearest 17k+5，同步更新 segments／videoPrompts／shotQueue／R-003／R-004 並維持 A/B 平均分段），不可用壓縮音軌硬塞；③ **即使純畫外音亦禁止後期 atempo／剪接／變速重組台詞音軌**（2026-12-24 A7 二次教訓：畫外音被 atempo 1.40 壓速後觀眾一聽就覺語速／音畫不對）；畫外音時序不足（例 A7 原版在「誰撒謊」後 1.33s 即起爆、整句到 2.02s 才完）一律改 prompt 加「開頭即講、兩句完整念完」的幀級 TIMING LOCK 重抽，必要時加 frames，不可用後期壓速硬塞。**口型同步驗收（必做）**：每個有出鏡說話人的鏡，逐幀對照嘴唇開合與音訊語音包絡／ASR 字詞，誤差須 ≤ 0.08s（2 幀內）：最後一字收音時嘴已閉合，停頓期間嘴唇靜止；語音不得早於嘴型、不得晚於嘴型、不得伸縮重組。後期只可**疊加** BOOM 音效（不改台詞原音軌），BOOM 必須在起爆格且不蓋台詞；若曾改動台詞音軌（非純疊加）即視為口型同步自動 FAIL，必須重抽。**
7. **爆炸起爆中心＋積雲形狀＋單色（Center-of-Body Origin；2026-12-24 用戶定，2026-12-27 r44 更新，取代舊 radial 寫法）**：所有爆炸／粉霧吞沒鏡的 prompt 必須寫明「**一團實心、100% 不透光、啞光、圓潤翻滾的積雲粉霧**從被炸角色**胸／上腹／軀幹正中央、身體軸線上**起爆，向四周翻滾擴散」（`one dense 100% opaque matte rounded billowing cumulus powder mass detonates at the EXACT CENTER of <Subject N>'s chest/torso on his body axis, billows outward on all sides as rounded cumulus lobes`）；**正面禁止** `radial fan / radial streaks / radially outward / starburst / spiky rays / petals / pinwheel / bright core / seed core / glowing core / fireball / shockwave`（只准放 negative）；**每人單一純色**（角色→顏色表，禁彩虹／漸變／混染）；禁止 `screen right`／`beside the table`／`beside the car`／`behind him`／`shoulders and back` 等側邊、畫幅邊緣、桌側、車側、背後或只有肩背起爆。該鏡 negative 必須加 `off-center explosion, side-entry blast, powder entering from frame edge, blast detached from body center, side burst beside body, explosion originating behind the character only`。T-008 必看起爆前 1–2 幀與起爆後 1–3 幀原圖（必要時放大）：首個粉霧必須在角色身體中線由內而外翻滾擴散且呈圓潤積雲而非星芒，不在中線或成星芒即 FAIL 重抽，不得用後期切全屏粉霧蒙混過關。**
8. **TELA 原生時序／殘留的最小後期補救（2026-12-24 實戰定，T-008 17ac 同步放行）**：TELA 即使收到幀級 TIMING LOCK，仍常（a）把爆炸放在嘴唇剛閉／最後一字同一幀、停頓不足，（b）粉霧中角色臉／肩／腿殘留 8–17 幀。**只准以下最小後期補救，且必須在 `T-007/postfix/<code>_postfix.json` 完整記錄**：① **pause-hold**：用同一鏡閉嘴幀為底，僅把胸口未爆區域用相鄰乾淨軀幹幀修補（去掉原生起爆亮核），把該「閉嘴無爆」幀定格複製 4 幀（0.167s）插在原生起爆幀之前、原生起爆幀與其後 2 幀原封保留，總幀數不變（等量丟尾段純煙幀）；記錄 `pauseHoldFrames`、`pauseHoldSourceFrame`、`nativeBlastSourceFrame`、`speechEndSec`、`lipsCloseSec`、`pauseAfterLipsSec`（須 ≥0.15s）、`gapAfterASR`（須 ≥0.04s）。**台詞音軌全程原樣 passthrough，一個 sample 都不得改速／剪接／移位**。② **tail opaque cloud patch**：只可由起爆後第 3 幀（`blastOnsetFrame + 3`）起，用同一鏡原生最尾段「完全不透明純粉霧」幀做輕微 zoom/pan 覆蓋殘留人形，不得覆蓋起爆前後 0–2 幀、不得重畫／合成新亮核、不得改變起爆中心；記錄 `blastOriginNative=true`、`tailPatchStartFrame`、`blastOnsetFrame`、`cloudSourceFrames`。③ **BOOM 只可純疊加**（`postfix_audio.py ... plain`，台詞原音 passthrough），不得蓋台詞；**多爆點鏡**（如 A4 四員工逐個爆）每個起爆點各疊一個 BOOM 並逐個對齊，不得只疊一次；**延續鏡**（如 B2）若 native frame0 仍見被炸者／腿鞋，整段由 frame0 起改用同鏡原生不透明純粉霧覆蓋並把 BOOM 疊在 frame0，不得保留 frame0 人物。④ **不可補救的情況**：台詞與爆炸重疊（如 A7 原版在句中起爆）、原生起爆中心不在身體中線、或已對台詞音軌做過 atempo／剪接／移位 → 必須改 prompt 重抽（必要時加 frames），不得後期硬修。T-008 審計必須打開 `T-007/postfix/<code>_postfix.json` 核對上述欄位，缺記錄或起爆中心非原生即 FAIL。**



9. **母版 A/V 時長同步硬閘（2026-12-24 全片音畫錯位真因）**：`shotConcat.mjs` 舊版 `concat -c copy` 會把各鏡 AAC priming/padding 逐鏡累加（本專案 23 鏡：影片 72.792s／音軌 91.277s，漂移 18.485s），全片台詞越走越對不上；**禁止只驗幀數**。現已修：copy 模式必須同時通過 `|audioDuration-videoDuration|≤0.08s` 及 `|containerDuration-Σframes/24|≤0.08s`，否則自動逐鏡 `[i:v]trim=end_frame=frames`＋`[i:a]atrim/aresample=48000/apad/atrim` 至 `frames/24` 再 `concat=n=N:v=1:a=1` 重編碼。每階段母版交付前必跑 `ffprobe -show_entries stream=codec_type,duration`：video 與 audio 時長差 ≤0.05s、音軌＝Σframes/24；`masters/<name>.json` 必記 `outputVideoDurationSec`、`outputAudioDurationSec`、`concatMode`。任何 A/V 時長差 >0.1s＝S1，禁止發用戶／approve／下一階段。逐鏡 postfix passthrough 與母版拼接漂移是兩個獨立檢查，兩者都要查。

## 生成前 preflight（場景鎖／站位鎖／使用狀態錨點；r8 2026-12-25 用戶定）⛔ 不跑不得送 Tela

> 背景：`alienScience60sV2` r7 全片有 10 鏡家具漂移（多一個床頭櫃、多一盞壁燈、窗跑到床頭後牆），B9–B12 插牆方向錯（寬面貼牆、線由底部垂落）。根因是送 Tela 前沒有人核對「refs 是否帶了站位鎖圖與正確使用狀態錨點、prompt 有沒有把直立方位詞帶進使用姿態」。送 Tela 前（`shotQueue --stage first --code X --force` 或整段 `--auto`）必跑以下 preflight，任何一項不過先修上游再送：

1. **鎖檔存在**：`T-006/telaAssets/SCENE_BLOCKING_LOCK.md` 與 manifest `sceneLocks` 存在（新專案在 T-004 就要建立）。
2. **refs 必含**（讀 `T-007/shotQueue.json` 該鏡 `items[].refs`，≤9 張）：
   - 同場景 wide 站位型鏡（如 SC01 A1、B1–B8）：`refs/SC01_BLOCKING.PNG`（wide 主視角站位鎖圖）；
   - **A／B 機位鏡**：用自己機位嗰張寫實空景錨圖 `refs/SCxx_CAM_A.PNG`／`refs/SCxx_CAM_B.PNG`（由 `whiteboxPreviz --clay` 從 `previz.json` 的 `sets` 同源導出 正交俯視施工圖 → 標注 CAM_A／CAM_B＋站位 → clay A／B 幾何真值 → image_edit 渲染而來；`anchorSet.json` 有 `plan`／`annot`／`clayA`／`clayB`／`anchorA`／`anchorB`／`diagonalCheck`／`shots{code}`）；**每個 scene 只有 A／B 兩張入 refs；施工圖 `SCxx_PLAN`、標注圖、clay 圖不得入任何 refs；wide 主視角／OTS 舊錨圖已廢止**；
   - 反向／背影／過肩空景型（如 B9–B12）：`refs/SC01_1_916.PNG`（9:16 空景錨點），不可只放 16:9 的 `SC01_1.PNG`；
   - 產品使用中（插牆／插入）鏡：`refs/PR01_plugged_outward.png`（**唯一**正確使用狀態錨點）；`PR01_plugged_clean.png`、`PR01_plugged.png` 已作廢（`_deprecated/`），refs 出現其一即拒送。
   - 插隊 refs 時不得把 `C01_FACE`／`C02_FACE` 之外的身份錨全部擠掉；如 9 格已滿，移除該鏡用不到的 SC02 微觀圖或前景不露臉那位的 FACE 圖（見各鏡 prompt 的 `<Picture N>` 定義）。
3. **prompt 與 refs 編號一致**：`T-006/telaAssets/prompts/<code>.txt` 內每個 `<Picture N>` 定義必須對應 `items[].refs[N-1]` 這張圖；NG：refs 換了圖但 prompt 還寫舊的 `<Picture 4> = SC02_1` 或 `PR01_plugged_clean`（審計 `layoutCheck`／`productCheck` 會對不上）。
4. **正面 prompt 禁語掃描**（regex 掃該鏡 prompt，命中即修正再送）：
   - 直立方位詞錯用到使用姿態：`port facing down`、`bottom end face pointing down`、`cable straight down from the bottom`、`cable from the bottom edge`、`wide face flat against the wall`、`charger lying flat on the wall`；
   - 舊參考名：`SC01_1`（9:16 鏡）、`PR01_plugged_clean`、`PR01_plugged.png`；
   - 舊「階梯收窄頂部」產品外形（單塊產品不得寫 step／neck）。
4b. **HEAD-SIDE LOCK（床頭櫃＝床頭旁；2026-12-25 r8.1 用戶定）**：SC01 鏡 prompt 必含 `HEAD-SIDE LOCK` 段；regex 檢查 prompt 不得出現「camera ... at the foot of the bed」（床頭櫃在此鏡為近景時）＋「cabinet ... closer to the camera than the bed」同時出現——此組合等於把床頭櫃搬到床尾（r8 A1/A2/A4/A6 漂移根因，已修）。床頭櫃永遠寫 `at the HEAD end of the bed right beside the headboard`；攝影機永遠站床頭端床頭櫃旁；男主坐床頭端床沿、女主站床頭櫃右側；任何一項不是即拒送。
4c. **首幀禁寬景（r8.1 2026-12-25 用戶定）**：過肩／特寫鏡 prompt 不得寫「opens on <Picture N>」，若 <Picture N> 是空景／站位鎖／寬景參考圖（SC01_BLOCKING、SC01_1_916 等），Tela 會真把該圖當首幀渲染再硬切去目標構圖 → continuityGate 報 `internalCut`（r8.1 A2 F5 60.9／A3 F2 21.6／B10 F5 69.1、A5 F6 11.1 已中招）。一律改寫成 `NO FIRST-FRAME WIDE SHOT — FRAME 1 IS ALREADY THIS EXACT … ANGLE (…)`，並明寫「<Picture N> is only the layout reference, NEVER the opening frame; no wide establishing shot, no cut, no jump at any frame」。 **4c-2（r8.1b）**：過肩／反打鏡亦不得寫「The first frame continues directly from the previous shot's last moment」——Tela 會真的先渲染上一鏡的寬景再硬切（A2 首投 F1–F10 寬景→F11 切 OTS，diffMax 63.3）。改寫成 `HARD CUT — ZERO CONTINUATION FRAMES …`，明寫上一鏡寬景／人物「not even for a single frame」。 **4d（r8.1c）**：文字已寫 NO FIRST-FRAME 仍反覆出現「前幾幀寬景／反打→硬切 OTS」＝站位鎖圖本身是寬景，Tela 以該圖當錨。解法：把 OTS 構圖的正確首幀（自視頻原幀抽全分辨率，或 image_edit 去除重複人物後）另存 `refs/SC01_BLOCKING_OTS*.PNG` 取代該鏡 refs 內的 `SC01_BLOCKING.PNG`；prompt 的 `<Picture 5>`／`SCENE BLOCKING LOCK`／`HEAD-SIDE LOCK` 三段同步改寫為 OTS 站位（前景只留過肩背影，明寫 never face-on / never duplicated），auditIntegrityCheck 以 `sc01_blocking*` 前綴認可。A2 四投、A3 二投、A5 二投（r8.1c）皆因此改錨。若只把錨圖放 refs（軟錨）仍出現前奏寬景（A2 四投 F1–F10 仍是 C02 獨坐寬景、F11 才硬切，diff 60.1），須改硬錨：`shotQueue --stage first --code <鏡> --force --noChain --firstFrame refs/SC01_BLOCKING_OTS*.PNG`（錨圖＝本鏡正確 OTS 首幀，非上一鏡尾幀，不會有首錨 bleed；A2 五投 job 7fbb1606 首幀即 OTS，gate PASS med 2.66／max 5.8）。**r13（2026-12-26）起**：錨圖一律用 `SCxx_CAM_A`／`SCxx_CAM_B`（由俯視圖＋A／B 白模圖渲染，唔再派生 OTS 錨圖），不得再由舊片抽格；錨圖本身必須過 sceneAssetAudit（壁燈全程亮、唯一床頭櫃貼床頭、牆插在燈下、A／B 180° 對角）先可入庫。
5. **blocking 段存在**：SC01 鏡 prompt 必須含 `SCENE BLOCKING LOCK` 段（唯一床頭櫃／唯一壁燈／唯一牆插面板／唯一百葉窗／床左／不鏡像／C01/C02 站位）＋ `auditRequirements.json` 該鏡 `blockingLock:true`；B9–B12 另加 `plugOrientation:true`。
6. **出圖即驗（送 Tela 後第一幀）**：job 完成第一時間抽首／中／尾幀對照 `SC01_BLOCKING.PNG`（家具逐件清點）與 `PR01_plugged_outward.png`（插腳面貼牆、端口面朝外、線由朝外面先朝外再下垂）；一見放寬立即重抽，不等 T-008。
7. **失敗回退規則**：若同一鏡同類漂移連續 2 次重抽仍出現，停手回退改 prompt／鎖定圖（或補參考圖），不得第 3 次盲抽；改完上游（P-001 使用狀態錨點／T-003 action／T-004 產品鎖圖）再送。

## 參數與指令（完整見 `references/cliReference.md`）

| 階段 | 預設 | 說明 |
| --- | --- | --- |
| 一采 | `Ref2VA`／`0.5 MP`／依使用者比例；每鏡自己的 refs 決定該鏡是否用圖或純文字 | **逐鏡 refs（含路人／群眾鏡必須 0 張主角參考圖）**：同段固定一個 storyboard job，`shots[].refs` 每鏡獨立（含本鏡白模 `<Video 1>`）；問題鏡 `--code A5 --force` 單鏡重抽 |
| 一采用戶確認 | 全片 `master_first.mp4`（交付副本 `T-007\delivery\master_first_labeled.mp4`） | 一采全 PASS→`shotConcat --stage first --segment all`→發帶鏡號副本用戶確認→`shotQueue --approve first --note "…"`；未確認不得二采 |
| 二采 | 整段 canvas 精修（來源＝該段一采母版 `A_first.mp4`） | `--stage second --auto`（一采確認有效才執行）；問題鏡 `--code A5 --force`（來源＝該鏡 `A5.mp4`） |
| 二采用戶審批 | 全片 `master_second.mp4`（交付副本 `T-007\delivery\master_second_labeled.mp4`） | 二采全 PASS→`shotConcat --stage second --segment all`→發帶鏡號副本用戶審批→用戶說通過→`shotQueue --approve second --note "…"`；未通過不得超分 |
| 超分 | 整段放大（來源＝該段二采母版 `A_second.mp4`） | `--stage upscale --auto`（二采確認有效才執行）；問題鏡 `--code A5 --force`（來源＝該鏡 `A5_second.mp4`） |

常用指令（完整參數、LoRA／模型／顯存選項與全部範例見 `references/cliReference.md`）：

```bash
node T-telaPipeline/scripts/shotQueue.mjs --folder "<分支目錄>" --list
node T-telaPipeline/scripts/shotQueue.mjs --folder "<分支目錄>" --stage first --auto
node T-telaPipeline/scripts/shotQueue.mjs --folder "<分支目錄>" --stage first --code A5 --force
node T-telaPipeline/scripts/shotConcat.mjs --folder "<分支目錄>" --stage first --segment all
node T-telaPipeline/scripts/shotQueue.mjs --folder "<分支目錄>" --approve first --note "用戶確認一采整段"
node T-telaPipeline/scripts/shotQueue.mjs --folder "<分支目錄>" --stage second --auto
node T-telaPipeline/scripts/shotQueue.mjs --folder "<分支目錄>" --stage second --code A5 --force
node T-telaPipeline/scripts/shotConcat.mjs --folder "<分支目錄>" --stage second --segment all
node T-telaPipeline/scripts/shotQueue.mjs --folder "<分支目錄>" --approve second --note "用戶通過二采整段"
node T-telaPipeline/scripts/shotQueue.mjs --folder "<分支目錄>" --stage upscale --auto
node T-telaPipeline/scripts/shotConcat.mjs --folder "<分支目錄>" --stage upscale --segment all
```

## 時域去拖影（Temporal Latent Upscaler）— 僅 T-008 審計後的「單鏡修復」工具，不是流水線階段

> 定位（2026-12-23 用戶明確要求）：時域去拖影是**修復工具**，不是 T-007 抽卡／一采／二采／超分的正常階段；**預設一律關閉**（WebUI `/api/models` 已不再預設帶 `temporalUpscaler`），不得在抽卡或常規生成時主動加上 `--temporal-upscaler`。

- **何時才用**：只有 **T-008 逐鏡審計**在 Step 4 第 9 項「畫面技術瑕疵」明確判出該分鏡因**快速運鏡／快速動作**出現**殘影／拖影／鬼影**，或**因動作過快而變形**（需要修復該分鏡）時，才單獨對該分鏡啟用時域去拖影修復；正常分鏡不得預防性使用。
- **★ 適用範圍鐵律（2026-12-25 用戶定，強制；`temporalAv.mjs` 的 `detectVfxPrompt` 已做守衛）**：時域去拖影**只修「快速運鏡／快速動作」的殘影、拖影、鬼影**（whip pan／快速搖鏡／快動作拖尾）。**爆炸、煙塵、粉塵、粒子、火光、碎片、CG 等 VFX 特效鏡頭一律禁止 `--temporal`**——特效是逐幀生成的畫面內容，模型修不了；強行修會把特效修壞（A9 實測：爆炸只剩第 52 幀 1 幀、53 幀泛綠、54–56 幀人物完好復原）。特效鏡頭有殘影／拖尾 → 改走普通一采單鏡重抽 `shotQueue.mjs --stage first --code <鏡> --force`（**不帶 `--temporal`**，必要時先改提示詞／負面詞）或回報用戶。守衛：`shotQueue --temporal` 與 `temporalRepair.mjs` 會先讀該鏡 `promptFile`，命中 VFX 詞（explosion／blast／dust cloud／powder cloud／particles／debris／flames／smoke／shockwave／爆炸／煙霧／粉塵／粒子／火花…）即拒絕（exit 1，`--dryRun` 亦攔）；`AUDIO LOCK` 音效模板句及 `no explosion／never smoke／無煙霧` 等否定說法不算命中，`negativePromptFile` 不參與判斷。
- **怎麼修（已接線，單鏡自動修復）**：只修該分鏡（不重跑整片，一采 Ref2VA 單鏡重抽 + 時域去拖影）——
  - T-008 自動入口（推薦）：`node T-telaPipeline/scripts/temporalRepair.mjs --folder "<分支目錄>" --codes A5 --motion auto_adaptive_4x`（逐鏡自動呼叫 shotQueue，完成後自動封存舊審計、重跑 prepareAudit.py 證據、寫 `T-008/temporalRepairLog.json`）。
  - 直接入口：`node T-telaPipeline/scripts/shotQueue.mjs --folder "<分支目錄>" --stage first --code A5 --force --temporal auto_adaptive_4x [--temporalSteps 1|2] [--temporalModel <stem>]`。
  - **音軌鐵律（2026-12-25 用戶定，`temporalAv.mjs` 已接線；違反任一步即拒絕交付）**：殘影修復**不得改動原鏡頭音軌**，固定五步——
    1. **剪出有問題的鏡頭**：把目前 `T-007/<code>.mp4` 快照到 `T-007/temporal_src/<code>_<stamp>_src.mp4`；
    2. **分離畫面與音軌、保留原音軌**：`ffmpeg -vn -map 0:a:0 -c:a copy` → `<code>_<stamp>_orig.m4a`（原音軌位元流，零重編碼）＋ `-an -map 0:v:0 -c:v copy` → `<code>_<stamp>_orig_video.mp4`；量出原音軌秒數 `audioSec`，`audioFrames = round(audioSec × 24)`；對齊目標 `targetFrames = 分鏡幀數 item.frames`（原音軌本就屬於該時段，`audioFrames` 與其差 ≤1 幀屬 AAC 顆粒度；差 >1 幀會寫警告）；
    3. **只把畫面做殘影修復**：時域去拖影照常由 `shotQueue --temporal` → `telaGenerate 抽卡 --temporal <motion>` 生成，但**只取修復輸出的畫面軌**，引擎自己生成／拉伸／截斷過的音軌一律丟棄（TELA 0.5.26 實測：引擎把時間軸膨脹後直接截前 N 幀，畫面重複＋音軌被壓縮 1.7x，不可信）；
    4. **修復後畫面時長＝原音軌長度**：修復輸出幀數若 ≠ `targetFrames`，用 `setpts=(PTS-STARTPTS)*k,fps=24`（`k = targetFrames / 修復幀數`）線性壓／拉並抽回剛好 `targetFrames` 幀（libx264 crf16 yuv420p）；已等長則畫面 stream copy；校驗合成後幀數＝分鏡幀數、音軌時長與原音軌誤差 ≤0.08s，否則拒絕交付；
    5. **合成**：`-map 0:v:0 -map 1:a:0 -c:v copy -c:a copy -movflags +faststart` → `T-007/temporal_src/<code>_<stamp>_av.mp4`，再寫入 `T-007/<code>.mp4` 交付（此後才可由 `shotConcat` 拼進整片母版）。
    - 明細寫入 `shotQueue.json` → `stages.first.repair.av`（`srcSnapshot`／`audioFile`／`audioSec`／`targetFrames`／`framesBefore`／`framesAfter`／`conformMode`／`audioDurationAfterSec`／`outFile`）與 `T-008/temporalRepairLog.json` 的 `av`；缺 `repair.av` 的殘影修復視為舊流程，`temporalRepair.mjs` 判失敗。
    - 手動重建／除錯：`node T-telaPipeline/scripts/temporalAv.mjs --src "<問題鏡>.mp4" [--repaired "<修復輸出>.mp4" --out "<合成>.mp4"] [--videoDir "<T-007>"] [--code A9]`（不帶 `--repaired` 只做分離並輸出 JSON 摘要）。
  - `shotQueue` 會自動停用前後幀錨點（引擎守衛禁止 `--temporal-upscaler` 與 firstFrame／lastFrame、二采、空間放大、canvas、facefix、RefMod 同用），`telaGenerate 抽卡 --promptFile ... --temporal <motion>` 會把 `temporalUpscaler: {model, motion, steps}` 放進 WebUI `/api/jobs` 請求；`motion` 按審計判斷：`auto_adaptive_4x`（預設，按運動量自適應膨脹）、`auto_adaptive_3x|auto_adaptive_2x`、`full_2x|full_3x|full_4x`（固定膨脹）。
  - 只支援**一采**單鏡修復：二采／超分階段（`--stage second|upscale`）不可用 `--temporal`（引擎守衛）；若在二采後才發現殘影，退回一采帶時域修復重抽該鏡，再按 Gate 走二采。
  - 修完後：`shotQueue` 自動把舊版本入 history、撤銷 approvals、**只清該鏡自己的下游段（一采一改：其他鏡二采保留）**、封存舊審計並重跑 `prepareAudit.py` 證據；必須重跑 T-008 逐幀複審 PASS，若母版已存在須重新 `shotConcat --stage first --segment all` 合成並重新發用戶確認。
- **模型**：`D:\models\h3_temporal_models\minimax_h3_temporal_upscaler_4x_desmear_v3_bf16.safetensors`（由 `/api/models` 的 `temporalUpscalers` 分類解析）。它與空間放大 `D:\models\latent_upscale_models\minimax_h3_latent_upscaler_3d_fp16.safetensors` 是**兩種不同功能、不同模型**（時域去拖影 vs 空間放大），不可混用。
- **參數**：`telaGenerate` 新增 `--temporal <motion>`、`--temporalSteps <1|2>`（預設 2）、`--temporalModel <stem>`；預設關閉，只有明確傳 `--temporal` 才會在請求加 `temporalUpscaler`。
- **為何是「膨脹 + 1–2 步重採樣」**：模型本身是蒸餾的時域潛空間放大器——先用時域網絡（motion warp／deghost bridge／windowed 3D attention／c16 motion refiner）把 stage-1 latent 時間軸按運動量膨脹 2–4x，再用 **1–2 步低步數 DiT 重採樣**（`steps=2`：σ 0.80→0.42→0；`steps=1`：0.75→0）精修膨脹出來的 token（遮罩凍結原始 token，非整片重繪）。**⚠ 實測（2026-12-25，TELA 0.5.26 本地 fork，A9 56 幀 + 73 幀 CLI 兩組一致）**：目前引擎 decode 把膨脹後的時間軸**直接截前 N 幀**（沒有按 hold map 還原時間軸），畫面出現大段重複幀＋動作被推後（爆炸由 frame 43 推至 frame 51），音軌被拉伸後截斷（1.745x 壓縮、語音 1.64s→0.94s）；且 `D:\tela` 源碼已刪無法修引擎。所以**引擎輸出的音軌一律不可用**，必須走上面的「音軌鐵律」：保留原音軌 → 只取修復畫面 → 畫面時長對齊原音軌 → mux；`auto_adaptive_*` 是非均勻膨脹，線性 `setpts` 只能對齊總時長、不能還原正確時序（必要時改用 `full_2x|full_3x|full_4x` 固定膨脹再由步驟 4 壓回）。
- **成本提醒**：本機 RTX 3070 Ti 8GB 全片跑一次約 10–13 分鐘（遠慢於常規渲染），所以只作按需修復。
- **修復後**：必須重跑 T-008 對該分鏡複審（確認殘影／變形消失且無新瑕疵）；若該分鏡已進入已審批母版，須重新合成母版並重新發用戶確認，不得靜默替換已批母版。
- 報告：`D:\Los-TELA-WebUI-Windows\TELA-時域去拖影接入評估.md`、`D:\Los-TELA-WebUI-Windows\TELA-時域去拖影_B路線植入設計.md`

## Projects 同步（完成後必做）

每次生成 run 完成後（先 `pull` 如未做，然後 `sync`）：

```powershell
# cwd = D:\Los-TELA-WebUI-Windows
node skills\T-telaPipeline\scripts\projectsSync.mjs sync --path "<productSlug>/<videoSlug>/T-007" --message "T-007：<productSlug>/<videoSlug> 逐鏡生成"
```

回傳 `ok:true` 且 `pushed:true` 才在回報中寫同步成功；同步 commit 短碼與連結要寫入回報。未同步（`pushed:false`／認證失敗）要如實報告，不得當完成。大檔 >100MB 先壓縮或 Git LFS。

## 完成後回報格式

```text
任務 ID：<id>
狀態：completed
輸出影片：<絕對路徑>
分鏡獨立影片：<各鏡路徑，若有>
耗時：<時間>
```

並附上可點擊的成片連結：

```markdown
[成片](computer:///<絕對路徑>)
```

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

## 共用 TELA 隊列安全（telaQueueGuard，2026-12-26 用戶定）

- 全機共用一個 TELA WebUI 隊列（`http://127.0.0.1:3002`）：技能只可以 `POST /api/jobs` 正常排隊、輪詢自己提交嘅 job；**禁止** `/api/jobs/:id/cancel`、`DELETE /api/jobs/:id`、直連 `tela serve` 8765（`/v1/videos`、`/free`）、`taskkill`／重啟 TELA server 或 serve、改 TELA 設定。
- 技能改動後（commit／sync 前）必跑守門掃描：
  `node skills\T-telaPipeline\scripts\telaQueueGuard.mjs`
  或連鏡像目錄一齊掃：
  `node skills\T-telaPipeline\scripts\telaQueueGuard.mjs --root "D:\Los-TELA-WebUI-Windows\skills" --root "C:\Users\USER\.agents\skills"`
  退出碼 0＝PASS；1＝有違規（逐條列檔名／行號）。
- 2026-12-26 首次全量掃描：skills 目錄 751 個檔案，所有 T／G／R／P／S 技能腳本只用到 `/api/jobs`（GET／POST 及 second-pass／upscale）、`/api/models`、`/api/face-mask`、`/api/uploads`、`/api/health`，**冇任何 cancel／DELETE／直連常駐 serve／殺 TELA 進程／改設定** 嘅呼叫。
