// cliWatchdog.mjs — 豆包 CLI 進程卡死看門狗（2026-12-30）
//
// 事故：continueWatch 用 `--resume <原對話> -p "继续"` 通知、autoFinish 用獨立會話做 T-008 審計，
// 兩者都會出現「進程起咗、但一直冇輸出、又唔退出」的卡死（實測：外星人 21:12 的「继续」、
// 21:20 的五鏡審計，一小時後仍是 in_progress ＋ 空 assistant 訊息）。
// 卡死的進程會：①原對話永遠收不到交付；②`doubao delete` 永遠 busy，審計會話永不清；
// ③同一批鏡被判定「仍在跑」，重抽／重審全部塞住。
//
// 判定（不靠猜，靠進程本身的 CPU 時間）：
//   進程存活超過 minAgeMinutes，但累計 CPU 時間少於 maxCpuSeconds → 一定係卡在等網絡／等輸入，
//   唔可能係正在讀檔、跑審計、寫報告（那些會用掉几十秒以上 CPU）。這種一律殺。
//
// 用法：
//   node scripts\cliWatchdog.mjs scan  [--minAge 10] [--maxCpu 8] [--dry-run]
//   node scripts\cliWatchdog.mjs scan  --killResumeOnly   # 只殺 --resume 通知進程
// 其他腳本（continueWatch / auditSession / autoFinish）直接 import reapHungCli()。

import { spawnSync } from 'node:child_process';

const psScript = (minAge, maxCpu, resumeMinAge = 120) => `
$minAge = ${Number(minAge)};
$resumeMinAge = ${Number(resumeMinAge)};
$maxCpu = ${Number(maxCpu)};
$out = @();
Get-CimInstance Win32_Process -Filter "Name='node.exe'" | ForEach-Object {
  $cl = [string]$_.CommandLine;
  if ($cl -notmatch 'run\\.cjs' -and $cl -notmatch 'doubao-cli') { return }
  $p = Get-Process -Id $_.ProcessId -ErrorAction SilentlyContinue;
  if (-not $p) { return }
  $cpu = 0;
  try { $cpu = [double]$p.CPU } catch {}
  $ageMin = ((Get-Date) - $_.CreationDate).TotalMinutes;
  $isResume = if ($cl -match '--resume') { $true } else { $false }
  # 2026-12-31：原對話「继续」turn（--resume）做 T-008 批審一次幾十分鐘、CPU 大部分時間係等 LLM 串流 →
  # 用 40 分鐘門檻會誤殺正常工作中的 turn。resume 一律放寬到 120 分鐘（真正卡死 2 小時一樣會清）。
  $needAge = if ($isResume) { $resumeMinAge } else { $minAge };
  if ($ageMin -lt $needAge) { return }
  if ($cpu -gt $maxCpu) { return }
  $conv = '';
  if ($cl -match '--resume"?\\s+"?(\\d{10,})') { $conv = $Matches[1] }
  $out += [pscustomobject]@{
    pid = $_.ProcessId; ageMin = [math]::Round($ageMin,1); cpuSec = [math]::Round($cpu,2);
    isResume = $isResume; conv = $conv;
    argv = ($cl -replace '^.*run\\.cjs"?\\s*','').Substring(0, [Math]::Min(180, ($cl -replace '^.*run\\.cjs"?\\s*','').Length))
  }
}
$out | ConvertTo-Json -Compress -Depth 3
`;

export function findHungCli({ minAgeMinutes = 40, maxCpuSeconds = 20, sampleSeconds = 25, resumeMinAgeMinutes = 120 } = {}) {
  const sample = () => {
    const r = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', psScript(minAgeMinutes, maxCpuSeconds, resumeMinAgeMinutes)], {
      windowsHide: true, encoding: 'utf8', timeout: 40000,
    });
    const txt = String(r.stdout || '').trim();
    if (!txt) return [];
    try {
      const j = JSON.parse(txt);
      return Array.isArray(j) ? j : [j];
    } catch { return []; }
  };
  // 2026-12-31 修（用戶「唔好再發生」）：原本一次採樣就殺 —— 模型長思考／等串流時 CPU 同樣好低，
  // 正常進程會被當卡死殺掉；殺咗客戶端，服務端 turn 仍然 in_progress → 會話刪唔到、原對話之後
  // 每次 --resume 都排喺死 turn 後面（草船 04:24 收唔到帶鏡號副本就係咁）。
  // 改為「兩段採樣」：相隔 sampleSeconds 再量一次，CPU 完全冇增長（≤2 秒）才當真卡死。
  const first = sample();
  if (!first.length) return [];
  spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', `Start-Sleep -Seconds ${Number(sampleSeconds) || 25}`], {
    windowsHide: true, encoding: 'utf8', timeout: (Number(sampleSeconds) || 25) * 1000 + 20000,
  });
  const second = sample();
  const byPid = new Map(second.map((h) => [String(h.pid), h]));
  const hung = [];
  const allowDelta = 2; // 秒；低於此視為「冇真正幹活」
  for (const h of first) {
    const s = byPid.get(String(h.pid));
    if (!s) continue; // 已退出，唔使殺
    const delta = Math.max(0, Number(s.cpuSec || 0) - Number(h.cpuSec || 0));
    if (delta > allowDelta) continue; // 有進展，唔係卡死
    hung.push({ ...s, cpuDelta: Math.round(delta * 100) / 100 });
  }
  return hung;
}

export function reapHungCli({ minAgeMinutes = 40, maxCpuSeconds = 20, resumeOnly = false, dryRun = false, resumeMinAgeMinutes = 120 } = {}) {
  const hung = findHungCli({ minAgeMinutes, maxCpuSeconds, resumeMinAgeMinutes }).filter((h) => (resumeOnly ? h.isResume : true));
  const killed = [];
  for (const h of hung) {
    if (dryRun) { killed.push({ ...h, killed: false, dryRun: true }); continue; }
    const kr = spawnSync('taskkill.exe', ['/PID', String(h.pid), '/T', '/F'], { windowsHide: true, encoding: 'utf8', timeout: 20000 });
    killed.push({ ...h, killed: kr.status === 0 });
  }
  return killed;
}

// ── CLI ─────────────────────────────────────────────────────────────────
function main() {
  const a = process.argv.slice(2);
  const cmd = a[0] || 'scan';
  const pick = (k, d) => {
    const i = a.indexOf(k);
    return i >= 0 && a[i + 1] && !a[i + 1].startsWith('--') ? a[i + 1] : d;
  };
  if (cmd !== 'scan') {
    console.error('用法：node cliWatchdog.mjs scan [--minAge 10] [--maxCpu 8] [--resumeOnly] [--dry-run]');
    process.exit(2);
  }
  const opts = {
    minAgeMinutes: Number(pick('--minAge', 40)),
    maxCpuSeconds: Number(pick('--maxCpu', 20)),
    resumeOnly: a.includes('--resumeOnly'),
    dryRun: a.includes('--dry-run'),
  };
  const rows = reapHungCli(opts);
  if (!rows.length) { console.log('無卡死 CLI 進程'); return; }
  for (const h of rows) {
    const tag = h.isResume ? `通知原對話 ${h.conv || '?'}` : '任務會話';
    console.log(`${h.dryRun ? '（dry-run）' : h.killed ? '✓ 已殺' : '✗ 殺失敗'} PID ${h.pid}｜${tag}｜存活 ${h.ageMin} 分｜CPU ${h.cpuSec} 秒｜${h.argv}`);
  }
}

if (process.argv[1] && /cliWatchdog\.mjs$/i.test(process.argv[1].replace(/\\/g, '/'))) main();
