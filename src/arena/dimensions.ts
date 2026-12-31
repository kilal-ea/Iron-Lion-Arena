/**
 * Single source of truth for Iron Lion Arena real-world dimensions (meters).
 * Aligned with the approved enclosed medieval castle courtyard reference:
 *   - 40m Ã— 40m interior courtyard (x âˆˆ [-20, +20], z âˆˆ [-20, +20], 1,600 mÂ²)
 *   - Four continuous connected warm limestone walls (merlon crest exact 15.0m)
 *   - Four flat-topped crenellated corner bastion towers rising above the walls
 *   - Cantilevered timber defensive walkways (allure) on all four interior walls
 *   - Wide rectangular flat-topped crenellated South Gatehouse with Iron Lion crest
 *   - Central rustic limestone well ringed by a cruciform cobblestone path network
 *
 * Babylon.js left-handed coordinate convention:
 *   +Y = Up, +X = East, -X = West, +Z = North, -Z = South (main gatehouse wall)
 */
export const ARENA_DIM = {
  /** Interior castle courtyard spans x âˆˆ [-20, +20], z âˆˆ [-20, +20] (1,600 mÂ²) */
  interiorSize: 40,
  halfInterior: 20,

  /** Main curtain wall parapet crest height (merlon tops) */
  wallHeight: 15.0,
  wallThickness: 2.5,

  /** Architectural vertical levels matching reference proportions */
  plinthHeight: 1.15,
  plinthDepth: 0.28,
  walkwayY: 11.45,
  corbelLineY: 12.95,
  parapetBaseY: 13.55,
  merlonTopY: 15.0,

  /** Corner bastion keep towers (flat-topped crenellated square keeps, NO pyramid roofs) */
  cornerTowerSize: 6.8,
  cornerTowerHeight: 18.0,
  cornerTowerParapetTopY: 19.35,

  /** Stepped battered buttresses projecting from curtain wall faces */
  buttressWidth: 1.18,
  buttressDepth: 0.72,

  /** Wide rectangular flat-topped South Gatehouse (-Z wall, centered at x = 0) */
  gate: {
    openingWidth: 5.4,
    openingHalfWidth: 2.7,
    springY: 4.15,
    apexY: 6.85,
    doorDepthOffset: -1.18,
    blockWidth: 10.6,
    blockDepth: 4.2,
    blockHeight: 15.8,
    blockParapetTopY: 17.2,
  },

  /** Central rustic limestone castle well at exact (0, 0, 0) */
  well: {
    plazaOuterRadius: 4.35,
    outerRadius: 1.52,
    innerRadius: 1.06,
    curbHeight: 1.08,
    shaftDepth: 4.4,
    waterY: 0.2,
    postHeight: 2.78,
    postOffsetX: 1.46,
    windlassY: 2.15,
    roofPeakY: 4.05,
  },
} as const;


