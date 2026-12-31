import { Color4, Scene } from '@babylonjs/core';
import { createEngine } from '../engine/createEngine';
import {
  QUALITY_PROFILES,
  type ArenaStats,
  type CameraPresetId,
  type LightingPreset,
  type QualityTier,
  type RendererBackend,
} from '../engine/types';
import { MaterialLibrary } from '../materials/MaterialLibrary';
import { buildArenaFloor } from './ArenaFloor';
import { buildOuterLandscape } from './OuterLandscape';
import { buildStoneWalls } from '../architecture/StoneWalls';
import { buildSouthGate } from '../architecture/SouthGate';
import { buildCentralWell } from '../architecture/CentralWell';
import { buildVegetationSystem } from '../vegetation/VegetationSystem';
import { buildButterflySystem } from '../vegetation/ButterflySystem';
import { LightingSystem } from '../lighting/LightingSystem';
import { CameraController } from '../camera/CameraController';

export interface ArenaController {
  backend: RendererBackend;
  setCameraPreset: (preset: CameraPresetId) => void;
  setLightingPreset: (preset: LightingPreset) => void;
  setQuality: (tier: QualityTier) => void;
  resetCamera: () => void;
  getStats: () => ArenaStats;
  getButterflyPositions: () => { x: number; y: number; z: number; state: string; wingAngle: number }[];
  dispose: () => void;
}

export interface ArenaBuildCallbacks {
  onProgress?: (label: string) => void;
  onStats?: (stats: ArenaStats) => void;
  onContextLost?: () => void;
  onContextRestored?: () => void;
}

/**
 * Orchestrates engine creation, fast synchronous PBR textures, modular 40m × 40m castle courtyard,
 * dense thin-instanced meadow grass & wildflowers, living animated butterflies, and calibrated lighting.
 */
export async function buildIronLionArena(
  canvas: HTMLCanvasElement,
  initialQuality: QualityTier = 'medium',
  initialLighting: LightingPreset = 'afternoon',
  callbacks: ArenaBuildCallbacks = {},
): Promise<ArenaController> {
  callbacks.onProgress?.('Initializing graphics engine');
  const created = await createEngine(canvas, callbacks.onContextLost, callbacks.onContextRestored);
  const { engine, backend } = created;
  const profile = QUALITY_PROFILES[initialQuality];
  engine.setHardwareScalingLevel(profile.hardwareScalingLevel);

  const scene = new Scene(engine);
  scene.clearColor = new Color4(0.11, 0.12, 0.14, 1);
  scene.useRightHandedSystem = false;

  // Yield briefly so the loading overlay renders cleanly
  await new Promise((r) => requestAnimationFrame(r));

  callbacks.onProgress?.('Preparing limestone, oak, and iron materials');
  const materials = new MaterialLibrary(scene);
  await new Promise((r) => requestAnimationFrame(r));

  callbacks.onProgress?.('Building 40m × 40m castle courtyard');
  const floor = buildArenaFloor(scene, materials);
  const outer = buildOuterLandscape(scene, materials);
  const walls = buildStoneWalls(scene, materials);

  callbacks.onProgress?.('Carving gatehouse and central well');
  const gate = buildSouthGate(scene, materials);
  const well = buildCentralWell(scene, materials);

  callbacks.onProgress?.('Planting meadow grass and wildflowers');
  const vegetation = buildVegetationSystem(
    scene,
    materials,
    profile.grassDensity,
    floor.getHeight,
    floor.isOnPath,
  );
  const butterflies = buildButterflySystem(
    scene,
    profile.butterflyCount,
    floor.getHeight,
    vegetation.flowerAnchors,
  );

  callbacks.onProgress?.('Calibrating daylight and shadows');
  const cameraController = new CameraController(scene, canvas, 'overview');
  const lighting = new LightingSystem(scene, cameraController.camera, initialLighting, initialQuality);

  lighting.registerShadowCasters([
    ...walls.shadowCasters,
    ...gate.shadowCasters,
    ...well.shadowCasters,
  ]);

  const totalInstances =
    floor.instanceCount +
    outer.instanceCount +
    walls.instanceCount +
    well.instanceCount +
    vegetation.instanceCount;

  // Start the render loop immediately without blocking on scene.whenReadyAsync()
  let lastFrameTime = performance.now();
  let statsTimer = 0;
  let renderedFrames = 0;
  let disposed = false;
  let renderErrorLogged = false;
  let resolveFirstFrames: (() => void) | null = null;

  const firstFramesPromise = new Promise<void>((resolve) => {
    resolveFirstFrames = resolve;
  });

  engine.runRenderLoop(() => {
    if (disposed) return;
    const now = performance.now();
    const dt = Math.min(0.05, Math.max(0.001, (now - lastFrameTime) * 0.001));
    lastFrameTime = now;

    try {
      cameraController.update(dt);
      well.updateWater(dt);
      vegetation.update(dt);
      butterflies.update(dt);
      scene.render();
    } catch (err) {
      if (!renderErrorLogged) {
        renderErrorLogged = true;
        console.error('Arena render frame error:', err);
      }
    }

    renderedFrames++;
    if (renderedFrames >= 2 && resolveFirstFrames) {
      const done = resolveFirstFrames;
      resolveFirstFrames = null;
      done();
    }

    statsTimer += dt;
    if (statsTimer >= 0.75 && callbacks.onStats) {
      statsTimer = 0;
      callbacks.onStats({
        backend,
        triangleCount: Math.round(scene.getActiveIndices() / 3),
        meshCount: scene.meshes.length,
        instanceCount: totalInstances,
        butterflyCount: butterflies.count,
        fps: Math.round(engine.getFps()),
      });
    }
  });

  // Resolve loading screen smoothly once textures load and first 2 frames draw (or 2.5s cap)
  let timeoutId: ReturnType<typeof setTimeout> | undefined;
  await Promise.race([
    Promise.all([firstFramesPromise, materials.ready]),
    new Promise<void>((resolve) => {
      timeoutId = setTimeout(() => resolve(), 2500);
    }),
  ]);
  if (timeoutId !== undefined) clearTimeout(timeoutId);

  const getStats = (): ArenaStats => ({
    backend,
    triangleCount: Math.round(scene.getActiveIndices() / 3),
    meshCount: scene.meshes.length,
    instanceCount: totalInstances,
    butterflyCount: butterflies.count,
    fps: Math.round(engine.getFps()),
  });

  return {
    backend,
    setCameraPreset: (preset) => cameraController.goToPreset(preset),
    setLightingPreset: (preset) => lighting.applyPreset(preset),
    setQuality: (tier) => {
      const next = QUALITY_PROFILES[tier];
      lighting.setQuality(tier);
      vegetation.setDensity(next.grassDensity);
      butterflies.setCount(next.butterflyCount);
    },
    resetCamera: () => cameraController.reset(),
    getStats,
    getButterflyPositions: () => butterflies.getPositions(),
    dispose: () => {
      if (disposed) return;
      disposed = true;
      if (timeoutId !== undefined) clearTimeout(timeoutId);
      resolveFirstFrames?.();
      resolveFirstFrames = null;
      engine.stopRenderLoop();
      butterflies.dispose();
      vegetation.dispose();
      lighting.dispose();
      cameraController.dispose();
      materials.dispose();
      scene.dispose();
      created.dispose();
    },
  };
}
