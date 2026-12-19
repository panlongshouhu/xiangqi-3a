// 构建后校验引擎资源，防止 dist 缺少大体积 NNUE 网络导致浏览器回退到主线程搜索。
import { copyFileSync, existsSync, mkdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const publicDir = path.join(root, 'public', 'engine');
const distDir = path.join(root, 'dist', 'engine');
const required = [
  'kuihuafish.js',
  'kuihuafish.wasm',
  'kuihuafish-nosimd.js',
  'kuihuafish-nosimd.wasm',
  'xiangqi-net.data',
];

const repaired = [];
for (const name of required) {
  const source = path.join(publicDir, name);
  const target = path.join(distDir, name);
  if (!existsSync(source)) {
    throw new Error(`[verify-engine-build] 缺少引擎源文件: ${source}`);
  }
  if (!existsSync(target) || statSync(target).size !== statSync(source).size) {
    mkdirSync(distDir, { recursive: true });
    copyFileSync(source, target);
    repaired.push(name);
  }
}

if (repaired.length > 0) {
  console.warn(`[verify-engine-build] 已补拷贝引擎资源: ${repaired.join(', ')}`);
}
for (const name of required) {
  const target = path.join(distDir, name);
  if (!existsSync(target) || statSync(target).size === 0) {
    throw new Error(`[verify-engine-build] 引擎资源不完整: ${target}`);
  }
}
console.log('[verify-engine-build] 引擎资源完整');
