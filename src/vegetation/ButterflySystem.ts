import {
  Color3,
  MeshBuilder,
  PBRMaterial,
  RawTexture,
  Texture,
  TransformNode,
  Vector3,
  VertexData,
  Mesh,
  type Scene,
} from '@babylonjs/core';
import { ARENA_DIM } from '../arena/dimensions';
import { clamp, createRng } from '../materials/noise';

type ButterflySpecies = 'brimstone' | 'white' | 'tortoiseshell' | 'common_blue';
type FlightState = 'cruising' | 'hovering' | 'landing' | 'resting' | 'takeoff';

interface ButterflyAgent {
  species: ButterflySpecies;
  root: TransformNode;
  leftWing: Mesh;
  rightWing: Mesh;
  shadowDisc: Mesh;
  pos: Vector3;
  vel: Vector3;
  target: Vector3;
  state: FlightState;
  stateTimer: number;
  wingPhase: number;
  wingFreq: number;
  speed: number;
  yaw: number;
  bobPhase: number;
  glideCooldown: number;
  scale: number;
}

export interface ButterflySystemResult {
  root: TransformNode;
  count: number;
  update: (dt: number) => void;
  setCount: (targetCount: number) => void;
  getPositions: () => { x: number; y: number; z: number; state: string; wingAngle: number }[];
  dispose: () => void;
}

const SPECIES_LIST: ButterflySpecies[] = ['brimstone', 'white', 'tortoiseshell', 'common_blue'];

/** Generates a detailed painted RGBA European butterfly wing texture (right wing profile, u=0 inner hinge, u=1 outer tip). */
function createWingTexture(scene: Scene, species: ButterflySpecies): RawTexture {
  const w = 64;
  const h = 64;
  const data = new Uint8Array(w * h * 4);

  let base: [number, number, number];
  let edge: [number, number, number];
  let spot: [number, number, number];

  if (species === 'brimstone') {
    base = [238, 224, 96];
    edge = [196, 184, 52];
    spot = [212, 118, 42];
  } else if (species === 'white') {
    base = [242, 240, 228];
    edge = [62, 60, 56];
    spot = [54, 52, 48];
  } else if (species === 'tortoiseshell') {
    base = [218, 108, 44];
    edge = [42, 34, 28];
    spot = [242, 214, 128];
  } else {
    base = [92, 146, 220];
    edge = [56, 72, 114];
    spot = [226, 232, 240];
  }

  for (let py = 0; py < h; py++) {
    const v = py / (h - 1); // 0 = rear hindwing tip, 1 = front forewing tip
    for (let px = 0; px < w; px++) {
      const u = px / (w - 1); // 0 = body hinge, 1 = outer wing tip
      // Dual-lobed organic forewing + hindwing silhouette
      const foreEnv = Math.sin(clamp((v - 0.34) / 0.66, 0, 1) * Math.PI);
      const hindEnv = Math.sin(clamp(v / 0.56, 0, 1) * Math.PI) * 0.78;
      const maxU = Math.max(
        foreEnv * (0.94 - Math.pow(Math.max(0, 0.72 - v), 2) * 0.6),
        hindEnv * 0.74,
      );

      const inside = u >= 0.02 && u <= maxU;
      const idx = (py * w + px) * 4;
      if (!inside) {
        data[idx] = 0;
        data[idx + 1] = 0;
        data[idx + 2] = 0;
        data[idx + 3] = 0;
        continue;
      }

      const borderDist = (maxU - u) / Math.max(0.15, maxU);
      const vein = Math.abs(Math.sin((v - 0.45) * 26 - u * 4)) < 0.08 ? 0.86 : 1.0;

      let r = base[0];
      let g = base[1];
      let b = base[2];

      // Dark outer border markings
      const borderWidth = species === 'tortoiseshell' ? 0.22 : species === 'white' ? 0.16 : 0.1;
      if (borderDist < borderWidth && v > 0.25) {
        const m = species === 'brimstone' ? 0.42 : 0.88;
        r = r * (1 - m) + edge[0] * m;
        g = g * (1 - m) + edge[1] * m;
        b = b * (1 - m) + edge[2] * m;
      }

      // Characteristic species wing spots
      const d1 = Math.hypot((u - 0.46) * 1.4, v - 0.68);
      const d2 = Math.hypot((u - 0.34) * 1.5, v - 0.32);
      if (
        (species === 'brimstone' && (d1 < 0.08 || d2 < 0.07)) ||
        (species === 'white' && d1 < 0.095) ||
        (species === 'tortoiseshell' && (d1 < 0.11 || (v > 0.74 && u > 0.24 && u < 0.62))) ||
        (species === 'common_blue' && borderDist < 0.12)
      ) {
        r = spot[0];
        g = spot[1];
        b = spot[2];
      }

      data[idx] = Math.round(clamp(r * vein, 0, 255));
      data[idx + 1] = Math.round(clamp(g * vein, 0, 255));
      data[idx + 2] = Math.round(clamp(b * vein, 0, 255));
      data[idx + 3] = 255;
    }
  }

  const tex = RawTexture.CreateRGBATexture(
    data,
    w,
    h,
    scene,
    false,
    false,
    Texture.BILINEAR_SAMPLINGMODE,
  );
  tex.hasAlpha = true;
  tex.gammaSpace = true;
  return tex;
}

/** Creates one hinged wing mesh (hinge lies strictly along x = 0, extending outward along +X for right or -X for left). */
function createWingMesh(scene: Scene, name: string, side: -1 | 1): Mesh {
  const halfSpan = 0.115;
  const halfLen = 0.11;
  const xOuter = side * halfSpan;

  const positions = [
    0, 0, -halfLen,
    xOuter, 0.008, -halfLen,
    xOuter, 0.008, halfLen,
    0, 0, halfLen,
  ];
  const uvs = [0, 0, 1, 0, 1, 1, 0, 1];
  const indices = side === 1 ? [0, 1, 2, 0, 2, 3] : [0, 2, 1, 0, 3, 2];
  const normals: number[] = [];
  VertexData.ComputeNormals(positions, indices, normals);

  const mesh = new Mesh(name, scene);
  const vd = new VertexData();
  vd.positions = positions;
  vd.indices = indices;
  vd.normals = normals;
  vd.uvs = uvs;
  vd.applyToMesh(mesh, false);
  return mesh;
}

function createShadowBlobTexture(scene: Scene): RawTexture {
  const s = 32;
  const data = new Uint8Array(s * s * 4);
  for (let y = 0; y < s; y++) {
    for (let x = 0; x < s; x++) {
      const dx = (x / (s - 1)) * 2 - 1;
      const dy = (y / (s - 1)) * 2 - 1;
      const d = Math.hypot(dx, dy);
      const a = clamp(1 - d, 0, 1);
      const idx = (y * s + x) * 4;
      data[idx] = 16;
      data[idx + 1] = 18;
      data[idx + 2] = 12;
      data[idx + 3] = Math.round(a * a * 92);
    }
  }
  const tex = RawTexture.CreateRGBATexture(data, s, s, scene, false, false, Texture.BILINEAR_SAMPLINGMODE);
  tex.hasAlpha = true;
  return tex;
}

/**
 * Living animated butterfly system populating the enclosed 40m × 40m castle courtyard.
 * Features 4 European species, hinged wing flapping with natural gliding pauses,
 * irregular 3D steering around wildflowers and grass, occasional landing/basking/takeoff,
 * and subtle projected ground contact shadows beneath low-flying butterflies.
 */
export function buildButterflySystem(
  scene: Scene,
  initialCount: number,
  getHeight: (x: number, z: number) => number,
  flowerAnchors: Vector3[],
): ButterflySystemResult {
  const root = new TransformNode('butterflies_root', scene);
  const rng = createRng(8821);
  const half = ARENA_DIM.halfInterior - 2.4;

  const speciesMats = new Map<ButterflySpecies, PBRMaterial>();
  const textures: RawTexture[] = [];
  for (const sp of SPECIES_LIST) {
    const tex = createWingTexture(scene, sp);
    textures.push(tex);
    const mat = new PBRMaterial(`mat_butterfly_${sp}`, scene);
    mat.albedoTexture = tex;
    mat.useAlphaFromAlbedoTexture = true;
    mat.transparencyMode = PBRMaterial.PBRMATERIAL_ALPHATEST;
    mat.alphaCutOff = 0.35;
    mat.metallic = 0.0;
    mat.roughness = 0.62;
    mat.backFaceCulling = false;
    mat.twoSidedLighting = true;
    mat.environmentIntensity = 1.0;
    mat.emissiveColor =
      sp === 'brimstone'
        ? new Color3(0.08, 0.07, 0.02)
        : sp === 'white'
          ? new Color3(0.08, 0.08, 0.07)
          : sp === 'tortoiseshell'
            ? new Color3(0.06, 0.03, 0.01)
            : new Color3(0.03, 0.05, 0.09);
    speciesMats.set(sp, mat);
  }

  const bodyMat = new PBRMaterial('mat_butterfly_body', scene);
  bodyMat.albedoColor = new Color3(0.14, 0.13, 0.11);
  bodyMat.roughness = 0.85;
  bodyMat.metallic = 0.0;

  const shadowTex = createShadowBlobTexture(scene);
  textures.push(shadowTex);
  const shadowMat = new PBRMaterial('mat_butterfly_shadow', scene);
  shadowMat.albedoTexture = shadowTex;
  shadowMat.useAlphaFromAlbedoTexture = true;
  shadowMat.transparencyMode = PBRMaterial.PBRMATERIAL_ALPHABLEND;
  shadowMat.unlit = true;
  shadowMat.zOffset = -3;

  const maxAgents = 48;
  const agents: ButterflyAgent[] = [];

  const pickTarget = (preferFlower: boolean): Vector3 => {
    if (preferFlower && flowerAnchors.length > 0) {
      const a = flowerAnchors[Math.floor(rng() * flowerAnchors.length)];
      return new Vector3(
        a.x + (rng() - 0.5) * 1.4,
        a.y + 0.04 + rng() * 0.25,
        a.z + (rng() - 0.5) * 1.4,
      );
    }
    let tx = (rng() * 2 - 1) * half;
    let tz = (rng() * 2 - 1) * half;
    // Keep clear of the central stone well structure interior
    if (Math.hypot(tx, tz) < 3.6) {
      const ang = Math.atan2(tz, tx);
      tx = Math.cos(ang) * 5.2;
      tz = Math.sin(ang) * 5.2;
    }
    return new Vector3(tx, getHeight(tx, tz) + 0.55 + rng() * 2.4, tz);
  };

  for (let i = 0; i < maxAgents; i++) {
    const species = SPECIES_LIST[i % SPECIES_LIST.length];
    const bRoot = new TransformNode(`butterfly_${i}`, scene);
    bRoot.parent = root;

    const body = MeshBuilder.CreateCylinder(`bf_body_${i}`, { diameter: 0.018, height: 0.12, tessellation: 5 }, scene);
    body.rotation.x = Math.PI * 0.5;
    body.material = bodyMat;
    body.parent = bRoot;

    const leftWing = createWingMesh(scene, `bf_lw_${i}`, -1);
    leftWing.material = speciesMats.get(species) ?? bodyMat;
    leftWing.parent = bRoot;

    const rightWing = createWingMesh(scene, `bf_rw_${i}`, 1);
    rightWing.material = speciesMats.get(species) ?? bodyMat;
    rightWing.parent = bRoot;

    const shadowDisc = MeshBuilder.CreateGround(`bf_sh_${i}`, { width: 0.24, height: 0.24 }, scene);
    shadowDisc.material = shadowMat;
    shadowDisc.parent = root;

    // Seed first group near the sunlit well wildflowers & meadow foreground so they are immediately visible!
    let startPos: Vector3;
    if (i < 12) {
      const ang = (i / 12) * Math.PI * 2 + rng() * 0.4;
      const rad = 3.2 + rng() * 5.2;
      startPos = new Vector3(Math.cos(ang) * rad, 0.72 + rng() * 1.45, Math.sin(ang) * rad);
    } else {
      startPos = pickTarget(rng() < 0.45);
    }
    bRoot.position.copyFrom(startPos);

    const scale = 0.85 + rng() * 0.45;
    bRoot.scaling.setAll(scale);

    const yaw = rng() * Math.PI * 2;
    const speed = 0.85 + rng() * 1.15;
    const agent: ButterflyAgent = {
      species,
      root: bRoot,
      leftWing,
      rightWing,
      shadowDisc,
      pos: startPos,
      vel: new Vector3(Math.sin(yaw) * speed, 0, Math.cos(yaw) * speed),
      target: pickTarget(rng() < 0.65),
      state: rng() < 0.14 ? 'hovering' : 'cruising',
      stateTimer: 1.5 + rng() * 5.0,
      wingPhase: rng() * Math.PI * 2,
      wingFreq: 7.5 + rng() * 4.5,
      speed,
      yaw,
      bobPhase: rng() * Math.PI * 2,
      glideCooldown: 2 + rng() * 4,
      scale,
    };
    const enabled = i < initialCount;
    bRoot.setEnabled(enabled);
    shadowDisc.setEnabled(enabled);
    agents.push(agent);
  }

  let activeCount = Math.min(maxAgents, Math.max(0, initialCount));
  const tmpDir = new Vector3();

  const update = (dt: number) => {
    for (let i = 0; i < activeCount; i++) {
      const a = agents[i];
      a.stateTimer -= dt;
      a.bobPhase += dt * 2.8;
      a.glideCooldown -= dt;

      let targetWingAngle = 0;

      if (a.state === 'resting') {
        // Gentle slow breathing wing opening while perched on a flower
        a.wingPhase += dt * 0.85;
        targetWingAngle = 0.25 + Math.sin(a.wingPhase) * 0.22;
        if (a.stateTimer <= 0) {
          a.state = 'takeoff';
          a.stateTimer = 0.75 + rng() * 0.45;
          a.target = pickTarget(false);
        }
      } else {
        // Irregular rapid wing flapping with natural mid-air glides
        const isGliding = a.state === 'cruising' && a.glideCooldown < 0 && a.glideCooldown > -0.45;
        if (a.glideCooldown <= -0.45) {
          a.glideCooldown = 2.4 + rng() * 4.2;
        }
        const freqBoost = a.state === 'takeoff' ? 1.5 : a.state === 'hovering' ? 1.18 : 1.0;
        a.wingPhase += dt * a.wingFreq * freqBoost;
        targetWingAngle = isGliding ? 0.14 : Math.sin(a.wingPhase) * 0.96;

        // Steering toward target with organic flutter wobble
        tmpDir.copyFrom(a.target).subtractInPlace(a.pos);
        const dist = tmpDir.length();
        if (dist > 0.001) {
          tmpDir.scaleInPlace(1 / dist);
        }

        const desiredSpeed =
          a.state === 'takeoff'
            ? a.speed * 1.25
            : a.state === 'landing'
              ? Math.max(0.3, dist * 0.8)
              : a.state === 'hovering'
                ? 0.35
                : a.speed;

        // Perpendicular sway so paths weave gracefully instead of straight lines
        const swayX = Math.sin(a.bobPhase * 1.7 + i) * 0.42;
        const swayZ = Math.cos(a.bobPhase * 1.3 + i * 2.1) * 0.42;
        const swayY = Math.sin(a.bobPhase * 2.9 + i * 0.7) * 0.28;

        const blend = Math.min(1, dt * (a.state === 'takeoff' ? 3.5 : 2.1));
        a.vel.x += (tmpDir.x * desiredSpeed + swayX - a.vel.x) * blend;
        a.vel.y += (tmpDir.y * desiredSpeed + swayY - a.vel.y) * blend;
        a.vel.z += (tmpDir.z * desiredSpeed + swayZ - a.vel.z) * blend;

        a.pos.addInPlaceFromFloats(a.vel.x * dt, a.vel.y * dt, a.vel.z * dt);

        // Keep safely inside the enclosed 40×40 castle courtyard and above undulating meadow floor
        a.pos.x = clamp(a.pos.x, -half, half);
        a.pos.z = clamp(a.pos.z, -half, half);
        const groundY = getHeight(a.pos.x, a.pos.z);
        if (a.pos.y < groundY + 0.16) {
          a.pos.y = groundY + 0.16;
          a.vel.y = Math.abs(a.vel.y) + 0.25;
        }
        if (a.pos.y > 4.1) {
          a.pos.y = 4.1;
          a.vel.y = -0.35;
        }

        // Smooth heading rotation
        const hSpeed = Math.hypot(a.vel.x, a.vel.z);
        if (hSpeed > 0.08) {
          const desiredYaw = Math.atan2(a.vel.x, a.vel.z);
          let dy = ((desiredYaw - a.yaw + Math.PI) % (Math.PI * 2)) - Math.PI;
          if (dy < -Math.PI) dy += Math.PI * 2;
          a.yaw += dy * Math.min(1, dt * 5.0);
        }

        // State transitions
        if (a.state === 'cruising' && (dist < 0.7 || a.stateTimer <= 0)) {
          if (rng() < 0.52) {
            a.state = 'hovering';
            a.stateTimer = 1.6 + rng() * 2.4;
          } else {
            a.target = pickTarget(rng() < 0.65);
            a.stateTimer = 2.8 + rng() * 4.5;
          }
        } else if (a.state === 'hovering' && a.stateTimer <= 0) {
          if (rng() < 0.42 && flowerAnchors.length > 0) {
            a.state = 'landing';
            a.target = pickTarget(true);
            a.stateTimer = 2.4;
          } else {
            a.state = 'cruising';
            a.target = pickTarget(rng() < 0.55);
            a.stateTimer = 3.2 + rng() * 5.2;
          }
        } else if (a.state === 'landing' && (dist < 0.24 || a.stateTimer <= 0)) {
          a.state = 'resting';
          a.stateTimer = 2.0 + rng() * 3.8;
        } else if (a.state === 'takeoff' && a.stateTimer <= 0) {
          a.state = 'cruising';
          a.stateTimer = 3.2 + rng() * 5.0;
        }
      }

      a.root.position.copyFrom(a.pos);
      a.root.rotation.y = a.yaw;
      a.root.rotation.x = a.state === 'resting' ? 0.14 : -clamp(a.vel.y * 0.28, -0.32, 0.32);
      a.leftWing.rotation.z = -targetWingAngle;
      a.rightWing.rotation.z = targetWingAngle;

      // Subtle projected shadow blob beneath low-flying butterflies
      const gY = getHeight(a.pos.x, a.pos.z);
      const heightAbove = Math.max(0.05, a.pos.y - gY);
      const showShadow = heightAbove < 2.6;
      a.shadowDisc.setEnabled(showShadow);
      if (showShadow) {
        a.shadowDisc.position.set(a.pos.x + heightAbove * 0.22, gY + 0.025, a.pos.z + heightAbove * 0.18);
        const sScale = clamp(1.15 - heightAbove * 0.25, 0.45, 1.1) * a.scale;
        a.shadowDisc.scaling.set(sScale, 1, sScale);
      }
    }
  };

  const setCount = (targetCount: number) => {
    activeCount = Math.min(maxAgents, Math.max(0, targetCount));
    for (let i = 0; i < maxAgents; i++) {
      const en = i < activeCount;
      agents[i].root.setEnabled(en);
      agents[i].shadowDisc.setEnabled(en);
    }
  };

  const getPositions = () =>
    agents.slice(0, activeCount).map((a) => ({
      x: Number(a.pos.x.toFixed(3)),
      y: Number(a.pos.y.toFixed(3)),
      z: Number(a.pos.z.toFixed(3)),
      state: a.state,
      wingAngle: Number(a.rightWing.rotation.z.toFixed(3)),
    }));

  return {
    root,
    get count() {
      return activeCount;
    },
    update,
    setCount,
    getPositions,
    dispose: () => {
      for (const mat of speciesMats.values()) mat.dispose();
      bodyMat.dispose();
      shadowMat.dispose();
      for (const t of textures) t.dispose();
      root.dispose();
    },
  };
}
