import {
  Mesh,
  MeshBuilder,
  TransformNode,
  Vector3,
  VertexBuffer,
  type Scene,
} from '@babylonjs/core';
import { ARENA_DIM } from '../arena/dimensions';
import { createRng } from '../materials/noise';
import {
  alignWoodGrainUVs,
  applyStoneWeatheringVertexColors,
  applyWoodWeatheringVertexColors,
  createBeveledBoxMesh,
  offsetMeshUVs,
} from './beveledGeometry';
import type { MaterialLibrary } from '../materials/MaterialLibrary';

export interface StoneWallsResult {
  root: TransformNode;
  shadowCasters: Mesh[];
  shadowReceivers: Mesh[];
  instanceCount: number;
}

/**
 * Helper to create a small arched dark oak doorway recessed inside a chamfered stone surround.
 */
function addArchedDoorway(
  scene: Scene,
  addBox: (
    name: string,
    w: number,
    h: number,
    d: number,
    bevel: number,
    parent: TransformNode,
    lx: number,
    ly: number,
    lz: number,
    mat: Mesh['material'],
    rx?: number,
    ry?: number,
    rz?: number,
    tileMeters?: number,
  ) => Mesh,
  register: (mesh: Mesh, mat: Mesh['material'], parent?: TransformNode) => Mesh,
  parent: TransformNode,
  materials: MaterialLibrary,
  prefix: string,
  cx: number,
  baseY: number,
  faceZ: number,
  normalSign: 1 | -1,
  doorW = 1.6,
  doorH = 2.65,
) {
  const springY = baseY + doorH * 0.68;
  const r = doorW * 0.5;
  const zOut = faceZ + normalSign * 0.08;
  const zDoor = faceZ + normalSign * 0.02;

  // Chamfered stone jambs & stone threshold step
  addBox(`${prefix}_sill`, doorW + 0.62, 0.24, 0.44, 0.05, parent, cx, baseY + 0.1, zOut + normalSign * 0.06, materials.carvedTrim, 0, 0, 0, 2.8);
  for (const side of [-1, 1]) {
    addBox(`${prefix}_jamb_${side}`, 0.34, springY - baseY, 0.3, 0.05, parent, cx + side * (r + 0.16), (baseY + springY) * 0.5, zOut, materials.carvedTrim, 0, 0, 0, 2.6);
  }
  // Curved arched voussoir stones framing the doorway top
  for (let i = 0; i < 7; i++) {
    const a = (i / 6) * Math.PI;
    const vx = cx + Math.cos(a) * (r + 0.16);
    const vy = springY + Math.sin(a) * (r * 0.92);
    addBox(`${prefix}_v_${i}`, 0.34, 0.3, 0.32, 0.045, parent, vx, vy, zOut, materials.carvedTrim, 0, 0, a - Math.PI * 0.5, 2.2);
  }
  // Dark recessed oak door panel with deterministic per-door UV offset
  const dOffU = ((cx * 0.17 + baseY * 0.11 + prefix.length * 0.23) % 1 + 1) % 1;
  const dOffV = ((prefix.charCodeAt(0) * 0.13 + prefix.charCodeAt(prefix.length - 1) * 0.19) % 1 + 1) % 1;
  const doorRect = addBox(`${prefix}_door_rect`, doorW - 0.04, springY - baseY, 0.12, 0.015, parent, cx, (baseY + springY) * 0.5, zDoor, materials.oakDoor, 0, 0, 0, 1.8);
  offsetMeshUVs(doorRect, dOffU, dOffV);
  const archTop = MeshBuilder.CreateCylinder(`${prefix}_door_arch`, { diameter: doorW - 0.04, height: 0.12, tessellation: 14 }, scene);
  archTop.rotation.x = Math.PI * 0.5;
  archTop.scaling.set(1, 1, 0.9);
  archTop.position.set(cx, springY, zDoor);
  // Project planar (x, z_local -> y_world) UVs aligned seamlessly with the vertical door planks below
  {
    const aPos = archTop.getVerticesData(VertexBuffer.PositionKind);
    if (aPos) {
      const aUv = new Float32Array((aPos.length / 3) * 2);
      const rectTopV = (springY - baseY) / 1.8 + dOffV;
      for (let i = 0; i < aPos.length / 3; i++) {
        const px = aPos[i * 3];
        const pz = aPos[i * 3 + 2] * 0.9; // matches archTop.scaling.z
        aUv[i * 2] = (px + (doorW - 0.04) * 0.5) / 1.8 + dOffU;
        aUv[i * 2 + 1] = pz / 1.8 + rectTopV;
      }
      archTop.setVerticesData(VertexBuffer.UVKind, aUv, false);
    }
  }
  register(archTop, materials.oakDoor, parent);

  // Subtle horizontal wrought-iron door strap & handle ring
  const strap1 = MeshBuilder.CreateBox(`${prefix}_st1`, { width: doorW - 0.16, height: 0.075, depth: 0.15 }, scene);
  strap1.position.set(cx, baseY + 0.72, zDoor + normalSign * 0.015);
  register(strap1, materials.forgedIron, parent);
  const strap2 = MeshBuilder.CreateBox(`${prefix}_st2`, { width: doorW - 0.16, height: 0.075, depth: 0.15 }, scene);
  strap2.position.set(cx, baseY + 1.55, zDoor + normalSign * 0.015);
  register(strap2, materials.forgedIron, parent);
}

/**
 * Helper to create a small recessed arched barred stone window on lower curtain wall bays.
 */
function addSmallArchedWindow(
  scene: Scene,
  addBox: (
    name: string,
    w: number,
    h: number,
    d: number,
    bevel: number,
    parent: TransformNode,
    lx: number,
    ly: number,
    lz: number,
    mat: Mesh['material'],
    rx?: number,
    ry?: number,
    rz?: number,
    tileMeters?: number,
  ) => Mesh,
  register: (mesh: Mesh, mat: Mesh['material'], parent?: TransformNode) => Mesh,
  parent: TransformNode,
  materials: MaterialLibrary,
  prefix: string,
  cx: number,
  baseY: number,
  faceZ: number,
) {
  const w = 0.88;
  const h = 1.45;
  const springY = baseY + h * 0.65;
  addBox(`${prefix}_sill`, w + 0.36, 0.2, 0.28, 0.04, parent, cx, baseY, faceZ + 0.08, materials.carvedTrim, 0, 0, 0, 2.2);
  for (const side of [-1, 1]) {
    addBox(`${prefix}_j_${side}`, 0.22, springY - baseY, 0.22, 0.04, parent, cx + side * (w * 0.5 + 0.1), (baseY + springY) * 0.5, faceZ + 0.06, materials.carvedTrim, 0, 0, 0, 2.2);
  }
  for (let i = 0; i < 5; i++) {
    const a = (i / 4) * Math.PI;
    addBox(`${prefix}_v_${i}`, 0.24, 0.22, 0.24, 0.035, parent, cx + Math.cos(a) * (w * 0.5 + 0.08), springY + Math.sin(a) * (w * 0.52), faceZ + 0.06, materials.carvedTrim, 0, 0, a - Math.PI * 0.5, 2.0);
  }
  addBox(`${prefix}_void`, w - 0.04, h * 0.85, 0.08, 0.01, parent, cx, baseY + h * 0.48, faceZ + 0.02, materials.darkRecessStone, 0, 0, 0, 2.0);
  // Crisp thin iron window grille bars
  for (const bx of [-0.18, 0.18]) {
    const bar = MeshBuilder.CreateBox(`${prefix}_bv_${bx}`, { width: 0.035, height: h * 0.82, depth: 0.1 }, scene);
    bar.position.set(cx + bx, baseY + h * 0.46, faceZ + 0.06);
    register(bar, materials.forgedIron, parent);
  }
  for (const by of [baseY + 0.45, baseY + 0.92]) {
    const bar = MeshBuilder.CreateBox(`${prefix}_bh_${by}`, { width: w - 0.06, height: 0.035, depth: 0.1 }, scene);
    bar.position.set(cx, by, faceZ + 0.06);
    register(bar, materials.forgedIron, parent);
  }
}

/**
 * Builds the completely enclosed 40m × 40m medieval castle inner courtyard matching the visual reference:
 * - Four continuous, connected warm limestone curtain walls (zero missing sides, zero gaps!)
 * - Four massive flat-topped crenellated square corner bastion towers (NO dark pyramid roofs!)
 * - Continuous cantilevered timber defensive wall-walk (allure) with angled knee brackets & double rails
 * - Stepped battered stone buttresses with two sloped drip offsets
 * - Merlons with narrow central arrow-slit loopholes topping precisely at y = 15.0m
 * - Ground-level & walkway-level arched oak tower doors + small barred lower windows
 */
export function buildStoneWalls(scene: Scene, materials: MaterialLibrary): StoneWallsResult {
  const root = new TransformNode('stone_walls_root', scene);
  const shadowCasters: Mesh[] = [];
  const shadowReceivers: Mesh[] = [];
  const rng = createRng(2027);

  const half = ARENA_DIM.halfInterior; // 20m
  const t = ARENA_DIM.wallThickness;   // 2.5m
  const coreH = ARENA_DIM.parapetBaseY; // 13.55m
  const totalLen = ARENA_DIM.interiorSize + t * 2 + 2.0; // generous overlap inside corner keeps = zero gaps!

  const mergeBuckets = new Map<string, { mat: Mesh['material']; meshes: Mesh[] }>();
  const register = (mesh: Mesh, mat: Mesh['material'], parent?: TransformNode) => {
    mesh.material = mat;
    if (parent) {
      mesh.parent = parent;
    }
    mesh.computeWorldMatrix(true);
    const key = mat ? mat.name : 'default';
    let b = mergeBuckets.get(key);
    if (!b) {
      b = { mat, meshes: [] };
      mergeBuckets.set(key, b);
    }
    b.meshes.push(mesh);
    return mesh;
  };

  const addBox = (
    name: string,
    w: number,
    h: number,
    d: number,
    bevel: number,
    parent: TransformNode,
    lx: number,
    ly: number,
    lz: number,
    mat: Mesh['material'],
    rx = 0,
    ry = 0,
    rz = 0,
    tileMeters = 6.4,
    wear = 0.0,
    wearSeed = 1,
    uvOffU = 0.0,
    uvOffV = 0.0,
  ) => {
    const m = createBeveledBoxMesh(scene, name, w, h, d, bevel, tileMeters, wear, wearSeed, uvOffU, uvOffV);
    m.position.set(lx, ly, lz);
    m.rotation.set(rx, ry, rz);
    return register(m, mat, parent);
  };

  const walls: { name: string; pos: Vector3; rotY: number; isSouth: boolean }[] = [
    { name: 'north_wall', pos: new Vector3(0, 0, half), rotY: Math.PI, isSouth: false },
    { name: 'south_wall', pos: new Vector3(0, 0, -half), rotY: 0, isSouth: true },
    { name: 'east_wall', pos: new Vector3(half, 0, 0), rotY: -Math.PI / 2, isSouth: false },
    { name: 'west_wall', pos: new Vector3(-half, 0, 0), rotY: Math.PI / 2, isSouth: false },
  ];

  // 4 Curtain Walls
  for (const w of walls) {
    const wp = new TransformNode(w.name, scene);
    wp.position.copyFrom(w.pos);
    wp.rotation.y = w.rotY;
    wp.parent = root;
    wp.computeWorldMatrix(true);

    const wallOff = w.name === 'north_wall' ? 0.0 : w.name === 'south_wall' ? 0.31 : w.name === 'east_wall' ? 0.57 : 0.79;

    // 1. Solid continuous masonry wall body (inner face strictly at local z = 0)
    if (!w.isSouth) {
      addBox(`${w.name}_body`, totalLen, coreH, t, 0.06, wp, 0, coreH * 0.5, -t * 0.5, materials.ashlarWall, 0, 0, 0, 6.4, 0, 1, wallOff, 0);
    } else {
      const gHalf = ARENA_DIM.gate.openingHalfWidth; // 2.7m
      const sideW = (totalLen - gHalf * 2) * 0.5;
      addBox('south_wall_west_wing', sideW, coreH, t, 0.06, wp, -(gHalf + sideW * 0.5), coreH * 0.5, -t * 0.5, materials.ashlarWall, 0, 0, 0, 6.4, 0, 1, 0.14, 0);
      addBox('south_wall_east_wing', sideW, coreH, t, 0.06, wp, gHalf + sideW * 0.5, coreH * 0.5, -t * 0.5, materials.ashlarWall, 0, 0, 0, 6.4, 0, 1, 0.62, 0);
      const topH = coreH - 6.65;
      addBox('south_wall_over_gate', gHalf * 2 + 0.4, topH, t, 0.05, wp, 0, 6.65 + topH * 0.5, -t * 0.5, materials.ashlarWall, 0, 0, 0, 6.4, 0, 1, 0.41, 0);
    }

    // 2. Low battered damp stone plinth base (split cleanly around gatehouse & side postern doorways!)
    const plinthSpans = w.isSouth
      ? [
          { cx: -11.4, w: 12.6, off: 0.12 },
          { cx: 11.4, w: 12.6, off: 0.61 },
        ]
      : [
          { cx: -9.75, w: 16.7, off: (wallOff + 0.19) % 1 },
          { cx: 9.75, w: 16.7, off: (wallOff + 0.53) % 1 },
        ];

    for (const ps of plinthSpans) {
      addBox(`${w.name}_plinth`, ps.w, ARENA_DIM.plinthHeight, ARENA_DIM.plinthDepth, 0.065, wp, ps.cx, ARENA_DIM.plinthHeight * 0.5, ARENA_DIM.plinthDepth * 0.5, materials.ashlarLowerWall, 0, 0, 0, 3.6, 0, 1, ps.off, 0.04);
      addBox(`${w.name}_plinth_cap`, ps.w + 0.04, 0.22, ARENA_DIM.plinthDepth + 0.08, 0.06, wp, ps.cx, ARENA_DIM.plinthHeight + 0.08, (ARENA_DIM.plinthDepth + 0.08) * 0.5, materials.carvedTrim, 0.14, 0, 0, 3.0, 0, 1, ps.off, 0.22);
    }

    // 3. Stepped battered stone buttresses stopping cleanly below the timber wall-walk!
    const buttressXs = w.isSouth ? [-11.5, 11.5] : [-11.2, -3.7, 3.7, 11.2];
    for (let bi = 0; bi < buttressXs.length; bi++) {
      const bx = buttressXs[bi];
      const bw = ARENA_DIM.buttressWidth;
      const bOffU = ((bi * 0.37) + wallOff + 0.13) % 1;
      const bOffV = ((bi * 0.21) + wallOff * 0.5) % 0.5;
      // Tier 1 (base -> 4.3m, thickest) with subtle chipped edge wear
      addBox(`${w.name}_bt1_${bx}`, bw + 0.18, 4.3, 1.04, 0.09, wp, bx, 2.15, 0.52, materials.ashlarWall, 0, 0, 0, 6.0, 0.018, 11 + Math.round(bx), bOffU, bOffV);
      addBox(`${w.name}_bc1_${bx}`, bw + 0.22, 0.28, 1.08, 0.06, wp, bx, 4.38, 0.5, materials.carvedTrim, 0.28, 0, 0, 2.8, 0.015, 21 + Math.round(bx), bOffU, 0.17);
      // Tier 2 (4.3m -> 8.2m, stepped inward)
      addBox(`${w.name}_bt2_${bx}`, bw + 0.04, 3.9, 0.72, 0.08, wp, bx, 6.25, 0.36, materials.ashlarWall, 0, 0, 0, 6.0, 0.016, 31 + Math.round(bx), (bOffU + 0.43) % 1, (bOffV + 0.18) % 0.5);
      addBox(`${w.name}_bc2_${bx}`, bw + 0.1, 0.26, 0.78, 0.055, wp, bx, 8.25, 0.34, materials.carvedTrim, 0.3, 0, 0, 2.8, 0.014, 41 + Math.round(bx), (bOffU + 0.29) % 1, 0.48);
      // Tier 3 (8.2m -> 10.65m, tapered right beneath timber wall-walk brackets!)
      addBox(`${w.name}_bt3_${bx}`, bw - 0.1, 2.45, 0.44, 0.07, wp, bx, 9.45, 0.22, materials.ashlarWall, 0, 0, 0, 5.8, 0.015, 51 + Math.round(bx), (bOffU + 0.69) % 1, (bOffV + 0.31) % 0.5);
      addBox(`${w.name}_bc3_${bx}`, bw - 0.02, 0.24, 0.5, 0.05, wp, bx, 10.72, 0.2, materials.carvedTrim, 0.32, 0, 0, 2.8, 0.012, 61 + Math.round(bx), (bOffU + 0.51) % 1, 0.73);
    }

    // 4. Lower arched barred stone windows & subtle narrow wall slits matching reference bays
    if (!w.isSouth) {
      const winXs = w.name === 'west_wall' || w.name === 'east_wall' ? [-14.2, -7.5, 7.5, 14.2] : [-7.5, 7.5];
      for (const wx of winXs) {
        addSmallArchedWindow(scene, addBox, register, wp, materials, `${w.name}_win_${wx}`, wx, 2.55, 0.0);
      }
      // Courtyard arched postern doors terminating the North, East & West cobbled roads cleanly!
      if (w.name === 'north_wall' || w.name === 'west_wall' || w.name === 'east_wall') {
        addArchedDoorway(scene, addBox, register, wp, materials, `${w.name}_postern_door`, 0, 0, 0.0, 1, 1.75, 2.85);
      }
      // Upper narrow vertical arrow slits below walkway
      for (const sx of [-7.5, 0, 7.5]) {
        if (sx === 0) continue;
        addBox(`${w.name}_uslit_${sx}`, 0.24, 1.15, 0.14, 0.02, wp, sx, 7.1, 0.02, materials.darkRecessStone, 0, 0, 0, 1.8);
      }
    }

    // 5. Continuous cantilevered TIMBER defensive walkway (allure) with angled brackets & double guard rails!
    const walkY = ARENA_DIM.walkwayY; // 11.45m
    const walkDepth = 1.48;
    const walkSpans = w.isSouth
      ? [
          { cx: -11.4, len: 12.6 },
          { cx: 11.4, len: 12.6 },
        ]
      : [{ cx: 0, len: 35.6 }];

    for (let spi = 0; spi < walkSpans.length; spi++) {
      const sp = walkSpans[spi];
      const wBaseU = (wallOff + spi * 0.37) % 1;
      // Heavy plank deck (UV aligned along beam length X, distinct per wall)
      const deck = addBox(`${w.name}_wdeck_${sp.cx}`, sp.len, 0.18, walkDepth, 0.025, wp, sp.cx, walkY, walkDepth * 0.5, materials.oakTimber, 0, 0, 0, 3.6, 0, 1, wBaseU, 0.08);
      alignWoodGrainUVs(deck, 'x');
      // Front ledger rim beam (UV aligned along beam length X, interior plank offset avoids seam edge)
      const beam = addBox(`${w.name}_wbeam_${sp.cx}`, sp.len, 0.22, 0.2, 0.025, wp, sp.cx, walkY - 0.14, walkDepth - 0.12, materials.oakTimber, 0, 0, 0, 3.2, 0, 1, 0.34, (wBaseU + 0.19) % 1);
      alignWoodGrainUVs(beam, 'x');
      // Double horizontal timber safety guard rails running cleanly between towers
      const railYs = [walkY + 0.56, walkY + 1.08];
      for (let ryi = 0; ryi < railYs.length; ryi++) {
        const ry = railYs[ryi];
        const rail = addBox(`${w.name}_wrail_${sp.cx}_${ry}`, sp.len, 0.12, 0.11, 0.018, wp, sp.cx, ry, walkDepth - 0.09, materials.oakTimber, 0, 0, 0, 3.4, 0, 1, (0.58 + ryi * 0.23) % 1, (wBaseU + ryi * 0.41) % 1);
        alignWoodGrainUVs(rail, 'x');
      }
      // Angled timber knee struts, transverse cross-joists, iron bracket straps & vertical posts every 1.95m
      const halfSpan = sp.len * 0.5;
      let postIdx = 0;
      for (let lx = -halfSpan + 0.65; lx <= halfSpan - 0.65; lx += 1.95) {
        const px = sp.cx + lx;
        // Sample safely inside plank interiors (0.08..0.18 away from seam) with varied vertical grain offset
        const pOffU = (0.09 + ((postIdx * 0.25 + spi * 0.12) % 0.8));
        const pOffV = (postIdx * 0.31 + wallOff) % 1;
        // Vertical post (grain naturally runs along Y)
        addBox(`${w.name}_wpost_${px}`, 0.16, 1.24, 0.16, 0.02, wp, px, walkY + 0.58, walkDepth - 0.09, materials.oakTimber, 0, 0, 0, 2.0, 0, 1, pOffU, pOffV);
        // Transverse timber cross-joist projecting slightly past ledger rim (UV aligned along Z)
        const joist = addBox(`${w.name}_wjoist_${px}`, 0.14, 0.16, walkDepth + 0.14, 0.018, wp, px, walkY - 0.14, walkDepth * 0.5 + 0.04, materials.oakTimber, 0, 0, 0, 2.2, 0, 1, (pOffU + 0.33) % 1, (pOffV + 0.47) % 1);
        alignWoodGrainUVs(joist, 'z');
        // Forged iron strap tying post & ledger rim
        const strap = MeshBuilder.CreateBox(`${w.name}_wiron_${px}`, { width: 0.2, height: 0.26, depth: 0.05 }, scene);
        strap.position.set(px, walkY - 0.14, walkDepth + 0.01);
        register(strap, materials.forgedIron, wp);
        // Sturdy diagonal timber knee brace anchored flush beneath outer deck ledger into stone corbel
        addBox(`${w.name}_wbrace_${px}`, 0.22, 1.68, 0.24, 0.025, wp, px, walkY - 0.66, walkDepth * 0.44, materials.oakTimber, -0.78, 0, 0, 2.0, 0, 1, (pOffU + 0.55) % 1, (pOffV + 0.23) % 1);
        // Stone corbel pad anchoring bracket solidly into masonry
        addBox(`${w.name}_wcorb_${px}`, 0.3, 0.4, 0.32, 0.04, wp, px, walkY - 1.24, 0.14, materials.ashlarLowerWall, 0, 0, 0, 2.0, 0.014, 70 + Math.round(px));
        postIdx++;
      }
    }

    // 6. Subtle stone cornice band matching warm ashlar wall tone & crenellated battlements WITH arrow slits!
    addBox(`${w.name}_cornice`, totalLen, 0.42, t + 0.32, 0.08, wp, 0, ARENA_DIM.parapetBaseY - 0.14, -t * 0.5 + 0.04, materials.ashlarWall, 0, 0, 0, 6.0, 0, 1, (wallOff + 0.25) % 1, 0.12);

    const merlonH = ARENA_DIM.merlonTopY - ARENA_DIM.parapetBaseY; // 1.45m
    const parapetZ = -t + 0.42; // outer curtain battlement ring flush with top edge
    let mIdx = 0;
    for (let mx = -half + 2.8; mx <= half - 2.8; mx += 2.7) {
      // Skip right behind South Gatehouse block
      if (w.isSouth && Math.abs(mx) < 5.3) continue;
      const mW = 1.66 + (rng() - 0.5) * 0.05;
      const yJit = (rng() - 0.5) * 0.01;
      const mOffU = (mIdx * 0.29 + wallOff) % 1;
      const mOffV = (mIdx * 0.13) % 0.5;
      // Outer merlon with authentic recessed narrow arrow-slit loophole!
      addBox(`${w.name}_m_${mIdx}`, mW, merlonH - 0.18, 0.72, 0.07, wp, mx, ARENA_DIM.parapetBaseY + (merlonH - 0.18) * 0.5 + yJit, parapetZ, materials.ashlarWall, 0, 0, 0, 5.6, 0.012, 40 + mIdx, mOffU, mOffV);
      addBox(`${w.name}_mc_${mIdx}`, mW + 0.16, 0.2, 0.86, 0.06, wp, mx, ARENA_DIM.merlonTopY - 0.1 + yJit, parapetZ, materials.carvedTrim, 0, 0, 0, 2.8, 0.01, 80 + mIdx, mOffU, mOffV);
      // Recessed vertical arrow slit visible on the inner face of every merlon
      addBox(`${w.name}_ms_${mIdx}`, 0.16, 0.76, 0.14, 0.01, wp, mx, ARENA_DIM.parapetBaseY + 0.62, parapetZ + 0.34, materials.darkRecessStone, 0, 0, 0, 1.5);
      mIdx++;
    }
  }

  // 4 Massive Flat-Topped Crenellated Corner Bastion Towers (matching reference — ZERO pyramid roofs!)
  const tSize = ARENA_DIM.cornerTowerSize; // 6.8m
  const tH = ARENA_DIM.cornerTowerHeight;  // 18.0m
  const tParaTop = ARENA_DIM.cornerTowerParapetTopY; // 19.35m
  const cornerDefs = [
    { x: -half - 0.85, z: -half - 0.85, inX: 1, inZ: 1 },
    { x: half + 0.85, z: -half - 0.85, inX: -1, inZ: 1 },
    { x: -half - 0.85, z: half + 0.85, inX: 1, inZ: -1 },
    { x: half + 0.85, z: half + 0.85, inX: -1, inZ: -1 },
  ];

  for (let ci = 0; ci < cornerDefs.length; ci++) {
    const cd = cornerDefs[ci];
    const tp = new TransformNode(`corner_tower_${ci}`, scene);
    tp.position.set(cd.x, 0, cd.z);
    tp.parent = root;
    tp.computeWorldMatrix(true);

    const tOffU = (ci * 0.29 + 0.07) % 1;
    const tOffV = (ci * 0.17) % 0.5;

    // Main rounded-edge beveled warm limestone keep shaft with subtle hand-hewn corner wear
    addBox(`twr_body_${ci}`, tSize, tH, tSize, 0.22, tp, 0, tH * 0.5, 0, materials.ashlarWall, 0, 0, 0, 6.4, 0.024, 100 + ci, tOffU, tOffV);
    // Subtle alternating dressed stone corner quoining on inward-facing corner edge!
    for (let qi = 0; qi < 10; qi++) {
      const qy = 2.0 + qi * 1.58;
      const longX = qi % 2 === 0;
      const qw = longX ? 0.72 : 0.46;
      const qd = longX ? 0.46 : 0.72;
      addBox(`twr_quoin_${ci}_${qi}`, qw, 0.74, qd, 0.06, tp, cd.inX * (tSize * 0.5 - 0.16), qy, cd.inZ * (tSize * 0.5 - 0.16), materials.carvedTrim, 0, 0, 0, 2.6, 0.018, 200 + qi + ci * 13, (qi * 0.31 + tOffU) % 1, (qi * 0.19) % 1);
    }
    // Darker battered base plinth
    addBox(`twr_plinth_${ci}`, tSize + 0.64, 1.45, tSize + 0.64, 0.16, tp, 0, 0.725, 0, materials.ashlarLowerWall, 0, 0, 0, 3.6, 0.02, 120 + ci, tOffU, 0.08);
    // Solid flat stone roof deck inside parapet
    addBox(`twr_deck_${ci}`, tSize + 0.3, 0.35, tSize + 0.3, 0.06, tp, 0, tH - 0.12, 0, materials.carvedTrim, 0, 0, 0, 3.2);

    // Projecting corbelled machicolation parapet crown ring
    const crownSize = tSize + 0.92;
    addBox(`twr_crown_${ci}`, crownSize, 0.56, crownSize, 0.1, tp, 0, tH + 0.12, 0, materials.carvedTrim, 0, 0, 0, 3.2, 0, 1, tOffU, 0.25);

    // Stone corbel brackets around all 4 upper faces of the tower crown
    for (let s = -2.75; s <= 2.76; s += 1.1) {
      addBox(`twr_cb_n_${ci}_${s}`, 0.28, 0.52, 0.42, 0.05, tp, s, tH - 0.32, crownSize * 0.5 - 0.18, materials.carvedTrim, 0.15, 0, 0, 2.4);
      addBox(`twr_cb_s_${ci}_${s}`, 0.28, 0.52, 0.42, 0.05, tp, s, tH - 0.32, -(crownSize * 0.5 - 0.18), materials.carvedTrim, -0.15, 0, 0, 2.4);
      addBox(`twr_cb_e_${ci}_${s}`, 0.42, 0.52, 0.28, 0.05, tp, crownSize * 0.5 - 0.18, tH - 0.32, s, materials.carvedTrim, 0, 0, -0.15, 2.4);
      addBox(`twr_cb_w_${ci}_${s}`, 0.42, 0.52, 0.28, 0.05, tp, -(crownSize * 0.5 - 0.18), tH - 0.32, s, materials.carvedTrim, 0, 0, 0.15, 2.4);
    }

    // Flat-topped square tower parapet wall + crenellated merlons around all 4 sides!
    const mH = tParaTop - (tH + 0.32); // 1.03m
    const edgeOff = crownSize * 0.5 - 0.34;
    const mPositions = [-3.05, -1.02, 1.02, 3.05];
    // Solid low breastwork rail connecting merlons
    addBox(`twr_bw_n_${ci}`, crownSize, 0.42, 0.64, 0.06, tp, 0, tH + 0.56, edgeOff, materials.ashlarWall, 0, 0, 0, 5.8, 0, 1, tOffU, 0.14);
    addBox(`twr_bw_s_${ci}`, crownSize, 0.42, 0.64, 0.06, tp, 0, tH + 0.56, -edgeOff, materials.ashlarWall, 0, 0, 0, 5.8, 0, 1, (tOffU + 0.31) % 1, 0.14);
    addBox(`twr_bw_e_${ci}`, 0.64, 0.42, crownSize, 0.06, tp, edgeOff, tH + 0.56, 0, materials.ashlarWall, 0, 0, 0, 5.8, 0, 1, (tOffU + 0.57) % 1, 0.14);
    addBox(`twr_bw_w_${ci}`, 0.64, 0.42, crownSize, 0.06, tp, -edgeOff, tH + 0.56, 0, materials.ashlarWall, 0, 0, 0, 5.8, 0, 1, (tOffU + 0.79) % 1, 0.14);

    for (let mpi = 0; mpi < mPositions.length; mpi++) {
      const mp = mPositions[mpi];
      for (const side of [-1, 1]) {
        const moU = (tOffU + mpi * 0.23 + (side > 0 ? 0.11 : 0.47)) % 1;
        // Z faces
        addBox(`twr_mz_${ci}_${mp}_${side}`, 1.24, mH, 0.66, 0.06, tp, mp, tH + 0.32 + mH * 0.5, side * edgeOff, materials.ashlarWall, 0, 0, 0, 5.6, 0, 1, moU, 0.08);
        addBox(`twr_mcz_${ci}_${mp}_${side}`, 1.38, 0.18, 0.78, 0.05, tp, mp, tParaTop - 0.09, side * edgeOff, materials.carvedTrim, 0, 0, 0, 2.8, 0, 1, moU, 0.3);
        // X faces
        if (Math.abs(mp) < 2.5) {
          addBox(`twr_mx_${ci}_${mp}_${side}`, 0.66, mH, 1.24, 0.06, tp, side * edgeOff, tH + 0.32 + mH * 0.5, mp, materials.ashlarWall, 0, 0, 0, 5.6, 0, 1, (moU + 0.35) % 1, 0.19);
          addBox(`twr_mcx_${ci}_${mp}_${side}`, 0.78, 0.18, 1.38, 0.05, tp, side * edgeOff, tParaTop - 0.09, mp, materials.carvedTrim, 0, 0, 0, 2.8, 0, 1, (moU + 0.35) % 1, 0.5);
        }
      }
    }

    // Inward-facing arched timber doors (ground courtyard level AND upper timber walkway level!)
    const faceZ = cd.inZ * (tSize * 0.5);
    const doorRot = cd.inZ === 1 ? 0 : Math.PI;
    const zLocalDoor = new TransformNode(`twr_zdoor_${ci}`, scene);
    zLocalDoor.position.set(0, 0, faceZ);
    zLocalDoor.rotation.y = doorRot;
    zLocalDoor.parent = tp;
    zLocalDoor.computeWorldMatrix(true);

    // Ground courtyard door & upper walkway door with tiny 3-step landing!
    addArchedDoorway(scene, addBox, register, zLocalDoor, materials, `twr_gdoor_${ci}`, 0, 0.0, 0.0, 1, 1.48, 2.45);
    addArchedDoorway(scene, addBox, register, zLocalDoor, materials, `twr_wdoor_${ci}`, 0, ARENA_DIM.walkwayY + 0.42, 0.0, 1, 1.34, 2.25);

    // Narrow mid-tier arrow slit facing inward on both X & Z sides
    addBox(`twr_slit_z_${ci}`, 0.24, 1.35, 0.18, 0.02, tp, 0, 14.8, faceZ + cd.inZ * 0.02, materials.darkRecessStone, 0, 0, 0, 1.8);
    addBox(`twr_slit_mid_z_${ci}`, 0.24, 1.25, 0.18, 0.02, tp, 0, 7.6, faceZ + cd.inZ * 0.02, materials.darkRecessStone, 0, 0, 0, 1.8);
    addBox(`twr_slit_x_${ci}`, 0.18, 1.35, 0.24, 0.02, tp, cd.inX * (tSize * 0.5 + 0.02), 14.8, 0, materials.darkRecessStone, 0, 0, 0, 1.8);
    addBox(`twr_slit_mid_x_${ci}`, 0.18, 1.25, 0.24, 0.02, tp, cd.inX * (tSize * 0.5 + 0.02), 7.6, 0, materials.darkRecessStone, 0, 0, 0, 1.8);
  }

  // Merge all static wall/tower/walkway meshes by material for low draw calls + bake weathering AO
  for (const [key, bucket] of mergeBuckets.entries()) {
    if (bucket.meshes.length === 0) continue;
    const merged = Mesh.MergeMeshes(bucket.meshes, true, true, undefined, false, false);
    if (merged) {
      merged.name = `castle_walls_merged_${key}`;
      merged.material = bucket.mat;
      merged.parent = root;
      merged.receiveShadows = true;
      if (
        bucket.mat === materials.ashlarWall ||
        bucket.mat === materials.ashlarLowerWall ||
        bucket.mat === materials.carvedTrim
      ) {
        applyStoneWeatheringVertexColors(merged, half, true);
      } else if (bucket.mat === materials.oakTimber || bucket.mat === materials.oakDoor) {
        applyWoodWeatheringVertexColors(merged, ARENA_DIM.walkwayY);
      }
      merged.freezeWorldMatrix();
      shadowReceivers.push(merged);
      if (bucket.mat !== materials.darkRecessStone) {
        shadowCasters.push(merged);
      }
    }
  }

  return { root, shadowCasters, shadowReceivers, instanceCount: 0 };
}
