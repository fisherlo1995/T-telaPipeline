#!/usr/bin/env node
// sceneAssetAuditCheck.mjs — 場景資產圖審計硬閘（2026-12-26 用戶定：場景圖生成後必須審計，T／R／R 技能全部適用）
//
// 規則：所有場景資產圖（施工圖 PLAN、wide 主視角、每張反打圖）一律 16:9、純空景無人物，由管線自動同源生成，
//       生成後必須寫 <branch>/.../sceneAssetAudit.json 逐張審計（verdict 必須 PASS），PASS 才可寫入 refs 並進入
//       T-005/T-007（或 R-005／TELA）。無審計檔、任何一張 FAIL／缺檔／非 16:9／anchorSet 有圖未審 → exit 1。
//
// 用法：node sceneAssetAuditCheck.mjs --folder "<分支目錄>" [--json]
// 掃描 <folder> 內所有 sceneAssetAudit.json（忽略 _deprecated、node_modules、.git）。
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';

const args = process.argv.slice(2);
let folder = '';
for (let i = 0; i < args.length; i++) {
  if (args[i] === '--folder') folder = args[++i];
}
if (!folder || !existsSync(folder)) {
  console.error('[sceneAssetAuditCheck] 用法：node sceneAssetAuditCheck.mjs --folder "<分支目錄>"');
  process.exit(2);
}

const SKIP = new Set(['_deprecated', 'node_modules', '.git', 'outputs', 'logs']);
function walk(dir, out) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    let st;
    try { st = statSync(p); } catch { continue; }
    if (st.isDirectory()) { if (!SKIP.has(name)) walk(p, out); }
    else {
      if (name === 'sceneAssetAudit.json') out.audits.push(p);
      if (name === 'anchorSet.json') out.anchors.push(p);
    }
  }
}

function pngSize(file) {
  try {
    const b = readFileSync(file);
    if (b.length < 24 || b[0] !== 0x89 || b[1] !== 0x50) return null;
    return { w: b.readUInt32BE(16), h: b.readUInt32BE(20) };
  } catch { return null; }
}

function findFile(baseDirs, name) {
  for (const d of baseDirs) {
    const direct = join(d, name);
    if (existsSync(direct)) return direct;
    for (const sub of ['refs', 'assets', 'assets_src', join('T-006', 'telaAssets', 'refs')]) {
      const p = join(d, sub, name);
      if (existsSync(p)) return p;
    }
  }
  return null;
}

const found = { audits: [], anchors: [] };
walk(folder, found);
const errors = [];
const report = [];

if (!found.audits.length) errors.push('找不到 sceneAssetAudit.json —— 場景圖生成後必須審計（寫入 sceneAssetAudit.json，逐張 verdict=PASS）');

for (const ap of found.audits) {
  let a;
  try { a = JSON.parse(readFileSync(ap, 'utf8')); } catch (e) { errors.push(`${ap} 無法解析：${e.message}`); continue; }
  const baseDirs = [dirname(ap), join(dirname(ap), 'refs'), dirname(dirname(ap))];
  if (String(a.result || '').toUpperCase() !== 'PASS') errors.push(`${ap}: result 必須是 PASS（現為 ${a.result}）`);
  if (!Array.isArray(a.assets) || !a.assets.length) errors.push(`${ap}: assets 為空`);
  const passed = new Set();
  for (const asset of a.assets || []) {
    const file = String(asset.file || asset.fileName || '');
    const verdict = String(asset.verdict || '').toUpperCase();
    if (verdict !== 'PASS') errors.push(`${ap}: ${file || '(未命名)'} verdict=${asset.verdict} ≠ PASS`);
    const fp = file ? findFile(baseDirs, file) : null;
    if (!fp) { errors.push(`${ap}: 審計檔指向的圖檔不存在（${file}）`); continue; }
    const sz = pngSize(fp);
    if (!sz) { errors.push(`${file}: 不是可讀 PNG（無法驗 16:9）`); continue; }
    const ratio = sz.w / sz.h;
    const ok169 = Math.abs(ratio - 16 / 9) < 0.01;
    if (!ok169) errors.push(`${file}: 尺寸 ${sz.w}x${sz.h} 不是 16:9`);
    let dimsAudit = asset.dims || (asset.width && asset.height ? `${asset.width}x${asset.height}` : '');
    if (dimsAudit && String(dimsAudit) !== `${sz.w}x${sz.h}`) errors.push(`${file}: 審計記錄 dims=${dimsAudit} 與實際 ${sz.w}x${sz.h} 不符`);
    if (verdict === 'PASS' && ok169) passed.add(file.toLowerCase());
    report.push(`  ${verdict === 'PASS' && ok169 ? 'PASS' : 'FAIL'}  ${file}  ${sz.w}x${sz.h}  [${asset.role || ''}]`);
  }
  // anchorSet coverage
  for (const anc of found.anchors) {
    if (dirname(anc).toLowerCase() !== dirname(ap).toLowerCase()) continue;
    let set;
    try { set = JSON.parse(readFileSync(anc, 'utf8')); } catch { continue; }
    for (const [sc, v] of Object.entries(set)) {
      const names = new Set();
      const push = (x) => { if (typeof x === 'string' && /\.(png|jpe?g|webp)$/i.test(x)) names.add(basename(x).toLowerCase()); };
      push(v.anchor); push(v.anchorA); push(v.anchorB); push(v.plan); push(v.annot); push(v.clayA); push(v.clayB);
      for (const x of Object.values(v.reverse || {})) push(String(x).split(/[（(]/)[0]);
      for (const x of Object.values(v.shots || {})) push(String(x).split(/[（(]/)[0]);
      for (const x of Object.values(v.reverse || {})) push(String(x).split(/[（(]/)[0]);
      for (const n of names) {
        if (n.includes('plan') || n.includes('annot') || n.includes('clay')) continue; // 施工圖／標注圖／白模圖只作母版／幾何真值，不入 refs（r13）
        if (!passed.has(n)) errors.push(`${anc}: ${sc} 使用的場景錨圖 ${n} 沒有 sceneAssetAudit PASS 記錄`);
      }
    }
  }
}

console.log(`[sceneAssetAuditCheck] folder=${folder}`);
console.log(`[sceneAssetAuditCheck] audit files=${found.audits.length}`);
for (const l of report) console.log(l);
if (errors.length) {
  console.log(`[sceneAssetAuditCheck] FAIL (${errors.length})`);
  for (const e of errors) console.log('  ✗ ' + e);
  process.exit(1);
}
console.log('[sceneAssetAuditCheck] PASS — 全部場景資產圖已審計 PASS 且 16:9');
process.exit(0);