import assert from "node:assert";
import { afterAll, afterEach, beforeAll, expect, it, mock, spyOn } from "bun:test";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import { composeStories } from "@storybook/react";
import { Visuals } from "../components/Visuals";
import * as stories from "../components/stories/Visuals.stories";
import { createEventClient, createEventSource } from "../hooks/__tests__/helpers";
import { factory_pushEvent } from "./fixtures";
import { createRecordingPaint, createSeededRandom, createStubScene } from "../visuals/__tests__/helpers";
import type { VisualMode } from "../visuals/types";

// The mounted-scene stories need WebGL2, which only the Storybook browser tests have.
const {
  CloudChamber,
  CloudChamberLive,
  FerrofluidOrb,
  FerrofluidOrbLive,
  OpticalBench,
  OpticalBenchLive,
  CrystalBed,
  CrystalBedLive,
  FlipDotWall,
  FlipDotWallLive,
  ...canvasStories
} = composeStories(stories);
// happy-dom lays nothing out, so give canvases the size a browser would.
const sized = ["clientWidth", "clientHeight"] as const;
beforeAll(() => {
  for (const [property, size] of [
    [sized[0], 800],
    [sized[1], 480],
  ] as const)
    Object.defineProperty(HTMLCanvasElement.prototype, property, { configurable: true, get: () => size });
});
afterAll(() => {
  for (const property of sized) Reflect.deleteProperty(HTMLCanvasElement.prototype, property);
});
afterEach(() => {
  cleanup();
  mock.restore();
  window.location.hash = "";
});

const pause = (milliseconds: number) => new Promise((resolve) => setTimeout(resolve, milliseconds));

it.each(Object.entries(canvasStories))("Visuals: %s", async (_name, Story) => {
  const view = render(<Story />);
  await Story.play?.({ canvasElement: view.container });
});

it("draws each canvas scene and stops when closed", async () => {
  const recording = createRecordingPaint();
  const random = createSeededRandom();
  const getPaint = recording.source;
  const client = canvasStories.Ridgeline.args.client;
  assert(client);
  const view = render(<Visuals client={client} mode="ridgeline" intervalMs={20} getPaint={getPaint} random={random} />);
  await waitFor(() => expect(recording.count("stroke")).toBeGreaterThanOrEqual(34));
  expect(recording.count("setTransform")).toBeGreaterThanOrEqual(1);
  expect(recording.canvases[0]?.getAttribute("aria-label")).toBe("Ridgeline of live GitHub events");
  view.rerender(<Visuals client={client} mode="flow" intervalMs={20} getPaint={getPaint} random={random} />);
  await waitFor(() => expect(recording.strokeStyles).toContain("#6d7fd6"));
  view.rerender(<Visuals client={client} mode="skyline" intervalMs={20} getPaint={getPaint} random={random} />);
  await waitFor(() => expect(recording.fillStyles).toContain("#07071a"));
  recording.reset();
  await waitFor(() => expect(recording.fillStyles).toContain("#07071a"));
  view.unmount();
  const drawn = recording.count("fillRect");
  await pause(60);
  expect(recording.count("fillRect")).toBe(drawn);
});

it("draws on a canvas scene only the events that arrive after it opened", async () => {
  const source = createEventSource([factory_pushEvent(1, "stored-repo"), factory_pushEvent(2, "stored-repo")]);
  const client = createEventClient(source);
  const recording = createRecordingPaint();
  const random = createSeededRandom();
  const stub = createStubScene();
  const loadScene = async () => stub.mount;
  const visuals = (mode: VisualMode) => (
    <Visuals
      client={client}
      mode={mode}
      intervalMs={20}
      getPaint={recording.source}
      random={random}
      loadScene={loadScene}
    />
  );
  const view = render(visuals("ridgeline"));
  // Polls after the stored history: the lines stay unlabelled, since history is never drawn.
  await waitFor(() => expect(source.requests.length).toBeGreaterThanOrEqual(4));
  expect(recording.texts).toEqual([]);
  source.events.push(factory_pushEvent(3, "fresh-repo"));
  await waitFor(() => expect(recording.texts).toContain("fresh-repo"));
  expect(recording.texts).not.toContain("stored-repo");

  // Events polled while a mounted scene is open go to that scene and never reach a canvas scene opened later.
  view.rerender(visuals("chamber"));
  await waitFor(() => expect(stub.containers).toHaveLength(1));
  source.events.push(factory_pushEvent(4, "away-repo"));
  await waitFor(() => expect(stub.events.map((event) => event.sequence)).toEqual([4]));
  view.rerender(visuals("ridgeline"));
  const polls = source.requests.length;
  await waitFor(() => expect(source.requests.length).toBeGreaterThanOrEqual(polls + 3));
  recording.reset();
  await waitFor(() => expect(recording.count("stroke")).toBeGreaterThanOrEqual(34));
  expect(recording.texts).toEqual([]);
  view.unmount();
});

it("mounts a scene in its stage, feeds it only new events, paced, and replays nothing when it reopens", async () => {
  const source = createEventSource([factory_pushEvent(1), factory_pushEvent(2), factory_pushEvent(3)]);
  const client = createEventClient(source);
  const stub = createStubScene();
  const loadScene = async () => stub.mount;
  const random = createSeededRandom();
  const sequences = (from: number) => stub.events.slice(from).map((event) => event.sequence);
  const gap = (index: number) => Number(stub.times[index + 1]) - Number(stub.times[index]);
  const visuals = (mode: VisualMode) => (
    <Visuals client={client} mode={mode} intervalMs={300} random={random} loadScene={loadScene} />
  );
  const view = render(visuals("chamber"));
  const stage = screen.getByRole("img", { name: "Cloud chamber of live GitHub events" });
  await waitFor(() => expect(stub.containers).toHaveLength(1));
  // Compared as a boolean: a failing match would print the whole DOM element.
  expect(stub.containers[0] === stage).toBe(true);
  expect(stub.options).toEqual([{ reducedMotion: false, random }]);
  expect(stage.querySelector("canvas")).not.toBeNull();
  // Polls after the stored history deliver nothing until a new event arrives.
  await waitFor(() => expect(source.requests.length).toBeGreaterThanOrEqual(3));
  expect(stub.events).toEqual([]);
  // Two new events are spread over the 300 ms until the next poll, so they land well apart.
  source.events.push(factory_pushEvent(4), factory_pushEvent(5));
  await waitFor(() => expect(sequences(0)).toEqual([4, 5]));
  expect(gap(0)).toBeGreaterThanOrEqual(45);

  view.rerender(visuals("flow"));
  expect(stub.disposals).toBe(1);
  expect(screen.getByRole("img", { name: "Flow field of live GitHub events" }).tagName).toBe("CANVAS");
  // An event polled while another scene is open is never delivered to the scene that reopens.
  source.events.push(factory_pushEvent(6));
  await waitFor(() => expect(source.requests.at(-1)).toBe(6));
  view.rerender(visuals("chamber"));
  await waitFor(() => expect(stub.containers).toHaveLength(2));
  const polls = source.requests.length;
  await waitFor(() => expect(source.requests.length).toBeGreaterThanOrEqual(polls + 2));
  expect(sequences(2)).toEqual([]);
  source.events.push(factory_pushEvent(7), factory_pushEvent(8));
  await waitFor(() => expect(sequences(2)).toEqual([7, 8]));
  expect(gap(2)).toBeGreaterThanOrEqual(45);
  view.unmount();
  expect(stub.disposals).toBe(2);
}, 10_000);

const streamRows = () => within(screen.getByRole("list", { name: "Latest events" })).queryAllByRole("listitem");
/** Each stream row's full description: subject, repository and title. */
const streamTitles = () => streamRows().map((row) => row.title);

it("lists each event in the stream as the mounted scene receives it, not when its poll returns", async () => {
  const source = createEventSource([factory_pushEvent(1)]);
  const client = createEventClient(source);
  const stub = createStubScene();
  const loadScene = async () => stub.mount;
  const random = createSeededRandom();
  const sequences = () => stub.events.map((event) => event.sequence);
  const visuals = (mode: VisualMode) => (
    <Visuals client={client} mode={mode} intervalMs={400} random={random} loadScene={loadScene} />
  );
  const view = render(visuals("chamber"));
  await waitFor(() => expect(stub.containers).toHaveLength(1));
  await waitFor(() => expect(source.requests.length).toBeGreaterThanOrEqual(2));
  expect(streamRows()).toEqual([]);
  // One poll returns both events; the scene receives them 200 ms apart, and the stream lists each one with it.
  source.events.push(factory_pushEvent(2, "repo-a"), factory_pushEvent(3, "repo-b"));
  await waitFor(
    () => {
      expect(sequences()).toEqual([2]);
      expect(streamTitles()).toEqual(["push.none in example/repo-a: Event 2"]);
    },
    { timeout: 3000, interval: 10 },
  );
  await waitFor(() => {
    expect(sequences()).toEqual([2, 3]);
    expect(streamTitles()).toEqual(["push.none in example/repo-b: Event 3", "push.none in example/repo-a: Event 2"]);
  });

  // Another scene starts an empty stream, and the stream follows only that scene, so each event is listed once.
  view.rerender(visuals("flipdot"));
  await waitFor(() => expect(stub.containers).toHaveLength(2));
  expect(streamRows()).toEqual([]);
  source.events.push(factory_pushEvent(4, "repo-c"));
  await waitFor(() => expect(sequences()).toEqual([2, 3, 4]), { timeout: 3000 });
  await pause(50);
  expect(streamRows().map((row) => row.textContent)).toEqual(["push.noneexample/repo-cEvent 4"]);
  view.unmount();
}, 10_000);

it("lists each event in the stream as the canvas scene draws it, and empties when the scene changes", async () => {
  const source = createEventSource([factory_pushEvent(1)]);
  const client = createEventClient(source);
  const recording = createRecordingPaint();
  const random = createSeededRandom();
  const visuals = (mode: VisualMode) => (
    <Visuals client={client} mode={mode} intervalMs={20} getPaint={recording.source} random={random} />
  );
  const view = render(visuals("ridgeline"));
  await waitFor(() => expect(source.requests.length).toBeGreaterThanOrEqual(2));
  expect(streamRows()).toEqual([]);
  source.events.push(factory_pushEvent(2, "fresh-repo"));
  await waitFor(() => expect(streamTitles()).toEqual(["push.none in example/fresh-repo: Event 2"]));
  expect(recording.texts).toContain("fresh-repo");
  view.rerender(visuals("flow"));
  expect(streamRows()).toEqual([]);
  view.unmount();
});

it("switches from one mounted scene to another, disposing the first and mounting the second in its own stage", async () => {
  const stub = createStubScene();
  const loadScene = async () => stub.mount;
  const client = CloudChamber.args.client;
  assert(client);
  const visuals = (mode: VisualMode) => <Visuals client={client} mode={mode} intervalMs={20} loadScene={loadScene} />;
  const view = render(visuals("chamber"));
  await waitFor(() => expect(stub.containers).toHaveLength(1));
  view.rerender(visuals("flipdot"));
  await waitFor(() => expect(stub.containers).toHaveLength(2));
  expect(stub.disposals).toBe(1);
  const stage = screen.getByRole("img", { name: "Flip-dot wall of live GitHub events" });
  expect(stub.containers[1] === stage).toBe(true);
  expect(stub.containers[0] === stage).toBe(false);
  expect(screen.queryByRole("img", { name: "Cloud chamber of live GitHub events" })).toBeNull();
  view.unmount();
  expect(stub.disposals).toBe(2);
});

it("scrolls the chosen scene's option into view, since the switcher scrolls sideways on narrow screens", async () => {
  const scroll = spyOn(Element.prototype, "scrollIntoView");
  const stub = createStubScene();
  const loadScene = async () => stub.mount;
  const client = CloudChamber.args.client;
  assert(client);
  const visuals = (mode: VisualMode) => <Visuals client={client} mode={mode} intervalMs={20} loadScene={loadScene} />;
  const view = render(visuals("optics"));
  expect(scroll.mock.contexts.at(-1) === screen.getByRole("button", { name: "Optical bench" })).toBe(true);
  expect(scroll.mock.calls.at(-1)).toEqual([{ block: "nearest", inline: "nearest" }]);
  view.rerender(visuals("ridgeline"));
  expect(scroll.mock.contexts.at(-1) === screen.getByRole("button", { name: "Ridgeline" })).toBe(true);
  scroll.mockRestore();
});

it("shows that a mounted scene is loading until it mounts", async () => {
  const stub = createStubScene();
  const code = Promise.withResolvers<typeof stub.mount>();
  const loadScene = () => code.promise;
  const client = CloudChamber.args.client;
  assert(client);
  render(<Visuals client={client} mode="chamber" intervalMs={20} loadScene={loadScene} />);
  expect(screen.getByRole("status", { name: "Loading" })).toBeTruthy();
  code.resolve(stub.mount);
  await waitFor(() => expect(stub.containers).toHaveLength(1));
  await waitFor(() => expect(screen.queryByRole("status", { name: "Loading" })).toBeNull());
});

it("says the visualisation cannot be drawn when a scene fails to mount, and recovers when it mounts", async () => {
  const stub = createStubScene();
  stub.isBroken = true;
  const loadScene = async () => stub.mount;
  const client = CloudChamber.args.client;
  assert(client);
  const visuals = (mode: VisualMode) => <Visuals client={client} mode={mode} intervalMs={20} loadScene={loadScene} />;
  const view = render(visuals("chamber"));
  expect(await screen.findByText("This browser cannot draw the visualisation.")).toBeTruthy();
  view.rerender(visuals("skyline"));
  stub.isBroken = false;
  view.rerender(visuals("chamber"));
  await waitFor(() => expect(stub.containers).toHaveLength(1));
  await waitFor(() => expect(screen.queryByText("This browser cannot draw the visualisation.")).toBeNull());
});

it.each(
  Object.entries({
    CloudChamber,
    CloudChamberLive,
    FerrofluidOrb,
    FerrofluidOrbLive,
    OpticalBench,
    OpticalBenchLive,
    CrystalBed,
    CrystalBedLive,
    FlipDotWall,
    FlipDotWallLive,
  }),
)("%s loads its real scene on demand, which reports a browser without WebGL2", async (_name, Story) => {
  // happy-dom has no WebGL2: the scene's request for a context shows its code loaded and tried to draw.
  const getContext = spyOn(HTMLCanvasElement.prototype, "getContext");
  const view = render(<Story />);
  const stage = screen.getByRole("img", { name: /of live GitHub events$/ });
  expect(await screen.findByText("This browser cannot draw the visualisation.", {}, { timeout: 5000 })).toBeTruthy();
  expect(getContext.mock.calls.map(([contextId]) => contextId)).toContain("webgl2");
  expect(stage.querySelector("canvas")).toBeNull();
  view.unmount();
});
