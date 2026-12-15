# syntax=docker/dockerfile:1.7
#
# UMBA CODE server image.
#
# The image compiles the upstream OpenCode CLI from this repository and runs it
# headless (`opencode serve`). The browser UI bundled into upstream releases is
# intentionally skipped: UMBA CODE ships its own console and gateway, and the
# server image only needs the API, event stream and WebSocket endpoints.
#
# Build (from the repository root):
#   docker build -f deploy/docker/Dockerfile -t umba-code:local .
#
# Build args:
#   OPENCODE_VERSION  release version stamped into the binary (required)
#   BUN_VERSION       Bun version used to build (must match package.json packageManager)

ARG BUN_VERSION=1.4.5
FROM oven/bun:${BUN_VERSION} AS build

ENV DEBIAN_FRONTEND=noninteractive \
    HUSKY=0 \
    OPENCODE_CHANNEL=prod \
    OPENCODE_DISABLE_AUTOUPDATE=1

RUN apt-get update \
    && apt-get install -y --no-install-recommends git python3 build-essential ca-certificates \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /src

# The whole tree is copied before installing because Bun workspaces resolve
# every member's manifest. BuildKit caches the Bun download cache separately.
COPY . .

RUN --mount=type=cache,target=/root/.bun/install/cache \
    bun install --frozen-lockfile --omit=optional --os=linux --cpu=x64 --libc=glibc

ARG OPENCODE_VERSION=2.5.1-umba.0
ENV OPENCODE_VERSION=${OPENCODE_VERSION}

# --single builds only the host platform (the Docker build platform), so a
# multi-arch build produces a native binary per architecture. --skip-web-ui
# keeps the Rune Web wasm build out of this image.
RUN cd packages/cli \
    && bun run script/build.ts --single --skip-web-ui \
    && rm -rf dist/.bun node_modules

FROM debian:bookworm-slim AS runtime

ARG OPENCODE_VERSION=2.5.1-umba.0

LABEL org.opencontainers.image.title="UMBA CODE" \
      org.opencontainers.image.description="Your AI Engineering Workforce. Server runtime." \
      org.opencontainers.image.vendor="UMBA Consulting Engineers" \
      org.opencontainers.image.url="https://code.umbaconsulting.com" \
      org.opencontainers.image.source="https://github.com/umba-consulting-engineers/umba-code" \
      org.opencontainers.image.licenses="MIT" \
      org.opencontainers.image.version="${OPENCODE_VERSION}"

ENV DEBIAN_FRONTEND=noninteractive

# git and openssh-client are runtime tools the agent uses on workspace
# repositories. sqlite3 backs the online backup/restore job. curl is used by the
# health probe. tini reaps child processes (PTYs, MCP servers, shells).
RUN apt-get update \
    && apt-get install -y --no-install-recommends \
        ca-certificates \
        curl \
        git \
        libgcc-s1 \
        libstdc++6 \
        openssh-client \
        sqlite3 \
        tini \
    && rm -rf /var/lib/apt/lists/* \
    && groupadd --gid 10001 umba \
    && useradd --uid 10001 --gid umba --create-home --home-dir /home/umba --shell /usr/sbin/nologin umba

COPY --from=build /src/packages/cli/dist/cli-linux-*/bin/opencode /usr/local/bin/opencode
COPY deploy/docker/entrypoint.sh /usr/local/bin/umba-entrypoint
COPY deploy/docker/healthcheck.sh /usr/local/bin/umba-healthcheck

RUN chmod 0755 /usr/local/bin/opencode /usr/local/bin/umba-entrypoint /usr/local/bin/umba-healthcheck \
    && mkdir -p /data /workspace /config \
    && chown -R umba:umba /data /workspace /config

# Persistent state lives under /data; the home directory lives there too so a
# read-only root filesystem does not block git or tool configuration.
ENV HOME=/data/home \
    XDG_DATA_HOME=/data \
    XDG_CACHE_HOME=/data/cache \
    XDG_STATE_HOME=/data/state \
    XDG_CONFIG_HOME=/config \
    OPENCODE_CONFIG_DIR=/config/opencode \
    OPENCODE_DISABLE_AUTOUPDATE=1 \
    OPENCODE_DISABLE_CHANNEL_DB=1 \
    OPENCODE_PORT=4096

USER umba:umba
WORKDIR /workspace

EXPOSE 4096
VOLUME ["/data"]

HEALTHCHECK --interval=30s --timeout=5s --start-period=40s --retries=3 \
    CMD ["/usr/local/bin/umba-healthcheck"]

ENTRYPOINT ["/usr/bin/tini", "--", "/usr/local/bin/umba-entrypoint"]
CMD ["opencode", "serve", "--hostname", "0.0.0.0", "--port", "4096"]
