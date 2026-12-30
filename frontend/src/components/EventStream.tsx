import type { ReactElement } from "react";
import { useCallback, useSyncExternalStore } from "react";
import { Badge, Fade, Text } from "@alexgorbatchev/shadcn";
import type { EventLogKind, IEventLog } from "../visuals/createEventLog";
import { entryOpacity } from "../visuals/entryOpacity";

interface IEventStreamProps {
  log: IEventLog;
}

type BadgeVariant = "destructive" | "success" | "outline";

/** How the stream subscribes to its fade clock, as `useSyncExternalStore` takes it. */
type ClockSubscription = Parameters<typeof useSyncExternalStore>[0];

const BADGES: Record<EventLogKind, BadgeVariant> = { failure: "destructive", release: "success", event: "outline" };
/** Milliseconds between the fade's steps; each step eases into the next. */
const TICK_MS = 500;

/** "owner" of "owner/name". */
const owner = (repository: string) => repository.slice(0, repository.indexOf("/"));
/** "/name" of "owner/name", with its slash, so a shortened owner still reads "owner…/name". */
const name = (repository: string) => repository.slice(repository.indexOf("/"));

/**
 * The events the open scene received, as it received them: newest at the top, each fading as it ages and fainter
 * further down, until it leaves. It runs below the stage at every width: from `md` up each entry is one row whose
 * subject, repository and title line up in columns under the wide stage; narrower, each entry takes two lines. New
 * entries drop in from just above, or only fade in when the viewer prefers reduced motion.
 */
export function EventStream({ log }: IEventStreamProps): ReactElement {
  const entries = useSyncExternalStore(log.subscribe, log.entries);
  const isFading = entries.length > 0;
  const subscribeToClock = useCallback<ClockSubscription>(
    (onChange) => {
      if (!isFading) return () => {};
      const timer = setInterval(() => {
        log.prune();
        onChange();
      }, TICK_MS);
      return () => clearInterval(timer);
    },
    [log, isFading],
  );
  const time = useSyncExternalStore(subscribeToClock, () => Math.floor(log.now() / TICK_MS) * TICK_MS);
  return (
    <ol data-testid="EventStream" aria-label="Latest events" className="flex flex-col gap-3.5 empty:hidden md:gap-1.5">
      {entries.map((entry, index) => (
        <Fade
          key={entry.key}
          enter="drop"
          opacity={entryOpacity(time - entry.at, index)}
          render={<li title={`${entry.subject} in ${entry.repository}: ${entry.title}`} />}
        >
          <div className="flex min-w-0 flex-col gap-1 md:grid md:grid-cols-[13rem_14rem_minmax(0,1fr)] md:items-center md:gap-4">
            {/* From md up the subject and the repository are separate columns; narrower, they share the first line. */}
            <div className="flex min-w-0 items-center gap-2 md:contents">
              <span className="flex min-w-0 shrink-0 overflow-hidden md:shrink">
                <Badge variant={BADGES[entry.kind]}>{entry.subject}</Badge>
              </span>
              <span className="flex min-w-0 items-center gap-2">
                {/* A narrow row shortens the owner, which rarely changes, before the repository's name. */}
                <span className="flex min-w-0 items-baseline">
                  <Text size="xs" tone="muted" truncate render={<span />}>
                    {owner(entry.repository)}
                  </Text>
                  <span className="shrink-0">
                    <Text size="xs" tone="muted" render={<span />}>
                      {name(entry.repository)}
                    </Text>
                  </span>
                </span>
                {entry.count > 1 ? (
                  <Text size="xs" tone="muted" tabular render={<span />}>
                    ×{entry.count}
                  </Text>
                ) : null}
              </span>
            </div>
            <Text size="xs" truncate>
              {entry.title}
            </Text>
          </div>
        </Fade>
      ))}
    </ol>
  );
}
