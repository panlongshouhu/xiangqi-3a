import * as THREE from 'three';

// ---------------------------------------------------------------------------
// 通用工具
// ---------------------------------------------------------------------------

function makeCanvas(w, h) {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  return [canvas, canvas.getContext('2d')];
}

function toTexture(canvas, { srgb = true, anisotropy = 8, repeat = null } = {}) {
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.anisotropy = anisotropy;
  if (repeat) {
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(repeat[0], repeat[1]);
  }
  tex.needsUpdate = true;
  return tex;
}

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function roundRect(ctx, x, y, w, h, r) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

function goldGradient(ctx, x0, y0, x1, y1) {
  const g = ctx.createLinearGradient(x0, y0, x1, y1);
  g.addColorStop(0, '#7a5522');
  g.addColorStop(0.28, '#f6e0a4');
  g.addColorStop(0.55, '#c89845');
  g.addColorStop(0.8, '#8a6329');
  g.addColorStop(1, '#e2bf78');
  return g;
}

// ---------------------------------------------------------------------------
// 棋盘：深色红木 + 金线刻格 + 楚河汉界
// ---------------------------------------------------------------------------

export function createBoardTexture(anisotropy = 8) {
  const W = 1800;
  const H = 1990;
  const [canvas, ctx] = makeCanvas(W, H);
  const rnd = mulberry32(19870321);

  // 木纹底色
  const base = ctx.createLinearGradient(0, 0, W, H);
  base.addColorStop(0, '#4f2a18');
  base.addColorStop(0.38, '#63351e');
  base.addColorStop(0.72, '#3f2012');
  base.addColorStop(1, '#27120a');
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, W, H);

  // 细密木纹
  for (let i = 0; i < 260; i += 1) {
    const x = rnd() * W;
    const amp = 4 + rnd() * 16;
    const phase = rnd() * Math.PI * 2;
    const light = rnd() > 0.55;
    ctx.beginPath();
    for (let y = -20; y <= H + 20; y += 34) {
      const dx = Math.sin(y * 0.004 + phase) * amp + Math.sin(y * 0.011 + phase * 2.3) * amp * 0.35;
      if (y === -20) ctx.moveTo(x + dx, y);
      else ctx.lineTo(x + dx, y);
    }
    ctx.strokeStyle = light
      ? `rgba(255, 188, 110, ${0.012 + rnd() * 0.035})`
      : `rgba(18, 6, 2, ${0.03 + rnd() * 0.07})`;
    ctx.lineWidth = 0.7 + rnd() * 3.2;
    ctx.stroke();
  }

  // 中心受光，四角压暗
  const light = ctx.createRadialGradient(W * 0.5, H * 0.43, W * 0.05, W * 0.5, H * 0.48, W * 0.75);
  light.addColorStop(0, 'rgba(255, 196, 120, 0.16)');
  light.addColorStop(0.55, 'rgba(255, 172, 96, 0.04)');
  light.addColorStop(1, 'rgba(5, 2, 1, 0.42)');
  ctx.fillStyle = light;
  ctx.fillRect(0, 0, W, H);

  // 木孔与磨损颗粒
  for (let i = 0; i < 6500; i += 1) {
    const x = rnd() * W;
    const y = rnd() * H;
    ctx.fillStyle = rnd() > 0.5 ? 'rgba(255,210,150,0.035)' : 'rgba(0,0,0,0.06)';
    ctx.fillRect(x, y, 1 + rnd() * 2, 1 + rnd() * 2);
  }

  // 棋盘格坐标
  const x0 = W * 0.077;
  const x1 = W - x0;
  const y0 = H * 0.0696;
  const y1 = H - y0;
  const dx = (x1 - x0) / 8;
  const dy = (y1 - y0) / 9;
  const riverTop = y0 + dy * 4;
  const riverBottom = y0 + dy * 5;
  const riverMid = (riverTop + riverBottom) / 2;

  // 楚河汉界：一条若隐若现的冷色水光
  const river = ctx.createLinearGradient(x0, riverTop, x0, riverBottom);
  river.addColorStop(0, 'rgba(60, 96, 110, 0.0)');
  river.addColorStop(0.5, 'rgba(84, 130, 140, 0.18)');
  river.addColorStop(1, 'rgba(60, 96, 110, 0.0)');
  ctx.fillStyle = river;
  ctx.fillRect(x0, riverTop, x1 - x0, riverBottom - riverTop);

  // 刻线：先压暗刻槽，再铺金线，形成凹刻感
  const lineGrad = ctx.createLinearGradient(0, y0, 0, y1);
  lineGrad.addColorStop(0, '#f8e4b8');
  lineGrad.addColorStop(0.45, '#d7ab6b');
  lineGrad.addColorStop(0.7, '#e9c98f');
  lineGrad.addColorStop(1, '#c79a58');

  const line = (x1_, y1_, x2_, y2_, width = 3.2, alpha = 0.92) => {
    ctx.save();
    ctx.lineCap = 'round';
    ctx.strokeStyle = 'rgba(10, 4, 1, 0.6)';
    ctx.lineWidth = width + 3;
    ctx.beginPath();
    ctx.moveTo(x1_ + 2, y1_ + 3);
    ctx.lineTo(x2_ + 2, y2_ + 3);
    ctx.stroke();

    ctx.globalAlpha = alpha;
    ctx.strokeStyle = lineGrad;
    ctx.lineWidth = width;
    ctx.shadowColor = 'rgba(255, 190, 100, 0.4)';
    ctx.shadowBlur = 7;
    ctx.beginPath();
    ctx.moveTo(x1_, y1_);
    ctx.lineTo(x2_, y2_);
    ctx.stroke();
    ctx.restore();
  };

  // 外框双线
  ctx.save();
  ctx.strokeStyle = goldGradient(ctx, 0, 0, W, H);
  ctx.globalAlpha = 0.5;
  ctx.lineWidth = 4;
  roundRect(ctx, 34, 34, W - 68, H - 68, 18);
  ctx.stroke();
  ctx.globalAlpha = 0.32;
  ctx.lineWidth = 2;
  roundRect(ctx, 54, 54, W - 108, H - 108, 12);
  ctx.stroke();
  ctx.restore();

  // 竖线（内线在河界处断开）
  for (let i = 0; i <= 8; i += 1) {
    const x = x0 + dx * i;
    if (i === 0 || i === 8) {
      line(x, y0, x, y1, 5.2, 0.97);
    } else {
      line(x, y0, x, riverTop, 3.2, 0.94);
      line(x, riverBottom, x, y1, 3.2, 0.94);
    }
  }
  // 横线
  for (let j = 0; j <= 9; j += 1) {
    const y = y0 + dy * j;
    line(x0, y, x1, y, j === 0 || j === 9 ? 5.2 : 3.2, j === 0 || j === 9 ? 0.97 : 0.94);
  }

  // 九宫斜线
  line(x0 + dx * 3, y0, x0 + dx * 5, y0 + dy * 2, 2.8, 0.9);
  line(x0 + dx * 5, y0, x0 + dx * 3, y0 + dy * 2, 2.8, 0.9);
  line(x0 + dx * 3, y1 - dy * 2, x0 + dx * 5, y1, 2.8, 0.9);
  line(x0 + dx * 5, y1 - dy * 2, x0 + dx * 3, y1, 2.8, 0.9);

  // 炮位、兵位的十字花标
  const markers = [
    [1, 2], [7, 2], [1, 7], [7, 7],
    [0, 3], [2, 3], [4, 3], [6, 3], [8, 3],
    [0, 6], [2, 6], [4, 6], [6, 6], [8, 6],
  ];
  for (const [mx, my] of markers) {
    const cx = x0 + dx * mx;
    const cy = y0 + dy * my;
    const arm = 22;
    const gap = 11;
    ctx.save();
    ctx.strokeStyle = 'rgba(237, 206, 148, 0.8)';
    ctx.lineWidth = 3;
    ctx.lineCap = 'square';
    for (const sx of [-1, 1]) {
      for (const sy of [-1, 1]) {
        if (mx === 0 && sx < 0) continue;
        if (mx === 8 && sx > 0) continue;
        ctx.beginPath();
        ctx.moveTo(cx + sx * gap, cy + sy * (gap + arm));
        ctx.lineTo(cx + sx * gap, cy + sy * gap);
        ctx.lineTo(cx + sx * (gap + arm), cy + sy * gap);
        ctx.stroke();
      }
    }
    ctx.restore();
  }

  // 河界大字
  ctx.save();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = '600 128px "STKaiti", "Kaiti SC", "KaiTi", "Songti SC", "Noto Serif CJK SC", serif';
  const textGrad = ctx.createLinearGradient(0, riverTop, 0, riverBottom);
  textGrad.addColorStop(0, 'rgba(255, 236, 198, 0.36)');
  textGrad.addColorStop(0.5, 'rgba(246, 216, 164, 0.86)');
  textGrad.addColorStop(1, 'rgba(178, 130, 72, 0.5)');
  ctx.fillStyle = textGrad;
  ctx.shadowColor = 'rgba(0, 0, 0, 0.75)';
  ctx.shadowBlur = 12;
  ctx.shadowOffsetY = 5;
  const riverFont = 126;
  const riverY = riverMid + 5;
  const leftCx = x0 + dx * 2;
  const rightCx = x0 + dx * 6;
  ctx.fillText('楚', leftCx - riverFont * 0.56, riverY);
  ctx.fillText('河', leftCx + riverFont * 0.56, riverY);
  ctx.fillText('汉', rightCx - riverFont * 0.56, riverY);
  ctx.fillText('界', rightCx + riverFont * 0.56, riverY);
  ctx.restore();

  // 四角云纹
  const corners = [[88, 88, 0], [W - 88, 88, 1], [88, H - 88, 2], [W - 88, H - 88, 3]];
  for (const [cx, cy, idx] of corners) {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate((idx * Math.PI) / 2);
    ctx.strokeStyle = 'rgba(224, 185, 116, 0.55)';
    ctx.lineWidth = 3;
    for (let k = 0; k < 3; k += 1) {
      ctx.beginPath();
      ctx.arc(0, 0, 12 + k * 10, Math.PI * 0.15, Math.PI * 1.35);
      ctx.stroke();
    }
    ctx.beginPath();
    ctx.moveTo(10, 22);
    ctx.quadraticCurveTo(38, 28, 34, 6);
    ctx.quadraticCurveTo(30, -8, 18, 4);
    ctx.stroke();
    ctx.restore();
  }

  // 最后再整体压一层极淡的暗角
  const vignette = ctx.createRadialGradient(W * 0.5, H * 0.5, W * 0.3, W * 0.5, H * 0.5, W * 0.82);
  vignette.addColorStop(0, 'rgba(0,0,0,0)');
  vignette.addColorStop(1, 'rgba(0,0,0,0.45)');
  ctx.fillStyle = vignette;
  ctx.fillRect(0, 0, W, H);

  return toTexture(canvas, { anisotropy });
}

// ---------------------------------------------------------------------------
// 棋子顶面：红方温润白玉 + 朱砂字，黑方玄铁墨玉 + 鎏金字
// ---------------------------------------------------------------------------

export function createPieceTexture(side, type, glyph, anisotropy = 8) {
  const S = 512;
  const [canvas, ctx] = makeCanvas(S, S);
  const rnd = mulberry32(side * 997 + type.charCodeAt(0) * 131 + 7);
  const cx = S / 2;
  const cy = S / 2;
  const isRed = side === 0;

  ctx.clearRect(0, 0, S, S);
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, 252, 0, Math.PI * 2);
  ctx.clip();

  // 底面宝石/玉石质感
  const base = ctx.createRadialGradient(190, 160, 16, cx, cy, 320);
  if (isRed) {
    base.addColorStop(0, '#fff1cf');
    base.addColorStop(0.3, '#ecd2a0');
    base.addColorStop(0.66, '#c09258');
    base.addColorStop(0.9, '#7f522d');
    base.addColorStop(1, '#4a2a15');
  } else {
    base.addColorStop(0, '#697782');
    base.addColorStop(0.26, '#3d4a52');
    base.addColorStop(0.62, '#202a30');
    base.addColorStop(0.88, '#0e1519');
    base.addColorStop(1, '#04080a');
  }
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, S, S);

  // 玉/石纹与细颗粒
  for (let i = 0; i < 2800; i += 1) {
    const x = rnd() * S;
    const y = rnd() * S;
    const light = rnd() > 0.5;
    ctx.fillStyle = isRed
      ? (light ? `rgba(255,245,215,${0.02 + rnd() * 0.07})` : `rgba(55,25,8,${0.02 + rnd() * 0.07})`)
      : (light ? `rgba(180,220,230,${0.02 + rnd() * 0.08})` : `rgba(0,0,0,${0.04 + rnd() * 0.12})`);
    const r = 0.5 + rnd() * 2.1;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }
  // 几道流动的纹理
  for (let i = 0; i < 9; i += 1) {
    ctx.beginPath();
    const sy = 80 + rnd() * 352;
    ctx.moveTo(20, sy);
    ctx.bezierCurveTo(160, sy - 40 - rnd() * 50, 340, sy + 30 + rnd() * 40, 500, sy - 10);
    ctx.strokeStyle = isRed ? 'rgba(255,240,205,0.1)' : 'rgba(160,205,215,0.08)';
    ctx.lineWidth = 1 + rnd() * 4;
    ctx.stroke();
  }

  // 中心内圈，让字更聚焦
  const inner = ctx.createRadialGradient(cx, cy - 20, 30, cx, cy, 214);
  inner.addColorStop(0, isRed ? 'rgba(255,247,222,0.2)' : 'rgba(120,160,170,0.12)');
  inner.addColorStop(0.7, 'rgba(0,0,0,0.03)');
  inner.addColorStop(1, 'rgba(0,0,0,0.22)');
  ctx.fillStyle = inner;
  ctx.beginPath();
  ctx.arc(cx, cy, 210, 0, Math.PI * 2);
  ctx.fill();

  // 顶部斜向高光
  const sheen = ctx.createLinearGradient(60, 40, 330, 330);
  sheen.addColorStop(0, 'rgba(255,255,255,0.24)');
  sheen.addColorStop(0.35, 'rgba(255,255,255,0.04)');
  sheen.addColorStop(0.6, 'rgba(255,255,255,0)');
  ctx.fillStyle = sheen;
  ctx.beginPath();
  ctx.ellipse(190, 150, 180, 100, -0.55, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // 鎏金外环
  ctx.save();
  ctx.lineWidth = 15;
  ctx.strokeStyle = goldGradient(ctx, 60, 60, 450, 450);
  ctx.beginPath();
  ctx.arc(cx, cy, 242, 0, Math.PI * 2);
  ctx.stroke();
  ctx.lineWidth = 3;
  ctx.strokeStyle = 'rgba(34, 18, 6, 0.75)';
  ctx.beginPath();
  ctx.arc(cx, cy, 231, 0, Math.PI * 2);
  ctx.stroke();
  ctx.strokeStyle = goldGradient(ctx, 80, 80, 430, 430);
  ctx.lineWidth = 3.2;
  ctx.beginPath();
  ctx.arc(cx, cy, 218, 0, Math.PI * 2);
  ctx.stroke();

  // 环上的高光弧
  ctx.strokeStyle = 'rgba(255, 248, 220, 0.7)';
  ctx.lineWidth = 3.5;
  ctx.beginPath();
  ctx.arc(cx, cy, 245, Math.PI * 1.08, Math.PI * 1.45);
  ctx.stroke();
  ctx.restore();

  // 字
  ctx.save();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = '900 306px "STKaiti", "Kaiti SC", "KaiTi", "Kaiti TC", "Songti SC", "Noto Serif CJK SC", serif';
  const glyphGrad = ctx.createLinearGradient(0, 90, 0, 430);
  if (isRed) {
    glyphGrad.addColorStop(0, '#dc4a32');
    glyphGrad.addColorStop(0.42, '#a51612');
    glyphGrad.addColorStop(0.8, '#710b08');
    glyphGrad.addColorStop(1, '#480503');
  } else {
    glyphGrad.addColorStop(0, '#fff7dc');
    glyphGrad.addColorStop(0.4, '#f2d492');
    glyphGrad.addColorStop(0.8, '#c3913f');
    glyphGrad.addColorStop(1, '#8a5d22');
  }

  // 字下压痕
  ctx.shadowColor = 'rgba(0, 0, 0, 0.62)';
  ctx.shadowBlur = 10;
  ctx.shadowOffsetX = 5;
  ctx.shadowOffsetY = 7;
  ctx.strokeStyle = isRed ? 'rgba(52, 8, 4, 0.9)' : 'rgba(20, 12, 4, 0.9)';
  ctx.lineWidth = 9;
  ctx.lineJoin = 'round';
  ctx.strokeText(glyph, cx, cy - 4);
  ctx.fillStyle = glyphGrad;
  ctx.fillText(glyph, cx, cy - 4);

  // 字面高光
  ctx.shadowColor = 'transparent';
  ctx.fillStyle = isRed ? 'rgba(255, 210, 170, 0.22)' : 'rgba(255, 255, 235, 0.3)';
  ctx.save();
  const tight = ctx.createLinearGradient(0, 120, 0, 300);
  tight.addColorStop(0, isRed ? 'rgba(255,220,180,0.4)' : 'rgba(255,255,235,0.45)');
  tight.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.globalCompositeOperation = 'source-atop';
  ctx.fillStyle = tight;
  ctx.fillText(glyph, cx, cy - 4);
  ctx.restore();
  ctx.restore();

  return toTexture(canvas, { anisotropy });
}

// ---------------------------------------------------------------------------
// 石质台座 / 地面 / 木框
// ---------------------------------------------------------------------------

export function createDaisTexture(anisotropy = 8) {
  const S = 1024;
  const [canvas, ctx] = makeCanvas(S, S);
  const rnd = mulberry32(424242);
  const c = S / 2;
  const R = S / 2;
  ctx.clearRect(0, 0, S, S);

  // 圆形铺石：一圈圈放射状石板
  ctx.save();
  ctx.beginPath();
  ctx.arc(c, c, R, 0, Math.PI * 2);
  ctx.clip();
  ctx.fillStyle = '#171512';
  ctx.fillRect(0, 0, S, S);
  const palette = ['#3c3833', '#46413a', '#4e4841', '#35312c', '#544d45', '#3f3a34', '#5a5249'];
  const rings = [0.13, 0.25, 0.37, 0.49, 0.6, 0.71, 0.81, 0.9, 0.975];
  let prev = 0;
  for (let r = 0; r < rings.length; r += 1) {
    const outer = rings[r] * R;
    const inner = prev * R;
    const spokes = 6 + r * 4;
    const offset = (r % 2) * (Math.PI / spokes) + rnd() * 0.2;
    for (let s = 0; s < spokes; s += 1) {
      const a0 = offset + (s / spokes) * Math.PI * 2;
      const a1 = offset + ((s + 1) / spokes) * Math.PI * 2;
      ctx.beginPath();
      ctx.arc(c, c, outer, a0, a1);
      ctx.arc(c, c, Math.max(inner, 0.001), a1, a0, true);
      ctx.closePath();
      const col = palette[Math.floor(rnd() * palette.length)];
      ctx.fillStyle = col;
      ctx.fill();
      // 石材内部渐变
      ctx.save();
      ctx.clip();
      const g = ctx.createRadialGradient(c, c, inner, c, c, outer);
      g.addColorStop(0, 'rgba(255,215,160,0.06)');
      g.addColorStop(0.6, 'rgba(0,0,0,0)');
      g.addColorStop(1, 'rgba(0,0,0,0.24)');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, S, S);
      // 青苔
      if (r > 4 && rnd() > 0.35) {
        const mx = c + Math.cos((a0 + a1) / 2) * ((inner + outer) / 2);
        const my = c + Math.sin((a0 + a1) / 2) * ((inner + outer) / 2);
        const moss = ctx.createRadialGradient(mx, my, 2, mx, my, 50 + rnd() * 60);
        moss.addColorStop(0, 'rgba(72, 92, 48, 0.24)');
        moss.addColorStop(1, 'rgba(72, 92, 48, 0)');
        ctx.fillStyle = moss;
        ctx.fillRect(0, 0, S, S);
      }
      ctx.restore();
    }
    prev = rings[r];
  }

  // 接缝
  ctx.strokeStyle = 'rgba(12, 10, 8, 0.72)';
  ctx.lineWidth = 5;
  prev = 0;
  for (let r = 0; r < rings.length; r += 1) {
    const outer = rings[r] * R;
    ctx.beginPath();
    ctx.arc(c, c, outer, 0, Math.PI * 2);
    ctx.stroke();
    void prev;
    prev = outer;
  }
  ctx.lineWidth = 4;
  for (let r = 0; r < rings.length; r += 1) {
    const outer = rings[r] * R;
    const inner = (r === 0 ? 0 : rings[r - 1] * R);
    const spokes = 6 + r * 4;
    const offset = (r % 2) * (Math.PI / spokes) + rnd() * 0.2;
    for (let s = 0; s < spokes; s += 1) {
      const a = offset + (s / spokes) * Math.PI * 2;
      ctx.beginPath();
      ctx.moveTo(c + Math.cos(a) * inner, c + Math.sin(a) * inner);
      ctx.lineTo(c + Math.cos(a) * outer, c + Math.sin(a) * outer);
      ctx.stroke();
    }
  }

  // 裂纹
  for (let i = 0; i < 16; i += 1) {
    let x = rnd() * S;
    let y = rnd() * S;
    ctx.beginPath();
    ctx.moveTo(x, y);
    for (let k = 0; k < 6; k += 1) {
      x += (rnd() - 0.5) * 70;
      y += (rnd() - 0.5) * 70;
      ctx.lineTo(x, y);
    }
    ctx.strokeStyle = 'rgba(8, 7, 6, 0.55)';
    ctx.lineWidth = 1 + rnd() * 1.6;
    ctx.stroke();
  }

  // 颗粒
  for (let i = 0; i < 3600; i += 1) {
    ctx.fillStyle = rnd() > 0.5 ? 'rgba(255,225,190,0.035)' : 'rgba(0,0,0,0.06)';
    ctx.fillRect(rnd() * S, rnd() * S, 1 + rnd() * 2, 1 + rnd() * 2);
  }

  // 边缘暗角
  const vignette = ctx.createRadialGradient(c, c, R * 0.55, c, c, R);
  vignette.addColorStop(0, 'rgba(0,0,0,0)');
  vignette.addColorStop(1, 'rgba(0,0,0,0.65)');
  ctx.fillStyle = vignette;
  ctx.fillRect(0, 0, S, S);
  ctx.restore();

  // 外缘一圈暖色光
  const rim = ctx.createRadialGradient(c, c, R * 0.93, c, c, R);
  rim.addColorStop(0, 'rgba(255,180,90,0)');
  rim.addColorStop(0.78, 'rgba(255,180,90,0.18)');
  rim.addColorStop(1, 'rgba(255,170,70,0.44)');
  ctx.save();
  ctx.beginPath();
  ctx.arc(c, c, R, 0, Math.PI * 2);
  ctx.clip();
  ctx.fillStyle = rim;
  ctx.fillRect(0, 0, S, S);
  ctx.restore();

  return toTexture(canvas, { anisotropy });
}

export function createGroundTexture(anisotropy = 8) {
  const S = 1024;
  const [canvas, ctx] = makeCanvas(S, S);
  const rnd = mulberry32(7711);
  ctx.fillStyle = '#1a1511';
  ctx.fillRect(0, 0, S, S);
  // 土块与焦痕
  for (let i = 0; i < 240; i += 1) {
    const x = rnd() * S;
    const y = rnd() * S;
    const r = 20 + rnd() * 120;
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    const light = rnd() > 0.5;
    g.addColorStop(0, light ? 'rgba(80,64,48,0.22)' : 'rgba(5,4,3,0.3)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.fillRect(x - r, y - r, r * 2, r * 2);
  }
  // 枯草与碎石
  for (let i = 0; i < 1400; i += 1) {
    const x = rnd() * S;
    const y = rnd() * S;
    ctx.strokeStyle = rnd() > 0.6 ? 'rgba(96,88,58,0.28)' : 'rgba(0,0,0,0.22)';
    ctx.lineWidth = 0.6 + rnd() * 1.2;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + (rnd() - 0.5) * 14, y - 4 - rnd() * 12);
    ctx.stroke();
  }
  for (let i = 0; i < 260; i += 1) {
    const x = rnd() * S;
    const y = rnd() * S;
    const r = 1 + rnd() * 4;
    ctx.fillStyle = rnd() > 0.5 ? 'rgba(85,77,66,0.55)' : 'rgba(20,18,15,0.6)';
    ctx.beginPath();
    ctx.ellipse(x, y, r, r * (0.5 + rnd() * 0.5), rnd() * 3, 0, Math.PI * 2);
    ctx.fill();
  }
  // 裂缝
  for (let i = 0; i < 12; i += 1) {
    let x = rnd() * S;
    let y = rnd() * S;
    ctx.beginPath();
    ctx.moveTo(x, y);
    for (let k = 0; k < 8; k += 1) {
      x += (rnd() - 0.5) * 110;
      y += (rnd() - 0.5) * 110;
      ctx.lineTo(x, y);
    }
    ctx.strokeStyle = 'rgba(4,3,2,0.65)';
    ctx.lineWidth = 1 + rnd() * 2;
    ctx.stroke();
  }
  return toTexture(canvas, { anisotropy, repeat: [5, 5] });
}

export function createWoodTexture(anisotropy = 8) {
  const S = 1024;
  const [canvas, ctx] = makeCanvas(S, S);
  const rnd = mulberry32(90817);
  const g = ctx.createLinearGradient(0, 0, 0, S);
  g.addColorStop(0, '#2c160d');
  g.addColorStop(0.5, '#4c2817');
  g.addColorStop(1, '#2a130a');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, S, S);
  for (let i = 0; i < 220; i += 1) {
    const y = rnd() * S;
    ctx.beginPath();
    for (let x = 0; x <= S; x += 28) {
      const dy = Math.sin(x * 0.009 + i) * 8 + Math.sin(x * 0.023 + i * 0.7) * 3;
      if (x === 0) ctx.moveTo(x, y + dy);
      else ctx.lineTo(x, y + dy);
    }
    ctx.strokeStyle = rnd() > 0.5 ? `rgba(255,180,110,${0.02 + rnd() * 0.04})` : `rgba(8,3,1,${0.04 + rnd() * 0.08})`;
    ctx.lineWidth = 0.7 + rnd() * 2.4;
    ctx.stroke();
  }
  for (let i = 0; i < 1500; i += 1) {
    ctx.fillStyle = rnd() > 0.5 ? 'rgba(255,205,150,0.025)' : 'rgba(0,0,0,0.05)';
    ctx.fillRect(rnd() * S, rnd() * S, 1 + rnd(), 1 + rnd());
  }
  return toTexture(canvas, { anisotropy, repeat: [2, 2] });
}

// ---------------------------------------------------------------------------
// 光晕、烟雾、月亮、远山
// ---------------------------------------------------------------------------

export function createGlowTexture() {
  const S = 128;
  const [canvas, ctx] = makeCanvas(S, S);
  const g = ctx.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.18, 'rgba(255,255,255,0.85)');
  g.addColorStop(0.45, 'rgba(255,255,255,0.28)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, S, S);
  return toTexture(canvas, { srgb: false });
}

export function createSmokeTexture() {
  const S = 256;
  const [canvas, ctx] = makeCanvas(S, S);
  const rnd = mulberry32(5511);
  for (let i = 0; i < 26; i += 1) {
    const x = 60 + rnd() * 136;
    const y = 60 + rnd() * 136;
    const r = 24 + rnd() * 62;
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, `rgba(235,235,245,${0.07 + rnd() * 0.09})`);
    g.addColorStop(1, 'rgba(235,235,245,0)');
    ctx.fillStyle = g;
    ctx.fillRect(x - r, y - r, r * 2, r * 2);
  }
  return toTexture(canvas, { srgb: false });
}

export function createMoonTexture(anisotropy = 4) {
  const S = 512;
  const [canvas, ctx] = makeCanvas(S, S);
  const c = S / 2;
  const R = 230;
  const rnd = mulberry32(31337);
  const glow = ctx.createRadialGradient(c, c, R * 0.55, c, c, S / 2);
  glow.addColorStop(0, 'rgba(255,140,70,0.18)');
  glow.addColorStop(0.7, 'rgba(255,110,50,0.05)');
  glow.addColorStop(1, 'rgba(255,100,40,0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, S, S);

  const body = ctx.createRadialGradient(c - R * 0.28, c - R * 0.32, R * 0.08, c, c, R);
  body.addColorStop(0, '#ffe2ad');
  body.addColorStop(0.28, '#ffbe77');
  body.addColorStop(0.62, '#f08f4d');
  body.addColorStop(0.88, '#c7562c');
  body.addColorStop(1, '#8a2c16');
  ctx.save();
  ctx.beginPath();
  ctx.arc(c, c, R, 0, Math.PI * 2);
  ctx.clip();
  ctx.fillStyle = body;
  ctx.fillRect(0, 0, S, S);
  // 月海与环形山
  for (let i = 0; i < 22; i += 1) {
    const a = rnd() * Math.PI * 2;
    const d = rnd() * R * 0.82;
    const x = c + Math.cos(a) * d;
    const y = c + Math.sin(a) * d;
    const r = 8 + rnd() * 44;
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, `rgba(92, 36, 20, ${0.10 + rnd() * 0.18})`);
    g.addColorStop(0.7, `rgba(92, 36, 20, ${0.04 + rnd() * 0.06})`);
    g.addColorStop(1, 'rgba(92, 36, 20, 0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }
  // 亮边
  ctx.strokeStyle = 'rgba(255, 236, 190, 0.32)';
  ctx.lineWidth = 6;
  ctx.beginPath();
  ctx.arc(c, c, R - 3, Math.PI * 1.05, Math.PI * 1.65);
  ctx.stroke();
  // 月缘轻微遮罩
  const shade = ctx.createRadialGradient(c, c, R * 0.7, c, c, R);
  shade.addColorStop(0, 'rgba(0,0,0,0)');
  shade.addColorStop(1, 'rgba(40,6,2,0.3)');
  ctx.fillStyle = shade;
  ctx.fillRect(0, 0, S, S);
  ctx.restore();
  return toTexture(canvas, { anisotropy });
}

function ridgeNoise(seed) {
  const rnd = mulberry32(seed);
  const table = Array.from({ length: 256 }, () => rnd());
  return (x) => {
    const i = Math.floor(x);
    const f = x - i;
    const a = table[((i % 256) + 256) % 256];
    const b = table[(((i + 1) % 256) + 256) % 256];
    const u = f * f * (3 - 2 * f);
    return a + (b - a) * u;
  };
}

export function createMountainTexture(variant = 'far') {
  const W = 2048;
  const H = 512;
  const [canvas, ctx] = makeCanvas(W, H);
  const isFar = variant === 'far';

  const drawRidge = (seed, base, amp, topColor, bottomColor, alpha) => {
    const n1 = ridgeNoise(seed);
    const n2 = ridgeNoise(seed + 17);
    const n3 = ridgeNoise(seed + 43);
    const yAt = (x) => {
      const t = x / W;
      const n = n1(t * 7 + 1.7) * 0.5 + n2(t * 19 + 4.2) * 0.28 + n3(t * 53 + 9.1) * 0.12;
      const peak = Math.pow(1 - Math.abs(n * 2 - 1), 1.4);
      return base - peak * amp;
    };
    const grad = ctx.createLinearGradient(0, base - amp, 0, base + amp * 0.7);
    grad.addColorStop(0, topColor);
    grad.addColorStop(1, bottomColor);
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.beginPath();
    ctx.moveTo(-10, H);
    for (let x = -10; x <= W + 10; x += 4) ctx.lineTo(x, yAt(x));
    ctx.lineTo(W + 10, H);
    ctx.closePath();
    ctx.fillStyle = grad;
    ctx.fill();
    ctx.restore();
    return yAt;
  };

  if (isFar) {
    drawRidge(11, 330, 190, 'rgba(46, 47, 71, 0.92)', 'rgba(18, 19, 33, 0.0)', 0.9);
    drawRidge(29, 390, 150, 'rgba(28, 29, 48, 0.96)', 'rgba(10, 10, 20, 0.0)', 0.95);
  } else {
    const yAt = drawRidge(53, 420, 190, 'rgba(14, 16, 26, 0.98)', 'rgba(4, 5, 9, 0.0)', 1);
    // 山脊上的城墙与烽燧剪影
    ctx.save();
    ctx.globalAlpha = 0.96;
    ctx.fillStyle = '#06080d';
    const wallTop = (x) => yAt(x) + 26;
    const startX = 260;
    const endX = 1820;
    ctx.beginPath();
    ctx.moveTo(startX, H);
    for (let x = startX; x <= endX; x += 6) ctx.lineTo(x, wallTop(x));
    for (let x = endX; x >= startX; x -= 12) {
      // 垛口
      ctx.lineTo(x, wallTop(x) - 14);
      ctx.lineTo(x - 6, wallTop(x) - 14);
      ctx.lineTo(x - 6, wallTop(x));
    }
    ctx.lineTo(startX, H);
    ctx.closePath();
    ctx.fill();

    // 烽燧（敌楼）
    const towers = [510, 1010, 1520];
    for (const tx of towers) {
      const ty = wallTop(tx);
      const w = 74;
      const h = 76;
      ctx.fillRect(tx - w / 2, ty - h, w, h + 34);
      // 屋顶
      ctx.beginPath();
      ctx.moveTo(tx - w / 2 - 18, ty - h);
      ctx.lineTo(tx, ty - h - 34);
      ctx.lineTo(tx + w / 2 + 18, ty - h);
      ctx.closePath();
      ctx.fill();
      // 垛口
      for (let i = 0; i < 5; i += 1) {
        ctx.fillRect(tx - w / 2 + 5 + i * 14, ty - h - 12, 8, 14);
      }
      // 烽火微光
      const fire = ctx.createRadialGradient(tx, Math.min(H - 20, ty - h - 40), 0, tx, Math.min(H - 20, ty - h - 40), 46);
      fire.addColorStop(0, 'rgba(255, 142, 60, 0.9)');
      fire.addColorStop(0.3, 'rgba(255, 110, 40, 0.4)');
      fire.addColorStop(1, 'rgba(255, 90, 20, 0)');
      ctx.fillStyle = fire;
      ctx.fillRect(tx - 50, ty - h - 90, 100, 100);
      ctx.fillStyle = '#06080d';
    }
    ctx.restore();

    // 最前一层暗山
    drawRidge(77, 470, 110, 'rgba(8, 10, 17, 0.99)', 'rgba(2, 3, 6, 0.0)', 1);
  }

  // 底部融入雾气的透明渐变
  ctx.save();
  ctx.globalCompositeOperation = 'destination-out';
  const fade = ctx.createLinearGradient(0, H * 0.66, 0, H);
  fade.addColorStop(0, 'rgba(0,0,0,0)');
  fade.addColorStop(1, 'rgba(0,0,0,0.98)');
  ctx.fillStyle = fade;
  ctx.fillRect(0, 0, W, H);
  ctx.restore();

  const tex = toTexture(canvas, { srgb: true, anisotropy: 4 });
  tex.wrapS = THREE.RepeatWrapping;
  return tex;
}

// ---------------------------------------------------------------------------
// 战旗
// ---------------------------------------------------------------------------

export function createBannerTexture(char, side, anisotropy = 8) {
  const W = 512;
  const H = 1170;
  const [canvas, ctx] = makeCanvas(W, H);
  const isRed = side === 'red';
  const rnd = mulberry32(isRed ? 1101 : 2202);

  const cloth = ctx.createLinearGradient(0, 0, 0, H);
  if (isRed) {
    cloth.addColorStop(0, '#64120f');
    cloth.addColorStop(0.4, '#7e1a14');
    cloth.addColorStop(0.75, '#4b0d0b');
    cloth.addColorStop(1, '#2e0706');
  } else {
    cloth.addColorStop(0, '#102130');
    cloth.addColorStop(0.4, '#162f42');
    cloth.addColorStop(0.75, '#0a1824');
    cloth.addColorStop(1, '#050c13');
  }
  ctx.fillStyle = cloth;
  ctx.fillRect(0, 0, W, H);

  // 布纹
  for (let i = 0; i < 3000; i += 1) {
    ctx.fillStyle = rnd() > 0.5 ? 'rgba(255,225,180,0.025)' : 'rgba(0,0,0,0.06)';
    ctx.fillRect(rnd() * W, rnd() * H, 1 + rnd() * 3, 1 + rnd() * 2);
  }
  for (let x = 0; x < W; x += 7) {
    ctx.strokeStyle = 'rgba(0,0,0,0.055)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x + (rnd() - 0.5) * 8, H);
    ctx.stroke();
  }
  // 污渍与破损暗角
  for (let i = 0; i < 9; i += 1) {
    const x = rnd() * W;
    const y = rnd() * H;
    const r = 40 + rnd() * 110;
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, 'rgba(0,0,0,0.22)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.fillRect(x - r, y - r, r * 2, r * 2);
  }

  // 金边
  const gold = goldGradient(ctx, 0, 0, W, H);
  ctx.strokeStyle = gold;
  ctx.lineWidth = 12;
  ctx.strokeRect(22, 22, W - 44, H - 44);
  ctx.lineWidth = 4;
  ctx.strokeStyle = 'rgba(238, 205, 140, 0.65)';
  ctx.strokeRect(46, 46, W - 92, H - 92);

  // 上下云纹
  for (const cy of [120, H - 120]) {
    ctx.save();
    ctx.translate(W / 2, cy);
    ctx.strokeStyle = 'rgba(232, 194, 122, 0.75)';
    ctx.lineWidth = 5;
    for (const dir of [-1, 1]) {
      for (let k = 0; k < 3; k += 1) {
        ctx.beginPath();
        ctx.arc(dir * (34 + k * 26), 0, 22 + k * 4, Math.PI * 0.2, Math.PI * 1.3, dir < 0);
        ctx.stroke();
      }
    }
    ctx.restore();
  }

  // 中央大字
  ctx.save();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = '900 400px "STKaiti", "Kaiti SC", "KaiTi", "Kaiti TC", "Songti SC", "Noto Serif CJK SC", serif';
  ctx.shadowColor = 'rgba(0,0,0,0.75)';
  ctx.shadowBlur = 26;
  ctx.shadowOffsetY = 12;
  const glyph = ctx.createLinearGradient(0, 300, 0, 850);
  glyph.addColorStop(0, '#fff0c4');
  glyph.addColorStop(0.35, '#edc477');
  glyph.addColorStop(0.75, '#c7933e');
  glyph.addColorStop(1, '#8e601f');
  ctx.fillStyle = glyph;
  ctx.fillText(char, W / 2, H * 0.5);
  ctx.restore();

  // 底部流苏
  ctx.fillStyle = isRed ? '#4e0e0b' : '#0a1a27';
  for (let i = 0; i < 14; i += 1) {
    const x = 22 + (i / 14) * (W - 44);
    ctx.beginPath();
    ctx.moveTo(x, H - 24);
    ctx.lineTo(x + (W - 44) / 14, H - 24);
    ctx.lineTo(x + (W - 44) / 14 - 8 + (i % 2) * 3, H + 4);
    ctx.lineTo(x - 4 + (i % 2) * 2, H + 2);
    ctx.closePath();
    ctx.fill();
  }

  return toTexture(canvas, { anisotropy });
}

export function createFireSpriteTexture() {
  const S = 64;
  const [canvas, ctx] = makeCanvas(S, S);
  const g = ctx.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.3, 'rgba(255,240,200,0.9)');
  g.addColorStop(1, 'rgba(255,200,120,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, S, S);
  return toTexture(canvas, { srgb: false });
}

/** 战鼓鼓面：旧皮革 + 朱漆金环 + “战”字 */
export function createDrumFaceTexture(anisotropy = 8) {
  const S = 512;
  const [canvas, ctx] = makeCanvas(S, S);
  const rnd = mulberry32(66123);
  const c = S / 2;
  const R = S / 2 - 8;
  ctx.clearRect(0, 0, S, S);
  ctx.save();
  ctx.beginPath();
  ctx.arc(c, c, R, 0, Math.PI * 2);
  ctx.clip();

  const leather = ctx.createRadialGradient(c - 70, c - 80, 20, c, c, R);
  leather.addColorStop(0, '#f0d9ae');
  leather.addColorStop(0.4, '#d9b47d');
  leather.addColorStop(0.78, '#a77445');
  leather.addColorStop(1, '#5b371d');
  ctx.fillStyle = leather;
  ctx.fillRect(0, 0, S, S);

  for (let i = 0; i < 2600; i += 1) {
    ctx.fillStyle = rnd() > 0.5 ? 'rgba(255,240,205,0.05)' : 'rgba(50,25,8,0.06)';
    ctx.fillRect(rnd() * S, rnd() * S, 1 + rnd() * 2, 1 + rnd() * 2);
  }
  for (let i = 0; i < 14; i += 1) {
    const a = rnd() * Math.PI * 2;
    ctx.beginPath();
    ctx.moveTo(c + Math.cos(a) * R * 0.2, c + Math.sin(a) * R * 0.2);
    ctx.quadraticCurveTo(
      c + Math.cos(a + 0.2) * R * 0.6, c + Math.sin(a + 0.2) * R * 0.6,
      c + Math.cos(a) * R, c + Math.sin(a) * R,
    );
    ctx.strokeStyle = 'rgba(70,36,14,0.12)';
    ctx.lineWidth = 2 + rnd() * 5;
    ctx.stroke();
  }
  ctx.restore();

  // 外缘金环
  ctx.lineWidth = 16;
  ctx.strokeStyle = goldGradient(ctx, 0, 0, S, S);
  ctx.beginPath();
  ctx.arc(c, c, R - 8, 0, Math.PI * 2);
  ctx.stroke();
  ctx.lineWidth = 3;
  ctx.strokeStyle = 'rgba(40,20,6,0.7)';
  ctx.beginPath();
  ctx.arc(c, c, R - 22, 0, Math.PI * 2);
  ctx.stroke();

  // 朱漆内圈
  ctx.lineWidth = 12;
  ctx.strokeStyle = 'rgba(126, 22, 14, 0.92)';
  ctx.beginPath();
  ctx.arc(c, c, R * 0.56, 0, Math.PI * 2);
  ctx.stroke();
  ctx.lineWidth = 2.5;
  ctx.strokeStyle = 'rgba(243, 210, 145, 0.75)';
  ctx.beginPath();
  ctx.arc(c, c, R * 0.62, 0, Math.PI * 2);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(c, c, R * 0.5, 0, Math.PI * 2);
  ctx.stroke();

  // 鼓钉
  for (let i = 0; i < 24; i += 1) {
    const a = (i / 24) * Math.PI * 2;
    const x = c + Math.cos(a) * (R - 44);
    const y = c + Math.sin(a) * (R - 44);
    const g = ctx.createRadialGradient(x - 3, y - 3, 1, x, y, 11);
    g.addColorStop(0, '#fff0c0');
    g.addColorStop(0.45, '#c79644');
    g.addColorStop(1, '#5e3a12');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(x, y, 9, 0, Math.PI * 2);
    ctx.fill();
  }

  // 中央“战”字
  ctx.save();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = '900 230px "STKaiti", "Kaiti SC", "KaiTi", "Songti SC", serif';
  ctx.shadowColor = 'rgba(0,0,0,0.5)';
  ctx.shadowBlur = 10;
  ctx.shadowOffsetY = 6;
  ctx.lineWidth = 8;
  ctx.strokeStyle = 'rgba(48, 8, 4, 0.85)';
  ctx.strokeText('战', c, c - 4);
  const red = ctx.createLinearGradient(0, 150, 0, 380);
  red.addColorStop(0, '#c93422');
  red.addColorStop(0.55, '#8f1711');
  red.addColorStop(1, '#5a0906');
  ctx.fillStyle = red;
  ctx.fillText('战', c, c - 4);
  ctx.restore();

  return toTexture(canvas, { anisotropy });
}

/** 棋盘上的焦痕（吃子后留下的战场痕迹） */
export function createScorchTexture() {
  const S = 256;
  const [canvas, ctx] = makeCanvas(S, S);
  const c = S / 2;
  const rnd = mulberry32(9182);
  const g = ctx.createRadialGradient(c, c, 4, c, c, c);
  g.addColorStop(0, 'rgba(8, 4, 2, 0.9)');
  g.addColorStop(0.35, 'rgba(18, 8, 4, 0.72)');
  g.addColorStop(0.7, 'rgba(34, 14, 6, 0.32)');
  g.addColorStop(1, 'rgba(40, 16, 6, 0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, S, S);
  // 放射状裂纹
  for (let i = 0; i < 12; i += 1) {
    const a = (i / 12) * Math.PI * 2 + rnd() * 0.3;
    ctx.beginPath();
    ctx.moveTo(c + Math.cos(a) * 8, c + Math.sin(a) * 8);
    ctx.lineTo(c + Math.cos(a + 0.1) * (50 + rnd() * 30), c + Math.sin(a + 0.1) * (50 + rnd() * 30));
    ctx.lineTo(c + Math.cos(a - 0.05) * (85 + rnd() * 28), c + Math.sin(a - 0.05) * (85 + rnd() * 28));
    ctx.strokeStyle = 'rgba(6, 3, 1, 0.7)';
    ctx.lineWidth = 1.5 + rnd() * 2;
    ctx.stroke();
  }
  // 余烬亮点
  for (let i = 0; i < 22; i += 1) {
    const a = rnd() * Math.PI * 2;
    const d = 25 + rnd() * 78;
    const x = c + Math.cos(a) * d;
    const y = c + Math.sin(a) * d;
    ctx.fillStyle = `rgba(255, ${90 + Math.floor(rnd() * 70)}, 30, ${0.35 + rnd() * 0.45})`;
    ctx.beginPath();
    ctx.arc(x, y, 1 + rnd() * 2.4, 0, Math.PI * 2);
    ctx.fill();
  }
  return toTexture(canvas, { srgb: true, anisotropy: 4 });
}
