import {
  Color3,
  Constants,
  Mesh,
  MeshBuilder,
  RawCubeTexture,
  RawTexture,
  StandardMaterial,
  Texture,
  Vector3,
  type Scene,
} from '@babylonjs/core';
import type { LightingPreset } from '../engine/types';
import { clamp, fbm2D, lerp } from '../materials/noise';

export interface SkyPalette {
  zenith: [number, number, number];
  midSky: [number, number, number];
  horizon: [number, number, number];
  groundBounce: [number, number, number];
  sunColor: [number, number, number];
  cloudLit: [number, number, number];
  cloudShadow: [number, number, number];
  /** Normalized direction pointing FROM courtyard TOWARD the sun */
  sunDir: Vector3;
  fogColor: Color3;
  fogDensity: number;
  cloudDensity: number;
  envIntensity: number;
}

export const SKY_PALETTES: Record<LightingPreset, SkyPalette> = {
  afternoon: {
    zenith: [110, 158, 212],
    midSky: [162, 198, 232],
    horizon: [216, 230, 242],
    groundBounce: [116, 118, 92],
    sunColor: [255, 242, 216],
    cloudLit: [250, 251, 252],
    cloudShadow: [188, 204, 222],
    // Diagonal warm afternoon sunlight hitting the South Gatehouse (+Z face) and left/East wall (-X face),
    // leaving the right/West wall (+X face) in luminous cool sky-filled shadow (matches reference!).
    sunDir: new Vector3(-0.56, 0.64, 0.52).normalize(),
    fogColor: new Color3(0.84, 0.88, 0.92),
    fogDensity: 0.002,
    cloudDensity: 0.24,
    envIntensity: 0.78,
  },
  noon: {
    zenith: [58, 114, 184],
    midSky: [126, 176, 224],
    horizon: [216, 228, 240],
    groundBounce: [92, 96, 72],
    sunColor: [255, 250, 238],
    cloudLit: [250, 251, 252],
    cloudShadow: [158, 170, 186],
    sunDir: new Vector3(-0.30, 0.89, -0.34).normalize(),
    fogColor: new Color3(0.78, 0.82, 0.86),
    fogDensity: 0.0028,
    cloudDensity: 0.34,
    envIntensity: 1.1,
  },
  overcast: {
    zenith: [108, 118, 130],
    midSky: [148, 158, 168],
    horizon: [184, 190, 194],
    groundBounce: [76, 80, 64],
    sunColor: [228, 232, 236],
    cloudLit: [208, 212, 216],
    cloudShadow: [122, 128, 136],
    sunDir: new Vector3(-0.42, 0.78, -0.46).normalize(),
    fogColor: new Color3(0.68, 0.71, 0.74),
    fogDensity: 0.0062,
    cloudDensity: 0.76,
    envIntensity: 1.15,
  },
};

function sampleSkyColor(
  palette: SkyPalette,
  dx: number,
  dy: number,
  dz: number,
): [number, number, number] {
  const sd = palette.sunDir;
  if (dy >= 0) {
    const skyT = Math.pow(dy, 0.56);
    const midMix = clamp(skyT * 2.0, 0, 1);
    const zenMix = clamp((skyT - 0.34) * 1.5, 0, 1);
    let r = lerp(lerp(palette.horizon[0], palette.midSky[0], midMix), palette.zenith[0], zenMix);
    let g = lerp(lerp(palette.horizon[1], palette.midSky[1], midMix), palette.zenith[1], zenMix);
    let b = lerp(lerp(palette.horizon[2], palette.midSky[2], midMix), palette.zenith[2], zenMix);

    if (dy > 0.025) {
      const cx = dx / (dy + 0.3);
      const cz = dz / (dy + 0.3);
      const cMacro = fbm2D(cx * 0.8 + 3.2, cz * 0.8 - 1.4, 4, 97);
      const cDetail = fbm2D(cx * 2.2 - 4.0, cz * 2.2 + 2.2, 3, 211);
      const density = clamp(
        (cMacro * 0.72 + cDetail * 0.28 - (1.0 - palette.cloudDensity * 0.9)) * 3.0,
        0,
        1,
      );
      const hFade = clamp((dy - 0.025) / 0.14, 0, 1);
      const cMask = density * hFade * 0.78;
      const sunLit = clamp(
        0.48 + Math.max(0, dx * sd.x + dy * sd.y + dz * sd.z) * 0.52 + (cDetail - 0.45) * 0.35,
        0,
        1,
      );
      r = lerp(r, lerp(palette.cloudShadow[0], palette.cloudLit[0], sunLit), cMask);
      g = lerp(g, lerp(palette.cloudShadow[1], palette.cloudLit[1], sunLit), cMask);
      b = lerp(b, lerp(palette.cloudShadow[2], palette.cloudLit[2], sunLit), cMask);
    }

    const sunDot = Math.max(0, dx * sd.x + dy * sd.y + dz * sd.z);
    const soft = palette.cloudDensity > 0.65;
    const halo = Math.pow(sunDot, 10) * (soft ? 0.16 : 0.44);
    const disk = Math.pow(sunDot, 480) * (soft ? 0.18 : 0.85);
    r = lerp(r, palette.sunColor[0], clamp(halo * 0.52, 0, 1)) + disk * 52;
    g = lerp(g, palette.sunColor[1], clamp(halo * 0.46, 0, 1)) + disk * 46;
    b = lerp(b, palette.sunColor[2], clamp(halo * 0.36, 0, 1)) + disk * 34;
    return [clamp(r, 0, 255), clamp(g, 0, 255), clamp(b, 0, 255)];
  }

  // Earth/grass hemisphere below horizon for authentic upward courtyard bounce light
  const gT = clamp(-dy * 2.8, 0, 1);
  return [
    clamp(lerp(palette.horizon[0] * 0.82, palette.groundBounce[0], gT), 0, 255),
    clamp(lerp(palette.horizon[1] * 0.82, palette.groundBounce[1], gT), 0, 255),
    clamp(lerp(palette.horizon[2] * 0.82, palette.groundBounce[2], gT), 0, 255),
  ];
}

/**
 * Generates 6 synchronous RGBA face buffers for Babylon's RawCubeTexture (100% compatible with
 * WebGPU AND WebGL2, zero async dataURL hang, immediately ready for all PBRMaterial IBL!).
 */
function buildSkyCubeFaces(palette: SkyPalette, size = 64): Uint8Array[] {
  // Babylon CubeMap face order: +X, -X, +Y, -Y, +Z, -Z
  const faceDir = (face: number, u: number, v: number): [number, number, number] => {
    switch (face) {
      case 0: return [1, -v, -u];   // +X
      case 1: return [-1, -v, u];   // -X
      case 2: return [u, 1, v];     // +Y (zenith)
      case 3: return [u, -1, -v];   // -Y (ground bounce)
      case 4: return [u, -v, 1];    // +Z
      default: return [-u, -v, -1]; // -Z
    }
  };

  const faces: Uint8Array[] = [];
  for (let f = 0; f < 6; f++) {
    const buf = new Uint8Array(size * size * 4);
    for (let y = 0; y < size; y++) {
      const v = (2 * (y + 0.5)) / size - 1;
      for (let x = 0; x < size; x++) {
        const u = (2 * (x + 0.5)) / size - 1;
        const [rx, ry, rz] = faceDir(f, u, v);
        const inv = 1 / Math.hypot(rx, ry, rz);
        const [r, g, b] = sampleSkyColor(palette, rx * inv, ry * inv, rz * inv);
        const idx = (y * size + x) * 4;
        buf[idx] = Math.round(r);
        buf[idx + 1] = Math.round(g);
        buf[idx + 2] = Math.round(b);
        buf[idx + 3] = 255;
      }
    }
    faces.push(buf);
  }
  return faces;
}

/**
 * Generates an upright equirectangular RawTexture for the visible SkyDome sphere.
 * Top row (v=0) = Zenith (+Y), Bottom row (v=1) = Nadir (-Y).
 */
function buildEquirectSkyTexture(scene: Scene, palette: SkyPalette, width = 512, height = 256): RawTexture {
  const data = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y++) {
    // Verified visually against Babylon CreateSphere + RawTexture(invertY=false):
    // v=0 (row y=0) sits at the top pole (+Y zenith), v=1 at bottom (-Y nadir).
    const v = y / (height - 1);
    const phi = v * Math.PI; // 0 = zenith, pi/2 = horizon, pi = nadir
    const sinPhi = Math.sin(phi);
    const cosPhi = Math.cos(phi);
    for (let x = 0; x < width; x++) {
      const theta = (x / width) * Math.PI * 2;
      const dx = sinPhi * Math.sin(theta);
      const dy = cosPhi;
      const dz = sinPhi * Math.cos(theta);
      const [r, g, b] = sampleSkyColor(palette, dx, dy, dz);
      const idx = (y * width + x) * 4;
      data[idx] = Math.round(r);
      data[idx + 1] = Math.round(g);
      data[idx + 2] = Math.round(b);
      data[idx + 3] = 255;
    }
  }
  // invertY = false so v=0 (bottom of sphere) maps to ground and v=1 (top of sphere) maps to zenith!
  const tex = RawTexture.CreateRGBATexture(
    data,
    width,
    height,
    scene,
    false,
    false,
    Texture.BILINEAR_SAMPLINGMODE,
  );
  tex.wrapU = Texture.WRAP_ADDRESSMODE;
  tex.wrapV = Texture.CLAMP_ADDRESSMODE;
  tex.coordinatesMode = Texture.SPHERICAL_MODE;
  tex.gammaSpace = true;
  return tex;
}

/**
 * SkyDome + synchronous RawCubeTexture PBR IBL environment.
 * Eliminates the Babylon 9 EquiRectangularCubeTexture dataURL stall and upside-down sky flip.
 */
export class SkyDome {
  private readonly scene: Scene;
  private readonly sphere: Mesh;
  private readonly mat: StandardMaterial;
  private currentEnv: RawCubeTexture | null = null;
  private currentSkyTex: RawTexture | null = null;

  constructor(scene: Scene, initialPreset: LightingPreset) {
    this.scene = scene;
    this.sphere = MeshBuilder.CreateSphere(
      'sky_dome',
      { diameter: 320, segments: 28, sideOrientation: Mesh.BACKSIDE },
      scene,
    );
    this.sphere.infiniteDistance = true;
    this.sphere.isPickable = false;

    this.mat = new StandardMaterial('mat_sky_dome', scene);
    this.mat.backFaceCulling = false;
    this.mat.disableLighting = true;
    this.mat.fogEnabled = false;
    this.mat.specularColor = Color3.Black();
    this.sphere.material = this.mat;

    this.applyPreset(initialPreset);
  }

  public applyPreset(preset: LightingPreset): void {
    const palette = SKY_PALETTES[preset];
    const oldSky = this.currentSkyTex;
    const oldEnv = this.currentEnv;

    // Right-side-up visible sky sphere texture (explicit equirectangular sphere UV mapping)
    const skyTex = buildEquirectSkyTexture(this.scene, palette, 512, 256);
    skyTex.coordinatesMode = Texture.EXPLICIT_MODE;
    this.mat.emissiveTexture = skyTex;
    this.currentSkyTex = skyTex;

    // Synchronous 6-face RawCubeTexture for instant PBR reflections & soft indirect daylight!
    const faces = buildSkyCubeFaces(palette, 64);
    const envCube = new RawCubeTexture(
      this.scene,
      faces,
      64,
      Constants.TEXTUREFORMAT_RGBA,
      Constants.TEXTURETYPE_UNSIGNED_BYTE,
      true,
      false,
      Texture.TRILINEAR_SAMPLINGMODE,
    );
    envCube.gammaSpace = true;
    this.scene.environmentTexture = envCube;
    this.scene.environmentIntensity = palette.envIntensity;
    this.currentEnv = envCube;

    oldSky?.dispose();
    oldEnv?.dispose();
  }

  public dispose(): void {
    this.currentSkyTex?.dispose();
    this.currentEnv?.dispose();
    this.mat.dispose();
    this.sphere.dispose();
  }
}
