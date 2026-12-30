import { expect, it } from "bun:test";
import { createRidgelineScene } from "../createRidgelineScene";
import { factory_visualEvent } from "./fixtures";
import { createRecordingPaint, createSeededRandom } from "./helpers";

function run(scene: ReturnType<typeof createRidgelineScene>, seconds: number): void {
  for (let elapsed = 0; elapsed < seconds; elapsed += 1 / 30) scene.step(1 / 30);
}

it("draws unlabelled lines until events arrive, then labels the lines of the most recently active repositories", () => {
  const scene = createRidgelineScene(createSeededRandom());
  const recording = createRecordingPaint();
  scene.resize(800, 480);
  scene.draw(recording.paint);
  expect(recording.texts).toEqual([]);
  expect(recording.count("stroke")).toBeGreaterThanOrEqual(34);
  recording.reset();
  scene.add(factory_visualEvent({ repository: "example/field-notes" }));
  scene.add(factory_visualEvent({ repository: "example/a-very-long-repository-name" }));
  scene.draw(recording.paint);
  expect(recording.texts).toContain("field-notes");
  expect(recording.texts.some((text) => text.endsWith("…"))).toBe(true);
  expect(recording.count("stroke")).toBeGreaterThanOrEqual(34);
});

it("rolls uncoloured swells along the unlabelled lines while no events arrive", () => {
  const scene = createRidgelineScene(createSeededRandom());
  const recording = createRecordingPaint();
  scene.resize(800, 480);
  // Each line's stroke is one path of 150 points; its baseline sits a fixed gap below the previous one's.
  const highestRise = () =>
    Math.max(
      ...recording.paths
        .filter((path) => path.length === 150)
        .map((path, index) => 10 + ((index + 1) * (480 - 26)) / 34 - Math.min(...path)),
    );
  scene.draw(recording.paint);
  expect(highestRise()).toBeLessThan(3);
  recording.reset();
  run(scene, 8);
  scene.draw(recording.paint);
  expect(highestRise()).toBeGreaterThan(6);
  expect([...new Set(recording.strokeStyles)]).toEqual(["rgba(235, 238, 255, 0.85)"]);
  expect(recording.texts).toEqual([]);
});

it("raises a peak in the event's colour that scrolls away", () => {
  const scene = createRidgelineScene(createSeededRandom());
  const recording = createRecordingPaint();
  scene.resize(800, 480);
  scene.add(factory_visualEvent({ color: "#f472b6" }));
  scene.add(factory_visualEvent({ color: "#fde047", isRelease: true, repository: "example/shadcn" }));
  scene.add(factory_visualEvent({ color: "#34d399", isMinor: true, repository: "example/status-page" }));
  run(scene, 1);
  scene.draw(recording.paint);
  expect(recording.strokeStyles).toContain("#f472b6");
  expect(recording.strokeStyles).toContain("#fde047");
  recording.reset();
  run(scene, 8);
  scene.draw(recording.paint);
  expect(recording.strokeStyles).not.toContain("#f472b6");
});

it("gives a newcomer the least recently active line once all are taken", () => {
  const scene = createRidgelineScene(createSeededRandom());
  const recording = createRecordingPaint();
  scene.resize(800, 480);
  for (let index = 0; index < 35; index++) scene.add(factory_visualEvent({ repository: `owner/repo-${index}` }));
  scene.draw(recording.paint);
  expect(recording.texts).not.toContain("repo-0");
  expect(recording.texts).toContain("repo-34");
});

it("skips labels on narrow screens and survives a long pause", () => {
  const scene = createRidgelineScene(createSeededRandom());
  const recording = createRecordingPaint();
  scene.resize(400, 300);
  scene.add(factory_visualEvent({}));
  scene.step(60);
  scene.draw(recording.paint);
  expect(recording.texts).toEqual([]);
});
