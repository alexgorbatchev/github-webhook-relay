import { hashText } from "./hashText";
import type { IScene, IVisualEvent, Paint } from "./types";

const LINES = 34;
const SAMPLES = 150;
/** Seconds between samples; lines scroll left one sample at a time. */
const SHIFT = 0.045;
const BACKGROUND = "#05060f";
const INK = "rgba(235, 238, 255, 0.85)";
/** Peaks saturate towards this height, so a flood of events reads as a tall ridge, not a spike. */
const CEILING = 46;
/** Uncoloured swells per second that roll along random lines, so the stack moves like the cover between events. */
const SWELLS_PER_SECOND = 1.5;

interface IBump {
  amplitude: number;
  /** Null for an ambient swell, which raises its line without colouring it. */
  color: string | null;
  width: number;
  age: number;
}

interface IRidge {
  repository: string | null;
  lastActive: number;
  height: Float32Array;
  heat: Float32Array;
  tint: (string | null)[];
  bumps: IBump[];
}

/**
 * Stacked lines in the style of the Unknown Pleasures cover. Each line belongs to one of the 34
 * most recently active repositories; its events raise coloured peaks that scroll left. Lines stay
 * unlabelled until a repository's first event claims one, and faint uncoloured swells keep the stack
 * moving while no events arrive.
 */
export function createRidgelineScene(random: typeof Math.random = Math.random): IScene {
  let width = 0;
  let height = 0;
  let time = 0;
  let pending = 0;
  let activity = 0;
  let swells = 0;
  const ridges: IRidge[] = Array.from({ length: LINES }, () => ({
    repository: null,
    lastActive: -1,
    height: Float32Array.from({ length: SAMPLES }, () => random() * 2.2),
    heat: new Float32Array(SAMPLES),
    tint: Array.from<string | null>({ length: SAMPLES }).fill(null),
    bumps: [],
  }));

  function ridgeFor(repository: string): IRidge {
    activity += 1;
    // A newcomer takes a free line near its hashed position, so a few active repositories spread down
    // the stack; once every line is taken it replaces the least recently active one.
    const start = hashText(repository) % LINES;
    const probe = ridges.map((_, offset) => ridges[(start + offset) % LINES]);
    const ridge =
      ridges.find((candidate) => candidate.repository === repository) ??
      probe.find((candidate) => candidate?.repository === null) ??
      ridges.reduce((oldest, candidate) => (candidate.lastActive < oldest.lastActive ? candidate : oldest));
    ridge.repository = repository;
    ridge.lastActive = activity;
    return ridge;
  }

  function shift(index: number, ridge: IRidge): void {
    ridge.height.copyWithin(0, 1);
    ridge.heat.copyWithin(0, 1);
    ridge.tint.shift();
    const noise = Math.abs(Math.sin(time * 0.7 + index) * Math.sin(time * 1.9 + index * 3.1)) * 1.6 + random() * 1.2;
    let value = 0;
    let heat = 0;
    let tint: string | null = null;
    for (const bump of ridge.bumps) {
      const shape = Math.exp(-((bump.age - bump.width * 1.6) ** 2) / (2 * bump.width ** 2));
      value += bump.amplitude * shape * (0.75 + random() * 0.4);
      if (bump.color !== null && shape > heat) {
        heat = shape;
        tint = bump.color;
      }
      bump.age += 1;
    }
    ridge.bumps = ridge.bumps.filter((bump) => bump.age < bump.width * 4);
    ridge.height[SAMPLES - 1] = noise + CEILING * (1 - Math.exp(-value / CEILING));
    ridge.heat[SAMPLES - 1] = heat;
    ridge.tint.push(tint);
  }

  return {
    resize(nextWidth, nextHeight) {
      width = nextWidth;
      height = nextHeight;
    },
    add(event: IVisualEvent) {
      const amplitude = event.isMinor ? 4 + random() * 5 : event.isRelease ? 32 + random() * 14 : 18 + random() * 22;
      ridgeFor(event.repository).bumps.push({
        amplitude,
        color: event.color,
        width: event.isMinor ? 1.5 + random() * 1.5 : 3 + random() * 3,
        age: 0,
      });
    },
    step(seconds) {
      time += seconds;
      // A long pause (a hidden tab) owes at most a few swells.
      swells = Math.min(swells + seconds * SWELLS_PER_SECOND, 3);
      for (; swells >= 1; swells -= 1)
        ridges[Math.floor(random() * LINES)]?.bumps.push({
          amplitude: 5 + random() * 11,
          color: null,
          width: 2 + random() * 3,
          age: 0,
        });
      pending += seconds;
      // After a long pause (a hidden tab) a full scroll is enough; older samples are off screen.
      let steps = Math.min(Math.floor(pending / SHIFT), SAMPLES);
      pending = steps === SAMPLES ? 0 : pending - steps * SHIFT;
      while (steps-- > 0) ridges.forEach((ridge, index) => shift(index, ridge));
    },
    draw(paint: Paint) {
      paint.fillStyle = BACKGROUND;
      paint.fillRect(0, 0, width, height);
      // Balanced margins: the first line sits about as far below the top as the last above the bottom.
      const top = 10;
      const gap = (height - 16 - top) / LINES;
      const left = width * 0.14;
      const span = width * 0.74;
      const step = span / (SAMPLES - 1);
      const lift = (ridge: IRidge, sample: number, base: number) => {
        const centre = 1 - Math.min(1, Math.abs(sample / (SAMPLES - 1) - 0.5) * 2.2) ** 2;
        // Peaks stop short of the top edge.
        return Math.min((ridge.height[sample] ?? 0) * (0.35 + 0.65 * centre), base - 4);
      };
      paint.font = "9px ui-monospace, SFMono-Regular, Menlo, monospace";
      paint.textBaseline = "middle";
      paint.textAlign = "right";
      ridges.forEach((ridge, index) => {
        const base = top + (index + 1) * gap;
        paint.beginPath();
        paint.moveTo(left, base);
        for (let sample = 0; sample < SAMPLES; sample++)
          paint.lineTo(left + sample * step, base - lift(ridge, sample, base));
        paint.lineTo(left + span, base + 2);
        paint.lineTo(left, base + 2);
        paint.closePath();
        paint.fillStyle = BACKGROUND;
        paint.fill();
        paint.strokeStyle = INK;
        paint.lineWidth = 1.1;
        paint.beginPath();
        for (let sample = 0; sample < SAMPLES; sample++) {
          if (sample === 0) paint.moveTo(left, base - lift(ridge, 0, base));
          else paint.lineTo(left + sample * step, base - lift(ridge, sample, base));
        }
        paint.stroke();
        if (ridge.repository && left > 70) {
          const name = ridge.repository.split("/").pop() ?? ridge.repository;
          const characters = Math.floor((left - 18) / 5.6);
          paint.globalAlpha = 0.75;
          paint.fillStyle = INK;
          paint.fillText(name.length > characters ? `${name.slice(0, characters - 1)}…` : name, left - 10, base - 1);
          paint.globalAlpha = 1;
        }
        paint.save();
        paint.lineWidth = 1.8;
        paint.shadowBlur = 10;
        for (let sample = 1; sample < SAMPLES; sample++) {
          const tint = ridge.tint[sample];
          const heat = ridge.heat[sample] ?? 0;
          if (!tint || heat < 0.2) continue;
          paint.strokeStyle = tint;
          paint.shadowColor = tint;
          paint.globalAlpha = Math.min(1, heat * 1.3);
          paint.beginPath();
          paint.moveTo(left + (sample - 1) * step, base - lift(ridge, sample - 1, base));
          paint.lineTo(left + sample * step, base - lift(ridge, sample, base));
          paint.stroke();
        }
        paint.restore();
      });
    },
  };
}
