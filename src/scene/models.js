// 立体棋子模型库：车、马、炮、帅、仕、相、兵全部为程序化 3D 造型，
// 并带有可动画的骨架（马腿、车轮、炮管、象鼻、兵器等）。

import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

export const BASE_HEIGHT = 0.14;

const TAU = Math.PI * 2;
const clamp01 = (v) => Math.min(1, Math.max(0, v));
const smoothstep = (a, b, x) => {
  const t = clamp01((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};
const lerp = (a, b, t) => a + (b - a) * t;

// ---------------------------------------------------------------------------
// 几何工具
// ---------------------------------------------------------------------------

const sph = (r, w = 16, h = 12) => new THREE.SphereGeometry(r, w, h);
const cyl = (rt, rb, h, seg = 12, open = false, hSeg = 1) =>
  new THREE.CylinderGeometry(rt, rb, h, seg, hSeg, open);
const cone = (r, h, seg = 10) => new THREE.ConeGeometry(r, h, seg);
const torus = (r, tube, seg = 8, ts = 32, arc = TAU) =>
  new THREE.TorusGeometry(r, tube, seg, ts, arc);
const rbox = (w, h, d, r = 0.02, s = 2) => new RoundedBoxGeometry(w, h, d, s, Math.min(r, w / 2, h / 2, d / 2));
const capsule = (r, len, cap = 5, seg = 10) => new THREE.CapsuleGeometry(r, len, cap, seg);

function xform(geo, pos, rot, scale) {
  const g = geo.index ? geo.toNonIndexed() : geo.clone();
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(...(rot || [0, 0, 0])));
  m.compose(
    new THREE.Vector3(...(pos || [0, 0, 0])),
    q,
    new THREE.Vector3(...(scale || [1, 1, 1])),
  );
  g.applyMatrix4(m);
  return g;
}

function bake(parts) {
  const geos = parts.map((p) => xform(p.geo, p.pos, p.rot, p.scale));
  const merged = mergeGeometries(geos, false);
  geos.forEach((g) => g.dispose());
  return merged;
}

function tube(points, radius, tubularSegments = 12, radialSegments = 6) {
  const curve = new THREE.CatmullRomCurve3(points.map((p) => new THREE.Vector3(...p)));
  return new THREE.TubeGeometry(curve, tubularSegments, radius, radialSegments, false);
}

function pennantGeometry() {
  const shape = new THREE.Shape();
  shape.moveTo(0, 0);
  shape.lineTo(0.22, -0.025);
  shape.quadraticCurveTo(0.16, -0.09, 0.055, -0.145);
  shape.lineTo(0, -0.115);
  shape.quadraticCurveTo(0.035, -0.06, 0, 0);
  return new THREE.ShapeGeometry(shape, 8);
}

// ---------------------------------------------------------------------------
// 材质
// ---------------------------------------------------------------------------

function sideMaterials(side, shared) {
  const isRed = side === 0;
  const common = { side: THREE.DoubleSide };
  return {
    body: new THREE.MeshPhysicalMaterial({
      color: isRed ? 0xe1caa0 : 0x3a4a54,
      roughness: isRed ? 0.36 : 0.3,
      metalness: isRed ? 0.05 : 0.26,
      clearcoat: isRed ? 0.55 : 0.8,
      clearcoatRoughness: 0.24,
      envMapIntensity: isRed ? 0.7 : 0.95,
    }),
    secondary: new THREE.MeshStandardMaterial({
      color: isRed ? 0xb9925d : 0x22313a,
      roughness: 0.46,
      metalness: 0.2,
      envMapIntensity: 0.55,
    }),
    accent: new THREE.MeshPhysicalMaterial({
      ...common,
      color: isRed ? 0x8c1a12 : 0x1d5267,
      roughness: 0.4,
      metalness: 0.12,
      clearcoat: 0.45,
      clearcoatRoughness: 0.3,
      envMapIntensity: 0.55,
    }),
    dark: new THREE.MeshStandardMaterial({
      color: isRed ? 0x2b1a11 : 0x0c1216,
      roughness: 0.56,
      metalness: 0.12,
      envMapIntensity: 0.4,
    }),
    base: new THREE.MeshPhysicalMaterial({
      color: isRed ? 0x442113 : 0x10171c,
      roughness: 0.3,
      metalness: isRed ? 0.08 : 0.42,
      clearcoat: 0.85,
      clearcoatRoughness: 0.2,
      envMapIntensity: isRed ? 0.7 : 0.95,
    }),
    wheel: new THREE.MeshStandardMaterial({
      color: isRed ? 0x8b6338 : 0x4b5b64,
      roughness: 0.4,
      metalness: 0.72,
      envMapIntensity: 1.0,
    }),
    barrel: new THREE.MeshStandardMaterial({
      color: isRed ? 0x8c5a2e : 0x2e3d45,
      roughness: 0.27,
      metalness: 0.95,
      envMapIntensity: 1.15,
    }),
    gold: shared.goldMaterial,
    bronze: shared.bronzeMaterial,
    blade: shared.bladeMaterial,
  };
}

// ---------------------------------------------------------------------------
// 模型套件：共享几何体与材质
// ---------------------------------------------------------------------------

export function createModelKit({ badgeMaterials, goldMaterial, bronzeMaterial }) {
  const kit = {
    badgeMaterials,
    gold: goldMaterial,
    bronze: bronzeMaterial,
    geo: {},
    mats: {},
  };
  const bladeMaterial = new THREE.MeshStandardMaterial({
    color: 0xf0e4c7,
    metalness: 0.95,
    roughness: 0.18,
    emissive: 0x2a1b08,
    emissiveIntensity: 0.3,
    envMapIntensity: 1.2,
  });
  kit.mats[0] = sideMaterials(0, { goldMaterial, bronzeMaterial, bladeMaterial });
  kit.mats[1] = sideMaterials(1, { goldMaterial, bronzeMaterial, bladeMaterial });

  // ---- 底座 ----
  const baseProfile = [
    [0, 0], [0.36, 0], [0.422, 0.012], [0.44, 0.045], [0.44, 0.105],
    [0.425, 0.132], [0.39, BASE_HEIGHT], [0, BASE_HEIGHT],
  ].map(([r, y]) => new THREE.Vector2(r, y));
  kit.geo.base = new THREE.LatheGeometry(baseProfile, 56);
  kit.geo.baseRing = new THREE.TorusGeometry(0.385, 0.011, 8, 64);
  kit.geo.badgeBack = new THREE.CylinderGeometry(0.205, 0.205, 0.028, 36);
  kit.geo.badgePlane = new THREE.CircleGeometry(0.19, 48);

  // ---- 战车/火炮车轮（平面为 YZ，轮轴为 X） ----
  {
    const parts = [
      { geo: torus(0.15, 0.022, 8, 36), rot: [0, Math.PI / 2, 0] },
      { geo: cyl(0.038, 0.038, 0.06, 12), rot: [0, 0, Math.PI / 2] },
      { geo: sph(0.042, 12, 8) },
    ];
    for (let i = 0; i < 3; i += 1) {
      parts.push({ geo: new THREE.BoxGeometry(0.022, 0.275, 0.018), rot: [i * (Math.PI / 3), 0, 0] });
    }
    for (let i = 0; i < 6; i += 1) {
      const a = (i / 6) * TAU;
      parts.push({
        geo: sph(0.016, 8, 6),
        pos: [0, Math.sin(a) * 0.15, Math.cos(a) * 0.15],
      });
    }
    kit.geo.wheel = bake(parts);
  }

  // ---- 旗帜 ----
  kit.geo.flag = pennantGeometry();

  // ---- 马 ----
  {
    const body = [
      { geo: sph(0.17, 20, 16), pos: [0, 0.42, -0.02], scale: [1, 0.98, 1.55] },
      { geo: sph(0.13, 16, 12), pos: [0, 0.435, 0.14], scale: [1, 1, 0.92] },
      { geo: cyl(0.09, 0.16, 0.33, 12), pos: [0, 0.6, 0.185], rot: [0.62, 0, 0] },
      { geo: sph(0.115, 18, 14), pos: [0, 0.745, 0.3], scale: [0.78, 0.92, 1.15] },
      { geo: sph(0.07, 12, 10), pos: [0, 0.72, 0.36], scale: [1, 0.8, 0.7] },
      { geo: capsule(0.05, 0.12, 5, 10), pos: [0, 0.712, 0.415], rot: [Math.PI / 2, 0, 0] },
      { geo: cone(0.03, 0.09, 8), pos: [-0.062, 0.855, 0.245], rot: [-0.12, 0, -0.25] },
      { geo: cone(0.03, 0.09, 8), pos: [0.062, 0.855, 0.245], rot: [-0.12, 0, 0.25] },
    ];
    const accent = [];
    for (let i = 0; i < 5; i += 1) {
      accent.push({
        geo: cone(0.038, 0.135, 6),
        pos: [0, 0.515 + i * 0.068, 0.02 + i * 0.044],
        rot: [-1.18, 0, 0],
      });
    }
    accent.push({ geo: sph(0.15, 14, 10), pos: [0, 0.585, -0.06], scale: [1, 0.16, 1.06] });
    accent.push({
      geo: tube([
        [0, 0.48, -0.25], [0, 0.4, -0.38], [0, 0.27, -0.45], [0, 0.15, -0.36],
      ], 0.034, 12, 6),
    });
    const gold = [
      { geo: cyl(0.055, 0.055, 0.02, 16), pos: [0, 0.447, 0.26], rot: [Math.PI / 2, 0, 0] },
      { geo: torus(0.176, 0.02, 8, 36), pos: [0, 0.42, -0.06] },
      { geo: torus(0.058, 0.009, 6, 24), pos: [0, 0.715, 0.435] },
    ];
    const dark = [
      { geo: sph(0.015, 8, 6), pos: [-0.05, 0.755, 0.395] },
      { geo: sph(0.015, 8, 6), pos: [0.05, 0.755, 0.395] },
      { geo: sph(0.007, 6, 5), pos: [-0.03, 0.7, 0.522] },
      { geo: sph(0.007, 6, 5), pos: [0.03, 0.7, 0.522] },
    ];
    kit.geo.horse = {
      body: bake(body),
      accent: bake(accent),
      gold: bake(gold),
      dark: bake(dark),
      legUpper: cyl(0.054, 0.04, 0.14, 10).translate(0, -0.07, 0),
      legLower: bake([
        { geo: cyl(0.04, 0.03, 0.14, 10), pos: [0, -0.07, 0] },
        { geo: cyl(0.044, 0.05, 0.038, 12), pos: [0, -0.159, 0.012] },
      ]),
    };
  }

  // ---- 车 ----
  {
    const dark = [
      { geo: rbox(0.36, 0.085, 0.42, 0.03), pos: [0, 0.25, -0.02] },
      { geo: cyl(0.014, 0.018, 0.28, 8), pos: [0, 0.74, -0.22] },
    ];
    for (const x of [-0.185, 0.185]) {
      for (const z of [-0.2, 0.2]) {
        dark.push({ geo: cyl(0.018, 0.018, 0.22, 8), pos: [x, 0.49, z] });
      }
    }
    const accent = [
      { geo: rbox(0.032, 0.17, 0.34, 0.012), pos: [-0.19, 0.365, -0.03] },
      { geo: rbox(0.032, 0.17, 0.34, 0.012), pos: [0.19, 0.365, -0.03] },
      { geo: rbox(0.28, 0.15, 0.032, 0.012), pos: [0, 0.36, 0.185] },
      { geo: rbox(0.46, 0.042, 0.52, 0.04), pos: [0, 0.605, -0.03] },
    ];
    const body = [
      { geo: capsule(0.065, 0.06, 5, 10), pos: [0, 0.45, -0.04] },
      { geo: sph(0.052, 14, 10), pos: [0, 0.545, -0.04] },
    ];
    const gold = [
      { geo: sph(0.035, 12, 8), pos: [0, 0.64, -0.03] },
      { geo: cyl(0.028, 0.028, 0.56, 10), pos: [0, 0.16, -0.03], rot: [0, 0, Math.PI / 2] },
      { geo: rbox(0.026, 0.014, 0.5, 0.006, 1), pos: [-0.228, 0.633, -0.03] },
      { geo: rbox(0.026, 0.014, 0.5, 0.006, 1), pos: [0.228, 0.633, -0.03] },
      { geo: rbox(0.46, 0.014, 0.026, 0.006, 1), pos: [0, 0.633, 0.232] },
      { geo: rbox(0.46, 0.014, 0.026, 0.006, 1), pos: [0, 0.633, -0.292] },
    ];
    const ramGold = [
      { geo: sph(0.085, 16, 12), pos: [0, 0.015, 0.37], scale: [1, 0.82, 1.15] },
      { geo: cone(0.04, 0.12, 8), pos: [-0.065, 0.07, 0.35], rot: [1.15, 0, 0.45] },
      { geo: cone(0.04, 0.12, 8), pos: [0.065, 0.07, 0.35], rot: [1.15, 0, -0.45] },
    ];
    kit.geo.rook = {
      dark: bake(dark),
      accent: bake(accent),
      body: bake(body),
      gold: bake(gold),
      ramBeam: cyl(0.034, 0.04, 0.34, 10).rotateX(Math.PI / 2).translate(0, 0, 0.17),
      ramGold: bake(ramGold),
      ramEyes: bake([
        { geo: sph(0.016, 8, 6), pos: [-0.032, 0.035, 0.455] },
        { geo: sph(0.016, 8, 6), pos: [0.032, 0.035, 0.455] },
      ]),
    };
  }

  // ---- 炮 ----
  {
    const dark = [
      { geo: rbox(0.28, 0.07, 0.32, 0.025), pos: [0, 0.17, -0.02] },
      { geo: rbox(0.042, 0.14, 0.28, 0.012), pos: [-0.13, 0.255, 0] },
      { geo: rbox(0.042, 0.14, 0.28, 0.012), pos: [0.13, 0.255, 0] },
      { geo: rbox(0.045, 0.045, 0.28, 0.012), pos: [-0.085, 0.09, -0.24], rot: [0.35, 0, 0] },
      { geo: rbox(0.045, 0.045, 0.28, 0.012), pos: [0.085, 0.09, -0.24], rot: [0.35, 0, 0] },
    ];
    const gold = [
      { geo: cyl(0.025, 0.025, 0.5, 10), pos: [0, 0.12, -0.03], rot: [0, 0, Math.PI / 2] },
      { geo: sph(0.038, 12, 8), pos: [-0.158, 0.295, 0] },
      { geo: sph(0.038, 12, 8), pos: [0.158, 0.295, 0] },
    ];
    const barrel = bake([
      { geo: cyl(0.063, 0.095, 0.46, 24), pos: [0, 0, 0.05], rot: [Math.PI / 2, 0, 0] },
      { geo: sph(0.098, 18, 12), pos: [0, 0, -0.18], scale: [1, 1, 0.92] },
    ]);
    const barrelGold = bake([
      { geo: torus(0.07, 0.013, 8, 28), pos: [0, 0, 0.285] },
      { geo: torus(0.084, 0.011, 8, 28), pos: [0, 0, -0.07] },
      { geo: torus(0.102, 0.014, 8, 28), pos: [0, 0, -0.172] },
      { geo: sph(0.035, 12, 8), pos: [0, 0, -0.275] },
    ]);
    kit.geo.cannon = { dark: bake(dark), gold: bake(gold), barrel, barrelGold };
  }

  // ---- 共用刀剑手臂 ----
  {
    const armDark = [
      { geo: cyl(0.04, 0.034, 0.13, 10), pos: [0, -0.065, 0] },
      { geo: cyl(0.02, 0.02, 0.12, 8), pos: [0.05, -0.145, 0.03] },
    ];
    const armGold = [
      { geo: cyl(0.044, 0.05, 0.03, 14), pos: [0, -0.132, 0] },
      { geo: rbox(0.105, 0.022, 0.035, 0.008, 1), pos: [0.05, -0.08, 0.03] },
      { geo: sph(0.03, 10, 8), pos: [0.05, -0.22, 0.03] },
    ];
    const armBody = [{ geo: sph(0.035, 12, 8), pos: [0.05, -0.16, 0.03] }];
    const blade = rbox(0.034, 0.34, 0.012, 0.008, 1).translate(0.05, 0.095, 0.03);
    kit.geo.swordArm = {
      dark: bake(armDark),
      gold: bake(armGold),
      body: bake(armBody),
      blade,
    };
  }

  // ---- 帅 ----
  {
    const accent = [
      { geo: cyl(0.15, 0.22, 0.25, 18), pos: [0, 0.125, 0] },
      { geo: new THREE.CylinderGeometry(0.2, 0.27, 0.42, 16, 2, true, 0.72 * Math.PI, 0.56 * Math.PI), pos: [0, 0.29, 0] },
      {
        geo: tube([
          [0, 0.735, -0.02], [0, 0.76, -0.1], [0, 0.7, -0.22], [0, 0.58, -0.26],
        ], 0.022, 10, 5),
      },
      { geo: cyl(0.105, 0.105, 0.03, 24), pos: [-0.21, 0.34, 0.09], rot: [Math.PI / 2, 0, 0] },
      { geo: sph(0.034, 12, 8), pos: [0, 0.412, 0.19] },
    ];
    const body = [
      { geo: rbox(0.12, 0.23, 0.022, 0.01, 1), pos: [0, 0.145, 0.193] },
      { geo: cyl(0.15, 0.185, 0.22, 18), pos: [0, 0.38, 0] },
      { geo: sph(0.088, 18, 14), pos: [0, 0.585, 0] },
    ];
    const dark = [
      { geo: cyl(0.097, 0.108, 0.085, 18), pos: [0, 0.655, 0] },
      { geo: sph(0.1, 18, 12), pos: [0, 0.7, 0], scale: [1, 0.55, 1] },
      { geo: cyl(0.04, 0.045, 0.2, 10), pos: [-0.205, 0.36, 0.02], rot: [0.1, 0, -0.12] },
    ];
    const gold = [
      { geo: torus(0.218, 0.014, 8, 40), pos: [0, 0.008, 0] },
      { geo: torus(0.154, 0.02, 8, 36), pos: [0, 0.268, 0] },
      { geo: sph(0.083, 14, 10), pos: [-0.195, 0.475, 0.005], scale: [1, 0.72, 1.05] },
      { geo: sph(0.083, 14, 10), pos: [0.195, 0.475, 0.005], scale: [1, 0.72, 1.05] },
      { geo: torus(0.084, 0.017, 8, 28), pos: [0, 0.534, 0] },
      { geo: torus(0.1, 0.012, 8, 32), pos: [0, 0.616, 0] },
      { geo: torus(0.052, 0.013, 8, 28), pos: [0, 0.412, 0.17] },
      { geo: torus(0.104, 0.01, 8, 32), pos: [-0.21, 0.34, 0.108] },
      { geo: sph(0.035, 12, 8), pos: [-0.21, 0.34, 0.112] },
    ];
    kit.geo.general = {
      accent: bake(accent),
      body: bake(body),
      dark: bake(dark),
      gold: bake(gold),
    };
  }

  // ---- 仕 ----
  {
    const accent = [
      { geo: cyl(0.11, 0.185, 0.32, 16), pos: [0, 0.16, 0] },
      { geo: sph(0.07, 12, 10), pos: [-0.125, 0.42, 0.01], scale: [1, 0.8, 0.9] },
      { geo: sph(0.07, 12, 10), pos: [0.125, 0.42, 0.01], scale: [1, 0.8, 0.9] },
    ];
    const body = [
      { geo: rbox(0.075, 0.24, 0.018, 0.009, 1), pos: [0, 0.145, 0.168] },
      { geo: cyl(0.1, 0.13, 0.19, 16), pos: [0, 0.4, 0] },
      { geo: sph(0.075, 16, 12), pos: [0, 0.56, 0] },
    ];
    const dark = [
      { geo: cyl(0.058, 0.066, 0.15, 16), pos: [0, 0.675, 0] },
      { geo: sph(0.064, 14, 10), pos: [0, 0.752, 0], scale: [1, 0.5, 1] },
    ];
    const gold = [
      { geo: torus(0.183, 0.012, 8, 36), pos: [0, 0.008, 0] },
      { geo: torus(0.122, 0.017, 8, 32), pos: [0, 0.318, 0] },
      { geo: torus(0.069, 0.01, 8, 28), pos: [0, 0.615, 0] },
      { geo: torus(0.072, 0.015, 8, 28), pos: [0, 0.512, 0] },
      { geo: rbox(0.09, 0.018, 0.028, 0.006, 1), pos: [-0.105, 0.66, 0] },
      { geo: rbox(0.09, 0.018, 0.028, 0.006, 1), pos: [0.105, 0.66, 0] },
      { geo: sph(0.022, 10, 8), pos: [0, 0.682, 0.064] },
    ];
    kit.geo.advisor = {
      accent: bake(accent),
      body: bake(body),
      dark: bake(dark),
      gold: bake(gold),
    };
  }

  // ---- 象 ----
  {
    const body = [
      { geo: sph(0.26, 22, 16), pos: [0, 0.42, -0.02], scale: [1, 0.86, 1.22] },
      { geo: sph(0.17, 18, 14), pos: [0, 0.44, 0.25], scale: [1, 0.95, 0.95] },
      { geo: sph(0.09, 14, 10), pos: [0, 0.54, 0.225], scale: [1, 0.8, 0.9] },
    ];
    for (const x of [-0.14, 0.14]) {
      for (const z of [-0.15, 0.15]) {
        body.push({ geo: cyl(0.075, 0.085, 0.17, 12), pos: [x, 0.085, z] });
      }
    }
    const accent = [
      { geo: rbox(0.34, 0.035, 0.4, 0.03), pos: [0, 0.635, -0.02] },
      {
        geo: tube([
          [0, 0.43, -0.32], [0, 0.34, -0.42], [0, 0.24, -0.4],
        ], 0.03, 10, 5),
      },
    ];
    const gold = [
      { geo: cone(0.028, 0.16, 8), pos: [-0.085, 0.39, 0.37], rot: [1.15, 0, 0.25] },
      { geo: cone(0.028, 0.16, 8), pos: [0.085, 0.39, 0.37], rot: [1.15, 0, -0.25] },
      { geo: sph(0.058, 12, 8), pos: [0, 0.672, -0.02], scale: [1, 1.2, 0.6] },
    ];
    for (const x of [-0.14, 0.14]) {
      for (const z of [-0.15, 0.15]) {
        gold.push({ geo: cyl(0.09, 0.095, 0.026, 14), pos: [x, 0.015, z] });
      }
    }
    const dark = [
      { geo: sph(0.017, 8, 6), pos: [-0.115, 0.495, 0.365] },
      { geo: sph(0.017, 8, 6), pos: [0.115, 0.495, 0.365] },
    ];
    const trunk = bake([
      { geo: sph(0.062, 12, 10), pos: [0, -0.03, 0.06] },
      { geo: sph(0.052, 12, 10), pos: [0, -0.09, 0.11] },
      { geo: sph(0.044, 12, 10), pos: [0, -0.15, 0.14] },
      { geo: sph(0.036, 12, 10), pos: [0, -0.2, 0.16] },
      { geo: sph(0.028, 10, 8), pos: [0, -0.24, 0.178] },
    ]);
    kit.geo.elephant = {
      body: bake(body),
      accent: bake(accent),
      gold: bake(gold),
      dark: bake(dark),
      trunk,
      ear: new THREE.SphereGeometry(0.16, 16, 12),
    };
  }

  // ---- 兵 ----
  {
    const accent = [
      { geo: cyl(0.1, 0.15, 0.21, 16), pos: [0, 0.235, 0] },
      { geo: cone(0.028, 0.11, 8), pos: [0, 0.7, -0.02], rot: [-0.2, 0, 0] },
      { geo: cyl(0.095, 0.095, 0.028, 24), pos: [-0.165, 0.35, 0.07], rot: [Math.PI / 2, 0, 0] },
    ];
    const body = [
      { geo: cyl(0.115, 0.135, 0.16, 16), pos: [0, 0.385, 0] },
      { geo: sph(0.075, 16, 12), pos: [0, 0.535, 0] },
      { geo: cyl(0.035, 0.04, 0.14, 10), pos: [-0.135, 0.36, 0.02], rot: [0.1, 0, 0.14] },
    ];
    const dark = [
      { geo: cyl(0.04, 0.045, 0.14, 10), pos: [-0.055, 0.07, 0] },
      { geo: cyl(0.04, 0.045, 0.14, 10), pos: [0.055, 0.07, 0] },
      { geo: cyl(0.083, 0.09, 0.075, 16), pos: [0, 0.61, 0] },
      { geo: sph(0.085, 16, 12), pos: [0, 0.655, 0], scale: [1, 0.55, 1] },
    ];
    const gold = [
      { geo: torus(0.112, 0.014, 8, 30), pos: [0, 0.315, 0] },
      { geo: sph(0.058, 12, 10), pos: [-0.13, 0.44, 0], scale: [1, 0.75, 1] },
      { geo: sph(0.058, 12, 10), pos: [0.13, 0.44, 0], scale: [1, 0.75, 1] },
      { geo: torus(0.087, 0.011, 8, 28), pos: [0, 0.58, 0] },
      { geo: sph(0.035, 12, 8), pos: [-0.165, 0.35, 0.095] },
    ];
    kit.geo.pawn = {
      accent: bake(accent),
      body: bake(body),
      dark: bake(dark),
      gold: bake(gold),
    };
    const armDark = [
      { geo: cyl(0.034, 0.03, 0.12, 10), pos: [0, -0.06, 0] },
      { geo: cyl(0.016, 0.018, 0.52, 8), pos: [0.025, -0.08, 0.025] },
    ];
    const armGold = [
      { geo: cyl(0.04, 0.043, 0.028, 12), pos: [0, -0.124, 0] },
      { geo: cone(0.034, 0.12, 8), pos: [0.025, 0.245, 0.025] },
    ];
    const armAccent = [
      { geo: sph(0.034, 10, 8), pos: [0.025, 0.17, 0.025], scale: [1, 1.5, 1] },
    ];
    const armBody = [{ geo: sph(0.032, 10, 8), pos: [0.025, -0.145, 0.025] }];
    kit.geo.spearArm = {
      dark: bake(armDark),
      gold: bake(armGold),
      accent: bake(armAccent),
      body: bake(armBody),
    };
  }

  return kit;
}

// ---------------------------------------------------------------------------
// 组装棋子
// ---------------------------------------------------------------------------

function setShadow(mesh, cast = true, receive = true) {
  mesh.castShadow = cast;
  mesh.receiveShadow = receive;
  return mesh;
}

function addMesh(parent, geometry, material, cast = true, receive = true) {
  const mesh = setShadow(new THREE.Mesh(geometry, material), cast, receive);
  parent.add(mesh);
  return mesh;
}

function createBase(kit, side, badgeMaterial) {
  const m = kit.mats[side];
  const base = new THREE.Group();
  const body = addMesh(base, kit.geo.base, m.base);
  body.receiveShadow = true;
  const ring = addMesh(base, kit.geo.baseRing, kit.gold, false, false);
  ring.rotation.x = Math.PI / 2;
  ring.position.y = BASE_HEIGHT + 0.006;
  const back = addMesh(base, kit.geo.badgeBack, kit.bronze, false, false);
  back.rotation.x = Math.PI / 2;
  back.position.set(0, 0.155, 0.408);
  const badge = addMesh(base, kit.geo.badgePlane, badgeMaterial, false, false);
  badge.position.set(0, 0.16, 0.448);
  badge.rotation.x = -0.12;
  badge.userData.noShadow = true;
  return base;
}

function createHorse(kit, side) {
  const m = kit.mats[side];
  const g = kit.geo.horse;
  const visual = new THREE.Group();
  visual.position.y = BASE_HEIGHT;
  visual.scale.setScalar(1.02);
  addMesh(visual, g.body, m.body);
  addMesh(visual, g.accent, m.accent);
  addMesh(visual, g.gold, m.gold);
  addMesh(visual, g.dark, m.dark, false, false);

  const legDefs = [
    ['fl', -0.105, 0.32, 0.12],
    ['fr', 0.105, 0.32, 0.12],
    ['bl', -0.115, 0.32, -0.17],
    ['br', 0.115, 0.32, -0.17],
  ];
  const legs = {};
  for (const [name, x, y, z] of legDefs) {
    const upper = new THREE.Group();
    upper.position.set(x, y, z);
    addMesh(upper, g.legUpper, m.body);
    const lower = new THREE.Group();
    lower.position.y = -0.14;
    addMesh(lower, g.legLower, m.gold);
    upper.add(lower);
    visual.add(upper);
    legs[name] = { upper, lower };
  }
  const rig = {
    type: 'horse', side, visual, baseY: BASE_HEIGHT, legs,
  };
  return { visual, rig };
}

function createRook(kit, side) {
  const m = kit.mats[side];
  const g = kit.geo.rook;
  const visual = new THREE.Group();
  visual.position.y = BASE_HEIGHT;
  visual.scale.setScalar(1.0);
  addMesh(visual, g.dark, m.dark);
  addMesh(visual, g.accent, m.accent);
  addMesh(visual, g.body, m.body);
  addMesh(visual, g.gold, m.gold);

  const wheels = [];
  for (const x of [-0.27, 0.27]) {
    const w = new THREE.Group();
    w.position.set(x, 0.16, -0.03);
    addMesh(w, kit.geo.wheel, m.wheel);
    visual.add(w);
    wheels.push(w);
  }

  const ram = new THREE.Group();
  ram.position.set(0, 0.3, 0.21);
  addMesh(ram, g.ramBeam, m.dark);
  addMesh(ram, g.ramGold, m.gold);
  addMesh(ram, g.ramEyes, m.dark, false, false);
  visual.add(ram);

  const flag = new THREE.Group();
  flag.position.set(0, 0.84, -0.22);
  const flagMesh = addMesh(flag, kit.geo.flag, m.accent, true, false);
  flagMesh.rotation.y = 0;
  visual.add(flag);

  const rig = {
    type: 'rook', side, visual, baseY: BASE_HEIGHT, wheels, ram, flag, ramRestZ: 0.21,
  };
  return { visual, rig };
}

function createCannon(kit, side) {
  const m = kit.mats[side];
  const g = kit.geo.cannon;
  const visual = new THREE.Group();
  visual.position.y = BASE_HEIGHT;
  visual.scale.setScalar(1.06);
  addMesh(visual, g.dark, m.dark);
  addMesh(visual, g.gold, m.gold);

  const wheels = [];
  for (const x of [-0.2, 0.2]) {
    const w = new THREE.Group();
    w.position.set(x, 0.12, -0.03);
    const mesh = addMesh(w, kit.geo.wheel, m.wheel);
    mesh.scale.setScalar(0.74);
    visual.add(w);
    wheels.push(w);
  }

  const barrel = new THREE.Group();
  barrel.position.set(0, 0.3, 0);
  barrel.rotation.x = -0.06;
  addMesh(barrel, g.barrel, m.barrel);
  addMesh(barrel, g.barrelGold, m.gold);
  const muzzle = new THREE.Object3D();
  muzzle.position.set(0, 0, 0.32);
  barrel.add(muzzle);
  visual.add(barrel);

  const rig = {
    type: 'cannon', side, visual, baseY: BASE_HEIGHT, wheels, barrel, muzzle, barrelRestRotX: -0.06,
  };
  return { visual, rig };
}

function createSwordArm(kit, side, parent, shoulder, scale = 1) {
  const m = kit.mats[side];
  const g = kit.geo.swordArm;
  const arm = new THREE.Group();
  arm.position.set(...shoulder);
  arm.scale.setScalar(scale);
  addMesh(arm, g.dark, m.dark);
  addMesh(arm, g.gold, m.gold);
  addMesh(arm, g.body, m.body);
  addMesh(arm, g.blade, m.blade, true, false);
  const tip = new THREE.Object3D();
  tip.position.set(0.05, 0.28, 0.03);
  arm.add(tip);
  parent.add(arm);
  return { arm, tip };
}

function createGeneral(kit, side) {
  const m = kit.mats[side];
  const g = kit.geo.general;
  const visual = new THREE.Group();
  visual.position.y = BASE_HEIGHT;
  visual.scale.setScalar(1.04);
  addMesh(visual, g.accent, m.accent);
  addMesh(visual, g.body, m.body);
  addMesh(visual, g.dark, m.dark);
  addMesh(visual, g.gold, m.gold);
  const { arm, tip } = createSwordArm(kit, side, visual, [0.205, 0.48, 0.02], 1);
  const rig = {
    type: 'general', side, visual, baseY: BASE_HEIGHT, weaponArm: arm, weaponTip: tip,
    restX: 0.02, restZ: -0.12,
  };
  return { visual, rig };
}

function createAdvisor(kit, side) {
  const m = kit.mats[side];
  const g = kit.geo.advisor;
  const visual = new THREE.Group();
  visual.position.y = BASE_HEIGHT;
  visual.scale.setScalar(1.02);
  addMesh(visual, g.accent, m.accent);
  addMesh(visual, g.body, m.body);
  addMesh(visual, g.dark, m.dark);
  addMesh(visual, g.gold, m.gold);
  const { arm, tip } = createSwordArm(kit, side, visual, [0.155, 0.465, 0.015], 0.86);
  const rig = {
    type: 'advisor', side, visual, baseY: BASE_HEIGHT, weaponArm: arm, weaponTip: tip,
    restX: 0.03, restZ: -0.1,
  };
  return { visual, rig };
}

function createElephant(kit, side) {
  const m = kit.mats[side];
  const g = kit.geo.elephant;
  const visual = new THREE.Group();
  visual.position.y = BASE_HEIGHT;
  visual.scale.setScalar(1.06);
  addMesh(visual, g.body, m.body);
  addMesh(visual, g.accent, m.accent);
  addMesh(visual, g.gold, m.gold);
  addMesh(visual, g.dark, m.dark, false, false);

  const trunk = new THREE.Group();
  trunk.position.set(0, 0.385, 0.365);
  addMesh(trunk, g.trunk, m.body);
  visual.add(trunk);

  const earL = new THREE.Group();
  earL.position.set(-0.165, 0.475, 0.195);
  earL.rotation.z = -0.08;
  const earLMesh = addMesh(earL, g.ear, m.accent);
  earLMesh.scale.set(0.16, 1, 0.78);
  visual.add(earL);
  const earR = new THREE.Group();
  earR.position.set(0.165, 0.475, 0.195);
  earR.rotation.z = 0.08;
  const earRMesh = addMesh(earR, g.ear, m.accent);
  earRMesh.scale.set(0.16, 1, 0.78);
  visual.add(earR);

  // 让耳根贴合头部
  earL.position.x = -0.175;
  earR.position.x = 0.175;

  const rig = {
    type: 'elephant', side, visual, baseY: BASE_HEIGHT, trunk, earL, earR,
    earRestL: -0.08, earRestR: 0.08,
  };
  return { visual, rig };
}

function createPawn(kit, side) {
  const m = kit.mats[side];
  const g = kit.geo.pawn;
  const visual = new THREE.Group();
  visual.position.y = BASE_HEIGHT;
  visual.scale.setScalar(1.06);
  addMesh(visual, g.accent, m.accent);
  addMesh(visual, g.body, m.body);
  addMesh(visual, g.dark, m.dark);
  addMesh(visual, g.gold, m.gold);

  const arm = new THREE.Group();
  arm.position.set(0.14, 0.45, 0.02);
  arm.rotation.x = -0.06;
  const sg = kit.geo.spearArm;
  addMesh(arm, sg.dark, m.dark);
  addMesh(arm, sg.gold, m.gold);
  addMesh(arm, sg.accent, m.accent);
  addMesh(arm, sg.body, m.body);
  visual.add(arm);

  const rig = {
    type: 'pawn', side, visual, baseY: BASE_HEIGHT, weaponArm: arm, restX: -0.06, restZ: 0,
  };
  return { visual, rig };
}

export function createPieceModel(piece, kit) {
  const group = new THREE.Group();
  const side = piece.side;
  group.add(createBase(kit, side, kit.badgeMaterials.get(`${side}-${piece.type}`)));
  let built;
  switch (piece.type) {
    case 'horse': built = createHorse(kit, side); break;
    case 'rook': built = createRook(kit, side); break;
    case 'cannon': built = createCannon(kit, side); break;
    case 'king': built = createGeneral(kit, side); break;
    case 'advisor': built = createAdvisor(kit, side); break;
    case 'elephant': built = createElephant(kit, side); break;
    case 'pawn': built = createPawn(kit, side); break;
    default: built = createPawn(kit, side); break;
  }
  group.add(built.visual);
  const rig = built.rig;
  rig.phase = Math.random() * TAU;
  rig.busy = false;
  group.userData.rig = rig;

  group.traverse((obj) => {
    if (!obj.isMesh) return;
    obj.userData.pieceId = piece.id;
    if (obj.userData.noShadow) {
      obj.castShadow = false;
      obj.receiveShadow = false;
    }
  });
  return group;
}

// ---------------------------------------------------------------------------
// 姿态：待机 / 移动 / 攻击 / 开炮
// ---------------------------------------------------------------------------

export function resetPieceRig(rig, resetFacing = true) {
  const { visual } = rig;
  visual.position.x = 0;
  visual.position.y = rig.baseY;
  visual.position.z = 0;
  visual.rotation.x = 0;
  visual.rotation.z = 0;
  if (resetFacing) visual.rotation.y = rig.restYaw ?? 0;

  switch (rig.type) {
    case 'horse':
      for (const leg of Object.values(rig.legs)) {
        leg.upper.rotation.x = 0;
        leg.lower.rotation.x = 0;
      }
      break;
    case 'rook':
      rig.ram.position.z = rig.ramRestZ;
      rig.ram.rotation.x = 0;
      rig.flag.rotation.set(0, 0, 0);
      break;
    case 'cannon':
      rig.barrel.position.z = 0;
      rig.barrel.rotation.x = rig.barrelRestRotX;
      break;
    case 'elephant':
      rig.trunk.rotation.x = 0;
      rig.earL.rotation.z = rig.earRestL;
      rig.earR.rotation.z = rig.earRestR;
      break;
    default:
      if (rig.weaponArm) {
        rig.weaponArm.rotation.x = rig.restX;
        rig.weaponArm.rotation.z = rig.restZ || 0;
      }
      break;
  }
}

export function applyIdlePose(rig, time) {
  resetPieceRig(rig, false);
  const { visual } = rig;
  const phase = rig.phase;
  const breathe = Math.sin(time * 1.35 + phase);
  visual.position.y = rig.baseY + breathe * 0.004;
  visual.rotation.x = Math.sin(time * 0.8 + phase) * 0.006;
  switch (rig.type) {
    case 'rook':
      rig.flag.rotation.y = Math.sin(time * 2.1 + phase) * 0.24;
      rig.flag.rotation.z = Math.sin(time * 2.9 + phase * 1.3) * 0.11;
      break;
    case 'cannon':
      rig.barrel.rotation.x = rig.barrelRestRotX + Math.sin(time * 0.9 + phase) * 0.008;
      break;
    case 'elephant':
      rig.trunk.rotation.x = Math.sin(time * 1.1 + phase) * 0.13;
      rig.earL.rotation.z = rig.earRestL + Math.sin(time * 1.7 + phase) * 0.1;
      rig.earR.rotation.z = rig.earRestR - Math.sin(time * 1.7 + phase) * 0.1;
      break;
    case 'general':
    case 'advisor':
    case 'pawn':
      rig.weaponArm.rotation.x = rig.restX + Math.sin(time * 1.0 + phase) * 0.02;
      break;
    default:
      break;
  }
}

export function applyTravelPose(rig, u, dt) {
  const { visual } = rig;
  const phase = rig.phase;
  switch (rig.type) {
    case 'horse': {
      const gait = u * Math.PI * 2 * 1.55;
      const legs = rig.legs;
      const setLeg = (leg, offset) => {
        const s = Math.sin(gait + offset);
        leg.upper.rotation.x = s * 0.62;
        leg.lower.rotation.x = Math.max(0, -Math.cos(gait + offset)) * 0.9;
      };
      setLeg(legs.fl, 0);
      setLeg(legs.fr, 0.45);
      setLeg(legs.bl, Math.PI);
      setLeg(legs.br, Math.PI + 0.45);
      visual.position.y = rig.baseY + Math.abs(Math.sin(gait)) * 0.045;
      visual.rotation.x = -0.07 * Math.sin(gait);
      visual.rotation.z = 0;
      break;
    }
    case 'rook': {
      for (const w of rig.wheels) w.rotation.x += dt * 17;
      visual.position.y = rig.baseY + Math.abs(Math.sin(u * Math.PI * 2)) * 0.01;
      rig.ram.position.z = rig.ramRestZ;
      rig.flag.rotation.y = Math.sin(u * Math.PI * 2 + phase) * 0.16 - 0.12;
      rig.flag.rotation.z = Math.sin(u * Math.PI * 3 + phase) * 0.08;
      visual.rotation.x = 0;
      break;
    }
    case 'cannon': {
      for (const w of rig.wheels) w.rotation.x += dt * 16;
      visual.position.y = rig.baseY + Math.abs(Math.sin(u * Math.PI * 2)) * 0.008;
      visual.position.z = 0;
      rig.barrel.position.z = 0;
      rig.barrel.rotation.x = rig.barrelRestRotX;
      visual.rotation.x = 0;
      break;
    }
    case 'elephant': {
      const gait = u * Math.PI * 2;
      visual.position.y = rig.baseY + Math.abs(Math.sin(gait)) * 0.035;
      visual.rotation.x = -0.035 * Math.sin(gait);
      rig.trunk.rotation.x = Math.sin(gait * 0.5 + phase) * 0.15;
      rig.earL.rotation.z = rig.earRestL - Math.abs(Math.sin(gait)) * 0.08;
      rig.earR.rotation.z = rig.earRestR + Math.abs(Math.sin(gait)) * 0.08;
      break;
    }
    case 'general':
    case 'advisor':
    case 'pawn': {
      const gait = u * Math.PI * 2;
      visual.position.y = rig.baseY + Math.abs(Math.sin(gait)) * 0.028;
      visual.rotation.x = -0.045 * Math.sin(gait);
      const swing = Math.sin(gait * 0.5) * 0.1;
      rig.weaponArm.rotation.x = rig.restX + swing;
      rig.weaponArm.rotation.z = rig.restZ || 0;
      break;
    }
    default:
      break;
  }
}

export function applyCapturePose(rig, u, dt) {
  applyTravelPose(rig, u, dt);
  const { visual } = rig;
  const s = smoothstep(0.3, 0.9, u);
  switch (rig.type) {
    case 'horse': {
      const legs = rig.legs;
      const blend = (leg, targetUpper, targetLower) => {
        leg.upper.rotation.x = lerp(leg.upper.rotation.x, targetUpper, s);
        leg.lower.rotation.x = lerp(leg.lower.rotation.x, targetLower, s);
      };
      blend(legs.fl, -1.22, -0.58);
      blend(legs.fr, -1.02, -0.44);
      blend(legs.bl, 0.38, 0.24);
      blend(legs.br, 0.33, 0.2);
      visual.rotation.x = lerp(visual.rotation.x, -0.3, s);
      visual.position.y = lerp(visual.position.y, rig.baseY + 0.065, s);
      visual.rotation.z = 0.045 * s;
      break;
    }
    case 'rook': {
      rig.ram.position.z = rig.ramRestZ + 0.15 * s;
      rig.ram.rotation.x = 0.04 * s;
      visual.rotation.x = lerp(visual.rotation.x, -0.05, s);
      visual.position.y = lerp(visual.position.y, rig.baseY + 0.012, s);
      for (const w of rig.wheels) w.rotation.x += dt * 10 * s;
      break;
    }
    case 'elephant': {
      visual.rotation.x = lerp(visual.rotation.x, -0.26, s);
      visual.position.y = lerp(visual.position.y, rig.baseY + 0.05, s);
      visual.rotation.z = 0.025 * s;
      rig.trunk.rotation.x = lerp(rig.trunk.rotation.x, -1.25, s);
      rig.earL.rotation.z = lerp(rig.earL.rotation.z, rig.earRestL - 0.3, s);
      rig.earR.rotation.z = lerp(rig.earR.rotation.z, rig.earRestR + 0.3, s);
      break;
    }
    case 'pawn': {
      rig.weaponArm.rotation.x = rig.restX + 1.72 * s;
      rig.weaponArm.rotation.z = 0.05 * s;
      visual.rotation.x = lerp(visual.rotation.x, -0.1, s);
      visual.position.y = lerp(visual.position.y, rig.baseY + 0.03, s);
      break;
    }
    case 'general':
    case 'advisor': {
      const amp = rig.type === 'general' ? 1.4 : 1.15;
      rig.weaponArm.rotation.x = rig.restX + amp * s;
      rig.weaponArm.rotation.z = (rig.restZ || 0) - 0.12 * s;
      visual.rotation.x = lerp(visual.rotation.x, -0.08, s);
      visual.position.y = lerp(visual.position.y, rig.baseY + 0.03, s);
      visual.rotation.z = 0.025 * s;
      break;
    }
    default:
      break;
  }
}

export function applyCannonPose(rig, p, dt) {
  const { visual } = rig;
  const r = Math.sin(Math.PI * clamp01(p / 0.42));
  const gliding = p > 0.38 && p < 0.97;
  if (gliding) {
    for (const w of rig.wheels) w.rotation.x += dt * 15;
  }
  rig.barrel.position.z = -0.11 * r;
  rig.barrel.rotation.x = rig.barrelRestRotX - 0.15 * r;
  visual.position.x = 0;
  visual.position.z = -0.03 * r;
  visual.position.y = rig.baseY + (gliding ? Math.abs(Math.sin((p - 0.38) * Math.PI * 3)) * 0.012 : 0);
  visual.rotation.x = -0.015 * r;
  visual.rotation.z = 0;
}
