import type { Server } from "bun";
import { createHash, timingSafeEqual } from "node:crypto";
import { join } from "node:path";
import { fetchRequestHandler } from "@trpc/server/adapters/fetch";
import type { AppRouter } from "./appRouter";

interface IDashboardServerOptions {
  publicDirectory: string;
  router: AppRouter;
  user: string;
  password: string;
  port: number;
  hostname: string;
}

function hash(value: string): Buffer {
  return createHash("sha256").update(value).digest();
}

export function createDashboardServer(options: IDashboardServerOptions): Server<undefined> {
  const credential = hash(Buffer.from(`${options.user}:${options.password}`).toString("base64"));
  const assets = new Map(
    [...new Bun.Glob("**/*").scanSync({ cwd: options.publicDirectory, onlyFiles: true })].map((name) => [
      `/${name}`,
      Bun.file(join(options.publicDirectory, name)),
    ]),
  );
  const index = assets.get("/index.html");
  if (!index) throw new Error("Dashboard assets are missing. Build the frontend first.");
  assets.set("/", index);

  return Bun.serve({
    port: options.port,
    hostname: options.hostname,
    async fetch(request) {
      const path = new URL(request.url).pathname;
      if (path === "/health" && request.method === "GET") return Response.json({ status: "ok" });
      const authorization = request.headers.get("Authorization")?.match(/^Basic ([A-Za-z0-9+/=]+)$/i)?.[1];
      if (!authorization || !timingSafeEqual(hash(authorization), credential)) {
        return new Response("Authentication required", {
          status: 401,
          headers: {
            "WWW-Authenticate": 'Basic realm="GitHub Webhook Relay", charset="UTF-8"',
            "Cache-Control": "no-store",
          },
        });
      }
      const headers = {
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
        "Content-Security-Policy":
          "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'",
      };
      if (request.method !== "GET" && request.method !== "HEAD")
        return new Response("Method not allowed", { status: 405, headers: { ...headers, Allow: "GET, HEAD" } });
      if (path.startsWith("/trpc/")) {
        const response = await fetchRequestHandler({
          endpoint: "/trpc",
          req: request,
          router: options.router,
        });
        for (const [name, value] of Object.entries(headers)) response.headers.set(name, value);
        return response;
      }
      const asset = assets.get(path);
      if (!asset) return new Response("Not found", { status: 404, headers });
      return new Response(request.method === "HEAD" ? null : asset, {
        headers: { ...headers, "Content-Type": asset.type },
      });
    },
  });
}
