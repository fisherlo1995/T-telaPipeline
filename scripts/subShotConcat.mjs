// V-008 單鏡局部替換合成器：把指定分鏡時間區間替換為重抽片段，其餘保留（繁體中文註釋）
// 用法：
//   node T-telaPipeline/scripts/subShotConcat.mjs --videoDir "<分支目錄>/V-007" --baseJobId <舊jobId> \
//     --plan "<分支目錄>/V-008/localRegen/subShotPlan.json" --regen SH06=<新片段mp4>[,SH10=<新片段mp4>] [--newAudio] [--outName <名稱>]
// 預設沿用原成片整條音軌（只修畫面），新片段裁／補到原區間長度，確保上下分鏡音軌與時間軸完全對齊。
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { dirname, join, resolve } from 'node:path';
import { tmpdir } from 'node:os';

function parseArgs(argv) {
  const out = {};
  const args = [...argv];
  while (args.length) {
    const arg = args.shift();
    if (!arg.startsWith('--')) continue;
    let key = arg.slice(2);
    let value;
    const eq = key.indexOf('=');
    if (eq >= 0) {
      value = key.slice(eq + 1);
      key = key.slice(0, eq);
    } else if (args.length && !args[0].startsWith('--')) {
      value = args.shift();
    } else {
      value = true;
    }
    out[key] = value;
  }
  return out;
}

function run(cmd, args) {
  const result = spawnSync(cmd, args, { encoding: 'utf8', windowsHide: true });
  if (result.status !== 0) throw new Error(`${cmd} 失敗：${(result.stderr || result.stdout || '').slice(-500)}`);
  return (result.stdout || '').trim();
}

function probe(file) {
  const data = JSON.parse(run('ffprobe', ['-v', 'error', '-show_entries', 'format=duration:stream=codec_type,width,height,r_frame_rate', '-of', 'json', file]));
  const video = (data.streams || []).find(s => s.codec_type === 'video') || {};
  const audio = (data.streams || []).find(s => s.codec_type === 'audio');
  return {
    duration: Number(data.format?.duration || 0),
    width: Number(video.width || 0),
    height: Number(video.height || 0),
    fps: String(video.r_frame_rate || '24/1'),
    hasAudio: Boolean(audio),
  };
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  const videoDir = resolve(String(args.videoDir || ''));
  const planFile = resolve(String(args.plan || ''));
  if (!videoDir || !existsSync(videoDir)) throw new Error('缺少或找不到 --videoDir（V-007 目錄）');
  if (!planFile || !existsSync(planFile)) throw new Error('缺少或找不到 --plan（subShotPlan.json）');
  const plan = JSON.parse(readFileSync(planFile, 'utf8'));
  // 逐鏡模式（perShot）：改用 shotConcat.mjs 由逐鏡成片重建母版（0 幀重疊、frame-exact、只替換問題鏡）
  if (plan.mode === 'perShot') {
    const branchDir = dirname(videoDir);
    const replaceArg = String(args.regen || '').split(',').map((s) => s.trim()).filter(Boolean).map((entry) => {
      const eq = entry.indexOf('=');
      if (eq <= 0) throw new Error(`--regen 格式錯誤：${entry}（例：A5=<新片段mp4>）`);
      const file = resolve(entry.slice(eq + 1).trim());
      if (!existsSync(file)) throw new Error(`找不到新片段：${file}`);
      return `${entry.slice(0, eq).trim()}=${file}`;
    });
    const script = resolve(dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), 'shotConcat.mjs');
    const runArgs = [script, '--folder', branchDir, '--stage', String(plan.stage || 'first'), ...(replaceArg.length ? ['--replace', replaceArg.join(',')] : []), ...(args.outName ? ['--outName', String(args.outName)] : [])];
    const result = spawnSync(process.execPath, runArgs, { stdio: 'inherit', windowsHide: true });
    if (result.status !== 0) throw new Error(`shotConcat 失敗（exit ${result.status}）`);
    return;
  }
  const baseJobId = String(args.baseJobId || '');
  if (!baseJobId) throw new Error('缺少 --baseJobId（原成片 jobId）');
  const baseVideo = join(videoDir, `${baseJobId}.mp4`);
  if (!existsSync(baseVideo)) throw new Error(`找不到原成片：${baseVideo}`);

  const items = plan.items || [];
  const regenMap = new Map();
  for (const item of String(args.regen || '').split(',').map(s => s.trim()).filter(Boolean)) {
    const eq = item.indexOf('=');
    if (eq <= 0) throw new Error(`--regen 格式錯誤：${item}（例：SH06=<新片段mp4>）`);
    const shotId = item.slice(0, eq).trim();
    const file = resolve(item.slice(eq + 1));
    if (!existsSync(file)) throw new Error(`找不到新片段：${file}`);
    regenMap.set(shotId, file);
  }
  if (!regenMap.size) throw new Error('缺少 --regen（例：--regen SH06=<新片段mp4>）');
  const targets = items.filter(item => regenMap.has(item.shotId)).sort((a, b) => a.startSec - b.startSec);
  if (!targets.length) throw new Error(`--plan 內找不到對應 shotId：${[...regenMap.keys()].join('、')}`);
  for (let i = 1; i < targets.length; i++) {
    if (targets[i].startSec < targets[i - 1].endSec - 0.001) throw new Error(`替換區間重疊：${targets[i - 1].shotId} 與 ${targets[i].shotId}`);
  }

  const newAudio = Boolean(args.newAudio);
  const baseProbe = probe(baseVideo);
  const width = baseProbe.width || 1080;
  const height = baseProbe.height || 1920;
  const baseDuration = baseProbe.duration;

  const outDir = videoDir;
  const outBase = String(args.outName || `${baseJobId}_subshotfix`);
  let outName = outBase;
  let n = 1;
  while (existsSync(join(outDir, `${outName}.mp4`))) outName = `${outBase}_${++n}`;
  const outVideo = join(outDir, `${outName}.mp4`);
  const branchDir = dirname(videoDir);
  const reportDir = join(branchDir, 'V-008', 'localRegen');
  mkdirSync(reportDir, { recursive: true });

  const vfBase = `fps=24,scale=${width}:${height}:force_original_aspect_ratio=decrease,pad=${width}:${height}:(ow-iw)/2:(oh-ih)/2,format=yuv420p`;
  const afBase = 'aresample=48000:async=1:first_pts=0,aformat=channel_layouts=stereo,apad';
  const tempDir = mkdtempSync(join(tmpdir(), 'telaSubShot-'));
  const parts = [];
  try {
    const addKeep = (a, b, idx) => {
      if (b - a < 0.02) return;
      const dst = join(tempDir, `part_${String(idx).padStart(2, '0')}_keep.mp4`);
      const result = spawnSync('ffmpeg', [
        '-y', '-i', baseVideo, '-ss', String(a), '-t', String(b - a),
        '-vf', vfBase,
        ...(newAudio ? ['-af', afBase, '-c:a', 'aac', '-b:a', '192k', '-shortest'] : ['-an']),
        '-c:v', 'libx264', '-preset', 'medium', '-crf', '18', dst,
      ], { encoding: 'utf8', windowsHide: true });
      if (result.status !== 0) throw new Error(`保留區間 ${a}–${b}s 失敗：${(result.stderr || '').slice(-400)}`);
      parts.push(dst);
    };
    const addRegen = (clip, a, b, shotId, idx) => {
      const dst = join(tempDir, `part_${String(idx).padStart(2, '0')}_${shotId}.mp4`);
      // 新片段裁／補（凍結尾幀）到原區間長度，時間軸與原音軌不偏移
      const result = spawnSync('ffmpeg', [
        '-y', '-i', clip,
        '-vf', `${vfBase},tpad=stop_mode=clone:stop_duration=3`,
        '-t', String(b - a),
        ...(newAudio ? ['-af', afBase, '-c:a', 'aac', '-b:a', '192k', '-shortest'] : ['-an']),
        '-c:v', 'libx264', '-preset', 'medium', '-crf', '18', dst,
      ], { encoding: 'utf8', windowsHide: true });
      if (result.status !== 0) throw new Error(`新片段 ${shotId} 標準化失敗：${(result.stderr || '').slice(-400)}`);
      parts.push(dst);
    };

    let cursor = 0;
    let idx = 0;
    for (const item of targets) {
      addKeep(cursor, item.startSec, idx++);
      addRegen(regenMap.get(item.shotId), item.startSec, item.endSec, item.shotId, idx++);
      cursor = item.endSec;
    }
    addKeep(cursor, baseDuration, idx++);

    const listFile = join(tempDir, 'concat.txt');
    writeFileSync(listFile, parts.map(f => `file '${f.replace(/'/g, "'\\''")}'`).join('\n'), 'utf8');
    const concatVideo = join(tempDir, 'concat.mp4');
    run('ffmpeg', ['-y', '-f', 'concat', '-safe', '0', '-i', listFile, '-c', 'copy', concatVideo]);
    if (newAudio) {
      run('ffmpeg', ['-y', '-i', concatVideo, '-t', String(baseDuration), '-c', 'copy', '-movflags', '+faststart', outVideo]);
    } else {
      run('ffmpeg', ['-y', '-i', concatVideo, '-i', baseVideo, '-map', '0:v:0', '-map', '1:a:0', '-c:v', 'copy', '-c:a', 'aac', '-b:a', '192k', '-t', String(baseDuration), '-movflags', '+faststart', outVideo]);
    }

    // 邊界圖：原片 startSec 前一刻尾幀 vs 新片段首幀；新片段尾幀 vs 原片 endSec 首幀
    const framePng = (file, png, seekSec, fromEnd) => {
      const seek = fromEnd ? ['-sseof', '-0.06'] : ['-ss', String(Math.max(0, seekSec))];
      run('ffmpeg', ['-y', ...seek, '-i', file, '-frames:v', '1', '-vf', 'scale=480:-2', '-update', '1', png]);
    };
    const boundaries = [];
    for (const item of targets) {
      const clip = regenMap.get(item.shotId);
      const inL = join(tempDir, `${item.shotId}_inL.png`);
      const inR = join(tempDir, `${item.shotId}_inR.png`);
      framePng(baseVideo, inL, item.startSec - 0.06, false);
      framePng(clip, inR, 0, false);
      const inPng = join(reportDir, `boundary_${item.shotId}_in.png`);
      run('ffmpeg', ['-y', '-i', inL, '-i', inR, '-filter_complex', 'hstack=inputs=2', '-update', '1', inPng]);
      const outL = join(tempDir, `${item.shotId}_outL.png`);
      const outR = join(tempDir, `${item.shotId}_outR.png`);
      framePng(clip, outL, 0, true);
      framePng(baseVideo, outR, item.endSec, false);
      const outPng = join(reportDir, `boundary_${item.shotId}_out.png`);
      run('ffmpeg', ['-y', '-i', outL, '-i', outR, '-filter_complex', 'hstack=inputs=2', '-update', '1', outPng]);
      boundaries.push({ shotId: item.shotId, inPng, outPng, note: 'in：左原片前一幀／右新片段首幀；out：左新片段尾幀／右原片下一幀' });
    }

    const outProbe = probe(outVideo);
    const report = {
      generatedAt: new Date().toISOString(),
      mode: 'subShot',
      baseJobId,
      baseVideo,
      outVideo,
      audioMode: newAudio ? 'newClips' : 'original',
      baseDuration,
      outDuration: outProbe.duration,
      durationDiff: Number((outProbe.duration - baseDuration).toFixed(3)),
      replaces: targets.map(item => ({
        shotId: item.shotId,
        segmentLetter: item.segmentLetter,
        startSec: item.startSec,
        endSec: item.endSec,
        durationSec: item.durationSec,
        newClip: regenMap.get(item.shotId),
      })),
      boundaries,
    };
    writeFileSync(join(reportDir, 'localRegenReport.json'), JSON.stringify(report, null, 2) + '\n', 'utf8');
    const lines = [
      '# V-008 單鏡局部重生成合成報告',
      '',
      `- 原成片：\`${baseVideo}\``,
      `- 新成片：\`${outVideo}\``,
      `- 音軌模式：${newAudio ? '新片段音軌（已統一 48kHz 立體聲）' : '沿用原成片整條音軌（時間軸與音軌完全對齊）'}`,
      `- 時長：原 ${baseDuration.toFixed(3)} 秒 → 新 ${outProbe.duration.toFixed(3)} 秒（差 ${(outProbe.duration - baseDuration).toFixed(3)} 秒）`,
      '',
      '## 替換分鏡（只替換該鏡時間區間，其餘保留）',
      '',
      '| 鏡號 | 段 | 時間區間 | 長度 | 新片段 |',
      '| --- | --- | --- | --- | --- |',
      ...targets.map(item => `| ${item.shotId} | ${item.segmentLetter} | ${item.startSec}–${item.endSec}s | ${item.durationSec}s | \`${regenMap.get(item.shotId)}\` |`),
      '',
      '## 首尾幀邊界檢查圖（請逐張查看）',
      '',
      ...boundaries.map(b => `- ${b.shotId}（${b.note}）：\`${b.inPng}\`、\`${b.outPng}\``),
      '',
      '## 下一步',
      '',
      `複審：\`py -3 T-telaPipeline/scripts/prepareAudit.py --video "${outVideo}" --folder "${branchDir}" --projectDir "${branchDir}"\`，再逐幀審計並重渲報告。`,
      '',
    ];
    writeFileSync(join(reportDir, 'localRegenReport.md'), lines.join('\n'), 'utf8');
    console.log(`[done] 新成片：${outVideo}`);
    console.log(`[done] 報告：${join(reportDir, 'localRegenReport.md')}`);
    console.log(`[done] 邊界圖 ${boundaries.length * 2} 張：${reportDir}`);
    console.log(`[done] 時長差：${(outProbe.duration - baseDuration).toFixed(3)} 秒`);
  } finally {
    try { rmSync(tempDir, { recursive: true, force: true }); } catch { /* 忽略清理失敗 */ }
  }
}

try {
  main();
} catch (error) {
  console.error(`[error] ${error.message}`);
  process.exit(1);
}
