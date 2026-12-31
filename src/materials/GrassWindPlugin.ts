import {
  MaterialPluginBase,
  ShaderLanguage,
  type AbstractEngine,
  type Material,
  type MaterialDefines,
  type Nullable,
  type Scene,
  type SubMesh,
  type UniformBuffer,
} from '@babylonjs/core';

/**
 * Dual GLSL + WGSL GPU vertex wind plugin for Babylon.js 9 PBRMaterial.
 * Animates thousands of thin-instanced grass blades simultaneously across the courtyard
 * with travelling wind gusts at near-zero CPU cost (only 2 floats updated per frame!).
 * Strictly preserves WebGPU and WebGL2 compatibility and full PBR lighting/shadows.
 */
export class GrassWindPlugin extends MaterialPluginBase {
  public windTime = 0;
  public windStrength = 0.04;
  /** Multiplier mapping local vertex Y (meters above ground base) to [0..1] bend factor (e.g. 1 / clumpHeight). */
  public windHeightScale = 3.3;

  constructor(material: Material, name = 'GrassWind', windHeightScale = 3.3) {
    super(material, name, 200, { GRASS_WIND: false }, true, true, false);
    this.windHeightScale = windHeightScale;
    this._enable(true);
  }

  public override getClassName(): string {
    return 'GrassWindPlugin';
  }

  public override isCompatible(shaderLanguage: ShaderLanguage): boolean {
    return shaderLanguage === ShaderLanguage.GLSL || shaderLanguage === ShaderLanguage.WGSL;
  }

  public override prepareDefines(defines: MaterialDefines): void {
    defines['GRASS_WIND'] = true;
  }

  public override getUniforms(shaderLanguage?: ShaderLanguage) {
    const ubo = [
      { name: 'uWindTime', size: 1, type: 'float' },
      { name: 'uWindStrength', size: 1, type: 'float' },
      { name: 'uWindHeightScale', size: 1, type: 'float' },
    ];
    if (shaderLanguage === ShaderLanguage.WGSL) {
      return { ubo };
    }
    return {
      ubo,
      vertex:
        '#ifdef GRASS_WIND\nuniform float uWindTime;\nuniform float uWindStrength;\nuniform float uWindHeightScale;\n#endif',
    };
  }

  public override bindForSubMesh(
    uniformBuffer: UniformBuffer,
    _scene: Scene,
    _engine: AbstractEngine,
    _subMesh: SubMesh,
  ): void {
    uniformBuffer.updateFloat('uWindTime', this.windTime);
    uniformBuffer.updateFloat('uWindStrength', this.windStrength);
    uniformBuffer.updateFloat('uWindHeightScale', this.windHeightScale);
  }

  public override getCustomCode(
    shaderType: string,
    shaderLanguage?: ShaderLanguage,
  ): Nullable<{ [pointName: string]: string }> {
    if (shaderType !== 'vertex') {
      return null;
    }

    if (shaderLanguage === ShaderLanguage.WGSL) {
      return {
        CUSTOM_VERTEX_UPDATE_WORLDPOS: `
          #ifdef GRASS_WIND
            let _gwH: f32 = clamp(positionUpdated.y * uniforms.uWindHeightScale, 0.0, 1.25);
            let _gwBend: f32 = _gwH * _gwH;
            let _gwWave: f32 = sin(uniforms.uWindTime * 1.38 + worldPos.x * 0.42 + worldPos.z * 0.29) * 0.64
                             + sin(uniforms.uWindTime * 2.52 - worldPos.x * 0.86 + worldPos.z * 0.61) * 0.36;
            let _gwGust: f32 = 0.52 + 0.48 * sin(uniforms.uWindTime * 0.48 + worldPos.x * 0.14 - worldPos.z * 0.12);
            let _gwDisp: f32 = _gwWave * _gwGust * _gwBend * uniforms.uWindStrength;
            worldPos.x += _gwDisp;
            worldPos.z += _gwDisp * 0.48;
            worldPos.y -= abs(_gwDisp) * 0.16;
          #endif
        `,
      };
    }

    return {
      CUSTOM_VERTEX_UPDATE_WORLDPOS: `
        #ifdef GRASS_WIND
          float _gwH = clamp(positionUpdated.y * uWindHeightScale, 0.0, 1.25);
          float _gwBend = _gwH * _gwH;
          float _gwWave = sin(uWindTime * 1.38 + worldPos.x * 0.42 + worldPos.z * 0.29) * 0.64
                        + sin(uWindTime * 2.52 - worldPos.x * 0.86 + worldPos.z * 0.61) * 0.36;
          float _gwGust = 0.52 + 0.48 * sin(uWindTime * 0.48 + worldPos.x * 0.14 - worldPos.z * 0.12);
          float _gwDisp = _gwWave * _gwGust * _gwBend * uWindStrength;
          worldPos.x += _gwDisp;
          worldPos.z += _gwDisp * 0.48;
          worldPos.y -= abs(_gwDisp) * 0.16;
        #endif
      `,
    };
  }
}
