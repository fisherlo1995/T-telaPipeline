#!/usr/bin/env node
// T-007 逐鏡幀精準拼接（繁體中文註釋）：與 TELA --shots 一致——各鏡整段首尾相加、0 幀重疊、不丟幀、不 crossfade。
// 每個鏡頭檔案為完整 17k+5 幀（A1.mp4、A1_second.mp4、A1_upscale.mp4…）；本腳本按佇列順序直接 concat，
// 並驗證總幀數 = Σ 各鏡 frames；只替換問題鏡時，佇列已更新該鏡檔案，重跑本腳本即可重建母版（或 --replace 預覽）。
// 用法：
//   node shotConcat.mjs --folder "<分支目錄>" --stage first|second|upscale [--segment A|B|all]
//   node shotConcat.mjs --folder "<分支目錄>" --stage first --replace A5=<新片段.mp4> [--outName A_first_fix]
// 2026-12-30 用戶定：--segment all 拼完全片母版後自動生成「帶鏡號審閱副本」T-007\delivery\master_<stage>_labeled.mp4；
//   只係交付副本，母版 master_<stage>.mp4 保持乾淨（二采／超分來源＝段母版 A_first.mp4／A_second.mp4 不變）；--noLabelPreview 可停用。
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  STAGES, STAGE_LABEL, loadQueueState, probeMedia, extractFirstFrame, extractLastFrame, nowIso,
} from './shotPlanLib.mjs';
import { evaluateStoryboardCoverage } from './storyboardCoverageCheck.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));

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
function fail(message) { console.error(`[shotConcat] ${message}`); process.exit(1); }
function run(cmd, args, opts = {}) {
  const result = spawnSync(cmd, args, { encoding: 'utf8', windowsHide: true, maxBuffer: 64 * 1024 * 1024, ...opts });
  if (result.status !== 0) throw new Error(`${cmd} 失敗：${(result.stderr || result.stdout || '').slice(-600)}`);
  return result;
}

// ── 拼接去跳幀（2026-12-24 用戶要求）────────────────────────────────────────
// 成因：單鏡重抽若用錨點（--firstFrame 上一鏡尾幀／--lastFrame 下一鏡首幀），TELA 會把錨點畫面寫進
// 本鏡開頭或末尾 1–3 幀；拼接後該鏡開頭閃出上一鏡角色、或末尾閃出下一鏡場景再硬切，肉眼即「跳幀／角色場景漂移」。
// 拼接時自動偵測首錨（開頭）與尾錨（末尾），以「凍結相鄰真實格」補回相同幀數（不改總幀數、時間軸、音軌）。
// 2026-12-28 r46：舊 storyboard job chain=true 實測除 1–3 幀外，最長可達 8 幀（如 B8 首 8 幀仍係上一鏡周瑜，第 9 幀先切諸葛亮）；
// 正常一采改用逐鏡 chain=false 後唔會再有首錨，但舊片段／單鏡重抽仍要清到 8 幀。超過 8 幀通常係整段跨鏡 morph，應返去 chain=false 重抽而唔係硬清。
const TAIL_ANCHOR_MAX_FRAMES = 3;
const HEAD_ANCHOR_MAX_FRAMES = 8;
function decodeGrayFrames(file, w = 64, h = 36) {
  const r = spawnSync('ffmpeg', ['-v', 'error', '-i', file, '-vf', `scale=${w}:${h}:flags=area,format=gray`, '-fps_mode', 'passthrough', '-f', 'rawvideo', '-'], { windowsHide: true, maxBuffer: 64 * 1024 * 1024 });
  if (r.status !== 0 || !r.stdout || !r.stdout.length) return null;
  const size = w * h;
  const count = Math.floor(r.stdout.length / size);
  if (!count) return null;
  const frames = [];
  for (let i = 0; i < count; i += 1) frames.push(r.stdout.subarray(i * size, (i + 1) * size));
  return frames;
}
function frameMad(a, b) {
  let s = 0;
  for (let i = 0; i < a.length; i += 1) s += Math.abs(a[i] - b[i]);
  return s / a.length;
}
function median(values) {
  if (!values.length) return 0;
  const s = [...values].sort((x, y) => x - y);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}
// 回傳 { tail, cutDiff, tailToNext }：tail＝本鏡最後幾幀其實是下一鏡畫面（0＝正常）
function detectTailAnchorJump(frames, nextFirst) {
  const F = frames.length;
  if (!nextFirst || F < 8) return { tail: 0 };
  const diffs = [];
  for (let k = 1; k < F; k += 1) diffs.push(frameMad(frames[k - 1], frames[k]));
  // 基線取本鏡前半／中段（排除最後 5 個轉換）的中位數，避免把正常運鏡節奏誤判為跳變
  const baseline = median(diffs.slice(0, Math.max(0, diffs.length - 5)));
  // 基線門檻放寬至 2 倍：跑步／運鏡鏡頭本身動態大（如 A12 中位數 8.8），但尾錨的「整格換場景」仍達 ~28
  const cutThreshold = Math.max(10, baseline * 2.2 + 3);
  let best = { tail: 0 };
  for (let tail = 1; tail <= Math.min(TAIL_ANCHOR_MAX_FRAMES, F - 6); tail += 1) {
    const cut = F - tail; // 第一個尾錨幀索引；cut-1 → cut 為硬跳變
    const cutDiff = diffs[cut - 1];
    if (cutDiff < cutThreshold) continue;
    let stable = true;
    for (let k = cut + 1; k < F; k += 1) {
      if (frameMad(frames[k - 1], frames[k]) > Math.max(8, cutDiff * 0.4)) { stable = false; break; }
    }
    if (!stable) continue;
    const tailToNext = frameMad(frames[F - 1], nextFirst);
    const prevToNext = frameMad(frames[cut - 1], nextFirst);
    if (tailToNext < cutThreshold && tailToNext < prevToNext * 0.65) best = { tail, cutDiff, tailToNext };
  }
  return best;
}
// 回傳 { head, cutDiff, headToPrev, contentToPrev }：head＝本鏡開頭幾幀其實是上一鏡畫面（0＝正常）
function detectHeadAnchorJump(frames, prevLast) {
  const F = frames.length;
  if (!prevLast || F < 8) return { head: 0 };
  const diffs = [];
  for (let k = 1; k < F; k += 1) diffs.push(frameMad(frames[k - 1], frames[k]));
  // 基線取正式內容段（跳過開頭 3 個轉換）中位數，避免把跑步／運鏡鏡頭自身的大動態誤判
  const baseline = median(diffs.slice(3, Math.min(diffs.length, 18)));
  const cutThreshold = Math.max(10, baseline * 2.2 + 3);
  let best = { head: 0 };
  for (let head = 1; head <= Math.min(HEAD_ANCHOR_MAX_FRAMES, F - 6); head += 1) {
    const cutDiff = diffs[head - 1]; // 最後一個首錨幀 → 真正內容第一幀的硬跳變
    if (cutDiff < cutThreshold) continue;
    let stable = true;
    for (let k = 1; k < head; k += 1) {
      if (diffs[k - 1] > Math.max(8, cutDiff * 0.35)) { stable = false; break; }
    }
    if (!stable) continue;
    const headToPrev = frameMad(frames[0], prevLast);
    const lastHeadToPrev = frameMad(frames[head - 1], prevLast);
    const contentToPrev = frameMad(frames[head], prevLast);
    // 首錨格必須明顯更像上一鏡尾幀（且與真正內容第一幀差很大），才判定為首錨 bleed
    if (headToPrev < cutThreshold * 0.8 && headToPrev < contentToPrev * 0.6
        && lastHeadToPrev < contentToPrev * 0.6 && headToPrev < cutDiff * 0.55) {
      best = { head, cutDiff, headToPrev, contentToPrev };
    }
  }
  return best;
}
// 去首錨／尾錨：單次重編碼，先移除開頭 headFrames 再 clone 第一格補回；再移除末尾 tailFrames 再 clone 最後一格補回
function cleanAnchorClip(srcFile, outFile, headFrames, tailFrames, totalFrames) {
  const filters = [];
  if (headFrames > 0) filters.push(`trim=start_frame=${headFrames},setpts=PTS-STARTPTS,tpad=start_mode=clone:start=${headFrames}`);
  if (tailFrames > 0) filters.push(`trim=end_frame=${totalFrames - tailFrames},setpts=PTS-STARTPTS,tpad=stop_mode=clone:stop=${tailFrames}`);
  filters.push('format=yuv420p');
  run('ffmpeg', ['-y', '-v', 'error', '-i', srcFile, '-filter_complex',
    `[0:v]${filters.join(',')}[v]`,
    '-map', '[v]', '-map', '0:a?', '-c:v', 'libx264', '-preset', 'medium', '-crf', '16', '-r', '24',
    '-c:a', 'copy', '-movflags', '+faststart', outFile]);
  const cleaned = probeMedia(outFile);
  if (!cleaned || (Number.isFinite(cleaned.frames) && cleaned.frames !== totalFrames)) {
    throw new Error(`去跳幀凍結處理失敗（${outFile}）：輸出 ${cleaned?.frames ?? '未知'} 幀 ≠ 原 ${totalFrames} 幀`);
  }
  return cleaned;
}

const args = parseArgs(process.argv.slice(2));
if (args.help) {
  console.log('用法：node shotConcat.mjs --folder "<分支目錄>" --stage <first|second|upscale> [--segment A|B|all] [--replace A5=<mp4>,A9=<mp4>] [--outName <名稱>] [--allowPending] [--noVerify] [--noBoundary] [--noTailClean] [--noHeadClean] [--reencode]');
  console.log('預設自動偵測並清除鏡頭開頭「上一鏡尾幀首錨」與末尾「下一鏡首幀尾錨」跳幀（以凍結相鄰真實格補回相同幀數，不改總幀數／音軌）；--noHeadClean／--noTailClean 可停用。');
  process.exit(0);
}
const branch = args.folder ? resolve(process.cwd(), String(args.folder)) : undefined;
if (!branch || !existsSync(branch)) fail('缺少或找不到 --folder（分支目錄）');
const stage = String(args.stage || '');
if (!STAGES.includes(stage)) fail(`--stage 無效：${stage}（可用 first／second／upscale）`);
const videoDir = join(branch, 'T-007');
const state = loadQueueState(branch, { create: false });
const segmentArg = String(args.segment || 'all').toUpperCase();
const replaceMap = new Map();
for (const entry of String(args.replace || '').split(',').map((s) => s.trim()).filter(Boolean)) {
  const eq = entry.indexOf('=');
  if (eq <= 0) fail(`--replace 格式錯誤：${entry}（例：A5=<新片段.mp4>）`);
  const code = entry.slice(0, eq).trim();
  const file = resolve(process.cwd(), entry.slice(eq + 1).trim());
  if (!existsSync(file)) fail(`--replace 找不到檔案：${file}`);
  replaceMap.set(code, file);
}

const selected = state.items.filter((it) => segmentArg === 'ALL' || it.segmentId.toUpperCase() === segmentArg);
if (!selected.length) fail(`找不到分段 ${args.segment} 的鏡（可用：${[...new Set(state.items.map((it) => it.segmentId))].join('、')}）`);
// 目標分鏡全集覆蓋硬閘（2026-12-28 用戶定）：全片母版拼接前必須核 T-003 全部鏡 → 白模 spec／clips／whitebox_master → 提示詞 → shotQueue；
// 少一鏡（例 r15 漏掉 SH08–SH12 充電器內部 5 鏡）即 FAIL，不得拼出一支「自洽但缺段」的母版。--allowPending／--replace 預覽除外。
const strictCoverage = segmentArg === 'ALL' && !args.allowPending && !replaceMap.size;
// 2026-12-30 用戶定（白模閘定位修正）：白模 blocking／transition 審計屬「生成前」硬閘——未 PASS 不得派 TELA 生成；
// 但某階段已經用戶 approve（approvals[stage].approvedAt 存在）時，重拼該階段母版只是復原既有成果，
// 不得再因事後補審白模 FAIL 而卡死（外星人被此閘擋住重拼一整晚）。此時白模閘降級為警告並記入報告。
const stageApproved = Boolean(state.approvals && state.approvals[stage] && state.approvals[stage].approvedAt);
if (strictCoverage) {
  const cov = evaluateStoryboardCoverage(branch, { stage, scope: 'production', write: true, skipWhitebox: stage !== 'first' || stageApproved });
  if (cov.overall !== 'PASS') {
    fail(`目標分鏡全集覆蓋硬閘 FAIL（拼接前，見 T-008/storyboardCoverage_${stage}.json）：\n  - ${cov.fails.join('\n  - ')}`);
  }
  if (stage === 'first' && stageApproved) {
    try {
      const wbCov = evaluateStoryboardCoverage(branch, { stage, scope: 'whitebox', write: false, skipWhitebox: false });
      if (wbCov.overall !== 'PASS') {
        console.log(`[shotConcat] ⚠ 白模審計未 PASS，但 ${stage} 階段已 approve（${state.approvals[stage].approvedAt}）→ 只警告、不阻斷母版重拼；白模 FAIL 仍記錄於 T-008/storyboardCoverage_whitebox.json`);
      }
    } catch { /* 白模覆蓋檢查失敗不影響已 approve 階段的母版重拼 */ }
  }
  const wbInfo = stage === 'first' ? `；白模 ${cov.whitebox.total} 鏡／${cov.whitebox.expectedFrames} 幀${stageApproved ? '（階段已 approve，白模閘降級為警告）' : ''}` : '；白模（二采／超分不檢）';
  console.log(`[shotConcat] 目標分鏡全集覆蓋硬閘：PASS（${cov.storyboard.total}/${cov.storyboard.total} 鏡${wbInfo}；shotQueue ${cov.queue.total} 鏡；提示詞 ${cov.prompts.checked} 份）`);
}

const clips = [];
const problems = [];
for (const item of selected) {
  const stageInfo = item.stages[stage];
  const replaced = replaceMap.has(item.code);
  const file = replaced ? replaceMap.get(item.code) : stageInfo.file;
  if (!file || !existsSync(file)) {
    problems.push(`${item.code} 找不到 ${STAGE_LABEL[stage]} 成片（${replaced ? 'replace' : stageInfo.status}）`);
    continue;
  }
  if (!replaced && stageInfo.status !== 'done' && !args.allowPending) {
    problems.push(`${item.code} ${STAGE_LABEL[stage]} 未完成（status=${stageInfo.status}）；可加 --allowPending 僅供預覽或 --replace 指定`);
  }
  if (!replaced && !args.skipAuditGate && !args.allowPending) {
    const dir = join(branch, 'T-008', 'shots', `${item.code}${stage === 'first' ? '' : stage === 'second' ? '_second' : '_upscale'}`);
    const findings = join(dir, 'auditFindings.json');
    if (!existsSync(findings)) problems.push(`${item.code} ${STAGE_LABEL[stage]} 尚無 T-008 審計結論（auditFindings.json）`);
    else {
      try {
        const verdict = String(JSON.parse(readFileSync(findings, 'utf8')).verdict || '');
        if (!/PASS/i.test(verdict) || /FAIL/i.test(verdict)) problems.push(`${item.code} ${STAGE_LABEL[stage]} 審計未通過（${verdict || '無 verdict'}）`);
      } catch { problems.push(`${item.code} ${STAGE_LABEL[stage]} auditFindings.json 無法解析`); }
    }
    // 2026-12-25 審計完整性硬閘（用戶要求：審計不能輕易 PASS、不能跳過）：auditIntegrity_<stage>.json 必須存在、
    // overall=PASS、涵蓋此鏡且紀錄的成片 sha256 與當前檔案一致（換片即失效，防舊審計沿用）。
    const integFile = join(branch, 'T-008', `auditIntegrity_${stage}.json`);
    if (!existsSync(integFile)) problems.push(`${item.code} 缺少 T-008 審計完整性硬閘（T-008/auditIntegrity_${stage}.json）→ 先跑 T-telaPipeline/scripts/auditIntegrityCheck.mjs --folder "<分支目錄>" --stage ${stage}`);
    else {
      try {
        const integ = JSON.parse(readFileSync(integFile, 'utf8'));
        const rec = (integ.shots || []).find((s) => s.code === item.code);
        const sha = createHash('sha256').update(readFileSync(file)).digest('hex');
        // 2026-12-31：改大小寫不敏感＋排除 FAIL（舊寫法嚴格等於 'PASS'，報告一旦寫成 pass／PASS␣
        // 就當 FAIL，會同「overall=PASS」自相矛盾，令人以為審計未過）。
        const overallOk = /PASS/i.test(String(integ.overall || '')) && !/FAIL/i.test(String(integ.overall || ''));
        const recOk = rec && /PASS/i.test(String(rec.verdict || '')) && !/FAIL/i.test(String(rec.verdict || ''));
        if (!overallOk || !recOk) problems.push(`${item.code} 審計完整性硬閘 FAIL（auditIntegrity overall=${integ.overall || '空'}${rec ? `／shot verdict=${rec.verdict || '空'}` : '／報告無此鏡'}${rec && rec.fails && rec.fails.length ? `；${rec.fails.slice(0, 3).join('；')}` : ''}）`);
        else if (String(rec.videoSha256 || '').toLowerCase() !== sha) problems.push(`${item.code} 審計完整性紀錄的成片 sha256 與當前檔案不符（重抽後未重審）`);
      } catch { problems.push(`${item.code} auditIntegrity_${stage}.json 無法解析`); }
    }
  }
  const media = probeMedia(file);
  if (!media) { problems.push(`${item.code} 無法 probe：${file}`); continue; }
  // 2026-12-31 用戶最終定案：幀數差（超分尾部截斷、按比例貼合後個別鏡 ±1～2 幀等）係 T-008 審計嘅事，
  // 唔可以阻母版拼接／交付。逐鏡以檔案實測幀數拼接（frame-exact 對實際內容），差額只記 log。
  const clipFrames = Number.isFinite(media.frames) && media.frames > 0 ? media.frames : Number(item.frames);
  if (clipFrames !== Number(item.frames)) {
    console.log(`[shotConcat] ${item.code} 檔案 ${clipFrames} 幀 ≠ 佇列分鏡 ${item.frames} 幀（差 ${clipFrames - item.frames}）→ 照拼接（以實測幀數計），幀數差交 T-008 審計判`);
  }
  clips.push({ code: item.code, shotId: item.shotId, file, frames: clipFrames, media, replaced });
}
if (problems.length) {
  fail(`拼接前檢查失敗：\n  - ${problems.join('\n  - ')}`);
}

const expectedFrames = clips.reduce((sum, c) => sum + c.frames, 0);
const dims = new Set(clips.map((c) => `${c.media.width}x${c.media.height}`));
const fpsSet = new Set(clips.map((c) => c.media.fps));
const audioFlags = clips.every((c) => c.media.hasAudio);
if (dims.size > 1 || fpsSet.size > 1) {
  fail(`各鏡尺寸/幀率不一致，無法直接拼接：${[...dims].join(',')}／${[...fpsSet].join(',')}（請確認同一階段、同一 --aspect/--mp 設定）`);
}

let baseName = args.outName ? String(args.outName) : (segmentArg === 'ALL' ? `master_${stage}` : `${segmentArg}_${stage}`);
if (replaceMap.size && !args.outName) baseName = `${baseName}_subshotfix`;
let outName = baseName;
if (!args.outName) {
  let n = 1;
  while (existsSync(join(videoDir, `${outName}.mp4`)) && replaceMap.size) outName = `${baseName}_${++n}`;
}
const outVideo = join(videoDir, `${outName}.mp4`);
const mastersDir = join(videoDir, 'masters');
mkdirSync(mastersDir, { recursive: true });
const reportFile = join(mastersDir, `${outName}.json`);

const tempDir = mkdtempSync(join(tmpdir(), 'telaShotConcat-'));
let actualFrames = NaN;
let decodedAudioSecActual = NaN;
let modeUsed = 'copy';
let expectedSec = 0;
let prepared = clips;
const headCleanNotes = [];
const tailCleanNotes = [];
try {
  // 去跳幀（預設開啟）：偵測每鏡開頭「上一鏡尾幀首錨」與末尾「下一鏡首幀尾錨」，以凍結相鄰真實格補回同幀數
  const doHead = !args.noHeadClean;
  const doTail = !args.noTailClean;
  if ((doHead || doTail) && clips.length > 1) {
    prepared = [];
    const decoded = clips.map((c) => {
      try { return decodeGrayFrames(c.file); } catch { return null; }
    });
    for (let i = 0; i < clips.length; i += 1) {
      const c = clips[i];
      const frames = decoded[i];
      let file = c.file;
      let headClean = null;
      let tailClean = null;
      try {
        const prevLast = i > 0 && decoded[i - 1] ? decoded[i - 1][decoded[i - 1].length - 1] : null;
        const nextFirst = i + 1 < clips.length && decoded[i + 1] ? decoded[i + 1][0] : null;
        const hd = doHead && frames && prevLast ? detectHeadAnchorJump(frames, prevLast) : { head: 0 };
        const td = doTail && frames && nextFirst ? detectTailAnchorJump(frames, nextFirst) : { tail: 0 };
        if (hd.head > 0 || td.tail > 0) {
          const total = c.frames;
          const cleanFile = join(tempDir, `${c.code}_${stage}_anchorclean.mp4`);
          cleanAnchorClip(c.file, cleanFile, hd.head, td.tail, total);
          file = cleanFile;
          if (hd.head > 0) {
            headClean = {
              removedAnchorFrames: hd.head,
              frozenFromFrame: hd.head + 1,
              cutDiff: Number(hd.cutDiff.toFixed(2)),
              headToPrevMad: Number(hd.headToPrev.toFixed(2)),
              note: `開頭 ${hd.head} 幀為上一鏡尾幀首錨（跳幀）；以第 ${hd.head + 1} 幀凍結補回 ${hd.head} 幀，總幀數不變`,
            };
            headCleanNotes.push(`${c.code} 首錨 ${hd.head} 幀→凍結第 ${hd.head + 1} 幀`);
          }
          if (td.tail > 0) {
            const keep = total - td.tail;
            tailClean = {
              removedAnchorFrames: td.tail,
              frozenFromFrame: keep,
              cutDiff: Number(td.cutDiff.toFixed(2)),
              tailToNextMad: Number(td.tailToNext.toFixed(2)),
              note: `末尾 ${td.tail} 幀為下一鏡首幀尾錨（跳幀）；以第 ${keep} 幀凍結補回 ${td.tail} 幀，總幀數不變`,
            };
            tailCleanNotes.push(`${c.code} 尾錨 ${td.tail} 幀→凍結第 ${keep} 幀`);
          }
        }
      } catch (error) {
        throw new Error(`去跳幀檢查／處理失敗（${c.code}）：${error.message}`);
      }
      prepared.push({ ...c, file, sourceFile: c.file, headClean, tailClean });
    }
  }
  const listFile = join(tempDir, 'concat.txt');
  writeFileSync(listFile, prepared.map((c) => `file '${c.file.replace(/'/g, "'\\''")}'`).join('\n'), 'utf8');
  expectedSec = expectedFrames / 24;
  // 2026-12-24 A/V 同步硬閘：concat -c copy 會把各鏡 AAC 的 priming/padding 逐鏡累加（本例 23 鏡漂移 18.5s），
  // 因此 copy 模式必須同時驗「音軌時長 == 影片時長」，否則改走逐鏡 trim/pad 的精準重新編碼。
  // 2027-01-01 音軌硬閘升級：唔再信容器 duration（唔計 AAC priming/padding 累加），改為解碼 PCM 數實樣本；
  // 逐鏡 AAC priming/padding 累加（30 鏡約 +2.5s）→ copy 模式必然超出 0.05s 容差 → 自動改走逐鏡 atrim + 邊界淡化 + 一次性 AAC。
  const decodedAudioSec = (file) => {
    const r = spawnSync('ffmpeg', ['-v', 'error', '-i', file, '-map', '0:a:0', '-vn', '-ac', '1', '-ar', '48000', '-f', 's16le', '-'], { windowsHide: true, maxBuffer: 256 * 1024 * 1024 });
    if (r.status !== 0 || !r.stdout) return NaN;
    return r.stdout.length / 2 / 48000;
  };
  const audioAligned = (out, file) => {
    if (!audioFlags) return true;
    const dec = file ? decodedAudioSec(file) : NaN;
    return Boolean(out && Number.isFinite(out.audioDuration) && out.audioDuration > 0
      && Number.isFinite(dec) && Math.abs(dec - expectedSec) <= 0.05 && Math.abs(out.duration - expectedSec) <= 0.08);
  };
  const tryCopy = () => {
    run('ffmpeg', ['-y', '-v', 'error', '-f', 'concat', '-safe', '0', '-i', listFile, '-c', 'copy', '-movflags', '+faststart', outVideo]);
    const out = probeMedia(outVideo);
    return Boolean(out && (!Number.isFinite(out.frames) || out.frames === expectedFrames) && audioAligned(out, outVideo));
  };
  let ok = false;
  if (!args.reencode && !audioFlags) {
    try { ok = tryCopy(); } catch { ok = false; }
  }
  if (!ok) {
    // fallback：重新編碼拼接（仍是逐幀順序、0 重疊、不丟幀；音軌無聲時補靜音）
    modeUsed = 'reencode';
    if (audioFlags) {
      // 音軌逐鏡 atrim/apad 至該鏡精確秒數（frames/24）再 concat，確保 0 漂移；影片逐鏡 trim end_frame。
      const inputs = prepared.flatMap((c) => ['-i', c.file]);
      const parts = prepared.map((c, i) => {
        const d = (c.frames / 24).toFixed(6);
        // 每鏡邊界 12ms 淡入淡出（2027-01-01 用戶要求「每一個鏡頭的聲音銜接都要處理」）：避免逐鏡音軌硬接造成 click／突變
        const fadeOutAt = Math.max(0, c.frames / 24 - 0.012).toFixed(6);
        return `[${i}:v]trim=end_frame=${c.frames},setpts=PTS-STARTPTS,fps=24,format=yuv420p[v${i}];[${i}:a]atrim=start=0:end=${d},asetpts=PTS-STARTPTS,aresample=48000:async=1,apad=whole_dur=${d},atrim=start=0:end=${d},afade=t=in:st=0:d=0.012,afade=t=out:st=${fadeOutAt}:d=0.012[a${i}]`;
      }).join(';');
      const concat = prepared.map((_, i) => `[v${i}][a${i}]`).join('') + `concat=n=${prepared.length}:v=1:a=1[v][a]`;
      run('ffmpeg', ['-y', '-v', 'error', ...inputs, '-filter_complex', `${parts};${concat}`,
        '-map', '[v]', '-map', '[a]', '-c:v', 'libx264', '-preset', 'medium', '-crf', '16', '-pix_fmt', 'yuv420p', '-r', '24',
        '-c:a', 'aac', '-b:a', '192k', '-ar', '48000', '-ac', '2', '-movflags', '+faststart', outVideo]);
    } else {
      const filter = prepared.map((_, i) => `[${i}:v]`).join('') + `concat=n=${prepared.length}:v=1:a=0[v]`;
      const inputs = prepared.flatMap((c) => ['-i', c.file]);
      run('ffmpeg', ['-y', '-v', 'error', ...inputs, '-filter_complex', filter, '-map', '[v]',
        '-c:v', 'libx264', '-preset', 'medium', '-crf', '16', '-pix_fmt', 'yuv420p', '-r', '24', '-an', '-movflags', '+faststart', outVideo]);
    }
  }
  const outMedia = probeMedia(outVideo);
  actualFrames = outMedia?.frames;
  if (audioFlags) decodedAudioSecActual = decodedAudioSec(outVideo);
  if (!args.noVerify && actualFrames !== expectedFrames) {
    throw new Error(`拼接後 ${actualFrames} 幀 ≠ 預期 Σ${expectedFrames} 幀（frame-exact 驗證失敗）`);
  }
  if (!args.noVerify && audioFlags && !audioAligned(outMedia, outVideo)) {
    throw new Error(`拼接後解碼音軌 ${Number.isFinite(decodedAudioSecActual) ? decodedAudioSecActual.toFixed(3) : '?'}s／容器 ${outMedia?.audioDuration?.toFixed(3)}s ≠ 影片 ${expectedSec.toFixed(3)}s（A/V 漂移，禁止交付）`);
  }
} catch (error) {
  try { rmSync(tempDir, { recursive: true, force: true }); } catch { /* ignore */ }
  fail(`${error.message}`);
}

// 邊界檢查圖：每對相鄰鏡（左：上一鏡最後一幀 frame N-1；右：下一鏡首幀 frame 0），供確認 TELA 軟錨接縫
const boundaries = [];
if (!args.noBoundary) {
  const boundaryDir = join(branch, 'T-008', 'shots', 'boundaries', stage);
  mkdirSync(boundaryDir, { recursive: true });
  for (let i = 0; i + 1 < prepared.length; i += 1) {
    const a = prepared[i];
    const b = prepared[i + 1];
    const pa = join(tempDir, `${a.code}_last.png`);
    const pb = join(tempDir, `${b.code}_first.png`);
    if (!extractLastFrame(a.file, pa) || !extractFirstFrame(b.file, pb)) continue;
    const png = join(boundaryDir, `${a.code}_${b.code}.png`);
    try {
      run('ffmpeg', ['-y', '-v', 'error', '-i', pa, '-i', pb, '-filter_complex',
        '[0:v]scale=-2:360[a];[1:v]scale=-2:360[b];[a][b]hstack=inputs=2', '-frames:v', '1', '-update', '1', png]);
      boundaries.push({ pair: `${a.code}→${b.code}`, png });
    } catch { /* 邊界圖非阻斷 */ }
  }
}

const outMedia = probeMedia(outVideo);
const report = {
  generatedAt: nowIso(),
  mode: 'perShotConcat',
  stage,
  stageLabel: STAGE_LABEL[stage],
  segment: segmentArg,
  output: outVideo,
  concatMode: modeUsed,
  expectedSec: Number(expectedSec.toFixed(3)),
  outputVideoDurationSec: Number((outMedia?.videoDuration || 0).toFixed(3)),
  outputAudioDurationSec: Number((outMedia?.audioDuration || 0).toFixed(3)),
  decodedAudioDurationSec: Number.isFinite(decodedAudioSecActual) ? Number(decodedAudioSecActual.toFixed(3)) : null,
  audioSeamFadeMs: audioFlags ? 12 : 0,
  overlapFrames: 0,
  expectedFrames,
  actualFrames,
  totalSec: Number((actualFrames / 24).toFixed(3)),
  width: outMedia?.width,
  height: outMedia?.height,
  fps: outMedia?.fps,
  clips: clips.map((c, i) => ({
    code: c.code, shotId: c.shotId, frames: c.frames, replaced: c.replaced, file: c.file,
    ...(prepared[i]?.headClean ? { headClean: prepared[i].headClean } : {}),
    ...(prepared[i]?.tailClean ? { tailClean: prepared[i].tailClean } : {}),
  })),
  headClean: headCleanNotes,
  tailClean: tailCleanNotes,
  boundaries,
};
writeFileSync(reportFile, `${JSON.stringify(report, null, 2)}\n`, 'utf8');
try { rmSync(tempDir, { recursive: true, force: true }); } catch { /* ignore */ }
// 拼後全鏈覆蓋硬閘：報告 clips 鏡序／幀數、實際母版實測幀數必須與目標分鏡全集（含白模全集）逐鏡一致
if (strictCoverage) {
  const cov = evaluateStoryboardCoverage(branch, {
    stage, scope: 'all', write: true, masterFile: outVideo, masterReport: reportFile, skipWhitebox: stage !== 'first' || stageApproved,
  });
  if (cov.overall !== 'PASS') {
    fail(`目標分鏡全集覆蓋硬閘 FAIL（拼接後，見 T-008/storyboardCoverage_${stage}.json）：\n  - ${cov.fails.join('\n  - ')}`);
  }
  console.log(`[shotConcat] 拼後覆蓋硬閘：PASS（母版 ${clips.length} 鏡／${actualFrames} 幀＝目標分鏡 ${cov.storyboard.total} 鏡全集，見 T-008/storyboardCoverage_${stage}.json）`);
}

// 帶鏡號審閱副本（2026-12-30 用戶定）：全片母版（first／second／upscale）拼完後自動生成 delivery\master_<stage>_labeled.mp4；
// 只係交付副本，母版本體保持乾淨（二采／超分來源＝段母版 A_first.mp4／A_second.mp4，不受影響）。
if (segmentArg === 'ALL' && !replaceMap.size && !args.outName && !args.noLabelPreview && !args.allowPending) {
  const labelScript = join(HERE, 'shotLabelPreview.mjs');
  const labelRun = spawnSync(process.execPath, [labelScript, '--folder', branch, '--stage', stage], { encoding: 'utf8', windowsHide: true, maxBuffer: 64 * 1024 * 1024 });
  if (labelRun.status !== 0) fail(`帶鏡號審閱副本生成失敗（shotLabelPreview.mjs）：${(labelRun.stderr || labelRun.stdout || '').slice(-500)}`);
  const labeledFile = join(branch, 'T-007', 'delivery', `master_${stage}_labeled.mp4`);
  report.labeledPreview = { file: labeledFile, meta: join(branch, 'T-007', 'delivery', `master_${stage}_labeled.json`) };
  writeFileSync(reportFile, `${JSON.stringify(report, null, 2)}\n`, 'utf8');
  console.log(`[shotConcat] 帶鏡號交付副本：${labeledFile}（交付／FileBatchUpload 用副本；母版保持乾淨）`);
}

console.log(`[shotConcat] 母版：${outVideo}`);
console.log(`[shotConcat] ${segmentArg === 'ALL' ? '全片' : `段 ${segmentArg}`}｜${STAGE_LABEL[stage]}｜${clips.length} 鏡｜${actualFrames} 幀／${report.totalSec} 秒（Σ 預期 ${expectedFrames} 幀，重疊 0 幀，模式 ${modeUsed}）`);
console.log(`[shotConcat] 報告：${reportFile}${boundaries.length ? `｜邊界圖 ${boundaries.length} 張：${join(branch, 'T-008', 'shots', 'boundaries', stage)}` : ''}`);
console.log(`[shotConcat] 鏡序：${prepared.map((c) => `${c.code}(${c.frames}f)${c.replaced ? '*' : ''}`).join(' + ')}`);
const anchorNotes = [...headCleanNotes, ...tailCleanNotes];
if (anchorNotes.length) console.log(`[shotConcat] 去跳幀（錨點凍結）${anchorNotes.length} 處：${anchorNotes.join('；')}（總幀數不變）`);
else console.log('[shotConcat] 去跳幀檢查：未發現首錨／尾錨跳幀');