# T-009 BGM 素材來源與獲取方式（BGM.md 蒸餾＋實查）

> **2027-01-01 新流程覆寫**：T-009 由超分全 PASS 自動觸發、全程唔停；BGM 由代理自己調研、自己揀 B#（needsFallback 自己揀素材庫 L* 或 AI R*），唔停 BGM 試聽 Gate；`bgmResearch.py --stage previews` 照跑、`--stage approve --choice <B#> --userReply "<代理決定（2027-01-01 新流程：用戶要求超分後全自動，唔停試聽）>"`；授權 provenance 照記。下文凡「發用戶選／等用戶回覆」一律唔用。

> 蒸餾自 `参考SKILLS/参考/資產/聲音/BGM.md`（免費／可商用 BGM 素材網站清單），並實查各站「素材如何取得、需要什麼權限、授權怎麼看」（查證日期 2026-12-24；站點與授權會變，下載前以條目頁為準）。
> **T-009 獲取順序：原創合成（首選）→ 授權友善素材站下載 → 熱門曲只作參考／須授權。**

> 2026-12-24 更新：免費商用／CC 音樂素材庫（10 庫，國內直連／海外經香港代理）與熱門 BGM 調研後自動搜尋同曲／相似風格替換流程，見 `bgmLibraries.md`＋`bgmLibraries.json` 與 `bgmLibrary.py`。

## 0. 三條獲取路線（先後次序）

1. **原創合成（首選，無版權風險）**
   - AI 音樂：`seed-music-doubao` → `text_to_music`（prompt＝`bgmScorePlan.json` 的格式 A，`duration`＝Cue 秒數）→ 回傳 m4a URL → `bgmAcquire.py --url <URL> --site seed-music --license "AI 原創生成（依平台條款）"`。
   - 本機程序合成：`synthBgm.py` → `<T-009>\bgm\synth_SEG-XX.wav`（原創、可商用、可任意裁切）。
2. **授權友善素材站下載**（下表）：用瀏覽器（`browser-operator`）或搜索找到條目頁 → 取得直接音訊 URL → `bgmAcquire.py --url <音訊URL> --site <站> --author <作者> --license <授權> --licenseUrl <授權頁> --pageUrl <條目頁>` 下載並寫入 `bgmProvenance.json`。
3. **熱門 BGM**：只作趨勢／聽感參考（見 `bgmResearch.md`）；商用投放須同步授權＋錄音母帶授權，或使用平台商用曲庫；不把未授權流行曲直接混入成片。

## 1. 免費／授權友善 BGM 站（BGM.md 清單＋實查）

### 1.1 國內（中文友好）

| 站點 | 網址 | 素材如何獲取 | 授權注意 |
| --- | --- | --- | --- |
| **耳聆網**（BGM.md 寫「耳铃网」） | https://www.ear0.com/ | 搜索關鍵詞 → 播放器試聽 → **註冊登入後**下載；搜索結果可勾「僅顯示可商業使用」。飛書/瀏覽器操作需登入，無公開下載 API。 | 條目多為 CC 系列（CC0／CC-BY／CC-BY-NC 等）；把滑鼠移到條目 CC 圖標看具體協議；**CC-BY-NC 不可商用**，CC-BY 需署名。 |
| **淘聲網**（BGM.md 的「传声网」實查主要指公關媒體平台「傳聲網 CommNow」，不是 BGM 站；同類可驗證替代為淘聲網） | https://www.tosound.com/ | 聚合搜索（免登陸）→ 卡片顯示來源／作者／許可 → 高級搜索排除禁止商用 → 進詳情頁下載或跳來源站下載。 | 每條標明許可（CC0／CC-BY／CC-BY-NC／Royalty-Free／Public Domain）；只取 CC0／CC-BY／明確商用免費；CC-BY 記署名。 |
| **曲多多（BgmSkill／嗨翻屋）** | https://haifanwu.com/ ；http://www.quduoduomusic.com/ ；https://www.hifiveai.com/ | 關鍵詞／AI 找相似搜索 → 在線試聽 → 免費試用版**帶音頻水印**；正式使用需購買授權（個人會員 ¥49/月起／單曲／短劇包片授權）→ 在「個人中心－已購音頻」下載無損音檔，在「授權證書」下載授權書。 | 免費區僅個人非商用；**商用必須授權**；有授權書可作合規憑證。 |

### 1.2 海外（質量高、免版稅）

| 站點 | 網址 | 素材如何獲取 | 授權注意 |
| --- | --- | --- | --- |
| **YouTube Audio Library** | YouTube Studio → 左側「音頻庫」https://studio.youtube.com/ | **需登入 Google／YouTube Studio** → Music 分頁 → 按標題／藝人／類型／情緒／時長／「不需署名」篩選 → 試聽 → 條目右側下載 MP3（懸停日期出現下載）。無公開下載 API（網頁登入態操作）。 | 官方稱可用於營利影片；勾「不需署名」可免 credit；CC-BY 曲目須按提供格式在簡介署名；不可把原始音檔單獨再分發。 |
| **Pixabay Music** | https://pixabay.com/zh/music/ | 免註冊 → 搜索／按情緒、類型、節奏、主題篩選 → 試聽 → 條目頁點 Download 取得 MP3（部分曲目提供多版本）。Pixabay 官方 API 主要覆蓋圖片／影片，**音樂無公開下載 API** → 用網頁條目頁或瀏覽器自動化下載。 | Pixabay Content License：個人及商用免費、**無需署名**；不可把音檔原樣單獨轉售／再分發；每條仍看條目授權。 |
| **Mixkit Music** | https://mixkit.co/free-stock-music/ | 免註冊 → 按類型（Ambient／Cinematic／Lo-fi…）／情緒瀏覽 → 條目頁／列表播放試聽 → Download 直接取得 MP3（預覽與下載常為同一檔）。 | Mixkit Stock Music Free License：可用於 YouTube／播客／社交影片／線上廣告，**免署名**；**不適用**於遊戲、CD/DVD、電視或電台廣播；不可 remix 後宣稱原創或登記版權管理。 |
| **Freesound**（BGM.md 寫「Free Sound」） | https://freesound.org/ | 搜索聲音 → 條目頁可下載自動生成的 **mp3/ogg 預覽檔**（免登入）；原始高品質檔需登入＋OAuth2。有 **APIv2**：申請 API key 後 `GET https://freesound.org/apiv2/search/text/?query=...&token=<KEY>` 搜元數據（含 `previews` URLs／`license`）；原檔下載用 OAuth2 token。 | 每條是 CC0／CC-BY／CC-BY-NC；**只取 CC0 或 CC-BY**（CC-BY 依格式署名），避開 NC；篩選授權可在查詢加 `filter=license:"Creative Commons 0"`。 |
| **Pexels Music**（Pexels 素材庫） | https://www.pexels.com/ | 在 Pexels 站內音樂／音效分類搜索 → 條目頁預覽 → Download；與 Pexels 影片同一站點、同一套免費授權。 | Pexels License：免費可商用、免署名；不可原樣轉售／暗示作者背書；人像／商標另計。 |
| **Freesongs**（BGM.md 原列） | 未能穩定驗證的獨立站點 | BGM.md 稱其「音效為主、BGM 為輔」；實查無可驗證官網 → **不作為主要來源**。可驗證的音效替代：Freesound、耳聆網、淘聲網、Mixkit Sound Effects、OpenGameArt。 | 以替代站條目授權為準。 |

### 1.3 可補充的授權友善站（實查可用，作替代）
- **OpenTracks（舊 DOVA-SYNDROME）** https://opentracks.com/ ：日文免費 BGM 站，個人／商用免費，YouTube 版權由站方管理。
- **Free Music Archive** https://freemusicarchive.org/ ：逐曲看 CC 授權，只取 CC0／CC-BY。
- **Incompetech／Bensound**：免費版需按要求署名；商用可買授權。
- **Uppbeat**：免費註冊每月數次下載，需貼 Uppbeat credit。

## 2. 授權判斷決策樹（下載前必跑）

```text
素材會用在商業廣告／帶貨／品牌片？
├─ 是 → 只接受：原創合成（seed-music／synthBgm）／CC0／Pixabay License／Mixkit Free License（僅線上）/ 曲多多已購授權 / 其他明確商用授權
│        ├─ CC-BY → 記下署名文字，寫進影片簡介與 bgmProvenance.json
│        └─ CC-BY-NC / 授權不明 / 熱門流行曲 → 不可直接混入；只作參考或換授權友善替代
└─ 否（個人練習）→ 仍優先 CC0／CC-BY，標 heatVerified:false 與來源
```

- 每條素材必存：`title`、`author`、`site`、`pageUrl`、`sourceUrl`（實際下載音訊 URL）、`license`、`licenseUrl`、`downloadDate`、`sha256`、`durationSec`。`bgmAcquire.py` 會寫入 `<T-009>\bgmProvenance.json`。
- 下載頁／授權頁截圖或文字存到 `<T-009>\bgm\licenses\<name>.txt`（可選但建議）。
- 不把「可下載」當「可轉載」；不把單曲授權推及全站；素材下架或條款變更時以當日存檔為憑。

## 3. 在 T-009 管線中的實際操作

```powershell
# (A) 下載一條已確認授權的音訊（也支援本機檔 --file）
py -3 skills\T-telaPipeline\scripts\bgmAcquire.py `
  --url "https://cdn.pixabay.com/audio/....mp3" `
  --outDir "<branch>\T-009\bgm" `
  --title "Warm Morning Piano" --author "作者名" --site "Pixabay Music" `
  --license "Pixabay Content License（可商用、免署名）" `
  --licenseUrl "https://pixabay.com/service/license-summary/" `
  --pageUrl "https://pixabay.com/music/..." `
  --forSegment SEG-02

# (B) 下載 AI 音樂工具回傳的 URL
py -3 skills\T-telaPipeline\scripts\bgmAcquire.py --url "<m4a URL>" --site "seed-music" --license "AI 原創生成" --forSegment SEG-01

# 之後把回傳的 localFile 填進 bgmRecommendations.json，或直接用 --bgm "SEG-01=<localFile>" 跑 prepareBgmMix.py
```

- 瀏覽器取得素材（需登入的耳聆網／YouTube Audio Library／Pixabay 網頁）用 `browser-operator` 技能操作；登入／驗證碼交使用者手動完成，不索取密碼。
- 網絡被阻斷時如實記錄「未取得」，改用原創合成兜底，不捏造 `localFile`。