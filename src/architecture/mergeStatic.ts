import { Mesh, type Material, type TransformNode } from '@babylonjs/core';

/**
 * Safely merges static meshes sharing the exact same material into fewer draw calls.
 * Preserves world transforms, UVs, normals, shadows, and hierarchy under the given root.
 * Never touches thin-instanced, animated, or multi-material meshes.
 */
export function mergeStaticMeshesByMaterial(
  meshes: Mesh[],
  parent: TransformNode,
  namePrefix: string,
  shadowCastersSet: Set<Mesh>,
  shadowReceiversSet: Set<Mesh>,
): { merged: Mesh[]; shadowCasters: Mesh[]; shadowReceivers: Mesh[] } {
  const groups = new Map<string, { mat: Material; cast: boolean; receive: boolean; list: Mesh[] }>();

  for (const m of meshes) {
    if (!m || m.isDisposed() || !m.material) continue;
    if (m.thinInstanceCount > 0) continue;
    if (m.getTotalVertices() === 0) continue;

    // Ensure world matrices are current before baking positions into merged mesh
    m.computeWorldMatrix(true);

    const cast = shadowCastersSet.has(m);
    const receive = shadowReceiversSet.has(m);
    const key = `${m.material.uniqueId}|${cast ? 1 : 0}|${receive ? 1 : 0}`;
    let g = groups.get(key);
    if (!g) {
      g = { mat: m.material, cast, receive, list: [] };
      groups.set(key, g);
    }
    g.list.push(m);
  }

  const merged: Mesh[] = [];
  const shadowCasters: Mesh[] = [];
  const shadowReceivers: Mesh[] = [];

  for (const g of groups.values()) {
    if (g.list.length === 1) {
      const only = g.list[0];
      merged.push(only);
      if (g.cast) shadowCasters.push(only);
      if (g.receive) shadowReceivers.push(only);
      continue;
    }

    const combined = Mesh.MergeMeshes(
      g.list,
      true, // disposeSource
      true, // allow32BitsIndices
      undefined,
      false, // subdivideWithSubMeshes
      false, // multiMultiMaterials (same material per group)
    );
    if (!combined) {
      for (const fallback of g.list) {
        merged.push(fallback);
        if (g.cast) shadowCasters.push(fallback);
        if (g.receive) shadowReceivers.push(fallback);
      }
      continue;
    }

    combined.name = `${namePrefix}_${g.mat.name}${g.cast ? '_cast' : ''}`;
    combined.material = g.mat;
    parent.computeWorldMatrix(true);
    combined.computeWorldMatrix(true);
    combined.setParent(parent);
    combined.receiveShadows = g.receive;
    combined.freezeWorldMatrix();
    merged.push(combined);
    if (g.cast) shadowCasters.push(combined);
    if (g.receive) shadowReceivers.push(combined);
  }

  return { merged, shadowCasters, shadowReceivers };
}
