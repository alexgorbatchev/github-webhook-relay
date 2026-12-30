import { expect, it } from "bun:test";
import { hashText } from "../hashText";
import { toSceneEvent } from "../toSceneEvent";
import { factory_githubEvent } from "./fixtures";

it("carries the summary's fields and identifies the repository by its hash", () => {
  expect(toSceneEvent(factory_githubEvent({ sequence: 7, sender: "octo" }))).toEqual({
    sequence: 7,
    receivedAt: Date.parse("2026-11-22T18:00:00.000Z"),
    repository: "example/field-notes",
    repositoryHash: hashText("example/field-notes"),
    event: "push",
    action: null,
    sender: "octo",
    title: "1 commit to main",
    conclusion: null,
    workflow: null,
    job: null,
    isCi: false,
    isFailure: false,
    isRelease: false,
    isMerge: false,
  });
  expect(toSceneEvent(factory_githubEvent({ event: "issues", action: "opened" })).action).toBe("opened");
});

it("marks a merge only for a pull request closed by merging it", () => {
  const pull = (action: string, merged: boolean) =>
    toSceneEvent(factory_githubEvent({ event: "pull_request", action, merged })).isMerge;
  expect(pull("closed", true)).toBe(true);
  expect(pull("closed", false)).toBe(false);
  expect(pull("opened", false)).toBe(false);
  expect(
    toSceneEvent(factory_githubEvent({ event: "pull_request_review", action: "submitted", merged: true })).isMerge,
  ).toBe(false);
});

it("treats only a published release as a release", () => {
  const release = (action: string) => toSceneEvent(factory_githubEvent({ event: "release", action })).isRelease;
  expect(release("published")).toBe(true);
  expect(release("created")).toBe(false);
  expect(release("released")).toBe(false);
});

it("tells CI chatter and failures apart from ordinary events", () => {
  for (const event of ["workflow_run", "workflow_job", "check_run", "check_suite", "status", "deployment_status"])
    expect(toSceneEvent(factory_githubEvent({ event, action: "completed" })).isCi).toBe(true);
  expect(toSceneEvent(factory_githubEvent({ event: "issues" })).isCi).toBe(false);
  const finished = (conclusion: string) =>
    toSceneEvent(factory_githubEvent({ event: "check_run", action: "completed", conclusion })).isFailure;
  expect(finished("failure")).toBe(true);
  expect(finished("timed_out")).toBe(true);
  expect(finished("startup_failure")).toBe(true);
  expect(finished("cancelled")).toBe(false);
  expect(finished("success")).toBe(false);
});

it("takes the workflow and job names from the summary titles", () => {
  const scene = (event: string, action: string, title: string) =>
    toSceneEvent(factory_githubEvent({ event, action, title }));
  expect(scene("workflow_run", "completed", "CI: success")).toMatchObject({ workflow: "CI", job: null });
  expect(scene("workflow_run", "in_progress", "Deploy: prod: in_progress")).toMatchObject({ workflow: "Deploy: prod" });
  expect(scene("workflow_run", "requested", "Release")).toMatchObject({ workflow: "Release" });
  expect(scene("workflow_job", "completed", "test (ubuntu-latest): failure")).toMatchObject({
    workflow: null,
    job: "test (ubuntu-latest)",
  });
  expect(scene("check_run", "created", "lint")).toMatchObject({ job: "lint" });
  // A payload without a name falls back to the event and action, which names nothing.
  expect(scene("workflow_run", "completed", "workflow_run completed").workflow).toBeNull();
  expect(scene("workflow_job", "none", "workflow_job").job).toBeNull();
  expect(scene("push", "none", "CI: success")).toMatchObject({ workflow: null, job: null });
});
