import { SPECTRUM_HIGH, SPECTRUM_LOW, SPECTRUM_SAMPLES } from "./constants";
import type { IKind } from "./types";

export interface ISpectrum {
  /** `SPECTRUM_SAMPLES` RGBA texels: each wavelength's white-balanced colour in linear sRGB. */
  texels: Float32Array;
  /** A kind's luminance normalisation, so narrow coloured bands stay visible next to white light. */
  norm(kind: IKind): number;
}

const lobe = (x: number, mu: number, below: number, above: number) => {
  const t = (x - mu) / (x < mu ? below : above);
  return Math.exp(-0.5 * t * t);
};

/** CIE 1931 colour matching (Wyman, Sloan and Shirley 2013 multi-lobe fit) to linear sRGB, written into `out`. */
function wavelengthRgb(lambda: number, out: Float64Array): void {
  const x =
    1.056 * lobe(lambda, 599.8, 37.9, 31.0) +
    0.362 * lobe(lambda, 442.0, 16.0, 26.7) -
    0.065 * lobe(lambda, 501.1, 20.4, 26.2);
  const y = 0.821 * lobe(lambda, 568.8, 46.9, 40.5) + 0.286 * lobe(lambda, 530.9, 16.3, 31.1);
  const z = 1.217 * lobe(lambda, 437.0, 11.8, 36.0) + 0.681 * lobe(lambda, 459.0, 26.0, 13.8);
  let red = 3.2406 * x - 1.5372 * y - 0.4986 * z;
  let green = -0.9689 * x + 1.8758 * y + 0.0415 * z;
  let blue = 0.0557 * x - 0.204 * y + 1.057 * z;
  // Spectral colours sit outside sRGB: pull part of the way toward grey, then clip.
  const low = Math.min(red, green, blue);
  if (low < 0 && y - low > 1e-6) {
    const t = (0.3 * -low) / (y - low);
    red += (y - red) * t;
    green += (y - green) * t;
    blue += (y - blue) * t;
  }
  out[0] = Math.max(0, red);
  out[1] = Math.max(0, green);
  out[2] = Math.max(0, blue);
}

/** Luminance of the spectrum texel nearest `lambda`. */
function luminanceAt(texels: Float32Array, lambda: number): number {
  const position = ((lambda - SPECTRUM_LOW) / (SPECTRUM_HIGH - SPECTRUM_LOW)) * SPECTRUM_SAMPLES;
  const index = Math.min(SPECTRUM_SAMPLES - 1, Math.max(0, Math.floor(position))) * 4;
  return 0.2126 * (texels[index] ?? 0) + 0.7152 * (texels[index + 1] ?? 0) + 0.0722 * (texels[index + 2] ?? 0);
}

/** A kind's luminance normalisation: the mean luminance of its bands, raised to -0.6. */
function bandNorm(texels: Float32Array, kind: IKind): number {
  const samples = 48;
  let luminance = 0;
  for (let index = 0; index < samples; index++) {
    const u = (index + 0.5) / samples;
    const second = kind.secondBand;
    let lambda: number;
    if (second && u < kind.mix) lambda = second[0] + (u / kind.mix) * (second[1] - second[0]);
    else {
      const v = second ? (u - kind.mix) / (1 - kind.mix) : u;
      lambda = kind.band[0] + v * (kind.band[1] - kind.band[0]);
    }
    luminance += luminanceAt(texels, lambda);
  }
  return Math.pow(Math.max(luminance / samples, 0.03), -0.6);
}

/** The spectrum the light is coloured from, white-balanced so a flat 400 to 700 nm spectrum averages to white. */
export function createSpectrum(): ISpectrum {
  const texels = new Float32Array(SPECTRUM_SAMPLES * 4);
  const rgb = new Float64Array(3);
  const sum = new Float64Array(3);
  let count = 0;
  for (let index = 0; index < SPECTRUM_SAMPLES; index++) {
    const lambda = SPECTRUM_LOW + ((index + 0.5) / SPECTRUM_SAMPLES) * (SPECTRUM_HIGH - SPECTRUM_LOW);
    wavelengthRgb(lambda, rgb);
    texels.set(rgb, index * 4);
    texels[index * 4 + 3] = 1;
    if (lambda >= 400 && lambda <= 700) {
      for (let channel = 0; channel < 3; channel++) sum[channel] = (sum[channel] ?? 0) + (rgb[channel] ?? 0);
      count++;
    }
  }
  for (let index = 0; index < SPECTRUM_SAMPLES; index++)
    for (let channel = 0; channel < 3; channel++) texels[index * 4 + channel] *= count / (sum[channel] ?? 1);
  const norms = new Map<IKind, number>();
  return {
    texels,
    norm(kind) {
      const cached = norms.get(kind);
      if (cached !== undefined) return cached;
      const value = bandNorm(texels, kind);
      norms.set(kind, value);
      return value;
    },
  };
}
