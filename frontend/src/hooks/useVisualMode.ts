import { parseVisualMode } from "../route";
import type { VisualMode } from "../visuals/types";
import { useLocationHash } from "./useLocationHash";

/** The visualisation selected by `#/visuals/<mode>`. */
export function useVisualMode(): VisualMode {
  return parseVisualMode(useLocationHash());
}
