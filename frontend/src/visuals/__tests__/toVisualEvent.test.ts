import { expect, it } from "bun:test";
import { toVisualEvent } from "../toVisualEvent";
import { factory_githubEvent } from "./fixtures";

it("colours highlights by event type and names the repository", () => {
  expect(toVisualEvent(factory_githubEvent({}))).toEqual({
    repository: "example/field-notes",
    isMinor: false,
    isRelease: false,
    color: "#38bdf8",
  });
  expect(toVisualEvent(factory_githubEvent({ event: "issues", action: "opened" })).color).toBe("#fbbf24");
  expect(toVisualEvent(factory_githubEvent({ event: "gollum" })).color).toBe("#67e8f9");
  expect(toVisualEvent(factory_githubEvent({ event: "release", action: "published" })).isRelease).toBe(true);
});

it("treats CI chatter and unfinished workflow runs as minor", () => {
  for (const event of ["workflow_job", "check_run", "check_suite", "status", "deployment_status"])
    expect(toVisualEvent(factory_githubEvent({ event, action: "completed" }))).toMatchObject({
      isMinor: true,
      color: "#34d399",
    });
  expect(toVisualEvent(factory_githubEvent({ event: "workflow_run", action: "in_progress" })).isMinor).toBe(true);
  expect(
    toVisualEvent(factory_githubEvent({ event: "workflow_run", action: "completed", conclusion: "success" })),
  ).toMatchObject({
    isMinor: false,
    color: "#4ade80",
  });
});

it("marks failed runs red, minor or not", () => {
  expect(
    toVisualEvent(factory_githubEvent({ event: "workflow_run", action: "completed", conclusion: "failure" })).color,
  ).toBe("#f87171");
  expect(
    toVisualEvent(factory_githubEvent({ event: "check_run", action: "completed", conclusion: "timed_out" })).color,
  ).toBe("#f87171");
  expect(
    toVisualEvent(factory_githubEvent({ event: "check_run", action: "completed", conclusion: "cancelled" })).color,
  ).toBe("#34d399");
});
