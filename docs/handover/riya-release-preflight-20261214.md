# Riya release preparation — 14 December 2026

**Operator: Claude. PREPARATION ONLY.** Every host read, offline replay and live acceptance is NOT RUN in this handover. This checklist does not deploy, activate, publish knowledge, change configuration, run production migrations, access secret contents or approve a release. Do not run the one-command release program during preparation; it has no preparation-only flag.

Source: [WO-R2/R3 runbook, #407 exact draft](https://github.com/quickfurno-maker/qf-jarvis/blob/9bf28201c7778cd0833595098b2d6626218b758c/docs/operations/wo-r2-r3-production-release-20261213.md). Its original target 945ef8fb48ff92b7a8e1e9c26963007d8bbe13be remains a historical reviewed target, not authorization for the newer main. New candidate identities observed on 14 December:

- JARVIS main: `fdc8ab6e0cdd60c5acf0d12b7f726465666474c6`, [CI 49201072628](https://github.com/quickfurno-maker/qf-jarvis/actions/runs/49201072628) success; [supply-chain 49201072642](https://github.com/quickfurno-maker/qf-jarvis/actions/runs/49201072642) success; [signed publication artifact 16713260859](https://github.com/quickfurno-maker/qf-jarvis/actions/runs/49201072642/artifacts/16713260859), not expired at review. ZIP metadata digest `sha256:d8d79c813a0389cba690eb4a5aec3870727fcadffc9186969f64d824d6c28c13`.
- Core main: `d7a9828cedc5a3fbb648b94bb7eff021e5c7e8eb`, with WO-R2 [#816](https://github.com/quickfurno-maker/quickfurno-marketplace/pull/816) and WO-AD1 #833 merged. Confirm approved signed Core artifact and actual host baseline; do not assume the latest Core image is authorized.
- Original Riya owner corpus: `knowledge.quickfurno.riya.owner.v1.20261207`, 11 records, SHA-256 `f70e9d53ade433fe9e656dbb0377f19dcb809c8bed819812d7caa6152f03d4d9`. No new owner corpus publication.
- Open Anisha drafts #408–#412 and #416 are not part of this main artifact. Keep them separate.

## 1. Read-only source and artifact checks (operator workstation)

Use a fresh private directory and existing authorized GitHub access. These commands download and verify only. If main has advanced, stop and obtain new exact-head review instead of selecting a different artifact automatically.

```bash
set -euo pipefail
umask 077
JARVIS=quickfurno-maker/qf-jarvis
CORE=quickfurno-maker/quickfurno-marketplace
SOURCE_SHA=fdc8ab6e0cdd60c5acf0d12b7f726465666474c6
CORE_SHA=d7a9828cedc5a3fbb648b94bb7eff021e5c7e8eb
test "$(gh api "repos/$JARVIS/branches/main" --jq .commit.sha)" = "$SOURCE_SHA"
test "$(gh api "repos/$CORE/branches/main" --jq .commit.sha)" = "$CORE_SHA"
gh pr view 816 -R "$CORE" --json state,mergeCommit
for RUN in 49201072628 49201072642; do
  gh run view "$RUN" -R "$JARVIS" --json headSha,status,conclusion
  test "$(gh run view "$RUN" -R "$JARVIS" --json headSha --jq .headSha)" = "$SOURCE_SHA"
  test "$(gh run view "$RUN" -R "$JARVIS" --json conclusion --jq .conclusion)" = success
done
DOWNLOADS="$(mktemp -d)"
gh run download 49201072642 -R "$JARVIS" \
  -n "jarvis-published-$SOURCE_SHA" -D "$DOWNLOADS"
cosign version
```

Native Cosign v3 only:

```bash
IDENTITY='https://github.com/quickfurno-maker/qf-jarvis/.github/workflows/scale-container-supply-chain.yml@refs/heads/main'
ISSUER='https://token.actions.githubusercontent.com'
cosign verify-blob --bundle "$DOWNLOADS/riya-release-package.sigstore.json" \
  --certificate-identity "$IDENTITY" --certificate-oidc-issuer "$ISSUER" \
  "$DOWNLOADS/riya-release-package.tar.gz"
```

If only Cosign v2 is installed, use the exact pinned v3.0.6 image documented in [release-one-command.md](https://github.com/quickfurno-maker/qf-jarvis/blob/fdc8ab6e0cdd60c5acf0d12b7f726465666474c6/deploy/phase15/release-one-command.md); do not weaken verification or use a mutable tag. If native v3 verification fails, stop. No host package upgrade.

```bash
(
  cd "$DOWNLOADS"
  test "$(wc -l < riya-release-package.sha256)" -eq 1
  grep -Eq '^[0-9a-f]{64}  riya-release-package\.tar\.gz$' riya-release-package.sha256
  sha256sum -c riya-release-package.sha256
)
tar -tvzf "$DOWNLOADS/riya-release-package.tar.gz"
```

Review every archive member before extraction; reject absolute/traversing paths, links, special files or unexpected top-level content. After that review only:

```bash
RELEASE_PACKAGE="$(mktemp -d)"
tar -xzf "$DOWNLOADS/riya-release-package.tar.gz" \
  -C "$RELEASE_PACKAGE" --no-same-owner --no-same-permissions
RELEASE_PACKAGE="$RELEASE_PACKAGE/riya-release-package"
test "$(cat "$RELEASE_PACKAGE/SOURCE_SHA")" = "$SOURCE_SHA"
(cd "$RELEASE_PACKAGE" && sha256sum -c SHA256SUMS)
```

- [ ] Record exact packet, signature, per-file hashes, immutable image refs, image signature/attestation receipts, SBOM and vulnerability review. Follow #407 and the pinned one-command guide for verification; do not execute the packaged script.
- [ ] Compare actual current/previous manifests, active slot, image revisions/digests, config/seal hash, READY, AOS/AGNI and active corpus against the supported baseline; obtain redacted read-only observations through the existing operator procedure. Do not print config, environment dumps or key contents.
- [ ] Confirm schema/ledger and least-privilege roles: existing 0020 ordinary turn support, 0021 vendor support, 0022 optional client lead UUID; no migration or grant in this prep.
- [ ] Stop if current Anisha vendor mode is AI_ASSISTED or SEALED_FAQ, Riya is not the original sealed HYBRID corpus, or any required baseline is different. The signed controller refuses these baselines. Require a separately reviewed recovery plan.

## 2. Offline regression commands

Run in disposable, non-production checkouts of the exact JARVIS and Core heads above, with their existing test dependencies and disposable services. Never point these tests at production. Check the local source SHA before running them.

JARVIS:

```bash
test "$(git rev-parse HEAD)" = fdc8ab6e0cdd60c5acf0d12b7f726465666474c6
pnpm install --frozen-lockfile
pnpm build
pnpm exec vitest run \
  apps/api/src/tests/quickfurno-whatsapp-riya-hybrid-runtime.test.ts \
  apps/api/src/tests/riya-model-release.test.ts \
  apps/api/src/tests/credential-containment.test.ts \
  apps/api/src/tests/shadow-containment.test.ts
```

Core (the exact WO-R2 commands from #816):

```bash
test "$(git rev-parse HEAD)" = d7a9828cedc5a3fbb648b94bb7eff021e5c7e8eb
node --import ./scripts/mvp/loader/register.mjs --test \
  scripts/mvp/vendor/*riya*.test.mjs scripts/mvp/vendor/cross-sell.test.mjs
node --test scripts/mvp/launch/riya*.test.cjs
npm run test:mvp:whatsapp-jarvis
npm run test:client-journey:phase2-riya
npm run typecheck
npm run lint
npm run build
```

With the already authorized disposable PostgreSQL 17.10 Alpine fixture only, also run `python3 -B scripts/release/test_riya_direct_routing_pg17.py` and `python3 -B scripts/release/test_qf_riya_atomic_projection_pg17.py`. These create test resources; skip and mark NOT RUN if the disposable environment is absent. Never apply `ops/production/db-changes/20261213_qf_riya_routing_v1.sql` in preparation. A passing synthetic replay is not delivered-message evidence.

## 3. Flag and admission checklist — read, do not set

Read actual effective configuration privately. Record only modes, booleans, counts and approved opaque evidence references; never print phone hashes or credentials. Preserve current authorized lanes, the existing matching hold and all authority gates. Do not change settings during this checklist.

| Flag or worker field                                  | Required posture before later isolated acceptance                                                     |
| ----------------------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| Core `QF_RIYA_CLIENT_NUMBER_DIRECT_ROUTING`           | false in prep; later true only with separately authorized test-sender isolation and exact R2/R3 pair. |
| Core `QF_RIYA_JOURNEY_V2_ENABLED`                     | true for the later isolated journey test, not an instruction to change a live flag now.               |
| Core `QF_RIYA_JOURNEY_V2_SCOPE`                       | test_phones during later isolated test.                                                               |
| Core `QF_RIYA_JOURNEY_V2_TEST_DESTINATION_HASHES`     | only approved test recipient hashes; record count only.                                               |
| Core `QF_RIYA_LEAD_MATCHING_ENABLED`                  | false during test.                                                                                    |
| Core `QF_RIYA_LEADS_HOLD_ASSIGNMENT`                  | true during test.                                                                                     |
| JARVIS `agentLanes`                                   | RIYA and ANISHA only, as existing authorized baseline; no AAROHI.                                     |
| JARVIS `knowledge.mode` and revision                  | HYBRID, exact existing Riya owner-v1 corpus.                                                          |
| JARVIS `vendorSupport.mode`                           | absent or TICKET_ONLY for this procedure.                                                             |
| JARVIS `anishaV2.enabled`                             | absent or false; no V2 prospect admission or tool loop.                                               |
| JARVIS `coreToolsV1.JARVIS_CORE_TOOLS_MODE` and flags | OFF or absent; every individual flag false.                                                           |
| JARVIS `decisionIntelligence.mode`                    | DISABLED.                                                                                             |
| JARVIS `aosShadow`                                    | preserve already authorized bounded shadow; no expansion.                                             |

Keep Core's ordinary admission paused and reconcile accepted turns, in-flight/outbox and prior prospect turns before any later change. The journey test-phone scope alone does NOT isolate the global direct-routing flag. Independently prove the actual ingress/admission restriction, sender binding, consent, takeover, opt-out and matching hold. Keep Anisha V2, Aarohi outreach/inbound, ad attribution/new conversion flags and new knowledge promotion OFF unless a separate approval already controls them. Do not disable an existing authorized path just to pass this checklist.

## 4. Four mandatory failed-chat regressions

All are NOT RUN until actually observed. Execute only after separately authorized activation on an isolated approved client test sender, or use a disposable signed replay during preparation. Start fresh conversations except the stated continuations. Never send a test to a real customer. Retain the redacted JARVIS enqueue/processing, actor, model/fallback, Core outbox and provider acknowledgment per turn. The expected behavior below is a review rubric, not exact required prose.

| Test | Exact incoming text           | Acceptance                                                                                                                                                                                                                                                              |
| ---- | ----------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| R1   | Hello sir                     | Natural greeting from Riya, no repeated concierge menu; invite home-project help. New first-contact without subjectRef is permitted only on the authorized bounded R3 route.                                                                                            |
| R2   | How are you                   | Continue R1 naturally; answer small talk and invite project need, no forced menu or invented account/consent state.                                                                                                                                                     |
| R3   | Mujhe interior design chahiye | Independent chat, optionally one legacy menu in fixture history. Recognize interior design in Hinglish and ask the next missing project detail. Follow with Wakad, 2 BHK flat, 3 lakh, Next month; retain facts, no additional menu, no unapproved write or assignment. |
| R4   | Kal konsa din hai             | Correct tomorrow weekday from the trusted Asia/Kolkata clock; friendly redirect to home project, no fabricated journey/consent. Record whether Core deterministic response or actual JARVIS reply.                                                                      |

For R4, compute expected weekday at the actual test time, not the old incident timestamp:

```bash
TZ=Asia/Kolkata date '+%Y-%m-%d %H:%M:%S %Z'
TZ=Asia/Kolkata date -d tomorrow '+%A'
```

If tested on 14 December 2026 IST, tomorrow is Tuesday, 15 December. Core calendar fallback alone cannot prove strict #401 JARVIS incident acceptance: record actual route and delivery, mark missing JARVIS processing FAIL/INCONCLUSIVE for that strict score. All four texts and follow-ups must pass; also run the remaining independent language/menu, FAQ, quote, consent, correction, takeover/opt-out and replay scenarios in #407's ten-run table before later live approval. Any unexpected recipient, repeat menu, ungrounded fact, duplicate send or unintended assignment blocks release.

## 5. Stop here — no release

- [ ] Record source and Core peer identity, CI, artifact checks, current baseline and effective flag posture, exact test sender scope proof, offline results and open issues.
- [ ] Obtain the actual owner decision on the exact target and separate Core authorization; do not synthesize acceptance. Confirm previous recovery pair and rollback plan.
- [ ] For a later release, follow the reviewed 15-step #407 sequence, with real source-bound gates, both role preflights, active corpus verification, six-case model evaluation, independent review and matched seal/config. The one-command script is execution-only and must NOT run from this prep document.
- [ ] Record all required live tests as PASS, FAIL or INCONCLUSIVE, with evidence. No general admission, matching, deployment or release approval follows from this checklist.
