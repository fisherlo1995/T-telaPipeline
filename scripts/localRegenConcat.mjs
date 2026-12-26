// T-008 局部重生成合成器：只替換有問題的分鏡段，合成新成片並檢查音軌與首尾幀邊界（繁體中文註釋）
// 用法：
//   node T-telaPipeline/scripts/localRegenConcat.mjs --videoDir "<分支目錄>/T-007" --baseJobId <舊jobId> \
//     --replace 2=<新段mp4>[,4=<新段mp4>] [--keepOriginalAudio] [--outName <名稱>] [--outDir <輸出目錄>]
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { basename, dirname, join, resolve } from 'node:path';
import { tmpdir } from 'node:os';

// ── 參數解析 ──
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
  if (result.status !== 0) {
    throw new Error(`${cmd} 失敗：${(result.stderr || result.stdout || '').slice(-500)}`);
  }
  return (result.stdout || '').trim();
}

function probe(file) {
  const text = run('ffprobe', ['-v', 'error', '-show_entries', 'format=duration:stream=codec_type,width,height,r_frame_rate', '-of', 'json', file]);
  const data = JSON.parse(text);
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
  const baseJobId = String(args.baseJobId || '');
  if (!videoDir || !existsSync(videoDir)) throw new Error('缺少或找不到 --videoDir（T-007 目錄）');
  if (!baseJobId) throw new Error('缺少 --baseJobId（原成片 jobId）');
  const baseVideo = join(videoDir, `${baseJobId}.mp4`);
  if (!existsSync(baseVideo)) throw new Error(`找不到原成片：${baseVideo}`);

  // 原分鏡段（T-007 的 shotOutputs：<jobId>_shot_01.mp4 ...）
  const segments = [];
  for (let i = 1; i < 100; i++) {
    const file = join(videoDir, `${baseJobId}_shot_${String(i).padStart(2, '0')}.mp4`);
    if (!existsSync(file)) break;
    segments.push(file);
  }
  if (!segments.length) throw new Error(`找不到分鏡段（${baseJobId}_shot_XX.mp4）；請確認 T-007 產物含 shotOutputs`);

  // 替換清單：--replace 2=path,4=path
  const replaceMap = new Map();
  const rawReplace = String(args.replace || '');
  for (const item of rawReplace.split(',').map(s => s.trim()).filter(Boolean)) {
    const eq = item.indexOf('=');
    if (eq <= 0) throw new Error(`--replace 格式錯誤：${item}（例：2=<新段mp4>）`);
    const segNo = Number(item.slice(0, eq));
    const file = resolve(item.slice(eq + 1));
    if (!Number.isInteger(segNo) || segNo < 1 || segNo > segments.length) {
      throw new Error(`--replace 段號超出範圍：${segNo}（共 ${segments.length} 段）`);
    }
    if (!existsSync(file)) throw new Error(`找不到新段檔案：${file}`);
    replaceMap.set(segNo, file);
  }
  if (!replaceMap.size) throw new Error('缺少 --replace（至少指定一個要替換的分鏡段，例：--replace 2=<新段mp4>）');

  // 輸出命名（不覆蓋既有）
  const outDir = args.outDir ? resolve(String(args.outDir)) : videoDir;
  mkdirSync(outDir, { recursive: true });
  const outBase = String(args.outName || `${baseJobId}_localfix`);
  let outName = outBase;
  let n = 1;
  while (existsSync(join(outDir, `${outName}.mp4`))) outName = `${outBase}_${++n}`;
  const outVideo = join(outDir, `${outName}.mp4`);

  // 報告與邊界圖目錄：<分支目錄>/T-008/localRegen/
  const branchDir = dirname(videoDir);
  const reportDir = join(branchDir, 'T-008', 'localRegen');
  mkdirSync(reportDir, { recursive: true });

  const baseProbe = probe(baseVideo);
  const width = baseProbe.width || 1080;
  const height = baseProbe.height || 1920;
  const keepOriginalAudio = Boolean(args.keepOriginalAudio);

  // 逐段標準化（統一解析度、24fps、48kHz 立體聲；音訊以 apad 補齊到影片長度）
  const tempDir = mkdtempSync(join(tmpdir(), 'telaLocalRegen-'));
  const normalized = [];
  try {
    for (let i = 0; i < segments.length; i++) {
      const segNo = i + 1;
      const src = replaceMap.get(segNo) || segments[i];
      const dst = join(tempDir, `norm_${String(segNo).padStart(2, '0')}.mp4`);
      const videoArgs = [
        '-y', '-i', src,
        '-vf', `scale=${width}:${height}:force_original_aspect_ratio=decrease,pad=${width}:${height}:(ow-iw)/2:(oh-ih)/2,fps=24,format=yuv420p`,
      ];
      const audioArgs = keepOriginalAudio
        ? ['-an']
        : ['-af', 'aresample=48000:async=1:first_pts=0,aformat=channel_layouts=stereo,apad'];
      const result = spawnSync('ffmpeg', [
        ...videoArgs, ...audioArgs,
        '-c:v', 'libx264', '-preset', 'medium', '-crf', '18',
        ...(keepOriginalAudio ? [] : ['-c:a', 'aac', '-b:a', '192k']),
        '-shortest', '-movflags', '+faststart', dst,
      ], { encoding: 'utf8', windowsHide: true });
      if (result.status !== 0) throw new Error(`第 ${segNo} 段標準化失敗：${(result.stderr || '').slice(-400)}`);
      normalized.push(dst);
    }

    // 拼接（同參數重編碼後以 concat demuxer copy）
    const listFile = join(tempDir, 'concat.txt');
    writeFileSync(listFile, normalized.map(f => `file '${f.replace(/'/g, "'\\''")}'`).join('\n'), 'utf8');
    const concatVideo = join(tempDir, 'concat.mp4');
    run('ffmpeg', ['-y', '-f', 'concat', '-safe', '0', '-i', listFile, '-c', 'copy', concatVideo]);

    // 輸出：沿用原音軌或使用新段音軌
    if (keepOriginalAudio) {
      run('ffmpeg', ['-y', '-i', concatVideo, '-i', baseVideo, '-map', '0:v:0', '-map', '1:a:0', '-c:v', 'copy', '-c:a', 'aac', '-b:a', '192k', '-shortest', '-movflags', '+faststart', outVideo]);
    } else {
      run('ffmpeg', ['-y', '-i', concatVideo, '-c', 'copy', '-movflags', '+faststart', outVideo]);
    }

    // 首尾幀邊界圖：上一段尾幀 vs 新段首幀、新段尾幀 vs 下一段首幀
    const boundaries = [];
    const frameAt = (file, atEnd, png) => {
      const seek = atEnd ? ['-sseof', '-0.06'] : [];
      run('ffmpeg', ['-y', ...seek, '-i', file, '-frames:v', '1', '-vf', `scale=480:-2`, '-update', '1', png]);
    };
    for (const segNo of [...replaceMap.keys()].sort((a, b) => a - b)) {
      const idx = segNo - 1;
      const pairs = [];
      if (idx > 0) pairs.push({ label: 'in', left: normalized[idx - 1], leftEnd: true, right: normalized[idx], rightEnd: false });
      if (idx < segments.length - 1) pairs.push({ label: 'out', left: normalized[idx], leftEnd: true, right: normalized[idx + 1], rightEnd: false });
      for (const pair of pairs) {
        const leftPng = join(tempDir, `b_${segNo}_${pair.label}_L.png`);
        const rightPng = join(tempDir, `b_${segNo}_${pair.label}_R.png`);
        frameAt(pair.left, pair.leftEnd, leftPng);
        frameAt(pair.right, pair.rightEnd, rightPng);
        const outPng = join(reportDir, `boundary_seg${String(segNo).padStart(2, '0')}_${pair.label}.png`);
        run('ffmpeg', ['-y', '-i', leftPng, '-i', rightPng, '-filter_complex', 'hstack=inputs=2', '-update', '1', outPng]);
        boundaries.push({ segNo, type: pair.label, png: outPng, note: pair.label === 'in' ? '左：上一段尾幀／右：新段首幀' : '左：新段尾幀／右：下一段首幀' });
      }
    }

    // 驗證與報告
    const outProbe = probe(outVideo);
    const report = {
      generatedAt: new Date().toISOString(),
      baseJobId,
      baseVideo,
      outVideo,
      audioMode: keepOriginalAudio ? 'original' : 'newSegments',
      segments: segments.map((file, i) => ({
        segNo: i + 1,
        source: replaceMap.get(i + 1) || file,
        replaced: replaceMap.has(i + 1),
      })),
      baseDuration: baseProbe.duration,
      outDuration: outProbe.duration,
      durationDiff: Number((outProbe.duration - baseProbe.duration).toFixed(3)),
      boundaries,
    };
    writeFileSync(join(reportDir, 'localRegenReport.json'), JSON.stringify(report, null, 2) + '\n', 'utf8');
    const lines = [
      '# T-008 局部重生成合成報告',
      '',
      `- 原成片：\`${baseVideo}\``,
      `- 新成片：\`${outVideo}\``,
      `- 音軌模式：${keepOriginalAudio ? '沿用原成片音軌' : '使用新段音軌（已對齊 48kHz 立體聲）'}`,
      `- 時長：原 ${baseProbe.duration.toFixed(3)} 秒 → 新 ${outProbe.duration.toFixed(3)} 秒（差 ${(outProbe.duration - baseProbe.duration).toFixed(3)} 秒）`,
      '',
      '## 分鏡段替換',
      '',
      '| 段 | 狀態 | 來源 |',
      '| --- | --- | --- |',
      ...segments.map((file, i) => `| ${i + 1} | ${replaceMap.has(i + 1) ? '重生成' : '保留'} | \`${replaceMap.get(i + 1) || file}\` |`),
      '',
      '## 首尾幀邊界檢查圖（請逐張查看）',
      '',
      ...boundaries.map(b => `- 段 ${b.segNo}（${b.note}）：\`${b.png}\``),
      '',
      '## 下一步',
      '',
      `複審：\`py -3 T-telaPipeline/scripts/prepareAudit.py --video "${outVideo}" --folder "${branchDir}" --projectDir "${branchDir}"\`，再逐幀審計並重渲報告。`,
      '',
    ];
    writeFileSync(join(reportDir, 'localRegenReport.md'), lines.join('\n'), 'utf8');
    console.log(`[done] 新成片：${outVideo}`);
    console.log(`[done] 報告：${join(reportDir, 'localRegenReport.md')}`);
    console.log(`[done] 邊界圖 ${boundaries.length} 張：${reportDir}`);
    console.log(`[done] 時長差：${(outProbe.duration - baseProbe.duration).toFixed(3)} 秒`);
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
