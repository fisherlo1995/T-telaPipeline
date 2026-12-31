#!/usr/bin/env node
// autoFinish.mjs — 重抽後「自動審計 → 自動合併母版 → 自動在原對話發繼續」（2026-12-30 用戶定）
//
// 解決的缺口：重抽鏡出片後，如果冇人做 T-008 審計，母版就永遠唔會重拼，
// 而 continueWatch 只認「母版完成」→ 永不發繼續 → 項目永久空轉。
//
// 每 2 分鐘（計劃任務 TELA-AutoFinish）掃一次已登記分支，對每個階段做：
//   A. 該階段全部鏡頭已 done、有鏡頭未審計 PASS：
//      1) 無 shotQueue／telaGenerate 進程、無審計代理在跑、內容檔靜止 ≥ quiet（預設 600s）；
//      2) 寫 <branch>\T-007\autoAuditTask.md（逐鏡審計任務書：讀 SKILL Step 2／audit-guide、
//         逐張看 sheets、補跑 prepareAudit、寫 auditFindings.json＋report、跑 auditIntegrityCheck；
//         **禁止**合併母版／禁止發訊息／禁止 approve／禁止重抽）；
//      3) 用豆包 CLI 起一個獨立「審計代理」對話（隱藏背景，不出現在用戶原對話），
//         只做審計，唔會干擾原對話。
//   B. 該階段全部鏡頭已 done 且**全部審計 PASS**、但母版未重拼 → 自動跑 shotConcat --segment all
//      （母版保持乾淨、自動出帶鏡號審計副本）。
//   C. 合併成功後立即跑 continueWatch run --folder，令「继续」即時發回原對話（Gate 交付）。
//   D. 審計代理判定 FAIL（或重試 2 次仍未 PASS）→ 立即 continueWatch run --folder --force 通知原對話處理重抽。
//
// 用法：
//   node autoFinish.mjs scan [--folder "<分支>"] [--dry-run] [--quiet 120] [--maxAttempts 2]
//   node autoFinish.mjs status
//   node autoFinish.mjs reset --folder "<分支>"      # 清該分支的自動審計記錄
//
// 日誌：<TELA_HOME>\state\autoFinish\autoFinish.log（每輪摘要）
//       <branch>\T-007\autoAudit.log（審計代理 stdout/stderr）
//       <branch>\T-007\autoAuditTask.md（餵給審計代理的任務書）

import {
  existsSync, mkdirSync, readFileSync, writeFileSync, statSync, appendFileSync,
  readdirSync, renameSync, rmSync, unlinkSync,
} from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { spawnSync } from 'node:child_process';
import { telaActiveJobs, describeActiveJobs } from './telaActivity.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const STAGES = ['first', 'second', 'upscale'];
const STAGE_LABEL = { first: '一采', second: '二采', upscale: '超分' };

function parseArgs(argv) {
  const out = {};
  const list = [...argv];
  while (list.length) {
    const item = list.shift();
    if (!item.startsWith('--')) { if (!out._cmd) out._cmd = item; continue; }
    let key = item.slice(2); let value;
    const eq = key.indexOf('=');
    if (eq >= 0) { value = key.slice(eq + 1); key = key.slice(0, eq); }
    else if (list.length && !list[0].startsWith('--')) value = list.shift();
    else value = true;
    out[key] = value;
  }
  return out;
}
const args = parseArgs(process.argv.slice(2));
const cmd = args._cmd || 'scan';
const DRY = !!args['dry-run'];

const homeCandidates = [process.env.TELA_PIPELINE_HOME, 'D:\\Los-TELA-WebUI-Windows', resolve(here, '..', '..', '..')].filter(Boolean);
const TELA_HOME = homeCandidates.find((p) => existsSync(join(p, 'skills'))) || resolve(here, '..', '..', '..');
const STATE_DIR = join(TELA_HOME, 'state', 'autoFinish');
const STATE_FILE = join(STATE_DIR, 'state.json');
const LOG_FILE = join(STATE_DIR, 'autoFinish.log');
const REGISTRY_FILE = join(TELA_HOME, 'state', 'continueWatch', 'registry.json');
const CONCAT = join(here, 'shotConcat.mjs');
const AUDIT_INTEGRITY = join(here, 'auditIntegrityCheck.mjs');
const CONTINUE = join(here, 'continueWatch.mjs');
const AUDIT_SESSION = join(here, 'auditSession.mjs');
const RECONCILE_QUEUE = join(here, 'reconcileQueue.mjs');
const PREPARE_AUDIT = join(here, 'prepareAudit.py');
const LAUNCH_VBS = join(here, 'launchHidden.vbs');

const CLI_ENTRY_CANDIDATES = [
  process.env.DOUBAO_CLI_ENTRY,
  join(dirname(process.execPath), 'node_modules', '@bytedance', 'doubao-cli', 'scripts', 'run.cjs'),
  'C:\\Users\\USER\\AppData\\Local\\Doubao\\User Data\\sandbox_runtime\\bases\\443d029cf52a32ab98529bf54f395ce1\\node\\node_modules\\@bytedance\\doubao-cli\\scripts\\run.cjs',
].filter(Boolean);
function cliEntry() { return CLI_ENTRY_CANDIDATES.find((x) => existsSync(x)) || null; }

let lib = null;
try { lib = await import(pathToFileURL(join(here, 'shotPlanLib.mjs')).href); } catch { lib = null; }

// ── 小工具 ────────────────────────────────────────────────────────────────
function ensureDir(d) { if (!existsSync(d)) mkdirSync(d, { recursive: true }); }
function readJson(f) { try { return JSON.parse(readFileSync(f, 'utf8')); } catch { return null; } }
function writeJsonAtomic(f, v) {
  const tmp = `${f}.${process.pid}.${Date.now()}.tmp`;
  try { writeFileSync(tmp, JSON.stringify(v, null, 2), 'utf8'); renameSync(tmp, f); }
  catch (e) { try { rmSync(tmp, { force: true }); } catch {} throw e; }
}
function log(line) {
  const s = `[${new Date().toISOString()}] ${line}`;
  console.log(s);
  if (DRY) return;
  try { ensureDir(STATE_DIR); appendFileSync(LOG_FILE, s + '\n'); } catch {}
}
function branchLog(branch, line) {
  try { appendFileSync(join(branch, 'T-007', 'autoAudit.log'), `\n[autoFinish ${new Date().toISOString()}] ${line}\n`); } catch {}
}
function normPath(p) {
  return String(p || '').replace(/\//g, '\\').toLowerCase().replace(/^d:\\los-tela-webui-windows\\projects\\/, 'e:\\projects\\');
}
function loadState() {
  const s = readJson(STATE_FILE) || {};
  s.version = 1; s.branches = s.branches || {};
  return s;
}
function saveState(s) { ensureDir(STATE_DIR); writeJsonAtomic(STATE_FILE, s); }
function registeredBranches() {
  const r = readJson(REGISTRY_FILE) || {};
  return [...new Set((r.branches || []).map((b) => resolve(b)))];
}

// 內容檔靜止時間（忽略日誌／審計代理自身輸出，免自己阻住自己）
// 2026-12-31 r48 追加：`autoAudit.hold`、`shotQueue.json`、`deliveryState.json`、`continueHold.json`
// 全部係「狀態檔」——自動化每輪都會寫（stageState 標 expiredAt、reconcile 回寫狀態），
// 一唔排除就會出現「自己寫檔 → quiet 計時重置 → 永遠等 10 分鐘」的死循環（漁兵衛 07:38 實測中招）。
const IGNORE = /\.(log|tmp)$|autoAuditTask\.md$|continueWatch\.json$|continue-watch\.cmd$|autoAudit\.md$|autoAudit\.hold$|continueHold\.json$|shotQueue\.json$|deliveryState\.json$/i;
function latestContentActivity(branch) {
  let latest = 0;
  const walk = (dir, depth) => {
    if (depth > 4 || !existsSync(dir)) return;
    let entries; try { entries = readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const e of entries) {
      const p = join(dir, e.name);
      if (e.isDirectory()) {
        if (/^bg$/i.test(e.name) || /^plans$/i.test(e.name)) continue;
        walk(p, depth + 1); continue;
      }
      if (!e.isFile() || IGNORE.test(e.name)) continue;
      try { const m = statSync(p).mtimeMs; if (m > latest) latest = m; } catch {}
    }
  };
  for (const sub of ['T-007', 'T-008', 'T-009']) walk(join(branch, sub), 0);
  return latest;
}

function nodeProcs() {
  if (process.platform !== 'win32') return [];
  try {
    const ps = "Get-CimInstance Win32_Process -Filter \"Name='node.exe'\" | ForEach-Object { $_.ProcessId.ToString() + '|' + $_.CommandLine }";
    const r = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', ps], { encoding: 'utf8', windowsHide: true, timeout: 30000 });
    return String(r.stdout || '').split(/\r?\n/).filter(Boolean).map((l) => {
      const i = l.indexOf('|');
      return { pid: l.slice(0, i).trim(), cmd: l.slice(i + 1) };
    });
  } catch { return []; }
}
function activeGeneration(branch) {
  const key = normPath(branch).replace(/\\+$/, '');
  // 2026-12-31 修（用戶「唔可以卡住」）：`shotQueue.mjs --stage X --auto` 係「段流程驅動器」，唔係生成器；
  // 佢落片之後仍可能因為 keep-alive socket 留低（僵屍 watcher，實測 3.5 小時 CPU 只 0.42s），
  // 一旦計入「仍有生成進程」，同段已出片鏡就永遠審唔到、母版永遠唔識拼、原對話永遠收唔到「继续」。
  // 真正嘅生成器淨係 telaGenerate／secondBatch（GPU 抽卡）；shotQueue 只計非 --auto 嘅單鏡重抽。
  return nodeProcs().filter((x) => {
    if (!normPath(x.cmd).includes(key)) return false;
    if (/telaGenerate|secondBatch/.test(x.cmd)) return true;
    if (/shotQueue/.test(x.cmd)) return !/--auto\b/.test(x.cmd);
    return false;
  });
}
function activeAuditAgent(branch) {
  const key = normPath(branch).replace(/\\+$/, '');
  return nodeProcs().filter((x) => /run\.cjs|doubao-cli/.test(x.cmd) && normPath(x.cmd).includes(key));
}
// 2026-12-31 修（用戶「修正」）：逐鏡 T-008 要有 prepareAudit.py 的證據（auditContext.md／sheets／frames）。
// 證據未齊就起審計會話 = 白開一條對話（冇料可審，最後又變孤兒）。所以先睇 auditManifest.json：
// 存在、且唔早於該鏡成片，才算「可審」。
function evidenceReady(branch, code, stage) {
  const dir = join(branch, 'T-008', 'shots', stage === 'first' ? String(code) : `${code}_${stage}`);
  const man = join(dir, 'auditManifest.json');
  if (!existsSync(man)) return false;
  const clip = join(branch, 'T-007', stage === 'first' ? `${code}.mp4` : `${code}_${stage}.mp4`);
  try {
    if (existsSync(clip)) return statSync(man).mtimeMs >= statSync(clip).mtimeMs - 2000;
  } catch {}
  return true;
}
// 2026-12-31 r49（缺口 5：reconcile 回寫嘅鏡永遠「證據未生成 → 等」）：
// shotQueue 嘅 startAudit（prepareAudit.py）只喺 shotQueue 進程親手落片時才跑；經 reconcileQueue 回寫 done 嘅鏡
// （孤兒 job／段超分切鏡／pendingRetake 等）冇人跑 prepareAudit → auditManifest 永遠唔存在 → autoFinish 每輪只 log「等」→ 卡死。
// 呢度對「已 done 但證據缺失／過期」嘅待審鏡自動補跑 prepareAudit（同 shotQueue 完全同一組參數）。
function prepareEvidence(branch, stage, code) {
  const clip = join(branch, 'T-007', stage === 'first' ? `${code}.mp4` : `${code}_${stage}.mp4`);
  const outDir = join(branch, 'T-008', 'shots', stage === 'first' ? String(code) : `${code}_${stage}`);
  if (!existsSync(clip)) { log(`  prepareAudit ${code} 略過：成片唔存在（${clip}）`); return false; }
  if (!existsSync(PREPARE_AUDIT)) { log('  prepareAudit.py 唔存在，略過'); return false; }
  try { ensureDir(outDir); } catch {}
  const r = spawnSync('py', ['-3', PREPARE_AUDIT, '--video', clip, '--folder', branch, '--projectDir', branch, '--output', outDir, '--asr', '--asrModel', 'small'], {
    cwd: TELA_HOME, encoding: 'utf8', windowsHide: true, timeout: 10 * 60 * 1000, maxBuffer: 64 * 1024 * 1024,
  });
  try { writeFileSync(join(outDir, 'auditRun.log'), `${r.stdout || ''}${r.stderr ? `\n${r.stderr}` : ''}`, 'utf8'); } catch {}
  const ok = r.status === 0 && existsSync(join(outDir, 'auditManifest.json'));
  log(`  prepareAudit ${code}（${STAGE_LABEL[stage]}）：${ok ? '證據已備妥' : `失敗 exit ${r.status}`}${ok ? '' : `｜${String((r.stderr || r.stdout || '').trim().split(/\r?\n/).slice(-1)[0] || '').slice(0, 160)}`}`);
  return ok;
}
// 2026-12-30 二次修正：原本只認 running，一旦該會話被標 [STALE]（delete 遇 busy），硬閘即失效，
// 於是同一批鏡又開一條新 [T-AUDIT] → 列表同時出現 [STALE] 與 [T-AUDIT] 兩條（用戶追問「一時 stable 一時 T-AUDIT」）。
function runningAuditSession(branch, stage) {
  const f = join(TELA_HOME, 'state', 'auditSessions', 'sessions.json');
  const st0 = readJson(f) || {};
  const key = normPath(branch).replace(/\\+$/, '');
  const now = Date.now();
  return Object.values(st0.tasks || {}).filter((r) => r
    && (r.status === 'running' || r.status === 'stale') && r.stage === stage
    && normPath(r.branch || '').replace(/\\+$/, '') === key
    && Number.isFinite(Date.parse(r.spawnedAt || ''))
    && now - Date.parse(r.spawnedAt) < 30 * 60 * 1000
    // 2026-12-31 修：冇 auditConv 又已經過 10 分鐘 → 呢條會話根本追蹤唔到（bind 失敗／已死），
    // 唔可以再佔住硬閘令該鏡永遠唔准重起（A4B／A5 由 14:47 卡到 19:xx 就係咁）。
    && !( !r.auditConv && now - Date.parse(r.spawnedAt) > 10 * 60 * 1000 ));
}

// ── 審計代理 ──────────────────────────────────────────────────────────────
function auditTaskMd(branch, stage, codes, task) {
  const label = STAGE_LABEL[stage] || stage;
  const code = codes[0];
  const shotFile = stage === 'first' ? `${branch}\\T-007\\${code}.mp4` : `${branch}\\T-007\\${code}_${stage}.mp4`;
  // 2026-12-30（用戶選 B：任務切細）：一鏡一會話、唔再叫代理「先完整讀 SKILL.md＋四份長文件」。
  // 事故：多鏡＋叫它一次讀幾份大檔的任務，會卡在收串流（進程零 CPU、零工具調用，35 分鐘無反應）。
  // 現在任務書內嵌精簡清單，只叫它讀該鏡自己的 auditContext.md，逐張看 sheet，寫 findings。
  return `# T-008 單鏡審計任務（autoFinish.mjs 產生，${new Date().toISOString()}）

分支：\`${branch}\`
階段：\`${stage}\`（${label}）
本次只審 **一鏡**：\`${code}\`
成片：\`${shotFile}\`
任務 ID：\`${task.id}\`

## 只做這一鏡的 T-008 審計，做完即止

步驟（cwd = \`${TELA_HOME}\`）：

1. 先確認證據係新的：
   \`${branch}\\T-008\\shots\\${code}\\auditContext.md\` 同 \`sheets\\\` 必須存在，且**不早於**上面那條成片。
   缺失或過期 → 先跑：
   \`\`\`
   py -3 skills\\T-telaPipeline\\scripts\\prepareAudit.py --video "${shotFile}" --projectDir "${branch}" --asr
   \`\`\`
2. 讀 \`${branch}\\T-008\\shots\\${code}\\auditContext.md\`（只讀這一鏡的），唔需要讀整份 SKILL.md。
3. **逐張 Read 看 \`sheets\\\` 內每一張聯繫表，每格都要看**；有疑問再看 \`frames\\\` 原幀；產品／道具／插接動作要裁切放大存 \`evidence\\\`。
4. 逐項核（有任何一項唔過就 FAIL）：
   人臉崩潰／身份服裝漂移、動作解剖與物理、場景與道具一致、跨鏡站位視線遮擋、風格統一、技術瑕疵（閃爍、糊、跳幀、首尾錨 bleed）、文字 Logo、廣告法、提示詞一致性、音訊、敘事、真人感、表演、台詞合理性、口型、粵語 ASR 對白。
   重抽鏡額外核：原本問題有冇修好、有冇引入新問題。
5. 寫 \`${branch}\\T-008\\shots\\${code}\\auditFindings.json\`：
   \`verdict\`＝\`"PASS"\` 或 \`"FAIL"\`（唔確定一律 FAIL）；要有 \`summary\`、\`coverage\`（sheetsReviewed/sheetsTotal/framesReviewed/framesTotal/audioChecked/asrChecked）、\`issues\`、\`dialogueReview\`、\`audioReview\`、\`faceCrashReview\`，並寫 **\`videoSha256\`（當前成片實際 sha256）** 同 \`videoFile\`。
   **冇逐張看過 sheet 就寫 PASS ＝ 造假，禁止。**
6. 出報告：\`node skills\\T-telaPipeline\\scripts\\renderAuditReport.mjs --auditDir "${branch}\\T-008\\shots\\${code}"\`

## 硬性禁止

- 禁止跑 \`shotConcat\`／合併母版；禁止發任何對話訊息；禁止 \`gate.mjs deliver/record\`；禁止 \`shotQueue --approve\`。
- 禁止重抽、禁止改提示詞、禁止改 \`shotQueue.json\`、禁止殺進程、禁止取消 job。
- 只可以新增／更新 \`T-008\\shots\\${code}\` 下的審計產物。

完成後最後一行輸出：
\`AUTO_AUDIT_DONE ${task.id} ${code}:PASS\` 或 \`AUTO_AUDIT_DONE ${task.id} ${code}:FAIL\`
`;
}

function spawnAuditAgent(branch, stage, codes, task) {
  const entry = cliEntry();
  if (!entry) { log(`✗ ${branch}：找不到豆包 CLI 入口，無法起審計會話`); return null; }
  ensureDir(join(branch, 'T-007', 'bg'));
  // 2026-12-30（B 方案）：一鏡一會話。多鏡塞一份任務書會卡在收串流（零 CPU、零工具調用），
  // 拆開之後每個會話只有「一鏡 + 內嵌清單」，實測最容易跑得動；併發不設上限（用戶明示）。
  const list = codes.length ? codes : [];
  if (list.length > 1 && !DRY) {
    const out = [];
    for (const code of list) {
      const t = spawnAuditAgentOne(branch, stage, [code], task);
      // 2026-12-31 修（用戶「漁兵衛二采完成後卡住」根因）：doubao CLI 係單實例，
      // 第一個 audit turn 未結束時，後面每一鏡都只會回「未抓到」→ 既起唔到會話，
      // 又留低一堆 unbound 記錄同 autoAuditTask_*.md。所以一失敗就停手，等下輪。
      if (!t) { log(`  ⤷ CLI 單實例：${code} 起唔到會話 → 今輪停手，等現有審計 turn 收手`); break; }
      out.push({ code, ...t });
    }
    const first = out[0] || {};
    return out.length ? { spawnedAt: first.spawnedAt || new Date().toISOString(), auditConv: first.auditConv || null, perShot: out } : null;
  }
  return spawnAuditAgentOne(branch, stage, list, task);
}

function spawnAuditAgentOne(branch, stage, codes, task) {
  const code = codes[0] || 'ALL';
  const taskFile = join(branch, 'T-007', `autoAuditTask_${code}.md`);
  writeFileSync(taskFile, auditTaskMd(branch, stage, codes, task), 'utf8');
  if (DRY) { log(`（dry-run）會起審計會話：${stage} ${codes.join(',')} task=${task.id}`); return { spawnedAt: new Date().toISOString(), auditConv: null }; }
  const r = runNode(AUDIT_SESSION, ['spawn', '--branch', branch, '--stage', stage, '--codes', codes.join(','), '--task', `${task.id}_${code}`, '--task-file', taskFile], 240000);
  const line = (r.out || '').split(/\r?\n/).reverse().find((l) => l.startsWith('AUDIT_SPAWNED'));
  if (r.code !== 0 || !line) {
    log(`⚠ auditSession spawn 失敗（${code}，exit ${r.code}）：${(r.err || r.out || '').trim().split(/\r?\n/).slice(-1)[0]}`);
    return null;
  }
  let info = {};
  try { info = JSON.parse(line.slice('AUDIT_SPAWNED '.length)); } catch {}
  branchLog(branch, `審計會話啟動：stage=${stage} code=${code} task=${task.id}_${code} conv=${info.auditConv || '-'}`);
  return { spawnedAt: new Date().toISOString(), auditConv: info.auditConv || null, taskFile };
}

function spawnAuditAgentLegacy(branch, stage, codes, task) {
  const entry = cliEntry();
  if (!entry) { log(`✗ ${branch}：找不到豆包 CLI 入口，無法起審計代理`); return null; }
  const taskFile = join(branch, 'T-007', 'autoAuditTask.md');
  const bgCmd = join(branch, 'T-007', 'bg', `auto-audit-${stage}-${task.id}.cmd`);
  const logPath = join(branch, 'T-007', 'autoAudit.log');
  const prompt = `Read and follow the task file "${taskFile}" exactly (T-008 shot audit). Full auto, no questions.`;
  const cmdText = [
    '@echo off',
    'chcp 65001 >nul',
    `cd /d "${TELA_HOME}"`,
    `echo [auto-audit ${stage} ${codes.join(',')}] start %DATE% %TIME% >> "${logPath}"`,
    `"${process.execPath}" "${entry}" -p "${prompt.replace(/"/g, '')}" --output-format json --permission-mode always_allow -C "${TELA_HOME}" >> "${logPath}" 2>&1`,
    `echo [auto-audit ${stage} ${codes.join(',')}] exit=%ERRORLEVEL% %DATE% %TIME% >> "${logPath}"`,
    '',
  ].join('\r\n');
  writeFileSync(bgCmd, cmdText, 'utf8');
  const r = spawnSync('wscript.exe', ['//B', '//Nologo', LAUNCH_VBS, bgCmd], { windowsHide: true, encoding: 'utf8' });
  if (r.error) { log(`✗ 起審計代理失敗：${r.error.message}`); return null; }
  branchLog(branch, `審計代理啟動（legacy）：stage=${stage} codes=${codes.join(',')} task=${task.id}`);
  return { spawnedAt: new Date().toISOString(), auditConv: null };
}

// 審計完成／母版已拼 → 刪除該階段審計會話；逾時 → 標 [STALE] 保留
function closeAuditSessions(branch, stage, taskId) {
  if (DRY) return;
  const argv = taskId ? ['delete', '--task', String(taskId)] : ['delete', '--branch', branch, '--stage', stage];
  const r = runNode(AUDIT_SESSION, argv, 180000);
  const last = (r.out || '').trim().split(/\r?\n/).filter(Boolean).slice(-1)[0] || '';
  if (last) log(`  ${last}`);
}
function markAuditStale(branch, stage) {
  if (DRY) return;
  const r = runNode(AUDIT_SESSION, ['stale', '--branch', branch, '--stage', stage], 180000);
  const last = (r.out || '').trim().split(/\r?\n/).filter(Boolean).slice(-1)[0] || '';
  if (last) log(`  ${last}`);
}

// ── 主流程 ────────────────────────────────────────────────────────────────
function evaluateBranch(branch) {
  const qf = join(branch, 'T-007', 'shotQueue.json');
  const state = readJson(qf);
  // 2026-12-31 修（用戶「修正」）：階段片如果已經判定作廢／等重跑（例如漁兵衛第二批二采
  // 實際係一采複本 928×544，原對話已排整段 --force 重跑），唔可以再審呢批廢片。
  // 用 T-007\autoAudit.hold（{stage|all, until, why}）暫封，過期自動失效，唔會永久卡死。
  const hold = readJson(join(branch, 'T-007', 'autoAudit.hold'));
  const holdStages = new Set();
  if (hold) {
    const until = Date.parse(hold.until || '') || 0;
    if (!until || Date.now() < until) {
      for (const s of (hold.all ? STAGES : (hold.stage ? [hold.stage] : []))) holdStages.add(s);
    }
  }
  if (!state || !Array.isArray(state.items) || !state.items.length) return [];
  const out = [];
  for (const stage of STAGES) {
    let done = 0, latestShot = 0;
    const pending = [];
    const pendingSigParts = [];
    let unfinished = false;
    for (const it of state.items) {
      const info = it.stages?.[stage] || {};
      if (info.status !== 'done' || !info.file || !existsSync(info.file)) { unfinished = true; continue; }
      done += 1;
      try { latestShot = Math.max(latestShot, statSync(info.file).mtimeMs, Date.parse(info.finishedAt || '') || 0); } catch {}
      let passed = false;
      try { passed = lib?.shotAuditPassed ? !!lib.shotAuditPassed(branch, it.code, stage) : info.audit?.status === 'done'; } catch { passed = false; }
      if (!passed) {
        pending.push(it.code);
        // 2026-12-30 修：簽名只算「待審鏡自己」的指紋（鏡號＋該鏡檔案 mtime），
        // 唔再用整段 latestShot——否則同段其他鏡落片會令簽名一變、防重複守門失效（B14 開咗兩條會話）。
        try { pendingSigParts.push(`${it.code}@${Math.round(statSync(info.file).mtimeMs)}`); } catch { pendingSigParts.push(`${it.code}@0`); }
      }
    }
    const master = join(branch, 'T-007', `master_${stage}.mp4`);
    const masterExists = existsSync(master);
    let masterMtime = 0;
    try { if (masterExists) masterMtime = statSync(master).mtimeMs; } catch {}
    // 2026-12-30：母版已被用戶確認、且確認之後沒有新片 → 不再重拼。
    // 背景：外星人一采母版 12-29 23:05 已確認，但其後白模 transitionAudit 硬閘未 PASS，
    // concat 每次都 exit 1，autoFinish 每 2 分鐘徒勞重試（同一條錯誤重覆寫 log）。
    const approvedMs = Date.parse(state.approvals?.[stage]?.approvedAt || '') || 0;
    const approvedStillValid = approvedMs > 0 && masterExists && latestShot <= approvedMs + 5000;
    const masterStale = !masterExists || (masterMtime + 3000 < latestShot && !approvedStillValid);
    const holdFor = holdStages.has(stage);
    out.push({ stage, total: state.items.length, done, unfinished, pending, pendingSig: pendingSigParts.join(','), masterExists, masterStale, latestShot, masterMtime, hold: holdFor, holdWhy: hold?.why || '' });
  }
  return out;
}

function runNode(script, argv, timeoutMs = 20 * 60 * 1000) {
  const r = spawnSync(process.execPath, [script, ...argv], { cwd: TELA_HOME, encoding: 'utf8', windowsHide: true, timeout: timeoutMs, maxBuffer: 64 * 1024 * 1024 });
  return { code: r.status, out: String(r.stdout || ''), err: String(r.stderr || '') };
}

let LAST_CONCAT_ERR = '';
function lastConcatError() { return LAST_CONCAT_ERR; }
// 2026-12-31 修（用戶「檢查是什麼問題導致，然後修正，以免再發生」）：
// 事故證據：g15 四鏡 findings 04:22 全 PASS，但 T-008/auditIntegrity_first.json 到 04:23 才更新，
// autoFinish 04:20 就拼母版 → shotConcat 拿舊完整性報告判 A27/A28 FAIL → 合併失敗；
// 之後要等退避重試或人工才拼得上，觀感就係「審計都完成了，母版一直唔拼、又唔發繼續」。
// 修法：每次拼母版前先自動重跑 auditIntegrityCheck 刷新報告（純機械，唔需要代理）。
function refreshIntegrity(branch, stage) {
  const r = runNode(AUDIT_INTEGRITY, ['--folder', branch, '--stage', stage], 10 * 60 * 1000);
  const tail = (r.out + r.err).trim().split(/\r?\n/).filter(Boolean).slice(-3).join(' | ');
  if (r.code !== 0) { LAST_CONCAT_ERR = `審計完整性重跑 exit ${r.code}：${tail}`; log(`✗ 審計完整性重跑失敗（exit ${r.code}）：${tail}`); branchLog(branch, `審計完整性重跑失敗 exit=${r.code}：${tail}`); return false; }
  log(`· 審計完整性已刷新：${STAGE_LABEL[stage]}｜${tail}`);
  return true;
}
function concatMaster(branch, stage) {
  log(`→ 合併母版：${branch}／${STAGE_LABEL[stage]}`);
  if (!refreshIntegrity(branch, stage)) return false;
  const r = runNode(CONCAT, ['--folder', branch, '--stage', stage, '--segment', 'all']);
  const tail = (r.out + r.err).trim().split(/\r?\n/).slice(-6).join(' | ');
  if (r.code !== 0) { LAST_CONCAT_ERR = tail; log(`✗ 合併失敗（exit ${r.code}）：${tail}`); branchLog(branch, `合併母版失敗 exit=${r.code}：${tail}`); return false; }
  LAST_CONCAT_ERR = '';
  log(`✓ 母版已重拼：${branch}／${STAGE_LABEL[stage]}｜${tail}`);
  branchLog(branch, `母版已重拼：${stage}`);
  return true;
}

function pingContinue(branch, force = false) {
  const argv = ['run', '--folder', branch];
  if (force) argv.push('--force');
  const r = runNode(CONTINUE, argv, 5 * 60 * 1000);
  const line = (r.out + r.err).trim().split(/\r?\n/).filter(Boolean).slice(-1)[0] || '';
  log(`  繼續通知：${line}`);
}

function scanBranch(branch, quietMs, maxAttempts, st) {
  const items = evaluateBranch(branch);
  if (!items.length) return;
  st.branches[branch] = st.branches[branch] || {};
  const local = st.branches[branch];
  for (const x of items) {
    // 2026-12-31：階段被 hold（片作廢／等重跑）→ 整段唔審、唔重拼、唔發繼續
    if (x.hold) { if (x.pending.length) log(`· ${branch}／${STAGE_LABEL[x.stage]}：hold 中（${x.holdWhy || '等重跑'}）→ 唔審現有片`); continue; }
    const needAudit = x.pending.length > 0;
    // 2026-12-30 修：同段仍有鏡在生成／排隊時，不再整段跳過（會令已出片鏡永遠審不到，
    // 例如 g15 B14 被 B16 重抽卡住 1 小時）。只准「審已完成的待審鏡」，不准拼母版。
    const partial = x.unfinished && needAudit;
    if (x.unfinished && !partial) continue;
    // 2026-12-31 r49（缺口 5）：已 done 但證據缺失／過期（auditManifest 唔存在或早過成片）嘅待審鏡 → 冇生成 job 時自動補跑 prepareAudit。
    // 冇呢步：經 reconcileQueue 回寫 done 嘅鏡永遠「證據未生成 → 等」→ 唔會有人審 → 母版／繼續永遠卡住。
    if (needAudit && !DRY) {
      const missingEv = x.pending.filter((c) => !evidenceReady(branch, c, x.stage));
      if (missingEv.length && !telaActiveJobs(branch).length) {
        const maxPrep = Number(args.prepareMax) || 4;
        const batchPrep = missingEv.slice(0, maxPrep);
        let prepped = 0;
        for (const c of batchPrep) { if (prepareEvidence(branch, x.stage, c)) prepped += 1; }
        log(`· ${branch}／${STAGE_LABEL[x.stage]}：證據缺失／過期 ${missingEv.length} 鏡 → 本輪自動補跑 prepareAudit ${batchPrep.length} 鏡（成功 ${prepped}${missingEv.length > maxPrep ? `；餘 ${missingEv.length - maxPrep} 鏡下輪繼續` : ''}）`);
      }
    }
    if (!needAudit && !x.masterStale) {
      if (local[x.stage]?.auditConv) {
        log(`→ ${branch}／${STAGE_LABEL[x.stage]}：審計全 PASS、母版 OK → 清審計會話`);
        closeAuditSessions(branch, x.stage);
        local[x.stage] = { ...(local[x.stage] || {}), status: 'merged', auditConv: null, at: new Date().toISOString() };
        if (!DRY) saveState(st);
      }
      if (local[x.stage]?.status === 'done') { delete local[x.stage]; }
      continue;
    }
    // 母版要重拼但審計已全 PASS → 直接合併（純機械，不需代理）
    if (!needAudit && x.masterStale) {
      if (partial) continue;
      // 2026-12-31 r48：佇列仍有本分支 job → 現有「全 done」可能係上一批作廢片留下的記錄，
      // 拼落去只會用舊片拼一個假母版；等真片落地再拼。
      const qMerge = telaActiveJobs(branch);
      if (qMerge.length) { log(`· ${branch}／${STAGE_LABEL[x.stage]}：TELA 佇列仍有本分支 job（${describeActiveJobs(qMerge)}）→ 仍在生成，暫不拼母版`); continue; }
      // 2026-12-30 二次修正（用戶「不要再卡住」）：同一個「合併失敗」原因 5 分鐘內只重試一次，
      // 唔再 30 分鐘死等——補好提示詞／白模閘／審計之後，最多 5 分鐘就會自己拼好；
      // 而且錯誤訊息一變就即刻重試（代表有嘢改咗，唔應該再退避）。
      const failKey = local[x.stage]?.mergeFail?.msg || '';
      const failAt = Date.parse(local[x.stage]?.mergeFail?.at || '') || 0;
      if (failKey && Date.now() - failAt < 5 * 60 * 1000) { log(`· ${branch}／${STAGE_LABEL[x.stage]}：母版仍待修（${failKey.slice(0, 60)}…）→ 5 分鐘內不重試`); continue; }
      if (DRY) { log(`（dry-run）會合併 ${branch}／${STAGE_LABEL[x.stage]}（審計已全 PASS、母版過期）`); continue; }
      if (concatMaster(branch, x.stage)) {
        closeAuditSessions(branch, x.stage);
        pingContinue(branch);
        local[x.stage] = { status: 'merged', auditConv: null, at: new Date().toISOString() };
        saveState(st);
      } else {
        const why = (lastConcatError() || '合併失敗').slice(0, 200);
        local[x.stage] = { ...(local[x.stage] || {}), mergeFail: { msg: why, at: new Date().toISOString() } };
        saveState(st);
      }
      continue;
    }
    // 有待審鏡頭
    if (x.hold) {
      log(`· ${branch}／${STAGE_LABEL[x.stage]}：本階段已 hold（${x.holdWhy || '等重跑'}）→ 唔審現有片、唔重拼母版`);
      continue;
    }
    // 2026-12-31 修（用戶「修正」）：證據未齊唔可以起審計。逐鏡 T-008 要有 prepareAudit.py 產出的
    // auditContext.md／sheets／frames（T-008\shots\<code>_<stage>）。之前用「有冇生成進程」做閘，
    // 一拍到進程就起 30 條會話，但證據其實只做咗幾鏡 → 會話冇料可審、白開白刪（列表滿、又冇 findings）。
    // 現在直接睇證據檔：auditManifest.json 存在且唔早於該鏡成片，才算可審。
    const readyCodes = x.pending.filter((c) => evidenceReady(branch, c, x.stage));
    if (!readyCodes.length) {
      log(`· ${branch}／${STAGE_LABEL[x.stage]}：${x.pending.length} 鏡待審但證據未生成（等 prepareAudit 產出 auditManifest）→ 等`);
      continue;
    }
    const gen = activeGeneration(branch);
    if (gen.length && !partial) { log(`· ${branch}／${STAGE_LABEL[x.stage]}：仍有生成進程（${gen.map((g) => g.pid).join(',')}）→ 等`); continue; }
    // 2026-12-31 r48（用戶「為什麼還未生成完成，就會發送繼續？」）：整段 job 提交後本地進程會退出，
    // 生成仍然在 TELA server 側跑；只查進程就會拿已判作廢的舊片去起 T-008 審計／拼母版。
    const qJobs = telaActiveJobs(branch);
    if (qJobs.length && !partial) { log(`· ${branch}／${STAGE_LABEL[x.stage]}：TELA 佇列仍有本分支 job（${describeActiveJobs(qJobs)}）→ 仍在生成，等`); continue; }
    // 2026-12-31 修：唔再用「有冇審計 CLI 進程」做段級閘——一鏡一會話之下，A1 的 CLI 在跑唔應該封住 A2–A30。
    // 防重複交給上面按鏡計的 liveCodes 硬閘。
    const agent = activeAuditAgent(branch);
    if (agent.length) log(`  （同分支另有 ${agent.length} 個審計 CLI 在跑，按鏡閘已排除重複）`);
    const lastAct = latestContentActivity(branch);
    const idle = lastAct ? Date.now() - lastAct : Infinity;
    if (idle < quietMs && !partial) { log(`· ${branch}／${STAGE_LABEL[x.stage]}：內容檔 ${Math.round(idle / 1000)}s 前仍在動 → 等（門檻 ${Math.round(quietMs / 1000)}s）`); continue; }
    const sig = null; // 稍後按本輪批次重算
    const rec = local[x.stage] || {};
    // 硬閘：auditSession 在冊的 running 會話 → 該鏡唔再重複起（B14 曾因整段 latestShot 變動開了兩條）。
    // 2026-12-31 修：一鏡一會話之後，閘要按「鏡」計，唔可以按「段」計——否則 A1 那條未審完就封住
    // A2–A30 全部唔准起，結果 30 鏡永遠只得 1 鏡在審（用戶見到「進度永遠唔動」）。
    const liveSess = runningAuditSession(branch, x.stage);
    const liveCodes = new Set();
    for (const s of liveSess) for (const c of (s.codes || [])) liveCodes.add(String(c));
    const freeCodes = readyCodes.filter((c) => !liveCodes.has(String(c)));
    if (!freeCodes.length) {
      log(`· ${branch}／${STAGE_LABEL[x.stage]}：證據齊的鏡都已有審計會話在跑（${liveSess.map((s) => s.auditConv || s.taskId).slice(0, 6).join(',')}）→ 等`);
      continue;
    }
    const batchN = Number(args.batchN) || 6;
    const batch = freeCodes.slice(0, batchN);
    const sigNow = `${x.stage}|${x.pendingSig || x.pending.join(",")}|B:${batch.join(",")}`;
    // 2026-12-31 修：spawn 失敗（多數係 CLI 單實例被前一 turn 佔住）後退避 15 分鐘，
    // 唔好每 2 分鐘再開一次——否則只會不停造 autoAuditTask_*.md 同 unbound 記錄。
    if (rec.status === 'spawnFailed') {
      const ageFail = Date.now() - Date.parse(rec.at || '');
      if (ageFail < 15 * 60 * 1000) { log(`· ${branch}／${STAGE_LABEL[x.stage]}：上輪起唔到審計會話（${Math.round(ageFail / 60000)} 分鐘前）→ 退避中等 CLI 收手`); continue; }
    }
    if (rec.sig === sigNow && rec.status === 'spawned') {
      const age = Date.now() - Date.parse(rec.at || '');
      if (age < 6 * 60 * 1000) { log(`· ${branch}／${STAGE_LABEL[x.stage]}：本批（${batch.join('、')}）已於 ${rec.at} 起過，等結果`); continue; }
    }
    if (rec.sig !== sigNow) { local[x.stage] = { ...(local[x.stage] || {}), attempts: 0 }; }
    // 上一次審計已收口（片/待審集已變）且過了 10 分鐘 → 先刪那條舊審計會話，避免列表堆積
    if (rec.auditConv && rec.sig && rec.sig !== sigNow) {
      const ageOld = Date.now() - Date.parse(rec.at || '');
      if (ageOld > 10 * 60 * 1000) { closeAuditSessions(branch, x.stage, rec.taskId); local[x.stage] = { ...(local[x.stage] || {}), auditConv: null }; }
    }
    const attempts = (local[x.stage].attempts || 0);
    if (attempts >= maxAttempts) {
      log(`✗ ${branch}／${STAGE_LABEL[x.stage]}：已試 ${attempts} 次仍未全 PASS（未審：${x.pending.join('、')}）→ 交回原對話`);
      branchLog(branch, `自動審計重試耗盡（${attempts} 次），未審：${x.pending.join('、')}，交回原對話處理`);
      if (!DRY) {
        markAuditStale(branch, x.stage);
        pingContinue(branch, true);
        local[x.stage] = { ...local[x.stage], status: 'gaveUp', at: new Date().toISOString() };
        saveState(st);
      }
      continue;
    }
    const task = { id: `af${Date.now().toString(36)}`, stage: x.stage, codes: batch };
    // 2026-12-31（用戶定，T/Z/R/G 全系列）：改為「原對話批審」——唔再新開審計會話。
    // 生成完成即由 continueWatch 在原對話發「继续」，一次過審全部未審鏡（2026-12-31 用戶改：唔再每批 5 鏡）、落檔自動接落去。
    // 原因：doubao CLI 單實例，一鏡一會話排到 20 小時；而原對話本身已有全部上下文（劇本、台詞、上次 FAIL 原因），審得更準。
    // 保留 --spawnAudit 作兜底（原對話長期無人回覆時才用）。
    if (!args.spawnAudit) {
      log(`· ${branch}／${STAGE_LABEL[x.stage]}：原對話批審模式（一次過審全部未審鏡、不分批）→ 交 continueWatch 在原對話發「继续」，本輪唔新開審計會話`);
      continue;
    }
    log(`→ ${branch}／${STAGE_LABEL[x.stage]}：本輪起 ${batch.length}/${freeCodes.length} 鏡（${batch.join('、')}；證據齊 ${readyCodes.length}/${x.pending.length}）→ 起審計會話 ${task.id}（第 ${attempts + 1} 次）`);
    const res = spawnAuditAgent(branch, x.stage, batch, task);
    if (res) {
      local[x.stage] = { sig: sigNow, status: 'spawned', at: res.spawnedAt || new Date().toISOString(), attempts: attempts + 1, taskId: task.id, codes: batch, auditConv: res.auditConv || null };
      if (!DRY) saveState(st);
    } else {
      local[x.stage] = { ...(local[x.stage] || {}), sig: sigNow, status: 'spawnFailed', at: new Date().toISOString(), attempts: attempts + 1, codes: batch, auditConv: null };
      log(`⚠ ${branch}／${STAGE_LABEL[x.stage]}：起唔到審計會話（CLI 單實例忙）→ 退避 15 分鐘`);
      if (!DRY) saveState(st);
    }
  }
}

function cmdScan() {
  const quietMs = (Number(args.quiet) || 600) * 1000;
  const maxAttempts = Number(args.maxAttempts) || 2;
  const branches = args.folder ? [resolve(String(args.folder))] : registeredBranches();
  if (!branches.length) { log('[autoFinish] 沒有已登記分支'); return; }
  // 2026-12-31 修：scan 內要逐鏡 spawn（一個 40–120 秒），一次可以行十幾分鐘；
  // 計劃任務每 2 分鐘又起一個 → 多個 scan 疊住跑，會重複起審計。加單實例鎖。
  const lockFile = join(TELA_HOME, 'state', 'autoFinish', 'scan.lock');
  try {
    if (existsSync(lockFile)) {
      const lk = readJson(lockFile) || {};
      const age = Date.now() - (Date.parse(lk.at || '') || 0);
      let alive = false;
      if (lk.pid) { try { process.kill(Number(lk.pid), 0); alive = true; } catch { alive = false; } }
      if (alive && age < 45 * 60 * 1000) { log(`[autoFinish] 上一個 scan（pid ${lk.pid}，${Math.round(age / 60000)} 分鐘前）仍在跑 → 跳過本輪`); return; }
    }
    ensureDir(join(TELA_HOME, 'state', 'autoFinish'));
    writeFileSync(lockFile, JSON.stringify({ pid: process.pid, at: new Date().toISOString() }), 'utf8');
  } catch (e) { log(`⚠ scan 鎖處理失敗（繼續跑）：${e.message}`); }
  try {
  const st = loadState();
  for (const b of branches) {
    if (!existsSync(join(b, 'T-007'))) continue;
    // 2026-12-30：先做 job 結果回寫（job 已完成但狀態卡住／整段超分未切鏡）→ 再判斷待審
    if (!DRY) {
      const rc = runNode(RECONCILE_QUEUE, ['--folder', b, '--quiet'], 300000);
      const line = (rc.out || '').split(/\r?\n/).find((l) => l.startsWith('RECONCILE'));
      if (line && !/"changes":0\}/.test(line)) {
        log(`  回寫：${line.replace('RECONCILE ', '')}`);
        // 2026-12-31 r49（缺口 6）：一有回寫（孤兒 job 回寫 done／重設審計 pending／母版過期）即刻叫 continueWatch 評估一次，唔使等下一分鐘巡邏。
        pingContinue(b);
      }
    }
    try { scanBranch(b, quietMs, maxAttempts, st); } catch (e) { log(`✗ ${b}：${e.message}`); }
  }
  // 審計已落檔即收會話（唔再等母版合併才觸發；FAIL 結論亦同樣收口）
  if (!DRY) {
    const rr = runNode(AUDIT_SESSION, ['reap'], 240000);
    const last = (rr.out || '').trim().split(/\r?\n/).filter(Boolean).slice(-1)[0] || '';
    if (last) log(`  ${last}`);
  }
  if (!DRY) saveState(st);
  } finally {
    try { if (existsSync(lockFile)) { const lk = readJson(lockFile) || {}; if (Number(lk.pid) === process.pid) unlinkSync(lockFile); } } catch {}
  }
}

function cmdStatus() {
  const st = loadState();
  const branches = registeredBranches();
  console.log(`狀態檔：${STATE_FILE}`);
  for (const b of branches) {
    const local = st.branches[b] || {};
    const items = evaluateBranch(b);
    console.log(`\n${b}`);
    for (const x of items) {
      if (!x.done) continue;
      const tag = x.unfinished ? '生成中' : (x.pending.length ? `待審 ${x.pending.join('、')}` : '審計全 PASS');
      const master = x.masterStale ? '母版需重拼' : '母版 OK';
      const rec = local[x.stage];
      console.log(`  [${STAGE_LABEL[x.stage]}] ${x.done}/${x.total}｜${tag}｜${master}${rec ? `｜代理狀態 ${rec.status}${rec.attempts ? `×${rec.attempts}` : ''}${rec.at ? ` @${rec.at}` : ''}` : ''}`);
    }
  }
}

function cmdReset() {
  const b = resolve(String(args.folder || ''));
  const st = loadState();
  delete st.branches[b];
  saveState(st);
  console.log(`[autoFinish] 已清 ${b} 的自動審計記錄`);
}

switch (cmd) {
  case 'scan': cmdScan(); break;
  case 'status': cmdStatus(); break;
  case 'reset': cmdReset(); break;
  default: console.error(`未知指令：${cmd}`); process.exit(1);
}
