import {
  Color3,
  Geometry,
  LoadAssetContainerAsync,
  Mesh,
  PBRMaterial,
  Texture,
  Vector3,
  VertexBuffer,
  VertexData,
  type AssetContainer,
  type Scene,
} from '@babylonjs/core';
import '@babylonjs/loaders/glTF';
import { GrassWindPlugin } from '../materials/GrassWindPlugin';

export const GRASS_PRIMARY_GLB = '/models/vegetation/grass-clump-v1-lod0.glb';
export const GRASS_MEADOW_GLB = '/models/vegetation/medium-meadow-grass-clump-25-cm-game-ready.glb';

export interface NormalizedGrassAsset {
  key: 'primary' | 'meadow';
  url: string;
  /** Single shared GPU Geometry reused by every vegetation cell via geometry.applyToMesh(mesh). */
  geometry: Geometry;
  material: PBRMaterial;
  windPlugin: GrassWindPlugin;
  /** Normalized real-world dimensions in meters (base shifted flush to y = 0). */
  width: number;
  height: number;
  depth: number;
  vertexCount: number;
  triangleCount: number;
  isOpaque: boolean;
  hasVertexColor: boolean;
  container: AssetContainer;
}

export interface LoadedGrassAssets {
  primary: NormalizedGrassAsset | null;
  meadow: NormalizedGrassAsset | null;
  dispose: () => void;
}

/**
 * Loads a GLB once via LoadAssetContainerAsync, safely extracts & dequantizes its geometry
 * into a reusable VertexData centered on X/Z with base flush at y = 0, bakes node transform,
 * normalizes uniform height, tunes its shared PBRMaterial for soft matte meadow foliage,
 * and attaches the dual GLSL/WGSL GPU GrassWindPlugin.
 */
async function loadAndNormalizeGrassGlb(
  scene: Scene,
  key: 'primary' | 'meadow',
  url: string,
  targetHeight: number,
  timeoutMs: number,
  isCancelled: () => boolean,
): Promise<NormalizedGrassAsset | null> {
  let container: AssetContainer | null = null;
  let timerId: ReturnType<typeof setTimeout> | undefined;

  try {
    const loadPromise = LoadAssetContainerAsync(url, scene);
    const timeoutPromise = new Promise<never>((_, reject) => {
      timerId = setTimeout(
        () => reject(new Error(`Timed out after ${timeoutMs}ms loading ${url}`)),
        timeoutMs,
      );
    });

    container = await Promise.race([loadPromise, timeoutPromise]);
    if (timerId !== undefined) clearTimeout(timerId);

    if (isCancelled() || scene.isDisposed) {
      container.dispose();
      return null;
    }

    // Locate the first drawable geometry mesh inside the container
    const sourceMesh = container.meshes.find(
      (m): m is Mesh => m instanceof Mesh && m.getTotalVertices() > 0 && m.getTotalIndices() > 0,
    );
    if (!sourceMesh) {
      console.warn(`Grass GLB contained no drawable mesh: ${url}`);
      container.dispose();
      return null;
    }

    // Ensure full ancestor transform hierarchy (including glTF __root__ handedness) is computed
    const ancestors: Mesh['parent'][] = [];
    let p = sourceMesh.parent;
    while (p) {
      ancestors.push(p);
      p = p.parent;
    }
    for (let i = ancestors.length - 1; i >= 0; i--) {
      ancestors[i]?.computeWorldMatrix(true);
    }
    const worldMatrix = sourceMesh.computeWorldMatrix(true).clone();
    const isMirrored = worldMatrix.determinant() < 0;

    // getVerticesData(..., true, true) automatically dequantizes KHR_mesh_quantization buffers into Float32Array
    const rawPos = sourceMesh.getVerticesData(VertexBuffer.PositionKind, true, true);
    const rawNorm = sourceMesh.getVerticesData(VertexBuffer.NormalKind, true, true);
    const rawUv = sourceMesh.getVerticesData(VertexBuffer.UVKind, true, true);
    const rawColor = sourceMesh.getVerticesData(VertexBuffer.ColorKind, true, true);
    const rawIndices = sourceMesh.getIndices(true, true);

    if (!rawPos || !rawIndices || rawPos.length === 0 || rawIndices.length === 0) {
      console.warn(`Grass GLB missing vertex/index buffers: ${url}`);
      container.dispose();
      return null;
    }

    const vertCount = rawPos.length / 3;
    const positions = new Float32Array(rawPos.length);
    const tmp = new Vector3();

    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    let minZ = Infinity;
    let maxZ = -Infinity;

    for (let i = 0; i < vertCount; i++) {
      const o = i * 3;
      tmp.set(rawPos[o], rawPos[o + 1], rawPos[o + 2]);
      Vector3.TransformCoordinatesToRef(tmp, worldMatrix, tmp);
      positions[o] = tmp.x;
      positions[o + 1] = tmp.y;
      positions[o + 2] = tmp.z;

      if (tmp.x < minX) minX = tmp.x;
      if (tmp.x > maxX) maxX = tmp.x;
      if (tmp.y < minY) minY = tmp.y;
      if (tmp.y > maxY) maxY = tmp.y;
      if (tmp.z < minZ) minZ = tmp.z;
      if (tmp.z > maxZ) maxZ = tmp.z;
    }

    const rawW = Math.max(0.001, maxX - minX);
    const rawH = Math.max(0.001, maxY - minY);
    const rawD = Math.max(0.001, maxZ - minZ);
    const cx = (minX + maxX) * 0.5;
    const cz = (minZ + maxZ) * 0.5;
    const scale = targetHeight / rawH;

    // Shift X/Z centered on origin, ground base flush to y = 0, and uniformly scale to meadow height
    for (let i = 0; i < vertCount; i++) {
      const o = i * 3;
      positions[o] = (positions[o] - cx) * scale;
      positions[o + 1] = (positions[o + 1] - minY) * scale;
      positions[o + 2] = (positions[o + 2] - cz) * scale;
    }

    // Copy/flip indices deterministically if glTF handedness matrix had negative determinant
    const indices = new Uint32Array(rawIndices.length);
    for (let i = 0; i < rawIndices.length; i += 3) {
      if (isMirrored) {
        indices[i] = rawIndices[i];
        indices[i + 1] = rawIndices[i + 2];
        indices[i + 2] = rawIndices[i + 1];
      } else {
        indices[i] = rawIndices[i];
        indices[i + 1] = rawIndices[i + 1];
        indices[i + 2] = rawIndices[i + 2];
      }
    }

    const normals = new Float32Array(vertCount * 3);
    if (rawNorm && rawNorm.length === vertCount * 3) {
      for (let i = 0; i < vertCount; i++) {
        const o = i * 3;
        tmp.set(rawNorm[o], rawNorm[o + 1], rawNorm[o + 2]);
        Vector3.TransformNormalToRef(tmp, worldMatrix, tmp);
        // Slightly bias grass normals upward for soft meadow wrap lighting (no dark harsh seams!)
        tmp.y = Math.max(tmp.y, 0.35);
        tmp.normalize();
        normals[o] = tmp.x;
        normals[o + 1] = tmp.y;
        normals[o + 2] = tmp.z;
      }
    } else {
      VertexData.ComputeNormals(positions, indices, normals);
    }

    const vd = new VertexData();
    vd.positions = positions;
    vd.normals = normals;
    vd.indices = indices;
    if (rawUv && rawUv.length >= vertCount * 2) {
      vd.uvs = new Float32Array(rawUv);
    }
    const hasVertexColor = !!(rawColor && (rawColor.length === vertCount * 4 || rawColor.length === vertCount * 3));
    if (rawColor && rawColor.length === vertCount * 4) {
      vd.colors = new Float32Array(rawColor);
    } else if (rawColor && rawColor.length === vertCount * 3) {
      const rgba = new Float32Array(vertCount * 4);
      for (let i = 0; i < vertCount; i++) {
        rgba[i * 4] = rawColor[i * 3];
        rgba[i * 4 + 1] = rawColor[i * 3 + 1];
        rgba[i * 4 + 2] = rawColor[i * 3 + 2];
        rgba[i * 4 + 3] = 1;
      }
      vd.colors = rgba;
    }

    // Grab the shared PBR material from the GLB and tune for natural matte meadow lighting
    const srcMat = sourceMesh.material;
    const mat =
      srcMat instanceof PBRMaterial
        ? srcMat
        : new PBRMaterial(`mat_grass_glb_${key}`, scene);
    mat.name = `mat_grass_glb_${key}`;
    mat.backFaceCulling = false;
    mat.twoSidedLighting = true;
    mat.metallic = 0.0;

    let isOpaque = true;
    if (key === 'primary') {
      // Alpha-masked lush grass clump with normal map (KTX2/UASTC)
      mat.transparencyMode = PBRMaterial.PBRMATERIAL_ALPHATEST;
      mat.alphaCutOff = 0.45;
      mat.useAlphaFromAlbedoTexture = true;
      mat.roughness = 0.78;
      mat.albedoColor = new Color3(1.02, 1.07, 0.96);
      mat.environmentIntensity = 0.78;
      isOpaque = false;
    } else {
      // 25cm game-ready meadow clump: opaque geometry (zero alpha overdraw!) with embedded 2048px RGB PNG atlas
      mat.transparencyMode = PBRMaterial.PBRMATERIAL_OPAQUE;
      mat.roughness = 0.76;
      mat.albedoColor = new Color3(1.0, 1.06, 0.93);
      mat.environmentIntensity = 0.78;
      isOpaque = true;
    }

    // Enable trilinear filtering + modest anisotropy on embedded albedo/normal maps
    for (const tex of [mat.albedoTexture, mat.bumpTexture]) {
      if (tex instanceof Texture) {
        tex.anisotropicFilteringLevel = 4;
      }
    }

    // Register material with scene (keep container alive ONLY for material/texture ownership; remove raw meshes)
    const meshesToDrop = [...container.meshes];
    const nodesToDrop = [...container.transformNodes];
    for (const m of meshesToDrop) {
      m.setEnabled(false);
      m.material = null;
      scene.removeMesh(m);
    }
    for (const n of nodesToDrop) {
      n.setEnabled(false);
      scene.removeTransformNode(n);
    }
    if (!scene.materials.includes(mat)) {
      scene.addMaterial(mat);
    }
    for (const t of container.textures) {
      if (!scene.textures.includes(t)) {
        scene.addTexture(t);
      }
    }

    // Create ONE shared GPU Geometry resource reused across all vegetation cells (no duplicate VBO/IBO uploads!)
    const geometry = new Geometry(`geom_grass_glb_${key}`, scene, vd, false);

    // Attach GPU vertex wind plugin locked strictly to this asset's normalized base-to-tip height
    const windHeightScale = 1 / Math.max(0.12, targetHeight);
    const windPlugin = new GrassWindPlugin(mat, `GrassWind_${key}`, windHeightScale);

    return {
      key,
      url,
      geometry,
      material: mat,
      windPlugin,
      width: rawW * scale,
      height: targetHeight,
      depth: rawD * scale,
      vertexCount: vertCount,
      triangleCount: Math.round(indices.length / 3),
      isOpaque,
      hasVertexColor,
      container,
    };
  } catch (err) {
    if (timerId !== undefined) clearTimeout(timerId);
    container?.dispose();
    console.warn(`Failed to load grass GLB (${url}); continuing with available fallback:`, err);
    return null;
  }
}

const sceneGrassCache = new WeakMap<Scene, Promise<LoadedGrassAssets>>();

/**
 * Loads and caches both Iron Lion Arena grass GLB assets concurrently (once per Scene).
 * - `primary`: grass-clump-v1-lod0.glb (normalized to ~0.33m height, uses meshopt/KTX2 decoders)
 * - `meadow`: medium-meadow-grass-clump-25-cm-game-ready.glb (exact 0.245m height, zero external decoders)
 * Either asset failing (e.g. offline CDN blocking KTX2/meshopt) falls back gracefully without crashing.
 */
export function loadGrassGlbAssets(
  scene: Scene,
  isCancelled: () => boolean = () => false,
): Promise<LoadedGrassAssets> {
  const existing = sceneGrassCache.get(scene);
  if (existing) {
    return existing;
  }

  const promise = Promise.all([
    loadAndNormalizeGrassGlb(scene, 'primary', GRASS_PRIMARY_GLB, 0.33, 12000, isCancelled),
    loadAndNormalizeGrassGlb(scene, 'meadow', GRASS_MEADOW_GLB, 0.245, 10000, isCancelled),
  ]).then(([primary, meadow]): LoadedGrassAssets => {
    let assetsDisposed = false;

    const disposeAsset = (asset: NormalizedGrassAsset | null) => {
      if (!asset) return;
      try {
        if (!asset.geometry.isDisposed()) {
          asset.geometry.dispose();
        }
      } catch {
        // safe cleanup
      }
      try {
        asset.material.dispose(false, true);
      } catch {
        // safe cleanup
      }
      try {
        asset.container.dispose();
      } catch {
        // safe cleanup
      }
    };

    const dispose = () => {
      if (assetsDisposed) return;
      assetsDisposed = true;
      sceneGrassCache.delete(scene);
      disposeAsset(primary);
      disposeAsset(meadow);
    };

    return { primary, meadow, dispose };
  });

  sceneGrassCache.set(scene, promise);
  return promise;
}
