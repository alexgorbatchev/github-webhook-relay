import { expect, it } from "bun:test";
import { createSkylineScene } from "../createSkylineScene";
import { factory_visualEvent } from "./fixtures";
import { createRecordingPaint, createSeededRandom } from "./helpers";

function run(scene: ReturnType<typeof createSkylineScene>, seconds: number): void {
  for (let elapsed = 0; elapsed < seconds; elapsed += 1 / 30) scene.step(1 / 30);
}

it("draws a full city before any event arrives", () => {
  const scene = createSkylineScene(createSeededRandom());
  const recording = createRecordingPaint();
  scene.resize(720, 360);
  scene.draw(recording.paint);
  expect(recording.fillStyles.filter((style) => style === "#07071a")).toHaveLength(120);
  expect(recording.count("addColorStop")).toBe(5);
});

it("lights lamps in windows across the city while no events arrive", () => {
  const scene = createSkylineScene(createSeededRandom());
  const recording = createRecordingPaint();
  scene.resize(720, 360);
  run(scene, 4);
  scene.draw(recording.paint);
  expect(recording.fillStyles.filter((style) => style === "#c99a5b").length).toBeGreaterThanOrEqual(5);
  // A long pause owes only a few lamps, not one for every second it lasted.
  recording.reset();
  scene.step(600);
  scene.draw(recording.paint);
  expect(recording.fillStyles.filter((style) => style === "#c99a5b").length).toBeLessThanOrEqual(3);
});

it("launches a firework for a highlight that bursts into sparks of its colour", () => {
  const scene = createSkylineScene(createSeededRandom());
  const recording = createRecordingPaint();
  scene.resize(720, 360);
  scene.add(factory_visualEvent({ color: "#f472b6" }));
  run(scene, 0.2);
  scene.draw(recording.paint);
  expect(recording.count("arc")).toBe(1);
  recording.reset();
  run(scene, 1);
  scene.draw(recording.paint);
  expect(recording.count("arc")).toBe(0);
  expect(recording.fillStyles.filter((style) => style === "#f472b6").length).toBeGreaterThan(40);
  recording.reset();
  run(scene, 4);
  scene.draw(recording.paint);
  expect(recording.fillStyles).not.toContain("#f472b6");
});

it("makes releases bigger and keeps CI to lit windows", () => {
  const scene = createSkylineScene(createSeededRandom());
  const recording = createRecordingPaint();
  scene.resize(720, 360);
  scene.add(factory_visualEvent({ color: "#fde047", isRelease: true }));
  for (let index = 0; index < 30; index++) scene.add(factory_visualEvent({ color: "#34d399", isMinor: true }));
  run(scene, 1.2);
  scene.draw(recording.paint);
  expect(recording.fillStyles.filter((style) => style === "#fde047").length).toBeGreaterThan(70);
  expect(recording.fillStyles.filter((style) => style === "#34d399")).toHaveLength(24);
  expect(recording.count("arc")).toBe(0);
});

it("bursts at once when forty fireworks are already in the air", () => {
  const scene = createSkylineScene(createSeededRandom());
  const recording = createRecordingPaint();
  scene.resize(720, 360);
  for (let index = 0; index < 45; index++)
    scene.add(factory_visualEvent({ color: "#38bdf8", repository: `owner/repo-${index}` }));
  run(scene, 0.1);
  scene.draw(recording.paint);
  expect(recording.count("arc")).toBe(40);
});
