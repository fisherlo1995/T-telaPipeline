# 已知退回問題前置避坑總表（r44＋r45 合訂 v2.0，2026-12-27）

> **來源**：
> ① r44：`douyin-7720481542534991138`（酷飛鯊 9:16 充電器短片，21 鏡）T-007／T-008 反覆退回 + 用戶歷次指出問題 + `R-005/optimizationLog.md` F01–F27 + r42／r43 全鏡真人感審計。
> ② r45：`kuFeiShaCharger/g15sTest`（G-15s 劇審版 v1–v5 用戶退回＋v5 抽帧复核）＋`kuFeiShaCharger/alienScience60sV2`／`alienScience60s` T-008 auditFindings／feedbackPlan（60+ 條）＋`fullPowerCharger/douyin-7689800214299236303` T-008 auditReport（A2/A4/A7/A12/A20 退回）＋`auditFailureDigest.md` v1.1（alien 60sV2 r1–r13 逐条）＋用戶爆炸／场景锚图／声音等长期铁律。
> **用法**：**這不是事後審計清單，是上游生成前必須內化的規則**。分鏡（R-004／G-002／T-003）先填 §5「前置避坑表」＋§4.7 r45 表；提示詞（R-005／G-004／T-005）逐鏡照 §2 模板寫鎖；上游自检（G-004／T-005 Step 0.5）按 §7 機檢 G2B-G10／G4-G18；T-008 按 §1 逐項驗收，舊賬不能當新 take 的 PASS。**Step 1Z 跳的是 T-008 Gate，不是自檢：交付前必跑 §4.7 的 20 項自檢。**
> **同文鏡像**：`T-telaPipeline/references/knownIssuesPrevention.md`、`R-remakeWorkflow/references/knownIssuesPrevention.md`、`G 系列 12 個技能／references/knownIssuesPrevention.md`、`videoSkills/v3-storyboard/references/knownIssuesPrevention.md`、`videoSkills/v5-videoPrompts/references/knownIssuesPrevention.md`、`优化技能/真人感优化技能/references/knownIssuesPrevention.md`（共 17 份逐字一致，改一處即全量鏡像＋sync）。

---

## 0. 一句話根因

**大部分 T-008 退回，不是模型不會，而是上游寫了會召喚錯誤畫面的詞、沒鎖狀態、沒給幀級時序、或把「待會才發生的事」寫成「正在發生」。**
- 寫 `radial fan / radially outward / star / rays / petals / bright core` → 模型畫星芒、花瓣、亮核（不是積雲粉爆）。
- 寫 `explosion` 但沒鎖純色、單人一色、吞沒到鞋底、時序 → 模型畫火焰／灰煙／多彩混染／讲話中就爆／留半截身體。
- 只寫 `ordinary anonymous face / crowd / passersby` → T2VA 生成蠟像、塑膠臉、複製臉（用戶主訴「路人非常假」）。
- 產品鏡只寫「插在牆上」→ 插腳外露、有縫、變第二件、展示座又多一件、端口橙紅被畫成指示燈。
- 台詞不標易混讀音／不鎖逐字 → ASR 聽成別字（「啦」→「了」、 標→不要）。
- 延續鏡只寫「粉霧還在」→ 首幀乾淨重置、角色重生、或第二發新爆。
- **把「待會才發生」寫成「正在發生」**：上鏡尾幀仍手持充電器（插腳可見），下鏡卻寫「已插實」→ 模型只把充電器平移到牆上，露出兩根金屬插腳（G-15s v5 A12/A13）；牆插 in_use 只准寫「機身背貼面板零縫、腳全沒入不可見、朝外端面插白線」。
- **正向提示詞反覆寫禁色／禁物名（粉紅象效應）**：牆插鏡寫 `橙紅舌片／orange-red tongue／two prongs／red-orange dot` → 模型真畫出橙紅舌片或光點（G-15s v4→v5 橙點、A12 殘腳）；正向只寫「純黑、均勻、無燈無字」的目標外觀，禁物／禁色全放 negative。
- **把「發熱／阻燃」寫成「火焰／燃燒」**：模型直譯出火焰柱、濃煙、藍色電弧與明火（Alien 60sV2 001/003/006/022）；非火焰劇情只寫「均勻橙紅白熾輝光＋熱浪折射＋表面微軟化滴落」。
- **沒有鎖「誰在說話／幾時切／名牌幾時出」**：開場三主角同框齊彈名字、說完才切聽者、口號拖 8 秒、3C 讀成 CC（G-15s v3/v4、Alien 021）；逐人首登單人主體才顯示名牌、半句切鏡只拍聽者、口號首字到收字 ≤5 秒、字母數字寫 `pronunciation`＋`Pronunciation lock`。
- **沒有鎖「屏幕圖示／微觀比例／觀眾方向」**：手機充電圖示每鏡變（藍光環→∞→白電池）、微縮鏡主角縮成小人／同鏡分身、起身背對銀幕／空排忽然坐滿（Alien 010/025、017–019；fullPower A7）；UI 要逐字同款、微觀用 POV 不縮人、觀眾方向／密度全片鎖死。
- **交付前只靠「G-004 PASS」不抽帧**：Step 1Z 跳 T-008 後明顯問題直接交用戶（G-15s v3/v4「審計沒有工作嗎？」）；交付前必跑 §4.7 20 項抽帧＋聽看自检，檢到先修再發。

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
| PROD-1 插腳外露／有縫／懸空 | 牆插產品早期常見插腳露、機身離牆、插反；A12 r40 插頭留在牆外（錨圖與行為衝突）；B8 需用 B7 實際插牆錨圖 | 只寫「插在牆上」；參考圖是直立插腳朝上；沒有寫「金屬外露 0、零縫隙」；場景錨或上一鏡狀態與本鏡動作衝突 | 使用 `in_use` 鎖句（r45 修正版，取代舊「插底部接口」）：兩片平插腳**完全沒入牆插**、外露金屬 0、零縫隙、機身背面貼實面板、機身垂直牆面向外伸出、**朝外端面（USB-C 口面，插腳正對面）**插白插頭、白線由朝外端面向外再向下彎、單件、純黑無燈無字；若本鏡是插入動作，分鏡寫清前一狀態（拿在手上、插腳朝掌心不可朝鏡頭）→ 推入 → 完成後狀態；若場景錨圖／前幀與本鏡所需狀態矛盾，**改寫 prompt 明確覆寫該狀態（例先描述手從插座拔出／機身已在手上）**，不可照抄矛盾錨句 |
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

### G2. 自動化鏈路故障（r47–r48 沉澱，2026-12-31；不是 prompt 能解，全在腳本層）

> 來源＝g15／外星人／漁兵衛／爆炸四項目同時「審計完成但一直卡、繼續通知亂發、審計會話刪唔到」。五個病徵五個真死因，已全部改腳本。

| ID | 病徵（用戶所見） | 真死因 | 已修（腳本行為） |
|---|---|---|---|
| AUTO-1 `auth_unavailable` 死 turn | 原對話一直「生成中」冇新訊息、之後每輪都變 `interrupted`、assistant 內容空白 | CLI 輸出 `auth_unavailable: 運行時與共享服務斷開連接，任務已停止` 即退出，但**服務端 turn 停在 in_progress**；CLI 冇 stop／cancel，卡 turn 只能等下一個 turn 頂掉 | `continueWatch.reconcileSent()` 見到 `auth_unavailable／任務已停止／運行時與共享服務` 即記 `failed`（附 why），使該簽名可重發；`auditSession` 起審計會話時 prompt 加收尾合約（寫完 findings 即輸出 3 行摘要並結束，不得再開工具） |
| AUTO-2 看門狗誤殺 | 明明在跑卻被殺，之後又留死 turn | `cliWatchdog.findHungCli()` 單次採樣、`CPU < 20s` 即判卡死；模型長思考／等 SSE 時 CPU 一樣低 | 改**兩段採樣**（間隔約 25s），同一 pid 的 CPU 增量 ≤2 秒才判卡死；返回 `cpuDelta` 留證 |
| AUTO-3 繼續通知亂發／重複發 | 成片都交付咗，仲不停收到「继续：一采已完成…」 | ①發送後**冇校驗結果**（spawn 成功就當已發）②判重集合認「所有 sent」→ `failed`／`stuck` 永遠唔會重發 ③同一簽名可無限重發 | `spawnContinue()` 發前寫 `SEND stage=… sig=…` 標記；`readTail()+reconcileSent()` 按標記切段判定 `done／failed／stuck`（20 分鐘無 `cli_task_finished` 記 stuck）；`lastSendUnsettled()` 上條未收尾（15 分鐘內）**唔疊發**；`sentKeys` 只認 `dryRun／無狀態／done／spawned`；`sendAttempts()` 同簽名 3 次仍失敗 → 停手等人工 |
| AUTO-4 審計狀態唔回寫 | findings 早已 PASS，`shotQueue` 仍顯示「待審」、進度永遠唔動 | `reconcileQueue` 只寫 status／file／frames，`markDone()` 仲把 audit 重置 `pending`，**冇任何代碼把 findings 結論寫回 `stages[stage].audit`** | `reconcileQueue` 新增「規則 4」：`status==='done'` ＋ findings 存在 ＋ findings mtime 不早於片 mtime（容 1s）＋ verdict 含 PASS|FAIL → 寫 `audit={status,verdict,dir,finishedAt,source:'findings'}` |
| AUTO-5 審計會話刪唔到、掛 `[STALE]` | 對話列表一堆 `[STALE]` 審計會話，reap 永遠刪唔到 | turn 卡住 → `doubao delete` 永遠 busy；舊邏輯一律標 `stale`，即使 findings 早已齊 | `auditSession.findingsAllDone(rec)` 按 branch／stage／codes 逐鏡查 findings；findings 齊時改標題 `[DONE]`、`status='done_orphan'`；`cmdReap()` 重試條件擴為 `stale || done_orphan`，turn 一收即刪 |
| AUTO-6 審計全 PASS 但母版唔拼 | 四鏡審計 PASS、母版一直唔更新、又唔發繼續 | `concatMaster()` 直接跑 `shotConcat`，**唔先刷新** `T-008/auditIntegrity_<stage>.json`；findings 04:22 已 PASS，報告 04:23 才更新，04:20 拼母版拿到舊報告 → 判 A27／A28 FAIL | `concatMaster()` 先跑 `auditIntegrityCheck.mjs --folder --stage` 刷新報告，成功才拼；另 `shotConcat` 硬閘判定改**大小寫不敏感且排除 FAIL**，sha 比較轉小寫，錯誤訊息帶出 `overall／shot verdict／fails` 三段，唔會再出現「overall=PASS 但話你 FAIL」 |

| AUTO-7 原對話「講咗發副本但收唔到」 | 原對話回「這是第 5 版帶鏡號副本…」但對話裡**冇任何媒體段**，用戶以為卡住 | **原判斷有誤，2026-12-31 用戶更正**：根本唔係「CLI 發唔到卡」，而係①當年把成片直接發，**檔案太大移動端打唔開**；②發送方式錯（冇複製到該對話 `project_directory`、只發路徑／短鏈）。用戶後來用「複製到對話目錄＋本地絕對路徑＋唔壓縮」方式一直收得到 | `promptForStage()`／`promptStall()` 文案已改成「**由你在本對話直接發**」＋發送五步（get_current 取 project_directory → 複製 mp4 入去 → RichMediaCard 發本地絕對路徑 → 唔壓縮 → 唔准只給路徑／假裝已發）＋**逐階段交付**（到邊個階段只發嗰個階段嘅帶鏡號副本＋該階段報告；台詞審閱版階段只發台詞審閱版＋台詞表；唔好一次過列五項清單）；唔再由控制台代發 |
| AUTO-8 成片後仍重複發「继续」＋重複交付 | 專案已出 T-009 成片，仲每輪發「继续」、再交付一次副本 | ①`shotConcat` 拼接非確定性，同一鏡頭集重拼一次 master sha 就變 → `deliveryState.sha256===sha` 判定失效，當成「未交付」②專案冇終態概念 | `evaluateStage()` 交付判定改「sha 相同**或** 交付記錄總幀數＝本階段鏡頭幀數總和」；`decide()` 加專案終態閘：T-009 final 已交付即永不再自動發（要發用 `--force`） |

| AUTO-9 未生成完就發「继续」 | 原對話 06:0x 明明講「shotQueue 進程監控中、二采完成後第一時間通知」，06:12 就收到「继续：二采全部鏡頭已出片，但有 30 鏡未審」 | ①`activeTelaProcesses()` **只查本地 node 進程**，但 job 提交後本地 shotQueue 進程就退出、生成在 TELA server 側繼續跑幾個鐘（漁兵衛 `36b75b92` 30 鏡 running 74%），「本地無進程」被當成「沒在生成」②整段 `--force` 重跑**唔會把新 jobId 回寫 shotQueue**（該分支 11 個 jobId 全部係舊 job），連靠 jobId 歸屬都對唔上 ③磁碟仲留住上一個已判作廢的階段片段（a030d705 一采複本）＋舊 done 記錄 → `evaluateStall()` 得出「30/30 已出片」 | `evaluateStall()` 在「無本地進程」之後**必再查 TELA 佇列**：新增 `telaActiveJobs(branch)` 讀 `data\jobs.json`（mtime 緩存），以①shotQueue 內 jobId②**提示詞指紋**（job 首鏡 prompt 頭 3000 字含本分支 `<階段>/telaAssets/prompts/*.txt` 前 60 字，實測 30/30 命中）雙判據認領歸屬，命中 running／queued／processing → 判「仍在生成，不發」。另新增 `continueWatch.mjs jobs` 診斷指令（逐分支印本地進程＋TELA 佇列＋判定） |
| AUTO-10 `autoAudit.hold` 只有半邊生效 | 二采片已判作廢、`autoAudit.hold` 寫明「重跑完成前唔審唔拼唔發繼續」，照樣被催「請續做 T-008 審計」 | 暫封檔 `T-007\autoAudit.hold`（`{stage|all, until, why}`）**只有 `autoFinish` 讀**，`continueWatch` 完全唔知，於是自動通知照發一個明知作廢的階段 | `decide()` 開頭同時讀 `autoAudit.hold` 建 `holdStagesAuto`（未過期才生效）：被 hold 的階段**唔會**出現在「母版已完成未發」候選，`evaluateStall()` 命中該階段時直接記「被 autoAudit.hold 封住（why）→ 本輪不發」 |
| AUTO-11 `status==='done'` 唔等於「真的生成完」（r48 追加，用戶：「真的生成，完成時才發送」） | 作廢片、上一批舊片留在同一路徑，舊 `done` 記錄亦殘留，於是「30/30 已出片」照樣成立、照樣催審 | 完成判定只認 `status==='done'`＋檔案存在，完全冇核對「呢條片係唔係呢個 job 出嘅」；`reconcileQueue` 規則 2 更會用 job 完成時間「回寫」把作廢狀態重新標 done | `shotReallyProduced()` 三項交叉核對：①無 `voided` 標注②jobId 對應 job 必須 `completed`（running／queued／failed 唔算）③片段 mtime ≥ `job.startedAt − 10min`。**用 startedAt 唔用 finishedAt**——一個 job 出多鏡時前段鏡必然早於 job 完成時間，用 finishedAt 會誤殺好片（實測爆炸一采因此少算 1 鏡，改回 startedAt 即回復 19/26）。`reconcileQueue` 規則 2 同步改用 startedAt 作下界，且 **`voided` 永不入回寫候選**；另新增 **規則 2b**：階段已標 `voided` 之後，若找到「開始時間晚於被判作廢那批 job 完成時間」的整段重跑 job（帶 `shotOutputs`），逐鏡以提示詞指紋比對＋幀數容差校驗後 copy 回 `T-007\<code>_<stage>.mp4` 並 `markDone`（自動清 `voided`），解決「整段 `--force` 重跑唔回寫 jobId → job 完成亦永遠卡住」；以及 **規則 2c**：段二采整段 job 完成但 `segmentStages[seg].second.jobId` 仍 null（提交進程交完 job 即退出，g15 `fd560707` 32 鏡就係咁）→ 以「job 建立時間晚於該段一采完成」「提示詞至少半數命中」「輸出幀數＝段合計」三重閘確認後，按 frames 切回各鏡並回寫 `done`；**被判作廢的 job id 永遠唔准切分**（否則漁兵衛 30 個作廢鏡會原地復活） |
| AUTO-12 作廢／過期無標注，之後反覆踩同一個坑（r48 追加，用戶：「已經過期的必須要有標注，以免之後重複發生問題」） | 二采片判作廢、hold 過期，全部都係「講過就算」：磁碟上既無 voided 亦無 expired 記錄，過幾小時換一個對話／換一輪自動化，又會拿同一批廢片去審、去拼母版 | 作廢只寫在對話文字同 hold 的 `why` 裡，機器讀唔到；hold 一過期就靜靜失效，分唔清「仍封住」定「已解封」 | 新增 `scripts\stageState.mjs`：`void`（階段標 `status:'voided'`＋`voided:{at,why,by,jobId,file,frames,hadAudit}`＋append `shotQueue.voidedLog` 留 50 條）、`expire-holds`（過期 hold 寫 `expiredAt／expiredNote`，冪等）、`list`（逐分支印 done／voided 與 hold 狀態）。`continueWatch` 每輪讀到過期 hold 亦自動標。`shotConcat` 只認 `done`，故作廢階段拼唔到母版；真片重跑落地後回寫 `done` 會連 `voided` 一併清走 |

> 鐵則：**任何「等自動化」的判斷，只信磁碟上的客觀產物（findings、integrity、母版 mtime／sha、deliveryState），唔信「有沒有進程」「有沒有 spawn」**；進程在 ≠ 在做，進程冇 ≠ 已完成。**「有沒有在生成」一定要問 TELA 佇列（`data\jobs.json` 的 running／queued），單看本地進程永遠會誤判**；**「生成完未」亦唔可以只看 `status==='done'`，一定要用 job 狀態 ＋ 片段 mtime 對 `job.startedAt` 交叉核對**（AUTO-11）。**作廢／過期必須留機器可讀標注**（`voided`／`expiredAt`，見 AUTO-12），唔准只寫在對話或 `why` 文字裡。另外，**媒體交付只可以由控制台會話發**（CLI 無媒體能力），自動通知只負責叫原對話做 Gate 結論。**暫封（hold）必須兩邊都讀**：`autoFinish` 封住唔審唔拼，`continueWatch` 亦唔可以催。

### H. 跨項目新增（r45：G-15s 劇審版 v1–v5／Alien 60s、60sV2／fullPowerCharger）

> 編號 `G15-*`＝G-15s 劇本審計版用戶退回；`AL-*`＝Alien T-008 審計；`FP-*`＝fullPowerCharger T-008 退回。全部要前移到 G-001／G-002／G-003／G-004。

| ID | 級別 | 歷史現象（來源） | 根因 | 前移硬規則（寫進哪一步） |
|---|---|---|---|---|
| G15-01 | P0 | 開場三主角同框、三個名牌一齊彈（G-15s v3 用戶退回） | 把「介紹三人」寫成全景＋多名牌 | **G-002 script＋storyboard**：主角逐個首登、首登鏡單人主體（背景只可虛化聽者手指／肩，subject 只屬該主角）；**同鏡 ≤1 個角色名牌；名牌只在該角色首次登場鏡出現一次**；禁止開場全員同框報名。機檢 G2B-G10。 |
| G15-02 | P0 | 關羽說完「唔好——問！」才切諸葛亮反應（G-15s v4 用戶退回） | 切點寫在句號後，反應鏡變普通正反打 | **G-002 script／G-004**：半句切鏡——說話人講「唔好——」尾音未落即切**純聽者反應鏡**，後半「問！」由說話人**畫外音**補完；聽者鏡**零說話人手指／衣袖／綠袍／道具／影子**，聽者閉嘴（如被打斷：張開嘴即刻抿返）。 |
| G15-03 | P0 | 「東風，……起！」中間隔 4 個無關鏡、拖 8 秒（G-15s v3 退回） | 高潮口號中間堆插入鏡 | **G-001／G-002 script 节奏**：分拆口號由首字出口到收字（例「東風」→「起！」）**全程 ≤5.0 秒**；中間最多 1 個同氣勢鏈鏡（扇揮／烏雲／閃電），不得塞無關反應／產品／路人；插入鏡移到口號前或收字後。 |
| G15-04 | P0 | 回憶錄後牆插產品姿態錯：插腳方向／出線方向唔對（G-15s v3 用戶退回） | 只寫「插在牆上」，未寫軸向；用了「底部接口」等錯詞 | **G-002 productState＋G-003 PR01_WALL＋G-004**：牆插 in_use＝**插腳兩片完全沒入牆插（零外露）、機身背面貼實面板零縫、機身垂直牆面向外伸出、朝外端面（USB-C 口面，即插腳正對面）插白插頭、白線由朝外端面向外再向下彎**；只准見白面板薄邊＋黑機身；禁止「wide face flat against wall」「port face down」「cable from bottom edge」。**舊 r44 的「bottom port／插底部接口」寫法全部作廢，以本條為準。** |
| G15-05 | P0 | 牆插鏡出現橙／紅光點；A12 残脚（G-15s v4→v5） | 正向提示詞寫了 `橙紅舌片／orange-red tongue／red-orange dot／prongs` → 粉紅象效應 | **G-004 正向／負面分離**：牆插靜鏡正向只寫「表面純黑、顏色均勻、啞光細微磨砂、無燈無字無圖案」；**正向不寫橙／紅／tongue／prongs／燈帶**；全部禁物禁色入 np（`glowing indicator light, any light emitting, orange or red light/dot, coloured mark, light strip, glowing port rim, exposed orange-red tongue, exposed metal prongs`）。只有插入動作鏡可寫「兩片插腳對準插孔→推入→插實後不可見」。 |
| G15-06 | P0 | 上鏡尾幀手持露插腳充電器 → 下鏡寫「已插實」→ 模型直接平移貼牆、兩根金屬插腳仍外露（G-15s v5 A12/A13） | 尾幀軟錨與新鏡起始狀態矛盾；只寫終態沒寫過程 | **G-002 storyboard `continuityFromPrev`＋G-004**：下一鏡第一句寫死上一鏡尾幀實際姿態；手持→插入必須在同一鏡寫「握緊（承接上鏡姿勢）→轉向使插腳朝牆→對準面板插孔→拇指推到底→咔→貼實零縫→插腳全沒入不可見」；上鏡末幀姿勢與下鏡動作矛盾時，改上鏡末幀先轉到新姿勢，或該切點不繼承尾幀（hard cut 重新起勢）。 |
| G15-07 | P1 | 名牌壓住關羽頭巾／額頭（G-15s v2） | 名牌只寫「頭頂」沒寫淨空 | **G-004 名牌句**：名牌在角色頭頂正上方天空留白處，與頭飾／髮冠有明顯空隙，**永不遮臉、頭飾、鬍鬚、手中產品**；np 加 `name label overlapping face/headwear`。 |
| G15-08 | P1 | B18 字幕只在鏡頭中段出現、尾幀消失（G-15s v5 抽帧） | 字幕只寫「彈出」沒寫保持到尾幀 | **G-002 storyboard `onScreenText`＋G-004**：指定字幕／名牌寫明出現窗口（例「由第 0.2 秒起保持到鏡頭結束」）；字串逐字＝`onScreenText`（繁簡、標點、書名號全對）；np `misspelled subtitles, disappearing subtitle`。 |
| G15-09 | P1 | 稱呼飄（周瑜唔叫孔明）；群聲唔清；主角人聲被 BGM 蓋（G-15s 用戶意見） | 角色稱呼／群聲／混音未鎖 | **G-002**：每個角色對他人固定稱呼（周瑜→諸葛亮「孔明」）、首登名牌用全名；羣聲鏡寫「5–6 名成年男聲同步齊聲畫外」；主角人聲乾爽居中、無 BGM 墊住。 |
| G15-10 | P1 | 收尾 CTA 後想再加品牌 slogan 鏡（63s 用戶退回） | 收尾多寫一句／一鏡 | **G-002**：最後一鏡就是 CTA 句（例「點擊下方購物車，馬上入手！」／「認準酷飛鯊充電器！」）；其後不補 slogan／空鏡／字幕；全片只有一個主 CTA。 |
| G15-11 | P0 | r46 Step 1Z 抽幀：A2 全鏡殘留「周瑜」名牌、A4 殘留「諸葛亮」名牌、A6 周瑜鏡錯掛「關羽」名牌；A15 應諸葛亮聽者變全鏡關羽（G-15s v5 首輪一采自檢） | `chain:true` 將上一鏡尾幀餵入下一鏡；首幀 bleed 唔止硬切，仲有整條鏡頭殘留 | **G-004＋segments＋shotQueue**：全部鏡 `chain:false`；重抽問題鏡亦只可 `chain:false`；`g-check-prompts` G4-G19 硬檢。名牌只准本鏡 `onScreenText` 空白時全鏡無字；禁止靠後期清名牌。 |
| G15-12 | P0 | r46：A9–A11 應關帝廟神台／電子香平板／關羽拔機，實際變牆插特寫／牆上懸浮平板、無廟宇；A12 白線插牆側；B16–B18 產品朝外端面未接線＋底部多一條線（G-15s v5 自檢） | G-004 refs 用了 `PR01.PNG` 直立資產圖（含中文字、插腳、輸出孔 label），同時 `chain:true` 沿用上一鏡牆插 | **G-004**：牆插 in_use／after_use 鏡 refs 只放 `PR01_WALL.PNG`；手持未插／拔出用 `PR01_HAND.PNG`；**禁 `PR01.PNG`**（G4-G18）。A9–A11 提示詞逐鏡寫實廟宇神台、香爐、關公像、電子香平板，牆插在右上牆；禁止空牆／懸浮平板。 |
| G15-13 | P0 | r46：A3 首 12+ 幀仍周瑜、A5 首 8 幀諸葛亮＋名牌、A8 首 15 幀諸葛亮入鏡、A13 首 15 幀牆插、A14 首 11 幀平板、B5 承接舊 B4 已著油燈、B9／B11／B12／B13／B15 首 6–12 幀上一鏡漸變 morph（G-15s v5 自檢） | 逐鏡首幀 bleed 以 2–12 幀漸變形式出現，`shotConcat` `HEAD_ANCHOR_MAX_FRAMES=3` 偵測唔到；凍結補回會令動作／口型錯 | **R／G／T**：正常一采必 `chain:false`；`shotConcat` 首錨上限提至 8 幀只清硬切 bleed（B6/B7/B8/B10/B14 等）；漸變 morph、身份疊影或 >8 幀首錨唔可以靠凍結硬補，受影響鏡以 `chain:false` 批量重抽。Step 1Z 必核母版邊界 frame 0 與上一鏡尾幀係新鏡（grayscale diff 正常 50–70；<10 即 bleed）。 |
| G15-14 | P0 | r46：B4 七盞油燈 f12/f22 已著（應全熄），B5 開頭承接已亮、冇「烘一聲齊亮」（G-15s v5 自檢） | B4 正向未鎖無火，負面未列火焰／火光／煙；B5 靠舊 B4 尾幀 | **G-002／G-004**：B4 `FRAME-1 NO-FIRE LOCK`（全鏡七盞油燈完全熄滅、零火種零煙零火光）＋專屬 np（油燈已著／火焰／火苗／火光／煙）；B5 必 `chain:false`、由全熄開始，鏡內指定時刻七燈齊亮，唔可以延續舊 B4 已亮狀態。 |
| AL-01 | P0 | 芯片發熱被畫成火焰柱＋濃煙（Alien v2 001；60s 022） | 正向寫「發熱／燃燒／阻燃」被直譯成明火 | **G-002 beat＋G-004 物理狀態鎖**：非火焰劇情一律「均勻橙紅白熾輝光＋細微熱浪折射／熱流粒子＋表面變軟下垂滴落」；正向禁 `flame/fire/smoke/burning/electric arc/blue arc`；np 全列 `flame, open fire, fire column, thick smoke, smoke plume, burning, sparks, electric arc, blue lightning`。阻燃測試寫「接觸熱源後表面微熔收縮、不起火」，火苗峰值不可大。 |
| AL-02 | P1 | 床頭出現橙色發光團（似餘燼火源）（Alien v2 003） | 場景裡殘留橙色 glow 描述 | **G-002/G-004**：發熱效果只在指定芯片／材料局部；床頭／床邊不寫任何橙光、餘燼、光暈；np `orange glowing blob on nightstand, embers, glowing orb, ambient orange glow`。 |
| AL-03 | P0 | 微縮鏡主角縮成小人、迷你版變形、同鏡正常＋縮小版並存（Alien v2 017–019；60s 021 同鏡兩身） | 提示詞寫「小人鑽進芯片」；每鏡套越肩模板 | **G-002/G-004 微觀比例鎖**：微觀只用 **POV 鏡頭推近／放大內部結構**，主角保持正常比例（只露前景手／肩／畫外音）；禁止 `shrunk/shrunken/miniature people/tiny version of hero`；同一角色每鏡只出現一次（除鏡面反射且明寫）；np `miniature people, tiny clone, two versions of the same person, duplicate character in frame, scale confusion`。 |
| AL-04 | P0 | 外星女高領金繡披風跨鏡變低胸深 V（Alien v2 004） | 服裝識別點沒逐鏡重申 | **G-002 `costumeLock`＋G-003 角色卡＋G-004**：每鏡寫「高領（領口到鎖骨上）／金線花紋披風／髮冠」；角色卡列不可改項；np `low neckline, deep V-neck, sleeveless, costume change, missing collar`。 |
| AL-05 | P0 | 白外殼出現黃色三角警示符、數據卡、箭頭、∞ 雙環、通知 pill、藍光環（Alien v2 005/010/025；60s 025） | 正向寫「警示符／科技數據卡／充電圖標」無統一規格 | **G-002/G-004 屏幕／UI 鎖**：默認全片無任何畫面文字、logo、UI icon、警示三角、數據卡、箭頭；除本鏡指定字幕／名牌／屏幕指定文字。屏幕充電 UI 用**逐字同款**英文描述（例 `a white outlined battery icon with a solid green lightning bolt in the centre, steady, no blue glow, no percentage text, no double ring`）；np `warning triangle, data cards, arrows, infinity symbol, double-ring, blue glow ring, notification pill, random icons, extra text`。 |
| AL-06 | P0 | 藍色電弧＋多孔材料明火；阻燃火苗過大（Alien v2 006/030；60s 030） | 物理測試描述成電弧／著火 | **G-004**：材料測試只寫「局部橙紅輝光、表面軟化／微熔／下垂滴落、熱浪折射」；正向不寫 arc/plasma/spark；np `electric arc, blue lightning, plasma, sparks, open fire, big flame, burning, charring`。 |
| AL-07 | P0 | PR01 亮黑盒多出銀白邊條、橙紅側點、兩片插腳形狀不清（Alien v2 007） | 產品卡只寫大概「黑色」 | **G-003 產品卡＋G-004 產品鎖**：逐項寫死材質分段（貼牆亮黑上半、靠外啞光深灰下半＋腰線）、插腳兩片平金屬、朝外端面 USB-C 口、無燈無 logo 無字；**禁止銀邊、彩點、按鈕、額外孔、第二個口**；np `silver trim, chrome edge, side indicator light, orange dot, extra button, extra port`。 |
| AL-08 | P0 | 音訊 −9.92 LUFS／+0.21 dBTP 削波；0.725s／13.23s 靜音；50 處突跳（Alien v2 008；60s 007/012） | `overall_soundscape` 寫無或 N/A；沒混音目標 | **G-004 `overall_soundscape`（每鏡）＋T 混音**：每鏡寫近／中／遠三層；**無台詞鏡也要環境底噪（風／火／水／room tone）**，不寫 N/A／靜音；有音效點寫觸發（推入「咔」、合蓋「啪」）；交付目標 **−14 LUFS、true peak ≤ −1.0 dBTP、無削波、無 >0.3s 非刻意靜音、無突跳**；無台詞鏡用相鄰底噪墊底。 |
| AL-09 | P1 | 外星人把產品舉到口鼻擋口型（Alien v2 009） | 分鏡「靠近臉」含糊 | **G-002/G-004**：口播鏡產品在胸口或下頜以下，**不遮口、鼻、臉**；np `product covering mouth, product blocking face`。 |
| AL-10 | P0 | 同鏡兩身：巨型越肩前景＋右側全身微縮同角色（Alien 60s 021） | 每鏡機械套越肩模板 | **G-002 storyboard**：越肩前景只給對手／聽者，不給同一角色；同鏡同角色只一次；每鏡寫死主角身份／比例／朝向。 |
| AL-11 | P1 | S8 收口漏「地球人放枕頭」節拍（Alien v2 011） | 分鏡漏 script 的動作 beat | **G-002**：每個 script 的 `action` 節拍必須在 storyboard 對應鏡出現（g-check-storyboard G2B-G5 已對 `beat`；新增核對關鍵動作動詞）；缺節拍＝不得進 G-004。 |
| AL-12 | P1 | 台詞重複短語（Alien v2 012） | 梗概／劇本生成愛重複 | **G-001／G-002 script**：同一句／同一短語不得連鏡重複（口號除外且需設計）；GOPT-SCRIPT 審計檢查重複率。 |
| AL-13 | P0 | 「插到底」接觸動作不清、充電器似浮空（Alien v2 013） | 只寫結果，沒寫手→物→目標與物理回饋 | **G-004 接觸鎖**：寫清手→物→目標順序＋聲音＋反應（例「拇指壓機身尾部，兩腳對準插孔推到底『咔』一聲，機身貼實面板，手指仍按住」）；接觸處寫接觸陰影；np `floating object, missing contact shadow, object hovering`。 |
| AL-14 | P0 | 男主在床頭櫃、外星人在床上掀枕，排插／充電器被畫到床上（Alien v2 014/020） | 家具／檯面歸屬沒鎖；床似掛牆 | **G-002 `compositionLock`＋G-004**：寫死床、床頭櫃、桌落地貼地有影；枕頭／手機／排插／充電器只在指定檯面（例床頭櫃面），**不得畫到床上**；床頭板靠牆；反打不畫鏡後家具；np `furniture floating, bed mounted on wall, power strip on bed, charger on pillow, missing floor shadow`。 |
| AL-15 | P0 | 約 6 秒拿充電器的手應是外星人卻顯示人類膚色（Alien v2 015） | 手沒寫歸屬／膚色／袖口 | **G-002 `handOwner`＋G-004**：每隻入畫的手寫「誰的、何膚色、何袖口」；外星人手＝紫藍／外星皮紋，不得人類膚；np `wrong skin tone hand, human hand on alien, extra hand, third hand, detached hand`。 |
| AL-16 | P0 | 舊白色充電器躺排插插腳未入孔；PR01 插牆插腳側／口方向錯、線由下方出、接口面沒朝外（Alien v2 016/024） | 只鎖 PR01 沒鎖場景其他充電器；「底部」誤解 | **G-002/G-004**：全片**每一個**充電器（含舊白充電器）都要標狀態；排插上＝插腳全入、機身直立貼排插面；牆插＝G15-04 鎖句；接口面＝朝外端面（非底部）；np `charger lying on strip, prongs not inserted, cable leaving from bottom edge, port facing down`。 |
| AL-17 | P0 | 場景參考用微縮模型 tilt-shift diorama 入 refs，30 秒後全錯（Alien v2 022） | 施工圖／模型圖當寫實錨圖 | **G-003 場景資產**：只用五步鏈出 `SCxx_CAM_A/B` 寫實空景（16:9 純空景、豎直牆角線、窗外轉角後牆）；**微縮模型／鳥瞰施工圖／白模／equirect／360° 全景永不入 refs**；提示詞不以 miniature/diorama 描述場景；np `miniature set, diorama, tilt-shift blur, tabletop model`。 |
| AL-18 | P0 | 外星女瓷器肌、CG 娃娃臉（真人感 12/20）（Alien v2 023；60s 023） | 真人感模板直接套非人，或只寫空詞 | **G-003 角色材質卡＋G-004**：非人角色寫自身材質真實感（外星人＝細緻天然皮紋／細絨毛／啞光非瓷器／濕潤真眼／自然斑點），寫實光影但**不套人類毛孔**；np `porcelain skin, doll face, plastic skin, airbrushed, game CG, digital human, wax figure`；T-008 真人感 ≥18/20。 |
| AL-19 | P1 | 床／床頭板被畫成掛牆、家具不落地（Alien v2 020） | 只寫家具位置沒寫落地 | **G-002/G-004**：每鏡寫 `all furniture rests on the floor with contact shadows`；床頭板貼牆；np `furniture floating, headboard floating, bed on wall`。 |
| AL-20 | P0 | 「3C」被 TTS 讀成「CC」（Alien v2 021） | 字母數字縮寫沒寫讀法 | **G-002 `pronunciation`＋G-004 `Pronunciation lock`**：對白含 `[A-Za-z0-9]` → script.json 該鏡必填 `pronunciation`（如 `"3C":"san-C（三C）"`），G-004 加 `Pronunciation lock: "3C" is read "san-C"…`；`<d>` 保留原字；T-008 ASR 拼音比對。機檢 G2B-G10／G4-G18。 |
| AL-21 | P0 | 0.17s 正臉閃切；轉場先見木地板踢腳板再溶接電路板（Alien v2 026/027） | 反應鏡太短；轉場寫了中間畫面 | **G-002 storyboard**：每鏡 ≥1.0 秒（G 系列動態時長）；相鄰鏡硬切寫 hard cut，不寫 dissolve 中間畫面；np `flash frame, single-frame insert, transitional floor shot, whip pan`。 |
| AL-22 | P1 | 右下角藍斜光條、鏡頭光條／水印（Alien v2 028；r43） | 沒在負面禁 overlay | **G-004 np 通用**：`blue diagonal light streak, glowing light bar in corner, lens flare streak, light leak overlay, watermark, timestamp, UI overlay`；正向不寫「科技光條／炫光」除非劇情指定。 |
| FP-01 | P0 | A2／A4 男主角認不出（臉太小／側背／無特徵）（fullPower 退回） | 分鏡給無識別度側背；缺面部錨點 | **G-002/G-004 主角識別鎖**：關鍵台詞鏡眼部平視、面部順光／柔補光、臉佔畫面足夠大；每主角寫 2–3 個可辨識特徵（臉型／眉／鬍／服裝主色）；不把主角放逆光剪影／純背影講台詞；np `unrecognizable face, face in shadow, back of head only, tiny face`。 |
| FP-02 | P0 | A7 起身後背向銀幕、座位被突然填滿（fullPower 退回） | 沒鎖銀幕方向與座位密度 | **G-002 `compositionLock.axis`**：有銀幕／舞台寫 `SCREEN-SIDE LOCK`（銀幕在畫面指定側；角色面向銀幕、起身朝銀幕方向；背後 2–3 排空藍椅）；`AUDIENCE DENSITY LOCK` 全片統一（全滿／指定空位／空排）；同一場不切換；np `empty row filled with people, audience appearing from nowhere, facing away from screen`。 |
| FP-03 | P1 | A12 單鏡 73 幀太長、尾 4 幀近靜止（fullPower 退回；A4 frozenRun） | 分鏡留無效停頓；提示詞寫定格 | **G-002 鏡長**：動作鏡只留必要節拍（起身＋出排＋小跑＝39 幀內）；**每鏡最後 0.3–0.5 秒仍有持續微動**（呼吸、眨眼、指節、衣角、重心）；禁止正向 `frozen/completely still/holds the pose`（除非特效定格並註明）；np `frozen frame, static pose, freeze frame, held frame`。 |
| FP-04 | P1 | A20 只有單排反向觀眾（fullPower 退回） | 觀眾席寫太少／方向錯 | **G-002/G-004**：觀眾席寫「6–8 排以上觀眾背影，齊齊面向頂部發光青藍大銀幕（佔畫面上方約 1/3）；無反向坐的觀眾」；np `single row audience, audience facing camera, reversed spectators`。 |
| FP-05 | P0 | V-008 漏檢語意／調度；A4 尾幀近靜止被 gate 擋（fullPower 退回） | 只查畫質，不查台詞歸屬／調度／尾幀 | **T-008／Step 1Z 自检**：逐鏡填 `semanticStagingAudit`、`characterLockAudit`、`dialogueReview`（ASR 拼音比對）、`audioReview`、`auditEvidence`；strict continuityGate（無 cutFrames／stutterSpike／frozenRun／head-tail bleed）；不得以「觀感連貫」放行。 |
| FP-06 | P1 | 觀眾密度 A7 空排 vs A8/A12/A20 滿座（fullPower limitation） | 密度未锁 | 同 FP-02：全片一張 `audienceDensity` 表。 |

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

### 2.3 `WALL-PLUG & PRODUCT STATE LOCK`（任何含 PRxx／充電器／牆插鏡；r45 修正版）

- 先判三態（`before_use`／`in_use`／`after_use`），**只寫本鏡那一態**；三態用互斥鎖句，不可混寫。
- **`in_use` 牆插（靜鏡）英文骨架**（r45 為準；取代 r44 的「bottom port／插底部接口」舊寫法）：
  `The back of the charger body sits completely flush against the white wall plate with zero gap; the only visible parts are the white wall plate (a thin white rim around the body) and the black charger body — nothing protrudes from its back or sides and no metal part is visible anywhere. The body projects perpendicular to the wall horizontally outward into the room — glossy piano-black half near the wall, matte dark-grey half toward the outside, a horizontal waistline between them. The outer end face pointing away from the wall (the USB-C port face) faces the camera; the single white USB-C plug is seated flush inside this outer face with zero gap, so the port interior is completely hidden and uniformly dark. The white cable leaves this outer face — the exact opposite direction from the wall — outward, then curves naturally downward. The whole charger surface is plain matte black with subtle fine-grain texture, uniform in colour. No indicator light, no glow, no logo, no text anywhere on the body. Exactly one charger in the whole frame.`
  CN 對應：`機身背面完全貼實白色牆插面板、零縫隙；可見部分只有白色面板薄邊與黑色機身——機身背部與兩側無任何凸出物、全畫面看不到任何金屬件。機身垂直牆面向外水平伸出——靠牆半段亮黑、靠外半段啞光深灰，中間一條水平腰線。背向牆的朝外端面（USB-C 口面）朝鏡頭；白色 USB-C 插頭插實在此朝外端面、零縫隙，端口內部完全被遮住、均勻深黑。白線由此朝外端面向外（與牆完全相反方向）伸出，再自然向下彎垂。機身表面純黑啞光、帶細微磨砂、顏色均勻；全機無指示燈、無發光、無 logo、無文字。全畫面只有一部充電器。`
  - **正向不要寫** `orange-red tongue / orange port / red or orange dot / prongs / metal blades / indicator light` 等色詞或禁物名（粉紅象只會召喚它們）；**正向只寫「純黑、均勻、無燈、無字」**，禁物禁色全放 negative。
  - np 追加：`glowing indicator light, any light emitting from the charger, indicator LED, glowing dot, orange or red light, orange-red dot, red mark, coloured mark on the black body, light strip, glowing port rim, exposed orange-red port tongue, exposed metal prongs, protruding pins, plug blades, open socket holes, red-white socket-face pattern, floating charger, tilted charger, charger lying flat with its wide face against the wall, charger mounted sideways, port face pointing down, cable dropping from the bottom edge, cable attached to the wide face, power strip instead of a wall socket, more than one charger, second charger, extra cable`。
- **插入動作鏡（手持→推入牆插）**：先寫「承接上一鏡尾幀：手持充電器（如實拍手持狀態：插腳可露、白線由朝外端面連住）」→「手腕轉向使兩片平插腳對準面板兩孔」→「拇指用力推到底，『咔』一聲，機身背面貼實面板零縫，插腳全沒入不可見；插實後只見白面板薄邊＋純黑機身＋朝外端面白插頭與白線」；**不得寫「已插實」開場**；不得只寫終態；若上鏡尾幀姿勢與本鏡動作矛盾（上鏡尾幀未轉向／線方向反），先改上鏡末幀或改 hard cut 重新起勢。動作鏡正向可提 `two flat metal prongs aligned with the socket slots`，但**插實後句子必須寫「no prong visible, no metal part showing, only the black body and white plate rim」**。
- **`before_use` 直立未插（手持展示）**：`held upright in one hand, one unit only, fingers grip the left and right sides of the body; two parallel flat metal prongs visible at the plug side; the orange-red USB-C tongue sits deep inside the outer port on the opposite end face; plain matte black body, no indicator light, no logo, no text`；負面 `second charger, duplicate product, extra sample, phone in hand, glowing port, indicator light, logo`。
- **`after_use` 屏幕／平板／手機**：線由充電器朝外端面出、接設備對應端口；屏幕 UI **逐字同款**（見 §2.12），不自行換符號；負面 `second cable, cable from wall outlet, cable from power strip, random icons, blue glow, infinity symbol`。
- 展示座／檯面：若產品本鏡已拿走，正面只寫 `empty bare display stand, nothing on it`，負面 `product on the display stand, sample charger on the counter, phone on stand, white cable on stand`；若產品在牆上，正面寫 `charger stays flush and intact in the wall socket, untouched by the blast, no melt, no soot, no fall`。
- 吸菸／爆炸後：產品無損壞除非劇本要求；任何爆炸不能把產品震飛或熔化。
- **全片每一個充電器（含舊白充電器、排插上的）都要寫狀態與幾何**：排插上＝插腳全入孔、機身直立貼排插面、無懸空；不得「躺喺排插上」。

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

### 2.9 `NAME LABEL / FIRST-APPEARANCE / REACTION-CUT / CLIMAX TIMING LOCK`（r45；G-15s 用戶退回）
- **逐個首登單人主體**：每個主角第一次出場獨立一鏡；該鏡 `subject` 只屬該主角（背景可虛化聽者手指／肩，但唔係主體）。
- **首登名牌句**：`First-appearance name label: in the empty sky directly above {角色}’s head floats one gold brush-calligraphy name "{名字}", vertically aligned above his {頭飾} with a clear gap above the headwear, large and crisp, and must NEVER overlap or cover his face, headwear, beard or body. The only allowed on-screen text in this shot is "{名字}"; no other subtitles, watermarks, logos or timecodes; no name labels for any other character.` 角色名牌全片只此一次。
- **非首登鏡**：`No character name labels in this shot. The only allowed on-screen text is ...` 或 `No subtitles, no on-screen text, no name labels.`
- **同鏡禁多名牌**：一鏡最多 1 個角色名牌；禁止開場全員同框＋各自名牌。
- **半句切鏡反應鏡句**：`Cut to a solo close-up reaction of {聽者} only: ... {說話人}’s voice continues off-screen with: <d>[Cantonese] {後半句}</d>. In frame there is ONLY {聽者}; {說話人} is completely off-screen — absolutely no fingers, no sleeve, no robe, no shadow, no prop of {說話人} in frame. {聽者} closes his lips and does not speak; no lip movement.`
- **口號／高潮拆句**：分鏡先標「首字鏡」到「收字鏡」；兩者相隔 **≤5.0 秒**；中間最多 1 個同氣勢鏡；不在中間插反應／產品／路人鏡。stoyboard 時間碼由 `g-duration-calc` 實算驗證。

### 2.10 `HEAT ≠ FIRE LOCK`（發熱／升溫／阻燃／材料測試鏡）
- 正向：`The chip grows hot: its surface glows with a uniform orange-red incandescent heat, fine heat-shimmer ripples and tiny drifting heat particles rise from it; the casing edge softens and sags slightly. NO flame, NO fire, NO smoke column, NO sparks, NO electric arc, NO blue lightning.`
- 阻燃／耐熱：`the material surface beads and shrinks slightly where the heat touches it, self-extinguishing, no open flame, no sustained burning, no thick smoke.`
- 負面：`flame, open fire, fire column, fireball, thick black smoke, smoke plume, burning, sparks, embers, electric arc, blue lightning, plasma, molten metal splash, charred surface, big flame`。
- 電路／芯片局部熱：發光只限該局部；床頭、床邊、房間環境不加橙光／餘燼／光暈（np `orange glowing blob on nightstand, embers, glowing orb, ambient orange glow`）。

### 2.11 `MICRO / POV SCALE LOCK`（微觀世界、芯片內部、放大結構鏡）
- 正向只寫 POV：`the camera pushes in / macro lens moves inside the chip structure, the protagonist stays at normal human scale — only his hand / shoulder / voice remains at the edge or off-screen`；或純客觀放大內部結構（無主角）。
- **禁止** `shrunk / shrunken / miniature people / tiny version of the hero / small clone of the protagonist`；**同一角色每鏡只出現一次**（除非鏡面反射且明寫）；越肩前景只給對手／聽者，不給同一角色。
- 負面：`miniature people, tiny clone, two versions of the same person, duplicate character in frame, scale confusion, doll-sized human, toy figure`。

### 2.12 `SCREEN / UI ICON LOCK`（手機、平板、充電屏幕鏡）
- 選定**一套**符號並全片逐字一致：`On the phone/tablet screen: a white outlined battery icon with a solid green lightning bolt in the centre, steady and bright, no blue glow, no percentage text, no double ring, no infinity symbol, no data cards, no arrows, no warning triangle.`（若專案用白色電池框＋白色閃電，全片都用同一句，只改顏色詞並保持一致。）
- 除指定字幕／名牌／屏幕文字外，畫面零文字零圖標：`NO on-screen text, NO logos, NO UI icons, NO warning triangles, NO data cards, NO arrows`。
- 負面：`blue glow ring, infinity symbol, double ring charging icon, data cards, charts, warning triangle, arrows, random icons, changing UI, flipped icon, notification pill, garbled text, extra text, misspelled subtitles`。

### 2.13 `PRONUNCIATION LOCK`（台詞含字母／數字／型號）
- G-002 script.json 該鏡 `pronunciation` 欄（物件或字串）：`"3C": "san-C（三C）"`, `"UL94-V0": "U L nine-four-V-zero"`, `"PC/ABS": "P C A B S"`, `"USB-C": "U S B C"`, `"5V3A": "five-volt three-amp"`（按台詞實際出現）。
- G-004 正向加一句：`Pronunciation lock: "3C" is read as "san-C" (三C); "UL94-V0" as "U L nine-four-V-zero". Keep the written form in <d> unchanged.`
- `<d>` 內保留原文字幕，不改成同音字；T-008 用 ASR 拼音比對；負面 `misread letters, "CC" instead of "3C", swallowed letters, sped-up acronym`。

### 2.14 `LEAD RECOGNIZABILITY / AUDIENCE / END-MOTION LOCK`（主角、觀眾席、尾幀）
- 主角關鍵台詞鏡：`eye-level camera, soft key light on his face, face fills enough of the frame to read his features; distinctive anchors: ...`；禁逆光剪影、純背影講台詞、臉太小。
- 有銀幕／舞台：`SCREEN-SIDE LOCK — the screen/stage is at the top/指定側 of frame; Cxx faces the screen and rises toward the screen; behind him are 2–3 rows of empty blue seats (or scripted audience density); no other spectators appear.`；`AUDIENCE DENSITY LOCK — exactly the same audience density in every shot of this sequence`。全片觀眾＝6–8 排以上背影朝頂部青藍大銀幕（佔畫面上方約 1/3），無反向坐觀眾。
- 每鏡尾幀：`Throughout the shot — including the final 0.3 seconds — he keeps breathing, blinking and shifting his grip/weight subtly; cloth and hair keep moving in the breeze. Never freeze.` 負面 `frozen frame, static pose, freeze frame, held frame, lifeless statue`。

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
| `orange-red tongue, orange port, red-orange dot, red dot, light strip, prongs, metal blades`（牆插 in_use 靜鏡正向） | 粉紅象：端口橙／紅被畫成指示燈；插腳被畫成外露 | 正向只寫「純黑啞光、顏色均勻、無燈無字」；禁物禁色只放 negative；只有插入動作鏡可寫「插腳對準插孔→推入→插實後不可見」 |
| `bottom port, 底部接口, cable from bottom edge, cable from the bottom, charger lying flat against the wall, wide face against the wall, port face down` | 把插腳正對面（朝外端面）誤作底部；線由底出、寬面貼牆 | `outer end face pointing away from the wall (the USB-C port face) faces outward; white plug seated flush in it; cable leaves this outer face opposite the wall then curves downward; body projects perpendicular to the wall` |
| `flame, fire, fire column, thick smoke, burning, electric arc, blue arc, plasma, sparks`（發熱／升溫／阻燃正向） | 物理發熱被畫成明火、火焰柱、濃煙、電弧 | 只寫 `uniform orange-red incandescent heat glow + heat-shimmer + surface softening/sagging`；這些詞只放 negative |
| `warning triangle, data cards, charts, arrows, infinity symbol, double ring, blue glow ring, notification pill, random icons`（屏幕／外殼正向；指定 UI 除外） | 型號／充電提示被畫成警示符、數據卡、∞ 雙環 | 屏幕只寫一套固定 UI（§2.12）；其餘一律 negative；外殼保持 blank clean |
| `shrunk, shrunken, miniature people, tiny version of hero, small clone of protagonist, two versions of the same person` | 微縮鏡主角變小人、同鏡分身、尺度混亂 | 微觀＝POV 推近／放大結構；主角正常比例只露前景手肩或畫外音；每鏡同角色只一次 |
| `all three protagonists in one frame with three name labels`（開場／首次登場） | 三名牌齊彈、認唔清誰是誰 | 逐個主角首登單人主體＋該鏡只出 1 個名牌；同鏡 ≤1 名牌；非首登鏡 no name labels |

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

### 4.7 r45 跨項目補強與 Step 1Z 交付前 20 項自檢（2026-12-27）

> 本節把 G-15s v1–v5 用戶退回、Alien 60s/60sV2 T-008、fullPower T-008 全部前移到 G-001～G-004；與 §4.1–4.6 並用。**r44 舊文若寫「bottom port／底部接口／orange port faces out」，一律按 §2.3 新句（outer end face / 朝外端面）改正。**

**G-001 梗概**
1. 主角逐個首登、首登單人主體；口號拆句標首字鏡→收字鏡 ≤5.0s；不寫「主角縮小成小人」；台詞不重複短語；結尾只留一個 CTA。
2. 每個角色對他人稱呼固定（周瑜→諸葛亮「孔明」），首登名牌用全名。

**G-002 劇本 `script.json`**
3. 對白含 `[A-Za-z0-9]` 必填 `pronunciation`（3C／UL94-V0／PC/ABS／USB-C／5V3A／型號）；`<d>` 保留原文。
4. 半句切鏡：`speaker` 標「（畫外音）」，`action` 寫明「講到『唔好——』尾音即切純聽者諸葛亮，後半『問！』畫外音」；聽者鏡零說話人身體／道具。
5. 每句台詞 bind 唯一 speaker／addressee；不寫重複句；每個 scripted 動作 beat（如放枕頭、爆炸半拍）都要在 storyboard 對應鏡出現。
6. 6–8 秒以上的長動作鏡精簡為必要節拍（例起身＋出排＋小跑 39 幀）；口號前後唔塞廢鏡。

**G-002 分鏡 `storyboard.json`**
7. 名牌：同鏡 ≤1 角色名；角色名牌只在首次登場單人主體鏡出現一次；`subject` 只屬該主角；`onScreenText` 逐字＝要顯示字串；之後鏡不再出該名牌（機檢 G2B-G10）。
8. 產品三態：每鏡標 `productState`（before_use／in_use／after_use）；`in_use` 牆插用 §2.3 新句（插腳全沒入、背貼面板零縫、垂直牆面向外、朝外端面插白線、白線反向向外下彎、純黑無燈無字）；**舊 r44「底部接口」錯詞要改**；排插上舊白充電器同樣插腳全入、直立。
9. 連續性：新增 `continuityFromPrev`（上鏡尾幀姿態→本鏡第一動作）；上鏡尾幀係手持充電器，本鏡就要「手持→轉向→對準插孔→推到底→咔→貼實」，禁止上鏡手持、本鏡寫「已插實」；大改姿態時改上鏡末幀或 hard cut 重新起勢。相鄰新角度硬切，不繼承錨（auditFailureDigest S8）。
10. 人物：`handOwner`（邊個嘅手、膚色、袖口）、`costumeLock`（高領／披風花紋／髮冠）、主角面部識別錨點（2–3 個）＋眼部平視順光、背景路人逐人獨立描述不套主角臉、外星人等非人寫自身材質。
11. 空間：家具落地貼牆有影；床頭櫃／枕頭／排插／充電器只在指定檯面，不畫到床上；反打不畫鏡後家具；場景錨只用 `SCxx_CAM_A/B` 寫實空景，微縮模型／白模／施工圖／equirect 永不入 refs。
12. 觀眾／銀幕：有銀幕寫 `SCREEN-SIDE LOCK`（角色面向銀幕、起身朝銀幕）＋`AUDIENCE DENSITY LOCK`（全片統一；觀眾 6–8 排背影朝頂端大銀幕，無反向觀眾）；同鏡唔好出現同角色兩個比例分身；越肩前景只給對手／聽者。
13. 節奏：每鏡 ≥1.0 秒；每鏡尾 0.3–0.5 秒仍有呼吸／眨眼／指節／衣角微動；震驚唔寫 `frozen`；0.17s 閃切、溶接中間地板鏡一律刪。
14. 合規：全片無字幕／畫面文字／logo（除非指定）；無警示三角／數據卡／箭頭／∞／二維碼；賣點口語化；無瓦數／快充／絕對詞。
15. `storyboard.md` 加 `## r45 前置避坑表`（見 §5.2）並在 `storyboard.json` 加 `riskFlags[]`。

**G-003 資產**
16. 產品三態圖齊：`PR01`（before_use 直立：兩片平金屬插腳、橙色 USB-C 舌片在朝外端口內、無燈無 logo 無字、無銀邊／彩點）、`PR01_WALL`（in_use：白面板薄邊＋黑機身貼實、腳全沒入不可見、朝外端面插白插頭、白線向外下彎、無燈無字）、屏幕 UI 參考（after_use：固定白電池框＋綠色或白色閃電，全片同款）。
17. 場景錨（§C-04 五步鏈）：只用審計 PASS 的 `SCxx_CAM_A/B` 寫實空景入 refs；純空景無人物；家具方位同俯視圖；反打不含鏡後家具；16:9 2048×1152。
18. 角色卡：主角全景＋臉錨；髮型／服飾／領口／鬍鬚／疤痕／體型不可改；非人角色寫材質；路人只文字描述、不生成角色卡、不餵主角參考。

**G-004 提示詞與交付前自檢**
19. 逐鏡照 §2 選鎖：人類鏡 2.1＋2.14 尾幀微動；產品鏡 2.3（in_use 用新句）；名牌／切點／口號 2.9；發熱／阻燃 2.10；微觀 2.11；屏幕 2.12；字母數字 2.13；每鏡 `overall_soundscape` 三層（無台詞也有環境底噪）；正向只寫要什麼、禁物只入 np。跑 `g-check-prompts.mjs`（**G4-G18 與 G4-G19 必須 PASS**）。**r46 新增**：G-004／segments 全部鏡 `chain:false`；牆插 in_use／after_use 只引 `PR01_WALL.PNG`，手持／拔出用 `PR01_HAND.PNG`，任何鏡不准引 `PR01.PNG` 直立資產圖（含文字與插腳）。
20. **Step 1Z 交付前 20 項自检（抽帧＋聽看）**——Step 1Z 跳 T-008 Gate 不等於唔检；以下任一 FAIL 先回改 G-002/G-003/G-004 重抽，確認 PASS 才發「劇本審計版」：
   - ①開場逐人首登單人＋每鏡 ≤1 名牌？無三主角同框齊報名？
   - ②名牌不遮臉／頭飾／產品；非首登鏡無多餘名牌？
   - ③牆插：插腳全沒入零外露？只見白面板薄邊＋黑機身？白插頭插朝外端面？白線向反方向（離牆）再下彎？無橙／紅光點、無燈、無 logo？
   - ④產品狀態正確（before/in/after 互斥）？牆插鏡無直立產品圖污染、無殘腳？
   - ⑤手持→插入動作：手真握、插腳對準、推到底「咔」、背貼面板，不是平移懸浮？
   - ⑥產品不遮口鼻／臉／口型；字幕不遮產品？
   - ⑦全畫面只有指定部數充電器？拿走後展示座／檯面保持空、無手機白線 icon 長返？
   - ⑧屏幕 UI 每鏡同款？充電圖標固定（白電池框＋閃電，無藍光環／∞／數據卡／警示三角／亂碼）？
   - ⑨主角臉每鏡可辨（不細、不逆光、不背對）？每人同臉同造型？服裝領口無漂移？非人角色自身材質（非瓷器／非人類膚）？
   - ⑩背景路人各自真實臉、不盯鏡頭、不複製主角臉？
   - ⑪微觀鏡主角正常比例（POV／放大），無縮小版小人、無同鏡分身？
   - ⑫發熱／阻燃鏡是橙紅輝光＋熱浪，無火焰／濃煙／電弧？
   - ⑬畫面無微縮模型底座／俯視視差／tilt-shift 假感？
   - ⑭末幀持續微動（無靜幀／蠟像感）？
   - ⑮半句切鏡：說話人半句即切純聽者、後半畫外；聽者鏡無說話人手指／衣袖／道具？
   - ⑯畫外音歸屬正確、聽者／無台詞鏡嘴閉、說話人口型同步？
   - ⑰口號拆句首字到收字 ≤5.0s？中間無無關鏡？無台詞重複／自己同自己說話？
   - ⑱每鏡有環境底噪／音效、無 >0.3s 異常靜音、無削波（−14 LUFS／≤−1.0 dBTP）？
   - ⑲字幕／名牌出現時段正確（不早退、不中段消失）、逐字無錯字／繁簡一致？
   - ⑳結尾 CTA 是最後一句／最後一鏡？無多餘 slogan 鏡、無明顯拖時間廢鏡？
   - 自检记录写入 `G-004/preflightReport.md` 或 `T-007`：逐項 PASS／FIXED＋鏡號＋抽帧秒數；未留檔視為未自检。
   - **r46 追加必检（2026-12-28）**：㉑ 每鏡 frame 0 與上一鏡尾幀係真新鏡（非 2–12 幀漸變／名牌殘留／上一鏡角色或場景）；`shotConcat` 首錨只清到 8 幀硬切，清不到漸變 morph 或身份疊影，必須 `chain:false` 重抽該鏡；㉒ 牆插鏡 refs 用 `PR01_WALL.PNG`、手持用 `PR01_HAND.PNG`、零 `PR01.PNG`；如鏡應在關帝廟／神台／香爐／電子香平板，實際要有廟宇同神台（唔可是空牆或懸浮平板）；㉓ 油燈／燈具鏡起始狀態同上一鏡尾幀接得上（B4 全熄、B5 先全熄再鏡內齊亮），唔可以承接舊已亮狀態。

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

### 5.2 r45 前置避坑表（併入 `G-002/storyboard.md`，逐鏡填）

| 鏡 | 名牌（首登單人？／角色名） | 台詞切點／口號時長（首字→收字 ≤5s？） | 產品狀態（before/in/after）＋朝向（牆插：腳全沒入／朝外端面插線／白線反向） | `continuityFromPrev`（上鏡尾幀姿態→本鏡第一動作） | 人物鎖（handOwner／costumeLock／主角識別錨點／路人特徵） | 屏幕 UI（固定圖示）＋micro/POV（正常比例） | 觀眾／銀幕（screenSide／density） | 尾幀微動（最後 0.3s 動作） | 發音／音效（pronunciation／soundscape 三層） |
|---|---|---|---|---|---|---|---|---|---|
| S01（示例） | 周瑜首登、單人、名牌「周瑜」 | — | — | — | C03 周瑜；眼部平視；黑金戰袍 | — | — | 嘴角冷笑、呼吸、衣角微動 | 掌拍木案「啪」＋江風 |
| S12（示例） | 無名牌 | — | PR01 in_use（插的動作鏡）：手持→轉向→對準→推到底→咔→貼實；腳全沒入 | 上鏡尾幀：手持充電器、白線連朝外端面 → 本鏡第一動作：握緊轉向 | C02 關羽手（棗紅膚、深綠袖口）；粗大手 | — | — | 拇指仍按住、呼吸 | 推入「咔」＋木柱環境 |
| … | … | … | … | … | … | … | … | … | … |

**勾選項**：NAME-LABEL｜REACTION-CUT｜CLIMAX-TIMING｜WALL-PLUG（r45 朝向）｜PRODUCT-STATE｜CONTINUITY-PREV｜HAND-OWNER｜COSTUME-LOCK｜LEAD-ID｜REALISM｜HEAT-GLOW｜MICRO-POV｜UI-ICON｜SCREEN-SIDE｜AUDIENCE-DENSITY｜END-MOTION｜PRONUNCIATION｜SOUNDSCAPE。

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

### 6.1 r45 追加 10 問（G-15s／Alien／fullPower 退回前檢）

1. 是不是逐個主角首登單人主體＋每鏡最多 1 個名牌？有無三主角同框齊報名、或名牌遮臉／頭飾？
2. 「唔好——問！」類半句切鏡，是否尾音未落即切**純聽者**、後半畫外音、聽者鏡零說話人手指衣袖道具？
3. 口號／高潮拆句由首字到收字是否 ≤5.0 秒？中間有無塞無關反應／產品／路人鏡？
4. 牆插 in_use 是否用 §2.3「朝外端面」新句：插腳全沒入、背貼面板零縫、垂直牆面向外、白插頭插朝外端面、白線反向向外下彎？有無「bottom port／底部接口」舊錯詞殘留？
5. 正向提示詞有無出現 `橙紅舌片／orange-red tongue／red-orange dot／prongs／light strip`（牆插靜鏡）會召喚光點／殘腳的禁色禁物？是否全部只放 negative？
6. 上鏡尾幀姿態＝下鏡第一動作？有無上鏡手持充電器、下鏡直接寫「已插實」？插入動作有無寫「轉向→對準→推到底→咔→貼實→腳不可見」？
7. 發熱／阻燃鏡是否只寫橙紅輝光＋熱浪＋表面微軟化，無火焰／濃煙／電弧／明火？
8. 手機／平板充電 UI 是否全片逐字同款（白電池框＋閃電；無藍光環／∞／數據卡／警示三角）？所有畫面是否零亂入文字／logo？
9. 外星人／非人角色是否寫自身材質（非瓷器非人類膚）？主角服裝領口／披風／手部膚色袖口有無逐鏡 `costumeLock`／`handOwner`？有無縮小主角／同鏡分身？
10. 有無檢查 `overall_soundscape` 每鏡三層、無台詞也有底噪、−14 LUFS／≤−1 dBTP 不削波？字母數字台詞有 `pronunciation`＋`Pronunciation lock`？Step 1Z 交付前有無跑完 §4.7 20 項自检並留檔？

### 6.2 r46 追加 10 問（影院版《滿功率充電器》v3.18 專案沉澱，2026-12-29）

> 完整重抽事件表／根因／預防見 `auditFailureDigest.md` §10；此處是生成前快速自檢。

1. **角色鎖**：每鏡 refs 有本鏡在場角色 `Cxx`＋`Cxx_FACE`（最新版）？有舊四視圖殘留？角色鎖缺＝不要生成。
2. **影院空間鎖**：影院鏡有 `SCxx_BLOCKING`／`SCENE_BLOCKING_LOCK`＋`SCREEN_<角色>_LOCK` refs？座位由下到上、全員面向銀幕、男主座位、左右鄰座、暖燈走道方向一致？銀幕內只出現指定 C01／C02，不會變白西裝主持？
3. **台詞長度**：可用秒數＝鏡長/24－0.30s；華語 5–5.5 音節/秒；22f 只放 3–4 音節，7–10 音節至少 39–45f；金句／CTA 尾留 0.4–0.6s buffer。有無 9 音節塞 22f 或尾句被截？
4. **說話人鎖**：每句有 `speakerId`、`onCamera/offCamera`、`voiceGender`、`screenLayer`、`listenerLipsClosed`？在鏡聽者嘴唇全程閉合？畫外音不會被聽成女主或畫面路人？
5. **一句一發聲**：同鏡只有一個說話人；無「畫外男主＋畫面男配」被張冠李戴？銀幕內外台詞不對錯嘴型？
6. **動作狀態鎖**：每鏡 manifest 有 `actionState.stateIn/stateOut`？相鄰鏡 `prev.stateOut == next.stateIn`？有無重複起身／已站再起／走道位置跳？A10 類四拍「起身→借過→轉身→小跑上左樓梯」有寫幀位或交上一鏡？
7. **無台詞鏡**：台詞欄空時提示詞有 `no spoken dialogue`、負面列 `speech/talking/lip movement`？動作動詞單一（`jog` 非 `walk`）？有計畫跑 ASR 查幻聽？
8. **鏡別可讀性**：關鍵句／讀情緒／認男主用中近景或特寫？A8 類不被放遠到看不清嘴型？長鏡每 12–18f 有動作進展、尾幀唔好靜止？遠景只作環境／走位？
9. **複雜走位**：A10 類多步離場／上樓梯在首次一采前就有白模 previz 作 `<Video 1>`？不是重抽多輪才補？
10. **後期三律**：facefix 只作可選且先單鏡 A/B 對照角色錨圖，變形／不像就回退未修母版；T-009 先查所有 `R-*` 原片有無 BGM，無 BGM 默認保留原聲並可直接 copy 已批准超分母版作 `final_master.mp4`；AI 封面逐項對照角色參考（尤其眼鏡有無／配件／產品數量），9:16 不可裁 16:9，須專用橫版背景＋合併 manifest。

---

## 7. 機檢落地（g-check-storyboard／g-check-prompts；r45 新增）

| 機檢 ID | 規則 | 腳本 |
|---|---|---|
| G2B-G10 | 逐個角色首登單人主體才准名牌；同鏡 ≤1 個角色名牌；角色名只可等於 `onScreenText` 且只在首登鏡出現一次；`subject` 只屬該角色；對白含字母／數字或 `pronunciation` 缺欄即 FAIL | `g-check-storyboard.mjs`（全部 G 技能同步） |
| G4-G18 | 每鏡有 on-screen text／名牌政策句；`onScreenText` 逐字出現於 prompt；首登角色名牌有 `first-appearance name label` 句；非名牌鏡無 `first-appearance name label`；牆插 in_use 鏡必含「貼牆零縫＋垂直牆面向外＋朝外端面＋白線由朝外端面向外／反方向＋無指示燈」五要素；牆插靜鏡正向禁 `two prongs`／`orange-red tongue`；含 pronunciation／字母數字台詞須有 `Pronunciation lock`；正向禁縮小主角詞 | `g-check-prompts.mjs`（全部 G 技能同步） |

> 機檢是底線；§4.7 20 項抽帧＋聽看自检仍必須做，並寫入 `preflightReport.md`／`T-007` 留檔。

---

## 8. 變更記錄

- **r44（2026-12-27）**：初版；來源＝`douyin-7720481542534991138` 21 鏡 T-007／T-008 退回＋用戶反饋＋r42／r43 真人感審計；建立 §1 問題總表、§2 八組鎖、§3 黑名單、§4 各步前置職責、§5 避坑表、§6 自檢 12 問。
- **v2.0／r45（2026-12-27）**：合訂升級。新增來源：`kuFeiShaCharger/g15sTest` G-15s 劇審版 v1–v5 用戶退回＋v5 抽帧（名牌逐个首登／半句切鏡純聽者／口號 ≤5s／牆插朝外端面／正向禁色粉紅象／尾幀錨衝突）；`alienScience60sV2`、`alienScience60s` T-008 auditFindings／feedbackPlan；`fullPowerCharger` T-008 auditReport（主角識別／銀幕方向／觀眾密度／尾幀微動／長鏡）；`auditFailureDigest.md` v1.1。新增 §1.H 跨項目表、§2.3 牆插修正版（**廢止 r44「bottom port／底部接口」錯寫法**）、§2.9–2.14 鎖句、§4.7 各步補強＋Step 1Z 20 項交付前自检、§5.2 避坑表、§6.1 追加 10 問、§7 機檢 G2B-G10／G4-G18。同步 16 份鏡像＋12 個 G 技能 SKILL／promptSpec／optimization 文檔＋2 個 g-check 腳本；G-15s SKILL.md 新增 r45 鐵律段。
- **r46（2026-12-29）**：來源＝`fullPowerCharger/douyin-7689800214299236303` 影院版 v3.1–v3.18 全部重抽（A21 截斷、A8 台詞誤配／近景、A12 幻聽、A17 畫外女聲、A6 9 音節塞 22f、角色鎖全片重跑、影院五鏡／銀幕內容漂移、A9／A10／A12 重複起身、A10 多輪離場改台詞方向、A10 白模 previz 才 PASS）；新增 §6.2 追加 10 問；facefix 變形回退、BGM 0 號決策、封面眼鏡與 16:9 專用背景同步寫入 `auditFailureDigest.md` §10、T-telaPipeline 規則與後期指南；全量覆蓋 17 份鏡像。
- **r47（2026-12-31）**：來源＝四項目並行「審計完成但一直卡／繼續通知亂發／審計會話刪唔到／母版唔重拼」。新增 §G2 自動化鏈路故障 AUTO-1～AUTO-6 與「只信磁碟客觀產物」鐵則；同步改 `continueWatch.mjs`（SEND 標記＋reconcileSent＋未收尾不疊發＋失敗不算已發＋同簽名 3 次上限）、`cliWatchdog.mjs`（兩段採樣防誤殺）、`reconcileQueue.mjs`（規則 4 findings→audit 回寫）、`auditSession.mjs`（findingsAllDone／done_orphan／spawn 收尾合約）、`autoFinish.mjs`（拼母版前刷新完整性報告）、`shotConcat.mjs`（硬閘大小寫不敏感＋sha 小寫比較＋錯誤訊息補 verdict/fails）。
- **r48（2026-12-31）**：來源＝用戶追問「**為什麼還未生成完成，就會發送繼續的？**」（漁兵衛「醫生救食物」06:12 誤催，而 `36b75b92` 30 鏡整段重跑當時 running 74%），再加兩條硬要求「**真的生成，完成時才發送**」「**已經過期的必須要有標注**」。新增 §G2 AUTO-9（未生成完就發「继续」）＋AUTO-10（`autoAudit.hold` 只有半邊生效）＋AUTO-11（`done` 唔等於真生成完）＋AUTO-12（作廢／過期無標注）；`continueWatch.mjs` 新增 `telaActiveJobs()`（TELA 佇列＋提示詞指紋雙判據認領 job 歸屬）、`shotReallyProduced()`（job completed ＋ mtime ≥ startedAt−10min ＋ 無 voided）、`evaluateStall()` 加「佇列仍有本分支 job → 仍在生成不發」、`decide()` 讀 `autoAudit.hold` 建 `holdStagesAuto` 並過濾候選／封住 stall 催促、過期 hold 自動寫 `expiredAt`、新增 `jobs` 診斷指令；`reconcileQueue` 規則 2 改以 `startedAt` 為下界且 `voided` 不入候選；新增 `stageState.mjs`（`void`／`expire-holds`／`list`）與共用模組 `telaActivity.mjs`。鐵則補「『有沒有在生成』一定要問 TELA 佇列」「`done` 要同 job 交叉核對」「作廢／過期必須留標注」「暫封必須兩邊都讀」。
## AUTO-13｜doubao CLI 係單實例：審計會話「一鏡一會話」並唔等於可以真並發（2026-12-31 漁兵衛事故）

**症狀**：二采 30 鏡已真出片並回寫 done，但原對話一直收唔到帶鏡號副本；`sessions.json` 見到 A2／A5／A6 多條 `running` 但 `auditConv` 係 null，`auditSessions.log` 寫 `auditConv=未抓到`；`T-008\shots\*_second\auditFindings.json` 長時間 0/30。

**根因**：第一個審計 turn（A1）未結束時，第二個 spawn 只會回「未抓到」——CLI 同一時間只跑得一個 turn。舊邏輯仍然逐鏡 spawn（A2、A3…A6），於是：①起唔到會話；②每鏡留低一份 `autoAuditTask_*.md` 同 unbound 記錄；③10 分鐘後硬閘失效又再開一次 → 空轉幾小時，用戶側就係「審計卡住、副本永遠唔發」。

**修正**：
1. `auditSession.mjs` spawn 抓唔到會話 → `status='unbound'`（附 `unboundWhy`），唔再寫 `running` 佔硬閘。
2. `autoFinish.mjs` 逐鏡 spawn：第一鏡失敗即 `break`，唔再為其餘鏡白開。
3. `autoFinish.mjs` 起唔到會話 → `status='spawnFailed'`，退避 15 分鐘再試，唔會每 2 分鐘重開。
4. 已存在的 unbound／無 conv 記錄一律標 `failed` ＋ `failedWhy`（用戶要求：過期／作廢必須標注），唔留低「睇落仲 running」的假狀態。

**教訓**：判斷「審計有冇在跑」唔可以只睇 `sessions.json` 的 `running`；要 `auditConv` 非空，並以 `T-008\shots\<code>_<stage>` 內檔案 mtime 佐證（今次 A1 在 07:50 寫 `lipSyncGate_..._preview.json`，證明佢真做緊）。

## AUTO-14｜「原對話批審」閉環（2026-12-31 用戶最終定案：**全自動，腳本只發純「继续」**）：生成完成→原對話發一次「继续」→一次過審全部未審鏡→**全 PASS 直接拼母版＋發帶鏡號副本＋報告／有 FAIL 改上游＋同一個 shotQueue 任務重抽**→重抽出片後腳本再發「继续」（T/Z/R/G 全系列）

**流程（最終版，2026-12-31 r52）**
1. 某階段全部鏡真正出片（`evaluateGenComplete()`：逐鏡 `shotReallyProduced()` 全過，`genDone:true`）→ `continueWatch` 在原對話發**一次純「继续」**（signature = `<stage>-<hash(鏡號|jobId|frames|finishedAt)>`，同一簽名只發一次；**唔發**任何階段提示／一次过审提示／FAIL 提示／交付提示／stall 提示）。
2. 原對話收到「继续」即**同一輪內全自動**：T-008 一次過審全部未審鏡（不分批、不限鏡數，`auditFindings.json` 全部落檔）。
3. **全鏡 PASS** → 原對話直接 `shotConcat --stage <stage> --segment all` 拼母版 → 自己發**帶鏡號副本＋`T-008\gate\<stage>\gateReport.md`（＋代表 auditReport.html）**＋`gate.mjs deliver`（發送五步見 SKILL 鐵則 22⑧）。**唔使、亦唔會**等系統再發多一條「继续」。
4. **有 FAIL** → 逐鏡整理 `auditFindings.json` 問題（哪一幀／什麼錯／根因）→ 改上游（promptFile／negative／白模／refs／分鏡）→ **同一個** `shotQueue --stage <stage> --code <全部FAIL鏡，逗號分隔> --force` 任務一次過重抽 → 提交後該輪可結束；重抽出片後簽名變 → `continueWatch` 自動再發「继续」→ 回 2 再審。
5. 唔再新開審計會話（`autoFinish` 批審模式下交 continueWatch；`--spawnAudit` 才保留兜底）。

**r52 同時修復（continueWatch 只發「继续」嘅落地改動）**
- `evaluateStage` 之後新增 `evaluateGenComplete()`（全部鏡 `shotReallyProduced().ok` → `genDone`）；`evaluateBranch` 增 `gen:{}`；`decide()` 刪走 completed／stall 全部分支，只揀 `genDone` 嘅階段 + script/final，`!sentHas(signature) && !hold && !delivered` → 節流 `minGapMinutes`（預設 10）→ 同簽名 ≥3 次失敗停手 → `action:'send'`，prompt 固定 `cfg.prompt || '继续'`。
- **每次發送獨立日誌檔** `T-007\continueWatch.<at>.log`（`entry.logFile`）：舊版全部 CLI 輸出＋SEND 標記擠落同一個 `continueWatch.log`，上一條 turn 仲跑緊時（`cmd >>` 鎖檔）標記 append 靜默失敗＋新 cmd 重定向開唔到檔 → CLI 從未啟動但 sent 已記 spawned → 永遠「已發過 → 不重發」（2026-12-31 偷電 20:17–20:21 四條 spawned 事故）。`reconcileSent()` 改讀 `entry.logFile`，讀唔到／空白 >5 分鐘 → 標 `failed`。
- `liveResumeProc()` regex 改 `--resume["\s]+"?<id>`（VBS 俾每個參數加咗引號，舊 `--resume\s+"?` 永遠 match 唔到 → 恒 null）；`cmdRun` 真傳 `busyProc = liveResumeProc(cfg.conversationId)`，原對話有 `--resume` 進程時唔標 `stuck`、唔重發。
- **只要 TELA 出片就必須發「继续」——幀數差（少幾多都好）一律係 T-008 審計嘅事（2026-12-31 草船借箭 g15sTest 事故＋用戶最終定案）**：事故：TELA 超分尾部截斷（job 758010b1 輸出 1360 幀 vs 分鏡合計 1362）→ ①臨時守護 `T-007\bg\upscale_watch.mjs` 用嚴格相等拒回寫；②`reconcileQueue` 規則 3 的 `upscaleInput` 只認 `T-007\segments\A_second.mp4`，而 shotQueue 實際送 `T-007\A_second.mp4` → 配唔到 job → upscale 31 鏡長期 pending → continueWatch 見 0/31 唔發「继续」。**用戶最終口徑（2026-12-31 21:50）：「只要 TELA 視頻完成生成後，必須要在原對話中發送繼續，少了多少幀也好，什麼也好，都是審計的工作。」** 全鏈修改：①`reconcileQueue` 規則 3 同時認兩條路徑＋`segmentStages[seg].upscale.jobId`；`fitFrames` 取消容差上限（只要讀到有效幀數就按比例貼合），全規則（逐鏡超分／整段二采／批量重抽／孤兒 job／pendingRetake）唔再以「超出容差」skip；②`shotQueue` 一采/二采/超分/批量/單鏡重抽：幀數差一律唔 throw／唔標 failed，照交付（整段按比例貼合切鏡；TELA 已切好嘅 shotOutputs 照收），`applySegmentStageToItems` 唔再因幀數差 throw，`buildSegmentMaster` 母版幀數差唔再 throw；③`shotConcat` 逐鏡以檔案實測幀數拼接（唔再因 ≠ item.frames 而 fail）；`storyboardCoverageCheck` 母版幀數差由 FAIL 降為 warning（鏡數／鏡序／缺鏡仍然硬閘）；④`continueWatch.decide`：pending 只睇「genDone＋簽名未發過」，唔再被 autoAudit.hold／`delivered`／minGap 攔（minGap 預設 0）；⑤`reconcileQueue` 加 `T-007\.reconcile.lock` 互斥（continueWatch 每分鐘 run 同 autoFinish scan 都會 spawn，兩支同時切分會刷新 finishedAt 改簽名→重複發「继续」）。

**今次同時修掉的三個「假卡住」真因**
- **dry-run 當成已發**：`sentKeys` filter 原本係 `s.dryRun || s.status === 'dry-run' || …` → 試跑一次 dry-run 就永久壓住真實發送。已改為 dry-run 一律唔算已發。
- **審計檔案當成「仍在活動」**：`latestActivityMs()` 掃 T-007/T-008/T-009 全部檔案，審計代理一路寫證據／findings → `quiet` 計時一路被重置 → 「继续」永遠發唔出。已改為**只認 `.mp4`**（真正生成產物）。
- **未真正出片就整段靜默**：`evaluateStall()` 原本一見 `shotReallyProduced` 不過就 `return stalled:false`（原對話永遠冇通知）。已改為記入 `badShots`（原因照寫）→ 通知照發並講清邊幾鏡過期／作廢、其餘正常鏡照審。

**其他**
- `auditSession.mjs` spawn 抓唔到會話 → 記 `status='unbound'`（附 `unboundWhy`），唔再寫 `running`；`autoFinish` 逐鏡 spawn 遇第一鏡失敗即 `break`；起唔到會話記 `spawnFailed` 退避 15 分鐘。
- CLI 單實例：第一條 auditor turn 未收手時，第二個 spawn 只會回「未抓到」；實測 07:38–07:54 連開 A2/A5/A6 全部空轉。

---

## AUTO-15｜「已審 FAIL」被當成「未審」→ 本批 5 個名額永遠唔換 → 簽名下鎖 → 系統永遠唔再發「继续」（2026-12-31 爆炸一采事故）

**症狀**：爆炸一采 26/26 已出片、T-008 已逐批審完（19 PASS／7 FAIL：A4Q、A4R、A4B1、A4B2、A4B3、A4B4、A5），`watch.log` 卻一直寫「缺口已發過（stall-first-49234fc6ec）→ 不重發：7 鏡未審計（本批 A4Q…A4B3）」，原對話收唔到下一條「继续」。

**根因**：`evaluateStall()` 原本 `pendingAudit` = **所有 `shotAuditPassed()===false` 的鏡**，即係「已審但 verdict FAIL」同「根本未審」混為一談。已審 FAIL 嘅 5 鏡永遠留在 `pendingAudit.slice(0, 5)` 裏面 → 本批鏡號唔變 → stall 簽名（由本批鏡號算出）唔變 → `sentHas(signature)` 咬住「已發過」→ 唔再發通知，後面未審嘅鏡亦永遠冇人審（等於永久卡死）。

**修正（`continueWatch.mjs` `evaluateStall()`）**：
1. 逐鏡分三類：`pass`（`shotAuditPassed` 真）／`fail`（`auditFindings.json` verdict 含 FAIL，或 `stages[stage].audit.status==='failed'`／`verdict` 含 FAIL）／`pending`（兩者皆無）。
2. `pendingAudit` **只放 pending**；`failedAudit` 另列。
3. stall 簽名加入 `failedAudit`：`stall-<stage>-hash(batch|latestShotMs|badShots|failedAudit)`，本批落檔→批次變→簽名必變→自動接下一批。
4. 文案分開講：
   - 仲有未審 → 「本輪只審這 N 鏡…（另已審 FAIL：…，不用再審，要重抽）」；
   - 全部審完、有 FAIL → 「已全部审完：PASS x／FAIL y（codes）。請把 FAIL 嘅鏡重抽（`shotQueue --code <鏡號> --stage <stage> --force`）；重抽出片後系統會自動再發『继续』叫你審；重抽完成前唔好拼母版」；
   - 全部 PASS 但母版未拼 → 原本重拼提示。
5. 重抽時 `shotQueue.supersedeAudit()` 會把舊 `auditFindings.json` 改名為 `auditFindings.superseded.v*.json` → 該鏡自動變返 `pending`，唔會俾舊 FAIL 咬住。

**教訓**：任何「已審但唔過」嘅狀態都唔可以同「未審」擺喺同一個 pending 清單；簽名／節流鍵一定要跟「真正會變嘅狀態」（本批鏡號）而唔係「全部未 PASS 鏡」。

**同日追加修正（用戶追問「A4B4、A5 不是未審嗎」）**
- 爆炸 7 個重抽鏡入面，A4Q～A4B3 係 08:21–08:23 真・新審（FAIL）；但 **A4B4、A5 目錄裡的 `auditFindings.json` 係 03:44:33 舊片結論**（重抽 07:42 出片之後冇被 supersede），本來屬「未審」。第一版分類只睇 verdict 就當 FAIL → 誤報「7 鏡 FAIL」。
  - 已加**新鮮度閘**（同 `reconcileQueue` 規則 4 一致）：`findings mtime + 2000ms >= 片 mtime` 才算「對得住當前這條片」嘅審計結論；早過條片＝舊結論 → 當 `pending`（未審）。修正後：pending＝A4B4、A5；failed＝A4Q、A4R、A4B1、A4B2、A4B3。
- **`readTail()` 60KB 太細**：一個批審 turn 嘅 CLI 日誌可達 160KB+ → `[continueWatch <at>] SEND` 標記跌落窗口外 → `reconcileSent()` 搵唔到 mark 直接 `continue` → 條記錄永遠 `spawned` → `lastSendUnsettled()` 咬住「上一條未收尾，唔疊發」15 分鐘（爆炸 00:29 條 turn 其實 50 秒就 `cli_task_finished code=internal_error`「The response was interrupted and is incomplete」）。
  - 已改 `readTail` 預設讀最後 4MB；00:29 條即標 `failed`，08:33:04 補發正確版「只審 A4B4、A5；另 5 鏡已審 FAIL 要重抽」。

**AUTO-16｜T-008 FAIL → 先整理审计问题 → 修正上游 → 再重抽（2026-12-31 用户定）**
- 旧版 `continueWatch.mjs` stall 分支在「全部审完、有 FAIL」时只写「请把 FAIL 的这 y 镜重抽（shotQueue 单镜 --code … --force）」，原对话照做就会用同一句提示词／同一份白模／同一批 refs 直接重抽，撞运气、同类 FAIL 重复发生（爆炸 A4Q／A4R／A4B1–B4／A5 就是例子：粉雾时序早 2 帧、粉雾形态「绒球状」非干粉、A4R 音频电平、A4Q／A5 嘴形早开）。
- 已改文案（两个分支）：batch 分支的 failTxt 写「要先整理审计问题、修正上游后再重抽」；FAIL-only 分支改为三步顺序：
  1. 逐镜整理 FAIL 镜 `auditFindings.json`／`auditReport` 的问题（哪一帧、什么错、根因），汇总「FAIL 问题清单＋根因」；
  2. 按根因修正对应上游（提示词 promptFile／negative、白模 previz、refs／站位锁、分镜／台词等，改完要过白模审计／提示词闸）；
  3. 上游修好后，才用 `shotQueue 单镜 --code <镜号> --stage <stage> --force` 提交重抽 TELA job；并把「问题清单＋改了哪些上游文件」写回本对话。
- 与 SKILL 铁则 17（「任何 T-008 FAIL 修复时，先改上游对应栏位／锁句再重抽，不得只重抽同一句撞运气」）一致；`autoFinish.mjs` 的批审兜底消息同样走这条流程。
- 生效检查：`node --check continueWatch.mjs` → `continueWatch.mjs status --folder <branch>` 的 stall prompt 含「不要立刻重抽」「修正对应上游」。

**AUTO-16 追加（2026-12-31「所有 FAIL 镜用同一个任务一次过重抽，不要逐镜」）**
- 爆炸 r87 的教训：原对话收到 FAIL 提示后先用 `for %%C in (...) do shotQueue --code %%C --force` 逐镜提交，变成 7 个独立 job（其中 1 个还卡未开始、要取消重来），用户明确纠正：**所有 FAIL 镜在审计完成后必须用同一个任务（同一个 Tela storyboard job）一次过重抽**。
- 已改 `continueWatch.mjs` FAIL 分支第 ③ 步（一采）：「全部 N 镜用【同一个】shotQueue 任务一次过重抽：`shotQueue --stage first --code <全部 FAIL 号，逗号分隔> --force`（会合成 1 个 Tela storyboard job、每镜 chain:false；禁止逐镜分开提交、禁止 1 镜 1 个 job）」；batch 分支的 failTxt 与 badShots 提示同样写明「用同一个 shotQueue 任务一次过重抽（--code a,b,c --force，逗号分隔），不要逐镜分开提交」。二采／超分暂只支持同一命令逐镜提交（shotQueue 的批量合并 `canBatch` 只限 stage==='first'），文案写「用同一个命令一次过提交」。
- 工具事实：`shotQueue.mjs` `--code` 用逗号分隔多镜；`canBatch = stage==='first' && !temporal && !--noBatch && !--firstFrame && !--lastFrame && eligible.length>=2` → `generateRetakeBatch` 合成同一个 job（超 32 镜才按 `partitionShots` 切多个），完成后按各镜 frames 拆回独立片段；单镜／--temporal 才走逐镜路径。

**AUTO-17｜TELA storyboard job 完成但輸出喺 TELA_HOME\outputs\（唔係 T-007\）→ reconcile 冇回寫 → continueWatch 誤判「32 鏡過期／作廢」→ 誤發重抽（2026-12-31 草船借箭 g15sTest）**
- 現象：二采整段 job `fd560707` 11:39:53 已完成（32 鏡，`D:\Los-TELA-WebUI-Windows\outputs\fd560707…mp4`＋已切好 `_shot_01..32.mp4`），但 `shotQueue.json` 仍 32 鏡 pending、`segmentStages.A.second.status='running'`、`jobId=null`；15:03 continueWatch 發「32 鏡片段過期／作廢（未 done 或檔案不存在）…需重抽」。
- 根因：① `reconcileQueue.mjs` 規則 2c 只認 `T-007\<jobId>.mp4`，TELA 實際放 `TELA_HOME\outputs\<jobId>.mp4`（同埋逐鏡 `_shot_NN.mp4`）→ `if(!existsSync(out)) continue` 靜默跳過 → 永不回寫。② 同日 11:41–15:02 `continueWatch.mjs` 因 `badShots` 未定義（應為 `s.badShots`）拋 ReferenceError 停跑，全部分支斷監。
- 已修：規則 2c 加讀 `outputs\<jobId>_shot_NN.mp4`（數量＝段鏡數就逐鏡 copy 去 `T-007\<code>_second.mp4`、寫 markDone）；`--dry-run` 後實跑，回寫 32/32 二采 done、段 A 二采 done（fd560707，1401 幀）。
- 教訓：誤發嘅「重抽」**「继续」原對話會當真**——15:03 條 turn 真係執行咗 `shotQueue --stage second --auto --force`，15:07:09 交咗整段重抽 job `f6dce04a`（32 鏡 queued）。所以一發現誤判要即刻 kill 埋該 turn 嘅本地子進程；job 已排隊按 TELA 鐵則 15 唔可自行 cancel，要問用戶授權（今次用戶批准，由用戶經 TELA 介面手動取消 → cancelled；代理不得自行呼叫取消 API）。另外條誤發 sent 記錄要手動改 `status:'voided'`，否則 `lastSendUnsettled` 會擋住下一條真「继续」。
- 檢查：`node reconcileQueue.mjs --folder <branch> --dry-run` 要見「用 TELA 已切好逐鏡輸出回寫…」；回寫後 continueWatch 會發「二采已全部出片。本轮 T-008 一次过审这 N 镜（全部未审镜，不分批…）」。

**AUTO-18｜單鏡二采重抽 job 完成但 shotQueue 冇記錄（提交進程中途死）→ 新片永遠唔回寫、舊 FAIL 一直被當「已重抽」→ 原對話收唔到繼續（2026-12-31 漁兵衛 A23）**
- 現象：漁兵衛原對話 09:27:29 執行 `T-007\bg\retakeA23_second.cmd`（`shotQueue --stage second --code A23 --force`）提交單鏡重抽 job `793dc892`（created 01:27:31Z、started 05:07:40Z、finished 05:12:46Z＝本地 13:12:46，39 幀，輸出 `TELA_HOME\outputs\793dc892…mp4` 649KB）；但 `shotQueue.json` 完全冇記錄（A23 second 仍指向舊 `36b75b92`、audit done verdict=FAIL），continueWatch 見「1 鏡已審 FAIL 待重抽」但同簽名已發過 → 由 09:27 到 15:17 兩個鐘冇再發繼續。
- 根因：`shotQueue.mjs` 單鏡重抽係 `runTela()` 阻塞等到完成之後才 `saveQueueState`（L838 設 running、L864 save）→ 提交進程喺等待途中死（09:27–13:12 之間）→ jobId/status 從未寫入 `shotQueue.json`；`reconcileQueue.mjs` 規則 2 只認 `cur.jobId`（舊 job）→ 永遠唔會認領新 job。
- 已修：`reconcileQueue.mjs` 新增**規則 2d：孤兒單鏡重抽 job（二采）**——判據：job completed、shots ≤ 1、非超分；`request.canvas||request.secondPassInput` 正規化後**精確等於**本 branch `T-007\<code>.mp4`；`job.finishedAt` 晚過現有 `<code>_second.mp4` mtime；輸出檔（`outputs\<outputFilename>` 或 `T-007\<jobId>.mp4`）存在且 `probeFrameCount` 等於 `item.frames`（± framesTolerance）；該鏡二采 auditFindings 唔係 PASS（或 findings 舊過成片）。命中 → copy 去 `T-007\<code>_second.mp4`、`markDone(item,'second',{jobId, origin:'perShot', reconciled:'orphanPerShotSecondJob'})`（重設審計 pending）。用精確全路徑防跨分支：g15 嘅 A23 曾被 canvas 後綴命中，但 frames 39≠22 被排除。
- 驗證：`--dry-run` 漁兵衛命中 1 項，g15／7715／爆炸／女版悟空 changes=0；實跑回寫 A23 second done jobId=793dc892 audit=pending；15:17:27 continueWatch 發「继续：二采已全部出片。本轮 T-008 一次过审这 1 镜：A23…」到原對話（sig stall-second-9f764b4ab2，resume pid 10008）。
- 教訓／待辦：① 同款缺口可能存在於**一采**孤兒單鏡重抽（一采單鏡 FAIL 重抽同樣係單鏡 runTela 阻塞）→ 再見「已審 FAIL 待重抽」但 shotQueue 冇 jobId 時可同法查 orphan job；② 根治：`shotQueue.mjs` 單鏡路徑應該提交 job 後**即刻** `saveQueueState`（記 jobId／status running）再等，唔好等完成才寫（待改）。

**AUTO-18 追加（2026-12-31 r48e／r48f 同日補漏）**
- **r48f 重複回寫 bug**：規則 2d 第一版用 `<code>_second.mp4` 的 mtime 同 `job.finishedAt` 比，但 `copyFileSync` 會保留來源 mtime（13:12:45）早過 job.finishedAt（13:12:46）1 秒 → autoFinish 每 2 分鐘跑 reconcile 都再命中一次（15:18:17 重複回寫、`markDone` 再將 audit reset pending，會打斷進行中的審計，亦令 stall 簽名由 `…9f764b4ab2` 變 `…581e8b2500`）。已修：`curMs = max(mtime, Date.parse(cur.finishedAt))` 且 copy 後 `utimesSync(curFile, now, now)`。修後 dry-run 漁兵衛與 g15 均 `changes=0`。
- **r48e 已發過唔等於永遠唔理**：`continueWatch.mjs` stall 分支舊版一見 `sentHas(signature)` 就永遠 `不重發`——如果原對話嗰 turn 冇真正提交重抽（或提交後進程死、結果冇落地），缺口簽名唔變（無新 mp4／無進程／無 TELA job），系統就永遠靜音（漁兵衛 A23 就係咁卡兩個鐘）。已加：同一簽名「继续」隔 `stallResendMinutes`（預設 60 分鐘；可用 cfg 改）且缺口完全冇變、無 `spawned` 未收尾、同簽名累計 < 3 次 → 補催一次（prompt 尾加「补催第 N 次：上一次「继续」之后缺口完全冇变…如果重抽 job 已经出片但系统未回写，直接用已出的片做 T-008」）。`busyProc`（原對話仍有 --resume 進程）照樣擋；`continueHold.json` 可手動暫停。

**AUTO-19｜新重抽 job 完成後，規則 2 用「舊 jobId」搶先回寫 → 蓋走 pendingRetakeJobId，新輸出永遠唔交付（2026-12-31 醫生救食物 A18 second / job 60a8936f）**
- 現象：醫生救食物 A18 二采重抽 job `60a8936f`（canvas=`T-007\A18.mp4`，單鏡 73 幀）10:11:39Z 完成、輸出 `outputs\60a8936f….mp4` 存在；但 `shotQueue.json` A18.second 喺 10:12:09Z 被寫成 `done / jobId=36b75b92 / finishedAt=10:12:09Z / reconciled=completedJob`，檔案仍係舊配 `T-007\A18_second.mp4`（mtime 2026-12-30T23:04:04Z，sha 同 60a8936f 輸出唔同）。60a8936f 嘅新片從未被 copy、亦無任何 jobId 指向佢。
- 根因（規則順序）：10:00–10:11Z 期間 reconcile 每輪都印「A18：有新 job 覆蓋中，second 不回寫」（`activeCodes` 靠提示詞指紋命中 active job 60a8936f）。10:11:39Z job 完成 → 唔再係 active → 10:12:09Z 下一輪 `activeCodes` 放行；**規則 2（item.jobId 已完成 → 補 done）排在規則 2g（pendingRetakeJobId）之前**，見到 `cur.jobId=36b75b92`（舊整段二采 job，completed）＋舊檔存在 → `markDone` 舊片 → 新 stage 物件冇 pendingRetakeJobId 欄位 → 規則 2g 永遠見唔到 60a8936f。
- 已修（r53，`reconcileQueue.mjs`）：① 規則 2 開頭 `if (cur.pendingRetakeJobId) continue;`（有 pending 新 job → 一律交 2g 按嗰個 job 回寫）；② 規則 1（逐鏡超分按 `upscaleInput` 配 completed job）同樣 `if (cur.pendingRetakeJobId) continue;`（否則重抽超分 job failed 時會被舊超分 job 搶先 done）；③ 規則 2 加 `if (cur.retakeError) continue;`（2g 已標重抽 failed → 唔准用舊 completed jobId 復活舊片）。
- 驗證：`node --check` OK；用 fakebranch 重現（A18.second = running + jobId 36b75b92 + pendingRetakeJobId 60a8936f）跑 `--dry-run` → 輸出「A18 second（pendingRetake job 60a8936f 已完成未回寫）→ done（重設審計 pending）」，唔再揀 36b75b92。
- 教訓：任何「按舊 jobId／舊配對」嘅回寫規則，一律要先讓位俾 `pendingRetakeJobId`；`markDone` 會重建 stage 物件，會清走 pending 欄位。
- 未決：醫生救食物 A18 現時 shotQueue 狀態已被舊片污染（A18_second.mp4 = 36b75b92 舊片、佢 01:06Z 審計 PASS、二采 Gate2 已過、A superscale c3b5899b 正用緊由舊 A18_second 拼出嚟嘅 A_second.mp4）——要唔要補交付 60a8936f 新片（會令 A18 需重審＋A_second 母版／超分要重做）待用戶定。

**AUTO-20｜整段超分完成後 reconcileQueue 被 2 分鐘 timeout 殺掉 → 30 鏡永遠切唔完 → upscale 永遠 pending → 唔發「继续」（2026-12-31 醫生救食物 c3b5899b）**
- 現象：整段超分 job `c3b5899b`（`T-007\A_second.mp4`，1425 幀）15:13:04Z 完成，輸出 1423 幀（差 −2，按定案照切）。reconcile.log 23:34／23:45 兩次見到「段 A：超分輸出 1423 幀 ≠ 1425 → 按比例貼合切鏡照回寫」，但 `shotQueue.json` 30 鏡 upscale 一直 pending、`segmentStages.A.upscale.status='failed'`；watch.log 每輪都係「生成完嘅階段（一采 30/30／二采 30/30）已發過」→ 唔發「继续」。
- 根因：`continueWatch.mjs` L944 用 `spawnSync(node, [reconcileQueue, ...], {timeout:120000})` —— 2 分鐘到就殺 child（連 ffmpeg）；而規則 3 切 30 鏡係逐鏡 ffmpeg 重切（~6–20 秒/鏡，總共 5–10 分鐘）→ 永遠行唔到寫 shotQueue 嗰步。被殺 process 留低 `.reconcile.lock`（只睇 mtime 10 分鐘過期）→ 之後每分鐘都被當「另一個 reconcileQueue 正在處理」跳過 → 10 分鐘後再嚟一次再被殺，無限循環。split 目錄 `_split\reconcile_A_upscale_*` 留下 9／27／30／6 個檔（每次由頭嚟過）。
- 已修（r54）：① `continueWatch.mjs`：reconcileQueue 改 `spawn(..., {detached:true, stdio:'ignore', windowsHide:true}).unref()` 背景跑，唔阻塞 run --all、唔再被 timeout 殺；互斥全靠 `.reconcile.lock`。② `reconcileQueue.mjs`：lock 加 pid 存活檢查（`process.kill(pid,0)`，死 pid 即刻當過期，唔使等 10 分鐘）＋長任務每 60 秒 `utimesSync` touch lock mtime（防被當過期搶跑）。
- 驗證：`node --check` OK；手動 Start-Process 新 reconcile（pid 4524）即接管死 pid 12888 留低嘅 stale lock（lock 內容變 `{"pid":4524...}`），切鏡中。
- 教訓：任何「同步 spawn + 短 timeout」去跑會做 ffmpeg 長任務嘅腳本，都係定時炸彈；鎖唔可以只睇 mtime 唔睇 pid。

**AUTO-21｜失敗任務要自動重新提交（2027-01-01）
- 現象：2027-01-01 03:49Z（本地 11:49）`jobs.json` 持久化 EPERM 令孫悟空 4 鏡批量重抽 job `0974db6b`、偷電 7 子鏡 job `0f2c16d7`（及 02:02Z 孫悟空 20 鏡 job `daf0d799`）terminal failed；之後冇人補跑，流水線停擺。舊 `autoRetry.mjs` 有兩個缺口：① 只掃 `first`／`second` 逐鏡 failed，唔包 `upscale`，亦唔識整段 `segmentStages` failed；② 同一個簽名重投 2 次就永久停手（`first:A1,A13,A29,A4` 喺 00:38Z／03:43Z 用晒 2 次 → 由 11:49 起每 5 分鐘只寫「停手，交原對話判斷」）。
- 已改 `autoRetry.mjs`（TELA-AutoRetry 計劃任務每 5 分鐘照跑）：`STAGES` 改用 shotPlanLib 的 `['first','second','upscale']`；每次失敗（同一失敗 job 指紋＝鏡號＋jobId＋failedAt）自動重投最多 2 次（`--max-attempts` 預設 `2`，`0`＝不限；保留 quiet 300s 冷卻、防重複三查〔狀態／成片 mtime／TELA 隊列提示詞〕、階段閘預檢〔一采白模審計、二采／超分 approval＋逐鏡上一階段 done＋PASS〕）；新增整段失敗重投：`segmentStages[seg][stage].status==='failed'` 且該段全部鏡在該 stage 未 done → `shotQueue --stage <stage> --auto --segment <seg>`（同段已有鏡 done＝自訂子鏡／人工流程，唔自動覆寫）。
- 停手發「继续」：逐鏡或整段重投滿 2 次仍 failed → 停手，並且**必須在該分支原對話發一次純「继续」**（讀 `T-007\continueWatch.json` 的 `conversationId`／`prompt`；沿用 continueWatch 同一方式：UTF-16LE BOM 的 `.vbs` 經 wscript 隱藏跑 `cmd.exe /d /s /c "node run.cjs --resume <convId> -p 继续 --output-format json --permission-mode always_allow"`，寫 `T-007\bg\auto-retry-continue-<convId>-<stamp>.log`）。2027-01-01 修：之前直接寫 UTF-8 `.cmd`，cmd.exe 用系統 GBK 讀令「继续」變亂碼「缁х画」；已改用 continueWatch 同款 UTF-16LE VBS（實測 node argv 收到 `["继续"]`）。`state.json` 記 `stopNotifiedAt`／`stopJobKey`／`stopConversationId`／`stopNotifyLogFile`；同一失敗 job 只發一次（唔會每 5 分鐘重複洗版）；若發送前發現原對話仍有 `--resume` 進程（忙）或發送失敗 → 唔記已發，下輪再試。原對話接手後手動重投再失敗（jobId／失敗時間變咗＝新指紋）→ 自動重置計次，再畀 2 次自動重投＋停手再通知；該簽名全部鏡轉 done／段 done 亦會清走舊記錄。
- 驗證：`node --check` OK；以假分支＋臨時 state dry-run 驗證三條路徑：n=2 未通知 →「已重投 2 次仍 failed → 會停手並向原對話 … 發『继续』」；同 job 已通知 → 只 log 唔再投唔再發；新 job 指紋 → 重置為第 1 次重投。實跑曾提交 shotQueue 批量重抽 job `9b55778d`（4 鏡 598 幀），shotQueue A1/A4/A13/A29 first=running、batchJobId=9b55778d。
- 備註：偷電 7 子鏡係自訂 `subshotRun` watcher 流程（唔經 shotQueue 逐鏡 state），watcher 失敗時會寫 `segmentStages.A.first.status='failed'` 但 A1/A2/A3 仍 done → autoRetry 刻意跳過唔覆寫；呢類自訂子鏡重投仍要由原對話重新提交。用戶明確指示唔做「修正一」（唔喺 continueWatch 加 busy 忙判斷門）。

**AUTO-22｜失敗「合併任務」要任務級追蹤（2027-01-01 孫悟空文戲事故）
- 現象：孫悟空原對話 08:31 提交兩個合併任務——武戲 `e8f2fa95`（9 鏡，completed）、文戲 `daf0d799`（20 鏡／1205 幀，balanced，`failed`：`Could not persist job history: EPERM ... rename jobs.json`）。shotQueue 失敗 rollback 後，16 鏡回到舊 `done`（舊 job `6a9bd02e`／`f15b9be8` 的舊片），只有 A1/A4/A13/A29 留 `failed` → 逐鏡 autoRetry 只睇到 4 鏡 failed，重投 4 鏡兩次（`938ad07e`、`0974db6b`，均 EPERM failed），之後第三次手動再投 4 鏡 `9b55778d`（queued）；完整 20 鏡文戲其實一直未重跑。
- 修法（`autoRetry.mjs` 任務級 v3）：
  1. 任務偵測：讀分支 `T-007\plans\retake_<stage>_*.json`，同 `GET /api/jobs` 的 `failed` job 逐鏡比對（shots 數目、逐鏡 prompt.trim()、frames 全等，`|job.createdAt − plan.generatedAt| ≤ 180s`）；scene 由 job.request 有冇 `knots` 判（有＝action，冇＝balanced）。只追最近 `--task-max-age-hours`（預設 12 小時）的失敗，唔翻舊帳；若全部鏡目前 `done` 且檔案 mtime 比失敗時間新（＋60s）＝已被新片取代，唔當待處理；子集失敗任務（例如 20 鏡任務包住的 4 鏡重投）自動過濾。
  2. 處理：`state.branches[branch].attempts['task:<stage>:<scene>:<codes>']` 計次（預設最多 2 次）；未滿 → `shotQueue --stage <stage> --code <全部鏡> --force --scene <scene>` 整批重投（一采、二采、超分同用；保留 quiet 300s、階段閘、防重複提示詞檢查）；滿 2 次 → 停手並向原對話發一次「继续」。`state.branches[branch].handledFailedJobs[jobId]` 永久標記已處理 failed job；原對話重投後的新 job 再失敗（新 jobId／指紋）→ 重置計次，重新畀 2 次。屬於 task 覆蓋鏡號的逐鏡 failed 交由任務級處理，唔會再逐鏡重投。
  3. 防重複：若 task rec 仍存在（已停手待原對話處理），其鏡號會從逐鏡 `failed` 名單剔除；全部鏡 done 後清走 task 記錄。
- 孫悟空善後（同日 08:53Z）：取消舊 4 鏡 queued job `9b55778d`（shotQueue 4 鏡轉 failed）；state 手動 seed task rec `n=2`（daf0d799 的 20 鏡）＋ handledFailedJobs 記舊 4 鏡 job `938ad07e`／`0974db6b`；scan 停手並向 conv `38462395186986754` 發「继续」（首次因 cmd 編碼變「缁х画」但原對話照做；發送器已修 UTF-16LE VBS）；原對話即提交完整 20 鏡 balanced 文戲 `6f4a9969`（1205 幀，shotQueue 20 鏡 running），唔再重投武戲 `e8f2fa95`。
- 驗證：`node --check` OK；真分支 `scan --dry-run` 只報 20 鏡失敗任務停手通知、無其他分支動作；實跑後 state 記 `stopNotifiedAt`／`stopJobKey`／`handledFailedJobs[daf0d799]`，對話新 turn user「继续」in_progress，新 job `6f4a9969` 已入列。

**AUTO-23｜有任務就要排隊，唔可以等階段空閒（2027-01-01 醫生救食物二采事故）
- 現象：醫生二采 A21/A22/A23/A24 failed 後，`autoRetry` 檢查到階段 `busy`／有活躍進程就直接 skip，舊 runner 又逐鏡阻塞，結果重投任務一直唔入 TELA 隊列，原對話亦唔發「继续」。
- 修法：`autoRetry.mjs` 移除 `busy`／`activeProcesses` 跳過（只 log 提示；防重靠 `pendingRetakeJobId`＋activeHeads／提示詞指紋）；`shotQueue.mjs` 新增 `--queue-only`（只准 second／upscale＋`--code`＋`--force`，透過 `submitTelaQueued()` detached 提交 telaGenerate，見 `[submit] 已建立任務 <jobId>` 即回寫 pendingRetakeJobId，唔等生成完成，由 reconcileQueue 2g 回寫）。`autoRetry` 對 second／upscale 帶 code 時自動加 `--queue-only`。
- 實跑：醫生 A21→`1e7e324f`、A22→`4354c517`、A23→`496538c6`、A24→`5f58b179` 全部已入 TELA queue（status=running＋pendingRetakeJobId）；舊逐鏡阻塞 runner 已停。

**AUTO-24｜jobs.json EPERM 持久化失敗會令已出片 job 被當 failed（2027-01-01 爆炸 A5）
- 現象：爆炸 A5 job `a420fc7e` 出片 653KB 但 job status=failed progress=100 error EPERM，`continueWatch` 只認 status=completed 所以以為未出片；reconcile 亦唔收容。
- 修法：`server/src|dist/config.js` `writeJson` 對 EPERM/EBUSY/EACCES/ENOTEMPTY/EAGAIN 退避重試最多 12 次（檔案已改，server 進程下次空檔重啟生效）；`telaGenerate.mjs` POST `/api/jobs` 遇持久化錯誤自動退避重試 8 次；`reconcileQueue.mjs` 2d/2g＋`continueWatch.mjs` `shotReallyProduced` 接受 `status=failed && progress>=100 && error 含 persist/EPERM/EBUSY && 輸出檔存在` 為已出片；`telaActivity.mjs` `telaJobIndex()` 補回 `progress`／`error` 欄位（原本被剝走令新判定失效）。
- 實跑：爆炸 continueWatch 於 10:40:09Z 向 conv `38462394987899394` 發出 `first-e722d83aab`「继续」spawned（pid 26556），10:40:41Z 見原對話 `--resume` pid 5552 存活；`evaluateStall` 已重新接入 `decide()`（候選簽名已發過＋genDone＋無 busy／未結算＋距上次≥5分鐘＋未超 3 次才發）。

**AUTO-25｜同階段多鏡重抽要合併成一個 TELA job（二采／超分唔可以逐鏡拆 job）（2027-01-01 醫生救食物事故）**
- 現象：醫生救食物二采 A21/A22/A23/A24（22f/73f/39f/73f）出現多個任務：A22 `4354c517`（原對話 09:45 提交）、A21 `1e7e324f`（autoRetry 10:38 提交）、A23 `496538c6`、A24 `5f58b179`（手動 queue-only 10:40 提交）；原對話 08:29 的 `retake_second_5shots.cmd` 已寫 `--stage second --code A2,A21,A22,A23,A24 --force`，但日誌顯示 shotQueue 逐鏡處理：A2→單鏡 job `335c7c05` 完成、A21 POST EPERM 失敗、A22→單鏡 job `4354c517`。
- 根因：`shotQueue.mjs` 舊版 `canBatch` 只限 `stage === 'first'`；二采／超分 `--code` 多鏡永遠落入 `for (item of eligible) generatePerShot()`，每鏡一個 job；`--queue-only` 亦只支援單鏡。`autoRetry.mjs` 逐鏡失敗分組已傳多 code，但下游 shotQueue 仍拆單鏡，並且逐鏡分組冇按 scene 分隊。
- 修法：① `shotQueue.mjs` 新增 `generateStageRetakeBatch()`：`stage=second|upscale` 且 `eligible.length>=2`（非 `--noBatch`）時，先將各鏡上一階段分鏡檔按 timeline 串成合併來源影片（ffmpeg concat，先 stream-copy、幀數不符才 filter 重編碼），二采用 `telaGenerate 二采 --source <合併來源> --shotsFile <多鏡 plans/retake_second_*.json>` 建一個 canvas job；超分用 `telaGenerate 超分 --source <合併來源>` 建一個 job；完成後按各鏡 frames（幀數差按比例貼合）切回並逐鏡 `applyPerShotResult`＋起 T-008 審計；`--queue-only` 一次提交同一個 job，每個 item 寫 `pendingRetakeJobId`＋`pendingRetakeBatch{jobId,index,count,totalFrames,batchCodes,kind}`。
② `reconcileQueue.mjs` 新增規則 2g-批量：同一 `stage:pendingRetakeJobId` 的多鏡 pending job 完成（或 EPERM failed+progress100+輸出存在）後按 `pendingRetakeBatch.index` 排序、按 frames 切回各鏡、逐鏡 `markDone`（重設審計 pending；二采批量完成同時清該鏡舊 upscale）；單鏡 2g 遇到 `pendingRetakeBatch` 直接跳過，避免當單鏡整條覆蓋。
③ `autoRetry.mjs` 逐鏡失敗按 `stage×scene`（用失敗 job request 的 knots／secondPass sampler er_sde／denoise 0.75 判武戲）分隊，每隊一次 `shotQueue --code codes --force --scene <scene>` 提交（second/upscale 自動 `--queue-only`）；舊 action 用 `${stage}:action:${codes}` sig。
④ SKILL.md 鐵則 26 明文：合併單位＝項目×階段×文戲／武戲；>32 鏡、`--noBatch`、`--temporal` 例外；已入隊單鏡 job 不可擅自 cancel。
- 驗證：`node --check` shotQueue/reconcileQueue/autoRetry 全部通過；用醫生 A21–A24 四條一采分鏡實測 ffmpeg concat stream-copy 得 207 幀（22+73+39+73）無誤。
- 遺留：醫生現有 4 個**已入 TELA queue** 的單鏡 job（`4354c517`／`1e7e324f`／`496538c6`／`5f58b179`）係舊代碼提交，按「不可 cancel」鐵律未取消；待用戶批准取消後，才可重新用 `--stage second --code A21,A22,A23,A24 --force --queue-only` 合成一個 job。日後新失敗／重抽自動走合併路徑。

**AUTO-26｜已完成「继续」被每 2 分鐘重複發、二采／超分互相打斷（2027-01-02 醫生救食物）**
- 現象：醫生救食物原對話每 2 分鐘交替收到「继续，二采…」「继续，超分…」；每次新 turn 把上一條 running turn 打斷，舊 CLI 回 `error_during_execution / internal_error`（「The response was interrupted and is incomplete」），`reconcileSent()` 見非 ok 就標 `failed`，而 `failed` 唔算已發 → 下一輪又重發，16:01–16:11 共 6 次。
- 根因：①`decide()` 嘅生成完成通知分支完全冇用 `busyProc`；②`sent` 用單一 `status` 同時表達「訊息送達」同「turn 成功」，被動打斷變 failed 後失去去重；③同一輪二采＋超分各自做 pending，逐個簽名分開發。
- 修法（`continueWatch.mjs`，2027-01-02）：
  1. **送達與執行分離**：`spawnContinue()` 每批共用一次發送日誌，entry 記 `delivered/execStatus/batchId`；`reconcileSent()` 以日誌 `SSE_FULL_MSG_NOTIFY`／`im_task_started` 判 `delivered=true`（舊 `failed` 但日誌有送達證據亦遷移為 delivered/interrupted）；之後 CLI internal_error／被打斷只改 `execStatus`；`sentEntryNotified()` 認 `delivered=true／done／delivered／interrupted／spawned`，已送達永久按 signature 去重；未送達 failed／stuck 才重試，同簽名最多 3 次且不阻塞其他簽名。
  2. **合批**：`continuePromptForBatch()` 把同一輪所有未送達階段合成一條，例「继续，二采 A21–A24，超分 A2、A21–A24 已生成完成。」；`decide()` 一次回傳 `candidates[]`，`spawnContinue()` 一次 CLI 發送並為每個 signature 寫 entry（共用同一個 logFile／pid／batchId）。
  3. **受控打斷**：原對話有 `--resume` turn 時——只有已 delivered 舊簽名 → 不打斷不發；有新的未送達批次 → 先把舊 `spawned` entry 標 `delivered/interrupted`（永不重發），`listResumeProcs()` 找同一 conversationId 嘅 `cmd.exe/node.exe/doubao.exe` 進程樹，`interruptConversationTurn()` 用 `taskkill /PID … /T /F` 終止並等進程清空；未清空就本輪放棄、下輪再試；清空後只投遞新合批訊息一次。
- 驗證：`node --check` PASS；`telaQueueGuard --root T-telaPipeline` PASS；6 組測試（單／合批 prompt、legacy failed 遷移不重發、未送達可重試、3 次失敗不阻塞其他簽名、真實 dummy `--resume` 進程樹打斷）全 PASS。實跑 watch.log 16:25:39Z 孫悟空新完成批次打斷舊 turn（pids 27460,22612,3736）並只發一條「继续，一采 A13、A20、A28 已生成完成。」；醫生 16:27 起舊 failed 全部遷移為 delivered/interrupted，唔再重發。
- 教訓：**去重鍵係「訊息有冇送達」唔係「turn 有冇成功」**；中斷舊 turn 係預期行為，唔可以當送達失敗。合批要一次 spawn、共用日誌，所有簽名一齊記 delivered。

**AUTO-27｜母版拼接／完整成片完成誤觸發「继续」（2027-01-02 用戶定）**
- 現象：用戶發現拼接完成母版（`master_*.mp4`、劇本審計版、`T-009\final_master.mp4`）後，原對話又收到「继续」；用戶要求 continueWatch **只**在 TELA 生成（一采／二采／超分）完成時發「继续」。
- 根因：`decide()` 的候選除 `ev.gen` 生成完成外，仍加入 `ev.stages.script.complete` 與 `ev.stages.final.complete`；另有空轉缺口 `evaluateStall()` 會喺審計／母版狀態變化時補發「继续」。
- 修法（`continueWatch.mjs`）：候選只由 `STAGES_WATCH`（first／second／upscale）的 `genDone`／`genBatch` 產生；移除 `script`／`final` 候選；移除 `decide()` 內空轉缺口補發 block。母版拼接、劇本審計版、完整成片、審計狀態一律唔再通知；原本生成完成通知（簽名／合批／受控打斷／delivered 去重）不變。
- 驗證：`node --check` PASS；`telaQueueGuard --root T-telaPipeline` PASS；測試新增 T7（final／script／母版 complete 但無新生成簽名 → action none）連同原有 6 組全 PASS。

**AUTO-28｜人脸修复／残影修复完成冇通知原對話（2027-01-02 用戶定）**
- 現象：除一采／二采／超分外，用戶要求「人脸修复、残影修复」TELA 完成後也要在原對話發一次「继续」；原本 continueWatch 只認 `stages.first/second/upscale` 生成，`telaGenerate faceFix --plan` 完成後冇寫任何項目 log，continueWatch 完全唔知；`temporalRepair` 雖經 shotQueue 改 `stages.first` 會觸發，但訊息只顯示「一采」。
- 修法：
  1. `telaGenerate.mjs` `runFaceFixByPlan()` 寫 `<branch>\T-008\facefixLog.json`（`runs[]`：id／at／finishedAt／status running→done/failed／plan／source／shots／jobs[{shotId,jobId,status}]／outputPath／error），全部 job 完成＋合成輸出檔存在才標 `status=done`。
  2. `continueWatch.mjs` 新增 `evaluateFaceFixCompletions()`：讀 facefixLog，只認 `status=done`、輸出檔存在、全部 facefix job 在 TELA 索引 completed、且 `finishedAt` 唔早過 `continueWatch.json` `startedAt`－1 分鐘（防上線重播舊 log）；產生 `stage=facefix` 候選，簽名 `facefix-<sha10>`，訊息「继续，人脸修复 A5、A7 已生成完成。」。
  3. `evaluateGenComplete()` 加 `pendingTemporalCodes／temporalRepairJobIds／latestJobId`；`decide()` 若一采新簽名全部（或最新）係 `repair.kind=temporalUpscaler`，沿用一采簽名但 `stage=temporal`，訊息「继续，残影修复 A5 已生成完成。」（簽名不變，天然去重）；`continuePromptForBatch` 合併同類修復多鏡（`残影修复 A5、A9`）。
- 驗證：`node --check` 兩個腳本 PASS；測試 T1–T10 全 PASS（T8 prompt、T9 temporal 標籤／去重／之後正常重抽回復一采標籤、T10 facefixLog 整合＋歷史 run 過濾＋decide prompt／去重）。

---

## KFS｜草船借箭・借東風前冇電（`kuFeiShaCharger/g15sTest`）一采 61 次重抽全紀錄濃縮（2027-01-01）

> **數據**：成品 31 鏡／1362 幀／56.75s。一采 **24/31 鏡重抽過、累計退役 61 takes**（A27 9、A8 6、A3 4、A19 4、A26 4、A7 3、A11 3、A25 3、A31 3、A4 2、A5 2、A14 2、A20 2、A23 2、A28 2、A29 2、其餘 1）；二采 0 重抽（A15 1 次官方 facefix）；超分 1 次重抽（A31 缺尾 3 幀）＋A1–A30 對齊重切。中途經五次 Gate1 用戶 feedback、五次上游修訂。
> **結論**：九成重抽唔係模型唔得，而係上游 prompt／流程缺鎖。以下 15 條全部要前移到分鏡／提示詞／流程；生成前逐條自檢，T-008 FAIL 重抽前逐條對根因（同 AUTO-16）。

| ID | 重抽症狀（本例實證） | 根因 | 前移硬規則（寫入分鏡／提示詞／流程） |
|---|---|---|---|
| KFS-01 背景變灰棚（最大宗） | 特寫／近景／中景 18+ 鏡背景變純灰攝影棚、灰色漸變、空白灰幕或只剩一片無細節灰天（A2/A3/A4/A5/A6/A7/A8/A14/B1/B5–B15/B18/B19 等）；用戶退回，兩輪 `bglock` 先全補 | prompt 精簡時走咗場景延續句；只寫「真人實拍電影質感…／淺景深虛化」＋有 SC 錨圖都唔夠，模型默認灰棚 | 每個有場景嘅鏡（含特寫／近景）必加 `【背景實景鎖】`：① 逐項寫該場景 3–5 個要保留嘅實景元素（例：深色木欄杆、粗木柱、開闊江面、多艘升帆古戰船、至少兩面紅色戰旗；廟：深紅廟柱、深色木樑、暖黃舊磚牆、紅燈籠、關公神像、神台電子香平板、右後牆白色牆插）；② 寫「即使淺景深自然虛化，仍要清楚保留以上實景物件輪廓、前後層次同自然天色／暖黃燈光」；③ 寫「嚴禁純灰背景、灰色漸變背景、空白灰幕、純色攝影棚背景或只剩一片無細節灰天」；negative 加 `plain grey backdrop, grey gradient background, blank studio backdrop`；場景錨 `SCxx_CAM_x` 必在 refs；**唔准只寫「背景虛化」四個字** |
| KFS-02 非說話者跟讀口型 | B14（今 A27）周瑜 9 次重抽：雙唇 F1–F66 全程微張／開合、似跟群聲口型；A8 關羽；A3 諸葛亮；B1 諸葛亮有反應／開口 | 只寫「嘴唇閉合／lips closed」太弱、negative 冇具體口型詞，TELA 見對白音軌就自動叫畫面人物做口型；「咬緊牙關／teeth clenched／咧嘴／cheeks puffed」被畫成張口露齒（B14 v4→v6→v7 連續踩） | 每句畫外音鏡寫 `對白歸屬鎖【純畫外音】`＋`嘴部鎖`：畫面人物係「純聽者、全鏡零開口」；`雙唇全程上下唇完全貼實、緊密合埋成一線、嘴角微向下壓；零張口、零嘴形、零嘴唇動作、零露齒、零牙齒外露、零口型、零跟讀`；negative 必加 `parted lips, open mouth, mouth moving, lip movement, lip sync, speaking, jaw moving, teeth showing`；**禁寫**「咬緊牙關／咬牙／咧嘴／露齒／cheeks puffed」；最穩係背面鏡（嘴部完全出畫）或該角色完全唔入鏡 |
| KFS-03 唔用物理遮嘴 | A8 用充電器遮嘴仍露唇張口（v8 退回）；B14 用手掌遮嘴被用戶嫌觀感差，改咬緊牙關又變張口露齒；A3／B1 羽扇遮嘴要逐幀守「唔翻腕」 | 遮擋唔等於鎖口型：遮擋物會移開、翻腕、露唇角；用戶亦明確唔接受手遮嘴 | 唔用「手／充電器／扇遮嘴」去處理非說話者口型 → 全臉清楚可見＋嘴部鎖（KFS-02），或整個人物背面／出畫；鏡頭本身要遮（例：B17→B18 扇半遮面連戲）只用來做首幀，並寫明幾時完全放下（KFS-06） |
| KFS-04 對白歸屬鎖角色名抄錯 | retake3 前 A3 寫「周瑜 係純聽者」但畫面係諸葛亮；A8 寫「諸葛亮 係純聽者」畫面係關羽；B1 寫「關羽 係純聽者」畫面係諸葛亮 → 角色錯配、口型跟錯人 | 由別鏡 copy prompt 改鏡，`<Subject 1>`／「對白歸屬鎖」嘅角色名冇同步改 | 每次 copy／改鏡後機械核對五項一致：① code 畫面主體 ② `<Subject 1>` 定義 ③ `對白歸屬鎖` 主語 ④ 說話人係畫內定畫外 ⑤ 畫外音聲線（年輕諸葛亮／低沉關羽）。建議加入 `g-check-prompts` 或 Step 0.5 機檢；一錯即 100% 重抽 |
| KFS-05 一句對白拆兩鏡／尾音拖長 | A14 原寫「唔好」尾音拉長、下一鏡先「問！」→ 似關羽講完才切、句子被斬；A7 原「呢嚿」拖長唔完整；B18/A31 曾把「認準酷飛鯊充電器！幾趕都唔怕。」斬開／B19 重複口號 | 分鏡按舊版「半句切聽者」；冇寫「一次過講完、講完即收」；改台詞後冇重算幀數 | **一句對白一個鏡、一次講完**，唔好將一句切開兩鏡；每句寫「一次過講完、開聲快、講完即收、唔好拉長尾音」；字數→幀數 `ceil(音節/語速×24)+5` 並同步 G-002 timing／storyboard、G-003 白模、G-004 frames、segments、shotQueue（改咗 A7 56f、A14 39f、B18 73f） |
| KFS-06 相鄰鏡首尾幀唔接（跳） | B13（今 A26）與 B12 尾幀唔接被退回；B18（今 A31）與 B17（今 A30）唔接、開頭扇遮住嘴照講；B1 尾聲羽扇「白色轉場」累下一鏡 | 相鄰鏡各自獨立生成；首幀冇用上一鏡尾幀；上鏡尾有轉場動作 | 相鄰鏡（動作連續／同一人講→講）要首幀精確接實上一鏡尾幀：白模首尾幀對齊＋T 側 `--firstFrame <上一鏡tail.png>`；prompt 第一句寫「第一幀精確接實上一鏡尾聲（寫實際尾幀姿勢／表情）」，再寫過渡路徑（例：B18 最頭 3 幀內把扇放低到胸前，第 4 幀起全臉＋嘴 100% 無遮擋）；**上鏡尾嘅轉場動作（扇掃鏡、白轉場）一律刪，統一硬切**；第一幀要對得上畀 `PSNR／MAE` 核 |
| KFS-07 道具／產品／牆插畫錯 | A5 周瑜手上「平板」被畫成令牌／木牌；牆插錨圖寫「插腳」二字即誘發金屬插腳／插座面（v4 全面刪）；A11 拔插方向／插腳狀態錯；A20（原 B7）大塊前景肩甲搶焦 | 只寫否定（「唔係令牌」）反而召喚令牌；「插腳」字眼出現在正向描述＝粉紅象；插拔動作冇寫前後狀態；前景軸線人物規格太鬆 | ①「唔係令牌」要連正向特徵一齊寫：`10 吋 iPad、大黑玻璃螢幕完全熄黑無光、幼黑邊框、一眼睇得出係平板電腦；絕對唔係令牌、細黑牌或木牌`；② 牆插只寫可見物：`白色牆插面板＋黑色機身＋機背貼實面板零縫＋朝外端面 USB-C 口＋白線`，**正向唔寫「插腳」二字**（只放負面）；③ 插拔鏡寫 state 前→後（F1 插腳全沒入 → 握機身沿牆面法線水平向左拔 → 離牆時插腳水平指向牆 → 胸前轉直立），refs 用 `PR01_WALL`＋`PR01_HAND` 兩張姿態錨；④ 前景軸線人物限「≤1/10 畫面、嚴重虛化、唔搶焦」，寫「絕對唔准大塊前景肩甲或背脊」 |
| KFS-08 名牌／首登場／前景清潔（v4） | S01 開場三人同框三個名牌；諸葛亮、關羽首登場冇名牌；S15 有他人手指／綠袍／充電器一角入鏡 | 把「介紹三人」寫成全景＋多名牌；純聽者鏡冇 negative 清場 | 每鏡 ≤1 個名牌、只在該角色首次登場鏡出現一次；首登場鏡單人主體；唔好開場全員同框報名；純聽者反應鏡只准該聽者一人（negative：其他人手指、衣角、器物） |
| KFS-09 超分整段全局延遲 1 幀／缺尾 | 整段超分 job 輸出 1360 幀（應 1362）→ `fitFrames` 按比例切 → 每鏡邊界再錯 0–2 幀 → continuityGate 28/31 FAIL；第一輪仲誤判「每鏡開頭混入上一鏡尾幀」 | 整段超分輸出特性：全局 +1 幀（U[0]=U[1]=I[0]）、覆蓋到 I[1358]、缺 A31 尾 3 幀；比例切分放大誤差 | 整段超分／二采輸出幀數 ≠ 預期 → **先做逐幀全局對齊掃描（MAD／PSNR，U vs I）** 確認係全局 lag 定逐鏡缺；全局 lag → `trim start_frame=cum+1` 對齊重切 A1–A30，只對缺尾嘅鏡（A31）單鏡重抽（job 3692ddb6）；**唔好一見 FAIL 就判 28 鏡死、更唔好即刻提交 28 鏡重抽批**（當時 22:15 提過，白白 cancel 一個 job） |
| KFS-10 並發寫同一母版 → 一次性 280 幀 | 第一次 `shotConcat --stage upscale --segment all` frame-exact 得 280 幀（≠1362）FAIL；同設定重跑 PASS、兩次 SHA 一樣；當時同對話多條「继续」turn＋他項目 TELA job 並行 | 多個進程同時寫同一 `master_upscale.mp4`，互踩輸出（一次性損毀，非算法錯） | 同一母版路徑同一時間只准一個 shotConcat 寫；唔好同時開多條「继续」／autoFinish／手動重拼；遇到一次性怪結果，**同設定重跑一次＋比 SHA** 再決定，唔好即刻當母版壞重做 |
| KFS-11 音軌：群聲重複／靜音／單鏡過響 | B14 群聲重複 2–3 次、單鏡 peak −0.08 dBFS／−9.12 LUFS；B15（今 A28）近乎靜音；A12 插拔 peak 3.06 dBTP／削波 74 | 群聲冇寫「只講一次幾時收」；環境聲鏡冇寫不可靜音；單鏡原始 loudness 被當成缺陷 | 群聲寫「整句只講一次：約 0.2s 開始、2.8s 前講完即收聲，之後只有狂風環境聲；嚴禁重複、嚴禁疊句、嚴禁講兩次或三次」；環境聲鏡寫「環境聲與動作音效全程清晰可聞（正常音量，不可靜音、不可近乎無聲）」；**單鏡 loudness／削波唔算 S0–S3 FAIL**（母版 loudnorm 校準，記 limitation）；真・靜音／底噪缺失可用同場景 room tone 後期疊補（視頻流不變，唔重抽）；只有「對白重複」才重抽 |
| KFS-12 ASR 誤聽 vs 真錯 | 「關將軍」曾誤讀「關張根」→ 後期重配（A27）；「呢嚿」→「呢個／Liggoo」（0.75）；「咩嚟」→「Melee」；「起！」→「切／T!」；「認準酷飛鯊」→「福飛莎」；無對白鏡短幻聽 Sa!／SILENCIA／AHAHAHA | raw ASR 對粵語短句／品牌／專名誤聽率高；舊流程憑 raw 判 FAIL | ASR raw 只作參考：**用 Qwen3-ASR＋熱詞 context 覆核（≥0.70 可 accept）＋人耳對口型**，唔可以單憑 raw 判 FAIL；品牌／專名／數字／易混字寫粵拼讀音鎖（`關將軍 gwaan1 zoeng1 gwan1`、`酷飛鯊`），negative `mispronounced, wrong tone`；無對白鏡 ASR 短幻聽直接忽略；真・誤讀（如關張根）→ 後期重配或重抽 |
| KFS-13 後期加工越界（非原生時序） | B14 v8 走 silent take＋取 41 幀用 `b14_interp.py` 線性混合內插拉長到 90 幀（2.2× 慢鏡）→ cross-dissolve 鬼影、前 49 幀急推／漲紅被丟；T-008 判 FAIL「非 Tela 原生 A/V」；外置 orchestration 改寫 prompt 另投 silent take | 想繞開「非說話者開口」用後期內插；用非官方 prompt 改寫另投 | **禁止**線性混合內插／frame interpolation 拉長鏡頭；**禁止**非 Tela 原生 A/V 輸出（除官方 facefix／官方 shotQueue）；silent take 要 native 完整幀數；只可做「同長度」音軌替換（例：v7 已合格群聲原聲 mux 回 B14、TTS 重配對白）；任何 prompt 改動一律經官方 shotQueue 任務，唔好自改 silent prompt 另投 |
| KFS-14 改鏡長／加幀要五處同步 | 3 將士爆笑（B16→今 A29）22 幀太短要用戶要求加到 39 幀：白模重渲、S30 後鏡號／時間軸後移 +0.6s、重抽；A7 56f、A14 39f、B18 73f、B19 39f 改無對白；每次改動都要同步 | 改鏡長／台詞／鏡數只改一處，下游冇跟 | 一改即跑「五處同步」：G-002 script／storyboard（時間、dialogue、frames）→ G-003 previz（白模重渲、首尾幀）→ G-004 videoPrompts（h3、promptFile）→ segments（鏡數／段總幀）→ shotQueue（frames、promptFile、refs），再跑 g-check；只重抽受影響鏡，多鏡要合併成同一個 shotQueue 任務一次過提交 |
| KFS-15 鏡頭多餘重覆／用戶主觀刪鏡 | Gate 2 用戶要求移除 A32（原 B19「充電器特寫輕點兩下」）；A32 併入 A31 後全片 31 鏡 1362 幀 | 同一 CTA 鏡拆兩個鏡講一句＋一個特寫，重覆 | 同一句 CTA／同一動作唔好拆兩個鏡；交付前逐鏡問「呢鏡刪咗会唔會影響劇情？」；用戶一講刪鏡即全鏈同步（見 KFS-14）並重算總幀數／duration／publish |

### KFS 交付前 12 問（G-004／T-005 Step 0.5 逐鏡問，逐項答「有／冇」）

1. 每個有場景嘅鏡（含特寫）有冇寫 `【背景實景鎖】`（3–5 個實景元素＋唔准灰幕句）？
2. 有畫外音嘅鏡，畫面人物係唔係寫咗「純聽者＋全臉嘴鎖」或「背面／出畫」？negative 有冇 `parted lips, open mouth, mouth moving, lip movement, lip sync, speaking, jaw moving, teeth showing`？
3. 有冇出現「咬緊牙關／咬牙／咧嘴／露齒／teeth clenched／cheeks puffed」字眼？（有＝刪）
4. 有用物理遮嘴（手／充電器／扇）處理非說話者嗎？（有＝改）
5. `對白歸屬鎖` 入面嘅角色名，同該鏡畫面主體、`<Subject 1>`、聲線係唔係一致？
6. 一句對白有冇被拆開兩鏡？有冇寫「一次過講完、講完即收、唔好拉長尾音」？frames 有冇重算？
7. 相鄰鏡（動作連續）首幀有冇寫「接實上一鏡尾幀」＋T 側 `--firstFrame`？上一鏡尾有冇遺留轉場動作？
8. 正向描述有冇出現「插腳」二字？牆插鏡有冇 `PR01_WALL`＋`PR01_HAND` 兩張姿態錨？插拔動作有冇寫前→後狀態？
9. 前景軸線人物有冇規格（≤1/10 畫面、嚴重虛化、唔搶焦）？純聽者鏡 negative 有冇清走他人手指／衣角／器物？
10. 群聲有冇寫「只講一次、幾時收聲」？環境聲鏡有冇寫「不可靜音」？
11. 名牌：係唔係每鏡 ≤1 個、只喺該角色首次登場鏡一次、首登場單人主體？
12. 有冇打算用「混合內插拉長／另改 silent prompt 另投」？（有＝禁止；改行 KFS-13 合法路線）
---

## KFS｜漁兵衛《三文魚扭親腰》粵語荒誕醫療喜劇（`garlicSauce/douyin-7720804258589188283`）30 鏡重抽全紀錄濃縮（2027-01-02）

> **數據**：成品 30 鏡／1425 幀／59.375s（R 系列原片換皮：主任救整條三文魚→最後變刺身）。一采退役 **53 takes**（30 鏡中 21 鏡重抽過：A24 8、A23 7、A2 6、A20 5、A22 5、A21 4、A27 4、A30 4…）；二采退役 **48 takes**（30 鏡全部 ≥2 takes；主因：整批二采 job `a030d705` 輸出實為一采複本 928×544 全批作廢、上游一采改動 lineage、capfix 後二采無效、尾字缺失單鏡重抽）；超分退役 **15 takes**（全局遲 1 幀 recut、批量頭幀重複＋缺尾幀、r5 音軌重建）。中途經 5 次 Gate 1 用戶退回（角色台詞大修／護士帽／卡幀×2／尾字）＋ Gate 3 後 2 次用戶退回（吞尾字、BGM）。
> **結論**：本片最貴嘅三件事都唔係「模型唔得」——① 上游角色定義寫錯一個詞（「white nurse cap」）→ 5 鏡重抽＋二采無效；② 多鏡 batch 二采／超分嘅音軌係「一采原聲延遲副本」→ 前後 4 次退片、10+ 鏡重抽（最終答案：對白音軌直接用返一采原聲）；③ 後期 BGM 用單曲鋪滿整段 → 用戶退回。以下 KFS-16…KFS-33 全部前移到分鏡／提示詞／流程；生成前逐條自檢。

| ID | 重抽症狀（本例實證） | 根因 | 前移硬規則（寫入分鏡／提示詞／流程） |
|---|---|---|---|
| KFS-16 角色配件被 prompt 召喚（護士帽） | A2、A21、A22、A23、A24 嘅 C02 女助理全部戴白色護士帽；capfix 後二采再抽 A18 仍戴帽（canvas 精修改唔到帽）；最終一采重抽 027db781 5 鏡才清 | C02 角色定義寫咗 `white short-sleeve nurse dress and white nurse cap`（C02.PNG 本身冇帽）；「nurse」職業詞＋制服描述召喚帽子；12-31 16:29 capfix 改咗 16 份 prompt 但冇即刻重抽，舊片一直流到超分 Gate 3 | 角色定義只寫參考圖真正有嘅配件；正向寫「高髻、無帽、無頭飾」；negative 加 `nurse cap, white cap, hat, headwear, surgical cap`；改完角色 prompt 必須即刻全量重抽受影響鏡＋作廢下游；二采 canvas 精修改唔到配件，配件錯一定返一采重抽 |
| KFS-17 靜態特寫「每 4 幀重複 1 幀」卡幀 | A2 9 幀、A23 7、A24 14（另 A4 2、A18 1）；二采繼承、超分照抄、framemd5 逐幀一致；A2 改 living-motion 重抽 2 次仍在（9→9→5）→ 用戶 01-01 09:12「減半得太过分了吧，需要重抽」否決減半；最終 A21–A24 清零、A2 列 S3 用戶接受 | prompt 寫死 `camera locked and completely static`、「頭部移動少於 1 度」→ 模型每 4 幀用返上一幀；源頭在一采 | 近靜止／特寫鏡唔准寫 completely static／頭完全唔郁；要寫連續自然微動（呼吸、頭肩幾毫米慢擺、眨眼、眉／眼微動）＋鏡頭微顫或慢推，negative `frozen frame, static frame, duplicate frames, paused video`；交付前跑逐幀 diff 掃描（`stutter_scan*.json`）／`machineFlags.staticCount`；「減半」唔算修好（用戶明確否決），要清零或明列 S3 等用戶接受 |
| KFS-18 角色台詞歸屬／台詞細節錯（Gate 1 大修） | 12-30 用戶一次退回：S02 改女助理「所以需要進行固定！」、S03 改男主任「即刻去照 X 光！」、S10 改女助理急報「主任，椎管入面發現咗異物。」、S14 只講「復位失敗」、S15「準備內固定」改男主任畫外音、S19「紫蘇葉外敷，碎冰加壓」畫外音、S24 男主任「佢條腰直返喇！／啊～」、S26「仲爭最後一步」改女助理畫外音、S29「輸入檸檬汁三毫升」（原三十毫升）；S01 要急促小跑＋鏡頭內開口對口型（非畫外音） | 劇本／分鏡寫錯說話人；同一鏡兩人搶同一句；冇 lock「邊句邊個講、鏡內定畫外」；數字量詞寫錯 | 逐鏡做「對白歸屬鎖」：① 說話人角色名＝畫面主體＝聲線；② 一句只一人講；③ 畫外音寫明配音角色＋鏡頭內人物全程閉嘴；④ 一鏡一句為主，唔好同一行塞兩句；⑤ 數字／量詞（三毫升 vs 三十毫升）逐字核；台詞改動即五處同步（script／storyboard／prompts／segments／shotQueue）＋g-check |
| KFS-19 道具／器械名同畫面唔一致 | S07 原台詞「剪刀鉗」→ 改「手術刀」（女助理遞單刃手術刀畀男主任，原本方向寫反）；S11 原「鑷子」→ 改「夾子」 | 器械名寫籠統詞；遞接方向寫反 | 台詞提到嘅道具名要同 P 資產／畫面完全一致（手術刀／夾子／竹籤／蘿白絲／紫蘇葉）；改台詞即同步道具卡同 prompt；遞接動作寫明「左邊邊個→右邊邊個」＋道具外觀（單刃手術刀） |
| KFS-20 二人對話鏡望鏡頭（廣告口播感） | S20／S21／S23 原寫「正面平視二人鏡、正面面向鏡頭」→ 生成似望鏡頭講廣告；用戶 retake31 改回「斜角 3/4 側面二人鏡、面對面互望、唔望鏡頭」；S22 改「急凍櫃內視角：前景層架放整條三文魚、二人喺櫃口外俯望、全程閉嘴」 | 「正面清楚開口對口型」寫得太死、冇寫視線；插入鏡冇寫前景物 | 對話戲（尤其兩人）默認 3/4 側面互望：寫「二人面對面、視線望住對方、唔望鏡頭、不得背影／後腦勺／過肩」；要嘴型清楚改用「3/4 側面清楚開口對口型、嘴唇逐字同步」；插入鏡寫明前景物＋人物喺畫外位置＋「二人嘴唇全程緊閉」；相鄰同機位鏡（S20／S21／S23）寫明「同一機位、同一構圖、同一光位、鎖鏡」 |
| KFS-21 二采整批輸出＝一采複本（30 鏡全批作廢） | job `a030d705` 二采 30 鏡片全部 928×544、MAE 0.8–1.6（＝一采畫面）→ 全批 voided → 36b75b92 整段 --force 重跑 | 讀錯來源／複製咗一采；回寫前冇做解析度／MAE 核對 | 二采回寫前硬核：解析度＝二采規格（1248×736，唔係一采 928×544）、vs 一采同幀 MAE 明顯 >0、每鏡幀數＝分鏡；一唔對即整批 voided 重跑；畫面／prompt 有改動後唔可以重用舊一采 |
| KFS-22 多鏡 batch 二采／超分音軌延遲累積→吞尾字（核心，4 次退片） | ① Gate 3 用戶「有一些半只字被吞掉」→ A18／A21／A24／A26 單鏡二采重抽（batch 源片延遲 idx0 +32、idx1 +126、idx2 +202、idx3 +296 ms → 輸出 +64／+177／+148）；② 用戶再報「A17、A18、20、23 還是最後食了字」→ 量得所有多鏡 batch 二采／超分音軌係一采原聲延遲副本：二采 +64～+196 ms、超分再疊至 +148～+288 ms（A17 +216、A20 +237、A23 +178）；③ r5 30 鏡超分 clip 音軌重建自一采原聲＋6 鏡再前移 40–80 ms 才清 | 多鏡 batch 二采／超分把一采音軌當輸入重編碼，延遲逐鏡累積；尾字被鏡尾 atrim 剪；超分 `-ss -t` 再切一次再截；有出鏡說話人鏡頭唔准後期 atempo／剪接／平移（T-008 S1 FAIL），所以「遲」只可重抽或換音軌 | ① 對白鏡二采／超分**一律單鏡生成**；要 batch 就必做逐鏡音軌 vs 一采 FFT lag（目標 0 ms）＋尾 20/40 ms 電平＋Qwen 齊字，三項全過才入母版；② **終極做法（用戶原話：「直接用一采的音頻加 BGM 不是已經可以了嗎？時長是一樣的」）**：畫面保留、音軌 `-c:v copy` 唔改，`-i old -i A{k}.mp4 -filter_complex atrim…` 重建自一采原聲（`retime_upscale_audio_r5.py`）；一采本身講到貼鏡尾嘅鏡再前移 40–80 ms（≤2 幀、±0.08s 口型容差）；③ 改完重跑 prepareAudit／Qwen／findings／auditIntegrity／shotConcat／mixBgm／masterAudio／labeled；④ 交付前每鏡尾 40 ms 電平 < −45 dB（靜音收尾）＋母版切鏡 ASR 齊字 |
| KFS-23 SPEECH TIMING LOCK 敵唔過 batch 延遲（兩輪白抽） | round1 prompt 加「尾字清楚、全句在鏡長內講完」（job 4e16450b）→ A18「嚟」−16 dB 硬切、A21 缺「室」、A26 缺「步」全部 FAIL；round2 逐音節時間表（「0.00–0.80s 七音節」job 94627431）→ 3 鏡仍缺尾字；round3 改單鏡 job（5fa0ad05／242b0d10／26253975）才全 PASS | batch 音軌延遲 +148–288 ms 係硬傷，prompt 改得再準都敵唔過；兩輪白等（每輪連排隊 4–10 小時） | 尾字缺失先量 lag（`_lag_fft.py`：clip 音軌 vs 一采原聲 FFT 互相關）＋睇尾 20 ms 電平；如果係 batch 延遲（lag > 30 ms）→ 直接走單鏡重抽或 KFS-22 音軌重建，唔好改 prompt 再 batch；SPEECH TIMING LOCK 只係輔助（要求句尾 0.2–0.3s 前收完、尾 0.3s 靜音） |
| KFS-24 超分輸出重複頭幀＋整體遲 1 幀／缺尾幀→唔可以按比例切 | ① 整段 c3b5899b 出 1423 幀（應 1425）、整體遲 1 幀（6 重幀/5 缺幀＋尾缺 3 幀）→ 按比例切 → 29／30 continuityGate FAIL（每鏡頭多 1–3 幀上一鏡尾）；② 批量 06602679（4 鏡 190 幀）輸出重複頭幀 1 幀（up[1..189] 只覆蓋 sec[0..188]）→ 缺全批最後一幀（A26 F22）；③ 6 鏡批量 78b1902a 出 320 幀（應 319）同樣重複頭幀 | 超分模型輸出固有：重複頭幀＋整體前移 1 幀；reconcile 按比例切放大誤差；批量最尾一幀冇輸出 | 超分輸出幀數 ≠ Σ分鏡 → **先逐幀全局對齊掃描**（同索引 vs 移 1 幀 MAD 對照，`_recut_upscale_r4_alignment.json`）→ 確認「重複頭幀＋整體遲 1 幀」就棄頭幀、按分鏡幀數逐鏡切回；缺尾幀用二采同幀 Lanczos（INTER_LANCZOS4）放大補或單鏡重抽；**唔好按比例切、唔好判 30 鏡 FAIL、唔好即刻投重抽批**；改前備份舊 clip（`upscale_r4_pre_retime\`、`upscale_split_orig_r4\`）；重驗同索引 MAD < 移幀 MAD ×0.6 |
| KFS-25 reconcile 用舊 job 切分覆蓋新重抽片 | 12-31 18:12 A18 二采重抽 60a8936f 完成，但 reconcile 用舊 jobId 36b75b92（規則 2）寫 done 清走 pendingRetakeJobId → 新片冇覆蓋、母版 sha 不變；01-02 00:11 顯示「超分 A2、A21–A24 已生成完成」但係 12-31 舊超分 c3b5899b 按比例重切嘅舊片（A21 仍戴帽、A22 只 72 幀） | reconcile 規則 2 行先過 2g；規則 3 唔認 pendingRetakeJobId、唔睇舊 job 完成時間早過來源片 | `reconcileQueue.mjs`：已帶 pendingRetakeJobId 嘅鏡唔准被舊 job 切分；舊 job 輸出過期（來源片比 job 完成時間新）唔再切；回寫後必核「呢條片係唔係新片」（mtime／sha／目視帽有冇／幀數／ASR）；發現舊片覆蓋 → 修 queue、重提超分（78b1902a）、重拼、重審 |
| KFS-26 拼接 copy 模式 AAC padding 累加（聲音卡）＋ffprobe 假對齊 | master_second 音軌解出 61.92 s（+2.545 s，A1 +0.03 → A30 +2.51 逐鏡累加）；超分更 +3.49 s（62.87 s）；邊界 1 樣本／10.97 ms 畸形封包 → 播放器每交界丟／疊 32–64 ms＝「聲音卡」 | shotConcat 用 stream copy，逐鏡 AAC encoder delay／尾 padding 累加；copy 檢查用 ffprobe 容器時長（59.416 vs 59.375 差 0.04 < 0.08 門檻）放行 | 拼接一律 **reencode 音軌**（畫面可 copy）：逐鏡 `atrim/apad` 到 frames/24 精確樣本數＋每鏡邊界 12 ms `afade` in/out＋一次性 AAC 192k 48 kHz；A/V 硬閘改為**解碼 PCM 實數樣本**（48 kHz mono s16le）對 frames/24（±0.05s 容差），唔信 ffprobe duration；交付前全片解碼 0 錯誤 |
| KFS-27 A30 尾字「售」消失（開口遲 0.17s＋超分二次截斷） | 「立即送去漁兵衛，各大門市有售！」尾字冇咗：二采音頻比畫面遲 0.17 s 開口、講到 2.36 s，但 A30 56 幀＝2.333 s → 尾字被硬切（最後 50 ms 仍 −8 dB）；超分用 `-ss 57.0417 -t 2.3333` 重切再截 → ASR 只出「…有」 | 二采開口延遲＋句長超鏡長；超分 clip 重切音軌再截一次 | 每句對白先算：開口時間＋句長 ≤ 鏡長 − 0.1 s；A30 前例：音軌用回 clip 完整 2.368 s 前移對齊（`patch_a30_second_audiofix.py`）→ 重提超分；超分音軌由二采／一采 source 重建，唔用 `-ss -t` 由超分 clip 切；修完 Qwen 齊字（LCS 1.0） |
| KFS-28 BGM 單曲整段鋪滿被退回→按劇情多 cue Spotting | r4 用 L2「Batty McFaddin - Slower」全片 0–59.375 s 一段 60% 墊底 → 用戶 17:37：「BGM 我不要是一首 BGM 整段片段使用，而是根据剧情配不同的 BGM，不要一直是 BGM，而是根据剧情去发生变化，因为背景音乐也是触发观众情绪的很重要的一个点」→ r5 改 7 cue／4 首曲交替（L2／L3／L4／L5）＋2 段 no-music zone（4.458–10.750 診斷、41.708–45.667 急凍）＋baked duck 包絡＋3 boom／2 tick onset 卡點（誤差 ≤0.037 s） | T-009 第一次配 BGM 用 `prepareBgmMix` 單段＋恆定 60% 最省事；`bgmCoverManifest.json` SEG-01 係 placeholder（hasDialogue=false、1 個 shot）同 30 鏡全對白唔符 | T-009 一開波就用 **Spotting**：逐 cue 寫 in／out、戲劇功能、no-music zone（至少 2 段）、對白 duck（D1／D2）、onset 卡點（對實測鏡界／動作 frame）；`bgmSpottingPlan.json`＋`build_cues.py`（g15sTest 範本）→ `mixBgm.py` 多段 → `masterAudio.py`；文案 CC BY 署名要列出所有用咗嘅曲（本例 L2＋L3 CC BY 4.0＋L4／L5 Mixkit）；熱門梗曲 `selected-status` exit 3 needsFallback → 素材庫 L*；`bgmLibrary.py apply_manual_entry` 曾有 `lib = library_by_id(reg, lib_id) or {}` 缺行 bug（已修） |
| KFS-29 母帶 TP 唔達標（預設 targetTP -1） | 第一次 `masterAudio.py` 預設 `--targetTP -1` → after I −13.65 LUFS／TP −0.81 dBTP（未達 ≤ −1）；改 `--targetTP -1.5` → −13.74／−1.31 → ebur128 實測 −14.0 LUFS／LRA 5.5／TP −1.3 dBFS；r5（7 cue）−13.8／LRA 6.9／−1.3 | 預設 targetTP −1 headroom 不足，loudnorm 後仍差 0.19 dB | `masterAudio.py` 一律 `--targetTP -1.5`；交付前 ffmpeg `ebur128=peak=true` 實測：I −14±1 LUFS、TP ≤ −1 dBFS、LRA 記報告；唔好只信 masterAudioResult 的 before／after |
| KFS-30 並發寫同一母版損壞（手動 shotConcat vs autoFinish） | 01-02 10:46 手動 `shotConcat --stage upscale --segment all` 同 autoFinish 10:48 自動拼接同時寫 `master_upscale.mp4` → 檔案損壞、frame-exact 驗證失敗 → 臨時 `autoAudit.hold` 暫封 autoFinish 重跑 11:01 成功（sha 02cbc835…）；r5 再手動重拼同樣先寫 hold（until 20:45） | 兩個 shotConcat 同時寫同一路徑；autoFinish 由 continueWatch／watchdog 自動觸發 | 手動重拼前先寫 `<branch>\T-007\autoAudit.hold`（`until` 晚於預計 30–60 分鐘、`stage`、`why`、`by`），完後還原／等過期；同一母版同一時間只准一個 shotConcat；驗收：ffprobe 幀數＝Σ分鏡、全片解碼 0 錯誤、音軌解碼秒數＝幀數÷24、sha 記落 gateReport |
| KFS-31 交付一致性／審計時間戳（母版一變全部要跟） | r5 patch 30 份 findings 後第一次 `auditIntegrityCheck` FAIL：全部「審計早於當前成片」（findings.reviewedAt 舊過母版 mtime）＋A11 台詞「鉗」vs Qwen raw「Kim」→ 設 reviewedAt／generatedAt 當下 UTC、A11 transcript 正規化「鉗」（保留 rawModelText）→ 30/30 PASS；另 gateReport 仍舊 sha（61e3ccde）、final_master_labeled 仍舊 sourceSha 就唔可以交付 | 重拼母版改咗 mtime／sha，但審計同報告冇跟；ASR 同音字（Kim／鉗、呀／喇） | 母版一變即跑：① findings 更新 videoSha256／shotFileSha256／reviewedAt ≥ mtime；② `auditIntegrityCheck --stage <stage>` 30/30 PASS；③ `shotConcat` 重拼＋重出 labeled；④ 重跑 gate 報告（`gen_upscale_gate_report*.py` 會寫新 masterSha／labeledSha）；⑤ `shotLabelPreview --stage final` sourceSha 要對新 final_master；⑥ `gate.mjs deliver` 用新 URL；⑦ 文案／報告數字／sha 同步；ASR 同音字（Kim／鉗、呀／喇）按現場先例正規化＋寫 limitations |
| KFS-32 封面兩批 makeCover 互相覆寫 manifest | 第一批 9:16＋3:4 四張、第二批 16:9 兩張 → 第二批完之後 coverManifest.json／coverSheet.jpg 只剩 2 張；已用 Python import `makeCover.build_contact_sheet` 合併兩批、重建 coverSheet、寫回 6 張齊全 manifest；另 3:4 刺身盤被文字塊部分遮住（已接受） | makeCover 每次重寫 manifest／sheet；多比例分批跑會覆蓋 | 多比例封面一次過做（或分批後合併 manifest＋重建 coverSheet）；16:9 用專用橫版背景（唔好由直版裁）；交付前 `coverManifest.outputs` 逐張數齊（本例 6 張＝3 比例×繁簡）＋`thumbReadable=true` |
| KFS-33 Projects sync 被 GitHub 100 MB 拒收 | `final_master.mp4`（111.5 MB）同 `final_bgm.mp4`（111.5 MB）超過 GitHub 單檔 100 MB → push `pre-receive hook declined`；已 `git reset --mixed HEAD~1`＋本機 `E:\projects\.git\info\exclude` 排除兩個母版（檔案保留本機）→ 重 sync 成功（fda3947，72 檔）；另 `projectsSync.mjs sync` 必須帶 `--path "garlicSauce/<id>/T-009"`（缺 --path 直接報錯） | 超分 2496×1472 母版 >100 MB；流程冇先檢查大細 | sync 前檢查 `>100 MB` 檔案清單（`final_master.mp4`／`final_bgm.mp4` 呢類 2496×1472 母版通常 110–120 MB）→ 加入 `.git/info/exclude`（唔改 `.gitignore`）；只 commit `*_labeled.mp4`（<100 MB）＋報告；sync 命令帶齊 `--path`；push 後 `git ls-remote origin main` 對 local HEAD |

### KFS 交付前 12 問（漁兵衛版｜T-005／G-004 定稿逐鏡問）

1. 角色定義／prompt 有冇職業詞召喚出參考圖冇嘅配件（nurse cap／口罩／聽診器…）？正向有冇「高髻、無帽、無頭飾」＋negative 帽詞？
2. 近靜止／特寫鏡有冇寫 completely static／頭唔郁？有冇寫連續自然微動＋鏡頭微顫／慢推？
3. 本鏡說話人係邊個？同 `<Subject 1>`、畫面主體、聲線係唔係一致？一鏡有冇兩個人搶同一句？
4. 畫外音鏡有冇寫明配音角色＋鏡頭內人物「全程閉嘴、零口型」？negative 有冇口型詞？
5. 台詞提到嘅道具名（手術刀／夾子／竹籤…）同 P 資產、畫面一致？遞接方向有冇寫「邊個→邊個」？
6. 二人對話鏡有冇寫「3/4 側面、面對面互望、唔望鏡頭、不得背影／後腦勺／過肩」？相鄰同機位鏡有冇寫「同一機位、同一構圖、同一光位、鎖鏡」？
7. 插入鏡有冇寫前景物＋人物喺畫外位置＋「二人嘴唇全程緊閉」？
8. 每句對白有冇算：開口時間＋句長 ≤ 鏡長 − 0.1s？數字／量詞（三毫升）啱唔啱？
9. 呢鏡係唔係對白鏡？係→二采／超分要單鏡生成；batch 出就要逐鏡量 lag／尾 40 ms 電平／Qwen 齊字。
10. 台詞有改動？五處同步（script／storyboard／prompts／segments／shotQueue）＋g-check 做齊未？
11. 封面（如做多比例）manifest 齊唔齊 6 張？有冇 >100 MB 母版要入 `.git/info/exclude`？
12. 母版／label／報告／findings 嘅 sha、reviewedAt、sourceSha 係唔係同一個最新版本？
