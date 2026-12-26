# 審計失敗蒸餾・生成前防呆規則（Audit Failure Digest）

**版本** v1.0.0｜**建立** 2026-12-27｜**適用** G／R／T 全系列（分鏡 → 資產 → 逐鏡提示詞 → 質檢 → T 入口預檢 → T-008 審計）

**來源**：`alienScience60sV2`（酷飛鯊外星人 60s v2，19 鏡）r1–r13 全部 T-008 `FAIL`／`minorObservations`、`auditIntegrityCheck` 攔截、以及用戶歷次明確提出的不通過意見；跨項目通用。

> 一句話：**T-008 的重抽，多數不是「抽卡運氣」，而是上游分鏡／資產／提示詞早就把雷寫進去了。**
> 本文件把每個已發生過的 FAIL 反推成「上游哪一步、哪一句要怎麼寫」，並給出生成前可逐條勾核的 Pitfall Gate。

---

## 0. 誰要讀、什麼時候讀

| 階段 | 必讀章節 |
| --- | --- |
| T-003 分鏡表／分鏡提示詞 | §1、§2、§3（＋ `knownIssuesPrevention.md` §5 r44 前置避坑表） |
| T-004 資產卡／參考圖 | §1、§2、§4 |
| T-005 逐鏡 H3 提示詞（含 G-004／R-005） | §1、§2、§5、§6（＋ `knownIssuesPrevention.md` §2 八組鎖） |
| T-006 質檢＋整理 | §6、§8 |
| T-007 Step 0.5 入口預檢 | **§7 Pitfall Gate 必須全 PASS（或 FIXED）＋ `knownIssuesPrevention.md` §4.5 r44 逐鏡核才可提交 `shotQueue`** |
| T-008 審計 | §8 對賬（＋ `knownIssuesPrevention.md` §1 已知退回問題逐項） |

---

## 1. 已發生問題總表（按根因分 8 類）

| 編號 | 類別 | 歷史現象（代表鏡） | 根因一句 | 上游防呆落點 |
| --- | --- | --- | --- | --- |
| F1 | 場景／家具／機位漂移 | 吊燈取代壁燈、壁燈不在右上、床頭板變灰軟包、一鏡兩張床頭櫃／多出書桌、多餘白插頭、第二盞燈、軸線鏡像、窗亮藍、A3 特寫背景變純藍幕、A4 左下露白枕角 | 錨圖缺失／混用＋否定句＋模型先驗 | 一鏡一錨（§3-S4）、正面替換（§2-R1）、FRAME-1 LOCK（§5-H2） |
| F2 | 產品／道具形態與拓撲 | 白方糖兩段式（頸座／底座）、頂面圓孔、PR01 錯位／台階／紅槽 LED／亮面大片銀白反光、拖板多孔泛紅光、A7 多出白充電器、白線由拖板拉出、B10 老白方糖頂面凸起＋後方線圈、牆插面板露空插座孔、B10 雙線（線插拖板＋手機另插畫外線） | 無「一體／材質／反光／空白頂面」正面句；資產圖驅動；模型先驗 | §4 資產卡、§5-H3 產品鎖句 |
| F3 | 電氣／螢幕狀態 | 未充電手機屏亮藍／白電池圖；B3 prompt `subject_definitions` 寫亮屏、本鏡又寫 screen dark（自相矛盾）；B7 手機屏 F39–F56 亮綠藍通知圖標；B10 屏幕藍光模糊 | 可變狀態寫進全局定義；每鏡未寫死狀態 | §3-S3 `stateLocks`、§4-A1、§5-H1／H3 |
| F4 | 剪接／鏡內跳接／首尾錨 bleed | A3–A7 開頭 0.08–0.29s 重播上鏡尾幀再硬切；A5 首 3 幀閃現充電器特寫；A6 F2–F5 插入手握手機特寫（純灰底）；A6 尾 F68–F73 插入方糖特寫；A6 F37 起前景 C02 後腦滑出畫面；A3 F17–F46 硬切 C01 正面特寫 30 幀（男聲台詞對女外星人口型） | 首幀軟錨＋模型先延續後切；分鏡無禁止插入鏡；多錨／鏡內雙錨 | §3-S7／S8、§5-H2 FRAME-1／END-FRAME／FG LOCK、一鏡一錨一動作 |
| F5 | 分鏡忠實度／構圖／出場時機 | A1 外星人第 1 幀已入畫（SH01 只應男主）；A2 構圖偏寬；A5 非 OTS、無前景肩、無拉遠；A6 中景非特寫；B4 寬二人中景；B8 機位較近上緣見天花；手機被裁切；B4 首 6 幀側身非正面 3/4 | 參考圖含不在鏡角色／雙人同框；否定句；錨幀構圖沿用 | §3-S5 `subjectInFrame`／`subjectNotInFrame`、refs 只放本鏡角色（§4-A7）、§5-H2 ONLY SUBJECT LOCK |
| F6 | 表演／手勢／觸角 | A4 無灼熱縮手；A6 未背手前傾；B6 兩手勢合併成單手、充電器架指尖非穩托、底部未翻起；B8 只一支觸角可辨、無兩次快 flick、掌心托非全攤平、無掂量／拇指撫；B9 只一支觸角、無三次 flick、雙手按扶、C02 側面口型；B10 結尾張掌微退；B5 食指抽手較快 | 一鏡多動作／多手勢；無左右手、支數主語；無幀位時點；結尾狀態未鎖 | §3-S10、§5-H4 手／觸角鎖句 |
| F7 | 台詞／讀音／音頻 | B4 prompt 錯字「取去」（ASR 聽成取去，應「拿去」）；V01 重複「熱散不掉」4 次、漏「先蓋住」3 次、「拿去／阻燃外殼」偶缺；3C／UL94-V0／PCABS 讀音未寫；A7 −7.54 LUFS tp +0.01；B6 −11.2 tp +0.01 clip 3；B7 −10.5 tp +0.02；B8 −10.75 tp 0.0 clip 1；B9 −10.79 tp −0；B10 −9.59 tp −0.18 | 台詞未逐字校對／被同義改寫；無電平目標 | §3-S11、§5-H5／H6 |
| F8 | 模板／機械 | B7 gate `stutterSpike:F47(6.37/1.97)`（手指滑動尖峰）＋手機屏亮；B5 F61 diffMax 10.78 但 gate PASS；S0「審計批量灌 PASS」（`auditFindings.superseded` 各鏡 ISSUE-000） | prompt 未交叉檢查；審計偷懶 | §6 grep 自檢、§7 Pitfall Gate、T-008 逐幀逐鏡不得批量灌 PASS |

---

## 2. 十條共性根因（每條配「上游要怎麼改」）

- **R1 否定詞反向激活**：`no pendant lamp` 仍出吊燈、`no drawer` 仍出抽屜把手、`no base block` 仍出底座。
  → **先寫「是什麼」的正面句，最多保留 1 個否定**；所有否定詞只放 `np.txt`／`globalNegativePrompt`（`pendant lamp, chandelier, second lamp, extra lamp, drawer knob, dock, pedestal, coil…`）。
- **R2 全局定義與本鏡狀態打架**：`subject_definitions` 寫「屏幕亮白電池框」，本鏡又想 screen dark。
  → **可變狀態（屏幕亮／暗、插牆／未插、線接／未接、蓋住／掀開）不進全局定義**，只寫進每鏡 `stateLocks`＋本鏡 STATE LOCK 句。
- **R3 一鏡塞多動作／雙條件**：又掂量、又拇指撫、又兩次 flick；雙手各做一個手勢。
  → **一鏡 1 個主動作＋最多 1 個微反應**；多動作分鏡時就拆成兩鏡；手勢只寫「一隻手、哪隻手、哪根指」。
- **R4 模型自由插入道具特寫／切角**：A6 首插手機特寫、尾插方糖特寫；A3 中段切 C01 特寫。
  → 分鏡明禁「鏡中插入鏡」；**道具特寫要就另起一鏡**；每鏡寫 FRAME-1 LOCK＋END-FRAME LOCK；不得同鏡雙錨。
- **R5 首幀軟錨沿用**：首幀 = 上鏡尾幀 → 開頭 0.08–0.29s 重播上鏡。
  → 新角度／新機位／換主體＝**不接錨**（硬切，分鏡寫 hard cut），只有同角度同主體承接才用 `--firstFrame`；拼接端 `shotConcat` 的首／尾 bleed 清理照現行規則。
- **R6 參考圖與鏡不一致**：A1 的 refs 含 C01 外星人 → 第 1 幀外星人已站在男主身後（兩輪否定句都壓不住）。
  → **每鏡 refs 只放：本鏡畫內角色＋本鏡角位場景錨圖＋本鏡必要道具圖**；不在鏡的角色連參考圖都不給。
- **R7 錨圖與文字站位／家具句矛盾**：文字說床頭櫃在右下、錨圖是另一側。
  → 寫提示詞前先對錨圖；寧改文字，不要讓文字與 `<Picture N>` 打架（`ots-prompt-nightstand-wording-vs-anchor-duplicate-table`）。
- **R8 物料／形狀先驗**：黑色 glossy 一定被畫成大片銀白反光；「方糖」被加底座／頸座；「拖板」被加多孔紅光；「老白方糖」被加凸起／線圈。
  → 用**一體＋材質＋反光＋空白頂面**正面句（§5-H3），再在 np 列對應先驗詞。
- **R9 音頻過熱**：多鏡 LUFS −9.5～−11.2、true peak > 0、clip ≥1。
  → 分鏡／提示詞就寫明：單鏡人聲約 −16 LUFS、true peak ≤ −1 dBTP、不削波；音效／配樂不得蓋人聲；一采前後照跑 `audioGate`。
- **R10 審計口徑不誠實**：S0 批量灌 PASS、`reviewedAt` 早於 mp4 mtime、漏幀。
  → 逐鏡逐幀審計、全欄位齊、`auditIntegrityCheck` 硬閘 PASS；S0 及任何模板灌 PASS 一律作廢重審。

---

## 3. T-003 分鏡階段 — 12 條硬規則（S1–S12）

> 寫分鏡表 `storyboard.*.json` 時，`shots[]` 每鏡**新增必填欄位**（向後相容：舊項目可缺，新項目必填）：
> `firstFrameState`、`lastFrameState`、`subjectInFrame[]`、`subjectNotInFrame[]`、`anchorRef`、`stateLocks`（見 S2／S3／S4／S5）。

- **S1 一鏡一動作**：每鏡只准 1 個主動作＋最多 1 個微反應；`action` 寫清「哪個部位＋方向＋起止狀態」。同一鏡出現兩個以上手勢／兩手各做一事／「掂量再撫再 flick」→ **拆鏡**。
- **S2 首尾狀態句**：每鏡必寫 `firstFrameState`（首幀畫面事實，≤40 字）與 `lastFrameState`（末幀畫面事實，供下一鏡承接）。`firstFrameState` 必須是「本鏡機位已經就位」的事實，不得寫「接上鏡」。
- **S3 道具狀態鎖 `stateLocks[]`**：凡鏡內出現手機／充電器（新 PR01 或舊白方糖）／拖板／牆插／線材，逐鏡枚舉（無關寫 `[]`）：
  - `phoneScreen`: `dark`｜`charging_icon`（只白電池框＋閃電，無其他圖標）｜`none`。**未接線通電前一律 `dark`；`charging_icon` 只准出現在已通電（PR01 已插牆或已插拖板）之後的鏡。全程不得藍光、通知 pill、綠藍圖標。**
  - `cable`: `none`｜`charger_to_phone`（單線：充電器外露面 → 手機）｜`wall_to_charger`｜`charger_to_strip`｜`strip_to_phone`。全鏡最多一根線；寫明兩端插在哪。
  - `newCharger`: `none`｜`on_strip_unplugged`｜`plugged_in_wall`｜`plugged_in_strip`｜`in_hand`。插牆時必須同時滿足 `plugOrientation`：插腳面貼牆、插腳完全沒入、外露面朝外、線由外露口出。
  - `oldCharger`: `none`｜`on_strip`｜`in_hand`（舊白方糖：無線、無凸起、無線圈、無燈、素白光滑）。
  - `stripLit`: `only_right_red`（拖板只右端一顆小紅燈；不得多孔泛紅光）。
- **S4 一鏡一錨一機位**：每鏡 `anchorRef` 明確指向本場景同一組的 A 或 B 角位錨圖（或現行白模 previz 的 `SCxx_CAM_A`／`SCxx_CAM_B`）；同場景不得混用不同版本錨圖；同鏡不得雙錨、不得寫鏡內切角。
- **S5 出場時機正面列舉**：每鏡必填 `subjectInFrame[]`（本鏡畫內全部角色）與 `subjectNotInFrame[]`。`subjectInFrame` 只寫真正入畫的角色；`subjectNotInFrame` 的角色**不得**放進該鏡 refs。首幀誰在畫內由 `firstFrameState` 寫死（例：SH01 只有男主 → `subjectInFrame:["C02"]`、`subjectNotInFrame:["C01"]`）。
- **S6 OTS 前景鎖**：對話反打 OTS 鏡必寫 `foregroundLock`：前景聽者後腦／肩佔左下約 1/4、虛化，**由首幀到末幀留在畫面、不滑走**；主體說話時鏡頭不上推、不拉成清景。非 OTS 鏡寫 `null`。
- **S7 禁止鏡中插入鏡**：對白鏡、OTS 鏡內不得出現任何「道具特寫插入／手機特寫插入／手部特寫插入」；要特寫就**獨立一鏡**（一鏡一主體）。分鏡 `purpose` 寫清本鏡唯一敘事目的。
- **S8 新角度＝硬切**：相鄰鏡只要角度／景別／主體有變，`transition` 寫 hard cut（不加淡化、不寫「承接上鏡」）；只有同角度同主體連續動作才寫 continuity。分鏡提示詞與 T-007 首幀錨定都照此判。
- **S9 插牆幾何鎖**：凡 PR01 插牆／插拖板鏡，`action`／`composition` 要寫死插腳方向與線走向；不得出現「插腳外露」「機身翹起」「線從牆插面板出」「面板露空插座孔（充電器應幾乎蓋滿面板，只留窄白邊）」。
- **S10 手／觸角主語**：手部動作鏡寫明「哪隻手＋哪根指＋袖口」；同一鏡只准一隻手做主動作，另一隻手寫「不在畫內」或「靜止扶穩」。觸角動作鏡寫明「兩支觸角都清楚入畫（靠背景處）」及 flick 次數與幀位（例：第 12–14 幀第一次、第 26–28 幀第二次），不得只寫「輕拍兩次」。
- **S11 台詞逐字＋讀音**：分鏡台詞逐字抄自 T-002／G-002 `script.json`，**禁止同義改寫、加字、拆句**；一鏡只有一行台詞。易讀錯詞寫入 `pronunciation`（例：`3C` → 「三 C」；`UL94-V0` → 「U-L 九四 V 零」；`PCABS` → 「P-C-A-B-S」逐字母；型號 `SG-0503000AC` 逐段）。送出前 grep 錯字（`取去`→`拿去`、`充電器` 等）。
- **S12 鏡長與可行性**：每鏡 17k+5 幀（24fps），台詞字數 ÷ 語速＋`actionSec` 必須在鏡長內；塞不下就拆鏡（尤其 S1 已判多動作的鏡）。

---

## 4. T-004 資產階段 — 7 條防呆（A1–A7）

- **A1 可變狀態不進全局卡**：手機卡片只寫機型外觀；**不寫死「屏幕亮／充電圖標」**（要寫就寫「屏幕狀態見各鏡狀態鎖」）。舊白方糖、PR01 同理：`plugged` 狀態由每鏡 refs／狀態鎖決定。
- **A2 手機參考圖**：`dark-screen` 為預設；若全片需要 `charging_icon` 鏡，另存一張獨立參考（命名帶狀態）並在鏡內只給對應那張；不得同一鏡同時給兩張不同狀態的屏。
- **A3 PR01 兩態兩圖（r45 修正）**：`PR01_clean.png`（未插牆本體）＋`PR01_plugged_outward.png`（插牆後：插腳全沒入、機身背貼面板零縫、機身垂直牆面向外、朝外端面（USB-C 口面，插腳正對面）插白插頭、白線離牆反方向向外下彎、只見白面板薄邊＋純黑機身、無燈無字）；插牆鏡 refs **只給 `plugged_outward`**，未插鏡只給 `clean`。**舊寫法「外露橙色 USB-C 口／底部接口」作廢。**
- **A4 舊白方糖卡**：正面句寫「smooth matte-white cube, blank flat top, no coil, no bump, no button, no cable, no LED, no print」；np 加 `bump on top, charging coil, white cylinder on top, LED ring`。
- **A5 場景卡家具正面句**：床頭櫃「front face completely plain, flat panel, no handle, no knob, no drawer seam」；壁燈「a single small brass-arm wall sconce with one small white globe」並在 np 列 `pendant lamp, ceiling lamp, chandelier, second lamp`；拖板「only one tiny red indicator at the right end, socket holes dark」。
- **A6 角色卡只採臉型五官（既有鐵律）**；另外**每鏡 refs 不放不在鏡角色**（A7）。
- **A7 refs 組成硬規則**：每鏡 refs ＝ 本鏡畫內角色（含 `Cxx_FACE`）＋ 本鏡角位場景錨圖 1 張（A 或 B）＋ 本鏡必要道具／產品圖；**不得**把不在本鏡的角色、其他角位錨圖、施工圖／標注圖／clay 放進 refs。

---

## 5. T-005 逐鏡 H3 提示詞 — 防呆鎖句（H1–H8）

- **H1 全局只寫恆定外觀**：`subject_definitions` 裡每個 `<Subject N>` 只寫不會變的長相／服裝／形狀；凡「亮屏／暗屏、插好／未插、線接／未接、蓋住／掀開」都**不寫進定義段**，改由本鏡 `detailed_description` 的 STATE LOCK 句決定（H3 已教訓：Subject 4 寫亮屏 → B3 全程矛盾）。
- **H2 每鏡四個鎖句（缺一不可，逐字貼用）**：
  - **FRAME-1 LOCK（每鏡）**：`From the very first frame (00:00.000) the camera is already on this exact angle and framing — no other angle, no insert close-up, no flash frame of <其他道具／角色> in the opening frames.`／中：`由第 1 幀（00:00.000）起畫面就已經是這個機位與構圖——開頭不得出現其他角度、插敘特寫或<其他道具／角色>閃現。`
  - **END-FRAME LOCK（每鏡）**：`At the last frame the shot is still this same framing: <主體> remains <位置／姿勢>, foreground stays, and no extra object or cut-in appears before the end.`／中：`到最後一幀仍是同一構圖：<主體>維持<位置／姿勢>、前景不消失，結尾前不得插入任何新物件或切角。`
  - **ONLY-SUBJECT LOCK（單人／有不在鏡角色時）**：`Only <Subject 2> is in frame — the frame shows no <Subject 1> (no purple skin, no white hair, no cape) anywhere.`／中：`畫面只有 <Subject 2>；全幀不出現 <Subject 1>（無紫膚、無白髮、無斗篷）。`（正面強調；同時把不在鏡角色從 refs 移除）
  - **OTS FOREGROUND LOCK（OTS 鏡）**：`The out-of-focus back of <Subject N>'s head and shoulder fills the lower-left foreground for the entire shot, from the very first frame to the very last frame, and never leaves the frame; the camera stays locked off, no push-in, no pull-out.`／中：`虛化的 <Subject N> 後腦與肩全程佔左下前景，由首幀到末幀不離畫；腳架上鎖，不推近、不拉遠。`
- **H3 產品／道具狀態鎖句（每鏡照抄對應句，再按鏡微調）**：
  - 新白方糖（一體）：`a single one-piece compact white rounded cube, as wide as it is tall, one seamless matte-white body from top to bottom, completely plain flat top, its bottom edge resting flush on <surface>`
  - 舊白方糖：`a small smooth plain matte-white cube with a perfectly flat blank top — no coil, no bump, no cylinder, no button, no cable, no LED, no print`
  - PR01 插牆（r45 修正句）：`the back of the charger body sits completely flush against the white wall plate with zero gap; the body projects perpendicular to the wall horizontally outward; the outer end face pointing away from the wall (the USB-C port face) faces the camera; the single white USB-C plug is seated flush in that outer end face with zero gap; the white cable leaves this outer end face — the exact opposite direction from the wall — outward, then curves naturally downward; no metal prong or coloured port interior is visible anywhere; the whole body is plain matte black with no indicator light, no logo and no text; only the white wall plate rim and the black body are visible`
  - PR01 黑色亮面：`glossy piano-black body, deep dark reflections that stay dark and soft — no large white or silver highlight, no silver top panel`
  - 線材（單線）：`exactly one thin white cable: it leaves the outer end face of the charger (the face opposite the wall) and runs in one smooth curve to the phone's bottom port. No second cable; no cable plugged into the strip or wall outlet.`
  - 拖板：`white power strip with only one tiny red indicator at its right end; the socket holes are dark and not glowing`
  - 手機屏（暗）：`the phone screen stays completely black and off from the first frame to the last — no glow, no battery icon, no notification pill, no blue or green light`
  - 手機屏（充電圖標）：`the phone screen is black except for one crisp white battery outline with a small charging lightning bolt in its centre, sharp and clear — no other icons, no blue tint, no blur, no notification`
- **H4 手／觸角鎖句**：
  - 手：`only the right hand is in frame: the index finger <動作>…; the left hand is not in frame.`／`only one hand gesture happens in this shot`；結尾手勢要鎖：`at the end of the shot the palm stays resting flat against the charger's side, fingers relaxed — not lifted, not spread.`
  - 觸角：`both antennae are fully visible and readable against the background throughout the shot`；動作寫幀位：`two quick flicks: the first at frames 14–16, the second at frames 28–30`（不要只寫「兩次輕拍」）；慢動作才用秒。
- **H5 台詞與讀音**：`<d>[Mandarin] …</d>` 逐字對 `T-003`／`script.json`，一鏡只一行；讀音按 `pronunciation` 用同音字或拆字母拼寫（`3C` → 「三 C」、`UL94-V0` → 「U L 九四 V 零」、`PCABS` → 「P C A B S」）；禁止重複、漏字、同義替換；送出前 grep `取去|熱散不掉…` 等已錯過的詞。
- **H6 音頻目標**：每鏡提示詞的 `overall_soundscape` 寫明：人聲乾爽居中約 −16 LUFS、true peak ≤ −1 dBTP、不削波；音效／配樂音量低於人聲 12 dB 以上；一采前後必跑 `audioGate`；超標即修。
- **H7 全局 `np.txt`／`globalNegativePrompt` 必含（原樣加入，去重）**：
  `pendant lamp, ceiling lamp, chandelier, second lamp, extra lamp, wall lamp with bell shade, drawer knob, drawer handle, extra white plug, charger on a dock, pedestal, two-part charger, neck base, charging coil, bump on top of cube, white cylinder on top, blue screen glow, notification icon, glowing notification pill, green/blue icon on phone, second cable, cable plugged into power strip, cable from power outlet, exposed metal prongs, charger floating off wall, empty socket holes on wall plate, insert close-up cut, flash frame, talking-head cut-in, split screen`（＋既有白模負面詞、路人套臉禁令）。
- **H8 提示詞衛生**：`videoPrompts.json` 的 `h3.cn`／`h3.en`、`h3Prompts.*`、`telaAssets/prompts/<code>.txt` 必須逐字一致；改一處三處齊改；不得在同一鏡內寫互相矛盾句（例：全局寫亮屏、本鏡寫暗屏）；送出前跑 §6 grep。

---

## 6. 送出前 grep 自檢清單（T-005／T-006 必跑）

在 `<branch>\T-005\telaAssets\prompts\`（或 G-004）逐 `<code>.txt` 檢查。機械輔助：`node skills\T-telaPipeline\scripts\pitfallGateCheck.mjs --folder "<branch>"`（只讀掃描 G1／G2／G3／G5／G6／G10／G11＋np 詞組；`--json` 寫 `<branch>\T-007\pitfallGateCheck.json`；`--strict` 有 FAIL/WARN 即 exit 1）。腳本只是 grep 輔助，其餘項目與 P01–P16 仍要人工逐條核。

| # | 檢查 | grep／方法 | 期望 |
| --- | --- | --- | --- |
| G1 | 每鏡有 FRAME-1 LOCK | `Select-String -Path prompts\*.txt -Pattern 'very first frame|第 1 幀'` | 每檔 ≥1 次 |
| G2 | 每鏡有 END-FRAME LOCK | `Pattern 'last frame|最後一幀'` | 每檔 ≥1 次（白模句除外） |
| G3 | OTS 鏡有前景鎖 | `Pattern 'lower-left foreground|左下前景'` 對照 OTS 鏡清單 | 每個 OTS 鏡 ≥1 次 |
| G4 | 單人鏡有 only-subject 句 | `Pattern 'only .* is in frame|畫面只有'` | 每個單人鏡 ≥1 次 |
| G5 | 無狀態矛盾 | 人工比對 `subject_definitions` 段是否有 `battery|charging|glow|亮屏` | 0 筆（狀態只在鏡身段） |
| G6 | 屏幕狀態句齊 | 逐鏡數 `screen stays completely black|screen is black except|screen dark` | 每齣現手機的鏡 1 句，且 `stateLocks.phoneScreen` 一致 |
| G7 | 線材 ≤1 根 | grep `cable` 句＋人工讀 `stateLocks.cable` | 無「第二根／strip 出線／面板出線」 |
| G8 | 觸角／手勢句式 | grep `antenna|觸角|index finger|食指` | 有動作的鏡：支數／左右手已寫＋幀位已寫 |
| G9 | np 詞全 | `Pattern 'pendant lamp|drawer knob|two-part charger|battery icon|second cable'` | 逐項 ≥1 |
| G10 | 錯字／矛盾詞 | grep `取去|亮屏|upside-down|prong on top|screen bright` | 0 筆（除非該鏡真要亮屏） |
| G11 | 白模參考句 | grep `WHITEBOX PREVIZ|<Video 1>` | 每鏡 ≥1（既有鐵則 16） |
| G12 | 三處一致 | `videoPrompts.json` vs `h3Prompts.*` vs `prompts/<code>.txt`（sha） | 逐字一致 |

---

## 7. T-007 Step 0.5 — Pitfall Gate（16 條，全部 PASS 或已修復 FIXED 才可提交 `shotQueue`）

寫入 `<branch>\T-007\preflightAndCompliance.json` 的 `pitfallGate: { items:[{id, result, evidence, fix}], result:"PASS|FIXED|FAIL" }`；與 A–F／十道硬門／六雷區並列，不可互相取代。

| ID | 檢查項 | 判定 |
| --- | --- | --- |
| P01 | 每鏡 `stateLocks` 齊（手機屏／線材／新舊充電器／拖板；無關 `[]`） | 缺一 = FAIL |
| P02 | 每鏡 `firstFrameState`／`lastFrameState`／`subjectInFrame`／`subjectNotInFrame`／`anchorRef` 齊 | 缺一 = FAIL |
| P03 | 每鏡提示詞有 FRAME-1 LOCK＋END-FRAME LOCK | 缺一 = FAIL |
| P04 | OTS 鏡有前景鎖句，且分鏡 `speech` 含「過肩／越肩／OTS」 | 缺一 = FAIL |
| P05 | `subject_definitions` 無可變狀態（屏亮／插牆／線接） | 有 = FAIL |
| P06 | 每鏡 refs：角色只含本鏡 `subjectInFrame`、場景錨圖只 1 張本角位、無 `SCxx_PLAN`／`clay`／其他角度 | 違規 = FAIL |
| P07 | 插牆鏡 refs 用 `PR01_plugged_outward`（非 clean）、np 有 `exposed metal prongs` 等 | 違規 = FAIL |
| P08 | 每鏡 ≤1 個主動作／≤1 隻手主動／觸角動作有支數＋幀位 | 違規 = FAIL（先拆鏡） |
| P09 | 台詞逐字＝script／storyboard、無錯字（grep）、易讀錯詞有 pronunciation | 有 = FAIL |
| P10 | 手機出現鏡的屏幕狀態句與 `stateLocks.phoneScreen` 一致；未通電前無 charging_icon | 違規 = FAIL |
| P11 | 線材：≤1 根、兩端寫清、無「拖板出線／面板出線／雙線」 | 違規 = FAIL |
| P12 | `np.txt`／`globalNegativePrompt` 含 §5-H7 全清單（＋白模＋路人禁令） | 缺項 = FAIL |
| P13 | 相鄰新角度鏡標 hard cut 且不接首錨；同角度承接鏡才接錨 | 違規 = FAIL |
| P14 | 音頻目標已寫（−16 LUFS／−1 dBTP）＋有 `audioGate` 計劃 | 缺 = FAIL |
| P15 | 白模齊備（既有鐵則 16：`whitebox_manifest.json`＋`whiteboxAudit.json` PASS＋每鏡 `<Video 1>` 句） | 缺 = FAIL（新項目） |
| P16 | 三處提示詞一致（JSON／h3／prompts/<code>.txt）＋`promptSha256` 已更新 | 不一致 = FAIL |

---

## 8. T-008 對賬（審計時逐項反查上游）

- `blockingAudit`（家具數量／壁燈位／床頭櫃／插座／窗）＋`diagonalCheck` → 反查 §3-S4、§5-H2。
- `craftAudit.plugOrientation`（插腳貼牆、口朝外、線由外露口出）→ 反查 §3-S9、§5-H3。
- `craftAudit.antennaLife`（兩支可辨＋flick 幀位）／`fingerGesture`（單手食指、不抖動）→ 反查 §3-S10、§5-H4。
- `productCheck`（PR01 對比圖）→ 反查 §4-A3、§5-H3 反光句。
- `semanticStagingAudit`（分鏡忠實度、出場時機、OTS 前景、首幀）→ 反查 §3-S5/S6/S7/S8、§5-H2。
- `dialogueReview`（逐字、讀音、防重複漏字）／`audioReview`（LUFS、tp、clip）→ 反查 §3-S11、§5-H5/H6。
- `motionContinuityCheck`／`boundaryContinuity` → 反查 §3-S1/S2、§6 G1–G3；首尾 bleed 依 T-007 拼接去跳幀規則（`--noHeadClean` 才停用）。
- 任何一項 FAIL → **先修上游對應欄位／句**，再重抽；不得只重抽同一句 prompt 撞運氣。

---

## 9. 變更記錄

- **v1.0.0（2026-12-27）**：首次建立。來源＝alienScience60sV2 r1–r13 T-008 FAIL／minor＋用戶反饋；同步寫入 v3-storyboard（§3）、v4-assetExtraction（§4）、v5-videoPrompts（§5／§6）、v6-qualityCheck（§6／§7）、T-telaPipeline 鐵則 17＋Step 0.5（§7）、G 系列 12 個技能（G-002／G-004 指向本文件）。
- **v1.1.0（2026-12-27）**：新增姊妹文件 `knownIssuesPrevention.md`（r44，來源＝`douyin-7720481542534991138` 9:16 充電器短片 21 鏡 T-007／T-008 退回＋用戶反饋＋r42／r43 真人感審計）；本文件 §0 列入各階段必讀章節，T 入口 Step 0.5 Pitfall Gate 需一併核 r44 §4.5。