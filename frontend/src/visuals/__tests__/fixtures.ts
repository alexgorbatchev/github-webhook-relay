import type { GithubEvent } from "../../trpc";
import type { IVisualEvent } from "../types";

export function factory_githubEvent(overrides: Partial<GithubEvent>): GithubEvent {
  return {
    sequence: 1,
    receivedAt: "2026-11-22T18:00:00.000Z",
    subject: "github.example.field-notes.push.none",
    owner: "example",
    repository: "field-notes",
    event: "push",
    action: "none",
    deliveryId: null,
    sender: null,
    title: "1 commit to main",
    url: null,
    conclusion: null,
    merged: false,
    ...overrides,
  };
}

export function factory_visualEvent(overrides: Partial<IVisualEvent>): IVisualEvent {
  return { repository: "example/field-notes", isMinor: false, isRelease: false, color: "#38bdf8", ...overrides };
}
