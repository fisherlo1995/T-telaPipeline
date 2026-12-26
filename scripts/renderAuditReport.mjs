#!/usr/bin/env node
// T-008 HTML 審計報告產生器（零依賴，風格對齊 TVC-skills 紙張／印章配色，加入互動篩選、證據燈箱與多視角優化）

import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const skillRoot = resolve(here, '..');

function parseArgs(argv) {
  const args = { auditDir: undefined, findings: undefined, output: undefined };
  const list = [...argv];
  while (list.length) {
    const item = list.shift();
    if (item === '--auditDir' || item === '--audit-dir') args.auditDir = list.shift();
    else if (item === '--findings') args.findings = list.shift();
    else if (item === '--output' || item === '-o') args.output = list.shift();
    else if (item === '--help' || item === '-h') args.help = true;
    else if (!item.startsWith('--') && !args.auditDir) args.auditDir = item;
    else throw new Error('未知參數：' + item);
  }
  return args;
}

const helpText = `T-008 HTML 審計報告產生器

用法：
  node T-telaPipeline/scripts/renderAuditReport.mjs --auditDir "<審計目錄>" [--findings auditFindings.json] [--output auditReport.html]

輸入：
  auditManifest.json      prepareAudit.py 產生（必需）
  auditFindings.json      逐幀審計與多視角優化結果（建議；缺少時仍會產生證據型報告）
  complianceHits.json     廣告用語靜態掃描（可選，會併入 manifest）

輸出：
  <auditDir>/auditReport.html
`;

function readJson(path, fallback = undefined) {
  if (!existsSync(path)) return fallback;
  try {
    return JSON.parse(readFileSync(path, 'utf8'));
  } catch (error) {
    throw new Error('無法解析 JSON：' + path + '（' + error.message + '）');
  }
}

function esc(value) {
  return String(value ?? '').replace(/[&<>"']/g, char => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  }[char]));
}

function fmtTime(seconds) {
  const value = Number(seconds) || 0;
  const totalMs = Math.max(0, Math.round(value * 1000));
  const minutes = Math.floor(totalMs / 60000);
  const rest = totalMs % 60000;
  const secs = Math.floor(rest / 1000);
  const ms = rest % 1000;
  return String(minutes).padStart(2, '0') + ':' + String(secs).padStart(2, '0') + '.' + String(ms).padStart(3, '0');
}

function normalizeVerdict(value) {
  const text = String(value || '').trim().toUpperCase();
  if (text === 'PASS' || text === '通過' || text === '通过') return 'PASS';
  if (text === 'FAIL' || text === '不通過' || text === '不通过' || text === '失敗') return 'FAIL';
  if (text === 'CONDITIONAL PASS' || text === 'CONDITIONAL' || text === '有條件通過' || text === '條件通過') return 'CONDITIONAL PASS';
  return value ? String(value) : '待審計';
}

function verdictClass(verdict) {
  if (verdict === 'PASS') return 'verdict-pass';
  if (verdict === 'FAIL') return 'verdict-fail';
  if (verdict === 'CONDITIONAL PASS') return 'verdict-cond';
  return 'verdict-pending';
}

function severityOrder(severity) {
  const map = { S0: 0, S1: 1, S2: 2, S3: 3 };
  return map[severity] ?? 9;
}

function severityClass(severity) {
  return 'sev-' + String(severity || 'S3').toLowerCase();
}

function resolveImage(auditDir, path) {
  if (!path) return '';
  const clean = String(path).split('#')[0].trim();
  if (!clean) return '';
  const abs = isAbsolute(clean) ? clean : resolve(auditDir, clean);
  const rel = relative(auditDir, abs).split(sep).join('/');
  if (!rel.startsWith('..')) return rel;
  return 'file:///' + abs.replace(/\\/g, '/');
}

function evidenceItems(item, auditDir) {
  const raw = [];
  if (Array.isArray(item.evidenceImages)) raw.push(...item.evidenceImages);
  if (Array.isArray(item.evidence)) raw.push(...item.evidence);
  if (typeof item.evidence === 'string') raw.push(item.evidence);
  const seen = new Set();
  const images = [];
  const texts = [];
  for (const entry of raw) {
    if (!entry) continue;
    if (typeof entry === 'string') {
      const [path, note] = entry.split('#');
      const trimmed = path.trim();
      if (!trimmed) continue;
      if (/\.(jpe?g|png|webp|gif)$/i.test(trimmed)) {
        const src = resolveImage(auditDir, trimmed);
        if (!seen.has(src)) {
          seen.add(src);
          images.push({ src, caption: note || trimmed });
        }
      } else {
        texts.push(entry);
      }
    } else if (typeof entry === 'object' && entry.path) {
      const src = resolveImage(auditDir, entry.path);
      if (!seen.has(src)) {
        seen.add(src);
        images.push({ src, caption: entry.caption || entry.note || entry.path });
      }
    }
  }
  return { images, texts };
}

function normalizeFindings(manifest, findings, compliance) {
  const source = findings || {};
  const issues = Array.isArray(source.issues) ? [...source.issues] : [];
  issues.sort((a, b) => {
    const sev = severityOrder(a.severity) - severityOrder(b.severity);
    if (sev !== 0) return sev;
    const shot = (Number(a.shotIndex) || 0) - (Number(b.shotIndex) || 0);
    if (shot !== 0) return shot;
    return (Number(a.startSeconds) || 0) - (Number(b.startSeconds) || 0);
  });
  const coverage = {
    sheetsReviewed: Number(source.coverage?.sheetsReviewed ?? 0),
    sheetsTotal: Number(source.coverage?.sheetsTotal ?? manifest.sheetCount ?? 0),
    framesReviewed: Number(source.coverage?.framesReviewed ?? 0),
    framesTotal: Number(source.coverage?.framesTotal ?? manifest.frameCount ?? 0),
    fullResFramesReviewed: Array.isArray(source.coverage?.fullResFramesReviewed) ? source.coverage.fullResFramesReviewed : [],
    audioChecked: Boolean(source.coverage?.audioChecked),
    ocrChecked: Boolean(source.coverage?.ocrChecked),
    asrChecked: Boolean(source.coverage?.asrChecked),
    notes: source.coverage?.notes || '',
  };
  const promptHits = (manifest.adCompliance?.hits || []).map(hit => ({ ...hit, sourceType: '提示詞／素材文字' }));
  const videoHits = (source.adCompliance?.videoTextHits || []).map(hit => ({ ...hit, sourceType: '畫面文字／字幕' }));
  const audioHits = [
    ...(source.adCompliance?.audioHits || []),
    ...((manifest.adCompliance?.audioHits?.hits || []).map(hit => ({ ...hit, sourceType: '語音／ASR' }))),
  ].map(hit => ({ ...hit, sourceType: hit.sourceType || '語音／ASR' }));
  const seenHits = new Set();
  const adHits = [];
  for (const hit of [...promptHits, ...videoHits, ...audioHits]) {
    const key = [hit.sourceType, hit.source, hit.term, hit.shotIndex, hit.start, hit.time].join('|');
    if (seenHits.has(key)) continue;
    seenHits.add(key);
    adHits.push(hit);
  }
  const matrix = source.consistencyMatrix && Array.isArray(source.consistencyMatrix.columns)
    ? source.consistencyMatrix
    : {
        columns: ['角色身份', '服裝／配件', '場景／布局', '道具／產品', '光線／色溫', '色調／質感', '風格', '空間／軸線', '動作承接', '文字／Logo'],
        rows: (manifest.shots || []).map(shot => ({ shotIndex: shot.index, cells: {} })),
      };
  const optimizations = Array.isArray(source.multiAngleOptimizations) ? source.multiAngleOptimizations : [];
  const shotNotes = Array.isArray(source.shotNotes) ? source.shotNotes : [];
  const realPersonVfx = source.realPersonVfx && typeof source.realPersonVfx === 'object' ? source.realPersonVfx : null;
  const audioReview = source.audioReview && typeof source.audioReview === 'object' ? source.audioReview : null;
  const faceCrashReview = source.faceCrashReview && typeof source.faceCrashReview === 'object' ? source.faceCrashReview : null;
  const dialogueReview = source.dialogueReview && typeof source.dialogueReview === 'object' ? source.dialogueReview : null;
  const verdict = normalizeVerdict(source.verdict || (issues.some(issue => issue.severity === 'S0') ? 'FAIL' : issues.length ? 'CONDITIONAL PASS' : '待審計'));
  return {
    verdict,
    summary: source.summary || '',
    coverage,
    issues,
    adHits,
    matrix,
    realPersonVfx,
    audioReview,
    faceCrashReview,
    dialogueReview,
    faceScan: manifest.faceScan || null,
    dialogueAnalysis: manifest.dialogueReview || null,
    optimizations,
    shotNotes,
    limitations: Array.isArray(source.limitations) && source.limitations.length ? source.limitations : (manifest.limitations || []),
    raw: source,
  };
}

function shotPrompt(shot) {
  return shot?.prompt || '';
}

function renderIssueCard(issue, auditDir) {
  const evidence = evidenceItems(issue, auditDir);
  const shotIndexes = Array.isArray(issue.shotIndexes) && issue.shotIndexes.length
    ? issue.shotIndexes
    : (issue.shotIndex !== undefined && issue.shotIndex !== null ? [issue.shotIndex] : []);
  const shotLabel = shotIndexes.length > 1 ? '鏡 ' + shotIndexes.join(' / ') : (shotIndexes.length === 1 ? '鏡 ' + shotIndexes[0] : '全片');
  const timeLabel = [issue.startTime, issue.endTime].filter(Boolean).join(' – ') || issue.time || '—';
  const framesLabel = issue.frames || (issue.frameRange || '—');
  const evidenceHtml = evidence.images.length
    ? '<div class="evidence-grid">' + evidence.images.map((img, index) => `
        <figure class="evidence-item">
          <button type="button" class="thumb-btn" data-lightbox="${esc(img.src)}" data-caption="${esc(img.caption)}">
            <img src="${esc(img.src)}" loading="lazy" alt="${esc(img.caption)}">
          </button>
          <figcaption>${esc(img.caption)}</figcaption>
        </figure>`).join('') + '</div>'
    : (evidence.texts.length ? '<p class="muted">證據：' + esc(evidence.texts.join('；')) + '</p>' : '');
  return `
    <article class="issue-card" data-severity="${esc(issue.severity || 'S3')}" data-category="${esc(issue.category || '')}" data-shot="${esc(shotIndexes[0] ?? '')}" data-search="${esc([issue.id, issue.title, issue.description, issue.category, issue.fix, issue.cause, issue.shotIndex].join(' ').toLowerCase())}">
      <div class="issue-head">
        <div class="issue-title-row">
          <span class="sev ${severityClass(issue.severity)}">${esc(issue.severity || 'S3')}</span>
          <span class="issue-id">${esc(issue.id || 'ISSUE')}</span>
          <h3>${esc(issue.title || issue.category || '未命名問題')}</h3>
        </div>
        <button type="button" class="mini-btn" data-copy-text="${esc([issue.id, issue.title].filter(Boolean).join(' '))}">複製 ID</button>
      </div>
      <div class="chip-row">
        <span class="chip chip-shot">${esc(shotLabel)}</span>
        <span class="chip chip-time">${esc(timeLabel)}</span>
        <span class="chip">${esc(framesLabel)}</span>
        <span class="chip chip-cat">${esc(issue.category || '未分類')}</span>
      </div>
      <p class="issue-desc">${esc(issue.description || '（尚未填寫詳細描述）')}</p>
      ${evidenceHtml}
      <div class="issue-meta">
        ${issue.impact ? `<div><b>影響</b><p>${esc(issue.impact)}</p></div>` : ''}
        ${issue.cause ? `<div><b>可能原因</b><p>${esc(issue.cause)}</p></div>` : ''}
        ${issue.fix ? `<div><b>建議修復</b><p>${esc(issue.fix)}</p></div>` : ''}
      </div>
    </article>`;
}

function renderOptimizationCard(opt, auditDir) {
  const evidence = evidenceItems(opt, auditDir);
  const shotLabel = Array.isArray(opt.shotIndexes) && opt.shotIndexes.length
    ? '鏡 ' + opt.shotIndexes.join(' / ')
    : (opt.shotIndex !== undefined && opt.shotIndex !== null ? '鏡 ' + opt.shotIndex : '全片');
  const promptId = 'patch-' + String(opt.id || Math.random().toString(36).slice(2)).replace(/[^a-zA-Z0-9_-]/g, '');
  const evidenceHtml = evidence.images.length
    ? '<div class="evidence-grid">' + evidence.images.map(img => `
        <figure class="evidence-item">
          <button type="button" class="thumb-btn" data-lightbox="${esc(img.src)}" data-caption="${esc(img.caption)}">
            <img src="${esc(img.src)}" loading="lazy" alt="${esc(img.caption)}">
          </button>
          <figcaption>${esc(img.caption)}</figcaption>
        </figure>`).join('') + '</div>'
    : '';
  return `
    <article class="opt-card" data-perspective="${esc(opt.perspective || '')}" data-priority="${esc(opt.priority || 'P2')}" data-search="${esc([opt.id, opt.perspective, opt.title, opt.current, opt.issue, opt.optimization, opt.skillSource].join(' ').toLowerCase())}">
      <div class="issue-head">
        <div class="issue-title-row">
          <span class="prio prio-${esc(String(opt.priority || 'P2').toLowerCase())}">${esc(opt.priority || 'P2')}</span>
          <span class="issue-id">${esc(opt.id || 'OPT')}</span>
          <h3>${esc(opt.title || opt.perspective || '優化建議')}</h3>
        </div>
        <span class="chip chip-persp">${esc(opt.perspective || '多視角')}</span>
      </div>
      <div class="chip-row">
        <span class="chip chip-shot">${esc(shotLabel)}</span>
        ${opt.time ? `<span class="chip chip-time">${esc(opt.time)}</span>` : ''}
        ${opt.skillSource ? `<span class="chip">來源：${esc(opt.skillSource)}</span>` : ''}
      </div>
      <div class="opt-grid">
        ${opt.current ? `<div><b>目前畫面／做法</b><p>${esc(opt.current)}</p></div>` : ''}
        ${opt.issue ? `<div><b>此視角的不足</b><p>${esc(opt.issue)}</p></div>` : ''}
        ${opt.optimization ? `<div><b>可執行優化</b><p>${esc(opt.optimization)}</p></div>` : ''}
        ${opt.expectedGain ? `<div><b>預期改善</b><p>${esc(opt.expectedGain)}</p></div>` : ''}
      </div>
      ${opt.promptPatch ? `
        <div class="prompt-patch">
          <div class="patch-head"><b>提示詞／參數修改片段</b><button type="button" class="mini-btn" data-copy-target="#${esc(promptId)}">複製</button></div>
          <pre id="${esc(promptId)}">${esc(opt.promptPatch)}</pre>
        </div>` : ''}
      ${evidenceHtml}
    </article>`;
}

function renderMatrix(matrix) {
  const columns = matrix.columns || [];
  const rows = matrix.rows || [];
  const cellClass = text => {
    const value = String(text || '');
    if (!value.trim()) return '';
    if (/^(OK|通過|通过|正常)/i.test(value)) return 'cell-ok';
    if (/問題|ISSUE|FAIL|S[0-3]/i.test(value)) return 'cell-bad';
    if (/注意|WARN|需|部分/.test(value)) return 'cell-warn';
    if (/N\/A/i.test(value)) return 'cell-na';
    return '';
  };
  return `
    <div class="tablewrap">
      <table class="matrix-table">
        <thead><tr><th>鏡號</th>${columns.map(col => `<th>${esc(col)}</th>`).join('')}</tr></thead>
        <tbody>
          ${rows.map(row => `<tr><td class="matrix-shot">鏡 ${esc(row.shotIndex)}</td>${columns.map(col => {
            const text = row.cells?.[col] ?? '';
            return `<td class="${cellClass(text)}">${esc(text || '—')}</td>`;
          }).join('')}</tr>`).join('')}
        </tbody>
      </table>
    </div>`;
}

function renderRealPersonVfx(rpv, auditDir) {
  if (!rpv) {
    return '<div class="empty-box">尚未填寫真人／特效專項。請依 <code>references/realPersonVfxChecklist.md</code> 完成真人質感 10 項 20 分、表演 0–5 量表、特效／打鬥／衝擊幀 gates 後填入 <code>auditFindings.json</code> 的 <code>realPersonVfx</code>。</div>';
  }
  const realism = Number(rpv.realismScore);
  const perf = Number(rpv.performanceScore);
  const breakdown = rpv.realismBreakdown || {};
  const breakdownKeys = Object.keys(breakdown);
  const nonHuman = rpv.nonHumanRealism && typeof rpv.nonHumanRealism === 'object' ? rpv.nonHumanRealism : null;
  const alienScore = Number(nonHuman?.score);
  const alienBreakdown = nonHuman?.breakdown && typeof nonHuman.breakdown === 'object' ? nonHuman.breakdown : {};
  const alienKeys = Object.keys(alienBreakdown);
  const gateLabels = {
    semanticMatch: '特效語義正確性（現象對應）', causal: '特效因果鏈', lifecycle: '特效生命週期', impactReadability: '打鬥／衝擊可讀性',
    contactAndReceiver: '接觸與受體反應', lightingIntegration: '光源互動與環境照明', occlusion: '遮擋主體／商品／字幕',
  };
  const gateClass = status => {
    const text = String(status || '').toLowerCase();
    if (text === 'pass' || text === '通過') return 'sev-s3';
    if (text === 'warn' || text === '注意') return 'sev-s2';
    if (text === 'fail' || text === '不通過') return 'sev-s0';
    return 'sev-s3';
  };
  const gateText = status => {
    const text = String(status || 'pending');
    if (text === 'pass') return 'PASS';
    if (text === 'warn') return 'WARN';
    if (text === 'fail') return 'FAIL';
    return '未填';
  };
  const findings = Array.isArray(rpv.findings) ? rpv.findings : [];
  return `
    <div class="kpis" style="grid-template-columns:repeat(5,1fr)">
      <div class="kpi ${Number.isFinite(realism) && realism >= 16 ? 'kpi-ok' : ''}"><b>${Number.isFinite(realism) ? realism : '—'} / ${esc(rpv.realismMax || 20)}</b><span>真人質感評分（≥16 通過）</span></div>
      <div class="kpi ${Number.isFinite(alienScore) && alienScore >= 16 ? 'kpi-ok' : ''}"><b>${Number.isFinite(alienScore) ? alienScore : '—'} / ${esc(nonHuman?.max || 20)}</b><span>外星人真人感（≥16 通過）</span></div>
      <div class="kpi ${Number.isFinite(perf) && perf >= 4 ? 'kpi-ok' : ''}"><b>${Number.isFinite(perf) ? perf : '—'} / 5</b><span>表演量表（英雄鏡 4+）</span></div>
      <div class="kpi"><b>${esc(findings.length)}</b><span>真人／特效專項發現</span></div>
      <div class="kpi"><b>${esc(Object.values(rpv.vfxGate || {}).filter(value => value === 'fail').length)}</b><span>特效 Gate FAIL</span></div>
    </div>
    ${rpv.notes ? `<div class="card"><p style="margin:0;white-space:pre-wrap">${esc(rpv.notes)}</p></div>` : ''}
    <div class="card">
      <div class="cardhead"><h3>真人質感 10 項明細</h3><span class="badge">0–2 分／項</span></div>
      ${breakdownKeys.length ? `<div class="tablewrap"><table><thead><tr><th>項目</th><th>分數</th><th>判定</th></tr></thead><tbody>${breakdownKeys.map(key => {
        const value = breakdown[key];
        const num = Number(value);
        const cls = num >= 2 ? 'cell-ok' : num === 1 ? 'cell-warn' : num === 0 ? 'cell-bad' : '';
        return `<tr><td>${esc(key)}</td><td class="${cls}">${value === null || value === undefined ? '—' : esc(value)}</td><td>${num >= 2 ? '通過' : num === 1 ? '局部修復' : num === 0 ? '重做' : '未填'}</td></tr>`;
      }).join('')}</tbody></table></div>` : '<p class="muted">尚未填寫 breakdown。</p>'}
    </div>
    ${alienKeys.length ? `<div class="card">
      <div class="cardhead"><h3>外星人真人感 10 項明細</h3><span class="badge">0–2 分／項</span></div>
      <div class="tablewrap"><table><thead><tr><th>項目</th><th>分數</th><th>判定</th></tr></thead><tbody>${alienKeys.map(key => {
        const value = alienBreakdown[key];
        const num = Number(value);
        const cls = num >= 2 ? 'cell-ok' : num === 1 ? 'cell-warn' : num === 0 ? 'cell-bad' : '';
        return `<tr><td>${esc(key)}</td><td class="${cls}">${value === null || value === undefined ? '—' : esc(value)}</td><td>${num >= 2 ? '通過' : num === 1 ? '局部修復' : num === 0 ? '重做' : '未填'}</td></tr>`;
      }).join('')}</tbody></table></div>
      ${nonHuman?.notes ? `<p class="muted" style="white-space:pre-wrap">${esc(nonHuman.notes)}</p>` : ''}
    </div>` : ''}
    <div class="card">
      <div class="cardhead"><h3>特效／打鬥 Gates</h3></div>
      <div class="chip-row">${Object.entries(gateLabels).map(([key, label]) => `<span class="sev ${gateClass(rpv.vfxGate?.[key])}">${esc(label)}：${esc(gateText(rpv.vfxGate?.[key]))}</span>`).join('')}</div>
    </div>
    ${findings.length ? `<div class="tablewrap"><table><thead><tr><th>鏡號／時間</th><th>類別</th><th>嚴重度</th><th>描述</th><th>修復</th></tr></thead><tbody>${findings.map(item => `<tr><td>${esc(item.shotIndex ? '鏡 ' + item.shotIndex : '—')}<br>${esc(item.time || '')}</td><td>${esc(item.category || '')}</td><td><span class="sev ${severityClass(item.severity || 'S2')}">${esc(item.severity || 'S2')}</span></td><td>${esc(item.description || '')}</td><td>${esc(item.fix || '')}</td></tr>`).join('')}</tbody></table></div>` : ''}
  `;
}

function renderFaceCrashSection(faceCrashReview, faceScan) {
  const review = faceCrashReview && typeof faceCrashReview === 'object' ? faceCrashReview : null;
  const scan = faceScan && typeof faceScan === 'object' ? faceScan : {};
  const summary = scan.summary || {};
  const suspects = Array.isArray(scan.suspects) ? scan.suspects : [];
  const scanBlock = scan.status === 'completed'
    ? `<div class="kpis">
        <div class="kpi"><b>${esc(summary.framesWithFace ?? 0)}</b><span>有臉幀</span></div>
        <div class="kpi"><b>${esc(summary.framesWithoutFace ?? 0)}</b><span>無臉幀</span></div>
        <div class="kpi"><b>${esc(summary.maxFacesPerFrame ?? 0)}</b><span>最多同時人臉</span></div>
        <div class="kpi"><b>${esc(summary.trackCount ?? 0)}</b><span>人臉軌跡</span></div>
        <div class="kpi"><b>${esc(summary.noFaceRunCount ?? 0)}</b><span>無臉段</span></div>
        <div class="kpi"><b>${esc(summary.trackGapCount ?? 0)}</b><span>軌跡中斷</span></div>
        <div class="kpi"><b>${esc(summary.sizeJumpCount ?? 0)}</b><span>大小突變</span></div>
        <div class="kpi"><b>${esc(summary.positionJumpCount ?? 0)}</b><span>位置跳動</span></div>
        <div class="kpi"><b>${esc(summary.multiFaceFrameCount ?? 0)}</b><span>多臉幀</span></div>
      </div>
      ${suspects.length ? `<div class="tablewrap"><table><thead><tr><th>類型</th><th>位置</th><th>細節</th></tr></thead><tbody>${suspects.slice(0, 40).map(item => `<tr><td>${esc(item.type || '')}</td><td>第 ${esc(item.part ?? '—')} 段${item.localFrame ? ` F${esc(item.localFrame)}` : item.startFrame ? ` F${esc(item.startFrame)}–F${esc(item.endFrame)}` : ''}</td><td>${esc(JSON.stringify(Object.fromEntries(Object.entries(item).filter(([k]) => !['type', 'part', 'localFrame', 'startFrame', 'endFrame'].includes(k)))).slice(0, 160))}</td></tr>`).join('')}</tbody></table></div>` : '<p class="muted small">預掃描未發現無臉段、軌跡中斷、大小突變、位置跳動或多臉幀；仍須逐幀目視確認。</p>'}`
    : `<div class="empty-box">人臉崩潰預掃描未完成（${esc(scan.status || 'skipped')}${scan.error ? '：' + esc(scan.error) : ''}）。可啟動 Tela WebUI 後重跑 prepareAudit.py 取得預掃描。</div>`;
  const verdict = review?.verdict || '';
  const checked = Array.isArray(review?.checkedShots) ? review.checkedShots : [];
  const findings = Array.isArray(review?.findings) ? review.findings : [];
  const reviewBlock = review
    ? `${verdict ? `<p><span class="badge">人臉崩潰判定：${esc(verdict)}</span></p>` : ''}
      ${checked.length ? `<div class="tablewrap"><table><thead><tr><th>鏡</th><th>人臉數</th><th>身份一致</th><th>崩潰幀</th><th>備註</th></tr></thead><tbody>${checked.map(item => `<tr><td>鏡 ${esc(item.shotIndex ?? '—')}</td><td>${esc(item.faceCount ?? '—')}</td><td>${item.identityConsistent === false ? '否' : '是'}</td><td>${esc(Array.isArray(item.distortionFrames) ? item.distortionFrames.join('、') : (item.distortionFrames || '—'))}</td><td>${esc(item.notes || '')}</td></tr>`).join('')}</tbody></table></div>` : ''}
      ${findings.length ? `<div class="tablewrap"><table><thead><tr><th>鏡／時間</th><th>類型</th><th>描述</th><th>證據</th></tr></thead><tbody>${findings.map(item => `<tr><td>鏡 ${esc(item.shotIndex ?? '—')}<br>${esc(item.startTime || '')}–${esc(item.endTime || '')}</td><td>${esc(item.type || '')}</td><td>${esc(item.description || '')}</td><td>${esc(Array.isArray(item.evidence) ? item.evidence.join('、') : (item.evidence || ''))}</td></tr>`).join('')}</tbody></table></div>` : '<p class="muted small">人工複核未發現人臉崩潰。</p>'}
      ${review.notes ? `<p class="muted small">${esc(review.notes)}</p>` : ''}`
    : '<div class="empty-box">尚未填寫人臉崩潰專項（auditFindings.json 的 <code>faceCrashReview</code>）。請依 references/faceCrashChecklist.md 逐鏡查看人臉聯繫表與原圖，檢查五官融化、換臉、眼睛牙齒耳朵異常、臉部消失與比例突變。</div>';
  return `${scanBlock}${reviewBlock}`;
}

function renderDialogueReviewSection(dialogueReview, dialogueAnalysis) {
  const review = dialogueReview && typeof dialogueReview === 'object' ? dialogueReview : null;
  const analysis = dialogueAnalysis && typeof dialogueAnalysis === 'object' ? dialogueAnalysis : {};
  const duplicates = Array.isArray(analysis.duplicatePhrases) ? analysis.duplicatePhrases : [];
  const inLine = Array.isArray(analysis.inLineRepeats) ? analysis.inLineRepeats : [];
  const frequent = Array.isArray(analysis.frequentKeywords) ? analysis.frequentKeywords : [];
  const preScan = analysis.status === 'completed'
    ? `<p class="muted small">台詞句數：${esc(analysis.dialogueCount ?? 0)}；跨句重複短語 ${duplicates.length} 組；同句重複詞 ${inLine.length} 句。</p>
      ${duplicates.length ? `<div class="tablewrap"><table><thead><tr><th>重複短語</th><th>次數</th><th>出現句</th></tr></thead><tbody>${duplicates.slice(0, 15).map(item => `<tr><td>${esc(item.phrase)}</td><td>${esc(item.count)}</td><td>${esc((item.lines || []).map(x => `第${x.index}句（鏡${x.shotIndex ?? '—'}）：${x.text}`).join('；'))}</td></tr>`).join('')}</tbody></table></div>` : '<p class="muted small">預掃描未偵測到跨句重複短語。</p>'}
      ${inLine.length ? `<div class="tablewrap"><table><thead><tr><th>句</th><th>台詞</th><th>同句重複詞</th></tr></thead><tbody>${inLine.slice(0, 15).map(item => `<tr><td>第 ${esc(item.index)} 句（鏡 ${esc(item.shotIndex ?? '—')}）</td><td>${esc(item.text)}</td><td>${esc((item.words || []).join('、'))}</td></tr>`).join('')}</tbody></table></div>` : ''}
      ${frequent.length ? `<p class="muted small">高頻關鍵詞（≥3 句）：${esc(frequent.map(x => `${x.word}×${x.lines}`).join('、'))}</p>` : ''}`
    : '<p class="muted small">台詞合理性預掃描未完成。</p>';
  const verdict = review?.verdict || '';
  const issues = Array.isArray(review?.issues) ? review.issues : [];
  const reviewBlock = review
    ? `${verdict ? `<p><span class="badge">台詞合理性判定：${esc(verdict)}</span></p>` : ''}
      ${issues.length ? `<div class="tablewrap"><table><thead><tr><th>句／鏡</th><th>類型</th><th>台詞</th><th>問題</th><th>建議</th></tr></thead><tbody>${issues.map(item => `<tr><td>第 ${esc(item.lineIndex ?? '—')} 句<br>鏡 ${esc(item.shotIndex ?? '—')}</td><td>${esc(item.type || '')}</td><td>${esc(item.text || '')}</td><td>${esc(item.problem || '')}</td><td>${esc(item.suggestion || '')}</td></tr>`).join('')}</tbody></table></div>` : '<p class="muted small">人工複核未發現台詞合理性問題。</p>'}
      ${review.notes ? `<p class="muted small">${esc(review.notes)}</p>` : ''}`
    : '<div class="empty-box">尚未填寫台詞合理性專項（auditFindings.json 的 <code>dialogueReview</code>）。請檢查重複、矛盾、與畫面不符、資訊冗餘、語速與口語自然度。</div>';
  return `${preScan}${reviewBlock}`;
}

function renderAudioSection(audioAnalysis, audioReview) {
  const analysis = audioAnalysis || {};
  const review = audioReview || {};
  const loud = analysis.loudness || {};
  const waveInfo = analysis.wave || {};
  const silence = analysis.silence || {};
  const dialogue = analysis.dialogue || [];
  const soundscape = analysis.soundscape || {};
  const events = analysis.expectedSoundEvents || [];
  const flag = value => value === true ? '<span class="sev sev-s3">OK</span>' : value === false ? '<span class="sev sev-s0">問題</span>' : '<span class="sev sev-s3">未填</span>';
  const findings = Array.isArray(review.findings) ? review.findings : [];
  return `
    <div class="kpis" style="grid-template-columns:repeat(4,1fr)">
      <div class="kpi"><b>${loud.status === 'ok' ? Number(loud.integratedLufs).toFixed(2) : '—'}</b><span>Integrated LUFS（目標約 -14）</span></div>
      <div class="kpi"><b>${loud.status === 'ok' ? Number(loud.truePeakDbtp).toFixed(2) : '—'}</b><span>True Peak dBTP（≤ -1）</span></div>
      <div class="kpi"><b>${(silence.intervals || []).length}</b><span>靜音區間（≥0.35s）</span></div>
      <div class="kpi"><b>${waveInfo.status === 'ok' ? waveInfo.clippingSamples : '—'}</b><span>Clipping samples</span></div>
    </div>
    <div class="card">
      <div class="cardhead"><h3>音訊量測摘要</h3><span class="badge">${analysis.hasAudio ? '有音軌' : '無音軌'}</span></div>
      ${analysis.hasAudio ? `<p class="small">RMS ${esc(waveInfo.rmsDbfs ?? '—')} dBFS · Peak ${esc(waveInfo.peakDbfs ?? '—')} dBFS · LRA ${esc(loud.lra ?? '—')} · 聲道平衡 ${esc(waveInfo.channelBalanceDb ?? '—')} dB · 突然跳變 ${esc((waveInfo.abruptChanges || []).length)} 處</p>` : '<p class="muted">來源影片沒有音訊串流。</p>'}
      <div class="chip-row">
        <span class="chip">響度：${flag(review.loudnessOk)}</span>
        <span class="chip">對白同步：${flag(review.dialogueSynced)}</span>
        <span class="chip">動作音效同步：${flag(review.sfxSynced)}</span>
        <span class="chip">環境音一致：${flag(review.ambienceConsistent)}</span>
      </div>
      ${review.notes ? `<p class="small" style="white-space:pre-wrap">${esc(review.notes)}</p>` : ''}
    </div>
    ${dialogue.length ? `<div class="card"><div class="cardhead"><h3>對白腳本（${dialogue.length} 句）</h3><span class="badge">由提示詞抽取</span></div><ul class="small">${dialogue.map(item => `<li>鏡 ${esc(item.shotIndex ?? '?')}｜${item.shotStart !== null && item.shotStart !== undefined ? fmtTime(item.shotStart) + '–' + fmtTime(item.shotEnd) : '時間待對齊'}｜「${esc(item.line)}」</li>`).join('')}</ul></div>` : ''}
    ${soundscape.soundscape?.length ? `<div class="card"><div class="cardhead"><h3>overall_soundscape</h3></div><ul class="small">${soundscape.soundscape.map(item => `<li>${esc(item)}</li>`).join('')}</ul>${soundscape.music?.length ? `<p class="small"><b>non_diegetic_music：</b>${esc(soundscape.music.join(' / '))}</p>` : ''}</div>` : ''}
    ${events.length ? `<details class="prompt-detail"><summary>預期聲音事件（${events.length} 條關鍵詞線索）</summary><pre class="prompt">${esc(events.slice(0, 80).map(e => '鏡 ' + (e.shotIndex ?? '?') + ' | ' + e.kind + ' | ' + e.context).join('\\n'))}</pre></details>` : ''}
    ${findings.length ? `<div class="tablewrap"><table><thead><tr><th>鏡號／時間</th><th>層級</th><th>嚴重度</th><th>問題</th><th>修復</th></tr></thead><tbody>${findings.map(item => `<tr><td>${esc(item.shotIndex ? '鏡 ' + item.shotIndex : '—')}<br>${esc(item.time || '')}</td><td>${esc(item.layer || '')}</td><td><span class="sev ${severityClass(item.severity || 'S2')}">${esc(item.severity || 'S2')}</span></td><td>${esc(item.issue || '')}</td><td>${esc(item.fix || '')}</td></tr>`).join('')}</tbody></table></div>` : '<p class="muted small">尚未填寫音訊檢查發現；請依 references/audioChecklist.md 檢查後填入 auditFindings.json 的 audioReview。</p>'}
  `;
}

function renderAdTable(hits, auditDir) {
  if (!hits.length) return '<p class="muted">沒有命中記錄。</p>';
  return `
    <div class="tablewrap">
      <table class="ad-table">
        <thead><tr><th>等級</th><th>類型</th><th>來源</th><th>鏡號／時間</th><th>用語</th><th>上下文</th><th>建議</th></tr></thead>
        <tbody>
          ${hits.map(hit => {
            const shotTime = [hit.shotIndex ? '鏡 ' + hit.shotIndex : '', hit.time || ''].filter(Boolean).join(' · ') || '—';
            const levelClass = hit.level === 'high' ? 'sev-s0' : 'sev-s2';
            return `<tr>
              <td><span class="sev ${levelClass}">${esc(hit.level === 'high' ? '高風險' : '需複核')}</span></td>
              <td>${esc(hit.sourceType || '')}</td>
              <td>${esc(hit.source || '')}</td>
              <td>${esc(shotTime)}</td>
              <td><b>${esc(hit.term || '')}</b></td>
              <td>${esc(hit.context || '')}</td>
              <td>${esc(hit.suggestion || hit.reason || '')}</td>
            </tr>`;
          }).join('')}
        </tbody>
      </table>
    </div>`;
}

function renderShotSection(manifest, findings, auditDir) {
  const shots = manifest.shots || [];
  const issuesByShot = new Map();
  for (const issue of findings.issues) {
    const indexes = Array.isArray(issue.shotIndexes) && issue.shotIndexes.length ? issue.shotIndexes : (issue.shotIndex ? [issue.shotIndex] : []);
    for (const index of indexes) {
      if (!issuesByShot.has(Number(index))) issuesByShot.set(Number(index), []);
      issuesByShot.get(Number(index)).push(issue);
    }
  }
  const noteByShot = new Map((findings.shotNotes || []).map(note => [Number(note.shotIndex), note]));
  if (!shots.length) return '<p class="muted">沒有分鏡資料。</p>';
  return shots.map(shot => {
    const sheets = shot.sheets || [];
    const issues = issuesByShot.get(Number(shot.index)) || [];
    const note = noteByShot.get(Number(shot.index));
    const promptText = shotPrompt(shot);
    return `
      <details class="shot-card" open>
        <summary>
          <span class="shot-index">鏡 ${String(shot.index).padStart(2, '0')}</span>
          <span class="shot-time">${fmtTime(shot.startTime)} – ${fmtTime(shot.endTime)}</span>
          <span class="muted">${shot.frames} 幀 · ${sheets.length} 張聯繫表</span>
          ${issues.length ? `<span class="badge badge-bad">${issues.length} 個問題</span>` : '<span class="badge badge-ok">暫無問題</span>'}
        </summary>
        <div class="shot-body">
          ${note?.summary ? `<p class="shot-summary">${esc(note.summary)}</p>` : ''}
          ${note?.strengths?.length ? `<div class="shot-note"><b>優點</b><ul>${note.strengths.map(item => `<li>${esc(item)}</li>`).join('')}</ul></div>` : ''}
          ${promptText ? `<details class="prompt-detail"><summary>查看此鏡提示詞</summary><pre class="prompt">${esc(promptText)}</pre></details>` : ''}
          ${issues.length ? `<div class="shot-issues">${issues.map(issue => `<span class="mini-issue sev ${severityClass(issue.severity)}">${esc(issue.id || '')} · ${esc(issue.title || issue.category || '')}</span>`).join('')}</div>` : ''}
          <div class="sheet-grid">
            ${sheets.map(sheet => `
              <figure class="sheet-card">
                <button type="button" class="thumb-btn" data-lightbox="${esc(resolveImage(auditDir, sheet.file))}" data-caption="鏡 ${esc(shot.index)} 聯繫表 ${esc(sheet.sheetNumber)}（幀 ${esc(sheet.startLocalFrame)}–${esc(sheet.endLocalFrame)}）">
                  <img src="${esc(resolveImage(auditDir, sheet.file))}" loading="lazy" alt="鏡 ${esc(shot.index)} 聯繫表 ${esc(sheet.sheetNumber)}">
                </button>
                <figcaption>聯繫表 ${esc(sheet.sheetNumber)} · 幀 ${esc(sheet.startLocalFrame)}–${esc(sheet.endLocalFrame)}</figcaption>
              </figure>`).join('')}
          </div>
        </div>
      </details>`;
  }).join('');
}

function buildHtml(manifest, findings, auditDir, findingsPath) {
  const video = manifest.video || {};
  const shots = manifest.shots || [];
  const issues = findings.issues;
  const countBySeverity = { S0: 0, S1: 0, S2: 0, S3: 0 };
  for (const issue of issues) {
    if (countBySeverity[issue.severity] !== undefined) countBySeverity[issue.severity] += 1;
  }
  const adHigh = findings.adHits.filter(hit => hit.level === 'high').length;
  const adMedium = findings.adHits.filter(hit => hit.level !== 'high').length;
  const categories = [...new Set(issues.map(issue => issue.category).filter(Boolean))];
  const issueShots = [...new Set(issues.flatMap(issue => Array.isArray(issue.shotIndexes) ? issue.shotIndexes : (issue.shotIndex ? [issue.shotIndex] : [])))].sort((a, b) => a - b);
  const perspectives = [...new Set(findings.optimizations.map(opt => opt.perspective).filter(Boolean))];
  const sheetPct = findings.coverage.sheetsTotal ? Math.min(100, Math.round(findings.coverage.sheetsReviewed / findings.coverage.sheetsTotal * 100)) : 0;
  const framePct = findings.coverage.framesTotal ? Math.min(100, Math.round(findings.coverage.framesReviewed / findings.coverage.framesTotal * 100)) : 0;
  const optCount = findings.optimizations.length;
  const rawJson = JSON.stringify(findings.raw || {}).replace(/</g, '\\u003c');
  const reportTitle = (manifest.jobId ? 'T-007 任務 ' + manifest.jobId.slice(0, 8) : (video.path || '').split(/[\\/]/).pop() || '影片') + ' · T-008 逐幀審計';

  const html = `<!doctype html>
<html lang="zh-Hant">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(reportTitle)}</title>
<style>
:root{--paper:#eceded;--panel:#f5f6f5;--ink:#191d21;--seal:#8a3324;--line:#d7d9d5;--ok:#3d6b4f;--amber:#9a651b;--blue:#2f5d7c;--white:#fff;--muted:#5d625e}
*{box-sizing:border-box}
html{scroll-behavior:smooth}
body{margin:0;background:var(--paper);color:var(--ink);font:14px/1.7 "Microsoft YaHei","PingFang SC","Noto Sans CJK SC",sans-serif}
a{color:var(--seal)}
.wrap{max-width:1600px;margin:0 auto;padding:26px 30px 80px}
header.top{display:flex;justify-content:space-between;gap:20px;border-bottom:2px solid var(--seal);padding-bottom:16px}
.eyebrow{font-size:12px;letter-spacing:.12em;color:var(--seal);font-weight:700;text-transform:uppercase}
h1{margin:4px 0 0;font:600 30px/1.25 "Songti SC","SimSun",serif}
h2{font:600 22px/1.3 "Songti SC","SimSun",serif;margin:30px 0 12px;display:flex;align-items:center;gap:10px}
h3{margin:0;font-size:15px;line-height:1.45}
.sub{color:var(--muted);margin-top:6px;word-break:break-all}
.meta-line{display:flex;flex-wrap:wrap;gap:8px;margin-top:10px}
.meta-pill{background:var(--panel);border:1px solid var(--line);border-radius:999px;padding:3px 11px;font-size:12px;color:var(--muted)}
.verdict{display:inline-flex;align-items:center;gap:8px;border-radius:999px;padding:8px 16px;font-weight:700;font-size:15px;border:1px solid;white-space:nowrap;height:fit-content}
.verdict-fail{background:#f7e9e6;color:var(--seal);border-color:#d6a79f}
.verdict-cond{background:#fbf2e3;color:var(--amber);border-color:#dfc08e}
.verdict-pass{background:#e9f1eb;color:var(--ok);border-color:#a9c6b2}
.verdict-pending{background:#eef0f2;color:#5d6570;border-color:#c8cdd3}
nav.toc{position:sticky;top:0;z-index:20;background:rgba(236,237,237,.94);backdrop-filter:blur(8px);border-bottom:1px solid var(--line);margin:0 -30px 18px;padding:9px 30px;display:flex;gap:8px;flex-wrap:wrap}
nav.toc a{text-decoration:none;color:var(--ink);border:1px solid var(--line);background:var(--panel);border-radius:999px;padding:4px 12px;font-size:12px}
nav.toc a:hover{border-color:var(--seal);color:var(--seal)}
.kpis{display:grid;grid-template-columns:repeat(8,1fr);gap:10px;margin:18px 0}
.kpi{background:var(--panel);border:1px solid var(--line);border-radius:10px;padding:11px 12px}
.kpi b{display:block;font:600 23px/1.2 "Songti SC","SimSun",serif;color:var(--seal)}
.kpi span{font-size:11px;color:var(--muted)}
.kpi.kpi-s0 b{color:#7d1f13}.kpi.kpi-s1 b{color:var(--seal)}.kpi.kpi-s2 b{color:var(--amber)}.kpi.kpi-s3 b{color:#66707a}.kpi.kpi-ok b{color:var(--ok)}
.card{background:var(--panel);border:1px solid var(--line);border-radius:12px;padding:16px 18px;margin-bottom:16px}
.cardhead{display:flex;justify-content:space-between;gap:10px;align-items:center;margin-bottom:10px;flex-wrap:wrap}
.muted{color:var(--muted)}
.small{font-size:12px}
.overview-grid{display:grid;grid-template-columns:1.2fr .8fr;gap:14px}
.coverage-bar{height:8px;background:#dfe2de;border-radius:999px;overflow:hidden;margin:5px 0 12px}
.coverage-bar i{display:block;height:100%;background:var(--seal);border-radius:999px}
.coverage-bar.ok i{background:var(--ok)}
.badge{border:1px solid var(--line);border-radius:999px;padding:2px 10px;font-size:11px;background:#fff;white-space:nowrap}
.badge-bad{border-color:#d6a79f;background:#f7e9e6;color:var(--seal)}
.badge-ok{border-color:#a9c6b2;background:#e9f1eb;color:var(--ok)}
.toolbar{display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin-bottom:12px}
.toolbar input,.toolbar select{border:1px solid var(--line);background:#fff;border-radius:8px;padding:7px 10px;font:inherit;font-size:13px;color:var(--ink)}
.toolbar input{min-width:220px;flex:1}
.filter-chip{border:1px solid var(--line);background:#fff;border-radius:999px;padding:5px 12px;font-size:12px;cursor:pointer;color:var(--ink)}
.filter-chip.active{background:var(--seal);border-color:var(--seal);color:#fff}
.issue-card,.opt-card{background:#fff;border:1px solid var(--line);border-radius:12px;padding:14px 16px;margin-bottom:12px}
.issue-head{display:flex;justify-content:space-between;align-items:flex-start;gap:10px}
.issue-title-row{display:flex;flex-wrap:wrap;align-items:center;gap:8px;min-width:0}
.issue-id{font:600 12px/1 Consolas,monospace;color:var(--muted)}
.sev{display:inline-block;border-radius:6px;padding:2px 8px;font:700 11px/1.5 Consolas,monospace;border:1px solid;white-space:nowrap}
.sev-s0{background:#7d1f13;color:#fff;border-color:#7d1f13}
.sev-s1{background:#f7e9e6;color:var(--seal);border-color:#d6a79f}
.sev-s2{background:#fbf2e3;color:var(--amber);border-color:#dfc08e}
.sev-s3{background:#eef0f2;color:#5d6570;border-color:#c8cdd3}
.prio{display:inline-block;border-radius:6px;padding:2px 8px;font:700 11px/1.5 Consolas,monospace;border:1px solid;white-space:nowrap}
.prio-p0{background:var(--seal);color:#fff;border-color:var(--seal)}
.prio-p1{background:#fbf2e3;color:var(--amber);border-color:#dfc08e}
.prio-p2{background:#eef0f2;color:#5d6570;border-color:#c8cdd3}
.chip-row{display:flex;flex-wrap:wrap;gap:6px;margin:8px 0}
.chip{display:inline-block;border:1px solid var(--line);background:var(--panel);border-radius:999px;padding:2px 9px;font-size:11px;color:var(--muted)}
.chip-shot{color:var(--ink);font-weight:600}
.chip-time{font-family:Consolas,monospace;color:var(--seal)}
.chip-cat{border-color:#c9b8a8;color:#7a4d2d;background:#fbf7f2}
.chip-persp{border-color:#a9c6b2;color:var(--ok);background:#eef5ef;font-weight:600}
.issue-desc{margin:8px 0;white-space:pre-wrap}
.issue-meta,.opt-grid{display:grid;grid-template-columns:repeat(3,1fr);gap:10px;margin-top:10px}
.opt-grid{grid-template-columns:repeat(2,1fr)}
.issue-meta>div,.opt-grid>div{background:var(--panel);border:1px solid var(--line);border-radius:8px;padding:9px 11px}
.issue-meta b,.opt-grid b{display:block;font-size:11px;color:var(--seal);margin-bottom:3px}
.issue-meta p,.opt-grid p{margin:0;white-space:pre-wrap;font-size:13px}
.evidence-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:10px;margin-top:10px}
.evidence-item,.sheet-card{margin:0;background:var(--panel);border:1px solid var(--line);border-radius:8px;padding:6px;overflow:hidden}
.thumb-btn{display:block;width:100%;border:0;padding:0;background:#111;cursor:zoom-in;border-radius:5px;overflow:hidden}
.thumb-btn img{display:block;width:100%;height:auto}
figcaption{font-size:11px;color:var(--muted);padding:5px 2px 1px;word-break:break-word}
.prompt-patch{margin-top:10px;background:#fbfbfa;border:1px solid var(--line);border-radius:8px;overflow:hidden}
.patch-head{display:flex;justify-content:space-between;align-items:center;padding:7px 10px;border-bottom:1px solid var(--line);font-size:12px}
pre.prompt,.prompt-patch pre{margin:0;padding:11px 12px;white-space:pre-wrap;word-break:break-word;font:12px/1.7 Consolas,"Courier New",monospace;max-height:360px;overflow:auto}
.mini-btn{border:1px solid var(--seal);background:#fff;color:var(--seal);border-radius:6px;padding:3px 9px;font-size:11px;cursor:pointer;white-space:nowrap}
.mini-btn:hover{background:var(--seal);color:#fff}
.btn{border:1px solid var(--seal);background:var(--seal);color:#fff;border-radius:8px;padding:8px 14px;cursor:pointer;font-size:13px}
.btn:hover{filter:brightness(1.08)}
.btn-ghost{background:#fff;color:var(--seal)}
.tablewrap{overflow-x:auto;border:1px solid var(--line);border-radius:10px;background:#fff;margin-bottom:14px}
table{width:100%;border-collapse:collapse;background:#fff}
th,td{text-align:left;padding:8px 10px;border-bottom:1px solid var(--line);font-size:12px;vertical-align:top}
th{background:#e4e6e3;font-size:11px;position:sticky;top:0}
.matrix-table td{min-width:100px;white-space:normal;word-break:break-word}
.matrix-shot{font-weight:700;white-space:nowrap}
.cell-ok{color:var(--ok);background:#f1f7f2;font-weight:600}
.cell-warn{color:var(--amber);background:#fdf7ec;font-weight:600}
.cell-bad{color:var(--seal);background:#fbf0ee;font-weight:700}
.cell-na{color:#8a9097;background:#f6f7f6}
.shot-card{background:var(--panel);border:1px solid var(--line);border-radius:12px;margin-bottom:12px;overflow:hidden}
.shot-card>summary{cursor:pointer;list-style:none;display:flex;flex-wrap:wrap;align-items:center;gap:10px;padding:12px 15px;background:#e8eae7}
.shot-card>summary::-webkit-details-marker{display:none}
.shot-card>summary::before{content:"▸";color:var(--seal);transition:transform .15s}
.shot-card[open]>summary::before{transform:rotate(90deg)}
.shot-index{font:700 16px/1.2 "Songti SC","SimSun",serif;color:var(--seal)}
.shot-time{font-family:Consolas,monospace;font-size:12px}
.shot-body{padding:12px 15px 15px}
.shot-summary{background:#fff;border-left:3px solid var(--seal);padding:8px 11px;margin:0 0 10px;white-space:pre-wrap}
.shot-note{background:#fff;border:1px solid var(--line);border-radius:8px;padding:8px 12px;margin-bottom:10px;font-size:12px}
.shot-note ul{margin:4px 0 0;padding-left:18px}
.shot-issues{display:flex;flex-wrap:wrap;gap:6px;margin-bottom:10px}
.mini-issue{display:inline-block;border-radius:6px;padding:2px 8px;font-size:11px;border:1px solid}
.sheet-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(260px,1fr));gap:10px}
.prompt-detail{margin-bottom:10px;background:#fff;border:1px solid var(--line);border-radius:8px;padding:7px 10px}
.prompt-detail summary{cursor:pointer;font-size:12px;color:var(--seal);font-weight:600}
.ref-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(240px,1fr));gap:10px}
.empty-box{border:1px dashed #c8b6ac;background:#fbf7f2;color:#7a4d2d;border-radius:10px;padding:14px 16px;font-size:13px}
.legend{display:flex;gap:12px;flex-wrap:wrap;font-size:11px;color:var(--muted);margin-top:8px}
.legend span::before{content:"";display:inline-block;width:10px;height:10px;border-radius:3px;margin-right:4px;vertical-align:-1px}
.legend .l-ok::before{background:#cfe2d4}.legend .l-warn::before{background:#f0d6ad}.legend .l-bad::before{background:#e8bcb4}.legend .l-na::before{background:#dfe2de}
footer{margin-top:34px;border-top:1px solid var(--line);padding-top:12px;color:var(--muted);font-size:12px}
.lightbox{position:fixed;inset:0;background:rgba(10,12,14,.9);z-index:100;display:none;align-items:center;justify-content:center;padding:24px}
.lightbox.open{display:flex}
.lightbox img{max-width:94vw;max-height:84vh;object-fit:contain;background:#000;border-radius:6px}
.lightbox-bar{position:absolute;bottom:16px;left:0;right:0;display:flex;justify-content:center;align-items:center;gap:12px;color:#fff;font-size:12px;padding:0 16px;text-align:center}
.lightbox-close{position:absolute;top:14px;right:18px;border:1px solid #fff;background:rgba(0,0,0,.4);color:#fff;border-radius:999px;width:34px;height:34px;cursor:pointer;font-size:18px}
@media(max-width:1100px){.kpis{grid-template-columns:repeat(4,1fr)}.overview-grid{grid-template-columns:1fr}.issue-meta{grid-template-columns:1fr}}
@media(max-width:700px){.wrap{padding:18px 14px 60px}nav.toc{margin:0 -14px 14px;padding:8px 14px}h1{font-size:24px}header.top{flex-direction:column}.kpis{grid-template-columns:repeat(2,1fr)}.opt-grid{grid-template-columns:1fr}.toolbar input{min-width:100%}.sheet-grid{grid-template-columns:1fr}}
@media print{nav.toc,.toolbar,.mini-btn,.btn{display:none}body{background:#fff}.card,.issue-card,.opt-card,.shot-card{break-inside:avoid}details{open:true}}
</style>
</head>
<body>
<div class="wrap">
  <header class="top">
    <div>
      <div class="eyebrow">T-008 · TELA VIDEO AUDIT</div>
      <h1>廣告影片逐幀審計報告</h1>
      <div class="sub">${esc(video.path || '')}${manifest.jobId ? ' · 任務 ' + esc(manifest.jobId) : ''}</div>
      <div class="meta-line">
        <span class="meta-pill">${esc(video.width || '?')}×${esc(video.height || '?')}</span>
        <span class="meta-pill">${Number(video.fps || 0).toFixed(2)} fps</span>
        <span class="meta-pill">${esc(video.frames || manifest.frameCount || 0)} 幀</span>
        <span class="meta-pill">${fmtTime(video.duration || 0)}</span>
        <span class="meta-pill">${shots.length} 個分鏡</span>
        <span class="meta-pill">${manifest.sheetCount || 0} 張聯繫表</span>
        <span class="meta-pill">${esc(manifest.createdAt || '')}</span>
      </div>
    </div>
    <div>
      <div class="verdict ${verdictClass(findings.verdict)}">${esc(findings.verdict)}</div>
      <div style="margin-top:10px;display:flex;gap:8px;flex-wrap:wrap;justify-content:flex-end">
        <button type="button" class="btn btn-ghost" id="printBtn">列印 / 存 PDF</button>
        <button type="button" class="btn" id="downloadBtn">下載 JSON</button>
      </div>
    </div>
  </header>

  <nav class="toc">
    <a href="#overview">總覽</a>
    <a href="#issues">問題清單 (${issues.length})</a>
    <a href="#optimizations">多視角優化 (${optCount})</a>
    <a href="#matrix">跨鏡矩陣</a>
    <a href="#realPersonVfx">真人／特效</a>
    <a href="#faceCrash">人臉崩潰</a>
    <a href="#dialogueReview">台詞合理性</a>
    <a href="#audio">音效／對白</a>
    <a href="#compliance">廣告合規 (${findings.adHits.length})</a>
    <a href="#shots">逐鏡證據</a>
    <a href="#references">參考與限制</a>
  </nav>

  <section id="overview">
    <div class="kpis">
      <div class="kpi"><b>${issues.length}</b><span>問題總數</span></div>
      <div class="kpi kpi-s0"><b>${countBySeverity.S0}</b><span>S0 致命</span></div>
      <div class="kpi kpi-s1"><b>${countBySeverity.S1}</b><span>S1 嚴重</span></div>
      <div class="kpi kpi-s2"><b>${countBySeverity.S2}</b><span>S2 中等</span></div>
      <div class="kpi kpi-s3"><b>${countBySeverity.S3}</b><span>S3 輕微</span></div>
      <div class="kpi"><b>${adHigh}</b><span>廣告高風險</span></div>
      <div class="kpi kpi-ok"><b>${sheetPct}%</b><span>聯繫表覆蓋</span></div>
      <div class="kpi"><b>${optCount}</b><span>多視角優化</span></div>
    </div>
    <div class="overview-grid">
      <div class="card">
        <div class="cardhead"><h3>審計摘要</h3><span class="badge">${esc(manifest.skill || 'T-telaPipeline（T-008）')}</span></div>
        <p style="white-space:pre-wrap;margin:0 0 8px">${esc(findings.summary || '尚未填寫摘要；請在 auditFindings.json 的 summary 欄位補充。')}</p>
        ${findings.coverage.notes ? `<p class="muted small">${esc(findings.coverage.notes)}</p>` : ''}
      </div>
      <div class="card">
        <div class="cardhead"><h3>覆蓋率與檢查狀態</h3><span class="badge">${findings.coverage.audioChecked ? '音訊已查' : '音訊未核對'}</span></div>
        <div class="small">聯繫表：${findings.coverage.sheetsReviewed} / ${findings.coverage.sheetsTotal}（${sheetPct}%）</div>
        <div class="coverage-bar ${sheetPct === 100 ? 'ok' : ''}"><i style="width:${sheetPct}%"></i></div>
        <div class="small">逐幀覆蓋：${findings.coverage.framesReviewed} / ${findings.coverage.framesTotal}（${framePct}%）</div>
        <div class="coverage-bar ${framePct === 100 ? 'ok' : ''}"><i style="width:${framePct}%"></i></div>
        <div class="chip-row">
          <span class="chip ${findings.coverage.audioChecked ? 'chip-persp' : ''}">音訊：${findings.coverage.audioChecked ? '已核對' : '未核對'}</span>
          <span class="chip ${findings.coverage.ocrChecked ? 'chip-persp' : ''}">OCR：${findings.coverage.ocrChecked ? '已執行' : '未執行'}</span>
          <span class="chip ${findings.coverage.asrChecked ? 'chip-persp' : ''}">ASR：${findings.coverage.asrChecked ? '已執行' : '未執行'}</span>
          <span class="chip">回看原圖：${findings.coverage.fullResFramesReviewed.length} 張</span>
        </div>
      </div>
    </div>
  </section>

  <section id="issues">
    <h2>問題清單 <span class="badge">${issues.length}</span></h2>
    ${issues.length ? `
    <div class="toolbar">
      <button type="button" class="filter-chip active" data-sev="all">全部</button>
      <button type="button" class="filter-chip" data-sev="S0">S0 (${countBySeverity.S0})</button>
      <button type="button" class="filter-chip" data-sev="S1">S1 (${countBySeverity.S1})</button>
      <button type="button" class="filter-chip" data-sev="S2">S2 (${countBySeverity.S2})</button>
      <button type="button" class="filter-chip" data-sev="S3">S3 (${countBySeverity.S3})</button>
      <select id="issueCategory"><option value="all">全部分類</option>${categories.map(cat => `<option value="${esc(cat)}">${esc(cat)}</option>`).join('')}</select>
      <select id="issueShot"><option value="all">全部鏡頭</option>${issueShots.map(shot => `<option value="${esc(shot)}">鏡 ${esc(shot)}</option>`).join('')}</select>
      <input id="issueSearch" type="search" placeholder="搜尋問題、描述、修復建議…">
      <span class="muted small" id="issueVisibleCount"></span>
    </div>
    <div id="issueList">
      ${issues.map(issue => renderIssueCard(issue, auditDir)).join('')}
    </div>` : '<div class="empty-box">目前沒有問題記錄。若已完成逐幀審計，請在 auditFindings.json 的 issues 陣列填入問題；若確實無問題，請在摘要說明並將覆蓋率填為完整。</div>'}
  </section>

  <section id="optimizations">
    <h2>多視角導演／技能優化建議 <span class="badge">${optCount}</span></h2>
    <p class="muted small">以下角度蒸餾自專案 <code>skills/</code> 的不同導演、攝影、剪輯、表演、美術、特效、聲音、TVC 與模型提示詞方法論；每條優化都應指向具體鏡頭／時間並提供可執行修改。</p>
    ${optCount ? `
    <div class="toolbar">
      <button type="button" class="filter-chip active" data-persp="all">全部視角</button>
      ${perspectives.map(persp => `<button type="button" class="filter-chip" data-persp="${esc(persp)}">${esc(persp)}</button>`).join('')}
      <select id="optPriority"><option value="all">全部優先級</option><option value="P0">P0</option><option value="P1">P1</option><option value="P2">P2</option></select>
      <input id="optSearch" type="search" placeholder="搜尋視角、問題、優化建議…">
    </div>
    <div id="optList">
      ${findings.optimizations.map(opt => renderOptimizationCard(opt, auditDir)).join('')}
    </div>` : '<div class="empty-box">尚未填入多視角優化。請依 T-008 的 <code>references/multiAngleReview.md</code> 逐角度檢查，並在 auditFindings.json 的 <code>multiAngleOptimizations</code> 填入具體建議（至少覆蓋 8 個視角，無問題的視角可標 P2 可選提升）。</div>'}
  </section>

  <section id="matrix">
    <h2>跨鏡一致性矩陣</h2>
    ${renderMatrix(findings.matrix)}
    <div class="legend"><span class="l-ok">OK</span><span class="l-warn">注意</span><span class="l-bad">問題／ISSUE</span><span class="l-na">N/A</span></div>
  </section>

  <section id="realPersonVfx">
    <h2>真人質感、表演與特效專項</h2>
    ${renderRealPersonVfx(findings.realPersonVfx, auditDir)}
  </section>

  <section id="audio">
    <h2>音效、環境音與對白檢查</h2>
    ${renderAudioSection(manifest.audioAnalysis, findings.audioReview)}
  </section>

  <section id="faceCrash">
    <h2>人臉崩潰專項</h2>
    ${renderFaceCrashSection(findings.faceCrashReview, findings.faceScan)}
  </section>

  <section id="dialogueReview">
    <h2>台詞合理性專項</h2>
    ${renderDialogueReviewSection(findings.dialogueReview, findings.dialogueAnalysis)}
  </section>

  <section id="compliance">
    <h2>廣告法用語與合規檢查 <span class="badge">${findings.adHits.length}</span></h2>
    <div class="kpis" style="grid-template-columns:repeat(4,1fr)">
      <div class="kpi"><b>${adHigh}</b><span>高風險命中</span></div>
      <div class="kpi"><b>${adMedium}</b><span>需複核／中風險</span></div>
      <div class="kpi"><b>${findings.adHits.filter(hit => hit.sourceType === '畫面文字／字幕').length}</b><span>畫面文字／字幕</span></div>
      <div class="kpi"><b>${findings.adHits.filter(hit => hit.sourceType === '語音／ASR').length}</b><span>語音／ASR</span></div>
    </div>
    ${!findings.coverage.ocrChecked ? '<div class="empty-box" style="margin-bottom:12px">OCR 未執行：畫面文字／字幕／包裝／Logo 需由逐幀目視結果補入 <code>adCompliance.videoTextHits</code>，或安裝 RapidOCR 後以 <code>--ocr</code> 重跑。</div>' : ''}
    ${!findings.coverage.asrChecked ? '<div class="empty-box" style="margin-bottom:12px">ASR／音訊未核對：語音中的廣告用語需人工回聽或用 <code>--asr</code> 轉寫後補入 <code>adCompliance.audioHits</code>。</div>' : ''}
    ${renderAdTable(findings.adHits, auditDir)}
  </section>

  <section id="shots">
    <h2>逐鏡時間軸與聯繫表證據</h2>
    <p class="muted small">點擊任何聯繫表或證據圖可放大查看；每張聯繫表的每一格都應在審計時逐幀查看。</p>
    ${renderShotSection(manifest, findings, auditDir)}
  </section>

  <section id="references">
    <h2>參考素材、提示詞與限制</h2>
    <div class="card">
      <div class="cardhead"><h3>參考素材</h3></div>
      ${(manifest.references || []).map(group => {
        const sheet = group.referenceSheet ? resolveImage(auditDir, group.referenceSheet) : '';
        return `${sheet ? `<figure class="evidence-item" style="max-width:720px"><button type="button" class="thumb-btn" data-lightbox="${esc(sheet)}" data-caption="參考素材對照表"><img src="${esc(sheet)}" loading="lazy" alt="參考素材對照表"></button><figcaption>參考素材對照表</figcaption></figure>` : ''}
        ${(group.images || []).length ? `<ul class="small">${group.images.map(item => `<li>${esc(item.kind)}：<code>${esc(item.path)}</code></li>`).join('')}</ul>` : ''}`;
      }).join('') || '<p class="muted">無參考素材。</p>'}
    </div>
    <div class="card">
      <div class="cardhead"><h3>審計限制與未完成項目</h3></div>
      ${findings.limitations.length ? `<ul>${findings.limitations.map(item => `<li>${esc(item)}</li>`).join('')}</ul>` : '<p class="muted">無。</p>'}
      ${manifest.warnings?.length ? `<p class="muted small">準備階段警告：</p><ul class="small">${manifest.warnings.map(item => `<li>${esc(item)}</li>`).join('')}</ul>` : ''}
    </div>
    <div class="card">
      <div class="cardhead"><h3>機器預掃描摘要</h3><span class="badge">僅輔助線索</span></div>
      <p class="small">黑幀 ${esc(manifest.machineFlags?.blackCount ?? 0)} · 白閃 ${esc(manifest.machineFlags?.whiteCount ?? 0)} · 動態跳變 ${esc(manifest.machineFlags?.motionSpikeCount ?? 0)} · 連續靜止段 ${esc(manifest.machineFlags?.freezeRunCount ?? 0)}</p>
      <details class="prompt-detail"><summary>查看逐幀索引與旗標（frameIndex.json / machineFlags.json）</summary><pre class="prompt">${esc(JSON.stringify({ machineFlags: manifest.machineFlags, frameCount: manifest.frameCount }, null, 2))}</pre></details>
    </div>
  </section>

  <footer>
    T-telaPipeline（T-008） · 逐幀審計報告 · 產生時間 ${esc(manifest.createdAt || '')} · 證據來源：${esc(auditDir)}<br>
    提醒：逐幀匯出與機器預掃描不等於語意審計；本報告結論須以實際查看全部聯繫表與回看原圖為依據。
  </footer>
</div>

<div class="lightbox" id="lightbox">
  <button type="button" class="lightbox-close" id="lightboxClose">×</button>
  <img id="lightboxImg" alt="">
  <div class="lightbox-bar"><span id="lightboxCaption"></span></div>
</div>
<script type="application/json" id="findings-data">${rawJson}</script>
<script>
(function(){
  var sevFilter = 'all';
  var perspFilter = 'all';
  function applyIssueFilters(){
    var cat = document.getElementById('issueCategory') ? document.getElementById('issueCategory').value : 'all';
    var shot = document.getElementById('issueShot') ? document.getElementById('issueShot').value : 'all';
    var q = document.getElementById('issueSearch') ? document.getElementById('issueSearch').value.trim().toLowerCase() : '';
    var cards = document.querySelectorAll('#issueList .issue-card');
    var visible = 0;
    cards.forEach(function(card){
      var ok = true;
      if (sevFilter !== 'all' && card.getAttribute('data-severity') !== sevFilter) ok = false;
      if (cat !== 'all' && card.getAttribute('data-category') !== cat) ok = false;
      if (shot !== 'all' && card.getAttribute('data-shot') !== shot) ok = false;
      if (q && card.getAttribute('data-search').indexOf(q) === -1) ok = false;
      card.style.display = ok ? '' : 'none';
      if (ok) visible += 1;
    });
    var counter = document.getElementById('issueVisibleCount');
    if (counter) counter.textContent = '顯示 ' + visible + ' / ' + cards.length;
  }
  document.querySelectorAll('[data-sev]').forEach(function(btn){
    btn.addEventListener('click', function(){
      sevFilter = btn.getAttribute('data-sev');
      document.querySelectorAll('[data-sev]').forEach(function(other){ other.classList.toggle('active', other === btn); });
      applyIssueFilters();
    });
  });
  ['issueCategory','issueShot','issueSearch'].forEach(function(id){
    var el = document.getElementById(id);
    if (el) el.addEventListener('input', applyIssueFilters);
    if (el) el.addEventListener('change', applyIssueFilters);
  });
  applyIssueFilters();

  function applyOptFilters(){
    var priority = document.getElementById('optPriority') ? document.getElementById('optPriority').value : 'all';
    var q = document.getElementById('optSearch') ? document.getElementById('optSearch').value.trim().toLowerCase() : '';
    document.querySelectorAll('#optList .opt-card').forEach(function(card){
      var ok = true;
      if (perspFilter !== 'all' && card.getAttribute('data-perspective') !== perspFilter) ok = false;
      if (priority !== 'all' && card.getAttribute('data-priority') !== priority) ok = false;
      if (q && card.getAttribute('data-search').indexOf(q) === -1) ok = false;
      card.style.display = ok ? '' : 'none';
    });
  }
  document.querySelectorAll('[data-persp]').forEach(function(btn){
    btn.addEventListener('click', function(){
      perspFilter = btn.getAttribute('data-persp');
      document.querySelectorAll('[data-persp]').forEach(function(other){ other.classList.toggle('active', other === btn); });
      applyOptFilters();
    });
  });
  ['optPriority','optSearch'].forEach(function(id){
    var el = document.getElementById(id);
    if (el) el.addEventListener('input', applyOptFilters);
    if (el) el.addEventListener('change', applyOptFilters);
  });

  document.querySelectorAll('[data-copy-target]').forEach(function(btn){
    btn.addEventListener('click', function(){
      var target = document.querySelector(btn.getAttribute('data-copy-target'));
      if (!target) return;
      copyText(target.textContent || '');
      var old = btn.textContent; btn.textContent = '已複製'; setTimeout(function(){ btn.textContent = old; }, 1200);
    });
  });
  document.querySelectorAll('[data-copy-text]').forEach(function(btn){
    btn.addEventListener('click', function(){
      copyText(btn.getAttribute('data-copy-text') || '');
      var old = btn.textContent; btn.textContent = '已複製'; setTimeout(function(){ btn.textContent = old; }, 1200);
    });
  });
  function copyText(text){
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text).catch(function(){});
    else { var ta = document.createElement('textarea'); ta.value = text; document.body.appendChild(ta); ta.select(); try{document.execCommand('copy');}catch(e){} document.body.removeChild(ta); }
  }

  var lightbox = document.getElementById('lightbox');
  var lightboxImg = document.getElementById('lightboxImg');
  var lightboxCaption = document.getElementById('lightboxCaption');
  document.querySelectorAll('[data-lightbox]').forEach(function(btn){
    btn.addEventListener('click', function(){
      lightboxImg.src = btn.getAttribute('data-lightbox');
      lightboxCaption.textContent = btn.getAttribute('data-caption') || '';
      lightbox.classList.add('open');
    });
  });
  function closeLightbox(){ lightbox.classList.remove('open'); lightboxImg.src = ''; }
  document.getElementById('lightboxClose').addEventListener('click', closeLightbox);
  lightbox.addEventListener('click', function(event){ if (event.target === lightbox) closeLightbox(); });
  document.addEventListener('keydown', function(event){ if (event.key === 'Escape') closeLightbox(); });

  var printBtn = document.getElementById('printBtn');
  if (printBtn) printBtn.addEventListener('click', function(){ window.print(); });
  var downloadBtn = document.getElementById('downloadBtn');
  if (downloadBtn) downloadBtn.addEventListener('click', function(){
    var data = document.getElementById('findings-data').textContent || '{}';
    var blob = new Blob([data], {type:'application/json'});
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'auditFindings.json';
    document.body.appendChild(a); a.click(); document.body.removeChild(a);
    setTimeout(function(){ URL.revokeObjectURL(a.href); }, 1000);
  });
})();
</script>
</body>
</html>`;
  return html;
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help) {
    console.log(helpText);
    return;
  }
  if (!args.auditDir) throw new Error('缺少 --auditDir；用法：node renderAuditReport.mjs --auditDir "<審計目錄>"');
  const auditDir = resolve(args.auditDir);
  const manifestPath = join(auditDir, 'auditManifest.json');
  const manifest = readJson(manifestPath);
  if (!manifest) throw new Error('找不到 auditManifest.json：' + manifestPath + '（請先執行 prepareAudit.py）');
  const findingsPath = args.findings ? resolve(args.findings) : join(auditDir, 'auditFindings.json');
  const findingsRaw = readJson(findingsPath, undefined);
  const compliance = readJson(join(auditDir, 'complianceHits.json'), manifest.adCompliance);
  if (manifest.adCompliance && compliance && compliance.hits && !manifest.adCompliance.hits) manifest.adCompliance = compliance;
  const findings = normalizeFindings(manifest, findingsRaw, compliance);
  const outputPath = args.output ? resolve(args.output) : join(auditDir, 'auditReport.html');
  const html = buildHtml(manifest, findings, auditDir, findingsPath);
  writeFileSync(outputPath, html, 'utf8');
  console.log('[T-008] HTML 報告：' + outputPath);
  if (!findingsRaw) {
    console.warn('[warn] 找不到 auditFindings.json，報告只顯示證據與廣告掃描；請填入審計發現後重新產生。');
  }
}

try {
  main();
} catch (error) {
  console.error('[error] ' + (error instanceof Error ? error.message : String(error)));
  process.exitCode = 1;
}
