import type { GithubEvent } from "../../trpc";

export function factory_githubEvent(sequence: number): GithubEvent {
  return {
    sequence,
    receivedAt: "2026-11-22T18:00:00.000Z",
    subject: "github.example.field-notes.push.none",
    owner: "example",
    repository: "field-notes",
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
