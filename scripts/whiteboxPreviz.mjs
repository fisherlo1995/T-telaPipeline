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
//        [--batch-size 8]
//        [--blender <blender.exe>] [--ffmpeg <ffmpeg.exe>] [--no-master] [--dry-run] [--validate-only] [--json]
//   --batch-size：一個 Blender 進程連續 render 幾多鏡（預設 8，省逐鏡 7–15s 啟動；1＝舊逐鏡 spawn；失敗自動逐一補渲）。
//   2027-01-02：只用 3D 白模（clips/<code>.mp4）——已移除 depth／silhouette／line sidecar look 同 whiteboxDepthQa；
//     3D 人台 v3（WaveSpeed 3D 對齊：同色關節球／光滑放樣軀幹四肢／蛋形頭）。
//   node whiteboxPreviz.mjs --spec "<branch>/R-004/whitebox/previz.json" --clay [--out "<branch>/R-004/sceneAssets"]
//        [--scene SC01,SC02]     ← 場景資產同源母版：同一份 sets 導出 SCxx_PLAN_TOPDOWN／SCxx_PLAN_annot／SCxx_clay_CAM_A／SCxx_clay_CAM_B（16:9 2048×1152）
// 退出碼：0 全部成功；1 有鏡渲染／校驗失敗。
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync, readdirSync, unlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkWhiteboxSpecCoverage, evaluateStoryboardCoverage } from './storyboardCoverageCheck.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const PY = join(here, 'whiteboxPreviz.py');
const SCHEMA = 'whitebox-previz.v1';
const MANIFEST_SCHEMA = 'whitebox-previz-manifest.v1';
const PART_SHAPES = new Set(['box', 'rbox', 'roundbox', 'roundedbox', 'cyl', 'cylinder', 'cone', 'frustum', 'sphere', 'sph', 'torus', 'tube']);
const MODEL_NAMES = new Set(['charger', 'powerbank', 'phone', 'laptop', 'tv', 'monitor', 'speaker', 'bottle', 'cup', 'can', 'table', 'desk', 'chair', 'sofa', 'lamp', 'crate', 'door', 'camera']);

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

const batchArg = Number(args['batch-size'] ?? args.batchSize ?? 0);
const batchSize = Number.isFinite(batchArg) && batchArg >= 1 ? Math.floor(batchArg) : 8;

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

function pngSize(file) {
  try {
    const b = readFileSync(file);
    if (b.length < 24 || b[0] !== 0x89 || b[1] !== 0x50) return null;
    return { w: b.readUInt32BE(16), h: b.readUInt32BE(20) };
  } catch { return null; }
}

// ---------------------------------------------------------------- 批次渲染（同一 Blender 進程多 job）＋ marker 解析
function parseMarkers(stdout, prefix) {
  const out = [];
  for (const line of String(stdout || '').split(/\r?\n/)) {
    if (line.startsWith(prefix)) {
      try { out.push(JSON.parse(line.slice(prefix.length).trim())); } catch { /* 忽略解析失敗行 */ }
    }
  }
  return out;
}

function runBlenderJobBatch(jobs, timeoutMs) {
  const jobsFile = join(tmpdir(), `whitebox_jobs_${process.pid}_${Date.now()}.json`);
  writeFileSync(jobsFile, JSON.stringify({ jobs }), 'utf8');
  const cli = ['-b', '--factory-startup', '-noaudio', '-P', PY, '--', '--spec', specPath, '--jobsFile', jobsFile,
    ...(args.samples ? ['--samples', String(args.samples)] : [])];
  const r = spawnSync(blender, cli, { encoding: 'utf8', windowsHide: true, maxBuffer: 256 * 1024 * 1024, timeout: timeoutMs || 3 * 60 * 60 * 1000 });
  try { unlinkSync(jobsFile); } catch { /* ignore */ }
  const stdout = r.stdout || '';
  return { status: r.status, stdout, stderr: r.stderr || '', done: parseMarkers(stdout, 'WB_JOB_DONE '), fail: parseMarkers(stdout, 'WB_JOB_FAIL ') };
}

// ---------------------------------------------------------------- --clay：場景資產同源母版
// 同一份 sets（Space Map 建的 3D 盒模型）導出：SCxx_PLAN_TOPDOWN.png／SCxx_PLAN_annot.png／SCxx_clay_CAM_A.png／SCxx_clay_CAM_B.png
function runClay() {
  const blender = findBlender(args.blender);
  if (!blender) fail('找不到 Blender（可用 --blender <exe> 或環境變數 WHITEBOX_BLENDER 指定；預設找 D:\\Blender\\blender-*\\blender.exe）');
  if (!existsSync(PY)) fail(`缺少渲染腳本：${PY}`);
  const setNames = Object.keys(spec.sets || {});
  if (!setNames.length) fail('spec.sets 為空：--clay 需要至少一個 SCxx 的 sets（按 Space Map 世界座標建的真實尺寸盒模型）');
  // 2026-12-31：--clay 亦跑座向防呆（model 埋牆／懸空警告），唔好等出完 clay 才發現
  for (const w of validateSpec(spec).warnings) console.warn(`[whiteboxPreviz] ⚠ ${w}`);
  const sceneArg = args.scene ? String(args.scene).split(',').map((s) => s.trim()).filter(Boolean) : null;
  if (sceneArg) {
    const missing = sceneArg.filter((s) => !setNames.includes(s));
    if (missing.length) fail(`--scene 指定了 spec.sets 不存在的場景：${missing.join('、')}（可用：${setNames.join('、')}）`);
  }
  const outRoot = resolve(String(args.out || join(dirname(specPath), 'scene')));
  const clay = spec.clay || {};
  const cw = Number(args.width || clay.width || 2048);
  const ch = Number(args.height || clay.height || 1152);
  if (args['dry-run']) {
    log(`[dry-run] --clay 將導出場景：${(sceneArg || setNames).join('、')}｜${cw}×${ch}｜眼高 ${clay.eyeHeight ?? 1.5}m／HFOV ${clay.hfov ?? 84}° → ${outRoot}`);
    process.exit(0);
  }
  mkdirSync(outRoot, { recursive: true });
  const cli = ['-b', '--factory-startup', '-noaudio', '-P', PY, '--', '--spec', specPath, '--clay', '--outdir', outRoot,
    ...(sceneArg ? ['--scene', sceneArg.join(',')] : []),
    ...(args.samples ? ['--samples', String(args.samples)] : []), '--width', String(cw), '--height', String(ch)];
  log(`--clay：Blender 導出場景母版 → ${outRoot} …`);
  const t0 = Date.now();
  const r = spawnSync(blender, cli, { encoding: 'utf8', windowsHide: true, maxBuffer: 128 * 1024 * 1024, timeout: 30 * 60 * 1000 });
  const sec = Number(((Date.now() - t0) / 1000).toFixed(1));
  if (r.status !== 0) {
    console.error(((r.stderr || '') + '\n' + (r.stdout || '')).trim().split(/\r?\n/).slice(-14).join('\n'));
    fail(`--clay 導出失敗（exit ${r.status}，${sec}s）`);
  }
  const summaries = [];
  for (const line of String(r.stdout || '').split(/\r?\n/)) {
    if (!line.startsWith('WB_CLAY_JSON ')) continue;
    try { summaries.push(JSON.parse(line.slice('WB_CLAY_JSON '.length))); } catch { /* 忽略解析失敗行 */ }
  }
  if (!summaries.length) fail('--clay 沒有收到任何 WB_CLAY_JSON 摘要（Blender 輸出異常）');
  const problems = [];
  const scenesOut = summaries.map((s) => {
    const files = s.files || {};
    const sizes = {};
    for (const [k, rel] of Object.entries(files)) {
      const fp = join(outRoot, rel);
      if (!existsSync(fp)) { problems.push(`${s.scene}: 缺少 ${rel}`); continue; }
      const sz = pngSize(fp);
      if (!sz) { problems.push(`${s.scene}: ${rel} 不是可讀 PNG`); continue; }
      if (Math.abs(sz.w / sz.h - 16 / 9) > 0.01) problems.push(`${s.scene}: ${rel} 尺寸 ${sz.w}×${sz.h} 不是 16:9`);
      if (sz.w !== cw || sz.h !== ch) problems.push(`${s.scene}: ${rel} 尺寸 ${sz.w}×${sz.h} ≠ 期望 ${cw}×${ch}`);
      sizes[k] = `${sz.w}x${sz.h}`;
      log(`  ✓ ${rel}  ${sz.w}×${sz.h}`);
    }
    return { ...s, sizes };
  });
  const manifest = {
    schema: 'whitebox-clay-manifest.v1',
    specFile: basename(specPath),
    specSha256: sha256File(specPath),
    sourceSets: Object.keys(spec.sets || {}),
    width: cw, height: ch,
    eyeHeight: Number(clay.eyeHeight ?? 1.5), hfov: Number(clay.hfov ?? 84),
    note: '同源母版（PLAN_TOPDOWN／PLAN_annot／clay_CAM_A／clay_CAM_B）不入 refs；只有由 clay A/B 經 image_edit 渲出的 SCxx_CAM_A／SCxx_CAM_B 寫實空景錨圖經審計 PASS 後才入 refs。',
    generatedAt: new Date().toISOString(),
    blender: basename(blender),
    renderSec: sec,
    scenes: scenesOut,
  };
  const mf = join(outRoot, 'clay_manifest.json');
  writeFileSync(mf, `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');
  log(`clay_manifest → ${mf}（${sec}s）`);
  if (problems.length) {
    for (const p of problems) console.error(`[whiteboxPreviz] ✗ ${p}`);
    process.exit(1);
  }
  log(`✓ --clay 完成：${scenesOut.map((s) => `${s.scene}（${s.width}×${s.height}，CAM_A ${s.camA.join(',')}／CAM_B ${s.camB.join(',')}）`).join('；')}`);
  if (args.json) console.log(JSON.stringify(manifest, null, 2));
  process.exit(0);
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
  const checkParts = (where, obj) => {
    if (!obj || typeof obj !== 'object') return;
    const mn = obj.model ?? (String(obj.t || '').toLowerCase() === 'model' ? (obj.preset || 'crate') : null);
    if (mn != null && !MODEL_NAMES.has(String(mn).toLowerCase())) {
      errors.push(`${where}: 未知 model "${mn}"（可用：${[...MODEL_NAMES].join('、')}）`);
    }
    if (obj.parts != null) {
      if (!Array.isArray(obj.parts)) errors.push(`${where}: parts 必須是部件陣列`);
      else obj.parts.forEach((p, pi) => {
        if (!p || typeof p !== 'object') { errors.push(`${where}: parts[${pi}] 必須是物件`); return; }
        const sh = String(p.shape || p.t || 'rbox').toLowerCase();
        if (!PART_SHAPES.has(sh)) errors.push(`${where}: parts[${pi}].shape 未知 "${sh}"（可用：box/rbox/cyl/cone/sphere/torus/tube）`);
        if (p.p != null && (!Array.isArray(p.p) || p.p.length < 3)) errors.push(`${where}: parts[${pi}].p 必須是 [x,y,z]`);
      });
    }
  };
  if (sets && typeof sets === 'object') {
    for (const [sn, sd] of Object.entries(sets)) {
      const items = (sd && sd.items) || [];
      // 2026-12-31 座向防呆（r55 SC02 電腦桌／顯示器嵌入牆身）：模型／parts 幾何核對
      const boxOf = (it) => {
        if (!it || it.t === 'plane' || Array.isArray(it.parts)) return null;
        const s = it.s;
        if (!Array.isArray(s) || s.length < 2) return null;
        const sx = Number(s[0]), sy = Number(s[1]), sz = Number(s[2] ?? 0.5);
        if (![sx, sy, sz].every(Number.isFinite)) return null;
        const p = Array.isArray(it.p) ? it.p : [0, 0, 0];
        const isModel = !!(it.model || String(it.t || '').toLowerCase() === 'model');
        let rz = Number(it.rz || 0) * Math.PI / 180;
        const swap = Math.abs(Math.sin(rz)) > Math.abs(Math.cos(rz));
        const hx = (swap ? sy : sx) / 2, hy = (swap ? sx : sy) / 2;
        // model／parts：p[2] 係底部 z；普通 box／cyl：p[2] 係中心 z（省略時 box 貼地、cyl 當中心）
        const pz = Number(p[2] ?? (isModel ? 0 : (String(it.t || '').toLowerCase() === 'box' ? sz / 2 : 0)));
        const z0 = isModel ? pz : pz - sz / 2, z1 = isModel ? pz + sz : pz + sz / 2;
        return { cx: Number(p[0]), cy: Number(p[1]), z0, z1, hx, hy, sx, sy, sz, isModel, name: it.name || it.model || 'item' };
      };
      for (const [ii, it] of items.entries()) {
        checkParts(`sets.${sn}.items[${ii}]`, it);
        const t = String((it && it.t) || 'box').toLowerCase();
        if (!it.model && t !== 'model' && !Array.isArray(it.parts) && !['box', 'plane', 'cyl', 'sph'].includes(t)) {
          errors.push(`sets.${sn}.items[${ii}]: 未知 set item 類型 "${t}"（可用 box/plane/cyl/sph 或 model/parts）`);
        }
      }
      // 逐件 model 核對：① 嵌入牆身／高盒體（如牆、衣櫃）② 懸空（底部無支撐）
      for (const m of items.map(boxOf).filter((b) => b && b.isModel)) {
        const mArea = 4 * m.hx * m.hy;
        for (const o of items.map(boxOf).filter((b) => b && !b.isModel && b.sz >= 1.2)) {
          const ox = Math.min(m.cx + m.hx, o.cx + o.hx) - Math.max(m.cx - m.hx, o.cx - o.hx);
          const oy = Math.min(m.cy + m.hy, o.cy + o.hy) - Math.max(m.cy - m.hy, o.cy - o.hy);
          const oz = Math.min(m.z1, o.z1) - Math.max(m.z0, o.z0);
          if (ox > 0.02 && oy > 0.02 && oz > 0.1) {
            const overlap = ox * oy;
            if (overlap / Math.max(mArea, 1e-6) > 0.12 || Math.min(ox, oy) > 0.06) {
              warnings.push(`sets.${sn}: model "${m.name}" 有 ${(overlap / mArea * 100).toFixed(0)}% 底面嵌入／穿入高盒體（${o.sx}×${o.sy}×${o.sz} @ ${o.cx},${o.cy} z${o.z0.toFixed(2)}–${o.z1.toFixed(2)}）——檢查是否貼錯牆／座向錯（例：電腦桌、顯示器埋牆）；先用 --clay 出圖當面核對再入 refs`);
              break;
            }
          }
        }
        if (m.z0 > 0.06) {
          const sup = items.map(boxOf).filter((b) => b && b !== m).some((b) => {
            const ox = Math.min(m.cx + m.hx, b.cx + b.hx) - Math.max(m.cx - m.hx, b.cx - b.hx);
            const oy = Math.min(m.cy + m.hy, b.cy + b.hy) - Math.max(m.cy - m.hy, b.cy - b.hy);
            return ox > 0.02 && oy > 0.02 && Math.abs(b.z1 - m.z0) <= 0.06;
          });
          if (!sup) warnings.push(`sets.${sn}: model "${m.name}" 底部 z=${m.z0.toFixed(2)} 懸空（下面 6cm 內無支撐平面）——例：檯燈要放喺幾面高度（pz＝幾面 topZ）`);
        }
      }
    }
  }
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
    // 2026-12-27 起已移除 60 秒（1440 幀）限制，不再就此警告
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
      if (c && c.build != null && !['male', 'female', 'neutral', 'm', 'f', 'man', 'woman', '男', '女', '男性', '女性'].includes(String(c.build).toLowerCase())) {
        errors.push(`${tag}: cast[${ci}].build 必須是 male／female／neutral（或男／女）`);
      }
      if (c && c.rig != null && !['mannequin', 'v2', 'legacy', 'v1', 'cylinder', 'old'].includes(String(c.rig).toLowerCase())) {
        errors.push(`${tag}: cast[${ci}].rig 必須是 mannequin（預設）或 legacy`);
      }
      if (c && c.pose != null && typeof c.pose !== 'string' && typeof c.pose !== 'object') {
        errors.push(`${tag}: cast[${ci}].pose 必須是預設名字串或物件（{preset,overrides,armRaise...}）`);
      }
      if (c && c.rigAnim != null && !Array.isArray(c.rigAnim)) {
        errors.push(`${tag}: cast[${ci}].rigAnim 必須是關鍵幀陣列`);
      }
      for (const [ri, rk] of (c && Array.isArray(c.rigAnim) ? c.rigAnim : []).entries()) {
        if (!rk || typeof rk !== 'object') { errors.push(`${tag}: cast[${ci}].rigAnim[${ri}] 必須是物件`); continue; }
        if (!Number.isFinite(Number(rk.f))) errors.push(`${tag}: cast[${ci}].rigAnim[${ri}] 缺少數字 f`);
        for (const [jn, jv] of Object.entries(rk)) {
          if (jn === 'f' || jn === 'pose' || jn === 'hand_R' || jn === 'hand_L') continue;
          if (Array.isArray(jv) && jv.length < 3) errors.push(`${tag}: cast[${ci}].rigAnim[${ri}].${jn} 必須是 [rx,ry,rz]（度）`);
        }
      }
      if (c && c.actions != null && !Array.isArray(c.actions)) {
        errors.push(`${tag}: cast[${ci}].actions 必須是動作陣列（{name,f0,f1,cycleFrames,amp}）`);
      }
      if (c && c.ik != null && (typeof c.ik !== 'object' || Array.isArray(c.ik))) {
        errors.push(`${tag}: cast[${ci}].ik 必須是物件（{hand_R,hand_L,foot_R,foot_L}）`);
      }
      for (const [ai, a] of (c && c.anim ? c.anim : []).entries()) {
        if (a && a.p && (!Array.isArray(a.p) || a.p.length < 2)) errors.push(`${tag}: cast[${ci}].anim[${ai}] 的 p 必須是 [x,y]`);
      }
    }
    for (const [pi, pr] of (s && Array.isArray(s.props) ? s.props : []).entries()) {
      checkParts(`${tag}: props[${pi}]`, pr);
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
// 目標分鏡全集覆蓋硬閘（2026-12-28 用戶定）：分鏡白模（T-004/R-004/G-003）的 spec.shots 必須逐一覆蓋目標分鏡全部 shotId，
// 少一鏡即 FAIL（r15 曾漏 SH08–SH12 5 鏡）；並檢查 handheld=0、每鏡 frames 5+17k。R-001/whitebox＝原片拆解白模，不套分鏡覆蓋。
const previzDir = dirname(specPath);
const branchDir = resolve(previzDir, '..', '..');
const isOriginalWhitebox = /[\\/]R-001[\\/]whitebox$/i.test(previzDir) || /[\\/]R-001[\\/]whitebox$/i.test(outDir);
if (!isOriginalWhitebox) {
  const specCoverage = checkWhiteboxSpecCoverage(branchDir, spec, { outDir, whiteboxDir: previzDir });
  if (specCoverage.overall === 'FAIL') {
    console.error('[whiteboxPreviz] ✗ 目標分鏡全集覆蓋硬閘 FAIL：');
    for (const f of specCoverage.fails) console.error(`  - ${f}`);
    fail('白模 spec.shots 未覆蓋 T-003 全部分鏡（或 handheld／frames 違規）；不渲染白模');
  }
  if (specCoverage.applicable) {
    log(`目標分鏡全集覆蓋：PASS（spec ${specCoverage.specIds.length}/${specCoverage.targetIds.length} 鏡，逐一對應目標分鏡；handheld=0）`);
  }
}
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
if (args.clay) runClay();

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
      '--stills', String(frameList || '1'), '--outdir', qaDir,
      ...(args.samples ? ['--samples', String(args.samples)] : [])], { encoding: 'utf8', windowsHide: true, maxBuffer: 64 * 1024 * 1024, timeout: 15 * 60 * 1000 });
    if (r.status !== 0) { console.error((r.stdout || '') + (r.stderr || '')); fail(`鏡 ${shot.code} 靜格渲染失敗（exit ${r.status}）`); }
    log(`鏡 ${shot.code} 靜格 f=${frameList} → ${qaDir}（${((Date.now() - t0) / 1000).toFixed(1)}s）`);
  }
  if (args['stills-only'] || args['only-stills']) process.exit(0);
}

const dryRun = !!args['dry-run'];
const results = [];
let failed = 0;

function finish3dResult(shot, sec) {
  const code = String(shot.code);
  const clip = join(clipsDir, `${code}.mp4`);
  const frames = Number(shot.frames);
  if (!existsSync(clip)) {
    failed += 1;
    console.error(`[whiteboxPreviz] ✗ 鏡 ${code} 沒有輸出檔案：${clip}`);
    return;
  }
  const probe = probeVideo(ffprobe, clip);
  if (probe && probe.frames !== frames) {
    failed += 1;
    console.error(`[whiteboxPreviz] ✗ 鏡 ${code} 輸出 ${probe.frames} 幀 ≠ spec ${frames} 幀（檔案 ${clip}）`);
    return;
  }
  log(`鏡 ${code} ✓ ${frames} 幀／${probe ? probe.durationSec : (frames / fps).toFixed(3)}s｜${probe ? `${probe.width}×${probe.height}` : ''}｜耗時 ${sec}s（${(sec / frames).toFixed(2)} s/幀）`);
  results.push({ code, shotId: shot.shotId || null, frames, clip: `clips/${code}.mp4`, renderSec: sec, secPerFrame: Number((sec / frames).toFixed(3)), probe });
}

function renderOneShot3d(shot) {
  const code = String(shot.code);
  const clip = join(clipsDir, `${code}.mp4`);
  const frames = Number(shot.frames);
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
    return;
  }
  finish3dResult(shot, sec);
}

// ---- 3D 白模 clips：--batch-size（預設 8）鏡／Blender 進程；失敗未完成鏡自動逐一補渲
{
  const pending = [];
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
    if (dryRun) { log(`[dry-run] 將渲染鏡 ${code}：${frames} 幀（${(frames / fps).toFixed(2)}s）→ ${clip}`); results.push({ code, shotId: shot.shotId || null, frames, clip: `clips/${code}.mp4`, dryRun: true }); continue; }
    pending.push(shot);
  }
  if (pending.length) {
    for (let i = 0; i < pending.length; i += batchSize) {
      const chunk = pending.slice(i, i + batchSize);
      const doneMap = new Map();
      if (chunk.length > 1 && batchSize > 1) {
        const jobs = chunk.map((s) => ({ shot: String(s.code), out: join(clipsDir, `${s.code}.mp4`) }));
        log(`批量渲染 ${chunk.length} 鏡（同一 Blender 進程，省逐鏡 7–15s 啟動）：${chunk.map((s) => s.code).join('、')} …`);
        const rr = runBlenderJobBatch(jobs, 3 * 60 * 60 * 1000);
        for (const m of rr.done) doneMap.set(String(m.shot), m);
        if (rr.status !== 0 || rr.fail.length || doneMap.size < chunk.length) {
          console.warn(`[whiteboxPreviz] ⚠ 批量進程未完成全部鏡（exit ${rr.status}，done ${doneMap.size}/${chunk.length}）——未完成鏡逐一補渲`);
          for (const f of rr.fail) console.warn(`[whiteboxPreviz] ⚠ ${f.shot}：${f.error || 'failed'}`);
        }
      }
      for (const shot of chunk) {
        const m = doneMap.get(String(shot.code));
        if (m) finish3dResult(shot, Number(m.sec ?? 0));
        else renderOneShot3d(shot);
      }
    }
  }
}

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
  const listFile = join(clipsDir, '_concat_list.txt');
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
// 渲染後再核一次白模全鏈覆蓋（spec→manifest→逐鏡 clips 實測幀數→whitebox_master 實測幀數）；--no-master 時略過。
if (!isOriginalWhitebox && !args['no-master']) {
  const cov = evaluateStoryboardCoverage(branchDir, {
    stage: 'first', scope: 'whitebox', whiteboxDir: outDir, write: false, requireWhiteboxAudit: false,
  });
  if (cov.overall !== 'PASS') {
    console.error('[whiteboxPreviz] ✗ 白模影片全集覆蓋硬閘 FAIL：');
    for (const f of cov.fails) console.error(`  - ${f}`);
    process.exit(1);
  }
  log(`白模影片全集覆蓋：PASS（${cov.whitebox.total} 鏡／${cov.whitebox.expectedFrames} 幀，whitebox_master 實測 ${cov.whitebox.masterFrames ?? '?'} 幀；逐鏡 clips 幀數一致）`);
}
log(`✓ 完成：${ordered.length} 鏡／${manifest.totalFrames} 幀／${manifest.totalSec}s${master ? `，master=${join(outDir, master)}` : ''}`);
if (args.json) console.log(JSON.stringify(manifest, null, 2));
