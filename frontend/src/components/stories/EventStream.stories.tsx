import type { Meta, StoryObj } from "@storybook/react";
import { expect, waitFor, within } from "storybook/test";
import type { GithubEvent } from "../../trpc";
import { EventStream } from "../EventStream";
import { factory_eventLog, fixture_sceneEvents } from "./fixtures";

const meta: Meta<typeof EventStream> = {
  component: EventStream,
  title: "github-webhook-relay/frontend/src/components/EventStream",
  args: { log: factory_eventLog([], []) },
};
export default meta;
type Story = StoryObj<typeof EventStream>;

/** The scene fixture events with these sequences, in the order given. */
const pick = (...sequences: number[]): GithubEvent[] =>
  sequences.flatMap((sequence) => fixture_sceneEvents.filter((event) => event.sequence === sequence));

const rows = (canvasElement: HTMLElement) =>
  within(within(canvasElement).getByTestId("EventStream")).queryAllByRole("listitem");
const subjects = (canvasElement: HTMLElement) =>
  rows(canvasElement).map((row) => within(row).getByText(/^[a-z_]+\.[a-z_]+$/).textContent);

export const Empty: Story = {
  play: async ({ canvasElement }) => {
    await expect(rows(canvasElement)).toEqual([]);
  },
};

export const OneEvent: Story = {
  args: { log: factory_eventLog(pick(118), [2000]) },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(rows(canvasElement)).toHaveLength(1);
    await expect(canvas.getByText("push.none")).toBeVisible();
    await expect(canvas.getByText("/field-notes")).toBeVisible();
    await expect(canvas.getByText("example")).toBeVisible();
    // The owner and the name read as one text on one line. A range measures the letters, not the boxes around them.
    const [owner, name] = ["example", "/field-notes"].map((text) => {
      const range = document.createRange();
      range.selectNodeContents(canvas.getByText(text));
      return range.getBoundingClientRect().bottom;
    });
    await expect(owner).toBeCloseTo(name ?? 0, 0);
    await expect(canvas.getByText("1 commit to main: fix: retry stale sessions")).toBeVisible();
  },
};

export const FailureAndRelease: Story = {
  args: { log: factory_eventLog(pick(114, 113, 119), [9000, 6000, 1000]) },
  play: async ({ canvasElement }) => {
    await expect(subjects(canvasElement)).toEqual(["workflow_run.completed", "issues.opened", "release.published"]);
  },
};

export const Burst: Story = {
  args: {
    log: factory_eventLog(
      pick(115, 113, 117, 112, 118, 116, 116, 116),
      [8000, 7000, 6000, 5000, 4000, 1500, 1000, 500],
    ),
  },
  play: async ({ canvasElement }) => {
    // Four entries at most, and the three quick finished jobs fold into one counted entry.
    await expect(subjects(canvasElement)).toEqual([
      "workflow_job.completed",
      "push.none",
      "pull_request.closed",
      "watch.started",
    ]);
    await expect(within(canvasElement).getByText("×3")).toBeVisible();
  },
};

export const Fading: Story = {
  args: { log: factory_eventLog(pick(113, 117, 112, 118), [42_000, 30_000, 16_000, 0]) },
  play: async ({ canvasElement }) => {
    const opacities = () => rows(canvasElement).map((row) => Number(getComputedStyle(row).opacity));
    await expect(rows(canvasElement)).toHaveLength(4);
    // The newest entry is fully visible once it has arrived.
    await waitFor(() => expect(opacities()[0]).toBe(1));
    // Each entry is older and lower than the one above it, so each is fainter.
    const faded = opacities();
    await expect(faded.every((opacity, index) => index === 0 || opacity < (faded[index - 1] ?? 0))).toBe(true);
  },
};
