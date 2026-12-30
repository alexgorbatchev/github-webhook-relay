import type { ICount, IEventPayload, IStreamMessage, IStreamSummary, ISubscriber, SubscriberStatus } from "./types";
import { parseSubject } from "./summarizeEvent";

/** Prefix of the dashboard's own ordered consumer, hidden from the subscriber list. */
export const READER_PREFIX = "github-events-dashboard";

/** A subscriber with pending events and no delivery for this long is reported as stalled. */
const STALLED_AFTER_MS = 10 * 60 * 1000;
const NANOS_PER_SECOND = 1_000_000_000;
const decoder = new TextDecoder();

/** RFC 3339 text from the server, or nanoseconds as nats.js types it. */
type ActiveTime = string | number;

export interface IHeadersLike {
  keys(): string[];
  get(key: string): string;
}

export interface IStreamInfoLike {
  config: { max_bytes: number; max_age: number; max_msg_size?: number; duplicate_window?: number };
  state: {
    messages: number;
    bytes: number;
    first_seq: number;
    first_ts: string;
    last_seq: number;
    last_ts: string;
    consumer_count: number;
    subjects?: Record<string, number>;
  };
}

export interface IStoredMessageLike {
  subject: string;
  seq: number;
  time: Date;
  header: IHeadersLike;
  data: Uint8Array;
}

export interface IConsumerInfoLike {
  name: string;
  created: string;
  config: { durable_name?: string; filter_subject?: string; filter_subjects?: string[] };
  num_pending: number;
  num_ack_pending: number;
  num_redelivered: number;
  // The server sends an RFC 3339 string; nats.js types it as nanoseconds, so accept both.
  delivered: { stream_seq: number; last_active?: ActiveTime };
}

export interface IConsumedMessageLike {
  seq: number;
  subject: string;
  time: Date;
  headers?: IHeadersLike;
  data: Uint8Array;
  info: { pending: number };
}

export interface IConsumerLike {
  consume(): Promise<AsyncIterable<IConsumedMessageLike> & { stop(): void }>;
}

/** The subset of the nats.js JetStream manager and client the dashboard uses; all of it is read-only. */
export interface IJetStreamApi {
  manager: {
    streams: {
      info(stream: string, options: { subjects_filter: string }): Promise<IStreamInfoLike>;
      getMessage(stream: string, query: { seq: number }): Promise<IStoredMessageLike | null>;
    };
    consumers: { list(stream: string): AsyncIterable<IConsumerInfoLike> };
  };
  client: {
    consumers: {
      get(
        stream: string,
        options: { name_prefix: string; filter_subjects: string; deliver_policy: "all" },
      ): Promise<IConsumerLike>;
    };
  };
}

export interface IGithubStream {
  summary(): Promise<IStreamSummary>;
  subscribers(now: number): Promise<ISubscriber[]>;
  payload(sequence: number): Promise<IEventPayload | null>;
  /** Reads every stored event, then follows new ones until `stop` is called. */
  follow(onMessage: (message: IStreamMessage) => void): Promise<{ done: Promise<void>; stop(): void }>;
}

function headersToRecord(headers: IHeadersLike | undefined): Record<string, string> {
  const record: Record<string, string> = {};
  for (const key of headers?.keys() ?? []) record[key] = headers?.get(key) ?? "";
  return record;
}

function toCounts(counts: Map<string, number>): ICount[] {
  return [...counts.entries()]
    .map(([name, count]) => ({ name, count }))
    .sort((left, right) => right.count - left.count || left.name.localeCompare(right.name));
}

function add(counts: Map<string, number>, key: string, count: number): void {
  counts.set(key, (counts.get(key) ?? 0) + count);
}

function nanosToSeconds(value: number | undefined): number | null {
  return value && value > 0 ? value / NANOS_PER_SECOND : null;
}

function positive(value: number | undefined): number | null {
  return value && value > 0 ? value : null;
}

/** JetStream reports an empty stream's timestamps as the zero time. */
function timestamp(value: string, messages: number): string | null {
  return messages > 0 && !value.startsWith("0001-") ? new Date(value).toISOString() : null;
}

function toIso(ms: number | null): string | null {
  return ms === null ? null : new Date(ms).toISOString();
}

function lastActiveMs(value: ActiveTime | undefined): number | null {
  if (value === undefined) return null;
  const ms = typeof value === "number" ? value / 1_000_000 : Date.parse(value);
  return Number.isNaN(ms) || ms <= 0 ? null : ms;
}

function subscriberStatus(info: IConsumerInfoLike, now: number): SubscriberStatus {
  if (info.num_pending === 0 && info.num_ack_pending === 0) return "caught-up";
  // A subscriber that never received anything is judged from when it was created.
  const lastActive = lastActiveMs(info.delivered.last_active) ?? lastActiveMs(info.created);
  return lastActive === null || now - lastActive > STALLED_AFTER_MS ? "stalled" : "behind";
}

function filterSubjects(info: IConsumerInfoLike): string[] {
  if (info.config.filter_subjects && info.config.filter_subjects.length > 0) return info.config.filter_subjects;
  return info.config.filter_subject ? [info.config.filter_subject] : [];
}

export function createGithubStream(api: IJetStreamApi, stream: string): IGithubStream {
  return {
    async summary() {
      const info = await api.manager.streams.info(stream, { subjects_filter: "github.>" });
      const repositories = new Map<string, number>();
      const events = new Map<string, number>();
      const actions = new Map<string, number>();
      for (const [subject, count] of Object.entries(info.state.subjects ?? {})) {
        const parts = parseSubject(subject);
        add(repositories, `${parts.owner}/${parts.repository}`, count);
        add(events, parts.event, count);
        add(actions, `${parts.event}.${parts.action}`, count);
      }
      return {
        stream,
        messages: info.state.messages,
        bytes: info.state.bytes,
        firstSequence: info.state.first_seq,
        lastSequence: info.state.last_seq,
        firstReceivedAt: timestamp(info.state.first_ts, info.state.messages),
        lastReceivedAt: timestamp(info.state.last_ts, info.state.messages),
        consumerCount: info.state.consumer_count,
        limits: {
          maxBytes: positive(info.config.max_bytes),
          maxAgeSeconds: nanosToSeconds(info.config.max_age),
          maxMessageBytes: positive(info.config.max_msg_size),
          duplicateWindowSeconds: nanosToSeconds(info.config.duplicate_window),
        },
        repositories: toCounts(repositories),
        events: toCounts(events),
        actions: toCounts(actions),
      };
    },

    async subscribers(now) {
      const subscribers: ISubscriber[] = [];
      for await (const info of api.manager.consumers.list(stream)) {
        if (info.name.startsWith(READER_PREFIX)) continue;
        subscribers.push({
          name: info.name,
          isDurable: info.config.durable_name !== undefined,
          filterSubjects: filterSubjects(info),
          pending: info.num_pending,
          awaitingAck: info.num_ack_pending,
          redelivered: info.num_redelivered,
          lastDeliveredSequence: info.delivered.stream_seq,
          lastActiveAt: toIso(lastActiveMs(info.delivered.last_active)),
          createdAt: toIso(lastActiveMs(info.created)),
          status: subscriberStatus(info, now),
        });
      }
      return subscribers.sort((left, right) => left.name.localeCompare(right.name));
    },

    async payload(sequence) {
      const message = await api.manager.streams.getMessage(stream, { seq: sequence });
      if (!message) return null;
      return {
        sequence: message.seq,
        subject: message.subject,
        receivedAt: message.time.toISOString(),
        headers: headersToRecord(message.header),
        payload: decoder.decode(message.data),
      };
    },

    async follow(onMessage) {
      const consumer = await api.client.consumers.get(stream, {
        // nats.js names ordered consumers <prefix>_<serial>, so a fixed prefix would collide with the
        // previous process's consumer, which already delivered everything, until the server removes it.
        name_prefix: `${READER_PREFIX}-${crypto.randomUUID()}`,
        filter_subjects: "github.>",
        deliver_policy: "all",
      });
      const messages = await consumer.consume();
      const done = (async () => {
        for await (const message of messages) {
          onMessage({
            sequence: message.seq,
            subject: message.subject,
            receivedAt: message.time,
            headers: headersToRecord(message.headers),
            data: message.data,
            pending: message.info.pending,
          });
        }
      })();
      return { done, stop: () => messages.stop() };
    },
  };
}
