import { createTRPCClient, httpBatchLink } from "@trpc/client";
import { z } from "zod";
import type { AppRouter } from "../../../../dashboard/src/appRouter";
import type { Client, GithubEvent } from "../../trpc";

/** What the fixture client serves and what it was asked for. */
export interface IEventSource {
  events: GithubEvent[];
  /** The `after` value of each request; null for the first, unfiltered one. */
  requests: (number | null)[];
  failures: number;
}

export function createEventSource(events: GithubEvent[], failures = 0): IEventSource {
  return { events, requests: [], failures };
}

const Input = z.record(z.string(), z.object({ after: z.number().optional(), limit: z.number() }));

/**
 * A real tRPC client answering `events.list` from `source`, whose events a test can add to while a component polls;
 * it records each request and fails the first `source.failures` calls.
 */
export function createEventClient(source: IEventSource): Client {
  return createTRPCClient<AppRouter>({
    links: [
      httpBatchLink({
        url: "https://test.example/trpc",
        fetch: async (request) => {
          const url = new URL(
            typeof request === "string" ? request : request instanceof URL ? request.href : request.url,
          );
          const input = Input.parse(JSON.parse(url.searchParams.get("input") ?? "{}"))["0"];
          source.requests.push(input?.after ?? null);
          if (source.failures > 0) {
            source.failures -= 1;
            return Response.json(
              [
                {
                  error: {
                    message: "unavailable",
                    code: -32603,
                    data: { code: "SERVICE_UNAVAILABLE", httpStatus: 503 },
                  },
                },
              ],
              { status: 503 },
            );
          }
          const events = source.events
            .filter((event) => input?.after === undefined || event.sequence > input.after)
            .sort((left, right) => right.sequence - left.sequence);
          return Response.json([
            {
              result: {
                data: { events, hasMore: false, indexed: source.events.length, isCaughtUp: true, isConnected: true },
              },
            },
          ]);
        },
      }),
    ],
  });
}
