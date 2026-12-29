# syntax=docker/dockerfile:1

# The version `package.json` pins, by digest, so the same commit always builds on the same base.
ARG BUN=oven/bun:1.4.0-slim@sha256:e0ee68d16ccb9927bf02aa7dd8fd4bf3369ee6d46da04faa72b05ce8bfd135f6

# What it makes is JavaScript, the same for every architecture: built once, on the machine's own.
FROM --platform=$BUILDPLATFORM $BUN AS build
WORKDIR /src

# Before the code, so an edit installs nothing again.
COPY --parents package.json bun.lock packages/*/package.json adapters/*/package.json apps/web/package.json ./
RUN bun install --frozen-lockfile --ignore-scripts --filter @goodbots/web

COPY . .
RUN bun run build \
  && bun build --target=bun --outdir=/commands apps/web/scripts/open.ts apps/web/scripts/login-chatgpt.ts

FROM $BUN

# git keeps the workspace's history. tini clears away what a tool started and left once it ends, which Bun as the first process doesn't.
RUN apt-get update \
  && apt-get install -y --no-install-recommends git tini \
  && rm -rf /var/lib/apt/lists/* \
  && install -d -o bun -g bun -m 700 /data

WORKDIR /app
COPY --from=build /src/apps/web/build build
COPY --from=build /commands .

# The commands goodbots' pages tell you to run, by the same names.
COPY <<EOF package.json
{
  "type": "module",
  "scripts": { "open": "bun open.js", "login:chatgpt": "bun login-chatgpt.js" }
}
EOF

# It listens on every address of the container; what reaches the container is for `ports` in compose.yaml to say.
ENV GOODBOTS_DATABASE=/data/goodbots.sqlite \
  GOODBOTS_WORKSPACE=/data/workspace \
  GOODBOTS_SECRETS=/data/secrets \
  GOODBOTS_CHATGPT_AUTH=/data/chatgpt.json \
  GOODBOTS_HTTP_HOST=0.0.0.0 \
  GOODBOTS_HTTP_PORT=4321 \
  GOODBOTS_HTTP_ORIGIN=http://127.0.0.1:4321 \
  GOODBOTS_HTTP_SHUTDOWN_TIMEOUT=3 \
  GOODBOTS_HTTP_CONNECTION_IDLE_TIMEOUT=255

# Last, so another commit builds nothing again.
ARG GOODBOTS_COMMIT=""
ENV GOODBOTS_COMMIT=$GOODBOTS_COMMIT

USER bun
VOLUME /data
EXPOSE 4321

# goodbots answers only its own address, so this asks for it by name, and past a proxy, which can't reach the container.
HEALTHCHECK --start-period=60s --start-interval=2s CMD ["bun", "-e", "process.env.NO_PROXY = '127.0.0.1'; const { GOODBOTS_HTTP_PORT: port, GOODBOTS_HTTP_ORIGIN: origin } = process.env; const { ok } = await fetch(`http://127.0.0.1:${port}/api/health`, { headers: { host: new URL(origin).host } }); process.exit(ok ? 0 : 1)"]

ENTRYPOINT ["tini", "--"]
CMD ["bun", "./build"]
