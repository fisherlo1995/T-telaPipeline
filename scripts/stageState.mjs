// stageState.mjs — 階段狀態標注工具（2026-12-31 r48 新增，用戶定「已經過期的必須要有標注」）
//
// 背景：判作廢的階段片（例：漁兵衛二采 a030d705 實為一采複本、爆炸 A4 系 7 鏡舊片）過去只靠
// `T-007\autoAudit.hold` 暫時封住；hold 一過期就失效，作廢片又會被當成「有片待審」，
// 於是同一類問題（審舊片、拼假母版、催未出片的階段）會重複發生。
// 本工具把「作廢」寫成磁碟上的顯式標注，令所有下游（continueWatch／autoFinish／shotConcat）自然排除：
//   · shotConcat 硬閘只認 status==='done' → 標 voided 後拼不了母版
//   · continueWatch.evaluateStage／evaluateStall 只認 'done' → 不再判「已出片」
//   · autoFinish.evaluateBranch 只認 'done' → 不再拿廢片起審計
//   · reconcileQueue 規則 2 只回寫 running/queued/failed/pending → 不會把 voided 復活
//   · 真片重跑完成後由 secondBatch／reconcile 寫回 done（附 mtime 校驗），標注自然被覆蓋
//
// 用法：
//   node stageState.mjs void --folder <分支> --stage second --all --why "a030d705 二采片實為一采複本，已判作廢"
//   node stageState.mjs void --folder <分支> --stage first --codes A4Q,A4R,A4B1,A4B2,A4B3,A4B4,A5 --why "舊片作廢，已排 ead91d50 重抽"
//   node stageState.mjs expire-holds --all            # 把已過期的 hold 標上 expiredAt
//   node stageState.mjs list --all                    # 睇各分支 voided 數與 hold 狀態
//   可加 --dry-run 只看不改。

import { existsSync, readFileSync, statSync, writeFileSync, renameSync, readdirSync } from 'node:fs';
import { dirname, join, basename, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const homeCandidates = [process.env.TELA_PIPELINE_HOME, 'D:\\Los-TELA-WebUI-Windows', resolve(here, '..', '..', '..')].filter(Boolean);
const TELA_HOME = homeCandidates.find((p) => existsSync(join(p, 'skills'))) || resolve(here, '..', '..', '..');
const REGISTRY = join(TELA_HOME, 'state', 'continueWatch', 'registry.json');
const STAGES = ['first', 'second', 'upscale'];

function parseArgs(argv) {
  const out = { _: [] };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (!a.startsWith('--')) { out._.push(a); continue; }
    const k = a.slice(2);
    const next = argv[i + 1];
    if (next === undefined || next.startsWith('--')) { out[k] = true; } else { out[k] = next; i += 1; }
  }
  return out;
}
const args = parseArgs(process.argv.slice(2));
const cmd = args._[0] || 'list';
const DRY = !!args['dry-run'];
const nowIso = () => new Date().toISOString();

function readJson(f) { try { return JSON.parse(readFileSync(f, 'utf8')); } catch { return null; } }
function writeJsonAtomic(f, value) {
  const tmp = `${f}.tmp-${process.pid}`;
  writeFileSync(tmp, JSON.stringify(value, null, 2), 'utf8');
  renameSync(tmp, f);
}
function log(msg) { console.log(`[stageState] ${msg}`); }

function registryBranches() {
  const r = readJson(REGISTRY) || {};
  const list = Array.isArray(r.branches) ? r.branches : [];
  return [...new Set(list.map((b) => resolve(String(b))))].filter((b) => existsSync(join(b, 'T-007')));
}
function branchesFromArgs() {
  if (args.folder) return [resolve(String(args.folder))];
  return registryBranches();
}

// ── void：把某階段（全部或指定鏡）標作廢 ────────────────────────────────────
function cmdVoid() {
  const branch = args.folder ? resolve(String(args.folder)) : null;
  const stage = String(args.stage || '');
  if (!branch || !STAGES.includes(stage)) {
    console.error('用法：void --folder <分支> --stage first|second|upscale (--all | --codes A1,A2) --why "原因" [--dry-run]');
    process.exit(1);
  }
  const why = String(args.why || '').trim();
  if (!why) { console.error('必須提供 --why（作廢理由，會寫入 shotQueue）'); process.exit(1); }
  const qf = join(branch, 'T-007', 'shotQueue.json');
  const state = readJson(qf);
  if (!state || !Array.isArray(state.items)) { console.error(`讀不到 shotQueue：${qf}`); process.exit(1); }
  const codes = args.all ? null : new Set(String(args.codes || '').split(',').map((s) => s.trim()).filter(Boolean));
  if (!args.all && !codes.size) { console.error('要 --all 或 --codes A1,A2'); process.exit(1); }
  const touched = [];
  for (const it of state.items) {
    if (codes && !codes.has(it.code)) continue;
    const prev = it.stages?.[stage];
    if (!prev) continue;
    if (prev.status === 'voided') continue;
    const rec = {
      at: nowIso(),
      why,
      by: 'stageState',
      prevStatus: prev.status || null,
      jobId: prev.jobId || null,
      file: prev.file || null,
      frames: prev.frames ?? null,
      hadAudit: prev.audit?.status || null,
    };
    touched.push(it.code);
    if (DRY) continue;
    it.stages[stage] = {
      ...prev,
      status: 'voided',
      voided: rec,
      audit: { ...(prev.audit || {}), status: 'voided', voidedAt: rec.at },
    };
  }
  if (!touched.length) { log(`${basename(branch)}／${stage}：無可標作廢的鏡（可能已標 voided）`); return; }
  if (!DRY) {
    state.updatedAt = nowIso();
    state.voidedLog = Array.isArray(state.voidedLog) ? state.voidedLog : [];
    state.voidedLog.push({ at: nowIso(), stage, codes: touched, why });
    if (state.voidedLog.length > 50) state.voidedLog = state.voidedLog.slice(-50);
    writeJsonAtomic(qf, state);
  }
  log(`${basename(branch)}／${stage}：標作廢 ${touched.length} 鏡（${touched.join('、')}）${DRY ? '（dry-run 未寫檔）' : ''}`);
  log(`  理由：${why}`);
  log('  下游影響：shotConcat 拼不了、continueWatch／autoFinish 不再當已出片、真片重跑完成會自動覆蓋回 done');
}

// ── expire-holds：已過期的 hold 標 expiredAt（只標一次，保留歷史）────────────────
function markHoldExpired(file) {
  const h = readJson(file);
  if (!h) return null;
  const until = Date.parse(h.until || '') || 0;
  const expired = !!until && Date.now() >= until;
  if (!expired) return { state: 'active', until: h.until };
  if (h.expiredAt) return { state: 'expired-marked', until: h.until, expiredAt: h.expiredAt };
  if (!DRY) {
    h.expiredAt = nowIso();
    h.expiredNote = '已過期：hold 失效，階段恢復自動審計／通知（若該階段片已標 voided 則仍不會被審）';
    writeJsonAtomic(file, h);
  }
  return { state: 'expired-now-marked', until: h.until };
}

function cmdExpireHolds() {
  const branches = branchesFromArgs();
  if (!branches.length) { log('沒有已登記分支'); return; }
  for (const b of branches) {
    for (const name of ['autoAudit.hold', 'continueHold.json']) {
      const f = join(b, 'T-007', name);
      if (!existsSync(f)) continue;
      const r = markHoldExpired(f);
      if (!r) continue;
      if (r.state === 'active') log(`${basename(b)}｜${name}：仍有效（至 ${r.until}）`);
      else if (r.state === 'expired-marked') log(`${basename(b)}｜${name}：[已過期] 早已標（${r.expiredAt}，原至 ${r.until}）`);
      else if (r.state === 'expired-now-marked') log(`${basename(b)}｜${name}：[已過期] 已標 expiredAt（原至 ${r.until}）${DRY ? '（dry-run）' : ''}`);
    }
  }
}

// ── list：睇 voided 與 hold 狀態 ────────────────────────────────────────────
function cmdList() {
  const branches = branchesFromArgs();
  if (!branches.length) { log('沒有已登記分支'); return; }
  for (const b of branches) {
    const state = readJson(join(b, 'T-007', 'shotQueue.json')) || {};
    const items = Array.isArray(state.items) ? state.items : [];
    const parts = [];
    for (const st of STAGES) {
      const total = items.length;
      if (!total) continue;
      let done = 0, voided = 0;
      for (const it of items) {
        const info = it.stages?.[st] || {};
        if (info.status === 'done') done += 1;
        if (info.status === 'voided') voided += 1;
      }
      parts.push(`${st} done ${done}/${total}${voided ? `、voided ${voided}` : ''}`);
    }
    const holds = [];
    for (const name of ['autoAudit.hold', 'continueHold.json']) {
      const f = join(b, 'T-007', name);
      if (!existsSync(f)) continue;
      const h = readJson(f) || {};
      const until = Date.parse(h.until || '') || 0;
      const expired = !!until && Date.now() >= until;
      holds.push(`${name}${h.stage ? `(stage=${h.stage})` : ''}${expired ? `[已過期${h.expiredAt ? '·已標注' : '·未標注'}]` : '[有效]'}`);
    }
    log(`${basename(b)}：${parts.join('；') || '無鏡'}${holds.length ? `｜${holds.join('｜')}` : ''}`);
  }
}

switch (cmd) {
  case 'void': cmdVoid(); break;
  case 'expire-holds': cmdExpireHolds(); break;
  case 'list': cmdList(); break;
  default: console.error(`未知指令：${cmd}（void｜expire-holds｜list）`); process.exit(1);
}
