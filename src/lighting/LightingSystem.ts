import {
  Color3,
  Color4,
  ColorCurves,
  DefaultRenderingPipeline,
  DirectionalLight,
  HemisphericLight,
  ImageProcessingConfiguration,
  RenderTargetTexture,
  Scene,
  ShadowGenerator,
  SSAO2RenderingPipeline,
  Vector3,
  type Camera,
  type Mesh,
} from '@babylonjs/core';
import type { LightingPreset, QualityTier } from '../engine/types';
import { QUALITY_PROFILES } from '../engine/types';
import { SKY_PALETTES, SkyDome } from './SkyDome';

export class LightingSystem {
  public readonly sunLight: DirectionalLight;
  public readonly hemiLight: HemisphericLight;
  public readonly rimFillLight: DirectionalLight;
  public readonly skyDome: SkyDome;

  private readonly scene: Scene;
  private shadowGenerator: ShadowGenerator;
  private pipeline: DefaultRenderingPipeline | null = null;
  private ssao: SSAO2RenderingPipeline | null = null;
  private shadowCasters: Mesh[] = [];
  private extraShadowCasters: Mesh[] = [];
  private currentPreset: LightingPreset;
  private currentQuality: QualityTier;
  private camera: Camera;

  constructor(
    scene: Scene,
    camera: Camera,
    initialPreset: LightingPreset,
    initialQuality: QualityTier,
  ) {
    this.scene = scene;
    this.camera = camera;
    this.currentPreset = initialPreset;
    this.currentQuality = initialQuality;

    this.skyDome = new SkyDome(scene, initialPreset);

    // Primary directional sunlight covering full 40m × 40m courtyard & corner bastion keeps
    this.sunLight = new DirectionalLight('sun_light', new Vector3(0.54, -0.73, 0.42), scene);
    this.sunLight.shadowMinZ = 2;
    this.sunLight.shadowMaxZ = 135;
    this.sunLight.autoCalcShadowZBounds = false;
    this.sunLight.orthoLeft = -33;
    this.sunLight.orthoRight = 33;
    this.sunLight.orthoBottom = -29;
    this.sunLight.orthoTop = 35;

    // Soft cool sky / warm courtyard grass bounce fill
    this.hemiLight = new HemisphericLight('hemi_fill', new Vector3(0, 1, 0), scene);

    // Subtle cool opposite sky bounce rim light so shadowed arches stay readable
    this.rimFillLight = new DirectionalLight('sky_bounce_rim', new Vector3(-0.45, -0.5, -0.72), scene);
    this.rimFillLight.diffuse = new Color3(0.68, 0.78, 0.92);
    this.rimFillLight.specular = new Color3(0.1, 0.11, 0.14);
    this.rimFillLight.intensity = 0.42;

    // Exponential atmospheric haze matching sky horizon
    scene.fogMode = Scene.FOGMODE_EXP2;

    this.shadowGenerator = this.createShadowGenerator(QUALITY_PROFILES[initialQuality].shadowMapSize);
    this.setupPostProcessing(initialQuality);
    this.applyPreset(initialPreset);
  }

  private createShadowGenerator(mapSize: number): ShadowGenerator {
    const sg = new ShadowGenerator(mapSize, this.sunLight);
    sg.usePercentageCloserFiltering = true;
    const fq = QUALITY_PROFILES[this.currentQuality].shadowFilterQuality;
    sg.filteringQuality =
      fq === 'high'
        ? ShadowGenerator.QUALITY_HIGH
        : fq === 'medium'
          ? ShadowGenerator.QUALITY_MEDIUM
          : ShadowGenerator.QUALITY_LOW;
    sg.bias = 0.00075;
    sg.normalBias = 0.04;
    sg.darkness = 0.03;
    sg.transparencyShadow = false;

    // Cache static shadow map: walls/gate/well are static, regenerate only on preset/quality change
    const shadowMap = sg.getShadowMap();
    if (shadowMap) {
      shadowMap.refreshRate = RenderTargetTexture.REFRESHRATE_RENDER_ONCE;
    }
    return sg;
  }

  private invalidateStaticShadows(): void {
    const shadowMap = this.shadowGenerator.getShadowMap();
    if (shadowMap) {
      shadowMap.refreshRate = RenderTargetTexture.REFRESHRATE_RENDER_ONCE;
      shadowMap.resetRefreshCounter();
    }
  }

  public registerShadowCasters(meshes: Mesh[]): void {
    this.shadowCasters = meshes;
    for (const m of meshes) {
      this.shadowGenerator.addShadowCaster(m, false);
    }
    this.invalidateStaticShadows();
  }

  /** Swaps optional dynamic/vegetation shadow casters (e.g. opaque GLB meadow grass on High/Ultra) cleanly. */
  public setExtraShadowCasters(meshes: Mesh[]): void {
    for (const prev of this.extraShadowCasters) {
      this.shadowGenerator.removeShadowCaster(prev, false);
    }
    this.extraShadowCasters = meshes;
    for (const m of meshes) {
      this.shadowGenerator.addShadowCaster(m, false);
    }
    this.invalidateStaticShadows();
  }

  public applyPreset(preset: LightingPreset): void {
    this.currentPreset = preset;
    const palette = SKY_PALETTES[preset];
    this.skyDome.applyPreset(preset);

    // Light points opposite to sunDir (from sky down onto courtyard)
    const dirToLight = palette.sunDir;
    this.sunLight.direction = dirToLight.scale(-1).normalize();
    this.sunLight.position = dirToLight.scale(58);

    this.scene.fogColor = palette.fogColor;
    this.scene.fogDensity = palette.fogDensity;

    if (preset === 'afternoon') {
      this.sunLight.diffuse = new Color3(1.0, 0.92, 0.77);
      this.sunLight.specular = new Color3(1.0, 0.94, 0.82);
      this.sunLight.intensity = 3.85;
      this.hemiLight.diffuse = new Color3(0.66, 0.8, 0.98);
      this.hemiLight.groundColor = new Color3(0.34, 0.33, 0.22);
      this.hemiLight.intensity = 0.5;
      this.rimFillLight.diffuse = new Color3(0.62, 0.76, 0.96);
      this.rimFillLight.intensity = 0.24;
    } else if (preset === 'noon') {
      this.sunLight.diffuse = new Color3(1.0, 0.98, 0.94);
      this.sunLight.specular = new Color3(1.0, 0.98, 0.95);
      this.sunLight.intensity = 2.7;
      this.hemiLight.diffuse = new Color3(0.78, 0.85, 0.96);
      this.hemiLight.groundColor = new Color3(0.42, 0.42, 0.34);
      this.hemiLight.intensity = 0.82;
      this.rimFillLight.intensity = 0.34;
    } else {
      // Overcast dawn
      this.sunLight.diffuse = new Color3(0.84, 0.88, 0.94);
      this.sunLight.specular = new Color3(0.7, 0.75, 0.8);
      this.sunLight.intensity = 1.2;
      this.hemiLight.diffuse = new Color3(0.76, 0.82, 0.88);
      this.hemiLight.groundColor = new Color3(0.34, 0.34, 0.29);
      this.hemiLight.intensity = 1.12;
      this.rimFillLight.intensity = 0.48;
    }

    this.invalidateStaticShadows();
    this.tuneColorGrading(preset);
  }

  private setupPostProcessing(quality: QualityTier): void {
    const profile = QUALITY_PROFILES[quality];

    try {
      this.pipeline?.dispose();
      const pipe = new DefaultRenderingPipeline('arena_post_pipeline', true, this.scene, [this.camera]);
      pipe.samples = profile.msaaSamples;
      pipe.fxaaEnabled = true;

      // Restrained natural filmic tone mapping (NO excessive bloom or oversaturation)
      pipe.imageProcessingEnabled = true;
      pipe.imageProcessing.toneMappingEnabled = true;
      pipe.imageProcessing.toneMappingType = ImageProcessingConfiguration.TONEMAPPING_ACES;
      pipe.imageProcessing.vignetteEnabled = true;
      pipe.imageProcessing.vignetteWeight = 0.72;
      pipe.imageProcessing.vignetteStretch = 0.5;
      pipe.imageProcessing.vignetteColor = new Color4(0.05, 0.05, 0.06, 1);

      const curves = new ColorCurves();
      curves.globalSaturation = 8;
      curves.shadowsHue = 224;
      curves.shadowsDensity = 16;
      curves.highlightsHue = 40;
      curves.highlightsDensity = 14;
      pipe.imageProcessing.colorCurvesEnabled = true;
      pipe.imageProcessing.colorCurves = curves;

      // Very subtle high-threshold bloom strictly for specular glints on forged iron & wet stone
      pipe.bloomEnabled = profile.enableBloom;
      pipe.bloomThreshold = 1.25;
      pipe.bloomWeight = 0.08;
      pipe.bloomKernel = 48;
      pipe.bloomScale = 0.5;

      // Subtle sharpen pass for crisp masonry stone relief
      pipe.sharpenEnabled = true;
      pipe.sharpen.edgeAmount = 0.14;
      pipe.sharpen.colorAmount = 0.92;

      this.pipeline = pipe;
    } catch (err) {
      console.warn('DefaultRenderingPipeline fallback skipped:', err);
      this.pipeline = null;
    }

    // Optional SSAO2 for high tier only (gracefully skipped if unsupported by backend/GPU)
    this.ssao?.dispose();
    this.ssao = null;
    if (profile.enableSSAO) {
      try {
        const ssao = new SSAO2RenderingPipeline(
          'arena_ssao',
          this.scene,
          { ssaoRatio: 0.5, blurRatio: 1.0 },
          [this.camera],
          false,
        );
        ssao.radius = 1.35;
        ssao.totalStrength = 0.72;
        ssao.expensiveBlur = false;
        ssao.samples = 12;
        ssao.maxZ = 75;
        this.ssao = ssao;
      } catch (err) {
        console.warn('SSAO2 unavailable on current graphics backend:', err);
        this.ssao = null;
      }
    }

    this.tuneColorGrading(this.currentPreset);
  }

  private tuneColorGrading(preset: LightingPreset): void {
    if (!this.pipeline?.imageProcessing) return;
    if (preset === 'afternoon') {
      this.pipeline.imageProcessing.exposure = 1.02;
      this.pipeline.imageProcessing.contrast = 1.2;
    } else if (preset === 'noon') {
      this.pipeline.imageProcessing.exposure = 1.02;
      this.pipeline.imageProcessing.contrast = 1.08;
    } else {
      this.pipeline.imageProcessing.exposure = 1.1;
      this.pipeline.imageProcessing.contrast = 1.06;
    }
  }

  public setQuality(quality: QualityTier): void {
    if (quality === this.currentQuality) return;
    this.currentQuality = quality;
    const profile = QUALITY_PROFILES[quality];

    const engine = this.scene.getEngine();
    engine.setHardwareScalingLevel(profile.hardwareScalingLevel);

    this.shadowGenerator.dispose();
    this.shadowGenerator = this.createShadowGenerator(profile.shadowMapSize);
    for (const m of this.shadowCasters) {
      this.shadowGenerator.addShadowCaster(m, false);
    }
    for (const m of this.extraShadowCasters) {
      this.shadowGenerator.addShadowCaster(m, false);
    }
    this.invalidateStaticShadows();

    this.setupPostProcessing(quality);
  }

  public dispose(): void {
    this.ssao?.dispose();
    this.pipeline?.dispose();
    this.shadowGenerator.dispose();
    this.skyDome.dispose();
    this.sunLight.dispose();
    this.hemiLight.dispose();
    this.rimFillLight.dispose();
  }
}
