#!/usr/bin/env node
/**
 * autoRetry.mjs — 失敗任務自動重投（預設不限次數，冷卻 5 分鐘；由計劃任務 TELA-AutoRetry 每 5 分鐘拉起）
 *
 * 背景：TELA serve 載入模型崩潰（exit 4294967295 / ReadFile NO_BUFFERING win32 433）、
 * 命令列超限（win32 error 206）、jobs.json 持久化 EPERM（Could not persist job history）等
 * 會令 job terminal failed；如果冇人重投就永久卡死，成條流水線停擺。
 *
 * 本腳本掃所有分支 shotQueue.json，把「failed 且分支無生成進程」的任務自動重新提交（隱藏啟動）：
 *   ① 逐鏡 stage failed（一采／二采／超分）→ shotQueue --stage <stage> --code <codes> --force
 *   ② 整段 segmentStages[seg][stage] failed，而且該段全部鏡在該 stage 都未 done
 *      → shotQueue --stage <stage> --auto --segment <seg>
 *      （段標 failed 但同段已有鏡 done＝自訂子鏡重投或人工流程失敗，唔自動覆寫）
 * 2027-01-01 用戶定案：「失敗的任務要自動重新提交」→ 預設唔再喺 2 次後停手（--max-attempts 0＝不限）。
 * 保留冷卻（quiet，預設 300 秒）＋防重複三查（狀態／成片 mtime／TELA 隊列提示詞）＋階段閘預檢，
 * 避免同一失敗未消化就重複投，或明知被閘擋都無限重投。
 *
 * 用法：
 *   node skills\T-telaPipeline\scripts\autoRetry.mjs scan [--dry-run] [--quiet 300] [--max-attempts 0]
 *   node skills\T-telaPipeline\scripts\autoRetry.mjs status
 *   node skills\T-telaPipeline\scripts\autoRetry.mjs reset [--branch "<branch>"]
 */
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { STAGES, STAGE_LABEL, shotAuditPassed } from './shotPlanLib.mjs';

const ROOT = 'D:\\Los-TELA-WebUI-Windows';
const PROJECTS = 'E:\\projects';
const STATE_DIR = path.join(ROOT, 'state', 'autoRetry');
const STATE_FILE = path.join(STATE_DIR, 'state.json');
const LOG_FILE = path.join(STATE_DIR, 'autoRetry.log');
const LAUNCH_VBS = path.join(ROOT, 'skills', 'T-telaPipeline', 'scripts', 'launchHidden.vbs');
const SHOTQUEUE = path.join(ROOT, 'skills', 'T-telaPipeline', 'scripts', 'shotQueue.mjs');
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
const MAX_ATTEMPTS = Math.max(0, Number(flag('max-attempts', 0)) || 0); // 0 = 不限次數
const limitLabel = () => (MAX_ATTEMPTS > 0 ? `${MAX_ATTEMPTS}` : '不限');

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
    if (st.status === 'failed') failed.push({ code: it.code, at: st.finishedAt || st.submittedAt || null, batchJobId: st.batchJobId || null });
  }
  return { failed, busy };
}

// 整段 stage failed：只喺「該段全部鏡在該 stage 都未 done」先算可重投；
// 若同段已有鏡 done（例如偷電自訂子鏡 watcher 失敗時把 segmentStages 標 failed），唔可以 --auto 覆寫。
function failedSegments(queue, stage) {
  const items = Array.isArray(queue.items) ? queue.items : [];
  const segs = queue.segmentStages && typeof queue.segmentStages === 'object' ? queue.segmentStages : {};
  const failed = [];
  const skipped = [];
  let busy = false;
  for (const [segId, ss] of Object.entries(segs)) {
    const c = ss && ss[stage];
    if (!c) continue;
    const st = String(c.status || '');
    if (HIDDEN.includes(st)) { busy = true; continue; }
    if (st !== 'failed') continue;
    const segItems = items.filter((it) => it.segmentId === segId);
    if (!segItems.length) continue;
    if (segItems.some((it) => it.stages?.[stage]?.status === 'done')) { skipped.push(segId); continue; }
    failed.push({ segId, at: c.finishedAt || c.submittedAt || null });
  }
  return { failed, skipped, busy };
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

// 階段閘預檢（同 shotQueue 一致）：避免明知被 approval 閘擋都每 5 分鐘重投一次
function stageGateReason(branch, queue, stage) {
  if (stage === 'first') return whiteboxGateReason(branch, 'first');
  const prev = stage === 'second' ? 'first' : 'second';
  if (!queue.approvals || !queue.approvals[prev]) return `${STAGE_LABEL[prev]}尚未取得用戶確認（approval 未設），shotQueue 會擋 → 唔重投`;
  return null;
}

function itemPrevStageReady(branch, queue, code, stage) {
  if (stage === 'first') return true;
  const prev = stage === 'second' ? 'first' : 'second';
  const it = (Array.isArray(queue.items) ? queue.items : []).find((x) => x.code === code);
  const pst = it?.stages?.[prev];
  if (!pst || pst.status !== 'done' || !pst.file || !fs.existsSync(pst.file)) return false;
  return shotAuditPassed(branch, code, prev);
}

function allItemsStagePassed(branch, queue, stage) {
  const items = Array.isArray(queue.items) ? queue.items : [];
  if (!items.length) return false;
  return items.every((it) => {
    const st = it.stages?.[stage];
    if (!st || st.status !== 'done' || !st.file || !fs.existsSync(st.file)) return false;
    return shotAuditPassed(branch, it.code, stage);
  });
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

function submit(branch, stage, argsList, tag) {
  const id = `${stage}-${Date.now().toString(36)}`;
  const bgDir = path.join(branch, 'T-007', 'bg');
  fs.mkdirSync(bgDir, { recursive: true });
  const logFile = path.join(bgDir, `auto-retry-${tag}-${id}.log`);
  const cmdFile = path.join(bgDir, `auto-retry-${tag}-${id}.cmd`);
  const body = [
    '@echo off',
    'cd /d ' + ROOT,
    'set PATH=' + path.join(ROOT, 'bin', 'ffmpeg') + ';%PATH%',
    `node "${SHOTQUEUE}" --folder "${branch}" --stage ${stage} ${argsList.join(' ')} >> "${logFile}" 2>&1`,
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
      const segInfo = failedSegments(queue, stage);
      if (segInfo.skipped.length) log(`· ${branch}／${STAGE_LABEL[stage]}：段 ${segInfo.skipped.join('、')} 標 failed 但同段已有鏡 done（自訂子鏡／人工流程）→ 唔自動覆寫`);
      if (busy || segInfo.busy) continue;
      if (!failed.length && !segInfo.failed.length) continue;
      const procs = activeProcesses(branch);
      if (procs.length) { log(`· ${branch}／${STAGE_LABEL[stage]}：有 ${failed.length + segInfo.failed.length} 項 failed，但仍有生成進程（${procs.map((p) => p.pid).join(',')}）→ 等`); continue; }

      // ── ① 逐鏡 stage failed → shotQueue --stage <stage> --code ... --force ──
      if (failed.length) {
        const retryable = [];
        const blocked = [];
        for (const f of failed) {
          if (itemPrevStageReady(branch, queue, f.code, stage)) retryable.push(f);
          else blocked.push(f);
        }
        if (blocked.length) log(`· ${branch}／${STAGE_LABEL[stage]}：${blocked.map((f) => f.code).join(',')} 上一階段未完成／未 PASS，唔重投（交原對話處理）`);
        if (retryable.length) {
          const newest = newestFailureAt(retryable);
          const ageSec = newest ? Math.round((Date.now() - newest) / 1000) : Infinity;
          if (ageSec < QUIET_SEC) {
            log(`· ${branch}／${STAGE_LABEL[stage]}：${retryable.length} 鏡 failed，${ageSec}s 前剛失敗 → 等（門檻 ${QUIET_SEC}s）`);
          } else {
            const gate = stageGateReason(branch, queue, stage === 'first' ? 'first' : 'first');
            // 二采／超分逐鏡重抽要 approvalGate 上一階段（shotQueue 明確檢查）；第一階段靠 whiteboxGateReason
            const prevGate = stage === 'first' ? gate : stageGateReason(branch, queue, stage);
            if (prevGate) {
              log(`· ${branch}／${STAGE_LABEL[stage]}：${prevGate} → 唔重投`);
            } else {
              const codes = retryable.map((f) => f.code).sort();
              const sig = `${stage}:${codes.join(',')}`;
              const rec = ((state.branches[branch] = state.branches[branch] || {}).attempts = state.branches[branch].attempts || {})[sig] || { n: 0, lastAt: null };
              if (MAX_ATTEMPTS > 0 && rec.n >= MAX_ATTEMPTS) {
                log(`✗ ${branch}／${STAGE_LABEL[stage]}：${codes.join(',')} 已重投 ${rec.n} 次仍 failed（上限 ${MAX_ATTEMPTS} 次）→ 停手，交原對話判斷`);
              } else {
                // 防重複三查：① 現時狀態已轉 done ② 成片檔已比失敗時間新 ③ TELA 隊列已有同鏡 job
                const dupReason = checkDuplicate(branch, stage, retryable, queue);
                if (dupReason) {
                  log(`· ${branch}／${STAGE_LABEL[stage]}：${codes.join(',')} ${dupReason} → 不重投（防重複）`);
                } else {
                  let hits = [];
                  if (activeHeads) {
                    for (const f of retryable) {
                      const it = queue.items.find((x) => x.code === f.code);
                      const pf = it && it.promptFile;
                      if (pf && fs.existsSync(pf)) {
                        const h = head120(fs.readFileSync(pf, 'utf8'));
                        if (activeHeads.includes(h)) hits.push(f.code);
                      }
                    }
                  }
                  if (hits.length) {
                    log(`· ${branch}／${STAGE_LABEL[stage]}：${hits.join(',')} 已在 TELA 隊列有同鏡 job → 不重投（防重複）`);
                  } else if (DRY) {
                    log(`[dry-run] 會重投 ${branch}／${STAGE_LABEL[stage]}：${codes.join(',')}（第 ${rec.n + 1} 次／${limitLabel()}）`);
                  } else {
                    try {
                      const { cmdFile, logFile } = submit(branch, stage, ['--code', codes.join(','), '--force'], codes.join('-'));
                      rec.n += 1; rec.lastAt = new Date().toISOString(); rec.cmdFile = cmdFile; rec.logFile = logFile;
                      state.branches[branch].attempts[sig] = rec;
                      writeJsonAtomic(STATE_FILE, state);
                      acted += 1;
                      log(`→ 重投 ${branch}／${STAGE_LABEL[stage]}：${codes.join(',')}（第 ${rec.n} 次／${limitLabel()}）｜${path.basename(cmdFile)}`);
                    } catch (e) {
                      log(`！重投失敗 ${branch}／${STAGE_LABEL[stage]}：${e.message}`);
                    }
                  }
                }
              }
            }
          }
        }
      }

      // ── ② 整段 stage failed → shotQueue --stage <stage> --auto --segment <seg> ──
      for (const seg of segInfo.failed) {
        const gate = stageGateReason(branch, queue, stage);
        if (gate) { log(`· ${branch}／${STAGE_LABEL[stage]}：段 ${seg.segId} failed，${gate} → 唔重投`); continue; }
        if (stage !== 'first') {
          const prev = stage === 'second' ? 'first' : 'second';
          if (!allItemsStagePassed(branch, queue, prev)) {
            log(`· ${branch}／${STAGE_LABEL[stage]}：段 ${seg.segId} failed，${STAGE_LABEL[prev]}未全數完成／PASS → 唔重投（交原對話處理）`);
            continue;
          }
        }
        const sig = `seg:${stage}:${seg.segId}`;
        const rec = ((state.branches[branch] = state.branches[branch] || {}).attempts = state.branches[branch].attempts || {})[sig] || { n: 0, lastAt: null };
        if (MAX_ATTEMPTS > 0 && rec.n >= MAX_ATTEMPTS) {
          log(`✗ ${branch}／${STAGE_LABEL[stage]}：段 ${seg.segId} 已重投 ${rec.n} 次仍 failed（上限 ${MAX_ATTEMPTS} 次）→ 停手，交原對話判斷`);
          continue;
        }
        if (rec.lastAt && (Date.now() - Date.parse(rec.lastAt)) < QUIET_SEC * 1000) {
          log(`· ${branch}／${STAGE_LABEL[stage]}：段 ${seg.segId} 啱啱重投過（${rec.lastAt}）→ 等冷卻`);
          continue;
        }
        if (DRY) {
          log(`[dry-run] 會重投 ${branch}／${STAGE_LABEL[stage]}：段 ${seg.segId}（整段 --auto；第 ${rec.n + 1} 次／${limitLabel()}）`);
          continue;
        }
        try {
          const { cmdFile, logFile } = submit(branch, stage, ['--auto', '--segment', seg.segId], `seg-${seg.segId}`);
          rec.n += 1; rec.lastAt = new Date().toISOString(); rec.cmdFile = cmdFile; rec.logFile = logFile;
          state.branches[branch].attempts[sig] = rec;
          writeJsonAtomic(STATE_FILE, state);
          acted += 1;
          log(`→ 重投 ${branch}／${STAGE_LABEL[stage]}：段 ${seg.segId}（整段 --auto；第 ${rec.n} 次／${limitLabel()}）｜${path.basename(cmdFile)}`);
        } catch (e) {
          log(`！重投失敗 ${branch}／${STAGE_LABEL[stage]}：段 ${seg.segId} ${e.message}`);
        }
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
  console.log('用法：scan [--dry-run] [--quiet 300] [--max-attempts 0] | status | reset [--branch <path>]');
  process.exit(1);
}
