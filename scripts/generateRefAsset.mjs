#!/usr/bin/env node
// 以 Tela WebUI H3-Image 依指定提示詞重新生成單張參考素材（繁體中文註釋）
// 用途：T-008 審計回饋要求替換 V-006 refs 內的參考圖（例如 C01.PNG 換成真人實拍特效妝參考圖）。
// 用法：node generateRefAsset.mjs --promptFile "<EN 提示詞檔>" --out "<輸出 PNG 路徑>" [--url http://127.0.0.1:3002] [--pollMs 3000]
import { copyFileSync, existsSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { mkdirSync } from 'node:fs';

function parseArgs(argv) {
  const out = {};
  const list = [...argv];
  while (list.length) {
    const item = list.shift();
    if (!item.startsWith('--')) continue;
    let key = item.slice(2);
    let value;
    const eq = key.indexOf('=');
    if (eq >= 0) { value = key.slice(eq + 1); key = key.slice(0, eq); }
    else if (list.length && !list[0].startsWith('--')) value = list.shift();
    else value = true;
    out[key] = value;
  }
  return out;
}
function fail(message) { console.error(`[generateRefAsset] ${message}`); process.exit(1); }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function apiJson(baseUrl, path, options = {}) {
  const res = await fetch(`${baseUrl}${path}`, options);
  const text = await res.text();
  let data;
  try { data = JSON.parse(text); } catch { throw new Error(`${path} 回應非 JSON（${res.status}）：${text.slice(0, 200)}`); }
  if (!res.ok) throw new Error(`${path} 失敗（${res.status}）：${data.error || data.message || text.slice(0, 200)}`);
  return data;
}
function pickModel(models, group, stem) {
  const list = models[group] || [];
  const hit = list.find((item) => String(item.name || item.file || item.path || '').includes(stem)) || list[0];
  return hit?.absPath || hit?.path || hit?.fullPath || '';
}

const args = parseArgs(process.argv.slice(2));
if (!args.promptFile || !args.out) fail('用法：node generateRefAsset.mjs --promptFile "<EN 提示詞檔>" --out "<輸出 PNG 路徑>"');
const baseUrl = String(args.url || 'http://127.0.0.1:3002');
const prompt = readFileSync(resolve(process.cwd(), String(args.promptFile)), 'utf8').trim();
if (!prompt) fail('提示詞檔為空');
const outPath = resolve(process.cwd(), String(args.out));
mkdirSync(dirname(outPath), { recursive: true });

const models = await apiJson(baseUrl, '/api/models');
const checkpoint = pickModel(models, 'checkpoints', 'minimax_h3');
const textEncoder = pickModel(models, 'textEncoders', 'qwen3vl_32b');
const request = {
  mode: 'H3-Image',
  prompt,
  width: Number(args.width || 1344),
  height: Number(args.height || 768),
  frames: 1,
  checkpoint,
  textEncoder,
  imageVae: 'auto',
  loras: [],
  sampler: 'lcm',
  steps: 8,
  cfg: 1,
  seed: Number(args.seed ?? -1),
  quant: 'auto',
  vramBudget: '8gb',
  spark: 'off',
  stepCache: 'taylor',
};
const { job } = await apiJson(baseUrl, '/api/jobs', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(request),
});
console.log(`[generateRefAsset] 已建立生圖任務 ${job.id}`);
const pollMs = Number(args.pollMs || 3000);
for (;;) {
  await sleep(pollMs);
  const data = await apiJson(baseUrl, '/api/jobs');
  const list = data.jobs || data;
  const current = list.find((item) => item.id === job.id);
  if (!current) fail(`找不到任務 ${job.id}`);
  if (current.status === 'completed') {
    if (!current.outputPath || !existsSync(current.outputPath)) fail('任務完成但找不到輸出檔');
    copyFileSync(current.outputPath, outPath);
    console.log(`[generateRefAsset] 已寫入 ${outPath}`);
    break;
  }
  if (current.status === 'failed' || current.status === 'cancelled') fail(`任務 ${current.status}：${current.error || ''}`);
  console.log(`[generateRefAsset] ${current.status} ${current.progress ?? 0}%`);
}
