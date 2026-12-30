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
 * Natural meadow courtyard ground texture: warm golden-olive turf blended with organic dark soil
 * and dry straw thatch beneath the 3D instanced grass blades.
 */
export function generateMeadowGroundMaps(scene: Scene, size = 512): PbrMapSet {
  const buf = createBuffers(size);
  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const idx = y * size + x;
      const macro = tileableFbm(u, v, 3, 3, 701);
      const mid = tileableFbm(u, v, 9, 2, 811);
      const micro = tileableFbm(u, v, 24, 2, 919);

      const grassPatch = smoothRange(0.28, 0.74, macro * 0.62 + mid * 0.38);
      const dryPatch = smoothRange(0.55, 0.82, tileableFbm(u, v, 5, 2, 1021));

      // Warm dry earth/loam exposed patches matching reference
      const sr = 104 + mid * 24 + (micro - 0.5) * 20;
      const sg = 90 + mid * 20 + (micro - 0.5) * 16;
      const sb = 66 + mid * 14 + (micro - 0.5) * 12;

      // Sunlit European olive-meadow grass ground tone matching reference
      let gr = 88 + mid * 28 + (micro - 0.5) * 18;
      let gg = 110 + mid * 30 + (micro - 0.5) * 20;
      let gb = 52 + mid * 16 + (micro - 0.5) * 12;

      // Warm golden-straw thatch speckles
      gr = lerp(gr, 138, dryPatch * 0.48);
      gg = lerp(gg, 126, dryPatch * 0.48);
      gb = lerp(gb, 78, dryPatch * 0.48);

      const r = lerp(sr, gr, grassPatch);
      const g = lerp(sg, gg, grassPatch);
      const b = lerp(sb, gb, grassPatch);

      buf.height[idx] = 0.35 + macro * 0.2 + mid * 0.16 + micro * 0.18;
      setRgb(buf, idx, r, g, b);
      buf.ao[idx] = clamp(0.76 + micro * 0.22, 0.56, 1.0);
      buf.roughness[idx] = clamp(0.89 + (1 - micro) * 0.09, 0.72, 0.98);
      buf.metallic[idx] = 0;
    }
  }
  return finalizeMaps(scene, buf, 2.5);
}

/**
 * Aged weathered oak planks for gatehouse double doors, arched tower doors, and well bucket staves.
 */
export function generateOakWoodMaps(scene: Scene, size = 512, plankCount = 6): PbrMapSet {
  const buf = createBuffers(size);
  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const idx = y * size + x;
      const plankF = u * plankCount;
      const pIdx = Math.floor(plankF);
      const pLocal = plankF - pIdx;
      const pSeed = blockHash(pIdx, 11, 29);
      const pTint = blockHash(pIdx, 31, 61);

      const seamMask = smoothRange(0.014, 0.06, Math.min(pLocal, 1 - pLocal));
      const warp = tileableFbm(u + pSeed, v * 0.45, 4, 2, 173) * 0.2;
      const grain = Math.sin((pLocal * 8 + warp * 10) * Math.PI * 2) * 0.5 + 0.5;
      const fine = tileableFbm(u * 4, v * 0.6, 10, 2, 311);
      const knotDist = Math.hypot((pLocal - 0.5) * 4.2, (v - 0.25 - pSeed * 0.5) * 5.2);
      const knot = Math.exp(-(knotDist * knotDist) * 7);

      buf.height[idx] = lerp(0.16, 0.54 + grain * 0.12 + fine * 0.14 - knot * 0.09, seamMask);
      const lum = lerp(92, 128, pTint) * lerp(0.82, 1.12, grain * 0.45 + fine * 0.55);
      const r = lerp(52, lum * 1.1, seamMask) * (1 - knot * 0.26);
      const g = lerp(42, lum * 0.9, seamMask) * (1 - knot * 0.26);
      const b = lerp(34, lum * 0.72, seamMask) * (1 - knot * 0.26);

      setRgb(buf, idx, r, g, b);
      buf.ao[idx] = clamp(lerp(0.45, 0.96, seamMask), 0.36, 1.0);
      buf.roughness[idx] = clamp(lerp(0.94, 0.74 + (1 - grain) * 0.14, seamMask), 0.6, 0.96);
      buf.metallic[idx] = 0;
    }
  }
  return finalizeMaps(scene, buf, 2.8);
}

/**
 * Weathered silver-brown oak/cedar roof shakes for the central well gable roof.
 */
export function generateRoofShingleMaps(scene: Scene, size = 512): PbrMapSet {
  const buf = createBuffers(size);
  const rows = 8;
  const cols = 7;
  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const idx = y * size + x;
      const rF = v * rows;
      const row = Math.floor(rF);
      const rL = rF - row;
      const cF = (u + (row % 2) * 0.5) * cols;
      const col = Math.floor(cF);
      const cL = cF - col;

      const sId = blockHash(col, row, 521);
      const fine = tileableFbm(u * 2, v * 0.5, 14, 2, 607);
      const gapX = smoothRange(0.02, 0.08, Math.min(cL, 1 - cL));
      const lip = smoothRange(0.0, 0.16, rL);
      const shade = 0.54 + (1 - rL) * 0.26;
      const mask = gapX * lip;

      buf.height[idx] = lerp(0.18, 0.44 + (1 - rL) * 0.32 + fine * 0.12, mask);
      const lum = lerp(118, 160, sId) * shade * lerp(0.88, 1.1, fine);
      let r = lum * 1.06;
      let g = lum * 0.95;
      let b = lum * 0.8;
      if (sId > 0.76) {
        r = lerp(r, 108, 0.26);
        g = lerp(g, 114, 0.26);
        b = lerp(b, 80, 0.26);
      }
      setRgb(buf, idx, lerp(44, r, mask), lerp(38, g, mask), lerp(32, b, mask));
      buf.ao[idx] = clamp(lerp(0.38, 0.95, mask), 0.32, 1.0);
      buf.roughness[idx] = clamp(0.84 + (1 - fine) * 0.12, 0.68, 0.97);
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
 * Twisted hemp rope maps.
 */
export function generateRopeMaps(scene: Scene, size = 128): PbrMapSet {
  const buf = createBuffers(size);
  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const idx = y * size + x;
      const strand = Math.sin((u * 5 + v * 12) * Math.PI * 2) * 0.5 + 0.5;
      const fiber = tileableFbm(u, v * 2, 16, 2, 111);
      buf.height[idx] = 0.34 + strand * 0.46 + fiber * 0.14;
      const lum = lerp(112, 166, strand) * lerp(0.86, 1.1, fiber);
      setRgb(buf, idx, lum * 1.12, lum * 0.96, lum * 0.68);
      buf.ao[idx] = clamp(0.5 + strand * 0.5, 0.36, 1.0);
      buf.roughness[idx] = 0.94;
      buf.metallic[idx] = 0;
    }
  }
  return finalizeMaps(scene, buf, 3.0);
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

/** Botanical normal-mapped ivy & shrub leaf spray card texture. */
export function generateLeafCardTexture(scene: Scene, size = 256): { albedo: RawTexture; bump: RawTexture } {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, size, size);

  ctx.strokeStyle = 'rgb(62, 74, 42)';
  ctx.lineWidth = 4;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(size * 0.5, size * 0.96);
  ctx.bezierCurveTo(size * 0.42, size * 0.68, size * 0.58, size * 0.36, size * 0.48, size * 0.08);
  ctx.stroke();

  const drawLeaf = (cx: number, cy: number, ang: number, sc: number, tone: number) => {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(ang);
    ctx.scale(sc, sc);
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(-16, -8);
    ctx.lineTo(-22, -26);
    ctx.lineTo(-8, -22);
    ctx.lineTo(0, -40);
    ctx.lineTo(8, -22);
    ctx.lineTo(22, -26);
    ctx.lineTo(16, -8);
    ctx.closePath();
    const g = ctx.createLinearGradient(0, 0, 0, -40);
    g.addColorStop(0, `rgb(${Math.round(48 + tone * 14)}, ${Math.round(70 + tone * 20)}, ${Math.round(32 + tone * 8)})`);
    g.addColorStop(1, `rgb(${Math.round(80 + tone * 24)}, ${Math.round(108 + tone * 26)}, ${Math.round(46 + tone * 10)})`);
    ctx.fillStyle = g;
    ctx.fill();
    ctx.restore();
  };

  let s = 1337;
  const rnd = () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
  for (let i = 0; i < 36; i++) {
    const t = i / 35;
    const ly = size * (0.9 - t * 0.8);
    const lx = size * (0.5 + (rnd() - 0.5) * (0.52 - t * 0.2));
    drawLeaf(lx, ly, (rnd() - 0.5) * 1.9, 0.72 + rnd() * 0.65, rnd());
  }

  const rgba = ctx.getImageData(0, 0, size, size).data;
  const bumpData = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const idx = (y * size + x) * 4;
      const aL = x > 0 ? rgba[idx - 1] : 0;
      const aR = x < size - 1 ? rgba[idx + 7] : 0;
      const aU = y > 0 ? rgba[idx - size * 4 + 3] : 0;
      const aD = y < size - 1 ? rgba[idx + size * 4 + 3] : 0;
      const dx = (aR - aL) / 255;
      const dy = (aD - aU) / 255;
      bumpData[idx] = Math.round((-dx * 0.5 + 0.5) * 255);
      bumpData[idx + 1] = Math.round((-dy * 0.5 + 0.5) * 255);
      bumpData[idx + 2] = 225;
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
