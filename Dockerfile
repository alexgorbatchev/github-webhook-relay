FROM oven/bun:1.5.0 AS build
WORKDIR /app
COPY package.json bun.lock ./
RUN bun install --frozen-lockfile
COPY frontend ./frontend
COPY dashboard ./dashboard
COPY receiver ./receiver
RUN bun run build

FROM oven/bun:1.5.0 AS runtime
ENV NODE_ENV=production HOST=0.0.0.0
WORKDIR /app
COPY package.json bun.lock ./
RUN bun install --frozen-lockfile --production
COPY --from=build /app/frontend/dist ./frontend/dist
COPY --from=build /app/dashboard/src ./dashboard/src
COPY --from=build /app/receiver/src ./receiver/src
USER bun
EXPOSE 8787 8788
CMD ["bun", "receiver/src/main.ts"]
