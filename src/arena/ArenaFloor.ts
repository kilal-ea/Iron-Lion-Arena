import {
  Matrix,
  Mesh,
  MeshBuilder,
  Quaternion,
  TransformNode,
  Vector3,
  VertexData,
  type Scene,
} from '@babylonjs/core';
import { ARENA_DIM } from './dimensions';
import { clamp, createRng, fbm2D, smoothRange } from '../materials/noise';
import type { MaterialLibrary } from '../materials/MaterialLibrary';
import { buildRockScatter, type RockScatterResult } from './RockScatter';

export interface ArenaFloorResult {
  root: TransformNode;
  shadowReceivers: Mesh[];
  instanceCount: number;
  rocks: RockScatterResult;
  getHeight: (x: number, z: number) => number;
  /** Returns [0..1] organic trampled/compacted soil wear mask (NO paved road!). */
  isOnPath: (x: number, z: number) => number;
}

/**
 * Returns [0..1] for very subtle localized turf wear directly beside stone rims (NO paved road,
 * NO straight path to the central well, NO large exposed brown soil areas).
 */
export function getTrampledSoilMask(x: number, z: number): number {
  const half = ARENA_DIM.halfInterior;
  const r = Math.hypot(x, z);

  // Subtle turf softening right against the outer well curb stones
  const wellWarp = (fbm2D(x * 0.42 + 6.3, z * 0.42 - 4.1, 2, 223) - 0.5) * 0.7;
  const wellEdge = smoothRange(
    ARENA_DIM.well.outerRadius + 0.85 + wellWarp,
    ARENA_DIM.well.outerRadius + 0.08,
    r,
  );

  // Very gentle light footfall darkening just inside the South Gate threshold
  const gateDist = Math.hypot(x * 0.65, z + half - 0.8);
  const gateWarp = (fbm2D(x * 0.35 - 2.4, z * 0.35 + 8.7, 2, 311) - 0.5) * 0.9;
  const gateApron = smoothRange(2.4 + gateWarp, 0.75, gateDist);

  return clamp(Math.max(wellEdge * 0.24, gateApron * 0.28), 0, 0.32);
}

/** Smooth courtyard surface heightfield shared by floor, rocks, grass, flowers, and butterflies. */
export function getCourtyardHeight(x: number, z: number): number {
  const half = ARENA_DIM.halfInterior;
  const r = Math.hypot(x, z);
  // Keep ground directly under well curb smooth & flush so base collar never gaps or clips
  if (r < ARENA_DIM.well.outerRadius + 0.45) {
    return 0;
  }
  const gentleRoll = (fbm2D(x * 0.13 + 11.3, z * 0.13 - 5.7, 3, 55) - 0.5) * 0.14;
  const fineUndul = (fbm2D(x * 0.38 - 2.1, z * 0.38 + 7.4, 2, 109) - 0.5) * 0.04;
  const wallDist = Math.min(half - Math.abs(x), half - Math.abs(z));
  const edgeDrain = (1 - smoothRange(0, 2.4, wallDist)) * 0.045;
  const wellBlend = smoothRange(ARENA_DIM.well.outerRadius + 2.2, ARENA_DIM.well.outerRadius + 0.45, r);
  const gateBlend = smoothRange(4.8, 0.4, Math.hypot(x, z + half));
  return (gentleRoll + fineUndul + edgeDrain) * (1 - wellBlend) * (1 - gateBlend);
}

/**
 * Builds the 40m × 40m natural irregular medieval courtyard ground:
 * - Undulating meadow soil/turf base mesh with exact opening under the central well shaft
 * - NO cruciform paved road and NO circular stone plaza (replaced with irregular rocks & natural soil!)
 * - Multi-biome vertex color blending (deep mossy wall skirts, compacted warm earth, olive turf, dry straw)
 * - Baked rock-cluster contact AO & damp earth aprons fusing natural limestone rocks seamlessly into soil
 * - Subtle feathered moss decals around damp wall plinths, well rim, and rock clusters
 */
export function buildArenaFloor(scene: Scene, materials: MaterialLibrary): ArenaFloorResult {
  const root = new TransformNode('arena_floor_root', scene);
  const shadowReceivers: Mesh[] = [];
  const half = ARENA_DIM.halfInterior;
  const segments = 92;
  const step = ARENA_DIM.interiorSize / segments;
  const wellClearR = ARENA_DIM.well.innerRadius;

  // Build irregular natural rock scatter FIRST so we can bake ground contact AO & soil aprons beneath every rock
  const rocks = buildRockScatter(scene, materials, getCourtyardHeight);
  rocks.root.parent = root;

  const positions: number[] = [];
  const uvs: number[] = [];
  const colors: number[] = [];
  const indices: number[] = [];

  for (let iz = 0; iz <= segments; iz++) {
    const z = -half + iz * step;
    for (let ix = 0; ix <= segments; ix++) {
      const x = -half + ix * step;
      const y = getCourtyardHeight(x, z);

      positions.push(x, y, z);
      uvs.push((x + half) / ARENA_DIM.interiorSize, (z + half) / ARENA_DIM.interiorSize);

      // Multi-layer healthy natural green meadow variation (no bare mud patches, no dark crushed edges!)
      const wallDist = Math.min(half - Math.abs(x), half - Math.abs(z));
      const cornerAO = Math.max(0, 1 - Math.hypot(half - Math.abs(x), half - Math.abs(z)) / 5.5);
      const wallAO = 0.84 + 0.16 * smoothRange(0, 3.6, wallDist);
      const patch = fbm2D(x * 0.14 + 7.2, z * 0.14 - 4.1, 3, 307);
      const midVar = fbm2D(x * 0.33 - 1.8, z * 0.33 + 6.4, 2, 743);
      const lightMeadowM = smoothRange(0.46, 0.82, fbm2D(x * 0.18 - 3.2, z * 0.18 + 9.4, 2, 419));
      const edgeWearM = getTrampledSoilMask(x, z);
      const dampMossM = (1 - smoothRange(0.1, 3.0, wallDist)) * smoothRange(0.32, 0.78, midVar);

      // Gentle mossy contact darkening fusing limestone rocks cleanly into surrounding green turf
      let rockEdgeMoss = 0;
      let rockAO = 0;
      for (let ri = 0; ri < rocks.footprints.length; ri++) {
        const f = rocks.footprints[ri];
        if (f.radius < 0.14) continue;
        const dx = x - f.x;
        const dz = z - f.z;
        const outerR = f.radius * 1.95;
        if (Math.abs(dx) > outerR || Math.abs(dz) > outerR) continue;
        const d = Math.hypot(dx, dz);
        if (d < outerR) {
          const mMix = 1 - smoothRange(f.radius * 0.5, outerR, d);
          if (mMix > rockEdgeMoss) rockEdgeMoss = mMix;
          const aMix = (1 - smoothRange(0, f.radius * 1.35, d)) * (f.kind === 'boulder' ? 0.14 : 0.08);
          if (aMix > rockAO) rockAO = aMix;
        }
      }

      const ao = clamp(wallAO * (1 - cornerAO * 0.1) - rockAO, 0.72, 1.0);

      // Healthy natural medium-green meadow base
      let cr = 0.92 + patch * 0.1 + (midVar - 0.5) * 0.06;
      let cg = 1.0 + patch * 0.08 + (midVar - 0.5) * 0.06;
      let cb = 0.88 + patch * 0.06;

      // Fresh sunlit light-green meadow drifts
      cr = cr * (1 - lightMeadowM * 0.32) + 1.04 * (lightMeadowM * 0.32);
      cg = cg * (1 - lightMeadowM * 0.32) + 1.08 * (lightMeadowM * 0.32);
      cb = cb * (1 - lightMeadowM * 0.32) + 0.9 * (lightMeadowM * 0.32);

      // Subtle lush mossy green pockets along shaded wall skirts & rock bases
      const mossMix = clamp(Math.max(dampMossM * 0.35, rockEdgeMoss * 0.3), 0, 0.42);
      cr = cr * (1 - mossMix) + 0.76 * mossMix;
      cg = cg * (1 - mossMix) + 0.94 * mossMix;
      cb = cb * (1 - mossMix) + 0.7 * mossMix;

      // Very soft olive-green turf wear right against well curb and gate stone threshold
      cr = cr * (1 - edgeWearM * 0.35) + 0.88 * (edgeWearM * 0.35);
      cg = cg * (1 - edgeWearM * 0.35) + 0.92 * (edgeWearM * 0.35);
      cb = cb * (1 - edgeWearM * 0.35) + 0.76 * (edgeWearM * 0.35);

      colors.push(clamp(cr * ao, 0.64, 1.08), clamp(cg * ao, 0.72, 1.1), clamp(cb * ao, 0.58, 0.98), 1.0);
    }
  }

  const rowStride = segments + 1;
  for (let iz = 0; iz < segments; iz++) {
    for (let ix = 0; ix < segments; ix++) {
      const x0 = -half + ix * step;
      const x1 = x0 + step;
      const z0 = -half + iz * step;
      const z1 = z0 + step;
      const minCornerR = Math.min(
        Math.hypot(x0, z0),
        Math.hypot(x1, z0),
        Math.hypot(x0, z1),
        Math.hypot(x1, z1),
      );
      if (minCornerR < wellClearR) continue;
      const a = iz * rowStride + ix;
      const b = a + 1;
      const c = (iz + 1) * rowStride + ix;
      const d = c + 1;
      indices.push(a, b, c);
      indices.push(b, d, c);
    }
  }

  const normals: number[] = [];
  VertexData.ComputeNormals(positions, indices, normals);

  const floorMesh = new Mesh('arena_floor_mesh', scene);
  const vd = new VertexData();
  vd.positions = positions;
  vd.indices = indices;
  vd.normals = normals;
  vd.uvs = uvs;
  vd.colors = colors;
  vd.applyToMesh(floorMesh, true);
  floorMesh.material = materials.meadowGround;
  floorMesh.receiveShadows = true;
  floorMesh.parent = root;
  floorMesh.freezeWorldMatrix();
  shadowReceivers.push(floorMesh);

  // Hollow contact AO ring hugging the outer base of the central well curb (leaves shaft mouth 100% open)
  const aoSegs = 48;
  const aoIn = ARENA_DIM.well.outerRadius;
  const aoOut = 2.45;
  const aoPos: number[] = [];
  const aoNorm: number[] = [];
  const aoUv: number[] = [];
  const aoIdx: number[] = [];
  for (let i = 0; i <= aoSegs; i++) {
    const a = (i / aoSegs) * Math.PI * 2;
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    aoPos.push(ca * aoIn, 0.018, sa * aoIn, ca * aoOut, 0.018, sa * aoOut);
    aoNorm.push(0, 1, 0, 0, 1, 0);
    // Map inner edge to d=0.25 (peak AO in contactAo radial texture) and outer edge to d=1.0 (alpha 0)
    aoUv.push(0.5 + ca * 0.125, 0.5 + sa * 0.125, 0.5 + ca * 0.5, 0.5 + sa * 0.5);
    if (i < aoSegs) {
      const b = i * 2;
      aoIdx.push(b, b + 1, b + 2, b + 1, b + 3, b + 2);
    }
  }
  const wellAoDisc = new Mesh('well_contact_ao', scene);
  const aoVd = new VertexData();
  aoVd.positions = aoPos;
  aoVd.normals = aoNorm;
  aoVd.uvs = aoUv;
  aoVd.indices = aoIdx;
  aoVd.applyToMesh(wellAoDisc, false);
  wellAoDisc.material = materials.contactAo;
  wellAoDisc.parent = root;
  wellAoDisc.freezeWorldMatrix();

  // Grounded contact AO strips hugging all 4 interior wall plinth feet
  const wallAoSpecs = [
    { x: 0, z: half - 0.72, w: ARENA_DIM.interiorSize - 0.4, h: 1.9 },
    { x: 0, z: -half + 0.72, w: ARENA_DIM.interiorSize - 0.4, h: 1.9 },
    { x: half - 0.72, z: 0, w: 1.9, h: ARENA_DIM.interiorSize - 0.4 },
    { x: -half + 0.72, z: 0, w: 1.9, h: ARENA_DIM.interiorSize - 0.4 },
  ];
  for (let i = 0; i < wallAoSpecs.length; i++) {
    const ws = wallAoSpecs[i];
    const strip = MeshBuilder.CreateGround(`wall_base_ao_${i}`, { width: ws.w, height: ws.h }, scene);
    strip.position.set(ws.x, 0.022, ws.z);
    strip.material = materials.contactAo;
    strip.parent = root;
    strip.freezeWorldMatrix();
  }

  // Subtle flat weathered moss decals tucked along damp wall bases, well rim & larger rock outcrops
  const rng = createRng(4409);
  const tmpM = new Matrix();
  const tmpQ = new Quaternion();
  const tmpP = new Vector3();
  const tmpS = new Vector3();
  let instanceCount = rocks.instanceCount;

  const mossPlane = MeshBuilder.CreateGround('moss_decal_proto', { width: 1, height: 1 }, scene);
  mossPlane.material = materials.mossDecal;
  mossPlane.receiveShadows = true;
  mossPlane.parent = root;

  const mossMatrices: number[] = [];
  for (let i = 0; i < 64; i++) {
    let mx = 0;
    let mz = 0;
    let s = 1.3 + rng() * 1.9;
    if (i < 10) {
      const a = rng() * Math.PI * 2;
      const r = ARENA_DIM.well.outerRadius + 0.25 + rng() * 1.1;
      mx = Math.cos(a) * r;
      mz = Math.sin(a) * r;
      s = 0.9 + rng() * 0.9;
    } else if (i < 26 && rocks.footprints.length > 0) {
      const f = rocks.footprints[Math.floor(rng() * rocks.footprints.length)];
      if (f.radius < 0.22) continue;
      mx = f.x + (rng() - 0.5) * f.radius * 1.6;
      mz = f.z + (rng() - 0.5) * f.radius * 1.6;
      s = f.radius * (2.6 + rng() * 1.6);
    } else {
      const side = Math.floor(rng() * 4);
      const along = (rng() * 2 - 1) * (half - 1.5);
      const off = 0.55 + rng() * 1.45;
      if (side === 0) { mx = along; mz = half - off; }
      else if (side === 1) { mx = along; mz = -half + off; if (Math.abs(mx) < 5.4) continue; }
      else if (side === 2) { mx = half - off; mz = along; }
      else { mx = -half + off; mz = along; }
    }
    const gy = getCourtyardHeight(mx, mz);
    tmpP.set(mx, gy + 0.014, mz);
    Quaternion.RotationYawPitchRollToRef(rng() * Math.PI * 2, 0, 0, tmpQ);
    tmpS.set(s, 1, s * (0.68 + rng() * 0.52));
    Matrix.ComposeToRef(tmpS, tmpQ, tmpP, tmpM);
    mossMatrices.push(...tmpM.toArray());
    instanceCount++;
  }
  mossPlane.thinInstanceSetBuffer('matrix', new Float32Array(mossMatrices), 16, true);
  mossPlane.refreshBoundingInfo();

  return {
    root,
    shadowReceivers,
    instanceCount,
    rocks,
    getHeight: getCourtyardHeight,
    isOnPath: getTrampledSoilMask,
  };
}
