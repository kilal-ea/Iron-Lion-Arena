import { Camera, FreeCamera, Vector3, type Scene } from '@babylonjs/core';
import { ARENA_DIM } from '../arena/dimensions';
import { clamp } from '../materials/noise';

export interface ObstacleCircle {
  x: number;
  z: number;
  radius: number;
  height: number;
}

interface ObstacleBox {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

export interface FirstPersonOptions {
  getHeight: (x: number, z: number) => number;
  rockObstacles?: ObstacleCircle[];
  onPointerLockChange?: (locked: boolean) => void;
}

/**
 * Single continuous first-person exploration camera placed inside the 40m × 40m Iron Lion courtyard.
 *
 * Features:
 * - Natural human eye-level height (1.70m above terrain heightfield)
 * - Natural 90° horizontal FOV (FOVMODE_HORIZONTAL_FIXED — zero fisheye distortion!)
 * - Pointer lock mouse look (left-click to capture, ESC to release) + smooth drag-look fallback
 *   so looking around still works inside restricted iframe previews
 * - Clamped vertical pitch (±75.6°) to prevent camera flipping
 * - Smooth normalized WASD & Arrow-key movement relative to camera facing direction
 * - Lightweight exact geometric collisions against curtain walls, stepped buttresses,
 *   corner bastion towers, projecting South Gatehouse piers/doors, central well curb, and tall boulders
 * - Zero automatic orbiting, zero auto-rotation, zero preset camera jumps
 */
export class CameraController {
  public readonly camera: FreeCamera;

  private readonly canvas: HTMLCanvasElement;
  private readonly getHeight: (x: number, z: number) => number;
  private readonly onPointerLockChange?: (locked: boolean) => void;

  private readonly eyeHeight = 1.7;
  private readonly playerRadius = 0.56;
  private readonly walkSpeed = 4.6;
  private readonly sprintSpeed = 7.0;
  private readonly lookSensitivity = 0.0021;
  private readonly dragSensitivity = 0.0032;
  private readonly minPitch = -1.32;
  private readonly maxPitch = 1.32;

  private readonly spawnX = 0;
  private readonly spawnZ = -13.0;
  private readonly spawnYaw = 0; // +Z facing North across the meadow directly toward the central well
  private readonly spawnPitch = 0.025;

  private yaw = 0;
  private pitch = 0.025;
  private posX = 0;
  private posZ = -13.0;
  private currentY = 1.7;
  private velX = 0;
  private velZ = 0;

  private readonly keys = new Set<string>();
  private pointerLocked = false;
  private isDragging = false;
  private lastDragX = 0;
  private lastDragY = 0;

  private readonly boxes: ObstacleBox[] = [];
  private readonly circles: ObstacleCircle[] = [];
  private readonly cleanupListeners: () => void;

  constructor(scene: Scene, canvas: HTMLCanvasElement, options: FirstPersonOptions) {
    this.canvas = canvas;
    this.getHeight = options.getHeight;
    this.onPointerLockChange = options.onPointerLockChange;

    this.buildColliders(options.rockObstacles ?? []);

    this.posX = this.spawnX;
    this.posZ = this.spawnZ;
    this.yaw = this.spawnYaw;
    this.pitch = this.spawnPitch;
    this.currentY = this.getHeight(this.posX, this.posZ) + this.eyeHeight;

    this.camera = new FreeCamera(
      'arena_fp_camera',
      new Vector3(this.posX, this.currentY, this.posZ),
      scene,
    );
    // Horizontal-fixed 90° FOV keeps a crisp natural 85–95° FPS lens without vertical-FOV fisheye!
    this.camera.fovMode = Camera.FOVMODE_HORIZONTAL_FIXED;
    this.camera.fov = (90 * Math.PI) / 180;
    this.camera.minZ = 0.08;
    this.camera.maxZ = 420;
    // Babylon.js applies Euler rotation in YXZ order (yaw -> pitch -> roll) by default
    this.camera.rotation.set(this.pitch, this.yaw, 0);
    // Detach Babylon's built-in camera handlers so our unified WASD/Arrow + pointer-lock controller owns input cleanly
    this.camera.inputs.clear();

    scene.activeCamera = this.camera;

    const handleKeyDown = (e: KeyboardEvent) => {
      const code = e.code;
      if (
        code === 'KeyW' ||
        code === 'KeyA' ||
        code === 'KeyS' ||
        code === 'KeyD' ||
        code === 'ArrowUp' ||
        code === 'ArrowDown' ||
        code === 'ArrowLeft' ||
        code === 'ArrowRight' ||
        code === 'ShiftLeft' ||
        code === 'ShiftRight'
      ) {
        // Ignore movement keys if typing inside any form control
        const tag = (e.target as HTMLElement | null)?.tagName;
        if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
        this.keys.add(code);
        if (code.startsWith('Arrow')) {
          e.preventDefault();
        }
      }
    };

    const handleKeyUp = (e: KeyboardEvent) => {
      this.keys.delete(e.code);
    };

    const clearKeys = () => {
      this.keys.clear();
      this.isDragging = false;
    };

    const handlePointerLockChange = () => {
      this.pointerLocked = document.pointerLockElement === this.canvas;
      if (this.pointerLocked) {
        this.isDragging = false;
      }
      this.onPointerLockChange?.(this.pointerLocked);
    };

    const handlePointerLockError = () => {
      this.pointerLocked = false;
      this.onPointerLockChange?.(false);
    };

    const handleMouseMove = (e: MouseEvent) => {
      if (this.pointerLocked) {
        this.yaw += e.movementX * this.lookSensitivity;
        this.pitch = clamp(this.pitch + e.movementY * this.lookSensitivity, this.minPitch, this.maxPitch);
      } else if (this.isDragging) {
        const dx = e.clientX - this.lastDragX;
        const dy = e.clientY - this.lastDragY;
        this.lastDragX = e.clientX;
        this.lastDragY = e.clientY;
        this.yaw += dx * this.dragSensitivity;
        this.pitch = clamp(this.pitch + dy * this.dragSensitivity, this.minPitch, this.maxPitch);
      }
    };

    const handlePointerDown = (e: PointerEvent) => {
      if (e.button !== 0) return;
      this.lastDragX = e.clientX;
      this.lastDragY = e.clientY;
      this.isDragging = true;
      // Left-click captures pointer when not already locked (gracefully ignored if iframe blocks lock)
      if (!this.pointerLocked && document.pointerLockElement !== this.canvas) {
        this.requestPointerLock();
      }
    };

    const handlePointerUp = () => {
      this.isDragging = false;
    };

    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('keyup', handleKeyUp);
    window.addEventListener('blur', clearKeys);
    document.addEventListener('visibilitychange', clearKeys);
    document.addEventListener('pointerlockchange', handlePointerLockChange);
    document.addEventListener('pointerlockerror', handlePointerLockError);
    document.addEventListener('mousemove', handleMouseMove);
    canvas.addEventListener('pointerdown', handlePointerDown);
    window.addEventListener('pointerup', handlePointerUp);

    this.cleanupListeners = () => {
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('keyup', handleKeyUp);
      window.removeEventListener('blur', clearKeys);
      document.removeEventListener('visibilitychange', clearKeys);
      document.removeEventListener('pointerlockchange', handlePointerLockChange);
      document.removeEventListener('pointerlockerror', handlePointerLockError);
      document.removeEventListener('mousemove', handleMouseMove);
      canvas.removeEventListener('pointerdown', handlePointerDown);
      window.removeEventListener('pointerup', handlePointerUp);
    };
  }

  /** Builds exact lightweight architectural collision bounds directly from ARENA_DIM. */
  private buildColliders(rockObstacles: ObstacleCircle[]): void {
    const half = ARENA_DIM.halfInterior; // 20m

    // 1. Projecting South Gatehouse solid masonry piers + closed doors (-Z wall, frontZ = +1.65m -> z = -18.35m)
    const gateHalfW = ARENA_DIM.gate.blockWidth * 0.5 + 0.28; // includes battered plinth
    this.boxes.push({
      minX: -gateHalfW,
      maxX: gateHalfW,
      minZ: -half - 2.0,
      maxZ: -half + 1.68,
    });

    // 2. Four projecting flat-topped crenellated corner bastion towers (centered at ±20.85, plinth width 7.44m)
    const towerInner = half + 0.85 - (ARENA_DIM.cornerTowerSize + 0.64) * 0.5; // ~17.13m
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        this.boxes.push({
          minX: sx < 0 ? -half - 4 : towerInner,
          maxX: sx < 0 ? -towerInner : half + 4,
          minZ: sz < 0 ? -half - 4 : towerInner,
          maxZ: sz < 0 ? -towerInner : half + 4,
        });
      }
    }

    // 3. Stepped battered interior curtain wall buttresses
    const bw = ARENA_DIM.buttressWidth * 0.5;
    const bd = ARENA_DIM.buttressDepth + 0.14;
    for (const bx of [-11.5, 11.5]) {
      // South wall
      this.boxes.push({ minX: bx - bw, maxX: bx + bw, minZ: -half - 0.5, maxZ: -half + bd });
    }
    for (const bPos of [-11.2, -3.7, 3.7, 11.2]) {
      // North wall
      this.boxes.push({ minX: bPos - bw, maxX: bPos + bw, minZ: half - bd, maxZ: half + 0.5 });
      // West wall
      this.boxes.push({ minX: -half - 0.5, maxX: -half + bd, minZ: bPos - bw, maxZ: bPos + bw });
      // East wall
      this.boxes.push({ minX: half - bd, maxX: half + 0.5, minZ: bPos - bw, maxZ: bPos + bw });
    }

    // 4. Central limestone well curb (exact outer radius 1.52m — prevents entering shaft or clipping timber posts)
    this.circles.push({ x: 0, z: 0, radius: ARENA_DIM.well.outerRadius, height: ARENA_DIM.well.curbHeight });

    // 5. Tall natural limestone boulders (flat slabs and small pebbles remain freely walkable)
    for (const r of rockObstacles) {
      if (r.height > 0.25 && r.radius > 0.34) {
        this.circles.push({ x: r.x, z: r.z, radius: r.radius * 0.85, height: r.height });
      }
    }
  }

  public requestPointerLock(): void {
    try {
      const req = this.canvas.requestPointerLock?.() as unknown as Promise<void> | undefined;
      if (req && typeof req.catch === 'function') {
        req.catch(() => {
          // Silently keep drag-look fallback when pointer lock is blocked by browser/iframe
        });
      }
    } catch {
      // Safe fallback
    }
  }

  public exitPointerLock(): void {
    try {
      if (document.pointerLockElement) {
        document.exitPointerLock?.();
      }
    } catch {
      // Safe no-op
    }
  }

  public isPointerLocked(): boolean {
    return this.pointerLocked;
  }

  /** Returns the player to the courtyard starting position facing the central well (no preset tour). */
  public reset(): void {
    this.posX = this.spawnX;
    this.posZ = this.spawnZ;
    this.yaw = this.spawnYaw;
    this.pitch = this.spawnPitch;
    this.velX = 0;
    this.velZ = 0;
    this.currentY = this.getHeight(this.posX, this.posZ) + this.eyeHeight;
    this.camera.position.set(this.posX, this.currentY, this.posZ);
    this.camera.rotation.set(this.pitch, this.yaw, 0);
  }

  private resolveCollisions(): void {
    const r = this.playerRadius;
    const innerLimit = ARENA_DIM.halfInterior - ARENA_DIM.plinthDepth - r;

    // Curtain wall outer perimeter clamp
    this.posX = clamp(this.posX, -innerLimit, innerLimit);
    this.posZ = clamp(this.posZ, -innerLimit, innerLimit);

    // Resolve architectural box colliders (gatehouse, corner keeps, buttresses)
    for (let pass = 0; pass < 2; pass++) {
      for (let i = 0; i < this.boxes.length; i++) {
        const b = this.boxes[i];
        const closestX = clamp(this.posX, b.minX, b.maxX);
        const closestZ = clamp(this.posZ, b.minZ, b.maxZ);
        const dx = this.posX - closestX;
        const dz = this.posZ - closestZ;
        const d2 = dx * dx + dz * dz;
        if (d2 < r * r) {
          if (d2 > 1e-6) {
            const d = Math.sqrt(d2);
            const push = r - d;
            this.posX += (dx / d) * push;
            this.posZ += (dz / d) * push;
          } else {
            // Inside box fallback: push out along nearest face
            const left = Math.abs(this.posX - b.minX);
            const right = Math.abs(b.maxX - this.posX);
            const bottom = Math.abs(this.posZ - b.minZ);
            const top = Math.abs(b.maxZ - this.posZ);
            const m = Math.min(left, right, bottom, top);
            if (m === left) this.posX = b.minX - r;
            else if (m === right) this.posX = b.maxX + r;
            else if (m === bottom) this.posZ = b.minZ - r;
            else this.posZ = b.maxZ + r;
          }
        }
      }

      // Resolve circular colliders (central well curb + tall boulders)
      for (let i = 0; i < this.circles.length; i++) {
        const c = this.circles[i];
        const minDist = c.radius + r;
        const dx = this.posX - c.x;
        const dz = this.posZ - c.z;
        const d2 = dx * dx + dz * dz;
        if (d2 < minDist * minDist) {
          if (d2 > 1e-6) {
            const d = Math.sqrt(d2);
            this.posX = c.x + (dx / d) * minDist;
            this.posZ = c.z + (dz / d) * minDist;
          } else {
            this.posZ = c.z - minDist;
          }
        }
      }

      // Keep strictly inside outer wall perimeter after any push-out
      this.posX = clamp(this.posX, -innerLimit, innerLimit);
      this.posZ = clamp(this.posZ, -innerLimit, innerLimit);
    }
  }

  public update(dt: number): void {
    // Camera horizontal forward & right basis vectors derived directly from yaw
    const sinY = Math.sin(this.yaw);
    const cosY = Math.cos(this.yaw);

    let inputFwd = 0;
    let inputRight = 0;
    if (this.keys.has('KeyW') || this.keys.has('ArrowUp')) inputFwd += 1;
    if (this.keys.has('KeyS') || this.keys.has('ArrowDown')) inputFwd -= 1;
    if (this.keys.has('KeyD') || this.keys.has('ArrowRight')) inputRight += 1;
    if (this.keys.has('KeyA') || this.keys.has('ArrowLeft')) inputRight -= 1;

    // Normalize diagonal input so diagonal movement NEVER moves faster than cardinal movement
    const inputLen = Math.hypot(inputFwd, inputRight);
    if (inputLen > 1) {
      inputFwd /= inputLen;
      inputRight /= inputLen;
    }

    const sprinting = this.keys.has('ShiftLeft') || this.keys.has('ShiftRight');
    const speed = sprinting ? this.sprintSpeed : this.walkSpeed;

    // Babylon left-handed Y-up: yaw=0 faces +Z, right vector is (+cosY, 0, -sinY)
    const targetVx = (sinY * inputFwd + cosY * inputRight) * speed;
    const targetVz = (cosY * inputFwd - sinY * inputRight) * speed;

    const damp = 1 - Math.exp(-12 * dt);
    this.velX += (targetVx - this.velX) * damp;
    this.velZ += (targetVz - this.velZ) * damp;

    if (Math.abs(this.velX) > 1e-4 || Math.abs(this.velZ) > 1e-4) {
      this.posX += this.velX * dt;
      this.posZ += this.velZ * dt;
      this.resolveCollisions();
    }

    // Smoothly track human eye-level height above the undulating courtyard meadow
    const targetY = this.getHeight(this.posX, this.posZ) + this.eyeHeight;
    this.currentY += (targetY - this.currentY) * (1 - Math.exp(-14 * dt));

    this.camera.position.set(this.posX, this.currentY, this.posZ);
    this.camera.rotation.set(this.pitch, this.yaw, 0);
  }

  public dispose(): void {
    this.exitPointerLock();
    this.cleanupListeners();
    this.camera.dispose();
  }
}
