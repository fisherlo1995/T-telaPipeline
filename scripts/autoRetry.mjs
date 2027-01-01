#!/usr/bin/env node
/**
 * autoRetry.mjs — 失敗任務自動重投（預設不限次數，冷卻 5 分鐘；由計劃任務 TELA-AutoRetry 每 5 分鐘拉起）
 *
 * 背景：TELA serve 載入模型崩潰（exit 4294967295 / ReadFile NO_BUFFERING win32 433）、
 * 命令列超限（win32 error 206）、jobs.json 持久化 EPERM（Could not persist job history）等
 * 會令 job terminal failed；如果冇人重投就永久卡死，成條流水線停擺。
 *
 * 本腳本掃所有分支 shotQueue.json 同 T-007\plans\retake_*.json，把「failed 且分支無生成進程」的任務自動重新提交（隱藏啟動）：
 *   ⓪ 失敗合併任務（plan ↔ TELA failed job，逐鏡 shotQueue 睇唔到整批失敗）→ shotQueue --stage <stage> --code <全部鏡> --force --scene <action|balanced>
 *      同一任務最多自動重投 --max-attempts 次；停手規則同 ① 一樣（必須向原對話發純「继续」）
 *   ① 逐鏡 stage failed（一采／二采／超分）→ shotQueue --stage <stage> --code <codes> --force
 *   ② 整段 segmentStages[seg][stage] failed，而且該段全部鏡在該 stage 都未 done
 *      → shotQueue --stage <stage> --auto --segment <seg>
 *      （段標 failed 但同段已有鏡 done＝自訂子鏡重投或人工流程失敗，唔自動覆寫）
 * 2027-01-01 用戶定案：「失敗的任務要自動重新提交」→ 每次失敗最多自動重投 2 次（--max-attempts 2；0＝不限）。
 * 重投 2 次仍 failed → 停手，並且必須喺該分支原對話（T-007\continueWatch.json 嘅 conversationId）發一次純「继续」，
 * 交由原對話接手（改上游／判斷）；同一個失敗 job 唔會重複發，若原對話手動重投後再失敗（jobId 變咗）會重新計次再試。
 * 保留冷卻（quiet，預設 300 秒）＋防重複三查（狀態／成片 mtime／TELA 隊列提示詞）＋階段閘預檢，
 * 避免同一失敗未消化就重複投，或明知被閘擋都無限重投。
 *
 * 用法：
 *   node skills\T-telaPipeline\scripts\autoRetry.mjs scan [--dry-run] [--quiet 300] [--max-attempts 2]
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
const MAX_ATTEMPTS = Math.max(0, Number(flag('max-attempts', 2)) || 0); // 預設 2 次；0 = 不限次數
const TASK_MAX_AGE_HOURS = Math.max(1, Number(flag('task-max-age-hours', 12)) || 12); // 任務級只追近 N 小時內失敗嘅合併任務（唔翻舊帳）
const limitLabel = () => (MAX_ATTEMPTS > 0 ? `${MAX_ATTEMPTS}` : '不限');
const CLI_ENTRY_CANDIDATES = [
  process.env.DOUBAO_CLI_ENTRY,
  path.join(path.dirname(process.execPath), 'node_modules', '@bytedance', 'doubao-cli', 'scripts', 'run.cjs'),
  'C:\\Users\\USER\\AppData\\Local\\Doubao\\User Data\\sandbox_runtime\\bases\\443d029cf52a32ab98529bf54f395ce1\\node\\node_modules\\@bytedance\\doubao-cli\\scripts\\run.cjs',
].filter(Boolean);
function cliEntry() {
  const p = CLI_ENTRY_CANDIDATES.find((x) => { try { return fs.existsSync(x); } catch { return false; } });
  if (!p) throw new Error('找不到豆包 CLI 入口（@bytedance/doubao-cli/scripts/run.cjs）');
  return p;
}
// 原對話而家有冇 --resume 進程跑緊（同 continueWatch.liveResumeProc 同一支查詢）；有就唔好硬插「继续」打斷佢，下輪再發。
function liveResumeProc(convId) {
  if (!convId) return null;
  try {
    const ps = `Get-CimInstance Win32_Process -Filter "Name='node.exe' OR Name='doubao.exe'" | Where-Object { $_.CommandLine -match '--resume["\\s]+"?${String(convId).replace(/[^0-9]/g, '')}' } | Select-Object -First 1 ProcessId,CommandLine | ConvertTo-Json -Compress`;
    const out = execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', ps], { encoding: 'utf8', windowsHide: true, timeout: 30000 }).trim();
    return out || null;
  } catch { return null; }
}
// 向分支原對話發一次純「继续」（同 continueWatch 相同：VBS(UTF-16LE) 隱藏背景 → cmd → node run.cjs → doubao CLI --resume）
function sendContinueToConversation(branch, cfg) {
  const convId = String(cfg.conversationId || '').replace(/[^0-9]/g, '');
  if (!convId) return { ok: false, reason: 'conversationId 空白' };
  const busy = liveResumeProc(convId);
  if (busy) return { ok: false, busy: true, reason: `原對話仍有 --resume 進程（${busy.slice(0, 120)}）→ 等佢完再發「继续」` };
  const prompt = cfg.prompt || '继续';
  const cliArgs = ['--resume', convId, '-p', prompt, '--output-format', 'json'];
  const pm = cfg.permissionMode === undefined ? 'always_allow' : cfg.permissionMode;
  if (pm) cliArgs.push('--permission-mode', pm);
  if (cfg.workdir && fs.existsSync(cfg.workdir)) cliArgs.push('-C', cfg.workdir);
  const bgDir = path.join(branch, 'T-007', 'bg');
  fs.mkdirSync(bgDir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[^0-9A-Za-z]/g, '');
  const logFile = path.join(bgDir, `auto-retry-continue-${convId}-${stamp}.log`);
  // 2027-01-01 修：之前寫 .cmd（UTF-8）→ cmd.exe 用 OEM(GBK) 讀，中文 prompt 變「缁х画」乱码。
  // 改用 continueWatch 同款：VBS 用 UTF-16LE + BOM 寫，WScript.Shell.Run 傳 Unicode 命令列 → cmd /d /s /c → node。
  const vbsFile = path.join(STATE_DIR, `auto-retry-launch-${process.pid}-${Date.now()}.vbs`);
  const q = (s) => `"${String(s).replace(/"/g, '')}"`;
  const cmdline = [q(process.execPath), q(cliEntry()), ...cliArgs.map(q)].join(' ') + ` >> ${q(logFile)} 2>&1`;
  const wd = cfg.workdir && fs.existsSync(cfg.workdir) ? cfg.workdir : ROOT;
  try { fs.writeFileSync(logFile, `[autoRetry ${new Date().toISOString()}] SEND continue -> conv ${convId}\r\n`); } catch {}
  fs.mkdirSync(STATE_DIR, { recursive: true });
  const vbs = 'Set sh = CreateObject("WScript.Shell")\r\n'
    + `sh.CurrentDirectory = "${String(wd).replace(/"/g, '')}"\r\n`
    + 'sh.Run "' + (`cmd.exe /d /s /c "${cmdline}"`).replace(/"/g, '""') + '", 0, False\r\n';
  fs.writeFileSync(vbsFile, '\ufeff' + vbs, 'utf16le');
  execFileSync('wscript.exe', ['//B', '//Nologo', vbsFile], { windowsHide: true, timeout: 20000 });
  return { ok: true, cmdFile: vbsFile, logFile, convId, prompt };
}
// 停手（重投 N 次仍 failed）→ 必須在原對話發一次「继续」；同一失敗 job 只發一次，發送失敗／原對話忙就下輪再試。
function stopAndNotifyContinue(branch, rec, label, jobKey) {
  if (rec.stopNotifiedAt) return 'already';
  const cfg = readJson(path.join(branch, 'T-007', 'continueWatch.json'));
  if (!cfg || !cfg.conversationId) {
    log(`✗ ${label}：已重投 ${rec.n} 次仍 failed → 停手；但 T-007\\continueWatch.json 冇 conversationId → 發唔到「继续」`);
    return 'error';
  }
  if (DRY) {
    log(`[dry-run] ${label}：已重投 ${rec.n} 次仍 failed → 會停手並向原對話 ${cfg.conversationId} 發「${cfg.prompt || '继续'}」`);
    return 'dry';
  }
  try {
    const sent = sendContinueToConversation(branch, cfg);
    if (!sent.ok) {
      log(`· ${label}：已重投 ${rec.n} 次仍 failed → 停手；${sent.reason} → 下輪再試`);
      return sent.busy ? 'busy' : 'error';
    }
    rec.stoppedAt = rec.stoppedAt || new Date().toISOString();
    rec.stopNotifiedAt = new Date().toISOString();
    rec.stopJobKey = jobKey;
    rec.stopNotifyCmdFile = sent.cmdFile;
    rec.stopNotifyLogFile = sent.logFile;
    rec.stopConversationId = sent.convId;
    rec.stopPrompt = sent.prompt;
    log(`✗ ${label}：已重投 ${rec.n} 次仍 failed → 停手 → 已向原對話 ${sent.convId} 發「${sent.prompt}」（${path.basename(sent.cmdFile)}）`);
    return 'notified';
  } catch (e) {
    log(`！${label}：停手後發「继续」失敗：${e.message} → 下輪再試`);
    return 'error';
  }
}

function log(msg) {
  const line = `[${new Date().toISOString()}] ${msg}`;
  try { fs.mkdirSync(STATE_DIR, { recursive: true }); fs.appendFileSync(LOG_FILE, line + '\n'); } catch {}
  if (!argv.includes('--silent')) console.log(line);
}
function readJson(file) { try { return JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '')); } catch { return null; } }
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
    if (st.status === 'failed') failed.push({ code: it.code, at: st.finishedAt || st.submittedAt || null, jobId: st.jobId || st.batchJobId || null, batchJobId: st.batchJobId || null });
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
    failed.push({ segId, at: c.finishedAt || c.submittedAt || null, jobId: c.jobId || null });
  }
  return { failed, skipped, busy };
}

// 同一失敗 job 嘅指紋（jobId＋失敗時間）；用嚟分辨「同一單停手後原對話手動重投再失敗」＝新一輪
function failedJobKey(failed) {
  return failed.map((f) => `${f.code}@${f.jobId || f.batchJobId || ''}@${f.at || ''}`).sort().join('|');
}
function segmentJobKey(seg) {
  return `seg:${seg.segId}@${seg.jobId || ''}@${seg.at || ''}`;
}

// 失敗已過去（該簽名全部鏡已 done／段已完成）→ 清走舊記錄，下一輪再有新失敗由 0 計次
function cleanupDoneAttempts(branch, queue, stage, state) {
  const att = state.branches[branch]?.attempts;
  if (!att) return;
  let dirty = false;
  for (const sig of Object.keys(att)) {
    let done = false;
    if (sig.startsWith(`${stage}:`)) {
      const codes = sig.slice(stage.length + 1).split(',').filter(Boolean);
      done = codes.length > 0 && codes.every((c) => {
        const it = (Array.isArray(queue.items) ? queue.items : []).find((x) => x.code === c);
        return it?.stages?.[stage]?.status === 'done';
      });
    } else if (sig.startsWith(`seg:${stage}:`)) {
      const segId = sig.slice(`seg:${stage}:`.length);
      done = queue.segmentStages?.[segId]?.[stage]?.status === 'done';
    }
    if (done) { delete att[sig]; dirty = true; }
  }
  if (dirty && !DRY) writeJsonAtomic(STATE_FILE, state);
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

async function fetchAllJobs() {
  try {
    const res = await fetch('http://127.0.0.1:3002/api/jobs', { signal: AbortSignal.timeout(20000) });
    const data = await res.json();
    return Array.isArray(data.jobs) ? data.jobs : null;
  } catch { return null; }
}

function activeJobPromptHeads(jobs) {
  if (!Array.isArray(jobs)) return null;
  const heads = [];
  for (const j of jobs) {
    if (!['running', 'queued'].includes(j.status)) continue;
    if (Array.isArray(j.request?.shots) && j.request.shots.length) {
      for (const s of j.request.shots) heads.push(head120(s.prompt));
    } else if (j.request?.prompt) heads.push(head120(j.request.prompt));
  }
  return heads;
}

// ── 任務級失敗偵測：shotQueue 整批重投失敗時，可能把唔少鏡 rollback 返舊 done，
//    只睇 shotQueue.json 逐鏡 failed 會漏掉整批失敗（例：孫悟空 20 鏡文戲 EPERM 失敗，只重投了 4 鏡）。
//    用 T-007\plans\retake_<stage>_*.json（shotQueue 提交前寫）↔ TELA /api/jobs 嘅 failed job 對返。
function failedBatchTasks(branch, stage, jobs) {
  if (!Array.isArray(jobs) || !jobs.length) return [];
  const dir = path.join(branch, 'T-007', 'plans');
  if (!fs.existsSync(dir)) return [];
  const prefix = `retake_${stage}_`;
  const cutoff = Date.now() - TASK_MAX_AGE_HOURS * 3600 * 1000;
  const tasks = [];
  let files = [];
  try { files = fs.readdirSync(dir); } catch { return []; }
  for (const f of files) {
    if (!f.startsWith(prefix) || !f.endsWith('.json')) continue;
    const p = readJson(path.join(dir, f));
    if (!p || !Array.isArray(p.shots) || !p.shots.length) continue;
    const gen = Date.parse(p.generatedAt || '');
    if (!Number.isFinite(gen)) continue;
    const codes = [...new Set(p.shots.map((s) => s.code).filter(Boolean))];
    if (codes.length !== p.shots.length) continue;
    let best = null;
    let bestDelta = Infinity;
    for (const j of jobs) {
      if (j.status !== 'failed') continue;
      const js = j.request?.shots;
      if (!Array.isArray(js) || js.length !== p.shots.length) continue;
      const jc = Date.parse(j.createdAt || '');
      if (!Number.isFinite(jc)) continue;
      const delta = Math.abs(jc - gen);
      if (delta > 180000) continue;
      let ok = true;
      for (let i = 0; i < js.length; i += 1) {
        if (String(js[i].prompt || '').trim() !== String(p.shots[i].prompt || '').trim()
          || Number(js[i].frames) !== Number(p.shots[i].frames)) { ok = false; break; }
      }
      if (!ok) continue;
      if (delta < bestDelta) { best = j; bestDelta = delta; }
    }
    if (!best) continue;
    const at = best.finishedAt || best.createdAt || null;
    const atMs = Date.parse(at || '') || 0;
    if (atMs && atMs < cutoff) continue; // 太舊（歷史已處理）唔翻舊帳
    const scene = best.request?.knots ? 'action' : 'balanced';
    tasks.push({
      planFile: f, jobId: best.id, at, atMs, codes, scene,
      sig: `task:${stage}:${scene}:${codes.join(',')}`,
      firstPrompt: String(p.shots[0].prompt || ''),
    });
  }
  // 同一 job 去重
  const seen = new Set();
  const uniq = tasks.filter((t) => {
    const k = t.jobId + '|' + t.sig;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
  // 丟棄被更大同階段失敗任務包住嘅子集重投（例：20 鏡文戲失敗後，只重投 4 鏡嘅失敗 job）
  return uniq.filter((t) => !uniq.some((u) => u !== t && u.codes.length > t.codes.length
    && t.codes.every((c) => u.codes.includes(c)) && u.atMs <= t.atMs));
}

// 失敗任務之後全部鏡都已完成，而且檔案時間比失敗時間新 → 已解決（唔再當待處理失敗任務）
function taskSuperseded(queue, stage, codes, failMs) {
  if (!failMs) return false;
  const items = Array.isArray(queue.items) ? queue.items : [];
  return codes.every((c) => {
    const it = items.find((x) => x.code === c);
    const st = it?.stages?.[stage];
    if (!st || st.status !== 'done' || !st.file) return false;
    try { return fs.statSync(st.file).mtimeMs > failMs + 60000; } catch { return false; }
  });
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

// 階段閘預檢（2027-01-01 新流程，同 shotQueue 一致）：避免明知被閘擋都每 5 分鐘重投一次
//   first   → 白模審計
//   second  → Gate 1 一采已確認（approvals.first）＋一采全鏡完成並 T-008 PASS
//   upscale → 只要二采全鏡完成並 T-008 PASS（二采／超分＝自動關卡，唔使等用戶確認）
function stageGateReason(branch, queue, stage) {
  if (stage === 'first') return whiteboxGateReason(branch, 'first');
  if (stage === 'second') {
    if (!queue.approvals || !queue.approvals.first) return '一采尚未取得用戶確認（Gate 1 approvals.first 未設），shotQueue 會擋 → 唔重投';
    if (!allItemsStagePassed(branch, queue, 'first')) return '一采未全鏡完成／未全 PASS，二采唔重投 → 交原對話處理';
    return null;
  }
  if (stage === 'upscale') {
    if (!allItemsStagePassed(branch, queue, 'second')) return '二采未全鏡完成／未全 PASS，超分唔重投 → 交原對話處理';
    return null;
  }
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
    if (st.status === 'running' || st.pendingRetakeJobId) return `${f.code} 已有重抽進行中／待回寫（${String(st.pendingRetakeJobId || 'running').slice(0, 8)}）`;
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
  // 用戶 2027-01-01 定：有任務就即刻排隊，唔等階段空閒。二采／超分單鏡重抽用 --queue-only 一次過提交晒所有鏡入 TELA 隊列，交由 reconcileQueue 回寫；
  // 唔好逐鏡阻塞等生成完（會令後面嘅鏡呆等）。一采批量 job 維持原本 storyboard 合成流程。
  const queueOnly = (stage === 'second' || stage === 'upscale') && argsList.includes('--code');
  const finalArgs = queueOnly ? [...argsList, '--queue-only'] : argsList;
  const body = [
    '@echo off',
    'cd /d ' + ROOT,
    'set PATH=' + path.join(ROOT, 'bin', 'ffmpeg') + ';%PATH%',
    `node "${SHOTQUEUE}" --folder "${branch}" --stage ${stage} ${finalArgs.join(' ')} >> "${logFile}" 2>&1`,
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
  const allJobs = await fetchAllJobs();
  const activeHeads = activeJobPromptHeads(allJobs);
  let acted = 0;
  for (const branch of branches) {
    const queue = readJson(path.join(branch, 'T-007', 'shotQueue.json'));
    if (!queue) continue;
    const branchState = (state.branches[branch] = state.branches[branch] || {});
    branchState.attempts = branchState.attempts || {};
    branchState.handledFailedJobs = branchState.handledFailedJobs || {};
    const att = branchState.attempts;
    const handledJobs = branchState.handledFailedJobs;
    for (const stage of STAGES) {
      cleanupDoneAttempts(branch, queue, stage, state);

      // ── ⓪ 任務級失敗（plan ↔ failed job，補 shotQueue 逐鏡睇唔到嘅整批 rollback 失敗）──
      const allTasks = failedBatchTasks(branch, stage, allJobs)
        .filter((t) => !taskSuperseded(queue, stage, t.codes, t.atMs));
      // 已全部 done 而且 job 已處理 → 清走 task 記錄（原對話修好後唔再阻住逐鏡處理）
      for (const sig of Object.keys(att).filter((s) => s.startsWith(`task:${stage}:`))) {
        const codes = (sig.split(':')[3] || '').split(',').filter(Boolean);
        const hasPending = allTasks.some((t) => t.sig === sig && !handledJobs[t.jobId]);
        const allDone = codes.length > 0 && codes.every((c) => {
          const it = (Array.isArray(queue.items) ? queue.items : []).find((x) => x.code === c);
          return it?.stages?.[stage]?.status === 'done';
        });
        if (!hasPending && allDone) {
          delete att[sig];
          if (!DRY) writeJsonAtomic(STATE_FILE, state);
        }
      }
      const taskCovered = new Set();
      for (const sig of Object.keys(att)) {
        if (!sig.startsWith(`task:${stage}:`)) continue;
        for (const c of (sig.split(':')[3] || '').split(',')) if (c) taskCovered.add(c);
      }
      for (const t of allTasks) for (const c of t.codes) taskCovered.add(c);

      const { failed, busy } = failedCodes(queue, stage);
      const segInfo = failedSegments(queue, stage);
      if (segInfo.skipped.length) log(`· ${branch}／${STAGE_LABEL[stage]}：段 ${segInfo.skipped.join('、')} 標 failed 但同段已有鏡 done（自訂子鏡／人工流程）→ 唔自動覆寫`);
      if (busy || segInfo.busy) log(`· ${branch}／${STAGE_LABEL[stage]}：同階段已有 running／queued 任務，但失敗任務照排隊（靠 pendingRetakeJobId＋activeHeads 防重複）`);
      const pendingTasks = allTasks.filter((t) => !handledJobs[t.jobId]);
      if (!failed.length && !segInfo.failed.length && !pendingTasks.length) continue;
      const procs = activeProcesses(branch);
      if (procs.length) log(`· ${branch}／${STAGE_LABEL[stage]}：有生成進程（${procs.map((p) => p.pid).join(',')}），但失敗任務照樣提交排隊（唔等空閒；防重複靠 pendingRetakeJobId＋activeHeads）`);

      let taskActed = false;
      if (pendingTasks.length) {
        const groups = new Map();
        for (const t of pendingTasks) {
          const arr = groups.get(t.sig) || [];
          arr.push(t);
          groups.set(t.sig, arr);
        }
        for (const [sig, arr] of groups) {
          const scene = arr[0].scene;
          const codes = arr[0].codes;
          const sorted = [...arr].sort((a, b) => a.atMs - b.atMs);
          const latest = sorted[sorted.length - 1];
          const jobKey = `${latest.jobId}@${latest.at || ''}`;
          let rec = att[sig] || { n: 0, lastAt: null };
          // 原對話手動重投後再失敗（新 jobId／時間）＝新一輪失敗 → 清零再計
          if (rec.stopNotifiedAt && rec.stopJobKey !== jobKey) {
            rec = { n: 0, lastAt: null };
            att[sig] = rec;
            if (!DRY) writeJsonAtomic(STATE_FILE, state);
          }
          const markHandled = (action) => {
            for (const t of arr) handledJobs[t.jobId] = { sig, at: new Date().toISOString(), action };
          };
          const gate = stageGateReason(branch, queue, stage);
          if (gate) { log(`· ${branch}／${STAGE_LABEL[stage]}：失敗任務 ${codes.length} 鏡（${scene}）${gate} → 唔重投`); continue; }
          if (stage !== 'first') {
            const prev = stage === 'second' ? 'first' : 'second';
            if (!codes.every((c) => itemPrevStageReady(branch, queue, c, stage))) {
              log(`· ${branch}／${STAGE_LABEL[stage]}：失敗任務 ${codes.length} 鏡（${scene}）${STAGE_LABEL[prev]}未全數完成／未 PASS → 唔重投（交原對話處理）`);
              continue;
            }
          }
          if (MAX_ATTEMPTS > 0 && rec.n >= MAX_ATTEMPTS) {
            const res = stopAndNotifyContinue(branch, rec, `${branch}／${STAGE_LABEL[stage]} 失敗任務（${scene}，${codes.length} 鏡）：${codes.join(',')}`, jobKey);
            if (res === 'notified') {
              att[sig] = rec;
              markHandled('stopped-notified');
              writeJsonAtomic(STATE_FILE, state);
              acted += 1;
              taskActed = true;
            } else if (res === 'already') {
              att[sig] = rec;
              markHandled('stopped-notified');
              writeJsonAtomic(STATE_FILE, state);
              log(`· ${branch}／${STAGE_LABEL[stage]}：失敗任務 ${codes.length} 鏡（${scene}）已停手並已通知原對話（${rec.stopNotifiedAt}）→ 唔再重投`);
            }
            continue;
          }
          const ageSec = latest.atMs ? Math.round((Date.now() - latest.atMs) / 1000) : Infinity;
          if (ageSec < QUIET_SEC) {
            log(`· ${branch}／${STAGE_LABEL[stage]}：失敗任務 ${codes.length} 鏡（${scene}）${ageSec}s 前剛失敗 → 等（門檻 ${QUIET_SEC}s）`);
            continue;
          }
          if (activeHeads && activeHeads.includes(head120(latest.firstPrompt))) {
            log(`· ${branch}／${STAGE_LABEL[stage]}：失敗任務 ${codes.length} 鏡（${scene}）已在 TELA 隊列有同提示詞 job → 不重投（防重複）`);
            continue;
          }
          if (DRY) {
            log(`[dry-run] 會重投失敗任務 ${branch}／${STAGE_LABEL[stage]}（${scene}）：${codes.length} 鏡 ${codes.join(',')}（第 ${rec.n + 1} 次／${limitLabel()}）`);
            continue;
          }
          try {
            const { cmdFile, logFile } = submit(branch, stage, ['--code', codes.join(','), '--force', '--scene', scene], codes.join('-'));
            rec.n += 1; rec.lastAt = new Date().toISOString(); rec.cmdFile = cmdFile; rec.logFile = logFile;
            att[sig] = rec;
            markHandled('retried');
            writeJsonAtomic(STATE_FILE, state);
            acted += 1;
            taskActed = true;
            log(`→ 重投失敗任務 ${branch}／${STAGE_LABEL[stage]}（${scene}）：${codes.length} 鏡 ${codes.join(',')}（第 ${rec.n} 次／${limitLabel()}）｜${path.basename(cmdFile)}`);
          } catch (e) {
            log(`！重投失敗任務 ${branch}／${STAGE_LABEL[stage]}：${codes.join(',')} ${e.message}`);
          }
        }
      }
      if (taskActed) continue; // 等背景 shotQueue 更新狀態，唔好同場再逐鏡重投

      // ── ① 逐鏡 stage failed → shotQueue --stage <stage> --code ... --force ──
      const itemFailed = failed.filter((f) => !taskCovered.has(f.code));
      const coveredFailed = failed.filter((f) => taskCovered.has(f.code));
      if (coveredFailed.length) log(`· ${branch}／${STAGE_LABEL[stage]}：${coveredFailed.map((f) => f.code).join(',')} 屬失敗合併任務 → 交任務級處理，唔逐鏡重投`);
      if (itemFailed.length) {
        const retryable = [];
        const blocked = [];
        for (const f of itemFailed) {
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
            const stageGate = stageGateReason(branch, queue, stage);
            if (stageGate) {
              log(`· ${branch}／${STAGE_LABEL[stage]}：${stageGate} → 唔重投`);
            } else {
              // 2027-01-01 用戶定：同一項目、同一階段、同一文戲／武戲嘅失敗鏡要合成同一個任務。
              // 之前呢度雖然一次過傳 codes 俾 shotQueue，但 shotQueue 二采／超分舊版仍逐鏡 loop 建單鏡 job；
              // 現在 shotQueue 二采／超分已支援多鏡合併，呢度再按 scene 分隊（武戲 action／文戲 balanced），每隊一次 submit。
              const sceneOfFailed = (code) => {
                const it = queue.items.find((x) => x.code === code);
                const info = it?.stages?.[stage] || {};
                const ids = [info.jobId, info.batchJobId, info.pendingRetakeJobId, info.segmentJobId].filter(Boolean);
                for (const id of ids) {
                  const j = (allJobs || []).find((x) => String(x.id) === String(id));
                  if (!j) continue;
                  const r = j.request || {};
                  if (r.knots || r.scene === 'action' || r.secondPass?.sampler === 'er_sde' || Number(r.secondPass?.denoise) === 0.75) return 'action';
                  return 'balanced';
                }
                return 'balanced';
              };
              const byScene = new Map();
              for (const f of retryable) {
                const sc = sceneOfFailed(f.code);
                if (!byScene.has(sc)) byScene.set(sc, []);
                byScene.get(sc).push(f);
              }
              for (const [scene, group] of byScene) {
                const codes = group.map((f) => f.code).sort();
                const sig = scene === 'action' ? `${stage}:action:${codes.join(',')}` : `${stage}:${codes.join(',')}`;
                let rec = att[sig] || { n: 0, lastAt: null };
                const curJobKey = failedJobKey(group);
                // 原對話手動重投後再失敗（jobId／時間變咗）＝新一輪失敗 → 重新計次，再畀 2 次自動重投
                if (rec.stopNotifiedAt && rec.stopJobKey && rec.stopJobKey !== curJobKey) {
                  rec = { n: 0, lastAt: null };
                  att[sig] = rec;
                  if (!DRY) writeJsonAtomic(STATE_FILE, state);
                }
                if (MAX_ATTEMPTS > 0 && rec.n >= MAX_ATTEMPTS) {
                  const res = stopAndNotifyContinue(branch, rec, `${branch}／${STAGE_LABEL[stage]}（${scene}）：${codes.join(',')}`, curJobKey);
                  if (res === 'notified') { att[sig] = rec; writeJsonAtomic(STATE_FILE, state); acted += 1; }
                  else if (res === 'already') log(`· ${branch}／${STAGE_LABEL[stage]}（${scene}）：${codes.join(',')} 已停手並已通知原對話（${rec.stopNotifiedAt}）→ 唔再重投`);
                } else {
                  // 防重複三查：① 現時狀態已轉 done ② 成片檔已比失敗時間新 ③ TELA 隊列已有同鏡 job
                  const dupReason = checkDuplicate(branch, stage, group, queue);
                  if (dupReason) {
                    log(`· ${branch}／${STAGE_LABEL[stage]}（${scene}）：${codes.join(',')} ${dupReason} → 不重投（防重複）`);
                  } else {
                    let hits = [];
                    if (activeHeads) {
                      for (const f of group) {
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
                      log(`[dry-run] 會重投 ${branch}／${STAGE_LABEL[stage]}（${scene}）：${codes.join(',')}（第 ${rec.n + 1} 次／${limitLabel()}）`);
                    } else {
                      try {
                        const { cmdFile, logFile } = submit(branch, stage, ['--code', codes.join(','), '--force', '--scene', scene], `${scene}-${codes.join('-')}`);
                        rec.n += 1; rec.lastAt = new Date().toISOString(); rec.cmdFile = cmdFile; rec.logFile = logFile;
                        state.branches[branch].attempts[sig] = rec;
                        writeJsonAtomic(STATE_FILE, state);
                        acted += 1;
                        log(`→ 重投 ${branch}／${STAGE_LABEL[stage]}（${scene}）：${codes.length} 鏡合成同一個任務 ${codes.join(',')}（第 ${rec.n} 次／${limitLabel()}）｜${path.basename(cmdFile)}`);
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
        const att = ((state.branches[branch] = state.branches[branch] || {}).attempts = state.branches[branch].attempts || {});
        let rec = att[sig] || { n: 0, lastAt: null };
        const curJobKey = segmentJobKey(seg);
        if (rec.stopNotifiedAt && rec.stopJobKey && rec.stopJobKey !== curJobKey) {
          rec = { n: 0, lastAt: null };
          att[sig] = rec;
          if (!DRY) writeJsonAtomic(STATE_FILE, state);
        }
        if (MAX_ATTEMPTS > 0 && rec.n >= MAX_ATTEMPTS) {
          const res = stopAndNotifyContinue(branch, rec, `${branch}／${STAGE_LABEL[stage]}：段 ${seg.segId}`, curJobKey);
          if (res === 'notified') { att[sig] = rec; writeJsonAtomic(STATE_FILE, state); acted += 1; }
          else if (res === 'already') log(`· ${branch}／${STAGE_LABEL[stage]}：段 ${seg.segId} 已停手並已通知原對話（${rec.stopNotifiedAt}）→ 唔再重投`);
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
  console.log('用法：scan [--dry-run] [--quiet 300] [--max-attempts 2] | status | reset [--branch <path>]');
  process.exit(1);
}
