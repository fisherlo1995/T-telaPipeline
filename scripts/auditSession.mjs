#!/usr/bin/env node
// auditSession.mjs — T-008 審計會話生命週期（2026-12-30 用戶定）
//
// 背景：舊做法由 autoFinish 用 `doubao -p ...` 起隱藏代理，但每審一輪就在用戶對話列表
// 留一條「执行T-00x自动审核任务」會話；而 `doubao` CLI 本身支援 delete / rename / --list，
// 所以改為：獨立新會話審計 → 結果落檔並機檢通過 → 即刪該會話 → 結果由原對話回報。
//
// 鐵律（用戶明確要求）：
//   1. 先落檔、後刪會話：findings 不落檔就刪，證據會一併消失。
//   2. 只刪標題以 `[TELA-AUDIT]` 開頭、且 taskId 在冊的會話；原對話與「進度」對話硬碼白名單。
//   3. 崩潰／逾時會話改名 `[STALE]` 保留（預設 24 小時）再清，便於追因。
//   4. 併發上限不設（用戶 2026-12-30 明示「並發上限不需要有」）。
//
// 用法：
//   node auditSession.mjs spawn  --branch "<分支>" --stage first --codes A1,A2 --task afxxxx [--conv <原對話>] [--dry-run]
//   node auditSession.mjs adopt  --task afxxxx --conv <審計會話ID> [--branch "<分支>"] [--stage first] [--codes A1]
//   node auditSession.mjs list   [--live]
//   node auditSession.mjs delete --task afxxxx | --branch "<分支>" [--stage first]
//   node auditSession.mjs stale  --task afxxxx | --branch "<分支>" [--stage first]
//   node auditSession.mjs notify --conv <原對話ID> --prompt "…" [--dry-run]
//   node auditSession.mjs prune  [--staleHours 24] [--dry-run]
// 輸出：state/auditSessions/sessions.json、state/auditSessions/auditSessions.log
import { existsSync, readFileSync, writeFileSync, mkdirSync, renameSync, statSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { join, resolve, dirname, basename } from 'node:path';
import { reapHungCli } from './cliWatchdog.mjs';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const HOME_CANDIDATES = [process.env.TELA_PIPELINE_HOME, 'D:\\Los-TELA-WebUI-Windows', resolve(here, '..', '..', '..')].filter(Boolean);
const TELA_HOME = HOME_CANDIDATES.find((p) => existsSync(join(p, 'skills'))) || resolve(here, '..', '..', '..');
const STATE_DIR = join(TELA_HOME, 'state', 'auditSessions');
const STATE_FILE = join(STATE_DIR, 'sessions.json');
const LOG_FILE = join(STATE_DIR, 'auditSessions.log');
const LAUNCH_VBS = join(here, 'launchHidden.vbs');
const REGISTRY_FILE = join(TELA_HOME, 'state', 'continueWatch', 'registry.json');

// 豆包 CLI 會話標題上限 20 字 → 前綴用短式 [T-AUDIT]
const PREFIX = '[T-AUDIT]';
const STALE_PREFIX = '[STALE]';
const TITLE_MAX = 20;
// 舊路徑起的會話標題含「审核任务／審計」；只對已在冊（sessions.json）的會話放行
const LEGACY_TITLE_RE = /审核任务|審計|审计/;
// 原項目對話 + 「進度」對話：永不刪
const PROTECTED = new Set([
  '38461683274433538', // 外星人 60s v2
  '38461943495955202', // g15 草船借箭
  '38461462417512450', // 漁兵衛 醫生救食物
  '38461714732244994', // 爆炸
  '38461886197001218', // 進度
]);

const CLI_CANDIDATES = [
  process.env.DOUBAO_CLI_ENTRY,
  join(dirname(process.execPath), 'node_modules', '@bytedance', 'doubao-cli', 'scripts', 'run.cjs'),
  'C:\\Users\\USER\\AppData\\Local\\Doubao\\User Data\\sandbox_runtime\\bases\\443d029cf52a32ab98529bf54f395ce1\\node\\node_modules\\@bytedance\\doubao-cli\\scripts\\run.cjs',
].filter(Boolean);

const args = parseArgs(process.argv.slice(2));
const cmd = args._cmd || 'list';
const DRY = !!args['dry-run'];

function parseArgs(argv) {
  const out = { _: [] };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a.startsWith('--')) {
      const key = a.slice(2);
      const next = argv[i + 1];
      if (next && !next.startsWith('--')) { out[key] = next; i += 1; } else { out[key] = true; }
    } else if (!out._cmd) { out._cmd = a; } else { out._.push(a); }
  }
  return out;
}
function ensureDir(d) { if (!existsSync(d)) mkdirSync(d, { recursive: true }); }
function readJson(f) { try { return JSON.parse(readFileSync(f, 'utf8')); } catch { return null; } }
function writeJsonAtomic(f, v) {
  ensureDir(dirname(f));
  const tmp = `${f}.${process.pid}.${Date.now()}.tmp`;
  writeFileSync(tmp, JSON.stringify(v, null, 2), 'utf8');
  renameSync(tmp, f);
}
function log(line) {
  ensureDir(STATE_DIR);
  const s = `[${new Date().toISOString()}] ${line}`;
  try { writeFileSync(LOG_FILE, `${s}\r\n`, { encoding: 'utf8', flag: 'a' }); } catch {}
  console.log(s);
}
function sleep(ms) { try { Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms); } catch {} }
function norm(p) { return String(p || '').replace(/\//g, '\\').replace(/\\+$/, '').toLowerCase(); }
function cliEntry() { return CLI_CANDIDATES.find((x) => existsSync(x)) || null; }

function runCli(argv, timeoutMs = 120000) {
  const entry = cliEntry();
  if (!entry) throw new Error('找不到 doubao CLI 入口（@bytedance/doubao-cli/scripts/run.cjs）');
  const r = spawnSync(process.execPath, [entry, ...argv], {
    cwd: TELA_HOME, encoding: 'utf8', windowsHide: true, timeout: timeoutMs, maxBuffer: 64 * 1024 * 1024,
  });
  const out = `${r.stdout || ''}\n${r.stderr || ''}`;
  return { code: r.status, out };
}
function parseResult(out) {
  const lines = out.split(/\r?\n/).filter((l) => l.trim().startsWith('{'));
  for (let i = lines.length - 1; i >= 0; i -= 1) {
    try {
      const j = JSON.parse(lines[i]);
      if (j && (j.type === 'result' || j.result)) return j.result !== undefined ? j.result : j;
    } catch {}
  }
  return null;
}
function listSessions(limit = 30) {
  const r = runCli(['--list', '--limit', String(limit), '--output-format', 'json']);
  const res = parseResult(r.out);
  return Array.isArray(res?.sessions) ? res.sessions : [];
}

function loadState() { const s = readJson(STATE_FILE) || {}; s.tasks = s.tasks || {}; return s; }
function saveState(s) { writeJsonAtomic(STATE_FILE, s); }
function baseName(branch) { return basename(normBranchPath(branch)) || String(branch); }
function shortName(branch) {
  const b = baseName(branch).replace(/[^A-Za-z0-9]/g, '');
  if (/g15/i.test(b)) return 'g15';
  if (/alien/i.test(b)) return 'alien';
  if (/^douyin/i.test(b) && /7720481/.test(b)) return 'boom';
  if (/^douyin/i.test(b)) return 'fish';
  return b.slice(0, 5) || 'br';
}
function stageShort(s) { return s === 'second' ? '2' : s === 'upscale' ? 'up' : 'f'; }
function makeTitle(branch, stage, codes) {
  const head = `${PREFIX} ${shortName(branch)} ${stageShort(stage)}`;
  const room = TITLE_MAX - head.length - 1;
  // 2026-12-30 修：多鏡時唔再逐個鏡號塞（20 字上限會截到只剩一個鏡號，令人以為只審一鏡，
  // 例「[T-AUDIT] alien f A6」實際係 5 鏡）。多鏡一律寫 xN。
  if (codes && codes.length > 1) return `${head} x${codes.length}`.slice(0, TITLE_MAX).trim();
  let tail = '';
  for (const c of (codes || [])) {
    const t = tail ? `${tail},${c}` : String(c);
    if (t.length > room) break; // 寧願少列鏡號，也不要切出半個代號（如 "A4,"）
    tail = t;
  }
  if (!tail && codes && codes.length) tail = String(codes[0]).slice(0, Math.max(0, room));
  return `${head} ${tail}`.slice(0, TITLE_MAX).trim();
}
function normBranchPath(b) { return String(b || '').replace(/\//g, '\\').replace(/\\+$/, ''); }
function convForBranch(branch) {
  const reg = readJson(REGISTRY_FILE) || {};
  const rec = reg[normBranchPath(branch)] || reg[String(branch)];
  return rec?.conversationId ? String(rec.conversationId) : null;
}

// ── spawn ────────────────────────────────────────────────────────────────
function cmdSpawn() {
  const branch = resolve(String(args.branch || ''));
  const stage = String(args.stage || 'first');
  const codes = String(args.codes || '').split(',').map((x) => x.trim()).filter(Boolean);
  const task = String(args.task || `af${Date.now().toString(36)}`);
  const conv = args.conv ? String(args.conv) : convForBranch(branch);
  if (!existsSync(branch)) { console.error(`分支不存在：${branch}`); process.exit(2); }
  if (!codes.length) { console.error('缺少 --codes'); process.exit(2); }
  const taskFile = args['task-file'] ? resolve(String(args['task-file'])) : join(branch, 'T-007', 'autoAuditTask.md');
  if (!existsSync(taskFile)) { console.error(`缺少任務書：${taskFile}（由 autoFinish 產生）`); process.exit(2); }
  const bgDir = join(branch, 'T-007', 'bg');
  ensureDir(bgDir);
  const bgCmd = join(bgDir, `auto-audit-${stage}-${task}.cmd`);
  const branchLogPath = join(branch, 'T-007', 'autoAudit.log');
  const entry = cliEntry();
  if (!entry) { console.error('找不到豆包 CLI 入口'); process.exit(2); }
  // 2026-12-31 修（用戶「唔好再發生」）：尾句加「收尾合約」——每鏡 findings 寫完就出 3 行摘要即結束，
  // 唔好再開工具／等輸入。之前好多會話寫完 findings 仍在輸出／等，turn 一直 in_progress → 刪唔到、變 [STALE]。
  const prompt = `Read and follow the task file "${taskFile}" exactly (T-008 shot audit). Full auto, no questions. `
    + 'As soon as every shot\'s auditFindings.json is written, print a 3-line summary (per shot verdict) and END this turn immediately'
    + ' — do not start any further tool calls, do not wait for input, do not ask anything.';
  const cmdText = [
    '@echo off',
    'chcp 65001 >nul',
    `cd /d "${TELA_HOME}"`,
    `echo [auto-audit ${stage} ${codes.join(',')} ${task}] start %DATE% %TIME% >> "${branchLogPath}"`,
    `"${process.execPath}" "${entry}" -p "${prompt.replace(/"/g, '')}" --output-format json --permission-mode always_allow -C "${TELA_HOME}" >> "${branchLogPath}" 2>&1`,
    `echo [auto-audit ${stage} ${codes.join(',')} ${task}] exit=%ERRORLEVEL% %DATE% %TIME% >> "${branchLogPath}"`,
    '',
  ].join('\r\n');
  writeFileSync(bgCmd, cmdText, 'utf8');

  const before = new Set(listSessions(30).map((s) => String(s.session_id)));
  if (DRY) { console.log(`AUDIT_SPAWNED ${JSON.stringify({ task, dryRun: true, bgCmd })}`); return; }
  const r = spawnSync('wscript.exe', ['//B', '//Nologo', LAUNCH_VBS, bgCmd], { windowsHide: true, encoding: 'utf8' });
  if (r.error) { console.error(`起審計會話失敗：${r.error.message}`); process.exit(1); }
  // 抓新會話 ID：cwd 必須是本機 TELA_HOME，且不在 spawn 前快照內。
  // 2026-12-31 修（用戶「修正」）：原本只等 40 秒（20×2s），但實測 CLI 起機要 sandbox 預熱 ~10s
  // ＋ im_stream sync，30 鏡幾乎同時排隊起，好多會話 40 秒後才入列表 → sid=null → 狀態檔冇 auditConv
  // → 會話永遠追蹤唔到、永不被刪（就成了「審片員對話冇被刪」的孤兒）。改為等 180 秒，
  // 而且只認「未改名」的新會話（已改名的係上一輪未綁定成功的舊會話，搶錯就會兩條都亂）。
  let session = null;
  for (let i = 0; i < 90; i += 1) {
    sleep(2000);
    const fresh = listSessions(60).filter((s) => !before.has(String(s.session_id))
      && (!s.cwd || norm(s.cwd) === norm(TELA_HOME)));
    const unrenamed = fresh.filter((s) => {
      const t = String(s.title || '');
      return !t.startsWith(PREFIX) && !t.startsWith(STALE_PREFIX);
    });
    const pool = unrenamed.length ? unrenamed : [];
    if (pool.length) { session = pool.sort((a, b) => String(b.updated_at).localeCompare(String(a.updated_at)))[0]; break; }
  }
  const sid = session ? String(session.session_id) : null;
  const title = makeTitle(branch, stage, codes);
  if (sid) {
    const rr = runCli(['rename', sid, title], 60000);
    if (rr.code !== 0) log(`⚠ rename 失敗（${sid}）：${rr.out.split(/\r?\n/).slice(-1)[0]}`);
  }
  const st = loadState();
  st.tasks[task] = {
    taskId: task, branch, stage, codes, originConv: conv || null,
    auditConv: sid, title, spawnedAt: new Date().toISOString(),
    // 2026-12-31 修（用戶追問「漁兵衛二采完成後為何卡住」）：實測 doubao CLI 係單實例——
    // 前一個審計 turn 未結束時，spawn 只會回「未抓到」會話（A2／A5／A6 全部咁），
    // 但仍寫成 status='running'，於是 10 分鐘內佔住硬閘、之後又被當孤兒，狀態全亂。
    // 抓唔到會話就記 unbound，唔佔硬閘，reap 亦可即時清。
    status: sid ? 'running' : 'unbound', attempts: 1, bgCmd, deletedAt: null, result: null,
    unboundWhy: sid ? null : 'spawn 後 3 分鐘內抓唔到審計會話（多為 CLI 單實例忙／前一 turn 未收手）',
  };
  saveState(st);
  log(`spawn task=${task} branch=${baseName(branch)} stage=${stage} codes=${codes.join(',')} auditConv=${sid || '未抓到'} originConv=${conv || '-'}`);
  console.log(`AUDIT_SPAWNED ${JSON.stringify({ task, auditConv: sid, title })}`);
}

// ── adopt（收編舊路徑起的會話）────────────────────────────────────────────
function cmdAdopt() {
  const task = String(args.task || '');
  const sid = String(args.conv || '');
  if (!task || !sid) { console.error('用法：adopt --task <id> --conv <會話ID>'); process.exit(2); }
  const branch = args.branch ? resolve(String(args.branch)) : null;
  const st = loadState();
  st.tasks[task] = {
    taskId: task, branch, stage: String(args.stage || 'first'),
    codes: String(args.codes || '').split(',').filter(Boolean),
    originConv: args.conv_origin ? String(args.conv_origin) : (branch ? convForBranch(branch) : null),
    auditConv: sid, title: String(args.title || makeTitle(branch || 'br', String(args.stage || 'first'), String(args.codes || '').split(',').filter(Boolean))),
    spawnedAt: new Date().toISOString(), status: 'running', attempts: 1, bgCmd: null, deletedAt: null, result: null,
  };
  saveState(st);
  log(`adopt task=${task} auditConv=${sid}`);
}

// ── delete ───────────────────────────────────────────────────────────────
// 2026-12-30 三次修正（用戶追問「孤兒任務為何沒有正確完成後刪除」）：
//   審計 findings 已經落檔，但起會話的那個 CLI 進程冇收手（卡住／等輸入／殘留 exec 任務），
//   `doubao delete` 就會一直回 busy → 會話永久留在列表。修法：busy 時先「殺掉屬於這條會話的
//   CLI 進程」再重試 delete；仍然 busy 才標 [STALE]。
//   匹配方式（spawn 由 wscript→cmd 起，抓唔到 pid，故用時間窗＋命令列）：
//     node.exe 且命令列含 doubao CLI 入口，且 CreationDate 落在 spawnedAt 前後 10 分鐘內，
//     且命令列不含 --resume（回原對話的通知不是審計會話）、不含任何白名單原對話 ID。
function killCliForRec(rec) {
  if (DRY) return 0;
  const spawnMs = Date.parse(rec.spawnedAt || '') || 0;
  const lo = spawnMs - 90 * 1000;
  const hi = spawnMs + 10 * 60 * 1000;
  const ps = [
    "$out=@()",
    "Get-CimInstance Win32_Process -Filter \"Name='node.exe'\" | ForEach-Object {",
    "  $cl = [string]$_.CommandLine",
    "  if ($cl -notmatch 'run\\.cjs' -and $cl -notmatch 'doubao-cli') { return }",
    "  if ($cl -match '--resume') { return }",
    "  $protected = $false",
    ...Array.from(PROTECTED).map((id) => `  if ($cl -like '*${id}*') { $protected = $true }`),
    "  if ($protected) { return }",
    "  $t = ([datetime]$_.CreationDate).ToUniversalTime().ToFileTimeUtc()/10000 - 11644473600000",
    `  if ($t -lt ${Math.round(lo)} -or $t -gt ${Math.round(hi)}) { return }`,
    "  $out += $_.ProcessId",
    "}",
    "$out -join ','",
  ].join('\n');
  let ids = '';
  try {
    const r = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', ps], { windowsHide: true, encoding: 'utf8', timeout: 30000 });
    ids = String(r.stdout || '').trim();
  } catch { return 0; }
  if (!ids) return 0;
  let n = 0;
  for (const pid of ids.split(',').map((x) => x.trim()).filter(Boolean)) {
    try {
      spawnSync('taskkill.exe', ['/PID', pid, '/T', '/F'], { windowsHide: true, encoding: 'utf8', timeout: 20000 });
      log(`· ${rec.taskId}：已強制結束卡住的審計 CLI 進程 PID ${pid}`);
      n += 1;
    } catch {}
  }
  return n;
}
// 2026-12-31 用戶追問「FX4 唔係已經審計完成咩／邊個審計仲喺度做嘢」：
// 審計真係做完（findings 齊），但服務端 turn 卡喺 in_progress，`doubao delete` 永遠回 busy →
// 會話長期以 [STALE] 掛喺列表，睇落好似「仲喺度審」。修法：findings 齊就改標題 [DONE]、
// 狀態 done_orphan（唔再當 STALE 卡死），reap 每輪繼續重試刪，turn 一收即清走。
function findingsAllDone(rec) {
  const codes = Array.isArray(rec.codes) ? rec.codes : [];
  if (!codes.length || !rec.branch) return false;
  const stage = rec.stage === 'second' ? 'second' : rec.stage === 'upscale' ? 'upscale' : 'first';
  return codes.every((c) => {
    const dir = join(rec.branch, 'T-008', 'shots', stage === 'first' ? String(c) : `${c}_${stage}`);
    const f = join(dir, 'auditFindings.json');
    if (!existsSync(f)) return false;
    try {
      const data = JSON.parse(readFileSync(f, 'utf8'));
      return /PASS|FAIL/i.test(String(data?.verdict || ''));
    } catch { return false; }
  });
}
function deleteOne(st, rec, why) {
  const sid = String(rec.auditConv || '');
  if (!sid) { log(`· ${rec.taskId}：無 auditConv，跳過`); return false; }
  if (PROTECTED.has(sid)) { log(`✗ ${rec.taskId}：${sid} 在白名單，拒絕刪除`); return false; }
  const live = listSessions(30).find((s) => String(s.session_id) === sid);
  if (!live) { rec.status = 'deleted'; rec.deletedAt = rec.deletedAt || new Date().toISOString(); saveState(st); log(`· ${rec.taskId}：會話 ${sid} 已不存在`); return true; }
  const title = String(live.title || '');
  const isAuditTitle = title.startsWith(PREFIX) || title.startsWith(STALE_PREFIX);
  const isLegacyAudit = !!rec.auditConv && LEGACY_TITLE_RE.test(title);
  if (!isAuditTitle && !isLegacyAudit) {
    log(`✗ ${rec.taskId}：會話 ${sid} 標題「${title}」非審計會話，拒絕刪除（防誤刪原對話）`);
    return false;
  }
  if (DRY) { log(`（dry-run）會刪 ${sid}「${title}」（${why}）`); return true; }
  let r = runCli(['delete', sid, '--yes'], 60000);
  let outText = String(r.out || '');
  if (r.code !== 0 && /busy|任务运行|任務運行/.test(outText)) {
    // 殘留任務 → 只有「起咗超過 40 分鐘」才殺進程（未夠 40 分鐘的話，很可能係模型長思考中，
    // 殺咗就白做一次審計；先標 [STALE]，每輪 reap 重試，夠鐘才強殺）。
    const ageMin = (Date.now() - (Date.parse(rec.spawnedAt || '') || Date.now())) / 60000;
    if (ageMin >= Number(args.killAfter) || 40) {
      const killed = killCliForRec(rec);
      if (killed) {
        sleep(3000);
        r = runCli(['delete', sid, '--yes'], 60000);
        outText = String(r.out || '');
      }
    }
  }
  if (r.code !== 0) {
    const busy = /busy|任务运行|任務運行/.test(outText);
    if (busy) {
      // 審計其實已完成（findings 齊）→ 只係 turn 卡住刪唔到：改 [DONE] + done_orphan，
      // 唔好再掛 [STALE] 令人以為仲喺度審；reap 每輪重試，turn 一收就刪。
      if (findingsAllDone(rec)) {
        const doneTitle = `[DONE]${title.replace(PREFIX, '').replace(STALE_PREFIX, '').replace('[DONE]', '').trim()}`.slice(0, TITLE_MAX + 16).trim();
        if (!title.startsWith('[DONE]')) runCli(['rename', sid, doneTitle], 60000);
        rec.status = 'done_orphan';
        rec.staleAt = rec.staleAt || new Date().toISOString();
        rec.deletedWhy = 'findings 已齊但 turn 卡住刪唔到（done_orphan）';
        saveState(st);
        log(`· ${rec.taskId}：審計已完成（findings 齊），會話 ${sid} turn 仍卡住未收 → 已改 [DONE]，reap 續刪`);
        return false;
      }
      // 仍然 busy（進程殺唔到／不屬時間窗、又未有 findings）→ 標 [STALE]，每輪 reap 重試
      const staleTitle = `${STALE_PREFIX}${title.replace(PREFIX, '').trim()}`.slice(0, TITLE_MAX + STALE_PREFIX.length).trim();
      if (!title.startsWith(STALE_PREFIX)) runCli(['rename', sid, staleTitle], 60000);
      rec.status = 'stale';
      rec.staleAt = rec.staleAt || new Date().toISOString();
      saveState(st);
      log(`⚠ ${rec.taskId}：${sid} 仍有任務殘留（已試殺進程），已標 [STALE] 待 prune`);
      return false;
    }
    log(`✗ ${rec.taskId}：刪 ${sid} 失敗：${outText.trim().split(/\r?\n/).filter(Boolean).slice(-1)[0] || `exit ${r.code}`}`);
    return false;
  }
  rec.status = 'deleted';
  rec.deletedAt = new Date().toISOString();
  rec.deletedWhy = why;
  saveState(st);
  log(`✓ 已刪審計會話 ${sid}（task=${rec.taskId}，${why}）`);
  return true;
}
function cmdDelete() {
  const st = loadState();
  const task = args.task ? String(args.task) : null;
  const branch = args.branch ? normBranchPath(resolve(String(args.branch))) : null;
  const stage = args.stage ? String(args.stage) : null;
  const targets = Object.values(st.tasks).filter((r) => {
    if (task) return r.taskId === task;
    if (r.status === 'deleted') return false;
    if (branch && norm(r.branch) !== norm(branch)) return false;
    if (stage && r.stage !== stage) return false;
    return !!branch;
  });
  if (!targets.length) { log(`· 沒有符合條件的審計會話（task=${task || '-'} branch=${branch || '-'} stage=${stage || '-'}）`); return; }
  for (const rec of targets) deleteOne(st, rec, task ? 'task 完成' : `${STAGE_LABEL_SAFE(stage)} 完成`);
}
function STAGE_LABEL_SAFE(s) { return s === 'second' ? '二采' : s === 'upscale' ? '超分' : '一采'; }

// ── stale ────────────────────────────────────────────────────────────────
function cmdStale() {
  const st = loadState();
  const task = args.task ? String(args.task) : null;
  const branch = args.branch ? normBranchPath(resolve(String(args.branch))) : null;
  const stage = args.stage ? String(args.stage) : null;
  for (const rec of Object.values(st.tasks)) {
    if (rec.status === 'deleted') continue;
    if (task && rec.taskId !== task) continue;
    if (!task && (!branch || norm(rec.branch) !== norm(branch))) continue;
    if (stage && rec.stage !== stage) continue;
    const sid = String(rec.auditConv || '');
    if (!sid) continue;
    const live = listSessions(30).find((s) => String(s.session_id) === sid);
    if (!live) { rec.status = 'stale'; saveState(st); continue; }
    const title = String(live.title || '');
    if (title.startsWith(STALE_PREFIX)) { rec.status = 'stale'; saveState(st); continue; }
    const newTitle = `${STALE_PREFIX}${title.replace(PREFIX, '').trim()}`.slice(0, TITLE_MAX + STALE_PREFIX.length).trim();
    if (DRY) { log(`（dry-run）會改名 ${sid} → ${newTitle}`); continue; }
    const r = runCli(['rename', sid, newTitle], 60000);
    rec.status = 'stale';
    rec.staleAt = new Date().toISOString();
    saveState(st);
    log(r.code === 0 ? `⚠ 逾時會話已標 [STALE]：${sid}` : `✗ 標 [STALE] 失敗：${sid}`);
  }
}

// ── notify（回原對話）────────────────────────────────────────────────────
function cmdNotify() {
  const conv = String(args.conv || '');
  const prompt = String(args.prompt || '');
  if (!conv || !prompt) { console.error('用法：notify --conv <對話ID> --prompt "…"'); process.exit(2); }
  if (PROTECTED.has(conv) === false) log(`· 注意：${conv} 不在白名單（仍會發送）`);
  const entry = cliEntry();
  if (DRY) { log(`（dry-run）會回原對話 ${conv}：${prompt.slice(0, 80)}`); return; }
  const tmp = join(STATE_DIR, `notify-${Date.now()}.cmd`);
  const logPath = join(STATE_DIR, 'notify.log');
  const text = [
    '@echo off', 'chcp 65001 >nul', `cd /d "${TELA_HOME}"`,
    `echo [notify ${conv}] start %DATE% %TIME% >> "${logPath}"`,
    `"${process.execPath}" "${entry}" --resume ${conv} -p "${prompt.replace(/"/g, '')}" --output-format json --permission-mode always_allow -C "${TELA_HOME}" >> "${logPath}" 2>&1`,
    `echo [notify ${conv}] exit=%ERRORLEVEL% %DATE% %TIME% >> "${logPath}"`,
    '',
  ].join('\r\n');
  writeFileSync(tmp, text, 'utf8');
  const r = spawnSync('wscript.exe', ['//B', '//Nologo', LAUNCH_VBS, tmp], { windowsHide: true, encoding: 'utf8' });
  log(r.error ? `✗ 回報原對話失敗：${r.error.message}` : `→ 已回報原對話 ${conv}`);
}

// ── reap（審計已落檔即刪，唔靠母版合併做觸發）──────────────────────────────
// 2026-12-30 補：舊版只在「母版合併成功／全 PASS」時才關會話，令 FAIL 結論或
// 「已審完但等重抽」的會話長期留在列表。reap 逐條檢查在跑會話：
//   該會話負責的每個鏡都有「對得住當前這條片」的 auditFindings.json → 當作已落檔 → 刪（busy 則標 [STALE]）。
// 2026-12-30 二次修正（用戶追問「外星人審完幾分鐘為何仍未刪」）：
//   原本只認「findings 新過 spawn 時間」，但審計有時比 spawn 早十幾秒完成（adopt／重複 spawn），
//   變成永遠「落檔 0/1」而死鎖。改為：findings 新過 spawn **或者** 新過該鏡當前片段檔 → 都算落檔；
//   shotQueue 已記 audit.status=done 亦算。
//   [STALE] 會話不再等 24 小時 prune：每輪 reap 直接重試 delete，busy 一解除即刪。
const queueCache = new Map();
function queueItems(branch) {
  if (queueCache.has(branch)) return queueCache.get(branch);
  const j = readJson(join(branch, 'T-007', 'shotQueue.json'));
  const m = new Map();
  if (j && Array.isArray(j.items)) for (const it of j.items) m.set(String(it.code), it);
  queueCache.set(branch, m);
  return m;
}
function stageSnapshot(rec, code) {
  const it = queueItems(rec.branch).get(String(code));
  const st = it?.stages?.[rec.stage];
  let fileMs = 0;
  if (st?.file) { try { fileMs = statSync(st.file).mtimeMs; } catch {} }
  return { fileMs, auditStatus: String(st?.audit?.status || '') };
}
function cmdReap() {
  const st = loadState();
  // 卡死 CLI 看門狗：先殺「存活 >10 分鐘但 CPU <8 秒」的進程（一定係卡在等串流，唔係真在幹活），
  // 否則 `doubao delete` 永遠 busy、審計會話永遠留在列表（2026-12-30 用戶追問的孤兒任務）。
  if (!DRY) {
    try {
      const hung = reapHungCli({ minAgeMinutes: Number(args['hung-age']) || 40, maxCpuSeconds: Number(args['hung-cpu']) || 20 });
      for (const h of hung) log(`⚠ 卡死 CLI 已中止 PID ${h.pid}（${h.isResume ? `通知原對話 ${h.conv || '?'}` : '任務會話'}，存活 ${h.ageMin} 分，CPU ${h.cpuSec} 秒）`);
    } catch (e) { log(`⚠ 看門狗異常：${e.message}`); }
  }
  const live = listSessions(30);
  const byId = new Map(live.map((s) => [String(s.session_id), s]));
  const quietSec = Number(args.quiet) || 120;
  const stallMin = Number(args['stall-min']) || 20;   // 單鏡審計正常 <10 分鐘；20 分鐘零落檔＝卡住
  const maxAttempts = Number(args['max-attempts']) || 3;
  let acted = 0;
  for (const rec of Object.values(st.tasks)) {
    if (rec.status === 'deleted') continue;
    // [STALE]／done_orphan 每輪重試刪除：busy 一解除就收，不再等 24 小時 prune
    if (rec.status === 'stale' || rec.status === 'done_orphan') {
      if (!rec.auditConv) continue;
      if (Date.now() - Date.parse(rec.staleAt || rec.spawnedAt || '') < 60000) continue;
      if (DRY) { log(`（dry-run）重試刪 ${rec.status} ${rec.auditConv}（${rec.taskId}）`); continue; }
      if (deleteOne(st, rec, rec.status === 'done_orphan' ? '審計完成後清殼' : 'STALE 重試')) acted += 1;
      continue;
    }
    if (rec.status !== 'running') continue;
    const codes = Array.isArray(rec.codes) ? rec.codes : [];
    if (!codes.length || !rec.branch) continue;
    const spawnMs = Date.parse(rec.spawnedAt || '') || 0;
    let landed = 0, newest = 0;
    for (const c of codes) {
      // 2026-12-31 修（重大）：路徑一定要帶階段後綴。二采／超分的證據同 findings 係
    // T-008\shots\<code>_second（或 _upscale），一采才是 <code>。之前這裡寫死 <code>，
    // 於是二采審計會話一開就讀到「一采舊 findings」→ 當成已落檔 → 幾秒內被刪，
    // 二采永遠 0 落檔、永遠審唔完、母版永遠唔拼、原對話永遠收唔到「继续」。
    const dir = join(rec.branch, 'T-008', 'shots', rec.stage === 'first' ? String(c) : `${c}_${rec.stage}`);
    const f = join(dir, 'auditFindings.json');
      const snap = stageSnapshot(rec, c);
      try {
        if (existsSync(f)) {
          const m = statSync(f).mtimeMs;
          const freshVsSpawn = m > spawnMs;
          const freshVsClip = snap.fileMs > 0 && m >= snap.fileMs - 5000;
          // 2026-12-31 修：唔可以再靠 snap.auditStatus==='done' 放行——該欄位只代表 prepareAudit 已經
          // 出好證據（T-008 shots 目錄齊），唔代表審計真係做過。之前就係靠佢，令會話一開即被當完成刪走。
          if (freshVsSpawn || freshVsClip) { landed += 1; newest = Math.max(newest, m); }
        }
      } catch {}
    }
    const liveRec0 = byId.get(String(rec.auditConv || ''));
    const sinceTouch0 = liveRec0 ? (Date.now() - Date.parse(liveRec0.updated_at || '')) / 1000 : 9999;
    const ageMin = spawnMs ? (Date.now() - spawnMs) / 60000 : 0;
    // 卡死／逾時會話（B 方案，2026-12-30）：單鏡審計 20 分鐘都零落檔 → 判卡住，殺進程＋刪會話，
    // 標 failed 等 autoFinish 重開（一鏡一會話，重開代價細）；同一鏡最多重試 3 次，之後標 gaveup 停手並留 log。
    if (landed < codes.length && ageMin >= stallMin) {
      log(`⚠ ${rec.taskId}：開咗 ${Math.round(ageMin)} 分鐘仍落檔 ${landed}/${codes.length}（${codes.join(',')}）→ 判卡住`);
      if (!DRY) killCliForRec(rec);   // 卡住的 CLI 唔殺，delete 永遠 busy
      const ok = deleteOne(st, rec, '審計會話超時未動');
      if (ok) {
        const att = Number(rec.attempts || 1) + 1;
        rec.attempts = att;
        if (att > maxAttempts) {
          rec.status = 'gaveup';
          rec.failedWhy = `連續 ${maxAttempts} 次審計會話都卡住無落檔，已停手等人工介入（${codes.join(',')}）`;
          log(`✗ ${rec.taskId}：重試 ${maxAttempts} 次仍卡住 → 標 gaveup（${codes.join(',')}），唔再自動重開`);
        } else {
          rec.status = 'failed';
          rec.failedWhy = `審計會話 20 分鐘零落檔（第 ${att} 次），已殺進程刪會話，等 autoFinish 重開`;
          log(`· ${rec.taskId}：已清走卡死會話，第 ${att} 次重試交 autoFinish`);
        }
        saveState(st);
      }
      acted += 1;
      continue;
    }
    if (landed < codes.length) { log(`· ${rec.taskId}：落檔 ${landed}/${codes.length}（${codes.join(',')}）→ 保留`); continue; }
    // 剛寫完唔即刻刪，等 quiet 秒確認 agent 真係收手（避免刪走仍在寫第二輪的會話）
    const sinceWrite = (Date.now() - newest) / 1000;
    const liveRec = byId.get(String(rec.auditConv || ''));
    const sinceTouch = liveRec ? (Date.now() - Date.parse(liveRec.updated_at || '')) / 1000 : 9999;
    if (sinceWrite < quietSec || sinceTouch < quietSec) {
      log(`· ${rec.taskId}：已落檔但仍在動（寫入 ${Math.round(sinceWrite)}s／會話 ${Math.round(sinceTouch)}s 前）→ 稍後再收`);
      continue;
    }
    deleteOne(st, rec, '審計已落檔');
    acted += 1;
  }
  log(`reap 完成，處理 ${acted} 條`);
}

// ── prune ────────────────────────────────────────────────────────────────
function cmdPrune() {
  const staleHours = Number(args.staleHours) || 2;
  const st = loadState();
  const sessions = listSessions(30);
  const tracked = new Set(Object.values(st.tasks).map((r) => String(r.auditConv || '')).filter(Boolean));
  const byId = new Map(Object.values(st.tasks).map((r) => [String(r.auditConv || ''), r]));
  let n = 0;
  for (const s of sessions) {
    const sid = String(s.session_id);
    const title = String(s.title || '');
    if (PROTECTED.has(sid)) continue;
    const isAudit = title.startsWith(PREFIX) || title.startsWith(STALE_PREFIX);
    if (!isAudit) continue;
    const rec = byId.get(sid);
    const ageH = (Date.now() - Date.parse(s.updated_at || '')) / 3600000;
    // 2026-12-30（用戶「孤兒任務點解唔會被刪」）：未登記在冊的審計會話（手工起的白模審計、
    // spawn 時未抓到 session id、狀態檔被清）＝孤兒；只要靜默滿 pruneOrphanHours（預設 0.5 小時）就清，
    // 唔再等 24 小時。已登記的仍守 staleHours（預設 2 小時，原 24 小時太長，列表會堆積）。
    const isOrphan = !rec;
    const needH = isOrphan ? (Number(args.orphanHours) || 0.5) : staleHours;
    if (ageH < needH) continue;
    if (rec && rec.status === 'running') continue;
    if (DRY) { log(`（dry-run）會清 ${isOrphan ? '孤兒' : ''}${sid}「${title}」（${ageH.toFixed(1)}h）`); n += 1; continue; }
    const r = runCli(['delete', sid, '--yes'], 60000);
    if (r.code === 0) {
      n += 1;
      if (rec) { rec.status = 'deleted'; rec.deletedAt = new Date().toISOString(); rec.deletedWhy = 'prune'; saveState(st); }
      log(`✓ prune 刪 ${isOrphan ? '孤兒' : ''}${sid}「${title}」（${ageH.toFixed(1)}h）`);
    } else log(`✗ prune 刪 ${sid} 失敗`);
  }
  log(`prune 完成，共處理 ${n} 條`);
}

// ── list ─────────────────────────────────────────────────────────────────
function cmdList() {
  const st = loadState();
  const live = listSessions(30);
  const byId = new Map(live.map((s) => [String(s.session_id), s]));
  console.log(`狀態檔：${STATE_FILE}`);
  const rows = Object.values(st.tasks);
  if (!rows.length) console.log('（未追蹤任何審計會話）');
  for (const r of rows) {
    const live0 = byId.get(String(r.auditConv || ''));
    console.log(`${r.status.padEnd(8)} ${r.taskId} ${baseName(r.branch)} ${r.stage} ${(r.codes || []).join(',')} conv=${r.auditConv || '-'}${live0 ? ` live「${live0.title}」` : ' (已不在列表)'}`);
  }
  if (args.live) {
    console.log('\n列表中含 [TELA-AUDIT]/[STALE] 的會話：');
    for (const s of live) {
      const t = String(s.title || '');
      if (t.startsWith(PREFIX) || t.startsWith(STALE_PREFIX)) console.log(`  ${s.session_id}「${t}」${s.updated_at}`);
    }
  }
}

// ── bind（補綁定：spawn 當時抓唔到 session id 的記錄，回頭認領）───────────
// 2026-12-31 用戶「修正」：spawn 綁定窗口一旦錯過，記錄就冇 auditConv，
// 該會話既追蹤唔到、亦永遠唔會被 reap 刪走（列表長期多條審片員對話）。
// 用「同 cwd、未改名、未登記、時間最接近 spawnedAt」認領，並即刻改名做 [T-AUDIT]，
// 之後就回復正常生命週期（落檔 → 刪）。
function cmdBind() {
  const st = loadState();
  const live = listSessions(60);
  const tracked = new Set(Object.values(st.tasks).map((r) => String(r.auditConv || '')).filter(Boolean));
  const cands = live.filter((s) => {
    const sid = String(s.session_id);
    if (PROTECTED.has(sid) || tracked.has(sid)) return false;
    if (s.cwd && norm(s.cwd) !== norm(TELA_HOME)) return false;
    const t = String(s.title || '');
    return !t.startsWith(PREFIX) && !t.startsWith(STALE_PREFIX);
  });
  let n = 0;
  for (const rec of Object.values(st.tasks)) {
    if (rec.status !== 'running' || rec.auditConv) continue;
    const sp = Date.parse(rec.spawnedAt || '') || 0;
    if (!sp) continue;
    const pool = cands
      .filter((s) => { const t = Date.parse(s.updated_at || '') || 0; return Math.abs(t - sp) <= 20 * 60 * 1000; })
      .sort((a, b) => Math.abs(Date.parse(a.updated_at || '') - sp) - Math.abs(Date.parse(b.updated_at || '') - sp));
    if (!pool.length) continue;
    const pick = pool[0];
    const sid = String(pick.session_id);
    const title = String(rec.title || makeTitle(rec.branch, rec.stage, rec.codes || []));
    const rr = runCli(['rename', sid, title], 60000);
    if (rr.code !== 0) { log(`⚠ bind rename 失敗（${sid}）：${rr.out.split(/\r?\n/).slice(-1)[0]}`); continue; }
    rec.auditConv = sid;
    rec.title = title;
    rec.boundAt = new Date().toISOString();
    rec.boundHow = 'bind';
    tracked.add(sid);
    cands.splice(cands.indexOf(pick), 1);
    saveState(st);
    n += 1;
    log(`✓ bind ${rec.taskId} → ${sid}「${title}」`);
  }
  log(`bind 完成，補綁 ${n} 條`);
}

switch (cmd) {
  case 'spawn': cmdSpawn(); break;
  case 'adopt': cmdAdopt(); break;
  case 'bind': cmdBind(); break;
  case 'delete': cmdDelete(); break;
  case 'stale': cmdStale(); break;
  case 'reap': cmdReap(); break;
  case 'notify': cmdNotify(); break;
  case 'prune': cmdPrune(); break;
  case 'list': cmdList(); break;
  default: console.error(`未知指令：${cmd}`); process.exit(1);
}
