/** The release light's state for this frame: where it stands and how bright, in which colour. */
export interface ICrystalReleaseLight {
  x: number;
  z: number;
  intensity: number;
  red: number;
  green: number;
  blue: number;
}

/** Where the camera's gaze leans this frame, and how far: toward a recent release, never again for a while. */
export interface ICrystalFocus {
  x: number;
  z: number;
  weight: number;
}
