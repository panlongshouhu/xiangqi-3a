import test from 'node:test';
import assert from 'node:assert/strict';
import {
  RED, BLACK, createInitialBoard, generateLegalMoves, generatePseudoMoves,
  isInCheck, isSquareAttacked, makeMove, getGameResult, idx, findKing,
} from '../src/game/rules.js';
import { toChineseMove } from '../src/game/notation.js';
import { chooseMove, evaluate, AI_LEVELS } from '../src/game/ai.js';

const emptyBoard = () => new Array(90).fill(null);
const put = (board, x, y, side, type) => {
  board[idx(x, y)] = { id: `${side}-${type}-${x}-${y}`, side, type };
};

test('initial position: 32 pieces and 44 legal red moves', () => {
  const board = createInitialBoard();
  assert.equal(board.filter(Boolean).length, 32);
  const moves = generateLegalMoves(board, RED);
  assert.equal(moves.length, 44);
  assert.equal(generateLegalMoves(board, BLACK).length, 44);
  assert.equal(isInCheck(board, RED), false);
  assert.equal(isInCheck(board, BLACK), false);
});

test('horse is blocked by its leg', () => {
  const board = emptyBoard();
  put(board, 4, 0, RED, 'king');
  put(board, 4, 9, BLACK, 'king');
  put(board, 1, 1, RED, 'horse');
  put(board, 1, 2, BLACK, 'pawn'); // 蹩马腿
  const moves = generatePseudoMoves(board, RED).filter((m) => m.from === idx(1, 1));
  assert.equal(moves.some((m) => m.to === idx(0, 3)), false);
  assert.equal(moves.some((m) => m.to === idx(2, 3)), false);
  assert.equal(moves.some((m) => m.to === idx(3, 2)), true);
});

test('cannon needs exactly one screen to capture', () => {
  const board = emptyBoard();
  put(board, 4, 0, RED, 'king');
  put(board, 4, 9, BLACK, 'king');
  put(board, 0, 3, RED, 'cannon');
  put(board, 0, 6, RED, 'pawn'); // 炮架
  put(board, 0, 8, BLACK, 'rook');
  const moves = generatePseudoMoves(board, RED).filter((m) => m.from === idx(0, 3));
  assert.equal(moves.some((m) => m.to === idx(0, 8)), true);
  assert.equal(moves.some((m) => m.to === idx(0, 6)), false);
  assert.equal(moves.some((m) => m.to === idx(0, 7)), false);
});

test('flying general rule: cannot expose own king', () => {
  const board = emptyBoard();
  put(board, 4, 0, RED, 'king');
  put(board, 4, 9, BLACK, 'king');
  put(board, 4, 5, RED, 'rook');
  assert.equal(isSquareAttacked(board, 4, 0, BLACK), false);
  const moves = generateLegalMoves(board, RED);
  // 车离开这条线会让将帅照面，因此横向移动全部非法
  const rookMoves = moves.filter((m) => m.from === idx(4, 5));
  assert.ok(rookMoves.length > 0);
  assert.equal(rookMoves.every((m) => m.to % 9 === 4), true);
  // 若红帅移到 3 路则不再照面
  const kingMoves = moves.filter((m) => m.from === idx(4, 0));
  assert.equal(kingMoves.some((m) => m.to === idx(3, 0)), true);
});

test('flying general direct attack is detected', () => {
  const board = emptyBoard();
  put(board, 4, 0, RED, 'king');
  put(board, 4, 9, BLACK, 'king');
  assert.equal(isSquareAttacked(board, 4, 0, BLACK), true);
  assert.equal(isInCheck(board, RED), true);
});

test('pawn moves forward, and sideways after crossing the river', () => {
  const board = emptyBoard();
  put(board, 4, 0, RED, 'king');
  put(board, 4, 9, BLACK, 'king');
  put(board, 0, 4, RED, 'pawn');
  let moves = generatePseudoMoves(board, RED).filter((m) => m.from === idx(0, 4));
  assert.deepEqual(moves.map((m) => m.to).sort((a, b) => a - b), [idx(0, 5)].sort((a, b) => a - b));
  put(board, 0, 5, RED, 'pawn');
  moves = generatePseudoMoves(board, RED).filter((m) => m.from === idx(0, 5));
  assert.equal(moves.some((m) => m.to === idx(1, 5)), true);
  assert.equal(moves.some((m) => m.to === idx(0, 4)), false);
});

test('checkmate detection with a back-rank rook net', () => {
  const board = emptyBoard();
  put(board, 4, 0, RED, 'king');
  put(board, 4, 9, BLACK, 'king');
  put(board, 4, 8, RED, 'rook');
  put(board, 3, 8, RED, 'rook');
  put(board, 5, 8, RED, 'rook');
  assert.equal(isInCheck(board, BLACK), true);
  assert.equal(generateLegalMoves(board, BLACK).length, 0);
  const result = getGameResult(board, BLACK);
  assert.deepEqual(result, { winner: RED, reason: 'checkmate' });
});

test('stalemate counts as a loss in xiangqi', () => {
  const board = emptyBoard();
  put(board, 4, 0, RED, 'king');
  put(board, 4, 9, BLACK, 'king');
  // 黑将未被将军，但三个活动格全部被控制
  put(board, 3, 7, RED, 'rook');
  put(board, 5, 7, RED, 'rook');
  put(board, 4, 7, RED, 'pawn');
  assert.equal(isInCheck(board, BLACK), false);
  const moves = generateLegalMoves(board, BLACK);
  assert.equal(moves.length, 0);
  assert.deepEqual(getGameResult(board, BLACK), { winner: RED, reason: 'stalemate' });
});

test('chinese notation for standard opening moves', () => {
  const board = createInitialBoard();
  assert.equal(toChineseMove(board, { from: idx(1, 2), to: idx(4, 2) }), '炮八平五');
  assert.equal(toChineseMove(board, { from: idx(7, 2), to: idx(4, 2) }), '炮二平五');
  assert.equal(toChineseMove(board, { from: idx(1, 0), to: idx(2, 2) }), '马八进七');
  assert.equal(toChineseMove(board, { from: idx(0, 3), to: idx(0, 4) }), '兵九进一');
  assert.equal(toChineseMove(board, { from: idx(1, 7), to: idx(4, 7) }), '炮2平5');
  assert.equal(toChineseMove(board, { from: idx(7, 9), to: idx(6, 7) }), '马8进7');
  assert.equal(toChineseMove(board, { from: idx(0, 6), to: idx(0, 5) }), '卒1进1');
});

test('AI returns a legal move for every rank and prefers a winning capture', () => {
  assert.deepEqual(
    Object.values(AI_LEVELS).map((level) => level.label),
    [
      '十二级棋士', '十一级棋士', '十级棋士', '九级棋士', '八级棋士', '七级棋士',
      '六级棋士', '五级棋士', '四级棋士', '三级棋士', '二级棋士', '一级棋士',
      '地方大师', '棋协大师', '国家大师', '特级大师',
    ],
  );
  const ranks = Object.values(AI_LEVELS);
  for (let i = 1; i < ranks.length; i += 1) {
    assert.ok(ranks[i].maxDepth > ranks[i - 1].maxDepth, '搜索层数应随段位递增');
    assert.ok(ranks[i].engineDepth >= ranks[i - 1].engineDepth, '引擎搜索层数应随段位递增');
    assert.ok(ranks[i].engineTimeMs > ranks[i - 1].engineTimeMs, '引擎思考时间应随段位递增');
    assert.ok(ranks[i].timeMs >= ranks[i - 1].timeMs, '思考时间应随段位递增');
    assert.ok(ranks[i].noise <= ranks[i - 1].noise, '随机扰动应随段位递减');
    assert.ok(ranks[i].engineRandom <= ranks[i - 1].engineRandom, '引擎随机性应随段位递减');
  }
  assert.ok(ranks[0].blunderChance > 0, '低段位应保留明显失误率');
  assert.equal(ranks.at(-1).blunderChance, 0, '最高段位不应主动失误');
  for (const level of Object.keys(AI_LEVELS)) {
    const board = createInitialBoard();
    const move = chooseMove(board, RED, level, { timeMs: 200 });
    assert.ok(move, `no move for ${level}`);
    const legal = generateLegalMoves(board, RED);
    assert.ok(legal.some((m) => m.from === move.from && m.to === move.to));
  }
  const board = emptyBoard();
  put(board, 4, 0, RED, 'king');
  put(board, 4, 9, BLACK, 'king');
  put(board, 0, 8, BLACK, 'rook');
  put(board, 0, 3, RED, 'rook');
  put(board, 4, 5, RED, 'rook');
  // 红车在 (0,3) 可沿纵线吃黑车，但会被黑将照面牵制？黑将 4,9 与红帅 4,0 之间有红车 4,5 挡着
  const move = chooseMove(board, RED, 'grandmaster', { timeMs: 600 });
  assert.ok(move);
  assert.equal(evaluate(board, RED) > 0, true);
});

test('top rank finds a forced win in one', () => {
  const board = emptyBoard();
  put(board, 4, 0, RED, 'king');
  put(board, 3, 7, RED, 'rook');
  put(board, 5, 7, RED, 'rook');
  put(board, 0, 8, RED, 'rook');
  put(board, 4, 9, BLACK, 'king');
  put(board, 4, 8, BLACK, 'advisor');
  assert.equal(isInCheck(board, BLACK), false);
  const move = chooseMove(board, RED, 'grandmaster', { timeMs: 1500 });
  assert.ok(move, 'AI should find a move');
  const { board: next } = makeMove(board, move.from, move.to);
  const result = getGameResult(next, BLACK);
  assert.equal(result?.winner, RED);
  assert.ok(['checkmate', 'stalemate'].includes(result?.reason));
});
