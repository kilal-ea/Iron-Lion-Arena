import { Mesh, VertexBuffer, VertexData, type Scene } from '@babylonjs/core';
import { clamp, fbm2D, smoothRange } from '../materials/noise';

/**
 * Generates a chamfered / rounded-edge rectangular stone block (no razor-sharp 90° box edges!)
 * using a multi-ring beveled superellipsoid/chamfered prism with real-world meter UVs and
 * optional subtle weathered vertex displacement for hand-hewn medieval masonry realism.
 */
export function createBeveledBoxMesh(
  scene: Scene,
  name: string,
  width: number,
  height: number,
  depth: number,
  bevel = 0.08,
  uvTileMeters = 4.2,
  wearAmount = 0.0,
  wearSeed = 1,
  uvOffU = 0.0,
  uvOffV = 0.0,
): Mesh {
  const hw = width * 0.5;
  const hh = height * 0.5;
  const hd = depth * 0.5;
  const b = Math.min(bevel, hw * 0.35, hh * 0.35, hd * 0.35);

  // Build 3-segment smooth rounded chamfer cube via projected box subdivision
  // Using 4x4x4 segments pushed inward smoothly onto a rounded-box SDF surface gives crisp
  // rounded stone corners and optional subtle chipped wear with proper box-projected UVs!
  const seg = Math.max(3, Math.min(5, Math.round(wearAmount > 0 ? 4 : bevel >= 0.06 ? 4 : 3)));
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  const innerW = Math.max(0.001, hw - b);
  const innerH = Math.max(0.001, hh - b);
  const innerD = Math.max(0.001, hd - b);

  // Parameterize each of the 6 faces on a unit cube, round corners onto rounded-box surface
  const faces: {
    right: [number, number, number];
    up: [number, number, number];
    normal: [number, number, number];
    uLen: number;
    vLen: number;
  }[] = [
    { right: [1, 0, 0], up: [0, 1, 0], normal: [0, 0, 1], uLen: width, vLen: height },   // +Z
    { right: [-1, 0, 0], up: [0, 1, 0], normal: [0, 0, -1], uLen: width, vLen: height }, // -Z
    { right: [0, 0, -1], up: [0, 1, 0], normal: [1, 0, 0], uLen: depth, vLen: height },  // +X
    { right: [0, 0, 1], up: [0, 1, 0], normal: [-1, 0, 0], uLen: depth, vLen: height },  // -X
    { right: [1, 0, 0], up: [0, 0, -1], normal: [0, 1, 0], uLen: width, vLen: depth },   // +Y
    { right: [1, 0, 0], up: [0, 0, 1], normal: [0, -1, 0], uLen: width, vLen: depth },   // -Y
  ];

  // Use non-uniform grid lines concentrating extra resolution near edges so faces stay flat & crisp
  // while corners/edges receive genuine rounded chamfers!
  const makeAxis = (halfExtent: number, bevelDist: number): number[] => {
    const r = Math.min(0.45, Math.max(0.04, bevelDist / halfExtent));
    if (halfExtent > 4.0) {
      const innerSpan = 1 - r;
      const steps = Math.max(3, Math.min(10, Math.round(halfExtent / 2.4)));
      const pts: number[] = [-1];
      for (let i = 0; i <= steps; i++) {
        pts.push(-innerSpan + (2 * innerSpan * i) / steps);
      }
      pts.push(1);
      return pts;
    }
    if (seg === 3) {
      return [-1, -(1 - r), 1 - r, 1];
    }
    if (seg === 4) {
      return [-1, -(1 - r), 0, 1 - r, 1];
    }
    return [-1, -(1 - r * 0.6), -(1 - r * 1.45), 1 - r * 1.45, 1 - r * 0.6, 1];
  };

  const gridX = makeAxis(hw, b);
  const gridY = makeAxis(hh, b);
  const gridZ = makeAxis(hd, b);

  const projectRounded = (lx: number, ly: number, lz: number): [number, number, number] => {
    const px = lx * hw;
    const py = ly * hh;
    const pz = lz * hd;

    // Clamp to inner box core, then push outward along corner normal by bevel radius b
    const cx = Math.max(-innerW, Math.min(innerW, px));
    const cy = Math.max(-innerH, Math.min(innerH, py));
    const cz = Math.max(-innerD, Math.min(innerD, pz));

    let dx = px - cx;
    let dy = py - cy;
    let dz = pz - cz;
    const len = Math.hypot(dx, dy, dz);
    if (len > 1e-6) {
      dx = (dx / len) * b;
      dy = (dy / len) * b;
      dz = (dz / len) * b;
    }

    let x = cx + dx;
    let y = cy + dy;
    let z = cz + dz;

    if (wearAmount > 0 && len > 1e-6) {
      // Subtle organic chipping focused near weathered stone edges/corners
      const n = fbm2D(x * 1.4 + z * 0.9 + wearSeed * 3.1, y * 1.3 - x * 0.6 + wearSeed * 1.7, 2, wearSeed);
      const chip = (n - 0.5) * wearAmount * 2.0;
      x -= (dx / len) * chip;
      y -= (dy / len) * chip;
      z -= (dz / len) * chip;
    }
    return [x, y, z];
  };

  let vertOffset = 0;
  for (let fi = 0; fi < faces.length; fi++) {
    const f = faces[fi];
    const uGrid = Math.abs(f.right[0]) > 0.5 ? gridX : Math.abs(f.right[2]) > 0.5 ? gridZ : gridY;
    const vGrid = Math.abs(f.up[1]) > 0.5 ? gridY : Math.abs(f.up[2]) > 0.5 ? gridZ : gridX;
    const cols = uGrid.length;
    const rows = vGrid.length;

    for (let iv = 0; iv < rows; iv++) {
      const sv = vGrid[iv];
      for (let iu = 0; iu < cols; iu++) {
        const su = uGrid[iu];
        const lx = f.right[0] * su + f.up[0] * sv + f.normal[0];
        const ly = f.right[1] * su + f.up[1] * sv + f.normal[1];
        const lz = f.right[2] * su + f.up[2] * sv + f.normal[2];
        const [x, y, z] = projectRounded(lx, ly, lz);
        positions.push(x, y, z);
        uvs.push(
          ((su + 1) * 0.5 * f.uLen) / uvTileMeters + uvOffU,
          ((sv + 1) * 0.5 * f.vLen) / uvTileMeters + uvOffV,
        );
      }
    }

    for (let iv = 0; iv < rows - 1; iv++) {
      for (let iu = 0; iu < cols - 1; iu++) {
        const a = vertOffset + iv * cols + iu;
        const bIdx = a + 1;
        const c = a + cols;
        const d = c + 1;
        // Verified Babylon.js left-handed outward clockwise winding
        indices.push(a, d, bIdx);
        indices.push(a, c, d);
      }
    }
    vertOffset += rows * cols;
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
 * Generates a curved, chamfered/rounded trapezoidal stone wedge block for the circular well
 * curb, stepped terrace, and rounded coping capstones.
 */
export function createRoundedWedgeStone(
  scene: Scene,
  name: string,
  rIn: number,
  rOut: number,
  height: number,
  arcAngle: number,
  bevel = 0.032,
  gapFactor = 0.96,
): Mesh {
  const halfA = arcAngle * 0.5 * gapFactor;
  const h2 = height * 0.5;
  const bv = Math.min(bevel, height * 0.14, (rOut - rIn) * 0.12);

  // Build 4 vertical rings with crisp subtle hand-hewn chamfers so vertical stone faces stay flat & solid
  const ringSpecs = [
    { y: -h2, r0: rIn + bv, r1: rOut - bv, aScale: 0.985 },
    { y: -h2 + bv, r0: rIn, r1: rOut, aScale: 1.0 },
    { y: h2 - bv, r0: rIn, r1: rOut, aScale: 1.0 },
    { y: h2, r0: rIn + bv * 1.1, r1: rOut - bv * 1.1, aScale: 0.98 },
  ];

  // Cross-section perimeter vertices around each ring (4 corners -> 8 subtle rounded points? Use 4 corners per ring across 4 Y rings = crisp beveled stone!)
  const arcSegs = 3;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  // Build clean 24-vertex style chamfered quad ring using outer arc + inner arc
  const ringVerts: number[] = [];
  const ringCount = ringSpecs.length;
  const segPerRing = (arcSegs + 1) * 2; // outer arc then inner arc (reverse)

  for (let ri = 0; ri < ringCount; ri++) {
    const spec = ringSpecs[ri];
    const isCapRing = ri === 0 || ri === ringCount - 1;
    const vCoord = (spec.y + h2) / height;
    const ha = halfA * spec.aScale;
    ringVerts.push(positions.length / 3);
    // Outer arc (-ha -> +ha)
    for (let s = 0; s <= arcSegs; s++) {
      const t = s / arcSegs;
      const a = -ha + t * ha * 2;
      const px = spec.r1 * Math.cos(a);
      const pz = spec.r1 * Math.sin(a);
      positions.push(px, spec.y, pz);
      if (isCapRing) {
        uvs.push(px * 0.45, pz * 0.45);
      } else {
        uvs.push(t, vCoord);
      }
    }
    // Inner arc (+ha -> -ha)
    for (let s = arcSegs; s >= 0; s--) {
      const t = s / arcSegs;
      const a = -ha + t * ha * 2;
      const px = spec.r0 * Math.cos(a);
      const pz = spec.r0 * Math.sin(a);
      positions.push(px, spec.y, pz);
      if (isCapRing) {
        uvs.push(px * 0.45, pz * 0.45);
      } else {
        uvs.push(t, vCoord);
      }
    }
  }

  // Verified Babylon.js LH front-face winding helper:
  // Front-facing triangles satisfy dot(cross(p1 - p0, p2 - p0), desiredOutward) < 0.
  const pushTri = (i0: number, i1: number, i2: number, nx: number, ny: number, nz: number) => {
    const x0 = positions[i0 * 3], y0 = positions[i0 * 3 + 1], z0 = positions[i0 * 3 + 2];
    const ux = positions[i1 * 3] - x0, uy = positions[i1 * 3 + 1] - y0, uz = positions[i1 * 3 + 2] - z0;
    const vx = positions[i2 * 3] - x0, vy = positions[i2 * 3 + 1] - y0, vz = positions[i2 * 3 + 2] - z0;
    const cx = uy * vz - uz * vy;
    const cy = uz * vx - ux * vz;
    const cz = ux * vy - uy * vx;
    if (cx * nx + cy * ny + cz * nz > 0) {
      indices.push(i0, i2, i1);
    } else {
      indices.push(i0, i1, i2);
    }
  };

  // Side walls connecting adjacent rings (outward radial direction computed from wedge centroid)
  const rMid = (rIn + rOut) * 0.5;
  for (let ri = 0; ri < ringCount - 1; ri++) {
    const rA = ringVerts[ri];
    const rB = ringVerts[ri + 1];
    for (let i = 0; i < segPerRing; i++) {
      const next = (i + 1) % segPerRing;
      const a = rA + i;
      const b = rA + next;
      const c = rB + i;
      const d = rB + next;
      // Compute approximate outward normal away from wedge center (rMid, 0, 0)
      const mx = (positions[a * 3] + positions[b * 3] + positions[c * 3] + positions[d * 3]) * 0.25 - rMid;
      const my = (positions[a * 3 + 1] + positions[b * 3 + 1] + positions[c * 3 + 1] + positions[d * 3 + 1]) * 0.25;
      const mz = (positions[a * 3 + 2] + positions[b * 3 + 2] + positions[c * 3 + 2] + positions[d * 3 + 2]) * 0.25;
      pushTri(a, d, b, mx, my, mz);
      pushTri(a, c, d, mx, my, mz);
    }
  }

  // Cap top ring (+Y normal)
  const topBase = ringVerts[ringCount - 1];
  for (let s = 0; s < arcSegs; s++) {
    const o0 = topBase + s;
    const o1 = topBase + s + 1;
    const i1 = topBase + (segPerRing - 1 - (s + 1));
    const i0 = topBase + (segPerRing - 1 - s);
    pushTri(o0, o1, i0, 0, 1, 0);
    pushTri(o1, i1, i0, 0, 1, 0);
  }

  // Cap bottom ring (-Y normal)
  const botBase = ringVerts[0];
  for (let s = 0; s < arcSegs; s++) {
    const o0 = botBase + s;
    const o1 = botBase + s + 1;
    const i1 = botBase + (segPerRing - 1 - (s + 1));
    const i0 = botBase + (segPerRing - 1 - s);
    pushTri(o0, i0, o1, 0, -1, 0);
    pushTri(o1, i0, i1, 0, -1, 0);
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
 * Bakes physically plausible world-space weathering & indirect occlusion into vertex colors on
 * merged medieval masonry meshes (100% WebGPU & WebGL2 compatible, zero runtime shader cost!):
 * - Breaks up tile repetition across wide 40m walls with macro warm/cool limestone modulation
 * - Adds earthen grime & subtle mossy dampness near ground level (y < 3.2m)
 * - Darkens inner courtyard corners & under-walkway / under-cornice shadow overhangs
 */
export function applyStoneWeatheringVertexColors(
  mesh: Mesh,
  halfCourtyard = 20,
  mossyBase = true,
): void {
  const pos = mesh.getVerticesData(VertexBuffer.PositionKind);
  if (!pos) return;
  const count = pos.length / 3;
  const cols = new Float32Array(count * 4);
  const wm = mesh.getWorldMatrix();
  const m = wm.m;

  for (let i = 0; i < count; i++) {
    const lx = pos[i * 3];
    const ly = pos[i * 3 + 1];
    const lz = pos[i * 3 + 2];
    const wx = lx * m[0] + ly * m[4] + lz * m[8] + m[12];
    const wy = lx * m[1] + ly * m[5] + lz * m[9] + m[13];
    const wz = lx * m[2] + ly * m[6] + lz * m[10] + m[14];

    // Macro limestone variation across 8-16m spans to kill tile repetition completely!
    const macroA = fbm2D(wx * 0.095 + wz * 0.04 + 4.3, wy * 0.14 - wz * 0.08 + 1.9, 3, 211);
    const macroB = fbm2D(wx * 0.22 - wz * 0.18 + 9.1, wy * 0.28 + 3.7, 2, 349);
    const streak = fbm2D(wx * 0.28 + wz * 0.28 + 12.0, wy * 0.08 + 2.5, 2, 503);

    // Subtle warm/cool mineral tone shift per macro zone (preserves crisp photographic limestone!)
    let r = 0.96 + macroA * 0.1 + (macroB - 0.5) * 0.05;
    let g = 0.95 + macroA * 0.09 + (macroB - 0.5) * 0.04;
    let b = 0.92 + macroA * 0.06 + (macroB - 0.5) * 0.04;

    // Rainwater drip streaks under battlements & cantilevered walkways
    const underCornice = smoothRange(11.4, 13.4, wy) * (1 - smoothRange(13.4, 13.9, wy));
    const underWalk = smoothRange(9.4, 11.4, wy) * (1 - smoothRange(11.4, 11.7, wy));
    const dripDark = (underCornice * 0.12 + underWalk * 0.14) * (0.45 + streak * 0.6);

    // Courtyard corner AO darkening (gives rich natural depth separating walls from keeps)
    const distCorner = Math.hypot(halfCourtyard - Math.abs(wx), halfCourtyard - Math.abs(wz));
    const cornerAO = (1 - smoothRange(0.2, 5.0, distCorner)) * 0.2;

    // Subtle ground splash grime & mossy dampness near wall feet
    const baseDirt = mossyBase ? 1 - smoothRange(0.0, 2.8, wy) : 0;
    const baseMoss = mossyBase ? (1 - smoothRange(0.0, 1.35, wy)) * clamp(macroB * 1.1 - 0.25, 0, 0.72) : 0;
    const ao = clamp(1.0 - dripDark - cornerAO - baseDirt * 0.15, 0.64, 1.05);

    r = r * ao * (1 - baseMoss * 0.14) + baseDirt * 0.015;
    g = g * ao * (1 - baseMoss * 0.04) + baseMoss * 0.032;
    b = b * ao * (1 - baseMoss * 0.22);

    cols[i * 4] = clamp(r, 0.5, 1.1);
    cols[i * 4 + 1] = clamp(g, 0.5, 1.08);
    cols[i * 4 + 2] = clamp(b, 0.45, 1.04);
    cols[i * 4 + 3] = 1.0;
  }
  mesh.setVerticesData(VertexBuffer.ColorKind, cols, false);
}

/**
 * Aligns wood-grain UVs (where planks & grain run along V) to follow the lengthwise axis
 * of horizontal wooden beams, rails, decks, joists, or rafters — zero extra materials or draw calls!
 * - 'x': swaps (u, v) on all faces so grain runs along local X (e.g. wall-walk rails, beams, ridge, tie-beam)
 * - 'z': swaps (u, v) on ±X side faces only so grain runs along local Z on sides AND top/bottom (e.g. joists, rafters)
 */
export function alignWoodGrainUVs(mesh: Mesh, axis: 'x' | 'z'): void {
  const uvs = mesh.getVerticesData(VertexBuffer.UVKind);
  const norms = mesh.getVerticesData(VertexBuffer.NormalKind);
  if (!uvs || !norms) return;
  const out = new Float32Array(uvs.length);
  out.set(uvs);
  const vertCount = uvs.length / 2;
  for (let i = 0; i < vertCount; i++) {
    const nx = norms[i * 3];
    if (axis === 'x' || Math.abs(nx) > 0.5) {
      out[i * 2] = uvs[i * 2 + 1];
      out[i * 2 + 1] = uvs[i * 2];
    }
  }
  mesh.setVerticesData(VertexBuffer.UVKind, out, false);
}

/**
 * Shifts all UV coordinates on a mesh by (du, dv) so repeated wooden beams, doors, or gables
 * sample distinct knots, rings, and weathering patterns without extra materials or draw calls.
 */
export function offsetMeshUVs(mesh: Mesh, du: number, dv: number): void {
  const uvs = mesh.getVerticesData(VertexBuffer.UVKind);
  if (!uvs) return;
  const out = new Float32Array(uvs.length);
  for (let i = 0; i < uvs.length; i += 2) {
    out[i] = uvs[i] + du;
    out[i + 1] = uvs[i + 1] + dv;
  }
  mesh.setVerticesData(VertexBuffer.UVKind, out, false);
}

/**
 * Bakes subtle world-space wood weathering & indirect occlusion into vertex colors on merged
 * timber/door/shingle meshes (100% WebGPU & WebGL2 compatible, zero runtime shader cost!):
 * - Breaks up repetition across long 35m wall-walk decks, beams, and doors with warm/cool aging shifts
 * - Darkens damp wood near ground level (y < 1.35m) with a faint mossy-olive weathering trace
 * - Adds subtle sun-bleached silvering on upward-facing exposed planks and AO on undersides
 */
export function applyWoodWeatheringVertexColors(
  mesh: Mesh,
  underWalkY = 11.45,
): void {
  const pos = mesh.getVerticesData(VertexBuffer.PositionKind);
  const norms = mesh.getVerticesData(VertexBuffer.NormalKind);
  if (!pos) return;
  const count = pos.length / 3;
  const cols = new Float32Array(count * 4);
  const wm = mesh.getWorldMatrix();
  const m = wm.m;

  for (let i = 0; i < count; i++) {
    const lx = pos[i * 3];
    const ly = pos[i * 3 + 1];
    const lz = pos[i * 3 + 2];
    const wx = lx * m[0] + ly * m[4] + lz * m[8] + m[12];
    const wy = lx * m[1] + ly * m[5] + lz * m[9] + m[13];
    const wz = lx * m[2] + ly * m[6] + lz * m[10] + m[14];
    const ny = norms ? norms[i * 3 + 1] : 0;

    // Macro & mid-scale aging variation across beams, posts, doors, and rails
    const macro = fbm2D(wx * 0.21 + wz * 0.17 + 3.1, wy * 0.26 - wz * 0.13 + 6.7, 3, 619);
    const fine = fbm2D(wx * 0.62 - wz * 0.49 + 8.3, wy * 0.54 + 1.4, 2, 751);

    // Stronger ground dampness darkening & subtle mossy trace at door bases & well posts
    const damp = 1 - smoothRange(0.0, 1.35, wy);
    const moss = damp * clamp(fine * 1.15 - 0.35, 0, 0.7);
    // Sun-bleached pale silvering on upward-facing exposed planks/rails
    const topBleach = ny > 0.5 ? 0.08 * (0.4 + macro * 0.6) : 0;
    // Slight shadow darkening on undersides of decks, beams, eaves & braces
    const underside = ny < -0.5 ? 0.18 : 0;
    const underDeck =
      wy < underWalkY && wy > underWalkY - 1.65 ? (1 - smoothRange(underWalkY - 1.65, underWalkY, wy)) * 0.1 : 0;

    const ao = clamp(
      0.95 - damp * 0.24 - underside - underDeck + (macro - 0.5) * 0.16 + (fine - 0.5) * 0.09,
      0.56,
      1.0,
    );
    const cool = (macro - 0.5) * 0.06;
    const r = clamp((0.96 + topBleach * 0.7 + cool - moss * 0.08) * ao, 0.5, 1.0);
    const g = clamp((0.95 + topBleach * 0.75 + cool * 0.4 + moss * 0.03) * ao, 0.5, 1.0);
    const b = clamp((0.92 + topBleach * 0.9 - cool * 0.5 - moss * 0.1) * ao, 0.46, 0.98);

    cols[i * 4] = r;
    cols[i * 4 + 1] = g;
    cols[i * 4 + 2] = b;
    cols[i * 4 + 3] = 1.0;
  }
  mesh.setVerticesData(VertexBuffer.ColorKind, cols, false);
}
