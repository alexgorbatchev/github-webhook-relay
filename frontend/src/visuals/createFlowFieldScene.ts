import { hashText } from "./hashText";
import type { IScene, IVisualEvent, Paint } from "./types";

const BACKGROUND = "#05060f";
const AMBIENT = "#6d7fd6";
const MAX_PARTICLES = 5000;

interface IParticle {
  x: number;
  y: number;
  life: number;
  color: string;
  width: number;
  alpha: number;
  isAmbient: boolean;
  /** Where the particle was last frame; it is drawn as a streak from here. */
  fromX: number;
  fromY: number;
}

interface IEmitter {
  y: number;
  color: string;
  remaining: number;
  perSecond: number;
  carry: number;
  isMinor: boolean;
}

/**
 * Silky currents drifting right. Each event releases a stream of coloured particles from its
 * repository's place on the left edge, so busy repositories draw visible rivers.
 */
export function createFlowFieldScene(random: typeof Math.random = Math.random): IScene {
  let width = 0;
  let height = 0;
  let time = 0;
  let isFresh = true;
  const particles: IParticle[] = [];
  const emitters: IEmitter[] = [];
  const between = (from: number, to: number) => from + random() * (to - from);
  const field = (x: number, y: number) =>
    (Math.sin(x * 0.006 + time * 0.15) * 0.9 +
      Math.cos(y * 0.011 - time * 0.12) * 0.7 +
      Math.sin((x + y) * 0.004 + time * 0.07) * 0.5) *
    0.55;
  const ambient = (): IParticle => {
    const x = between(-20, width);
    const y = between(0, height);
    return { x, y, fromX: x, fromY: y, life: between(3, 7), color: AMBIENT, width: 0.6, alpha: 0.3, isAmbient: true };
  };

  return {
    resize(nextWidth, nextHeight) {
      width = nextWidth;
      height = nextHeight;
      isFresh = true;
      const target = Math.round(width * 1.3);
      while (particles.filter((particle) => particle.isAmbient).length < target) particles.push(ambient());
    },
    add(event: IVisualEvent) {
      emitters.push({
        y: 20 + ((hashText(event.repository) % 1000) / 1000) * Math.max(0, height - 40),
        color: event.color,
        remaining: event.isMinor ? 3 : event.isRelease ? 110 : 60,
        perSecond: event.isMinor ? 30 : 110,
        carry: 0,
        isMinor: event.isMinor,
      });
    },
    step(seconds) {
      time += seconds;
      for (let index = emitters.length - 1; index >= 0; index--) {
        const emitter = emitters[index];
        if (!emitter) continue;
        emitter.carry += emitter.perSecond * seconds;
        while (emitter.carry >= 1 && emitter.remaining > 0) {
          emitter.carry -= 1;
          emitter.remaining -= 1;
          const x = between(-6, 2);
          const y = emitter.y + between(-3, 3);
          particles.push({
            x,
            y,
            fromX: x,
            fromY: y,
            life: between(5, 9),
            color: emitter.color,
            width: emitter.isMinor ? 0.8 : between(1, 2),
            alpha: emitter.isMinor ? 0.45 : 0.85,
            isAmbient: false,
          });
        }
        if (emitter.remaining <= 0) emitters.splice(index, 1);
      }
      if (particles.length > MAX_PARTICLES) {
        const excess = particles.length - MAX_PARTICLES;
        let removed = 0;
        for (let index = 0; index < particles.length && removed < excess; index++)
          if (!particles[index]?.isAmbient) {
            particles.splice(index--, 1);
            removed += 1;
          }
      }
      let alive = 0;
      for (const particle of particles) {
        particle.life -= seconds;
        if (particle.life <= 0 || particle.x > width + 10) {
          if (!particle.isAmbient) continue;
          Object.assign(particle, ambient());
        }
        const angle = field(particle.x, particle.y);
        const speed = particle.isAmbient ? 70 : 110;
        particle.fromX = particle.x;
        particle.fromY = particle.y;
        particle.x += Math.cos(angle) * speed * seconds + 28 * seconds;
        particle.y += Math.sin(angle) * speed * seconds;
        // A particle that drifts out through the top or bottom is gone. Wrapping it round to the other edge trapped
        // some where the field points outwards at both edges, and their streaks piled up into lines along the border.
        if (particle.y < 0 || particle.y > height) {
          if (!particle.isAmbient) continue;
          Object.assign(particle, ambient());
        }
        particles[alive++] = particle;
      }
      particles.length = alive;
    },
    draw(paint: Paint) {
      paint.globalCompositeOperation = "source-over";
      // Streaks build up over a slowly fading background; a fresh canvas starts dark.
      paint.fillStyle = isFresh ? BACKGROUND : "rgba(5, 6, 15, 0.06)";
      isFresh = false;
      paint.fillRect(0, 0, width, height);
      paint.globalCompositeOperation = "lighter";
      for (const particle of particles) {
        paint.strokeStyle = particle.color;
        paint.globalAlpha = particle.alpha * Math.min(1, particle.life);
        paint.lineWidth = particle.width;
        paint.beginPath();
        paint.moveTo(particle.fromX, particle.fromY);
        paint.lineTo(particle.x, particle.y);
        paint.stroke();
      }
      paint.globalAlpha = 1;
      paint.globalCompositeOperation = "source-over";
    },
  };
}
