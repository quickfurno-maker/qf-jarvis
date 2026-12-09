# syntax=docker/dockerfile:1
# Dedicated QuickFurno <-> Jarvis machine gateway.
ARG NODE_IMAGE=node@sha256:6f7b03f7c2c8e2e784dcf9295400527b9b1270fd37b7e9a7285cf83b6951452d
# Runtime is the exact owner-selected distroless image; builder stays Node 24.
ARG RUNTIME_IMAGE=gcr.io/distroless/nodejs22-debian13@sha256:c73ddeb03e1dc2d579aa111c83d6699c6b8b487e35c0c631d4a3a20229fc25ee

FROM ${NODE_IMAGE} AS builder
ARG PNPM_VERSION=11.11.0
ENV COREPACK_ENABLE_DOWNLOAD_PROMPT=0
RUN corepack enable && corepack prepare "pnpm@${PNPM_VERSION}" --activate
WORKDIR /build

COPY pnpm-workspace.yaml pnpm-lock.yaml package.json tsconfig.base.json tsconfig.json ./
COPY packages ./packages
COPY apps/quickfurno-gateway ./apps/quickfurno-gateway
RUN pnpm install --frozen-lockfile --filter @qf-jarvis/quickfurno-gateway... --filter .
RUN pnpm --filter @qf-jarvis/quickfurno-gateway... build

# Keep only runtime artifacts while preserving pnpm workspace symlink targets.
RUN find packages apps/quickfurno-gateway -type d \( -name src -o -name tests \) -prune -exec rm -rf '{}' + \
 && find packages apps/quickfurno-gateway -type f \( -name '*.tsbuildinfo' -o -name '*.map' \) -delete

# Minimal account metadata only. Numeric host mount ownership is unchanged.
RUN printf 'root:x:0:0:root:/root:/nonexistent\ngateway:x:10002:10002:gateway:/nonexistent:/nonexistent\nnobody:x:65534:65534:nobody:/nonexistent:/nonexistent\n' > /tmp/qfj-passwd \
 && printf 'root:x:0:\ngateway:x:10002:\nnobody:x:65534:\n' > /tmp/qfj-group

FROM ${RUNTIME_IMAGE} AS runtime

# Clear inherited node-only ENTRYPOINT to preserve explicit Compose/operator argv.
ENTRYPOINT []
ENV PATH=/nodejs/bin:/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin
COPY --from=builder /tmp/qfj-passwd /etc/passwd
COPY --from=builder /tmp/qfj-group /etc/group

ENV NODE_ENV=production
WORKDIR /app
COPY --from=builder --chown=10002:10002 /build/node_modules ./node_modules
COPY --from=builder --chown=10002:10002 /build/packages ./packages
COPY --from=builder --chown=10002:10002 /build/apps/quickfurno-gateway ./apps/quickfurno-gateway
USER 10002:10002
EXPOSE 3100
HEALTHCHECK --interval=30s --timeout=3s --start-period=10s --retries=3 \
  CMD ["/nodejs/bin/node", "-e", "fetch('http://127.0.0.1:3100/healthz').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"]
CMD ["/nodejs/bin/node", "apps/quickfurno-gateway/dist/index.js"]

ARG GIT_SHA=unknown
LABEL org.opencontainers.image.title="qf-jarvis-quickfurno-gateway" \
      org.opencontainers.image.description="Signed machine-to-machine ingress for QuickFurno Core to Jarvis" \
      org.opencontainers.image.source="https://github.com/quickfurno-maker/qf-jarvis" \
      org.opencontainers.image.revision="${GIT_SHA}" \
      org.opencontainers.image.licenses="UNLICENSED" \
      org.opencontainers.image.base.name="gcr.io/distroless/nodejs22-debian13" \
      org.opencontainers.image.base.digest="sha256:c73ddeb03e1dc2d579aa111c83d6699c6b8b487e35c0c631d4a3a20229fc25ee"
