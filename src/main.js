import './style.css';
import './overlays.css';
import './redesign.css';
import { Stage } from './scene/Stage.js';
import {
  RED, BLACK, PIECE_NAMES, createInitialBoard, generateLegalMoves, findKing,
  isInCheck, getGameResult, makeMove, idx,
} from './game/rules.js';
import { toChineseMove } from './game/notation.js';
import { chooseMove, AI_LEVELS } from './game/ai.js';
import { SoundFX } from './audio/SoundFX.js';

const $ = (id) => document.getElementById(id);
const ENGINE_BASE = new URL('engine/', document.baseURI).href;

const ui = {
  scene: $('scene'),
  loadingScreen: $('loadingScreen'),
  soundBtn: $('soundBtn'),
  soundLabel: $('soundLabel'),
  rulesBtn: $('rulesBtn'),
  lobbyBtn: $('lobbyBtn'),
  turnBanner: $('turnBanner'),
  turnSeal: $('turnSeal'),
  turnKicker: $('turnKicker'),
  turnText: $('turnText'),
  hintBar: $('hintBar'),
  hintText: $('hintText'),
  panel: $('panel'),
  roundChip: $('roundChip'),
  redCard: $('redCard'),
  blackCard: $('blackCard'),
  redRole: $('redRole'),
  blackRole: $('blackRole'),
  redStatus: $('redStatus'),
  blackStatus: $('blackStatus'),
  statusLine: document.querySelector('.status-line'),
  statusText: $('statusText'),
  timerText: $('timerText'),
  moveCount: $('moveCount'),
  captureCount: $('captureCount'),
  capturedRed: $('capturedRed'),
  capturedBlack: $('capturedBlack'),
  moveLog: $('moveLog'),
  undoBtn: $('undoBtn'),
  restartBtn: $('restartBtn'),
  resignBtn: $('resignBtn'),
  titleScreen: $('titleScreen'),
  modeSelect: $('modeSelect'),
  difficultySelect: $('difficultySelect'),
  sideSelect: $('sideSelect'),
  difficultyRow: $('difficultyRow'),
  rankHint: $('rankHint'),
  sideRow: $('sideRow'),
  startBtn: $('startBtn'),
  resultModal: $('resultModal'),
  resultSeal: $('resultSeal'),
  resultTitle: $('resultTitle'),
  resultSub: $('resultSub'),
  resultMoves: $('resultMoves'),
  resultTime: $('resultTime'),
  resultCaptures: $('resultCaptures'),
  resultLobbyBtn: $('resultLobbyBtn'),
  resultAgainBtn: $('resultAgainBtn'),
  rulesModal: $('rulesModal'),
  rulesCloseBtn: $('rulesCloseBtn'),
  confirmModal: $('confirmModal'),
  confirmTitle: $('confirmTitle'),
  confirmText: $('confirmText'),
  confirmCancelBtn: $('confirmCancelBtn'),
  confirmOkBtn: $('confirmOkBtn'),
  toastLayer: $('toastLayer'),
  checkBanner: $('checkBanner'),
  screenFlash: $('screenFlash'),
};

let stage = null;
let muted = false;
try {
  muted = window.localStorage.getItem('xiangqi-muted') === '1';
} catch {
  muted = false;
}
const sfx = new SoundFX({ muted });

const titleSettings = { mode: 'ai', level: 'grandmaster', playerSide: RED };

const state = {
  active: false,
  mode: 'ai',
  level: 'grandmaster',
  playerSide: RED,
  humanSides: [RED],
  board: [],
  turn: RED,
  legalMoves: [],
  selected: null,
  selectedMoves: [],
  history: [],
  lastMove: null,
  status: 'playing',
  result: null,
  inCheck: null,
  thinking: false,
  locked: false,
  startedAt: 0,
  endedAt: null,
  aiToken: 0,
  aiTimer: null,
  aiDepth: 0,
  aiNodes: 0,
};

let confirmAction = null;
let lastBannerKey = null;
let bannerPulseToken = 0;
let lastMoveCount = 0;
let lastLogKey = '';
let lastCapturedKey = '';

// AI 独立线程：复杂搜索不阻塞 3D 场景
let aiWorker = null;
let aiRequestSeq = 0;
const aiPending = new Map();

// ---------------------------------------------------------------------------
// 基础工具
// ---------------------------------------------------------------------------

function formatTime(ms) {
  const total = Math.max(0, Math.floor(ms / 1000));
  const minutes = Math.floor(total / 60);
  const seconds = total % 60;
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
}

function currentElapsed() {
  if (!state.startedAt) return 0;
  if (state.endedAt) return state.endedAt - state.startedAt;
  return performance.now() - state.startedAt;
}

function sideName(side) {
  return side === RED ? '红方' : '黑方';
}

function sideGlyph(side) {
  return side === RED ? '帅' : '将';
}

function reasonText(result) {
  if (!result) return '';
  switch (result.reason) {
    case 'checkmate': return '将死';
    case 'stalemate': return '困毙';
    case 'captured': return '擒王';
    case 'resign': return '认输';
    default: return '';
  }
}

function isHumanTurn() {
  if (!state.active || state.status !== 'playing') return false;
  return state.mode === 'pvp' || state.turn === state.playerSide;
}

function modalIsOpen(el) {
  return el.classList.contains('show');
}

function openModal(el) {
  el.classList.add('show');
  el.setAttribute('aria-hidden', 'false');
}

function closeModal(el) {
  el.classList.remove('show');
  el.setAttribute('aria-hidden', 'true');
}

function closeAllModals() {
  closeModal(ui.resultModal);
  closeModal(ui.rulesModal);
  closeModal(ui.confirmModal);
  confirmAction = null;
}

function toast(message, tone = '') {
  const el = document.createElement('div');
  el.className = `toast ${tone}`.trim();
  el.textContent = message;
  ui.toastLayer.appendChild(el);
  window.setTimeout(() => el.remove(), 2650);
}

function triggerFlash(background = 'rgba(255, 150, 80, 0.35)', duration = 500) {
  ui.screenFlash.style.background = `radial-gradient(circle at 50% 48%, ${background}, transparent 65%)`;
  ui.screenFlash.classList.remove('flash');
  // 强制重排，重新触发动画
  void ui.screenFlash.offsetWidth;
  ui.screenFlash.style.animationDuration = `${duration}ms`;
  ui.screenFlash.classList.add('flash');
  window.setTimeout(() => ui.screenFlash.classList.remove('flash'), duration + 80);
}

function showCheckBanner() {
  ui.checkBanner.classList.remove('show');
  void ui.checkBanner.offsetWidth;
  ui.checkBanner.classList.add('show');
  window.setTimeout(() => ui.checkBanner.classList.remove('show'), 1250);
}

// ---------------------------------------------------------------------------
// 初始化
// ---------------------------------------------------------------------------

function showFatal(error) {
  console.error('[墨影棋局] 初始化失败', error);
  ui.loadingScreen.classList.add('error');
  const title = ui.loadingScreen.querySelector('.loading-title');
  const sub = ui.loadingScreen.querySelector('.loading-sub');
  const seal = ui.loadingScreen.querySelector('.loading-seal');
  if (seal) seal.textContent = '!';
  if (title) title.textContent = '战局启动失败';
  if (sub) {
    sub.textContent = '当前浏览器无法初始化 WebGL 2 渲染。请开启硬件加速，或使用最新版 Chrome / Edge / Safari 后重试。';
  }
}

function applyMutedUI() {
  ui.soundBtn.classList.toggle('muted', muted);
  ui.soundBtn.setAttribute('aria-pressed', String(!muted));
  ui.soundLabel.textContent = muted ? '静音' : '音效';
}

function updateTitleUI() {
  for (const btn of ui.modeSelect.querySelectorAll('.seg-btn')) {
    btn.classList.toggle('active', btn.dataset.mode === titleSettings.mode);
  }
  for (const btn of ui.difficultySelect.querySelectorAll('.seg-btn')) {
    btn.classList.toggle('active', btn.dataset.level === titleSettings.level);
  }
  for (const btn of ui.sideSelect.querySelectorAll('.seg-btn')) {
    btn.classList.toggle('active', btn.dataset.side === (titleSettings.playerSide === RED ? 'red' : 'black'));
  }
  ui.difficultyRow.classList.toggle('hidden', titleSettings.mode !== 'ai');
  ui.sideRow.classList.toggle('hidden', titleSettings.mode !== 'ai');
  const rankInfo = AI_LEVELS[titleSettings.level] ?? AI_LEVELS.grandmaster;
  ui.rankHint.textContent = `${rankInfo.label} · ${rankInfo.description}`;
  ui.rankHint.classList.toggle('hidden', titleSettings.mode !== 'ai');
}

function updateTimerDisplay() {
  ui.timerText.textContent = formatTime(currentElapsed());
}

function tickTimer() {
  if (state.active) updateTimerDisplay();
}

// ---------------------------------------------------------------------------
// 面板与 HUD 渲染
// ---------------------------------------------------------------------------

function renderCaptured() {
  const redCaptured = [];
  const blackCaptured = [];
  for (const entry of state.history) {
    if (!entry.captured) continue;
    if (entry.side === RED) redCaptured.push(entry.captured);
    else blackCaptured.push(entry.captured);
  }
  const key = `${redCaptured.map((p) => `${p.side}-${p.type}`).join(',')}|${blackCaptured.map((p) => `${p.side}-${p.type}`).join(',')}`;
  if (key === lastCapturedKey) return;
  lastCapturedKey = key;
  ui.capturedRed.replaceChildren();
  ui.capturedBlack.replaceChildren();
  const build = (container, pieces) => {
    if (pieces.length === 0) {
      const empty = document.createElement('span');
      empty.className = 'cap-empty';
      empty.textContent = '—';
      container.appendChild(empty);
      return;
    }
    for (const piece of pieces) {
      const chip = document.createElement('span');
      chip.className = `cap-chip ${piece.side === RED ? 'red' : 'black'}`;
      chip.textContent = PIECE_NAMES[piece.side][piece.type];
      chip.title = `${sideName(piece.side)}${PIECE_NAMES[piece.side][piece.type]}`;
      container.appendChild(chip);
    }
  };
  build(ui.capturedRed, redCaptured);
  build(ui.capturedBlack, blackCaptured);
}

function renderMoveLog() {
  const history = state.history;
  const key = history.map((entry) => entry.notation).join('|');
  if (key === lastLogKey && (history.length > 0 || ui.moveLog.childElementCount > 0)) return;
  lastLogKey = key;
  ui.moveLog.replaceChildren();
  if (history.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'empty-log';
    empty.textContent = '落子后，棋谱将在此显现';
    ui.moveLog.appendChild(empty);
    lastMoveCount = 0;
    return;
  }
  const lastIndex = history.length - 1;
  const frag = document.createDocumentFragment();
  for (let i = 0; i < history.length; i += 2) {
    const row = document.createElement('div');
    row.className = 'move-row';

    const number = document.createElement('span');
    number.className = 'move-no';
    number.textContent = String(i / 2 + 1).padStart(2, '0');
    row.appendChild(number);

    const redEntry = history[i];
    const blackEntry = history[i + 1];

    const redCell = document.createElement('span');
    redCell.className = `move-cell move-red${i === lastIndex ? ' latest' : ''}`;
    redCell.textContent = redEntry ? redEntry.notation : '…';
    if (!redEntry) redCell.classList.add('move-blank');
    row.appendChild(redCell);

    const blackCell = document.createElement('span');
    blackCell.className = `move-cell move-black${i + 1 === lastIndex ? ' latest' : ''}`;
    blackCell.textContent = blackEntry ? blackEntry.notation : '…';
    if (!blackEntry) blackCell.classList.add('move-blank');
    row.appendChild(blackCell);

    frag.appendChild(row);
  }
  ui.moveLog.appendChild(frag);
  // 新的一步落下后，把棋谱滚动到最新一行
  if (history.length !== lastMoveCount) {
    lastMoveCount = history.length;
    ui.moveLog.scrollTop = ui.moveLog.scrollHeight;
  }
}

function updateUI(forceBanner = false) {
  const active = state.active;
  const over = state.status === 'over';
  const result = state.result;
  const currentSide = state.turn;
  const busy = state.locked || state.thinking;

  // 角色与玩家卡片
  if (state.mode === 'pvp') {
    ui.redRole.textContent = '玩家一 · 执红';
    ui.blackRole.textContent = '玩家二 · 执黑';
  } else {
    const humanIsRed = state.playerSide === RED;
    const aiLabel = AI_LEVELS[state.level]?.label ?? '宿将';
    ui.redRole.textContent = humanIsRed ? '你 · 执红' : `电脑 · ${aiLabel}`;
    ui.blackRole.textContent = humanIsRed ? `电脑 · ${aiLabel}` : '你 · 执黑';
  }

  ui.redCard.classList.toggle('active', active && !over && currentSide === RED);
  ui.blackCard.classList.toggle('active', active && !over && currentSide === BLACK);
  ui.redCard.classList.toggle('winner', over && result?.winner === RED);
  ui.blackCard.classList.toggle('winner', over && result?.winner === BLACK);
  ui.redCard.classList.toggle('loser', over && result?.winner === BLACK);
  ui.blackCard.classList.toggle('loser', over && result?.winner === RED);

  const statusFor = (side) => {
    if (!active) return '待命';
    if (over) return result?.winner === side ? '胜利' : '败北';
    if (state.thinking && !isHumanTurn() && currentSide === side) return '思考中…';
    if (currentSide === side) return state.inCheck === side ? '被将军' : '行棋中';
    return '待命';
  };
  ui.redStatus.textContent = statusFor(RED);
  ui.blackStatus.textContent = statusFor(BLACK);

  // 状态行、提示、顶部横幅
  let statusText;
  let statusClass = '';
  let hint;
  let bannerText;
  if (!active) {
    statusText = '红方先行';
    hint = '选择红方棋子开始对弈';
    bannerText = '红方 · 行棋';
  } else if (over) {
    statusText = `${sideName(result.winner)}获胜 · ${reasonText(result)}`;
    statusClass = 'win';
    hint = '对局结束 · 点击「重开」再战一局';
    bannerText = `${sideName(result.winner)} · 胜`;
  } else if (state.thinking) {
    statusText = state.aiDepth > 0
      ? `${sideName(currentSide)}思考中 · 已算 ${state.aiDepth} 层`
      : `${sideName(currentSide)}思考中…`;
    statusClass = 'thinking';
    hint = state.aiDepth > 0
      ? `对手正在推演棋局…已完成 ${state.aiDepth} 层搜索`
      : '对手正在推演棋局…';
    bannerText = `${sideName(currentSide)} · 思考中`;
  } else if (state.locked) {
    statusText = `${sideName(currentSide)}落子中…`;
    hint = '正在落子…';
    bannerText = `${sideName(currentSide)} · 行棋`;
  } else if (state.inCheck === currentSide) {
    statusText = `${sideName(currentSide)}被将军！`;
    statusClass = 'danger';
    hint = '将军！必须应将、避将或吃掉进攻子';
    bannerText = `${sideName(currentSide)} · 将军`;
  } else if (!isHumanTurn()) {
    statusText = `${sideName(currentSide)}等待落子`;
    hint = '等待对手落子…';
    bannerText = `${sideName(currentSide)} · 行棋`;
  } else {
    statusText = `${sideName(currentSide)}行棋`;
    if (state.selected != null) {
      hint = state.selectedMoves.length > 0
        ? '选择发光落点落子 · 红圈为可吃子'
        : '此子没有合法落点，请另选棋子';
    } else {
      hint = state.mode === 'pvp' ? '选择棋子，点击发光落点落子' : '选择你的棋子，点击发光落点落子';
    }
    bannerText = `${sideName(currentSide)} · 行棋`;
  }
  ui.statusText.textContent = statusText;
  ui.statusLine.classList.remove('danger', 'thinking', 'win');
  if (statusClass) ui.statusLine.classList.add(statusClass);
  ui.hintText.textContent = hint;

  const sealSide = over ? result.winner : currentSide;
  ui.turnSeal.textContent = sideGlyph(sealSide);
  ui.turnSeal.classList.toggle('black', sealSide === BLACK);
  ui.turnSeal.classList.toggle('red', sealSide === RED);
  ui.turnKicker.textContent = over ? 'BATTLE CONCLUDED' : sealSide === RED ? 'RED TO MOVE' : 'BLACK TO MOVE';
  ui.turnText.textContent = bannerText;
  const bannerKey = `${active}|${state.status}|${state.thinking}|${currentSide}|${bannerText}|${state.locked}`;
  if (forceBanner || bannerKey !== lastBannerKey) {
    lastBannerKey = bannerKey;
    const pulseToken = ++bannerPulseToken;
    ui.turnBanner.classList.remove('pulse');
    // 用双 rAF 重启动画，避免同步读取 offsetWidth 触发整页回流
    window.requestAnimationFrame(() => {
      window.requestAnimationFrame(() => {
        if (pulseToken === bannerPulseToken) ui.turnBanner.classList.add('pulse');
      });
    });
  }

  // 回合、统计
  ui.roundChip.textContent = over ? '终局' : `第 ${Math.floor(state.history.length / 2) + 1} 回合`;
  ui.moveCount.textContent = String(state.history.length);
  ui.captureCount.textContent = String(state.history.filter((entry) => entry.captured).length);
  renderCaptured();
  renderMoveLog();
  updateTimerDisplay();

  // 按钮可用性
  const hasHumanMove = state.mode === 'pvp'
    ? state.history.length > 0
    : state.history.some((entry) => entry.side === state.playerSide);
  ui.undoBtn.disabled = !active || busy || !hasHumanMove;
  ui.restartBtn.disabled = !active || busy;
  ui.resignBtn.disabled = !active || busy || over;
  ui.lobbyBtn.disabled = !active || busy;
}

// ---------------------------------------------------------------------------
// 对局流程
// ---------------------------------------------------------------------------

function cancelAI() {
  state.aiToken += 1;
  if (aiWorker) aiWorker.postMessage({ type: 'stop' });
  if (state.aiTimer) {
    window.clearTimeout(state.aiTimer);
    state.aiTimer = null;
  }
  state.thinking = false;
  state.aiDepth = 0;
  state.aiNodes = 0;
}

function ensureAIWorker() {
  if (aiWorker) return aiWorker;
  try {
    const worker = new Worker(new URL('./game/aiWorker.js', import.meta.url));
    worker.onmessage = (event) => {
      const data = event.data || {};
      if (data.type === 'progress') {
        const pending = aiPending.get(data.id);
        if (pending) pending.onProgress?.(data);
        return;
      }
      if (data.type !== 'result' && data.type !== 'error') return;
      const pending = aiPending.get(data.id);
      if (!pending) return;
      aiPending.delete(data.id);
      if (data.type === 'result') pending.resolve(data);
      else pending.reject(new Error(data.message || 'AI worker error'));
    };
    worker.onerror = (event) => {
      console.error('[AI Worker]', event.message || 'worker error');
      for (const pending of aiPending.values()) pending.reject(new Error('AI worker failed'));
      aiPending.clear();
      worker.terminate();
      if (aiWorker === worker) aiWorker = null;
    };
    aiWorker = worker;
  } catch (error) {
    console.warn('[AI] 无法创建 Worker，将回退主线程搜索', error);
    aiWorker = null;
  }
  return aiWorker;
}

function requestAIMove(board, side, level, onProgress = null) {
  const worker = ensureAIWorker();
  if (!worker) return Promise.reject(new Error('worker unavailable'));
  return new Promise((resolve, reject) => {
    const id = ++aiRequestSeq;
    const timer = window.setTimeout(() => {
      if (aiPending.has(id)) {
        aiPending.delete(id);
        reject(new Error('AI worker timeout'));
      }
    }, 30000);
    aiPending.set(id, {
      onProgress,
      resolve: (value) => {
        window.clearTimeout(timer);
        resolve(value);
      },
      reject: (error) => {
        window.clearTimeout(timer);
        reject(error);
      },
    });
    const rank = AI_LEVELS[level] ?? AI_LEVELS.grandmaster;
    worker.postMessage({
      id,
      board,
      side,
      level,
      engineBase: ENGINE_BASE,
      engine: { depth: rank.engineDepth, movetime: rank.engineTimeMs },
    });
  });
}

function resetBoardState(board, turn) {
  state.board = board;
  state.turn = turn;
  state.legalMoves = generateLegalMoves(board, turn);
  state.inCheck = findKing(board, turn) >= 0 && isInCheck(board, turn) ? turn : null;
  state.selected = null;
  state.selectedMoves = [];
}

function startGame(options = {}) {
  cancelAI();
  state.active = true;
  state.mode = options.mode ?? titleSettings.mode;
  state.level = options.level ?? titleSettings.level;
  state.playerSide = options.playerSide ?? titleSettings.playerSide;
  state.humanSides = state.mode === 'pvp' ? [RED, BLACK] : [state.playerSide];
  titleSettings.mode = state.mode;
  titleSettings.level = state.level;
  titleSettings.playerSide = state.playerSide;

  state.history = [];
  state.result = null;
  state.status = 'playing';
  state.locked = false;
  state.thinking = false;
  state.lastMove = null;
  state.startedAt = performance.now();
  state.endedAt = null;
  resetBoardState(createInitialBoard(), RED);

  closeAllModals();
  if (stage) {
    stage.resetEffects();
    stage.setPlayerSide(state.mode === 'pvp' ? RED : state.playerSide);
    stage.setViewMode('game');
    stage.syncBoard(state.board);
    stage.setLastMove(null);
    stage.setCheck(null);
    stage.clearSelection();
    stage.setHover(null, null);
  }
  if (ui.scene) ui.scene.style.cursor = 'default';
  document.body.classList.remove('mode-title');
  document.body.classList.add('mode-playing');
  lastBannerKey = null;
  lastMoveCount = 0;
  updateTitleUI();
  updateUI(true);

  sfx.unlock().then(() => {
    sfx.setAmbient(true);
    sfx.play('start');
    window.setTimeout(() => {
      if (state.active) sfx.play('horn');
    }, 160);
  });
  triggerFlash('rgba(255, 190, 110, 0.2)', 520);

  if (!isHumanTurn()) scheduleAI();
}

function scheduleAI() {
  if (!state.active || state.status !== 'playing' || isHumanTurn()) return;
  cancelAI();
  const token = state.aiToken;
  const boardSnapshot = state.board;
  const side = state.turn;
  const level = state.level;
  state.thinking = true;
  state.aiDepth = 0;
  state.aiNodes = 0;
  updateUI();
  const minDelay = new Promise((resolve) => window.setTimeout(resolve, 430));
  let lastProgressPaint = 0;
  (async () => {
    let move = null;
    try {
      const [response] = await Promise.all([
        requestAIMove(boardSnapshot, side, level, (info) => {
          if (token !== state.aiToken || !state.thinking) return;
          state.aiDepth = info.depth || 0;
          state.aiNodes = info.nodes || 0;
          const now = performance.now();
          if (now - lastProgressPaint < 100) return;
          lastProgressPaint = now;
          updateUI();
        }),
        minDelay,
      ]);
      move = response.move;
    } catch (error) {
      if (token !== state.aiToken) return;
      console.warn('[AI] Worker 未就绪，回退到主线程搜索', error);
      await minDelay;
      if (token !== state.aiToken) return;
      // 给浏览器一帧时间画出“思考中”状态
      await new Promise((resolve) => window.setTimeout(resolve, 30));
      if (token !== state.aiToken) return;
      try {
        // 引擎不可用时只做一次很短的主线程搜索，避免长时间阻塞操作
        const fallbackRank = AI_LEVELS[level] ?? AI_LEVELS.grandmaster;
        move = chooseMove(boardSnapshot, side, level, {
          timeMs: Math.min(250, fallbackRank.timeMs),
        });
      } catch (searchError) {
        console.error('[AI] 搜索失败', searchError);
      }
    }
    if (token !== state.aiToken || state.status !== 'playing' || state.turn !== side) return;
    if (move && !state.legalMoves.some((m) => m.from === move.from && m.to === move.to)) {
      console.warn('[AI] 引擎返回了非法着法，回退到主线程搜索', move);
      move = chooseMove(boardSnapshot, side, level);
    }
    const rank = AI_LEVELS[level] ?? AI_LEVELS.grandmaster;
    if (
      move
      && rank.engineRandom > 0
      && state.board[move.to]?.type !== 'king'
      && Math.random() < rank.engineRandom
    ) {
      const legal = generateLegalMoves(boardSnapshot, side);
      const alternatives = legal.filter((m) => !(m.from === move.from && m.to === move.to));
      if (alternatives.length > 0) {
        move = alternatives[Math.floor(Math.random() * alternatives.length)];
      }
    }
    state.thinking = false;
    if (!move) {
      const result = getGameResult(state.board, state.turn);
      if (result) concludeGame(result);
      else {
        updateUI();
        toast('对手没有可落子的位置', 'danger');
      }
      return;
    }
    attemptMove(move, { ai: true });
  })();
}

async function attemptMove(move, { ai = false } = {}) {
  if (state.locked || state.status !== 'playing') return;
  const piece = state.board[move.from];
  if (!piece || piece.side !== state.turn) return;
  const legal = state.legalMoves.find((m) => m.from === move.from && m.to === move.to);
  if (!legal) return;

  const boardBefore = state.board;
  const mover = piece.side;
  const capturedPiece = state.board[move.to] || null;
  const notation = toChineseMove(boardBefore, move);

  state.locked = true;
  state.selected = null;
  state.selectedMoves = [];
  if (stage) {
    stage.clearSelection();
    stage.setHover(null, null);
  }
  updateUI();

  if (stage) {
    await stage.animateMove({
      pieceId: piece.id,
      from: move.from,
      to: move.to,
      captureId: capturedPiece?.id ?? null,
      captureSide: capturedPiece?.side ?? null,
      onFire: () => {
        sfx.play('cannon');
      },
      onImpact: (kind) => {
        if (kind === 'capture') {
          sfx.play('capture', { piece: piece.type, victim: capturedPiece?.type });
        } else {
          sfx.play('move', { piece: piece.type });
        }
      },
    });
  }

  // 如果动画期间发生了外部重置，则放弃本次落子
  if (!state.active) return;

  const { board: nextBoard } = makeMove(boardBefore, move.from, move.to);
  state.board = nextBoard;
  state.lastMove = { from: move.from, to: move.to };
  state.history.push({
    move: { from: move.from, to: move.to },
    side: mover,
    type: piece.type,
    notation,
    boardBefore,
    turnBefore: mover,
    captured: capturedPiece,
  });
  state.turn = 1 - mover;
  state.legalMoves = generateLegalMoves(state.board, state.turn);
  const result = getGameResult(state.board, state.turn);
  if (stage) stage.setLastMove(state.lastMove);
  state.locked = false;

  if (result) {
    concludeGame(result);
    return;
  }

  state.status = 'playing';
  state.inCheck = findKing(state.board, state.turn) >= 0 && isInCheck(state.board, state.turn)
    ? state.turn
    : null;
  const checkCell = state.inCheck != null ? findKing(state.board, state.inCheck) : -1;
  if (stage) {
    stage.setCheck(checkCell >= 0 ? checkCell : null);
    if (checkCell >= 0) stage.checkBurst(checkCell);
  }
  updateUI();

  if (state.inCheck != null) {
    showCheckBanner();
    sfx.play('check');
  }
  if (!isHumanTurn()) scheduleAI();
}

function concludeGame(result, { resign = false } = {}) {
  cancelAI();
  state.status = 'over';
  state.result = result;
  state.endedAt = performance.now();
  state.locked = false;
  state.thinking = false;
  state.selected = null;
  state.selectedMoves = [];
  const winner = result.winner;
  const loser = 1 - winner;
  let checkCell = -1;
  if (!resign && result.reason === 'checkmate') {
    checkCell = findKing(state.board, loser);
    state.inCheck = checkCell >= 0 ? loser : null;
  } else {
    state.inCheck = null;
  }
  if (stage) {
    stage.clearSelection();
    stage.setHover(null, null);
    stage.setCheck(checkCell >= 0 ? checkCell : null);
    if (checkCell >= 0) stage.checkBurst(checkCell);
  }
  updateUI(true);

  const winnerIsRed = winner === RED;
  ui.resultSeal.textContent = sideGlyph(winner);
  ui.resultSeal.className = `result-seal ${winnerIsRed ? 'red' : 'black'}`;
  ui.resultTitle.textContent = `${sideName(winner)}胜利`;
  let sub;
  if (state.mode === 'ai') {
    const humanWon = winner === state.playerSide;
    sub = `${humanWon ? '你赢了' : '惜败'} · ${reasonText(result)}`;
  } else {
    sub = `双人对弈 · ${reasonText(result)}`;
  }
  ui.resultSub.textContent = sub;
  ui.resultMoves.textContent = String(state.history.length);
  ui.resultTime.textContent = formatTime(currentElapsed());
  ui.resultCaptures.textContent = String(state.history.filter((entry) => entry.captured).length);
  openModal(ui.resultModal);

  if (stage) stage.victoryShow(winner);
  const sound = state.mode === 'ai' ? (winner === state.playerSide ? 'win' : 'lose') : 'win';
  sfx.play(sound);
}

function goLobby() {
  cancelAI();
  state.active = false;
  state.status = 'playing';
  state.result = null;
  state.locked = false;
  state.thinking = false;
  state.history = [];
  state.lastMove = null;
  state.startedAt = 0;
  state.endedAt = null;
  resetBoardState(createInitialBoard(), RED);
  closeAllModals();
  if (stage) {
    stage.resetEffects();
    stage.setPlayerSide(RED);
    stage.setViewMode('title');
    stage.syncBoard(state.board);
    stage.setLastMove(null);
    stage.setCheck(null);
    stage.clearSelection();
    stage.setHover(null, null);
  }
  if (ui.scene) ui.scene.style.cursor = 'default';
  document.body.classList.remove('mode-playing');
  document.body.classList.add('mode-title');
  lastBannerKey = null;
  lastMoveCount = 0;
  sfx.setAmbient(true);
  updateTitleUI();
  updateUI(true);
}

function undoMove() {
  if (!state.active || state.locked || state.thinking) return;
  if (state.history.length === 0) {
    toast('尚未落子，无棋可悔', 'danger');
    return;
  }
  if (state.mode === 'ai' && !state.history.some((entry) => entry.side === state.playerSide)) {
    toast('你尚未落子，无棋可悔', 'danger');
    return;
  }
  cancelAI();
  while (state.history.length > 0) {
    const entry = state.history.pop();
    state.board = entry.boardBefore;
    state.turn = entry.turnBefore;
    if (state.mode === 'pvp') break;
    if (entry.side === state.playerSide && state.turn === state.playerSide) break;
  }
  state.status = 'playing';
  state.result = null;
  state.locked = false;
  state.thinking = false;
  state.selected = null;
  state.selectedMoves = [];
  state.endedAt = null;
  state.legalMoves = generateLegalMoves(state.board, state.turn);
  state.inCheck = findKing(state.board, state.turn) >= 0 && isInCheck(state.board, state.turn) ? state.turn : null;
  const lastEntry = state.history[state.history.length - 1] || null;
  state.lastMove = lastEntry ? { ...lastEntry.move } : null;

  closeModal(ui.resultModal);
  closeModal(ui.confirmModal);
  if (stage) {
    stage.resetEffects();
    stage.syncBoard(state.board);
    stage.setLastMove(state.lastMove);
    const checkCell = state.inCheck != null ? findKing(state.board, state.inCheck) : -1;
    stage.setCheck(checkCell >= 0 ? checkCell : null);
    stage.clearSelection();
    stage.setHover(null, null);
  }
  if (ui.scene) ui.scene.style.cursor = 'default';
  sfx.play('undo');
  updateUI(true);
  if (!isHumanTurn()) scheduleAI();
}

function clearSelection() {
  state.selected = null;
  state.selectedMoves = [];
  if (stage) {
    stage.clearSelection();
    stage.setHover(null, null);
  }
  updateUI();
}

function selectPiece(cell) {
  const piece = state.board[cell];
  if (!piece || piece.side !== state.turn) return;
  const moves = state.legalMoves.filter((m) => m.from === cell);
  state.selected = cell;
  state.selectedMoves = moves;
  if (stage) stage.showSelection(piece.id, cell, moves, state.board);
  sfx.play('select', { piece: piece.type });
  updateUI();
}

function onCellClick(cell) {
  if (!state.active || state.locked || state.thinking || state.status !== 'playing') return;
  if (!isHumanTurn()) return;

  if (state.selected != null) {
    const move = state.selectedMoves.find((m) => m.to === cell);
    if (move) {
      state.selected = null;
      state.selectedMoves = [];
      if (stage) stage.clearSelection();
      attemptMove(move);
      return;
    }
  }

  const piece = state.board[cell];
  if (piece && piece.side === state.turn) {
    if (state.selected === cell) {
      clearSelection();
    } else {
      selectPiece(cell);
    }
    return;
  }
  if (state.selected != null) {
    clearSelection();
  }
}

function updateHover(clientX, clientY) {
  if (!stage) return;
  if (!state.active || state.locked || state.thinking) {
    stage.setHover(null, null);
    if (ui.scene) ui.scene.style.cursor = 'default';
    return;
  }
  const hit = stage.pickCell(clientX, clientY);
  if (!hit) {
    stage.setHover(null, null);
    if (ui.scene) ui.scene.style.cursor = 'default';
    return;
  }
  const piece = state.board[hit.cell];
  const isLegalTarget = state.selectedMoves.some((m) => m.to === hit.cell);
  const canSelect = Boolean(piece && piece.side === state.turn && isHumanTurn());
  stage.setHover(hit.cell, canSelect ? piece.id : null);
  if (ui.scene) ui.scene.style.cursor = isLegalTarget || canSelect ? 'pointer' : 'default';
}

// ---------------------------------------------------------------------------
// 确认弹层与大厅返回
// ---------------------------------------------------------------------------

function openConfirm({ title, text, confirmLabel = '确认', onConfirm }) {
  ui.confirmTitle.textContent = title;
  ui.confirmText.textContent = text;
  ui.confirmOkBtn.textContent = confirmLabel;
  confirmAction = onConfirm;
  openModal(ui.confirmModal);
}

function requestRestart() {
  if (!state.active || state.locked || state.thinking) return;
  openConfirm({
    title: '重新开始？',
    text: '当前棋局的走子记录将被清空，双方回到初始阵型。',
    confirmLabel: '重新开始',
    onConfirm: () => startGame({ mode: state.mode, level: state.level, playerSide: state.playerSide }),
  });
}

function requestResign() {
  if (!state.active || state.locked || state.thinking || state.status === 'over') return;
  openConfirm({
    title: '确认认输？',
    text: `${sideName(state.turn)}认输后，本局将立即判定对手获胜。`,
    confirmLabel: '认输',
    onConfirm: () => {
      if (!state.active || state.status !== 'playing' || state.locked) return;
      concludeGame({ winner: 1 - state.turn, reason: 'resign' }, { resign: true });
    },
  });
}

function requestLobby() {
  if (!state.active || state.locked || state.thinking) return;
  if (state.status === 'over') {
    goLobby();
    return;
  }
  openConfirm({
    title: '返回大厅？',
    text: '当前对局不会保存，未完成的棋局将被放弃。',
    confirmLabel: '返回大厅',
    onConfirm: goLobby,
  });
}

// ---------------------------------------------------------------------------
// 事件绑定
// ---------------------------------------------------------------------------

function bindEvents() {
  // 首次触摸/点击解锁音频
  window.addEventListener('pointerdown', () => {
    sfx.unlock().then(() => {
      sfx.setAmbient(true);
    });
  }, { once: true, passive: true });

  // 大厅配置
  ui.modeSelect.addEventListener('click', (event) => {
    const btn = event.target.closest('button[data-mode]');
    if (!btn) return;
    titleSettings.mode = btn.dataset.mode;
    updateTitleUI();
    sfx.unlock().then(() => sfx.play('ui'));
  });
  ui.difficultySelect.addEventListener('click', (event) => {
    const btn = event.target.closest('button[data-level]');
    if (!btn) return;
    titleSettings.level = btn.dataset.level;
    updateTitleUI();
    sfx.unlock().then(() => sfx.play('ui'));
  });
  ui.sideSelect.addEventListener('click', (event) => {
    const btn = event.target.closest('button[data-side]');
    if (!btn) return;
    titleSettings.playerSide = btn.dataset.side === 'red' ? RED : BLACK;
    updateTitleUI();
    sfx.unlock().then(() => sfx.play('ui'));
  });
  ui.startBtn.addEventListener('click', () => {
    startGame({ ...titleSettings });
  });

  // 顶部按钮
  ui.soundBtn.addEventListener('click', () => {
    muted = !muted;
    sfx.setMuted(muted);
    applyMutedUI();
    try {
      window.localStorage.setItem('xiangqi-muted', muted ? '1' : '0');
    } catch {
      /* localStorage 不可用时忽略 */
    }
    if (!muted) {
      sfx.unlock().then(() => {
        sfx.setAmbient(true);
        sfx.play('ui');
      });
    }
  });
  ui.rulesBtn.addEventListener('click', () => {
    sfx.unlock().then(() => sfx.play('ui'));
    openModal(ui.rulesModal);
  });
  ui.rulesCloseBtn.addEventListener('click', () => closeModal(ui.rulesModal));
  ui.rulesModal.addEventListener('click', (event) => {
    if (event.target === ui.rulesModal) closeModal(ui.rulesModal);
  });
  ui.lobbyBtn.addEventListener('click', requestLobby);

  // 面板操作
  ui.undoBtn.addEventListener('click', undoMove);
  ui.restartBtn.addEventListener('click', requestRestart);
  ui.resignBtn.addEventListener('click', requestResign);

  // 结果弹层
  ui.resultAgainBtn.addEventListener('click', () => {
    closeModal(ui.resultModal);
    startGame({ mode: state.mode, level: state.level, playerSide: state.playerSide });
  });
  ui.resultLobbyBtn.addEventListener('click', () => {
    closeModal(ui.resultModal);
    goLobby();
  });

  // 确认弹层
  ui.confirmOkBtn.addEventListener('click', () => {
    const action = confirmAction;
    confirmAction = null;
    closeModal(ui.confirmModal);
    action?.();
  });
  ui.confirmCancelBtn.addEventListener('click', () => {
    confirmAction = null;
    closeModal(ui.confirmModal);
  });
  ui.confirmModal.addEventListener('click', (event) => {
    if (event.target === ui.confirmModal) {
      confirmAction = null;
      closeModal(ui.confirmModal);
    }
  });

  // 键盘
  window.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape') return;
    if (modalIsOpen(ui.rulesModal)) {
      closeModal(ui.rulesModal);
    } else if (modalIsOpen(ui.confirmModal)) {
      confirmAction = null;
      closeModal(ui.confirmModal);
    } else if (state.active && !state.locked && !state.thinking && state.selected != null) {
      clearSelection();
    }
  });

  // 画布交互
  const drag = {
    active: false, id: null, startX: 0, startY: 0, lastX: 0, lastY: 0, moved: false,
  };

  ui.scene.addEventListener('pointerdown', (event) => {
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    drag.active = true;
    drag.id = event.pointerId;
    drag.startX = event.clientX;
    drag.startY = event.clientY;
    drag.lastX = event.clientX;
    drag.lastY = event.clientY;
    drag.moved = false;
    try {
      ui.scene.setPointerCapture(event.pointerId);
    } catch {
      /* 某些浏览器在特定情况下不支持捕获，忽略即可 */
    }
  });

  ui.scene.addEventListener('pointermove', (event) => {
    stage.setPointer(
      (event.clientX / window.innerWidth) * 2 - 1,
      -((event.clientY / window.innerHeight) * 2 - 1),
    );
    if (drag.active && drag.id === event.pointerId) {
      const dx = event.clientX - drag.lastX;
      const dy = event.clientY - drag.lastY;
      drag.lastX = event.clientX;
      drag.lastY = event.clientY;
      if (!drag.moved && Math.hypot(event.clientX - drag.startX, event.clientY - drag.startY) > 6) {
        drag.moved = true;
        stage.setHover(null, null);
        ui.scene.style.cursor = 'grabbing';
      }
      if (drag.moved) stage.orbitBy(dx, dy);
      return;
    }
    if (!drag.active) updateHover(event.clientX, event.clientY);
  });

  const endDrag = (event) => {
    if (!drag.active || drag.id !== event.pointerId) return;
    drag.active = false;
    try {
      ui.scene.releasePointerCapture(event.pointerId);
    } catch {
      /* ignore */
    }
    if (!drag.moved && event.type === 'pointerup') {
      const hit = stage.pickCell(event.clientX, event.clientY);
      if (hit) {
        onCellClick(hit.cell);
      } else if (state.selected != null) {
        clearSelection();
      }
    }
    updateHover(event.clientX, event.clientY);
  };
  ui.scene.addEventListener('pointerup', endDrag);
  ui.scene.addEventListener('pointercancel', endDrag);
  ui.scene.addEventListener('pointerleave', () => {
    if (drag.active) return;
    stage.setHover(null, null);
    ui.scene.style.cursor = 'default';
  });
  ui.scene.addEventListener('wheel', (event) => {
    if (!state.active) return;
    event.preventDefault();
    stage.zoomBy(event.deltaY);
  }, { passive: false });
  ui.scene.addEventListener('contextmenu', (event) => event.preventDefault());

  // 顶层面板按钮如果在动画中点按，做最后一次防护
  ui.panel.addEventListener('pointerdown', (event) => {
    if (state.locked) {
      event.preventDefault();
      event.stopPropagation();
    }
  }, true);
}

// ---------------------------------------------------------------------------
// QA 调试接口（只读状态 + 自动化测试用的辅助）
// ---------------------------------------------------------------------------

function exposeDebugApi() {
  window.__XIANGQI_DEBUG__ = {
    getState() {
      return {
        active: state.active,
        mode: state.mode,
        level: state.level,
        playerSide: state.playerSide,
        turn: state.turn,
        status: state.status,
        result: state.result,
        inCheck: state.inCheck,
        thinking: state.thinking,
        locked: state.locked,
        selected: state.selected,
        selectedTargets: state.selectedMoves.map((m) => m.to),
        aiLevels: Object.keys(AI_LEVELS),
        history: state.history.map((entry) => ({
          side: entry.side,
          notation: entry.notation,
          from: entry.move.from,
          to: entry.move.to,
          captured: entry.captured ? { side: entry.captured.side, type: entry.captured.type } : null,
        })),
        pieces: state.board
          .map((piece, cell) => (piece ? { cell, side: piece.side, type: piece.type, id: piece.id } : null))
          .filter(Boolean),
      };
    },
    cellScreen(cell) {
      return stage ? stage.screenOfCell(cell) : null;
    },
    pieceScreen(id) {
      return stage ? stage.screenOfPiece(id) : null;
    },
    pickScreen(clientX, clientY) {
      return stage ? stage.pickCell(clientX, clientY) : null;
    },
    zoom(delta) {
      stage?.zoomBy(delta);
    },
    orbit(dx, dy) {
      stage?.orbitBy(dx, dy);
    },
    slowEffects(scale) {
      stage?.setDebugTimeScale(scale);
    },
    getStage() {
      return stage;
    },
    projectPoint(x, y, z) {
      return stage ? stage.projectPoint(x, y, z) : null;
    },
    selectCell(cell) {
      onCellClick(cell);
      return { selected: state.selected, targets: state.selectedMoves.map((m) => m.to) };
    },
    async move(from, to) {
      const move = state.legalMoves.find((m) => m.from === from && m.to === to);
      if (!move || state.locked || state.thinking || state.status !== 'playing') return false;
      await attemptMove(move, { ai: false });
      return true;
    },
    /** 仅用于自动化测试：加载一个自定义局面（双人模式） */
    loadPosition(pieces, turn = RED) {
      if (!stage) return false;
      cancelAI();
      state.active = true;
      state.mode = 'pvp';
      state.level = 'grandmaster';
      state.playerSide = RED;
      state.humanSides = [RED, BLACK];
      const board = new Array(90).fill(null);
      let autoId = 0;
      for (const p of pieces) {
        if (p.x < 0 || p.x > 8 || p.y < 0 || p.y > 9) continue;
        board[idx(p.x, p.y)] = { id: p.id ?? `qa-${autoId++}`, side: p.side, type: p.type };
      }
      state.board = board;
      state.turn = turn;
      state.history = [];
      state.result = null;
      state.status = 'playing';
      state.locked = false;
      state.thinking = false;
      state.selected = null;
      state.selectedMoves = [];
      state.lastMove = null;
      state.inCheck = findKing(board, turn) >= 0 && isInCheck(board, turn) ? turn : null;
      state.legalMoves = generateLegalMoves(board, turn);
      state.startedAt = performance.now();
      state.endedAt = null;
      state.aiToken += 1;
      closeAllModals();
      stage.resetEffects();
      stage.setPlayerSide(RED);
      stage.setViewMode('game');
      stage.syncBoard(board);
      stage.setLastMove(null);
      const checkCell = state.inCheck != null ? findKing(board, state.inCheck) : -1;
      stage.setCheck(checkCell >= 0 ? checkCell : null);
      stage.clearSelection();
      stage.setHover(null, null);
      document.body.classList.remove('mode-title');
      document.body.classList.add('mode-playing');
      lastBannerKey = null;
      lastMoveCount = 0;
      updateUI(true);
      return true;
    },
    forceStart(options = {}) {
      startGame({ ...titleSettings, ...options });
      return true;
    },
  };
}

function init() {
  if (!ui.scene) return;
  try {
    stage = new Stage(ui.scene);
  } catch (error) {
    showFatal(error);
    return;
  }

  applyMutedUI();
  bindEvents();
  exposeDebugApi();
  updateTitleUI();
  state.board = createInitialBoard();
  state.legalMoves = generateLegalMoves(state.board, RED);
  stage.setPlayerSide(RED);
  stage.syncBoard(state.board);
  stage.setViewMode('title');
  updateUI(true);

  window.setInterval(tickTimer, 250);
  window.setTimeout(() => ui.loadingScreen.classList.add('is-hidden'), 220);

  window.addEventListener('error', (event) => {
    if (event?.error) console.error('[全局错误]', event.error);
  });
  window.addEventListener('unhandledrejection', (event) => {
    console.error('[未处理的 Promise 异常]', event.reason);
  });
}

init();
