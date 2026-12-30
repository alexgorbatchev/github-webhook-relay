import { expect, it } from "bun:test";
import { createConfig } from "../config";
import { fixture_environment } from "./fixtures";

it("requires the NATS URL and password and defaults the rest", () => {
  expect(createConfig({ ...fixture_environment, NATS_URL: "nats://n:4222", NATS_PASSWORD: "secret" })).toEqual({
    natsUrl: "nats://n:4222",
    natsUser: "subscriber",
    natsPassword: "secret",
    stream: "GITHUB",
    indexCapacity: 5000,
    dashboardUser: "relay",
    dashboardPassword: fixture_environment.DASHBOARD_PASSWORD,
  });
});

it("accepts overrides", () => {
  expect(
    createConfig({
      ...fixture_environment,
      NATS_URL: " nats://n:4222 ",
      NATS_PASSWORD: "secret",
      NATS_USER: "reader",
      GITHUB_STREAM: "EVENTS",
      EVENT_INDEX_CAPACITY: "10",
    }),
  ).toMatchObject({ natsUrl: "nats://n:4222", natsUser: "reader", stream: "EVENTS", indexCapacity: 10 });
});

it("rejects missing credentials and invalid capacities", () => {
  expect(() => createConfig({ ...fixture_environment, NATS_URL: undefined })).toThrow("Set NATS_URL");
  expect(() => createConfig({ ...fixture_environment, NATS_URL: "nats://n", NATS_PASSWORD: " " })).toThrow(
    "Set NATS_PASSWORD",
  );
  expect(() =>
    createConfig({ ...fixture_environment, NATS_URL: "nats://n", NATS_PASSWORD: "x", EVENT_INDEX_CAPACITY: "0" }),
  ).toThrow("EVENT_INDEX_CAPACITY must be a positive integer");
  expect(() =>
    createConfig({ ...fixture_environment, NATS_URL: "nats://n", NATS_PASSWORD: "x", EVENT_INDEX_CAPACITY: "1.5" }),
  ).toThrow();
});

it("rejects missing or weak dashboard credentials and ambiguous usernames", () => {
  expect(() => createConfig({ ...fixture_environment, DASHBOARD_PASSWORD: undefined })).toThrow(
    "Set DASHBOARD_PASSWORD",
  );
  expect(() => createConfig({ ...fixture_environment, DASHBOARD_PASSWORD: "short" })).toThrow(
    "DASHBOARD_PASSWORD must be at least 16 characters",
  );
  expect(() => createConfig({ ...fixture_environment, DASHBOARD_USER: "relay:admin" })).toThrow(
    "DASHBOARD_USER must be printable ASCII without spaces or colons",
  );
});
