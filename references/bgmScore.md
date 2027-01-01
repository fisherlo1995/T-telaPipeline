# T-009 配樂總綱與 Cue 提示詞（電影級配樂蒸餾）

> **2027-01-01 新流程覆寫**：T-009 由超分全 PASS 自動觸發、全程唔停；`bgmResearch.py --stage previews` 後由代理自己揀 B# 並 `--stage approve --choice <B#> --userReply "<代理決定（2027-01-01 新流程：用戶要求超分後全自動，唔停試聽）>"`（needsFallback 自己揀 L*／R*），唔使發 MP3 畀用戶、唔使等用戶回覆；下文凡「發全部 MP3 給用戶試聽／用戶明確回覆選定」字句一律唔用（`status=approved`＋`userApproval.approved=true` 校驗照舊）。

> **僅在 BGM 0 號決策 Gate 決定「另配 BGM」時使用（2026-12-29）**：若步驟 0 判定保留原聲不加 BGM（原片無 BGM 且用戶未要求另配），跳過本文件與 `bgmCompose.py`／合成／混音／母帶，直接以已批准畫面超分母版為 `final_master.mp4`。

> 蒸餾自 `参考SKILLS/電影級配樂.md`（20 年經驗配樂工程／AI 音樂提示詞架構師）與 `参考SKILLS/电影配乐与声音设计工具/`（film-scoring-workflow／music-control-vocabulary／sound-design-and-mix／ai-music-prompting）。
> 本文件是 T-009 **配樂總綱與 Cue 提示詞**的規則來源：**前置 Gate＝完成 `bgmResearch.py --stage research` → 為 ≥4 個候選準備完整 BGM MP3 並跑 `--stage previews` → 用 `present_files` 把全部 MP3 發給用戶試聽 → 用戶明確回覆選定後跑 `--stage approve`（`status=approved`＋`userApproval.approved=true`）；`bgmCompose.py` 會強制驗證以上全部，未經用戶批准不得產生配樂，把選定候選的 `targetBpm`／`promptStyleEn`／`styleBrief` 注入對應 Cue**，先定《全片配樂總綱 Global Score Bible》，再逐 Cue 產出可直接生成／合成的提示詞，最後依調研 `composeRoute` 由 AI 音樂工具或本機 `synthBgm.py` 出曲（`bgmResearch.md`）。

## 1. 輸入模態與時間軸（防幻覺鐵則）

| 模態 | 時間軸規則 |
| --- | --- |
| 模式 A：純影片（T-007／T-008 已有真實時間碼） | 以 `bgmBrief.json`／`T-008\auditManifest.json` 的鏡頭 `startTime`／`endTime` 為唯一基準，精確到 0.001 秒；不編造畫面、台詞、音效。 |
| 模式 B：只有劇本／分鏡 | 標注「估算時間碼」；對白按 3.8–4.2 字/秒（快節奏豎屏 4.5–5.2 字/秒），特寫／反應鏡 1.5–3 秒、中景動作 3–5 秒、全景／轉場 3–6 秒。 |
| 模式 C：影片＋劇本 | 影片時間碼為準；劇本只用來設計動機與潛台詞；畫面與劇本有出入以畫面為準並標差異。 |
| 信息缺失 | 不反問卡流程：自動推斷體裁與音色，在報告開頭声明「自動定調假設」，直接交付第一版。 |

T-009 的 Cue 邊界一律取自 `bgmBrief.json` 的 `segments`（每段有鏡號、起止秒數、對白有無、情緒、建議 BPM／樂器）；`bgmCompose.py` 會再依 T-008 對白資料判定 D 級。

## 2. 影視形態自適應配樂矩陣

| 體裁 | 配樂策略 |
| --- | --- |
| 豎屏短劇／爽劇／反轉劇 | 前 3 秒建立情緒鉤子（Hook）；高密節奏推進；打臉、揭秘、反轉、巴掌／摔杯等爆點前 **0.5–1.5 秒驟停留白（Abrupt Silence / Sub Drop）**，隨後接衝擊音（Impact / Stinger）與情緒翻盤主旋律。 |
| 院線電影／網劇／微電影 | 長線情緒呼吸與克制留白；核心人物／衝突綁定可復用主導動機（Leitmotif），隨劇情做配器加減與調性變奏。 |
| 動畫短片／治癒系／心理向 | 音色顆粒感、溫暖空間感、微動態（毛氈鋼琴 Felt Piano、撥弦 Pizzicato、木管、溫暖大提琴），與動作節拍及輕擬音融合。 |
| 國風／水墨／歷史漫劇 | 五聲音階或民族調式；古琴、洞簫、琵琶、二胡、竹笛、中國大鼓取 2–3 件主奏，與現代弦樂鋪底克制融合，保留東方留白；禁止堆砌廉價電子民樂。 |
| 懸疑／驚悚／末日 | 低頻持續音（Low Drone）、心跳／秒錶脈衝（Subtle Pulse）、不協和弦樂張力＋環境聲；避免旋律過滿。 |
| 商業片／宣傳片／口播混剪 | 清晰穩定節拍網格（方便剪輯踩點），人聲中頻區通透乾淨，轉場設計上行鋪墊（Riser / Swell）。 |

## 3. 全片配樂總綱（Global Score Bible）— 先鎖死再寫 Cue

後續所有 Cue 必須繼承總綱，嚴禁中途「換劇組」：

1. **統一音色宇宙（Sonic Palette）**：全片核心樂器組限定 3–5 件標誌性音色（例：Felt Piano + Warm Solo Cello + Soft String Pad + Subtle Analog Sub）；打擊樂／銅管可按情緒增減，但不得跳出體系。
2. **統一調性家族（Key Family）**：鎖定主調（如 D Minor），變奏只在關係大小調（F Major）、屬調（A Minor）或同主音大小調（D Major）內流轉。
3. **統一錄音空間（Shared Acoustic Space）**：全片固定一種聲場混響描述（例：`intimate dry studio warmth` 或 `lush cinematic concert hall reverb`）。
4. **全局音色錨點詞（Global Sonic Anchor）**：8–15 個英文單詞的核心音色短語，**強制嵌入每一條英文提示詞**，作為跨段落一致性鎖。
5. **核心音樂動機表（Leitmotifs）**：1–3 個動機（主角動機／衝突危機動機／情感回憶動機），各自寫明主奏樂器、音區、情緒色彩。
6. **BPM 區間**：全片鎖定一個主 BPM 區間（短劇預設 80–120；微電影 60–90）。

## 4. 逐段 Cue 工程約束

### 4.1 純器樂底線（防亂唱）
除非素材明確要求帶歌詞的主題曲／插曲，所有配樂 Cue 強制純器樂；英文提示詞必含 `purely instrumental, no vocals, no singing, no lyrics, no spoken word`。確需無詞人聲吟唱時只准寫 `wordless ethereal vocalise, distant humming, no lyrics`。

### 4.2 對白避讓分級（防音樂蓋台詞）

| 級別 | 情境 | 編曲與動態 |
| --- | --- | --- |
| **D0** | 無對白／純視覺動作 | 全頻段飽滿編曲，主旋律可推前景。 |
| **D1** | 間歇對白／正常對話 | 中低動態（p–mp），留白樂句（Sparse Phrasing），避開對白起句瞬間。 |
| **D2** | 密集對白／爭吵／獨白旁白 | 中頻讓位（Mid-range Ducking）：禁用 300Hz–3kHz 搶戲主奏（高亢薩克斯、密集鋼琴琶音、尖銳電吉他、高頻尖嘯合成器），改低頻持續音鋪底＋極簡高頻點綴，動態鎖 pp–p。 |

### 4.3 留白與靜音定調（No-Music Spotting）
主動標出最適合撤掉音樂的區間（極致尷尬沉默、反轉前 1 秒窒息停頓、真實感耳光／摔門／痛哭），標記 `[NO MUSIC / 建議靜音留白]` 並寫戲劇作用；禁止整片從頭鋪到尾。

### 4.4 時間演進與卡點（Dynamic Arc & Hit Points）
- 每段 > 15 秒的 Cue，提示詞必須按時間軸寫清動態起伏（例：`0-8s sparse pulsing intro -> 8-20s gradual string swell building tension -> 20-25s dramatic climax hit -> 25-30s lingering resonant fade-out`）。
- 標明淡入／淡出秒數（`Fade In 1.5s` / `Hard Cut at 00:42`）與對白下衰減（`-18dB to -22dB under dialogue`）。
- 卡點只放在：首次揭示、決定性接觸、反轉、視覺變形、切標題、情緒認領、喜劇標點；不要每個剪輯點都同步。
- 每個 Cue 寫清 `start state → musical question → development → turn → consequence → exit`；出口可：對白前收束／硬切靜音／長音橋接／未解決和聲／回到源聲／把節奏交給下一場。

### 4.5 聲音設計與混音層級（Audiovisual）
聲音層（由高到低）：L1 對白／旁白／呼吸 > L2 動作音效（擬音／硬效果） > L3 環境聲、房間底噪 > L4 配樂；再加「設計效果／主觀聲」與「靜默」。
- 每個節拍只選**一個主要聽覺焦點**（對白／動作／音樂動機／環境威脅／主觀效果），其餘降為次要並讓出頻段。
- 動作撞擊不是一个通用 boom：`準備 → 瞬態 → 本體共振 → 碎片／環境回應 → 反應 → 尾音`，依材質、大小、距離、後果變化。
- 聲畫關係：同步／提前／延遲／橋接／矛盾／遮蔽／揭示（環境聲抽空露出小聲）／替代（撞擊換成靜默）／動機化。
- 靜默可製造期待、暴露主觀、孤立對白、放大撞擊、標記震驚；需要時用房間底噪而非絕對數碼靜音。

### 4.6 情緒→聲學控制（不可只寫形容詞）
- 緊張 → unstable pulse, narrow repeated cell, low pedal, rising register, compressed harmony, restrained dynamics before rupture.
- 悲傷 → 先選類型（麻木／親密／懊悔／儀式／崩潰），再定 tempo、輪廓、和聲、音區、空間。
- 高級 → 克制動機數量、刻意留白、受控編制密度、統一音色族、乾淨瞬態層級、不堆 trailer cliché。
- 速度感 → subdivision、syncopation、ostinato、加速錯覺、bass 咬字、瞬態設計、與長音對比。
- 未來感 → 合成方法、調變、頻譜質感、機器節奏邏輯、聲學／電子關係。
- 治癒 → felt piano、pizzicato、木管、溫暖大提琴、micro-dynamics、毛氈感顆粒。

## 5. 版權安全與多引擎提示詞格式

### 5.1 絕對去版權化
英文提示詞嚴禁真實作曲家、歌手、樂隊、電影、遊戲、廠牌名（Hans Zimmer、Joe Hisaishi、Interstellar、Disney、Taylor Swift…），全部轉譯為純聲學、配器、和聲、節奏與混音術語。常用轉譯：
- 史詩壓迫 → `hybrid orchestral, deep sub-bass brass swells, pulsing analog synth ostinato, ticking rhythmic strings, massive hall reverb, slow monumental crescendo`
- 溫暖治癒 → `intimate felt piano, soaring warm lyrical strings, delicate woodwind countermelody, nostalgic major-seventh harmony, airy acoustic concert hall`
- 東方留白 → `traditional Chinese guzheng and bamboo xiao flute, sparse pentatonic phrasing, subtle silk-string erhu sustain, airy negative space, natural wooden room reverb`
- 短劇反轉打臉 → `tense rhythmic string staccato building fast, sudden dramatic silence drop, heavy cinematic sub-bass impact hit, triumphant bold brass and driving percussion`
- 懸疑窒息 → `dark minimalist thriller score, ominous low cello drone, muffled heartbeat sub-pulse, dissonant bowed metallic textures, cold claustrophobic room tone`
- 助眠療癒 → `cozy lo-fi ambient cinematic pad, ultra-soft muted felt piano, warm analog tape hiss, gentle slow-moving harmonic swells, deeply soothing nocturnal atmosphere`

### 5.2 格式 A｜通用高精度引擎（Lyria / ElevenLabs Music / Udio / Mureka / Stable Audio / seed-music text_to_music）
完整英文自然語言，固定結構：
`[Global Sonic Anchor] + [Genre & Mood] + [Key & Exact BPM] + [Instrumentation & Frequency Role] + [Time-Stamped Dynamic Evolution] + [Mix & Spatial Acoustics] + [Strict Negative Constraints]`

### 5.3 格式 B｜Suno 結構化（v4/v5 標籤引擎）
- **Style Box ≤ 195 英文字符**（超過 200 會被截斷尾部限制詞）；精煉含風格、核心配器、BPM、調性、情緒與 `instrumental, no vocals`。
- **Structure Box**（開啟 Instrumental）：只寫純結構標籤，如 `[Intro: sparse felt piano] [Build: rising cello sustain] [Climax: full strings hit] [Outro: fading resonance]`，禁止寫可被誤唱的散文句。

### 5.4 格式 C｜直出音頻（T-009 合成 BGM）
- **首選 AI 音樂工具**：走 `seed-music-doubao` 路由 → `text_to_music`（`prompt` = 格式 A 完整英文提示詞；`duration` = Cue 實際秒數整數，1–360；`lyrics` 不傳）。回傳 m4a URL → 以 `bgmAcquire.py` 下載到 `<T-009>\bgm\` 並記 provenance。
- **兜底本機合成**：`synthBgm.py` 依 `bgmScorePlan.json` 的 `synth` 參數程序合成 WAV（離線可用、原創可商用）。
- 兩者都以 `bgmRecommendations.synth.json`（或合併檔）綁定 `localFile`，交由 `prepareBgmMix.py` → `mixBgm.py` 混入成片。

## 6. 輸出前 8 項防 Bug 自檢閘門（靜默執行）

1. 零時間碼幻覺：純劇本模式是否全標「估算時長」、未編造畫面。
2. 零聲學矛盾：單條提示詞不得同時 calm peaceful 與 aggressive heavy drums、或 65 BPM 與 frantic chase。
3. 零版權詞：英文提示詞清零真實人名、片名、品牌名。
4. 零誤唱人聲：非歌曲 Cue 全部鎖 `purely instrumental, no vocals, no lyrics`。
5. 對白避讓：D2 段已剔除搶戲中頻主奏並壓低動態。
6. Suno 字數：Style Box ≤ 195 字符。
7. 跨段一致：每條 Cue 都嵌入同一 Global Sonic Anchor 與同家族調性。
8. 靜音留白：全片有合理無音樂留白／驟停點，非機械鋪滿。

## 7. 後期微調快捷指令（保持總綱不變，只重算被改 Cue）
- `[改淡對白區 Cue X]`：降為極簡低頻鋪底，讓出人聲頻段。
- `[強化反轉卡點 Cue X]`：節點前加 1 秒驟停／上行張力，接低頻衝擊與高動態翻盤。
- `[替換樂器 Cue X：A換B]`：同步改配器與動態層次，保持全片混響空間。
- `[延長／縮短 Cue X 至 N 秒]`：重排動態節點與尾音衰減。
- `[切換風格：XXX]`：重做總綱並刷新全部 Cue。

## 8. 短影音 5–15 秒音頻契約（廣告／帶貨常用）
```text
0-2s: room tone / source sound / motif seed（或前 3 秒 Hook）
2-5s: rhythmic engine 出現
5-8s: 樂器或音區擴張
8-11s: 打斷／假 drop／和聲轉折（爆點前 0.5-1.5s 驟停）
11-13s: impact / reveal（產品揭示）
13-15s: tail／silence／unresolved tone／logo button
```
場景需要持續壓迫、寫實、喜劇節奏或靜默時，不强套模板。

## 9. `bgmCompose.py` 對應
```powershell
py -3 skills\T-telaPipeline\scripts\bgmCompose.py --folder "<branch>" --t008Audit "<branch>\T-008" --theme "<可選主題>"
```
產出：`T-009\bgmScorePlan.json`（bible＋每 Cue 格式 A／B／Suno 結構／`synth` 參數）與 `T-009\bgmScoreBible.md`（總綱＋拉片定調表＋提示詞包）。之後 Step 2.5 依此合成（AI 或 `synthBgm.py`）。