# 白模 previz 影片（whitebox-previz.v1）— R／G／T 共用規範

> 2026-12-27 用戶定：**渲染太慢，先用白模看機位、走位、時序，再進 TELA 渲染**。
> 本檔為白模 previz 的唯一規範；工具在 `T-telaPipeline/scripts/`（Blender 無頭 + Node 入口），R 技能、G 系列技能、T 技能共用同一支工具。
> ⚠ 與已廢止的「360° 白模環視影片／equirect 全景」無關：白模 previz 是**逐鏡頭、與成片同畫幅、同幀數**的灰盒預演影片，不做 360° 環視、不做 equirect。

---

## 1. 三個必做使用點

| # | 時機 | 是什麼 | 輸出目錄 | 幀數依據 |
|---|---|---|---|---|
| ⓪ | **R-004／G-003 場景資產之前（`sets` 按 Space Map 建好之後）**（R／G 共用） | **場景同源母版（`--clay`）**：由同一份 `previz.json` 的 `sets` 用 Blender 導出 正交俯視施工圖 `SCxx_PLAN_TOPDOWN.png`、標注圖 `SCxx_PLAN_annot.png`（CAM_A＝俯視圖左上角/西北→右下/東南；CAM_B＝右下角/東南→左上/西北＋站位 marks）、A／B clay 幾何真值 `SCxx_clay_CAM_A.png`／`SCxx_clay_CAM_B.png`（人眼 1.5m、水平平視、HFOV≈84°≈20mm、16:9 2048×1152）；**只作母版，不入 refs**；寫實空景錨圖 `SCxx_CAM_A`／`SCxx_CAM_B` 之後以 clay 為第一參考圖渲出（每 scene 只兩張入 refs） | `R-004/sceneAssets/`、`G-003/sceneAssets/`（`--out` 可指定；默認 `<previz.json 目錄>\scene`） | 每 scene 一組（不是逐鏡）；見第 7 節 |
| ① | **R-001 拆解＋原片資產圖之後**（R 技能） | **原片白模影片**：按 `R-001/teardown.json` 的 `shots[]`（鏡號／時間碼／鏡長／景別／運鏡／主體走位）用白模重現原片的機位、走位與時序，先看「原片結構白模」 | `R-001/whitebox/` | `teardown.shots[].startSec/endSec`（24fps 換算；每鏡一 clip） |
| ② | **R-004 資產圖全部生成並獲通過之後、R-005 之前**（R 技能） | **分鏡白模影片**：按 `R-004/storyboard.json`（逐鏡 `compositionLock`：景別／機位／角度／主體位置／視線／軸線／焦段）＋`R-003/script.json` 時間碼，用白模演一遍改編後的分鏡；**spec.shots 必須逐一覆蓋目標分鏡全部 shotId（`storyboardCoverageCheck.mjs` 硬閘，少一鏡即 FAIL）** | `R-004/whitebox/` | 每鏡 `frames = 5 + 17k`（與 R-005 `segments.json` 對齊後逐字一致） |
| ②' | **G-003 資產圖全部生成並獲通過之後、G-004 之前**（G 系列） | 同上（分鏡白模影片），先看白模再整理素材；**spec.shots 同樣必須覆蓋目標分鏡全部 shotId（少一鏡即 FAIL）** | `G-003/whitebox/` | 每鏡 `frames = 5 + 17k`（與 G-004 `segments.json` 一致） |
| ③ | **T-007 一采**（T 技能） | 逐鏡白模 clip 送入 TELA 當**參考影片 `<Video 1>`**（機位／走位／動作時序參考）；T 不另生成白模，只「使用」 | 由 `shotPlanLib` 自動從 `R-004/whitebox/clips/<code>.mp4`（或 `G-003/whitebox/clips/<code>.mp4`）接入該鏡 `refs`，再由 `shotQueue` 寫進同段一個 storyboard job 的 `shots[].refs`（逐鏡獨立，不退回逐鏡 job） | 與 segments.json 的 `frames` 相同（白模 clip 幀數＝該鏡生成幀數） |

> ②/②' 的「分鏡白模」＝**進 R-005／G-004 整理素材之前**的預演：先看白模確認機位、走位、時序無誤，再寫提示詞與 `telaAssets`；白模 clip 同時就是 T-007 的 `<Video 1>` 參考。

### 白模的目的與邊界
- 目的：**用最少時間（Workbench 灰盒，無貼圖、無 GI、無粒子）檢查**：景別／焦段、機位高度與角度、主體走位與朝向、道具位置、爆炸／粉霧等特效的起爆格與持續、逐鏡時長（幀數）。
- 邊界：白模**不是**成片美術、**不是**角色設計、**不是**場景錨圖（場景錨圖仍是 R-004／G-003／T-006 的**場景資產新流程 r15，只 A／B 兩角位**；而其施工圖／標注圖／clay 幾何母版正是由本工具 `--clay` 從同一份 `sets` 同源導出，見第 7 節）；白模**不取代**資產圖、不取代提示詞、不取代 T-008 審計。
- **禁止**：360° 全景／equirect；鏡像（左右反轉）；用白模 clip 當最終交付影片發用戶當「成片」；把白模 mp4 放進 `telaAssets/refs/`（那裏只放圖片參考素材；白模 mp4 一律留在 `whitebox/clips/`）。

---

## 2. 工具與命令

工具位置（所有技能共用，不要複製改寫）：
- `D:\Los-TELA-WebUI-Windows\skills\T-telaPipeline\scripts\whiteboxPreviz.mjs` — Node 入口：校驗 spec → 呼叫 Blender 無頭渲染 mp4（`--batch-size` 預設 8 鏡／進程；`--looks` 可加 depth／silhouette／line sidecar）→ ffprobe 驗幀數 → ffmpeg concat 拼 `whitebox_master.mp4` → 寫 `whitebox_manifest.json`（含 sha256、逐鏡耗時）；sidecar 寫 `looks/looks_manifest.json`。
- `D:\Los-TELA-WebUI-Windows\skills\T-telaPipeline\scripts\whiteboxPreviz.py` — Blender 4.x 無頭渲染腳本（`--factory-startup -b -P`；3d＝Workbench、depth／silhouette／line＝EEVEE Next、`--jobsFile` 批次模式）。
- `D:\Los-TELA-WebUI-Windows\skills\T-telaPipeline\scripts\whiteboxDepthQa.mjs` — 讀 `looks/` depth＋silhouette sidecar 出 `qa/depthQa.json`（warning only，見 §2.2）。
- Blender：`D:\Blender\blender-4.5.18-windows-x64\blender.exe`（可用 `--blender` 或環境變數 `WHITEBOX_BLENDER` 覆蓋；預設自動搜 `D:\Blender\blender-*\blender.exe`）。
- ffmpeg／ffprobe：`D:\Los-TELA-WebUI-Windows\bin\`（可用 `--ffmpeg`／`--ffprobe`／環境變數覆蓋；預設找 PATH）。

### 命令
```powershell
$WB = "D:\Los-TELA-WebUI-Windows\skills\T-telaPipeline\scripts\whiteboxPreviz.mjs"

# 0) 只校驗 spec（不渲染）
node $WB --spec "<branch>\R-004\whitebox\previz.json" --validate-only

# 1) 抽靜格 QA（先看機位／走位對不對；一次 Blender 進程可出多格）
node $WB --spec "<branch>\R-004\whitebox\previz.json" --stills "A1:1,28,56;A2:5,40"

# 2) 正式渲染（逐鏡 clips/<code>.mp4 → 自動拼 whitebox_master.mp4 → whitebox_manifest.json）
node $WB --spec "<branch>\R-004\whitebox\previz.json" --out "<branch>\R-004\whitebox"

# 3) 只重渲染某幾鏡（改了分鏡／走位時；--resume 會略過其他已存在且幀數正確的 clip，最後自動重拼 master）
node $WB --spec "<branch>\R-004\whitebox\previz.json" --shots A5,A9 --resume

# 4) 其他
node $WB --spec "…\previz.json" --dry-run              # 只列每鏡將渲染幾幀，不寫檔
node $WB --spec "…\previz.json" --samples 4            # 降 Workbench AA（更快出草稿）；正式交付用預設 8
node $WB --spec "…\previz.json" --no-master            # 只出逐鏡 clips，不拼 master

# 4b) 同源多 look sidecar（2027-01-02；depth／silhouette／line → <out>/looks/，唔入 <Video 1>）
node $WB --spec "…\previz.json" --looks depth,silhouette          # 3d clips 照出 ＋ 另出 depth／silhouette sidecar
node $WB --spec "…\previz.json" --looks depth --shots A1,A2       # 只補某幾鏡 depth；唔重渲 3d clips／master／manifest
node $WB --spec "…\previz.json" --looks depth --stills "A1:1,28,56"  # 深度關鍵格 PNG（qa/A1_f001_depth.png…）
node $WB --spec "…\previz.json" --shade soft|classic               # 3d look 質感（預設 soft；classic＝舊觀感）
node $WB --spec "…\previz.json" --batch-size 8                     # 1 個 Blender 進程連續 render 8 鏡（預設；1＝舊逐鏡）
node $WB --spec "…\previz.json" --list-poses                       # 印 27 個 pose preset：WB_POSE <name>｜<category>｜<英文描述>
node "…\scripts\whiteboxDepthQa.mjs" --folder "<branch>"           # 讀 looks depth＋silhouette → <whitebox>/qa/depthQa.json（warning only）

# 5) 場景同源母版（施工圖／標注圖／clay A·B；只出 PNG，不渲染影片）——場景資產新流程 r15（2026-12-27）
node $WB --spec "<branch>\R-004\whitebox\previz.json" --clay --out "<branch>\R-004\sceneAssets"
node $WB --spec "<branch>\G-003\whitebox\previz.json" --clay --out "<branch>\G-003\sceneAssets"
# 可選：--scene SC01,SC03 只出指定場景；--width 2048 --height 1152 --samples 16 改解析度/AA；--dry-run 只列；--json 機讀
```

- 路徑：`<branch>`＝`<Projects>\<productSlug>\<videoSlug>`（本機 Projects 根預設 `E:\projects`）。
- R 技能在 `R-001/whitebox/`、`R-004/whitebox/`；G 技能在 `G-003/whitebox/`；spec 檔名一律 `previz.json`。
- 場景同源母版（`--clay`）輸出到 `R-004/sceneAssets/`、`G-003/sceneAssets/`（默認 `<previz.json 所在目錄>\scene`）；每 scene 約 3 秒內出齊 `SCxx_PLAN_TOPDOWN.png`／`SCxx_PLAN_annot.png`／`SCxx_clay_CAM_A.png`／`SCxx_clay_CAM_B.png`＋`clay_manifest.json`（2048×1152）；只作母版，**不入 refs**；寫實空景錨圖 `R-004/refs/SCxx_CAM_A.png`／`SCxx_CAM_B.png` 以 clay 為第一參考圖渲出，經 `sceneAssetAuditCheck.mjs --folder <branch>` PASS 才入 refs。
- **渲染耗時（本機 RTX 3070 Ti／i7-12700K 實測）**：Workbench 1080×1920@24fps 約 **0.2–0.6 s／幀**（含 Blender 每鏡一次進程啟動開銷約 7–15 秒）；一段 60 秒（1440 幀）約 **10–18 分鐘**；3–5 秒單鏡約 **15–30 秒**。靜格（`--stills`）每次進程啟動 7–15 秒但只出 1 格，**不要逐格啟動**。
- 執行建議：白模渲染喺本機 GPU 上跑，**若 TELA 隊列正忙（GPU 滿載），先等空檔或排在其他 TELA 生成前後**；不得 cancel／kill／重啟 TELA 進程（見 T 鐵則 15）。`spawnSync` 已 `windowsHide`，無窗口彈出。

### 2.1 同源多 look：3D／depth／silhouette／line（2027-01-02 用戶定）

> 參考 WaveSpeed Pose Studio「同一個 3D 源出 3D／Line art／Depth map／Silhouette 多個 look」：我哋嘅 `previz.json` 已經係唯一幾何真值，唔另建 source，直接由同一個 spec 加 pass。**3D clay 主參考（`clips/<code>.mp4` → TELA `<Video 1>`）維持不變**；其餘 look 只係 sidecar，**永遠唔入 `<Video 1>`／`refs`／`whitebox_master.mp4`／`whitebox_manifest.json`**（`assertRefBudget` 每鏡只准 1 支影片）。

**`--looks`（別名 `--look`）**：逗號分隔，`3d`（預設）／`depth`／`silhouette`／`line`。
- 唔寫 `--looks`＝同以前一樣，只出 3d clips＋master＋manifest。
- `--looks 3d,depth,silhouette`：3d 照舊；另出 `looks/<code>_depth.mp4`、`looks/<code>_silhouette.mp4` ＋ `looks/looks_manifest.json`。
- 只寫 `--looks depth`（唔包 `3d`）：**只出 sidecar**，唔郁 `clips/`／`whitebox_master.mp4`／`whitebox_manifest.json`（用嚟事後補 look 最安全）；`--shots A1,A2` 可只補某幾鏡；`--resume` 會略過已存在且幀數正確的 sidecar。
- `--stills`：逐個 look 出圖；3d 仍然係 `<code>_f%03d.png`（舊命名不變），其餘 look＝`<code>_f%03d_<look>.png`。
- `--dry-run` 會列埋 sidecar job；`--no-master` 只影響 3d 主線。

**各 look 定義**
| look | 引擎／做法 | 像素定義 | 用途 |
|---|---|---|---|
| `3d`（預設） | Blender Workbench（STUDIO 燈＋OBJECT 顏色＋cavity＋柔和投影；`--shade soft` 默認） | 灰模人台（角色色碼保留） | TELA `<Video 1>` 主參考（唯一入片） |
| `depth` | EEVEE Next＋全場景 emission material（`Camera Data → View Z Depth → MapRange → Emission`）；**每鏡固定 near／far**；Raw view transform 直出 | 8-bit 灰階：**近＝白 255、遠＝黑 0、背景＝0**；near／far 按相機沿 View Z 到全 scene bbox（首尾＋最多 18 個取樣格量度，×0.92／×1.08 留邊） | QA（主體深度、轉場跳變）；日後 depth-control 模型 |
| `silhouette` | EEVEE Next＋emission material（**主體＝白、場景黑**） | 二值遮罩：`FIG_*`／`PROP_*`／`FX_*`（含 `PART_*` 經 parent）＝白 255；`SET_*` 場景＝黑 0 | QA（遮罩覆蓋率／bbox／出畫檢測） |
| `line` | EEVEE Next＋白 emission＋**Freestyle 黑線稿**（silhouette／border／crease／contour） | 白底 255、黑線（≈2.4px） | 分鏡／概念圖 paper edit；唔建議入 TELA |

- ⚠ **depth 唔可以逐幀 normalize**：near／far 係每鏡固定（寫入 `looks/looks_manifest.json` `shots[].near／far`），否則推鏡時成幅畫面會一齊變光 → flicker。
- ⚠ EEVEE Next 唔支援 `view_layer.material_override`（實測全黑）→ 實作係逐個 mesh 換 emission material、render 完即還原；同一個 Blender 進程連跑幾個 look（3d→depth→silhouette→line→下一鏡）已實測正常。
- `looks/looks_manifest.json`（schema `whitebox-looks-manifest.v1`）：`looks[]`、`shots[{code,look,file,frames,width,height,fps,near,far,renderSec,sha256}]`、`depthRangeMode`。多次跑會 merge（保留磁盤上仍存在嘅舊 look 條目）。

**`--shade`（3d look 質感；預設 `soft`，可 `classic` 回舊觀感）**
- `soft`（2027-01-02，WaveSpeed 3D 對齊）：`show_object_outline=False`（去黑色輪廓線）、cavity 因素 0.35／0.72／0.40／0.62（只留柔和接觸影）、`shadow_intensity=0.34`；人台**關節球半徑 ×0.93、關節球色 ×0.90**（舊 0.82）、**頭部十字線粗 0.0050h**（舊 0.0075h）＋線色 ×0.52（舊 0.38）。**保留角色色碼＋鼻楔＋頭十字線**（白模審計要求不變）。`--clay` 場景母版（施工圖／clay A·B）**強制 classic**，唔受 soft 影響。
- `classic`：舊版（outline＋cavity 1.0＋shadow 0.5＋舊關節球／十字線比例）。
- spec 亦可寫 `defaults.shade`（`--shade` 優先）；預設 `soft`。

**`--batch-size`（預設 8）**
- 以前逐鏡 spawn 一個 Blender（7–15s startup／鏡）。現在將一批鏡寫入臨時 jobs file → 一個 Blender 進程連續 render（`--jobsFile`；`WB_JOB_DONE` marker 回報每 job 秒數／meta）；同一個鏡連續幾個 look 只建一次場景。
- 批量進程中途 fail 時，mjs 會自動對未完成鏡改回逐鏡 spawn 補渲（最多 1 次），唔會靜靜當成功。`--batch-size 1`＝舊逐鏡行為。
- 實測（RTX 3070 Ti／1080p）：3 鏡 83 幀 3d 批量 20s 內完成（第 2、3 鏡只需 1.6–1.9s／22 幀）；depth ~0.1–0.2 s/幀；silhouette 同級；line（Freestyle）~0.25–0.35 s/幀。

### 2.2 Depth／Silhouette 自動 QA：`whiteboxDepthQa.mjs`（warning only，唔係 hard gate）

```powershell
node "D:\Los-TELA-WebUI-Windows\skills\T-telaPipeline\scripts\whiteboxDepthQa.mjs" --folder "<branch>" [--whitebox "<dir>"] [--json] [--no-write] [--strict] [--max-frames 60]
```
- 前置：`whiteboxPreviz.mjs --looks depth,silhouette` 已出 `<whitebox>/looks/<code>_depth.mp4`／`<code>_silhouette.mp4`（＋`looks_manifest.json` 有 near／far）。
- 做法：ffmpeg 將兩條 clip 縮到 192 闊灰階 raw frames 逐格讀；遮罩＝silhouette>127；`z ≈ near + (1 − gray/255)×(far − near)`（depth clip 8-bit，近似值）。每個鏡最多抽 `--max-frames`（預設 60）格等距取樣。
- 輸出 `<whitebox>/qa/depthQa.json`（schema `whitebox-depth-qa.v1`）：逐鏡 `coverage`（首／中位／尾／min／max）、`bboxHeightMedian`、`bboxWidthMedian`、`centerXMedian`、`zMeters`（first／median／last）、`storyboardShotSize`、`warnings[]`、`samples[]`；`transitions[]`（相鄰鏡：前鏡尾 vs 後鏡首主體中位深度、ratio、verdict）；`summary`。
- Warning 類型（全部 heuristic、只供審計參考，**唔改 `whiteboxAudit.json`、唔會擋 `shotQueue`／`storyboardCoverageCheck`**）：
  - `empty_subject_mask`／`empty_frames`：主體遮罩空白（≥ 半數取樣格＝近乎空鏡；少數格＝可能角色出畫／被遮／反打穿幫）。
  - `mask_near_full_frame`：中位覆蓋 > 90%（相機可能貼住角色／模型遮鏡頭）。
  - `subject_exit_end`：尾格遮罩 < 中位 × 15%（如非有意出畫／淡出，檢查走位）。
  - `shot_size_vs_storyboard`：粗略對照 storyboard `compositionLock.shotSize`（特寫但 bbox 高 < 30%＝似偏遠；全景但 bbox 高 > 97% 且覆蓋 > 55%＝似偏近；混合景別如「近景→遠景」唔檢）。
  - `depth_range_wide`：near→far 跨度大（>25m 且 1 級灰階 > 0.1m，主體深度對比偏低，只作提示）。
  - 轉場 `ratio > 1.6`（前鏡尾 → 後鏡首主體中位深度倍變 > 60%）＝warning（正常切特寫／全景都會中，只作人工核對提示）。
- 使用時機：白模 clip 出齊之後、`whiteboxVideoAudit.mjs` 抽格／人手填 `blockingAudit`／`transitionAudit` 之前，先跑一次 depthQa 當「機器預檢」；warning 逐條同 storyboard 對，唔代表 FAIL。
- 退出碼：0 完成（有 warning 仍 0）；`--strict` 有 warning → 1；讀取／解碼錯 → 1；用法錯 → 2。

---

## 3. 產物契約

```
<白模目錄>/                        ← R-001/whitebox｜R-004/whitebox｜G-003/whitebox
├── previz.json                   ← 白模劇本（whitebox-previz.v1；agent 按 teardown／storyboard 撰寫）
├── clips/
│   ├── A1.mp4、A2.mp4…（或原片鏡號 S01.mp4…）  ← 逐鏡白模 clip（H.264 MP4，無音軌，24fps，畫幅＝成片）
│   └── _concat_list.txt          ← ffmpeg concat 清單（工具自動寫）
├── qa/                           ← 可選：--stills 抽的靜格 PNG（3d＝<code>_fNNN.png；其他 look＝<code>_fNNN_<look>.png）＋ depthQa.json（whiteboxDepthQa.mjs）；過程 QA，不是交付
├── looks/                        ← 可選 sidecar（--looks depth,silhouette,line；永不入 refs／<Video 1>／whitebox_master／whitebox_manifest）：<code>_<look>.mp4 ＋ looks_manifest.json
├── whitebox_master.mp4           ← 全部 clip 順序拼接的整片白模（無縫、無音軌）
└── whitebox_manifest.json        ← {schema:"whitebox-previz-manifest.v1", fps,width,height,totalFrames,totalSec,shots[{code,shotId,frames,clip,renderSec}],master,masterSha256,generatedAt,blender}
```

**硬性規則**
1. **逐鏡 clip 幀數必須等於 spec `frames`，亦必須等於該鏡成片幀數**：R-004／G-003 分鏡白模的 `shots[].code` 與 `frames` 必須與（之後寫的）`R-005/telaAssets/segments.json`／`G-004/telaAssets/segments.json` 的 `code`、`frames` **逐字一致**（`5+17k` 對齊，24fps）。原片白模（R-001）按 `teardown.shots[]` 的 `id`／`startSec`／`endSec` 換算 24fps 幀數（`round((end-start)*24)`，最少 1 幀），並在 `previz.json` 的 `shotId` 對應 `teardown` 鏡號。
1b. **目標分鏡全集覆蓋（2026-12-28 用戶定，硬閘）**：分鏡白模（`R-004/whitebox`、`G-003/whitebox`、`T-004/whitebox`）的 `previz.json` `shots[].shotId` 必須逐一覆蓋目標分鏡（`T-003/storyboard*.json` 或 `R-004/storyboard*.json`）**全部 shotId**，不得缺鏡、不得重複、不得含非目標鏡；`whitebox_master.mp4` 必須覆蓋全部分鏡（幀數＝Σ 全部鏡 frames）。`whiteboxPreviz.mjs` 在渲染前（含 `--validate-only`／`--dry-run`／`--stills`）跑 `storyboardCoverageCheck.mjs`：缺一鏡即 exit 1、不渲染；渲染後再核 clips／master 實測幀數。`whiteboxAudit.json` 必須 PASS/FIXED，且若記錄 `totalFrames`／`masterSha256`／`shotOrder` 必須與現行 spec／master 一致；白模改動後未重審 → 覆蓋 FAIL。
2. **畫幅與 fps 跟成片**：讀 `R-001/teardown.json`（或 `R-002`／`P-001`）的 `aspect`；9:16 → `width:1080,height:1920`；16:9 → `1920×1080`；fps 一律 24。`previz.json` 的 `width/height/fps` 是硬鎖，不可用 720p 草稿交付（草稿可 `--samples 4`，但解析度不變）。
3. **每鏡一 clip、順序＝分鏡順序**：`spec.shots[]` 順序＝時間軸順序；`whitebox_master.mp4` 由工具按 `spec.shots[]` 順序拼。
4. **每鏡都要有 `camera.keys`**（≥1 個 `[frame,[cx,cy,cz],[tx,ty,tz]]`；運鏡用多個 key，段內 smoothstep 插值；`lensKeys` 可選做變焦；`handheld` 為手持抖動幅度，米）。⚠ **用作 T-007 `<Video 1>` 的分鏡白模，`defaults.handheld` 與每鏡 `camera.handheld` 必須為 0**（2026-12-27 用戶定：`handheld` 是逐幀正弦抖動，TELA 會把震動學進成片造成鏡頭一直震；要手持感寫在 prompt，不在白模加抖）；`--validate-only`／preflight 要檢查全片 handheld 合計為 0 才可交白模。
5. **角色分色與朝向（2026-12-28 升級 3D 雕塑人台 v2）**：`cast[]` 每個角色一個 `char`（＝劇本角色 ID `C01…`，或用 `S1` 等原片人物代號，但全片一致）＋固定顏色 `c`（RGB 0–1；同一角色全片同色、不同角色不同色）；預設人形＝**3D 灰白雕塑人台**：平滑雕塑體塊＋可見關節球（肩／肘／腕／髖／膝／踝）＋手掌手指＋腳掌腳趾＋頭部十字參考線＋鼻楔（+Y 方向＝臉朝方向）；`build` 可選 `female`（女：窄肩寬髖、腰細、胸廓較窄）／`male`（男：肩寬髖窄、四肢較粗）／`neutral`（預設）＋`h` 身高；`rig:"legacy"` 可退回舊版圓柱人。`face` 角度：`0`＝朝 +Y、`90`＝朝 +X、`180`＝朝 −Y、`270`＝朝 −X；`anim[]` 用 `{f, p:[x,y], face, rot:[rx,ry,rz], vis}` 打關鍵點（線性插值；`vis:false` 或 `scale:0.001` 即消失）。姿勢／動作 API 見 §4.1。
6. **產品／道具（2026-12-29 升級精細建模）**：`props[]`（`id` 用 `PR01`／`P01` 等資產 ID）：① 建議用 `model` 預設精細模型（`charger`／`powerbank`／`phone`／`laptop`／`tv`／`monitor`／`speaker`／`bottle`／`cup`／`can`／`table`／`desk`／`chair`／`sofa`／`lamp`／`crate`／`door`／`camera`，見 §4.2），配合 `s`／`size` 真實尺寸、`p` 中心位置、`c`、`rz`、`anim`（位置／旋轉／顯隱關鍵幀）；② 亦可用 `parts[]` 自訂多部件；③ 舊 `t: box|cyl|sph` 仍支持（現在自動加倒角平滑）；產品建議用高飽和對比色與角色區分。
7. **特效（爆炸／粉霧）**：`fx[]` `type:"puff"`（9 球簇）、`"sphere"` 單球或 `"column"`（單一連續接地粉柱：root 放地面 `p:[x,y,0]`、`scale≈1`，底部球叢低於地面由地板切平→雲底平貼地面，上下球體大量重疊→無腰縮／無雙團；爆炸全吞優先用 column，勿用上下雙 puff 堆疊）。`birth`＝出生幀（爆炸鏡＝**台詞完結後起爆格**；該格 scale 0.001，**首個完整可見幀為 birth+1**，要 F59 首見全吞就設 birth=58）、`grow`＝長成幀數、`scale`、`drift:[dx,dy,dz]`、`death`（可選，消失幀）、`endScale`（默認 1，<1 為收縮）、`spin`（度／幀）。爆炸延續鏡用 `birth:1`（或很小）＋大 `scale` 表現殘霧。
8. **布景**：`sets.<名>.items[]`：`{t:"box"|"plane"|"cyl"|"sph", s:[w,d,h]／r,h／r, p:[x,y,z], rz, c}` 或精細 `model`／`parts`（同 §4.2；`model` 配合 `p:[x,y]` 時自動落地，`p` 第三個值可指定中心高度）；尺寸單位米，Z 向上；`plane` 自動做地板厚度。
9. **白模只做灰盒**：不要放任何文字、logo、貼圖、材質、特效粒子；顏色只用來區分角色／產品／特效。
10. **白模改動後要同步下游**：R-004／G-003 分鏡白模 clip 改了（幀數或走位）→ 若改的是 `frames`／`code`，必須同步 segments.json／videoPrompts／prompts（重跑 check）；只改走位／機位（frames 不變）→ 重渲染該鏡 clip 即可（`--shots <code> --resume`），T-007 下一輪 `shotQueue` 會自動重新對齊 refs 用新 clip（已生成的鏡要用 `--code <鏡> --force` 重抽才吃到新白模）。
11. **`sets` 是場景資產的幾何母版（2026-12-27 r15）**：`sets.<SCxx>` 要按 Space Map 建真實尺寸（地板、牆＋清晰牆角線、門窗、傢具、燈位、牆插、桌面道具；+Y＝北、+X＝東、Z 向上、不鏡像），因為 R-004／G-003 場景資產的 施工圖 `SCxx_PLAN_TOPDOWN.png`／標注圖 `SCxx_PLAN_annot.png`／clay `SCxx_clay_CAM_A.png`／`SCxx_clay_CAM_B.png` 都由它經 `--clay` 同源導出（見第 7 節）；改咗 `sets` 要重跑 `--clay` → 用新 clay 重渲受影響寫實錨圖 → 重審 PASS，才可再渲 clips。`sets` 綁定規則不變：`shots[].set` 指向同一個 `SCxx`。

---

## 4. `previz.json` schema（whitebox-previz.v1）

```jsonc
{
  "schema": "whitebox-previz.v1",
  "title": "kuFeiShaCharger / douyin-7720481542534991138 — R-004 分鏡白模",
  "width": 1080, "height": 1920, "fps": 24,
  "defaults": { "lens": 35, "handheld": 0.012, "world": [0.55, 0.57, 0.60], "samples": 8 },
  "sets": {
    "SC01": { "items": [
      { "t": "plane", "s": [6, 8], "p": [0, 0, 0], "c": [0.52, 0.52, 0.55] },              // 地板
      { "t": "box",  "s": [1.8, 0.6, 0.9], "p": [0, 2.2], "c": [0.66, 0.62, 0.58] },          // 櫃檯（p 可只寫 [x,y]，z 自動 = h/2）
      { "t": "cyl",  "r": 0.25, "h": 0.9, "p": [1.2, 1.4], "c": [0.60, 0.64, 0.68] },         // 柱/桶
      { "t": "sph",  "r": 0.3, "p": [0, 0.5, 1.2], "c": [0.7, 0.7, 0.72] }                      // 球
    ]}
  },
  "shots": [
    {
      "code": "A1",                      // 必填：＝segments.json shots[].code（原片白模＝teardown 鏡號）
      "shotId": "S01",                    // ＝storyboard.json 鏡號／teardown.shots[].id
      "set": "SC01",                      // ＝spec.sets 的 key（可省；或用 setItems 內聯）
      "frames": 90,                       // 必填：與成片該鏡 frames 相同
      "world": [0.55, 0.57, 0.60],       // 可選：背景色（夜景可壓暗）
      "cast": [
        { "char": "C01", "build": "female", "h": 1.68, "c": [0.85, 0.55, 0.30], "p": [-0.6, 0.4], "face": 20,
          "anim": [ { "f": 1, "p": [-0.6, 0.4], "face": 20 }, { "f": 40, "p": [0.1, 0.9], "face": 75 }, { "f": 74, "p": [0.1, 0.9], "face": 75 }, { "f": 74, "vis": false } ],
          "pose": "stand",                 // 可選：姿勢預設名（見 §4.1）或 {preset,overrides} 或舊版 {armRaise:15}
          "rigAnim": [                     // 可選：關節關鍵幀（frame 之間 smoothstep 插值；唔寫則用 pose 靜態）
            { "f": 1, "pose": "stand" },
            { "f": 30, "pose": "point_right", "head": [0, 0, 10] },
            { "f": 60, "pose": "wave" }
          ],
          "actions": [ { "name": "breathe", "f0": 1, "f1": 90, "cycleFrames": 48, "amp": 1 } ]
        },
        { "char": "C02", "build": "male", "h": 1.78, "c": [0.35, 0.55, 0.85], "p": [0.5, 0.2], "face": 0,
          "pose": "hands_hips",
          "ik": { "hand_R": { "space": "world", "target": [0.5, 0.6, 1.15] } }
        }
      ],
      "props": [
        { "id": "PR01", "t": "box", "size": [0.30, 0.16, 0.22], "c": [0.20, 0.50, 0.90], "p": [0, 1.2, 0.95],
          "anim": [ { "f": 1, "p": [0, 1.2, 0.95], "rz": 0 }, { "f": 48, "p": [0, 1.2, 0.95], "rz": 0 }, { "f": 62, "p": [0.15, 1.35, 0.2], "rz": 130 } ] }
      ],
      "fx": [
        { "type": "puff", "p": [0.1, 0.9, 1.15], "c": [0.90, 0.86, 0.80], "birth": 75, "grow": 4, "scale": 0.55, "drift": [0, 0, 0.15], "endScale": 0.8 }
      ],
      "camera": {
        "lens": 35, "handheld": 0.012,
        "lensKeys": [[1, 50], [73, 35]],                       // 可選：變焦
        "keys": [                                              // 必填：[[frame,[cx,cy,cz],[tx,ty,tz]], …]
          [1,  [0.0, -3.4, 1.50], [0.0, 0.6, 1.05]],
          [90, [0.3, -2.4, 1.45], [0.1, 0.6, 1.05]]
        ]
      }
    }
  ]
}
```

- `camera.keys` 的 frame 可超出該鏡 `frames` 亦無妨（按 1…frames 取樣）；只有一個 key 即固定機位。
- 想快速迭代：先 `--stills "A1:1,45,90"` 看首／中／尾格 → 改 spec → `--validate-only` → 正式渲染。
- 每個白模目錄建議同時留一份 `previz.md`（人讀：逐鏡機位／走位／起爆格對照表，供審計與回退）。

### 4.1 3D 雕塑人台（mannequin v2）與動作 API（2026-12-28 用戶定）

> 參考 AI Pose Gallery 嘅帶關節球人體素體：目的係令白模可以**精準控制手勢、腳部、站坐跪蹲躺、行路跑步、拎／推／拉／指／揮手**，TELA 睇 `<Video 1>` 時可讀到清楚四肢動作與重心。形狀係我哋自己程序化生成嘅 3D 灰白雕塑人台，唔會直接使用圖庫 PNG；圖庫圖片版權屬原作者，只作外觀參考。
>
> **關節防穿模（2026-12-29 修）**：四肢每段由「關節中心到下一個關節中心」為止（長度半徑 = 0.50L，唔再越過關節中心），關節球半徑按該段肢體半徑配合，令彎曲時上下兩段只會在關節球內部相接、唔會由側邊穿出；手指根部放喺掌緣外（-0.058h）避免屈指插入掌心；腳背壓低到腳踝球以下避免轉踝時插穿小腿。測試覆蓋嘅站、坐、蹲、單膝跪、指向、揮手、IK 伸手同叉腰已無可見穿模；如果擺出超出測試範圍嘅極端角度（例如膝屈曲超過 115°、肘屈曲超過 130°、軀幹極端前彎扭轉），因為人台係剛性分段體塊而非連續蒙皮，仍有機會出現相交，屬造型限制。
>
> **`--shade soft` 人台微調（2027-01-02）**：關節球半徑 ×0.93、關節球色 ×0.90（舊 0.82）、頭十字線粗度 0.0050h（舊 0.0075h）／線色 ×0.52（舊 0.38）；只影響觀感，唔改關節角度、碰撞半徑邏輯（球仍 ≥ 相接肢體半徑，站坐蹲跪等既有測試姿勢邏輯不變）。`classic`＝舊值。姿勢目錄（參考 WaveSpeed Pose Gallery「name＋英文描述」）：`blender -b --factory-startup -P whiteboxPreviz.py -- --spec "<previz.json>" --list-poses` 印 `WB_POSE <name>｜<category>｜<英文描述>`（27 個 preset，可直接砌 prompt，幾何不變）。

#### 4.1.1 cast 新可選欄位（全部向後兼容）
| 欄位 | 值 | 說明 |
|---|---|---|
| `rig` | `"mannequin"`（預設）／`"legacy"` | 預設用 3D 雕塑人台；舊項目可設 `legacy` 用回圓柱人 |
| `build` | `"female"`／`"male"`／`"neutral"`（預設） | 女／男／中性體型。女：窄肩、腰細、寬髖、胸廓較窄、四肢較纖；男：肩寬髖窄、胸廓較闊、四肢較粗；同一角色全片用同一 `build` |
| `h` | 米（預設 1.70） | 身高；男女同一身高比例，但肩寬／髖寬／骨架比例按 `build` 不同 |
| `c` | `[r,g,b]` | 角色主色；關節球自動同色系略深（×0.82）、頭部十字線自動更深（×0.38） |
| `pose` | 字串預設名／物件 | 見下表；物件可寫 `{"preset":"sit","overrides":{"head":[0,0,15]},"hand_R":"grip"}`；舊 `{"armRaise":15}` 仍支援 |
| `hand_R`／`hand_L`／`handShape` | `relaxed`（預設）／`open`／`fist`／`grip`／`point`／`pinch`／`palmUp` | 手指手型；`handShape:{"R":"point","L":"relaxed"}` 可分左右手 |
| `rigAnim` | `[{f, pose?, 關節:[rx,ry,rz]...}]` | 逐關節關鍵幀；`f` 之間 smoothstep 插值；第一幀以 `pose` 為底，之後每個關鍵幀未寫 `pose` 時沿用上一關鍵幀姿勢再套關節覆蓋（寫 `pose` 則切換預設）；`hand_R`／`hand_L` 取前一個關鍵幀 |
| `actions` | `[{name, f0, f1, cycleFrames?, amp?, arm?}]` | 程序化疊加動作：`walk`／`run`／`wave`／`nod`／`shake_head`／`breathe`／`idle` |
| `ik` | `{hand_R｜hand_L｜foot_R｜foot_L: {target/keys, space?, pole?, handDir?, palm?, flat?}}` | 兩骨 IK 手／腳定位。`space:"h"`（預設，角色 root-local，以 `h` 為單位）或 `"world"`（世界米座標）；`keys:[[f,[x,y,z]]]` 可做逐幀移動；`pole` 控制肘／膝方向（root-local 向量）；手可加 `handDir`（手指指向）＋`palm`（掌心法線）；腳預設 `flat:true` 保持腳掌水平貼地 |

#### 4.1.2 關節角度（度；0＝手／腿垂直向下；local Euler `[rx,ry,rz]`）
- 軀幹：`pelvis`（髖，整個上身＋雙腿一起轉，用於躺／跌）、`spine`（腰，負 rx 前彎）、`chest`（胸，+rz 轉右）、`neck`、`head`（+rz 望角色左邊）。
- 手臂：`shoulder_R/L`（+rx 向前抬／向前伸，右臂 `ry` 負值向外抬、左臂正值向外抬）、`elbow_R/L`（+rx 彎肘）、`wrist_R/L`。
- 腿：`hip_R/L`（+rx 抬腿／向前踢，右腿 `ry` 負值外展）、`knee_R/L`（**負 rx 屈膝**，小腿向後）、`ankle_R/L`（+rx 腳尖向上翹）。
- `pelvisPos:[dx,dy,dz]`（以 `h` 為單位）：坐、蹲、跪、躺時降髖；例：`sit` 用 `dz=-0.255`、`crouch` 用 `dz=-0.25`、`lie_supine` 用 `dz=-0.425`。
- 別名：`upper_arm_R`＝`shoulder_R`、`forearm_R`＝`elbow_R`、`thigh_R`＝`hip_R`、`shin_R`＝`knee_R`。

#### 4.1.3 姿勢預設（`pose` 字串）
| 類別 | 預設名 | 用途 |
|---|---|---|
| 站 | `stand`／`relaxed`／`idle`、`hands_hips`／`akimbo`、`guard` | 自然站、叉腰、防守 |
| 坐跪蹲躺 | `sit`／`sit_chair`、`crouch`／`squat`、`kneel`／`kneel_right`、`lie`／`lie_supine`、`lie_prone`、`bow` | 坐椅／蹲下／單膝跪／仰躺／俯躺／彎腰 |
| 手勢 | `point_right`／`point`、`point_left`、`reach`、`grab`、`push`、`pull`、`throw`、`wave`、`raise_hand`、`fall` | 前指、伸手、拎、推、拉、拋、揮手、舉手、跌低 |

#### 4.1.4 動作例子
```jsonc
// 由站到坐下再到揮手（16 幀）
"rigAnim": [
  { "f": 1,  "pose": "stand" },
  { "f": 8,  "pose": "crouch" },
  { "f": 16, "pose": "sit", "head": [0, 0, 15], "hand_R": "grip" }
]

// 行路：角色 root 由左行到右（anim p 控制走位），四肢由 actions 控制步態
"anim": [ { "f": 1, "p": [-1.2, 0.5], "face": 90 }, { "f": 48, "p": [0.8, 0.5], "face": 90 } ],
"actions": [ { "name": "walk", "f0": 1, "f1": 48, "cycleFrames": 24, "amp": 1.0 } ]

// 右手拎住 PR01（世界座標 [x,y,z] 米），同時右腳踏前一步
"ik": {
  "hand_R": { "space": "world", "target": [0.42, 0.35, 1.18], "pole": [1, -0.6, 0.1] },
  "foot_R": { "space": "world", "target": [0.16, 0.25, 0.11], "pole": [0.15, 1, 0], "flat": true }
}
```
- 手腳 IK 只用於指定 limb；其餘關節照 `pose`/`rigAnim`。`ik` 若同時有 `keys`，每幀按 `interp_keys` smoothstep 插值目標。
- 提示詞防呆：白模人台唔應該被 TELA 當成角色造型照抄；`np.txt`／`globalNegativePrompt` 用 `copying whitebox previz clay colors, gray-box placeholder look, low-poly mannequin shapes, sculpted mannequin body, clay joint doll, previz overlay text`。

### 4.2 精細產品／道具建模（`model` 預設 + `parts` 自訂；2026-12-29 用戶定）

> 背景：白模除了人物要能精準控制，**產品與道具也要有可辨認的幾何細節**（外殼倒角、接口、鏡頭、提手、抽屜、椅背、瓶蓋等），令 TELA `<Video 1>` 可以讀到產品比例、擺位、遮擋、手部接觸面和道具形狀，而不是單一長方盒。

> **產品零變形鐵則（2026-12-29 用戶定）**：① **每一次**建模前都必須完整閱讀該產品資產卡及全部參考圖（正面／背面／側面／底部、實際尺寸、接口／插腳／鏡頭／按鍵位置與朝向），不得只憑文字、記憶或舊白模推算；② 以實物尺寸與比例建模，只可等比例縮放，**禁止非等比例拉伸、壓扁、加厚、缺件或任何外觀變形**；③ `s` 只用於填入實物尺寸，且長寬高比例必須與實物一致；④ 白模出圖後必須以直立、平放／底視等多角度核對外形、插腳與接口位置，確認無變形才可入 TELA `<Video 1>`；⑤ 參考不足或有疑問時先向用戶確認，不得猜測改形。

**用法**：`props[]`（可動）或 `sets.<SCxx>.items[]`（靜態布景）內任一項寫 `"model": "<name>"` 即可；尺寸用 `s:[w,d,h]`（米，X 寬／Y 深／Z 高，+Y＝正面）覆寫預設；顏色用 `c`（主色，零件按主色自動分深淺層次：`body`／`mid`／`dark`／`light`／`metal`／`accent`，不需逐件寫色）。`props` 的 `p` 是**模型 bbox 中心**（放桌面時 `z = 桌面高 + 模型高/2`）；**`sets` 的 model item：`p[2]`＝模型底部 z（模型由 z=0 建起，省略時自動落地 z=0；放枱面時 `p[2]`＝枱面 topZ，例：desk topZ 0.78 → 顯示器／檯燈 `p[2]=0.78`），普通 `box`／`cyl` 的 `p[2]` 則係中心 z。**所有 `model`／`parts` 均可照用 `anim`（`props`）或 `rz/rx/ry`。

**座向語義（2026-12-31 用戶定，r55 SC02 教訓）**：
- `monitor`／`tv`：**屏幕面本地 +Y**（+Y 即北）。`rz` 係 Blender 角度、正值逆時針：`rz:180` 令屏幕朝 −Y（南）＝面向南邊鏡頭；`rz:0` 屏幕朝北。驗收：clay 圖要見到屏幕面板先算正確。
- `desk`：抽屜面本地 +Y（人坐嗰邊）；`chair`：靠背本地 −Y、人面向 +Y（`rz:0`＝靠背在南、人面向北；`rz:180`＝面向南）。`lamp` 由 z=0 建起，`p[2]` 要等於枱面 topZ。
- 擺位鐵則：先對照原片／`spaceMap.landmarks` 決定「邊件貼邊幅牆、朝向邊面、邊個位置」，再換算成 `p`／`rz`。**貼牆的模型底面唔可以穿入牆身盒體**（牆 box 通常薄 0.15–0.2m、高 2.5–3m）；枱面模型 `p[2]` 必須等於枱面 topZ。
- **`whiteboxPreviz.mjs --validate-only` 同 `--clay` 都會自動出防呆警告**：① model 底面 >12% 或 >6cm 嵌入高盒體（`⚠ model "desk" 有 26% 底面嵌入／穿入高盒體…`）；② model 底部懸空（下面 6cm 內無支撐平面）。出警告唔好照樣餵 clay 去 image_edit：先改 `previz.json` 再重出 clay，逐件核對位置／朝向先算過關。

**內置精細模型一覽（18 種）**

| 類別 | `model` | 預設尺寸（米） | 建模細節 |
|---|---|---|---|
| 產品 | `charger` | 0.045×0.028×0.058（不含插腳；含 15mm 插腳總高約 0.073） | 圓角外殼；**兩片平行扁平金屬插腳在 +Z 頂部**（`prongs:false` 可關；`prongLen` 預設 0.015、`pinSpacing`、`pinZ` 可調）；**USB-C 輸出孔在 −Z 底面中央**（金屬圈＋橙紅舌片；`port:false` 可關）。插牆時用 root `rx:-90` 令 +Z 插腳指向牆內、−Z 輸出孔朝牆外；桌面上直立時插腳朝上，平放（`rx:90`）可同時看到正面與底部輸出孔 |
| 產品 | `powerbank` | 0.068×0.016×0.140 | 圓角長方外殼、面板、USB-C＋USB-A 接口、4 顆 LED、電源鍵 |
| 產品 | `phone` | 0.072×0.009×0.152 | 圓角機身、屏幕玻璃、背面鏡頭島＋3 鏡頭（金屬圈＋鏡片）、前鏡頭、側鍵 |
| 產品 | `laptop` | 0.330×0.230×0.230（打開高度） | 底座、鉸鏈、後傾屏幕、屏幕內框、5×12 鍵帽＋空白鍵、觸控板（`openAngle` 可調） |
| 產品 | `tv`／`monitor` | 0.620×0.040×0.420 | 窄邊框屏體、屏幕面板、電源指示、頸座＋底座（`stand:false` 可關） |
| 產品 | `speaker` | 0.200×0.180×0.320 | 音箱外殼、前障板、高低音單元（金屬環＋深色振膜＋中心球）、低音反射孔、頂部旋鈕 |
| 產品 | `bottle` | 0.072×0.072×0.230 | 瓶身、肩部錐面、頸、螺紋蓋、蓋環、標籤帶、瓶底凹圈 |
| 產品 | `cup`／`mug` | 0.085×0.085×0.100 | 杯身、加厚杯口環、杯內壁、杯底、杯柄（Torus） |
| 產品 | `can` | 0.066×0.066×0.122 | 罐身、上／下捲邊、罐頂、拉環、標籤帶 |
| 道具 | `camera` | 0.140×0.085×0.100 | 機身、握把、觀景器、快門鍵、轉盤、閃光燈、鏡頭多層筒＋對焦環＋鏡片 |
| 傢具 | `table` | 1.400×0.800×0.750 | 圓角檯面、四邊圍板、四腿 |
| 傢具 | `desk` | 1.600×0.800×0.750 | 同上＋2 抽屜面板＋金屬拉手＋側櫃面板 |
| 傢具 | `chair` | 0.460×0.500×0.920 | 椅座、椅背、4 腿、背支柱（`arms:true` 加扶手） |
| 傢具 | `sofa` | 1.800×0.850×0.820 | 底座、靠背、兩側扶手、座墊／背墊（`seats` 可設 1–4）、4 腳 |
| 傢具 | `lamp` | 0.320×0.320×0.460 | 底座、燈桿、燈罩（錐台＋底環）、燈泡 |
| 道具 | `crate` | 0.500×0.400×0.350 | 箱體、頂蓋、4 角柱、上下／前後加固橫條、金屬鎖扣 |
| 場景 | `door` | 0.900×0.060×2.050 | 門框（左右＋上）、門板、上下凹板、執手＋把手 |

**自訂部件 `parts[]`**（掛在 `model` 之後附加，或單獨用）；每件以「底部中心 z=0」為原點、+Y 正面，整個組合會自動量 bbox 並置中。`charger` 修正方向（2026-12-29）：直立時插腳在頂（+Z）、輸出孔在底（−Z）；放桌面直立 `props.p.z = 桌面高 + 0.037`；平放桌面 `rx:90`，`p.z = 桌面高 + 厚度/2`。
```jsonc
{
  "id": "PR01", "model": "charger", "s": [0.045, 0.028, 0.058], "c": [0.075, 0.08, 0.095],
  "p": [0.0, 0.0, 0.757],           // props：bbox 中心；放 0.72m 桌面直立 → z≈桌面高 + 總高/2
  "parts": [
    { "shape": "rbox", "p": [0, 0.016, 0.030], "s": [0.012, 0.004, 0.006], "bevel": 0.001, "role": "metal" },
    { "shape": "torus", "p": [0, 0.018, 0.030], "r": 0.009, "tube": 0.0015, "rx": 90, "role": "dark" },
    { "shape": "tube", "a": [0, 0, 0], "b": [0.2, 0.1, 0.3], "r": 0.004, "role": "body" }
  ]
}
```
- `shape`：`rbox`（圓角盒，`s:[w,d,h]`＋`bevel`）、`box`、`cyl`（`r,h`＋`bevel`）、`cone`（`r1,r2,h`）、`sphere`（`r` 或 `radii:[rx,ry,rz]`）、`torus`（`r`＝主半徑、`tube`＝管半徑）、`tube`（`a:[x,y,z]`→`b:[x,y,z]`，圓管）。
- 每件可寫 `p`、`rot:[rx,ry,rz]`（度，或 `rx/ry/rz`）、`c` 或 `role`（`body/mid/dark/dark2/light/metal/accent`）。
- 亦可只用 `parts[]` 不寫 `model`（自訂複合產品），或 `t:"model"`＋`preset:"<name>"`。
- 兼容性：舊 `t:"box"|"cyl"|"sph"` 寫法不變；`props` 舊方盒／圓柱現在自動加倒角平滑（`sets` 的牆／地板保持銳利，避免 clay 施工圖受影響）。

**審計要點（加在白模審計）**：① 產品／道具用 `model` 而非單盒；② 比例貼近真實（例如牆插充電器 4.5×2.8×5.8cm 級，不是 30cm 大盒）；③ 正面（接口／鏡頭／屏幕／抽屜）朝向台詞與鏡頭；④ 角色手／腳與產品接觸位置對得上（手唔穿入產品內部）；⑤ 產品不能被白模人台遮到讀唔到接口位；⑥ **產品零變形**：核對建模前已讀齊全部產品參考圖與尺寸，外殼長寬高比例、圓角、插腳／接口／按鍵／鏡頭位置與朝向全部同實物一致，無非等比例拉伸、壓扁、加厚或缺件；至少用直立＋平放（或底視）兩個角度出圖驗證；⑦ **場景家具座向（2026-12-31 用戶定）**：`sets` 內 desk／monitor／chair／lamp／sofa／door 等逐件對照原片核對——靠邊幅牆、屏幕／正面朝向、有無嵌牆（`--validate-only` 會出「嵌入高盒體」警告）、有無懸空；錯就改 `previz.json` 重出 clay，唔好帶錯座向入 refs。提示詞負面詞見 §6，禁止 TELA 照抄白模塑膠質感或模型分件線。

---

## 5. 白模審計（`whiteboxAudit`，寫入 `whitebox_manifest.json` 旁的 `whiteboxAudit.json`）

在白模渲染完成後、進 R-005／G-004／T-007 之前，**審計者先完整 Read 全部劇本（`scriptFiles`）、全部分鏡（`storyboardFiles`）、站位鎖／Space Map／場景鎖（`blockingLockFiles`）並寫入 `whiteboxAudit.auditBasis`**，再逐項核對並寫 `whiteboxAudit.json`（`result:"PASS"|"FIXED"`，且必須包含 `auditBasis`、§5.1 `blockingAudit` 與 §5.2 `transitionAudit` 三段全部 PASS）。**白模存在的目的就是讓場景與人物站位不再漂移**：審計不是只驗幀數／畫幅，而是把每鏡白模放回完整劇本場次＋全部分鏡鏡序中，逐鏡核場景（家具／道具／左右錨點）與人物站位（誰在何處／面向何處／距離關係）是否正確；未完整讀完劇本與分鏡不得開始審計：
1. **幀數／全集覆蓋對齊（2026-12-28 強化）**：先逐項核目標分鏡（`T-003/storyboard*.json` 或 `R-004/storyboard*.json`）**全部 shotId** 是否都在 `previz.json` `shots[].shotId`、`whitebox_manifest.json` `shots[]`、逐鏡 `clips/<code>.mp4`；少一鏡、多一鏡、重複、順序不符 → 白模審計 FAIL。每鏡 `clips/<code>.mp4` 實測幀數（ffprobe `nb_read_frames`）＝spec `frames`；分鏡白模＝成片該鏡 `frames`（`5+17k`）；原片白模＝teardown 換算幀數。**`whitebox_master.mp4` 幀數＝Σ 全部分鏡 frames（且逐鏡順序＝目標分鏡順序）**；manifest `allClipsPresent=true`、`failedCodes=[]`、`totalFrames`／`masterFrames` 相符。核對工具：`node scripts\storyboardCoverageCheck.mjs --folder "<branch>" --scope whitebox`（必須 exit 0）。
2. **畫幅／fps**：＝成片 aspect（9:16 1080×1920／16:9 1920×1080）、24fps、H.264、無音軌。
3. **鏡位對得上分鏡**：每鏡抽首／中／尾 3 格（`--stills` 或 master 抽幀），對 `R-004/storyboard.json`（或 G-002）`compositionLock`：景別（特寫／中景／全景）、機位角度（平視／俯／仰）、主體在畫面位置（左／中／右、前景／後景）、軸線方向一致；**反打鏡不得拍到鏡頭後方家具**（見 T 反向機位規則）。
4. **走位／動作時序**：角色進出畫、倒地、遞物、轉身時刻與 script 的 `startSec/endSec`／`actionSec` 一致；手／腳姿勢、步態、屈膝、站立／坐／跪／蹲／躺、手指方向要同 script 動作一致（唔係只有 root 走位）；爆炸鏡起爆格 `birth` ≥ 台詞結束幀（`speech_end`換算）。
5. **角色可讀**：同一角色全片同色；人台面向（頭部十字線／鼻楔）在首格清晰可辨；手腳／關節球唔可以被場景或道具遮到讀唔清；男女體型與 `build` 一致；不出現角色被鏡頭誤遮擋而無法辨認朝向。
6. **特效讀得清**：爆炸鏡粉霧在起爆格出現、grow 4–8 幀內覆蓋主體；延續鏡首幀即有殘霧、被炸角色不在畫。
7. **沒有禁項**：無 360°／equirect、無鏡像、無文字、無貼圖。
8. **站位／鏡頭轉接審計（2026-12-30 用戶定；硬閘）**：由 §5.1 `blockingAudit`＋§5.2 `transitionAudit` 兩段組成，必須寫入同一份 `whiteboxAudit.json` 且兩段 `status:"PASS"`、逐鏡／逐相鄰鏡全部 PASS；缺一即白模審計 FAIL。審計 PASS 才把白模交給下游（R-005／G-004／T-007）；FAIL → 改 `previz.json` 對應鏡／站位／機位 → `--shots <code> --resume` 重渲染 → 重抽證據 → 重審。

### 5.1 `blockingAudit`（逐鏡場景核對＋人物站位／朝向／左右錨點；必填）

背景：`alienScience60sV2` 二采 A6／B2／B4／B6／B12 被用戶退回「外星人 C01 站位應似 A2／A4」；根因是舊白模 clip 本身畫錯站位（C01 被放床頭櫃左邊面向鏡頭），舊 prompt 又寫錯左右，TELA 跟白模錯位、二采 canvas 精修更把錯位鎖實。用戶強調：**「白模的意義就是場景和人物站位不再漂移，白模視頻需要嚴格審計，需要完整了解劇本和分鏡，然後審計白模視頻中的場景和人物站位進行核對。」** 故白模 clip 必須逐鏡做場景核對＋人物站位核對，不可只驗幀數／畫幅。

先寫 `whiteboxAudit.auditBasis`（審計前提，硬檢）：
```jsonc
"auditBasis": {
  "scriptFiles": ["T-002/script.json"],                 // 全部劇本檔；必須存在
  "storyboardFiles": ["T-003/storyboard60s.json"],      // 全部分鏡檔；必須存在
  "blockingLockFiles": ["T-006/telaAssets/SCENE_BLOCKING_LOCK.md"], // 站位鎖／Space Map／場景鎖
  "readFullScript": true,                               // 必須 true：完整讀完全部場次／對白／動作，不可只讀摘要
  "readFullStoryboard": true,                           // 必須 true：完整讀完全部鏡頭鏡序／compositionLock／轉場
  "scriptReadSummary": "完整讀完劇本：場景…人物關係…本段劇情…",
  "storyboardReadSummary": "完整讀完全部分鏡：鏡序…每鏡機位／景別／轉場…",
  "blockingLockSummary": "完整讀完站位鎖：SC01 幾何、反打 A/B 左右、C01/C02 站位…"
}
```
`blockingAudit` schema：
```jsonc
"blockingAudit": {
  "schema": "whitebox-blocking-audit.v2",
  "status": "PASS",                         // 必須 PASS；PENDING／FAIL 即擋生成
  "referenceDocs": ["T-006/telaAssets/SCENE_BLOCKING_LOCK.md"],
  "shots": [
    {
      "code": "B2", "shotId": "S05",
      "scriptBasis": "劇本場次 S05：C01 站床邊面向床頭櫃／C02 方向說出…",   // 對應完整劇本的場次／對白／動作
      "storyboardBasis": "分鏡 SH05／B2：compositionLock 中景…反打 A…",   // 對應全部分鏡鏡號＋compositionLock
      "sceneCheck": "場景核對：木床頭櫃左中、壁燈左中、牆插左中、百葉窗右後，無多餘傢具／道具", // 場景幾何／家具／道具／左右錨點
      "characterBlocking": "人物站位核對：C01 站床頭櫃實際右側＝畫面右側，面向左，與床距離…；C02 不入畫", // 人物位置／朝向／距離／相互關係
      "sceneVerdict": "PASS",                // 場景核對必須 PASS
      "characterVerdict": "PASS",            // 人物站位核對必須 PASS
      "cameraSide": "reverse_A / OTS_A（CAM_B，床頭牆一側反打）",   // 機位名稱／方向；反打要寫明 A/B
      "positionOnScreen": "C01 站畫面右側、床頭櫃右邊（畫面中右），床不入畫",
      "facing": "C01 面向畫面左（望向畫左床／C02 位置）",
      "leftRightCheck": "木床頭櫃左中／壁燈左中／牆插左中／百葉窗右後（反打 A 錨圖）",
      "anchorMatch": true,                  // 對得上 canonical 錨圖／站位鎖
      "notMirrored": true,                  // 必須 true；反打／OTS 不可左右鏡像
      "verdict": "PASS",                    // PASS／FAIL；缺或非 PASS 即 FAIL
      "evidenceFrames": ["qa/audit/B2_f0001.jpg", "qa/audit/B2_f0028.jpg", "qa/audit/B2_f0056.jpg"],
      "notes": "首／中／尾格 C01 均在畫面右側面向左；木櫃在左中；無鏡像。"
    }
  ]
}
```
核對規則（每鏡都要，不可抽樣）：
- **先完整讀劇本＋全部分鏡**：`auditBasis` 必須列齊劇本檔、分鏡檔、站位鎖檔且檔案存在；`readFullScript:true`、`readFullStoryboard:true`；三份閱讀摘要非空。未完整讀完就開始判 PASS → 審計無效。
- **對照真值**：`previz.json` 的 `cast[].p/face`、`sets` 世界座標、`SCENE_BLOCKING_LOCK.md`／Space Map、本鏡 canonical 錨圖（如 `SC01_BLOCKING_OTS_A_V7.PNG`）；不得只拿 storyboard 文字自證。
- **反打／OTS 分開核左右**：主視角與反打 A／反打 B 的左右、遮擋、前景道具是不同畫面；反打必須按反打錨圖逐項核（例 SC01 反打 A＝木床頭櫃／壁燈／牆插在左中、百葉窗在右後、C01 在床頭櫃實際右側＝畫面右側面向左，床不入畫）。不得把主視角「櫃在右、床在左」套到反打鏡。
- **書面欄位不可留空**：`scriptBasis`、`storyboardBasis`、`sceneCheck`、`characterBlocking`、`cameraSide`、`positionOnScreen`、`facing`、`leftRightCheck`、`notes` 全部非空；`sceneVerdict:"PASS"`、`characterVerdict:"PASS"`、`anchorMatch:true`、`notMirrored:true`、`verdict:"PASS"`；`evidenceFrames` ≥2 張（首／中／尾格）且檔案存在。
- **FAIL 處理**：改 `previz.json` 該鏡 `cast[].p/face`（或 `anim`）、`camera.keys`／反打機位、`sets` 擺位 → `whiteboxPreviz.mjs --shots <code> --resume` 重渲該鏡 → 重抽證據 → 重寫 `blockingAudit` → PASS 才可入 `<Video 1>`。

### 5.2 `transitionAudit`（逐相鄰鏡轉接／軸線／視線／動作；必填）

核相鄰鏡（spec 順序第 i → i+1，共 N−1 對；N=1 時 `transitions:[]` 且 status PASS）：
```jsonc
"transitionAudit": {
  "schema": "whitebox-transition-audit.v1",
  "status": "PASS",
  "transitions": [
    {
      "from": "A6", "to": "A7",
      "sameAxis": true,                    // 同一 180° 軸線／未跳軸
      "screenDirectionMatch": true,        // 角色移動／視線螢幕方向接得上
      "gazeMatch": true,                   // 前一鏡尾與後一鏡首的視線／面向接得上
      "positionContinuity": true,          // 站位／座位／高度／道具位置無瞬移
      "actionContinuity": true,            // 動作階段（如手勢、插電、轉身）接得上
      "noUnintendedMirror": true,          // 無非設計的左右鏡像／反轉
      "verdict": "PASS",
      "evidenceFrames": ["qa/audit/A6_f0073.jpg", "qa/audit/A7_f0001.jpg"],
      "notes": "A6 尾 C01 面向左伸手；A7 首同向承接，未跳軸。"
    }
  ]
}
```
- 每對必有兩格證據：前一鏡尾格＋後一鏡首格；任何必填 flag 非 `true`、缺 pair、verdict 非 PASS、notes 空、證據檔不存在 → FAIL。
- 轉接 FAIL 不准只改 T-007 prompt 補救；先修白模該鏡／機位／站位／動作，重渲重審 PASS。

### 5.3 證據包＋硬檢命令（2026-12-30）
```powershell
# 1) 抽出每鏡首／中／尾格 + 寫白模審計填寫模板（verdict 初始 PENDING；自動寫入 qa/audit/whiteboxAudit.addon.template.json）
#    模板已自動填好找到的 scriptFiles／storyboardFiles／blockingLockFiles；審計者必須先完整 Read 全部劇本＋全部分鏡＋站位鎖，填 auditBasis 三份摘要及 readFullScript／readFullStoryboard=true，未讀完不得審！
node "D:\Los-TELA-WebUI-Windows\skills\T-telaPipeline\scripts\whiteboxVideoAudit.mjs" --folder "<branch>"
# 產物：<whitebox>/qa/audit/<code>_f0001.jpg｜<code>_f<mid>.jpg｜<code>_f<last>.jpg
#       <whitebox>/qa/audit/whiteboxAudit.addon.template.json
# 2) 逐張 Read 審計後，把 auditBasis／blockingAudit／transitionAudit 三段貼入 whiteboxAudit.json，再硬檢：
node "D:\Los-TELA-WebUI-Windows\skills\T-telaPipeline\scripts\storyboardCoverageCheck.mjs" --folder "<branch>" --stage first --scope whitebox
# 必須 exit 0；FAIL → 不得一采（shotQueue --stage first 會拒生成）
```
- `storyboardCoverageCheck.mjs` 已硬檢：`auditBasis` 缺段／劇本或分鏡或站位鎖檔不存在／`readFullScript` 或 `readFullStoryboard` 非 true／閱讀摘要空白、`blockingAudit`／`transitionAudit` 缺段、status 非 PASS、逐鏡漏／PENDING／FAIL、`sceneVerdict`／`characterVerdict` 非 PASS、必要文字欄空白、flags 非 true、證據檔不存在、轉接漏 pair → `overall=FAIL`、exit 1。`shotQueue.mjs --stage first`、`auditIntegrityCheck.mjs`、`shotConcat`、`gate` 全部共用此檢查；**白模審計未 PASS 不得送 `<Video 1>`，亦不得用錯站位白模 clip 做二采 canvas 源**。

---

## 6. T 技能（T-007）如何使用白模影片

- **T 不生成白模**，只讀 `<branch>/R-004/whitebox/clips/<code>.mp4`（R 系列）或 `<branch>/G-003/whitebox/clips/<code>.mp4`（G 系列）；亦可用 `segments.json` 的 `shots[].whiteboxClip` 明確指定（相對 branch 或絕對路徑）。
- `T-telaPipeline/scripts/shotPlanLib.mjs` 的 `buildShotPlan` 會自動把該鏡白模 clip **附到該鏡 `refs` 尾端**（`item.whiteboxClip` 記錄路徑；每次 `shotQueue` 啟動用 `syncWhiteboxRefs` 對齊既有 `shotQueue.json`）；`shotQueue` 把整段各鏡的 `refs` 寫入同一 storyboard 計畫的 `shots[].refs`，`telaGenerate` 逐鏡上傳並保留每鏡自己的 **`<Video 1>`**（圖片仍是每鏡本地 `<Picture 1..N>`，最多 9 張；白模影片不佔 9 張圖片名額，且每鏡只准 1 支影片）。
- **整段一個 job，不是逐鏡 job（2026-12-27 修正）**：同段各鏡各自帶不同白模 clip、不同圖片組合或 0 refs，全部由 `shots[].refs` 在同一個 TELA storyboard job 內逐鏡套用（TELA 服務端原生支援），`shotQueue --stage first --auto` 不再因 refs 不一致退回逐鏡生成；也符合「路人鏡不共用主角圖」。只有 T-008 審計後個別問題鏡才用 `--code <鏡> --force` 單鏡重抽（仍帶本鏡白模 `<Video 1>`）。
- **提示詞硬規則**：R-005／G-004 的每鏡 `h3.cn`／`h3.en`／`telaAssets/prompts/<code>.txt`（及 `videoPrompts.json`）必須有一行白模參考句（同一角色全片一致寫法）：
  - EN：`WHITEBOX PREVIZ REFERENCE: <Video 1> is a low-poly gray-box blocking previz for this shot only — follow its camera angle, lens/framing, subject blocking, screen direction and action timing; do NOT copy its clay colors, primitive shapes or lighting; final look comes from <Picture N> references and the description below.`
  - CN：`白模預演參考：<Video 1> 僅為本鏡灰盒走位預演——鏡位、焦段構圖、主體走位、螢幕方向與動作時序一律跟 <Video 1>；不得照抄其白模顏色、幾何造型或燈光；最終質感以 <Picture N> 資產參考與以下描述為準。`
  - 同時在 `np.txt`／`globalNegativePrompt` 加：`copying whitebox previz clay colors, gray-box placeholder look, low-poly mannequin shapes, sculpted mannequin body, clay joint doll, boxy placeholder product shapes, previz overlay text`（避免生成出灰模質感、人台關節球造型或盒狀假產品）。
- **二采／超分**：沿用 T 原流程（源＝上一階段母版），**不重複附白模**；只有一采（含一采單鏡重抽）帶 `<Video 1>`。
- **缺白模（2026-12-28 改為硬閘，不再只警告）**：`shotQueue --stage first` 若任何一鏡缺 `whiteboxClip`，或 `storyboardCoverageCheck.mjs` 覆蓋 FAIL（白模 spec／clips／whitebox_master／whiteboxAudit、提示詞缺 `<Video 1>` 參考句、shotQueue 少鏡／多鏡／順序錯）→ **直接 FAIL、不生成**。新舊項目一視同仁：必須先補齊白模（含 `whitebox_master.mp4` 覆蓋目標分鏡全集）＋提示詞白模參考句＋ `shotQueue.json` 全部 24 鏡（見第 8 節）。
- **白模入片前硬檢（2026-12-30 新增）**：T-007 只可讀經 §5.1 `blockingAudit`（逐鏡站位／朝向／左右／無鏡像）與 §5.2 `transitionAudit`（逐相鄰鏡軸線／視線／位置／動作／無意外鏡像）全 PASS 的白模 clip；`whiteboxAudit.json` 缺段、status 非 PASS 或任一鏡／轉接 FAIL → `storyboardCoverageCheck.mjs` FAIL，不得生成。二采若沿用一采 canvas，若一采源錯誤，必須回退重做一采，不可在二采用 prompt 修站位。
- T-008 審計（`references/audit-guide.md`）：如成片機位／走位明顯偏離白模（`<Video 1>`），按「構圖／走位偏離」記問題並引導 `shotQueue --stage first --code <鏡> --force` 重抽（先確認 prompt 的白模參考句與 clip 正確）。

---

## 7. `--clay`：場景資產同源母版（2026-12-27 r15 用戶定；只 A／B 兩角位）

> 背景：場景資產由五步改為「Blender `sets` 同源導出＋只 A／B 兩張寫實錨圖入 refs」。施工圖、標注圖、clay 幾何真值不再各自 AI 生成，全部由同一個 `previz.json` 的 `sets`（按 Space Map 建的真實尺寸 3D 盒模型）同源導出——幾何唯一來源，零漂移；再用 clay A／B 當第一參考圖渲寫實錨圖（image_edit），審計 PASS 才入 refs。場景資產規範全文見 `references/scene-anchor-and-spatial-continuity.md` §0。

### 7.1 命令
```powershell
# R 系列（R-004 資產階段）
node "D:\Los-TELA-WebUI-Windows\skills\T-telaPipeline\scripts\whiteboxPreviz.mjs" --spec "<branch>\R-004\whitebox\previz.json" --clay --out "<branch>\R-004\sceneAssets"
# G 系列（G-003 資產階段）
node "D:\Los-TELA-WebUI-Windows\skills\T-telaPipeline\scripts\whiteboxPreviz.mjs" --spec "<branch>\G-003\whitebox\previz.json" --clay --out "<branch>\G-003\sceneAssets"
```
- 選項：`--scene SC01,SC03`（只出指定 scene）；`--width 2048 --height 1152`（默認）；`--samples 16`（AA，默認 16；草稿可 8）；`--dry-run`（只列將會輸出的 scene／檔案）；`--json`（機讀結果）。
- `--clay` 只渲 4 張靜止 PNG／scene，不渲影片、不拼 master；每 scene 約 3 秒（RTX 3070 Ti 實測 4×2048×1152 房間場景共 3 秒內）。`--clay` 不影響 `--validate-only`／`--stills`／正常 clips 渲染。

### 7.2 `clay` spec 塊（`previz.json` 可選鍵，全部有默認）
```jsonc
"clay": {
  "width": 2048, "height": 1152,          // 默認 16:9 2048×1152
  "eyeHeight": 1.5,                        // 相機高度（米，人眼）
  "hfov": 84,                              // 水平視場（度）；默認 84 → 36mm 感光 ↔ lens≈20mm（tan(42°)*36/2≈16.2mm 取 18–20mm）
  "inset": 0.35,                           // CAM_A／CAM_B 距場景 bbox 角落的內縮量（米）
  "samples": 16,
  "scenes": {
    "SC01": {
      "camA": [-1.65, 2.15], "lookA": [0, 0],   // 可選：覆蓋 CAM_A 座標／望向點（缺省＝bbox 左上角→中心）
      "camB": [1.65, -2.15], "lookB": [0, 0],   // 可選：覆蓋 CAM_B
      "lens": 20,                                // 可選：焦距 mm（缺省由 hfov 換算）
      "marks": [                                 // 可選：站位標記；缺省＝自動取 shots[set==SCxx].cast 首幀 p／face
        { "label": "C01", "p": [-0.6, 0.4], "face": 20, "c": [0.85, 0.55, 0.30] }
      ],
      "wallLabels": { "N": "床頭牆", "E": "窗牆" }, // 可選：俯視圖四邊標名
      "world": [0.55, 0.57, 0.60]                // 可選：背景色
    }
  }
}
```
- **CAM_A／CAM_B 定義（默認）**：`sets.SCxx` 全部 items 的世界座標 bbox（minX..maxX、minY..maxY；+Y＝北／上、+X＝東／右）；**CAM_A＝俯視圖左上角（西北角）＝[minX+inset, maxY−inset]，望向 bbox 中心；CAM_B＝俯視圖右下角（東南角）＝[maxX−inset, minY+inset]，望向 bbox 中心**；相機 z＝eyeHeight、目標 z＝eyeHeight（水平平視），焦距由 hfov 換算（默認 ≈20mm）。
- 若人物站位命名要對調（例：男主身後＝A、女外星人身後＝B）→ 用 `clay.scenes.SCxx.camA／camB` 互換座標即可，圖檔名 `CAM_A`／`CAM_B` 不變。
- `sets` 建議建法：地板 `plane`（大於房間）、牆 `box`（可控矮牆做剖切效果，但須保留清晰牆角線）、門窗位置用牆開洞或薄片表示、傢具 `box`（床／床頭櫃／桌／櫃）、壁燈 `sph`、牆插 `box`、桌面道具 `box`；**+Y＝北（床頭牆）、+X＝東（窗牆）**，不鏡像。

### 7.3 產物（`<out>/`，默認 `<previz.json 目錄>\scene`；R/G 項目用 `R-004/sceneAssets`、`G-003/sceneAssets`）
```
<out>/
├── SC01_PLAN_TOPDOWN.png     ← 正交俯視施工圖（90° 垂直向下、剖切矮牆、關陰影、+Y 上＝北、16:9 2048×1152、純空景無人）；只作布局母版，不入 refs
├── SC01_PLAN_annot.png       ← 俯視圖疊 CAM_A（藍點，左上/西北）／CAM_B（橙點，右下/東南）＋標籤＋HFOV 楔線＋站位 marks（圓點＋面向箭頭）＋wallLabels；只作核對母版，不入 refs
├── SC01_clay_CAM_A.png       ← CAM_A clay 幾何真值（左上/西北角望向東南；人眼 1.5m、水平、HFOV≈84°、16:9 2048×1152）；不入 refs
├── SC01_clay_CAM_B.png       ← CAM_B clay 幾何真值（右下/東南角望向西北）；不入 refs
└── clay_manifest.json        ← { schema:"whitebox-clay-manifest.v1", specSha256, generatedAt, blender, scenes:[{scene, camA, camB, lookA, lookB, inset, eyeHeight, hfov, lens, bbox, files:{topdown, annot, clayA, clayB}}] }
```
- 輸出 END 標記：stdout 每場景一行 `WB_CLAY_JSON {...}`，全部完成 `WB_CLAY_DONE`；Node 端會驗 4 張 PNG 存在、16:9、尺寸＝期望（不符即 exit 1）。

### 7.4 場景資產新流程（`--clay` 在其中的位置）
1. **Space Map 寫死**（R-004 場景卡／G-002 storyboard／T-003 分鏡 `sceneLock.spaceMap`）→ 在 `previz.json` 的 `sets` 建真實尺寸 3D 盒模型（一個 `SCxx` 一組 `sets`，相關鏡 `shots[].set` 指向同一個 `SCxx`，`marks` 可寫站位）。
2. `whiteboxPreviz.mjs --clay --out …\sceneAssets` → 拿 `SCxx_PLAN_TOPDOWN.png`／`SCxx_PLAN_annot.png`／`SCxx_clay_CAM_A.png`／`SCxx_clay_CAM_B.png`。
3. **image_edit 渲寫實空景錨圖**：以 clay A／B 為第一參考圖（俯視圖＋風格圖輔參），按場景提示詞渲 `refs/SCxx_CAM_A.png`／`SCxx_CAM_B.png`——16:9、2048×1152、純空景無人物、清晰豎直牆角線、窗只嵌轉角後側牆帶強斜透視、家具方位同俯視圖不鏡像、反打機位不畫鏡頭後方家具；`containsProduct:true` 用 `PR01` 產品圖輔參。
4. **審計**：寫 `sceneAssetAudit.json`（R：`R-004/sceneAssetAudit.json`；G：`G-004/telaAssets/sceneAssetAudit.json`；T：`T-006/telaAssets/sceneAssetAudit.json`），逐張核 16:9、純空景無人物、與俯視圖家具一致、A／B 互為 180° 對角、無鏡像；跑 `node scripts\sceneAssetAuditCheck.mjs --folder "<branch>"` exit 0；全部 PASS → 只 `SCxx_CAM_A`／`SCxx_CAM_B` 兩張入 `refs/`。
5. **`anchorSet.json`**：每 scene 記 `plan`／`annot`／`clayA`／`clayB`／`anchorA`／`anchorB`／`diagonalCheck`／`shots{code: 錨圖}`；施工圖／標注圖／clay 永不入 refs；一鏡只用自己機位那張；兩角位覆蓋不了 → 拆多個 `SCxx`（每個仍只兩張）。
6. 場景錨圖齊備後才渲 `whitebox/clips`（分鏡白模影片）→ T-007 `<Video 1>`。
---

## 8. 目標分鏡全集覆蓋硬閘（`storyboardCoverageCheck.mjs`，2026-12-28 用戶定）

> 背景（必須记住的教訓）：`alienScience60sV2` r15 一采只有 19 鏡（A1–A7、B1–B12），T-003 的 SH08–SH12（充電器內部 5 鏡）在白模 spec、白模 clips、`whitebox_master.mp4`、逐鏡提示詞、`shotQueue.json`、審計、母版中全部消失；舊 `auditIntegrityCheck.mjs` 只遍歷「已入佇列且 `status=done`」的鏡，對「T-003 全集」零比對，因此自洽 PASS。用戶明確要求：**審計一定要對比是否全部分鏡都出現，少一鏡就要 FAIL；白模視頻同樣要覆蓋全部分鏡**。

### 8.1 工具與命令
- 腳本：`D:\Los-TELA-WebUI-Windows\skills\T-telaPipeline\scripts\storyboardCoverageCheck.mjs`（可 CLI，亦可被其他腳本 import `evaluateStoryboardCoverage`／`checkWhiteboxSpecCoverage`）。
- 命令：
```powershell
# 只核白模（spec／clips／whitebox_master／whiteboxAudit）
node skills\T-telaPipeline\scripts\storyboardCoverageCheck.mjs --folder "<branch>" --stage first --scope whitebox
# 核白模＋逐鏡提示詞＋shotQueue（生成前／審計用）
node skills\T-telaPipeline\scripts\storyboardCoverageCheck.mjs --folder "<branch>" --stage first --scope production
# 全鏈核到 T-007 母版（拼接後／Gate 用；預設）
node skills\T-telaPipeline\scripts\storyboardCoverageCheck.mjs --folder "<branch>" --stage first --scope all
```
- 輸出報告：`<branch>\T-008\storyboardCoverage_<stage>.json`（`overall: PASS|FAIL`、`storyboard.total/shotIds`、`whitebox.*`、`prompts.*`、`queue.*`、`master.*`、`fails[]`）。exit 0＝PASS；1＝FAIL；2＝用法錯誤。
- 目標分鏡來源：`T-003/storyboard60s.json` → `T-003/storyboard.json` → `T-003/script.json` → `R-004/storyboard_v3.json` → `R-004/storyboard.json`（優先含 `shots[]` 者）；每鏡以 `shotId`（`s.id`）為唯一鍵，按分鏡順序比對。
- 白模目錄：`--whitebox` 指定優先；否則搜 `T-004/whitebox`、`R-004/whitebox`、`G-003/whitebox`、`G-004/whitebox`（需有 `previz.json`）。

### 8.2 硬檢項目（任何一項 FAIL → `overall=FAIL`）
1. **白模 spec**：`previz.json` `shots[].shotId` 必須逐一覆蓋目標分鏡全部 shotId；重複／缺鏡／多出非目標鏡 → FAIL。每鏡 `frames` 為整數且 `5+17k` 對齊；`defaults.handheld=0`、每鏡 `camera.handheld=0`。
2. **白模 manifest**：`whitebox_manifest.json` `shots[]` 覆蓋全部目標鏡；`allClipsPresent=true`、`failedCodes=[]`；`totalFrames`＝spec 全部鏡 frames 合計；逐鏡 `frames` 與 spec 相同。
3. **白模 clips**：每個目標鏡 `clips/<code>.mp4` 存在，ffprobe 實測幀數＝spec `frames`（且＝shotQueue 該鏡 `frames`）。
4. **白模母版**：`whitebox_master.mp4` 存在，實測幀數＝Σ 全部分鏡 frames（＝全部目標鏡 clips 之和）；manifest `masterFrames` 相符、`masterSha256` 與實際檔案相符。
5. **白模審計**：`whiteboxAudit.json` 存在、`result`／`verdict` 為 `PASS`／`FIXED`；若記錄 `totalFrames`、`masterSha256`、`shotOrder`、`items[].verdict`，必須與現行 spec／master 相符（白模改動後未重審即 FAIL）。
6. **逐鏡提示詞**：`shotQueue.json` 每鏡 `promptFile` 存在非空，且含 `<Video 1>` 及白模參考句（`WHITEBOX PREVIZ REFERENCE` 或 `白模預演參考`）；否則 FAIL。
7. **shotQueue 全集**：`items[].shotId` 按順序逐一等於目標分鏡全集（不得缺鏡／多鏡／重複／順序錯）；每鏡 `frames`＝白模 spec `frames`；`whiteboxClip` 及 `refs` 內本鏡白模 clip 存在（`<Video 1>`），実測幀數＝該鏡 frames。
8. **T-007 母版（scope=all）**：`T-007/masters/master_<stage>.json` `mode=perShotConcat`；`clips[]` 鏡序＝目標分鏡全集；每鏡 `frames`＝白模 spec；clips 合計＝白模全集 Σ frames；`expectedFrames`／`actualFrames` 與實際 `master_<stage>.mp4` ffprobe 幀數三者一致。

### 8.3 接入點（生成→審計→拼接→Gate 的硬閘順序）
1. **白模生成（`whiteboxPreviz.mjs`）**：渲染前先跑 `checkWhiteboxSpecCoverage`（`--validate-only`／`--dry-run`／`--stills` 亦檢）；spec 未覆蓋目標分鏡全集 → exit 1 不渲染。渲染完寫 manifest 後再跑 `evaluateStoryboardCoverage(scope=whitebox, requireWhiteboxAudit=false)` 核 clips／master 實測幀數；FAIL → exit 1。（`R-001/whitebox` 原片拆解白模不套分鏡覆蓋。）
2. **一采前（`shotQueue.mjs --stage first`，含 `--auto` 與 `--code … --force`）**：任何鏡缺白模 clip → 直接 FAIL（不再只警告）；再跑 `scope=production` 覆蓋硬閘（白模＋提示詞＋shotQueue），FAIL → 不生成。
3. **T-008 審計（`auditIntegrityCheck.mjs`）**：先跑 `scope=production` 覆蓋硬閘；覆蓋 FAIL → 報告 `storyboardCoverage.overall=FAIL`、`auditIntegrity.overall=FAIL`（即使已入佇列的鏡逐鏡 PASS 也不能整體 PASS）。
4. **母版拼接（`shotConcat.mjs --stage <stage> --segment all`，含 Step 1Z `--skipAuditGate`）**：拼接前 `scope=production` FAIL → 不拼；拼接後 `scope=all`（帶本次實際 `masterFile`／`masterReport`）再核 clips 鏡序／合計幀數／母版實測幀數，FAIL → exit 1。`--allowPending`／`--replace` 預覽除外。
5. **Gate（`gate.mjs deliver`／`record`）**：`deliver first|upscale|final|review` 前必跑覆蓋硬閘（正式階段 `scope=all`；`review` 用 `scope=production`＋當次母版）；`record --gate first` 前再跑 `scope=all`；FAIL → 不得交付記錄／不得記 Gate 通過。**2027-01-01 新流程**：`record` 只接受 `--gate first`（Gate 1 一采）；二采／超分＝自動關卡（免確認），用 `gate.mjs verify --gate second|upscale` 自動核「全鏡 done＋T-008 PASS＋母版存在且唔早於最後鏡頭」；`deliver --stage second` 新流程唔用；最終預覽用 `deliver --stage upscale` ＋ `deliver --stage final`，用戶講「通過／交付／成片」後 `gate.mjs accept --note "<原文>"`。

### 8.4 白模改動後的同步順序
`previz.json` 改鏡（新增／刪除／改 frames／走位）→ `whiteboxPreviz.mjs`（spec 覆蓋預檢 → 渲染 clips → 重拼 `whitebox_master.mp4` → 重寫 manifest）→ 重做白模視覺審計並更新 `whiteboxAudit.json`（PASS/FIXED、同步新 `totalFrames`／`masterSha256`／`shotOrder`）→ 同步 `shotQueue.json`（該鏡 `frames`／`whiteboxClip`／`refs`／`promptFile`，新增鏡補齊 item 與 segments）→ 重跑 `storyboardCoverageCheck.mjs --scope production` PASS → 才可一采。
