import { hashText } from "../../visuals/hashText";
import type { ISceneClock, ISceneEvent } from "../../visuals/types";
import {
  BRASS,
  CHAMPAGNE,
  COPPER,
  DIRECTIONS,
  GLYPH_GAP,
  GLYPH_H,
  GLYPH_W,
  GLYPHS,
  GOLD,
  NICKEL,
  PLATINUM,
  SETTLE,
  STEEL,
  SUNGOLD,
  TEAL,
  VERMILION,
} from "./constants";
import type { IFlipdotBoard } from "./createFlipdotBoard";
import { layoutLettering, letteringWidth } from "./layoutLettering";
import type { ColumnDelay, Direction, IFlipdotGrid, IFlipdotLoad, IFlipdotMotion, IFlipdotTrain } from "./types";

export interface IFlipdotPatterns {
  /** The load control's levers, which the intake adjusts. */
  load: IFlipdotLoad;
  /** Sets the grid and the visible part of it that events land in. */
  setGrid(grid: IFlipdotGrid): void;
  /** Draws one event's mark at its repository's place on the wall. */
  draw(event: ISceneEvent): void;
  /** Idle ambience: one loose disc somewhere flips over, briefly. */
  tick(): void;
  /**
   * Clears a wall that has grown too busy with a wipe, a band of discs flipping over that sweeps across the whole wall
   * and leaves it dark behind it. A wipe never starts while the last one runs, nor within WIPE_COOLDOWN seconds of its
   * end.
   */
  sweep(): void;
  /** Moves a running wipe on: erases every disc its band has reached since the last call. */
  advance(): void;
  /** Moves the stored times `shift` seconds back, as the clock is. */
  rebase(shift: number): void;
}

/** A box of discs on the wall, inclusive, and the scene time it is kept until. */
interface ICaption {
  left: number;
  right: number;
  top: number;
  bottom: number;
  until: number;
}

interface IDiskOptions {
  /** Cells closer to the centre than this stay untouched. */
  inner?: number;
  /** Seconds before the outermost delay starts. */
  start?: number;
  /** Extra hold per cell of distance from the centre; negative values let the rim go first. */
  holdPerCell?: number;
  /** The wave runs inward instead of outward. */
  implode?: boolean;
}

/** Seconds between full-wall shockwaves at least; a release inside the gap gets a smaller ring. */
const SHOCKWAVE_GAP = 12;
/** Cells per second a wipe crosses the wall at, seconds each disc shows its face, and timing jitter. */
const SWEEP_SPEED = 20;
const SWEEP_DWELL = 0.15;
const SWEEP_JITTER = 0.02;
/** Seconds after a wipe ends before the next may start, so a wall under constant overload is not wiped back to back. */
const WIPE_COOLDOWN = 15;
/** Event origins remembered for the idle ticks, and how far from one a tick lands, in cells. */
const RECENT = 12;
/**
 * Repository names spelled for releases and pull requests: seconds each disc holds, the reveal's seconds per column and
 * per line, discs kept clear of the visible wall's edges, the priority that writes over every mark (a release's
 * shockwave only twirls a written name), and seconds after one name has cleared before the next may start, so names never pile up.
 */
const NAME_HOLD = 6;
const NAME_STEP = 0.012;
const NAME_LINE_STEP = 0.12;
const NAME_MARGIN = 1;
const NAME_PRIORITY = 6;
const NAME_GAP = 2;
const TICK_SPREAD = 4;

const DIAGONALS: readonly Direction[] = [
  [1, 1],
  [-1, 1],
  [1, -1],
  [-1, -1],
];
const PULL_REQUEST_DIRECTIONS: readonly Direction[] = [
  [0, 1],
  [0, -1],
  [1, 1],
  [-1, 1],
];

/** A 32-bit integer finaliser, so nearby hashes land far apart. */
function mix32(value: number): number {
  let hash = value >>> 0;
  hash ^= hash >>> 16;
  hash = Math.imul(hash, 0x7feb352d);
  hash ^= hash >>> 15;
  hash = Math.imul(hash, 0x846ca68b);
  hash ^= hash >>> 16;
  return hash >>> 0;
}

/**
 * Turns events into flip patterns on the wall. Each repository has a place on the visible wall from its hash. Routine
 * CI is the texture: brass dots for queued and running work, short gold lines and rings for success, steel stubs for
 * cancellations. A CI failure is a vermilion cross or framed block with a double ring rippling out of it. Pushes are
 * long nickel bands, pull requests teal bands, a merge a champagne chevron with a ring, issues and comments copper
 * rings, a star a platinum asterisk, forks and branches short lines, and a release a sungold sunburst whose shockwave
 * twirls the whole wall. Releases and pull requests also spell their repository name in a 3x5 dot-matrix font, one name
 * at a time.
 */
export function createFlipdotPatterns(
  board: IFlipdotBoard,
  clock: ISceneClock,
  random: typeof Math.random,
  motion: IFlipdotMotion,
): IFlipdotPatterns {
  const load: IFlipdotLoad = { holdScale: 1.4, density: 1, surge: 1 };
  let grid: IFlipdotGrid = { cols: 0, rows: 0, firstCol: 0, lastCol: -1, firstRow: 0, lastRow: -1 };
  let lastShockwave = -100;
  let nameFreeAt = -100;
  // The showing name's box, padded by a disc, which lesser marks leave alone so the name stays legible.
  const caption: ICaption = { left: 0, right: -1, top: 0, bottom: -1, until: -100 };
  let sweepEndsAt = -100;
  // When the running wipe's band reaches each disc; Infinity once it has erased the disc.
  let wipeAt = new Float32Array(0);
  let wipeLeft = 0;
  // Where the latest events landed, for the idle ticks.
  const recentCols = new Int32Array(RECENT);
  const recentRows = new Int32Array(RECENT);
  let recentHead = 0;
  let recentCount = 0;
  const jitter = (amount: number) => 1 + amount * (random() * 2 - 1);
  const pulse = (period: number, dwell: number, pulses = 1): IFlipdotTrain => ({
    pulses,
    period: period * motion.swing,
    dwell: dwell * motion.swing,
  });

  function put(
    col: number,
    row: number,
    delay: number,
    colour: number,
    hold: number,
    priority: number,
    train: IFlipdotTrain | null = null,
  ): void {
    if (col < 0 || row < 0 || col >= grid.cols || row >= grid.rows) return;
    const isCaption =
      clock.now < caption.until &&
      col >= caption.left &&
      col <= caption.right &&
      row >= caption.top &&
      row <= caption.bottom;
    if (isCaption && priority < NAME_PRIORITY) return;
    board.flip(row * grid.cols + col, clock.now + delay * motion.pace, colour, hold, priority, train);
  }

  function line(
    col: number,
    row: number,
    direction: Direction,
    length: number,
    step: number,
    colour: number,
    hold: number,
    priority: number,
    start = 0,
  ): void {
    for (let k = 0; k < length; k++) {
      put(col + direction[0] * k, row + direction[1] * k, start + k * step, colour, hold * jitter(0.08), priority);
    }
  }

  function band(
    col: number,
    row: number,
    direction: Direction,
    length: number,
    width: number,
    step: number,
    colour: number,
    hold: number,
    priority: number,
  ): void {
    const across = [-direction[1], direction[0]];
    const half = Math.floor(length / 2);
    for (let k = -half; k <= half; k++) {
      for (let w = 0; w < width; w++) {
        put(
          col + direction[0] * k + across[0] * w,
          row + direction[1] * k + across[1] * w,
          (k + half) * step + w * step * 2,
          colour,
          hold * jitter(0.25),
          priority,
        );
      }
    }
  }

  function disk(
    col: number,
    row: number,
    radius: number,
    speed: number,
    colour: number,
    hold: number,
    priority: number,
    train: IFlipdotTrain | null,
    options: IDiskOptions = {},
  ): void {
    const reach = Math.ceil(radius);
    const inner = options.inner ?? -1;
    for (let dy = -reach; dy <= reach; dy++) {
      for (let dx = -reach; dx <= reach; dx++) {
        const distance = Math.hypot(dx, dy);
        if (distance > radius + 0.01 || distance < inner) continue;
        const delay = (options.implode ? radius - distance : distance) / speed + (options.start ?? 0);
        const cellHold = hold * jitter(0.2) + (options.holdPerCell ?? 0) * distance;
        put(col + dx, row + dy, delay, colour, cellHold, priority, train);
      }
    }
  }

  function cross(col: number, row: number, arm: number, step: number, colour: number, hold: number, priority: number) {
    put(col, row, 0, colour, hold, priority);
    for (let k = 1; k <= arm; k++) {
      for (const [dx, dy] of DIAGONALS)
        put(col + dx * k, row + dy * k, k * step, colour, hold * jitter(0.15), priority);
    }
  }

  function outline(col: number, row: number, half: number, colour: number, hold: number, priority: number): void {
    for (let k = -half; k <= half; k++) {
      const delay = 0.2 + (k + half) * 0.035;
      put(col + k, row - half, delay, colour, hold * jitter(0.1), priority);
      put(col + half, row + k, delay, colour, hold * jitter(0.1), priority);
      put(col - k, row + half, delay, colour, hold * jitter(0.1), priority);
      put(col - half, row - k, delay, colour, hold * jitter(0.1), priority);
    }
  }

  function block(col: number, row: number, half: number, colour: number, hold: number, priority: number): void {
    for (let dy = -half; dy <= half; dy++) {
      for (let dx = -half; dx <= half; dx++) {
        put(col + dx, row + dy, (Math.abs(dx) + Math.abs(dy)) * 0.04, colour, hold * jitter(0.15), priority);
      }
    }
  }

  function release(col: number, row: number): void {
    const now = clock.now;
    if (now - lastShockwave > SHOCKWAVE_GAP) {
      // The shockwave twirls the whole wall, ring after ring; at most one every SHOCKWAVE_GAP seconds.
      lastShockwave = now;
      const train = pulse(0.75, 0.18, motion.ringTrain);
      const speed = 15;
      for (let r = 0; r < grid.rows; r++) {
        for (let c = 0; c < grid.cols; c++) {
          const distance = Math.hypot(c - col, r - row);
          if (distance < 4) continue;
          board.flip(r * grid.cols + c, now + (0.1 + distance / speed) * motion.pace, PLATINUM, 0, 5, train);
        }
      }
    } else {
      disk(col, row, 16, 15, PLATINUM, 0, 5, pulse(0.75, 0.18, 2), { inner: 4 });
    }
    disk(col, row, 3.6, 9, SUNGOLD, 22, 5, null, { holdPerCell: -0.8 });
    for (const direction of DIRECTIONS) {
      const length = direction[0] && direction[1] ? 9 : 13;
      for (let k = 4; k < length; k++) {
        put(col + direction[0] * k, row + direction[1] * k, 0.35 + k * 0.035, GOLD, 13 - k * 0.55, 5);
      }
    }
  }

  function ci(event: ISceneEvent, col: number, row: number, repositoryHash: number): void {
    const jobHash = mix32(repositoryHash ^ hashText(`${event.workflow ?? ""}/${event.job ?? ""}`));
    const direction = DIRECTIONS[jobHash & 7];
    const hs = load.holdScale;
    const failHold = Math.max(0.45, Math.min(1, hs));
    const isJob = event.event === "workflow_job" || event.event === "check_run";
    // Under sustained overload, thin routine CI before the wall can wash out.
    if (!event.isFailure && random() > load.density) return;
    if (isJob) {
      const length = Math.min(11, Math.round((4 + ((jobHash >>> 3) % 5)) * (0.75 + 0.3 * load.surge)));
      if (event.action !== "completed") {
        const step = event.action === "queued" ? 1 : event.action === "in_progress" ? 2 : 3;
        put(col + direction[0] * step, row + direction[1] * step, 0, BRASS, (1.4 + random()) * hs, 0);
        return;
      }
      if (event.isFailure) {
        const failCol = col + direction[0] * 2;
        const failRow = row + direction[1] * 2;
        if (event.event === "workflow_job") cross(failCol, failRow, 3, 0.06, VERMILION, 24 * failHold, 3);
        disk(failCol, failRow, 7.5, 14, VERMILION, 0, 3, pulse(0.55, 0.2, 2), { inner: 4.2, start: 0.25 });
        return;
      }
      if (event.conclusion === "cancelled") {
        line(col + direction[0], row + direction[1], direction, 3, 0.06, STEEL, 4 * hs, 1);
        return;
      }
      if (event.event === "workflow_job") {
        line(col + direction[0], row + direction[1], direction, length, 0.055, GOLD, 5.5 * hs, 1);
      } else {
        put(col + direction[0] * (length + 1), row + direction[1] * (length + 1), 0, GOLD, 4 * hs, 1);
      }
      return;
    }
    if (event.action !== "completed") {
      put(col, row, 0, BRASS, 2.4 * hs, 0);
      return;
    }
    if (event.isFailure) {
      if (event.event === "workflow_run") {
        block(col, row, 1, VERMILION, 26 * failHold, 3);
        outline(col, row, 3, VERMILION, 22 * failHold, 3);
      }
      disk(col, row, 10, 15, VERMILION, 0, 3, pulse(0.55, 0.2, 2), { inner: 5, start: 0.15 });
      return;
    }
    if (event.conclusion === "cancelled") {
      put(col, row, 0, STEEL, 3 * hs, 1);
      return;
    }
    if (event.event === "workflow_run") disk(col, row, 2.9, 11, GOLD, 4.5 * hs, 1, null);
    else disk(col, row, 3.4, 14, GOLD, 0, 1, pulse(0, 0.2), { inner: 2.4 });
  }

  /** Spells `text` with its top-left disc at `left`, `top`; `delayAt` times each column's flip. */
  function spell(text: string, left: number, top: number, colour: number, delayAt: ColumnDelay): void {
    for (let index = 0; index < text.length; index++) {
      const glyph = GLYPHS[text[index]];
      if (!glyph) continue;
      const glyphLeft = left + index * (GLYPH_W + GLYPH_GAP);
      for (let y = 0; y < GLYPH_H; y++) {
        for (let x = 0; x < GLYPH_W; x++) {
          if (glyph[y][x] === "#")
            put(glyphLeft + x, top + y, delayAt(glyphLeft + x), colour, NAME_HOLD, NAME_PRIORITY);
        }
      }
    }
  }

  /**
   * Spells the event's repository name like a sign writing a caption: along the top or bottom edge of the visible wall,
   * whichever is farther from the mark at `row`, so the mark does not drown it, and centred on `col` where it fits. The
   * name always fits inside the visible wall, broken over lines if it must; the owner runs leftwards from its first
   * line and may run off the wall. One name at a time: while one shows, other events write none.
   */
  function lettering(event: ISceneEvent, col: number, row: number, colour: number): void {
    if (clock.now < nameFreeAt) return;
    const repository = event.repository.toLowerCase();
    const slash = repository.lastIndexOf("/");
    const owner = repository.slice(0, slash + 1);
    const name = repository.slice(slash + 1);
    const maxCols = grid.lastCol - grid.firstCol + 1 - 2 * NAME_MARGIN;
    const maxRows = grid.lastRow - grid.firstRow + 1 - 2 * NAME_MARGIN;
    const lineHeight = GLYPH_H + GLYPH_GAP;
    const lines = layoutLettering(name, maxCols, Math.floor((maxRows + GLYPH_GAP) / lineHeight));
    if (lines.length === 0) return;
    const width = Math.max(...lines.map(letteringWidth));
    const height = lines.length * lineHeight - GLYPH_GAP;
    const minLeft = grid.firstCol + NAME_MARGIN;
    const minTop = grid.firstRow + NAME_MARGIN;
    const left = Math.max(minLeft, Math.min(grid.lastCol - NAME_MARGIN - width + 1, col - Math.floor(width / 2)));
    const maxTop = grid.lastRow - NAME_MARGIN - height + 1;
    const top = row - minTop > maxTop + height - 1 - row ? minTop : maxTop;
    // The name writes out rightwards from the slash and the owner leftwards from it, line after line.
    lines.forEach((text, index) => {
      spell(text, left, top + index * lineHeight, colour, (at) => index * NAME_LINE_STEP + (at - left) * NAME_STEP);
    });
    const ownerLeft = left - GLYPH_GAP - letteringWidth(owner);
    spell(owner, ownerLeft, top, NICKEL, (at) => (left - at) * NAME_STEP);
    const reveal = Math.max(lines.length * NAME_LINE_STEP + width * NAME_STEP, (left - ownerLeft) * NAME_STEP);
    const clearedAt = clock.now + reveal * motion.pace + NAME_HOLD + SETTLE * motion.swing;
    nameFreeAt = clearedAt + NAME_GAP;
    caption.left = ownerLeft - 1;
    caption.right = left + width;
    caption.top = top - 1;
    caption.bottom = top + height;
    caption.until = clearedAt;
  }

  function organic(event: ISceneEvent, col: number, row: number): void {
    const senderHash = mix32(hashText(event.sender ?? ""));
    const hs = load.holdScale;
    switch (event.event) {
      case "push": {
        const direction: Direction = senderHash & 1 ? [1, 0] : [-1, 0];
        const length = 30 + ((senderHash >>> 4) % 22);
        band(col, row, direction, length, 1 + ((senderHash >>> 9) & 1), 0.02, NICKEL, 3 * hs, 2);
        return;
      }
      case "pull_request": {
        if (event.action === "opened" || event.action === "reopened" || event.action === "closed") {
          lettering(event, col, row, event.isMerge ? CHAMPAGNE : TEAL);
        }
        if (event.action === "closed") {
          if (event.isMerge) {
            line(col, row, [-1, -1], 8, 0.045, CHAMPAGNE, 7 * hs, 2);
            line(col + 1, row - 1, [1, -1], 7, 0.045, CHAMPAGNE, 7 * hs, 2, 0.045);
            disk(col, row, 4.4, 14, CHAMPAGNE, 0, 2, pulse(0, 0.2), { inner: 3.2, start: 0.35 });
          } else band(col, row, [0, 1], 7, 1, 0.04, STEEL, 3.5 * hs, 2);
          return;
        }
        const direction = PULL_REQUEST_DIRECTIONS[senderHash & 3];
        band(col, row, direction, 16 + ((senderHash >>> 3) % 10), 1, 0.03, TEAL, 5 * hs, 2);
        return;
      }
      case "pull_request_review":
        cross(col, row, 2, 0.05, TEAL, 4 * hs, 2);
        return;
      case "issues":
        if (event.action === "opened") {
          disk(col, row, 8, 18, COPPER, 0, 2, pulse(0.5, 0.18, 2), { inner: 1.5 });
          block(col, row, 0, COPPER, 8 * hs, 2);
        } else if (event.action === "closed") {
          disk(col, row, 7, 16, COPPER, 0, 2, pulse(0, 0.18), { implode: true });
        } else disk(col, row, 3.5, 14, COPPER, 0, 2, pulse(0, 0.18), { inner: 1 });
        return;
      case "issue_comment":
        disk(col, row, 2.6, 12, COPPER, 0, 2, pulse(0, 0.18), { inner: 1 });
        put(col, row, 0, COPPER, 4 * hs, 2);
        return;
      case "watch":
        put(col, row, 0, PLATINUM, 6, 2);
        for (const direction of DIRECTIONS) {
          const arm = direction[0] && direction[1] ? 2 : 4;
          for (let k = 1; k <= arm; k++) {
            put(col + direction[0] * k, row + direction[1] * k, k * 0.05, PLATINUM, 0, 2, pulse(0, 0.3));
          }
        }
        return;
      case "fork":
        line(col, row, [0, 1], 3, 0.05, CHAMPAGNE, 5 * hs, 2);
        line(col - 1, row - 1, [-1, -1], 3, 0.05, CHAMPAGNE, 5 * hs, 2, 0.15);
        line(col + 1, row - 1, [1, -1], 3, 0.05, CHAMPAGNE, 5 * hs, 2, 0.15);
        return;
      case "create":
        line(col, row, DIRECTIONS[senderHash & 7], 5, 0.05, NICKEL, 4 * hs, 2);
        return;
      case "delete":
        line(col, row, DIRECTIONS[senderHash & 7], 5, 0.05, STEEL, 3 * hs, 2);
        return;
      default:
        put(col, row, 0, NICKEL, 3 * hs, 1);
    }
  }

  return {
    load,
    setGrid(next) {
      if (next.cols !== grid.cols || next.rows !== grid.rows) {
        // The board has reset every disc for the new grid; a running wipe has nothing left to erase.
        wipeAt = new Float32Array(next.cols * next.rows).fill(Infinity);
        wipeLeft = 0;
      }
      grid = next;
    },
    draw(event) {
      if (grid.cols === 0) return;
      const repositoryHash = mix32(event.repositoryHash);
      const visibleCols = grid.lastCol - grid.firstCol + 1;
      const visibleRows = grid.lastRow - grid.firstRow + 1;
      const col = grid.firstCol + Math.floor(((repositoryHash & 0xffff) / 65536) * visibleCols);
      const row = grid.firstRow + Math.floor(((repositoryHash >>> 16) / 65536) * visibleRows);
      recentCols[recentHead] = col;
      recentRows[recentHead] = row;
      recentHead = (recentHead + 1) % RECENT;
      recentCount = Math.min(RECENT, recentCount + 1);
      if (event.isRelease) {
        // Keep the sunburst whole: pull the origin in from the edges of the visible wall.
        const inset = Math.min(10, Math.floor((visibleCols - 1) / 4), Math.floor((visibleRows - 1) / 4));
        const releaseCol = Math.max(grid.firstCol + inset, Math.min(grid.lastCol - inset, col));
        const releaseRow = Math.max(grid.firstRow + inset, Math.min(grid.lastRow - inset, row));
        release(releaseCol, releaseRow);
        // Platinum, so the name stands apart from the sunburst's gold.
        lettering(event, releaseCol, releaseRow, PLATINUM);
      } else if (event.isCi) ci(event, col, row, repositoryHash);
      else organic(event, col, row);
    },
    tick() {
      if (grid.cols === 0) return;
      // Half the ticks settle around the places recent events marked, so a quiet wall still shows where work was.
      const origin = recentCount > 0 && random() < 0.5 ? Math.floor(random() * recentCount) : -1;
      const spread = () => Math.round((random() + random() + random() - 1.5) * TICK_SPREAD);
      const col =
        origin < 0
          ? grid.firstCol + Math.floor(random() * (grid.lastCol - grid.firstCol + 1))
          : recentCols[origin] + spread();
      const row =
        origin < 0
          ? grid.firstRow + Math.floor(random() * (grid.lastRow - grid.firstRow + 1))
          : recentRows[origin] + spread();
      const roll = random();
      if (roll < 0.6) {
        // A loose disc rests lit for a moment.
        put(col, row, 0, BRASS, 1.5 + random() * 3.5, 0);
      } else if (roll < 0.85) {
        // A loose run: a few neighbours flip over and back one after another.
        const direction = DIRECTIONS[Math.floor(random() * DIRECTIONS.length)];
        const length = 2 + Math.floor(random() * 3);
        for (let k = 0; k < length; k++) {
          put(col + direction[0] * k, row + direction[1] * k, k * 0.07, STEEL, 0, 0, pulse(0, 0.25));
        }
      } else put(col, row, 0, STEEL, 0, 0, pulse(0, 0.3 + random() * 0.4));
    },
    sweep() {
      // A wipe that started while the last one still runs would find its discs mid-swing and leave holes.
      if (grid.cols === 0 || clock.now < sweepEndsAt + WIPE_COOLDOWN) return;
      // The wipe runs across the whole grid in one of the eight directions, so it enters and leaves off-screen and
      // reaches every edge of the view at any drift.
      const direction = DIRECTIONS[Math.floor(random() * DIRECTIONS.length)];
      const length = Math.hypot(direction[0], direction[1]);
      const along = (col: number, row: number) => (col * direction[0] + row * direction[1]) / length;
      const corners = [
        along(0, 0),
        along(grid.cols - 1, 0),
        along(0, grid.rows - 1),
        along(grid.cols - 1, grid.rows - 1),
      ];
      const entry = Math.min(...corners);
      // Only the band's timing is planned now. Each disc is erased in the frame the band reaches it, so the band wipes
      // every mark drawn before it arrives, and an event that lands behind it lights its discs again as usual.
      for (let row = 0; row < grid.rows; row++) {
        for (let col = 0; col < grid.cols; col++) {
          const delay = (along(col, row) - entry) / SWEEP_SPEED + random() * SWEEP_JITTER;
          wipeAt[row * grid.cols + col] = clock.now + delay * motion.pace;
        }
      }
      wipeLeft = grid.cols * grid.rows;
      const crossing = (Math.max(...corners) - entry) / SWEEP_SPEED + SWEEP_JITTER;
      sweepEndsAt = clock.now + crossing * motion.pace + (SWEEP_DWELL + SETTLE) * motion.swing;
    },
    advance() {
      if (wipeLeft === 0) return;
      const now = clock.now;
      const dwell = SWEEP_DWELL * motion.swing;
      for (let index = 0; index < wipeAt.length; index++) {
        const at = wipeAt[index];
        if (at > now) continue;
        board.erase(index, at, STEEL, dwell);
        wipeAt[index] = Infinity;
        wipeLeft--;
      }
    },
    rebase(shift) {
      lastShockwave -= shift;
      nameFreeAt -= shift;
      caption.until -= shift;
      sweepEndsAt -= shift;
      for (let index = 0; index < wipeAt.length; index++) wipeAt[index] -= shift;
    },
  };
}
