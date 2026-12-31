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

export interface QualityProfile {
  label: string;
  shadowMapSize: number;
  shadowFilterQuality: 'low' | 'medium' | 'high';
  hardwareScalingLevel: number;
  msaaSamples: number;
  enableSSAO: boolean;
  enableBloom: boolean;
  grassDensity: number;
  grassLodNearDist: number;
  grassLodMidDist: number;
  grassLodFarDist: number;
  windStrength: number;
  groundAnisotropy: number;
  groundTexSize: 512 | 1024;
  butterflyCount: number;
}

/**
 * Scalable graphics quality profiles:
 * - Low: tuned for weak integrated GPUs (e.g. Intel HD 520) during development/testing
 * - Medium: balanced desktop / laptop experience
 * - High: crisp dense meadow & 4K cached shadows for mid-to-high dedicated GPUs
 * - Ultra: maximum visual fidelity for modern gaming PCs (densest LOD0 grass, 1024px ground, SSAO, 16x aniso)
 *
 * Butterfly counts remain ~50% lower than the original repository values (16 / 28 / 44 -> 8 / 14 / 22 / 22).
 */
export const QUALITY_PROFILES: Record<QualityTier, QualityProfile> = {
  low: {
    label: 'Low',
    shadowMapSize: 1024,
    shadowFilterQuality: 'low',
    hardwareScalingLevel: 1.25,
    msaaSamples: 1,
    enableSSAO: false,
    enableBloom: false,
    grassDensity: 0.52,
    grassLodNearDist: 10.5,
    grassLodMidDist: 21.0,
    grassLodFarDist: 38.0,
    windStrength: 0.032,
    groundAnisotropy: 2,
    groundTexSize: 512,
    butterflyCount: 8,
  },
  medium: {
    label: 'Medium',
    shadowMapSize: 2048,
    shadowFilterQuality: 'medium',
    hardwareScalingLevel: 1.0,
    msaaSamples: 2,
    enableSSAO: false,
    enableBloom: true,
    grassDensity: 0.85,
    grassLodNearDist: 14.5,
    grassLodMidDist: 29.0,
    grassLodFarDist: 52.0,
    windStrength: 0.04,
    groundAnisotropy: 4,
    groundTexSize: 512,
    butterflyCount: 14,
  },
  high: {
    label: 'High',
    shadowMapSize: 4096,
    shadowFilterQuality: 'high',
    hardwareScalingLevel: 1.0,
    msaaSamples: 4,
    enableSSAO: false,
    enableBloom: true,
    grassDensity: 1.18,
    grassLodNearDist: 20.0,
    grassLodMidDist: 38.0,
    grassLodFarDist: 62.0,
    windStrength: 0.045,
    groundAnisotropy: 8,
    groundTexSize: 1024,
    butterflyCount: 22,
  },
  ultra: {
    label: 'Ultra',
    shadowMapSize: 4096,
    shadowFilterQuality: 'high',
    hardwareScalingLevel: 1.0,
    msaaSamples: 4,
    enableSSAO: true,
    enableBloom: true,
    grassDensity: 1.5,
    grassLodNearDist: 28.0,
    grassLodMidDist: 48.0,
    grassLodFarDist: 70.0,
    windStrength: 0.05,
    groundAnisotropy: 16,
    groundTexSize: 1024,
    butterflyCount: 22,
  },
};
