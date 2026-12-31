# Iron Lion Arena — First-Person Exploration & High-Fidelity Vegetation Report

## 1. Modified & Created Files

### Created
- `/src/engine/detectQuality.ts` — Safe client-side GPU tier detection (`WEBGL_debug_renderer_info` / `RENDERER` + `hardwareConcurrency` fallback) for selecting the initial quality preset without capping high-end hardware.
- `/src/materials/GrassWindPlugin.ts` — Dual **GLSL + WGSL** `MaterialPluginBase` vertex shader plugin (`GRASS_WIND`, priority `200`) driving smooth GPU wind waves across all grass instances on `materials.grassBlade`.
- `/FIRST_PERSON_AND_VEGETATION_REPORT.md` — This report.

### Modified
- `/src/engine/types.ts` — Removed `CameraPresetId`; expanded `QualityTier` to `'low' | 'medium' | 'high' | 'ultra'` with explicit shadow filtering, grass LOD distances, wind strength, anisotropy, and ground texture size parameters.
- `/src/materials/MaterialLibrary.ts` — Attached `GrassWindPlugin` to `materials.grassBlade`; added lazy cached 1024px meadow ground texture switching and anisotropic filtering scaling via `setGroundQuality(anisotropy, texSize)`.
- `/src/lighting/LightingSystem.ts` — Updated shadow generator filter quality to follow `QUALITY_PROFILES[this.currentQuality].shadowFilterQuality` (`low` / `medium` / `high`).
- `/src/camera/CameraController.ts` — Replaced orbit/preset camera logic with a single continuous first-person `FreeCamera` (`arena_fp_camera`), pointer lock + drag-look fallback, normalized `WASD`/Arrow movement, Shift sprint, terrain height tracking, and geometric collision resolution.
- `/src/vegetation/VegetationSystem.ts` — Rebuilt meadow grass as a `4 × 4` spatial-chunked, 3-tier thin-blade LOD system sharing one PBR material and GPU wind shader; preserved climbing ivy, corner shrubs, rock-edge clover, and sparse muted wildflowers.
- `/src/vegetation/ButterflySystem.ts` — Rebuilt butterflies as sculpted 3D anatomy (abdomen, thorax, head, antennae) with 4 separate sculpted wings flapping with hindwing phase lag and non-orbiting courtyard-wide free flight.
- `/src/arena/buildArena.ts` — Wired first-person `CameraController` with height/rock obstacle inputs and pointer-lock callback; connected quality tier updates to `materials.setGroundQuality`, vegetation LOD/density, and butterfly count; removed preset camera switching; updated stats to report dynamic `staticInstances + vegetation.instanceCount`.
- `/src/components/ArenaHUD.tsx` — Removed all camera preset buttons; added compact first-person title badge, `Environment` drawer (lighting, all 4 quality tiers with detected recommendation label, `Entrance` reset, pointer-lock toggle), subtle center reticle while locked, bottom-left control hints, and bottom-right `Click to explore` prompt when unlocked.
- `/src/App.tsx` — Switched initial quality selection to `detectRecommendedQuality()` and wired pointer-lock, reset, lighting, and quality callbacks.

### Preserved Unchanged
- Fortress dimensions (`40 × 40 m` interior, `15.0 m` walls), corner towers, South Gatehouse geometry and placement, central well position `(0, 0, 0)`, well opening (`innerRadius = 1.06`), water level (`waterY = 0.2`) and water system, rock scatter, and absence of any paved road/path to the well.

---

## 2. Camera Architecture & Controls

- **Single Camera**: One Babylon.js `FreeCamera` (`arena_fp_camera`), zero `ArcRotateCamera` or preset tour modes (verified via repository grep returning no stray references).
- **Lens & Framing**: `Camera.FOVMODE_HORIZONTAL_FIXED` with `90°` horizontal FOV (`(90 * Math.PI) / 180`), `minZ = 0.08`, `maxZ = 420`. Using horizontal-fixed mode avoids fisheye distortion that `90°` vertical FOV produces on 16:9 displays.
- **Rotation Order**: Removed an invalid Three.js-style `camera.rotation.order = 'YXZ'` assignment caught by `tsc --noEmit`; Babylon.js applies Euler angles in YXZ order (`yaw` around Y, `pitch` around X, `roll` around Z) by default.
- **Spawn & Eye Level**: Starts inside the south courtyard facing North (`+Z`, `yaw = 0`, `pitch = 0.025`) toward the central well at human eye height (`1.70 m` above undulating courtyard ground).
- **Mouse Look**:
  - Left-clicking the canvas requests pointer lock (`canvas.requestPointerLock?.()` safely wrapped in try/catch and promise `.catch()` handling for iframe restrictions).
  - Pressing `ESC` releases pointer lock (handled via `pointerlockchange`).
  - Smooth drag-look fallback activates automatically whenever pointer lock is unavailable or inactive.
  - Vertical pitch is clamped to `[-1.32, +1.32]` radians.
- **Movement**:
  - `WASD` and Arrow keys move relative to horizontal yaw (`inputFwd`, `inputRight`), with Arrow key default scrolling prevented.
  - Diagonal input is normalized (`inputLen > 1`) so diagonal speed never exceeds cardinal speed.
  - Base walk speed: `4.6 m/s`; `Shift` sprint speed: `7.0 m/s`, smoothed with exponential damping (`1 - Math.exp(-12 * dt)`).
  - Keys and drag state clear automatically on window `blur` and document `visibilitychange`.
  - Smooth vertical height tracking (`1 - Math.exp(-14 * dt)`) follows the courtyard meadow contour at `groundY + 1.70 m`.
  - `Entrance` reset button returns the player to the courtyard spawn position facing the well.

---

## 3. Collision Implementation

A lightweight 2-pass geometric resolver (`playerRadius = 0.56 m`) prevents clipping through fortress geometry without physics engine overhead:
- **Curtain Wall Perimeter**: Clamped inside `±(ARENA_DIM.halfInterior - ARENA_DIM.plinthDepth - playerRadius)`.
- **South Gatehouse**: Box collider covering the projecting masonry piers and closed doors (`halfW = ARENA_DIM.gate.blockWidth * 0.5 + 0.28`, `z` up to `-half + 1.68`).
- **Four Corner Bastion Towers**: Four corner box colliders extending inward to `half + 0.85 - (ARENA_DIM.cornerTowerSize + 0.64) * 0.5` (`~17.13 m`).
- **Stepped Interior Buttresses**: Box colliders along the south wall (`x = ±11.5`) and north/west/east walls (`±11.2, ±3.7`).
- **Central Well Curb**: Circular collider at `(0, 0)` using `ARENA_DIM.well.outerRadius` (`1.52 m`) to keep players out of the shaft and timber posts.
- **Natural Boulders**: Circular colliders (`radius * 0.85`) generated automatically for taller rock footprints (`height > 0.25 && radius > 0.34`); low slabs and pebbles remain walkable.

---

## 4. Grass Rendering Technique

- **Thin Curved 3D Blades**: Replaced wide spiky polygons with slender, tapered, curved clump prototypes generated in `buildThinGrassClumpVertexData`:
  - `LOD0`: `16` blades, `3` vertical segments, `baseSpread = 0.27`, base half-width `0.0055–0.010 m` (**1.1–2.0 cm** total width at the base), heights `0.10–0.31 m`, tip taper `0.9`.
  - `LOD1`: `10` blades, `2` vertical segments, `baseSpread = 0.28`, `widthMult = 1.28`, heights `0.10–0.30 m`.
  - `LOD2`: `6` blades, `1` vertical segment, `baseSpread = 0.30`, `widthMult = 1.65`, heights `0.11–0.28 m`.
- **Natural Color & Lighting**: Per-blade vertex color blending across medium green, light spring green, and gentle olive tones with soft root-to-tip shading (`0.68` root base to avoid dark/black seams), plus per-instance fBM light/olive patch modulation. Shorter grass inside `r < 6.2 m` preserves sightlines toward the central well.
- **GPU Wind Animation**: `GrassWindPlugin` injects dual GLSL and WGSL code at `CUSTOM_VERTEX_UPDATE_WORLDPOS`. Displacement weights by `clamp(positionUpdated.y * 2.4, 0.0, 1.35)²` so roots remain anchored while tips sway under two overlapping sine waves modulated by a slower travelling gust wave. Only 2 floats (`uWindTime`, `uWindStrength`) update per frame.
- **Shared Material**: All 16 spatial chunks share the single `materials.grassBlade` PBR material, retaining full shadow receiving, IBL, fog, and ACES tonemapping.
- **Ground Integration & Details**: Underlying PBR meadow ground supports `512px` (`Low`/`Medium`) or lazily cached `1024px` (`High`/`Ultra`) textures with scaled anisotropy (`2×–16×`). Full courtyard grass density uses `cellStep = 0.52 / sqrt(max(0.35, density))` with fBM warp to avoid grid patterns. Broadleaf clover rosettes are capped at `min(130, round(95 * density))`, and sparse muted wildflowers (white daisy, soft yellow buttercup, light purple lavender, occasional blush pink campion) are capped at `min(14, round(9 * density) + 3)` drifts of `3–6` blooms each (`0.75 m` minimum spacing). Climbing wall ivy and corner shrubs remain preserved.

---

## 5. Spatial Chunking & LOD Implementation

- **Grid Layout**: `4 × 4` spatial partitioning (`16` chunks of `10 m × 10 m` covering the `40 × 40 m` interior).
- **Per-Chunk Meshes**: Each chunk owns three thin-instanced meshes (`lod0`, `lod1`, `lod2`) referencing the three shared prototype `VertexData` buffers, enabling automatic frustum culling per chunk.
- **Distance Switching**: `updateChunkLods(camX, camZ)` selects the active LOD tier based on closest-AABB distance against the active quality profile's `grassLodNearDist` / `grassLodMidDist` / `grassLodFarDist`, enabling only the matching LOD mesh per chunk.
- **Immediate Rebuild Note**: On initial populate and `applyQuality(profile)`, `updateChunkLods(0, -13, true)` runs using spawn coordinates; the very next `update(dt, cameraPos)` frame immediately aligns chunk LODs to the player's actual position.

---

## 6. Butterfly Model & Free-Flight Improvements

- **3D Model**: Each butterfly has a sculpted `TransformNode` body (`abdomen`, `thorax`, `head`, angled `antennae`) plus **4 separate sculpted wing meshes** (`leftForewing`, `rightForewing`, `leftHindwing`, `rightHindwing`).
- **Textures & Species**: Dedicated `64 × 64` procedural RGBA wing textures with veins, soft borders, hinge AO, and species markings for 4 European species: `brimstone`, `white`, `tortoiseshell`, and `common_blue` (distinct forewing vs. scalloped hindwing silhouettes).
- **Wing Motion**: Forewings and hindwings flap with natural **hindwing phase lag (`-0.28 rad`)** and periodic peaceful mid-air glides (`glideCooldown` and `glide` flight mode).
- **Free Flight (No Circular Orbits)**:
  - Each butterfly selects dynamic random destinations across the full courtyard (`[-half, +half]`) at least `6.5 m` from its current position, `4.4 m` from other butterflies' destinations, and outside the central well roof radius (`3.6 m`).
  - Steering blends destination seeking, organic multi-frequency weave sway, soft well-roof repulsion (`r < 3.8 m`), soft interior wall cushion (`3.2 m` margin), and pairwise separation (`4.8 m` radius).
  - Heading turn rate is bounded (`2.2 rad/s`) with smooth pitch tracking (`targetPitch = -clamp(vel.y * 0.26, -0.28, 0.28)`).
- **Altitude & Population**:
  - Flight altitude envelope: `MIN_ALT = 1.85 m`, `MAX_ALT = 6.2 m` (distinct preferred altitude bands `2.3–5.5 m`, average `~3.9 m` above the ground).
  - Subtle projected ground shadow discs render below butterflies cruising lower than `3.4 m` above terrain.
  - Population remains ~50% lower than the original repository values (`16 / 28 / 44` → **`8 / 14 / 22 / 22`** across `Low / Medium / High / Ultra`).

---

## 7. Graphics Quality Profiles

`detectRecommendedQuality()` selects an initial tier from GPU hints (weak integrated GPUs such as Intel HD/UHD or software renderers → `low`; high-end discrete GPUs such as RTX 30/40/50xx, RX 67xx+/77xx+/90xx, Apple M2–M4 Pro/Max/Ultra → `ultra`; other discrete GPUs → `high`; unknown fallback uses `hardwareConcurrency` → `low`/`medium`/`high`). Users can manually override any of the 4 tiers in the `Environment` panel.

| Setting | Low | Medium | High | Ultra |
| --- | --- | --- | --- | --- |
| Shadow Map Size | 1024 | 2048 | 4096 | 4096 |
| Shadow Filter Quality | `low` | `medium` | `high` | `high` |
| Hardware Scaling Level | `1.25` | `1.0` | `1.0` | `1.0` |
| MSAA Samples | `1` | `2` | `4` | `4` |
| SSAO | Off | Off | Off | On |
| Bloom | Off | On | On | On |
| Grass Density | `0.52` | `0.85` | `1.18` | `1.50` |
| Grass LOD Near / Mid / Far (m) | `10.5 / 21 / 38` | `14.5 / 29 / 52` | `20 / 38 / 62` | `28 / 48 / 70` |
| Wind Strength | `0.032` | `0.040` | `0.045` | `0.050` |
| Ground Anisotropy | `2×` | `4×` | `8×` | `16×` |
| Ground Texture Size | `512px` | `512px` | `1024px` | `1024px` |
| Butterfly Count | `8` | `14` | `22` | `22` |

---

## 8. Performance Considerations

- **Zero Per-Frame CPU Grass Matrix Uploads**: Wind deformation runs purely on the GPU via `GrassWindPlugin` (only 2 float uniforms updated per frame).
- **Thin Instancing & Chunk Culling**: All grass, clover, wildflowers, ivy, and shrubs use Babylon.js thin instances; the `4 × 4` chunk layout skips off-screen chunks and swaps distant chunks to 1-segment `LOD2` prototypes.
- **Lazy Ground Texture Caching**: The `1024px` meadow ground texture set is only generated when switching to `High` or `Ultra`, then cached for instant toggling.
- **Dynamic Instance Stats**: `buildArena` tracks `staticInstances + vegetation.instanceCount` so metrics reflect active quality changes accurately.
- **Static Cached Shadows**: Directional shadow filter quality scales with tier while retaining cached architectural shadows.

---

## 9. Build & Type Validation Results

- **Production Build (`compile_applet` / Vite)**: **Succeeded** (`Build succeeded - the applet is compiled`).
- **TypeScript Check (`lint_applet` / `tsc --noEmit`)**:
  - Initial run caught 1 error: `src/camera/CameraController.ts(101,26): error TS2339: Property 'order' does not exist on type 'Vector3'.`
  - Fixed by removing `this.camera.rotation.order = 'YXZ';` (Babylon.js applies YXZ Euler order by default).
  - Re-run co-executed with `compile_applet`: **Passed** (`Linting completed successfully`, exit code 0; `Build succeeded`).
- **Legacy Camera Reference Check**: `grep -rnIE 'CameraPresetId|CAMERA_PRESETS|setCameraPreset|ArcRotateCamera' src/` returned `NO_ORBIT_REFS`.

---

## 10. Known Limitations & Unverified Runtime Items

No headless browser, screenshot, or Playwright runtime tool is available in this environment. The following items could **not** be automatically tested here and should be verified in the live preview/browser:

- **Shader Compilation**: Live WebGPU (WGSL) and WebGL2 (GLSL) runtime compilation of `GrassWindPlugin` on real GPU drivers.
- **Visual Inspection**: Rendered appearance of the thin-blade grass at `1.70 m` eye level, wind wave feel, flower sparsity, ground texture transitions, and sculpted butterfly readability against the walls and sky.
- **First-Person Controls**: Pointer lock acquisition and `ESC` release behavior inside the embedded iframe, drag-look fallback smoothness, `WASD`/Arrow movement direction, Shift sprint, and collision feel against the gatehouse, corner towers, buttresses, well curb, and tall boulders.
- **Free-Flight Aesthetics**: Observed butterfly paths over time (confirming zero unnatural clustering or clipping near the well pavilion).
- **Hardware Performance**: Real frame rates and memory usage on low-end integrated hardware (e.g., Intel HD 520 at `Low`) and dedicated gaming GPUs (at `High`/`Ultra` with SSAO and 4K shadows).
- **Minor 1-Frame LOD Snap**: Calling `applyQuality()` mid-walk initializes chunk LODs at `(0, -13)` for one frame until the immediately following `update(dt, cameraPos)` call updates them to the active camera position.
- **Unused Legacy Assets**: Pre-existing unused cobble path textures and pixel generator files remain untouched on disk to avoid unrelated deletions.
