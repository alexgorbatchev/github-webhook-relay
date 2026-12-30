import type { Meta, StoryObj } from "@storybook/react";
import { expect, within } from "storybook/test";
import { Subscribers } from "../Subscribers";
import { factory_client, fixture_now } from "./fixtures";
import { withQueryClient } from "./helpers";

const meta: Meta<typeof Subscribers> = {
  component: Subscribers,
  title: "github-webhook-relay/frontend/src/components/Subscribers",
  decorators: [withQueryClient],
  args: { now: () => fixture_now, client: factory_client() },
};
export default meta;
type Story = StoryObj<typeof Subscribers>;

export const Listening: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findByText("issue-triage")).toBeVisible();
    await expect(canvas.getByText("Caught up")).toBeVisible();
    await expect(canvas.getByText("Behind")).toBeVisible();
    await expect(canvas.getByText("Stalled")).toBeVisible();
    await expect(canvas.getByText("github.*.*.issue_comment.created")).toBeVisible();
    await expect(canvas.getByText("All events")).toBeVisible();
    await expect(canvas.getAllByText("Never")[0]).toBeVisible();
    // The phone line and the wide column both show it; this width shows the column.
    await expect(canvas.getAllByText("4m ago").at(-1)).toBeVisible();
    await expect(canvas.getByText("Temporary")).toBeVisible();
    await expect(canvas.getByText("Unacknowledged")).toBeVisible();
    await expect(canvas.getByText(/5 pending · never delivered/)).toBeInTheDocument();
  },
};

export const NoSubscribers: Story = {
  args: { client: factory_client({ subscribers: [] }) },
  play: async ({ canvasElement }) => {
    await expect(await within(canvasElement).findByText("No applications subscribe yet")).toBeVisible();
  },
};

export const Unavailable: Story = {
  args: { client: factory_client({ failures: { "subscribers.list": "The event stream is not reachable yet." } }) },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findByText("Could not load subscribers")).toBeVisible();
    await expect(canvas.getByText("The event stream is not reachable yet.")).toBeVisible();
  },
};
