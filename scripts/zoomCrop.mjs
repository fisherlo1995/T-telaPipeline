#!/usr/bin/env node
// T-008 抽幀與裁切放大工具（繁體中文註釋）
// 供腳本化執行 ffmpeg 抽幀／裁切／放大。
// 用法：
//   node zoomCrop.mjs --video "<影片路徑>" --time 3.7 --out "<輸出圖路徑>"
//   node zoomCrop.mjs --video "<影片路徑>" --time 3.7 --crop 280:300:330:700 --scale 700:750 --out "<輸出圖路徑>"
import { spawnSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';

function parseArgs(argv) {
  const out = {};
  const list = [...argv];
  while (list.length) {
    const item = list.shift();
    if (!item.startsWith('--')) continue;
    const key = item.slice(2);
    const next = list[0];
    out[key] = next !== undefined && !next.startsWith('--') ? list.shift() : true;
  }
  return out;
}

function fail(message) {
  console.error(`[zoomCrop] ${message}`);
  process.exit(1);
}

const args = parseArgs(process.argv.slice(2));
if (!args.video || !args.out) fail('用法：node zoomCrop.mjs --video "<影片>" --out "<輸出圖>" [--time 秒] [--crop w:h:x:y] [--scale w:h]');
const video = resolve(process.cwd(), String(args.video));
const out = resolve(process.cwd(), String(args.out));
const time = args.time === undefined ? '0' : String(args.time);
const filters = [];
if (args.crop) filters.push(`crop=${String(args.crop)}`);
if (args.scale) filters.push(`scale=${String(args.scale)}:flags=lanczos`);
mkdirSync(dirname(out), { recursive: true });
const ffmpegArgs = ['-hide_banner', '-loglevel', 'error', '-y', '-ss', time, '-i', video, '-frames:v', '1'];
if (filters.length) ffmpegArgs.push('-vf', filters.join(','));
ffmpegArgs.push('-q:v', '2', out);
const result = spawnSync('ffmpeg', ffmpegArgs, { encoding: 'utf8', windowsHide: true });
if (result.error) fail(`無法執行 ffmpeg：${result.error.message}`);
if (result.status !== 0) fail(`ffmpeg 失敗：${(result.stderr || result.stdout || '').trim()}`);
console.log(`[zoomCrop] 已輸出：${out}`);
