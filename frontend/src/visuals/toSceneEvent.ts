import type { GithubEvent } from "../trpc";
import { CI_EVENTS, FAILED_CONCLUSIONS } from "./constants";
import { hashText } from "./hashText";
import type { ISceneEvent } from "./types";

/** Outcomes the backend appends to a run, job or check name as "<name>: <outcome>". */
const OUTCOMES = new Set([
  "action_required",
  "cancelled",
  "completed",
  "failure",
  "in_progress",
  "neutral",
  "pending",
  "queued",
  "requested",
  "skipped",
  "stale",
  "startup_failure",
  "success",
  "timed_out",
  "waiting",
]);

/** The run, job or check name in a summary title; null when the title is the event-and-action fallback. */
function nameFromTitle(event: GithubEvent): string | null {
  const fallback = event.action === "none" ? event.event : `${event.event} ${event.action}`;
  if (event.title === fallback) return null;
  const separator = event.title.lastIndexOf(": ");
  const outcome = separator < 0 ? "" : event.title.slice(separator + 2);
  return OUTCOMES.has(outcome) ? event.title.slice(0, separator) : event.title;
}

/** Adapts a summary to the event shape mounted scenes animate. */
export function toSceneEvent(event: GithubEvent): ISceneEvent {
  const repository = `${event.owner}/${event.repository}`;
  const isRun = event.event === "workflow_run";
  const isJob = event.event === "workflow_job" || event.event === "check_run";
  return {
    sequence: event.sequence,
    receivedAt: Date.parse(event.receivedAt),
    repository,
    repositoryHash: hashText(repository),
    event: event.event,
    action: event.action === "none" ? null : event.action,
    sender: event.sender,
    title: event.title,
    conclusion: event.conclusion,
    workflow: isRun ? nameFromTitle(event) : null,
    job: isJob ? nameFromTitle(event) : null,
    isCi: CI_EVENTS.has(event.event),
    isFailure: event.conclusion !== null && FAILED_CONCLUSIONS.has(event.conclusion),
    isRelease: event.event === "release" && event.action === "published",
    isMerge: event.event === "pull_request" && event.action === "closed" && event.merged,
  };
}
