# T-008 審計回饋修正閉環（V-002 → V-006 → 重新 T-007 → 複審）

本文件規範：T-008 審計報告出爐後，如何依問題清單回饋修正上游 V-002～V-006，再重新執行 T-007 並複審，直到成片達標。

## 1. 何時啟動

- T-008 已完成 `auditReport.html`、`auditReport.md`、`auditFindings.json`。
- **先報告、後詢問**：T-008 每次先提交審計報告（判定、統計、主要問題、報告連結），並詢問使用者「是否需要根據報告修正上游 V-002～V-006 並重跑 T-007？」。
- **只有使用者明確同意後**才啟動本閉環（修改上游、建立 `feedbackPlan.md`、重跑 T-007）；若使用者只要求報告，流程到報告結束，不動任何上游檔案。
- 出現 S0／S1 問題（S2 可視情況修，S3 可延後），且使用者同意修正。

## 2. 分支目錄與 V-002 分類對應

專案結構：`E:/projects/<repo>/<分支目錄>/V-001…T-009`（例如 `E:/projects/kuFeiShaCharger/alienScience60s/`）。

| 分支目錄（videoSlug） | V-002 技能 | timing JSON 檔名（範例） |
| --- | --- | --- |
| `alienScience60s`（或 `alienScience*`） | `v2-alienScienceCommerce` | `alienScienceTiming60s.json` |
| `ancient30s`（或 `ancient*`） | `v2-ancientCommerce` | `ancientTiming30s.json` |
| `shortDrama15s`（或 `shortDrama*`） | `v2-shortDramaCommerce` | `shortDramaTiming15s.json` |

若無法從目錄名判斷，查看 `<分支目錄>/V-002/` 內的檔名或 HTML 報告標題；V-001 永遠在 `<repo>/V-001/`。

## 3. 各層產物與檔案

| 層 | 主要檔案（`<videoSlug>` 內） | 機檢／渲染腳本 |
| --- | --- | --- |
| V-001 | `<repo>/V-001/productDecomposition.md`、`productReport.html`、`assets/` | `node P-productAnalysis/scripts/renderReport.mjs <V-001目錄>` |
| V-002 | `V-002/<分類>Script<D>s.md`、`<分類>Timing<D>s.json`、`<分類>Report<D>s.html` | `node V-002-<分類>/scripts/timingCheck.mjs <timing.json> --markdown`；`node V-002-<分類>/scripts/renderReport.mjs <script.md>` |
| V-004 | `V-004/assetExtraction.md`、`assetReport.html` | `node v4-assetExtraction/scripts/renderReport.mjs <V-004目錄>` |
| V-003 | `V-003/storyboard<D>s.json`、`storyboard<D>s.md`、`storyboardReport<D>s.html` | `node v3-storyboard/scripts/shotCheck.mjs check <分支目錄>/V-003`；`node v3-storyboard/scripts/renderReport.mjs <storyboard<D>s.json>` |
| V-005 | `V-005/videoPrompts<D>s.json`、`videoPrompts<D>s.md`、`videoPromptsReport<D>s.html` | `node v5-videoPrompts/scripts/segmentCheck.mjs check <videoPrompts<D>s.json>`；`node v5-videoPrompts/scripts/renderReport.mjs <videoPrompts<D>s.json>` |
| V-006 | `V-006/qcReport.json`、`qcReport.md`、`qcReport.html`、`telaAssets/prompts/a–e.txt、np.txt`、`telaAssets/refs/1–9.PNG`、`telaAssets/telaAssetManifest.json` | `node v6-qualityCheck/scripts/organizeAssets.mjs <repo目錄> <videoSlug>`；`node v6-qualityCheck/scripts/qcCheck.mjs <repo目錄> <videoSlug>`；`node v6-qualityCheck/scripts/renderReport.mjs <qcReport.json>` |
| T-007 | `T-007/<jobId>.mp4`、`<jobId>_shot_XX.mp4`、`T-007-report-<jobId>.html`、`report.html` | `node T-telaPipeline/scripts/telaGenerate.mjs 試片 --repo "<分支URL>" --aspect <比例> --duration <秒>` |
| T-008 | `T-008/auditReport.html`、`auditReport.md`、`auditFindings.json`、`feedbackPlan.md`、`rounds/round<N>/`、`localRegen/` | `py -3 T-telaPipeline/scripts/prepareAudit.py --jobId <新ID> --folder "<分支目錄>" --projectDir "<分支目錄>"`；`node T-telaPipeline/scripts/renderAuditReport.mjs --auditDir "<分支目錄>/T-008"`；`node T-telaPipeline/scripts/localRegenConcat.mjs --videoDir "<分支目錄>/T-007" --baseJobId <舊jobId> --replace <K>=<新段mp4>` |

## 4. 問題 → 修正層級對照表

| 審計問題類別（`auditFindings.json` 的 category／面向） | 主要修正層 | 次要連動層 | 修正方式 |
| --- | --- | --- | --- |
| 廣告法絕對化用語、誤導性宣稱、台詞不符產品事實 | V-002（改台詞）→ V-005（`<d>` 台詞同步）→ V-006（`a–e.txt`） | V-003（分鏡台詞逐字） | 修改＋機檢＋重渲 |
| S1 鉤子、敘事結構、時長節奏、對白填充率 | V-002 → V-003 → V-005 → V-006 | V-004（新增角色／場景） | 重新生成（V-002 選版定稿後往下重跑） |
| 角色造型／服裝／髮型／膚色漂移（外星女長髮、制服款式） | V-004（角色卡與 CN／EN 提示詞）＋ V-006 `refs` 參考圖 | V-003／V-005（角色描述與身份鎖） | 修正＋重新生成受影響鏡頭 |
| 人臉漂移／換臉（男生特寫） | V-004（角色錨點、真人感清單）＋ 參考圖 | V-003 首幀／V-005 H3 提示詞 | 修正＋重新生成 |
| 人物比例問題（身高、頭身比、身高差、與道具比例漂移） | V-004（補人物身高比例鎖）→ V-003（每鏡鎖比例）→ V-005（提示詞與反向提示詞） | V-002（若涉及人物設定描述） | 修正＋重新生成受影響鏡頭 |
| 同鏡重複人物（分身／雙胞胎） | V-005（負面提示詞 duplicate character／twin／two identical copies／second same person）→ V-003（單人主體） | V-004（角色鎖） | 修正＋重新生成 |
| 同角色不同尺度分身／自己跟自己對話（正常版＋縮小版同框對話） | V-002（刪除自我對話台詞、台詞表 speaker 校正）→ V-003（單人主體、禁止雙尺度同框）→ V-005（負面提示詞 same character twice at different scales／two versions of same person／self conversation） | V-004（角色比例鎖） | 修正＋重新生成（涉及全片微觀段時整片重跑） |
| 手部／局部特寫膚色或袖口不屬於該角色（外星人動作配人類膚色手） | V-004（角色卡補手部膚色／袖口鎖）→ V-003（手部動作歸屬 `handOwner`）→ V-005（提示詞 violet-blue fingers／human hands＋負面提示詞 human skin hand on alien／peach skin hand／wrong skin color hand） | V-006 `refs`（手部參考） | 修正＋鏡頭級重抽／人臉修復 |
| 場景位置錯位（床頭櫃 vs 床）、道具跨家具、家具不合理（床掛牆、家具漂浮） | V-004（場景卡補家具平面圖與落地鎖、道具所在家具）→ V-003（每鏡 `characterPosition`／`propLocation`）→ V-005（提示詞寫明家具位置＋負面提示詞 bed on wall／floating furniture／charger on bed／pillow on bed） | V-006 `refs`（場景參考圖） | 修正＋重新生成受影響鏡頭 |
| 場景參考圖是微縮模型圖／鳥瞰／四宮格且被單獨當場景錨定（整段變玩具屋、30 秒後場景全錯） | V-004（以微縮模型推導家具平面圖／錨點，再依場景主視角提示詞重出主視角實拍圖）→ V-006（主視角圖替換 `refs/N.PNG`；微縮模型可保留為 V-004／V-003 布局參考，若進 refs 必須與主視角圖並用、manifest `sceneRefPolicy`／`requiredView: main`）→ V-005（`<Picture N>` 指向主視角圖＋「只取布局」限定句＋負面提示詞 miniature model／diorama／tilt-shift／toy set／dollhouse／bed mounted on wall） | V-006 `refs` 目視核對、V-003 `characterPosition`／`propLocation` | 素材重出＋受影響全段重跑 T-007 |
| 微觀穿越／轉場不連貫（人物憑空消失或出現） | V-003（進出場過渡鏡、尾幀狀態）→ V-005（轉場動作與首尾幀承接） | V-006（首尾幀參考） | 修正＋重新生成 |
| 微觀世界表現方式錯（把主角縮小、縮小後變形、角色尺度前後不一） | V-002（S4 微觀定義改 POV／放大內部結構）→ V-004（微觀場景卡改「放大內部結構」）→ V-003（微觀鏡頭改 POV／微距，不縮小人物）→ V-005（提示詞＋負面提示詞 miniature people／tiny human／shrunk characters／chibi／deformed tiny face） | V-006（參考圖與 QC14） | 屬創作方向變更：重寫 S4 提示詞後**整片重跑**（抽卡），不可只局部重抽 |
| 專有名詞／縮寫讀音錯（3C 讀成 CC、UL94-V0／PC/ABS／USB-C 讀法錯） | V-002（台詞表加「讀音」欄，3C 標「讀作三C」）→ V-005（`<d>` 標註讀音，如「3C（讀作三C）」） | V-006（`a–e.txt` 同步）→ T-008（音訊回聽／ASR 複核） | 修正＋重新生成受影響鏡頭（音軌需重生成） |
| 特效語義錯誤（發熱誤用著火、漏電爆炸等） | V-003（特效描述）→ V-005（特效與負面提示詞 flames／fire／smoke／burning／charred／explosion） | V-001（事實邊界） | 修正＋重新生成 |
| 台詞說話人歸屬錯配（外星人台詞被男主說出） | V-002（台詞表 speaker）→ V-003（speaker／characters／鏡頭主體）→ V-005（`<d>` 歸屬與鏡頭主體） | V-006（`a–e.txt` 同步） | 修正＋重新生成 |
| 電器／充電器使用錯誤（插腳未入牆插、線接錯接口） | V-001（產品鎖：插腳／接口位置）→ V-004（產品／道具卡）→ V-003（分鏡動作）→ V-005（提示詞與負面提示詞 floating plug／cable from plug side／cable from bottom） | V-002（台詞若描述使用方式） | 修正＋重新生成 |
| 外星人外觀與參考圖不一致、外星人真人感不達標 | V-004（角色卡與材質提示詞）＋ V-006 `refs`（以參考圖為準）→ V-005（身份與真人感描述、負面提示詞 plastic／rubber toy／doll／CGI／3D render／wax figure） | V-003 首幀提示詞 | 修正（必要時重出參考圖）＋重新生成 |
| 場景布局、光線色溫、道具外觀／數量（排插、第二充電器） | V-004（場景／道具卡與提示詞）＋ V-006 `refs` | V-003／V-005（場景與道具描述、反向提示詞） | 修正＋重新生成 |
| 產品外觀、Logo、插腳、USB-C、只出一件 | V-001（產品鎖事實）→ V-004 → V-005 反向提示詞 → V-006 `refs` | V-002（台詞不得改包裝） | 修正（如事實有誤先改 V-001） |
| 分鏡鏡號、時間軸、鏡頭語言八項、相鄰鏡差異、跨鏡銜接 | V-003 | V-005（分段與提示詞同步） | 修改／重新生成 |
| 特效因果、物理規則、微觀尺度、比例錯誤、光線跳變 | V-004（物理設定）→ V-003（分鏡動作）→ V-005（H3 detailed_description 與 soundscape） | V-002（原理台詞） | 修正提示詞＋重跑 T-007 |
| 音效／環境音／對白／口型／BGM 缺失或錯誤 | V-005（`overall_soundscape`／`<d>`）→ V-006 | V-002（台詞時長） | 修正＋重跑 T-007 |
| 音訊響度、True Peak、削波、母帶 | T-009 後期 loudnorm | — | 後期處理（不需重生成） |
| 素材缺口、命名、`a–e.txt`／`np.txt`、`telaAssets` 對應 | V-006（organizeAssets） | V-005（`<Picture N>` 引用） | 修正＋重跑 T-007 |
| 風格 CG 感／質感不符、真人質感分數不足 | V-004（提示詞真實感與參考圖）＋ V-005 | V-003 首幀提示詞 | 修正＋重新生成 |
| 表演、微表情、台詞口型 | V-002（台詞與情緒節拍）＋ V-003（表演欄位） | V-005（H3 動作與表演描述） | 修正＋重新生成 |
| 電影感缺失（無理由運鏡、光貼背景、焦點亂跳、動作重播、跳軸、擬音錯位） | V-003（`references/cinematicGrammar.md` 鏡頭卡：動機運鏡／前景分層／交互光／微動作／動態焦點／動作中段切／軸線／sfx） | V-005（`references/cinematicPromptRules.md` 提示詞與 `overall_soundscape`） | 修改＋鏡頭級重抽（Ref2VA；FL2VA 已移除） |

> 原則：**問題在哪一層產生就從哪一層修**；只要上游改了，下游必須同步更新（台詞改→V-003 逐字同步→V-005 `<d>`→V-006 `a–e.txt`）。

## 5. 修正模式與範圍決策

| 模式 | 適用 | 做法 | 重跑 T-007 範圍 |
| --- | --- | --- | --- |
| 修改 | 文字、提示詞、鏡頭語言、soundscape 描述可直接改 | 改源檔 → 機檢 → 重渲 | 鏡頭級局部重抽（只重抽問題分鏡）＋合成（預設）；只有全片性文字改動才整片重跑 |
| 修正 | 角色／道具／場景設定或提示詞導致局部視覺錯誤 | 改 V-004 設定與參考圖 → 同步 V-003／V-005 → V-006 | **鏡頭級局部重抽（只重抽問題分鏡）＋合成（預設）**；跨全片才整片重跑 |
| 重新生成 | V-002 劇本結構、時長、台詞大幅改動 | V-002 重新出三版→選版定稿→V-003→V-004→V-005→V-006 | 依原指令整片重跑（抽卡／試片／成片） |
| 素材重出 | 參考圖缺失／錯誤（角色三視圖、場景、道具、產品） | 使用者依 V-004 提示詞重新出圖 → 更新 `V-006/telaAssets/refs/` → organizeAssets → qcCheck | 鏡頭級局部重抽＋合成；若影響全片參考一致性則整片重跑 |

## 5.5 局部重生成與合成（Local Regen & Concat）

> 只把有問題的鏡頭（T-007 的 15 秒分鏡段）修復或重新生成，其餘段保留，再合成新成片；不要一有小問題就整片重跑。

### 5.5.1 流程（鏡頭級，預設）

> 以 V-003 分鏡鏡頭為單位：例如第 11 秒有問題 → 只重抽 A 段第 11 秒的 SH06；第 36 秒有問題 → 只重抽 C 段第 36 秒的 SH15。只用該分鏡自己的提示詞與反向提示詞，不是整支視頻、也不是整個 15 秒段。

1. **時間戳 → 分鏡映射**：
   ```bash
   node T-telaPipeline/scripts/subShotPlan.mjs --branchDir "<分支目錄>" --at "11,36"
   ```
   輸出 `T-008/localRegen/subShotPlan.json`（`atSec`、`segmentLetter`、`shotId`、`shotOrder`、`startSec`、`endSec`、`durationSec`、`alignedFrames`、`alignedSec`、`promptFile`、`negativePromptFile`）與 `prompts/<shotId>.txt`（該鏡 `[Shot k]` 行＋角色／場景定義＋overall_soundscape）；反向提示詞用 `V-006/telaAssets/prompts/np.txt`。
2. **先修上游（只改受影響鏡）**：依第 4 節表改 V-002～V-006 對應鏡頭提示詞與素材（`a–e.txt` 的該 `[Shot k]` 行、`np.txt`、必要時 `refs/`），跑機檢與重渲；再重跑步驟 1 更新該鏡提示詞檔。
3. **抽前一鏡尾幀作新鏡首幀**：
   ```bash
   ffmpeg -y -ss <startSec-0.06> -i "<分支目錄>/T-007/<舊jobId>.mp4" -frames:v 1 -update 1 "<分支目錄>/T-008/localRegen/<shotId>_firstFrame.png"
   ```
4. **單鏡重抽（只生成該分鏡）**：
   ```bash
   node T-telaPipeline/scripts/telaGenerate.mjs 試片 --folder "<分支目錄>" --aspect <比例> \
     --duration <alignedSec> --promptFile "<分支目錄>/T-008/localRegen/prompts/<shotId>.txt" \
     --negativePromptFile "<分支目錄>/V-006/telaAssets/prompts/np.txt" \
     --firstFrame "<分支目錄>/T-008/localRegen/<shotId>_firstFrame.png"
   ```
   `--promptFile` 只送該鏡提示詞、不掃描 A–E；新片段在 `<分支目錄>/T-007/<新jobId>.mp4`。
   - **FL2VA 已移除（禁止使用）**：實測 FL2VA 生成人物嚴重漂移；T-007 已移除 `--fl2va` 與 FL2VA DiT 切換。連續 2–3 次單鏡重抽仍失敗時，回饋 V-004／V-003／V-005 修正提示詞與參考圖，或改用 `--onlyShot` 重抽整段（Ref2VA）。
   - **人臉問題用 Tela 人臉修復（不重抽整鏡）**：`node T-telaPipeline/scripts/telaGenerate.mjs 人臉修復 --folder "<分支目錄>" --source <舊jobId> --plan "<分支目錄>/T-008/localRegen/subShotPlan.json"`（只修該鏡、≤60 秒、`subShotConcat.mjs` 替回、原音軌保留）。
5. **合成（只替換該鏡時間區間）**：
   ```bash
   node T-telaPipeline/scripts/subShotConcat.mjs --videoDir "<分支目錄>/T-007" --baseJobId <舊jobId> \
     --plan "<分支目錄>/T-008/localRegen/subShotPlan.json" --regen SH06=<新片段mp4>[,SH15=<新片段mp4>] [--newAudio]
   ```
   - 保留原成片其餘內容，只把 `[startSec, endSec]` 換成新片段；新片段裁／補（凍結尾幀）到原區間長度，時間軸與原音軌不偏移；輸出 `<舊jobId>_subshotfix_N.mp4`（不覆蓋舊成片）＋`T-008/localRegen/localRegenReport.md/.json`＋`boundary_<shotId>_in/out.png`。
6. **複審**：
   ```bash
   py -3 T-telaPipeline/scripts/prepareAudit.py --video "<分支目錄>/T-007/<舊jobId>_subshotfix_N.mp4" \
     --folder "<分支目錄>" --projectDir "<分支目錄>"
   ```
   再逐幀審計並重渲報告（round N+1）。
7. **備選（整段／整片）**：整個 15 秒段都壞時才用 `--onlyShot <K>`＋`localRegenConcat.mjs`；劇本結構／時長大改或受影響段跨全片才整片重跑。

### 5.5.2 對齊規則（必檢）

| 項目 | 規則 | 檢查方式 |
| --- | --- | --- |
| 音軌格式 | 每段統一 48kHz 立體聲；新段音軌以 `apad` 補齊到影片長度，段邊界對齊、不截斷對白、無 click／爆音 | `localRegenConcat.mjs` 自動處理；`localRegenReport.json` 記錄 `audioMode` |
| 原音軌沿用 | 只改畫面、台詞與音效不變時加 `--keepOriginalAudio`，直接沿用原成片整條音軌，確保上下分鏡音軌完全一致 | `audioMode: "original"` |
| 上一鏡尾幀→新段首幀 | 重抽段以 `--firstFrame`（上一段尾幀圖）作首幀；段 1 省略或使用 V-006 `refs` 首幀 | 查看 `boundary_seg<K>_in.png`（左：上一段尾幀／右：新段首幀） |
| 新段尾幀→下一鏡首幀 | 新段尾幀需與下一段首幀視覺承接；差異明顯時把下一段一併 `--onlyShot K,K+1` 鏈式重抽，或加 0.2–0.5 秒轉場 | 查看 `boundary_seg<K>_out.png`（左：新段尾幀／右：下一段首幀） |
| 總時長 | 新舊成片時長差 ≤0.1 秒 | `localRegenReport.json` 的 `durationDiff` |
| 替換粒度 | 只替換問題分鏡 `[startSec, endSec]`；新片段裁／補到原區間長度，時間軸不偏移 | `subShotPlan.json`、`localRegenReport.json` 的 `replaces` |
| 人臉修復 | 人臉問題走 Tela `facefix`（單段 ≤60 秒）；只修該鏡區間再合成，不重抽整鏡 | `boundary_<shotId>_in/out.png`、`localRegenReport.md` |
| 其餘段 | 未受影響段保留原樣（畫面與音軌不動） | `localRegenReport.md` 分鏡段替換表 |

### 5.5.3 何時整片重跑（備選）

V-002 劇本結構／時長／台詞大幅改動、受影響段超過一半或跨全片、或連續段鏈式重抽成本高於整片重跑時，才用 `試片`／`成片` 整片重跑。
另：若問題屬**全局創作方向**（例如微觀世界表現方式由「縮小主角」改為「POV／放大內部結構」、角色手部膚色鎖、場景家具平面圖重畫），必須先改 V-002 → V-003 → V-004 → V-005 → V-006 並重跑機檢，再整片重跑 T-007；局部重抽只適用於個別鏡頭漂移。

### 5.5.4 分階段 Gate（T-007 ↔ T-008，不可跳過）

1. **Gate 1（一采後）**：T-007 `抽卡`（一采）→ T-008 審計 → 修復（單鏡重抽／人臉修復）→ 合成 → 複審 PASS。
2. **Gate 2（二采後）**：T-007 `二采 --source <Gate 1 修復後成片>` → T-008 審計 → 修復 → 複審 PASS。
3. **Gate 3（超分後）**：T-007 `超分 --source <Gate 2 修復後成片>` → T-008 最終審計。
未通過前一 Gate 不得進入二采／超分；`成片`（一采+二采+超分一鍵）僅在無需修復時使用。

## 6. 版本備份與固定檔名

- 下游 T-007／T-008 讀固定檔名（`a–e.txt`、`np.txt`、`refs/*.PNG`、`storyboard<D>s.json` 等），修正前先備份：
  ```text
  <分支目錄>/T-00X/versions/round<N>-<YYYYMMDD_HHMMSS>/<原檔>
  ```
- 修正後固定檔名指向最新版；舊版保留在 `versions/`，不覆蓋歷史。
- 舊成片（`T-007/<舊jobId>.mp4`）與舊報告保留；新成片以新 jobId 另存。
- 舊審計報告移到 `<分支目錄>/T-008/rounds/round<N>/`（`auditReport.html`、`auditReport.md`、`auditFindings.json`、`complianceHits.json`、`feedbackPlan.md`），再跑新一輪。

## 7. `feedbackPlan.md` 模板

寫在 `<分支目錄>/T-008/feedbackPlan.md`：

```markdown
# T-008 審計回饋修正計畫

- 專案：<repo> / <分支目錄>
- 來源成片：<舊 jobId>（T-007/<舊jobId>.mp4）
- 審計報告：T-008/auditReport.html（round <N>）
- 建立時間：<ISO>

## 修正項目

| Issue | 嚴重度 | 鏡／時間 | 問題摘要 | 修正層級 | 修正模式 | 目標檔案 | 機檢指令 | 狀態 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| ISSUE-001 | S1 | 鏡 2 F0001–F0220 | 外星女長髮長袍小精靈比例 | V-003→V-004→V-005→V-006 | 修正 | V-004/assetExtraction.md、V-005/videoPrompts60s.json、V-006/telaAssets/refs/1.PNG | renderReport / segmentCheck / organizeAssets | open |
| ISSUE-002 | S1 | 鏡 1 F0034–F0042 | 男生與枕頭消失 | V-003→V-005 | 修正 | storyboard60s.json、videoPrompts60s.json | shotCheck / segmentCheck | open |

## 執行順序

1. V-002（若需）：<修改內容> → timingCheck → renderReport
2. V-004：<修改內容> → renderReport
3. V-003：<修改內容> → shotCheck → renderReport
4. V-005：<修改內容> → segmentCheck → renderReport
5. V-006：organizeAssets → qcCheck → renderReport
6. T-007：重新生成（指令：…）→ 新 jobId：<id>
7. T-008：重新審計（round <N+1>）→ 結果：S0/S1/S2/S3

## 每輪結果

| Round | 成片 jobId | S0 | S1 | S2 | S3 | 判定 | 備註 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | <舊> | 0 | 5 | 6 | 5 | CONDITIONAL PASS | 初審 |
| 2 | <新> | ? | ? | ? | ? | ? | 修正後複審 |
```

## 8. 各層修正與機檢指令（在 `d:/Los-TELA-WebUI-Windows` 執行）

```bash
# 通用：<productSlug>／<videoSlug> 換成實際目錄；V-002 依分類換 V-002-<分類>（shortDramaCommerce／ancientCommerce／alienScienceCommerce），檔名依實際 timing／script 檔
# V-002
node V-002-<分類>/scripts/timingCheck.mjs "E:/projects/<productSlug>/<videoSlug>/V-002/<timing>.json" --markdown
node V-002-<分類>/scripts/renderReport.mjs "E:/projects/<productSlug>/<videoSlug>/V-002/<script>.md"

# V-004
node v4-assetExtraction/scripts/renderReport.mjs "E:/projects/<productSlug>/<videoSlug>/V-004"
node v4-assetExtraction/scripts/assetCheck.mjs check "E:/projects/<productSlug>/<videoSlug>/V-004/assetExtraction.md"

# V-003
node v3-storyboard/scripts/shotCheck.mjs check "E:/projects/<productSlug>/<videoSlug>/V-003/storyboard*.json"
node v3-storyboard/scripts/renderReport.mjs "E:/projects/<productSlug>/<videoSlug>/V-003/storyboard*.json"

# V-005
node v5-videoPrompts/scripts/segmentCheck.mjs check "E:/projects/<productSlug>/<videoSlug>/V-005/videoPrompts*.json"
node v5-videoPrompts/scripts/renderReport.mjs "E:/projects/<productSlug>/<videoSlug>/V-005/videoPrompts*.json"

# V-006（<productDir> <videoSlug>）
node v6-qualityCheck/scripts/organizeAssets.mjs "E:/projects/<productSlug>" <videoSlug>
node v6-qualityCheck/scripts/qcCheck.mjs "E:/projects/<productSlug>" <videoSlug>
node v6-qualityCheck/scripts/renderReport.mjs "E:/projects/<productSlug>/<videoSlug>/V-006/qcReport.json"
```

注意：

- V-006 `organizeAssets.mjs` 只複製已存在素材、不生成假圖；`refs/` 缺圖時必須由使用者先補齊（9 張齊備才投餵 Tela）。
- `a–e.txt` 與 `np.txt` 為固定檔名，修改後直接覆蓋（舊版已備份在 `versions/`）。

## 9. 重跑 T-007 與 T-008 複審

```bash
# 0s) 鏡頭級局部重抽（預設；例：11s 的 SH06、36s 的 SH15）
node T-telaPipeline/scripts/subShotPlan.mjs --branchDir "<分支目錄>" --at "11,36"
ffmpeg -y -ss 10.64 -i "<分支目錄>/T-007/<舊jobId>.mp4" -frames:v 1 -update 1 "<分支目錄>/T-008/localRegen/SH06_firstFrame.png"
node T-telaPipeline/scripts/telaGenerate.mjs 試片 --folder "<分支目錄>" --aspect 9:16 --duration 3.75 \
  --promptFile "<分支目錄>/T-008/localRegen/prompts/SH06.txt" \
  --negativePromptFile "<分支目錄>/V-006/telaAssets/prompts/np.txt" \
  --firstFrame "<分支目錄>/T-008/localRegen/SH06_firstFrame.png"
node T-telaPipeline/scripts/subShotConcat.mjs --videoDir "<分支目錄>/T-007" --baseJobId <舊jobId> \
  --plan "<分支目錄>/T-008/localRegen/subShotPlan.json" --regen SH06=<新片段mp4>

# 0a) 備選：整段（15 秒）重抽（整個分鏡段都壞時）
ffmpeg -y -sseof -0.06 -i "<分支目錄>/T-007/<舊jobId>_shot_01.mp4" -frames:v 1 -update 1 "<分支目錄>/T-008/localRegen/seg2_firstFrame.png"
node T-telaPipeline/scripts/telaGenerate.mjs 試片 --folder "<分支目錄>" --aspect 9:16 --duration 61.1 \
  --onlyShot 2 --firstFrame "<分支目錄>/T-008/localRegen/seg2_firstFrame.png"

# 0b) 合成（替換問題段、對齊音軌與首尾幀；只改畫面可加 --keepOriginalAudio）
node T-telaPipeline/scripts/localRegenConcat.mjs --videoDir "<分支目錄>/T-007" --baseJobId <舊jobId> \
  --replace 2=<新段mp4> --keepOriginalAudio

# 0c) 局部合成片複審（--video 指向新成片）
py -3 T-telaPipeline/scripts/prepareAudit.py --video "<分支目錄>/T-007/<舊jobId>_localfix_1.mp4" \
  --folder "<分支目錄>" --projectDir "<分支目錄>"

# 1) 整片重新生成（備選；背景執行，等待完成；比例與時長沿用原設定）
node T-telaPipeline/scripts/telaGenerate.mjs 試片 \
  --repo "https://github.com/fisherlo1995/kuFeiShaCharger/tree/main/alienScience60s" \
  --aspect 9:16 --duration 61.1

# 2) 新成片完成後，備份舊審計報告到 rounds/round1/，再重新準備證據
py -3 T-telaPipeline/scripts/prepareAudit.py \
  --jobId <新任務ID> \
  --folder "E:/projects/kuFeiShaCharger/alienScience60s" \
  --projectDir "E:/projects/kuFeiShaCharger/alienScience60s"

# 3) 逐幀審計並輸出第二輪報告
node T-telaPipeline/scripts/renderAuditReport.mjs \
  --auditDir "E:/projects/kuFeiShaCharger/alienScience60s/T-008"
```

> 若只是音訊響度／削波／BGM／封面問題，先由 T-009 後期處理（loudnorm、BGM、封面），不需要重跑 T-007；若涉及畫面（角色、比例、道具、光線、分鏡），必須重跑 T-007。

## 10. 收斂條件與回報

- **通過**：S0＝0 且 S1＝0；S2 已修復或逐條記錄原因並經使用者接受。
- **未通過**：重複步驟 7–8；每輪更新 `feedbackPlan.md` 的狀態與結果表。
- **回報內容**：每輪修正的 issue 與檔案、機檢結果、新舊成片 jobId 與路徑、最新 `auditReport.html` 連結、剩餘問題清單。

