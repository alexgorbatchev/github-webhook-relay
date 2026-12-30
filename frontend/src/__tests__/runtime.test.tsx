import { resolve } from "node:path";
import { expect, it } from "bun:test";
import { render, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { DensityProvider, ThemeProvider } from "@alexgorbatchev/shadcn";
import { startApplication } from "../../../dashboard/src/startApplication";
import { createFakeJetStream } from "../../../dashboard/src/testing/createFakeJetStream";
import { App } from "../components/App";
import { createRelayClient } from "../trpc";
import { fixture_storedMessages } from "./fixtures";

it("shows stored events from the authenticated dashboard API", async () => {
  const password = "example-dashboard-test-only";
  const backend = await startApplication({
    environment: {
      NATS_URL: "nats://nats:4222",
      NATS_PASSWORD: "test-subscriber-only",
      DASHBOARD_PASSWORD: password,
      PORT: "0",
      PUBLIC_DIRECTORY: resolve(import.meta.dir, "../.."),
    },
    connectNats: async () => ({
      api: createFakeJetStream({ messages: fixture_storedMessages }).api,
      close: async () => {},
    }),
  });
  const client = createRelayClient(new URL("/trpc", backend.server.url).href, {
    Authorization: `Basic ${btoa("relay:" + password)}`,
  });
  const queryClient = new QueryClient();
  const view = render(
    <ThemeProvider>
      <DensityProvider>
        <QueryClientProvider client={queryClient}>
          <App client={client} />
        </QueryClientProvider>
      </DensityProvider>
    </ThemeProvider>,
  );
  try {
    await waitFor(() =>
      expect(within(view.container).getByRole("button", { name: "#42 Dashboard shows stale events" })).toBeDefined(),
    );
  } finally {
    view.unmount();
    queryClient.clear();
    await backend.shutdown();
  }
});
