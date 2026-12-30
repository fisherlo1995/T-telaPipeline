#!/usr/bin/env node
// whiteboxVideoAudit.mjs — 白模影片站位／鏡頭轉接審計證據包（2026-12-30 用戶定）
// 用途：白模 clips 完成後、進 T-007 一采前，逐鏡抽首／中／尾格到 <whitebox>/qa/audit/，
//       並可寫出 blockingAudit／transitionAudit 的填寫模板；審計代理 Read 每張圖後逐項填 PASS/FAIL，
//       再貼入 whiteboxAudit.json。storyboardCoverageCheck.mjs 會硬檢這兩段，未 PASS 不得生成。
//
// 用法：
//   node whiteboxVideoAudit.mjs --folder "<branch>" [--whitebox "<dir>"] [--write-template] [--json]
//        [--ffmpeg <ffmpeg.exe>] [--ffprobe <ffprobe.exe>]
// 產物：
//   <whitebox>/qa/audit/<code>_f0001.jpg｜<code>_f<mid>.jpg｜<code>_f<last>.jpg
//   <whitebox>/qa/audit/whiteboxAudit.addon.template.json   （--write-template）
// 退出碼：0=抽格成功；1=有抽格／讀檔失敗；2=用法錯誤。
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, isAbsolute, join, resolve } from 'node:path';

const WHITEBOX_DIRS = ['T-004/whitebox', 'R-004/whitebox', 'G-003/whitebox', 'G-004/whitebox'];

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
const log = (m) => console.log(`[whiteboxVideoAudit] ${m}`);
const die = (m, code = 1) => { console.error(`[whiteboxVideoAudit] ✗ ${m}`); process.exit(code); };

function usage() {
  console.log('用法：node whiteboxVideoAudit.mjs --folder "<branch>" [--whitebox "<dir>"] [--write-template] [--json] [--ffmpeg <exe>] [--ffprobe <exe>]');
}

function findBinary(explicit, envKey, kind) {
  const candidates = [];
  if (explicit) candidates.push(String(explicit));
  if (process.env[envKey]) candidates.push(process.env[envKey]);
  if (kind === 'ffmpeg') {
    candidates.push('D:\\Los-TELA-WebUI-Windows\\bin\\ffmpeg.exe');
  } else {
    candidates.push('D:\\Los-TELA-WebUI-Windows\\bin\\ffprobe.exe', 'D:\\Los-TELA-WebUI-Windows\\bin\\ffmpeg.exe');
  }
  for (const c of candidates) if (c && existsSync(c)) return c;
  const probe = spawnSync('where', [kind], { encoding: 'utf8', windowsHide: true });
  if (probe.status === 0) {
    const hit = (probe.stdout || '').split(/\r?\n/).map((s) => s.trim()).filter(Boolean)[0];
    if (hit) return hit;
  }
  return kind;
}

function readJson(file) {
  return JSON.parse(readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
}

function norm(v) { return String(v ?? '').trim().toUpperCase(); }
function isFile(p) { try { return existsSync(p) && statSync(p).isFile(); } catch { return false; } }

function resolveWhiteboxDir(branch, explicit) {
  if (explicit) {
    const p = isAbsolute(String(explicit)) ? resolve(String(explicit)) : resolve(branch, String(explicit));
    return isFile(join(p, 'previz.json')) ? p : null;
  }
  for (const rel of WHITEBOX_DIRS) {
    const p = join(branch, rel);
    if (isFile(join(p, 'previz.json'))) return p;
  }
  return null;
}

function probeFrames(ffprobe, file) {
  const r = spawnSync(ffprobe, ['-v', 'error', '-count_frames', '-select_streams', 'v:0',
    '-show_entries', 'stream=nb_read_frames', '-of', 'default=nw=1:nk=1', file],
  { encoding: 'utf8', windowsHide: true, maxBuffer: 8 * 1024 * 1024 });
  if (r.status !== 0) return NaN;
  const n = Number(String(r.stdout || '').trim().split(/\s+/)[0]);
  return Number.isFinite(n) && n > 0 ? n : NaN;
}

function extractFrame(ffmpeg, clip, frameNo1Based, outFile) {
  const idx = Math.max(0, Number(frameNo1Based) - 1);
  const r = spawnSync(ffmpeg, ['-y', '-hide_banner', '-loglevel', 'error', '-i', clip,
    '-vf', `select=eq(n\\,${idx})`, '-frames:v', '1', '-q:v', '2', outFile],
  { encoding: 'utf8', windowsHide: true, maxBuffer: 16 * 1024 * 1024 });
  return r.status === 0 && isFile(outFile) && statSync(outFile).size > 0;
}

function main() {
  if (args.help || args.h) { usage(); process.exit(0); }
  if (!args.folder) { usage(); die('缺少 --folder "<branch>"', 2); }
  const branch = resolve(String(args.folder));
  const wbDir = resolveWhiteboxDir(branch, args.whitebox ? String(args.whitebox) : null);
  if (!wbDir) die(`找不到白模目錄（需 T-004/whitebox、R-004/whitebox、G-003/whitebox 或 G-004/whitebox，內含 previz.json）：${branch}`, 2);

  const specFile = join(wbDir, 'previz.json');
  let spec;
  try { spec = readJson(specFile); } catch (e) { die(`previz.json 無法解析：${e.message}`); }
  const specShots = Array.isArray(spec.shots) ? spec.shots : [];
  if (!specShots.length) die('previz.json 沒有 shots[]');

  let manifest = null;
  const manifestFile = join(wbDir, 'whitebox_manifest.json');
  if (isFile(manifestFile)) {
    try { manifest = readJson(manifestFile); } catch { manifest = null; }
  }
  const manifestByCode = new Map();
  for (const m of (Array.isArray(manifest?.shots) ? manifest.shots : [])) {
    if (m?.code) manifestByCode.set(norm(m.code), m);
  }

  const ffmpeg = findBinary(args.ffmpeg, 'FFMPEG_PATH', 'ffmpeg');
  const ffprobe = findBinary(args.ffprobe, 'FFPROBE_PATH', 'ffprobe');
  const auditDir = join(wbDir, 'qa', 'audit');
  mkdirSync(auditDir, { recursive: true });

  const errors = [];
  const blocks = [];
  for (const s of specShots) {
    const code = String(s.code || '').trim();
    const shotId = String(s.shotId || s.code || '').trim();
    if (!code) { errors.push('previz.json 有鏡頭缺少 code'); continue; }
    const m = manifestByCode.get(norm(code));
    const clipRel = m && m.clip ? String(m.clip) : `clips/${code}.mp4`;
    const clip = isAbsolute(clipRel) ? clipRel : join(wbDir, clipRel);
    if (!isFile(clip)) { errors.push(`${code} 找不到白模 clip：${clip}`); continue; }
    const probed = probeFrames(ffprobe, clip);
    const frames = Number.isFinite(probed) ? probed : Number(s.frames);
    if (!Number.isFinite(frames) || frames < 1) { errors.push(`${code} 無法取得幀數：${clip}`); continue; }
    if (Number.isFinite(probed) && Number(s.frames) && probed !== Number(s.frames)) {
      errors.push(`${code} clip 實測 ${probed} 幀 ≠ spec ${s.frames} 幀（先修白模，後審計）`);
    }
    const wanted = [...new Set([1, Math.max(1, Math.floor((frames + 1) / 2)), frames])];
    const evidence = [];
    for (const fn of wanted) {
      const rel = `qa/audit/${code}_f${String(fn).padStart(4, '0')}.jpg`;
      const outAbs = join(wbDir, rel);
      if (!extractFrame(ffmpeg, clip, fn, outAbs)) {
        errors.push(`${code} 抽第 ${fn} 幀失敗（ffmpeg）：${outAbs}`);
        continue;
      }
      evidence.push({ frame: fn, rel, abs: outAbs });
    }
    if (evidence.length < 2) errors.push(`${code} 證據格少於 2 張（需要首／中／尾）`);
    blocks.push({ code, shotId, frames, clip: clipRel, evidence });
  }

  const branchGuess = resolve(wbDir, '..', '..');
  const existingRel = (rel) => (isFile(join(branchGuess, rel)) ? rel : null);
  const findScripts = () => {
    const out = [];
    for (const dirRel of ['T-002', 'G-002', 'R-003']) {
      try {
        const names = readdirSync(join(branchGuess, dirRel))
          .filter((n) => /script/i.test(n) && /\.(md|json|txt)$/i.test(n) && !/candidate|bak|backup/i.test(n))
          .sort((a, b) => a.length - b.length || a.localeCompare(b));
        if (names.length) out.push(`${dirRel}/${names[0]}`);
      } catch { /* 目錄不存在時略過 */ }
    }
    return out.filter(existingRel);
  };
  const scriptFiles = findScripts();
  const storyboardFiles = [
    'T-003/storyboard60s.json', 'T-003/storyboard.json',
    'G-002/storyboard_v3.json', 'G-002/storyboard.json',
    'R-004/storyboard_v3.json', 'R-004/storyboard.json',
  ].map(existingRel).filter(Boolean);
  const blockingLockFiles = ['T-006/telaAssets/SCENE_BLOCKING_LOCK.md']
    .map(existingRel).filter(Boolean);

  const template = {
    schema: 'whitebox-audit-addon.v3',
    generatedAt: new Date().toISOString(),
    whiteboxDir: wbDir,
    instructions: [
      '審計第一步（不可跳）：完整 Read 全部劇本（auditBasis.scriptFiles）、全部分鏡（auditBasis.storyboardFiles）、站位鎖／Space Map／場景鎖（auditBasis.blockingLockFiles），填 readFullScript=true、readFullStoryboard=true 及三份閱讀摘要；未完整讀完不得開始審白模。',
      '逐張 Read 查看每鏡首／中／尾格及相鄰鏡邊界格；把每鏡放回完整劇本場次、全部分鏡鏡序、scene lock／Space Map／本鏡 anchor 錨圖中核對。',
      'blockingAudit：每鏡 verdict／sceneVerdict／characterVerdict 由 PENDING 改 PASS/FAIL，填 scriptBasis（對應劇本場次／對白／動作）／storyboardBasis（對應分鏡鏡號及 compositionLock）／sceneCheck（場景幾何、家具擺位、道具、左右錨點）／characterBlocking（人物位置、朝向、距離、相互關係）／cameraSide／positionOnScreen／facing／leftRightCheck／notes；anchorMatch／notMirrored 必須 true 才可 PASS。',
      'transitionAudit：每對相鄰鏡 verdict 由 PENDING 改 PASS/FAIL，sameAxis／screenDirectionMatch／gazeMatch／positionContinuity／actionContinuity／noUnintendedMirror 全部 true 才可 PASS。',
      '全部 PASS 後，把 auditBasis／blockingAudit／transitionAudit 三段貼入 whiteboxAudit.json，再跑 node scripts\\storyboardCoverageCheck.mjs --folder "<branch>" --stage first --scope whitebox；FAIL 不得入 T-007 <Video 1>。',
    ],
    auditBasis: {
      scriptFiles,
      storyboardFiles,
      blockingLockFiles,
      readFullScript: false,
      readFullStoryboard: false,
      scriptReadSummary: '',
      storyboardReadSummary: '',
      blockingLockSummary: '',
    },
    blockingAudit: {
      schema: 'whitebox-blocking-audit.v2',
      status: 'PENDING',
      referenceDocs: ['T-006/telaAssets/SCENE_BLOCKING_LOCK.md'],
      shots: blocks.map((b) => ({
        code: b.code,
        shotId: b.shotId,
        scriptBasis: '',
        storyboardBasis: '',
        sceneCheck: '',
        characterBlocking: '',
        sceneVerdict: 'PENDING',
        characterVerdict: 'PENDING',
        cameraSide: '',
        positionOnScreen: '',
        facing: '',
        leftRightCheck: '',
        anchorMatch: false,
        notMirrored: false,
        verdict: 'PENDING',
        evidenceFrames: b.evidence.map((e) => e.rel),
        notes: '',
      })),
    },
    transitionAudit: {
      schema: 'whitebox-transition-audit.v1',
      status: 'PENDING',
      transitions: [],
    },
  };
  for (let i = 1; i < blocks.length; i += 1) {
    const prev = blocks[i - 1];
    const next = blocks[i];
    template.transitionAudit.transitions.push({
      from: prev.code,
      to: next.code,
      sameAxis: false,
      screenDirectionMatch: false,
      gazeMatch: false,
      positionContinuity: false,
      actionContinuity: false,
      noUnintendedMirror: false,
      verdict: 'PENDING',
      evidenceFrames: [
        prev.evidence[prev.evidence.length - 1]?.rel || '',
        next.evidence[0]?.rel || '',
      ].filter(Boolean),
      notes: '',
    });
  }

  const templateRel = 'qa/audit/whiteboxAudit.addon.template.json';
  const templateAbs = join(wbDir, templateRel);
  if (args['write-template'] !== false) {
    writeFileSync(templateAbs, `${JSON.stringify(template, null, 2)}\n`, 'utf8');
  }

  const summary = {
    whiteboxDir: wbDir,
    shots: blocks.length,
    framesExtracted: blocks.reduce((n, b) => n + b.evidence.length, 0),
    transitions: template.transitionAudit.transitions.length,
    auditDir,
    templateFile: args['write-template'] !== false ? templateAbs : null,
    errors,
  };
  if (args.json) console.log(JSON.stringify(summary, null, 2));
  else {
    log(`白模 dir＝${wbDir}｜${blocks.length} 鏡｜抽格 ${summary.framesExtracted} 張｜轉接對 ${summary.transitions} 對`);
    log(`證據目錄：${auditDir}`);
    if (summary.templateFile) log(`填寫模板：${summary.templateFile}（verdict 初始 PENDING，審計後改 PASS/FAIL）`);
    for (const e of errors) console.error(`[whiteboxVideoAudit] ✗ ${e}`);
  }
  process.exit(errors.length ? 1 : 0);
}

main();
