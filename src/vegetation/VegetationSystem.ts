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
import { loadGrassGlbAssets, type LoadedGrassAssets } from './grassAssets';

export interface VegetationAssetStats {
  primaryGlbLoaded: boolean;
  meadowGlbLoaded: boolean;
  primaryClumpCount: number;
  meadowClumpCount: number;
  fallbackLod0ClumpCount: number;
  otherInstanceCount: number;
  totalInstanceCount: number;
  primaryTrisPerClump: number;
  meadowTrisPerClump: number;
}

export interface VegetationResult {
  root: TransformNode;
  instanceCount: number;
  flowerAnchors: Vector3[];
  loadGlbAssets: (isCancelled?: () => boolean) => Promise<void>;
  getShadowCasters: () => Mesh[];
  getAssetStats: () => VegetationAssetStats;
  applyQuality: (profile: QualityProfile) => void;
  update: (dt: number, cameraPos?: Vector3) => void;
  dispose: () => void;
}

interface GrassChunk {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  /** Real GLB primary clump (grass-clump-v1-lod0.glb) — alpha-masked normal-mapped focal tufts */
  lod0Primary: Mesh | null;
  /** Real GLB secondary clump (medium-meadow-grass-clump-25-cm-game-ready.glb) — opaque 25cm meadow fill */
  lod0Meadow: Mesh | null;
  /** Procedural curved thin-blade LOD0 used immediately on frame 1 and as fallback if GLBs fail to load */
  lod0Fallback: Mesh;
  /** Mid-distance matched meadow blade clumps (10 curved 2-seg blades) */
  lod1: Mesh;
  /** Far-distance ultra-light meadow blades (6 1-seg blades) */
  lod2: Mesh;
  hasPrimaryData: boolean;
  hasMeadowData: boolean;
  hasFallbackData: boolean;
  currentLod: -1 | 0 | 1 | 2;
}

/**
 * Generates shared VertexData for a thin, narrow, naturally curved grass clump prototype.
 * Used for seamless mid/far LOD transitions (tuned to match the GLB grass meadow palette)
 * and as an instant frame-1 / offline fallback before GLB assets finish loading.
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
    const halfW = (0.0058 + rng() * 0.0048) * widthMult;
    const arch = (0.055 + rng() * 0.14) * (h / 0.27);
    const twist = (rng() - 0.5) * 0.95;
    const dirX = Math.cos(ang + twist * 0.4);
    const dirZ = Math.sin(ang + twist * 0.4);

    // Calibrated to harmonize seamlessly with the loaded GLB grass avg RGB [113, 131, 64]
    const tone = rng();
    const isOlive = tone < 0.24;
    const isLight = !isOlive && tone < 0.58;
    const baseR = isOlive ? 0.34 + tone * 0.06 : isLight ? 0.39 + tone * 0.06 : 0.28 + tone * 0.05;
    const baseG = isOlive ? 0.43 + tone * 0.06 : isLight ? 0.53 + tone * 0.06 : 0.44 + tone * 0.06;
    const baseB = isOlive ? 0.17 + tone * 0.03 : isLight ? 0.21 + tone * 0.03 : 0.16 + tone * 0.03;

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

      const shade = 0.72 + Math.pow(t, 0.78) * 0.32;
      const tipBoost = t * (isLight ? 0.07 : 0.045);
      const cr = clamp((baseR + tipBoost * 0.74) * shade, 0.18, 0.72);
      const cg = clamp((baseG + tipBoost) * shade, 0.28, 0.84);
      const cb = clamp((baseB + tipBoost * 0.32) * shade, 0.1, 0.42);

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

/** Creates a subtle low-poly meadow wildflower or clover rosette prototype with baked vertex colors. */
function createWildflowerMesh(
  scene: Scene,
  name: string,
  petalColor: Color3,
  centerColor: Color3,
  petalRadius: number,
  petalCount: number,
  stemHeight: number,
  cupHeight: number,
  withBasalLeaves = true,
): { mesh: Mesh; mats: PBRMaterial[] } {
  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  const colors: number[] = [];
  const indices: number[] = [];
  let vi = 0;

  const addTri = (
    p0: [number, number, number],
    p1: [number, number, number],
    p2: [number, number, number],
    col: Color3,
    n: [number, number, number],
  ) => {
    positions.push(...p0, ...p1, ...p2);
    normals.push(...n, ...n, ...n);
    uvs.push(0, 0, 1, 0, 0.5, 1);
    colors.push(col.r, col.g, col.b, 1, col.r, col.g, col.b, 1, col.r, col.g, col.b, 1);
    indices.push(vi, vi + 1, vi + 2);
    vi += 3;
  };

  const stemColDark = new Color3(0.24, 0.36, 0.16);
  const stemColTop = new Color3(0.32, 0.48, 0.2);
  const sw = 0.008;
  const leanX = 0.01;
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
 * Spatial-chunked, multi-LOD AAA meadow vegetation system integrating both real GLB grass assets:
 * - Primary GLB (`grass-clump-v1-lod0.glb`): lush alpha-masked, normal-mapped clumps at LOD0
 * - Secondary GLB (`medium-meadow-grass-clump-25-cm-game-ready.glb`): dense opaque 25cm meadow clumps at LOD0
 * - 4×4 spatial partitioning (16 chunks of 10m × 10m) with automatic frustum culling
 * - Seamless LOD1 (10-blade 2-seg) and LOD2 (6-blade 1-seg) transitions keeping distant courtyard lush & fast
 * - Unified dual GLSL/WGSL GPU vertex wind shader with root-locking across all grass assets
 * - Configurable shadow modes (`none` / `receive` / `cast_opaque`) per quality profile
 * - Preserves sparse wildflowers, clover rosettes, climbing wall ivy, and corner shrubs
 */
export function buildVegetationSystem(
  scene: Scene,
  materials: MaterialLibrary,
  initialProfile: QualityProfile,
  getHeight: (x: number, z: number) => number,
  _getSoilWear: (x: number, z: number) => number,
  getRockClearance: (x: number, z: number) => number = () => 1,
  getRockEdgeBias: (x: number, z: number) => number = () => 0,
  onAssetsReady?: () => void,
): VegetationResult {
  const root = new TransformNode('vegetation_root', scene);
  const extraMats: PBRMaterial[] = [];
  const flowerAnchors: Vector3[] = [];
  const half = ARENA_DIM.halfInterior; // 20m

  const gridN = 4; // 4×4 spatial chunks (10m × 10m each)
  const chunkSize = ARENA_DIM.interiorSize / gridN;

  // Shared thin-blade LOD geometry definitions (tight baseSpread respects well/wall margins; high blade count fills gaps)
  const lod0FallbackVd = buildThinGrassClumpVertexData(20, 0.11, 0.31, 0.19, 1.25, 3, 9911);
  const lod1Vd = buildThinGrassClumpVertexData(16, 0.11, 0.3, 0.21, 1.48, 2, 6217);
  const lod2Vd = buildThinGrassClumpVertexData(10, 0.12, 0.28, 0.24, 1.75, 1, 3187);

  const chunks: GrassChunk[] = [];
  for (let cz = 0; cz < gridN; cz++) {
    for (let cx = 0; cx < gridN; cx++) {
      const minX = -half + cx * chunkSize;
      const maxX = minX + chunkSize;
      const minZ = -half + cz * chunkSize;
      const maxZ = minZ + chunkSize;

      const makeLodMesh = (label: string, vd: VertexData): Mesh => {
        const m = new Mesh(`grass_c${cx}_${cz}_${label}`, scene);
        vd.applyToMesh(m, false);
        m.material = materials.grassBlade;
        m.receiveShadows = true;
        m.thinInstanceEnablePicking = false;
        m.parent = root;
        m.setEnabled(false);
        return m;
      };

      chunks.push({
        minX,
        maxX,
        minZ,
        maxZ,
        lod0Primary: null,
        lod0Meadow: null,
        lod0Fallback: makeLodMesh('lod0_fb', lod0FallbackVd),
        lod1: makeLodMesh('lod1', lod1Vd),
        lod2: makeLodMesh('lod2', lod2Vd),
        hasPrimaryData: false,
        hasMeadowData: false,
        hasFallbackData: false,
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

  let loadedAssets: LoadedGrassAssets | null = null;
  let activeProfile = initialProfile;
  let lastLodCamX = 0;
  let lastLodCamZ = -13;
  let hasLodCam = false;
  let disposed = false;

  let instanceCount = 0;
  let primaryClumpCount = 0;
  let meadowClumpCount = 0;
  let fallbackLod0ClumpCount = 0;
  let otherInstanceCount = 0;

  // Architectural obstacle exclusion matching StoneWalls, SouthGate, and CentralWell exact footprints
  const gateHalfW = ARENA_DIM.gate.blockWidth * 0.5 + 0.36;
  const towerInner = half + 0.85 - (ARENA_DIM.cornerTowerSize + 0.64) * 0.5 - 0.08;
  const buttHalfW = ARENA_DIM.buttressWidth * 0.5 + 0.08;
  const buttDepth = ARENA_DIM.buttressDepth + 0.22;
  const wallMargin = ARENA_DIM.plinthDepth + 0.1;

  const isInsideArchitecture = (x: number, z: number): boolean => {
    // Curtain wall plinth perimeter
    if (Math.abs(x) > half - wallMargin || Math.abs(z) > half - wallMargin) return true;
    // Central limestone well curb & opening
    if (Math.hypot(x, z) < ARENA_DIM.well.outerRadius + 0.22) return true;
    // Projecting South Gatehouse piers & closed doors
    if (Math.abs(x) < gateHalfW && z < -half + 1.78) return true;
    // Four corner bastion keep towers
    if (Math.abs(x) > towerInner && Math.abs(z) > towerInner) return true;
    // South stepped buttresses
    if (z < -half + buttDepth && (Math.abs(x + 11.5) < buttHalfW || Math.abs(x - 11.5) < buttHalfW)) {
      return true;
    }
    // North, West, East stepped buttresses
    for (const bp of [-11.2, -3.7, 3.7, 11.2]) {
      if (z > half - buttDepth && Math.abs(x - bp) < buttHalfW) return true;
      if (x < -half + buttDepth && Math.abs(z - bp) < buttHalfW) return true;
      if (x > half - buttDepth && Math.abs(z - bp) < buttHalfW) return true;
    }
    return false;
  };

  const meadowMask = (x: number, z: number): number => {
    if (isInsideArchitecture(x, z)) return 0;

    const rockClear = getRockClearance(x, z);
    if (rockClear < 0.26) return 0;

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

  const attachGlbChunkMeshes = () => {
    if (!loadedAssets) return;
    for (let i = 0; i < chunks.length; i++) {
      const c = chunks[i];
      const cx = i % gridN;
      const cz = Math.floor(i / gridN);

      if (loadedAssets.primary && !c.lod0Primary) {
        const m = new Mesh(`grass_c${cx}_${cz}_glb_primary`, scene);
        loadedAssets.primary.geometry.applyToMesh(m);
        m.material = loadedAssets.primary.material;
        m.hasVertexAlpha = false;
        m.thinInstanceEnablePicking = false;
        m.parent = root;
        m.setEnabled(false);
        c.lod0Primary = m;
      }

      if (loadedAssets.meadow && !c.lod0Meadow) {
        const m = new Mesh(`grass_c${cx}_${cz}_glb_meadow`, scene);
        loadedAssets.meadow.geometry.applyToMesh(m);
        m.material = loadedAssets.meadow.material;
        m.hasVertexAlpha = false;
        m.thinInstanceEnablePicking = false;
        m.parent = root;
        m.setEnabled(false);
        c.lod0Meadow = m;
      }
    }
  };

  const applyShadowSettings = () => {
    const receive = activeProfile.grassShadowMode !== 'none';
    for (const c of chunks) {
      if (c.lod0Primary) c.lod0Primary.receiveShadows = receive;
      if (c.lod0Meadow) c.lod0Meadow.receiveShadows = receive;
      c.lod0Fallback.receiveShadows = receive;
      c.lod1.receiveShadows = receive;
      c.lod2.receiveShadows = receive;
    }
  };

  const hasAnyGlb = () => !!(loadedAssets?.primary || loadedAssets?.meadow);

  const updateChunkLods = (camX: number, camZ: number, force = false) => {
    if (!force && hasLodCam && Math.hypot(camX - lastLodCamX, camZ - lastLodCamZ) < 0.25) return;
    lastLodCamX = camX;
    lastLodCamZ = camZ;
    hasLodCam = true;

    const accentD = activeProfile.primaryAccentDist;
    const nearD = activeProfile.grassLodNearDist;
    const midD = activeProfile.grassLodMidDist;
    const farD = activeProfile.grassLodFarDist;
    const useGlb = hasAnyGlb() && nearD > 0;

    for (let i = 0; i < chunks.length; i++) {
      const c = chunks[i];
      const hasAny = c.hasPrimaryData || c.hasMeadowData || c.hasFallbackData;
      if (!hasAny) {
        c.lod0Primary?.setEnabled(false);
        c.lod0Meadow?.setEnabled(false);
        c.lod0Fallback.setEnabled(false);
        c.lod1.setEnabled(false);
        c.lod2.setEnabled(false);
        c.currentLod = -1;
        continue;
      }
      // Closest point on the 10m×10m chunk AABB to the player camera
      const qx = clamp(camX, c.minX, c.maxX);
      const qz = clamp(camZ, c.minZ, c.maxZ);
      const d = Math.hypot(camX - qx, camZ - qz);

      const nextLod: -1 | 0 | 1 | 2 =
        nearD > 0 && d <= nearD ? 0 : d <= midD ? 1 : d <= farD ? 2 : -1;
      const showPrimaryAccent = useGlb && nextLod === 0 && accentD > 0 && d <= accentD && c.hasPrimaryData;
      const primaryActive = c.lod0Primary?.isEnabled() ?? false;

      if (nextLod !== c.currentLod || showPrimaryAccent !== primaryActive || force) {
        c.currentLod = nextLod;
        if (nextLod === 0 && useGlb) {
          c.lod0Primary?.setEnabled(showPrimaryAccent);
          c.lod0Meadow?.setEnabled(c.hasMeadowData);
          c.lod0Fallback.setEnabled(false);
          // Curved 16-blade supporting meadow carpet fills every gap seamlessly beneath & between GLB clumps
          c.lod1.setEnabled(c.hasFallbackData);
          c.lod2.setEnabled(false);
        } else if (nextLod === 0) {
          c.lod0Primary?.setEnabled(false);
          c.lod0Meadow?.setEnabled(false);
          c.lod0Fallback.setEnabled(c.hasFallbackData);
          c.lod1.setEnabled(false);
          c.lod2.setEnabled(false);
        } else {
          c.lod0Primary?.setEnabled(false);
          c.lod0Meadow?.setEnabled(false);
          c.lod0Fallback.setEnabled(false);
          c.lod1.setEnabled(nextLod === 1 && c.hasFallbackData);
          c.lod2.setEnabled(nextLod === 2 && c.hasFallbackData);
        }
      }
    }
  };

  const syncWindStrength = (strength: number) => {
    materials.grassWind.windStrength = strength;
    if (loadedAssets?.primary) {
      loadedAssets.primary.windPlugin.windStrength = strength;
    }
    if (loadedAssets?.meadow) {
      loadedAssets.meadow.windPlugin.windStrength = strength * 0.92;
    }
  };

  const syncTotalInstanceCount = () => {
    instanceCount =
      (hasAnyGlb() ? primaryClumpCount + meadowClumpCount : fallbackLod0ClumpCount) + otherInstanceCount;
  };

  /** Populates ONLY the GLB grass thin-instance layers (no rebuild of procedural grass, flowers, ivy, or shrubs). */
  const populateGlbLayers = (profile: QualityProfile) => {
    activeProfile = profile;
    syncWindStrength(profile.windStrength);
    attachGlbChunkMeshes();

    const rngPrimary = createRng(8831);
    const rngMeadow = createRng(3517);
    primaryClumpCount = 0;
    meadowClumpCount = 0;

    // Selective foreground accent layer (`grass-clump-v1-lod0.glb` — disabled on Low to avoid alpha overdraw)
    const primaryMats: number[][] = chunks.map(() => []);
    const primaryCols: number[][] = chunks.map(() => []);
    const primaryPositionsByChunk: { x: number; z: number }[][] = chunks.map(() => []);
    if (loadedAssets?.primary && profile.primaryGlbDensity > 0 && profile.primaryAccentDist > 0) {
      const pStep = 2.0 / Math.sqrt(Math.max(0.15, profile.primaryGlbDensity));
      for (let gx = -half + 0.5; gx <= half - 0.5; gx += pStep) {
        for (let gz = -half + 0.5; gz <= half - 0.5; gz += pStep) {
          const jitterX = (rngPrimary() - 0.5) * pStep * 0.88;
          const jitterZ = (rngPrimary() - 0.5) * pStep * 0.88;
          const warpX = (fbm2D(gx * 0.24 + 4.1, gz * 0.24 - 2.7, 2, 1301) - 0.5) * pStep * 0.75;
          const warpZ = (fbm2D(gx * 0.24 - 6.3, gz * 0.24 + 5.1, 2, 1453) - 0.5) * pStep * 0.75;
          const x = gx + jitterX + warpX;
          const z = gz + jitterZ + warpZ;
          const mask = meadowMask(x, z);
          if (mask < 0.2) continue;

          // Rolling organic height swells instead of punching bald pockets
          const patchDens = fbm2D(x * 0.22 - 1.9, z * 0.22 + 7.4, 2, 1609);

          const ix = clamp(Math.floor((x + half) / chunkSize), 0, gridN - 1);
          const iz = clamp(Math.floor((z + half) / chunkSize), 0, gridN - 1);
          const cIdx = iz * gridN + ix;

          const r = Math.hypot(x, z);
          const gy = getHeight(x, z);
          const wallDist = Math.min(half - Math.abs(x), half - Math.abs(z));
          const rockEdge = getRockEdgeBias(x, z);
          const inCentralArena = r < 5.2;

          // Normalized base height is 0.33m, footprint ~0.43×0.46m -> lush overlapping meadow tufts
          const scaleXZ = 0.96 + rngPrimary() * 0.62;
          const lushBonus = !inCentralArena && (wallDist < 2.6 || rockEdge > 0.2) ? 0.18 : 0;
          const heightSwell = (patchDens - 0.5) * 0.22;
          const scaleY = clamp(
            (inCentralArena ? 0.72 : 0.84) + rngPrimary() * 0.44 + heightSwell + lushBonus * rngPrimary(),
            0.62,
            1.42,
          );

          tmpP.set(x, gy - 0.025, z);
          Quaternion.RotationYawPitchRollToRef(
            rngPrimary() * Math.PI * 2,
            (rngPrimary() - 0.5) * 0.15,
            (rngPrimary() - 0.5) * 0.15,
            tmpQ,
          );
          tmpS.set(scaleXZ, scaleY, scaleXZ);
          Matrix.ComposeToRef(tmpS, tmpQ, tmpP, tmpM);

          const lightPatch = smoothRange(0.4, 0.82, fbm2D(x * 0.2 - 3.5, z * 0.2 + 8.1, 2, 419));
          const olivePatch = smoothRange(0.52, 0.88, fbm2D(x * 0.26 + 6.4, z * 0.26 + 2.9, 2, 1217));
          const shade = (wallDist < 2.6 ? 0.88 : 0.94) + rngPrimary() * 0.1;
          const cr = clamp((0.94 + lightPatch * 0.09 + olivePatch * 0.04) * shade, 0.8, 1.06);
          const cg = clamp((0.98 + lightPatch * 0.07 - olivePatch * 0.04) * shade, 0.84, 1.08);
          const cb = clamp((0.92 + lightPatch * 0.04 - olivePatch * 0.05) * shade, 0.78, 1.02);

          primaryMats[cIdx].push(...tmpM.toArray());
          primaryCols[cIdx].push(cr, cg, cb, 1);
          primaryPositionsByChunk[cIdx].push({ x, z });
          primaryClumpCount++;
        }
      }
    }

    // Primary workhorse GLB layer (`medium-meadow-grass-clump-25-cm-game-ready.glb` — opaque, zero alpha overdraw)
    const meadowMats: number[][] = chunks.map(() => []);
    const meadowCols: number[][] = chunks.map(() => []);
    // Tight center-only guard (0.14m) prevents exact z-fighting while allowing lush overlapping meadow blades
    const minOverlapDist2 = 0.14 * 0.14;
    if (loadedAssets?.meadow && profile.meadowGlbDensity > 0 && profile.grassLodNearDist > 0) {
      const mStep = 1.44 / Math.sqrt(Math.max(0.2, profile.meadowGlbDensity));
      for (let gx = -half + 0.42; gx <= half - 0.42; gx += mStep) {
        for (let gz = -half + 0.42; gz <= half - 0.42; gz += mStep) {
          const jitterX = (rngMeadow() - 0.5) * mStep * 0.9;
          const jitterZ = (rngMeadow() - 0.5) * mStep * 0.9;
          const warpX = (fbm2D(gx * 0.31 - 4.4, gz * 0.31 + 3.8, 2, 1787) - 0.5) * mStep * 0.78;
          const warpZ = (fbm2D(gx * 0.31 + 2.3, gz * 0.31 - 6.1, 2, 1913) - 0.5) * mStep * 0.78;
          const x = gx + jitterX + warpX;
          const z = gz + jitterZ + warpZ;
          const mask = meadowMask(x, z);
          if (mask < 0.16) continue;

          const ix = clamp(Math.floor((x + half) / chunkSize), 0, gridN - 1);
          const iz = clamp(Math.floor((z + half) / chunkSize), 0, gridN - 1);
          const cIdx = iz * gridN + ix;

          // Avoid exact clump-center stacking with primary GLBs in the same cell
          const pList = primaryPositionsByChunk[cIdx];
          let overlapsPrimary = false;
          for (let pi = 0; pi < pList.length; pi++) {
            const dx = x - pList[pi].x;
            const dz = z - pList[pi].z;
            if (dx * dx + dz * dz < minOverlapDist2) {
              overlapsPrimary = true;
              break;
            }
          }
          if (overlapsPrimary) continue;

          const r = Math.hypot(x, z);
          const gy = getHeight(x, z);
          const wallDist = Math.min(half - Math.abs(x), half - Math.abs(z));
          const rockEdge = getRockEdgeBias(x, z);
          const inCentralArena = r < 5.6;
          const heightSwell = (fbm2D(x * 0.25 + 5.1, z * 0.25 - 3.7, 2, 1511) - 0.5) * 0.24;

          // Exact 0.245m height, base footprint ~0.26×0.30m -> fuller interlocking meadow tufts (~0.36–0.54m wide)
          const scaleXZ = 1.15 + rngMeadow() * 0.78;
          const edgeBoost = !inCentralArena && (wallDist < 2.6 || rockEdge > 0.22) ? 0.2 : 0;
          const scaleY = clamp(
            (inCentralArena ? 0.78 : 0.92) + rngMeadow() * 0.48 + heightSwell + edgeBoost * rngMeadow(),
            0.68,
            1.58,
          );

          tmpP.set(x, gy - 0.022, z);
          Quaternion.RotationYawPitchRollToRef(
            rngMeadow() * Math.PI * 2,
            (rngMeadow() - 0.5) * 0.16,
            (rngMeadow() - 0.5) * 0.16,
            tmpQ,
          );
          tmpS.set(scaleXZ, scaleY, scaleXZ);
          Matrix.ComposeToRef(tmpS, tmpQ, tmpP, tmpM);

          const lightPatch = smoothRange(0.42, 0.82, fbm2D(x * 0.19 - 3, z * 0.19 + 9, 2, 419));
          const olivePatch = smoothRange(0.5, 0.86, fbm2D(x * 0.24 + 8.4, z * 0.24 + 3.1, 2, 1217));
          const shade = (wallDist < 2.8 ? 0.88 : 0.94) + rngMeadow() * 0.1;
          const cr = clamp((0.92 + lightPatch * 0.11 + olivePatch * 0.04 + (rngMeadow() - 0.5) * 0.06) * shade, 0.78, 1.08);
          const cg = clamp((0.98 + lightPatch * 0.08 - olivePatch * 0.04 + (rngMeadow() - 0.5) * 0.06) * shade, 0.82, 1.09);
          const cb = clamp((0.88 + lightPatch * 0.04 - olivePatch * 0.06 + (rngMeadow() - 0.5) * 0.04) * shade, 0.72, 1.02);

          meadowMats[cIdx].push(...tmpM.toArray());
          meadowCols[cIdx].push(cr, cg, cb, 1);
          meadowClumpCount++;
        }
      }
    }

    for (let i = 0; i < chunks.length; i++) {
      const c = chunks[i];

      c.hasPrimaryData = primaryMats[i].length > 0 && c.lod0Primary !== null;
      if (c.hasPrimaryData && c.lod0Primary) {
        c.lod0Primary.thinInstanceSetBuffer('matrix', new Float32Array(primaryMats[i]), 16, true);
        c.lod0Primary.thinInstanceSetBuffer('color', new Float32Array(primaryCols[i]), 4, true);
        c.lod0Primary.refreshBoundingInfo();
      } else {
        c.lod0Primary?.setEnabled(false);
      }

      c.hasMeadowData = meadowMats[i].length > 0 && c.lod0Meadow !== null;
      if (c.hasMeadowData && c.lod0Meadow) {
        c.lod0Meadow.thinInstanceSetBuffer('matrix', new Float32Array(meadowMats[i]), 16, true);
        c.lod0Meadow.thinInstanceSetBuffer('color', new Float32Array(meadowCols[i]), 4, true);
        c.lod0Meadow.refreshBoundingInfo();
      } else {
        c.lod0Meadow?.setEnabled(false);
      }
    }

    syncTotalInstanceCount();
    applyShadowSettings();
    updateChunkLods(lastLodCamX, lastLodCamZ, true);
  };

  /** Populates procedural thin-blade LODs, clover, wildflowers, ivy, shrubs, and flowerAnchors. */
  const populateProceduralAndProps = (profile: QualityProfile) => {
    activeProfile = profile;
    const density = profile.grassDensity;
    syncWindStrength(profile.windStrength);

    const rng = createRng(5179);
    fallbackLod0ClumpCount = 0;
    otherInstanceCount = 0;
    flowerAnchors.length = 0;

    // Mid/Far procedural thin-blade meadow layer (also serves as instant frame-1 / offline LOD0 fallback)
    const fbMats: number[][] = chunks.map(() => []);
    const fbCols: number[][] = chunks.map(() => []);
    const cellStep = 0.56 / Math.sqrt(Math.max(0.35, density));

    for (let gx = -half + 0.34; gx <= half - 0.34; gx += cellStep) {
      for (let gz = -half + 0.34; gz <= half - 0.34; gz += cellStep) {
        const warpX = (fbm2D(gx * 0.28 + 1.7, gz * 0.28 - 3.3, 2, 709) - 0.5) * cellStep * 1.25;
        const warpZ = (fbm2D(gx * 0.28 - 5.1, gz * 0.28 + 2.9, 2, 919) - 0.5) * cellStep * 1.25;
        const x = gx + warpX;
        const z = gz + warpZ;
        const mask = meadowMask(x, z);
        if (mask < 0.14) continue;

        const ix = clamp(Math.floor((x + half) / chunkSize), 0, gridN - 1);
        const iz = clamp(Math.floor((z + half) / chunkSize), 0, gridN - 1);
        const cIdx = iz * gridN + ix;

        const r = Math.hypot(x, z);
        const rockEdge = getRockEdgeBias(x, z);
        const gy = getHeight(x, z);
        const wallDist = Math.min(half - Math.abs(x), half - Math.abs(z));
        const inWallShade = wallDist < 2.8;
        const inCentralArena = r < 5.6;

        const lightPatch = smoothRange(0.42, 0.82, fbm2D(x * 0.19 - 3, z * 0.19 + 9, 2, 419));
        const olivePatch = smoothRange(0.5, 0.86, fbm2D(x * 0.24 + 8.4, z * 0.24 + 3.1, 2, 1217));
        const heightVar = fbm2D(x * 0.3 + 9.4, z * 0.3 - 6.1, 2, 613);

        const scaleXZ = 0.94 + rng() * 0.42 * (0.8 + mask * 0.25);
        const tallBonus = !inCentralArena && (inWallShade || rockEdge > 0.2 || heightVar > 0.56) ? 0.28 : 0;
        const heightSwell = (heightVar - 0.5) * 0.2;
        const scaleY = clamp(
          (inCentralArena ? 0.74 : 0.86) + rng() * 0.44 + heightSwell + tallBonus * rng(),
          0.62,
          1.46,
        );

        tmpP.set(x, gy - 0.024, z);
        Quaternion.RotationYawPitchRollToRef(rng() * Math.PI * 2, (rng() - 0.5) * 0.15, (rng() - 0.5) * 0.15, tmpQ);
        tmpS.set(scaleXZ, scaleY, scaleXZ);
        Matrix.ComposeToRef(tmpS, tmpQ, tmpP, tmpM);

        const shade = (inWallShade ? 0.86 : 0.92) + rng() * 0.1;
        const cr = clamp((0.92 + lightPatch * 0.1 + olivePatch * 0.04 + (rng() - 0.5) * 0.08) * shade, 0.72, 1.05);
        const cg = clamp((0.97 + lightPatch * 0.08 - olivePatch * 0.04 + (rng() - 0.5) * 0.08) * shade, 0.78, 1.06);
        const cb = clamp((0.86 + lightPatch * 0.04 - olivePatch * 0.06 + (rng() - 0.5) * 0.05) * shade, 0.64, 0.96);

        fbMats[cIdx].push(...tmpM.toArray());
        fbCols[cIdx].push(cr, cg, cb, 1);
        fallbackLod0ClumpCount++;
      }
    }

    for (let i = 0; i < chunks.length; i++) {
      const c = chunks[i];
      c.hasFallbackData = fbMats[i].length > 0;
      if (c.hasFallbackData) {
        const fbMatBuf = new Float32Array(fbMats[i]);
        const fbColBuf = new Float32Array(fbCols[i]);
        for (const m of [c.lod0Fallback, c.lod1, c.lod2]) {
          m.thinInstanceSetBuffer('matrix', fbMatBuf, 16, true);
          m.thinInstanceSetBuffer('color', fbColBuf, 4, true);
          m.refreshBoundingInfo();
        }
      } else {
        c.lod0Fallback.setEnabled(false);
        c.lod1.setEnabled(false);
        c.lod2.setEnabled(false);
      }
    }

    // Subtle broadleaf clover rosettes tucked near rock rims & wall plinths
    const cloverMats: number[] = [];
    const cloverCols: number[] = [];
    const cloverCount = Math.min(130, Math.round(95 * density));
    for (let i = 0; i < cloverCount; i++) {
      const cx = (rng() * 2 - 1) * (half - 0.6);
      const cz = (rng() * 2 - 1) * (half - 0.6);
      if (isInsideArchitecture(cx, cz)) continue;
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
      otherInstanceCount++;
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
        otherInstanceCount++;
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
        otherInstanceCount++;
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
        otherInstanceCount++;
      }
    }

    applyBuffer(frondProto, frondMats, frondCols);
  };

  const populateAll = (profile: QualityProfile) => {
    populateProceduralAndProps(profile);
    if (hasAnyGlb()) {
      populateGlbLayers(profile);
    } else {
      syncTotalInstanceCount();
      applyShadowSettings();
      updateChunkLods(lastLodCamX, lastLodCamZ, true);
    }
  };

  // Initial fast procedural frame-1 population (instant meadow on startup before GLB download finishes)
  populateAll(initialProfile);

  let loadPromise: Promise<void> | null = null;
  const loadGlbAssets = (isCancelled: () => boolean = () => false): Promise<void> => {
    if (loadPromise) return loadPromise;
    loadPromise = loadGrassGlbAssets(scene, () => disposed || isCancelled()).then((assets) => {
      if (disposed || isCancelled()) {
        assets.dispose();
        return;
      }
      loadedAssets = assets;
      if (hasAnyGlb()) {
        // Populate ONLY the GLB layers — zero rebuild of procedural grass, flowers, ivy, or shrubs!
        populateGlbLayers(activeProfile);
        onAssetsReady?.();
      }
    });
    return loadPromise;
  };

  const getShadowCasters = (): Mesh[] => {
    if (activeProfile.grassShadowMode !== 'cast_opaque') return [];
    const casters: Mesh[] = [];
    for (const c of chunks) {
      // Only cast shadows from opaque 25cm meadow GLB clumps (zero alpha-test shadow cost!)
      if (c.hasMeadowData && c.lod0Meadow) {
        casters.push(c.lod0Meadow);
      }
    }
    return casters;
  };

  const getAssetStats = (): VegetationAssetStats => ({
    primaryGlbLoaded: !!loadedAssets?.primary,
    meadowGlbLoaded: !!loadedAssets?.meadow,
    primaryClumpCount,
    meadowClumpCount,
    fallbackLod0ClumpCount,
    otherInstanceCount,
    totalInstanceCount: instanceCount,
    primaryTrisPerClump: loadedAssets?.primary?.triangleCount ?? 0,
    meadowTrisPerClump: loadedAssets?.meadow?.triangleCount ?? 0,
  });

  const update = (dt: number, cameraPos?: Vector3) => {
    // Advance GPU vertex wind shader clock across all grass materials (zero CPU matrix updates!)
    materials.grassWind.windTime += dt;
    if (loadedAssets?.primary) {
      loadedAssets.primary.windPlugin.windTime = materials.grassWind.windTime;
    }
    if (loadedAssets?.meadow) {
      loadedAssets.meadow.windPlugin.windTime = materials.grassWind.windTime;
    }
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
    loadGlbAssets,
    getShadowCasters,
    getAssetStats,
    applyQuality: (profile: QualityProfile) => populateAll(profile),
    update,
    dispose: () => {
      if (disposed) return;
      disposed = true;
      // Dispose cell meshes FIRST so shared GLB Geometry references are released cleanly before disposal
      root.dispose();
      loadedAssets?.dispose();
      loadedAssets = null;
      for (const m of extraMats) m.dispose();
    },
  };
}
