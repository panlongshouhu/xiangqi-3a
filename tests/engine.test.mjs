import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createInitialBoard, generateLegalMoves, RED } from '../src/game/rules.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const engineDir = path.join(root, 'public/engine');
const require = createRequire(import.meta.url);

test('bundled KuihuaFish engine returns a legal opening move', async () => {
  const KuihuaFish = require(path.join(engineDir, 'kuihuafish.js'));
  const network = gunzipSync(readFileSync(path.join(engineDir, 'xiangqi-net.data')));
  const moduleArg = { locateFile: (name) => path.join(engineDir, name) };
  moduleArg.preRun = [() => {
    moduleArg.FS_createDataFile('/', 'xiangqi-c07e94a5c7cb.nnue', network, true, true, true);
  }];

  const engine = await KuihuaFish(moduleArg);
  let bestmove = null;
  engine.addMessageListener((line) => {
    if (line.startsWith('bestmove ')) bestmove = line.split(/\s+/)[1];
  });
  engine.postMessage('uci');
  engine.postMessage('isready');
  engine.postMessage('position startpos');
  engine.postMessage('go depth 4');

  const deadline = Date.now() + 15000;
  while (!bestmove && Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  assert.ok(bestmove, 'engine did not return bestmove in time');

  const fromFile = bestmove.charCodeAt(0) - 97;
  const fromRank = Number(bestmove[1]);
  const toFile = bestmove.charCodeAt(2) - 97;
  const toRank = Number(bestmove[3]);
  const legal = generateLegalMoves(createInitialBoard(), RED);
  assert.ok(
    legal.some((move) => move.from === fromRank * 9 + fromFile && move.to === toRank * 9 + toFile),
    `engine returned illegal opening move ${bestmove}`,
  );
  engine.postMessage('quit');
});
