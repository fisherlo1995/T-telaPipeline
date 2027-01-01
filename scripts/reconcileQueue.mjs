#!/usr/bin/env node
// reconcileQueue.mjs — job 結果回寫修正（2026-12-30 用戶定「需要修正，不要卡住」）
//
// 解決兩類「job 已完成但 shotQueue 仍卡住」：
//   1) 進程中途死掉（重開機／藍屏／代理超時）→ status=running 但 TELA 該 job 早已 completed，
//      片段其實已落檔 → 永遠「生成中」、永不審計、母版永不重拼（漁兵衛 A1/A7/A20/A24、爆炸 A4/A5）。
//   2) 整段超分 job 完成後未按 frames 切回各鏡 → 只有個別重跑的鏡入帳
//      （外星人 A 段 830f9608 740f、B 段 a1090805 757f 已超分，但隊列只有 B12 done）。
//
// 鐵律：
//   - 只翻「TELA 該 job 已 completed」的鏡；仍在 running／queued 的真任務一律不動。
//   - 若某鏡正被一條排隊中／生成中的新 job 覆蓋（提示詞逐字比對命中），一律不動，避免審舊片。
//   - 只寫 shotQueue.json（status / file / frames / audit:pending），審計仍由 autoFinish 起。
//
// 用法：
//   node reconcileQueue.mjs --folder "<分支目錄>" [--dry-run] [--quiet]
import { existsSync, readFileSync, writeFileSync, renameSync, mkdirSync, copyFileSync, readdirSync, statSync, utimesSync, unlinkSync } from 'node:fs';
import { join, dirname, basename } from 'node:path';
import http from 'node:http';
import { splitVideoByFrames, probeFrameCount } from './shotPlanLib.mjs';

const args = (() => {
  const out = {};
  const a = process.argv.slice(2);
  for (let i = 0; i < a.length; i += 1) {
    if (a[i].startsWith('--')) {
      const k = a[i].slice(2);
      const n = a[i + 1];
      if (n && !n.startsWith('--')) { out[k] = n; i += 1; } else out[k] = true;
    }
  }
  return out;
})();

const QUIET = !!args.quiet;
const DRY = !!args['dry-run'];
const branch = String(args.folder || '').split('/').join('\\').replace(/[\\]+$/, '');
if (!branch || !existsSync(branch)) { console.error('用法：node reconcileQueue.mjs --folder "<分支目錄>"'); process.exit(2); }

const VIDEO_DIR = join(branch, 'T-007');
const QUEUE_FILE = join(VIDEO_DIR, 'shotQueue.json');
const TELA_HOME = process.env.TELA_PIPELINE_HOME || 'D:\\Los-TELA-WebUI-Windows';
const LOG_FILE = join(TELA_HOME, 'state', 'reconcile', 'reconcile.log');
const ACTIVE_FILE = join(TELA_HOME, 'state', 'reconcile', 'lastRun.json');

function log(line) {
  const s = `[${new Date().toISOString()}] [${basename(branch)}] ${line}`;
  try {
    mkdirSync(dirname(LOG_FILE), { recursive: true });
    writeFileSync(LOG_FILE, `${s}\r\n`, { encoding: 'utf8', flag: 'a' });
  } catch {}
  if (!QUIET) console.log(s);
}
function readJson(f) { try { return JSON.parse(readFileSync(f, 'utf8')); } catch { return null; } }
function writeJsonAtomic(f, v) {
  const tmp = `${f}.${process.pid}.${Date.now()}.tmp`;
  writeFileSync(tmp, JSON.stringify(v, null, 2), 'utf8');
  renameSync(tmp, f);
}
function mtimeMs(f) { try { return statSync(f).mtimeMs; } catch { return 0; } }
function norm(p) { return String(p || '').replace(/\//g, '\\'); }

function expectedFile(code, stage) {
  if (stage === 'first') return join(VIDEO_DIR, `${code}.mp4`);
  return join(VIDEO_DIR, `${code}_${stage}.mp4`);
}
function auditDirFor(code, stage) {
  const suffix = stage === 'first' ? '' : `_${stage}`;
  return join(branch, 'T-008', 'shots', `${code}${suffix}`);
}

function httpGetJson(url) {
  return new Promise((resolve) => {
    const req = http.get(url, { timeout: 8000 }, (res) => {
      let body = '';
      res.setEncoding('utf8');
      res.on('data', (c) => { body += c; });
      res.on('end', () => { try { resolve(JSON.parse(body)); } catch { resolve(null); } });
    });
    req.on('error', () => resolve(null));
    req.on('timeout', () => { req.destroy(); resolve(null); });
  });
}

// ── 讀取提示詞檔（用於判斷某鏡是否正被新 job 覆蓋）────────────────────────────
function normPrompt(s) {
  return String(s || '').replace(/\s+/g, ' ').trim().toLowerCase();
}
// 2027-01-01 修（孫悟空 6f4a9969 已完成但被 2e0e1175 擋住回寫）：舊版只取前 160 字做指紋，
// 但同項目所有鏡共享同一段 Global language／CHARACTER LOCK 開頭 → 7 鏡武戲 running job 命中全部 29 鏡，
// activeCodes 把已完成嘅 20 鏡文戲都當「有新 job 覆蓋中」→ reconcile 永遠唔回寫。
// 改為用整份正規化提示詞比對（全等，或長文完整包含），唔再用短前綴。
function promptKey(s) {
  return normPrompt(s);
}
function promptsMatch(a, b) {
  const x = normPrompt(a);
  const y = normPrompt(b);
  if (!x || !y) return false;
  if (x === y) return true;
  if (x.length >= 500 && y.length >= 500 && (x.includes(y) || y.includes(x))) return true;
  return false;
}
function loadPromptIndex(items) {
  const idx = new Map();
  for (const item of items) {
    const f = item.promptFile;
    if (!f || !existsSync(f)) continue;
    try {
      const key = promptKey(readFileSync(f, 'utf8'));
      if (key.length >= 40) idx.set(item.code, key);
    } catch {}
  }
  return idx;
}
// 用 job 的 shots 提示詞逐字比對，判斷哪些鏡正被新 job 覆蓋
function activeCodesFromJobs(items, activeJobs, promptIdx) {
  const codes = new Set();
  for (const job of activeJobs) {
    const shots = Array.isArray(job.request?.shots) ? job.request.shots : [];
    const flat = shots.length ? shots : [{ prompt: job.request?.prompt || '' }];
    for (const sh of flat) {
      if (!normPrompt(sh.prompt)) continue;
      for (const item of items) {
        const want = promptIdx.get(item.code);
        if (!want) continue;
        if (promptsMatch(sh.prompt, want)) codes.add(item.code);
      }
    }
  }
  return codes;
}

// 2026-12-31 用戶最終定案：「只要 TELA 視頻完成生成，就必須在原對話發『继续』——少幾多幀都好，都係 T-008 審計嘅事。」
// fitFrames 唔再以「超出容差」為由返 null：只要輸出讀到有效幀數，一律按比例貼合切鏡（幀數差寫入 log／交審計）。
function framesTolerance(expected) { return Math.max(4, Math.round(expected * 0.02)); }
function fitFrames(items, actualTotal) {
  const expected = items.reduce((s, it) => s + Number(it.frames), 0);
  if (!Number.isFinite(actualTotal) || actualTotal <= 0 || !expected) return null;
  if (actualTotal === expected) return items.map((it) => ({ code: it.code, frames: Number(it.frames) }));
  let cum = 0; let prev = 0;
  return items.map((it) => {
    cum += Number(it.frames);
    const b = Math.round((cum / expected) * actualTotal);
    const n = b - prev;
    prev = b;
    return { code: it.code, frames: n };
  });
}

function markDone(item, stage, info) {
  const prev = item.stages[stage] || {};
  const history = Array.isArray(prev.history) ? [...prev.history] : [];
  if (prev.status === 'done' || prev.file || prev.jobId) {
    history.push({
      status: prev.status, file: prev.file, frames: prev.frames, jobId: prev.jobId,
      retiredAt: new Date().toISOString(), reason: `回寫修正前舊狀態（${info.why}）`,
    });
  }
  item.stages[stage] = {
    status: 'done',
    jobId: info.jobId || prev.jobId || null,
    segmentJobId: info.segmentJobId || null,
    origin: info.origin || 'reconcile',
    file: info.file,
    frames: info.frames,
    sourceJobId: info.jobId || null,
    audit: { status: 'pending', dir: auditDirFor(item.code, stage), finishedAt: null },
    history,
    finishedAt: new Date().toISOString(),
    anchorFirst: null,
    anchorLast: null,
    ...(info.reconciled ? { reconciled: info.reconciled } : {}),
  };
}

async function main() {
  const state = readJson(QUEUE_FILE);
  if (!state || !Array.isArray(state.items)) { log('找不到 shotQueue.json 或結構異常，跳過'); return; }
  const api = await httpGetJson('http://127.0.0.1:3002/api/jobs');
  if (!api || !Array.isArray(api.jobs)) { log('TELA /api/jobs 取不到，跳過（不冒改狀態風險）'); return; }

  const jobs = api.jobs;
  const byId = new Map(jobs.map((j) => [String(j.id), j]));
  const activeJobs = jobs.filter((j) => ['running', 'queued', 'pending'].includes(String(j.status)));
  const promptIdx = loadPromptIndex(state.items);
  const activeCodes = activeCodesFromJobs(state.items, activeJobs, promptIdx);
  const yesNo = (b) => (b ? '是' : '否');

  const changes = [];

  // ── 規則 1：逐鏡超分 job（upscaleInput = 本分支 T-007\<code>_second.mp4 全路徑）已完成 → 回寫 ──────────
  // 2026-12-31 r49 修（缺口 3）：舊版只按 basename（<code>_second）配對 → 跨 branch 同名片會亂配
  // （外星人 job 830f9608 曾誤配到其他 branch 同名片）；而且只認 T-007\<jobId>.mp4，死進程時 outputs\<jobId>.mp4 冇副本就搵唔到。
  // 改為：① upscaleInput 正規化全路徑精確等於 join(VIDEO_DIR, code+'_second.mp4')；② 輸出檔 T-007\<id>.mp4 或 TELA_HOME\outputs\<id>.mp4 二選一。
  const upscaleByInput = new Map();
  for (const job of jobs) {
    if (String(job.status) !== 'completed') continue;
    if (!/upscale/i.test(String(job.request?.mode || ''))) continue;
    const inputKey = norm(job.request?.upscaleInput || '').toLowerCase();
    if (!inputKey) continue;
    const outLocal = join(VIDEO_DIR, `${job.id}.mp4`);
    const outOutputs = join(TELA_HOME, 'outputs', `${job.id}.mp4`);
    const out = existsSync(outLocal) ? outLocal : (existsSync(outOutputs) ? outOutputs : null);
    if (!out) continue;
    const prev = upscaleByInput.get(inputKey);
    if (!prev || mtimeMs(out) > mtimeMs(prev.out)) upscaleByInput.set(inputKey, { job, out });
  }
  for (const item of state.items) {
    const cur = item.stages?.upscale;
    if (!cur || cur.status === 'done') continue;
    // 2026-12-31 r53（醫生救食物 A18 事故）：有 pendingRetakeJobId＝新重抽 job 已提交 → 交規則 2g 按嗰個 job 回寫，
    // 唔准俾呢度用「輸入路徑配對到嘅舊 completed job」搶先 markDone 蓋走 pendingRetakeJobId。
    if (cur.pendingRetakeJobId) continue;
    const inputKey = norm(join(VIDEO_DIR, `${item.code}_second.mp4`)).toLowerCase();
    const hit = upscaleByInput.get(inputKey);
    if (!hit) continue;
    const job = hit.job;
    const src = hit.out;
    if (activeCodes.has(item.code)) { log(`${item.code}：有新 job 覆蓋中，超分不回寫`); continue; }
    // 超分必須新過它自己的來源片（防止拿上一輪 12-23 的舊超分當新結果）
    const srcSecond = join(VIDEO_DIR, `${item.code}_second.mp4`);
    const finMs = Date.parse(job.finishedAt || '') || 0;
    const secondMs = mtimeMs(srcSecond);
    if (secondMs && finMs && finMs < secondMs - 60000) {
      log(`${item.code}：超分 job 早於二采片（${basename(srcSecond)}），屬舊輪結果，跳過`);
      continue;
    }
    const dst = expectedFile(item.code, 'upscale');
    const frames = probeFrameCount(src);
    const expectedFrames = Number(item.frames);
    if (!Number.isFinite(frames) || frames <= 0) {
      log(`${item.code}：超分輸出 ${frames} 幀（讀唔到有效幀數），跳過（不覆蓋）`);
      continue;
    }
    if (frames !== expectedFrames) log(`${item.code}：超分輸出 ${frames} 幀 ≠ 分鏡 ${expectedFrames} 幀（差 ${frames - expectedFrames}）→ 照回寫，幀數差交 T-008 審計判`);
    changes.push(`${item.code} 超分（逐鏡 job ${job.id.slice(0, 8)}）→ done${frames === expectedFrames ? '' : `（${expectedFrames}→${frames} 幀）`}`);
    if (!DRY) {
      copyFileSync(src, dst);
      // r50：保留來源 mtime（＝TELA 出片完成時間），continueWatch 的 quiet 才唔會被回寫時間誤當「仍在活動」而遲發继续
      markDone(item, 'upscale', { file: dst, frames, jobId: job.id, origin: 'perShot', why: '逐鏡超分 job 已完成未回寫', reconciled: 'perShotUpscaleJob' });
    }
  }

  // ── 規則 2：item.jobId 已完成 + 片段已落檔 → 補 done（進程中途死掉的殘留）────────
  // 2026-12-31 r48：`voided`（人工作廢標注，見 stageState.mjs）**唔可以**入候選——
  // TELA job 本身無 voided 狀態，夾硬回寫只會把作廢片／舊片重新標成 done，
  // 抹掉標注再引發「未生成完就發继续」。重跑由提交端更新 jobId、狀態轉 running，自然覆蓋。
  for (const item of state.items) {
    for (const stage of ['first', 'second']) {
      const cur = item.stages?.[stage];
      if (!cur || cur.status === 'done') continue;
      if (!['running', 'queued', 'failed', 'pending'].includes(String(cur.status))) continue;
      // 2026-12-31 r53（醫生救食物 A18 事故）：有 pendingRetakeJobId＝新重抽 job 已提交 → 必須交規則 2g 回寫。
      // 冇呢個守衛：新 job 一完成、activeCodes 一放行，呢度就會用「舊 jobId」搶先 markDone（配舊片），
      // 蓋走 pendingRetakeJobId → 新輸出永遠唔交付（A18 second：舊 36b75b92 蓋走新 60a8936f，10:12:09Z）。
      if (cur.pendingRetakeJobId) continue;
      // 重抽 job 已明確 failed／cancelled（規則 2g 標咗 retakeError）→ 保持 failed 等重抽，唔准用舊 completed jobId 復活舊片。
      if (cur.retakeError) continue;
      const jobId = String(cur.jobId || cur.batchJobId || '');
      if (!jobId) continue;
      const job = byId.get(jobId);
      if (!job || String(job.status) !== 'completed') continue;
      if (activeCodes.has(item.code)) { log(`${item.code}：有新 job 覆蓋中，${stage} 不回寫`); continue; }
      const finMs = Date.parse(job.finishedAt || job.updatedAt || '') || 0;
      // 舊片判據用 startedAt（舊片一定早於本 job 開始）；一個 job 出多鏡時，
      // 前段鏡的 mtime 本來就早於 job 完成時間，拿 finishedAt 比會把好片誤判成舊片而唔回寫。
      const startMs = Date.parse(job.startedAt || '') || 0;
      const lowerBound = startMs || finMs;
      const target = cur.file && existsSync(cur.file) ? cur.file : expectedFile(item.code, stage);
      if (!existsSync(target)) { log(`${item.code}：${stage} job 已完成但片段不存在（${basename(target)}），保留原狀態`); continue; }
      const fm = mtimeMs(target);
      if (lowerBound && fm < lowerBound - 600000) { log(`${item.code}：${stage} 片段早於 job 開始時間 10 分鐘以上，疑為舊片，跳過`); continue; }
      const frames = probeFrameCount(target);
      changes.push(`${item.code} ${stage}（job ${jobId.slice(0, 8)} 已完成）→ done`);
      if (!DRY) markDone(item, stage, { file: target, frames: Number.isFinite(frames) ? frames : Number(item.frames), jobId, origin: cur.origin || 'reconcile', why: 'job 已完成但狀態卡住', reconciled: 'completedJob' });
    }
  }

  // ── 規則 2b：階段被判作廢後，整段重跑 job 已完成 → 按提示詞指紋拆回各鏡（2026-12-31 r48）──
  // 場景：`--stage second --auto --force`／批量重抽把整段 job 交去 TELA，但 shotQueue 內 jobId 仍指住
  // 被判作廢的那個舊 job（漁兵衛 a030d705、爆炸 371d0551）→ job 完成後冇人回寫，階段永久卡住。
  // 安全閘（全部通過才動）：①只處理**已標 voided** 的階段，正常流程一律不碰；
  // ②新 job 開始時間必須晚於「被判作廢那批 job」的完成時間；③逐鏡提示詞指紋要對得上；
  // ④片段 mtime 不早於 job.startedAt − 10 分鐘；⑤幀數要在容差內。
  {
    const batchDone = jobs.filter((j) => String(j.status) === 'completed'
      && Array.isArray(j.request?.shots) && j.request.shots.length >= 2
      && Array.isArray(j.shotOutputs) && j.shotOutputs.length === j.request.shots.length);
    for (const stage of ['first', 'second']) {
      const voided = state.items.filter((it) => it.stages?.[stage]?.status === 'voided');
      if (voided.length < 2) continue;
      const voidedJobFinished = Math.max(0, ...voided.map((it) => {
        const st = it.stages[stage];
        const j = byId.get(String(st.voided?.jobId || st.jobId || ''));
        return j ? (Date.parse(j.finishedAt || '') || 0) : 0;
      }));
      for (const job of batchDone) {
        const startedMs = Date.parse(job.startedAt || '') || 0;
        if (!startedMs) continue;
        if (voidedJobFinished && startedMs < voidedJobFinished - 60000) continue;
        const outDir = dirname(String(job.outputPath || ''));
        const taken = new Set();
        const plan = [];
        for (let i = 0; i < job.request.shots.length; i += 1) {
          const key = promptKey(job.request.shots[i].prompt);
          if (!key || key.length < 40) continue;
          const it = voided.find((p) => {
            if (taken.has(p.code)) return false;
            const k = promptIdx.get(p.code);
            if (!k) return false;
            return promptsMatch(key, k);
          });
          if (!it) continue;
          const o = job.shotOutputs[i] || {};
          const src = join(outDir, String(o.filename || ''));
          if (!o.filename || !existsSync(src)) continue;
          if (mtimeMs(src) + 600000 < startedMs) continue;
          const frames = probeFrameCount(src);
          const expected = Number(it.frames);
          if (!Number.isFinite(frames) || frames <= 0) {
            log(`${it.code}：${stage} 整段 job ${String(job.id).slice(0, 8)} 第 ${i + 1} 鏡 ${frames} 幀（讀唔到有效幀數），跳過`);
            continue;
          }
          taken.add(it.code);
          plan.push({ item: it, src, frames, jobId: job.id });
        }
        if (!plan.length) continue;
        for (const p of plan) {
          if (activeCodes.has(p.item.code)) { log(`${p.item.code}：有新 job 覆蓋中，整段回寫跳過`); continue; }
          const dst = expectedFile(p.item.code, stage);
          changes.push(`${p.item.code} ${stage}（整段重跑 job ${String(p.jobId).slice(0, 8)} 已完成未回寫，覆蓋 voided）→ done`);
          if (!DRY) {
            copyFileSync(p.src, dst);
            markDone(p.item, stage, { file: dst, frames: p.frames, jobId: p.jobId, origin: 'batchRegen', why: '整段重跑 job 已完成未回寫', reconciled: 'batchJob' });
          }
        }
      }
    }
  }

  // ── 規則 2c：段二采整段 job 已完成但 segmentStages 冇回寫（jobId 仍 null）→ 按 frames 切回各鏡 ──
  // 2026-12-31 r48：g15 草船借箭 Gate 1 通過後提交了整段二采 job `fd560707`（32 鏡），
  // 但 `segmentStages.A.second` 只有 `status:'running'`、`jobId:null` —— 提交進程交完 job 就退出，
  // job 完成時冇人切鏡回寫，二采會永遠「生成中」。與規則 3（段超分）同構，只係對象換成 second。
  // 安全閘：**被判作廢的那個 job 永遠唔准切分**（漁兵衛 a030d705 就係咁——佢啲片其實係一采複本，
  // 一唔小心就會把 30 個作廢鏡重新標成 done，即係原地復活舊 bug）。
  {
    const voidedJobIds = new Set();
    const addVoid = (v) => { const s = String(v || '').replace(/-/g, '').toLowerCase(); if (s) voidedJobIds.add(s.slice(0, 8)); };
    for (const it of state.items) {
      for (const st of Object.values(it.stages || {})) {
        if (!st || st.status !== 'voided') continue;
        addVoid(st.voided?.jobId); addVoid(st.jobId);
      }
    }
    const segs2 = state.segmentStages || {};
    for (const segId of Object.keys(segs2)) {
      const segItems = state.items.filter((it) => it.segmentId === segId);
      if (segItems.length < 2) continue;
      const segStage = segs2[segId]?.second || {};
      if (String(segStage.status) === 'done' && segStage.jobId) continue;   // 已回寫，逐鏡交規則 2 處理
      const pending = segItems.filter((it) => it.stages?.second?.status !== 'done');
      if (!pending.length) continue;
      const firstDoneMs = Math.max(0, ...segItems.map((it) => Date.parse(it.stages?.first?.finishedAt || '') || 0));
      // 2026-12-31 r49d（女版悟空 6a9bd02e 一采被誤當二采）：firstDoneMs=0＝該段一采根本未回寫 → 段二采 job 唔可能
      // 早過一采存在，直接跳過交規則 2e 回寫一采（唔可以靠 `!firstDoneMs` 短路放行，否則一采 job 會被當二采複本）。
      if (!firstDoneMs) continue;
      const cand = jobs
        .filter((j) => String(j.status) === 'completed'
          && !/upscale/i.test(String(j.request?.mode || ''))
          && (j.request?.shots || []).length === segItems.length)
        .filter((j) => {
          if (voidedJobIds.has(String(j.id).replace(/-/g, '').toLowerCase().slice(0, 8))) return false;
          // 一采 job 的提示詞同二采一樣，只能靠「job 建立時間晚於該段一采完成」來排除一采 job
          const created = Date.parse(j.createdAt || j.startedAt || '') || 0;
          return created > firstDoneMs - 60000;
        })
        .sort((a, b) => (Date.parse(a.createdAt || '') || 0) - (Date.parse(b.createdAt || '') || 0));
      for (const job of cand) {
        // 2026-12-31 r48b：TELA 完成 storyboard job 後，整段輸出在 TELA_HOME\outputs\<jobId>.mp4，
        // 並已按鏡切好 outputs\<jobId>_shot_01..NN.mp4。舊版只認 T-007\<jobId>.mp4 → fd560707（g15 二采
        // 32 鏡，11:39 完成）永遠尋唔到 → 冇回寫 → continueWatch 誤判「32 鏡過期／作廢」叫重抽。
        const outLocal = join(VIDEO_DIR, `${job.id}.mp4`);
        const outOutputs = join(TELA_HOME, 'outputs', `${job.id}.mp4`);
        const out = existsSync(outLocal) ? outLocal : (existsSync(outOutputs) ? outOutputs : null);
        let splitShots = [];
        try {
          const od = join(TELA_HOME, 'outputs');
          const prefix = `${job.id}_shot_`;
          splitShots = readdirSync(od)
            .filter((n) => n.startsWith(prefix) && /\.mp4$/i.test(n))
            .sort((a, b) => Number(a.slice(prefix.length).replace(/\D+/g, '')) - Number(b.slice(prefix.length).replace(/\D+/g, '')))
            .map((n) => join(od, n));
        } catch {}
        const useSplit = splitShots.length === segItems.length;
        if (!out && !useSplit) continue;
        const hits = segItems.filter((it) => {
          const k = promptIdx.get(it.code);
          if (!k) return false;
          return (job.request.shots || []).some((sh) => promptsMatch(sh.prompt, k));
        }).length;
        if (hits < Math.ceil(segItems.length / 2)) {
          log(`段 ${segId}：job ${String(job.id).slice(0, 8)} 提示詞只對上 ${hits}/${segItems.length} 鏡，跳過`);
          continue;
        }
        const totalFrames2 = segItems.reduce((s, it) => s + Number(it.frames), 0);
        const actual = useSplit ? splitShots.reduce((s, f) => s + probeFrameCount(f), 0) : probeFrameCount(out);
        const fitted = fitFrames(segItems, actual);
        if (!fitted) { log(`段 ${segId}：二采輸出讀唔到有效幀數（${actual}），跳過切分`); continue; }
        if (actual !== totalFrames2) log(`段 ${segId}：二采輸出 ${actual} 幀 ≠ 段合計 ${totalFrames2} 幀（差 ${actual - totalFrames2}）→ 按比例貼合切分照回寫，交 T-008 審計判`);
        changes.push(useSplit
          ? `段 ${segId} 二采（job ${String(job.id).slice(0, 8)}）→ 用 TELA 已切好逐鏡輸出（outputs\\${String(job.id).slice(0, 8)}_shot_NN.mp4）回寫 ${pending.map((it) => it.code).join(',')}`
          : `段 ${segId} 二采（job ${String(job.id).slice(0, 8)}）→ 切分 ${pending.map((it) => it.code).join(',')}`);
        if (!DRY) {
          if (useSplit) {
            const pendingCodes = new Set(pending.map((it) => it.code));
            segItems.forEach((it, i) => {
              if (!pendingCodes.has(it.code)) return;
              const dst = expectedFile(it.code, 'second');
              copyFileSync(splitShots[i], dst);
              const frames = probeFrameCount(dst);
              markDone(it, 'second', {
                file: dst,
                frames: Number.isFinite(frames) ? frames : Number(it.frames),
                jobId: null,
                segmentJobId: job.id,
                origin: 'segmentJob',
                why: '整段二采已完成未切鏡（用 TELA 已切好逐鏡輸出）',
                reconciled: 'segmentSecondJob',
              });
            });
          } else {
            const tmpDir = join(VIDEO_DIR, 'segments', '_split', `reconcile_${segId}_second_${Date.now()}`);
            mkdirSync(tmpDir, { recursive: true });
            const tmpFiles = segItems.map((it) => join(tmpDir, `${it.code}_second.mp4`));
            try {
              splitVideoByFrames(out, fitted, tmpFiles);
            } catch (e) {
              log(`段 ${segId} 二采切分失敗：${e.message}`);
              continue;
            }
            const pendingCodes = new Set(pending.map((it) => it.code));
            segItems.forEach((it, i) => {
              if (!pendingCodes.has(it.code)) return;
              const dst = expectedFile(it.code, 'second');
              copyFileSync(tmpFiles[i], dst);
              const frames = probeFrameCount(dst);
              markDone(it, 'second', {
                file: dst,
                frames: Number.isFinite(frames) ? frames : Number(it.frames),
                jobId: null,
                segmentJobId: job.id,
                origin: 'segmentJob',
                why: '整段二采已完成未切鏡',
                reconciled: 'segmentSecondJob',
              });
            });
          }
          const segCopy = join(VIDEO_DIR, 'segments', `${segId}_second.mp4`);
          if (out && !existsSync(segCopy)) copyFileSync(out, segCopy);
          segs2[segId].second = {
            ...(segs2[segId].second || {}),
            status: 'done',
            jobId: job.id,
            file: segCopy,
            frames: Number.isFinite(actual) && actual > 0 ? actual : totalFrames2,
            origin: 'segmentJob',
            shotCodes: segItems.map((it) => it.code),
            finishedAt: new Date().toISOString(),
          };
        }
        break;
      }
    }
  }

  // ── 規則 2g-批量：同一項目同一階段（二采／超分）多鏡共用同一個 pendingRetakeJobId + pendingRetakeBatch ──
  // 2027-01-01 用戶定：同一階段多個問題鏡要合成同一個 TELA job。shotQueue 將各鏡上一階段分鏡檔
  // 串成來源影片，生成完輸出係一整條片；呢度按 pendingRetakeBatch.index 排序，再按各鏡 frames
  // （有幀數差時按比例貼合）一次過切回各鏡，逐鏡 markDone（重設審計 pending），唔可以當成單鏡整條覆蓋。
  {
    const outputsDir = join(TELA_HOME, 'outputs');
    const groups = new Map();
    for (const item of state.items) {
      for (const stage of ['first', 'second', 'upscale']) {
        const cur = item.stages?.[stage];
        const prId = cur && cur.pendingRetakeJobId ? String(cur.pendingRetakeJobId) : '';
        if (!prId || !cur.pendingRetakeBatch) continue;
        const key = `${stage}:${prId}`;
        if (!groups.has(key)) groups.set(key, { stage, prId, entries: [] });
        groups.get(key).entries.push(item);
      }
    }
    for (const { stage, prId, entries } of groups.values()) {
      const job = byId.get(prId);
      if (!job) { log(`批量 ${stage} pendingRetakeJobId ${prId.slice(0, 8)} 喺 /api/jobs 搵唔到，保留待查`); continue; }
      const st = String(job.status || '');
      const outOutputs = join(outputsDir, `${job.id}.mp4`);
      const outLocal = join(VIDEO_DIR, `${job.id}.mp4`);
      const outPath = job.outputPath && existsSync(String(job.outputPath)) ? String(job.outputPath) : null;
      const srcCandidate = [outPath, existsSync(outOutputs) ? outOutputs : null, existsSync(outLocal) ? outLocal : null].filter(Boolean)[0] || null;
      const persistFailedButProduced = st === 'failed'
        && Number(job.progress) >= 100
        && /persist job history|EPERM|EBUSY/i.test(String(job.error || ''))
        && Boolean(srcCandidate);
      if (st === 'completed' || persistFailedButProduced) {
        const src = srcCandidate;
        if (!src) { log(`批量 ${stage} 重抽 job ${prId.slice(0, 8)} 已完成但搵唔到輸出檔，保留待查`); continue; }
        entries.sort((a, b) => (Number(a.stages[stage].pendingRetakeBatch?.index) || 0) - (Number(b.stages[stage].pendingRetakeBatch?.index) || 0));
        const actual = probeFrameCount(src);
        if (!Number.isFinite(actual) || actual <= 0) { log(`批量 ${stage} 重抽輸出 ${actual} 幀（讀唔到有效幀數），唔切分`); continue; }
        const fitted = fitFrames(entries, actual);
        if (!fitted || fitted.length !== entries.length) { log(`批量 ${stage} 重抽無法按 frames 貼合切分（輸出 ${actual} 幀）`); continue; }
        const totalExpected = entries.reduce((s, it) => s + Number(it.frames), 0);
        if (actual !== totalExpected) log(`批量 ${stage} 重抽 job ${prId.slice(0, 8)} 輸出 ${actual} 幀 ≠ 分鏡合計 ${totalExpected} 幀 → 按比例貼合切回各鏡，交 T-008 審計判`);
        const tmpDir = join(VIDEO_DIR, 'segments', '_split', `batch_${prId.slice(0, 8)}_${Date.now()}`);
        mkdirSync(tmpDir, { recursive: true });
        const tmpFiles = fitted.map((f) => join(tmpDir, `${f.code}.mp4`));
        try {
          splitVideoByFrames(src, fitted, tmpFiles);
        } catch (e) {
          log(`批量 ${stage} 重抽 job ${prId.slice(0, 8)} 切分失敗：${e.message}`);
          continue;
        }
        changes.push(`批量 ${stage} job ${prId.slice(0, 8)} 完成 → ${entries.map((it, i) => `${it.code}(${fitted[i].frames}f)`).join('、')}`);
        if (!DRY) {
          for (let i = 0; i < entries.length; i += 1) {
            const item = entries[i];
            const dst = expectedFile(item.code, stage);
            copyFileSync(tmpFiles[i], dst);
            if (stage === 'second') {
              const prevUp = item.stages.upscale;
              const upHistory = Array.isArray(prevUp?.history) ? [...prevUp.history] : [];
              if (prevUp && (prevUp.status === 'done' || prevUp.file || prevUp.jobId)) {
                upHistory.push({ ...prevUp, retiredAt: new Date().toISOString(), reason: `${item.code} 二采批量重抽前舊超分版本` });
              }
              item.stages.upscale = {
                status: 'pending', jobId: null, segmentJobId: null, origin: null, file: null, frames: null,
                sourceJobId: null, audit: { status: 'pending', dir: auditDirFor(item.code, 'upscale'), finishedAt: null },
                history: upHistory, finishedAt: null, anchorFirst: null, anchorLast: null,
              };
            }
            const frames = probeFrameCount(dst);
            markDone(item, stage, {
              file: dst,
              frames: Number.isFinite(frames) ? frames : fitted[i].frames,
              jobId: job.id,
              origin: 'retakeBatch',
              why: `批量 ${stage} 同一個 job ${job.id.slice(0, 8)} 完成按 frames 切回`,
              reconciled: 'pendingRetakeBatchJob',
            });
          }
        }
      } else if (['failed', 'cancelled'].includes(st)) {
        changes.push(`批量 ${stage} job ${prId.slice(0, 8)} ${st} → ${entries.map((it) => it.code).join('、')} 清 pending、標 failed`);
        if (!DRY) {
          for (const item of entries) {
            const cur = item.stages[stage];
            cur.status = 'failed';
            delete cur.pendingRetakeJobId;
            delete cur.pendingRetakeAt;
            delete cur.pendingRetakeBatch;
            cur.retakeError = String(job.error || st).slice(0, 300);
          }
        }
      } else {
        log(`批量 ${stage} 重抽 job ${prId.slice(0, 8)} 仍係 ${st}，等（${entries.map((it) => it.code).join('、')}）`);
      }
    }
  }

  // ── 規則 2g：提交即寫嘅 pendingRetakeJobId（單鏡一采／二采／超分重抽）—— job 完成／失敗後回寫 ──────
  // 2026-12-31 r49（缺口 4）：shotQueue 改為 spawn 流式，一見 jobId 即寫 item.stages[stage].pendingRetakeJobId
  // （刻意唔改 status，避免生成途中被 continueWatch 當成「過期／作廢」而亂發通知）。
  // 提交進程中途死 → 呢條規則收尾：completed → 輸出檔覆蓋該鏡並 markDone；failed／cancelled → 清 pending、標 failed。
  {
    const outputsDir = join(TELA_HOME, 'outputs');
    for (const item of state.items) {
      for (const stage of ['first', 'second', 'upscale']) {
        const cur = item.stages?.[stage];
        const prId = cur && cur.pendingRetakeJobId ? String(cur.pendingRetakeJobId) : '';
        if (!prId) continue;
        if (cur.pendingRetakeBatch) continue; // 批量 job 已由上面規則 2g-批量 處理，唔可以當單鏡整條覆蓋
        if (activeCodes.has(item.code)) continue;
        const job = byId.get(prId);
        if (!job) { log(`${item.code}：${stage} pendingRetakeJobId ${prId.slice(0, 8)} 喺 /api/jobs 搵唔到，保留待查`); continue; }
        const st = String(job.status || '');
        const outLocal = join(VIDEO_DIR, `${job.id}.mp4`);
        const outOutputs = join(outputsDir, `${job.id}.mp4`);
        const outPath = job.outputPath && existsSync(String(job.outputPath)) ? String(job.outputPath) : null;
        const srcCandidate = [outPath, existsSync(outOutputs) ? outOutputs : null, existsSync(outLocal) ? outLocal : null].filter(Boolean)[0] || null;
        // TELA server 寫 jobs.json EPERM 時會將已完成輸出嘅 job 標 failed（progress 100＋輸出檔已落盤）→ 當完成回寫，唔好當失敗清走
        const persistFailedButProduced = st === 'failed'
          && Number(job.progress) >= 100
          && /persist job history|EPERM|EBUSY/i.test(String(job.error || ''))
          && Boolean(srcCandidate);
        if (st === 'completed' || persistFailedButProduced) {
          const src = srcCandidate;
          if (!src) { log(`${item.code}：${stage} 重抽 job ${prId.slice(0, 8)} 已完成但搵唔到輸出檔，保留待查`); continue; }
          const frames = probeFrameCount(src);
          const expected = Number(item.frames);
          if (!Number.isFinite(frames) || frames <= 0) {
            log(`${item.code}：${stage} 重抽輸出 ${frames} 幀（讀唔到有效幀數），唔覆蓋`);
            continue;
          }
          const dst = expectedFile(item.code, stage);
          changes.push(`${item.code} ${stage}（pendingRetake job ${prId.slice(0, 8)} 已完成未回寫）→ done（重設審計 pending）`);
          if (!DRY) {
            copyFileSync(src, dst);
            markDone(item, stage, { file: dst, frames, jobId: job.id, origin: 'perShot', why: '孤兒單鏡重抽 job（pendingRetakeJobId）已完成未回寫', reconciled: 'pendingRetakeJob' });
          }
        } else if (['failed', 'cancelled'].includes(st)) {
          changes.push(`${item.code} ${stage}（pendingRetake job ${prId.slice(0, 8)} ${st}）→ 清 pending、標 failed`);
          if (!DRY) {
            cur.status = 'failed';
            delete cur.pendingRetakeJobId;
            delete cur.pendingRetakeAt;
            cur.retakeError = String(job.error || st).slice(0, 300);
          }
        } else {
          log(`${item.code}：${stage} 重抽 job ${prId.slice(0, 8)} 仍係 ${st}，等`);
        }
      }
    }
  }

  // ── 規則 2d：孤兒單鏡重抽 job（二采）已完成但 shotQueue 冇記錄（提交進程喺 runTela 等待途中死）──
  // 2026-12-31 r48c：漁兵衛 A23 於 09:27 用 shotQueue --stage second --code A23 --force 提交（job 793dc892），
  // 但 shotQueue 單鏡重抽係 runTela() 阻塞等到完成之後才 saveQueueState → 進程中途死咗 → shotQueue.json
  // 完全冇寫過 jobId/status；job 13:12 完成之後 reconcile 規則 2 只認 cur.jobId（仍係舊 36b75b92）→
  // 永遠唔會回寫 → 新片擺喺 outputs 冇人審 → continueWatch 一直見舊 FAIL「已審 FAIL 待重抽」而且已發過 → 卡死。
  // 判據（全部要中）：① job completed、單鏡（shots ≤ 1）、非超分；② request.canvas/secondPassInput 精確等於
  // 本 branch T-007\<code>.mp4（即二采來源＝一采分鏡）；③ job 完成時間晚過現有 <code>_second.mp4 的 mtime；
  // ④ 輸出檔存在、幀數等於 item.frames（±容差）；⑤ 該鏡二采目前唔係 PASS（讀 auditFindings verdict）。
  {
    const outputsDir = join(TELA_HOME, 'outputs');
    const isPass = (code) => {
      try {
        const f = join(branch, 'T-008', 'shots', `${code}_second`, 'auditFindings.json');
        if (!existsSync(f)) return false;
        const d = readJson(f) || {};
        if (!/pass/i.test(String(d.verdict || ''))) return false;
        return statSync(f).mtimeMs + 2000 >= mtimeMs(expectedFile(code, 'second'));
      } catch { return false; }
    };
    const orphanJobs = jobs.filter((j) => {
      if (String(j.status) !== 'completed') return false;
      const r = j.request || {};
      if (/upscale/i.test(String(r.mode || ''))) return false;
      const n = Array.isArray(r.shots) ? r.shots.length : 0;
      return n <= 1;
    });
    // 同樣收容「EPERM 被標 failed 但輸出已落盤」嘅孤兒單鏡二采 job
    const orphanPersistFailedJobs = jobs.filter((j) => {
      if (String(j.status) !== 'failed' || Number(j.progress) < 100) return false;
      if (!/persist job history|EPERM|EBUSY/i.test(String(j.error || ''))) return false;
      const r = j.request || {};
      if (/upscale/i.test(String(r.mode || ''))) return false;
      const n = Array.isArray(r.shots) ? r.shots.length : 0;
      return n <= 1;
    });
    for (const item of state.items) {
      const cur = item.stages?.second;
      if (!cur || cur.status !== 'done') continue;
      if (activeCodes.has(item.code)) continue;
      if (isPass(item.code)) continue;
      const srcFirst = norm(join(VIDEO_DIR, `${item.code}.mp4`)).toLowerCase();
      const curFile = expectedFile(item.code, 'second');
      // 2026-12-31 r48f：copyFileSync 會保留來源 mtime（13:12:45）——佢早過 job.finishedAt（13:12:46）1 秒，
      // 所以單睇 mtime 會每 2 分鐘重複命中（15:18:17 就重複回寫一次、再將審計 reset pending，會弄壞進行中的審計）。
      // 改為同時睇 cur.finishedAt（markDone 會設做 now）＋ copy 後 utimes 設做 now。
      const curMs = Math.max(mtimeMs(curFile), Date.parse(cur.finishedAt || '') || 0);
      for (const job of [...orphanJobs, ...orphanPersistFailedJobs]) {
        const r = job.request || {};
        const canvas = norm(String(r.canvas || r.secondPassInput || '')).toLowerCase();
        if (!canvas || canvas !== srcFirst) continue;
        const jt = Date.parse(job.finishedAt || job.startedAt || '') || 0;
        if (!jt || jt <= curMs) continue;
        const out = join(outputsDir, String(job.outputFilename || `${job.id}.mp4`));
        const outAlt = join(VIDEO_DIR, `${job.id}.mp4`);
        const src = existsSync(out) ? out : (existsSync(outAlt) ? outAlt : null);
        if (!src) continue;
        const frames = probeFrameCount(src);
        const expected = Number(item.frames);
        if (!Number.isFinite(frames) || frames <= 0) continue;
        changes.push(`${item.code} second（孤兒單鏡重抽 job ${String(job.id).slice(0, 8)} 已完成未回寫）→ done（重設審計 pending）`);
        if (!DRY) {
          copyFileSync(src, curFile);
          try { const nowD = new Date(); utimesSync(curFile, nowD, nowD); } catch {}
          markDone(item, 'second', { file: curFile, frames, jobId: job.id, origin: 'perShot', why: '孤兒單鏡重抽 job 已完成未回寫（提交進程中途死）', reconciled: 'orphanPerShotSecondJob' });
        }
        break;
      }
    }
  }

  // ── 規則 2e：孤兒一采整段 storyboard job（segmentStages[seg].first 仲係 running／冇 jobId）已完成 → 回寫 ──
  // 2026-12-31 r49（缺口 1；女版悟空 6a9bd02e 29 鏡一采：segmentStages.A.first={status:'running',jobId:null}）：
  // 提交進程中途死 → jobId 冇寫入 → job 完成後 segmentStages／各鏡都冇人回寫 → 卡「生成中」。
  // 判據：① 非超分、冇 canvas／secondPassInput／upscaleInput（純一采）② shots 數＝該段鏡數
  // ③ 提示詞指紋命中 ≥ 一半 ④ 逐鏡幀數在容差內 ⑤ 冇任何 active job 蓋住呢段（真生成中一律唔碰）
  // ⑥ job 完成時間要晚過現有舊片 mtime（排除上一輪舊 job）⑦ 已被其他鏡認領嘅 job 唔重複用。
  // 若 segmentStages 已寫咗 jobId（r49 起提交即寫），只認嗰個 job。
  const segsAll = state.segmentStages || {};
  {
    const outputsDir = join(TELA_HOME, 'outputs');
    const jid = (x) => String(x || '').replace(/-/g, '').toLowerCase();
    const claimed = new Set();
    for (const it of state.items) for (const st of Object.values(it.stages || {})) {
      for (const k of ['jobId', 'segmentJobId', 'sourceJobId', 'batchJobId']) if (st && st[k]) claimed.add(jid(st[k]));
    }
    for (const segId of Object.keys(segsAll)) {
      const segItems = state.items.filter((it) => it.segmentId === segId).sort((a, b) => Number(a.orderInSegment) - Number(b.orderInSegment));
      if (segItems.length < 2) continue;
      const segStage = segsAll[segId]?.first || {};
      if (String(segStage.status) === 'done' && segStage.jobId) continue;
      const pending = segItems.filter((it) => it.stages?.first?.status !== 'done' || !it.stages.first.file || !existsSync(it.stages.first.file));
      if (!pending.length) continue;
      if (segItems.some((it) => activeCodes.has(it.code))) continue; // 有 job 真生成中 → 唔碰
      const segVoidIds = new Set();
      for (const it of segItems) {
        const st = it.stages?.first;
        if (st?.status === 'voided') {
          if (st.voided?.jobId) segVoidIds.add(jid(st.voided.jobId).slice(0, 8));
          if (st.jobId) segVoidIds.add(jid(st.jobId).slice(0, 8));
        }
      }
      const oldFileMs = Math.max(0, ...segItems.map((it) => mtimeMs(expectedFile(it.code, 'first'))));
      const explicitJob = segStage.jobId ? byId.get(String(segStage.jobId)) : null;
      let cand = [];
      if (explicitJob) cand = [explicitJob];
      else {
        cand = jobs.filter((j) => {
          if (String(j.status) !== 'completed') return false;
          const r = j.request || {};
          if (/upscale/i.test(String(r.mode || ''))) return false;
          if (r.canvas || r.secondPassInput || r.upscaleInput) return false; // 只認一采
          if (!Array.isArray(r.shots) || r.shots.length !== segItems.length) return false;
          if (segVoidIds.has(jid(j.id).slice(0, 8))) return false;
          if (claimed.has(jid(j.id))) return false;
          return true;
        }).sort((a, b) => (Date.parse(b.finishedAt || b.createdAt || '') || 0) - (Date.parse(a.finishedAt || a.createdAt || '') || 0));
      }
      for (const job of cand) {
        if (!job || String(job.status) !== 'completed') continue;
        if (claimed.has(jid(job.id))) continue;
        const r = job.request || {};
        const shots = Array.isArray(r.shots) ? r.shots : [];
        if (shots.length !== segItems.length) continue;
        if (explicitJob && jid(job.id) !== jid(explicitJob.id)) continue;
        const hits = segItems.filter((it) => {
          const k = promptIdx.get(it.code);
          if (!k) return false;
          return shots.some((sh) => promptsMatch(sh.prompt, k));
        }).length;
        if (hits < Math.ceil(segItems.length / 2)) continue;
        const jt = Date.parse(job.finishedAt || job.startedAt || '') || 0;
        if (!explicitJob && oldFileMs && jt && jt <= oldFileMs + 2000) continue; // 舊輪 job
        const outLocal = join(VIDEO_DIR, `${job.id}.mp4`);
        const outOutputs = join(outputsDir, `${job.id}.mp4`);
        const out = existsSync(outLocal) ? outLocal : (existsSync(outOutputs) ? outOutputs : null);
        let shotSrcs = [];
        if (Array.isArray(job.shotOutputs) && job.shotOutputs.length === segItems.length) {
          const od = dirname(String(job.outputPath || '')) || outputsDir;
          const list = job.shotOutputs.map((o) => join(od, String((o && o.filename) || '')));
          if (list.every((f) => f && existsSync(f))) shotSrcs = list;
        }
        if (!shotSrcs.length) {
          try {
            const prefix = `${job.id}_shot_`;
            const split = readdirSync(outputsDir).filter((n) => n.startsWith(prefix) && /\.mp4$/i.test(n))
              .sort((a, b) => Number(a.slice(prefix.length).replace(/\D+/g, '')) - Number(b.slice(prefix.length).replace(/\D+/g, '')))
              .map((n) => join(outputsDir, n));
            if (split.length === segItems.length) shotSrcs = split;
          } catch {}
        }
        let fittedForSplit = null;
        let framesOk = shotSrcs.length === segItems.length;
        if (framesOk) {
          for (let i = 0; i < segItems.length; i += 1) {
            const fr = probeFrameCount(shotSrcs[i]);
            const exp = Number(segItems[i].frames);
            if (!Number.isFinite(fr) || fr <= 0) { framesOk = false; break; }
          }
        }
        if (!framesOk && out) {
          const fitted = fitFrames(segItems, probeFrameCount(out));
          if (fitted) { fittedForSplit = fitted; shotSrcs = []; framesOk = true; }
        }
        if (!framesOk) { log(`段 ${segId}：一采孤兒 job ${String(job.id).slice(0, 8)} 輸出唔齊／幀數對唔上，略過`); continue; }
        changes.push(`段 ${segId} 一采（孤兒整段 job ${String(job.id).slice(0, 8)} 已完成未回寫）→ ${pending.map((it) => it.code).join(',')} → done（重設審計 pending）`);
        if (DRY) break;
        let srcList = shotSrcs;
        if (!srcList.length) {
          const tmpDir = join(VIDEO_DIR, 'segments', '_split', `reconcile_${segId}_first_${Date.now()}`);
          mkdirSync(tmpDir, { recursive: true });
          const tmpFiles = segItems.map((it) => join(tmpDir, `${it.code}.mp4`));
          try { splitVideoByFrames(out, fittedForSplit, tmpFiles); srcList = tmpFiles; }
          catch (e) { log(`段 ${segId} 一采切分失敗：${e.message}`); continue; }
        }
        let wrote = 0;
        segItems.forEach((it, i) => {
          const dst = expectedFile(it.code, 'first');
          copyFileSync(srcList[i], dst);
          const fr = probeFrameCount(dst);
          markDone(it, 'first', {
            file: dst, frames: Number.isFinite(fr) ? fr : Number(it.frames), jobId: job.id, segmentJobId: job.id,
            origin: 'segmentJob', why: '孤兒一采整段 job 已完成未回寫', reconciled: 'orphanSegmentFirstJob',
          });
          wrote += 1;
        });
        const jobCopy = join(VIDEO_DIR, 'segments', `${segId}_first_job.mp4`);
        try { mkdirSync(dirname(jobCopy), { recursive: true }); if (out && !existsSync(jobCopy)) copyFileSync(out, jobCopy); } catch {}
        segsAll[segId].first = {
          ...(segsAll[segId].first || {}),
          status: 'done',
          jobId: job.id,
          file: existsSync(jobCopy) ? jobCopy : null,
          frames: out ? probeFrameCount(out) : segItems.reduce((s2, it) => s2 + Number(it.frames), 0),
          origin: 'segmentJob',
          shotCodes: segItems.map((it) => it.code),
          finishedAt: new Date().toISOString(),
          reconciled: 'orphanSegmentFirstJob',
        };
        log(`段 ${segId} 一采孤兒 job ${String(job.id).slice(0, 8)} 已回寫 ${wrote} 鏡`);
        break;
      }
    }
  }

  // ── 規則 2f：孤兒一采批量重抽 storyboard job（items first=running、冇 jobId）已完成 → 回寫 ──────────
  // 2026-12-31 r49（缺口 2；爆炸 A4/A5：job e0fbf52d 2 鏡，提交後進程死，shotQueue.json 只得 status:'running' 冇 jobId）。
  // 判據：① job completed ② 非超分、冇 canvas／secondPassInput／upscaleInput（一采）③ shots ≥ 2
  // ④ 逐鏡對得上：提示詞指紋（首 120 字）＋ frames 完全相同；job 內每一鏡都要對到一個 running 中嘅鏡
  // ⑤ job 完成時間晚過呢批鏡現有舊片 mtime（排除舊輪 job）⑥ 冇 active job 蓋住（activeCodes）⑦ 未被其他鏡認領。
  {
    const outputsDir = join(TELA_HOME, 'outputs');
    const jid = (x) => String(x || '').replace(/-/g, '').toLowerCase();
    const claimed = new Set();
    for (const it of state.items) for (const st of Object.values(it.stages || {})) {
      for (const k of ['jobId', 'segmentJobId', 'sourceJobId', 'batchJobId']) if (st && st[k]) claimed.add(jid(st[k]));
    }
    // 2027-01-01 r58（偷電 A1/A2 事故）：新版 shotQueue 提交批量重抽時即時寫咗 item.stages.first.jobId（status running），
    // claimed 會把呢個 job 當成「已被其他鏡認領」→ 2f 永遠唔認領佢；規則 2 又用舊 cur.file mtime 判「疑為舊片」跳過 →
    // job 完成都冇人回寫（卡「生成中」）。處理：running 鏡自己 jobId 指向嘅已完成 job 視為「自己認領」，
    // 由 2f 按提示詞指紋＋frames 逐鏡配對回寫（配唔上嘅一樣唔會動）。
    const selfOwnedJobIds = new Set();
    for (const it of state.items) {
      const st = it.stages?.first;
      if (st && st.status === 'running' && st.jobId && !activeCodes.has(it.code)) {
        const j = byId.get(String(st.jobId));
        if (j && String(j.status) === 'completed') {
          selfOwnedJobIds.add(jid(st.jobId));
          claimed.delete(jid(st.jobId));
          if (st.batchJobId && jid(st.batchJobId) === jid(st.jobId)) claimed.delete(jid(st.batchJobId));
        }
      }
    }
    const running = state.items.filter((it) => {
      const st = it.stages?.first;
      if (!st || st.status !== 'running' || activeCodes.has(it.code)) return false;
      if (!st.jobId && !st.batchJobId) return true;
      return selfOwnedJobIds.has(jid(st.jobId)) || selfOwnedJobIds.has(jid(st.batchJobId));
    });
    if (running.length) {
      const candJobs = jobs.filter((j) => {
        if (String(j.status) !== 'completed') return false;
        const r = j.request || {};
        if (/upscale/i.test(String(r.mode || ''))) return false;
        if (r.canvas || r.secondPassInput || r.upscaleInput) return false;
        if (!Array.isArray(r.shots) || r.shots.length < 2 || r.shots.length > running.length) return false;
        if (claimed.has(jid(j.id))) return false;
        return true;
      }).sort((a, b) => (Date.parse(b.finishedAt || b.createdAt || '') || 0) - (Date.parse(a.finishedAt || a.createdAt || '') || 0));
      const doneCodes = new Set();
      for (const job of candJobs) {
        const r = job.request || {};
        const shots = r.shots;
        const outLocal = join(VIDEO_DIR, `${job.id}.mp4`);
        const outOutputs = join(outputsDir, `${job.id}.mp4`);
        const out = existsSync(outLocal) ? outLocal : (existsSync(outOutputs) ? outOutputs : null);
        const od = dirname(String(job.outputPath || '')) || outputsDir;
        let shotSrcs = [];
        if (Array.isArray(job.shotOutputs) && job.shotOutputs.length === shots.length) {
          const list = job.shotOutputs.map((o) => join(od, String((o && o.filename) || '')));
          if (list.every((f) => f && existsSync(f))) shotSrcs = list;
        }
        if (!shotSrcs.length) {
          try {
            const prefix = `${job.id}_shot_`;
            const split = readdirSync(outputsDir).filter((n) => n.startsWith(prefix) && /\.mp4$/i.test(n))
              .sort((a, b) => Number(a.slice(prefix.length).replace(/\D+/g, '')) - Number(b.slice(prefix.length).replace(/\D+/g, '')))
              .map((n) => join(outputsDir, n));
            if (split.length === shots.length) shotSrcs = split;
          } catch {}
        }
        const jt = Date.parse(job.finishedAt || job.startedAt || '') || 0;
        const plan = [];
        const usedCodes = new Set();
        let ok = true;
        for (let i = 0; i < shots.length; i += 1) {
          const key = promptKey(shots[i].prompt);
          if (!key || key.length < 40) { ok = false; break; }
          const it = running.find((p) => {
            if (usedCodes.has(p.code) || doneCodes.has(p.code)) return false;
            const pst = p.stages?.first || {};
            // r58：鏡自己寫住 jobId 嘅，只准配返嗰個 job（唔准被其他完成 job 搶配）
            if (pst.jobId && jid(pst.jobId) !== jid(job.id)) return false;
            if (pst.batchJobId && jid(pst.batchJobId) !== jid(job.id) && jid(pst.batchJobId) !== jid(pst.jobId)) return false;
            const k = promptIdx.get(p.code);
            if (!k) return false;
            if (!promptsMatch(key, k)) return false;
            return Number(p.frames) === Number(shots[i].frames);
          });
          if (!it) { ok = false; break; }
          const fm = mtimeMs(expectedFile(it.code, 'first'));
          if (fm && jt && jt <= fm + 2000) { ok = false; break; }
          usedCodes.add(it.code);
          plan.push({ item: it, idx: i });
        }
        if (!ok || plan.length !== shots.length) continue;
        let srcs = [];
        if (shotSrcs.length === shots.length) srcs = plan.map((p) => shotSrcs[p.idx]);
        else if (out) {
          const allFrames = shots.map((sh) => Number(sh.frames));
          const totalExp = allFrames.reduce((a, b) => a + b, 0);
          const actual = probeFrameCount(out);
          if (!Number.isFinite(actual) || actual <= 0) continue;
          const fittedFrames = fitFrames(allFrames.map((f, i2) => ({ code: String(i2), frames: Number(f) })), actual);
          if (!fittedFrames) continue;
          if (actual !== totalExp) log(`批量一采孤兒 job ${String(job.id).slice(0, 8)}：輸出 ${actual} 幀 ≠ 分鏡合計 ${totalExp} 幀（差 ${actual - totalExp}）→ 按比例貼合切分，交 T-008 審計判`);
          const tmpDir = join(VIDEO_DIR, 'segments', '_split', `reconcile_retake_${String(job.id).slice(0, 8)}_${Date.now()}`);
          mkdirSync(tmpDir, { recursive: true });
          const tmpFiles = shots.map((sh, i2) => join(tmpDir, `${i2}.mp4`));
          try { splitVideoByFrames(out, fittedFrames, tmpFiles); }
          catch (e) { log(`批量一采孤兒 job ${String(job.id).slice(0, 8)} 切分失敗：${e.message}`); continue; }
          srcs = plan.map((p) => tmpFiles[p.idx]);
        } else continue;
        let framesOk = true;
        for (let k2 = 0; k2 < plan.length; k2 += 1) {
          const fr = probeFrameCount(srcs[k2]);
          const exp = Number(plan[k2].item.frames);
          if (!Number.isFinite(fr) || fr <= 0) { framesOk = false; break; }
        }
        if (!framesOk) continue;
        changes.push(`批量一采重抽（孤兒 job ${String(job.id).slice(0, 8)} 已完成未回寫）→ ${plan.map((p) => p.item.code).join(',')} → done（重設審計 pending）`);
        if (DRY) { for (const p2 of plan) doneCodes.add(p2.item.code); continue; }
        plan.forEach((p2, k2) => {
          const dst = expectedFile(p2.item.code, 'first');
          copyFileSync(srcs[k2], dst);
          const fr = probeFrameCount(dst);
          markDone(p2.item, 'first', {
            file: dst, frames: Number.isFinite(fr) ? fr : Number(p2.item.frames), jobId: job.id,
            origin: 'retakeBatch', why: '孤兒一采批量重抽 job 已完成未回寫', reconciled: 'orphanRetakeBatchJob',
          });
          doneCodes.add(p2.item.code);
        });
        const batchJobCopy = join(VIDEO_DIR, 'segments', `retake_first_reconciled_${String(job.id).slice(0, 8)}_job.mp4`);
        try { if (out && !existsSync(batchJobCopy)) { mkdirSync(dirname(batchJobCopy), { recursive: true }); copyFileSync(out, batchJobCopy); } } catch {}
      }
    }
  }

  // ── 規則 3：整段超分 job 已完成 → 按 frames 切回各鏡 ─────────────────────────
  const segments = state.segmentStages || {};
  for (const segId of Object.keys(segments)) {
    const items = state.items.filter((it) => it.segmentId === segId);
    if (!items.length) continue;
    // 2027-01-02 修（漁兵衛 douyin-7720804258589188283 超分舊 job 重複套用事故）：pending 排除「已有 pendingRetakeJobId（新超分批量 job 排隊中／生成中）」的鏡，
    // 否則規則 3 會拎舊整段 job 輸出蓋走排隊中的鏡。
    const pending = items.filter((it) => it.stages?.upscale?.status !== 'done' && !it.stages?.upscale?.pendingRetakeJobId);
    if (!pending.length) continue;
    // 只做「段二采全 done」的段（2027-01-01 新流程：二采＝自動關卡，二采全 PASS＋重拼母版即自動接超分，唔使等用戶確認）
    if (items.some((it) => it.stages?.second?.status !== 'done')) continue;
    // 2026-12-31 r49 修（缺口 3）：舊版用 basename 比對 `${segId}_second.mp4`（例如 A_second.mp4）→ 跨 branch／跨段亂配
    // 外星人 job 830f9608 就咁被誤認做本段超分；而且只認 T-007\<id>.mp4（死進程時可能冇副本）。
    // 改為：upscaleInput 正規化全路徑精確等於 join(VIDEO_DIR,'segments',`${segId}_second.mp4`)；輸出檔 T-007\<id>.mp4 或 TELA_HOME\outputs\<id>.mp4。
    const segSecondKey = norm(join(VIDEO_DIR, 'segments', `${segId}_second.mp4`)).toLowerCase();
    // 2026-12-31 修（草船借箭 g15sTest 事故）：shotQueue 的 buildSegmentMaster→segmentMasterFile 實際寫
    // T-007\<seg>_second.mp4（唔係 segments\ 子目錄）；舊 filter 只認 segments\ 路徑 → 整段超分 job 配唔到，
    // shotQueue 進程一死就永遠冇人切鏡回寫 → upscale 全部 pending → continueWatch 永遠唔發「继续」。
    // 改為同時認：①segments\<seg>_second.mp4（舊寫法）②T-007\<seg>_second.mp4（segmentMasterFile 實際路徑）
    // ③segmentStages[seg].upscale.jobId 已記錄嘅 job id。
    const segSecondKeys = new Set([segSecondKey, norm(join(VIDEO_DIR, `${segId}_second.mp4`)).toLowerCase()]);
    const segRecordedJobId = String(segments[segId]?.upscale?.jobId || '').toLowerCase();
    const segJob = jobs
      .filter((j) => String(j.status) === 'completed' && /upscale/i.test(String(j.request?.mode || '')))
      .filter((j) => segSecondKeys.has(norm(j.request?.upscaleInput || '').toLowerCase()) || (segRecordedJobId && String(j.id || '').toLowerCase() === segRecordedJobId))
      .sort((a, b) => (Date.parse(b.finishedAt || '') || 0) - (Date.parse(a.finishedAt || '') || 0))[0];
    if (!segJob) continue;
    const segOutLocal = join(VIDEO_DIR, `${segJob.id}.mp4`);
    const segOutOutputs = join(TELA_HOME, 'outputs', `${segJob.id}.mp4`);
    const jobOut = existsSync(segOutLocal) ? segOutLocal : (existsSync(segOutOutputs) ? segOutOutputs : null);
    if (!jobOut) { log(`段 ${segId}：超分 job ${segJob.id.slice(0, 8)} 輸出檔不存在（T-007 同 outputs 都搵唔到），跳過`); continue; }
    // 2027-01-02 修（漁兵衛超分舊 job 重複套用事故）：整段超分 job 完成之後，若段二采母版（upscaleInput）又被重建
    // （例如二采單鏡重抽後重拼 A_second.mp4），呢個舊 job 輸出係舊 take → 切返落 pending 鏡會覆蓋成舊畫面（護士帽翻生）。
    // 守衛：upscaleInput 檔案 mtime 遲過 job finishedAt＋1s → 當舊輸出過期，跳過（要重新送超分 job）。
    const segInputFile = String(segJob.request?.upscaleInput || '');
    if (segInputFile && existsSync(segInputFile)) {
      const inMs = mtimeMs(segInputFile);
      const finMs = Date.parse(segJob.finishedAt || '') || 0;
      if (finMs && inMs > finMs + 1000) {
        log(`段 ${segId}：超分 job ${segJob.id.slice(0, 8)} 完成（${segJob.finishedAt}）早過二采母版修改時間（${new Date(inMs).toISOString()}）→ 舊輸出過期，跳過切分`);
        continue;
      }
    }
    const totalFrames = items.reduce((s, it) => s + Number(it.frames), 0);
    const actual = probeFrameCount(jobOut);
    // 已 done 的鏡（例如個別重跑）保持不動；切分仍由段頭按全部鏡累加，只落檔未 done 的鏡
    const pendingCodes = new Set(pending.map((it) => it.code));
    const fitted = fitFrames(items, actual);
    if (!fitted) {
      log(`段 ${segId}：超分輸出讀唔到有效幀數（${actual}），跳過切分`);
      continue;
    }
    if (actual !== totalFrames) log(`段 ${segId}：超分輸出 ${actual} 幀 ≠ 分鏡合計 ${totalFrames} 幀（差 ${actual - totalFrames}）→ 按比例貼合切鏡照回寫，交 T-008 審計判`);
    changes.push(`段 ${segId} 超分（job ${segJob.id.slice(0, 8)}）→ 切分 ${pending.map((it) => it.code).join(',')}`);
    if (DRY) continue;
    const tmpDir = join(VIDEO_DIR, 'segments', '_split', `reconcile_${segId}_upscale_${Date.now()}`);
    mkdirSync(tmpDir, { recursive: true });
    const tmpFiles = items.map((it) => join(tmpDir, `${it.code}.mp4`));
    try {
      splitVideoByFrames(jobOut, fitted, tmpFiles);
    } catch (e) {
      log(`段 ${segId} 切分失敗：${e.message}`);
      continue;
    }
    items.forEach((it, i) => {
      if (!pendingCodes.has(it.code)) return; // 已 done 的鏡（個別重跑過）保持不動
      const dst = expectedFile(it.code, 'upscale');
      copyFileSync(tmpFiles[i], dst);
      const frames = probeFrameCount(dst);
      markDone(it, 'upscale', {
        file: dst,
        frames: Number.isFinite(frames) ? frames : Number(it.frames),
        jobId: null,
        segmentJobId: segJob.id,
        origin: 'segmentJob',
        why: '整段超分已完成未切鏡',
        reconciled: 'segmentUpscaleJob',
      });
    });
    const segCopy = join(VIDEO_DIR, 'segments', `${segId}_upscale.mp4`);
    if (!existsSync(segCopy)) copyFileSync(jobOut, segCopy);
    if (!segments[segId].upscale) segments[segId].upscale = {};
    segments[segId].upscale = {
      ...segments[segId].upscale,
      status: 'done',
      jobId: segJob.id,
      file: segCopy,
      frames: Number.isFinite(actual) ? actual : totalFrames,
      origin: 'segmentJob',
      shotCodes: items.map((it) => it.code),
      finishedAt: new Date().toISOString(),
    };
  }

  // ── 規則 4：auditFindings.json 已落檔 → 回寫 items[].stages[stage].audit ────────────
  // 2026-12-31 用戶追問「FX4 唔係已經審計完成咩」查出的缺口：reap 只落 findings 檔，
  // shotQueue 的 audit 永遠停在 pending → 進度／Gate 顯示「待審」、母版與「繼續」判定看不到結論。
  // 鐵律：結論必須「對得住當前這條片」（findings mtime 不早於片 mtime），否則當舊結論跳過。
  for (const item of state.items) {
    for (const stage of ['first', 'second', 'upscale']) {
      const s = item.stages?.[stage];
      if (!s || s.status !== 'done' || !s.file) continue;
      if (s.audit?.status === 'done') continue;
      const fdir = auditDirFor(item.code, stage);
      const findings = join(fdir, 'auditFindings.json');
      if (!existsSync(findings)) continue;
      const fMs = mtimeMs(findings);
      const vMs = mtimeMs(s.file);
      if (vMs && fMs + 1000 < vMs) {
        log(`${item.code}：${stage} findings 早於成片（疑舊結論），不回寫`);
        continue;
      }
      let data = null;
      try { data = JSON.parse(readFileSync(findings, 'utf8')); } catch { continue; }
      const verdict = String(data?.verdict || '');
      const failed = /FAIL/i.test(verdict);
      const passed = /PASS/i.test(verdict) && !failed;
      if (!passed && !failed) continue;
      changes.push(`${item.code} ${stage} 審計（findings ${verdict}）→ audit=${passed ? 'done' : 'failed'}`);
      if (!DRY) {
        s.audit = {
          ...(s.audit || {}),
          status: passed ? 'done' : 'failed',
          verdict,
          dir: fdir,
          finishedAt: new Date(fMs).toISOString(),
          source: 'findings',
        };
      }
    }
  }

  if (changes.length) {
    state.updatedAt = new Date().toISOString();
    if (!DRY) writeJsonAtomic(QUEUE_FILE, state);
    log(`回寫 ${changes.length} 項${DRY ? '（dry-run，未寫檔）' : ''}：${changes.join('；')}`);
  } else if (!QUIET) {
    log('無需回寫');
  }
  if (!DRY) {
    try {
      mkdirSync(dirname(ACTIVE_FILE), { recursive: true });
      writeFileSync(ACTIVE_FILE, JSON.stringify({ branch, at: new Date().toISOString(), changes }, null, 2), 'utf8');
    } catch {}
  }
  console.log(`RECONCILE ${JSON.stringify({ branch: basename(branch), changes: changes.length })}`);
}

// 2026-12-31 加鎖：continueWatch 每分鐘 run --all 同 autoFinish scan 都會 spawn reconcileQueue，
// 一次整段超分切 31 鏡要 ~100 秒 → 兩支同時跑會鬥寫 shotQueue（第二次 markDone 會刷新 finishedAt →
// continueWatch 簽名變 → 重複發「继续」）。用 T-007\.reconcile.lock 互斥，10 分鐘自動過期。
const LOCK_FILE = join(VIDEO_DIR, '.reconcile.lock');
const LOCK_STALE_MS = 10 * 60 * 1000;
function pidAlive(pid) {
  if (!pid || !Number.isFinite(Number(pid))) return false;
  try { process.kill(Number(pid), 0); return true; } catch (e) { return !!(e && e.code === 'EPERM'); }
}
function lockHeldByOther() {
  try {
    const age = Date.now() - statSync(LOCK_FILE).mtimeMs;
    if (age >= LOCK_STALE_MS) return false;
    let pid = null;
    try { pid = JSON.parse(readFileSync(LOCK_FILE, 'utf8')).pid; } catch {}
    // 2026-12-31 r54：加 pid 存活檢查——舊版只睇 mtime，進程被殺（spawnSync timeout／taskkill）留低 lock 仲要等足 10 分鐘先再試。
    if (pid && !pidAlive(pid)) return false;
    return true;
  } catch { return false; }
}
let lockTouchTimer = null;
function releaseLock() {
  if (lockTouchTimer) { try { clearInterval(lockTouchTimer); } catch {} lockTouchTimer = null; }
  try {
    const d = JSON.parse(readFileSync(LOCK_FILE, 'utf8'));
    if (d.pid === process.pid) unlinkSync(LOCK_FILE);
  } catch {}
}
if (DRY) {
  main().catch((e) => { log(`異常：${e.message}`); process.exitCode = 1; });
} else if (lockHeldByOther()) {
  log('另一個 reconcileQueue 正在處理（.reconcile.lock 新鮮）→ 本輪跳過，唔重複切分');
} else {
  try { writeFileSync(LOCK_FILE, JSON.stringify({ pid: process.pid, at: new Date().toISOString() }), 'utf8'); } catch {}
  // r54：長任務（整段切 30 鏡 ~數分鐘）期間定時 touch mtime，唔會俾其他進程當 lock 過期搶跑
  lockTouchTimer = setInterval(() => { try { const t = new Date(); utimesSync(LOCK_FILE, t, t); } catch {} }, 60000);
  if (lockTouchTimer.unref) lockTouchTimer.unref();
  process.on('exit', releaseLock);
  main().then(releaseLock).catch((e) => { log(`異常：${e.message}`); releaseLock(); process.exitCode = 1; });
}
