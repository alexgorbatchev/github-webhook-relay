import type { Meta, StoryObj } from "@storybook/react";
import { expect, userEvent, waitFor, within } from "storybook/test";
import { EventFeed } from "../EventFeed";
import { factory_client, fixture_events, fixture_longEvents, fixture_now } from "./fixtures";
import { withQueryClient } from "./helpers";

const meta: Meta<typeof EventFeed> = {
  component: EventFeed,
  title: "github-webhook-relay/frontend/src/components/EventFeed",
  decorators: [withQueryClient],
  args: { now: () => fixture_now, client: factory_client() },
};
export default meta;
type Story = StoryObj<typeof EventFeed>;

export const Recent: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findByRole("button", { name: "#42 Dashboard shows stale events" })).toBeVisible();
    await expect(canvas.getByText("just now")).toBeVisible();
    await expect(canvas.getByText("issues.opened")).toBeVisible();
    await expect(canvas.getByText("push.none")).toBeVisible();
    await expect(canvas.getByText("field-notes · issues.opened")).toBeInTheDocument();
    await expect(canvasElement.querySelector('[data-slot="badge"]')).toBeNull();
    await expect(canvas.getAllByRole("row")).toHaveLength(fixture_events.length + 1);
    await expect(canvas.queryByRole("button", { name: "Show older events" })).not.toBeInTheDocument();
  },
};

export const LongEventNames: Story = {
  args: { client: factory_client({ events: fixture_longEvents }) },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findByRole("button", { name: "#12 Split the policy rules into presets" })).toBeVisible();
    // Cells too narrow for their value truncate it and keep the full value on hover.
    await expect(canvas.getByTitle("sub_issues.parent_issue_added")).toHaveTextContent("sub_issues.parent_issue_added");
    await expect(canvas.getByTitle("pull_request_review_comment.created")).toBeVisible();
    await expect(canvas.getAllByTitle("example/typescript-ai-policy")).toHaveLength(2);
    await expect(canvas.getByText("typescript-ai-policy · sub_issues.parent_issue_added")).toBeInTheDocument();
  },
};

export const Filtering: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const page = within(canvasElement.ownerDocument.body);
    await canvas.findByRole("button", { name: "#42 Dashboard shows stale events" });
    await userEvent.click(canvas.getByRole("combobox", { name: "Repository" }));
    await userEvent.click(await page.findByRole("option", { name: "example/status-page" }));
    await waitFor(() => expect(canvas.getAllByRole("row")).toHaveLength(3));
    await userEvent.click(canvas.getByRole("combobox", { name: "Event" }));
    await userEvent.click(await page.findByRole("option", { name: "issues" }));
    await waitFor(() => expect(canvas.getAllByRole("row")).toHaveLength(2));
    await userEvent.click(canvas.getByRole("combobox", { name: "Action" }));
    await userEvent.click(await page.findByRole("option", { name: "opened" }));
    await expect(await canvas.findByText("No events match these filters")).toBeVisible();
  },
};

export const PayloadOpen: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(await canvas.findByRole("button", { name: "#42 Dashboard shows stale events" }));
    const page = within(canvasElement.ownerDocument.body);
    await expect((await page.findByLabelText("Payload")).textContent).toContain('"number": 42');
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(page.queryByLabelText("Payload")).not.toBeInTheDocument());
  },
};

export const OlderEvents: Story = {
  args: { client: factory_client({ pageSize: 3 }) },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const older = await canvas.findByRole("button", { name: "Show older events" });
    await expect(canvas.getAllByRole("row")).toHaveLength(4);
    await userEvent.click(older);
    await waitFor(() => expect(canvas.getAllByRole("row")).toHaveLength(7));
  },
};

export const Disconnected: Story = {
  args: { client: factory_client({ events: [], isConnected: false, isCaughtUp: false }) },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findByText(/The event stream is not reachable yet/)).toBeVisible();
    await expect(canvas.getByText("No events yet")).toBeVisible();
  },
};

export const LoadingStoredEvents: Story = {
  args: { client: factory_client({ isCaughtUp: false }) },
  play: async ({ canvasElement }) => {
    await expect(await within(canvasElement).findByText("Loading stored events: 8 so far.")).toBeVisible();
  },
};

export const Failed: Story = {
  args: { client: factory_client({ failures: { "events.list": "Internal server error" } }) },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findByText("Could not load events")).toBeVisible();
    await expect(canvas.getByText("Internal server error")).toBeVisible();
    await expect(canvas.queryByText("No events yet")).not.toBeInTheDocument();
  },
};
