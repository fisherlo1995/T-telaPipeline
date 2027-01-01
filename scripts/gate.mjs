#!/usr/bin/env node
// gate.mjs — T-telaPipeline 的交付記錄與關卡驗證。
// 2027-01-01 用戶新流程（v2.9.1）：
//   - 只有兩個要等用戶「通過」的人工 Gate：① G 系列 Step 1Z 劇本審計版（deliver --stage review）② Gate 1 一采（approvals.first，gate.mjs record --gate first）。
//   - 二采／超分改為「自動關卡」：全鏡 T-008 PASS ＋ 母版存在且唔早於最後鏡頭 → 即刻自動接落去（唔使等用戶通過）：
//       二采全 PASS → shotConcat second → 直接 shotQueue --stage upscale --auto
//       超分全 PASS → shotConcat upscale → 直接 T-009 後期（BGM／文案／封面；代理自己揀 BGM，唔停 BGM 試聽 Gate）
//   - 最終預覽交付（一次過發）：超分帶鏡號副本 master_upscale_labeled.mp4 ＋ 帶 BGM 帶鏡號副本 T-009\final_master_labeled.mp4 ＋ 封面＋報告 → deliver --stage upscale ＋ deliver --stage final → 發完即停。
//   - 用戶回覆「通過／交付／成片」→ `gate.mjs accept --note "<原文>"` → 發乾淨冇鏡號母版 T-009\final_master.mp4。
// 只讀 shotQueue.json 與 master_*.mp4，額外把 Gate 證據寫到 <分支目錄>/T-007/gateApprovals.json；
// 不改動 T-007／T-008／T-009 任何原始腳本與輸出目錄。
//
// 用法（cwd 不限）：
//   node skills/T-telaPipeline/scripts/gate.mjs status --folder "<分支目錄>"
//   node skills/T-telaPipeline/scripts/gate.mjs record --folder "<分支目錄>" --gate first --note "<用戶確認原文>"   （只 first 係人工 Gate）
//   node skills/T-telaPipeline/scripts/gate.mjs verify --folder "<分支目錄>" --gate first|second|upscale|all        （second／upscale＝自動關卡驗證）
//   node skills/T-telaPipeline/scripts/gate.mjs accept --folder "<分支目錄>" --note "<用戶原文>"                     （用戶講「通過／交付／成片」後記錄，之後發乾淨冇鏡號 final_master.mp4）
//   node skills/T-telaPipeline/scripts/gate.mjs revoke --folder "<分支目錄>" --gate first
//   node skills/T-telaPipeline/scripts/gate.mjs deliver --folder "<分支目錄>" --stage first|upscale|final|review [--stage second 舊項目相容] --url "<FileBatchUpload URL>" --reports "<報告1>|<報告2>" [--note "…"]
//   （deliver＝記錄「該母版已用 RichMediaCard 發給用戶、等用戶回覆」到 T-007/deliveryState.json；交付即停、等用戶回覆先繼續）
//   （2026-12-30 用戶定：所有交付都用帶鏡號審閱副本——deliver 自動經 shotLabelPreview.mjs 生成／核對並記錄 displayFile／displaySha256；
//     FileBatchUpload／RichMediaCard 必須上傳 displayFile（master_*_labeled.mp4／final_master_labeled.mp4），母版 keep 乾淨。）
//
// 規則：
//   - first 的權威記錄是 shotQueue.json 的 approvals.first（由 shotQueue.mjs --approve first 寫入）；record 只是把其鏡像到 gateApprovals.json。
//   - second／upscale 已唔再需要 approvals／gateApprovals 記錄：verify 直接核「全鏡 done + T-008 PASS + 母版存在且唔早於最後鏡頭」。
//     （舊項目若仍有 approvals.second／gates.upscale，只作歷史，唔再參與放行。）
//   - verify 會比對現時檔案：任何一采改動或母版重新合成 → 舊確認自動作廢。

import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { evaluateStoryboardCoverage } from './storyboardCoverageCheck.mjs';

// shotPlanLib.mjs 解析：T 技能自包含，優先讀同目錄內建版本（舊安裝目錄才回退兄弟 v7）。
const here = dirname(fileURLToPath(import.meta.url));
const libCandidates = [
  resolve(here, 'shotPlanLib.mjs'),
  resolve(here, '..', 'scripts', 'shotPlanLib.mjs'),
];
const libPath = libCandidates.find((p) => existsSync(p));
if (!libPath) { console.error(`[gate] ✗ 找不到 shotPlanLib.mjs（嘗試：${libCandidates.join(' | ')}）`); process.exit(1); }
const {
  STAGES, STAGE_LABEL, STAGE_SUFFIX, fullMasterFile, fileSha256, shotAuditPassed,
  auditDirFor, stageStateDigest, probeFrameCount,
} = await import(pathToFileURL(libPath).href);

void STAGE_SUFFIX; void auditDirFor;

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
const cmd = args._cmd || (args.stage ? 'status' : '');
const folder = args.folder || args.branch;
const GATES = ['first', 'second', 'upscale'];

function fail(msg) { console.error(`[gate] ✗ ${msg}`); process.exit(1); }
function nowIso() { return new Date().toISOString(); }

function readJson(file) {
  try { return JSON.parse(readFileSync(file, 'utf8')); } catch { return null; }
}

if (!folder) fail('缺少 --folder "<分支目錄>"');
const branch = resolve(String(folder));
const t7 = join(branch, 'T-007');
const queueFile = join(t7, 'shotQueue.json');
const gateFile = join(t7, 'gateApprovals.json');

if (!existsSync(t7)) fail(`找不到 T-007 目錄：${t7}`);

function loadState() {
  if (!existsSync(queueFile)) return null;
  return readJson(queueFile);
}

function loadGates() {
  const g = readJson(gateFile) || {};
  g.version = g.version || 1;
  g.branchDir = g.branchDir || branch;
  g.gates = g.gates || {};
  return g;
}

// ── 交付記錄（交付即停・對話續跑，2026-12-25 用戶定）──────────────────────
// T-007/deliveryState.json：記錄每個母版已於哪個時間用 RichMediaCard 發給用戶、當時母版的 SHA-256，
// 令新一輪對話（即使上一個豆包會話已超時）可以由 gate.mjs status 直接知道「已交付出、等用戶回覆」。
const deliveryFile = join(t7, 'deliveryState.json');
const DELIVER_STAGES = ['first', 'second', 'upscale', 'final', 'review'];
const DELIVER_LABEL = { first: '一采母版', second: '二采母版', upscale: '超分母版', final: '完整成片', review: '首輪一采台詞審閱版' };

function loadDeliveries() {
  const d = readJson(deliveryFile) || {};
  d.version = d.version || 1;
  d.branchDir = d.branchDir || branch;
  d.deliveries = d.deliveries || {};
  return d;
}

function deliverTarget(stage) {
  if (stage === 'final') return join(branch, 'T-009', 'final_master.mp4');
  return fullMasterFile(t7, stage === 'review' ? 'first' : stage);
}

// 2026-12-30 用戶定：所有交付都用「帶鏡號審閱副本」（畫面左上角燒錄鏡號），母版本體保持乾淨。
// first／second／upscale／review → T-007\delivery\master_<stage>_labeled.mp4；final → T-009\final_master_labeled.mp4。
function deliveredCopyTarget(stage) {
  if (stage === 'final') {
    return { stage: 'final', file: join(branch, 'T-009', 'final_master_labeled.mp4'), meta: join(branch, 'T-009', 'final_master_labeled.json') };
  }
  const s = stage === 'review' ? 'first' : stage;
  return { stage: s, file: join(t7, 'delivery', `master_${s}_labeled.mp4`), meta: join(t7, 'delivery', `master_${s}_labeled.json`) };
}

// 交付必須「母版 MP4 ＋ 報告」一齊發（2026-12-25 用戶定：除 MP4 外也要報告，否則用戶唔知發生咩事）
function defaultReports(stage) {
  if (stage === 'final') return [join(branch, 'T-009', 'bgmCoverReport.md')];
  if (stage === 'review') return [];
  return [join(branch, 'T-008', 'gate', stage, 'gateReport.md')];
}

function deliveryState(stage) {
  const d = loadDeliveries();
  const rec = d.deliveries?.[stage];
  if (!rec) return { state: 'none' };
  const file = rec.file && existsSync(rec.file) ? rec.file : deliverTarget(stage);
  if (!existsSync(file)) return { state: 'missing', rec };
  let curSha = null;
  try { curSha = fileSha256(file); } catch {}
  if (!curSha) return { state: 'missing', rec };
  if (rec.sha256 !== curSha) return { state: 'stale', rec, curSha, reason: 'masterChanged' };
  // 2026-12-30：新交付必須有「帶鏡號審閱副本」記錄；舊記錄（冇 displayFile）保留為已交付（legacy），唔強制重發；
  // 有新記錄時副本要對得上現時母版（sidecar sourceSha256），副本缺失／改動／過期即當舊交付失效。
  if (!rec.displayFile) return { state: 'delivered', rec, curSha, legacy: true };
  if (!rec.displaySha256) return { state: 'stale', rec, curSha, reason: 'noLabelCopy' };
  if (!existsSync(rec.displayFile)) return { state: 'stale', rec, curSha, reason: 'labelMissing' };
  const copy = deliveredCopyTarget(stage);
  let copySha = null;
  try { copySha = fileSha256(rec.displayFile); } catch {}
  if (copySha !== rec.displaySha256) return { state: 'stale', rec, curSha, reason: 'labelChanged' };
  try {
    // deliver 會把 sidecar 內容直接寫入 displayMeta（物件）；舊記錄／其他來源可能是路徑字串，兩種都支援
    const dm = rec.displayMeta;
    const meta = dm && typeof dm === 'object' ? dm : JSON.parse(readFileSync(dm || copy.meta, 'utf8'));
    if (meta.sourceSha256 !== curSha || meta.outputSha256 !== copySha) return { state: 'stale', rec, curSha, reason: 'labelStale' };
  } catch { return { state: 'stale', rec, curSha, reason: 'labelMetaMissing' }; }
  return { state: 'delivered', rec, curSha };
}

function deliveryLine(stage) {
  const dv = deliveryState(stage);
  if (dv.state === 'delivered') {
    if (stage === 'final' && dv.rec.userApproved) {
      return `交付：最終預覽已發送 ${dv.rec.deliveredAt}｜用戶已於 ${dv.rec.userApproved.at} 回覆「通過／交付／成片」（note="${String(dv.rec.userApproved.note || '').slice(0, 60)}"）→ 已／要發乾淨冇鏡號母版 T-009\\final_master.mp4（本機路徑＋env_id RichMediaCard）`;
    }
    const rep = (dv.rec.reports || []).filter((r) => r && r.file && existsSync(r.file));
    const repTxt = rep.length ? `｜報告 ${rep.length} 份（${rep.map((r) => r.file.split(/[\\/]/).pop()).join('、')}）` : '｜⚠ 報告檔未找到（回覆正文要有完整交付摘要）';
    const copyName = dv.rec.displayFile ? dv.rec.displayFile.split(/[\\/]/).pop() : '';
    const copyTxt = copyName ? `｜帶鏡號副本 ${copyName}（sha256=${String(dv.rec.displaySha256 || '').slice(0, 16)}…）` : '｜⚠ 舊交付冇帶鏡號副本（新交付一律用帶鏡號副本）';
    return `交付：已發送 ${dv.rec.deliveredAt}｜母版 sha256=${String(dv.rec.sha256).slice(0, 16)}…${copyTxt}${repTxt}｜等用戶回覆`;
  }
  if (dv.state === 'stale') {
    if (dv.reason && String(dv.reason).startsWith('label')) return '交付：舊交付已失效（帶鏡號副本缺失／過期／對不上母版，要重新 shotConcat／gate.mjs deliver 再發）';
    if (dv.reason === 'noLabelCopy') return '交付：舊交付冇帶鏡號副本記錄（要重新 shotConcat／gate.mjs deliver 發帶鏡號副本）';
    return '交付：舊交付已失效（母版內容已變，要重新發送＋gate.mjs deliver，並附最新報告）';
  }
  if (dv.state === 'missing') return '交付：交付後母版檔案不見了（要重新合成＋發送）';
  return '交付：尚未記錄發送（FileBatchUpload 帶鏡號副本 → RichMediaCard 後要跑 gate.mjs deliver，並用 --reports 附報告）';
}

function stageCounts(state, stage) {
  const items = state.items || [];
  let done = 0, pass = 0, failedAudit = 0, notGenerated = 0;
  const failCodes = [];
  for (const it of items) {
    const info = it.stages?.[stage] || {};
    const okFile = info.status === 'done' && info.file && existsSync(info.file);
    if (okFile) done += 1; else { notGenerated += 1; continue; }
    if (shotAuditPassed(branch, it.code, stage)) pass += 1; else { failedAudit += 1; failCodes.push(it.code); }
  }
  return { total: items.length, done, pass, failedAudit, notGenerated, failCodes };
}

function checkoutApproval(state, gate) {
  // 對應 shotQueue.mjs 的 approvalGate()：approvals 存在 + 母版存在 + shotDigest 未變 + masterSha256 未變
  if (!state) return { ok: false, reason: 'shotQueue.json 不存在' };
  const a = state.approvals?.[gate];
  if (!a) return { ok: false, reason: `尚未記錄 ${STAGE_LABEL[gate]} 確認（shotQueue --approve ${gate}）` };
  const master = fullMasterFile(t7, gate);
  if (!existsSync(master)) return { ok: false, reason: `找不到母版 ${master}` };
  if (a.shotDigest !== stageStateDigest(state, gate)) return { ok: false, reason: `${STAGE_LABEL[gate]}確認已失效：分鏡檔案／job 已改動` };
  const sha = fileSha256(master);
  if (a.masterSha256 !== sha) return { ok: false, reason: `${STAGE_LABEL[gate]}母版內容與用戶確認時不一致（master_${gate}.mp4 已變）` };
  return { ok: true, approvedAt: a.approvedAt, note: a.note, masterFrames: a.masterFrames, masterSha256: sha };
}

// 2027-01-01 用戶新流程：二采／超分唔再係人工 Gate——唔使 approvals／gateApprovals 記錄。
// 「自動關卡」通過條件＝全鏡 done（檔案存在）＋全鏡 T-008 審計 PASS＋母版存在且 mtime 唔早於最新鏡頭檔案。
// 二采通過 → 直接 shotQueue --stage upscale --auto；超分通過 → 直接 T-009 後期。
function autoStageCheck(state, stage) {
  if (!state) return { ok: false, reason: 'shotQueue.json 不存在' };
  const c = stageCounts(state, stage);
  if (c.total === 0) return { ok: false, reason: '冇鏡頭' };
  if (c.done !== c.total) return { ok: false, reason: `${STAGE_LABEL[stage]}未全部生成（done ${c.done}/${c.total}）` };
  if (c.pass !== c.total) {
    return { ok: false, reason: `${STAGE_LABEL[stage]} T-008 審計未全 PASS（${c.pass}/${c.total}${c.failCodes.length ? `；待重做 ${c.failCodes.join(',')}` : ''}）` };
  }
  const master = fullMasterFile(t7, stage);
  if (!existsSync(master)) return { ok: false, reason: `${STAGE_LABEL[stage]}母版 master_${stage}.mp4 未合成（請 shotConcat --stage ${stage} --segment all）` };
  let latestShot = 0;
  for (const it of state.items || []) {
    const f = it.stages?.[stage]?.file;
    try { if (f && existsSync(f)) latestShot = Math.max(latestShot, statSync(f).mtimeMs); } catch {}
  }
  let masterMtime = 0;
  try { masterMtime = statSync(master).mtimeMs; } catch {}
  if (masterMtime + 3000 < latestShot) {
    return { ok: false, reason: `${STAGE_LABEL[stage]}母版早於最新鏡頭（分鏡重抽後未重拼；請 shotConcat --stage ${stage} --segment all）` };
  }
  let masterFrames = null;
  try { const n = probeFrameCount(master); if (Number.isFinite(n) && n > 0) masterFrames = n; } catch {}
  return { ok: true, auto: true, masterFile: master, masterFrames };
}

function verifyGate(state, gates, gate) {
  if (gate === 'first') return checkoutApproval(state, gate);
  if (gate === 'second' || gate === 'upscale') return autoStageCheck(state, gate);
  return { ok: false, reason: `未知 gate：${gate}` };
}

function line(s = '') { console.log(s); }

function printStatus() {
  const state = loadState();
  const gates = loadGates();
  line(`分支目錄：${branch}`);
  if (!state) {
    line('shotQueue.json：不存在 → 尚未開始（執行 shotQueue.mjs --stage first --auto 建立分段計畫並一采）');
    return;
  }
  line(`shotQueue：version ${state.version}｜mode ${state.mode}｜${(state.items || []).length} 鏡`);
  for (const stage of STAGES) {
    const c = stageCounts(state, stage);
    line(`\n[${STAGE_LABEL[stage]} ${stage}] done ${c.done}/${c.total}｜審計 PASS ${c.pass}/${c.total}｜待重做 ${c.failedAudit}${c.failCodes.length ? `（${c.failCodes.join(',')}）` : ''}`);
    const master = fullMasterFile(t7, stage);
    if (existsSync(master)) {
      line(`  master_${stage}.mp4：存在（${(fileSize(master) / 1048576).toFixed(1)} MB）`);
    } else {
      line(`  master_${stage}.mp4：不存在`);
    }
    if (stage === 'first') {
      const a = state.approvals?.first;
      const v = verifyGate(state, gates, 'first');
      line(`  Gate 1 確認（人工 Gate）：${a ? `已記錄 ${a.approvedAt}｜note="${String(a.note || '').slice(0, 60)}"` : '未記錄（等用戶回覆「通過」）'}｜驗證：${v.ok ? 'OK' : `未通過（${v.reason}）`}`);
    } else {
      const v = verifyGate(state, gates, stage);
      line(`  自動關卡（免人工確認）：${v.ok ? '✅ 通過（全鏡 T-008 PASS＋母版已合成）' : `未通過（${v.reason}）`}`);
    }
    if (existsSync(master)) line(`  ${deliveryLine(stage)}`);
  }
  {
    const dvFinal = deliveryState('final');
    const finalMaster = deliverTarget('final');
    if (dvFinal.state !== 'none' || existsSync(finalMaster)) {
      line(`\n[完整成片 T-009\\final_master.mp4] ${existsSync(finalMaster) ? `存在（${(fileSize(finalMaster) / 1048576).toFixed(1)} MB）` : '不存在'}`);
      line(`  ${deliveryLine('final')}`);
    }
  }
  // G 系列首輪一采台詞審閱版（2026-12-30 用戶定：只有 G 系列；R 技能不設劇本審閱版，直接一采→T-008 審計全 PASS→Gate 1）：
  // <branch>\G-002\script.json 存在且 approval.status 未 approved → 唔做 T-008 審計，直接合成 master_first 發帶鏡號副本 MP4＋逐鏡台詞表。
  const gScriptFile = join(branch, 'G-002', 'script.json');
  const series = existsSync(gScriptFile)
    ? { key: 'G', label: 'G 系列', scriptFile: gScriptFile, scriptStep: 'G-002', dirs: 'G-002／G-003／G-004', check: 'g-check-*', dialogue: 'skills\\剧本生成技能\\G-剧本生成技能\\scripts\\g-dialogue-list.mjs' }
    : null;
  const seriesScriptFile = series ? series.scriptFile : '';
  const seriesScript = series ? readJson(seriesScriptFile) : null;
  if (seriesScript && String(seriesScript.approval?.status || 'pending') !== 'approved') {
    const c = stageCounts(state, 'first');
    line(`\n下一步建議（G 系列首輪一采台詞審閱版 — 唔做 T-008 審計；交付用帶鏡號副本 master_first_labeled.mp4）：`);
    const dvReview = deliveryState('review');
    if (dvReview.state === 'delivered' && c.done === c.total && c.pass > 0) {
      line(`  → 台詞審閱版已於 ${dvReview.rec.deliveredAt} 交付（${dvReview.rec.displayFile ? `帶鏡號副本 ${dvReview.rec.displayFile}` : '母版 master_first.mp4（舊交付，無帶鏡號副本）'}｜母版 sha256=${String(dvReview.rec.sha256).slice(0, 16)}…）→ 交付即停，等用戶回覆：修改 → 改劇本／分鏡／提示詞三層＋check PASS＋sync → 只重抽受影響鏡 → shotConcat --skipAuditGate → 再 FileBatchUpload／<RichMediaCard>／gate.mjs deliver --stage review；「通過」→ 寫 ${series.scriptStep}/script.json approval.status="approved" → T-008 逐鏡審計 → Gate 1`);
      return;
    }
    if (c.done === 0) {
      line(`  → 一采：node skills\\T-telaPipeline\\scripts\\shotQueue.mjs --folder "${branch}" --stage first --auto → shotConcat.mjs --folder "${branch}" --stage first --segment all --skipAuditGate → FileBatchUpload → <RichMediaCard> 發帶鏡號副本 master_first_labeled.mp4＋逐鏡台詞表（node ${series.dialogue} "${branch}"）→ gate.mjs deliver --stage review --url "<URL>" → 立即結束回覆，等用戶回覆修改／通過`);
    } else if (c.done < c.total) {
      const missing = (state.items || []).filter((it) => { const info = it.stages?.first || {}; return !(info.status === 'done' && info.file && existsSync(info.file)); }).map((it) => it.code);
      line(`  → 一采只補做未完成鏡 ${missing.join(',')}：node skills\\T-telaPipeline\\scripts\\shotQueue.mjs --folder "${branch}" --stage first --code ${missing.join(',')} --force → 全片 done 後 shotConcat.mjs --stage first --segment all --skipAuditGate → 發帶鏡號副本 master_first_labeled.mp4＋逐鏡台詞表 → gate.mjs deliver --stage review --url "<URL>"`);
    } else {
      line(`  → shotConcat.mjs --folder "${branch}" --stage first --segment all --skipAuditGate → FileBatchUpload → <RichMediaCard> 發帶鏡號副本 master_first_labeled.mp4＋逐鏡台詞表（node ${series.dialogue} "${branch}"）→ gate.mjs deliver --stage review --url "<URL>" → 立即結束回覆，等用戶回覆修改（可改台詞，亦可改劇本／分鏡：加減鏡、改鏡長、改切點 → 同步改 ${series.dirs} 及 script/storyboard，重算 17k+5、code、R 式分段 → ${series.check} PASS → sync → 只重抽受影響鏡；鏡數／時長／分段變就重建 shotQueue → shotConcat --skipAuditGate 重拼再發）；用戶明確「通過」後寫 ${series.scriptStep}/script.json approval.status="approved"（${series.check.replace('*', 'script')} PASS＋sync），之後才返 T-008 逐鏡審計 → Gate 1`);
    }
    return;
  }
  line('\n下一步建議：');
  // ── Gate 1（一采）＝唯一要等用戶「通過」的影片 Gate（G Step 1Z 已在上面另處理）──
  {
    const c = stageCounts(state, 'first');
    if (c.done < c.total) {
      const missing = (state.items || []).filter((it) => { const info = it.stages?.first || {}; return !(info.status === 'done' && info.file && existsSync(info.file)); }).map((it) => it.code);
      if (c.done > 0) line(`  → 一采：只補做未完成鏡 ${missing.join(',')}（單鏡 lineage，其他鏡不受影響）：node skills/T-telaPipeline/scripts/shotQueue.mjs --folder "${branch}" --stage first --code ${missing.join(',')} --force → 逐鏡 T-008 審計 → shotConcat.mjs --stage first --segment all → 重新走 Gate 1`);
      else line(`  → 一采：node skills/T-telaPipeline/scripts/shotQueue.mjs --folder "${branch}" --stage first --auto（然後逐鏡 T-008 審計）`);
      return;
    }
    if (c.pass < c.total) {
      line(`  → 一采：重抽/複審 ${c.failCodes.join(',')}（shotQueue --stage first --code <鏡> --force → prepareAudit.py → 審計）`);
      return;
    }
    const v = verifyGate(state, gates, 'first');
    if (!v.ok) {
      const dv = deliveryState('first');
      const deliverCmd = `node skills/T-telaPipeline/scripts/gate.mjs deliver --folder "${branch}" --stage first --url "<FileBatchUpload URL>" --reports "<T-008\\gate\\first\\gateReport.md|auditReport.html>"`;
      if (dv.state === 'delivered') {
        line(`  → Gate 1 已交付並等用戶回覆：${dv.rec.displayFile ? `帶鏡號副本 ${dv.rec.displayFile.split(/[\\/]/).pop()}` : '母版 master_first.mp4（舊交付，無帶鏡號副本）'} 已於 ${dv.rec.deliveredAt} 發送（母版 sha256=${String(dv.rec.sha256).slice(0, 16)}…）→ 交付即停；收到用戶明確回覆「通過」後才執行 shotQueue.mjs --folder "${branch}" --approve first --note "<用戶原文>"，再 gate.mjs record --gate first --note "<用戶原文>" → 二采（之後全自動）`);
      } else {
        const redo = dv.state === 'stale' ? '（舊交付已失效，要重新發送）' : '';
        line(`  → Gate 1 合成 node skills/T-telaPipeline/scripts/shotConcat.mjs --folder "${branch}" --stage first --segment all → FileBatchUpload → <RichMediaCard> 發帶鏡號副本 master_first_labeled.mp4＋報告給用戶 → ${deliverCmd} → 立即結束回覆（交付即停），等用戶明確回覆「通過」後才執行 shotQueue.mjs --folder "${branch}" --approve first --note "<用戶原文>"，再 gate.mjs record --gate first --note "<用戶原文>"${redo}（之後二采→超分→T-009 全自動）`);
      }
      return;
    }
  }
  // ── Gate 1 已通過：二采 → 超分 → T-009 全部自動接落去（2027-01-01 新流程，唔使再等用戶「通過」）──
  for (const stage of ['second', 'upscale']) {
    const c = stageCounts(state, stage);
    const nextHint = stage === 'second'
      ? '全鏡 PASS 後唔使等用戶，直接 shotQueue.mjs --stage upscale --auto（超分）'
      : '全鏡 PASS 後唔使等用戶，直接做 T-009 後期（prepareBgmCover.py → BGM／文案／封面 → 最終預覽交付）';
    if (c.done < c.total) {
      const missing = (state.items || []).filter((it) => { const info = it.stages?.[stage] || {}; return !(info.status === 'done' && info.file && existsSync(info.file)); }).map((it) => it.code);
      if (c.done > 0) line(`  → ${STAGE_LABEL[stage]}（自動）：只補做未完成鏡 ${missing.join(',')}（單鏡 lineage，其他鏡不受影響）：node skills/T-telaPipeline/scripts/shotQueue.mjs --folder "${branch}" --stage ${stage} --code ${missing.join(',')} --force → 逐鏡 T-008 審計 → shotConcat.mjs --stage ${stage} --segment all → ${nextHint}`);
      else line(`  → ${STAGE_LABEL[stage]}（自動）：node skills/T-telaPipeline/scripts/shotQueue.mjs --folder "${branch}" --stage ${stage} --auto → 逐鏡 T-008 審計 → ${nextHint}`);
      return;
    }
    if (c.pass < c.total) {
      line(`  → ${STAGE_LABEL[stage]}（自動）：重抽/複審 ${c.failCodes.join(',')}（shotQueue --stage ${stage} --code <鏡> --force → prepareAudit.py → 審計）→ 全 PASS 後 shotConcat --stage ${stage} --segment all → ${nextHint}`);
      return;
    }
    const a = autoStageCheck(state, stage);
    if (!a.ok) {
      line(`  → ${STAGE_LABEL[stage]}（自動）：${a.reason} → node skills/T-telaPipeline/scripts/shotConcat.mjs --folder "${branch}" --stage ${stage} --segment all → ${nextHint}`);
      return;
    }
  }
  const finalMaster = deliverTarget('final');
  const dvFinalState = deliveryState('final');
  if (!existsSync(finalMaster)) {
    line(`  → Gate 1 已通過、二采／超分（自動）全 PASS：直接做 T-009（唔使等用戶）——node skills/T-telaPipeline/scripts/prepareBgmCover.py --video "${join(t7, 'master_upscale.mp4')}" --folder "${branch}" --projectDir "${branch}" ... → 步驟 0 BGM 分流（要另配就由代理自己調研／揀 B#／L*／R*，唔停 BGM 試聽 Gate）→ 合成／混音／母帶 → 封面 → 文案 → bgmCoverReport.md → sync T-009 → 最終預覽交付`);
  } else if (dvFinalState.state === 'delivered' && dvFinalState.rec.userApproved) {
    line(`  → 用戶已於 ${dvFinalState.rec.userApproved.at} 回覆「通過／交付／成片」（note="${String(dvFinalState.rec.userApproved.note || '').slice(0, 60)}"）：發乾淨冇鏡號母版 T-009\\final_master.mp4（本機檔案路徑＋env_id 嘅 <RichMediaCard>；先 copy 到當前 project_directory）→ 流程完成（發布用 S-socialPublish）`);
  } else if (dvFinalState.state === 'delivered') {
    line(`  → 最終預覽已於 ${dvFinalState.rec.deliveredAt} 交付（超分帶鏡號副本 master_upscale_labeled.mp4 ＋ 帶 BGM 帶鏡號副本 final_master_labeled.mp4 ＋ 封面／報告）→ 交付即停，等用戶回覆：講「通過／交付／成片」→ gate.mjs accept --note "<原文>" → 用「本機檔案路徑＋env_id」<RichMediaCard> 發乾淨冇鏡號母版 T-009\\final_master.mp4；講修改意見 → 按問題鏡流程改後重做並重發最終預覽`);
  } else {
    const redo = dvFinalState.state === 'stale' ? '（舊交付已失效，要重新發送）' : '';
    line(`  → 完整成片 T-009\\final_master.mp4 已存在${redo}：做最終預覽交付——（超分帶鏡號副本若未交付：gate.mjs deliver --folder "${branch}" --stage upscale --url "<超分副本 URL>" --reports "<T-008\\gate\\upscale\\gateReport.md|auditReport.html>"）→ FileBatchUpload 上傳 T-009\\final_master_labeled.mp4 取 URL → <RichMediaCard> 同一 tag 放超分帶鏡號副本＋帶 BGM 帶鏡號副本（+封面）→ present_files 發 T-009\\bgmCoverReport.md／coverSheet.jpg／主封面／gateReport.md／caption.md／hashtags.json → 正文貼文案＋Hashtag＋交付摘要 → gate.mjs deliver --folder "${branch}" --stage final --url "<URL>" --reports "<T-009\\bgmCoverReport.md|封面|coverSheet.jpg|caption.md|hashtags.json>" → 立即結束回覆（交付即停），等用戶回覆「通過／交付／成片」或修改意見`);
  }
}

function fileSize(file) {
  try { return statSync(file).size; } catch { return 0; }
}

function cmdRecord() {
  const gate = String(args.gate || '');
  if (gate === 'second' || gate === 'upscale') {
    fail(`2027-01-01 新流程：${STAGE_LABEL[gate]}（${gate}）已改為「自動關卡」，唔使 gate.mjs record——全鏡 T-008 PASS＋母版存在就自動接落去（可用 gate.mjs verify --gate ${gate} 核對；唔使等用戶通過）`);
  }
  if (gate !== 'first') fail('record 的 --gate 只接受 first（2027-01-01 新流程：只有 Gate 1 一采係要等用戶「通過」的人工 Gate；second／upscale 已改自動關卡）');
  const note = String(args.note || '').trim();
  if (!note) fail('record 必須加 --note "<用戶確認原文或摘要>"（禁止無確認自動通過）');
  const state = loadState();
  if (!state) fail('shotQueue.json 不存在，無法記錄');
  const gates = loadGates();
  const master = fullMasterFile(t7, gate);
  if (!existsSync(master)) fail(`找不到母版 ${master}：請先 shotConcat.mjs --folder "${branch}" --stage ${gate} --segment all`);
  // 目標分鏡全集覆蓋硬閘（2026-12-28 用戶定）：Gate 記錄前必須核完 T-003 全部鏡 → 白模全集 → 提示詞 → shotQueue → 母版；
  // 缺一鏡（例漏掉充電器內部 5 鏡）即不得記 Gate 通過。
  const firstApprovedForCov = Boolean(state.approvals && state.approvals.first && state.approvals.first.approvedAt);
  const cov = evaluateStoryboardCoverage(branch, { stage: gate, scope: 'all', skipWhitebox: !firstApprovedForCov, write: true });
  if (cov.overall !== 'PASS') {
    fail(`目標分鏡全集覆蓋硬閘 FAIL（${gate}，見 T-008/storyboardCoverage_${gate}.json）：\n  - ${cov.fails.join('\n  - ')}`);
  }

  const v = checkoutApproval(state, gate);
  if (!v.ok) fail(`shotQueue 的 ${STAGE_LABEL[gate]} 確認無效：${v.reason}。請先用戶回覆「通過」→ shotQueue.mjs --approve first --note "…" 記錄，再執行本 command。`);
  const a = state.approvals[gate];
  gates.gates[gate] = {
    approvedAt: a.approvedAt, note: a.note, masterFile: a.masterFile || master,
    masterFrames: a.masterFrames ?? null, masterSha256: a.masterSha256, shotDigest: a.shotDigest,
    recordedAt: nowIso(), source: `shotQueue.approvals.${gate}`,
  };
  gates.updatedAt = nowIso();
  writeFileSync(gateFile, `${JSON.stringify(gates, null, 2)}\n`, 'utf8');
  const g = gates.gates[gate];
  line(`[gate] ✓ 已記錄 ${STAGE_LABEL[gate]}（${gate}）確認：${g.approvedAt}｜note="${g.note}"｜masterSha256=${String(g.masterSha256).slice(0, 16)}…`);
  line(`[gate] 寫入：${gateFile}`);
  line('[gate] 下一步（2027-01-01 新流程）：二采自動開始 —— shotQueue.mjs --folder "<分支>" --stage second --auto → 逐鏡 T-008 審計 → 全 PASS → shotConcat --stage second --segment all → 直接 shotQueue --stage upscale --auto（唔使等用戶）');
}

function cmdVerify() {
  const gate = String(args.gate || 'all');
  const state = loadState();
  const gates = loadGates();
  const targets = gate === 'all' ? GATES : [gate];
  let allOk = true;
  for (const t of targets) {
    if (!GATES.includes(t)) fail(`未知 gate：${t}`);
    const v = verifyGate(state, gates, t);
    if (!v.ok) allOk = false;
    if (t === 'first') {
      line(`${STAGE_LABEL[t]}（${t}，人工 Gate）：${v.ok ? 'OK' : 'FAIL'}${v.ok ? `｜${v.approvedAt}｜note="${v.note}"` : `｜${v.reason}`}`);
    } else {
      line(`${STAGE_LABEL[t]}（${t}，自動關卡・免人工確認）：${v.ok ? `OK｜母版 ${v.masterFile}${v.masterFrames ? `｜${v.masterFrames} 幀` : ''}` : `未通過｜${v.reason}`}`);
    }
  }
  if (!allOk) process.exit(1);
}

function cmdRevoke() {
  const gate = String(args.gate || '');
  if (!GATES.includes(gate)) fail('--gate 必須是 first');
  const gates = loadGates();
  if (gates.gates[gate]) { delete gates.gates[gate]; gates.updatedAt = nowIso(); writeFileSync(gateFile, `${JSON.stringify(gates, null, 2)}\n`, 'utf8'); line(`[gate] 已撤銷 gateApprovals.json 的 ${gate} 記錄（shotQueue approvals 不受影響；first 請由 shotQueue 處理）`); }
  else line(`[gate] gateApprovals.json 沒有 ${gate} 記錄（無需撤銷）`);
}

// 用戶回覆「通過／交付／成片」後記錄：只在最終預覽（deliver --stage final）已交付時可用；
// 之後代理用「本機檔案路徑＋env_id」的 <RichMediaCard> 發乾淨冇鏡號母版 T-009\final_master.mp4。
function cmdAccept() {
  const note = String(args.note || '').trim();
  if (!note) fail('accept 必須加 --note "<用戶原文>"（例：通過／交付／成片）');
  const d = loadDeliveries();
  const rec = d.deliveries?.final;
  if (!rec) fail('尚未有最終預覽交付紀錄（deliveries.final 不存在）：請先發最終預覽（超分帶鏡號副本＋帶 BGM 帶鏡號副本＋封面＋報告）並跑 gate.mjs deliver --stage final');
  const master = deliverTarget('final');
  if (!existsSync(master)) fail(`找不到成片母版 ${master}`);
  const sha = fileSha256(master);
  if (rec.sha256 !== sha) fail('最終預覽已失效（final_master.mp4 內容已變，sha256 不同）：請重新發最終預覽並 deliver --stage final 再等用戶確認');
  rec.userApproved = { at: nowIso(), note };
  rec.awaiting = 'user-approved';
  d.updatedAt = nowIso();
  writeFileSync(deliveryFile, `${JSON.stringify(d, null, 2)}\n`, 'utf8');
  line(`[gate] ✓ 已記錄用戶確認（通過／交付／成片）：${rec.userApproved.at}｜note="${note}"｜成片 sha256=${sha.slice(0, 16)}…`);
  line(`[gate] 下一步：用「本機檔案路徑＋env_id」嘅 <RichMediaCard> 發乾淨冇鏡號母版：${master}（先 manage_environment get_current 取當前 project_directory 並 copy 入去；唔可以用 aka.doubaocdn.com URL）`);
  line(`[gate] 寫入：${deliveryFile}`);
}

// 2026-12-30 用戶定：所有交付都用帶鏡號審閱副本（畫面左上角燒錄鏡號）；母版本體保持乾淨。
// 這裡 delegate 給 shotLabelPreview.mjs，並核對 sidecar（sourceSha256＝現時母版 sha、outputSha256＝副本 sha）。
function ensureLabeledCopy(stage) {
  const copy = deliveredCopyTarget(stage);
  const labelScript = join(here, 'shotLabelPreview.mjs');
  const r = spawnSync(process.execPath, [labelScript, '--folder', branch, '--stage', copy.stage], { encoding: 'utf8', windowsHide: true, maxBuffer: 64 * 1024 * 1024 });
  if (r.status !== 0) fail(`帶鏡號交付副本生成失敗：${(r.stderr || r.stdout || '').slice(-500)}`);
  if (!existsSync(copy.file) || !existsSync(copy.meta)) fail(`帶鏡號交付副本不存在：${copy.file}`);
  const meta = readJson(copy.meta);
  const master = deliverTarget(stage);
  const masterSha = fileSha256(master);
  if (!meta || meta.sourceSha256 !== masterSha) fail(`帶鏡號副本與母版不一致（sidecar sourceSha256 ≠ 母版 sha256）；請重新生成 ${copy.file}`);
  const copySha = fileSha256(copy.file);
  if (meta.outputSha256 !== copySha) fail(`帶鏡號副本 sha256 與 sidecar 不一致：${copy.file}`);
  return { ...copy, sha256: copySha, meta };
}

function cmdDeliver() {
  const stage = String(args.stage || '').trim();
  if (!DELIVER_STAGES.includes(stage)) fail('deliver --stage 必須是 first／second／upscale／final／review');
  let master = deliverTarget(stage);
  if (args.file && resolve(String(args.file)) !== resolve(master)) {
    fail(`--file 只能是正式母版（${master}）；帶鏡號副本由 shotLabelPreview.mjs 自動生成，唔可以用 --file 指向其他檔`);
  }
  if (!existsSync(master)) fail(`找不到要交付的母版 ${master}：請先 shotConcat / T-009 產出母版`);
  // 目標分鏡全集覆蓋硬閘（2026-12-28 用戶定）：交付 first／second／upscale／review 前必核目標分鏡全集，
  // 缺鏡（母版缺段／白模缺鏡／提示詞缺鏡／shotQueue 缺鏡）不得記錄交付；review（Step 1Z）核 production 覆蓋（白模＋提示詞＋shotQueue）。
  if (stage !== 'final') {
    const covStage = stage === 'review' ? 'first' : stage;
    const cov = evaluateStoryboardCoverage(branch, {
      stage: covStage,
      scope: stage === 'review' ? 'production' : 'all',
      skipWhitebox: covStage !== 'first',
      ...(stage === 'review' ? { masterFile: master } : {}),
      write: true,
    });
    if (cov.overall !== 'PASS') {
      fail(`目標分鏡全集覆蓋硬閘 FAIL（交付 ${stage}，見 T-008/storyboardCoverage_${covStage}.json）：\n  - ${cov.fails.join('\n  - ')}`);
    }
    line(`[gate] ✓ 目標分鏡全集覆蓋硬閘 PASS：目標 ${cov.storyboard.total} 鏡／${cov.whitebox.skipped ? '白模 skipped（二采／超分沿用上游）' : `白模 ${cov.whitebox.total} 鏡 ${cov.whitebox.expectedFrames} 幀`}／佇列 ${cov.queue.total} 鏡／提示詞 ${cov.prompts.checked} 份`);
  }
  // 報告：交付時一併發報告（--reports 可用 | 分隔多個路徑；省略時用預設報告路徑）
  // 2026-12-25 用戶定：唔係要硬性卡死檔名，而係「每次完成都要好似時限內完成咁完整回覆」——母版＋報告＋摘要；報告檔缺失只警告、唔阻斷交付記錄。
  let reportFiles = args.reports ? String(args.reports).split('|').map((s) => s.trim()).filter(Boolean).map((p) => resolve(p)) : defaultReports(stage);
  const missingReports = reportFiles.filter((f) => !existsSync(f));
  if (missingReports.length) line(`[gate] ⚠ 提示：以下報告檔未找到，今次交付只記錄到母版（記得回覆正文補齊報告摘要）：${missingReports.join('｜')}`);
  reportFiles = reportFiles.filter((f) => existsSync(f));
  const labeled = ensureLabeledCopy(stage);
  const d = loadDeliveries();
  let frames = null;
  try { const n = probeFrameCount(master); if (Number.isFinite(n)) frames = n; } catch {}
  const sha = fileSha256(master);
  const url = args.url ? String(args.url) : '';
  const note = args.note ? String(args.note) : '';
  d.deliveries[stage] = {
    stage, label: DELIVER_LABEL[stage], file: master, bytes: fileSize(master), frames,
    sha256: sha, url, note,
    displayFile: labeled.file, displayBytes: fileSize(labeled.file), displayFrames: labeled.meta.outputFrames ?? null,
    displaySha256: labeled.sha256, displayMeta: labeled.meta,
    reports: reportFiles.map((f) => ({ file: f, bytes: fileSize(f) })),
    reportsMissing: missingReports,
    deliveredAt: nowIso(), awaiting: 'user-reply',
  };
  d.updatedAt = nowIso();
  writeFileSync(deliveryFile, `${JSON.stringify(d, null, 2)}\n`, 'utf8');
  line(`[gate] ✓ 已記錄交付 ${DELIVER_LABEL[stage]}（${stage}）：母版 ${master}｜${frames ?? '?'} 幀｜sha256=${sha.slice(0, 16)}…${url ? `｜url=${url}` : ''}`);
  line(`[gate] ✓ 帶鏡號交付副本：${labeled.file}｜${labeled.meta.outputFrames ?? '?'} 幀｜${(fileSize(labeled.file) / 1048576).toFixed(1)} MB｜sha256=${labeled.sha256.slice(0, 16)}…（FileBatchUpload／RichMediaCard 要用呢個副本）`);
  if (reportFiles.length) line(`[gate] ✓ 已記錄報告 ${reportFiles.length} 份：${reportFiles.map((f) => f).join('｜')}`);
  line(`[gate] 寫入：${deliveryFile}`);
  if (stage === 'final' || stage === 'upscale') {
    line('[gate] ⚠ 2027-01-01 新流程：呢個係「最終預覽交付」（超分帶鏡號副本＋帶 BGM 帶鏡號副本＋封面／報告一次過發）→ 交付即停，本回覆到此結束；等用戶回覆「通過／交付／成片」→ gate.mjs accept --note "<原文>" → 發乾淨冇鏡號 T-009\\final_master.mp4；或回覆修改意見。');
  } else if (stage === 'review') {
    line('[gate] ⚠ Step 1Z 劇本審計版交付即停：本回覆到此結束；等用戶回覆（修改／通過）後先開始下一輪。');
  } else if (stage === 'first') {
    line('[gate] ⚠ Gate 1 一采交付即停：本回覆到此結束；等用戶明確回覆「通過」後先執行 shotQueue --approve first ＋ gate.mjs record --gate first，再入二采（二采之後全自動，唔使再等用戶）。');
  } else {
    line('[gate] ⚠ 舊流程 --stage second 交付紀錄：2027-01-01 新流程二采已改自動關卡，唔使再發用戶／等通過——請直接用 gate.mjs verify --gate second 核對後接超分。');
  }
  line('[gate] 若今次係定時任務／延長監控觸發：回覆要同「時限內完成」嘅正常回覆一樣——附母版（RichMediaCard）＋報告＋交付摘要，唔可以只報「已完成」或只貼路徑。');
}

if (cmd === 'status') { printStatus(); }
else if (cmd === 'record') { cmdRecord(); }
else if (cmd === 'verify') { cmdVerify(); }
else if (cmd === 'revoke') { cmdRevoke(); }
else if (cmd === 'deliver') { cmdDeliver(); }
else if (cmd === 'accept') { cmdAccept(); }
else { fail('用法：gate.mjs status|record|verify|revoke|deliver|accept --folder "<分支目錄>" [--gate first] [--stage first|upscale|final|review] [--url "<URL>"] [--reports "<報告1>|<報告2>"] [--note "…"]'); }