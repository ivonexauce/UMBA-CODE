# syntax=docker/dockerfile:1.7
#
# UMBA CODE server runtime image.
#
# Packages a prebuilt engine binary into a minimal runtime image.
# The binary is built natively on the CI runner (or locally) and copied
# into this image, avoiding Docker-layer disk exhaustion from node_modules
# and the Bun toolchain.
#
# Build (from the repository root, after building the binary):
#   cd packages/cli && bun run script/build.ts --single --skip-web-ui --outdir=/tmp/umba-engine-bin
#   docker build -f deploy/docker/runtime.Dockerfile -t umba-code:local /tmp/umba-engine-bin
#
# Build args:
#   OPENCODE_VERSION  release version stamped into the binary (required)

ARG OPENCODE_VERSION=2.5.1-umba.0
# Pinned to the multi-arch index digest for debian:bookworm-slim (2026-12-15).
FROM debian:bookworm-slim@sha256:e67eeead736ff7bbe258ef088bff683635c561b1fcfefad0806c1df4ab49ce0e AS runtime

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

# The build context contains the prebuilt engine binary (named `opencode`).
COPY opencode /usr/local/bin/opencode
COPY entrypoint.sh /usr/local/bin/umba-entrypoint
COPY healthcheck.sh /usr/local/bin/umba-healthcheck
COPY LICENSE /usr/local/share/umba/LICENSE
COPY NOTICE /usr/local/share/umba/NOTICE
COPY THIRD_PARTY_NOTICES.md /usr/local/share/umba/THIRD_PARTY_NOTICES.md
COPY licenses/inventory.json /usr/local/share/umba/licenses/inventory.json
COPY licenses/sbom.cdx.json /usr/local/share/umba/licenses/sbom.cdx.json

RUN chmod +x /usr/local/bin/opencode /usr/local/bin/umba-entrypoint /usr/local/bin/umba-healthcheck \
    && chown -R umba:umba /home/umba \
    && mkdir -p /data /data/cache /data/state /data/home /workspace /config/opencode \
    && chown -R umba:umba /data /workspace /config/opencode

WORKDIR /home/umba

# Run as the unprivileged runtime user. Named volumes and bind mounts in Compose
# inherit the ownership of these image directories; Kubernetes sets runAsUser
# 10001 and fsGroup 10001 to match.
USER umba

# Keep home and XDG state on the writable data volume. Without these, the
# engine tries to create $HOME/.local under the read-only root filesystem
# when the container runs with read_only: true.
ENV HOME=/data/home \
    XDG_DATA_HOME=/data \
    XDG_CACHE_HOME=/data/cache \
    XDG_STATE_HOME=/data/state \
    XDG_CONFIG_HOME=/config \
    OPENCODE_CONFIG_DIR=/config/opencode \
    OPENCODE_DISABLE_AUTOUPDATE=1 \
    OPENCODE_DISABLE_CHANNEL_DB=1 \
    OPENCODE_PORT=4096

ENTRYPOINT ["/usr/local/bin/umba-entrypoint"]
CMD ["opencode", "serve", "--hostname", "0.0.0.0", "--port", "4096"]
