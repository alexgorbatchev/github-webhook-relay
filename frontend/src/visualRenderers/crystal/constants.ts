export const TAU = Math.PI * 2;
/** Radius of the disc that holds the nucleation sites. */
export const BED_RADIUS = 5.3;
/** Specimen clusters; every repository hashes to one of them. */
export const SITE_COUNT = 9;
/** Crystals per cluster before the oldest is pushed to sublimate. */
export const SITE_MAX = 13;
/** The crystal pool. */
export const CRYSTALS = 150;
/** Terraces per crystal. */
export const LEVELS = 14;
/** The terrace instance pool. */
export const INSTANCES = CRYSTALS * LEVELS;
/** Concurrent bloom waves: iridescent, or magenta for failures. */
export const WAVES = 24;
export const GLINTS = 48;
export const MOTES = 768;
/** Output-space colour that fog, sky and floor converge to. */
export const FOG = [0.011, 0.01, 0.016] as const;
export const FOG_DENSITY = 0.035;

/** Seconds a crystal keeps after its last growth before it starts to sublimate. */
export const GRACE = 40;
/** Seconds after nucleation when sublimation starts regardless of activity. */
export const MAX_AGE = 300;
/** Seconds to sublimate at neutral pressure. */
export const DECAY_TIME = 110;
/** Nanometres: freshly grown bismuth carries a thin straw-gold oxide. */
export const OXIDE_FRESH = 112;
/** Nanometres per second: the film thickens, so colours age gold, magenta, blue, green. */
export const OXIDE_RATE = 0.6;

/** Refractive index of the Bi2O3 film. */
export const FILM_N = 2.45;
/** Bismuth's complex refractive index (n, k); a darker absorbing base deepens the interference minima. */
export const BISMUTH = [1.8, 2.6] as const;

/** Kinds of terrace a crystal grows. */
export const LEDGE_OK = 0;
export const LEDGE_FAIL = 1;
export const LEDGE_CANCEL = 2;
export const LEDGE_SEED = 3;
export const LEDGE_RELEASE = 4;
export const LEDGE_GLEAM = 5;
/** Ambient growth while traffic is quiet: it extrudes without a glow of its own. */
export const LEDGE_QUIET = 6;

/** Glows a terrace can carry for a moment. */
export const GLOW_NONE = 0;
export const GLOW_OK = 1;
export const GLOW_FAIL = 2;
export const GLOW_GLEAM = 3;
export const GLOW_RELEASE = 4;
export const GLOW_SEED = 5;
export const GLOW_TARNISH = 6;
export const GLOW_ALARM = 7;

/** Emissive accents (blooms, glints, sparks) follow the oxide sequence: gold, magenta, violet, blue, green. */
export const PALETTE = [
  [1.0, 0.6, 0.12],
  [0.84, 0.22, 0.68],
  [0.3, 0.22, 1.0],
  [0.05, 0.62, 1.0],
  [0.2, 0.95, 0.5],
  [1.0, 0.86, 0.22],
] as const;

/** The canvas pixel budget (1440p-class) and the largest device pixel ratio. */
export const MAX_CANVAS_PIXELS = 2560 * 1440;
export const MAX_PIXEL_RATIO = 1.5;
/** The floor's mirror pass renders at this fraction of the canvas resolution. */
export const REFLECTION_SCALE = 0.6;
