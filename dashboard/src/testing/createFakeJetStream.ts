import type {
  IConsumedMessageLike,
  IConsumerInfoLike,
  IHeadersLike,
  IJetStreamApi,
  IStreamInfoLike,
} from "../createGithubStream";

export interface IFakeMessage {
  subject: string;
  payload: string;
  headers?: Record<string, string>;
  receivedAt?: Date;
}

export interface IFakeJetStreamOptions {
  messages?: IFakeMessage[];
  consumers?: IConsumerInfoLike[];
  config?: Partial<IStreamInfoLike["config"]>;
  /** How many `follow` attempts fail before one succeeds. */
  failingFollows?: number;
}

export interface IFakeJetStream {
  api: IJetStreamApi;
  publish(message: IFakeMessage): void;
  followAttempts(): number;
  /** The name prefix of every reader consumer requested so far. */
  namePrefixes(): string[];
}

const encoder = new TextEncoder();

type Listener = () => void;

function headers(record: Record<string, string>): IHeadersLike {
  return { keys: () => Object.keys(record), get: (key) => record[key] ?? "" };
}

interface IStored {
  seq: number;
  subject: string;
  time: Date;
  headers: Record<string, string>;
  data: Uint8Array;
}

/** An in-memory stand-in for the read-only JetStream API, with the server's observable behavior. */
export function createFakeJetStream(options: IFakeJetStreamOptions = {}): IFakeJetStream {
  const stored: IStored[] = [];
  const listeners = new Set<Listener>();
  let attempts = 0;
  const namePrefixes: string[] = [];

  function store(message: IFakeMessage): void {
    stored.push({
      seq: stored.length + 1,
      subject: message.subject,
      time: message.receivedAt ?? new Date(Date.UTC(2026, 10, 22, 12, stored.length)),
      headers: message.headers ?? {},
      data: encoder.encode(message.payload),
    });
    for (const listener of listeners) listener();
  }
  for (const message of options.messages ?? []) store(message);

  const api: IJetStreamApi = {
    manager: {
      streams: {
        async info(_stream, { subjects_filter }) {
          const subjects: Record<string, number> = {};
          for (const message of stored)
            if (subjects_filter === "github.>") subjects[message.subject] = (subjects[message.subject] ?? 0) + 1;
          const first = stored[0];
          const last = stored.at(-1);
          const bytes = stored.reduce((total, message) => total + message.data.length, 0);
          return {
            config: { max_bytes: -1, max_age: 0, ...options.config },
            state: {
              messages: stored.length,
              bytes,
              first_seq: first?.seq ?? 0,
              first_ts: first?.time.toISOString() ?? "0001-01-01T00:00:00Z",
              last_seq: last?.seq ?? 0,
              last_ts: last?.time.toISOString() ?? "0001-01-01T00:00:00Z",
              consumer_count: options.consumers?.length ?? 0,
              subjects,
            },
          };
        },
        async getMessage(_stream, { seq }) {
          const message = stored.find((candidate) => candidate.seq === seq);
          return message
            ? {
                seq,
                subject: message.subject,
                time: message.time,
                header: headers(message.headers),
                data: message.data,
              }
            : null;
        },
      },
      consumers: {
        async *list() {
          yield* options.consumers ?? [];
        },
      },
    },
    client: {
      consumers: {
        async get(_stream, consumerOptions) {
          namePrefixes.push(consumerOptions.name_prefix);
          attempts += 1;
          if (attempts <= (options.failingFollows ?? 0)) throw new Error("consumer unavailable");
          return {
            async consume() {
              let position = 0;
              let isStopped = false;
              // Resumes this consumer while it waits for the next stored message.
              let wake = (): void => {};
              const listener = () => wake();
              listeners.add(listener);
              async function* iterate(): AsyncGenerator<IConsumedMessageLike> {
                while (!isStopped) {
                  const message = stored[position];
                  if (!message) {
                    await new Promise<void>((resolve) => {
                      wake = resolve;
                    });
                    continue;
                  }
                  position += 1;
                  yield {
                    seq: message.seq,
                    subject: message.subject,
                    time: message.time,
                    headers: headers(message.headers),
                    data: message.data,
                    info: { pending: stored.length - position },
                  };
                }
              }
              return Object.assign(iterate(), {
                stop() {
                  isStopped = true;
                  listeners.delete(listener);
                  wake();
                },
              });
            },
          };
        },
      },
    },
  };

  return { api, publish: store, followAttempts: () => attempts, namePrefixes: () => [...namePrefixes] };
}
