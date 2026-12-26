#!/usr/bin/env node
// T-telaPipeline/scripts/temporalAv.mjs
// T-008 殘影（時域去拖影）修復的「畫面／音軌分離 → 只修畫面 → 時長對齊音軌 → 合成」工具。
//
// 用戶規則（2026-12-25）：
//   殘影修復不得動到原鏡頭的音軌。流程必須是：
//     1) 剪出有問題的鏡頭（快照目前的一采分鏡檔）
//     2) 分離畫面與音軌：原音軌 stream copy 保留（<code>_orig.m4a）＋無聲畫面（<code>_orig_video.mp4）
//     3) 殘影修復（時域去拖影）只取修復結果的「畫面軌」；引擎拉伸過的音軌一律丟棄
//     4) 修復後畫面的時長必須對齊原音軌時長（以音軌秒數換算 targetFrames＝round(audioSec×24)；
//        幀數不同就用 setpts 線性壓／拉，再固定回 24fps）→ 修復後時長＝音軌長度
//     5) 合成：修復畫面（-targetFrames）＋ 原音軌 → 新分鏡檔
//   適用範圍（2026-12-25 用戶定）：只修「快速運鏡／快速動作」造成的殘影、拖影、鬼影；
//     爆炸／煙塵／粉塵／粒子／火光／碎片／CG 等特效鏡頭禁止進入（detectVfxPrompt 會攔截，見下方 VFX 特效守衛）。
//
// 手動用法（重建／除錯）：
//   node temporalAv.mjs --src "<T-007/A9.mp4>" --repaired "<修復後輸出.mp4>" --out "<合成後.mp4>"
//                       [--videoDir "<T-007 目錄>"] [--code A9] [--stamp <標籤>] [--crf 16]
import { spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { probeFrameCount, probeMedia } from './shotPlanLib.mjs';

export const AV_FPS = 24;

// ── VFX 特效守衛（2026-12-25 用戶定，強制）────────────────────────────────────
// 時域去拖影只修「快速運鏡／快速動作」產生的時序殘影、拖影、鬼影（例如 whip pan、快速搖鏡、快動作的拖尾）。
// 爆炸、煙塵、粉塵、粒子、火光、碎片、CG／合成等特效（VFX）不屬可修範圍：特效本身是逐幀生成的內容，
// 引擎把時間軸膨脹後截斷會直接把特效修壞（A9 實測：爆炸只在第 52 幀閃 1 幀、第 53 幀泛綠、第 54–56 幀人物完好復原）。
// 命中 VFX 用語的鏡頭一律禁止 --temporal／temporalRepair.mjs，改走普通一采單鏡重抽（可先改提示詞／負面詞）或回報用戶。
// 只掃「正向提示詞」（promptFile）；negativePromptFile 全是 no smoke／no explosion 之類，不參與判斷；
// 同一句裡被 no／without／never／無／沒有… 否定的說法（例如「no explosion and no smoke」）也不算命中。
const VFX_LEXICON = [
  { label: 'explosion', re: /\bexplo(?:sion|sions|sive|sives|de|des|ded|ding)\b/gi },
  { label: 'detonation', re: /\b(?:detonation|detonations|detonate|detonates|detonated|fireball|fireballs)\b/gi },
  { label: 'blast', re: /\b(?:blast\s+(?:wave|waves|erupts?|eruption|hits?|rips?|slams?|throws?|knocks?|blows?)|(?:white|dust|powder|smoke|air|explosive|shock|huge|massive|violent|forceful)\s+blast|air-blast|blasted\s+(?:away|apart|back|out)|blast\s+off)\b/gi },
  { label: 'smoke', re: /\b(?:smoke|smokes|smoky|smokey)\b/gi },
  { label: 'dust/powder cloud', re: /\b(?:dust|powder)\s+(?:cloud|clouds|plume|plumes|burst|bursts|explosion|explosions|wall|walls|column|columns|puff|puffs)\b|\b(?:cloud|clouds|puff|puffs|burst|wall|plume)\s+of\s+(?:dust|powder)\b|\bpuff\s+of\s+(?:dust|powder)\b/gi },
  { label: 'particles/debris', re: /\b(?:particles?|particle\s+(?:effects?|system|burst|stream)|debris|shards?|splinters?|rubble|embers?|sparks?|sparkles?)\b/gi },
  { label: 'flames/fire', re: /\b(?:flames?|flaming|blaze|ablaze|fireball|fireballs|engulfed\s+in\s+fire|bursts?\s+into\s+flames?)\b/gi },
  { label: 'vfx/cg', re: /\b(?:vfx|visual\s+effects?|special\s+effects?|cgi|cg\s+shot|after\s+effects|compositing|motion\s+graphics)\b/gi },
  { label: 'energy/fx', re: /\b(?:shock\s?wave|shock\s?waves|pressure\s+wave|energy\s+wave|energy\s+beam|lightning|thunderbolt|hologram|holograms|holographic|portal|teleport(?:s|ed|ing)?|magic|spell|glowing\s+aura)\b/gi },
  { label: '爆炸', re: /爆炸|爆裂|起爆|引爆|炸開|炸开|炸裂|炸飛|炸飞|炸掉|自爆/g },
  { label: '煙塵/粉塵', re: /濃煙|浓烟|煙霧|烟雾|煙塵|烟尘|粉塵|粉尘|白煙|白烟|煙柱|烟柱|煙團|烟团|灰塵|灰尘|煙火|烟火/g },
  { label: '粒子/火光', re: /粒子|火花|火星四濺|火星四溅|火焰|火球|火光|烈焰|碎片|碎屑|殘骸|残骸|瓦礫|瓦砾|衝擊波|冲击波|氣浪|气浪|能量波|光束|閃電|闪电|雷電|雷电|魔法|法術|法术|特效|光效|全息|傳送門|传送门/g },
];
const VFX_NEGATION_TAIL = /(?:\b(?:no|not|without|never|nor|neither|zero|free\s+of|absence\s+of|avoid(?:s|ing)?|forbid(?:den)?|prohibit(?:ed)?)\b[^,.;:!?\n]{0,30}|(?:無|无|沒有|没有|不帶|不带|不得|不要|禁止|嚴禁|严禁|避免|零)[^，。；：,.;:\n]{0,16})$/i;

export function detectVfxPrompt(promptText) {
  const raw = String(promptText || '');
  if (!raw.trim()) return { hit: false, hits: [] };
  // AUDIO LOCK 是音效約束模板（例如「explosion BOOM is the only loud transient」），不代表畫面有特效，先剔除
  const text = raw.split(/\r?\n/).filter((line) => !/^\s*AUDIO\s*LOCK\b/i.test(line)).join('\n');
  const hits = [];
  const clauses = text.split(/[\n;；。!?！？]+|(?<=[.!?])\s+/);
  for (const clause of clauses) {
    if (!clause) continue;
    for (const { label, re } of VFX_LEXICON) {
      re.lastIndex = 0;
      let m;
      while ((m = re.exec(clause)) !== null) {
        const prefix = clause.slice(Math.max(0, m.index - 48), m.index);
        if (VFX_NEGATION_TAIL.test(prefix)) continue; // 「no explosion」「never smoke」「無煙霧」等否定用法不算特效
        if (!hits.includes(label)) hits.push(label);
      }
    }
  }
  return { hit: hits.length > 0, hits };
}

function ffmpeg(args) {
  return spawnSync('ffmpeg', args, { encoding: 'utf8', windowsHide: true, maxBuffer: 64 * 1024 * 1024 });
}
function stampOf(date = new Date()) {
  return date.toISOString().replace(/[:.]/g, '-');
}

// 1)+2) 剪出有問題的鏡頭（快照）→ 分離畫面與音軌（原音軌保留，不重編碼）
export function splitShotAudioVideo(srcClip, { videoDir, code, stamp } = {}) {
  if (!srcClip || !existsSync(srcClip)) throw new Error(`找不到有問題的鏡頭檔：${srcClip}`);
  const media = probeMedia(srcClip);
  if (!media) throw new Error(`ffprobe 讀取失敗：${srcClip}`);
  if (!media.hasAudio) throw new Error(`有問題的鏡頭沒有音軌，無法「保留音軌」：${srcClip}`);
  const srcFrames = probeFrameCount(srcClip);
  const outDir = join(videoDir, 'temporal_src');
  mkdirSync(outDir, { recursive: true });
  const tag = stamp || stampOf();
  const base = `${code || basename(srcClip).replace(/\.[^.]+$/, '')}_${tag}`;
  const srcSnapshot = join(outDir, `${base}_src.mp4`);
  const videoOnlyFile = join(outDir, `${base}_orig_video.mp4`);
  let audioFile = join(outDir, `${base}_orig.m4a`);
  copyFileSync(srcClip, srcSnapshot);

  // 音軌：優先 stream copy（原音軌位元流，零重編碼）；m4a 不吃就退到 adts，最後才重編碼
  let audioCopied = false;
  let r = ffmpeg(['-y', '-v', 'error', '-i', srcSnapshot, '-vn', '-map', '0:a:0', '-c:a', 'copy', audioFile]);
  if (r.status === 0 && existsSync(audioFile)) audioCopied = true;
  if (!audioCopied) {
    audioFile = join(outDir, `${base}_orig.aac`);
    r = ffmpeg(['-y', '-v', 'error', '-i', srcSnapshot, '-vn', '-map', '0:a:0', '-c:a', 'copy', '-f', 'adts', audioFile]);
    if (r.status === 0 && existsSync(audioFile)) audioCopied = true;
  }
  if (!audioCopied) {
    audioFile = join(outDir, `${base}_orig.m4a`);
    r = ffmpeg(['-y', '-v', 'error', '-i', srcSnapshot, '-vn', '-map', '0:a:0', '-c:a', 'aac', '-b:a', '192k', audioFile]);
    if (r.status !== 0 || !existsSync(audioFile)) throw new Error(`分離音軌失敗：${(r.stderr || '').slice(-400)}`);
  }

  // 畫面（無聲）：stream copy
  r = ffmpeg(['-y', '-v', 'error', '-i', srcSnapshot, '-an', '-map', '0:v:0', '-c:v', 'copy', videoOnlyFile]);
  if (r.status !== 0 || !existsSync(videoOnlyFile)) throw new Error(`分離畫面失敗：${(r.stderr || '').slice(-400)}`);

  const audioMedia = probeMedia(audioFile);
  const audioSec = Number(audioMedia?.duration || audioMedia?.audioDuration || media.audioDuration || 0);
  if (!Number.isFinite(audioSec) || audioSec <= 0) throw new Error(`讀不到原音軌時長：${audioFile}`);
  const targetFrames = Math.max(1, Math.round(audioSec * AV_FPS));
  return {
    base,
    srcSnapshot,
    videoOnlyFile,
    audioFile,
    audioSec: Number(audioSec.toFixed(3)),
    audioCopiedRaw: audioCopied,
    srcFrames: Number.isFinite(srcFrames) ? srcFrames : media.frames,
    srcVideoDuration: media.videoDuration,
    srcAudioDuration: media.audioDuration,
    targetFrames,
  };
}

// 4)+5) 修復畫面時長對齊音軌 → 合成（修復畫面 + 原音軌）
export function conformAndMux({ repairedVideo, audioFile, audioSec, targetFrames, outFile, fps = AV_FPS, crf = 16 }) {
  if (!existsSync(repairedVideo)) throw new Error(`找不到殘影修復輸出：${repairedVideo}`);
  if (!existsSync(audioFile)) throw new Error(`找不到要保留的原音軌：${audioFile}`);
  mkdirSync(dirname(outFile), { recursive: true });
  const framesBefore = probeFrameCount(repairedVideo);
  if (!Number.isFinite(framesBefore) || framesBefore < 1) throw new Error(`讀不到修復輸出的幀數：${repairedVideo}`);
  const target = Number(targetFrames) > 0 ? Number(targetFrames) : Math.round(Number(audioSec) * fps);
  const beforeSec = Number((framesBefore / fps).toFixed(3));
  const sameLength = framesBefore === target;

  // 畫面參數：等長 → stream copy；不等長 → setpts 線性壓／拉後固定 fps 抽回 target 幀
  const videoArgs = [];
  let conformMode = 'none';
  if (sameLength) {
    videoArgs.push('-c:v', 'copy');
  } else {
    const k = target / framesBefore;
    conformMode = k < 1 ? 'compress' : 'stretch';
    videoArgs.push('-vf', `setpts=(PTS-STARTPTS)*${k.toFixed(6)},fps=${fps}`, '-c:v', 'libx264', '-preset', 'medium', '-crf', String(crf), '-pix_fmt', 'yuv420p', '-frames:v', String(target));
  }
  const baseArgs = ['-y', '-v', 'error', '-i', repairedVideo, '-i', audioFile, '-map', '0:v:0', '-map', '1:a:0', ...videoArgs];
  // 音軌：原音軌 stream copy（與原鏡頭位元流一致）；不吃就重編碼 AAC 192k
  let r = ffmpeg([...baseArgs, '-c:a', 'copy', '-movflags', '+faststart', outFile]);
  if (r.status !== 0 || !existsSync(outFile)) {
    r = ffmpeg([...baseArgs, '-c:a', 'aac', '-b:a', '192k', '-movflags', '+faststart', outFile]);
    if (r.status !== 0 || !existsSync(outFile)) throw new Error(`畫面＋原音軌合成失敗：${(r.stderr || '').slice(-500)}`);
  }
  const outMedia = probeMedia(outFile);
  const framesAfter = probeFrameCount(outFile);
  if (framesAfter !== target) throw new Error(`合成後幀數 ${framesAfter} ≠ 音軌對齊目標 ${target} 幀（${outFile}）`);
  const audioAfter = Number(outMedia?.audioDuration || 0);
  if (Math.abs(audioAfter - Number(audioSec)) > 0.08) {
    throw new Error(`合成後音軌 ${audioAfter.toFixed(3)}s 與原音軌 ${Number(audioSec).toFixed(3)}s 不一致（${outFile}）`);
  }
  return {
    outFile,
    framesBefore,
    framesAfter,
    durationBeforeSec: beforeSec,
    durationAfterSec: Number((framesAfter / fps).toFixed(3)),
    audioSec: Number(audioSec),
    audioDurationAfterSec: Number(audioAfter.toFixed(3)),
    targetFrames: target,
    conformMode,
  };
}

// ── CLI（手動重建用）──────────────────────────────────────────────────────────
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

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = parseArgs(process.argv.slice(2));
  if (args.help || !args.src || (args.repaired && !args.out)) {
    console.log('用法：node temporalAv.mjs --src "<有問題鏡頭.mp4>" [--repaired "<殘影修復輸出.mp4>" --out "<修復合成.mp4>"] [--videoDir "<T-007>"] [--code A9] [--stamp <標籤>] [--splitOnly]');
    console.log('      不帶 --repaired（或加 --splitOnly）時只做 1)+2) 分離（剪出快照＋原音軌＋無聲畫面），輸出 JSON 摘要。');
    process.exit(args.help ? 0 : 1);
  }
  const src = resolve(process.cwd(), String(args.src));
  const videoDir = args.videoDir ? resolve(process.cwd(), String(args.videoDir)) : join(resolve(src, '..'));
  const split = splitShotAudioVideo(src, { videoDir, code: args.code ? String(args.code) : undefined, stamp: args.stamp ? String(args.stamp) : undefined });
  if (!args.repaired || args.splitOnly) {
    console.log(JSON.stringify({ ok: true, split }, null, 2));
    process.exit(0);
  }
  const repaired = resolve(process.cwd(), String(args.repaired));
  const outFile = resolve(process.cwd(), String(args.out));
  const mux = conformAndMux({ repairedVideo: repaired, audioFile: split.audioFile, audioSec: split.audioSec, targetFrames: split.targetFrames, outFile });
  console.log(JSON.stringify({ ok: true, split, mux }, null, 2));
}