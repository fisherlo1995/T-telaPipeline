#!/usr/bin/env node
// 二采分段批次（2026-12-30 用戶定）：TELA canvas 二采一個 job 能容納的分鏡數受 Windows 命令列／任務體量上限限制。
// 超過上限時必須把一段分鏡「按上限計算、平均分配」成多個批次 job（A段／B段／C段／D段…），禁止一鏡一 job。
//
// 做法：每批先從段一采母版（<seg>_first.mp4）按幀精確切出該批區間作 --source，
// 再以 --shotsFile（只含該批分鏡）跑一次 canvas 二采 job；完成後按各鏡 frames 切回獨立片段並回寫 shotQueue.json。
// 因為畫布切分是「由來源影片第 0 幀起算累計 frames」，先切來源可保證每批鏡頭與畫面對位正確。
//
// ── 連續執行（2026-12-30 用戶定）：一次過把各段批次同時送出，令佇列 A→B→C→D 背靠背，不被其他對話插隊 ──
//   做法：每批一個獨立進程同時啟動（各自 cut＋plan＋送出 job，然後各自等自己那個 job），
//   回寫 shotQueue.json 時用檔案鎖＋重讀合併，避免多進程互相覆蓋。
//   已送出的批次可日後用 --jobId <jobId> 接手：只等該 job 完成再切鏡回寫。
//
// 用法：
//   node secondBatch.mjs --folder "<分支目錄>" --segment A --codes A1,A2,A3,A4,A5 [--tag Aseg1] [--scene balanced] [--dryRun]
//   node secondBatch.mjs --folder "<分支目錄>" --segment A --codes A6,A7,A8 --tag Bseg2 --jobId <jobId>   # 接手已送出的 job

import { spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync, openSync, closeSync, rmSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import {
  T007_SCRIPTS, FPS, loadQueueState, saveQueueState, probeFrameCount, parseGenOutput,
  auditDirFor, expectedStageFile, segmentMasterFile, splitVideoByFrames, nowIso,
} from './shotPlanLib.mjs';

// Windows 命令列上限 32,767 字元（CreateProcessW error 206）。留 2,700 字元給其餘參數與路徑。
const PROMPT_BUDGET = 30000;
const TELA_BASE = process.env.TELA_WEBUI_BASE || 'http://127.0.0.1:3002';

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
const log = (m) => console.log(`[secondBatch] ${m}`);
const fail = (m) => { console.error(`[secondBatch] ${m}`); process.exit(1); };

const args = parseArgs(process.argv.slice(2));
if (!args.folder || !args.segment || !args.codes) fail('用法：--folder <分支目錄> --segment <段ID> --codes <A1,A2,...> [--tag <名>] [--jobId <jobId>]');
const branch = resolve(process.cwd(), String(args.folder));
if (!existsSync(branch)) fail(`找不到 --folder：${branch}`);
const videoDir = join(branch, 'T-007');
const segId = String(args.segment);
const codes = String(args.codes).split(',').map((s) => s.trim()).filter(Boolean);
const tag = String(args.tag || codes.join('_'));
const jobIdGiven = args.jobId ? String(args.jobId) : null;

const state = loadQueueState(branch, { create: false });
const segmentAll = state.items
  .filter((it) => it.segmentId === segId)
  .sort((a, b) => Number(a.orderInSegment) - Number(b.orderInSegment));
if (!segmentAll.length) fail(`段 ${segId} 沒有分鏡`);

const group = codes.map((code) => {
  const it = segmentAll.find((x) => x.code.toLowerCase() === code.toLowerCase());
  if (!it) fail(`段 ${segId} 找不到分鏡 ${code}`);
  return it;
});
// 必須是連續切片，否則畫面對位會錯
for (let i = 0; i < group.length; i += 1) {
  const expectIdx = segmentAll.indexOf(group[0]) + i;
  if (segmentAll[expectIdx]?.code !== group[i].code) fail(`批次必須是段內連續鏡頭：${group.map((g) => g.code).join(',')} 不連續`);
}

const segOrigin = Number(segmentAll[0].timelineStartFrame);
const startFrameGlobal = Number(group[0].timelineStartFrame);
const endFrameGlobal = Number(group[group.length - 1].timelineEndFrame);
// 段母版從 0 幀起算；timelineStartFrame/EndFrame 是全片座標，切來源時扣掉該段起點（B 段 740 起）
const startFrame = startFrameGlobal - segOrigin;
const endFrame = endFrameGlobal - segOrigin;
const groupFrames = group.reduce((sum, it) => sum + Number(it.frames), 0);
if (endFrame - startFrame !== groupFrames) fail(`批次幀數不一致：全片 ${startFrameGlobal}..${endFrameGlobal} → 段內 ${startFrame}..${endFrame} vs 合計 ${groupFrames}`);

// ── 狀態鎖：多個批次進程並行時，回寫 shotQueue.json 必須串行化＋重讀合併 ──
const sleepSync = (ms) => { try { Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms); } catch { /* ignore */ } };
function withStateLock(fn) {
  const lockFile = join(videoDir, 'shotQueue.lock');
  const deadline = Date.now() + 180000;
  let fd = null;
  while (Date.now() < deadline) {
    try { fd = openSync(lockFile, 'wx'); break; }
    catch { sleepSync(300); }
  }
  if (fd === null) fail(`取得 shotQueue 寫入鎖逾時：${lockFile}`);
  try { return fn(); }
  finally {
    try { closeSync(fd); } catch { /* ignore */ }
    try { rmSync(lockFile, { force: true }); } catch { /* ignore */ }
  }
}
function markRunning(codesList, jobId) {
  withStateLock(() => {
    const fresh = loadQueueState(branch, { create: false });
    for (const c of codesList) {
      const it = fresh.items.find((x) => x.code === c);
      if (!it) continue;
      it.stages.second.status = 'running';
      it.stages.second.jobId = jobId || it.stages.second.jobId || null;
    }
    saveQueueState(branch, fresh);
  });
}

// 把一個批次 job 的成片按各鏡 frames 切開、複製成正式二采檔、回寫 shotQueue
function splitAndCommit(saved, jobId) {
  const savedFrames = probeFrameCount(saved);
  if (Number.isFinite(savedFrames) && savedFrames !== groupFrames) fail(`批次輸出 ${savedFrames} 幀 ≠ 預期 ${groupFrames} 幀；拒絕交付`);

  const tmpDir = join(videoDir, 'segments', '_split', `${segId}_second_${tag}_${Date.now()}`);
  mkdirSync(tmpDir, { recursive: true });
  const outFiles = group.map((it) => join(tmpDir, `${it.code}.mp4`));
  splitVideoByFrames(saved, group, outFiles);

  const results = [];
  for (let i = 0; i < group.length; i += 1) {
    const it = group[i];
    const outFile = expectedStageFile(videoDir, it.code, 'second');
    mkdirSync(dirname(outFile), { recursive: true });
    copyFileSync(outFiles[i], outFile);
    const frames = probeFrameCount(outFile);
    if (Number.isFinite(frames) && frames !== Number(it.frames)) fail(`${it.code} 二采分鏡檔 ${frames} 幀 ≠ 預期 ${it.frames} 幀`);
    results.push({ code: it.code, outFile, frames: Number.isFinite(frames) ? frames : Number(it.frames) });
  }

  withStateLock(() => {
    const fresh = loadQueueState(branch, { create: false });
    for (const r of results) {
      const it = fresh.items.find((x) => x.code === r.code);
      if (!it) continue;
      it.stages.second = {
        status: 'done',
        jobId: jobId || null,
        segmentJobId: jobId || null,
        origin: 'segmentJob',
        file: r.outFile,
        frames: r.frames,
        sourceJobId: null,
        audit: { status: 'pending', dir: auditDirFor(branch, r.code, 'second'), finishedAt: null },
        history: Array.isArray(it.stages.second?.history) ? it.stages.second.history : [],
        finishedAt: nowIso(),
        anchorFirst: null,
        anchorLast: null,
      };
    }
    const segState = fresh.segmentStages?.[segId]?.second;
    if (segState) {
      segState.status = 'mixed';
      segState.shotCodes = [...new Set([...(segState.shotCodes || []), ...results.map((g) => g.code)])];
    }
    saveQueueState(branch, fresh);
  });
  for (const r of results) log(`${r.code} 二采完成 → ${r.outFile}`);
  log(`批次 ${tag} 完成：job ${jobId || '?'}｜${results.map((g) => g.code).join('、')}（已回寫 shotQueue.json）`);
}

async function waitJob(jobId) {
  const deadline = Date.now() + 12 * 3600 * 1000;
  let last = '';
  while (Date.now() < deadline) {
    let payload = null;
    try { payload = await (await fetch(`${TELA_BASE}/api/jobs`)).json(); } catch { /* 服務重啟中，等 */ }
    const j = payload?.jobs?.find((x) => x.id === jobId || (jobId && x.id.startsWith(jobId)));
    if (j && ['completed', 'failed', 'cancelled'].includes(j.status)) return j;
    const p = j ? `${j.status} ${j.progress || 0}%` : '尚未出現在佇列';
    if (p !== last) { log(`等待 job ${jobId.slice(0, 8)}：${p}`); last = p; }
    await new Promise((r) => setTimeout(r, 10000));
  }
  fail(`等待 job ${jobId} 逾時（12 小時）`);
}

// ── 接手模式：job 已送出，只等它完成再切鏡回寫 ──
if (jobIdGiven) {
  log(`--jobId 接手：${jobIdGiven}｜${group.map((g) => g.code).join('、')}｜${groupFrames} 幀`);
  markRunning(group.map((g) => g.code), jobIdGiven);
  const job = await waitJob(jobIdGiven);
  if (job.status !== 'completed') fail(`job ${jobIdGiven} 結束狀態 ${job.status}：${job.error || ''}`);
  const saved = job.outputPath;
  if (!saved || !existsSync(saved)) fail(`job 輸出檔不存在：${saved}`);
  splitAndCommit(saved, job.id || jobIdGiven);
  process.exit(0);
}

const master = segmentMasterFile(videoDir, segId, 'first');
if (!existsSync(master)) fail(`找不到段 ${segId} 一采母版：${master}`);
const masterFrames = probeFrameCount(master);
const segTotal = segmentAll.reduce((sum, it) => sum + Number(it.frames), 0);
if (Number.isFinite(masterFrames) && masterFrames !== segTotal) fail(`段 ${segId} 一采母版 ${masterFrames} 幀 ≠ 分鏡合計 ${segTotal} 幀`);

// 逐鏡提示詞與負面詞（超限時只截短通用負面詞表，正向提示詞一律不動）
const shots = group.map((it) => {
  const promptFile = it.promptFile;
  if (!promptFile || !existsSync(promptFile)) fail(`${it.code} 找不到提示詞檔：${promptFile}`);
  const prompt = readFileSync(promptFile, 'utf8').trim();
  let promptNeg;
  const negFile = it.negativePromptFile && existsSync(it.negativePromptFile) ? it.negativePromptFile : null;
  if (negFile) {
    let neg = readFileSync(negFile, 'utf8').trim();
    const allowed = PROMPT_BUDGET - prompt.length;
    if (allowed <= 0) fail(`${it.code} 正向提示詞 ${prompt.length} 字元已超過上限，必須先精簡提示詞`);
    if (neg.length > allowed) {
      neg = neg.slice(0, allowed).replace(/,\s*[^,]*$/, '');
      log(`${it.code} 提示詞 ${prompt.length} + 負面詞超限 → 負面詞截短至 ${neg.length} 字元（總計 ${prompt.length + neg.length}）`);
    } else {
      log(`${it.code} 提示詞 ${prompt.length} + 負面詞 ${neg.length} = ${prompt.length + neg.length}（未超限）`);
    }
    promptNeg = neg;
  }
  const refs = (it.refs || []).map(String);
  for (const f of refs) if (!existsSync(f)) fail(`${it.code} 參考素材不存在：${f}`);
  return {
    code: it.code,
    shotId: it.shotId,
    prompt,
    ...(promptNeg ? { promptNeg } : {}),
    frames: Number(it.frames),
    seed: -1,
    chain: it.chain !== false,
    promptFile,
    refs,
  };
});

const planDir = join(videoDir, 'segments');
mkdirSync(planDir, { recursive: true });
const planFile = join(planDir, `${segId}_second_${tag}.plan.json`);
const plan = {
  segmentId: segId,
  stage: 'second',
  batchTag: tag,
  generatedAt: nowIso(),
  totalFrames: groupFrames,
  totalSec: Number((groupFrames / FPS).toFixed(3)),
  refsMode: 'perShot',
  refs: [],
  shots,
};
writeFileSync(planFile, `${JSON.stringify(plan, null, 2)}\n`, 'utf8');
log(`批次 ${tag}：${group.map((g) => g.code).join('、')}｜${groupFrames} 幀｜來源區間 ${startFrame}–${endFrame}`);

const cutFile = join(videoDir, 'segments', '_split', `${segId}_first_cut_${tag}.mp4`);
mkdirSync(dirname(cutFile), { recursive: true });
log(`切來源：${master} → ${cutFile}（frame ${startFrame}–${endFrame}）`);
const cut = spawnSync('ffmpeg', [
  '-y', '-hide_banner', '-loglevel', 'error', '-i', master,
  '-vf', `trim=start_frame=${startFrame}:end_frame=${endFrame},setpts=PTS-STARTPTS`,
  '-af', `atrim=start=${startFrame / FPS}:end=${endFrame / FPS},asetpts=PTS-STARTPTS`,
  '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '10', '-pix_fmt', 'yuv420p',
  '-c:a', 'aac', '-b:a', '192k', '-movflags', '+faststart', cutFile,
], { encoding: 'utf8', windowsHide: true, maxBuffer: 64 * 1024 * 1024 });
if (cut.status !== 0) fail(`切來源失敗：${(cut.stderr || '').slice(-500)}`);
const cutFrames = probeFrameCount(cutFile);
if (Number.isFinite(cutFrames) && cutFrames !== groupFrames) fail(`切出片段 ${cutFrames} 幀 ≠ 預期 ${groupFrames} 幀`);

if (args.dryRun) { log('--dryRun：只寫出計畫與切檔，不送出 job'); process.exit(0); }

const telaScript = join(T007_SCRIPTS, 'telaGenerate.mjs');
const genArgs = [
  telaScript, '二采', '--folder', branch, '--source', cutFile, '--shotsFile', planFile,
  '--scene', String(args.scene || 'balanced'), '--noAutoAudit',
];
log('送出二采批次 job…');
markRunning(group.map((g) => g.code), null);
const run = spawnSync(process.execPath, genArgs, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true, maxBuffer: 64 * 1024 * 1024 });
if (run.stdout) process.stdout.write(run.stdout);
if (run.stderr) process.stderr.write(run.stderr);
if (run.status !== 0) fail(`telaGenerate 二采 執行失敗（exit ${run.status}）`);
const parsed = parseGenOutput(run.stdout);
let saved = parsed.saved && existsSync(parsed.saved) ? parsed.saved : undefined;
if (!saved && parsed.jobId) {
  const guess = join(videoDir, `${parsed.jobId}.mp4`);
  if (existsSync(guess)) saved = guess;
}
if (!saved && parsed.outputPath && existsSync(parsed.outputPath)) saved = parsed.outputPath;
if (!saved) fail('telaGenerate 完成但找不到輸出檔案');

splitAndCommit(saved, parsed.jobId || null);
