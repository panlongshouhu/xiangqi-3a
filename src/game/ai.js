import {
  RED, BLACK, PIECE_NAMES,
  findKing, generateLegalMoves, makeMove, isInCheck,
} from './rules.js';

const MATE = 10_000_000;
const INF = 20_000_000;

const VALUES = {
  king: 60_000,
  rook: 950,
  cannon: 450,
  horse: 420,
  advisor: 200,
  elephant: 200,
  pawn: 100,
};

/**
 * 段位体系参照《中国象棋协会棋手技术等级管理办法》：
 * 十二级棋士 → 十一级棋士 → 十级棋士 → 九级棋士 → 八级棋士 → 七级棋士
 * → 六级棋士 → 五级棋士 → 四级棋士 → 三级棋士 → 二级棋士 → 一级棋士
 * → 地方大师 → 棋协大师 → 国家大师 → 特级大师。
 *
 * 引擎强度由搜索层数、时间上限和低级段位的随机失误共同决定；
 * 主线程回退搜索也保留逐级递增的深度、时间与递减的噪声。
 */
const RANKS = [
  { id: 'rank12', label: '十二级棋士', description: '1 层 · 刚入门', engineDepth: 1, engineTimeMs: 120 },
  { id: 'rank11', label: '十一级棋士', description: '1 层 · 初学', engineDepth: 1, engineTimeMs: 140 },
  { id: 'rank10', label: '十级棋士', description: '2 层 · 基础', engineDepth: 2, engineTimeMs: 160 },
  { id: 'rank9', label: '九级棋士', description: '2 层 · 基础', engineDepth: 2, engineTimeMs: 180 },
  { id: 'rank8', label: '八级棋士', description: '3 层 · 业余入门', engineDepth: 3, engineTimeMs: 200 },
  { id: 'rank7', label: '七级棋士', description: '3 层 · 业余', engineDepth: 3, engineTimeMs: 240 },
  { id: 'rank6', label: '六级棋士', description: '4 层 · 业余', engineDepth: 4, engineTimeMs: 280 },
  { id: 'rank5', label: '五级棋士', description: '4 层 · 业余提高', engineDepth: 4, engineTimeMs: 320 },
  { id: 'rank4', label: '四级棋士', description: '5 层 · 业余强手', engineDepth: 5, engineTimeMs: 380 },
  { id: 'rank3', label: '三级棋士', description: '5 层 · 业余强手', engineDepth: 5, engineTimeMs: 440 },
  { id: 'rank2', label: '二级棋士', description: '6 层 · 准大师', engineDepth: 6, engineTimeMs: 520 },
  { id: 'rank1', label: '一级棋士', description: '6 层 · 准大师', engineDepth: 6, engineTimeMs: 600 },
  { id: 'localMaster', label: '地方大师', description: '7 层引擎', engineDepth: 7, engineTimeMs: 800 },
  { id: 'associationMaster', label: '棋协大师', description: '8 层引擎', engineDepth: 8, engineTimeMs: 1100 },
  { id: 'nationalMaster', label: '国家大师', description: '10 层引擎', engineDepth: 10, engineTimeMs: 1800 },
  { id: 'grandmaster', label: '特级大师', description: '24 层 · 4 秒全力计算', engineDepth: 24, engineTimeMs: 4000 },
];

const FALLBACK_DEPTH = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16];
const FALLBACK_TIME = [250, 350, 450, 550, 650, 800, 950, 1100, 1300, 1500, 1800, 2100, 2500, 3000, 3800, 4800];
const FALLBACK_NOISE = [320, 280, 240, 200, 160, 125, 95, 70, 50, 35, 24, 16, 10, 6, 3, 0];
const RANDOM_CHANCE = [0.18, 0.16, 0.14, 0.12, 0.10, 0.09, 0.08, 0.07, 0.06, 0.05, 0.04, 0.03, 0.02, 0.01, 0, 0];

export const AI_LEVELS = Object.fromEntries(RANKS.map((rank, index) => [rank.id, {
  label: rank.label,
  description: rank.description,
  engineDepth: rank.engineDepth,
  engineTimeMs: rank.engineTimeMs,
  engineRandom: RANDOM_CHANCE[index],
  maxDepth: FALLBACK_DEPTH[index],
  timeMs: FALLBACK_TIME[index],
  noise: FALLBACK_NOISE[index],
  blunderChance: RANDOM_CHANCE[index],
  quiescence: FALLBACK_DEPTH[index] >= 2,
  quiescenceDepth: FALLBACK_DEPTH[index] >= 4 ? 3 : 2,
  useKillers: FALLBACK_DEPTH[index] >= 2,
}]));

function positionBonus(piece, x, y) {
  const adv = piece.side === RED ? y : 9 - y;
  const center = 4 - Math.abs(x - 4);
  switch (piece.type) {
    case 'pawn': {
      const crossed = adv >= 5;
      if (!crossed) return center * 2;
      return 28 + (adv - 5) * 14 + (center >= 2 ? 12 : center * 2);
    }
    case 'horse':
      return center * 7 + Math.max(0, adv - 2) * 4 - (x === 0 || x === 8 ? 8 : 0);
    case 'cannon':
      return center * 6 + Math.max(0, adv - 2) * 2;
    case 'rook':
      return center * 3 + Math.max(0, adv - 2) * 3;
    case 'advisor':
      return 8;
    case 'elephant':
      return 8 + center;
    case 'king':
      return adv === 0 ? 10 : 0;
    default:
      return 0;
  }
}

/**
 * 从 side 的视角评估局面（正数对 side 有利，1 兵约等于 100 分）。
 * 评估包含：子力、位置分、车控开放线、缺士少象的将帅安全、兵卒过河与中心控制。
 */
export function evaluate(board, side) {
  let score = 0;
  let redKing = false;
  let blackKing = false;
  let redAdvisors = 0;
  let blackAdvisors = 0;
  let redElephants = 0;
  let blackElephants = 0;
  const filePawns = [new Array(9).fill(0), new Array(9).fill(0)];
  const rooks = [];

  for (let i = 0; i < 90; i += 1) {
    const piece = board[i];
    if (!piece) continue;
    const x = i % 9;
    const y = (i - x) / 9;
    switch (piece.type) {
      case 'king':
        if (piece.side === RED) redKing = true; else blackKing = true;
        break;
      case 'advisor':
        if (piece.side === RED) redAdvisors += 1; else blackAdvisors += 1;
        break;
      case 'elephant':
        if (piece.side === RED) redElephants += 1; else blackElephants += 1;
        break;
      case 'pawn':
        filePawns[piece.side][x] += 1;
        break;
      case 'rook':
        rooks.push({ piece, x });
        break;
      default:
        break;
    }
    const value = VALUES[piece.type] + positionBonus(piece, x, y);
    score += piece.side === RED ? value : -value;
  }

  if (!redKing) return side === RED ? -MATE : MATE;
  if (!blackKing) return side === BLACK ? -MATE : MATE;

  // 车占据没有己方兵卒的纵线，价值提高
  for (const { piece, x } of rooks) {
    const ownPawns = filePawns[piece.side][x];
    const enemyPawns = filePawns[1 - piece.side][x];
    let bonus = 0;
    if (ownPawns === 0) bonus += 20;
    if (ownPawns === 0 && enemyPawns === 0) bonus += 12;
    score += piece.side === RED ? bonus : -bonus;
  }

  // 缺士少象会让将帅暴露
  score += redAdvisors * 8 + redElephants * 6;
  score -= blackAdvisors * 8 + blackElephants * 6;
  if (redAdvisors === 0) score -= 28;
  if (blackAdvisors === 0) score += 28;
  if (redElephants === 0) score -= 16;
  if (blackElephants === 0) score += 16;

  // 行棋方拥有先手价值
  score += side === RED ? 8 : -8;
  return side === RED ? score : -score;
}

function capturePriority(move) {
  if (!move.captured) return 0;
  return 10_000 + VALUES[move.captured] * 10 - VALUES[move.mover || 'pawn'] / 20;
}

function moveToNumber(move) {
  return move.from * 90 + move.to;
}

function orderMoves(ctx, moves, ply) {
  const killers = ctx.useKillers ? ctx.killers[ply] : null;
  const k1 = killers ? killers[0] : -1;
  const k2 = killers ? killers[1] : -1;
  for (const move of moves) {
    if (move.captured) {
      move.order = 1_000_000 + capturePriority(move) - VALUES[move.mover || 'pawn'] / 4;
    } else {
      const code = moveToNumber(move);
      let order = ctx.history[code];
      if (killers) {
        if (code === k1) order += 900_000;
        else if (code === k2) order += 700_000;
      }
      move.order = order;
    }
  }
  moves.sort((a, b) => b.order - a.order);
  return moves;
}

function registerQuietCutoff(ctx, move, ply, depth) {
  if (!ctx.useKillers) return;
  const code = moveToNumber(move);
  ctx.history[code] += depth * depth;
  const killers = ctx.killers[ply];
  if (killers[0] !== code) {
    killers[1] = killers[0];
    killers[0] = code;
  }
}

function quiesce(ctx, board, side, alpha, beta, ply, qdepth) {
  if (ctx.aborted) return 0;
  if ((ctx.nodes & 255) === 0 && performance.now() > ctx.deadline) {
    ctx.aborted = true;
    return 0;
  }
  ctx.nodes += 1;

  const redKing = findKing(board, RED);
  const blackKing = findKing(board, BLACK);
  if (redKing < 0) return side === RED ? -MATE + ply : MATE - ply;
  if (blackKing < 0) return side === BLACK ? -MATE + ply : MATE - ply;

  const inCheck = isInCheck(board, side);
  if (inCheck && qdepth > 0) {
    // 被将军时搜索所有解将着法，而不是只看吃子
    const evasions = generateLegalMoves(board, side);
    if (evasions.length === 0) return -MATE + ply;
    orderMoves(ctx, evasions, ply);
    let best = -INF;
    for (const move of evasions) {
      const { board: next } = makeMove(board, move.from, move.to);
      const score = -quiesce(ctx, next, 1 - side, -beta, -alpha, ply + 1, qdepth - 1);
      if (ctx.aborted) return 0;
      if (score > best) best = score;
      if (score > alpha) alpha = score;
      if (alpha >= beta) return alpha;
    }
    return best;
  }
  if (qdepth <= 0) return evaluate(board, side);

  let best = evaluate(board, side);
  if (best >= beta) return beta;
  if (best > alpha) alpha = best;

  const moves = generateLegalMoves(board, side);
  if (moves.length === 0) return -MATE + ply;
  const captures = moves.filter((m) => m.captured);
  orderCaptures(ctx, captures, ply);
  for (const move of captures) {
    const { board: next } = makeMove(board, move.from, move.to);
    const score = -quiesce(ctx, next, 1 - side, -beta, -alpha, ply + 1, qdepth - 1);
    if (ctx.aborted) return 0;
    if (score >= beta) return beta;
    if (score > alpha) {
      alpha = score;
      best = score;
    }
  }
  return best;
}

function orderCaptures(ctx, moves, ply) {
  const killers = ctx.useKillers ? ctx.killers[ply] : null;
  const k1 = killers ? killers[0] : -1;
  const k2 = killers ? killers[1] : -1;
  for (const move of moves) {
    if (move.captured) {
      move.order = 10_000 + VALUES[move.captured] * 10 - VALUES[move.mover || 'pawn'] / 4;
    } else {
      const code = moveToNumber(move);
      let order = 0;
      if (killers) {
        if (code === k1) order += 900;
        else if (code === k2) order += 700;
      }
      move.order = order;
    }
  }
  moves.sort((a, b) => b.order - a.order);
  return moves;
}

function search(ctx, board, side, depth, alpha, beta, ply) {
  if (ctx.aborted) return 0;
  if ((ctx.nodes & 511) === 0 && performance.now() > ctx.deadline) {
    ctx.aborted = true;
    return 0;
  }
  ctx.nodes += 1;

  const redKing = findKing(board, RED);
  const blackKing = findKing(board, BLACK);
  if (redKing < 0) return side === RED ? -MATE + ply : MATE - ply;
  if (blackKing < 0) return side === BLACK ? -MATE + ply : MATE - ply;

  if (depth <= 0) {
    if (ctx.quiescence) return quiesce(ctx, board, side, alpha, beta, ply, ctx.quiescenceDepth);
    return evaluate(board, side);
  }

  const moves = generateLegalMoves(board, side);
  if (moves.length === 0) return -MATE + ply;
  orderMoves(ctx, moves, ply);
  // 只在较深节点检查“是否被将军”，用于决定是否能安全使用 LMR
  const inCheck = depth >= 3 ? isInCheck(board, side) : false;

  let best = -INF;
  for (let i = 0; i < moves.length; i += 1) {
    const move = moves[i];
    const { board: next } = makeMove(board, move.from, move.to);
    let score;
    if (i === 0) {
      score = -search(ctx, next, 1 - side, depth - 1, -beta, -alpha, ply + 1);
    } else {
      // 后期着法缩减：对安静着法先做浅层搜索，分数超过 alpha 再补搜
      let reduction = 0;
      if (depth >= 3 && !move.captured && !inCheck && i >= 3) {
        reduction = 1;
        if (i >= 10 && depth >= 5) reduction = 2;
      }
      score = -search(ctx, next, 1 - side, depth - 1 - reduction, -alpha - 1, -alpha, ply + 1);
      if (score > alpha && reduction > 0) {
        score = -search(ctx, next, 1 - side, depth - 1, -alpha - 1, -alpha, ply + 1);
      }
      if (score > alpha && score < beta) {
        score = -search(ctx, next, 1 - side, depth - 1, -beta, -alpha, ply + 1);
      }
    }
    if (ctx.aborted) return 0;
    if (score > best) best = score;
    if (score > alpha) alpha = score;
    if (alpha >= beta) {
      if (!move.captured) registerQuietCutoff(ctx, move, ply, depth);
      break;
    }
  }
  return best;
}

/**
 * 选择一步棋。使用迭代加深 + Alpha-Beta 剪枝 + 历史/杀手启发 + 静态搜索，带时间上限。
 * @returns {{from:number,to:number,captured:string|null}|null}
 */
export function chooseMove(board, side, level = 'grandmaster', options = {}) {
  const config = { ...(AI_LEVELS[level] ?? AI_LEVELS.grandmaster), ...options };
  const legal = generateLegalMoves(board, side);
  if (legal.length === 0) return null;
  // 能直接吃掉对方将帅时不必搜索
  const kingCapture = legal.find((m) => m.captured === 'king');
  if (kingCapture) return kingCapture;
  if (legal.length === 1) return legal[0];

  const annotate = (moves) => {
    for (const move of moves) {
      const mover = board[move.from];
      move.mover = mover ? mover.type : 'pawn';
    }
    return moves;
  };
  annotate(legal);

  // 低难度：浅层评估 + 噪声 + 小概率选择次优着法
  if (config.maxDepth <= 1) {
    const scored = legal.map((move) => {
      const { board: next } = makeMove(board, move.from, move.to);
      return {
        move,
        score: -evaluate(next, 1 - side) + (Math.random() * 2 - 1) * config.noise,
      };
    });
    scored.sort((a, b) => b.score - a.score);
    if (Math.random() < config.blunderChance) {
      const pool = scored.slice(0, Math.min(4, scored.length));
      return pool[Math.floor(Math.random() * pool.length)].move;
    }
    return scored[0].move;
  }

  const ctx = {
    deadline: performance.now() + config.timeMs,
    nodes: 0,
    aborted: false,
    quiescence: config.quiescence,
    quiescenceDepth: config.quiescenceDepth,
    useKillers: config.useKillers,
    history: new Int32Array(8100),
    killers: Array.from({ length: 64 }, () => [-1, -1]),
  };

  let bestMove = legal[0];
  let bestScore = -INF;
  let previousBest = null;
  const rootJitter = config.noise > 0 ? () => (Math.random() * 2 - 1) * config.noise : () => 0;

  for (let depth = 1; depth <= config.maxDepth; depth += 1) {
    const ordered = legal.slice();
    annotate(ordered);
    orderMoves(ctx, ordered, 0);
    if (previousBest) {
      const i = ordered.findIndex((m) => m.from === previousBest.from && m.to === previousBest.to);
      if (i > 0) {
        const [m] = ordered.splice(i, 1);
        ordered.unshift(m);
      }
    }
    let alpha = -INF;
    let iterationBest = null;
    let iterationScore = -INF;
    let ties = [];

    for (const move of ordered) {
      const { board: next } = makeMove(board, move.from, move.to);
      let score;
      if (depth === 1 && !ctx.quiescence) {
        score = -evaluate(next, 1 - side);
      } else {
        // 根节点用当前最佳分数做上界，比全窗口搜索快得多
        score = -search(ctx, next, 1 - side, depth - 1, -INF, -alpha, 1);
      }
      if (ctx.aborted) break;
      score += rootJitter();
      if (score > iterationScore) {
        iterationScore = score;
        iterationBest = move;
        ties = [move];
        alpha = score;
      } else if (Math.abs(score - iterationScore) < 0.0001) {
        ties.push(move);
      }
    }

    if (ctx.aborted) break;
    if (iterationBest) {
      const forcedMate = Math.abs(iterationScore) > MATE - 1000;
      bestMove = config.noise === 0 && !forcedMate && ties.length > 1
        ? ties[Math.floor(Math.random() * ties.length)]
        : iterationBest;
      bestScore = iterationScore;
      previousBest = iterationBest;
      if (typeof config.onDepth === 'function') {
        config.onDepth({ depth, score: iterationScore, nodes: ctx.nodes, move: iterationBest });
      }
    }
    if (Math.abs(bestScore) > MATE - 1000) break;
    if (performance.now() > ctx.deadline) break;
  }

  // 低难度：在相近的高分着法中随机挑一个，避免每局都下同一盘棋
  if (config.blunderChance > 0 && Math.random() < config.blunderChance) {
    const pool = legal
      .map((move) => {
        const { board: next } = makeMove(board, move.from, move.to);
        return { move, score: -evaluate(next, 1 - side) };
      })
      .sort((a, b) => b.score - a.score)
      .slice(0, 4);
    return pool[Math.floor(Math.random() * pool.length)].move;
  }

  return bestMove;
}

export function describePiece(piece) {
  if (!piece) return '';
  return `${piece.side === RED ? '红' : '黑'}${PIECE_NAMES[piece.side][piece.type]}`;
}
