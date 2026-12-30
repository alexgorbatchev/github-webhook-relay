import { expect, it } from "bun:test";
import { renderHook, waitFor } from "@testing-library/react";
import type { GithubEvent } from "../../trpc";
import { useEventArrivals } from "../useEventArrivals";
import { factory_githubEvent } from "./fixtures";
import { createEventClient, createEventSource } from "./helpers";

interface IDelivery {
  sequences: number[];
  isHistory: boolean;
}

function record(deliveries: IDelivery[]) {
  return (events: GithubEvent[], isHistory: boolean) =>
    deliveries.push({ sequences: events.map((event) => event.sequence), isHistory });
}

it("delivers stored history oldest first, then only newer arrivals", async () => {
  const source = createEventSource([factory_githubEvent(1), factory_githubEvent(2)]);
  const client = createEventClient(source);
  const deliveries: IDelivery[] = [];
  const hook = renderHook(() => useEventArrivals(client, record(deliveries), 10));
  try {
    await waitFor(() => expect(deliveries).toEqual([{ sequences: [1, 2], isHistory: true }]));
    source.events.push(factory_githubEvent(3), factory_githubEvent(4));
    await waitFor(() => expect(deliveries.at(-1)).toEqual({ sequences: [3, 4], isHistory: false }));
    await waitFor(() => expect(source.requests.slice(0, 3)).toEqual([null, 2, 2]));
    expect(source.requests.at(-1)).toBe(4);
  } finally {
    hook.unmount();
  }
});

it("treats the first events after an empty stream as arrivals and retries failed polls", async () => {
  const source = createEventSource([], 1);
  const client = createEventClient(source);
  const deliveries: IDelivery[] = [];
  const hook = renderHook(() => useEventArrivals(client, record(deliveries), 10));
  try {
    await waitFor(() => expect(source.requests.length).toBeGreaterThanOrEqual(3));
    expect(source.requests.slice(0, 3)).toEqual([null, null, 0]);
    source.events.push(factory_githubEvent(7));
    await waitFor(() => expect(deliveries).toEqual([{ sequences: [7], isHistory: false }]));
  } finally {
    hook.unmount();
  }
});

it("stops polling once unmounted", async () => {
  const source = createEventSource([factory_githubEvent(1)]);
  const hook = renderHook(() => useEventArrivals(createEventClient(source), () => {}, 10));
  await waitFor(() => expect(source.requests.length).toBeGreaterThanOrEqual(1));
  hook.unmount();
  const count = source.requests.length;
  await new Promise((resolve) => setTimeout(resolve, 50));
  expect(source.requests.length).toBeLessThanOrEqual(count + 1);
});
