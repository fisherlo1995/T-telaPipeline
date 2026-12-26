#!/usr/bin/env node
// T-007 逐段成片合成（繁體中文註釋）：
// 讀 segmentQueue.json 的基準段順序與修正段 replaces，依 stage（first／second／upscale）選對應成片，
// 先用修正段覆蓋被取代的時間區間，再合併成整片。
// 用法：node concatSegments.mjs --folder "<分支目錄>" [--stage first|second|upscale] [--outName finalSegments.mp4] [--trimTo 61.1] [--noFixes] [--segments V01,V02,...]
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const STAGE_SUFFIX = { first: '', second: '_second', upscale: '_upscale' };
const STAGE_LABEL = { first: '一采', second: '二采', upscale: '超分' };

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
function fail(message) { console.error(`[concatSegments] ${message}`); process.exit(1); }
function probe(file) {
  const run = spawnSync('ffprobe', ['-v', 'error', '-print_format', 'json', '-show_format', '-show_streams', file], { encoding: 'utf8', windowsHide: true });
  if (run.status !== 0) return null;
  try {
    const data = JSON.parse(run.stdout);
    const video = (data.streams || []).find((s) => s.codec_type === 'video');
    const audio = (data.streams || []).find((s) => s.codec_type === 'audio');
    return {
      duration: Number(data.format?.duration) || 0,
      width: Number(video?.width) || 0,
      height: Number(video?.height) || 0,
      fps: video?.r_frame_rate || '24/1',
      videoFrames: Number(video?.nb_frames) || 0,
      videoDuration: Number(video?.duration) || 0,
      hasAudio: Boolean(audio),
    };
  } catch { return null; }
}

const args = parseArgs(process.argv.slice(2));
const branch = args.folder ? resolve(process.cwd(), String(args.folder)) : undefined;
if (!branch || !existsSync(branch)) fail('缺少或找不到 --folder（分支目錄）');
const videoDir = join(branch, 'T-007');
if (!existsSync(videoDir)) fail(`找不到 ${videoDir}`);
const stage = String(args.stage || 'first');
if (!STAGE_SUFFIX[stage]) fail(`--stage 無效：${stage}（可用 first／second／upscale）`);
const suffix = STAGE_SUFFIX[stage];

// 讀佇列狀態（若有）：取得基準段順序與修正段 replaces
const stateFile = join(videoDir, 'segmentQueue.json');
let state = null;
if (existsSync(stateFile)) {
  try { state = JSON.parse(readFileSync(stateFile, 'utf8')); } catch { state = null; }
}

let baseOrder = [];
let fixes = [];
if (state?.items?.length) {
  const sorted = [...state.items].sort((a, b) => (Number(a.timelineStartSec) || 0) - (Number(b.timelineStartSec) || 0));
  baseOrder = sorted.filter((item) => item.kind !== 'fix').map((item) => item.id);
  fixes = sorted
    .filter((item) => item.kind === 'fix' && item.replaces && !args.noFixes)
    .map((item) => ({
      id: item.id,
      file: join(videoDir, `${item.id}${suffix}.mp4`),
      startSec: Number(item.replaces.startSec),
      endSec: Number(item.replaces.endSec),
      // 修正段內部的裁切起點（秒）：單鏡重抽有前置鋪墊時，可指定從修正段第 N 秒開始取用
      offsetSec: Math.max(0, Number(item.replaces.offsetSec) || 0),
    }))
    .filter((fix) => existsSync(fix.file))
    .sort((a, b) => a.startSec - b.startSec);
}

// 段順序：--segments 優先，其次佇列，其次 T-005 segments，最後目錄內 Vxx.mp4 排序
if (args.segments) baseOrder = String(args.segments).split(',').map((s) => s.trim()).filter(Boolean);
if (!baseOrder.length) {
  const t005Dir = join(branch, 'T-005');
  if (existsSync(t005Dir)) {
    const json = readdirSync(t005Dir).filter((f) => /^videoPrompts.*\.json$/i.test(f)).sort().reverse()[0];
    if (json) {
      try {
        const data = JSON.parse(readFileSync(join(t005Dir, json), 'utf8'));
        baseOrder = [...(data.segments || [])].sort((a, b) => Number(a.startSec) - Number(b.startSec)).map((s) => s.id);
      } catch { /* 忽略解析失敗，改用檔名排序 */ }
    }
  }
}
if (!baseOrder.length) baseOrder = readdirSync(videoDir).filter((f) => /^V\d+\.mp4$/i.test(f)).map((f) => f.replace(/\.mp4$/i, '')).sort();

const baseFiles = baseOrder.map((id) => join(videoDir, `${id}${suffix}.mp4`));
const missing = baseOrder.filter((id, i) => !existsSync(baseFiles[i]));
if (missing.length) fail(`缺少${STAGE_LABEL[stage]}分段成片：${missing.join('、')}（請先逐段生成 --stage ${stage}）`);

const outName = String(args.outName || (stage === 'first' ? 'finalSegments.mp4' : `finalSegments${suffix}.mp4`));
const outPath = join(videoDir, outName.endsWith('.mp4') ? outName : `${outName}.mp4`);
const tempDir = mkdtempSync(join(tmpdir(), 'tela-concat-'));
const trimTo = args.trimTo ? Number(args.trimTo) : undefined;

function runFfmpeg(ffArgs) {
  return spawnSync('ffmpeg', ffArgs, { encoding: 'utf8', windowsHide: true, maxBuffer: 64 * 1024 * 1024 });
}

// 步驟 1：合併基準段成時間軸底片（先嘗試直接複製流，失敗改重新編碼）
function concatBase(outFile) {
  const listFile = join(tempDir, 'baseList.txt');
  writeFileSync(listFile, baseFiles.map((f) => `file '${f.replace(/\\/g, '/').replace(/'/g, "'\\''")}'`).join('\n') + '\n', 'utf8');
  let result = runFfmpeg(['-y', '-v', 'error', '-f', 'concat', '-safe', '0', '-i', listFile, '-c', 'copy', outFile]);
  if (result.status !== 0) {
    console.warn('[concatSegments] 基準段直接複製流失敗，改用重新編碼 ...');
    result = runFfmpeg(['-y', '-v', 'error', '-f', 'concat', '-safe', '0', '-i', listFile, '-c:v', 'libx264', '-preset', 'medium', '-crf', '18', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '192k', outFile]);
  }
  if (result.status !== 0) fail(`基準段合併失敗：${(result.stderr || '').slice(-400)}`);
}

// 步驟 2：以修正段覆蓋對應時間區間（ffmpeg concat filter：保留段與修正段交替串接）
function concatWithFixes() {
  const baseTimeline = join(tempDir, 'baseTimeline.mp4');
  concatBase(baseTimeline);
  const info = probe(baseTimeline);
  if (!info?.duration) fail('無法讀取基準時間軸長度');
  const total = info.duration;
  const parts = [];
  let cursor = 0;
  for (const fix of fixes) {
    const start = Math.max(0, Math.min(fix.startSec, total));
    const end = Math.max(start, Math.min(fix.endSec, total));
    if (start > cursor + 0.01) parts.push({ type: 'keep', start: cursor, end: start });
    if (end > start + 0.01) parts.push({ type: 'fix', file: fix.file, start, end, id: fix.id, offset: fix.offsetSec || 0 });
    cursor = Math.max(cursor, end);
  }
  if (cursor < total - 0.01) parts.push({ type: 'keep', start: cursor, end: total });
  if (!parts.length) fail('修正段區間無效，沒有可合成的片段');

  // 以影格為單位對齊各段長度（避免秒數四捨五入累積造成音畫漂移與修正段位移）
  const fpsNum = (() => {
    const [n, d] = String(info.fps || '24/1').split('/').map(Number);
    return d ? n / d : 24;
  })();
  const toFrame = (sec) => Math.round(sec * fpsNum);
  const inputs = [];
  const filters = [];
  const concatPairs = [];
  for (const [index, part] of parts.entries()) {
    const startFrame = toFrame(part.start);
    const endFrame = toFrame(part.end);
    const lengthFrames = Math.max(1, endFrame - startFrame);
    const lengthSec = (lengthFrames / fpsNum).toFixed(6);
    let offFrames = 0;
    if (part.type === 'keep') {
      // 保留段：從基準時間軸精確定位後再以影格數裁切
      inputs.push('-ss', (startFrame / fpsNum).toFixed(6), '-i', baseTimeline);
    } else {
      // 修正段以無限循環輸入，確保足夠長度後再裁到取代區間影格數
      offFrames = toFrame(part.offset || 0);
      inputs.push('-stream_loop', '-1', '-i', part.file);
    }
    const vLabel = `v${index}`;
    const aLabel = `a${index}`;
    const offSec = (offFrames / fpsNum).toFixed(6);
    filters.push(`[${index}:v]fps=${fpsNum},trim=start_frame=${offFrames}:end_frame=${offFrames + lengthFrames},setpts=PTS-STARTPTS,scale=${info.width}:${info.height}[${vLabel}]`);
    filters.push(`[${index}:a]asetpts=PTS-STARTPTS,atrim=start=${offSec}:duration=${lengthSec},asetpts=PTS-STARTPTS[${aLabel}]`);
    concatPairs.push(`[${vLabel}][${aLabel}]`);
  }
  const filterComplex = `${filters.join(';')};${concatPairs.join('')}concat=n=${parts.length}:v=1:a=1[vout][aout]`;
  const ffArgs = [
    '-y', '-v', 'error', ...inputs,
    '-filter_complex', filterComplex,
    '-map', '[vout]', '-map', '[aout]',
    '-c:v', 'libx264', '-preset', 'medium', '-crf', '18', '-pix_fmt', 'yuv420p',
    '-c:a', 'aac', '-b:a', '192k',
    ...(trimTo ? ['-t', String(trimTo)] : []),
    outPath,
  ];
  const result = runFfmpeg(ffArgs);
  if (result.status !== 0) fail(`修正段替換合成失敗：${(result.stderr || '').slice(-600)}`);
  console.log(`[concatSegments] 已套用 ${fixes.length} 個修正段（${fixes.map((f) => `${f.id} 取代 ${f.startSec}–${f.endSec}s`).join('、')}）`);
}

// 步驟 2（無修正段）：影格精準拼接（每段依影格數裁切、音訊裁到同影格長度後再 concat filter 重編碼）。
// 不可用 concat demuxer + -c copy：各段 AAC 音訊比影像長約 0.02s，demuxer 以容器長度位移下一段，
// 會讓每個接縫多出約 1.5 影格間隔（0.0623s），播放時在分段交界出現卡頓。
function concatFrameExact() {
  const inputs = [];
  const filters = [];
  const pairs = [];
  let totalFrames = 0;
  for (const [index, file] of baseFiles.entries()) {
    const info = probe(file);
    const fpsNum = (() => {
      const [n, d] = String(info?.fps || '24/1').split('/').map(Number);
      return d ? n / d : 24;
    })();
    const frames = info?.videoFrames || Math.round((info?.videoDuration || 0) * fpsNum);
    if (!frames) fail(`無法讀取分段影格數：${file}`);
    const lengthSec = (frames / fpsNum).toFixed(6);
    inputs.push('-i', file);
    filters.push(`[${index}:v]fps=${fpsNum},trim=start_frame=0:end_frame=${frames},setpts=PTS-STARTPTS[v${index}]`);
    filters.push(`[${index}:a]asetpts=PTS-STARTPTS,atrim=start=0:duration=${lengthSec},asetpts=PTS-STARTPTS[a${index}]`);
    pairs.push(`[v${index}][a${index}]`);
    totalFrames += frames;
  }
  const filterComplex = `${filters.join(';')};${pairs.join('')}concat=n=${baseFiles.length}:v=1:a=1[vout][aout]`;
  const ffArgs = [
    '-y', '-v', 'error', ...inputs,
    '-filter_complex', filterComplex,
    '-map', '[vout]', '-map', '[aout]',
    '-c:v', 'libx264', '-preset', 'medium', '-crf', '18', '-pix_fmt', 'yuv420p',
    '-c:a', 'aac', '-b:a', '192k',
    ...(trimTo ? ['-t', String(trimTo)] : []),
    outPath,
  ];
  const run = runFfmpeg(ffArgs);
  if (run.status !== 0) fail(`影格精準拼接失敗：${(run.stderr || '').slice(-600)}`);
  console.log(`[concatSegments] 影格精準拼接：${baseFiles.length} 段共 ${totalFrames} 幀（無接縫間隙）`);
}

let result;
if (fixes.length) {
  concatWithFixes();
  result = { status: 0 };
} else {
  concatFrameExact();
  result = { status: 0 };
}
try { rmSync(tempDir, { recursive: true, force: true }); } catch { /* 忽略清理失敗 */ }
console.log(`[concatSegments] 已合併 ${baseOrder.length} 段（${STAGE_LABEL[stage]}：${baseOrder.join(' → ')}）→ ${outPath}`);
