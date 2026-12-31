import {
  Matrix,
  Mesh,
  MeshBuilder,
  Quaternion,
  Texture,
  TransformNode,
  Vector3,
  VertexData,
  type Scene,
} from '@babylonjs/core';
import { ARENA_DIM } from '../arena/dimensions';
import { clamp, createRng } from '../materials/noise';
import {
  alignWoodGrainUVs,
  applyWoodWeatheringVertexColors,
  createBeveledBoxMesh,
  createRoundedWedgeStone,
} from './beveledGeometry';
import type { MaterialLibrary } from '../materials/MaterialLibrary';

export interface CentralWellResult {
  root: TransformNode;
  shadowCasters: Mesh[];
  shadowReceivers: Mesh[];
  instanceCount: number;
  updateWater: (dt: number) => void;
}

/**
 * Compact, rustic ancient medieval limestone well matching the approved visual reference.
 * Seated flush directly on the circular cobbled courtyard plaza at exact (0, 0, 0).
 * Includes staggered rounded fieldstone curb courses, weathered oak gable roof, windlass with
 * left-side wrought-iron crank, wound rope, oak stave bucket resting near the rim, and deep water shaft.
 */
export function buildCentralWell(scene: Scene, materials: MaterialLibrary): CentralWellResult {
  const root = new TransformNode('central_well_root', scene);
  root.position.set(0, 0, 0);

  const shadowCasters: Mesh[] = [];
  const shadowReceivers: Mesh[] = [];
  const buckets = new Map<string, { mat: Mesh['material']; meshes: Mesh[] }>();
  let instanceCount = 0;
  const rng = createRng(7057);
  const w = ARENA_DIM.well;

  const register = (mesh: Mesh, mat: Mesh['material'], parent: TransformNode = root) => {
    mesh.material = mat;
    mesh.parent = parent;
    mesh.computeWorldMatrix(true);
    const key = mat ? mat.name : 'def';
    let b = buckets.get(key);
    if (!b) {
      b = { mat, meshes: [] };
      buckets.set(key, b);
    }
    b.meshes.push(mesh);
    return mesh;
  };

  // 1. Subtle low ground collar ring anchoring the well curb flush onto the cobbled plaza
  const baseRing = createRoundedWedgeStone(
    scene,
    'well_base_collar_proto',
    w.innerRadius,
    w.outerRadius + 0.14,
    0.16,
    (Math.PI * 2) / 18,
    0.03,
    0.96,
  );
  baseRing.material = materials.ashlarLowerWall;
  baseRing.receiveShadows = true;
  baseRing.parent = root;
  const tmpM = new Matrix();
  const tmpQ = new Quaternion();
  const bcMats: number[] = [];
  const bcCols: number[] = [];
  for (let i = 0; i < 18; i++) {
    const a = (i / 18) * Math.PI * 2;
    Quaternion.RotationYawPitchRollToRef(a, 0, 0, tmpQ);
    Matrix.ComposeToRef(new Vector3(1, 1, 1), tmpQ, new Vector3(0, 0.08, 0), tmpM);
    bcMats.push(...tmpM.toArray());
    const v = 0.82 + rng() * 0.18;
    bcCols.push(v, v * 0.98, v * 0.92, 1);
    instanceCount++;
  }
  baseRing.thinInstanceSetBuffer('matrix', new Float32Array(bcMats), 16, true);
  baseRing.thinInstanceSetBuffer('color', new Float32Array(bcCols), 4, true);
  baseRing.refreshBoundingInfo();
  shadowReceivers.push(baseRing);

  // 2. Deep stone shaft descending cleanly below ground to reflective water
  const shaftTube = MeshBuilder.CreateTube(
    'well_inner_shaft',
    {
      path: [new Vector3(0, -w.shaftDepth, 0), new Vector3(0, w.curbHeight - 0.08, 0)],
      radius: w.innerRadius + 0.02,
      tessellation: 26,
      sideOrientation: Mesh.BACKSIDE,
    },
    scene,
  );
  register(shaftTube, materials.darkRecessStone);

  const mortarCore = MeshBuilder.CreateTube(
    'well_mortar_core',
    {
      path: [new Vector3(0, 0.04, 0), new Vector3(0, w.curbHeight - 0.1, 0)],
      radius: w.outerRadius - 0.08,
      tessellation: 26,
      sideOrientation: Mesh.FRONTSIDE,
    },
    scene,
  );
  register(mortarCore, materials.darkRecessStone);

  const waterDisc = MeshBuilder.CreateDisc('well_water_surface', { radius: w.innerRadius + 0.03, tessellation: 24 }, scene);
  waterDisc.rotation.x = Math.PI / 2;
  waterDisc.position.y = w.waterY;
  waterDisc.material = materials.wellWater;
  waterDisc.parent = root;

  const pitBottom = MeshBuilder.CreateDisc('well_pit_bottom', { radius: w.innerRadius + 0.05, tessellation: 14 }, scene);
  pitBottom.rotation.x = Math.PI / 2;
  pitBottom.position.y = -w.shaftDepth;
  pitBottom.material = materials.darkRecessStone;
  pitBottom.parent = root;

  // 3. Staggered rustic courses of rounded weathered limestone blocks forming the circular curb
  const courses = 5;
  const blocksPerCourse = 18;
  const courseH = (w.curbHeight - 0.16) / courses;
  const blockProto = createRoundedWedgeStone(
    scene,
    'well_curb_block_proto',
    w.innerRadius,
    w.outerRadius,
    courseH * 0.985,
    (Math.PI * 2) / blocksPerCourse,
    0.012,
    0.988,
  );
  blockProto.material = materials.wellStone;
  blockProto.receiveShadows = true;
  blockProto.parent = root;
  shadowCasters.push(blockProto);
  shadowReceivers.push(blockProto);

  const wbMats: number[] = [];
  const wbCols: number[] = [];
  for (let c = 0; c < courses; c++) {
    const cy = 0.14 + (c + 0.5) * courseH;
    const stagger = (c % 2) * (Math.PI / blocksPerCourse);
    for (let i = 0; i < blocksPerCourse; i++) {
      const ang = (i / blocksPerCourse) * Math.PI * 2 + stagger + (rng() - 0.5) * 0.02;
      Quaternion.RotationYawPitchRollToRef(ang, (rng() - 0.5) * 0.015, (rng() - 0.5) * 0.015, tmpQ);
      Matrix.ComposeToRef(new Vector3(0.98 + rng() * 0.04, 0.95 + rng() * 0.08, 1), tmpQ, new Vector3(0, cy, 0), tmpM);
      wbMats.push(...tmpM.toArray());

      const hShade = 0.7 + (c / courses) * 0.3;
      const v = (0.7 + rng() * 0.28) * hShade;
      const warm = (rng() - 0.5) * 0.08;
      const moss = c <= 1 && rng() > 0.5 ? 0.045 : 0;
      wbCols.push(
        clamp(v + warm - moss * 0.5, 0.42, 0.98),
        clamp(v + warm * 0.25 + moss * 0.2, 0.44, 0.96),
        clamp(v - warm * 0.65 - moss * 0.9, 0.38, 0.9),
        1,
      );
      instanceCount++;
    }
  }
  blockProto.thinInstanceSetBuffer('matrix', new Float32Array(wbMats), 16, true);
  blockProto.thinInstanceSetBuffer('color', new Float32Array(wbCols), 4, true);
  blockProto.refreshBoundingInfo();

  // Cantilevered dressed rim capstones (tight hand-hewn joints matching weathered curb stone)
  const capProto = createRoundedWedgeStone(
    scene,
    'well_capstone_proto',
    w.innerRadius - 0.04,
    w.outerRadius + 0.1,
    0.14,
    (Math.PI * 2) / 14,
    0.016,
    0.988,
  );
  capProto.material = materials.wellStone;
  capProto.receiveShadows = true;
  capProto.parent = root;
  shadowCasters.push(capProto);
  shadowReceivers.push(capProto);

  const capMats: number[] = [];
  const capCols: number[] = [];
  for (let i = 0; i < 14; i++) {
    const ang = (i / 14) * Math.PI * 2;
    Quaternion.RotationYawPitchRollToRef(ang, 0, 0, tmpQ);
    Matrix.ComposeToRef(new Vector3(1, 0.98 + rng() * 0.04, 1), tmpQ, new Vector3(0, w.curbHeight, 0), tmpM);
    capMats.push(...tmpM.toArray());
    const v = 0.8 + rng() * 0.16;
    capCols.push(v, v * 0.97, v * 0.91, 1);
    instanceCount++;
  }
  capProto.thinInstanceSetBuffer('matrix', new Float32Array(capMats), 16, true);
  capProto.thinInstanceSetBuffer('color', new Float32Array(capCols), 4, true);
  capProto.refreshBoundingInfo();

  // 4. Weathered oak timber lifting frame & gable shingle roof matching reference
  const postX = w.postOffsetX; // 1.46m
  const postBaseY = 0.06;
  const postH = w.postHeight - postBaseY;

  let timberIdx = 0;
  const addTimber = (
    name: string,
    bw: number,
    bh: number,
    bd: number,
    lx: number,
    ly: number,
    lz: number,
    rx = 0,
    ry = 0,
    rz = 0,
  ) => {
    // Deterministic plank-interior offset (avoids dark seam edge at u=0 on narrow beams/posts)
    const uOff = (0.09 + ((timberIdx * 0.27) % 0.78));
    const vOff = (timberIdx * 0.37) % 1.0;
    timberIdx++;
    const m = createBeveledBoxMesh(scene, name, bw, bh, bd, Math.min(0.025, bw * 0.2), 2.8, 0, 1, uOff, vOff);
    m.position.set(lx, ly, lz);
    m.rotation.set(rx, ry, rz);
    return register(m, materials.oakTimber);
  };

  for (const side of [-1, 1]) {
    addTimber(`well_post_${side}`, 0.19, postH, 0.19, side * postX, postBaseY + postH * 0.5, 0);
    // Diagonal knee braces tying posts to tie beam
    addTimber(`well_brace_${side}`, 0.12, 0.82, 0.12, side * (postX - 0.26), w.postHeight - 0.3, 0, 0, 0, side * 0.78);
    for (const zSide of [-1, 1]) {
      addTimber(`well_ebrace_${side}_${zSide}`, 0.11, 0.68, 0.11, side * postX, w.postHeight - 0.32, zSide * 0.34, zSide * 0.78, 0, 0);
    }
    const bearing = createBeveledBoxMesh(scene, `well_bearing_${side}`, 0.22, 0.22, 0.22, 0.02, 1.5);
    bearing.position.set(side * postX, w.windlassY, 0);
    register(bearing, materials.forgedIron);
    // Forged-iron collar strap wrapping oak post at tie-beam joint
    const collar = MeshBuilder.CreateBox(`well_collar_${side}`, { width: 0.24, height: 0.09, depth: 0.24 }, scene);
    collar.position.set(side * postX, w.postHeight - 0.14, 0);
    register(collar, materials.forgedIron);
  }

  alignWoodGrainUVs(addTimber('well_tie_beam', postX * 2 + 0.65, 0.19, 0.2, 0, w.postHeight, 0), 'x');
  for (const zSide of [-1, 1]) {
    alignWoodGrainUVs(addTimber(`well_eave_${zSide}`, postX * 2 + 1.05, 0.15, 0.15, 0, w.postHeight + 0.03, zSide * 1.08), 'x');
  }
  const roofPeakY = w.roofPeakY;
  alignWoodGrainUVs(addTimber('well_ridge', postX * 2 + 1.25, 0.18, 0.14, 0, roofPeakY - 0.12, 0), 'x');

  const slopeAngle = Math.atan2(roofPeakY - w.postHeight + 0.03, 1.26);
  const slopeLen = Math.hypot(roofPeakY - w.postHeight + 0.1, 1.44);
  for (const rx of [-1.72, -0.86, 0, 0.86, 1.72]) {
    for (const zSide of [-1, 1]) {
      alignWoodGrainUVs(addTimber(`well_rafter_${rx}_${zSide}`, 0.1, 0.12, slopeLen, rx, (w.postHeight + roofPeakY) * 0.5 - 0.05, zSide * 0.68, zSide * slopeAngle, 0, 0), 'z');
    }
  }

  // Gable wood infill (offset UVs between sides so both gables have unique aged planks)
  for (const side of [-1, 1]) {
    const tri = new Mesh(`well_gable_${side}`, scene);
    const gx = side * (postX + 0.02);
    const base = w.postHeight + 0.04;
    const pos = [gx, base, -1.06, gx, base, 1.06, gx, roofPeakY - 0.06, 0];
    const idx = side === 1 ? [0, 1, 2] : [0, 2, 1];
    const norms: number[] = [];
    VertexData.ComputeNormals(pos, idx, norms);
    const gOffU = side === 1 ? 0.37 : 0.0;
    const gOffV = side === 1 ? 0.29 : 0.0;
    const vd = new VertexData();
    vd.positions = pos;
    vd.indices = idx;
    vd.normals = norms;
    vd.uvs = [gOffU, gOffV, 1 + gOffU, gOffV, 0.5 + gOffU, 1 + gOffV];
    vd.applyToMesh(tri, false);
    register(tri, materials.oakDoor);
  }

  // Weathered shingle gable roof slopes + ridge cap (offset opposite slope so shakes never mirror)
  const roofW = postX * 2 + 1.42;
  for (const zSide of [-1, 1]) {
    const deck = createBeveledBoxMesh(
      scene,
      `well_roof_${zSide}`,
      roofW,
      0.11,
      slopeLen + 0.2,
      0.024,
      3.4,
      0,
      1,
      zSide === 1 ? 0.41 : 0.0,
      zSide === 1 ? 0.23 : 0.0,
    );
    deck.position.set(0, (w.postHeight + roofPeakY) * 0.5 + 0.02, zSide * 0.72);
    deck.rotation.x = zSide * slopeAngle;
    register(deck, materials.roofShingles);
  }
  const ridgeCap = MeshBuilder.CreateCylinder('well_ridge_cap', { diameter: 0.2, height: roofW + 0.08, tessellation: 10 }, scene);
  ridgeCap.rotation.z = Math.PI / 2;
  ridgeCap.position.set(0, roofPeakY + 0.05, 0);
  register(ridgeCap, materials.roofShingles);

  // 5. Windlass drum, wrought-iron crank (left side matching reference!), hemp rope & oak bucket
  const drum = MeshBuilder.CreateCylinder('well_drum', { diameter: 0.28, height: postX * 1.82, tessellation: 14 }, scene);
  drum.rotation.z = Math.PI / 2;
  drum.position.set(0, w.windlassY, 0);
  register(drum, materials.oakTimber);

  const axle = MeshBuilder.CreateCylinder('well_axle', { diameter: 0.07, height: postX * 2 + 0.68, tessellation: 8 }, scene);
  axle.rotation.z = Math.PI / 2;
  axle.position.set(-0.08, w.windlassY, 0);
  register(axle, materials.forgedIron);

  const crankArm = MeshBuilder.CreateBox('well_crank_arm', { width: 0.05, height: 0.44, depth: 0.06 }, scene);
  crankArm.position.set(-postX - 0.36, w.windlassY - 0.16, 0);
  register(crankArm, materials.forgedIron);

  const crankGrip = MeshBuilder.CreateCylinder('well_crank_grip', { diameter: 0.068, height: 0.28, tessellation: 8 }, scene);
  crankGrip.rotation.z = Math.PI / 2;
  crankGrip.position.set(-postX - 0.5, w.windlassY - 0.35, 0);
  register(crankGrip, materials.oakTimber);

  // Forged-iron ratchet wheel beside right post bearing
  const ratchet = MeshBuilder.CreateCylinder('well_ratchet', { diameter: 0.34, height: 0.045, tessellation: 12 }, scene);
  ratchet.rotation.z = Math.PI / 2;
  ratchet.position.set(postX - 0.16, w.windlassY, 0);
  register(ratchet, materials.forgedIron);

  const ropeSleeve = MeshBuilder.CreateCylinder('well_rope_wrap', { diameter: 0.32, height: 0.56, tessellation: 16 }, scene);
  ropeSleeve.rotation.z = Math.PI / 2;
  ropeSleeve.position.set(0, w.windlassY, 0);
  register(ropeSleeve, materials.hempRope);

  // Subtle individual rope coil rings wound around drum for authentic close-up silhouette
  for (let ri = -3; ri <= 3; ri++) {
    const turn = MeshBuilder.CreateTorus(`well_rcoil_${ri}`, { diameter: 0.33, thickness: 0.032, tessellation: 14 }, scene);
    turn.rotation.z = Math.PI / 2;
    turn.position.set(ri * 0.072, w.windlassY, 0);
    register(turn, materials.hempRope);
  }

  const bucketY = 1.48;
  const ropeStartZ = 0.165;
  const ropeEndY = bucketY + 0.36;
  const ropeLen = w.windlassY - ropeEndY;
  const dropRope = MeshBuilder.CreateCylinder('well_drop_rope', { diameter: 0.036, height: ropeLen, tessellation: 8 }, scene);
  dropRope.position.set(0, ropeEndY + ropeLen * 0.5, ropeStartZ);
  register(dropRope, materials.hempRope);

  // Oak stave bucket with horizontal iron hoops & curved bail handle
  const bg = new TransformNode('well_bucket', scene);
  bg.position.set(0, bucketY, ropeStartZ);
  bg.rotation.z = 0.04;
  bg.parent = root;
  bg.computeWorldMatrix(true);

  const bWall = 0.02;
  const bHalfH = 0.195;
  const bOuterTop = 0.2;
  const bOuterBot = 0.155;
  const bFloorY = -bHalfH + 0.03;
  const bucketProfile = [
    new Vector3(0.001, -bHalfH, 0),
    new Vector3(bOuterBot, -bHalfH, 0),
    new Vector3(bOuterTop, bHalfH, 0),
    new Vector3(bOuterTop - bWall, bHalfH, 0),
    new Vector3(bOuterBot - bWall, bFloorY, 0),
    new Vector3(0.001, bFloorY, 0),
  ];
  const bBody = MeshBuilder.CreateLathe(
    'well_bbody',
    { shape: bucketProfile, tessellation: 14, sideOrientation: Mesh.FRONTSIDE },
    scene,
  );
  register(bBody, materials.oakDoor, bg);

  const bWater = MeshBuilder.CreateDisc('well_bwater', { radius: 0.171, tessellation: 12 }, scene);
  bWater.rotation.x = Math.PI / 2;
  bWater.position.y = 0.13;
  bWater.material = materials.wellWater;
  bWater.parent = bg;

  for (const [hy, hd] of [[-0.09, 0.34], [0.09, 0.39]]) {
    const hoop = MeshBuilder.CreateTorus(`well_bhoop_${hy}`, { diameter: hd, thickness: 0.024, tessellation: 12 }, scene);
    hoop.position.y = hy;
    register(hoop, materials.forgedIron, bg);
  }
  // Rounded stave rim lip framing top opening of bucket
  const rimLip = MeshBuilder.CreateTorus('well_brim', { diameter: 0.4, thickness: 0.028, tessellation: 14 }, scene);
  rimLip.position.y = 0.19;
  register(rimLip, materials.oakDoor, bg);

  const bailPath: Vector3[] = [];
  for (let i = 0; i <= 12; i++) {
    const a = (i / 12) * Math.PI;
    bailPath.push(new Vector3(Math.cos(a) * 0.2, 0.16 + Math.sin(a) * 0.21, 0));
  }
  const bail = MeshBuilder.CreateTube('well_bbail', { path: bailPath, radius: 0.013, tessellation: 8, cap: Mesh.CAP_ALL }, scene);
  register(bail, materials.forgedIron, bg);

  // Merge static well meshes by material
  for (const [key, bucket] of buckets.entries()) {
    if (bucket.meshes.length === 0) continue;
    const merged = Mesh.MergeMeshes(bucket.meshes, true, true, undefined, false, false);
    if (merged) {
      merged.name = `central_well_merged_${key}`;
      merged.material = bucket.mat;
      merged.parent = root;
      merged.receiveShadows = true;
      if (
        bucket.mat === materials.oakTimber ||
        bucket.mat === materials.oakDoor ||
        bucket.mat === materials.roofShingles
      ) {
        applyWoodWeatheringVertexColors(merged, w.postHeight);
      }
      shadowReceivers.push(merged);
      if (bucket.mat !== materials.darkRecessStone && bucket.mat !== materials.hempRope) {
        shadowCasters.push(merged);
      }
    }
  }

  let waterTime = 0;
  const updateWater = (dt: number) => {
    waterTime += dt;
    if (materials.waterNormal instanceof Texture) {
      materials.waterNormal.uOffset = waterTime * 0.022 + Math.sin(waterTime * 0.27) * 0.015;
      materials.waterNormal.vOffset = Math.sin(waterTime * 0.38) * 0.024 + waterTime * 0.011;
    }
  };

  return { root, shadowCasters, shadowReceivers, instanceCount, updateWater };
}
