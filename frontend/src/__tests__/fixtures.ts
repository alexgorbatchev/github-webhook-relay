import type { IFakeMessage } from "../../../dashboard/src/testing/index";
import type { GithubEvent } from "../trpc";

/** A stored push to `example/<repository>`, for tests that poll a growing list of events. */
export function factory_pushEvent(sequence: number, repository = "field-notes"): GithubEvent {
  return {
    sequence,
    receivedAt: "2026-11-22T18:00:00.000Z",
    subject: `github.example.${repository}.push.none`,
    owner: "example",
    repository,
    event: "push",
    action: "none",
    deliveryId: null,
    sender: null,
    title: `Event ${sequence}`,
    url: null,
    conclusion: null,
    merged: false,
  };
}

/** One stored delivery for the full-stack runtime test. */
export const fixture_storedMessages: IFakeMessage[] = [
  {
    subject: "github.example.field-notes.issues.opened",
    payload: JSON.stringify({
      action: "opened",
      issue: { number: 42, title: "Dashboard shows stale events" },
      sender: { login: "example" },
    }),
    headers: { "X-GitHub-Event": "issues", "X-GitHub-Delivery": "delivery-1" },
  },
];
