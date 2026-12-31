import {
  Mesh,
  MeshBuilder,
  TransformNode,
  VertexData,
  type Scene,
} from '@babylonjs/core';
import { ARENA_DIM } from '../arena/dimensions';
import {
  applyStoneWeatheringVertexColors,
  applyWoodWeatheringVertexColors,
  createBeveledBoxMesh,
} from './beveledGeometry';
import type { MaterialLibrary } from '../materials/MaterialLibrary';

export interface SouthGateResult {
  root: TransformNode;
  shadowCasters: Mesh[];
  shadowReceivers: Mesh[];
}

function pointedArchY(x: number, halfW: number, springY: number, apexY: number): number {
  const ax = Math.min(Math.abs(x), halfW);
  const u = ax / halfW;
  const rise = apexY - springY;
  return springY + rise * Math.pow(Math.max(0, 1 - u * u), 0.58);
}

function createDoorLeafMesh(
  scene: Scene,
  name: string,
  side: -1 | 1,
  halfW: number,
  springY: number,
  apexY: number,
  thickness: number,
): Mesh {
  const segs = 14;
  const gap = 0.03;
  const xMin = side === -1 ? -halfW : gap;
  const xMax = side === -1 ? -gap : halfW;

  const frontZ = thickness * 0.5;
  const backZ = -thickness * 0.5;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  const uOff = side === 1 ? 0.43 : 0.0;
  const vOff = side === 1 ? 0.27 : 0.0;
  for (let i = 0; i <= segs; i++) {
    const t = i / segs;
    const x = xMin + (xMax - xMin) * t;
    const topY = pointedArchY(x, halfW, springY, apexY) - 0.02;
    const u = (x - xMin) / (xMax - xMin) + uOff;
    const vTop = topY / apexY + vOff;
    positions.push(x, 0.08, frontZ, x, topY, frontZ, x, 0.08, backZ, x, topY, backZ);
    uvs.push(u, vOff, u, vTop, u, vOff, u, vTop);
  }

  for (let i = 0; i < segs; i++) {
    const b = i * 4;
    const n = (i + 1) * 4;
    indices.push(b, b + 1, n + 1, b, n + 1, n);
    indices.push(b + 2, n + 3, b + 3, b + 2, n + 2, n + 3);
    indices.push(b + 1, n + 3, n + 1, b + 1, b + 3, n + 3);
  }
  const seamIdx = side === -1 ? segs * 4 : 0;
  if (side === -1) {
    indices.push(seamIdx, seamIdx + 3, seamIdx + 1, seamIdx, seamIdx + 2, seamIdx + 3);
  } else {
    indices.push(seamIdx, seamIdx + 1, seamIdx + 3, seamIdx, seamIdx + 3, seamIdx + 2);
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

/**
 * Wide monumental flat-topped crenellated medieval South Gatehouse (matching the visual reference!):
 * - Solid wide warm limestone keep mass projecting cleanly forward from the South Wall (-Z = -20m)
 * - Projecting corbelled machicolation parapet crown with square crenellated battlements
 * - Prominent carved Iron Lion rampant shield escutcheon flanked by narrow arrow slits
 * - Recessed multi-order pointed Gothic stone archway
 * - Raised iron grid portcullis + heavy oak double doors with ornate wrought-iron straps & knockers
 * - Delicate wrought-iron wall lanterns flanking the entrance
 */
export function buildSouthGate(scene: Scene, materials: MaterialLibrary): SouthGateResult {
  const root = new TransformNode('south_gate_root', scene);
  root.position.set(0, 0, -ARENA_DIM.halfInterior);
  root.computeWorldMatrix(true);

  const shadowCasters: Mesh[] = [];
  const shadowReceivers: Mesh[] = [];
  const buckets = new Map<string, { mat: Mesh['material']; meshes: Mesh[] }>();

  const register = (mesh: Mesh, mat: Mesh['material']) => {
    mesh.material = mat;
    mesh.parent = root;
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

  const addBev = (
    name: string,
    w: number,
    h: number,
    d: number,
    bevel: number,
    lx: number,
    ly: number,
    lz: number,
    mat: Mesh['material'],
    rx = 0,
    rz = 0,
    tileMeters = 6.4,
    wear = 0.0,
    wearSeed = 1,
    uvOffU = 0.0,
    uvOffV = 0.0,
  ) => {
    const m = createBeveledBoxMesh(scene, name, w, h, d, bevel, tileMeters, wear, wearSeed, uvOffU, uvOffV);
    m.position.set(lx, ly, lz);
    m.rotation.set(rx, 0, rz);
    return register(m, mat);
  };

  const g = ARENA_DIM.gate;
  const hw = g.openingHalfWidth; // 2.7m
  const bw = g.blockWidth;       // 10.6m
  const bd = g.blockDepth;       // 4.2m
  const bh = g.blockHeight;      // 15.8m
  const frontZ = 1.65;           // projects nicely 1.65m into courtyard!
  const backZ = frontZ - bd;     // extends cleanly behind curtain wall (-2.55m)
  const centerZ = (frontZ + backZ) * 0.5;

  // 1. Massive wide rectangular limestone gatehouse flanking piers + solid upper block with rounded edge wear
  const sideW = (bw - hw * 2) * 0.5; // 2.6m thick flanking piers
  addBev('gate_pier_w', sideW, bh, bd, 0.14, -(hw + sideW * 0.5), bh * 0.5, centerZ, materials.ashlarWall, 0, 0, 6.4, 0.022, 11, 0.09, 0);
  addBev('gate_pier_e', sideW, bh, bd, 0.14, hw + sideW * 0.5, bh * 0.5, centerZ, materials.ashlarWall, 0, 0, 6.4, 0.022, 19, 0.53, 0);
  // Alternating dressed corner quoin stones up both projecting gatehouse corners
  for (const side of [-1, 1]) {
    const qx = side * (bw * 0.5 - 0.16);
    for (let qi = 0; qi < 9; qi++) {
      const qy = 1.9 + qi * 1.54;
      const wide = qi % 2 === 0;
      addBev(`gate_quoin_${side}_${qi}`, wide ? 0.68 : 0.44, 0.7, wide ? 0.42 : 0.64, 0.055, qx, qy, frontZ - 0.12, materials.carvedTrim, 0, 0, 2.6, 0.016, 30 + qi, (qi * 0.27 + (side > 0 ? 0.41 : 0)) % 1, (qi * 0.19) % 1);
    }
  }
  // Subtle battered darker base plinth around front projecting gatehouse piers
  addBev('gate_plinth_w', sideW + 0.34, 1.25, bd + 0.28, 0.12, -(hw + sideW * 0.5) - 0.1, 0.625, centerZ + 0.08, materials.ashlarLowerWall, 0, 0, 3.6, 0.018, 41, 0.15, 0.05);
  addBev('gate_plinth_e', sideW + 0.34, 1.25, bd + 0.28, 0.12, hw + sideW * 0.5 + 0.1, 0.625, centerZ + 0.08, materials.ashlarLowerWall, 0, 0, 3.6, 0.018, 47, 0.62, 0.05);

  // Upper solid masonry block bridging cleanly above the pointed archway
  const topBlockH = bh - 6.72;
  addBev('gate_upper_block', hw * 2 + 0.36, topBlockH, bd, 0.12, 0, 6.72 + topBlockH * 0.5, centerZ, materials.ashlarWall, 0, 0, 6.4, 0, 1, 0.29, 0.04);

  // Solid deep stone roof cap behind the parapet
  addBev('gate_roof_deck', bw + 0.4, 0.38, bd + 0.4, 0.08, 0, bh - 0.12, centerZ, materials.carvedTrim, 0, 0, 3.2);

  // 2. Projecting corbelled machicolation parapet crown & square crenellations matching reference!
  const crownW = bw + 0.92;
  const crownD = bd + 0.88;
  addBev('gate_crown', crownW, 0.54, crownD, 0.1, 0, bh + 0.12, centerZ, materials.carvedTrim, 0, 0, 3.2, 0, 1, 0.18, 0.34);

  // Stone corbel brackets along front & back cornice
  for (let x = -crownW * 0.5 + 0.45; x <= crownW * 0.5 - 0.44; x += 0.92) {
    addBev(`gate_cb_f_${x}`, 0.26, 0.56, 0.44, 0.05, x, bh - 0.32, centerZ + crownD * 0.5 - 0.22, materials.carvedTrim, 0.16, 0, 2.4);
    addBev(`gate_cb_b_${x}`, 0.26, 0.56, 0.44, 0.05, x, bh - 0.32, centerZ - crownD * 0.5 + 0.22, materials.carvedTrim, -0.16, 0, 2.4);
  }

  // Breastwork parapet + 5 bold square crenellated merlons across the front of the gatehouse!
  const mH = g.blockParapetTopY - (bh + 0.32); // 1.08m
  const pFrontZ = centerZ + crownD * 0.5 - 0.34;
  const pBackZ = centerZ - crownD * 0.5 + 0.34;
  addBev('gate_bw_f', crownW, 0.46, 0.68, 0.06, 0, bh + 0.56, pFrontZ, materials.ashlarWall, 0, 0, 5.8, 0, 1, 0.11, 0.08);
  addBev('gate_bw_b', crownW, 0.46, 0.68, 0.06, 0, bh + 0.56, pBackZ, materials.ashlarWall, 0, 0, 5.8, 0, 1, 0.47, 0.08);
  addBev('gate_bw_w', 0.68, 0.46, crownD, 0.06, -crownW * 0.5 + 0.34, bh + 0.56, centerZ, materials.ashlarWall, 0, 0, 5.8, 0, 1, 0.72, 0.08);
  addBev('gate_bw_e', 0.68, 0.46, crownD, 0.06, crownW * 0.5 - 0.34, bh + 0.56, centerZ, materials.ashlarWall, 0, 0, 5.8, 0, 1, 0.26, 0.08);

  const merlonXs = [-4.6, -2.3, 0, 2.3, 4.6];
  for (let mxi = 0; mxi < merlonXs.length; mxi++) {
    const mx = merlonXs[mxi];
    const moU = (mxi * 0.29 + 0.17) % 1;
    addBev(`gate_mf_${mx}`, 1.48, mH, 0.68, 0.06, mx, bh + 0.32 + mH * 0.5, pFrontZ, materials.ashlarWall, 0, 0, 5.6, 0, 1, moU, 0.14);
    addBev(`gate_mcf_${mx}`, 1.62, 0.18, 0.82, 0.05, mx, g.blockParapetTopY - 0.09, pFrontZ, materials.carvedTrim, 0, 0, 2.8, 0, 1, moU, 0.42);
    addBev(`gate_mb_${mx}`, 1.48, mH, 0.68, 0.06, mx, bh + 0.32 + mH * 0.5, pBackZ, materials.ashlarWall, 0, 0, 5.6, 0, 1, (moU + 0.35) % 1, 0.14);
    addBev(`gate_mcb_${mx}`, 1.62, 0.18, 0.82, 0.05, mx, g.blockParapetTopY - 0.09, pBackZ, materials.carvedTrim, 0, 0, 2.8, 0, 1, (moU + 0.35) % 1, 0.42);
  }

  // 3. Prominent carved stone Iron Lion rampant shield escutcheon & flanking arrow slits!
  const shieldPlane = MeshBuilder.CreateBox('gate_lion_shield', { width: 1.85, height: 2.15, depth: 0.24 }, scene);
  shieldPlane.position.set(0, 11.45, frontZ + 0.11);
  register(shieldPlane, materials.lionCrest);
  // Subtle rounded stone frame moulding around the shield
  addBev('gate_shield_cap', 2.04, 0.2, 0.32, 0.05, 0, 12.6, frontZ + 0.13, materials.carvedTrim, 0, 0, 2.4);

  for (const side of [-1, 1]) {
    const sx = side * 3.15;
    addBev(`gate_slit_${side}`, 0.28, 1.85, 0.18, 0.02, sx, 11.45, frontZ + 0.02, materials.darkRecessStone, 0, 0, 2.0);
    addBev(`gate_slit_sill_${side}`, 0.58, 0.18, 0.26, 0.04, sx, 10.46, frontZ + 0.06, materials.carvedTrim, 0, 0, 2.0);
  }

  // 4. Watertight spandrel masonry bridging between the pointed arch and upper gatehouse wall
  for (const side of [-1, 1] as const) {
    const spSegs = 12;
    const xStart = side === -1 ? -hw - 0.14 : 0.02;
    const xEnd = side === -1 ? -0.02 : hw + 0.14;
    const topY = 7.05;
    const zF = frontZ + 0.01;
    const zB = backZ;
    const pos: number[] = [];
    const uv: number[] = [];
    const idx: number[] = [];
    for (let i = 0; i <= spSegs; i++) {
      const t = i / spSegs;
      const x = xStart + (xEnd - xStart) * t;
      const archBot = pointedArchY(x, hw, g.springY, g.apexY) + 0.05;
      const yBot = Math.min(archBot, topY - 0.05);
      pos.push(x, yBot, zF, x, topY, zF, x, yBot, zB, x, topY, zB);
      const uWorld = x / 6.4 + 0.29;
      uv.push(uWorld, yBot / 6.4 + 0.04, uWorld, topY / 6.4 + 0.04, uWorld, yBot / 6.4 + 0.04, uWorld, topY / 6.4 + 0.04);
    }
    for (let i = 0; i < spSegs; i++) {
      const b = i * 4;
      const n = (i + 1) * 4;
      idx.push(b, b + 1, n + 1, b, n + 1, n);
      idx.push(b + 2, n + 3, b + 3, b + 2, n + 2, n + 3);
      idx.push(b, n, n + 2, b, n + 2, b + 2);
    }
    const norms: number[] = [];
    VertexData.ComputeNormals(pos, idx, norms);
    const spandrel = new Mesh(`gate_spandrel_${side}`, scene);
    const vd = new VertexData();
    vd.positions = pos;
    vd.indices = idx;
    vd.normals = norms;
    vd.uvs = uv;
    vd.applyToMesh(spandrel, false);
    register(spandrel, materials.ashlarWall);
  }

  // 5. Moulded recessed multi-order Gothic stone archivolts & impost capitals
  for (const side of [-1, 1]) {
    const jambX = side * (hw + 0.16);
    addBev(`gate_jamb_in_${side}`, 0.44, g.springY - 0.2, 0.92, 0.08, jambX, (g.springY - 0.2) * 0.5 + 0.2, frontZ - 0.16, materials.carvedTrim, 0, 0, 3.0);
    addBev(`gate_jamb_out_${side}`, 0.54, g.springY - 0.2, 0.52, 0.09, side * (hw + 0.48), (g.springY - 0.2) * 0.5 + 0.2, frontZ + 0.06, materials.carvedTrim, 0, 0, 3.0);
    addBev(`gate_impost_${side}`, 1.18, 0.34, 1.16, 0.07, side * (hw + 0.36), g.springY, frontZ - 0.08, materials.carvedTrim, 0, 0, 2.8);

    // Delicate iron wall lantern with mounting backplate & cap flanking the gatehouse doorway
    const lx = side * 3.85;
    const plateBack = MeshBuilder.CreateBox(`gate_lant_bp_${side}`, { width: 0.16, height: 0.32, depth: 0.05 }, scene);
    plateBack.position.set(lx, 3.25, frontZ + 0.02);
    register(plateBack, materials.forgedIron);
    const arm = MeshBuilder.CreateBox(`gate_lant_arm_${side}`, { width: 0.06, height: 0.06, depth: 0.36 }, scene);
    arm.position.set(lx, 3.25, frontZ + 0.18);
    register(arm, materials.forgedIron);
    const cage = MeshBuilder.CreateCylinder(`gate_lant_cage_${side}`, { diameterTop: 0.24, diameterBottom: 0.14, height: 0.36, tessellation: 6 }, scene);
    cage.position.set(lx, 3.02, frontZ + 0.34);
    register(cage, materials.forgedIron);
    const cap = MeshBuilder.CreateCylinder(`gate_lant_cap_${side}`, { diameterTop: 0.04, diameterBottom: 0.3, height: 0.14, tessellation: 6 }, scene);
    cap.position.set(lx, 3.24, frontZ + 0.34);
    register(cap, materials.forgedIron);
  }

  const archRings = [
    { offsetR: 0.1, bw: 0.42, bh: 0.48, depth: 0.96, z: frontZ - 0.18, count: 19 },
    { offsetR: 0.44, bw: 0.46, bh: 0.42, depth: 0.56, z: frontZ + 0.08, count: 21 },
  ];
  for (let rIdx = 0; rIdx < archRings.length; rIdx++) {
    const ring = archRings[rIdx];
    const rHalf = hw + ring.offsetR;
    const rApex = g.apexY + ring.offsetR * 1.02;
    for (let i = 0; i < ring.count; i++) {
      const t = 0.02 + (i / (ring.count - 1)) * 0.96;
      const x = -rHalf + t * rHalf * 2;
      const y = pointedArchY(x, rHalf, g.springY + 0.16, rApex);
      const y2 = pointedArchY(x + 0.05, rHalf, g.springY + 0.16, rApex);
      const angle = Math.atan2(y2 - y, 0.05);
      addBev(`gate_voussoir_${rIdx}_${i}`, ring.bw, ring.bh, ring.depth, 0.055, x, y, ring.z, materials.carvedTrim, 0, angle, 2.6, 0.018, 60 + i + rIdx * 23, (i * 0.19) % 1, (rIdx * 0.37 + i * 0.11) % 1);
    }
  }

  // Worn stone threshold sill step seated flush with the cobbled road
  addBev('gate_threshold', hw * 2 + 0.6, 0.16, bd + 0.25, 0.05, 0, 0.04, centerZ + 0.1, materials.carvedTrim, 0, 0, 3.6);

  // 6. Raised iron-grid portcullis filling upper pointed archway
  const pZ = frontZ - 0.72;
  const pBot = 4.1;
  for (let px = -2.25; px <= 2.26; px += 0.45) {
    const bar = MeshBuilder.CreateBox(`port_v_${px}`, { width: 0.075, height: 3.1, depth: 0.085 }, scene);
    bar.position.set(px, pBot + 1.55, pZ);
    register(bar, materials.forgedIron);
    const spike = MeshBuilder.CreateCylinder(`port_sp_${px}`, { diameterTop: 0.09, diameterBottom: 0, height: 0.28, tessellation: 4 }, scene);
    spike.position.set(px, pBot - 0.14, pZ);
    register(spike, materials.forgedIron);
  }
  for (const py of [pBot + 0.1, pBot + 0.68, pBot + 1.26, pBot + 1.84, pBot + 2.4]) {
    const rail = MeshBuilder.CreateBox(`port_h_${py}`, { width: g.openingWidth - 0.1, height: 0.08, depth: 0.095 }, scene);
    rail.position.set(0, py, pZ);
    register(rail, materials.forgedIron);
  }

  // 7. Heavy aged oak double doors with wrought-iron straps, hinges & ring knockers
  const doorZ = frontZ - 1.32;
  const doorThick = 0.26;
  for (const side of [-1, 1] as const) {
    const leaf = createDoorLeafMesh(scene, `gate_door_${side}`, side, hw, g.springY, g.apexY, doorThick);
    leaf.position.z = doorZ;
    register(leaf, materials.oakDoor);

    const edgeBar = MeshBuilder.CreateBox(`door_edge_${side}`, { width: 0.09, height: g.apexY - 0.25, depth: doorThick + 0.05 }, scene);
    edgeBar.position.set(side * 0.08, (g.apexY - 0.25) * 0.5 + 0.08, doorZ);
    register(edgeBar, materials.forgedIron);

    for (const sy of [0.85, 2.15, 3.45, 4.7]) {
      const maxX = sy < g.springY ? hw : hw * Math.sqrt(Math.max(0.05, 1 - ((sy - g.springY) / (g.apexY - g.springY)) ** (1 / 0.58)));
      const bandW = Math.max(0.8, maxX - 0.18);
      const bandCx = side * (0.12 + bandW * 0.5);
      const strap = MeshBuilder.CreateBox(`door_strap_${side}_${sy}`, { width: bandW, height: 0.14, depth: doorThick + 0.06 }, scene);
      strap.position.set(bandCx, sy, doorZ);
      register(strap, materials.forgedIron);

      const studs = Math.max(3, Math.floor(bandW / 0.45));
      for (let st = 0; st < studs; st++) {
        const sx = side * (0.36 + (st / Math.max(1, studs - 1)) * (bandW - 0.42));
        const rivet = MeshBuilder.CreateBox(`door_rivet_${side}_${sy}_${st}`, { width: 0.065, height: 0.065, depth: 0.05 }, scene);
        rivet.position.set(sx, sy, doorZ + doorThick * 0.5 + 0.032);
        rivet.rotation.z = Math.PI * 0.25;
        register(rivet, materials.forgedIron);
      }
    }

    const plate = MeshBuilder.CreateCylinder(`door_plate_${side}`, { diameter: 0.34, height: 0.05, tessellation: 8 }, scene);
    plate.rotation.x = Math.PI / 2;
    plate.position.set(side * 0.48, 1.68, doorZ + doorThick * 0.5 + 0.025);
    register(plate, materials.forgedIron);

    const ring = MeshBuilder.CreateTorus(`door_ring_${side}`, { diameter: 0.3, thickness: 0.038, tessellation: 12 }, scene);
    ring.rotation.x = Math.PI / 2;
    ring.position.set(side * 0.48, 1.54, doorZ + doorThick * 0.5 + 0.08);
    register(ring, materials.forgedIron);
  }

  // Merge all gate meshes by material preserving world positions via setParent(root) + bake weathering AO
  for (const [key, bucket] of buckets.entries()) {
    if (bucket.meshes.length === 0) continue;
    const merged = Mesh.MergeMeshes(bucket.meshes, true, true, undefined, false, false);
    if (merged) {
      merged.name = `south_gate_merged_${key}`;
      merged.material = bucket.mat;
      merged.setParent(root);
      merged.receiveShadows = true;
      if (
        bucket.mat === materials.ashlarWall ||
        bucket.mat === materials.ashlarLowerWall ||
        bucket.mat === materials.carvedTrim
      ) {
        applyStoneWeatheringVertexColors(merged, ARENA_DIM.halfInterior, true);
      } else if (bucket.mat === materials.oakDoor) {
        applyWoodWeatheringVertexColors(merged, 6.8);
      }
      merged.freezeWorldMatrix();
      shadowReceivers.push(merged);
      if (bucket.mat !== materials.darkRecessStone) {
        shadowCasters.push(merged);
      }
    }
  }

  return { root, shadowCasters, shadowReceivers };
}
