import {
  Matrix,
  Mesh,
  Quaternion,
  TransformNode,
  Vector3,
  VertexData,
  type Scene,
} from '@babylonjs/core';
import { ARENA_DIM } from './dimensions';
import { clamp, createRng, fbm2D, smoothRange } from '../materials/noise';
import type { MaterialLibrary } from '../materials/MaterialLibrary';

export type RockKind = 'slab' | 'boulder' | 'cobble' | 'scree';

export interface RockFootprint {
  x: number;
  z: number;
  radius: number;
  height: number;
  kind: RockKind;
}

export interface RockScatterResult {
  root: TransformNode;
  footprints: RockFootprint[];
  instanceCount: number;
  /** Returns 0 inside a rock core, ramping smoothly to 1 outside the rock rim. */
  getRockClearance: (x: number, z: number) => number;
  /** Returns [0..1] peaking just outside medium/large rock rims so grass tucks organically around stones. */
  getRockEdgeBias: (x: number, z: number) => number;
}

/**
 * Generates a weathered, stratified low-poly limestone rock mesh from a subdivided unit sphere
 * using deterministic multi-octave FBM displacement, natural bedding planes, and a flattened
 * buried underside so rocks seat solidly into the courtyard ground without floating or looking blobby.
 */
interface RockProtoInfo {
  mesh: Mesh;
  minY: number;
  maxY: number;
}

function createRockPrototype(
  scene: Scene,
  name: string,
  latSegs: number,
  lonSegs: number,
  aspect: [number, number, number],
  flatTop: number,
  flatBottom: number,
  angularity: number,
  seed: number,
): RockProtoInfo {
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  let minY = Infinity;
  let maxY = -Infinity;

  const [ax, ay, az] = aspect;
  for (let iy = 0; iy <= latSegs; iy++) {
    const v = iy / latSegs;
    const phi = v * Math.PI;
    const sp = Math.sin(phi);
    const cp = Math.cos(phi);

    for (let ix = 0; ix <= lonSegs; ix++) {
      const u = ix / lonSegs;
      const theta = u * Math.PI * 2;
      const nx = sp * Math.cos(theta);
      const ny = cp;
      const nz = sp * Math.sin(theta);

      // Wrap-safe sample coordinates avoiding pole/seam pinches
      const n1 = fbm2D(nx * 1.45 + nz * 0.6 + seed * 1.3, ny * 1.35 - nz * 0.8 + seed * 0.7, 3, seed);
      const n2 = fbm2D(nz * 2.4 - nx * 0.9 + 5.2, ny * 2.1 + nx * 1.1 - 3.4, 2, seed + 71);
      // Slight angular ridge sharpening for authentic split limestone
      const ridge = 1.0 - Math.abs(n2 - 0.5) * 2.0;
      const disp = 0.78 + n1 * 0.34 + ridge * angularity * 0.16;

      let px = nx * disp * ax;
      let py = ny * disp * ay;
      let pz = nz * disp * az;

      // Natural bedding-plane flattening on slab tops & undersides
      if (py > 0) {
        py = py * (1 - flatTop) + Math.min(py, ay * 0.48) * flatTop;
        // Subtle chipped bevel slope along upper rim
        if (flatTop > 0.3) {
          const rimNoise = (n1 - 0.5) * 0.08;
          py += rimNoise * ay;
        }
      } else {
        py = py * (1 - flatBottom) + Math.max(py, -ay * 0.46) * flatBottom;
      }

      // Subtle limestone horizontal stratification step
      const strata = Math.sin(py * 9.5 + n1 * 2.0) * 0.03 * angularity;
      px += nx * strata;
      pz += nz * strata;

      if (py < minY) minY = py;
      if (py > maxY) maxY = py;

      positions.push(px, py, pz);
      uvs.push((px * 0.9 + 0.5) * 0.85, (pz * 0.9 + py * 0.65 + 0.5) * 0.85);
    }
  }

  const stride = lonSegs + 1;
  for (let iy = 0; iy < latSegs; iy++) {
    for (let ix = 0; ix < lonSegs; ix++) {
      const a = iy * stride + ix;
      const b = a + 1;
      const c = a + stride;
      const d = c + 1;
      // Verified Babylon.js left-handed outward clockwise winding
      if (iy > 0) indices.push(a, d, b);
      if (iy < latSegs - 1) indices.push(a, c, d);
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
  return { mesh, minY, maxY };
}

/**
 * Computes approximate terrain surface tilt normal at (x, z) so flat slabs & rocks bed naturally
 * into gentle slopes instead of sticking out on one corner.
 */
function sampleSlopeAngles(
  x: number,
  z: number,
  getHeight: (x: number, z: number) => number,
): { pitch: number; roll: number } {
  const e = 0.35;
  const hL = getHeight(x - e, z);
  const hR = getHeight(x + e, z);
  const hD = getHeight(x, z - e);
  const hU = getHeight(x, z + e);
  const dz = (hU - hD) / (2 * e);
  const dx = (hR - hL) / (2 * e);
  return {
    pitch: clamp(Math.atan(dz), -0.22, 0.22),
    roll: clamp(-Math.atan(dx), -0.22, 0.22),
  };
}

/**
 * Builds an irregular, natural limestone rock & stone scatter across the enclosed 40m × 40m courtyard.
 *
 * Strictly NO paved road, NO path leading to the central well, NO regular ring, and NO grid:
 * - Natural wall-foot rubble & scree drifts hugging damp plinths and corner bastions
 * - Asymmetric weathered stone/soil outcrop pockets inside outer meadow quadrants
 * - Sparse worn flat-buried limestone slabs & pebbles near the South Gate threshold apron
 * - Just a handful of random deeply-embedded fieldstones around the well damp edge (NOT a ring!)
 * - Preserves a sufficiently clear central combat area (only tiny flat pebbles permitted near center)
 *
 * Total cost: 4 thin-instanced draw calls, reusing existing loaded limestone PBR textures (0 extra VRAM).
 */
export function buildRockScatter(
  scene: Scene,
  materials: MaterialLibrary,
  getHeight: (x: number, z: number) => number,
): RockScatterResult {
  const root = new TransformNode('natural_rocks_root', scene);
  const half = ARENA_DIM.halfInterior; // 20m
  const rng = createRng(9341);

  // 4 distinct sculpted low-poly prototypes (~36–80 tris each)
  const slabProto = createRockPrototype(scene, 'rock_slab_proto', 5, 9, [1.0, 0.34, 0.82], 0.86, 0.9, 0.45, 113);
  slabProto.mesh.material = materials.flagstoneSlab;
  slabProto.mesh.receiveShadows = true;
  slabProto.mesh.parent = root;

  const boulderProto = createRockPrototype(scene, 'rock_boulder_proto', 5, 8, [1.0, 0.72, 0.88], 0.26, 0.65, 0.85, 277);
  boulderProto.mesh.material = materials.ashlarLowerWall;
  boulderProto.mesh.receiveShadows = true;
  boulderProto.mesh.parent = root;

  const cobbleProto = createRockPrototype(scene, 'rock_cobble_proto', 4, 7, [1.0, 0.52, 0.76], 0.22, 0.62, 0.35, 439);
  cobbleProto.mesh.material = materials.ashlarLowerWall;
  cobbleProto.mesh.receiveShadows = true;
  cobbleProto.mesh.parent = root;

  const screeProto = createRockPrototype(scene, 'rock_scree_proto', 3, 6, [1.0, 0.46, 0.74], 0.32, 0.7, 0.95, 617);
  screeProto.mesh.material = materials.flagstoneSlab;
  screeProto.mesh.receiveShadows = true;
  screeProto.mesh.parent = root;

  const protoMap: Record<RockKind, RockProtoInfo> = {
    slab: slabProto,
    boulder: boulderProto,
    cobble: cobbleProto,
    scree: screeProto,
  };

  const slabMats: number[] = [];
  const slabCols: number[] = [];
  const boulderMats: number[] = [];
  const boulderCols: number[] = [];
  const cobbleMats: number[] = [];
  const cobbleCols: number[] = [];
  const screeMats: number[] = [];
  const screeCols: number[] = [];

  const footprints: RockFootprint[] = [];
  const placedCheck: { x: number; z: number; r: number }[] = [];

  const tmpM = new Matrix();
  const tmpQ = new Quaternion();
  const tmpP = new Vector3();
  const tmpS = new Vector3();
  let instanceCount = 0;

  const isInsideExclusion = (x: number, z: number, radius: number, kind: RockKind): boolean => {
    // Keep strictly inside enclosed walls (respect plinths & buttresses)
    if (Math.abs(x) > half - 0.55 - radius * 0.5 || Math.abs(z) > half - 0.55 - radius * 0.5) return true;
    // Keep well curb & inner opening strictly clear
    const r = Math.hypot(x, z);
    if (r < ARENA_DIM.well.outerRadius + 0.34 + radius * 0.55) return true;
    // Preserve sufficiently clear central combat area: no large boulders near center
    if (r < 6.8 && (kind === 'boulder' || radius > 0.34)) return true;
    // Prevent heavy overlap with already-placed major stones (allow tiny scree near edges)
    if (kind !== 'scree') {
      for (let i = 0; i < placedCheck.length; i++) {
        const p = placedCheck[i];
        const minDist = (p.r + radius) * 0.74;
        const dx = x - p.x;
        const dz = z - p.z;
        if (dx * dx + dz * dz < minDist * minDist) return true;
      }
    }
    return false;
  };

  const pushRock = (
    kind: RockKind,
    x: number,
    z: number,
    scaleX: number,
    scaleY: number,
    scaleZ: number,
    buryFraction: number,
    mossBias: number,
    extraTilt = 0.08,
  ): boolean => {
    const effRadius = Math.max(scaleX, scaleZ) * (kind === 'slab' ? 0.92 : 0.85);
    if (isInsideExclusion(x, z, effRadius, kind)) return false;

    const gy = getHeight(x, z);
    const slope = sampleSlopeAngles(x, z, getHeight);
    const proto = protoMap[kind];
    const totalH = (proto.maxY - proto.minY) * scaleY;
    // Place rock precisely using actual mesh minY/maxY bounds so visible height is always positive
    // and bottom is solidly buried beneath terrain (zero floating, zero accidentally buried slabs!)
    const targetTop = gy + totalH * (1 - buryFraction);
    const y = targetTop - proto.maxY * scaleY;
    const yaw = rng() * Math.PI * 2;
    const pitch = slope.pitch + (rng() - 0.5) * extraTilt * (kind === 'slab' ? 0.5 : 1.5);
    const roll = slope.roll + (rng() - 0.5) * extraTilt * (kind === 'slab' ? 0.5 : 1.5);

    tmpP.set(x, y, z);
    Quaternion.RotationYawPitchRollToRef(yaw, pitch, roll, tmpQ);
    tmpS.set(scaleX, scaleY, scaleZ);
    Matrix.ComposeToRef(tmpS, tmpQ, tmpP, tmpM);

    // Authentic varied limestone palette: cool grey-buff, warm sandy ochre, damp mossy olive-slate
    const shade = 0.68 + rng() * 0.3;
    const warm = (rng() - 0.46) * 0.12;
    const moss = clamp(mossBias * (0.45 + rng() * 0.55), 0, 0.38);
    // Slight lifting for ashlarLowerWall which has a darker plinth base texture than flagstoneSlab
    const matLift = kind === 'boulder' || kind === 'cobble' ? 0.94 : 1.0;
    const r = clamp((shade + warm - moss * 0.18) * matLift, 0.4, 0.98);
    const g = clamp((shade + warm * 0.35 + moss * 0.04) * matLift, 0.42, 0.96);
    const b = clamp((shade - warm * 0.68 - moss * 0.26) * matLift, 0.36, 0.9);

    if (kind === 'slab') {
      slabMats.push(...tmpM.toArray());
      slabCols.push(r, g, b, 1);
    } else if (kind === 'boulder') {
      boulderMats.push(...tmpM.toArray());
      boulderCols.push(r, g, b, 1);
    } else if (kind === 'cobble') {
      cobbleMats.push(...tmpM.toArray());
      cobbleCols.push(r, g, b, 1);
    } else {
      screeMats.push(...tmpM.toArray());
      screeCols.push(r, g, b, 1);
    }

    const visibleH = totalH * (1 - buryFraction);
    if (kind !== 'scree') {
      placedCheck.push({ x, z, r: effRadius });
      footprints.push({ x, z, radius: effRadius, height: visibleH, kind });
    }
    instanceCount++;
    return true;
  };

  // Helper: scatter trailing satellite cobbles & scree around a parent stone cluster
  const scatterSatellites = (cx: number, cz: number, spread: number, cobbles: number, scree: number, moss: number) => {
    for (let i = 0; i < cobbles; i++) {
      const a = rng() * Math.PI * 2;
      const d = 0.28 + Math.pow(rng(), 0.72) * spread;
      const sx = 0.12 + rng() * 0.2;
      pushRock(
        'cobble',
        cx + Math.cos(a) * d,
        cz + Math.sin(a) * d,
        sx,
        sx * (0.62 + rng() * 0.42),
        sx * (0.76 + rng() * 0.4),
        0.48 + rng() * 0.18,
        moss,
        0.16,
      );
    }
    for (let i = 0; i < scree; i++) {
      const a = rng() * Math.PI * 2;
      const d = 0.18 + Math.pow(rng(), 0.65) * (spread * 1.25);
      const sx = 0.055 + rng() * 0.095;
      pushRock(
        'scree',
        cx + Math.cos(a) * d,
        cz + Math.sin(a) * d,
        sx,
        sx * (0.55 + rng() * 0.45),
        sx * (0.7 + rng() * 0.45),
        0.52 + rng() * 0.16,
        moss * 0.85,
        0.24,
      );
    }
  };

  // 1. Natural wall-base & corner bastion rubble/scree clusters (softens 90° wall-to-ground join)
  const wallDrifts = [
    { x: -17.6, z: -16.8, n: 2, spread: 2.2 },
    { x: 17.5, z: -16.6, n: 2, spread: 2.3 },
    { x: -17.8, z: 16.9, n: 2, spread: 2.4 },
    { x: 17.4, z: 16.7, n: 2, spread: 2.2 },
    { x: -18.4, z: -6.2, n: 1, spread: 1.9 },
    { x: -18.2, z: 5.8, n: 1, spread: 2.1 },
    { x: 18.3, z: -8.1, n: 1, spread: 2.0 },
    { x: 18.1, z: 7.4, n: 1, spread: 2.2 },
    { x: -9.8, z: 18.2, n: 1, spread: 2.0 },
    { x: 10.6, z: 18.0, n: 1, spread: 1.9 },
    { x: -11.4, z: -18.1, n: 1, spread: 1.8 },
    { x: 12.1, z: -18.2, n: 1, spread: 1.8 },
  ];
  for (const drift of wallDrifts) {
    for (let i = 0; i < drift.n; i++) {
      const ox = drift.x + (rng() - 0.5) * 1.4;
      const oz = drift.z + (rng() - 0.5) * 1.4;
      const sx = 0.34 + rng() * 0.32;
      pushRock(
        'boulder',
        ox,
        oz,
        sx,
        sx * (0.58 + rng() * 0.38),
        sx * (0.78 + rng() * 0.42),
        0.44 + rng() * 0.14,
        0.72,
        0.14,
      );
      scatterSatellites(ox, oz, drift.spread, 4 + Math.floor(rng() * 3), 5 + Math.floor(rng() * 4), 0.72);
    }
  }

  // 2. Asymmetric meadow stone outcrop pockets in outer & mid-outer quadrants (NO grid, NO symmetry!)
  const outcrops = [
    { x: -11.8, z: -9.4, slabCount: 2, boulderCount: 1 },
    { x: 12.6, z: -7.8, slabCount: 2, boulderCount: 0 },
    { x: -9.2, z: 10.8, slabCount: 2, boulderCount: 1 },
    { x: 11.4, z: 12.2, slabCount: 1, boulderCount: 1 },
    { x: -14.6, z: 1.4, slabCount: 2, boulderCount: 1 },
    { x: 14.2, z: 3.1, slabCount: 2, boulderCount: 0 },
    { x: 3.8, z: 13.6, slabCount: 2, boulderCount: 1 },
    { x: -5.4, z: -11.8, slabCount: 1, boulderCount: 0 },
    { x: 7.6, z: -12.9, slabCount: 2, boulderCount: 0 },
  ];
  for (const oc of outcrops) {
    for (let s = 0; s < oc.slabCount; s++) {
      const sx = 0.38 + rng() * 0.34;
      const ox = oc.x + (rng() - 0.5) * 1.6;
      const oz = oc.z + (rng() - 0.5) * 1.6;
      pushRock(
        'slab',
        ox,
        oz,
        sx,
        0.42 + rng() * 0.25,
        sx * (0.68 + rng() * 0.36),
        0.64 + rng() * 0.14,
        0.45,
        0.05,
      );
    }
    for (let b = 0; b < oc.boulderCount; b++) {
      const bx = oc.x + (rng() - 0.5) * 1.4;
      const bz = oc.z + (rng() - 0.5) * 1.4;
      const bs = 0.28 + rng() * 0.22;
      pushRock(
        'boulder',
        bx,
        bz,
        bs,
        bs * (0.55 + rng() * 0.3),
        bs * (0.76 + rng() * 0.36),
        0.5 + rng() * 0.14,
        0.62,
        0.12,
      );
    }
    scatterSatellites(oc.x, oc.z, 1.85, 3 + Math.floor(rng() * 3), 5 + Math.floor(rng() * 4), 0.45);
  }

  // 3. Irregular worn flat-buried limestone shards near South Gate apron (NOT a road/path!)
  for (let i = 0; i < 11; i++) {
    const gx = (rng() - 0.5) * 7.6;
    const gz = -half + 1.9 + rng() * 3.8;
    // Skip right on center line too regularly so it feels naturally scattered, never laid
    const sx = 0.2 + rng() * 0.22;
    pushRock(
      rng() < 0.45 ? 'slab' : 'cobble',
      gx,
      gz,
      sx,
      rng() < 0.45 ? 0.26 + rng() * 0.18 : sx * 0.52,
      sx * (0.72 + rng() * 0.32),
      0.7 + rng() * 0.14,
      0.22,
      0.04,
    );
    if (rng() < 0.65) {
      scatterSatellites(gx, gz, 0.72, 1, 2, 0.2);
    }
  }

  // 4. Sparse random damp-edge stones tucked near 2–3 spots around well apron (NO ring, NO path!)
  const wellEdgeSpots = [0.42, 2.15, 3.88, 5.12, 5.55];
  for (const ang of wellEdgeSpots) {
    const dist = ARENA_DIM.well.outerRadius + 0.58 + rng() * 1.15;
    const wx = Math.cos(ang + (rng() - 0.5) * 0.25) * dist;
    const wz = Math.sin(ang + (rng() - 0.5) * 0.25) * dist;
    const isSlab = rng() < 0.55;
    const sx = isSlab ? 0.18 + rng() * 0.15 : 0.11 + rng() * 0.1;
    pushRock(
      isSlab ? 'slab' : 'cobble',
      wx,
      wz,
      sx,
      isSlab ? 0.24 + rng() * 0.12 : sx * 0.5,
      sx * (0.7 + rng() * 0.3),
      0.7 + rng() * 0.14,
      0.55,
      0.04,
    );
    scatterSatellites(wx, wz, 0.65, 1, 2, 0.48);
  }

  // 5. Scattered tiny loose pebbles/scree breaking up open soil & meadow transitions
  for (let i = 0; i < 68; i++) {
    const px = (rng() * 2 - 1) * (half - 1.2);
    const pz = (rng() * 2 - 1) * (half - 1.2);
    if (Math.hypot(px, pz) < ARENA_DIM.well.outerRadius + 0.6) continue;
    // Slight preference for irregular noise-guided pockets instead of uniform random confetti
    const n = fbm2D(px * 0.22 + 5.1, pz * 0.22 - 2.3, 2, 811);
    if (n < 0.44 && rng() > 0.35) continue;
    const sx = 0.06 + rng() * 0.1;
    pushRock(
      'scree',
      px,
      pz,
      sx,
      sx * (0.48 + rng() * 0.35),
      sx * (0.7 + rng() * 0.42),
      0.56 + rng() * 0.2,
      0.32,
      0.18,
    );
  }

  const apply = (mesh: Mesh, mats: number[], cols: number[]) => {
    if (mats.length > 0) {
      mesh.setEnabled(true);
      mesh.thinInstanceSetBuffer('matrix', new Float32Array(mats), 16, true);
      mesh.thinInstanceSetBuffer('color', new Float32Array(cols), 4, true);
      mesh.refreshBoundingInfo();
    } else {
      mesh.setEnabled(false);
    }
  };

  apply(slabProto.mesh, slabMats, slabCols);
  apply(boulderProto.mesh, boulderMats, boulderCols);
  apply(cobbleProto.mesh, cobbleMats, cobbleCols);
  apply(screeProto.mesh, screeMats, screeCols);

  const getRockClearance = (x: number, z: number): number => {
    let minClear = 1.0;
    for (let i = 0; i < footprints.length; i++) {
      const f = footprints[i];
      // Let grass grow closely right beside tiny buried flat slabs; only clear solid cores
      const coreScale = f.kind === 'boulder' ? 0.92 : f.kind === 'slab' ? 0.72 : 0.65;
      const dx = x - f.x;
      const dz = z - f.z;
      const maxR = f.radius * (coreScale + 0.36);
      if (Math.abs(dx) > maxR || Math.abs(dz) > maxR) continue;
      const d = Math.hypot(dx, dz);
      const c = smoothRange(f.radius * coreScale, maxR, d);
      if (c < minClear) minClear = c;
      if (minClear <= 0.01) return 0;
    }
    return minClear;
  };

  const getRockEdgeBias = (x: number, z: number): number => {
    let bias = 0;
    for (let i = 0; i < footprints.length; i++) {
      const f = footprints[i];
      if (f.radius < 0.16) continue;
      const dx = x - f.x;
      const dz = z - f.z;
      const outer = f.radius * 2.1;
      if (Math.abs(dx) > outer || Math.abs(dz) > outer) continue;
      const d = Math.hypot(dx, dz);
      const inner = f.radius * 0.92;
      if (d > inner && d < outer) {
        const ring = smoothRange(inner, inner + 0.22, d) * (1 - smoothRange(inner + 0.35, outer, d));
        if (ring > bias) bias = ring;
      }
    }
    return bias;
  };

  return {
    root,
    footprints,
    instanceCount,
    getRockClearance,
    getRockEdgeBias,
  };
}
