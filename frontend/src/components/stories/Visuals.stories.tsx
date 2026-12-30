import type { Meta, StoryObj } from "@storybook/react";
import { expect, userEvent, waitFor, within } from "storybook/test";
import { Visuals } from "../Visuals";
import { factory_client, fixture_sceneEvents } from "./fixtures";

const meta: Meta<typeof Visuals> = {
  component: Visuals,
  title: "github-webhook-relay/frontend/src/components/Visuals",
  args: { client: factory_client(), intervalMs: 50, mode: "ridgeline" },
  parameters: { layout: "fullscreen" },
};
export default meta;
type Story = StoryObj<typeof Visuals>;

// A scene never draws the stored history, so each mode's plain story shows its idle look: the stored events stay in
// the fixture client, but only the `...Live` stories, whose client keeps producing new events, animate any.

export const Ridgeline: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole("img", { name: "Ridgeline of live GitHub events" })).toBeVisible();
    await expect(canvas.getByText("Every line a repository")).toBeVisible();
    await expect(canvas.getByRole("button", { name: "Ridgeline" })).toHaveAttribute("aria-pressed", "true");
  },
};

export const FlowField: Story = {
  args: { mode: "flow" },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole("img", { name: "Flow field of live GitHub events" })).toBeVisible();
    await expect(canvas.getByText("Every event a current")).toBeVisible();
  },
};

export const Skyline: Story = {
  args: { mode: "skyline" },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole("img", { name: "Skyline of live GitHub events" })).toBeVisible();
    await expect(canvas.getByText("Every building a repository")).toBeVisible();
  },
};

export const RidgelineLive: Story = {
  args: { client: factory_client({ events: fixture_sceneEvents, arrivalsPerPoll: 5 }), intervalMs: 2000 },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole("img", { name: "Ridgeline of live GitHub events" })).toBeVisible();
  },
};

export const FlowFieldLive: Story = {
  args: { mode: "flow", client: factory_client({ events: fixture_sceneEvents, arrivalsPerPoll: 5 }), intervalMs: 2000 },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole("img", { name: "Flow field of live GitHub events" })).toBeVisible();
  },
};

export const SkylineLive: Story = {
  args: {
    mode: "skyline",
    client: factory_client({ events: fixture_sceneEvents, arrivalsPerPoll: 5 }),
    intervalMs: 2000,
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole("img", { name: "Skyline of live GitHub events" })).toBeVisible();
  },
};

export const CloudChamber: Story = {
  args: { mode: "chamber", client: factory_client({ events: fixture_sceneEvents }), intervalMs: 2000 },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const stage = canvas.getByRole("img", { name: "Cloud chamber of live GitHub events" });
    await expect(stage).toBeVisible();
    await expect(canvas.getByText("Every event a particle track")).toBeVisible();
    await expect(canvas.getByRole("button", { name: "Cloud chamber" })).toHaveAttribute("aria-pressed", "true");
    // The scene's code loads on demand, then mounts its own canvas into the stage.
    await waitFor(() => expect(stage.querySelector("canvas")).toBeVisible(), { timeout: 10_000 });
    await expect(canvas.queryByText("This browser cannot draw the visualisation.")).toBeNull();
  },
};

export const CloudChamberLive: Story = {
  args: {
    mode: "chamber",
    client: factory_client({ events: fixture_sceneEvents, arrivalsPerPoll: 5 }),
    intervalMs: 2000,
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const stage = canvas.getByRole("img", { name: "Cloud chamber of live GitHub events" });
    await waitFor(() => expect(stage.querySelector("canvas")).toBeVisible(), { timeout: 10_000 });
    await expect(canvas.queryByText("This browser cannot draw the visualisation.")).toBeNull();
  },
};

export const FerrofluidOrb: Story = {
  args: { mode: "orb", client: factory_client({ events: fixture_sceneEvents }), intervalMs: 2000 },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const stage = canvas.getByRole("img", { name: "Ferrofluid orb of live GitHub events" });
    await expect(stage).toBeVisible();
    await expect(canvas.getByText("Every event a pull on the fluid")).toBeVisible();
    await expect(canvas.getByRole("button", { name: "Ferrofluid orb" })).toHaveAttribute("aria-pressed", "true");
    // The scene's code loads on demand, then mounts its own canvas into the stage.
    await waitFor(() => expect(stage.querySelector("canvas")).toBeVisible(), { timeout: 10_000 });
    await expect(canvas.queryByText("This browser cannot draw the visualisation.")).toBeNull();
  },
};

export const FerrofluidOrbLive: Story = {
  args: {
    mode: "orb",
    client: factory_client({ events: fixture_sceneEvents, arrivalsPerPoll: 5 }),
    intervalMs: 2000,
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const stage = canvas.getByRole("img", { name: "Ferrofluid orb of live GitHub events" });
    await waitFor(() => expect(stage.querySelector("canvas")).toBeVisible(), { timeout: 10_000 });
    await expect(canvas.queryByText("This browser cannot draw the visualisation.")).toBeNull();
  },
};

export const OpticalBench: Story = {
  args: { mode: "optics", client: factory_client({ events: fixture_sceneEvents }), intervalMs: 2000 },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const stage = canvas.getByRole("img", { name: "Optical bench of live GitHub events" });
    await expect(stage).toBeVisible();
    await expect(canvas.getByText("Every event a beam of light")).toBeVisible();
    await expect(canvas.getByRole("button", { name: "Optical bench" })).toHaveAttribute("aria-pressed", "true");
    // The scene's code loads on demand, then mounts its own canvas into the stage.
    await waitFor(() => expect(stage.querySelector("canvas")).toBeVisible(), { timeout: 10_000 });
    await expect(canvas.queryByText("This browser cannot draw the visualisation.")).toBeNull();
  },
};

export const OpticalBenchLive: Story = {
  args: {
    mode: "optics",
    client: factory_client({ events: fixture_sceneEvents, arrivalsPerPoll: 5 }),
    intervalMs: 2000,
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const stage = canvas.getByRole("img", { name: "Optical bench of live GitHub events" });
    await waitFor(() => expect(stage.querySelector("canvas")).toBeVisible(), { timeout: 10_000 });
    await expect(canvas.queryByText("This browser cannot draw the visualisation.")).toBeNull();
  },
};

export const CrystalBed: Story = {
  args: { mode: "crystal", client: factory_client({ events: fixture_sceneEvents }), intervalMs: 2000 },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const stage = canvas.getByRole("img", { name: "Crystal bed of live GitHub events" });
    await expect(stage).toBeVisible();
    await expect(canvas.getByText("Every event grows a crystal")).toBeVisible();
    await expect(canvas.getByRole("button", { name: "Crystal bed" })).toHaveAttribute("aria-pressed", "true");
    // The scene's code loads on demand, then mounts its own canvas into the stage.
    await waitFor(() => expect(stage.querySelector("canvas")).toBeVisible(), { timeout: 10_000 });
    await expect(canvas.queryByText("This browser cannot draw the visualisation.")).toBeNull();
  },
};

export const CrystalBedLive: Story = {
  args: {
    mode: "crystal",
    client: factory_client({ events: fixture_sceneEvents, arrivalsPerPoll: 5 }),
    intervalMs: 2000,
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const stage = canvas.getByRole("img", { name: "Crystal bed of live GitHub events" });
    await waitFor(() => expect(stage.querySelector("canvas")).toBeVisible(), { timeout: 10_000 });
    await expect(canvas.queryByText("This browser cannot draw the visualisation.")).toBeNull();
  },
};

export const FlipDotWall: Story = {
  args: { mode: "flipdot", client: factory_client({ events: fixture_sceneEvents }), intervalMs: 2000 },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const stage = canvas.getByRole("img", { name: "Flip-dot wall of live GitHub events" });
    await expect(stage).toBeVisible();
    await expect(canvas.getByText("Every event a wave of flipping discs")).toBeVisible();
    await expect(canvas.getByRole("button", { name: "Flip-dot wall" })).toHaveAttribute("aria-pressed", "true");
    // The scene's code and three.js load on demand, then the scene mounts its own canvas into the stage.
    await waitFor(() => expect(stage.querySelector("canvas")).toBeVisible(), { timeout: 10_000 });
    await expect(canvas.queryByText("This browser cannot draw the visualisation.")).toBeNull();
  },
};

export const FlipDotWallLive: Story = {
  args: {
    mode: "flipdot",
    client: factory_client({ events: fixture_sceneEvents, arrivalsPerPoll: 5 }),
    intervalMs: 2000,
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const stage = canvas.getByRole("img", { name: "Flip-dot wall of live GitHub events" });
    await waitFor(() => expect(stage.querySelector("canvas")).toBeVisible(), { timeout: 10_000 });
    await expect(canvas.queryByText("This browser cannot draw the visualisation.")).toBeNull();
  },
};

export const Switching: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByRole("button", { name: "Skyline" }));
    await waitFor(() => expect(window.location.hash).toBe("#/visuals/skyline"));
    await userEvent.click(canvas.getByRole("button", { name: "Flow field" }));
    await waitFor(() => expect(window.location.hash).toBe("#/visuals/flow"));
    await userEvent.click(canvas.getByRole("button", { name: "Cloud chamber" }));
    await waitFor(() => expect(window.location.hash).toBe("#/visuals/chamber"));
    await userEvent.click(canvas.getByRole("button", { name: "Optical bench" }));
    await waitFor(() => expect(window.location.hash).toBe("#/visuals/optics"));
  },
};
