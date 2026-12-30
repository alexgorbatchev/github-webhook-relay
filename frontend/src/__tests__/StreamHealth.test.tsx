import { clearAllMocks } from "storybook/test";
import { afterEach, beforeEach, it } from "bun:test";
import { cleanup, render } from "@testing-library/react";
import { composeStories } from "@storybook/react";
import * as stories from "../components/stories/StreamHealth.stories";

const composed = composeStories(stories);
beforeEach(clearAllMocks);
afterEach(() => {
  cleanup();
  window.location.hash = "";
});

it.each(Object.entries(composed))("StreamHealth: %s", async (_name, Story) => {
  const view = render(<Story />);
  await Story.play?.({ canvasElement: view.container });
});
