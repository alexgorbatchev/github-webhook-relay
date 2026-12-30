import { expect, it } from "bun:test";
import { formatCount } from "../format";
import { isRoute, parseRoute, parseVisualMode } from "../route";

it("formats counts with separators", () => {
  expect(formatCount(1234567)).toBe("1,234,567");
});

it("maps hashes to routes, defaulting to the feed", () => {
  expect(parseRoute("")).toBe("feed");
  expect(parseRoute("#/subscribers")).toBe("subscribers");
  expect(parseRoute("#/stream")).toBe("stream");
  expect(parseRoute("#/unknown")).toBe("feed");
  expect(parseRoute("#/visuals")).toBe("visuals");
  expect(parseRoute("#/visuals/skyline")).toBe("visuals");
  expect(isRoute("visuals")).toBe(true);
  expect(isRoute("elsewhere")).toBe(false);
});

it("reads the visualisation from the hash, defaulting to the ridgeline", () => {
  expect(parseVisualMode("#/visuals/flow")).toBe("flow");
  expect(parseVisualMode("#/visuals/skyline")).toBe("skyline");
  expect(parseVisualMode("#/visuals/unknown")).toBe("ridgeline");
  expect(parseVisualMode("#/stream")).toBe("ridgeline");
});
