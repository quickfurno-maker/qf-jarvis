# syntax=docker/dockerfile:1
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
COPY apps/api ./apps/api
COPY apps/proactive-worker ./apps/proactive-worker
COPY apps/worker ./apps/worker
COPY apps/quickfurno-gateway ./apps/quickfurno-gateway
COPY scripts/copy-sql-assets.mjs ./scripts/copy-sql-assets.mjs

RUN pnpm install --frozen-lockfile --filter @qf-jarvis/api... --filter @qf-jarvis/quickfurno-gateway... --filter .
RUN pnpm --filter @qf-jarvis/api... build && node scripts/copy-sql-assets.mjs

# Production image needs package manifests + dist only. Remove TypeScript sources/tests from the
# copied workspace packages after build while preserving pnpm's workspace symlink layout.
RUN find packages apps/api apps/proactive-worker apps/worker apps/quickfurno-gateway -type d \( -name src -o -name tests \) -prune -exec rm -rf '{}' + \
 && find packages apps/api apps/proactive-worker apps/worker apps/quickfurno-gateway -type f \( -name '*.tsbuildinfo' -o -name '*.map' \) -delete

# Minimal account metadata only. Numeric host mount ownership is unchanged.
RUN printf 'root:x:0:0:root:/root:/nonexistent\nworker:x:10003:10002:worker:/nonexistent:/nonexistent\nnobody:x:65534:65534:nobody:/nonexistent:/nonexistent\n' > /tmp/qfj-passwd \
 && printf 'root:x:0:\nworker:x:10002:\nnobody:x:65534:\n' > /tmp/qfj-group

FROM ${RUNTIME_IMAGE} AS runtime

# Clear inherited node-only ENTRYPOINT to preserve explicit Compose/operator argv.
ENTRYPOINT []
ENV PATH=/nodejs/bin:/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin
COPY --from=builder /tmp/qfj-passwd /etc/passwd
COPY --from=builder /tmp/qfj-group /etc/group

ENV NODE_ENV=production
WORKDIR /app

COPY --from=builder --chown=10003:10002 /build/node_modules ./node_modules
COPY --from=builder --chown=10003:10002 /build/packages ./packages
COPY --from=builder --chown=10003:10002 /build/apps/api ./apps/api
COPY --from=builder --chown=10003:10002 /build/apps/proactive-worker ./apps/proactive-worker
COPY --from=builder --chown=10003:10002 /build/apps/worker ./apps/worker
COPY --from=builder --chown=10003:10002 /build/apps/quickfurno-gateway ./apps/quickfurno-gateway

USER 10003:10002
CMD ["/nodejs/bin/node", "apps/api/dist/bin/run-quickfurno-whatsapp-production-worker.js", "--config", "/run/secrets/qf-jarvis-whatsapp-worker.json", "--enable-aos-shadow"]

ARG GIT_SHA=unknown
LABEL org.opencontainers.image.title="qf-jarvis-quickfurno-worker" \
      org.opencontainers.image.description="Private evidence-gated QuickFurno WhatsApp worker with governed Groq or OpenAI Luna/Sol inference" \
      org.opencontainers.image.source="https://github.com/quickfurno-maker/qf-jarvis" \
      org.opencontainers.image.revision="${GIT_SHA}" \
      org.opencontainers.image.licenses="UNLICENSED" \
      org.opencontainers.image.base.name="gcr.io/distroless/nodejs22-debian13" \
      org.opencontainers.image.base.digest="sha256:c73ddeb03e1dc2d579aa111c83d6699c6b8b487e35c0c631d4a3a20229fc25ee"
