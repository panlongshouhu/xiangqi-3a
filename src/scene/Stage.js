import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { RED, BLACK, PIECE_NAMES } from '../game/rules.js';
import {
  createBoardTexture, createPieceTexture, createDaisTexture, createGroundTexture,
  createWoodTexture, createGlowTexture, createSmokeTexture, createMoonTexture,
  createMountainTexture, createBannerTexture, createFireSpriteTexture,
  createDrumFaceTexture, createScorchTexture,
} from './textures.js';
import {
  createModelKit, createPieceModel, resetPieceRig, applyIdlePose,
  applyTravelPose, applyCapturePose, applyCannonPose, BASE_HEIGHT,
} from './models.js';

export const CELL = 1.1;
export const BOARD_TOP_Y = 0.666;
const MARKER_Y = 0.6685;
const PIECE_BASE_Y = 0.670;

// ---------------------------------------------------------------------------
// 粒子着色器：支持每颗粒子独立颜色、大小与透明度
// ---------------------------------------------------------------------------
const POINT_VERTEX = /* glsl */`
  attribute vec3 aColor;
  attribute float aSize;
  attribute float aAlpha;
  uniform float uPixelRatio;
  varying vec3 vColor;
  varying float vAlpha;
  void main() {
    vColor = aColor;
    vAlpha = aAlpha;
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    gl_Position = projectionMatrix * mv;
    gl_PointSize = aSize * uPixelRatio * (620.0 / max(1.0, -mv.z));
  }
`;
const POINT_FRAGMENT = /* glsl */`
  varying vec3 vColor;
  varying float vAlpha;
  void main() {
    float d = length(gl_PointCoord - vec2(0.5));
    if (d > 0.5) discard;
    float a = smoothstep(0.5, 0.06, d);
    gl_FragColor = vec4(vColor * 1.25, a * vAlpha);
  }
`;

const GRADE_SHADER = {
  uniforms: {
    tDiffuse: { value: null },
    uTime: { value: 0 },
    uVignette: { value: 0.62 },
  },
  vertexShader: /* glsl */`
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */`
    uniform sampler2D tDiffuse;
    uniform float uTime;
    uniform float uVignette;
    varying vec2 vUv;
    float rand(vec2 co) {
      return fract(sin(dot(co.xy, vec2(12.9898, 78.233))) * 43758.5453);
    }
    void main() {
      vec2 uv = vUv;
      vec2 c = uv - 0.5;
      float r2 = dot(c, c);
      // 轻微色散，只出现在画面边缘
      vec3 col;
      col.r = texture2D(tDiffuse, uv + c * r2 * 0.0022).r;
      col.g = texture2D(tDiffuse, uv).g;
      col.b = texture2D(tDiffuse, uv - c * r2 * 0.0022).b;
      // 暗角
      float vig = smoothstep(0.24, 0.92, length(c) * 1.28);
      col *= 1.0 - vig * uVignette;
      // 极细的胶片颗粒
      float grain = rand(floor(uv * vec2(1920.0, 1080.0)) + fract(uTime) * 97.0) - 0.5;
      col += grain * 0.018 * (0.35 + col);
      gl_FragColor = vec4(col, 1.0);
    }
  `,
};

function smoothstep(a, b, x) {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}

function rand(min, max) {
  return min + Math.random() * (max - min);
}

/** 把多个基础几何体烘焙成一个合并几何体，减少 draw call */
function mergeParts(parts) {
  const geos = [];
  for (const part of parts) {
    const geo = part.geo.index ? part.geo.toNonIndexed() : part.geo.clone();
    const matrix = new THREE.Matrix4().compose(
      new THREE.Vector3(...(part.pos || [0, 0, 0])),
      new THREE.Quaternion().setFromEuler(new THREE.Euler(...(part.rot || [0, 0, 0]))),
      new THREE.Vector3(...(part.scale || [1, 1, 1])),
    );
    geo.applyMatrix4(matrix);
    geos.push(geo);
  }
  const merged = mergeGeometries(geos, false);
  geos.forEach((g) => g.dispose());
  return merged;
}

function cellToWorld(cell, target = new THREE.Vector3(), flip = false) {
  const x = cell % 9;
  const y = Math.floor(cell / 9);
  if (flip) {
    // 黑方视角：棋盘旋转 180°，黑方底线在近端
    return target.set((4 - x) * CELL, 0, (y - 4.5) * CELL);
  }
  return target.set((x - 4) * CELL, 0, (4.5 - y) * CELL);
}

// ---------------------------------------------------------------------------

export class Stage {
  constructor(canvas) {
    this.canvas = canvas;
    this.width = window.innerWidth;
    this.height = window.innerHeight;
    this.dprBase = Math.min(window.devicePixelRatio || 1, 1.25);
    this.qualityScale = 1;
    this.pixelRatio = this.dprBase;
    this.mode = 'title';
    this.playerSide = RED;
    this.viewFlip = false;
    this.time = 0;
    this.shake = 0;
    this.pointer = new THREE.Vector2();
    this.effects = [];
    this.pointMaterials = [];
    this.pieceMeshes = new Map();
    this.fireLights = [];
    this.moveMarkers = [];
    this.bannerMeshes = [];
    this.smokeSprites = [];
    this.fireSprites = [];
    this.braziers = [];
    this.beaconSprites = [];
    this.beaconSmokes = [];
    this.wallTorchSprites = [];
    this.moving = false;
    this.effectTimeScale = 1;
    this.debugTimeScale = 1;
    this.zoomKick = 0;
    this._fpsAccum = 0;
    this._fpsFrames = 0;

    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: false,
      alpha: false,
      powerPreference: 'high-performance',
      stencil: false,
    });
    this.renderer.setPixelRatio(this.pixelRatio);
    this.renderer.setSize(this.width, this.height, false);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 0.94;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x05060a);
    this.scene.fog = new THREE.FogExp2(0x0b0c13, 0.0125);
    this.camera = new THREE.PerspectiveCamera(40, this.width / this.height, 0.1, 240);
    this.raycaster = new THREE.Raycaster();
    this.pickPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -(PIECE_BASE_Y + 0.01));
    this.timer = new THREE.Timer();
    this.timer.connect(document);

    this.cam = { yaw: 0.14, pitch: 0.16, dist: 20.5, targetX: 0, targetY: 2.7, targetZ: -1.0 };
    this.camGoal = { ...this.cam };
    this._applyCameraImmediate();

    this._initResources();
    this._buildSky();
    this._buildLights();
    this._buildArena();
    this._buildHighlights();
    this._buildAmbientParticles();
    this._setupComposer();
    this._bindEvents();

    this._tick = this._tick.bind(this);
    requestAnimationFrame(this._tick);
  }

  // =========================================================================
  // 资源与材质
  // =========================================================================

  _initResources() {
    const gl = this.renderer.getContext();
    this.anisotropy = Math.min(8, this.renderer.capabilities.getMaxAnisotropy());
    this.glowTexture = createGlowTexture();
    this.smokeTexture = createSmokeTexture();
    this.fireTexture = createFireSpriteTexture();
    this.debrisGeometry = new THREE.BoxGeometry(1, 1, 1);
    this.particleTexture = this.glowTexture;

    // 环境反射：让鎏金、墨玉、清漆木面有真实高光
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    const envScene = new RoomEnvironment();
    this.scene.environment = pmrem.fromScene(envScene, 0.035).texture;
    this.scene.environmentIntensity = 0.24;
    envScene.dispose?.();
    pmrem.dispose();

    this.boardTexture = createBoardTexture(this.anisotropy);
    this.woodTexture = createWoodTexture(this.anisotropy);
    this.groundTexture = createGroundTexture(this.anisotropy);
    this.daisTexture = createDaisTexture(this.anisotropy);
    this.drumFaceTexture = createDrumFaceTexture(this.anisotropy);
    this.scorchTexture = createScorchTexture();
    this.moonTexture = createMoonTexture();
    this.mountainFarTexture = createMountainTexture('far');
    this.mountainNearTexture = createMountainTexture('near');
    this.redBannerTexture = createBannerTexture('汉', 'red', this.anisotropy);
    this.blackBannerTexture = createBannerTexture('楚', 'black', this.anisotropy);

    this.goldMaterial = new THREE.MeshStandardMaterial({
      color: 0xd4a456,
      metalness: 1,
      roughness: 0.26,
      envMapIntensity: 1.15,
    });
    this.paleGoldMaterial = new THREE.MeshStandardMaterial({
      color: 0xf0d08d,
      metalness: 0.9,
      roughness: 0.3,
      envMapIntensity: 1.0,
    });
    this.bronzeMaterial = new THREE.MeshStandardMaterial({
      color: 0x5b4528,
      metalness: 0.92,
      roughness: 0.42,
      envMapIntensity: 0.9,
    });
    this.darkMetalMaterial = new THREE.MeshStandardMaterial({
      color: 0x24262a,
      metalness: 0.85,
      roughness: 0.46,
      envMapIntensity: 0.8,
    });
    this.woodMaterial = new THREE.MeshPhysicalMaterial({
      map: this.woodTexture,
      color: 0xd8b18c,
      roughness: 0.4,
      metalness: 0.0,
      clearcoat: 0.65,
      clearcoatRoughness: 0.32,
      envMapIntensity: 0.55,
    });
    this.boardMaterial = new THREE.MeshPhysicalMaterial({
      map: this.boardTexture,
      roughness: 0.34,
      metalness: 0.08,
      clearcoat: 0.5,
      clearcoatRoughness: 0.3,
      envMapIntensity: 0.62,
      color: 0xffffff,
    });
    this.daisTopMaterial = new THREE.MeshStandardMaterial({
      map: this.daisTexture,
      roughness: 0.86,
      metalness: 0.04,
      envMapIntensity: 0.4,
      color: 0xffffff,
    });
    this.daisSideMaterial = new THREE.MeshStandardMaterial({
      color: 0x2e2923,
      roughness: 0.95,
      metalness: 0.02,
      envMapIntensity: 0.15,
    });
    this.stoneDarkMaterial = new THREE.MeshStandardMaterial({
      color: 0x1b1815,
      roughness: 0.98,
      metalness: 0.02,
      envMapIntensity: 0.1,
    });
    this.rockMaterial = new THREE.MeshStandardMaterial({
      color: 0x1f1d1a,
      roughness: 0.96,
      metalness: 0.02,
    });
    this.groundMaterial = new THREE.MeshStandardMaterial({
      map: this.groundTexture,
      color: 0x8e8377,
      roughness: 1,
      metalness: 0.0,
    });
    this.charredMaterial = new THREE.MeshStandardMaterial({
      color: 0x17120f,
      roughness: 0.95,
      metalness: 0.02,
    });

    this._initPieces();
  }

  _initPieces() {
    // 棋子徽章（汉字）材质，同时用作立体棋子的铭牌
    this.pieceTopMaterials = new Map();
    for (const side of [RED, BLACK]) {
      for (const type of Object.keys(PIECE_NAMES[side])) {
        const tex = createPieceTexture(side, type, PIECE_NAMES[side][type], this.anisotropy);
        const material = new THREE.MeshStandardMaterial({
          map: tex,
          roughness: 0.32,
          metalness: side === BLACK ? 0.32 : 0.12,
          emissive: side === RED ? 0x2a1007 : 0x0a1d24,
          emissiveMap: tex,
          emissiveIntensity: 0.2,
          envMapIntensity: 0.6,
        });
        this.pieceTopMaterials.set(`${side}-${type}`, material);
      }
    }
    this.modelKit = createModelKit({
      badgeMaterials: this.pieceTopMaterials,
      goldMaterial: this.goldMaterial,
      bronzeMaterial: this.bronzeMaterial,
    });
  }

  // =========================================================================
  // 天空、月亮、远山
  // =========================================================================

  _buildSky() {
    const skyGeometry = new THREE.SphereGeometry(118, 40, 28);
    const skyMaterial = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      vertexShader: /* glsl */`
        varying vec3 vWorld;
        void main() {
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vWorld = wp.xyz;
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: /* glsl */`
        varying vec3 vWorld;
        float hash(vec2 p) {
          p = fract(p * vec2(123.34, 456.21));
          p += dot(p, p + 45.32);
          return fract(p.x * p.y);
        }
        void main() {
          vec3 dir = normalize(vWorld);
          float h = dir.y;
          vec3 horizon = vec3(0.38, 0.085, 0.032);
          vec3 mid = vec3(0.042, 0.033, 0.07);
          vec3 zenith = vec3(0.005, 0.009, 0.026);
          vec3 col = mix(horizon, mid, smoothstep(-0.02, 0.17, h));
          col = mix(col, zenith, smoothstep(0.17, 0.78, h));
          float glow = exp(-max(h, 0.0) * 17.0) * 0.3;
          col += vec3(0.48, 0.13, 0.035) * glow;
          float band = sin(dir.x * 12.0 + sin(dir.z * 6.0) * 2.2 + dir.y * 34.0) * 0.5 + 0.5;
          col += vec3(0.04, 0.022, 0.02) * band * smoothstep(0.03, 0.2, h) * (1.0 - smoothstep(0.2, 0.58, h));
          gl_FragColor = vec4(col, 1.0);
        }
      `,
    });
    const sky = new THREE.Mesh(skyGeometry, skyMaterial);
    sky.renderOrder = -10;
    this.scene.add(sky);

    // 星空
    const starCount = 520;
    const positions = new Float32Array(starCount * 3);
    const colors = new Float32Array(starCount * 3);
    for (let i = 0; i < starCount; i += 1) {
      const az = Math.random() * Math.PI * 2;
      const el = Math.asin(rand(0.04, 0.98));
      const r = 104;
      positions[i * 3] = Math.cos(az) * Math.cos(el) * r;
      positions[i * 3 + 1] = Math.sin(el) * r;
      positions[i * 3 + 2] = Math.sin(az) * Math.cos(el) * r;
      const warm = Math.random() > 0.5;
      const b = rand(0.4, 1.0);
      colors[i * 3] = b * (warm ? 1.0 : 0.78);
      colors[i * 3 + 1] = b * (warm ? 0.82 : 0.88);
      colors[i * 3 + 2] = b * (warm ? 0.62 : 1.0);
    }
    const starGeometry = new THREE.BufferGeometry();
    starGeometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    starGeometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    const starMaterial = new THREE.PointsMaterial({
      size: 0.75,
      sizeAttenuation: true,
      vertexColors: true,
      transparent: true,
      opacity: 0.85,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      fog: false,
    });
    const stars = new THREE.Points(starGeometry, starMaterial);
    this.scene.add(stars);

    // 血月
    const moonMaterial = new THREE.SpriteMaterial({
      map: this.moonTexture,
      color: 0xffffff,
      transparent: true,
      depthWrite: false,
      fog: false,
      opacity: 0.98,
    });
    moonMaterial.color.setRGB(1.55, 1.22, 0.95);
    const moon = new THREE.Sprite(moonMaterial);
    moon.scale.set(9.5, 9.5, 1);
    moon.position.set(12.5, 14.0, -52);
    // 远山是透明剪影，月亮放在其后绘制，才能从山脊上空透出来
    moon.renderOrder = 2;
    this.scene.add(moon);

    const moonGlowMaterial = new THREE.SpriteMaterial({
      map: this.glowTexture,
      color: 0xff6a2a,
      transparent: true,
      opacity: 0.4,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      fog: false,
      toneMapped: false,
    });
    const moonGlow = new THREE.Sprite(moonGlowMaterial);
    moonGlow.scale.set(27, 27, 1);
    moonGlow.position.copy(moon.position).add(new THREE.Vector3(0, 0, -1));
    moonGlow.renderOrder = 1;
    this.scene.add(moonGlow);

    // 远山与烽燧
    const makeMountain = (texture, width, height, x, y, z) => {
      const mat = new THREE.MeshBasicMaterial({
        map: texture,
        transparent: true,
        depthWrite: false,
        fog: false,
        toneMapped: false,
      });
      const mesh = new THREE.Mesh(new THREE.PlaneGeometry(width, height), mat);
      mesh.position.set(x, y, z);
      mesh.renderOrder = -5;
      this.scene.add(mesh);
      return mesh;
    };
    makeMountain(this.mountainFarTexture, 112, 28, 0, 13, -58);
    makeMountain(this.mountainNearTexture, 86, 21.5, 0, 9.2, -42);

    // 远处营火
    const campfires = [
      [-20, 3.0, -34], [-9, 2.2, -31], [19, 2.8, -36], [7, 2.0, -33], [28, 3.6, -45],
    ];
    for (const [x, y, z] of campfires) {
      const mat = new THREE.SpriteMaterial({
        map: this.glowTexture,
        color: 0xff7a2c,
        transparent: true,
        opacity: rand(0.35, 0.65),
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        fog: false,
        toneMapped: false,
      });
      const s = new THREE.Sprite(mat);
      s.position.set(x, y, z);
      const sc = rand(1.8, 3.8);
      s.scale.set(sc, sc, 1);
      this.scene.add(s);
    }
  }

  _buildLights() {
    this.hemiLight = new THREE.HemisphereLight(0x7186bd, 0x24110a, 0.42);
    this.scene.add(this.hemiLight);

    this.moonLight = new THREE.DirectionalLight(0xa8c2ff, 2.15);
    this.moonLight.position.set(-9, 15, 11);
    this.moonLight.target.position.set(0, 0.4, 0);
    this.moonLight.castShadow = true;
    this.moonLight.shadow.mapSize.set(1024, 1024);
    this.moonLight.shadow.camera.left = -12;
    this.moonLight.shadow.camera.right = 12;
    this.moonLight.shadow.camera.top = 13;
    this.moonLight.shadow.camera.bottom = -12;
    this.moonLight.shadow.camera.near = 1;
    this.moonLight.shadow.camera.far = 42;
    this.moonLight.shadow.bias = -0.0005;
    this.moonLight.shadow.normalBias = 0.025;
    this.moonLight.shadow.radius = 3;
    this.scene.add(this.moonLight, this.moonLight.target);

    this.warmSpot = new THREE.SpotLight(0xffc28a, 175, 34, 0.62, 0.75, 1.8);
    this.warmSpot.position.set(0, 10.8, 3.4);
    this.warmSpot.target.position.set(0, 0.7, -0.1);
    this.scene.add(this.warmSpot, this.warmSpot.target);

    const redRim = new THREE.DirectionalLight(0xff5a2c, 1.15);
    redRim.position.set(9, 7, -9);
    redRim.target.position.set(0, 0.5, 0);
    this.scene.add(redRim, redRim.target);

    const blueRim = new THREE.DirectionalLight(0x3d6cff, 0.9);
    blueRim.position.set(-8, 6, -7);
    blueRim.target.position.set(0, 0.5, 0);
    this.scene.add(blueRim, blueRim.target);

    this.ambientLight = new THREE.AmbientLight(0x303550, 0.18);
    this.scene.add(this.ambientLight);
  }

  // =========================================================================
  // 战场、棋盘、火盆、战旗
  // =========================================================================

  _buildArena() {
    this.arena = new THREE.Group();
    this.scene.add(this.arena);

    // 起伏的战场大地
    const groundGeometry = new THREE.PlaneGeometry(150, 150, 90, 90);
    groundGeometry.rotateX(-Math.PI / 2);
    const gp = groundGeometry.attributes.position;
    for (let i = 0; i < gp.count; i += 1) {
      const x = gp.getX(i);
      const z = gp.getZ(i);
      const r = Math.hypot(x, z);
      const rise = smoothstep(15, 46, r);
      const noiseValue = Math.sin(x * 0.11 + 1.3) * Math.cos(z * 0.09 - 0.7) * 2.4
        + Math.sin(x * 0.043 + z * 0.05) * 3.2
        + Math.sin(z * 0.17 - x * 0.04) * 0.8;
      gp.setY(i, rise * (Math.max(0, noiseValue) + 0.45) + smoothstep(35, 74, r) * 2.0);
    }
    groundGeometry.computeVertexNormals();
    const ground = new THREE.Mesh(groundGeometry, this.groundMaterial);
    ground.receiveShadow = true;
    this.arena.add(ground);

    // 祭台两级石阶
    const step = new THREE.Mesh(
      new THREE.CylinderGeometry(10.25, 10.65, 0.12, 96, 1),
      [this.daisSideMaterial, this.stoneDarkMaterial, this.stoneDarkMaterial],
    );
    step.position.y = 0.06;
    step.receiveShadow = true;
    step.castShadow = true;
    this.arena.add(step);

    const dais = new THREE.Mesh(
      new THREE.CylinderGeometry(9.42, 9.88, 0.25, 96, 1),
      [this.daisSideMaterial, this.daisTopMaterial, this.daisSideMaterial],
    );
    dais.position.y = 0.125 + 0.12;
    dais.receiveShadow = true;
    dais.castShadow = true;
    this.arena.add(dais);
    // Cylinder 的顶面在 0.25（台阶 0.12 + dais 0.25 = 0.37）——把棋盘整体抬到台面
    this.DAIS_TOP_Y = 0.37;

    const rim = new THREE.Mesh(new THREE.TorusGeometry(9.42, 0.055, 12, 128), this.bronzeMaterial);
    rim.rotation.x = Math.PI / 2;
    rim.position.y = this.DAIS_TOP_Y + 0.015;
    rim.castShadow = true;
    this.arena.add(rim);
    const stepRim = new THREE.Mesh(new THREE.TorusGeometry(10.25, 0.045, 12, 128), this.bronzeMaterial);
    stepRim.rotation.x = Math.PI / 2;
    stepRim.position.y = 0.135;
    this.arena.add(stepRim);

    // 棋盘整体（将之前的 y 坐标按台面高度平移）
    this.boardOffsetY = this.DAIS_TOP_Y - 0.25;
    this.pickPlane = new THREE.Plane(
      new THREE.Vector3(0, 1, 0),
      -(PIECE_BASE_Y + this.boardOffsetY + 0.01),
    );
    this.boardGroup = new THREE.Group();
    this.boardGroup.position.y = this.boardOffsetY;
    this.arena.add(this.boardGroup);
    this._buildBoard();

    this._buildBraziers();
    this._buildBanners();
    this._buildGrandBattlefield();
    this._buildProps();
    this._buildMist();
    this._buildDistantCampfires();
  }

  _buildBoard() {
    const frame = new THREE.Mesh(
      new RoundedBoxGeometry(10.9, 0.42, 12.0, 5, 0.16),
      this.woodMaterial,
    );
    frame.position.y = 0.45;
    frame.castShadow = true;
    frame.receiveShadow = true;
    this.boardGroup.add(frame);

    // 桌面红木底板，压住四角，形成层次
    const under = new THREE.Mesh(new RoundedBoxGeometry(11.3, 0.1, 12.4, 4, 0.12), this.woodMaterial);
    under.position.y = 0.28;
    under.castShadow = true;
    under.receiveShadow = true;
    this.boardGroup.add(under);

    const top = new THREE.Mesh(new THREE.PlaneGeometry(10.4, 11.5), this.boardMaterial);
    top.rotation.x = -Math.PI / 2;
    top.position.y = 0.663;
    top.receiveShadow = true;
    this.boardGroup.add(top);

    // 鎏金压边
    const trimH = new THREE.BoxGeometry(10.74, 0.024, 0.045);
    const trimV = new THREE.BoxGeometry(0.045, 0.024, 11.58);
    for (const z of [-5.86, 5.86]) {
      const bar = new THREE.Mesh(trimH, this.goldMaterial);
      bar.position.set(0, 0.668, z);
      bar.castShadow = true;
      this.boardGroup.add(bar);
    }
    for (const x of [-5.31, 5.31]) {
      const bar = new THREE.Mesh(trimV, this.goldMaterial);
      bar.position.set(x, 0.668, 0);
      bar.castShadow = true;
      this.boardGroup.add(bar);
    }

    // 四角铜饰
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        const corner = new THREE.Mesh(new THREE.SphereGeometry(0.11, 16, 12), this.goldMaterial);
        corner.position.set(sx * 5.31, 0.675, sz * 5.86);
        corner.scale.y = 0.55;
        corner.castShadow = true;
        this.boardGroup.add(corner);
        const foot = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.34, 0.22, 20), this.bronzeMaterial);
        foot.position.set(sx * 4.6, 0.1, sz * 5.0);
        foot.castShadow = true;
        this.boardGroup.add(foot);
      }
    }

    // 侧面铭牌
    for (const z of [-6.005, 6.005]) {
      const plaque = new THREE.Mesh(new RoundedBoxGeometry(3.0, 0.18, 0.03, 2, 0.012), this.bronzeMaterial);
      plaque.position.set(0, 0.46, z);
      this.boardGroup.add(plaque);
      const medallion = new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.085, 0.025, 24), this.goldMaterial);
      medallion.rotation.x = Math.PI / 2;
      medallion.position.set(0, 0.46, z + Math.sign(z) * 0.02);
      this.boardGroup.add(medallion);
    }
  }

  _buildBraziers() {
    this.braziers = [
      new THREE.Vector3(-6.55, 0, -6.35),
      new THREE.Vector3(6.55, 0, -6.35),
      new THREE.Vector3(-7.15, 0, 5.7),
      new THREE.Vector3(7.15, 0, 5.7),
    ];
    this.brazierTopLocal = 1.31;
    this.brazierWorldY = this.DAIS_TOP_Y + this.brazierTopLocal;

    for (let i = 0; i < this.braziers.length; i += 1) {
      const p = this.braziers[i];
      const group = new THREE.Group();
      group.position.set(p.x, this.DAIS_TOP_Y, p.z);

      const base = new THREE.Mesh(new THREE.CylinderGeometry(0.58, 0.76, 0.14, 32), this.bronzeMaterial);
      base.position.y = 0.07;
      base.castShadow = true;
      base.receiveShadow = true;
      group.add(base);

      const stem = new THREE.Mesh(new THREE.LatheGeometry([
        new THREE.Vector2(0.34, 0.14), new THREE.Vector2(0.3, 0.38), new THREE.Vector2(0.16, 0.56),
        new THREE.Vector2(0.13, 0.8), new THREE.Vector2(0.24, 0.92), new THREE.Vector2(0.3, 1.0),
      ], 32), this.bronzeMaterial);
      stem.castShadow = true;
      group.add(stem);

      const bowl = new THREE.Mesh(
        new THREE.CylinderGeometry(0.72, 0.36, 0.34, 40, 1, true),
        new THREE.MeshStandardMaterial({
          color: 0x5e472a, metalness: 0.92, roughness: 0.4, side: THREE.DoubleSide, envMapIntensity: 0.9,
        }),
      );
      bowl.position.y = 1.13;
      bowl.castShadow = true;
      group.add(bowl);

      const rim = new THREE.Mesh(new THREE.TorusGeometry(0.72, 0.046, 12, 64), this.goldMaterial);
      rim.rotation.x = Math.PI / 2;
      rim.position.y = 1.3;
      rim.castShadow = true;
      group.add(rim);

      const coals = new THREE.Mesh(
        new THREE.CircleGeometry(0.62, 40),
        new THREE.MeshStandardMaterial({
          color: 0x1b0b05, emissive: 0xff5a1a, emissiveIntensity: 2.2, roughness: 0.8,
        }),
      );
      coals.rotation.x = -Math.PI / 2;
      coals.position.y = 1.305;
      group.add(coals);

      // 三足
      for (let k = 0; k < 3; k += 1) {
        const a = (k / 3) * Math.PI * 2 + i;
        const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.09, 0.36, 10), this.bronzeMaterial);
        leg.position.set(Math.cos(a) * 0.46, 0.18, Math.sin(a) * 0.46);
        leg.rotation.z = Math.cos(a) * 0.4;
        leg.rotation.x = -Math.sin(a) * 0.4;
        leg.castShadow = true;
        group.add(leg);
      }
      this.arena.add(group);

      // 火光
      const light = new THREE.PointLight(0xff8a3f, 32, 14, 1.85);
      light.position.set(p.x, this.brazierWorldY + 0.85, p.z);
      light.userData.baseIntensity = 32;
      light.userData.phase = i * 1.7;
      this.arena.add(light);
      this.fireLights.push(light);

      // 火焰光晕
      const outerMat = new THREE.SpriteMaterial({
        map: this.fireTexture,
        color: 0xff6b1a,
        transparent: true,
        opacity: 0.34,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        toneMapped: false,
      });
      const outer = new THREE.Sprite(outerMat);
      outer.position.set(p.x, this.brazierWorldY + 0.62, p.z);
      outer.scale.set(1.2, 1.7, 1);
      this.arena.add(outer);

      const innerMat = outerMat.clone();
      innerMat.color.set(0xffd27a);
      innerMat.opacity = 0.44;
      const inner = new THREE.Sprite(innerMat);
      inner.position.set(p.x, this.brazierWorldY + 0.36, p.z);
      inner.scale.set(0.52, 0.82, 1);
      this.arena.add(inner);

      this.fireSprites.push({ outer, inner, phase: i * 2.1 });
    }
  }

  _buildBanners() {
    const defs = [
      { x: -7.7, z: -4.6, red: true }, { x: 7.7, z: -4.6, red: false },
      { x: -8.15, z: 1.1, red: true }, { x: 8.15, z: 1.1, red: false },
    ];
    for (let i = 0; i < defs.length; i += 1) {
      this._createBanner({ ...defs[i], y: this.DAIS_TOP_Y, scale: 1, phase: i * 1.37 }, i);
    }
  }

  _createBanner(def, index) {
    const group = new THREE.Group();
    group.position.set(def.x, def.y ?? this.DAIS_TOP_Y, def.z);
    group.scale.setScalar(def.scale ?? 1);
    group.rotation.y = def.x < 0 ? 0.11 : -0.11;

    const pole = new THREE.Mesh(
      new THREE.CylinderGeometry(0.045, 0.06, 5.7, 12),
      this.darkMetalMaterial,
    );
    pole.position.y = 2.85;
    pole.castShadow = true;
    group.add(pole);

    const finial = new THREE.Mesh(new THREE.ConeGeometry(0.1, 0.36, 12), this.goldMaterial);
    finial.position.y = 5.86;
    finial.castShadow = true;
    group.add(finial);
    const orb = new THREE.Mesh(new THREE.SphereGeometry(0.065, 12, 10), this.goldMaterial);
    orb.position.y = 5.66;
    group.add(orb);

    const crossbar = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.028, 1.68, 10), this.bronzeMaterial);
    crossbar.rotation.z = Math.PI / 2;
    crossbar.position.y = 5.35;
    group.add(crossbar);

    const clothW = 1.32;
    const clothH = 3.05;
    const geometry = new THREE.PlaneGeometry(clothW, clothH, 12, 22);
    geometry.translate(0, -clothH / 2, 0);
    const base = geometry.attributes.position.array.slice();
    geometry.userData.base = base;
    const material = new THREE.MeshStandardMaterial({
      map: def.red ? this.redBannerTexture : this.blackBannerTexture,
      emissive: 0xffffff,
      emissiveMap: def.red ? this.redBannerTexture : this.blackBannerTexture,
      emissiveIntensity: 0.22,
      roughness: 0.92,
      metalness: 0.0,
      side: THREE.DoubleSide,
      envMapIntensity: 0.25,
    });
    const cloth = new THREE.Mesh(geometry, material);
    cloth.position.set(0.03 * (def.x < 0 ? 1 : -1), 5.32, 0.055);
    cloth.userData.phase = def.phase ?? index * 1.37;
    cloth.rotation.y = def.x < 0 ? 0.05 : -0.05;
    group.add(cloth);

    const stoneBase = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.42, 0.36, 16), this.bronzeMaterial);
    stoneBase.position.y = 0.18;
    stoneBase.castShadow = true;
    group.add(stoneBase);

    this.arena.add(group);
    this.bannerMeshes.push(cloth);
    return group;
  }

  // =========================================================================
  // 宏大战场：城墙、烽燧、军阵、战鼓、旗海
  // =========================================================================

  _buildGrandBattlefield() {
    this._buildFortressWall();
    this._buildArmyFormation();
    this._buildWarDrums();
    this._buildBannerForest();
    this._buildBattleBeacons();
  }

  _buildFortressWall() {
    const R = 22.6;
    const deg = Math.PI / 180;
    const a0 = 190 * deg;
    const a1 = 350 * deg;
    const step = 4 * deg;
    const count = Math.round((a1 - a0) / step);
    const wallMat = new THREE.MeshStandardMaterial({
      color: 0x2b2723, roughness: 0.94, metalness: 0.03, envMapIntensity: 0.15,
    });
    const roofMat = new THREE.MeshStandardMaterial({
      color: 0x371613, roughness: 0.72, metalness: 0.12, envMapIntensity: 0.35,
    });
    const windowMat = new THREE.MeshBasicMaterial({ color: 0xff9a45, toneMapped: false });

    // 弧形主城墙
    const segLen = 2 * R * Math.sin(step / 2) * 1.04;
    const wallGeo = new THREE.BoxGeometry(segLen, 4.8, 1.45);
    const walls = new THREE.InstancedMesh(wallGeo, wallMat, count);
    const dummy = new THREE.Object3D();
    for (let i = 0; i < count; i += 1) {
      const a = a0 + step * (i + 0.5);
      dummy.position.set(Math.cos(a) * R, 2.4 + rand(-0.08, 0.08), Math.sin(a) * R);
      dummy.rotation.set(0, -(a + Math.PI / 2), 0);
      dummy.scale.set(1, 1 + rand(-0.04, 0.05), 1);
      dummy.updateMatrix();
      walls.setMatrixAt(i, dummy.matrix);
    }
    walls.instanceMatrix.needsUpdate = true;
    walls.frustumCulled = false;
    this.arena.add(walls);

    // 城墙垛口
    const crenelGeo = new THREE.BoxGeometry(0.56, 0.56, 1.48);
    const crenels = new THREE.InstancedMesh(crenelGeo, wallMat, count * 2);
    let crenelIndex = 0;
    for (let i = 0; i < count; i += 1) {
      const a = a0 + step * (i + 0.5);
      const cx = Math.cos(a) * R;
      const cz = Math.sin(a) * R;
      const tx = -Math.sin(a);
      const tz = Math.cos(a);
      for (const off of [-segLen * 0.27, segLen * 0.27]) {
        dummy.position.set(cx + tx * off, 5.08, cz + tz * off);
        dummy.rotation.set(0, -(a + Math.PI / 2), 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        crenels.setMatrixAt(crenelIndex, dummy.matrix);
        crenelIndex += 1;
      }
    }
    crenels.instanceMatrix.needsUpdate = true;
    crenels.frustumCulled = false;
    this.arena.add(crenels);

    // 三座烽燧敌楼
    const towers = [230, 270, 310];
    for (let i = 0; i < towers.length; i += 1) {
      const a = towers[i] * deg;
      const group = new THREE.Group();
      group.position.set(Math.cos(a) * (R + 0.1), 0, Math.sin(a) * (R + 0.1));
      group.rotation.y = -(a + Math.PI / 2);

      const base = new THREE.Mesh(new THREE.BoxGeometry(3.8, 9.4, 3.4), wallMat);
      base.position.y = 4.7;
      group.add(base);
      const band = new THREE.Mesh(new THREE.BoxGeometry(4.35, 0.42, 3.95), this.bronzeMaterial);
      band.position.y = 8.7;
      group.add(band);
      const roof = new THREE.Mesh(new THREE.ConeGeometry(3.55, 1.95, 4), roofMat);
      roof.position.y = 10.3;
      roof.rotation.y = Math.PI / 4;
      group.add(roof);
      const ridge = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.1, 1.0, 8), this.goldMaterial);
      ridge.position.y = 11.55;
      group.add(ridge);

      // 敌楼上的窗火
      for (const wx of [-0.72, 0.72]) {
        for (const wy of [5.1, 7.0]) {
          const win = new THREE.Mesh(new THREE.PlaneGeometry(0.34, 0.62), windowMat);
          win.position.set(wx, wy, 1.71);
          group.add(win);
        }
      }
      // 悬挂的红色战旗
      const flag = new THREE.Mesh(
        new THREE.PlaneGeometry(0.9, 2.3),
        new THREE.MeshStandardMaterial({
          map: this.redBannerTexture, emissive: 0xffffff, emissiveMap: this.redBannerTexture,
          emissiveIntensity: 0.16, roughness: 0.9, side: THREE.DoubleSide,
        }),
      );
      flag.position.set(1.35, 5.7, 1.76);
      group.add(flag);

      // 城楼火把
      for (const tx of [-2.2, 2.2]) {
        const flameMat = new THREE.SpriteMaterial({
          map: this.fireTexture, color: 0xff7a22, transparent: true, opacity: 0.5,
          depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false,
        });
        const flame = new THREE.Sprite(flameMat);
        flame.position.set(tx, 8.0, 1.85);
        flame.scale.set(0.9, 1.35, 1);
        group.add(flame);
        this.wallTorchSprites.push({
          sprite: flame, baseX: 0.9, baseY: 1.35, opacity: 0.5, phase: i * 2.3 + tx,
        });
      }
      this.arena.add(group);
    }

    // 城墙上的火光与远处轮廓
    for (let i = 0; i < 8; i += 1) {
      const a = (198 + i * 20) * deg;
      const x = Math.cos(a) * (R - 0.95);
      const z = Math.sin(a) * (R - 0.95);
      const mat = new THREE.SpriteMaterial({
        map: this.glowTexture, color: 0xff7a2c, transparent: true, opacity: 0.55,
        depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false,
      });
      const glow = new THREE.Sprite(mat);
      glow.position.set(x, 5.55, z);
      const s = rand(1.3, 2.0);
      glow.scale.set(s, s, 1);
      this.arena.add(glow);
      this.wallTorchSprites.push({
        sprite: glow, baseX: s, baseY: s, opacity: 0.55, phase: i * 1.4,
      });
    }

    // 两盏照亮城楼的暖色点光
    for (const [x, z, phase] of [[-12, -18, 1.2], [12, -18, 3.4]]) {
      const light = new THREE.PointLight(0xff7a30, 30, 28, 1.8);
      light.position.set(x, 8.6, z);
      light.userData.baseIntensity = 30;
      light.userData.phase = phase;
      this.arena.add(light);
      this.fireLights.push(light);
    }
  }

  _buildArmyFormation() {
    const soldierGeo = mergeParts([
      { geo: new THREE.CylinderGeometry(0.1, 0.125, 0.62, 8), pos: [-0.14, 0.31, 0] },
      { geo: new THREE.CylinderGeometry(0.1, 0.125, 0.62, 8), pos: [0.14, 0.31, 0] },
      { geo: new THREE.BoxGeometry(0.21, 0.14, 0.34), pos: [-0.14, 0.07, 0.06] },
      { geo: new THREE.BoxGeometry(0.21, 0.14, 0.34), pos: [0.14, 0.07, 0.06] },
      { geo: new THREE.CapsuleGeometry(0.25, 0.5, 5, 10), pos: [0, 1.08, 0] },
      { geo: new THREE.CylinderGeometry(0.28, 0.41, 0.44, 10, 1, true), pos: [0, 0.82, 0] },
      { geo: new THREE.SphereGeometry(0.18, 10, 8), pos: [-0.37, 1.36, 0], scale: [1, 0.75, 1] },
      { geo: new THREE.SphereGeometry(0.18, 10, 8), pos: [0.37, 1.36, 0], scale: [1, 0.75, 1] },
      { geo: new THREE.SphereGeometry(0.16, 12, 10), pos: [0, 1.62, 0] },
      { geo: new THREE.ConeGeometry(0.2, 0.28, 10), pos: [0, 1.88, 0] },
      { geo: new THREE.CylinderGeometry(0.2, 0.23, 0.06, 12), pos: [0, 1.76, 0] },
      { geo: new THREE.CylinderGeometry(0.36, 0.36, 0.06, 18), pos: [-0.45, 1.05, 0.13], rot: [Math.PI / 2, 0, 0] },
      { geo: new THREE.CylinderGeometry(0.026, 0.032, 2.9, 6), pos: [0.46, 1.45, 0] },
    ]);
    const tipGeo = mergeParts([
      { geo: new THREE.ConeGeometry(0.06, 0.42, 6), pos: [0.46, 3.08, 0] },
    ]);
    const tasselGeo = mergeParts([
      { geo: new THREE.SphereGeometry(0.075, 8, 6), pos: [0.46, 2.62, 0], scale: [1, 1.55, 1] },
    ]);
    const bodyMat = new THREE.MeshStandardMaterial({
      color: 0xffffff, roughness: 0.76, metalness: 0.32, envMapIntensity: 0.35,
    });
    const tipMat = new THREE.MeshStandardMaterial({
      color: 0x9a9da6, roughness: 0.3, metalness: 1, envMapIntensity: 1.0,
    });
    const tasselMat = new THREE.MeshStandardMaterial({
      color: 0x6e1511, roughness: 0.9, metalness: 0.05,
    });

    const rows = [
      { r: 12.8, a0: 205, a1: 335, n: 18 },
      { r: 14.7, a0: 195, a1: 345, n: 20 },
      { r: 16.6, a0: 188, a1: 352, n: 22 },
      { r: 14.4, angles: [146, 160, 174, 186, 354, 366, 380, 394], n: 8 },
    ];
    const total = rows.reduce((sum, row) => sum + row.n, 0);
    const bodies = new THREE.InstancedMesh(soldierGeo, bodyMat, total);
    const tips = new THREE.InstancedMesh(tipGeo, tipMat, total);
    const tassels = new THREE.InstancedMesh(tasselGeo, tasselMat, total);
    const dummy = new THREE.Object3D();
    const color = new THREE.Color();
    let index = 0;
    const deg = Math.PI / 180;
    for (const row of rows) {
      for (let i = 0; i < row.n; i += 1) {
        const angle = row.angles
          ? row.angles[i] * deg
          : (row.a0 + (row.a1 - row.a0) * (i / Math.max(1, row.n - 1))) * deg + rand(-1.2, 1.2) * deg;
        const radius = row.r + rand(-0.28, 0.28);
        const x = Math.cos(angle) * radius;
        const z = Math.sin(angle) * radius;
        dummy.position.set(x, 0, z);
        dummy.rotation.set(0, -(angle + Math.PI / 2) + rand(-0.16, 0.16), 0);
        dummy.scale.setScalar(rand(0.8, 0.96));
        dummy.updateMatrix();
        bodies.setMatrixAt(index, dummy.matrix);
        tips.setMatrixAt(index, dummy.matrix);
        tassels.setMatrixAt(index, dummy.matrix);
        const shade = rand(0.006, 0.017);
        color.setRGB(shade * 1.05, shade * 0.98, shade * 0.94);
        bodies.setColorAt(index, color);
        index += 1;
      }
    }
    for (const mesh of [bodies, tips, tassels]) {
      mesh.instanceMatrix.needsUpdate = true;
      mesh.frustumCulled = false;
      mesh.castShadow = false;
      mesh.receiveShadow = false;
      this.arena.add(mesh);
    }
    if (bodies.instanceColor) bodies.instanceColor.needsUpdate = true;
  }

  _createWarDrum({ x, z, y, scale = 1, rotationY = 0 }) {
    const group = new THREE.Group();
    group.position.set(x, y, z);
    group.scale.setScalar(scale);
    group.rotation.y = rotationY;

    const standMat = new THREE.MeshStandardMaterial({
      color: 0x2a180f, roughness: 0.82, metalness: 0.06,
    });
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.075, 1.42, 8), standMat);
        leg.position.set(sx * 0.64, 0.71, sz * 0.37);
        leg.rotation.z = -sx * 0.16;
        leg.rotation.x = sz * 0.13;
        leg.castShadow = true;
        group.add(leg);
      }
    }
    for (const sz of [-0.37, 0.37]) {
      const bar = new THREE.Mesh(new THREE.BoxGeometry(1.35, 0.09, 0.11), standMat);
      bar.position.set(0, 0.5, sz);
      group.add(bar);
    }
    const cross = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.09, 0.84), standMat);
    cross.position.set(0, 0.95, 0);
    group.add(cross);

    const sideMat = new THREE.MeshPhysicalMaterial({
      color: 0x641912, roughness: 0.34, metalness: 0.08, clearcoat: 0.65,
      clearcoatRoughness: 0.3, emissive: 0x240705, emissiveIntensity: 0.45,
      envMapIntensity: 0.55,
    });
    const faceMat = new THREE.MeshStandardMaterial({
      map: this.drumFaceTexture, roughness: 0.62, metalness: 0.06,
      emissive: 0xffffff, emissiveMap: this.drumFaceTexture, emissiveIntensity: 0.12,
      envMapIntensity: 0.45,
    });
    const drum = new THREE.Mesh(
      new THREE.CylinderGeometry(0.82, 0.82, 0.95, 36, 1, false),
      [sideMat, faceMat, faceMat],
    );
    drum.rotation.x = Math.PI / 2;
    drum.position.y = 1.78;
    drum.castShadow = true;
    group.add(drum);

    for (const dz of [-0.485, 0.485]) {
      const rim = new THREE.Mesh(new THREE.TorusGeometry(0.82, 0.052, 10, 64), this.goldMaterial);
      rim.position.set(0, 1.78, dz);
      group.add(rim);
    }

    // 交叉靠在鼓前的鼓槌
    for (const dir of [-1, 1]) {
      const stick = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.04, 1.08, 8), standMat);
      stick.position.set(dir * 0.34, 1.6, 0.62);
      stick.rotation.z = dir * 0.36;
      stick.rotation.x = 0.16;
      group.add(stick);
      const tip = new THREE.Mesh(new THREE.SphereGeometry(0.055, 10, 8), this.goldMaterial);
      tip.position.set(dir * 0.53, 2.1, 0.7);
      group.add(tip);
    }

    this.arena.add(group);
    return group;
  }

  _buildWarDrums() {
    this._createWarDrum({ x: -8.2, z: -2.25, y: this.DAIS_TOP_Y, scale: 0.9, rotationY: 0.24 });
    this._createWarDrum({ x: 8.2, z: -2.25, y: this.DAIS_TOP_Y, scale: 0.9, rotationY: -0.24 });
    this._createWarDrum({ x: -12.9, z: 0.8, y: 0, scale: 1.08, rotationY: 0.3 });
    this._createWarDrum({ x: 12.9, z: 0.8, y: 0, scale: 1.08, rotationY: -0.3 });
  }

  _buildBannerForest() {
    const R = 18.5;
    const angles = [198, 214, 230, 246, 294, 310, 326, 342];
    for (let i = 0; i < angles.length; i += 1) {
      const a = angles[i] * (Math.PI / 180);
      const x = Math.cos(a) * R;
      const z = Math.sin(a) * R;
      this._createBanner({
        x, z, y: 0, red: x < 0, scale: 1.48 + (i % 2) * 0.08,
        phase: i * 1.73 + 4.1,
      }, 20 + i);
    }
  }

  _buildBattleBeacons() {
    const deg = Math.PI / 180;
    const beaconAngles = [230, 270, 310];
    for (let i = 0; i < beaconAngles.length; i += 1) {
      const a = beaconAngles[i] * deg;
      const x = Math.cos(a) * 22.7;
      const z = Math.sin(a) * 22.7;
      const y = 11.9;
      // 烽火
      for (let k = 0; k < 2; k += 1) {
        const mat = new THREE.SpriteMaterial({
          map: this.fireTexture, color: k === 0 ? 0xff5a16 : 0xffc25a,
          transparent: true, opacity: k === 0 ? 0.62 : 0.72, depthWrite: false,
          blending: THREE.AdditiveBlending, toneMapped: false,
        });
        const sprite = new THREE.Sprite(mat);
        sprite.position.set(x, y + k * 0.35, z);
        const s = k === 0 ? 2.4 : 1.2;
        sprite.scale.set(s, s * 1.35, 1);
        this.arena.add(sprite);
        this.beaconSprites.push({
          sprite, baseX: s, baseY: s * 1.35, opacity: mat.opacity, phase: i * 2.1 + k * 0.8,
        });
      }
      // 烽烟
      for (let k = 0; k < 2; k += 1) {
        const mat = new THREE.SpriteMaterial({
          map: this.smokeTexture, color: 0x6c6570, transparent: true,
          opacity: 0.14, depthWrite: false, fog: false,
        });
        const smoke = new THREE.Sprite(mat);
        smoke.position.set(x + rand(-0.4, 0.4), y + 2.2 + k * 2.0, z);
        const s = 3.6 + k * 2.4;
        smoke.scale.set(s, s * 0.75, 1);
        this.arena.add(smoke);
        this.beaconSmokes.push({
          sprite: smoke, baseX: x, baseY: smoke.position.y, baseZ: z,
          opacity: 0.14 - k * 0.04, phase: i * 1.7 + k * 1.2, drift: 0.3 + k * 0.15,
        });
      }
    }
  }

  _buildProps() {
    // 插在战场上的长戈与断矛
    const spearDefs = [
      [-13.5, -9.5, 0.22, -0.12], [-11.5, -11.5, -0.18, 0.12], [-8.5, -13, 0.1, 0.18],
      [12.2, -10.5, -0.2, -0.1], [9.5, -12.8, 0.16, 0.12], [14.2, -2.8, 0.14, -0.16],
      [-14.2, 2.2, 0.16, 0.14], [13.6, 4.0, -0.12, 0.2], [-12.2, 7.2, -0.2, -0.1],
      [5.8, 12.0, 0.16, 0.1], [-5.6, 12.2, 0.07, -0.14],
    ];
    for (let i = 0; i < spearDefs.length; i += 1) {
      const [x, z, tiltX, tiltZ] = spearDefs[i];
      const group = new THREE.Group();
      group.position.set(x, 0, z);
      group.rotation.x = tiltX;
      group.rotation.z = tiltZ;
      const height = rand(2.9, 3.8);
      const shaft = new THREE.Mesh(
        new THREE.CylinderGeometry(0.028, 0.04, height, 8),
        new THREE.MeshStandardMaterial({ color: 0x2b1c11, roughness: 0.85, metalness: 0.05 }),
      );
      shaft.position.y = height / 2;
      shaft.castShadow = true;
      group.add(shaft);
      const tip = new THREE.Mesh(new THREE.ConeGeometry(0.07, 0.42, 8), this.darkMetalMaterial);
      tip.position.y = height + 0.2;
      group.add(tip);
      const tassel = new THREE.Mesh(
        new THREE.SphereGeometry(0.1, 10, 8),
        new THREE.MeshStandardMaterial({ color: 0x7a1511, roughness: 0.9 }),
      );
      tassel.scale.y = 1.9;
      tassel.position.y = height - 0.12;
      group.add(tassel);
      this.arena.add(group);
    }

    // 一面残破的盾牌靠在地上
    const shield = new THREE.Mesh(
      new THREE.CylinderGeometry(0.62, 0.62, 0.09, 28),
      this.bronzeMaterial,
    );
    shield.position.set(-12.4, 0.28, 5.8);
    shield.rotation.z = 0.55;
    shield.rotation.y = 0.3;
    shield.castShadow = true;
    this.arena.add(shield);
    const boss = new THREE.Mesh(new THREE.SphereGeometry(0.15, 16, 12), this.goldMaterial);
    boss.position.set(-12.22, 0.52, 5.8);
    this.arena.add(boss);

    // 碎石
    const rockGeometry = new THREE.DodecahedronGeometry(1, 0);
    for (let i = 0; i < 26; i += 1) {
      const angle = rand(0, Math.PI * 2);
      const radius = rand(11, 23);
      const scale = rand(0.25, 0.95);
      const rock = new THREE.Mesh(rockGeometry, this.rockMaterial);
      rock.position.set(Math.cos(angle) * radius, rand(-0.1, 0.2) * scale, Math.sin(angle) * radius);
      rock.rotation.set(rand(0, 3), rand(0, 3), rand(0, 3));
      rock.scale.set(scale * rand(0.8, 1.4), scale * rand(0.5, 1.0), scale * rand(0.8, 1.4));
      rock.castShadow = true;
      rock.receiveShadow = true;
      this.arena.add(rock);
    }
  }

  _buildMist() {
    const defs = [
      [-10, 2.6, -13, 22, 8, 0.07], [8, 2.0, -11, 18, 7, 0.065],
      [0, 3.4, -17, 26, 9, 0.06], [-15, 1.5, -4, 16, 6, 0.05],
      [15, 1.8, -2, 18, 6.5, 0.05],
    ];
    for (let i = 0; i < defs.length; i += 1) {
      const [x, y, z, sx, sy, opacity] = defs[i];
      const mat = new THREE.SpriteMaterial({
        map: this.smokeTexture,
        color: 0x9aa5c4,
        transparent: true,
        opacity,
        depthWrite: false,
        fog: true,
        rotation: rand(0, Math.PI * 2),
      });
      const sprite = new THREE.Sprite(mat);
      sprite.position.set(x, y, z);
      sprite.scale.set(sx, sy, 1);
      sprite.userData.baseX = x;
      sprite.userData.phase = i * 1.63;
      sprite.userData.drift = rand(0.18, 0.42);
      sprite.userData.baseOpacity = opacity;
      this.arena.add(sprite);
      this.smokeSprites.push(sprite);
    }
  }

  _buildDistantCampfires() {
    // 远处营火在主场景中已加光晕；这里只补几束飘散的烟
    for (const [x, z, s] of [[-18, -26, 10], [15, -27, 12], [26, -36, 14]]) {
      const mat = new THREE.SpriteMaterial({
        map: this.smokeTexture,
        color: 0x6d6b7b,
        transparent: true,
        opacity: 0.11,
        depthWrite: false,
        fog: false,
      });
      const sprite = new THREE.Sprite(mat);
      sprite.position.set(x, 6.5, z);
      sprite.scale.set(s, s * 0.55, 1);
      this.arena.add(sprite);
    }
  }

  // =========================================================================
  // 棋子
  // =========================================================================

  _createPieceMesh(piece) {
    const group = createPieceModel(piece, this.modelKit);
    Object.assign(group.userData, {
      pieceId: piece.id,
      side: piece.side,
      type: piece.type,
      cell: 0,
      baseY: PIECE_BASE_Y + this.boardOffsetY,
      lift: 0,
      selected: false,
      hover: false,
      moving: false,
      phase: Math.random() * Math.PI * 2,
    });
    const rig = group.userData.rig;
    if (rig) {
      rig.restYaw = this._pieceRestYaw(piece.side);
      rig.visual.rotation.y = rig.restYaw;
    }
    return group;
  }

  _removePieceGroup(id) {
    const group = this.pieceMeshes.get(id);
    if (!group) return;
    this.arena.remove(group);
    this.pieceMeshes.delete(id);
  }

  _positionPieceOnBoard(group, cell) {
    this._cellToWorld(cell, group.position);
    group.position.y = PIECE_BASE_Y + this.boardOffsetY;
    group.userData.cell = cell;
    group.userData.baseY = PIECE_BASE_Y + this.boardOffsetY;
  }

  /** 根据棋盘状态立即摆放/移除棋子（开局、悔棋、重开时使用） */
  syncBoard(board) {
    this.clearSelection();
    this.setHover(null, null);
    const seen = new Set();
    for (let cell = 0; cell < 90; cell += 1) {
      const piece = board[cell];
      if (!piece) continue;
      seen.add(piece.id);
      let group = this.pieceMeshes.get(piece.id);
      if (!group) {
        group = this._createPieceMesh(piece);
        this.pieceMeshes.set(piece.id, group);
        this.arena.add(group);
      }
      group.userData.selected = false;
      group.userData.hover = false;
      group.userData.moving = false;
      group.userData.lift = 0;
      group.scale.set(1, 1, 1);
      group.rotation.set(0, 0, 0);
      if (group.userData.rig) {
        const rig = group.userData.rig;
        rig.busy = false;
        rig.restYaw = this._pieceRestYaw(piece.side);
        resetPieceRig(rig, true);
      }
      this._positionPieceOnBoard(group, cell);
    }
    for (const id of [...this.pieceMeshes.keys()]) {
      if (!seen.has(id)) this._removePieceGroup(id);
    }
  }

  // =========================================================================
  // 高亮与标记
  // =========================================================================

  _buildHighlights() {
    this.highlightGroup = new THREE.Group();
    this.arena.add(this.highlightGroup);

    this.hlGeo = {
      circle: new THREE.CircleGeometry(1, 32),
      ring: new THREE.RingGeometry(0.7, 1, 48),
      wave: new THREE.RingGeometry(0.965, 1, 72),
      thinRing: new THREE.RingGeometry(0.91, 1, 48),
      plane: new THREE.PlaneGeometry(1, 1),
      torus: new THREE.TorusGeometry(1, 0.045, 10, 72),
    };
    const mat = (color, opacity = 0.9) => new THREE.MeshBasicMaterial({
      color,
      transparent: true,
      opacity,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
      toneMapped: false,
    });
    this.hlMat = {
      amber: mat(0xffc266, 0.9),
      amberSoft: mat(0xffc266, 0.46),
      amberFaint: mat(0xffc266, 0.25),
      red: mat(0xff5533, 0.95),
      redSoft: mat(0xff5533, 0.42),
      blue: mat(0x74c9ff, 0.55),
      blueFaint: mat(0x74c9ff, 0.22),
      white: mat(0xfff4da, 0.34),
    };

    // 选中环
    const selected = new THREE.Group();
    const addFlat = (parent, geo, material, scale, y = 0) => {
      const m = new THREE.Mesh(geo, material);
      m.rotation.x = -Math.PI / 2;
      m.scale.setScalar(scale);
      m.position.y = y;
      m.renderOrder = 4;
      parent.add(m);
      return m;
    };
    addFlat(selected, this.hlGeo.ring, this.hlMat.amber, 0.53, 0);
    this.selectedOuter = addFlat(selected, this.hlGeo.thinRing, this.hlMat.amberSoft, 0.69, 0.002);
    for (let i = 0; i < 4; i += 1) {
      const tick = new THREE.Mesh(this.hlGeo.plane, this.hlMat.amber);
      tick.rotation.x = -Math.PI / 2;
      tick.rotation.z = (i / 4) * Math.PI * 2;
      tick.scale.set(0.15, 0.03, 1);
      tick.position.set(Math.cos((i / 4) * Math.PI * 2) * 0.62, 0.003, Math.sin((i / 4) * Math.PI * 2) * 0.62);
      tick.renderOrder = 4;
      selected.add(tick);
    }
    selected.visible = false;
    this.highlightGroup.add(selected);
    this.selectedRing = selected;

    // 将军环
    const check = new THREE.Group();
    addFlat(check, this.hlGeo.torus, this.hlMat.red, 0.52, 0);
    for (let i = 0; i < 6; i += 1) {
      const tick = new THREE.Mesh(this.hlGeo.plane, this.hlMat.red);
      tick.rotation.x = -Math.PI / 2;
      tick.rotation.z = (i / 6) * Math.PI * 2;
      tick.scale.set(0.18, 0.035, 1);
      tick.position.set(Math.cos((i / 6) * Math.PI * 2) * 0.63, 0.002, Math.sin((i / 6) * Math.PI * 2) * 0.63);
      tick.renderOrder = 4;
      check.add(tick);
    }
    check.visible = false;
    this.highlightGroup.add(check);
    this.checkRing = check;

    // 悬停环
    const hover = new THREE.Group();
    addFlat(hover, this.hlGeo.thinRing, this.hlMat.white, 0.48, 0);
    hover.visible = false;
    this.highlightGroup.add(hover);
    this.hoverRing = hover;

    // 上一步棋的起止点
    const lastFrom = new THREE.Group();
    addFlat(lastFrom, this.hlGeo.thinRing, this.hlMat.blueFaint, 0.46, 0);
    lastFrom.visible = false;
    this.highlightGroup.add(lastFrom);
    this.lastFromRing = lastFrom;
    const lastTo = new THREE.Group();
    addFlat(lastTo, this.hlGeo.thinRing, this.hlMat.blue, 0.48, 0);
    lastTo.visible = false;
    this.highlightGroup.add(lastTo);
    this.lastToRing = lastTo;
  }

  _placeOnBoardY(obj, cell, y = MARKER_Y + this.boardOffsetY) {
    this._cellToWorld(cell, obj.position);
    obj.position.y = y;
  }

  _clearMoveMarkers() {
    for (const marker of this.moveMarkers) this.highlightGroup.remove(marker.group);
    this.moveMarkers = [];
  }

  showSelection(pieceId, fromCell, targets, board) {
    this.clearSelection();
    this._clearMoveMarkers();
    const group = this.pieceMeshes.get(pieceId);
    if (!group) return;
    group.userData.selected = true;
    this.selectedPiece = group;
    this._placeOnBoardY(this.selectedRing, fromCell);
    this.selectedRing.visible = true;

    for (const target of targets) {
      const isCapture = Boolean(board[target.to]);
      const marker = new THREE.Group();
      this._placeOnBoardY(marker, target.to);
      if (isCapture) {
        const ring = new THREE.Mesh(this.hlGeo.ring, this.hlMat.red);
        ring.rotation.x = -Math.PI / 2;
        ring.scale.setScalar(0.31);
        ring.renderOrder = 4;
        marker.add(ring);
        const inner = new THREE.Mesh(this.hlGeo.torus, this.hlMat.red);
        inner.rotation.x = -Math.PI / 2;
        inner.scale.setScalar(0.2);
        inner.renderOrder = 4;
        marker.add(inner);
        for (let i = 0; i < 4; i += 1) {
          const tick = new THREE.Mesh(this.hlGeo.plane, this.hlMat.red);
          tick.rotation.x = -Math.PI / 2;
          tick.rotation.z = (i / 4) * Math.PI * 2 + Math.PI / 4;
          tick.scale.set(0.1, 0.024, 1);
          tick.position.set(Math.cos((i / 4) * Math.PI * 2 + Math.PI / 4) * 0.4, 0, Math.sin((i / 4) * Math.PI * 2 + Math.PI / 4) * 0.4);
          tick.renderOrder = 4;
          marker.add(tick);
        }
      } else {
        const dot = new THREE.Mesh(this.hlGeo.circle, this.hlMat.amberSoft);
        dot.rotation.x = -Math.PI / 2;
        dot.scale.setScalar(0.075);
        dot.renderOrder = 4;
        marker.add(dot);
        const halo = new THREE.Mesh(this.hlGeo.ring, this.hlMat.amberFaint);
        halo.rotation.x = -Math.PI / 2;
        halo.scale.setScalar(0.16);
        halo.renderOrder = 4;
        marker.add(halo);
      }
      marker.userData.phase = Math.random() * Math.PI * 2;
      marker.userData.isCapture = isCapture;
      marker.userData.spin = isCapture;
      this.highlightGroup.add(marker);
      this.moveMarkers.push({ group: marker, phase: marker.userData.phase, isCapture });
    }
  }

  clearSelection() {
    if (this.selectedPiece) {
      this.selectedPiece.userData.selected = false;
      this.selectedPiece = null;
    }
    for (const group of this.pieceMeshes.values()) group.userData.selected = false;
    this.selectedRing.visible = false;
    this._clearMoveMarkers();
  }

  setHover(cell, pieceId) {
    for (const group of this.pieceMeshes.values()) group.userData.hover = false;
    if (pieceId) {
      const group = this.pieceMeshes.get(pieceId);
      if (group) group.userData.hover = true;
    }
    if (cell == null) {
      this.hoverRing.visible = false;
    } else {
      this._placeOnBoardY(this.hoverRing, cell);
      this.hoverRing.visible = true;
    }
  }

  setLastMove(move) {
    if (!move) {
      this.lastFromRing.visible = false;
      this.lastToRing.visible = false;
      return;
    }
    this._placeOnBoardY(this.lastFromRing, move.from);
    this._placeOnBoardY(this.lastToRing, move.to);
    this.lastFromRing.visible = true;
    this.lastToRing.visible = true;
  }

  setCheck(cell) {
    if (cell == null) {
      this.checkRing.visible = false;
    } else {
      this._placeOnBoardY(this.checkRing, cell);
      this.checkRing.visible = true;
    }
  }

  // =========================================================================
  // 选择/移动交互
  // =========================================================================

  _screenToRay(clientX, clientY) {
    const rect = this.canvas.getBoundingClientRect();
    const ndc = new THREE.Vector2(
      ((clientX - rect.left) / rect.width) * 2 - 1,
      -((clientY - rect.top) / rect.height) * 2 + 1,
    );
    this.raycaster.setFromCamera(ndc, this.camera);
    return this.raycaster.ray;
  }

  /** 返回点击处的棋盘格与棋子 id；点在棋盘外返回 null */
  pickCell(clientX, clientY) {
    const ray = this._screenToRay(clientX, clientY);
    const groups = [...this.pieceMeshes.values()];
    const hits = this.raycaster.intersectObjects(groups, true);
    if (hits.length > 0) {
      let obj = hits[0].object;
      while (obj && !obj.userData?.pieceId) obj = obj.parent;
      if (obj) {
        // 命中的是棋子组里的网格（body/top），棋盘格坐标保存在棋子组上
        const group = this.pieceMeshes.get(obj.userData.pieceId);
        return {
          cell: group ? group.userData.cell : null,
          pieceId: obj.userData.pieceId,
        };
      }
    }
    const point = new THREE.Vector3();
    if (!ray.intersectPlane(this.pickPlane, point)) return null;
    const cx = this.viewFlip ? Math.round(4 - point.x / CELL) : Math.round(point.x / CELL + 4);
    const cy = this.viewFlip ? Math.round(point.z / CELL + 4.5) : Math.round(4.5 - point.z / CELL);
    if (cx < 0 || cx > 8 || cy < 0 || cy > 9) return null;
    return { cell: cy * 9 + cx, pieceId: null };
  }

  screenOfCell(cell) {
    const v = this._cellToWorld(cell, new THREE.Vector3());
    v.y = PIECE_BASE_Y + this.boardOffsetY + 0.14;
    v.project(this.camera);
    return { x: (v.x * 0.5 + 0.5) * this.width, y: (-v.y * 0.5 + 0.5) * this.height };
  }

  projectPoint(x, y, z) {
    const v = new THREE.Vector3(x, y, z).project(this.camera);
    return { x: (v.x * 0.5 + 0.5) * this.width, y: (-v.y * 0.5 + 0.5) * this.height, depth: v.z };
  }

  /** 返回到棋子当前位置的屏幕坐标（用于自动化测试的稳妥点击） */
  screenOfPiece(id) {
    const group = this.pieceMeshes.get(id);
    if (!group) return null;
    const v = group.position.clone();
    v.y += 0.16;
    v.project(this.camera);
    return { x: (v.x * 0.5 + 0.5) * this.width, y: (-v.y * 0.5 + 0.5) * this.height };
  }

  orbitBy(dx, dy) {
    if (this.mode !== 'game') return;
    this.camGoal.yaw = THREE.MathUtils.clamp(this.camGoal.yaw - dx * 0.0032, -0.48, 0.48);
    this.camGoal.pitch = THREE.MathUtils.clamp(this.camGoal.pitch + dy * 0.0024, 0.43, 0.98);
  }

  zoomBy(delta) {
    if (this.mode !== 'game') return;
    const compact = window.innerWidth <= 900;
    const maxDist = compact ? 46 : 23.5;
    this.camGoal.dist = THREE.MathUtils.clamp(this.camGoal.dist + delta * 0.012, 13.6, maxDist);
    if (compact) this.camGoal.targetY = this._compactTargetY(this.camGoal.dist);
    else this._refreshGameTargetX();
  }

  /** QA：放慢特效时间，便于逐帧截图检查动作 */
  setDebugTimeScale(scale) {
    this.debugTimeScale = Math.max(0.05, Math.min(1, scale));
  }

  setPointer(nx, ny) {
    this.pointer.set(nx, ny);
  }

  /** 棋盘格 → 世界坐标；执黑时整体旋转 180°，让黑方在近端 */
  _cellToWorld(cell, target = new THREE.Vector3()) {
    return cellToWorld(cell, target, this.viewFlip);
  }

  /**
   * 立体棋子的静止朝向：双方棋子相向而立，红方朝黑方、黑方朝红方。
   * 执黑视角翻转时再整体加 180°，保证近端一方同样面向对手而不是面向镜头。
   * 底座上的汉字徽章不随 visual 旋转，始终正向朝向玩家。
   */
  _pieceRestYaw(side) {
    const base = side === RED ? Math.PI : 0;
    const yaw = base + (this.viewFlip ? Math.PI : 0);
    return Math.atan2(Math.sin(yaw), Math.cos(yaw));
  }

  /**
   * 切换玩家执子方：
   * - 红方视角：红方在近端；
   * - 黑方视角：棋盘与格点坐标旋转 180°，黑方在近端；
   * - 棋子徽章始终面向玩家，立体造型始终朝向对手。
   */
  setPlayerSide(side) {
    const flip = side === BLACK;
    this.playerSide = side;
    this.viewFlip = flip;
    // 棋盘保持面向镜头，不旋转也不翻转纹理；河界文字在双方视角下都保持正读。
    // 黑方视角只通过 viewFlip 翻转格点坐标映射，让黑方位于近端。
    for (const group of this.pieceMeshes.values()) {
      const rig = group.userData.rig;
      if (!rig) continue;
      rig.restYaw = this._pieceRestYaw(group.userData.side);
      if (!rig.busy) rig.visual.rotation.y = rig.restYaw;
    }
    this.clearSelection();
    this.setHover(null, null);
    if (this.lastFromRing) this.lastFromRing.visible = false;
    if (this.lastToRing) this.lastToRing.visible = false;
    if (this.checkRing) this.checkRing.visible = false;
  }

  setViewMode(mode) {
    this.mode = mode;
    if (mode === 'title') {
      this.camGoal = { yaw: 0.14, pitch: 0.16, dist: 20.5, targetX: 0, targetY: 2.7, targetZ: -1.0 };
    } else {
      this.camGoal = { yaw: 0, pitch: 0.69, dist: 18.5, targetX: 0, targetY: 0.82, targetZ: -0.15 };
      this._applyGameFraming();
    }
  }

  _gameTargetX(dist = this.camGoal.dist) {
    const w = window.innerWidth;
    const h = window.innerHeight;
    if (w <= 900) return 0;
    const panel = w > 1180 ? 360 : w > 1020 ? 328 : 300;
    const halfFov = THREE.MathUtils.degToRad(this.camera.fov) / 2;
    return (panel * 0.5) * (2 * dist * Math.tan(halfFov)) / h;
  }

  /** 竖屏或窄屏时自动拉远镜头，并把棋盘抬到底部面板上方 */
  _compactTargetY(dist) {
    const h = Math.max(1, window.innerHeight);
    const halfFov = THREE.MathUtils.degToRad(this.camera.fov) / 2;
    const panelHeight = Math.min(0.36 * h, 154);
    const shiftPx = panelHeight * 0.5;
    return 0.8 - (shiftPx / (h * 0.5)) * dist * Math.tan(halfFov);
  }

  _applyGameFraming() {
    const w = window.innerWidth;
    const h = Math.max(1, window.innerHeight);
    const halfFov = THREE.MathUtils.degToRad(this.camera.fov) / 2;
    this.camGoal.yaw = 0;
    this.camGoal.pitch = 0.69;
    this.camGoal.targetZ = -0.15;
    if (w <= 900) {
      const aspect = w / h;
      // 棋盘前沿离镜头更近，需要把透视放大也计入安全距离
      const fit = Math.max(19.4, Math.min(44, 5.9 / (Math.tan(halfFov) * Math.max(0.3, aspect)) + 4.8));
      this.camGoal.dist = fit;
      this.camGoal.targetX = 0;
      this.camGoal.targetY = this._compactTargetY(fit);
    } else {
      this.camGoal.dist = 18.5;
      this.camGoal.targetX = 0;
      this.camGoal.targetY = 0.82;
      this._refreshGameTargetX();
    }
  }

  _refreshGameTargetX() {
    if (this.mode === 'game') this.camGoal.targetX = this._gameTargetX(this.camGoal.dist);
  }

  _applyCameraImmediate() {
    const c = this.cam;
    const cy = Math.cos(c.pitch);
    this.camera.position.set(
      c.targetX + Math.sin(c.yaw) * cy * c.dist,
      c.targetY + Math.sin(c.pitch) * c.dist,
      c.targetZ + Math.cos(c.yaw) * cy * c.dist,
    );
    this.camera.lookAt(c.targetX, c.targetY, c.targetZ);
  }

  // =========================================================================
  // 动画：移动、吃子、烟花
  // =========================================================================

  addShake(amount) {
    this.shake = Math.min(0.42, this.shake + amount);
  }

  /** 命中瞬间镜头前推，再缓慢弹回 */
  addZoomKick(amount) {
    this.zoomKick = Math.min(1.6, this.zoomKick + amount);
  }

  _addEffect(effect) {
    this.effects.push(effect);
  }

  _delayed(delay, fn) {
    let t = -delay;
    this._addEffect({
      update(dt) {
        t += dt;
        if (t >= 0) {
          fn();
          return false;
        }
        return true;
      },
    });
  }

  _makeParticles(count, blending = THREE.AdditiveBlending) {
    const geometry = new THREE.BufferGeometry();
    const pos = new Float32Array(count * 3);
    const color = new Float32Array(count * 3);
    const size = new Float32Array(count);
    const alpha = new Float32Array(count);
    geometry.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geometry.setAttribute('aColor', new THREE.BufferAttribute(color, 3));
    geometry.setAttribute('aSize', new THREE.BufferAttribute(size, 1));
    geometry.setAttribute('aAlpha', new THREE.BufferAttribute(alpha, 1));
    const material = new THREE.ShaderMaterial({
      uniforms: { uPixelRatio: { value: this.pixelRatio } },
      vertexShader: POINT_VERTEX,
      fragmentShader: POINT_FRAGMENT,
      transparent: true,
      depthWrite: false,
      blending,
    });
    const points = new THREE.Points(geometry, material);
    points.frustumCulled = false;
    this.arena.add(points);
    this.pointMaterials.push(material);
    return { geometry, material, points, pos, color, size, alpha };
  }

  _spawnTrail(position, side, strong = false) {
    const baseScale = strong ? 0.95 : 0.55;
    const baseOpacity = strong ? 0.58 : 0.34;
    const duration = strong ? 0.46 : 0.34;
    const material = new THREE.SpriteMaterial({
      map: this.glowTexture,
      color: side === RED ? (strong ? 0xffa040 : 0xffb45e) : (strong ? 0x7fe6ff : 0x7fd5ff),
      transparent: true,
      opacity: baseOpacity,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      toneMapped: false,
    });
    const sprite = new THREE.Sprite(material);
    sprite.position.copy(position);
    sprite.scale.set(baseScale, baseScale, 1);
    this.arena.add(sprite);
    let age = 0;
    this._addEffect({
      update: (dt) => {
        age += dt;
        const u = age / duration;
        if (u >= 1) return false;
        sprite.material.opacity = baseOpacity * (1 - u);
        sprite.scale.setScalar(baseScale + u * baseScale * 0.55);
        sprite.position.y += dt * 0.18;
        return true;
      },
      dispose: () => {
        this.arena.remove(sprite);
        sprite.material.dispose();
      },
    });
  }

  _addRipple(cell, color, maxScale = 1.8, duration = 0.45, opacity = 0.5) {
    const material = new THREE.MeshBasicMaterial({
      color,
      transparent: true,
      opacity,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
      toneMapped: false,
    });
    const mesh = new THREE.Mesh(this.hlGeo.wave, material);
    mesh.rotation.x = -Math.PI / 2;
    this._cellToWorld(cell, mesh.position);
    mesh.position.y = MARKER_Y + this.boardOffsetY + 0.015;
    mesh.renderOrder = 5;
    mesh.scale.setScalar(0.2);
    this.arena.add(mesh);
    let age = 0;
    this._addEffect({
      update: (dt) => {
        age += dt;
        const u = age / duration;
        if (u >= 1) return false;
        const e = 1 - Math.pow(1 - u, 3);
        mesh.scale.setScalar(0.2 + (maxScale - 0.2) * e);
        mesh.material.opacity = opacity * (1 - u);
        return true;
      },
      dispose: () => {
        this.arena.remove(mesh);
        mesh.material.dispose();
      },
    });
  }

  /** 吃子后留在棋盘上的焦痕，几秒后淡去 */
  _addScorch(cell, victimSide) {
    if (cell == null) return;
    const material = new THREE.MeshBasicMaterial({
      map: this.scorchTexture,
      transparent: true,
      opacity: 0.9,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const mesh = new THREE.Mesh(new THREE.CircleGeometry(0.64, 32), material);
    mesh.rotation.x = -Math.PI / 2;
    mesh.rotation.z = rand(0, Math.PI * 2);
    this._cellToWorld(cell, mesh.position);
    mesh.position.y = BOARD_TOP_Y + this.boardOffsetY - 0.0005;
    mesh.renderOrder = 1;
    this.arena.add(mesh);
    let age = 0;
    const life = 6.5;
    this._addEffect({
      update: (dt) => {
        age += dt;
        if (age >= life) return false;
        const u = age / life;
        material.opacity = 0.9 * (u < 0.55 ? 1 : 1 - (u - 0.55) / 0.45);
        return true;
      },
      dispose: () => {
        this.arena.remove(mesh);
        mesh.geometry.dispose();
        material.dispose();
      },
    });
  }

  /** 将军瞬间的红色冲击波与火星 */
  checkBurst(cell) {
    if (cell == null) return;
    const pos = new THREE.Vector3();
    this._cellToWorld(cell, pos);
    pos.y = PIECE_BASE_Y + this.boardOffsetY + 0.35;
    this._addWave(cell, 0xff3a22, { maxScale: 4.8, duration: 0.72, opacity: 0.32, soft: true });
    this._addParticleBurst(pos, {
      colors: [0xff3a22, 0xff8a3a, 0xffd27a, 0xfff0c8],
      count: 28, speed: 3.0, gravity: 2.6, size: [0.05, 0.15], life: [0.4, 1.05], soft: true,
    });
    this.addShake(0.16);
    this.addZoomKick(0.28);
  }

  _addParticleBurst(pos, { colors, count = 80, speed = 3.4, gravity = 5.5, size = [0.06, 0.16], life = [0.5, 1.25], drag = 0.984, delay = 0, soft = false }) {
    const cloud = this._makeParticles(count, soft ? THREE.NormalBlending : THREE.AdditiveBlending);
    const parts = new Array(count);
    const c = colors.map((hex) => new THREE.Color(hex));
    for (let i = 0; i < count; i += 1) {
      const theta = Math.random() * Math.PI * 2;
      const phi = Math.acos(rand(-0.15, 1)); // 略微偏上
      const sp = rand(0.5, 1) * speed;
      const vx = Math.sin(phi) * Math.cos(theta) * sp;
      const vz = Math.sin(phi) * Math.sin(theta) * sp;
      const vy = Math.cos(phi) * sp + rand(0.3, 1.4);
      const col = c[Math.floor(Math.random() * c.length)];
      const brightness = soft ? rand(0.5, 0.9) : rand(0.75, 1.35);
      parts[i] = {
        x: pos.x + rand(-0.12, 0.12), y: pos.y + rand(-0.1, 0.12), z: pos.z + rand(-0.12, 0.12),
        vx, vy, vz, age: 0, life: rand(life[0], life[1]), size: rand(size[0], size[1]),
        r: col.r * brightness, g: col.g * brightness, b: col.b * brightness,
      };
    }
    let t = -delay;
    let started = false;
    this._addEffect({
      update: (dt) => {
        t += dt;
        if (t < 0) return true;
        if (!started) {
          started = true;
          // 开始时已经过了 delay，交还给粒子初始化
          for (let i = 0; i < count; i += 1) {
            cloud.pos[i * 3] = parts[i].x;
            cloud.pos[i * 3 + 1] = parts[i].y;
            cloud.pos[i * 3 + 2] = parts[i].z;
            cloud.color[i * 3] = parts[i].r;
            cloud.color[i * 3 + 1] = parts[i].g;
            cloud.color[i * 3 + 2] = parts[i].b;
            cloud.size[i] = parts[i].size;
            cloud.alpha[i] = 0;
          }
        }
        let alive = false;
        const step = Math.min(dt, 0.05);
        for (let i = 0; i < count; i += 1) {
          const p = parts[i];
          if (p.age >= p.life) {
            cloud.alpha[i] = 0;
            continue;
          }
          alive = true;
          p.age += step;
          p.vy -= gravity * step;
          p.vx *= drag;
          p.vz *= drag;
          p.x += p.vx * step;
          p.y += p.vy * step;
          p.z += p.vz * step;
          if (p.y < this.boardOffsetY + BOARD_TOP_Y + 0.03) {
            p.y = this.boardOffsetY + BOARD_TOP_Y + 0.03;
            p.vy *= -0.32;
            p.vx *= 0.7;
            p.vz *= 0.7;
          }
          const u = p.age / p.life;
          cloud.pos[i * 3] = p.x;
          cloud.pos[i * 3 + 1] = p.y;
          cloud.pos[i * 3 + 2] = p.z;
          cloud.alpha[i] = Math.min(1, p.age * 10) * Math.pow(1 - u, 1.5);
          cloud.size[i] = p.size * (1 - u * 0.45);
        }
        cloud.geometry.attributes.position.needsUpdate = true;
        cloud.geometry.attributes.aColor.needsUpdate = true;
        cloud.geometry.attributes.aSize.needsUpdate = true;
        cloud.geometry.attributes.aAlpha.needsUpdate = true;
        return alive;
      },
      dispose: () => {
        this.arena.remove(cloud.points);
        cloud.geometry.dispose();
        cloud.material.dispose();
        const idx = this.pointMaterials.indexOf(cloud.material);
        if (idx >= 0) this.pointMaterials.splice(idx, 1);
      },
    });
  }

  _addWave(cell, color, { maxScale = 8, duration = 0.65, opacity = 0.8, soft = false } = {}) {
    const material = new THREE.MeshBasicMaterial({
      color,
      transparent: true,
      opacity,
      blending: soft ? THREE.NormalBlending : THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
      toneMapped: false,
    });
    const mesh = new THREE.Mesh(this.hlGeo.wave, material);
    mesh.rotation.x = -Math.PI / 2;
    this._cellToWorld(cell, mesh.position);
    mesh.position.y = PIECE_BASE_Y + this.boardOffsetY + 0.02;
    mesh.renderOrder = 5;
    this.arena.add(mesh);
    let age = 0;
    this._addEffect({
      update: (dt) => {
        age += dt;
        const u = age / duration;
        if (u >= 1) return false;
        const e = 1 - Math.pow(1 - u, 3);
        mesh.scale.setScalar(0.4 + (maxScale - 0.4) * e);
        mesh.material.opacity = opacity * Math.pow(1 - u, 1.8);
        return true;
      },
      dispose: () => {
        this.arena.remove(mesh);
        mesh.material.dispose();
      },
    });
  }

  _addDebris(pos, victimSide, { count = 9, power = 2.6 } = {}) {
    const group = new THREE.Group();
    const material = this.modelKit.mats[victimSide]?.body ?? this.modelKit.mats[BLACK].body;
    const shards = [];
    for (let i = 0; i < count; i += 1) {
      const mesh = new THREE.Mesh(this.debrisGeometry, material);
      mesh.position.copy(pos);
      const s = rand(0.055, 0.13);
      mesh.scale.set(s * rand(0.7, 1.5), s * rand(0.5, 1.1), s * rand(0.7, 1.5));
      mesh.rotation.set(rand(0, 3), rand(0, 3), rand(0, 3));
      group.add(mesh);
      const angle = Math.random() * Math.PI * 2;
      const speed = rand(0.8, power);
      shards.push({
        mesh,
        vx: Math.cos(angle) * speed,
        vy: rand(1.4, 3.6),
        vz: Math.sin(angle) * speed,
        rx: rand(-9, 9), ry: rand(-9, 9), rz: rand(-9, 9),
        age: 0, life: rand(0.8, 1.35), scale: mesh.scale.clone(),
      });
    }
    this.arena.add(group);
    let age = 0;
    this._addEffect({
      update: (dt) => {
        age += dt;
        let alive = false;
        const step = Math.min(dt, 0.05);
        for (const s of shards) {
          if (s.age >= s.life) {
            s.mesh.visible = false;
            continue;
          }
          alive = true;
          s.age += step;
          s.vy -= 8.5 * step;
          s.mesh.position.x += s.vx * step;
          s.mesh.position.y += s.vy * step;
          s.mesh.position.z += s.vz * step;
          const floor = this.boardOffsetY + BOARD_TOP_Y + 0.05;
          if (s.mesh.position.y < floor) {
            s.mesh.position.y = floor;
            s.vy *= -0.35;
            s.vx *= 0.6;
            s.vz *= 0.6;
          }
          s.mesh.rotation.x += s.rx * step;
          s.mesh.rotation.y += s.ry * step;
          s.mesh.rotation.z += s.rz * step;
          const u = s.age / s.life;
          if (u > 0.72) {
            const k = 1 - (u - 0.72) / 0.28;
            s.mesh.scale.set(s.scale.x * k, s.scale.y * k, s.scale.z * k);
          }
        }
        return alive;
      },
      dispose: () => {
        this.arena.remove(group);
      },
    });
  }

  _detachPieceGroup(id) {
    const group = this.pieceMeshes.get(id);
    if (!group) return null;
    this.pieceMeshes.delete(id);
    group.userData.moving = true;
    if (group.userData.rig) group.userData.rig.busy = true;
    return group;
  }

  /** 在指定位置生成碎片爆发（用于被击飞棋子落地、或被炮火直接命中） */
  _spawnShatterAt(pos, victimSide, { beam = true, scale = 1, waveCell = null, light = 88 } = {}) {
    this._addDebris(pos, victimSide, { count: Math.round(11 * scale), power: 3.0 });
    this._addDust(pos, 0xcbb9a2, 4);
    this.addShake(0.2 * scale);
    this.addZoomKick(0.5 * scale);
  }

  _addDust(pos, color = 0xffc79a, count = 4) {
    const puffs = [];
    for (let i = 0; i < count; i += 1) {
      const mat = new THREE.SpriteMaterial({
        map: this.smokeTexture,
        color,
        transparent: true,
        opacity: 0.2,
        depthWrite: false,
        fog: false,
      });
      const sprite = new THREE.Sprite(mat);
      sprite.position.set(
        pos.x + rand(-0.18, 0.18),
        pos.y + rand(-0.04, 0.12),
        pos.z + rand(-0.18, 0.18),
      );
      sprite.scale.setScalar(rand(0.368, 0.546));
      this.arena.add(sprite);
      puffs.push({
        sprite,
        age: 0,
        life: rand(0.45, 0.85),
        vx: rand(-0.5, 0.5),
        vy: rand(0.22, 0.62),
        vz: rand(-0.5, 0.5),
        start: rand(0.35, 0.5),
        end: rand(0.85, 1.25),
        opacity: rand(0.1, 0.19),
      });
    }
    this._addEffect({
      update: (dt) => {
        let alive = false;
        for (const puff of puffs) {
          if (puff.age >= puff.life) {
            puff.sprite.visible = false;
            continue;
          }
          alive = true;
          puff.age += dt;
          puff.sprite.position.x += puff.vx * dt;
          puff.sprite.position.y += puff.vy * dt;
          puff.sprite.position.z += puff.vz * dt;
          const u = Math.min(1, puff.age / puff.life);
          const s = lerp(puff.start, puff.end, 1 - Math.pow(1 - u, 2));
          puff.sprite.scale.set(s, s * 0.85, 1);
          puff.sprite.material.opacity = puff.opacity * Math.pow(1 - u, 1.3);
        }
        return alive;
      },
      dispose: () => {
        for (const puff of puffs) {
          this.arena.remove(puff.sprite);
          puff.sprite.material.dispose();
        }
      },
    });
  }

  /** 刀光/踢击的月牙斩痕 */
  _addSlashArc(pos, yaw, color, { radius = 1.0, duration = 0.28, arc = Math.PI * 1.15, soft = false } = {}) {
    const geometry = new THREE.RingGeometry(0.5, 0.64, 36, 1, 0, arc);
    const material = new THREE.MeshBasicMaterial({
      color,
      transparent: true,
      opacity: soft ? 0.34 : 0.92,
      blending: soft ? THREE.NormalBlending : THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
      toneMapped: false,
    });
    const pivot = new THREE.Group();
    pivot.position.copy(pos);
    pivot.rotation.y = yaw;
    pivot.rotation.z = 0.24;
    const mesh = new THREE.Mesh(geometry, material);
    mesh.rotation.x = -Math.PI / 2;
    mesh.rotation.z = -arc * 0.5;
    mesh.renderOrder = 5;
    pivot.add(mesh);
    this.arena.add(pivot);
    let age = 0;
    this._addEffect({
      update: (dt) => {
        age += dt;
        const u = age / duration;
        if (u >= 1) return false;
        const e = 1 - Math.pow(1 - u, 2.2);
        pivot.rotation.y = yaw + (u - 0.5) * 1.5;
        mesh.scale.setScalar(radius * (0.65 + e * 0.65));
        material.opacity = (soft ? 0.34 : 0.92) * Math.pow(1 - u, 1.25);
        return true;
      },
      dispose: () => {
        this.arena.remove(pivot);
        geometry.dispose();
        material.dispose();
      },
    });
  }

  /** 近战吃子命中瞬间，按进攻棋子类型播放不同的打击特效 */
  _spawnBattleImpact(type, side, cell, pos, dirX, dirZ) {
    switch (type) {
      case 'horse':
        this._addDust(pos, 0xffc08a, 3);
        break;
      case 'rook':
        this._addDust(pos, 0xf0b98a, 6);
        break;
      case 'elephant':
        this._addDust(pos, 0xe5c09c, 7);
        break;
      case 'pawn':
        this._addDust(pos, 0xffd2a4, 2);
        break;
      case 'king':
        this._addDust(pos, 0xffcf9c, 4);
        break;
      case 'advisor':
        this._addDust(pos, 0xffd2a4, 2);
        break;
      default:
        this._addDust(pos, 0xffd2a4, 2);
        break;
    }
  }

  /** 被击飞的棋子：整枚棋子翻滚、落地后再碎裂，而不是原地消失 */
  _launchVictim(victimGroup, dirX, dirZ, { side, speed = 2.4, lift = 3.2, burstAtEnd = true, endScale = 0.92 } = {}) {
    const victimSide = side ?? victimGroup.userData.side ?? BLACK;
    const dx = Math.hypot(dirX, dirZ) > 0.001 ? dirX : rand(-0.4, 0.4);
    const dz = Math.hypot(dirX, dirZ) > 0.001 ? dirZ : 1;
    const len = Math.hypot(dx, dz) || 1;
    const vx = (dx / len) * speed + rand(-0.35, 0.35);
    const vz = (dz / len) * speed + rand(-0.35, 0.35);
    let vy = lift;
    const rx = rand(-7.5, 7.5);
    const ry = rand(-5.5, 5.5);
    const rz = rand(-7.5, 7.5);
    let age = 0;
    const life = 0.58;
    let trailTimer = 0;
    this._addEffect({
      update: (dt) => {
        age += dt;
        const step = Math.min(dt, 0.05);
        vy -= 10.5 * step;
        victimGroup.position.x += vx * step;
        victimGroup.position.y += vy * step;
        victimGroup.position.z += vz * step;
        victimGroup.rotation.x += rx * step;
        victimGroup.rotation.y += ry * step;
        victimGroup.rotation.z += rz * step;
        if (age >= life) {
          const land = victimGroup.position.clone();
          const boardY = this.boardOffsetY + BOARD_TOP_Y;
          land.y = Math.max(land.y, boardY + 0.22);
          this.arena.remove(victimGroup);
          if (burstAtEnd) {
            this._spawnShatterAt(land, victimSide, { beam: true, scale: endScale });
          } else {
            this._addDust(land, 0xcbb9a2, 3);
          }
          return false;
        }
        return true;
      },
      dispose: () => {
        this.arena.remove(victimGroup);
      },
    });
  }

  _addCannonShot(start, end, flight, side) {
    const accent = side === RED ? 0xffb45a : 0x8fe2ff;
    const ballGeo = new THREE.SphereGeometry(0.075, 12, 10);
    const ballMat = new THREE.MeshStandardMaterial({
      color: 0xffd9a0, emissive: 0xff7a20, emissiveIntensity: 0.7, metalness: 0.6, roughness: 0.3,
    });
    const ball = new THREE.Mesh(ballGeo, ballMat);
    const glowMat = new THREE.SpriteMaterial({
      map: this.glowTexture, color: accent, transparent: true, opacity: 0.28,
      depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false,
    });
    const glow = new THREE.Sprite(glowMat);
    glow.scale.setScalar(0.32);
    const group = new THREE.Group();
    group.add(ball, glow);
    group.position.copy(start);
    this.arena.add(group);
    let t = 0;
    let trailTimer = 0;
    let smokeTimer = 0;
    this._addEffect({
      update: (dt) => {
        t += dt;
        const u = Math.min(1, t / flight);
        const e = u < 0.5 ? 2 * u * u : 1 - Math.pow(-2 * u + 2, 2) / 2;
        group.position.set(
          lerp(start.x, end.x, e),
          lerp(start.y, end.y, e) + Math.sin(Math.PI * e) * 0.22,
          lerp(start.z, end.z, e),
        );
        smokeTimer += dt;
        if (smokeTimer > 0.085) {
          smokeTimer = 0;
          this._addDust(group.position, 0x8c837a, 1);
        }
        if (u >= 1) return false;
        return true;
      },
      dispose: () => {
        this.arena.remove(group);
        ballGeo.dispose();
        ballMat.dispose();
        glowMat.dispose();
      },
    });
  }

  _addCannonMuzzle(pos, side) {
    this._addDust(pos, 0x7e766f, 3);
  }

  _spawnCannonExplosion(pos, victimSide, cell, side) {
    this._addDebris(pos, victimSide, { count: 14, power: 3.3 });
    this._addDust(pos, 0xaa9a88, 8);
    this._addScorch(cell, victimSide);
    this.addShake(0.34);
    this.addZoomKick(0.8);
  }

  _finishMoveGroup(group, rig, to) {
    group.position.y = PIECE_BASE_Y + this.boardOffsetY;
    group.userData.moving = false;
    group.userData.cell = to;
    this.effectTimeScale = 1;
    if (rig) {
      rig.busy = false;
      resetPieceRig(rig, false);
    }
  }

  /**
   * 走出一步棋。返回的 Promise 在棋子的移动/攻击动作完成后 resolve。
   * 不同棋子有各自的移动姿态：马扬蹄、车冲锋、炮开火、兵刺击、帅仕挥剑、象跺地。
   */
  animateMove({ pieceId, from, to, captureId = null, captureSide = null, onImpact = null, onFire = null }) {
    this.clearSelection();
    this.setHover(null, null);
    return new Promise((resolve) => {
      const group = this.pieceMeshes.get(pieceId);
      if (!group) {
        resolve();
        return;
      }
      const rig = group.userData.rig;
      const type = group.userData.type;
      const side = group.userData.side;
      const fromPos = new THREE.Vector3();
      const toPos = new THREE.Vector3();
      this._cellToWorld(from, fromPos);
      this._cellToWorld(to, toPos);
      fromPos.y = PIECE_BASE_Y + this.boardOffsetY;
      toPos.y = fromPos.y;
      const dxWorld = toPos.x - fromPos.x;
      const dzWorld = toPos.z - fromPos.z;
      const distWorld = Math.hypot(dxWorld, dzWorld);
      const dirX = distWorld > 0.001 ? dxWorld / distWorld : 0;
      const dirZ = distWorld > 0.001 ? dzWorld / distWorld : 1;
      const yaw = Math.atan2(dirX, dirZ);
      const startYaw = rig ? rig.visual.rotation.y : 0;
      const deltaYaw = ((yaw - startYaw + Math.PI * 3) % (Math.PI * 2)) - Math.PI;
      const victimGroup = captureId ? this.pieceMeshes.get(captureId) : null;
      const victimSide = victimGroup?.userData.side ?? captureSide ?? BLACK;
      const impactPos = new THREE.Vector3(toPos.x, toPos.y + 0.32, toPos.z);

      // 炮的吃子：先在原地开炮，炮弹命中后再滑行到目标格
      if (type === 'cannon' && captureId && rig) {
        this._runCannonCapture({
          group, rig, side, fromPos, toPos, toCell: to, yaw, victimGroup, victimSide, victimId: captureId,
          dirX, dirZ, onImpact, onFire, resolve,
        });
        return;
      }

      const profile = {
        horse: { duration: 0.4, arc: 0.34 },
        rook: { duration: 0.37, arc: 0.12 },
        cannon: { duration: 0.4, arc: 0.18 },
        elephant: { duration: 0.43, arc: 0.14 },
        advisor: { duration: 0.38, arc: 0.2 },
        king: { duration: 0.38, arc: 0.18 },
        pawn: { duration: 0.33, arc: 0.12 },
      }[type] || { duration: 0.38, arc: 0.18 };
      const distCells = distWorld / CELL;
      const duration = profile.duration + Math.min(0.2, distCells * 0.018) + (captureId ? 0.03 : 0);
      const arc = profile.arc + Math.min(0.12, distCells * 0.012);
      const isCapture = Boolean(captureId);
      let t = 0;
      let trailTimer = 0;
      let impacted = false;
      let holding = 0;
      let resolved = false;

      group.userData.moving = true;
      if (rig) {
        rig.busy = true;
        resetPieceRig(rig, false);
        rig.visual.rotation.y = startYaw;
      }
      if (type === 'horse' || type === 'rook' || type === 'elephant' || type === 'king') {
        this._addDust(
          new THREE.Vector3(fromPos.x, fromPos.y + 0.06, fromPos.z),
          0xd9b48a,
          type === 'elephant' ? 4 : 2,
        );
      }
      if (isCapture) this.effectTimeScale = 0.62;

      const finish = () => {
        if (resolved) return;
        resolved = true;
        this._finishMoveGroup(group, rig, to);
        resolve();
      };

      this._addEffect({
        update: (dt) => {
          if (!impacted) {
            t += dt;
            const u = Math.min(1, t / duration);
            const e = u < 0.5 ? 4 * u * u * u : 1 - Math.pow(-2 * u + 2, 3) / 2;
            group.position.x = fromPos.x + dxWorld * e;
            group.position.z = fromPos.z + dzWorld * e;
            group.position.y = fromPos.y + Math.sin(Math.PI * e) * arc;
            if (rig) {
              rig.visual.rotation.y = startYaw + deltaYaw * (isCapture ? smoothstep(0.05, 0.8, u) : e);
              if (isCapture) applyCapturePose(rig, u, dt);
              else applyTravelPose(rig, u, dt);
            }
            if (!isCapture) {
              trailTimer += dt;
              if (trailTimer > 0.042) {
                trailTimer = 0;
                const p = group.position.clone();
                p.y += 0.04;
                this._spawnTrail(p, side, false);
              }
            }
            if (u >= 1) {
              group.position.set(toPos.x, fromPos.y, toPos.z);
              impacted = true;
              if (isCapture) {
                const detached = this._detachPieceGroup(captureId);
                if (detached) {
                  const power = type === 'elephant' ? 3.3 : type === 'pawn' ? 2.6 : type === 'king' ? 3.0 : 2.9;
                  this._launchVictim(detached, dirX, dirZ, {
                    speed: power,
                    lift: 3.65,
                    burstAtEnd: true,
                    endScale: type === 'elephant' || type === 'king' ? 1.05 : 0.92,
                    side: victimSide,
                  });
                } else {
                  this._spawnShatterAt(impactPos, victimSide, { beam: true, scale: 0.92, waveCell: to });
                }
                this._spawnBattleImpact(type, side, to, impactPos, dirX, dirZ);
                this._addScorch(to, victimSide);
                this.addShake(0.08);
                this.addZoomKick(0.55);
                onImpact?.('capture');
                if (rig) applyCapturePose(rig, 1, dt);
                holding = 0.58;
              } else {
                this._addRipple(to, 0xffd9a1, 1.9, 0.45, 0.38);
                onImpact?.('move');
                finish();
                return false;
              }
            }
            return true;
          }
          holding -= dt;
          if (rig) applyCapturePose(rig, 1, dt);
          if (holding <= 0) {
            finish();
            return false;
          }
          return true;
        },
        dispose: () => {
          if (!resolved) finish();
        },
      });
    });
  }

  _runCannonCapture({ group, rig, side, fromPos, toPos, toCell, yaw, victimId, victimGroup, victimSide, dirX, dirZ, onImpact, onFire, resolve }) {
    group.userData.moving = true;
    rig.busy = true;
    resetPieceRig(rig, false);
    this.effectTimeScale = 0.62;
    rig.visual.rotation.y = yaw;
    group.position.set(fromPos.x, fromPos.y, fromPos.z);
    this.arena.updateMatrixWorld(true);
    const muzzlePos = new THREE.Vector3();
    rig.muzzle.getWorldPosition(muzzlePos);
    const distWorld = Math.hypot(toPos.x - fromPos.x, toPos.z - fromPos.z);
    const flight = 0.38 + Math.min(0.2, distWorld * 0.02);
    const moveStart = flight * 0.58;
    const arriveAt = flight + 0.22;
    const total = Math.max(arriveAt + 0.06, flight + 0.58);
    const endPoint = new THREE.Vector3(toPos.x, toPos.y + 0.3, toPos.z);
    this._addCannonMuzzle(muzzlePos, side);
    this._addCannonShot(muzzlePos, endPoint, flight, side);
    onFire?.('cannon');
    let t = 0;
    let impacted = false;
    let resolved = false;

    const finish = () => {
      if (resolved) return;
      resolved = true;
      group.position.set(toPos.x, fromPos.y, toPos.z);
      this._finishMoveGroup(group, rig, toCell);
      resolve();
    };

    this._addEffect({
      update: (dt) => {
        t += dt;
        const p = Math.min(1, t / total);
        applyCannonPose(rig, p, dt);
        rig.visual.rotation.y = yaw;
        if (t >= moveStart) {
          const mu = Math.min(1, (t - moveStart) / (arriveAt - moveStart));
          const e = mu < 0.5 ? 4 * mu * mu * mu : 1 - Math.pow(-2 * mu + 2, 3) / 2;
          group.position.x = fromPos.x + (toPos.x - fromPos.x) * e;
          group.position.z = fromPos.z + (toPos.z - fromPos.z) * e;
          group.position.y = fromPos.y + Math.sin(Math.PI * e) * 0.2;
        }
        if (!impacted && t >= flight) {
          impacted = true;
          const detached = this._detachPieceGroup(victimId);
          this._spawnCannonExplosion(endPoint, victimSide, toCell, side);
          if (detached) {
            this._launchVictim(detached, dirX, dirZ, {
              speed: 3.1, lift: 3.5, burstAtEnd: false, side: victimSide,
            });
          } else {
            this._spawnShatterAt(endPoint, victimSide, { beam: false, scale: 0.85 });
          }
          onImpact?.('capture');
        }
        if (t >= total) {
          finish();
          return false;
        }
        return true;
      },
      dispose: () => {
        if (!resolved) finish();
      },
    });
  }

  victoryShow(side) {
    const primary = side === RED ? 0xff5a2e : 0x6fdcff;
    const secondary = side === RED ? 0xffc66a : 0xcfefff;
    for (let i = 0; i < 6; i += 1) {
      const delay = 0.12 + i * 0.22;
      const x = rand(-5.5, 5.5);
      const z = rand(-5.0, 4.4);
      const y = rand(2.4, 4.6);
      this._delayed(delay, () => {
        const pos = new THREE.Vector3(x, this.boardOffsetY + y, z);
        this._addParticleBurst(pos, {
          colors: [primary, secondary, 0xfff2cc], count: 60, speed: 4.2,
          gravity: 3.4, size: [0.07, 0.19], life: [0.8, 1.7], drag: 0.975, soft: true,
        });
        this.addShake(0.08);
      });
    }
  }

  resetEffects() {
    for (const effect of this.effects) effect.dispose?.();
    this.effects = [];
    this.shake = 0;
    this.moving = false;
    this.effectTimeScale = 1;
    this.zoomKick = 0;
  }

  // =========================================================================
  // 环境粒子：火焰、飞灰、薄雾
  // =========================================================================

  _buildAmbientParticles() {
    // 火盆火焰粒子
    const perBrazier = 82;
    const fireCount = this.braziers.length * perBrazier;
    this.fireCloud = this._makeParticles(fireCount);
    this.fireState = {
      count: fireCount, perBrazier,
      age: new Float32Array(fireCount),
      life: new Float32Array(fireCount),
      vx: new Float32Array(fireCount),
      vy: new Float32Array(fireCount),
      vz: new Float32Array(fireCount),
      phase: new Float32Array(fireCount),
      baseSize: new Float32Array(fireCount),
    };
    for (let i = 0; i < fireCount; i += 1) this._respawnFire(i, true);

    // 空中飞灰
    const emberCount = 340;
    this.emberCloud = this._makeParticles(emberCount);
    this.emberState = {
      count: emberCount,
      ox: new Float32Array(emberCount), oy: new Float32Array(emberCount), oz: new Float32Array(emberCount),
      vy: new Float32Array(emberCount), phase: new Float32Array(emberCount),
      age: new Float32Array(emberCount), life: new Float32Array(emberCount),
      size: new Float32Array(emberCount), r: new Float32Array(emberCount),
      g: new Float32Array(emberCount), b: new Float32Array(emberCount),
    };
    for (let i = 0; i < emberCount; i += 1) this._respawnEmber(i, true);
    for (let i = 0; i < emberCount; i += 1) {
      const s = this.emberState;
      const e = this.emberCloud;
      s.age[i] = Math.random() * s.life[i];
      e.alpha[i] = 0;
      e.size[i] = s.size[i];
      e.color[i * 3] = s.r[i];
      e.color[i * 3 + 1] = s.g[i];
      e.color[i * 3 + 2] = s.b[i];
    }

    // 飘落的战场灰烬
    const ashCount = 170;
    this.ashCloud = this._makeParticles(ashCount);
    this.ashState = {
      count: ashCount,
      ox: new Float32Array(ashCount), oy: new Float32Array(ashCount), oz: new Float32Array(ashCount),
      vx: new Float32Array(ashCount), vy: new Float32Array(ashCount), vz: new Float32Array(ashCount),
      phase: new Float32Array(ashCount), age: new Float32Array(ashCount), life: new Float32Array(ashCount),
      size: new Float32Array(ashCount), r: new Float32Array(ashCount), g: new Float32Array(ashCount),
      b: new Float32Array(ashCount),
    };
    for (let i = 0; i < ashCount; i += 1) this._respawnAsh(i, true);
    this._buildSmokeDrift();
  }

  _respawnFire(i, initial = false) {
    const st = this.fireState;
    const b = this.braziers[Math.floor(i / st.perBrazier) % this.braziers.length];
    const yBase = this.brazierWorldY + 0.08;
    st.age[i] = 0;
    st.life[i] = rand(0.55, 1.0);
    st.vx[i] = rand(-0.16, 0.16);
    st.vy[i] = rand(0.72, 1.55);
    st.vz[i] = rand(-0.16, 0.16);
    st.phase[i] = Math.random() * Math.PI * 2;
    st.baseSize[i] = rand(0.075, 0.19);
    const cloud = this.fireCloud;
    const x = b.x + rand(-0.34, 0.34);
    const z = b.z + rand(-0.34, 0.34);
    cloud.pos[i * 3] = x;
    cloud.pos[i * 3 + 1] = yBase;
    cloud.pos[i * 3 + 2] = z;
    cloud.alpha[i] = initial ? 0 : 0;
    // 记录粒子初始位置在 ember 不用的地方：用 fireState 里额外数组
    st.ox = st.ox || new Float32Array(st.count);
    st.oy = st.oy || new Float32Array(st.count);
    st.oz = st.oz || new Float32Array(st.count);
    st.ox[i] = x;
    st.oy[i] = yBase;
    st.oz[i] = z;
  }

  _respawnEmber(i, initial = false) {
    const s = this.emberState;
    s.ox[i] = rand(-16, 16);
    s.oy[i] = rand(0.25, 5.8);
    s.oz[i] = rand(-13, 13);
    s.vy[i] = rand(0.09, 0.34);
    s.phase[i] = Math.random() * Math.PI * 2;
    s.age[i] = 0;
    s.life[i] = rand(4.5, 10);
    s.size[i] = rand(0.028, 0.085);
    const warm = rand(0, 1);
    s.r[i] = 1.5 + warm * 0.5;
    s.g[i] = 0.52 + warm * 0.32;
    s.b[i] = 0.13 + warm * 0.16;
    if (initial) {
      s.age[i] = Math.random() * s.life[i];
    }
  }

  _respawnAsh(i, initial = false) {
    const s = this.ashState;
    s.ox[i] = rand(-16, 16);
    s.oy[i] = rand(2.5, 10);
    s.oz[i] = rand(-15, 12);
    s.vx[i] = rand(-0.18, 0.18);
    s.vy[i] = rand(-0.3, -0.06);
    s.vz[i] = rand(-0.12, 0.12);
    s.phase[i] = Math.random() * Math.PI * 2;
    s.age[i] = 0;
    s.life[i] = rand(6, 12);
    s.size[i] = rand(0.018, 0.055);
    const ember = Math.random() < 0.22;
    if (ember) {
      s.r[i] = 1.4; s.g[i] = 0.55; s.b[i] = 0.16;
    } else {
      const v = rand(0.45, 0.85);
      s.r[i] = v; s.g[i] = v * 0.92; s.b[i] = v * 0.82;
    }
    if (initial) s.age[i] = Math.random() * s.life[i];
  }

  _buildSmokeDrift() {
    this.driftSprites = [];
    const defs = [
      [-9, 1.2, -7, 15, 6, 0.07], [10, 1.6, -8, 17, 7, 0.075],
      [-3, 2.2, -14, 20, 8, 0.055], [16, 0.9, 2, 12, 5, 0.045],
      [-16, 1.1, 3, 13, 5, 0.045],
    ];
    for (let i = 0; i < defs.length; i += 1) {
      const [x, y, z, sx, sy, opacity] = defs[i];
      const mat = new THREE.SpriteMaterial({
        map: this.smokeTexture,
        color: 0x8e94ad,
        transparent: true,
        opacity,
        depthWrite: false,
        fog: true,
      });
      const sprite = new THREE.Sprite(mat);
      sprite.position.set(x, y, z);
      sprite.scale.set(sx, sy, 1);
      sprite.userData = { baseX: x, baseY: y, baseZ: z, phase: i * 1.7, opacity };
      this.scene.add(sprite);
      this.driftSprites.push(sprite);
    }
  }

  // =========================================================================
  // 后处理
  // =========================================================================

  _setupComposer() {
    const target = new THREE.WebGLRenderTarget(1, 1, {
      type: THREE.HalfFloatType,
      samples: 2,
    });
    this.composer = new EffectComposer(this.renderer, target);
    this.composer.setPixelRatio(this.pixelRatio);
    this.composer.setSize(this.width, this.height);
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.bloomPass = new UnrealBloomPass(new THREE.Vector2(this.width, this.height), 0.36, 0.56, 0.84);
    this.composer.addPass(this.bloomPass);
    this.composer.addPass(new OutputPass());
    this.gradePass = new ShaderPass(GRADE_SHADER);
    this.gradePass.uniforms.uVignette.value = 0.6;
    this.composer.addPass(this.gradePass);
  }

  _bindEvents() {
    this._onResize = () => {
      this.width = window.innerWidth;
      this.height = window.innerHeight;
      this.dprBase = Math.min(window.devicePixelRatio || 1, 1.25);
      this._setRenderScale(Math.max(0.75, this.dprBase * this.qualityScale));
      this.camera.aspect = this.width / this.height;
      this.camera.updateProjectionMatrix();
      if (this.mode === 'game') this._applyGameFraming();
    };
    window.addEventListener('resize', this._onResize);
  }

  /** 动态分辨率：帧率不足时降低渲染像素比，保证操作跟手 */
  _setRenderScale(ratio) {
    this.pixelRatio = ratio;
    this.renderer.setPixelRatio(ratio);
    this.renderer.setSize(this.width, this.height, false);
    this.composer.setPixelRatio(ratio);
    this.composer.setSize(this.width, this.height);
    this.bloomPass.setSize(this.width, this.height);
    for (const material of this.pointMaterials) material.uniforms.uPixelRatio.value = ratio;
  }

  // =========================================================================
  // 每帧更新
  // =========================================================================

  _updateCamera(dt) {
    if (this.mode === 'game') this.camGoal.targetX = this._gameTargetX(this.camGoal.dist);
    const k = 1 - Math.exp(-dt * 2.6);
    const c = this.cam;
    const g = this.camGoal;
    c.yaw += (g.yaw - c.yaw) * k;
    c.pitch += (g.pitch - c.pitch) * k;
    c.dist += (g.dist - c.dist) * k;
    c.targetX += (g.targetX - c.targetX) * k;
    c.targetY += (g.targetY - c.targetY) * k;
    c.targetZ += (g.targetZ - c.targetZ) * k;

    let yaw = c.yaw + (this.mode === 'title' ? Math.sin(this.time * 0.075) * 0.06 : 0);
    const cy = Math.cos(c.pitch);
    this.zoomKick *= Math.exp(-dt * 3.2);
    if (this.zoomKick < 0.002) this.zoomKick = 0;
    const effectiveDist = Math.max(5, c.dist - this.zoomKick);
    let x = c.targetX + Math.sin(yaw) * cy * effectiveDist;
    let y = c.targetY + Math.sin(c.pitch) * effectiveDist;
    let z = c.targetZ + Math.cos(yaw) * cy * effectiveDist;

    // 呼吸感与鼠标视差
    const parallax = this.mode === 'title' ? 0.22 : 0.1;
    x += Math.sin(this.time * 0.21) * 0.065 + this.pointer.x * parallax;
    y += Math.sin(this.time * 0.17 + 1.2) * 0.05 + this.pointer.y * parallax * 0.5;
    z += Math.cos(this.time * 0.18) * 0.05;

    if (this.shake > 0.001) {
      const s = this.shake;
      x += (Math.random() - 0.5) * s;
      y += (Math.random() - 0.5) * s * 0.75;
      z += (Math.random() - 0.5) * s * 0.6;
      this.shake *= Math.exp(-dt * 7.5);
    }
    this.camera.position.set(x, y, z);
    this.camera.lookAt(c.targetX, c.targetY, c.targetZ);
  }

  _updateAmbient(dt) {
    const t = this.time;
    // 火焰粒子
    const fs = this.fireState;
    const fc = this.fireCloud;
    for (let i = 0; i < fs.count; i += 1) {
      fs.age[i] += dt;
      if (fs.age[i] >= fs.life[i]) this._respawnFire(i);
      const a = fs.age[i];
      const f = Math.min(1, a / fs.life[i]);
      const swirl = Math.sin(a * 6.0 + fs.phase[i]);
      const swirl2 = Math.cos(a * 4.6 + fs.phase[i] * 1.3);
      fc.pos[i * 3] = (fs.ox?.[i] ?? 0) + swirl * (0.03 + a * 0.12) + fs.vx[i] * a;
      fc.pos[i * 3 + 1] = (fs.oy?.[i] ?? 1.7) + fs.vy[i] * a - a * a * 0.28;
      fc.pos[i * 3 + 2] = (fs.oz?.[i] ?? 0) + swirl2 * (0.03 + a * 0.12) + fs.vz[i] * a;
      const rr = 1.85 - f * 1.15;
      const gg = 1.02 - f * 0.86;
      const bb = 0.38 - f * 0.36;
      fc.color[i * 3] = rr;
      fc.color[i * 3 + 1] = Math.max(0.02, gg);
      fc.color[i * 3 + 2] = Math.max(0.01, bb);
      fc.size[i] = fs.baseSize[i] * (1.2 - f * 0.55);
      fc.alpha[i] = Math.min(1, a * 9) * Math.pow(1 - f, 1.2);
    }
    for (const attr of ['position', 'aColor', 'aSize', 'aAlpha']) {
      fc.geometry.attributes[attr].needsUpdate = true;
    }

    // 飞灰
    const es = this.emberState;
    const ec = this.emberCloud;
    for (let i = 0; i < es.count; i += 1) {
      es.age[i] += dt;
      if (es.age[i] >= es.life[i]) this._respawnEmber(i);
      const a = es.age[i];
      const f = Math.min(1, a / es.life[i]);
      ec.pos[i * 3] = es.ox[i] + Math.sin(t * 0.45 + es.phase[i]) * 0.55 + Math.sin(a * 1.3 + es.phase[i]) * 0.25;
      ec.pos[i * 3 + 1] = es.oy[i] + es.vy[i] * a + Math.sin(t * 0.7 + es.phase[i]) * 0.16;
      ec.pos[i * 3 + 2] = es.oz[i] + Math.cos(t * 0.39 + es.phase[i] * 1.4) * 0.5;
      const twinkle = 0.5 + 0.5 * Math.sin(t * 2.2 + es.phase[i] * 3.0);
      ec.alpha[i] = Math.sin(Math.PI * Math.min(1, f)) * (0.35 + twinkle * 0.65) * 0.9;
      ec.size[i] = es.size[i] * (0.8 + twinkle * 0.5);
      ec.color[i * 3] = es.r[i];
      ec.color[i * 3 + 1] = es.g[i];
      ec.color[i * 3 + 2] = es.b[i];
    }
    for (const attr of ['position', 'aColor', 'aSize', 'aAlpha']) {
      ec.geometry.attributes[attr].needsUpdate = true;
    }

    // 飘落的灰烬
    if (this.ashCloud) {
      const as = this.ashState;
      const ac = this.ashCloud;
      for (let i = 0; i < as.count; i += 1) {
        as.age[i] += dt;
        if (as.age[i] >= as.life[i]) this._respawnAsh(i);
        const a = as.age[i];
        const f = Math.min(1, a / as.life[i]);
        ac.pos[i * 3] = as.ox[i] + as.vx[i] * a + Math.sin(t * 0.55 + as.phase[i]) * 0.35;
        ac.pos[i * 3 + 1] = as.oy[i] + as.vy[i] * a + Math.sin(t * 0.4 + as.phase[i] * 1.7) * 0.12;
        ac.pos[i * 3 + 2] = as.oz[i] + as.vz[i] * a + Math.cos(t * 0.48 + as.phase[i]) * 0.3;
        const sway = 0.5 + 0.5 * Math.sin(t * 1.8 + as.phase[i] * 2.2);
        ac.alpha[i] = Math.pow(Math.sin(Math.PI * Math.min(1, f)), 0.7) * (0.22 + sway * 0.42);
        ac.size[i] = as.size[i] * (0.8 + sway * 0.5);
        ac.color[i * 3] = as.r[i];
        ac.color[i * 3 + 1] = as.g[i];
        ac.color[i * 3 + 2] = as.b[i];
      }
      for (const attr of ['position', 'aColor', 'aSize', 'aAlpha']) {
        ac.geometry.attributes[attr].needsUpdate = true;
      }
    }

    // 火光闪烁
    for (const light of this.fireLights) {
      const p = light.userData.phase;
      const flicker = 0.86 + 0.1 * Math.sin(t * 9.5 + p) + 0.065 * Math.sin(t * 21.7 + p * 2.1);
      light.intensity = light.userData.baseIntensity * flicker;
    }
    for (const pair of this.fireSprites) {
      const p = pair.phase;
      const f = 0.88 + 0.1 * Math.sin(t * 10 + p) + 0.05 * Math.sin(t * 23 + p * 2);
      pair.outer.scale.set(1.2 * f, 1.7 * (0.9 + 0.16 * Math.sin(t * 12.5 + p)), 1);
      pair.inner.scale.set(0.52 * (0.93 + 0.1 * Math.sin(t * 14 + p)), 0.82 * f, 1);
      pair.outer.material.opacity = 0.3 + 0.07 * Math.sin(t * 8.3 + p);
    }
    for (const item of this.beaconSprites) {
      const p = item.phase;
      const flicker = 0.84 + 0.12 * Math.sin(t * 8.7 + p) + 0.06 * Math.sin(t * 19 + p * 2);
      item.sprite.scale.set(item.baseX * flicker, item.baseY * (0.9 + 0.14 * Math.sin(t * 11 + p)), 1);
      item.sprite.material.opacity = item.opacity * (0.82 + 0.18 * Math.sin(t * 7.5 + p));
    }
    for (const item of this.wallTorchSprites) {
      const p = item.phase;
      const flicker = 0.86 + 0.1 * Math.sin(t * 9 + p) + 0.05 * Math.sin(t * 20 + p);
      item.sprite.scale.set(item.baseX * flicker, item.baseY * (0.92 + 0.12 * Math.sin(t * 12 + p)), 1);
      item.sprite.material.opacity = item.opacity * (0.8 + 0.2 * Math.sin(t * 8 + p));
    }
    for (const item of this.beaconSmokes) {
      const p = item.phase;
      item.sprite.position.x = item.baseX + Math.sin(t * 0.12 + p) * 1.8 + Math.sin(t * 0.3 + p * 2) * 0.5;
      item.sprite.position.y = item.baseY + Math.sin(t * 0.2 + p) * 0.45;
      item.sprite.position.z = item.baseZ + Math.cos(t * 0.1 + p) * 1.2;
      item.sprite.material.opacity = item.opacity * (0.78 + 0.22 * Math.sin(t * 0.35 + p));
    }

    // 战旗飘动
    for (const cloth of this.bannerMeshes) {
      const pos = cloth.geometry.attributes.position;
      const base = cloth.geometry.userData.base;
      const phase = cloth.userData.phase;
      for (let i = 0; i < pos.count; i += 1) {
        const bx = base[i * 3];
        const by = base[i * 3 + 1];
        const bz = base[i * 3 + 2];
        const weight = Math.pow(Math.min(1, Math.max(0, -by / 3.05)), 1.35);
        const z = bz
          + Math.sin(t * 2.1 + bx * 3.6 + by * 1.2 + phase) * 0.115 * weight
          + Math.sin(t * 3.3 + by * 2.6 - bx * 1.6 + phase) * 0.045 * weight;
        const x = bx + Math.sin(t * 1.6 + by * 2.2 + phase) * 0.045 * weight;
        pos.setXYZ(i, x, by, z);
      }
      pos.needsUpdate = true;
      cloth.geometry.computeVertexNormals();
    }

    // 前景薄雾
    for (const sprite of this.driftSprites) {
      const d = sprite.userData;
      sprite.position.x = d.baseX + Math.sin(t * 0.12 + d.phase) * 2.4;
      sprite.position.y = d.baseY + Math.sin(t * 0.17 + d.phase * 2) * 0.4;
      sprite.position.z = d.baseZ + Math.cos(t * 0.09 + d.phase) * 1.2;
      sprite.material.opacity = d.opacity * (0.82 + 0.18 * Math.sin(t * 0.22 + d.phase));
    }
  }

  _updatePieces(dt) {
    const k = 1 - Math.exp(-dt * 15);
    for (const group of this.pieceMeshes.values()) {
      const u = group.userData;
      if (u.moving) continue;
      const target = u.selected ? 0.17 : u.hover ? 0.055 : 0;
      u.lift += (target - u.lift) * k;
      group.position.y = u.baseY + u.lift + (u.selected ? Math.sin(this.time * 2.4 + u.phase) * 0.008 : 0);
      const rig = u.rig;
      if (rig && !rig.busy) {
        // 棋子落地后缓缓转回面向对手的静止朝向
        const rest = rig.restYaw ?? 0;
        let diff = rest - rig.visual.rotation.y;
        diff = Math.atan2(Math.sin(diff), Math.cos(diff));
        rig.visual.rotation.y += diff * (1 - Math.exp(-dt * 8));
        applyIdlePose(rig, this.time);
      }
    }
  }

  _updateHighlights() {
    const t = this.time;
    if (this.selectedRing.visible) {
      this.selectedRing.rotation.y = t * 0.55;
      const s = 1 + 0.035 * Math.sin(t * 4.2);
      this.selectedRing.scale.setScalar(s);
    }
    if (this.checkRing.visible) {
      this.checkRing.rotation.y = -t * 1.25;
      this.checkRing.scale.setScalar(1 + 0.09 * Math.sin(t * 6.5));
      this.hlMat.red.opacity = 0.74 + 0.24 * Math.sin(t * 7.0);
    }
    for (const marker of this.moveMarkers) {
      const s = 1 + 0.13 * Math.sin(t * 4.4 + marker.phase);
      marker.group.scale.setScalar(s);
      if (marker.isCapture) marker.group.rotation.y = t * 0.9 + marker.phase;
    }
    if (this.lastToRing.visible) {
      const o = 0.42 + 0.12 * Math.sin(t * 2.2);
      this.lastToRing.children[0].material.opacity = o;
    }
  }

  _updateEffects(dt) {
    const step = dt * this.effectTimeScale * this.debugTimeScale;
    for (let i = this.effects.length - 1; i >= 0; i -= 1) {
      const effect = this.effects[i];
      let alive = false;
      try {
        alive = effect.update(step);
      } catch (error) {
        console.error('[effects]', error);
        alive = false;
      }
      if (!alive) {
        try {
          effect.dispose?.();
        } catch (error) {
          console.error('[effects dispose]', error);
        }
        const index = this.effects.indexOf(effect);
        if (index >= 0) this.effects.splice(index, 1);
      }
    }
  }

  _tick(timestamp) {
    requestAnimationFrame(this._tick);
    // 画布尺寸随窗口变化时立即同步，避免自动化调整视口后短暂渲染到旧尺寸/黑帧
    if (window.innerWidth !== this.width || window.innerHeight !== this.height) {
      this._onResize();
    }
    this.timer.update(timestamp);
    const rawDt = this.timer.getDelta();
    const dt = Math.min(rawDt, 0.05);
    // 自适应画质：连续 2.5 秒低于 38 帧便降低渲染分辨率
    this._fpsAccum += rawDt;
    this._fpsFrames += 1;
    if (this._fpsAccum >= 2.5) {
      const fps = this._fpsFrames / this._fpsAccum;
      this._fpsAccum = 0;
      this._fpsFrames = 0;
      if (!document.hidden && fps < 50 && this.qualityScale > 0.56) {
        this.qualityScale = Math.max(0.55, this.qualityScale - 0.12);
        this._setRenderScale(Math.max(0.75, this.dprBase * this.qualityScale));
      }
    }
    this.time += dt;
    this._updateCamera(dt);
    this._updateAmbient(dt);
    this._updatePieces(dt);
    this._updateHighlights();
    this._updateEffects(dt);
    if (this.gradePass) this.gradePass.uniforms.uTime.value = this.time;
    this.composer.render();
  }
}
