import { parseRoute, type Route } from "../route";
import { useLocationHash } from "./useLocationHash";

/** The dashboard view selected by the location hash. */
export function useRoute(): Route {
  return parseRoute(useLocationHash());
}
