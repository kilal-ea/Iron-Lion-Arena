import { ArcRotateCamera, Vector3, type Scene } from '@babylonjs/core';
import type { CameraPresetId } from '../engine/types';

export interface CameraPresetSpec {
  id: CameraPresetId;
  label: string;
  alpha: number;
  beta: number;
  radius: number;
  target: Vector3;
}

/**
 * Curated inspection presets covering the entire 40m × 40m enclosed medieval castle courtyard,
 * monumental South Gatehouse, scaled central well, beveled wall masonry, meadow grass & butterflies,
 * and overhead plan verification.
 */
export const CAMERA_PRESETS: Record<CameraPresetId, CameraPresetSpec> = {
  overview: {
    id: 'overview',
    label: 'Overview',
    // Interior elevated NE angle matching the approved reference composition:
    // completely enclosed inside the 40×40 courtyard — full gatehouse & corner keeps uncropped with sky above!
    alpha: 1.0,
    beta: 1.28,
    radius: 29.2,
    target: new Vector3(-0.8, 5.4, -7.2),
  },
  gate: {
    id: 'gate',
    label: 'South Gate',
    // Centered framing of the monumental wide flat-topped South Gatehouse, Lion shield, portcullis & oak doors
    alpha: 1.54,
    beta: 1.38,
    radius: 17.5,
    target: new Vector3(0, 6.2, -18.5),
  },
  well: {
    id: 'well',
    label: 'Central Well',
    // Elevated front-3/4 view peering beneath the gable eave over the stone curb so the
    // full well structure stays framed while revealing the reflective water surface at y=-2.20m
    alpha: 1.32,
    beta: 0.52,
    radius: 6.8,
    target: new Vector3(0, 0.85, 0),
  },
  walls: {
    id: 'walls',
    label: 'Walls & Relief',
    // Interior angle showcasing flat-topped crenellated corner keep, stepped buttresses & timber wall-walk
    alpha: -0.45,
    beta: 1.24,
    radius: 22.0,
    target: new Vector3(-11.0, 8.2, -5.0),
  },
  meadow: {
    id: 'meadow',
    label: 'Meadow',
    // Low natural eye-level view across dense golden-olive grass, wildflowers, cobbled crossroad & butterflies
    alpha: 1.08,
    beta: 1.46,
    radius: 9.6,
    target: new Vector3(1.2, 0.72, 1.4),
  },
  plan: {
    id: 'plan',
    label: 'Top-Down Plan',
    // High vertical aerial view verifying all FOUR continuous connected walls, 4 corner towers & cruciform paths
    alpha: Math.PI * 0.5,
    beta: 0.08,
    radius: 78.0,
    target: new Vector3(0, 0, -0.5),
  },
};

export class CameraController {
  public readonly camera: ArcRotateCamera;
  private tweenActive = false;
  private tweenElapsed = 0;
  private tweenDuration = 0.72;
  private startAlpha = 0;
  private startBeta = 0;
  private startRadius = 0;
  private startTarget = new Vector3();
  private endAlpha = 0;
  private endBeta = 0;
  private endRadius = 0;
  private endTarget = new Vector3();
  private readonly scene: Scene;
  private activePreset: CameraPresetId = 'overview';

  constructor(scene: Scene, canvas: HTMLCanvasElement, initialPreset: CameraPresetId = 'overview') {
    this.scene = scene;
    const spec = CAMERA_PRESETS[initialPreset];

    this.camera = new ArcRotateCamera(
      'arena_orbit_camera',
      spec.alpha,
      spec.beta,
      spec.radius,
      spec.target.clone(),
      scene,
    );
    this.camera.fov = 0.88; // ~50° cinematic natural lens
    this.camera.minZ = 0.15;
    this.camera.maxZ = 420;

    // Smooth responsive orbit controls
    this.camera.inertia = 0.88;
    this.camera.angularSensibilityX = 850;
    this.camera.angularSensibilityY = 850;
    this.camera.wheelPrecision = 18;
    this.camera.panningSensibility = 120;
    this.camera.pinchPrecision = 50;

    // Prevent camera from diving underground or losing the castle
    this.camera.lowerRadiusLimit = 2.8;
    this.camera.upperRadiusLimit = 112;
    this.camera.lowerBetaLimit = 0.06;
    this.camera.upperBetaLimit = Math.PI / 2 - 0.03;

    this.camera.attachControl(canvas, true);

    // Cancel tween immediately if user grabs the camera
    const cancelTween = () => {
      this.tweenActive = false;
    };
    canvas.addEventListener('pointerdown', cancelTween);
    canvas.addEventListener('wheel', cancelTween, { passive: true });
    this.cleanupListeners = () => {
      canvas.removeEventListener('pointerdown', cancelTween);
      canvas.removeEventListener('wheel', cancelTween);
    };

    scene.activeCamera = this.camera;
  }

  private readonly cleanupListeners: () => void;

  public goToPreset(id: CameraPresetId, instant = false): void {
    const spec = CAMERA_PRESETS[id];
    this.activePreset = id;

    if (instant) {
      this.tweenActive = false;
      this.camera.alpha = spec.alpha;
      this.camera.beta = spec.beta;
      this.camera.radius = spec.radius;
      this.camera.target.copyFrom(spec.target);
      return;
    }

    this.startAlpha = this.camera.alpha;
    this.startBeta = this.camera.beta;
    this.startRadius = this.camera.radius;
    this.startTarget.copyFrom(this.camera.target);

    // Shortest angular path for alpha rotation
    let dAlpha = ((spec.alpha - this.startAlpha + Math.PI) % (Math.PI * 2)) - Math.PI;
    if (dAlpha < -Math.PI) dAlpha += Math.PI * 2;
    this.endAlpha = this.startAlpha + dAlpha;
    this.endBeta = spec.beta;
    this.endRadius = spec.radius;
    this.endTarget.copyFrom(spec.target);

    this.tweenElapsed = 0;
    this.tweenActive = true;
  }

  public reset(): void {
    this.goToPreset('overview');
  }

  public getActivePreset(): CameraPresetId {
    return this.activePreset;
  }

  public update(dt: number): void {
    if (!this.tweenActive) return;
    this.tweenElapsed += dt;
    const t = Math.min(1, this.tweenElapsed / this.tweenDuration);
    // Smooth cubic ease-out settling
    const ease = 1 - Math.pow(1 - t, 3);

    this.camera.alpha = this.startAlpha + (this.endAlpha - this.startAlpha) * ease;
    this.camera.beta = this.startBeta + (this.endBeta - this.startBeta) * ease;
    this.camera.radius = this.startRadius + (this.endRadius - this.startRadius) * ease;
    Vector3.LerpToRef(this.startTarget, this.endTarget, ease, this.camera.target);

    if (t >= 1) {
      this.tweenActive = false;
    }
  }

  public dispose(): void {
    this.cleanupListeners();
    this.camera.dispose();
  }
}
