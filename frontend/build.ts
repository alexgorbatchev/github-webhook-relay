import { basename, join, resolve } from "node:path";
import tailwind from "@tailwindcss/postcss";
import type { BunPlugin } from "bun";
import postcss from "postcss";

const outdir = join(import.meta.dir, "dist");
const styles = postcss([tailwind({ optimize: false })]);
const tailwindStyles: BunPlugin = {
  name: "tailwind",
  setup(build) {
    build.onLoad({ filter: /[/\\]frontend[/\\]src[/\\]styles\.css$/ }, async ({ path }) => {
      const result = await styles.process(await Bun.file(path).text(), { from: path });
      return { contents: result.css, loader: "css" };
    });
    // Bun normally inlines CSS assets. Serve fonts from the dashboard origin to satisfy its content policy.
    build.onResolve({ filter: /\.woff2$/ }, async ({ kind, path, resolveDir }) => {
      if (kind !== "url-token") return;
      const name = basename(path);
      await Bun.write(join(outdir, name), Bun.file(resolve(resolveDir, path)));
      return { path: `./${name}`, external: true };
    });
  },
};

const result = await Bun.build({
  entrypoints: [join(import.meta.dir, "index.html")],
  outdir,
  target: "browser",
  splitting: true,
  minify: true,
  legalComments: "linked",
  env: "disable",
  define: { "process.env.NODE_ENV": JSON.stringify("production") },
  plugins: [tailwindStyles],
});

for (const log of result.logs) console.info(log);
