import { Engine, WebGPUEngine, type AbstractEngine } from '@babylonjs/core';
import type { RendererBackend } from './types';

export interface CreatedEngine {
  engine: AbstractEngine;
  backend: RendererBackend;
  isWebGPU: boolean;
  dispose: () => void;
}

/**
 * Initializes Babylon.js 9 with WebGPU preferred and automatic WebGL2 / WebGL fallback.
 * Also safely handles WebGL context loss events and resize cleanup.
 */
export async function createEngine(
  canvas: HTMLCanvasElement,
  onContextLost?: () => void,
  onContextRestored?: () => void,
): Promise<CreatedEngine> {
  let engine: AbstractEngine | null = null;
  let backend: RendererBackend = 'WebGL';
  let isWebGPU = false;

  // Attempt WebGPU initialization first when supported by browser + adapter
  try {
    const canTryWebGPU =
      typeof navigator !== 'undefined' &&
      'gpu' in navigator &&
      (await WebGPUEngine.IsSupportedAsync);

    if (canTryWebGPU) {
      const gpuEngine = new WebGPUEngine(canvas, {
        antialias: true,
        adaptToDeviceRatio: true,
        powerPreference: 'high-performance',
        stencil: true,
      });
      await gpuEngine.initAsync();
      engine = gpuEngine;
      backend = 'WebGPU';
      isWebGPU = true;
    }
  } catch (err) {
    console.warn('WebGPU unavailable, falling back to WebGL:', err);
    engine = null;
  }

  // Fallback to WebGL2 / WebGL
  if (!engine) {
    const glEngine = new Engine(canvas, true, {
      adaptToDeviceRatio: true,
      antialias: true,
      stencil: true,
      powerPreference: 'high-performance',
      preserveDrawingBuffer: false,
      doNotHandleContextLost: false,
    });
    engine = glEngine;
    backend = glEngine.webGLVersion >= 2 ? 'WebGL2' : 'WebGL';
    isWebGPU = false;
  }

  const handleContextLost = (event: Event) => {
    event.preventDefault();
    onContextLost?.();
  };
  const handleContextRestored = () => {
    onContextRestored?.();
  };

  canvas.addEventListener('webglcontextlost', handleContextLost, false);
  canvas.addEventListener('webglcontextrestored', handleContextRestored, false);

  const handleResize = () => {
    engine?.resize();
  };
  window.addEventListener('resize', handleResize);

  return {
    engine,
    backend,
    isWebGPU,
    dispose: () => {
      window.removeEventListener('resize', handleResize);
      canvas.removeEventListener('webglcontextlost', handleContextLost);
      canvas.removeEventListener('webglcontextrestored', handleContextRestored);
      engine?.dispose();
    },
  };
}
