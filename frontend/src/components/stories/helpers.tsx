import { DensityProvider, ThemeProvider } from "@alexgorbatchev/shadcn";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useState } from "react";
import type { Decorator } from "@storybook/react";
import type { GithubEvent, StreamSummary, Subscriber } from "../../trpc";

/** How the fixture client answers; every field defaults to the shared fixtures. */
export interface IClientOptions {
  events?: GithubEvent[];
  subscribers?: Subscriber[];
  isConnected?: boolean;
  isCaughtUp?: boolean;
  /** Procedures that answer with an error, mapped to its message. */
  failures?: Partial<Record<string, string>>;
  pageSize?: number;
  summary?: StreamSummary;
  /** Replaces every payload body, for payloads that are not JSON. */
  rawPayload?: string;
  /** New events every poll for newer events returns, so a story runs on a live stream. */
  arrivalsPerPoll?: number;
  /** Polls for newer events from one that brings `arrivalsPerPoll` new events to the next, for real traffic's pace. */
  arrivalsEvery?: number;
}

export const withQueryClient: Decorator = (Story) => {
  const [client] = useState(() => new QueryClient({ defaultOptions: { queries: { retry: false } } }));
  return (
    <ThemeProvider>
      <DensityProvider density="comfortable" touchOnMobile>
        <QueryClientProvider client={client}>
          <Story />
        </QueryClientProvider>
      </DensityProvider>
    </ThemeProvider>
  );
};

/** Opens the story at a dashboard route; App reads the hash on render. */
export function withHash(hash: string): Decorator {
  return (Story) => {
    window.location.hash = hash;
    return <Story />;
  };
}
