import { hashText } from "./hashText";
import type { IScene, IVisualEvent, Paint } from "./types";

const MAX_SPARKS = 5000;
/** The city always has this many buildings; repositories map onto them by hash. */
const SLOTS = 120;
const MAX_ROCKETS = 40;
const ROOF = "rgba(244, 114, 182, ";
/** Windows per second that light up on their own, in lamplight, so the city lives between events. */
const LAMPS_PER_SECOND = 6;
const LAMPLIGHT = "#c99a5b";

interface IWindow {
  column: number;
  row: number;
  color: string;
  life: number;
}

interface IBuilding {
  slot: number;
  x: number;
  width: number;
  height: number;
  glow: number;
  windows: IWindow[];
}

interface IRocket {
  x: number;
  y: number;
  vx: number;
  vy: number;
  fuse: number;
  color: string;
  isBig: boolean;
}

interface ISpark {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  max: number;
  color: string;
  size: number;
}

interface IStar {
  x: number;
  y: number;
  size: number;
  phase: number;
}

/**
 * A night skyline of a fixed city; each repository owns one building, chosen by hash, so the
 * skyline looks the same however few repositories have sent events. Highlights launch fireworks
 * from the repository's roof, releases launch big ones, and CI chatter lights its windows. Between
 * events, lamps come on and go out in windows across the city.
 */
export function createSkylineScene(random: typeof Math.random = Math.random): IScene {
  let width = 0;
  let height = 0;
  let time = 0;
  let lamps = 0;
  const makeBuilding = (slot: number): IBuilding => ({ slot, x: 0, width: 0, height: 0, glow: 0, windows: [] });
  const first = makeBuilding(0);
  const buildings: IBuilding[] = [first, ...Array.from({ length: SLOTS - 1 }, (_, index) => makeBuilding(index + 1))];
  const rockets: IRocket[] = [];
  const sparks: ISpark[] = [];
  const between = (from: number, to: number) => from + random() * (to - from);
  const stars: IStar[] = Array.from({ length: 140 }, () => ({
    x: random(),
    y: random() * 0.6,
    size: between(0.4, 1.3),
    phase: between(0, 6),
  }));

  function layout(): void {
    const slot = width / SLOTS;
    for (const building of buildings) {
      const hash = hashText(`building-${building.slot}`);
      building.x = building.slot * slot;
      building.width = slot * (0.75 + ((hash >>> 3) % 25) / 100);
      building.height = 26 + (((hash >>> 9) % 1000) / 1000) * Math.min(90, height * 0.38);
    }
  }

  const buildingFor = (repository: string): IBuilding => buildings[hashText(repository) % SLOTS] ?? first;

  function light(building: IBuilding, color: string, life: number): void {
    building.windows.push({
      column: Math.floor(random() * 3),
      row: Math.floor(random() * Math.max(1, building.height / 7)),
      color,
      life,
    });
    if (building.windows.length > 24) building.windows.shift();
  }

  function explode(rocket: IRocket): void {
    const count = rocket.isBig ? 140 : 70;
    for (let index = 0; index < count; index++) {
      const angle = between(0, Math.PI * 2);
      const speed = between(30, rocket.isBig ? 150 : 110);
      sparks.push({
        x: rocket.x,
        y: rocket.y,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        life: between(1.4, 2.6),
        max: 2.6,
        color: random() < 0.2 ? "#ffffff" : rocket.color,
        size: between(1, 2),
      });
    }
  }

  return {
    resize(nextWidth, nextHeight) {
      width = nextWidth;
      height = nextHeight;
      layout();
    },
    add(event: IVisualEvent) {
      const building = buildingFor(event.repository);
      if (event.isMinor) return light(building, event.color, between(1.5, 4));
      building.glow = 1;
      const rocket: IRocket = {
        x: building.x + building.width / 2,
        y: height - building.height,
        vx: between(-15, 15),
        vy: between(-230, -170),
        fuse: between(0.55, 0.95),
        color: event.color,
        isBig: event.isRelease,
      };
      if (rockets.length >= MAX_ROCKETS) explode(rocket);
      else rockets.push(rocket);
    },
    step(seconds) {
      time += seconds;
      // A long pause (a hidden tab) owes at most a few lamps.
      lamps = Math.min(lamps + seconds * LAMPS_PER_SECOND, 3);
      for (; lamps >= 1; lamps -= 1) light(buildings[Math.floor(random() * SLOTS)] ?? first, LAMPLIGHT, between(4, 10));
      for (let index = rockets.length - 1; index >= 0; index--) {
        const rocket = rockets[index];
        if (!rocket) continue;
        rocket.fuse -= seconds;
        rocket.vy += 120 * seconds;
        rocket.x += rocket.vx * seconds;
        rocket.y += rocket.vy * seconds;
        sparks.push({
          x: rocket.x,
          y: rocket.y,
          vx: between(-8, 8),
          vy: between(10, 30),
          life: 0.4,
          max: 0.4,
          color: rocket.color,
          size: 1,
        });
        if (rocket.fuse <= 0) {
          explode(rocket);
          rockets.splice(index, 1);
        }
      }
      if (sparks.length > MAX_SPARKS) sparks.splice(0, sparks.length - MAX_SPARKS);
      let alive = 0;
      for (const spark of sparks) {
        spark.life -= seconds;
        if (spark.life <= 0) continue;
        spark.vx *= Math.exp(-1.2 * seconds);
        spark.vy = spark.vy * Math.exp(-1.2 * seconds) + 60 * seconds;
        spark.x += spark.vx * seconds;
        spark.y += spark.vy * seconds;
        sparks[alive++] = spark;
      }
      sparks.length = alive;
      for (const building of buildings) {
        building.glow *= Math.exp(-seconds * 1.5);
        for (const window of building.windows) window.life -= seconds;
        building.windows = building.windows.filter((window) => window.life > 0);
      }
    },
    draw(paint: Paint) {
      const sky = paint.createLinearGradient(0, 0, 0, height);
      sky.addColorStop(0, "#05060f");
      sky.addColorStop(0.65, "#140a2e");
      sky.addColorStop(1, "#3b0f45");
      paint.fillStyle = sky;
      paint.fillRect(0, 0, width, height);
      paint.fillStyle = "#cbd5ff";
      for (const star of stars) {
        paint.globalAlpha = 0.35 + Math.sin(time * 2 + star.phase) * 0.25;
        paint.fillRect(star.x * width, star.y * height, star.size, star.size);
      }
      paint.globalAlpha = 1;
      paint.globalCompositeOperation = "lighter";
      for (const rocket of rockets) {
        paint.fillStyle = rocket.color;
        paint.shadowColor = rocket.color;
        paint.shadowBlur = 12;
        paint.beginPath();
        paint.arc(rocket.x, rocket.y, 1.8, 0, Math.PI * 2);
        paint.fill();
      }
      paint.shadowBlur = 8;
      for (const spark of sparks) {
        paint.globalAlpha = Math.min(1, (spark.life / spark.max) * 1.4);
        paint.fillStyle = spark.color;
        paint.shadowColor = spark.color;
        paint.fillRect(spark.x, spark.y, spark.size, spark.size);
      }
      paint.shadowBlur = 0;
      paint.globalAlpha = 1;
      paint.globalCompositeOperation = "source-over";
      const horizon = paint.createLinearGradient(0, height - 120, 0, height);
      horizon.addColorStop(0, "rgba(244, 114, 182, 0)");
      horizon.addColorStop(1, "rgba(244, 114, 182, 0.25)");
      paint.fillStyle = horizon;
      paint.fillRect(0, height - 120, width, 120);
      for (const building of buildings) {
        const top = height - building.height;
        paint.fillStyle = "#07071a";
        paint.fillRect(building.x, top, building.width, building.height);
        paint.fillStyle = `${ROOF}${0.35 + building.glow * 0.65})`;
        paint.fillRect(building.x, top, building.width, 1);
        for (const window of building.windows) {
          paint.globalAlpha = Math.min(1, window.life);
          paint.fillStyle = window.color;
          paint.fillRect(
            building.x + 0.5 + window.column * (building.width / 3),
            top + 4 + window.row * 7,
            Math.max(1, building.width / 3 - 1),
            2.5,
          );
        }
        paint.globalAlpha = 1;
      }
    },
  };
}
