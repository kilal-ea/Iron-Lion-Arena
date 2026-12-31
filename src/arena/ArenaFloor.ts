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

export interface ArenaFloorResult {
  root: TransformNode;
  shadowReceivers: Mesh[];
  instanceCount: number;
  getHeight: (x: number, z: number) => number;
  isOnPath: (x: number, z: number) => number;
}

/** Smooth courtyard surface heightfield shared by floor, cobbled paths, grass, flowers, and butterflies. */
export function getCourtyardHeight(x: number, z: number): number {
  const half = ARENA_DIM.halfInterior;
  const r = Math.hypot(x, z);
  const pathMask = getPathMask(x, z);
  // Keep circular well plaza & cruciform cobbled roads smooth & level
  if (r < ARENA_DIM.well.plazaOuterRadius + 0.4) {
    return 0;
  }
  const gentleRoll = (fbm2D(x * 0.14 + 11.3, z * 0.14 - 5.7, 3, 55) - 0.5) * 0.12;
  const fineUndul = (fbm2D(x * 0.42 - 2.1, z * 0.42 + 7.4, 2, 109) - 0.5) * 0.03;
  const wallDist = Math.min(half - Math.abs(x), half - Math.abs(z));
  const edgeDrain = (1 - smoothRange(0, 2.2, wallDist)) * 0.04;
  const wellBlend = smoothRange(ARENA_DIM.well.plazaOuterRadius + 1.8, ARENA_DIM.well.plazaOuterRadius + 0.3, r);
  const gateBlend = smoothRange(4.4, 0.2, Math.hypot(x, z + half));
  return (gentleRoll + fineUndul + edgeDrain) * (1 - wellBlend) * (1 - gateBlend) * (1 - pathMask * 0.85);
}

/**
 * Returns [0..1] for the classic cruciform medieval cobblestone path network matching the visual reference:
 * - Circular plaza ringing the central stone well (r <= 4.15m)
 * - Wider processional apron leading to the South Gatehouse (-Z)
 * - Continuous radiating cobbled paths to North (+Z), East (+X), and West (-X)
 */
export function getPathMask(x: number, z: number): number {
  const r = Math.hypot(x, z);
  const edgeNoise = (fbm2D(x * 0.55 + 4, z * 0.55 - 2, 2, 211) - 0.5) * 0.42;

  // Circular plaza around central well
  const plaza = smoothRange(ARENA_DIM.well.plazaOuterRadius + 0.25 + edgeNoise, ARENA_DIM.well.plazaOuterRadius - 0.75, r);

  // North-South arm (wider near South Gatehouse entrance)
  const nsHalfW = z < -14.5 ? 2.65 : z < 0 ? 1.85 : 1.55;
  const nsMask = smoothRange(nsHalfW + 0.42 + edgeNoise * 0.6, nsHalfW - 0.32, Math.abs(x));

  // East-West arm
  const ewHalfW = 1.52;
  const ewMask = smoothRange(ewHalfW + 0.4 + edgeNoise * 0.6, ewHalfW - 0.32, Math.abs(z));

  return clamp(Math.max(plaza, nsMask, ewMask), 0, 1);
}

/**
 * Builds the 40m × 40m enclosed medieval castle courtyard ground matching the visual reference:
 * - Rich warm olive-meadow ground mesh with exact opening under the central well shaft
 * - Flush weathered cobblestone cruciform road mesh & circular well plaza nestled naturally into soil
 * - Subtle feathered moss decals around walls & well rim
 */
export function buildArenaFloor(scene: Scene, materials: MaterialLibrary): ArenaFloorResult {
  const root = new TransformNode('arena_floor_root', scene);
  const shadowReceivers: Mesh[] = [];
  const half = ARENA_DIM.halfInterior;
  const segments = 92;
  const step = ARENA_DIM.interiorSize / segments;
  const wellClearR = ARENA_DIM.well.innerRadius;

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

      // Organic multi-tone vertex coloring: mossy perimeter AO, sunlit warm meadow, dry loam pockets
      const wallDist = Math.min(half - Math.abs(x), half - Math.abs(z));
      const cornerAO = Math.max(0, 1 - Math.hypot(half - Math.abs(x), half - Math.abs(z)) / 6.0);
      const wallAO = 0.74 + 0.26 * smoothRange(0, 3.8, wallDist);
      const patch = fbm2D(x * 0.16 + 7, z * 0.16 - 4, 3, 307);
      const dryM = smoothRange(0.56, 0.8, fbm2D(x * 0.22 - 3, z * 0.22 + 9, 2, 419));
      const soilM = smoothRange(0.66, 0.84, fbm2D(x * 0.28 + 12, z * 0.28 + 2, 2, 521));
      const ao = wallAO * (1 - cornerAO * 0.16);

      // Warm sunlit olive-turf tint matching reference
      let cr = 0.96 + patch * 0.1;
      let cg = 1.0 + patch * 0.08;
      let cb = 0.84 + patch * 0.06;

      // Subtle dry golden-tan patches
      cr = cr * (1 - dryM * 0.35) + 1.12 * (dryM * 0.35);
      cg = cg * (1 - dryM * 0.35) + 1.02 * (dryM * 0.35);
      cb = cb * (1 - dryM * 0.35) + 0.74 * (dryM * 0.35);

      // Exposed warm earth loam pockets inside grassy quadrants
      cr = cr * (1 - soilM * 0.48) + 0.92 * (soilM * 0.48);
      cg = cg * (1 - soilM * 0.48) + 0.82 * (soilM * 0.48);
      cb = cb * (1 - soilM * 0.48) + 0.64 * (soilM * 0.48);

      colors.push(clamp(cr * ao, 0.45, 1.14), clamp(cg * ao, 0.45, 1.12), clamp(cb * ao, 0.38, 1.02), 1.0);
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

  // 2. Continuous flush weathered COBBLESTONE cruciform road & circular central well plaza!
  // Slightly raised where pathMask is solid and softly tucked beneath soil at its ragged organic edges!
  const cobPos: number[] = [];
  const cobUv: number[] = [];
  const cobCol: number[] = [];
  const cobIdx: number[] = [];

  for (let iz = 0; iz <= segments; iz++) {
    const z = -half + iz * step;
    for (let ix = 0; ix <= segments; ix++) {
      const x = -half + ix * step;
      const pm = getPathMask(x, z);
      const baseH = getCourtyardHeight(x, z);
      // Smooth dome falloff beneath soil at edges so zero jagged triangles poke above grass
      const lift = smoothRange(0.24, 0.72, pm) * 0.044 - 0.018;
      cobPos.push(x, baseH + lift, z);
      cobUv.push(x * 0.34, z * 0.34); // authentic ~30cm weathered medieval cobble scale
      const wear = 0.9 + fbm2D(x * 0.45, z * 0.45, 2, 709) * 0.16;
      cobCol.push(wear, wear * 0.97, wear * 0.9, 1.0);
    }
  }

  for (let iz = 0; iz < segments; iz++) {
    for (let ix = 0; ix < segments; ix++) {
      const cx = -half + (ix + 0.5) * step;
      const cz = -half + (iz + 0.5) * step;
      const r = Math.hypot(cx, cz);
      if (r < ARENA_DIM.well.outerRadius - 0.12) continue;
      if (getPathMask(cx, cz) < 0.18) continue;
      const a = iz * rowStride + ix;
      const b = a + 1;
      const c = (iz + 1) * rowStride + ix;
      const d = c + 1;
      cobIdx.push(a, b, c);
      cobIdx.push(b, d, c);
    }
  }

  const cobNormals: number[] = [];
  VertexData.ComputeNormals(cobPos, cobIdx, cobNormals);
  const cobbleMesh = new Mesh('cruciform_cobble_paths', scene);
  const cvd = new VertexData();
  cvd.positions = cobPos;
  cvd.indices = cobIdx;
  cvd.normals = cobNormals;
  cvd.uvs = cobUv;
  cvd.colors = cobCol;
  cvd.applyToMesh(cobbleMesh, true);
  cobbleMesh.material = materials.cobblePath;
  cobbleMesh.receiveShadows = true;
  cobbleMesh.parent = root;
  cobbleMesh.freezeWorldMatrix();
  shadowReceivers.push(cobbleMesh);

  // Smooth 48-segment hollow circular cobbled plaza ring around central well with world-space UVs
  // matching cruciform_cobble_paths seamlessly while leaving the dark well shaft completely open!
  const pSegs = 48;
  const rIn = ARENA_DIM.well.outerRadius - 0.12;
  const rOut = ARENA_DIM.well.plazaOuterRadius - 0.14;
  const pPos: number[] = [];
  const pNorm: number[] = [];
  const pUv: number[] = [];
  const pIdx: number[] = [];
  for (let i = 0; i <= pSegs; i++) {
    const a = (i / pSegs) * Math.PI * 2;
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    const ix = ca * rIn;
    const iz = sa * rIn;
    const ox = ca * rOut;
    const oz = sa * rOut;
    pPos.push(ix, 0.029, iz, ox, 0.022, oz);
    pNorm.push(0, 1, 0, 0, 1, 0);
    pUv.push(ix * 0.34, iz * 0.34, ox * 0.34, oz * 0.34);
    if (i < pSegs) {
      const b = i * 2;
      pIdx.push(b, b + 1, b + 2, b + 1, b + 3, b + 2);
    }
  }
  const plazaRing = new Mesh('well_circular_plaza', scene);
  const pvd = new VertexData();
  pvd.positions = pPos;
  pvd.normals = pNorm;
  pvd.uvs = pUv;
  pvd.indices = pIdx;
  pvd.applyToMesh(plazaRing, false);
  plazaRing.material = materials.cobblePath;
  plazaRing.receiveShadows = true;
  plazaRing.parent = root;
  plazaRing.freezeWorldMatrix();
  shadowReceivers.push(plazaRing);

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
    aoPos.push(ca * aoIn, 0.031, sa * aoIn, ca * aoOut, 0.031, sa * aoOut);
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
    { x: 0, z: half - 0.72, w: ARENA_DIM.interiorSize - 0.4, h: 1.9, rot: 0 },
    { x: 0, z: -half + 0.72, w: ARENA_DIM.interiorSize - 0.4, h: 1.9, rot: 0 },
    { x: half - 0.72, z: 0, w: 1.9, h: ARENA_DIM.interiorSize - 0.4, rot: 0 },
    { x: -half + 0.72, z: 0, w: 1.9, h: ARENA_DIM.interiorSize - 0.4, rot: 0 },
  ];
  for (let i = 0; i < wallAoSpecs.length; i++) {
    const ws = wallAoSpecs[i];
    const strip = MeshBuilder.CreateGround(`wall_base_ao_${i}`, { width: ws.w, height: ws.h }, scene);
    strip.position.set(ws.x, 0.024, ws.z);
    strip.material = materials.contactAo;
    strip.parent = root;
  }

  // Subtle flat weathered moss decals tucked along damp wall bases & well rim
  const rng = createRng(4409);
  const tmpM = new Matrix();
  const tmpQ = new Quaternion();
  const tmpP = new Vector3();
  const tmpS = new Vector3();
  let instanceCount = 0;

  const mossPlane = MeshBuilder.CreateGround('moss_decal_proto', { width: 1, height: 1 }, scene);
  mossPlane.material = materials.mossDecal;
  mossPlane.receiveShadows = true;
  mossPlane.parent = root;

  const mossMatrices: number[] = [];
  for (let i = 0; i < 48; i++) {
    let mx = 0;
    let mz = 0;
    let s = 1.4 + rng() * 1.8;
    if (i < 12) {
      const a = rng() * Math.PI * 2;
      const r = ARENA_DIM.well.outerRadius + 0.15 + rng() * 0.85;
      mx = Math.cos(a) * r;
      mz = Math.sin(a) * r;
      s = 0.9 + rng() * 0.9;
    } else {
      const side = Math.floor(rng() * 4);
      const along = (rng() * 2 - 1) * (half - 1.5);
      const off = 0.55 + rng() * 1.15;
      if (side === 0) { mx = along; mz = half - off; }
      else if (side === 1) { mx = along; mz = -half + off; if (Math.abs(mx) < 5.4) continue; }
      else if (side === 2) { mx = half - off; mz = along; }
      else { mx = -half + off; mz = along; }
    }
    const gy = getCourtyardHeight(mx, mz);
    tmpP.set(mx, gy + 0.022, mz);
    Quaternion.RotationYawPitchRollToRef(rng() * Math.PI * 2, 0, 0, tmpQ);
    tmpS.set(s, 1, s * (0.7 + rng() * 0.5));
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
    getHeight: getCourtyardHeight,
    isOnPath: getPathMask,
  };
}
