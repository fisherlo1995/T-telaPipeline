# 跨鏡錨點矩陣與出片質檢修復（T-telaPipeline 編排層）

> 蒸餾自 `参考SKILLS\5-其他\跨镜头一致性审计工具\` 與 `参考SKILLS\4-提示词库\導演Seedance提示詞\knowledge\08_MODEL_QC_REPAIR.md`（2026-12-25）。
> 詳細判據落在 `skills\videoSkills\t8-tela-audit\references\crossShotConsistencyMatrix.md` 與 `modelQcRepair.md`；本文件是 T-007→T-008→Gate 流程中的**必過閘門與責任接口**，不重複逐條表格。

## 1. 在流水線中的位置

| 階段 | 必做 |
| --- | --- |
| Step 1.5（生成前） | 鎖定並核對「獲批錨點表」：`anchorSet.json` 每 scene 一組、`T-004 characterLock`（`Cxx`＋`Cxx_FACE.PNG`）、`T-003 sceneLock.spaceMap`、視覺聖經／已批准主視覺；填 `allowedVariations`（晝夜／情緒／場景切換／運動／平台裁切，須有 T-002／T-003 依據）。**缺錨點 STOP，不得提交生成。** |
| Step 2（逐鏡審計） | 除 T-008 原逐項檢查外，必跑「步驟 3.8 跨鏡錨點矩陣」：八維矩陣、每格證據＋0–3 級、L1–L4 修復路由、真人／AI 混合 8 項光照檢查、修復後同矩陣回歸。 |
| Step 3（問題鏡重抽） | 先過 Retake 五判；一次只改一個變量；可局部修／後期修的不整鏡重抽；同類失敗連續 2 次停抽診斷；動作鏡按三通道驗收。 |
| Step 4／5／6（Gate 1–3） | Gate 報告必須含錨點表、允許變化、矩陣摘要（3 級／2 級數量、L1–L4 路由、遺留批准）、`finalVerdict`；3 級未清零不得送 Gate；`CONDITIONAL PASS` 必須在 Gate 發送文字中明白列出遺留項與批准人。 |

## 2. 錨點與允許變化（生成前閘門）

1. 每個 scene 只有一組 anchor（同一批檔名、同一 `<Picture N>` 順序）；禁止「有櫃版／去櫃版」混用；同一 scene 所有鏡的 `Room layout` 逐字相同。
2. 每個角色有 `Cxx`＋`Cxx_FACE.PNG` 雙參考與逐字角色鎖段（`角色鎖（Cxx）：`／`CHARACTER LOCK (Cxx):`）；`segmentCheck.mjs` T5-G18 PASS 才可生成。
3. 允許變化必須先寫「依據＋批准」；沒有依據的差異（即使好看）都算非預期漂移，不得以「鏡頭運動」「風格化」口頭免責。
4. 錨點缺任何一項 → Step 1.5 直接 STOP，回 T-004／T-003／T-006 修好，不靠重抽碰運氣。

## 3. 0–3 級與 L1–L4（審計與 Gate 共用同一把尺）

- `0 匹配`；`1 有意／可容忍差異`（記理由）；`2 可局部修復漂移`（L1 局部後期／L2 定向匹配，遺留需具名批准）；`3 身份／敘事／空間衝突`（L3 約束重建／L4 敘事裁決，不得交付，必須清零）。
- 與既有 `S0–S3` 對照：3 級 ≒ S0／S1；2 級 ≒ S1／S2；1 級 ≒ 有意 S3；同一 issue 在 `issues[]` 仍用 S0–S3 並互相引用。
- 最終判定只可 `PASS`／`CONDITIONAL PASS`／`FAIL`。`CONDITIONAL PASS` 只適用「3 級＝0、2 級有具名批准」；Gate 通過紀錄 `note` 需引用批准人與遺留清單。
- 真人／AI 混合鏡：同一 LUT 不等於光照匹配；主光方向、填充／光比、反彈光、接觸陰影、環境反射、空氣層、景深、邊緣融合 8 項逐鏡核對，主體「貼上去」必須 L2 重建。

## 4. 出片質檢修復與 Retake 決策

- 五判：`keep / fix in post / edit one layer / re-roll / rewrite`。`fix in post`、`edit one layer` 優先於重抽；`re-roll` 只在 prompt 合理、抽樣不理想時；`rewrite` 必須定位到 prompt 結構／容量／因果缺陷並只改缺陷與直接依賴。
- **一次只改一個變量**；同類失敗連續 2 次 → 停抽診斷，不得把原因當已證實；動作／多鏡先標主故障層（Cut Boundary／Action Change／Relation Change／Temporal Occupancy／Frame Adherence），只修主層及直接依賴。
- 動作鏡三通道驗收：① 靜音看空間／身份／路線／受力／恢復；② 只聽聲音（接觸主音、低頻體積、聲源相位）；③ 逐幀看關鍵接觸（前後 3–5 幀：手腳、關節、握點、刃口／槍口、穿模、特效遮擋）。再過鏡內完成層＋全段狀態層。
- 模型預算：近臉台詞／強動作／場景密度三類主消耗不同時全要；`overloaded` 先拆 CUT／段或降複雜度，再考慮重抽。
- Prompt 修改依「最小修復＋優先順序」：事實／使用者硬要求 → 段落獨立性與素材控制 → 因果／空間／軸線／對白對象 → 時長台詞 → CUT 可重建 → 攝影燈光風格 → 精簡重複；一次只改一個變量並做污染檢查（當前來源／語義簇／跨欄目歸屬／必要重錨例外／負面詞邊界）。
- 密封冷審（只在入口已觸發時）：最多 2 輪、每輪新審閱者、不新增劇情／角色／道具／台詞、只收 `VERDICT: PASS | REPAIR`；無獨立審閱者時標「內部審核」，不得自稱獨立審閱。

## 5. Gate 報告與審計檔必要欄位（彙總）

- `auditScope`、`anchorTable`、`allowedVariations`
- `consistencyMatrixV2`（每格證據＋0–3 級）、`repairRouting`（L1–L4）
- `hybridLightingCheck`（如適用）、`regressionAudit`（含 `finalVerdict`）
- `retakeReview`（如本輪有 FAIL／重抽：五判、單變量、診斷、三通道、protectedFacts）
- Gate 摘要：3 級／2 級數量、遺留批准人、重抽鏡號與輪次、母版 SHA-256 是否變更（變更即重走 Gate）

## 6. 與原技能邊界

- 原 `t7-tela-generate`／`t8-tela-audit`／`t9-tela-sound-cover` 腳本契約不變；本次蒸餾只新增／更新 `t8-tela-audit` 的 SKILL.md 與 `references/crossShotConsistencyMatrix.md`、`references/modelQcRepair.md`，以及本流水線的編排規則與本文件。
- 場景錨點鐵律（2026-12-24）仍以 `references/scene-anchor-and-spatial-continuity.md` 為準；本文件補「獲批錨點表／允許變化／0–3 級／L1–L4／回歸／Retake」層。

> 【場景資產圖 16:9＋自動生成＋審計閘門鐵律（2026-12-26 用戶定；T 技能、R 技能、Z 技能全部適用）】1) 所有場景圖（場景資產圖：施工圖、wide 主視角、每張反打圖）一律 16:9 橫式（2048×1152）生成，不得用 9:16 直式裁切圖當場景錨圖；9:16 影片鏡頭生成時，16:9 錨圖只作 <Picture N> 參考（不加 --firstFrame）。2) 場景圖由管線自動生成：T-004／Z-004 依「施工圖（室內＝微縮模型圖／戶外＝鳥瞰俯視圖）→ wide 主視角 → 反打圖」同源 image-to-image 自動產出，不必等用戶手動出圖。3) 場景圖生成後必須進行審計：逐張寫入 sceneAssetAudit.json（T 系列：<branch>/T-006/telaAssets/sceneAssetAudit.json；Z 系列：<branch>/Z-004/sceneAssetAudit.json），逐項核 16:9、純空景無人物、牆面幾何（反打圖必須畫出兩面牆的豎直牆角線；窗等側牆構件只嵌在所屬側牆上、斜向透視，絕不與床頭牆／主牆共面）、家具位置（床頭櫃貼床頭不漂到床尾）、壁燈亮、牆插空、道具齊、180° 對應；全部 PASS 才可寫入 refs 並進 T-005／T-007／Z-005；任何 FAIL → 自動重生該圖再審。4) 審計硬閘：node skills/videoSkills/t4-assetExtraction/scripts/sceneAssetAuditCheck.mjs --folder <branch>（exit 0 才可入 refs／進下一階段）。
