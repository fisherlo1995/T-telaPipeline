// T-007 分鏡佇列共用庫（零依賴，Node >= 18）：對齊 17k+5、分段（2026-12-27 起已移除 <60 秒限制：只受 TELA 單次 storyboard ≤32 鏡限制，全片 ≤32 鏡＝單一段 A 一個 job）、A1/B1 命名、佇列讀寫、精準首尾幀抽取
// 設計依據：TELA chain 無重疊幀（0 幀），上一鏡最後一幀（frame N-1）作下一鏡 firstFrame keyframe，拼接為各鏡整段首尾相加。
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const FPS = 24;
export const MIN_FRAMES = 5;
export const ALIGN_STEP = 17;
// 2026-12-27 用戶定：移除 60 秒分段限制——一采／二采／超分全部以「整片一個任務」生成（≤32 鏡時單一段 A＝全片）。
// 只保留 TELA 單次 storyboard job 最多 32 分鏡的硬上限；>32 鏡才按分鏡邊界平均切成多段。
export const MAX_SEGMENT_SHOTS = 32; // TELA 單次 storyboard job 最多 32 分鏡（telaGenerate 硬檢）
export const MAX_SEGMENT_SEC = null; // 已移除每段秒數上限（保留常數名僅為相容；null＝不限）
export const MAX_SEGMENT_FRAMES = null; // 已移除每段幀數上限（保留常數名僅為相容；null＝不限）
export const STAGES = ['first', 'second', 'upscale'];
export const STAGE_SUFFIX = { first: '', second: '_second', upscale: '_upscale' };
export const STAGE_LABEL = { first: '一采', second: '二采', upscale: '超分' };

const here = dirname(fileURLToPath(import.meta.url));
export const SKILL_ROOT = resolve(here, '..');
export const T007_SCRIPTS = resolve(here);
export const T008_SCRIPTS = resolve(here);

export function nowIso() { return new Date().toISOString(); }

export function parseArgs(argv) {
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

// 17k+5 對齊（24fps）：最接近的 5+17k 幀；最短 5 幀（不設 ≥5 秒下限）
export function secondsToAlignedFrames(seconds) {
  const raw = Math.max(1, Math.round(Number(seconds) * FPS));
  const k = Math.max(0, Math.round((raw - MIN_FRAMES) / ALIGN_STEP));
  return MIN_FRAMES + ALIGN_STEP * k;
}
export function framesToSec(frames) { return Number((frames / FPS).toFixed(3)); }
export function isAlignedFrames(frames) {
  return Number.isInteger(frames) && frames >= MIN_FRAMES && (frames - MIN_FRAMES) % ALIGN_STEP === 0;
}

// 分段（2026-12-27 起不再限制每段幀數／秒數）：只按 TELA 單次 storyboard 最多 32 鏡切分；
// 全片 ≤32 鏡 → 單一段 A（覆蓋全片，不受 60 秒限制）；>32 鏡才按分鏡邊界切成最少段，並盡量平均（先最小化最大段長，同長再最小化平方和）。
export function partitionShots(shotFrames) {
  const n = shotFrames.length;
  if (!n) return [];
  const prefix = [0];
  for (const f of shotFrames) {
    const frames = Number(f);
    if (!Number.isFinite(frames) || frames <= 0) throw new Error(`分鏡幀數無效：${f}`);
    prefix.push(prefix[prefix.length - 1] + frames);
  }
  // dp[k][i]：前 i 鏡切成 k 段的最佳 { max, sq, prev }
  const dp = Array.from({ length: n + 1 }, () => new Array(n + 1).fill(null));
  dp[0][0] = { max: 0, sq: 0, prev: -1 };
  const maxK = Math.ceil(n / MAX_SEGMENT_SHOTS);
  for (let k = 1; k <= maxK; k += 1) {
    for (let i = 1; i <= n; i += 1) {
      let best = null;
      for (let j = k - 1; j < i; j += 1) {
        const base = dp[k - 1][j];
        if (!base) continue;
        if (i - j > MAX_SEGMENT_SHOTS) continue;
        const sum = prefix[i] - prefix[j];
        const cand = { max: Math.max(base.max, sum), sq: base.sq + sum * sum, prev: j };
        if (!best || cand.max < best.max || (cand.max === best.max && cand.sq < best.sq)) best = cand;
      }
      dp[k][i] = best;
    }
  }
  let bestK = -1;
  for (let k = 1; k <= maxK; k += 1) {
    if (dp[k][n]) { bestK = k; break; }
  }
  if (bestK < 0) throw new Error(`無法把 ${n} 鏡切成每段 ≤${MAX_SEGMENT_SHOTS} 鏡的分段`);
  const cuts = [];
  let i = n;
  for (let k = bestK; k >= 1; k -= 1) {
    const prev = dp[k][i].prev;
    cuts.unshift([prev, i]);
    i = prev;
  }
  return cuts.map(([a, b], idx) => ({
    id: segmentLetter(idx),
    index: idx,
    shotStartIndex: a,
    shotEndIndex: b, // exclusive
    frames: prefix[b] - prefix[a],
    startFrame: prefix[a],
    endFrame: prefix[b],
    alignedSec: framesToSec(prefix[b] - prefix[a]),
  }));
}
export function segmentLetter(index) {
  let n = Number(index) + 1;
  let s = '';
  while (n > 0) { n -= 1; s = String.fromCharCode(65 + (n % 26)) + s; n = Math.floor(n / 26); }
  return s;
}

// 由一組依序鏡頭（含 frames）產生 A1、A2…／B1… 代號與時間軸幀區間
export function assignShotCodes(shots) {
  const frames = shots.map((s) => Number(s.frames));
  const segments = partitionShots(frames);
  const items = [];
  for (const seg of segments) {
    let order = 0;
    for (let i = seg.shotStartIndex; i < seg.shotEndIndex; i += 1) {
      order += 1;
      const src = shots[i];
      items.push({
        ...src,
        code: `${seg.id}${order}`,
        segmentId: seg.id,
        segmentIndex: seg.index,
        orderInSegment: order,
        timelineStartFrame: src.timelineStartFrame ?? frames.slice(0, i).reduce((a, b) => a + b, 0),
        timelineEndFrame: (src.timelineStartFrame ?? frames.slice(0, i).reduce((a, b) => a + b, 0)) + Number(src.frames),
      });
    }
  }
  return { segments, items };
}

export function blankAudit() {
  return { status: 'pending', dir: null, finishedAt: null };
}
export function blankStage() {
  return { status: 'pending', jobId: null, file: null, frames: null, audit: blankAudit(), history: [], finishedAt: null };
}
export function blankSegmentStage() {
  return { status: 'pending', jobId: null, file: null, frames: null, planFile: null, sourceFile: null, origin: null, history: [], finishedAt: null };
}
export function segmentMasterFile(videoDir, segmentId, stage) {
  return join(videoDir, `${segmentId}_${stage}.mp4`);
}
export function fullMasterFile(videoDir, stage) {
  return join(videoDir, `master_${stage}.mp4`);
}
export function segmentJobFile(videoDir, segmentId, stage) {
  return join(videoDir, 'segments', `${segmentId}_${stage}_job.mp4`);
}
export function storyboardPlanFile(videoDir, segmentId, stage) {
  return join(videoDir, 'plans', `${segmentId}_${stage}_storyboard.json`);
}
export function fileSha256(file) {
  const hash = createHash('sha256');
  hash.update(readFileSync(file));
  return hash.digest('hex');
}
export function stageStateDigest(state, stage) {
  const parts = (state.items || []).map((it) => {
    const info = it.stages?.[stage] || {};
    return [it.code, info.jobId || '', info.frames ?? '', info.finishedAt || '', info.file ? String(info.file).toLowerCase() : ''].join('|');
  });
  return createHash('sha256').update(parts.join('\n')).digest('hex');
}
export function segmentStateDigest(state, segmentId, stage) {
  const parts = (state.items || []).filter((it) => it.segmentId === segmentId).map((it) => {
    const info = it.stages?.[stage] || {};
    return [it.code, info.jobId || '', info.frames ?? '', info.finishedAt || '', info.file ? String(info.file).toLowerCase() : ''].join('|');
  });
  return createHash('sha256').update(parts.join('\n')).digest('hex');
}

export function resolveAssetRef(entry, refsDir, manifest) {
  const raw = String(entry && typeof entry === 'object' ? (entry.file ?? entry.assetId ?? '') : entry).trim();
  if (!raw) return undefined;
  if (existsSync(raw)) return raw;
  const direct = join(refsDir, raw);
  if (existsSync(direct)) return direct;
  for (const ext of ['.PNG', '.png', '.jpg', '.jpeg', '.webp']) {
    const candidate = join(refsDir, `${raw}${ext}`);
    if (existsSync(candidate)) return candidate;
  }
  const upper = raw.toUpperCase();
  const hit = (manifest?.refs || []).find((r) => String(r.assetId || '').toUpperCase() === upper || String(r.file || '').toUpperCase() === upper);
  if (hit?.file && existsSync(join(refsDir, hit.file))) return join(refsDir, hit.file);
  return undefined;
}

// ── 白模 previz 影片接入（2026-12-27 用戶定；詳見 references/whitebox-previz.md）──────────────────
// T-007 鐵則：一采必須帶「逐鏡白模影片」作參考（TELA 佔位符 <Video 1>；圖片仍為 <Picture N>，視頻獨立編號）。
// 白模 clips 不塞進 telaAssets/refs（那裏只放圖片參考），而是放在 <branch>/<白模目錄>/clips/<code>.mp4：
//   R-004/whitebox（R 分鏡白模）｜G-003/whitebox（G 分鏡白模）｜G-004/whitebox（回退）｜T-004/whitebox
// 亦可用 segments.json 的 shots[].whiteboxClip 明確指定（相對 branch 的路徑或絕對路徑）。
export const WHITEBOX_SEARCH_DIRS = ['R-004/whitebox', 'G-003/whitebox', 'G-004/whitebox', 'T-004/whitebox'];

export function isWhiteboxClipRef(p) {
  const n = String(p || '').replace(/\\/g, '/').toLowerCase();
  return n.endsWith('.mp4') && n.includes('/whitebox/');
}

export function resolveWhiteboxClip(branchDir, shot) {
  const branch = resolve(branchDir);
  const explicit = shot && (shot.whiteboxClip || shot.whitebox);
  if (explicit) {
    const raw = String(explicit);
    for (const cand of [raw, join(branch, raw), join(branch, 'R-004', 'whitebox', raw), join(branch, 'G-003', 'whitebox', raw), join(branch, 'G-003', raw)]) {
      if (existsSync(cand)) return resolve(cand);
    }
  }
  const code = shot && shot.code;
  if (!code) return undefined;
  for (const dir of WHITEBOX_SEARCH_DIRS) {
    const p = join(branch, dir, 'clips', `${code}.mp4`);
    if (existsSync(p)) return p;
  }
  return undefined;
}

// 把白模 clip 附到該鏡 refs 尾端（先移除舊的白模 mp4，避免重複／殘留過期路徑）
export function withWhiteboxRef(refs, branchDir, shot) {
  const clean = (refs || []).filter((r) => !isWhiteboxClipRef(r));
  const wb = resolveWhiteboxClip(branchDir, shot);
  return { refs: wb ? [...clean, wb] : clean, whiteboxClip: wb || null };
}

export function countRefKinds(refs) {
  const list = (refs || []).map(String);
  const isVideo = (p) => /\.(mp4|mov|webm|mkv|avi|m4v)$/i.test(p);
  const isAudio = (p) => /\.(mp3|wav|m4a|aac|flac|ogg)$/i.test(p);
  const videos = list.filter(isVideo);
  const audios = list.filter(isAudio);
  const images = list.filter((p) => !isVideo(p) && !isAudio(p));
  return { images, videos, audios, total: list.length };
}

// refs 上限：圖片 ≤9 張（TELA 圖片上限）；逐鏡白模 clip ≤1 支（<Video 1>，不佔圖片名額；白模必為本鏡 clips/<code>.mp4）；音訊 ≤1
export function refsLimitError(refs, code) {
  const k = countRefKinds(refs);
  if (k.images.length > 9) return `${code} 參考圖 ${k.images.length} 張超過 9 張上限（白模影片不計入圖片上限）`;
  if (k.videos.length > 1) return `${code} 參考影片 ${k.videos.length} 支超過上限 1 支（逐鏡白模只送本鏡 clips/<code>.mp4 一支＝<Video 1>）`;
  if (k.audios.length > 1) return `${code} 參考音訊 ${k.audios.length} 支超過上限 1 支`;
  return null;
}

// 既有 shotQueue.json 的 items[].refs 是建佇列時的快照：每輪 shotQueue 啟動時用 segments.json 重新對齊，確保白模 clip 生效
export function syncWhiteboxRefs(state, branchDir) {
  const plan = buildShotPlan(branchDir);
  const byCode = new Map(plan.items.map((it) => [it.code, it]));
  let updated = 0;
  for (const item of state.items || []) {
    const src = byCode.get(item.code);
    if (!src) continue;
    const before = (item.refs || []).map(String).join('|');
    const after = (src.refs || []).map(String).join('|');
    if (before !== after) updated += 1;
    item.refs = src.refs || [];
    item.whiteboxClip = src.whiteboxClip || null;
  }
  return { updated, withWhitebox: (state.items || []).filter((it) => it.whiteboxClip).length, total: (state.items || []).length };
}

export function findLatestFile(dir, pattern) {
  if (!existsSync(dir)) return undefined;
  return readdirSync(dir).filter((f) => pattern.test(f)).sort().reverse().map((f) => join(dir, f))[0];
}

// 取得逐鏡生成計畫：優先讀 T-006 telaAssetManifest.json 的 shots[]（由 T-005 shotPrompts 產生）；
// 若無，直接由 T-005 videoPrompts*.json 的 shotPrompts[] 建立。回傳 { items, segments, manifest, t005, source }
export function buildShotPlan(branchDir) {
  const branch = resolve(branchDir);
  const telaDir = join(branch, 'T-006', 'telaAssets');
  const refsDir = join(telaDir, 'refs');
  const promptsDir = join(telaDir, 'prompts');
  const manifestFile = join(telaDir, 'telaAssetManifest.json');
  const manifest = existsSync(manifestFile) ? JSON.parse(readFileSync(manifestFile, 'utf8')) : null;
  const t005File = findLatestFile(join(branch, 'T-005'), /^videoPrompts.*\.json$/i);
  const t005 = t005File ? JSON.parse(readFileSync(t005File, 'utf8')) : null;
  // G 系列（G-剧情带货15秒技能四步流程）：優先讀 G-004/telaAssets/segments.json（g004-tela-assets.v2，逐鏡模式）；R 系列回退 R-005
  const g4TelaDir = join(branch, 'G-004', 'telaAssets');
  const g4SegFile = join(g4TelaDir, 'segments.json');
  const g4 = existsSync(g4SegFile) ? JSON.parse(readFileSync(g4SegFile, 'utf8').replace(/^\uFEFF/, '')) : null;
  const z5TelaDir = join(branch, 'R-005', 'telaAssets');
  const z5SegFile = join(z5TelaDir, 'segments.json');
  const z5 = existsSync(z5SegFile) ? JSON.parse(readFileSync(z5SegFile, 'utf8').replace(/^\uFEFF/, '')) : null;
  const series = g4 ? { data: g4, dir: g4TelaDir, file: g4SegFile, label: 'G-004', source: 'g004' }
    : (z5 ? { data: z5, dir: z5TelaDir, file: z5SegFile, label: 'R-005', source: 'z005' } : null);

  if (manifest && Array.isArray(manifest.shots) && manifest.shots.length) {
    const shots = manifest.shots.map((s) => ({ ...s, frames: Number(s.frames) }));
    const assigned = assignShotCodes(shots);
    // manifest.shots 的 code 必須與規則一致（若 manifest 已給 code，僅在缺少時補）
    const items = assigned.items.map((it, idx) => {
      const declared = shots[idx].code;
      if (declared && declared !== it.code) {
        throw new Error(`manifest.shots[${it.shId}] 代號 ${declared} ≠ 分段規則應為 ${it.code}（已移除 60 秒限制；僅每段 ≤32 鏡、分鏡邊界、A/B… 均分）`);
      }
      const rawRefs = (it.refs || []).map((r) => resolveAssetRef(r, refsDir, manifest)).filter(Boolean);
      const { refs, whiteboxClip } = withWhiteboxRef(rawRefs, branch, { ...it, code: it.code });
      const promptFile = it.promptFile ? (existsSync(it.promptFile) ? it.promptFile : join(promptsDir, it.promptFile)) : join(promptsDir, `${it.code}.txt`);
      const np = it.negativePromptFile ? (existsSync(it.negativePromptFile) ? it.negativePromptFile : join(promptsDir, it.negativePromptFile)) : join(promptsDir, 'np.txt');
      return { ...it, refs, whiteboxClip, promptFile, negativePromptFile: existsSync(np) ? np : null };
    });
    return { branch, items, segments: assigned.segments, manifest, t005, t005File, source: 'manifest' };
  }

  if (t005 && Array.isArray(t005.shotPrompts) && t005.shotPrompts.length) {
    const shots = t005.shotPrompts.map((s) => ({
      shotId: s.shId || s.shotId,
      storyboardStartSec: Number(s.startSec),
      storyboardEndSec: Number(s.endSec),
      frames: Number(s.alignedFrames ?? secondsToAlignedFrames(Number(s.endSec) - Number(s.startSec))),
      alignedSec: Number(s.alignedSec ?? framesToSec(Number(s.alignedFrames))),
      label: s.label || `${s.code || ''} ${s.shId || ''}`.trim(),
      refs: s.refs || [],
      whiteboxClip: s.whiteboxClip || s.whitebox || null,
      promptFile: s.promptFile || null,
      negativePromptFile: s.negativePromptFile || null,
      chain: s.chain !== false,
    }));
    const assigned = assignShotCodes(shots);
    const items = assigned.items.map((it) => {
      const code = (t005.shotPrompts.find((s) => (s.shId || s.shotId) === it.shotId) || {}).code;
      if (code && code !== it.code) {
        throw new Error(`T-005 shotPrompts ${it.shotId} 代號 ${code} ≠ 分段規則應為 ${it.code}`);
      }
      const rawRefs = (it.refs || []).map((r) => resolveAssetRef(r, refsDir, manifest)).filter(Boolean);
      const { refs, whiteboxClip } = withWhiteboxRef(rawRefs, branch, { ...it, code: it.code });
      const rawPrompt = it.promptFile ? (existsSync(it.promptFile) ? it.promptFile : join(promptsDir, it.promptFile)) : join(promptsDir, `${it.code}.txt`);
      const np = it.negativePromptFile ? (existsSync(it.negativePromptFile) ? it.negativePromptFile : join(promptsDir, it.negativePromptFile)) : join(promptsDir, 'np.txt');
      return { ...it, refs, whiteboxClip, promptFile: rawPrompt, negativePromptFile: existsSync(np) ? np : null };
    });
    return { branch, items, segments: assigned.segments, manifest, t005, t005File, source: 't005' };
  }

  if (series && Array.isArray(series.data.shots) && series.data.shots.length) {
    const sd = series.data;
    const sdDir = series.dir;
    const sdRefsDir = join(sdDir, 'refs');
    const shots = sd.shots.map((s) => ({
      shotId: s.shotId,
      code: s.code,
      storyboardStartSec: Number(s.startSec ?? 0),
      storyboardEndSec: Number(s.endSec ?? 0),
      frames: Number(s.frames),
      alignedSec: Number(s.alignedSec ?? framesToSec(Number(s.frames))),
      label: `${s.code || ''} ${s.shotId || ''}`.trim(),
      refs: s.refs || [],
      whiteboxClip: s.whiteboxClip || s.whitebox || null,
      promptFile: s.promptFile || null,
      negativePromptFile: s.negativePromptFile || null,
      chain: s.chain !== false,
    }));
    const assigned = assignShotCodes(shots);
    const items = assigned.items.map((it, idx) => {
      const declared = shots[idx].code;
      if (declared && declared !== it.code) {
        throw new Error(`${series.label} segments.json ${it.shotId} 代號 ${declared} ≠ 分段規則應為 ${it.code}`);
      }
      const rawRefs = (it.refs || []).map((r) => resolveAssetRef(r, sdRefsDir, { refs: sd.pool || [] })).filter(Boolean);
      const { refs, whiteboxClip } = withWhiteboxRef(rawRefs, branch, { ...it, code: it.code });
      const rawPrompt = it.promptFile ? (existsSync(it.promptFile) ? it.promptFile : join(sdDir, it.promptFile)) : join(sdDir, 'prompts', `${it.code}.txt`);
      const np = it.negativePromptFile ? (existsSync(it.negativePromptFile) ? it.negativePromptFile : join(sdDir, it.negativePromptFile)) : join(sdDir, 'prompts', 'np.txt');
      return { ...it, refs, whiteboxClip, promptFile: rawPrompt, negativePromptFile: existsSync(np) ? np : null };
    });
    return { branch, items, segments: assigned.segments, manifest: sd, t005, t005File: series.file, source: series.source };
  }

  throw new Error('找不到逐鏡資料：需要 G-004 或 R-005 的 telaAssets/segments.json 的 shots[]，或 T-006/telaAssets/telaAssetManifest.json 的 shots[]，或 T-005 videoPrompts*.json 的 shotPrompts[]（逐鏡 A1… 格式）');
}

export function queueFile(branchDir) { return join(resolve(branchDir), 'T-007', 'shotQueue.json'); }

// 僅用於舊版「同段共用一組全域 refs」摘要相容；2026-12-27 起 TELA storyboard 原生支援 shots[].refs 逐鏡參考，
// 生成端一律整段一個 job，不再用本函式擋逐鏡 refs 差異。
export function validateSegmentCommonRefs(segmentId, segmentItems) {
  if (!segmentItems.length) return [];
  const first = segmentItems[0];
  const base = (first.refs || []).map(String);
  if (!base.length) throw new Error(`段 ${segmentId} ${first.code} 缺少 refs（舊相容摘要需第一鏡至少 1 張圖；現行生成改走逐鏡 shots[].refs，不再呼叫本函式）`);
  const limitErr = refsLimitError(base, `${segmentId}/${first.code}`);
  if (limitErr) throw new Error(`段 ${segmentId} refs 超限：${limitErr}`);
  const norm = (list) => (list || []).map((p) => resolve(String(p)).toLowerCase()).join('|');
  for (const item of segmentItems.slice(1)) {
    if (norm(item.refs) !== norm(base)) {
      throw new Error(`段 ${segmentId} 分鏡 ${item.code} 的 refs 與 ${first.code} 不一致（僅舊版同段共用摘要相容檢查；現行同一 storyboard job 以 shots[].refs 逐鏡傳入，不呼叫本函式）`);
    }
  }
  return base;
}

export function buildQueueState(branchDir) {
  const plan = buildShotPlan(branchDir);
  const videoDir = join(plan.branch, 'T-007');
  mkdirSync(videoDir, { recursive: true });
  const items = plan.items.map((it) => {
    const item = {
      code: it.code,
      shotId: it.shotId,
      segmentId: it.segmentId,
      segmentIndex: it.segmentIndex,
      orderInSegment: it.orderInSegment,
      label: it.label || `${it.code}（${it.shotId}）`,
      storyboardStartSec: Number(it.storyboardStartSec ?? 0),
      storyboardEndSec: Number(it.storyboardEndSec ?? 0),
      frames: Number(it.frames),
      alignedSec: Number(it.alignedSec ?? framesToSec(it.frames)),
      timelineStartFrame: Number(it.timelineStartFrame ?? 0),
      timelineEndFrame: Number(it.timelineEndFrame ?? it.timelineStartFrame + it.frames),
      promptFile: it.promptFile,
      negativePromptFile: it.negativePromptFile || null,
      refs: it.refs || [],
      whiteboxClip: it.whiteboxClip || null,
      chain: it.chain !== false,
      stages: { first: blankStage(), second: blankStage(), upscale: blankStage() },
    };
    for (const stage of STAGES) {
      const file = expectedStageFile(videoDir, item.code, stage);
      if (existsSync(file)) item.stages[stage].file = file;
    }
    return item;
  });
  const segments = plan.segments.map((s) => {
    const segItems = items.filter((it) => it.segmentId === s.id).sort((a, b) => a.orderInSegment - b.orderInSegment);
    // 逐鏡 refs 模式（2026-12-27）：每鏡 refs 各自保存於 items[].refs，並以 TELA shots[].refs 傳入同一個 storyboard job；
    // 段層 refs 只是相容摘要（全部相同才有值），不再影響整段／逐鏡生成選擇。
    let refs = [];
    try { refs = validateSegmentCommonRefs(s.id, segItems); } catch { refs = []; }
    return {
      id: s.id,
      shotCodes: segItems.map((it) => it.code),
      shotIds: segItems.map((it) => it.shotId),
      startFrame: s.startFrame,
      endFrame: s.endFrame,
      frames: s.frames,
      alignedSec: s.alignedSec,
      refs,
    };
  });
  const segmentStages = {};
  for (const seg of segments) {
    segmentStages[seg.id] = {
      first: blankSegmentStage(),
      second: blankSegmentStage(),
      upscale: blankSegmentStage(),
    };
  }
  return {
    version: 4,
    mode: 'storyboard',
    fps: FPS,
    maxSegmentSec: null, // 2026-12-27 起移除每段 60 秒上限（一采／二采／超分整片一個 job）
    maxSegmentShots: MAX_SEGMENT_SHOTS,
    branchDir: plan.branch,
    createdAt: nowIso(),
    updatedAt: nowIso(),
    segments,
    segmentStages,
    approvals: { first: null, second: null },
    items,
  };
}

export function loadQueueState(branchDir, { create = true } = {}) {
  const file = queueFile(branchDir);
  if (existsSync(file)) {
    // 讀取重試：舊版寫入非原子，並行時可能短暫讀到半份 JSON
    let state = null;
    let lastErr = null;
    for (let attempt = 0; attempt < 20; attempt += 1) {
      try { state = JSON.parse(readFileSync(file, 'utf8')); lastErr = null; break; }
      catch (e) { lastErr = e; try { spawnSync(process.execPath, ['-e', 'setTimeout(()=>{},120)']); } catch { /* ignore */ } }
    }
    if (lastErr) throw lastErr;
    if (state && (state.mode === 'storyboard' || state.mode === 'perShot') && Array.isArray(state.items) && state.items.length) {
      // 舊版逐鏡佇列（mode=perShot／version 3）自動升級欄位；既有逐鏡資料保留，新流程用 --stage first --segment A --force 重跑分段 storyboard
      state.version = Math.max(Number(state.version) || 3, 4);
      state.mode = 'storyboard';
      state.segmentStages = state.segmentStages || {};
      state.approvals = state.approvals || { first: null, second: null };
      if (!state.approvals.first) state.approvals.first = null;
      if (!state.approvals.second) state.approvals.second = null;
      for (const item of state.items) {
        item.stages = item.stages || {};
        for (const stage of STAGES) {
          item.stages[stage] = { ...blankStage(), ...(item.stages[stage] || {}) };
          item.stages[stage].audit = { ...blankAudit(), ...(item.stages[stage].audit || {}) };
          item.stages[stage].history = Array.isArray(item.stages[stage].history) ? item.stages[stage].history : [];
        }
      }
      const segmentIds = [...new Set(state.items.map((it) => it.segmentId))];
      if (!Array.isArray(state.segments) || !state.segments.length) {
        state.segments = segmentIds.map((id) => ({
          id,
          shotCodes: state.items.filter((it) => it.segmentId === id).map((it) => it.code),
          shotIds: state.items.filter((it) => it.segmentId === id).map((it) => it.shotId),
          frames: state.items.filter((it) => it.segmentId === id).reduce((sum, it) => sum + Number(it.frames || 0), 0),
          alignedSec: framesToSec(state.items.filter((it) => it.segmentId === id).reduce((sum, it) => sum + Number(it.frames || 0), 0)),
        }));
      }
      for (const seg of state.segments) {
        if (!Array.isArray(seg.refs) || !seg.refs.length) {
          const segItems = state.items.filter((it) => it.segmentId === seg.id).sort((a, b) => a.orderInSegment - b.orderInSegment);
          try { seg.refs = validateSegmentCommonRefs(seg.id, segItems); } catch { seg.refs = segItems[0]?.refs || []; }
        }
        state.segmentStages[seg.id] = state.segmentStages[seg.id] || {};
        for (const stage of STAGES) {
          state.segmentStages[seg.id][stage] = { ...blankSegmentStage(), ...(state.segmentStages[seg.id][stage] || {}) };
          state.segmentStages[seg.id][stage].history = Array.isArray(state.segmentStages[seg.id][stage].history) ? state.segmentStages[seg.id][stage].history : [];
        }
      }
      return state;
    }
  }
  if (!create) throw new Error(`找不到逐鏡佇列：${file}（請先執行 shotQueue.mjs --folder "<分支>" --list 建立）`);
  const state = buildQueueState(branchDir);
  saveQueueState(branchDir, state);
  return state;
}

export function saveQueueState(branchDir, state) {
  state.updatedAt = nowIso();
  const file = queueFile(branchDir);
  mkdirSync(dirname(file), { recursive: true });
  // 原子寫：多個批次進程並行時，避免其他進程讀到寫到一半的 JSON（2026-12-30 事故：C 段 loadQueueState JSON.parse 失敗）
  const tmp = `${file}.${process.pid}.${Date.now()}.tmp`;
  try {
    writeFileSync(tmp, `${JSON.stringify(state, null, 2)}\n`, 'utf8');
    for (let attempt = 0; attempt < 12; attempt += 1) {
      try {
        renameSync(tmp, file);
        return;
      } catch (e) {
        const code = String(e?.code || '');
        if (!['EBUSY', 'EPERM', 'EACCES'].includes(code) || attempt === 11) throw e;
        try { Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 80 * (attempt + 1)); } catch {}
      }
    }
  } catch (e) {
    try { rmSync(tmp, { force: true }); } catch { /* ignore */ }
    throw e;
  }
}

export function expectedStageFile(videoDir, code, stage) {
  return join(videoDir, `${code}${STAGE_SUFFIX[stage]}.mp4`);
}

export function auditDirFor(branchDir, code, stage) {
  return join(resolve(branchDir), 'T-008', 'shots', `${code}${STAGE_SUFFIX[stage]}`);
}

// 逐鏡審計是否通過（T-008/shots/<code><suffix>/auditFindings.json verdict PASS）
export function shotAuditPassed(branchDir, code, stage) {
  const dir = auditDirFor(branchDir, code, stage);
  const findings = join(dir, 'auditFindings.json');
  if (!existsSync(findings)) return false;
  try {
    const data = JSON.parse(readFileSync(findings, 'utf8'));
    const verdict = String(data.verdict || '');
    return /PASS/i.test(verdict) && !/FAIL/i.test(verdict);
  } catch {
    return false;
  }
}

const FRAME_PROBE_CACHE_FILE = join(tmpdir(), 'tela-frame-probe-cache-v1.json');
let frameProbeCacheMem = null;
function frameProbeCache() {
  if (!frameProbeCacheMem) {
    try { frameProbeCacheMem = JSON.parse(readFileSync(FRAME_PROBE_CACHE_FILE, 'utf8')); } catch { frameProbeCacheMem = {}; }
    if (!frameProbeCacheMem || typeof frameProbeCacheMem !== 'object') frameProbeCacheMem = {};
  }
  return frameProbeCacheMem;
}
function frameProbeKey(file) {
  try { const st = statSync(file); return `${resolve(String(file))}|${st.size}|${Math.round(st.mtimeMs)}`; } catch { return `${resolve(String(file))}|?`; }
}
function rememberFrameProbe(file, frames) {
  if (!Number.isFinite(frames) || frames <= 0) return;
  const c = frameProbeCache();
  const k = frameProbeKey(file);
  if (c[k] === frames) return;
  c[k] = frames;
  try { writeFileSync(FRAME_PROBE_CACHE_FILE, JSON.stringify(c)); } catch { /* best-effort cache */ }
}

export function probeFrameCount(file) {
  // 2026-12-29 Windows 修正：先查「路徑＋大小＋mtime」快取，再讀容器 nb_frames（免 -count_frames 全程掃描）；若無 nb_frames 才回退 -count_frames。
  // 背景：本機 Node spawnSync('ffprobe') 連續 spawn 約 12 次後，Windows Job 會把父 Node 整棵終止（exit -1、無錯誤堆疊），
  // 導致 coverage／shotQueue 靜默退出；快取可跨程序累積，header nb_frames 已足夠精確（MP4 寫入 nb_frames），保留 fallback 兼容無 header 檔。
  const cache = frameProbeCache();
  const key = frameProbeKey(file);
  if (Number.isFinite(cache[key]) && cache[key] > 0) return cache[key];
  const quick = spawnSync('ffprobe', [
    '-v', 'error', '-select_streams', 'v:0',
    '-show_entries', 'stream=nb_frames', '-of', 'json', file,
  ], { encoding: 'utf8', windowsHide: true });
  if (quick.status === 0) {
    try {
      const stream = JSON.parse(quick.stdout || '{}').streams?.[0] || {};
      const b = parseInt(String(stream.nb_frames || '').trim(), 10);
      if (Number.isFinite(b) && b > 0) { rememberFrameProbe(file, b); return b; }
    } catch { /* fall through to -count_frames */ }
  }
  const run = spawnSync('ffprobe', [
    '-v', 'error', '-select_streams', 'v:0', '-count_frames',
    '-show_entries', 'stream=nb_read_frames,nb_frames', '-of', 'json', file,
  ], { encoding: 'utf8', windowsHide: true });
  if (run.status !== 0) return NaN;
  try {
    const stream = JSON.parse(run.stdout || '{}').streams?.[0] || {};
    const a = parseInt(String(stream.nb_read_frames || '').trim(), 10);
    if (Number.isFinite(a) && a > 0) { rememberFrameProbe(file, a); return a; }
    const b = parseInt(String(stream.nb_frames || '').trim(), 10);
    if (Number.isFinite(b) && b > 0) { rememberFrameProbe(file, b); return b; }
    return NaN;
  } catch {
    return NaN;
  }
}

export function probeMedia(file) {
  const run = spawnSync('ffprobe', [
    '-v', 'error', '-show_entries',
    'format=duration:stream=codec_type,codec_name,width,height,r_frame_rate,nb_read_frames,sample_rate,channels,duration',
    '-count_frames', '-of', 'json', file,
  ], { encoding: 'utf8', windowsHide: true });
  if (run.status !== 0) return null;
  try {
    const data = JSON.parse(run.stdout || '{}');
    const v = (data.streams || []).find((s) => s.codec_type === 'video') || {};
    const a = (data.streams || []).find((s) => s.codec_type === 'audio') || null;
    return {
      duration: Number(data.format?.duration || 0),
      width: Number(v.width || 0),
      height: Number(v.height || 0),
      fps: String(v.r_frame_rate || '24/1'),
      codec: String(v.codec_name || ''),
      frames: parseInt(String(v.nb_read_frames || '').trim(), 10) || NaN,
      videoDuration: Number(v.duration || 0),
      audioDuration: a ? Number(a.duration || 0) : 0,
      hasAudio: Boolean(a),
      audioCodec: a ? String(a.codec_name || '') : null,
      sampleRate: a ? Number(a.sample_rate || 0) : null,
      channels: a ? Number(a.channels || 0) : null,
    };
  } catch {
    return null;
  }
}

// 精準抽指定幀（index 0 起算；index < 0 代表倒數第 |index| 幀：-1＝最後一幀）
export function extractFrame(file, index, outPng) {
  if (!existsSync(file)) return false;
  let idx = Number(index);
  if (idx < 0) {
    const total = probeFrameCount(file);
    if (!Number.isFinite(total) || total < 1) return false;
    idx = total + idx;
  }
  if (idx < 0) return false;
  mkdirSync(dirname(outPng), { recursive: true });
  const run = spawnSync('ffmpeg', [
    '-y', '-v', 'error', '-i', file,
    '-vf', `select=eq(n\\,${idx})`, '-fps_mode', 'passthrough', '-frames:v', '1', '-update', '1', outPng,
  ], { encoding: 'utf8', windowsHide: true });
  return run.status === 0 && existsSync(outPng);
}
export function extractFirstFrame(file, outPng) { return extractFrame(file, 0, outPng); }
export function extractLastFrame(file, outPng) { return extractFrame(file, -1, outPng); }

export function parseGenOutput(stdout) {
  const text = String(stdout || '');
  const jobMatch = text.match(/任務 ID：([0-9a-f-]{36})/i);
  const savedMatch = text.match(/已保存成片：([^\r\n]+)/);
  const outMatch = text.match(/輸出影片：([^\r\n]+)/);
  let report;
  const idx = text.lastIndexOf('\n{');
  if (idx >= 0) {
    try { report = JSON.parse(text.slice(idx + 1)); } catch { /* ignore */ }
  }
  return {
    jobId: jobMatch ? jobMatch[1] : report?.jobId,
    saved: savedMatch ? savedMatch[1].trim() : report?.savedFinalVideo,
    outputPath: outMatch ? outMatch[1].trim() : report?.outputPath,
    shotOutputs: Array.isArray(report?.shotOutputs) ? report.shotOutputs : [],
    savedShotVideos: Array.isArray(report?.savedShotVideos) ? report.savedShotVideos : [],
    report,
  };
}

// 無 TELA shotOutputs 時的本地保險：按分鏡 frames 用 ffmpeg 逐幀精準切出（trim start_frame/end_frame；有音軌同步 atrim）
export function splitVideoByFrames(srcFile, items, outFiles) {
  if (!existsSync(srcFile)) throw new Error(`找不到要切分的影片：${srcFile}`);
  const media = probeMedia(srcFile);
  if (!media || !media.width || !media.height) throw new Error(`無法 probe 影片：${srcFile}`);
  if (items.length !== outFiles.length) throw new Error('splitVideoByFrames 的 items 與 outFiles 數量不一致');
  const hasAudio = Boolean(media.hasAudio);
  let startFrame = 0;
  for (let i = 0; i < items.length; i += 1) {
    const item = items[i];
    const frames = Number(item.frames);
    const endFrame = startFrame + frames;
    const target = outFiles[i];
    mkdirSync(dirname(target), { recursive: true });
    const args = [
      '-y', '-hide_banner', '-loglevel', 'error', '-i', srcFile,
      '-vf', `trim=start_frame=${startFrame}:end_frame=${endFrame},setpts=PTS-STARTPTS`,
    ];
    if (hasAudio) args.push('-af', `atrim=start=${startFrame / FPS}:end=${endFrame / FPS},asetpts=PTS-STARTPTS`);
    args.push('-c:v', 'libx264', '-preset', 'medium', '-crf', '18', '-pix_fmt', 'yuv420p');
    if (hasAudio) args.push('-c:a', 'aac', '-b:a', '192k');
    args.push('-movflags', '+faststart', target);
    const run = spawnSync('ffmpeg', args, { encoding: 'utf8', windowsHide: true, maxBuffer: 64 * 1024 * 1024 });
    if (run.status !== 0) throw new Error(`ffmpeg 切分 ${item.code || i + 1} 失敗：${(run.stderr || '').slice(-500)}`);
    const actual = probeFrameCount(target);
    if (Number.isFinite(actual) && actual !== frames) {
      throw new Error(`切分 ${item.code || i + 1} 後 ${actual} 幀 ≠ 預期 ${frames} 幀（${target}）`);
    }
    startFrame = endFrame;
  }
  const expected = items.reduce((sum, item) => sum + Number(item.frames), 0);
  if (Number.isFinite(media.frames) && media.frames !== expected) {
    throw new Error(`來源影片 ${media.frames} 幀 ≠ 分鏡合計 ${expected} 幀（${srcFile}）`);
  }
  return outFiles;
}