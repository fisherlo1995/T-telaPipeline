#!/usr/bin/env node
/**
 * autoRetry.mjs — 失敗鏡自動重投（有限次，預設 2 次）
 *
 * 背景：TELA serve 載入模型崩潰（exit 4294967295 / ReadFile NO_BUFFERING win32 433）
 * 或命令列超限（win32 error 206）時，job 會 terminal failed，之後冇人重投就永久卡死。
 * 本腳本每 5 分鐘掃一次所有分支 shotQueue.json，把「failed 且分支無生成進程」
 * 的鏡合併成同一個 shotQueue job 重新提交（隱藏啟動），最多重投 2 次；
 * 超過次數即停手並寫入日誌，交由原對話人工判斷。
 *
 * 用法：
 *   node skills\T-telaPipeline\scripts\autoRetry.mjs scan [--dry-run] [--quiet 300] [--max-attempts 2]
 *   node skills\T-telaPipeline\scripts\autoRetry.mjs status
 *   node skills\T-telaPipeline\scripts\autoRetry.mjs reset [--branch "<branch>"]
 */
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const ROOT = 'D:\\Los-TELA-WebUI-Windows';
const PROJECTS = 'E:\\projects';
const STATE_DIR = path.join(ROOT, 'state', 'autoRetry');
const STATE_FILE = path.join(STATE_DIR, 'state.json');
const LOG_FILE = path.join(STATE_DIR, 'autoRetry.log');
const LAUNCH_VBS = path.join(ROOT, 'skills', 'T-telaPipeline', 'scripts', 'launchHidden.vbs');
const SHOTQUEUE = path.join(ROOT, 'skills', 'T-telaPipeline', 'scripts', 'shotQueue.mjs');
const STAGES = ['first', 'second'];
const STAGE_LABEL = { first: '一采', second: '二采' };
const HIDDEN = ['running', 'queued'];

const argv = process.argv.slice(2);
const cmd = argv[0] || 'scan';
function flag(name, dflt) {
  const i = argv.indexOf(`--${name}`);
  if (i < 0) return dflt;
  const v = argv[i + 1];
  return v && !v.startsWith('--') ? v : true;
}
const DRY = argv.includes('--dry-run');
const QUIET_SEC = Number(flag('quiet', 300)) || 300;
const MAX_ATTEMPTS = Number(flag('max-attempts', 2)) || 2;

function log(msg) {
  const line = `[${new Date().toISOString()}] ${msg}`;
  try { fs.mkdirSync(STATE_DIR, { recursive: true }); fs.appendFileSync(LOG_FILE, line + '\n'); } catch {}
  if (!argv.includes('--silent')) console.log(line);
}
function readJson(file) { try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return null; } }
function writeJsonAtomic(file, data) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.tmp-${process.pid}`;
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2));
  fs.renameSync(tmp, file);
}
function loadState() {
  const s = readJson(STATE_FILE);
  return s && s.branches ? s : { version: 1, branches: {} };
}
function normPath(p) {
  return String(p || '').replace(/\//g, '\\').toLowerCase().replace(/^d:\\los-tela-webui-windows\\projects\\/, 'e:\\projects\\');
}

function discoverBranches() {
  const found = [];
  const walk = (dir, depth) => {
    if (depth > 3) return;
    let entries = [];
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const e of entries) {
      if (!e.isDirectory()) continue;
      const full = path.join(dir, e.name);
      if (e.name === 'T-007' && fs.existsSync(path.join(full, 'shotQueue.json'))) { found.push(dir); continue; }
      walk(full, depth + 1);
    }
  };
  walk(PROJECTS, 0);
  return [...new Set(found)];
}

function activeProcesses(branch) {
  if (process.platform !== 'win32') return [];
  try {
    const ps = "Get-CimInstance Win32_Process -Filter \"Name='node.exe'\" | Where-Object { $_.CommandLine -match 'shotQueue|telaGenerate|secondBatch' } | ForEach-Object { $_.ProcessId.ToString() + '|' + $_.CommandLine }";
    const out = execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', ps], { encoding: 'utf8', windowsHide: true, timeout: 30000 });
    const key = normPath(branch).replace(/\\+$/, '');
    return out.split(/\r?\n/).filter(Boolean).map((l) => {
      const i = l.indexOf('|');
      return { pid: l.slice(0, i).trim(), cmd: l.slice(i + 1) };
    }).filter((x) => normPath(x.cmd).includes(key));
  } catch { return []; }
}

function failedCodes(queue, stage) {
  const items = Array.isArray(queue.items) ? queue.items : [];
  const failed = [];
  let busy = false;
  for (const it of items) {
    const st = it.stages && it.stages[stage];
    if (!st) continue;
    if (HIDDEN.includes(st.status)) busy = true;
    if (st.status === 'failed') failed.push({ code: it.code, at: st.finishedAt || queue.updatedAt || null, batchJobId: st.batchJobId || null });
  }
  return { failed, busy };
}

function newestFailureAt(failed) {
  let t = 0;
  for (const f of failed) {
    const ms = f.at ? Date.parse(f.at) : 0;
    if (ms > t) t = ms;
  }
  return t;
}

function head120(t) {
  const s = String(t || '').replace(/\s+/g, ' ');
  return s.slice(0, 120);
}

async function activeJobPromptHeads() {
  try {
    const res = await fetch('http://127.0.0.1:3002/api/jobs', { signal: AbortSignal.timeout(15000) });
    const data = await res.json();
    const heads = [];
    for (const j of data.jobs || []) {
      if (!['running', 'queued'].includes(j.status)) continue;
      if (Array.isArray(j.request?.shots) && j.request.shots.length) {
        for (const s of j.request.shots) heads.push(head120(s.prompt));
      } else if (j.request?.prompt) heads.push(head120(j.request.prompt));
    }
    return heads;
  } catch { return null; }
}

function whiteboxGateReason(branch, stage) {
  if (stage !== 'first') return null;
  const dirs = ['G-003', 'R-004', 'R-001'];
  let file = null;
  for (const d of dirs) {
    const p = path.join(branch, d, 'whitebox', 'whiteboxAudit.json');
    if (fs.existsSync(p)) { file = p; break; }
  }
  if (!file) return '白模審計檔不存在（硬閘會擋）';
  const j = readJson(file);
  if (!j) return '白模審計檔讀不到';
  const miss = ['auditBasis', 'blockingAudit', 'transitionAudit'].filter((k) => !j[k]);
  if (miss.length) return `白模雙審計未齊（缺 ${miss.join('/')}，硬閘會擋，等審計）`;
  return null;
}

// 防重複：回傳原因字串（有重複風險就唔重投），無風險回 null
function checkDuplicate(branch, stage, failed, queue) {
  const items = Array.isArray(queue.items) ? queue.items : [];
  for (const f of failed) {
    const it = items.find((x) => x.code === f.code);
    const st = it?.stages?.[stage];
    if (!st) continue;
    if (st.status === 'done') return `${f.code} 已轉 done`;
    const fin = Date.parse(st.finishedAt || '') || 0;
    const file = st.file || it.file;
    if (file && fs.existsSync(file) && fin) {
      const mt = fs.statSync(file).mtimeMs;
      if (mt > fin + 60000) return `${f.code} 成片已比失敗時間新`;
    }
  }
  const wb = whiteboxGateReason(branch, stage);
  if (wb) return wb;
  return null; // 隊列層面重複檢查在 scan() 內以提示詞比對（async）
}

function submit(branch, stage, codes) {  const tag = codes.join('-');
  const id = `${stage}-${Date.now().toString(36)}`;
  const bgDir = path.join(branch, 'T-007', 'bg');
  fs.mkdirSync(bgDir, { recursive: true });
  const logFile = path.join(bgDir, `auto-retry-${tag}-${id}.log`);
  const cmdFile = path.join(bgDir, `auto-retry-${tag}-${id}.cmd`);
  const body = [
    '@echo off',
    'cd /d ' + ROOT,
    'set PATH=' + path.join(ROOT, 'bin', 'ffmpeg') + ';%PATH%',
    `node "${SHOTQUEUE}" --folder "${branch}" --stage ${stage} --code ${codes.join(',')} --force >> "${logFile}" 2>&1`,
    'echo EXIT %ERRORLEVEL% >> "' + logFile + '"',
    '',
  ].join('\r\n');
  fs.writeFileSync(cmdFile, body);
  execFileSync('wscript.exe', ['//B', '//Nologo', LAUNCH_VBS, cmdFile], { windowsHide: true, timeout: 20000 });
  return { cmdFile, logFile };
}

async function scan() {
  const state = loadState();
  const branches = discoverBranches();
  const activeHeads = await activeJobPromptHeads();
  let acted = 0;
  for (const branch of branches) {
    const queue = readJson(path.join(branch, 'T-007', 'shotQueue.json'));
    if (!queue) continue;
    for (const stage of STAGES) {
      const { failed, busy } = failedCodes(queue, stage);
      if (busy || !failed.length) continue;
      const procs = activeProcesses(branch);
      if (procs.length) { log(`· ${branch}／${STAGE_LABEL[stage]}：${failed.length} 鏡 failed，但仍有生成進程（${procs.map((p) => p.pid).join(',')}）→ 等`); continue; }
      const newest = newestFailureAt(failed);
      const ageSec = newest ? Math.round((Date.now() - newest) / 1000) : Infinity;
      if (ageSec < QUIET_SEC) { log(`· ${branch}／${STAGE_LABEL[stage]}：${failed.length} 鏡 failed，${ageSec}s 前剛失敗 → 等（門檻 ${QUIET_SEC}s）`); continue; }
      const codes = failed.map((f) => f.code).sort();
      const sig = `${stage}:${codes.join(',')}`;
      const rec = ((state.branches[branch] = state.branches[branch] || {}).attempts = state.branches[branch].attempts || {})[sig] || { n: 0, lastAt: null };
      if (rec.n >= MAX_ATTEMPTS) { log(`✗ ${branch}／${STAGE_LABEL[stage]}：${codes.join(',')} 已重投 ${rec.n} 次仍 failed → 停手，交原對話判斷`); continue; }
      // 防重複三查：① 現時狀態已轉 done ② 成片檔已比失敗時間新 ③ TELA 隊列已有同鏡 job
      const dupReason = checkDuplicate(branch, stage, failed, queue);
      if (dupReason) { log(`· ${branch}／${STAGE_LABEL[stage]}：${codes.join(',')} ${dupReason} → 不重投（防重複）`); continue; }
      if (activeHeads) {
        const hits = [];
        for (const f of failed) {
          const it = queue.items.find((x) => x.code === f.code);
          const pf = it && it.promptFile;
          if (pf && fs.existsSync(pf)) {
            const h = head120(fs.readFileSync(pf, 'utf8'));
            if (activeHeads.includes(h)) hits.push(f.code);
          }
        }
        if (hits.length) { log(`· ${branch}／${STAGE_LABEL[stage]}：${hits.join(',')} 已在 TELA 隊列有同鏡 job → 不重投（防重複）`); continue; }
      }
      if (DRY) { log(`[dry-run] 會重投 ${branch}／${STAGE_LABEL[stage]}：${codes.join(',')}（第 ${rec.n + 1} 次）`); continue; }
      try {
        const { cmdFile, logFile } = submit(branch, stage, codes);
        rec.n += 1; rec.lastAt = new Date().toISOString(); rec.cmdFile = cmdFile; rec.logFile = logFile;
        state.branches[branch].attempts[sig] = rec;
        writeJsonAtomic(STATE_FILE, state);
        acted += 1;
        log(`→ 重投 ${branch}／${STAGE_LABEL[stage]}：${codes.join(',')}（第 ${rec.n}/${MAX_ATTEMPTS} 次）｜${path.basename(cmdFile)}`);
      } catch (e) {
        log(`！重投失敗 ${branch}／${STAGE_LABEL[stage]}：${e.message}`);
      }
    }
  }
  if (!acted && !DRY) log(`scan 完成，無需重投（掃了 ${branches.length} 個分支）`);
}

if (cmd === 'scan') await scan();
else if (cmd === 'status') {
  const state = loadState();
  for (const [b, v] of Object.entries(state.branches)) {
    const att = v.attempts || {};
    log(`${b}｜${Object.keys(att).length} 個簽名`);
    for (const [sig, rec] of Object.entries(att)) log(`   ${sig} → 已重投 ${rec.n} 次，最後 ${rec.lastAt}`);
  }
} else if (cmd === 'reset') {
  const state = loadState();
  const b = flag('branch', null);
  if (b) delete state.branches[b]; else state.branches = {};
  writeJsonAtomic(STATE_FILE, state);
  log('state 已清空' + (b ? `：${b}` : ''));
} else {
  console.log('用法：scan [--dry-run] [--quiet 300] [--max-attempts 2] | status | reset [--branch <path>]');
  process.exit(1);
}
