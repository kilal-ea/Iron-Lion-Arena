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

export interface VegetationResult {
  root: TransformNode;
  instanceCount: number;
  flowerAnchors: Vector3[];
  update: (dt: number) => void;
  dispose: () => void;
}

/**
 * Builds a realistic arched multi-blade grass clump with tapered ribbons,
 * varied heights/bends/directions, and warm golden-olive sunlit meadow shading matching reference.
 */
function createGrassClumpMesh(
  scene: Scene,
  name: string,
  bladeCount: number,
  minH: number,
  maxH: number,
  baseSpread: number,
  widthScale: number,
  bendScale: number,
  seed: number,
  dryBias: number,
): Mesh {
  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  const colors: number[] = [];
  const indices: number[] = [];

  const rng = createRng(seed);
  let vertOffset = 0;

  for (let b = 0; b < bladeCount; b++) {
    const ang = (b / bladeCount) * Math.PI * 2 + (rng() - 0.5) * 0.55;
    const baseDist = 0.015 + rng() * baseSpread;
    const bx = Math.cos(ang) * baseDist;
    const bz = Math.sin(ang) * baseDist;
    const h = minH + rng() * (maxH - minH);
    const halfW = (0.013 + rng() * 0.01) * widthScale;
    const bend = (0.08 + rng() * 0.16) * bendScale * (h / 0.35);
    const twist = (rng() - 0.5) * 0.7;
    const dirX = Math.cos(ang + twist * 0.4);
    const dirZ = Math.sin(ang + twist * 0.4);
    const tanX = -Math.sin(ang + twist);
    const tanZ = Math.cos(ang + twist);

    const bladeTone = rng();
    const isDry = bladeTone < dryBias;
    const baseR = isDry ? 0.42 : 0.22 + bladeTone * 0.08;
    const baseG = isDry ? 0.38 : 0.33 + bladeTone * 0.1;
    const baseB = isDry ? 0.18 : 0.12 + bladeTone * 0.05;

    const segs = 2;
    for (let s = 0; s <= segs; s++) {
      const t = s / segs;
      const w = halfW * (1 - t * 0.9);
      const y = h * t * (1 - t * 0.14);
      const lean = bend * t * t;
      const cx = bx + dirX * lean;
      const cz = bz + dirZ * lean;

      const shade = 0.4 + Math.pow(t, 0.8) * 0.68;
      const warmTip = t * (isDry ? 0.18 : 0.12);
      const cr = clamp((baseR + warmTip) * shade, 0.06, 0.98);
      const cg = clamp((baseG + warmTip * 0.62) * shade, 0.08, 0.98);
      const cb = clamp((baseB + warmTip * 0.2) * shade, 0.04, 0.72);

      const nx = dirX * 0.26;
      const nz = dirZ * 0.26;
      const ny = 0.96;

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

  const mesh = new Mesh(name, scene);
  const vd = new VertexData();
  vd.positions = positions;
  vd.normals = normals;
  vd.uvs = uvs;
  vd.colors = colors;
  vd.indices = indices;
  vd.applyToMesh(mesh, false);
  return mesh;
}

/** Tiny multi-petal meadow wildflower head + slender green stem merged cleanly for thin instancing. */
function createWildflowerMesh(
  scene: Scene,
  name: string,
  petalColor: Color3,
  centerColor: Color3,
  petalRadius: number,
  petalCount: number,
  stemHeight: number,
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

  const stemCol = new Color3(0.26, 0.36, 0.16);
  const sw = 0.008;
  addTri([-sw, 0, 0], [sw, 0, 0], [0.004, stemHeight, 0.004], stemCol, [0, 0.1, 1]);
  addTri([0, 0, -sw], [0, 0, sw], [0.004, stemHeight, 0.004], stemCol, [1, 0.1, 0]);

  const headY = stemHeight;
  for (let p = 0; p < petalCount; p++) {
    const a = (p / petalCount) * Math.PI * 2;
    const da = Math.PI / petalCount;
    const r0 = petalRadius * 0.25;
    const r1 = petalRadius;
    const pCol = new Color3(
      petalColor.r * (0.94 + (p % 2) * 0.06),
      petalColor.g * (0.94 + (p % 2) * 0.06),
      petalColor.b * (0.94 + (p % 2) * 0.06),
    );
    const tipY = headY + petalRadius * 0.16;
    addTri(
      [Math.cos(a - da * 0.5) * r0, headY, Math.sin(a - da * 0.5) * r0],
      [Math.cos(a) * r1, tipY, Math.sin(a) * r1],
      [Math.cos(a + da * 0.5) * r0, headY, Math.sin(a + da * 0.5) * r0],
      pCol,
      [0, 1, 0],
    );
  }

  const cr = petalRadius * 0.34;
  for (let s = 0; s < 5; s++) {
    const a0 = (s / 5) * Math.PI * 2;
    const a1 = ((s + 1) / 5) * Math.PI * 2;
    addTri(
      [0, headY + 0.012, 0],
      [Math.cos(a1) * cr, headY + 0.004, Math.sin(a1) * cr],
      [Math.cos(a0) * cr, headY + 0.004, Math.sin(a0) * cr],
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
  vertMat.roughness = 0.68;
  vertMat.backFaceCulling = false;
  vertMat.twoSidedLighting = true;
  vertMat.environmentIntensity = 0.92;
  mesh.material = vertMat;

  return { mesh, mats: [vertMat] };
}

/**
 * Populates the enclosed 40m × 40m courtyard quadrants matching the visual reference:
 * - Dense warm golden-olive meadow grass cleanly framing the cruciform cobbled paths & well plaza
 * - Subtle organic tufts softening the edges of the cobblestone roads
 * - Clusters of white daisies and yellow buttercups scattered through the grass
 * - Lush climbing ivy clinging around corner keeps, buttresses, and doorways
 * - Compact dark green shrubs nestled along wall plinths & corners
 */
export function buildVegetationSystem(
  scene: Scene,
  materials: MaterialLibrary,
  density: number,
  getHeight: (x: number, z: number) => number,
  isOnPath: (x: number, z: number) => number,
): VegetationResult {
  const root = new TransformNode('vegetation_root', scene);
  const extraMats: PBRMaterial[] = [];
  const flowerAnchors: Vector3[] = [];
  let instanceCount = 0;
  const rng = createRng(5179);
  const half = ARENA_DIM.halfInterior; // 20m

  const tmpM = new Matrix();
  const tmpQ = new Quaternion();
  const tmpP = new Vector3();
  const tmpS = new Vector3();

  const meadowMask = (x: number, z: number): number => {
    const r = Math.hypot(x, z);
    if (r < ARENA_DIM.well.outerRadius + 0.35) return 0;
    if (z < -half + 1.8 && Math.abs(x) < 4.5) return 0; // South Gatehouse threshold apron

    const pathM = isOnPath(x, z);
    if (pathM > 0.62) return 0; // keep cobbled paths cleanly readable!
    if (pathM > 0.25) {
      // Soft ragged grass tufts encroaching naturally over cobbled road edges
      const crack = fbm2D(x * 1.4, z * 1.4, 2, 131);
      return crack > 0.56 ? (1 - pathM) * 0.6 : 0.0;
    }

    const wallDist = Math.min(half - Math.abs(x), half - Math.abs(z));
    const wallBorder = 1 - smoothRange(0.2, 2.8, wallDist);
    // Natural bare-earth pockets scattered organically inside grassy quadrants
    const soilPatch = smoothRange(0.65, 0.84, fbm2D(x * 0.28 + 12, z * 0.28 + 2, 3, 521));
    const macro = fbm2D(x * 0.18 + 3.2, z * 0.18 - 4.7, 3, 307);

    return clamp((0.78 + macro * 0.3 + wallBorder * 0.2 - soilPatch * 0.85) * (1 - pathM * 0.7), 0, 1);
  };

  // 1. Primary lush olive-emerald meadow fescue clump (10 curved fine blades)
  const lushClump = createGrassClumpMesh(scene, 'grass_lush_clump_proto', 10, 0.16, 0.44, 0.3, 1.48, 1.15, 9911, 0.16);
  lushClump.material = materials.grassBlade;
  lushClump.receiveShadows = true;
  lushClump.parent = root;

  // 2. Broadleaf courtyard turf tuft (8 shorter wider blades concentrated along stone edges & plinths)
  const broadClump = createGrassClumpMesh(scene, 'grass_broad_clump_proto', 8, 0.12, 0.28, 0.24, 2.15, 0.85, 6217, 0.08);
  broadClump.material = materials.grassBlade;
  broadClump.receiveShadows = true;
  broadClump.parent = root;

  // 3. Tall wispy golden-tipped bentgrass clump (7 slender high-arching blades)
  const tallClump = createGrassClumpMesh(scene, 'grass_tall_clump_proto', 7, 0.34, 0.68, 0.26, 1.28, 1.38, 7743, 0.38);
  tallClump.material = materials.grassBlade;
  tallClump.receiveShadows = true;
  tallClump.parent = root;

  // 4. Lightweight dynamic swaying plume layer (~96 sunlit hero tall grass tufts rippling gently in breeze)
  const swayClump = createGrassClumpMesh(scene, 'grass_sway_plume_proto', 6, 0.36, 0.72, 0.2, 1.32, 1.42, 4493, 0.32);
  swayClump.material = materials.grassBlade;
  swayClump.receiveShadows = true;
  swayClump.parent = root;

  const lushMats: number[] = [];
  const lushCols: number[] = [];
  const broadMats: number[] = [];
  const broadCols: number[] = [];
  const tallMats: number[] = [];
  const tallCols: number[] = [];
  const swayBase: { x: number; y: number; z: number; yaw: number; sx: number; sy: number; phase: number }[] = [];
  const swayCols: number[] = [];

  const cellStep = 0.64 / Math.sqrt(Math.max(0.35, density));
  for (let gx = -half + 0.36; gx <= half - 0.36; gx += cellStep) {
    for (let gz = -half + 0.36; gz <= half - 0.36; gz += cellStep) {
      const subCount = rng() < 0.62 ? 2 : 1;
      for (let s = 0; s < subCount; s++) {
        const x = gx + (rng() - 0.5) * cellStep * 1.18;
        const z = gz + (rng() - 0.5) * cellStep * 1.18;
        if (Math.abs(x) > half - 0.24 || Math.abs(z) > half - 0.24) continue;

        const pathM = isOnPath(x, z);
        const mask = meadowMask(x, z);
        if (mask < 0.14 || rng() > mask * 0.96) continue;

        const gy = getHeight(x, z);
        const wallDist = Math.min(half - Math.abs(x), half - Math.abs(z));
        const inWallShade = wallDist < 2.6;
        const nearEdge = pathM > 0.12 && pathM <= 0.62;
        const dryPatch = smoothRange(0.52, 0.8, fbm2D(x * 0.22 - 3, z * 0.22 + 9, 2, 419));
        const tallPatch = fbm2D(x * 0.32 + 9.4, z * 0.32 - 6.1, 2, 613);
        const useTall = !nearEdge && (inWallShade || tallPatch > 0.58);

        const scaleXZ = 1.2 + rng() * 0.98 * (0.65 + mask * 0.45);
        const scaleY = (useTall ? 0.86 : 0.78) + rng() * (useTall ? 0.74 : 0.62);
        const yaw = rng() * Math.PI * 2;
        tmpP.set(x, gy - 0.015, z);
        Quaternion.RotationYawPitchRollToRef(yaw, (rng() - 0.5) * 0.16, (rng() - 0.5) * 0.16, tmpQ);
        tmpS.set(scaleXZ, scaleY, scaleXZ);
        Matrix.ComposeToRef(tmpS, tmpQ, tmpP, tmpM);

        const shade = inWallShade ? 0.72 + rng() * 0.18 : 0.86 + rng() * 0.24;
        const cr = (0.86 + dryPatch * 0.34 + (rng() - 0.5) * 0.12) * shade;
        const cg = (0.94 + dryPatch * 0.06 + (rng() - 0.5) * 0.1) * shade;
        const cb = (0.68 - dryPatch * 0.1 + (rng() - 0.5) * 0.08) * shade;

        if (nearEdge || (rng() < 0.22 && mask > 0.3)) {
          broadMats.push(...tmpM.toArray());
          broadCols.push(clamp(cr * 0.9, 0.42, 1.18), clamp(cg * 0.96, 0.46, 1.2), clamp(cb * 0.86, 0.3, 0.94), 1);
        } else if (useTall && swayBase.length < 96 && rng() < 0.14) {
          swayBase.push({ x, y: gy - 0.015, z, yaw, sx: scaleXZ, sy: scaleY, phase: x * 0.31 + z * 0.23 + rng() * 2.4 });
          swayCols.push(clamp(cr * 1.04, 0.48, 1.32), clamp(cg, 0.46, 1.24), clamp(cb, 0.34, 1.04), 1);
        } else if (useTall && rng() < 0.48) {
          tallMats.push(...tmpM.toArray());
          tallCols.push(clamp(cr, 0.46, 1.32), clamp(cg, 0.46, 1.24), clamp(cb, 0.34, 1.04), 1);
        } else {
          lushMats.push(...tmpM.toArray());
          lushCols.push(clamp(cr, 0.44, 1.28), clamp(cg, 0.46, 1.25), clamp(cb, 0.32, 1.0), 1);
        }
        instanceCount++;
      }
    }
  }

  for (const [mesh, mats, cols] of [
    [lushClump, lushMats, lushCols],
    [broadClump, broadMats, broadCols],
    [tallClump, tallMats, tallCols],
  ] as const) {
    if (mats.length > 0) {
      mesh.thinInstanceSetBuffer('matrix', new Float32Array(mats), 16, true);
      mesh.thinInstanceSetBuffer('color', new Float32Array(cols), 4, true);
      mesh.refreshBoundingInfo();
    } else {
      mesh.setEnabled(false);
    }
  }

  // Dynamic thin-instance buffer for gentle wind-swaying hero tall grass plumes
  const swayBuffer = new Float32Array(Math.max(1, swayBase.length) * 16);
  const updateSway = (t: number) => {
    for (let i = 0; i < swayBase.length; i++) {
      const b = swayBase[i];
      const gust = Math.sin(t * 1.45 + b.phase) * 0.11 + Math.sin(t * 2.6 + b.phase * 1.7) * 0.04;
      tmpP.set(b.x, b.y, b.z);
      Quaternion.RotationYawPitchRollToRef(b.yaw, gust * 0.72, gust, tmpQ);
      tmpS.set(b.sx, b.sy, b.sx);
      Matrix.ComposeToRef(tmpS, tmpQ, tmpP, tmpM);
      tmpM.copyToArray(swayBuffer, i * 16);
    }
  };
  if (swayBase.length > 0) {
    updateSway(0);
    swayClump.thinInstanceSetBuffer('matrix', swayBuffer, 16, false);
    swayClump.thinInstanceSetBuffer('color', new Float32Array(swayCols), 4, true);
    swayClump.refreshBoundingInfo();
  } else {
    swayClump.setEnabled(false);
  }

  // Subtle low broadleaf clover/weed rosettes along path borders & damp wall plinths
  const clover = createWildflowerMesh(scene, 'weed_clover_proto', new Color3(0.24, 0.37, 0.16), new Color3(0.2, 0.31, 0.13), 0.11, 4, 0.08);
  extraMats.push(...clover.mats);
  clover.mesh.parent = root;
  const cloverMats: number[] = [];
  for (let i = 0; i < Math.round(140 * density); i++) {
    const cx = (rng() * 2 - 1) * (half - 0.6);
    const cz = (rng() * 2 - 1) * (half - 0.6);
    const pm = isOnPath(cx, cz);
    const wallDist = Math.min(half - Math.abs(cx), half - Math.abs(cz));
    if (pm > 0.62 || (pm < 0.1 && wallDist > 3.2 && rng() > 0.25)) continue;
    const gy = getHeight(cx, cz);
    const s = 0.8 + rng() * 0.75;
    tmpP.set(cx, gy - 0.005, cz);
    Quaternion.RotationYawPitchRollToRef(rng() * Math.PI * 2, (rng() - 0.5) * 0.12, (rng() - 0.5) * 0.12, tmpQ);
    tmpS.set(s, s * 0.55, s);
    Matrix.ComposeToRef(tmpS, tmpQ, tmpP, tmpM);
    cloverMats.push(...tmpM.toArray());
    instanceCount++;
  }
  if (cloverMats.length > 0) {
    clover.mesh.thinInstanceSetBuffer('matrix', new Float32Array(cloverMats), 16, true);
    clover.mesh.refreshBoundingInfo();
  } else {
    clover.mesh.setEnabled(false);
  }

  // 3. Organic drifts of small white daisies & yellow buttercups matching reference
  const daisy = createWildflowerMesh(scene, 'flower_daisy_proto', new Color3(0.95, 0.94, 0.88), new Color3(0.88, 0.7, 0.18), 0.068, 7, 0.32);
  const buttercup = createWildflowerMesh(scene, 'flower_buttercup_proto', new Color3(0.94, 0.78, 0.16), new Color3(0.76, 0.54, 0.08), 0.056, 5, 0.28);
  extraMats.push(...daisy.mats, ...buttercup.mats);
  daisy.mesh.parent = root;
  buttercup.mesh.parent = root;

  const daisyMats: number[] = [];
  const butterMats: number[] = [];
  const driftCount = Math.round(30 * density) + 8;

  for (let d = 0; d < driftCount; d++) {
    let cx = 0;
    let cz = 0;
    if (d < 8) {
      const a = (d / 8) * Math.PI * 2 + 0.38;
      const r = ARENA_DIM.well.plazaOuterRadius + 1.2 + rng() * 3.0;
      cx = Math.cos(a) * r;
      cz = Math.sin(a) * r;
    } else {
      cx = (rng() * 2 - 1) * (half - 1.4);
      cz = (rng() * 2 - 1) * (half - 1.4);
    }
    if (meadowMask(cx, cz) < 0.35) continue;

    const isDaisy = rng() < 0.56;
    const bloomsInDrift = 10 + Math.floor(rng() * 14);
    flowerAnchors.push(new Vector3(cx, getHeight(cx, cz) + 0.34, cz));

    for (let k = 0; k < bloomsInDrift; k++) {
      const a = rng() * Math.PI * 2;
      const dist = Math.sqrt(rng()) * 2.1;
      const fx = cx + Math.cos(a) * dist;
      const fz = cz + Math.sin(a) * dist;
      if (Math.abs(fx) > half - 0.5 || Math.abs(fz) > half - 0.5) continue;
      if (meadowMask(fx, fz) < 0.32) continue;

      const fy = getHeight(fx, fz);
      const s = 0.8 + rng() * 0.5;
      tmpP.set(fx, fy - 0.01, fz);
      Quaternion.RotationYawPitchRollToRef(rng() * Math.PI * 2, (rng() - 0.5) * 0.25, (rng() - 0.5) * 0.25, tmpQ);
      tmpS.set(s, s * (0.85 + rng() * 0.45), s);
      Matrix.ComposeToRef(tmpS, tmpQ, tmpP, tmpM);
      if (isDaisy) daisyMats.push(...tmpM.toArray());
      else butterMats.push(...tmpM.toArray());
      instanceCount++;
    }
  }

  for (const [mesh, mats] of [[daisy.mesh, daisyMats], [buttercup.mesh, butterMats]] as const) {
    if (mats.length > 0) {
      mesh.thinInstanceSetBuffer('matrix', new Float32Array(mats), 16, true);
      mesh.refreshBoundingInfo();
    } else {
      mesh.setEnabled(false);
    }
  }

  // 4. Lush climbing ivy vines around wall corners, buttresses & tower doorways (key reference feature!)
  const frondProto = MeshBuilder.CreatePlane('ivy_frond_proto', { width: 1.18, height: 1.5 }, scene);
  frondProto.material = materials.leafCard;
  frondProto.receiveShadows = true;
  frondProto.parent = root;

  const frondMats: number[] = [];
  const ivyClusters = [
    // Flanking South Gatehouse & south corner keeps (matches iconic green vines in reference!)
    { wall: 'south', x: -14.8, h: 6.4, n: 26 },
    { wall: 'south', x: -6.2, h: 5.2, n: 22 },
    { wall: 'south', x: 6.2, h: 4.8, n: 20 },
    { wall: 'south', x: 14.5, h: 5.6, n: 22 },
    // West wall climbing vines next to buttresses & corner keep
    { wall: 'west', z: -14.2, h: 6.2, n: 24 },
    { wall: 'west', z: -4.2, h: 5.1, n: 18 },
    { wall: 'west', z: 9.8, h: 5.8, n: 20 },
    // East wall climbing vines
    { wall: 'east', z: -13.8, h: 6.0, n: 24 },
    { wall: 'east', z: -3.5, h: 4.6, n: 18 },
    { wall: 'east', z: 11.4, h: 5.4, n: 20 },
    // North wall climbing vines
    { wall: 'north', x: -14.0, h: 5.6, n: 20 },
    { wall: 'north', x: 13.8, h: 5.8, n: 20 },
    { wall: 'north', x: -4.6, h: 4.6, n: 16 },
    { wall: 'north', x: 4.6, h: 4.6, n: 16 },
  ];

  for (const cl of ivyClusters) {
    const count = Math.max(8, Math.round(cl.n * density));
    for (let i = 0; i < count; i++) {
      // Root ivy cleanly at ground/plinth level (no floating mid-wall gap!) and taper organically upward
      const ly = 0.14 + Math.pow(rng(), 1.15) * cl.h;
      const spread = (rng() - 0.5) * 3.1 * (1 - (ly / (cl.h + 1.4)) * 0.62);
      let px = 0;
      let pz = 0;
      let yaw = 0;
      if (cl.wall === 'north') {
        px = (cl.x ?? 0) + spread;
        pz = half - 0.36 - rng() * 0.1;
        yaw = 0;
      } else if (cl.wall === 'south') {
        px = (cl.x ?? 0) + spread;
        pz = -half + 0.36 + rng() * 0.1;
        yaw = Math.PI;
      } else if (cl.wall === 'west') {
        px = -half + 0.36 + rng() * 0.1;
        pz = (cl.z ?? 0) + spread;
        yaw = -Math.PI * 0.5;
      } else {
        px = half - 0.36 - rng() * 0.1;
        pz = (cl.z ?? 0) + spread;
        yaw = Math.PI * 0.5;
      }
      const s = 0.78 + rng() * 0.88;
      tmpP.set(px, ly, pz);
      Quaternion.RotationYawPitchRollToRef(yaw + (rng() - 0.5) * 0.28, (rng() - 0.5) * 0.14, (rng() - 0.5) * 0.55, tmpQ);
      tmpS.set(s, s, 1);
      Matrix.ComposeToRef(tmpS, tmpQ, tmpP, tmpM);
      frondMats.push(...tmpM.toArray());
      instanceCount++;
    }
  }

  // Compact dark-green corner & plinth shrubs matching reference edges
  const shrubSpots: { pos: Vector3; scale: number; cards: number }[] = [
    { pos: new Vector3(-half + 1.4, 0.52, -half + 2.1), scale: 0.95, cards: 14 },
    { pos: new Vector3(half - 1.4, 0.52, -half + 2.1), scale: 0.95, cards: 14 },
    { pos: new Vector3(-half + 1.4, 0.52, half - 2.1), scale: 0.95, cards: 14 },
    { pos: new Vector3(half - 1.4, 0.52, half - 2.1), scale: 0.95, cards: 14 },
    { pos: new Vector3(-6.4, 0.44, -half + 1.25), scale: 0.78, cards: 11 },
    { pos: new Vector3(6.4, 0.44, -half + 1.25), scale: 0.78, cards: 11 },
    { pos: new Vector3(-half + 1.1, 0.42, -9.2), scale: 0.7, cards: 10 },
    { pos: new Vector3(half - 1.1, 0.42, -9.2), scale: 0.7, cards: 10 },
  ];
  for (const spot of shrubSpots) {
    const gy = getHeight(spot.pos.x, spot.pos.z);
    const cards = Math.max(6, Math.round(spot.cards * density));
    for (let k = 0; k < cards; k++) {
      const a = (k / cards) * Math.PI * 2 + rng() * 0.45;
      const s = spot.scale * (0.62 + rng() * 0.52);
      tmpP.set(spot.pos.x + Math.cos(a) * 0.42 * rng(), gy + spot.pos.y + (rng() - 0.35) * 0.28, spot.pos.z + Math.sin(a) * 0.42 * rng());
      Quaternion.RotationYawPitchRollToRef(a, 0.34 + rng() * 0.42, (rng() - 0.5) * 0.34, tmpQ);
      tmpS.set(s, s, 1);
      Matrix.ComposeToRef(tmpS, tmpQ, tmpP, tmpM);
      frondMats.push(...tmpM.toArray());
      instanceCount++;
    }
  }

  if (frondMats.length > 0) {
    frondProto.thinInstanceSetBuffer('matrix', new Float32Array(frondMats), 16, true);
    frondProto.refreshBoundingInfo();
  }

  if (flowerAnchors.length < 4) {
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      flowerAnchors.push(new Vector3(Math.cos(a) * 8, getHeight(Math.cos(a) * 8, Math.sin(a) * 8) + 0.36, Math.sin(a) * 8));
    }
  }

  let windTime = 0;
  const update = (dt: number) => {
    if (swayBase.length === 0) return;
    windTime += dt;
    updateSway(windTime);
    swayClump.thinInstanceBufferUpdated('matrix');
  };

  return {
    root,
    instanceCount,
    flowerAnchors,
    update,
    dispose: () => {
      for (const m of extraMats) m.dispose();
      root.dispose();
    },
  };
}
