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
  setDensity: (density: number) => void;
  update: (dt: number) => void;
  dispose: () => void;
}

/**
 * Builds a realistic arched multi-blade grass clump with curved tapered ribbons,
 * longitudinal fiber UVs (u across blade width, v root->tip), varied heights/twists,
 * and muted natural olive/golden-straw European meadow vertex shading.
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
  segs: number,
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
    const ang = (b / bladeCount) * Math.PI * 2 + (rng() - 0.5) * 0.68;
    const baseDist = 0.012 + Math.pow(rng(), 0.78) * baseSpread;
    const bx = Math.cos(ang) * baseDist;
    const bz = Math.sin(ang) * baseDist;
    const h = minH + Math.pow(rng(), 0.9) * (maxH - minH);
    const halfW = (0.014 + rng() * 0.011) * widthScale;
    const bend = (0.09 + rng() * 0.17) * bendScale * (h / 0.35);
    const twist = (rng() - 0.5) * 0.85;
    const dirX = Math.cos(ang + twist * 0.35);
    const dirZ = Math.sin(ang + twist * 0.35);

    const bladeTone = rng();
    const isDry = bladeTone < dryBias;
    const isYellowTip = !isDry && bladeTone < dryBias + 0.24;
    // Muted natural European meadow colors (strictly <= 1.0, no neon/plastic highlight blowout)
    const baseR = isDry ? 0.38 : 0.19 + bladeTone * 0.08;
    const baseG = isDry ? 0.33 : 0.29 + bladeTone * 0.09;
    const baseB = isDry ? 0.16 : 0.11 + bladeTone * 0.04;

    for (let s = 0; s <= segs; s++) {
      const t = s / segs;
      const taper = 1 - Math.pow(t, 1.25) * 0.92;
      const w = halfW * taper;
      // Graceful arching gravity curve
      const y = h * t * (1 - t * 0.16);
      const lean = bend * Math.pow(t, 1.85);
      const cx = bx + dirX * lean;
      const cz = bz + dirZ * lean;

      // Subtle blade twist along height for varied specular catches
      const localAng = ang + twist * (0.65 + t * 0.45);
      const tanX = -Math.sin(localAng);
      const tanZ = Math.cos(localAng);

      // Deep root ambient occlusion transitioning to sunlit upper blade
      const shade = 0.36 + Math.pow(t, 0.78) * 0.6;
      const warmTip = t * (isDry ? 0.18 : isYellowTip ? 0.14 : 0.08);
      const cr = clamp((baseR + warmTip) * shade, 0.05, 0.86);
      const cg = clamp((baseG + warmTip * 0.68) * shade, 0.07, 0.88);
      const cb = clamp((baseB + warmTip * 0.18) * shade, 0.04, 0.6);

      // Slight upward-biased rounded normals for soft natural meadow shading
      const nx = dirX * (0.22 + t * 0.26);
      const nz = dirZ * (0.22 + t * 0.26);
      const ny = 0.92 - t * 0.08;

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

/**
 * Cupped multi-petal meadow wildflower head with slightly arched stem and basal leaf bracts,
 * merged cleanly for thin instancing (low vertex count, high organic silhouette).
 */
function createWildflowerMesh(
  scene: Scene,
  name: string,
  petalColor: Color3,
  centerColor: Color3,
  petalRadius: number,
  petalCount: number,
  stemHeight: number,
  cupHeight = 0.012,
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

  // Gently curved slender stem
  const stemColDark = new Color3(0.18, 0.27, 0.12);
  const stemColTop = new Color3(0.24, 0.34, 0.15);
  const sw = 0.0085;
  const leanX = 0.012;
  const leanZ = 0.007;
  addTri([-sw, 0, 0], [sw, 0, 0], [leanX, stemHeight, leanZ], stemColDark, [0, 0.15, 0.98]);
  addTri([0, 0, -sw], [0, 0, sw], [leanX, stemHeight, leanZ], stemColTop, [0.98, 0.15, 0]);

  // Basal foliage bracts grounding the flower stem into the grass
  if (withBasalLeaves) {
    const leafCol = new Color3(0.2, 0.31, 0.13);
    for (let li = 0; li < 2; li++) {
      const la = li * Math.PI + 0.55;
      const lr = Math.max(0.04, petalRadius * 0.95);
      const lx = Math.cos(la);
      const lz = Math.sin(la);
      const tx = -lz * 0.018;
      const tz = lx * 0.018;
      const by = stemHeight * 0.24;
      addTri(
        [-tx, by, -tz],
        [lx * lr, by + 0.032, lz * lr],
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
    const da = (Math.PI / petalCount) * 0.96;
    const r0 = petalRadius * 0.22;
    const rMid = petalRadius * 0.72;
    const r1 = petalRadius * (0.94 + (p % 2) * 0.09);
    const shade = 0.88 + (p % 2) * 0.08;
    const pCol = new Color3(petalColor.r * shade, petalColor.g * shade, petalColor.b * shade);
    const midY = hy + cupHeight * 0.9;
    const tipY = hy + cupHeight * 0.55;
    const cL = Math.cos(a - da * 0.55);
    const sL = Math.sin(a - da * 0.55);
    const cR = Math.cos(a + da * 0.55);
    const sR = Math.sin(a + da * 0.55);
    const cM = Math.cos(a);
    const sM = Math.sin(a);
    // Two-triangle cupped petal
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
      [hx, hy + 0.015, hz],
      [hx + Math.cos(a1) * cr, hy + 0.005, hz + Math.sin(a1) * cr],
      [hx + Math.cos(a0) * cr, hy + 0.005, hz + Math.sin(a0) * cr],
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
  vertMat.roughness = 0.72;
  vertMat.backFaceCulling = false;
  vertMat.twoSidedLighting = true;
  vertMat.environmentIntensity = 0.84;
  mesh.material = vertMat;

  return { mesh, mats: [vertMat] };
}

/**
 * Populates the enclosed 40m × 40m courtyard quadrants with organic medieval meadow vegetation:
 * - Textured, curved multi-blade grass clumps with domain-warped organic clumping (no visible rows!)
 * - Natural bare-loam openings, mossy wall skirts & soft tufts encroaching over cobble seams
 * - Three cupped wildflower species (white daisies, buttercups, pale lavender clover blooms)
 * - Climbing ivy hugging stone wall faces (zero mid-wall float!) and volumetric corner shrubs
 * - Full live `setDensity()` support synced with Low / Medium / High quality tiers.
 */
export function buildVegetationSystem(
  scene: Scene,
  materials: MaterialLibrary,
  initialDensity: number,
  getHeight: (x: number, z: number) => number,
  isOnPath: (x: number, z: number) => number,
): VegetationResult {
  const root = new TransformNode('vegetation_root', scene);
  const extraMats: PBRMaterial[] = [];
  const flowerAnchors: Vector3[] = [];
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
    if (pathM > 0.62) return 0; // keep cobbled paths cleanly readable
    if (pathM > 0.25) {
      const crack = fbm2D(x * 1.55, z * 1.55, 2, 131);
      return crack > 0.54 ? (1 - pathM) * 0.65 : 0.0;
    }

    const wallDist = Math.min(half - Math.abs(x), half - Math.abs(z));
    const wallBorder = 1 - smoothRange(0.2, 3.0, wallDist);
    // Natural bare-earth loam pockets scattered organically inside grassy quadrants
    const soilPatch = smoothRange(0.64, 0.83, fbm2D(x * 0.28 + 12, z * 0.28 + 2, 3, 521));
    const macro = fbm2D(x * 0.19 + 3.2, z * 0.19 - 4.7, 3, 307);
    const clumpPatch = fbm2D(x * 0.48 - 7.1, z * 0.48 + 5.3, 2, 829);

    return clamp(
      (0.72 + macro * 0.28 + clumpPatch * 0.16 + wallBorder * 0.22 - soilPatch * 0.9) * (1 - pathM * 0.72),
      0,
      1,
    );
  };

  // Grass prototypes (opaque textured ribbons — zero alpha overdraw!)
  const lushClump = createGrassClumpMesh(scene, 'grass_lush_clump_proto', 9, 0.16, 0.45, 0.32, 1.5, 1.2, 2, 9911, 0.16);
  lushClump.material = materials.grassBlade;
  lushClump.receiveShadows = true;
  lushClump.parent = root;

  const broadClump = createGrassClumpMesh(scene, 'grass_broad_clump_proto', 7, 0.11, 0.29, 0.26, 2.2, 0.9, 2, 6217, 0.1);
  broadClump.material = materials.grassBlade;
  broadClump.receiveShadows = true;
  broadClump.parent = root;

  // Smooth 3-segment curved tall golden-tipped bentgrass
  const tallClump = createGrassClumpMesh(scene, 'grass_tall_clump_proto', 6, 0.34, 0.7, 0.28, 1.32, 1.44, 3, 7743, 0.4);
  tallClump.material = materials.grassBlade;
  tallClump.receiveShadows = true;
  tallClump.parent = root;

  // Dynamic wind-swaying hero tall grass plumes (3-segment silky arch)
  const swayClump = createGrassClumpMesh(scene, 'grass_sway_plume_proto', 6, 0.36, 0.74, 0.22, 1.35, 1.45, 3, 4493, 0.32);
  swayClump.material = materials.grassBlade;
  swayClump.receiveShadows = true;
  swayClump.parent = root;

  // Broadleaf clover/weed rosettes along path seams & damp plinths
  const clover = createWildflowerMesh(
    scene,
    'weed_clover_proto',
    new Color3(0.22, 0.33, 0.14),
    new Color3(0.18, 0.28, 0.12),
    0.115,
    4,
    0.075,
    0.008,
    false,
  );
  extraMats.push(...clover.mats);
  clover.mesh.parent = root;

  // Three European meadow wildflower species (cupped petals + basal leaves)
  const daisy = createWildflowerMesh(
    scene,
    'flower_daisy_proto',
    new Color3(0.9, 0.89, 0.82),
    new Color3(0.82, 0.65, 0.18),
    0.068,
    7,
    0.32,
    0.011,
  );
  const buttercup = createWildflowerMesh(
    scene,
    'flower_buttercup_proto',
    new Color3(0.86, 0.7, 0.17),
    new Color3(0.68, 0.48, 0.1),
    0.056,
    5,
    0.27,
    0.016,
  );
  const lavender = createWildflowerMesh(
    scene,
    'flower_lavender_proto',
    new Color3(0.56, 0.5, 0.68),
    new Color3(0.42, 0.36, 0.52),
    0.052,
    5,
    0.29,
    0.014,
  );
  extraMats.push(...daisy.mats, ...buttercup.mats, ...lavender.mats);
  daisy.mesh.parent = root;
  buttercup.mesh.parent = root;
  lavender.mesh.parent = root;

  // Climbing ivy & volumetric corner shrubs (alpha-cutout normal-mapped botanical cards)
  const frondProto = MeshBuilder.CreatePlane('ivy_frond_proto', { width: 1.12, height: 1.44 }, scene);
  frondProto.material = materials.leafCard;
  frondProto.receiveShadows = true;
  frondProto.parent = root;

  const ivyClusters = [
    { wall: 'south', x: -14.8, h: 6.4, n: 28 },
    { wall: 'south', x: -6.2, h: 5.2, n: 24 },
    { wall: 'south', x: 6.2, h: 4.8, n: 22 },
    { wall: 'south', x: 14.5, h: 5.6, n: 24 },
    { wall: 'west', z: -14.2, h: 6.2, n: 26 },
    { wall: 'west', z: -4.2, h: 5.1, n: 20 },
    { wall: 'west', z: 9.8, h: 5.8, n: 22 },
    { wall: 'east', z: -13.8, h: 6.0, n: 26 },
    { wall: 'east', z: -3.5, h: 4.6, n: 20 },
    { wall: 'east', z: 11.4, h: 5.4, n: 22 },
    { wall: 'north', x: -14.0, h: 5.6, n: 22 },
    { wall: 'north', x: 13.8, h: 5.8, n: 22 },
    { wall: 'north', x: -4.6, h: 4.6, n: 18 },
    { wall: 'north', x: 4.6, h: 4.6, n: 18 },
  ];

  // Grounded corner & plinth shrubs seated tightly at ground level
  const shrubSpots: { pos: Vector3; scale: number; cards: number }[] = [
    { pos: new Vector3(-half + 1.35, 0.36, -half + 1.95), scale: 0.92, cards: 16 },
    { pos: new Vector3(half - 1.35, 0.36, -half + 1.95), scale: 0.92, cards: 16 },
    { pos: new Vector3(-half + 1.35, 0.36, half - 1.95), scale: 0.92, cards: 16 },
    { pos: new Vector3(half - 1.35, 0.36, half - 1.95), scale: 0.92, cards: 16 },
    { pos: new Vector3(-6.4, 0.32, -half + 1.15), scale: 0.78, cards: 12 },
    { pos: new Vector3(6.4, 0.32, -half + 1.15), scale: 0.78, cards: 12 },
    { pos: new Vector3(-half + 1.0, 0.3, -9.2), scale: 0.72, cards: 11 },
    { pos: new Vector3(half - 1.0, 0.3, -9.2), scale: 0.72, cards: 11 },
  ];

  let instanceCount = 0;
  let swayBase: { x: number; y: number; z: number; yaw: number; sx: number; sy: number; phase: number }[] = [];
  let swayBuffer = new Float32Array(16);

  const updateSway = (t: number) => {
    for (let i = 0; i < swayBase.length; i++) {
      const b = swayBase[i];
      const gust = Math.sin(t * 1.42 + b.phase) * 0.1 + Math.sin(t * 2.55 + b.phase * 1.7) * 0.04;
      tmpP.set(b.x, b.y, b.z);
      Quaternion.RotationYawPitchRollToRef(b.yaw, gust * 0.7, gust, tmpQ);
      tmpS.set(b.sx, b.sy, b.sx);
      Matrix.ComposeToRef(tmpS, tmpQ, tmpP, tmpM);
      tmpM.copyToArray(swayBuffer, i * 16);
    }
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

  const populate = (density: number) => {
    const rng = createRng(5179);
    instanceCount = 0;
    flowerAnchors.length = 0;

    const lushMats: number[] = [];
    const lushCols: number[] = [];
    const broadMats: number[] = [];
    const broadCols: number[] = [];
    const tallMats: number[] = [];
    const tallCols: number[] = [];
    const swayCols: number[] = [];
    swayBase = [];

    // Domain-warped organic clumped scatter (eliminates visible straight grid rows!)
    const cellStep = 0.68 / Math.sqrt(Math.max(0.35, density));
    for (let gx = -half + 0.34; gx <= half - 0.34; gx += cellStep) {
      for (let gz = -half + 0.34; gz <= half - 0.34; gz += cellStep) {
        // Low-frequency warp pulls seed positions into irregular natural meadow drifts
        const warpX = (fbm2D(gx * 0.32 + 1.7, gz * 0.32 - 3.3, 2, 709) - 0.5) * cellStep * 1.1;
        const warpZ = (fbm2D(gx * 0.32 - 5.1, gz * 0.32 + 2.9, 2, 919) - 0.5) * cellStep * 1.1;
        const subCount = rng() < 0.64 ? 2 : 1;

        for (let s = 0; s < subCount; s++) {
          const clusterAng = rng() * Math.PI * 2;
          const clusterR = s === 0 ? rng() * cellStep * 0.72 : 0.14 + rng() * cellStep * 0.56;
          const x = gx + warpX + Math.cos(clusterAng) * clusterR;
          const z = gz + warpZ + Math.sin(clusterAng) * clusterR;
          if (Math.abs(x) > half - 0.24 || Math.abs(z) > half - 0.24) continue;

          const pathM = isOnPath(x, z);
          const mask = meadowMask(x, z);
          if (mask < 0.15 || rng() > mask * 0.96) continue;

          const gy = getHeight(x, z);
          const wallDist = Math.min(half - Math.abs(x), half - Math.abs(z));
          const inWallShade = wallDist < 2.8;
          const nearEdge = pathM > 0.12 && pathM <= 0.62;
          const dryPatch = smoothRange(0.5, 0.8, fbm2D(x * 0.24 - 3, z * 0.24 + 9, 2, 419));
          const tallPatch = fbm2D(x * 0.34 + 9.4, z * 0.34 - 6.1, 2, 613);
          const useTall = !nearEdge && (inWallShade || tallPatch > 0.56);

          const scaleXZ = 1.18 + rng() * 1.02 * (0.62 + mask * 0.48);
          const scaleY = (useTall ? 0.88 : 0.76) + rng() * (useTall ? 0.78 : 0.64);
          const yaw = rng() * Math.PI * 2;
          // Seat root firmly inside terrain slope (-0.025m) so blades never float
          tmpP.set(x, gy - 0.025, z);
          Quaternion.RotationYawPitchRollToRef(yaw, (rng() - 0.5) * 0.18, (rng() - 0.5) * 0.18, tmpQ);
          tmpS.set(scaleXZ, scaleY, scaleXZ);
          Matrix.ComposeToRef(tmpS, tmpQ, tmpP, tmpM);

          // Energy-conserving muted European olive / golden-straw palette (strictly <= 0.98)
          const shade = inWallShade ? 0.68 + rng() * 0.16 : 0.78 + rng() * 0.18;
          const cr = (0.78 + dryPatch * 0.22 + (rng() - 0.5) * 0.1) * shade;
          const cg = (0.86 + dryPatch * 0.04 + (rng() - 0.5) * 0.08) * shade;
          const cb = (0.62 - dryPatch * 0.12 + (rng() - 0.5) * 0.06) * shade;

          if (nearEdge || (rng() < 0.24 && mask > 0.28)) {
            broadMats.push(...tmpM.toArray());
            broadCols.push(clamp(cr * 0.92, 0.36, 0.94), clamp(cg * 0.96, 0.4, 0.96), clamp(cb * 0.86, 0.26, 0.76), 1);
          } else if (useTall && swayBase.length < 96 && rng() < 0.15) {
            swayBase.push({ x, y: gy - 0.025, z, yaw, sx: scaleXZ, sy: scaleY, phase: x * 0.31 + z * 0.23 + rng() * 2.4 });
            swayCols.push(clamp(cr * 1.02, 0.4, 0.98), clamp(cg, 0.4, 0.96), clamp(cb, 0.28, 0.78), 1);
          } else if (useTall && rng() < 0.5) {
            tallMats.push(...tmpM.toArray());
            tallCols.push(clamp(cr, 0.38, 0.98), clamp(cg, 0.38, 0.96), clamp(cb, 0.28, 0.78), 1);
          } else {
            lushMats.push(...tmpM.toArray());
            lushCols.push(clamp(cr, 0.36, 0.95), clamp(cg, 0.38, 0.96), clamp(cb, 0.26, 0.74), 1);
          }
          instanceCount++;
        }
      }
    }

    applyBuffer(lushClump, lushMats, lushCols);
    applyBuffer(broadClump, broadMats, broadCols);
    applyBuffer(tallClump, tallMats, tallCols);

    if (swayBase.length > 0) {
      swayBuffer = new Float32Array(swayBase.length * 16);
      updateSway(0);
      swayClump.setEnabled(true);
      swayClump.thinInstanceSetBuffer('matrix', swayBuffer, 16, false);
      swayClump.thinInstanceSetBuffer('color', new Float32Array(swayCols), 4, true);
      swayClump.refreshBoundingInfo();
    } else {
      swayClump.setEnabled(false);
    }

    // Broadleaf clover/weed rosettes hugging path edges & damp plinths
    const cloverMats: number[] = [];
    for (let i = 0; i < Math.round(160 * density); i++) {
      const cx = (rng() * 2 - 1) * (half - 0.6);
      const cz = (rng() * 2 - 1) * (half - 0.6);
      const pm = isOnPath(cx, cz);
      const wallDist = Math.min(half - Math.abs(cx), half - Math.abs(cz));
      if (pm > 0.62 || (pm < 0.1 && wallDist > 3.2 && rng() > 0.26)) continue;
      const gy = getHeight(cx, cz);
      const s = 0.78 + rng() * 0.78;
      tmpP.set(cx, gy - 0.015, cz);
      Quaternion.RotationYawPitchRollToRef(rng() * Math.PI * 2, (rng() - 0.5) * 0.14, (rng() - 0.5) * 0.14, tmpQ);
      tmpS.set(s, s * 0.55, s);
      Matrix.ComposeToRef(tmpS, tmpQ, tmpP, tmpM);
      cloverMats.push(...tmpM.toArray());
      instanceCount++;
    }
    applyBuffer(clover.mesh, cloverMats);

    // Organic drifts of white daisies, golden buttercups, and muted lavender blooms
    const daisyMats: number[] = [];
    const butterMats: number[] = [];
    const lavenderMats: number[] = [];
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
      if (meadowMask(cx, cz) < 0.34) continue;

      const spPick = rng();
      const species = spPick < 0.48 ? 'daisy' : spPick < 0.82 ? 'buttercup' : 'lavender';
      const bloomsInDrift = 9 + Math.floor(rng() * 14);
      flowerAnchors.push(new Vector3(cx, getHeight(cx, cz) + 0.34, cz));

      for (let k = 0; k < bloomsInDrift; k++) {
        const a = rng() * Math.PI * 2;
        const dist = Math.pow(rng(), 0.72) * 2.2;
        const fx = cx + Math.cos(a) * dist;
        const fz = cz + Math.sin(a) * dist;
        if (Math.abs(fx) > half - 0.5 || Math.abs(fz) > half - 0.5) continue;
        if (meadowMask(fx, fz) < 0.32) continue;

        const fy = getHeight(fx, fz);
        const s = 0.78 + rng() * 0.54;
        // Firm stem burial into terrain (-0.018m)
        tmpP.set(fx, fy - 0.018, fz);
        Quaternion.RotationYawPitchRollToRef(rng() * Math.PI * 2, (rng() - 0.5) * 0.28, (rng() - 0.5) * 0.28, tmpQ);
        tmpS.set(s, s * (0.85 + rng() * 0.45), s);
        Matrix.ComposeToRef(tmpS, tmpQ, tmpP, tmpM);
        if (species === 'daisy') daisyMats.push(...tmpM.toArray());
        else if (species === 'buttercup') butterMats.push(...tmpM.toArray());
        else lavenderMats.push(...tmpM.toArray());
        instanceCount++;
      }
    }

    applyBuffer(daisy.mesh, daisyMats);
    applyBuffer(buttercup.mesh, butterMats);
    applyBuffer(lavender.mesh, lavenderMats);

    // Climbing ivy hugging wall stone faces tightly (no mid-air float!) + volumetric corner shrubs
    const frondMats: number[] = [];
    const frondCols: number[] = [];
    for (const cl of ivyClusters) {
      const count = Math.max(8, Math.round(cl.n * density));
      for (let i = 0; i < count; i++) {
        const ly = 0.16 + Math.pow(rng(), 1.15) * cl.h;
        const spread = (rng() - 0.5) * 3.0 * (1 - (ly / (cl.h + 1.4)) * 0.62);
        // Step just outside plinth (0.28m) below 1.22m, hug main ashlar face closely (0.06..0.14m) above!
        const wallOff = ly < ARENA_DIM.plinthHeight + 0.18 ? ARENA_DIM.plinthDepth + 0.05 + rng() * 0.06 : 0.06 + rng() * 0.08;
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
        Quaternion.RotationYawPitchRollToRef(yaw + (rng() - 0.5) * 0.36, (rng() - 0.5) * 0.18, (rng() - 0.5) * 0.58, tmpQ);
        tmpS.set(s, s * (0.9 + rng() * 0.22), 1);
        Matrix.ComposeToRef(tmpS, tmpQ, tmpP, tmpM);
        frondMats.push(...tmpM.toArray());
        // Slightly darker shaded lower foliage transitioning to sunlit olive tips
        const vShade = clamp(0.68 + (ly / cl.h) * 0.28 + (rng() - 0.5) * 0.1, 0.54, 0.98);
        frondCols.push(vShade * 0.96, vShade, vShade * 0.88, 1);
        instanceCount++;
      }
    }

    for (const spot of shrubSpots) {
      const gy = getHeight(spot.pos.x, spot.pos.z);
      const cards = Math.max(7, Math.round(spot.cards * density));
      for (let k = 0; k < cards; k++) {
        const a = (k / cards) * Math.PI * 2 + rng() * 0.45;
        const inner = k < cards * 0.4;
        const rad = inner ? 0.14 + rng() * 0.2 : 0.28 + rng() * 0.26;
        const s = spot.scale * (inner ? 0.65 + rng() * 0.35 : 0.55 + rng() * 0.48);
        tmpP.set(
          spot.pos.x + Math.cos(a) * rad,
          gy + spot.pos.y * (inner ? 1.05 : 0.82) + (rng() - 0.35) * 0.18,
          spot.pos.z + Math.sin(a) * rad,
        );
        Quaternion.RotationYawPitchRollToRef(a, 0.28 + rng() * 0.52, (rng() - 0.5) * 0.42, tmpQ);
        tmpS.set(s, s * 0.92, 1);
        Matrix.ComposeToRef(tmpS, tmpQ, tmpP, tmpM);
        frondMats.push(...tmpM.toArray());
        // Dark core AO inside shrubs for convincing 3D volume
        const bShade = inner ? 0.58 + rng() * 0.12 : 0.78 + rng() * 0.16;
        frondCols.push(bShade * 0.94, bShade, bShade * 0.86, 1);
        instanceCount++;
      }
    }

    applyBuffer(frondProto, frondMats, frondCols);

    if (flowerAnchors.length < 4) {
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2;
        flowerAnchors.push(new Vector3(Math.cos(a) * 8, getHeight(Math.cos(a) * 8, Math.sin(a) * 8) + 0.36, Math.sin(a) * 8));
      }
    }
  };

  populate(initialDensity);

  let windTime = 0;
  const update = (dt: number) => {
    if (swayBase.length === 0) return;
    windTime += dt;
    updateSway(windTime);
    swayClump.thinInstanceBufferUpdated('matrix');
  };

  return {
    root,
    get instanceCount() {
      return instanceCount;
    },
    flowerAnchors,
    setDensity: (density: number) => populate(density),
    update,
    dispose: () => {
      for (const m of extraMats) m.dispose();
      root.dispose();
    },
  };
}
