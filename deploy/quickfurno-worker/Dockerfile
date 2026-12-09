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

# Temporary Debian security overlay; mirror Core #735 (4fb05f5).
# Verify signed apt metadata, exact package versions and every extracted file.
# amd64 only: fail closed rather than copy the wrong architecture's libraries.
FROM node@sha256:cf8b3006b7a76f12dee020c7937e045a55cb9080456a26b480e2f536968eb1b5 AS pkg-refresh
RUN test "$(dpkg --print-architecture)" = amd64
RUN set -eu; apt-get -o APT::Update::Error-Mode=any -o Acquire::AllowInsecureRepositories=false update; cd /tmp; apt-get -o APT::Get::AllowUnauthenticated=false download libssl3t64=3.5.10-1~deb13u1; deb=libssl3t64_3.5.10-1~deb13u1_amd64.deb; mkdir -p /refresh/ctl /refresh/var/lib/dpkg/status.d; dpkg-deb -x "$deb" /refresh; dpkg-deb -e "$deb" /refresh/ctl; cd /refresh; md5sum --quiet -c ctl/md5sums; grep -qx 'Version: 3.5.10-1~deb13u1' ctl/control; cp ctl/control var/lib/dpkg/status.d/libssl3t64; cp ctl/md5sums var/lib/dpkg/status.d/libssl3t64.md5sums; rm -rf ctl
RUN set -eu; cd /tmp; apt-get -o APT::Get::AllowUnauthenticated=false download libc6=2.41-12+deb13u6; deb=libc6_2.41-12+deb13u6_amd64.deb; mkdir -p /libc-refresh/ctl; dpkg-deb -x "$deb" /libc-refresh; dpkg-deb -e "$deb" /libc-refresh/ctl; cd /libc-refresh; md5sum --quiet -c ctl/md5sums; grep -qx 'Version: 2.41-12+deb13u6' ctl/control; cp ctl/control /refresh/var/lib/dpkg/status.d/libc6; cp ctl/md5sums /refresh/var/lib/dpkg/status.d/libc6.md5sums; cp -a usr/lib/x86_64-linux-gnu/. /refresh/usr/lib/x86_64-linux-gnu/; mkdir -p /refresh/usr/share/doc; cp -a usr/share/doc/libc6 /refresh/usr/share/doc/libc6; cd /; rm -rf /libc-refresh

FROM ${RUNTIME_IMAGE} AS runtime
COPY --from=pkg-refresh --chown=0:0 /refresh/usr/lib/x86_64-linux-gnu/ /usr/lib/x86_64-linux-gnu/
COPY --from=pkg-refresh --chown=0:0 /refresh/var/lib/dpkg/status.d/ /var/lib/dpkg/status.d/
COPY --from=pkg-refresh --chown=0:0 /refresh/usr/share/doc/libssl3t64/ /usr/share/doc/libssl3t64/
COPY --from=pkg-refresh --chown=0:0 /refresh/usr/share/doc/libc6/ /usr/share/doc/libc6/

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
