// telaActivity.mjs — 判斷「本分支仲係唔係喺 TELA 生成中」的共用判據（2026-12-31 r48 新增）
//
// 背景（用戶：「為什麼還未生成完成，就會發送繼續？」）：shotQueue 把整段 job 提交去 TELA server 之後
// 本地進程就退出，生成其實仍在 server 側跑幾個鐘（漁兵衛 36b75b92，30 鏡 running）。舊版
// continueWatch / autoFinish 只用 Get-CimInstance 查本地 node 進程 → 「冇進程」被當成「冇生成」，
// 於是 ①未出片就發「继续」催審計 ②把已判作廢的舊片拿去起 T-008 審計／拼母版。
//
// 判據：
//   1) shotQueue.json 內記錄過的 jobId（items[].stages.*.jobId、batches）。
//   2) 提示詞指紋——整段 --force 重跑通常唔會把新 jobId 回寫 shotQueue，只靠 jobId 一定漏。
//      做法：job 首鏡 prompt 頭 3000 字是否含本分支 `<階段>/telaAssets/prompts/*.txt` 的前 60 字
//      （實測漁兵衛 30/30 命中）。
// 命中 running／queued／processing／pending 任何一個 → 視為仍在生成。
//
// 資料來源：<TELA_HOME>\data\jobs.json（server 持久化，與 /api/jobs 同一份），按 mtime 緩存解析結果。

import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const homeCandidates = [process.env.TELA_PIPELINE_HOME, 'D:\\Los-TELA-WebUI-Windows', resolve(here, '..', '..', '..')].filter(Boolean);
const TELA_HOME = homeCandidates.find((p) => existsSync(join(p, 'skills'))) || resolve(here, '..', '..', '..');
const JOBS_FILE = process.env.TELA_JOBS_FILE || join(TELA_HOME, 'data', 'jobs.json');
const ACTIVE_JOB_STATES = new Set(['running', 'queued', 'processing', 'pending']);

let _cache = { mtime: 0, list: [] };
let _idx = { mtime: 0, map: new Map() };

function readJson(file) {
  try { return JSON.parse(readFileSync(file, 'utf8')); } catch { return null; }
}

/** 分支內所有提示詞的前 60 字（`<階段>/telaAssets/prompts/*.txt`）。 */
export function branchPromptFingerprints(branch) {
  const fps = [];
  let dirs = [];
  try {
    dirs = readdirSync(branch, { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => e.name);
  } catch { return fps; }
  for (const d of dirs) {
    const p = join(branch, d, 'telaAssets', 'prompts');
    if (!existsSync(p)) continue;
    let files = [];
    try { files = readdirSync(p); } catch { continue; }
    for (const f of files) {
      if (!f.toLowerCase().endsWith('.txt')) continue;
      try {
        const t = readFileSync(join(p, f), 'utf8').replace(/\s+/g, ' ').trim();
        if (t.length >= 40) fps.push(t.slice(0, 60));
      } catch {}
    }
  }
  return fps;
}

/** 本分支仍然 running／queued 的 TELA job 清單（空陣列＝冇在生成）。 */
export function telaActiveJobs(branch) {
  const state = readJson(join(branch, 'T-007', 'shotQueue.json')) || {};
  const ids = new Set();
  const addId = (v) => {
    const id = v ? String(v).replace(/-/g, '').toLowerCase() : '';
    if (id) ids.add(id.slice(0, 8));
  };
  for (const it of (state.items || [])) {
    for (const v of Object.values(it.stages || {})) {
      if (v && typeof v === 'object') { addId(v.jobId); addId(v.segmentJobId); }
    }
  }
  for (const v of Object.values(state.batches || {})) {
    if (v && typeof v === 'object') addId(v.jobId);
  }

  let st;
  try { st = statSync(JOBS_FILE); } catch { return []; }
  if (st.mtimeMs !== _cache.mtime) {
    const raw = readJson(JOBS_FILE);
    const arr = Array.isArray(raw) ? raw : (raw?.jobs || []);
    _cache = {
      mtime: st.mtimeMs,
      list: arr
        .filter((j) => ACTIVE_JOB_STATES.has(String(j.status || '').toLowerCase()))
        .map((j) => ({
          id: String(j.id || '').replace(/-/g, '').toLowerCase(),
          status: j.status,
          progress: j.progress,
          shots: j.request?.shots?.length || 0,
          head: String(j.request?.shots?.[0]?.prompt || '').replace(/\s+/g, ' ').slice(0, 3000),
        })),
    };
  }
  const active = _cache.list;
  if (!active.length) return [];
  const fps = branchPromptFingerprints(branch);
  return active.filter((j) => {
    if (ids.size && ids.has(j.id.slice(0, 8))) return true;
    if (fps.length && j.head && fps.some((fp) => j.head.includes(fp))) return true;
    return false;
  });
}

/** 一行描述，方便日誌與診斷輸出。 */
export function describeActiveJobs(list) {
  return list.map((x) => `${x.id.slice(0, 8)} ${x.status} ${x.progress ?? 0}% ${x.shots} 鏡`).join('、');
}

/**
 * 全量 job 索引（前 8 位 id → {status, finishedAt, startedAt}），供「片係唔係真係呢個 job 產出」核對。
 * 2026-12-31 r48（用戶：「真的生成，完成時才發送」）：舊片（上一批作廢片）留在同一路徑，
 * 只睇 status==='done' 會當成新片已出。用 job 的 finishedAt 與片 mtime 交叉核對才准算完成。
 */
export function telaJobIndex() {
  let st;
  try { st = statSync(JOBS_FILE); } catch { return new Map(); }
  if (st.mtimeMs !== _idx.mtime) {
    const raw = readJson(JOBS_FILE);
    const arr = Array.isArray(raw) ? raw : (raw?.jobs || []);
    const map = new Map();
    for (const j of arr) {
      const id = String(j.id || '').replace(/-/g, '').toLowerCase();
      if (!id) continue;
      map.set(id.slice(0, 8), {
        status: String(j.status || ''),
        progress: Number(j.progress) || 0,
        error: String(j.error || ''),
        finishedAt: Date.parse(j.finishedAt || j.updatedAt || '') || 0,
        startedAt: Date.parse(j.startedAt || '') || 0,
        shots: j.request?.shots?.length || 0,
      });
    }
    _idx = { mtime: st.mtimeMs, map };
  }
  return _idx.map;
}
