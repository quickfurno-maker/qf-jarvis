# Distroless runtime follow-up — operator review only

Owner/Claude direction, 9 Dec 2026. Runtime base for OS, gateway and worker is exactly `gcr.io/distroless/nodejs22-debian13@sha256:c73ddeb03e1dc2d579aa111c83d6699c6b8b487e35c0c631d4a3a20229fc25ee` (same pin as Core). The registry manifest is multi-platform; isolated local execution of this pinned image returned Node v22.23.5.

## Runtime/build split and security

- The builder remains the existing pinned Node 24.18.0 image, with exact pnpm, frozen lock, strict peers, release-age policy and denied install scripts unchanged. Do not change root engine requirements or development/CI Node version. The owner-requested Node 22 runtime is a different major from the build toolchain; test the real image rather than assume compatibility from a successful TypeScript build.
- Final images have no runtime RUN instructions, shell, apt installation or package-manager executable. Only application artifacts and minimal public account metadata are copied from the builder; no shadow files or credentials. The existing numeric UID:GID pairs 10001:10001, 10002:10002 and 10003:10002 remain. OS supplementary group and mounts/permissions are unchanged.
- Clear the distroless inherited ENTRYPOINT explicitly; use exec-form absolute Node commands, exec-form Node liveness probes, and PATH including /nodejs/bin. Existing explicit Compose role commands and one-shot migration/model CLIs use node on PATH. Host controller remains Bash; no container shell is needed. Replace UID/GID/group proofs with Node built-ins. No new worker port or health/activation authority.
- Both image certification workflows execute a credential-free, network-isolated, read-only runtime test on each exact image, proving actual Node version, identities, no shell/toolchain utilities, CA availability, OS login, a synthetic local gateway startup/health response, and the worker's production import graph plus migration asset and release CLI imports. Existing disabled-Aarohi smoke remains. These are not live production DB, provider, authentication or activation acceptance.
- Preserve #363's full HIGH/CRITICAL Trivy reports and hard gate for fixable vulnerabilities. Record actual candidate counts per image, not a predicted count. If a base still has findings, disclose them and any available fixes; do not ignore or downgrade them.

## Integration and rollback

This follow-up depends on #363's exact reviewed security changes. Both remain PR-only; Claude reviews and merges only after owner MERGE. If #363 is merged first by squash, reconcile the follow-up against the new main and rerun exact-head checks. No separate LiveKit voice-agent image change or activation.

Before installation of the actual signed combined main candidate, verify complete scans and release evidence. Claude runs existing held procedure and confirms OS login and protected authentication, gateway signed ingress and Core reads, worker held READY and current model/knowledge seal, migration 0021 state, mounted CA/key/config access, kill-switch, queue/DB compatibility and actual test-recipient delivery. Capture baseline and use matching config/seal and previous signed digests on rollback. Never substitute this PR image for signed main. No live commands performed by ChatGPT.
