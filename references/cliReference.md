# T-007 參數、選項與指令範例（完整參考）

> **2027-01-01 新流程覆寫（v2.9.1）**：`shotQueue --approve` 新流程只用 `--approve first`（Gate 1 一采，等用戶「通過」後）。**二采、超分＝自動關卡**：`shotQueue --stage second --auto` → 全鏡 T-008 PASS → `shotConcat --stage second --segment all` → 直接 `shotQueue --stage upscale --auto`；`--approve second` 只留舊相容（會 log 提示唔使再用）。`gate.mjs record` 只接受 `--gate first`；`gate.mjs verify --gate second|upscale` 改為自動核對（全鏡 PASS＋母版存在且唔早於最後鏡頭）。新增 `gate.mjs accept --folder "<branch>" --note "<原文>"`（最終預覽後用戶講「通過／交付／成片」時用，之後發乾淨冇鏡號 `T-009\final_master.mp4`）。

> 本檔是 SKILL.md 原本的「預設參數／選項／指令範例」完整版；SKILL.md 只留摘要。

## 預設參數

### 一采

| 參數 | 預設值 |
| --- | --- |
| 模式 | `Ref2VA` |
| 畫幅比例 | `16:9`（依使用者輸入） |
| 一采像素量 | `0.5 MP`（480P） |
| 分鏡時長 | 前 N−1 鏡各 `15` 秒（`360` 幀，對齊後 `362` 幀）；最後一鏡 = 輸入總時長 − 15 × (N−1)，對齊 `17k+5` |
| `shots[].chain` | `true` |
| `saveShots` | `true` |
| 預設場景 `balanced` | 採樣器 `lcm`、`steps 8`、`cfg 1` |
| 預設場景 `action`（武戏） | 採樣器 `er_sde`、`steps 15`、`cfg 1`、固定 knots |
| 種子 | `-1`（隨機） |

武戏固定 knots：
`1, 0.99, 0.975, 0.95, 0.915, 0.87, 0.81, 0.735, 0.645, 0.545, 0.435, 0.325, 0.22, 0.13, 0.055, 0`

### 模型與加速／顯存

| 參數 | 預設值 |
| --- | --- |
| `checkpoint` | `minimax_h3_ref2va_pruned_int8_convrot`（Ref2VA；FL2VA 已移除，不使用 FL2VA 模型） |
| `textEncoder` | `qwen3vl_32b_minimax_h3_int8_convrot` |
| `videoVae` | `minimax_h3_video_vae_int8_convrot` |
| `audioVae` | `minimax_h3_audio_vae_fp32` |
| `latentUpscaler` | `minimax_h3_latent_upscaler_3d_fp16` |
| `quant` | `auto` |
| `vaeVideoDecQuant` | `int8` |
| `spark` | `off` |
| `stepCache` | balanced：`taylor`；**武戲（`--scene action`）自動改 `off`** |
| 分窗預設 | balanced：`auto`（不傳 `windowFrames`／`windowOverlap`）；**武戲（`--scene action`）＝`single`（`windowFrames`=最長鏡幀數、`windowOverlap=0`；`--temporal` 除外）** |
| `vramBudget` | `8gb` |
| `crf` | `18` |
| `pixFmt` | `yuv420p` |

### LoRA

| LoRA | 模式 | 強度 |
| --- | --- | --- |
| `MysticXXX_MMH3-V1` | `fold` | `0.35` |
| `pika_h3_flex_ref2va_v1_bf16` | `fold` | `1` |

### 二采

| 參數 | `balanced`（默认均衡） | `action`（武戏） |
| --- | --- | --- |
| 二采像素量 | `0.92 MP`（720P） | `0.92 MP`（720P） |
| `steps` | `3` | `3` |
| `denoise` | `0.7` | `0.75` |
| 採樣器 | `lcm` | `er_sde` |
| `cfg` | `1` | `1` |
| Latent 模型 | `minimax_h3_latent_upscaler_3d_fp16` | 同左 |

二采尺寸沿用一采畫幅比例並對齊 32px。

### 超分

| 參數 | 預設值 |
| --- | --- |
| 超分模型 | `relayvsr-x2` |
| 量化 | `auto` |

## 選項

| 選項 | 說明 |
| --- | --- |
| `--folder <資料夾或GitHub URL>` | 素材資料夾（所有指令必填；可為本機路徑或 GitHub 倉庫 URL） |
| `--repo <GitHub URL或owner/repo>` | GitHub 倉庫；支援 `/tree/<分支>/<視頻目錄>`（自動拉取整個專案）；每次執行先拉取最新內容再上傳到本機 Tela |
| `--subdir <子資料夾>` | GitHub 倉庫內的素材／分支子資料夾；未指定時自動偵測唯一含提示詞的資料夾 |
| `--repoDir <快取資料夾>` | GitHub 倉庫本機快取位置，預設 `E:/projects/<repo>`（與提示詞來源同一專案目錄） |
| `--projectDir <資料夾>` | 分支／輸出根目錄；產物存到 `<projectDir>/T-007` |
| `--duration <秒>` | 總時長（秒）；抽卡／試片／成片必填；二采／二采+超分／超分忽略 |
| `--source <jobId或影片路徑>` | 二采／二采+超分／超分來源；省略時優先使用資料夾內唯一影片，否則取最新完成影片 |
| `--scene <balanced\|action>` | 一采／二采預設；可用中文「均衡」「武戏」。**用戶講「打斗戏／打鬥戲／动作戏／動作戲」一律用 `action`（武戲）**：一采 `er_sde`／`steps 15`／`cfg 1`／固定 knots、`stepCache=off`、`windowFrames=最長鏡幀數`／`windowOverlap=0`（single 整鏡一窗）；二采 `er_sde`／3 步／`denoise 0.75`；`shotQueue.mjs`／`telaGenerate.mjs`／`segmentQueue.mjs`／`secondBatch.mjs` 一采、二采、重抽都要顯式帶 `--scene action`（默認 `balanced`；`--temporal` 與 windowFrames 互斥，該模式只改 `stepCache=off`） |
| `--aspect <16:9\|9:16\|1:1>` | 畫幅比例，預設 `16:9` |
| `--mp <0.5>` | 一采像素量，預設 `0.5` |
| `--secondPassMp <0.92>` | 二采像素量，預設 `0.92` |
| `--shotSeconds <15.08>` | 非最後分鏡秒數，預設 `15.08` |
| `--onlyShot <N[,M]>` | 局部重抽：只生成指定分鏡段（1 起算，例：`2` 或 `2,3`）；配合 `--firstFrame` 對齊上一段尾幀 |
| `--firstFrame <圖片路徑>` | 局部重抽首幀（通常為上一段尾幀圖）；單鏡模式帶入 `firstFrame`（Ref2VA 引導，跨鏡人物替換不建議） |
| `--lastFrame <圖片路徑>` | 尾幀引導圖（可選；Ref2VA 鏡頭內動作引導用，不建議跨鏡人物替換） |
| `--refs <檔案1,檔案2,...>` | 單鏡模式（`--promptFile`）指定該段參考圖，最多 9 張、依段內 `<Picture 1..K>` 順序；覆蓋素材池全部 refs（分段參考圖預算用） |
| `--plan <subShotPlan.json>` | **人臉修復必填**（2026-12-27）：只修 T-008 審計有問題的分鏡區間；每鏡必須**嚴格少於 60 秒（<1440 幀 @24fps，等於 60 秒也拒絕）**；無 `--plan` 直接拒絕；再合成回原成片（其餘保留、音軌對齊） |
| `--promptFile <文字檔>` | 單鏡重抽：直接使用該檔作為提示詞（例：該分鏡的 `[Shot N]` 提示詞），不掃描 A–E |
| `--shotsFile <storyboard.json>` | 分段 storyboard 模式：一個 job 多分鏡整段生成（`shots[]` 含 `prompt`／`promptFile`、`promptNeg`、`frames` 17k+5、可選 `seed`／`cfg`／`chain`；≤32 鏡；同 job 共用 `--refs` 全域參考圖；與 `--promptFile` 互斥）；亦可用於任意影片來源的整段二采 |
| `--negativePromptFile <文字檔>` | 單鏡重抽反向提示詞（未指定時沿用素材資料夾 `np.txt`） |
| `--audio <generate\|forced\|none>` | 輸出音軌模式，預設 `generate` |
| `--upscalerModel <模型>` | 超分模型，預設 `relayvsr-x2` |
| `--url <URL>` | Tela WebUI 位址，預設 `http://127.0.0.1:3002` |
| `--pollMs <3000>` | 輪詢間隔 |
| `--generateMissing` | 素材缺失且已獲使用者同意時，以 T-004 提示詞（H3-Image）生成缺失素材 |
| `--generateAssets <C01,SC01>` | 搭配 `--generateMissing`，只生成指定 T-004 資產 |
| `--faceFix` | **（已停用）** 禁止生成後自動整片修臉；人臉修復只准用 `人臉修復 --plan` 指定問題分鏡（每鏡 <60 秒） |
| `--faceFixStrength <0.45>` | 高清修臉重繪幅度（0.01–1），預設 `0.45` |
| `--faceFixPrompt <文字>` | 高清修臉提示詞 |
| `--faceFixSteps <N>` | 高清修臉步數，預設沿用場景步數 |
| `--faceFixSampler <sampler>` | 高清修臉採樣器，預設沿用場景採樣器 |
| `--faceFixExpand <15>` | 人臉遮罩擴展百分比（0–100），預設 `15` |
| `--faceFixFeather <16>` | 人臉遮罩羽化像素（0–64），預設 `16` |
| `--noAutoAudit` | 生成完成後不自動執行 T-008 證據準備 |
| `--dryRun` | 只輸出計畫與請求內容，不建立任務 |
| `--allowMock` | 允許 mock 模式（僅測試用） |

## 指令範例

```bash
# 抽卡：只跑一采（比例 9:16，總時長 45 秒）
node T-telaPipeline/scripts/telaGenerate.mjs 抽卡 --folder "D:\素材\第1集" --aspect 9:16 --duration 45

# 試片：一采 + 二采（武戏，總時長 30 秒）
node T-telaPipeline/scripts/telaGenerate.mjs 試片 --folder "D:\素材\第1集" --scene 武戏 --duration 30

# 成片：一采 + 二采 + 超分（總時長 60 秒）
node T-telaPipeline/scripts/telaGenerate.mjs 成片 --folder "D:\素材\第1集" --duration 60

# 使用 GitHub 私有倉庫作為素材來源（每次先 pull 整個專案最新內容再上傳到本機 Tela）
node T-telaPipeline/scripts/telaGenerate.mjs 成片 --repo "https://github.com/owner/repo" --subdir "第1集" --duration 60

# 新目錄結構：同一產品不同視頻分支（alienScience60s），自動拉取整個專案、輸出到 alienScience60s/T-007
node T-telaPipeline/scripts/telaGenerate.mjs 試片 --repo "https://github.com/fisherlo1995/kuFeiShaCharger/tree/main/alienScience60s" --aspect 9:16 --duration 61.1

# 局部重抽：只生成第 2 分鏡段（先抽上一段尾幀作首幀，對齊上下分鏡）
node T-telaPipeline/scripts/telaGenerate.mjs 試片 --folder "D:\素材\第1集" --aspect 9:16 --duration 61.1 --onlyShot 2 --firstFrame "D:\素材\第1集\T-008\localRegen\seg2_firstFrame.png"

# 單鏡重抽（例：A 段第 11 秒的 SH06）：只送該分鏡提示詞＋np.txt，長度 = 該鏡對齊後秒數
node T-telaPipeline/scripts/telaGenerate.mjs 抽卡 --folder "<分支目錄>" --aspect 9:16 --duration 3.75 \
  --promptFile "<分支目錄>/T-008/localRegen/prompts/SH06.txt" \
  --negativePromptFile "<分支目錄>/T-006/telaAssets/prompts/np.txt" \
  --firstFrame "<分支目錄>/T-008/localRegen/SH06_firstFrame.png"

# 分段參考圖預算（TELA 單次 render 上限 9 張）：素材池 >9 張時，逐段以 --refs 指定該段 ≤9 張（順序對應段內 <Picture 1..K>）
node T-telaPipeline/scripts/telaGenerate.mjs 抽卡 --folder "<分支目錄>" --aspect 9:16 --duration 15.08 \
  --promptFile "<分支目錄>/T-006/telaAssets/prompts/a.txt" \
  --negativePromptFile "<分支目錄>/T-006/telaAssets/prompts/np.txt" \
  --refs "<分支目錄>/T-006/telaAssets/refs/1.PNG,<分支目錄>/T-006/telaAssets/refs/2.PNG,<分支目錄>/T-006/telaAssets/refs/10.PNG"

# 人臉修復只修有問題分鏡再合成（必須先用 subShotPlan.mjs --codes <問題鏡> 產生 subShotPlan.json；每鏡必須嚴格 <60 秒／<1440 幀）
node T-telaPipeline/scripts/telaGenerate.mjs 人臉修復 --folder "<分支目錄>" --source <舊jobId> \
  --plan "<分支目錄>/T-008/localRegen/subShotPlan.json"

# 分段 storyboard：一段一個 job，A1 放第 1 個分鏡、A2 放第 2 個分鏡…（由 shotQueue.mjs 自動產生 plan）
node T-telaPipeline/scripts/telaGenerate.mjs 抽卡 --folder "<分支目錄>" \
  --shotsFile "<分支目錄>/T-007/plans/A_first_storyboard.json" \
  --refs "<同段 refs 1>,<同段 refs 2>,..." --aspect 9:16 --duration <A段對齊秒數> --mp 0.5 --noAutoAudit

# 分段 storyboard 二采：來源為該段一采母版 A_first.mp4，逐鏡 canvas 精修後自動 concat 成整段
node T-telaPipeline/scripts/telaGenerate.mjs 二采 --folder "<分支目錄>" \
  --source "<分支目錄>/T-007/A_first.mp4" \
  --shotsFile "<分支目錄>/T-007/plans/A_second_storyboard.json" \
  --refs "<同段 refs 1>,<同段 refs 2>,..." --noAutoAudit

# 分段超分：來源為該段二采母版 A_second.mp4（整段 1 個超分 job）
node T-telaPipeline/scripts/telaGenerate.mjs 超分 --folder "<分支目錄>" \
  --source "<分支目錄>/T-007/A_second.mp4" --noAutoAudit

# 分階段 Gate（含人工確認）：
#   一采全 PASS → shotConcat --stage first --segment all → 發帶鏡號副本 T-007\delivery\master_first_labeled.mp4 給用戶確認
#   → 用戶確認後 shotQueue.mjs --approve first --note "..." → 二采 --stage second --auto（每段 1 個整段 job）
#   → 二采全 PASS → shotConcat --stage second --segment all → 發帶鏡號副本 T-007\delivery\master_second_labeled.mp4 給用戶審批
#   → 用戶說通過後 shotQueue.mjs --approve second --note "..." → 超分 --stage upscale --auto（每段 1 個整段 job）
# 問題鏡才由 shotQueue.mjs --stage first|second|upscale --code <鏡> --force 單鏡重抽，不整段重跑。

# 二采：對指定任務或影片只做一鍵二采（不需要時長）
node T-telaPipeline/scripts/telaGenerate.mjs 二采 --folder "D:\素材\第1集" --source <jobId或影片路徑>

# 二采+超分：對指定任務或影片同時做一鍵二采與超分（不需要時長）
node T-telaPipeline/scripts/telaGenerate.mjs 二采+超分 --folder "D:\素材\第1集" --source <jobId或影片路徑>

# 超分：對指定任務或影片只做一鍵超分（不需要時長）
node T-telaPipeline/scripts/telaGenerate.mjs 超分 --folder "D:\素材\第1集" --source <jobId或影片路徑>
```
