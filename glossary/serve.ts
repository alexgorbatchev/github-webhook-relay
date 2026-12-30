import { join } from "node:path";

const site = join(import.meta.dir, "site");
const files = new Map(
  [...new Bun.Glob("**/*").scanSync({ cwd: site, onlyFiles: true })].map((path) => [
    "/" + path,
    Bun.file(join(site, path)),
  ]),
);
const server = Bun.serve({
  hostname: "127.0.0.1",
  port: Number(process.env.GLOSSARY_PORT ?? 38931),
  fetch(request) {
    const path = new URL(request.url).pathname;
    const file = files.get(path === "/" ? "/index.html" : path);
    return file ? new Response(file) : new Response("Not found", { status: 404 });
  },
});
console.log(server.url.href);
