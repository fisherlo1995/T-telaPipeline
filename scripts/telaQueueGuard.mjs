#!/usr/bin/env node
// telaQueueGuard.mjs — 共用 TELA 隊列安全守門（2026-12-26 用戶定）
// 用途：掃描所有技能腳本／文件，確保冇任何會影響 TELA WebUI 服務、取消 running／queued job、或繞過 3002 隊列直連 8765 serve 的呼叫。
// 用法：node skills\T-telaPipeline\scripts\telaQueueGuard.mjs [--root <dir>]... [--json]
// 退出碼：0 = PASS；1 = 有違規（FAIL）。

import { readdirSync, readFileSync, statSync, existsSync } from 'node:fs';
import { join, extname, resolve, dirname, basename } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const DEFAULT_ROOT = resolve(HERE, '..', '..', '..'); // skills/

const args = process.argv.slice(2);
const roots = [];
let asJson = false;
for (let i = 0; i < args.length; i++) {
  if (args[i] === '--root') { roots.push(resolve(args[++i])); }
  else if (args[i] === '--json') asJson = true;
}
if (!roots.length) roots.push(DEFAULT_ROOT);

const CODE_EXT = new Set(['.mjs', '.js', '.cjs', '.ts', '.py', '.ps1', '.cmd', '.bat', '.sh', '.vbs']);
const DOC_EXT = new Set(['.md']);
const SKIP_DIR = new Set(['node_modules', '.git', '__pycache__', '参考SKILLS', 'dist', '.venv']);

function walk(dir, out) {
  let ents; try { ents = readdirSync(dir, { withFileTypes: true }); } catch { return; }
  for (const e of ents) {
    if (SKIP_DIR.has(e.name)) continue;
    const p = join(dir, e.name);
    if (e.isDirectory()) walk(p, out);
    else out.push(p);
  }
}

// 程式碼檔的硬禁止規則（每條回傳 true = 違規）
const CODE_RULES = [
  { id: 'CANCEL_API', desc: '呼叫 /api/jobs/:id/cancel 取消任務', test: (l) => /\/cancel\b/i.test(l) || /\bcancelJob\b|\bcancel_job\s*\(/.test(l) },
  { id: 'SERVE_8765', desc: '直連 8765 serve（/v1/videos、/free）繞過 3002 隊列', test: (l) => /\b8765\b/.test(l) || /\/v1\/videos\b/.test(l) || /\/free\b/.test(l) },
  { id: 'SYS_API', desc: '呼叫 TELA 系統／設定端點（/api/system、/api/config、/api/models/init-dir）', test: (l) => /\/api\/system\b|\/api\/config\b|\/api\/models\/init-dir\b/.test(l) },
  { id: 'KILL_TELA', desc: '終止／重啟 TELA server 或 serve 進程', test: (l, file) => /(taskkill|Stop-Process|pkill|killall|\.kill\(|SIGKILL)/i.test(l) && /(tela|serve|3002|8765|server)/i.test(l) && !/hkProxy\.py$/i.test(file) },
];
// 文件（SKILL.md 等）禁止寫「指示去做」的危險操作（講「禁止」的規則句不算）
const DOC_RULES = [
  { id: 'DOC_CANCEL', desc: '文件教用 /cancel 取消任務', test: (l) => !/(禁止|不可|不得|唔准|唔可以|嚴禁|严禁|不要|勿)/.test(l) && (/\/api\/jobs\/[^\s`]*\/cancel/i.test(l) || /\bPOST\s+\/api\/jobs\/:id\/cancel/i.test(l)) },
  { id: 'DOC_8765', desc: '文件教直連 8765 serve /v1/videos 繞隊', test: (l) => !/(禁止|不可|不得|唔准|唔可以|嚴禁|严禁|不要|勿)/.test(l) && (/\b8765\b/.test(l) || /\/v1\/videos\b/.test(l)) },
];

const violations = [];
let scanned = 0;
for (const root of roots) {
  if (!existsSync(root)) { console.error('[telaQueueGuard] root 不存在：' + root); process.exit(2); }
  const files = []; walk(root, files);
  for (const f of files) {
    const ext = extname(f).toLowerCase();
    const isCode = CODE_EXT.has(ext);
    const isDoc = DOC_EXT.has(ext) || basename(f).toLowerCase() === 'skill.md';
    if (basename(f) === 'telaQueueGuard.mjs') continue; // 守門腳本自身（含規則式樣字串）\n    if (!isCode && !isDoc) continue;
    let txt; try { txt = readFileSync(f, 'utf8'); } catch { continue; }
    scanned++;
    const lines = txt.split(/\r?\n/);
    if (isCode) {
      lines.forEach((l, i) => {
        for (const r of CODE_RULES) {
          if (r.test(l, f)) violations.push({ rule: r.id, desc: r.desc, file: f, line: i + 1, text: l.trim().slice(0, 160) });
        }
      });
      // DELETE /api/jobs（可能要跨行）
      if (/\/api\/jobs/.test(txt) && /(['"`]DELETE['"`]|method\s*:\s*['"`]delete['"`])/i.test(txt)) {
        const idx = lines.findIndex((l) => /(['"`]DELETE['"`]|method\s*:\s*['"`]delete['"`])/i.test(l));
        violations.push({ rule: 'DELETE_JOB', desc: 'DELETE /api/jobs 刪除任務', file: f, line: idx + 1, text: (lines[idx] || '').trim().slice(0, 160) });
      }
    } else {
      lines.forEach((l, i) => {
        for (const r of DOC_RULES) {
          if (r.test(l)) violations.push({ rule: r.id, desc: r.desc, file: f, line: i + 1, text: l.trim().slice(0, 160) });
        }
      });
    }
  }
}

const uniq = [...new Map(violations.map((v) => [v.rule + '|' + v.file + '|' + v.line, v])).values()];
if (asJson) {
  console.log(JSON.stringify({ ok: uniq.length === 0, scanned, roots, violations: uniq }, null, 2));
} else {
  console.log('[telaQueueGuard] 掃描 ' + scanned + ' 個技能檔案（' + roots.join(' ; ') + '）');
  if (!uniq.length) {
    console.log('[telaQueueGuard] PASS：技能冇任何 cancel / DELETE job / 直連 8765 serve / 殺 TELA 進程 / 改 TELA 設定 的呼叫或指示。');
  } else {
    console.log('[telaQueueGuard] FAIL：' + uniq.length + ' 處違規：');
    for (const v of uniq) console.log('  - [' + v.rule + '] ' + v.desc + '\n      ' + v.file + ':' + v.line + '\n      ' + v.text);
  }
}
process.exit(uniq.length === 0 ? 0 : 1);