import { afterEach, expect, it } from "bun:test";
import { connectNats } from "../connectNats";
import { fixture_config } from "./fixtures";
import { startFakeNatsServer, type IFakeNatsServer } from "./helpers";

const servers: IFakeNatsServer[] = [];

afterEach(() => {
  for (const server of servers.splice(0)) server.stop();
});

it("connects as the configured publisher identity and closes the connection", async () => {
  const server = startFakeNatsServer();
  servers.push(server);
  const session = await connectNats({ ...fixture_config, natsUrl: server.url });
  expect(server.connects).toEqual([
    expect.objectContaining({ user: "publisher", pass: "publisher-password", name: "github-webhook", headers: true }),
  ]);
  expect(typeof session.publisher.publish).toBe("function");
  await session.close();
});
