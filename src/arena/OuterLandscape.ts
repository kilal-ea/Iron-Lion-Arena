import { Mesh, MeshBuilder, TransformNode, type Scene } from '@babylonjs/core';
import { ARENA_DIM } from './dimensions';
import type { MaterialLibrary } from '../materials/MaterialLibrary';

/**
 * Tight structural foundation bed directly beneath the castle wall footprints ONLY.
 * No exterior landscape, hills, or open ground extends outside the castle walls so the
 * environment represents strictly an enclosed medieval castle inner courtyard.
 * Leaves a true open square cutout around the central well shaft so the deep stone shaft
 * and water surface remain unobstructed from above.
 */
export function buildOuterLandscape(
  scene: Scene,
  materials: MaterialLibrary,
): { root: TransformNode; instanceCount: number } {
  const root = new TransformNode('foundation_collar_root', scene);
  const wallOuter = ARENA_DIM.halfInterior + ARENA_DIM.wallThickness + 2.6;
  // Clear opening tightly matching the exterior of the well shaft (innerRadius 1.06 + 0.02 wall),
  // completely hidden beneath well_base_collar (rOut 1.66) and well_curb (rOut 1.52).
  const holeHalf = ARENA_DIM.well.innerRadius + 0.06;
  const fullSpan = wallOuter * 2;
  const stripDepth = wallOuter - holeHalf;
  const stripCenter = (wallOuter + holeHalf) * 0.5;
  const centerSpan = holeHalf * 2;
  const bedY = -0.42;
  const bedH = 0.4;

  // Four non-overlapping foundation slabs framing the open central well shaft
  const north = MeshBuilder.CreateBox('foundation_north', { width: fullSpan, height: bedH, depth: stripDepth }, scene);
  north.position.set(0, bedY, stripCenter);
  const south = MeshBuilder.CreateBox('foundation_south', { width: fullSpan, height: bedH, depth: stripDepth }, scene);
  south.position.set(0, bedY, -stripCenter);
  const east = MeshBuilder.CreateBox('foundation_east', { width: stripDepth, height: bedH, depth: centerSpan }, scene);
  east.position.set(stripCenter, bedY, 0);
  const west = MeshBuilder.CreateBox('foundation_west', { width: stripDepth, height: bedH, depth: centerSpan }, scene);
  west.position.set(-stripCenter, bedY, 0);

  const base = Mesh.MergeMeshes([north, south, east, west], true, true, undefined, false, false)!;
  base.name = 'castle_foundation_bed';
  base.material = materials.meadowGround;
  base.receiveShadows = true;
  base.parent = root;
  base.freezeWorldMatrix();

  return { root, instanceCount: 0 };
}
