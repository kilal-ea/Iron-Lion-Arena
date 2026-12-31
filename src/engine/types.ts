export type RendererBackend = 'WebGPU' | 'WebGL2' | 'WebGL';

export type QualityTier = 'low' | 'medium' | 'high' | 'ultra';

export type LightingPreset = 'afternoon' | 'noon' | 'overcast';

export interface EngineContext {
  backend: RendererBackend;
  isWebGPU: boolean;
  canvas: HTMLCanvasElement;
  dispose: () => void;
}

export interface ArenaStats {
  backend: RendererBackend;
  triangleCount: number;
  meshCount: number;
  instanceCount: number;
  butterflyCount: number;
  fps: number;
}

export type GrassShadowMode = 'none' | 'receive' | 'cast_opaque';

export interface QualityProfile {
  label: string;
  shadowMapSize: number;
  shadowFilterQuality: 'low' | 'medium' | 'high';
  grassShadowMode: GrassShadowMode;
  hardwareScalingLevel: number;
  msaaSamples: number;
  enableSSAO: boolean;
  enableBloom: boolean;
  grassDensity: number;
  primaryGlbDensity: number;
  meadowGlbDensity: number;
  /** Maximum closest-AABB distance (m) for alpha-masked primary GLB foreground accents (0 disables). */
  primaryAccentDist: number;
  grassLodNearDist: number;
  grassLodMidDist: number;
  grassLodFarDist: number;
  windStrength: number;
  groundAnisotropy: number;
  groundTexSize: 512 | 1024;
  butterflyCount: number;
}

/**
 * Scalable graphics quality profiles tuned for a dense continuous meadow across the 40m × 40m courtyard:
 * - Low: lush procedural carpet with moderate full-courtyard opaque meadow GLB and mid-range primary GLB accents
 * - Medium: dense overlapping procedural + opaque meadow GLB across the whole courtyard with wide primary GLB coverage
 * - High: rich full-courtyard layering of both GLB grass assets over a dense curved-blade procedural base
 * - Ultra: maximum continuous meadow density with both GLB assets active across every courtyard cell
 *
 * Butterfly counts remain ~50% lower than the original repository values (16 / 28 / 44 -> 8 / 14 / 22 / 22).
 */
export const QUALITY_PROFILES: Record<QualityTier, QualityProfile> = {
  low: {
    label: 'Low',
    shadowMapSize: 1024,
    shadowFilterQuality: 'low',
    grassShadowMode: 'none',
    hardwareScalingLevel: 1.25,
    msaaSamples: 1,
    enableSSAO: false,
    enableBloom: false,
    grassDensity: 1.55,
    primaryGlbDensity: 0.45,
    meadowGlbDensity: 1.1,
    primaryAccentDist: 16.0,
    grassLodNearDist: 34.0,
    grassLodMidDist: 52.0,
    grassLodFarDist: 68.0,
    windStrength: 0.025,
    groundAnisotropy: 2,
    groundTexSize: 512,
    butterflyCount: 8,
  },
  medium: {
    label: 'Medium',
    shadowMapSize: 2048,
    shadowFilterQuality: 'medium',
    grassShadowMode: 'receive',
    hardwareScalingLevel: 1.0,
    msaaSamples: 2,
    enableSSAO: false,
    enableBloom: true,
    grassDensity: 2.3,
    primaryGlbDensity: 1.05,
    meadowGlbDensity: 2.15,
    primaryAccentDist: 30.0,
    grassLodNearDist: 48.0,
    grassLodMidDist: 62.0,
    grassLodFarDist: 75.0,
    windStrength: 0.036,
    groundAnisotropy: 4,
    groundTexSize: 512,
    butterflyCount: 14,
  },
  high: {
    label: 'High',
    shadowMapSize: 4096,
    shadowFilterQuality: 'high',
    grassShadowMode: 'cast_opaque',
    hardwareScalingLevel: 1.0,
    msaaSamples: 4,
    enableSSAO: false,
    enableBloom: true,
    grassDensity: 3.1,
    primaryGlbDensity: 1.65,
    meadowGlbDensity: 3.1,
    primaryAccentDist: 48.0,
    grassLodNearDist: 62.0,
    grassLodMidDist: 72.0,
    grassLodFarDist: 82.0,
    windStrength: 0.044,
    groundAnisotropy: 8,
    groundTexSize: 1024,
    butterflyCount: 22,
  },
  ultra: {
    label: 'Ultra',
    shadowMapSize: 4096,
    shadowFilterQuality: 'high',
    grassShadowMode: 'cast_opaque',
    hardwareScalingLevel: 1.0,
    msaaSamples: 4,
    enableSSAO: true,
    enableBloom: true,
    grassDensity: 3.9,
    primaryGlbDensity: 2.25,
    meadowGlbDensity: 4.1,
    primaryAccentDist: 62.0,
    grassLodNearDist: 72.0,
    grassLodMidDist: 80.0,
    grassLodFarDist: 90.0,
    windStrength: 0.05,
    groundAnisotropy: 16,
    groundTexSize: 1024,
    butterflyCount: 22,
  },
};
