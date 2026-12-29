#!/usr/bin/env node
// v0-projectsSync：Projects 倉庫（fisherlo1995/projects）目錄建立與每步同步（零依賴，用系統 git）
//
// 用法：
//   node projectsSync.mjs ensure
//   node projectsSync.mjs pull            ← 每一步開始前必做：先拉取 GitHub 最新版
//   node projectsSync.mjs new-product --product <productSlug> [--noPush]
//   node projectsSync.mjs new-video   --product <productSlug> --video <videoSlug> [--noPush]
//   node projectsSync.mjs sync --path <productSlug | productSlug/videoSlug | productSlug/videoSlug/T-00x> [--message <msg>] [--noPush]
//   node projectsSync.mjs status
//   node projectsSync.mjs adopt           ← 把已存在但未係 git 倉庫的 Projects 目錄接上 fisherlo1995/projects（保留本機檔案）
//   node projectsSync.mjs remove --path <相對路徑> [--message <msg>]   ← 刪除並 commit＋push（維護用）
//   node projectsSync.mjs sync-skills --dir <目標目錄> [--repo <url>] [--branch main] [--lowercase] [--dirs-only] [--clean] [--prune-prefix "t0-,t1-,t2-,t3-,t4-,t5-,t6-,t7-,t8-,t9-,t-"]  ← 用 GitHub 最新版覆蓋本機 skills 目錄（維護用；預設保留目標目錄其他技能）
//   node projectsSync.mjs list-skills --dir <目標目錄>  ← 列出目錄內技能條目（維護用）
//
// 共通選項：--root <Projects 倉庫根>
// 環境變數：T_PROJECTS_DIR（或 Z_PROJECTS_DIR；本機 Projects 倉庫路徑；預設 Windows E:\projects）
//           T_PROJECTS_REPO（或 Z_PROJECTS_REPO；預設 fisherlo1995/projects）
//           T_PROJECTS_REMOTE（或 Z_PROJECTS_REMOTE；預設 https://github.com/fisherlo1995/projects.git）
//
// 規則：
//   - 每一步（P-001～T-009；技能 t1～t9）開始時先 `pull`（拉取遠端更新）
//   - 新產品 → 在 Projects 根建立 <productSlug>/
//   - 同一產品有新參考視頻（T-002 起）→ 在 <productSlug>/ 下建立 <videoSlug>/
//   - 每完成一步（質量門 PASS + HTML 出齊）→ sync --path <productSlug>/<videoSlug>/T-00x
//     （P-001 是產品級：sync --path <productSlug>/P-001）

import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, isAbsolute, join, relative, resolve } from 'node:path';

const REPO_SLUG = process.env.T_PROJECTS_REPO || process.env.Z_PROJECTS_REPO || 'fisherlo1995/projects';
const REPO_URL = process.env.T_PROJECTS_REMOTE || process.env.Z_PROJECTS_REMOTE || `https://github.com/${REPO_SLUG}.git`;
const DEFAULT_DIRS = ['E:\\projects'];
const DEFAULT_DIR = DEFAULT_DIRS[0];
const SLUG_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,60}$/;

function git(cwd, args, { allowFail = false, input = undefined } = {}) {
  try {
    const opts = {
      encoding: 'utf8',
      stdio: [input !== undefined ? 'pipe' : 'ignore', 'pipe', 'pipe'],
      maxBuffer: 64 * 1024 * 1024,
    };
    if (input !== undefined) opts.input = input;
    const stdout = execFileSync('git', ['-C', cwd, ...args], opts);
    return { ok: true, stdout: stdout.trim(), stderr: '' };
  } catch (e) {
    const res = {
      ok: false,
      stdout: String(e.stdout || '').trim(),
      stderr: String(e.stderr || '').trim() || String(e.message || ''),
    };
    if (allowFail) return res;
    throw new Error(`git ${args.join(' ')} 失敗：${res.stderr || res.stdout}`);
  }
}

function parseArgs(argv) {
  const rest = [];
  const opts = {};
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a.startsWith('--')) {
      const key = a.slice(2);
      const next = argv[i + 1];
      if (next !== undefined && !next.startsWith('--')) {
        opts[key] = next;
        i += 1;
      } else {
        opts[key] = true;
      }
    } else {
      rest.push(a);
    }
  }
  return { cmd: rest[0], args: rest.slice(1), opts };
}

function fail(message, extra = {}) {
  console.log(JSON.stringify({ ok: false, error: message, ...extra }, null, 2));
  process.exit(1);
}

function isGitRepo(dir) {
  return existsSync(join(dir, '.git'));
}

function isNonEmptyDir(dir) {
  return existsSync(dir) && readdirSync(dir).filter(n => n !== '.DS_Store').length > 0;
}

function cloneInto(dir) {
  mkdirSync(dirname(dir), { recursive: true });
  try {
    execFileSync('git', ['clone', REPO_URL, dir], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  } catch (e) {
    const detail = String(e.stderr || e.message || '').trim();
    throw new Error(
      `clone ${REPO_URL} 失敗：${detail}\n` +
      `請先確認 GitHub 認證（git credential、gh auth login 或 SSH key），` +
      `或手動 clone 後以 --root／T_PROJECTS_DIR 指定正確路徑。`
    );
  }
}

function explicitRoot(opts) {
  if (opts.root) return resolve(String(opts.root));
  if (process.env.T_PROJECTS_DIR) return resolve(process.env.T_PROJECTS_DIR);
  if (process.env.Z_PROJECTS_DIR) return resolve(process.env.Z_PROJECTS_DIR);
  return null;
}

function resolveRoot(opts) {
  const explicit = explicitRoot(opts);

  if (explicit) {
    if (isGitRepo(explicit)) return explicit;
    if (!existsSync(explicit)) {
      cloneInto(explicit);
      return explicit;
    }
    if (!isNonEmptyDir(explicit)) {
      cloneInto(explicit);
      return explicit;
    }
    throw new Error(
      `目錄存在但不是 git 倉庫：${explicit}。請先執行 \`r0-sync.mjs adopt --root "${explicit}"\` 接上 ${REPO_URL}（保留本機檔案），` +
      `或先 clone／清空該目錄後重試。`
    );
  }

  const candidates = [...DEFAULT_DIRS, resolve(process.cwd(), 'projects'), resolve(process.cwd(), 'Projects')];
  for (const cand of candidates) {
    if (isGitRepo(cand)) return cand;
  }

  const cwd = process.cwd();
  if (isGitRepo(cwd)) {
    const r = git(cwd, ['remote', 'get-url', 'origin'], { allowFail: true });
    if (r.ok && /\/projects(\.git)?$/i.test(r.stdout)) return cwd;
  }

  if (existsSync(DEFAULT_DIR)) {
    if (!isNonEmptyDir(DEFAULT_DIR)) {
      cloneInto(DEFAULT_DIR);
      return DEFAULT_DIR;
    }
    throw new Error(
      `預設 Projects 目錄存在但不是 git 倉庫：${DEFAULT_DIR}。請先執行 \`r0-sync.mjs adopt\` 接上 ${REPO_URL}（保留本機檔案），` +
      `或用 --root／T_PROJECTS_DIR 指定。`
    );
  }

  cloneInto(DEFAULT_DIR);
  return DEFAULT_DIR;
}

function validateSlug(slug, label) {
  if (!slug || typeof slug !== 'string') throw new Error(`缺少 --${label}（例 ${label} myProduct）`);
  if (!SLUG_RE.test(slug) || /^\.+$/.test(slug)) {
    throw new Error(`${label}「${slug}」不合法：只可用英文字母、數字、. _ -，且要以字母或數字開頭（例 kuFeiShaCharger、douyin-7412345678901）。`);
  }
  if (/^[ZT]-00[0-9]$/i.test(slug)) throw new Error(`${label} 不可以叫 Z-00x／T-00x（那是步驟目錄名）。`);
  return slug;
}

function defaultMessage(rel) {
  const parts = rel.split('/');
  if (parts.length === 2 && /^[ZT]-001$/i.test(parts[1])) {
    return `${parts[1].toUpperCase()}：${parts[0]} 產品分析`;
  }
  const m = rel.match(/^([^/]+)\/([^/]+)\/([ZT]-00[1-9])$/i);
  if (m) return `${m[3].toUpperCase()}：${m[1]}/${m[2]} 完成同步`;
  if (parts.length === 2) return `新視頻：${parts[0]}/${parts[1]}`;
  if (parts.length === 1) return `新產品：${parts[0]}`;
  return `同步：${rel}`;
}

function currentBranch(root) {
  return git(root, ['rev-parse', '--abbrev-ref', 'HEAD'], { allowFail: true }).stdout || 'main';
}

function dirtyList(root) {
  return git(root, ['status', '--porcelain'], { allowFail: true }).stdout.split('\n').filter(Boolean);
}

function aheadBehind(root, branch) {
  const counts = git(root, ['rev-list', '--left-right', '--count', `HEAD...origin/${branch}`], { allowFail: true });
  if (!counts.ok || !counts.stdout) return { ahead: null, behind: null };
  const [a, b] = counts.stdout.split(/\s+/).map(Number);
  return { ahead: a, behind: b };
}

function doPull(root) {
  const branch = currentBranch(root);
  const headBefore = git(root, ['rev-parse', '--short', 'HEAD'], { allowFail: true }).stdout || '';
  const dirtyBefore = dirtyList(root);
  const fetched = git(root, ['fetch', 'origin', branch], { allowFail: true });
  if (!fetched.ok) {
    return {
      ok: false,
      repo: REPO_SLUG,
      root,
      branch,
      updated: false,
      head: headBefore,
      dirty: dirtyBefore,
      error: `git fetch origin ${branch} 失敗：${fetched.stderr || fetched.stdout}`,
      hint: '請檢查 GitHub 認證／網路後重跑同一 pull 命令。',
    };
  }
  const before = aheadBehind(root, branch);
  const remoteHeadBefore = git(root, ['rev-parse', '--short', `origin/${branch}`], { allowFail: true }).stdout || '';
  const behindBefore = before.behind ?? 0;
  const aheadBefore = before.ahead ?? 0;
  let updated = false;
  let pullOutput = null;
  let pullError = null;

  if (behindBefore > 0) {
    const pr = git(root, ['pull', '--rebase', '--autostash', 'origin', branch], { allowFail: true });
    pullOutput = [pr.stdout, pr.stderr].filter(Boolean).join('\n').trim() || null;
    if (pr.ok) {
      updated = true;
    } else {
      pullError = pullOutput || 'git pull --rebase --autostash 失敗';
    }
  }

  const head = git(root, ['rev-parse', '--short', 'HEAD'], { allowFail: true }).stdout || '';
  const remoteHead = git(root, ['rev-parse', '--short', `origin/${branch}`], { allowFail: true }).stdout || '';
  const after = pullError ? { ahead: aheadBefore, behind: behindBefore } : aheadBehind(root, branch);
  const dirtyAfter = dirtyList(root);
  const out = {
    ok: !pullError,
    repo: REPO_SLUG,
    root,
    branch,
    updated,
    pulledCommits: behindBefore,
    behindBefore,
    aheadBefore,
    head,
    remoteHead: remoteHeadBefore,
    behind: after.behind,
    ahead: after.ahead,
    dirtyBefore,
    dirty: dirtyAfter,
    clean: dirtyAfter.length === 0,
    message: pullError
      ? '已 fetch，但拉取（rebase）失敗；請先解決衝突／未追蹤檔案衝突再繼續'
      : (updated ? `已同步遠端 ${behindBefore} 個新 commit` : '已是最新，無需拉取'),
  };
  if (pullOutput) out.pullOutput = pullOutput;
  if (pullError) {
    out.error = `pull 失敗：${pullError}`;
    out.hint = '請在本機專案目錄解決 git 衝突或未追蹤檔案衝突，完成後重跑 pull；未同步前不要開始該步。';
  }
  return out;
}

function tryPush(root, branch) {
  return git(root, ['push', 'origin', `HEAD:refs/heads/${branch}`], { allowFail: true });
}

function doSync(root, relArg, message, { push = true, allowMissing = false } = {}) {
  if (!relArg) throw new Error('缺少 --path（例 --path <productSlug>/<videoSlug>/T-004，或 --path <productSlug>/P-001）');
  const abs = resolve(root, relArg);
  const rootAbs = resolve(root);
  const relCheck = relative(rootAbs, abs);
  if (relCheck === '..' || relCheck.startsWith('..' + (process.platform === 'win32' ? '\\' : '/')) || isAbsolute(relCheck)) {
    throw new Error(`路徑必須在 Projects 倉庫內：${relArg}`);
  }
  if (!existsSync(abs) && !allowMissing) throw new Error(`路徑不存在：${relArg}（請先完成該步產出；新產品／新視頻先用 new-product／new-video）`);
  const rel = relative(rootAbs, abs).split('\\').join('/') || '.';

  // 若路徑原本是未追蹤檔案且已被 rm 刪除，git add 會報 pathspec 不符；此情況視為沒有待提交變更
  const tracked = git(root, ['ls-files', '--', rel], { allowFail: true }).stdout.trim();
  let files = [];
  if (existsSync(abs) || tracked) {
    git(root, ['add', '-A', '--', rel]);
    const staged = git(root, ['diff', '--cached', '--name-only', '--', rel], { allowFail: true });
    files = staged.stdout ? staged.stdout.split('\n').filter(Boolean) : [];
  }

  let commit = null;
  let commitMsg = null;
  if (files.length) {
    const hasName = git(root, ['config', 'user.name'], { allowFail: true }).stdout;
    const hasEmail = git(root, ['config', 'user.email'], { allowFail: true }).stdout;
    const cfg = [];
    if (!hasName) cfg.push('-c', 'user.name=Z-Series');
    if (!hasEmail) cfg.push('-c', 'user.email=z-series@local');
    commitMsg = message || defaultMessage(rel);
    git(root, [...cfg, 'commit', '-m', commitMsg, '--', rel]);
    commit = git(root, ['rev-parse', 'HEAD']).stdout;
  }

  const branch = currentBranch(root);
  let pushed = false;
  let pushError = null;
  let pull = null;
  if (push) {
    let pr = tryPush(root, branch);
    if (!pr.ok) {
      pull = git(root, ['pull', '--rebase', '--autostash', 'origin', branch], { allowFail: true });
      pr = tryPush(root, branch);
      if (!pr.ok) {
        pushError = (pr.stderr || pr.stdout || 'git push 失敗') + (pull.ok ? '' : `\n（rebase 也失敗：${pull.stderr || pull.stdout}）`);
      }
    }
    pushed = pr.ok;
  }

  const out = {
    ok: pushError ? false : true,
    repo: REPO_SLUG,
    root,
    branch,
    path: rel,
    message: commitMsg,
    committed: Boolean(commit),
    commit: commit ? commit.slice(0, 7) : null,
    commitFull: commit,
    pushed,
    files,
    url: `https://github.com/${REPO_SLUG}/tree/${branch}/${rel}`,
  };
  if (pull && !pull.ok) out.pullError = (pull.stderr || pull.stdout || '').trim();
  if (commit) out.commitUrl = `https://github.com/${REPO_SLUG}/commit/${commit}`;
  if (pushError) {
    out.error = `已 commit 但 push 失敗：${pushError}`;
    out.hint = '請檢查 GitHub 認證／網路（git credential、gh auth login 或 SSH key），修好後重跑同一 v0-sync sync 命令即可。';
  }
  return out;
}

function ensureInfo(root) {
  const branch = currentBranch(root);
  const remote = git(root, ['remote', 'get-url', 'origin'], { allowFail: true }).stdout || '';
  const head = git(root, ['rev-parse', '--short', 'HEAD'], { allowFail: true }).stdout || '';
  const dirty = dirtyList(root);
  const ab = aheadBehind(root, branch);
  return { ok: true, repo: REPO_SLUG, root, branch, remote, head, dirty, clean: dirty.length === 0, ahead: ab.ahead, behind: ab.behind };
}

function cmdAdopt(opts) {
  const root = opts.root
    ? resolve(String(opts.root))
    : (process.env.T_PROJECTS_DIR ? resolve(process.env.T_PROJECTS_DIR) : (process.env.Z_PROJECTS_DIR ? resolve(process.env.Z_PROJECTS_DIR) : DEFAULT_DIR));
  if (isGitRepo(root)) {
    return { ...ensureInfo(root), adopted: false, note: '已經是 git 倉庫，無需 adopt' };
  }
  const existed = existsSync(root);
  if (!existed || !isNonEmptyDir(root)) {
    if (!existed) mkdirSync(root, { recursive: true });
    cloneInto(root);
    return { ...ensureInfo(root), adopted: false, cloned: true, note: '目錄為空或不存在，已直接 clone' };
  }

  const tmp = `${root}.__adopt_tmp`;
  rmSync(tmp, { recursive: true, force: true });
  cloneInto(tmp);
  const remoteHead = git(tmp, ['rev-parse', '--short', 'HEAD'], { allowFail: true }).stdout || '';

  // 搬 .git 進原本目錄（保留裡面所有本機檔案，不覆蓋、不刪除）
  cpSync(join(tmp, '.git'), join(root, '.git'), { recursive: true });
  // 遠端追蹤但本機缺少的檔案（工作區顯示 deleted）還原；本機已有但內容不同的檔案保留為 modified
  const st = dirtyList(root);
  const restored = [];
  for (const line of st) {
    if (/^ ?D /.test(line)) {
      const p = line.slice(3).trim();
      const co = git(root, ['checkout', '--', p], { allowFail: true });
      if (co.ok) restored.push(p);
    }
  }
  rmSync(tmp, { recursive: true, force: true });
  const info = ensureInfo(root);
  return {
    ...info,
    adopted: true,
    restoredFromRemote: restored,
    note: '已接上 fisherlo1995/projects：.git 已放入原目錄，本機原有檔案全部保留（內容不同的顯示為 modified），遠端有但本機缺的已還原。',
  };
}


function cmdRemove(root, relArg, message, { push = true } = {}) {
  if (!relArg) throw new Error('缺少 --path（相對 Projects 倉庫根的路徑）');
  const abs = resolve(root, relArg);
  const rootAbs = resolve(root);
  const relCheck = relative(rootAbs, abs);
  if (relCheck === '..' || relCheck.startsWith('..' + (process.platform === 'win32' ? '\\' : '/')) || isAbsolute(relCheck)) {
    throw new Error(`路徑必須在 Projects 倉庫內：${relArg}`);
  }
  const rel = relative(rootAbs, abs).split('\\').join('/') || '.';
  if (rel === '.') throw new Error('不可以刪除 Projects 倉庫根目錄');
  if (!existsSync(abs)) throw new Error(`路徑不存在：${relArg}`);
  rmSync(abs, { recursive: true, force: true });
  return doSync(root, rel, message || `刪除：${rel}`, { push, allowMissing: true });
}

function sleepSync(ms) {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

function retryPush(root, branch, attempts = 6) {
  let lastErr = '';
  for (let a = 0; a < attempts; a += 1) {
    const pr = tryPush(root, branch);
    if (pr.ok) return { ok: true, attempts: a + 1 };
    lastErr = (pr.stderr || pr.stdout || 'git push 失敗').trim();
    if (a < attempts - 1) sleepSync(4000 * (a + 1));
  }
  return { ok: false, attempts, error: lastErr };
}

// 維護用：把 HEAD 指標重設到指定 commit（預設 HEAD~1），工作區檔案保留。
function cmdReset(opts) {
  const root = resolveRoot(opts);
  if (!isGitRepo(root)) throw new Error(`不是 git 倉庫：${root}`);
  if (opts.yes !== true && opts.yes !== 'true') throw new Error('reset 需要加 --yes 確認');
  const mode = opts.mode ? String(opts.mode) : 'mixed';
  if (!['soft', 'mixed'].includes(mode)) throw new Error('reset 只允許 --mode soft|mixed（不支援 hard，避免刪工作區檔案）');
  const to = opts.to ? String(opts.to) : 'HEAD~1';
  const before = git(root, ['rev-parse', '--short', 'HEAD'], { allowFail: true }).stdout || '';
  const r = git(root, ['reset', `--${mode}`, to], { allowFail: true });
  if (!r.ok) throw new Error(`git reset 失敗：${r.stderr || r.stdout}`);
  return {
    ok: true, root, before, after: git(root, ['rev-parse', '--short', 'HEAD'], { allowFail: true }).stdout || '',
    mode, to, dirty: dirtyList(root).length,
  };
}

// 維護用：把大量檔案（例如併入 Projects 的產品目錄）按大小分批 commit＋push，
// 避免單次 git push 超過 GitHub 2GB 上限。已 commit 的檔案會自動略過，可重跑續傳。
function cmdSyncBatches(opts) {
  const root = resolveRoot(opts);
  if (!isGitRepo(root)) throw new Error(`不是 git 倉庫：${root}`);
  const relArg = opts.path;
  if (!relArg) throw new Error('缺少 --path（要分批同步的相對路徑）');
  const abs = resolve(root, String(relArg));
  const rootAbs = resolve(root);
  const relCheck = relative(rootAbs, abs);
  if (relCheck === '..' || relCheck.startsWith('..' + (process.platform === 'win32' ? '\\' : '/')) || isAbsolute(relCheck)) {
    throw new Error(`路徑必須在 Projects 倉庫內：${relArg}`);
  }
  if (!existsSync(abs)) throw new Error(`路徑不存在：${relArg}`);
  const maxMb = Math.max(1, Number(opts['max-mb'] || 600));
  const batchBytes = maxMb * 1024 * 1024;
  const branch = currentBranch(root);

  const stagedBefore = git(root, ['diff', '--cached', '--name-only'], { allowFail: true }).stdout.trim();
  if (stagedBefore) throw new Error('index 有已 staged 變更；請先 commit／reset 後再執行 sync-batches');

  const abBefore = aheadBehind(root, branch);
  if ((abBefore.ahead || 0) > 0) {
    const pushFirst = retryPush(root, branch);
    if (!pushFirst.ok) {
      return { ok: false, root, branch, error: `已有 ${abBefore.ahead} 個未推送 commit，推送失敗：${pushFirst.error}` };
    }
  }

  const files = [];
  let totalBytes = 0;
  let skipped = 0;
  const walk = (dir) => {
    for (const ent of readdirSync(dir, { withFileTypes: true })) {
      if (ent.name === '.git' || ent.name === '.DS_Store') continue;
      const p = join(dir, ent.name);
      if (ent.isDirectory()) walk(p);
      else if (ent.isFile()) {
        const st = statSync(p);
        totalBytes += st.size;
        files.push({ rel: relative(rootAbs, p).split('\\').join('/'), size: st.size });
      }
    }
  };
  if (statSync(abs).isDirectory()) walk(abs);
  else files.push({ rel: relative(rootAbs, abs).split('\\').join('/'), size: statSync(abs).size });
  files.sort((a, b) => a.rel.localeCompare(b.rel));
  let usable = files;
  let ignoredFiles = 0;
  if (usable.length) {
    const gi = git(root, ['check-ignore', '--stdin'], { allowFail: true, input: usable.map(f => f.rel).join('\n') + '\n' });
    const ignored = new Set((gi.stdout || '').split('\n').map(x => x.trim()).filter(Boolean));
    if (ignored.size) {
      ignoredFiles = ignored.size;
      usable = usable.filter(f => !ignored.has(f.rel));
      totalBytes = usable.reduce((s, f) => s + f.size, 0);
    }
  }

  const batches = [];
  let cur = [], curBytes = 0;
  const flush = () => { if (cur.length) { batches.push({ files: cur, bytes: curBytes }); cur = []; curBytes = 0; } };
  for (const f of usable) {
    if (f.size >= batchBytes) { flush(); batches.push({ files: [f], bytes: f.size }); continue; }
    if (cur.length && curBytes + f.size > batchBytes) flush();
    cur.push(f); curBytes += f.size;
  }
  flush();

  const msgBase = opts.message ? String(opts.message) : `分批同步：${relArg}`;
  const results = [];
  for (let i = 0; i < batches.length; i += 1) {
    const b = batches[i];
    const pf = join(tmpdir(), `t0-batch-${process.pid}-${i}.txt`).split('\\').join('/');
    writeFileSync(pf, b.files.map(x => x.rel).join('\n') + '\n', 'utf8');
    const add = git(root, ['--literal-pathspecs', 'add', '-A', `--pathspec-from-file=${pf}`], { allowFail: true });
    rmSync(pf, { force: true });
    if (!add.ok) throw new Error(`git add 第 ${i + 1}/${batches.length} 批失敗：${add.stderr || add.stdout}`);
    const stagedFiles = git(root, ['diff', '--cached', '--name-only'], { allowFail: true }).stdout.split('\n').filter(Boolean);
    if (!stagedFiles.length) { skipped += 1; continue; }
    const commit = git(root, ['-c', 'gc.auto=0', '-c', 'maintenance.auto=false', 'commit', '-m', `${msgBase}（批次 ${i + 1}/${batches.length}）`], { allowFail: true });
    if (!commit.ok) throw new Error(`git commit 第 ${i + 1}/${batches.length} 批失敗：${commit.stderr || commit.stdout}`);
    const sha = git(root, ['rev-parse', '--short', 'HEAD'], { allowFail: true }).stdout || '';
    const pushed = retryPush(root, branch);
    const info = { batch: i + 1, totalBatches: batches.length, files: stagedFiles.length, mb: +(b.bytes / 1048576).toFixed(1), commit: sha, pushed: pushed.ok };
    results.push(info);
    if (!pushed.ok) {
      return {
        ok: false, root, branch, path: relative(rootAbs, abs).split('\\').join('/'),
        message: msgBase, maxMb, batches: batches.length, completed: results,
        error: `第 ${i + 1}/${batches.length} 批已 commit（${sha}）但 push 失敗：${pushed.error}`,
        hint: '重跑同一 sync-batches 命令會先推送未推送 commit，再繼續剩餘批次。',
      };
    }
  }
  const head = git(root, ['rev-parse', '--short', 'HEAD'], { allowFail: true }).stdout || '';
  return {
    ok: true, root, branch, path: relative(rootAbs, abs).split('\\').join('/'),
    message: msgBase, totalFiles: usable.length, ignoredFiles, totalMB: +(totalBytes / 1048576).toFixed(1),
    maxMb, batches: batches.length, skippedAlreadyCommittedBatches: skipped,
    completed: results, head,
  };
}

function cmdSyncSkills(opts) {
  const dirArg = opts.dir;
  if (!dirArg) throw new Error('缺少 --dir（要更新的本機 skills 目錄，例 --dir "skills/T-telaPipeline"）');
  const target = resolve(String(dirArg));
  const repo = opts.repo ? String(opts.repo) : 'https://github.com/fisherlo1995/T-telaPipeline.git';
  const branch = opts.branch ? String(opts.branch) : 'main';
  const lowercase = opts.lowercase === true || opts.lowercase === 'true';
  const clean = opts.clean === true || opts.clean === 'true';
  const dirsOnly = opts['dirs-only'] === true || opts['dirs-only'] === 'true';
  const prunePrefixes = opts['prune-prefix'] ? String(opts['prune-prefix']).split(',').map(x => x.trim()).filter(Boolean) : [];
  if (!existsSync(target)) throw new Error(`目標目錄不存在：${target}`);
  const tmp = `${target}.__sync_tmp`;
  rmSync(tmp, { recursive: true, force: true });
  mkdirSync(dirname(tmp), { recursive: true });
  try {
    execFileSync('git', ['clone', '--depth', '1', '--branch', branch, repo, tmp], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  } catch (e) {
    const detail = String(e.stderr || e.message || '').trim();
    rmSync(tmp, { recursive: true, force: true });
    throw new Error(`clone ${repo} 失敗：${detail}`);
  }
  const srcHead = git(tmp, ['rev-parse', '--short', 'HEAD'], { allowFail: true }).stdout || '';
  const tmpEntries = readdirSync(tmp, { withFileTypes: true })
    .filter(e => e.name !== '.git' && e.name !== '.DS_Store' && (!dirsOnly || e.isDirectory()))
    .map(e => e.name);
  const srcEntries = tmpEntries;
  const mapped = srcEntries.map(name => ({ srcName: name, dstName: lowercase ? name.toLowerCase() : name }));
  const dstNames = mapped.map(m => m.dstName);
  const curEntries = readdirSync(target, { withFileTypes: true })
    .filter(e => e.name !== '.git' && e.name !== '.DS_Store' && (!dirsOnly || e.isDirectory()))
    .map(e => e.name);
  const removed = [];
  for (const entry of curEntries) {
    if (dstNames.includes(entry)) continue;
    const targeted = clean || (prunePrefixes.length > 0 && prunePrefixes.some(p => entry.startsWith(p) || (lowercase && entry.startsWith(p.toLowerCase()))));
    if (targeted) {
      rmSync(join(target, entry), { recursive: true, force: true });
      removed.push(entry);
    }
  }
  let copied = 0;
  for (const { srcName, dstName } of mapped) {
    const src = join(tmp, srcName);
    const dst = join(target, dstName);
    rmSync(dst, { recursive: true, force: true });
    cpSync(src, dst, { recursive: true, force: true });
    copied += 1;
  }
  rmSync(tmp, { recursive: true, force: true });
  return {
    ok: true, target, repo, branch, sourceHead: srcHead, syncedEntries: copied,
    lowercase, dirsOnly, clean, prunePrefixes, removed,
    note: clean ? '已用 GitHub 最新版覆蓋目標目錄（其他條目已清除）' : '已用 GitHub 最新版覆蓋對應技能（其他條目保留；.git 保留原狀）'
  };
}

function cmdListSkills(opts) {
  const dirArg = opts.dir;
  if (!dirArg) throw new Error('缺少 --dir（要檢視的 skills 目錄）');
  const target = resolve(String(dirArg));
  if (!existsSync(target)) return { ok: true, target, exists: false, count: 0, entries: [] };
  const entries = readdirSync(target, { withFileTypes: true })
    .filter(e => e.name !== '.DS_Store')
    .map(e => {
      const item = { name: e.name, type: e.isDirectory() ? 'dir' : 'file' };
      const skillPath = join(target, e.name, 'SKILL.md');
      if (e.isDirectory() && existsSync(skillPath)) {
        item.hasSkillMd = true;
        try {
          const txt = readFileSync(skillPath, 'utf8');
          const nm = txt.match(/^name:\s*(.+)$/m);
          const ds = txt.match(/^description:\s*(.+)$/m);
          if (nm) item.nameField = nm[1].trim().replace(/^["']|["']$/g, '');
          if (ds) item.descriptionField = ds[1].trim().replace(/^["']|["']$/g, '').slice(0, 160);
        } catch (err) {
          item.readError = String(err.message || err);
        }
      }
      return item;
    })
    .sort((a, b) => a.name.localeCompare(b.name));
  return { ok: true, target, exists: true, count: entries.length, entries };
}

function main() {
  const { cmd, args, opts } = parseArgs(process.argv.slice(2));
  const push = opts.noPush !== true && opts.noPush !== 'true';
  if (!cmd || cmd === 'help' || opts.help) {
    console.log(
      '用法：\n' +
      '  node projectsSync.mjs ensure\n' +
      '  node projectsSync.mjs pull            # 每步開始前先拉取 GitHub 最新版\n' +
      '  node projectsSync.mjs new-product --product <productSlug> [--noPush]\n' +
      '  node projectsSync.mjs new-video --product <productSlug> --video <videoSlug> [--noPush]\n' +
      '  node projectsSync.mjs sync --path <productSlug>/<videoSlug>/T-00x | <productSlug>/P-001> [--message <msg>] [--noPush]\n' +
      '  node projectsSync.mjs status\n' +
      '  node projectsSync.mjs adopt [--root <目錄>]   # 把已存在但未 git 化的 Projects 目錄接上 GitHub\n' +
      '  node projectsSync.mjs remove --path <相對路徑> [--message <msg>]   # 刪除並 commit＋push\n' +
      '  node projectsSync.mjs sync-skills --dir <目標目錄> [--repo <url>] [--branch main] [--lowercase] [--dirs-only] [--clean] [--prune-prefix "t0-,t1-,t2-,t3-,t4-,t5-,t6-,t7-,t8-,t9-,t-"]  # 用 GitHub 最新版同步 skills 目錄（預設保留其他技能）\n' +
      '  node projectsSync.mjs list-skills --dir <目標目錄>  # 列出 skills 目錄條目\n' +
      '  node projectsSync.mjs reset --to HEAD~1 --mode mixed --yes  # 維護用：重設 HEAD 指標（保留工作區檔案）\n' +
      '  node projectsSync.mjs sync-batches --path <相對路徑> [--max-mb 600] [--message <msg>]  # 維護用：大量檔案按大小分批 commit＋push\n' +
      '共通選項：--root <Projects 倉庫根>；環境變數：T_PROJECTS_DIR（或 Z_PROJECTS_DIR）。'
    );
    return;
  }

  if (cmd === 'adopt') {
    const out = cmdAdopt(opts);
    console.log(JSON.stringify(out, null, 2));
    if (!out.ok) process.exit(1);
    return;
  }

  if (cmd === 'sync-skills') {
    const out = cmdSyncSkills(opts);
    console.log(JSON.stringify(out, null, 2));
    return;
  }

  if (cmd === 'list-skills') {
    const out = cmdListSkills(opts);
    console.log(JSON.stringify(out, null, 2));
    return;
  }

  if (cmd === 'reset') {
    const out = cmdReset(opts);
    console.log(JSON.stringify(out, null, 2));
    return;
  }

  if (cmd === 'sync-batches') {
    const out = cmdSyncBatches(opts);
    console.log(JSON.stringify(out, null, 2));
    if (!out.ok) process.exit(1);
    return;
  }

  const root = resolveRoot(opts);

  if (cmd === 'ensure') {
    console.log(JSON.stringify(ensureInfo(root), null, 2));
    return;
  }

  if (cmd === 'pull') {
    const out = doPull(root);
    console.log(JSON.stringify(out, null, 2));
    if (!out.ok) process.exit(1);
    return;
  }

  if (cmd === 'new-product') {
    const product = validateSlug(opts.product, 'product');
    const dir = join(root, product);
    const existed = existsSync(dir);
    mkdirSync(dir, { recursive: true });
    if (existed && readdirSync(dir).filter(n => n !== '.DS_Store').length) {
      console.log(JSON.stringify({ ok: true, created: false, path: product, dir, note: '產品目錄已存在，沿用' }, null, 2));
      return;
    }
    const keep = join(dir, '.gitkeep');
    if (!existsSync(keep)) writeFileSync(keep, '');
    const sync = doSync(root, product, `新產品：${product}`, { push });
    console.log(JSON.stringify({ ...sync, created: true, dir }, null, 2));
    if (!sync.ok) process.exit(1);
    return;
  }

  if (cmd === 'new-video') {
    const product = validateSlug(opts.product, 'product');
    const video = validateSlug(opts.video, 'video');
    const pdir = join(root, product);
    if (!existsSync(pdir)) mkdirSync(pdir, { recursive: true });
    const dir = join(pdir, video);
    const existed = existsSync(dir);
    mkdirSync(dir, { recursive: true });
    if (existed && readdirSync(dir).filter(n => n !== '.DS_Store').length) {
      console.log(JSON.stringify({ ok: true, created: false, path: `${product}/${video}`, dir, note: '視頻目錄已存在，沿用' }, null, 2));
      return;
    }
    const keep = join(dir, '.gitkeep');
    if (!existsSync(keep)) writeFileSync(keep, '');
    const sync = doSync(root, `${product}/${video}`, `新視頻：${product}/${video}`, { push });
    console.log(JSON.stringify({ ...sync, created: true, dir }, null, 2));
    if (!sync.ok) process.exit(1);
    return;
  }

  if (cmd === 'sync') {
    const rel = opts.path || args[0];
    const out = doSync(root, rel, opts.message ? String(opts.message) : null, { push });
    console.log(JSON.stringify(out, null, 2));
    if (!out.ok) process.exit(1);
    return;
  }

  if (cmd === 'remove') {
    const rel = opts.path || args[0];
    const out = cmdRemove(root, rel, opts.message ? String(opts.message) : null, { push });
    console.log(JSON.stringify(out, null, 2));
    if (!out.ok) process.exit(1);
    return;
  }

  if (cmd === 'status') {
    git(root, ['fetch', 'origin'], { allowFail: true });
    console.log(JSON.stringify(ensureInfo(root), null, 2));
    return;
  }

  fail(`未知子命令：${cmd}（可用：ensure、pull、new-product、new-video、sync、status、adopt、remove、sync-skills、list-skills、reset、sync-batches）`);
}

try {
  main();
} catch (e) {
  fail(e.message || String(e));
}