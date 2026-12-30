import type { GithubEvent } from "../trpc";
import { CI_EVENTS, FAILED_CONCLUSIONS } from "./constants";
import type { IVisualEvent } from "./types";

const COLORS: Record<string, string> = {
  push: "#38bdf8",
  pull_request: "#f472b6",
  pull_request_review: "#f472b6",
  pull_request_review_comment: "#f472b6",
  issues: "#fbbf24",
  issue_comment: "#fb923c",
  workflow_run: "#4ade80",
  release: "#fde047",
  create: "#e2e8f0",
  delete: "#94a3b8",
  ping: "#a78bfa",
  star: "#facc15",
  watch: "#facc15",
  fork: "#facc15",
};
const OTHER = "#67e8f9";
const CI = "#34d399";
const FAILURE = "#f87171";

export function toVisualEvent(event: GithubEvent): IVisualEvent {
  // A finished workflow run is a highlight; the rest of the CI chatter is drawn small.
  const isMinor = event.event === "workflow_run" ? event.action !== "completed" : CI_EVENTS.has(event.event);
  const isFailed = event.conclusion !== null && FAILED_CONCLUSIONS.has(event.conclusion);
  return {
    repository: `${event.owner}/${event.repository}`,
    isMinor,
    isRelease: event.event === "release",
    color: isFailed ? FAILURE : isMinor ? CI : (COLORS[event.event] ?? OTHER),
  };
}
