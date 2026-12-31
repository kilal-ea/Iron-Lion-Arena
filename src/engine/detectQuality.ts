import type { QualityTier } from './types';

export interface DetectedQuality {
  tier: QualityTier;
  gpuHint: string;
}

/**
 * Lightweight, privacy-safe client GPU tier detection to pick a sensible starting profile.
 * Weak integrated GPUs (e.g. Intel HD 520) default to Low for smooth development,
 * while dedicated gaming GPUs default to High/Ultra. Users can always override manually.
 */
export function detectRecommendedQuality(): DetectedQuality {
  try {
    const canvas = document.createElement('canvas');
    const gl =
      (canvas.getContext('webgl2') as WebGL2RenderingContext | null) ??
      (canvas.getContext('webgl') as WebGLRenderingContext | null);

    let renderer = '';
    if (gl) {
      const dbg = gl.getExtension('WEBGL_debug_renderer_info');
      if (dbg) {
        renderer = String(gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) ?? '');
      }
      if (!renderer) {
        renderer = String(gl.getParameter(gl.RENDERER) ?? '');
      }
      gl.getExtension('WEBGL_lose_context')?.loseContext();
    }

    const r = renderer.toLowerCase();
    const isSoftware = /swiftshader|llvmpipe|software|microsoft basic/.test(r);
    const isWeakIntegrated =
      /intel.*(hd|uhd|iris(?!\s*xe\s*max))|amd.*radeon\(tm\)\s*graphics|adreno\s*[1-5]|mali-/.test(r) &&
      !/rtx|gtx|rx\s*[5-9]|arc\s*a/.test(r);
    const isHighEndDiscrete =
      /rtx\s*(30|40|50)\d\d|rx\s*(6[7-9]|7[7-9]|90)\d\d|apple m[2-4]\s*(pro|max|ultra)/.test(r);
    const isDiscrete =
      /nvidia|geforce|quadro|radeon\s*(rx|pro|vii)|arc\s*a[357]|apple m[1-4]/.test(r);

    if (isSoftware || isWeakIntegrated) {
      return { tier: 'low', gpuHint: renderer || 'Integrated graphics' };
    }
    if (isHighEndDiscrete) {
      return { tier: 'ultra', gpuHint: renderer };
    }
    if (isDiscrete) {
      return { tier: 'high', gpuHint: renderer };
    }

    // Heuristic fallback when renderer string is masked
    const cores = typeof navigator !== 'undefined' ? navigator.hardwareConcurrency || 4 : 4;
    if (cores <= 4) {
      return { tier: 'low', gpuHint: 'Standard GPU' };
    }
    if (cores >= 12) {
      return { tier: 'high', gpuHint: 'Multi-core desktop' };
    }
    return { tier: 'medium', gpuHint: 'Standard GPU' };
  } catch {
    return { tier: 'medium', gpuHint: 'Standard GPU' };
  }
}
