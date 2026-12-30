import { useQuery } from "@tanstack/react-query";
import type { ReactElement } from "react";
import {
  Badge,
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
import type { Subscriber } from "../trpc";
import type { IViewProps } from "../viewProps";

interface IStatusStyle {
  label: string;
  variant: "success" | "warning" | "destructive";
}

const STATUS: Record<Subscriber["status"], IStatusStyle> = {
  "caught-up": { label: "Caught up", variant: "success" },
  behind: { label: "Behind", variant: "warning" },
  stalled: { label: "Stalled", variant: "destructive" },
};

export function Subscribers({ client, now }: IViewProps): ReactElement {
  const subscribers = useQuery({
    queryKey: ["subscribers"],
    queryFn: () => client.subscribers.list.query(),
    refetchInterval: 15_000,
    retry: false,
  });
  const time = now();
  return (
    <section data-testid="Subscribers" aria-label="Subscribers" className="flex flex-col gap-4">
      <LoadState state={subscribers} label="subscribers" describeError={errorMessage}>
        {(data) =>
          data.length === 0 ? (
            <Empty>
              <EmptyHeader>
                <EmptyTitle>No applications subscribe yet</EmptyTitle>
                <EmptyDescription>
                  An application appears here once it creates a consumer on the event stream.
                </EmptyDescription>
              </EmptyHeader>
            </Empty>
          ) : (
            <Card>
              <CardContent>
                <Table layout="fixed">
                  <TableColumnGroup>
                    <TableColumn />
                    <TableColumn visibleFrom="sm" />
                    <TableColumn width={104} />
                    <TableColumn width={96} visibleFrom="sm" />
                    <TableColumn width={144} visibleFrom="lg" />
                    <TableColumn width={128} visibleFrom="sm" />
                  </TableColumnGroup>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Application</TableHead>
                      <TableHead visibleFrom="sm">Listens for</TableHead>
                      <TableHead>Status</TableHead>
                      <TableHead textAlign="end" visibleFrom="sm">
                        Pending
                      </TableHead>
                      <TableHead textAlign="end" visibleFrom="lg">
                        Unacknowledged
                      </TableHead>
                      <TableHead visibleFrom="sm">Last delivery</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {data.map((subscriber) => (
                      <TableRow key={subscriber.name}>
                        <TableCell>
                          <Text size="sm" weight="medium">
                            {subscriber.name}
                          </Text>
                          <div className="whitespace-normal">
                            <Text size="xs" tone="muted">
                              {subscriber.isDurable ? "Durable" : "Temporary"}
                              {/* Narrow screens hide the last delivery column, so show it here. */}
                              <span className="sm:hidden">
                                {" "}
                                · {formatCount(subscriber.pending)} pending ·{" "}
                                {subscriber.lastActiveAt ? (
                                  <>
                                    last delivery <RelativeTime value={subscriber.lastActiveAt} now={time} />
                                  </>
                                ) : (
                                  "never delivered"
                                )}
                              </span>
                            </Text>
                          </div>
                        </TableCell>
                        <TableCell visibleFrom="sm">
                          {subscriber.filterSubjects.length === 0 ? (
                            "All events"
                          ) : (
                            <ul>
                              {subscriber.filterSubjects.map((subject) => (
                                <li key={subject}>
                                  <code>{subject}</code>
                                </li>
                              ))}
                            </ul>
                          )}
                        </TableCell>
                        <TableCell>
                          <Badge variant={STATUS[subscriber.status].variant}>{STATUS[subscriber.status].label}</Badge>
                        </TableCell>
                        <TableCell textAlign="end" visibleFrom="sm">
                          {formatCount(subscriber.pending)}
                        </TableCell>
                        <TableCell textAlign="end" visibleFrom="lg">
                          {formatCount(subscriber.awaitingAck)}
                        </TableCell>
                        <TableCell visibleFrom="sm">
                          <RelativeTime value={subscriber.lastActiveAt} now={time} fallback="Never" />
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </CardContent>
            </Card>
          )
        }
      </LoadState>
    </section>
  );
}
