import { clamp, lerp, smoothRange, tileableFbm, tileableVoronoi } from './noise';

export interface RawPbrBuffers {
  size: number;
  albedo: Uint8Array;
  normal: Uint8Array;
  orm: Uint8Array;
}

export type ProceduralMapKey =
  | 'ashlarStone'
  | 'carvedStone'
  | 'arenaFloor'
  | 'oakDoor'
  | 'oakTimber'
  | 'roofShingles'
  | 'forgedIron'
  | 'hempRope'
  | 'moss'
  | 'outerTerrain'
  | 'waterRipple'
  | 'contactAo';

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
    roughness: new Float32Array(n).fill(0.85),
    metallic: new Float32Array(n).fill(0),
  };
}

function bakeNormalsAndOrm(buf: TextureBuffers, normalStrength: number): RawPbrBuffers {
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
      const invLen = 1 / Math.hypot(-dx, -dy, 1.0);

      normalData[p4] = Math.round((-dx * invLen * 0.5 + 0.5) * 255);
      normalData[p4 + 1] = Math.round((-dy * invLen * 0.5 + 0.5) * 255);
      normalData[p4 + 2] = Math.round((invLen * 0.5 + 0.5) * 255);
      normalData[p4 + 3] = 255;

      ormData[p4] = Math.round(clamp(buf.ao[idx], 0, 1) * 255);
      ormData[p4 + 1] = Math.round(clamp(buf.roughness[idx], 0.04, 1) * 255);
      ormData[p4 + 2] = Math.round(clamp(buf.metallic[idx], 0, 1) * 255);
      ormData[p4 + 3] = 255;
    }
  }

  return { size, albedo: buf.albedo, normal: normalData, orm: ormData };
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

export function buildAshlarStoneBuffers(size = 1024): RawPbrBuffers {
  const buf = createBuffers(size);
  const rows = 10;
  const colsPerRow = 5;

  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const idx = y * size + x;

      const macroNoise = tileableFbm(u, v, 4, 4, 11);
      const microNoise = tileableFbm(u, v, 32, 3, 29);
      const crackNoise = tileableFbm(u, v, 14, 3, 67);
      const warpU = (tileableFbm(u, v, 8, 2, 101) - 0.5) * 0.012;
      const warpV = (tileableFbm(u, v, 8, 2, 151) - 0.5) * 0.008;

      const wy = (((v + warpV) % 1) + 1) % 1;
      const rowFloat = wy * rows;
      const row = Math.floor(rowFloat);
      const rowLocal = rowFloat - row;

      const rowOffset = (row % 2 === 0 ? 0.0 : 0.47) + (blockHash(row, 19, 77) - 0.5) * 0.14;
      const cols = row % 3 === 0 ? colsPerRow + 1 : colsPerRow;
      const wx = (((u + warpU + rowOffset) % 1) + 1) % 1;
      const colFloat = wx * cols;
      const col = Math.floor(colFloat);
      const colLocal = colFloat - col;

      const bId = blockHash(col, row, 43);
      const bTint = blockHash(col, row, 97);
      const bErode = blockHash(col, row, 211);

      const mortarY = 0.055 + bErode * 0.018;
      const mortarX = 0.028 + bId * 0.01;
      const edgeDistY = Math.min(rowLocal, 1 - rowLocal);
      const edgeDistX = Math.min(colLocal, 1 - colLocal);

      const chip = Math.max(0, microNoise - 0.6) * 0.06;
      const yMask = smoothRange(mortarY * 0.5, mortarY + 0.08 + chip, edgeDistY);
      const xMask = smoothRange(mortarX * 0.5, mortarX + 0.05 + chip * 0.6, edgeDistX);
      const blockMask = yMask * xMask;

      const crackLine = Math.abs(crackNoise - 0.5);
      const hasCrack = bId > 0.68 ? smoothRange(0.018, 0.002, crackLine) * blockMask : 0;

      const blockTilt =
        (bTint - 0.5) * 0.08 * (colLocal - 0.5) + (bId - 0.5) * 0.06 * (rowLocal - 0.5);
      const blockPop = 0.52 + bId * 0.24;
      const pit = microNoise * 0.18 + macroNoise * 0.12;
      buf.height[idx] = lerp(0.18 + microNoise * 0.06, blockPop + blockTilt + pit - hasCrack * 0.26, blockMask);

      const warm = lerp(0.86, 1.12, bTint);
      const baseLum = lerp(118, 152, bId) * lerp(0.84, 1.09, macroNoise);
      let r = baseLum * warm * 1.02;
      let g = baseLum * lerp(0.96, 1.0, bTint) * 0.99;
      let b = baseLum * lerp(1.06, 0.88, bTint) * 0.91;

      const speckle = (microNoise - 0.5) * 28;
      r += speckle;
      g += speckle * 0.97;
      b += speckle * 0.92;

      const lichenN = tileableFbm(u, v, 10, 3, 277);
      const lichen = smoothRange(0.69, 0.82, lichenN) * blockMask * (bErode > 0.45 ? 0.55 : 0.18);
      r = lerp(r, 158, lichen);
      g = lerp(g, 156, lichen);
      b = lerp(b, 132, lichen);

      const mr = 78 + macroNoise * 20;
      const mg = 74 + macroNoise * 18;
      const mb = 65 + macroNoise * 16;
      r = lerp(mr, r, blockMask);
      g = lerp(mg, g, blockMask);
      b = lerp(mb, b, blockMask);

      const mossNoise = tileableFbm(u, v, 7, 3, 419);
      const jointBias = 1 - smoothRange(0.0, 0.48, blockMask);
      const moss = clamp(smoothRange(0.46, 0.72, mossNoise + jointBias * 0.25) * (jointBias * 0.85 + 0.12), 0, 1);
      r = lerp(r, 56 + microNoise * 18, moss * 0.75);
      g = lerp(g, 74 + microNoise * 22, moss * 0.75);
      b = lerp(b, 40 + microNoise * 12, moss * 0.75);

      r = lerp(r, 44, hasCrack * 0.7);
      g = lerp(g, 42, hasCrack * 0.7);
      b = lerp(b, 38, hasCrack * 0.7);

      setRgb(buf, idx, r, g, b);
      buf.ao[idx] = clamp(lerp(0.32, 1.0, blockMask) * (1 - hasCrack * 0.55) * lerp(0.86, 1.0, microNoise), 0.2, 1.0);
      buf.roughness[idx] = clamp(lerp(0.95, 0.76 + (1 - microNoise) * 0.14 - lichen * 0.06, blockMask) + moss * 0.12, 0.55, 0.98);
      buf.metallic[idx] = 0;
    }
  }

  return bakeNormalsAndOrm(buf, 4.2);
}

export function buildCarvedStoneBuffers(size = 512): RawPbrBuffers {
  const buf = createBuffers(size);
  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const idx = y * size + x;
      const macro = tileableFbm(u, v, 5, 4, 307);
      const grain = tileableFbm(u, v, 24, 3, 503);
      const chisel =
        Math.sin((u * 48 + macro * 2.5) * Math.PI * 2) * 0.025 +
        Math.sin((v * 20 + grain * 1.2) * Math.PI * 2) * 0.015;
      buf.height[idx] = 0.5 + macro * 0.24 + grain * 0.16 + chisel;

      const base = lerp(136, 174, macro) + (grain - 0.5) * 20;
      let r = base * 1.05;
      let g = base * 0.99;
      let b = base * 0.89;

      const streak = tileableFbm(u, v * 0.35, 6, 3, 613);
      const stain = smoothRange(0.58, 0.85, streak) * 0.24;
      r *= 1 - stain;
      g *= 1 - stain * 0.92;
      b *= 1 - stain * 1.05;

      setRgb(buf, idx, r, g, b);
      buf.ao[idx] = clamp(0.84 + grain * 0.16 - stain * 0.25, 0.55, 1.0);
      buf.roughness[idx] = clamp(0.7 + (1 - grain) * 0.16 + stain * 0.12, 0.55, 0.94);
      buf.metallic[idx] = 0;
    }
  }
  return bakeNormalsAndOrm(buf, 2.4);
}

export function buildArenaFloorBuffers(size = 1024): RawPbrBuffers {
  const buf = createBuffers(size);
  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const idx = y * size + x;

      const warpU = (tileableFbm(u, v, 7, 3, 811) - 0.5) * 0.022;
      const warpV = (tileableFbm(u, v, 7, 3, 919) - 0.5) * 0.022;
      const wu = (((u + warpU) % 1) + 1) % 1;
      const wv = (((v + warpV) % 1) + 1) % 1;

      const vor = tileableVoronoi(wu, wv, 9, 9, 0.82, 331);
      const macro = tileableFbm(u, v, 4, 4, 401);
      const micro = tileableFbm(u, v, 28, 3, 557);
      const soilMaskNoise = tileableFbm(u, v, 3, 4, 677);

      const dirtPatch = smoothRange(0.57, 0.78, soilMaskNoise);
      const gap = 0.068 + (micro - 0.5) * 0.018;
      const stoneMask = smoothRange(gap * 0.5, gap + 0.08, vor.edge) * (1 - dirtPatch * 0.88);

      buf.height[idx] = lerp(
        0.16 + micro * 0.09 + macro * 0.06,
        0.54 + vor.cellId * 0.22 + micro * 0.14 - (1 - stoneMask) * 0.05,
        stoneMask,
      );

      const tint = vor.cellTint;
      const base = lerp(102, 146, vor.cellId) * lerp(0.84, 1.12, macro) + (micro - 0.5) * 24;
      const sr = base * lerp(0.95, 1.11, tint);
      const sg = base * lerp(0.97, 1.0, tint);
      const sb = base * lerp(1.03, 0.84, tint);

      const dr = (86 + macro * 28 + (micro - 0.5) * 22) * 1.05;
      const dg = 74 + macro * 22 + (micro - 0.5) * 18;
      const db = 58 + macro * 16 + (micro - 0.5) * 14;

      let r = lerp(dr, sr, stoneMask);
      let g = lerp(dg, sg, stoneMask);
      let b = lerp(db, sb, stoneMask);

      const mossN = tileableFbm(u, v, 8, 3, 743);
      const seam = clamp((1 - stoneMask) * (1 - dirtPatch * 0.65), 0, 1);
      const moss = smoothRange(0.45, 0.72, mossN) * seam * 0.78;
      r = lerp(r, 58 + micro * 16, moss);
      g = lerp(g, 79 + micro * 20, moss);
      b = lerp(b, 42 + micro * 12, moss);

      setRgb(buf, idx, r, g, b);
      buf.ao[idx] = clamp(lerp(0.38, 1.0, stoneMask) * lerp(0.84, 1.0, micro), 0.25, 1.0);
      buf.roughness[idx] = clamp(
        lerp(0.94, 0.62 + (1 - micro) * 0.18 + vor.cellTint * 0.08, stoneMask) + moss * 0.06,
        0.48,
        0.98,
      );
      buf.metallic[idx] = 0;
    }
  }
  return bakeNormalsAndOrm(buf, 4.0);
}

export function buildOakWoodBuffers(size = 512, plankCount = 6): RawPbrBuffers {
  const buf = createBuffers(size);
  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const idx = y * size + x;

      const plankFloat = u * plankCount;
      const plankIdx = Math.floor(plankFloat);
      const plankLocal = plankFloat - plankIdx;
      const plankSeed = blockHash(plankIdx, 7, 19);
      const plankTint = blockHash(plankIdx, 23, 53);

      const seamDist = Math.min(plankLocal, 1 - plankLocal);
      const seamMask = smoothRange(0.012, 0.055, seamDist);

      const warp = tileableFbm(u + plankSeed, v * 0.45, 5, 3, 211) * 0.22;
      const ring = Math.sin((plankLocal * 7 + warp * 9) * Math.PI * 2) * 0.5 + 0.5;
      const fine = tileableFbm(u * 4, v * 0.6, 12, 3, 389);
      const knotDist = Math.hypot((plankLocal - 0.5) * 4, (v - 0.25 - plankSeed * 0.5) * 5);
      const knot = Math.exp(-(knotDist * knotDist) * 6);

      buf.height[idx] = lerp(0.12, 0.52 + ring * 0.14 + fine * 0.16 - knot * 0.1, seamMask);

      const base = lerp(66, 98, plankTint) * lerp(0.76, 1.12, ring * 0.5 + fine * 0.5);
      let r = base * 1.18;
      let g = base * 0.88;
      let b = base * 0.61;

      r = lerp(34, r, seamMask) * (1 - knot * 0.35);
      g = lerp(26, g, seamMask) * (1 - knot * 0.35);
      b = lerp(19, b, seamMask) * (1 - knot * 0.35);

      setRgb(buf, idx, r, g, b);
      buf.ao[idx] = clamp(lerp(0.28, 0.96, seamMask) * (0.85 + ring * 0.15), 0.22, 1.0);
      buf.roughness[idx] = clamp(lerp(0.95, 0.68 + (1 - ring) * 0.18 + fine * 0.08, seamMask), 0.56, 0.96);
      buf.metallic[idx] = 0;
    }
  }
  return bakeNormalsAndOrm(buf, 3.2);
}

export function buildRoofShingleBuffers(size = 512): RawPbrBuffers {
  const buf = createBuffers(size);
  const rows = 9;
  const cols = 8;
  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const idx = y * size + x;
      const rowF = v * rows;
      const row = Math.floor(rowF);
      const ry = rowF - row;
      const stagger = row % 2 === 0 ? 0 : 0.5;
      const colF = (((u * cols + stagger) % cols) + cols) % cols;
      const col = Math.floor(colF);
      const rx = colF - col;

      const id = blockHash(col, row, 107);
      const grain = tileableFbm(u * 4, v * 0.8, 12, 3, 223);
      const edgeX = smoothRange(0.02, 0.075, Math.min(rx, 1 - rx));
      const lipY = smoothRange(0.0, 0.14, ry);

      buf.height[idx] = (0.28 + (1 - ry) * 0.42 + id * 0.14 + grain * 0.1) * edgeX * lerp(0.55, 1.0, lipY);

      const base = lerp(52, 84, id) * lerp(0.75, 1.12, grain);
      let r = base * 1.14;
      let g = base * 0.92;
      let b = base * 0.72;

      const mossN = tileableFbm(u, v, 8, 3, 449);
      const moss = smoothRange(0.56, 0.79, mossN) * (0.35 + (1 - lipY) * 0.45);
      r = lerp(r, 56, moss * 0.68);
      g = lerp(g, 74, moss * 0.68);
      b = lerp(b, 39, moss * 0.68);

      const shadow = lerp(0.35, 1.0, edgeX) * lerp(0.48, 1.0, lipY);
      setRgb(buf, idx, r * shadow, g * shadow, b * shadow);
      buf.ao[idx] = clamp(shadow * 0.95, 0.25, 1.0);
      buf.roughness[idx] = clamp(0.76 + (1 - grain) * 0.16 + moss * 0.1, 0.64, 0.97);
      buf.metallic[idx] = 0;
    }
  }
  return bakeNormalsAndOrm(buf, 3.8);
}

export function buildForgedIronBuffers(size = 512): RawPbrBuffers {
  const buf = createBuffers(size);
  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const idx = y * size + x;
      const hammer = tileableVoronoi(u, v, 14, 14, 0.75, 601);
      const pit = tileableFbm(u, v, 24, 3, 709);
      const rustN = tileableFbm(u, v, 6, 4, 829);
      const rust = smoothRange(0.62, 0.82, rustN);

      buf.height[idx] = 0.55 - hammer.f1 * 0.16 + pit * 0.12 - rust * 0.08;

      let r = lerp(42, 68, pit);
      let g = lerp(43, 66, pit);
      let b = lerp(46, 70, pit);

      r = lerp(r, 98, rust * 0.75);
      g = lerp(g, 52, rust * 0.75);
      b = lerp(b, 32, rust * 0.75);

      setRgb(buf, idx, r, g, b);
      buf.ao[idx] = clamp(0.78 + (1 - hammer.f1) * 0.22 - rust * 0.2, 0.48, 1.0);
      buf.roughness[idx] = clamp(lerp(0.36 + pit * 0.22, 0.86, rust), 0.28, 0.92);
      buf.metallic[idx] = clamp(lerp(0.9, 0.12, rust), 0.0, 0.96);
    }
  }
  return bakeNormalsAndOrm(buf, 2.2);
}

export function buildRopeBuffers(size = 256): RawPbrBuffers {
  const buf = createBuffers(size);
  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const idx = y * size + x;
      const strand = Math.sin((u * 4 + v * 12) * Math.PI * 2) * 0.5 + 0.5;
      const fiber = tileableFbm(u * 2, v * 8, 16, 2, 137);
      buf.height[idx] = strand * 0.7 + fiber * 0.3;

      const base = lerp(110, 166, strand) * lerp(0.84, 1.12, fiber);
      setRgb(buf, idx, base * 1.08, base * 0.92, base * 0.65);
      buf.ao[idx] = clamp(0.45 + strand * 0.55, 0.35, 1.0);
      buf.roughness[idx] = clamp(0.88 + (1 - fiber) * 0.1, 0.8, 0.98);
      buf.metallic[idx] = 0;
    }
  }
  return bakeNormalsAndOrm(buf, 3.4);
}

export function buildMossBuffers(size = 256): RawPbrBuffers {
  const buf = createBuffers(size);
  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const idx = y * size + x;
      const clump = tileableFbm(u, v, 8, 4, 911);
      const fuzzy = tileableFbm(u, v, 28, 3, 971);
      buf.height[idx] = clump * 0.55 + fuzzy * 0.45;
      setRgb(
        buf,
        idx,
        lerp(42, 74, clump) + (fuzzy - 0.5) * 18,
        lerp(62, 108, clump) + (fuzzy - 0.5) * 24,
        lerp(26, 48, clump) + (fuzzy - 0.5) * 12,
      );
      buf.ao[idx] = clamp(0.48 + clump * 0.52, 0.35, 1.0);
      buf.roughness[idx] = 0.94;
      buf.metallic[idx] = 0;
    }
  }
  return bakeNormalsAndOrm(buf, 3.0);
}

export function buildOuterTerrainBuffers(size = 512): RawPbrBuffers {
  const buf = createBuffers(size);
  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const idx = y * size + x;
      const macro = tileableFbm(u, v, 5, 4, 1013);
      const fine = tileableFbm(u, v, 20, 3, 1087);
      const rock = smoothRange(0.62, 0.85, macro);
      buf.height[idx] = macro * 0.65 + fine * 0.35;

      const gr = lerp(74, 102, fine);
      const gg = lerp(84, 106, macro);
      const gb = lerp(52, 66, fine);

      const rr = lerp(104, 130, fine);
      const rg = lerp(99, 120, fine);
      const rb = lerp(88, 104, fine);

      setRgb(buf, idx, lerp(gr, rr, rock), lerp(gg, rg, rock), lerp(gb, rb, rock));
      buf.ao[idx] = clamp(0.75 + fine * 0.25, 0.6, 1.0);
      buf.roughness[idx] = clamp(0.88 + (1 - fine) * 0.1, 0.82, 0.98);
      buf.metallic[idx] = 0;
    }
  }
  return bakeNormalsAndOrm(buf, 2.6);
}

export function buildWaterRippleBuffer(size = 256): Uint8Array {
  const height = new Float32Array(size * size);
  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const r1 = Math.sin(Math.hypot(u - 0.5, v - 0.5) * 8 * Math.PI * 2) * 0.25;
      const n = tileableFbm(u, v, 6, 3, 1201) * 0.75;
      height[y * size + x] = r1 + n;
    }
  }
  const data = new Uint8Array(size * size * 4);
  const hAt = (x: number, y: number) =>
    height[(((y % size) + size) % size) * size + (((x % size) + size) % size)];
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = (hAt(x + 1, y) - hAt(x - 1, y)) * 1.4;
      const dy = (hAt(x, y + 1) - hAt(x, y - 1)) * 1.4;
      const inv = 1 / Math.hypot(-dx, -dy, 1);
      const p4 = (y * size + x) * 4;
      data[p4] = Math.round((-dx * inv * 0.5 + 0.5) * 255);
      data[p4 + 1] = Math.round((-dy * inv * 0.5 + 0.5) * 255);
      data[p4 + 2] = Math.round((inv * 0.5 + 0.5) * 255);
      data[p4 + 3] = 255;
    }
  }
  return data;
}

export function buildContactAoBuffer(size = 128): Uint8Array {
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    const dy = (y / (size - 1)) * 2 - 1;
    for (let x = 0; x < size; x++) {
      const dx = (x / (size - 1)) * 2 - 1;
      const d = Math.hypot(dx, dy);
      const alpha = Math.pow(clamp(1 - d, 0, 1), 1.85) * 0.55;
      const p4 = (y * size + x) * 4;
      data[p4] = 8;
      data[p4 + 1] = 10;
      data[p4 + 2] = 12;
      data[p4 + 3] = Math.round(alpha * 255);
    }
  }
  return data;
}

export function generateProceduralMapByKey(
  key: ProceduralMapKey,
): { pbr?: RawPbrBuffers; single?: Uint8Array; size: number } {
  switch (key) {
    case 'ashlarStone':
      return { pbr: buildAshlarStoneBuffers(1024), size: 1024 };
    case 'carvedStone':
      return { pbr: buildCarvedStoneBuffers(512), size: 512 };
    case 'arenaFloor':
      return { pbr: buildArenaFloorBuffers(1024), size: 1024 };
    case 'oakDoor':
      return { pbr: buildOakWoodBuffers(512, 6), size: 512 };
    case 'oakTimber':
      return { pbr: buildOakWoodBuffers(512, 2), size: 512 };
    case 'roofShingles':
      return { pbr: buildRoofShingleBuffers(512), size: 512 };
    case 'forgedIron':
      return { pbr: buildForgedIronBuffers(512), size: 512 };
    case 'hempRope':
      return { pbr: buildRopeBuffers(256), size: 256 };
    case 'moss':
      return { pbr: buildMossBuffers(256), size: 256 };
    case 'outerTerrain':
      return { pbr: buildOuterTerrainBuffers(512), size: 512 };
    case 'waterRipple':
      return { single: buildWaterRippleBuffer(256), size: 256 };
    case 'contactAo':
      return { single: buildContactAoBuffer(128), size: 128 };
  }
}
