#!/usr/bin/env node
// T-007 分段 storyboard 佇列（繁體中文註釋）：一采起「一整段＝一個 Tela storyboard job」。
// - 分段（2026-12-27 用戶定）：已移除每段 60 秒限制——≤32 鏡時單一段 A＝全片，一采／二采／超分全部「整片一個任務」生成；
//   只保留 TELA 單次 storyboard ≤32 鏡硬上限（>32 鏡才按分鏡邊界平均切多段 A/B…）。段內 A1→第 1 分鏡、A2→第 2 分鏡…（各分鏡提示詞放入 Tela storyboard shots[]）。
// - 一采：`--stage first --auto` 每段送 1 個多分鏡 job（Tela --shots 原生一次生成整段，saveShots 切回各鏡）→ 自動逐鏡 T-008 證據。
// - 審計後問題鏡重抽：`--stage first --code A1,A7,A13 --force`（≥2 鏡）→ 合成**同一個** storyboard job 批量重抽（每鏡 chain:false 不接上一鏡），完成後按各鏡 frames 拆回獨立片段；單鏡或 --temporal 仍走原單鏡路徑。
// - 人工／自動 Gate（2027-01-01 用戶新流程 v2.9.1；取代舊「三個人工 Gate」）：
//   【人工 Gate 1｜一采】一采全部 PASS → shotConcat --stage first --segment all 合成 master_first.mp4 → 發用戶（帶鏡號副本）→ 用戶回覆「通過」後 --approve first --note "…" → 才可 `--stage second --auto`
//   【自動｜二采】`--stage second --auto`（每段 1 個整段 canvas 二采 job，來源=段一采母版 A_first.mp4）→ 逐鏡 T-008 審計 → 問題鏡 `--stage second --code … --force`
//     → 二采全部 PASS → shotConcat --stage second --segment all 合成 master_second.mp4 → **唔使等用戶、唔使 --approve second** → 直接 `--stage upscale --auto`
//   【自動｜超分】`--stage upscale --auto`（每段 1 個整段超分 job，來源=段二采母版 A_second.mp4）→ 逐鏡 T-008 審計 → 問題鏡 `--stage upscale --code … --force`
//     → 超分全部 PASS → shotConcat --stage upscale --segment all 合成 master_upscale.mp4 → 直接做 T-009 後期（BGM／文案／封面）→ 最終預覽一次過發用戶（超分帶鏡號副本＋帶 BGM 帶鏡號副本＋封面）
//   （舊項目相容：approvals.second 欄位仍可存在，但新流程唔再睇佢；--approve second 只保留舊流程用。）
// - 一采「單鏡重抽」（2026-12-24 用戶規則「一采一改」）：不清空全片二采／超分——保留其他鏡已通過的下游，只清被改該鏡的 second／upscale（舊版入 history），重拼母版即可（要重新過 Gate 1）。
// - 二采「單鏡重抽」同理（單鏡 lineage）：只清被改該鏡的 upscale，其他鏡已通過的超分保留；超分「單鏡重抽」只替換該鏡。
// - 只有整段一采重跑（--stage first --auto --force）或整段二采重跑（--stage second --auto --force）才清空全片下游並撤銷相應確認。
// 用法：
//   node shotQueue.mjs --folder "<分支目錄>" --list
//   node shotQueue.mjs --folder "<分支目錄>" --stage first --auto [--force] [--segment A]
//   node shotQueue.mjs --folder "<分支目錄>" --stage first --code A5 --force
//   node shotQueue.mjs --folder "<分支目錄>" --approve first --note "用戶確認一采整段"
//   node shotQueue.mjs --folder "<分支目錄>" --stage second --auto            （自動：Gate 1 通過＋一采全 PASS 即跑）
//   node shotQueue.mjs --folder "<分支目錄>" --stage second --code A5 --force
//   node shotQueue.mjs --folder "<分支目錄>" --stage upscale --auto           （自動：二采全 PASS 即跑，唔使等用戶通過）
//   node shotQueue.mjs --folder "<分支目錄>" --stage upscale --code A5 --force
//   node shotQueue.mjs --folder "<分支目錄>" --auditStatus
import { spawn, spawnSync } from 'node:child_process';
import { closeSync, copyFileSync, existsSync, mkdirSync, openSync, readFileSync, renameSync, statSync, unlinkSync, writeFileSync } from 'node:fs';
import { basename, dirname, extname, join, resolve } from 'node:path';
import {
  STAGES, STAGE_SUFFIX, STAGE_LABEL, T007_SCRIPTS, T008_SCRIPTS, blankStage, blankSegmentStage, MAX_SEGMENT_SHOTS, partitionShots, FPS,
  loadQueueState, saveQueueState, probeFrameCount, probeMedia, extractFirstFrame, extractLastFrame,
  parseGenOutput, shotAuditPassed, auditDirFor, expectedStageFile, nowIso, buildQueueState,
  segmentMasterFile, fullMasterFile, segmentJobFile, storyboardPlanFile, fileSha256,
  stageStateDigest, splitVideoByFrames, syncWhiteboxRefs, refsLimitError,
} from './shotPlanLib.mjs';
import { conformAndMux, detectVfxPrompt, splitShotAudioVideo } from './temporalAv.mjs';
import { evaluateStoryboardCoverage } from './storyboardCoverageCheck.mjs';

const telaScript = join(T007_SCRIPTS, 'telaGenerate.mjs');
const concatScript = join(T007_SCRIPTS, 'shotConcat.mjs');
const auditScript = join(T008_SCRIPTS, 'prepareAudit.py');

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
function fail(message) { console.error(`[shotQueue] ${message}`); process.exit(1); }
function log(message) { console.log(`[shotQueue] ${message}`); }
function withQueueLock(fn) {
  const lock = join(videoDir, '.shotQueue.lock');
  mkdirSync(videoDir, { recursive: true });
  let fd = null;
  for (let i = 0; i < 200; i += 1) {
    try {
      fd = openSync(lock, 'wx');
      break;
    } catch (e) {
      if (e?.code !== 'EEXIST') throw e;
      try { if (Date.now() - statSync(lock).mtimeMs > 60000) unlinkSync(lock); } catch {}
      try { Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 50); } catch {}
    }
  }
  if (fd === null) throw new Error('取得 shotQueue 檔案鎖逾時（.shotQueue.lock）');
  try {
    return fn();
  } finally {
    try { closeSync(fd); } catch {}
    try { unlinkSync(lock); } catch {}
  }
}
// 只重讀最新 disk state，套用指定鏡號的改動再原子寫回；避免長時間等待 TELA 的進程用舊 state 蓋走其他進程更新的 job／結果。
function patchQueueItems(codes, mutator) {
  return withQueueLock(() => {
    const fresh = loadQueueState(branch, { create: false });
    const set = new Set(codes.map((c) => String(c).toLowerCase()));
    const targets = fresh.items.filter((it) => set.has(String(it.code).toLowerCase()));
    mutator(fresh, targets);
    saveQueueState(branch, fresh);
    state = fresh;
    return fresh;
  });
}

const args = parseArgs(process.argv.slice(2));
if (args.help) {
  console.log('用法：node shotQueue.mjs --folder "<分支目錄>" --list｜--approve <first|second> --note "<用戶確認原文>"（2027-01-01 新流程：只有 Gate 1 一采要 --approve first 等用戶「通過」；二采／超分＝自動關卡唔使 approve）｜--stage <first|second|upscale> [--auto] [--segment A] [--code A1,A2] [--force] [--promptDir <dir>] [--firstFrame <png>] [--lastFrame <png>] [--noChain] [--noBatch] [--skipAuditGate] [--noAudit] [--auditStatus] [--reset]');
  console.log('  一采 --code 多鏡（例 A1,A7,A13 --force）：合成同一個 storyboard job 批量重抽（每鏡 chain:false 不接上一鏡；只受 TELA ≤32 鏡上限，已無 60 秒限制），完成後按各鏡 frames 拆回獨立片段');
  console.log('  二采／超分 --code 多鏡（例 A21,A22,A23,A24 --force）：同一項目同一階段同一文戲／武戲多鏡合成同一個 TELA job（二采＝canvas shotsFile；超分＝串合來源一條片）；完成後按 frames 切回各鏡；--queue-only 提交即回、由 reconcileQueue 回寫');
  console.log('  --noBatch：強制逐鏡單獨 job（舊行為）；--temporal 時域去拖影仍只支援單鏡');
  console.log('  T-008 審計後單鏡時域去拖影修復（僅一采）：--stage first --code <鏡> --force --temporal [auto_adaptive_4x|auto_adaptive_3x|auto_adaptive_2x|full_2x|full_3x|full_4x] [--temporalSteps 1|2] [--temporalModel <stem>]');
  console.log('    僅限「快速運鏡／快速動作」造成的殘影／拖影／鬼影；爆炸／煙塵／粉塵／粒子／火光／碎片／CG 等 VFX 特效鏡頭一律拒絕（detectVfxPrompt 守衛）→ 特效問題改普通一采重抽（不帶 --temporal）');
  console.log('    流程：剪出問題鏡頭→分離畫面/原音軌（保留原音軌）→只修畫面→修復畫面時長對齊原音軌→合成→才交付／拼接（見 temporalAv.mjs）');
  console.log('  方法層（TTS-first）：--stage first --code <單鏡> --force --audio <wav路徑[:start-end]> → 先出配音，再經 TELA 原生 --audio partial dialogue lock 鎖定該段配音驅動口型（只限一采單鏡重抽，不可與 --auto／--temporal 同用）');
  process.exit(0);
}
const branch = args.folder ? resolve(process.cwd(), String(args.folder)) : undefined;
if (!branch || !existsSync(branch)) fail('缺少或找不到 --folder（分支目錄）');
const videoDir = join(branch, 'T-007');
let state = args.reset ? buildQueueState(branch) : loadQueueState(branch, { create: true });
if (args.reset) saveQueueState(branch, state);
// 白模 previz 影片自動接入（2026-12-27）：逐鏡白模 clip（<branch>/R-004|G-003|G-004/whitebox/clips/<code>.mp4）附到該鏡 refs 尾端，TELA 佔位符＝<Video 1>
try {
  const wb = syncWhiteboxRefs(state, branch);
  if (wb.updated) {
    saveQueueState(branch, state);
    console.log(`[shotQueue] 逐鏡白模 clip 已接入／更新 ${wb.withWhitebox}/${wb.total} 鏡的 refs（TELA 佔位符 <Video 1>）；${wb.updated} 鏡 refs 有變`);
  } else if (wb.total) {
    console.log(`[shotQueue] 逐鏡白模 clip：${wb.withWhitebox}/${wb.total} 鏡已接入 refs（<Video 1>）`);
  }
} catch (err) {
  console.warn(`[shotQueue] 白模 clip 接入略過：${err.message}`);
}

// 畫幅鎖（2026-12-25 用戶退回「9:16 專案混入 16:9 再展開」後新增）：aspect 必須跟 segments.json 一致，禁止命令行硬寫覆蓋
let projectAspect = null;
for (const p of [join(branch, 'R-005', 'telaAssets', 'segments.json'), join(branch, 'G-004', 'telaAssets', 'segments.json'), join(branch, 'T-006', 'telaAssets', 'segments.json'), join(branch, 'T-005', 'telaAssets', 'segments.json')]) {
  if (existsSync(p)) {
    try { const j = JSON.parse(readFileSync(p, 'utf8').replace(/^\uFEFF/, '')); if (j && j.aspect) { projectAspect = String(j.aspect); break; } } catch { /* ignore */ }
  }
}
if (projectAspect && args.aspect && String(args.aspect) !== projectAspect) {
  fail(`--aspect ${args.aspect} 與專案 segments.json aspect=${projectAspect} 不一致；禁止硬寫其他畫幅（本專案統一 ${projectAspect}）`);
}
if (projectAspect) args.aspect = projectAspect;
const segmentArg = args.segment !== undefined ? String(args.segment).toUpperCase() : undefined;
const skipGate = Boolean(args.skipAuditGate);

function stageFlag(item, stage) {
  const info = item.stages[stage];
  if (info.status === 'done') {
    const audit = shotAuditPassed(branch, item.code, stage) ? '審計通過' : (info.audit?.status === 'done' ? '審計待處理' : '待審計');
    return `${STAGE_LABEL[stage]}✓(${audit})`;
  }
  return info.status === 'failed' ? `${STAGE_LABEL[stage]}✗` : `${STAGE_LABEL[stage]}—`;
}
// 提示詞來源：--promptDir 指定目錄優先；否則比較 T-006 源檔與 T-008/localRegen/prompts/<code>.txt 取較新者（改哪邊都生效）
function resolvePromptFile(item) {
  const candidates = [];
  if (args.promptDir) candidates.push(join(resolve(process.cwd(), String(args.promptDir)), `${item.code}.txt`));
  if (item.promptFile) candidates.push(item.promptFile);
  candidates.push(join(branch, 'T-008', 'localRegen', 'prompts', `${item.code}.txt`));
  const existing = candidates.filter((p) => existsSync(p));
  if (!existing.length) return item.promptFile || candidates[0];
  existing.sort((a, b) => statSync(b).mtimeMs - statSync(a).mtimeMs);
  return existing[0];
}

function segmentItems(segmentId) {
  return state.items.filter((it) => it.segmentId === segmentId).sort((a, b) => a.orderInSegment - b.orderInSegment);
}
function segmentById(segmentId) {
  return state.segments.find((s) => s.id === segmentId);
}
function sortedSegments() {
  const list = [...state.segments].sort((a, b) => state.segments.indexOf(a) - state.segments.indexOf(b));
  return segmentArg ? list.filter((s) => s.id === segmentArg) : list;
}

function snapshotStage(info) {
  return {
    status: 'done',
    jobId: info.jobId, file: info.file, frames: info.frames, sourceJobId: info.sourceJobId || null,
    segmentJobId: info.segmentJobId || null, origin: info.origin || null, sourceFile: info.sourceFile || null,
    audit: { ...(info.audit || {}) }, finishedAt: info.finishedAt || null,
  };
}
function snapshotSegmentStage(info) {
  return {
    status: info.status, jobId: info.jobId, file: info.file, frames: info.frames, planFile: info.planFile || null,
    sourceFile: info.sourceFile || null, origin: info.origin || null, finishedAt: info.finishedAt || null,
  };
}

// 任何階段內容改動 → 清空所有下游（全片，不只該鏡）並撤銷該階段起的用戶確認，避免舊確認／舊下游被沿用
function invalidateFrom(stage) {
  const order = STAGES.indexOf(stage);
  for (let i = order + 1; i < STAGES.length; i += 1) {
    const s = STAGES[i];
    for (const item of state.items) {
      const info = item.stages[s];
      const hadSomething = info.status === 'done' || info.file || info.jobId;
      if (hadSomething) {
        info.history = Array.isArray(info.history) ? [...info.history] : [];
        info.history.push({ ...snapshotStage(info), retiredAt: nowIso(), reason: `${STAGE_LABEL[stage]}內容更新，下游 ${STAGE_LABEL[s]} 失效（全片 lineage）` });
      }
      const history = info.history || [];
      item.stages[s] = { ...blankStage(), history };
    }
    for (const seg of state.segments) {
      const info = state.segmentStages?.[seg.id]?.[s] || blankSegmentStage();
      const hadSomething = info.status === 'done' || info.file || info.jobId;
      if (hadSomething) {
        info.history = Array.isArray(info.history) ? [...info.history] : [];
        info.history.push({ ...snapshotSegmentStage(info), retiredAt: nowIso(), reason: `${STAGE_LABEL[stage]}內容更新，下游段 ${STAGE_LABEL[s]} job 失效` });
      }
      const history = info.history || [];
      state.segmentStages[seg.id][s] = { ...blankSegmentStage(), history };
    }
  }
  for (let i = order; i < STAGES.length; i += 1) {
    const s = STAGES[i];
    if (s === 'upscale') continue;
    if (state.approvals?.[s]) {
      if (s === 'first') log(`已撤銷用戶對${STAGE_LABEL[s]}的確認（${state.approvals[s].approvedAt || '—'}）；內容已更新，需重新合成母版並交用戶確認（Gate 1）`);
      else log(`已清除舊 ${STAGE_LABEL[s]} 確認欄位（${state.approvals[s].approvedAt || '—'}；2027-01-01 新流程二采＝自動關卡，改為全鏡 PASS＋重拼母版即自動接超分）`);
      state.approvals[s] = null;
    }
  }
}

// 2026-12-24 用戶規則「一采一改」：一采「單鏡重抽」不再清空全片二采／超分——保留其他鏡已通過的二采，
// 只封存並清空被改那一鏡的下游（second／upscale）；該鏡重做二采後重新合成母版即可。
// 母版必然變動，一采／二采確認仍會撤銷（重新合成母版後再交用戶確認）。
function invalidateFirstShotOnly(item) {
  for (const s of STAGES.slice(1)) {
    const info = item.stages[s];
    const hadSomething = info.status === 'done' || info.file || info.jobId;
    if (hadSomething) {
      info.history = Array.isArray(info.history) ? [...info.history] : [];
      info.history.push({ ...snapshotStage(info), retiredAt: nowIso(), reason: `${item.code} 一采內容更新，僅該鏡下游 ${STAGE_LABEL[s]} 失效（單鏡 lineage；其他鏡下游保留）` });
    }
    const history = info.history || [];
    item.stages[s] = { ...blankStage(), history };
    const segInfo = state.segmentStages?.[item.segmentId]?.[s];
    if (segInfo && segInfo.status === 'done') segInfo.status = 'mixed';
  }
  for (const s of ['first', 'second']) {
    if (state.approvals?.[s]) {
      if (s === 'first') log(`已撤銷用戶對${STAGE_LABEL[s]}的確認（${state.approvals[s].approvedAt || '—'}）；母版將重新合成，需重新交用戶確認（Gate 1）`);
      else log(`已清除舊 ${STAGE_LABEL[s]} 確認欄位（${state.approvals[s].approvedAt || '—'}；二采＝自動關卡，改為全鏡 PASS＋重拼母版即自動接超分）`);
      state.approvals[s] = null;
    }
  }
  const kept = state.items.filter((it) => it.code !== item.code && it.stages.second.status === 'done' && it.stages.second.file && existsSync(it.stages.second.file)).length;
  log(`一采一改（單鏡 ${item.code}）：保留全片二采（其餘 ${kept} 鏡不動），只清 ${item.code} 的 second／upscale；重新合成母版即可`);
}

// 2026-12-24 用戶規則（單鏡 lineage）：二采「單鏡重抽」不清空全片超分——保留其他鏡已通過的超分，
// 只封存並清空被改那一鏡的 upscale；二采母版會重新合成 → 撤銷二采確認（一采確認不受影響）。
function invalidateSecondShotOnly(item) {
  const info = item.stages.upscale;
  const hadSomething = info.status === 'done' || info.file || info.jobId;
  if (hadSomething) {
    info.history = Array.isArray(info.history) ? [...info.history] : [];
    info.history.push({ ...snapshotStage(info), retiredAt: nowIso(), reason: `${item.code} 二采內容更新，僅該鏡下游 ${STAGE_LABEL.upscale} 失效（單鏡 lineage；其他鏡超分保留）` });
  }
  const history = info.history || [];
  item.stages.upscale = { ...blankStage(), history };
  const segInfo = state.segmentStages?.[item.segmentId]?.upscale;
  if (segInfo && segInfo.status === 'done') segInfo.status = 'mixed';
  if (state.approvals?.second) {
    log(`已清除舊 ${STAGE_LABEL.second} 確認欄位（${state.approvals.second.approvedAt || '—'}；2027-01-01 新流程二采＝自動關卡，唔使等用戶確認；全鏡 PASS 後 shotConcat --stage second --segment all 即自動接超分）`);
    state.approvals.second = null;
  }
  const kept = state.items.filter((it) => it.code !== item.code && it.stages.upscale.status === 'done' && it.stages.upscale.file && existsSync(it.stages.upscale.file)).length;
  log(`二采單鏡重抽（${item.code}）：保留全片超分（其餘 ${kept} 鏡不動），只清 ${item.code} 的 upscale；重新合成 master_second／master_upscale 即可`);
}

function allItemsStagePassed(stage) {
  return state.items.every((it) => it.stages[stage].status === 'done' && it.stages[stage].file && existsSync(it.stages[stage].file) && shotAuditPassed(branch, it.code, stage));
}
function segmentAllDone(segmentId, stage) {
  const items = segmentItems(segmentId);
  return items.length > 0 && items.every((it) => it.stages[stage].status === 'done' && it.stages[stage].file && existsSync(it.stages[stage].file));
}

function approvalGate(stage) {
  if (skipGate) return { ok: true };
  const approval = state.approvals?.[stage];
  if (!approval) {
    return { ok: false, reason: `尚未取得用戶對${STAGE_LABEL[stage]}的確認：請先執行 shotConcat.mjs --folder "${branch}" --stage ${stage} --segment all 合成 master_${stage}.mp4 → 把整段／全片影片發給用戶 → 用戶明確說「確定／通過」後執行 shotQueue.mjs --folder "${branch}" --approve ${stage} --note "用戶確認原文"` };
  }
  const master = fullMasterFile(videoDir, stage);
  if (!existsSync(master)) return { ok: false, reason: `找不到 ${STAGE_LABEL[stage]}全片母版：${master}（請重新 shotConcat --stage ${stage} --segment all）` };
  if (approval.shotDigest !== stageStateDigest(state, stage)) {
    return { ok: false, reason: `${STAGE_LABEL[stage]}確認已失效：分鏡檔案／job 已改動；請重新合成 master_${stage}.mp4 並再次發給用戶確認` };
  }
  if (approval.masterSha256 !== fileSha256(master)) {
    return { ok: false, reason: `${STAGE_LABEL[stage]}母版內容與用戶確認時不一致（master_${stage}.mp4 已變）；請重新發給用戶確認` };
  }
  return { ok: true };
}

// 2027-01-01 用戶新流程：二采／超分＝自動關卡（唔使等用戶「通過」）
//   second  → Gate 1 一采已確認（approvals.first 驗證 OK，含 master_first 未變）＋一采全鏡 done 且 T-008 PASS
//   upscale → 二采全鏡 done 且 T-008 PASS（唔再要 approvals.second；二采母版由 shotConcat second 重拼）
function stageAutoReady(stage) {
  if (stage === 'second') {
    const g1 = approvalGate('first');
    if (!g1.ok) return g1;
    if (!allItemsStagePassed('first')) return { ok: false, reason: '一采未全鏡完成或未通過 T-008 審計，不可進入二采' };
    return { ok: true };
  }
  if (stage === 'upscale') {
    if (!allItemsStagePassed('second')) return { ok: false, reason: '二采未全鏡完成或未通過 T-008 審計，不可進入超分（二采＝自動關卡：全鏡 PASS 後 shotConcat --stage second --segment all，再直接 shotQueue --stage upscale --auto）' };
    return { ok: true };
  }
  return { ok: true };
}

function supersedeAudit(branchDir, code, stage) {
  const start = STAGES.indexOf(stage);
  for (let i = start; i < STAGES.length; i += 1) {
    const s = STAGES[i];
    const dir = auditDirFor(branchDir, code, s);
    const findings = join(dir, 'auditFindings.json');
    if (!existsSync(findings)) continue;
    let n = 1;
    while (existsSync(join(dir, `auditFindings.superseded.v${n}.json`))) n += 1;
    renameSync(findings, join(dir, `auditFindings.superseded.v${n}.json`));
    log(`${code} ${STAGE_LABEL[s]} 舊審計已封存（auditFindings.superseded.v${n}.json）→ 需重新跑 T-008 審計 PASS 才放行`);
  }
}

function startAudit(code, stage, outFile) {
  if (args.noAudit) return;
  if (!existsSync(auditScript)) { console.warn('[shotQueue] 找不到 T-008 prepareAudit.py，略過單鏡審計證據'); return; }
  const auditDir = auditDirFor(branch, code, stage);
  mkdirSync(auditDir, { recursive: true });
  // 2026-12-25 起 --asr 為必帶：沒有 transcript.json 的審計無法通過 auditIntegrityCheck 硬閘（B 段整段漏 ASR 的教訓）
  const result = spawnSync('py', ['-3', auditScript, '--video', outFile, '--folder', branch, '--projectDir', branch, '--output', auditDir, '--asr', '--asrModel', 'small'], {
    encoding: 'utf8', windowsHide: true, maxBuffer: 64 * 1024 * 1024,
  });
  const logText = `${result.stdout || ''}${result.stderr ? `\n${result.stderr}` : ''}`;
  writeFileSync(join(auditDir, 'auditRun.log'), logText, 'utf8');
  const ok = result.status === 0 && existsSync(join(auditDir, 'auditManifest.json'));
  const item = state.items.find((it) => it.code === code);
  item.stages[stage].audit = { status: ok ? 'done' : 'failed', dir: auditDir, finishedAt: nowIso() };
  log(`T-008 單鏡證據${ok ? '完成' : '失敗'}：${auditDir}（exit ${result.status}）`);
}

// 建立一段的 storyboard 計畫（一個 Tela job 內每鏡獨立 refs：場景 CAM_A/B、角色圖、本鏡白模 <Video 1>；
// 每鏡提示詞全文＋frames；A1→分鏡1、A2→分鏡2…）。逐鏡 refs 由 TELA shots[].refs 原生支援，
// 不再因 refs 不一致退回逐鏡 job；逐鏡 job 只用於審計後單鏡重抽（--code X --force）或 --temporal。
// chain 必須讀 item.chain（2026-12-27 修 bug：之前硬寫 true 令「不接上一鏡」失效）。
function writeStoryboardPlan(segmentId, stage) {
  const items = segmentItems(segmentId);
  if (!items.length) throw new Error(`段 ${segmentId} 沒有分鏡`);
  const shots = items.map((item) => {
    const refs = (item.refs || []).map(String);
    const limitErr = refsLimitError(refs, `${segmentId}/${item.code}`);
    if (limitErr) throw new Error(`段 ${segmentId} 逐鏡 refs 超限：${limitErr}`);
    for (const f of refs) if (!existsSync(f)) throw new Error(`段 ${segmentId} ${item.code} 參考素材不存在：${f}`);
    const promptFile = resolvePromptFile(item);
    if (!promptFile || !existsSync(promptFile)) throw new Error(`${item.code} 找不到提示詞檔：${promptFile}`);
    const prompt = readFileSync(promptFile, 'utf8').trim();
    if (!prompt) throw new Error(`${item.code} 提示詞檔內容為空：${promptFile}`);
    const negFile = item.negativePromptFile && existsSync(item.negativePromptFile) ? item.negativePromptFile : null;
    const promptNeg = negFile ? readFileSync(negFile, 'utf8').trim() : undefined;
    return {
      code: item.code,
      shotId: item.shotId,
      prompt,
      ...(promptNeg ? { promptNeg } : {}),
      frames: Number(item.frames),
      seed: -1,
      chain: item.chain !== false, // 2026-12-27 修 bug：讀 item.chain（之前硬寫 true）；item.chain=false 即不接上一鏡
      promptFile,
      refs,
    };
  });
  const totalFrames = shots.reduce((sum, shot) => sum + shot.frames, 0);
  const plan = {
    segmentId,
    stage,
    generatedAt: nowIso(),
    totalFrames,
    totalSec: Number((totalFrames / 24).toFixed(3)),
    refsMode: 'perShot',
    refs: [],
    shots,
  };
  const planFile = storyboardPlanFile(videoDir, segmentId, stage);
  mkdirSync(dirname(planFile), { recursive: true });
  writeFileSync(planFile, `${JSON.stringify(plan, null, 2)}\n`, 'utf8');
  return { planFile, refs: [], shots, totalFrames, plan };
}

function resolveSavedPath(parsed) {
  if (parsed.saved && existsSync(parsed.saved)) return parsed.saved;
  if (parsed.jobId && existsSync(join(videoDir, `${parsed.jobId}.mp4`))) return join(videoDir, `${parsed.jobId}.mp4`);
  if (parsed.outputPath && existsSync(parsed.outputPath)) return parsed.outputPath;
  return undefined;
}

// 取得一段 job 的各分鏡輸出：優先 TELA savedShotVideos（saveShots=true 已逐鏡切好）；缺少時本地 ffmpeg 按 frames 精準切分
function resolveSegmentShotOutputs(savedPath, parsed, items, segmentId, stage) {
  const savedShots = Array.isArray(parsed.savedShotVideos) ? parsed.savedShotVideos : [];
  const byCode = new Map();
  if (savedShots.length === items.length) {
    let ok = true;
    for (let i = 0; i < items.length; i += 1) {
      const item = items[i];
      const shot = savedShots.find((s) => Number(s.index) === i + 1) || savedShots[i];
      const path = shot && (shot.path || (shot.filename ? join(videoDir, shot.filename) : undefined));
      if (!path || !existsSync(path)) { ok = false; break; }
      const frames = probeFrameCount(path);
      // 2026-12-31 用戶定案：TELA 已切好嘅逐鏡輸出，幀數差幾多都照收（幀數差交 T-008 審計判），唔可以因此 throw 卡住交付
      if (Number.isFinite(frames) && frames !== Number(item.frames)) {
        log(`TELA shotOutputs 鏡 ${i + 1}（${item.code}）${frames} 幀 ≠ 預期 ${item.frames} 幀（差 ${frames - item.frames}）→ 照收，交 T-008 審計判`);
      }
      byCode.set(item.code, path);
    }
    if (ok && byCode.size === items.length) return byCode;
  }
  log(`段 ${segmentId} ${STAGE_LABEL[stage]}：TELA 未回傳完整 shotOutputs，改用本地 ffmpeg 按分鏡 frames 精準切分 ${basename(savedPath)}`);
  const tempDir = join(videoDir, 'segments', '_split', `${segmentId}_${stage}_${Date.now()}`);
  mkdirSync(tempDir, { recursive: true });
  const outFiles = items.map((item) => join(tempDir, `${item.code}.mp4`));
  splitVideoByFrames(savedPath, items, outFiles);
  items.forEach((item, i) => byCode.set(item.code, outFiles[i]));
  return byCode;
}

// 2026-12-31 修（用戶「唔可以卡住」根治）：telaGenerate 一提交就會 print「[submit] 已建立任務 <jobId>」，
// 以前用 spawnSync 等到完成先 parseGenOutput 拎 jobId 回寫 shotQueue.json → 提交後進程一死，jobId 永遠寫唔返，
// 變成孤兒 job（女版悟空 6a9bd02e 整段一采、爆炸 A4/A5 批量重抽 e0fbf52d 都係咁卡住）。
// 改為 spawn 流式讀 stdout，一見到 jobId 即 call onJobId(jobId) 由 caller 立即寫入 shotQueue.json，再等完成。
function runTela(argsList, onJobId) {
  return new Promise((resolveRun) => {
    let child;
    try {
      child = spawn(process.execPath, argsList, { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
    } catch (error) {
      resolveRun({ status: 1, stdout: '', stderr: String(error && error.message ? error.message : error) });
      return;
    }
    let out = '';
    let err = '';
    let jobSeen = false;
    const scan = (text) => {
      if (jobSeen || typeof onJobId !== 'function') return;
      const m = /\[submit\] 已建立任務\s+([0-9a-fA-F-]{8,})\b/.exec(text);
      if (!m) return;
      jobSeen = true;
      try { onJobId(m[1]); } catch (error) { console.error(`[shotQueue] onJobId 回調失敗：${error.message}`); }
    };
    child.stdout.on('data', (chunk) => { const s = chunk.toString('utf8'); out += s; process.stdout.write(s); scan(s); });
    child.stderr.on('data', (chunk) => { const s = chunk.toString('utf8'); err += s; process.stderr.write(s); });
    child.on('error', (error) => { err += String(error && error.message ? error.message : error); });
    child.on('close', (code) => {
      if (typeof onJobId === 'function' && !jobSeen && out) scan(out);
      resolveRun({ status: code === null ? 1 : code, stdout: out, stderr: err });
    });
  });
}

// --queue-only：提交即走（用戶 2027-01-01 定「有任務就需要排隊，唔等空閒」）。
// 背景 spawn telaGenerate 提交 TELA job，一見到 jobId 即回調寫 pendingRetakeJobId；telaGenerate 兒童繼續喺背景輪詢到完成，
// 完成／失敗由 reconcileQueue 規則 2g 按 pendingRetakeJobId 回寫，避免多鏡重抽逐個阻塞等生成。
function submitTelaQueued(argsList, onJobId, tag) {
  return new Promise((resolveRun) => {
    const bgDir = join(videoDir, 'bg');
    try { mkdirSync(bgDir, { recursive: true }); } catch {}
    const safeTag = String(tag || 'shot').replace(/[^0-9A-Za-z_-]/g, '_');
    const logFile = join(bgDir, `queue-only-${safeTag}-${Date.now()}.log`);
    let fd;
    try { fd = openSync(logFile, 'a'); } catch (e) { resolveRun({ status: 1, stdout: '', stderr: `無法建立 queue-only 日誌：${e.message}`, logFile }); return; }
    try {
      try { writeFileSync(logFile, `[queue-only ${nowIso()}] 提交背景 TELA job：${argsList.join(' ')}\n`); } catch {}
      const child = spawn(process.execPath, argsList, { detached: true, stdio: ['ignore', fd, fd], windowsHide: true, cwd: process.cwd() });
      child.unref();
    } catch (e) {
      try { closeSync(fd); } catch {}
      resolveRun({ status: 1, stdout: '', stderr: `背景提交失敗：${e.message}`, logFile });
      return;
    }
    try { closeSync(fd); } catch {}
    const started = Date.now();
    let settled = false;
    const finish = (res) => {
      if (settled) return;
      settled = true;
      clearInterval(timer);
      resolveRun(res);
    };
    const timer = setInterval(() => {
      let text = '';
      try { text = readFileSync(logFile, 'utf8'); } catch {}
      const m = /\[submit\] 已建立任務\s+([0-9a-fA-F-]{8,})\b/.exec(text);
      if (m) {
        try { if (typeof onJobId === 'function') onJobId(m[1]); } catch (error) { console.error(`[shotQueue] queue-only onJobId 回調失敗：${error.message}`); }
        finish({ status: 0, stdout: text, stderr: '', jobId: m[1], logFile });
        return;
      }
      if (/\[submit\][^\n]*(失敗|error)|API \/api\/jobs 失敗|EXIT [1-9]/i.test(text)) {
        finish({ status: 1, stdout: text, stderr: text.slice(-800), logFile });
        return;
      }
      if (Date.now() - started > 60000) finish({ status: 1, stdout: text, stderr: 'queue-only 等待 jobId 超時（60s）', logFile });
    }, 150);
  });
}

function buildSegmentMaster(segmentId, stage) {
  log(`重建段 ${segmentId} ${STAGE_LABEL[stage]}母版：${segmentId}_${stage}.mp4（frame-exact，只拼接已通過分鏡）`);
  const concatArgs = [concatScript, '--folder', branch, '--stage', stage, '--segment', segmentId];
  if (skipGate) concatArgs.push('--skipAuditGate');
  const run = spawnSync(process.execPath, concatArgs, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true, maxBuffer: 64 * 1024 * 1024 });
  if (run.stdout) process.stdout.write(run.stdout);
  if (run.stderr) process.stderr.write(run.stderr);
  const master = segmentMasterFile(videoDir, segmentId, stage);
  if (run.status !== 0 || !existsSync(master)) throw new Error(`段 ${segmentId} ${STAGE_LABEL[stage]}母版拼接失敗（shotConcat exit ${run.status}）`);
  const items = segmentItems(segmentId);
  const expected = items.reduce((sum, it) => sum + Number(it.frames), 0);
  const actual = probeFrameCount(master);
  // 2026-12-31 用戶定案：母版幀數差（如超分少幾幀按比例貼合後）唔可以擲錯卡住二采／超分，照用、交 T-008 審計判
  if (Number.isFinite(actual) && actual !== expected) log(`段 ${segmentId} ${STAGE_LABEL[stage]}母版 ${actual} 幀 ≠ 分鏡合計 ${expected} 幀（差 ${actual - expected}）→ 照用，交 T-008 審計判`);
  return master;
}

function applySegmentStageToItems(segId, stage, parsed, shotPaths, opts = {}) {
  const items = segmentItems(segId);
  const segmentJobId = parsed.jobId || null;
  for (const item of items) {
    const info = item.stages[stage];
    const history = Array.isArray(info.history) ? [...info.history] : [];
    if (info.status === 'done' || info.file || info.jobId) {
      history.push({ ...snapshotStage(info), retiredAt: nowIso(), reason: `整段 storyboard ${STAGE_LABEL[stage]} 重新生成前舊版本` });
    }
    const srcFile = shotPaths.get(item.code);
    if (!srcFile || !existsSync(srcFile)) throw new Error(`${item.code} 找不到段 job 切出的分鏡影片`);
    const outFile = expectedStageFile(videoDir, item.code, stage);
    copyFileSync(srcFile, outFile);
    const frames = probeFrameCount(outFile);
    // 2026-12-31 用戶最終定案：幀數差（少幾多都好）係 T-008 審計嘅事，唔可以因此拒交付（照記實際幀數）
    if (Number.isFinite(frames) && frames !== Number(item.frames)) log(`${item.code} ${STAGE_LABEL[stage]} 分鏡檔 ${frames} 幀 ≠ 分鏡 ${item.frames} 幀（差 ${frames - item.frames}）→ 照交付，交 T-008 審計判`);
    item.stages[stage] = {
      status: 'done',
      jobId: segmentJobId,
      segmentJobId,
      origin: 'segmentJob',
      file: outFile,
      frames: Number.isFinite(frames) ? frames : Number(item.frames),
      sourceJobId: null,
      audit: { status: 'pending', dir: auditDirFor(branch, item.code, stage), finishedAt: null },
      history,
      finishedAt: nowIso(),
      anchorFirst: null,
      anchorLast: null,
    };
  }
}

// 超分尾部截斷（實測 -1～-4 幀）時按比例貼合各鏡幀數（同 reconcileQueue.fitFrames 同一條公式）
function fitFramesProportional(items, actualTotal) {
  const expected = items.reduce((s, it) => s + Number(it.frames), 0);
  if (actualTotal === expected) return items;
  if (!expected || !actualTotal) return items;
  let cum = 0; let prev = 0;
  return items.map((it) => {
    cum += Number(it.frames);
    const b = Math.round((cum / expected) * actualTotal);
    const n = b - prev; prev = b;
    return { ...it, frames: n };
  });
}

// 2027-01-01 用戶定：同一項目、同一階段（二采／超分）、同一文戲／武戲嘅多個問題鏡，
// 要集合成同一個 TELA job（唔好逐鏡拆 job）。TELA 二采 canvas 一個 job 可以收多鏡 shotsFile，
// 但來源一定要係一條連續影片；超分亦只食一條來源影片。所以先將各鏡上一階段分鏡檔按時間順序
// 串成臨時來源影片，生成完再按每鏡 frames 切回（批量二采／批量超分共用）。
function ffmpegConcatQuote(file) {
  return String(file).replace(/\\/g, '/').replace(/'/g, "'\\''");
}

function buildBatchSourceVideo(items, stage, stamp) {
  const prevStage = stage === 'second' ? 'first' : 'second';
  const files = items.map((it) => {
    const f = it.stages?.[prevStage]?.file;
    if (!f || !existsSync(f)) throw new Error(`${it.code} 找不到${STAGE_LABEL[prevStage]}分鏡檔，無法合併${STAGE_LABEL[stage]}重抽來源`);
    return f;
  });
  const codes = items.map((it) => it.code).join('-');
  const batchDir = join(videoDir, 'segments', '_batch');
  mkdirSync(batchDir, { recursive: true });
  const outFile = join(batchDir, `retake_${stage}_${codes}_${stamp}_src.mp4`);
  const listFile = `${outFile}.txt`;
  writeFileSync(listFile, `${files.map((f) => `file '${ffmpegConcatQuote(f)}'`).join('\n')}\n`, 'utf8');
  const expected = files.reduce((s, f) => s + (Number(probeFrameCount(f)) || 0), 0);
  let run = spawnSync('ffmpeg', [
    '-y', '-hide_banner', '-loglevel', 'error',
    '-f', 'concat', '-safe', '0', '-i', listFile,
    '-c', 'copy', '-movflags', '+faststart', outFile,
  ], { encoding: 'utf8', windowsHide: true, maxBuffer: 64 * 1024 * 1024 });
  let actual = existsSync(outFile) ? Number(probeFrameCount(outFile)) : NaN;
  if (run.status !== 0 || !Number.isFinite(actual) || (expected > 0 && actual !== expected)) {
    log(`批量來源 stream-copy 唔可用（exit ${run.status}，幀 ${Number.isFinite(actual) ? actual : '?'}/${expected}）→ 改用 filter concat 重編碼`);
    const infos = files.map((f) => { try { return probeMedia(f); } catch { return null; } });
    const allAudio = infos.every((m) => m && m.hasAudio);
    const args = ['-y', '-hide_banner', '-loglevel', 'error'];
    for (const f of files) args.push('-i', f);
    const labels = files.map((_, i) => (allAudio ? `[${i}:v:0][${i}:a:0]` : `[${i}:v:0]`)).join('');
    const filter = allAudio
      ? `${labels}concat=n=${files.length}:v=1:a=1[v][a]`
      : `${labels}concat=n=${files.length}:v=1:a=0[v]`;
    args.push('-filter_complex', filter, '-map', '[v]');
    if (allAudio) args.push('-map', '[a]', '-c:a', 'aac', '-b:a', '256k');
    args.push('-c:v', 'libx264', '-preset', 'fast', '-crf', '12', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', outFile);
    run = spawnSync('ffmpeg', args, { encoding: 'utf8', windowsHide: true, maxBuffer: 64 * 1024 * 1024 });
    if (run.status !== 0 || !existsSync(outFile)) throw new Error(`合併${STAGE_LABEL[stage]}重抽來源失敗：${(run.stderr || '').slice(-500)}`);
    actual = Number(probeFrameCount(outFile));
    if (expected > 0 && actual !== expected) throw new Error(`合併來源 ${basename(outFile)} 幀數 ${actual} ≠ 各鏡合計 ${expected}`);
  }
  log(`${STAGE_LABEL[stage]} 批量來源影片：${basename(outFile)}（${items.map((it) => `${it.code}←${basename(String(it.stages[prevStage].file))}`).join(' + ')}；${actual} 幀）`);
  return outFile;
}

// 二采／超分多鏡批量重抽：同一個 TELA job（二采＝canvas + shotsFile；超分＝串合來源一條片），
// queue-only 時提交即回（background telaGenerate 收到 jobId 即寫 pendingRetakeBatch，由 reconcileQueue 切回）；
// 同步模式（唔帶 --queue-only）生成完即按 frames 切回各鏡並逐鏡起 T-008 審計。
async function generateStageRetakeBatch(items, stage, { queueOnly = false } = {}) {
  if (!items.length) return 0;
  const codes = items.map((it) => it.code);
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const totalFrames = items.reduce((sum, it) => sum + Number(it.frames), 0);
  const totalSec = Number((totalFrames / FPS).toFixed(3));
  let sourceFile;
  let planFile = null;
  try {
    if (stage === 'second') {
      const shots = items.map((item) => {
        const promptFile = resolvePromptFile(item);
        if (!promptFile || !existsSync(promptFile)) throw new Error(`${item.code} 找不到提示詞檔：${promptFile || item.promptFile}`);
        const prompt = readFileSync(promptFile, 'utf8').trim();
        if (!prompt) throw new Error(`${item.code} 提示詞檔內容為空：${promptFile}`);
        const negFile = item.negativePromptFile && existsSync(item.negativePromptFile) ? item.negativePromptFile : null;
        const promptNeg = negFile ? readFileSync(negFile, 'utf8').trim() : undefined;
        const whiteboxClip = item.whiteboxClip ? String(item.whiteboxClip).toLowerCase() : '';
        const refs = (item.refs || []).map(String).filter((r) => !(whiteboxClip && r.toLowerCase() === whiteboxClip));
        const limitErr = refsLimitError(refs, item.code);
        if (limitErr) throw new Error(limitErr);
        for (const f of refs) if (!existsSync(f)) throw new Error(`${item.code} 參考圖不存在：${f}`);
        return {
          code: item.code,
          shotId: item.shotId,
          prompt,
          ...(promptNeg ? { promptNeg } : {}),
          frames: Number(item.frames),
          seed: -1,
          chain: false,
          promptFile,
          refs,
        };
      });
      const plan = {
        segmentId: `RETAKE_${codes.join('-')}`,
        stage: 'second',
        batchRetake: true,
        chain: false,
        generatedAt: nowIso(),
        totalFrames,
        totalSec,
        refsMode: 'perShot',
        refs: [],
        shots,
      };
      const planDir = join(videoDir, 'plans');
      mkdirSync(planDir, { recursive: true });
      planFile = join(planDir, `retake_second_${codes.join('-')}_${stamp}.json`);
      writeFileSync(planFile, `${JSON.stringify(plan, null, 2)}\n`, 'utf8');
    }
    sourceFile = buildBatchSourceVideo(items, stage, stamp);
  } catch (e) {
    console.error(`[shotQueue] ${STAGE_LABEL[stage]} 批量重抽前置檢查／合併來源失敗：${e.message}`);
    for (const item of items) item.stages[stage].status = 'failed';
    saveQueueState(branch, state);
    return 0;
  }
  const genArgs = stage === 'second'
    ? [
        telaScript, '二采', '--folder', branch,
        '--source', sourceFile,
        '--shotsFile', planFile,
        '--scene', String(args.scene || 'balanced'),
        '--noAutoAudit',
      ]
    : [telaScript, '超分', '--folder', branch, '--source', sourceFile, '--noAutoAudit'];
  for (const item of items) {
    const info = item.stages[stage];
    info.status = 'running';
    delete info.pendingRetakeJobId;
    delete info.pendingRetakeAt;
    delete info.pendingRetakeBatch;
  }
  saveQueueState(branch, state);
  log(`${STAGE_LABEL[stage]} 批量重抽 ${items.length} 鏡同一個 Tela ${stage === 'second' ? 'canvas 二采' : '超分'} job：${items.map((it) => `${it.code}(${it.frames}f)`).join('、')}｜合共 ${totalFrames} 幀／${totalSec}s｜來源＝${basename(sourceFile)}｜${queueOnly ? 'queue-only 即時排隊' : '同步等生成'}`);
  const markFailed = (reason) => {
    for (const item of items) {
      const info = item.stages[stage];
      info.status = 'failed';
      delete info.pendingRetakeJobId;
      delete info.pendingRetakeAt;
      delete info.pendingRetakeBatch;
      info.retakeError = String(reason).slice(0, 300);
    }
    saveQueueState(branch, state);
    return 0;
  };
  const onJobId = (jobId) => {
    for (const [idx, item] of items.entries()) {
      const info = item.stages[stage];
      info.pendingRetakeJobId = jobId;
      info.pendingRetakeAt = nowIso();
      info.pendingRetakeBatch = {
        jobId,
        index: idx,
        count: items.length,
        totalFrames,
        batchCodes: codes,
        kind: stage,
      };
    }
    saveQueueState(branch, state);
    log(`${STAGE_LABEL[stage]} 批量重抽已提交 TELA job ${jobId}：${codes.join('、')} 共用同一個 job（pendingRetakeJobId／pendingRetakeBatch 已即時寫入 shotQueue.json）`);
  };
  if (queueOnly) {
    const runQ = await submitTelaQueued(genArgs, onJobId, `${stage}-batch-${codes.join('-')}`);
    if (runQ.status !== 0 || !items.every((it) => it.stages[stage].pendingRetakeJobId)) {
      return markFailed(`queue-only exit ${runQ.status}：${String(runQ.stderr || '').slice(-500)}`);
    }
    log(`${codes.join('、')} ${STAGE_LABEL[stage]}已排隊同一個 TELA job ${String(items[0].stages[stage].pendingRetakeJobId).slice(0, 8)}（queue-only；完成後由 reconcileQueue 按分鏡 frames 切回各鏡）`);
    return items.length;
  }
  const run = await runTela(genArgs, onJobId);
  if (run.status !== 0) return markFailed(`telaGenerate 執行失敗（exit ${run.status}）`);
  const parsed = parseGenOutput(run.stdout);
  const savedPath = resolveSavedPath(parsed);
  if (!savedPath) return markFailed('telaGenerate 完成但找不到輸出檔案');
  try {
    const batchJobCopy = join(videoDir, 'segments', `retake_${stage}_${stamp}_job.mp4`);
    mkdirSync(dirname(batchJobCopy), { recursive: true });
    copyFileSync(savedPath, batchJobCopy);
  } catch (e) {
    console.warn(`[shotQueue] 批量 job 原始輸出備份失敗（不影響交付）：${e.message}`);
  }
  const actualFrames = Number(probeFrameCount(savedPath));
  let splitItems = items;
  if (Number.isFinite(actualFrames) && actualFrames > 0 && actualFrames !== totalFrames) {
    splitItems = fitFramesProportional(items, actualFrames);
    log(`${STAGE_LABEL[stage]} 批量重抽輸出 ${actualFrames} 幀（分鏡合計 ${totalFrames}，差 ${actualFrames - totalFrames} 幀）→ 按比例貼合切分照交付（幀數差異交 T-008 審計判）`);
  }
  let shotPaths;
  try {
    shotPaths = resolveSegmentShotOutputs(savedPath, parsed, splitItems, `retake_${stage}_${codes.join('-')}`, stage);
  } catch (e) {
    return markFailed(e.message);
  }
  for (const item of items) {
    delete item.stages[stage].pendingRetakeJobId;
    delete item.stages[stage].pendingRetakeAt;
    delete item.stages[stage].pendingRetakeBatch;
  }
  let okCount = 0;
  for (let i = 0; i < items.length; i += 1) {
    const item = items[i];
    const clip = shotPaths.get(item.code);
    if (!clip || !existsSync(clip)) { console.error(`[shotQueue] ${item.code} 批量輸出缺少此鏡片段`); item.stages[stage].status = 'failed'; continue; }
    const frames = Number(probeFrameCount(clip));
    if (Number.isFinite(frames) && frames !== Number(item.frames)) log(`${item.code} 批量切出 ${frames} 幀 ≠ 分鏡 ${item.frames} 幀（差 ${frames - item.frames}）→ 照交付，交 T-008 審計判`);
    applyPerShotResult(item, stage, parsed, clip, {
      origin: 'retakeBatch',
      batchJobId: parsed.jobId || null,
      batchCodes: codes,
      actualFrames: frames,
      sourceFile,
    });
    saveQueueState(branch, state);
    startAudit(item.code, stage, item.stages[stage].file);
    saveQueueState(branch, state);
    log(`交付 ${item.code}${STAGE_SUFFIX[stage]}（${item.frames} 幀，批量 ${stage === 'second' ? 'canvas 二采' : '超分'} job ${parsed.jobId || '未知'} 第 ${i + 1}/${items.length} 鏡）`);
    okCount += 1;
  }
  return okCount;
}

// 整段一個 job（一采 storyboard／二采 canvas storyboard／超分整段）；成功後才逐鏡審計
async function generateSegmentStage(segId, stage) {
  const seg = segmentById(segId);
  if (!seg) { console.error(`[shotQueue] 找不到段 ${segId}`); return false; }
  const items = segmentItems(segId);
  if (!state.segmentStages[segId]) state.segmentStages[segId] = { first: blankSegmentStage(), second: blankSegmentStage(), upscale: blankSegmentStage() };
  const segInfo = state.segmentStages[segId][stage];
  const totalFrames = items.reduce((sum, it) => sum + Number(it.frames), 0);
  const previousSegSnapshot = snapshotSegmentStage(segInfo);
  const previousHistory = Array.isArray(segInfo.history) ? [...segInfo.history] : [];
  const hadPrevious = segInfo.status === 'done' || segInfo.file || segInfo.jobId;

  let genArgs;
  let plan;
  let sourceFile = null;
  try {
    if (stage === 'first') {
      plan = writeStoryboardPlan(segId, 'first');
      genArgs = [
        telaScript, '抽卡', '--folder', branch,
        '--shotsFile', plan.planFile,
        '--aspect', String(args.aspect || '9:16'),
        '--duration', String(seg.alignedSec),
        '--mp', String(args.mp || 0.5),
        '--scene', String(args.scene || 'balanced'),
        '--noAutoAudit',
      ];
      log(`一采 段 ${segId}：整段一個 Tela storyboard job（${items.length} 鏡：${items.map((it) => `${it.code}→鏡${it.orderInSegment}`).join('、')}）；${totalFrames} 幀／${seg.alignedSec}s；逐鏡 refs ${plan.shots.map((s) => `${s.code}:${(s.refs || []).length}`).join(' ')}`);
    } else if (stage === 'second') {
      sourceFile = buildSegmentMaster(segId, 'first');
      plan = writeStoryboardPlan(segId, 'second');
      genArgs = [
        telaScript, '二采', '--folder', branch,
        '--source', sourceFile,
        '--shotsFile', plan.planFile,
        '--scene', String(args.scene || 'balanced'),
        '--noAutoAudit',
      ];
      log(`二采 段 ${segId}：整段一個 Tela canvas 二采 job（來源＝段一采母版 ${basename(sourceFile)}；${items.length} 鏡 storyboard；不重跑一采）`);
    } else {
      sourceFile = buildSegmentMaster(segId, 'second');
      genArgs = [
        telaScript, '超分', '--folder', branch,
        '--source', sourceFile,
        '--noAutoAudit',
      ];
      log(`超分 段 ${segId}：整段一個 Tela 超分 job（來源＝段二采母版 ${basename(sourceFile)}；輸出整段超分後按 frames 切回各鏡供審計）`);
    }
    withQueueLock(() => {
      state = loadQueueState(branch, { create: false });
      if (!state.segmentStages[segId]) state.segmentStages[segId] = { first: blankSegmentStage(), second: blankSegmentStage(), upscale: blankSegmentStage() };
      const freshInfo = state.segmentStages[segId][stage];
      freshInfo.status = 'running';
      freshInfo.jobId = null;
      freshInfo.submittedAt = null;
      saveQueueState(branch, state);
    });
    const run = await runTela(genArgs, (jobId) => {
      withQueueLock(() => {
        state = loadQueueState(branch, { create: false });
        if (!state.segmentStages[segId]) state.segmentStages[segId] = { first: blankSegmentStage(), second: blankSegmentStage(), upscale: blankSegmentStage() };
        const freshInfo = state.segmentStages[segId][stage];
        freshInfo.jobId = jobId;
        freshInfo.submittedAt = nowIso();
        saveQueueState(branch, state);
      });
      log(`段 ${segId} ${STAGE_LABEL[stage]}已提交 TELA job ${jobId}：jobId 已即時寫入 shotQueue.json（即使本進程中途死，reconcileQueue 都可按 jobId 回寫）`);
    });
    if (run.status !== 0) throw new Error(`telaGenerate 執行失敗（exit ${run.status}）`);
    const parsed = parseGenOutput(run.stdout);
    const savedPath = resolveSavedPath(parsed);
    if (!savedPath) throw new Error('telaGenerate 完成但找不到輸出檔案');
    const actualFrames = probeFrameCount(savedPath);
    let splitItems = items;
    if (Number.isFinite(actualFrames) && actualFrames > 0 && actualFrames !== totalFrames) {
      // 2026-12-31 用戶最終定案：只要 TELA 出片就一定要照交付、照發「继续」——少幾多幀都好（唔理係唔係 2%），
      // 都係 T-008 審計去判嘅事。一律按比例貼合切鏡照交付（唔再 throw「拒絕交付」）。
      splitItems = fitFramesProportional(items, actualFrames);
      log(`段 ${segId} ${STAGE_LABEL[stage]}輸出 ${actualFrames} 幀（分鏡合計 ${totalFrames}，差 ${actualFrames - totalFrames} 幀）→ 按比例貼合切分照交付（幀數差異交 T-008 審計判）`);
    }
    const shotPaths = resolveSegmentShotOutputs(savedPath, parsed, splitItems, segId, stage);
    const jobCopy = segmentJobFile(videoDir, segId, stage);
    mkdirSync(dirname(jobCopy), { recursive: true });
    copyFileSync(savedPath, jobCopy);
    let auditCodes = [];
    withQueueLock(() => {
      // 長時間等待期間可能有其他 shotQueue 進程更新同一項目（例：A 段等待期間提交了 A 重抽）；套用本段前重讀最新磁盤 state，
      // 只覆蓋本段結果，唔可以用開工前嘅舊 state 蓋走其他段／重抽 job 的回寫。
      state = loadQueueState(branch, { create: false });
      if (!state.segmentStages[segId]) state.segmentStages[segId] = { first: blankSegmentStage(), second: blankSegmentStage(), upscale: blankSegmentStage() };
      const freshInfo = state.segmentStages[segId][stage];
      const freshPrevSnapshot = snapshotSegmentStage(freshInfo);
      const freshPrevHistory = Array.isArray(freshInfo.history) ? [...freshInfo.history] : [];
      const freshHadPrevious = freshInfo.status === 'done' || freshInfo.file || freshInfo.jobId;
      applySegmentStageToItems(segId, stage, parsed, shotPaths, { allowFrameDelta: true });
      const freshItems = segmentItems(segId);
      const history = [...freshPrevHistory];
      if (freshHadPrevious) history.push({ ...freshPrevSnapshot, retiredAt: nowIso(), reason: `整段 ${STAGE_LABEL[stage]} 重新生成前舊 job` });
      state.segmentStages[segId][stage] = {
        status: 'done',
        jobId: parsed.jobId || null,
        file: jobCopy,
        frames: Number.isFinite(actualFrames) ? actualFrames : totalFrames,
        planFile: plan?.planFile || null,
        sourceFile,
        origin: 'segmentJob',
        shotCodes: freshItems.map((it) => it.code),
        history,
        finishedAt: nowIso(),
      };
      // lineage：整段 job 改動會清空全片下游並撤銷相應確認（單鏡改動只清該鏡，見 applyPerShotResult）；超分改動無下游確認
      if (stage === 'first' || stage === 'second') invalidateFrom(stage);
      for (const item of freshItems) supersedeAudit(branch, item.code, stage);
      saveQueueState(branch, state);
      auditCodes = freshItems.map((it) => it.code);
    });
    for (const code of auditCodes) {
      state = loadQueueState(branch, { create: false });
      const item = state.items.find((it) => it.code === code);
      if (!item) continue;
      startAudit(code, stage, item.stages[stage].file);
      const audit = state.items.find((it) => it.code === code)?.stages[stage].audit;
      withQueueLock(() => {
        const fresh = loadQueueState(branch, { create: false });
        const x = fresh.items.find((it) => it.code === code);
        if (x) x.stages[stage].audit = JSON.parse(JSON.stringify(audit || { status: 'pending' }));
        saveQueueState(branch, fresh);
        state = fresh;
      });
    }
    log(`段 ${segId} ${STAGE_LABEL[stage]}完成：job ${state.segmentStages[segId][stage].jobId || '未知'}；各分鏡檔已交付（${items.map((it) => it.code).join('、')}）`);
    return true;
  } catch (error) {
    withQueueLock(() => {
      state = loadQueueState(branch, { create: false });
      if (!state.segmentStages[segId]) state.segmentStages[segId] = { first: blankSegmentStage(), second: blankSegmentStage(), upscale: blankSegmentStage() };
      const cur = state.segmentStages[segId][stage];
      if (cur.status === 'running') {
        if (hadPrevious) state.segmentStages[segId][stage] = { ...previousSegSnapshot, history: previousHistory };
        else state.segmentStages[segId][stage] = { ...blankSegmentStage(), history: previousHistory, status: 'failed' };
        saveQueueState(branch, state);
      }
    });
    console.error(`[shotQueue] 段 ${segId} ${STAGE_LABEL[stage]}失敗：${error.message}`);
    return false;
  }
}

function applyPerShotResult(item, stage, parsed, savedPath, meta = {}) {
  const stageInfo = item.stages[stage];
  const outFile = expectedStageFile(videoDir, item.code, stage);
  copyFileSync(savedPath, outFile);
  const history = Array.isArray(stageInfo.history) ? [...stageInfo.history] : [];
  if (stageInfo.status === 'done' || stageInfo.file || stageInfo.jobId) {
    history.push({ ...snapshotStage(stageInfo), retiredAt: nowIso(), reason: `${item.code} ${STAGE_LABEL[stage]} ${meta.repair ? '時域去拖影單鏡修復前舊版本' : '重抽前舊版本'}` });
  }
  item.stages[stage] = {
    status: 'done',
    jobId: parsed.jobId || stageInfo.jobId || null,
    segmentJobId: null,
    origin: meta.origin || 'perShot',
    file: outFile,
    frames: Number.isFinite(Number(meta.actualFrames)) && Number(meta.actualFrames) > 0 ? Number(meta.actualFrames) : item.frames,
    sourceJobId: meta.sourceJobId || null,
    sourceFile: meta.sourceFile || null,
    ...(meta.batchJobId ? { batchJobId: meta.batchJobId } : {}),
    ...(Array.isArray(meta.batchCodes) ? { batchCodes: meta.batchCodes } : {}),
    audit: { status: 'pending', dir: auditDirFor(branch, item.code, stage), finishedAt: null },
    history,
    finishedAt: nowIso(),
    anchorFirst: meta.anchorFirst || null,
    anchorLast: meta.anchorLast || null,
    ...(meta.audioDrive ? { audioDrive: meta.audioDrive } : {}),
    ...(meta.repair ? { repair: meta.repair } : {}),
  };
  if (stage === 'first') invalidateFirstShotOnly(item);
  else if (stage === 'second') invalidateSecondShotOnly(item);
  // 段 job 資訊不再代表已改動的段（保留 job 歷史，狀態標 mixed 表示分鏡已被單鏡重抽替換）
  const segStage = state.segmentStages?.[item.segmentId]?.[stage];
  if (segStage && segStage.status === 'done') segStage.status = 'mixed';
  supersedeAudit(branch, item.code, stage);
}

// 2026-12-27 用戶定：審計後問題鏡批量重抽——多個問題鏡合成**同一個** TELA storyboard job
// （每鏡獨立 prompt／promptNeg／frames／refs，全部 chain:false＝唔勾選「接上上一鏡」），
// 完成後按各鏡 frames 拆回獨立片段，逐鏡套用 applyPerShotResult（單鏡 lineage：只清該鏡 second/upscale）。
// 只受 TELA 單次 storyboard ≤32 鏡硬上限；2026-12-27 已移除 60 秒限制（問題鏡合共時長可 >60 秒，>32 鏡才分批）。
async function generateRetakeBatch(items) {
  if (!items.length) return 0;
  const codes = items.map((it) => it.code);
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  let shots;
  try {
    shots = items.map((item) => {
      const refs = (item.refs || []).map(String);
      const limitErr = refsLimitError(refs, item.code);
      if (limitErr) throw new Error(limitErr);
      for (const f of refs) if (!existsSync(f)) throw new Error(`${item.code} 參考圖不存在：${f}`);
      const promptFile = resolvePromptFile(item);
      if (!promptFile || !existsSync(promptFile)) throw new Error(`${item.code} 找不到提示詞檔：${promptFile || item.promptFile}`);
      if (promptFile !== item.promptFile) log(`${item.code} 使用提示詞：${promptFile}`);
      const prompt = readFileSync(promptFile, 'utf8').trim();
      if (!prompt) throw new Error(`${item.code} 提示詞檔內容為空：${promptFile}`);
      const negFile = item.negativePromptFile && existsSync(item.negativePromptFile) ? item.negativePromptFile : null;
      const promptNeg = negFile ? readFileSync(negFile, 'utf8').trim() : undefined;
      return {
        code: item.code,
        shotId: item.shotId,
        prompt,
        ...(promptNeg ? { promptNeg } : {}),
        frames: Number(item.frames),
        seed: -1,
        chain: false, // 批量重抽一律不接上一鏡（用戶 2026-12-27 明確要求）
        promptFile,
        refs,
      };
    });
  } catch (e) {
    console.error(`[shotQueue] 批量重抽前置檢查失敗：${e.message}`);
    return 0;
  }
  const totalFrames = shots.reduce((sum, s) => sum + s.frames, 0);
  const totalSec = Number((totalFrames / FPS).toFixed(3));
  const plan = {
    segmentId: `RETAKE_${codes.join('-')}`,
    stage: 'first',
    batchRetake: true,
    chain: false,
    generatedAt: nowIso(),
    totalFrames,
    totalSec,
    refsMode: 'perShot',
    refs: [],
    shots,
  };
  const planDir = join(videoDir, 'plans');
  mkdirSync(planDir, { recursive: true });
  const planFile = join(planDir, `retake_first_${codes.join('-')}_${stamp}.json`);
  writeFileSync(planFile, `${JSON.stringify(plan, null, 2)}\n`, 'utf8');
  patchQueueItems(codes, (fresh, targets) => {
    for (const it of targets) it.stages.first.status = 'running';
  });
  log(`一采 批量重抽 ${items.length} 鏡同一個 Tela storyboard job：${items.map((it) => `${it.code}(${it.frames}f)`).join('、')}｜合共 ${totalFrames} 幀／${totalSec}s（無 60 秒限制）｜每鏡 chain:false 不接上一鏡`);
  const failAll = (msg) => {
    console.error(`[shotQueue] 批量重抽失敗：${msg}`);
    patchQueueItems(codes, (fresh, targets) => {
      for (const it of targets) it.stages.first.status = 'failed';
    });
    return 0;
  };
  const genArgs = [
    telaScript, '抽卡', '--folder', branch,
    '--shotsFile', planFile,
    '--aspect', String(args.aspect || '9:16'),
    '--duration', String(totalSec),
    '--mp', String(args.mp || 0.5),
    '--scene', String(args.scene || 'balanced'),
    '--noAutoAudit',
  ];
  const run = await runTela(genArgs, (jobId) => {
    patchQueueItems(codes, (fresh, targets) => {
      for (const it of targets) {
        it.stages.first.jobId = jobId;
        it.stages.first.batchJobId = jobId;
        it.stages.first.submittedAt = nowIso();
      }
    });
    log(`一采 批量重抽已提交 TELA job ${jobId}：${codes.join('、')} 的 jobId 已即時寫入 shotQueue.json`);
  });
  if (run.status !== 0) return failAll(`telaGenerate 執行失敗（exit ${run.status}）`);
  const parsed = parseGenOutput(run.stdout);
  const savedPath = resolveSavedPath(parsed);
  if (!savedPath) return failAll('telaGenerate 完成但找不到輸出檔案');
  const actualFrames = probeFrameCount(savedPath);
  let splitItems = items;
  if (Number.isFinite(actualFrames) && actualFrames > 0 && actualFrames !== totalFrames) {
    // 2026-12-31 用戶定案：批量重抽都唔可以因幀數差拒交付——按比例貼合切分照交付，幀數差交 T-008 審計判
    splitItems = fitFramesProportional(items, actualFrames);
    log(`批量重抽輸出 ${actualFrames} 幀（分鏡合計 ${totalFrames}，差 ${actualFrames - totalFrames} 幀）→ 按比例貼合切分照交付（幀數差異交 T-008 審計判）`);
  }
  let shotPaths;
  try {
    shotPaths = resolveSegmentShotOutputs(savedPath, parsed, splitItems, `retake_${codes.join('-')}`, 'first');
  } catch (e) {
    return failAll(e.message);
  }
  // 保留該批 job 原始輸出作追溯（逐鏡副本由 applyPerShotResult 寫入 expectedStageFile）
  try {
    const batchJobCopy = join(videoDir, 'segments', `retake_first_${stamp}_job.mp4`);
    mkdirSync(dirname(batchJobCopy), { recursive: true });
    copyFileSync(savedPath, batchJobCopy);
  } catch (e) {
    console.warn(`[shotQueue] 批量 job 原始輸出備份失敗（不影響交付）：${e.message}`);
  }
  let okCount = 0;
  for (let i = 0; i < items.length; i += 1) {
    const spec = items[i];
    const clip = shotPaths.get(spec.code);
    if (!clip || !existsSync(clip)) {
      console.error(`[shotQueue] ${spec.code} 批量輸出缺少此鏡片段`);
      patchQueueItems([spec.code], (fresh, targets) => {
        for (const it of targets) it.stages.first.status = 'failed';
      });
      continue;
    }
    const frames = probeFrameCount(clip);
    if (Number.isFinite(frames) && frames !== Number(spec.frames)) log(`${spec.code} 批量切出 ${frames} 幀 ≠ 分鏡 ${spec.frames} 幀（差 ${frames - spec.frames}）→ 照交付，交 T-008 審計判`);
    let applied = null;
    withQueueLock(() => {
      // 長時間等待期間可能已有其他 shotQueue 進程更新其他鏡；完成回寫前重讀最新磁盤 state，只改本鏡。
      state = loadQueueState(branch, { create: false });
      const item = state.items.find((it) => it.code === spec.code);
      if (!item) return;
      applyPerShotResult(item, 'first', parsed, clip, {
        anchorFirst: null,
        anchorLast: null,
        origin: 'retakeBatch',
        batchJobId: parsed.jobId || null,
        batchCodes: codes,
        actualFrames: frames,
      });
      saveQueueState(branch, state);
      applied = item;
    });
    if (applied) {
      startAudit(spec.code, 'first', applied.stages.first.file);
      const auditResult = state.items.find((it) => it.code === spec.code)?.stages.first.audit;
      patchQueueItems([spec.code], (fresh, targets) => {
        for (const it of targets) it.stages.first.audit = JSON.parse(JSON.stringify(auditResult || { status: 'pending' }));
      });
      log(`交付 ${spec.code}.mp4（${spec.frames} 幀，批量 storyboard job ${parsed.jobId || '未知'} 第 ${i + 1}/${items.length} 鏡，chain:false 不接上一鏡）`);
      okCount += 1;
    }
  }
  return okCount;
}

// 審計後問題鏡才單鏡重抽（一采雙錨；二采/超分只重做本階段，不重跑上一階段）
async function generatePerShot(item, stage, opts = {}) {
  const queueOnly = Boolean(opts.queueOnly);
  if (queueOnly && stage === 'first') {
    console.error(`[shotQueue] ${item.code} --queue-only 只支援二采／超分單鏡重抽（一采批量要即時拆鏡）；請勿用於一采`);
    return false;
  }
  const stageInfo = item.stages[stage];
  if (stage === 'first') {
    const promptFile = resolvePromptFile(item);
    if (!promptFile || !existsSync(promptFile)) { console.error(`[shotQueue] ${item.code} 找不到提示詞檔：${promptFile || item.promptFile}`); return false; }
    if (promptFile !== item.promptFile) log(`${item.code} 使用提示詞：${promptFile}`);
    const refs = (item.refs || []).map(String);
    // 逐鏡 refs：允許 0 張（純文字 T2VA 生成路人／群眾鏡），禁止為了湊數共用主角參考圖。
    { const limitErr = refsLimitError(refs, item.code); if (limitErr) { console.error(`[shotQueue] ${limitErr}`); return false; } }
    for (const f of refs) if (!existsSync(f)) { console.error(`[shotQueue] ${item.code} 參考圖不存在：${f}`); return false; }
    const npFile = item.negativePromptFile && existsSync(item.negativePromptFile) ? item.negativePromptFile : null;
    // 單錨：只取「上一鏡尾幀」作為 --firstFrame 軟錨；**不再自動把下一鏡首幀當 --lastFrame 尾錨**
    // （2026-12-24 用戶要求「拼接時不要再跳幀」：尾錨會令 TELA 把下一鏡畫面寫入本鏡最後 1–3 幀，拼接即閃跳；
    //   shotConcat 亦已加入自動尾錨偵測＋凍結補幀作雙重保險。--lastFrame 僅保留手動明確指定時使用。）
    // 時域去拖影（--temporal）與首／尾幀互斥（引擎守衛禁止）→ 單鏡修復停用錨點，只修該鏡
    const temporalRepair = Boolean(temporal);
    if (temporalRepair) {
      // 2026-12-25 用戶定（強制）：VFX 特效鏡頭（爆炸／煙塵／粉塵／粒子／火光／碎片／CG）禁止進殘影修復。
      // 時域去拖影只修「快速運鏡／快速動作」造成的殘影、拖影、鬼影；特效鏡頭強行修復會把特效修壞（A9 實測：爆炸只剩第 52 幀 1 幀、53 幀泛綠、54–56 幀人物復原）。
      const vfxGuard = detectVfxPrompt(readFileSync(promptFile, 'utf8'));
      if (vfxGuard.hit) {
        console.error(`[shotQueue] ${item.code} 拒絕時域去拖影：提示詞命中 VFX 特效詞（${vfxGuard.hits.join('、')}）。殘影修復只修「快速運鏡／快速動作」造成的殘影／拖影，不修爆炸／煙塵／粉塵／粒子／火光等特效；請改用普通一采單鏡重抽（--stage first --code ${item.code} --force，不帶 --temporal），必要時先改提示詞／負面詞，或回報用戶。`);
        return false;
      }
    }
    const firstFrameArgs = [];
    let prevAnchor;
    let nextAnchor;
    let avSource = null;
    if (temporalRepair) {
      log(`${item.code} 時域去拖影單鏡修復：停用前後幀錨點（引擎守衛禁止與 --firstFrame／--lastFrame 同用），motion=${temporal}`);
      // 2026-12-25 用戶規則：先「剪出有問題的鏡頭」→ 分離畫面與音軌，保留原音軌（不參與修復）；殘影修復完只取畫面軌，
      // 修復後畫面時長對齊原音軌 → 合成（原音軌）→ 才交付／拼進整片。原音軌不見了就不准修復。
      if (!stageInfo.file || !existsSync(stageInfo.file)) {
        stageInfo.status = 'failed';
        console.error(`[shotQueue] ${item.code} 找不到要修復的問題鏡頭檔（${stageInfo.file || '空'}），無法保留原音軌`);
        return false;
      }
      try {
        avSource = splitShotAudioVideo(stageInfo.file, { videoDir, code: item.code });
      } catch (e) {
        stageInfo.status = 'failed';
        console.error(`[shotQueue] ${item.code} 畫面／音軌分離失敗（原音軌保留）：「${e.message}」；拒絕修復`);
        return false;
      }
      log(`${item.code} 殘影修復前：剪出問題鏡頭 ${basename(avSource.srcSnapshot)}（${avSource.srcFrames} 幀）；分離音軌 ${basename(avSource.audioFile)}（${avSource.audioSec}s → 對齊 ${avSource.targetFrames} 幀，原音軌保留）；無聲畫面 ${basename(avSource.videoOnlyFile)}`);
      // 對齊目標用分鏡幀數 item.frames（shotConcat 要求 media.frames === item.frames，且原音軌本就屬於這個時段）；
      // 原音軌實測秒數×24 四捨五入與分鏡幀數差 ≤1 幀屬 AAC 容器顆粒度，差更多才寫警告。
      if (Math.abs(avSource.targetFrames - Number(item.frames)) > 1) log(`${item.code} 注意：原音軌 ${avSource.audioSec}s ≈ ${avSource.targetFrames} 幀，與分鏡 ${item.frames} 幀差 ${avSource.targetFrames - Number(item.frames)} 幀；修復畫面仍對齊分鏡時長 ${item.frames} 幀，音軌由 shotConcat atrim/apad 對齊`);
    } else {
      const anchorDir = join(videoDir, 'chainFrames');
      mkdirSync(anchorDir, { recursive: true });
      prevAnchor = args.firstFrame ? resolve(process.cwd(), String(args.firstFrame)) : undefined;
      nextAnchor = args.lastFrame ? resolve(process.cwd(), String(args.lastFrame)) : undefined;
      const siblings = segmentItems(item.segmentId);
      const siblingIdx = siblings.findIndex((it) => it.code === item.code);
      const prevItem = siblingIdx > 0 ? siblings[siblingIdx - 1] : undefined;
      if (!args.noChain && item.chain !== false) {
        if (!prevAnchor && prevItem && prevItem.stages.first.status === 'done' && prevItem.stages.first.file && existsSync(prevItem.stages.first.file)) {
          const png = join(anchorDir, `${item.code}_firstFrame.png`);
          if (extractLastFrame(prevItem.stages.first.file, png)) {
            prevAnchor = png;
            log(`${item.code} 首錨：${prevItem.code} 尾幀（frame N-1）→ ${png}（只取首錨，不用尾錨，避免跳幀）`);
          } else console.warn(`[shotQueue] ${item.code} 取 ${prevItem.code} 尾幀失敗，略過 firstFrame`);
        }
      }
      if (prevAnchor && existsSync(prevAnchor)) firstFrameArgs.push('--firstFrame', prevAnchor);
      if (nextAnchor && existsSync(nextAnchor)) firstFrameArgs.push('--lastFrame', nextAnchor);
      if (!firstFrameArgs.length) console.warn(`[shotQueue] ${item.code} 單鏡重抽未取得首錨（可能是段首或鄰鏡未生成），將無錨重抽`);
    }
    const temporalArgs = temporalRepair
      ? [
          '--temporal', temporal,
          ...(args.temporalSteps !== undefined ? ['--temporalSteps', String(args.temporalSteps)] : []),
          ...(args.temporalModel !== undefined ? ['--temporalModel', String(args.temporalModel)] : []),
        ]
      : [];
    stageInfo.status = 'running';
    const genArgs = [
      telaScript, '抽卡', '--folder', branch,
      '--aspect', String(args.aspect || '9:16'),
      '--duration', String(item.alignedSec),
      '--mp', String(args.mp || 0.5),
      '--scene', String(args.scene || 'balanced'),
      '--promptFile', promptFile,
      ...(npFile ? ['--negativePromptFile', npFile] : []),
      ...(refs.length ? ['--refs', refs.join(',')] : []),
      ...(audioDrive ? ['--audio', audioDrive.audioArg] : []),
      ...firstFrameArgs,
      ...temporalArgs,
      '--noAutoAudit',
    ];
    log(`一采 單鏡重抽 ${item.code}（${item.shotId}）：${item.frames} 幀／${item.alignedSec}s，${refs.length} 張參考圖【審計後問題鏡，${temporalRepair ? `時域去拖影修復 motion=${temporal}` : audioDrive ? `方法層 TTS-first 外部配音驅動 ${audioDrive.window || '整段'}` : '雙錨'}】`);
    const run = await runTela(genArgs, (jobId) => {
      stageInfo.pendingRetakeJobId = jobId;
      stageInfo.pendingRetakeAt = nowIso();
      saveQueueState(branch, state);
      log(`一采 單鏡重抽 ${item.code} 已提交 TELA job ${jobId}：jobId 即時寫入 shotQueue.json（pendingRetakeJobId；進程中途死，reconcileQueue 可按 jobId 回寫）`);
    });
    if (stageInfo.pendingRetakeJobId) { delete stageInfo.pendingRetakeJobId; delete stageInfo.pendingRetakeAt; saveQueueState(branch, state); }
    if (run.status !== 0) { stageInfo.status = 'failed'; console.error(`[shotQueue] ${item.code} 一采重抽失敗（exit ${run.status}）`); return false; }
    const parsed = parseGenOutput(run.stdout);
    const savedPath = resolveSavedPath(parsed);
    if (!savedPath) { stageInfo.status = 'failed'; console.error(`[shotQueue] ${item.code} 生成完成但找不到輸出檔案`); return false; }
    let repairedFrames = probeFrameCount(savedPath);
    // 2026-12-31 用戶定案：單鏡重抽輸出幀數差幾多都好，都照交付（幀數差交 T-008 審計判），唔再拒絕交付
    let deliverPath = savedPath;
    let avMux = null;
    if (temporalRepair && avSource) {
      // 殘影修復只取「畫面軌」；引擎拉伸／截斷過的音軌一律丟棄，改回原音軌，修復後畫面時長對齊原音軌再合成
      const avOut = join(videoDir, 'temporal_src', `${avSource.base}_av.mp4`);
      try {
        avMux = conformAndMux({ repairedVideo: savedPath, audioFile: avSource.audioFile, audioSec: avSource.audioSec, targetFrames: Number(item.frames), outFile: avOut });
      } catch (e) {
        stageInfo.status = 'failed';
        console.error(`[shotQueue] ${item.code} 殘影修復畫面時長對齊／合成失敗：「${e.message}」；拒絕交付`);
        return false;
      }
      if (avMux.conformMode !== 'none') log(`${item.code} 殘影修復畫面時長對齊原音軌：修復輸出 ${avMux.framesBefore} 幀（${avMux.durationBeforeSec}s）→ ${avMux.framesAfter} 幀（${avMux.durationAfterSec}s）＝原音軌 ${avMux.audioSec}s（${avMux.conformMode}）`);
      else log(`${item.code} 殘影修復畫面時長已等於原音軌：${avMux.framesAfter} 幀（${avMux.durationAfterSec}s）`);
      if (avMux.framesAfter !== Number(item.frames)) log(`${item.code} 對齊後幀數 ${avMux.framesAfter} ≠ 分鏡 ${item.frames} 幀（差 ${avMux.framesAfter - item.frames}）→ 照交付，交 T-008 審計判`);
      log(`${item.code} 畫面＋原音軌合成完成：${basename(avMux.outFile)}（音軌 ${avMux.audioDurationAfterSec}s 與原音軌 ${avMux.audioSec}s 一致）`);
      deliverPath = avMux.outFile;
    }
    applyPerShotResult(item, 'first', parsed, deliverPath, {
      anchorFirst: prevAnchor || null,
      anchorLast: nextAnchor || null,
      actualFrames: avMux ? avMux.framesAfter : repairedFrames,
      ...(audioDrive ? { audioDrive } : {}),
      ...(temporalRepair ? { repair: {
        kind: 'temporalUpscaler', motion: temporal, steps: args.temporalSteps !== undefined ? Number(args.temporalSteps) : 2, model: args.temporalModel ? String(args.temporalModel) : 'default',
        ...(avMux && avSource ? { av: {
          policy: 'split-keep-original-audio/conform-video-to-audio/mux',
          srcSnapshot: avSource.srcSnapshot,
          videoOnlyFile: avSource.videoOnlyFile,
          audioFile: avSource.audioFile,
          audioSec: avSource.audioSec,
          targetFrames: avSource.targetFrames,
          framesBefore: avMux.framesBefore,
          durationBeforeSec: avMux.durationBeforeSec,
          framesAfter: avMux.framesAfter,
          durationAfterSec: avMux.durationAfterSec,
          audioDurationAfterSec: avMux.audioDurationAfterSec,
          conformMode: avMux.conformMode,
          outFile: avMux.outFile,
        } } : {}),
      } } : {}),
    });
    saveQueueState(branch, state);
    startAudit(item.code, 'first', item.stages.first.file);
    saveQueueState(branch, state);
    log(`交付 ${item.code}.mp4（${item.frames} 幀${avMux ? `，畫面經殘影修復後對齊原音軌 ${avMux.audioSec}s 再合成原音軌` : ''}，job ${item.stages.first.jobId || '未知'}）`);
    return true;
  }

  const prevStage = stage === 'second' ? 'first' : 'second';
  const sourceFile = item.stages[prevStage].file;
  if (item.stages[prevStage].status !== 'done' || !sourceFile || !existsSync(sourceFile)) {
    console.error(`[shotQueue] ${item.code} 尚未完成${STAGE_LABEL[prevStage]}或找不到分鏡檔，無法執行${STAGE_LABEL[stage]}`);
    return false;
  }
  const promptFile = resolvePromptFile(item);
  if (!promptFile || !existsSync(promptFile)) { console.error(`[shotQueue] ${item.code} 找不到提示詞檔：${promptFile || item.promptFile}`); return false; }
  const whiteboxClip = item.whiteboxClip ? String(item.whiteboxClip).toLowerCase() : '';
  const refs = (item.refs || []).map(String).filter((r) => !(stage !== 'first' && whiteboxClip && r.toLowerCase() === whiteboxClip));
  { const limitErr = refsLimitError(refs, item.code); if (limitErr) { console.error(`[shotQueue] ${limitErr}`); return false; } }
  for (const f of refs) if (!existsSync(f)) { console.error(`[shotQueue] ${item.code} 參考圖不存在：${f}`); return false; }
  stageInfo.status = 'running';
  let genArgs;
  if (stage === 'second') {
    genArgs = [
      telaScript, '二采', '--folder', branch,
      '--source', sourceFile,
      '--promptFile', promptFile,
      ...(item.negativePromptFile && existsSync(item.negativePromptFile) ? ['--negativePromptFile', item.negativePromptFile] : []),
      '--duration', String(item.alignedSec),
      ...(refs.length ? ['--refs', refs.join(',')] : []),
      '--scene', String(args.scene || 'balanced'),
      '--noAutoAudit',
    ];
    log(`二采 單鏡重抽 ${item.code}：來源＝該鏡已通過一采分鏡檔 ${basename(sourceFile)}（不重跑一采）【審計後問題鏡】`);
  } else {
    genArgs = [telaScript, '超分', '--folder', branch, '--source', sourceFile, '--noAutoAudit'];
    log(`超分 單鏡重抽 ${item.code}：來源＝該鏡已通過二采分鏡檔 ${basename(sourceFile)}（不重跑一采／二采）【審計後問題鏡】`);
  }
  const onJobId = (jobId) => {
    stageInfo.pendingRetakeJobId = jobId;
    stageInfo.pendingRetakeAt = nowIso();
    saveQueueState(branch, state);
    log(`${STAGE_LABEL[stage]} 單鏡重抽 ${item.code} 已提交 TELA job ${jobId}：jobId 即時寫入 shotQueue.json（pendingRetakeJobId；進程中途死，reconcileQueue 可按 jobId 回寫）`);
  };
  if (queueOnly) {
    const runQ = await submitTelaQueued(genArgs, onJobId, `${stage}-${item.code}`);
    if (runQ.status !== 0 || !stageInfo.pendingRetakeJobId) {
      stageInfo.status = 'failed';
      console.error(`[shotQueue] ${item.code} ${STAGE_LABEL[stage]}排隊失敗（queue-only exit ${runQ.status}）：${String(runQ.stderr || '').slice(-500)}`);
      return false;
    }
    log(`${item.code} ${STAGE_LABEL[stage]} 已排隊 TELA job ${String(stageInfo.pendingRetakeJobId).slice(0, 8)}（queue-only；生成完成後由 reconcileQueue 回寫）`);
    return true;
  }
  const run = await runTela(genArgs, onJobId);
  if (stageInfo.pendingRetakeJobId) { delete stageInfo.pendingRetakeJobId; delete stageInfo.pendingRetakeAt; saveQueueState(branch, state); }
  if (run.status !== 0) { stageInfo.status = 'failed'; console.error(`[shotQueue] ${item.code} ${STAGE_LABEL[stage]}失敗（exit ${run.status}）`); return false; }
  const parsed = parseGenOutput(run.stdout);
  const savedPath = resolveSavedPath(parsed);
  if (!savedPath) { stageInfo.status = 'failed'; console.error(`[shotQueue] ${item.code} 生成完成但找不到輸出檔案`); return false; }
  const frames = probeFrameCount(savedPath);
  // 2026-12-31 用戶定案：單鏡二采／超分輸出幀數差幾多都好，照交付（幀數差交 T-008 審計判），唔再拒絕交付
  if (Number.isFinite(frames) && frames !== Number(item.frames)) log(`${item.code} ${STAGE_LABEL[stage]} 輸出 ${frames} 幀 ≠ 分鏡 ${item.frames} 幀（差 ${frames - item.frames}）→ 照交付，交 T-008 審計判`);
  applyPerShotResult(item, stage, parsed, savedPath, { sourceFile, actualFrames: frames });
  saveQueueState(branch, state);
  startAudit(item.code, stage, item.stages[stage].file);
  saveQueueState(branch, state);
  log(`交付 ${item.code}${STAGE_SUFFIX[stage]}（${item.frames} 幀，job ${item.stages[stage].jobId || '未知'}）`);
  return true;
}

function approveStage(stage, note) {
  if (!['first', 'second'].includes(stage)) fail(`--approve 只支援 first 或 second（收到：${stage}）`);
  if (!note || !String(note).trim()) fail('--approve 必須加 --note "用戶確認原文或摘要"（記錄人工 Gate 證據；禁止無確認自動通過）');
  if (!allItemsStagePassed(stage)) fail(`無法記錄${STAGE_LABEL[stage]}確認：不是所有分鏡都已完成且 T-008 審計 PASS（先逐鏡審計並重抽問題鏡至全部 PASS）`);
  if (stage === 'second') {
    const g1 = approvalGate('first');
    if (!g1.ok) fail(`無法記錄二采確認：${g1.reason}`);
  }
  const master = fullMasterFile(videoDir, stage);
  if (!existsSync(master)) fail(`找不到全片母版 ${master}：請先執行 shotConcat.mjs --folder "${branch}" --stage ${stage} --segment all 合成整段影片，再把影片發給用戶確認`);
  const expectedFrames = state.items.reduce((sum, it) => sum + Number(it.frames), 0);
  const frames = probeFrameCount(master);
  if (Number.isFinite(frames) && frames !== expectedFrames) fail(`master_${stage}.mp4 ${frames} 幀 ≠ 全片分鏡合計 ${expectedFrames} 幀；請重新合成`);
  const newestShotMs = Math.max(...state.items.map((it) => statSync(it.stages[stage].file).mtimeMs));
  if (statSync(master).mtimeMs + 1000 < newestShotMs) fail(`master_${stage}.mp4 比最新分鏡成片舊：分鏡重抽後尚未重新合成；請先 shotConcat --stage ${stage} --segment all 再發用戶確認`);
  const approval = {
    approvedAt: nowIso(),
    note: String(note).trim(),
    masterFile: master,
    masterFrames: Number.isFinite(frames) ? frames : expectedFrames,
    totalFrames: expectedFrames,
    masterSha256: fileSha256(master),
    shotDigest: stageStateDigest(state, stage),
    shotStates: state.items.map((it) => ({ code: it.code, jobId: it.stages[stage].jobId, file: it.stages[stage].file, finishedAt: it.stages[stage].finishedAt })),
  };
  state.approvals[stage] = approval;
  saveQueueState(branch, state);
  if (stage === 'second') log('（注意：2027-01-01 新流程二采＝自動關卡，唔使 --approve second；此紀錄只作舊流程／歷史相容，新流程會直接由二采全 PASS → shotConcat second → shotQueue --stage upscale --auto）');
  log(`已記錄用戶對${STAGE_LABEL[stage]}的確認：${approval.approvedAt}｜note="${approval.note}"｜master=${master}｜${approval.masterFrames} 幀`);
  if (stage === 'first') log('下一步（自動，唔使再等用戶）：執行 shotQueue.mjs --stage second --auto（整段一個二采 job，先逐鏡審計）→ 全 PASS → shotConcat --stage second --segment all → 直接 shotQueue --stage upscale --auto → 全 PASS → shotConcat upscale → T-009 後期 → 最終預覽交付');
  if (stage === 'second') log('下一步：執行 shotQueue.mjs --stage upscale --auto（整段一個超分 job）');
}

function listQueue() {
  console.log(`分段 storyboard 佇列：${join(videoDir, 'shotQueue.json')}（mode=${state.mode}／version=${state.version}）`);
  console.log(`Gate：一采（人工 Gate 1，等用戶「通過」）=${state.approvals?.first ? `已確認 ${state.approvals.first.approvedAt}（${state.approvals.first.note}）` : '未確認'}｜二采（自動關卡・免確認，全鏡 PASS＋重拼母版即自動接超分）${state.approvals?.second ? `（舊 approvals.second 紀錄 ${state.approvals.second.approvedAt}，只作歷史）` : ''}｜超分（自動關卡・免確認，全鏡 PASS 即自動接 T-009）`);
  for (const seg of state.segments || []) {
    const segInfo = state.segmentStages?.[seg.id] || {};
    const segFlags = STAGES.map((s) => {
      const info = segInfo[s];
      if (!info || info.status === 'pending') return `${STAGE_LABEL[s]}段job—`;
      return `${STAGE_LABEL[s]}段job=${info.status}${info.jobId ? `(${info.jobId.slice(0, 8)})` : ''}`;
    }).join('｜');
    console.log(`\n段 ${seg.id}：${seg.shotCodes[0]}–${seg.shotCodes[seg.shotCodes.length - 1]}（${seg.shotIds[0]}–${seg.shotIds[seg.shotIds.length - 1]}）｜${seg.frames} 幀／${seg.alignedSec} 秒（≤32 鏡；已移除 60 秒限制）｜逐鏡 refs（同段一個 storyboard job 內每鏡各自傳入）`);
    console.log(`  ${segFlags}`);
    for (const item of segmentItems(seg.id)) {
      const flags = STAGES.map((s) => stageFlag(item, s)).join('｜');
      const jobs = STAGES.map((s) => item.stages[s].jobId).filter(Boolean).map((id) => id.slice(0, 8));
      const origin = STAGES.map((s) => item.stages[s].status === 'done' ? `${STAGE_LABEL[s]}:${item.stages[s].origin || 'segmentJob'}` : null).filter(Boolean).join('／');
      console.log(`  ${item.code}（${item.shotId}）｜${item.storyboardStartSec}–${item.storyboardEndSec}s｜${item.frames} 幀／${item.alignedSec}s｜${item.refs.length} 項${item.whiteboxClip ? `（含白模 ${basename(String(item.whiteboxClip))}＝<Video 1>）` : `（無白模）`}｜${flags}${jobs.length ? `｜job ${jobs.join('→')}` : ''}${origin ? `｜${origin}` : ''}`);
    }
  }
  const firstMaster = fullMasterFile(videoDir, 'first');
  const secondMaster = fullMasterFile(videoDir, 'second');
  const upscaleMaster = fullMasterFile(videoDir, 'upscale');
  console.log(`\n母版：first=${existsSync(firstMaster) ? firstMaster : '未合成'}｜second=${existsSync(secondMaster) ? secondMaster : '未合成'}｜upscale=${existsSync(upscaleMaster) ? upscaleMaster : '未合成'}`);
}

if (args.list) {
  saveQueueState(branch, state);
  listQueue();
  process.exit(0);
}
if (args.auditStatus) {
  for (const item of state.items) {
    for (const s of STAGES) {
      const info = item.stages[s];
      if (info.status !== 'done') continue;
      console.log(`${item.code}${STAGE_SUFFIX[s]}｜${STAGE_LABEL[s]}｜審計通過=${shotAuditPassed(branch, item.code, s) ? '是' : '否'}｜${auditDirFor(branch, item.code, s)}`);
    }
  }
  process.exit(0);
}
if (args.approve) {
  approveStage(String(args.approve), args.note);
  process.exit(0);
}

// 既有 TELA job 接管（2026-12-25）：批量並行送出時由單一進程收尾，避免並行 shotQueue 互蓋 shotQueue.json
// 用法：shotQueue.mjs --folder "<分支>" --adopt "A2=<jobId>,A4=<jobId>" [--anchor "B7=<firstFrame.png>"]
if (args.adopt) {
  const pairs = String(args.adopt).split(',').map((s) => s.trim()).filter(Boolean).map((s) => {
    const i = s.indexOf('='); return { code: s.slice(0, i).trim(), jobId: s.slice(i + 1).trim() };
  });
  const anchorMap = new Map();
  if (args.anchor) for (const part of String(args.anchor).split(',')) { const i = part.indexOf('='); if (i > 0) anchorMap.set(part.slice(0, i).trim(), part.slice(i + 1).trim()); }
  const jr = await fetch('http://127.0.0.1:3002/api/jobs');
  const jj = await jr.json();
  const allJobs = Array.isArray(jj) ? jj : (jj.jobs || []);
  let okCount = 0;
  for (const { code, jobId } of pairs) {
    const item = state.items.find((it) => it.code.toLowerCase() === code.toLowerCase());
    if (!item) { log(`[adopt] 找不到鏡 ${code}`); continue; }
    const job = allJobs.find((j) => j.id === jobId);
    if (!job) { log(`[adopt] ${code} 找不到 TELA job ${jobId}`); continue; }
    if (job.status !== 'completed') { log(`[adopt] ${code} job ${jobId.slice(0, 8)} 狀態 ${job.status}，未完成不可接管`); continue; }
    const savedPath = job.outputPath && existsSync(job.outputPath) ? job.outputPath : null;
    if (!savedPath) { log(`[adopt] ${code} 找不到輸出檔 ${job.outputPath}`); continue; }
    const frames = probeFrameCount(savedPath);
    if (Number.isFinite(frames) && frames !== Number(item.frames)) { log(`[adopt] ${code} 輸出 ${frames} 幀 ≠ 預期 ${item.frames} 幀；拒絕接管`); continue; }
    applyPerShotResult(item, 'first', { jobId }, savedPath, { anchorFirst: anchorMap.get(code) || null, anchorLast: null });
    saveQueueState(branch, state);
    startAudit(item.code, 'first', item.stages.first.file);
    saveQueueState(branch, state);
    log(`[adopt] ${code} 已接管 job ${jobId.slice(0, 8)} → ${item.stages.first.file}（${item.frames} 幀）`);
    okCount += 1;
  }
  log(`[adopt] 完成 ${okCount}/${pairs.length}`);
  listQueue();
  process.exit(okCount === pairs.length ? 0 : 1);
}

const stage = String(args.stage || '');
if (!STAGES.includes(stage)) fail('請指定 --list、--approve <first|second> 或 --stage <first|second|upscale>（--auto／--code A1,A2 [--force]）');
const explicitCodes = args.code !== undefined ? String(args.code).split(',').map((s) => s.trim()).filter(Boolean) : [];
const explicit = explicitCodes.length > 0;
const auto = Boolean(args.auto);
const force = Boolean(args.force);
// 時域去拖影（T-008 審計後單鏡修復專用）：只允許 --stage first --code X --force；二采／超分與引擎守衛不相容
const temporal = args.temporal === undefined ? undefined : (args.temporal === true ? 'auto_adaptive_4x' : String(args.temporal));
const queueOnly = Boolean(args['queue-only']);
if (queueOnly) {
  if (!explicit || !force || (stage !== 'second' && stage !== 'upscale')) fail('--queue-only 只支援 --stage second|upscale --code <鏡...> --force（多鏡會合併成同一個 TELA job 排隊，唔逐鏡阻塞等生成）');
}
if (temporal !== undefined) {
  if (stage !== 'first') fail(`--temporal 時域去拖影僅支援 --stage first --code <鏡> --force 單鏡修復（引擎守衛禁止與${STAGE_LABEL[stage]}同用）`);
  if (!explicit || !force) fail('--temporal 時域去拖影只作 T-008 審計後單鏡修復：請用 --stage first --code <鏡> --force --temporal [motion]');
}
// 方法層（TTS-first）：外部驅動配音只限一采單鏡重抽，防止誤套用於多鏡／下游
let audioDrive = null;
if (args.audio !== undefined) {
  const audioRaw = String(args.audio);
  if (stage !== 'first' || !explicit || !force || explicitCodes.length !== 1 || auto || temporal !== undefined) {
    fail('--audio（外部驅動配音）只支援 --stage first --code <單鏡> --force 單鏡重抽，且不可與 --auto／--temporal／多鏡同用');
  }
  const m = /^(.*):(\d+(?:\.\d+)?(?:s|ms))-(\d+(?:\.\d+)?(?:s|ms))$/i.exec(audioRaw);
  const audioPath = resolve(process.cwd(), m ? m[1] : audioRaw);
  if (!existsSync(audioPath)) fail(`--audio 找不到驅動配音檔：${audioPath}`);
  if (extname(audioPath).toLowerCase() !== '.wav') fail(`--audio 驅動配音只接受 WAV（48kHz 單聲道）：${audioPath}`);
  audioDrive = { audioArg: `${audioPath}${m ? `:${m[2]}-${m[3]}` : ''}`, audioFile: audioPath, window: m ? `${m[2]}-${m[3]}` : null };
  log(`方法層 TTS-first：外部配音驅動 ${audioPath}${m ? `（對話鎖窗 ${m[2]}-${m[3]}）` : ''}`);
}

if (explicit) {
  const eligible = [];
  for (const code of explicitCodes) {
    const item = state.items.find((it) => it.code.toLowerCase() === code.toLowerCase());
    if (!item) { log(`略過 ${code}：找不到此鏡（可用：${state.items.map((it) => it.code).join('、')}）`); continue; }
    if (segmentArg && item.segmentId !== segmentArg) { log(`略過 ${item.code}：不屬於 --segment ${segmentArg}`); continue; }
    const info = item.stages[stage];
    if (info.status === 'done' && !force) { log(`略過 ${item.code}：已完成（重抽請加 --force）`); continue; }
    if (info.status === 'running') { log(`略過 ${item.code}：執行中`); continue; }
    if (stage === 'second' || stage === 'upscale') {
      const ready = stageAutoReady(stage);
      if (!ready.ok) { log(`略過 ${item.code}：${ready.reason}`); continue; }
    }
    const prev = stage === 'second' ? 'first' : stage === 'upscale' ? 'second' : null;
    if (prev && !(item.stages[prev].status === 'done' && item.stages[prev].file && existsSync(item.stages[prev].file) && (skipGate || shotAuditPassed(branch, item.code, prev)))) {
      log(`略過 ${item.code}：${STAGE_LABEL[prev]}未完成或未通過 T-008 審計，不可只重做${STAGE_LABEL[stage]}`);
      continue;
    }
    eligible.push(item);
  }
  // 2026-12-27 用戶定：≥2 個一采問題鏡 → 合成同一個 storyboard job 批量重抽（每鏡 chain:false 不接上一鏡；
  // 只受 TELA ≤32 鏡限制，已移除 60 秒限制）；單鏡、--temporal、--noBatch 或指定了 --firstFrame/--lastFrame 才走原單鏡路徑。
  // 目標分鏡全集覆蓋硬閘（2026-12-28 用戶定）：一采重抽前先核 T-003 全部分鏡 → 白模 spec／clips／whitebox_master
  // → 逐鏡提示詞＋<Video 1> → shotQueue；缺一鏡（例漏掉 SH08–SH12）不得生成。
  if (stage === 'first' && eligible.length) {
    saveQueueState(branch, state);
    const cov = evaluateStoryboardCoverage(branch, { stage: 'first', scope: 'production', write: true });
    if (cov.overall !== 'PASS') fail(`目標分鏡全集覆蓋硬閘 FAIL（一采重抽前，見 T-008/storyboardCoverage_first.json）：\n  - ${cov.fails.join('\n  - ')}`);
    log(`目標分鏡全集覆蓋硬閘 PASS：目標 ${cov.storyboard.total} 鏡／白模 ${cov.whitebox.total} 鏡 ${cov.whitebox.expectedFrames} 幀／佇列 ${cov.queue.total} 鏡／提示詞 ${cov.prompts.checked} 份`);
  }
  const canBatchFirst = stage === 'first' && !temporal && !args.noBatch && !args.firstFrame && !args.lastFrame && eligible.length >= 2;
  if (canBatchFirst) {
    const ordered = eligible.slice().sort((a, b) => Number(a.timelineStartFrame || 0) - Number(b.timelineStartFrame || 0));
    const chunks = partitionShots(ordered.map((it) => Number(it.frames))).map((s) => ordered.slice(s.shotStartIndex, s.shotEndIndex));
    let okCount = 0;
    log(`一采 批量重抽：${ordered.length} 個問題鏡 → ${chunks.length} 個 Tela storyboard job（每鏡 chain:false 不接上一鏡；每批 ${chunks.map((c) => c.map((it) => it.code).join('+')).join('｜')}）`);
    for (const batch of chunks) {
      okCount += await generateRetakeBatch(batch);
    }
    log(`完成 ${okCount}/${explicitCodes.length} 鏡（${STAGE_LABEL[stage]} 批量重抽）`);
    listQueue();
    if (okCount < explicitCodes.length) process.exitCode = 1;
    process.exit(process.exitCode || 0);
  }
  // 2027-01-01 用戶定：二采／超分同一階段多個問題鏡亦要合併成同一個 TELA job（同文戲／武戲已由 --scene 分開）；
  // 只有 >32 鏡受 TELA 單次 storyboard 硬上限才按 timeline 分 chunk。
  const canBatchStage = (stage === 'second' || stage === 'upscale') && !args.noBatch && eligible.length >= 2;
  if (canBatchStage) {
    const ordered = eligible.slice().sort((a, b) => Number(a.timelineStartFrame || 0) - Number(b.timelineStartFrame || 0));
    const chunks = partitionShots(ordered.map((it) => Number(it.frames))).map((s) => ordered.slice(s.shotStartIndex, s.shotEndIndex));
    let okCount = 0;
    log(`${STAGE_LABEL[stage]} 批量重抽：${ordered.length} 個問題鏡 → ${chunks.length} 個 Tela ${stage === 'second' ? 'canvas 二采' : '超分'} job（同一 job 內逐鏡按 frames 切回；每批 ${chunks.map((c) => c.map((it) => it.code).join('+')).join('｜')}）`);
    for (const batch of chunks) {
      okCount += await generateStageRetakeBatch(batch, stage, { queueOnly });
      saveQueueState(branch, state);
    }
    log(`完成 ${okCount}/${explicitCodes.length} 鏡（${STAGE_LABEL[stage]} 批量重抽）`);
    listQueue();
    if (okCount < explicitCodes.length) process.exitCode = 1;
    process.exit(process.exitCode || 0);
  }
  let okCount = 0;
  for (const item of eligible) {
    const ok = await generatePerShot(item, stage, { queueOnly });
    if (ok) okCount += 1;
    saveQueueState(branch, state);
  }
  log(`完成 ${okCount}/${explicitCodes.length} 鏡（${STAGE_LABEL[stage]} 單鏡重抽）`);
  listQueue();
  if (okCount < explicitCodes.length) process.exitCode = 1;
  process.exit(process.exitCode || 0);
}

if (!auto) fail('請指定 --auto（整段 storyboard 階段）或 --code A5[,A9] --force（審計後單鏡重抽）');
if (stage === 'second' || stage === 'upscale') {
  const ready = stageAutoReady(stage);
  if (!ready.ok) fail(ready.reason);
}
const targets = sortedSegments().filter((seg) => force || !segmentAllDone(seg.id, stage));
if (!targets.length) {
  log(`${STAGE_LABEL[stage]}階段沒有可執行的段`);
  listQueue();
  process.exit(0);
}
// 單鏡 lineage 保護（2026-12-24）：段內有分鏡被單鏡重抽／補做（segmentStages status='mixed'）時，
// 無 --force 的 --auto 會把整段重跑（覆蓋其他鏡並清下游）；引導改用 --code <未完成鏡> --force 只補該鏡。
if (!force) {
  const mixedSeg = targets.find((seg) => state.segmentStages?.[seg.id]?.[stage]?.status === 'mixed');
  if (mixedSeg) {
    const missing = segmentItems(mixedSeg.id).filter((it) => !(it.stages[stage].status === 'done' && it.stages[stage].file && existsSync(it.stages[stage].file))).map((it) => it.code);
    fail(`段 ${mixedSeg.id} 的${STAGE_LABEL[stage]}是 mixed（曾被單鏡重抽／單鏡補做）：--stage ${stage} --auto 會把整段重跑並覆蓋其他鏡；請用 --stage ${stage} --code ${missing.join(',') || '<鏡>'} --force 只補該鏡（其他鏡保留），或加 --force 明確要整段重跑`);
  }
}
log(`${STAGE_LABEL[stage]}階段：整段一個 Tela job，準備執行段 ${targets.map((seg) => seg.id).join('、')}${force ? '（--force 重新生成）' : ''}`);
let okCount = 0;
if (stage === 'first') {
  // 白模 previz 鐵則（2026-12-27 用戶定）＋全集覆蓋硬閘（2026-12-28 用戶定）：一采每鏡都必須帶本鏡白模 clip 作 <Video 1>；
  // 缺白模／少一鏡不再只警告：直接 FAIL（目標分鏡全部鏡都要有白模 clip 及 whitebox_master 全覆蓋）。
  const noWb = state.items.filter((it) => !it.whiteboxClip || !existsSync(String(it.whiteboxClip))).map((it) => it.code);
  if (noWb.length) {
    fail(`白模覆蓋硬閘 FAIL：${noWb.length}/${state.items.length} 鏡找不到本鏡白模 clips/<code>.mp4（${noWb.slice(0, 12).join('、')}${noWb.length > 12 ? '…' : ''}）→ 先補齊白模（含 whitebox_master 覆蓋全部 T-003 分鏡）再一采`);
  }
  saveQueueState(branch, state);
  const cov = evaluateStoryboardCoverage(branch, { stage: 'first', scope: 'production', write: true });
  if (cov.overall !== 'PASS') fail(`目標分鏡全集覆蓋硬閘 FAIL（一采前，見 T-008/storyboardCoverage_first.json）：\n  - ${cov.fails.join('\n  - ')}`);
  log(`目標分鏡全集覆蓋硬閘 PASS：目標 ${cov.storyboard.total} 鏡／白模 ${cov.whitebox.total} 鏡 ${cov.whitebox.expectedFrames} 幀／佇列 ${cov.queue.total} 鏡／提示詞 ${cov.prompts.checked} 份（全部接入 <Video 1>）`);
}
for (const seg of targets) {
  // 2026-12-27 用戶定：常規一采／二采一律整段一個 Tela storyboard job；每鏡自己的場景 CAM_A/B、角色圖、
  // 本鏡白模 clip 透過 shots[].refs 傳入同一 job（不再因 refs 不一致退回逐鏡 job）。
  // 逐鏡 job 僅用於審計後發現問題鏡的 --stage <stage> --code X --force 重抽（上方 explicit 分支）。
  const ok = await generateSegmentStage(seg.id, stage);
  if (ok) okCount += 1;
}
console.log(`[shotQueue] 完成 ${okCount}/${targets.length} 段（${STAGE_LABEL[stage]}）`);
listQueue();
// 2026-12-31 修（用戶「唔可以卡住」）：--auto 段流程做完之後，node 仲有 keep-alive socket／timer 未關，
// 進程唔會自己死，結果留低一個「睇落仲喺生成」的僵屍 watcher（實測 9540 由 23:14 留到 02:47，CPU 只用 0.42s），
// 而 autoFinish 見到 shotQueue 進程就當「仍有生成進程 → 等」，於是 25 鏡二采永遠審唔到、原對話永遠收唔到「继续」。
// 所以段流程完結必須明確 exit，唔再靠 event loop 自然清空。
process.exit(okCount < targets.length ? 1 : 0);