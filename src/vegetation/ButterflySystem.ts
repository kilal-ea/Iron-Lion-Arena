import {
  Color3,
  Mesh,
  MeshBuilder,
  PBRMaterial,
  RawTexture,
  Texture,
  TransformNode,
  Vector3,
  VertexData,
  type Scene,
} from '@babylonjs/core';
import { ARENA_DIM } from '../arena/dimensions';
import { clamp, createRng } from '../materials/noise';

type ButterflySpecies = 'brimstone' | 'white' | 'tortoiseshell' | 'common_blue';
type FlightMode = 'wander' | 'glide' | 'drift';

interface ButterflyAgent {
  species: ButterflySpecies;
  root: TransformNode;
  leftForewing: Mesh;
  rightForewing: Mesh;
  leftHindwing: Mesh;
  rightHindwing: Mesh;
  shadowDisc: Mesh;
  pos: Vector3;
  vel: Vector3;
  dest: Vector3;
  preferredAlt: number;
  mode: FlightMode;
  modeTimer: number;
  wingPhase: number;
  wingFreq: number;
  speed: number;
  yaw: number;
  pitch: number;
  weavePhase: number;
  weaveRate: number;
  glideCooldown: number;
  scale: number;
}

export interface ButterflySystemResult {
  root: TransformNode;
  count: number;
  update: (dt: number) => void;
  setCount: (targetCount: number) => void;
  getPositions: () => { x: number; y: number; z: number; state: string; wingAngle: number }[];
  dispose: () => void;
}

const SPECIES_LIST: ButterflySpecies[] = ['brimstone', 'white', 'tortoiseshell', 'common_blue'];

/** Paints a detailed RGBA wing texture with natural veins, soft borders, and species spots. */
function createWingTexture(
  scene: Scene,
  species: ButterflySpecies,
  isHindwing: boolean,
): RawTexture {
  const w = 64;
  const h = 64;
  const data = new Uint8Array(w * h * 4);

  let base: [number, number, number];
  let edge: [number, number, number];
  let spot: [number, number, number];

  if (species === 'brimstone') {
    base = [232, 218, 92];
    edge = [188, 174, 48];
    spot = [208, 122, 42];
  } else if (species === 'white') {
    base = [240, 238, 224];
    edge = [66, 63, 56];
    spot = [58, 55, 50];
  } else if (species === 'tortoiseshell') {
    base = [212, 108, 46];
    edge = [44, 34, 28];
    spot = [238, 208, 126];
  } else {
    base = [96, 146, 214];
    edge = [56, 72, 114];
    spot = [224, 230, 240];
  }

  for (let py = 0; py < h; py++) {
    const v = py / (h - 1);
    for (let px = 0; px < w; px++) {
      const u = px / (w - 1); // 0 = inner body hinge, 1 = outer wing tip
      // Organic swept forewing vs scalloped rounded hindwing outline
      const maxU = isHindwing
        ? Math.sin(clamp(v, 0, 1) * Math.PI) * (0.86 + Math.sin(v * 14) * 0.03)
        : Math.sin(Math.pow(clamp(v, 0, 1), 0.72) * Math.PI) * 0.96;
      const inside = u >= 0.01 && u <= maxU;
      const idx = (py * w + px) * 4;
      if (!inside) {
        data[idx] = 0;
        data[idx + 1] = 0;
        data[idx + 2] = 0;
        data[idx + 3] = 0;
        continue;
      }

      const borderDist = (maxU - u) / Math.max(0.14, maxU);
      const vein = Math.abs(Math.sin((v - 0.35) * 20 - u * 4.5)) < 0.075 ? 0.84 : 1.0;

      let r = base[0];
      let g = base[1];
      let b = base[2];

      const bw = species === 'tortoiseshell' ? 0.2 : species === 'white' ? 0.14 : 0.09;
      if (borderDist < bw) {
        const m = species === 'brimstone' ? 0.38 : 0.84;
        r = r * (1 - m) + edge[0] * m;
        g = g * (1 - m) + edge[1] * m;
        b = b * (1 - m) + edge[2] * m;
      }

      // Characteristic species markings
      const d1 = Math.hypot((u - 0.48) * 1.3, v - 0.56);
      const d2 = Math.hypot((u - 0.36) * 1.4, v - 0.38);
      if (
        (species === 'brimstone' && d1 < 0.09) ||
        (species === 'white' && !isHindwing && (d1 < 0.095 || d2 < 0.075)) ||
        (species === 'tortoiseshell' && (d1 < 0.11 || (!isHindwing && v > 0.68 && u > 0.2 && u < 0.65))) ||
        (species === 'common_blue' && borderDist < 0.11)
      ) {
        r = spot[0];
        g = spot[1];
        b = spot[2];
      }

      // Subtle dark root shading next to thorax hinge for realistic depth
      const hingeAO = 0.82 + clamp(u * 1.8, 0, 1) * 0.18;
      data[idx] = Math.round(clamp(r * vein * hingeAO, 0, 255));
      data[idx + 1] = Math.round(clamp(g * vein * hingeAO, 0, 255));
      data[idx + 2] = Math.round(clamp(b * vein * hingeAO, 0, 255));
      data[idx + 3] = 255;
    }
  }

  const tex = RawTexture.CreateRGBATexture(data, w, h, scene, false, false, Texture.BILINEAR_SAMPLINGMODE);
  tex.hasAlpha = true;
  tex.gammaSpace = true;
  return tex;
}

/**
 * Builds a sculpted curved butterfly wing fan with its hinge strictly along x = 0.
 * - Forewing: larger, swept forward (+Z) with graceful pointed outer apex
 * - Hindwing: rounder, trailing behind (-Z) slightly lower to avoid z-fighting
 */
function createSculptedWingMesh(
  scene: Scene,
  name: string,
  side: -1 | 1,
  isHindwing: boolean,
): Mesh {
  const span = isHindwing ? 0.095 : 0.132;
  const zLead = isHindwing ? 0.018 : 0.105;
  const zTrail = isHindwing ? -0.108 : -0.025;
  const yLift = isHindwing ? -0.004 : 0.004;

  const outline: [number, number, number, number, number][] = isHindwing
    ? [
        [0, 0, 0.0, 0, 0.5],
        [side * span * 0.55, yLift + 0.005, zLead, 0.55, 0.95],
        [side * span * 0.92, yLift + 0.008, -0.01, 0.92, 0.72],
        [side * span * 0.96, yLift + 0.004, -0.056, 0.96, 0.44],
        [side * span * 0.65, yLift, -0.098, 0.65, 0.18],
        [side * span * 0.22, yLift - 0.002, zTrail, 0.22, 0.04],
      ]
    : [
        [0, 0, 0.0, 0, 0.48],
        [side * span * 0.52, yLift + 0.005, 0.068, 0.52, 0.76],
        [side * span * 0.98, yLift + 0.011, zLead, 0.98, 0.96],
        [side * span * 0.92, yLift + 0.008, 0.036, 0.92, 0.62],
        [side * span * 0.68, yLift + 0.004, -0.006, 0.68, 0.3],
        [side * span * 0.24, yLift, zTrail, 0.24, 0.08],
      ];

  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  for (const [x, y, z, u, v] of outline) {
    positions.push(x, y, z);
    uvs.push(u, v);
  }
  for (let i = 1; i < outline.length - 1; i++) {
    if (side === 1) {
      indices.push(0, i, i + 1);
    } else {
      indices.push(0, i + 1, i);
    }
  }
  const normals: number[] = [];
  VertexData.ComputeNormals(positions, indices, normals);

  const mesh = new Mesh(name, scene);
  const vd = new VertexData();
  vd.positions = positions;
  vd.indices = indices;
  vd.normals = normals;
  vd.uvs = uvs;
  vd.applyToMesh(mesh, false);
  return mesh;
}

/** Builds a recognizable butterfly body (head, rounded thorax, tapered abdomen, two angled antennae). */
function createButterflyBody(scene: Scene, name: string, mat: PBRMaterial): TransformNode {
  const grp = new TransformNode(name, scene);

  const abdomen = MeshBuilder.CreateCylinder(
    `${name}_abd`,
    { diameterTop: 0.022, diameterBottom: 0.009, height: 0.092, tessellation: 6 },
    scene,
  );
  abdomen.rotation.x = Math.PI * 0.5;
  abdomen.position.z = -0.036;
  abdomen.material = mat;
  abdomen.parent = grp;

  const thorax = MeshBuilder.CreateSphere(`${name}_thx`, { diameter: 0.03, segments: 5 }, scene);
  thorax.scaling.set(0.88, 0.85, 1.35);
  thorax.position.z = 0.018;
  thorax.material = mat;
  thorax.parent = grp;

  const head = MeshBuilder.CreateSphere(`${name}_hd`, { diameter: 0.02, segments: 5 }, scene);
  head.position.z = 0.048;
  head.material = mat;
  head.parent = grp;

  // Delicate forward-angled antennae
  for (const side of [-1, 1]) {
    const ant = MeshBuilder.CreateCylinder(
      `${name}_ant_${side}`,
      { diameterTop: 0.0032, diameterBottom: 0.0018, height: 0.048, tessellation: 4 },
      scene,
    );
    ant.position.set(side * 0.014, 0.016, 0.068);
    ant.rotation.set(0.95, side * 0.42, 0);
    ant.material = mat;
    ant.parent = grp;
  }

  return grp;
}

function createShadowBlobTexture(scene: Scene): RawTexture {
  const s = 32;
  const data = new Uint8Array(s * s * 4);
  for (let y = 0; y < s; y++) {
    for (let x = 0; x < s; x++) {
      const dx = (x / (s - 1)) * 2 - 1;
      const dy = (y / (s - 1)) * 2 - 1;
      const d = Math.hypot(dx, dy);
      const a = clamp(1 - d, 0, 1);
      const idx = (y * s + x) * 4;
      data[idx] = 16;
      data[idx + 1] = 22;
      data[idx + 2] = 14;
      data[idx + 3] = Math.round(a * a * 76);
    }
  }
  const tex = RawTexture.CreateRGBATexture(data, s, s, scene, false, false, Texture.BILINEAR_SAMPLINGMODE);
  tex.hasAlpha = true;
  return tex;
}

/**
 * Recognizable 3D animated butterfly system with genuine free-flight wandering across the arena.
 *
 * - Segmented head/thorax/abdomen body + angled antennae
 * - Two separate sculpted pairs of wings (forewings & hindwings) flapping with realistic phase lag
 * - NO circular orbits, NO fixed anchor points, NO circling around the central well
 * - Dynamic destinations picked across the entire accessible courtyard with smooth bounded turns,
 *   wall & well-roof avoidance, pairwise separation, and elevated natural flight altitudes (1.8m–6.2m)
 */
export function buildButterflySystem(
  scene: Scene,
  initialCount: number,
  getHeight: (x: number, z: number) => number,
  _flowerAnchors: Vector3[] = [],
): ButterflySystemResult {
  const root = new TransformNode('butterflies_root', scene);
  const rng = createRng(8821);
  const half = ARENA_DIM.halfInterior - 2.6; // stay comfortably clear of interior walls & corner keeps

  const foreMats = new Map<ButterflySpecies, PBRMaterial>();
  const hindMats = new Map<ButterflySpecies, PBRMaterial>();
  const textures: RawTexture[] = [];

  for (const sp of SPECIES_LIST) {
    for (const isHind of [false, true]) {
      const tex = createWingTexture(scene, sp, isHind);
      textures.push(tex);
      const mat = new PBRMaterial(`mat_butterfly_${sp}_${isHind ? 'hind' : 'fore'}`, scene);
      mat.albedoTexture = tex;
      mat.useAlphaFromAlbedoTexture = true;
      mat.transparencyMode = PBRMaterial.PBRMATERIAL_ALPHATEST;
      mat.alphaCutOff = 0.35;
      mat.metallic = 0.0;
      mat.roughness = 0.65;
      mat.backFaceCulling = false;
      mat.twoSidedLighting = true;
      mat.environmentIntensity = 1.0;
      mat.emissiveColor =
        sp === 'brimstone'
          ? new Color3(0.07, 0.06, 0.02)
          : sp === 'white'
            ? new Color3(0.08, 0.08, 0.07)
            : sp === 'tortoiseshell'
              ? new Color3(0.06, 0.03, 0.01)
              : new Color3(0.03, 0.05, 0.08);
      if (isHind) hindMats.set(sp, mat);
      else foreMats.set(sp, mat);
    }
  }

  const bodyMat = new PBRMaterial('mat_butterfly_body', scene);
  bodyMat.albedoColor = new Color3(0.14, 0.12, 0.1);
  bodyMat.roughness = 0.86;
  bodyMat.metallic = 0.0;

  const shadowTex = createShadowBlobTexture(scene);
  textures.push(shadowTex);
  const shadowMat = new PBRMaterial('mat_butterfly_shadow', scene);
  shadowMat.albedoTexture = shadowTex;
  shadowMat.useAlphaFromAlbedoTexture = true;
  shadowMat.transparencyMode = PBRMaterial.PBRMATERIAL_ALPHABLEND;
  shadowMat.unlit = true;
  shadowMat.zOffset = -3;

  const maxAgents = 24;
  const MIN_ALT = 1.85;
  const MAX_ALT = 6.2;
  const agents: ButterflyAgent[] = [];

  /** Picks a genuinely random free-flight destination across a different region of the entire courtyard. */
  const pickFreeDestination = (fromPos: Vector3, preferredAlt: number): Vector3 => {
    for (let attempt = 0; attempt < 14; attempt++) {
      const tx = (rng() * 2 - 1) * half;
      const tz = (rng() * 2 - 1) * half;
      // Avoid solid well pavilion roof cylinder
      if (Math.hypot(tx, tz) < 3.6) continue;
      // Ensure butterfly actually travels across the courtyard instead of bouncing in place
      if (Math.hypot(tx - fromPos.x, tz - fromPos.z) < 6.5) continue;
      // Keep well clear of other butterflies' destinations
      let crowded = false;
      for (let j = 0; j < agents.length; j++) {
        if (Math.hypot(tx - agents[j].dest.x, tz - agents[j].dest.z) < 4.4) {
          crowded = true;
          break;
        }
      }
      if (!crowded) {
        const gy = getHeight(tx, tz);
        const ty = clamp(preferredAlt + (rng() - 0.5) * 1.9, gy + 2.1, MAX_ALT - 0.35);
        return new Vector3(tx, ty, tz);
      }
    }
    const tx = clamp((rng() * 2 - 1) * half, -half, half);
    const tz = clamp((rng() * 2 - 1) * half, -half, half);
    const gy = getHeight(tx, tz);
    return new Vector3(tx, clamp(preferredAlt + (rng() - 0.5) * 1.5, gy + 2.1, MAX_ALT - 0.35), tz);
  };

  for (let i = 0; i < maxAgents; i++) {
    const species = SPECIES_LIST[i % SPECIES_LIST.length];
    const bRoot = new TransformNode(`butterfly_${i}`, scene);
    bRoot.parent = root;

    const body = createButterflyBody(scene, `bf_body_${i}`, bodyMat);
    body.parent = bRoot;

    const fMat = foreMats.get(species) ?? bodyMat;
    const hMat = hindMats.get(species) ?? bodyMat;

    const leftForewing = createSculptedWingMesh(scene, `bf_lfw_${i}`, -1, false);
    leftForewing.material = fMat;
    leftForewing.parent = bRoot;

    const rightForewing = createSculptedWingMesh(scene, `bf_rfw_${i}`, 1, false);
    rightForewing.material = fMat;
    rightForewing.parent = bRoot;

    const leftHindwing = createSculptedWingMesh(scene, `bf_lhw_${i}`, -1, true);
    leftHindwing.material = hMat;
    leftHindwing.parent = bRoot;

    const rightHindwing = createSculptedWingMesh(scene, `bf_rhw_${i}`, 1, true);
    rightHindwing.material = hMat;
    rightHindwing.parent = bRoot;

    const shadowDisc = MeshBuilder.CreateGround(`bf_sh_${i}`, { width: 0.22, height: 0.22 }, scene);
    shadowDisc.material = shadowMat;
    shadowDisc.parent = root;

    // Distinct preferred flight altitude band (2.3m – 5.5m, average ~3.9m above courtyard floor)
    const preferredAlt = 2.3 + ((i * 0.61803398875) % 1) * 3.2;

    // Wide courtyard-wide initial spawn (never clustered near the well!)
    let startPos = new Vector3(0, preferredAlt, 0);
    for (let attempt = 0; attempt < 20; attempt++) {
      const sx = (rng() * 2 - 1) * (half - 1.2);
      const sz = (rng() * 2 - 1) * (half - 1.2);
      if (Math.hypot(sx, sz) < 4.4) continue;
      let tooClose = false;
      for (let j = 0; j < agents.length; j++) {
        if (Math.hypot(sx - agents[j].pos.x, sz - agents[j].pos.z) < 4.6) {
          tooClose = true;
          break;
        }
      }
      const gy = getHeight(sx, sz);
      startPos = new Vector3(sx, clamp(preferredAlt + (rng() - 0.5) * 0.7, gy + 2.2, 5.6), sz);
      if (!tooClose) break;
    }
    bRoot.position.copyFrom(startPos);

    const scale = 1.0 + rng() * 0.34;
    bRoot.scaling.setAll(scale);

    const yaw = rng() * Math.PI * 2;
    const speed = 0.68 + rng() * 0.86;
    const agent: ButterflyAgent = {
      species,
      root: bRoot,
      leftForewing,
      rightForewing,
      leftHindwing,
      rightHindwing,
      shadowDisc,
      pos: startPos,
      vel: new Vector3(Math.sin(yaw) * speed, 0, Math.cos(yaw) * speed),
      dest: pickFreeDestination(startPos, preferredAlt),
      preferredAlt,
      mode: rng() < 0.25 ? 'glide' : rng() < 0.2 ? 'drift' : 'wander',
      modeTimer: 4.0 + rng() * 5.5,
      wingPhase: rng() * Math.PI * 2,
      wingFreq: 6.2 + rng() * 4.2,
      speed,
      yaw,
      pitch: 0,
      weavePhase: rng() * Math.PI * 2,
      weaveRate: 1.2 + rng() * 1.1,
      glideCooldown: 2.0 + rng() * 4.0,
      scale,
    };
    const enabled = i < initialCount;
    bRoot.setEnabled(enabled);
    shadowDisc.setEnabled(enabled);
    agents.push(agent);
  }

  let activeCount = Math.min(maxAgents, Math.max(0, initialCount));
  const tmpDir = new Vector3();

  const update = (dt: number) => {
    for (let i = 0; i < activeCount; i++) {
      const a = agents[i];
      a.modeTimer -= dt;
      a.weavePhase += dt * a.weaveRate;
      a.glideCooldown -= dt;

      // Natural flapping with short peaceful mid-air glides & hindwing phase lag
      const isGliding =
        a.mode === 'glide' || (a.glideCooldown < 0 && a.glideCooldown > -0.62);
      if (a.glideCooldown <= -0.62) {
        a.glideCooldown = 2.6 + rng() * 4.2;
      }
      a.wingPhase += dt * a.wingFreq * (a.mode === 'drift' ? 0.92 : 1.0);
      const foreAngle = isGliding ? 0.16 : Math.sin(a.wingPhase) * 0.94;
      const hindAngle = isGliding ? 0.1 : Math.sin(a.wingPhase - 0.28) * 0.84;

      // Vector toward moving free-flight destination across the courtyard
      tmpDir.copyFrom(a.dest).subtractInPlace(a.pos);
      const dist = tmpDir.length();
      if (dist > 0.001) {
        tmpDir.scaleInPlace(1 / dist);
      }

      // Soft repulsion from central well pavilion cylinder (never circles or clips into roof!)
      const wellR = Math.hypot(a.pos.x, a.pos.z);
      let avoidX = 0;
      let avoidZ = 0;
      if (wellR < 3.8 && wellR > 0.01) {
        const push = (1 - wellR / 3.8) * 2.2;
        avoidX += (a.pos.x / wellR) * push;
        avoidZ += (a.pos.z / wellR) * push;
      }

      // Soft interior wall cushion so turns stay smooth and organic
      const wallMargin = 3.2;
      if (a.pos.x > half - wallMargin) avoidX -= ((a.pos.x - (half - wallMargin)) / wallMargin) * 1.4;
      if (a.pos.x < -half + wallMargin) avoidX += (((-half + wallMargin) - a.pos.x) / wallMargin) * 1.4;
      if (a.pos.z > half - wallMargin) avoidZ -= ((a.pos.z - (half - wallMargin)) / wallMargin) * 1.4;
      if (a.pos.z < -half + wallMargin) avoidZ += (((-half + wallMargin) - a.pos.z) / wallMargin) * 1.4;

      // Pairwise separation steering so butterflies never bunch together
      let sepX = 0;
      let sepZ = 0;
      for (let j = 0; j < activeCount; j++) {
        if (j === i) continue;
        const other = agents[j];
        const dx = a.pos.x - other.pos.x;
        const dz = a.pos.z - other.pos.z;
        const d2 = dx * dx + dz * dz;
        if (d2 > 0.0001 && d2 < 4.8 * 4.8) {
          const d = Math.sqrt(d2);
          const push = (1 - d / 4.8) * 0.9;
          sepX += (dx / d) * push;
          sepZ += (dz / d) * push;
        }
      }

      const desiredSpeed =
        a.mode === 'drift' ? a.speed * 0.58 : a.mode === 'glide' ? a.speed * 0.9 : a.speed;

      // Organic non-repeating multi-frequency drift offsets
      const swayX = Math.sin(a.weavePhase * 1.13 + i * 1.7) * 0.34;
      const swayZ = Math.cos(a.weavePhase * 0.87 + i * 2.3) * 0.34;
      const swayY = Math.sin(a.weavePhase * 1.6 + i * 0.9) * 0.24;

      const steerX = tmpDir.x * desiredSpeed + avoidX + sepX + swayX;
      const steerY = tmpDir.y * desiredSpeed + swayY;
      const steerZ = tmpDir.z * desiredSpeed + avoidZ + sepZ + swayZ;

      const blend = Math.min(1, dt * 1.35);
      a.vel.x += (steerX - a.vel.x) * blend;
      a.vel.y += (steerY - a.vel.y) * blend;
      a.vel.z += (steerZ - a.vel.z) * blend;

      a.pos.addInPlaceFromFloats(a.vel.x * dt, a.vel.y * dt, a.vel.z * dt);

      // Hard safety envelope keeping butterflies inside courtyard & clearly above grass
      a.pos.x = clamp(a.pos.x, -half, half);
      a.pos.z = clamp(a.pos.z, -half, half);
      const groundY = getHeight(a.pos.x, a.pos.z);
      if (a.pos.y < groundY + MIN_ALT) {
        a.pos.y = groundY + MIN_ALT;
        a.vel.y = Math.abs(a.vel.y) + 0.25;
      }
      if (a.pos.y > MAX_ALT) {
        a.pos.y = MAX_ALT;
        a.vel.y = -0.25;
      }

      // Gradual bounded heading & pitch turns (never snappy instant direction changes!)
      const hSpeed = Math.hypot(a.vel.x, a.vel.z);
      if (hSpeed > 0.05) {
        const desiredYaw = Math.atan2(a.vel.x, a.vel.z);
        let dy = ((desiredYaw - a.yaw + Math.PI) % (Math.PI * 2)) - Math.PI;
        if (dy < -Math.PI) dy += Math.PI * 2;
        const maxTurn = 2.2 * dt;
        a.yaw += clamp(dy, -maxTurn, maxTurn);
      }
      const targetPitch = -clamp(a.vel.y * 0.26, -0.28, 0.28);
      a.pitch += (targetPitch - a.pitch) * Math.min(1, dt * 3.0);

      // Select a brand-new distant courtyard destination whenever reached or timer expires
      if (dist < 1.8 || a.modeTimer <= 0) {
        a.dest = pickFreeDestination(a.pos, a.preferredAlt);
        const pick = rng();
        a.mode = pick < 0.26 ? 'glide' : pick < 0.42 ? 'drift' : 'wander';
        a.modeTimer = 4.5 + rng() * 6.5;
      }

      a.root.position.copyFrom(a.pos);
      a.root.rotation.set(a.pitch, a.yaw, Math.sin(a.weavePhase * 0.9) * 0.08);
      a.leftForewing.rotation.z = -foreAngle;
      a.rightForewing.rotation.z = foreAngle;
      a.leftHindwing.rotation.z = -hindAngle;
      a.rightHindwing.rotation.z = hindAngle;

      // Subtle projected shadow blob beneath lower-cruising butterflies
      const heightAbove = Math.max(0.05, a.pos.y - groundY);
      const showShadow = heightAbove < 3.4;
      a.shadowDisc.setEnabled(showShadow);
      if (showShadow) {
        a.shadowDisc.position.set(a.pos.x + heightAbove * 0.22, groundY + 0.025, a.pos.z + heightAbove * 0.18);
        const sScale = clamp(0.9 - heightAbove * 0.16, 0.35, 0.8) * a.scale;
        a.shadowDisc.scaling.set(sScale, 1, sScale);
      }
    }
  };

  const setCount = (targetCount: number) => {
    activeCount = Math.min(maxAgents, Math.max(0, targetCount));
    for (let i = 0; i < maxAgents; i++) {
      const en = i < activeCount;
      agents[i].root.setEnabled(en);
      agents[i].shadowDisc.setEnabled(en);
    }
  };

  const getPositions = () =>
    agents.slice(0, activeCount).map((a) => ({
      x: Number(a.pos.x.toFixed(3)),
      y: Number(a.pos.y.toFixed(3)),
      z: Number(a.pos.z.toFixed(3)),
      state: a.mode,
      wingAngle: Number(a.rightForewing.rotation.z.toFixed(3)),
    }));

  return {
    root,
    get count() {
      return activeCount;
    },
    update,
    setCount,
    getPositions,
    dispose: () => {
      for (const mat of foreMats.values()) mat.dispose();
      for (const mat of hindMats.values()) mat.dispose();
      bodyMat.dispose();
      shadowMat.dispose();
      for (const t of textures) t.dispose();
      root.dispose();
    },
  };
}
