#!/usr/bin/env node
/**
 * pitfallGateCheck.mjs — 審計失敗蒸餾 §6 機械輔助檢查（2026-12-27，v2.2.0）
 * 用途：對逐鏡提示詞（T-006 / G-004 / R-005 的 telaAssets/prompts/*.txt）做可 grep 的防呆鎖句檢查，
 *       在 T 入口 Step 0.5（Pitfall Gate P01–P16）前先跑一次，把問題交回 T-003/T-004/T-005 修正。
 * 注意：只讀檔、不呼叫 TELA、不寫專案檔（除 --json 指定的報告）；只是機械輔助，不取代人工逐項核 P01–P16。
 *
 * 用法：
 *   node skills\T-telaPipeline\scripts\pitfallGateCheck.mjs --folder "<branch>"
 *   node skills\T-telaPipeline\scripts\pitfallGateCheck.mjs --folder "<branch>" --dir "<prompts dir>"
 *   node skills\T-telaPipeline\scripts\pitfallGateCheck.mjs --folder "<branch>" --json --strict
 * 退出碼：0＝完成（有 WARN 仍 0）；--strict 時有 FAIL 或 WARN → 1。
 */
import fs from 'node:fs';
import path from 'node:path';

function arg(name, def = null) {
  const i = process.argv.indexOf(name);
  if (i < 0) return def;
  return process.argv[i + 1] && !process.argv[i + 1].startsWith('--') ? process.argv[i + 1] : true;
}
const has = (name) => process.argv.includes(name);

const folder = path.resolve(String(arg('--folder', '')));
if (!arg('--folder')) { console.error('缺少 --folder "<branch>"'); process.exit(2); }
const candidates = [
  arg('--dir', null),
  path.join(folder, 'T-006', 'telaAssets', 'prompts'),
  path.join(folder, 'G-004', 'telaAssets', 'prompts'),
  path.join(folder, 'R-005', 'telaAssets', 'prompts'),
  path.join(folder, 'T-005', 'telaAssets', 'prompts'),
].filter(Boolean).map(String);
const promptsDir = candidates.find((d) => fs.existsSync(d));

const README = 'references/auditFailureDigest.md §6／§7';

const rx = {
  frame1: /first frame|frame\s*one|FRAME\s*1\s+IS\s+ALREADY|第\s*1\s*[幀帧]|第一[幀帧]/i,
  endFrame: /last frame|final frame|最後一[幀帧]|最后一[幀帧]|END[- ]?FRAME/i,
  ots: /over[- ]the[- ]shoulder|\bOTS\b|過肩|越肩|过肩/i,
  fg: /lower[- ]left foreground|foreground[^\n]{0,60}(shoulder|head|後腦|后脑|肩)|前景[^\n]{0,40}(肩|後腦|后脑|虛化|虚化)/i,
  onlySubject: /only\s+<Subject|only\s+one\s+person|is in frame|no\s+<Subject\s*\d+>[^\n]{0,40}(appear|in frame)|畫面只有|画面只有/i,
  whitebox: /WHITEBOX PREVIZ|<Video\s*1>/i,
  typo: /取去/,
  screenDark: /screen[^\n]{0,80}(stays? completely black|black and off|completely off|dark from|is dark)|屏幕[^\n]{0,30}(全黑|熄滅|熄灭|不亮)/i,
  screenCharge: /battery outline|charging lightning|電池框|电池框|充電圖標|充电图标/i,
  cable: /second cable|two cables|cable[^\n]{0,40}strip|cable[^\n]{0,40}(wall outlet|power outlet)|線[^\n]{0,20}拖板|双线|雙線/i,
};
const NP_GROUPS = [
  ['pendant lamp/chandelier/second lamp', /pendant|chandelier|second lamp|extra lamp|吊燈|吊灯/i],
  ['drawer knob/handle', /drawer|knob|抽屜|抽屉|把手/i],
  ['dock/pedestal/two-part', /dock|pedestal|two-part|neck base|兩截|两截|台階/i],
  ['blue screen/notification icon', /notification|blue screen|screen glow|藍光|蓝光|通知/i],
  ['second cable/from strip', /second cable|cable[^\n]{0,30}strip|雙線|双线/i],
  ['exposed prongs', /prong[^\n]{0,20}(expos|visible|out)|外露|插腳外露|插脚外露/i],
  ['bump/coil on old cube', /bump|coil|cylinder on top|凸起|線圈|线圈/i],
];

function readSafe(p) { try { return fs.readFileSync(p, 'utf8'); } catch { return ''; } }

const report = { tool: 'pitfallGateCheck', version: '1.0.0', folder, promptsDir: promptsDir ? path.relative(folder, promptsDir) : null, checkedAt: new Date().toISOString(), shots: [], np: {}, summary: {}, note: '機械輔助；完整 16 條人工檢查見 ' + README };

if (!promptsDir) {
  report.error = '找不到 prompts 目錄（T-006/G-004/R-005/T-005 的 telaAssets/prompts）';
  console.log(JSON.stringify(report, null, 2));
  process.exit(0);
}

const shotFiles = fs.readdirSync(promptsDir).filter((f) => /^[A-Z]+\d+\.txt$/.test(f)).sort((a, b) => {
  const pa = a.match(/^([A-Z]+)(\d+)/); const pb = b.match(/^([A-Z]+)(\d+)/);
  return pa[1] === pb[1] ? Number(pa[2]) - Number(pb[2]) : pa[1].localeCompare(pb[1]);
});

let totals = { PASS: 0, WARN: 0, FAIL: 0 };
for (const f of shotFiles) {
  const code = f.replace(/\.txt$/, '');
  const txt = readSafe(path.join(promptsDir, f));
  const items = [];
  const push = (id, ok, msg) => { items.push({ id, status: ok ? 'PASS' : 'WARN', msg: ok ? '' : msg }); };

  push('G1-frame1-lock', rx.frame1.test(txt), '缺 FRAME-1 LOCK（very first frame / 第 1 幀 句）');
  push('G2-endframe-lock', rx.endFrame.test(txt), '缺 END-FRAME LOCK（last frame 句）');
  const isOts = rx.ots.test(txt);
  if (isOts) push('G3-ots-foreground-lock', rx.fg.test(txt), 'OTS 鏡缺前景鎖句（lower-left foreground／左下前景不離畫）');
  const subjDef = (txt.match(/subject_definitions:([\s\S]*?)(?:\n\s*(?:summary|detailed_description):|$)/i) || [, ''])[1];
  const stateInDef = /battery outline|charging lightning|screen shows|screen is lit|bright (white )?battery|亮屏|屏幕亮|正在充電|正在充电/i.test(subjDef);
  if (stateInDef) { items.push({ id: 'G5-state-in-subject-definitions', status: 'FAIL', msg: 'subject_definitions 內寫了可變屏幕／充電狀態 → 移到每鏡 STATE LOCK 句' }); }
  else items.push({ id: 'G5-state-in-subject-definitions', status: 'PASS', msg: '' });
  if (rx.typo.test(txt)) { items.push({ id: 'G10-typo', status: 'FAIL', msg: '含錯字「取去」（應為「拿去」）' }); }
  else items.push({ id: 'G10-typo', status: 'PASS', msg: '' });
  push('G11-whitebox', rx.whitebox.test(txt), '缺白模參考句（WHITEBOX PREVIZ / <Video 1>；舊項目可豁免）');
  const hasPhone = /phone|手機|手机/i.test(txt);
  if (hasPhone) push('G6-phone-state-sentence', rx.screenDark.test(txt) || rx.screenCharge.test(txt), '提到手機但無明確屏幕狀態句（全黑／只白電池框＋閃電）');
  for (const it of items) totals[it.status] = (totals[it.status] || 0) + 1;
  const bad = items.filter((i) => i.status !== 'PASS');
  report.shots.push({ code, ots: isOts, hasPhone, result: bad.some((i) => i.status === 'FAIL') ? 'FAIL' : bad.length ? 'WARN' : 'PASS', warnings: bad.map((i) => `${i.id}: ${i.msg}`) });
}

const npTxt = readSafe(path.join(promptsDir, 'np.txt'));
if (npTxt) {
  const missing = NP_GROUPS.filter(([, re]) => !re.test(npTxt)).map(([n]) => n);
  report.np = { present: true, missingGroups: missing, result: missing.length ? 'WARN' : 'PASS' };
} else report.np = { present: false, missingGroups: NP_GROUPS.map(([n]) => n), result: 'WARN' };

const shotBad = report.shots.filter((s) => s.result !== 'PASS').length;
report.summary = { shots: report.shots.length, shotsPass: report.shots.length - shotBad, shotsWarnOrFail: shotBad, itemTotals: totals, np: report.np.result };

console.log(`\n=== pitfallGateCheck（審計失敗蒸餾 §6 機械輔助）===`);
console.log(`prompts: ${promptsDir}`);
console.log(`shots: ${report.shots.length}  pass: ${report.summary.shotsPass}  warn/fail: ${shotBad}  np: ${report.np.result}`);
for (const s of report.shots) if (s.warnings.length) console.log(`  [${s.result}] ${s.code}: ${s.warnings.join(' | ')}`);
if (report.np.missingGroups.length) console.log(`  [np] 缺詞組: ${report.np.missingGroups.join('; ')}`);
console.log(`注意：機械輔助只查可 grep 的鎖句；P01–P16 完整人工檢查見 ${README}\n`);

if (has('--json')) {
  const outDir = path.join(folder, 'T-007');
  const out = path.join(outDir, 'pitfallGateCheck.json');
  try { fs.mkdirSync(outDir, { recursive: true }); fs.writeFileSync(out, JSON.stringify(report, null, 2), 'utf8'); console.log('written: ' + out); }
  catch (e) { console.log('write failed: ' + e.message); }
}
if (has('--strict') && (report.summary.shotsWarnOrFail > 0 || report.np.result !== 'PASS')) process.exit(1);
process.exit(0);