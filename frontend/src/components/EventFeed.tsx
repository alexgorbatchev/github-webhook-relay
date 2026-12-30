import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import type { ReactElement } from "react";
import { useState } from "react";
import {
  Alert,
  AlertDescription,
  Button,
  Card,
  CardContent,
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
  LoadState,
  RelativeTime,
  Table,
  TableBody,
  TableCell,
  TableColumn,
  TableColumnGroup,
  TableHead,
  TableHeader,
  TableRow,
  Text,
} from "@alexgorbatchev/shadcn";
import { errorMessage } from "../errorMessage";
import { formatCount } from "../format";
import type { EventFilter, GithubEvent } from "../trpc";
import type { IViewProps } from "../viewProps";
import { ALL, NO_FILTER, type IFeedFilter } from "../feedFilter";
import { EventFilters } from "./EventFilters";
import { PayloadSheet } from "./PayloadSheet";

/** The event and action tokens exactly as they appear in the NATS subject, which subscribers filter on. */
function subjectTokens(event: GithubEvent): string {
  return `${event.event}.${event.action}`;
}

function toInput(filter: IFeedFilter, before: number): EventFilter {
  const [owner, repository] = filter.repository === ALL ? [] : filter.repository.split("/");
  return {
    owner,
    repository,
    event: filter.event === ALL ? undefined : filter.event,
    action: filter.action === ALL ? undefined : filter.action,
    before: before > 0 ? before : undefined,
    limit: 50,
  };
}

export function EventFeed({ client, now }: IViewProps): ReactElement {
  const [filter, setFilter] = useState<IFeedFilter>(NO_FILTER);
  const [selected, setSelected] = useState<GithubEvent | null>(null);
  const summary = useQuery({
    queryKey: ["stream-summary"],
    queryFn: () => client.stream.summary.query(),
    refetchInterval: 30_000,
    retry: false,
  });
  const feed = useInfiniteQuery({
    queryKey: ["events", filter],
    queryFn: ({ pageParam }) => client.events.list.query(toInput(filter, pageParam)),
    initialPageParam: 0,
    getNextPageParam: (page) => (page.hasMore ? page.events.at(-1)?.sequence : undefined),
    refetchInterval: 5_000,
    retry: false,
  });
  const isFiltered = filter.repository !== ALL || filter.event !== ALL || filter.action !== ALL;
  const time = now();

  return (
    <section data-testid="EventFeed" aria-label="Event feed" className="flex flex-col gap-4">
      <EventFilters summary={summary.data} filter={filter} onChange={setFilter} />
      <LoadState state={feed} label="events" describeError={errorMessage}>
        {({ pages }) => {
          const first = pages[0];
          const events = pages.flatMap((page) => page.events);
          return (
            <>
              {first && !first.isConnected && (
                <Alert variant="warning">
                  <AlertDescription>
                    The event stream is not reachable yet. Retrying in the background.
                  </AlertDescription>
                </Alert>
              )}
              {first?.isConnected && !first.isCaughtUp && (
                <Alert variant="info">
                  <AlertDescription>Loading stored events: {formatCount(first.indexed)} so far.</AlertDescription>
                </Alert>
              )}
              {events.length === 0 && (
                <Empty>
                  <EmptyHeader>
                    <EmptyTitle>{isFiltered ? "No events match these filters" : "No events yet"}</EmptyTitle>
                    <EmptyDescription>
                      {isFiltered
                        ? "Change the filters, or wait for GitHub to send a matching event."
                        : "Events appear here as soon as GitHub delivers them."}
                    </EmptyDescription>
                  </EmptyHeader>
                </Empty>
              )}
              {events.length > 0 && (
                <Card>
                  <CardContent>
                    <Table layout="fixed">
                      <TableColumnGroup>
                        <TableColumn width={112} />
                        <TableColumn width={224} visibleFrom="sm" />
                        <TableColumn width={208} visibleFrom="sm" />
                        <TableColumn />
                        <TableColumn width={144} visibleFrom="lg" />
                      </TableColumnGroup>
                      <TableHeader>
                        <TableRow>
                          <TableHead>Received</TableHead>
                          <TableHead visibleFrom="sm">Repository</TableHead>
                          <TableHead visibleFrom="sm">Event</TableHead>
                          <TableHead>Summary</TableHead>
                          <TableHead visibleFrom="lg">Sender</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {events.map((event) => (
                          <TableRow key={event.sequence}>
                            <TableCell>
                              <RelativeTime value={event.receivedAt} now={time} />
                            </TableCell>
                            <TableCell visibleFrom="sm" truncate title={`${event.owner}/${event.repository}`}>
                              {event.owner}/{event.repository}
                            </TableCell>
                            <TableCell visibleFrom="sm" truncate title={subjectTokens(event)}>
                              {subjectTokens(event)}
                            </TableCell>
                            <TableCell truncate>
                              <Button
                                analytics={{ id: "event-feed.open-event" }}
                                variant="link"
                                size="inline"
                                truncate
                                onClick={() => setSelected(event)}
                              >
                                {event.title}
                              </Button>
                              {/* Narrow screens hide the repository and event columns, so name them here, wrapped in full. */}
                              <div className="whitespace-normal sm:hidden">
                                <Text size="xs" tone="muted">
                                  {event.repository} · {event.event}.<wbr />
                                  {event.action}
                                </Text>
                              </div>
                            </TableCell>
                            <TableCell visibleFrom="lg">{event.sender ?? "—"}</TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </CardContent>
                </Card>
              )}
              {feed.hasNextPage && (
                <div className="flex justify-center">
                  <Button
                    analytics={{ id: "event-feed.show-older-events" }}
                    variant="outline"
                    loading={feed.isFetchingNextPage}
                    onClick={() => void feed.fetchNextPage()}
                  >
                    Show older events
                  </Button>
                </div>
              )}
            </>
          );
        }}
      </LoadState>
      <PayloadSheet client={client} event={selected} onClose={() => setSelected(null)} />
    </section>
  );
}
