import { describe, expect, it } from "bun:test";
import { parseSubject, summarizeEvent } from "../summarizeEvent";

const encoder = new TextEncoder();
const receivedAt = new Date("2026-11-22T12:00:00.000Z");

function summarizeText(subject: string, text: string, headers: Record<string, string> = {}) {
  return summarizeEvent({ sequence: 7, subject, receivedAt, headers, data: encoder.encode(text), pending: 0 });
}

function summarize(subject: string, payload: unknown, headers: Record<string, string> = {}) {
  return summarizeText(subject, JSON.stringify(payload), headers);
}

describe("parseSubject", () => {
  it("splits a five-token subject", () => {
    expect(parseSubject("github.alex.repo.issues.opened")).toEqual({
      owner: "alex",
      repository: "repo",
      event: "issues",
      action: "opened",
    });
  });

  it("fills missing tokens with none", () => {
    expect(parseSubject("github.alex")).toEqual({ owner: "alex", repository: "none", event: "none", action: "none" });
  });
});

describe("summarizeEvent", () => {
  it("keeps stream metadata, delivery ID and sender", () => {
    const event = summarize(
      "github.alex.repo.issues.opened",
      { issue: { number: 1, title: "Bug", html_url: "https://x/1" }, sender: { login: "octo" } },
      { "X-GitHub-Delivery": "abc" },
    );
    expect(event).toEqual({
      sequence: 7,
      receivedAt: "2026-11-22T12:00:00.000Z",
      subject: "github.alex.repo.issues.opened",
      owner: "alex",
      repository: "repo",
      event: "issues",
      action: "opened",
      deliveryId: "abc",
      sender: "octo",
      title: "#1 Bug",
      url: "https://x/1",
      conclusion: null,
      merged: false,
    });
  });

  it.each([
    [
      "issue_comment",
      { issue: { number: 2, title: "Q" }, comment: { html_url: "https://c" } },
      "Comment on #2 Q",
      "https://c",
    ],
    ["issue_comment", { issue: { number: 2, title: "Q", html_url: "https://i" } }, "Comment on #2 Q", "https://i"],
    ["pull_request", { pull_request: { number: 3, title: "Add", html_url: "https://p" } }, "PR #3 Add", "https://p"],
    [
      "pull_request_review",
      { pull_request: { number: 3, title: "Add", html_url: "https://p" } },
      "Review on PR #3 Add",
      "https://p",
    ],
    ["pull_request_review_comment", { pull_request: { number: 3, title: "Add" } }, "Review on PR #3 Add", null],
    [
      "push",
      { ref: "refs/heads/main", commits: [{}], head_commit: { message: "fix: x\n\nbody" }, compare: "https://cmp" },
      "1 commit to main: fix: x",
      "https://cmp",
    ],
    ["push", { ref: "refs/tags/v1", commits: [] }, "0 commits to v1", null],
    ["push", { ref: "refs/heads/dev" }, "0 commits to dev", null],
    ["create", { ref: "feature", ref_type: "branch" }, "Created branch feature", null],
    ["delete", { ref: "v1", ref_type: "tag" }, "Deleted tag v1", null],
    ["release", { release: { tag_name: "v2", html_url: "https://r" } }, "Release v2", "https://r"],
    [
      "workflow_run",
      { workflow_run: { name: "CI", conclusion: "failure", html_url: "https://w" } },
      "CI: failure",
      "https://w",
    ],
    ["workflow_job", { workflow_job: { name: "build", status: "queued" } }, "build: queued", null],
    ["check_run", { check_run: { name: "lint" } }, "lint", null],
    ["ping", { zen: "Design for failure." }, "Ping: Design for failure.", null],
  ])("describes %s", (event, payload, title, url) => {
    const summary = summarize(`github.alex.repo.${event}.none`, payload);
    expect(summary.title).toBe(title);
    expect(summary.url).toBe(url);
  });

  it.each([
    ["issues", "opened", { issue: { number: 1 } }, "issues opened"],
    ["issue_comment", "created", { issue: { title: "Q" } }, "issue_comment created"],
    ["pull_request_review", "submitted", {}, "pull_request_review submitted"],
    ["push", "none", { commits: [] }, "push"],
    ["create", "none", { ref: "x" }, "create"],
    ["release", "published", { release: {} }, "release published"],
    ["workflow_run", "completed", { workflow_run: { conclusion: "success" } }, "workflow_run completed"],
    ["ping", "none", { hook_id: 1 }, "ping"],
    ["star", "created", { starred_at: "now" }, "star created"],
  ])("falls back to the event and action when %s lacks fields", (event, action, payload, title) => {
    expect(summarize(`github.alex.repo.${event}.${action}`, payload).title).toBe(title);
  });

  it("keeps how a workflow run, job or check finished", () => {
    expect(
      summarize("github.alex.repo.workflow_run.completed", { workflow_run: { name: "CI", conclusion: "failure" } })
        .conclusion,
    ).toBe("failure");
    expect(
      summarize("github.alex.repo.check_run.completed", { check_run: { name: "lint", conclusion: "success" } })
        .conclusion,
    ).toBe("success");
    expect(
      summarize("github.alex.repo.workflow_job.queued", { workflow_job: { name: "build" } }).conclusion,
    ).toBeNull();
  });

  it("marks a pull request event merged only when its pull request was merged", () => {
    const closed = "github.alex.repo.pull_request.closed";
    expect(summarize(closed, { pull_request: { number: 3, merged: true } }).merged).toBe(true);
    expect(summarize(closed, { pull_request: { number: 3, merged: false } }).merged).toBe(false);
    expect(summarize("github.alex.repo.pull_request.opened", { pull_request: { number: 3 } }).merged).toBe(false);
    expect(summarize(closed, { pull_request: { merged: "yes" } }).merged).toBe(false);
    expect(summarize("github.alex.repo.pull_request_review.submitted", { pull_request: { merged: true } }).merged).toBe(
      false,
    );
    expect(summarizeText("github.alex.repo.pull_request.closed", "not json").merged).toBe(false);
  });

  it("treats a payload that is not a JSON object as having no fields", () => {
    const invalid = summarizeText("github.alex.repo.issues.opened", "not json");
    expect(invalid.title).toBe("issues opened");
    expect(invalid.sender).toBeNull();
    expect(invalid.deliveryId).toBeNull();
    expect(summarize("github.alex.repo.issues.opened", [1, 2]).sender).toBeNull();
    expect(summarize("github.alex.repo.issues.opened", { sender: { login: "" } }).sender).toBeNull();
  });
});
