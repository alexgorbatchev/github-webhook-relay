import { SETTLE } from "./constants";
import type { ISceneClock } from "../../visuals/types";
import type { IFlipdotGrid, IFlipdotTrain } from "./types";

export interface IFlipdotBoard {
  /** Reallocates every disc for a new grid, resting dark, and drops waiting commands. */
  resize(cols: number, rows: number): void;
  /**
   * Writes one flip command for disc `index`, starting at scene time `start`. A command either sets the disc (flip it
   * to `colour`, flip it back after `hold` seconds) or, with a `train`, pulses it. A higher `priority` wins over a
   * pending command; routine work on a disc that is mid-swing is dropped, the rest waits until the disc settles.
   */
  flip(index: number, start: number, colour: number, hold: number, priority: number, train: IFlipdotTrain | null): void;
  /**
   * Erases disc `index` as a wipe's band reaches it at scene time `start`, now or a moment ago: whatever the disc
   * shows, it flips over into `colour` and back to its dark face `dwell` seconds after `start`, a lit disc by way of a
   * full turn. Its command that has not started yet and its waiting commands are dropped, since their events came
   * before the band. A disc that is mid-swing finishes its swing and turns dark with the band.
   */
  erase(index: number, start: number, colour: number, dwell: number): void;
  /** Reissues waiting commands whose discs have settled. */
  retry(): void;
  /** Share of the visible discs showing their lit face now. */
  litFraction(grid: IFlipdotGrid): number;
  /** Moves every time stored on the board `shift` seconds back, as the clock is. */
  rebase(shift: number): void;
  /** Four floats per disc, the pose pass's input: start, flip-back time, packed flip deltas and two palette slots. */
  commands(): Float32Array<ArrayBuffer>;
  /** Whether any command changed since the last call. */
  takeChanged(): boolean;
}

interface IRetry {
  index: number;
  /** When the command was first issued, so a wipe that has erased its disc since can drop it. */
  issuedAt: number;
  readyAt: number;
  start: number;
  colour: number;
  hold: number;
  priority: number;
  train: IFlipdotTrain | null;
}

/** One disc's flip command, as the board stores it and the pose pass decodes it. */
interface ICommand {
  start: number;
  /** Flip-back time, when `hasOff` is set. */
  off: number;
  /** When the flips that start at `start` have settled. */
  end: number;
  /** 1 when the disc shows its lit face before `start`. */
  lit: number;
  /** Half turns per pulse: 1 shows the other face, 2 twirls the disc a full turn. */
  delta: number;
  isTrain: number;
  hasOff: number;
  pulses: number;
  periodIndex: number;
  dwellIndex: number;
  /** Palette slots of the lit face before and after the flip. */
  before: number;
  after: number;
  priority: number;
}

/** Waiting commands kept at most; more are dropped. */
const RETRY_LIMIT = 1500;
/** Seconds a waiting command may be late before it is dropped. */
const RETRY_PATIENCE = 3;
/** Priority from which a command waits for a busy disc instead of being dropped. */
const WAITING_PRIORITY = 2;
/** The resting time of a disc nobody has flipped. */
const NEVER = -100;
/** Stored times never fall below this, so a rebase cannot run them out of float range. */
const OLDEST = -1e4;

/**
 * The CPU side of the wall. The CPU never animates a disc: it keeps one compact flip command per disc (start time,
 * flip-back time, packed flip deltas and two palette slots) and the pose pass turns the commands into every disc's
 * angle and face colour. Waves, rings and bands are just commands whose start times grow with distance from their
 * origin. A wipe is the exception: it erases each disc in the frame its band reaches it, so it overwrites every mark
 * drawn before the band passes and none drawn after.
 */
export function createFlipdotBoard(clock: ISceneClock, swing: number): IFlipdotBoard {
  const settle = SETTLE * swing;
  let cols = 0;
  let count = 0;
  let onAt = new Float32Array(0);
  let offAt = new Float32Array(0);
  let endAt = new Float32Array(0);
  let erasedAt = new Float64Array(0);
  let litBefore = new Uint8Array(0);
  let onDelta = new Int8Array(0);
  let trainFlag = new Uint8Array(0);
  let offFlag = new Uint8Array(0);
  let pulses = new Uint8Array(0);
  let colourBefore = new Uint8Array(0);
  let colourAfter = new Uint8Array(0);
  let commandPriority = new Int8Array(0);
  let litPriority = new Int8Array(0);
  let data = new Float32Array(0);
  let retries: IRetry[] = [];
  let isChanged = false;

  function isLit(index: number, now: number): number {
    if (onAt[index] > now) return litBefore[index];
    if (offFlag[index] === 1 && offAt[index] <= now) return 0;
    return (litBefore[index] + pulses[index] * (onDelta[index] - trainFlag[index])) & 1;
  }

  /** The palette slot of the lit face disc `index` shows now. */
  function shownColour(index: number, now: number): number {
    return onAt[index] > now ? colourBefore[index] : colourAfter[index];
  }

  /** When disc `index` has settled if it is mid-swing at `now`; 0 when it is at rest or its command is yet to start. */
  function settledAt(index: number, now: number): number {
    const isTrainBusy = onAt[index] <= now && now < endAt[index];
    const isOffBusy = offFlag[index] === 1 && offAt[index] <= now && now < offAt[index] + settle;
    return Math.max(isTrainBusy ? endAt[index] : 0, isOffBusy ? offAt[index] + settle : 0);
  }

  function write(index: number, command: ICommand): void {
    onAt[index] = command.start;
    offAt[index] = command.off;
    endAt[index] = command.end;
    litBefore[index] = command.lit;
    onDelta[index] = command.delta;
    trainFlag[index] = command.isTrain;
    offFlag[index] = command.hasOff;
    pulses[index] = command.pulses;
    colourBefore[index] = command.before;
    colourAfter[index] = command.after;
    commandPriority[index] = command.priority;
    const offset = index * 4;
    data[offset] = command.start;
    data[offset + 1] = command.off;
    data[offset + 2] =
      command.lit +
      2 * (command.delta + 2) +
      10 * command.isTrain +
      20 * command.hasOff +
      40 * (command.pulses - 1) +
      160 * command.periodIndex +
      10240 * command.dwellIndex;
    data[offset + 3] = command.before + 16 * command.after;
    isChanged = true;
  }

  function flip(
    index: number,
    start: number,
    colour: number,
    hold: number,
    priority: number,
    train: IFlipdotTrain | null,
  ): void {
    const now = clock.now;
    const isPending = onAt[index] > now;
    if (isPending && commandPriority[index] > priority) return;
    const readyAt = settledAt(index, now);
    if (readyAt > now) {
      // The disc is mid-swing; rewriting it now would snap it. Routine work is dropped, the rest waits in a bounded
      // retry list until the disc has settled.
      if (priority >= WAITING_PRIORITY && retries.length < RETRY_LIMIT) {
        retries.push({ index, issuedAt: now, readyAt, start, colour, hold, priority, train });
      }
      return;
    }
    const lit = isLit(index, now);
    const shown = shownColour(index, now);
    const oldOff = offFlag[index] === 1 && offAt[index] > now ? offAt[index] : 0;
    let delta: number;
    let isTrain = 0;
    let pulseCount = 1;
    let periodIndex = 0;
    let dwellIndex = 0;
    let hasOff = 0;
    let off = NEVER;
    let before = shown;
    let after = colour;
    let end: number;
    if (train) {
      pulseCount = train.pulses;
      periodIndex = Math.min(63, Math.round(train.period / 0.05));
      const period = periodIndex * 0.05;
      if (lit) {
        // A lit disc twirls a full turn per pulse and keeps its colour and its flip-back time.
        delta = 2;
        after = shown;
        end = start + (pulseCount - 1) * period + settle;
        hasOff = 1;
        off = Math.max(oldOff || end + 1, end + 0.25);
      } else {
        delta = 1;
        isTrain = 1;
        dwellIndex = Math.min(63, Math.round(train.dwell / 0.05));
        before = colour;
        end = start + (pulseCount - 1) * period + dwellIndex * 0.05 + settle;
      }
    } else if (lit && litPriority[index] > priority && oldOff > start) {
      // A lesser mark over a more important lit one only twirls it.
      delta = 2;
      after = shown;
      end = start + settle;
      hasOff = 1;
      off = Math.max(oldOff, end + 0.2);
    } else {
      delta = lit ? 2 : 1;
      if (!lit) before = colour;
      end = start + settle;
      hasOff = 1;
      off = start + Math.max(hold, settle + 0.1);
      litPriority[index] = priority;
    }
    write(index, {
      start,
      off,
      end,
      lit,
      delta,
      isTrain,
      hasOff,
      pulses: pulseCount,
      periodIndex,
      dwellIndex,
      before,
      after,
      priority,
    });
  }

  return {
    resize(nextCols, nextRows) {
      cols = nextCols;
      count = nextCols * nextRows;
      retries = [];
      onAt = new Float32Array(count).fill(NEVER);
      offAt = new Float32Array(count).fill(NEVER);
      endAt = new Float32Array(count).fill(NEVER);
      erasedAt = new Float64Array(count).fill(NEVER);
      litBefore = new Uint8Array(count);
      onDelta = new Int8Array(count);
      trainFlag = new Uint8Array(count);
      offFlag = new Uint8Array(count);
      pulses = new Uint8Array(count).fill(1);
      colourBefore = new Uint8Array(count);
      colourAfter = new Uint8Array(count);
      commandPriority = new Int8Array(count);
      litPriority = new Int8Array(count);
      data = new Float32Array(count * 4);
      for (let index = 0; index < count; index++) {
        data[index * 4] = NEVER;
        data[index * 4 + 1] = NEVER;
        // A delta of 0: the disc stays as it is.
        data[index * 4 + 2] = 4;
      }
      isChanged = true;
    },
    flip,
    erase(index, start, colour, dwell) {
      const now = clock.now;
      erasedAt[index] = now;
      if (settledAt(index, now) > now) {
        // Rewriting a disc mid-swing would snap it. Bringing its flip-back forward leaves the swing as it is, and the
        // disc turns dark with the band; one already turning dark, or pulsing from its dark face, ends dark anyway.
        if (offFlag[index] === 1 && offAt[index] > now) {
          offAt[index] = Math.min(offAt[index], Math.max(now, start + dwell));
          data[index * 4 + 1] = offAt[index];
          isChanged = true;
        }
        return;
      }
      const lit = isLit(index, now);
      // A command still to come belongs to an event from before the band; the erase replaces it.
      write(index, {
        start,
        off: start + dwell,
        end: start + settle,
        lit,
        delta: lit ? 2 : 1,
        isTrain: 0,
        hasOff: 1,
        pulses: 1,
        periodIndex: 0,
        dwellIndex: 0,
        before: lit ? shownColour(index, now) : colour,
        after: colour,
        priority: 0,
      });
    },
    retry() {
      if (retries.length === 0) return;
      const now = clock.now;
      const waiting = retries;
      retries = [];
      for (const job of waiting) {
        // A wipe erased the disc after this command's event; its mark is wiped with the rest.
        if (erasedAt[job.index] > job.issuedAt) continue;
        if (job.readyAt > now) {
          if (retries.length < RETRY_LIMIT) retries.push(job);
        } else if (job.start + RETRY_PATIENCE > now) {
          flip(job.index, Math.max(job.start, now), job.colour, job.hold, job.priority, job.train);
        }
      }
    },
    litFraction(grid) {
      const now = clock.now;
      let lit = 0;
      let total = 0;
      for (let row = grid.firstRow; row <= grid.lastRow; row++) {
        for (let col = grid.firstCol; col <= grid.lastCol; col++) {
          lit += isLit(row * cols + col, now);
          total++;
        }
      }
      return lit / Math.max(1, total);
    },
    rebase(shift) {
      for (const job of retries) {
        job.issuedAt -= shift;
        job.start -= shift;
        job.readyAt -= shift;
      }
      for (let index = 0; index < count; index++) {
        onAt[index] = Math.max(OLDEST, onAt[index] - shift);
        offAt[index] = Math.max(OLDEST, offAt[index] - shift);
        endAt[index] = Math.max(OLDEST, endAt[index] - shift);
        erasedAt[index] = Math.max(OLDEST, erasedAt[index] - shift);
        data[index * 4] = onAt[index];
        data[index * 4 + 1] = offAt[index];
      }
      isChanged = true;
    },
    commands: () => data,
    takeChanged() {
      const wasChanged = isChanged;
      isChanged = false;
      return wasChanged;
    },
  };
}
