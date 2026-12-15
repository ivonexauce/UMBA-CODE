# syntax=docker/dockerfile:1.7
#
# UMBA CODE gateway image. The gateway is a dependency-free Bun service; it does
# not need the engine toolchain, a browser, or the workspace volume.
#
# Build from the repository root:
#   docker build -f deploy/docker/gateway.Dockerfile -t umba-gateway:local .

# Pinned to the multi-arch index digest for oven/bun:1.4.5 (2026-12-15).
FROM oven/bun:1.4.5@sha256:3aa040e5445efa09d75bb428a64ba50db13e2b3ac9b6b0c7f145615f62b2ee18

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
COPY LICENSE NOTICE THIRD_PARTY_NOTICES.md /usr/local/share/umba/
COPY licenses/inventory.json licenses/sbom.cdx.json /usr/local/share/umba/licenses/

RUN mkdir -p /data \
    && chown -R 10001:10001 /data /app

USER 10001:10001
EXPOSE 8090
VOLUME ["/data"]

HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
    CMD ["bun", "-e", "fetch('http://127.0.0.1:8090/healthz').then((r) => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"]

ENTRYPOINT ["bun", "run", "src/cli.ts"]
