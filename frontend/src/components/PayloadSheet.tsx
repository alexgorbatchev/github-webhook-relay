import { useQuery } from "@tanstack/react-query";
import type { ReactElement } from "react";
import {
  ButtonLink,
  CodeBlock,
  DescriptionDetails,
  DescriptionList,
  DescriptionListItem,
  DescriptionTerm,
  LoadState,
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@alexgorbatchev/shadcn";
import { errorMessage } from "../errorMessage";
import type { Client, GithubEvent } from "../trpc";

interface IPayloadSheetProps {
  client: Client;
  event: GithubEvent | null;
  onClose: () => void;
}

function prettyJson(text: string): string {
  try {
    return JSON.stringify(JSON.parse(text), null, 2);
  } catch {
    return text;
  }
}

export function PayloadSheet({ client, event, onClose }: IPayloadSheetProps): ReactElement {
  const sequence = event?.sequence ?? 0;
  const payload = useQuery({
    queryKey: ["payload", sequence],
    queryFn: () => client.events.payload.query({ sequence }),
    enabled: sequence > 0,
    staleTime: Number.POSITIVE_INFINITY,
    retry: false,
  });
  return (
    <Sheet
      open={event !== null}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <SheetContent side="right" width={768}>
        <SheetHeader>
          <SheetTitle>{event?.title}</SheetTitle>
          <SheetDescription>
            Subject {event?.subject} · #{sequence} in the stream
          </SheetDescription>
        </SheetHeader>
        <div className="flex min-h-0 flex-1 flex-col items-start gap-4 overflow-y-auto px-4 pb-4">
          {event?.url && (
            <ButtonLink
              analytics={{ id: "payload-sheet.open-on-git-hub" }}
              variant="outline"
              href={event.url}
              target="_blank"
              rel="noreferrer"
            >
              Open on GitHub
            </ButtonLink>
          )}
          <LoadState state={payload} label="the payload" describeError={errorMessage}>
            {(data) => (
              <>
                <DescriptionList orientation="aligned">
                  {Object.entries(data.headers)
                    .filter(([name]) => name !== "Nats-Msg-Id")
                    .map(([name, value]) => (
                      <DescriptionListItem key={name}>
                        <DescriptionTerm>{name}</DescriptionTerm>
                        <DescriptionDetails>{value}</DescriptionDetails>
                      </DescriptionListItem>
                    ))}
                </DescriptionList>
                <div className="w-full">
                  <CodeBlock aria-label="Payload">{prettyJson(data.payload)}</CodeBlock>
                </div>
              </>
            )}
          </LoadState>
        </div>
      </SheetContent>
    </Sheet>
  );
}
