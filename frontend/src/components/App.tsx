import type { ReactElement } from "react";
import { Heading, Tabs, TabsContent, TabsList, TabsTrigger, ThemeToggle } from "@alexgorbatchev/shadcn";
import { useRoute } from "../hooks/useRoute";
import { useVisualMode } from "../hooks/useVisualMode";
import { isRoute, ROUTE_HASHES } from "../route";
import type { IViewProps } from "../viewProps";
import { EventFeed } from "./EventFeed";
import { StreamHealth } from "./StreamHealth";
import { Subscribers } from "./Subscribers";
import { Visuals } from "./Visuals";

type AppProps = Pick<IViewProps, "client"> & Partial<Pick<IViewProps, "now">>;

export function App({ client, now = Date.now }: AppProps): ReactElement {
  const route = useRoute();
  const visualMode = useVisualMode();
  return (
    <div data-testid="App" className="mx-auto flex min-h-screen w-full max-w-6xl flex-col gap-4 p-4 md:p-6">
      <Tabs
        value={route}
        onValueChange={(value) => {
          if (isRoute(value)) window.location.hash = ROUTE_HASHES[value];
        }}
      >
        <header className="flex flex-wrap items-center justify-between gap-3">
          <Heading level={1}>GitHub Webhook Relay</Heading>
          <div className="flex max-w-full flex-wrap items-center gap-2">
            <TabsList>
              <TabsTrigger value="feed">Feed</TabsTrigger>
              <TabsTrigger value="subscribers">Subscribers</TabsTrigger>
              <TabsTrigger value="stream">Stream</TabsTrigger>
              <TabsTrigger value="visuals">Visuals</TabsTrigger>
            </TabsList>
            <ThemeToggle />
          </div>
        </header>
        <TabsContent value="feed">
          <EventFeed client={client} now={now} />
        </TabsContent>
        <TabsContent value="subscribers">
          <Subscribers client={client} now={now} />
        </TabsContent>
        <TabsContent value="stream">
          <StreamHealth client={client} now={now} />
        </TabsContent>
        <TabsContent value="visuals">
          <Visuals client={client} mode={visualMode} />
        </TabsContent>
      </Tabs>
    </div>
  );
}
