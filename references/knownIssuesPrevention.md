# 已知退回問題前置避坑總表（r44，2026-12-27）

> 來源：`douyin-7720481542534991138`（酷飛鯊 9:16 充電器短片，21 鏡）T-007／T-008 反覆退回 + 用戶歷次指出問題 + `R-005/optimizationLog.md` F01–F27 + r42／r43 全鏡真人感審計。
> 用法：**這不是事後審計清單，是上游生成前必須內化的規則**。分鏡（R-004／G-002／V-003）先填 §5「前置避坑表」；提示詞（R-005／G-004／V-005）逐鏡照 §2 模板寫鎖；T 入口預檢（T-005／T-007 Step 0.5）按 §4 機檢；T-008 按 §1 逐項驗收，舊賬不能當新 take 的 PASS。
> 同文鏡像：`T-telaPipeline/references/knownIssuesPrevention.md`、`R-remakeWorkflow/references/knownIssuesPrevention.md`、`G-剧情带货15秒技能/references/knownIssuesPrevention.md`、`videoSkills/v3-storyboard/references/knownIssuesPrevention.md`、`videoSkills/v5-videoPrompts/references/knownIssuesPrevention.md`。

---

## 0. 一句話根因

**大部分 T-008 退回，不是模型不會，而是上游寫了會召喚錯誤畫面的詞、沒鎖狀態、沒給幀級時序、或把「待會才發生的事」寫成「正在發生」。**
- 寫 `radial fan / radially outward / star / rays / petals / bright core` → 模型畫星芒、花瓣、亮核（不是積雲粉爆）。
- 寫 `explosion` 但沒鎖純色、單人一色、吞沒到鞋底、時序 → 模型畫火焰／灰煙／多彩混染／讲話中就爆／留半截身體。
- 只寫 `ordinary anonymous face / crowd / passersby` → T2VA 生成蠟像、塑膠臉、複製臉（用戶主訴「路人非常假」）。
- 產品鏡只寫「插在牆上」→ 插腳外露、有縫、變第二件、展示座又多一件、端口橙紅被畫成指示燈。
- 台詞不標易混讀音／不鎖逐字 → ASR 聽成別字（「啦」→「了」、 標→不要）。
- 延續鏡只寫「粉霧還在」→ 首幀乾淨重置、角色重生、或第二發新爆。

---

## 1. 問題總表（症狀 → 根因 → 前置規則）

### A. 爆炸 VFX（最常退回）

| ID | 曾出現症狀／案例 | 根因 | 前置規則（寫進分鏡＋提示詞） |
|---|---|---|---|
| EXP-1 形狀錯 | A4 r39、A6 r39、A12 r40 出現放射星芒／花瓣／圓核爆炸；A13 r36、B7 爆炸不成形；A2、A11 靠 tail patch 救回 | prompt 殘留 `radial fan / radial streaks / shoot outward / seed core / bright core`，或只寫 `explosion` 沒給積雲描述 | 只寫「**一團實心、100% 不透光、啞光、圓潤翻滾的積雲粉霧（rounded billowing cumulus powder mass）**」；黑名單詞只放 negative，不在正面描述出現（見 §3） |
| EXP-2 起爆時序早 | A6 橙爆提前到 F53（台詞未完）；A4 F48 早於 F57；講話中起爆 | 只寫「說完再爆」沒給幀號；鏡長不足仍硬塞 | **幀級 `TIMING LOCK`**：台詞末字 F<a> → 閉口 → 靜默 0.15–0.25s（F<a+1>–F<b>）→ 指定 F<onset> 才起爆；鏡長預留台詞＋半拍＋2–3 幀吞沒，不夠就分鏡階段加長／拆鏡 |
| EXP-3 顏色錯／混色 | A4 四店員齊爆顏色對錯人；同角色出現多色；尾幀多色雲重疊混染 | 分鏡沒鎖「角色＝單一純色」表；群爆共用一團雲 | 分鏡表先寫死 `角色 → 單一純色`；每鏡重申「one solid pure <COLOR> only，無漸變、無第二色、無灰白稀釋」；多人云團分開不重疊；同角色跨鏡同色 |
| EXP-4 未完全吞沒 | A4 腿／鞋露在雲底；A11 交握雙手露雲外；B1 頭在雲上、腿在雲下；A12 手＋奶茶杯未吞；A13 起爆瞬間臉和手仍清楚；B1 尾幀還有殘人 | 只寫「爆炸／被粉霧遮住」，沒寫「頭頂到鞋底全吞」；延續鏡首幀重設乾淨 | `ERASURE LOCK`：起爆後 2–3 幀內由頭頂到鞋底全吞；此後**臉／髮／皮膚／手／腿／鞋／圍裙／躯干／剪影／半透明輪廓＝0**；粉雲落地並填滿身體周圍；尾幀只剩空地與濃雲 |
| EXP-5 延續鏡重爆或重生 | A9→A10、B1→B2 延續鏡曾乾淨首幀、角色重新站起、或再來第二爆；A10／B2 殘留 radial fan 詞 | 延續鏡寫成獨立新鏡；prompt 保留舊詞 | `CONTINUITY LOCK`：延續鏡第一幀已是上一鏡尾幀狀態（用上一鏡尾幀作 `firstFrame` 軟錨）；只准同角色同色的稀釋殘霧**滾落／沉降**；**禁止**第二發、新亮核、新色、角色重現、乾淨重置；延續鏡音軌保留 BOOM 低頻尾音與 room tone |
| EXP-6 音效／節奏 | 多目標只有一聲爆、BOOM 蓋台詞、或弱 pop | soundscape 沒逐目標寫 BOOM；爆炸與台詞重疊 | 每個目標各自在 F<onset> 一聲厚實低頻 BOOM（多人可前後錯 2 幀、不能合成一坨）；台詞與停半拍期間只有台詞＋環境底噪；`overall_soundscape` 明寫 `the blast never overlaps speech` |
| EXP-7 誤傷／多餘爆炸 | 路人、同伴、工作人員無故也被炸或倒地；或該炸的沒炸 | 分鏡沒列 `explosionTargets`；氛圍詞 `chaos, everyone blown away` | 分鏡＋提示詞寫死本鏡爆炸目標（角色／位置／數量）與顏色；其他角色保持原位、不受波及、不倒地；沒列的不得起爆 |

### B. 台詞、讀音、口型、ASR

| ID | 症狀／案例 | 根因 | 前置規則 |
|---|---|---|---|
| DIA-1 聽錯字 | A3「炸沒啦」被聽成「炸煤了／炸沒了」，r39 手動 ASR 仍得「炸煤了」；B5「說多少，就標多少」被聽成「說多少就不要多少」 | 易混讀音（zhà/zhà、lā/le、biāo/不要）沒鎖；語速偏快句尾糊 | `<d>` 逐字原文＋`SPEECH SOUND LOCK`：關鍵字附拼音＋聲調＋英文近似讀音；例 `lǎo-bǎn-zhà-méi-lā（啦 lā, first tone, NOT le/liao; 炸 zhà, NOT zǎ）`；句尾字放慢收清；負向 `mumbled ending, swallowed final syllable, wrong word, slurred speech` |
| DIA-2 ASR 漏詞／低相似 | B7 ASR sim 0.56 漏 7 字；ASR 偶回空／en | 多人長句搶話、句尾重疊、鏡長太緊、TELA ASR 空輸出未重跑 | 一鏡最多一句（交鋒拆反打）；每句留前後緩衝；`SPEECH WINDOW` 寫明首字 F<a>、末字 F<b>；多人齊聲只放**一個** `<d>` 並用集合主語，不要逐人重複 `<d>`；ASR 空／en 必手動重跑，不得以空結果判 PASS |
| DIA-3 口型不同步 | 曾因後期剪接／移位導致嘴型對不上；r36 A4 齊聲像蠟像；B7 長段雙人對白 | 角色台詞與畫面切點對不上；四人「exact synchrony」＝死板蠟像 | 說話者對焦、口型與音節起止同步；非說話者閉嘴；齊聲寫「in unison **with natural micro-offsets**（眨眼、重心、單側眉半拍差）」不寫 exact synchrony；**一律不得用 atempo／剪接／移位修台詞**，有問題回上游重抽 |
| DIA-4 說錯對象／畫外音 | 畫外音角色嘴也動；多角色台詞 speaker 混淆（B7 女問男答、A12 兩女先後） | 對話流程沒按鏡拆清楚 | 分鏡每鏡寫 `speaker`、`lineId`、`addressee`、`lipSync: speech/closed`；畫外音只拍聽者且嘴閉；每鏡單一主體（T5-G15／T-004 一鏡一主體） |

### C. 真人感（用戶主訴：T2VA 路人「非常假」）

| ID | 症狀／案例 | 根因 | 前置規則（從提示詞第一步就寫，不留到事後） |
|---|---|---|---|
| REAL-1 路人蠟像／塑膠臉 | r42 六個 T2VA 鏡（A2、A9、A11、A12、A13、B1）背景人只有年齡／髮型／衣著標籤；A4 四店員齊聲蠟像感；A5 炸後主角乾淨如新 | 以為「anonymous face」就夠；漏皮膚微結構、眼神光、髮絲、布料、微動作；T2VA refs=0 完全靠文字 | **每個有人類的鏡（含路人／背景／群演）** 必加 `LIVE-ACTION REALISM LOCK`＋逐鏡 `REALISM (CODE)`；逐人寫：不對稱真臉／骨相、分區膚質與局部毛孔（對焦區）、T 區油光或汗、單一眼神光（依主光方向）、鞏膜不完全純白＋濕潤水線＋虹膜放射紋、髮束＋胎毛＋碎髮、衣料織紋與重力褶皺、指節與五指；背景人看具體畫外物不看鏡頭、自然步態重心、光學散景＋運動模糊；**不得複製主角或其他路人的臉**；空泛 `ordinary anonymous face` 必須再補 3 項以上具體特徵 |
| REAL-2 只有「真人感／8K／超寫實」空詞 | 早期提示詞常見 | 空泛詞不產生材質 | 禁 `真人感、電影級、超寫實、8K、完美五官、無瑕肌、冷白皮`；改成可拍物理：焦段、光圈、快門、ISO、主光位與色溫、局部毛孔、汗光、眼神光形狀、布紋、接觸陰影；高光滾降、暗部自然噪點、背景景深衰減 |
| REAL-3 有參考圖就換設計 | 角色參考只准取臉型五官 | 把參考圖整套髮型／服裝／年齡帶走 | 有 `Cxx_FACE`／`Cxx` 時：只採臉型與五官；髮型、髮色、年齡、體型、服飾款式與主色照角色設定保留；禁止美顏、換裝、年輕化；參考圖職責寫清（全身造型 vs 正面臉錨） |
| REAL-4 非人／無人類誤套 | B2 只有粉雲、咖啡桌、傘、綠植，無人類 | 把皮膚／眼神光規則硬套到無人類鏡 | **先做實體識別**：無人類鏡（B2）不寫人類皮膚／眼神／微表情規則；非人角色（外星人、異形、機甲、動物、機械）按自身材質結構審，不寫人類毛孔五指；混合場景逐類分開寫 |
| REAL-5 情緒寫成抽象詞 | 「悲傷／緊張／憤怒／震驚」 | 抽象詞生成不出可拍微動作 | 全拆成可見身體：眉／眼瞼／嘴角／吞嚥／呼吸／肩頸／手指／重心；「眼先動、半拍後嘴角跟上」；有前因後果；無台詞鏡寫呼吸、眨眼、視線、重心微移 |
| REAL-6 對鏡視線被改掉 | 原本 scripted 說話者看鏡頭者被誤改 | 為寫實把所有視線改成避鏡頭 | 背景／路人／聽者看說話者或具體畫外物；**原本就設定對鏡頭說話的角色保留對鏡頭視線**；畫面應有鏡頭位置關係，不是全員擺拍看鏡 |
| REAL-7 路人穿主角服裝或被複製 | 曾出現背景人套主角參考臉、白圍裙路人像複製人 | 背景描述太省、負面缺漏 | 每個路人獨立文字描述（年齡＋骨相＋髮型＋衣著＋配件＋位置），與主角服裝明確區分；含路人鏡 `refs` 不得放主角／配角參考圖（純 T2VA 路人鏡 `refs=[]` 除非是 scripted 主角鏡）；negative 固含 `background extras cloned from reference, duplicated faces, cloned people, repeated identical faces, lead face on any extra`；多人不要穿同款制服複製 |

### D. 產品、插牆、道具、連續性

| ID | 症狀／案例 | 根因 | 前置規則 |
|---|---|---|---|
| PROD-1 插腳外露／有縫／懸空 | 牆插產品早期常見插腳露、機身離牆、插反；A12 r40 插頭留在牆外（錨圖與行為衝突）；B8 需用 B7 實際插牆錨圖 | 只寫「插在牆上」；參考圖是直立插腳朝上；沒有寫「金屬外露 0、零縫隙」；場景錨或上一鏡狀態與本鏡動作衝突 | 使用 `in_use` 鎖句：兩片平插腳**完全沒入牆插**、外露金屬 0、零縫隙、機身貼牆、唯一 USB-C 線插底部接口、接口面朝外、單件；若本鏡是插入動作，分鏡寫清前一狀態（拿在手上、插腳朝掌心不可朝鏡頭）→ 推入 → 完成後狀態；若場景錨圖／前幀與本鏡所需狀態矛盾，**改寫 prompt 明確覆寫該狀態（例先描述手從插座拔出／機身已在手上）**，不可照抄矛盾錨句 |
| PROD-2 端口被畫成燈 | A12 曾把端口橙紅舌片寫成指示燈，充電器出現發光燈 | 在牆插鏡寫了「橙紅舌片／橙色端口」顏色詞 | 牆插／插著時只寫產品真實 CMF；**不寫橙／紅舌片、發光、指示燈、燈環**；negative 加 `glowing port, LED indicator, light ring, illuminated logo`；產品無燈無 logo 照實寫 |
| PROD-3 第二件／展示座多一件 | B7／B8 曾出現手機、展示座又多一個產品；B9 雙手持產品若詞不嚴禁易出兩件；場景錨圖含產品被複製到手持鏡 | 場景 refs 帶了含產品圖；沒寫「只此一件」；正寫「不要手機」反召喚手機 | **道具白名單**：每鏡列可見道具＋位置＋狀態；**只寫手實際握著的物件**，不要寫「手上沒有手機」這類否定意像；缺物統一寫 negative（`no smartphone in hand, no second charger, no product on the stand, no extra cup, no bag`）；手持產品鏡寫「only one unit, fingers wrap the body hiding both flat blades toward palm, only the casing and the single bottom USB-C port visible」；展示座／檯面在本鏡 script 已拿走後寫 `empty bare stand, nothing on it`；產品鏡 negative 固含 `second charger, duplicate product, extra sample, phone in hand, stand with product`；**不帶含該產品的場景錨去手持鏡，或改構圖裁掉展示座** |
| PROD-4 產品被炸壞或穿模 | 爆炸後充電器不應融化／飛走（如 script 要求完好插在牆上）；手持產品被手指遮到接口或變形 | 爆炸鏡寫了 `everything destroyed`；手指遮擋口 | 爆炸只吞沒 script 指定角色，**牆插上 PR01 保持完好、原位、不熔不飛不黑**；在 prompt 與 negative 都寫明 `charger stays intact and flush in the wall socket, untouched by blast`；手持鏡避免手指遮接口或 logo 區（本就無 logo），必要時簡化握姿 |
| PROD-5 手機／線材亂入 | B7／B8 不用手機卻畫出手機；A12 奶茶杯漏吞；B10 已刪片尾卡但仍要防 | 道具白名單沒鎖；延續道具狀態沒更新 | 每鏡道具狀態表：`存在／位置／狀態／本鏡變化`；本鏡不用的道具寫 negative，不在正面提；延續鏡明確「上一鏡 X 已消失／仍在原位」 |
| PROD-6 展示座空、產品在牆 | 用戶多次退回：產品被拿走後展示座仍有產品；牆插位置錯層／燈下錯位 | 場景錨圖同時有牆插與展示座時，AI 預設每個平面都放產品 | 分鏡寫死全片產品位置：`產品在牆上插座` 或 `在展示座` 或 `在手中`，同時間只能一處；場景錨圖若兩處都有安裝點，prompt 明寫「只有牆插有一件，展示座空無一物」；negative 加 `product on the display stand, two chargers` |

### E. 場景空間、鏡頭、連續性

| ID | 症狀／案例 | 根因 | 前置規則 |
|---|---|---|---|
| SCENE-1 反打／角位錯 | 曾出現床头柜位置錯、窗與床頭牆共面、反打看見鏡頭後方家具、A9 16:9 修成 9:16、錨圖混用 | 場景錨沒審計、機位方向沒寫清、不同角位圖混用 | 一 scene 只用**已審計 PASS 的 A／B 兩張空景錨圖**，A 機位鏡只放 CAM_A、B 機位鏡只放 CAM_B；不混用、不用施工圖／clay 入 refs；場景錨必須純空景無人物；主牆與窗牆垂直、清晰豎直牆角線、窗在轉角後側牆帶斜透視；反打鏡只寫／只現鏡頭前方牆面，**鏡頭後方家具不入畫**；每鏡標 9:16 或 16:9 與錨圖一致；相鄰鏡並排核對門窗左右、燈位、牆插位置、人物站位朝向不鏡像 |
| SCENE-2 空間漂移 | 跨鏡門窗左右翻、人物瞬移、同一 scene 站位突變 | 沒寫世界座標站位 | 分鏡寫死 Space Map（門／窗／桌／插座世界方位）＋人物站位；提示詞只寫本機位投影；同一 scene 所有鏡共用同一組錨；OS 對鏡說話與過肩軸線固定，不跳軸 |
| SCENE-3 跳幀／殘影／freeze | A4／A12／A13／B7 superseded v3 曾單幀姿勢突變、5–23 幀定格、動作回放；B8 寫 `frozen in shock` 可能被字面理解 | prompt 寫 freeze / frozen / still / exact synchrony；動作鏡尾幀與下一鏡首幀硬接 | `SMOOTHNESS LOCK`：連續微動作、呼吸、眨眼、重心微移；不寫 `freeze / frozen / static / hold still`；震驚改寫「breath caught, shoulders tense, slight backward weight shift」；首尾錨只用來軟錨，**不得用下一鏡首幀做 lastFrame**；相鄰鏡頭尾 1–3 幀若見上一鏡／下一鏡 bleed，由 T-007 `shotConcat` headClean／tailClean 補幀，不用 prompt 硬撞 |

### F. 畫面文字、品牌、合規

| ID | 症狀／案例 | 根因 | 前置規則 |
|---|---|---|---|
| TEXT-1 亂入字幕／字／logo | 原片及多輪曾出字幕、英文大字、店招亂碼、品牌 logo、搜索框、二維碼、橙子切片、賣點字／瓦數／快充、絕對化詞、B10 片尾卡（已刪）、B9 要求無「認準酷飛鯊」口號 | 場景沿用原片招牌；負面詞不足；畫面留白不足；合規只在後期查 | 提示詞每鏡負面固含 `subtitles, captions, on-screen text, watermark, brand logo, shop sign lettering, UI, search bar, QR code, price tag, spec badge`；店招／包裝寫 `blank unprinted`；畫面留乾淨負空間供後期字幕用，**生成畫面本身零文字**；台詞／畫面不寫瓦數（15W）、快充、PD、氮化鎵、防爆、絕對安全、最／第一／100% 等未背書宣稱；產品不添 logo、認證標、參數印刷；不抄原片品牌字 |
| TEXT-2 英文大字／片尾卡 | A8 曾計劃英文大字別入畫；B10 片尾卡不允許 | 分鏡或後期設計疊字 | 分鏡階段就標明全片「無畫面文字、無片尾卡、無口號字幕」；字幕只在後期由 T-009 另行加，不在生成畫面內 |

### G. 流程、審計、工程硬閘（不是 prompt 能解，必須流程守）

| ID | 症狀／案例 | 根因 | 規則 |
|---|---|---|---|
| GATE-1 refs 缺臉錨 | B5 因 refs 缺 `C01_FACE.PNG`／`C12_FACE.PNG` 被硬檢退回 | 分鏡／提示詞列 refs 漏 | 有 `Cxx` 的鏡必同時有 `Cxx` 全身基準＋`Cxx_FACE` 臉錨（兩個都要）；每鏡 `refs ≤9`；`<Picture N>` 依該鏡 refs 順序；路人鏡不放主角 ref；缺臉錨不得提交 |
| GATE-2 審計模板不齊 | `auditIntegrity_first.json` 21/21 FAIL：缺 coverage／auditEvidence／dialogueReview／audioReview／semanticStagingAudit／shotNotes／frames／fullResFrames；skill 欄非 `T-telaPipeline（T-008）` | 事後補填不完整；舊模板 | T-008 每鏡 `auditFindings.json` 必須齊 §T-008 模板：`coverage`（0 gaps）、`auditEvidence`、`dialogueReview`、`audioReview`、`semanticStagingAudit`、`shotNotes`、`explosionReview`、`sceneAnchorCheck`；每項 `explosionTargets` 都要有 `explosionReview`（B7 曾缺）；skill 欄必須 `T-telaPipeline（T-008）`；舊 `auditIntegrity` 全 FAIL 要重寫；`continuityGate` 舊緩存（A11 F61 stutter、B7 F3/F114/F117）要重跑新 take，不得沿用 |
| GATE-3 假 PASS | 曾出現手改審計 PASS／AI 自稱 PASS 但無證據，已撤回 | 為快而補 | 審計 PASS 必須有逐幀證據與工具實際輸出；無證據＝FAIL；舊 take 屬舊 prompt，**改 prompt 後舊 PASS 全部作廢** |
| GATE-4 postfix 濫用 | A2／A11 用 tail patch 救回；postfix 只能原生素材 | 用外部特效補爆炸 | postfix 只能從 `onset+3` 起、用原生鏡頭自身的不透明純色粉雲幀拼回；不得自繪、不得覆蓋台詞幀 0–2、不得用 P 圖；能用 prompt 修的（起爆早、顏色錯、形狀錯）**一律重抽，不進 postfix**；每次重抽要重新審 |
| GATE-5 流程污染 | shotQueue 重跑會覆蓋手改 shotQueue.json；共用 TELA 隊列；隱藏視窗；外部項目 job 不得干擾 | 操作順序錯 | 手改 JSON 必在 shotQueue 退出後；共用隊列只排隊不 cancel 他項目；Windows 用 `launchHidden.vbs` 隱藏啟動；每步 pull→sync；只改本 skill repo 目錄；改技能後跑 `syncAllSkills.mjs --once` 鏡像兩處 skills；`telaQueueGuard.mjs` 必 PASS |
| GATE-6 一采一改 lineage | 單鏡重抽清錯下游 | 沒記 lineage | 單鏡一采重抽只清該鏡 second／upscale，其他鏡保留；只有整段重跑才清全片；`--firstFrame` 只用上一鏡尾幀軟錨，禁 `--lastFrame` 下一鏡首幀；正式合成不加 `--skipAuditGate`（只有 Step 1Z 准用） |

---

## 2. 必寫鎖模板（R-005／G-004／V-005 逐鏡選用；依觸發條件）

> 全部是「生成前就寫進 prompt」；英文模板可直接放 EN 版，CN 版同義。正面描述只寫**想要看到什麼**；所有「不要 X」放進該鏡 negative／negativePromptFile 與全局 np.txt。

### 2.1 `LIVE-ACTION REALISM LOCK`（**每一鏡只要有真人，含路人／群演／主角，必寫**）
- 人工鏡觸發；純無人鏡（如 B2）不寫，依技能紅線 N/A。
- 英文骨架：
  `LIVE-ACTION REALISM LOCK — real unretouched live-action film frame. Every person has a unique asymmetric face (individual bone structure, eye shape, nose, jaw, age, skin tone), no two faces alike and none copied from the lead or from any character sheet. Authentic skin: visible pores and fine texture only in the focal plane, uneven natural tone, subtle stubble/moles/freckles where age-appropriate, natural T-zone sheen or sweat, no airbrushed or plastic skin. Eyes: one natural catchlight only per eye matching the key light direction, wet meniscus line, off-white sclera not pure white, visible iris radial texture. Hair: separated strands, baby hairs and stray flyaways. Fabric: real weave, seams, weight, gravity folds. Hands: five fingers, knuckles, tendon tension. Natural micro-motion: breathing, blinking, weight shift, small reactions starting in the eyes half a beat before mouth; background people look at a specific off-screen point (not the lens) and move with their own pace; optical depth of field, slight motion blur at 1/48–1/50s, fine film grain, highlight roll-off, contact shadows and bounce light matching the same key light and colour temperature.`
  （若 scripted 角色本來對鏡頭說話，另加：`the speaker keeps the scripted direct-to-camera gaze`；背景改看畫外，不要全體看鏡。）
- 逐鏡 `REALISM (CODE)`：把上述具體化到本鏡人物名字／路人 E1–En、手、衣料、粉塵或汗、主光方向；每張路人臉至少 3 項具體特徵。`Background extras lock` 逐人獨立描述，不得只用 `crowd, passersby, ordinary anonymous face`。
- 有參考圖時：`FACE/IDENTITY LOCK — take only face shape and facial features from <Picture N>; preserve the scripted hairstyle, hair colour, age, body build, wardrobe style and main colours; no beautification, no de-aging, no outfit swap, same face, no face morph, no identity drift.`
- 負面固含：`plastic skin, airbrushed skin, waxy face, glass eyes, blank stare, dead eyes, missing catchlight, cloned faces, duplicated faces, background extras cloned from reference, lead face on any extra, repeated identical faces, mannequin, wax figure, humanoid CG, digital human, game CG, illustration, face morph, identity drift, face swap, mid-shot face change, extra fingers, fused fingers, missing fingers`。

### 2.2 `EXPLOSION LOCK`（起爆鏡、多人齊爆、尾幀被炸、延續殘霧鏡）
- **形狀（正面只寫積雲）**：`CUMULUS POWDER-BURST — one single dense, 100% opaque, matte, rounded billowing cumulus powder mass, shaped like thick cauliflower-like lobes, inflating from inside out and rolling outward on all sides, filling the whole body space and reaching the ground.`
- **起爆中心**：`CENTER-OF-BODY — the burst starts at the EXACT CENTER of <Subject N>'s chest/upper abdomen on the body axis, inside the torso, never from the frame edge, floor, table, behind the back, or outside the body.`
- **單色分配**：`COLOUR ASSIGNMENT — <Subject N> = <PURE COLOUR> only; one solid pure saturated colour, no gradient, no rainbow, no second hue, no white/grey dilution, no colour bleed. Other targets keep their own separate colours and clouds never merge into one blended mass.`（分鏡要附全鏡顏色對照表）
- **時序（幀級）**：`TIMING LOCK — <Subject N> speaks the full line through the final syllable, lips close, a silent half-beat of 0.15–0.25s passes (F<a>–F<b>); the person stays fully visible and clean until F<onset>; the powder burst begins ONLY at F<onset>; no powder, dust, flash or haze in any earlier frame; BOOM sounds only at F<onset>, never over speech.`
- **吞沒**：`ERASURE LOCK — from F<onset> to F<onset+3> the opaque powder completely swallows the entire figure from crown of head to both shoes; after F<onset+3> zero face, hair, skin, hands, legs, shoes, apron, torso, head shape, silhouette or see-through outline remains; the cloud reaches the ground and fills the space where the person stood.`
- **多人齊爆**：逐人寫同一組鎖（各自顏色、各自 F<onset>、可相隔 2 幀），`each target has its own separate cumulus cloud; four separate coloured clouds, no single multi-colour blob`；齊聲台詞用單一 `<d>`＋`all four speak in unison with natural micro-offsets (blink, weight, one eyebrow half a beat late)`。
- **延續／殘霧鏡**：`RESIDUAL LOCK — the very first frame already shows only thick matte <COLOUR> residual powder clouds drifting and settling by gravity; the previous target is completely absent; no second burst, no new bright spot/core, no glow, no other colour, no person reappearing, no clean reset; ambient sound keeps the low BOOM tail and room tone.`
- **負面（爆炸鏡必加進該鏡 negative）**：`starburst, star-shaped explosion, spiky rays, radial fan, radial streaks, radiating spokes, flower petals, pinwheel, bright seed core, glowing core, fireball, flames, sparks, embers, black smoke, translucent powder, see-through smoke, shockwave ring, lens flare, off-center blast, side-entry blast, blast from frame edge, powder before dialogue ends, explosion while speaking, person still visible inside smoke, face visible through powder, legs or shoes visible under cloud, silhouette inside smoke, character not erased, second explosion in aftermath, character reappears, clean smoke-free first frame, rainbow smoke, colour mixing, multicolour burst, gradient powder`。
- **聲音**：`overall_soundscape` 寫 `one loud punchy explosion BOOM with deep low-end thump and air-blast transient at F<onset>, after the line ends, never overlapping speech`；多人逐目標 BOOM；延續鏡保留低頻尾音。

### 2.3 `WALL-PLUG & PRODUCT STATE LOCK`（任何含 PRxx／充電器／牆插鏡）
- 先判三態（`before_use`／`in_use`／`after_use`），只寫本鏡那一態。
- `in_use` 英文骨架：`seated flush in the wall socket, both flat metal blades completely buried and hidden inside the socket, zero exposed metal, zero gap between the body and the wall plate, body upright and flush, single USB-C cable plugged into the bottom port only, port faces outward, one single unit only; plain matte casing with no logo and no light.`
  CN 對應：`貼合插在牆上插座，兩片扁平插腳完全沒入插座內部，外露金屬為零，機身與牆面零縫隙，唯一一條 USB-C 線插在底部接口，接口朝外，只有一件，機身無 logo 無燈。`
- 插入動作鏡：先寫手持狀態（`held in one hand, both flat blades pressed toward the palm and hidden from view, only the body and bottom port visible`）→ 手推入插座 → 貼合狀態；牆插鏡**不要寫橙／紅舌片、發光、指示燈**；負面加 `glowing port, LED light, indicator light, orange tongue, red tab`。
- 手持展示鏡：`one unit only, fingers grip the left and right sides of the body, blades hidden against the palm, no second unit, no phone in hand`；負面 `second charger, duplicate product, extra sample, phone in hand, two phones, stand with product`。
- 展示座／檯面：若產品本鏡已拿走，正面只寫 `empty bare display stand, nothing on it`，負面 `product on the display stand, sample charger on the counter`；若產品在牆上，正面寫 `charger stays flush and intact in the wall socket, untouched by the blast, no melt, no soot, no fall`。
- 吸菸／爆炸後：產品無損壞除非劇本要求；任何爆炸不能把產品震飛或熔化。

### 2.4 `PROP WHITELIST & STATE`（每鏡）
- 分鏡先列：`propsVisible[]`（ID／位置／狀態／本鏡變化）；`propsForbidden[]`（本鏡不得出現：手機、第二件產品、第二杯、袋、線…）。
- 正面只寫可見物；**不要用「沒有手機」「不要第二件」的否定句當正面描述**；缺物寫進該鏡 negative ＋ np.txt，例：`no smartphone, no phone in hand, no second charger, no extra cup, no bag, no product on stand`。
- 跨鏡連續性：上一鏡尾幀的產品位置、道具、粉霧、角色狀態在下一鏡第一幀「已存在」，不重置；延續鏡用上鏡尾幀作 `firstFrame`。

### 2.5 `DIALOGUE SOUND / LIP-SYNC / SPEECH WINDOW LOCK`（每句台詞）
- `<d>` 內逐字原文，不改字、不加標點改寫；`speaker`、`addressee`、`lipSync` 分鏡先定。
- 易混字 → `SPEECH SOUND LOCK`：拼音＋聲調＋近似讀法＋反例。
  例：`「老老闆炸沒啦」讀 lǎo-bǎn-zhà-méi-lā：炸 zhà（四聲，zh 不翹成 z）；啦 lā（一聲，拉長收尾，不是 le 了，也不是 liao）。`
  例：`「說多少，就標多少」：標 biāo（一聲），不要連讀成「不要」；句尾「少 shǎo／少 shǎo」放慢收清。`
- 臺詞窗口：`SPEECH WINDOW — first syllable starts at F<a>, final syllable ends by F<b>, clear pause after the last syllable; lips move only on syllables.` 鏡長要含字數÷語速＋前後緩衝＋爆炸半拍；不修後期 atempo。
- 單人說話：其他角色嘴閉；畫外音只拍聽者、嘴閉；多人齊聲用集合主語＋單一 `<d>`；不重複 `<d>`。
- 負面：`mumbled speech, swallowed final syllable, wrong word, misread word, slurred speech, wrong lip sync, mouth moving before speech, mouth still moving after speech, lip flap, subtitles`。

### 2.6 `SMOOTHNESS & NO-STUTTER LOCK`（動作鏡、震驚反應鏡、延續鏡、合唱鏡）
- `continuous natural motion, steady breath and blinking, micro weight shifts, smooth frame-to-frame progression, no pose snapping, no freeze, no static hold; reactions unfold with a short eye-first-then-mouth delay and realistic follow-through.`
- 禁正面寫 `frozen / freeze / static / hold still / exact synchrony / perfectly identical`；震驚寫身體可見反應（肩膀緊、吸氣停半拍、重心後移、眼睜大、咽口水），不要寫「僵住不動」。
- 合唱：`all four speak in unison with natural micro-offsets — slightly different blink timing, weight on different foot, one person's eyebrow rises half a beat earlier; same timing on the words, different living bodies.`
- 負面：`frozen frame, duplicate frames, pose pop, pose snap, ghosting, motion trail, stuttering motion, clipping, overexposure, highlight clipping, abrupt jump cut, playback loop`。

### 2.7 `NO ON-SCREEN TEXT / COMPLIANCE LOCK`（全片通用，每鏡 negative 必含）
- 正面只描寫場景不帶字的質感：`blank unprinted signage, plain matte packaging, clean empty negative space with no lettering`。
- 負面固含：`subtitles, captions, on-screen text, English overlay text, watermark, brand logo, shop sign lettering, UI, search bar, QR code, price tag, spec badge, wattage text, percentage badge, end card, CTA card`。
- 台詞／賣點不寫：瓦數（15W）、快充、PD、QC、氮化鎵、防爆、絕對安全、最／第一／100%／永久；只留用戶已通過的口語化說法（滿功率實標、不虛標、說多少標多少、國標 3C 認證、用料說真話）。
- 本鏡若本來有 `onScreenText` 欄位亦留空；字幕由 T-009 後期加。

### 2.8 `SCENE GEOMETRY LOCK`（每個場景鏡）
- 一 scene 只用 `SCxx_CAM_A`／`SCxx_CAM_B` 兩張已審計空景錨；A 機位鏡只放 CAM_A、B 機位鏡只放 CAM_B；不放施工圖／標註圖／clay 圖；`refs` 不含未使用圖。
- 寫明本鏡畫面看哪面牆、門窗在左或右、牆插在燈下、展示座位置、人物站位；**反打鏡不寫也不畫鏡頭後方家具**；床頭櫃貼床頭與窗角等具體幾何按 Space Map。
- 每鏡標明畫幅（9:16／16:9）與 fps（24），與全片及錨圖一致；相鄰鏡不跳軸、不左右鏡像。
- 負面：`mirrored room, flipped layout, window on the same wall as headboard, wrong corner, furniture behind camera in reverse shot, extra furniture, duplicated props, aspect ratio change, letterboxing`。

---

## 3. 詞彙黑名單 → 替代（正面描述禁用；要寫也只寫在 negative）

| 禁用詞（會召喚錯誤畫面） | 原因 | 改寫成 |
|---|---|---|
| `radial fan, radial streaks, radial burst, radially outward, radiating spokes, shoot outward in all directions` | 生成星芒／放射線 | `rounded billowing cumulus lobes rolling outward`（講方向寫 `outward on all sides`，不寫放射線） |
| `star-shaped, starburst, spiky, petals, pinwheel, dandelion, flower burst` | 星／花瓣／風車 | 只寫 `one dense matte opaque rounded powder mass`；這些詞只放 negative |
| `bright core, glowing core, seed core, flash of light, lens flare` | 畫成亮核、閃光 | 起爆只寫 `dense opaque powder mass`；不寫發光核心；`no glowing core` 放 negative |
| `fireball, flames, sparks, embers, black smoke, shockwave` | 火球、火焰、黑煙 | `coloured powder`（非 smoke/fire）；negative 排除 fire/flame/black smoke |
| `freeze, frozen, static, hold still, exact synchrony, perfectly identical` | 定格、蠟像、跳幀 | `continuous micro-motion, breath, blink, weight shift, in unison with natural micro-offsets` |
| `ordinary anonymous face, crowd, passersby, random people` 單獨使用 | T2VA 生成塑膠路人、複製臉 | 逐人寫年齡／骨相／髮型／衣著／配件／步態／視線＋真實皮紋眼神光；負面禁複製主角臉 |
| 正面句寫 `not holding a phone, no second charger, no product on stand, unlit port` | 否定詞照樣召喚該物／光 | 正面只寫實際可見物（`empty bare stand`、`fingers wrapped around the single body`）；否定統一放 negative |
| `orange/red tongue, orange port, glowing port, indicator LED`（牆插產品鏡） | 端口顏色被畫成指示燈 | 只寫本鏡看得見的接口朝外／貼牆；發光詞放 negative |
| `8K, 超寫實, 真人感, 電影級, 完美五官, 無瑕肌, 冷白皮` | 空泛，無可拍控制 | 寫焦段光圈快門 ISO、主光位色溫、局部毛孔、眼神光形狀、布紋、汗、接觸陰影、高光滾降、噪點 |
| `explosion, blew up` 單獨使用 | 生成火球／黑煙／星芒 | 先寫 `CUMULUS POWDER-BURST` 完整形狀＋顏色＋時序＋吞沒；`explosion` 只在必要時作事件詞，並配齊 §2.2 全鎖與負面 |

---

## 4. 上游各步前置職責（「精錄到之前的步驟」）

### 4.1 劇本（R-003／G-001／V-002）
- 台詞逐字先過易混讀音檢查：同音／多音字（炸/咋、啦/了、標/不要、少/小、是/事…）能換順口同義詞就換；不能換就記入分鏡的 `pronunciationRisk`（拼音＋反例）。
- 一句台詞留足鏡長：字數÷語速＋前後緩衝；爆炸句另留 0.15–0.25 秒靜默＋2–3 幀吞沒；鏡長不夠先改分鏡，不靠後期加速。
- 每句只有一個 speaker、一個 addressee；交鋒拆成反打；合唱句用集合主語一句；不寫台詞含字幕／品牌口號（除非已批文案）。
- 不寫抽象情緒台詞指示；表演拆具體微動作。

### 4.2 分鏡（R-004／G-002／V-003）— **產出「前置避坑表」才可往下走**
在 `storyboard.md`（R／G `G-002/storyboard.md`、V `storyboard<D>s.md`）加一節 `## r44 前置避坑表`，逐鏡填 §5 表；同時檢查：
- 爆炸鏡：目標、顏色表、F<onset>、是否延續、尾幀狀態；鏡長夠不夠（台詞＋半拍＋吞沒）；目標外角色不受波及。
- 真人鏡：人物清單（主角／配角／路人逐人特徵）；是否需要 `Cxx_FACE`；refs 規劃（路人鏡不放主角 ref；有 Cxx 必備 `Cxx`＋`Cxx_FACE`）。
- 產品鏡：三態（使用前／中／後）、牆插／手持／展示座、道具白名單＋禁物；牆插鏡不需要的口道不在畫面。
- 場景鏡：機位 A/B、錨圖、朝向、反打不含鏡後家具、畫幅。
- 合規：全片無畫面文字／字幕／logo／二維碼／搜索框／片尾卡；賣點口語化（無瓦數、快充、絕對詞）。
- 動作鏡：無「frozen」；震驚具象化；延續鏡寫明用上鏡尾幀；首尾軟錨不指向下一鏡首幀。
- 合唱／齊聲：單一 `<d>` 集合主語＋自然微差，不寫 exact synchrony。
- 每鏡標 `riskFlags[]`（例 `["explosion","wallPlug","t2vaExtras","residualOnly","chorus"]`）寫入 storyboard.json 可選欄位；至少寫在 storyboard.md 表內供提示詞階段照抄。

### 4.3 資產（R-004／G-003／V-004）
- 場景錨：只用同源 Blender sets 流程出 A／B 兩張寫實空景（見各技能場景鐵律）；**純空景無人物**；牆角線、窗牆垂直、家具位置、牆插位置一致；反打不含鏡頭後方家具；場景錨內若含展示座／檯面，保持空或只放 script 指定常駐件，不要多放產品。
- 角色卡：主角每人一套全身＋臉錨；路人只文字，不生成角色卡、不喂主角參考；參考只鎖臉型五官，服裝髮型照設定；負面固含換臉、塑料皮膚、多餘手指、五官漂移。
- 產品卡：從 P-001 原圖生成多視圖，不添加 logo、認證、字樣、燈、指示燈；白底或淺底，深色產品與淺色背景分離。

### 4.4 提示詞（R-005／G-004／V-005）— **生成前最後一道閘**
- 按 §2 對每鏡選取鎖：**所有真人鏡必寫 2.1**；爆炸／殘霧鏡寫 2.2；產品鏡寫 2.3；每鏡寫 2.4／2.5（有台詞）／2.6／2.7／2.8（有場景）。
- 逐鏡寫 `REALISM (CODE)`／`LEAD REALISM (CODE)`，不要只放一張全局 LOCK；每鏡有具體人物／光向／材質／粉塵／汗。
- 正面與負面分離：黑名單詞只准出現在 negative 段；正面只寫目標畫面（特別是爆炸：只寫積雲，不寫星光花瓣亮核）。
- 每鏡 negative 檔（`negativePromptFile`）必含：換臉、塑膠皮膚、複製路人臉、爆炸星芒／火球／黑煙／第二爆、重複產品／第二件、手機（若本鏡無手機）、字幕／文字／logo、freeze／跳幀。
- 含路人鏡：`Background extras lock` 逐人獨立描述＋`anonymous unrelated faces`＋negative 禁 `cloned from reference` 等；`refs` 不含主角參考圖。
- 用 `Cxx_FACE` 的鏡：`refs` 同時列 `Cxx` 與 `Cxx_FACE`，角色鎖段全片逐字一致（T5-G18／G4-G16）。
- 寫 `optimizationLog` 時：GOPT-REALISM 必勾 A–H 八維＋≥2 條證據，無 P0/P1 寫 PASS；有 P0/P1 先修；但**不要靠事後審計補救**——寫第一版時就按 §2 鎖好。

### 4.5 T 入口預檢（T-005／T-007 Step 0.5）
- 讀 `references/preflightAndCompliance.md` 十道硬門＋六雷區，另加 r44 逐鏡核：
  1. 21 鏡或其他全鏡：所有含人類鏡是否都有 `LIVE-ACTION REALISM LOCK`＋逐鏡 REALISM（純無人鏡 N/A）？
  2. 所有爆炸／殘霧鏡是否都有 §2.2 全鎖（形狀/中心/單色/時序/吞沒/延續/BOOM）＋negative？
  3. 所有產品鏡是否三態鎖句＋插腳全沒入／單件／無手機／展示座空（如適用）？
  4. 黑名單詞（`radial fan, radially, starburst, spiky, petals, pinwheel, bright core, seed core, glowing core, fireball, shockwave`）在正面 prompt 是否 0 命中？只在 negative 允許？
  5. 每句台詞有無 `SPEECH SOUND LOCK`（易混字）、`SPEECH WINDOW`、`SPEAKER/LIPSYNC`？ASR 空／en 不得放過？
  6. refs：含 `Cxx` 必齊 `Cxx`＋`Cxx_FACE`；路人鏡無主角 ref；`<Picture N>` 對應正確；大白模 `<Video 1>` 句齊。
  7. 全片無字幕／logo／二維碼／搜索框／片尾卡／瓦數快充等詞；鏡頭畫幅、fps、錨圖 A/B 對應正確。
- 以上任一 FAIL 回上游（改分鏡／改提示詞）後重跑，不帶病提交。

### 4.6 T-008 審計（生成後）
- 按 §1 每條逐鏡核；`auditFindings.json` 模板必齊（§G GATE-2）；`explosionTargets` 每個都要有 `explosionReview`（含 onset 幀、顏色、吞沒、殘留、音效、PASS/FAIL）；照片證據逐幀（含首幀、起爆幀、尾幀、人物近景、產品接口近景）。
- 舊 take 屬舊 prompt，改 prompt 後不得沿用；舊 `auditIntegrity`／`continuityGate` 必重跑；不能手改 PASS。
- 遇不通過：記錄到本項目 `T-008` 但**同時回寫對應上游步**（若屬新類型，補進本文件 §1／§2 與技能），下一次生成前就避免。

---

## 5. 分鏡階段「r44 前置避坑表」模板（逐鏡填）

| 鏡 | 人物（主角/配角/路人數＋特徵） | 爆炸（目標人＋純色＋onset 幀／殘霧延續） | 產品三態／位置（牆插/手持/展示座空） | 道具白名單（禁物→negative） | 台詞（speaker＋易混字拼音） | 場景錨（A/B）＋畫幅 | 風險鎖（勾） |
|---|---|---|---|---|---|---|---|
| A1 | C01＋E1–E3 三名路人（各自年齡/衣著/髮型） | — | — | 提袋、攤位；禁手機 | C01：「聽說…不虛標？」 | SC02_CAM_A／9:16 | REALISM、PENDANT、NO TEXT |
| A2 | 老闆（T2VA）＋3 店員＋2 前景 | C02 老闆＝金黃 F<onset> | — | 無 | 老闆：「當然…滿功率實標。」 | SC02_CAM_A／9:16 | REALISM、EXPLOSION、NO TEXT |
| A4 | C01＋店員 4 人（各不同骨相） | 4 店員：紅／紫／寶藍／翠綠，各自 onset | — | 無 | 集合齊聲單一 `<d>` | SC09_CAM_A／9:16 | REALISM、EXPLOSION、NO-STUTTER、NO TEXT |
| A10 | 灰衣同伴（延續 A9） | 大隻佬電光青藍殘霧，無第二爆 | — | — | 無 | 延續上鏡尾幀 | REALISM、RESIDUAL、SMOOTHNESS |
| … | … | … | … | … | … | … | … |

**最少要有的勾選項**：REALISM（所有有人鏡）｜EXPLOSION／RESIDUAL｜WALL-PLUG／PRODUCT｜PROP｜SPEECH-SOUND｜SPEECH-WINDOW｜LIP-SYNC｜SMOOTHNESS｜NO-TEXT｜SCENE-ANCHOR｜FACE-REF（有 Cxx 時）。

---

## 6. 快速自檢 12 問（提交 T-007 前逐鏡問）
1. 這鏡有人嗎？有的話是否每個人（包括最遠的路人）都有具體不平等真臉、皮紋、眼神光、髮絲、布紋與自然微動作？
2. 是 T2VA（refs=0）路人鏡嗎？是否逐人文字鎖＋負面禁複製主角／複製臉＋不放主角 ref？
3. 有爆炸或殘霧嗎？形狀、單色、中心、F<onset>、頭到鞋吞沒、BOOM、延續是否全部寫齊？正面有沒有星芒／亮核詞？
4. 爆炸時序夠不夠？台詞＋半拍＋2–3 幀吞沒；鏡長不足有沒有回分鏡加長？
5. 多人爆炸是否逐人一色一雲、顏色對人？其他人有沒有被誤炸？
6. 產品是三態哪一態？插腳完全沒入／零縫隙／單件／無燈無 logo／唯一線；展示座是否空；有沒有「手機、第二件」跑進正面？
7. 台詞逐字對嗎？易混字有拼音＋反例嗎？首字末字幀號有嗎？非說話者嘴閉嗎？合唱是否單一 `<d>` 集合主語＋微差？
8. 有沒有寫 `freeze/frozen/static/exact synchrony`？震驚反應是否改成可見身體動作？
9. 延續鏡第一幀是否已是上鏡尾幀狀態？有沒有用下一鏡首幀當 lastFrame？殘霧是否只延續上一色、不新爆不重生？
10. 場景錨 A/B 對不對？反打有沒有畫到鏡後家具？畫幅對不對？錨圖有沒有把不該出現的產品／人物帶進來？
11. 有任何字幕／英文大字／片尾卡／店招文字／logo／二維碼／搜索框／瓦數／快充／絕對化詞嗎？是否全部進 negative、正面留白乾淨？
12. refs 有 Cxx 時是否 `Cxx`＋`Cxx_FACE` 都帶？路人鏡是否 0 主角 ref？`<Picture N>` 與 refs 對應對嗎？白模 `<Video 1>` 句在嗎？

> 通過以上 12 問，才按 T-007 走；不是等 T-008 被退回才找原因。每一次新退回，先入本文件，再修技能，再生成。