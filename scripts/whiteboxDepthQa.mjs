#!/usr/bin/env node
// whiteboxDepthQa.mjs — 白模 sidecar look（depth／silhouette）自動 QA（2027-01-02）
// 前置：whiteboxPreviz.mjs --looks depth,silhouette 已出 <whitebox>/looks/<code>_depth.mp4／<code>_silhouette.mp4
//       及 looks/looks_manifest.json（depth 的每鏡固定 near／far）。
// 做甚麼：逐鏡讀 silhouette（主體遮罩：角色／道具／特效）＋ depth（灰階，near＝白 255、far＝黑 0），計
//   ① 主體遮罩覆蓋率（首／中／尾／中位）② bbox 高度／寬度／畫面中心 ③ 主體中位 depth（米）
//   ④ 相鄰鏡轉場：前鏡尾格 vs 後鏡首格主體 depth 跳變 ⑤ warning（空鏡／穿幫、全畫幅遮罩、尾格大面積出畫、
//   景別 vs storyboard shotSize 粗略對照、depth range 過闊）。
// 只寫 <whitebox>/qa/depthQa.json；warning only，唔改 whiteboxAudit.json、唔係 hard gate（唔會擋 T-007）。
//
// 用法：node whiteboxDepthQa.mjs --folder "<branch>" [--whitebox "<dir>"] [--json] [--no-write] [--strict]
//        [--max-frames 60] [--ffmpeg <ffmpeg.exe>] [--ffprobe <ffprobe.exe>]
// 退出碼：0 完成（有 warning 仍 0；--strict 時有 warning → 1）；1 讀取／解碼失敗；2 用法錯誤。
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, isAbsolute, join, resolve } from 'node:path';

const WHITEBOX_DIRS = ['T-004/whitebox', 'R-004/whitebox', 'G-003/whitebox', 'G-004/whitebox', 'R-001/whitebox'];
const SCALE_W = 192; // 分析用闊度（細圖，夠計遮罩／bbox／深度中位數）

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
const log = (m) => console.log(`[whiteboxDepthQa] ${m}`);
const die = (m, code = 1) => { console.error(`[whiteboxDepthQa] ✗ ${m}`); process.exit(code); };
const usage = () => console.log('用法：node whiteboxDepthQa.mjs --folder "<branch>" [--whitebox "<dir>"] [--json] [--no-write] [--strict] [--max-frames 60] [--ffmpeg <exe>] [--ffprobe <exe>]');

function findBinary(explicit, envKey, kind) {
  const c = [];
  if (explicit) c.push(String(explicit));
  if (process.env[envKey]) c.push(process.env[envKey]);
  if (kind === 'ffmpeg') c.push('D:\\Los-TELA-WebUI-Windows\\bin\\ffmpeg.exe');
  else c.push('D:\\Los-TELA-WebUI-Windows\\bin\\ffprobe.exe', 'D:\\Los-TELA-WebUI-Windows\\bin\\ffmpeg.exe');
  for (const x of c) if (x && existsSync(x)) return x;
  const probe = spawnSync('where', [kind], { encoding: 'utf8', windowsHide: true });
  if (probe.status === 0) {
    const hit = (probe.stdout || '').split(/\r?\n/).map((s) => s.trim()).filter(Boolean)[0];
    if (hit) return hit;
  }
  return kind;
}

const isFile = (p) => { try { return existsSync(p) && statSync(p).isFile(); } catch { return false; } };
const readJson = (p) => JSON.parse(readFileSync(p, 'utf8').replace(/^\uFEFF/, ''));

function resolveWhiteboxDir(branch, explicit) {
  if (explicit) {
    const p = isAbsolute(String(explicit)) ? resolve(String(explicit)) : resolve(branch || '.', String(explicit));
    return isFile(join(p, 'previz.json')) ? p : null;
  }
  for (const rel of WHITEBOX_DIRS) {
    const p = join(branch, rel);
    if (isFile(join(p, 'previz.json'))) return p;
  }
  return null;
}

function findStoryboard(branch) {
  if (!branch) return null;
  const cands = ['T-003/storyboard60s.json', 'T-003/storyboard.json', 'G-002/storyboard_v3.json', 'G-002/storyboard.json', 'R-004/storyboard_v3.json', 'R-004/storyboard.json'];
  for (const rel of cands) {
    const p = join(branch, rel);
    if (!isFile(p)) continue;
    try { const j = readJson(p); if (Array.isArray(j.shots) && j.shots.length) return { file: rel, shots: j.shots }; } catch { /* try next */ }
  }
  return null;
}

function shotSizeClass(text) {
  const t = String(text || '');
  if (!t) return null;
  const hasWide = /全景|远景|大远景/.test(t);
  const hasClose = /特写/.test(t);
  const hasNear = /近景/.test(t);
  if (hasWide && (hasClose || hasNear)) return { cls: 'move', raw: t };
  if (hasClose) return { cls: 'close', raw: t };
  if (hasWide) return { cls: 'wide', raw: t };
  if (hasNear || /中景/.test(t)) return { cls: 'medium', raw: t };
  return { cls: 'other', raw: t };
}

function probeClip(ffprobe, file) {
  const r = spawnSync(ffprobe, ['-v', 'error', '-count_frames', '-select_streams', 'v:0',
    '-show_entries', 'stream=width,height,nb_read_frames', '-of', 'json', file], { encoding: 'utf8', windowsHide: true, maxBuffer: 16 * 1024 * 1024 });
  if (r.status !== 0) return null;
  try {
    const s = (JSON.parse(r.stdout).streams || [])[0] || {};
    const w = Number(s.width), h = Number(s.height), frames = Number(s.nb_read_frames);
    if (!(w > 0 && h > 0 && frames > 0)) return null;
    return { width: w, height: h, frames };
  } catch { return null; }
}

// ffmpeg → 縮細灰階 raw frames（192 闊、偶數高）
function readGrayFrames(ffmpeg, file, origW, origH) {
  const w2 = SCALE_W;
  const r = spawnSync(ffmpeg, ['-v', 'error', '-i', file, '-vf', `scale=${w2}:-2:flags=area`, '-f', 'rawvideo', '-pix_fmt', 'gray', '-'],
    { windowsHide: true, maxBuffer: 512 * 1024 * 1024 });
  if (r.status !== 0 || !r.stdout || !r.stdout.length) return null;
  const buf = r.stdout;
  let h2 = Math.max(2, 2 * Math.round((origH * w2 / origW) / 2));
  if (buf.length % (w2 * h2) !== 0) {
    const alt = [h2 - 2, h2 + 2, h2 - 4, h2 + 4].find((h) => h >= 2 && buf.length % (w2 * h) === 0);
    if (alt) h2 = alt;
  }
  if (buf.length % (w2 * h2) !== 0) return null;
  return { buf, w: w2, h: h2, frames: buf.length / (w2 * h2) };
}

function medianOf(arr) {
  const a = arr.filter((v) => v != null && Number.isFinite(v)).sort((x, y) => x - y);
  if (!a.length) return null;
  const m = Math.floor(a.length / 2);
  return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2;
}
const round = (v, d = 3) => (v == null || !Number.isFinite(v) ? null : Number(v.toFixed(d)));

function maskFrameStats(mask, depth, off, w, h) {
  let cnt = 0, x0 = w, x1 = -1, y0 = h, y1 = -1;
  const hist = new Uint32Array(256);
  let depthCount = 0;
  for (let y = 0; y < h; y += 1) {
    const row = off + y * w;
    for (let x = 0; x < w; x += 1) {
      if (mask[row + x] > 127) {
        cnt += 1;
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (y < y0) y0 = y;
        if (y > y1) y1 = y;
        if (depth) {
          const d = depth[row + x];
          if (d > 0) { hist[d] += 1; depthCount += 1; }
        }
      }
    }
  }
  const n = w * h;
  let dMedian = null;
  if (depthCount > 0) {
    const half = depthCount / 2;
    let acc = 0;
    for (let v = 1; v < 256; v += 1) { acc += hist[v]; if (acc >= half) { dMedian = v; break; } }
  }
  return {
    coverage: cnt / n,
    bboxH: cnt > 0 ? (y1 - y0 + 1) / h : 0,
    bboxW: cnt > 0 ? (x1 - x0 + 1) / w : 0,
    centerX: cnt > 0 ? ((x0 + x1) / 2 + 0.5) / w : null,
    centerY: cnt > 0 ? ((y0 + y1) / 2 + 0.5) / h : null,
    dMedian,
    touchesEdge: cnt > 0 && (x0 <= 0 || y0 <= 0 || x1 >= w - 1 || y1 >= h - 1),
  };
}

function sampleIndices(n, maxFrames) {
  if (n <= maxFrames) return Array.from({ length: n }, (_, i) => i);
  const set = new Set();
  for (let i = 0; i < maxFrames; i += 1) set.add(Math.round(i * (n - 1) / (maxFrames - 1)));
  return [...set].sort((a, b) => a - b);
}

function main() {
  if (args.help || args.h) { usage(); process.exit(0); }
  if (!args.folder && !args.whitebox) { usage(); die('缺少 --folder "<branch>" 或 --whitebox "<dir>"', 2); }
  const branch = args.folder ? resolve(String(args.folder)) : null;
  const wbDir = resolveWhiteboxDir(branch, args.whitebox ? String(args.whitebox) : null);
  if (!wbDir) die(`找不到白模目錄（需 T-004/whitebox、R-004/whitebox、G-003/whitebox 或 G-004/whitebox，內含 previz.json）：${branch || args.whitebox}`, 2);
  const specFile = join(wbDir, 'previz.json');
  let spec;
  try { spec = readJson(specFile); } catch (e) { die(`previz.json 無法解析：${e.message}`); }
  const specShots = Array.isArray(spec.shots) ? spec.shots : [];
  if (!specShots.length) die('previz.json 沒有 shots[]');

  const looksManifestFile = join(wbDir, 'looks', 'looks_manifest.json');
  let looksManifest = null;
  if (isFile(looksManifestFile)) { try { looksManifest = readJson(looksManifestFile); } catch { looksManifest = null; } }
  const lookByKey = new Map();
  for (const e of (looksManifest && Array.isArray(looksManifest.shots) ? looksManifest.shots : [])) {
    if (e && e.code && e.look) lookByKey.set(`${e.code}|${e.look}`, e);
  }

  const ffmpeg = findBinary(args.ffmpeg, 'FFMPEG_PATH', 'ffmpeg');
  const ffprobe = findBinary(args.ffprobe, 'FFPROBE_PATH', 'ffprobe');
  const maxFrames = Math.max(3, Number(args['max-frames'] || 60) || 60);

  const branchGuess = branch || resolve(wbDir, '..', '..');
  const sb = findStoryboard(branchGuess);
  const sbByShotId = new Map();
  for (const s of (sb ? sb.shots : [])) if (s && s.id) sbByShotId.set(String(s.id), s);

  const shotsOut = [];
  const byCode = new Map();
  const errors = [];
  let warningsTotal = 0;

  for (const s of specShots) {
    const code = String(s.code || '').trim();
    const specFrames = Number(s.frames);
    const shotId = String(s.shotId || code);
    const depthEntry = lookByKey.get(`${code}|depth`) || null;
    const silEntry = lookByKey.get(`${code}|silhouette`) || null;
    const depthFile = depthEntry && depthEntry.file ? join(wbDir, String(depthEntry.file)) : null;
    const silFile = silEntry && silEntry.file ? join(wbDir, String(silEntry.file)) : null;
    const hasDepth = !!(depthFile && isFile(depthFile));
    const hasSil = !!(silFile && isFile(silFile));
    const sbShot = sbByShotId.get(shotId) || null;
    const shotSizeRaw = sbShot ? String((sbShot.compositionLock && sbShot.compositionLock.shotSize) || sbShot.shotSize || '') : '';
    if (!hasDepth && !hasSil) {
      shotsOut.push({ code, shotId, skipped: true, reason: '無 depth／silhouette sidecar clip（先跑 whiteboxPreviz.mjs --looks depth,silhouette）', storyboardShotSize: shotSizeRaw || null });
      continue;
    }
    const warnings = [];
    const addWarn = (kind, msg) => warnings.push({ kind, severity: 'warn', msg });

    const silProbe = hasSil ? probeClip(ffprobe, silFile) : null;
    const depthProbe = hasDepth ? probeClip(ffprobe, depthFile) : null;
    if (hasSil && !silProbe) { errors.push(`${code}: silhouette clip 無法讀取（${silFile}）`); continue; }
    if (hasDepth && !depthProbe) { errors.push(`${code}: depth clip 無法讀取（${depthFile}）`); continue; }
    if (silProbe && specFrames && silProbe.frames !== specFrames) addWarn('look_frames_mismatch', `silhouette clip ${silProbe.frames} 幀 ≠ spec ${specFrames} 幀`);
    if (depthProbe && specFrames && depthProbe.frames !== specFrames) addWarn('look_frames_mismatch', `depth clip ${depthProbe.frames} 幀 ≠ spec ${specFrames} 幀`);

    const base = silProbe || depthProbe;
    const silFrames = hasSil ? readGrayFrames(ffmpeg, silFile, base.width, base.height) : null;
    const depthFrames = hasDepth ? readGrayFrames(ffmpeg, depthFile, depthProbe.width, depthProbe.height) : null;
    if (hasSil && !silFrames) { errors.push(`${code}: silhouette clip 解碼失敗（ffmpeg）`); continue; }
    if (hasDepth && !depthFrames) { errors.push(`${code}: depth clip 解碼失敗（ffmpeg）`); continue; }

    const n = silFrames ? silFrames.frames : depthFrames.frames;
    const w = silFrames ? silFrames.w : depthFrames.w;
    const h = silFrames ? silFrames.h : depthFrames.h;
    const maskSrc = silFrames ? 'silhouette' : 'depth>4(all geometry)';
    const near = depthEntry && depthEntry.near != null ? Number(depthEntry.near) : null;
    const far = depthEntry && depthEntry.far != null ? Number(depthEntry.far) : null;
    const hasRange = near != null && far != null && Number.isFinite(near) && Number.isFinite(far) && far > near;
    const zOf = (d) => (d == null ? null : (hasRange ? near + (1 - d / 255) * (far - near) : null));

    const idxs = sampleIndices(n, maxFrames);
    const fr = [];
    for (const i of idxs) {
      const off = i * w * h;
      let maskArr, depthArr = null;
      if (silFrames) {
        maskArr = silFrames.buf.subarray(off, off + w * h);
        if (depthFrames && depthFrames.w === w && depthFrames.h === h) depthArr = depthFrames.buf.subarray(off, off + w * h);
      } else {
        // 無 silhouette：用 depth>4 當遮罩（會包埋場景；只作後備）
        const seg = depthFrames.buf.subarray(off, off + w * h);
        const m = Buffer.alloc(w * h);
        for (let k = 0; k < m.length; k += 1) m[k] = seg[k] > 4 ? 255 : 0;
        maskArr = m; depthArr = seg;
      }
      const st = maskFrameStats(maskArr, depthArr, 0, w, h);
      st.frame = i + 1;
      st.z = zOf(st.dMedian);
      fr.push(st);
    }
    const cov = fr.map((f) => f.coverage);
    const covFirst = cov[0], covLast = cov[cov.length - 1], covMedian = medianOf(cov);
    const zAll = fr.map((f) => f.z).filter((v) => v != null);
    const zFirst = fr[0] ? fr[0].z : null;
    const zLast = fr[fr.length - 1] ? fr[fr.length - 1].z : null;
    const zMedian = medianOf(zAll);
    const bboxHMedian = medianOf(fr.map((f) => f.bboxH));
    const bboxWMedian = medianOf(fr.map((f) => f.bboxW));
    const centerXMedian = medianOf(fr.map((f) => f.centerX));

    // ---- warnings（heuristic，全部都係 warning，唔係 hard gate）
    const emptyCount = fr.filter((f) => f.coverage < 0.002).length;
    if (emptyCount >= Math.ceil(fr.length / 2)) {
      addWarn('empty_subject_mask', `主體遮罩空白（${emptyCount}/${fr.length} 個取樣格 coverage < 0.2%）——核對係咪空鏡／反打穿幫（拍到場景外）／silhouette look 無角色`);
    } else if (emptyCount > 0) {
      const list = fr.filter((f) => f.coverage < 0.002).map((f) => f.frame).slice(0, 12);
      addWarn('empty_frames', `${emptyCount}/${fr.length} 個取樣格主體遮罩近乎空白（幀 ${list.join('、')}${emptyCount > 12 ? '…' : ''}）——可能角色全出畫／被遮／穿幫`);
    }
    if (covMedian != null && covMedian > 0.90) addWarn('mask_near_full_frame', `主體遮罩中位覆蓋 ${(covMedian * 100).toFixed(1)}% 接近全畫幅——鏡頭可能過近／相機貼住角色／模型遮住鏡頭`);
    if (covMedian != null && covMedian > 0.02 && covLast != null && covLast < Math.max(0.008, covMedian * 0.15)) {
      addWarn('subject_exit_end', `尾格主體遮罩大幅縮水（中位 ${(covMedian * 100).toFixed(1)}% → 尾格 ${(covLast * 100).toFixed(2)}%）——如非有意出畫／淡出，檢查走位／機位`);
    }
    const ssc = shotSizeClass(shotSizeRaw);
    if (ssc && ssc.cls === 'close' && bboxHMedian != null && bboxHMedian < 0.30) {
      addWarn('shot_size_vs_storyboard', `分鏡景別〔${ssc.raw}〕但白模主體 bbox 高度只佔 ${(bboxHMedian * 100).toFixed(0)}%——景別似偏遠（特寫門檻 < 30% 為 heuristic）`);
    }
    if (ssc && ssc.cls === 'wide' && covMedian != null && bboxHMedian != null && bboxHMedian > 0.97 && covMedian > 0.55) {
      addWarn('shot_size_vs_storyboard', `分鏡景別〔${ssc.raw}〕但白模主體遮罩佔 ${(covMedian * 100).toFixed(0)}%、bbox 高 ${(bboxHMedian * 100).toFixed(0)}%——景別似偏近（heuristic）`);
    }
    if (hasRange) {
      const span = far - near;
      const step = span / 255;
      if (span > 25 && step > 0.1) addWarn('depth_range_wide', `depth near ${near}m／far ${far}m（跨度 ${span.toFixed(1)}m，1 級灰階≈${step.toFixed(2)}m）——主體深度對比偏低，可接受但睇圖讀深度會較粗`);
    }
    warningsTotal += warnings.length;

    const rec = {
      code, shotId, analyzed: true,
      maskSource: maskSrc,
      lookClips: { depth: hasDepth ? String(depthEntry.file) : null, silhouette: hasSil ? String(silEntry.file) : null },
      frames: { spec: specFrames || null, silhouette: silProbe ? silProbe.frames : null, depth: depthProbe ? depthProbe.frames : null, analyzed: fr.length },
      nearM: hasRange ? near : null, farM: hasRange ? far : null,
      coverage: { first: round(covFirst, 4), median: round(covMedian, 4), last: round(covLast, 4), min: round(Math.min(...cov), 4), max: round(Math.max(...cov), 4) },
      bboxHeightMedian: round(bboxHMedian, 4), bboxWidthMedian: round(bboxWMedian, 4), centerXMedian: round(centerXMedian, 4),
      zMeters: { first: round(zFirst, 2), median: round(zMedian, 2), last: round(zLast, 2) },
      storyboardShotSize: shotSizeRaw || null,
      storyboardFile: sb ? sb.file : null,
      warnings,
      samples: fr.map((f) => ({ frame: f.frame, coverage: round(f.coverage, 4), bboxH: round(f.bboxH, 4), z: round(f.z, 2) })),
    };
    byCode.set(code, rec);
    shotsOut.push(rec);
  }

  // ---- 相鄰鏡轉場（深度跳變，warning only）
  const transitions = [];
  for (let i = 1; i < specShots.length; i += 1) {
    const a = byCode.get(String(specShots[i - 1].code));
    const b = byCode.get(String(specShots[i].code));
    if (!a || !b || !a.analyzed || !b.analyzed) continue;
    const z1 = a.zMeters.last, z2 = b.zMeters.first;
    if (z1 == null || z2 == null) { transitions.push({ from: a.code, to: b.code, verdict: 'skip', notes: '缺 depth 數值（near/far 或 depth clip）' }); continue; }
    const ratio = Math.max(z1, z2) / Math.max(0.05, Math.min(z1, z2));
    const warn = ratio > 1.6;
    const t = { from: a.code, to: b.code, prevLastZ: z1, nextFirstZ: z2, ratio: round(ratio, 2), verdict: warn ? 'warn' : 'ok', notes: '' };
    if (warn) {
      t.notes = `跨鏡主體中位深度跳變 ${z1}m → ${z2}m（×${ratio.toFixed(2)}）——如非有意切近／切遠，檢查機位／站位錨點`;
      warningsTotal += 1;
    }
    transitions.push(t);
  }

  const analyzed = shotsOut.filter((x) => x.analyzed === true).length;
  const report = {
    schema: 'whitebox-depth-qa.v1',
    generatedAt: new Date().toISOString(),
    whiteboxDir: wbDir,
    specFile: 'previz.json',
    looksManifest: isFile(looksManifestFile) ? 'looks/looks_manifest.json' : null,
    note: 'Warning-only QA（heuristic）。用 sidecar look（depth＋silhouette）量遮罩覆蓋／bbox／主體深度；唔改 whiteboxAudit.json，唔係 hard gate。depth 8-bit：z ≈ near + (1 − gray/255)×(far − near)。',
    depthRangeMode: looksManifest ? looksManifest.depthRangeMode || null : null,
    storyboardFile: sb ? sb.file : null,
    summary: { shots: specShots.length, analyzed, skipped: specShots.length - analyzed, warnings: warningsTotal, transitionsWarn: transitions.filter((t) => t.verdict === 'warn').length, errors: errors.length },
    shots: shotsOut,
    transitions,
    errors,
  };

  const qaFile = join(wbDir, 'qa', 'depthQa.json');
  if (args['no-write'] !== true) {
    mkdirSync(dirname(qaFile), { recursive: true });
    writeFileSync(qaFile, `${JSON.stringify(report, null, 2)}\n`, 'utf8');
  }
  if (args.json) console.log(JSON.stringify(report, null, 2));
  else {
    log(`白模 dir＝${wbDir}｜${specShots.length} 鏡（有 look：${analyzed}）｜warnings ${warningsTotal}｜轉場 warn ${report.summary.transitionsWarn}`);
    for (const r of shotsOut) {
      if (r.skipped) { log(`  - ${r.code}：略過（${r.reason}）`); continue; }
      const cov = r.coverage.median != null ? `${(r.coverage.median * 100).toFixed(1)}%` : '—';
      const bh = r.bboxHeightMedian != null ? `${(r.bboxHeightMedian * 100).toFixed(0)}%` : '—';
      const z = r.zMeters.median != null ? `${r.zMeters.median}m` : '—';
      log(`  ${r.code}：遮罩中位 ${cov}｜bbox 高 ${bh}｜主體深度中位 ${z}｜warnings ${r.warnings.length}${r.warnings.length ? `（${r.warnings.map((w) => w.kind).join('、')}）` : ''}`);
    }
    for (const t of transitions.filter((x) => x.verdict === 'warn')) log(`  ⚠ 轉場 ${t.from}→${t.to}：${t.notes}`);
    for (const e of errors) console.error(`[whiteboxDepthQa] ✗ ${e}`);
    if (args['no-write'] !== true) log(`報告 → ${qaFile}`);
  }
  if (errors.length) process.exit(1);
  if (args.strict && warningsTotal > 0) process.exit(1);
  process.exit(0);
}

main();
