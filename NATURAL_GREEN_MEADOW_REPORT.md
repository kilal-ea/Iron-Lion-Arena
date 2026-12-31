# Natural Green Meadow Refinement Report — Iron Lion Arena

## 1. Modified Files

1. `src/engine/types.ts` — Reduced `butterflyCount` by exactly 50% across all three quality profiles (`16 → 8`, `28 → 14`, `44 → 22`).
2. `src/materials/textureGenerator.ts` — Reworked `generateMeadowGroundMaps` into a continuous healthy green meadow turf texture (light green, medium green, subtle olive) with fine blade micro-relief; lifted root shading and removed yellow tip cast in `generateGrassBladeMaps`.
3. `src/materials/MaterialLibrary.ts` — Recalibrated `meadowGround` and `grassBlade` PBR properties (`albedoColor`, `bumpLevel`, `aoStrength`, `environmentIntensity`) so grass integrates naturally with sunlit turf without looking dark, muddy, or yellow.
4. `src/arena/ArenaFloor.ts` — Minimized `getTrampledSoilMask` to subtle stone-rim wear only (removing large bare-loam clearings and wide dirt aprons) and shifted `arena_floor_mesh` vertex colors to healthy light/medium/olive green shades with gentler AO along walls, corners, and rocks.
5. `src/vegetation/VegetationSystem.ts` — Corrected triple-darkening color multiplication across grass blades and instances, softened blade width/taper, enabled full courtyard green grass coverage without bare soil cutouts, reduced wildflower count to low-to-medium sparse spacing, shrunk flower sizes, and replaced blue cornflower with occasional blush pink alongside white, soft yellow, and light purple.
6. `src/vegetation/ButterflySystem.ts` — Raised flight altitudes significantly, dispersed spawns across the full courtyard using golden-angle spacing with minimum separation, added lightweight pairwise separation steering, removed low grass-touching `landing`/`resting` states, and slightly increased wing scale for readability against castle walls and sky.

### Preserved Untouched
- Arena dimensions (`40m × 40m`), castle walls, corner towers, South Gate geometry/position, central well geometry, opening (`innerRadius = 1.06`), water level (`waterY = 0.2`) and water animation, irregular limestone rock scatter, camera presets/controls, lighting/shadow setup, sky dome, outer landscape, and HUD.
- No new npm dependencies were added, and no paved road or stone path to the central well was created.

---

## 2. Full Green Grass Coverage Changes

- **Root cause fixed (triple darkening & yellow bias)**:
  - Previously, grass multiplied dark linear blade vertex colors (`baseG ≈ 0.28–0.37`, root shade `0.34`), darkened per-instance colors (`shade ≈ 0.66–0.96`), a root-darkened/yellow-tipped blade texture (`0.56–1.02` with warm yellow tips), and `grassBlade.albedoColor = (0.9, 0.91, 0.82)`, pulling lower blades toward muddy/black tones and upper blades toward straw yellow.
  - Now blade vertex colors (`medium`: `R 0.23–0.27, G 0.44–0.50, B 0.15–0.18`; `light`: `R 0.33–0.38, G 0.55–0.61, B 0.19–0.22`; `olive`: `R 0.28–0.32, G 0.40–0.45, B 0.14–0.16`) use gentle root-to-tip shading (`0.66 → 1.04`) matched directly to the linear-space ground texture and brighter instance colors (`~0.84–1.02`).
- **Softer blade silhouettes**:
  - Increased blade half-width from `0.013–0.025` to `0.017–0.030` (before `widthScale`).
  - Softened tip taper from `1 - t^1.2 * 0.93` (sharp spikes) to `1 - t^1.35 * 0.76`.
  - Calmed bend/twist slightly for a fuller, gentler meadow look.
- **Full courtyard coverage (no large exposed soil areas)**:
  - Removed `sparseGap` and `soilWear` cutouts and the `centerOpen` density hole from `meadowMask`, keeping grass growing cleanly across the entire courtyard while keeping the central zone slightly shorter (`shortClump` favored inside `r < 6.4m`) for clear sightlines to the well.
  - Tightened scatter cell step from `0.78 / sqrt(max(0.35, density))` to `0.62 / sqrt(max(0.4, density))` with domain-warped organic jitter and no artificial grid lines.
  - Hard rock-core exclusion (`getRockClearance < 0.24`) and well curb exclusion (`outerRadius + 0.18`) remain intact.
  - `generateMeadowGroundMaps` replaced brown earth/straw thatch patches with continuous healthy light green, medium green, and subtle olive turf (`ao` lifted to `0.68–1.0`, `bump` softened to `2.2`).
  - `ArenaFloor.ts` reduced `getTrampledSoilMask` from `max(wellEarth*0.82, gateApron*0.9, loamPockets*0.78)` to subtle stone-rim wear (`max(wellEdge*0.24, gateApron*0.28)`, capped at `0.32`), softened `wallAO` (`0.70 → 0.84`), `cornerAO` (`0.18 → 0.10`), and `rockAO` (`0.24/0.14 → 0.14/0.08`), and blended rock borders with soft mossy green instead of brown dirt.
- **Material tuning (`src/materials/MaterialLibrary.ts`)**:
  - `meadowGround`: `bumpLevel = 0.78` (was `1.05`), `aoStrength = 0.78` (was `0.92`), `albedoColor = (1.0, 1.06, 0.95)` (was `(0.92, 0.92, 0.85)`), `environmentIntensity = 0.78` (was `0.6`).
  - `grassBlade`: `bumpLevel = 0.58` (was `0.82`), `aoStrength = 0.62` (was `0.82`), `albedoColor = (1.0, 1.08, 0.94)` (was `(0.9, 0.91, 0.82)`), `environmentIntensity = 0.88` (was `0.72`).

---

## 3. Flower Refinement (Low to Medium Density)

- **Density reduced**:
  - Drift count changed from `Math.round(32 * density) + 6` to `Math.round(11 * density) + 3`:
    - Low (`0.48`): `21 → 8` drifts
    - Medium (`0.78`): `31 → 12` drifts
    - High (`1.0`): `38 → 14` drifts
  - Blooms per drift reduced from `7–20` to `3–6`.
  - Wider irregular drift radius (`0.65–4.05m`, previously `0–2.3m`) with an explicit **`0.72m` minimum spacing** check between any two blooms so flowers stay scattered and never form dense carpets or identical clumps.
- **Smaller, subtler blooms**:
  - `daisy` (white): `petalRadius 0.064 → 0.044`, `stemHeight 0.30 → 0.22`.
  - `buttercup` (soft yellow): `petalRadius 0.054 → 0.038`, `stemHeight 0.25 → 0.19`.
  - `lavender` (light purple): `petalRadius 0.050 → 0.036`, `stemHeight 0.28 → 0.21`.
  - `campion` (occasional blush pink, replacing cornflower blue): `petalRadius 0.038`, `stemHeight 0.20`, RGB `(0.80, 0.60, 0.66)`.
  - Species mix: ~38% white, ~27% soft yellow, ~22% light purple, ~13% blush pink.
  - Scale range narrowed from `0.68–1.30` to `0.72–1.08` with softer muted tint variation (`0.70–0.98`).
- Broadleaf clover rosettes reduced slightly (`Math.round(170 * density)` → `Math.round(120 * density)`) and lifted to healthy green tones.

---

## 4. Butterfly Comparison — Before vs. After

### Count (50% reduction across all tiers)
| Quality Tier | Before | After | Change |
| :--- | :---: | :---: | :---: |
| Low | 16 | **8** | -50% |
| Medium (default) | 28 | **14** | -50% |
| High | 44 | **22** | -50% |
| Pool capacity (`maxAgents`) | 48 | **24** | -50% |

### Flight Altitude & Behavior
| Metric | Before | After |
| :--- | :--- | :--- |
| Minimum floor clearance | `groundY + 0.16m` | **`groundY + 1.90m`** |
| Maximum ceiling | `4.10m` | **`6.40m`** |
| Cruise target altitude | `0.55m – 2.95m` (plus flower dips `0.38m – 0.63m`) | **`groundY + 2.30m – 6.00m`** (centered on per-agent `preferredAlt` of `2.50m – 5.50m`, avg **`~4.0m`**) |
| Initial spawn altitude | `0.72m – 2.17m` (first 12 clustered near well) | **`2.40m – 5.60m`** (golden-angle spread across courtyard) |
| Initial horizontal spacing | Clustered (`r = 3.2m – 8.4m`) | Wide distribution (`r = 5.2m – 17.6m`, min **`4.5m`** apart) |
| In-flight separation | None | Pairwise separation steering within **`5.0m`** radius |
| Flight states | `cruising`, `hovering`, `landing`, `resting` (on flowers), `takeoff` | **`cruising`, `soaring`, `hovering`** (never touches ground/grass) |
| Wing scale (visibility) | `0.85 – 1.30` | **`1.04 – 1.42`** |
| Speed & wingbeat | `0.85 – 2.00 m/s`, `7.5 – 12.0 rad/s` | **`0.72 – 1.50 m/s`**, **`6.2 – 10.0 rad/s`** (calmer, smoother) |
| Ground shadow disc cutoff | `< 2.6m` | `< 3.4m` (smaller, softer scale) |

---

## 5. Performance Notes (Intel HD 520 / 16 GB RAM)

- Preserved 100% opaque thin-instanced grass ribbons (zero alpha overdraw), shared materials, and shared geometry.
- Dynamic wind sway remains capped at `44` clumps (low) / `72` clumps (medium/high, reduced from `84`).
- Halving butterfly count cuts butterfly mesh transforms, wing updates, and alpha-tested draws by 50%. Pairwise separation checks at most `22` agents (~231 comparisons/frame on High, ~91 on Medium) — negligible CPU cost.
- No new textures, real-time shadows, lights, or post-processing effects were added.

---

## 6. Validation Results

- **TypeScript check (`npm run lint` / `tsc --noEmit`)**: Passed with 0 errors.
- **Production build (`vite build` via `compile_applet`)**: Succeeded (`Build succeeded - the applet is compiled`).
- **Live rendered inspection**: **Not performed** — this environment does not provide a headless browser or screenshot capture tool, so live WebGPU/WebGL frames could not be inspected automatically.

---

## 7. Remaining Visual Limitations

- Visual quality **has not been verified from rendered screenshots**; please inspect the live preview across `overview`, `gate`, `well`, `walls`, `meadow`, and `plan` camera presets and all three lighting presets (`afternoon`, `noon`, `overcast`) to confirm:
  - Green grass hue/brightness matches your target (not slightly too bright or too saturated under `afternoon` ACES contrast + `globalSaturation = 8`).
  - Grass blade overlap and softness near the central well curb and limestone rocks.
  - Flower sparsity and color subtlety (white, yellow, light purple, blush pink).
  - Butterfly visibility and height framing against the warm limestone walls and sky.
- `flowerAnchors` parameter remains in `buildButterflySystem` signature for API compatibility with `buildArena.ts`, though butterflies no longer descend to flowers.
- Existing `totalInstances` HUD counter in `src/arena/buildArena.ts` still reports the initial-load instance total rather than refreshing after a runtime quality switch.
- Actual FPS on physical Intel HD 520 hardware should be measured in-browser, especially at `high` quality (`cellStep = 0.62m`).
