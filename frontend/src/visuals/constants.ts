/** GitHub events that are CI chatter: runs, jobs, checks and commit statuses. */
export const CI_EVENTS: ReadonlySet<string> = new Set([
  "workflow_run",
  "workflow_job",
  "check_run",
  "check_suite",
  "status",
  "deployment_status",
]);

/** Conclusions that mean a run, job or check failed. */
export const FAILED_CONCLUSIONS: ReadonlySet<string> = new Set(["failure", "timed_out", "startup_failure"]);

/** Entries the event stream beside a scene shows at most; the oldest leaves when another arrives. */
export const EVENT_LOG_CAPACITY = 4;

/** Milliseconds an event stream entry stays: it fades out over this time and then leaves. */
export const EVENT_LOG_LIFETIME_MS = 60_000;
