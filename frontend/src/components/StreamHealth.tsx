import { useQuery } from "@tanstack/react-query";
import type { ReactElement } from "react";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  LoadState,
  RelativeTime,
  StatCard,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  Text,
  formatBytes,
  formatDuration,
} from "@alexgorbatchev/shadcn";
import { errorMessage } from "../errorMessage";
import { formatCount } from "../format";
import type { StreamSummary } from "../trpc";
import type { IViewProps } from "../viewProps";

/** NATS sets its limits in powers of 1024. */
const formatSize = (bytes: number): string => formatBytes(bytes, { system: "binary" });

interface ICountTableProps {
  title: string;
  label: string;
  counts: StreamSummary["repositories"];
}

function CountTable({ title, label, counts }: ICountTableProps): ReactElement {
  return (
    <Card>
      <CardHeader>
        <CardTitle>{title}</CardTitle>
      </CardHeader>
      <CardContent>
        {counts.length === 0 ? (
          <Text size="sm" tone="muted">
            Nothing stored yet.
          </Text>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{label}</TableHead>
                <TableHead textAlign="end">Events</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {counts.map((count) => (
                <TableRow key={count.name}>
                  <TableCell>{count.name}</TableCell>
                  <TableCell textAlign="end">{formatCount(count.count)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </CardContent>
    </Card>
  );
}

export function StreamHealth({ client, now }: IViewProps): ReactElement {
  const summary = useQuery({
    queryKey: ["stream-summary"],
    queryFn: () => client.stream.summary.query(),
    refetchInterval: 30_000,
    retry: false,
  });
  const time = now();
  return (
    <section data-testid="StreamHealth" aria-label="Stream" className="flex flex-col gap-4">
      <LoadState state={summary} label="the stream" describeError={errorMessage}>
        {(data) => (
          <>
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <StatCard
                label="Events stored"
                value={formatCount(data.messages)}
                description={
                  data.firstReceivedAt ? (
                    <>
                      Oldest <RelativeTime value={data.firstReceivedAt} now={time} />
                    </>
                  ) : (
                    "The stream is empty"
                  )
                }
              />
              <StatCard
                label="Newest event"
                value={<RelativeTime value={data.lastReceivedAt} now={time} fallback="None" />}
                description={`#${formatCount(data.lastSequence)} in the stream`}
              />
              <StatCard
                label="Size"
                value={formatSize(data.bytes)}
                description={
                  data.limits.maxBytes === null
                    ? "No size limit"
                    : `${((100 * data.bytes) / data.limits.maxBytes).toFixed(1)}% of ${formatSize(data.limits.maxBytes)}`
                }
              />
              <StatCard
                label="Retention"
                value={
                  data.limits.maxAgeSeconds === null ? "Forever" : formatDuration(data.limits.maxAgeSeconds * 1000)
                }
                description={
                  data.limits.maxAgeSeconds === null
                    ? "Events are never discarded for age"
                    : "Older events are discarded"
                }
              />
            </div>
            <div className="grid gap-4 lg:grid-cols-2">
              <CountTable title="By repository" label="Repository" counts={data.repositories} />
              {/* Counts are keyed by the subject's event and action tokens, shown as they are. */}
              <CountTable title="By event" label="Event" counts={data.actions} />
            </div>
          </>
        )}
      </LoadState>
    </section>
  );
}
