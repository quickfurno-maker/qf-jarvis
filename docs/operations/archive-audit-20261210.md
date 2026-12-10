# JARVIS archive audit — 10 December 2026

Scope: repository evidence at d1be48e6fd7a8bee961caab82cfea2ed1962f1d7, not a production inventory. Report only. No files, images, containers, history, credentials, services, CI checks or runtime configuration have been removed or changed. No deployment or activation. A previously prepared local archive experiment is explicitly excluded from this PR.

## Findings

| Lane / component | Recommendation | Evidence / dependency |
| --- | --- | --- |
| LiveKit voice agent | Candidate for future archival review; do not park today | Standalone `apps/livekit-voice-agent`; root `tsconfig.json` references its build; `deploy/livekit-voice-agent/Dockerfile` builds and copies the package; its deploy script exists. Confirm absence of live traffic, image references, operators and rollback consumers before changing build/deploy paths. |
| Standalone Temporal worker | Candidate for future archival review; do not park today | `apps/temporal-worker` is a separate app but root TypeScript references it. API still uses durable orchestration contracts and Temporal client. Keep its source, contracts and tests. |
| Digital twin simulation | Retain | Dependencies of `packages/agent-flow-governance` and `packages/aos-governance-integration`; `deploy/jarvis-os/Dockerfile` copies manifest (line 55) and source (line 99). |
| Proactive intelligence / proactive-worker | Retain | `apps/api/package.json` and `apps/jarvis-os/package.json` carry relevant dependencies. `deploy/quickfurno-worker/Dockerfile` copies proactive-worker at lines 15 and 57; root TypeScript references it. |
| Jarvis runtime / JAO coordinator | Retain | `packages/jarvis-runtime`, API, worker, Riya web conversation service and Postgres continuity/state packages still participate in dependency graph; preserve the active Riya turn coordinator and runtime contracts. |
| Temporal client / durable orchestration contracts | Retain | API and orchestration packages still depend on them; independent of whether standalone Temporal worker is serving. |
| Kabir, Jitin, Meera, Arjun, Veer | Retain compatibility; no independent application found to park | Seven app roots at the audited revision: api, jarvis-os, livekit-voice-agent, proactive-worker, quickfurno-gateway, temporal-worker, worker. Actor/system identifiers are present in contracts, fixtures and tests. Do not remove those identifiers. |
| Aarohi | Retain; OFF | Owner launch scope excludes Aarohi. No activation or removal. |
| Riya, Anisha, gateway, worker, shared signed contracts | Retain | Active launch dependencies. Preserve all existing default-off controls and signed release/rollback evidence. |
| Old jarvis-os container | Separate Claude-owned operational decision | Repo audit cannot establish which containers are live or safe to retire. No live inspection performed; no container stop/removal authorized. |

## Evidence and next decision

Read-only inspection: `git ls-tree -d --name-only <revision>:apps`; `git grep -l` on package manifests for digital-twin, proactive, runtime and orchestration dependencies; `git grep -n` on Dockerfiles and root TypeScript build references; actor-name references in versioned contracts/negative fixtures. Source evidence is pinned above. This is not an exhaustive runtime reachability or filesystem backup audit.

Before any future archive execution: Claude independently verifies deployed images/containers, traffic, service dependencies and rollback requirements; owner explicitly approves a named change; run exact-set containment, image, CI and rollback tests. Retain source/history, signed fixtures, lockfile entries, and backups. No deletions, disabling, build exclusions or dependency changes in this report.
