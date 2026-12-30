# T 入口 Fast Preflight 生成前預檢＋六雷區合規審核（v1.10.0）

> 蒸餾自 `参考SKILLS\4-提示词库\導演Seedance提示詞\knowledge\08_FAST_PREFLIGHT.md` 與 `参考SKILLS\1-剧本\taishang-laojun\skills\taishang-laojun\references\compliance-check.md`。
> 定位：**T 技能（T-telaPipeline）的生成前入口門**。在 T-007 提交生成前，對實際會投餵的提示詞（T-005 逐鏡 H3／R-005 提示詞）與 TELA assets（T-006／R-005）跑一次；**唔係 T-005 的報告欄位，亦唔係 R 技能 R-005 預檢的複製品**。R 的預檢在 R-005 做，T 的預檢在 T-007 前做；兩邊都要過，一邊 PASS 唔可以代替另一邊。

## 0. 何時跑、讀什麼、寫到哪

| 情境 | 跑什麼 | 輸出 |
| --- | --- | --- |
| 首次入 T（Step 1／Step 1Z 前，未有 `T-007\preflightAndCompliance.json`） | **完整跑本文件**：A–F → 十道硬門 → 機械驗證 → 六雷區 | `<branch>\T-007\preflightAndCompliance.json`＋`.md` |
| 已有生成物、但預檢記錄缺失 | 先補跑完整預檢；結果只寫記錄，不因此重生成已存在成品 | 同上 |
| 提示詞／資產有改動（重抽前） | `local`：只查受影響項＋包絡硬門；若改動涉及全局風格／角色鎖／產品鎖，當作完整重跑 | 更新同一記錄（記新 `promptSha256`、`checkedAt`、`fixes`） |
| 只改一個字／一個錯別字（`micro`） | 只查入口差異與受影響鏡；包絡有變才重驗 | 更新同一記錄 |
| 恢復執行（已有 PASS 記錄且來源未變） | 核對 `promptSha256`／來源路徑一致即可沿用，不重跑 | 原記錄 |

**輸入優先序**：
1. 優先讀 `<branch>\T-005\videoPrompts*.json`、`.md`、`<branch>\T-006\telaAssets\`（`prompts\*.txt`、`refs\anchorSet.json`、manifest）。
2. 若 branch 是 G 系列（存在 `G-004\`）而無 T-005：讀 `<branch>\G-004\videoPrompts.json`、`h3Prompts.md`、`telaAssets\prompts\*.txt`、`telaAssets\refs\`，以及 `<branch>\G-002\script.json`、`G-002\storyboard.*`、`G-003\assets.json` 作對照。
3. 若 branch 是 R 系列（存在 `R-005\`）而無 T-005：讀 `<branch>\R-005\videoPrompts.json`、`h3Prompts.md`、`telaAssets\prompts\*.txt`、`telaAssets\refs\anchorSet.json`，以及 `<branch>\R-003\script.json`、`R-004\storyboard.*` 作對照。
4. 三套都無提示詞 → **STOP**，不可進 Step 1；如實報告缺 T-005、G-004 或 R-005，交回提示詞階段補齊，不得即場自創提示詞充當已通過。

**輸出位置**：`<branch>\T-007\preflightAndCompliance.json` 與 `.md`（`T-007` 目錄未存在時建立；只寫這兩個預檢檔，不碰既有生成檔）。`promptSource` 要寫實際讀取的檔案路徑清單；`promptSha256` 為所有讀取提示詞檔內容串接後的 SHA-256（可用 PowerShell `Get-FileHash` 逐檔記，串接列表即可；無需另寫腳本）。

## 1. A–F 白話預檢（對照實際提示詞／分鏡／TELA assets；不適用寫明原因）

- **A 銜接**：上一鏡實際結尾（人數、位置、手持物、朝向、狀態）與本鏡開場一致；新段／新場景用畫面重錨，不用「繼續／同上」代替；每鏡 `OUT` 與下一鏡 `IN` 對得上，R 系列逐鏡台詞／演出改動後亦已同步。
- **B 空間**：每鏡／每 CUT 有機位、畫面左右、前中後景；提示詞唔寫世界方位詞（世界方位只留策劃，提示詞只寫畫面投影）；機位在人物正前方時，他面對的東西不在身後；相鄰鏡／CUT 不越軸，連續移動同方向；視線按當前機位重算；同 scene 共用同一組場景錨點，站位／家具／光源方向一致。
- **C 人和物**：每個人、關鍵道具、場景都有實際參考圖或文字錨點；動作用到的東西有著落；匿名群演寫五官隨機／各不相同、人數寫死；場景圖朝向與使用鏡頭一致；每鏡 `refs` 只列本鏡實際使用（TELA 0–9 張），不四圖池、不列未用圖；含 `Cxx` 角色鏡必有 `Cxx.PNG`＋`Cxx_FACE.PNG`；產品只一件、包裝／接口／文字不被改動。
- **D 動作**：動作寫成可拍過程，停只因被擋／被抓／落空；每人開始體態＝上一鏡結束體態，體態變化在鏡頭內完成；出鏡的人有反應表演；打鬥／特效有物理因果與接觸點；唔把多步動作塞入短鏡；爆炸／粉霧吞沒鏡要符合 T-007 五鎖（起爆中心／時序／消失／音效／延續）。
- **E 戲**：群演反應前有看得見的原因；台詞照最新劇本（R 系列照已通過 `script.json`／`dialogueMap.to`），逐字不重複、不漏字、不改序；情緒／表演唔靠抽象形容詞堆砌。
- **F 技術**：T-005 存在時跑 `segmentCheck.mjs`（T5-G1–G18）並 PASS；TELA 逐鏡 `alignedFrames = 5 + 17k`、每段 ≤32 鏡（已移除 60 秒限制；≤32 鏡＝單一段 A 全片）且切在分鏡邊界、H3 六段齊、每鏡只有 `[Shot 1]`、無時碼、`<d>[Mandarin]` 台詞原文成對、CN／EN 台詞逐字一致、無字幕／水印／Logo／UI 衛生句在、負面詞不與正文打架；參考圖符合 TELA 限制。

## 2. 十道硬門（任一 FAIL 即不得進 Step 1；不適用寫 `N/A`＋原因）

### 2.1 包絡硬門
- **逐鏡 H3 Ref2VA 稿**：每鏡 `frames = 5 + 17k`（≥5 幀、24fps）；`alignedSec = alignedFrames / 24`；分段每段 ≤32 鏡（已移除 60 秒／1440 幀限制）、切點只在分鏡邊界；`segments[]` 覆蓋全部鏡不重不漏；H3 六段標題順序齊：`subject_definitions:`／`summary:`／`retention_analysis:`／`detailed_description:`／`overall_soundscape:`／`non_diegetic_music:`；每鏡只有一個 `[Shot 1]`、無時碼、`<d>` 成對且含語言標籤。
- **Seedance 2.5 段級稿（如有）**：目標版本／Tmax 已解析（2.0 ≤15 秒；2.5 ≤30 秒）；一行合法段標題＋依次五欄；每段字符、時長與需顯示時碼連續性合法；欄目只按獨占整行標題識別，正文引用的 `【欄目名】` 不計為額外欄目。

### 2.2 模型可見載荷門
逐句問：「刪除這句，是否會改變當前應生成的像素、動作、聲音、camera／時序、真實附件控制或技術衛生？」答案為否 → 該句不屬於模型提示詞。
- 直接攔截：素材數量／檔案管理、來源授權、分析取證、項目窗口、跨段依賴、驗收歷史、後期掛接、「哪些素材不作為生成輸入」等元說明；例如「本段獨立冷啟動／不依賴其他段落」「只使用下列素材／其餘由文字生成」「參考片僅作分析證據／不作為生成輸入」「授權 BGM 母帶後期掛接」。
- TELA `telaAssets\prompts\*.txt` 與 H3 提示詞只保留生成所需內容；素材用途寫在該參考自己的控制句，不另設管理彙總；分析-only 素材整句省略；後期-only 聲音留台賬，聲音欄只寫本鏡要生成的聲音或靜默；檢索來源、連結、證據分層不進提示詞。

### 2.3 冷啟動硬門
任取一鏡／一段都能重建：身份／聲線、服裝、地點／拓撲、道具歸屬與狀態、參考圖職責、開場動作相位、本鏡 OUT；每張參考圖有唯一主行；含 `Cxx` 鏡同時有 `Cxx.PNG`＋`Cxx_FACE.PNG`，角色鎖段（CN／EN）全片逐字一致；無「見上鏡」代替身份重錨。

### 2.4 Seedance 2.5 段級執行合同門（僅 2.5 多 CUT 段級稿；逐鏡 H3 Ref2VA 寫 `N/A`＋原因）
- 每個 2.5 獨立段在 `【運鏡與時間軸】` 內、`CUT 1` 前依次寫 `前提／核心關係／導演意圖／演員指令／對白規則` 五行；內容只屬本段。
- 導演意圖由劇本正史主動提出（本段戲劇功能、觀眾認知／情緒路徑、調度／攝影目的、關係／權力／信息 OUT）；不得轉述使用者、原片／原視頻、參考素材、提示詞工作流或模型需求。
- 演員指令可表演；對白在 CUT 準確觸發；缺任一行、意圖污染、做成第六欄目、塞進基礎風格、複製成逐 CUT 同義總則 → FAIL。

### 2.5 導演化門（`director-expand`／由劇本展開演出時）
- 原文省略的動作、表情、調度、分鏡、運鏡、焦點、反應、聲音不得誤判為禁止補充；每個劇情 beat 要編譯出角色目標／策略、可見動作與表情、雙方同步表演、空間關係變化、camera／edit／focus 證明、新可見狀態。
- 所有補充可追溯當前角色目標、空間、既有道具與劇情功能；保持原身份、台詞、關鍵事件與順序、因果、道具歸屬、關係事實與 OUT。`constrained-compile`／精確複刻／已驗收稿／`narrow-repair` 不得因此門被重新導演；不是導演化稿寫 `N/A`＋原因。

### 2.6 拓撲建立與 CUT 動態可重建門
- 新場景首個 CUT／首鏡用 camera 可見地標、主體關係、朝向與路線證明劇情所需拓撲；世界方位不進提示詞，只寫畫面投影。
- 多 CUT 段：每 CUT 有 `IN` camera／主體元組；camera 與主體分開的三維 PATH、旋轉與速度輪廓；前中後景順序；遮擋對象、覆蓋峰值與解除點；screen 投影／視差／focus；`OUT` 制動或運動交棒；只有 `locked-off camera` 可零 camera path。
- 逐鏡 H3 Ref2VA 無 CUT 者，以「單鏡空間拓撲＋鏡內運鏡路徑」核對，唔可以因無 CUT 而跳過；每次換機位或 camera／主體運動重算畫框；方向性道具可見面、功能方向與目標成立；畫外人物不誤列為可見。

### 2.7 主觀轉場與 CUT 本體門（僅多 CUT 段級稿；逐鏡 H3 寫 `N/A`＋原因）
- `CUT N` 數量＝真實剪切／setup 數量；同一 setup 內的 rack focus、match dissolve、overlay、double exposure 或狀態變化作為連續 BEAT，不偽增 CUT。
- 相同姿態／構圖跨時態轉換時凍結身份、world／screen 錨點、景別、肢體角度、camera／lens／framing，只改授權狀態變量；重影有出現峰值、消退終點，回到單一層。
- 每次真實切鏡有敘事理由＋視覺／動作／聲音接力。

### 2.8 容量因果門
- 對白按約 5.5 字／秒有最低容量；串行動作／camera／read／reaction／settle 不超鏡長；`17k+5` 對齊後仍要查「台詞＋停頓＋反應」是否塞得下。
- 每個接觸點留可讀的進入、接觸、雙方反作用與恢復；`≤2 秒` 接觸 CUT 只承載「已預載單次攻擊 → 一次接觸／格擋 → 立即雙方反作用」；超過一步的位移、取道具、完整蓄力、第二次接觸或穩定 settle 要前置、並行有證據或擴展窗口。
- 動作路線避開當前人物／家具占位，無穿越或瞬移；下一鏡 IN 從上一鏡 OUT 繼續，不重做已完成動作；活動道具在下一鏡不入鏡前要有落定、交接、被接住、離畫或明確去向；爆炸／粉霧吞沒按五鎖核對，延續鏡首幀已是爆炸後狀態。

### 2.9 表演幅度與關係反轉門
- 人物先接收到觸發，再發生可讀變化並留下 OUT 餘態；自然流露不強制改成壓制；收回的表情／動作有已成立前態；口型與嘴部表演對齊。
- 內心衝擊、外露幅度、生理能量、動作峰／決定點／情緒峰分開；有爆發時主要情緒峰及餘波落位；若後續接觸／後果才是情緒兌現，前面轉身／靠近不提前透支最高強度。
- camera 在關鍵變化時讀得到對應身體證據；WS 不虛構瞳孔／嘴唇／吞咽；哭笑波峰與呼氣、聲音對應並有恢復，峰後保留餘態；受傷、感染、醉酒或失神若無劇情恢復，不自動出現正常保護反射、協調步態或主動安慰／回抱。

### 2.10 聲音衛生門
- 台詞／OS／旁白位於對應鏡並指明說話者／對象／表演；環境／動作／生理聲音可歸因；保留無 BGM、無字幕／水印／亂碼、人物結構／身份穩定等技術衛生（項目另有 BGM 規格時以項目正史為準；生成提示詞唔寫後期 BGM 母帶掛接）。
- 台詞逐字對照 T-003／R-003（R 系列對照已通過 `script.json`）；不自行加旁白、不加畫外音、不改語序；ASR 通過不代表口型同步，有出鏡說話人仍要逐幀對位（後續 T-008 再審）。

## 3. 機械驗證入口（本機無腳本時如實記錄，不得聲稱腳本通過）

- T-005 存在：按舊版 T5-G1–G18 逐項手動核對（舊 T-005 屬已停用的 V 系列輸入，不再呼叫任何 V 系列腳本）；全部 PASS 才算機械項 PASS。
- R-005 來源：`node skills\R-remakeWorkflow\scripts\r-check-prompts.mjs "<branch>\R-005"`（如存在）；G 系列來源：`node "skills\剧本生成技能\G-剧情带货15秒技能\scripts\g-check-prompts.mjs" "<branch>\G-004"`；若已跑過，只核對結果與檔案未變，不重複跑同一驗證器。
- Seedance 2.5 段級稿（如有）：`python scripts/validate_prompt.py <提示詞.md> --version 2.5 --duration <n> --timeline timed|untimed --json`；交鋒稿 `validate_combat_prompt.py`；2.0 用 `--timeline untimed`。本機若無這些腳本，人工做同結構檢查並記「未提供腳本，人工檢查」，不得寫腳本 PASS。
- 腳本只檢機械項；空間、因果、表演、對白可讀性、素材控制、載荷污染仍按本文件人工核對。機械項任何 FAIL／未跑未記原因 → `preflight.result` 不得 PASS。

## 4. 六雷區合規審核（與 R 技能 R-remakeWorkflow 同一套判據）

邊界：只把話說準確、避開常見大雷，**不提供繞平台規則、打擦邊球或暗示違禁功效的改法**；平台細則會變，不保證 100% 過審，不替代官方規則或法務。覆蓋：T-005／R-005 的逐鏡提示詞、`<d>` 台詞、`onScreenText`、產品賣點、負面詞中的品牌／字幕描述、R-005 `telaAssets\prompts\*.txt` 的畫面文字與資產提示詞；T-002／T-003／R-003 劇本作對照。

1. **極限詞與絕對化承諾**：最（最好、最大、最強、最有效、全網最低）、第一、頂級、首選、絕對、100%、徹底、永久、萬能、一定有效、包過 → 收回有真實證據的範圍，講清適用條件或個人真實體驗。
2. **高危行業越界／超範圍功效**：普通食品、膳食營養、普通化妝品不得講醫療作用或超出類目功效（減肥、減脂、美白、祛斑、治病、預防、抗炎、助眠、調理代謝）；健康／醫療／金融理財／法律／考證不得刪必要限定與風險提示，不得承諾「穩賺不賠」「零風險」「躺賺」或下絕對化專業結論。
3. **虛構人設、官媒背書與無憑證促銷**：無資質不自稱醫生／營養師／資深律師／品牌研發／權威專家，不穿白大褂／聽診器製造專業錯覺；不借央視、電視台、國家級、權威機構認證背書；無真實依據或未按要求展示憑證，不喊「原價多少、過兩天恢復原價」「全網最低價」「X 大專利」。
4. **公域站外導流**：公域口播、字幕、封面、置頂評論、主頁簡介、背景圖及平台內粉絲群，不硬寫微信、加微、加 V、微信號、二維碼、掃碼、手機號、外部網址及諧音代稱；承接只走平台當前允許路徑（私信、官方組件、官方店鋪、平台合規群工具）。
5. **畫面、字幕、隱私與 AI 標識盲區**：字幕與封面同樣被機審，字幕不得比口播多寫敏感詞或誇大詞；避免缺乏依據的前後對比圖；拍攝／剪輯掃背景，避開國旗、敏感機構招牌、未授權商標、雜亂二維碼；非公眾人物不直接露真名、正面清晰照或聊天隱私，必要打碼脫敏；用了 AI 生成畫面／聲音／數字人，按平台要求勾選「AI 生成」聲明。
6. **搬運、未核實數據與爭議引戰**：不搬運他人視頻或裁剪影視綜藝而無實質二次創作；新聞事件、法案條款、金額與比例要核實並標出處，查不到數字不上口播也不上字幕；不借敏感社會事件蹭流，或刻意製造性別／地域／群體對立。

做法：先跑機械初篩（T-005 用 `segmentCheck.mjs` 的 T5-G10 `bannedWords`；R-005 用 `r-check-prompts.mjs` 可用則跑；`python scripts/compliance_linter.py 稿子.txt` 可用則跑；無則用人工詞表），再人工複核六雷區（含畫面、字幕、人設裝扮、前後語境與負面詞）。只列真有問題的地方：「原句或畫面 → 踩哪類雷 → 合規改法（保留原有信息，收回誇大與越界）」；整條方向撞死線（普通食品硬講療效、教人繞審核、虛構專家背書）→ 提醒換角度重寫，不做繞審核改法。官方來源：《廣告法》、市監總局《互聯網廣告管理辦法》、七部門《網絡直播營銷管理辦法》；抖音安全與信任中心 `https://95152.douyin.com`、巨量引擎／巨量學行業審核規則；微信視頻號創作者中心規則中心；小紅書創作服務中心規則中心／社區公約及蒲公英規範。

## 5. 預檢輸出與停止規則

寫入 `<branch>\T-007\preflightAndCompliance.json`（同步 `.md` 摘要）：
- `stage`: `"T-entry-preflight"`、`checkedAt`、`promptSource[]`、`promptSha256`、`promptFormat`: `"tela-h3-per-shot"｜"seedance-2.5-segment"｜"mixed"`；
- `a_f`：A–F 各項 `PASS｜FAIL｜N-A`＋原因；
- `hardGates`：包絡／載荷／冷啟動／2.5 合同／導演化／拓撲／CUT 本體／容量因果／表演反轉／聲音衛生逐項 `PASS｜FAIL｜N-A`＋原因；
- `mechanical`：跑了什麼、結果、未跑原因；
- `complianceReview`：六雷區逐項 `PASS｜FAIL｜NEEDS_HUMAN_REVIEW`＋`hits[]`（原句／畫面→雷區→改法）；
- `fixes[]`：修正項、位置、修正前後；`result`：`PASS｜FIXED｜FAIL`。

停止與復跑：
- 第一次 PASS 即記錄並停止，不線性重掃；`FIXED`＝有 FAIL／命中已修正並復檢 PASS，方可進 Step 1。
- FAIL → 集中修一次，只復跑失敗項＋包絡硬門；候選未改不得重跑同一驗證器；修完仍有 P0／P1 → `result: "FAIL"`，停止，不得提交 `shotQueue`，交回 T-005／T-006（或 R-005）修正後再驗。
- T 入口預檢 PASS 唔等於 T-008 審計；T-008 是生成後逐幀審計，兩者都要做，不可互相替代。
- PASS 後如改動提示詞／資產，更新 `promptSha256` 並按 §0 的 `local`／`micro` 規則重驗，不沿用舊 PASS。

## 6. 審計失敗陷阱預檢（Pitfall Gate，2026-12-27 v2.2.0 新增，必做）

> 全文：`references\auditFailureDigest.md` v1.0.0。把 `alienScience60sV2` r1–r13 的 T-008 FAIL 與用戶反饋蒸餾成 16 條生成前檢查（P01–P16），與 §1 A–F、§2 十道硬門、§4 六雷區、白模齊備檢查並列，**不可互相取代**。

逐條核實際會投餵的提示詞（`prompts/<code>.txt`、`h3Prompts.*`、`videoPrompts.json`）與 `refs`，結果寫入 `preflightAndCompliance.json`：

```json
"pitfallGate": {
  "items": [
    { "id": "P01", "name": "每鏡 stateLocks 齊", "result": "PASS|FAIL", "evidence": "檔案／原句", "fix": "FAIL 時寫修正" }
  ],
  "result": "PASS|FIXED|FAIL"
}
```

| ID | 檢查項（FAIL 先修上游再復檢） |
| --- | --- |
| P01 | 每鏡 `stateLocks` 齊：`phoneScreen`／`cable`／`newCharger`／`oldCharger`／`stripLit`（無關寫 `[]`） |
| P02 | 每鏡 `firstFrameState`／`lastFrameState`／`subjectInFrame[]`／`subjectNotInFrame[]`／`anchorRef` 齊 |
| P03 | 每鏡提示詞有 **FRAME-1 LOCK**＋**END-FRAME LOCK**（§5-H2 逐字句） |
| P04 | OTS 鏡有前景鎖句（前景聽者後腦／肩左下 1/4、首幀到末幀不離畫、腳架上鎖），分鏡含「過肩／越肩／OTS」 |
| P05 | `subject_definitions` 無可變狀態（屏幕亮／插牆／線接）——狀態只在本鏡 STATE LOCK 句 |
| P06 | 每鏡 refs：角色只含本鏡 `subjectInFrame`；場景錨圖只 1 張本角位（`SCxx_CAM_A` 或 `B`）；無 `SCxx_PLAN_*`／`clay`／其他角度 |
| P07 | 插牆鏡 refs 只給 `PR01_plugged_outward`（不給 clean），np 有 `exposed metal prongs` 等 |
| P08 | 每鏡 ≤1 個主動作、≤1 隻手主動；觸角動作寫「兩支都入畫」＋flick 次數與幀位；超過先拆鏡 |
| P09 | 台詞逐字＝`script.json`／`storyboard`；grep 錯字（`取去` 等）；易讀錯詞（3C／UL94-V0／PCABS／型號）已寫 `pronunciation` |
| P10 | 手機出現鏡的屏幕狀態句與 `stateLocks.phoneScreen` 一致；未通電前不得 `charging_icon`、不得藍光／通知 pill |
| P11 | 線材 ≤1 根且兩端寫清；無「拖板出線」「牆插面板出線」「雙線」 |
| P12 | `np.txt`／`globalNegativePrompt` 含 §5-H7 全清單（＋白模負面詞＋路人禁令） |
| P13 | 相鄰新角度／新主體鏡標 hard cut、不接首錨；只有同角度同主體連續鏡才接 `--firstFrame` |
| P14 | 音頻目標已寫（人聲約 −16 LUFS、true peak ≤ −1 dBTP、不削波、音效低於人聲 12 dB）＋有 `audioGate` 計劃 |
| P15 | 白模齊備（§0.6：審計前必須完整 Read 全部劇本＋全部分鏡＋站位鎖，並填 `whiteboxAudit.auditBasis`（`scriptFiles`／`storyboardFiles`／`blockingLockFiles` 存在、`readFullScript:true`／`readFullStoryboard:true`、三份閱讀摘要非空）；`whitebox_manifest.json`＋`whiteboxAudit.json` PASS；**2026-12-30 起另須 `blockingAudit.status="PASS"`＋逐鏡 `sceneVerdict`／`characterVerdict`／`verdict` PASS（`scriptBasis`／`storyboardBasis`／`sceneCheck`／`characterBlocking` 非空）＋證據格存在、`transitionAudit.status="PASS"`＋逐相鄰鏡轉接 PASS；未 PASS 不得送 `<Video 1>`（見 SKILL 鐵則 21）**）＋每鏡 `<Video 1>` 句 |
| P16 | 三處提示詞逐字一致（`videoPrompts.json`／`h3Prompts.*`／`prompts/<code>.txt`）＋ `promptSha256` 已更新 |

停止規則：`PASS` 或 `FIXED`（FAIL 項已修並復檢 PASS）才可進 Step 1；任何 P0／P1 未清 → `pitfallGate.result: "FAIL"`，停止，交回 T-003／T-004／T-005 修正。`§6 grep` 清單只是機械輔助，人工仍要逐句讀。T-008 任何 FAIL 修復時，先改上游對應欄位／鎖句再重抽。

