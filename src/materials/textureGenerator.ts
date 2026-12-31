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
 * Natural meadow courtyard ground texture: warm golden-olive turf blended with organic loam,
 * fine mineral grit, mossy pockets, and dry fallen straw thatch beneath the 3D grass blades.
 */
export function generateMeadowGroundMaps(scene: Scene, size = 512): PbrMapSet {
  const buf = createBuffers(size);
  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const idx = y * size + x;
      const macro = tileableFbm(u, v, 3, 3, 701);
      const mid = tileableFbm(u, v, 10, 3, 811);
      const micro = tileableFbm(u, v, 28, 2, 919);
      const grit = tileableFbm(u, v, 56, 2, 1187);
      const thatch = Math.abs(tileableFbm(u * 1.6, v * 0.5, 22, 2, 1301) - 0.5);
      const strawMask = smoothRange(0.08, 0.015, thatch) * smoothRange(0.36, 0.72, mid);

      const grassPatch = smoothRange(0.28, 0.74, macro * 0.58 + mid * 0.42);
      const dryPatch = smoothRange(0.54, 0.82, tileableFbm(u, v, 5, 2, 1021));
      const mossPatch = smoothRange(0.62, 0.86, tileableFbm(u, v, 7, 2, 1451)) * (1 - dryPatch * 0.8);
      const pebble = smoothRange(0.79, 0.94, grit) * (1 - grassPatch * 0.65);

      // Rich muted earth/loam exposed pockets with fine gravel speckles
      let sr = 92 + mid * 24 + (micro - 0.5) * 22 + (grit - 0.5) * 18;
      let sg = 79 + mid * 19 + (micro - 0.5) * 18 + (grit - 0.5) * 14;
      let sb = 58 + mid * 13 + (micro - 0.5) * 14 + (grit - 0.5) * 11;
      sr = lerp(sr, 128 + (grit - 0.5) * 16, pebble * 0.65);
      sg = lerp(sg, 119 + (grit - 0.5) * 14, pebble * 0.65);
      sb = lerp(sb, 102 + (grit - 0.5) * 12, pebble * 0.65);

      // Muted natural European olive-meadow turf (avoids oversaturated lawn green)
      let gr = 74 + mid * 26 + (micro - 0.5) * 18;
      let gg = 92 + mid * 28 + (micro - 0.5) * 20;
      let gb = 48 + mid * 15 + (micro - 0.5) * 12;

      // Subtle cool damp moss patches
      gr = lerp(gr, 58 + micro * 16, mossPatch * 0.55);
      gg = lerp(gg, 76 + micro * 20, mossPatch * 0.55);
      gb = lerp(gb, 39 + micro * 10, mossPatch * 0.55);

      // Warm golden-straw thatch & fallen dry blades
      const dryMix = dryPatch * 0.44 + strawMask * 0.4;
      gr = lerp(gr, 126 + (grit - 0.5) * 16, clamp(dryMix, 0, 0.72));
      gg = lerp(gg, 114 + (grit - 0.5) * 14, clamp(dryMix, 0, 0.72));
      gb = lerp(gb, 70 + (grit - 0.5) * 10, clamp(dryMix, 0, 0.72));

      const r = lerp(sr, gr, grassPatch);
      const g = lerp(sg, gg, grassPatch);
      const b = lerp(sb, gb, grassPatch);

      buf.height[idx] =
        0.3 + macro * 0.16 + mid * 0.18 + micro * 0.18 + (grit - 0.5) * 0.1 + pebble * 0.14 + strawMask * 0.06;
      setRgb(buf, idx, r, g, b);
      buf.ao[idx] = clamp(0.68 + micro * 0.24 + (grit - 0.5) * 0.1 - mossPatch * 0.08, 0.48, 1.0);
      buf.roughness[idx] = clamp(0.87 + (1 - micro) * 0.1 - pebble * 0.12, 0.7, 0.98);
      buf.metallic[idx] = 0;
    }
  }
  return finalizeMaps(scene, buf, 3.1);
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
    const rw = 0.86 + blockHash(p, isTimber ? 41 : 17, 73) * 0.28;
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

  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const idx = y * size + x;

      // Subtle organic wobble along board edge (weathered hand-planed seams)
      const edgeWobble = (tileableFbm(u * 2, v * 0.5, 6, 2, isTimber ? 911 : 409) - 0.5) * 0.004;
      const wu = ((u + edgeWobble) % 1 + 1) % 1;
      let pIdx = 0;
      while (pIdx < plankBounds.length - 2 && wu >= plankBounds[pIdx + 1]) pIdx++;
      const p0 = plankBounds[pIdx];
      const p1 = plankBounds[pIdx + 1];
      const pSpan = p1 - p0;
      const pLocal = (wu - p0) / pSpan;

      const pSeed = blockHash(pIdx, isTimber ? 5 : 11, 29);
      const pTint = blockHash(pIdx, isTimber ? 19 : 31, 61);
      const pAge = blockHash(pIdx, isTimber ? 53 : 71, 107);
      const pStep = (blockHash(pIdx, 97, 131) - 0.5) * 0.07;

      // Consistent physical chamfered V-groove width independent of plank width
      const edgeDist = Math.min(pLocal, 1 - pLocal) * pSpan;
      const seamHalf = isTimber ? 0.0028 : 0.0024;
      const seamMask = smoothRange(seamHalf * 0.35, seamHalf + 0.0085, edgeDist);
      const chamferDark = smoothRange(seamHalf, seamHalf + 0.022, edgeDist);

      // Wrap V with per-plank random vertical offset so adjacent planks never share rings/knots
      const pv = (v + pSeed) % 1;
      const macro = tileableFbm(u + pSeed * 0.7, pv, 4, 3, isTimber ? 227 : 173);
      const ringWarp = (tileableFbm(pLocal * 1.4 + pSeed, pv * 0.42, 4, 3, isTimber ? 383 : 277) - 0.5) * 0.42;

      // Natural elliptical knot distorting surrounding grain flow (only on some planks)
      let knot = 0;
      let knotDeflect = 0;
      if (pAge > 0.28) {
        const kv = 0.2 + pSeed * 0.6;
        const ku = 0.28 + blockHash(pIdx, 43, 199) * 0.44;
        const dy = ((pv - kv + 1.5) % 1) - 0.5;
        const dx = pLocal - ku;
        const kDist = Math.hypot(dx * 3.8, dy * 6.4);
        knot = Math.exp(-(kDist * kDist) * 14.0);
        knotDeflect = Math.exp(-(kDist * kDist) * 4.5) * (dx >= 0 ? 1 : -1) * 0.16;
      }

      // Growth rings (cathedral / straight grain blend) + anisotropic fine wood fiber streaks
      const ringFreq = 6.5 + Math.floor(pTint * 5);
      const rCoord = (pLocal - 0.5 + knotDeflect) * ringFreq + ringWarp * 6.0;
      const ringRaw = Math.sin(rCoord * Math.PI * 2) * 0.5 + 0.5;
      const lateWood = Math.pow(ringRaw, 0.75); // crisper dark late-wood growth bands
      const fineFiber = tileableFbm(u * 10.0 + pSeed * 3.1, v * 0.85, 16, 3, isTimber ? 521 : 311);
      const microPore = tileableFbm(u * 18.0 + pTint * 2.7, v * 1.6, 20, 2, 643);

      // Sharp longitudinal drying checks / splits typical of centuries-old castle oak
      const checkNoise = tileableFbm(u * 4.2 + pSeed * 5.0, v * 0.45, 9, 2, isTimber ? 761 : 601);
      const checkBand = Math.abs(checkNoise - 0.5);
      const hasCheck = pAge > 0.35 ? smoothRange(isTimber ? 0.015 : 0.011, 0.0015, checkBand) * seamMask : 0;

      // Subtle hand-hewn adze marks across outdoor heavy structural timbers
      const hew = isTimber
        ? Math.sin((v * 22 + tileableFbm(u * 3, v * 2, 5, 2, 853) * 1.8) * Math.PI * 2) * 0.025
        : 0;

      // Gentle vertical weathering / grime gradient near seams and aged ends
      const weatherPatch = tileableFbm(u * 1.2 + pAge, v * 0.6, 6, 3, isTimber ? 977 : 727);
      const silvering = smoothRange(isTimber ? 0.42 : 0.62, 0.88, weatherPatch) * (isTimber ? 0.52 : 0.24);
      const dampPatch = smoothRange(0.58, 0.86, tileableFbm(u, v * 0.5, 5, 2, 1063)) * (isTimber ? 0.22 : 0.28);

      // Height field for tactile wood grain normal map
      const grainH = lateWood * 0.14 + fineFiber * 0.22 + microPore * 0.1 + hew;
      buf.height[idx] = lerp(
        0.08 + microPore * 0.04,
        0.54 + pStep + grainH - hasCheck * 0.34 - knot * 0.12,
        seamMask,
      );

      // Color palette: distinct rich aged door oak vs sun-bleached exterior structural timber
      const baseLum = isTimber
        ? lerp(86, 126, pTint) * lerp(0.8, 1.12, lateWood * 0.42 + fineFiber * 0.42 + macro * 0.16)
        : lerp(72, 114, pTint) * lerp(0.76, 1.12, lateWood * 0.45 + fineFiber * 0.4 + macro * 0.15);

      let r = baseLum * (isTimber ? 1.09 : 1.14) * lerp(0.94, 1.06, pAge);
      let g = baseLum * (isTimber ? 0.94 : 0.88);
      let b = baseLum * (isTimber ? 0.77 : 0.66) * lerp(1.06, 0.92, pTint);

      // Micro pore contrast
      const poreDelta = (microPore - 0.5) * 18 + (fineFiber - 0.5) * 16;
      r += poreDelta;
      g += poreDelta * 0.9;
      b += poreDelta * 0.78;

      // Pale weathered silver-grey oak patina (authentic outdoor UV aging)
      r = lerp(r, isTimber ? 132 : 114, silvering * 0.52);
      g = lerp(g, isTimber ? 126 : 108, silvering * 0.52);
      b = lerp(b, isTimber ? 114 : 96, silvering * 0.52);

      // Subtle dark damp oxidized wood patches
      r *= 1 - dampPatch * 0.3;
      g *= 1 - dampPatch * 0.28;
      b *= 1 - dampPatch * 0.25;

      // Knot darkening (rich amber-brown center + darker compressed ring rim)
      r = lerp(r, 42, knot * 0.78);
      g = lerp(g, 31, knot * 0.78);
      b = lerp(b, 22, knot * 0.78);

      // Subtle chamfer edge wear darkening along board joints
      const edgeShade = lerp(0.74, 1.0, chamferDark);
      r *= edgeShade;
      g *= edgeShade;
      b *= edgeShade;

      // Deep dark splits & recessed board seams
      r = lerp(r, 26, hasCheck * 0.82);
      g = lerp(g, 20, hasCheck * 0.82);
      b = lerp(b, 15, hasCheck * 0.82);

      r = lerp(28, r, seamMask);
      g = lerp(23, g, seamMask);
      b = lerp(18, b, seamMask);

      setRgb(buf, idx, r, g, b);
      buf.ao[idx] = clamp(
        lerp(0.24, 0.97, seamMask) *
          lerp(0.78, 1.0, chamferDark) *
          (1 - hasCheck * 0.62) *
          (0.86 + fineFiber * 0.14),
        0.2,
        1.0,
      );
      buf.roughness[idx] = clamp(
        lerp(
          0.96,
          (isTimber ? 0.76 : 0.64) +
            (1 - lateWood) * 0.16 +
            (1 - microPore) * 0.08 +
            silvering * 0.08 -
            dampPatch * 0.12,
          seamMask,
        ) + hasCheck * 0.12,
        0.54,
        0.97,
      );
      buf.metallic[idx] = 0;
    }
  }
  return finalizeMaps(scene, buf, isTimber ? 4.0 : 3.6);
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
      const grain = tileableFbm(u * 8.0 + sId * 2.3, v * 0.75, 16, 3, 607);
      const splitNoise = tileableFbm(u * 6.0 + col * 0.37, v * 0.55, 10, 2, 829);
      const edgePx = Math.min(cL, 1 - cL) * cSpan;
      const chip = (grain - 0.5) * 0.004;
      const gapX = smoothRange(0.002, 0.0085 + chip, edgePx);
      const lip = smoothRange(0.0, 0.13 + (grain - 0.5) * 0.04, rL);
      const splitLine = sId > 0.48 ? smoothRange(0.016, 0.002, Math.abs(splitNoise - 0.5)) * gapX : 0;
      const mask = gapX * lip;

      const shade = 0.56 + (1 - rL) * 0.28 + sTilt;
      buf.height[idx] = lerp(
        0.12 + grain * 0.04,
        0.38 + (1 - rL) * 0.34 + sTilt + grain * 0.18 - splitLine * 0.24,
        mask,
      );

      // Silvered-brown weathered cedar/oak shakes
      const lum = lerp(96, 146, sId) * shade * lerp(0.84, 1.12, grain);
      let r = lum * lerp(1.02, 1.1, sTint);
      let g = lum * lerp(0.95, 0.99, sTint);
      let b = lum * lerp(0.86, 0.78, sTint);

      // Subtle lichen & dusty olive moss nestled along bottom overlap lip
      const mossN = tileableFbm(u, v, 8, 3, 449);
      const lipMoss = 1 - smoothRange(0.0, 0.42, rL);
      const moss = smoothRange(0.54, 0.8, mossN + lipMoss * 0.22) * (0.28 + lipMoss * 0.55);
      r = lerp(r, 74 + grain * 18, moss * 0.62);
      g = lerp(g, 88 + grain * 20, moss * 0.62);
      b = lerp(b, 54 + grain * 12, moss * 0.62);

      const lichen = smoothRange(0.76, 0.9, tileableFbm(u, v, 11, 2, 953)) * gapX * 0.36;
      r = lerp(r, 152, lichen);
      g = lerp(g, 154, lichen);
      b = lerp(b, 134, lichen);

      r = lerp(r, 34, splitLine * 0.75);
      g = lerp(g, 28, splitLine * 0.75);
      b = lerp(b, 22, splitLine * 0.75);

      setRgb(buf, idx, lerp(30, r, mask), lerp(26, g, mask), lerp(22, b, mask));
      buf.ao[idx] = clamp(lerp(0.26, 0.96, mask) * (1 - splitLine * 0.5), 0.22, 1.0);
      buf.roughness[idx] = clamp(0.79 + (1 - grain) * 0.16 + moss * 0.08, 0.66, 0.97);
      buf.metallic[idx] = 0;
    }
  }
  return finalizeMaps(scene, buf, 3.9);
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
 * Opaque lightweight grass-blade fiber texture (veins, subtle central midrib, root-to-tip shading).
 * Zero alpha test/blend overdraw so thousands of thin instances stay fast on Intel HD 520!
 */
export function generateGrassBladeMaps(scene: Scene, size = 128): PbrMapSet {
  const buf = createBuffers(size);
  for (let y = 0; y < size; y++) {
    const v = y / (size - 1); // 0 = root base, 1 = sunlit tip
    for (let x = 0; x < size; x++) {
      const u = x / (size - 1);
      const idx = y * size + x;
      const midDist = Math.abs(u - 0.5) * 2;
      const midrib = smoothRange(0.18, 0.0, midDist);
      const veins = Math.sin(u * 22 * Math.PI) * 0.5 + 0.5;
      const fine = tileableFbm(u * 2.0, v * 0.8, 8, 2, 1601);

      const baseToTip = lerp(0.68, 1.02, Math.pow(v, 0.65));
      const tipWarm = smoothRange(0.72, 1.0, v) * 0.14;
      const r = (206 + (veins - 0.5) * 18 + midrib * 18 + tipWarm * 38) * baseToTip * lerp(0.92, 1.06, fine);
      const g = (212 + (veins - 0.5) * 16 + midrib * 18 + tipWarm * 18) * baseToTip * lerp(0.93, 1.06, fine);
      const b = (190 + (veins - 0.5) * 12 + midrib * 8 - tipWarm * 24) * baseToTip * lerp(0.9, 1.05, fine);

      buf.height[idx] = 0.45 + veins * 0.22 + midrib * 0.28 + fine * 0.05;
      setRgb(buf, idx, r, g, b);
      buf.ao[idx] = clamp(lerp(0.64, 1.0, Math.pow(v, 0.55)) * lerp(0.9, 1.0, veins), 0.55, 1.0);
      buf.roughness[idx] = clamp(lerp(0.76, 0.56, v) + (1 - veins) * 0.08, 0.5, 0.86);
      buf.metallic[idx] = 0;
    }
  }
  return finalizeMaps(scene, buf, 1.8, Texture.CLAMP_ADDRESSMODE, Texture.CLAMP_ADDRESSMODE, 4);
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
