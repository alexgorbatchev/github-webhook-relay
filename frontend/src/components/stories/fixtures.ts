import { createTRPCClient, httpBatchLink } from "@trpc/client";
import { z } from "zod";
import type { AppRouter } from "../../../../dashboard/src/appRouter";
import type { Client, EventPayload, GithubEvent, StreamSummary, Subscriber } from "../../trpc";
import type { Milliseconds } from "../../format";
import { createEventLog } from "../../visuals/createEventLog";
import type { IEventLog } from "../../visuals/createEventLog";
import { toSceneEvent } from "../../visuals/toSceneEvent";
import type { IClientOptions } from "./helpers";

export const fixture_now: Milliseconds = Date.parse("2026-11-22T18:00:00.000Z");

/**
 * An event stream log on a clock stopped at `fixture_now`, holding `events`, oldest first, which the scene received
 * the matching number of milliseconds in `ages` before then.
 */
export function factory_eventLog(events: GithubEvent[], ages: Milliseconds[]): IEventLog {
  let time = fixture_now;
  const log = createEventLog(() => time);
  events.forEach((event, index) => {
    time = fixture_now - (ages[index] ?? 0);
    log.add(toSceneEvent(event));
  });
  time = fixture_now;
  return log;
}

function minutesAgo(minutes: number): string {
  return new Date(fixture_now - minutes * 60_000).toISOString();
}

function event(
  sequence: number,
  minutes: number,
  repository: string,
  type: string,
  action: string,
  title: string,
  url: string | null,
  overrides: Partial<GithubEvent> = {},
): GithubEvent {
  return {
    sequence,
    receivedAt: minutesAgo(minutes),
    subject: `github.example.${repository}.${type}.${action}`,
    owner: "example",
    repository,
    event: type,
    action,
    deliveryId: `delivery-${sequence}`,
    sender: "example",
    title,
    url,
    conclusion: type === "workflow_run" ? "success" : null,
    merged: false,
    ...overrides,
  };
}

export const fixture_events: GithubEvent[] = [
  event(
    8,
    0,
    "field-notes",
    "issues",
    "opened",
    "#42 Dashboard shows stale events",
    "https://github.com/example/field-notes/issues/42",
  ),
  event(
    7,
    4,
    "field-notes",
    "push",
    "none",
    "2 commits to main: feat: add the events dashboard",
    "https://github.com/example/field-notes/compare/a...b",
  ),
  event(
    6,
    18,
    "status-page",
    "workflow_run",
    "completed",
    "CI: success",
    "https://github.com/example/status-page/actions/runs/1",
  ),
  event(
    5,
    95,
    "field-notes",
    "pull_request",
    "opened",
    "PR #24 Add a CSV export",
    "https://github.com/example/field-notes/pull/24",
  ),
  event(
    4,
    300,
    "status-page",
    "issues",
    "closed",
    "#41 Reject incomplete CSV imports",
    "https://github.com/example/status-page/issues/41",
  ),
  event(
    3,
    1500,
    "field-notes",
    "release",
    "published",
    "Release v1.4.0",
    "https://github.com/example/field-notes/releases/v1.4.0",
  ),
  event(2, 4000, "field-notes", "star", "created", "star created", null),
  event(1, 12_000, "field-notes", "ping", "none", "Ping: Keep it logically awesome.", null),
];

/** Events and actions with long names, which must stay inside the feed's Event column. */
export const fixture_longEvents: GithubEvent[] = [
  event(
    4,
    0,
    "typescript-ai-policy",
    "sub_issues",
    "parent_issue_added",
    "#12 Split the policy rules into presets",
    "https://github.com/example/typescript-ai-policy/issues/12",
  ),
  event(
    3,
    2,
    "typescript-ai-policy",
    "pull_request_review_comment",
    "created",
    "PR #31 Report unused fixtures: move this check into the fixture rule",
    "https://github.com/example/typescript-ai-policy/pull/31",
  ),
  event(
    2,
    5,
    "field-notes",
    "workflow_run",
    "completed",
    "CI: success",
    "https://github.com/example/field-notes/actions/runs/2",
  ),
  event(1, 9, "field-notes", "push", "none", "1 commit to main: fix: refresh the feed", null),
];

/** A busy half hour across several repositories, with every kind of event the mounted scenes tell apart. */
export const fixture_sceneEvents: GithubEvent[] = [
  event(120, 0, "field-notes", "workflow_job", "queued", "build: queued", null),
  event(119, 1, "status-page", "workflow_run", "completed", "CI: failure", null, { conclusion: "failure" }),
  event(118, 2, "field-notes", "push", "none", "1 commit to main: fix: retry stale sessions", null),
  event(117, 3, "dotfiles", "watch", "started", "watch started", null),
  event(116, 4, "field-notes", "workflow_job", "completed", "test (ubuntu-latest): success", null, {
    conclusion: "success",
  }),
  event(115, 5, "shadcn", "pull_request", "opened", "PR #139 chore(deps): bump vite from 8.0.1 to 8.1.0", null, {
    sender: "dependabot[bot]",
  }),
  event(114, 6, "field-notes", "release", "published", "Release v1.5.0", null),
  event(113, 7, "issue-tracker", "issues", "opened", "#88 Claims survive a restart", null),
  event(112, 8, "field-notes", "pull_request", "closed", "PR #3776 WebGL scenes in the Visuals tab", null, {
    merged: true,
  }),
  event(111, 9, "status-page", "check_run", "completed", "lint: cancelled", null, { conclusion: "cancelled" }),
  event(110, 10, "devhost", "push", "none", "3 commits to main: feat: relay previews", null),
  event(109, 11, "field-notes", "issue_comment", "created", "Comment on #42 Dashboard shows stale events", null),
  event(108, 12, "ts-unused", "fork", "none", "fork", null),
  event(107, 13, "field-notes", "workflow_job", "completed", "typecheck: failure", null, { conclusion: "failure" }),
  event(106, 14, "status-page", "pull_request", "opened", "PR #142 Rotate the webhook secret", null),
  event(105, 15, "field-notes", "pull_request_review", "submitted", "Review on PR #3776 WebGL scenes", null),
  event(104, 16, "shadcn", "create", "none", "Created branch feat/toggle-wrap", null),
  event(103, 17, "field-notes", "check_suite", "completed", "check_suite completed", null, { conclusion: "success" }),
  event(102, 18, "dotfiles", "push", "none", "1 commit to main: chore: tidy aliases", null),
  event(101, 19, "field-notes", "workflow_run", "in_progress", "CI: in_progress", null),
];

export const fixture_summary: StreamSummary = {
  stream: "GITHUB",
  messages: 8,
  bytes: 61_440,
  firstSequence: 1,
  lastSequence: 8,
  firstReceivedAt: minutesAgo(12_000),
  lastReceivedAt: minutesAgo(0),
  consumerCount: 3,
  limits: {
    maxBytes: 1_073_741_824,
    maxAgeSeconds: 2_592_000,
    maxMessageBytes: 8_388_608,
    duplicateWindowSeconds: 86_400,
  },
  repositories: [
    { name: "example/field-notes", count: 6 },
    { name: "example/status-page", count: 2 },
  ],
  events: [
    { name: "issues", count: 2 },
    { name: "ping", count: 1 },
    { name: "pull_request", count: 1 },
    { name: "push", count: 1 },
    { name: "release", count: 1 },
    { name: "star", count: 1 },
    { name: "workflow_run", count: 1 },
  ],
  actions: [
    { name: "issues.closed", count: 1 },
    { name: "issues.opened", count: 1 },
    { name: "ping.none", count: 1 },
    { name: "pull_request.opened", count: 1 },
    { name: "push.none", count: 1 },
    { name: "release.published", count: 1 },
    { name: "star.created", count: 1 },
    { name: "workflow_run.completed", count: 1 },
  ],
};

export const fixture_subscribers: Subscriber[] = [
  {
    name: "deploy-bot",
    isDurable: true,
    filterSubjects: ["github.example.*.push.none"],
    pending: 0,
    awaitingAck: 0,
    redelivered: 0,
    lastDeliveredSequence: 7,
    lastActiveAt: minutesAgo(4),
    createdAt: minutesAgo(20_000),
    status: "caught-up",
  },
  {
    name: "issue-triage",
    isDurable: true,
    filterSubjects: ["github.*.*.issues.opened", "github.*.*.issue_comment.created"],
    pending: 1,
    awaitingAck: 1,
    redelivered: 0,
    lastDeliveredSequence: 4,
    lastActiveAt: minutesAgo(2),
    createdAt: minutesAgo(20_000),
    status: "behind",
  },
  {
    name: "release-notes",
    isDurable: false,
    filterSubjects: [],
    pending: 5,
    awaitingAck: 0,
    redelivered: 2,
    lastDeliveredSequence: 3,
    lastActiveAt: null,
    createdAt: minutesAgo(600),
    status: "stalled",
  },
];

export const fixture_emptySummary: StreamSummary = {
  ...fixture_summary,
  messages: 0,
  bytes: 0,
  firstSequence: 0,
  lastSequence: 0,
  firstReceivedAt: null,
  lastReceivedAt: null,
  limits: { maxBytes: null, maxAgeSeconds: null, maxMessageBytes: null, duplicateWindowSeconds: null },
  repositories: [],
  events: [],
  actions: [],
};

export function factory_payload(sequence: number): EventPayload {
  const found = fixture_events.find((candidate) => candidate.sequence === sequence);
  return {
    sequence,
    subject: found?.subject ?? "github.none.none.none.none",
    receivedAt: found?.receivedAt ?? minutesAgo(0),
    headers: { "X-GitHub-Event": found?.event ?? "none", "X-GitHub-Delivery": `delivery-${sequence}` },
    payload: JSON.stringify({
      action: found?.action,
      issue: { number: 42, title: found?.title },
      sender: { login: "example" },
    }),
  };
}

const InputSchema = z.record(
  z.string(),
  z
    .object({
      owner: z.string().optional(),
      repository: z.string().optional(),
      event: z.string().optional(),
      action: z.string().optional(),
      before: z.number().optional(),
      after: z.number().optional(),
      sequence: z.number().optional(),
    })
    .nullish(),
);

/** Fresh events after `after`, newest first, cycling through `events` as templates and received now. */
function arrivals(events: GithubEvent[], after: number, count: number): GithubEvent[] {
  return Array.from({ length: count }, (_, index) => {
    const sequence = after + count - index;
    return {
      ...events[sequence % events.length],
      sequence,
      receivedAt: new Date().toISOString(),
      deliveryId: `delivery-${sequence}`,
    };
  });
}

function respond(
  path: string,
  input: z.infer<typeof InputSchema>[string],
  options: IClientOptions,
  live: number,
): unknown {
  const stored = options.events ?? fixture_events;
  const events = input?.after === undefined || live === 0 ? stored : arrivals(stored, input.after, live);
  switch (path) {
    case "events.list": {
      const matching = events.filter(
        (candidate) =>
          (input?.before === undefined || candidate.sequence < input.before) &&
          (input?.after === undefined || candidate.sequence > input.after) &&
          (input?.owner === undefined || candidate.owner === input.owner) &&
          (input?.repository === undefined || candidate.repository === input.repository) &&
          (input?.event === undefined || candidate.event === input.event) &&
          (input?.action === undefined || candidate.action === input.action),
      );
      const size = options.pageSize ?? 50;
      return {
        events: matching.slice(0, size),
        hasMore: matching.length > size,
        indexed: events.length,
        isCaughtUp: options.isCaughtUp ?? true,
        isConnected: options.isConnected ?? true,
      };
    }
    case "events.payload": {
      const payload = factory_payload(input?.sequence ?? 0);
      return options.rawPayload === undefined ? payload : { ...payload, payload: options.rawPayload };
    }
    case "stream.summary":
      return options.summary ?? fixture_summary;
    default:
      return options.subscribers ?? fixture_subscribers;
  }
}

/** A real tRPC client whose transport answers from fixtures, so components run their actual queries. */
export function factory_client(options: IClientOptions = {}): Client {
  let newerPolls = 0;
  /** New events for this request: polls for newer events get them, the first and then every `arrivalsEvery`th. */
  const liveFor = (path: string, input: z.infer<typeof InputSchema>[string]) => {
    if (path !== "events.list" || input?.after === undefined) return 0;
    newerPolls += 1;
    return (newerPolls - 1) % (options.arrivalsEvery ?? 1) === 0 ? (options.arrivalsPerPoll ?? 0) : 0;
  };
  return createTRPCClient<AppRouter>({
    links: [
      httpBatchLink({
        url: "https://story.example/trpc",
        fetch: async (request) => {
          const url = new URL(
            typeof request === "string" ? request : request instanceof URL ? request.href : request.url,
          );
          const paths = url.pathname.split("/").at(-1)?.split(",") ?? [];
          const inputs = InputSchema.parse(JSON.parse(url.searchParams.get("input") ?? "{}"));
          const failed = paths.some((path) => options.failures?.[path]);
          const body = paths.map((path, index) => {
            const message = options.failures?.[path];
            if (message)
              return { error: { message, code: -32603, data: { code: "SERVICE_UNAVAILABLE", httpStatus: 503 } } };
            const input = inputs[String(index)];
            return { result: { data: respond(path, input, options, liveFor(path, input)) } };
          });
          return Response.json(body, { status: failed && paths.length === 1 ? 503 : 200 });
        },
      }),
    ],
  });
}
