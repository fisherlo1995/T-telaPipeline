#!/usr/bin/env node
// storyboardCoverageCheck.mjs — 目標分鏡全集覆蓋硬閘（2026-12-28 用戶定）
//
// 教訓：r15 一采只有 19 鏡（A1–A7、B1–B12），T-003 的 SH08–SH12（充電器內部 5 鏡）在白模、
// 提示詞、shotQueue、審計、母版中全部消失；舊審計只遍歷「已入佇列且 done」的鏡，自洽 PASS，
// 完全無感。用戶要求：必須對照 T-003 全部分鏡，逐層核白模 spec／clips／whitebox_master、
// 逐鏡提示詞、shotQueue、T-007 母版；少一鏡即 FAIL；白模視頻同樣必須全覆蓋。
// 2026-12-30 起 whiteboxAudit.json 另須 blockingAudit（逐鏡站位／朝向／左右／無鏡像）及
// transitionAudit（逐相鄰鏡軸線／視線／位置／動作／無意外鏡像）兩段全部 PASS＋證據格存在。
// 證據包：whiteboxVideoAudit.mjs --folder "<branch>" 抽首／中／尾格到 <whitebox>/qa/audit/ 並寫 PENDING 模板。
//
// 用法：
//   node storyboardCoverageCheck.mjs --folder "<分支目錄>" [--stage first|second|upscale]
//        [--scope whitebox|production|all] [--whitebox "<白模目錄>"] [--out <json>]
// 匯出：
//   evaluateStoryboardCoverage(branch, opts) → 完整報告（overall PASS/FAIL、fails、各層摘要）
//   checkWhiteboxSpecCoverage(branch, spec, opts) → whiteboxPreviz 生成前的 spec 覆蓋檢查
// 退出碼：0=PASS；1=FAIL；2=用法/檔案錯誤
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, isAbsolute, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { isAlignedFrames, probeFrameCount, fileSha256, fullMasterFile } from './shotPlanLib.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const STORY_CANDIDATES = [
  'T-003/storyboard60s.json', 'T-003/storyboard.json', 'T-003/script.json',
  'R-004/storyboard_v3.json', 'R-004/storyboard.json',
  'G-002/storyboard_v3.json', 'G-002/storyboard.json',
];
const WHITEBOX_DIRS = ['T-004/whitebox', 'R-004/whitebox', 'G-003/whitebox', 'G-004/whitebox'];
const SCOPES = ['whitebox', 'production', 'all'];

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

function readJsonFile(file) {
  return JSON.parse(readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
}
function normId(v) {
  return String(v ?? '').trim().toUpperCase();
}
function uniq(list) { return [...new Set(list)]; }
function existsFile(p) { try { return existsSync(p) && statSync(p).isFile(); } catch { return false; } }
function pathLower(p) { return resolve(String(p)).replace(/\\/g, '/').toLowerCase(); }
function isWhiteboxClipRef(p) {
  const n = String(p || '').replace(/\\/g, '/').toLowerCase();
  return n.endsWith('.mp4') && n.includes('/whitebox/');
}

export function loadStoryboardTargets(branch) {
  const fails = [];
  let file = null;
  let data = null;
  for (const cand of STORY_CANDIDATES) {
    const p = join(branch, cand);
    if (!existsFile(p)) continue;
    try {
      const j = readJsonFile(p);
      if (Array.isArray(j.shots) && j.shots.length) { file = p; data = j; break; }
    } catch { /* try next */ }
  }
  if (!file) {
    return { file: null, data: null, shots: [], ids: [], fails: ['找不到目標分鏡檔（T-003/storyboard*.json 或 R-004/storyboard*.json 或 G-002/storyboard*.json）'] };
  }
  const shots = [];
  const ids = [];
  const seen = new Map();
  data.shots.forEach((s, i) => {
    const raw = s && (s.id ?? s.shotId ?? s.code);
    const id = normId(raw || `#${i + 1}`);
    if (seen.has(id)) fails.push(`目標分鏡 shotId 重複：${id}（第 ${seen.get(id)} 與第 ${i + 1} 鏡）`);
    else seen.set(id, i + 1);
    ids.push(id);
    shots.push({
      id,
      rawId: raw == null ? null : String(raw),
      index: i + 1,
      title: String(s && (s.title || s.purpose) || '').slice(0, 80),
      scene: s && (s.scene || s.set) || null,
      dialogue: s && s.dialogue || '',
    });
  });
  return { file, data, shots, ids, fails };
}

export function resolveWhiteboxDir(branch, explicit) {
  const candidates = [];
  if (explicit) {
    const p = isAbsolute(String(explicit)) ? resolve(String(explicit)) : resolve(branch, String(explicit));
    candidates.push(p);
  } else {
    for (const rel of WHITEBOX_DIRS) candidates.push(join(branch, rel));
  }
  for (const dir of candidates) {
    if (existsFile(join(dir, 'previz.json'))) return dir;
  }
  return null;
}

// 供 whiteboxPreviz.mjs 在渲染前／--validate-only 用：只核 spec.shots 是否覆蓋目標分鏡全部 shotId，
// 不核 manifest/clips/master（這時可能尚未渲染）。R-001/whitebox 是原片拆解白模，不套分鏡覆蓋。
export function checkWhiteboxSpecCoverage(branch, spec, opts = {}) {
  const fails = [];
  const warnings = [];
  const outDir = opts.outDir ? resolve(String(opts.outDir)) : null;
  const normOut = outDir ? outDir.replace(/\\/g, '/').toLowerCase() : '';
  if (/\/r-001\/whitebox$/.test(normOut) || (opts.whiteboxDir && /r-001[\\/]whitebox/i.test(String(opts.whiteboxDir)))) {
    return { applicable: false, overall: 'SKIP', fails, warnings, targetIds: [], specIds: [] };
  }
  const targets = loadStoryboardTargets(branch);
  if (!targets.file) return { applicable: true, overall: 'SKIP', fails: [], warnings: ['找不到目標分鏡檔，略過白模 spec 覆蓋檢查'], targetIds: [], specIds: [] };
  fails.push(...targets.fails);
  const specShots = Array.isArray(spec?.shots) ? spec.shots : [];
  const bySid = new Map();
  const byCode = new Map();
  for (const s of specShots) {
    const sid = normId(s.shotId || s.code);
    const code = normId(s.code);
    if (sid) {
      if (bySid.has(sid)) fails.push(`白模 spec.shotId 重複：${sid}（code=${bySid.get(sid).code}/${s.code}）`);
      else bySid.set(sid, s);
    }
    if (code) {
      if (byCode.has(code)) fails.push(`白模 spec.code 重複：${code}`);
      else byCode.set(code, s);
    }
  }
  const targetSet = new Set(targets.ids);
  const missing = targets.ids.filter((id) => !bySid.has(id));
  const extra = [...bySid.keys()].filter((id) => !targetSet.has(id));
  if (missing.length) fails.push(`白模 spec.shots 缺少目標分鏡 ${missing.length} 鏡：${missing.join('、')}`);
  if (extra.length) fails.push(`白模 spec.shots 含非目標分鏡 ${extra.length} 鏡：${extra.join('、')}`);
  for (const id of targets.ids) {
    const s = bySid.get(id);
    if (!s) continue;
    if (!Number.isInteger(Number(s.frames)) || Number(s.frames) <= 0) fails.push(`白模 ${id}（${s.code}）frames 無效：${s.frames}`);
    else if (!isAlignedFrames(Number(s.frames))) fails.push(`白模 ${id}（${s.code}）frames=${s.frames} 不是 5+17k 對齊`);
  }
  if (Number(spec?.defaults?.handheld || 0) !== 0) fails.push(`白模 spec.defaults.handheld=${spec?.defaults?.handheld}（必須為 0，禁止逐幀正弦抖動）`);
  for (const s of specShots) {
    const hh = Number(s?.camera?.handheld || 0);
    if (hh !== 0) fails.push(`白模 ${s.code}（${s.shotId || '?'}）camera.handheld=${hh}（必須為 0）`);
  }
  // 角色固定分色（2026-12-30 事故沉澱）：同一 char 全片必須同色、同高；
  // 曾因手工修 A4 時把 C01 改成深藍、E2／E3 分色對調，白模 clip 與其他鏡不一致，會誤導 T-007。
  {
    const colorByChar = new Map();
    for (const s of specShots) {
      const cast = Array.isArray(s?.cast) ? s.cast : [];
      for (const a of cast) {
        if (!a || !nonEmptyStr(a.char) || !Array.isArray(a.c)) continue;
        const color = a.c.map((x) => Number(x).toFixed(3)).join(',');
        if (!colorByChar.has(a.char)) colorByChar.set(a.char, []);
        const recs = colorByChar.get(a.char);
        const hit = recs.find((r) => r.color === color);
        if (hit) hit.shots.push(String(s.code));
        else recs.push({ color, shots: [String(s.code)] });
      }
    }
    for (const [ch, recs] of colorByChar) {
      if (recs.length > 1) {
        fails.push(`白模角色分色不一致：${ch} 出現 ${recs.length} 種顏色（${recs.map((r) => `${r.color}＠${r.shots.join('/')}`).join('；')}）——同一角色全片必須同色，否則白模 <Video 1> 會把角色認錯`);
      }
    }
  }
  return {
    applicable: true,
    overall: fails.length ? 'FAIL' : 'PASS',
    fails,
    warnings,
    targetIds: targets.ids,
    specIds: specShots.map((s) => normId(s.shotId || s.code)),
  };
}

function addOnce(list, msg) { if (msg && !list.includes(msg)) list.push(msg); }
function nonEmptyStr(v) { return typeof v === 'string' && v.trim().length > 0; }
function whiteboxEvidencePathExists(wbDir, branch, p) {
  if (!nonEmptyStr(p)) return false;
  const raw = p.trim();
  const cands = isAbsolute(raw) ? [raw] : [resolve(wbDir, raw), resolve(branch, raw), resolve(join(wbDir, 'qa'), raw)];
  return cands.some((f) => existsFile(f));
}
// 白模影片站位／鏡頭轉接審計硬閘（2026-12-30 用戶定）：
// 先核 auditBasis：審計前必須完整讀過劇本、分鏡、站位鎖（檔案存在＋閱讀摘要非空）；
// blockingAudit 逐鏡核站位／朝向／左右／無鏡像，並要求 scriptBasis／storyboardBasis／sceneCheck／characterBlocking／sceneVerdict／characterVerdict；
// transitionAudit 逐相鄰鏡核軸線／視線／位置／動作／無意外鏡像。
// 缺欄、status 非 PASS、漏鏡／漏轉接、PENDING／FAIL、flags 非 true、證據格不存在 → FAIL，不得入 T-007 <Video 1>。
export function validateWhiteboxBlockingTransitionAudit(a, wbDir, branch, specShots, fails, report) {
  const info = { auditBasis: null, blockingStatus: null, transitionStatus: null, blockingShots: 0, transitions: 0, fails: [] };
  const fail = (msg) => { addOnce(fails, msg); addOnce(info.fails, msg); };
  const basis = a?.auditBasis;
  if (!basis || typeof basis !== 'object') {
    fail('whiteboxAudit 缺少 auditBasis（白模審計前完整讀劇本＋分鏡＋站位鎖的閱讀依據；2026-12-30 硬閘）');
  } else {
    info.auditBasis = { ok: true, scriptFiles: 0, storyboardFiles: 0, blockingLockFiles: 0 };
    const checkFileList = (key, label) => {
      const arr = Array.isArray(basis[key]) ? basis[key] : [];
      info.auditBasis[key] = arr.length;
      if (!arr.length) { fail(`whiteboxAudit.auditBasis.${key} 為空（必須列出完整讀過的${label}檔）`); return; }
      for (const p of arr) {
        if (!nonEmptyStr(p)) fail(`whiteboxAudit.auditBasis.${key} 含空白路徑`);
        else if (!whiteboxEvidencePathExists(wbDir, branch, p)) fail(`whiteboxAudit.auditBasis.${key} 檔案不存在：${p}`);
      }
    };
    checkFileList('scriptFiles', '劇本');
    checkFileList('storyboardFiles', '分鏡');
    checkFileList('blockingLockFiles', '站位鎖／場景鎖');
    if (basis.readFullScript !== true) fail('whiteboxAudit.auditBasis.readFullScript 必須 true（審計前必須完整讀完全部劇本場次／對白／動作，不可只讀摘要或抽看）');
    if (basis.readFullStoryboard !== true) fail('whiteboxAudit.auditBasis.readFullStoryboard 必須 true（審計前必須完整讀完全部分鏡鏡序／compositionLock／轉場，不可只讀單鏡）');
    for (const f of ['scriptReadSummary', 'storyboardReadSummary', 'blockingLockSummary']) {
      if (!nonEmptyStr(basis[f])) fail(`whiteboxAudit.auditBasis.${f} 缺少／空白（寫出讀完劇本／分鏡／站位鎖後掌握的場景、人物關係、逐鏡要求）`);
    }
    if (info.fails.length || !nonEmptyStr(basis.scriptReadSummary) || !nonEmptyStr(basis.storyboardReadSummary) || !nonEmptyStr(basis.blockingLockSummary)) info.auditBasis.ok = false;
  }
  const blocking = a?.blockingAudit;
  if (!blocking || typeof blocking !== 'object') {
    fail('whiteboxAudit 缺少 blockingAudit（白模逐鏡站位／朝向／左右錨點審計；2026-12-30 硬閘，必須 status=PASS 才可一采）');
  } else {
    info.blockingStatus = String(blocking.status || '').trim().toUpperCase() || null;
    if (info.blockingStatus !== 'PASS') fail(`whiteboxAudit.blockingAudit.status=${info.blockingStatus || '空'}（必須 PASS）`);
    const list = Array.isArray(blocking.shots) ? blocking.shots : [];
    info.blockingShots = list.length;
    const byKey = new Map();
    for (const it of list) {
      if (!it || typeof it !== 'object') continue;
      if (it.code) byKey.set(`C:${normId(it.code)}`, it);
      if (it.shotId) byKey.set(`S:${normId(it.shotId)}`, it);
    }
    for (const s of specShots) {
      const code = normId(s.code);
      const sid = normId(s.shotId || s.code);
      const it = byKey.get(`C:${code}`) || byKey.get(`S:${sid}`);
      const label = `${sid}（${code}）`;
      if (!it) { fail(`blockingAudit.shots 缺少鏡頭 ${label}`); continue; }
      if (String(it.verdict || '').trim().toUpperCase() !== 'PASS') fail(`blockingAudit ${label} verdict=${it.verdict || '空'}（必須 PASS）`);
      if (String(it.sceneVerdict || '').trim().toUpperCase() !== 'PASS') fail(`blockingAudit ${label} sceneVerdict=${it.sceneVerdict || '空'}（場景核對必須 PASS）`);
      if (String(it.characterVerdict || '').trim().toUpperCase() !== 'PASS') fail(`blockingAudit ${label} characterVerdict=${it.characterVerdict || '空'}（人物站位核對必須 PASS）`);
      for (const f of ['scriptBasis', 'storyboardBasis', 'sceneCheck', 'characterBlocking', 'cameraSide', 'positionOnScreen', 'facing', 'leftRightCheck', 'notes']) {
        if (!nonEmptyStr(it[f])) fail(`blockingAudit ${label} 缺少／空白 ${f}（必須對照完整劇本＋分鏡＋站位鎖填寫）`);
      }
      if (it.anchorMatch !== true) fail(`blockingAudit ${label} anchorMatch 必須 true（站位需對上 canonical anchor 錨圖／站位鎖）`);
      if (it.notMirrored !== true) fail(`blockingAudit ${label} notMirrored 必須 true（反打／OTS 左右不可鏡像）`);
      const ev = Array.isArray(it.evidenceFrames) ? it.evidenceFrames : [];
      if (ev.length < 2) fail(`blockingAudit ${label} evidenceFrames 少於 2 張（需首／中／尾格，先跑 whiteboxVideoAudit.mjs）`);
      for (const p of ev) if (!whiteboxEvidencePathExists(wbDir, branch, p)) fail(`blockingAudit ${label} 證據格不存在：${p}`);
    }
  }
  const transition = a?.transitionAudit;
  if (!transition || typeof transition !== 'object') {
    fail('whiteboxAudit 缺少 transitionAudit（白模相鄰鏡轉接／軸線／視線／動作連續性審計；2026-12-30 硬閘，必須 status=PASS 才可一采）');
  } else {
    info.transitionStatus = String(transition.status || '').trim().toUpperCase() || null;
    if (info.transitionStatus !== 'PASS') fail(`whiteboxAudit.transitionAudit.status=${info.transitionStatus || '空'}（必須 PASS）`);
    const list = Array.isArray(transition.transitions) ? transition.transitions : [];
    info.transitions = list.length;
    if (specShots.length > 1) {
      for (let i = 1; i < specShots.length; i += 1) {
        const p = specShots[i - 1];
        const n = specShots[i];
        const pKeys = new Set([normId(p.code), normId(p.shotId || p.code)].filter(Boolean));
        const nKeys = new Set([normId(n.code), normId(n.shotId || n.code)].filter(Boolean));
        const hit = list.find((t) => t && pKeys.has(normId(t.from)) && nKeys.has(normId(t.to)));
        const label = `${p.code || p.shotId}→${n.code || n.shotId}`;
        if (!hit) { fail(`transitionAudit.transitions 缺少相鄰鏡轉接 ${label}`); continue; }
        if (String(hit.verdict || '').trim().toUpperCase() !== 'PASS') fail(`transitionAudit ${label} verdict=${hit.verdict || '空'}（必須 PASS）`);
        for (const f of ['sameAxis', 'screenDirectionMatch', 'gazeMatch', 'positionContinuity', 'actionContinuity', 'noUnintendedMirror']) {
          if (hit[f] !== true) fail(`transitionAudit ${label} ${f} 必須 true（轉接／軸線／視線／動作／無意外鏡像需成立）`);
        }
        if (!nonEmptyStr(hit.notes)) fail(`transitionAudit ${label} 缺少／空白 notes`);
        const ev = Array.isArray(hit.evidenceFrames) ? hit.evidenceFrames : [];
        if (ev.length < 2) fail(`transitionAudit ${label} evidenceFrames 少於 2 張（需前一鏡尾格＋後一鏡首格）`);
        for (const p2 of ev) if (!whiteboxEvidencePathExists(wbDir, branch, p2)) fail(`transitionAudit ${label} 證據格不存在：${p2}`);
      }
    }
  }
  report.whitebox.audit = { ...(report.whitebox.audit || {}), blockingAndTransition: info };
  return info;
}

export function evaluateStoryboardCoverage(branchInput, opts = {}) {
  const branch = resolve(String(branchInput));
  const stage = String(opts.stage || 'first');
  const scope = String(opts.scope || 'all');
  const fails = [];
  const warnings = [];
  const targets = loadStoryboardTargets(branch);
  fails.push(...targets.fails);
  const report = {
    skill: 'T-telaPipeline（目標分鏡全集覆蓋硬閘）',
    tool: 'T-telaPipeline/scripts/storyboardCoverageCheck.mjs',
    generatedAt: new Date().toISOString(),
    branch,
    stage,
    scope,
    overall: 'FAIL',
    storyboard: {
      file: targets.file,
      total: targets.ids.length,
      shotIds: targets.ids,
      shots: targets.shots.map((s) => ({ shotId: s.id, index: s.index, title: s.title, scene: s.scene })),
    },
    whitebox: { dir: null, total: 0, expectedFrames: 0, checkedClips: 0, missing: [], extra: [], audit: null },
    prompts: { checked: 0, missing: [], missingWhiteboxRef: [] },
    queue: { file: join(branch, 'T-007', 'shotQueue.json'), total: 0, shotIds: [], missing: [], extra: [], orderOk: false },
    master: { expected: false, file: fullMasterFile(join(branch, 'T-007'), stage), report: join(branch, 'T-007', 'masters', `master_${stage}.json`) },
    fails,
    warnings,
  };

  if (!targets.ids.length) {
    report.fails = uniq(fails);
    return report;
  }
  const targetIds = targets.ids;
  const targetSet = new Set(targetIds);
  // 白模 previz 是一采生成輸入，只在一采 Gate（stage=first）強制覆蓋；
  // 二采／超分沿用已批准上游，不重驗白模（否則會把 Gate 1 後新增的白模規則追溯卡死舊項目）。
  const skipWhitebox = opts.skipWhitebox === true;
  const queueBySid = new Map();

  // ── 1. 白模：spec（previz.json）→ manifest → clips → whitebox_master → whiteboxAudit ─────────────
  const wbDir = skipWhitebox ? null : resolveWhiteboxDir(branch, opts.whiteboxDir);
  report.whitebox.dir = wbDir;
  report.whitebox.skipped = skipWhitebox;
  let spec = null;
  const specBySid = new Map();
  let wbExpectedFrames = 0;
  if (skipWhitebox) {
    report.warnings.push(`stage=${stage}：略過白模覆蓋檢查（白模只在一采生成入口要求；二采／超分不附白模）`);
  } else if (!wbDir) {
    addOnce(fails, `缺少白模目錄（需 T-004/whitebox 或 R-004/whitebox 或 G-003/whitebox，內含 previz.json）：目標分鏡 ${targetIds.length} 鏡無白模可核`);
  } else {
    const specFile = join(wbDir, 'previz.json');
    try { spec = readJsonFile(specFile); } catch (e) { addOnce(fails, `白模 previz.json 無法解析：${e.message}`); }
    if (spec) {
      const specCov = checkWhiteboxSpecCoverage(branch, spec, { outDir: wbDir, whiteboxDir: wbDir });
      for (const f of specCov.fails) addOnce(fails, f);
      for (const s of (spec.shots || [])) specBySid.set(normId(s.shotId || s.code), s);
      const specShots = Array.isArray(spec.shots) ? spec.shots : [];
      wbExpectedFrames = specShots.reduce((n, s) => n + (Number(s.frames) || 0), 0);
      report.whitebox.total = specShots.length;
      report.whitebox.expectedFrames = wbExpectedFrames;
      report.whitebox.specFile = specFile;
      report.whitebox.specCodes = specShots.map((s) => String(s.code));
      report.whitebox.specShotIds = specShots.map((s) => normId(s.shotId || s.code));
      report.whitebox.missing = targetIds.filter((id) => !specBySid.has(id));
      report.whitebox.extra = specShots.map((s) => normId(s.shotId || s.code)).filter((id) => !targetSet.has(id));

      // manifest
      const manifestFile = join(wbDir, 'whitebox_manifest.json');
      let manifest = null;
      if (!existsFile(manifestFile)) addOnce(fails, `缺少白模 whitebox_manifest.json：${manifestFile}`);
      else {
        try { manifest = readJsonFile(manifestFile); } catch (e) { addOnce(fails, `白模 whitebox_manifest.json 無法解析：${e.message}`); }
      }
      if (manifest) {
        const mShots = Array.isArray(manifest.shots) ? manifest.shots : [];
        const mBySid = new Map();
        const mByCode = new Map();
        for (const m of mShots) {
          if (m?.shotId) mBySid.set(normId(m.shotId), m);
          if (m?.code) mByCode.set(normId(m.code), m);
        }
        const mMissing = targetIds.filter((id) => !mBySid.has(id) && !(specBySid.get(id) && mByCode.has(normId(specBySid.get(id).code))));
        if (mMissing.length) addOnce(fails, `白模 manifest 缺少目標分鏡 ${mMissing.length} 鏡：${mMissing.join('、')}`);
        if (manifest.allClipsPresent !== true) addOnce(fails, `whitebox_manifest.allClipsPresent=${manifest.allClipsPresent}（必須 true）`);
        if (Array.isArray(manifest.failedCodes) && manifest.failedCodes.length) addOnce(fails, `whitebox_manifest.failedCodes 非空：${manifest.failedCodes.join('、')}`);
        if (Number(manifest.totalFrames) !== wbExpectedFrames) addOnce(fails, `whitebox_manifest.totalFrames=${manifest.totalFrames} ≠ spec 合計 ${wbExpectedFrames} 幀`);
        // 實測每個目標鏡 clip 存在且幀數＝spec
        for (const id of targetIds) {
          const s = specBySid.get(id);
          if (!s) continue;
          const code = String(s.code);
          const m = mBySid.get(id) || mByCode.get(normId(code));
          if (!m) continue;
          const expected = Number(s.frames);
          const clipRel = m.clip || `clips/${code}.mp4`;
          const clip = isAbsolute(clipRel) ? clipRel : join(wbDir, clipRel);
          if (!existsFile(clip)) { addOnce(fails, `白模 ${id}（${code}）clip 不存在：${clip}`); continue; }
          const got = probeFrameCount(clip);
          report.whitebox.checkedClips += 1;
          if (!Number.isFinite(got)) addOnce(fails, `白模 ${id}（${code}）clip 無法 probe 幀數：${clip}`);
          else if (got !== expected) addOnce(fails, `白模 ${id}（${code}）clip 實測 ${got} 幀 ≠ spec ${expected} 幀（${clip}）`);
          if (Number(m.frames) !== expected) addOnce(fails, `白模 manifest ${id}（${code}）frames=${m.frames} ≠ spec ${expected}`);
        }
        const masterFile = join(wbDir, 'whitebox_master.mp4');
        if (!existsFile(masterFile)) addOnce(fails, `缺少白模母版 whitebox_master.mp4（必須覆蓋全部 ${targetIds.length} 鏡）`);
        else {
          const mf = probeFrameCount(masterFile);
          report.whitebox.masterFrames = mf;
          if (!Number.isFinite(mf)) addOnce(fails, 'whitebox_master.mp4 無法 probe 幀數');
          else if (mf !== wbExpectedFrames) addOnce(fails, `whitebox_master.mp4 實測 ${mf} 幀 ≠ spec 全部 ${targetIds.length} 鏡合計 ${wbExpectedFrames} 幀`);
          if (Number(manifest.masterFrames) !== wbExpectedFrames) addOnce(fails, `whitebox_manifest.masterFrames=${manifest.masterFrames} ≠ ${wbExpectedFrames}`);
          if (manifest.masterSha256) {
            try {
              const sha = fileSha256(masterFile);
              if (String(manifest.masterSha256).toLowerCase() !== sha) addOnce(fails, 'whitebox_master.mp4 sha256 與 whitebox_manifest 不符（master 已被替換或未同步重寫 manifest）');
            } catch { /* ignore */ }
          }
        }
      } else {
        // 沒有 manifest 仍要驗實際 clips/master 是否存在
        for (const id of targetIds) {
          const s = specBySid.get(id);
          if (!s) continue;
          const clip = join(wbDir, 'clips', `${s.code}.mp4`);
          if (!existsFile(clip)) addOnce(fails, `白模 ${id}（${s.code}）clip 不存在：${clip}`);
        }
        const masterFile = join(wbDir, 'whitebox_master.mp4');
        if (!existsFile(masterFile)) addOnce(fails, '缺少白模母版 whitebox_master.mp4');
      }

      // whiteboxAudit.json（白模審計）：要求 PASS/FIXED，且若記了 master sha／totalFrames 必須對得上
      if (opts.requireWhiteboxAudit !== false) {
        const auditFile = join(wbDir, 'whiteboxAudit.json');
        if (!existsFile(auditFile)) addOnce(fails, `缺少白模審計 whiteboxAudit.json：${auditFile}`);
        else {
          try {
            const a = readJsonFile(auditFile);
            const res = String(a.result ?? a.verdict ?? '').trim().toUpperCase();
            report.whitebox.audit = { file: auditFile, result: res || null, shotOrderCount: Array.isArray(a.shotOrder) ? a.shotOrder.length : null };
            if (!['PASS', 'FIXED'].includes(res)) addOnce(fails, `whiteboxAudit.result=${res || '空'}（必須 PASS／FIXED）`);
            if (Number.isFinite(Number(a.totalFrames)) && Number(a.totalFrames) !== wbExpectedFrames) {
              addOnce(fails, `whiteboxAudit.totalFrames=${a.totalFrames} ≠ 現行 spec 合計 ${wbExpectedFrames} 幀（白模改動後未重審）`);
            }
            const actualMaster = join(wbDir, 'whitebox_master.mp4');
            if (a.masterSha256 && existsFile(actualMaster)) {
              const sha = fileSha256(actualMaster);
              if (String(a.masterSha256).toLowerCase() !== sha) addOnce(fails, 'whiteboxAudit.masterSha256 與現行 whitebox_master.mp4 不符（白模改動後未重審）');
            }
            if (Array.isArray(a.shotOrder) && a.shotOrder.length) {
              const orderCodes = a.shotOrder.map((c) => String(c));
              const specCodes = (spec.shots || []).map((s) => String(s.code));
              if (orderCodes.join('|') !== specCodes.join('|')) addOnce(fails, `whiteboxAudit.shotOrder（${orderCodes.length} 鏡）與 spec.shots（${specCodes.length} 鏡）順序／全集不一致`);
            }
            if (Array.isArray(a.items)) {
              const bad = a.items.filter((x) => x && String(x.verdict || '').toUpperCase() !== 'PASS');
              if (bad.length) addOnce(fails, `whiteboxAudit.items 有 ${bad.length} 項非 PASS（${bad.map((x) => x.title || x.id || '?').slice(0, 4).join('、')}）`);
            }
            validateWhiteboxBlockingTransitionAudit(a, wbDir, branch, Array.isArray(spec?.shots) ? spec.shots : [], fails, report);
          } catch (e) {
            addOnce(fails, `whiteboxAudit.json 無法解析：${e.message}`);
          }
        }
      }
    }
  }

  // ── 2. 逐鏡提示詞與 shotQueue（production / all）───────────────────────────────────────────────
  if (scope === 'production' || scope === 'all') {
    const queueFile = join(branch, 'T-007', 'shotQueue.json');
    report.queue.file = queueFile;
    if (!existsFile(queueFile)) addOnce(fails, `缺少 shotQueue.json：${queueFile}`);
    else {
      try {
        const q = readJsonFile(queueFile);
        const items = Array.isArray(q.items) ? q.items : [];
        report.queue.total = items.length;
        const qIds = items.map((it) => normId(it.shotId || it.code));
        report.queue.shotIds = qIds;
        const qSet = new Set(qIds);
        report.queue.missing = targetIds.filter((id) => !qSet.has(id));
        report.queue.extra = qIds.filter((id) => !targetSet.has(id));
        report.queue.orderOk = qIds.length === targetIds.length && qIds.every((id, i) => id === targetIds[i]);
        if (report.queue.missing.length) addOnce(fails, `shotQueue 缺少目標分鏡 ${report.queue.missing.length} 鏡：${report.queue.missing.join('、')}`);
        if (report.queue.extra.length) addOnce(fails, `shotQueue 含非目標分鏡 ${report.queue.extra.length} 鏡：${report.queue.extra.join('、')}`);
        if (!report.queue.missing.length && !report.queue.extra.length && !report.queue.orderOk) {
          addOnce(fails, 'shotQueue 分鏡順序與目標分鏡時間軸不一致');
        }
        const qBySid = new Map();
        for (const it of items) {
          const id = normId(it.shotId || it.code);
          if (qBySid.has(id)) addOnce(fails, `shotQueue 分鏡 ${id} 重複`);
          else { qBySid.set(id, it); queueBySid.set(id, it); }
        }
        for (const id of targetIds) {
          const it = qBySid.get(id);
          const s = specBySid.get(id);
          if (!it) continue;
          if (s && Number(it.frames) !== Number(s.frames)) addOnce(fails, `shotQueue ${id}（${it.code}）frames=${it.frames} ≠ 白模 spec ${s.frames}`);
          if (it.frames != null && !isAlignedFrames(Number(it.frames))) addOnce(fails, `shotQueue ${id}（${it.code}）frames=${it.frames} 不是 5+17k 對齊`);
          // prompt 檔存在、非空；一采另須有白模 <Video 1> 參考句
          const pf = it.promptFile ? (isAbsolute(it.promptFile) ? it.promptFile : join(branch, it.promptFile)) : null;
          if (!pf || !existsFile(pf)) {
            report.prompts.missing.push(`${id}(${it.code})`);
            addOnce(fails, `逐鏡提示詞不存在：${id}（${it.code}）${pf || 'promptFile 未設定'}`);
          } else {
            let txt = '';
            try { txt = readFileSync(pf, 'utf8'); } catch { txt = ''; }
            if (!txt.trim()) addOnce(fails, `逐鏡提示詞為空：${id}（${it.code}）${pf}`);
            else if (!skipWhitebox && (!txt.includes('<Video 1>') || !(/WHITEBOX PREVIZ REFERENCE/i.test(txt) || /白模預演參考/.test(txt)))) {
              report.prompts.missingWhiteboxRef.push(`${id}(${it.code})`);
              addOnce(fails, `逐鏡提示詞缺少白模 <Video 1> 參考句：${id}（${it.code}）${pf}`);
            }
            report.prompts.checked += 1;
          }
          if (!skipWhitebox) {
            // 白模 clip 已接入本鏡 refs＋item.whiteboxClip，且幀數對得上
            const clip = it.whiteboxClip || (Array.isArray(it.refs) ? it.refs.find((r) => isWhiteboxClipRef(r)) : null);
            if (!clip || !existsFile(clip)) {
              addOnce(fails, `shotQueue ${id}（${it.code}）缺本鏡白模 clip（whiteboxClip／refs<Video 1>）`);
            } else {
              if (!Array.isArray(it.refs) || !it.refs.some((r) => isWhiteboxClipRef(r) && pathLower(r) === pathLower(clip))) {
                addOnce(fails, `shotQueue ${id}（${it.code}）refs 未帶本鏡白模 clip（<Video 1>）：${clip}`);
              }
              const cf = probeFrameCount(clip);
              const want = s ? Number(s.frames) : Number(it.frames);
              if (!Number.isFinite(cf) || cf !== want) addOnce(fails, `shotQueue ${id}（${it.code}）白模 clip 實測 ${Number.isFinite(cf) ? cf : '?'} 幀 ≠ ${want} 幀`);
            }
          }
        }
      } catch (e) {
        addOnce(fails, `shotQueue.json 無法解析：${e.message}`);
      }
    }
  }

  // ── 3. T-007 母版（all / master）────────────────────────────────────────────────────────────────
  if (scope === 'all' || opts.checkMaster === true) {
    report.master.expected = true;
    const masterFile = opts.masterFile ? resolve(String(opts.masterFile)) : fullMasterFile(join(branch, 'T-007'), stage);
    const reportFile = opts.masterReport ? resolve(String(opts.masterReport)) : join(branch, 'T-007', 'masters', `master_${stage}.json`);
    report.master.file = masterFile;
    report.master.report = reportFile;
    if (!existsFile(masterFile)) addOnce(fails, `缺少 T-007 ${stage} 母版：${masterFile}`);
    if (!existsFile(reportFile)) addOnce(fails, `缺少 T-007 母版拼接報告：${reportFile}（先跑 shotConcat.mjs）`);
    if (existsFile(masterFile) && existsFile(reportFile)) {
      try {
        const r = readJsonFile(reportFile);
        const clips = Array.isArray(r.clips) ? r.clips : [];
        const cIds = clips.map((c) => normId(c.shotId || c.code));
        report.master.clipCount = clips.length;
        report.master.clipShotIds = cIds;
        report.master.expectedFrames = Number(r.expectedFrames) || null;
        report.master.actualFrames = Number(r.actualFrames) || null;
        if (String(r.mode || '') !== 'perShotConcat') addOnce(fails, `T-007 母版報告 mode=${r.mode || '空'}（必須 perShotConcat）`);
        const mMiss = targetIds.filter((id) => !cIds.includes(id));
        const mExtra = cIds.filter((id) => !targetSet.has(id));
        if (mMiss.length) addOnce(fails, `T-007 ${stage} 母版缺少目標分鏡 ${mMiss.length} 鏡：${mMiss.join('、')}`);
        if (mExtra.length) addOnce(fails, `T-007 ${stage} 母版含非目標分鏡 ${mExtra.length} 鏡：${mExtra.join('、')}`);
        if (!mMiss.length && !mExtra.length && (cIds.length !== targetIds.length || cIds.some((id, i) => id !== targetIds[i]))) {
          addOnce(fails, `T-007 ${stage} 母版鏡頭順序與目標分鏡時間軸不一致`);
        }
        for (let i = 0; i < clips.length; i += 1) {
          const c = clips[i];
          const cid = normId(c.shotId || c.code);
          const s = specBySid.get(cid);
          const qIt = queueBySid.get(cid);
          // 2026-12-31 用戶定案：母版逐鏡幀數差（如超分尾部截斷、按比例貼合後 ±1～2 幀）只警告、唔 FAIL——幀數差係 T-008 審計嘅事
          if (s && Number(c.frames) !== Number(s.frames)) warnings.push(`T-007 ${stage} 母版 ${c.code}（${c.shotId || '?'}）${c.frames} 幀 ≠ 白模 spec ${s.frames} 幀（幀數差交 T-008 審計判，唔阻母版）`);
          else if (!s && qIt && Number(c.frames) !== Number(qIt.frames)) warnings.push(`T-007 ${stage} 母版 ${c.code}（${c.shotId || '?'}）${c.frames} 幀 ≠ shotQueue ${qIt.frames} 幀（幀數差交 T-008 審計判，唔阻母版）`);
        }
        const sumFrames = clips.reduce((n, c) => n + (Number(c.frames) || 0), 0);
        if (Number(r.expectedFrames) !== sumFrames) addOnce(fails, `T-007 母版報告 expectedFrames=${r.expectedFrames} ≠ 報告 clips 合計 ${sumFrames}`);
        if (wbExpectedFrames && sumFrames !== wbExpectedFrames) warnings.push(`T-007 ${stage} 母版 clips 合計 ${sumFrames} 幀 ≠ 白模全集 ${wbExpectedFrames} 幀（幀數差交 T-008 審計判，唔阻母版）`);
        const mf = probeFrameCount(masterFile);
        report.master.masterFrames = mf;
        if (!Number.isFinite(mf)) addOnce(fails, `T-007 ${stage} 母版無法 probe 幀數：${masterFile}`);
        else {
          if (Number(r.actualFrames) !== mf) addOnce(fails, `T-007 ${stage} 母版實測 ${mf} 幀 ≠ 報告 actualFrames ${r.actualFrames}`);
          if (wbExpectedFrames && mf !== wbExpectedFrames) warnings.push(`T-007 ${stage} 母版實測 ${mf} 幀 ≠ 白模全集 ${wbExpectedFrames} 幀（幀數差交 T-008 審計判，唔阻母版）`);
        }
      } catch (e) {
        addOnce(fails, `T-007 母版報告無法解析：${e.message}`);
      }
    }
  }

  report.fails = uniq(fails);
  report.warnings = uniq(warnings);
  report.overall = report.fails.length ? 'FAIL' : 'PASS';
  if (opts.write !== false) {
    const outFile = opts.output ? resolve(String(opts.output)) : join(branch, 'T-008', `storyboardCoverage_${stage}.json`);
    report.output = outFile;
    try {
      mkdirSync(dirname(outFile), { recursive: true });
      writeFileSync(outFile, `${JSON.stringify(report, null, 2)}\n`, 'utf8');
    } catch (e) {
      report.warnings.push(`無法寫出覆蓋報告 ${outFile}：${e.message}`);
    }
  }
  return report;
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href;
if (isMain) {
  const args = parseArgs(process.argv.slice(2));
  if (args.help) {
    console.log('用法：node storyboardCoverageCheck.mjs --folder "<分支目錄>" [--stage first|second|upscale] [--scope whitebox|production|all] [--whitebox "<白模目錄>"] [--out <json>]');
    process.exit(0);
  }
  if (!args.folder) { console.error('[storyboardCoverage] 需要 --folder "<分支目錄>"'); process.exit(2); }
  const branch = resolve(String(args.folder));
  if (!existsSync(branch)) { console.error(`[storyboardCoverage] 找不到分支目錄：${branch}`); process.exit(2); }
  const stage = String(args.stage || 'first');
  if (!['first', 'second', 'upscale'].includes(stage)) { console.error(`[storyboardCoverage] --stage 無效：${stage}`); process.exit(2); }
  const scope = String(args.scope || 'all');
  if (!SCOPES.includes(scope)) { console.error(`[storyboardCoverage] --scope 無效：${scope}（可用：${SCOPES.join('|')}）`); process.exit(2); }
  const rep = evaluateStoryboardCoverage(branch, {
    stage, scope, whiteboxDir: args.whitebox || undefined,
    output: args.out || undefined, write: true,
  });
  console.log(`[storyboardCoverage] scope=${scope} stage=${stage} overall=${rep.overall}｜目標分鏡 ${rep.storyboard.total} 鏡｜白模 ${rep.whitebox.total} 鏡／${rep.whitebox.expectedFrames} 幀${rep.whitebox.expectedFrames ? '' : ''}${rep.queue.total ? `｜shotQueue ${rep.queue.total} 鏡` : ''}${rep.master.expected ? `｜母版 ${rep.master.masterFrames ?? '?'} 幀` : ''}`);
  if (rep.output) console.log(`[storyboardCoverage] 報告：${rep.output}`);
  if (rep.overall !== 'PASS') {
    for (const f of rep.fails) console.error(`  ✗ ${f}`);
    process.exit(1);
  }
  console.log('[storyboardCoverage] ✓ 全部分鏡覆蓋 PASS（T-003 目標分鏡 → 白模 spec／clips／whitebox_master → 逐鏡提示詞／白模 <Video 1> → shotQueue → T-007 母版）');
}