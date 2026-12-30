import { MeshBuilder, TransformNode, type Scene } from '@babylonjs/core';
import { ARENA_DIM } from './dimensions';
import type { MaterialLibrary } from '../materials/MaterialLibrary';

/**
 * Tight structural foundation bed directly beneath the castle wall footprints ONLY.
 * No exterior landscape, hills, or open ground extends outside the castle walls so the
 * environment represents strictly an enclosed medieval castle inner courtyard.
 */
export function buildOuterLandscape(
  scene: Scene,
  materials: MaterialLibrary,
): { root: TransformNode; instanceCount: number } {
  const root = new TransformNode('foundation_collar_root', scene);
  const wallOuter = ARENA_DIM.halfInterior + ARENA_DIM.wallThickness + 2.6;

  // Solid foundation cap strictly tucked beneath the 4 curtain walls & gatehouse sill so zero sky seam can peek under a door
  const base = MeshBuilder.CreateBox(
    'castle_foundation_bed',
    { width: wallOuter * 2, height: 0.4, depth: wallOuter * 2 },
    scene,
  );
  base.position.set(0, -0.42, 0);
  base.material = materials.meadowGround;
  base.receiveShadows = true;
  base.parent = root;
  base.freezeWorldMatrix();

  return { root, instanceCount: 0 };
}
