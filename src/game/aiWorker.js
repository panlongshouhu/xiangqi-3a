// 象棋 AI 独立线程：
// 使用葵花鱼（KuihuaFish / Pikafish）WebAssembly 引擎，带 NNUE 评估。
// 引擎在 Worker 中运行，搜索时 3D 场景保持流畅；主线程负责落子与动画。
// 引擎文件放在 public/engine/，许可证与对应源码见同目录。

let engineBase = '/engine/';
const NETWORK_FILE = 'xiangqi-c07e94a5c7cb.nnue';
const SIMD_TEST = new Uint8Array([
  0, 97, 115, 109, 1, 0, 0, 0, 1, 5, 1, 96, 0, 1, 123, 3, 2, 1, 0, 10, 10, 1, 8, 0, 65, 0, 253, 15, 253, 98, 11,
]);

let engine = null;
let engineLoad = null;
let search = null;
let requestChain = Promise.resolve();
const lineWaiters = [];

function send(message) {
  self.postMessage(message);
}

function uciToMove(uci) {
  if (!uci || uci.length < 4) return null;
  const fromFile = uci.charCodeAt(0) - 97;
  const fromRank = Number(uci[1]);
  const toFile = uci.charCodeAt(2) - 97;
  const toRank = Number(uci[3]);
  if (
    !Number.isInteger(fromFile) || !Number.isInteger(fromRank)
    || !Number.isInteger(toFile) || !Number.isInteger(toRank)
    || fromFile < 0 || fromFile > 8 || toFile < 0 || toFile > 8
    || fromRank < 0 || fromRank > 9 || toRank < 0 || toRank > 9
  ) return null;
  return { from: fromRank * 9 + fromFile, to: toRank * 9 + toFile };
}

function boardToFen(board, side) {
  const letters = {
    king: 'k', advisor: 'a', elephant: 'b', horse: 'n', rook: 'r', cannon: 'c', pawn: 'p',
  };
  const rows = [];
  for (let y = 9; y >= 0; y -= 1) {
    let row = '';
    let empty = 0;
    for (let x = 0; x < 9; x += 1) {
      const piece = board[y * 9 + x];
      if (!piece) {
        empty += 1;
        continue;
      }
      if (empty > 0) {
        row += String(empty);
        empty = 0;
      }
      const letter = letters[piece.type];
      row += piece.side === 0 ? letter.toUpperCase() : letter;
    }
    if (empty > 0) row += String(empty);
    rows.push(row);
  }
  return `${rows.join('/')} ${side === 0 ? 'w' : 'b'} - - 0 1`;
}

function waitForLine(test, timeoutMs = 30000) {
  return new Promise((resolve, reject) => {
    const waiter = { test, resolve, reject, timer: null };
    waiter.timer = setTimeout(() => {
      const index = lineWaiters.indexOf(waiter);
      if (index >= 0) lineWaiters.splice(index, 1);
      reject(new Error('engine init timeout'));
    }, timeoutMs);
    lineWaiters.push(waiter);
  });
}

function resolveWaiter(line) {
  for (let i = 0; i < lineWaiters.length; i += 1) {
    const waiter = lineWaiters[i];
    if (!waiter.test(line)) continue;
    lineWaiters.splice(i, 1);
    clearTimeout(waiter.timer);
    waiter.resolve(line);
    return true;
  }
  return false;
}

function handleEngineLine(line) {
  if (resolveWaiter(line)) return;
  if (!search) return;

  if (line.startsWith('info ')) {
    const depthMatch = /\bdepth (\d+)/.exec(line);
    const nodesMatch = /\bnodes (\d+)/.exec(line);
    const scoreMatch = /\bscore (cp|mate) (-?\d+)/.exec(line);
    const depth = depthMatch ? Number(depthMatch[1]) : 0;
    const nodes = nodesMatch ? Number(nodesMatch[1]) : search.nodes;
    const score = scoreMatch
      ? { type: scoreMatch[1], value: Number(scoreMatch[2]) }
      : search.score;
    search.nodes = nodes;
    search.score = score;
    if (depth > search.depth) {
      search.depth = depth;
      send({
        type: 'progress',
        id: search.id,
        depth,
        nodes,
        score: score ? (score.type === 'mate' ? (score.value > 0 ? 30000 : -30000) : score.value) : null,
      });
    }
    return;
  }

  if (line.startsWith('bestmove')) {
    const current = search;
    search = null;
    clearTimeout(current.timer);
    const match = /^bestmove\s+(\S+)/.exec(line);
    const uci = match ? match[1] : '';
    current.resolve({
      move: uci && uci !== '(none)' && uci !== '0000' ? uciToMove(uci) : null,
      depth: current.depth,
      score: current.score,
      nodes: current.nodes,
    });
  }
}

async function initEngine() {
  if (engine) return engine;
  if (engineLoad) return engineLoad;
  engineLoad = (async () => {
    let simd = false;
    try {
      simd = WebAssembly.validate(SIMD_TEST);
    } catch {
      simd = false;
    }
    self.importScripts(`${engineBase}kuihuafish${simd ? '' : '-nosimd'}.js`);

    const response = await fetch(`${engineBase}xiangqi-net.data`);
    if (!response.ok) throw new Error(`无法加载象棋神经网络：HTTP ${response.status}`);
    if (typeof DecompressionStream === 'undefined') {
      throw new Error('当前浏览器不支持 gzip 解压，无法加载神经网络');
    }
    const compressed = response.body.pipeThrough(new DecompressionStream('gzip'));
    const network = new Uint8Array(await new Response(compressed).arrayBuffer());

    const moduleArg = {
      locateFile: (path) => `${engineBase}${path}`,
    };
    moduleArg.preRun = [() => {
      moduleArg.FS_createDataFile('/', NETWORK_FILE, network, true, true, true);
    }];
    const mod = await self.KuihuaFish(moduleArg);
    mod.addMessageListener(handleEngineLine);
    mod.postMessage('uci');
    await waitForLine((line) => line === 'uciok', 30000);
    mod.postMessage('setoption name Threads value 1');
    mod.postMessage('setoption name Hash value 64');
    mod.postMessage('setoption name Move Overhead value 30');
    mod.postMessage('isready');
    await waitForLine((line) => line === 'readyok', 30000);
    engine = mod;
    return mod;
  })();
  return engineLoad;
}

async function runSearch(data) {
  const mod = await initEngine();
  const fen = boardToFen(data.board, data.side);
  const options = data.engine || {};
  const go = [];
  if (options.depth) go.push(`depth ${Math.max(1, Math.min(64, Math.floor(options.depth)))}`);
  if (options.movetime) go.push(`movetime ${Math.max(50, Math.min(60000, Math.floor(options.movetime)))}`);
  if (go.length === 0) go.push('movetime 1000');

  return new Promise((resolve, reject) => {
    const current = {
      id: data.id,
      depth: 0,
      nodes: 0,
      score: null,
      resolve,
      reject,
      timer: null,
    };
    search = current;
    const limit = (options.movetime || 10000) + 10000;
    current.timer = setTimeout(() => {
      if (search !== current) return;
      mod.postMessage('stop');
      // 若引擎仍未返回，直接结束并让主线程回退
      setTimeout(() => {
        if (search !== current) return;
        search = null;
        reject(new Error('engine search timeout'));
      }, 3000);
    }, limit);

    mod.postMessage('ucinewgame');
    mod.postMessage(`position fen ${fen}`);
    mod.postMessage(`go ${go.join(' ')}`);
  });
}

async function handleRequest(data) {
  try {
    if (data.engineBase) engineBase = data.engineBase;
    const result = await runSearch(data);
    send({
      type: 'result',
      id: data.id,
      move: result.move,
      depth: result.depth,
      score: result.score,
      nodes: result.nodes,
    });
  } catch (error) {
    send({
      type: 'error',
      id: data.id,
      message: error && (error.stack || error.message) ? (error.stack || error.message) : String(error),
    });
  }
}

self.onmessage = (event) => {
  const data = event.data || {};
  if (data.type === 'stop') {
    if (search && engine) engine.postMessage('stop');
    return;
  }
  if (data.id == null) return;
  requestChain = requestChain
    .then(() => handleRequest(data))
    .catch((error) => {
      send({
        type: 'error',
        id: data.id,
        message: error && (error.stack || error.message) ? (error.stack || error.message) : String(error),
      });
    });
};
