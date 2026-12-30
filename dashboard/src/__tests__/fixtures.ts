import { resolve } from "node:path";
import type { IApplicationOptions } from "../startApplication";
import type { IFakeMessage } from "../testing/createFakeJetStream";

function message(subject: string, payload: unknown, event: string, delivery: string): IFakeMessage {
  return {
    subject,
    payload: JSON.stringify(payload),
    headers: { "X-GitHub-Event": event, "X-GitHub-Delivery": delivery, "Nats-Msg-Id": delivery },
  };
}

const repository = { name: "field-notes", owner: { login: "example" } };
const sender = { login: "example" };

export const fixture_issueOpened: IFakeMessage = message(
  "github.example.field-notes.issues.opened",
  {
    action: "opened",
    issue: {
      number: 42,
      title: "Dashboard shows stale events",
      html_url: "https://github.com/example/field-notes/issues/42",
    },
    repository,
    sender,
  },
  "issues",
  "delivery-2",
);

/** GitHub-shaped deliveries covering the event types the feed summarizes, in stream order. */
export const fixture_messages: IFakeMessage[] = [
  message(
    "github.example.field-notes.ping.none",
    { zen: "Keep it logically awesome.", hook_id: 1, repository, sender },
    "ping",
    "delivery-1",
  ),
  fixture_issueOpened,
  message(
    "github.example.field-notes.push.none",
    {
      ref: "refs/heads/main",
      compare: "https://github.com/example/field-notes/compare/a...b",
      commits: [{}, {}],
      head_commit: { message: "feat: add the events dashboard\n\nDetails." },
      repository,
      sender,
    },
    "push",
    "delivery-3",
  ),
  message(
    "github.example.status-page.workflow_run.completed",
    {
      action: "completed",
      workflow_run: {
        name: "CI",
        conclusion: "success",
        html_url: "https://github.com/example/status-page/actions/runs/1",
      },
      repository: { name: "status-page", owner: { login: "example" } },
      sender,
    },
    "workflow_run",
    "delivery-4",
  ),
];

export const fixture_environment = {
  NATS_URL: "nats://nats:4222",
  NATS_PASSWORD: "test-subscriber-only",
  DASHBOARD_PASSWORD: "example-dashboard-test-only",
  PORT: "0",
  PUBLIC_DIRECTORY: resolve(import.meta.dir, "../../../frontend"),
} satisfies IApplicationOptions["environment"];
