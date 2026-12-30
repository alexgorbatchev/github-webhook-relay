# GitHub Webhook Relay

Receive signed GitHub webhooks, keep the original deliveries in NATS JetStream, and inspect them in a web dashboard. Each downstream service can consume and replay the events it needs on its own schedule.

![Dashboard showing a sample repository's pushes, issues, pull requests, and workflow runs](glossary/site/screens/feed.webp)

## Run with Docker Compose

Download the source tree and start the stack with Docker and the Compose plugin.

```sh
curl -fsSL https://github.com/alexgorbatchev/github-webhook-relay/archive/refs/heads/main.tar.gz | tar -xz
cd github-webhook-relay-main

umask 077
for name in GITHUB_WEBHOOK_SECRET DASHBOARD_PASSWORD NATS_ADMIN_PASSWORD NATS_PUBLISHER_PASSWORD NATS_SUBSCRIBER_PASSWORD; do
  printf '%s=%s\n' "$name" "$(openssl rand -hex 32)"
done > .env

docker compose up --build -d
```

Open <http://127.0.0.1:8788> and sign in as `relay` using the value of `DASHBOARD_PASSWORD` from your environment file. The dashboard starts empty. The Compose stack binds the receiver, dashboard, and NATS to loopback by default. The JetStream volume persists across restarts and `docker compose down`.

## Connect GitHub

1. Route a public HTTPS endpoint at `/hooks/github` to the receiver on port `8787`. Keep the dashboard and NATS on a private network. If you proxy the dashboard, use HTTPS and forward its HTTP Basic credentials.
2. In the repository, organization, or GitHub App webhook settings, enter that endpoint, choose `application/json`, and use the value of `GITHUB_WEBHOOK_SECRET` as the secret. Webhooks sent to this receiver share that secret.
3. Confirm the delivery in GitHub and open **Feed** in the dashboard. A valid delivery receives HTTP 200 once JetStream acknowledges it. Failed deliveries can be redelivered from GitHub. [GitHub webhook setup and delivery guidance](https://docs.github.com/en/webhooks/using-webhooks/best-practices-for-using-webhooks)

## Consume deliveries

Connect a NATS client to `nats://127.0.0.1:4222` as `subscriber` with `NATS_SUBSCRIBER_PASSWORD`. Create a durable pull consumer on stream `GITHUB` for each independent downstream application, choose its starting position, and acknowledge deliveries after processing. Instances sharing a durable consumer share its progress. Use a separate durable for each application that needs its own copy. [NATS pull consumers](https://docs.nats.io/learn/jetstream/pull-consumers)

| To receive                       | Filter subject                             |
| -------------------------------- | ------------------------------------------ |
| All deliveries                   | `github.>`                                 |
| All events for one organization  | `github.example.>`                         |
| All events for one repository    | `github.example.field-notes.>`             |
| Opened issues for one repository | `github.example.field-notes.issues.opened` |

Subjects use `github.<owner>.<repo>.<event>.<action>`. Tokens are lowercased and characters outside `a-z`, `0-9`, `_`, and `-` are replaced with `_`. Missing fields use `none`. Use the original payload to distinguish names that normalize to the same token.

Messages contain the unchanged JSON body plus the `X-GitHub-Event` and `X-GitHub-Delivery` headers. The delivery ID also serves as the JetStream deduplication ID. The default stream deduplicates for 24 hours and keeps up to 30 days or 1 GiB of deliveries. The receiver caps HTTP request bodies at 8 MiB. JetStream's message limit also counts the subject and headers, so a body at the cap may be refused. Keep consumers idempotent for retries outside the deduplication window.

## Dashboard

- **Feed** filters recent events by repository, event type, and action. Select an event to inspect its JSON and delivery metadata.
- **Subscribers** shows durable and ephemeral consumers, their filters, pending deliveries, acknowledgments, and redeliveries.
- **Stream** shows retention, storage, stream range, and counts by repository, event, and action.
- **Visuals** animates incoming traffic in eight views.

![The raw payload for an issue delivery](glossary/site/screens/payload.webp)

## Configuration

Host ports and bind addresses are documented in [.env.example](.env.example). To use an existing JetStream server, provision a stream for `github.>` and run the receiver and dashboard separately with `NATS_URL`, `NATS_USER`, and `NATS_PASSWORD`. The receiver needs publish access to `github.>` and inbox replies. The dashboard requires stream info, stored message reads, and permission to manage its ordered consumer. See [the supplied permissions](deploy/nats.conf). The dashboard uses `GITHUB` unless `GITHUB_STREAM` is set. Its feed indexes the latest 5,000 events by default. Set `EVENT_INDEX_CAPACITY` to change that limit independently of stream retention.

Both services offer `GET /health` for process liveness. A healthy receiver may still return HTTP 502 or 503 to valid deliveries if publishing fails or JetStream is unavailable. The dashboard shows when it is waiting for its initial connection or indexing history.

## Development

Use Bun 1.5.0.

```sh
bun install --frozen-lockfile
bun run check
bun run test
bun run build
```

Run the receiver or dashboard with `bun run receiver` or `bun run dashboard` and the environment described above. Both listen on loopback by default. Use `HOST` and `PORT` to override the bind address and service port.

The [interface glossary](glossary/entries.ts) is available locally with `bun run glossary:serve`. To regenerate the seeded captures, install FFmpeg with WebP support and run `bunx playwright install chromium` followed by `bun run glossary`. The README displays captures from that run.

## License

[MIT](LICENSE)
