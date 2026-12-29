#!/usr/bin/env node
// T-telaPipeline／shotLabelPreview.mjs（2026-12-30 用戶定）— 帶鏡號審閱副本（只加在交付副本，不改母版）
// 用法：
//   node shotLabelPreview.mjs --folder "<分支目錄>" --stage first|second|upscale|final [--force]
// 產物：
//   first／second／upscale → <branch>\T-007\delivery\master_<stage>_labeled.mp4（＋同名 .json sidecar）
//   final                  → <branch>\T-009\final_master_labeled.mp4（＋同名 .json sidecar）
// 規則：
//   - 所有交付都用帶鏡號副本：畫面左上角燒錄該鏡鏡號（clips[].code，例 A1／A8B），時長＝該鏡完整區間。
//   - 真正母版 master_*.mp4／T-009\final_master.mp4 保持乾淨；二采／超分來源（段母版 A_first.mp4／A_second.mp4）不受影響。
//   - 每個鏡頭邊界按 T-007\masters\master_<stage>.json 的 clips[].frames 累加（frame-exact，含首尾錨清理後同幀數）。
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, renameSync, statSync, unlinkSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { fileSha256, nowIso, probeMedia } from './shotPlanLib.mjs';

void dirname; void fileURLToPath;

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
function fail(message) { console.error(`[shotLabel] ${message}`); process.exit(1); }

const args = parseArgs(process.argv.slice(2));
const folder = args.folder || args.branch;
const stage = String(args.stage || '').trim().toLowerCase();
if (!folder) fail('缺少 --folder "<分支目錄>"');
if (!['first', 'second', 'upscale', 'final'].includes(stage)) fail('--stage 必須是 first／second／upscale／final');

const branch = resolve(String(folder));
const t7 = join(branch, 'T-007');
const t9 = join(branch, 'T-009');
const source = stage === 'final' ? join(t9, 'final_master.mp4') : join(t7, `master_${stage}.mp4`);
const reportFile = stage === 'final' ? join(t7, 'masters', 'master_upscale.json') : join(t7, 'masters', `master_${stage}.json`);
const outDir = stage === 'final' ? t9 : join(t7, 'delivery');
const base = stage === 'final' ? 'final_master_labeled' : `master_${stage}_labeled`;
const outFile = join(outDir, `${base}.mp4`);
const metaFile = join(outDir, `${base}.json`);

if (!existsSync(source)) fail(`找不到母版：${source}（先 shotConcat／T-009 產出母版）`);
if (!existsSync(reportFile)) fail(`找不到母版拼接報告：${reportFile}（先跑 shotConcat --stage <stage> --segment all）`);
let report;
try { report = JSON.parse(readFileSync(reportFile, 'utf8')); } catch { fail(`母版拼接報告無法解析：${reportFile}`); }
const clips = Array.isArray(report.clips) ? report.clips : [];
if (!clips.length) fail(`母版拼接報告沒有 clips：${reportFile}`);
const srcMedia = probeMedia(source);
if (!srcMedia || !Number.isFinite(srcMedia.frames) || srcMedia.frames < 1) fail(`無法 probe 母版：${source}`);
const sumFrames = clips.reduce((sum, c) => sum + Number(c.frames || 0), 0);
if (sumFrames !== srcMedia.frames) {
  fail(`報告 clips 合計 ${sumFrames} 幀 ≠ 母版 ${srcMedia.frames} 幀（${source}）；請先重新 shotConcat --stage ${stage === 'final' ? 'upscale' : stage} --segment all`);
}
const srcSha = fileSha256(source);
// 已是最新（source sha 與副本 sha 都對得上）→ 直接沿用，除非 --force
if (!args.force && existsSync(outFile) && existsSync(metaFile)) {
  try {
    const old = JSON.parse(readFileSync(metaFile, 'utf8'));
    if (old.sourceSha256 === srcSha && old.outputSha256 === fileSha256(outFile)) {
      console.log(`[shotLabel] 已是最新：${outFile}`);
      process.exit(0);
    }
  } catch { /* 舊 meta 壞掉就重做 */ }
}

// 字體：優先用 Arial Bold（鏡號只有英數）；可用環境變數 TELA_LABEL_FONT 覆蓋
const fontCandidates = [
  process.env.TELA_LABEL_FONT,
  'C:\\Windows\\Fonts\\arialbd.ttf',
  'C:\\Windows\\Fonts\\msyhbd.ttc',
  'C:\\Windows\\Fonts\\simhei.ttf',
].filter(Boolean);
const font = fontCandidates.find((f) => existsSync(f));
if (!font) fail('找不到字體（可用環境變數 TELA_LABEL_FONT 指定 .ttf/.ttc）');

const W = srcMedia.width;
const H = srcMedia.height;
const fontSize = Math.max(22, Math.round(H * 0.06));
const marginX = Math.max(10, Math.round(W * 0.022));
const marginY = Math.max(10, Math.round(H * 0.03));
const border = Math.max(4, Math.round(fontSize * 0.28));
const fontEsc = font.replace(/\\/g, '/').replace(/:/g, '\\:');
const filters = [];
const labelClips = [];
let start = 0;
for (const c of clips) {
  const frames = Number(c.frames);
  if (!Number.isFinite(frames) || frames <= 0) fail(`clips[] frames 無效：${JSON.stringify(c)}`);
  const code = String(c.code || '').trim();
  if (!code) fail('clips[] 有鏡頭缺少 code');
  const end = start + frames - 1;
  const safe = code.replace(/\\/g, '\\\\').replace(/:/g, '\\:').replace(/'/g, '’');
  filters.push(`drawtext=fontfile='${fontEsc}':text='${safe}':fontsize=${fontSize}:fontcolor=white:box=1:boxcolor=black@0.55:boxborderw=${border}:x=${marginX}:y=${marginY}:enable='between(n\\,${start}\\,${end})'`);
  labelClips.push({ code, startFrame: start, endFrame: end, frames });
  start = end + 1;
}
if (start !== srcMedia.frames) fail(`clips 合計 ${start} 幀 ≠ 母版 ${srcMedia.frames} 幀`);

mkdirSync(outDir, { recursive: true });
const tmpOut = join(outDir, `${base}.tmp-${process.pid}.mp4`);
const run = spawnSync('ffmpeg', [
  '-y', '-v', 'error', '-i', source,
  '-vf', filters.join(','),
  '-map', '0:v:0', '-map', '0:a?',
  '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '18', '-pix_fmt', 'yuv420p',
  '-c:a', 'copy', '-movflags', '+faststart',
  tmpOut,
], { encoding: 'utf8', windowsHide: true, maxBuffer: 64 * 1024 * 1024 });
if (run.status !== 0 || !existsSync(tmpOut)) {
  try { if (existsSync(tmpOut)) unlinkSync(tmpOut); } catch { /* ignore */ }
  fail(`ffmpeg 帶鏡號編碼失敗：${(run.stderr || run.stdout || '').slice(-600)}`);
}
const outMedia = probeMedia(tmpOut);
if (!outMedia || outMedia.frames !== srcMedia.frames) {
  try { unlinkSync(tmpOut); } catch { /* ignore */ }
  fail(`帶鏡號副本幀數 ${outMedia?.frames ?? '未知'} ≠ 母版 ${srcMedia.frames}`);
}
if (outMedia.width !== srcMedia.width || outMedia.height !== srcMedia.height) {
  try { unlinkSync(tmpOut); } catch { /* ignore */ }
  fail(`帶鏡號副本尺寸 ${outMedia.width}x${outMedia.height} ≠ 母版 ${srcMedia.width}x${srcMedia.height}`);
}
if (srcMedia.hasAudio && (!outMedia.hasAudio || Math.abs(outMedia.audioDuration - srcMedia.audioDuration) > 0.1)) {
  try { unlinkSync(tmpOut); } catch { /* ignore */ }
  fail(`帶鏡號副本音軌時長 ${outMedia.audioDuration?.toFixed(3)}s ≠ 母版 ${srcMedia.audioDuration?.toFixed(3)}s（A/V 漂移）`);
}
if (existsSync(outFile)) { try { unlinkSync(outFile); } catch { /* ignore */ } }
renameSync(tmpOut, outFile);
const outSha = fileSha256(outFile);
const meta = {
  version: 1,
  kind: 'shotLabelPreview',
  stage,
  sourceFile: source,
  sourceSha256: srcSha,
  sourceFrames: srcMedia.frames,
  sourceWidth: srcMedia.width,
  sourceHeight: srcMedia.height,
  sourceHasAudio: srcMedia.hasAudio,
  outputFile: outFile,
  outputSha256: outSha,
  outputFrames: outMedia.frames,
  outputBytes: statSync(outFile).size,
  label: {
    text: 'clips[].code', position: 'top-left',
    font, fontSize, marginX, marginY, boxColor: 'black@0.55', textColor: 'white',
  },
  clips: labelClips,
  generatedAt: nowIso(),
};
writeFileSync(metaFile, `${JSON.stringify(meta, null, 2)}\n`, 'utf8');
console.log(`[shotLabel] ✓ 帶鏡號副本：${outFile}｜${labelClips.length} 鏡｜${outMedia.frames} 幀｜${(statSync(outFile).size / 1048576).toFixed(1)} MB｜sourceSha=${srcSha.slice(0, 12)}…`);
console.log(`[shotLabel] 報告：${metaFile}`);