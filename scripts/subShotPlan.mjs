// T-008 單鏡局部重抽計畫（逐鏡 A1… 模式為主，舊 15 秒段 Vxx 模式保留 fallback）
// 逐鏡模式：問題時間戳（例：11,36 秒，按 TELA 對齊母版時間軸）或 --codes A5,A9 映射到鏡代號，
// 並自動精準抽「上一鏡尾幀（frame N-1）」→ <code>_firstFrame.png、「下一鏡首幀（frame 0）」→ <code>_lastFrame.png，
// 產出 T-008/localRegen/subShotPlan.json、可編輯提示詞副本 prompts/<code>.txt、以及每鏡獨立排隊重抽指令（每鏡 1 個任務）。
// 用法：
//   node T-telaPipeline/scripts/subShotPlan.mjs --branchDir "<分支目錄>" --at "11,36" [--stage first] [--outDir ...]
//   node T-telaPipeline/scripts/subShotPlan.mjs --branchDir "<分支目錄>" --codes A5,A9 [--stage first|second|upscale]
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  STAGES, STAGE_SUFFIX, STAGE_LABEL, STAGES as _STAGES, loadQueueState, probeFrameCount, extractFirstFrame, extractLastFrame,
} from './shotPlanLib.mjs';

function parseArgs(argv) {
  const out = {};
  const args = [...argv];
  while (args.length) {
    const arg = args.shift();
    if (!arg.startsWith('--')) continue;
    let key = arg.slice(2);
    let value;
    const eq = key.indexOf('=');
    if (eq >= 0) { value = key.slice(eq + 1); key = key.slice(0, eq); }
    else if (args.length && !args[0].startsWith('--')) value = args.shift();
    else value = true;
    out[key] = value;
  }
  return out;
}

function findFile(dir, prefix, exclude = 'Report') {
  if (!existsSync(dir)) return undefined;
  const files = readdirSync(dir).filter((name) => name.startsWith(prefix) && name.endsWith('.json') && !name.includes(exclude)).sort();
  return files.length ? join(dir, files[0]) : undefined;
}

// 舊模式相容：對齊 17k+5 幀
function alignedFramesFor(seconds) {
  const raw = Math.max(1, Math.round(seconds * 24));
  const k = Math.max(0, Math.round((raw - 5) / 17));
  const frames = Math.max(5, 17 * k + 5);
  return { frames, seconds: Number((frames / 24).toFixed(3)) };
}

function extractShotPrompt(segmentText, shotOrder) {
  const lines = segmentText.split(/\r?\n/);
  const detailIdx = lines.findIndex((line) => line.trim() === 'detailed_description:');
  const soundIdx = lines.findIndex((line) => line.trim() === 'overall_soundscape:');
  const shotPattern = new RegExp(`^\\[Shot\\s+${shotOrder}\\]`);
  let shotIdx = -1;
  for (let i = detailIdx + 1; i < lines.length; i += 1) {
    if (shotPattern.test(lines[i].trim())) { shotIdx = i; break; }
  }
  if (detailIdx < 0 || shotIdx < 0) return undefined;
  const head = lines.slice(0, detailIdx);
  let shotEnd = lines.length;
  for (let i = shotIdx + 1; i < lines.length; i += 1) {
    const t = lines[i].trim();
    if (t.startsWith('[Shot ') || t.startsWith('overall_soundscape:')) { shotEnd = i; break; }
  }
  const shotLines = lines.slice(shotIdx, shotEnd);
  const soundLines = soundIdx >= 0 ? lines.slice(soundIdx) : [];
  return `${[...head, 'detailed_description:', ...shotLines, ...soundLines].join('\n').trim()}\n`;
}

function runLegacy(args, branchDir, outDir, promptsOutDir) {
  const atList = String(args.at ?? '').split(',').map((s) => s.trim()).filter(Boolean).map(Number).filter((n) => Number.isFinite(n) && n >= 0);
  if (!atList.length) throw new Error('缺少 --at（問題時間戳秒數，例：--at "11,36"）或 --codes A5,A9');
  const storyboardFile = findFile(join(branchDir, 'T-003'), 'storyboard');
  const promptsFile = findFile(join(branchDir, 'T-005'), 'videoPrompts');
  if (!storyboardFile) throw new Error(`找不到 T-003 storyboard*.json：${join(branchDir, 'T-003')}`);
  if (!promptsFile) throw new Error(`找不到 T-005 videoPrompts*.json：${join(branchDir, 'T-005')}`);
  const storyboard = JSON.parse(readFileSync(storyboardFile, 'utf8'));
  const videoPrompts = JSON.parse(readFileSync(promptsFile, 'utf8'));
  const shots = storyboard.shots || [];
  const segments = videoPrompts.segments || [];
  const telaPromptsDir = join(branchDir, 'T-006', 'telaAssets', 'prompts');
  const npFile = ['np.txt', 'NP.txt'].map((n) => join(telaPromptsDir, n)).find((f) => existsSync(f));
  const items = [];
  for (const atSec of atList) {
    let segIndex = segments.findIndex((seg) => atSec >= seg.startSec && atSec < seg.endSec);
    if (segIndex < 0) segIndex = segments.length - 1;
    const seg = segments[segIndex];
    const letter = 'abcdefghij'[segIndex];
    const promptPath = [join(telaPromptsDir, `${letter}.txt`), join(telaPromptsDir, `${letter.toUpperCase()}.txt`)].find((f) => existsSync(f));
    if (!promptPath) throw new Error(`找不到 T-006 段提示詞檔：${letter}.txt（${telaPromptsDir}）`);
    let shot = shots.find((s) => atSec >= s.startSec && atSec < s.endSec);
    if (!shot) shot = shots.reduce((best, s) => (Math.abs((s.startSec + s.endSec) / 2 - atSec) < Math.abs((best.startSec + best.endSec) / 2 - atSec) ? s : best), shots[0]);
    let shotOrder = (seg.shotIds || []).indexOf(shot.id) + 1;
    if (!shotOrder) {
      const num = Number(String(shot.id).replace(/\D/g, ''));
      shotOrder = Number.isFinite(num) && num > 0 ? num : 1;
    }
    const rangeStart = Math.max(shot.startSec, seg.startSec);
    const rangeEnd = Math.min(shot.endSec, seg.endSec);
    const durationSec = Math.max(0.2, rangeEnd - rangeStart);
    const aligned = alignedFramesFor(durationSec);
    const segmentText = readFileSync(promptPath, 'utf8');
    const shotPrompt = extractShotPrompt(segmentText, shotOrder);
    if (!shotPrompt) throw new Error(`無法從 ${promptPath} 抽出 [Shot ${shotOrder}]（${shot.id}）`);
    const shotPromptFile = join(promptsOutDir, `${shot.id}.txt`);
    writeFileSync(shotPromptFile, shotPrompt, 'utf8');
    items.push({
      atSec, mode: 'legacy', segmentLetter: letter.toUpperCase(), segmentId: seg.id, shotId: shot.id, shotOrder,
      startSec: Number(rangeStart.toFixed(3)), endSec: Number(rangeEnd.toFixed(3)), durationSec: Number(durationSec.toFixed(3)),
      alignedFrames: aligned.frames, alignedSec: aligned.seconds, promptFile: shotPromptFile, negativePromptFile: npFile || null,
      refsDir: join(branchDir, 'T-006', 'telaAssets', 'refs'), segmentPromptFile: promptPath,
    });
  }
  items.sort((a, b) => a.startSec - b.startSec);
  const plan = { generatedAt: new Date().toISOString(), mode: 'legacy', branchDir, fps: 24, storyboardFile, videoPromptsFile: promptsFile, items };
  const planFile = join(outDir, 'subShotPlan.json');
  writeFileSync(planFile, `${JSON.stringify(plan, null, 2)}\n`, 'utf8');
  console.log(`[plan] ${planFile}`);
  for (const item of items) console.log(`[plan] ${item.atSec}s → ${item.segmentLetter} 段 [Shot ${item.shotOrder}] ${item.shotId}（${item.startSec}–${item.endSec}s，${item.alignedFrames} 幀／${item.alignedSec}s）提示詞：${item.promptFile}`);
}

function runPerShot(args, branchDir, outDir, promptsOutDir) {
  const stage = String(args.stage || 'first');
  if (!STAGES.includes(stage)) throw new Error(`--stage 無效：${stage}（可用 first／second／upscale）`);
  const state = loadQueueState(branchDir, { create: false });
  const items = state.items;
  const anchorsDir = join(outDir, 'anchors');
  mkdirSync(anchorsDir, { recursive: true });
  const videoDir = join(branchDir, 'T-007');
  // 以實際技能路徑組指令（不依賴分支目錄相對位置）
  const skillT007 = resolve(fileURLToPath(new URL('.', import.meta.url)));
  const queueScript = join(skillT007, 'shotQueue.mjs');
  const concatScript = join(skillT007, 'shotConcat.mjs');

  const codes = String(args.codes || '').split(',').map((s) => s.trim()).filter(Boolean);
  const atList = String(args.at ?? '').split(',').map((s) => s.trim()).filter(Boolean).map(Number).filter((n) => Number.isFinite(n) && n >= 0);
  const picked = [];
  for (const code of codes) {
    const item = items.find((it) => it.code.toLowerCase() === code.toLowerCase());
    if (!item) throw new Error(`找不到鏡 ${code}（可用：${items.map((it) => it.code).join('、')}）`);
    picked.push({ item, atSec: null });
  }
  for (const atSec of atList) {
    let hit = items.find((it) => atSec >= it.timelineStartFrame / 24 && atSec < it.timelineEndFrame / 24);
    if (!hit) {
      hit = items.reduce((best, it) => {
        const center = (it.timelineStartFrame + it.timelineEndFrame) / 48;
        const bestCenter = (best.timelineStartFrame + best.timelineEndFrame) / 48;
        return Math.abs(center - atSec) < Math.abs(bestCenter - atSec) ? it : best;
      }, items[0]);
    }
    if (!picked.some((p) => p.item.code === hit.code)) picked.push({ item: hit, atSec });
    else { const ex = picked.find((p) => p.item.code === hit.code); if (ex.atSec === null) ex.atSec = atSec; }
  }
  if (!picked.length) throw new Error('缺少 --codes A5,A9 或 --at "11,36"（按對齊母版時間軸）');

  const outItems = [];
  for (const { item, atSec } of picked) {
    const idx = items.findIndex((it) => it.code === item.code);
    const prev = idx > 0 ? items[idx - 1] : undefined;
    const next = idx + 1 < items.length ? items[idx + 1] : undefined;
    const promptSrc = item.promptFile && existsSync(item.promptFile) ? item.promptFile : join(branchDir, 'T-006', 'telaAssets', 'prompts', `${item.code}.txt`);
    if (!existsSync(promptSrc)) throw new Error(`找不到 ${item.code} 提示詞檔：${promptSrc}`);
    const promptCopy = join(promptsOutDir, `${item.code}.txt`);
    copyFileSync(promptSrc, promptCopy);
    const npSrc = item.negativePromptFile && existsSync(item.negativePromptFile) ? item.negativePromptFile : join(branchDir, 'T-006', 'telaAssets', 'prompts', 'np.txt');

    // 邊界錨點（只在 stage=first 的一采重抽使用）：上一鏡尾幀（frame N-1）、下一鏡首幀（frame 0）
    let anchorFirstFrame = null;
    let anchorLastFrame = null;
    if (stage === 'first') {
      const prevFile = prev ? (prev.stages.first.file || join(videoDir, `${prev.code}.mp4`)) : null;
      const nextFile = next ? (next.stages.first.file || join(videoDir, `${next.code}.mp4`)) : null;
      if (prevFile && existsSync(prevFile)) {
        const png = join(anchorsDir, `${item.code}_firstFrame.png`);
        if (extractLastFrame(prevFile, png)) anchorFirstFrame = png;
      }
      if (nextFile && existsSync(nextFile)) {
        const png = join(anchorsDir, `${item.code}_lastFrame.png`);
        if (extractFirstFrame(nextFile, png)) anchorLastFrame = png;
      }
    }
    const refs = (item.refs || []).map(String);
    const queueCommand = `node "${queueScript}" --folder "${branchDir}" --stage ${stage} --code ${item.code} ${stage === 'first' ? '--force' : '--force'}`;
    const concatCommand = `node "${concatScript}" --folder "${branchDir}" --stage ${stage} --segment ${item.segmentId}`;
    outItems.push({
      mode: 'perShot',
      atSec,
      code: item.code,
      shotId: item.shotId,
      segmentId: item.segmentId,
      stage,
      stageLabel: STAGE_LABEL[stage],
      frames: item.frames,
      alignedSec: item.alignedSec,
      startSec: Number((item.timelineStartFrame / 24).toFixed(3)),
      endSec: Number((item.timelineEndFrame / 24).toFixed(3)),
      timelineStartSec: Number((item.timelineStartFrame / 24).toFixed(3)),
      timelineEndSec: Number((item.timelineEndFrame / 24).toFixed(3)),
      promptFile: promptCopy,
      sourcePromptFile: promptSrc,
      negativePromptFile: existsSync(npSrc) ? npSrc : null,
      refs,
      refsCount: refs.length,
      refsWithinLimit: refs.length <= 9,
      currentClip: item.stages[stage].file || join(videoDir, `${item.code}${STAGE_SUFFIX[stage]}.mp4`),
      prevCode: prev?.code || null,
      nextCode: next?.code || null,
      anchorFirstFrame,
      anchorLastFrame,
      queueCommand,
      concatCommand,
      note: stage === 'first'
        ? '改好 prompts/<code>.txt 後執行 queueCommand：一采重抽自動帶 --firstFrame（上一鏡尾幀）＋--lastFrame（下一鏡首幀）雙錨；成功後該鏡二采／超分自動失效。'
        : `改好 prompts 後執行 queueCommand：只由該鏡已通過的${stage === 'second' ? '一采' : '二采'} job 重做${STAGE_LABEL[stage]}，不重跑上一階段；其餘鏡不動。`,
    });
  }
  const plan = {
    generatedAt: new Date().toISOString(),
    mode: 'perShot',
    branchDir,
    fps: 24,
    stage,
    overlapFrames: 0,
    anchorRule: 'TELA chain 軟錨：firstFrame＝上一鏡最後一幀（frame N-1）；lastFrame＝下一鏡第一幀（frame 0）；拼接無重疊幀。',
    items: outItems,
  };
  const planFile = join(outDir, 'subShotPlan.json');
  writeFileSync(planFile, `${JSON.stringify(plan, null, 2)}\n`, 'utf8');
  console.log(`[plan] ${planFile}`);
  for (const it of outItems) {
    console.log(`[plan] ${it.code}（${it.shotId}／段 ${it.segmentId}）${it.timelineStartSec}–${it.timelineEndSec}s，${it.frames} 幀／${it.alignedSec}s，${it.refsCount} 張 refs`);
    console.log(`        前錨 firstFrame：${it.anchorFirstFrame || '無（段首或鄰鏡未生成）'}｜後錨 lastFrame：${it.anchorLastFrame || '無（段尾或鄰鏡未生成）'}`);
    console.log(`        提示詞副本：${it.promptFile}`);
    console.log(`        重抽佇列：${it.queueCommand}`);
  }
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  const branchDir = resolve(String(args.branchDir || ''));
  if (!branchDir || !existsSync(branchDir)) throw new Error('缺少或找不到 --branchDir（分支目錄）');
  const outDir = args.outDir ? resolve(String(args.outDir)) : join(branchDir, 'T-008', 'localRegen');
  const promptsOutDir = join(outDir, 'prompts');
  mkdirSync(promptsOutDir, { recursive: true });

  let perShotAvailable = false;
  try {
    const manifest = join(branchDir, 'T-006', 'telaAssets', 'telaAssetManifest.json');
    if (existsSync(manifest) && Array.isArray(JSON.parse(readFileSync(manifest, 'utf8')).shots) && JSON.parse(readFileSync(manifest, 'utf8')).shots.length) perShotAvailable = true;
    if (existsSync(join(branchDir, 'T-007', 'shotQueue.json'))) perShotAvailable = true;
    if (!perShotAvailable && existsSync(join(branchDir, 'T-005'))) {
      const t005 = findFile(join(branchDir, 'T-005'), 'videoPrompts');
      if (t005 && Array.isArray(JSON.parse(readFileSync(t005, 'utf8')).shotPrompts) && JSON.parse(readFileSync(t005, 'utf8')).shotPrompts.length) perShotAvailable = true;
    }
  } catch { perShotAvailable = false; }

  if (perShotAvailable) runPerShot(args, branchDir, outDir, promptsOutDir);
  else runLegacy(args, branchDir, outDir, promptsOutDir);
}

try {
  main();
} catch (error) {
  console.error(`[error] ${error.message}`);
  process.exit(1);
}