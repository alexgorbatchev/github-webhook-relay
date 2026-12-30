import { afterEach, expect, it, jest, setSystemTime } from "bun:test";
import { act, cleanup, render, screen, within } from "@testing-library/react";
import { composeStories } from "@storybook/react";
import { EventStream } from "../components/EventStream";
import * as stories from "../components/stories/EventStream.stories";
import { createEventLog } from "../visuals/createEventLog";
import { toSceneEvent } from "../visuals/toSceneEvent";
import { factory_pushEvent } from "./fixtures";

afterEach(() => {
  cleanup();
  jest.useRealTimers();
  setSystemTime();
});

it.each(Object.entries(composeStories(stories)))("EventStream: %s", async (_name, Story) => {
  const view = render(<Story />);
  await Story.play?.({ canvasElement: view.container });
});

const rows = () => within(screen.getByRole("list", { name: "Latest events" })).queryAllByRole("listitem");
/** Each row's visibility, top first. */
const opacities = () => rows().map((row) => Number(getComputedStyle(row).opacity));

it("fades each entry as it ages, newest on top, and removes it once it has faded", () => {
  jest.useFakeTimers();
  // A time between two of the fade's half-second steps, so the steps cannot line up by chance.
  setSystemTime(Date.parse("2026-11-22T18:00:00.250Z"));
  const log = createEventLog();
  render(<EventStream log={log} />);
  expect(rows()).toEqual([]);
  act(() => log.add(toSceneEvent(factory_pushEvent(1, "first-repo"))));
  expect(opacities()).toEqual([1]);
  act(() => jest.advanceTimersByTime(22_500));
  act(() => log.add(toSceneEvent(factory_pushEvent(2, "second-repo"))));
  expect(rows().map((row) => row.title)).toEqual([
    "push.none in example/second-repo: Event 2",
    "push.none in example/first-repo: Event 1",
  ]);
  // Halfway through its fade, and one place down, the first entry is at 0.88 of half.
  act(() => jest.advanceTimersByTime(15_000));
  expect(opacities().map((opacity) => Math.round(opacity * 100))).toEqual([100, 44]);
  act(() => jest.advanceTimersByTime(22_500));
  expect(rows()).toHaveLength(1);
  act(() => jest.advanceTimersByTime(22_500));
  expect(rows()).toEqual([]);
});

it("empties when the scene changes and the log is cleared", () => {
  const log = createEventLog();
  render(<EventStream log={log} />);
  act(() => log.add(toSceneEvent(factory_pushEvent(1))));
  expect(rows()).toHaveLength(1);
  act(() => log.clear());
  expect(rows()).toEqual([]);
});
