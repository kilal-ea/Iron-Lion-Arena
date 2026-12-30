/** Deterministic Mulberry32 PRNG for reproducible geometry, placement, and PBR maps. */
export function createRng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hash2D(ix: number, iy: number, seed: number): number {
  let h = Math.imul(ix, 374761393) + Math.imul(iy, 668265263) + Math.imul(seed, 1442695041);
  h = (h ^ (h >>> 13)) >>> 0;
  h = Math.imul(h, 1274126177) >>> 0;
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

function smoothstep(t: number): number {
  return t * t * (3 - 2 * t);
}

/** Seamless tileable 2D value noise over period [0, period). */
export function tileableNoise2D(
  x: number,
  y: number,
  periodX: number,
  periodY: number,
  seed: number,
): number {
  const px = Math.max(1, Math.round(periodX));
  const py = Math.max(1, Math.round(periodY));
  const fx = ((x % px) + px) % px;
  const fy = ((y % py) + py) % py;
  const x0 = Math.floor(fx);
  const y0 = Math.floor(fy);
  const x1 = (x0 + 1) % px;
  const y1 = (y0 + 1) % py;
  const sx = smoothstep(fx - x0);
  const sy = smoothstep(fy - y0);

  const n00 = hash2D(x0, y0, seed);
  const n10 = hash2D(x1, y0, seed);
  const n01 = hash2D(x0, y1, seed);
  const n11 = hash2D(x1, y1, seed);

  const nx0 = n00 + (n10 - n00) * sx;
  const nx1 = n01 + (n11 - n01) * sx;
  return nx0 + (nx1 - nx0) * sy;
}

/** Multi-octave tileable FBM noise returning [0, 1]. */
export function tileableFbm(
  u: number,
  v: number,
  baseFreq: number,
  octaves: number,
  seed: number,
): number {
  let value = 0;
  let amplitude = 0.5;
  let freq = baseFreq;
  let norm = 0;
  for (let i = 0; i < octaves; i++) {
    value += tileableNoise2D(u * freq, v * freq, freq, freq, seed + i * 97) * amplitude;
    norm += amplitude;
    amplitude *= 0.5;
    freq *= 2;
  }
  return value / norm;
}

/** Non-tileable 2D FBM noise for terrain/world-space placement. */
export function fbm2D(x: number, y: number, octaves = 4, seed = 17): number {
  let value = 0;
  let amplitude = 0.5;
  let freq = 1;
  let norm = 0;
  for (let i = 0; i < octaves; i++) {
    const fx = x * freq;
    const fy = y * freq;
    const x0 = Math.floor(fx);
    const y0 = Math.floor(fy);
    const sx = smoothstep(fx - x0);
    const sy = smoothstep(fy - y0);
    const n00 = hash2D(x0, y0, seed + i * 131);
    const n10 = hash2D(x0 + 1, y0, seed + i * 131);
    const n01 = hash2D(x0, y0 + 1, seed + i * 131);
    const n11 = hash2D(x0 + 1, y0 + 1, seed + i * 131);
    const nx0 = n00 + (n10 - n00) * sx;
    const nx1 = n01 + (n11 - n01) * sx;
    value += (nx0 + (nx1 - nx0) * sy) * amplitude;
    norm += amplitude;
    amplitude *= 0.5;
    freq *= 2;
  }
  return value / norm;
}

/** Tileable Voronoi cellular noise returning distance to nearest edge and cell id [0,1]. */
export function tileableVoronoi(
  u: number,
  v: number,
  cellsX: number,
  cellsY: number,
  jitter: number,
  seed: number,
): { edge: number; f1: number; cellId: number; cellTint: number } {
  const sx = u * cellsX;
  const sy = v * cellsY;
  const ix = Math.floor(sx);
  const iy = Math.floor(sy);

  let f1 = 10;
  let f2 = 10;
  let bestId = 0;
  let bestTint = 0.5;

  for (let dy = -1; dy <= 1; dy++) {
    for (let dx = -1; dx <= 1; dx++) {
      const cx = ((ix + dx) % cellsX + cellsX) % cellsX;
      const cy = ((iy + dy) % cellsY + cellsY) % cellsY;
      const ox = (hash2D(cx, cy, seed) - 0.5) * jitter;
      const oy = (hash2D(cx, cy, seed + 59) - 0.5) * jitter;
      const px = ix + dx + 0.5 + ox;
      const py = iy + dy + 0.5 + oy;
      const d = Math.hypot(px - sx, py - sy);
      if (d < f1) {
        f2 = f1;
        f1 = d;
        bestId = hash2D(cx, cy, seed + 173);
        bestTint = hash2D(cx, cy, seed + 311);
      } else if (d < f2) {
        f2 = d;
      }
    }
  }
  return { edge: f2 - f1, f1, cellId: bestId, cellTint: bestTint };
}

export function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

export function smoothRange(edge0: number, edge1: number, x: number): number {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}
