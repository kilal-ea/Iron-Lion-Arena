import { Color4, Scene } from '@babylonjs/core';
import { createEngine } from '../engine/createEngine';
import {
  QUALITY_PROFILES,
  type ArenaStats,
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
  setLightingPreset: (preset: LightingPreset) => void;
  setQuality: (tier: QualityTier) => void;
  requestPointerLock: () => void;
  exitPointerLock: () => void;
  resetCamera: () => void;
  getStats: () => ArenaStats;
  getButterflyPositions: () => { x: number; y: number; z: number; state: string; wingAngle: number }[];
  dispose: () => void;
}

export interface ArenaBuildCallbacks {
  onProgress?: (label: string) => void;
  onStats?: (stats: ArenaStats) => void;
  onPointerLockChange?: (locked: boolean) => void;
  onContextLost?: () => void;
  onContextRestored?: () => void;
}

/**
 * Orchestrates engine creation, PBR materials, modular 40m × 40m castle courtyard,
 * spatial-chunked multi-LOD thin-blade grass with GPU wind, free-flight sculpted butterflies,
 * single continuous first-person exploration camera with exact architectural collisions,
 * and scalable Low / Medium / High / Ultra quality profiles.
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

  await new Promise((r) => requestAnimationFrame(r));

  callbacks.onProgress?.('Preparing limestone, oak, and iron materials');
  const materials = new MaterialLibrary(scene);
  materials.setGroundQuality(profile.groundAnisotropy, profile.groundTexSize);
  await new Promise((r) => requestAnimationFrame(r));

  callbacks.onProgress?.('Building 40m × 40m castle courtyard');
  const floor = buildArenaFloor(scene, materials);
  const outer = buildOuterLandscape(scene, materials);
  const walls = buildStoneWalls(scene, materials);

  callbacks.onProgress?.('Carving gatehouse and central well');
  const gate = buildSouthGate(scene, materials);
  const well = buildCentralWell(scene, materials);

  let disposed = false;
  let lightingRef: LightingSystem | null = null;

  callbacks.onProgress?.('Planting meadow grass and wildflowers');
  const vegetation = buildVegetationSystem(
    scene,
    materials,
    profile,
    floor.getHeight,
    floor.isOnPath,
    floor.rocks.getRockClearance,
    floor.rocks.getRockEdgeBias,
    () => {
      if (!disposed && lightingRef) {
        lightingRef.setExtraShadowCasters(vegetation.getShadowCasters());
      }
    },
  );
  const butterflies = buildButterflySystem(
    scene,
    profile.butterflyCount,
    floor.getHeight,
    vegetation.flowerAnchors,
  );

  callbacks.onProgress?.('Calibrating daylight and first-person camera');
  const cameraController = new CameraController(scene, canvas, {
    getHeight: floor.getHeight,
    rockObstacles: floor.rocks.footprints,
    onPointerLockChange: callbacks.onPointerLockChange,
  });
  const lighting = new LightingSystem(scene, cameraController.camera, initialLighting, initialQuality);
  lightingRef = lighting;

  lighting.registerShadowCasters([
    ...walls.shadowCasters,
    ...gate.shadowCasters,
    ...well.shadowCasters,
  ]);
  // Kick off cached GLB grass clump loading (frame 1 renders immediately with matched procedural LODs)
  void vegetation.loadGlbAssets(() => disposed);

  const staticInstances =
    floor.instanceCount +
    outer.instanceCount +
    walls.instanceCount +
    well.instanceCount;

  let lastFrameTime = performance.now();
  let statsTimer = 0;
  let renderedFrames = 0;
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
      vegetation.update(dt, cameraController.camera.position);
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
        instanceCount: staticInstances + vegetation.instanceCount,
        butterflyCount: butterflies.count,
        fps: Math.round(engine.getFps()),
      });
    }
  });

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
    instanceCount: staticInstances + vegetation.instanceCount,
    butterflyCount: butterflies.count,
    fps: Math.round(engine.getFps()),
  });

  return {
    backend,
    setLightingPreset: (preset) => lighting.applyPreset(preset),
    setQuality: (tier) => {
      const next = QUALITY_PROFILES[tier];
      materials.setGroundQuality(next.groundAnisotropy, next.groundTexSize);
      lighting.setQuality(tier);
      vegetation.applyQuality(next);
      lighting.setExtraShadowCasters(vegetation.getShadowCasters());
      butterflies.setCount(next.butterflyCount);
    },
    requestPointerLock: () => cameraController.requestPointerLock(),
    exitPointerLock: () => cameraController.exitPointerLock(),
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
