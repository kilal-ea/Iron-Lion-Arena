# Iron Lion Arena — GLB Grass Integration Report

## 1. Files Modified & Created

### Created
- `/src/vegetation/grassAssets.ts` — Cached GLB asset loader and normalizer (`LoadAssetContainerAsync` via `@babylonjs/loaders/glTF`), dequantization & transform baking, uniform height normalization (`min.y = 0`), matte PBR tuning, dual GLSL/WGSL `GrassWindPlugin` attachment, per-asset load timeout, graceful fallback, and leak-free disposal.
- `/GLB_GRASS_INTEGRATION_REPORT.md` — This report.

### Modified
- `/package.json` — Added `@babylonjs/loaders@^9.40.0` (matching `@babylonjs/core@^9.40.0`).
- `/src/materials/GrassWindPlugin.ts` — Added `uWindHeightScale` uniform (`windHeightScale`) to both GLSL and WGSL branches so normalized GLB clumps (`0.33 m` and `0.245 m`) and procedural mid/far LODs (`0.30 m`) all keep blade roots locked strictly at `y = 0`.
- `/src/engine/types.ts` — Added `GrassShadowMode` (`'none' | 'receive' | 'cast_opaque'`), `primaryGlbDensity`, and `meadowGlbDensity`; tuned LOD distances and wind strength per quality tier without altering `detectRecommendedQuality()`.
- `/src/lighting/LightingSystem.ts` — Added `setExtraShadowCasters(meshes)` to swap optional opaque grass shadow casters cleanly without disturbing static wall/gate/well casters, retaining `REFRESHRATE_RENDER_ONCE` cached shadow rendering.
- `/src/vegetation/VegetationSystem.ts` — Integrated both GLB clump assets into the existing `4 × 4` spatial-chunked thin-instance LOD system, added strict architectural exclusions (`isInsideArchitecture`), configurable shadow mode handling, async `loadGlbAssets()` with cancellation, `getShadowCasters()`, `getAssetStats()`, and full disposal.
- `/src/arena/buildArena.ts` — Wired non-blocking `vegetation.loadGlbAssets(() => disposed)` and synced `lighting.setExtraShadowCasters(vegetation.getShadowCasters())` on GLB load completion and quality switches.

### Preserved Unchanged
- Arena dimensions (`40 × 40 m`), wall height (`15.0 m`), corner bastion towers, South Gatehouse, central well position/opening/water level, organic stone scatter (no paved road/path to the well), camera system, player controls, flowers, clover, climbing ivy, corner shrubs, and butterfly system.

---

## 2. GLB Asset Inspection & Integration

### `public/models/vegetation/grass-clump-v1-lod0.glb` (861.5 KB)
- **Geometry**: 1 mesh (`grass`), 1 primitive, `6,702` vertices, `14,748` indices (**`4,916` triangles**).
- **Attributes & Extensions**: Quantized `POSITION` (normalized `int16`), `NORMAL` (`int8`), `TEXCOORD_0` (`uint16`), `COLOR_0` (RGB vertex colors), custom `_WIND` (`vec4`). Requires `EXT_meshopt_compression`, `KHR_mesh_quantization`, and `KHR_texture_basisu`.
- **Dimensions**: Raw node-transformed bounds are ~`0.925 × 0.708 × 0.993 m` (base at `y ≈ -0.033 m`). Normalized on load to **`0.33 m` height** (`min.y = 0`, X/Z centered) so tufts sit naturally in the courtyard.
- **Material & Textures**: `alphaMode: MASK` (`alphaCutoff: 0.45` tuned), `doubleSided: true`, `metallic: 0`, `roughness: 0.78` tuned; embedded KTX2/UASTC textures (`grass_color_1024` `1024×1024`, 11 mips; `grass_normal` `512×512`, 10 mips).
- **Animations**: None (animated via attached GPU `GrassWindPlugin`).
- **Role**: Primary lush foreground focal clump at `LOD0`. Uses independent jittered fBM-warped scatter and subtle organic clustering.
- **Note on Decoders**: Babylon.js fetches `meshopt_decoder.js` and KTX2/Zstd/UASTC WASM transcoders from `https://cdn.babylonjs.com` at runtime. A `12 s` timeout and catch handler ensure offline/blocked environments fall back gracefully without stalling startup.

### `public/models/vegetation/medium-meadow-grass-clump-25-cm-game-ready.glb` (673.0 KB)
- **Geometry**: 1 mesh (`Meadow grass clump`), 1 primitive, `2,240` vertices, `8,160` indices (**`2,720` triangles**).
- **Attributes & Extensions**: Standard `float32` `POSITION`, `NORMAL`, `TEXCOORD_0`. **Zero required glTF extensions** (only optional `KHR_materials_specular`).
- **Dimensions**: Exact `0.264 × 0.245 × 0.298 m` (base at `y ≈ 0.000 m`). Preserved at real-world **`0.245 m` height** (`min.y = 0`, X/Z centered).
- **Material & Textures**: **Opaque** (`PBRMATERIAL_OPAQUE`, zero alpha overdraw), `doubleSided: true`, `metallic: 0`, `roughness: 0.76` tuned; embedded `2048×2048` RGB PNG atlas (`b8_grass_blades_atlas_basecolor`, measured average RGB `[113, 131, 64]`).
- **Animations**: None (animated via attached GPU `GrassWindPlugin`).
- **Role**: High-density meadow fill at `LOD0` and opaque shadow caster on `High`/`Ultra` (avoids alpha-test shadow cost).

---

## 3. Approximate Instance Counts per Quality Profile

Counts are upper-bound estimates before rock-clearance rejection (`~5–10%` fewer after boulder exclusions and clustering thin-out). Each GLB is loaded **once** and shared via thin instances across 16 spatial chunks (`10 × 10 m`).

| Profile | Primary GLB (`grass-clump-v1`, 4,916 tris) | Meadow GLB (`medium-meadow`, 2,720 tris) | Combined GLB Clumps (`LOD0` pool) | Mid/Far Procedural Pool (`LOD1`/`LOD2`) | `LOD0 / LOD1 / LOD2` Dist (m) | Grass Shadow Mode | Wind Strength |
| --- | ---: | ---: | ---: | ---: | --- | --- | --- |
| **Low** | ~157 | ~343 | ~500 | ~2,423 | `7.5 / 18 / 38` | `none` | `0.025` |
| **Medium** | ~271 | ~594 | ~865 | ~3,952 | `11.5 / 24 / 50` | `receive` | `0.036` |
| **High** | ~410 | ~854 | ~1,264 | ~5,560 | `16.5 / 32 / 62` | `cast_opaque` | `0.044` |
| **Ultra** | ~551 | ~1,166 | ~1,717 | ~6,969 | `24 / 42 / 72` | `cast_opaque` | `0.050` |

*Clover (`min(130, round(95 * density))`), sparse wildflowers (`min(14, round(9 * density) + 3)` drifts of `3–6` blooms), climbing ivy, and corner shrubs scale as before and remain secondary to the grass.*

---

## 4. Instancing, Architectural Clearance & LOD Strategy

- **Single Shared Load & Material Reuse**: Each GLB loads once via `LoadAssetContainerAsync`, extracts dequantized `Float32Array` `VertexData`, and shares that geometry and its single tuned `PBRMaterial` across all 16 chunks.
- **Thin Instances & Frustum Culling**: Every chunk (`4 × 4` grid of `10 × 10 m`) owns thin-instanced `lod0Primary`, `lod0Meadow`, `lod0Fallback`, `lod1`, and `lod2` meshes with `thinInstanceEnablePicking = false` and `hasVertexAlpha = false`.
- **LOD Progression**:
  - `LOD0` (near camera): Both real GLB assets (`lod0Primary` + `lod0Meadow`).
  - `LOD1` (mid distance): 10-blade 2-segment curved thin-blade tufts calibrated to the GLB green RGB `[113, 131, 64]` palette.
  - `LOD2` (far distance): 6-blade 1-segment light meadow tufts.
  - **Progressive Startup / Fallback**: Frame 1 renders immediately with procedural `LOD0` fallback; once GLBs finish loading, chunks swap smoothly to real GLB thin instances.
- **GPU Wind**: `GrassWindPlugin` animates all active grass layers on the GPU (2–3 float uniforms per frame, zero CPU matrix uploads).
- **Architectural Clearances**: `isInsideArchitecture()` excludes the curtain wall plinth perimeter, central well curb & shaft opening (`outerRadius + 0.22 m`), South Gatehouse piers/doorway, all 4 corner bastion towers, and all stepped interior buttresses, alongside `getRockClearance()` for boulders.
- **Configurable Shadows**: `Low` disables grass shadows completely; `Medium` enables `receiveShadows`; `High`/`Ultra` add opaque `lod0Meadow` chunk meshes to `LightingSystem.setExtraShadowCasters()` while keeping `transparencyShadow = false` and `REFRESHRATE_RENDER_ONCE` caching.
- **Disposal**: `dispose()` cancels pending GLB loads, disposes `AssetContainer`s, tuned GLB materials/textures, procedural materials, and chunk meshes.

---

## 5. TypeScript, Build & Asset Path Validation

- **`tsc --noEmit` (`lint_applet`)**: **Passed** (exit code 0, zero errors).
- **`vite build` (`compile_applet`)**: **Succeeded** (`Build succeeded - the applet is compiled`).
- **Asset Copy Check**: Both `grass-clump-v1-lod0.glb` (862K) and `medium-meadow-grass-clump-25-cm-game-ready.glb` (673K) are present in both `public/models/vegetation/` and `dist/models/vegetation/`.

---

## 6. Remaining Visual Limitations & Unverified Runtime Items

No headless browser or screenshot tool is available in this environment, so live visual inspection and GPU execution were **not** performed here. The following should be checked in the live preview:

- **GLB Runtime Decoding**: Verify `grass-clump-v1-lod0.glb` fetches `meshopt_decoder.js` and KTX2/UASTC decoders cleanly from `cdn.babylonjs.com` (if blocked, the app automatically falls back to `medium-meadow` + procedural clumps).
- **Visual Blending**: Check color, roughness, and height transitions between `grass-clump-v1`, `medium-meadow`, and `LOD1`/`LOD2` procedural blades from `1.70 m` eye level, plus wind sway synchronization.
- **Shadow Coverage on High/Ultra**: Because `LightingSystem` caches directional shadows with `REFRESHRATE_RENDER_ONCE`, only `lod0Meadow` chunks enabled at load or quality/preset switch appear in the static shadow snapshot (walking into distant chunks will not trigger per-frame shadow regeneration).
- **Architecture & Well Obstruction**: Confirm visually from multiple angles that grass blades near the `outerRadius + 0.22 m` well ring, gatehouse threshold, and rocks never visually intrude on stone surfaces.

---

## 7. Remaining Performance Risks

- **High Triangle Density at `LOD0`**: Each `grass-clump-v1-lod0.glb` clump is `4,916` triangles (alpha-masked) and each `medium-meadow` clump is `2,720` triangles. On `Ultra` (`24 m` `LOD0` radius covering ~6–9 chunks), active `LOD0` geometry can reach `~1.0M–1.6M+` triangles before frustum culling; dedicated gaming GPUs handle this comfortably, whereas integrated GPUs should stay on `Low` or `Medium`.
- **Alpha-Mask Overdraw**: `grass-clump-v1-lod0.glb` uses `alphaMode: MASK`, which adds fragment overdraw up close on weak integrated GPUs (mitigated by limiting its count and keeping `medium-meadow` opaque).
- **2048px PNG Decode Memory**: `medium-meadow` embeds a `2048×2048` RGB PNG (~16 MB RGBA uncompressed in GPU VRAM, loaded once and shared).
- **Startup Network Latency**: Downloading Babylon's external meshopt/KTX2 WASM decoders adds minor async delay on cold cache; frame 1 remains responsive via procedural fallback.
