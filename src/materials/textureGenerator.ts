import { RawTexture, Texture, type Scene } from '@babylonjs/core';
import { clamp, lerp, smoothRange, tileableFbm, tileableVoronoi } from './noise';

export interface PbrMapSet {
  albedo: RawTexture;
  normal: RawTexture;
  orm: RawTexture; // R = AO, G = Roughness, B = Metallic
}

interface TextureBuffers {
  size: number;
  albedo: Uint8Array;
  height: Float32Array;
  ao: Float32Array;
  roughness: Float32Array;
  metallic: Float32Array;
}

function createBuffers(size: number): TextureBuffers {
  const n = size * size;
  return {
    size,
    albedo: new Uint8Array(n * 4),
    height: new Float32Array(n),
    ao: new Float32Array(n).fill(1),
    roughness: new Float32Array(n).fill(0.84),
    metallic: new Float32Array(n).fill(0),
  };
}

function finalizeMaps(
  scene: Scene,
  buf: TextureBuffers,
  normalStrength: number,
  wrapU = Texture.WRAP_ADDRESSMODE,
  wrapV = Texture.WRAP_ADDRESSMODE,
  anisotropy = 8,
): PbrMapSet {
  const { size } = buf;
  const n = size * size;
  const normalData = new Uint8Array(n * 4);
  const ormData = new Uint8Array(n * 4);

  const hAt = (x: number, y: number) => {
    const wx = ((x % size) + size) % size;
    const wy = ((y % size) + size) % size;
    return buf.height[wy * size + wx];
  };

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const idx = y * size + x;
      const p4 = idx * 4;

      const tl = hAt(x - 1, y - 1);
      const t = hAt(x, y - 1);
      const tr = hAt(x + 1, y - 1);
      const l = hAt(x - 1, y);
      const r = hAt(x + 1, y);
      const bl = hAt(x - 1, y + 1);
      const b = hAt(x, y + 1);
      const br = hAt(x + 1, y + 1);

      const dx = (tr + 2 * r + br - (tl + 2 * l + bl)) * normalStrength;
      const dy = (bl + 2 * b + br - (tl + 2 * t + tr)) * normalStrength;
      const nx = -dx;
      const ny = -dy;
      const nz = 1.0;
      const invLen = 1 / Math.hypot(nx, ny, nz);

      normalData[p4] = Math.round((nx * invLen * 0.5 + 0.5) * 255);
      normalData[p4 + 1] = Math.round((ny * invLen * 0.5 + 0.5) * 255);
      normalData[p4 + 2] = Math.round((nz * invLen * 0.5 + 0.5) * 255);
      normalData[p4 + 3] = 255;

      ormData[p4] = Math.round(clamp(buf.ao[idx], 0, 1) * 255);
      ormData[p4 + 1] = Math.round(clamp(buf.roughness[idx], 0.05, 1) * 255);
      ormData[p4 + 2] = Math.round(clamp(buf.metallic[idx], 0, 1) * 255);
      ormData[p4 + 3] = 255;
    }
  }

  const albedo = RawTexture.CreateRGBATexture(
    buf.albedo,
    size,
    size,
    scene,
    true,
    false,
    Texture.TRILINEAR_SAMPLINGMODE,
  );
  albedo.wrapU = wrapU;
  albedo.wrapV = wrapV;
  albedo.anisotropicFilteringLevel = anisotropy;
  albedo.gammaSpace = true;

  const normal = RawTexture.CreateRGBATexture(
    normalData,
    size,
    size,
    scene,
    true,
    false,
    Texture.TRILINEAR_SAMPLINGMODE,
  );
  normal.wrapU = wrapU;
  normal.wrapV = wrapV;
  normal.anisotropicFilteringLevel = anisotropy;
  normal.gammaSpace = false;

  const orm = RawTexture.CreateRGBATexture(
    ormData,
    size,
    size,
    scene,
    true,
    false,
    Texture.TRILINEAR_SAMPLINGMODE,
  );
  orm.wrapU = wrapU;
  orm.wrapV = wrapV;
  orm.anisotropicFilteringLevel = anisotropy;
  orm.gammaSpace = false;

  return { albedo, normal, orm };
}

function setRgb(buf: TextureBuffers, idx: number, r: number, g: number, b: number, a = 255) {
  const p4 = idx * 4;
  buf.albedo[p4] = Math.round(clamp(r, 0, 255));
  buf.albedo[p4 + 1] = Math.round(clamp(g, 0, 255));
  buf.albedo[p4 + 2] = Math.round(clamp(b, 0, 255));
  buf.albedo[p4 + 3] = Math.round(clamp(a, 0, 255));
}

function blockHash(cx: number, cy: number, seed: number): number {
  let h = Math.imul(cx, 374761393) + Math.imul(cy, 668265263) + Math.imul(seed, 1442695041);
  h = (h ^ (h >>> 13)) >>> 0;
  h = Math.imul(h, 1274126177) >>> 0;
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/**
 * Warm sandy-tan weathered medieval limestone ashlar matching the approved visual reference:
 * - Irregular hand-laid courses with rich ochre/buff/sand/warm-taupe stone variation
 * - Soft recessed warm-sand lime mortar (no dark/cool gray brick grid!)
 * - Natural mineral pitting, subtle rainwater darkening, chipped edges, and olive moss flecks
 */
export function generateAshlarStoneMaps(scene: Scene, size = 1024): PbrMapSet {
  const buf = createBuffers(size);

  // Non-uniform cumulative course heights (14 courses mixing tall dressed blocks & narrow leveling courses)
  const rawHeights = [1.05, 0.78, 1.18, 0.86, 1.08, 0.72, 1.24, 0.92, 0.8, 1.14, 0.84, 1.12, 0.76, 1.06];
  const hSum = rawHeights.reduce((a, b) => a + b, 0);
  const rowBounds: number[] = [0];
  let acc = 0;
  for (const h of rawHeights) {
    acc += h / hSum;
    rowBounds.push(acc);
  }
  rowBounds[rowBounds.length - 1] = 1.0;

  // Per-row irregular cumulative stone widths seamlessly wrapping [0..1]
  const rowCols: number[][] = [];
  for (let r = 0; r < rawHeights.length; r++) {
    const rawW: number[] = [];
    let wTotal = 0;
    const targetCols = 4 + Math.floor(blockHash(r, 7, 91) * 4); // 4..7 stones per row
    for (let c = 0; c < targetCols; c++) {
      const rw = 0.62 + blockHash(c, r, 137) * 0.92;
      rawW.push(rw);
      wTotal += rw;
    }
    const bounds = [0];
    let wa = 0;
    for (const rw of rawW) {
      wa += rw / wTotal;
      bounds.push(wa);
    }
    bounds[bounds.length - 1] = 1.0;
    rowCols.push(bounds);
  }

  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const idx = y * size + x;

      const macro = tileableFbm(u, v, 3, 3, 17);
      const mid = tileableFbm(u, v, 10, 2, 41);
      const micro = tileableFbm(u, v, 28, 2, 83);
      const fine = tileableFbm(u, v, 56, 2, 149);

      // Gentle hand-laid bed undulation
      const wy = ((v + (mid - 0.5) * 0.0065) % 1 + 1) % 1;
      let row = 0;
      while (row < rowBounds.length - 2 && wy >= rowBounds[row + 1]) row++;
      const r0 = rowBounds[row];
      const r1 = rowBounds[row + 1];
      const rSpan = r1 - r0;
      const rowLocal = (wy - r0) / rSpan;

      const rowOff = blockHash(row, 13, 29) * 0.85;
      const wx = ((u + (mid - 0.5) * 0.0085 + rowOff) % 1 + 1) % 1;
      const cBounds = rowCols[row];
      let col = 0;
      while (col < cBounds.length - 2 && wx >= cBounds[col + 1]) col++;
      const c0 = cBounds[col];
      const c1 = cBounds[col + 1];
      const cSpan = c1 - c0;
      const colLocal = (wx - c0) / cSpan;

      const id = blockHash(col, row, 47);
      const tint = blockHash(col, row, 103);
      const cool = blockHash(col, row, 223);
      const erode = blockHash(col, row, 199);

      // Organic chipped edge wear computed in consistent physical UV units (never stretched on tall/wide blocks!)
      const edgePxY = Math.min(rowLocal, 1 - rowLocal) * rSpan;
      const edgePxX = Math.min(colLocal, 1 - colLocal) * cSpan;
      const chipEdge = (micro - 0.48) * 0.0048 + (erode - 0.5) * 0.0018;
      const jHalfY = 0.0022 + erode * 0.0012;
      const jHalfX = 0.002 + id * 0.0012;

      const maskY = smoothRange(jHalfY * 0.4, jHalfY + 0.0068 + chipEdge, edgePxY);
      const maskX = smoothRange(jHalfX * 0.4, jHalfX + 0.0062 + chipEdge, edgePxX);
      const blockMask = maskY * maskX;

      // Subtle hairline cracks on occasional aged stones
      const fissureN = tileableFbm(u * 1.4 + col * 0.13, v * 1.4 + row * 0.09, 12, 2, 317);
      const fissure = id > 0.68 ? smoothRange(0.011, 0.0015, Math.abs(fissureN - 0.5)) * blockMask : 0;

      // Small mineral pits & tool dressing marks
      const pit = smoothRange(0.74, 0.92, fine) * blockMask * 0.14;
      const tilt = (tint - 0.5) * 0.05 * (colLocal - 0.5) + (id - 0.5) * 0.04 * (rowLocal - 0.5);
      const pop = 0.54 + id * 0.16;
      buf.height[idx] = lerp(
        0.28 + micro * 0.07,
        pop + tilt + micro * 0.13 + mid * 0.1 + fine * 0.06 - fissure * 0.22 - pit,
        blockMask,
      );

      // Authentic warm Cotswold / Norman limestone palette (honey-buff, pale cream, taupe, subtle cool grey-buff)
      const lum = lerp(156, 190, id) * lerp(0.91, 1.07, macro);
      const rWarm = lerp(1.03, 1.11, tint) - (cool > 0.78 ? 0.04 : 0);
      const gWarm = lerp(0.96, 1.01, tint);
      const bWarm = lerp(0.81, 0.89, tint) + (cool > 0.78 ? 0.05 : 0);
      let r = lum * rWarm;
      let g = lum * gWarm;
      let b = lum * bWarm;

      const grain = (micro - 0.5) * 20 + (mid - 0.5) * 16 + (fine - 0.5) * 12;
      r += grain;
      g += grain * 0.94;
      b += grain * 0.83;

      // Pale sunlit mineral lichen patches
      const lichen = smoothRange(0.69, 0.88, tileableFbm(u, v, 9, 2, 271)) * blockMask * 0.28;
      r = lerp(r, 196, lichen);
      g = lerp(g, 190, lichen);
      b = lerp(b, 162, lichen);

      // Gentle vertical rainwater darkening
      const streak = tileableFbm(u * 1.1, v * 0.24, 7, 2, 419);
      const damp = smoothRange(0.58, 0.86, streak) * 0.14;
      r *= 1 - damp;
      g *= 1 - damp * 0.98;
      b *= 1 - damp * 1.04;

      // Soft recessed warm sandy-buff lime mortar (NO dark black brick outlines!)
      const mr = 144 + macro * 16 + (fine - 0.5) * 12;
      const mg = 135 + macro * 14 + (fine - 0.5) * 10;
      const mb = 114 + macro * 12 + (fine - 0.5) * 8;
      r = lerp(mr, r, blockMask);
      g = lerp(mg, g, blockMask);
      b = lerp(mb, b, blockMask);

      // Subtle dusty olive moss tucked lightly into recessed joints
      const mossN = tileableFbm(u, v, 7, 2, 523);
      const jointBias = 1 - smoothRange(0.0, 0.5, blockMask);
      const moss = smoothRange(0.62, 0.84, mossN + jointBias * 0.16) * jointBias * 0.34;
      r = lerp(r, 102, moss);
      g = lerp(g, 108, moss);
      b = lerp(b, 70, moss);

      r = lerp(r, 108, fissure * 0.44);
      g = lerp(g, 99, fissure * 0.44);
      b = lerp(b, 84, fissure * 0.44);

      setRgb(buf, idx, r, g, b);
      buf.ao[idx] = clamp(
        lerp(0.76, 1.0, blockMask) * (1 - fissure * 0.22 - pit * 0.35) * lerp(0.92, 1.0, micro),
        0.58,
        1.0,
      );
      buf.roughness[idx] = clamp(
        lerp(0.96, 0.74 + (1 - micro) * 0.14 + damp * 0.06, blockMask),
        0.64,
        0.98,
      );
      buf.metallic[idx] = 0;
    }
  }

  return finalizeMaps(scene, buf, 3.2);
}

/**
 * Clean isotropic dressed warm buff limestone for carved archivolts, buttress caps,
 * stringcourses, corbels, merlon copings, and well capstones.
 */
export function generateCarvedStoneMaps(scene: Scene, size = 512): PbrMapSet {
  const buf = createBuffers(size);
  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const idx = y * size + x;
      const macro = tileableFbm(u, v, 4, 3, 61);
      const mid = tileableFbm(u, v, 10, 2, 131);
      const micro = tileableFbm(u, v, 24, 2, 241);
      const speck = blockHash(x, y, 311) > 0.97 ? -0.14 : 0;

      buf.height[idx] = 0.5 + (macro - 0.5) * 0.18 + (mid - 0.5) * 0.16 + (micro - 0.5) * 0.14 + speck * 0.35;

      // Slightly lighter warm cream-buff dressed limestone matching reference trims
      const lum = lerp(164, 198, macro) + (mid - 0.5) * 20 + (micro - 0.5) * 16 + speck * 32;
      let r = lum * 1.04;
      let g = lum * 0.97;
      let b = lum * 0.82;

      const stain = smoothRange(0.66, 0.9, tileableFbm(u, v * 0.5, 6, 2, 401)) * 0.14;
      r *= 1 - stain;
      g *= 1 - stain * 0.96;
      b *= 1 - stain * 1.06;

      setRgb(buf, idx, r, g, b);
      buf.ao[idx] = clamp(0.84 + micro * 0.16 + speck * 0.25, 0.62, 1.0);
      buf.roughness[idx] = clamp(0.76 + (1 - micro) * 0.15 + stain * 0.08, 0.62, 0.95);
      buf.metallic[idx] = 0;
    }
  }
  return finalizeMaps(scene, buf, 2.3);
}

/**
 * Weathered medieval cobblestone courtyard path texture (irregular rounded warm grey-buff cobbles
 * nestled in sandy earth & subtle olive moss seams) for the cruciform paths and circular well plaza.
 */
export function generateCobblePathMaps(scene: Scene, size = 512): PbrMapSet {
  const buf = createBuffers(size);
  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const idx = y * size + x;
      const macro = tileableFbm(u, v, 5, 2, 509);
      const micro = tileableFbm(u, v, 22, 2, 617);
      const vor = tileableVoronoi(u, v, 8, 8, 0.82, 977);
      const warpEdge = (micro - 0.5) * 0.08 + (macro - 0.5) * 0.05;
      const stoneMask = smoothRange(0.015, 0.14, vor.edge + warpEdge);

      const tint = vor.cellTint;
      // Warm weathered sandy-buff-grey medieval cobbles matching reference
      const lum = lerp(152, 184, tint) * lerp(0.9, 1.06, macro);
      const sr = lum * lerp(0.99, 1.06, tint) + (micro - 0.5) * 16;
      const sg = lum * lerp(0.96, 1.0, tint) + (micro - 0.5) * 14;
      const sb = lum * lerp(0.85, 0.91, tint) + (micro - 0.5) * 12;

      // Soft warm sandy soil & subtle olive moss seams between rounded cobbles
      const mossN = tileableFbm(u, v, 7, 2, 733);
      const er = lerp(122, 102, mossN);
      const eg = lerp(112, 108, mossN);
      const eb = lerp(88, 70, mossN);

      const r = lerp(er, sr, stoneMask);
      const g = lerp(eg, sg, stoneMask);
      const b = lerp(eb, sb, stoneMask);

      buf.height[idx] = lerp(
        0.24 + micro * 0.08,
        0.54 + Math.min(vor.edge * 0.45, 0.2) + micro * 0.12,
        stoneMask,
      );
      setRgb(buf, idx, r, g, b);
      buf.ao[idx] = clamp(lerp(0.68, 0.98, stoneMask), 0.55, 1.0);
      buf.roughness[idx] = clamp(lerp(0.95, 0.82 + (1 - micro) * 0.12, stoneMask), 0.68, 0.98);
      buf.metallic[idx] = 0;
    }
  }
  return finalizeMaps(scene, buf, 2.6);
}

/**
 * Natural healthy green medieval meadow courtyard ground texture:
 * Continuous blend of light green, medium meadow green, and subtle olive turf with fine
 * blade micro-relief and gentle organic variation — no dark muddy patches or yellow straw wash.
 */
export function generateMeadowGroundMaps(scene: Scene, size = 512): PbrMapSet {
  const buf = createBuffers(size);
  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const idx = y * size + x;
      const macro = tileableFbm(u, v, 3, 3, 701);
      const mid = tileableFbm(u, v, 9, 3, 811);
      const micro = tileableFbm(u, v, 24, 2, 919);
      const grit = tileableFbm(u, v, 52, 2, 1187);
      const fineBlade = Math.abs(tileableFbm(u * 2.2, v * 0.75, 20, 2, 1301) - 0.5);
      const crossBlade = Math.abs(tileableFbm(u * 0.8, v * 2.1, 20, 2, 1399) - 0.5);
      const bladeTex =
        (smoothRange(0.11, 0.015, fineBlade) * 0.6 + smoothRange(0.11, 0.015, crossBlade) * 0.55) *
        smoothRange(0.22, 0.72, mid);

      // Subtle variation between lush medium green, fresh light green, and soft olive green
      const lightPatch = smoothRange(0.45, 0.84, macro * 0.6 + mid * 0.4);
      const olivePatch = smoothRange(0.56, 0.88, tileableFbm(u, v, 5, 2, 1021));
      const shadeMoss = smoothRange(0.58, 0.88, tileableFbm(u, v, 6, 2, 1451)) * (1 - lightPatch * 0.6);

      // Healthy medium meadow green base (sRGB, bright enough to never crush under shadows)
      let r = 92 + mid * 24 + (micro - 0.5) * 18;
      let g = 136 + mid * 28 + (micro - 0.5) * 20;
      let b = 64 + mid * 14 + (micro - 0.5) * 12;

      // Fresh sunlit light-green meadow patches
      r = lerp(r, 114 + (grit - 0.5) * 14, lightPatch * 0.48);
      g = lerp(g, 158 + (grit - 0.5) * 16, lightPatch * 0.48);
      b = lerp(b, 74 + (grit - 0.5) * 10, lightPatch * 0.48);

      // Subtle natural olive-green undertones (kept green, never brown or yellow!)
      r = lerp(r, 98 + (micro - 0.5) * 14, olivePatch * 0.36);
      g = lerp(g, 126 + (micro - 0.5) * 16, olivePatch * 0.36);
      b = lerp(b, 60 + (micro - 0.5) * 10, olivePatch * 0.36);

      // Slightly deeper cool-green turf pockets (still clearly green, never black)
      r = lerp(r, 74 + micro * 14, shadeMoss * 0.42);
      g = lerp(g, 114 + micro * 16, shadeMoss * 0.42);
      b = lerp(b, 54 + micro * 10, shadeMoss * 0.42);

      // Fine soft grassy highlight threads tying 3D grass blades seamlessly into the ground
      r = lerp(r, r + 16, bladeTex * 0.34);
      g = lerp(g, g + 22, bladeTex * 0.34);
      b = lerp(b, b + 8, bladeTex * 0.34);

      // Very tiny faint humus depth beneath turf crevices (no exposed bare dirt patches)
      const rootHint = smoothRange(0.72, 0.94, 1 - micro) * (1 - lightPatch * 0.5) * 0.14;
      r = lerp(r, 78, rootHint);
      g = lerp(g, 92, rootHint);
      b = lerp(b, 52, rootHint);

      buf.height[idx] =
        0.34 + macro * 0.12 + mid * 0.16 + micro * 0.18 + (grit - 0.5) * 0.1 + bladeTex * 0.12;
      setRgb(buf, idx, r, g, b);
      buf.ao[idx] = clamp(0.8 + micro * 0.18 + (grit - 0.5) * 0.08 - shadeMoss * 0.05, 0.68, 1.0);
      buf.roughness[idx] = clamp(0.86 + (1 - micro) * 0.09, 0.78, 0.96);
      buf.metallic[idx] = 0;
    }
  }
  return finalizeMaps(scene, buf, 2.2);
}

/**
 * Aged medieval oak planks with realistic longitudinal wood fibers, per-plank aging/hue shifts,
 * organic knots distorting ring flow, fine drying splits, subtle adze marks, and deep V-groove seams.
 * Planks and grain run vertically along V (plank boundaries along U).
 * - style = 'door': rich darkened weathered chestnut/walnut-oak for gatehouse, tower doors, and stave bucket
 * - style = 'timber': sun-bleached silvered-brown exterior structural oak for wall-walks and well frame
 */
export function generateOakWoodMaps(
  scene: Scene,
  size = 512,
  plankCount = 6,
  style: 'door' | 'timber' = 'door',
): PbrMapSet {
  const buf = createBuffers(size);
  const isTimber = style === 'timber';

  // Slightly irregular plank widths wrapping seamlessly over [0..1]
  const rawW: number[] = [];
  let sumW = 0;
  for (let p = 0; p < plankCount; p++) {
    const rw = 0.84 + blockHash(p, isTimber ? 41 : 17, 73) * 0.34;
    rawW.push(rw);
    sumW += rw;
  }
  const plankBounds: number[] = [0];
  let acc = 0;
  for (const rw of rawW) {
    acc += rw / sumW;
    plankBounds.push(acc);
  }
  plankBounds[plankBounds.length - 1] = 1.0;

  // Precompute per-plank seeds and organic knot descriptors (zero per-pixel branching overhead)
  interface KnotSpec {
    ku: number;
    kv: number;
    sx: number;
    sy: number;
    strength: number;
    deflectDir: number;
    hasCheck: boolean;
  }
  const plankMeta = Array.from({ length: plankCount }, (_, pIdx) => {
    const pSeed = blockHash(pIdx, isTimber ? 5 : 11, 29);
    const pTint = blockHash(pIdx, isTimber ? 19 : 31, 61);
    const pAge = blockHash(pIdx, isTimber ? 53 : 71, 107);
    const pCool = blockHash(pIdx, isTimber ? 83 : 67, 151);
    const pStep = (blockHash(pIdx, 97, 131) - 0.5) * 0.06;
    const pRingFreq = (isTimber ? 5.5 : 6.0) + blockHash(pIdx, 37, 89) * 5.2;
    const pRingCenter = 0.25 + blockHash(pIdx, 79, 211) * 0.5;
    const knots: KnotSpec[] = [];
    const kCount = pAge > 0.72 ? 2 : pAge > 0.24 ? 1 : 0;
    for (let k = 0; k < kCount; k++) {
      knots.push({
        ku: 0.24 + blockHash(pIdx, 43 + k * 13, 199) * 0.52,
        kv: k === 0 ? 0.16 + pSeed * 0.42 : 0.62 + blockHash(pIdx, 59, 233) * 0.24,
        sx: 3.4 + blockHash(pIdx, 17 + k, 251) * 2.1,
        sy: 5.8 + blockHash(pIdx, 29 + k, 263) * 3.8,
        strength: 0.75 + blockHash(pIdx, 61 + k, 277) * 0.25,
        deflectDir: blockHash(pIdx, 71 + k, 281) > 0.5 ? 1 : -1,
        hasCheck: blockHash(pIdx, 89 + k, 293) > 0.42,
      });
    }
    return { pSeed, pTint, pAge, pCool, pStep, pRingFreq, pRingCenter, knots };
  });

  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const idx = y * size + x;

      // Subtle organic wobble along board edge (hand-planed weathered plank seams)
      const edgeWobble = (tileableFbm(u * 2, v * 0.5, 5, 2, isTimber ? 911 : 409) - 0.5) * 0.0036;
      const wu = ((u + edgeWobble) % 1 + 1) % 1;
      let pIdx = 0;
      while (pIdx < plankBounds.length - 2 && wu >= plankBounds[pIdx + 1]) pIdx++;
      const p0 = plankBounds[pIdx];
      const p1 = plankBounds[pIdx + 1];
      const pSpan = p1 - p0;
      const pLocal = (wu - p0) / pSpan;
      const pm = plankMeta[pIdx];

      // Chamfered V-groove board seams (shallower/subtler on timber sheets, deeper on door planks)
      const edgeDist = Math.min(pLocal, 1 - pLocal) * pSpan;
      const seamHalf = isTimber ? 0.0016 : 0.0028;
      const seamMask = smoothRange(seamHalf * 0.35, seamHalf + (isTimber ? 0.006 : 0.0095), edgeDist);
      const chamferDark = smoothRange(seamHalf, seamHalf + (isTimber ? 0.014 : 0.026), edgeDist);

      // Wrap V with per-plank offset so adjacent boards never share rings, knots, or cracks
      const pv = (v + pm.pSeed) % 1;
      const macro = tileableFbm(u + pm.pSeed * 0.7, pv, 4, 2, isTimber ? 227 : 173);
      // Strongly anisotropic longitudinal grain warp along V
      const grainWarp =
        (tileableFbm(pLocal * 1.1 + pm.pSeed, pv * 0.25, 4, 3, isTimber ? 383 : 277) - 0.5) * 0.38;

      // Evaluate organic knots: ring deflection around knot, dark compressed heart, pale halo & hairline split
      let knotCore = 0;
      let knotRing = 0;
      let knotHalo = 0;
      let knotDeflect = 0;
      let knotCrack = 0;
      for (let ki = 0; ki < pm.knots.length; ki++) {
        const k = pm.knots[ki];
        let dy = pv - k.kv;
        if (dy > 0.5) dy -= 1;
        if (dy < -0.5) dy += 1;
        const dx = pLocal - k.ku;
        const kDist = Math.hypot(dx * k.sx, dy * k.sy);
        if (kDist < 1.35) {
          const core = Math.exp(-(kDist * kDist) * 18.0) * k.strength;
          const halo = Math.exp(-(kDist * kDist) * 5.8) * (1 - core);
          const collar = Math.exp(-Math.pow((kDist - 0.36) * 5.2, 2)) * 0.65;
          knotCore = Math.max(knotCore, core);
          knotHalo = Math.max(knotHalo, halo);
          knotRing = Math.max(knotRing, collar);
          knotDeflect += Math.exp(-(kDist * kDist) * 3.4) * (dx >= 0 ? 1 : -1) * 0.19 * k.deflectDir;
          if (k.hasCheck && Math.abs(dx) < 0.014 && Math.abs(dy) < 0.11) {
            knotCrack = Math.max(knotCrack, (1 - Math.abs(dx) / 0.014) * (1 - Math.abs(dy) / 0.11) * 0.85);
          }
        }
      }

      // Asymmetric oak growth rings: sharper darker latewood lines + broader porous earlywood
      const rCoord = (pLocal - pm.pRingCenter + knotDeflect) * pm.pRingFreq + grainWarp * 5.6;
      const ringWave = Math.sin(rCoord * Math.PI * 2 + Math.sin(rCoord * Math.PI) * 0.45);
      const lateWood = Math.pow(clamp(ringWave * 0.5 + 0.5, 0, 1), 1.85);
      const fineRing = Math.pow(Math.sin(rCoord * Math.PI * 6 + grainWarp * 4.0) * 0.5 + 0.5, 2.2) * 0.32;

      // Strongly stretched longitudinal wood fibers & fine vessel pores (never blotchy!)
      const fiberLong = tileableFbm(u * 14.0 + pm.pSeed * 3.7, v * 0.38, 12, 3, isTimber ? 521 : 311);
      const fiberFine = tileableFbm(u * 26.0 + pm.pTint * 2.9, v * 0.72, 16, 2, isTimber ? 647 : 643);
      // Subtle oak medullary ray flecks (tiny pale diagonal dashes characteristic of aged oak)
      const rayNoise = tileableFbm(u * 5.0 + pm.pCool * 2.0, v * 12.0 + pm.pSeed, 10, 2, 739);
      const medRay = smoothRange(0.76, 0.9, rayNoise) * (0.2 + fiberLong * 0.35);

      // Fine longitudinal drying checks / splits typical of outdoor weathered oak
      const checkNoise = tileableFbm(u * 5.4 + pm.pSeed * 5.0, v * 0.28, 8, 2, isTimber ? 761 : 601);
      const checkBand = Math.abs(checkNoise - 0.5);
      const checkPresence = pm.pAge > 0.32 ? smoothRange(isTimber ? 0.014 : 0.011, 0.0014, checkBand) : 0;
      const checkLengthMask = smoothRange(0.35, 0.72, tileableFbm(u * 2.2 + pm.pTint, v * 0.65, 5, 2, 811));
      const hasCheck = clamp(checkPresence * checkLengthMask + knotCrack, 0, 1) * seamMask;

      // Subtle hand-hewn adze ripples across heavy exterior structural timbers
      const hew = isTimber
        ? Math.sin((v * 18 + tileableFbm(u * 2.5, v * 1.8, 4, 2, 853) * 1.6) * Math.PI * 2) * 0.022
        : 0;

      // Natural outdoor UV silvering patina, rainwater streaking, and crevice grime
      const streak = tileableFbm(u * 1.8 + pm.pCool, v * 0.3, 6, 2, isTimber ? 977 : 727);
      const weatherPatch = tileableFbm(u * 1.4 + pm.pAge, v * 0.55, 5, 3, isTimber ? 947 : 709);
      const silvering =
        smoothRange(isTimber ? 0.36 : 0.56, 0.86, weatherPatch * 0.7 + streak * 0.3) *
        (isTimber ? 0.66 : 0.34);
      const dampPatch = smoothRange(0.56, 0.86, tileableFbm(u * 1.2, v * 0.42, 5, 2, 1063)) * (isTimber ? 0.2 : 0.26);
      // Faint green-olive algae/lichen trace tucked right next to deep door seams
      const seamMoss =
        !isTimber
          ? (1 - smoothRange(0.0, 0.036, edgeDist)) *
            smoothRange(0.58, 0.85, tileableFbm(u * 3, v * 1.5, 6, 2, 1181)) *
            0.32
          : 0;

      // Tactile height field (crisp fibers, subtle ring relief, deep checks & seams)
      const grainH =
        (1 - lateWood) * 0.1 +
        (1 - fineRing) * 0.04 +
        (fiberLong - 0.5) * 0.24 +
        (fiberFine - 0.5) * 0.14 +
        hew;
      buf.height[idx] = lerp(
        0.08 + fiberFine * 0.04,
        0.54 + pm.pStep + grainH - hasCheck * 0.36 - knotCore * 0.15 + knotRing * 0.06,
        seamMask,
      );

      // Authentic desaturated medieval aged oak palette (NO orange, NO oversaturated brown!)
      const fiberShade = lerp(0.76, 1.12, (1 - lateWood) * 0.38 + fiberLong * 0.42 + macro * 0.2);
      const baseLum = isTimber
        ? lerp(86, 122, pm.pTint) * fiberShade
        : lerp(68, 104, pm.pTint) * fiberShade;

      // Balanced taupe-umber / weathered ash-oak chroma (low saturation)
      const coolShift = pm.pCool * 0.08;
      let r = baseLum * ((isTimber ? 1.05 : 1.07) - coolShift * 0.4) * lerp(0.95, 1.04, pm.pAge);
      let g = baseLum * ((isTimber ? 0.96 : 0.93) + coolShift * 0.1);
      let b = baseLum * ((isTimber ? 0.84 : 0.78) + coolShift * 0.45);

      // Crisp micro vessel pore texture & subtle pale oak medullary rays
      const poreDelta = (fiberFine - 0.5) * 18 + (fiberLong - 0.5) * 14 - fineRing * 16;
      r += poreDelta + medRay * 14;
      g += poreDelta * 0.95 + medRay * 13;
      b += poreDelta * 0.9 + medRay * 11;

      // Sun-bleached driftwood silver-grey UV patina
      const silverLum = isTimber ? 126 : 108;
      r = lerp(r, silverLum, silvering * 0.58);
      g = lerp(g, silverLum - 3, silvering * 0.58);
      b = lerp(b, silverLum - 9, silvering * 0.58);

      // Dark damp tannin/oxidized weathering patches
      r *= 1 - dampPatch * 0.28;
      g *= 1 - dampPatch * 0.27;
      b *= 1 - dampPatch * 0.24;

      // Organic knots: subtle lighter compressed halo + dark umber heartwood core
      r = lerp(r, r * 1.08, knotHalo * 0.35);
      g = lerp(g, g * 1.02, knotHalo * 0.35);
      b = lerp(b, b * 0.92, knotHalo * 0.35);
      r = lerp(r, 38, clamp(knotCore * 0.85 + knotRing * 0.32, 0, 0.9));
      g = lerp(g, 32, clamp(knotCore * 0.85 + knotRing * 0.32, 0, 0.9));
      b = lerp(b, 26, clamp(knotCore * 0.85 + knotRing * 0.32, 0, 0.9));

      // Aged chamfered plank edges + faint olive moss near door crevices
      const edgeShade = lerp(isTimber ? 0.84 : 0.72, 1.0, chamferDark);
      r *= edgeShade;
      g *= edgeShade;
      b *= edgeShade;
      r = lerp(r, 62, seamMoss);
      g = lerp(g, 74, seamMoss);
      b = lerp(b, 48, seamMoss);

      // Deep dark splits & board seams
      r = lerp(r, 26, hasCheck * 0.86);
      g = lerp(g, 23, hasCheck * 0.86);
      b = lerp(b, 19, hasCheck * 0.86);

      r = lerp(24, r, seamMask);
      g = lerp(21, g, seamMask);
      b = lerp(18, b, seamMask);

      setRgb(buf, idx, r, g, b);
      buf.ao[idx] = clamp(
        lerp(0.28, 0.98, seamMask) *
          lerp(isTimber ? 0.88 : 0.76, 1.0, chamferDark) *
          (1 - hasCheck * 0.65) *
          (0.84 + fiberLong * 0.16),
        0.22,
        1.0,
      );
      // Matte physically believable aged outdoor oak roughness (NO glossy plastic sheen!)
      buf.roughness[idx] = clamp(
        lerp(
          0.97,
          (isTimber ? 0.82 : 0.75) +
            lateWood * 0.04 +
            (1 - fiberLong) * 0.09 +
            (1 - fiberFine) * 0.06 +
            silvering * 0.06 -
            dampPatch * 0.06,
          seamMask,
        ) + hasCheck * 0.1,
        0.72,
        0.98,
      );
      buf.metallic[idx] = 0;
    }
  }
  return finalizeMaps(scene, buf, isTimber ? 3.0 : 2.8);
}

/**
 * Hand-riven weathered oak/cedar roof shakes for the central well gable roof.
 * Features irregular staggered widths, crisp split fibers, curled lip shadows, moss, and lichen.
 */
export function generateRoofShingleMaps(scene: Scene, size = 512): PbrMapSet {
  const buf = createBuffers(size);
  const rows = 9;
  const rowCols: number[][] = [];
  for (let r = 0; r < rows; r++) {
    const rawW: number[] = [];
    let total = 0;
    const count = 6 + Math.floor(blockHash(r, 11, 89) * 3); // 6..8 shakes per row
    for (let c = 0; c < count; c++) {
      const rw = 0.72 + blockHash(c, r, 157) * 0.56;
      rawW.push(rw);
      total += rw;
    }
    const bounds = [0];
    let a = 0;
    for (const rw of rawW) {
      a += rw / total;
      bounds.push(a);
    }
    bounds[bounds.length - 1] = 1.0;
    rowCols.push(bounds);
  }

  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const idx = y * size + x;
      const rF = v * rows;
      const row = Math.floor(rF);
      const rL = rF - row;

      const rowOff = blockHash(row, 23, 53) * 0.85;
      const wu = (u + rowOff) % 1;
      const bounds = rowCols[row];
      let col = 0;
      while (col < bounds.length - 2 && wu >= bounds[col + 1]) col++;
      const cSpan = bounds[col + 1] - bounds[col];
      const cL = (wu - bounds[col]) / cSpan;

      const sId = blockHash(col, row, 521);
      const sTint = blockHash(col, row, 641);
      const sTilt = (blockHash(col, row, 719) - 0.5) * 0.08;
      // Strongly stretched longitudinal split-wood shake grain
      const grain = tileableFbm(u * 13.0 + sId * 2.3, v * 0.48, 12, 3, 607);
      const splitNoise = tileableFbm(u * 8.0 + col * 0.37, v * 0.35, 9, 2, 829);
      const edgePx = Math.min(cL, 1 - cL) * cSpan;
      const chip = (grain - 0.5) * 0.004;
      const gapX = smoothRange(0.002, 0.0085 + chip, edgePx);
      const lip = smoothRange(0.0, 0.14 + (grain - 0.5) * 0.04, rL);
      const splitLine = sId > 0.44 ? smoothRange(0.015, 0.002, Math.abs(splitNoise - 0.5)) * gapX : 0;
      const mask = gapX * lip;

      const shade = 0.54 + (1 - rL) * 0.3 + sTilt;
      buf.height[idx] = lerp(
        0.1 + grain * 0.04,
        0.38 + (1 - rL) * 0.34 + sTilt + grain * 0.18 - splitLine * 0.24,
        mask,
      );

      // Desaturated silvered-umber weathered oak/cedar shakes
      const lum = lerp(88, 134, sId) * shade * lerp(0.84, 1.12, grain);
      let r = lum * lerp(1.0, 1.05, sTint);
      let g = lum * lerp(0.96, 0.99, sTint);
      let b = lum * lerp(0.91, 0.84, sTint);

      // Subtle lichen & dusty olive moss nestled along bottom overlap lip
      const mossN = tileableFbm(u, v, 8, 3, 449);
      const lipMoss = 1 - smoothRange(0.0, 0.44, rL);
      const moss = smoothRange(0.52, 0.78, mossN + lipMoss * 0.24) * (0.28 + lipMoss * 0.58);
      r = lerp(r, 70 + grain * 16, moss * 0.65);
      g = lerp(g, 84 + grain * 18, moss * 0.65);
      b = lerp(b, 50 + grain * 11, moss * 0.65);

      const lichen = smoothRange(0.75, 0.9, tileableFbm(u, v, 11, 2, 953)) * gapX * 0.38;
      r = lerp(r, 146, lichen);
      g = lerp(g, 148, lichen);
      b = lerp(b, 128, lichen);

      r = lerp(r, 30, splitLine * 0.78);
      g = lerp(g, 26, splitLine * 0.78);
      b = lerp(b, 22, splitLine * 0.78);

      setRgb(buf, idx, lerp(26, r, mask), lerp(23, g, mask), lerp(20, b, mask));
      buf.ao[idx] = clamp(lerp(0.24, 0.96, mask) * (1 - splitLine * 0.52), 0.2, 1.0);
      buf.roughness[idx] = clamp(0.82 + (1 - grain) * 0.14 + moss * 0.06, 0.78, 0.98);
      buf.metallic[idx] = 0;
    }
  }
  return finalizeMaps(scene, buf, 3.2);
}

/**
 * Hand-forged blackened wrought iron with visible metallic edges & hammer dimples.
 */
export function generateForgedIronMaps(scene: Scene, size = 256): PbrMapSet {
  const buf = createBuffers(size);
  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const idx = y * size + x;
      const hammer = tileableFbm(u, v, 10, 2, 709);
      const rust = smoothRange(0.68, 0.88, tileableFbm(u, v, 6, 2, 823));

      buf.height[idx] = 0.46 + hammer * 0.3;
      const base = lerp(66, 104, hammer);
      const r = lerp(base * 0.96, 118, rust * 0.45);
      const g = lerp(base * 0.98, 86, rust * 0.45);
      const b = lerp(base * 1.02, 62, rust * 0.45);
      setRgb(buf, idx, r, g, b);
      buf.ao[idx] = clamp(0.76 + hammer * 0.24, 0.56, 1.0);
      buf.roughness[idx] = clamp(lerp(0.36 + (1 - hammer) * 0.2, 0.82, rust * 0.45), 0.28, 0.88);
      buf.metallic[idx] = clamp(lerp(0.9, 0.32, rust * 0.45), 0.25, 0.95);
    }
  }
  return finalizeMaps(scene, buf, 2.0);
}

/**
 * Twisted 3-strand hemp rope PBR maps with braided fibers, frayed dust, and deep twist AO.
 */
export function generateRopeMaps(scene: Scene, size = 256): PbrMapSet {
  const buf = createBuffers(size);
  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const idx = y * size + x;
      const twistPhase = (u * 3.0 + v * 9.0) * Math.PI * 2;
      const strand = Math.pow(Math.abs(Math.sin(twistPhase * 0.5)), 0.7);
      const fiber = tileableFbm(u * 6.0 + v * 2.0, v * 12.0, 12, 3, 111);
      const fine = tileableFbm(u * 12.0, v * 16.0, 16, 2, 233);
      const fray = (fine - 0.5) * 0.14;
      buf.height[idx] = 0.22 + strand * 0.52 + fiber * 0.2 + fray * 0.35;
      const lum = lerp(92, 158, strand) * lerp(0.82, 1.12, fiber) + (fine - 0.5) * 18;
      setRgb(buf, idx, lum * 1.09, lum * 0.94, lum * 0.66);
      buf.ao[idx] = clamp(0.28 + strand * 0.68 + (fiber - 0.5) * 0.12, 0.24, 1.0);
      buf.roughness[idx] = clamp(0.9 + (1 - fiber) * 0.08, 0.82, 0.98);
      buf.metallic[idx] = 0;
    }
  }
  return finalizeMaps(scene, buf, 3.6);
}

/**
 * Opaque lightweight grass-blade fiber texture (soft veins, subtle midrib, gentle root-to-tip lift).
 * Kept neutral-bright so vertex/instance meadow greens render cleanly without darkening or yellowing.
 */
export function generateGrassBladeMaps(scene: Scene, size = 128): PbrMapSet {
  const buf = createBuffers(size);
  for (let y = 0; y < size; y++) {
    const v = y / (size - 1); // 0 = root base, 1 = sunlit tip
    for (let x = 0; x < size; x++) {
      const u = x / (size - 1);
      const idx = y * size + x;
      const midDist = Math.abs(u - 0.5) * 2;
      const midrib = smoothRange(0.24, 0.0, midDist);
      const veins = Math.sin(u * 20 * Math.PI) * 0.5 + 0.5;
      const fine = tileableFbm(u * 2.2, v * 0.65, 8, 2, 1601);

      // Gentle root-to-tip gradient so grass base stays lush medium-green (never dark/black!)
      const baseToTip = lerp(0.82, 1.04, Math.pow(v, 0.65));
      const tipLight = smoothRange(0.62, 1.0, v) * 0.1;
      const r =
        (214 + (veins - 0.5) * 14 + midrib * 14 + tipLight * 18) *
        baseToTip *
        lerp(0.95, 1.05, fine);
      const g =
        (232 + (veins - 0.5) * 14 + midrib * 16 + tipLight * 20) *
        baseToTip *
        lerp(0.95, 1.05, fine);
      const b =
        (206 + (veins - 0.5) * 10 + midrib * 8 - tipLight * 6) *
        baseToTip *
        lerp(0.94, 1.04, fine);

      buf.height[idx] = 0.46 + veins * 0.2 + midrib * 0.24 + fine * 0.04;
      setRgb(buf, idx, r, g, b);
      buf.ao[idx] = clamp(lerp(0.76, 1.0, Math.pow(v, 0.55)) * lerp(0.93, 1.0, veins), 0.72, 1.0);
      buf.roughness[idx] = clamp(lerp(0.84, 0.68, v) + (1 - veins) * 0.06, 0.64, 0.9);
      buf.metallic[idx] = 0;
    }
  }
  return finalizeMaps(scene, buf, 1.4, Texture.CLAMP_ADDRESSMODE, Texture.CLAMP_ADDRESSMODE, 4);
}

/** Soft radial feathered moss stain decal (alpha-blended). */
export function generateMossDecalTexture(scene: Scene, size = 128): RawTexture {
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    const v = y / (size - 1);
    for (let x = 0; x < size; x++) {
      const u = x / (size - 1);
      const d = Math.hypot((u - 0.5) * 2, (v - 0.5) * 2);
      const n = tileableFbm(u, v, 5, 2, 919);
      const alpha = clamp(smoothRange(0.95, 0.25, d + (n - 0.5) * 0.48), 0, 1) * 0.56;
      const idx = (y * size + x) * 4;
      data[idx] = Math.round(lerp(64, 96, n));
      data[idx + 1] = Math.round(lerp(82, 114, n));
      data[idx + 2] = Math.round(lerp(42, 62, n));
      data[idx + 3] = Math.round(alpha * 255);
    }
  }
  const tex = RawTexture.CreateRGBATexture(data, size, size, scene, true, false, Texture.BILINEAR_SAMPLINGMODE);
  tex.hasAlpha = true;
  tex.gammaSpace = true;
  return tex;
}

/** Subtle animated water ripple normal map for well shaft depth. */
export function generateWaterRippleNormal(scene: Scene, size = 128): RawTexture {
  const data = new Uint8Array(size * size * 4);
  const h = (u: number, v: number) =>
    tileableFbm(u, v, 6, 2, 333) * 0.65 +
    Math.sin((u * 3 + v * 2) * Math.PI * 2) * 0.16;
  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const dx = (h(u + 1 / size, v) - h(u - 1 / size, v)) * 2.2;
      const dy = (h(u, v + 1 / size) - h(u, v - 1 / size)) * 2.2;
      const inv = 1 / Math.hypot(-dx, -dy, 1);
      const idx = (y * size + x) * 4;
      data[idx] = Math.round(((-dx * inv) * 0.5 + 0.5) * 255);
      data[idx + 1] = Math.round(((-dy * inv) * 0.5 + 0.5) * 255);
      data[idx + 2] = Math.round(inv * 0.5 * 255 + 127.5);
      data[idx + 3] = 255;
    }
  }
  const tex = RawTexture.CreateRGBATexture(data, size, size, scene, true, false, Texture.TRILINEAR_SAMPLINGMODE);
  tex.wrapU = Texture.WRAP_ADDRESSMODE;
  tex.wrapV = Texture.WRAP_ADDRESSMODE;
  tex.gammaSpace = false;
  return tex;
}

/** Soft radial ground contact AO disc texture. */
export function generateContactAoTexture(scene: Scene, size = 128): RawTexture {
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = (x / (size - 1)) * 2 - 1;
      const dy = (y / (size - 1)) * 2 - 1;
      const d = Math.hypot(dx, dy);
      const a = smoothRange(1.0, 0.25, d) * 0.42;
      const idx = (y * size + x) * 4;
      data[idx] = 20;
      data[idx + 1] = 19;
      data[idx + 2] = 16;
      data[idx + 3] = Math.round(a * 255);
    }
  }
  const tex = RawTexture.CreateRGBATexture(data, size, size, scene, true, false, Texture.BILINEAR_SAMPLINGMODE);
  tex.hasAlpha = true;
  tex.gammaSpace = true;
  return tex;
}

/**
 * Botanical normal-mapped English ivy & shrub leaf spray card texture.
 * Draws branching woody stems, layered 5-lobed leaves with central & lateral veins,
 * weathered edge variation, and a true height-derived normal map.
 */
export function generateLeafCardTexture(scene: Scene, size = 256): { albedo: RawTexture; bump: RawTexture } {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, size, size);

  const hCanvas = document.createElement('canvas');
  hCanvas.width = size;
  hCanvas.height = size;
  const hCtx = hCanvas.getContext('2d')!;
  hCtx.fillStyle = '#000';
  hCtx.fillRect(0, 0, size, size);

  // Branching woody stems
  const drawBranch = (x0: number, y0: number, cx: number, cy: number, x1: number, y1: number, w: number) => {
    ctx.strokeStyle = 'rgb(64, 56, 38)';
    ctx.lineWidth = w;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    ctx.quadraticCurveTo(cx, cy, x1, y1);
    ctx.stroke();

    hCtx.strokeStyle = 'rgb(110,110,110)';
    hCtx.lineWidth = w + 1;
    hCtx.lineCap = 'round';
    hCtx.beginPath();
    hCtx.moveTo(x0, y0);
    hCtx.quadraticCurveTo(cx, cy, x1, y1);
    hCtx.stroke();
  };

  drawBranch(size * 0.5, size * 0.98, size * 0.42, size * 0.52, size * 0.5, size * 0.06, 4.5);
  drawBranch(size * 0.46, size * 0.72, size * 0.3, size * 0.6, size * 0.18, size * 0.42, 2.8);
  drawBranch(size * 0.47, size * 0.56, size * 0.66, size * 0.46, size * 0.78, size * 0.28, 2.6);
  drawBranch(size * 0.48, size * 0.34, size * 0.34, size * 0.26, size * 0.24, size * 0.14, 2.2);

  const traceIvyLeaf = (c: CanvasRenderingContext2D) => {
    c.beginPath();
    c.moveTo(0, 2);
    c.quadraticCurveTo(-11, 2, -16, -8);
    c.quadraticCurveTo(-24, -14, -22, -26);
    c.quadraticCurveTo(-13, -21, -8, -24);
    c.quadraticCurveTo(-5, -34, 0, -44);
    c.quadraticCurveTo(5, -34, 8, -24);
    c.quadraticCurveTo(13, -21, 22, -26);
    c.quadraticCurveTo(24, -14, 16, -8);
    c.quadraticCurveTo(11, 2, 0, 2);
    c.closePath();
  };

  const drawLeaf = (cx: number, cy: number, ang: number, sc: number, tone: number, young: boolean, drySpot: boolean) => {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(ang);
    ctx.scale(sc, sc);
    traceIvyLeaf(ctx);
    const g = ctx.createLinearGradient(0, 2, 0, -44);
    if (young) {
      g.addColorStop(0, `rgb(${Math.round(58 + tone * 14)}, ${Math.round(82 + tone * 18)}, ${Math.round(36 + tone * 8)})`);
      g.addColorStop(1, `rgb(${Math.round(88 + tone * 20)}, ${Math.round(118 + tone * 22)}, ${Math.round(48 + tone * 10)})`);
    } else {
      g.addColorStop(0, `rgb(${Math.round(34 + tone * 12)}, ${Math.round(54 + tone * 16)}, ${Math.round(28 + tone * 8)})`);
      g.addColorStop(1, `rgb(${Math.round(58 + tone * 18)}, ${Math.round(82 + tone * 20)}, ${Math.round(40 + tone * 10)})`);
    }
    ctx.fillStyle = g;
    ctx.fill();

    // Subtle dark leaf margin & weathered tip fleck
    ctx.strokeStyle = drySpot ? 'rgba(92, 74, 42, 0.55)' : 'rgba(26, 38, 18, 0.45)';
    ctx.lineWidth = drySpot ? 1.8 : 1.0;
    ctx.stroke();

    // Central & lateral pale botanical veins
    ctx.strokeStyle = young ? 'rgba(136, 162, 92, 0.55)' : 'rgba(104, 128, 76, 0.48)';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(0, -1);
    ctx.lineTo(0, -37);
    ctx.moveTo(0, -11);
    ctx.lineTo(-14, -22);
    ctx.moveTo(0, -11);
    ctx.lineTo(14, -22);
    ctx.moveTo(0, -21);
    ctx.lineTo(-10, -30);
    ctx.moveTo(0, -21);
    ctx.lineTo(10, -30);
    ctx.stroke();
    ctx.restore();

    // Matching height relief (darker curved edge, brighter convex center & ridge vein)
    hCtx.save();
    hCtx.translate(cx, cy);
    hCtx.rotate(ang);
    hCtx.scale(sc, sc);
    traceIvyLeaf(hCtx);
    const hg = hCtx.createRadialGradient(0, -18, 3, 0, -18, 28);
    hg.addColorStop(0, `rgb(${Math.round(165 + tone * 55)},${Math.round(165 + tone * 55)},${Math.round(165 + tone * 55)})`);
    hg.addColorStop(1, `rgb(${Math.round(92 + tone * 30)},${Math.round(92 + tone * 30)},${Math.round(92 + tone * 30)})`);
    hCtx.fillStyle = hg;
    hCtx.fill();
    hCtx.strokeStyle = 'rgb(240,240,240)';
    hCtx.lineWidth = 1.4;
    hCtx.beginPath();
    hCtx.moveTo(0, -1);
    hCtx.lineTo(0, -37);
    hCtx.stroke();
    hCtx.restore();
  };

  let s = 1337;
  const rnd = () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
  for (let i = 0; i < 42; i++) {
    const t = i / 41;
    const ly = size * (0.92 - t * 0.84);
    const spread = Math.sin(t * Math.PI) * 0.62 + 0.16;
    const lx = size * (0.5 + (rnd() - 0.5) * spread);
    drawLeaf(
      lx,
      ly,
      (rnd() - 0.5) * 2.1,
      (0.58 + rnd() * 0.58) * (1.08 - t * 0.28),
      rnd(),
      t > 0.68 || rnd() > 0.68,
      rnd() > 0.82,
    );
  }

  const rgba = ctx.getImageData(0, 0, size, size).data;
  const hRgba = hCtx.getImageData(0, 0, size, size).data;
  const bumpData = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const idx = (y * size + x) * 4;
      const hL = hRgba[y * size * 4 + Math.max(0, x - 1) * 4] / 255;
      const hR = hRgba[y * size * 4 + Math.min(size - 1, x + 1) * 4] / 255;
      const hU = hRgba[Math.max(0, y - 1) * size * 4 + x * 4] / 255;
      const hD = hRgba[Math.min(size - 1, y + 1) * size * 4 + x * 4] / 255;
      const dx = (hR - hL) * 2.6;
      const dy = (hD - hU) * 2.6;
      const inv = 1 / Math.hypot(-dx, -dy, 1);
      bumpData[idx] = Math.round((-dx * inv * 0.5 + 0.5) * 255);
      bumpData[idx + 1] = Math.round((-dy * inv * 0.5 + 0.5) * 255);
      bumpData[idx + 2] = Math.round((inv * 0.5 + 0.5) * 255);
      bumpData[idx + 3] = 255;
    }
  }

  const albedo = RawTexture.CreateRGBATexture(rgba, size, size, scene, true, false, Texture.TRILINEAR_SAMPLINGMODE);
  albedo.hasAlpha = true;
  albedo.gammaSpace = true;

  const bump = RawTexture.CreateRGBATexture(bumpData, size, size, scene, true, false, Texture.TRILINEAR_SAMPLINGMODE);
  bump.gammaSpace = false;
  return { albedo, bump };
}

/**
 * Carved stone heraldic Iron Lion rampant shield relief texture for the South Gatehouse escutcheon
 * matching the reference crest silhouette cleanly.
 */
export function generateLionCrestTexture(scene: Scene, size = 256): { albedo: RawTexture; bump: RawTexture } {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  // Warm carved limestone shield background
  ctx.fillStyle = '#c4b89c';
  ctx.fillRect(0, 0, size, size);

  // Subtle recessed inner shield border
  ctx.strokeStyle = '#8b7e66';
  ctx.lineWidth = 14;
  ctx.beginPath();
  ctx.moveTo(size * 0.14, size * 0.1);
  ctx.lineTo(size * 0.86, size * 0.1);
  ctx.lineTo(size * 0.86, size * 0.52);
  ctx.quadraticCurveTo(size * 0.82, size * 0.8, size * 0.5, size * 0.92);
  ctx.quadraticCurveTo(size * 0.18, size * 0.8, size * 0.14, size * 0.52);
  ctx.closePath();
  ctx.fillStyle = '#a89a80';
  ctx.fill();
  ctx.stroke();

  // Inner pale highlight bevel
  ctx.strokeStyle = '#d4c9af';
  ctx.lineWidth = 5;
  ctx.stroke();

  // Sculpted heraldic lion rampant silhouette (in raised carved limestone tone)
  const drawLion = (fill: string, ox: number, oy: number) => {
    ctx.save();
    ctx.translate(ox, oy);
    ctx.fillStyle = fill;
    ctx.strokeStyle = fill;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    // Torso
    ctx.beginPath();
    ctx.moveTo(size * 0.44, size * 0.28);
    ctx.quadraticCurveTo(size * 0.58, size * 0.34, size * 0.56, size * 0.56);
    ctx.quadraticCurveTo(size * 0.52, size * 0.68, size * 0.44, size * 0.62);
    ctx.quadraticCurveTo(size * 0.39, size * 0.5, size * 0.44, size * 0.28);
    ctx.fill();

    // Head & mane
    ctx.beginPath();
    ctx.arc(size * 0.46, size * 0.25, size * 0.085, 0, Math.PI * 2);
    ctx.fill();

    // Crowned ear & snout
    ctx.beginPath();
    ctx.arc(size * 0.39, size * 0.26, size * 0.036, 0, Math.PI * 2);
    ctx.fill();

    // Raised forepaws reaching left
    ctx.lineWidth = 14;
    ctx.beginPath();
    ctx.moveTo(size * 0.44, size * 0.36);
    ctx.lineTo(size * 0.3, size * 0.29);
    ctx.lineTo(size * 0.27, size * 0.34);
    ctx.stroke();

    ctx.lineWidth = 13;
    ctx.beginPath();
    ctx.moveTo(size * 0.44, size * 0.44);
    ctx.lineTo(size * 0.28, size * 0.44);
    ctx.stroke();

    // Striding hind legs
    ctx.lineWidth = 16;
    ctx.beginPath();
    ctx.moveTo(size * 0.47, size * 0.59);
    ctx.lineTo(size * 0.34, size * 0.72);
    ctx.lineTo(size * 0.38, size * 0.79);
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(size * 0.52, size * 0.62);
    ctx.lineTo(size * 0.58, size * 0.78);
    ctx.lineTo(size * 0.53, size * 0.81);
    ctx.stroke();

    // Classic sweeping S-curve rampant tail
    ctx.lineWidth = 9;
    ctx.beginPath();
    ctx.moveTo(size * 0.55, size * 0.56);
    ctx.bezierCurveTo(size * 0.72, size * 0.52, size * 0.74, size * 0.34, size * 0.63, size * 0.26);
    ctx.bezierCurveTo(size * 0.6, size * 0.23, size * 0.65, size * 0.2, size * 0.68, size * 0.23);
    ctx.stroke();
    ctx.restore();
  };

  // Cast shadow behind relief, then raised limestone lion body
  drawLion('#6f6450', 4, 5);
  drawLion('#dfd5be', 0, 0);

  const rgba = ctx.getImageData(0, 0, size, size).data;
  const hMap = new Float32Array(size * size);
  for (let i = 0; i < size * size; i++) {
    hMap[i] = (rgba[i * 4] * 0.3 + rgba[i * 4 + 1] * 0.59 + rgba[i * 4 + 2] * 0.11) / 255;
  }
  const bumpData = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const l = hMap[y * size + Math.max(0, x - 1)];
      const r = hMap[y * size + Math.min(size - 1, x + 1)];
      const u = hMap[Math.max(0, y - 1) * size + x];
      const d = hMap[Math.min(size - 1, y + 1) * size + x];
      const dx = (r - l) * 3.8;
      const dy = (d - u) * 3.8;
      const inv = 1 / Math.hypot(-dx, -dy, 1);
      const idx = (y * size + x) * 4;
      bumpData[idx] = Math.round((-dx * inv * 0.5 + 0.5) * 255);
      bumpData[idx + 1] = Math.round((-dy * inv * 0.5 + 0.5) * 255);
      bumpData[idx + 2] = Math.round(inv * 0.5 * 255 + 127.5);
      bumpData[idx + 3] = 255;
    }
  }

  const albedo = RawTexture.CreateRGBATexture(rgba, size, size, scene, true, false, Texture.TRILINEAR_SAMPLINGMODE);
  albedo.gammaSpace = true;
  const bump = RawTexture.CreateRGBATexture(bumpData, size, size, scene, true, false, Texture.TRILINEAR_SAMPLINGMODE);
  bump.gammaSpace = false;
  return { albedo, bump };
}
