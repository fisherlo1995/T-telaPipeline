# 場景錨點與空間連續性（Scene Anchor & Spatial Continuity）

> 適用：T-003 分鏡 → T-006 提示詞/參考圖 → T-007 生成 → T-008 審計，全鏈路。
> 觸發原因（2026-12-24，alienScience60sV2 V01 事故）：A1 用「有床頭櫃」的 `SC01_1.PNG` 做場景參考，A2–A6 用「去櫃版」`SC01_1_clean.PNG`；模型每鏡重新猜床頭櫃、壁燈、窗的位置 → 逐鏡漂移（A1 壁燈在右上、A2–A6 壁燈跑到畫面中左）；人物站位也逐鏡改變。T-008 只在 shotNotes 抄「場景鎖 ✓」、沒有做跨鏡並排核對 → 漏檢。用戶明確要求：「場景錨點必須固定，人物站位、空間物理規則全部跟隨真實世界」。

## 0. 場景資產新流程鐵律（2026-12-27 r15 用戶定；只 A／B 兩角位入 refs，R／T／G／Z 全技能適用）

> 背景：渲染前先用 Blender 白模 previz 確認機位／走位／時序；`whitebox/previz.json` 的 `sets` 已按 Space Map 建出真實尺寸 3D 盒模型（一個 `SCxx` 一組 `sets`）。場景資產的幾何母版直接由同一份 `sets` 同源導出（`whiteboxPreviz.mjs --clay`），不再各自 AI 生成；**一個 scene 只出 A／B 兩張寫實空景錨圖入 `refs/`**（16:9、2048×1152、純空景無人物、審計 PASS）。

1. **Space Map＋Blender sets 先行**：每 scene 先在 T-003 分鏡的 `sceneLock.spaceMap` 用世界座標寫死（定向、家具／門窗／燈位／牆插各一份座標、機位用世界方位＋角度寫）。在 `whitebox/previz.json` 的 `sets.<SCxx>` 按 Space Map 建真實尺寸盒模型：地板（`plane`）、牆（`box`；可用矮牆作剖切效果）、**清晰牆角線**、門窗位置、傢具（床／床頭櫃／桌／櫃）、壁燈（`sph`）、牆插、桌面道具（`box`）；單位米、Z 向上、+Y＝北、+X＝東、不鏡像。相關鏡的 `shots[].set` 指向同一個 `SCxx`；`clay.scenes.SCxx.marks` 可寫站位點（不寫則自動取該 set 的 shots.cast 第 1 幀 `p`／`face`）。
2. **施工圖 `SCxx_PLAN_TOPDOWN.png`（同源導出，只作布局母版，不入 refs）**：`node …\T-telaPipeline\scripts\whiteboxPreviz.mjs --spec "<branch>\R-004\whitebox\previz.json" --clay --out "<branch>\R-004\sceneAssets"`（G 用 `G-003\whitebox\previz.json` → `G-003\sceneAssets`）→ 正交俯視（正上方 90° 垂直向下、剖切矮牆、+Y 上＝北／+X 右＝東、16:9、2048×1152、純空景無人；輸出 `SCxx_PLAN_TOPDOWN.png`＋`clay_manifest.json`）。戶外場景同樣用 ortho 俯視（舊 `SCxx_PLAN_MINIATURE.png` 只可選作參考、不入 refs）。
3. **標注圖 `SCxx_PLAN_annot.png`（同源導出，只作核對母版，不入 refs）**：**CAM_A＝俯視圖左上角（西北角）面向右下（東南）；CAM_B＝俯視圖右下角（東南角）面向左上（西北）**——俯視圖兩條對角線角位；A／B 按人物站位命名時（例：男主身後＝A、女外星人身後＝B）用 `clay.scenes.SCxx.camA／camB` 互換座標。圖上自動疊 CAM_A／CAM_B 圓點＋標籤、視野楔線（HFOV≈84°）、C01／C02 站位點＋面向箭頭（`marks`），可選 `wallLabels`（牆 A–D）。工具預設由 `sets` bbox 自動算兩角位（`inset` 默認 0.35m 內縮）。
4. **A／B clay 幾何真值 `SCxx_clay_CAM_A.png`／`SCxx_clay_CAM_B.png`（同源導出，不入 refs）**：CAM_A 相機＝(minX+inset, maxY−inset) 面向場景中心；CAM_B＝(maxX−inset, minY+inset) 面向場景中心；**人眼高度 1.5m、水平平視（目標同高）、水平視場約 84°（36mm 感光 ↔ lens≈20mm）、16:9 2048×1152**；家具位置／牆角線／窗牆朝向／透視的幾何真值。可用 `clay.scenes.SCxx.camA／camB／lookA／lookB／lens` 覆蓋。
5. **渲染寫實空景錨圖 `SCxx_CAM_A.png`／`SCxx_CAM_B.png`（唯一兩張入 refs）**：以 clay A／B 為第一參考圖餵 image_edit（俯視圖＋風格圖輔參），按場景提示詞渲染：16:9、2048×1152、**純空景無人物**（不畫主角、站位人形、前景肩背）；主牆與窗牆是相互垂直的兩面牆並須畫出清晰豎直牆角線，窗只嵌在轉角後側牆上帶強斜透視、不得與主牆共面；家具方位與俯視圖一致不鏡像；反打機位不畫鏡頭後方家具；靠機位一側的床頭板／枕貼近前景角落；壁燈數量／位置／開關、牆插在燈下、唯一床頭櫃、桌面道具按 Space Map。
6. **場景資產審計（入庫前必做）**：逐張寫 `sceneAssetAudit.json`（T：`<branch>/T-006/telaAssets/sceneAssetAudit.json`；R：`<branch>/R-004/sceneAssetAudit.json`；G：`<branch>/G-004/telaAssets/sceneAssetAudit.json`）＋跑 `sceneAssetAuditCheck.mjs --folder <branch>` exit 0；逐項核 16:9、純空景無人物、與俯視圖家具數量／位置一致、A／B 兩圖互為 180° 對角（窗左右對調、壁燈全程亮與位置、牆插在燈下、唯一床頭櫃貼床頭、桌面道具、人物站位朝向）、無鏡像；幾何項可註明「同源自 Blender sets／clay」；全部 PASS 才入 `refs/`；任何 FAIL → 先改 `sets` 重跑 `--clay` → 用新 clay 重渲該錨圖 → 重審。
7. **分鏡一鏡一機位錨圖**：A 機位鏡 → `SCxx_CAM_A`；B 機位鏡 → `SCxx_CAM_B`；**施工圖／標注圖／clay A／B 一律不入任何生成 refs**；`anchorSet.json` 仍記 `plan`／`annot`／`clayA`／`clayB`／`anchorA`／`anchorB`／`diagonalCheck`／`shots{code}`（`anchorA`／`anchorB` 必須同一批 `--clay` 導出後渲出、`sceneAssetAudit` PASS）；16:9 錨圖只作 `<Picture N>` 參考（不加 `--firstFrame` 到 9:16 正片）；空間大到 A／B 兩角位覆蓋不了（走廊兩端、多房間）→ 拆成多個 `SCxx`，每個 scene 仍只兩張；微觀／POV 段不算同空間、不需場景錨圖。
8. **已廢止（不得再用）**：wide 主視角 `SCxx_BLOCKING` → 反打 `SCxx_OTS_A`／`SCxx_OTS_B` 的「同源派生」寫法（不得由 wide 派生反打、不得獨立文生圖、不得由舊片抽格）；逐分鏡角度逐張出圖；斜視微縮模型當室內施工圖；360° 白模環視視頻（固定中心機位原地旋轉）與 equirect 360° 全景圖；施工圖／標注圖／clay 各自單獨 AI 生成、或把佢哋入 refs。


## 1. 一場景一錨點（Anchor Set 鐵律）

- **同一 scene（同一空間）的所有鏡頭，必須共用同一組場景錨點圖**：同一批檔案、同一順序的 `<Picture N>`。禁止同一場景一部分鏡用「有櫃版」、另一部分用「去櫃版」、或不同裁切／不同重拍版本。
- **不得用「去背／去櫃／去人」的清理版當錨點**。若某道具擋住構圖，做法是：
  1. 保留原錨點（道具在原位），提示詞照寫「該道具在原位」（例：床頭櫃在原位、櫃面見 P01／P03）；或
  2. 由原錨點 image-to-image 生成「同角度、同佈局、只加不減」的角度變體，登記進同一 anchor set。
- 一個 anchor set 例：`{SC01_base（全景・床尾視角）, SC01_angleB（越男主肩）, SC01_angleC（越外星人肩）}` —— 每個都要有出處（由哪張圖、怎樣生成）並登記。
- **生成前機械檢查**：`<branch>\T-006\telaAssets\refs\anchorSet.json` 記錄每個 scene 的 anchor set 與每個鏡頭的場景類 `<Picture N>` → 檔名。同一 scene 所有鏡的場景錨點檔名必須完全相同；不一致 → STOP，修好再生成。

`anchorSet.json` 最小格式（r13）：

```json
{
  "SC01": {
    "scene": "夜晚臥室床頭",
    "plan": "SC01_PLAN_TOPDOWN.png（室內鳥瞰俯視施工圖；只作布局母版，不入 refs）",
    "annot": "SC01_PLAN_annot.png（A／B 機位＋人物站位標注圖；只作核對，不入 refs）",
    "clayA": "SC01_clay_CAM_A.png（A 機位白模幾何真值；不入 refs）",
    "clayB": "SC01_clay_CAM_B.png（B 機位白模幾何真值；不入 refs）",
    "anchorA": "SC01_CAM_A.png（A 機位＝俯視圖左上角→右下角，寫實空景錨圖，審計 PASS，入 refs）",
    "anchorB": "SC01_CAM_B.png（B 機位＝俯視圖右下角→左上角，寫實空景錨圖，審計 PASS，入 refs）",
    "diagonalCheck": "A／B 兩圖互為 180° 對角：窗左右對調、壁燈亮、牆插在燈下、唯一床頭櫃貼床頭、桌面道具、人物站位朝向＝PASS",
    "shots": { "A1": "SC01_CAM_B.png", "A2": "SC01_CAM_A.png" }
  }
}
```

> 規則：`shots` 每鏡只可指向自己機位嗰張（`anchorA` 或 `anchorB`）；`plan`／`annot`／`clayA`／`clayB` 永不入 `shots`、不入 refs；`anchorA`／`anchorB` 必須同一批（同一次 plan＋clay 渲染），且各有 `sceneAssetAudit.json` PASS 記錄。

## 2. 世界坐標平面圖（Space Map）— 先寫死，再寫分鏡

- 每個 scene 先在 `T-003` 分鏡的 `sceneLock.spaceMap` 用**世界坐標**寫死（不用畫面方位詞）：
  - 定向：以床頭牆為北（例），窗牆為東。
  - 家具：床（中心、朝向：床頭靠北牆）、床頭櫃（數量＝1，緊貼床的**東側**＝面向床頭時的右側，櫃面離地 0.55m）、壁燈（數量＝1，床頭牆木飾板最東端、床頭櫃正上方，離地 1.5m）、窗（東牆，床頭牆右後）、插座面板（床頭牆西側，空）、西牆（素灰）。
  - 每件家具只准寫一次座標；所有鏡頭引用同一份。
- **機位必須用世界坐標＋方位角寫**：例 `機位：床尾南側，朝北 0°，高 1.2m`／`越過 C02 右肩，機位床尾偏西北 15°`。
- 再由機位 + Space Map **推導**畫面左右（面向北 → 東在畫面右）：床在畫面左、床頭櫃右下、壁燈在櫃上方右上、窗在右後。
- 禁止只寫「畫面右下角」而不寫世界位置：畫面位置是機位決定的，只寫畫面詞＝讓模型自己猜 → 漂移。
- `sceneLock` 裡任何一句畫面方位，必須能由 Space Map + 該鏡機位推出來；推不出＝分鏡寫錯（寫錯機位或寫錯方位），T-003 自檢 FAIL。

## 3. 人物站位（Blocking）＝世界坐標，不是畫面位置

- `characterPosition` 用世界坐標＋參照物寫，例：
  - `C02 坐在床東側床沿（床頭櫃西側 0.3m），面向南（鏡頭）`
  - `C01 站在床頭櫃東側、櫃與窗之間 0.5m，面向西`
- 同一 scene 跨鏡必須是同一組座標；切鏡不得瞬移（除非分鏡明寫走動）。
- **180° 軸線規則**：對話正反打的所有機位必須在軸線同一側（本 scene 全部在床尾／南側），反打只反轉視線方向，**不反轉家具方位**。
- 視線/身體朝向必須與對象位置一致（誰看誰、看向哪件道具）；手部動作只能接觸伸手可及的物件（距離合理）。
- 道具位置（`propLocation`）也用世界位置：例「P01 排插、P03 舊白充電器、P06 手機在床頭櫃檯面（櫃面東半），P02 枕頭在床面/櫃面（按分鏡）」。

## 4. 真實世界物理規則（每鏡必過）

- **重力**：物件平放於桌面/床面，不懸浮；電線自然垂落、沿桌面走線；壁燈固在牆上。
- **尺度**：家具與人體比例真實（床頭櫃高 0.5–0.6m＝人膝至腰；床寬 1.5–1.8m；壁燈球罩直徑約 10cm；手機 6.1 吋）。
- **遮擋**：越肩前景人影必須在鏡頭與主體之間（近大遠小、虛焦），不可大過主體、不可擋住主體臉。
- **光**：主光＝壁燈（暖 3200K）＋窗外冷光（5600K）；牆上光斑必須跟壁燈位置一致（壁燈在右上 → 光斑在右上）。
- **禁止**：第二張床頭櫃、第二盞燈、天花板吊燈、家具左右反轉、道具瞬移、身體穿模、手穿過物件、家具浮空。
- 微觀段（macro／POV）不算同空間、不需場景錨點，但需符合內部結構物理（電路、散熱、比例）。

## 5. 提示詞編譯（T-006）規則

- 同一 scene 所有鏡的 `Room layout` 段**逐字相同**（copy 同一段），先由 Space Map 寫成世界方位句，再給「本鏡畫面」推導句。
- 每份 prompt 開頭宣告：`Scene anchor: <Picture N> = <anchor 檔名>（同一空間所有鏡共用）`。
- **不得**在提示詞寫「no nightstand」「empty floor」「no cabinet」等與錨點矛盾的句子（會覆蓋錨點 → 漂移）。
- 每鏡先寫機位（世界方位＋角度），再寫畫面左右；畫面左右必須由機位推導，不得與 anchor 相反。
- 人物站位句必須引用 Space Map 的座標（「C02 坐床東側床沿」），不得只寫「畫面中央偏左」。

## 6. T-008 審計：跨鏡場景鎖核對（必做；漏做＝審計失效）

- **並排對照圖**：打開同 scene 全部鏡的 `sheets\shotXX\sheet_001.jpg`，每鏡抽首幀／中間／末幀各 1 張，與 `SCxx` anchor 拼成一張 `T-008\shots\_scene\<scene>\compare.jpg`，用 Read 真的看。
- 逐項勾核 8 項，每項寫 `PASS/FAIL + 證據`（畫面座標 / 哪張圖）：
  1. 床／床頭板方位一致（同側、同高低）
  2. 床頭櫃 數量＝1、畫面位置與 anchor 一致（比例合理）
  3. 壁燈 數量＝1、樣式同、位置同（床頭櫃上方木飾板）→ 某鏡壁燈在別處＝FAIL
  4. 窗（百葉簾）在右後、大小與 anchor 一致
  5. 插座面板位置一致且為空
  6. 人物站位（世界座標）與上一鏡連續，無瞬移；姿勢符合物理
  7. 道具（排插／充電器／手機／枕頭）在櫃面原位、狀態一致（數量、接線）
  8. 未鏡像、無第二件家具、無多餘燈具
- 任一項 FAIL → 該鏡 `verdict: "FAIL"`，`issues[]` 標 `sceneDrift`。
- 結果必須寫入 `auditFindings.json` → `sceneAnchorCheck: { anchor, compareImage, items: [{item, verdict, evidence}] }`。
- ⚠️ 禁止只在 `shotNotes` 抄「場景鎖 ✓」；沒有 `compare.jpg` 與 8 項勾核 = 審計無效。
- 兩鏡構圖不同若真是機位不同造成（非漂移）：要寫明「機位→畫面」推導並確認不矛盾，才可 PASS。

## 7. 重抽決策（對應 Step 3）

- 場景漂移 → **禁止盲目再抽**；先回 Step 0/1 修 anchor set / Space Map / prompt，再抽。
- 同一 scene 連續 2 次抽仍漂 → 停；改 anchor（同角度 anchor 或簡化機位）。
- 重抽後必須重做 §6 的跨鏡並排核對，不得沿用舊 compare.jpg。

> 【場景資產新流程鐵律（2026-12-27 r15 用戶定；只 A／B 兩角位入 refs；T／R／G／Z 全部技能適用）】**一個 scene 只出 A／B 兩張寫實空景錨圖入 refs**，流程固定、不可跳步：① **Space Map＋Blender sets 先行**：先在 `whitebox/previz.json` 的 `sets` 按 Space Map 世界座標（單位米、Z 向上）建真實尺寸 3D 盒模型（地板、牆、牆角線、門窗、傢具、燈位、牆插；一個 SCxx 一組 sets，不鏡像）→ ② **施工圖 `SCxx_PLAN_TOPDOWN.png`**：同場景正交俯視（90° 垂直向下、剖切矮牆、16:9、2048×1152、純空景無人；+Y 上＝北、+X 右＝東）——由 `whiteboxPreviz.mjs --clay` 同源導出，不再單獨文生圖；戶外同樣用 ortho 俯視（舊 `SCxx_PLAN_MINIATURE.png` 只可選作參考、不入 refs）→ ③ **標注圖 `SCxx_PLAN_annot.png`**：同源導出——**CAM_A＝俯視圖左上角（西北角）面向右下（東南）；CAM_B＝俯視圖右下角（東南角）面向左上（西北）**（按人物站位改名時用 `clay.scenes.SCxx.camA／camB` 互換），圖上自動疊 CAM_A／CAM_B、視野楔線（HFOV≈84°）、C01／C02 站位點＋面向箭頭（`clay.scenes.SCxx.marks` 或 shots.cast 首幀）→ ④ **A／B clay 幾何真值 `SCxx_clay_CAM_A.png`／`SCxx_clay_CAM_B.png`**：同源導出——人眼高度 1.5m、水平平視、水平視場約 84°（36mm 感光 ↔ lens≈20mm）、16:9 → 家具位置／牆角線／窗牆朝向／透視的幾何真值 → ⑤ **渲染寫實空景錨圖**：以 clay A／B 為第一參考圖餵 image_edit（俯視圖＋風格圖輔參），按場景提示詞渲 `SCxx_CAM_A.png`／`SCxx_CAM_B.png`——16:9、2048×1152、**純空景無人物**（不畫主角、站位人形、前景肩背）；主牆與窗牆相互垂直並畫出清晰豎直牆角線，窗只嵌轉角後側牆帶強斜透視、不與主牆共面；家具方位同俯視圖不鏡像；反打機位不畫鏡頭後方家具；靠機位一側床頭板／枕貼近前景角落 → ⑥ **場景資產審計（PASS 才可入 refs）**：寫 `sceneAssetAudit.json`（R：<branch>/R-004/sceneAssetAudit.json；T：<branch>/T-006/telaAssets/sceneAssetAudit.json；G：<branch>/G-004/telaAssets/sceneAssetAudit.json），逐張核 16:9、純空景無人物、與俯視圖家具數量／位置一致、A／B 兩張互為 180° 對角（窗左右對調、壁燈亮與位置、牆插在燈下、唯一床頭櫃貼床頭、桌面道具對應、人物站位朝向）、無鏡像（幾何項註明「同源自 Blender sets／clay」）；跑硬閘 `node skills\T-telaPipeline\scripts\sceneAssetAuditCheck.mjs --folder "<branch>"` exit 0；任何 FAIL → 先改 sets 重導 clay → 重渲該圖再審。
> 【分鏡套用】入 `refs/` 的場景資產圖**只有 A／B 兩張**（`SCxx_CAM_A`／`SCxx_CAM_B`）；一鏡只用自己機位嗰張（A 機位鏡用 CAM_A、B 機位鏡用 CAM_B，登記 `anchorSet.json` `shots{code:錨圖}`）；施工圖、標注圖、clay A／B 一律只作母版、**永不入 refs**；`anchorSet.json` 照記 `plan`／`annot`／`clayA`／`clayB`／`anchorA`／`anchorB`／`diagonalCheck`／`shots`（`anchorA`／`anchorB` 必須同一次 clay 導出後渲出）；16:9 錨圖只作 <Picture N> 參考（不加 --firstFrame），9:16 鏡頭不得用 9:16 裁切圖當錨圖；人物站位靠人物站位鎖＋Space Map 世界座標，場景靠場景鎖。空間大到 A／B 兩角位覆蓋不了（走廊兩端／多房間）→ 拆成多個 SCxx，每個 scene 仍只兩張；微觀／POV 段不算同空間，不需場景錨圖。
> 【已廢止，不得再用】a) wide 主視角 `SCxx_BLOCKING` → 反打 `SCxx_OTS_A`／`SCxx_OTS_B` 的「同源錨圖鏈」派生寫法（不得由 wide 派生反打、不得獨立文生圖、不得由舊片抽格）；b) 逐分鏡角度逐張出圖（每 scene 只 A／B 兩張）；c) 斜視微縮模型當室內施工圖；d) 360° 白模環視視頻（固定中心機位原地旋轉）與 equirect 360° 全景圖；e) 施工圖／標注圖／clay 圖各自單獨 AI 生成、或把佢哋入 refs。


