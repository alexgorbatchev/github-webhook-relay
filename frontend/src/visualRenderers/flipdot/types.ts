/** A step across the grid: columns right, rows down. */
export type Direction = readonly [col: number, row: number];

/** A linear RGB colour. */
export type Rgb = readonly [number, number, number];

/** A lit face's finish: metalness, roughness along and across the brushing, and glow. */
export type Finish = readonly [number, number, number, number];

/** How reduced motion slows the wall down. */
export interface IFlipdotMotion {
  /** Multiplies how long one flip takes. */
  swing: number;
  /** Multiplies the delays that spread a pattern into a wave. */
  pace: number;
  /** Rings a release's shockwave sends across the wall. */
  ringTrain: number;
  /** Multiplies the wall's drift and the wandering of its key light. */
  drift: number;
}

/** The disc grid that covers the view, and the part of it that is visible, in columns and rows. */
export interface IFlipdotGrid {
  cols: number;
  rows: number;
  firstCol: number;
  lastCol: number;
  firstRow: number;
  lastRow: number;
}

/** A disc that pulses instead of holding: it flips lit for `dwell` seconds, `pulses` times, `period` seconds apart. */
export interface IFlipdotTrain {
  pulses: number;
  period: number;
  dwell: number;
}

/** The load control's levers, which the patterns read when they size and time a mark. */
export interface IFlipdotLoad {
  /** Multiplies how long marks stay lit; it grows while the wall is dark and shrinks while it is crowded. */
  holdScale: number;
  /** Share of routine CI that is drawn at all; it falls only under sustained overload. */
  density: number;
  /** Short-term over long-term arrival rate, 1 to 3: CI lines grow during a surge. */
  surge: number;
}

/** Seconds after a pattern starts at which the disc in column `col` flips. */
export type ColumnDelay = (col: number) => number;
