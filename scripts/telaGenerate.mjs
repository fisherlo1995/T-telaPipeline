#!/usr/bin/env node
// T-telaPipeline（T-007）：透過 Tela WebUI 本機 API 執行抽卡、試片、成片、二采、二采+超分、超分六個指令（繁體中文註釋）

import { spawn, spawnSync, execFileSync } from 'node:child_process';
import { existsSync, openAsBlob, mkdirSync, copyFileSync, readdirSync, readFileSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { mkdir, readdir, readFile, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, dirname, extname, isAbsolute, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const projectRoot = resolve(__dirname, '..', '..');
const PROJECTS_ROOT = process.env.T_PROJECTS_DIR || process.env.Z_PROJECTS_DIR || 'E:\\projects';
const DEFAULT_URL = process.env.TELA_WEBUI_URL || 'http://127.0.0.1:3002';

// 所有可調預設參數集中在此，方便日後調整
const DEFAULTS = {
  aspect: '16:9',
  mp: 0.5,
  secondPassMp: 0.92,
  shotSeconds: 15,
  shotFrames: 362,
  sampler: { balanced: 'lcm', action: 'er_sde' },
  steps: { balanced: 8, action: 15 },
  cfg: 1,
  actionKnots: '1, 0.99, 0.975, 0.95, 0.915, 0.87, 0.81, 0.735, 0.645, 0.545, 0.435, 0.325, 0.22, 0.13, 0.055, 0',
  secondPass: {
    balanced: { denoise: 0.7, sampler: 'lcm', steps: 3, cfg: 1 },
    action: { denoise: 0.75, sampler: 'er_sde', steps: 3, cfg: 1 },
  },
  upscaler: { model: 'relayvsr-x2', quant: 'auto' },
  loras: [
    { stem: 'MysticXXX_MMH3-V1', strength: 0.35, mode: 'fold' },
    { stem: 'pika_h3_flex_ref2va_v1_bf16', strength: 1, mode: 'fold' },
  ],
  models: {
    checkpoint: 'minimax_h3_ref2va_pruned_int8_convrot',
    textEncoder: 'qwen3vl_32b_minimax_h3_int8_convrot',
    videoVae: 'minimax_h3_video_vae_int8_convrot',
    audioVae: 'minimax_h3_audio_vae_fp32',
    latentUpscaler: 'minimax_h3_latent_upscaler_3d_fp16',
  },
  quant: 'auto',
  vaeVideoDecQuant: 'int8',
  spark: 'off',
  stepCache: 'taylor',
  // 武戲（scene=action）對齊 TELA WebUI 武戲預設：stepCache=off、分窗 single（windowFrames=最長鏡幀數、overlap 0，整鏡一窗）
  actionStepCache: 'off',
  vramBudget: '8gb',
  saveShots: true,
  audioMode: 'generate',
  crf: 18,
  pixFmt: 'yuv420p',
  // T-008 單鏡修復用：時域去拖影（Temporal Latent Upscaler；預設關閉，僅審計判出殘影／動作變形時由 shotQueue --temporal 觸發）
  temporal: {
    motion: 'auto_adaptive_4x',
    steps: 2,
  },
  // Tela 高清修臉（facefix）預設參數
  faceFix: {
    strength: 0.45,
    expand: 15,
    feather: 16,
    prompt: '保持人物原有五官、表情、膚色和光照，面部清晰自然。',
    maxPartSeconds: 60, // 舊整片切段參數（已停用）；人臉修復現只准 --plan 問題分鏡，且每鏡必須嚴格 <60 秒（<1440 幀 @24fps）
  },
};

const FACEFIX_STRICT_LIMIT_SECONDS = 60; // 人臉修復硬限制：每段必須嚴格少於 60 秒（<1440 幀 @24fps），等於 60 秒都拒絕
const FACEFIX_STRICT_LIMIT_FRAMES = 1440;

const TEMPORAL_MOTIONS = ['auto_adaptive_4x', 'auto_adaptive_3x', 'auto_adaptive_2x', 'full_2x', 'full_3x', 'full_4x'];

const COMMAND_ALIASES = {
  '抽卡': 'draw',
  draw: 'draw',
  '試片': 'test',
  '试片': 'test',
  test: 'test',
  '成片': 'final',
  final: 'final',
  '二采': 'secondPass',
  '二採': 'secondPass',
  secondPass: 'secondPass',
  'second-pass': 'secondPass',
  '二采+超分': 'secondPassUpscale',
  '二采＋超分': 'secondPassUpscale',
  '二采超分': 'secondPassUpscale',
  secondPassUpscale: 'secondPassUpscale',
  'second-pass-upscale': 'secondPassUpscale',
  '超分': 'upscale',
  upscale: 'upscale',
  '人臉修復': 'faceFix',
  '人脸修复': 'faceFix',
  '修臉': 'faceFix',
  '修脸': 'faceFix',
  faceFix: 'faceFix',
  facefix: 'faceFix',
};

const MEDIA_KINDS = {
  '.jpg': 'image', '.jpeg': 'image', '.png': 'image', '.webp': 'image', '.bmp': 'image',
  '.mp4': 'video', '.mov': 'video', '.webm': 'video', '.mkv': 'video', '.avi': 'video', '.m4v': 'video',
  '.wav': 'audio', '.mp3': 'audio', '.flac': 'audio', '.m4a': 'audio', '.aac': 'audio',
  '.ogg': 'audio', '.opus': 'audio', '.aiff': 'audio',
};
const PROMPT_EXTENSIONS = new Set(['.txt', '.md', '.markdown']);

// 參考素材預算（2026-12-27 白模 previz 接入）：圖片 ≤9 張（<Picture 1..N>）；影片 ≤1 支（逐鏡白模 clips/<code>.mp4 → <Video 1>）；音訊 ≤1 支
function refKindOf(p) { return MEDIA_KINDS[extname(String(p)).toLowerCase()] || 'image'; }
function assertRefBudget(list, label) {
  const arr = (list || []).map(String);
  const images = arr.filter((p) => refKindOf(p) === 'image');
  const videos = arr.filter((p) => refKindOf(p) === 'video');
  const audios = arr.filter((p) => refKindOf(p) === 'audio');
  if (images.length > 9) throw new Error(`${label} 參考圖 ${images.length} 張超過 TELA 單次 render 上限 9 張（白模影片不佔圖片名額）`);
  if (videos.length > 1) throw new Error(`${label} 參考影片 ${videos.length} 支超過上限 1 支（逐鏡白模只送本鏡 clips/<code>.mp4 一支＝<Video 1>）`);
  if (audios.length > 1) throw new Error(`${label} 參考音訊 ${audios.length} 支超過上限 1 支`);
}

const sleep = ms => new Promise(resolveSleep => setTimeout(resolveSleep, ms));

function helpText() {
  return `T-telaPipeline（T-007） — Tela WebUI 六指令生成工具

用法：
  node T-telaPipeline/scripts/telaGenerate.mjs <指令> [資料夾或來源] [選項]

指令：
  抽卡        Ref2VA 一采（只生成一次）
  試片        Ref2VA 一采 + 二采
  成片        Ref2VA 一采 + 二采 + 超分
  二采        對既有成片只進行一鍵二采（不重跑一采、不超分）
  二采+超分   對既有成片同時進行一鍵二采與超分
  超分        對既有成片進行一鍵超分（可對已超分成片再次超分）
  人臉修復    以 Tela 高清修臉（facefix：自動人臉遮罩＋局部重繪）修復成片人臉
  （英文別名：draw、test、final、secondPass、secondPassUpscale、upscale、faceFix）

選項：
  --folder <資料夾或GitHub URL> 素材資料夾或專案目錄（本機路徑或 GitHub 倉庫 URL；所有指令必填）
  --repo <GitHub URL或owner/repo> 私有／公開 GitHub 倉庫；支援 /tree/<分支>/<視頻目錄>（例如
                               https://github.com/owner/repo/tree/main/alienScience60s）；每次先拉取整個專案
  --subdir <子資料夾>           GitHub 倉庫內的素材子資料夾（未指定時自動偵測唯一含提示詞的資料夾）
  --repoDir <快取資料夾>        GitHub 倉庫本機快取位置，預設 E:/projects/<repo>（與提示詞來源同一專案目錄）
  --duration <秒>              總時長（秒）；抽卡／試片／成片必填；二采／二采+超分／超分忽略
  --source <jobId或影片路徑>   二采／二采+超分／超分的來源；省略時優先使用資料夾內唯一影片，否則取最新完成影片
  --scene <balanced|action>    預設：balanced；action 即武戏（別名：均衡／武戏）
  --aspect <16:9|9:16|1:1>     畫幅比例，預設 16:9
  --mp <0.5>                   一采像素量，預設 0.5（480P）
  --secondPassMp <0.92>        二采像素量，預設 0.92（720P）
  --secondPassDenoise <0.7>    二采降噪覆寫（0–1）；未指定時沿用場景預設（balanced 0.7／action 0.75）
  --shotSeconds <15>           非最後分鏡秒數，預設 15（360 幀，對齊 17k+5 後為 362 幀／15.08 秒）
  --onlyShot <N[,M]>           局部重抽：只生成指定分鏡段（1 起算，例：2 或 2,3）；配合 --firstFrame 對齊上一段尾幀
  --firstFrame <圖片路徑>      局部重抽首幀（通常為上一段尾幀圖）；單鏡模式帶入 firstFrame（Ref2VA 引導，跨鏡人物替換不建議）
  --lastFrame <圖片路徑>       尾幀引導圖（可選；Ref2VA 鏡頭內動作引導用，不建議用於跨鏡人物替換）
  --shotsFile <故事板計畫JSON> 整段 storyboard：同段所有鏡頭一個 job；每鏡可帶自己的 shots[].refs（參考圖最多 9 張，白模影片另計 <Video 1>）
  --promptFile <文字檔>         單鏡重抽：直接使用該檔作為提示詞（例：該分鏡的 [Shot N] 提示詞），不掃描 A–E
  --negativePromptFile <文字檔> 單鏡重抽反向提示詞（未指定時沿用素材資料夾 np.txt）
  --refs <檔案1,檔案2,...>      單鏡重抽或舊式同段共用時指定參考圖（最多 9 張，依 <Picture 1..K> 順序）；整段 storyboard 的逐鏡 refs 寫在 shots[].refs
  --plan <subShotPlan.json>     人臉修復必填：只修計畫內的問題分鏡區間（每鏡必須 <60 秒），再合成回原成片（其餘保留、音軌對齊）
  --projectDir <資料夾>        分支／輸出根目錄；預設由素材資料夾自動推斷，產物存到 <projectDir>/T-007 並產生 HTML 報告
  --audio <generate|forced|none|WAV路徑[:start-end]> 輸出音軌模式，預設 generate；自訂 WAV（可帶 :0.708s-1.868s 對話鎖窗）＝方法層「先出配音再驅動口型」外部驅動音軌（TTS-first；引擎原生 partial dialogue lock）
  --upscalerModel <模型>       超分模型，預設 relayvsr-x2
  --url <http://127.0.0.1:3002> Tela WebUI 位址
  --pollMs <3000>              輪詢間隔毫秒
  --queue-only                 抽卡／試片／成片提交 TELA job 後即回（印出 jobId，不等待生成）；由 continueWatch 完成通知接手
  --generateMissing            素材缺失且已獲使用者同意時，以 T-004 提示詞（H3-Image）生成缺失素材
  --generateAssets <C01,SC01>  搭配 --generateMissing，只生成指定 T-004 資產
  --faceFix                    （已停用）只准用 人臉修復 --plan 指定問題分鏡，禁止自動整片修臉
  --faceFixStrength <0.45>     高清修臉重繪幅度（0.01–1），預設 0.45
  --faceFixPrompt <文字>       高清修臉提示詞，預設保持五官、表情、膚色與光照
  --faceFixSteps <N>           高清修臉步數，預設沿用場景步數
  --faceFixSampler <sampler>   高清修臉採樣器，預設沿用場景採樣器
  --faceFixExpand <15>         人臉遮罩擴展百分比（0–100），預設 15
  --faceFixFeather <16>        人臉遮罩羽化像素（0–64），預設 16
  --temporal <motion>          時域去拖影（Temporal Latent Upscaler）單鏡修復；僅 T-008 Step4 第 9 項判出殘影／拖影／鬼影或動作過快變形時，由 shotQueue --temporal 觸發（抽卡單鏡一采，不可與二采／超分／首尾幀同用）；motion：auto_adaptive_4x（預設）｜auto_adaptive_3x｜auto_adaptive_2x｜full_2x｜full_3x｜full_4x
  --temporalSteps <2>          時域去拖影重採樣步數（1 或 2），預設 2
  --temporalModel <stem>       時域去拖影模型（/api/models 的 temporalUpscalers 分類；預設取含 desmear 的模型）
  --noAutoAudit                生成完成後不自動執行 T-008 證據準備（prepareAudit.py）
  --dryRun                     只輸出計畫與請求內容，不建立任務
  --allowMock                  允許 mock 模式（僅測試用）
  --help                       顯示本說明

時長規則：
  抽卡／試片／成片：前面分鏡各 15 秒（360 幀，對齊 17k+5 後為 362 幀／15.08 秒）；
  最後一鏡 = 總時長 − 15 × (分鏡數 − 1)，再對齊 17k+5（例如 61.1 秒、5 鏡 → 最後目標 1.1 秒 → 22 幀／0.92 秒）。
  二采／二采+超分／超分：不需要時長，若提供也會忽略。

資料夾規則：
  支援兩種素材結構：
  1. 傳統平面：A.txt／A.md、B.txt／B.md…、NP.txt／NP.md、1.PNG、1.MP3… 都在同一資料夾。
  2. telaAssets 結構：<telaAssets>/prompts/（A-E、NP）＋ <telaAssets>/refs/（1.PNG…）；
     也可直接指向專案根目錄或 prompts/（會自動找同層 refs/）。
  A.txt／A.md、B.txt／B.md、C.txt／C.md… → 分鏡 1、2、3… 的正向提示詞
  NP.txt／NP.md                           → 反向提示詞
  1.PNG、1.MP3、2.PNG、2.MP3…            → 參考素材，依數字排序上傳為 refs
  refmods 一律清空為 []

素材完整性檢查：
  生成前檢查分鏡提示詞、NP 反向提示詞、refs 參考素材與模型／LoRA。
  若缺失，會列出缺失項目與 T-004（assetExtraction.md）可用的資產提示詞並停止等待確認；
  使用者同意後加 --generateMissing 重跑，即以 Tela H3-Image 依 T-004 提示詞生成缺失參考圖
  （存為 refs/t003_<資產ID>.png；NP 缺失則以 T-004 負面詞合併寫入 np.txt），再繼續生成。

人臉修復（facefix）：
  只准修 T-008 審計判出有問題的分鏡，必須用 --plan <subShotPlan.json> 指定（無 --plan 直接拒絕）；
  每個分鏡（計畫 item）必須嚴格少於 60 秒（<1440 幀 @24fps），等於或超過 60 秒直接報錯拒絕。
  流程：切出該鏡 → /api/face-mask 掃描 → facefix 局部重繪 → subShotConcat 替回原成片（其餘畫面與原音軌保留）。
  已停用整片人臉修復、自動切段拼接及生成指令 --faceFix 自動整片修臉。

時域去拖影（Temporal Latent Upscaler，僅 T-008 審計後的單鏡修復）：
  預設關閉，不是抽卡／一采／二采／超分的常規階段。只有 T-008 Step4 第 9 項判出某分鏡有殘影／拖影／鬼影
  或動作過快變形時，才由 T-008 自動單鏡修復腳本或 shotQueue --stage first --code X --force --temporal <motion>
  對該分鏡重抽（一采 Ref2VA，不帶前後幀錨點；不可與二采／超分／空間放大／canvas／facefix 同用）。
  模型在 /api/models 的 temporalUpscalers（D:/models/h3_temporal_models/），與空間放大模型不同。
  修完後 shotQueue 會封存舊審計、重跑 prepareAudit.py 證據準備，必須重跑 T-008 複審 PASS。

分階段流程（Gate）：
  一采（抽卡）→ T-008 審計 → 修復（單鏡重抽／人臉修復）→ 複審 PASS
  → 二采（--source <修復後成片>）→ T-008 審計 → 修復 → 複審 PASS
  → 超分（--source <二采修復後成片>）→ T-008 審計。
  「成片」（一采+二采+超分）只在已通過前置檢查且無需修復時使用。

自動 T-008：
  生成完成並保存專案產物後，自動呼叫 T-telaPipeline/scripts/prepareAudit.py 準備逐幀審計證據；
  可用 --noAutoAudit 關閉。

專案輸出：
  新目錄結構（同一產品不同視頻分支）：<repo>/<分支目錄>/T-00x/telaAssets，例如
  E:/projects/kuFeiShaCharger/alienScience60s/T-006/telaAssets；完成後成片與分鏡影片複製到
  <分支目錄>/T-007/（例如 alienScience60s/T-007/），並產生可播放完整成片與所有分鏡的
  T-007-report-<jobId>.html 與 report.html。
  舊目錄結構（<專案>/videos/T-006/telaAssets）仍支援，產物存到 <專案>/videos/T-007/。

GitHub 私有倉庫：
  使用本機同一 GitHub 帳戶的認證（gh auth login 或 git 認證）；每次執行會先 fetch／pull 最新內容，
  再掃描素材並上傳到本機 Tela。若資產使用 Git LFS，會自動執行 git lfs pull。

範例：
  node T-telaPipeline/scripts/telaGenerate.mjs 抽卡 --repo https://github.com/owner/repo --subdir "第1集" --aspect 9:16 --duration 45
  node T-telaPipeline/scripts/telaGenerate.mjs 試片 --repo owner/repo --subdir "第1集" --scene action --duration 30
  node T-telaPipeline/scripts/telaGenerate.mjs 成片 --repo owner/repo --subdir "第1集" --duration 60
  node T-telaPipeline/scripts/telaGenerate.mjs 二采 --repo owner/repo --subdir "第1集" --source <jobId或影片路徑>
  node T-telaPipeline/scripts/telaGenerate.mjs 二采+超分 --repo owner/repo --subdir "第1集" --source <jobId或影片路徑>
  node T-telaPipeline/scripts/telaGenerate.mjs 超分 --repo owner/repo --subdir "第1集" --source <jobId或影片路徑>
`;
}

function parseArgs(argv) {
  const args = [...argv];
  const commandRaw = args.shift();
  const opts = { pollMs: 3000 };
  const positional = [];
  while (args.length) {
    const arg = args.shift();
    if (arg === '--') continue;
    if (!arg.startsWith('--')) {
      positional.push(arg);
      continue;
    }
    let key;
    let value;
    const eq = arg.indexOf('=');
    if (eq >= 0) {
      key = arg.slice(2, eq);
      value = arg.slice(eq + 1);
    } else {
      key = arg.slice(2);
    }
    key = key.replace(/-([a-z])/g, (_, char) => char.toUpperCase());
    if (key === 'help' || key === 'h') {
      opts.help = true;
      continue;
    }
    if (['dryRun', 'allowMock', 'generateMissing', 'faceFix', 'noAutoAudit'].includes(key)) {
      opts[key] = value === undefined ? true : value !== 'false';
      continue;
    }
    if (value === undefined) {
      value = args.shift();
      if (value === undefined) throw new Error(`選項 --${key} 缺少值`);
    }
    opts[key] = value;
  }
  return { commandRaw, opts, positional };
}

function numberOption(value, name, { min = -Infinity, max = Infinity, integer = false } = {}) {
  const number = Number(value);
  if (!Number.isFinite(number) || number < min || number > max || (integer && !Number.isSafeInteger(number))) {
    throw new Error(`選項 ${name} 無效：${value}`);
  }
  return number;
}

function normalizeScene(value) {
  const text = String(value ?? 'balanced').trim().toLowerCase();
  if (['balanced', '均衡', '默认均衡', '默認均衡', '默认', '默認'].includes(text)) return 'balanced';
  if (['action', '武戏', '武戲'].includes(text)) return 'action';
  throw new Error(`未知預設場景「${value}」，可用 balanced（均衡）或 action（武戏）`);
}

function normalizeAspect(value) {
  const text = String(value ?? DEFAULTS.aspect).trim().replace(/[xX×]/g, ':');
  const match = /^(\d+):(\d+)$/.exec(text);
  if (!match || Number(match[1]) <= 0 || Number(match[2]) <= 0) {
    throw new Error(`畫幅比例無效：${value}（例如 16:9、9:16、1:1）`);
  }
  return `${Number(match[1])}:${Number(match[2])}`;
}

function looksLikeGitHubUrl(value) {
  return /^(?:https?:\/\/(?:www\.)?github\.com\/|git@github\.com:|(?:www\.)?github\.com\/)/i.test(String(value).trim());
}

function parseGitHubSpec(spec) {
  const text = String(spec).trim();
  let match;
  let owner;
  let repo;
  let branch;
  let subdir;
  // 支援 https://github.com/owner/repo/tree/<分支>/<目錄>（例如 /tree/main/alienScience60s）
  if ((match = /^https?:\/\/(?:www\.)?github\.com\/([^/\s]+)\/([^/\s#?]+?)(?:\.git)?(?:\/tree\/([^/\s]+)(?:\/([^#?]+?))?)?\/?$/i.exec(text))) {
    [, owner, repo, branch, subdir] = match;
  } else if ((match = /^git@github\.com:([^/\s]+)\/([^/\s]+?)(?:\.git)?$/i.exec(text))) {
    [, owner, repo] = match;
  } else if ((match = /^(?:www\.)?github\.com\/([^/\s]+)\/([^/\s#?]+?)(?:\.git)?(?:\/tree\/([^/\s]+)(?:\/([^#?]+?))?)?\/?$/i.exec(text))) {
    [, owner, repo, branch, subdir] = match;
  } else if ((match = /^([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+?)(?:\.git)?$/.exec(text))) {
    [, owner, repo] = match;
  }
  if (!owner || !repo) {
    throw new Error(`無效的 GitHub 倉庫：${spec}（可用 https://github.com/owner/repo 或 owner/repo）`);
  }
  repo = repo.replace(/\.git$/i, '');
  const cleanSubdir = subdir ? decodeURIComponent(subdir).replace(/[\\/]+$/, '') : undefined;
  return {
    owner,
    repo,
    fullName: `${owner}/${repo}`,
    cloneUrl: `https://github.com/${owner}/${repo}.git`,
    branch: branch || undefined,
    subdir: cleanSubdir,
  };
}

function runGit(args, cwd, label) {
  const result = spawnSync('git', args, { cwd, encoding: 'utf8', windowsHide: true });
  if (result.error) throw new Error(`${label}失敗：${result.error.message}`);
  if (result.status !== 0) {
    const message = (result.stderr || result.stdout || `git 退出碼 ${result.status}`).trim();
    throw new Error(`${label}失敗：${message}`);
  }
  return (result.stdout || '').trim();
}

function isGhAuthenticated() {
  const result = spawnSync('gh', ['auth', 'status'], { encoding: 'utf8', windowsHide: true });
  return result.status === 0;
}

async function hasPromptFiles(dir) {
  try {
    const entries = await readdir(dir, { withFileTypes: true });
    return entries.some(entry => entry.isFile()
      && PROMPT_EXTENSIONS.has(extname(entry.name).toLowerCase())
      && /^[A-Za-z]$/.test(basename(entry.name, extname(entry.name))));
  } catch {
    return false;
  }
}

// 是否為 telaAssets 結構（prompts/ + refs/；即使提示詞暫時缺失也視為結構，交由完整性檢查處理）
async function isTelaAssetsRoot(dir) {
  return existsSync(join(dir, 'prompts')) && existsSync(join(dir, 'refs'));
}

// 解析素材結構：支援平面資料夾、telaAssets（prompts/＋refs/）、prompts/ 同層 refs/、或專案根目錄
async function resolveMaterialLayout(folder) {
  const root = resolve(folder);
  if (!existsSync(root)) throw new Error(`素材資料夾不存在：${root}`);
  if (await isTelaAssetsRoot(root)) {
    return { promptsDir: join(root, 'prompts'), refsDir: join(root, 'refs'), baseDir: root };
  }
  if (await hasPromptFiles(root)) {
    const siblingRefs = join(dirname(root), 'refs');
    if (existsSync(siblingRefs) && basename(root).toLowerCase() === 'prompts') {
      return { promptsDir: root, refsDir: siblingRefs, baseDir: dirname(root) };
    }
    return { promptsDir: root, refsDir: root, baseDir: root };
  }
  if (existsSync(join(root, 'prompts'))) {
    const refsDir = existsSync(join(root, 'refs')) ? join(root, 'refs') : root;
    return { promptsDir: join(root, 'prompts'), refsDir, baseDir: root };
  }
  const detected = await detectMaterialFolder(root);
  if (resolve(detected) !== root) return resolveMaterialLayout(detected);
  throw new Error(`素材資料夾 ${root} 找不到 A.txt／B.txt… 提示詞（支援平面或 prompts/＋refs/ 結構）`);
}

// 在專案或倉庫中自動尋找唯一素材資料夾（平面或 telaAssets 結構）
async function detectMaterialFolder(root) {
  if (await hasPromptFiles(root)) return root;
  if (await isTelaAssetsRoot(root)) return root;
  const candidates = [];
  const queue = [{ dir: root, depth: 0 }];
  while (queue.length) {
    const { dir, depth } = queue.shift();
    if (depth >= 5) continue;
    const entries = await readdir(dir, { withFileTypes: true }).catch(() => []);
    for (const entry of entries) {
      if (!entry.isDirectory()) continue;
      // 跳過版本備份與快取目錄，避免把 versions/roundN 的提示詞備份誤判成素材資料夾
      if (['.git', 'node_modules', 'versions', 'rounds', '__pycache__', 'dist'].includes(entry.name)) continue;
      const sub = join(dir, entry.name);
      if (await isTelaAssetsRoot(sub)) {
        candidates.push(sub);
        continue;
      }
      if (await hasPromptFiles(sub)) {
        // 若 sub 是 prompts 且同層有 refs，交由父層 telaAssets 作為候選，避免重複
        if (basename(sub).toLowerCase() === 'prompts' && existsSync(join(dir, 'refs'))) continue;
        candidates.push(sub);
      }
      queue.push({ dir: sub, depth: depth + 1 });
    }
  }
  if (candidates.length === 1) return candidates[0];
  if (candidates.length > 1) {
    const list = candidates.map(candidate => candidate.slice(root.length).replace(/^[\\/]/, '')).join('、');
    throw new Error(`倉庫內找到多個素材資料夾（${list}），請用 --subdir 指定`);
  }
  return root;
}

// 拉取 GitHub 私有／公開倉庫最新內容，回傳本機素材資料夾
async function syncGitHubRepo(opts) {
  const parsed = parseGitHubSpec(opts.repo);
  // 預設直接使用 E:/projects/<repo>（與提示詞來源同一專案目錄），避免產物與素材分散
  const repoDir = opts.repoDir
    ? join(resolve(process.cwd(), opts.repoDir), `${parsed.owner}__${parsed.repo}`)
    : join(PROJECTS_ROOT, parsed.repo);
  const hasGitDir = existsSync(join(repoDir, '.git'));
  if (existsSync(repoDir) && !hasGitDir) {
    throw new Error(`本機快取目錄存在但不是 git 倉庫：${repoDir}，請先移除或改用 --repoDir`);
  }
  if (hasGitDir) {
    console.error(`[github] 更新倉庫 ${parsed.fullName}（整個專案）...`);
    runGit(['-C', repoDir, 'fetch', '--prune'], projectRoot, 'GitHub fetch');
    const branch = parsed.branch;
    // URL 指定 /tree/<分支>/... 時先切到該分支再拉取；否則拉取目前分支
    if (branch) {
      const remoteCheck = spawnSync('git', ['-C', repoDir, 'rev-parse', '--verify', `origin/${branch}`], { encoding: 'utf8', windowsHide: true });
      if (remoteCheck.status === 0) {
        const current = spawnSync('git', ['-C', repoDir, 'symbolic-ref', '--short', 'HEAD'], { encoding: 'utf8', windowsHide: true }).stdout?.trim();
        if (current !== branch) runGit(['-C', repoDir, 'checkout', branch], projectRoot, 'GitHub checkout');
        runGit(['-C', repoDir, 'pull', '--ff-only', 'origin', branch], projectRoot, 'GitHub pull');
      } else {
        runGit(['-C', repoDir, 'pull', '--ff-only'], projectRoot, 'GitHub pull');
      }
    } else {
      runGit(['-C', repoDir, 'pull', '--ff-only'], projectRoot, 'GitHub pull');
    }
  } else {
    console.error(`[github] 複製倉庫 ${parsed.fullName} ...`);
    await mkdir(dirname(repoDir), { recursive: true });
    let cloned = false;
    if (isGhAuthenticated()) {
      const ghResult = spawnSync('gh', ['repo', 'clone', parsed.fullName, repoDir], { encoding: 'utf8', windowsHide: true });
      cloned = !ghResult.error && ghResult.status === 0;
      if (!cloned) console.error('[github] gh repo clone 失敗，改用 git clone ...');
    }
    if (!cloned) {
      const cloneResult = spawnSync('git', ['clone', '--depth', '1', parsed.cloneUrl, repoDir], { encoding: 'utf8', windowsHide: true });
      if (cloneResult.error) throw new Error(`GitHub clone 失敗：${cloneResult.error.message}`);
      if (cloneResult.status !== 0) {
        const message = (cloneResult.stderr || cloneResult.stdout || `git 退出碼 ${cloneResult.status}`).trim();
        throw new Error(`GitHub clone 失敗：${message}\n若為私有倉庫，請先在本機以同一 GitHub 帳戶執行 gh auth login，或設定 git 認證`);
      }
    }
  }
  // 若倉庫使用 Git LFS，先拉取實際資產
  try {
    const lfsList = spawnSync('git', ['-C', repoDir, 'lfs', 'ls-files'], { encoding: 'utf8', windowsHide: true });
    if (lfsList.status === 0 && (lfsList.stdout || '').trim()) {
      console.error('[github] 偵測到 Git LFS 檔案，正在拉取 ...');
      runGit(['-C', repoDir, 'lfs', 'pull'], projectRoot, 'Git LFS pull');
    }
  } catch (error) {
    console.warn(`[warn] Git LFS 拉取失敗：${error.message}`);
  }
  let folder;
  if (opts.subdir) {
    const candidate = resolve(repoDir, opts.subdir);
    const rootPrefix = repoDir.endsWith(sep) ? repoDir : repoDir + sep;
    if (candidate !== repoDir && !candidate.startsWith(rootPrefix)) {
      throw new Error(`--subdir 不可超出倉庫目錄：${opts.subdir}`);
    }
    folder = candidate;
  } else {
    folder = await detectMaterialFolder(repoDir);
  }
  if (!existsSync(folder)) throw new Error(`GitHub 倉庫內找不到素材資料夾：${folder}`);
  console.error(`[github] 素材資料夾：${folder}`);
  // 分支目錄（例如 alienScience60s）作為輸出根，T-007 產物存到 <分支目錄>/T-007
  const branchDir = findBranchRootFromPath(folder) ?? (opts.subdir ? resolve(repoDir, String(opts.subdir).split(/[\\/]/)[0]) : undefined);
  if (branchDir) console.error(`[github] 分支目錄（輸出根）：${branchDir}`);
  return { folder, branchDir };
}

function normalizeOptions(raw, command, positional) {
  const scene = normalizeScene(raw.scene);
  const aspect = normalizeAspect(raw.aspect);
  const mp = numberOption(raw.mp ?? DEFAULTS.mp, '--mp', { min: 0.1, max: 4 });
  const secondPassMp = numberOption(raw.secondPassMp ?? DEFAULTS.secondPassMp, '--secondPassMp', { min: 0.1, max: 4 });
  // 二采降噪可選覆寫（未指定時沿用場景預設：balanced 0.7／action 0.75）
  const secondPassDenoise = raw.secondPassDenoise !== undefined
    ? numberOption(raw.secondPassDenoise, '--secondPassDenoise', { min: 0, max: 1 })
    : undefined;
  const shotSeconds = numberOption(raw.shotSeconds ?? DEFAULTS.shotSeconds, '--shotSeconds', { min: 0.2 });
  const isGeneration = ['draw', 'test', 'final'].includes(command);
  // 抽卡／試片／成片必須提供總時長；二采／二采+超分／超分忽略時長
  let duration;
  if (isGeneration) {
    if (raw.duration === undefined) {
      throw new Error('缺少時長：抽卡／試片／成片需要提供總時長（秒），例如 --duration 30');
    }
    duration = numberOption(raw.duration, '--duration', { min: 0.2 });
  }
  let audioMode = String(raw.audio ?? DEFAULTS.audioMode);
  if (!['generate', 'forced', 'none'].includes(audioMode)) {
    // 方法層（TTS-first）：允許自訂 WAV 作外部驅動配音，可帶引擎原生對話鎖窗 :<start>-<end>（s／ms）
    const m = /^(.*):(\d+(?:\.\d+)?(?:s|ms))-(\d+(?:\.\d+)?(?:s|ms))$/i.exec(audioMode);
    const rawAudioPath = m ? m[1] : audioMode;
    if (!rawAudioPath.trim()) throw new Error(`選項 --audio 無效：${audioMode}（可用 generate／forced／none 或 WAV 路徑[:start-end]）`);
    const audioPath = resolve(process.cwd(), rawAudioPath);
    if (!existsSync(audioPath)) throw new Error(`--audio 找不到自訂配音檔：${audioPath}`);
    if (extname(audioPath).toLowerCase() !== '.wav') throw new Error(`--audio 自訂配音只接受 WAV：${audioPath}`);
    audioMode = `${audioPath}${m ? `:${m[2]}-${m[3]}` : ''}`;
    console.log(`[plan] 外部配音驅動（方法層 TTS-first）：${audioMode}`);
  }
  // FL2VA 已移除：明確拒絕舊參數，避免誤用造成人物嚴重漂移
  if (raw.fl2va !== undefined || String(raw.mode ?? '').toLowerCase() === 'fl2va') {
    throw new Error('FL2VA 模式已移除（人物會嚴重漂移）：請改用 Ref2VA（--promptFile 單鏡重抽或 --onlyShot 整段重抽）');
  }
  const pollMs = numberOption(raw.pollMs ?? 3000, '--pollMs', { min: 200 });
  const upscalerModel = String(raw.upscalerModel ?? DEFAULTS.upscaler.model);
  // 文件夾路徑所有指令必填；生成指令可用位置參數提供，後處理指令位置參數為來源
  const folderRaw = raw.folder ?? (isGeneration ? positional[0] : undefined);
  // 支援以 GitHub 倉庫 URL 取代本機資料夾；也可用 --repo 指定 owner/repo
  const repoRaw = raw.repo ?? (folderRaw && looksLikeGitHubUrl(folderRaw) ? folderRaw : undefined);
  let folder;
  let subdir;
  if (repoRaw) {
    // 支援 GitHub /tree/<分支>/<目錄> URL：目錄自動成為 subdir，並拉取整個專案
    const repoSpec = parseGitHubSpec(repoRaw);
    subdir = raw.subdir ?? repoSpec.subdir ?? (raw.folder && raw.folder !== repoRaw ? String(raw.folder) : undefined);
  } else if (folderRaw) {
    folder = resolve(process.cwd(), folderRaw);
  } else if (command !== 'faceFix') {
    throw new Error('缺少文件夾路徑：所有指令都需要提供素材資料夾（--folder）或 GitHub 倉庫（--repo）');
  }
  const sourceRaw = raw.source ?? (!isGeneration ? positional[0] : undefined);
  // 局部重抽：只生成指定分鏡段（1 起算）與首幀圖（上一段尾幀）
  let onlyShots;
  if (raw.onlyShot !== undefined) {
    onlyShots = String(raw.onlyShot).split(',').map(item => Number(item.trim())).filter(n => Number.isInteger(n) && n >= 1);
    if (!onlyShots.length) throw new Error(`選項 --onlyShot 無效：${raw.onlyShot}（例：2 或 2,3）`);
  }
  const firstFrame = raw.firstFrame ? resolve(process.cwd(), String(raw.firstFrame)) : undefined;
  if (firstFrame && !existsSync(firstFrame)) throw new Error(`--firstFrame 找不到圖片：${firstFrame}`);
  // 單鏡重抽：指定提示詞檔與反向提示詞檔（該分鏡的 [Shot N] 提示詞）
  const promptFile = raw.promptFile ? resolve(process.cwd(), String(raw.promptFile)) : undefined;
  if (promptFile && !existsSync(promptFile)) throw new Error(`--promptFile 找不到檔案：${promptFile}`);
  const negativePromptFile = raw.negativePromptFile ? resolve(process.cwd(), String(raw.negativePromptFile)) : undefined;
  if (negativePromptFile && !existsSync(negativePromptFile)) throw new Error(`--negativePromptFile 找不到檔案：${negativePromptFile}`);
  // 分段 storyboard：一個 job 內含多個分鏡（A1→鏡1、A2→鏡2…），由 --shotsFile JSON 指定每鏡提示詞／幀數
  const shotsFile = raw.shotsFile ? resolve(process.cwd(), String(raw.shotsFile)) : undefined;
  if (shotsFile && !existsSync(shotsFile)) throw new Error(`--shotsFile 找不到檔案：${shotsFile}`);
  if (shotsFile && promptFile) throw new Error('--shotsFile 與 --promptFile 不可同時使用（整段 storyboard vs 單鏡重抽）');
  // 單鏡模式參考圖覆蓋（分段參考圖預算 ≤9 張；依段內 <Picture 1..K> 順序）
  let refsList;
  if (raw.refs !== undefined) {
    refsList = String(raw.refs).split(',').map((item) => item.trim()).filter(Boolean).map((item) => resolve(process.cwd(), item));
    if (!refsList.length) throw new Error('--refs 不可為空');
    assertRefBudget(refsList, '--refs');
    for (const item of refsList) if (!existsSync(item)) throw new Error(`--refs 找不到檔案：${item}`);
  }
  // 尾幀引導（可選；Ref2VA 鏡頭內動作引導用）
  const lastFrame = raw.lastFrame ? resolve(process.cwd(), String(raw.lastFrame)) : undefined;
  if (lastFrame && !existsSync(lastFrame)) throw new Error(`--lastFrame 找不到圖片：${lastFrame}`);
  // 人臉修復：指定單鏡計畫（只修有問題分鏡再合成）
  const faceFixPlan = raw.plan ? resolve(process.cwd(), String(raw.plan)) : undefined;
  if (faceFixPlan && !existsSync(faceFixPlan)) throw new Error(`--plan 找不到檔案：${faceFixPlan}`);
  // 時域去拖影（Temporal Latent Upscaler）：僅 T-008 審計判出殘影／動作變形時的單鏡修復，預設關閉
  let temporal;
  if (raw.temporal !== undefined) {
    const motion = raw.temporal === true ? DEFAULTS.temporal.motion : String(raw.temporal);
    if (!TEMPORAL_MOTIONS.includes(motion)) {
      throw new Error(`--temporal 無效：${motion}（可用：${TEMPORAL_MOTIONS.join('／')}）`);
    }
    const steps = raw.temporalSteps !== undefined
      ? numberOption(raw.temporalSteps, '--temporalSteps', { min: 1, max: 2, integer: true })
      : DEFAULTS.temporal.steps;
    temporal = { motion, steps, ...(raw.temporalModel ? { model: String(raw.temporalModel) } : {}) };
  }
  return {
    scene,
    aspect,
    mp,
    secondPassMp,
    secondPassDenoise,
    shotSeconds,
    duration,
    audioMode,
    pollMs,
    upscalerModel,
    folder,
    repo: repoRaw ? String(repoRaw) : undefined,
    subdir: subdir ? String(subdir) : undefined,
    repoDir: raw.repoDir ? resolve(process.cwd(), raw.repoDir) : undefined,
    projectDir: raw.projectDir ? resolve(process.cwd(), raw.projectDir) : undefined,
    source: sourceRaw,
    onlyShots,
    firstFrame,
    lastFrame,
    promptFile,
    negativePromptFile,
    shotsFile,
    refsList,
    faceFixPlan,
    // 素材缺失時，已獲使用者同意以 T-004 提示詞生成缺失素材
    generateMissing: Boolean(raw.generateMissing),
    generateAssets: raw.generateAssets
      ? String(raw.generateAssets).split(',').map(item => item.trim()).filter(Boolean)
      : undefined,
    // 高清修臉參數
    faceFix: Boolean(raw.faceFix),
    faceFixStrength: raw.faceFixStrength !== undefined
      ? numberOption(raw.faceFixStrength, '--faceFixStrength', { min: 0.01, max: 1 })
      : DEFAULTS.faceFix.strength,
    faceFixPrompt: raw.faceFixPrompt ? String(raw.faceFixPrompt) : DEFAULTS.faceFix.prompt,
    faceFixSteps: raw.faceFixSteps !== undefined
      ? numberOption(raw.faceFixSteps, '--faceFixSteps', { min: 1, max: 100, integer: true })
      : undefined,
    faceFixSampler: raw.faceFixSampler ? String(raw.faceFixSampler) : undefined,
    faceFixExpand: raw.faceFixExpand !== undefined
      ? numberOption(raw.faceFixExpand, '--faceFixExpand', { min: 0, max: 100, integer: true })
      : DEFAULTS.faceFix.expand,
    faceFixFeather: raw.faceFixFeather !== undefined
      ? numberOption(raw.faceFixFeather, '--faceFixFeather', { min: 0, max: 64, integer: true })
      : DEFAULTS.faceFix.feather,
    // 時域去拖影（T-008 單鏡修復；undefined = 關閉）
    temporal,
    // 生成完成後自動執行 T-008 證據準備（預設開啟）
    autoAudit: raw.noAutoAudit ? false : true,
    // 2027-01-02 用戶定：提交 TELA job 後即回（唔守住個 turn 等生成）；生成完成由 continueWatch 原對話發「继续」
    queueOnly: Boolean(raw['queue-only'] || raw.queueOnly),
    dryRun: Boolean(raw.dryRun),
    allowMock: Boolean(raw.allowMock),
    url: raw.url ? String(raw.url).replace(/\/$/, '') : DEFAULT_URL,
  };
}

async function apiJson(baseUrl, path, init = {}) {
  const target = `${baseUrl}${path}`;
  const retrySubmit = path === '/api/jobs' && String(init.method || 'GET').toUpperCase() === 'POST';
  const maxAttempts = retrySubmit ? 8 : 1;
  let lastError;
  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    let response;
    try {
      response = await fetch(target, {
        ...init,
        signal: init.signal ?? AbortSignal.timeout(300_000),
      });
    } catch (error) {
      throw new Error(`無法連接 Tela WebUI（${target}）：${error.message}`);
    }
    const text = await response.text();
    let body;
    try {
      body = text ? JSON.parse(text) : undefined;
    } catch {
      body = text;
    }
    if (response.ok) return body;
    const message = body && typeof body === 'object' && typeof body.message === 'string'
      ? body.message : `HTTP ${response.status}`;
    lastError = new Error(`API ${path} 失敗：${message}`);
    const transientPersist = retrySubmit && /EPERM|EBUSY|EACCES|Could not persist job history|persist job history|rename .*jobs\.json/i.test(message);
    if (!transientPersist || attempt === maxAttempts - 1) throw lastError;
    // TELA server 寫 jobs.json 偶發 Windows rename EPERM：POST /api/jobs 退避重試，唔好直接當任務失敗
    await new Promise((resolveDelay) => setTimeout(resolveDelay, Math.min(1500, 150 * 2 ** attempt)));
  }
  throw lastError;
}

async function tryHealth(baseUrl) {
  try {
    return await apiJson(baseUrl, '/api/health');
  } catch {
    return undefined;
  }
}

// 服務未啟動時自動啟動（優先使用已建置的 server/dist）
async function ensureServer(baseUrl, allowMock) {
  let health = await tryHealth(baseUrl);
  if (!health) {
    let parsed;
    try {
      parsed = new URL(baseUrl);
    } catch {
      throw new Error(`Tela WebUI URL 無效：${baseUrl}`);
    }
    if (!['127.0.0.1', 'localhost'].includes(parsed.hostname)) {
      throw new Error(`服務 ${baseUrl} 未啟動，且非本機位址，無法自動啟動`);
    }
    const port = parsed.port || '3002';
    console.error(`[server] 服務未啟動，正在自動啟動 Tela WebUI（PORT=${port}）...`);
    const serverEntry = join(projectRoot, 'server', 'dist', 'src', 'index.js');
    if (existsSync(serverEntry)) {
      const child = spawn(process.execPath, [serverEntry], {
        cwd: projectRoot,
        env: { ...process.env, PORT: port },
        detached: true,
        stdio: 'ignore',
        windowsHide: true,
      });
      child.unref();
    } else {
      const launcher = join(projectRoot, '启动 Tela WebUI.bat');
      if (!existsSync(launcher)) {
        throw new Error('找不到 server/dist/src/index.js 與「启动 Tela WebUI.bat」，請先建置或手動啟動 Tela WebUI');
      }
      const child = spawn('cmd.exe', ['/c', 'start', '', launcher], {
        cwd: projectRoot,
        detached: true,
        stdio: 'ignore',
        windowsHide: true,
      });
      child.unref();
    }
    for (let attempt = 0; attempt < 90; attempt++) {
      await sleep(1000);
      health = await tryHealth(baseUrl);
      if (health?.ok) break;
    }
    if (!health?.ok) throw new Error('Tela WebUI 啟動逾時，請檢查 data/launcher.stdout.log 或手動啟動服務');
  }
  if (!health.telaAvailable && !allowMock) {
    throw new Error('Tela 引擎不可用（telaAvailable=false，可能是 tela.exe 不存在或設定錯誤），已中止');
  }
  if (health.engineMode === 'mock' && !allowMock) {
    throw new Error('Tela 目前為 mock 模式，無法進行真實生成；請確認 tela.exe 與引擎模式設定');
  }
  console.error(`[server] Tela WebUI 就緒：${baseUrl}（tela ${health.telaVersion ?? '未知'}，engineMode=${health.engineMode}）`);
  return health;
}

function stemOf(path) {
  return basename(path).replace(/\.safetensors$/i, '');
}

function resolveModelAsset(models, category, target) {
  const list = models?.[category];
  if (!Array.isArray(list)) throw new Error(`模型分類 ${category} 不存在`);
  const want = target.toLowerCase();
  const hit = list.find(asset => stemOf(asset.absPath).toLowerCase() === want);
  if (!hit) {
    const available = list.map(asset => stemOf(asset.absPath)).join('、') || '（空）';
    throw new Error(`找不到模型 ${target}（分類 ${category}）。可用模型：${available}`);
  }
  return hit.absPath;
}

async function resolveDefaults(baseUrl) {
  const models = await apiJson(baseUrl, '/api/models');
  const paths = {
    checkpoint: resolveModelAsset(models, 'checkpoints', DEFAULTS.models.checkpoint),
    textEncoder: resolveModelAsset(models, 'textEncoders', DEFAULTS.models.textEncoder),
    videoVae: resolveModelAsset(models, 'videoVaes', DEFAULTS.models.videoVae),
    audioVae: resolveModelAsset(models, 'audioVaes', DEFAULTS.models.audioVae),
    latentUpscaler: resolveModelAsset(models, 'latentUpscalers', DEFAULTS.models.latentUpscaler),
  };
  const loras = DEFAULTS.loras.map(lora => ({
    absPath: resolveModelAsset(models, 'loras', lora.stem),
    strength: lora.strength,
    mode: lora.mode,
  }));
  return { paths, loras };
}

// 時域去拖影模型（/api/models 的 temporalUpscalers，目錄 h3_temporal_models）：僅在 --temporal 單鏡修復時解析，常規生成不碰
async function resolveTemporalUpscalerModel(baseUrl, target) {
  const models = await apiJson(baseUrl, '/api/models');
  const list = Array.isArray(models?.temporalUpscalers) ? models.temporalUpscalers : [];
  if (!list.length) {
    throw new Error('TELA 沒有可用的時域去拖影模型（/api/models temporalUpscalers 為空）：請確認 D:\\models\\h3_temporal_models 內有 minimax_h3_temporal_upscaler_4x_desmear_v3_bf16.safetensors');
  }
  if (target) return resolveModelAsset(models, 'temporalUpscalers', target);
  const preferred = list.find(asset => /desmear/i.test(stemOf(asset.absPath)))
    ?? list.find(asset => /temporal/i.test(stemOf(asset.absPath)))
    ?? list[0];
  return preferred.absPath;
}

function alignFrames(frames) {
  return 5 + 17 * Math.max(0, Math.round((frames - 5) / 17));
}

function secondsToAlignedFrames(seconds) {
  return alignFrames(seconds * 24);
}

function computeGridDimensions(aspect, megapixels) {
  if (aspect === '16:9' && megapixels === 2) return { width: 1920, height: 1088 };
  const [wide, high] = aspect.split(':').map(Number);
  const ratio = wide / high;
  const area = megapixels * 1_000_000;
  const grid = pixels => Math.max(1, Math.round(pixels / 32)) * 32;
  return {
    width: grid(Math.sqrt(area * ratio)),
    height: grid(Math.sqrt(area / ratio)),
  };
}

// 二采尺寸沿用一采畫幅比例並對齊 32px，避免比例不同造成裁切與人面變形
function computeSecondPassDimensions(firstWidth, firstHeight, megapixels) {
  const ratio = firstWidth / firstHeight;
  const area = megapixels * 1_000_000;
  const grid = pixels => Math.max(32, Math.round(pixels / 32) * 32);
  return {
    width: grid(Math.sqrt(area * ratio)),
    height: grid(Math.sqrt(area / ratio)),
  };
}

function probeVideo(absPath) {
  try {
    const output = execFileSync('ffprobe', [
      '-v', 'error',
      '-show_entries', 'stream=codec_type,width,height,nb_frames:format=duration',
      '-of', 'json',
      absPath,
    ], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
    const data = JSON.parse(output);
    const streams = data.streams ?? [];
    const video = streams.find(stream => stream.codec_type === 'video');
    const audio = streams.find(stream => stream.codec_type === 'audio');
    const width = Number(video?.width) || 0;
    const height = Number(video?.height) || 0;
    const duration = Number(data.format?.duration) || 0;
    let frames = Number(video?.nb_frames) || 0;
    if (!frames && duration > 0) frames = Math.round(duration * 24);
    return { width, height, frames, duration, hasAudio: Boolean(audio) };
  } catch (error) {
    return { width: 0, height: 0, frames: 0, duration: 0, hasAudio: false, error: error.message };
  }
}

function leadingNumber(stem) {
  const match = /^(\d+)/.exec(stem);
  return match ? Number(match[1]) : undefined;
}

async function scanFolder(folder, refsDir = folder) {
  if (!existsSync(folder)) throw new Error(`素材資料夾不存在：${folder}`);
  if (!existsSync(refsDir)) throw new Error(`參考素材資料夾不存在：${refsDir}`);
  const entries = await readdir(folder, { withFileTypes: true });
  const promptFiles = new Map();
  let negativeFile;
  const media = [];
  for (const entry of entries) {
    if (!entry.isFile()) continue;
    const name = entry.name;
    const ext = extname(name).toLowerCase();
    const stem = basename(name, ext);
    if (PROMPT_EXTENSIONS.has(ext)) {
      if (/^[A-Za-z]$/.test(stem)) {
        const letter = stem.toUpperCase();
        if (promptFiles.has(letter)) {
          throw new Error(`提示詞字母 ${letter} 重複：${promptFiles.get(letter)} 與 ${name}`);
        }
        promptFiles.set(letter, name);
        continue;
      }
      if (stem.toLowerCase() === 'np') {
        if (negativeFile) throw new Error(`反向提示詞 NP 檔重複：${negativeFile} 與 ${name}`);
        negativeFile = name;
        continue;
      }
      continue;
    }
  }
  const mediaEntries = refsDir === folder ? entries : await readdir(refsDir, { withFileTypes: true });
  for (const entry of mediaEntries) {
    if (!entry.isFile()) continue;
    const name = entry.name;
    const ext = extname(name).toLowerCase();
    const stem = basename(name, ext);
    const kind = MEDIA_KINDS[ext];
    if (!kind) continue;
    const absPath = resolve(refsDir, name);
    // 檢查是否為未拉取的 Git LFS 指標檔
    try {
      const info = await stat(absPath);
      if (info.size < 1024) {
        const head = await readFile(absPath, 'utf8');
        if (head.startsWith('version https://git-lfs.github.com/spec/v1')) {
          throw new Error(`檔案 ${name} 是 Git LFS 指標檔，尚未拉取實際內容；請在倉庫執行 git lfs install && git lfs pull`);
        }
      }
    } catch (error) {
      if (error.message.includes('Git LFS')) throw error;
    }
    media.push({
      name,
      absPath,
      kind,
      number: leadingNumber(stem),
      stem,
    });
  }
  // 缺少提示詞時不再直接拋錯，交由素材完整性檢查列出缺失並詢問是否以 T-004 提示詞生成
  const sortedPromptEntries = [...promptFiles.entries()].sort(([left], [right]) => left.localeCompare(right));
  const shots = [];
  for (const [letter, filename] of sortedPromptEntries) {
    const text = (await readFile(join(folder, filename), 'utf8')).trim();
    if (!text) throw new Error(`提示詞檔 ${filename} 是空的`);
    shots.push({ letter, filename, prompt: text });
  }
  let negativePrompt;
  if (negativeFile) {
    negativePrompt = (await readFile(join(folder, negativeFile), 'utf8')).trim() || undefined;
  }
  const kindOrder = { image: 0, video: 1, audio: 2 };
  media.sort((left, right) => {
    const leftNumber = left.number ?? Number.POSITIVE_INFINITY;
    const rightNumber = right.number ?? Number.POSITIVE_INFINITY;
    if (leftNumber !== rightNumber) return leftNumber - rightNumber;
    if (kindOrder[left.kind] !== kindOrder[right.kind]) return kindOrder[left.kind] - kindOrder[right.kind];
    return left.name.localeCompare(right.name, undefined, { numeric: true });
  });
  return { shots, negativePrompt, media, negativeFile };
}

// 依 Tela 實際編號規則產生對應表：影片音軌先編號，再接獨立音訊
function buildRefMapping(media, audioMode) {
  const images = media.filter(item => item.kind === 'image');
  const videos = media.filter(item => item.kind === 'video');
  const audios = media.filter(item => item.kind === 'audio');
  const forcedAttach = audioMode === 'forced' && videos.length === 1 && audios.length === 1;
  const map = new Map();
  let picture = 0;
  let video = 0;
  let audio = 0;
  for (const image of images) {
    map.set(image.name, { kind: 'image', placeholders: [`<Picture ${++picture}>`] });
  }
  for (const videoItem of videos) {
    const probe = probeVideo(videoItem.absPath);
    const placeholders = [`<Video ${++video}>`];
    if (probe.hasAudio && !forcedAttach) placeholders.push(`<Audio ${++audio}>`);
    map.set(videoItem.name, { kind: 'video', hasAudio: probe.hasAudio, placeholders });
  }
  if (forcedAttach) {
    // 特殊情況：audio=forced 且只有一支影片＋一個獨立音訊時，獨立音訊會掛成影片音軌
    const videoName = videos[0].name;
    const audioName = audios[0].name;
    const videoEntry = map.get(videoName);
    videoEntry.placeholders = ['<Video 1>', '<Audio 1>'];
    map.set(audioName, { kind: 'audio', placeholders: ['<Audio 1>'], attachedToVideo: true });
  } else {
    for (const audioItem of audios) {
      map.set(audioItem.name, { kind: 'audio', placeholders: [`<Audio ${++audio}>`] });
    }
  }
  return { map, counts: { pictures: picture, videos: video, audios: audio } };
}

function formatMapping(media, mapping) {
  return media.map(item => {
    const entry = mapping.map.get(item.name);
    const placeholders = entry?.placeholders?.join(' + ') ?? '（無）';
    const note = item.kind === 'video' && entry?.hasAudio === false ? '（無音軌）' : '';
    return `  ${item.name.padEnd(24)} -> ${placeholders}${note}`;
  }).join('\n');
}

function validatePromptPlaceholders(prompts, mapping) {
  const maximum = { picture: 0, video: 0, audio: 0 };
  for (const entry of mapping.map.values()) {
    for (const placeholder of entry.placeholders) {
      const match = /^<(Picture|Video|Audio)\s+(\d+)>$/.exec(placeholder);
      if (match) {
        const type = match[1].toLowerCase();
        maximum[type] = Math.max(maximum[type], Number(match[2]));
      }
    }
  }
  const warnings = [];
  for (const item of prompts) {
    for (const match of item.text.matchAll(/<(Picture|Video|Audio)\s+(\d+)>/g)) {
      const type = match[1].toLowerCase();
      const index = Number(match[2]);
      if (index > (maximum[type] ?? 0)) {
        warnings.push(`${item.name} 引用了 ${match[0]}，但實際只有 ${maximum[type] ?? 0} 個 ${match[1]} 參考`);
      }
    }
  }
  return [...new Set(warnings)];
}

async function uploadMedia(baseUrl, absPath) {
  let blob;
  try {
    blob = await openAsBlob(absPath);
  } catch {
    blob = new Blob([await readFile(absPath)]);
  }
  const form = new FormData();
  form.append('file', blob, basename(absPath));
  let response;
  try {
    response = await fetch(`${baseUrl}/api/uploads`, {
      method: 'POST',
      body: form,
      signal: AbortSignal.timeout(600_000),
    });
  } catch (error) {
    throw new Error(`上傳 ${basename(absPath)} 失敗：${error.message}`);
  }
  const text = await response.text();
  let body;
  try {
    body = text ? JSON.parse(text) : undefined;
  } catch {
    body = text;
  }
  if (!response.ok) {
    throw new Error(`上傳 ${basename(absPath)} 失敗：${body?.message ?? text ?? response.status}`);
  }
  return body;
}

// 解析 T-004 assetExtraction.md 的資產提示詞（角色劇照／場景主視角／道具主視角與負面詞）
async function parseT003Prompts(projectDir) {
  const candidates = [
    projectDir && join(projectDir, 'T-004', 'assetExtraction.md'),
    projectDir && join(projectDir, 'videos', 'T-004', 'assetExtraction.md'),
  ].filter(Boolean);
  const file = candidates.find(candidate => existsSync(candidate));
  if (!file) return { file: null, assets: [], negatives: [] };
  const text = await readFile(file, 'utf8');
  const assets = [];
  const negatives = [];
  const lines = text.split(/\r?\n/);
  let current = null;
  let heading = null;
  let inCode = false;
  let buffer = [];
  for (const line of lines) {
    const trimmed = line.trim();
    const assetMatch = /^###\s+((?:PR|SC|C|P|A|AC)\d+)\s*[｜|]\s*(.+)$/.exec(trimmed);
    if (assetMatch) {
      const id = assetMatch[1];
      const kind = id.startsWith('SC') ? 'scene' : id.startsWith('C') ? 'character' : 'prop';
      current = { id, name: assetMatch[2].trim(), kind, prompts: {}, negatives: {} };
      assets.push(current);
      heading = null;
      inCode = false;
      continue;
    }
    if (/^##\s/.test(trimmed)) {
      current = null;
      heading = null;
      continue;
    }
    if (!current) continue;
    if (!inCode && /^####\s+/.test(trimmed)) {
      heading = trimmed.replace(/^####\s+/, '').trim();
      continue;
    }
    if (trimmed.startsWith('```')) {
      if (!inCode) {
        inCode = true;
        buffer = [];
      } else {
        inCode = false;
        const content = buffer.join('\n').trim();
        if (heading && content) {
          const langMatch = /（(CN|EN)）/.exec(heading);
          const lang = langMatch ? langMatch[1] : null;
          if (lang && /負面/.test(heading)) {
            current.negatives[lang] = content;
            negatives.push({ assetId: current.id, lang, content });
          } else if (lang) {
            current.prompts[heading] = current.prompts[heading] || {};
            current.prompts[heading][lang] = content;
          }
        }
        heading = null;
      }
      continue;
    }
    if (inCode) buffer.push(line);
  }
  // 每個資產挑選主要提示詞：角色用劇照、場景用主視角、道具用主視角或四宮格
  const simplified = assets.map(asset => {
    const entries = Object.entries(asset.prompts);
    const prefer = asset.kind === 'character' ? /劇照/ : asset.kind === 'scene' ? /主視角/ : /主視角|四宮格/;
    const found = entries.find(([name]) => prefer.test(name)) ?? entries[0];
    return {
      id: asset.id,
      name: asset.name,
      kind: asset.kind,
      heading: found ? found[0] : undefined,
      cn: found ? (found[1].CN || '') : '',
      en: found ? (found[1].EN || '') : '',
      negatives: asset.negatives,
    };
  });
  return { file, assets: simplified, negatives };
}

// 素材完整性檢查：回傳缺失清單與 T-004 可用資產提示詞
async function checkMaterialCompleteness({ scan, projectDir }) {
  const missing = [];
  if (!scan.shots.length) missing.push({ type: 'prompts', message: '缺少分鏡提示詞（A.txt／A.md、B.txt／B.md…）' });
  if (!scan.negativePrompt) missing.push({ type: 'negativePrompt', message: '缺少反向提示詞（NP.txt／NP.md）' });
  if (!scan.media.length) missing.push({ type: 'refs', message: '缺少參考素材（refs 內無圖片／影片／音訊）' });
  const t003 = await parseT003Prompts(projectDir);
  return { missing, t003 };
}

// 輸出素材缺失報告（含 T-004 可用提示詞摘要與 JSON），等待使用者確認
function reportMissingMaterials({ missing, t003 }) {
  console.log('[materials] 素材完整性檢查：發現缺失');
  for (const item of missing) console.log(`  - [${item.type}] ${item.message}`);
  if (t003.file) {
    console.log(`[materials] 找到 T-004 提示詞：${t003.file}（可用資產 ${t003.assets.length} 個）`);
    for (const asset of t003.assets.slice(0, 20)) {
      const text = (asset.en || asset.cn || '').replace(/\s+/g, ' ');
      console.log(`  - ${asset.id} ${asset.name}（${asset.kind}${asset.heading ? `／${asset.heading}` : ''}）：${text.slice(0, 120)}${text.length > 120 ? '…' : ''}`);
    }
  } else {
    console.log('[materials] 找不到 T-004 assetExtraction.md，無法以 T-004 提示詞生成缺失素材');
  }
  console.log(JSON.stringify({
    ok: false,
    needsUserConfirm: true,
    missing,
    t003Prompts: t003.assets.map(asset => ({
      id: asset.id,
      name: asset.name,
      kind: asset.kind,
      heading: asset.heading,
      promptEN: asset.en,
      promptCN: asset.cn,
    })),
  }, null, 2));
}

// 使用者同意後：以 Tela H3-Image 依 T-004 提示詞生成缺失參考圖，並補齊 NP 反向提示詞
async function generateMissingMaterials({ baseUrl, completeness, layout, opts }) {
  const { missing, t003 } = completeness;
  const generated = [];
  const needRefs = missing.some(item => item.type === 'refs');
  const needNegative = missing.some(item => item.type === 'negativePrompt');
  const { paths } = await resolveDefaults(baseUrl);
  if (needRefs) {
    if (!t003.assets.length) throw new Error('缺少 refs 且 T-004 沒有可用資產提示詞，無法生成');
    const wanted = opts.generateAssets?.length ? new Set(opts.generateAssets.map(item => item.toUpperCase())) : null;
    const targets = t003.assets.filter(asset => !wanted || wanted.has(asset.id.toUpperCase()));
    if (!targets.length) throw new Error(`--generateAssets 指定的資產不在 T-004 內：${opts.generateAssets.join('、')}`);
    const dims = computeGridDimensions(opts.aspect, 1.0);
    for (const asset of targets) {
      const prompt = (asset.en || asset.cn || '').trim();
      if (!prompt) continue;
      console.error(`[generateMissing] 以 T-004 提示詞生成 ${asset.id} ${asset.name} ...`);
      const request = {
        mode: 'H3-Image',
        prompt,
        width: dims.width,
        height: dims.height,
        frames: 1,
        checkpoint: paths.checkpoint,
        textEncoder: paths.textEncoder,
        imageVae: 'auto',
        loras: [],
        sampler: DEFAULTS.sampler.balanced,
        steps: DEFAULTS.steps.balanced,
        cfg: DEFAULTS.cfg,
        seed: -1,
        quant: DEFAULTS.quant,
        vramBudget: DEFAULTS.vramBudget,
        spark: DEFAULTS.spark,
        stepCache: DEFAULTS.stepCache,
      };
      const { job } = await apiJson(baseUrl, '/api/jobs', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(request),
      });
      console.log(`[generateMissing] 已建立生圖任務 ${job.id}（${asset.id}）`);
      const finished = await waitForJob(baseUrl, job.id, opts.pollMs);
      if (!finished.outputPath || !existsSync(finished.outputPath)) throw new Error(`生成 ${asset.id} 失敗：找不到輸出檔`);
      const targetName = `t003_${asset.id}.png`;
      copyFileSync(finished.outputPath, join(layout.refsDir, targetName));
      generated.push({ assetId: asset.id, name: asset.name, file: targetName, jobId: job.id });
      console.log(`[generateMissing] 已寫入 ${join(layout.refsDir, targetName)}`);
    }
  }
  if (needNegative && t003.negatives.length) {
    // 以 T-004 負面提示詞（優先 EN）合併寫入 np.txt
    const negatives = t003.negatives.filter(item => item.lang === 'EN').map(item => item.content);
    const merged = [...new Set(negatives.join(', ').split(/[,，]/).map(item => item.trim()).filter(Boolean))].join(', ');
    if (merged) {
      writeFileSync(join(layout.promptsDir, 'np.txt'), merged, 'utf8');
      generated.push({ type: 'negativePrompt', file: 'np.txt' });
      console.log(`[generateMissing] 已以 T-004 負面詞寫入 ${join(layout.promptsDir, 'np.txt')}`);
    }
  }
  return { generated };
}

// 掃描素材資料夾、產生分鏡與 refs，並輸出佔位符對應表
async function prepareMaterials({ baseUrl, folder, opts, upload }) {
  const layout = await resolveMaterialLayout(folder);
  let scan = await scanFolder(layout.promptsDir, layout.refsDir);
  // 素材完整性檢查：缺失時先報告並等待確認；已同意（--generateMissing）才以 T-004 提示詞生成
  const projectDirForCheck = opts.projectDir ?? resolveProjectRoot({ ...opts, folder: layout.promptsDir });
  const completeness = await checkMaterialCompleteness({ scan, projectDir: projectDirForCheck });
  if (completeness.missing.length) {
    if (!opts.generateMissing) {
      reportMissingMaterials(completeness);
      throw new Error('素材不完整：是否使用 T-004 提示詞生成缺失素材？確認後加 --generateMissing 重跑。');
    }
    console.log('[materials] 已獲同意（--generateMissing）：以 T-004 提示詞生成缺失素材 ...');
    await generateMissingMaterials({ baseUrl, completeness, layout, opts });
    scan = await scanFolder(layout.promptsDir, layout.refsDir);
    const remaining = (await checkMaterialCompleteness({ scan, projectDir: projectDirForCheck })).missing;
    if (remaining.length) {
      reportMissingMaterials({ missing: remaining, t003: completeness.t003 });
      throw new Error(`素材仍不完整：${remaining.map(item => item.message).join('；')}`);
    }
  }
  const mapping = buildRefMapping(scan.media, opts.audioMode);
  const warnings = validatePromptPlaceholders(
    [
      ...scan.shots.map(shot => ({ name: shot.filename, text: shot.prompt })),
      ...(scan.negativePrompt ? [{ name: scan.negativeFile ?? 'NP', text: scan.negativePrompt }] : []),
    ],
    mapping,
  );
  const mappingText = formatMapping(scan.media, mapping);
  console.log(`[materials] 提示詞資料夾：${layout.promptsDir}`);
  console.log(`[materials] 參考素材資料夾：${layout.refsDir}`);
  console.log(`[materials] 提示詞檔：${scan.shots.map(shot => `${shot.letter}=${shot.filename}`).join('、')}${scan.negativePrompt ? `；反向提示詞：${scan.negativeFile}` : '；無反向提示詞'}`);
  console.log(`[materials] refs 對應表（refmods 強制清空）：\n${mappingText || '  （無參考素材）'}`);
  if (warnings.length) {
    for (const warning of warnings) console.warn(`[warn] ${warning}`);
  }
  const refs = [];
  if (upload) {
    for (const item of scan.media) {
      console.error(`[upload] ${item.name} ...`);
      const uploaded = await uploadMedia(baseUrl, item.absPath);
      refs.push({ absPath: uploaded.absPath, kind: uploaded.kind });
    }
  } else {
    for (const item of scan.media) {
      refs.push({ absPath: item.absPath, kind: item.kind });
    }
  }
  const total = scan.shots.length;
  // 單鏡重抽（--promptFile）：不按 A–E 多段分配時長，交由呼叫端以 --duration 生成單一鏡頭
  const allShots = opts.promptFile
    ? [{ prompt: '', frames: secondsToAlignedFrames(opts.duration), seed: -1, chain: true }]
    : scan.shots.map((entry, index) => {
    const isLast = index === total - 1;
    // 前面分鏡固定 15.08 秒；最後一鏡 = 總時長 − 前面各鏡時長總和
    let seconds = opts.shotSeconds;
    if (isLast) {
      seconds = opts.duration - opts.shotSeconds * (total - 1);
      if (!(seconds > 0)) {
        throw new Error(`總時長 ${opts.duration} 秒不足以分配給 ${total} 個分鏡（前 ${total - 1} 鏡各 ${opts.shotSeconds} 秒）`);
      }
    }
    const frames = secondsToAlignedFrames(seconds);
    if (frames < 5) throw new Error(`分鏡 ${index + 1} 計算後的幀數小於 5（${seconds.toFixed(2)} 秒）`);
    return {
      prompt: entry.prompt,
      ...(scan.negativePrompt ? { promptNeg: scan.negativePrompt } : {}),
      frames,
      seed: -1,
      chain: true,
    };
  });
  // 局部重抽：只保留指定分鏡段（原分鏡編號 1 起算）；frames 仍按原分鏡位置計算（最後段用原總長）
  let shots = allShots;
  if (Array.isArray(opts.onlyShots) && opts.onlyShots.length) {
    const indices = [...new Set(opts.onlyShots)].sort((a, b) => a - b);
    for (const n of indices) {
      if (n < 1 || n > total) throw new Error(`--onlyShot ${n} 超出範圍（共 ${total} 個分鏡）`);
    }
    shots = indices.map((n, i) => ({ ...allShots[n - 1], chain: i > 0 }));
  }
  return {
    scan,
    mapping,
    mappingText,
    warnings,
    refs,
    shots,
    negativePrompt: scan.negativePrompt,
  };
}

// 解析一組參考素材路徑（支援字串或 {absPath|path|file}；相對路徑以 shotsFile 目錄為基準）
function normalizeShotRefPaths(rawRefs, baseDir, label) {
  if (rawRefs === undefined) return undefined;
  if (!Array.isArray(rawRefs)) throw new Error(`${label} 必須是陣列`);
  return rawRefs.map((entry) => {
    const raw = String(entry && typeof entry === 'object' ? entry.absPath ?? entry.path ?? entry.file ?? '' : entry).trim();
    if (!raw) return undefined;
    const abs = isAbsolute(raw) ? raw : resolve(baseDir, raw);
    if (!existsSync(abs)) throw new Error(`${label} 找不到參考素材：${abs}`);
    return abs;
  }).filter(Boolean);
}

// 讀取分段 storyboard 計畫 JSON（由 T-007 shotQueue.mjs 產生）：一個 job 多分鏡，每鏡含 prompt／frames／refs。
// refs 逐鏡指定（<Picture N>／<Video 1> 在每鏡各自從 1 編號）；頂層 refs 僅為舊版共用池相容。
function loadShotsFile(shotsFile) {
  let data;
  try { data = JSON.parse(readFileSync(shotsFile, 'utf8').replace(/^\uFEFF/, '')); }
  catch (error) { throw new Error(`--shotsFile 無法解析 JSON：${shotsFile}（${error.message}）`); }
  const rawShots = Array.isArray(data) ? data : data?.shots;
  if (!Array.isArray(rawShots) || !rawShots.length) throw new Error(`--shotsFile 沒有 shots[]：${shotsFile}`);
  if (rawShots.length > 32) throw new Error(`--shotsFile 分鏡數 ${rawShots.length} 超過 TELA 單次上限 32 鏡`);
  const baseDir = dirname(shotsFile);
  const shots = rawShots.map((entry, index) => {
    if (!entry || typeof entry !== 'object') throw new Error(`--shotsFile 第 ${index + 1} 鏡格式錯誤`);
    let prompt = String(entry.prompt ?? '').trim();
    if (!prompt && entry.promptFile) {
      const p = isAbsolute(String(entry.promptFile)) ? String(entry.promptFile) : resolve(baseDir, String(entry.promptFile));
      if (!existsSync(p)) throw new Error(`--shotsFile 第 ${index + 1} 鏡找不到 promptFile：${p}`);
      prompt = readFileSync(p, 'utf8').trim();
    }
    if (!prompt) throw new Error(`--shotsFile 第 ${index + 1} 鏡缺少 prompt`);
    let promptNeg = entry.promptNeg ?? entry.negativePrompt;
    if (promptNeg === undefined && entry.negativePromptFile) {
      const p = isAbsolute(String(entry.negativePromptFile)) ? String(entry.negativePromptFile) : resolve(baseDir, String(entry.negativePromptFile));
      if (existsSync(p)) promptNeg = readFileSync(p, 'utf8').trim();
    }
    const frames = Number(entry.frames);
    if (!Number.isInteger(frames) || frames < 5 || (frames - 5) % 17 !== 0) {
      throw new Error(`--shotsFile 第 ${index + 1} 鏡 frames=${entry.frames} 不是 24fps 17k+5 對齊幀數（最短 5）`);
    }
    const hasOwnRefs = Object.prototype.hasOwnProperty.call(entry, 'refs');
    const shotRefs = hasOwnRefs
      ? normalizeShotRefPaths(entry.refs, baseDir, `--shotsFile 第 ${index + 1} 鏡 refs`)
      : undefined;
    return {
      prompt,
      ...(promptNeg ? { promptNeg: String(promptNeg).trim() } : {}),
      frames,
      seed: entry.seed ?? -1,
      ...(entry.cfg !== undefined ? { cfg: entry.cfg } : {}),
      chain: entry.chain !== false,
      ...(hasOwnRefs ? { refs: shotRefs } : {}),
    };
  });
  const refsList = normalizeShotRefPaths(Array.isArray(data?.refs) ? data.refs : [], baseDir, '--shotsFile refs') ?? [];
  const perShotRefs = shots.some((shot) => Array.isArray(shot.refs));
  return { shots, refsList, perShotRefs, negativePrompt: data?.negativePrompt };
}

// 角色鎖硬檢（2026-12-24）：含 Cxx 的鏡頭必須同時有 Cxx 基準參考＋Cxx_FACE 專用臉部錨定參考，且 prompt 有角色鎖行與固定角色臉句。
// 缺任一即拒生成，不呼叫 TELA；沿用既有項目時需先補齊 T-004/T-005/T-006。
function assertCharacterLock(prompt, refPaths, context = '') {
  const text = String(prompt || '');
  const refIds = (refPaths || []).map((p) => basename(String(p)).replace(/\.[^.]+$/, '').toUpperCase());
  const chars = new Set();
  for (const id of refIds) {
    const hit = id.match(/^C(\d{2})(?:_|$)/);
    if (hit) chars.add(`C${hit[1]}`);
  }
  for (const m of text.matchAll(/(?:角色鎖\s*[（(]\s*(C\d{2})\s*[）)]|CHARACTER\s+LOCK\s*\(\s*(C\d{2})\s*\))/gi)) {
    chars.add(String(m[1] || m[2]).toUpperCase());
  }
  if (!chars.size) return;
  const problems = [];
  for (const cid of [...chars].sort()) {
    const hasBase = refIds.includes(cid);
    const hasFace = refIds.some((id) => id === `${cid}_FACE` || id.startsWith(`${cid}_FACE_`));
    if (!hasBase) problems.push(`refs 缺 ${cid} 基準參考圖`);
    if (!hasFace) problems.push(`refs 缺 ${cid}_FACE 專用臉部錨定參考`);
    const lockCn = new RegExp(`角色鎖\\s*[（(]\\s*${cid}\\s*[）)]\\s*[：:]`).test(text);
    const lockEn = new RegExp(`CHARACTER\\s+LOCK\\s*\\(\\s*${cid}\\s*\\)\\s*[:：]`, 'i').test(text);
    if (!lockCn && !lockEn) problems.push(`prompt 缺角色鎖行（角色鎖（${cid}）：／CHARACTER LOCK (${cid}):）`);
    if (!/(no\s+face\s+morph|no\s+identity\s+drift|不換臉|不變臉)/i.test(text)) {
      problems.push('prompt 缺固定角色臉句（不換臉／不變臉／no face morph／no identity drift）');
    }
  }
  if (problems.length) {
    throw new Error(`[角色鎖硬檢失敗${context ? ` @ ${context}` : ''}] ${[...new Set(problems)].join('；')}。請先依 T-005 角色鎖規則補齊 prompt 與 refs，再生成角色鏡頭。`);
  }
}

// 分段 storyboard／單鏡重抽的顯式素材準備：不掃描 A–E，直接由 --shotsFile／--promptFile + --refs 組裝
async function prepareExplicitMaterials({ baseUrl, opts, videoFrames }) {
  const spec = opts.shotsFile ? loadShotsFile(opts.shotsFile) : null;
  let shots;
  let negativePrompt;
  if (spec) {
    shots = spec.shots;
    negativePrompt = spec.negativePrompt ?? shots.find((shot) => shot.promptNeg)?.promptNeg;
  } else if (opts.promptFile) {
    const promptText = readFileSync(opts.promptFile, 'utf8').trim();
    if (!promptText) throw new Error(`--promptFile 內容為空：${opts.promptFile}`);
    const negText = opts.negativePromptFile && existsSync(opts.negativePromptFile)
      ? readFileSync(opts.negativePromptFile, 'utf8').trim()
      : undefined;
    const frames = Number.isInteger(videoFrames) && videoFrames >= 5 && (videoFrames - 5) % 17 === 0
      ? videoFrames
      : secondsToAlignedFrames(opts.duration);
    shots = [{ prompt: promptText, ...(negText ? { promptNeg: negText } : {}), frames, seed: -1, chain: true }];
    negativePrompt = negText;
  } else {
    throw new Error('需要 --shotsFile 或 --promptFile');
  }
  if (spec?.perShotRefs) {
    if (opts.refsList !== undefined) throw new Error('--refs 不可與 --shotsFile shots[].refs 逐鏡參考同時使用（逐鏡 refs 已寫在計畫內）');
    const uploadedCache = new Map();
    const uploadRef = async (absPath) => {
      if (opts.dryRun) return { absPath, kind: MEDIA_KINDS[extname(absPath).toLowerCase()] || 'image' };
      if (!uploadedCache.has(absPath)) uploadedCache.set(absPath, await uploadMedia(baseUrl, absPath));
      const uploaded = uploadedCache.get(absPath);
      return { absPath: uploaded.absPath, kind: uploaded.kind };
    };
    const mappingLines = [];
    for (let index = 0; index < shots.length; index += 1) {
      const shot = shots[index];
      const rawShot = spec.shots[index] || {};
      const code = rawShot.code || `鏡${index + 1}`;
      const shotRefPaths = (Array.isArray(shot.refs) ? shot.refs : spec.refsList).map(String);
      assertRefBudget(shotRefPaths, `--shotsFile 第 ${index + 1} 鏡（${code}）refs`);
      for (const f of shotRefPaths) if (!existsSync(f)) throw new Error(`${code} 參考素材不存在：${f}`);
      assertCharacterLock(shot.prompt, shotRefPaths, `storyboard ${code}`);
      const shotRefs = [];
      for (const absPath of shotRefPaths) shotRefs.push(await uploadRef(absPath));
      shot.refs = shotRefs;
      const media = shotRefs.map((item, i) => ({ absPath: item.absPath, name: basename(shotRefPaths[i] ?? item.absPath), kind: item.kind }));
      const mapping = buildRefMapping(media, opts.audioMode);
      mappingLines.push(`[${code}] 逐鏡 refs（<Picture 1..K>／<Video 1> 每鏡各自從 1 編號）`);
      mappingLines.push(formatMapping(media, mapping));
    }
    return {
      shots,
      refs: [],
      negativePrompt,
      mappingText: mappingLines.join('\n'),
      warnings: [],
      scan: { shots: shots.map((shot, i) => ({ letter: String(i + 1), filename: basename((shot.refs?.[0]?.absPath) || `shot_${i + 1}`), prompt: shot.prompt })), negativePrompt, media: [] },
    };
  }
  const refPaths = opts.refsList ?? spec?.refsList ?? [];
  // 逐鏡 refs 規則：允許 0 張參考圖（純文字 T2VA 生成路人鏡）；不再強制要求至少 1 張。
  assertRefBudget(refPaths, '--refs');
  if (!refPaths.length && !opts.dryRun) console.log('[materials] 此鏡無參考圖（0 refs）：將以 T2VA 純文字生成，禁止套用任何角色參考臉');
  for (const f of refPaths) if (!existsSync(f)) throw new Error(`參考圖不存在：${f}`);
  shots.forEach((shot, index) => assertCharacterLock(shot.prompt, refPaths, `${spec ? 'storyboard' : 'promptFile'} 第 ${index + 1} 鏡`));
  const refs = [];
  for (const absPath of refPaths) {
    if (opts.dryRun) {
      refs.push({ absPath, kind: MEDIA_KINDS[extname(absPath).toLowerCase()] || 'image' });
      continue;
    }
    const uploaded = await uploadMedia(baseUrl, absPath);
    refs.push({ absPath: uploaded.absPath, kind: uploaded.kind });
  }
  const mapping = buildRefMapping(refs.map((item, i) => ({ absPath: item.absPath, name: basename(refPaths[i] ?? item.absPath), kind: item.kind })), opts.audioMode);
  const mappingText = formatMapping(refs.map((item, i) => ({ absPath: item.absPath, name: basename(refPaths[i] ?? item.absPath), kind: item.kind })), mapping);
  return {
    shots,
    refs,
    negativePrompt,
    mappingText,
    warnings: [],
    scan: { shots: shots.map((shot, i) => ({ letter: String(i + 1), filename: basename(refPaths[0] || `shot_${i + 1}`), prompt: shot.prompt })), negativePrompt, media: [] },
  };
}

function baseAccelerationFields() {
  return {
    quant: DEFAULTS.quant,
    vaeVideoDecQuant: DEFAULTS.vaeVideoDecQuant,
    spark: DEFAULTS.spark,
    stepCache: DEFAULTS.stepCache,
    vramBudget: DEFAULTS.vramBudget,
    crf: DEFAULTS.crf,
    pixFmt: DEFAULTS.pixFmt,
  };
}

// 武戲（scene=action）加速度欄位覆寫，對齊 TELA WebUI 武戲預設（web/src/lib/presets.ts）：
//   ① stepCache=off（balanced 用預設 taylor）
//   ② windowPreset=single → windowFrames=最長鏡幀數、windowOverlap=0（整鏡一窗，唔分窗）
// 時域去拖影 temporalUpscaler 與 windowFrames 互斥（引擎守衛）→ 該情況只改 stepCache、唔傳 windowFrames。
function actionAccelerationFields(shots, { temporal = false } = {}) {
  const frameCounts = (shots ?? []).map((shot) => Number(shot?.frames)).filter((n) => Number.isFinite(n) && n > 0);
  const maxFrames = frameCounts.length ? Math.max(...frameCounts) : 0;
  return {
    stepCache: DEFAULTS.actionStepCache,
    ...(!temporal && maxFrames > 0 ? { windowFrames: maxFrames, windowOverlap: 0 } : {}),
  };
}

function modelFields(paths) {
  return {
    checkpoint: paths.checkpoint,
    textEncoder: paths.textEncoder,
    videoVae: paths.videoVae,
    audioVae: paths.audioVae,
  };
}

function formatDuration(startedAt, finishedAt) {
  if (!startedAt || !finishedAt) return '未知';
  const milliseconds = Date.parse(finishedAt) - Date.parse(startedAt);
  if (!Number.isFinite(milliseconds) || milliseconds < 0) return '未知';
  const seconds = Math.round(milliseconds / 1000);
  const minutes = Math.floor(seconds / 60);
  const rest = seconds % 60;
  return minutes ? `${minutes} 分 ${rest} 秒` : `${rest} 秒`;
}

async function waitForJob(baseUrl, jobId, pollMs) {
  let lastStatus = '';
  let lastProgress = -1;
  let outageSince = 0;
  // 2026-12-28：TELA 服務被守護重啟期間，不要立刻失敗——等服務恢復後原 job 會自動重新排隊續跑
  const outageWaitMs = 20 * 60 * 1000;
  const retryMs = Math.min(Math.max(Number(pollMs) || 3000, 1000), 5000);
  for (;;) {
    let jobs;
    try {
      ({ jobs } = await apiJson(baseUrl, '/api/jobs'));
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      const connectionIssue = /無法連接 Tela WebUI|fetch failed|ECONNREFUSED|ECONNRESET|other side closed|terminated|socket/i.test(message);
      if (!connectionIssue) throw error;
      if (!outageSince) {
        outageSince = Date.now();
        console.warn(`[job ${jobId}] 服務暫時連不上，等待守護恢復 TELA 服務後自動續跑…（${message}）`);
      } else if (Date.now() - outageSince > outageWaitMs) {
        throw new Error(`等待 Tela WebUI 恢復逾時（20 分鐘）：${message}`);
      }
      await sleep(retryMs);
      continue;
    }
    if (outageSince) {
      console.log(`[job ${jobId}] Tela WebUI 已恢復，繼續等待任務`);
      outageSince = 0;
    }
    const job = jobs.find(item => item.id === jobId);
    if (!job) throw new Error(`找不到任務 ${jobId}`);
    if (job.status !== lastStatus || job.progress !== lastProgress) {
      console.log(`[job ${jobId}] ${job.status}${job.status === 'running' ? ` ${job.progress}%` : ''}`);
      lastStatus = job.status;
      lastProgress = job.progress;
    }
    if (job.status === 'completed') return job;
    if (job.status === 'failed') throw new Error(`任務失敗：${job.error ?? '未知錯誤'}`);
    if (job.status === 'cancelled') throw new Error('任務已取消');
    await sleep(pollMs);
  }
}

// 新目錄結構：<repo>/<分支目錄>/T-00x/telaAssets；回傳分支目錄（輸出根，產物放 <分支>/T-007）
function findBranchRootFromPath(startPath) {
  if (!startPath) return undefined;
  let current = resolve(startPath);
  for (let depth = 0; depth < 10; depth += 1) {
    const parent = dirname(current);
    // 目前目錄或父層為 T-00x 時，其父目錄即分支目錄（例如 alienScience60s）
    if (/^T-\d+$/i.test(basename(current))) return parent;
    if (/^T-\d+$/i.test(basename(parent))) return dirname(parent);
    // 目前目錄下含 T-00x 子目錄（例如分支目錄 alienScience60s 本身）
    try {
      const entries = readdirSync(current, { withFileTypes: true });
      if (entries.some(entry => entry.isDirectory() && /^T-\d+$/i.test(entry.name))) return current;
    } catch {
      // 忽略無法讀取的目錄
    }
    if (parent === current) break;
    current = parent;
  }
  return undefined;
}

// 舊目錄結構 fallback：從素材路徑往上找含 videos/ 的專案根目錄，回傳 videos 目錄作為輸出根
function findProjectRootFromPath(startPath) {
  if (!startPath) return undefined;
  let current = resolve(startPath);
  for (let depth = 0; depth < 10; depth += 1) {
    if (existsSync(join(current, 'videos'))) return join(current, 'videos');
    const parent = dirname(current);
    if (parent === current) break;
    current = parent;
  }
  return undefined;
}

function resolveProjectRoot(opts) {
  if (opts.projectDir) return resolve(opts.projectDir);
  if (opts.branchDir) return resolve(opts.branchDir);
  return findBranchRootFromPath(opts.folder) ?? findProjectRootFromPath(opts.folder);
}

function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));
}

function buildProjectReportHtml(job, saved) {
  const request = job.request ?? {};
  const fps = 24;
  const shots = request.shots ?? [];
  const shotVideos = saved.shotFiles ?? [];
  const params = [
    ['任務 ID', job.id],
    ['狀態', job.status],
    ['指令／模式', request.mode ?? '—'],
    ['尺寸', request.width && request.height ? `${request.width}×${request.height}` : '—'],
    ['一采幀數', request.frames ?? '—'],
    ['一采取樣', `${request.sampler ?? '—'} / ${request.steps ?? '—'} 步 / CFG ${request.cfg ?? '—'}`],
    ['二采', request.secondPass ? `${request.secondPass.width}×${request.secondPass.height} / ${request.secondPass.steps} 步 / denoise ${request.secondPass.denoise} / ${request.secondPass.sampler}` : '—'],
    ['超分', request.upscaler ? `${request.upscaler.model} (${request.upscaler.quant ?? 'auto'})` : '—'],
    ['LoRA', (request.loras ?? []).map(lora => `${basename(lora.absPath).replace(/\.safetensors$/i, '')}:${lora.mode}@${lora.strength}`).join('、') || '—'],
    ['耗時', formatDuration(job.startedAt, job.finishedAt)],
    ['完成時間', job.finishedAt ?? '—'],
  ];
  const shotCards = shotVideos.map(shot => {
    const reqShot = shots[shot.index - 1] ?? {};
    const frames = shot.frames ?? reqShot.frames;
    const seconds = frames ? (frames / fps).toFixed(2) : '—';
    return `
      <article class="shot-card">
        <div class="shot-head"><span class="shot-no">鏡 ${String(shot.index).padStart(2, '0')}</span><span class="muted">${frames ?? '?'} 幀 · ${seconds} 秒</span></div>
        <video controls playsinline preload="metadata" src="${escapeHtml(shot.filename)}"></video>
        <div class="shot-file">${escapeHtml(shot.filename)}</div>
        ${reqShot.prompt ? `<details><summary>此鏡提示詞</summary><pre>${escapeHtml(reqShot.prompt)}</pre></details>` : ''}
      </article>`;
  }).join('\n');
  const promptSections = shots.length
    ? shots.map((shot, index) => `<details ${index === 0 ? 'open' : ''}><summary>鏡 ${index + 1} 提示詞（${shot.frames ?? '?'} 幀）</summary><pre>${escapeHtml(shot.prompt ?? '')}</pre>${shot.promptNeg ? `<p class="muted">反向：${escapeHtml(shot.promptNeg)}</p>` : ''}</details>`).join('\n')
    : (request.prompt ? `<pre>${escapeHtml(request.prompt)}</pre>` : '<p class="muted">此任務沒有提示詞（例如純超分）。</p>');
  return `<!doctype html>
<html lang="zh-Hant">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>T-007 生成報告 · ${escapeHtml(job.id)}</title>
<style>
:root{--bg:#0f1115;--panel:#171a21;--line:#2a2f3a;--ink:#e8ebf0;--muted:#9aa3b2;--accent:#c8a24a;--ok:#3d8b63}
*{box-sizing:border-box}
body{margin:0;background:var(--bg);color:var(--ink);font:14px/1.65 "Microsoft YaHei","PingFang SC",sans-serif}
.wrap{max-width:1400px;margin:0 auto;padding:24px 20px 60px}
header{border-bottom:2px solid var(--accent);padding-bottom:14px;margin-bottom:18px}
h1{margin:0;font:600 26px/1.3 "Songti SC","SimSun",serif}
h2{font:600 20px/1.3 "Songti SC","SimSun",serif;margin:26px 0 12px;display:flex;align-items:center;gap:8px}
.sub{color:var(--muted);margin-top:6px;word-break:break-all}
.card{background:var(--panel);border:1px solid var(--line);border-radius:12px;padding:14px 16px;margin-bottom:16px}
video{width:100%;display:block;background:#000;border-radius:8px;max-height:72vh;object-fit:contain}
.final-video{max-height:78vh}
.grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(320px,1fr));gap:14px}
.shot-card{background:var(--panel);border:1px solid var(--line);border-radius:12px;padding:10px;display:flex;flex-direction:column;gap:8px}
.shot-head{display:flex;justify-content:space-between;align-items:center;gap:8px}
.shot-no{font-weight:700;color:var(--accent)}
.shot-file{font-size:11px;color:var(--muted);word-break:break-all}
.muted{color:var(--muted)}
details{margin-top:8px;background:#11141a;border:1px solid var(--line);border-radius:8px;padding:7px 10px}
summary{cursor:pointer;color:var(--accent);font-weight:600;font-size:13px}
pre{white-space:pre-wrap;word-break:break-word;font:12px/1.7 Consolas,monospace;margin:8px 0 0;color:#d7dce5}
table{width:100%;border-collapse:collapse}
td,th{padding:7px 9px;border-bottom:1px solid var(--line);text-align:left;vertical-align:top;font-size:13px}
th{color:var(--muted);width:120px;font-weight:600}
footer{margin-top:28px;color:var(--muted);font-size:12px;border-top:1px solid var(--line);padding-top:12px}
a{color:var(--accent)}
@media(max-width:700px){.wrap{padding:14px 12px 40px}.grid{grid-template-columns:1fr}}
</style>
</head>
<body>
<div class="wrap">
  <header>
    <div style="color:var(--accent);font-size:12px;letter-spacing:.08em;font-weight:700">T-007 · TELA GENERATION REPORT</div>
    <h1>影片生成報告</h1>
    <div class="sub">${escapeHtml(job.id)} · ${escapeHtml(saved.projectDir)}</div>
  </header>

  <section>
    <h2>完整成片</h2>
    <div class="card">
      <video class="final-video" controls playsinline preload="metadata" src="${escapeHtml(saved.finalFilename)}"></video>
      <p class="shot-file">${escapeHtml(saved.finalFilename)}${job.outputUrl ? ` · <a href="${escapeHtml(job.outputUrl)}" target="_blank" rel="noreferrer">原始 API URL</a>` : ''}</p>
    </div>
  </section>

  <section>
    <h2>分鏡獨立影片 <span class="muted">(${shotVideos.length})</span></h2>
    ${shotVideos.length ? `<div class="grid">${shotCards}</div>` : '<div class="card muted">此任務沒有分鏡獨立影片（可能未開啟 saveShots，或屬於超分等後處理任務）。</div>'}
  </section>

  <section>
    <h2>生成參數</h2>
    <div class="card"><table>${params.map(([key, value]) => `<tr><th>${escapeHtml(key)}</th><td>${escapeHtml(value)}</td></tr>`).join('')}</table></div>
  </section>

  <section>
    <h2>提示詞</h2>
    <div class="card">${promptSections}</div>
  </section>

  <footer>
    T-telaPipeline（T-007） · 報告產生於 ${escapeHtml(new Date().toISOString())} · 影片與本報告保存在 ${escapeHtml(saved.outputDir)}
  </footer>
</div>
</body>
</html>`;
}

// 將成片與分鏡影片保存到 <分支目錄>/T-007（舊結構為 <專案>/videos/T-007），並產生可播放的 HTML 報告
function saveProjectOutputs(opts, job) {
  const projectDir = resolveProjectRoot(opts);
  if (!projectDir) return undefined;
  const outputDir = join(projectDir, 'T-007');
  mkdirSync(outputDir, { recursive: true });
  const sourceFinal = resolve(job.outputPath);
  const finalFilename = basename(job.outputPath);
  const finalDest = join(outputDir, finalFilename);
  if (existsSync(sourceFinal) && sourceFinal !== finalDest) copyFileSync(sourceFinal, finalDest);
  const shotFiles = [];
  for (const shot of job.shotOutputs ?? []) {
    const sourceShot = join(dirname(job.outputPath), shot.filename);
    const destShot = join(outputDir, shot.filename);
    if (existsSync(sourceShot) && resolve(sourceShot) !== resolve(destShot)) copyFileSync(sourceShot, destShot);
    if (existsSync(destShot)) {
      shotFiles.push({
        index: shot.index,
        filename: shot.filename,
        path: destShot,
        frames: shot.frames,
      });
    }
  }
  const saved = {
    projectDir,
    outputDir,
    finalFilename,
    finalVideo: finalDest,
    shotFiles,
  };
  const html = buildProjectReportHtml(job, saved);
  const reportPath = join(outputDir, `T-007-report-${job.id}.html`);
  const latestPath = join(outputDir, 'report.html');
  writeFileSync(reportPath, html, 'utf8');
  writeFileSync(latestPath, html, 'utf8');
  return { ...saved, reportPath, reportLatestPath: latestPath };
}

function printResult(baseUrl, job, project) {
  const lines = [];
  lines.push('');
  lines.push('=== 生成完成 ===');
  lines.push(`任務 ID：${job.id}`);
  lines.push(`狀態：${job.status}`);
  lines.push(`輸出影片：${job.outputPath}`);
  if (job.outputUrl) lines.push(`輸出 URL：${baseUrl}${job.outputUrl}`);
  const shots = (job.shotOutputs ?? []).map(shot => ({
    index: shot.index,
    path: join(dirname(job.outputPath), shot.filename),
    url: shot.url,
  }));
  if (shots.length) {
    lines.push('分鏡獨立影片：');
    for (const shot of shots) lines.push(`  鏡頭 ${shot.index}：${shot.path}`);
  }
  if (project) {
    lines.push(`專案輸出資料夾：${project.outputDir}`);
    lines.push(`已保存成片：${project.finalVideo}`);
    if (project.shotFiles.length) lines.push(`已保存分鏡影片：${project.shotFiles.length} 支`);
    lines.push(`HTML 報告：${project.reportPath}`);
    lines.push(`最新報告：${project.reportLatestPath}`);
  }
  lines.push(`耗時：${formatDuration(job.startedAt, job.finishedAt)}`);
  console.log(lines.join('\n'));
  console.log(JSON.stringify({
    ok: true,
    jobId: job.id,
    status: job.status,
    outputPath: job.outputPath,
    outputUrl: job.outputUrl ? `${baseUrl}${job.outputUrl}` : undefined,
    shotOutputs: shots,
    projectDir: project?.projectDir,
    savedOutputDir: project?.outputDir,
    savedFinalVideo: project?.finalVideo,
    savedShotVideos: project?.shotFiles,
    reportPath: project?.reportPath,
    reportLatestPath: project?.reportLatestPath,
  }, null, 2));
}

// 生成完成後自動呼叫 T-008 prepareAudit.py 準備逐幀審計證據
function runAutoAudit(opts, job, project) {
  if (opts.autoAudit === false) return;
  const projectDir = project?.projectDir ?? opts.projectDir;
  if (!projectDir) {
    console.warn('[audit] 未找到專案目錄，略過自動 T-008 證據準備');
    return;
  }
  const script = resolve(__dirname, 'prepareAudit.py');
  if (!existsSync(script)) {
    console.warn(`[audit] 找不到 T-008 腳本：${script}`);
    return;
  }
  const args = ['-3', script, '--jobId', job.id, '--folder', projectDir, '--projectDir', projectDir];
  console.log(`[audit] 生成完成，自動執行 T-008 證據準備：${projectDir}`);
  const result = spawnSync('py', args, { stdio: 'inherit', windowsHide: true });
  if (result.error) {
    console.warn(`[audit] 無法啟動 T-008（py -3）：${result.error.message}`);
    return;
  }
  if (result.status !== 0) {
    console.warn(`[audit] T-008 證據準備退出碼 ${result.status}`);
    return;
  }
  console.log('[audit] T-008 證據已準備完成；請依 T-008 逐幀審計並產出報告。');
}

// 對單一片段執行 Tela 高清修臉：掃描人臉 → 產生遮罩 → facefix 局部重繪
async function faceFixPart(baseUrl, partPath, { paths, loras, opts, scene, onJob }) {
  // 硬限制：被掃描／重繪的片段必須嚴格少於 60 秒（@24fps <1440 幀）
  const partProbe = probeVideo(partPath);
  const partFrames = partProbe.frames || Math.round((partProbe.duration || 0) * 24);
  if (!(partFrames > 0) || partFrames >= FACEFIX_STRICT_LIMIT_FRAMES) {
    throw new Error(`人臉修復每段必須嚴格少於 60 秒（<${FACEFIX_STRICT_LIMIT_FRAMES} 幀 @24fps）：片段 ${basename(partPath)} 為 ${partFrames} 幀（${(partFrames / 24).toFixed(2)} 秒），已拒絕`);
  }
  const uploaded = await uploadMedia(baseUrl, partPath);
  console.log(`[faceFix] 已上傳 ${basename(partPath)}（${uploaded.filename}）`);
  const scan = await apiJson(baseUrl, '/api/face-mask', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ filename: uploaded.filename }),
  });
  const ids = [...new Set((scan.boxes || []).flat().map(face => face.id))];
  if (!ids.length) throw new Error('未識別到人臉，無法修臉');
  if (Number(scan.originalFrames) >= FACEFIX_STRICT_LIMIT_FRAMES) {
    throw new Error(`人臉修復每段必須嚴格少於 60 秒：掃描片段為 ${scan.originalFrames} 幀（${(Number(scan.originalFrames) / 24).toFixed(2)} 秒），已拒絕`);
  }
  console.log(`[faceFix] 人臉掃描完成：${scan.width}x${scan.height}、${scan.originalFrames} 幀、軌跡 ${ids.join(',')}`);
  const mask = await apiJson(baseUrl, '/api/face-mask', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ scanId: scan.id, ids, expand: opts.faceFixExpand, feather: opts.faceFixFeather }),
  });
  const sampler = opts.faceFixSampler ?? DEFAULTS.sampler[scene];
  const steps = opts.faceFixSteps ?? DEFAULTS.steps[scene];
  const request = {
    mode: 'Ref2VA',
    prompt: opts.faceFixPrompt,
    width: scan.width,
    height: scan.height,
    frames: scan.boxes.length,
    checkpoint: paths.checkpoint,
    textEncoder: paths.textEncoder,
    videoVae: paths.videoVae,
    audioVae: paths.audioVae,
    loras,
    sampler,
    steps,
    cfg: DEFAULTS.cfg,
    seed: -1,
    quant: DEFAULTS.quant,
    vramBudget: DEFAULTS.vramBudget,
    spark: DEFAULTS.spark,
    stepCache: 'off',
    canvas: uploaded.absPath,
    mask: { absPath: mask.absPath },
    facefix: true,
    denoise: opts.faceFixStrength,
    audio: scan.hasAudio ? uploaded.absPath : 'none',
    ...(['er_sde', 'res_multistep', 'dpmpp_2m', 'dpmpp_2m_sde', 'dpmpp_3m_sde'].includes(sampler) ? { windowFrames: scan.boxes.length } : {}),
  };
  const { job } = await apiJson(baseUrl, '/api/jobs', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(request),
  });
  console.log(`[faceFix] 已建立修臉任務 ${job.id}（${scan.boxes.length} 幀、重繪幅度 ${opts.faceFixStrength}）`);
  try { onJob?.(job.id); } catch { /* log callback 失敗不影響修臉 */ }
  return await waitForJob(baseUrl, job.id, opts.pollMs);
}

// 人臉修復（單鏡計畫）：只修 subShotPlan.json 指定的分鏡，再替回原成片（其餘保留、音軌對齊）
async function runFaceFixByPlan(opts, baseUrl, source, sourcePath, projectDir, { paths, loras }) {
  const planFile = opts.faceFixPlan;
  const plan = JSON.parse(readFileSync(planFile, 'utf8'));
  const items = plan.items || [];
  if (!items.length) throw new Error(`修臉計畫沒有分鏡：${planFile}`);
  // 硬限制：只修計畫列出的問題分鏡，且每個分鏡區間必須嚴格少於 60 秒（等於 60 秒也拒絕）
  for (const item of items) {
    const startSec = Number(item.startSec);
    const endSec = Number(item.endSec);
    if (!item.shotId || !Number.isFinite(startSec) || !Number.isFinite(endSec) || endSec <= startSec) {
      throw new Error(`修臉計畫分鏡 ${item.shotId ?? '(缺 shotId)'} 時間區間無效：startSec=${item.startSec}、endSec=${item.endSec}`);
    }
    const span = endSec - startSec;
    if (!(span < FACEFIX_STRICT_LIMIT_SECONDS)) {
      throw new Error(`人臉修復只准每鏡嚴格少於 60 秒：分鏡 ${item.shotId} 長度 ${span.toFixed(2)} 秒（${startSec}–${endSec}s），必須 <60 秒（<1440 幀 @24fps），已拒絕`);
    }
  }
  const label = source.type === 'job' ? source.job.id : basename(sourcePath).replace(/\.[^.]+$/, '');
  const videoDir = projectDir ? join(projectDir, 'T-007') : dirname(sourcePath);
  mkdirSync(videoDir, { recursive: true });
  // 確保原成片在 <videoDir>/<baseJobId>.mp4（subShotConcat 以 videoDir/baseJobId.mp4 為基底）
  let baseJobId = label;
  let baseVideo = join(videoDir, `${baseJobId}.mp4`);
  if (resolve(sourcePath).toLowerCase() !== resolve(baseVideo).toLowerCase() && !existsSync(baseVideo)) {
    copyFileSync(sourcePath, baseVideo);
  } else if (resolve(sourcePath).toLowerCase() !== resolve(baseVideo).toLowerCase()) {
    baseJobId = `${label}_facefixBase`;
    baseVideo = join(videoDir, `${baseJobId}.mp4`);
    copyFileSync(sourcePath, baseVideo);
  }
  const tempDir = mkdtempSync(join(tmpdir(), 'tela-facefix-shot-'));
  // 2027-01-02：寫專案內 T-008\facefixLog.json，供 continueWatch 知道人臉修復完成 → 原對話發「继续」。
  const branchDir = projectDir || (basename(videoDir).toLowerCase() === 't-007' ? dirname(videoDir) : videoDir);
  const faceFixLogDir = join(branchDir, 'T-008');
  const faceFixLogFile = join(faceFixLogDir, 'facefixLog.json');
  const runRec = {
    id: `ff-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    at: new Date().toISOString(),
    finishedAt: null,
    status: 'running',
    plan: planFile,
    source: sourcePath,
    shots: items.map(item => item.shotId),
    jobs: [],
    outputPath: null,
    error: null,
  };
  const saveFaceFixLog = () => {
    try {
      mkdirSync(faceFixLogDir, { recursive: true });
      let log = { version: 1, branch: branchDir, runs: [] };
      try {
        const old = JSON.parse(readFileSync(faceFixLogFile, 'utf8'));
        if (old && Array.isArray(old.runs)) log = { version: 1, branch: branchDir, ...old, runs: old.runs };
      } catch { /* 首次建立 */ }
      const idx = log.runs.findIndex(x => x && x.id === runRec.id);
      if (idx >= 0) log.runs[idx] = runRec; else log.runs.push(runRec);
      if (log.runs.length > 200) log.runs = log.runs.slice(-200);
      writeFileSync(faceFixLogFile, JSON.stringify(log, null, 2), 'utf8');
    } catch (e) {
      console.error(`[faceFix] 寫入 facefixLog 失敗：${e?.message || e}`);
    }
  };
  saveFaceFixLog();
  try {
    const regenArgs = [];
    const jobIds = [];
    for (const item of items) {
      const clipPath = join(tempDir, `${item.shotId}.mp4`);
      const duration = item.endSec - item.startSec;
      // 精確切出該分鏡片段（已於上方驗證必須嚴格 <60 秒）
      const cut = spawnSync('ffmpeg', [
        '-y', '-i', sourcePath, '-ss', String(item.startSec), '-t', String(duration),
        '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '18', '-pix_fmt', 'yuv420p',
        '-c:a', 'aac', '-b:a', '192k', '-movflags', '+faststart', clipPath,
      ], { encoding: 'utf8', windowsHide: true });
      if (cut.status !== 0) throw new Error(`切出分鏡 ${item.shotId} 失敗：${(cut.stderr || '').slice(-300)}`);
      const clipProbe = probeVideo(clipPath);
      const clipFrames = clipProbe.frames || Math.round((clipProbe.duration || 0) * 24);
      if (!(clipFrames > 0) || clipFrames >= FACEFIX_STRICT_LIMIT_FRAMES) {
        throw new Error(`人臉修復每段必須嚴格少於 60 秒：分鏡 ${item.shotId} 切出 ${clipFrames} 幀（${(clipFrames / 24).toFixed(2)} 秒），已拒絕`);
      }
      console.log(`[faceFix] 分鏡 ${item.shotId}（${item.startSec}–${item.endSec}s，${duration.toFixed(2)} 秒）修臉中 ...`);
      const finished = await faceFixPart(baseUrl, clipPath, {
        paths, loras, opts, scene: opts.scene,
        onJob: (jobId) => {
          runRec.jobs.push({ shotId: item.shotId, jobId, status: 'running' });
          saveFaceFixLog();
        },
      });
      regenArgs.push(`${item.shotId}=${finished.outputPath}`);
      jobIds.push(finished.id);
      const jrec = runRec.jobs.find(x => x.jobId === finished.id);
      if (jrec) { jrec.status = 'completed'; saveFaceFixLog(); }
    }
    // 合成：只替換修臉分鏡區間，其餘保留、預設沿用原成片音軌
    const concatScript = resolve(__dirname, 'subShotConcat.mjs');
    if (!existsSync(concatScript)) throw new Error(`找不到合成腳本：${concatScript}`);
    let outName = `${label}_facefix`;
    let suffix = 2;
    while (existsSync(join(videoDir, `${outName}.mp4`))) outName = `${label}_facefix_${suffix++}`;
    const concat = spawnSync(process.execPath, [
      concatScript, '--videoDir', videoDir, '--baseJobId', baseJobId, '--plan', planFile,
      '--regen', regenArgs.join(','), '--outName', outName,
    ], { stdio: 'inherit', windowsHide: true });
    if (concat.status !== 0) throw new Error('單鏡修臉合成失敗（subShotConcat）');
    const outputPath = join(videoDir, `${outName}.mp4`);
    runRec.status = 'done';
    runRec.finishedAt = new Date().toISOString();
    runRec.outputPath = outputPath;
    saveFaceFixLog();
    console.log(JSON.stringify({
      ok: true,
      source: sourcePath,
      faceFixJobs: jobIds,
      outputPath,
      savedOutputDir: videoDir,
      shots: items.map(item => item.shotId),
      strength: opts.faceFixStrength,
      prompt: opts.faceFixPrompt,
      plan: planFile,
    }, null, 2));
    return outputPath;
  } catch (err) {
    runRec.status = 'failed';
    runRec.finishedAt = new Date().toISOString();
    runRec.error = String(err?.message || err);
    saveFaceFixLog();
    throw err;
  } finally {
    try { rmSync(tempDir, { recursive: true, force: true }); } catch { /* 忽略清理失敗 */ }
  }
}

// 人臉修復指令：對來源影片（或 --faceFix 自動對新成片）執行高清修臉
// 人臉修復指令（2026-12-27 用戶定）：只准 --plan 指定審計有問題分鏡，每鏡必須嚴格 <60 秒
async function runFaceFixCommand(opts, baseUrl, presetJob) {
  if (!opts.faceFixPlan) {
    throw new Error('人臉修復只准用 --plan <subShotPlan.json> 指定 T-008 審計有問題的分鏡（每鏡必須嚴格少於 60 秒）；已停用整片人臉修復及自動 --faceFix。請先：subShotPlan.mjs --branchDir "<分支目錄>" --codes <問題鏡> --stage <first|second|upscale>');
  }
  const { paths, loras } = await resolveDefaults(baseUrl);
  const source = presetJob ? { type: 'job', job: presetJob } : await resolveSource(baseUrl, opts.source, opts.folder);
  const sourcePath = source.type === 'job' ? source.job.outputPath : source.path;
  if (!sourcePath || !existsSync(sourcePath)) throw new Error('找不到可修臉的來源影片');
  const projectDir = opts.projectDir ?? resolveProjectRoot({ ...opts, folder: sourcePath });
  console.log(`[faceFix] 來源：${sourcePath}`);
  return await runFaceFixByPlan(opts, baseUrl, source, sourcePath, projectDir, { paths, loras });
}
async function runGenerate(command, opts, baseUrl) {
  if (opts.faceFix) throw new Error('已停用 --faceFix 生成後自動整片修臉：人臉修復只准用「人臉修復 --plan <subShotPlan.json>」指定審計有問題的分鏡，且每鏡必須嚴格少於 60 秒');
  if (!opts.folder) throw new Error('缺少素材資料夾：請在指令後提供資料夾路徑，或使用 --folder <資料夾>');
  const { paths, loras } = await resolveDefaults(baseUrl);
  // 時域去拖影（Temporal Latent Upscaler）：僅 T-008 審計後的單鏡一采修復；與二采／超分／錨點／facefix 互斥（引擎守衛）
  let temporalUpscaler;
  if (opts.temporal) {
    if (command !== 'draw') throw new Error('時域去拖影僅支援抽卡（一采 Ref2VA）單鏡修復，不可用於二采／超分／成片');
    if (!opts.promptFile) throw new Error('時域去拖影僅支援單鏡修復：請提供 --promptFile（該分鏡提示詞）');
    if (opts.firstFrame || opts.lastFrame) throw new Error('時域去拖影不可與 --firstFrame／--lastFrame 錨點同用（引擎守衛禁止）；請改用 shotQueue --temporal，會自動停用錨點');
    if (opts.faceFix) throw new Error('時域去拖影不可與 --faceFix 同用');
    const model = await resolveTemporalUpscalerModel(baseUrl, opts.temporal.model);
    temporalUpscaler = { model, motion: opts.temporal.motion, steps: opts.temporal.steps };
    console.log(`[plan] 時域去拖影（T-008 單鏡修復）：model=${basename(model)} motion=${temporalUpscaler.motion} steps=${temporalUpscaler.steps}（不帶首尾幀錨點）`);
  }
  console.log(`[plan] DiT 模型：${basename(paths.checkpoint)}（Ref2VA）`);
  let prepared;
  if (opts.shotsFile || opts.promptFile) {
    prepared = await prepareExplicitMaterials({ baseUrl, opts });
    console.log(`[plan] 分段 storyboard 一 job：${prepared.shots.length} 鏡（${prepared.shots.map((shot) => `${shot.frames}幀`).join(' + ')}＝${prepared.shots.reduce((sum, shot) => sum + shot.frames, 0)} 幀）`);
    const perShotMode = prepared.shots.some((shot) => Array.isArray(shot.refs));
    console.log(perShotMode
      ? `[plan] 逐鏡 refs（每鏡本地 <Picture 1..K> 與 <Video 1>）：\n${prepared.mappingText}`
      : `[plan] refs 對應表（全域 ${prepared.refs.length} 張 ≤9，依序對應 <Picture 1..${prepared.refs.length}>）：\n${prepared.mappingText}`);
  } else {
    prepared = await prepareMaterials({ baseUrl, folder: opts.folder, opts, upload: !opts.dryRun && !(opts.refsList && opts.refsList.length) });
    // 分段參考圖覆蓋（--refs，單鏡模式）：只上傳該段 ≤9 張並依序對應段內 <Picture 1..K>
    if (opts.refsList && opts.refsList.length) {
      if (!opts.promptFile) throw new Error('--refs 僅用於 --promptFile 單鏡生成或 --shotsFile 分鏡生成（分段參考圖預算）');
      const uploadedRefs = [];
      for (const absPath of opts.refsList) {
        if (opts.dryRun) {
          uploadedRefs.push({ absPath, kind: MEDIA_KINDS[extname(absPath).toLowerCase()] || 'image' });
          continue;
        }
        const uploaded = await uploadMedia(baseUrl, absPath);
        uploadedRefs.push({ absPath: uploaded.absPath, kind: uploaded.kind });
      }
      prepared.refs = uploadedRefs;
      console.log(`[plan] --refs 覆蓋：${uploadedRefs.length} 張（≤9，段內局部 <Picture 1..${uploadedRefs.length}>）`);
    } else if (prepared.refs.length > 9) {
      throw new Error(`參考圖 ${prepared.refs.length} 張超過 TELA 單次上限 9 張：請用 --refs 指定該段 ≤9 張（配合 --promptFile／--shotsFile 分段生成），或精簡素材池`);
    }
  }
  // 單鏡重抽：以指定提示詞檔（該分鏡提示詞）與反向提示詞檔生成單一鏡頭，時長 = --duration（該鏡秒數）
  if (opts.promptFile) {
    const promptText = (await readFile(opts.promptFile, 'utf8')).trim();
    if (!promptText) throw new Error(`--promptFile 內容為空：${opts.promptFile}`);
    const negText = opts.negativePromptFile ? (await readFile(opts.negativePromptFile, 'utf8')).trim() : prepared.negativePrompt;
    prepared.shots = [{
      prompt: promptText,
      ...(negText ? { promptNeg: negText } : {}),
      frames: secondsToAlignedFrames(opts.duration),
      seed: -1,
      chain: true,
    }];
    prepared.negativePrompt = negText || undefined;
    console.log(`[plan] 單鏡重抽：使用提示詞檔 ${opts.promptFile}（${secondsToAlignedFrames(opts.duration)} 幀／${opts.duration} 秒）`);
  }
  const dims = computeGridDimensions(opts.aspect, opts.mp);
  const secondDims = computeSecondPassDimensions(dims.width, dims.height, opts.secondPassMp);
  const scene = opts.scene;
  const secondPreset = DEFAULTS.secondPass[scene];
  const secondDenoise = opts.secondPassDenoise ?? secondPreset.denoise;
  const multiShot = prepared.shots.length >= 2;
  const singleShot = prepared.shots.length === 1 ? prepared.shots[0] : undefined;
  const isSecondPass = command === 'test' || command === 'final';
  const hasVisualRefs = [...prepared.refs, ...prepared.shots.flatMap((shot) => shot.refs || [])]
    .some((ref) => (ref.kind ?? refKindOf(ref.absPath)) !== 'audio');
  // 舊版 Tela server 只以 request.refs 判斷 Ref2VA 有沒有視覺參考；逐鏡 shots[].refs 已各自帶圖時，
  // 補一張同片視覺參考作 top-level fallback（runner 仍以 shot.refs 為主，不會改變逐鏡編號／素材）。
  const topLevelRefs = prepared.refs.length
    ? prepared.refs
    : prepared.shots.flatMap((shot) => shot.refs || [])
        .filter((ref) => (ref.kind ?? refKindOf(ref.absPath)) !== 'audio')
        .slice(0, 1);
  const request = {
    mode: hasVisualRefs ? 'Ref2VA' : 'T2VA',
    prompt: multiShot ? '' : (singleShot?.prompt ?? ''),
    ...(prepared.negativePrompt ? { negativePrompt: prepared.negativePrompt } : {}),
    width: dims.width,
    height: dims.height,
    frames: prepared.shots[0].frames,
    ...modelFields(paths),
    loras,
    refs: topLevelRefs,
    refmods: [],
    ...(opts.firstFrame ? { firstFrame: opts.firstFrame } : {}),
    ...(opts.lastFrame ? { lastFrame: opts.lastFrame } : {}),
    sampler: DEFAULTS.sampler[scene],
    steps: DEFAULTS.steps[scene],
    ...(scene === 'action' ? { knots: DEFAULTS.actionKnots } : {}),
    cfg: DEFAULTS.cfg,
    seed: -1,
    audio: opts.audioMode,
    ...baseAccelerationFields(),
    ...(scene === 'action' ? actionAccelerationFields(prepared.shots, { temporal: Boolean(temporalUpscaler) }) : {}),
    saveShots: DEFAULTS.saveShots,
    ...(multiShot ? { shots: prepared.shots } : {}),
    ...(isSecondPass ? {
      secondPassMode: 'latent',
      secondPass: {
        latentModel: paths.latentUpscaler,
        width: secondDims.width,
        height: secondDims.height,
        steps: secondPreset.steps,
        denoise: secondDenoise,
        sampler: secondPreset.sampler,
        cfg: secondPreset.cfg,
      },
    } : {}),
    ...(command === 'final' ? { upscaler: { ...DEFAULTS.upscaler } } : {}),
    ...(temporalUpscaler ? { temporalUpscaler } : {}),
  };
  console.log(`[plan] 指令=${command} 場景=${scene} 畫幅=${opts.aspect} 一采=${dims.width}x${dims.height}(${opts.mp}MP)${isSecondPass ? ` 二采=${secondDims.width}x${secondDims.height}(${opts.secondPassMp}MP) 步數=${secondPreset.steps} 降噪=${secondDenoise} 採樣器=${secondPreset.sampler}` : ''}${command === 'final' ? ` 超分=${DEFAULTS.upscaler.model}` : ''}`);
  const totalShots = prepared.shots.length;
  console.log(`[plan] 分鏡數=${totalShots}：${prepared.shots.map((shot, index) => {
    if (opts.shotsFile) return `鏡${index + 1}=${shot.frames}幀(${(shot.frames / 24).toFixed(2)}秒)`;
    const targetSeconds = index === totalShots - 1 ? opts.duration - opts.shotSeconds * (totalShots - 1) : opts.shotSeconds;
    return `鏡${index + 1}=${shot.frames}幀(${(shot.frames / 24).toFixed(2)}秒；目標${targetSeconds.toFixed(2)}秒)`;
  }).join('、')}`);
  if (opts.shotsFile) console.log(`[plan] 輸出總幀數=${prepared.shots.reduce((sum, shot) => sum + shot.frames, 0)} 幀（由 TELA --shots 單一 job 生成整段，saveShots=true 切回各分鏡）`);
  console.log(`[plan] LoRA：${loras.map(lora => `${basename(lora.absPath).replace(/\.safetensors$/i, '')}:${lora.mode}@${lora.strength}`).join('、')}`);
  if (opts.dryRun) {
    console.log('[dryRun] 請求內容：');
    console.log(JSON.stringify({ command, request, mapping: prepared.mappingText, warnings: prepared.warnings }, null, 2));
    return;
  }
  const { job } = await apiJson(baseUrl, '/api/jobs', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(request),
  });
  console.log(`[submit] 已建立任務 ${job.id}（狀態：${job.status}）`);
  if (opts.queueOnly) {
    console.log(`[queue-only] 已提交即回，不等待生成：jobId=${job.id} output=${job.outputFilename || job.outputPath || ''}`);
    return;
  }
  const finished = await waitForJob(baseUrl, job.id, opts.pollMs);
  const project = saveProjectOutputs(opts, finished);
  printResult(baseUrl, finished, project);
  // 生成完成後自動進行 T-008 逐幀審計證據準備
  runAutoAudit(opts, finished, project);
}

async function getJobs(baseUrl) {
  const { jobs } = await apiJson(baseUrl, '/api/jobs');
  return jobs;
}

async function resolveSource(baseUrl, sourceArg, folder) {
  const jobs = await getJobs(baseUrl);
  if (!sourceArg) {
    // 未指定來源時，先看素材資料夾內是否有唯一影片；否則取最新完成影片
    if (folder && existsSync(folder)) {
      const entries = await readdir(folder, { withFileTypes: true }).catch(() => []);
      const videos = entries.filter(entry => entry.isFile() && MEDIA_KINDS[extname(entry.name).toLowerCase()] === 'video');
      if (videos.length === 1) return resolveSource(baseUrl, join(folder, videos[0].name), folder);
      if (videos.length > 1) throw new Error(`資料夾 ${folder} 內有多支影片，請用 --source 指定其中一支`);
    }
    const latest = jobs.find(job => job.status === 'completed' && job.outputUrl && job.outputFilename.toLowerCase().endsWith('.mp4'));
    if (!latest) throw new Error('找不到已完成的影片任務，請用 --source 指定 jobId 或影片路徑');
    return { type: 'job', job: latest };
  }
  const job = jobs.find(item => item.id === sourceArg) ?? jobs.find(item => item.id.startsWith(sourceArg));
  if (job) return { type: 'job', job };
  const absPath = isAbsolute(sourceArg) ? sourceArg : resolve(process.cwd(), sourceArg);
  if (existsSync(absPath)) {
    const info = await readdir(absPath, { withFileTypes: true }).catch(() => undefined);
    if (info) {
      const videos = info.filter(entry => entry.isFile() && MEDIA_KINDS[extname(entry.name).toLowerCase()] === 'video');
      if (videos.length === 1) return resolveSource(baseUrl, join(absPath, videos[0].name), folder);
      if (!videos.length) throw new Error(`資料夾 ${absPath} 內找不到影片檔`);
      throw new Error(`資料夾 ${absPath} 內有多支影片，請用 --source 指定其中一支`);
    }
    if (MEDIA_KINDS[extname(absPath).toLowerCase()] === 'video') {
      const normalized = resolve(absPath).toLowerCase();
      const matched = jobs.find(item => item.outputPath && resolve(item.outputPath).toLowerCase() === normalized)
        ?? jobs.find(item => item.outputFilename && item.outputFilename.toLowerCase() === basename(absPath).toLowerCase());
      if (matched) return { type: 'job', job: matched };
      return { type: 'file', path: absPath };
    }
  }
  throw new Error(`找不到來源任務或影片：${sourceArg}`);
}

function buildSecondPassOptions(paths, scene, secondDims) {
  const preset = DEFAULTS.secondPass[scene];
  return {
    latentModel: paths.latentUpscaler,
    width: secondDims.width,
    height: secondDims.height,
    steps: preset.steps,
    denoise: preset.denoise,
    sampler: preset.sampler,
    cfg: preset.cfg,
  };
}

// 由既有任務複製出畫布二采請求（用於對二采／超分成片再二采，並強制清空 refmods）
function buildCanvasRequestFromJob(job, { paths, loras, scene, secondDims, probe, upscaler }) {
  const base = job.request;
  const clone = { ...base };
  delete clone.firstFrame;
  delete clone.lastFrame;
  delete clone.mask;
  delete clone.diffDiffusion;
  delete clone.facefix;
  delete clone.knots;
  delete clone.upscaleInput;
  delete clone.upscaler;
  delete clone.secondPassInput;
  delete clone.canvas;
  let mode = base.mode;
  if (mode === 'FL2VA' || mode === 'Upscale') mode = 'T2VA';
  const hasVisualRef = [...(base.refs ?? []), ...((base.shots ?? []).flatMap((shot) => shot.refs ?? []))]
    .some(ref => (ref.kind ?? MEDIA_KINDS[extname(ref.absPath).toLowerCase()]) !== 'audio');
  if (mode === 'Ref2VA' && !hasVisualRef) mode = 'T2VA';
  const secondPass = buildSecondPassOptions(paths, scene, secondDims);
  const shots = Array.isArray(base.shots) && base.shots.length ? base.shots : undefined;
  const frames = shots ? (shots[0].frames ?? alignFrames(probe.frames || 5)) : alignFrames(probe.frames || base.frames || 5);
  Object.assign(clone, {
    mode,
    width: secondDims.width,
    height: secondDims.height,
    frames,
    steps: secondPass.steps,
    sampler: secondPass.sampler,
    cfg: secondPass.cfg,
    seed: base.seed ?? -1,
    canvas: job.outputPath,
    denoise: secondPass.denoise,
    audio: base.audio === 'none' ? 'none' : job.outputPath,
    secondPass,
    secondPassMode: 'canvas',
    secondPassInput: job.outputPath,
    refmods: [],
    saveShots: base.saveShots ?? DEFAULTS.saveShots,
    checkpoint: base.checkpoint ?? paths.checkpoint,
    textEncoder: base.textEncoder ?? paths.textEncoder,
    videoVae: base.videoVae ?? paths.videoVae,
    audioVae: base.audioVae ?? paths.audioVae,
    loras: Array.isArray(base.loras) ? base.loras : loras,
    refs: Array.isArray(base.refs) ? base.refs : [],
    quant: base.quant ?? DEFAULTS.quant,
    vaeVideoDecQuant: base.vaeVideoDecQuant ?? DEFAULTS.vaeVideoDecQuant,
    spark: base.spark ?? DEFAULTS.spark,
    stepCache: base.stepCache ?? DEFAULTS.stepCache,
    vramBudget: base.vramBudget ?? DEFAULTS.vramBudget,
    crf: base.crf ?? DEFAULTS.crf,
    pixFmt: base.pixFmt ?? DEFAULTS.pixFmt,
    ...(upscaler ? { upscaler } : {}),
  });
  if (!String(clone.prompt ?? '').trim() && !shots) {
    throw new Error('來源任務缺少提示詞與分鏡，無法二采');
  }
  return clone;
}

async function submitAndWait(baseUrl, path, body, opts, label) {
  if (opts.dryRun) {
    console.log(`[dryRun] ${label}：POST ${path}`);
    console.log(JSON.stringify(body, null, 2));
    return;
  }
  const { job } = await apiJson(baseUrl, path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  console.log(`[submit] 已建立任務 ${job.id}（狀態：${job.status}）`);
  const finished = await waitForJob(baseUrl, job.id, opts.pollMs);
  const project = saveProjectOutputs(opts, finished);
  printResult(baseUrl, finished, project);
  // 二采／超分完成後同樣自動進行 T-008 證據準備
  runAutoAudit(opts, finished, project);
  return finished;
}

async function runSecondPassCommand(opts, baseUrl, withUpscale = false) {
  if (!existsSync(opts.folder)) throw new Error(`素材資料夾不存在：${opts.folder}`);
  const { paths, loras } = await resolveDefaults(baseUrl);
  // 二采+超分：同一個任務內接續套用超分；二采則不帶 upscaler
  const upscaler = withUpscale ? { model: opts.upscalerModel, quant: 'auto' } : undefined;
  const source = await resolveSource(baseUrl, opts.source, opts.folder);
  const commandLabel = withUpscale ? '二采+超分' : '二采';
  if (source.type === 'job') {
    const job = source.job;
    if (job.status !== 'completed') throw new Error(`來源任務 ${job.id} 尚未完成（狀態：${job.status}）`);
    const probe = probeVideo(job.outputPath);
    const fallbackDims = job.request.secondPass?.width && job.request.secondPass?.height
      ? { width: job.request.secondPass.width, height: job.request.secondPass.height }
      : { width: job.request.width, height: job.request.height };
    const baseDims = probe.width > 0 && probe.height > 0 ? { width: probe.width, height: probe.height } : fallbackDims;
    const secondDims = computeSecondPassDimensions(baseDims.width, baseDims.height, opts.secondPassMp);
    console.log(`[plan] ${commandLabel}來源任務=${job.id} 輸出=${job.outputPath} 尺寸=${secondDims.width}x${secondDims.height}（${opts.secondPassMp}MP）${withUpscale ? ` 超分=${upscaler.model}` : ''}`);
    if (job.request.mode !== 'Upscale' && !job.request.secondPass) {
      // 已完成的一采成片：使用一鍵二采端點（保留來源提示詞、分鏡、refs、LoRA）；二采+超分同時帶 upscaler
      const secondPass = buildSecondPassOptions(paths, opts.scene, secondDims);
      await submitAndWait(baseUrl, `/api/jobs/${job.id}/second-pass`, { secondPass, ...(upscaler ? { upscaler } : {}) }, opts, withUpscale ? '一鍵二采+超分請求' : '一鍵二采請求');
      return;
    }
    // 二采／超分成片：直接建立 canvas 精修任務，不重跑一采，並清空 refmods
    const request = buildCanvasRequestFromJob(job, { paths, loras, scene: opts.scene, secondDims, probe, upscaler });
    console.log(`[plan] 來源為二采或超分成片，改用 canvas 精修並清空 refmods；分鏡數=${request.shots?.length ?? 0}${withUpscale ? ` 超分=${upscaler.model}` : ''}`);
    await submitAndWait(baseUrl, '/api/jobs', request, opts, withUpscale ? '二采+超分 canvas 請求' : '二采 canvas 請求');
    return;
  }
  // 任意影片檔：可用 --shotsFile（分段 storyboard）或 --promptFile（單鏡重抽）顯式準備；否則需資料夾提供提示詞與 refs
  if (!opts.folder && !opts.shotsFile && !opts.promptFile) throw new Error(`對非任務來源的影片執行${commandLabel}，需要用 --folder 指定提示詞與素材資料夾`);
  const probe = probeVideo(source.path);
  if (!probe.width || !probe.height) throw new Error(`無法讀取來源影片尺寸：${source.path}`);
  const prepared = (opts.shotsFile || opts.promptFile)
    ? await prepareExplicitMaterials({ baseUrl, opts, videoFrames: probe.frames })
    : await prepareMaterials({ baseUrl, folder: opts.folder, opts, upload: !opts.dryRun && !(opts.refsList && opts.refsList.length) });
  if (!(opts.shotsFile || opts.promptFile) && opts.refsList && opts.refsList.length) {
    const uploadedRefs = [];
    for (const absPath of opts.refsList) {
      if (opts.dryRun) { uploadedRefs.push({ absPath, kind: MEDIA_KINDS[extname(absPath).toLowerCase()] || 'image' }); continue; }
      const uploaded = await uploadMedia(baseUrl, absPath);
      uploadedRefs.push({ absPath: uploaded.absPath, kind: uploaded.kind });
    }
    prepared.refs = uploadedRefs;
  }
  if (prepared.refs.length > 9) throw new Error(`參考圖 ${prepared.refs.length} 張超過 TELA 單次上限 9 張`);
  const secondDims = computeSecondPassDimensions(probe.width, probe.height, opts.secondPassMp);
  const multiShot = prepared.shots.length >= 2;
  const singleShot = prepared.shots.length === 1 ? prepared.shots[0] : undefined;
  const secondPass = buildSecondPassOptions(paths, opts.scene, secondDims);
  const frames = multiShot ? prepared.shots[0].frames : alignFrames(probe.frames || prepared.shots[0].frames);
  const request = {
    mode: 'Ref2VA',
    prompt: multiShot ? '' : (singleShot?.prompt ?? ''),
    ...(prepared.negativePrompt ? { negativePrompt: prepared.negativePrompt } : {}),
    width: secondDims.width,
    height: secondDims.height,
    frames,
    ...modelFields(paths),
    loras,
    refs: prepared.refs,
    refmods: [],
    sampler: secondPass.sampler,
    steps: secondPass.steps,
    cfg: secondPass.cfg,
    seed: -1,
    audio: probe.hasAudio ? source.path : 'none',
    ...baseAccelerationFields(),
    ...(opts.scene === 'action' ? actionAccelerationFields(prepared.shots) : {}),
    canvas: source.path,
    denoise: secondPass.denoise,
    secondPass,
    secondPassMode: 'canvas',
    secondPassInput: source.path,
    saveShots: DEFAULTS.saveShots,
    ...(upscaler ? { upscaler } : {}),
    ...(multiShot ? { shots: prepared.shots } : {}),
  };
  console.log(`[plan] ${commandLabel}任意影片=${source.path} 輸出=${secondDims.width}x${secondDims.height} 分鏡數=${prepared.shots.length}${withUpscale ? ` 超分=${upscaler.model}` : ''}`);
  await submitAndWait(baseUrl, '/api/jobs', request, opts, withUpscale ? '二采+超分 canvas 請求' : '二采 canvas 請求');
}

function upscalerScale(model) {
  if (model === 'relayvsr-x4') return 4;
  if (model === 'relayvsr-x2' || model === 'seedvr2' || model === 'seedvr2-7b' || model === 'relayvsr') return 2;
  return 2;
}

async function runUpscaleCommand(opts, baseUrl) {
  if (!existsSync(opts.folder)) throw new Error(`素材資料夾不存在：${opts.folder}`);
  const { paths, loras } = await resolveDefaults(baseUrl);
  const upscaler = { model: opts.upscalerModel, quant: 'auto' };
  const source = await resolveSource(baseUrl, opts.source, opts.folder);
  if (source.type === 'job') {
    const job = source.job;
    if (job.status !== 'completed') throw new Error(`來源任務 ${job.id} 尚未完成（狀態：${job.status}）`);
    console.log(`[plan] 超分來源任務=${job.id} 輸出=${job.outputPath} 超分模型=${upscaler.model}`);
    await submitAndWait(baseUrl, `/api/jobs/${job.id}/upscale`, { upscaler }, opts, '一鍵超分請求');
    return;
  }
  const probe = probeVideo(source.path);
  if (!probe.width || !probe.height) throw new Error(`無法讀取來源影片尺寸：${source.path}`);
  const scale = upscalerScale(upscaler.model);
  const request = {
    mode: 'Upscale',
    prompt: '',
    width: probe.width * scale,
    height: probe.height * scale,
    frames: probe.frames || 5,
    upscaleInput: source.path,
    upscaler,
    vramBudget: DEFAULTS.vramBudget,
    crf: DEFAULTS.crf,
    pixFmt: DEFAULTS.pixFmt,
  };
  console.log(`[plan] 超分任意影片=${source.path} 輸出=${request.width}x${request.height} 超分模型=${upscaler.model}`);
  // 保留未使用的 paths/loras 解構以便未來擴充來源素材；此處不建立提示詞
  void paths;
  void loras;
  await submitAndWait(baseUrl, '/api/jobs', request, opts, '超分請求');
}

async function main() {
  const argv = process.argv.slice(2);
  if (!argv.length || argv[0] === '--help' || argv[0] === '-h') {
    console.log(helpText());
    process.exit(argv.length ? 0 : 1);
  }
  const { commandRaw, opts: rawOpts, positional } = parseArgs(argv);
  if (rawOpts.help || !commandRaw) {
    console.log(helpText());
    process.exit(rawOpts.help ? 0 : 1);
  }
  const command = COMMAND_ALIASES[commandRaw];
  if (!command) throw new Error(`未知指令「${commandRaw}」，可用：抽卡、試片、成片、二采、二采+超分、超分、人臉修復`);
  const opts = normalizeOptions(rawOpts, command, positional);
  if (opts.repo) {
    const synced = await syncGitHubRepo(opts);
    opts.folder = synced.folder;
    opts.branchDir = synced.branchDir;
  }
  await ensureServer(opts.url, opts.allowMock);
  if (['draw', 'test', 'final'].includes(command)) {
    await runGenerate(command, opts, opts.url);
  } else if (command === 'secondPass' || command === 'secondPassUpscale') {
    await runSecondPassCommand(opts, opts.url, command === 'secondPassUpscale');
  } else if (command === 'upscale') {
    await runUpscaleCommand(opts, opts.url);
  } else if (command === 'faceFix') {
    await runFaceFixCommand(opts, opts.url);
  }
}

main().catch(error => {
  console.error(`[error] ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
});
