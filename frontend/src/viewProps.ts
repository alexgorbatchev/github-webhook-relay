import type { Milliseconds } from "./format";
import type { Client } from "./trpc";

/** Props of each dashboard view: the API client and the clock that relative times use. */
export interface IViewProps {
  client: Client;
  now: () => Milliseconds;
}
