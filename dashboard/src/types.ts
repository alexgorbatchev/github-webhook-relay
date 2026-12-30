/** One stored GitHub delivery, reduced to what the feed lists. */
export interface IGithubEvent {
  sequence: number;
  receivedAt: string;
  subject: string;
  owner: string;
  repository: string;
  event: string;
  action: string;
  deliveryId: string | null;
  sender: string | null;
  title: string;
  url: string | null;
  /** How a workflow run, job or check finished, such as "success" or "failure"; null otherwise. */
  conclusion: string | null;
  /** Whether a pull request event's pull request has been merged; false for every other event. */
  merged: boolean;
}

/** A message read from the stream, before it is summarized. */
export interface IStreamMessage {
  sequence: number;
  subject: string;
  receivedAt: Date;
  headers: Record<string, string>;
  data: Uint8Array;
  /** Messages still to be delivered after this one when it was read; 0 means the reader is caught up. */
  pending: number;
}

export interface IEventPayload {
  sequence: number;
  subject: string;
  receivedAt: string;
  headers: Record<string, string>;
  payload: string;
}

export interface ICount {
  name: string;
  count: number;
}

export interface IStreamSummary {
  stream: string;
  messages: number;
  bytes: number;
  firstSequence: number;
  lastSequence: number;
  firstReceivedAt: string | null;
  lastReceivedAt: string | null;
  consumerCount: number;
  limits: {
    maxBytes: number | null;
    maxAgeSeconds: number | null;
    maxMessageBytes: number | null;
    duplicateWindowSeconds: number | null;
  };
  repositories: ICount[];
  events: ICount[];
  actions: ICount[];
}

export type SubscriberStatus = "caught-up" | "behind" | "stalled";

export interface ISubscriber {
  name: string;
  isDurable: boolean;
  filterSubjects: string[];
  pending: number;
  awaitingAck: number;
  redelivered: number;
  lastDeliveredSequence: number;
  lastActiveAt: string | null;
  createdAt: string | null;
  status: SubscriberStatus;
}
