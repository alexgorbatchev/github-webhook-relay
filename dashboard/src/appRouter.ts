import { initTRPC, TRPCError } from "@trpc/server";
import { z } from "zod";
import type { IEventIndex } from "./createEventIndex";
import type { IGithubStream } from "./createGithubStream";

export interface IAppDependencies {
  /** The connected stream, or null while NATS is unreachable. */
  stream(): IGithubStream | null;
  index: IEventIndex;
  now(): number;
}

const rpc = initTRPC.create();
const Token = z.string().min(1).max(200).optional();

function connected(dependencies: IAppDependencies): IGithubStream {
  const stream = dependencies.stream();
  if (!stream) throw new TRPCError({ code: "SERVICE_UNAVAILABLE", message: "The event stream is not reachable yet." });
  return stream;
}

export function createAppRouter(dependencies: IAppDependencies) {
  return rpc.router({
    events: rpc.router({
      /** Newest events first, from the in-memory index of recent deliveries. */
      list: rpc.procedure
        .input(
          z.object({
            owner: Token,
            repository: Token,
            event: Token,
            action: Token,
            before: z.number().int().positive().optional(),
            after: z.number().int().nonnegative().optional(),
            limit: z.number().int().min(1).max(200).default(50),
          }),
        )
        .query(({ input }) => ({ ...dependencies.index.list(input), isConnected: dependencies.stream() !== null })),

      /** The stored payload of one event, read from the stream on demand. */
      payload: rpc.procedure.input(z.object({ sequence: z.number().int().positive() })).query(async ({ input }) => {
        const payload = await connected(dependencies).payload(input.sequence);
        if (!payload) throw new TRPCError({ code: "NOT_FOUND", message: "This event is no longer in the stream." });
        return payload;
      }),
    }),
    stream: rpc.router({
      summary: rpc.procedure.query(() => connected(dependencies).summary()),
    }),
    subscribers: rpc.router({
      list: rpc.procedure.query(() => connected(dependencies).subscribers(dependencies.now())),
    }),
  });
}

export type AppRouter = ReturnType<typeof createAppRouter>;
