export type RendererBackend = 'WebGPU' | 'WebGL2' | 'WebGL';

export type QualityTier = 'low' | 'medium' | 'high';

export type LightingPreset = 'afternoon' | 'noon' | 'overcast';

export type CameraPresetId = 'overview' | 'gate' | 'well' | 'walls' | 'meadow' | 'plan';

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
  shadowMapSize: number;
  hardwareScalingLevel: number;
  msaaSamples: number;
  enableSSAO: boolean;
  enableBloom: boolean;
  grassDensity: number;
  butterflyCount: number;
}

export const QUALITY_PROFILES: Record<QualityTier, QualityProfile> = {
  low: {
    shadowMapSize: 1024,
    hardwareScalingLevel: 1.25,
    msaaSamples: 1,
    enableSSAO: false,
    enableBloom: false,
    grassDensity: 0.48,
    butterflyCount: 16,
  },
  medium: {
    shadowMapSize: 2048,
    hardwareScalingLevel: 1.0,
    msaaSamples: 2,
    enableSSAO: false,
    enableBloom: true,
    grassDensity: 0.78,
    butterflyCount: 28,
  },
  high: {
    shadowMapSize: 4096,
    hardwareScalingLevel: 1.0,
    msaaSamples: 4,
    enableSSAO: false, // keep off for clean fast rendering unless GPU probe enables
    enableBloom: true,
    grassDensity: 1.0,
    butterflyCount: 44,
  },
};
