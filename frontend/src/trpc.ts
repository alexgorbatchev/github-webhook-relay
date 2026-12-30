import { createTRPCClient, httpBatchLink } from "@trpc/client";
import type { inferRouterInputs, inferRouterOutputs } from "@trpc/server";
import type { AppRouter } from "../../dashboard/src/appRouter";

export type Client = ReturnType<typeof createTRPCClient<AppRouter>>;

export function createRelayClient(url: string, headers?: HeadersInit): Client {
  return createTRPCClient<AppRouter>({ links: [httpBatchLink({ url, headers })] });
}

type Outputs = inferRouterOutputs<AppRouter>;
export type EventFilter = inferRouterInputs<AppRouter>["events"]["list"];
export type EventPage = Outputs["events"]["list"];
export type GithubEvent = EventPage["events"][number];
export type EventPayload = Outputs["events"]["payload"];
export type StreamSummary = Outputs["stream"]["summary"];
export type Subscriber = Outputs["subscribers"]["list"][number];
