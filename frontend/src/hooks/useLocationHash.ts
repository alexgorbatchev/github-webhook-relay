import { useSyncExternalStore } from "react";

type Listener = () => void;

function subscribe(callback: Listener): Listener {
  window.addEventListener("hashchange", callback);
  return () => window.removeEventListener("hashchange", callback);
}

/** The current location hash, updated on navigation. */
export function useLocationHash(): string {
  return useSyncExternalStore(subscribe, () => window.location.hash);
}
