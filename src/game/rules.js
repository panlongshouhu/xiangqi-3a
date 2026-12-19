// 中国象棋完整规则引擎（纯函数，浏览器与 Node 共用）

export const RED = 0;
export const BLACK = 1;

export const PIECE_NAMES = {
  [RED]: { king: '帅', advisor: '仕', elephant: '相', horse: '马', rook: '车', cannon: '炮', pawn: '兵' },
  [BLACK]: { king: '将', advisor: '士', elephant: '象', horse: '马', rook: '车', cannon: '炮', pawn: '卒' },
};

export const idx = (x, y) => y * 9 + x;
export const inBoard = (x, y) => x >= 0 && x < 9 && y >= 0 && y < 10;
export const inPalace = (x, y, side) =>
  x >= 3 && x <= 5 && (side === RED ? y >= 0 && y <= 2 : y >= 7 && y <= 9);
export const forwardDir = (side) => (side === RED ? 1 : -1);

/** 每个棋子的 id 稳定不变，便于 3D 场景做动画与增量更新 */
export function createInitialBoard() {
  const board = new Array(90).fill(null);
  const back = ['rook', 'horse', 'elephant', 'advisor', 'king', 'advisor', 'elephant', 'horse', 'rook'];

  const put = (x, y, side, type, tag) => {
    board[idx(x, y)] = {
      id: `${side === RED ? 'r' : 'b'}-${type}-${tag ?? `${x}${y}`}`,
      side,
      type,
    };
  };

  for (let x = 0; x < 9; x += 1) {
    put(x, 0, RED, back[x], `${x}0`);
    put(x, 9, BLACK, back[x], `${x}9`);
  }
  put(1, 2, RED, 'cannon', '12');
  put(7, 2, RED, 'cannon', '72');
  put(1, 7, BLACK, 'cannon', '17');
  put(7, 7, BLACK, 'cannon', '77');
  for (const x of [0, 2, 4, 6, 8]) {
    put(x, 3, RED, 'pawn', `${x}3`);
    put(x, 6, BLACK, 'pawn', `${x}6`);
  }
  return board;
}

function canLand(board, x, y, side) {
  if (!inBoard(x, y)) return false;
  const target = board[idx(x, y)];
  return !target || target.side !== side;
}

/** 生成伪合法着法（不检查己方是否被将军） */
export function generatePseudoMoves(board, side) {
  const moves = [];
  const push = (from, x, y) => {
    const target = board[idx(x, y)];
    moves.push({ from, to: idx(x, y), captured: target ? target.type : null, capturedSide: target ? target.side : null });
  };

  for (let from = 0; from < 90; from += 1) {
    const piece = board[from];
    if (!piece || piece.side !== side) continue;
    const x = from % 9;
    const y = (from - x) / 9;
    const { type } = piece;

    if (type === 'king') {
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nx = x + dx;
        const ny = y + dy;
        if (inPalace(nx, ny, side) && canLand(board, nx, ny, side)) push(from, nx, ny);
      }
      // 将帅照面：可以直接“飞将”吃掉对方将帅
      const dir = forwardDir(side);
      let ny = y + dir;
      while (inBoard(x, ny)) {
        const hit = board[idx(x, ny)];
        if (hit) {
          if (hit.type === 'king' && hit.side !== side) push(from, x, ny);
          break;
        }
        ny += dir;
      }
    } else if (type === 'advisor') {
      for (const [dx, dy] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) {
        const nx = x + dx;
        const ny = y + dy;
        if (inPalace(nx, ny, side) && canLand(board, nx, ny, side)) push(from, nx, ny);
      }
    } else if (type === 'elephant') {
      for (const [dx, dy] of [[2, 2], [2, -2], [-2, 2], [-2, -2]]) {
        const nx = x + dx;
        const ny = y + dy;
        if (!inBoard(nx, ny)) continue;
        if (side === RED ? ny > 4 : ny < 5) continue; // 象/相不过河
        if (board[idx(x + dx / 2, y + dy / 2)]) continue; // 塞象眼
        if (canLand(board, nx, ny, side)) push(from, nx, ny);
      }
    } else if (type === 'horse') {
      const steps = [
        [1, 2, 0, 1], [-1, 2, 0, 1], [1, -2, 0, -1], [-1, -2, 0, -1],
        [2, 1, 1, 0], [2, -1, 1, 0], [-2, 1, -1, 0], [-2, -1, -1, 0],
      ];
      for (const [dx, dy, lx, ly] of steps) {
        const nx = x + dx;
        const ny = y + dy;
        if (!inBoard(nx, ny)) continue;
        if (board[idx(x + lx, y + ly)]) continue; // 蹩马腿
        if (canLand(board, nx, ny, side)) push(from, nx, ny);
      }
    } else if (type === 'rook') {
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        let nx = x + dx;
        let ny = y + dy;
        while (inBoard(nx, ny)) {
          const target = board[idx(nx, ny)];
          if (!target) {
            push(from, nx, ny);
          } else {
            if (target.side !== side) push(from, nx, ny);
            break;
          }
          nx += dx;
          ny += dy;
        }
      }
    } else if (type === 'cannon') {
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        let nx = x + dx;
        let ny = y + dy;
        // 炮的走子：像车一样滑行，不能吃子
        while (inBoard(nx, ny) && !board[idx(nx, ny)]) {
          push(from, nx, ny);
          nx += dx;
          ny += dy;
        }
        // 炮的吃子：越过一个炮架，击中后面的第一枚敌子
        if (!inBoard(nx, ny)) continue;
        nx += dx;
        ny += dy;
        while (inBoard(nx, ny) && !board[idx(nx, ny)]) {
          nx += dx;
          ny += dy;
        }
        if (inBoard(nx, ny)) {
          const target = board[idx(nx, ny)];
          if (target.side !== side) push(from, nx, ny);
        }
      }
    } else if (type === 'pawn') {
      const ny = y + forwardDir(side);
      if (inBoard(x, ny) && canLand(board, x, ny, side)) push(from, x, ny);
      const crossed = side === RED ? y >= 5 : y <= 4;
      if (crossed) {
        for (const dx of [-1, 1]) {
          const nx = x + dx;
          if (inBoard(nx, y) && canLand(board, nx, y, side)) push(from, nx, y);
        }
      }
    }
  }
  return moves;
}

export function makeMove(board, from, to) {
  const next = board.slice();
  const capturedPiece = next[to];
  next[to] = next[from];
  next[from] = null;
  return { board: next, captured: capturedPiece };
}

export function findKing(board, side) {
  for (let i = 0; i < 90; i += 1) {
    const piece = board[i];
    if (piece && piece.side === side && piece.type === 'king') return i;
  }
  return -1;
}

/**
 * 判断 (x,y) 是否被 bySide 攻击。用逆向扫描而非生成全部着法，AI 搜索时性能好很多。
 */
export function isSquareAttacked(board, x, y, bySide) {
  const at = (px, py) => (inBoard(px, py) ? board[idx(px, py)] : null);

  // 兵/卒
  if (bySide === RED) {
    const front = at(x, y - 1);
    if (front && front.side === RED && front.type === 'pawn') return true;
    if (y >= 5) {
      for (const dx of [-1, 1]) {
        const p = at(x + dx, y);
        if (p && p.side === RED && p.type === 'pawn') return true;
      }
    }
  } else {
    const front = at(x, y + 1);
    if (front && front.side === BLACK && front.type === 'pawn') return true;
    if (y <= 4) {
      for (const dx of [-1, 1]) {
        const p = at(x + dx, y);
        if (p && p.side === BLACK && p.type === 'pawn') return true;
      }
    }
  }

  // 马（含蹩马腿）
  const horseStarts = [
    [2, 1], [2, -1], [-2, 1], [-2, -1],
    [1, 2], [1, -2], [-1, 2], [-1, -2],
  ];
  for (const [dx, dy] of horseStarts) {
    const hx = x + dx;
    const hy = y + dy;
    if (!inBoard(hx, hy)) continue;
    const h = board[idx(hx, hy)];
    if (!h || h.side !== bySide || h.type !== 'horse') continue;
    // 马腿从马的位置沿长轴方向迈一格
    const legFromHorseX = hx + Math.sign(x - hx) * (Math.abs(x - hx) === 2 ? 1 : 0);
    const legFromHorseY = hy + Math.sign(y - hy) * (Math.abs(y - hy) === 2 ? 1 : 0);
    if (!board[idx(legFromHorseX, legFromHorseY)]) return true;
  }

  // 士
  if (inPalace(x, y, bySide)) {
    for (const [dx, dy] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) {
      const a = at(x + dx, y + dy);
      if (a && a.side === bySide && a.type === 'advisor') return true;
    }
  }

  // 象/相
  if (bySide === RED ? y <= 4 : y >= 5) {
    for (const [dx, dy] of [[2, 2], [2, -2], [-2, 2], [-2, -2]]) {
      const ex = x + dx;
      const ey = y + dy;
      if (!inBoard(ex, ey)) continue;
      const e = board[idx(ex, ey)];
      if (!e || e.side !== bySide || e.type !== 'elephant') continue;
      if (!board[idx(x + dx / 2, y + dy / 2)]) return true;
    }
  }

  // 将帅：贴身一格
  for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
    const k = at(x + dx, y + dy);
    if (k && k.side === bySide && k.type === 'king') return true;
  }

  // 车、炮、将帅照面（沿四条直线扫描）
  const directions = [[1, 0], [-1, 0], [0, 1], [0, -1]];
  for (const [dx, dy] of directions) {
    let nx = x + dx;
    let ny = y + dy;
    let first = null;
    while (inBoard(nx, ny)) {
      const p = board[idx(nx, ny)];
      if (p) {
        first = p;
        break;
      }
      nx += dx;
      ny += dy;
    }
    if (first) {
      if (first.side === bySide && first.type === 'rook') return true;
      if (dx === 0 && first.side === bySide && first.type === 'king') return true; // 将帅照面
    }
    // 炮：越过第一个棋子（炮架），命中第二枚棋子
    if (first) {
      nx += dx;
      ny += dy;
      while (inBoard(nx, ny) && !board[idx(nx, ny)]) {
        nx += dx;
        ny += dy;
      }
      if (inBoard(nx, ny)) {
        const second = board[idx(nx, ny)];
        if (second.side === bySide && second.type === 'cannon') return true;
      }
    }
  }

  return false;
}

export function isInCheck(board, side) {
  const king = findKing(board, side);
  if (king < 0) return true;
  const x = king % 9;
  const y = (king - x) / 9;
  return isSquareAttacked(board, x, y, 1 - side);
}

/** 过滤掉会让己方将帅被攻击的着法 */
export function generateLegalMoves(board, side) {
  const king = findKing(board, side);
  if (king < 0) return [];
  const legal = [];
  for (const move of generatePseudoMoves(board, side)) {
    const { board: next } = makeMove(board, move.from, move.to);
    const nextKing = findKing(next, side);
    if (nextKing < 0) continue;
    const kx = nextKing % 9;
    const ky = (nextKing - kx) / 9;
    if (!isSquareAttacked(next, kx, ky, 1 - side)) legal.push(move);
  }
  return legal;
}

/** 若 side 已无子可走，返回胜负结果；否则 null */
export function getGameResult(board, side) {
  if (findKing(board, 1 - side) < 0) return { winner: side, reason: 'captured' };
  const moves = generateLegalMoves(board, side);
  if (moves.length > 0) return null;
  return { winner: 1 - side, reason: isInCheck(board, side) ? 'checkmate' : 'stalemate' };
}

export function moveIsLegal(board, side, from, to) {
  return generateLegalMoves(board, side).some((m) => m.from === from && m.to === to);
}

export function pieceAt(board, x, y) {
  return inBoard(x, y) ? board[idx(x, y)] : null;
}
