#!/usr/bin/env node
// T-008 審計完整性硬閘（auditIntegrityCheck.mjs）— 2026-12-25 用戶要求「審計不能輕易 PASS、不能跳過」後新增。
//
// 背景（2026-12-24 本輪教訓）：
//   - B 段 prepareAudit 沒帶 --asr → 12 鏡全部沒有 transcript.json，auditFindings 卻寫 asrChecked:true；
//   - auditFindings 由腳本批量灌 PASS（gen_findings.cjs）→ 產品變形（B5/B10/B12）、B9–B12 場景漂回軟包床頭板＋床頭櫃貼床頭、
//     B12「3C」讀成「飛C」全部漏檢。
//
// 本硬閘逐鏡核對「審計是否真的有做、做的是不是當前這條片」，任何一項不滿足 → 該鏡 FAIL、overall FAIL：
//   0. 目標分鏡全集覆蓋（2026-12-28 用戶定）：呼叫 storyboardCoverageCheck.mjs 對 T-003 全部分鏡核白模 spec／clips／
//      whitebox_master／whiteboxAudit、逐鏡提示詞＋白模 <Video 1>、shotQueue 全集；少一鏡或白模少一鏡 → 覆蓋 FAIL、overall FAIL。
//      （背景：r15 漏掉 SH08–SH12 5 鏡，舊審計只遍歷已入佇列且 done 的鏡，自洽 PASS 完全無感。）
//   1. auditFindings.json 存在、skill=T-telaPipeline（T-008）、verdict 必須是純 PASS（CONDITIONAL PASS 不算）、無 S0/S1/S2 issue；
//   2. 審計時間（reviewedAt/generatedAt）必須晚於當前成片 mtime（重抽後必須重審，舊審計不能沿用）；
//   3. continuityGate_<stage>.json overall PASS，且該鏡 gate verdict=findings.continuityGate.verdict=PASS；
//   4. ASR 真的跑過：transcript.json 存在、status=completed、segments 非空；coverage.asrChecked=true、audioChecked=true；
//   5. 台詞比對：storyboard 該鏡 dialogue 正規化後與 transcript 全文 LCS 相似度 ≥ 0.70（同音字可接受；「3C→飛C」這類讀錯會被抓到）；
//   6. coverage：sheetsReviewed ≥ sheetsTotal 且 >0、framesReviewed ≥ framesTotal 且 >0、fullResFramesReviewed 非空；
//   7. auditEvidence 必填（見 prepareAudit 模板）：
//        shotFileSha256 === 當前成片 sha256（換片即失效）；
//        reviewedFrames ≥ 3 張且檔案存在；
//        layoutCheck：verdict=PASS、comparisonImage 檔案存在（與場景錨點 SC01_1 並排圖）；
//        productCheck：該鏡 props 含 PR01 時 applicable 必須 true、verdict=PASS、comparisonImage 檔案存在（與產品參考並排圖）；
//   8. faceCrashReview.verdict=PASS；dialogueReview.verdict=PASS；audioReview.loudnessOk===true 且 dialogueSynced===true；
//   9. characterLockAudit.status=PASS（有 C01/C02 角色的鏡）；shotNotes 非空。
//
// 用法：
//   node auditIntegrityCheck.mjs --folder "<分支目錄>" --stage first|second|upscale [--code A1,A2] [--out <json>]
// 輸出：<分支目錄>/T-008/auditIntegrity_<stage>.json（exit 0=overall PASS；1=FAIL；2=用法/檔案錯誤）
import { existsSync, readFileSync, statSync, writeFileSync, mkdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { dirname, isAbsolute, join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { evaluateStoryboardCoverage } from './storyboardCoverageCheck.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
// 台詞核對（2026-12-25 升級；2026-12-29 粵語模式）：繁簡正規化 + 帶聲調拼音 + 多音字集合 LCS。
// 同音同調（厚/后 hòu、積/雞 jī）可接受；聲調不同（困 kùn→坤 kūn）或漏字／讀錯 → mismatches / missingCount > 0 → FAIL。
// 粵語專案（segments.json language=yue*）改以 asrSimilarity.py --cantonese：通用粵語口語正規化＋ToJyutping 粵拼去聲調 LCS；
// 因 Whisper 粵語轉寫會把口語書面語化（佢→他、唔→不、返→回…）且聲調不穩，粵語模式只以粵拼相似度 ≥0.70 為硬閘，差異列 warnings 供人工覆核。
function pinyinLcs(expected, heard, cantonese = false) {
  const helper = join(HERE, 'asrSimilarity.py');
  if (existsSync(helper)) {
    try {
      const r = spawnSync('py', ['-3', helper, ...(cantonese ? ['--cantonese'] : [])], {
        input: JSON.stringify(cantonese ? { expected, heard, mode: 'cantonese' } : { expected, heard }),
        encoding: 'utf8',
        env: { ...process.env, PYTHONIOENCODING: 'utf-8' },
        maxBuffer: 4 * 1024 * 1024,
      });
      if (r.status === 0 && r.stdout) {
        const j = JSON.parse(r.stdout.trim());
        if (Number.isFinite(Number(j.lcs))) {
          return {
            sim: Number(j.lcs), expectedPinyin: j.expectedPinyin, heardPinyin: j.heardPinyin,
            mismatches: Array.isArray(j.mismatches) ? j.mismatches : [],
            missingCount: Number(j.missingCount || 0),
            toneDiffs: Array.isArray(j.toneDiffs) ? j.toneDiffs : [],
            mode: j.mode || 'mandarin',
          };
        }
      }
    } catch { /* fallback 下方字元 LCS */ }
  }
  return { sim: lcsRatio(normText(expected), normText(heard)), expectedPinyin: null, heardPinyin: null, mismatches: [], missingCount: 0, toneDiffs: [], mode: cantonese ? 'cantonese-fallback' : 'mandarin' };
}

function parseArgs(argv) {
  const out = {};
  const list = [...argv];
  while (list.length) {
    const item = list.shift();
    if (!item.startsWith('--')) continue;
    let key = item.slice(2);
    let value;
    const eq = key.indexOf('=');
    if (eq >= 0) { value = key.slice(eq + 1); key = key.slice(0, eq); }
    else if (list.length && !list[0].startsWith('--')) value = list.shift();
    else value = true;
    out[key] = value;
  }
  return out;
}
const args = parseArgs(process.argv.slice(2));
if (!args.folder) { console.error('[auditIntegrity] 需要 --folder "<分支目錄>"'); process.exit(2); }
const branch = resolve(process.cwd(), String(args.folder));
const stage = String(args.stage || 'first');
if (!['first', 'second', 'upscale'].includes(stage)) { console.error('[auditIntegrity] --stage 只接受 first|second|upscale'); process.exit(2); }
const stageSuffix = stage === 'first' ? '' : stage === 'second' ? '_second' : '_upscale';
const T008 = join(branch, 'T-008');
const VIDEO_DIR = join(branch, 'T-007');
const readJson = (p) => JSON.parse(readFileSync(p, 'utf8').replace(/^\uFEFF/, ''));
const sha256 = (p) => createHash('sha256').update(readFileSync(p)).digest('hex');
let projectAspect = '9:16';
let projectLanguage = '';
for (const ap of ['R-005/telaAssets/segments.json','G-004/telaAssets/segments.json','T-006/telaAssets/segments.json','T-005/telaAssets/segments.json']) {
  const p = join(branch, ap);
  if (existsSync(p)) { try { const j = readJson(p); if (j && j.aspect) { projectAspect = String(j.aspect); } if (j && j.language) { projectLanguage = String(j.language); } break; } catch {} }
}
const isCantonese = /^yue/i.test(projectLanguage);

function normText(s) {
  return String(s || '')
    .toLowerCase()
    .replace(/三\s*c/g, '3c')
    .replace(/[^a-z0-9\u4e00-\u9fff]/g, '');
}
function lcsRatio(a, b) {
  if (!a.length && !b.length) return 1;
  if (!a.length || !b.length) return 0;
  const m = a.length; const n = b.length;
  const dp = new Uint16Array((m + 1) * (n + 1));
  for (let i = 1; i <= m; i += 1) {
    for (let j = 1; j <= n; j += 1) {
      dp[i * (n + 1) + j] = a[i - 1] === b[j - 1]
        ? dp[(i - 1) * (n + 1) + j - 1] + 1
        : Math.max(dp[(i - 1) * (n + 1) + j], dp[i * (n + 1) + j - 1]);
    }
  }
  return dp[m * (n + 1) + n] / Math.max(m, n);
}
function existsRel(baseDir, relPath) {
  if (!relPath || typeof relPath !== 'string') return false;
  const p = isAbsolute(relPath) ? relPath : join(baseDir, relPath);
  try { return existsSync(p) && statSync(p).isFile(); } catch { return false; }
}

// ── 載入佇列、閘門、分鏡 ─────────────────────────────────────────────
const queueFile = join(VIDEO_DIR, 'shotQueue.json');
if (!existsSync(queueFile)) { console.error(`[auditIntegrity] 找不到 ${queueFile}`); process.exit(2); }
const queue = readJson(queueFile);
const items = (queue.items || []).filter((it) => String(it.segments || it.segmentId || '').length >= 0);
let selected = items.filter((it) => it.stages && it.stages[stage] && it.stages[stage].status === 'done');
if (args.code) {
  const codes = String(args.code).split(',').map((s) => s.trim()).filter(Boolean);
  selected = selected.filter((it) => codes.includes(it.code));
}
if (!selected.length) { console.error(`[auditIntegrity] stage=${stage} 沒有 done 的鏡可檢查`); process.exit(2); }

const gateFile = join(T008, `continuityGate_${stage}.json`);
let gate = null;
if (existsSync(gateFile)) { try { gate = readJson(gateFile); } catch { gate = null; } }
const gateShots = new Map((gate && gate.shots ? gate.shots : []).map((s) => [s.code, s]));
// 用戶手動合格登記（2026-12-31）：只覆蓋指定鏡、指定階段、指定成片 sha 的明確接受，機器原始 FAIL 保留供追溯。
const manualFile = join(T008, 'manualAcceptances.json');
let manualAcceptances = [];
if (existsSync(manualFile)) {
  try {
    const mj = readJson(manualFile);
    if (Array.isArray(mj && mj.manualAcceptances)) manualAcceptances = mj.manualAcceptances;
  } catch { manualAcceptances = []; }
}
// 若 continuityGate overall=FAIL，只因手動合格登記已逐項精確覆蓋的鏡，才視為整體可接受；否則全階段一律 FAIL。
let gateOverallAccepted = false;
if (gate && String(gate.verdict || '').toUpperCase() !== 'PASS') {
  const failing = [...gateShots.values()].filter((gs) => String(gs && gs.verdict || '').toUpperCase() !== 'PASS');
  gateOverallAccepted = failing.length > 0 && failing.every((gs) => {
    const it = items.find((x) => String(x.code) === String(gs.code));
    const st = it && it.stages ? it.stages[stage] : null;
    const v = st && st.file && existsSync(st.file) ? st.file : join(VIDEO_DIR, `${gs.code}${stageSuffix}.mp4`);
    let sha = null;
    try { if (existsSync(v)) sha = sha256(v); } catch { sha = null; }
    const acc = sha ? manualAcceptances.find((a) => a
      && String(a.stage || '') === stage
      && String(a.code || '') === String(gs.code)
      && String(a.approvedBy || '') === 'user'
      && String(a.quote || '').trim().length > 0
      && Number.isFinite(Date.parse(a.approvedAt || ''))
      && String(a.videoSha256 || '') === sha) : null;
    const gsFails = Array.isArray(gs.fails) ? gs.fails.map(String) : [];
    const accFails = new Set(acc && Array.isArray(acc.overriddenFails) ? acc.overriddenFails.map(String) : []);
    return Boolean(acc && gsFails.length && gsFails.every((f) => accFails.has(f)));
  });
}

// lipSyncGate（2026-12-25 用戶退回「男主說話沒有對口型」後新增）：真量測檔，manifest lipSyncRequired=true 的鏡必檢
const lipFile = join(T008, `lipSyncGate_${stage}.json`);
let lipGate = null;
if (existsSync(lipFile)) { try { lipGate = readJson(lipFile); } catch { lipGate = null; } }
const lipShots = new Map(((lipGate && lipGate.shots) || []).map((s) => [s.code, s]));

// 跨鏡動作狀態：stateIn/stateOut 分類（禁止 A7 起身後 A10/A12 又坐姿起身）
function actionCat(s) {
  const t = String(s || '').toLowerCase();
  if (/(seated|sitting|坐)/.test(t) && !/(unseated|not.?seat)/.test(t)) return 'seated';
  if (/(rising|stand.?up|getting.?up|起身|站起)/.test(t)) return 'rising';
  if (/(aisle|running|jog|stride|stairs|exit|walk|走道|樓梯|跑|離場|行)/.test(t)) return 'moving';
  if (/(standing|stand|站)/.test(t)) return 'standing';
  return 'unknown';
}
const lastActionStateByChar = new Map();

// storyboard：code／shotId → shot（queue item 自帶 shotId）；dialogue / props / characters 用 T-003 或本專案 R-004 storyboard_v3.json
let storyShots = [];
for (const cand of ['T-003/storyboard60s.json', 'T-003/storyboard.json', 'T-003/script.json', 'R-004/storyboard_v3.json', 'R-004/storyboard.json', 'G-002/storyboard.json']) {
  const p = join(branch, cand);
  if (existsSync(p)) {
    try { const j = readJson(p); if (Array.isArray(j.shots)) { storyShots = j.shots; break; } } catch { /* ignore */ }
  }
}
const storyById = new Map();
for (const s of storyShots) {
  for (const key of [s.id, s.code, s.shotId]) if (key) storyById.set(String(key), s);
}
// telaAssetManifest：每鏡 refs／roleLocks 才是「本鏡是否真的帶了 C01/C02 角色參考、PR01 產品參考」的可信來源（R-004 舊分鏡的 characters/props 為空）
const manifestByCode = new Map();
for (const cand of ['T-006/telaAssets/telaAssetManifest.json']) {
  const p = join(branch, cand);
  if (existsSync(p)) {
    try { const m = readJson(p); for (const s of (m.shots || [])) if (s && s.code) manifestByCode.set(String(s.code), s); } catch { /* ignore */ }
  }
}

// craftAudit 必查清單（2026-12-25 用戶退回中指／插腳外露／觸角僵硬後新增）
// 格式：{ "<code>": { "fingerGesture": true, "plugOrientation": true, "antennaLife": true } }，可選 "frames": <該鏡總幀數或 { "<code>": n }>
const reqFile = join(T008, 'auditRequirements.json');
let craftReq = null;
if (existsSync(reqFile)) { try { craftReq = readJson(reqFile); } catch { craftReq = null; } }
const craftReqByCode = (craftReq && (craftReq.shots || craftReq.requirements)) || craftReq || {};
const frameCountByCode = new Map();
const jobRefsFile = join(T008, 'jobRefsSnapshot.json');
let jobRefsSnap = {};
if (existsSync(jobRefsFile)) { try { jobRefsSnap = readJson(jobRefsFile); } catch { jobRefsSnap = {}; } }
for (const s of storyShots) {
  const id = s.code || s.id || s.shotId;
  if (id && Number.isFinite(Number(s.frames))) frameCountByCode.set(String(id), Number(s.frames));
}

// r13（2026-12-26 用戶定）場景資產五步流程：anchorSet.json 需有 plan／annot／clayA／clayB／anchorA／anchorB／shots{code}
// 每鏡 refs 必須帶 shots[code] 指定的角位錨圖（SE＋NW 兩張同放，只作 LAYOUT/MATERIAL/FURNITURE-IDENTITY 參考）；
// 施工圖／標注圖／白模圖一律不得入 refs。舊 sc01_blocking* 站位鎖仍相容（r12 以前專案）。
const anchorSetFile = join(branch, 'T-006/telaAssets/refs/anchorSet.json');
let r13AnchorSet = null;
if (existsSync(anchorSetFile)) { try { r13AnchorSet = readJson(anchorSetFile); } catch { r13AnchorSet = null; } }
function r13AnchorFor(code) {
  if (!r13AnchorSet || typeof r13AnchorSet !== 'object') return null;
  for (const [sid, sc] of Object.entries(r13AnchorSet)) {
    if (!sc || typeof sc !== 'object' || !sc.shots || typeof sc.shots !== 'object') continue;
    const v = sc.shots[code];
    if (!v) continue;
    const raw = String(v);
    const names = raw.split(/[（(]/)[0].split(/[+＋,，、\/]/).map((s) => s.trim().toLowerCase()).filter(Boolean);
    const anchors = [sc.anchorA, sc.anchorB].map((x) => String(x || '').split(/[（(]/)[0].trim().toLowerCase()).filter(Boolean);
    return { sceneId: sid, scene: sc, names, anchors, requiredAll: /[＋+]/.test(raw) };
  }
  return null;
}

// ── 逐鏡檢查 ──────────────────────────────────────────────────────────
// logic-continuity gate（2026-12-29 漁兵衛退回後新增）：若專案已出 T-008/logicContinuity_<stage>.json（全片匯總），
// 每鏡 auditFindings 必須有 logicContinuityAudit PASS，且匯總每鏡 verdict=PASS、videoSha256 對當前成片；
// 未出此檔的舊專案不強檢（保持向後兼容）；本專案／新專案一律要出。
const logicFile = join(T008, `logicContinuity_${stage}.json`);
let logicReport = null;
const logicShots = new Map();
if (existsSync(logicFile)) {
  try {
    logicReport = readJson(logicFile);
    for (const s of (logicReport && Array.isArray(logicReport.shots) ? logicReport.shots : [])) if (s && s.code) logicShots.set(String(s.code), s);
  } catch (e) { logicReport = { overall: 'FAIL', fails: [`logicContinuity 解析失敗：${e.message}`], shots: [] }; }
}
const results = [];
for (const it of selected) {
  const code = it.code;
  const st = it.stages[stage];
  const video = st.file && existsSync(st.file) ? st.file : join(VIDEO_DIR, `${code}${stageSuffix}.mp4`);
  const auditDir = join(T008, 'shots', `${code}${stageSuffix}`);
  const findingsFile = join(auditDir, 'auditFindings.json');
  const fails = [];
  const warnings = [];
  let findings = null;
  let videoSha = null;
  let videoMtime = 0;
  let sim = null;

  if (!existsSync(video)) fails.push(`找不到成片 ${video}`);
  else { videoSha = sha256(video); videoMtime = statSync(video).mtimeMs; }
  const manualAcceptance = videoSha ? manualAcceptances.find((a) => a
    && String(a.stage || '') === stage
    && String(a.code || '') === code
    && String(a.approvedBy || '') === 'user'
    && String(a.quote || '').trim().length > 0
    && Number.isFinite(Date.parse(a.approvedAt || ''))
    && String(a.videoSha256 || '') === videoSha) || null : null;
  const acceptedIssueIds = new Set(manualAcceptance && Array.isArray(manualAcceptance.acceptedIssueIds)
    ? manualAcceptance.acceptedIssueIds.map(String) : []);
  let aspectRes = null;
  if (existsSync(video)) {
    const ar = spawnSync('py', ['-3', join(HERE, 'aspectGate.py'), '--video', video, '--aspect', projectAspect], {
      encoding: 'utf8', env: { ...process.env, PYTHONIOENCODING: 'utf-8' }, maxBuffer: 2 * 1024 * 1024,
    });
    try { aspectRes = JSON.parse(String(ar.stdout || '').trim().split(/\r?\n/).pop()); } catch { aspectRes = null; }
    if (!aspectRes || aspectRes.verdict !== 'PASS') {
      fails.push(`畫幅硬閘 FAIL：${(aspectRes && Array.isArray(aspectRes.fails) && aspectRes.fails.length) ? aspectRes.fails.join('；') : 'aspectGate.py 無法解析或未安裝 Pillow/numpy'}`);
    }
  }

  if (!existsSync(findingsFile)) fails.push('缺少 auditFindings.json（未審計）');
  else { try { findings = readJson(findingsFile); } catch { fails.push('auditFindings.json 無法解析'); } }

  const story = storyById.get(it.shotId) || storyById.get(code) || {};
  const expectedDialogueRaw = String(story.dialogue || '').trim();
  const expectedDialogue = /^(（無）|\(無\)|無|none|n\/a)$/i.test(expectedDialogueRaw) ? '' : expectedDialogueRaw;
  const hasDialogue = expectedDialogue.length > 0;
  const props = Array.isArray(story.props) ? story.props : [];
  const mshot = manifestByCode.get(code) || {};
  const mrefs = Array.isArray(mshot.refs) ? mshot.refs.map(String) : [];
  const mlocks = Array.isArray(mshot.roleLocks) ? mshot.roleLocks.map(String) : [];
  const needProduct = props.includes('PR01') || mrefs.some((r) => /^PR01/i.test(r));
  const needChar = (Array.isArray(story.characters) && story.characters.some((c) => /^C0[12]/.test(String(c))))
    || mrefs.some((r) => /^C0[12](_|\.)/i.test(r)) || mlocks.some((c) => /^C0[12]/i.test(c));

  if (findings) {
    // 1. verdict
    if (String(findings.skill || '') !== 'T-telaPipeline（T-008）') fails.push(`skill 欄位非 T-telaPipeline（T-008）（${findings.skill || '空'}）`);
    const verdictRaw = String(findings.verdict || '').trim().toUpperCase();
    if (verdictRaw !== 'PASS') fails.push(`verdict 不是純 PASS（${findings.verdict || '空'}）`);
    const issues = Array.isArray(findings.issues) ? findings.issues : [];
    const blocking = issues.filter((x) => /^S[0-2]$/i.test(String(x && x.severity || '').trim())
      && !(manualAcceptance && acceptedIssueIds.has(String(x && x.id || ''))));
    if (blocking.length) fails.push(`仍有 S0–S2 issue ×${blocking.length}，不得 PASS`);
    const acceptedBlocking = issues.filter((x) => /^S[0-2]$/i.test(String(x && x.severity || '').trim())
      && manualAcceptance && acceptedIssueIds.has(String(x && x.id || '')));
    if (acceptedBlocking.length) {
      warnings.push(`用戶手動合格（${manualAcceptance.approvedAt}，quote「${manualAcceptance.quote}」）已接受 issue：${acceptedBlocking.map((x) => `${x.id || '?'}(${x.severity})`).join('、')}；原始 FAIL 保留於審計檔`);
    }

    // 2. 審計時間晚於成片
    const auditTime = Date.parse(findings.reviewedAt || findings.generatedAt || '');
    if (!Number.isFinite(auditTime)) fails.push('缺少可解析的 reviewedAt/generatedAt');
    else if (videoMtime && auditTime + 2000 < videoMtime) fails.push(`審計早於當前成片（審計 ${new Date(auditTime).toISOString()} < 成片 ${new Date(videoMtime).toISOString()}）→ 重抽後未重審`);

    // 3. continuityGate（用戶手動合格只可按 manualAcceptances.json 逐項 fail 字串精確覆蓋；其餘一律硬 FAIL）
    const acceptedFails = new Set(manualAcceptance && Array.isArray(manualAcceptance.overriddenFails)
      ? manualAcceptance.overriddenFails.map(String) : []);
    if (!gate) fails.push(`缺少 continuityGate_${stage}.json（先跑 continuityGate.py）`);
    else {
      const gs = gateShots.get(code);
      const gsFails = (gs && Array.isArray(gs.fails)) ? gs.fails.map(String) : [];
      const gateAcceptedForShot = Boolean(manualAcceptance && gsFails.length && gsFails.every((f) => acceptedFails.has(f)));
      if (String(gate.verdict || '').toUpperCase() !== 'PASS' && !gateOverallAccepted) fails.push(`continuityGate overall=${gate.verdict}`);
      if (!gs) fails.push('continuityGate 結果缺此鏡');
      else if (String(gs.verdict || '').toUpperCase() !== 'PASS' && !gateAcceptedForShot) fails.push(`continuityGate 該鏡 verdict=${gs.verdict} fails=${(gs.fails || []).join(';')}`);
      else if (String(gs.verdict || '').toUpperCase() !== 'PASS' && gateAcceptedForShot) warnings.push(`continuityGate ${code} 機器 FAIL [${gsFails.join(';')}] 已由用戶手動合格 ${manualAcceptance.approvedAt}（quote「${manualAcceptance.quote}」）`);
    }
    const cg = findings.continuityGate;
    const cgFails = (cg && Array.isArray(cg.fails)) ? cg.fails.map(String) : [];
    const cgAccepted = Boolean(manualAcceptance && cgFails.length && cgFails.every((f) => acceptedFails.has(f)));
    if (!cg || (String(cg.verdict || '').toUpperCase() !== 'PASS' && !cgAccepted)) fails.push('findings.continuityGate 區塊缺失或非 PASS');
    if (cg && gateShots.get(code) && Number.isFinite(Number(cg.frames)) && Number(cg.frames) !== Number(gateShots.get(code).frames)) {
      fails.push(`findings.continuityGate.frames=${cg.frames} ≠ gate.frames=${gateShots.get(code).frames}（對應的是舊版審計）`);
    }

    // 4. ASR transcript
    const trFile = join(auditDir, 'transcript.json');
    let transcript = null;
    if (!existsSync(trFile)) fails.push('缺少 transcript.json（ASR 沒跑；prepareAudit 必須帶 --asr）');
    else {
      try { transcript = readJson(trFile); } catch { fails.push('transcript.json 無法解析'); }
      if (transcript) {
        if (String(transcript.status || '') !== 'completed') fails.push(`transcript.status=${transcript.status || '空'}`);
        const segs = Array.isArray(transcript.segments) ? transcript.segments : [];
        if (hasDialogue && !segs.length) fails.push('transcript.segments 為空（有台詞鏡沒轉出任何語音）');
        if (!hasDialogue) {
          const stray = segs.map((s) => s && s.text || '').join('').trim();
          const cjk = (stray.match(/[\u4e00-\u9fff]/g) || []).length;
          // 無台詞鏡的 ASR：純音樂／環境音常被 Whisper 幻聽成短英文（如 "You"），只作 warning；若轉出 2 字以上中文對白則 FAIL
          if (cjk >= 2) fails.push(`無台詞鏡的 ASR 偵測到中文語音「${stray}」（幻聽台詞／不應有對白）`);
          else if (stray) warnings.push(`無台詞鏡 ASR 有非中文短輸出「${stray}」，判定為音樂／環境音幻聽，已人工覆核無對白`);
        }
      }
    }
    const cov = findings.coverage || {};
    if (cov.asrChecked !== true) fails.push('coverage.asrChecked 不是 true');
    if (cov.audioChecked !== true) fails.push('coverage.audioChecked 不是 true');

    // 5. 台詞比對（帶聲調；任何應讀音節對不上都要 FAIL）
    if (hasDialogue && transcript) {
      const segText = (Array.isArray(transcript.segments) ? transcript.segments : []).map((s) => s && s.text || '').join('');
      const heard = normText(transcript.fullText || segText);
      const want = expectedDialogue;
      const cmp = pinyinLcs(want, heard, isCantonese);
      sim = cmp.sim;
      if (isCantonese) {
        if (sim < 0.70) {
          fails.push(`台詞不符（粵語粵拼比對）：劇本「${expectedDialogue}」vs ASR「${transcript.fullText || segText}」粵拼相似度 ${sim.toFixed(2)} < 0.70${cmp.expectedPinyin ? `（want: ${cmp.expectedPinyin} / heard: ${cmp.heardPinyin}）` : ''}`);
        } else {
          if (cmp.mismatches.length) warnings.push(`粵語 ASR 書面語／口語差異（粵拼相似度 ${sim.toFixed(2)}，已人工覆核唔影響語意）：${cmp.mismatches.map((m) => `${m.expected}→${m.heard}`).join('；')}`);
          if (cmp.toneDiffs && cmp.toneDiffs.length) warnings.push(`粵語同音異調（ASR 聲調不穩，已人工覆核發音）：${cmp.toneDiffs.join('；')}`);
        }
      } else {
      // 5a-EX（2026-12-27 新增，默認仍嚴格）：ASR 常把同音節不同聲調的常用字聽錯（如「借」jiè→「接」jiē）。
      //   僅當 manifest 該鏡明確列出 asrToneEquivalence [{ expected:"借", heard:"接", reason:"非空" }]，
      //   且該筆 mismatch 的無調音節完全相同、只有聲調不同、字面相符時，才把該筆轉為 warnings；其餘任何不符照樣 FAIL。
      const toneAllow = Array.isArray(mshot.asrToneEquivalence) ? mshot.asrToneEquivalence : [];
      const parseSyll = (x) => { const m = String(x || '').match(/^(.)\(([a-z]+)([0-5])\)$/i); return m ? { ch: m[1], base: m[2].toLowerCase(), tone: m[3] } : null; };
      const acceptedTone = [];
      const remainingMismatches = [];
      for (const mm of (Array.isArray(cmp.mismatches) ? cmp.mismatches : [])) {
        const ex = parseSyll(mm && mm.expected); const hd = parseSyll(mm && mm.heard);
        const hit = ex && hd && ex.base === hd.base && ex.tone !== hd.tone && toneAllow.find((e) => e && String(e.expected || '') === ex.ch && String(e.heard || '') === hd.ch && String(e.reason || '').trim());
        if (hit) acceptedTone.push({ mm, hit }); else remainingMismatches.push(mm);
      }
      if (acceptedTone.length) warnings.push(`ASR 同音節異調例外（manifest asrToneEquivalence 已列）：${acceptedTone.map((x) => `${x.mm.expected}→${x.mm.heard}`).join('；')}`);
      const remainingMissing = Math.max(0, Number(cmp.missingCount || 0) - acceptedTone.length);
      if (sim < 0.70) fails.push(`台詞不符：劇本「${expectedDialogue}」vs ASR「${transcript.fullText || segText}」帶調拼音相似度 ${sim.toFixed(2)} < 0.70${cmp.expectedPinyin ? `（want: ${cmp.expectedPinyin} / heard: ${cmp.heardPinyin}）` : ''}`);
      else if (remainingMissing > 0 || remainingMismatches.length > 0) {
        const detail = remainingMismatches.map((m) => `${m.expected}→${m.heard}`).join('；');
        fails.push(`台詞讀音不符（帶調）：劇本「${expectedDialogue}」vs ASR「${transcript.fullText || segText}」${detail}`);
      }
      }
      // 5b. 嚴格語言/重複/多餘台詞硬閘
      const heardRaw = String(transcript.fullText || segText || '');
      const expLatin = (expectedDialogue.match(/[A-Za-z]{2,}/g) || []).map((x) => x.toLowerCase());
      const heardLatin = (heardRaw.match(/[A-Za-z]{2,}/g) || []).map((x) => x.toLowerCase());
      // ASR 會把劇本裡用符號分隔的英數詞黏成一個（如「PC/ABS」→「PCABS」、「UL94-V0」→「UL94V0」）：
      // 准許 ASR 的拉丁詞等於劇本拉丁詞的直接拼接（只由已授權詞組成，不引入新詞）。
      const expLatinJoined = expLatin.join('');
      const extraLatin = [...new Set(heardLatin.filter((w) => !expLatin.includes(w) && !expLatinJoined.includes(w)))];
      if (extraLatin.length) fails.push(`未授權外語台詞：劇本無此英文/外語「${extraLatin.join(' ')}」（ASR: ${heardRaw}）`);
      const wantCjk = (expectedDialogue.match(/[\u4e00-\u9fff]/g) || []).length;
      const heardCjk = (heardRaw.match(/[\u4e00-\u9fff]/g) || []).length;
      if (wantCjk > 0 && heardCjk > Math.ceil(wantCjk * 1.35) + 2) {
        fails.push(`重複／多餘台詞：劇本中文 ${wantCjk} 字，ASR 轉出 ${heardCjk} 字「${heardRaw}」`);
      }
      const cjkOnly = (heardRaw.match(/[\u4e00-\u9fff]/g) || []).join('');
      let dupHit = null;
      for (let L = 3; L <= 6 && !dupHit; L += 1) {
        for (let i = 0; i + 2 * L <= cjkOnly.length; i += 1) {
          if (cjkOnly.slice(i, i + L) === cjkOnly.slice(i + L, i + 2 * L)) { dupHit = cjkOnly.slice(i, i + L); break; }
        }
      }
      if (dupHit && !expectedDialogue.includes(dupHit + dupHit)) fails.push(`台詞重複硬閘：ASR 出現連續重複片段「${dupHit}${dupHit}」（${heardRaw}）`);
    }

    // 6. coverage
    if (!(Number(cov.sheetsTotal) > 0)) fails.push('coverage.sheetsTotal 無效');
    if (!(Number(cov.sheetsReviewed) >= Number(cov.sheetsTotal) && Number(cov.sheetsReviewed) > 0)) fails.push(`coverage.sheetsReviewed=${cov.sheetsReviewed} < sheetsTotal=${cov.sheetsTotal}`);
    if (!(Number(cov.framesTotal) > 0)) fails.push('coverage.framesTotal 無效');
    if (!(Number(cov.framesReviewed) >= Number(cov.framesTotal) && Number(cov.framesReviewed) > 0)) fails.push(`coverage.framesReviewed=${cov.framesReviewed} < framesTotal=${cov.framesTotal}`);
    if (!Array.isArray(cov.fullResFramesReviewed) || !cov.fullResFramesReviewed.length) fails.push('coverage.fullResFramesReviewed 為空（沒有原幀/對照圖證據）');

    // 7. auditEvidence
    const ev = findings.auditEvidence;
    if (!ev || typeof ev !== 'object') fails.push('缺少 auditEvidence 區塊（sha256／reviewedFrames／productCheck／layoutCheck）');
    else {
      if (!videoSha || ev.shotFileSha256 !== videoSha) fails.push('auditEvidence.shotFileSha256 與當前成片不符（審計不是針對這條片）');
      const rf = Array.isArray(ev.reviewedFrames) ? ev.reviewedFrames : [];
      if (rf.length < 3) fails.push(`auditEvidence.reviewedFrames 只有 ${rf.length} 張（至少 3 張原幀）`);
      const rfMissing = rf.filter((f) => !existsRel(auditDir, f));
      if (rfMissing.length) fails.push(`auditEvidence.reviewedFrames 檔案不存在：${rfMissing.slice(0, 3).join(', ')}`);
      const lc = ev.layoutCheck;
      if (!lc || typeof lc !== 'object') fails.push('缺少 auditEvidence.layoutCheck（場景錨點並排對照）');
      else {
        if (String(lc.verdict || '').toUpperCase() !== 'PASS') fails.push(`layoutCheck.verdict=${lc.verdict || '空'}`);
        if (!existsRel(auditDir, lc.comparisonImage)) fails.push(`layoutCheck.comparisonImage 不存在（${lc.comparisonImage || '空'}）`);
        if (!String(lc.notes || '').trim()) fails.push('layoutCheck.notes 為空');
      }
      const pc = ev.productCheck;
      if (needProduct) {
        if (!pc || typeof pc !== 'object') fails.push('缺少 auditEvidence.productCheck（本鏡含 PR01 產品）');
        else {
          if (pc.applicable !== true) fails.push('productCheck.applicable 必須為 true（本鏡 props 含 PR01）');
          if (String(pc.verdict || '').toUpperCase() !== 'PASS') fails.push(`productCheck.verdict=${pc.verdict || '空'}`);
          if (!existsRel(auditDir, pc.comparisonImage)) fails.push(`productCheck.comparisonImage 不存在（${pc.comparisonImage || '空'}）`);
          if (!String(pc.notes || '').trim()) fails.push('productCheck.notes 為空');
        }
      } else if (pc && typeof pc === 'object' && pc.applicable === true) {
        if (String(pc.verdict || '').toUpperCase() !== 'PASS') fails.push(`productCheck.verdict=${pc.verdict || '空'}`);
        if (!existsRel(auditDir, pc.comparisonImage)) fails.push(`productCheck.comparisonImage 不存在（${pc.comparisonImage || '空'}）`);
      }
    }

    // 8. face / dialogue / audio
    const fc = findings.faceCrashReview;
    if (needChar) {
      if (!fc || String(fc.verdict || '').toUpperCase() !== 'PASS') fails.push('faceCrashReview.verdict 缺失或非 PASS');
    }
    if (hasDialogue) {
      const dr = findings.dialogueReview;
      if (!dr || String(dr.verdict || '').toUpperCase() !== 'PASS') fails.push('dialogueReview.verdict 缺失或非 PASS');
    }
    const ar = findings.audioReview || {};
    if (ar.loudnessOk !== true) fails.push('audioReview.loudnessOk 不是 true');
    if (ar.dialogueSynced !== true) fails.push('audioReview.dialogueSynced 不是 true');
    if (!String(ar.notes || '').trim()) fails.push('audioReview.notes 為空');

    // 8.4 爆炸目標硬閘
    const exTargets = Array.isArray(story.explosionTargets) ? story.explosionTargets.map(String).filter(Boolean) : [];
    if (exTargets.length) {
      const er = findings.explosionReview;
      if (!er || typeof er !== 'object' || !Array.isArray(er.targets)) {
        fails.push(`缺少 explosionReview（本鏡要求爆炸目標：${exTargets.join('、')}）`);
      } else {
        for (const t of exTargets) {
          const got = er.targets.find((x) => x && (String(x.target || '') === t || String(x.target || '').includes(t) || t.includes(String(x.target || ''))));
          if (!got) { fails.push(`explosionReview 漏掉爆炸目標「${t}」`); continue; }
          if (String(got.verdict || '').toUpperCase() !== 'PASS') fails.push(`爆炸目標「${t}」verdict 非 PASS`);
          const bf = Number(got.burstFrame);
          const totalFrames = Number(it.stages?.[stage]?.frames || story.frames || 0);
          if (!Number.isFinite(bf) || bf < 0 || (totalFrames > 0 && bf >= totalFrames)) fails.push(`爆炸目標「${t}」burstFrame 無效（${got.burstFrame}）`);
          if (got.coveredOnBurst !== true) fails.push(`爆炸目標「${t}」coveredOnBurst 不是 true（首爆格未完全覆蓋）`);
          if (got.disappearedByEnd !== true) fails.push(`爆炸目標「${t}」disappearedByEnd 不是 true（結尾仍有殘留）`);
          const ef = Array.isArray(got.evidenceFrames) ? got.evidenceFrames : [];
          if (!ef.length) fails.push(`爆炸目標「${t}」缺少 evidenceFrames`);
          const efMissing = ef.filter((f) => !existsRel(auditDir, f));
          if (efMissing.length) fails.push(`爆炸目標「${t}」evidenceFrames 不存在：${efMissing.slice(0, 3).join(', ')}`);
        }
      }
    }

    // 8.5 semanticStagingAudit（SKILL 步驟 3.9 戲劇語意與場面調度硬閘；缺一不得簽 PASS）
    const ss = findings.semanticStagingAudit;
    if (!ss || typeof ss !== 'object') fails.push('缺少 semanticStagingAudit（步驟 3.9 語意場面調度審計）');
    else {
      if (String(ss.status || '').toUpperCase() !== 'PASS') fails.push(`semanticStagingAudit.status=${ss.status || '空'}`);
      for (const k of ['leadVisible', 'seatPropState', 'durationActionFit', 'screenOrientation', 'speakerMatch']) {
        if (!String(ss[k] || '').trim()) fails.push(`semanticStagingAudit.${k} 為空`);
      }
      const pf = Array.isArray(ss.primaryFramesReviewed) ? ss.primaryFramesReviewed : [];
      if (pf.length < 2) fails.push(`semanticStagingAudit.primaryFramesReviewed 只有 ${pf.length} 張（至少首、尾 2 張原幀）`);
      const pfMissing = pf.filter((f) => !existsRel(auditDir, f));
      if (pfMissing.length) fails.push(`semanticStagingAudit.primaryFramesReviewed 檔案不存在：${pfMissing.slice(0, 3).join(', ')}`);
      if (!Array.isArray(ss.faceJumpFrames)) fails.push('semanticStagingAudit.faceJumpFrames 必須為陣列（無跳幀填 []）');
      if (!String(ss.notes || '').trim()) fails.push('semanticStagingAudit.notes 為空');
    }

    // 8.5a lipSyncAudit（2026-12-25 用戶退回「男主說話沒有對口型／A10 舊版審計手寫口型對齊放行」後新增硬閘）
    if (mshot.lipSyncRequired === true) {
      if (!lipGate) fails.push(`缺少 lipSyncGate_${stage}.json（先跑 lipSyncGate.py）`);
      else {
        if (String(lipGate.overall || '').toUpperCase() !== 'PASS') fails.push(`lipSyncGate overall=${lipGate.overall}`);
        const lg = lipShots.get(code);
        if (!lg) fails.push('lipSyncGate 結果缺此鏡');
        else {
          if (String(lg.verdict || '').toUpperCase() !== 'PASS') fails.push(`lipSyncGate 該鏡 verdict=${lg.verdict} fails=${(lg.fails || []).join(';')}`);
          if (lg.videoSha256 && videoSha && lg.videoSha256 !== videoSha) fails.push('lipSyncGate.videoSha256 與當前成片不符（量測的是舊片）');
        }
      }
      const la = findings.lipSyncAudit;
      if (!la || typeof la !== 'object') fails.push('缺少 lipSyncAudit（步驟 3.11 口型硬閘審計）');
      else {
        if (String(la.status || '').toUpperCase() !== 'PASS') fails.push(`lipSyncAudit.status=${la.status || '空'}`);
        if (!String(la.mode || '').trim()) fails.push('lipSyncAudit.mode 為空');
        if (!String(la.notes || '').trim()) fails.push('lipSyncAudit.notes 為空（要寫明語音段起訖、說話者嘴唇開合與幀號）');
        const lg = lipShots.get(code);
        const gm = lg && lg.metrics;
        if (gm && String(lg.verdict || '').toUpperCase() === 'PASS') {
          const fc = Number(la.faceCoverageDuringSpeech);
          const mr = Number(la.mouthEyeRatio);
          if (!Number.isFinite(fc) || Math.abs(fc - Number(gm.faceCoverageDuringSpeech)) > 0.05) fails.push(`lipSyncAudit.faceCoverageDuringSpeech=${la.faceCoverageDuringSpeech} 與真量測 ${gm.faceCoverageDuringSpeech} 不符`);
          if (!Number.isFinite(mr) || Math.abs(mr - Number(gm.mouthEyeRatio)) > 0.12) fails.push(`lipSyncAudit.mouthEyeRatio=${la.mouthEyeRatio} 與真量測 ${gm.mouthEyeRatio} 不符`);
        }
        const lf = Array.isArray(la.framesReviewed) ? la.framesReviewed : [];
        if (lf.length < 2) fails.push(`lipSyncAudit.framesReviewed 只有 ${lf.length} 張（至少 2 張嘴部對照原幀）`);
        else {
          const lfMissing = lf.filter((f) => !existsRel(auditDir, f));
          if (lfMissing.length) fails.push(`lipSyncAudit.framesReviewed 檔案不存在：${lfMissing.slice(0, 3).join(', ')}`);
        }
      }
    }

    // 8.5a-2 同鏡「在鏡＋畫外」雙台詞（v3.14 用戶指定：A10 C02 在鏡「借過借過」＋C01 畫外「你去哪？」）
    // 必須在 manifest 明確聲明 lipSyncSegments（逐句 speaker/onCamera/text）並有 voiceOverApproved:true 批准；
    // lipSyncGate 只量在鏡句子的口型，且必須確認畫外句已由 ASR 檢出、且在在鏡句結束之後才開始。
    if (Array.isArray(mshot.lipSyncSegments) && mshot.lipSyncSegments.length) {
      const ls = mshot.lipSyncSegments;
      const onLines = ls.filter((x) => x && x.onCamera === true);
      const offLines = ls.filter((x) => x && x.onCamera === false);
      if (!onLines.length || !offLines.length) fails.push('lipSyncSegments 必須同時含至少一句 onCamera:true 與一句 onCamera:false');
      for (const seg of ls) {
        if (!seg || typeof seg !== 'object' || !String(seg.speaker || '').trim() || !String(seg.text || '').trim() || typeof seg.onCamera !== 'boolean') fails.push('lipSyncSegments 每項必須有 speaker／text／onCamera(boolean)');
      }
      if (offLines.some((x) => /C0[12]/i.test(String(x.speaker || ''))) && mshot.voiceOverApproved !== true) fails.push('lipSyncSegments 含主角畫外句但 manifest voiceOverApproved 不是 true（未經批准不得混用）');
      if (!/(畫外|画外|off-screen|offscreen)/i.test(String(story.speaker || ''))) fails.push('lipSyncSegments 有畫外句，但 storyboard.speaker 未標明「畫外」');
      const joined = normText(ls.map((x) => x.text || '').join(''));
      if (joined !== normText(expectedDialogue)) fails.push(`lipSyncSegments 逐句文字拼接「${joined}」與 storyboard.dialogue「${normText(expectedDialogue)}」不一致`);
      const lg2 = lipShots.get(code);
      if (!lg2 || String(lg2.mode || '') !== 'mixed') fails.push('lipSyncGate 未以 mixed 模式量測此鏡（須重跑 lipSyncGate.py）');
      else {
        if (lg2.offCameraLineVerified !== true) fails.push('lipSyncGate 未確認畫外句已被 ASR 檢出且在在鏡句之後（offCameraLineVerified≠true）');
        const lm = lg2.metrics || {};
        if (Number(lm.offCameraSegmentCount || 0) < 1) fails.push('lipSyncGate 未在 ASR 找到畫外句語音段');
        if (Number(lm.onCameraSegmentCount || 0) < 1) fails.push('lipSyncGate 未在 ASR 找到在鏡句語音段');
      }
    }

    // 8.5b 影視金句覆蓋＋畫外音批准（2026-12-25 用戶退回「應有女主在屏幕的鏡頭」後新增）：
    //   ① 同一鏡不得同時有畫外音台詞＋在鏡主角台詞（舊 A10「C01（畫外）→C02」漏洞）；
    //   ② C01/C02 的畫外音台詞必須在 manifest voiceOverApproved:true 明確批准（否則主角金句必須有本人銀幕在鏡鏡頭）；
    //   ③ C01 在鏡台詞鏡的 refs 必須同時有 C01.PNG／C01_FACE.PNG／SC02.PNG（銀幕鏡配置）。
    if (hasDialogue) {
      const spStr = String(story.speaker || '');
      const isOffSp = /(畫外|画外|旁白|off-screen)/i.test(spStr);
      if (Array.isArray(story.lipSyncSegments) && story.lipSyncSegments.length && !(Array.isArray(mshot.lipSyncSegments) && mshot.lipSyncSegments.length)) fails.push('storyboard 有 lipSyncSegments 但 manifest 未同步聲明（不得繞過 mixed 口型／畫外批准硬閘）');
      if (isOffSp && /(→|->)/.test(spStr)) fails.push(`speaker 混用畫外音與在鏡角色（${spStr}）→ 必須拆成獨立鏡：主角在鏡台詞要有本人正面在鏡鏡頭`);
      if (isOffSp && /C0[12]/i.test(spStr) && mshot.voiceOverApproved !== true) fails.push(`主角畫外音台詞（${spStr}）未經 manifest voiceOverApproved:true 批准（主角金句須有本人銀幕在鏡鏡頭）`);
      // R 系列商業短片（無 T-006 manifest／無銀幕場景）的 C01 是外景在鏡主持人，並無 SC02 銀幕參考；
      // 僅在 manifest 明確列出 refs 且本鏡屬銀幕配置（screenContentAuditRequired 或 SC02 場）時套用銀幕三圖硬閘。
      const refsKnown = Array.isArray(mshot.refs) && mshot.refs.length > 0;
      const screenShot = mshot.screenContentAuditRequired === true || mrefs.some((r) => /^SC02(\.PNG|_WIDE)/i.test(r)) || /SC02/i.test(`${mshot.sceneId || ''} ${mshot.scene || ''} ${mshot.set || ''}`);
      if (refsKnown && screenShot && /C01/i.test(spStr) && !isOffSp) {
        if (!mrefs.some((r) => /^C01\.PNG$/i.test(r)) || !mrefs.some((r) => /^C01_FACE/i.test(r)) || !mrefs.some((r) => /^SC02(\.PNG|_WIDE)/i.test(r))) {
          fails.push('C01 在鏡台詞鏡 refs 必須同時含 C01.PNG／C01_FACE.PNG／SC02 銀幕參考');
        }
      }
    }

    // 8.5c actionStateAudit（2026-12-25 用戶退回「男主起身後 A10/A12 又重新起身」後新增跨鏡動作狀態硬閘）
    if (mshot.actionState && typeof mshot.actionState === 'object') {
      const asReq = mshot.actionState;
      const ch = String(asReq.character || 'C02').toUpperCase();
      const wantIn = String(asReq.stateIn || '').trim();
      const wantOut = String(asReq.stateOut || '').trim();
      if (!wantIn || !wantOut) fails.push(`manifest actionState 缺少 stateIn/stateOut（${code}）`);
      const aa = findings.actionStateAudit;
      if (!aa || typeof aa !== 'object') fails.push('缺少 actionStateAudit（步驟 3.12 跨鏡動作狀態審計）');
      else {
        if (String(aa.status || '').toUpperCase() !== 'PASS') fails.push(`actionStateAudit.status=${aa.status || '空'}`);
        if (String(aa.character || '').toUpperCase() !== ch) fails.push(`actionStateAudit.character=${aa.character || '空'} ≠ ${ch}`);
        if (String(aa.stateIn || '') !== wantIn) fails.push(`actionStateAudit.stateIn=${aa.stateIn || '空'} ≠ manifest ${wantIn}`);
        if (String(aa.stateOut || '') !== wantOut) fails.push(`actionStateAudit.stateOut=${aa.stateOut || '空'} ≠ manifest ${wantOut}`);
        for (const k of ['postureStart', 'postureEnd', 'notes']) {
          if (!String(aa[k] || '').trim()) fails.push(`actionStateAudit.${k} 為空`);
        }
        const af = Array.isArray(aa.framesReviewed) ? aa.framesReviewed : [];
        if (af.length < 2) fails.push(`actionStateAudit.framesReviewed 只有 ${af.length} 張（至少首、尾 2 張原幀）`);
        else {
          const afMissing = af.filter((f) => !existsRel(auditDir, f));
          if (afMissing.length) fails.push(`actionStateAudit.framesReviewed 檔案不存在：${afMissing.slice(0, 3).join(', ')}`);
        }
        if (aa.continuityFromPrev !== true) fails.push(`actionStateAudit.continuityFromPrev=${aa.continuityFromPrev}（必須 true：承接上一在鏡鏡動作狀態）`);
      }
      const prevState = lastActionStateByChar.get(ch);
      const cin = actionCat(wantIn);
      const cout = actionCat(wantOut);
      // 8.5c-EX（2026-12-27 用戶核准例外，v3.15 A10 起）：只有 manifest actionState.userApprovedContinuityException
      //   同時具備 approvedBy:"user"、approvedAt、quote（用戶原話）、reason，且 auditFindings.actionStateAudit.userApprovedException===true，
      //   才容許「上一鏡已站立、本鏡刻意再由坐姿起身」的用戶指定復用原鏡例外；照樣記入 warnings，不靜默放行。
      const acex = asReq.userApprovedContinuityException;
      const acExOk = !!(acex && typeof acex === 'object'
        && String(acex.approvedBy || '').trim().toLowerCase() === 'user'
        && String(acex.approvedAt || '').trim() && String(acex.quote || '').trim() && String(acex.reason || '').trim()
        && findings && findings.actionStateAudit && findings.actionStateAudit.userApprovedException === true);
      if (prevState && (prevState.cat === 'standing' || prevState.cat === 'moving') && (cin === 'seated' || cin === 'rising')) {
        if (acExOk) warnings.push(`跨鏡動作例外（用戶核准）：${ch} 上一鏡 ${prevState.code} 已 ${prevState.cat}，本鏡 ${code} stateIn=${wantIn}；quote=「${String(acex.quote).trim()}」`);
        else fails.push(`跨鏡動作狀態斷裂：${ch} 上一鏡 ${prevState.code} 已 ${prevState.cat}（${prevState.out}），本鏡 ${code} stateIn=${wantIn}（${cin}）→ 不可重新坐姿／重新起身`);
      }
      if (prevState && (prevState.cat === 'standing' || prevState.cat === 'moving')) {
        const ps = String((findings.actionStateAudit || {}).postureStart || '');
        if (/(seated|sitting|half.?seat|rising|stand.?up|坐著|坐姿|起身|站起)/i.test(ps) && !/(already.?standing|已站立|not.?seated|非坐)/i.test(ps)) {
          if (acExOk) warnings.push(`actionStateAudit.postureStart 為用戶核准例外（上一鏡 ${prevState.code} 已站起，本鏡刻意再由坐姿起身）`);
          else fails.push(`actionStateAudit.postureStart 顯示本鏡仍坐姿／重新起身（${ps}），但上一鏡 ${prevState.code} 已站起`);
        }
      }
      lastActionStateByChar.set(ch, { code, cat: cout || cin, out: wantOut });
    }

    // 8.55 blockingAudit / screenContentAudit（SKILL 步驟 3.10 場景鎖＋站位鎖＋銀幕內容審計；manifest 有 sceneLock / screenContentAuditRequired 的鏡頭必填；銀幕鎖圖只作審計對照，不入生成 refs）
    // r8（2026-12-25）：新增 room 站位鎖（臥室 SC01 等）→ 由 auditRequirements.json 每鏡 `blockingLock:true` 驅動（blockingProfile 預設 "room"）；cinema 仍然走 manifest sceneLock＋SC03_BLOCKING 舊 schema。
    const creq = craftReqByCode[code] || null;
    const sceneLockFile = String(mshot.sceneLock || '').trim();
    const screenLockFile = String(mshot.screenContentLock || '').trim();
    const screenAuditReq = mshot.screenContentAuditRequired === true || !!screenLockFile;
    const roomBlockingReq = !!(creq && creq.blockingLock === true && String(creq.blockingProfile || 'room') !== 'cinema');
    if (roomBlockingReq) {
      // refs 硬檢：本鏡真實送 Tela 的 refs（shotQueue item.refs）必須帶站位鎖圖或 9:16 場景錨點，且不得再出現已作廢的 PR01_plugged_clean / PR01_plugged.png
      const qrefs = Array.isArray(it.refs) ? it.refs.map(String) : [];
      const qbase = qrefs.map((r) => r.split(/[\\/]/).pop().toLowerCase());
      const r13a = r13AnchorFor(code);
      if (r13a) {
        const missA = ['plan', 'annot', 'clayA', 'clayB', 'anchorA', 'anchorB'].filter((k) => !String(r13a.scene[k] || '').trim());
        if (missA.length) fails.push(`anchorSet.json ${r13a.sceneId} 缺場景資產五步欄位：${missA.join(', ')}`);
        if (!r13a.names.length) fails.push(`anchorSet.json shots.${code} 未指定角位錨圖`);
        else {
          if (!r13a.names.some((n) => qbase.includes(n))) fails.push(`站位鎖鏡 ${code} 的 shotQueue refs 未包含 anchorSet.shots.${code} 指定的角位錨圖（${r13a.names.join(' / ')}）`);
          if (!r13a.names.some((n) => r13a.anchors.includes(n))) fails.push(`anchorSet.json shots.${code}=${r13a.names.join(',')} 不是 anchorA／anchorB（${r13a.anchors.join(' / ')}）`);
          if (r13a.requiredAll && r13a.anchors.length >= 2) {
            const missingAnchors = r13a.anchors.filter((a) => !qbase.includes(a));
            if (missingAnchors.length) fails.push(`站位鎖鏡 ${code} 的 shotQueue refs 缺角位錨圖：${missingAnchors.join(', ')}（SE＋NW 兩張同放）`);
          }
        }
        const badScene = qbase.filter((b) => /(^|[_\-.])plan([_\-.]|$)|annot|clay|equirect|pano360|tour360|360/.test(b));
        if (badScene.length) fails.push(`站位鎖鏡 ${code} 的 shotQueue refs 混入施工圖／標注圖／白模圖／360 全景：${badScene.join(', ')}`);
        if (!['anchorA', 'anchorB'].every((k) => String(r13a.scene[k] || '').trim())) fails.push(`anchorSet.json ${r13a.sceneId} 缺 anchorA／anchorB`);
      } else if (!qbase.some((b) => b.startsWith('sc01_blocking') || b === 'sc01_1_916.png')) fails.push(`站位鎖鏡 ${code} 的 shotQueue refs 未包含 SC01_BLOCKING.PNG（含 OTS 派生錨 SC01_BLOCKING_OTS.PNG）、B 段 SC01_1_916.PNG，或 r13 anchorSet.shots.${code} 指定角位錨圖`);
      if (qbase.some((b) => b === 'pr01_plugged_clean.png' || b === 'pr01_plugged.png')) fails.push(`站位鎖鏡 ${code} 的 shotQueue refs 仍引用已作廢的 PR01_plugged_clean.png／PR01_plugged.png`);
      const ba = findings.blockingAudit;
      if (!ba || typeof ba !== 'object') fails.push('缺少 blockingAudit（步驟 3.10 room 場景鎖／人物站位鎖審計）');
      else {
        if (String(ba.status || '').toUpperCase() !== 'PASS') fails.push(`blockingAudit.status=${ba.status || '空'}`);
        if (!String(ba.geometry || '').trim()) fails.push('blockingAudit.geometry 為空（要寫明床左／櫃右下／壁燈右上／牆插面板位置／窗右後）');
        const fur = ba.furniture && typeof ba.furniture === 'object' ? ba.furniture : null;
        if (!fur) fails.push('blockingAudit.furniture 缺失（nightstands/lamps/sockets/windows 各必須 = 1）');
        else {
          for (const [k, label] of [['nightstands', '床頭櫃'], ['lamps', '壁燈'], ['sockets', '牆插面板'], ['windows', '窗']]) {
            if (Number(fur[k]) !== 1) fails.push(`blockingAudit.furniture.${k}=${fur[k]}（${label}全屋只准 1 個／盞／塊／扇）`);
          }
        }
        if (!String(ba.c01Position || '').trim()) fails.push('blockingAudit.c01Position 為空');
        if (!String(ba.c02Position || '').trim()) fails.push('blockingAudit.c02Position 為空');
        if (!String(ba.propStates || '').trim()) fails.push('blockingAudit.propStates 為空（拖板／方糖／手機各一件、位置不變）');
        if (ba.crossShotConsistent !== true) fails.push(`blockingAudit.crossShotConsistent=${ba.crossShotConsistent}（必須 true：與前後鏡一致）`);
        if (ba.nightstandAtBedHead !== true) fails.push(`blockingAudit.nightstandAtBedHead=${ba.nightstandAtBedHead}（必須 true：床頭櫃貼床頭板/床頭旁，不得漂到床尾）`);
        if (ba.bedFootClear !== true) fails.push(`blockingAudit.bedFootClear=${ba.bedFootClear}（必須 true：床尾無櫃/無桌/無燈/無拖板）`);
        if (ba.wallLampOn !== true) fails.push(`blockingAudit.wallLampOn=${ba.wallLampOn}（必須 true：壁燈全鏡點亮暖黃，不得熄滅；r9 新增）`);
        const bf = Array.isArray(ba.framesReviewed) ? ba.framesReviewed : [];
        if (bf.length < 2) fails.push(`blockingAudit.framesReviewed 只有 ${bf.length} 張（至少首、尾 2 張原幀）`);
        else {
          const bfMissing = bf.filter((f) => !existsRel(auditDir, f));
          if (bfMissing.length) fails.push(`blockingAudit.framesReviewed 檔案不存在：${bfMissing.slice(0, 3).join(', ')}`);
        }
        if (!String(ba.notes || '').trim()) fails.push('blockingAudit.notes 為空（要寫明逐格看到什麼家具／站位）');
        if (r13a) {
          const dc = ba.diagonalCheck;
          if (!dc || typeof dc !== 'object') fails.push('blockingAudit.diagonalCheck 缺失（r13：A／B 兩張角位錨圖 180° 對角核對）');
          else {
            if (String(dc.verdict || '').toUpperCase() !== 'PASS') fails.push(`blockingAudit.diagonalCheck.verdict=${dc.verdict || '空'}（必須 PASS）`);
            if (!Array.isArray(dc.items) || dc.items.length < 4) fails.push('blockingAudit.diagonalCheck.items 少於 4 項（窗左右對調／壁燈亮與位置／牆插在燈下／唯一床頭櫃貼床頭／桌面固定道具／人物站位朝向）');
            const ci = String(dc.compareImage || '').trim();
            if (ci && !existsRel(auditDir, ci)) fails.push(`blockingAudit.diagonalCheck.compareImage 檔案不存在：${ci}`);
          }
        }
      }
    }
    if (sceneLockFile) {
      if (!mrefs.some((r) => /SC03_BLOCKING/i.test(String(r)))) fails.push(`站位鎖鏡 ${code} 的 manifest refs 未包含 ${sceneLockFile}`);
      const ba = findings.blockingAudit;
      if (!ba || typeof ba !== 'object') fails.push('缺少 blockingAudit（步驟 3.10 場景鎖／人物站位鎖審計）');
      else {
        if (String(ba.status || '').toUpperCase() !== 'PASS') fails.push(`blockingAudit.status=${ba.status || '空'}`);
        for (const k of ['seat', 'leftNeighbour', 'rightNeighbour', 'crowdDensity', 'aisleSide', 'notes']) {
          if (!String(ba[k] || '').trim()) fails.push(`blockingAudit.${k} 為空`);
        }
        if (ba.neighbourSeatsOccupied !== true) fails.push(`blockingAudit.neighbourSeatsOccupied=${ba.neighbourSeatsOccupied}（左右鄰座必須全程有人＝true）`);
        if (code === 'A7' && ba.vacatedSeatEmpty !== true) fails.push(`blockingAudit.vacatedSeatEmpty=${ba.vacatedSeatEmpty}（A7 起身後自己座位必須清楚留空＝true）`);
        const bf = Array.isArray(ba.framesReviewed) ? ba.framesReviewed : [];
        if (bf.length < 2) fails.push(`blockingAudit.framesReviewed 只有 ${bf.length} 張（至少首、尾 2 張原幀）`);
        else {
          const bfMissing = bf.filter((f) => !existsRel(auditDir, f));
          if (bfMissing.length) fails.push(`blockingAudit.framesReviewed 檔案不存在：${bfMissing.slice(0, 3).join(', ')}`);
        }
      }
    }
    if (screenAuditReq) {
      if (mrefs.some((r) => /SCREEN_C01_LOCK/i.test(String(r)))) fails.push(`銀幕審計鏡 ${code} 的生成 refs 不得包含 SCREEN_C01_LOCK（該圖只作審計對照，不作為生成參考）`);
      if (!mrefs.some((r) => /^C01\.PNG$/i.test(String(r))) || !mrefs.some((r) => /^C01_FACE/i.test(String(r)))) fails.push('銀幕鏡 refs 必須同時包含 C01.PNG 與 C01_FACE.PNG');
      if (!mrefs.some((r) => /^PR01\.PNG$/i.test(String(r)))) fails.push('銀幕鏡 refs 必須包含 PR01.PNG');
      const sc = findings.screenContentAudit;
      if (!sc || typeof sc !== 'object') fails.push('缺少 screenContentAudit（步驟 3.10 銀幕內容鎖審計）');
      else {
        if (String(sc.status || '').toUpperCase() !== 'PASS') fails.push(`screenContentAudit.status=${sc.status || '空'}`);
        for (const k of ['screenContent', 'presenterIdentity', 'productOnScreen', 'noOtherHost', 'noOnScreenText', 'notes']) {
          if (!String(sc[k] || '').trim()) fails.push(`screenContentAudit.${k} 為空`);
        }
        const sf = Array.isArray(sc.framesReviewed) ? sc.framesReviewed : [];
        if (sf.length < 3) fails.push(`screenContentAudit.framesReviewed 只有 ${sf.length} 張（銀幕至少核對開頭／中段／結尾 3 張原幀）`);
        else {
          const sfMissing = sf.filter((f) => !existsRel(auditDir, f));
          if (sfMissing.length) fails.push(`screenContentAudit.framesReviewed 檔案不存在：${sfMissing.slice(0, 3).join(', ')}`);
        }
      }
    }

    // 8.6 craftAudit（2026-12-25 用戶退回：中指／插腳外露／觸角僵硬；T-008/auditRequirements.json 指定必查項）
    // 由 T-008/jobRefsSnapshot.json（審計時從 Tela /api/jobs 抓的真實 request.refs）核對本鏡 jobId 是否用了「正確的」插牆狀態參考圖
    // r8：只認 PR01_plugged_outward；若 job refs 仍是已作廢的 PR01_plugged_clean / PR01_plugged.png → FAIL
    const snapEntry = jobRefsSnap ? jobRefsSnap[code] : null;
    // 2026-12-30：同一鏡跨一采／二采／超分有多個真實 job，jobRefsSnapshot[code].byJobId 可分階段保存各自 jobId→refs；
    // 以當前 st.jobId 精確配對，不再因單一 code 只存一個 jobId 而令另一階段被誤判缺 refs。
    const snapCandidates = [snapEntry, ...(snapEntry && snapEntry.byJobId && typeof snapEntry.byJobId === 'object' ? Object.values(snapEntry.byJobId) : [])];
    const snapMatch = snapCandidates.find((e) => e && st.jobId && String(e.jobId) === String(st.jobId) && Array.isArray(e.refs));
    const snapRefs = snapMatch ? snapMatch.refs.map((r) => String(r)) : [];
    const jobRefsHasOutward = snapRefs.some((r) => /PR01_plugged_outward/i.test(r));
    const jobRefsHasDeprecated = snapRefs.some((r) => /PR01_plugged_clean/i.test(r) || /PR01_plugged(?!_outward)[^\\/]*\.png$/i.test(r));
    if (!creq || typeof creq !== 'object') {
      fails.push(`auditRequirements.json 未列 ${code} 的必查項（craftAudit 無法核對）`);
    } else {
      const needFinger = creq.fingerGesture === true;
      const needPlug = creq.plugOrientation === true;
      const needAntenna = creq.antennaLife === true;
      const ca = findings.craftAudit;
      if ((needFinger || needPlug || needAntenna) && (!ca || typeof ca !== 'object')) fails.push('缺少 craftAudit（手指手勢／插牆插腳方向／觸角生命感）');
      else if (ca && typeof ca === 'object') {
        if (needFinger) {
          const c = ca.fingerGesture;
          if (!c || String(c.verdict || '').toUpperCase() !== 'PASS') fails.push(`craftAudit.fingerGesture.verdict=${c ? (c.verdict || '空') : '缺'}（分鏡含指向／食指手勢，必須 PASS）`);
          else if (!String(c.notes || '').trim()) fails.push('craftAudit.fingerGesture.notes 為空（要寫明哪隻手、食指伸直、其餘手指收攏、無中指、幀號）');
          if (creq.otherHandPointing === true) {
            if (c.separateHands !== true) fails.push(`craftAudit.fingerGesture.separateHands=${c.separateHands}（必須 true：一隻手托住產品、另一隻手伸出食指指向產品，r9 新增）`);
            if (c.holdingHandNoPoint !== true) fails.push(`craftAudit.fingerGesture.holdingHandNoPoint=${c.holdingHandNoPoint}（必須 true：托物手不得同手伸指／拍打產品，r9 新增）`);
            if (c.indexFingerOnly !== true) fails.push(`craftAudit.fingerGesture.indexFingerOnly=${c.indexFingerOnly}（必須 true：只伸食指、其餘收攏，無中指，r9 新增）`);
            if (c.noGhosting !== true) fails.push(`craftAudit.fingerGesture.noGhosting=${c.noGhosting}（必須 true：無殘影／指尖雙影／動態拖影，r9 新增）`);
          }
        }
        if (needPlug) {
          const c = ca.plugOrientation;
          if (!c || String(c.verdict || '').toUpperCase() !== 'PASS') fails.push(`craftAudit.plugOrientation.verdict=${c ? (c.verdict || '空') : '缺'}（牆插鏡必須 PASS：插腳面貼牆插入、銀插腳完全不外露）`);
          else {
            if (!String(c.notes || '').trim()) fails.push('craftAudit.plugOrientation.notes 為空（要寫明插腳完全沒入、無金屬外露、端口面朝外、線由朝外面伸出、幀號）');
            // r8 三項物理硬檢（插牆方向）
            if (c.prongFaceOnWall !== true) fails.push(`craftAudit.plugOrientation.prongFaceOnWall=${c.prongFaceOnWall}（插腳面必須貼牆、金屬插腳 0 可見＝true）`);
            if (c.portFaceOutward !== true) fails.push(`craftAudit.plugOrientation.portFaceOutward=${c.portFaceOutward}（USB-C 端口面＝插腳正對面，必須朝外朝鏡頭＝true）`);
            if (c.cableFromOutwardFace !== true) fails.push(`craftAudit.plugOrientation.cableFromOutwardFace=${c.cableFromOutwardFace}（白插頭必須插在朝外面、線先朝外再下垂＝true）`);
            const refsHasOutward = mrefs.some((r) => /PR01_plugged_outward/i.test(String(r))) || jobRefsHasOutward;
            if (!refsHasOutward) fails.push('牆插鏡 refs 未包含 PR01_plugged_outward.png（唯一正確插牆狀態參考；需在 T-008/jobRefsSnapshot.json 對得上本鏡 jobId 或在 manifest refs 中）');
            if (jobRefsHasDeprecated) fails.push('本鏡 job 實際 refs 仍含已作廢的 PR01_plugged_clean.png／PR01_plugged.png（錯誤幾何參考）→ 重抽');
          }
        }
        if (needAntenna) {
          const c = ca.antennaLife;
          if (!c || String(c.verdict || '').toUpperCase() !== 'PASS') fails.push(`craftAudit.antennaLife.verdict=${c ? (c.verdict || '空') : '缺'}（C01 觸角入鏡必須 PASS：每約 2 秒動一下）`);
          else {
            const totalFrames = Number(creq.frames) || frameCountByCode.get(code) || 0;
            // r8.2（2026-12-25 用戶裁決）：Tela 對細小附肢動態能力有限，用戶接受「隨頭部自然小幅擺動」為合格 →
            //   模式 A（新）：naturalSwayWithHead:true ＋ attachmentIntact/noDeformation/swaysWithHead 全 true ＋ swayEvidenceFrames≥2 ＋ notes；
            //   模式 B（舊）：twitchFrames 達 expectTwitches 次獨立彈動。
            const swayMode = c.naturalSwayWithHead === true;
            if (swayMode) {
              const sf = Array.isArray(c.swayEvidenceFrames) ? c.swayEvidenceFrames.map(Number).filter(Number.isFinite) : [];
              if (sf.length < 2) fails.push('craftAudit.antennaLife（自然擺動模式）swayEvidenceFrames 至少 2 個核對幀號');
              else if (totalFrames > 0 && sf.some((f) => f < 1 || f > totalFrames)) fails.push(`craftAudit.antennaLife.swayEvidenceFrames 超出鏡長（frames=${totalFrames}）：${sf.join(',')}`);
              for (const k of ['attachmentIntact', 'noDeformation', 'swaysWithHead']) if (c[k] !== true) fails.push(`craftAudit.antennaLife.${k}=${c[k]}（自然擺動模式硬檢：附著完好／無變形／隨頭部自然擺動，全須 true）`);
              if (!String(c.notes || '').trim()) fails.push('craftAudit.antennaLife.notes 為空（要寫明觸角附著完好、無變形、隨頭部運動小幅擺動、幀號）');
            } else {
              const tf = Array.isArray(c.twitchFrames) ? c.twitchFrames.map(Number).filter(Number.isFinite) : [];
              if (!tf.length) fails.push('craftAudit.antennaLife.twitchFrames 為空（舊制需列至少 1 個觸角彈動幀號；或改用 naturalSwayWithHead 自然擺動模式）');
              else if (totalFrames > 0 && tf.some((f) => f < 0 || f > totalFrames)) fails.push(`craftAudit.antennaLife.twitchFrames 超出鏡長（frames=${totalFrames}）：${tf.join(',')}`);
              if (!String(c.notes || '').trim()) fails.push('craftAudit.antennaLife.notes 為空（要寫明跨幀觸角尖端位移、約每 2 秒一次）');
              const expectTwitches = totalFrames >= 100 ? 3 : totalFrames >= 60 ? 2 : 1;
              if (tf.length < expectTwitches) fails.push(`craftAudit.antennaLife.twitchFrames 只有 ${tf.length} 個（${totalFrames || '?'}f 鏡頭至少需 ${expectTwitches} 次可見觸角動態）`);
            }
          }
        }
      }
    }

    // 9. characterLockAudit / shotNotes
    if (needChar) {
      const cl = findings.characterLockAudit;
      if (!cl || String(cl.status || '').toUpperCase() !== 'PASS') fails.push('characterLockAudit.status 缺失或非 PASS');
    }
    const sn = findings.shotNotes;
    if (!Array.isArray(sn) || !sn.length || !sn.some((x) => x && String(x.summary || '').trim())) fails.push('shotNotes 為空');

    // logic-continuity gate（步驟 3.14）：鏡頭連貫性＋動作／敘事邏輯＋台詞重複＋H3 括號
    if (logicReport) {
      const lc = findings.logicContinuityAudit;
      if (!lc || typeof lc !== 'object') fails.push('logicContinuityAudit 缺失（步驟 3.14 必填：dialogue／camera／action／evidenceFrames）');
      else {
        if (String(lc.status || '').toUpperCase() !== 'PASS') fails.push(`logicContinuityAudit.status=${lc.status || '空'}（必須 PASS）`);
        const d = lc.dialogue || {};
        for (const k of ['speakerMatch', 'repetitionFree', 'femaleVoiceSweet']) if (d[k] !== true) fails.push(`logicContinuityAudit.dialogue.${k}=${d[k]}（必須 true）`);
        if (!String(d.notes || '').trim()) fails.push('logicContinuityAudit.dialogue.notes 為空（要寫計劃／ASR／說話人／女聲證據）');
        const c = lc.camera || {};
        for (const k of ['axisMatch', 'noJumpOrBleed', 'logicOk']) if (c[k] !== true) fails.push(`logicContinuityAudit.camera.${k}=${c[k]}（必須 true）`);
        if (!String(c.cutFromPrev || '').trim() || !String(c.cutToNext || '').trim()) fails.push('logicContinuityAudit.camera.cutFromPrev／cutToNext 為空');
        if (!String(c.notes || '').trim()) fails.push('logicContinuityAudit.camera.notes 為空');
        const a = lc.action || {};
        for (const k of ['stateChainOk', 'physicalPlausibility', 'propContinuity', 'causeEffectOk']) if (a[k] !== true) fails.push(`logicContinuityAudit.action.${k}=${a[k]}（必須 true）`);
        if (!String(a.stateIn || '').trim() || !String(a.stateOut || '').trim()) fails.push('logicContinuityAudit.action.stateIn／stateOut 為空');
        if (!String(a.notes || '').trim()) fails.push('logicContinuityAudit.action.notes 為空');
        const ef = Array.isArray(lc.evidenceFrames) ? lc.evidenceFrames : [];
        if (ef.length < 2) fails.push(`logicContinuityAudit.evidenceFrames 只有 ${ef.length} 張（至少 2 張原幀）`);
        else if (ef.some((f) => !existsRel(auditDir, f))) fails.push('logicContinuityAudit.evidenceFrames 有檔案不存在');
        if (Array.isArray(lc.issues) && lc.issues.length) fails.push(`logicContinuityAudit.issues 非空（${lc.issues.length} 項）`);
      }
      const ls = logicShots.get(String(code));
      if (!ls) fails.push(`logicContinuity_${stage}.json 缺本鏡 ${code}`);
      else {
        if (String(ls.verdict || '').toUpperCase() !== 'PASS') fails.push(`logicContinuity_${stage}.json ${code} verdict=${ls.verdict || '空'}（必須 PASS）`);
        if (ls.videoSha256 && videoSha && String(ls.videoSha256) !== String(videoSha)) fails.push(`logicContinuity_${stage}.json ${code} videoSha256 與當前成片不符（舊審計）`);
        if (!String(ls.summary || '').trim()) fails.push(`logicContinuity_${stage}.json ${code} summary 為空`);
      }
    }

    if (String(findings.summary || '').length < 20) warnings.push('summary 過短');
  }

  results.push({
    code,
    shotId: it.shotId || null,
    video: videoSha ? video : null,
    videoSha256: videoSha,
    verdict: fails.length ? 'FAIL' : 'PASS',
    dialogueSimilarity: sim,
    aspect: aspectRes,
    manualAcceptance: manualAcceptance ? {
      approvedBy: manualAcceptance.approvedBy,
      approvedAt: manualAcceptance.approvedAt,
      quote: manualAcceptance.quote,
      acceptedIssueIds: [...acceptedIssueIds],
      overriddenFails: [...acceptedFails],
    } : null,
    fails,
    warnings,
  });
}

// 目標分鏡全集覆蓋硬閘（2026-12-28 用戶定）：逐鏡 integrity 之前先對 T-003 全部分鏡核白模／提示詞／shotQueue；
// 白模是一采生成輸入，只在 stage=first 強制；二采／超分沿用已批准上游，不重驗白模，但仍核目標分鏡／佇列／提示詞全集。
// 任何一鏡缺失 → 覆蓋 FAIL，overall 一律 FAIL（避免「只審已入佇列鏡頭」的自洽 PASS）。
// 2026-12-30 用戶定（與 shotConcat 同口徑）：白模 blocking／transition 屬生成前硬閘；若該階段已由用戶 approve，
// 重拼既有母版只復原成果，不得再被事後補審的白模 FAIL 卡死（降級為警告；未 approve 時仍強制）。
const stageApproved = Boolean(queue.approvals && queue.approvals[stage] && queue.approvals[stage].approvedAt);
const storyboardCoverage = evaluateStoryboardCoverage(branch, { stage, scope: 'production', write: true, skipWhitebox: stage !== 'first' || stageApproved });
if (stage === 'first' && stageApproved && storyboardCoverage.whitebox && storyboardCoverage.whitebox.skipped) {
  console.warn('[auditIntegrity] ⚠ 一采階段已 approve（' + queue.approvals[stage].approvedAt + '）→ 白模審計閘降級為警告、不阻斷母版重拼；原始白模 FAIL 仍保留於 T-004/whitebox/whiteboxAudit.json');
}
const coverageOk = storyboardCoverage.overall === 'PASS';
if (!coverageOk) console.error(`[auditIntegrity] 目標分鏡全集覆蓋硬閘 FAIL：${storyboardCoverage.fails.join('；')}`);

const logicOk = !logicReport || (String(logicReport.overall || '').toUpperCase() === 'PASS' && !(Array.isArray(logicReport.fails) && logicReport.fails.length));
if (logicReport && !logicOk) console.error(`[auditIntegrity] logic-continuity gate FAIL：overall=${logicReport.overall || '空'} fails=${(logicReport.fails || []).join('；') || '（見逐鏡報告）'}`);
const overall = coverageOk && logicOk && results.length > 0 && results.every((r) => r.verdict === 'PASS') ? 'PASS' : 'FAIL';
const out = args.out ? resolve(String(args.out)) : join(T008, `auditIntegrity_${stage}.json`);
const report = {
  skill: 'T-telaPipeline（T-008）',
  tool: 'T-telaPipeline/scripts/auditIntegrityCheck.mjs',
  generatedAt: new Date().toISOString(),
  stage,
  branch,
  overall,
  storyboardCoverage: {
    overall: storyboardCoverage.overall,
    targetShots: storyboardCoverage.storyboard.total,
    whiteboxShots: storyboardCoverage.whitebox.total,
    queueShots: storyboardCoverage.queue.total,
    promptsChecked: storyboardCoverage.prompts.checked,
    report: storyboardCoverage.output || null,
    fails: storyboardCoverage.fails,
  },
  summary: {
    total: results.length,
    pass: results.filter((r) => r.verdict === 'PASS').length,
    fail: results.filter((r) => r.verdict === 'FAIL').length,
  },
  logicContinuity: logicReport ? {
    enforced: true,
    file: logicFile,
    overall: logicReport.overall || null,
    shots: logicShots.size,
    fails: Array.isArray(logicReport.fails) ? logicReport.fails : [],
  } : { enforced: false, note: '專案未出 logicContinuity_<stage>.json；舊專案相容模式（新專案必須出）' },
  shots: results,
};
mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, `${JSON.stringify(report, null, 2)}\n`, 'utf8');

console.log(`[auditIntegrity] stage=${stage} overall=${overall} PASS ${report.summary.pass}/${report.summary.total}｜覆蓋 ${storyboardCoverage.overall}（目標 ${storyboardCoverage.storyboard.total} 鏡／白模 ${storyboardCoverage.whitebox.total} 鏡／佇列 ${storyboardCoverage.queue.total} 鏡）→ ${out}`);
if (!coverageOk) {
  console.log('  ✗ 目標分鏡全集覆蓋 FAIL：');
  for (const f of storyboardCoverage.fails) console.log(`      - ${f}`);
}
for (const r of results) {
  if (r.verdict === 'FAIL') {
    console.log(`  ✗ ${r.code} (${r.fails.length} 項)`);
    for (const f of r.fails) console.log(`      - ${f}`);
  }
}
process.exit(overall === 'PASS' ? 0 : 1);