#!/usr/bin/env node
// T-007 逐段自動連跑佇列（繁體中文註釋）：
// 每段以「該段提示詞＋反向提示詞＋該段 ≤9 張參考圖」單鏡生成；每段完成立即交付並在背景啟動 T-008 單段證據準備，
// 不等待審計即接續下一段。T-008 修正後可用 --enqueueFix 把修正分鏡當作新的一段重新排在第 4 段之後（依此類推）。
// 三階段閘門：一采（first）→ 全部通過 T-008 → 二采（second）→ 全部通過 T-008 → 超分（upscale）。
// 用法：
//   node segmentQueue.mjs --folder "<分支目錄>" --segment list
//   node segmentQueue.mjs --folder "<分支目錄>" --stage first --auto [--waitAudits]
//   node segmentQueue.mjs --folder "<分支目錄>" --stage first --segment V02 [--force]
//   node segmentQueue.mjs --folder "<分支目錄>" --stage second --auto
//   node segmentQueue.mjs --folder "<分支目錄>" --stage upscale --auto
//   node segmentQueue.mjs --folder "<分支目錄>" --enqueueFix --id V05 --promptFile <檔> --duration 8 --refs a,b,c --replaces SH08:16.3:19.0 [--after V04]
//   node segmentQueue.mjs --folder "<分支目錄>" --auditStatus
import { spawn, spawnSync } from 'node:child_process';
import { closeSync, copyFileSync, existsSync, mkdirSync, openSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '..', '..');
const telaScript = join(here, 'telaGenerate.mjs');
const auditScript = join(here, 'prepareAudit.py');
const STAGES = ['first', 'second', 'upscale'];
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

function fail(message) { console.error(`[segmentQueue] ${message}`); process.exit(1); }
function nowIso() { return new Date().toISOString(); }
function sleepSync(ms) { Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms); }
function pickLatest(dir, pattern) {
  if (!existsSync(dir)) return undefined;
  return readdirSync(dir).filter((f) => pattern.test(f)).sort().reverse().map((f) => join(dir, f))[0];
}
function blankStage() {
  return { status: 'pending', jobId: null, file: null, audit: { status: 'pending', dir: null, pid: null } };
}
function blankItem(id) {
  return {
    id,
    kind: 'base',
    label: id,
    promptFile: null,
    negativePromptFile: null,
    refs: [],
    durationSec: 0,
    timelineStartSec: 0,
    timelineEndSec: 0,
    replaces: null,
    stages: { first: blankStage(), second: blankStage(), upscale: blankStage() },
  };
}

const args = parseArgs(process.argv.slice(2));
if (args.help) {
  console.log('用法：node segmentQueue.mjs --folder "<分支目錄>" --segment list｜--stage <first|second|upscale> [--auto] [--segment Vxx] [--force] [--noChain] [--waitAudits] [--requireAudit] [--noAudit] [--enqueueFix ...] [--auditStatus] [--reset]');
  process.exit(0);
}
const branch = args.folder ? resolve(process.cwd(), String(args.folder)) : undefined;
if (!branch || !existsSync(branch)) fail('缺少或找不到 --folder（分支目錄）');
const videoDir = join(branch, 'T-007');
const auditRoot = join(branch, 'T-008', 'segments');
const promptsDir = join(branch, 'T-006', 'telaAssets', 'prompts');
const refsDir = join(branch, 'T-006', 'telaAssets', 'refs');
const manifestFile = join(branch, 'T-006', 'telaAssets', 'telaAssetManifest.json');
const stateFile = join(videoDir, 'segmentQueue.json');
mkdirSync(videoDir, { recursive: true });

const manifest = existsSync(manifestFile) ? JSON.parse(readFileSync(manifestFile, 'utf8')) : null;

// 解析素材池中單一資產 ID 對應的參考圖檔（支援 C01、SC01、SC01_view1、PR01…）
function resolveAssetRef(entry) {
  const raw = String(entry && typeof entry === 'object' ? (entry.assetId ?? entry.file ?? '') : entry).trim();
  if (!raw) return undefined;
  if (existsSync(raw)) return raw;
  const direct = join(refsDir, raw);
  if (existsSync(direct)) return direct;
  // 素材以資產 ID 命名（C01.PNG、SC01.PNG…）：允許只傳 ID 或含副檔名
  for (const ext of ['.PNG', '.png', '.jpg', '.jpeg', '.webp']) {
    const candidate = join(refsDir, `${raw}${ext}`);
    if (existsSync(candidate)) return candidate;
  }
  const refs = manifest?.refs || [];
  const upper = raw.toUpperCase();
  const hit = refs.find((r) => String(r.assetId || '').toUpperCase() === upper || String(r.key || '').toUpperCase() === upper || String(r.file || '').toUpperCase() === upper);
  if (hit?.file && existsSync(join(refsDir, hit.file))) return join(refsDir, hit.file);
  return undefined;
}

// 取某段參考圖（≤9 張，順序＝段內 <Picture 1..K>）
function resolveSegmentRefs(seg) {
  const fromManifest = (manifest?.segmentRefs || []).find((item) => item.segmentId === seg.id);
  if (fromManifest?.refs?.length) {
    const files = fromManifest.refs.map((r) => resolveAssetRef(r)).filter(Boolean);
    if (files.length) return files;
  }
  if (Array.isArray(seg.refs) && seg.refs.length) {
    const files = seg.refs.map((entry) => resolveAssetRef(entry)).filter(Boolean);
    if (files.length) return files;
  }
  return (manifest?.refs || []).filter((r) => r.status === 'present' && r.file).map((r) => join(refsDir, r.file)).filter((f) => existsSync(f));
}

// 由 T-005 segments 建立初始佇列（V01..Vxx）
function buildBaseItems() {
  const t005File = pickLatest(join(branch, 'T-005'), /^videoPrompts.*\.json$/i);
  if (!t005File) fail(`找不到 T-005 videoPrompts JSON：${join(branch, 'T-005')}`);
  const t005 = JSON.parse(readFileSync(t005File, 'utf8'));
  const segments = [...(t005.segments || [])].sort((a, b) => Number(a.startSec) - Number(b.startSec));
  if (!segments.length) fail('T-005 沒有 segments');
  const letters = 'abcdefghijklmnopqrstuvwxyz';
  const npFile = ['np.txt', 'NP.txt', 'np.md'].map((name) => join(promptsDir, name)).find((p) => existsSync(p)) || null;
  const items = [];
  for (const [index, seg] of segments.entries()) {
    const letter = letters[index] || `s${index + 1}`;
    const promptFile = [join(promptsDir, `${letter}.txt`), join(promptsDir, `${letter}.md`)].find((p) => existsSync(p)) || join(promptsDir, `${letter}.txt`);
    const item = blankItem(seg.id);
    item.label = seg.title || seg.id;
    item.promptFile = promptFile;
    item.negativePromptFile = npFile;
    item.refs = resolveSegmentRefs(seg);
    item.durationSec = Number(seg.durationSec) || 0;
    item.timelineStartSec = Number(seg.startSec) || 0;
    item.timelineEndSec = Number(seg.endSec) || 0;
    items.push(item);
  }
  return items;
}

function loadState() {
  if (existsSync(stateFile) && !args.reset) {
    try {
      const state = JSON.parse(readFileSync(stateFile, 'utf8'));
      if (Array.isArray(state.items) && state.items.length) {
        for (const item of state.items) {
          item.stages = item.stages || {};
          for (const stage of STAGES) {
            item.stages[stage] = { ...blankStage(), ...(item.stages[stage] || {}) };
            item.stages[stage].audit = { status: 'pending', dir: null, pid: null, ...(item.stages[stage].audit || {}) };
          }
        }
        return state;
      }
    } catch { /* 解析失敗則重建 */ }
  }
  return { version: 2, branch, updatedAt: nowIso(), items: buildBaseItems() };
}
function saveState(state) {
  state.updatedAt = nowIso();
  writeFileSync(stateFile, `${JSON.stringify(state, null, 2)}\n`, 'utf8');
}

// 檢查 T-008 單段審計是否通過（auditFindings.json 的 verdict 含 PASS 且不含 FAIL）
// 若基準段原審計 FAIL 但已由修正段取代（resolvedBy 列出修正段 ID），且所有修正段在同一階段審計 PASS，則視為通過
let stateRef = null;
function auditPassed(item, stage) {
  const dir = join(auditRoot, `${item.id}${STAGE_SUFFIX[stage]}`);
  const findings = join(dir, 'auditFindings.json');
  if (!existsSync(findings)) return false;
  try {
    const data = JSON.parse(readFileSync(findings, 'utf8'));
    const verdict = String(data.verdict || '');
    if (/PASS/i.test(verdict) && !/FAIL/i.test(verdict)) return true;
    const resolvedBy = Array.isArray(data.resolvedBy) ? data.resolvedBy : [];
    if (!resolvedBy.length || !stateRef) return false;
    return resolvedBy.every((fixId) => {
      const fixItem = stateRef.items.find((entry) => entry.id.toLowerCase() === String(fixId).toLowerCase());
      if (!fixItem || fixItem.id === item.id) return false;
      return auditPassed(fixItem, stage);
    });
  } catch {
    return false;
  }
}

function pidAlive(pid) {
  if (!pid) return false;
  try { process.kill(pid, 0); return true; } catch { return false; }
}

// 每段完成後執行 T-008 單段證據準備（Windows 上 detached py 不可靠，改同步執行並寫入 auditRun.log；
// 證據完成後才接續下一段生成，審計本身仍由 T-008 流程逐幀查看聯繫表後判定 PASS／FAIL）
function startAudit(item, stage) {
  if (args.noAudit) return;
  if (!existsSync(auditScript)) { console.warn('[segmentQueue] 找不到 T-008 prepareAudit.py，略過單段審計證據'); return; }
  const outFile = item.stages[stage].file;
  const auditDir = join(auditRoot, `${item.id}${STAGE_SUFFIX[stage]}`);
  mkdirSync(auditDir, { recursive: true });
  console.log(`[segmentQueue] T-008 單段證據準備：${auditDir}`);
  const result = spawnSync('py', ['-3', auditScript, '--video', outFile, '--folder', branch, '--projectDir', branch, '--output', auditDir], {
    encoding: 'utf8',
    windowsHide: true,
    maxBuffer: 64 * 1024 * 1024,
  });
  const logText = `${result.stdout || ''}${result.stderr ? `\n${result.stderr}` : ''}`;
  writeFileSync(join(auditDir, 'auditRun.log'), logText, 'utf8');
  const ok = result.status === 0 && existsSync(join(auditDir, 'auditManifest.json'));
  item.stages[stage].audit = { status: ok ? 'done' : 'failed', dir: auditDir, pid: null, finishedAt: nowIso() };
  console.log(`[segmentQueue] T-008 單段證據${ok ? '完成' : '失敗'}：${auditDir}（exit ${result.status}）`);
  if (!ok) console.warn(`[segmentQueue] T-008 證據準備失敗，請查看 ${join(auditDir, 'auditRun.log')}`);
}

// 等背景審計結束（--waitAudits）；以 auditManifest.json 是否存在判定完成或失敗
function waitAudits(state, timeoutSec) {
  const deadline = Date.now() + timeoutSec * 1000;
  for (;;) {
    let running = 0;
    for (const item of state.items) {
      for (const stage of STAGES) {
        const audit = item.stages[stage].audit;
        if (audit.status !== 'running') continue;
        if (pidAlive(audit.pid) && Date.now() < deadline) { running += 1; continue; }
        audit.status = existsSync(join(audit.dir || '', 'auditManifest.json')) ? 'done' : 'failed';
        audit.finishedAt = nowIso();
        console.log(`[segmentQueue] 背景審計結束：${item.id}${STAGE_SUFFIX[stage]}（${audit.status}）${audit.dir}`);
      }
    }
    if (!running) break;
    sleepSync(2000);
  }
  saveState(state);
}

// 解析 telaGenerate.mjs stdout 的任務 ID 與輸出檔
function parseGenOutput(stdout) {
  const text = String(stdout || '');
  const jobMatch = text.match(/任務 ID：([0-9a-f-]{36})/i);
  const savedMatch = text.match(/已保存成片：([^\r\n]+)/);
  const outMatch = text.match(/輸出影片：([^\r\n]+)/);
  return {
    jobId: jobMatch ? jobMatch[1] : undefined,
    saved: savedMatch ? savedMatch[1].trim() : undefined,
    outputPath: outMatch ? outMatch[1].trim() : undefined,
  };
}

// 取上一段尾幀圖（TELA 原生 chain 續接：下一段首幀＝上一段尾幀），避免段間硬切跳接
function extractLastFrame(videoFile, outPng) {
  try {
    const probe = spawnSync('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-count_frames', '-show_entries', 'stream=nb_read_frames', '-of', 'csv=p=0', videoFile], { encoding: 'utf8', windowsHide: true });
    const total = parseInt(String(probe.stdout || '').trim(), 10);
    if (!Number.isFinite(total) || total < 1) return false;
    const run = spawnSync('ffmpeg', ['-y', '-v', 'error', '-i', videoFile, '-vf', `select=eq(n\\,${total - 1})`, '-fps_mode', 'passthrough', '-frames:v', '1', outPng], { encoding: 'utf8', windowsHide: true });
    return run.status === 0 && existsSync(outPng);
  } catch {
    return false;
  }
}

// 生成單段（first：抽卡單鏡；second：二采；upscale：超分）
function generateItem(item, stage) {
  const stageInfo = item.stages[stage];
  const suffix = STAGE_SUFFIX[stage];
  if (stage === 'first') {
    const duration = Number(item.durationSec);
    if (!(duration >= 5)) {
      console.error(`[segmentQueue] ${item.id} 生成片長 ${duration} 秒 < 5 秒：不得生成，請先依 T-005 規則併入前段或調整切點`);
      return false;
    }
    if (!item.promptFile || !existsSync(item.promptFile)) { console.error(`[segmentQueue] ${item.id} 找不到提示詞檔：${item.promptFile}`); return false; }
    if (!Array.isArray(item.refs) || !item.refs.length) { console.error(`[segmentQueue] ${item.id} 找不到參考圖`); return false; }
    if (item.refs.length > 9) { console.error(`[segmentQueue] ${item.id} 參考圖 ${item.refs.length} 張超過 9 張上限`); return false; }
  } else {
    const prev = stage === 'second' ? item.stages.first : item.stages.second;
    if (!prev.jobId) { console.error(`[segmentQueue] ${item.id} 尚未完成前一階段，無法執行${STAGE_LABEL[stage]}`); return false; }
  }
  let genArgs;
  if (stage === 'first') {
    const npFile = item.negativePromptFile && existsSync(item.negativePromptFile) ? item.negativePromptFile : null;
    // 鏈式續接：若前一段一采已完成，取其尾幀作為本段 firstFrame（對應 TELA 原生 shots[].chain）
    let firstFrameArgs = [];
    const idx = state.items.findIndex((entry) => entry.id === item.id);
    const prevItem = idx > 0 ? state.items[idx - 1] : undefined;
    // --noChain：新場景起始段（例如 V03）不取前一段尾幀，避免把上一場景畫面帶進本段首幀
    if (!args.noChain && prevItem && prevItem.stages.first.status === 'done' && prevItem.stages.first.file && existsSync(prevItem.stages.first.file)) {
      const chainDir = join(videoDir, 'chainFrames');
      mkdirSync(chainDir, { recursive: true });
      const png = join(chainDir, `${item.id}_firstFrame.png`);
      if (extractLastFrame(prevItem.stages.first.file, png)) {
        firstFrameArgs = ['--firstFrame', png];
        console.log(`[segmentQueue] ${item.id} 鏈式首幀：${prevItem.id} 尾幀 → ${png}`);
      } else {
        console.warn(`[segmentQueue] ${item.id} 取 ${prevItem.id} 尾幀失敗，改為無 firstFrame 生成`);
      }
    }
    genArgs = [
      telaScript, '抽卡',
      '--folder', branch,
      '--aspect', String(args.aspect || '9:16'),
      '--duration', String(item.durationSec),
      '--mp', String(args.mp || 0.5),
      '--scene', String(args.scene || 'balanced'),
      '--promptFile', item.promptFile,
      ...(npFile ? ['--negativePromptFile', npFile] : []),
      '--refs', item.refs.join(','),
      ...firstFrameArgs,
      '--noAutoAudit',
    ];
    console.log(`[segmentQueue] ${STAGE_LABEL[stage]} ${item.id}：${item.durationSec}s，${item.refs.length} 張參考圖（${item.refs.map((f) => f.split(/[\\/]/).pop()).join('、')}）`);
  } else {
    const sourceJobId = stage === 'second' ? item.stages.first.jobId : item.stages.second.jobId;
    const command = stage === 'second' ? '二采' : '超分';
    genArgs = [telaScript, command, '--folder', branch, '--source', sourceJobId, '--noAutoAudit'];
    console.log(`[segmentQueue] ${STAGE_LABEL[stage]} ${item.id}：來源 job ${sourceJobId}`);
  }
  stageInfo.status = 'running';
  const run = spawnSync(process.execPath, genArgs, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true, maxBuffer: 64 * 1024 * 1024 });
  if (run.stdout) process.stdout.write(run.stdout);
  if (run.stderr) process.stderr.write(run.stderr);
  if (run.status !== 0) {
    stageInfo.status = 'failed';
    console.error(`[segmentQueue] ${item.id} ${STAGE_LABEL[stage]}失敗（exit ${run.status}）`);
    return false;
  }
  const parsed = parseGenOutput(run.stdout);
  const savedPath = parsed.saved && existsSync(parsed.saved)
    ? parsed.saved
    : parsed.jobId && existsSync(join(videoDir, `${parsed.jobId}.mp4`))
      ? join(videoDir, `${parsed.jobId}.mp4`)
      : parsed.outputPath && existsSync(parsed.outputPath) ? parsed.outputPath : undefined;
  if (!savedPath) { stageInfo.status = 'failed'; console.error(`[segmentQueue] ${item.id} 生成完成但找不到輸出檔案`); return false; }
  const outFile = join(videoDir, `${item.id}${suffix}.mp4`);
  copyFileSync(savedPath, outFile);
  stageInfo.jobId = parsed.jobId || stageInfo.jobId;
  stageInfo.file = outFile;
  stageInfo.status = 'done';
  stageInfo.finishedAt = nowIso();
  console.log(`[segmentQueue] 交付 ${item.id}${suffix}：${outFile}（job ${stageInfo.jobId || '未知'}）`);
  return true;
}

function listQueue(state) {
  console.log(`佇列狀態：${stateFile}`);
  for (const item of state.items) {
    const flags = STAGES.map((stage) => {
      const info = item.stages[stage];
      if (info.status === 'done') {
        const audit = info.audit.status === 'running' ? '審計中' : auditPassed(item, stage) ? '審計通過' : info.audit.status === 'done' || info.audit.status === 'failed' ? '審計待處理' : '待審計';
        return `${STAGE_LABEL[stage]}✓(${audit})`;
      }
      return info.status === 'failed' ? `${STAGE_LABEL[stage]}✗` : `${STAGE_LABEL[stage]}—`;
    }).join('｜');
    const replace = item.replaces ? `｜取代 ${item.replaces.shotId} ${item.replaces.startSec}–${item.replaces.endSec}s` : '';
    const kind = item.kind === 'fix' ? '修正段' : '基準段';
    console.log(`${item.id}（${kind}${replace}）｜${item.label}｜${item.timelineStartSec}–${item.timelineEndSec}s｜生成 ${item.durationSec}s｜${item.refs.length} 張｜${flags}`);
  }
}

const state = loadState();
stateRef = state;
const requested = args.segment !== undefined ? String(args.segment) : undefined;
const stageArg = args.stage !== undefined ? String(args.stage) : undefined;

// 追加修正段（T-008 修正後的分鏡當作新的一段，排在第 4 段之後；依此類推）
// 調整既有修正段的裁切起點：--setFixOffset V05:1.4
if (args.setFixOffset) {
  const [idRaw, secRaw] = String(args.setFixOffset).split(':');
  const target = state.items.find((entry) => entry.id.toLowerCase() === String(idRaw || '').toLowerCase());
  if (!target || !target.replaces) fail(`--setFixOffset 找不到修正段：${idRaw}`);
  const sec = Number(secRaw);
  if (!Number.isFinite(sec) || sec < 0) fail(`--setFixOffset 秒數無效：${secRaw}`);
  target.replaces.offsetSec = sec;
  saveState(state);
  console.log(`[segmentQueue] 已設定 ${target.id} 修正段裁切起點：${sec}s（取代 ${target.replaces.startSec}–${target.replaces.endSec}s）`);
  process.exit(0);
}

if (args.enqueueFix) {
  const replacesRaw = args.replaces ? String(args.replaces) : undefined;
  if (!replacesRaw) fail('--enqueueFix 需要 --replaces <shotId>:<startSec>:<endSec>（例 SH08:16.3:19.0）');
  const parts = replacesRaw.split(':');
  if (parts.length !== 3) fail(`--replaces 格式錯誤：${replacesRaw}（應為 SH08:16.3:19.0）`);
  const replaces = { shotId: parts[0], startSec: Number(parts[1]), endSec: Number(parts[2]) };
  if (!Number.isFinite(replaces.startSec) || !Number.isFinite(replaces.endSec) || replaces.endSec <= replaces.startSec) fail('--replaces 起止秒數無效');
  // 修正段內部裁切起點（秒）：修正段有前置鋪墊時，指定從第 N 秒開始取用（合成時使用）
  if (args.offsetSec !== undefined) {
    const offsetSec = Number(args.offsetSec);
    if (!Number.isFinite(offsetSec) || offsetSec < 0) fail(`--offsetSec 無效：${args.offsetSec}`);
    replaces.offsetSec = offsetSec;
  }
  const duration = Number(args.duration);
  if (!(duration >= 5)) fail(`修正段生成片長 ${args.duration ?? '未提供'} 秒 < 5 秒：T-005 規則不得生成，請把 --duration 設為 ≥5 秒（合成時再裁到取代區間）`);
  const promptFile = args.promptFile ? resolve(process.cwd(), String(args.promptFile)) : undefined;
  if (!promptFile || !existsSync(promptFile)) fail('--enqueueFix 需要 --promptFile（修正段提示詞檔）');
  const refsArg = args.refs ? String(args.refs) : '';
  let refs;
  if (refsArg) {
    refs = refsArg.split(',').map((s) => s.trim()).filter(Boolean).map((p) => (existsSync(p) ? resolve(process.cwd(), p) : resolveAssetRef(p))).filter(Boolean);
  } else {
    refs = (manifest?.refs || []).filter((r) => r.status === 'present' && r.file).map((r) => join(refsDir, r.file)).filter((f) => existsSync(f));
  }
  if (!refs.length) fail('修正段找不到參考圖：請用 --refs 指定 ≤9 張');
  if (refs.length > 9) fail(`修正段參考圖 ${refs.length} 張超過 9 張上限：請用 --refs 精簡`);
  let id = args.id ? String(args.id) : undefined;
  if (!id) {
    const maxNum = state.items.reduce((max, item) => {
      const m = /^V(\d+)$/i.exec(item.id);
      return m ? Math.max(max, Number(m[1])) : max;
    }, 0);
    id = `V${String(maxNum + 1).padStart(2, '0')}`;
  }
  if (state.items.some((item) => item.id.toLowerCase() === id.toLowerCase())) fail(`佇列已有分段 ${id}；請用 --id 指定新編號`);
  const npFile = args.negativePromptFile
    ? resolve(process.cwd(), String(args.negativePromptFile))
    : ['np.txt', 'NP.txt', 'np.md'].map((name) => join(promptsDir, name)).find((p) => existsSync(p)) || null;
  const item = blankItem(id);
  item.kind = 'fix';
  item.label = `修正段（取代 ${replaces.shotId} ${replaces.startSec}–${replaces.endSec}s）`;
  item.promptFile = promptFile;
  item.negativePromptFile = npFile && existsSync(npFile) ? npFile : null;
  item.refs = refs;
  item.durationSec = duration;
  item.timelineStartSec = replaces.startSec;
  item.timelineEndSec = replaces.endSec;
  item.replaces = replaces;
  const afterId = args.after ? String(args.after) : undefined;
  if (afterId) {
    const at = state.items.findIndex((entry) => entry.id.toLowerCase() === afterId.toLowerCase());
    if (at < 0) fail(`--after 找不到分段 ${afterId}`);
    state.items.splice(at + 1, 0, item);
  } else {
    state.items.push(item);
  }
  saveState(state);
  console.log(`[segmentQueue] 已追加修正段 ${id}（排在第 ${state.items.indexOf(item) + 1} 段）：${item.label}｜生成 ${duration}s｜${refs.length} 張參考圖`);
  console.log(`[segmentQueue] 下一步：node segmentQueue.mjs --folder "${branch}" --stage first --segment ${id}`);
  process.exit(0);
}

// 查看佇列
if (requested === 'list' || args.list) {
  // --reset 或首次建立時寫回佇列檔，讓後續 --stage 指令沿用同一份佇列
  if (args.reset || !existsSync(stateFile)) saveState(state);
  listQueue(state);
  process.exit(0);
}

// 查看背景審計狀態
if (args.auditStatus) {
  for (const item of state.items) {
    for (const stage of STAGES) {
      const audit = item.stages[stage].audit;
      if (audit.status === 'pending' && !audit.dir) continue;
      const alive = audit.status === 'running' && pidAlive(audit.pid);
      console.log(`${item.id}${STAGE_SUFFIX[stage]}｜${STAGE_LABEL[stage]}｜審計 ${audit.status}${audit.status === 'running' ? (alive ? '（執行中）' : '（已結束待確認）') : ''}｜通過=${auditPassed(item, stage) ? '是' : '否'}｜${audit.dir || ''}`);
    }
  }
  process.exit(0);
}

// 未指定 stage：相容舊用法 --segment next / --segment Vxx（視為 first 階段）
if (!stageArg) {
  if (!requested) fail('請指定 --stage <first|second|upscale> 或 --segment list｜--segment next｜--segment Vxx｜--enqueueFix｜--auditStatus');
  if (requested === 'next') { args.auto = true; args.stage = 'first'; }
  else { args.stage = 'first'; }
}
const stage = String(args.stage);
if (!STAGES.includes(stage)) fail(`--stage 無效：${stage}（可用 first／second／upscale）`);
const force = Boolean(args.force);
const auto = Boolean(args.auto) || requested === 'next';

// 篩選本次要跑的項目
function eligible(item) {
  const info = item.stages[stage];
  if (info.status === 'done' && !force) return { ok: false, reason: '已完成' };
  if (stage !== 'first') {
    const prev = stage === 'second' ? item.stages.first : item.stages.second;
    if (prev.status !== 'done') return { ok: false, reason: `前一階段（${STAGE_LABEL[stage === 'second' ? 'first' : 'second']}）未完成` };
    const gate = stage === 'second' ? 'first' : 'second';
    if (!args.skipAuditGate && !auditPassed(item, gate)) return { ok: false, reason: `${STAGE_LABEL[gate]}尚未通過 T-008（auditFindings.json verdict 非 PASS）` };
  }
  return { ok: true };
}

let targets = [];
if (requested && requested !== 'next') {
  const ids = requested.split(',').map((s) => s.trim()).filter(Boolean);
  for (const id of ids) {
    const item = state.items.find((entry) => entry.id.toLowerCase() === id.toLowerCase());
    if (!item) fail(`找不到分段 ${id}（可用：${state.items.map((entry) => entry.id).join('、')}）`);
    targets.push(item);
  }
} else if (auto) {
  targets = state.items.filter((item) => eligible(item).ok);
  const skipped = state.items.filter((item) => !eligible(item).ok);
  for (const item of skipped) console.log(`[segmentQueue] 略過 ${item.id}：${eligible(item).reason}`);
  if (!targets.length) { console.log(`[segmentQueue] ${STAGE_LABEL[stage]}階段沒有可執行的分段`); listQueue(state); process.exit(0); }
} else {
  const nextItem = state.items.find((item) => eligible(item).ok);
  if (!nextItem) { console.log(`[segmentQueue] ${STAGE_LABEL[stage]}階段沒有可執行的分段`); listQueue(state); process.exit(0); }
  targets = [nextItem];
}

console.log(`[segmentQueue] ${STAGE_LABEL[stage]}階段：準備執行 ${targets.map((item) => item.id).join('、')}`);
let okCount = 0;
for (const item of targets) {
  const check = eligible(item);
  if (!check.ok && !force) { console.log(`[segmentQueue] 略過 ${item.id}：${check.reason}`); continue; }
  const ok = generateItem(item, stage);
  if (!ok) { saveState(state); continue; }
  okCount += 1;
  saveState(state);
  // 每段完成立即交付並在背景啟動 T-008（不等待），接著跑下一段
  startAudit(item, stage);
  saveState(state);
}

if (args.waitAudits) {
  const timeoutSec = Number(args.auditTimeoutSec || 1800);
  console.log(`[segmentQueue] 等待背景審計結束（最多 ${timeoutSec} 秒）...`);
  waitAudits(state, timeoutSec);
}

console.log(`[segmentQueue] 完成 ${okCount}/${targets.length} 段（${STAGE_LABEL[stage]}）`);
listQueue(state);
const passed = targets.filter((item) => auditPassed(item, stage)).length;
console.log(`[segmentQueue] 本批 T-008 已通過 ${passed}/${targets.length} 段；全部通過後再執行下一階段（${stage === 'first' ? '--stage second --auto' : stage === 'second' ? '--stage upscale --auto' : '合成 concatSegments.mjs --stage upscale'}）`);
if (okCount < targets.length) process.exitCode = 1;
