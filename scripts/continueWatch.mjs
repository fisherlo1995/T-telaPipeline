#!/usr/bin/env node
// continueWatch.mjs — TELA 對話時限「繼續」監控（2026-12-26 用戶定）
//
// 用途（2026-12-31 用戶定案，全自動鏈路）：
//   TELA 影片生成（T-007 一采／二采／超分）可能超過豆包對話約 2 小時時限。
//   每個生成對話（分支）配一個自己的監控腳本（<分支>/T-007/continue-watch.cmd）＋設定（T-007/continueWatch.json）：
//   1) 對話開始生成時 register：綁定 分支目錄 ↔ 原對話 conversationId（換咗對話就要重新 register）。
//   2) `run --all` 每隔幾分鐘跑，只做一件事——**某階段全部鏡頭真正出片（shotReallyProduced）→ 在原對話發一次「继续」＋簡短完成摘要**（例：「继续，一采 A13、A28 已生成完成。」）：
//       之後由 T-telaPipeline 技能喺原對話內全自動接手：
//       ・T-008 審計 → 全 PASS → 直接發帶鏡號副本＋審計報告；
//       ・有 FAIL → 按審計報告改上游 → shotQueue --force 重抽 → 重抽出片後指紋改變 → 腳本自動再發一次「继续」。
//       - 判重：signature = <階段>-hash(鏡號|jobId|幀數|finishedAt)，同一簽名只發一次；
//         訊息＝「继续」＋階段／已完成鏡頭摘要；同一批多個階段完成會合併成一條（例：「继续，二采 A21–A24，超分 A2、A21–A24 已生成完成。」）；
//         唔發任何交付提示／stall 提示。
//       - 2027-01-02 用戶定：允許受控打斷原對話正在跑的 turn，但同一簽名／同一批完成只投遞一次，不重複發；
//         訊息是否已送達（delivered）與 turn 是否成功（execStatus）分開記錄——已送達就算 CLI 被打斷／internal_error 都永久按簽名去重。
//       - 生成未完成（有任何鏡未真正出片）→ 不發；已送達過 → 不重發。
//       - 2027-01-02 用戶定：只認 TELA 生成（一采／二采／超分）完成；拼接母版、劇本審計版、T-009 完整成片完成唔會觸發「继续」；
//         亦唔會因空轉缺口／審計／母版狀態而自動補發「继续」。
//       - 同一簽名連續 3 次送達失敗（auth_unavailable／CLI 從未啟動）→ 停手等人工介入；不會阻塞其他簽名。
//      → 呼叫官方豆包 CLI：doubao --resume <conversationId> -p "<继续合併訊息>"
//   3) 絕不重抽、不改提示詞、不 approve、不上傳、不刪檔；只會喺有「未送達的新完成批次」時，受控終止同一原對話舊 --resume turn 再發一次；判重唔靠母版 sha。
//
// 用法：
//   node continueWatch.mjs register --folder "<分支>" --conv <conversationId> [--title "片名"] [--interval 1] [--quiet 180] [--prompt "继续"] [--workdir "<目錄>"] [--permission-mode always_allow] [--started-at "<ISO>"]
//   node continueWatch.mjs touch    --folder "<分支>" [--started-at "<ISO>"]     # 新一輪對話開始，重設 2 小時計時
//   node continueWatch.mjs status   [--folder "<分支>"] [--all]
//   node continueWatch.mjs list
//   node continueWatch.mjs run      [--folder "<分支>"] [--all] [--dry-run] [--force]
//   node continueWatch.mjs unregister --folder "<分支>"
//   node continueWatch.mjs reset-sent --folder "<分支>"                         # 清 sent 記錄（同一 signature 可再發）
//
// 狀態／日誌：
//   <分支>/T-007/continueWatch.json    該對話的監控設定、sent 記錄、lastCheck
//   <分支>/T-007/continue-watch.cmd    該對話專屬監控腳本（run --folder）
//   <分支>/T-007/continueWatch.<at>.log  每次發送獨立嘅 CLI stdout/stderr（舊 continueWatch.log 係舊版共用日誌）
//   <TELA_HOME>/state/continueWatch/registry.json   全域登記表（run --all 用）
//   <TELA_HOME>/state/continueWatch/watch.log       每輪 run 摘要

import {
  existsSync, mkdirSync, readFileSync, writeFileSync, statSync, appendFileSync,
  readdirSync, unlinkSync, openSync, readSync, closeSync, renameSync, rmSync, realpathSync,
} from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createHash } from 'node:crypto';
import { spawn, execFileSync, spawnSync } from 'node:child_process';
import { reapHungCli } from './cliWatchdog.mjs';
import { telaActiveJobs as telaActiveJobsShared, telaJobIndex, describeActiveJobs } from './telaActivity.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const RECONCILE = join(here, 'reconcileQueue.mjs');
const STAGES_WATCH = ['first', 'second', 'upscale'];
const IGNORE_NAMES = new Set(['continuewatch.json', 'continuewatch.log', 'continue-watch.cmd']);

function parseArgs(argv) {
  const out = {};
  const list = [...argv];
  while (list.length) {
    const item = list.shift();
    if (!item.startsWith('--')) { if (!out._cmd) out._cmd = item; continue; }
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
const cmd = args._cmd || 'status';

function nowMs() { return process.env.CONTINUE_WATCH_FAKE_NOW ? Date.parse(process.env.CONTINUE_WATCH_FAKE_NOW) : Date.now(); }
function nowIso() { return new Date(nowMs()).toISOString(); }
function readJson(file) { try { return JSON.parse(readFileSync(file, 'utf8')); } catch { return null; } }

// 原子寫：先寫 .tmp 再 rename。避免斷電／藍屏時留下「檔案長度正確但內容全 0」的設定檔
// （2026-12-30 事故：4 個分支的 continueWatch.json 全變成 NUL，監控等於失效）
// 2026-12-31 r48（用戶：「已經過期的必須要有標注，以免之後重複發生問題」）：
// hold 過期唔可以一聲唔響就靜靜失效——之後有人見到舊 hold 檔，會分唔清「仲封住」定「已解封」，
// 又或者以為從未封過而重複去審作廢片。過期即寫 expiredAt／expiredNote 留痕（冪等，只寫一次）。
function markHoldExpired(file, holdObj, nowMs) {
  if (!holdObj || holdObj.expiredAt) return false;
  const until = Date.parse(holdObj.until || '') || 0;
  if (!until || nowMs < until) return false;
  try {
    writeJsonAtomic(file, {
      ...holdObj,
      expiredAt: new Date(nowMs).toISOString(),
      expiredNote: '已經過期·已失效（自動審計與「继续」通知恢復；但階段若已標 voided，仍然唔會去審／唔會拼母版）',
    });
    return true;
  } catch { return false; }
}

function writeJsonAtomic(file, value) {
  const tmp = `${file}.${process.pid}.${Date.now()}.tmp`;
  try {
    writeFileSync(tmp, JSON.stringify(value, null, 2), 'utf8');
    renameSync(tmp, file);
  } catch (e) {
    try { rmSync(tmp, { force: true }); } catch {}
    throw e;
  }
}
function ensureDir(dir) { if (!existsSync(dir)) mkdirSync(dir, { recursive: true }); }
function sha256File(file) { return createHash('sha256').update(readFileSync(file)).digest('hex'); }

// ── 路徑解析 ──────────────────────────────────────────────────────────────
const homeCandidates = [process.env.TELA_PIPELINE_HOME, 'D:\\Los-TELA-WebUI-Windows', resolve(here, '..', '..', '..')].filter(Boolean);
const TELA_HOME = homeCandidates.find((p) => existsSync(join(p, 'skills'))) || resolve(here, '..', '..', '..');
const STATE_DIR = process.env.TELA_CONTINUE_STATE_DIR || join(TELA_HOME, 'state', 'continueWatch');
const REGISTRY_FILE = join(STATE_DIR, 'registry.json');
const WATCH_LOG = join(STATE_DIR, 'watch.log');
const LOCK_FILE = join(STATE_DIR, 'watch.lock');

// 豆包 CLI 入口（官方 @bytedance/doubao-cli：scripts/run.cjs）
const CLI_ENTRY_CANDIDATES = [
  process.env.DOUBAO_CLI_ENTRY,
  join(dirname(process.execPath), 'node_modules', '@bytedance', 'doubao-cli', 'scripts', 'run.cjs'),
  'C:\\Users\\USER\\AppData\\Local\\Doubao\\User Data\\sandbox_runtime\\bases\\443d029cf52a32ab98529bf54f395ce1\\node\\node_modules\\@bytedance\\doubao-cli\\scripts\\run.cjs',
].filter(Boolean);
function cliEntry() {
  const p = CLI_ENTRY_CANDIDATES.find((x) => existsSync(x));
  if (!p) throw new Error('找不到豆包 CLI 入口（@bytedance/doubao-cli/scripts/run.cjs），可用 DOUBAO_CLI_ENTRY 指定');
  return p;
}

// shotPlanLib（審計 PASS 統計用，找不到就略過）
let lib = null;
try {
  const libCandidates = [
    resolve(here, 'shotPlanLib.mjs'),
    resolve(here, '..', 'scripts', 'shotPlanLib.mjs'),
  ];
  const libPath = libCandidates.find((p) => existsSync(p));
  if (libPath) lib = await import(pathToFileURL(libPath).href);
} catch { lib = null; }

function stageLabel(s) {
  if (s === 'final') return '完整成片';
  if (s === 'script') return '劇本審計版（Step 1Z）';
  if (s === 'facefix') return '人脸修复';
  if (s === 'temporal') return '残影修复';
  return lib?.STAGE_LABEL?.[s] || s;
}

// 2027-01-01 用戶定：生成完成嘅「继续」訊息要有簡短摘要（例：「继续，一采 A13、A28 已生成完成。」），
// 唔再只發兩個字。鏡號用區間壓縮（A1–A13、A23–A29），避免一次過列 20+ 個鏡號太長。
function compactShotCodes(codes) {
  const list = [...new Set((codes || []).map((c) => String(c || '').trim()).filter(Boolean))];
  if (!list.length) return '';
  const items = [];
  const groups = new Map();
  for (const code of list) {
    const m = /^([A-Za-z_]*)(\d+)$/.exec(code);
    if (!m) { items.push({ raw: code }); continue; }
    const prefix = m[1];
    if (!groups.has(prefix)) {
      const g = { prefix, nums: [] };
      groups.set(prefix, g);
      items.push(g);
    }
    groups.get(prefix).nums.push(Number(m[2]));
  }
  const parts = [];
  for (const it of items) {
    if (it.raw) { parts.push(it.raw); continue; }
    const nums = [...new Set(it.nums)].sort((a, b) => a - b);
    let i = 0;
    while (i < nums.length) {
      let j = i;
      while (j + 1 < nums.length && nums[j + 1] === nums[j] + 1) j += 1;
      const start = nums[i], end = nums[j];
      if (j - i >= 2) parts.push(`${it.prefix}${start}–${it.prefix}${end}`);
      else if (j - i === 1) { parts.push(`${it.prefix}${start}`); parts.push(`${it.prefix}${end}`); }
      else parts.push(`${it.prefix}${start}`);
      i = j + 1;
    }
  }
  return parts.join('、');
}

function extraJobTag(cand) {
  if (!cand?.extraJob) return '';
  const jid = Array.isArray(cand.jobIds) && cand.jobIds[0] ? String(cand.jobIds[0]).slice(0, 8) : '';
  return [cand.label, jid ? `job ${jid}` : ''].filter(Boolean).join(' ');
}

function continuePromptFor(cfg, cand) {
  const base = String(cfg?.prompt || '继续');
  if (!cand) return base;
  const stage = cand.stage;
  const label = stageLabel(stage);
  let detail = '';
  if (stage === 'final') {
    detail = '完整成片已生成完成';
  } else if (stage === 'script') {
    detail = `${label}已生成完成`;
  } else {
    const codes = compactShotCodes(cand.codes || []);
    if (codes) detail = `${label} ${codes} 已生成完成`;
    else if (Number.isFinite(Number(cand.doneCount)) && Number(cand.doneCount) > 0) detail = `${label} ${Number(cand.doneCount)} 个镜头已生成完成`;
    else detail = `${label}已生成完成`;
  }
  const tag = extraJobTag(cand);
  return tag ? `${base}，${detail}（${tag}）。` : `${base}，${detail}。`;
}

// 2027-01-02 用戶定：同一批多個階段完成要合併成一條「继续」訊息，唔好逐個階段分開發。
// 例：继续，二采 A21–A24，超分 A2、A21–A24 已生成完成。
function continuePromptForBatch(cfg, cands) {
  const base = String(cfg?.prompt || '继续');
  const list = (Array.isArray(cands) ? cands : (cands ? [cands] : [])).filter(Boolean);
  if (!list.length) return base;
  if (list.length === 1) return continuePromptFor(cfg, list[0]);
  const phrases = list.map((cand) => {
    const stage = cand.stage;
    if (stage === 'final') return '完整成片';
    const label = stageLabel(stage);
    if (stage === 'script') return label;
    const codes = compactShotCodes(cand.codes || []);
    if (codes) return `${label} ${codes}`;
    if (Number.isFinite(Number(cand.doneCount)) && Number(cand.doneCount) > 0) return `${label} ${Number(cand.doneCount)} 个镜头`;
    return label;
  });
  // 同類修復一次修多鏡時（例如残影修复 A5、A9／人脸修复 A5、A7），同一 label 合併成一句。
  const mergedPhrases = [];
  for (const p of phrases) {
    const prev = mergedPhrases[mergedPhrases.length - 1];
    const mPrev = prev && /^([^\s]+(?:修复))\s+(.+)$/.exec(prev);
    const mCur = /^([^\s]+(?:修复))\s+(.+)$/.exec(p);
    if (mPrev && mCur && mPrev[1] === mCur[1]) mergedPhrases[mergedPhrases.length - 1] = `${mPrev[1]} ${mPrev[2]}、${mCur[2]}`;
    else mergedPhrases.push(p);
  }
  const joined = mergedPhrases.join('，');
  const sep = list[list.length - 1].stage === 'final' ? '' : ' ';
  const tags = list.map(extraJobTag).filter(Boolean);
  const suffix = tags.length ? `（${tags.join('；')}）` : '';
  return `${base}，${joined}${sep}已生成完成${suffix}。`;
}
// 2026-12-31 修（用戶：「唔係唔可以發媒體卡，係當時檔案太大，移動端睇唔到；交付要留在原對話，由原對話發」）：
// 舊結論「CLI 只能發純文字、副本一律由控制台發」係錯的。真正原因係當年把成片直接發、檔案太大移動端打唔開。
// 現行正確做法（已驗證可用）：先把檔案複製到「本對話自己的 project_directory」，再用 RichMediaCard 發【本地絕對路徑】，
// 唔壓縮、唔只給路徑或連結。所以「完成 → 原對話收到『继续』→ 由原對話自己發帶鏡號副本＋報告」，唔再由控制台代發。
const DELIVER_RULE = '发送方式（必须照做）：① 先 manage_environment get_current 取【本对话】当前的 project_directory（每轮路径会变，旧路径移动端读不到）；② 把要发的 mp4 和报告复制进该目录；③ mp4 用 <RichMediaCard>{"refs":["<该目录下的本地绝对路径>"]} 发，报告用 present_files 发；④ 不要压缩（大文件照发），不要只给路径或链接，不要叫别的对话代发，不要假装已发。';
// 2026-12-31 用戶更正：唔係要「五項交付清單」一次過列晒，而係【到咗邊個階段就發嗰個階段嘅嘢】——
// 2027-01-01 新流程（v2.9.1）：需要停等用戶的只有 ① G 系列 Step 1Z 劇本審計版 ② Gate 1 一采（帶鏡號副本＋一采報告）
// ③ 最終預覽（超分帶鏡號副本 master_upscale_labeled.mp4 ＋ 帶 BGM 帶鏡號副本 T-009\final_master_labeled.mp4 ＋ 封面／報告一次過發）。
// 二采／超分＝自動關卡：生成完收到「继续」→ 原對話自動審計，全 PASS 就 shotConcat → 直接接落下階段（二采→超分→T-009），唔停等用戶。
// （以下 promptForStage 係舊版多段提示字串；decide() 現時生成完成用 continuePromptFor()／continuePromptForBatch() 產生「继续＋簡短完成摘要」，空轉缺口才用 cfg.prompt || '继续'，保留作參考。）
function promptForStage(cfg, stage) {
  const base = cfg.prompt || '继续';
  if (stage === 'script') {
    return cfg.promptScript
      || `${base}：台词审阅版已出（T-007\\delivery\\master_first_labeled.mp4，左上角带镜号；三栏台词表 node scripts\\g-dialogue-list.mjs "<branch>"）。请在【本对话】只把这一阶段的交付发给我：①这份台词审阅版（带镜号）；②三栏台词表。其他阶段（一采／二采／超分）的副本现在不要发，到该阶段完成时会再叫你。${DELIVER_RULE}然后给我台词审查结论：通过 / 逐条要改哪里；台词未通过前不要进 T-008／二采。`;
  }
  const label = stage === 'first' ? '一采' : stage === 'second' ? '二采' : stage === 'upscale' ? '超分' : '完整成片';
  const file = stage === 'final' ? 'T-009\\final_master_labeled.mp4' : `T-007\\delivery\\master_${stage}_labeled.mp4`;
  const report = stage === 'final' ? 'T-009\\bgmCoverReport.md' : `T-008\\gate\\${stage}\\gateReport.md`;
  return cfg.promptStage
    || `${base}：${label}审计已完成（全部镜 T-008 审计 PASS）、母版已拼好（${file}，左上角带镜号；干净母版不外发）。请在【本对话】把这一阶段的交付发给我：①带审计镜号的视频副本（带镜号副本）${file}；②审计报告 ${report}（＋1–3 份代表 auditReport.html）。其他阶段的副本不要发（下一阶段完成时系统会再发一次「继续」）。${DELIVER_RULE}发齐后请给该阶段的验收结论与下一步指示。`;
}
// 階段目錄：一律使用 T 前綴（T-007／T-009）
function stageDir(branch) { return join(branch, 'T-007'); }
function finalDir(branch) { return join(branch, 'T-009'); }
function cfgFile(branch) { return join(stageDir(branch), 'continueWatch.json'); }
function cmdFile(branch) { return join(stageDir(branch), 'continue-watch.cmd'); }
function branchLog(branch) { return join(stageDir(branch), 'continueWatch.log'); }

function loadRegistry() {
  const r = readJson(REGISTRY_FILE) || {};
  r.version = r.version || 1;
  r.branches = Array.isArray(r.branches) ? r.branches : [];
  return r;
}
function saveRegistry(r) { ensureDir(STATE_DIR); writeJsonAtomic(REGISTRY_FILE, r); }
function registerBranch(branch) {
  const r = loadRegistry();
  const key = branch.toLowerCase();
  if (!r.branches.some((b) => String(b).toLowerCase() === key)) r.branches.push(branch);
  saveRegistry(r);
}
function unregisterBranch(branch) {
  const r = loadRegistry();
  const key = branch.toLowerCase();
  r.branches = r.branches.filter((b) => String(b).toLowerCase() !== key);
  saveRegistry(r);
}
function allBranches() {
  const r = loadRegistry();
  return [...new Set(r.branches.map((b) => resolve(b)))];
}

// ── 檔案活動（quiet 判斷）────────────────────────────────────────────────
function latestActivityMs(branch) {
  let latest = 0;
  const walk = (dir, depth) => {
    if (depth > 4 || !existsSync(dir)) return;
    let entries;
    try { entries = readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const e of entries) {
      const p = join(dir, e.name);
      if (e.isDirectory()) { walk(p, depth + 1); continue; }
      if (!e.isFile()) continue;
      if (IGNORE_NAMES.has(e.name.toLowerCase())) continue;
      // 2026-12-31 修（漁兵衛「卡住」第三個根因）：原本連 T-008 的 auditFindings／證據圖／log 都算「檔案仍在活動」。
      // 即係審計代理一邊做、quiet 計時一邊被重置 → 「继续」永遠發唔出，原對話就係咁卡住。
      // 只認真正嘅生成產物（.mp4），審計證據一律唔計。
      if (!/\.mp4$/i.test(e.name)) continue;
      try { const m = statSync(p).mtimeMs; if (m > latest) latest = m; } catch {}
    }
  };
  for (const sub of ['T-007', 'T-008', 'T-009']) walk(join(branch, sub), 0);
  return latest;
}

// ── 階段完成判定 ─────────────────────────────────────────────────────────
// 2026-12-31 r48（用戶：「真的生成，完成時才發送」）：`status==='done'` 唔夠——作廢片會留在同一路徑、
// 舊 done 記錄亦會殘留。額外用兩個客觀事實交叉核對：
//   ①該鏡 jobId 對應的 job 已經 completed，且片段 mtime 唔早於 job 完成時間（容 10 分鐘）
//   ②狀態唔係 voided（作廢標注，見 scripts/stageState.mjs）
// 任何一項唔過就當「未真正出片」，唔計入 done，亦唔會發「继续」。
const STALE_TOLERANCE_MS = 10 * 60 * 1000;
function shotReallyProduced(info, jobIdx) {
  if (!info || info.status !== 'done' || !info.file || !existsSync(info.file)) return { ok: false, why: info?.status === 'voided' ? '已標作廢' : '未 done 或檔案不存在' };
  let mtime = 0;
  try { mtime = statSync(info.file).mtimeMs; } catch { return { ok: false, why: '檔案讀不到' }; }
  const jobId = String(info.jobId || info.segmentJobId || '').replace(/-/g, '').toLowerCase().slice(0, 8);
  if (!jobId) return { ok: true, mtime };
  const job = jobIdx.get(jobId);
  if (!job) return { ok: true, mtime };                       // 舊資料無 job 記錄，唔強判
  const jst = String(job.status || '');
  const jerr = String(job.error || '');
  // 2027-01-01 修（爆炸 A5 r110 事故）：TELA 輸出已 100% 落盤，但 jobs.json rename EPERM 令 job 被標 failed。
  // 呢類「已出片、只係持久化失敗」嘅 job 唔可以當未生成，否則 continueWatch 永遠 20/21 唔發「继续」。
  const persistFailedButProduced = jst === 'failed'
    && Number(job.progress) >= 100
    && /persist job history|EPERM|EBUSY/i.test(jerr);
  if (jst !== 'completed' && !persistFailedButProduced) return { ok: false, why: `job ${jobId} ${jst}（仲未生成完）` };
  // 關鍵：用 startedAt 而**唔係** finishedAt 做下界。一個 job 可以一次出多鏡（整段 --force／storyboard），
  // 第一鏡的 mtime 一定早於 job 完成時間成半個鐘以上；攞 finishedAt 比會誤判好片做舊片。
  // 舊批作廢片一定早於本 job 的 startedAt（容差 10 分鐘，防時鐘／時區／寫盤順序差異）。
  if (job.startedAt && mtime + STALE_TOLERANCE_MS < job.startedAt) {
    return { ok: false, why: `片段早於 job ${jobId} 開始時間（係上一批舊片）` };
  }
  return { ok: true, mtime };
}

function evaluateStage(branch, state, stage) {
  const items = state.items || [];
  const total = items.length;
  if (!total) return { complete: false, stage, total: 0, reason: 'shotQueue 無鏡頭' };
  const jobIdx = telaJobIndex();
  let done = 0, pass = 0, latestShotMs = 0, sumFrames = 0;
  const sigParts = [];
  for (const it of items) {
    const info = it.stages?.[stage] || {};
    const f = info.file;
    const real = shotReallyProduced(info, jobIdx);
    if (real.ok && f && existsSync(f)) {
      done += 1;
      latestShotMs = Math.max(latestShotMs, real.mtime || 0, Date.parse(info.finishedAt || '') || 0);
      sigParts.push([it.code, info.jobId || '', info.frames ?? '', info.finishedAt || ''].join('|'));
      sumFrames += Number(info.frames) || 0;
      try { if (lib?.shotAuditPassed?.(branch, it.code, stage)) pass += 1; } catch {}
    }
  }
  const base = { stage, total, done, pass };
  if (done !== total) return { ...base, complete: false, reason: `鏡頭 ${done}/${total} 真正出片` };
  // 2026-12-31 修（用戶：「审计完成后，需要在原对话中发送继续审计已完成…」）：
  // 「完成」一定要全部鏡 T-008 PASS——舊版只睇 done==total＋母版存在／夠新，就算有鏡審計 FAIL 都會
  // 當 complete 發「已审完并全部 PASS」；加硬閘：pass !== total 一律未完成（交返 stall 分支去催審計／重抽）。
  if (pass !== total) return { ...base, complete: false, reason: `審計未全 PASS（${pass}/${total}）` };
  const master = join(stageDir(branch), `master_${stage}.mp4`);
  if (!existsSync(master)) return { ...base, complete: false, reason: '母版未重拼（master 不存在）' };
  let masterMtime = 0, sha = '';
  try { masterMtime = statSync(master).mtimeMs; sha = sha256File(master); } catch { return { ...base, complete: false, reason: '母版讀取失敗' }; }
  if (masterMtime + 3000 < latestShotMs) return { ...base, complete: false, reason: '母版早於最後鏡頭（未重拼）' };
  // 2026-12-31 修（用戶問「為什麼發完又發继续」）：簽名只用「階段＋鏡頭集指紋」。
  // 原本簽名含 masterSha → shotConcat 每重拼一次 sha 都變（拼接非確定），
  // 於是同一批鏡、同一個母版內容會被當成「新事件」連發（g15 19:05/19:07/19:09/19:13 連發 4 次）。
  // masterSha 仍記錄在 sent[].masterSha，供 Gate／approve 比對，但唔再參與判重。
  const sig = `${stage}-${createHash('sha256').update(sigParts.join('\n')).digest('hex').slice(0, 10)}`;
  const ds = readJson(join(stageDir(branch), 'deliveryState.json'));
  const rec = ds?.deliveries?.[stage];
  // 2026-12-31 修（用戶「成片都交咗仲發继续」）：shotConcat 拼接非確定性，同一個鏡頭集重拼一次
  // master sha 就變；舊判定「rec.sha256 === sha」一旦唔等就當未交付 → 又發一次「继续」＋再交付一次副本。
  // 改為：sha 相同**或**交付記錄的總幀數＝本階段鏡頭幀數總和（同一批鏡、同一時長）即算已交付。
  const recFramesOk = !!(rec && Number(rec.frames) && sumFrames && Number(rec.frames) === sumFrames);
  if (rec && (rec.sha256 === sha || recFramesOk)) {
    return { ...base, complete: true, delivered: true, stage, master, sha, masterMtime, signature: sig };
  }
  return { ...base, complete: true, delivered: false, stage, master, sha, masterMtime, signature: sig };
}

// ── 「TELA 生成完」判定（2026-12-31 用戶定：腳本唯一職責＝生成完 → 原對話發一次「继续」）──
// 只睇「該階段全部鏡頭真正出片」（shotReallyProduced）——唔理審計結果：
// 審計同之後嘅一切由原對話按 T-telaPipeline 技能全自動處理（全 PASS → 拼母版＋發帶鏡號副本＋報告；
// 有 FAIL → 按 auditReport 改上游 → shotQueue --force 重抽）。
// 簽名＝「階段＋鏡頭集指紋」（同 evaluateStage 同一條 sigParts），重抽出片後指紋變 → 當新一次「生成完」再發。
function evaluateGenComplete(branch, state, stage) {
  const items = state.items || [];
  const total = items.length;
  if (!total) return { genDone: false, stage, total: 0, done: 0, reason: 'shotQueue 無鏡頭' };
  const jobIdx = telaJobIndex();
  let done = 0, latestShotMs = 0, sumFrames = 0;
  let pendingAudit = 0;
  const pendingCodes = [];
  const pendingTemporalCodes = [];
  const temporalRepairJobIds = [];
  let latestJobId = '';
  let latestJobAt = -1;
  const sigParts = [];
  for (const it of items) {
    const info = it.stages?.[stage] || {};
    const real = shotReallyProduced(info, jobIdx);
    const f = info.file;
    if (real.ok && f && existsSync(f)) {
      done += 1;
      latestShotMs = Math.max(latestShotMs, real.mtime || 0, Date.parse(info.finishedAt || '') || 0);
      sigParts.push([it.code, info.jobId || '', info.frames ?? '', info.finishedAt || ''].join('|'));
      sumFrames += Number(info.frames) || 0;
      const normJob = String(info.jobId || '').replace(/-/g, '').toLowerCase().slice(0, 8);
      const jobAt = Date.parse(info.finishedAt || '') || 0;
      if (normJob && (jobAt >= latestJobAt)) { latestJobAt = jobAt; latestJobId = normJob; }
      const isTemporal = String(info.repair?.kind || '') === 'temporalUpscaler';
      if (isTemporal && normJob) temporalRepairJobIds.push(normJob);
      // 2027-01-01 用戶定：同一階段分咗文戲／武戲兩批生成時，邊批先完成就先發「继续」做審計，唔使等另一批。
      // 待審計＝真出片且 reconcile 已標審計 pending 嘅鏡；簽名用「全部已出片鏡」而唔係待審計集，
      // 咁原對話開始審計、audit.status 由 pending 變 done 都唔會令簽名變 → 同一批只發一次。
      if (String(info.audit?.status || '').toLowerCase() === 'pending') {
        pendingAudit += 1;
        pendingCodes.push(it.code);
        if (isTemporal) pendingTemporalCodes.push(it.code);
      }
    }
  }
  const base = { stage, total, done, pendingAudit, pendingCodes, pendingTemporalCodes, temporalRepairJobIds, latestJobId, latestShotMs, sumFrames };
  if (done !== total) {
    // 部分完成批次：有已出片但仍未審計嘅鏡（例如孫悟空文戲 20 鏡 done、武戲 7 鏡仲 running）
    if (done > 0 && pendingAudit > 0) {
      const batchSig = `${stage}-batch-${createHash('sha256').update(sigParts.join('\n')).digest('hex').slice(0, 10)}`;
      return { ...base, genDone: false, genBatch: true, signature: batchSig, reason: `已完成批次 ${done}/${total} 真正出片（${pendingAudit} 鏡待審計；其餘 ${total - done} 鏡未出片）→ 先發「继续」審計已完成部分` };
    }
    return { ...base, genDone: false, reason: `鏡頭 ${done}/${total} 真正出片` };
  }
  const sig = `${stage}-${createHash('sha256').update(sigParts.join('\n')).digest('hex').slice(0, 10)}`;
  return { ...base, genDone: true, signature: sig };
}

// ── 空轉缺口判定（2026-12-30 用戶定）──────────────────────────────────────
// 背景事故：重抽鏡出片後，若無人做 T-008 審計、母版就永遠不會重拼；而母版未完成時 continueWatch 不發「继续」，
// 結果「全部鏡頭已 done 但審計／母版未完成、又無任何進程」＝項目永久空轉，用戶收不到任何 Gate 通知。
// 缺口判定：某階段全部鏡頭 done，但（a）有鏡頭審計未 PASS 或（b）母版不存在／早於最後鏡頭，且該分支無生成進程、檔案靜止 → 發一次「继续」叫原對話自己續做審計／重拼／交付。
function evaluateStall(branch, state, stage, cfg) {
  const items = state.items || [];
  const total = items.length;
  if (!total) return { stalled: false, reason: 'shotQueue 無鏡頭' };
  const jobIdx = telaJobIndex();
  // 2026-12-31 r50 修：階段完全未開始（全部鏡 pending、冇 file／冇 jobId，例如二采未完成／未開始嘅超分）唔算「空轉缺口」——
  // 之前會把 32 個未開始嘅超分鏡當成「片段過期／作廢」發「继续」叫原對話重抽（g15 15:49 誤發）。
  const started = items.some((it) => {
    const info = it.stages?.[stage] || {};
    return (info.status && info.status !== 'pending') || info.file || info.jobId;
  });
  if (!started) return { stalled: false, reason: `${stageLabel(stage)}階段未開始（全部 pending）→ 唔算缺口` };
  let latestShotMs = 0;
  const pendingAudit = [];
  const failedAudit = [];
  const badShots = [];
  const notProduced = [];
  for (const it of items) {
    const info = it.stages?.[stage] || {};
    const real = shotReallyProduced(info, jobIdx);
    let clipMs = 0;
    try { if (info.file) clipMs = statSync(info.file).mtimeMs; } catch {}
    let verdict = 'pending';
    try {
      if (lib?.shotAuditPassed && lib.shotAuditPassed(branch, it.code, stage)) verdict = 'pass';
    } catch {}
    if (verdict !== 'pass') {
      // 2026-12-31 修（爆炸一采卡死根因）：舊版 pendingAudit = 所有非 PASS 的鏡 →
      // 已審但 verdict FAIL 嘅鏡永遠霸住「本批 5 個」名額 → 簽名（由本批鏡號算出）永遠唔變 →
      // sentHas() 咬住「已發過」→ 系統永遠唔再發「继续」，後面未審嘅鏡永遠冇人審。
      // 新規則：分清楚「未審（無 findings 或 findings 早過條片＝舊結論）」同「已審 FAIL（要重抽）」——
      // FAIL 移出本批，另行催重抽；pendingAudit 只保留真・未審嘅鏡，咁本批落檔後簽名必變，自然接下一批。
      // 鐵律（同 reconcileQueue 規則 4 一致）：結論必須「對得住當前這條片」——findings mtime 早過片 mtime 一律當舊結論、唔算已審。
      let v = '';
      let fMs = 0;
      try {
        const suffix = stage === 'second' ? '_second' : stage === 'upscale' ? '_upscale' : '';
        const f = join(resolve(branch), 'T-008', 'shots', `${it.code}${suffix}`, 'auditFindings.json');
        if (existsSync(f)) { const d = readJson(f) || {}; v = String(d.verdict || ''); fMs = statSync(f).mtimeMs; }
      } catch {}
      const fresh = fMs && (!clipMs || fMs + 2000 >= clipMs);
      const ast = String(info.audit?.status || '').toLowerCase();
      const av = String(info.audit?.verdict || '');
      if (fresh && (/FAIL/i.test(v) || ast === 'failed' || /FAIL/i.test(av))) verdict = 'fail';
    }
    if (!real.ok) {
      // 2026-12-31 r51（用戶定）：「片段過期／作廢 → 重抽」只准用喺**已做過 T-008 審計**嘅鏡。
      // 未審計嘅鏡（無 findings／findings 早過條片＝未有結論）唔准當過期／作廢叫重抽：
      //  ・已審 FAIL 而片未出／片係舊批 → 歸入 failedAudit（照「整理問題→改上游→重抽」流程）；
      //  ・從未審計（pending／running 未出片）→ 只記 notProduced，唔算缺口、唔發「過期重抽」。
      if (verdict === 'fail') { failedAudit.push(it.code); continue; }
      notProduced.push({ code: it.code, why: real.why });
      continue;
    }
    try { latestShotMs = Math.max(latestShotMs, clipMs, Date.parse(info.finishedAt || '') || 0); } catch {}
    if (verdict === 'pass') continue;
    if (verdict === 'fail') failedAudit.push(it.code); else pendingAudit.push(it.code);
  }
  const master = join(stageDir(branch), `master_${stage}.mp4`);
  const masterExists = existsSync(master);
  let masterMtime = 0;
  try { if (masterExists) masterMtime = statSync(master).mtimeMs; } catch {}
  const masterStale = !masterExists || masterMtime + 3000 < latestShotMs;
  if (!pendingAudit.length && !failedAudit.length && !masterStale && !badShots.length) {
    return {
      stalled: false,
      reason: notProduced.length
        ? `${stageLabel(stage)} 有 ${notProduced.length} 鏡未出片／未有 T-008 審計結論（未審計唔當過期作廢）→ 等出片，唔算缺口`
        : '無缺口',
    };
  }
  // 2026-12-31 r49（缺口 6：生成完要「即時」發繼續，唔好乾等 15 分鐘）：
  // 舊版 quietMs = cfg.stallQuietSeconds || 900（15 分鐘），渔兵衛／7715／女版悟空 config 仲寫死 900 →
  // 生成完成後要靜足 15 分鐘才發「继续」審計。其實下面已經有「無生成進程＋TELA 佇列無本分支 active job」兩重硬閘，
  // quiet 只係防寫盤中讀到半截檔嘅保險 → 改為預設 60 秒、上限 120 秒（config 寫 900 都會被壓到 120）。
  // 2026-12-31 r50：每 2 分鐘巡一次；reconcile 回寫後 mp4 mtime 保留 TELA 出片時間 → quiet 設 20 秒、上限 60 秒就已足夠（防寫盤半截檔）。
  let quietMs = (Number(cfg.stallQuietSeconds) || 20) * 1000;
  if (quietMs > 60000) quietMs = 60000;
  const lastAct = latestActivityMs(branch);
  if (!args.force && lastAct && nowMs() - lastAct < quietMs) {
    return { stalled: false, reason: `缺口仍在但檔案仍在活動（${Math.round((nowMs() - lastAct) / 1000)}s 前）→ 不發` };
  }
  const active = activeTelaProcesses(branch);
  if (active.length) return { stalled: false, reason: `缺口仍在但仍有生成進程（pid ${active.map((x) => x.pid).join(',')}）→ 不發` };
  // 2026-12-31：本地無進程 ≠ 沒在生成——job 提交後 server 端照跑；必查 TELA 佇列。
  const queued = telaActiveJobs(branch);
  if (queued.length) {
    return { stalled: false, reason: `缺口仍在但 TELA 佇列仍有本分支 job（${queued.map((x) => `${x.id.slice(0, 8)} ${x.status} ${x.progress ?? 0}%`).join('、')}）→ 仍在生成，不發` };
  }
  // 2026-12-31：stall 簽名同樣唔再含母版 mtime（每重拼一次就變 → 會重複催）。
  // 2026-12-31 用戶定（改）：**唔再分每批 5 鏡** —— 一次過審全部未審鏡。
  // 簽名仍然用「未審鏡號集」：全部落檔後未審清單變空 → 簽名變 → 自然接落去（重抽／母版）。
  const batch = [...pendingAudit];
  const badSig = badShots.map((b) => `${b.code}:${String(b.why).slice(0, 24)}`).join('/');
  const failSig = failedAudit.join(',');
  const sig = `stall-${stage}-${createHash('sha256').update(`${batch.join(',')}|${Math.round(latestShotMs)}|${badSig}|${failSig}`).digest('hex').slice(0, 10)}`;
  const parts = [];
  if (pendingAudit.length) parts.push(`${pendingAudit.length} 鏡未審計（${batch.join('、')}）`);
  if (failedAudit.length) parts.push(`${failedAudit.length} 鏡已審 FAIL 待重抽（${failedAudit.join('、')}）`);
  if (badShots.length) parts.push(`${badShots.length} 鏡片段過期／作廢（${badShots.map((b) => b.code).join('、')}）`);
  if (masterStale) parts.push(masterExists ? '母版早於最後鏡頭（未重拼）' : '母版不存在（未重拼）');
  return {
    stalled: true, stage, signature: sig, pendingAudit, failedAudit, batch, badShots, notProduced, masterStale, masterExists, latestShotMs, masterMtime, total,
    reason: `${stageLabel(stage)} ${total - notProduced.length}/${total} 已出片但${parts.join('、')}，且無生成進程 → 空轉缺口`,
  };
}

// ── G 系列 Step 1Z 劇本審計版（2026-12-30 用戶定）────────────────────────────
// G 系列首次一采＝「劇本／台詞審閱版」：`G-002/script.json` 的 `approval.status` 仍非 approved 時，
// 一采全鏡 done 後拼 `T-007\delivery\master_first_labeled.mp4`（帶鏡號）＋三欄台詞表，發原對話叫用戶審台詞。
// 呢個階段唔做 T-008、唔會產生 master_first 的 approve 記錄，所以舊版 continueWatch 完全唔認，
// G 項目完成劇本審計版後永遠收唔到「继续」——用戶要手動催。
function evaluateScriptReview(branch, state) {
  const g2 = join(branch, 'G-002', 'script.json');
  if (!existsSync(g2)) return null;
  const script = readJson(g2);
  if (!script) return null;
  const ap = script.approval;
  const status = String((ap && typeof ap === 'object' ? ap.status : ap) || 'pending').toLowerCase();
  if (status === 'approved') return { stage: 'script', skipped: true, complete: false, reason: '劇本已 approved（Step 1Z 已過，走 T-008 流程）' };
  const items = state.items || [];
  const total = items.length;
  let done = 0, latestShotMs = 0;
  for (const it of items) {
    const info = it.stages?.first || {};
    if (info.status === 'done' && info.file && existsSync(info.file)) {
      done += 1;
      try { latestShotMs = Math.max(latestShotMs, statSync(info.file).mtimeMs, Date.parse(info.finishedAt || '') || 0); } catch {}
    }
  }
  const labeled = join(stageDir(branch), 'delivery', 'master_first_labeled.mp4');
  const base = { stage: 'script', total, done };
  if (!existsSync(labeled)) return { ...base, complete: false, reason: '劇本審計版未出（delivery\\master_first_labeled.mp4 不存在）' };
  if (done !== total) return { ...base, complete: false, reason: `一采鏡頭 ${done}/${total} done（劇本審計版要全鏡）` };
  let m = 0, sha = '';
  try { m = statSync(labeled).mtimeMs; sha = sha256File(labeled); } catch { return { ...base, complete: false, reason: '劇本審計版讀取失敗' }; }
  if (m + 3000 < latestShotMs) return { ...base, complete: false, reason: '劇本審計版早於最後鏡頭（要重拼）' };
  return { ...base, complete: true, delivered: false, stage: 'script', master: labeled, sha, masterMtime: m, signature: `script1z-${sha.slice(0, 10)}` };
}

function jobCompletedInIndex(jobIdx, jobId) {
  const key = String(jobId || '').replace(/-/g, '').toLowerCase().slice(0, 8);
  if (!key) return false;
  const j = jobIdx?.get?.(key);
  if (!j) return false;
  const st = String(j.status || '').toLowerCase();
  if (st === 'completed') return true;
  return st === 'failed' && Number(j.progress) >= 100 && /persist job history|EPERM|EBUSY/i.test(String(j.error || ''));
}

// 2027-01-02 用戶定：任何 TELA job（包括唔經 shotQueue 嘅自訂子鏡批 telaGenerate draw --shotsFile）提交後
// 都唔准原對話守住個 turn 等；用 `continueWatch.mjs watch-job` 登記後，job 完成（可選 requireFile/requireText 等收集檔落地）
// 就同標準階段一樣自動喺原對話發一次「继续」。
function evaluateExtraJobs(cfg, state) {
  const extras = Array.isArray(cfg?.extraJobs) ? cfg.extraJobs : [];
  if (!extras.length) return [];
  const jobIdx = telaJobIndex();
  // 2027-01-02：如果呢個 jobId 已經寫入 shotQueue（或段階段），交由標準 evaluateGenComplete 通知，
  // 避免同一 job 同時以自訂 extra + 標準階段各發一次「继续」造成重複。
  const referenced = new Set();
  const addRef = (id) => { if (id) referenced.add(String(id).replace(/-/g, '').toLowerCase().slice(0, 8)); };
  for (const it of (state?.items || [])) {
    for (const st of Object.values(it.stages || {})) {
      addRef(st.jobId); addRef(st.pendingRetakeJobId); addRef(st.batchJobId); addRef(st.subshotJobId); addRef(st.segmentJobId);
    }
  }
  for (const seg of Object.values(state?.segmentStages || {})) {
    for (const st of Object.values(seg || {})) {
      addRef(st.jobId); addRef(st.pendingRetakeJobId); addRef(st.subshotJobId); addRef(st.segmentJobId);
    }
  }
  const out = [];
  for (const x of extras) {
    if (!x || x.disabled || !x.jobId) continue;
    const id = String(x.jobId).replace(/-/g, '').toLowerCase();
    if (referenced.has(id.slice(0, 8))) continue;
    const j = jobIdx.get(id.slice(0, 8));
    if (!j) continue;
    if (!jobCompletedInIndex(jobIdx, id)) continue;
    if (x.requireFile) {
      const rf = String(x.requireFile);
      if (!existsSync(rf)) continue;
      if (x.requireText) {
        let text = '';
        try { text = readFileSync(rf, 'utf8'); } catch { continue; }
        if (!text.includes(String(x.requireText))) continue;
      }
    }
    const fin = Number(j.finishedAt) || Number(j.startedAt) || 0;
    const sig = `extra-${id.slice(0, 8)}-${fin || String(x.addedAt || '')}`;
    out.push({
      stage: x.stage || 'first',
      signature: sig,
      done: '1/1',
      doneCount: 1,
      codes: Array.isArray(x.codes) ? x.codes : [],
      jobIds: [x.jobId],
      extraJob: true,
      label: x.label || '',
    });
  }
  return out;
}

function evaluateFaceFixCompletions(branch, cfg) {
  const log = readJson(join(branch, 'T-008', 'facefixLog.json'));
  const runs = Array.isArray(log?.runs) ? log.runs : [];
  if (!runs.length) return [];
  const jobIdx = telaJobIndex();
  const startedMs = Date.parse(cfg?.startedAt || cfg?.createdAt || '') || 0;
  const out = [];
  for (const r of runs) {
    if (!r || String(r.status || '').toLowerCase() !== 'done') continue;
    const atMs = Date.parse(r.finishedAt || r.at || '') || 0;
    // 避免功能上線時重播舊 log：早過 continueWatch 登記時間超過 1 分鐘嘅歷史 run 唔通知。
    if (startedMs && atMs && atMs + 60_000 < startedMs) continue;
    if (!r.outputPath || !existsSync(r.outputPath)) continue;
    const ids = (Array.isArray(r.jobs) ? r.jobs : []).map((j) => (typeof j === 'string' ? j : j?.jobId)).filter(Boolean);
    if (!ids.length) continue;
    if (!ids.every((id) => jobCompletedInIndex(jobIdx, id))) continue;
    const shots = (Array.isArray(r.shots) ? r.shots : []).map((x) => String(x || '').trim()).filter(Boolean);
    const sig = `facefix-${createHash('sha256').update(`${r.id || r.at || ''}|${ids.join(',')}`).digest('hex').slice(0, 10)}`;
    out.push({
      stage: 'facefix',
      signature: sig,
      done: `${ids.length}/${ids.length}`,
      doneCount: shots.length || ids.length,
      codes: shots,
      jobIds: ids,
      outputPath: r.outputPath,
    });
  }
  return out;
}

function evaluateBranch(branch, cfg) {
  const queueFile = join(stageDir(branch), 'shotQueue.json');
  const state = readJson(queueFile);
  const res = { branch, title: cfg.title || '', conversationId: cfg.conversationId, stages: {}, gen: {}, candidate: null, reason: '' };
  if (!state) { res.reason = 'shotQueue.json 不存在'; return res; }
  for (const st of STAGES_WATCH) {
    res.stages[st] = evaluateStage(branch, state, st);
    res.gen[st] = evaluateGenComplete(branch, state, st);
  }
  res.repairs = evaluateFaceFixCompletions(branch, cfg);
  res.extraJobs = evaluateExtraJobs(cfg, state);
  const sr = evaluateScriptReview(branch, state);
  if (sr) res.stages.script = sr;
  // 候選（僅供狀態顯示）：最低階段中尚未完成的階段
  res.candidate = STAGES_WATCH.map((s) => res.stages[s]).find((x) => x && !x.complete) || null;
  const finalDone = existsSync(join(finalDir(branch), 'final_master.mp4'));
  if (finalDone) {
    try {
      const fsha = sha256File(join(finalDir(branch), 'final_master.mp4'));
      // 2027-01-01 新流程：最終預覽（gate.mjs deliver --stage final）已交付且 sha 對得上 → delivered=true，
      // 令 decide() 終態閘（finalEv.complete && finalEv.delivered）真正生效：最終預覽交付後唔會再自動發「继续」。
      // （改片後 final_master sha 變 → delivered 自動變返 false；重新交付後再 true。）
      const dstate = readJson(join(stageDir(branch), 'deliveryState.json')) || {};
      const frec = dstate.deliveries?.final;
      const delivered = Boolean(frec && frec.sha256 && frec.sha256 === fsha);
      res.stages.final = { stage: 'final', total: 1, done: 1, pass: 1, complete: true, delivered, sha: fsha, signature: `final-${fsha.slice(0, 10)}` };
    } catch { res.stages.final = null; }
  }
  res.masterCompleteStages = STAGES_WATCH.map((s) => res.stages[s]).filter((x) => x && x.complete);
  if (res.stages.final && res.stages.final.complete) res.masterCompleteStages.push(res.stages.final);
  res.masterComplete = res.masterCompleteStages.length > 0;
  res.finalMasterDone = finalDone;
  return res;
}

// ── 硬保護：該分支仍有 shotQueue／telaGenerate 進程（正在生成或排隊）時，絕不發「继续」打斷 ──
function normBranchPath(p) {
  return String(p || '').replace(/\//g, '\\').toLowerCase().replace(/^d:\\los-tela-webui-windows\\projects\\/, 'e:\\projects\\');
}
function activeTelaProcesses(branch) {
  if (process.platform !== 'win32') return [];
  try {
    const ps = "Get-CimInstance Win32_Process -Filter \"Name='node.exe'\" | Where-Object { $_.CommandLine -match 'shotQueue|telaGenerate' } | ForEach-Object { $_.ProcessId.ToString() + '|' + $_.CommandLine }";
    const out = execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', ps], { encoding: 'utf8', windowsHide: true, timeout: 20000 });
    const key = normBranchPath(branch).replace(/\\+$/, '');
    return out.split(/\r?\n/).filter(Boolean).map((l) => { const i = l.indexOf('|'); return { pid: l.slice(0, i).trim(), cmd: l.slice(i + 1) }; })
      .filter((x) => normBranchPath(x.cmd).includes(key));
  } catch { return []; }
}

// ── TELA 佇列活性（2026-12-31 修：用戶「為什麼還未生成完成，就會發送繼續？」）──────────
// 事故：漁兵衛二采整段 --force 重跑 job（36b75b92，30 鏡）由 03:57 起喺 server 端跑足幾個鐘，
// 但 shotQueue 進程提交完就退出 → activeTelaProcesses() 完全見唔到進程 → evaluateStall()
// 當成「無生成中、全鏡已出片、只差審計」→ 06:12 誤發「二采全部鏡頭已出片，但 30 鏡未審」。
// 判據（jobId ＋ 提示詞指紋）已抽成共用模組 scripts/telaActivity.mjs，autoFinish 用同一份，
// 唔准在兩個腳本各寫一套——否則一邊改了另一邊又漏（r48 教訓）。
const telaActiveJobs = (branch) => telaActiveJobsShared(branch);

// 2027-01-02：訊息已投遞（delivered）與 turn 執行結果分開。
// delivered=true、done／delivered／interrupted、或者剛 spawn 仲喺途 → 一律當已通知，唔可以重發同一簽名。
// 只有未送達嘅 failed／stuck 或 dry-run 唔算已通知。
function sentEntryNotified(s) {
  if (!s || s.dryRun || s.status === 'dry-run') return false;
  if (s.delivered === true) return true;
  return s.status === 'done' || s.status === 'delivered' || s.status === 'interrupted' || s.status === 'spawned';
}

function decide(branch, cfg, ev, opts = {}) {
  const now = nowMs();
  const out = { at: new Date(now).toISOString(), branch, action: 'none', reason: '' };
  if (!cfg.enabled) { out.reason = 'disabled'; return out; }
  // 2026-12-31：手動暫停閘。用戶提出修改意見、正等重抽／正想靜一靜時，
  // 寫 T-007\continueHold.json {until, why} 就會暫停自動「继续」，過期自動失效。
  const hold = readJson(join(stageDir(branch), 'continueHold.json'));
  if (hold) {
    const until = Date.parse(hold.until || '') || 0;
    if (!until || now < until) { out.reason = `已 hold（${hold.why || '暫停自動继续'}）→ 本輪不發`; return out; }
    markHoldExpired(join(stageDir(branch), 'continueHold.json'), hold, now);
  }
  // 2026-12-31 修（用戶「為什麼還未生成完成，就會發送繼續？」）：autoFinish 用 T-007\autoAudit.hold
  // （{stage|all, until, why}）封住作廢／待重跑階段，但 continueWatch 之前完全唔讀呢個檔，
  // 於是漁兵衛 stage=second 明明封住（片判作廢、等整段 --force 重跑），仍然照發「請續做 T-008 審計」。
  const autoHold = readJson(join(stageDir(branch), 'autoAudit.hold'));
  const holdStagesAuto = new Set();
  let autoHoldWhy = '';
  if (autoHold) {
    const until = Date.parse(autoHold.until || '') || 0;
    if (!until || now < until) {
      autoHoldWhy = autoHold.why || '階段暫封';
      for (const s of (autoHold.all ? STAGES_WATCH : (autoHold.stage ? [autoHold.stage] : []))) holdStagesAuto.add(s);
    } else {
      markHoldExpired(join(stageDir(branch), 'autoAudit.hold'), autoHold, now);
    }
  }
  if (!ev.stages || !Object.keys(ev.stages).length) { out.reason = 'shotQueue.json 不存在'; return out; }
  // 2026-12-31 修（用戶「外星人都已經係成片，叫佢整合一下，佢又發『继续』」）：
  // 專案級終態——T-009 完整成片已交付（deliveryState.final 的 sha 對得上 final_master）之後，
  // 除 --force 外一律唔再自動發「继续」；唔想再靠人手寫 continueHold.json 才靜得落。
  const finalEv = ev.stages?.final;
  if (!opts.force && finalEv && finalEv.complete && finalEv.delivered) {
    out.reason = '專案已完成（T-009 完整成片已交付）→ 終態，不再自動發「继续」（要發用 --force）';
    return out;
  }
  // 2026-12-31（回歸修正）：簽名格式由「stage-鏡頭集-masterSha」改為「stage-鏡頭集」之後，
  // 舊 sent[] 記錄仍然帶 masterSha 尾段，直接字串比較會全部唔匹配 → 全部歷史階段被當成「未發過」，
  // 逐個補發（外星人 03:43 就係咁中招）。比較一律用 sigKey() 去掉尾段 masterSha 再比。
  function sigKey(sig) {
    return String(sig || '').replace(/^((?:stall-)?(?:first|second|upscale|script|final)-[0-9a-f]{8,10})-[0-9a-f]{8,10}$/, '$1');
  }
  const sentListRef = Array.isArray(cfg.sent) ? cfg.sent : [];
  // 2027-01-02：已送達（delivered=true 或 done/delivered/interrupted/spawned）永久按簽名去重；
  // 只有真正未送達嘅 failed／stuck 先可以重試。舊版 failed 但日誌有 SSE_FULL_MSG_NOTIFY 嘅記錄，
  // 會喺 reconcileSent 先遷移成 delivered，唔會再重發。
  const sentKeys = new Set(
    sentListRef
      .filter((s) => sentEntryNotified(s))
      .map((s) => sigKey(s.signature)),
  );
  const sentHas = (sig) => sentKeys.has(sigKey(sig));
  const sendAttempts = (sig) => sentListRef.filter((s) => !s.dryRun && s.status !== 'dry-run' && sigKey(s.signature) === sigKey(sig)).length;
  // ── 2026-12-31 用戶定（最終簡化版）＋2027-01-01 新流程：腳本唯一職責＝TELA 生成完 → 原對話發一次「继续」 ──────
  // 原對話收到「继续」後，按 T-telaPipeline 技能全自動做落去：
  //   ・一次過審計全部未審鏡；全 PASS → 自己 shotConcat → 二采／超分自動接落去（全 PASS → 下一階段，唔使等用戶通過）；
  //     Gate 1 一采／G Step 1Z 劇本審計版／最終預覽（超分帶鏡號副本＋帶 BGM 帶鏡號副本＋封面）才發用戶等回覆；
  //   ・有 FAIL → 按 auditReport 改上游 → shotQueue --force 重抽 → 等生成完（屆時腳本再發「继续」）。
  // 唔再發「一次过审 N 镜／已审 FAIL 待重抽／母版未拼／請交付」等提示——嗰啲提示叫原對話「停手等系統再發」，
  // 反而打斷技能嘅全自動流程（2026-12-31 偷電事故：審完 FAIL 後冇咗下一步）。
  // 2027-01-02 用戶定：continueWatch 只負責「TELA 生成／修復完成」通知（一采／二采／超分／人脸修复／残影修复）。
  // 拼接母版、劇本審計版、T-009 完整成片完成都唔再觸發「继续」——嗰啲屬於原對話收到生成完成通知後自己做的下一步。
  const candidates = [];
  for (const st of STAGES_WATCH) {
    const g = ev.gen?.[st];
    if (!g) continue;
    // 残影修复（temporalRepair）本質係 shotQueue 一采 --temporal 重跑，簽名照舊用一采簽名；
    // 若呢個簽名嘅新完成全部／最新都係 temporalUpscaler 修復，就用「残影修复」標籤，方便原對話識別。
    const pendingCodes = Array.isArray(g.pendingCodes) ? g.pendingCodes : [];
    const pendingTemporal = new Set((g.pendingTemporalCodes || []).map((c) => String(c).toLowerCase()));
    const temporalLabel = st === 'first' && (
      pendingCodes.length
        ? pendingCodes.every((c) => pendingTemporal.has(String(c).toLowerCase()))
        : Boolean(g.latestJobId) && (g.temporalRepairJobIds || []).includes(g.latestJobId)
    );
    const outStage = temporalLabel ? 'temporal' : st;
    if (g.genDone) candidates.push({ stage: outStage, signature: g.signature, done: `${g.done}/${g.total}`, doneCount: g.done, codes: pendingCodes });
    else if (g.genBatch && g.signature) candidates.push({ stage: outStage, signature: g.signature, done: `${g.done}/${g.total}（${g.pendingAudit} 鏡待審）`, doneCount: g.done, partial: true, pendingAudit: g.pendingAudit, left: g.total - g.done, codes: pendingCodes });
  }
  // 人脸修复（telaGenerate faceFix --plan）完成後由 T-008\facefixLog.json 嘅 done 記錄產生候選。
  for (const rr of (ev.repairs || [])) {
    if (rr && rr.signature) candidates.push(rr);
  }
  // 自訂／子鏡 TELA job（continueWatch watch-job 登記）：job completed（＋requireFile 條件）→ 候選。
  for (const xj of (ev.extraJobs || [])) {
    if (xj && xj.signature) candidates.push(xj);
  }
  // 2027-01-02 用戶定：同一批未送達嘅完成階段合併成一條「继续」訊息一次過發。
  // 若原對話仍有 --resume turn：不重發已 delivered 嘅舊簽名；有新未送達批次時允許受控打斷舊 turn，
  // 終止進程後只投遞新合併訊息一次。
  const pendingAll = candidates.filter((x) => !sentHas(x.signature));
  if (pendingAll.length) {
    // 已試 3 次仍未送達嘅簽名停手，但唔好阻塞其他新簽名。
    const sendable = [];
    let blocked = null;
    for (const c of pendingAll) {
      const tries = sendAttempts(c.signature);
      if (tries >= 3) { if (!blocked) blocked = { ...c, tries }; continue; }
      sendable.push(c);
    }
    if (!sendable.length) {
      out.action = 'none';
      out.candidate = { stage: blocked.stage, signature: blocked.signature, done: blocked.done, codes: blocked.codes };
      out.reason = `同簽名已試 ${blocked.tries} 次仍未成功送達（多為 auth_unavailable／CLI 從未啟動）→ 停手等人工介入`;
      return out;
    }
    // 節流只在使用者明確喺 continueWatch.json 設咗 minGapMinutes>0 先生效（預設 0＝唔節流，有新生成就發）
    const minGap = (Number(cfg.minGapMinutes) || 0) * 60 * 1000;
    if (minGap > 0) {
      const lastAt = sentListRef
        .filter((s) => sendable.some((c) => c.stage === s.stage) && !s.dryRun && s.status !== 'dry-run')
        .reduce((m, s) => Math.max(m, Date.parse(s.at || '') || 0), 0);
      if (lastAt && now - lastAt < minGap) {
        out.action = 'none';
        out.candidate = { stage: sendable[0].stage, signature: sendable[0].signature, done: sendable[0].done };
        out.reason = `同階段上次「继续」只隔 ${Math.round((now - lastAt) / 60000)} 分鐘（<${Math.round(minGap / 60000)}）→ 本輪不發`;
        return out;
      }
    }
    const prompt = continuePromptForBatch(cfg, sendable);
    out.action = 'send';
    out.prompt = prompt;
    out.candidates = sendable;
    out.candidate = {
      stage: sendable[0].stage, signature: sendable[0].signature, done: sendable[0].done,
      prompt, partial: sendable.some((x) => x.partial), codes: sendable[0].codes,
      batch: sendable.map((x) => ({ stage: x.stage, signature: x.signature, done: x.done, codes: x.codes || [] })),
    };
    if (opts.busyProc) out.interruptTurn = { pid: opts.busyProc.pid, ageMin: opts.busyProc.ageMin };
    const desc = sendable.length > 1
      ? `合批完成 ${sendable.map((x) => `${stageLabel(x.stage)} ${x.done}`).join('／')}`
      : (sendable[0].partial
        ? `${stageLabel(sendable[0].stage)}已完成批次 ${sendable[0].done} 真正出片（${sendable[0].pendingAudit} 鏡待審計；其餘 ${sendable[0].left} 鏡未出片）`
        : `${stageLabel(sendable[0].stage)}生成完（${sendable[0].done} 真正出片）`);
    out.reason = `${desc} → 在原對話發一次「${prompt}」叫佢做 T-008 審計（之後 PASS 交付／FAIL 改上游重抽，由技能全自動）`
      + (opts.busyProc ? `；會先受控打斷原對話現有 turn（pid=${opts.busyProc.pid}），舊訊息保持 delivered 不重發` : '');
    return out;
  }
  // 2027-01-02 用戶定：唔再發空轉缺口／審計／母版提示；continueWatch 只喺 TELA 生成完成時發「继续」。
  if (!candidates.length) {
    out.masterComplete = false;
    const cur = STAGES_WATCH.map((s) => ev.gen?.[s]).find((g) => g && !g.genDone) || null;
    out.candidate = cur ? { stage: cur.stage, done: `${cur.done}/${cur.total}` } : null;
    out.reason = `生成未完成（${cur ? `${stageLabel(cur.stage)} ${cur.done}/${cur.total} 真正出片` : '尚未有 done 鏡頭'}）→ 不發「${cfg.prompt || '继续'}」`;
    return out;
  }
  out.masterComplete = true;
  out.reason = `生成完嘅階段（${candidates.map((x) => `${stageLabel(x.stage)} ${x.done}`).join('／')}）已發過「${cfg.prompt || '继续'}」→ 不重發（等原對話全自動：審計→PASS 交付／FAIL 改上游重抽）`;
  return out;
}

function spawnContinue(branch, cfg, ev, decision, { dryRun = false } = {}) {
  const prompt = decision.prompt || cfg.prompt || '继续';
  const cliArgs = ['--resume', String(cfg.conversationId), '-p', prompt, '--output-format', 'json'];
  const pm = cfg.permissionMode === undefined ? 'always_allow' : cfg.permissionMode;
  if (pm) cliArgs.push('--permission-mode', pm);
  if (cfg.workdir && existsSync(cfg.workdir)) cliArgs.push('-C', cfg.workdir);
  const cands = Array.isArray(decision.candidates) && decision.candidates.length
    ? decision.candidates
    : [decision.candidate || null];
  const at = nowIso();
  const batchId = `batch-${at.replace(/[^0-9A-Za-z]/g, '')}-${process.pid}`;
  const mkEntry = (cand) => ({
    at, batchId,
    stage: cand?.stage || null,
    signature: cand?.signature || null,
    masterSha: cand?.sha || null,
    prompt, dryRun: !!dryRun, pid: null,
    delivered: false,
    execStatus: dryRun ? 'dry-run' : 'spawning',
  });
  const entries = cands.map(mkEntry);
  if (dryRun) {
    entries.forEach((e) => { e.status = 'dry-run'; });
    console.log(`[continueWatch] DRY-RUN 會發送：doubao --resume ${cfg.conversationId} -p "${prompt}"  （${branch} / ${entries.map((e) => `${e.stage || '-'}:${e.signature || '-'}`).join(' + ')}）`);
    return entries;
  }
  // 背景隱藏啟動（2026-12-27 用戶定「全部改為背景執行」）：
  // 直接 spawn(node run.cjs, {detached:true, windowsHide:true}) 時，run.cjs 再 spawn 的 doubao.exe CLI 會自己配新 console
  // → Windows 11 預設交給 Windows Terminal → 彈出可見終端機視窗。
  // 改為：寫臨時 VBS → wscript（style 0 隱藏）→ cmd.exe /d /s /c "… >> branchLog 2>&1" → node run.cjs → doubao.exe，
  // 整棵進程樹都在隱藏 console 內（實測：無視窗、日誌完整、父進程退出後仍續跑）。
  // 2026-12-31 修（偷電事故）：舊版全部 CLI 輸出同 SEND 標記擠落同一個 continueWatch.log；
  // 上一條 turn 仲跑緊時（cmd >> 鎖住個檔）：標記 appendFileSync 靜默失敗 ＋ 新 cmd 個 >> 重定向開唔到檔 → CLI 從未啟動，
  // 但 sent 已記 spawned → 之後永遠「已發過 → 不重發」。改為每次發送寫自己一個獨立日誌檔（唔會撞鎖）；
  // reconcileSent 用 entry.logFile 讀返該次 CLI 有冇 cli_task_finished。
  const logName = `continueWatch.${String(at).replace(/[^0-9A-Za-z]/g, '')}.log`;
  const logPath = join(stageDir(branch), logName);
  entries.forEach((e) => { e.logFile = logName; });
  const stageTag = entries.map((e) => e.stage || '-').join('+');
  const sigTag = entries.map((e) => e.signature || '-').join('+');
  try { writeFileSync(logPath, `[continueWatch ${at}] SEND stage=${stageTag} sig=${sigTag}\n`); } catch {}
  const q = (s) => `"${String(s).replace(/"/g, '')}"`;
  const cmdline = [q(process.execPath), q(cliEntry()), ...cliArgs.map(q)].join(' ') + ` >> ${q(logPath)} 2>&1`;
  const vbsPath = join(STATE_DIR, `launch-${process.pid}-${Date.now()}.vbs`);
  try {
    ensureDir(STATE_DIR);
    const wd = cfg.workdir && existsSync(cfg.workdir) ? String(cfg.workdir).replace(/"/g, '') : '';
    const vbs = 'Set sh = CreateObject("WScript.Shell")\r\n' +
      (wd ? `sh.CurrentDirectory = "${wd}"\r\n` : '') +
      'sh.Run "' + (`cmd.exe /d /s /c "${cmdline}"`).replace(/"/g, '""') + '", 0, False\r\n';
    writeFileSync(vbsPath, '\ufeff' + vbs, 'utf16le');
    // 清 24 小時前的舊 launcher（run --all 每分鐘跑，順手清）
    for (const f of readdirSync(STATE_DIR)) {
      if (!f.startsWith('launch-') || !f.endsWith('.vbs')) continue;
      try { const fp = join(STATE_DIR, f); if (Date.now() - statSync(fp).mtimeMs > 86400000) unlinkSync(fp); } catch {}
    }
    // 清 14 日前的舊 send 日誌（continueWatch.<at>.log）
    for (const f of readdirSync(stageDir(branch))) {
      if (!/^continueWatch\.[0-9A-Za-z]+\.log$/.test(f)) continue;
      try { const fp = join(stageDir(branch), f); if (Date.now() - statSync(fp).mtimeMs > 14 * 86400000) unlinkSync(fp); } catch {}
    }
  } catch (e) {
    try { appendFileSync(branchLog(branch), `\n[continueWatch ${nowIso()}] launcher vbs error: ${e.message}\n`); } catch {}
  }
  const child = spawn('wscript.exe', ['//B', '//Nologo', vbsPath], {
    detached: true,
    stdio: 'ignore',
    windowsHide: true,
  });
  child.on('error', (e) => { try { appendFileSync(branchLog(branch), `\n[continueWatch ${nowIso()}] spawn error: ${e.message}\n`); } catch {} });
  child.unref();
  entries.forEach((e) => {
    e.pid = child.pid || null;
    e.status = 'spawned';
    e.execStatus = 'running';
  });
  return entries;
}

function logWatch(line) { try { ensureDir(STATE_DIR); appendFileSync(WATCH_LOG, line + '\n'); } catch {} }

// ── 發送結果核對（2026-12-31 用戶「唔好再發生」）──────────────────────────────
// 事故：19:05–19:31 一連 5 次「继续」、20:24 第 6 次，全部只記 status='spawned' 就當已發，
// 從來冇人事後核對原對話有冇真係收到／有冇真係回。結果草船原對話一直卡、帶鏡號副本冇送到，
// 而監控仍以為「已發過 → 不重發」，用戶只能自己發現。
// 修法：每次發送前向 continueWatch.log 打一行 `[continueWatch <at>] SEND …` 標記；
// 之後每輪用該標記之後的日誌判斷：見到 cli_task_finished＋code ok＝done；超 20 分鐘仍未完成＝stuck。
// 2026-12-31 修（爆炸 00:29 條 turn 死咗但系統仍當「仲未收尾」）：舊 readTail 只讀最後 60KB，
// 但一個批審 turn 嘅 CLI 日誌可以成 160KB+ → SEND 標記跌落窗口之外 → idx<0 → reconcileSent 直接 continue，
// 條記錄永遠 stay 'spawned' → lastSendUnsettled 咬住「上一條未收尾，唔疊發」15 分鐘。
// 改為讀最後 4MB（足夠蓋住一條 turn 嘅全部日誌）。
function readTail(file, bytes = 4 * 1024 * 1024) {
  try {
    const st = statSync(file);
    const len = Math.min(bytes, st.size);
    if (!len) return '';
    const fd = openSync(file, 'r');
    const buf = Buffer.alloc(len);
    try { readSync(fd, buf, 0, len, st.size - len); } finally { closeSync(fd); }
    return buf.toString('utf8');
  } catch { return ''; }
}
function reconcileSent(branch, cfg, busyProc = null) {
  const sent = Array.isArray(cfg.sent) ? cfg.sent : [];
  if (!sent.length) return false;
  let changed = false;
  const setDelivered = (e, evidence) => {
    if (e.delivered === true) return;
    e.delivered = true;
    e.deliveredAt = e.deliveredAt || nowIso();
    e.deliveryEvidence = e.deliveryEvidence || evidence;
    changed = true;
  };
  const isLegacyFailed = (e) => e.status === 'failed' || e.status === 'stuck';
  for (const e of sent) {
    if (!e || e.dryRun || e.status === 'dry-run') continue;
    if (e.status === 'delivered' || e.status === 'interrupted') {
      if (e.delivered !== true) { e.delivered = true; changed = true; }
      continue;
    }
    if (e.status === 'done') {
      if (e.delivered !== true) setDelivered(e, e.deliveryEvidence || 'status:done');
      if (e.execStatus !== 'done') { e.execStatus = 'done'; changed = true; }
      continue;
    }
    const isSpawned = e.status === 'spawned';
    if (!isSpawned && !isLegacyFailed(e)) continue;
    let seg = '';
    if (e.logFile) {
      // 2026-12-31：每次發送獨立日誌檔（continueWatch.<at>.log），開頭已寫 SEND 標記；讀唔到＝CLI 從未啟動
      const f = join(stageDir(branch), e.logFile);
      if (existsSync(f)) { try { seg = readFileSync(f, 'utf8'); } catch {} }
      if (!seg) {
        if (isSpawned) {
          const ageMin = (nowMs() - (Date.parse(e.at) || nowMs())) / 60000;
          if (ageMin > 5 && !busyProc) {
            e.status = 'failed';
            e.execStatus = 'failed';
            e.verifiedAt = nowIso();
            e.why = '該次發送的 CLI 日誌檔不存在／空白（spawn 未真正啟動）';
            changed = true;
          }
        }
        continue;
      }
    } else {
      const tail = readTail(branchLog(branch));
      const mark = `[continueWatch ${e.at}] SEND`;
      const idx = tail.lastIndexOf(mark);
      if (idx < 0) continue; // 舊記錄（未打標記）→ 不動，交人手
      seg = tail.slice(idx + mark.length);
    }
    // 2027-01-02：訊息有冇真係落到原對話，以 CLI 日誌嘅 SSE_FULL_MSG_NOTIFY／im_task_started 為準。
    // 一旦 delivered=true，之後 CLI 回 internal_error／被中斷都只改 execStatus，永不重發同一簽名。
    const deliveredEvidence = /SSE_FULL_MSG_NOTIFY|im_task_started/.test(seg);
    if (deliveredEvidence) setDelivered(e, 'log:SSE_FULL_MSG_NOTIFY/im_task_started');
    const finishedIdx = seg.lastIndexOf('cli_task_finished');
    if (finishedIdx >= 0) {
      const fin = seg.slice(finishedIdx);
      const ok = /"code"\s*:\s*"ok"/.test(fin);
      if (ok) {
        setDelivered(e, e.deliveryEvidence || 'cli_task_finished:ok');
        e.status = 'done';
        e.execStatus = 'done';
        e.verifiedAt = nowIso();
        changed = true;
        continue;
      }
      const interrupted = /interrupted and is incomplete|error_during_execution|aborted/i.test(seg);
      const auth = /auth_unavailable|任务已停止|運行時與共享服務|runtime.*disconnect/i.test(seg);
      if (e.delivered === true) {
        e.status = 'delivered';
        e.execStatus = interrupted ? 'interrupted' : (auth ? 'auth_failed' : 'failed');
        e.verifiedAt = nowIso();
        e.why = interrupted
          ? '消息已送達，但 turn 被中斷（同一簽名不重發）'
          : (auth ? '消息已送達，但 CLI 與共享服務斷開（同一簽名不重發）' : '消息已送達，但 CLI 執行非 ok（同一簽名不重發）');
        changed = true;
      } else if (e.status !== 'failed') {
        e.status = 'failed';
        e.execStatus = 'failed';
        e.verifiedAt = nowIso();
        e.why = 'cli_task_finished 非 ok 且日誌未見訊息送達（可重試）';
        changed = true;
      }
      continue;
    }
    // 2026-12-31：真正死因——CLI 報 `auth_unavailable: 运行时与共享服务断开连接，任务已停止`，
    // 客戶端即刻退出但服務端 turn 停在 in_progress＋空 assistant → 原對話收唔到、delete 又 busy。
    // 見到就即刻處理（唔使等 20 分鐘）：未送達可重試；已送達照樣按 delivered 去重。
    if (/auth_unavailable|任务已停止|運行時與共享服務|runtime.*disconnect/i.test(seg)) {
      if (e.delivered === true) {
        e.status = 'delivered';
        e.execStatus = 'auth_failed';
        e.why = '消息已送達，但 CLI 與共享服務斷開（同一簽名不重發）';
      } else {
        e.status = 'failed';
        e.execStatus = 'failed';
        e.why = 'auth_unavailable：CLI 與共享服務斷開，任務中途停止（訊息未送達，可重試）';
      }
      e.verifiedAt = nowIso();
      changed = true;
      continue;
    }
    if (!isSpawned && e.delivered === true && e.status !== 'delivered') {
      e.status = 'delivered';
      e.execStatus = e.execStatus || 'interrupted';
      e.verifiedAt = e.verifiedAt || nowIso();
      changed = true;
      continue;
    }
    const ageMin = (nowMs() - (Date.parse(e.at) || nowMs())) / 60000;
    // 2026-12-31：原對話個 --resume 進程仲喺度（批審要幾十分鐘）→ 唔可以標 stuck，否則會重複發。
    if (isSpawned && ageMin > 20 && !busyProc) {
      if (e.delivered === true) {
        e.status = 'delivered';
        e.execStatus = 'stuck';
        e.why = `消息已送達，但 ${Math.round(ageMin)} 分鐘未見 cli_task_finished（不重發）`;
      } else {
        e.status = 'stuck';
        e.execStatus = 'stuck';
        e.why = `發送後 ${Math.round(ageMin)} 分鐘未見 cli_task_finished 且未見送達證據（可重試）`;
      }
      e.verifiedAt = nowIso();
      changed = true;
    }
  }
  return changed;
}
// 上一條還未收尾（spawned 未滿 15 分鐘）→ 唔好再疊發，否則只會排更多死 turn
function lastSendUnsettled(cfg) {
  const sent = Array.isArray(cfg.sent) ? cfg.sent : [];
  for (let i = sent.length - 1; i >= 0; i -= 1) {
    const e = sent[i];
    if (!e || e.dryRun) continue;
    if (e.status !== 'spawned') return null;
    const ageMin = (nowMs() - (Date.parse(e.at) || 0)) / 60000;
    if (ageMin < 15) return e;
    return null;
  }
  return null;
}

// ── 指令 ─────────────────────────────────────────────────────────────────
// ── 原對話 turn 進程（2027-01-02：允許受控打斷，但只喺有新未送達批次時）──────────
// 列出同一 conversationId 嘅 --resume 進程樹（cmd.exe → node.exe → doubao.exe）。
// 2026-12-31 修：spawnContinue 經 VBS 將每個參數都加咗雙引號 → 命令行係 `"--resume" "3846…"`；
// regex 同時接受 `--resume 3846…` 同 `"--resume" "3846…"`，並用 (?![0-9]) 防止前綴誤中其他對話。
function listResumeProcs(convId) {
  if (!convId || process.platform !== 'win32') return [];
  const id = String(convId).replace(/[^0-9]/g, '');
  if (!id) return [];
  const ps = `Get-CimInstance Win32_Process -Filter "Name='node.exe' OR Name='doubao.exe' OR Name='cmd.exe'" | Where-Object { $_.CommandLine -match '--resume["\\s]+"?${id}(?![0-9])' } | ForEach-Object { $p = Get-Process -Id $_.ProcessId -ErrorAction SilentlyContinue; $c = 0; try { $c = [double]$p.CPU } catch {}; [pscustomobject]@{ pid = $_.ProcessId; name = $_.Name; parentPid = $_.ParentProcessId; ageMin = [math]::Round(((Get-Date) - $_.CreationDate).TotalMinutes, 1); cpuSec = [math]::Round($c, 1) } } | ConvertTo-Json -Compress`;
  try {
    const r = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', ps], { windowsHide: true, encoding: 'utf8', timeout: 25000 });
    const t = String(r.stdout || '').trim();
    if (!t) return [];
    const j = JSON.parse(t);
    const arr = Array.isArray(j) ? j : [j];
    return arr.filter((x) => x && x.pid).sort((a, b) => Number(b.cpuSec) - Number(a.cpuSec));
  } catch { return []; }
}
function liveResumeProc(convId) {
  return listResumeProcs(convId)[0] || null;
}

function sleepMs(ms) {
  try { Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms); } catch {}
}

// 終止同一原對話嘅舊 --resume 進程樹（只配對該 conversationId；唔會碰其他會話或 TELA 進程）。
// Windows taskkill /T /F 會連子進程一齊收；呼叫方負責先將舊 sent entry 標成 delivered/interrupted。
function interruptConversationTurn(convId, activeProc = null, why = 'new-completion-batch') {
  const initial = listResumeProcs(convId);
  const candidates = initial.length ? initial : (activeProc?.pid ? [activeProc] : []);
  const seen = new Set();
  const killed = [];
  const killOne = (pid) => {
    const n = Number(pid);
    if (!n || seen.has(n)) return;
    seen.add(n);
    try {
      const r = spawnSync('taskkill.exe', ['/PID', String(n), '/T', '/F'], { windowsHide: true, encoding: 'utf8', timeout: 15000 });
      killed.push({ pid: n, ok: r.status === 0, detail: String((r.stdout || '') + (r.stderr || '')).trim().slice(0, 200) });
    } catch (e) {
      killed.push({ pid: n, ok: false, detail: e.message });
    }
  };
  // 先殺最上層 root（cmd.exe 唔喺 matched 子進程集合入面），taskkill /T 一次過收成棵樹，減少「已終止」log 噪音。
  const ids = new Set(candidates.map((p) => Number(p.pid)).filter(Boolean));
  const roots = candidates.filter((p) => !ids.has(Number(p.parentPid)));
  for (const p of (roots.length ? roots : candidates)) killOne(p.pid);
  let remaining = [];
  for (let i = 0; i < 20; i += 1) {
    sleepMs(500);
    remaining = listResumeProcs(convId);
    if (!remaining.length) break;
    if (i >= 1) for (const p of remaining) killOne(p.pid);
  }
  for (const k of killed) {
    if (!k.ok) logWatch(`[${nowIso()}] 打斷舊 turn pid=${k.pid} 結果：${k.detail || 'taskkill 非 0'}`);
  }
  return { killed, killedPids: [...seen], remaining, why };
}

function cmdRegister() {
  if (!args.folder) { console.error('缺少 --folder "<分支目錄>"'); process.exit(1); }
  const branch = resolve(String(args.folder));
  if (!existsSync(stageDir(branch))) { console.error(`找不到 ${stageDir(branch)}`); process.exit(1); }
  const prev = readJson(cfgFile(branch)) || {};
  const conv = args.conv ? String(args.conv) : (process.env.MCP_VM_CONVERSATION_ID || prev.conversationId);
  if (!conv) { console.error('缺少 --conv <conversationId>（原豆包對話 ID；亦可由環境變數 MCP_VM_CONVERSATION_ID 取得）'); process.exit(1); }
  const startedAt = args['started-at'] ? new Date(String(args['started-at'])).toISOString() : nowIso();
  const cfg = {
    version: 1,
    branchDir: branch,
    title: args.title !== undefined ? String(args.title) : (prev.title || branch.split(/[\\/]/).pop()),
    conversationId: conv,
    prompt: args.prompt !== undefined ? String(args.prompt) : (prev.prompt || '继续'),
    promptStage: args['prompt-stage'] !== undefined ? String(args['prompt-stage']) : prev.promptStage,
    promptScript: args['prompt-script'] !== undefined ? String(args['prompt-script']) : prev.promptScript,
    promptStall: args['prompt-stall'] !== undefined ? String(args['prompt-stall']) : prev.promptStall,
    intervalHours: args.interval !== undefined ? Number(args.interval) : args.hours !== undefined ? Number(args.hours) : (prev.intervalHours ?? 1),
    quietSeconds: args.quiet !== undefined ? Number(args.quiet) : (prev.quietSeconds ?? 180),
    stallQuietSeconds: args['stall-quiet'] !== undefined ? Number(args['stall-quiet']) : (prev.stallQuietSeconds ?? 900),
    permissionMode: args['permission-mode'] !== undefined ? String(args['permission-mode']) : (prev.permissionMode ?? 'always_allow'),
    workdir: args.workdir !== undefined ? String(args.workdir) : (prev.workdir || ''),
    startedAt,
    enabled: args.disabled ? false : true,
    sent: Array.isArray(prev.sent) ? prev.sent : [],
    extraJobs: Array.isArray(prev.extraJobs) ? prev.extraJobs : [],
    lastCheck: prev.lastCheck || null,
    createdAt: prev.createdAt || nowIso(),
    updatedAt: nowIso(),
  };
  writeJsonAtomic(cfgFile(branch), cfg);
  // 每個對話專屬監控腳本（.cmd）
  const node = process.execPath;
  const engine = fileURLToPath(import.meta.url);
  const cmdText = [
    '@echo off',
    'chcp 65001 >nul',
    `rem TELA 母版完成監控腳本 — 原對話 ${conv}（${cfg.title}）`,
    `rem 每 1 分鐘檢查：母版未完成不發；一采／二采／超分母版及 T-009 完整成片各自完成後，各在原對話發一次「${cfg.prompt}」`,
    `"${node}" "${engine}" run --folder "${branch}" %*`,
    '',
  ].join('\r\n');
  writeFileSync(cmdFile(branch), cmdText, 'utf8');
  registerBranch(branch);
  console.log(`[continueWatch] ✓ 已登記：${cfg.title}｜對話 ${conv}｜每分鐘檢查母版完成→每階段完成發一次「${cfg.prompt}」｜${branch}`);
  console.log(`  監控腳本：${cmdFile(branch)}`);
  console.log(`  設定檔　：${cfgFile(branch)}`);
}

function cmdTouch() {
  const branch = resolve(String(args.folder || ''));
  const cfg = readJson(cfgFile(branch));
  if (!cfg) { console.error(`找不到設定：${cfgFile(branch)}（先 register）`); process.exit(1); }
  cfg.startedAt = args['started-at'] ? new Date(String(args['started-at'])).toISOString() : nowIso();
  cfg.enabled = true;
  cfg.updatedAt = nowIso();
  writeJsonAtomic(cfgFile(branch), cfg);
  console.log(`[continueWatch] ✓ 已重設 2 小時計時：${cfg.title}｜${cfg.startedAt}｜對話 ${cfg.conversationId}`);
}

function printBranchStatus(branch, cfg) {
  const now = nowMs();
  const ev = evaluateBranch(branch, cfg);
  const d = decide(branch, cfg, ev, { force: false });
  const elapsedMin = Math.round((now - (Date.parse(cfg.startedAt || '') || now)) / 60000);
  console.log(`\n${cfg.title || ''}（對話 ${cfg.conversationId}）${cfg.enabled ? '' : ' [disabled]'}`);
  console.log(`  分支：${branch}`);
  console.log(`  startedAt：${cfg.startedAt}（已 ${elapsedMin} 分鐘｜每分鐘檢查；母版未完成→不發；一采／二采／超分母版及完整成片各自完成後發一次「${cfg.prompt}」）`);
  for (const s of ['first', 'second', 'upscale', 'script', 'final']) {
    const x = ev.stages[s];
    if (!x) continue;
    if (s === 'script' && x.skipped) { console.log(`  [${stageLabel(s)}] ${x.reason}`); continue; }
    const tag = x.complete ? (x.delivered ? '已完成·已交付' : '已完成·未交付') : `未完成（${x.reason || ''}）`;
    console.log(`  [${stageLabel(s)} ${s}] done ${x.done ?? 0}/${x.total ?? 0}｜PASS ${x.pass ?? x.done ?? 0}/${x.total ?? 0}｜${tag}`);
  }
  console.log(`  母版完成：${ev.masterComplete ? (ev.masterCompleteStages || []).map((x) => stageLabel(x.stage)).join('／') : '尚未完成'}｜判斷：${d.action === 'send' ? `→ 會發「${String(d.prompt || '').slice(0, 30)}…」（${stageLabel(d.candidate?.stage)} ${d.candidate?.signature}）` : '不發'}｜${d.reason}`);
  for (const x of (cfg.extraJobs || [])) {
    if (!x || !x.jobId) continue;
    const hit = (ev.extraJobs || []).find((e) => e.signature && String(e.jobIds?.[0] || '').toLowerCase() === String(x.jobId).toLowerCase());
    console.log(`  [自訂 job ${String(x.jobId).slice(0, 8)}] stage=${x.stage || 'first'} codes=${(x.codes || []).join(',') || '-'}｜${hit ? '已完成，待通知' : '未完成／未達 requireFile 條件'}${x.requireFile ? `｜requireFile=${x.requireFile}` : ''}`);
  }
  const sent = cfg.sent || [];
  if (sent.length) {
    const last = sent[sent.length - 1];
    console.log(`  已發 ${sent.length} 次｜最後：${last.at}${last.stage ? '｜' + last.stage : ''}${last.signature ? '｜' + last.signature : ''}｜pid=${last.pid ?? '-'}`);
  }
  console.log(`  監控腳本：${existsSync(cmdFile(branch)) ? cmdFile(branch) : '（未建立）'}`);
}

function cmdStatus() {
  const targets = [];
  if (args.folder) targets.push(resolve(String(args.folder)));
  else if (args.all || !args.folder) targets.push(...allBranches());
  if (!targets.length) { console.log('[continueWatch] 尚未登記任何分支（register 先）'); return; }
  for (const b of targets) {
    const cfg = readJson(cfgFile(b));
    if (!cfg) { console.log(`\n${b}：尚未 register`); continue; }
    printBranchStatus(b, cfg);
  }
}

function cmdList() {
  const r = loadRegistry();
  console.log(`登記表：${REGISTRY_FILE}`);
  if (!r.branches.length) { console.log('  （空）'); return; }
  for (const b of r.branches) {
    const cfg = readJson(cfgFile(resolve(b)));
    console.log(`- ${cfg ? `${cfg.title}｜對話 ${cfg.conversationId}｜startedAt ${cfg.startedAt}｜已發 ${(cfg.sent || []).length} 次` : b}`);
  }
}

function cmdRun() {
  const dry = !!args['dry-run'];
  const force = !!args.force;
  const branches = args.folder ? [resolve(String(args.folder))] : allBranches();
  if (!branches.length) { console.log('[continueWatch] 沒有已登記分支'); return; }
  ensureDir(STATE_DIR);
  // 單一實例鎖
  let lockFd = null;
  if (!dry) {
    try {
      if (existsSync(LOCK_FILE)) {
        const age = Date.now() - statSync(LOCK_FILE).mtimeMs;
        if (age < 10 * 60 * 1000) { console.log('[continueWatch] 另一個 run 正在執行，略過本輪'); return; }
        try { unlinkSync(LOCK_FILE); } catch {}
      }
      writeFileSync(LOCK_FILE, String(process.pid));
      lockFd = LOCK_FILE;
    } catch {}
  }
  try {
    // 卡死 CLI 看門狗（2026-12-30）：先清走「起咗但冇 CPU、冇輸出」的通知／審計進程，
    // 否則原對話被 in_progress 卡住，之後每次 --resume 都會排隊死在後面（外星人「继续」事故）。
    if (!dry) {
      try {
        const hung = reapHungCli({ minAgeMinutes: Number(args.hungAge) || 40, maxCpuSeconds: Number(args.hungCpu) || 20 });
        for (const h of hung) {
          logWatch(`⚠ 卡死 CLI 已中止 PID ${h.pid}｜${h.isResume ? `通知原對話 ${h.conv || '?'}` : '任務會話'}｜存活 ${h.ageMin} 分｜CPU ${h.cpuSec} 秒`);
        }
      } catch (e) { logWatch(`⚠ 看門狗異常：${e.message}`); }
    }
    for (const branch of branches) {
      const cfg = readJson(cfgFile(branch));
      if (!cfg) continue;
      // 2026-12-31 終版（用戶口徑）：腳本只負責「某階段全部鏡真正出片 → 在原對話發一次『继续』」，之後全自動（T-008 審計→PASS 交付／FAIL 改上游重抽→出片後再發）。
      // 每輪先叫 reconcileQueue 偵測 TELA 有冇新完成片段並回寫所屬項目；判重靠 evaluateGenComplete 嘅 signature。
      // 原對話仍有 --resume 進程（批審 turn 可能跑幾十分鐘）→ busyProc 非 null，reconcileSent 唔會把 spawned 標 stuck/failed。
      if (!dry) {
        try {
          // 2026-12-31 r54：以前用 spawnSync(timeout:120000) 等 reconcileQueue → 醫生救食物整段超分要切 30 鏡
          // （ffmpeg 逐鏡切 ~5–10 分鐘），2 分鐘就俾 spawnSync 殺掉 → 永遠切唔完、upscale 永遠 pending → 唔發「继续」。
          // 改為 detached 背景跑（互斥交俾 reconcileQueue 自己嘅 .reconcile.lock，佢會定時 touch mtime＋查 pid 存活），唔阻其他分支。
          const rc = spawn(process.execPath, [RECONCILE, '--folder', branch, '--quiet'], { detached: true, stdio: 'ignore', windowsHide: true });
          rc.unref();
        } catch {}
      }
      // 2026-12-31 修：之前寫死 null → 冇 --resume 進程都照標 stuck。改為真查進程。
      let busyProc = liveResumeProc(cfg.conversationId);
      if (busyProc) logWatch(`[${nowIso()}] ${cfg.title || branch}｜偵測到原對話 --resume 進程（pid=${busyProc.pid} ageMin=${busyProc.ageMin}）；有舊簽名仍 running 時只會按 delivered 去重，有新未送達批次才受控打斷`);
      // 先核對上一輪「继续」有冇真的送到／跑完（spawned → done/failed/stuck；已 delivered 只更新 execStatus）
      if (!dry && reconcileSent(branch, cfg, busyProc)) {
        const tailS = (cfg.sent || []).slice(-3).map((e) => `${e.status}/${e.execStatus || '-'}@${String(e.at || '').slice(11, 19)}`).join(' ');
        logWatch(`[${nowIso()}] ${cfg.title || branch}｜發送核對更新：${tailS}`);
      }
      const ev = evaluateBranch(branch, cfg);
      const d = decide(branch, cfg, ev, { force, busyProc });
      let entries = [];
      let interrupted = null;
      if (d.action === 'send') {
        if (busyProc && !dry) {
          // 2027-01-02 用戶定：有新未送達批次時，允許受控打斷原對話舊 turn；
          // 先將舊 spawned 記錄標成 delivered/interrupted（永不重發），再終止同一 conversationId 進程樹。
          let marked = 0;
          for (const e of (cfg.sent || [])) {
            if (!e || e.dryRun || e.status !== 'spawned') continue;
            e.delivered = true;
            e.deliveredAt = e.deliveredAt || nowIso();
            e.deliveryEvidence = e.deliveryEvidence || 'interrupted-active-turn';
            e.status = 'delivered';
            e.execStatus = 'interrupted';
            e.verifiedAt = nowIso();
            e.interruptedAt = nowIso();
            e.interruptReason = 'new-completion-batch';
            e.why = '新完成批次打斷舊 turn；訊息已送達，同一簽名不重發';
            marked += 1;
          }
          interrupted = interruptConversationTurn(cfg.conversationId, busyProc, 'new-completion-batch');
          if (marked) { try { writeJsonAtomic(cfgFile(branch), cfg); } catch {} }
          if (interrupted.remaining.length) {
            const left = interrupted.remaining[0];
            d.action = 'none';
            d.reason = `想打斷舊 turn 但仍有進程未退出（pid=${left.pid}）→ 本輪唔發新訊息，等下一輪再試`;
          } else {
            busyProc = null;
            logWatch(`[${nowIso()}] ${cfg.title || branch}｜新完成批次打斷舊 turn：killed pids=${interrupted.killedPids.join(',') || '-'}；舊 sent 標 delivered/interrupted（不重發）`);
          }
        }
        if (d.action === 'send') {
          entries = spawnContinue(branch, cfg, ev, d, { dryRun: dry });
          if (!dry) {
            const added = Array.isArray(entries) ? entries : [entries];
            cfg.sent = [...(cfg.sent || []), ...added];
          }
        }
      }
      const firstEntry = Array.isArray(entries) ? entries[0] : entries;
      cfg.lastCheck = { at: d.at, reason: d.reason, action: d.action === 'send' ? (dry ? 'dry-run' : (firstEntry?.status || 'send')) : 'none', candidate: d.candidate || null, masterComplete: !!ev.masterComplete };
      if (!dry) { try { writeJsonAtomic(cfgFile(branch), cfg); } catch {} }
      const batchTag = d.action === 'send'
        ? `SENT${dry ? '(dry)' : ''} ${(d.candidates || [d.candidate]).map((x) => x?.stage || '-').join('+')} ${(d.candidates || [d.candidate]).map((x) => x?.signature || '-').join('+')} pid=${firstEntry?.pid ?? '-'}`
        : 'none';
      const line = `[${d.at}] ${cfg.title || branch}｜${batchTag}｜${d.reason}`;
      console.log(line);
      if (!dry) logWatch(line);
    }
  } finally {
    if (lockFd) { try { unlinkSync(lockFd); } catch {} }
  }
}

function cmdUnregister() {
  const branch = resolve(String(args.folder || ''));
  const cfg = readJson(cfgFile(branch));
  if (cfg) { cfg.enabled = false; cfg.updatedAt = nowIso(); writeJsonAtomic(cfgFile(branch), cfg); }
  unregisterBranch(branch);
  console.log(`[continueWatch] 已除下登記（保留設定與腳本，enabled=false）：${branch}`);
}

// 診斷：印出本分支在 TELA 佇列中仍然 running/queued 的 job（判斷「係唔係仲喺生成」用）
function cmdJobs() {
  const branches = args.folder ? [resolve(String(args.folder))] : (args.all ? allBranches() : allBranches());
  for (const branch of branches) {
    const cfg = readJson(cfgFile(branch)) || {};
    const local = activeTelaProcesses(branch);
    const act = telaActiveJobs(branch);
    console.log(`── ${cfg.title || branch}`);
    console.log(`   本地生成進程：${local.length ? local.map((x) => `pid ${x.pid}`).join('、') : '無'}`);
    console.log(`   TELA 佇列（本分支）：${act.length ? describeActiveJobs(act) : '無'}`);
    console.log(`   判定：${local.length || act.length ? '仍在生成 → 不發「继续」' : '無生成活動'}`);
  }
}

function cmdResetSent() {
  const branch = resolve(String(args.folder || ''));
  const cfg = readJson(cfgFile(branch));
  if (!cfg) { console.error('找不到設定'); process.exit(1); }
  cfg.sent = []; cfg.updatedAt = nowIso();
  writeJsonAtomic(cfgFile(branch), cfg);
  console.log('[continueWatch] 已清 sent 記錄');
}

// 2027-01-02 用戶定：自訂／子鏡 TELA job（唔經 shotQueue 標準鏡頭）都要生成完成後自動發「继续」。
// 用法：continueWatch.mjs watch-job --folder "<branch>" --job-id "<uuid>" [--stage first] [--codes A1,A2]
//        [--require-file "<收集檔>" --require-text "<jobId>" ] [--label "retake7"]
function cmdWatchJob() {
  const branch = resolve(String(args.folder || ''));
  const cfg = readJson(cfgFile(branch));
  if (!cfg) { console.error(`找不到設定：${cfgFile(branch)}（先 register）`); process.exit(1); }
  const jobId = String(args['job-id'] || args.jobId || '').trim();
  if (!/^[0-9a-fA-F-]{8,}$/.test(jobId)) { console.error('缺少或無效 --job-id <TELA job UUID>'); process.exit(1); }
  const stage = String(args.stage || 'first');
  if (!['first', 'second', 'upscale'].includes(stage)) { console.error('--stage 只可用 first／second／upscale'); process.exit(1); }
  const codes = String(args.codes || '').split(',').map((s) => s.trim()).filter(Boolean);
  const entry = {
    jobId,
    stage,
    codes,
    label: args.label ? String(args.label) : '',
    addedAt: nowIso(),
  };
  if (args['require-file']) entry.requireFile = resolve(String(args['require-file']));
  if (args['require-text']) entry.requireText = String(args['require-text']);
  cfg.extraJobs = Array.isArray(cfg.extraJobs) ? cfg.extraJobs : [];
  const idx = cfg.extraJobs.findIndex((x) => String(x?.jobId || '').toLowerCase() === jobId.toLowerCase());
  if (idx >= 0) cfg.extraJobs[idx] = entry; else cfg.extraJobs.push(entry);
  cfg.updatedAt = nowIso();
  writeJsonAtomic(cfgFile(branch), cfg);
  console.log(`[continueWatch] ✓ 已登記自訂 TELA job ${jobId.slice(0, 8)}（${stage} ${codes.join('、') || '-'}）→ 完成時自動在原對話發「${cfg.prompt || '继续'}」${entry.requireFile ? `（等 ${entry.requireFile} 含 ${entry.requireText || '檔案存在'}）` : ''}`);
}

function isDirectRun() {
  if (!process.argv[1]) return false;
  try { return realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url)); } catch { return resolve(process.argv[1]) === fileURLToPath(import.meta.url); }
}
if (isDirectRun()) {
  switch (cmd) {
    case 'register': cmdRegister(); break;
    case 'touch': cmdTouch(); break;
    case 'status': cmdStatus(); break;
    case 'list': cmdList(); break;
    case 'run': cmdRun(); break;
    case 'unregister': cmdUnregister(); break;
    case 'reset-sent': cmdResetSent(); break;
    case 'jobs': cmdJobs(); break;
    case 'watch-job': cmdWatchJob(); break;
    default: console.error(`未知指令：${cmd}`); process.exit(1);
  }
}

export {
  continuePromptFor, continuePromptForBatch, sentEntryNotified, decide, reconcileSent,
  spawnContinue, listResumeProcs, liveResumeProc, interruptConversationTurn,
  evaluateFaceFixCompletions, evaluateExtraJobs,
};
