import { RED, PIECE_NAMES, forwardDir, findKing, inPalace, isSquareAttacked } from './rules.js';

/** 红方从右向左数 1-9；黑方从左向右数 1-9 */
export function fileNumber(x, side) {
  return side === RED ? 9 - x : x + 1;
}

const DIAGONAL_TYPES = new Set(['horse', 'advisor', 'elephant']);
const CN_NUM = ['', '一', '二', '三', '四', '五', '六', '七', '八', '九'];

function numeral(n, side) {
  // 传统记谱：红方用汉字数字，黑方用阿拉伯数字
  return side === RED ? CN_NUM[n] : String(n);
}

/**
 * 生成标准中文棋谱记法，例如：炮八平五、马2进3、前车进一。
 * @param {Array} boardBefore 走子前的棋盘
 * @param {{from:number,to:number}} move
 */
export function toChineseMove(boardBefore, move) {
  const piece = boardBefore[move.from];
  if (!piece) return '??';
  const fromX = move.from % 9;
  const fromY = Math.floor(move.from / 9);
  const toX = move.to % 9;
  const toY = Math.floor(move.to / 9);
  const { side, type } = piece;
  const name = PIECE_NAMES[side][type];
  const dir = forwardDir(side);

  // 同一纵线上有多个同类子时，用“前/后”区分
  const sameFile = [];
  for (let y = 0; y < 10; y += 1) {
    const p = boardBefore[y * 9 + fromX];
    if (p && p.side === side && p.type === type) sameFile.push(y);
  }

  let subject = `${name}${numeral(fileNumber(fromX, side), side)}`;
  if (sameFile.length > 1) {
    // 距离对方底线最近的为“前”
    const ordered = side === RED ? sameFile.slice().sort((a, b) => b - a) : sameFile.slice().sort((a, b) => a - b);
    const pos = ordered.indexOf(fromY);
    const prefix = pos === 0 ? '前' : pos === ordered.length - 1 ? '后' : '中';
    subject = `${prefix}${name}`;
    if (sameFile.length > 3 && pos > 0 && pos < ordered.length - 1) {
      subject = `${name}${numeral(fileNumber(fromX, side), side)}`;
    }
  }

  let action = '平';
  if (fromX === toX) {
    action = (toY - fromY) * dir > 0 ? '进' : '退';
  } else if (fromY !== toY) {
    action = (toY - fromY) * dir > 0 ? '进' : '退';
  }

  let tail;
  if (DIAGONAL_TYPES.has(type) || fromY === toY) {
    // 斜行子（马、仕、相）与横走：目标纵线
    tail = numeral(fileNumber(toX, side), side);
  } else {
    // 直行子纵走：步数
    tail = numeral(Math.abs(toY - fromY), side);
  }

  return `${subject}${action}${tail}`;
}

/** 开局阶段的提示性文字 */
export function checkHint(board, side) {
  const king = findKing(board, side);
  if (king < 0) return '';
  const x = king % 9;
  const y = Math.floor(king / 9);
  return isSquareAttacked(board, x, y, 1 - side) ? '将军' : '';
}

export function coordOf(cell) {
  return { x: cell % 9, y: Math.floor(cell / 9) };
}

export function posName(cell) {
  const { x, y } = coordOf(cell);
  return `${'abcdefghi'[x]}${y + 1}`;
}
