import type { Meta, StoryObj } from "@storybook/react";
import { expect, userEvent, waitFor, within } from "storybook/test";
import { App } from "../App";
import { factory_client, fixture_now, fixture_sceneEvents } from "./fixtures";
import { withHash, withQueryClient } from "./helpers";

const meta: Meta<typeof App> = {
  component: App,
  title: "github-webhook-relay/frontend/src/components/App",
  decorators: [withQueryClient],
  args: { now: () => fixture_now },
  parameters: { layout: "fullscreen" },
};
export default meta;
type Story = StoryObj<typeof App>;

export const Feed: Story = {
  args: { client: factory_client() },
  decorators: [withHash("#/")],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole("heading", { name: "GitHub Webhook Relay" })).toBeVisible();
    await expect(canvas.getByRole("tab", { name: "Feed" })).toHaveAttribute("aria-selected", "true");
    await expect(await canvas.findByRole("button", { name: "#42 Dashboard shows stale events" })).toBeVisible();
  },
};

export const Subscribers: Story = {
  args: { client: factory_client() },
  decorators: [withHash("#/subscribers")],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole("tab", { name: "Subscribers" })).toHaveAttribute("aria-selected", "true");
    await expect(await canvas.findByText("issue-triage")).toBeVisible();
  },
};

export const Stream: Story = {
  args: { client: factory_client() },
  decorators: [withHash("#/stream")],
  play: async ({ canvasElement }) => {
    await expect(await within(canvasElement).findByText("Events stored")).toBeVisible();
  },
};

export const VisualsView: Story = {
  args: { client: factory_client() },
  decorators: [withHash("#/visuals/flow")],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole("tab", { name: "Visuals" })).toHaveAttribute("aria-selected", "true");
    await expect(canvas.getByRole("img", { name: "Flow field of live GitHub events" })).toBeVisible();
  },
};

/** The Visuals tab on a busy stream: the event stream fills to its limit below the scene. */
export const VisualsLive: Story = {
  args: { client: factory_client({ events: fixture_sceneEvents, arrivalsPerPoll: 3 }) },
  decorators: [withHash("#/visuals/chamber")],
  play: async ({ canvasElement }) => {
    const stream = await within(canvasElement).findByTestId("EventStream", {}, { timeout: 10_000 });
    await waitFor(() => expect(within(stream).getAllByRole("listitem")).toHaveLength(4), { timeout: 15_000 });
    // The list runs under the scene, never over it.
    const stage = within(canvasElement).getByRole("img", { name: "Cloud chamber of live GitHub events" });
    await expect(stream.getBoundingClientRect().top).toBeGreaterThanOrEqual(stage.getBoundingClientRect().bottom);
  },
};

/** The Visuals tab at real traffic's pace, an event every ten seconds: the stream holds an entry or two. */
export const VisualsQuiet: Story = {
  args: { client: factory_client({ events: fixture_sceneEvents, arrivalsPerPoll: 1, arrivalsEvery: 5 }) },
  decorators: [withHash("#/visuals/chamber")],
  play: async ({ canvasElement }) => {
    const stream = await within(canvasElement).findByTestId("EventStream", {}, { timeout: 10_000 });
    await expect(await within(stream).findByRole("listitem", {}, { timeout: 10_000 })).toBeVisible();
  },
};

export const SwitchingViews: Story = {
  args: { client: factory_client() },
  decorators: [withHash("#/")],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(await canvas.findByRole("tab", { name: "Subscribers" }));
    await waitFor(() => expect(window.location.hash).toBe("#/subscribers"));
    await expect(await canvas.findByText("deploy-bot")).toBeVisible();
    await userEvent.click(canvas.getByRole("tab", { name: "Stream" }));
    await waitFor(() => expect(window.location.hash).toBe("#/stream"));
    await userEvent.click(canvas.getByRole("tab", { name: "Feed" }));
    await waitFor(() => expect(window.location.hash).toBe("#/"));
  },
};
