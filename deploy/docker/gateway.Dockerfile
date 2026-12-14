# syntax=docker/dockerfile:1.7
#
# UMBA CODE gateway image. The gateway is a dependency-free Bun service; it does
# not need the engine toolchain, a browser, or the workspace volume.
#
# Build from the repository root:
#   docker build -f deploy/docker/gateway.Dockerfile -t umba-gateway:local .

ARG BUN_VERSION=1.4.5
FROM oven/bun:${BUN_VERSION}

LABEL org.opencontainers.image.title="UMBA CODE Gateway" \
      org.opencontainers.image.description="Your AI Engineering Workforce. Multi-user workspace gateway." \
      org.opencontainers.image.vendor="UMBA Consulting Engineers" \
      org.opencontainers.image.url="https://code.umbaconsulting.com" \
      org.opencontainers.image.source="https://github.com/umba-consulting-engineers/umba-code" \
      org.opencontainers.image.licenses="MIT"

ENV NODE_ENV=production \
    HOME=/data \
    UMBA_GATEWAY_HOST=0.0.0.0 \
    UMBA_GATEWAY_PORT=8090 \
    UMBA_GATEWAY_DATA_DIR=/data \
    UMBA_GATEWAY_DATABASE=sqlite

WORKDIR /app
COPY services/gateway/package.json ./package.json
COPY services/gateway/src ./src

RUN mkdir -p /data \
    && chown -R 10001:10001 /data /app

USER 10001:10001
EXPOSE 8090
VOLUME ["/data"]

HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
    CMD ["bun", "-e", "fetch('http://127.0.0.1:8090/healthz').then((r) => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"]

ENTRYPOINT ["bun", "run", "src/cli.ts"]
