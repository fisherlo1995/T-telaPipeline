#!/usr/bin/env node
// whiteboxPreviz.mjs — 白模 previz 影片（whitebox-previz.v1）統一入口：校驗 spec → Blender 無頭逐鏡渲染 mp4 → ffmpeg 拼整片 master → 寫 manifest（含 sha256／逐鏡耗時）
// 用途（三處共用，詳見 references/whitebox-previz.md）：
//   1) R-001 拆解後：用原片分鏡資料生成「原片白模影片」      → <branch>/R-001/whitebox/
//   2) R-004 資產生圖後（進 R-005 前）：用分鏡生成「分鏡白模影片」→ <branch>/R-004/whitebox/
//   3) G-003 資產生圖後（進 G-004 前）：用分鏡生成「分鏡白模影片」→ <branch>/G-003/whitebox/
//   T-007 一采時 shotPlanLib 會自動把 clips/<code>.mp4 當 <Video 1> 白模參考送進 TELA。
//
// 用法：
//   node whiteboxPreviz.mjs --spec "<branch>/R-004/whitebox/previz.json" [--out "<branch>/R-004/whitebox"]
//        [--shots A1,A2] [--resume] [--stills "A1:1,28,56;A2:5,40"] [--samples 8]
//        [--blender <blender.exe>] [--ffmpeg <ffmpeg.exe>] [--no-master] [--dry-run] [--validate-only] [--json]
//   node whiteboxPreviz.mjs --spec "<branch>/R-004/whitebox/previz.json" --clay [--out "<branch>/R-004/sceneAssets"]
//        [--scene SC01,SC02]     ← 場景資產同源母版：同一份 sets 導出 SCxx_PLAN_TOPDOWN／SCxx_PLAN_annot／SCxx_clay_CAM_A／SCxx_clay_CAM_B（16:9 2048×1152）
// 退出碼：0 全部成功；1 有鏡渲染／校驗失敗。
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync, readdirSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const PY = join(here, 'whiteboxPreviz.py');
const SCHEMA = 'whitebox-previz.v1';
const MANIFEST_SCHEMA = 'whitebox-previz-manifest.v1';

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

const args = parseArgs(process.argv.slice(2));
const log = (msg) => console.log(`[whiteboxPreviz] ${msg}`);
const fail = (msg) => { console.error(`[whiteboxPreviz] ✗ ${msg}`); process.exit(1); };

function findBlender(explicit) {
  const candidates = [];
  if (explicit) candidates.push(explicit);
  if (process.env.WHITEBOX_BLENDER) candidates.push(process.env.WHITEBOX_BLENDER);
  candidates.push('D:\\Blender\\blender-4.5.18-windows-x64\\blender.exe', 'D:\\Blender\\blender.exe');
  try {
    for (const name of readdirSync('D:\\Blender')) {
      if (/^blender/i.test(name)) {
        for (const exe of ['blender.exe', 'blender-launcher.exe']) candidates.push(join('D:\\Blender', name, exe));
      }
    }
  } catch { /* D:\Blender 不存在時略過 */ }
  for (const c of candidates) if (c && existsSync(c)) return c;
  const probe = spawnSync('where', ['blender'], { encoding: 'utf8', windowsHide: true });
  if (probe.status === 0) {
    const hit = (probe.stdout || '').split(/\r?\n/).map((s) => s.trim()).filter(Boolean)[0];
    if (hit) return hit;
  }
  return null;
}

function findFfmpeg(explicit, envKey) {
  const candidates = [explicit, process.env[envKey], 'D:\\Los-TELA-WebUI-Windows\\bin\\ffmpeg.exe', 'D:\\Los-TELA-WebUI-Windows\\bin\\ffprobe.exe',
    envKey === 'FFPROBE_PATH' ? 'D:\\Los-TELA-WebUI-Windows\\bin\\ffprobe.exe' : null];
  for (const c of candidates) if (c && existsSync(c)) return c;
  const bin = envKey === 'FFPROBE_PATH' ? 'ffprobe' : 'ffmpeg';
  const probe = spawnSync('where', [bin], { encoding: 'utf8', windowsHide: true });
  if (probe.status === 0) {
    const hit = (probe.stdout || '').split(/\r?\n/).map((s) => s.trim()).filter(Boolean)[0];
    if (hit) return hit;
  }
  return bin; // 交給 PATH
}

function probeVideo(ffprobe, file) {
  const r = spawnSync(ffprobe, ['-v', 'error', '-count_frames', '-select_streams', 'v:0',
    '-show_entries', 'stream=width,height,nb_read_frames,r_frame_rate,codec_name,pix_fmt:format=duration,size',
    '-of', 'json', file], { encoding: 'utf8', windowsHide: true, maxBuffer: 16 * 1024 * 1024 });
  if (r.status !== 0) return null;
  try {
    const j = JSON.parse(r.stdout);
    const s = (j.streams || [])[0] || {};
    const f = j.format || {};
    return {
      width: Number(s.width), height: Number(s.height), frames: Number(s.nb_read_frames),
      fps: String(s.r_frame_rate || ''), codec: s.codec_name, pixFmt: s.pix_fmt,
      durationSec: Number(Number(f.duration || 0).toFixed(3)), sizeBytes: Number(f.size || 0),
    };
  } catch { return null; }
}

function sha256File(file) {
  const buf = readFileSync(file);
  return createHash('sha256').update(buf).digest('hex');
}

// ---------------------------------------------------------------- validate spec
function validateSpec(spec) {
  const errors = [];
  const warnings = [];
  if (!spec || typeof spec !== 'object') return { errors: ['spec 不是 JSON 物件'], warnings };
  if (spec.schema !== SCHEMA) errors.push(`spec.schema 必須是 "${SCHEMA}"，實際 "${spec.schema}"`);
  const width = Number(spec.width), height = Number(spec.height), fps = Number(spec.fps);
  if (!Number.isInteger(width) || width < 64) errors.push('spec.width 必須是 >=64 的整數');
  if (!Number.isInteger(height) || height < 64) errors.push('spec.height 必須是 >=64 的整數');
  if (!Number.isInteger(fps) || fps < 1 || fps > 60) errors.push('spec.fps 必須是 1–60 的整數');
  if (width && height && Math.abs(Math.log(width / height)) > Math.log(16)) errors.push('spec 寬高比超過 1:16／16:1 極端比例');
  const sets = spec.sets || {};
  const shots = Array.isArray(spec.shots) ? spec.shots : [];
  if (!shots.length) errors.push('spec.shots 必須是非空陣列（逐鏡 {code, shotId?, frames, camera, ...}）');
  const seen = new Set();
  shots.forEach((s, i) => {
    const tag = s && s.code ? s.code : `shots[${i}]`;
    if (!s || !s.code) errors.push(`${tag}: 缺少 code（鏡代號 A1／B1…，需與 R-005/G-004 segments.json 的 code 逐字一致）`);
    if (s && s.code) {
      if (seen.has(String(s.code))) errors.push(`${tag}: code 重複`);
      seen.add(String(s.code));
    }
    if (!Number.isInteger(Number(s && s.frames)) || Number(s && s.frames) < 1) errors.push(`${tag}: frames 必須是 >=1 的整數`);
    else if (Number(s.frames) > 1440) warnings.push(`${tag}: frames=${s.frames} 超過 60 秒（1440 幀 @24fps）`);
    if (s && s.set && !(s.set in sets)) errors.push(`${tag}: set "${s.set}" 不在 spec.sets（可用：${Object.keys(sets).join('、') || '無'}）`);
    const cam = s && s.camera;
    if (!cam || !Array.isArray(cam.keys) || !cam.keys.length) errors.push(`${tag}: 缺少 camera.keys（至少 [[1,[cx,cy,cz],[tx,ty,tz]]]）`);
    else {
      for (const [kidx, k] of cam.keys.entries()) {
        if (!Array.isArray(k) || k.length < 3 || !Array.isArray(k[1]) || k[1].length < 3 || !Array.isArray(k[2]) || k[2].length < 3) {
          errors.push(`${tag}: camera.keys[${kidx}] 必須是 [frame, [cx,cy,cz], [tx,ty,tz]]`);
        }
      }
    }
    for (const [ci, c] of (s && s.cast ? s.cast : []).entries()) {
      if (!c || (!c.char && !c.id)) errors.push(`${tag}: cast[${ci}] 缺少 char（C01…）`);
      for (const [ai, a] of (c && c.anim ? c.anim : []).entries()) {
        if (a && a.p && (!Array.isArray(a.p) || a.p.length < 2)) errors.push(`${tag}: cast[${ci}].anim[${ai}] 的 p 必須是 [x,y]`);
      }
    }
  });
  return { errors, warnings };
}

function concatListFor(clips) {
  return clips.map((c) => `file '${resolve(c).replace(/\\/g, '/').replace(/'/g, "'\\''")}'`).join('\n') + '\n';
}

// ---------------------------------------------------------------- main
if (!args.spec) fail('缺少 --spec "<previz.json 路徑>"');
const specPath = resolve(String(args.spec));
if (!existsSync(specPath)) fail(`找不到 spec：${specPath}`);
let spec;
try { spec = JSON.parse(readFileSync(specPath, 'utf8').replace(/^\uFEFF/, '')); }
catch (err) { fail(`spec JSON 解析失敗：${err.message}`); }
const { errors, warnings } = validateSpec(spec);
for (const w of warnings) console.warn(`[whiteboxPreviz] ⚠ ${w}`);
if (errors.length) {
  console.error('[whiteboxPreviz] spec 校驗失敗：');
  for (const e of errors) console.error(`  - ${e}`);
  process.exit(1);
}
const outDir = resolve(String(args.out || dirname(specPath)));
const clipsDir = join(outDir, 'clips');
const qaDir = join(outDir, 'qa');
const fps = Number(spec.fps);
const width = Number(spec.width);
const height = Number(spec.height);
const shots = spec.shots;
const filterShots = args.shots ? String(args.shots).split(',').map((s) => s.trim()).filter(Boolean) : null;
const targets = filterShots ? shots.filter((s) => filterShots.includes(String(s.code))) : shots;
if (filterShots) {
  const missing = filterShots.filter((c) => !shots.some((s) => String(s.code) === c));
  if (missing.length) fail(`--shots 指定了 spec 不存在的鏡號：${missing.join('、')}`);
}
log(`spec：${specPath}｜${spec.title || ''}｜${width}×${height}@${fps}fps｜${shots.length} 鏡／合計 ${shots.reduce((n, s) => n + Number(s.frames), 0)} 幀（${(shots.reduce((n, s) => n + Number(s.frames), 0) / fps).toFixed(3)}s）`);

if (args['validate-only']) { log('spec 校驗 PASS（--validate-only 不渲染）'); process.exit(0); }

const blender = findBlender(args.blender);
if (!blender) fail('找不到 Blender（可用 --blender <exe> 或環境變數 WHITEBOX_BLENDER 指定；預設找 D:\\Blender\\blender-*\\blender.exe）');
if (!existsSync(PY)) fail(`缺少渲染腳本：${PY}`);
const ffprobe = findFfmpeg(args.ffprobe, 'FFPROBE_PATH');
const ffmpeg = findFfmpeg(args.ffmpeg, 'FFMPEG_PATH');

mkdirSync(clipsDir, { recursive: true });
if (args.stills) mkdirSync(qaDir, { recursive: true });
log(`Blender：${blender}`);

// 逐鏡靜格 QA：--stills "A1:1,28,56;A2:5,40"
if (args.stills) {
  for (const part of String(args.stills).split(';').map((s) => s.trim()).filter(Boolean)) {
    const [code, frameList] = part.split(':');
    const shot = shots.find((s) => String(s.code) === String(code).trim());
    if (!shot) fail(`--stills 的鏡號 ${code} 不在 spec`);
    const t0 = Date.now();
    const r = spawnSync(blender, ['-b', '--factory-startup', '-noaudio', '-P', PY, '--', '--spec', specPath, '--shot', String(shot.code),
      '--stills', String(frameList || '1'), '--outdir', qaDir], { encoding: 'utf8', windowsHide: true, maxBuffer: 64 * 1024 * 1024, timeout: 15 * 60 * 1000 });
    if (r.status !== 0) { console.error((r.stdout || '') + (r.stderr || '')); fail(`鏡 ${shot.code} 靜格渲染失敗（exit ${r.status}）`); }
    log(`鏡 ${shot.code} 靜格 f=${frameList} → ${qaDir}（${((Date.now() - t0) / 1000).toFixed(1)}s）`);
  }
  if (args['stills-only'] || args['only-stills']) process.exit(0);
}

// 逐鏡渲染
const results = [];
let failed = 0;
for (const shot of targets) {
  const code = String(shot.code);
  const clip = join(clipsDir, `${code}.mp4`);
  const frames = Number(shot.frames);
  if (args.resume && existsSync(clip)) {
    const probe = probeVideo(ffprobe, clip);
    if (probe && probe.frames === frames) {
      log(`鏡 ${code}：已存在且幀數正確（${frames} 幀），--resume 略過`);
      results.push({ code, shotId: shot.shotId || null, frames, clip: `clips/${code}.mp4`, cached: true });
      continue;
    }
  }
  if (args['dry-run']) { log(`[dry-run] 將渲染鏡 ${code}：${frames} 幀（${(frames / fps).toFixed(2)}s）→ ${clip}`); results.push({ code, shotId: shot.shotId || null, frames, clip: `clips/${code}.mp4`, dryRun: true }); continue; }
  log(`鏡 ${code}：渲染 ${frames} 幀（${(frames / fps).toFixed(2)}s）…`);
  const t0 = Date.now();
  const r = spawnSync(blender, ['-b', '--factory-startup', '-noaudio', '-P', PY, '--', '--spec', specPath, '--shot', code,
    '--out', clip, ...(args.samples ? ['--samples', String(args.samples)] : [])],
  { encoding: 'utf8', windowsHide: true, maxBuffer: 128 * 1024 * 1024, timeout: 60 * 60 * 1000 });
  const sec = Number(((Date.now() - t0) / 1000).toFixed(1));
  if (r.status !== 0 || !existsSync(clip)) {
    failed += 1;
    console.error(`[whiteboxPreviz] ✗ 鏡 ${code} 渲染失敗（exit ${r.status}，${sec}s）`);
    console.error(((r.stderr || '') + '\n' + (r.stdout || '')).trim().split(/\r?\n/).slice(-12).join('\n'));
    continue;
  }
  const probe = probeVideo(ffprobe, clip);
  if (probe && probe.frames !== frames) {
    failed += 1;
    console.error(`[whiteboxPreviz] ✗ 鏡 ${code} 輸出 ${probe.frames} 幀 ≠ spec ${frames} 幀（檔案 ${clip}）`);
    continue;
  }
  log(`鏡 ${code} ✓ ${frames} 幀／${probe ? probe.durationSec : (frames / fps).toFixed(3)}s｜${probe ? `${probe.width}×${probe.height}` : ''}｜耗時 ${sec}s（${(sec / frames).toFixed(2)} s/幀）`);
  results.push({ code, shotId: shot.shotId || null, frames, clip: `clips/${code}.mp4`, renderSec: sec, secPerFrame: Number((sec / frames).toFixed(3)), probe });
}
if (args['dry-run']) { log(`[dry-run] 完成：${results.length} 鏡待渲染（未寫入任何檔案）`); process.exit(0); }

const manifestFile = join(outDir, 'whitebox_manifest.json');
let prevManifest = null;
if (existsSync(manifestFile)) { try { prevManifest = JSON.parse(readFileSync(manifestFile, 'utf8')); } catch { prevManifest = null; } }
const shotMeta = new Map((spec.shots || []).map((s) => [String(s.code), s]));
const ordered = (spec.shots || []).map((s) => String(s.code));
const byCode = new Map();
for (const prev of (prevManifest?.shots || [])) if (prev && prev.code) byCode.set(String(prev.code), prev);
for (const r of results) byCode.set(r.code, { ...(byCode.get(r.code) || {}), ...r });
const allClipsPresent = ordered.every((c) => existsSync(join(clipsDir, `${c}.mp4`)) && byCode.has(c));
const failedCodes = ordered.filter((c) => {
  const clip = join(clipsDir, `${c}.mp4`);
  if (!existsSync(clip)) return true;
  const p = probeVideo(ffprobe, clip);
  return !p || p.frames !== Number(shotMeta.get(c).frames);
});

let master = null;
let masterProbe = null;
if (!failedCodes.length && !args['no-master']) {
  const masterFile = join(outDir, 'whitebox_master.mp4');
  const listFile = join(outDir, 'clips', '_concat_list.txt');
  const list = ordered.map((c) => join(clipsDir, `${c}.mp4`));
  writeFileSync(listFile, concatListFor(list), 'utf8');
  const r = spawnSync(ffmpeg, ['-y', '-hide_banner', '-loglevel', 'error', '-f', 'concat', '-safe', '0', '-i', listFile, '-c', 'copy', '-movflags', '+faststart', masterFile],
    { encoding: 'utf8', windowsHide: true, maxBuffer: 32 * 1024 * 1024, timeout: 10 * 60 * 1000 });
  if (r.status !== 0) { failed += 1; console.error(`[whiteboxPreviz] ✗ master 拼接失敗：${(r.stderr || '').trim()}`); }
  else {
    masterProbe = probeVideo(ffprobe, masterFile);
    const expect = ordered.reduce((n, c) => n + Number(shotMeta.get(c).frames), 0);
    if (!masterProbe || masterProbe.frames !== expect) {
      failed += 1;
      console.error(`[whiteboxPreviz] ✗ master 幀數 ${masterProbe ? masterProbe.frames : '未知'} ≠ spec 合計 ${expect} 幀`);
    } else {
      master = 'whitebox_master.mp4';
      log(`master ✓ ${masterProbe.frames} 幀／${masterProbe.durationSec}s／${masterProbe.width}×${masterProbe.height} → ${masterFile}`);
    }
  }
}

const manifestShots = ordered.map((c) => {
  const m = shotMeta.get(c);
  const info = byCode.get(c) || {};
  return {
    code: c, shotId: m.shotId || null, frames: Number(m.frames), alignedSec: Number((Number(m.frames) / fps).toFixed(3)),
    set: m.set || null, clip: `clips/${c}.mp4`, clipExists: existsSync(join(clipsDir, `${c}.mp4`)),
    renderSec: info.renderSec ?? null, secPerFrame: info.secPerFrame ?? null,
  };
});
const manifest = {
  schema: MANIFEST_SCHEMA,
  title: spec.title || null,
  specFile: basename(specPath),
  fps, width, height,
  totalFrames: ordered.reduce((n, c) => n + Number(shotMeta.get(c).frames), 0),
  totalSec: Number((ordered.reduce((n, c) => n + Number(shotMeta.get(c).frames), 0) / fps).toFixed(3)),
  allClipsPresent, failedCodes,
  master,
  masterFrames: masterProbe ? masterProbe.frames : null,
  masterDurationSec: masterProbe ? masterProbe.durationSec : null,
  masterSha256: master ? sha256File(join(outDir, master)) : null,
  blender: basename(blender),
  generatedAt: new Date().toISOString(),
  shots: manifestShots,
};
writeFileSync(manifestFile, `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');
log(`manifest → ${manifestFile}`);
if (failed || failedCodes.length) {
  console.error(`[whiteboxPreviz] ✗ 有 ${Math.max(failed, failedCodes.length)} 個問題（failedCodes：${failedCodes.join('、') || '無'}）`);
  process.exit(1);
}
log(`✓ 完成：${ordered.length} 鏡／${manifest.totalFrames} 幀／${manifest.totalSec}s${master ? `，master=${join(outDir, master)}` : ''}`);
if (args.json) console.log(JSON.stringify(manifest, null, 2));