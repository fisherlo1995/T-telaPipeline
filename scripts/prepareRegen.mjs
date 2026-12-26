#!/usr/bin/env node
// T-008 上游修改後「重新抽卡檔包」產生器（繁體中文註釋）：
// 每次 T-008 審計回饋並修改上游（T-002–T-006）後，在 <分支目錄>/T-008/ 建立新資料夾：
//   firstPass-<N>（一采）／secondPass-<N>（二采）
// 內含每個需重新抽卡分鏡的「提示詞檔」＋「反向提示詞檔」（以分鏡時間命名），另附 regenManifest.json。
// 用法：
//   node prepareRegen.mjs --folder "<分支目錄>" --stage first --all --reason "S4 改 POV 微距、讀音修正"
//   node prepareRegen.mjs --folder "<分支目錄>" --stage first --shots SH08,SH12 --reason "SH08 手部歸屬、SH12 火焰"
//   node prepareRegen.mjs --folder "<分支目錄>" --stage second --shots SH09
//   node prepareRegen.mjs --folder "<分支目錄>" --list
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';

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
function fail(message) { console.error(`[prepareRegen] ${message}`); process.exit(1); }
function pickLatest(dir, pattern) {
  if (!existsSync(dir)) return undefined;
  return readdirSync(dir).filter((f) => pattern.test(f)).sort().reverse().map((f) => join(dir, f))[0];
}
function fmtSec(value) { return Number(value || 0).toFixed(1); }

const args = parseArgs(process.argv.slice(2));
if (args.help) {
  console.log('用法：node prepareRegen.mjs --folder "<分支目錄>" --stage first|second [--shots SH08,SH12 | --all] [--reason "..."] [--round N] [--list]');
  process.exit(0);
}
const branch = args.folder ? resolve(process.cwd(), String(args.folder)) : undefined;
if (!branch || !existsSync(branch)) fail('缺少或找不到 --folder（分支目錄）');
const auditRoot = join(branch, 'T-008');
const stageArg = String(args.stage || 'first').toLowerCase();
const stageName = stageArg === 'second' || stageArg === '二采' || stageArg === 'secondpass' ? 'secondPass' : 'firstPass';
const stageLabel = stageName === 'secondPass' ? '二采' : '一采';

// --list：列出既有重新抽卡檔包
if (args.list) {
  if (!existsSync(auditRoot)) { console.log('[prepareRegen] 尚無 T-008 目錄'); process.exit(0); }
  const dirs = readdirSync(auditRoot, { withFileTypes: true }).filter((e) => e.isDirectory() && /^(firstPass|secondPass)-\d+$/.test(e.name)).map((e) => e.name).sort();
  if (!dirs.length) console.log('[prepareRegen] 尚無重新抽卡檔包');
  for (const name of dirs) {
    const manifestFile = join(auditRoot, name, 'regenManifest.json');
    let info = '';
    if (existsSync(manifestFile)) {
      try {
        const m = JSON.parse(readFileSync(manifestFile, 'utf8'));
        info = `｜${(m.shots || []).length} 鏡（${(m.shots || []).map((s) => s.shotId).join('、')}）｜${m.reason || ''}`;
      } catch { /* 忽略解析失敗 */ }
    }
    console.log(`${name}${info}`);
  }
  process.exit(0);
}

const t005File = pickLatest(join(branch, 'T-005'), /^videoPrompts.*\.json$/i);
if (!t005File) fail(`找不到 T-005 videoPrompts JSON：${join(branch, 'T-005')}`);
const t005 = JSON.parse(readFileSync(t005File, 'utf8'));
const t003File = pickLatest(join(branch, 'T-003'), /^storyboard.*\.json$/i);
const t003 = t003File ? JSON.parse(readFileSync(t003File, 'utf8')) : { shots: [] };
const segments = t005.segments || [];
if (!segments.length) fail('T-005 沒有 segments');

// 反向提示詞：優先 T-006 prompts/np.txt，其次 T-005 globalNegativePrompt.en
const npPath = join(branch, 'T-006', 'telaAssets', 'prompts', 'np.txt');
const negative = existsSync(npPath) ? readFileSync(npPath, 'utf8').trim() : String(t005.globalNegativePrompt?.en || '').trim();
if (!negative) fail('找不到反向提示詞（T-006 np.txt 或 T-005 globalNegativePrompt.en）');

// 選定要重新抽卡的分鏡
const allShots = t003.shots?.length ? t003.shots : segments.flatMap((seg) => (seg.shotIds || []).map((id) => ({ id })));
let chosen;
if (args.all) chosen = allShots.map((s) => s.id);
else if (args.shots) chosen = String(args.shots).split(',').map((s) => s.trim()).filter(Boolean);
else fail('請指定 --shots SH08,SH12 或 --all（全部鏡頭重新抽卡）');

// 解析 H3 六段
function parseH3(text) {
  const keys = ['subject_definitions', 'summary', 'retention_analysis', 'detailed_description', 'overall_soundscape', 'non_diegetic_music'];
  const out = {};
  for (let i = 0; i < keys.length; i += 1) {
    const start = text.indexOf(`${keys[i]}:`);
    if (start < 0) { out[keys[i]] = ''; continue; }
    const end = i + 1 < keys.length ? text.indexOf(`${keys[i + 1]}:`, start) : text.length;
    out[keys[i]] = text.slice(start + keys[i].length + 1, end < 0 ? text.length : end).trim();
  }
  return out;
}

// 產生單鏡六段式 H3 提示詞（取該段 H3 EN，只保留該分鏡的 [Shot N] 並改為 [Shot 1] 不帶時間碼）
function buildShotPrompt(seg, shotId) {
  const index = (seg.shotIds || []).indexOf(shotId);
  if (index < 0) return null;
  const h = parseH3(String(seg.h3?.en || ''));
  const parts = h.detailed_description.split(/(?=\[Shot \d+\])/);
  const style = (parts[0] || '').trim();
  const shotPart = parts.slice(1).find((p) => new RegExp(`^\\[Shot ${index + 1}\\]`).test(p.trim()));
  if (!shotPart) return null;
  const body = shotPart.trim()
    .replace(/^\[Shot \d+\]\s*/, '')
    .replace(/^At \d{1,2}:\d{2}\.\d{3}\s*/i, '')
    .replace(/^the camera cuts to\s*/i, '')
    .trim();
  // 單鏡重抽只保留本鏡動作，避免原段多鏡 summary 把模型帶去生成開場或其他鏡
  const shotInfo = (t003.shots || []).find((s) => s.id === shotId);
  const shotStart = shotInfo?.startSec ?? seg.startSec;
  const shotEnd = shotInfo?.endSec ?? seg.endSec;
  const shotDur = Math.max(0.1, Number(shotEnd) - Number(shotStart));
  const singleSummary = `A ${shotDur.toFixed(1)}-second single-shot unit: ${body}`;
  const text = [
    'subject_definitions:',
    h.subject_definitions,
    'summary:',
    `[reference generation] 單鏡重抽：${shotId}（${fmtSec(shotStart)}–${fmtSec(shotEnd)}s；原段 ${seg.id} 第 ${index + 1} 鏡）`,
    singleSummary,
    'retention_analysis:',
    h.retention_analysis,
    'detailed_description:',
    style,
    `[Shot 1] ${body}`,
    'overall_soundscape:',
    h.overall_soundscape,
    'non_diegetic_music:',
    'N/A',
  ].join('\n');
  return { text, segId: seg.id, segmentShotIndex: index + 1 };
}

// 新資料夾編號：firstPass-1、firstPass-2…（分開一采／二采）
let round = args.round !== undefined ? Number(args.round) : undefined;
if (!Number.isFinite(round)) {
  const existing = existsSync(auditRoot)
    ? readdirSync(auditRoot, { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => e.name)
    : [];
  const nums = existing.map((name) => new RegExp(`^${stageName}-(\\d+)$`).exec(name)).filter(Boolean).map((m) => Number(m[1]));
  round = nums.length ? Math.max(...nums) + 1 : 1;
}
const outDir = join(auditRoot, `${stageName}-${round}`);
if (existsSync(outDir)) {
  if (!args.force) fail(`資料夾已存在：${outDir}（請用 --round 指定新編號，或加 --force 重建同一資料夾）`);
  rmSync(outDir, { recursive: true, force: true });
}
mkdirSync(outDir, { recursive: true });

const created = [];
const skipped = [];
for (const shotId of chosen) {
  const shot = (t003.shots || []).find((s) => s.id === shotId);
  const seg = segments.find((s) => (s.shotIds || []).includes(shotId));
  if (!seg) { skipped.push(`${shotId}（T-005 沒有包含此鏡的段）`); continue; }
  const built = buildShotPrompt(seg, shotId);
  if (!built) { skipped.push(`${shotId}（${seg.id} H3 EN 找不到 [Shot N]）`); continue; }
  const startSec = Number(shot?.startSec ?? seg.startSec);
  const endSec = Number(shot?.endSec ?? seg.endSec);
  const baseName = `${fmtSec(startSec)}s-${fmtSec(endSec)}s_${shotId}`;
  const promptFile = `${baseName}_prompt.txt`;
  const npFile = `${baseName}_np.txt`;
  writeFileSync(join(outDir, promptFile), `${built.text}\n`, 'utf8');
  writeFileSync(join(outDir, npFile), `${negative}\n`, 'utf8');
  created.push({
    shotId,
    startSec,
    endSec,
    durationSec: Math.round((endSec - startSec) * 100) / 100,
    segmentId: built.segId,
    segmentShotIndex: built.segmentShotIndex,
    promptFile,
    npFile,
  });
}
if (!created.length) fail(`沒有任何分鏡產生成功：${skipped.join('；')}`);

const manifest = {
  source: 'T-telaPipeline（T-008）/prepareRegen.mjs',
  stage: stageName,
  stageLabel,
  round,
  createdAt: new Date().toISOString(),
  reason: args.reason ? String(args.reason) : '',
  branch,
  sources: {
    t005: t005File,
    t003: t003File || null,
    negative: existsSync(npPath) ? npPath : 'T-005 globalNegativePrompt.en',
  },
  namingRule: '以分鏡時間命名：<startSec>s-<endSec>s_<shotId>_prompt.txt（單鏡六段式 H3 提示詞）＋<startSec>s-<endSec>s_<shotId>_np.txt（反向提示詞）',
  shots: created,
  skipped,
};
writeFileSync(join(outDir, 'regenManifest.json'), `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');

console.log(`[prepareRegen] 已建立 ${stageLabel}重新抽卡檔包：${outDir}`);
for (const item of created) {
  console.log(`  ${item.shotId}｜${fmtSec(item.startSec)}–${fmtSec(item.endSec)}s（${item.durationSec}s）｜${item.promptFile}｜${item.npFile}`);
}
if (skipped.length) console.log(`  略過：${skipped.join('；')}`);
console.log('[prepareRegen] T-007 用法：--promptFile "<prompt 檔>" --negativePromptFile "<np 檔>" --duration <該鏡秒數>，或 segmentQueue --enqueueFix --promptFile "<prompt 檔>" --negativePromptFile "<np 檔>" --replaces <SHxx>:<start>:<end>');
