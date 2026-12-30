import type { Meta, StoryObj } from "@storybook/react";
import { expect, within } from "storybook/test";
import { StreamHealth } from "../StreamHealth";
import { factory_client, fixture_emptySummary, fixture_now } from "./fixtures";
import { withQueryClient } from "./helpers";

const meta: Meta<typeof StreamHealth> = {
  component: StreamHealth,
  title: "github-webhook-relay/frontend/src/components/StreamHealth",
  decorators: [withQueryClient],
  args: { now: () => fixture_now, client: factory_client() },
};
export default meta;
type Story = StoryObj<typeof StreamHealth>;

export const Stored: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findByText("Events stored")).toBeVisible();
    await expect(canvas.getByText("60 KiB")).toBeVisible();
    await expect(canvas.getByText("0.0% of 1 GiB")).toBeVisible();
    await expect(canvas.getByText("30 d")).toBeVisible();
    await expect(canvas.getByText("Older events are discarded")).toBeVisible();
    await expect(canvas.getByText("#8 in the stream")).toBeVisible();
    await expect(canvas.getByText("example/field-notes")).toBeVisible();
    await expect(canvas.getByText("workflow_run.completed")).toBeVisible();
    await expect(canvas.getByText("ping.none")).toBeVisible();
  },
};

export const Empty: Story = {
  args: { client: factory_client({ events: [], summary: fixture_emptySummary }) },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findByText("The stream is empty")).toBeVisible();
    await expect(canvas.getByText("None")).toBeVisible();
    await expect(canvas.getByText("No size limit")).toBeVisible();
    await expect(canvas.getByText("Forever")).toBeVisible();
    await expect(canvas.getByText("Events are never discarded for age")).toBeVisible();
    await expect(canvas.getAllByText("Nothing stored yet.")).toHaveLength(2);
  },
};

export const Unavailable: Story = {
  args: { client: factory_client({ failures: { "stream.summary": "The event stream is not reachable yet." } }) },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findByText("Could not load the stream")).toBeVisible();
    await expect(canvas.getByText("The event stream is not reachable yet.")).toBeVisible();
    await expect(canvas.getByRole("button", { name: "Try again" })).toBeVisible();
  },
};
