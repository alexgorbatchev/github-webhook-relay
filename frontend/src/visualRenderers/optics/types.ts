/** A wavelength range in nanometres: shortest, longest. */
export type Band = readonly [number, number];

/** A disc of a lens's CSG, in local units. */
export interface IDisc {
  centerX: number;
  centerY: number;
  radius: number;
}

/** A half-plane of a CSG shape, in local units: points p with dot(normal, p) <= offset are inside. */
export interface IPlane {
  normalX: number;
  normalY: number;
  offset: number;
}

/** Cauchy coefficients: n(lambda) = base + dispersion / lambda^2, with lambda in micrometres. */
export interface IGlass {
  base: number;
  dispersion: number;
}

/** Seconds a temporary prism takes to fade in, holds and takes to fade out. */
export interface ILife {
  fadeIn: number;
  hold: number;
  fadeOut: number;
}

/** A release beam's emitter in table units: other optics step out of the corridor between it and its prism. */
export interface ICorridor {
  emitterX: number;
  emitterY: number;
}

/** The event classes the bench draws, from the faintest routine CI tick to a release. */
export type KindName =
  | "tick"
  | "ci"
  | "suite"
  | "cancel"
  | "fail"
  | "push"
  | "pr"
  | "review"
  | "talk"
  | "branch"
  | "fork"
  | "star"
  | "merge"
  | "release";

/** How a beam's brightness rises and falls: a soft pulse, a double strobe (failures) or a long swell (releases). */
export type Envelope = "pulse" | "strobe" | "release";

/** The temporary prism an event materialises on the table. */
export type Spawn = "star" | "merge" | "release";

/** How one class of event lights the table. */
export interface IKind {
  /** Emitted wavelength range. */
  band: Band;
  /** A second band, for two-tone beams; null for one band. */
  secondBand: Band | null;
  /** Share of the rays the second band takes. */
  mix: number;
  /** Beam half-width in width units. */
  halfWidth: number;
  power: number;
  /** Angular spread of the beam in radians. */
  divergence: number;
  envelope: Envelope;
  /** Pulse rise time in seconds. */
  attack: number;
  /** Pulse decay time constant in seconds. */
  decay: number;
  /** Pool priority: a source survives stealing by lower priorities. */
  priority: number;
  spawn: Spawn | null;
}

/** An ambient white lamp that slides along the rail and tracks one of the permanent prisms. */
export interface ILamp {
  /** Index of the permanent optic it tracks. */
  target: number;
  /** Starting position on the rail, 0 to 1. */
  start: number;
  /** Seconds per lap of the rail; negative laps the other way. */
  period: number;
  /** How far its aim wanders across the optic, as a share of the optic's radius. */
  wobble: number;
  /** Periods of the wander in x and y, in seconds. */
  wanderX: number;
  wanderY: number;
  /** Half-width in width units. */
  halfWidth: number;
  /** Linear brightness at the beam's centre. */
  peak: number;
  /** Share of the ambient rays. */
  share: number;
}

/** A piece of glass in local units, where 1 is half the short side of the table. */
export interface IGlassGeometry {
  discs: readonly IDisc[];
  planes: readonly IPlane[];
  /** Corners of a polygon; 0 for lenses and balls. */
  cornerCount: number;
  /** Radius of the bounding circle. */
  radius: number;
  /** The rim as x, y pairs: the corners of a polygon, or a radial sampling of a lens's boundary. */
  outline: Float32Array;
}

/** A piece of glass on the table, in light pixels. */
export interface IShape {
  geometry: IGlassGeometry;
  glass: IGlass;
  x: number;
  y: number;
  angle: number;
  /** 0 to 1: how much of it is there; temporary prisms fade in and out. */
  presence: number;
}

/** One of the bench's permanent optics: it drifts about its anchor and spins slowly. */
export interface IPermanentShape extends IShape {
  /** Its index in the permanent set, so lamps and lasers keep their optic across layouts. */
  order: number;
  /** Anchor in table units from the centre. */
  anchorX: number;
  anchorY: number;
  /** Phase and angular frequency of its drift in x and y. */
  phaseX: number;
  phaseY: number;
  frequencyX: number;
  frequencyY: number;
  drift: number;
  /** Radians per second. */
  spin: number;
  /** Extra spin from merges and releases, decaying. */
  spinKick: number;
  /** Eased displacement that makes room for temporary prisms, in table units. */
  displaceX: number;
  displaceY: number;
}

/** A prism a star, merge or release materialises; it fades in, holds and fades away. */
export interface ITemporaryShape extends IShape {
  isRelease: boolean;
  /** Position in table units from the centre. */
  tableX: number;
  tableY: number;
  spin: number;
  life: ILife;
  age: number;
  /** 0 to 1: how firmly permanent optics are pushed out of its way. */
  clearing: number;
  corridor: ICorridor | null;
}

/** A light source on the table: an event's laser, a lamp or the ambient sheet. */
export interface ISourceRow {
  x: number;
  y: number;
  directionX: number;
  directionY: number;
  halfWidth: number;
  divergence: number;
  band: Band;
  secondBand: Band | null;
  mix: number;
  /** 1 spreads rays evenly across the beam, 0 gives the beam a soft logistic profile. */
  uniform: number;
  power: number;
  /** Luminance normalisation, so narrow coloured bands stay visible next to white light. */
  norm: number;
  /** Share of the ray budget before normalisation. */
  weight: number;
}

/** One event's laser on the bench. */
export interface IEventSource {
  isActive: boolean;
  kind: IKind;
  kindName: KindName;
  hash: number;
  /** Position on the rail around the table, 0 to 1. */
  rail: number;
  /** Offset across the target optic's aperture, -1 to 1. */
  offset: number;
  /** Index of the permanent optic it aims at; -1 aims at the table's centre. */
  optic: number;
  age: number;
  level: number;
  duration: number;
  /** The temporary prism it lights, when it spawned one. */
  aim: ITemporaryShape | null;
  /** A release's beam sweeps slowly across its prism. */
  isSweeping: boolean;
  norm: number;
}
