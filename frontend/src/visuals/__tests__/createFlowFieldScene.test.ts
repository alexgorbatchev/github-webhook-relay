import { expect, it } from "bun:test";
import { createFlowFieldScene } from "../createFlowFieldScene";
import { factory_visualEvent } from "./fixtures";
import { createRecordingPaint, createSeededRandom } from "./helpers";

function run(scene: ReturnType<typeof createFlowFieldScene>, seconds: number): void {
  for (let elapsed = 0; elapsed < seconds; elapsed += 1 / 30) scene.step(1 / 30);
}

it("starts dark, then lets streaks fade instead of clearing", () => {
  const scene = createFlowFieldScene(createSeededRandom());
  const recording = createRecordingPaint();
  scene.resize(300, 200);
  scene.draw(recording.paint);
  scene.draw(recording.paint);
  expect(recording.fillStyles.slice(0, 2)).toEqual(["#05060f", "rgba(5, 6, 15, 0.06)"]);
  expect(recording.count("stroke")).toBe(2 * 390);
});

it("releases a stream of the event's colour from its repository's edge", () => {
  const scene = createFlowFieldScene(createSeededRandom());
  const recording = createRecordingPaint();
  scene.resize(300, 200);
  scene.add(factory_visualEvent({ color: "#f472b6" }));
  scene.add(factory_visualEvent({ color: "#34d399", isMinor: true }));
  scene.add(factory_visualEvent({ color: "#fde047", isRelease: true }));
  run(scene, 1.2);
  scene.draw(recording.paint);
  const streams = (color: string) => recording.strokeStyles.filter((style) => style === color).length;
  expect(streams("#f472b6")).toBe(60);
  expect(streams("#34d399")).toBe(3);
  expect(streams("#fde047")).toBe(110);
  recording.reset();
  run(scene, 12);
  scene.draw(recording.paint);
  expect(streams("#f472b6")).toBe(0);
});

it("lets a particle that drifts out through the top or bottom go instead of wrapping it to the other edge", () => {
  const scene = createFlowFieldScene(createSeededRandom());
  const recording = createRecordingPaint();
  // In a band two pixels tall, the stream starts below the bottom edge, so every particle of it leaves at once.
  scene.resize(300, 2);
  scene.add(factory_visualEvent({ color: "#f472b6" }));
  run(scene, 0.3);
  scene.draw(recording.paint);
  expect(recording.strokeStyles.filter((style) => style === "#f472b6")).toEqual([]);
  expect(recording.strokeStyles.filter((style) => style === "#6d7fd6")).toHaveLength(390);
});

it("keeps at most five thousand particles, dropping event streams before the ambient field", () => {
  const scene = createFlowFieldScene(createSeededRandom());
  const recording = createRecordingPaint();
  scene.resize(300, 200);
  for (let index = 0; index < 120; index++)
    scene.add(factory_visualEvent({ color: "#38bdf8", isRelease: true, repository: `owner/repo-${index}` }));
  run(scene, 1.1);
  scene.draw(recording.paint);
  expect(recording.count("stroke")).toBeLessThanOrEqual(5000);
  expect(recording.strokeStyles.filter((style) => style === "#6d7fd6")).toHaveLength(390);
});
