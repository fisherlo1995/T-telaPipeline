# T-009 用 ffmpeg 混入 BGM

> **2027-01-01 新流程覆寫**：T-009 由超分全 PASS 自動觸發、全程唔停；BGM 試聽／L*／R* 由代理自己揀，`bgmResearch.py --stage approve --choice <B#> --userReply "<代理決定（2027-01-01 新流程：用戶要求超分後全自動，唔停試聽）>"`；下文凡「用 present_files 發全部 ≥4 個 MP3 畀用戶試聽／等用戶明確回覆選定」字句一律唔用（`status=approved`＋`userApproval.approved=true` 校驗照舊）。

> **僅在 BGM 0 號決策 Gate 決定「另配 BGM」時執行（2026-12-29）**：原片無 BGM 且用戶未要求另配→跳過本文件、`prepareBgmMix.py`、`mixBgm.py`、`masterAudio.py`，`final_master.mp4` 直接複製已批准畫面母版（如 `master_upscale.mp4`，SHA-256 相同），報告如實量測 LUFS／TP 並註明未母帶；若 BGM 被撤回，回退無 BGM 母版並清除文案／publish 的 BGM attribution 後重建發布包。
> T-009 的 BGM 加入一律使用 ffmpeg：先由 `prepareBgmMix.py` 產生 `bgmMixPlan.json`（段落時間碼、音量、淡入淡出、輸出檔），再用 `mixBgm.py` 依計畫把各段 BGM 混入成片原聲。
> 不依賴任何外部剪輯工具或插件；Windows 本機可直接執行。

## 1. 綁定 BGM 音訊檔

每個段落要先有可用的 BGM 音訊檔，二選一：

1. 在 `bgmRecommendations.json` 對應推薦條目加 `"localFile": "D:\\music\\xxx.mp3"`（或相對 `bgmRecommendations.json` 的路徑）；欄位別名 `bgmFile`／`file`／`audioPath` 亦可。
2. 執行 `prepareBgmMix.py` 時用 `--bgm "SEG-01=<路徑>;SEG-02=<路徑>"` 指定（覆蓋推薦條目）。

只使用已下載且授權允許的 BGM 檔；熱門流行歌商用需授權（見 `bgmResearch.md`）。任何 BGM 混入前都必須先完成：`bgmResearch.py --stage research` → 準備 ≥4 個完整 BGM MP3（`T-009\bgm\previews\`，長度≥影片長度）→ `--stage previews` → 用 `present_files` 把全部 ≥4 個 MP3 發給用戶試聽 → 等用戶明確回覆選定 → `--stage approve --choice <ID> --userReply "<用戶原文>"`（`status=approved`＋`userApproval.approved=true`）；`bgmCompose.py` 會強制驗證上述批准，未經用戶批准不得產生配樂計畫或合成。調研選 `licensed-audio` 的段落才可直接混入已授權音檔（須 `licenseCleared=true` 並用 `bgmAcquire.py` 記 provenance）；`text_to_music`／`synthBgm` 段落依調研選定風格重新合成。
**原創合成**（`bgmScore.md` → `text_to_music` / `synthBgm.py`）產生的是 `bgm\synth_SEG-XX.wav` 或 `bgm\<cue>.m4a`，並可輸出 `bgmRecommendations.synth.json`（每段 `localFile` 已綁定）；把 `prepareBgmMix.py --recommendations` 指向它，或沿用原 `bgmRecommendations.json` 加 `--bgm "SEG-01=<檔>"` 即可。

## 2. 產生 BGM 混音計畫

```bash
py -3 T-telaPipeline/scripts/prepareBgmMix.py \
  --recommendations "<bgmCoverDir>/bgmRecommendations.json" \
  --video "<成片.mp4>" \
  --bgm "SEG-01=D:\music\bgm1.mp3;SEG-02=D:\music\bgm2.mp3"
```

- `--video` 省略時讀同目錄 `bgmCoverManifest.json`／`bgmBrief.json` 的 `video.path`。
- 段落時間碼取自同目錄 `bgmCoverManifest.json`（`bgmSegments`）或 `bgmBrief.json`（`segments`）；找不到時再由推薦條目的 `usage` 時間碼推算。
- 可選：`--pick "SEG-01=2"` 選第 2 首推薦（預設第 1 首）；`--dialogueVolume 35`（有對白段落的 BGM 音量 %，預設 35）、`--musicVolume 65`（無對白段落的 BGM 音量 %，預設 65）、`--fadeIn 0.8`、`--fadeOut 1.2`、`--timeline <bgmCoverManifest.json>`、`--outputDir <dir>`。

輸出（預設與 `bgmRecommendations.json` 同目錄）：

| 檔案 | 內容 |
| --- | --- |
| `bgmMixPlan.json` | 段落清單（時間碼、對白、BGM 檔、音量百分比／dB、淡入淡出）、`outputPath`、`mixCommand`、`missingFiles`、`warnings` |
| `bgmMixTask.md` | 可讀段落表與 `mixBgm.py` 執行指令 |

執行前檢查：`missingFiles` 應為空（所有段落都已綁定存在的 BGM 音訊檔）；`warnings` 需處理或記錄。

## 3. 執行 ffmpeg 混音

```bash
py -3 T-telaPipeline/scripts/mixBgm.py --plan "<bgmCoverDir>/bgmMixPlan.json"
```

- 預設輸出到成片同目錄 `<影片同名>_bgm.mp4`，可用 `--output <path>` 指定；`--audioBitrate` 預設 `192k`；`--dryRun` 只印出 ffmpeg 指令不執行。
- 影片串流以 `-c:v copy` 直接複製，**不重新編碼畫面**；音訊重新編碼為 AAC 48 kHz 立體聲。
- 每段 BGM 依 `start`／`end` 延遲對齊、裁切到段長、套用 `volumePercent` 與淡入淡出；有原聲時與原聲以 `amix` 疊加，無原聲時自動補靜音底；最後以 `alimiter` 防止削波並截到影片長度。
- 對白段落的 ducking 為**靜態音量**：有對白段落用較低的 `volumePercent`（預設 35%），無對白段落用 65%，不會動態跟隨人聲。
- 完成後在同目錄寫 `bgmMixResult.json`（輸出檔、段落、音量與淡入淡出紀錄）。

## 4. 混音後檢查與紀錄

- 用 `ffprobe` 核對時長、解析度、音訊串流（影片串流 codec 應與原片一致，因為 `-c:v copy`）。
- 試聽 1–2 句對白段，確認 BGM 沒有蓋過對白；必要時調整 `--dialogueVolume` 重跑 `prepareBgmMix.py` 與 `mixBgm.py`。
- 在 `bgmCoverReport.md` 記錄：`bgmMixPlan.json`、使用的 BGM 音訊檔與音量設定、輸出成片 `outputPath`、`bgmMixResult.json`、對白段試聽結果。
- 有了新成片後，之後的封面與發布改用輸出的 `<影片同名>_bgm.mp4`。

## 5. 音訊母帶（loudnorm，條件式）

`mixBgm.py` 的 `alimiter` 只防削波，不校正整體響度；T-008 審計常見 S3 是響度偏高（約 -8～-11 LUFS）與 True Peak 超標。**有混 BGM／配音／音效或用戶明確要求時**，混音後以 `masterAudio.py` 做兩段式 `loudnorm` 母帶；若用戶要求「不加 BGM、直接用超分母版作最終成片」，**不得**擅自跑 `masterAudio.py` 重編碼原母版音軌，應直接複製 `master_upscale.mp4` 為 `final_master.mp4` 並如實量測、報告註明未母帶。

```bash
py -3 T-telaPipeline/scripts/masterAudio.py --video "<final_bgm.mp4>"
```

- 預設輸出：輸入同目錄 `<檔名>_master.mp4`；`--output <path>` 可指定；`--audioBitrate 192k`。
- 目標標準：`--targetI -14`（LUFS）、`--targetTP -1`（dBTP）、`--targetLRA 11`；`--dryRun` 只量測並列印指令。
- 流程：第一段以 `loudnorm ... print_format=json` 量測 `input_i`、`input_tp`、`input_lra`、`input_thresh`、`target_offset`；第二段帶 `measured_*` 與 `offset`、`linear=true` 校正；畫面以 `-c:v copy` 直接複製。
- 輸出旁寫 `masterAudioResult.json`：`before`（校正前）、`after`（校正後）、`target`、`outputPath`。
- 驗收：`after.input_i` 在 -14±1 LUFS、`after.input_tp` ≤ -1 dBTP；未達標需檢查原始音訊是否嚴重削波或過短，並如實記錄在 `bgmCoverReport.md`。
- 後續封面與社交發布改用 `<檔名>_master.mp4`。
