# syntax=docker/dockerfile:1
#
# Jarvis OS production image (JOS-01D, ADR-0088).
#
# ### Pinned by digest, not by tag
#
# The base is pinned to an exact digest. A tag is a mutable pointer: `node:24.18.0-bookworm-slim`
# is republished whenever the Debian layer gets a security update, so two builds a week apart can
# produce different filesystems from identical source. That is fine for a laptop and wrong for a
# deployment artefact whose whole purpose is to be reproducible and rollback-able. The digest is
# recorded in ADR-0088 and in this file, and updating it is a reviewed change.
#
# ### What is deliberately NOT here
#
# No build-time secret, no `.env`, no auth configuration, no `.git`, no docs, no tests, no
# reconciliation reports. The auth JSON is bind-mounted read-only at run time and never enters an
# image layer — an image is copied, pushed and cached, and a secret baked into one is a secret you
# cannot revoke by deleting a file.
#
# Base: node:24.18.0-bookworm-slim
# Digest: sha256:6f7b03f7c2c8e2e784dcf9295400527b9b1270fd37b7e9a7285cf83b6951452d
ARG NODE_IMAGE=node@sha256:6f7b03f7c2c8e2e784dcf9295400527b9b1270fd37b7e9a7285cf83b6951452d
# Runtime is the exact owner-selected distroless image; builder stays Node 24.
ARG RUNTIME_IMAGE=gcr.io/distroless/nodejs22-debian13@sha256:c73ddeb03e1dc2d579aa111c83d6699c6b8b487e35c0c631d4a3a20229fc25ee

# ---------------------------------------------------------------------------------------------
# Builder
# ---------------------------------------------------------------------------------------------
FROM ${NODE_IMAGE} AS builder

# Exact pnpm, matching packageManager in the root manifest. Corepack pins it rather than resolving
# "whatever pnpm 11 means today", so the lockfile is interpreted by the version that wrote it.
ARG PNPM_VERSION=11.11.0
ENV COREPACK_ENABLE_DOWNLOAD_PROMPT=0
RUN corepack enable && corepack prepare "pnpm@${PNPM_VERSION}" --activate

WORKDIR /build

# Manifests and lockfile first, so a source-only change does not re-resolve the dependency graph.
COPY pnpm-workspace.yaml pnpm-lock.yaml package.json tsconfig.base.json tsconfig.json ./
COPY packages/aarohi-prompts/package.json packages/aarohi-prompts/
COPY packages/agent-flow-governance/package.json packages/agent-flow-governance/
COPY packages/agent-flow-orchestration/package.json packages/agent-flow-orchestration/
COPY packages/agent-flow-registry/package.json packages/agent-flow-registry/
COPY packages/agent-flow-trace-contract/package.json packages/agent-flow-trace-contract/
COPY packages/agent-runtime/package.json packages/agent-runtime/
COPY packages/anisha-prompts/package.json packages/anisha-prompts/
COPY packages/aos-intelligence/package.json packages/aos-intelligence/
COPY packages/client-intelligence/package.json packages/client-intelligence/
COPY packages/contracts/package.json packages/contracts/
COPY packages/control-plane-read-contract/package.json packages/control-plane-read-contract/
COPY packages/cross-system-scale-contract/package.json packages/cross-system-scale-contract/
COPY packages/core-service-availability-read/package.json packages/core-service-availability-read/
COPY packages/decision-intelligence/package.json packages/decision-intelligence/
COPY packages/digital-twin-simulation/package.json packages/digital-twin-simulation/
COPY packages/durable-orchestration-contracts/package.json packages/durable-orchestration-contracts/
COPY packages/governed-agent-handoff/package.json packages/governed-agent-handoff/
COPY packages/jao-action-registry/package.json packages/jao-action-registry/
COPY packages/jarvis-v1-production-profile/package.json packages/jarvis-v1-production-profile/
COPY packages/model-gateway/package.json packages/model-gateway/
COPY packages/model-reply-adapter/package.json packages/model-reply-adapter/
COPY packages/operator-api-contract/package.json packages/operator-api-contract/
COPY packages/operator-client-core/package.json packages/operator-client-core/
COPY packages/proactive-intelligence/package.json packages/proactive-intelligence/
COPY packages/prompt-registry/package.json packages/prompt-registry/
COPY packages/quickfurno-operator-command-contract/package.json packages/quickfurno-operator-command-contract/
COPY packages/quickfurno-operator-observation-contract/package.json packages/quickfurno-operator-observation-contract/
COPY packages/release-assurance-observation-contract/package.json packages/release-assurance-observation-contract/
COPY packages/riya-agent/package.json packages/riya-agent/
COPY packages/riya-conversation-continuity/package.json packages/riya-conversation-continuity/
COPY packages/riya-conversation-evolution/package.json packages/riya-conversation-evolution/
COPY packages/riya-model-interaction/package.json packages/riya-model-interaction/
COPY packages/riya-prompts/package.json packages/riya-prompts/
COPY packages/worker-observation-contract/package.json packages/worker-observation-contract/
COPY apps/jarvis-os/package.json apps/jarvis-os/

# `--frozen-lockfile` is the supply-chain contract: the lockfile is authoritative, and a manifest
# that drifted from it fails the build rather than silently resolving something new. Every root
# policy (minimumReleaseAge, strictPeerDependencies, engineStrict, onlyBuiltDependencies: [])
# applies here exactly as it does locally, because they live in pnpm-workspace.yaml.
RUN pnpm install --frozen-lockfile --filter @qf-jarvis/jarvis-os... --filter .

# Copy exactly the framework-neutral workspaces Jarvis OS imports. Keep this list explicit:
# adding a new workspace dependency must update this image boundary and its containment test.
COPY packages/aarohi-prompts packages/aarohi-prompts
COPY packages/agent-flow-governance packages/agent-flow-governance
COPY packages/agent-flow-orchestration packages/agent-flow-orchestration
COPY packages/agent-flow-registry packages/agent-flow-registry
COPY packages/agent-flow-trace-contract packages/agent-flow-trace-contract
COPY packages/agent-runtime packages/agent-runtime
COPY packages/anisha-prompts packages/anisha-prompts
COPY packages/aos-intelligence packages/aos-intelligence
COPY packages/client-intelligence packages/client-intelligence
COPY packages/contracts packages/contracts
COPY packages/control-plane-read-contract packages/control-plane-read-contract
COPY packages/cross-system-scale-contract packages/cross-system-scale-contract
COPY packages/core-service-availability-read packages/core-service-availability-read
COPY packages/decision-intelligence packages/decision-intelligence
COPY packages/digital-twin-simulation packages/digital-twin-simulation
COPY packages/durable-orchestration-contracts packages/durable-orchestration-contracts
COPY packages/governed-agent-handoff packages/governed-agent-handoff
COPY packages/jao-action-registry packages/jao-action-registry
COPY packages/jarvis-v1-production-profile packages/jarvis-v1-production-profile
COPY packages/model-gateway packages/model-gateway
COPY packages/model-reply-adapter packages/model-reply-adapter
COPY packages/operator-api-contract packages/operator-api-contract
COPY packages/operator-client-core packages/operator-client-core
COPY packages/proactive-intelligence packages/proactive-intelligence
COPY packages/prompt-registry packages/prompt-registry
COPY packages/quickfurno-operator-command-contract packages/quickfurno-operator-command-contract
COPY packages/quickfurno-operator-observation-contract packages/quickfurno-operator-observation-contract
COPY packages/release-assurance-observation-contract packages/release-assurance-observation-contract
COPY packages/riya-agent packages/riya-agent
COPY packages/riya-conversation-continuity packages/riya-conversation-continuity
COPY packages/riya-conversation-evolution packages/riya-conversation-evolution
COPY packages/riya-model-interaction packages/riya-model-interaction
COPY packages/riya-prompts packages/riya-prompts
COPY packages/worker-observation-contract packages/worker-observation-contract
COPY apps/jarvis-os apps/jarvis-os

# Workspace packages export built `dist` files, so compile them in dependency order before Next
# traces the standalone application.
RUN pnpm --filter @qf-jarvis/jarvis-os... build

# ---------------------------------------------------------------------------------------------
# Runtime
# ---------------------------------------------------------------------------------------------
# Minimal account metadata only. Numeric host mount ownership is unchanged.
RUN printf 'root:x:0:0:root:/root:/nonexistent\njarvis:x:10001:10001:jarvis:/nonexistent:/nonexistent\nnobody:x:65534:65534:nobody:/nonexistent:/nonexistent\n' > /tmp/qfj-passwd \
 && printf 'root:x:0:\njarvis:x:10001:\nnobody:x:65534:\n' > /tmp/qfj-group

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

ENV NODE_ENV=production \
    HOSTNAME=0.0.0.0 \
    PORT=3000 \
    NEXT_TELEMETRY_DISABLED=1

WORKDIR /app

# Next's standalone output plus the two directories it does not include.
#
# `standalone` contains a minimal `node_modules` traced from the actual import graph — which is why
# the monorepo trace is proved by a test rather than assumed: `@qf-jarvis/control-plane-read-contract`
# is a workspace link, and a tracer that missed it would produce an image that builds cleanly and
# crashes with MODULE_NOT_FOUND on first request.
COPY --from=builder --chown=10001:10001 /build/apps/jarvis-os/.next/standalone ./
COPY --from=builder --chown=10001:10001 /build/apps/jarvis-os/.next/static ./apps/jarvis-os/.next/static

# There is deliberately no `public/` copy: Jarvis OS ships no static assets outside `.next`. Adding
# a COPY for a directory that does not exist fails the build, and creating an empty one to satisfy
# a template would be worse -- an unreviewed public-file drop point in a hardened image.

USER 10001:10001

EXPOSE 3000

# Liveness ONLY: "the Node process answers HTTP".
#
# It deliberately does not mean the auth configuration is valid, TLS works, DNS resolves, or Core
# and coreAutomation are reachable — none of which this container can honestly assess. `/login` is used
# because it is the one route that is public by design, so a healthy answer needs no credential.
# Node's built-in fetch is used rather than installing curl: a health probe is not a reason to add
# a binary with its own CVE stream to a hardened image.
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD ["/nodejs/bin/node", "-e", "fetch('http://127.0.0.1:3000/login').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"]

# Standalone emits the server at the app's path inside the traced tree.
CMD ["/nodejs/bin/node", "apps/jarvis-os/server.js"]

# OCI metadata. `revision` is the exact Git SHA the image was built from, so a running container
# can be checked against the merged commit it is supposed to be.
ARG GIT_SHA=unknown
LABEL org.opencontainers.image.title="qf-jarvis-os" \
      org.opencontainers.image.description="QF Jarvis OS operator control plane (read-only surface; QuickFurno Core authorizes)" \
      org.opencontainers.image.source="https://github.com/quickfurno-maker/qf-jarvis" \
      org.opencontainers.image.revision="${GIT_SHA}" \
      org.opencontainers.image.licenses="UNLICENSED" \
      org.opencontainers.image.base.name="gcr.io/distroless/nodejs22-debian13" \
      org.opencontainers.image.base.digest="sha256:c73ddeb03e1dc2d579aa111c83d6699c6b8b487e35c0c631d4a3a20229fc25ee"
