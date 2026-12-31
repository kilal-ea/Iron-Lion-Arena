# Wood, Vegetation & Natural Ground Realism Upgrade Report — Iron Lion Arena

## 1. Modified & Created Files

### Created
- `src/arena/RockScatter.ts` — Procedural stratified limestone rock prototypes (`slab`, `boulder`, `cobble`, `scree`), exact `minY`/`maxY` bounds-based burial placement, organic non-paved courtyard scatter, and spatial clearance/edge-bias helpers (`getRockClearance`, `getRockEdgeBias`).
- `WOOD_VEGETATION_REALISM_REPORT.md` — This report.

### Modified
- `src/materials/textureGenerator.ts` — Upgraded procedural oak wood (`generateOakWoodMaps`), roof shake (`generateRoofShingleMaps`), meadow ground (`generateMeadowGroundMaps`), and grass blade (`generateGrassBladeMaps`) PBR map generation.
- `src/materials/MaterialLibrary.ts` — Removed unused `cobblePath` material and skipped loading `/assets/textures/cobble_path_*`; recalibrated wood, roof shingle, meadow ground, limestone slab, and grass blade PBR settings.
- `src/architecture/beveledGeometry.ts` — Added `offsetMeshUVs(mesh, du, dv)` helper and enhanced `applyWoodWeatheringVertexColors` with macro/mid-scale aging variation, damp lower darkening, sun-bleached upper faces, and deeper underside AO.
- `src/architecture/SouthGate.ts` — Offset UVs (`uOff = 0.43`, `vOff = 0.27`) on the right oak door leaf to break symmetry without changing geometry or ironwork.
- `src/architecture/StoneWalls.ts` — Fixed radial cylinder UV distortion on doorway arch tops with planar aligned UVs, added per-door offsets, and applied deterministic plank-interior UV offsets across wall-walk decks, beams, rails, posts, joists, and knee braces.
- `src/architecture/CentralWell.ts` — Applied deterministic plank-interior UV offsets in `addTimber` and offset opposite gable panels and roof slopes. The well opening (`innerRadius = 1.06`), shaft, `waterY = 0.2`, `wellWater`, and `updateWater` were preserved untouched.
- `src/arena/ArenaFloor.ts` — Removed the cruciform paved road and circular well plaza; replaced `getPathMask` with `getTrampledSoilMask` (retained as `isOnPath` on the returned interface for compatibility); built rocks first to bake rock-cluster soil aprons and contact AO into vertex colors; lowered `well_contact_ao` to `y = 0.018` to sit flush on `y = 0`; expanded feathered moss decals from 48 to 64 including rock outcrops; froze `wall_base_ao_*` world matrices.
- `src/vegetation/VegetationSystem.ts` — Upgraded grass into 5 opaque curved ribbon clump prototypes with domain-warped organic clustering, sparse soil gaps, rock-core exclusion, rock-rim clustering, clearer central combat zone, richer olive/sage/yellow-green/dry-straw variation, 4 wildflower species with per-instance color/size variation, clover rosettes, rooted burial offsets, and capped dynamic sway updates.
- `src/arena/buildArena.ts` — Wired `floor.rocks.getRockClearance` and `floor.rocks.getRockEdgeBias` into `buildVegetationSystem`.

### Preserved Untouched
- Arena dimensions (`40m × 40m`, `halfInterior = 20`), wall heights/positions, corner towers, South Gate geometry/position, central well position `(0, 0, 0)`, well opening (`innerRadius = 1.06`), water level (`waterY = 0.2`), water rendering/animation, camera presets/controls, HUD, lighting system, sky dome, outer landscape, and butterfly system.
- No new npm packages were added.

---

## 2. Wood Material Changes

- **Longitudinal grain & oak structure** (`src/materials/textureGenerator.ts`):
  - `generateOakWoodMaps(scene, size = 512, plankCount, style)` uses precomputed per-plank seeds and knot specifications (`KnotSpec[]`) with strongly anisotropic longitudinal fiber grain along V, asymmetric latewood/earlywood oak growth rings, oak medullary ray flecks, ring-deflecting knots with pale halos and radial checks, and longitudinal drying checks.
  - Added hand-hewn adze ripples on the `timber` style and subtle seam moss on the `door` style, with shallower plank seam darkening on structural timbers.
- **Desaturated aged outdoor palette & matte roughness**:
  - Shifted wood tones toward weathered taupe-umber and driftwood-silver without saturated orange or glossy plastic highlights.
  - Matte outdoor roughness calibrated around `0.72–0.98` with `normalStrength` tuned for `door` (`2.8`) and `timber` (`3.0`).
- **Weathered roof shakes**:
  - `generateRoofShingleMaps(scene, size = 512)` updated with stretched longitudinal split-wood grain, desaturated silvered-umber cedar/oak tones, curled lip AO, drip-edge moss/lichen, matte roughness (`0.78–0.98`), and `normalStrength = 3.2`.
- **Material calibration** (`src/materials/MaterialLibrary.ts`):
  - `oakDoor`: `bumpLevel = 1.05`, `aoStrength = 0.94`, `albedoColor = (0.94, 0.92, 0.89)`, `environmentIntensity = 0.52`.
  - `oakTimber`: `bumpLevel = 1.1`, `aoStrength = 0.92`, `albedoColor = (0.93, 0.92, 0.88)`, `environmentIntensity = 0.5`.
  - `roofShingles`: `bumpLevel = 1.15`, `aoStrength = 0.94`, `albedoColor = (0.94, 0.92, 0.89)`, `environmentIntensity = 0.52`.
- **UV & vertex-color de-repetition**:
  - `offsetMeshUVs` breaks symmetry between paired South Gate door leaves, opposite well gable panels, and opposite roof slopes.
  - Deterministic plank-interior UV offsets prevent narrow wall-walk beams, joists, posts, rails, and well timbers from sampling dark plank seams along narrow edges or repeating identical strips.
  - `applyWoodWeatheringVertexColors` layers damp lower darkening with subtle mossy-olive tint, sun-bleached upward-facing silvering, and deeper underside AO.

---

## 3. Grass & Vegetation Changes

- **Opaque curved grass clump prototypes** (`src/vegetation/VegetationSystem.ts`):
  - 5 distinct thin-instanced opaque ribbon clump meshes (zero alpha overdraw):
    - `grass_lush_clump_proto` (9 blades, `0.15–0.41m`)
    - `grass_broad_clump_proto` (7 wider blades, `0.10–0.26m`)
    - `grass_short_tuft_proto` (5 short blades, `0.07–0.18m`, used near soil edges & central combat zone)
    - `grass_tall_clump_proto` (6 3-segment blades, `0.32–0.66m`, used along walls, rock rims & outer drifts)
    - `grass_sway_plume_proto` (6 3-segment blades, `0.34–0.68m`, capped dynamic wind sway)
- **Organic clustering & palette**:
  - Replaced uniform grid feeling with multi-scale domain-warped clumping (`cellStep = 0.78 / sqrt(max(0.35, density))`), variable sub-tuft density, and sparse bare-soil clearings.
  - Blade and per-instance vertex colors blend deep shaded green, olive, muted sage, yellow-green, and dry straw.
  - `generateGrassBladeMaps(scene, 128)` adds deeper root occlusion, clearer midrib/veins, warmer tips, and matte roughness (`0.56–0.9`).
  - `grassBlade` material tuned to `bumpLevel = 0.82`, `aoStrength = 0.82`, `albedoColor = (0.9, 0.91, 0.82)`, `environmentIntensity = 0.72`.
- **Rock & ground integration**:
  - Hard core exclusion (`getRockClearance(x, z) < 0.28`) prevents grass clipping through stones.
  - Positive rim bias (`getRockEdgeBias(x, z) > 0.18`) encourages broad/tall tufts to tuck organically around rock borders.
  - Central combat area (`r < 6.8m`) stays more open with shorter sparse tufts; tall drifts concentrate outward and near walls/outcrops.
- **Rooting & secondary flora**:
  - Roots buried beneath ground height (`-0.028m` grass, `-0.018m` clover rosettes, `-0.02m` wildflowers).
  - Broadleaf clover/weed rosettes populate rock rims, damp wall plinths, and soil transitions.
  - 4 cupped wildflower species (`daisy`, `buttercup`, `lavender`, `cornflower`) scattered in organic drifts with per-instance tint/height/size variation and rock clearance (`< 0.42`).
  - Climbing wall ivy and grounded corner shrubs preserved tightly against wall faces.
- **Capped wind motion**:
  - Only `swayClump` receives per-frame CPU matrix updates, capped at `maxSway = 44` (low density `< 0.6`) or `84` (medium/high density).

---

## 4. Rock & Ground Distribution Changes

- **Removed paved road & regular circular plaza** (`src/arena/ArenaFloor.ts`):
  - Completely removed `cruciform_cobble_paths` and `well_circular_plaza`. There is no paved road or path leading to the central well.
  - Replaced `getPathMask` with `getTrampledSoilMask` (retained as `isOnPath` on the result object for compatibility), forming a strongly warped irregular loam collar around the well, an uneven foot-worn South Gate threshold apron, and drifting bare-loam clearings.
- **Natural stratified rock scatter** (`src/arena/RockScatter.ts`):
  - 4 low-poly FBM-displaced limestone prototypes (`slab`, `boulder`, `cobble`, `scree`) with bedding-plane flattening, subtle horizontal stratification steps, and verified Babylon.js left-handed outward clockwise winding.
  - Exact vertical placement uses computed `{ minY, maxY }` mesh bounds: `targetTop = gy + totalH * (1 - buryFraction)` and `y = targetTop - proto.maxY * scaleY`, guaranteeing solid burial and positive visible height (preventing over-buried slabs or floating stones).
  - Organic, asymmetric layout (no grid, no ring, no path):
    - 12 wall-base and corner-bastion rubble drifts with satellite cobbles and scree.
    - 9 asymmetric meadow outcrop pockets in outer/mid-outer quadrants.
    - 11 irregular worn limestone shards near the South Gate threshold apron.
    - 5 sparse damp-edge stones tucked around the well apron.
    - 68 noise-guided loose scree pebbles breaking up soil/meadow transitions.
  - Central combat area (`r < 6.8m`) excludes boulders and any stone with effective radius `> 0.34`.
  - Limestone tinting varies per instance across cool grey-buff, warm sandy ochre, and damp mossy olive-slate.
- **Ground material & contact integration**:
  - `generateMeadowGroundMaps(scene, 512)` adds cross-directional dry straw thatch, richer loam/gravel/pebble soil variation, damp moss pockets, matte roughness (`0.78–0.98`), and `normalStrength = 3.0`.
  - `meadowGround` tiling lowered from `9.0` to `6.0` (larger world coverage per tile to reduce visible repeat).
  - `arena_floor_mesh` (92×92 grid) bakes wall AO, corner AO, damp wall moss skirts, dry yellow-green patches, warm earth wear, and rock-cluster soil aprons/contact AO directly into vertex colors.
  - `well_contact_ao` lowered to `y = 0.018` so it seats flush on the ground after plaza removal.
  - Feathered moss decals expanded from 48 to 64 instances, adding damp moss around larger rock outcrops alongside wall bases and the well rim.

---

## 5. Performance Optimizations (Intel HD 520 / i5-6300U Target)

- **Skipped unused textures**: Removed `cobblePath` material and avoided loading `cobble_path_albedo.jpg`, `cobble_path_normal.png`, and `cobble_path_orm.png`, saving 3 high-res texture loads, decode time, and VRAM.
- **Reused loaded PBR sets for rocks**: `slab`/`scree` reuse `flagstoneSlab` (`limestone_trim` maps) and `boulder`/`cobble` reuse `ashlarLowerWall` (`limestone_plinth` maps) — 0 extra texture memory.
- **Thin instancing everywhere**: All rocks render in just **4 thin-instanced draw calls**; all grass, clover, wildflowers, ivy/shrubs, and moss decals use thin instancing with shared materials and geometry.
- **Zero alpha overdraw on grass**: Grass clumps are opaque double-sided textured ribbons rather than alpha-blended/alpha-tested cards.
- **Capped CPU animation**: Only `44` (low) to `84` (medium/high) hero tall-grass plumes update per frame via `thinInstanceBufferUpdated('matrix')`.
- **Static matrices & cached shadows**: `arena_floor_mesh`, `well_contact_ao`, and all four `wall_base_ao_*` strips call `freezeWorldMatrix()`. Existing cached static shadow maps (`REFRESHRATE_RENDER_ONCE`) and lighting setup were left intact with no added dynamic lights, shadows, or post-processing.
- **Bounded procedural texture sizes**: `512px` for wood/shingles/ground, `256px` for iron/rope/leaf/crest, and `128px` for grass/moss/water normal/AO decal.

---

## 6. TypeScript & Build Results

- **TypeScript check (`npm run lint` / `tsc --noEmit`)**: Passed with 0 errors.
- **Production build (`vite build` via `compile_applet`)**: Succeeded (`Build succeeded - the applet is compiled`).
- **Stray reference check (`grep` across `src/`)**: 0 remaining references to `cobblePath`, `getPathMask`, `cruciform_cobble_paths`, or `well_circular_plaza`.
- **Texture assets check (`public/assets/textures/`)**: All active photographic stone PBR maps (`limestone_wall_*`, `limestone_plinth_*`, `limestone_trim_*`) are present.

---

## 7. Known Visual Limitations

- **No rendered screenshot inspection performed**: This environment does not provide a headless browser or screenshot capture tool, so live WebGPU/WebGL rendered frames could **not** be visually inspected. Visual quality, color balance, seam visibility, grass/rock contact, and lighting response must be verified directly in the running preview.
- **Vertex-color ground blending resolution**: Grass-to-soil-to-rock ground transitions are baked into the `92×92` floor vertex color grid (`~0.43m` vertex spacing) rather than a custom splatmap shader, so very tight rock-edge soil collars soften smoothly over ~0.4–0.9m.
- **Pre-existing unused legacy files left on disk**: `src/materials/texturePixelGenerators.ts`, `src/materials/textureWorker.ts`, the uncalled `generateCobblePathMaps` function in `src/materials/textureGenerator.ts`, `plazaOuterRadius` in `src/arena/dimensions.ts`, and `public/assets/textures/cobble_path_*` remain on disk unused to keep edits minimal and reversible.
- **Pre-existing HUD stat snapshot behavior**: `totalInstances` in `src/arena/buildArena.ts` is captured at initial load and is not recomputed when switching quality tiers at runtime (even though vegetation density updates properly via `setDensity()`).
- **Pre-existing lighting pipeline**: Medium/high tiers retain the original repository's bloom/FXAA/sharpen pipeline untouched; low tier keeps them off.

---

## 8. Remaining Tasks

1. Inspect the live preview across all camera presets (`overview`, `gate`, `well`, `walls`, `meadow`, `plan`) and verify:
   - Wood grain scale, direction, knot placement, and roughness under direct sun and shadow on the South Gate, wall-walk timbers, and well roof/pavilion.
   - Absence of floating or overly buried rocks and clean grass/rock rim tucking.
   - Natural look of the open central combat area and absence of any unintended path/grid pattern.
   - Well opening and water visibility from close and overhead views.
2. Test frame rate, load time, and VRAM usage on target low-end hardware (Intel HD 520 / i5-6300U / 16 GB RAM) across Low, Medium, and High quality presets.
3. Fine-tune rock-edge grass clearance, soil apron darkness, or wood bump/roughness balance if anything reads too strong or too subtle in real frames.
4. Optionally remove unused legacy `cobble_path_*` texture files, `generateCobblePathMaps`, `texturePixelGenerators.ts`, and `textureWorker.ts` to reduce repo size.
5. Optionally update `buildArena.ts` to refresh the HUD `totalInstances` readout after `setQuality()` changes density.

---

## 9. Compromises Made for Intel HD 520

- **Procedural resolution caps**: Kept wood, roof shingle, and meadow ground maps at `512×512` and grass blade maps at `128×128` to balance visual crispness with fast startup and low integrated-GPU memory bandwidth.
- **Opaque grass geometry instead of alpha foliage cards**: Curved low-poly ribbon clumps avoid heavy alpha overdraw that stalls Intel HD 520 fillrate, trading fine feathered blade silhouettes at extreme close-up distance for steady frame rates.
- **Low-poly rock prototypes**: Reused 4 compact sculpted prototypes (`slab`, `boulder`, `cobble`, `scree`, ~36–80 triangles each) with thin instancing rather than unique high-poly photogrammetry boulders.
- **No dynamic shadow casting on scattered vegetation/rocks**: Grass, wildflowers, and scattered rocks receive shadows from the static architecture without casting additional dynamic shadow passes.
- **No terrain splatmap shader or heavy post-processing**: Used vertex-color biome/AO blending + feathered moss decals instead of custom multi-texture splatmap shaders, SSAO, dynamic point lights, or ray tracing.
- **Capped animated grass count**: Limited wind sway animation to `44` (low) / `84` (medium/high) hero clumps rather than animating the full meadow on CPU or writing custom vertex wind shaders.
