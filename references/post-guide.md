---
name: T-telaPipeline（T-009）
version: 2.8.0
description: 【2027-01-01 新流程覆寫：二采／超分自動、BGM 由代理自選唔停試聽 Gate、最終預覽一次過發超分帶鏡號副本＋帶 BGM 帶鏡號副本＋封面＋報告；用戶講「通過／交付／成片」→ gate.mjs accept → 發乾淨冇鏡號 final_master.mp4】T-009 廣告影片後期與交付技能（BGM 決策前置＋配樂＋聲音後期＋短視頻封面＋發布文案與 Hashtag）：**先做步驟 0 BGM 決策 Gate**——掃描所有 R-* 目錄（不只 R-001）判定原片有無 BGM；原片無 BGM 且用戶未要求另配→保留原聲，跳過全部 BGM 調研／合成／混音／母帶，final_master.mp4 直接複製已批准畫面母版（如 master_upscale.mp4）並如實量測 LUFS/TP；如決定另配 BGM，才按以下流程：BGM 必須先上網調研熱門且符合本片的候選（≥2 條查詢、≥4 個候選，逐條記熱度證據／來源 URL／授權；有原視頻如 R-*\source\source.mp4 或原音軌可作風格節奏參考並記錄觀察）；先不理版權，每個候選準備完整 BGM MP3（≥4 個、長度≥影片長度、內容不重複、經 bgmResearch.py --stage previews 驗證）並用 present_files 把全部 B 候選 MP3 發用戶試聽，發完停下等用戶明確選定 B#；用戶選定後才跑 bgmLibrary.py --stage selected-status 檢查版權：licenseCleared=true 可直接 bgmResearch.py --stage approve；如所選 B 有版權／未確認授權（needsFallback），才啟動同風格替換 Gate，且必須順序執行：先用 bgmLibrary.py --candidate B# 在 10 個免費商用／CC 素材庫搜同曲 exact 優先、冇同曲才下載相似風格 similar L1..Ln（國內直連、海外經香港代理；只取 CC0／PDM／CC BY／Pixabay／Mixkit，CC BY 保留署名；verify --candidate B# PASS），把全部 L* 用 present_files 發用戶選；只有素材庫完全冇可下載結果，或用戶聽完 L* 後回覆不合適／要求再試，才用 text_to_music／synthBgm 生成同風格 AI 替換 R*.mp3 並發用戶再選（選 L 用 apply-choice、選 AI 用 apply-ai 套用 bgmResearch.json）；必須用戶明確回覆後才 bgmResearch.py --stage previews→approve 並 bgmCompose.py 合成（強制驗證 status=approved＋userApproval，未經批准不得合成）；再產出電影級配樂總綱／Cue 提示詞（bgmScore.md），以 text_to_music 或本機 synthBgm.py 依調研選定風格與 BPM 合成 BGM，licensed-audio 路線只在授權確認後使用（bgmSources.md／bgmAcquire.py，留授權 provenance）；以 ffmpeg 混入成片（畫面不重編碼）；有混音或用戶要求時才以 masterAudio.py 做 loudnorm 母帶（-14 LUFS／-1 dBTP／LRA 11）；四維配音與聲音後期規格（voiceAndSoundPost.md）；封面預設 faceoff 對立痛點大字報版式（只蒸餾排版／佈局 faceoffLayout.md，不固化文字內容；通用方法 coverBriefAndPrompt.md；viral／punch／suspense 僅按要求），AI 背景須逐項對照角色參考（眼鏡有無／配件／產品數量）且 16:9 用專用橫版背景；發布文案與 Hashtag 先上網搜尋熱門文案與對應 Hashtag 候選、記錄來源證據並決定用哪個，再寫文案（Hashtag 上限 5 個＝3 蹭熱度＋2 品牌／店鋪／產品，copyAndHashtags.md／makeCopyHashtags.py），用 S-socialPublish 的 preparePublish.py --title --description --tags 生成發布包（無 --copyBrief），成片／BGM 改版後重建並清舊 attribution；整理社交媒體發布包並上傳（YouTube API／Webhook／Chrome DevTools，海外可經香港 SSH SOCKS5）、上傳成片與報告到 GitHub。當使用者提到 BGM 推薦、BGM 試聽、配樂、BGM 合成、熱門背景音樂、BGM 調研、BGM 混音、音訊母帶、影片封面、爆款封面、封面文案、發布文案、熱門文案、Hashtag、標籤、蹭熱度、配音、聲音後期、社交媒體發布、GitHub 交付或 T-009 時使用。
allowed-tools:
  - Read
  - Write
  - Bash
  - Glob
  - WebSearch
  - WebFetch
triggers:
  - BGM 推薦
  - BGM 試聽
  - 配樂
  - BGM 合成
  - 熱門背景音樂
  - BGM 調研
  - 熱門 BGM
  - 原視頻 BGM 參考
  - 免費商用音樂
  - CC 音樂素材庫
  - 素材庫替換 BGM
  - BGM 混音
  - 加入 BGM
  - 音訊母帶
  - 影片封面
  - 爆款封面
  - 封面文案
  - 發布文案
  - Hashtag
  - 標籤
  - 蹭熱度
  - 配音
  - 聲音後期
  - 社交媒體發布
  - GitHub 交付
  - T-009
metadata:
  license: MIT
  series: T-series
  step: 9
---

# T-telaPipeline（T-009） — 電影級配樂總綱、BGM 合成／查證、混音母帶、爆款封面、聲音後期與社交發布

> **⚠ 2027-01-01 用戶新流程覆寫（v2.9.1｜優先於下文所有舊字句）**
> 1. **超分全鏡 T-008 PASS → `shotConcat --stage upscale --segment all` → 直接自動入 T-009，唔使等用戶「通過」**（二采／超分＝自動關卡，見 `SKILL.md` 鐵則 4／12）。
> 2. **全程唔停 BGM 試聽／L*／R* Gate**：要另配 BGM 就由代理按「BGM 由代理自己決定」鐵律自己調研、自己揀 B#、needsFallback 自己揀 L*（`apply-choice`）或 AI R*（`apply-ai`）、自己跑 `bgmResearch.py --stage approve --choice <B#> --userReply "<代理決定（2027-01-01 新流程：用戶要求超分後全自動，唔停試聽）>"`；`bgmResearch.py --stage previews` 照跑但**唔使 `present_files` 發全部 B 候選畀用戶、唔使等用戶回覆**。下文所有「必須發 ≥4 MP3 試聽／發 L*／R* 等用戶明確回覆／發完停下」字句新流程**一律唔用**。
> 3. **最後一步＝最終預覽交付（一次過發，發完即停）**：同一個 `<RichMediaCard>` 放兩支帶鏡號副本——超分 `T-007\delivery\master_upscale_labeled.mp4`＋帶 BGM 成片 `T-009\final_master_labeled.mp4`；`present_files` 發 `T-008\gate\upscale\gateReport.md`、代表 `auditReport.html`、`T-009\bgmCoverReport.md`、`coverSheet.jpg`／主封面、`caption.md`／`hashtags.json`；正文貼繁簡文案＋Hashtag＋交付摘要；跑 `gate.mjs deliver --stage upscale …` ＋ `gate.mjs deliver --stage final …`；然後立即結束回覆等用戶。
> 4. **用戶講「通過／交付／成片」→ `gate.mjs accept --folder "<branch>" --note "<用戶原文>"` → copy `<branch>\T-009\final_master.mp4` 到當前對話 `project_directory` → `<RichMediaCard>`（本機路徑＋env_id）發乾淨冇鏡號母版**（唔係 `final_master_labeled.mp4`；唔用 aka.doubaocdn.com URL）。
> 5. 下文嘅封面、文案、Hashtag、報告、`masterAudio.py`、`prepareBgmCover.py` 等製作規格全部照舊適用；只係「停等用戶嘅位置」改成上面 1–4。

本 Skill 專注以下工作：

0. **BGM 決策前置 Gate（2026-12-29）**：先掃描所有 `R-*` 目錄找原視頻／stems（本專案原片實際在 `R-002` 非 `R-001`），判定原片有無 BGM；原片無 BGM 且用戶未要求另配→保留原聲、跳過 BGM 調研／合成／混音／母帶，`final_master.mp4` 直接複製已批准畫面母版（如 `master_upscale.mp4`），不重編碼、如實量測 LUFS／TP；BGM 被撤回時同步清文案／publish 的 BGM／attribution 並重建發布包。
1. **熱門 BGM 網上調研與選用（僅在 BGM 0 號 Gate 決定另配 BGM 時；先調研→4 個完整 MP3 試聽→用戶批准→合成）**：`prepareBgmCover.py` 建立 `bgmResearch.json` 模板並自動掃描所有 `R-*` 目錄偵測原視頻參考（如 `R-001` 或 `R-002` 的 `source\source.mp4`、`rea\stems\original.wav`、`rea\video\sound.md` 等）；先讀原片聲音觀察（如有）填 `reference.reviewed`／`observations`／`howUsed`，再用 WebSearch／`general_search` 跑 ≥2 條查詢找 ≥4 個熱門且符合本片的 BGM 候選（記 `title`／`artist`／`platform`／`bpm`／`mood`／`heatEvidence`／`sourceTitle`／`sourceUrl`／`checkedAt`／`heatVerified`／`fitReason`／`licenseStatus`／`licenseCleared`），在 `selection.decisions` 逐段（或 `ALL`）選定 `candidateId`、`composeRoute`（text_to_music／synthBgm／licensed-audio）、`targetBpm`、`styleBrief`、`promptStyleEn`、`whyChosen`，寫 `decisionRationale`，跑 `bgmResearch.py --stage research` exit 0。接著**為每個候選準備一條完整 BGM MP3**（≥4 個、`T-009\bgm\previews\B1_<名稱>.mp3`、MP3 音訊、長度≥影片長度且≥8 秒、內容互不重複；未授權熱門曲只可依其風格用 `text_to_music`／`synthBgm` 生成原創風格候選，禁止盜版原曲；`licensed-audio` 才用已授權音檔），填 `candidates[].previewMp3`／`previewNote`，跑 `bgmResearch.py --stage previews` exit 0（寫 `bgmPreviewManifest.json`、status→awaiting_approval）。然後**必須用 `present_files` 把全部 ≥4 個 MP3 發給用戶試聽**（逐個列 B1/B2/… 名稱、風格、BPM、為何符合本片），**發完停下等待用戶明確回覆選定哪個**；收到後跑 `bgmResearch.py --stage approve --choice <ID> --userReply "<用戶原文>"`（若用戶選的與 decisions 不同，先改 decisions 的候選／styleBrief／promptStyleEn／whyChosen），status→approved 才可合成（[references/bgmResearch.md](references/bgmResearch.md)）。**先不理版權，先把 B1..Bn 發用戶選**：用戶選定 B# 後先跑 `bgmLibrary.py --stage selected-status --choice B#`；只有所選 B 有版權／未確認授權（`needsFallback`、exit 3）才進入**步驟 1.6** 做同風格替換：先只搜 10 個素材庫同類風格 L* 並發用戶選，只有素材庫 0 結果或用戶回覆 L* 唔合適後才 AI 生成 R* 再發用戶選；已確認授權（exit 0）可直接 approve → 合成。
2. **配樂總綱與 Cue 提示詞**（`bgmCompose.py`）：**強制驗證 `bgmResearch.json` 合成前 Gate**（必須 `status=approved`、`userApproval.approved=true`、`approvedCandidateIds` 涵蓋全部 decisions、≥4 個完整 MP3 仍存在且合格；缺少／pending／awaiting_approval／未批准即拒絕產生，無跳過旗標），把選定候選的 `targetBpm`／`styleBrief`／`promptStyleEn` 注入對應 Cue 的提示詞與 BPM；再配合 `bgmBrief.json`＋T-008 對白密度判 D0/D1/D2 避讓，產出 Global Score Bible（音色宇宙、調性家族、BPM、共享聲場、Global Sonic Anchor、Leitmotifs、NO MUSIC 留白）、逐 Cue 的格式 A 通用提示詞／格式 B Suno Style／格式 C 直出參數、調研摘要（含完整 MP3 試聽數、用戶選定候選與回覆原文）與自檢（[references/bgmScore.md](references/bgmScore.md)）。
3. **合成／取得選定 BGM（只在用戶批准後）**：依 `selection.decisions[].composeRoute`——`text_to_music`（seed-music-doubao，純器樂不傳 lyrics、duration 1–360 整秒，用調研後的 Cue 提示詞與 BPM）或本機離線 `synthBgm.py`（numpy/scipy，8 種 mood、48kHz 立體聲，讀調研後 BPM／風格）合成；`licensed-audio` 只在 `licenseCleared=true` 時依 [references/bgmSources.md](references/bgmSources.md) 從授權素材站取得並用 `bgmAcquire.py` 下載、寫 `bgmProvenance.json` 留痕（授權欄必填）；未授權熱門曲只可作風格參考，不得直接混入。
4. **用 ffmpeg 加入 BGM 與音訊母帶（條件式）**：`prepareBgmMix.py` 產生 `bgmMixPlan.json`（可讀 `bgmRecommendations.synth.json` 或 `bgmRecommendations.json`），`mixBgm.py` 以 `-c:v copy` 不重編碼畫面混入各段 BGM＋`alimiter` 防削波；有混音或用戶要求時才用 `masterAudio.py` 兩段式 `loudnorm` 校正到 **-14 LUFS／-1 dBTP／LRA 11**；若步驟 0 判無 BGM 且用戶要求直接用超分母版，跳過本項、原樣複製母版並如實量測。
5. **配音與聲音後期**：依 [references/voiceAndSoundPost.md](references/voiceAndSoundPost.md) 的聲音四層 L1–L4、角色聲線卡、對白配音表、固定四維提示詞（場景／人物狀態／發聲方式／台詞）、音效四層清單、混音規格、SRT 字幕與口型輸入規格。
6. **短視頻封面（預設 faceoff 對立痛點大字報版式）**：先讀 T-002 劇本／T-003 分鏡，AI 只生成無字對峙主視覺背景（`--background`），文字一律由 `makeCover.py` PIL 排版；預設 `faceoff`＝左右人物對峙＋中央兩行痛點巨字＋頂部品類小字＋底部品牌，繁簡雙版、無徽章無賣點；只蒸餾排版／佈局規則（`faceoffLayout.md`，不固化任何文字內容；新片四段文字每次自劇本重新提煉），通用方法見 `references/coverBriefAndPrompt.md`；**AI 背景生成後必須逐項對照角色參考：眼鏡有無、髮型、鬍鬚、服裝、配件、產品無重複／無多餘道具**；16:9 用專用橫版背景不可裁直版，分批出圖合併 manifest 重建 `coverSheet.jpg`；`viral`／`punch`／`suspense`／`classic`／`impact`／`concept` 僅在用戶要求時使用。
7. **發布文案與 Hashtag（先網上調研，再決定用哪個）**：先用 WebSearch／`general_search` 搜尋熱門文案與對應 Hashtag 候選（文案 ≥3 條、Hashtag ≥6 個，記 `sourceUrl`／`evidence`／`checkedAt`／`whyRelevant`），在 `copyResearch.json` 選定 1–3 條文案模式＋3 個 trending Hashtag；`makeCopyHashtags.py --stage research` 通過後才寫標題／正文／CTA（參考模式、不逐字抄襲，只用本片已確認事實）；Hashtag **上限 5 個，必須剛好 5 個＝3 個蹭熱度（從已選候選來、符合本片）＋2 個自建（品牌／店鋪／產品）**；再 `--stage finalize` 輸出 `T-009\copy\copyBrief.json` 等，見 `references/copyAndHashtags.md`。
8. **社交媒體發布**：把成片、封面、文案與 5 個 Hashtag 整理成各平台發布包（實際使用 `skills\S-socialPublish\scripts\preparePublish.py --title --description --tags`，無 `--copyBrief`；成片／BGM 改版後重建並清舊 attribution），透過 YouTube Data API、Webhook 或 Chrome DevTools 瀏覽器自動化上傳。
9. **香港伺服器網路備援**：YouTube／Facebook／Instagram／TikTok 等海外平台在本地網路被阻斷或連線失敗時，透過香港伺服器的 SSH SOCKS5 通道（`hkProxy.py`，只監聽 `127.0.0.1`）改由香港出網；`uploadSocial.py --network auto` 會自動探測並切換。
10. **GitHub 交付**：把生成好的成片、報告、BGM 推薦、封面、文案與發布包提交到 GitHub 倉庫（支援私有倉庫），回傳 commit 與 GitHub 連結。

> **界線**：音效、環境音、對白、混音與同步檢查的「審計」在 **T-telaPipeline（T-008）**；T-009 負責「製作端」的配樂、聲音後期規格、混音與母帶。需要音訊檢查時執行 T-008；T-009 可透過 `--t008Audit` 沿用其分鏡與對白資訊。

## V 系列 Projects 同步（每步開始 pull、完成 push）⛔ 不可跳

> 所有 V 系列產物都在 **Projects 倉庫** `fisherlo1995/projects`：本機 Windows `E:\projects`。詳細規則見 `v0-projectsSync/SKILL.md`。注意：`uploadGithub.py` 是推去「提示詞源專案倉庫」（如 kuFeiShaCharger），**不是** Projects 倉庫；Projects 同步要用 `projectsSync.mjs`。
>
> 1. **開始 T-009 前必做（pull）**：
>    ```powershell
>    # cwd = D:\Los-TELA-WebUI-Windows
>    node skills\T-telaPipeline\scripts\projectsSync.mjs pull
>    ```
>    回傳 `ok:false` 先停低如實報告並解決，未同步不得開始。
> 2. **T-009 完成後必做（sync）**：配樂／混音／封面／報告／發布包完成後，立即把 `<productSlug>/<videoSlug>/T-009` commit＋push：
>    ```powershell
>    node skills\T-telaPipeline\scripts\projectsSync.mjs sync --path "<productSlug>/<videoSlug>/T-009" --message "T-009：<productSlug>/<videoSlug> 配樂、封面與後期"
>    ```
>    回傳 `ok:true` 且 `pushed:true` 才算同步成功，回覆要報 commit 短碼與連結。

## 參考方法論

- `skills/参考SKILLS/電影級配樂.md`、`电影配乐与声音设计工具/`：音樂敘事、cue map、音樂功能、混音層級、控制詞彙、AI 音樂提示詞。
- `skills/参考SKILLS/四维配音与视听表演提示词/`、`参考/資產/聲音/聲音後期.md`：四維配音、聲音四層、音效清單、混音與字幕規格。
- `skills/参考SKILLS/参考/資產/聲音/BGM.md`、`封面.md`：BGM 素材網獲取方式、封面三方案與短視頻爆款版式。

本 Skill 內建蒸餾文件：
- [references/bgmScore.md](references/bgmScore.md)：配樂總綱 Global Score Bible、D0/D1/D2 對白避讓、NO MUSIC 留白、卡點、版權去化轉譯、格式 A/B/C 提示詞、8 項自檢、短影音 5–15 秒音頻契約。
- [references/bgmSources.md](references/bgmSources.md)：BGM 素材網實查（耳聆網／淘聲網／曲多多／YouTube Audio Library／Pixabay Music／Mixkit／Freesound／Pexels Music）、授權判斷決策樹、`bgmAcquire.py` 下載與 provenance。
- [references/bgmLibraries.md](references/bgmLibraries.md)＋`references/bgmLibraries.json`：**免費商用／CC 音樂素材庫（10 庫）與所選 B 有版權時的同風格替換 Gate**——只在用戶選定 B# 且 `selected-status` 判為有版權／未確認授權時才做，先素材庫 L* 發用戶選、仍唔合適才 AI R*，用 `--candidate B#` 只針對所選 B；國內直連（愛給網 CC 配樂／淘聲網／耳聆網）、海外經香港代理（Pixabay／Mixkit／Incompetech／Freesound／FMA／Openverse／Musopen）；只取可商用授權（CC0／PDM／CC BY／Pixabay／Mixkit，排除 NC／ND）、CC BY attribution 規則、`bgmLibrary.py` selected-status／prepare／search／merge／download／verify／apply-choice／apply-ai、manual JSON schema、L1..Ln 替換候選與 `bgmLibraryManifest.json`。
- [references/bgmResearch.md](references/bgmResearch.md)：**BGM 0 號決策＋熱門 BGM 網上調研→≥4 個完整 MP3 試聽→用戶批准 Gate（先調研、再試聽、後合成）**——`bgmResearch.json` 模板（≥2 查詢、≥4 候選、逐條熱度證據／來源／授權）、原視頻／原音軌參考方法（掃描所有 `R-*\source\source.mp4`、`original.wav`、`sound.md`、`rhythm.md`；只作風格節奏參考）、`selection.decisions` 逐段選用（`candidateId`／`composeRoute`／`targetBpm`／`styleBrief`／`promptStyleEn`／`whyChosen`）、`candidates[].previewMp3` 完整 BGM MP3 規格（≥4 個、長度≥影片長度、內容不重複；未授權用原創風格候選）、`bgmResearch.py` prepare／research／previews／approve、`present_files` 發全部 MP3 與等待用戶批准流程、與 `bgmCompose.py` 強制合成前 Gate。
- [references/bgmMix.md](references/bgmMix.md)：`prepareBgmMix.py`／`mixBgm.py` 用法、參數、混音後檢查、原創合成 recommendations 綁定。
- [references/voiceAndSoundPost.md](references/voiceAndSoundPost.md)：聲音四層 L1–L4、角色聲線卡、對白配音表、四維配音提示詞、TTS／音效模板、音效四層清單、混音規格、SRT 字幕、口型輸入、12 項自檢。
- [references/coverDesign.md](references/coverDesign.md)：封面三階段（參數確認／劇情提煉＋★錨點視覺設定卡／三方案 A 經典敘事 B 情緒衝擊 C 隱喻概念）、九大視覺維度、MJ/Flux/SDXL/即夢-可靈語法、防崩壞、短視頻爆款節（viral／punch／suspense）、安全區與 `makeCover.py` 參數。
- [references/coverBriefAndPrompt.md](references/coverBriefAndPrompt.md)：蒸餾自 `doubao-social-cover-design`＋`social-cover-layout` 的通用方法層——意圖四分流（新建／改版／局改／適配）、平台版位預設比例與安全區、素材分工與實物保真、先主圖再標題、六種年輕化風格＋擴展風格、adaptive-composite 路線（headline-first／proof-first／bridge-hybrid＋person-over-type／type-over-object／split-layer）、多語言 controlled-typeset（P0 語言、繁簡、斷行）、Prompt 9 維推演＋T2I/I2I 模板＋實詞庫、Brief schema、QA Gate。
- [references/faceoffLayout.md](references/faceoffLayout.md)：`faceoff` 封面版式與排版蒸餾——只固化排版／佈局（四層骨架、背景對峙構圖、字級／描邊／色彩公式、垂直定位、安全區、裁切焦點、`thumbReadable`、QA），**不固化任何文字內容**；視覺校準圖在 `references/examples/faceoffLayoutRef/`（圖中文字屬原案例，只作比例對照）。
- [references/copyAndHashtags.md](references/copyAndHashtags.md)：發布文案與 Hashtag 方法——**先上網搜尋熱門文案與對應 Hashtag 候選（≥3 文案／≥6 Hashtag，記來源證據）、`copyResearch.json` 做 selection 決定用哪個、`--stage research` Gate**，再寫精簡文案（標題／正文／CTA、平台語氣、繁簡版本、合規、不抄襲）；Hashtag 上限 5 個＝3 蹭熱度（從已選候選）＋2 自建品牌／店鋪／產品；`makeCopyHashtags.py`（prepare／research／finalize）；發布包以 `S-socialPublish\scripts\preparePublish.py --title --description --tags` 接入、QA Gate。
- [references/socialPublish.md](references/socialPublish.md)：平台規格、YouTube API／Webhook／Chrome DevTools 瀏覽器上傳流程與合規檢查。
- [references/hkProxy.md](references/hkProxy.md)：香港伺服器 SSH SOCKS5 網路備援、`--network auto|hk|direct` 與瀏覽器代理設定。
- [references/githubDelivery.md](references/githubDelivery.md)：GitHub 交付上傳、倉庫結構、私有倉庫認證與大型檔案注意事項。

## 使用流程

### 步驟 0：BGM 決策前置 Gate（2026-12-29 用戶定，必做，先於任何 BGM 工作）

> 本案教訓：團隊曾把原片位置誤當 `R-001`，實際原片在 `R-002`；且原片本身**無 BGM**，卻先做了整套調研／作曲／混音，最後用戶要求「移除 BGM、直接用超分母版作最終成片」。先問清楚可省掉全部無效後期。

1. **先掃描所有 `R-*` 目錄**（`R-001`、`R-002`…，不假定只有 `R-001`）找原視頻／stems（`source/source.mp4`、`rea/stems/original.wav`、`rea/video/sound.md` 等）；讀原片分析，判定原片到底有無 BGM（對白／影院底噪／音效 ≠ BGM）。
2. **問用戶或按明確指示分流**：
   - **保留原聲、不加 BGM（默認當原片無 BGM 且用戶未要求另配）**：跳過步驟 1.5（BGM 調研／試聽）、步驟 2（配樂總綱）、步驟 2.5（合成）、步驟 3（混音）、步驟 3.5（母帶）；`prepareBgmCover.py` 仍可跑以產生封面／文案 context，但其 `bgmResearch.json` 模板不需填、`bgmCompose.py`／`mixBgm.py`／`masterAudio.py` 一律不跑。**`T-009\final_master.mp4` 直接複製已批准的畫面母版**（通常 `T-007\master_upscale.mp4`；`Copy-Item` 後核 SHA-256 相同），不做任何音軌重編碼或 remaster；報告如實量測 `ebur128` 的 Integrated／True Peak／LRA，寫明「沿用母版原音軌、未重做母帶」，不得宣稱已達 -14 LUFS。仍照做步驟 4 封面、步驟 4.7 文案、步驟 7 報告、步驟 8 同步、步驟 9 交付。
   - **要另配 BGM**：才按步驟 1→3.5 全套執行（調研→≥4 完整 MP3 試聽→用戶選定→版權檢查／替換→總綱→合成→混音→母帶）。
   - **原片已有 BGM**：先問用戶要保留原片聲音（不加新 BGM）還是另配；保留原聲→同「不加 BGM」分支；另配→才走全套。
3. **BGM 一旦被撤回／移除**：`final_master.mp4` 立即回退為無 BGM 的畫面母版（如 `master_upscale.mp4`）；檢查並清除 `copy/`、`publish/` 各平台 metadata／description／caption／報告中的 BGM 曲名、作者、CC BY attribution、素材庫／AI 來源字樣，重跑文案 finalize 與 `preparePublish.py` 重建發布包；`final_bgm.mp4` 只留歷史，不再交付。

### 步驟 1：準備 BGM 分段、原視頻參考、調研模板與封面候選

```powershell
# cwd = D:\Los-TELA-WebUI-Windows
py -3 skills\T-telaPipeline\scripts\prepareBgmCover.py --folder "<分支目錄>" --projectDir "<分支目錄>" --t008Audit "<分支目錄>\T-008" --video "<分支目錄>\T-007\master_upscale.mp4" --eyebrow "<品類詞 2–5 字>" --title "<上行痛點 4–6 字>" --line2 "<下行後果 7–10 字>" --brand "<品牌原名>" --platform douyin --variants zh-Hant,zh-Hans
```

| 選項 | 說明 |
| --- | --- |
| `--jobId <id>` | 取得 T-007 分鏡與提示詞；省略時取最新完成 MP4 |
| `--video <path>` | 指定本機影片 |
| `--folder <path>` | 分支目錄（T-007 素材、補充劇情與對白判斷） |
| `--t008Audit <path>` | T-008 審計目錄或 `auditManifest.json`（逐鏡判 hasDialogue／dialogueHint D0–D2） |
| `--eyebrow` / `--title` / `--line2` / `--brand` | faceoff 四段文字：頂部品類詞（2–5 字）／上行痛點（4–6 字）／下行後果（7–10 字）／品牌原名（均依本片劇本提煉） |
| `--referenceVideo <path>` | 原視頻參考（可選；省略時自動掃描所有 `<分支目錄>\R-*\`，取有資料的 `R-001`／`R-002`… 之 `source/source.mp4`、`rea/stems/original.wav` 與聲音分析文件） |
| `--variants` / `--platform` | 簡繁版本（預設 `zh-Hant,zh-Hans`）／目標平台（預設 `douyin`） |
| `--highlightColor` / `--accentColor` | 封面強調色（非預設 faceoff 或指定時使用） |
| `--logo <path>` | 品牌 Logo 圖片（可選） |
| `--ratio 16:9\|9:16\|3:4\|1:1` | 封面主比例；預設跟隨影片 |
| `--output <dir>` | 輸出目錄；預設專案內為 `<分支目錄>/T-009`，否則 `outputs/bgmCovers/<jobId或檔名>_<時間>` |
| `--projectDir <dir>` | 指定分支／輸出根目錄，所有產物保存到 `<projectDir>/T-009` |

輸出：

```text
<分支目錄>/T-009/
  bgmCoverContext.md          ← 先讀這份（分鏡、BGM 查詢、封面候選、下一步）
  bgmCoverManifest.json
  bgmBrief.json               ← 逐鏡 BGM 分段 brief（mood、moodKey、dialogueHint D0–D2、對白行、reference 原視頻偵測）
  bgmResearch.json            ← 熱門 BGM 調研模板（status=pending；reference、segments、suggestedQueries、4 個候選空模板、previews、userApproval）；**步驟 0 判無 BGM 時不需填、不阻擋封面／文案**
  bgmPreviewManifest.json     ← --stage previews 通過後產生：≥4 個完整 BGM MP3 清單（路徑／時長／大小／sha256／previewNote）
  bgm\previews\B*_*.mp3       ← 準備給用戶試聽的 ≥4 個完整 BGM MP3 候選（長度≥影片長度、內容不重複）
  bgmRecommendations.template.json
  coverPrompts.md             ← 三方案 AI 封面提示詞（rich：promptZh/Mj/Flux/Sdxl/negative/breakdown/antiBreak/textZone）
  covers/candidates/*.jpg
  covers/coverBrief.json      ← faceoff 文字區／平台規格／safeArea／promptFiles／封面提示詞
```

### 步驟 1.5：熱門 BGM 網上調研 → ≥4 個完整 MP3 試聽 → 用戶批准（先調研、再試聽、後合成）

> 完整方法、schema 與驗證規則見 [references/bgmResearch.md](references/bgmResearch.md)。**鐵則**：BGM 必須先上網調研熱門且符合本片的候選；調研完成後每個候選要有一條**完整 BGM MP3**（≥4 個），必須用 `present_files` 把全部 MP3 發給用戶試聽，**等用戶明確回覆選定哪個並跑 `--stage approve` 後才可合成**；`bgmCompose.py` 會強制驗證 `status=approved`＋`userApproval`，沒有跳過旗標。有原視頻（R 系列改編的來源片）可作風格／節奏／結構參考，但未經授權不得直接抄用原音軌或熱門歌曲音軌。

1. **讀模板與原視頻參考（如有）**：`prepareBgmCover.py` 已建立 `T-009\bgmResearch.json`（`status: pending`），內含 `reference`（自動掃描所有 `R-*\` 目錄，如 `R-001` 或實際的 `R-002` 之 `source\source.mp4`、`rea\stems\original.wav`、`rea\video\sound.md`／`rhythm.md`）、`segments` 與 `suggestedQueries`。先讀 `bgmBrief.json`、上述原片分析文件（必要時 `ffprobe`／試聽）找出原片 BGM 的 BPM、樂器、情緒、卡點、停頓／上升音效與 ducking；把觀察寫入 `reference.observations`（≥12 字）、如何參考寫入 `reference.howUsed`（≥8 字），`reference.reviewed` 設 `true`。**若原片實際無 BGM**：如實寫 `reference` 觀察「原片只有對白／底噪／音效，無 BGM」；符合步驟 0 無 BGM 分支時直接跳過本步至步驟 3.5，不強行填候選。無原視頻則 `available:false`，不強制。
2. **上網調研（必做，不得跳過）**：用 WebSearch／`general_search`／平台搜尋實際跑 ≥2 條查詢（例：`抖音 {情緒／品類} 熱門 BGM 2026`、`汽水音樂 熱歌榜 {情緒}`、`抖音 {場景} 卡點 BGM 熱門`），把實際查詢寫入 `queries`，並找 **≥4 個熱門且符合本片的 BGM 候選** 填入 `candidates`：`id`、`title`、`artist`、`platform`、`bpm`、`mood`、`heatEvidence`（榜單名次／播放量／使用量／按讚等，寫明日期）、`sourceTitle`、`sourceUrl`（實際 http(s) 連結）、`checkedAt`、`heatVerified`（只有看到可驗證熱度才 true，否則 false 並如實寫「未查得即時熱度」）、`fitReason`（為何符合本片此段）、`licenseStatus`、`licenseCleared`（未確認授權一律 false）。**不得捏造**曲名、排名、播放量或 URL。
3. **做決定（`selection`）**：`selection.decisions` 必須覆蓋 `bgmBrief.json` 全部 segments（用 `segmentIds: ["ALL"]` 或逐段 ID 清單，不可漏、不可重複）；每項指定 `candidateId`、`composeRoute`（`text_to_music`／`synthBgm`／`licensed-audio`）、`targetBpm`（可選 40–220）、`styleBrief`（如何把選定 BGM 的 BPM／樂器／能量／結構轉成此段配樂）、`promptStyleEn`（英文風格描述，**不可含真實曲名／藝人名／品牌／電影名**）、`whyChosen`；寫 `decisionRationale` 與 `rejectedNotes`，`status` 改 `decided`、`checkedAt` 填查證日期。`licensed-audio` 只在該候選 `licenseCleared=true` 且 `licenseStatus` 非空時才允許；否則改用 `text_to_music`／`synthBgm` 依其風格重新編曲。
4. **跑調研 Gate**：

   ```powershell
   py -3 skills\T-telaPipeline\scripts\bgmResearch.py --stage research --folder "<分支目錄>"
   ```

   → `T-009\bgmResearch.md`；**exit 0 才可做 MP3 候選**（未填、pending、候選不足、原視頻未檢視、決策未覆蓋段落、prompt 含真實曲名或未授權 licensed-audio 都會 exit 2）。要重建模板：`bgmResearch.py --stage prepare --folder "<分支目錄>" --force`。
5. **準備 ≥4 個完整 BGM MP3 候選試聽檔**：
   - 為**每個候選**準備一條完整 BGM MP3：`T-009\bgm\previews\B1_<名稱>.mp3`、`B2_...`、`B3_...`、`B4_...`（至少 4 個）；規格 MP3（libmp3lame、48kHz 立體聲、192kbps），**長度至少等於影片長度且 ≥8 秒**（例：16.4 秒影片每條 ≥16.4 秒，建議 17 秒）；4 個檔案內容必須互不重複（sha256 不同），不可用短切片或複製同一檔。
   - **來源合規**：未取得商用授權的熱門歌曲（`licenseCleared=false`）**不可下載盜版或抽出原曲音軌**，只可作風格／節奏／BPM／結構參考，用 `text_to_music`（純器樂、prompt 不含真實曲名／藝人／品牌）或本機 `synthBgm` 依該候選風格生成完整原創 BGM 候選 MP3；`licensed-audio` 候選只在 `licenseCleared=true` 時用 `bgmAcquire.py` 取得授權音檔再轉 MP3。`previewNote` 如實寫「原創風格候選（依熱門趨勢重新編排，非原曲）」或「授權素材原曲」。
   - 把路徑填入每個 `candidates[].previewMp3`（相對 `T-009` 目錄，如 `bgm\previews\B1_<名稱>.mp3`，或絕對路徑）與 `previewNote`。
6. **跑候選 MP3 驗證 Gate**：

   ```powershell
   py -3 skills\T-telaPipeline\scripts\bgmResearch.py --stage previews --folder "<分支目錄>"
   ```

   → 檢查每個候選有 `previewMp3`、檔案存在、`.mp3` 且 ffprobe 確認 MP3 音訊、長度 ≥ max(8 秒, 影片長度)、≥4 個且 sha256 互不重複；通過寫 `T-009\bgmPreviewManifest.json`、`bgmResearch.md` 與 `status=awaiting_approval`；**exit 0 仍不可合成**。
7. **把全部 ≥4 個 MP3 發給用戶試聽，等用戶明確批准（不可省略）**：
   - **必須用 `present_files` 把全部 ≥4 個 MP3 逐個發到對話中**（每個檔案一個 artifact，名稱如 `B1_<曲名>_<風格>.mp3`），不可只貼本機路徑／JSON 欄位，也不可只發 1 個。**先不理版權、不要先搜素材庫或 AI 替換；先把 B1..Bn 發用戶選，版權檢查與替換（如需要）留到步驟 1.6 用戶選定之後。**
   - 文字逐個列 `B1`／`B2`／`B3`／`B4`：對應熱門趨勢／風格／BPM／為何符合本片／`previewNote`（原創風格候選或授權原曲）／檔案名；最後請用戶明確回覆選定哪個（例：「選 B2」／「B2 通過」）。**發完即停下等待**；用戶未明確回覆前不得執行 `--stage approve`、`bgmCompose.py`、`text_to_music` 正式合成、`synthBgm.py` 或 `mixBgm.py`。
   - 收到用戶明確回覆後記錄批准：

     ```powershell
     py -3 skills\T-telaPipeline\scripts\bgmResearch.py --stage approve --folder "<分支目錄>" --choice <用戶選的ID> --userReply "<用戶原文>"
     ```

     若用戶選的候選與 `selection.decisions` 原本不同，先把 `selection.decisions` 的 `candidateId`、`targetBpm`、`styleBrief`、`promptStyleEn`、`whyChosen` 改成用戶選定候選的內容，再跑 `--stage approve`；`--userReply` 必須保留用戶原話（≥2 字，不可代寫）。exit 0 後 `status=approved`、`userApproval.approved=true` 並記錄 `approvedCandidateIds`／`approvedAt`／`userReply`。
8. **所選 B 的版權檢查與（如需要）同風格替換**：用戶選定 B# 後先跑 `bgmLibrary.py --stage selected-status --choice B#`；exit 0 直接做第 7 步 approve；exit 3 先做步驟 1.6 替換、發替換 MP3 再選並套用（apply-choice／apply-ai），再 previews／approve。版權與替換完成前不得進入步驟 2。
9. **調研如何進入合成**：步驟 2 `bgmCompose.py` 會讀取已通過的 `bgmResearch.json`（必須 `status=approved`＋有效 `userApproval`），把 `targetBpm` 覆蓋對應 Cue／Score Bible BPM、`promptStyleEn` 寫入格式 A／格式 B 提示詞、`styleBrief` 寫入 Cue 說明，並在 `bgmScorePlan.json` 與 `bgmScoreBible.md` 加調研摘要章節（含 MP3 試聽數、用戶選定候選與回覆原文）；之後才依 `composeRoute` 合成（步驟 2.5）。

### 步驟 1.6：所選 BGM 版權檢查與同風格替換（只在用戶選定 B# 後，如所選 B 有版權／未確認授權才做；先素材庫、後 AI）

> **流程順序鐵則（2026-12-24 用戶定）**：熱門 BGM 調研 PASS 後**先不要理版權、不要先搜素材庫**——先做步驟 1.5 第 5–7 步（≥4 個完整 B 候選 MP3 → `previews` → `present_files` 全部發用戶試聽 → 停下等用戶明確選定 B#）。收到選擇後先跑 `bgmLibrary.py --stage selected-status --choice B#`：
> - **exit 0（所選 B 已確認版權 `licenseCleared=true`＋`licenseStatus` 清楚）**：直接回步驟 1.5 第 7 步 `bgmResearch.py --stage approve --choice B# --userReply "<用戶原文>"` → 合成，**不需要**做本節素材庫搜尋。
> - **exit 3（`needsFallback=true`：所選 B 有版權／未確認授權）**：才啟動本節「同風格替換」，**鐵序：先素材庫、後 AI**——第一階段只針對**所選 B#** 在 10 個免費商用／CC 素材庫搜同曲（exact 優先）／相似風格（similar）下載 L1..Ln，**先不要做 AI 生成、不要並行做 AI**；把全部 L* 用 `present_files` 發用戶選。**只有素材庫完全冇可下載結果（verify warning）或用戶明確回覆 L* 不合適／「再試」／要求 AI 時**，才進入第二階段用 `text_to_music` 或本機 `synthBgm` 生成同風格替換 R* 並發用戶選。選 L# 用 `apply-choice`、選 AI R# 用 `apply-ai` 寫回 `bgmResearch.json`，再 `previews` → `approve` → `bgmCompose.py`。**用戶未選定替換前不得合成。**

> 完整方法、素材庫清單、授權政策與手動紀錄格式見 [references/bgmLibraries.md](references/bgmLibraries.md)；機器清單見 `references/bgmLibraries.json`（10 個庫：國內 `aigei` 愛給網 CC 配樂／`tosound` 淘聲網／`ear0` 耳聆網；海外 `pixabay`／`mixkit`／`incompetech`／`freesound`／`fma`／`openverse`／`musopen`）。**「無版權」法律定性**：只下載可商用且允許改作／影片同步者（CC0 1.0、Public Domain Mark、CC BY 4.0、Pixabay Content License、Mixkit Stock Music Free License），一律排除 CC BY-NC／BY-ND／Sampling+；CC BY 曲目（Incompetech 全部、Freesound／FMA／Openverse 部分曲目）必須保留 attribution 並寫入發布文案／報告。**網路規則**：國內素材庫（愛給網／淘聲網／耳聆網）**直連**；海外素材庫（Mixkit／Incompetech／Freesound／Pixabay／FMA／Openverse／Musopen）**一律經香港伺服器 SSH SOCKS5 代理**（`hkProxy.py ensure`；`bgmAcquire.py --network hk`／`bgmLibrary.py` 自動處理）。

1. **檢查所選 B 的版權狀態（先做，不要跳）**：
   ```powershell
   py -3 skills\T-telaPipeline\scripts\bgmLibrary.py --stage selected-status --folder "<分支目錄>" --choice B2
   ```
   → 印出 `licenseCleared`／`licenseStatus`／`needsFallback`／`reason` 與下一步命令。**exit 0**：已授權，直接去步驟 1.5 第 7 步 `approve`（不要做 2–5 步）；**exit 3**：需要同風格替換，繼續以下步驟。**不確定有冇版權就當 needsFallback／未確認，不得自行宣稱有授權。**
2. **prepare／search（只針對所選 B#，不是全部候選）**：
   ```powershell
   py -3 skills\T-telaPipeline\scripts\bgmLibrary.py --stage prepare --folder "<分支目錄>" --candidate B2 --force
   py -3 skills\T-telaPipeline\scripts\bgmLibrary.py --stage search --folder "<分支目錄>" --candidate B2
   ```
   → `T-009\bgmLibrarySearch.json`（schema `t9-bgm-library-search-v1`：只含 B# × 10 個素材庫的 `checked`／`status`／`searchedQueries`／`searchUrls`／`results`）、`bgmLibrarySearch.md`、`bgmLibraryManual.json`。自動搜 Mixkit（JSON-LD MusicPlaylist）、Incompetech（pieces.json 1443 首 CC BY 4.0，自動寫 attribution）、Freesound（只留 CC0／CC BY，記 `previewOnly`）、愛給網（只抓搜索標題，音檔需瀏覽器逐曲核對 CC 配樂後手動下載）；海外經香港代理、愛給網直連；失敗的庫記 `blocked`＋原因，不得假裝 `none`。
3. **手動搜其餘庫（只填所選 B# × 未 checked 的 6 庫）**：讀 `bgmLibrarySearch.md` 列出的待手動搜尋 URL，用瀏覽器／`general_search` 搜 `tosound`／`ear0`（國內直連，如仍不可用記 `blocked`＋原因）、`pixabay`／`fma`／`openverse`／`musopen`（海外經香港代理或 `general_search`；不可自動讀取就用瀏覽器人工看，或記 `blocked` 證據）。把**所選 B# × 每個未 checked libraryId** 填入 `bgmLibraryManual.json` 的 `entries`：`candidateId`／`libraryId`／`query`（實際查詢字）／`queryType`（exact／similar）／`status`（exact／similar／none／blocked）／`note`（證據／URL／HTTP 狀態）／`results[]`（`title`／`artist`／`pageUrl`／`audioUrl` 直接音訊 URL／`license`／`licenseUrl`／`matchType`／`licenseCommercialOk`／`attributionRequired`／`attribution`／`durationSec`／`localFile` 本機音檔路徑，如手動下載）。然後：
   ```powershell
   py -3 skills\T-telaPipeline\scripts\bgmLibrary.py --stage merge --folder "<分支目錄>" --manual "<分支目錄>\T-009\bgmLibraryManual.json"
   ```
   → 合併進 `bgmLibrarySearch.json`／`.md`。**所選 B# × 全部 10 個庫都要有 checked 紀錄**（exact／similar／none／blocked），冇證據不得寫 none。
4. **download／verify（同曲優先；無同曲才下載相似風格；生成 L1..Ln）**：
   ```powershell
   py -3 skills\T-telaPipeline\scripts\bgmLibrary.py --stage download --folder "<分支目錄>" --candidate B2
   py -3 skills\T-telaPipeline\scripts\bgmLibrary.py --stage verify --folder "<分支目錄>" --candidate B2
   ```
   `download` 預設每庫最多 2 首、所選候選最多 6 首（`--maxPerLibrary`／`--maxPerCandidate` 可調）。規則：同曲（exact）有可下載結果就優先下載同曲；沒有同曲時下載相似風格（similar）；愛給網等只有標題冇直鏈的結果不自動下載，需先手動下載並在 manual result 填 `localFile`；下載用 `bgmAcquire.py`（國內 `--network direct`、海外 `--network hk`＋必要 `--referer`），寫 `bgmProvenance.json`；檔案落 `T-009\bgm\library\L<n>_<曲名>.mp3`；必須 MP3、`ffprobe` 有效、時長 ≥ max(8 秒, 影片長度)、sha256 不重複且不與 B 候選重複；失敗記 `downloadLog` 不放進 replacements。`verify --candidate B2` 只驗所選 B# × 10 庫 `checked=true`、`searchedQueries` 非空、有 exact 要下載、無 exact 但有余曲要下載、全部 L*.mp3 合格、可商用授權、URLs 有效；通過寫 `T-009\bgmLibraryManifest.json`（含 `verifyScope`）、`status=ready`。**exit 0 才可進入第 5 步**；如全部庫都冇可下載結果會 warning（沒有 L*，直接跳去第 7 步做 AI 生成，不可聲稱有素材庫替換）。
5. **先把素材庫替換 L1..Ln 發給用戶選（needsFallback 第一階段；此時先不要做 AI 生成，也不要並行）**：
   - **僅在 `verify --candidate B#` exit 0 且有 L*.mp3 時**：**必須用 `present_files`** 逐個把 L*.mp3 發到對話（每個檔案一個 artifact，名稱如 `L1_<曲名>.mp3`），不可只貼路徑／JSON。
   - 文字逐首列：`L1..Ln`（**取代 B#**、來源素材庫、曲名／作者、exact 或 similar、時長、授權名稱與是否需署名／attribution、若為 Freesound preview 註明正式採用需原檔）；說明這些是素材庫同曲／同類風格替換，請用戶聽完回覆：選 `L#`（例：「選 L2 取代 B2」），或回覆「唔合適／再試／用 AI」才進入第 7 步 AI 生成。**發完即停下等待**；用戶未明確回覆前不得 `apply-choice`／`apply-ai`／`approve`／`bgmCompose` 或任何合成，**不得先做 AI 生成**。
   - 如 `verify` 顯示全部庫都冇可下載結果（warning、0 個 L*）：不用發 L，直接跳去第 7 步 AI 生成（報告如實記素材庫覆蓋與 blocked／none 證據）。
6. **收到用戶對素材庫 L* 的回覆後**：
   - **選素材庫替換 L#**（取代 `B#`）：先跑：
     ```powershell
     py -3 skills\T-telaPipeline\scripts\bgmLibrary.py --stage apply-choice --folder "<分支目錄>" --choice L2
     ```
     會把 `bgmResearch.json` 的 `B#` 換成素材庫曲（保存 `candidate.libraryReplacement` 原熱門資料；`title`／`artist`／`platform`／`sourceTitle`／`sourceUrl`／`licenseStatus` 改素材庫曲、`licenseCleared=true`、`previewMp3` 指向 `bgm\library\L*.mp3`、`localAudioFile` 同步），並把相關 `selection.decisions` 改成 `composeRoute=licensed-audio`、加 `libraryReplacementId`／`localAudioFile`；若 `promptStyleEn` 含新曲名會改成一般風格描述。之後去第 8 步。
   - **回覆 L* 不合適／「再試」／要求 AI 生成**：才進入第 7 步 AI 同風格替換（不要重複下載或未經要求重搜）。
   - **如用戶明確表示保留原 B（即使有版權）**：記錄其原話，照步驟 1.5 的 approve 流程處理，但報告如實保留版權未清風險提醒。
7. **AI 同風格替換（needsFallback 第二階段：只在素材庫完全冇可下載結果，或用戶明確回覆 L* 不合適／要求 AI 後才做）**：
   - 先確認未有用戶已選定的 L*；依所選 B# 的 `bgmResearch.json` 風格／BPM／情緒／結構（可連同原視頻聲音觀察），用 `text_to_music`（seed-music-doubao，純器樂不傳 `lyrics`，prompt 只寫風格描述，**不可含真實歌名／藝人名／品牌**）生成至少 1 條完整同風格 BGM MP3；或由本機 `synthBgm.py` 合成同風格完整替換音軌後轉 MP3。存到 `T-009\bgm\ai_replacement\R1_<名稱>.mp3`、`R2_...`（MP3 48kHz 立體聲、長度 ≥ max(8 秒, 影片長度)，內容不重複且不與 B／L 重複），每條記 `id`（R1..）、`replacesCandidateId`（B#）、風格／BPM／為何相似、`localFile`、生成方式（`text_to_music` 或 `synthBgm`）與提示詞摘要。
   - **必須用 `present_files`** 逐個把 R*.mp3 發到對話（名稱如 `R1_<名稱>.mp3`），逐首列 `R1..Rn`（**取代 B#**、AI 同風格、生成方式、風格／BPM、為何相似、時長）；**發完即停下等待**用戶明確回覆選 `R#`（例：「選 R1」）。未明確回覆前不得 `apply-ai`／`approve`／合成。
   - 用戶選定 `R#`（取代 `B#`）後跑：
     ```powershell
     py -3 skills\T-telaPipeline\scripts\bgmLibrary.py --stage apply-ai --folder "<分支目錄>" --choice B2 --file "bgm\ai_replacement\R1_<名稱>.mp3" --title "<替換曲名>"
     ```
     會把 `bgmResearch.json` 的 `B#` 改成這個 AI 同風格替換（保存 `libraryReplacement.aiGenerated=true`、原熱門曲資料；`licenseStatus` 寫「AI 原創生成（無第三方版權；依 bgmResearch.json 選定風格重新編排）」、`licenseCleared=true`、`previewMp3`／`localAudioFile` 指向該 MP3、`previewNote` 註明取代 B#），`selection.decisions` 改成 `composeRoute=licensed-audio`＋`libraryReplacementId=AI`＋`aiGenerationReplacement=true`，此路線直接使用該已生成 AI MP3（不再重複生成）。之後去第 8 步。
8. **套用替換後（或所選 B 本身已授權）→ previews → approve → compose**：
   ```powershell
   py -3 skills\T-telaPipeline\scripts\bgmResearch.py --stage previews --folder "<分支目錄>"
   py -3 skills\T-telaPipeline\scripts\bgmResearch.py --stage approve --folder "<分支目錄>" --choice B2 --userReply "<用戶原文>"
   ```
   （此時 `B#` 的 `previewMp3` 已指向 L#／R# MP3；`--userReply` 保留用戶原話，例如「選 L2 取代 B2」／「選 R1」）→ `bgmCompose.py`。合成走 `licensed-audio`；報告保留替換來源、授權與 attribution（素材庫）或 AI 生成提示詞摘要（R#）。
   - 如用戶對已套用替換仍不滿意：先由第 7 步 AI 生成（如當時未做）；如已做 AI 仍不滿意，才針對該 B# 重跑素材庫或重新 AI 生成後，重新發替換 MP3，不得自行合成。

### 步驟 2：配樂總綱與 Cue 提示詞（電影級配樂方法；需先過步驟 1.5 完整 MP3 試聽＋用戶批准 Gate）

先讀 [references/bgmScore.md](references/bgmScore.md)，**確認步驟 1.5 已把 ≥4 個完整 BGM MP3 發給用戶、用戶明確回覆選定並跑完 `bgmResearch.py --stage approve` exit 0（status=approved）**，再執行：

```powershell
py -3 skills\T-telaPipeline\scripts\bgmCompose.py --folder "<分支目錄>" --theme "片名／主題"
```

- **強制合成前 Gate**：自動讀 `T-009\bgmResearch.json`（或 `--research <path>`）並驗證；缺少／pending／awaiting_approval／未獲用戶批准／decisions 仍選未批准候選／≥4 個完整 MP3 不存在或不合格，都會拒絕產生配樂（exit 1），不提供跳過旗標。
- 把 `selection.decisions` 的 `targetBpm`、`promptStyleEn`、`styleBrief` 套入對應段落 Cue（`--bpm` 命令列參數最優先），並把原視頻觀察、候選、選用理由、完整 MP3 試聽數與用戶批准（`approvedCandidateIds`／`userReply`）寫入計畫與總綱的調研章節。
- 自動讀 `T-009\bgmBrief.json`＋`T-008\auditManifest.json`（逐鏡對白重建 segments，加權計分判 mood：tension_action／sad_emotional／comedy_absurd／tech_product／warm_life／neutral_brand／suspense_thriller／guofeng；可用 `--mood`／`--bpm`／`--key` 覆蓋）。
- 輸出 `T-009\bgmScorePlan.json`（bible、cues、selfCheck、research 摘要）與 `T-009\bgmScoreBible.md`（人讀總綱，含「四、熱門 BGM 網上調研與選用（Gate）」）。
- 每個 Cue 必須含：`formatA`（英文通用提示詞）、`formatB`（Suno Style ≤195 字符＋結構標籤）、`formatC`（`text_to_music` 參數或 `synthBgm.py` 參數）、對白避讓 `dialogueHint`（D0 無對白→主旋律／D1 少對白→薄織體、避開句首尾／D2 密對白→低頻 pulse 或 NO MUSIC 留白）、`timecode`（入出點、卡點、drop）。
- 對照 8 項自檢（音色宇宙 3–5 件、調性一致、BPM 家族、共享聲場與 Sonic Anchor、Leitmotif、D0/D1/D2、NO MUSIC 留白、不堆砌）。短影音每段音頻契約 5–15 秒：前 0.5 秒就要有辨識度、結尾可硬切或短尾韻。

### 步驟 2.5：依調研選定路線合成／取得 BGM

> **只在步驟 1.5 用戶明確批准且 `--stage approve` exit 0 後，依 `bgmResearch.json` 的 `selection.decisions[].composeRoute` 執行**：`text_to_music`／`synthBgm` 依調研選定風格與 BPM 重新編排合成；`licensed-audio` 只在 `licenseCleared=true` 時直接使用已授權音檔（見路線 C）。不允許未經授權直接拿熱門流行歌混入商用成片；AI 提示詞只寫調研後的風格描述，不含真實曲名、藝人、品牌或電影名。

**路線 A：`text_to_music`（AI 直出，seed-music-doubao 路由）**

- 參數：`prompt`（用該 Cue 的 formatA／formatB——已含調研 `promptStyleEn` 與 `targetBpm`——融合成一段完整描述：情緒、樂器、BPM、調性、結構、無對白）、`duration`（整數秒，1–360；依 Cue 時長＋0.5–1 秒尾韻）、**純器樂不傳 `lyrics`**。回傳 m4a URL。
- 把每段生成的 m4a 存到 `T-009\bgm\cue_CUE-01.m4a`（或先 `bgmAcquire.py --file/--url` 落地留 provenance，`site` 填 `seed-music`、`license` 填「AI 原創生成（依 bgmResearch.json 選定風格重新編排）」）。
- 在有對白段（D1／D2）不要讓 prompt 寫「lead melody 主奏旋律」；改寫「low pulse／薄 pad 襯底、避免中頻搶對白」。

**路線 B：`synthBgm`（本機離線合成，讀調研後 BPM／風格）**

```powershell
py -3 skills\T-telaPipeline\scripts\synthBgm.py --folder "<分支目錄>" --all --writeRecommendations --mergeRecommendations "<分支目錄>\T-009\bgmRecommendations.json"
```

- 讀 `bgmScorePlan.json`，用 numpy/scipy 合成 48kHz 立體聲 16-bit WAV：樂器 pad／strings／staccato／felt_piano／pluck／marimba／bell／pulse／bass／drone／xiao／erhu，打擊 kick／taiko／snare／clap／hat／shaker／woodblock／rim／heartbeat，FX riser／impact、突然停頓 drop、卷積混響、能量自動化、tanh 軟限幅（RMS 上限 -19 dBFS、peak ≤0.88）。
- 輸出 `T-009\bgm\synth_<CUE>_<SEG>.wav`、`T-009\bgmSynthesis.json`、`T-009\bgmRecommendations.synth.json`（原創排 rank1 並帶 `localFile`，舊推薦保留 rank2+）。
- 可用 `--cue CUE-01` 只重做某段。合成後用 `ffprobe`／`ffmpeg ebur128` 核對時長與響度（實測約 -15.7～-16.5 LUFS、TP ≤ -1 dBTP）。

**路線 C：`licensed-audio`（直接用已授權音檔，僅在 `licenseCleared=true` 時）**

- 只在 `bgmResearch.json` 的選定候選已確認商用授權（`licenseCleared=true`、`licenseStatus` 寫明授權範圍／來源）時使用；否則 Gate 已擋下，改用路線 A／B 依其風格重編。
- 用 `bgmAcquire.py` 下載或本機取得授權音檔，記錄 `bgmProvenance.json`（授權欄必填）；在 `bgmRecommendations.json` 對應段落加 `localFile`，接步驟 3 `prepareBgmMix.py` 混入。
- **素材庫替換曲（步驟 1.6 的 L#）**：用戶選 L# 後已由 `bgmLibrary.py --stage apply-choice` 寫入 `bgmResearch.json`（`localAudioFile`／`libraryReplacement`／`composeRoute=licensed-audio`）；此路線直接使用 `bgm\library\L*.mp3`（已驗證 MP3、長度足夠、sha256 不重複、可商用授權），`bgmProvenance.json` 保留下載 provenance，報告與發布文案保留 `attribution`（CC BY 必帶）。
- **AI 同風格替換曲（步驟 1.6 的 R#）**：用戶選 R# 後已由 `bgmLibrary.py --stage apply-ai --choice <被取代的B#> --file <AI MP3>` 寫入 `bgmResearch.json`（`localAudioFile`／`libraryReplacement.aiGenerated=true`／`composeRoute=licensed-audio`）；此路線直接使用該 AI 生成 MP3（不需再經 `text_to_music`／`synthBgm` 重新生成），報告記錄 AI 生成方式、提示詞摘要與 `previewNote`。

### 步驟 2.6：授權素材網獲取（`licensed-audio` 路線的取檔方式）

- **素材網**（[references/bgmSources.md](references/bgmSources.md) 授權決策樹）：Pixabay Music／Mixkit／Pexels Music 免註冊可商用（Mixkit 限線上用途）；YouTube Audio Library 需 Google 登入、無公開 API；Freesound 用 APIv2 token 且只取 CC0／CC-BY；耳聆網 ear0.com 要登入並看 CC 授權；曲多多需購買授權；「傳聲網」是公關媒體平台不是 BGM 站（以淘聲網 tosound.com 替代）。
- 取得檔案後一律落地留痕（授權欄必填）：

```powershell
py -3 skills\T-telaPipeline\scripts\bgmAcquire.py --url "<音訊直鏈>" --outDir "<分支目錄>\T-009\bgm" --title "<曲名>" --author "<作者>" --site "<站名>" --license "<授權名稱與商用結論>" --pageUrl "<條目頁>" --forSegment SEG-02
```

  會拒收 HTML 頁、限制 300MB、`ffprobe` 驗證音訊、算 sha256，並寫 `<outDir 父>\bgmProvenance.json`。

- **熱門 BGM 調研已在步驟 1.5 完成**：`bgmResearch.json`／`bgmResearch.md` 已記錄 ≥2 查詢、≥4 候選、熱度證據（榜單／排名／播放量／日期／來源 URL）、原視頻參考觀察與選用理由；查不到標 `heatVerified: false`，不捏造。4 個以上完整 BGM MP3 已用 `present_files` 發給用戶，`bgmPreviewManifest.json` 與 `userApproval` 記錄檔案、時長、sha256 與用戶明確選定原文；未經用戶批准不得進入步驟 2 合成。商業廣告的熱門流行歌未授權只作風格／節奏參考，不得直接混入。
- 要實際混入成片：把已授權且 `licenseCleared=true` 的選定曲目在 `bgmRecommendations.json` 條目加 `localFile`，或用步驟 3 `--bgm` 指定。

### 步驟 3：用 ffmpeg 混入 BGM

> 完整流程、欄位與注意事項見 [references/bgmMix.md](references/bgmMix.md)。

1. 準備 `bgmRecommendations.json`（原創合成用 `bgmRecommendations.synth.json` 即可，`localFile` 已自動填好）。
2. 產生混音計畫（同目錄輸出 `bgmMixPlan.json`、`bgmMixTask.md`）：

```powershell
py -3 skills\T-telaPipeline\scripts\prepareBgmMix.py `
  --recommendations "<分支目錄>\T-009\bgmRecommendations.synth.json" `
  --video "<分支目錄>\T-007\master_upscale.mp4"
```

   - `--video` 省略時讀同目錄 `bgmCoverManifest.json`／`bgmBrief.json` 的影片路徑；`--timeline <bgmCoverManifest.json>` 可指定時間軸。
   - 可選 `--bgm "SEG-01=D:\music\bgm1.mp3;SEG-02=..."`、`--pick "SEG-01=2"`、`--dialogueVolume 35`（有對白段落 BGM 音量 %）、`--musicVolume 65`（無對白段落）、`--fadeIn 0.8`、`--fadeOut 1.2`、`--outputDir <dir>`。
   - 檢查輸出：`missingFiles` 必須為空；`warnings` 需處理或記錄。**注意**：timeline 取決於 `bgmBrief.json` 是否逐鏡建段（舊版單段 brief 只會綁 SEG-01）；若時長不符先用步驟 1 重跑 `prepareBgmCover.py`。
3. 執行 ffmpeg 混音：

```powershell
py -3 skills\T-telaPipeline\scripts\mixBgm.py --plan "<分支目錄>\T-009\bgmMixPlan.json" --output "<分支目錄>\T-009\final_bgm.mp4"
```

   - 預設輸出到成片同目錄 `<影片同名>_bgm.mp4`，可用 `--output` 指定；完成後寫 `bgmMixResult.json`。
   - 影片以 `-c:v copy` 保留不重編碼；每段 BGM 依時間碼延遲、裁切、套音量與淡入淡出，與原聲 `amix` 疊加，最後 `alimiter` 防削波。
   - 對白段落採靜態 ducking：有對白 35%，無對白 65%（可調）。
4. 混音後檢查：`ffprobe` 核對時長、解析度與音訊串流；試聽 1–2 句對白段，確認 BGM 沒有蓋過對白。

### 步驟 3.5：音訊母帶／響度正規化（loudnorm，條件式）

> **只在有混入 BGM／新增配音／音效，或用戶明確要求重新做音訊母帶時執行（2026-12-29 修訂）**。若步驟 0 判定「保留原聲、不加 BGM」，且用戶要求直接以超分母版作最終成片，**不得擅自跑 `masterAudio.py` 重編碼音軌**：直接 `Copy-Item <branch>\T-007\master_upscale.mp4 <branch>\T-009\final_master.mp4`，核對 SHA-256 相同，並用 ffmpeg `ebur128` 如實量測原母版 Integrated LUFS／True Peak／LRA 寫入報告（不可宣稱已達 -14 LUFS）。有混音時才按以下執行；`mixBgm.py` 只做 `alimiter`，因此混音後（或未混 BGM 但用戶要求母帶的成片）用 `masterAudio.py` 做 EBU R128 母帶：畫面 `-c:v copy` 不重編碼，音訊兩段式 `loudnorm`。

```powershell
py -3 skills\T-telaPipeline\scripts\masterAudio.py --video "<分支目錄>\T-009\final_bgm.mp4" --output "<分支目錄>\T-009\final_master.mp4"
```

- 預設輸出 `<檔名>_master.mp4`，旁邊寫 `masterAudioResult.json`（`before`／`after` 的 `input_i`、`input_tp`、`input_lra`）。
- 目標：`--targetI -14`、`--targetTP -1`、`--targetLRA 11`、`--audioBitrate 192k`；`--dryRun` 只量測。
- 完成條件：有做母帶時 `after.input_i` 在 -14±1 LUFS、`after.input_tp` ≤ -1 dBTP、LRA ≈ 11（短視頻 LRA 偏低屬正常，如實記錄）。**`final_master.mp4` 為最終母版；無 BGM 分支則以未重編碼超分母版為最終母版。**

### 步驟 4：短視頻爆款封面（先讀劇本，預設 faceoff 對立痛點大字報版式）

> 版式蒸餾（只固化排版／佈局，不固化文字內容）：[references/faceoffLayout.md](references/faceoffLayout.md)（視覺校準圖在 `references/examples/faceoffLayoutRef/`；圖中文字屬原案例，只作比例對照）。新片按這套版式的構圖、字位、字級比例、描邊、安全區與 QA 清單執行，但**四段文字必須每次重讀本片劇本重新提煉**，不得照抄舊案例字句。
>
> 完整規範見 [references/coverDesign.md](references/coverDesign.md)（三階段、九大視覺維度、AI 模型語法、爆款版式、安全區、faceoff 版式蒸餾規則）與 [references/coverBriefAndPrompt.md](references/coverBriefAndPrompt.md)（意圖分流、平台版位、六種年輕化風格、adaptive-composite、多語言 controlled-typeset、Prompt 9 維、QA Gate）。**做封面第一步一定是讀 `T-002` 劇本與 `T-003` 分鏡**，不要只看候選影格就排版。

0. **意圖與交付規格**：先判定新建／改版／局改／適配；比例優先級＝用戶明示 ＞ 平台版位預設（抖音／TikTok／Shorts 9:16、小紅書 3:4、微信公眾號 2.35:1、YouTube／Bilibili 16:9、IG 4:5、X 16:9/1:1、LinkedIn 1.91:1）；每項預設 1 張，要求多方案才出 2–4 個方向。跑 `prepareBgmCover.py` 時帶 `--platform`／`--surface`／`--purpose`／`--visualAnchor`／`--styleDirection`／`--textMode controlled-typeset`／`--language zh-Hant`，coverBrief 會寫入 route（faceoff）、adaptiveRoute、layerAction、platformSpec、promptFiles。

1. **讀劇本定構圖與文字**：找出男女主／對立角色與核心衝突。預設 `faceoff` 版式＝**男女主在左右兩側面對面像吵架**＋**頂部小字品類詞（2–5 字）**＋**中央兩行痛點巨字（上行白 4–6 字、下行亮黃 7–10 字）**＋**底部品牌（原文不變）**；四段文字全部按本片 `T-002` 劇本／`T-003` 分鏡重新提煉，不得照抄任何舊案例。**不要**「必看」徽章、**不要** PC/ABS／國標 3C 等專業名詞賣點、不要 highlight 拆詞、不要副標題。
2. **寫 9 維 Prompt 並生成無字對峙背景**（先寫 Prompt、核對一次再提交；逐維寫清絕對位置／元素類型／形態細節／內容描述〔中文引號逐字標上屏字〕／文字視覺樣式／狀態信息／關聯關係／風格特徵／視覺處理工藝；10 個以上獨立可數對象才用 `<point>中心X 中心Y 寬 高</point>` 0–1000 正規化；Prompt 檔存 `T-009\covers\prompts\cover_<case>_<route>_<ratio>[_trad|_simp].md`，生圖 Prompt 寫明「無文字、無水印、無平台 UI」）：
   - 優先：用 `T-006\telaAssets\refs\` 的角色參考圖（C01／C02／SC01）＋影片對峙情緒幀作參考，以圖像生成／編輯工具生成 9:16 無字對峙主視覺（男女主左右對峙、身體前傾、表情像爭吵、中間留深色負空間；動作與道具依本片劇情），存 `T-009\covers\ai\faceoff_bg.png`。
   - 生成後逐項核對：男女主臉／髮型／服裝／角色特徵、**有無被 AI 擅自加上眼鏡／耳環／鬍鬚／帽子等配件**、產品外觀與數量（不可重複產品／多餘道具）與成片及 `Cxx.PNG`／`Cxx_FACE.PNG` 角色參考一致才採用；不一致就用 `image_edit` 只改該部位（保留其餘不變），或回退影片截幀／重新生成。**本案教訓**：AI 曾替無眼鏡男主 C02 加上金屬細框眼鏡，舊 QA 漏檢；必須逐項對照參考圖眼鏡有無，不得把「鄰座有眼鏡」或題材先驗加到主角。
   - **多比例背景**：9:16 直版背景直接裁 16:9 會切掉雙臉；需要 16:9 封面時另行生成專用 16:9 無字對峙背景（如 `faceoff_bg_16x9.png`），不可由直版硬裁。
   - 沒有理想素材時也可直接用「候選影格」拼合，但不得只放單人背影。
3. **壓字排版（必出繁／簡兩版；四段文字用本片新提煉內容）**：

```powershell
py -3 skills\T-telaPipeline\scripts\makeCover.py `
  --brief "<分支目錄>\T-009\covers\coverBrief.json" `
  --background "<分支目錄>\T-009\covers\ai\faceoff_bg.png" `
  --eyebrow "<品類詞 2–5 字>" --title "<上行痛點 4–6 字>" --line2 "<下行後果 7–10 字>" `
  --brand "<品牌原名>" --styles faceoff --ratios 9:16,3:4,16:9 `
  --variants zh-Hant,zh-Hans
```

   - `--variants zh-Hant,zh-Hans` 用 zhconv 轉換文字，輸出 `cover_faceoff_9x16_trad.jpg`／`cover_faceoff_9x16_simp.jpg`（另 3:4、16:9）；**品牌名不轉換**（兩版都是品牌原文）。
   - 其他可選：`--frame`、`--focus x,y`、`--font`、`--accent`、`--highlightColor`；`--styles all` 可加出 viral／punch／suspense／classic／impact／concept（非預設，僅在用戶要求徽章／賣點／鉤子時使用）。
   - 字級／字位／描邊一律由 `makeCover.py --styles faceoff` 按 `faceoffLayout.md` 公式自動計算（上行起始 21.5% 短邊、下行 11.0%，9:16／3:4／16:9 各有 anchor 與 focus）；若字太長導致縮字級低於下限，改寫文案而唔好硬縮。
   - 輸出：`cover_faceoff_<ratio>_trad.jpg`／`_simp.jpg`、`thumbs/`（200px 縮圖）、`coverSheet.jpg`、`coverManifest.json`（含 `titleFontPx`、`line2FontPx`、`variant`、`thumbReadable`）。**分批（如先跑直版再跑 16:9）執行 `makeCover.py` 會覆寫 `coverManifest.json`／`coverSheet.jpg`；必須合併兩批 manifest，再呼叫 `build_contact_sheet` 重建總覽，確保 6 張齊全且每張 `thumbReadable` 都在同一份清單。**
4. **QA Gate 檢查**：逐張用 Read 打開 9:16 繁、簡版與 3:4、16:9：兩張臉完整不被裁切、像吵架；**男主／女主逐項對照角色錨圖：眼鏡有無、髮型、鬍鬚、服裝、配件一致；產品無重複、無多餘道具**；頂部品類小字清楚；上行白字與下行黃字無錯字／溢出／遮產品（各自單行、共享基線、無單字下墜）；底部品牌正確；無徽章、無賣點名詞、無副標題、無 AI 亂碼／水印／平台 UI；`thumbReadable` 全 true；四段文字確認為本片新提煉、字數符合 2–5／4–6／7–10 字；品牌名繁簡兩版都不轉。3:4、16:9 的裁切焦點已自動按比例調整（頭不裁切）；16:9 使用專用橫版背景而非直版裁切；其他平台比例用 `--ratios 3:4,4:5`（小紅書）或 `2.35:1,1:1`（微信公眾號）等；非 P0 語言或 RTL 標 `manual-review`。交付時連同 route、prompt 路徑、圖片路徑、QA 結果與授權待確認項一併記錄。

### 步驟 4.5：配音與聲音後期（有對白／旁白／音效需求時）

> 規格見 [references/voiceAndSoundPost.md](references/voiceAndSoundPost.md)；純 Tela 自帶對白且無改配音需求時可標「沿用 T-008 音軌」跳過。

1. **角色聲線卡＋對白配音表**：逐角色寫聲線（年齡感、音色、語速、口音、口頭禪）與逐句配音表（句號、時間碼、情緒、重音、是否旁白）。
2. **四維配音提示詞**（固定四欄）：場景（環境／景別／距離感）＋人物狀態（情緒／呼吸／肢體）＋發聲方式（音量、語速、氣聲、顆粒度）＋台詞（原文，含停頓標記）。TTS 模板與音效模板見 voiceAndSoundPost.md。
3. **音效四層清單**：L1 環境底噪／L2 空間反射與 Foley／L3 動作點音效（卡點）／L4 風格化強調音（轉場、whoosh、riser），每項寫時間碼、響度、聲像、來源與授權。
4. **混音規格**：對白 -12～-6 LUFS 短期、BGM 在對白下壓到 -22～-26 LUFS、整片母帶 -14 LUFS／TP ≤ -1 dBTP／LRA 11；各層用 ffmpeg `amix`／`sidechaincompress` 或交由 `mixBgm.py` 靜態 ducking。需要新配音時先合成單句 wav 放 `T-009\voice\`，再用 ffmpeg 依時間碼疊到成片，最後跑 `masterAudio.py`。
5. **字幕**：輸出 `T-009\subtitles\*.srt`（每行 ≤ 14 全形字、單屏 ≤ 2 行、最短 0.8 秒、前後留 0.1 秒、與對白逐句對齊）。
6. 12 項自檢（見 voiceAndSoundPost.md），把配音／音效／字幕結果寫入報告。

### 步驟 4.7：發布文案與 Hashtag（必先上網調研熱門文案＋對應 Hashtag，再決定用哪個；Hashtag 5＝3 蹭熱度＋2 品牌／店鋪／產品）

> 完整方法與 QA 見 [references/copyAndHashtags.md](references/copyAndHashtags.md)。**兩條硬性規則**：(1) **先上網搜尋熱門文案和對應 Hashtag 候選、記來源證據、在 `copyResearch.json` 做選擇並通過 `--stage research`，才可寫文案**；(2) **Hashtag 上限 5 個，必須剛好 5 個＝3 個蹭熱度（從已選候選、要符合本片）＋2 個自建（品牌／店鋪／產品）**；未調研、多一個、少一個、名額錯、重複或廣告法禁詞都會被 `makeCopyHashtags.py` 擋下（exit 2）。

1. **prepare**（讀 T-002 劇本／T-003 分鏡／封面，產生上下文、草稿模板與調研模板）：
   ```powershell
   py -3 skills\T-telaPipeline\scripts\makeCopyHashtags.py `
     --stage prepare --folder "<分支目錄>" --platform douyin `
     --brand "<品牌名>" --product "<品類>" --variants zh-Hant,zh-Hans
   ```
   → `T-009\copy\copyContext.md`（含建議查詢清單）、`copyDraft.json`、`copyResearch.json`（先讀 context 再填）。
2. **上網調研（先做，不得跳過）**：用 WebSearch／`general_search`／平台搜尋實際跑 ≥2 條查詢（例：`{平台} {核心痛點} 爆款文案 熱門標題`、`{平台} {品類} 熱門話題 hashtag`），把實際查詢寫入 `copyResearch.json.queries`，並記錄：
   - **≥3 條熱門文案候選 `copyCandidates`**：`headline`（搜到的熱門標題／鉤子）、`hookPattern`（可複用句式）、`angle`、`evidence`（點讚／播放／留言／榜單摘要）、`sourceTitle`、`sourceUrl`（實際 http 連結）、`checkedAt`、`heatVerified`、`whyRelevant`（為何適合本片）。
   - **≥6 個 Hashtag 候選 `hashtagCandidates`**：`tag`、`evidence`（話題頁／播放量／貼文數）、`sourceTitle`、`sourceUrl`、`checkedAt`、`heatVerified`、`whyRelevant`。
   - 查不到熱度就如實寫「未查得即時熱度」＋`heatVerified:false`，**不得捏造**播放量、排名或 URL。
3. **做決定（selection）**：在 `copyResearch.json` 選 `copyCandidateIds`（1–3 條文案模式）＋`trendingHashtagIds`（從 Hashtag 候選剛好選 3 個），寫 `decisionRationale`（為何選它們／否決什麼），`status` 改 `"decided"`；然後跑調研 Gate：
   ```powershell
   py -3 skills\T-telaPipeline\scripts\makeCopyHashtags.py --stage research --folder "<分支目錄>"
   ```
   → `copyResearch.md`；exit 0 才可寫稿。
4. **寫文案＋填 `copyDraft.json`**：只按選定爆款句式的**結構／節奏**（不得逐字抄襲）＋本片已確認事實，寫標題／正文（鉤子＋劇情衝突＋價值／轉折＋CTA），不虛構功效、價格、優惠、證書、數據，不用廣告法絕對化用語；標題符合平台上限（抖音 30／小紅書 20／視頻號 16）。`hashtags.trending` 填已選 3 個候選的 tag（`finalize` 會從 `copyResearch.json` 帶入來源證據）；`hashtags.owned` 填 2 個自建（1 品牌＋1 店鋪／產品，例 `#品牌`＋`#品牌品類` 或 `#店鋪名`；品牌名不轉繁簡）。
5. **finalize**（驗證調研存在、trending 為已選 3 個候選、5＝3＋2、無重複、格式、廣告法、標題長度）：
   ```powershell
   py -3 skills\T-telaPipeline\scripts\makeCopyHashtags.py --stage finalize --folder "<分支目錄>"
   ```
   → `copyBrief.json`（含 `research` 摘要）、`hashtags.json`、`caption.txt`、`caption_<lang>.txt`、`caption.md`、`copyResearch.md`；exit 0 且 `qa.allOk=true`、`qa.researchOk=true` 才可用；失敗按錯誤修正後重跑。
6. 交付時報告列出：調研摘要（實際查詢、候選數量、選用的文案模式與來源、選用的 trending Hashtag 與證據／URL、否決備註）、最終標題、正文、5 個 Hashtag（標角色／理由／熱度證據）、平台與語言版本。**另外，T-009 完成交付嘅回覆正文必須直接貼出完整文案＋Hashtag 清單，格式照「外星人 60s v2」對話：`**繁體版**` 下面一個 ```text 圍欄（標題／空行／正文全文／空行／5 個帶 # 空格分隔 Hashtag），再 `**簡體版**` 下面一個同樣 ```text 圍欄；唔用「標題：／正文：／Hashtag：」標籤；唔可以只發 `caption.md`／`hashtags.json` 附件或只寫摘要。**

### 步驟 5：社交媒體發布

#### 5.1 準備發布包

`preparePublish.py` 位於 **`skills\S-socialPublish\scripts\preparePublish.py`**，不是 T-telaPipeline scripts；實際參數為 `--title`（必填）、`--description`、`--tags`（整串 Hashtag 以空格連接，PowerShell 要加引號）、`--platforms`、`--outDir`、`--projectDir`；**沒有 `--copyBrief` 參數**。從 `T-009\copy\copyBrief.json` 讀出 `title`／`primary.caption`（或 `description`）／5 個 hashtags 後逐項傳入：

```powershell
py -3 skills\S-socialPublish\scripts\preparePublish.py `
  --video "<分支目錄>\T-009\final_master.mp4" `
  --cover "<分支目錄>\T-009\covers\cover_faceoff_9x16_trad.jpg" `
  --title "<copyBrief 的 title>" `
  --description "<copyBrief 的正文>" `
  --tags "#tag1 #tag2 #tag3 #tag4 #tag5" `
  --platforms douyin,xiaohongshu,wechatChannels,bilibili,youtube,facebook,tiktok,instagram
```

- 5 個 Hashtag 必須遵循 3 蹭熱度＋2 自建品牌／店鋪／產品；`--tags` 要保留整串空格分隔，勿傳陣列或漏引號。
- 每個平台 `metadata.json` 仍會按平台上限截斷標題／描述；若平台標題上限小於文案標題（例：小紅書 20 字、視頻號 16 字），回報 `warnings` 並在報告註明截斷後文字。
- **成片改版／移除 BGM 後必須重建發布包**：重新執行 `preparePublish.py` 指向新的 `final_master.mp4`；確認各平台 metadata／description／caption 不再殘留舊 BGM 曲名、作者、CC BY attribution、舊素材來源或舊成片 URL／規格；`publishManifest.json` 指向新成片 hash。

輸出：預設 `<分支目錄>/T-009/publish/`，內含 `publishManifest.json`、`publishGuide.md`、各平台 `metadata.json`、`caption.txt`、封面副本、`hashtagPlan` 與平台限制警告；每個平台標記 `requiresVpn`（YouTube／Facebook／Instagram／TikTok 為 `true`）。

#### 5.2 上傳

- **YouTube（官方 API）**：設定 `YOUTUBE_ACCESS_TOKEN`（`youtube.upload` scope）：
  ```powershell
  py -3 skills\T-telaPipeline\scripts\uploadSocial.py --manifest "<publishDir>\publishManifest.json" --platform youtube --privacyStatus private --network auto
  ```
  - `--network auto`：先探測直連；被阻斷時自動啟動香港 SSH SOCKS5 通道重試；`--network hk` 強制代理、`--network direct` 只直連、`--proxy socks5h://127.0.0.1:10808` 自訂。`networkEvents`／`results[].network` 寫入 `publish/uploadResults.json`。
- **Webhook**：`--platform webhook --webhookUrl "https://..."`。
- **抖音／小紅書／視頻號／B站／Facebook／TikTok／Instagram**：
  ```powershell
  py -3 skills\T-telaPipeline\scripts\uploadSocial.py --manifest "<publishDir>\publishManifest.json" --platform douyin,xiaohongshu,facebook --dryRun
  ```
  產生 `browserTasks.json`；依 [references/socialPublish.md](references/socialPublish.md) 用 **Chrome DevTools** 開 uploadUrl、由使用者手動登入／掃碼（不可索取密碼或 Cookie）、上傳成片、填標題／描述／Hashtags、設定封面、檢查合規標示後發佈，記錄貼文 URL／截圖。
- **網路備援**：詳見 [references/hkProxy.md](references/hkProxy.md)。先 `hkProxy.py test` 比較直連與香港代理；`start`／`stop`／`status`／`ensure` 管理；瀏覽器上傳海外平台前先 `hkProxy.py start` 再以 `--proxy-server="socks5://127.0.0.1:10808"` 啟動 Chrome；國內平台保持直連。
- 未提供憑證或未完成登入時不可假裝已上傳，報告標明「待上傳／待登入」。上傳前依 `publishGuide.md` 檢查廣告法絕對化用語、BGM 授權、AI 生成／商業合作標示、品牌與肖像授權、平台規格。

### 步驟 6：更新 GitHub 專案（上傳 T-007／T-008／T-009 產物）

使用 [references/githubDelivery.md](references/githubDelivery.md)，以本機同一 GitHub 帳戶（`gh auth login`）**更新提示詞所在專案**：

```powershell
py -3 skills\T-telaPipeline\scripts\uploadGithub.py `
  --repo "https://github.com/<owner>/<repo>/tree/main/<videoSlug>" `
  --projectDir "E:/projects/<productSlug>/<videoSlug>" `
  --message "Update T-007/T-008/T-009 artifacts"
```

- 預設把分支目錄下 `T-007`、`T-008`、`T-009` 同步到 GitHub 專案倉庫同一分支目錄；若本機分支目錄在該倉庫 git clone 內（origin 相符）直接 commit／push；否則透過快取 clone 複製後推送。
- 先 `--dryRun` 檢查檔案清單與大小；單檔接近 100MB 會中止並提示改用 Git LFS／GitHub Release。上傳後回報 `commit`、`updatedDirs` 與 `treeUrls`。未登入或 push 失敗時提示先 `gh auth login`（同一 GitHub 帳戶）；不可把 token 寫入檔案或提交。

### 步驟 7：輸出報告

在 `<分支目錄>\T-009\bgmCoverReport.md` 寫入：

0. **BGM 決策（步驟 0）與最終成片**：先寫原片參考實際掃到的 `R-*` 路徑（如 `R-002/source/source.mp4`）、原片有無 BGM 的判定與依據、用戶指示（保留原聲不加 BGM／另配 BGM／撤回 BGM）。**無 BGM 分支**：明寫「最終成片 `final_master.mp4` = 已批准畫面超分母版（如 `T-007/master_upscale.mp4`）原樣複製，未混音、未重做母帶」，列 SHA-256 與實際 `ebur128` 量測（Integrated LUFS／True Peak／LRA）；若 BGM 曾被加入後撤回，寫明已清除 `copy/`／`publish/` 的 BGM 曲名／作者／CC BY attribution／素材來源並重建發布包，`final_bgm.mp4` 只列歷史不交付。
1. 基本資訊：影片／任務、配樂 Cue 數（無 BGM 寫 0）、封面輸出、發布平台。
2. **熱門 BGM 網上調研、完整 MP3 試聽與用戶批准；所選 B 有版權時的同風格替換**（無 BGM 分支寫「步驟 0 判定不配 BGM，未進行調研／合成／混音，沿用原母版音軌」）：`bgmResearch.json`／`bgmResearch.md`／`bgmPreviewManifest.json` 摘要——實際查詢、候選數量與清單、原視頻參考路徑（實際掃描到的 `R-*`）／`reviewed`／`observations`／`howUsed`（如有）、每段選定候選／平台／BPM／熱度證據（日期／榜單／URL）／`heatVerified`／授權狀態、合成路線（text_to_music／synthBgm／licensed-audio）、`styleBrief`／`promptStyleEn`、`whyChosen`／`decisionRationale`／否決備註、**≥4 個完整 BGM MP3 的檔名／時長／大小／sha256／previewNote 與已用 `present_files` 發送 B1..Bn 給用戶的紀錄、用戶選定候選 `approvedCandidateIds`／批准時間／回覆原文 `userReply`**、`previews`／`approve` Gate 結果。**如所選 B 經 `selected-status` 判為 needsFallback（有版權／未確認授權）**：才寫同風格替換摘要——`bgmLibrarySearch.json`／`.md`（所選 B# × 10 庫的 exact／similar／none／blocked 覆蓋、查詢、blocked 原因）、`bgmLibraryManifest.json`（全部 L*.mp3 的 ID、取代哪個 B、來源庫、exact／similar、授權／attribution、時長、sha256、是否 preview）、`bgmLibrary.py --stage verify --candidate B#` 結果、AI 同風格替換 R*（生成方式、風格／BPM、提示詞摘要、MP3 檔名／時長／sha256）、用 `present_files` 先發全部 L* 等用戶選、選 Lx 的 `apply-choice` 結果；如有 AI 階段（素材庫 0 結果或用戶回覆 L* 唔合適後）再寫全部 R* 已發用戶、用戶選 Rx 及 `apply-ai` 結果；如所選 B 本身已確認版權（selected-status exit 0），本段寫「無需替換（licenseCleared=true）」，不用虛構素材庫紀錄。
3. **配樂總綱與合成**（僅有 BGM 分支）：`bgmScorePlan.json` 摘要（mood、BPM、調性、主題動機、Sonic Anchor、`research` 摘要與 `selfCheck.researchGate`）、每 Cue 生成路線（`text_to_music`／`synthBgm.py`／`licensed-audio`）、`bgmSynthesis.json` 的時長／LUFS／TP、或 `bgmProvenance.json` 的來源與授權。
4. **BGM 混音與母帶**（僅有 BGM 分支；無 BGM 分支寫未混音未母帶及原母版實測 LUFS/TP）：`bgmMixPlan.json`、音量設定、輸出 `final_bgm.mp4`、`bgmMixResult.json`、`masterAudioResult.json` 的 before／after、對白段試聽結果。
5. **配音與聲音後期**（若有）：配音表、四維提示詞、音效四層清單、SRT 字幕、混音與 12 項自檢結果。
6. **封面成品**：列出 `cover_*.jpg` 路徑、風格與比例、選幀理由、縮圖檢查（`thumbReadable`）、`coverSheet.jpg`；**列明角色配件對照（眼鏡有無等已對照 Cxx／Cxx_FACE）、16:9 是否使用專用橫版背景、manifest 是否合併齊 6 張**。
7. **發布文案與 Hashtag**：先列網上調研摘要（實際查詢、文案候選數、Hashtag 候選數、選用的文案模式與來源、選用的 trending Hashtag 與證據／URL、否決備註）；再列平台、語言版本、標題、正文、5 個 Hashtag（3 蹭熱度＋2 自建；列理由與熱度證據／`heatVerified`）、`copyResearch.json`／`copyBrief.json` 路徑；以及社交媒體發布：上傳方式、貼文 URL／狀態、**網路路線（直接／香港代理與切換原因）**、警告。
8. **GitHub 交付**：倉庫、分支、`targetDir`、commit、`treeUrl`、上傳檔案與警告。
9. 限制：熱度查證日期與平台限制、授權提醒、未完成登入／上傳項目。

最後提供連結：

```markdown
[配樂與封面報告](computer:///<分支目錄>/T-009/bgmCoverReport.md)
[熱門 BGM 調研紀錄](computer:///<分支目錄>/T-009/bgmResearch.md)
[完整 BGM MP3 試聽清單](computer:///<分支目錄>/T-009/bgmPreviewManifest.json)
[配樂總綱](computer:///<分支目錄>/T-009/bgmScoreBible.md)
[封面](computer:///<分支目錄>/T-009/covers/cover_viral_9x16.jpg)
[封面總覽](computer:///<分支目錄>/T-009/covers/coverSheet.jpg)
[配樂推薦 JSON](computer:///<分支目錄>/T-009/bgmRecommendations.json)
[混音計畫](computer:///<分支目錄>/T-009/bgmMixPlan.json)
[發布包](computer:///<publishDir>/publishManifest.json)
```

### 步驟 8：Projects 同步（必做）

```powershell
# cwd = D:\Los-TELA-WebUI-Windows
node skills\T-telaPipeline\scripts\projectsSync.mjs sync --path "<productSlug>/<videoSlug>/T-009" --message "T-009：<productSlug>/<videoSlug> 配樂、封面與後期"
```

- 回傳 `ok:true` 且 `pushed:true` 才在報告與回覆寫同步成功（附 `commit`／`commitUrl`）；未同步如實報告，不得當完成。
- 單檔 >100MB 先壓縮或用 Git LFS；唔可以無聲跳過。同步完成後本機 Projects 與 GitHub `origin/main` 一致。

### 步驟 9：最終預覽交付（2027-01-01 新流程；一次過發超分帶鏡號副本＋帶 BGM 帶鏡號副本＋封面＋報告；發完即停）

- **⚠ 2027-01-01 用戶新流程（v2.9.1）**：
  1. **最終預覽交付（一次過發）**：同一個 `<RichMediaCard>` 放兩支帶鏡號副本——超分 `T-007\delivery\master_upscale_labeled.mp4` ＋ 帶 BGM 成片 `T-009\final_master_labeled.mp4`；`present_files` 發 `T-008\gate\upscale\gateReport.md`、代表 `auditReport.html`、`T-009\bgmCoverReport.md`、`coverSheet.jpg`／主封面、`caption.md`／`hashtags.json`；正文貼繁簡文案＋Hashtag＋交付摘要（格式照「外星人 60s v2」：`**繁體版**`／`**簡體版**` 各一個 ```text 代碼塊：標題、空行、正文全文、空行、5 個 `#` Hashtag，唔用欄位標籤）；跑 `gate.mjs deliver --folder "<branch>" --stage upscale --url "<超分副本 URL>" --reports "<T-008\gate\upscale\gateReport.md|auditReport.html>"` ＋ `gate.mjs deliver --folder "<branch>" --stage final --url "<帶 BGM 副本 URL>" --reports "<T-009\bgmCoverReport.md|coverSheet.jpg|主封面|caption.md|hashtags.json>"` → **立即結束回覆，等用戶回覆「通過／交付／成片」或修改意見**；未收到回覆前不得同一輪再開新任務或繼續輪詢。
  2. **用戶講「通過／交付／成片」→ 發乾淨冇鏡號母版**：`node skills\T-telaPipeline\scripts\gate.mjs accept --folder "<branch>" --note "<用戶原文>"` → `manage_environment get_current` 取當前對話 `project_directory` 同 env_id → copy `<branch>\T-009\final_master.mp4` 入去 → `<RichMediaCard>{"refs":[{"ref":"C:\\Users\\USER\\Doubao\\chats\\<日期>\\new-chat-<N>\\final_master.mp4","env_id":"<當前 env_id>"}]}</RichMediaCard>`。**唔可以用 `aka.doubaocdn.com` URL ref — 豆包移動端只會渲染成普通連結，用戶下載唔到 MP4**。用戶講「發成片」＝無鏡號乾淨母版 `final_master.mp4`，唔要 `final_master_labeled.mp4`。
  3. **二采／超分唔再逐階段發用戶**：二采／超分＝自動關卡（全鏡 T-008 PASS＋重拼母版即自動接落去），唔使 `deliver --stage second`、唔使等「通過」；超分副本只留到最終預覽一次過發。
- 用戶回覆修改 → 改後重新合成、重新發送（重新生成帶鏡號副本）、重新 `gate.mjs deliver`（母版 SHA-256 一變，舊交付與帶鏡號副本自動作廢，`gate.mjs status` 會顯示「舊交付已失效」）。
- 若上一個豆包會話已超時：TELA 本機隊列照跑；用戶喺對話回覆後第一件事跑 `node skills\T-telaPipeline\scripts\gate.mjs status --folder "<分支目錄>"`，由磁盤（`deliveryState.json`／`shotQueue.json`／`gateApprovals.json`）接續，唔靠聊天記憶。
- 帶鏡號副本用途（新流程）：Step 1Z／Gate 1 → `T-007\delivery\master_first_labeled.mp4`；最終預覽 → `master_upscale_labeled.mp4` ＋ `T-009\final_master_labeled.mp4`（同一個 RichMediaCard）；二采副本 `master_second_labeled.mp4` 只留檔唔發用戶。乾淨母版 `master_*.mp4`／`final_master.mp4` 只作審計／二采／超分／T-009 輸入。

## 重要原則

- **先過 BGM 0 號 Gate（2026-12-29）**：T-009 開始先掃描**所有** `R-*` 目錄（不只 `R-001`；本專案原片在 `R-002`），判定原片有無 BGM，並先問／按用戶指示選「保留原聲不加 BGM」或「另配 BGM」。原片無 BGM 且用戶未要求另配→**跳過全部 BGM 調研／合成／混音／母帶**，`final_master.mp4` 直接 `Copy-Item` 自已批准畫面母版（如 `master_upscale.mp4`），SHA-256 必須相同；報告如實量測原母版 LUFS／TP／LRA 並註明未母帶、不得宣稱 -14 LUFS。BGM 被撤回時同步清除文案／publish 的 BGM 與 attribution 並重建發布包。
- **配樂先調研 → ≥4 完整 MP3 previews →（2027-01-01 新流程：代理自己揀 B#、自己 `--stage approve`，唔停試聽 Gate）→ 總綱 → 合成（僅在決定另配 BGM 時）**：BGM 必須先上網調研熱門且符合本片的候選（≥2 條查詢、≥4 個候選，逐條記熱度證據與 `sourceUrl`；有原視頻如 `R-*\source\source.mp4`／`original.wav` 先檢視並寫 `observations`／`howUsed`），在 `bgmResearch.json` 選定每段用哪個候選與合成路線，`bgmResearch.py --stage research` exit 0。接著為每個候選準備**完整 BGM MP3**（≥4 個、長度≥影片長度且≥8 秒、內容不重複；未授權熱門曲不可下載盜版，只可用 `text_to_music`／`synthBgm` 依其風格生成原創風格候選；`licensed-audio` 只限 `licenseCleared=true` 的授權音檔），填 `candidates[].previewMp3` 後跑 `--stage previews` exit 0。**2027-01-01 新流程：唔使 `present_files` 發全部 ≥4 個 MP3 畀用戶、唔使停等回覆**——代理自己揀最貼合 B#（記低理由寫入報告），跑 `bgmResearch.py --stage approve --choice <ID> --userReply "<代理決定（2027-01-01 新流程：用戶要求超分後全自動，唔停試聽）>"` exit 0（`status=approved`、`userApproval.approved=true`，且 decisions 必須改成所選候選），才可跑 `bgmCompose.py`（強制驗證，無跳過旗標），再依序出 Bible＋Cue、合成、混音；不可跳過調研，previews 照跑。
- **先選 B，後查版權；有版權先搜素材庫同類風格，仍然唔合適才 AI 生成（2027-01-01 新流程：全程由代理自己揀，唔停等用戶）**：熱門 BGM 調研 PASS 後**先不理版權、先不搜素材庫**——做 `previews` 後由代理自己揀定 B#（唔使發 MP3 畀用戶、唔使停等），跑 `bgmLibrary.py --stage selected-status --choice B#`：exit 0（`licenseCleared=true`）直接 approve → 合成；exit 3（`needsFallback`：所選 B 有版權／未確認授權）才啟動同風格替換——只針對所選 B# 用 `bgmLibrary.py --stage prepare --candidate B# --force → search --candidate B# → merge（手動填 B# × 6 庫）→ download --candidate B# → verify --candidate B#`，在 10 個免費商用／CC 素材庫先找同曲（exact），冇同曲就下載相似風格（similar）完整 MP3 為 L1..Ln（每庫最多 2、所選 B 最多 6；MP3、時長 ≥ max(8 秒, 影片長度)、sha256 不重複、可商用授權；CC BY 保留 attribution；排除 NC／ND；國內庫直連、海外庫經香港代理）；**先素材庫、後 AI（不可並行）**：素材庫有結果時代理自己揀一條 L* 套用（`apply-choice --choice L#`，唔使發用戶選）；**只有素材庫完全冇可下載結果**才用 `text_to_music`／`synthBgm` 生成同風格 AI 替換 R*.mp3，代理自己揀一條 R* 套用（`apply-ai --choice B# --file <R MP3>`）；然後 `bgmResearch.py --stage previews` → `bgmResearch.py --stage approve --choice B# --userReply "<代理決定（2027-01-01 新流程：用戶要求超分後全自動，唔停試聽）>"` → `bgmCompose.py`（licensed-audio）。**唔需要等用戶選定替換**；所選理由、L*/R* 授權與 attribution 照寫入 `bgmCoverReport.md`。
- **原創與授權優先**：依調研 `composeRoute`——`text_to_music`／`synthBgm.py` 依選定風格與 BPM 重新編排（未授權熱門曲只作風格／節奏參考，不直接混入）；`licensed-audio` 只在 `licenseCleared=true` 時用 `bgmAcquire.py` 取得授權音檔並寫 provenance；素材網下載必留授權紀錄。
- **BGM 由代理自己決定（2027-01-01 用戶定）**：用戶明講「B 用不了／你直接在素材庫找／BGM 可以全部用 AI 生成／你自己決定幾時有 BGM／要卡點 BGM 配合劇情」時，代理即刻自己拍板（L* 素材庫或 R* AI 都可，`apply-choice`／`apply-ai` 自己揀），唔使再等用戶揀；並用「聲音優化技能」`sound-optimizer` 做配樂 Spotting：cue in／cue out／no-music zone／hit points（對齊真實鏡頭 frame 邊界，每 15 秒 2–4 個重音）／淡入淡出秒數／D1–D2 對白避讓，唔好全片鋪滿；AI 提示詞寫 BPM 同每 cue 秒數以便卡點；混音用 `bgmMixPlan.json` 自訂 segments 的 `start／end／volumePercent／fadeInSec／fadeOutSec` 做 no-music zone 同逐 cue 音量；用素材庫 L* 要保留 CC BY attribution。`selected-status --choice` 一次只收一個 B#，多個 B 要逐個跑。
- **不捏造熱度**：查不到榜單就標 `heatVerified: false`；不編造歌曲、排名或播放量。
- **BGM 混音一律用 ffmpeg**：`prepareBgmMix.py` → `mixBgm.py`；BGM 檔必須落地並確認授權；影片 `-c:v copy` 不重編碼；混音後試聽對白平衡。
- **響度母帶用 loudnorm（條件式）**：有混 BGM／配音／音效或用戶要求時，交片前用 `masterAudio.py` 校正到 -14 LUFS／-1 dBTP／LRA 11，並核對 `masterAudioResult.json` 的 `after`；不得未經量測就宣稱達標。用戶要求「直接用超分母版作最終成片」時不得私自重做母帶，原樣複製並如實量測、報告註明未母帶。
- **聲音四層不漏**：對白、音效、環境音、配樂分層交付；配音固定用四維提示詞（場景／人物狀態／發聲方式／台詞）。
- **封面先讀劇本**：預設 `faceoff` 對立痛點大字報——男女主左右對峙像吵架、中央兩行痛點巨字、頂部小字品類、底部品牌不變；不要徽章「必看」、不要專業名詞賣點；必須繁／簡兩版（`--variants zh-Hant,zh-Hans`）。AI 只生成無字背景（`--background`），**生成後必須逐項對照角色參考：眼鏡有無、髮型、鬍鬚、服裝、配件、產品無重複／多餘道具**；9:16 與 16:9 各用專用背景，不可裁切直版；分批出圖要合併 manifest 重建 `coverSheet.jpg`。標題字級／短邊 ≥ 8%、安全區、200px 縮圖可讀為交付門檻。
- **封面只蒸餾版式，不固化文案**：`references/faceoffLayout.md`——faceoff 只固定排版／佈局（左右對峙構圖、頂部小字品類 2–5 字、中央上行白字 4–6 字＋下行亮黃 7–10 字、底部品牌、字級公式 21.5%／11.0% 短邊、描邊、垂直 anchor、安全區、`thumbReadable` 全 true）；**四段文字每次按本片 T-002／T-003 重新提煉**，不得照抄舊案例字句；視覺校準圖在 `references/examples/faceoffLayoutRef/`（只作比例對照）。
- **封面通用方法**：先分流意圖（新建／改版／局改／適配）→ 按平台版位定比例與安全區 → 先定主圖一句話再定標題（4–14 字、語義斷行、逐字保留指定原文、不虛構數字背書）→ 依情緒與品牌選風格（無指向優先六種年輕化風格，不固定黃色）→ 用 adaptive-composite（headline-first／proof-first／bridge-hybrid）＋層疊動作（person-over-type 5–12%／type-over-object／split-layer）→ Prompt 9 維逐張寫全 → 零錯字文字走 controlled-typeset（PIL 壓字）→ QA Gate 逐項核對；非 P0 語言或 RTL 標 `manual-review`。
- **文案與 Hashtag 鐵則（先調研，後決定；完成後文字貼對話）**：先用 WebSearch／`general_search`／平台搜尋查熱門文案與對應 Hashtag 候選（文案 ≥3 條、Hashtag ≥6 個，逐條記 `sourceUrl`／`sourceTitle`／`evidence`／`checkedAt`／`whyRelevant`，不得捏造），在 `copyResearch.json` 的 `selection` 選 1–3 條文案模式＋3 個 trending Hashtag 並寫 `decisionRationale`；`makeCopyHashtags.py --stage research` exit 0 才可寫稿。文案參考選定句式的結構、不逐字抄襲，只用劇本與已確認事實，不用廣告法絕對化用語。Hashtag 上限 5 個，必須剛好 5 個＝3 個蹭熱度（從已選候選、符合本片）＋2 個自建（品牌／店鋪／產品，品牌名不轉繁簡）；`makeCopyHashtags.py --stage finalize` exit 0 且 `qa.allOk=true`、`qa.researchOk=true`，再用 **`skills\S-socialPublish\scripts\preparePublish.py --title ... --description ... --tags "..."`** 生成發布包（沒有 `--copyBrief`）；成片／BGM／封面改版後重新產生發布包並清掉舊 BGM attribution。**所有 T-009 完成後，回覆正文必須直接貼出文案＋Hashtag 清單，格式照外星人 60s v2 對話：`**繁體版**`（```text 標題→空行→正文→空行→5 個 Hashtag）＋`**簡體版**`（同樣 ```text）；唔用欄位標籤、不可只發附件／連結或只寫摘要；修改後重交付亦要重貼完整新版。**
- **網路備援有界線**：只有 `requiresVpn` 平台直連失敗才走香港 SSH SOCKS5；國內平台直連；通道只監聽 `127.0.0.1`，SSH 金鑰與 token 不進報告或版本控制。
- **發布安全**：不儲存密碼／Cookie／token 到檔案或版本控制；需要登入或驗證碼時交使用者手動完成；未實際發佈不可回報成功。
- **界線清楚**：音效／環境音／對白「審計」在 T-008；T-009 負責配樂總綱與合成、混音、母帶、配音與聲音後期規格、爆款封面與社交發布。

## 交付回覆補充（2026-12-25 用戶定）

- **同一對話 2 小時內完成**係主路徑：**2027-01-01 新流程**——二采／超分／T-009 全程自動（唔停），最後做一次「最終預覽交付」：同一個回覆發「兩支帶鏡號副本（超分＋帶 BGM）（同一個 <RichMediaCard>）＋封面＋報告（present_files）＋正文文案＋Hashtag＋交付摘要」→ `deliver --stage upscale` ＋ `deliver --stage final` → 發完即停，等用戶喺同一對話回覆「通過／交付／成片」（之後 `gate.mjs accept` → 發乾淨冇鏡號 `final_master.mp4`）或修改意見。
- **本地定時任務只係超過 2 小時／對話時限時嘅延長機制**：佢接手盯 TELA 隊列，**延長監控完成嘅回覆要同「時限內完成」嘅正常回覆一模一樣**（母版＋報告＋交付摘要＋gate.mjs deliver，講清楚發生咩事、等用戶回覆咩），唔可以只報「已完成」或只貼路徑。報告檔缺失只會警告（eportsMissing），唔硬性卡死檔名。


---

## 2026-12-26 用戶鐵律｜角色參考人像只採「臉型＋五官」，其餘全部保留（G／R／T 全技能適用）

用戶提供任何角色參考人像時：

- **只可採用參考人物嘅臉型同五官**（臉型／眉／眼／鼻／唇）；**原有髮型、髮色、髮長、服飾、頭飾、八字鬍／長鬚、疤痕、痣、紋身、年齡感、體型、姿態、道具、背景、構圖全部保留**。
- 不得因參考人像而剪短髮、改髮型、剃鬚、去疤、換服裝或重造整套造型；除非用戶另外明確指定要改某項。
- 有原角色圖時用「原角色圖／原設定＋參考人像」雙層參考；提示詞明寫「只採參考圖臉型與五官；保留原髮型／服飾／鬚髮／疤痕等」，負面列「短髮、無鬚、剃鬚、改髮型、改服飾」；各階段對應 JSON 寫 referenceScope:"face_shape_and_features_only"、editScope 寫清只改臉型五官其餘原樣保留；characterLock 保留原鬚髮、疤痕、髮型、年齡感等錨點。
- 本規則適用於 G、R、T 全系列及所有技能：角色形象圖／劇照、角色設定圖、四視圖、TELA 角色參考、優化提示詞、資產檢查均不得違反。
