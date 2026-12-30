import { useEffect, useEffectEvent } from "react";
import type { Client, GithubEvent } from "../trpc";

/** Receives events oldest first; `isHistory` marks the stored events found by the first poll. */
export type ArrivalListener = (events: GithubEvent[], isHistory: boolean) => void;

const PAGE = 200;

/**
 * Polls for events newer than the last one seen. The first response is the stored history;
 * every later one holds only arrivals. Failed polls are retried on the next tick.
 */
export function useEventArrivals(client: Client, onEvents: ArrivalListener, intervalMs = 2000): void {
  const deliver = useEffectEvent(onEvents);
  useEffect(() => {
    let isStopped = false;
    let lastSequence: number | null = null;
    let timer: ReturnType<typeof setTimeout> | undefined;
    async function poll(): Promise<void> {
      try {
        const page = await client.events.list.query(
          lastSequence === null ? { limit: PAGE } : { after: lastSequence, limit: PAGE },
        );
        if (isStopped) return;
        const isHistory = lastSequence === null;
        lastSequence = Math.max(lastSequence ?? 0, ...page.events.map((event) => event.sequence));
        if (page.events.length > 0) deliver([...page.events].reverse(), isHistory);
      } catch {
        // The stream may be restarting; the next poll tries again.
      }
      if (!isStopped) timer = setTimeout(() => void poll(), intervalMs);
    }
    void poll();
    return () => {
      isStopped = true;
      clearTimeout(timer);
    };
  }, [client, intervalMs]);
}
