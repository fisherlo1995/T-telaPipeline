// T-008 自動單鏡時域去拖影修復（Temporal Latent Upscaler）
// 定位：T-008 Step4 第 9 項「畫面技術瑕疵」判出某分鏡有殘影／拖影／鬼影時，
//       自動只對該分鏡做一采時域去拖影單鏡重抽（不重跑整片、不改其他鏡）。
// ★ 適用範圍（2026-12-25 用戶定，強制）：只修「快速運鏡／快速動作」造成的時序殘影、拖影、鬼影（whip pan／快速搖鏡／快動作拖尾）。
//   爆炸、煙塵、粉塵、粒子、火光、碎片、CG 等 VFX 特效鏡頭「禁止」進入本修復——時域去拖影修不了特效，強行修會把特效修壞
//   （A9 實測：爆炸只剩第 52 幀 1 幀、53 幀泛綠、54–56 幀人物完好復原）。特效鏡頭的問題請改普通一采單鏡重抽（改提示詞／負面詞）或回報用戶。
//   守衛：detectVfxPrompt()（T-telaPipeline/scripts/temporalAv.mjs）掃該鏡正向提示詞，命中 VFX 詞直接 exit 1 拒絕，dryRun 亦同。
// 用法：
//   node T-telaPipeline/scripts/temporalRepair.mjs --folder "<分支目錄>" --codes A5[,A9] [--reason "殘影"] [--motion auto_adaptive_4x] [--steps 2]
//   node T-telaPipeline/scripts/temporalRepair.mjs --folder "<分支目錄>" --plan "<分支目錄>/T-008/temporalRepairPlan.json"
//   （plan JSON 可為 { shots:[{code, reason, motion?}] } / { codes:["A5"] } / 字串陣列；省略 --plan 時自動找 T-008/temporalRepairPlan.json）
// 選項：--stage first（預設且唯一支援；時域去拖影與二采／超分／空間放大／首尾幀／facefix 互斥）
//       --motion auto_adaptive_4x|auto_adaptive_3x|auto_adaptive_2x|full_2x|full_3x|full_4x
//       --steps 1|2（預設 2）；--model <temporalUpscaler stem>（預設由 TELA /api/models 取 desmear 模型）
//       --mp 0.5 --scene balanced --aspect 9:16 --dryRun
// 流程（全自動閉環）：
//   先「剪出問題鏡頭」→ 分離畫面／音軌，原音軌保留（stream copy，不進殘影修復、不被引擎拉伸或截斷）
//   → 呼叫 shotQueue.mjs --folder <branch> --stage first --code <鏡> --force --temporal <motion>
//   → 停用前後幀錨點 → telaGenerate 抽卡單鏡請求附加 temporalUpscaler → 殘影修復只取「畫面軌」（引擎輸出的音軌一律丟棄）
//   → 修復畫面時長對齊原音軌（targetFrames＝round(原音軌秒數×24)；不等長就用 setpts 線性伸縮後固定 24fps）→ 畫面＋原音軌 mux 成 <code>.mp4
//   → shotQueue 自動：舊版本入 history、撤銷 approvals、只清該鏡自己的下游二采／超分（單鏡 lineage；其他鏡保留）、封存舊審計、重跑 prepareAudit.py 證據
//   → 本腳本寫入 T-008/temporalRepairLog.json（含 repair.av 音軌保留／時長對齊明細）→ 必須重跑 T-008 逐幀複審 PASS，再重新合成母版交用戶確認。
//   ★ 只認新流程：交付的 <code>.mp4 必須帶 repair.av（原音軌保留＋畫面時長對齊音軌＋mux），缺此欄代表舊版「整鏡時間軸膨脹截斷」流程，判失敗不得交付。
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const scriptDir = dirname(fileURLToPath(import.meta.url));
const shotQueueScript = resolve(scriptDir, 'shotQueue.mjs');
const temporalAvModule = pathToFileURL(resolve(scriptDir, 'temporalAv.mjs')).href;
const { detectVfxPrompt } = await import(temporalAvModule);
const MOTIONS = ['auto_adaptive_4x', 'auto_adaptive_3x', 'auto_adaptive_2x', 'full_2x', 'full_3x', 'full_4x'];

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
function fail(message) { console.error(`[temporalRepair] ${message}`); process.exit(1); }
function log(message) { console.log(`[temporalRepair] ${message}`); }
const nowIso = () => new Date().toISOString();

const args = parseArgs(process.argv.slice(2));
if (args.help) {
  console.log('用法：node T-telaPipeline/scripts/temporalRepair.mjs --folder "<分支目錄>" --codes A5[,A9] [--reason "殘影"] [--motion auto_adaptive_4x] [--steps 2] [--model <stem>] [--mp 0.5] [--scene balanced] [--aspect 9:16] [--dryRun]');
  console.log('      或 --plan "<分支目錄>/T-008/temporalRepairPlan.json"（預設自動讀取 T-008/temporalRepairPlan.json）');
  console.log('  ★ 僅限「快速運鏡／快速動作」造成的殘影／拖影／鬼影；爆炸／煙塵／粉塵／粒子／火光／碎片／CG 等 VFX 特效鏡頭一律拒絕（detectVfxPrompt 守衛）→ 特效問題改普通一采重抽（不帶 --temporal）');
  process.exit(0);
}
if (!args.folder) fail('缺少 --folder "<分支目錄>"（內含 T-007/shotQueue.json）');
const branch = resolve(process.cwd(), String(args.folder));
if (!existsSync(branch)) fail(`找不到分支目錄：${branch}`);
const queueFile = join(branch, 'T-007', 'shotQueue.json');
if (!existsSync(queueFile)) fail(`找不到 ${queueFile}：時域單鏡修復只支援 shotQueue 逐鏡隊列（先跑 T-007 shotQueue --reset）`);
const stage = String(args.stage || 'first');
if (stage !== 'first') fail(`時域去拖影僅支援 --stage first（收到 ${stage}）：引擎守衛禁止與二采／超分／空間放大／首尾幀同用`);
const motion = String(args.motion || 'auto_adaptive_4x');
if (!MOTIONS.includes(motion)) fail(`--motion 無效：${motion}（可用：${MOTIONS.join('／')}）`);
const steps = args.steps !== undefined ? Number(args.steps) : 2;
if (![1, 2].includes(steps)) fail(`--steps 只能是 1 或 2（收到 ${args.steps}）`);
const dryRun = Boolean(args.dryRun);

// 讀取要修的鏡：--codes 優先；否則讀 --plan 或預設 T-008/temporalRepairPlan.json
let planShots = [];
const planPath = args.plan ? resolve(process.cwd(), String(args.plan)) : join(branch, 'T-008', 'temporalRepairPlan.json');
if (args.codes !== undefined) {
  const codes = String(args.codes).split(',').map((s) => s.trim()).filter(Boolean);
  planShots = codes.map((code) => ({ code, reason: args.reason ? String(args.reason) : 'T-008 第 9 項殘影／拖影／動作變形' }));
} else if (existsSync(planPath)) {
  let parsed;
  try { parsed = JSON.parse(readFileSync(planPath, 'utf8')); } catch (e) { fail(`解析 ${planPath} 失敗：${e.message}`); }
  if (Array.isArray(parsed)) {
    planShots = parsed.map((entry) => typeof entry === 'string' ? { code: entry } : entry);
  } else if (Array.isArray(parsed?.shots)) {
    planShots = parsed.shots;
  } else if (Array.isArray(parsed?.codes)) {
    planShots = parsed.codes.map((code) => ({ code }));
  }
} else if (!args.dryRun) {
  fail('缺少 --codes A5[,A9] 或 --plan（T-008/temporalRepairPlan.json）：請先由 T-008 Step4 第 9 項標記需修復的分鏡');
}
const seenCodes = new Set();
planShots = planShots
  .map((s) => ({ ...s, code: String(s.code || '').trim() }))
  .filter((s) => s.code && !seenCodes.has(s.code.toLowerCase()) && seenCodes.add(s.code.toLowerCase()));
if (!planShots.length) fail('沒有要修復的分鏡（--codes／--plan 為空）');

const queue = JSON.parse(readFileSync(queueFile, 'utf8'));
for (const { code } of planShots) {
  const item = (queue.items || []).find((it) => String(it.code).toLowerCase() === code.toLowerCase());
  if (!item) fail(`分鏡 ${code} 不在 shotQueue（可用：${(queue.items || []).map((it) => it.code).join('、')}）`);
  if (item.stages?.first?.status !== 'done') fail(`分鏡 ${code} 一采尚未完成（status=${item.stages?.first?.status}），不可做時域單鏡修復`);
  // ★ VFX 特效守衛（2026-12-25 用戶定，強制）：只修快速運鏡／快速動作的殘影拖影；爆炸／煙塵／粉塵／粒子／火光／碎片／CG 等特效鏡頭禁止進入（dryRun 亦攔）
  const promptPath = item.promptFile ? String(item.promptFile) : '';
  if (promptPath && existsSync(promptPath)) {
    let promptText = '';
    try { promptText = readFileSync(promptPath, 'utf8'); } catch { /* 讀不到就略過守衛 */ }
    const vfxGuard = detectVfxPrompt(promptText);
    if (vfxGuard.hit) {
      fail(`分鏡 ${code} 命中 VFX 特效詞（${vfxGuard.hits.join('、')}；${promptPath}）：時域去拖影只修「快速運鏡／快速動作」造成的殘影／拖影／鬼影，不修爆炸／煙塵／粉塵／粒子／火光等特效（強行修會把特效修壞：A9 實測爆炸只剩 1 幀並回彈）。請勿把特效鏡頭列入 temporalRepairPlan／--codes；特效問題改用普通一采單鏡重抽（不加 --temporal）：node skills\\T-telaPipeline\\scripts\\shotQueue.mjs --folder "<branch>" --stage first --code ${code} --force（必要時先改提示詞／負面詞），或回報用戶。`);
    }
  }
}

const logFile = join(branch, 'T-008', 'temporalRepairLog.json');
let repairLog = { version: 1, branch, stage, createdAt: nowIso(), runs: [] };
if (existsSync(logFile)) {
  try {
    const prev = JSON.parse(readFileSync(logFile, 'utf8'));
    if (prev && Array.isArray(prev.runs)) repairLog = { ...prev, runs: prev.runs };
  } catch { /* 舊日誌壞掉就重建 */ }
}

const results = [];
let okCount = 0;
for (const entry of planShots) {
  const code = entry.code;
  const codeMotion = entry.motion && MOTIONS.includes(String(entry.motion)) ? String(entry.motion) : motion;
  const currentItem = () => JSON.parse(readFileSync(queueFile, 'utf8')).items.find((it) => String(it.code).toLowerCase() === code.toLowerCase());
  const before = currentItem();
  const genArgs = [
    shotQueueScript, '--folder', branch, '--stage', 'first', '--code', code, '--force', '--temporal', codeMotion,
    '--temporalSteps', String(steps),
    ...(args.model ? ['--temporalModel', String(args.model)] : []),
    ...(args.mp !== undefined ? ['--mp', String(args.mp)] : []),
    ...(args.scene !== undefined ? ['--scene', String(args.scene)] : []),
    ...(args.aspect !== undefined ? ['--aspect', String(args.aspect)] : []),
  ];
  if (dryRun) {
    log(`[dryRun] ${code} ← shotQueue --stage first --code ${code} --force --temporal ${codeMotion} --temporalSteps ${steps}`);
    results.push({ code, motion: codeMotion, status: 'dryRun' });
    continue;
  }
  log(`開始時域去拖影單鏡修復 ${code}（motion=${codeMotion} steps=${steps}；原 job ${before.stages.first.jobId || '未知'}）`);
  const run = spawnSync(process.execPath, genArgs, {
    cwd: process.cwd(),
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: true,
    maxBuffer: 64 * 1024 * 1024,
  });
  const stdout = run.stdout || '';
  const stderr = run.stderr || '';
  process.stdout.write(stdout);
  if (stderr) process.stderr.write(stderr);
  let after;
  try { after = currentItem(); } catch { after = undefined; }
  const stageInfo = after?.stages?.first;
  const av = stageInfo?.repair?.av || null;
  const ok = run.status === 0 && stageInfo?.status === 'done' && stageInfo?.jobId !== before.stages.first.jobId && Boolean(av && av.audioFile && av.audioDurationAfterSec);
  const record = {
    at: nowIso(),
    code,
    stage,
    motion: codeMotion,
    steps,
    model: args.model ? String(args.model) : 'default',
    reason: entry.reason ? String(entry.reason) : '',
    status: ok ? 'done' : 'failed',
    exitCode: run.status,
    previousJobId: before.stages.first.jobId || null,
    jobId: stageInfo?.jobId || null,
    file: stageInfo?.file || null,
    auditDir: stageInfo?.audit?.dir || null,
    auditStatus: stageInfo?.audit?.status || null,
    repair: stageInfo?.repair || null,
    av: av ? { policy: av.policy, audioFile: av.audioFile, audioSec: av.audioSec, framesBefore: av.framesBefore, framesAfter: av.framesAfter, durationAfterSec: av.durationAfterSec, audioDurationAfterSec: av.audioDurationAfterSec, conformMode: av.conformMode } : null,
  };
  if (!ok && run.status === 0) console.error(`[temporalRepair] ${code} 修復未走新 A/V 流程（缺少 repair.av：原音軌保留＋畫面時長對齊音軌＋mux），視為失敗`);
  results.push(record);
  repairLog.runs.push(record);
  mkdirSync(join(branch, 'T-008'), { recursive: true });
  writeFileSync(logFile, `${JSON.stringify(repairLog, null, 2)}\n`, 'utf8');
  if (ok) {
    okCount += 1;
    log(`完成 ${code}：新 job ${record.jobId}（${record.file}）；原音軌保留 ${av.audioSec}s（合成後音軌 ${av.audioDurationAfterSec}s）；修復畫面 ${av.framesBefore} 幀 → 對齊音軌 ${av.framesAfter} 幀（${av.conformMode}）並合成；舊版本已入 history；approvals 已撤銷／下游已失效；舊審計已封存；證據已重跑（${record.auditStatus}）`);
  } else {
    console.error(`[temporalRepair] ${code} 修復失敗（exit ${run.status}）：請檢查上方 shotQueue／telaGenerate 輸出`);
  }
}

console.log(JSON.stringify({
  ok: dryRun ? true : okCount === planShots.length,
  branch,
  stage,
  dryRun,
  repaired: okCount,
  total: planShots.length,
  logFile: dryRun ? null : logFile,
  results,
  next: [
    '1) 對修復後分鏡重跑 T-008 逐幀複審（Step4 第 9 項等全部 1–17 項）確認殘影／變形消失且無新瑕疵；shotQueue 已自動重跑 prepareAudit.py 產生新審計證據',
    '2) 複審 PASS 後，若該階段母版已存在，重新執行 shotConcat.mjs --folder "<branch>" --stage first --segment all 合成新 master_first.mp4',
    '3) 母版更新後必須重新發給用戶確認；未經用戶明確通過不得 --approve first，且不得進入二采',
  ],
}, null, 2));
if (!dryRun && okCount < planShots.length) process.exitCode = 1;