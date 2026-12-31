import {
  Color3,
  Matrix,
  Mesh,
  MeshBuilder,
  PBRMaterial,
  Quaternion,
  TransformNode,
  Vector3,
  VertexData,
  type Scene,
} from '@babylonjs/core';
import { ARENA_DIM } from '../arena/dimensions';
import { clamp, createRng, fbm2D, smoothRange } from '../materials/noise';
import type { MaterialLibrary } from '../materials/MaterialLibrary';
import type { QualityProfile } from '../engine/types';

export interface VegetationResult {
  root: TransformNode;
  instanceCount: number;
  flowerAnchors: Vector3[];
  applyQuality: (profile: QualityProfile) => void;
  update: (dt: number, cameraPos?: Vector3) => void;
  dispose: () => void;
}

interface GrassChunk {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  lod0: Mesh;
  lod1: Mesh;
  lod2: Mesh;
  hasData: boolean;
  currentLod: -1 | 0 | 1 | 2;
}

/**
 * Generates shared VertexData for a thin, narrow, naturally curved grass clump prototype.
 * Blades are genuinely slim (1.1–2.0 cm wide at base) with tapered curving profiles so the
 * meadow looks like real soft foliage even at 1.70m first-person eye level — never giant spikes!
 */
function buildThinGrassClumpVertexData(
  bladeCount: number,
  minH: number,
  maxH: number,
  baseSpread: number,
  widthMult: number,
  segs: number,
  seed: number,
): VertexData {
  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  const colors: number[] = [];
  const indices: number[] = [];

  const rng = createRng(seed);
  let vertOffset = 0;

  for (let b = 0; b < bladeCount; b++) {
    const ang = (b / bladeCount) * Math.PI * 2 + (rng() - 0.5) * 0.85;
    const baseDist = 0.015 + Math.pow(rng(), 0.72) * baseSpread;
    const bx = Math.cos(ang) * baseDist;
    const bz = Math.sin(ang) * baseDist;

    const h = minH + Math.pow(rng(), 0.92) * (maxH - minH);
    // Genuine real-world slender grass blade width (1.1–2.0 cm base on LOD0)
    const halfW = (0.0055 + rng() * 0.0045) * widthMult;
    const arch = (0.055 + rng() * 0.145) * (h / 0.28);
    const twist = (rng() - 0.5) * 0.95;
    const dirX = Math.cos(ang + twist * 0.4);
    const dirZ = Math.sin(ang + twist * 0.4);

    // Subtle organic meadow color variation per blade: medium green, light spring green, gentle olive
    const tone = rng();
    const isOlive = tone < 0.16;
    const isLight = !isOlive && tone < 0.5;
    const baseR = isOlive ? 0.27 + tone * 0.05 : isLight ? 0.32 + tone * 0.06 : 0.22 + tone * 0.05;
    const baseG = isOlive ? 0.4 + tone * 0.06 : isLight ? 0.55 + tone * 0.06 : 0.44 + tone * 0.06;
    const baseB = isOlive ? 0.14 + tone * 0.03 : isLight ? 0.19 + tone * 0.03 : 0.15 + tone * 0.03;

    for (let s = 0; s <= segs; s++) {
      const t = s / segs;
      const taper = 1 - Math.pow(t, 1.45) * 0.9;
      const w = Math.max(0.001, halfW * taper);
      const y = h * t * (1 - t * 0.18);
      const lean = arch * Math.pow(t, 1.75);
      const cx = bx + dirX * lean;
      const cz = bz + dirZ * lean;

      const localAng = ang + twist * (0.45 + t * 0.55);
      const tanX = -Math.sin(localAng);
      const tanZ = Math.cos(localAng);

      // Soft root-to-tip lighting keeping roots lush medium-green (never harsh black)
      const shade = 0.68 + Math.pow(t, 0.78) * 0.36;
      const tipBoost = t * (isLight ? 0.075 : 0.045);
      const cr = clamp((baseR + tipBoost * 0.72) * shade, 0.15, 0.7);
      const cg = clamp((baseG + tipBoost) * shade, 0.27, 0.85);
      const cb = clamp((baseB + tipBoost * 0.3) * shade, 0.09, 0.4);

      const nx = dirX * (0.12 + t * 0.2);
      const nz = dirZ * (0.12 + t * 0.2);
      const ny = 0.97 - t * 0.07;

      positions.push(cx - tanX * w, y, cz - tanZ * w);
      positions.push(cx + tanX * w, y, cz + tanZ * w);
      normals.push(nx, ny, nz, nx, ny, nz);
      uvs.push(0, t, 1, t);
      colors.push(cr, cg, cb, 1, cr, cg, cb, 1);
    }

    for (let s = 0; s < segs; s++) {
      const o = vertOffset + s * 2;
      indices.push(o, o + 1, o + 2, o + 1, o + 3, o + 2);
    }
    vertOffset += (segs + 1) * 2;
  }

  const vd = new VertexData();
  vd.positions = positions;
  vd.normals = normals;
  vd.uvs = uvs;
  vd.colors = colors;
  vd.indices = indices;
  return vd;
}

/**
 * Small cupped natural wildflower head with slender stem and tiny basal leaves.
 */
function createWildflowerMesh(
  scene: Scene,
  name: string,
  petalColor: Color3,
  centerColor: Color3,
  petalRadius: number,
  petalCount: number,
  stemHeight: number,
  cupHeight = 0.009,
  withBasalLeaves = true,
): { mesh: Mesh; mats: PBRMaterial[] } {
  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  const colors: number[] = [];
  const indices: number[] = [];

  const addTri = (
    a: [number, number, number],
    b: [number, number, number],
    c: [number, number, number],
    col: Color3,
    n: [number, number, number],
  ) => {
    const base = positions.length / 3;
    positions.push(...a, ...b, ...c);
    normals.push(...n, ...n, ...n);
    uvs.push(0, 0, 1, 0, 0.5, 1);
    colors.push(col.r, col.g, col.b, 1, col.r, col.g, col.b, 1, col.r, col.g, col.b, 1);
    indices.push(base, base + 1, base + 2);
  };

  const stemColDark = new Color3(0.22, 0.36, 0.16);
  const stemColTop = new Color3(0.28, 0.44, 0.19);
  const sw = 0.0055;
  const leanX = 0.011;
  const leanZ = 0.007;
  addTri([-sw, 0, 0], [sw, 0, 0], [leanX, stemHeight, leanZ], stemColDark, [0, 0.15, 0.98]);
  addTri([0, 0, -sw], [0, 0, sw], [leanX, stemHeight, leanZ], stemColTop, [0.98, 0.15, 0]);

  if (withBasalLeaves) {
    const leafCol = new Color3(0.25, 0.4, 0.17);
    for (let li = 0; li < 2; li++) {
      const la = li * Math.PI + 0.58;
      const lr = Math.max(0.03, petalRadius * 0.85);
      const lx = Math.cos(la);
      const lz = Math.sin(la);
      const tx = -lz * 0.014;
      const tz = lx * 0.014;
      const by = stemHeight * 0.25;
      addTri(
        [-tx, by, -tz],
        [lx * lr, by + 0.025, lz * lr],
        [tx, by, tz],
        leafCol,
        [lx * 0.25, 0.94, lz * 0.25],
      );
    }
  }

  const hx = leanX;
  const hy = stemHeight;
  const hz = leanZ;
  for (let p = 0; p < petalCount; p++) {
    const a = (p / petalCount) * Math.PI * 2;
    const da = (Math.PI / petalCount) * 0.94;
    const r0 = petalRadius * 0.22;
    const rMid = petalRadius * 0.72;
    const r1 = petalRadius * (0.9 + (p % 2) * 0.1);
    const shade = 0.9 + (p % 2) * 0.07;
    const pCol = new Color3(petalColor.r * shade, petalColor.g * shade, petalColor.b * shade);
    const midY = hy + cupHeight * 0.9;
    const tipY = hy + cupHeight * 0.55;
    const cL = Math.cos(a - da * 0.55);
    const sL = Math.sin(a - da * 0.55);
    const cR = Math.cos(a + da * 0.55);
    const sR = Math.sin(a + da * 0.55);
    const cM = Math.cos(a);
    const sM = Math.sin(a);
    addTri(
      [hx + cL * r0, hy, hz + sL * r0],
      [hx + cL * rMid, midY, hz + sL * rMid],
      [hx + cR * r0, hy, hz + sR * r0],
      pCol,
      [cM * 0.12, 0.98, sM * 0.12],
    );
    addTri(
      [hx + cL * rMid, midY, hz + sL * rMid],
      [hx + cM * r1, tipY, hz + sM * r1],
      [hx + cR * rMid, midY, hz + sR * rMid],
      pCol,
      [cM * 0.22, 0.95, sM * 0.22],
    );
    addTri(
      [hx + cR * r0, hy, hz + sR * r0],
      [hx + cL * rMid, midY, hz + sL * rMid],
      [hx + cR * rMid, midY, hz + sR * rMid],
      pCol,
      [cM * 0.12, 0.98, sM * 0.12],
    );
  }

  const cr = petalRadius * 0.34;
  for (let s = 0; s < 5; s++) {
    const a0 = (s / 5) * Math.PI * 2;
    const a1 = ((s + 1) / 5) * Math.PI * 2;
    addTri(
      [hx, hy + 0.012, hz],
      [hx + Math.cos(a1) * cr, hy + 0.004, hz + Math.sin(a1) * cr],
      [hx + Math.cos(a0) * cr, hy + 0.004, hz + Math.sin(a0) * cr],
      centerColor,
      [0, 1, 0],
    );
  }

  const mesh = new Mesh(name, scene);
  const vd = new VertexData();
  vd.positions = positions;
  vd.normals = normals;
  vd.uvs = uvs;
  vd.colors = colors;
  vd.indices = indices;
  vd.applyToMesh(mesh, false);

  const vertMat = new PBRMaterial(`mat_${name}_vcol`, scene);
  vertMat.albedoColor = Color3.White();
  vertMat.metallic = 0.0;
  vertMat.roughness = 0.78;
  vertMat.backFaceCulling = false;
  vertMat.twoSidedLighting = true;
  vertMat.environmentIntensity = 0.78;
  mesh.material = vertMat;

  return { mesh, mats: [vertMat] };
}

/**
 * Spatial-chunked, multi-LOD AAA meadow vegetation system for Iron Lion Arena:
 * - 4×4 spatial partitioning (16 chunks of 10m × 10m) with automatic frustum culling
 * - 3 thin-instanced grass LOD tiers per chunk sharing ONE PBR material + dual GLSL/WGSL GPU wind shader
 *   - LOD0: 16 slender 3-segment curved blades (1.1–2.0 cm base width) for close eye-level realism
 *   - LOD1: 10 slim 2-segment curved blades matching LOD0 silhouette at mid distance
 *   - LOD2: 6 soft 1-segment blades keeping far courtyard meadow continuous & lush
 * - Zero CPU matrix uploads for wind animation (smooth travelling gusts run on GPU)
 * - Scales cleanly across Low, Medium, High, and Ultra quality profiles
 * - Sparse, small, muted wildflowers (white, yellow, light purple, occasional blush pink)
 * - Preserves climbing wall ivy & grounded corner shrubs
 */
export function buildVegetationSystem(
  scene: Scene,
  materials: MaterialLibrary,
  initialProfile: QualityProfile,
  getHeight: (x: number, z: number) => number,
  _getSoilWear: (x: number, z: number) => number,
  getRockClearance: (x: number, z: number) => number = () => 1,
  getRockEdgeBias: (x: number, z: number) => number = () => 0,
): VegetationResult {
  const root = new TransformNode('vegetation_root', scene);
  const extraMats: PBRMaterial[] = [];
  const flowerAnchors: Vector3[] = [];
  const half = ARENA_DIM.halfInterior; // 20m

  const gridN = 4; // 4×4 spatial chunks (10m × 10m each)
  const chunkSize = ARENA_DIM.interiorSize / gridN;

  // Shared thin-blade LOD geometry definitions (created once, shared across all 16 spatial chunks!)
  const lod0Vd = buildThinGrassClumpVertexData(16, 0.1, 0.31, 0.27, 1.0, 3, 9911);
  const lod1Vd = buildThinGrassClumpVertexData(10, 0.1, 0.3, 0.28, 1.28, 2, 6217);
  const lod2Vd = buildThinGrassClumpVertexData(6, 0.11, 0.28, 0.3, 1.65, 1, 3187);

  const chunks: GrassChunk[] = [];
  for (let cz = 0; cz < gridN; cz++) {
    for (let cx = 0; cx < gridN; cx++) {
      const minX = -half + cx * chunkSize;
      const maxX = minX + chunkSize;
      const minZ = -half + cz * chunkSize;
      const maxZ = minZ + chunkSize;

      const makeLodMesh = (lodIdx: number, vd: VertexData): Mesh => {
        const m = new Mesh(`grass_c${cx}_${cz}_lod${lodIdx}`, scene);
        vd.applyToMesh(m, false);
        m.material = materials.grassBlade;
        m.receiveShadows = true;
        m.parent = root;
        m.setEnabled(false);
        return m;
      };

      chunks.push({
        minX,
        maxX,
        minZ,
        maxZ,
        lod0: makeLodMesh(0, lod0Vd),
        lod1: makeLodMesh(1, lod1Vd),
        lod2: makeLodMesh(2, lod2Vd),
        hasData: false,
        currentLod: -1,
      });
    }
  }

  // Broadleaf clover rosettes tucked near rock rims & wall plinths
  const clover = createWildflowerMesh(
    scene,
    'weed_clover_proto',
    new Color3(0.28, 0.46, 0.2),
    new Color3(0.22, 0.38, 0.16),
    0.09,
    4,
    0.055,
    0.007,
    false,
  );
  extraMats.push(...clover.mats);
  clover.mesh.parent = root;

  // Sparse, small, muted meadow wildflowers: white, soft yellow, light purple, occasional blush pink
  const daisy = createWildflowerMesh(
    scene,
    'flower_daisy_proto',
    new Color3(0.86, 0.85, 0.8),
    new Color3(0.76, 0.64, 0.28),
    0.042,
    7,
    0.2,
    0.008,
  );
  const buttercup = createWildflowerMesh(
    scene,
    'flower_buttercup_proto',
    new Color3(0.82, 0.72, 0.3),
    new Color3(0.64, 0.52, 0.2),
    0.036,
    5,
    0.18,
    0.01,
  );
  const lavender = createWildflowerMesh(
    scene,
    'flower_lavender_proto',
    new Color3(0.68, 0.58, 0.76),
    new Color3(0.52, 0.43, 0.6),
    0.034,
    5,
    0.2,
    0.009,
  );
  const campion = createWildflowerMesh(
    scene,
    'flower_pink_proto',
    new Color3(0.8, 0.6, 0.66),
    new Color3(0.64, 0.46, 0.5),
    0.036,
    5,
    0.19,
    0.009,
  );
  extraMats.push(...daisy.mats, ...buttercup.mats, ...lavender.mats, ...campion.mats);
  daisy.mesh.parent = root;
  buttercup.mesh.parent = root;
  lavender.mesh.parent = root;
  campion.mesh.parent = root;

  // Climbing ivy & volumetric corner shrubs
  const frondProto = MeshBuilder.CreatePlane('ivy_frond_proto', { width: 1.12, height: 1.44 }, scene);
  frondProto.material = materials.leafCard;
  frondProto.receiveShadows = true;
  frondProto.parent = root;

  const ivyClusters = [
    { wall: 'south', x: -14.8, h: 6.4, n: 26 },
    { wall: 'south', x: -6.2, h: 5.2, n: 22 },
    { wall: 'south', x: 6.2, h: 4.8, n: 20 },
    { wall: 'south', x: 14.5, h: 5.6, n: 22 },
    { wall: 'west', z: -14.2, h: 6.2, n: 24 },
    { wall: 'west', z: -4.2, h: 5.1, n: 18 },
    { wall: 'west', z: 9.8, h: 5.8, n: 20 },
    { wall: 'east', z: -13.8, h: 6.0, n: 24 },
    { wall: 'east', z: -3.5, h: 4.6, n: 18 },
    { wall: 'east', z: 11.4, h: 5.4, n: 20 },
    { wall: 'north', x: -14.0, h: 5.6, n: 20 },
    { wall: 'north', x: 13.8, h: 5.8, n: 20 },
    { wall: 'north', x: -4.6, h: 4.6, n: 16 },
    { wall: 'north', x: 4.6, h: 4.6, n: 16 },
  ];

  const shrubSpots: { pos: Vector3; scale: number; cards: number }[] = [
    { pos: new Vector3(-half + 1.35, 0.36, -half + 1.95), scale: 0.92, cards: 15 },
    { pos: new Vector3(half - 1.35, 0.36, -half + 1.95), scale: 0.92, cards: 15 },
    { pos: new Vector3(-half + 1.35, 0.36, half - 1.95), scale: 0.92, cards: 15 },
    { pos: new Vector3(half - 1.35, 0.36, half - 1.95), scale: 0.92, cards: 15 },
    { pos: new Vector3(-6.4, 0.32, -half + 1.15), scale: 0.78, cards: 12 },
    { pos: new Vector3(6.4, 0.32, -half + 1.15), scale: 0.78, cards: 12 },
    { pos: new Vector3(-half + 1.0, 0.3, -9.2), scale: 0.72, cards: 11 },
    { pos: new Vector3(half - 1.0, 0.3, -9.2), scale: 0.72, cards: 11 },
  ];

  const tmpM = new Matrix();
  const tmpQ = new Quaternion();
  const tmpP = new Vector3();
  const tmpS = new Vector3();

  let activeProfile = initialProfile;
  let lastLodCamX = 1e9;
  let lastLodCamZ = 1e9;
  let instanceCount = 0;

  const meadowMask = (x: number, z: number): number => {
    const r = Math.hypot(x, z);
    if (r < ARENA_DIM.well.outerRadius + 0.16) return 0;

    const rockClear = getRockClearance(x, z);
    if (rockClear < 0.24) return 0;

    const rockEdge = getRockEdgeBias(x, z);
    const wallDist = Math.min(half - Math.abs(x), half - Math.abs(z));
    const wallBorder = 1 - smoothRange(0.2, 2.8, wallDist);

    const macro = fbm2D(x * 0.16 + 3.2, z * 0.16 - 4.7, 3, 307);
    const midPatch = fbm2D(x * 0.38 - 7.1, z * 0.38 + 5.3, 2, 829);

    return clamp((0.78 + macro * 0.2 + midPatch * 0.16 + wallBorder * 0.14 + rockEdge * 0.2) * rockClear, 0, 1);
  };

  const applyBuffer = (mesh: Mesh, mats: number[], cols?: number[]) => {
    if (mats.length > 0) {
      mesh.setEnabled(true);
      mesh.thinInstanceSetBuffer('matrix', new Float32Array(mats), 16, true);
      if (cols && cols.length > 0) {
        mesh.thinInstanceSetBuffer('color', new Float32Array(cols), 4, true);
      }
      mesh.refreshBoundingInfo();
    } else {
      mesh.setEnabled(false);
    }
  };

  const updateChunkLods = (camX: number, camZ: number, force = false) => {
    if (!force && Math.hypot(camX - lastLodCamX, camZ - lastLodCamZ) < 0.25) return;
    lastLodCamX = camX;
    lastLodCamZ = camZ;

    const nearD = activeProfile.grassLodNearDist;
    const midD = activeProfile.grassLodMidDist;
    const farD = activeProfile.grassLodFarDist;

    for (let i = 0; i < chunks.length; i++) {
      const c = chunks[i];
      if (!c.hasData) {
        c.lod0.setEnabled(false);
        c.lod1.setEnabled(false);
        c.lod2.setEnabled(false);
        c.currentLod = -1;
        continue;
      }
      // Closest point on the 10m×10m chunk AABB to the player camera
      const qx = clamp(camX, c.minX, c.maxX);
      const qz = clamp(camZ, c.minZ, c.maxZ);
      const d = Math.hypot(camX - qx, camZ - qz);

      const nextLod: -1 | 0 | 1 | 2 = d <= nearD ? 0 : d <= midD ? 1 : d <= farD ? 2 : -1;
      if (nextLod !== c.currentLod || force) {
        c.currentLod = nextLod;
        c.lod0.setEnabled(nextLod === 0);
        c.lod1.setEnabled(nextLod === 1);
        c.lod2.setEnabled(nextLod === 2);
      }
    }
  };

  const populate = (profile: QualityProfile) => {
    activeProfile = profile;
    const density = profile.grassDensity;
    materials.grassWind.windStrength = profile.windStrength;

    const rng = createRng(5179);
    instanceCount = 0;
    flowerAnchors.length = 0;

    // Accumulate thin-instance matrices & colors per spatial 10m×10m chunk
    const chunkMats: number[][] = chunks.map(() => []);
    const chunkCols: number[][] = chunks.map(() => []);

    const cellStep = 0.52 / Math.sqrt(Math.max(0.35, density));
    for (let gx = -half + 0.28; gx <= half - 0.28; gx += cellStep) {
      for (let gz = -half + 0.28; gz <= half - 0.28; gz += cellStep) {
        const warpX = (fbm2D(gx * 0.28 + 1.7, gz * 0.28 - 3.3, 2, 709) - 0.5) * cellStep * 1.2;
        const warpZ = (fbm2D(gx * 0.28 - 5.1, gz * 0.28 + 2.9, 2, 919) - 0.5) * cellStep * 1.2;
        const x = gx + warpX;
        const z = gz + warpZ;
        if (Math.abs(x) > half - 0.16 || Math.abs(z) > half - 0.16) continue;

        const mask = meadowMask(x, z);
        if (mask < 0.12) continue;

        const ix = clamp(Math.floor((x + half) / chunkSize), 0, gridN - 1);
        const iz = clamp(Math.floor((z + half) / chunkSize), 0, gridN - 1);
        const cIdx = iz * gridN + ix;

        const r = Math.hypot(x, z);
        const rockEdge = getRockEdgeBias(x, z);
        const gy = getHeight(x, z);
        const wallDist = Math.min(half - Math.abs(x), half - Math.abs(z));
        const inWallShade = wallDist < 2.8;
        const inCentralArena = r < 6.2;

        const lightPatch = smoothRange(0.42, 0.82, fbm2D(x * 0.19 - 3, z * 0.19 + 9, 2, 419));
        const olivePatch = smoothRange(0.5, 0.86, fbm2D(x * 0.24 + 8.4, z * 0.24 + 3.1, 2, 1217));
        const heightVar = fbm2D(x * 0.3 + 9.4, z * 0.3 - 6.1, 2, 613);

        const scaleXZ = 1.0 + rng() * 0.52 * (0.75 + mask * 0.3);
        const tallBonus = !inCentralArena && (inWallShade || rockEdge > 0.2 || heightVar > 0.56) ? 0.32 : 0;
        const scaleY = (inCentralArena ? 0.68 : 0.82) + rng() * 0.42 + tallBonus * rng();

        tmpP.set(x, gy - 0.024, z);
        Quaternion.RotationYawPitchRollToRef(rng() * Math.PI * 2, (rng() - 0.5) * 0.14, (rng() - 0.5) * 0.14, tmpQ);
        tmpS.set(scaleXZ, scaleY, scaleXZ);
        Matrix.ComposeToRef(tmpS, tmpQ, tmpP, tmpM);

        const shade = (inWallShade ? 0.85 : 0.91) + rng() * 0.11;
        const cr = clamp((0.9 + lightPatch * 0.12 + olivePatch * 0.04 + (rng() - 0.5) * 0.08) * shade, 0.72, 1.05);
        const cg = clamp((0.97 + lightPatch * 0.08 - olivePatch * 0.05 + (rng() - 0.5) * 0.08) * shade, 0.78, 1.08);
        const cb = clamp((0.86 + lightPatch * 0.04 - olivePatch * 0.06 + (rng() - 0.5) * 0.05) * shade, 0.64, 0.96);

        chunkMats[cIdx].push(...tmpM.toArray());
        chunkCols[cIdx].push(cr, cg, cb, 1);
        instanceCount++;
      }
    }

    for (let i = 0; i < chunks.length; i++) {
      const c = chunks[i];
      const mats = chunkMats[i];
      const cols = chunkCols[i];
      c.hasData = mats.length > 0;
      if (c.hasData) {
        const matBuf = new Float32Array(mats);
        const colBuf = new Float32Array(cols);
        for (const m of [c.lod0, c.lod1, c.lod2]) {
          m.thinInstanceSetBuffer('matrix', matBuf, 16, true);
          m.thinInstanceSetBuffer('color', colBuf, 4, true);
          m.refreshBoundingInfo();
        }
      }
    }

    // Subtle broadleaf clover rosettes tucked near rock rims & wall plinths
    const cloverMats: number[] = [];
    const cloverCols: number[] = [];
    const cloverCount = Math.min(130, Math.round(95 * density));
    for (let i = 0; i < cloverCount; i++) {
      const cx = (rng() * 2 - 1) * (half - 0.6);
      const cz = (rng() * 2 - 1) * (half - 0.6);
      if (Math.hypot(cx, cz) < ARENA_DIM.well.outerRadius + 0.4) continue;
      if (getRockClearance(cx, cz) < 0.35) continue;
      const rockEdge = getRockEdgeBias(cx, cz);
      const wallDist = Math.min(half - Math.abs(cx), half - Math.abs(cz));
      if (rockEdge < 0.14 && wallDist > 3.2 && rng() > 0.22) continue;
      const gy = getHeight(cx, cz);
      const s = 0.7 + rng() * 0.58;
      tmpP.set(cx, gy - 0.018, cz);
      Quaternion.RotationYawPitchRollToRef(rng() * Math.PI * 2, (rng() - 0.5) * 0.14, (rng() - 0.5) * 0.14, tmpQ);
      tmpS.set(s, s * 0.52, s);
      Matrix.ComposeToRef(tmpS, tmpQ, tmpP, tmpM);
      cloverMats.push(...tmpM.toArray());
      const v = 0.86 + rng() * 0.14;
      cloverCols.push(v * 0.94, v, v * 0.88, 1);
      instanceCount++;
    }
    applyBuffer(clover.mesh, cloverMats, cloverCols);

    // Sparse low-to-medium natural wildflowers (capped cleanly so even Ultra keeps grass dominant)
    const daisyMats: number[] = [];
    const daisyCols: number[] = [];
    const butterMats: number[] = [];
    const butterCols: number[] = [];
    const lavenderMats: number[] = [];
    const lavenderCols: number[] = [];
    const pinkMats: number[] = [];
    const pinkCols: number[] = [];
    const placedFlowers: { x: number; z: number }[] = [];
    const driftCount = Math.min(14, Math.round(9 * density) + 3);

    for (let d = 0; d < driftCount; d++) {
      const cx = (rng() * 2 - 1) * (half - 1.6);
      const cz = (rng() * 2 - 1) * (half - 1.6);
      if (meadowMask(cx, cz) < 0.45) continue;

      const spPick = rng();
      const species =
        spPick < 0.38 ? 'daisy' : spPick < 0.65 ? 'buttercup' : spPick < 0.87 ? 'lavender' : 'pink';
      const bloomsInDrift = 3 + Math.floor(rng() * 4);
      flowerAnchors.push(new Vector3(cx, getHeight(cx, cz) + 0.25, cz));

      let attempts = 0;
      let added = 0;
      while (added < bloomsInDrift && attempts < bloomsInDrift * 5) {
        attempts++;
        const a = rng() * Math.PI * 2;
        const dist = 0.65 + Math.pow(rng(), 0.72) * 3.4;
        const fx = cx + Math.cos(a) * dist;
        const fz = cz + Math.sin(a) * dist;
        if (Math.abs(fx) > half - 0.6 || Math.abs(fz) > half - 0.6) continue;
        if (getRockClearance(fx, fz) < 0.44) continue;
        if (meadowMask(fx, fz) < 0.4) continue;

        let tooClose = false;
        for (let pi = 0; pi < placedFlowers.length; pi++) {
          const pf = placedFlowers[pi];
          if ((fx - pf.x) * (fx - pf.x) + (fz - pf.z) * (fz - pf.z) < 0.75 * 0.75) {
            tooClose = true;
            break;
          }
        }
        if (tooClose) continue;
        placedFlowers.push({ x: fx, z: fz });

        const fy = getHeight(fx, fz);
        const s = 0.72 + rng() * 0.34;
        tmpP.set(fx, fy - 0.02, fz);
        Quaternion.RotationYawPitchRollToRef(rng() * Math.PI * 2, (rng() - 0.5) * 0.24, (rng() - 0.5) * 0.24, tmpQ);
        tmpS.set(s, s * (0.85 + rng() * 0.3), s);
        Matrix.ComposeToRef(tmpS, tmpQ, tmpP, tmpM);

        const fShade = 0.84 + rng() * 0.16;
        const fWarm = (rng() - 0.5) * 0.07;
        const cr = clamp(fShade + fWarm, 0.72, 0.98);
        const cg = clamp(fShade + fWarm * 0.2, 0.72, 0.98);
        const cb = clamp(fShade - fWarm * 0.4, 0.7, 0.98);

        if (species === 'daisy') {
          daisyMats.push(...tmpM.toArray());
          daisyCols.push(cr, cg, cb, 1);
        } else if (species === 'buttercup') {
          butterMats.push(...tmpM.toArray());
          butterCols.push(cr, cg, cb, 1);
        } else if (species === 'lavender') {
          lavenderMats.push(...tmpM.toArray());
          lavenderCols.push(cr, cg, cb, 1);
        } else {
          pinkMats.push(...tmpM.toArray());
          pinkCols.push(cr, cg, cb, 1);
        }
        added++;
        instanceCount++;
      }
    }

    applyBuffer(daisy.mesh, daisyMats, daisyCols);
    applyBuffer(buttercup.mesh, butterMats, butterCols);
    applyBuffer(lavender.mesh, lavenderMats, lavenderCols);
    applyBuffer(campion.mesh, pinkMats, pinkCols);

    // Climbing ivy hugging wall stone faces tightly + grounded corner shrubs
    const frondDensity = clamp(density, 0.5, 1.25);
    const frondMats: number[] = [];
    const frondCols: number[] = [];
    for (const cl of ivyClusters) {
      const count = Math.max(8, Math.round(cl.n * frondDensity));
      for (let i = 0; i < count; i++) {
        const ly = 0.14 + Math.pow(rng(), 1.15) * cl.h;
        const spread = (rng() - 0.5) * 3.0 * (1 - (ly / (cl.h + 1.4)) * 0.62);
        const wallOff =
          ly < ARENA_DIM.plinthHeight + 0.18
            ? ARENA_DIM.plinthDepth + 0.05 + rng() * 0.06
            : 0.06 + rng() * 0.08;
        let px = 0;
        let pz = 0;
        let yaw = 0;
        if (cl.wall === 'north') {
          px = (cl.x ?? 0) + spread;
          pz = half - wallOff;
          yaw = 0;
        } else if (cl.wall === 'south') {
          px = (cl.x ?? 0) + spread;
          pz = -half + wallOff;
          yaw = Math.PI;
        } else if (cl.wall === 'west') {
          px = -half + wallOff;
          pz = (cl.z ?? 0) + spread;
          yaw = -Math.PI * 0.5;
        } else {
          px = half - wallOff;
          pz = (cl.z ?? 0) + spread;
          yaw = Math.PI * 0.5;
        }
        const s = 0.72 + rng() * 0.86;
        tmpP.set(px, ly, pz);
        Quaternion.RotationYawPitchRollToRef(
          yaw + (rng() - 0.5) * 0.36,
          (rng() - 0.5) * 0.18,
          (rng() - 0.5) * 0.58,
          tmpQ,
        );
        tmpS.set(s, s * (0.9 + rng() * 0.22), 1);
        Matrix.ComposeToRef(tmpS, tmpQ, tmpP, tmpM);
        frondMats.push(...tmpM.toArray());
        const vShade = clamp(0.66 + (ly / cl.h) * 0.28 + (rng() - 0.5) * 0.12, 0.52, 0.98);
        frondCols.push(vShade * 0.95, vShade, vShade * 0.87, 1);
        instanceCount++;
      }
    }

    for (const spot of shrubSpots) {
      const gy = getHeight(spot.pos.x, spot.pos.z);
      const cards = Math.max(7, Math.round(spot.cards * frondDensity));
      for (let k = 0; k < cards; k++) {
        const a = (k / cards) * Math.PI * 2 + rng() * 0.45;
        const inner = k < cards * 0.4;
        const rad = inner ? 0.14 + rng() * 0.2 : 0.28 + rng() * 0.26;
        const s = spot.scale * (inner ? 0.65 + rng() * 0.35 : 0.55 + rng() * 0.48);
        tmpP.set(
          spot.pos.x + Math.cos(a) * rad,
          gy + spot.pos.y * (inner ? 1.0 : 0.78) + (rng() - 0.35) * 0.16,
          spot.pos.z + Math.sin(a) * rad,
        );
        Quaternion.RotationYawPitchRollToRef(a, 0.28 + rng() * 0.52, (rng() - 0.5) * 0.42, tmpQ);
        tmpS.set(s, s * 0.92, 1);
        Matrix.ComposeToRef(tmpS, tmpQ, tmpP, tmpM);
        frondMats.push(...tmpM.toArray());
        const bShade = inner ? 0.56 + rng() * 0.12 : 0.76 + rng() * 0.16;
        frondCols.push(bShade * 0.93, bShade, bShade * 0.85, 1);
        instanceCount++;
      }
    }

    applyBuffer(frondProto, frondMats, frondCols);

    // Refresh chunk LOD selection immediately for current camera location
    updateChunkLods(0, -13, true);
  };

  populate(initialProfile);

  const update = (dt: number, cameraPos?: Vector3) => {
    // Advance GPU vertex wind shader clock (zero CPU matrix updates!)
    materials.grassWind.windTime += dt;
    if (cameraPos) {
      updateChunkLods(cameraPos.x, cameraPos.z);
    }
  };

  return {
    root,
    get instanceCount() {
      return instanceCount;
    },
    flowerAnchors,
    applyQuality: (profile: QualityProfile) => populate(profile),
    update,
    dispose: () => {
      for (const m of extraMats) m.dispose();
      root.dispose();
    },
  };
}
