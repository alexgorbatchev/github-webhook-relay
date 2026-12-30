import { clearAllMocks } from "storybook/test";
import { afterEach, beforeEach, expect, it } from "bun:test";
import { cleanup, render, screen, within } from "@testing-library/react";
import { composeStories } from "@storybook/react";
import * as stories from "../components/stories/App.stories";

// The live Visuals stories wait for a WebGL2 scene to receive events, which only the Storybook browser tests have.
const { VisualsLive, VisualsQuiet, ...composed } = composeStories(stories);
beforeEach(clearAllMocks);
afterEach(() => {
  cleanup();
  window.location.hash = "";
});

it.each(Object.entries(composed))("App: %s", async (_name, Story) => {
  const view = render(<Story />);
  await Story.play?.({ canvasElement: view.container });
});

it.each(Object.entries({ VisualsLive, VisualsQuiet }))(
  "App: %s lists no events while its scene cannot be drawn",
  async (_name, Story) => {
    render(<Story />);
    expect(await screen.findByText("This browser cannot draw the visualisation.", {}, { timeout: 5000 })).toBeTruthy();
    const stream = screen.getByTestId("EventStream");
    expect(within(stream).queryAllByRole("listitem")).toEqual([]);
  },
);
