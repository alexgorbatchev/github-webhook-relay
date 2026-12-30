import type { Page } from "playwright";
import type { IGlossaryConfig, IPlaywrightPage } from "./types";

const password = process.env.GLOSSARY_DASHBOARD_PASSWORD ?? "";
const feed = '[data-testid="EventFeed"]';
const deliveries = `${feed} table`;
const issue = 'button:has-text("#42 Dashboard shows stale events")';
const subscribers = '[data-testid="Subscribers"]';
const stream = '[data-testid="StreamHealth"]';
const streamTable = `${stream} table >> nth=0`;
const visualisation = '[aria-label="Visualisation"]';
const nav = 'header > div:has([role="tablist"])';
const waitFor = (selector: string) => async (page: IPlaywrightPage) => {
  await page.locator(selector).waitFor();
};
const openPayload = async (page: IPlaywrightPage) => {
  await page.click(issue);
  await page.locator('[aria-label="Payload"]').waitFor();
};

const freezeVisualisation = async (page: IPlaywrightPage) => {
  await page.locator("canvas").waitFor();
  await page.evaluate(() => window.dispatchEvent(new Event("glossary-frame")));
};

const config: IGlossaryConfig = {
  url: "http://127.0.0.1:38930",
  serve: ["bun", "glossary/demo.ts"],
  root: new URL("..", import.meta.url),
  scale: 1,
  viewport: { width: 1280, height: 820 },
  context: { httpCredentials: { username: "relay", password }, colorScheme: "dark" },
  shared: ["frontend/src/styles.css", "frontend/src/main.tsx", "frontend/src/components/App.tsx", "glossary/demo.ts", "dashboard/src/__tests__/fixtures.ts"],
  async setup(page) {
    const browserPage = page as unknown as Page;
    await browserPage.clock.setFixedTime(new Date("2026-11-22T12:05:00Z"));
    await browserPage.addInitScript(() => {
      if (!location.hash.startsWith("#/visuals")) return;
      const frames = new Map<number, FrameRequestCallback>();
      let id = 0;
      let seed = 1;
      Math.random = () => {
        seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
        return seed / 4294967296;
      };
      window.requestAnimationFrame = (callback) => {
        frames.set(++id, callback);
        return id;
      };
      window.cancelAnimationFrame = (frame) => { frames.delete(frame); };
      window.addEventListener("glossary-frame", () => {
        let stamp = performance.now();
        for (let index = 0; index < 12; index += 1) {
          const ready = [...frames.values()];
          frames.clear();
          stamp += 100;
          for (const draw of ready) draw(stamp);
        }
      });
    });
  },
  screens: {
    Feed: { prepare: waitFor(issue), parts: ["D01", "F01", "F02"] },
    Payload: { prepare: openPayload, parts: ["F03"] },
    Subscribers: { path: "/#/subscribers", prepare: waitFor(`${subscribers} table`), parts: ["D01", "S01"] },
    Stream: { path: "/#/stream", prepare: waitFor(streamTable), parts: ["D01", "S02"] },
    Visuals: { path: "/#/visuals/flow", prepare: freezeVisualisation, parts: ["D01", "V01"] },
  },
  captures: {
    D01: { source: "frontend/src/components/App.tsx", target: nav, prepare: waitFor(issue), spotlight: true },
    F01: {
      source: "frontend/src/components/EventFilters.tsx",
      target: '[data-testid="EventFilters"]',
      prepare: waitFor(issue),
      spotlight: true,
    },
    F02: { source: "frontend/src/components/EventFeed.tsx", target: deliveries, prepare: waitFor(issue) },
    F03: { source: "frontend/src/components/PayloadSheet.tsx", target: '[role="dialog"]', prepare: openPayload },
    S01: {
      source: "frontend/src/components/Subscribers.tsx",
      path: "/#/subscribers",
      target: `${subscribers} table`,
      prepare: waitFor(`${subscribers} table`),
    },
    S02: {
      source: "frontend/src/components/StreamHealth.tsx",
      path: "/#/stream",
      target: stream,
      viewport: { width: 1152, height: 1100 },
      prepare: waitFor(streamTable),
    },
    V01: {
      source: ["frontend/src/components/Visuals.tsx", "frontend/src/route.ts"],
      path: "/#/visuals/flow",
      target: visualisation,
      spotlight: true,
      prepare: freezeVisualisation,
    },
  },
};
export default config;
