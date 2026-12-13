# WO-R2 + WO-R3: operator release runbook (13 December 2026)

**Operator: Claude only.** This is documentation for an already published release, not permission to deploy. No production command, live provider run, key read, database change or admission change was executed in preparing this document. A green build is not live acceptance. All operator-only evidence below is **NOT RUN** until actually observed.

## 1. Freeze the release pair

| Item | Exact identity / reviewed status |
| --- | --- |
| Reported JARVIS baseline (reverify on host) | `d1be48e6fd7a8bee961caab82cfea2ed1962f1d7` |
| Target JARVIS main at review, WO-R3 #404 | `945ef8fb48ff92b7a8e1e9c26963007d8bbe13be` |
| Source comparison | 25 commits ahead, 0 behind ([compare](https://github.com/quickfurno-maker/qf-jarvis/compare/d1be48e6fd7a8bee961caab82cfea2ed1962f1d7...945ef8fb48ff92b7a8e1e9c26963007d8bbe13be)) |
| Exact-head main CI | [49068466003](https://github.com/quickfurno-maker/qf-jarvis/actions/runs/49068466003), success |
| Exact-head Scale Container Supply Chain | [49068466013](https://github.com/quickfurno-maker/qf-jarvis/actions/runs/49068466013), build/certify and publish/sign both success |
| Download | [jarvis-published-945ef8fb48ff92b7a8e1e9c26963007d8bbe13be](https://github.com/quickfurno-maker/qf-jarvis/actions/runs/49068466013/artifacts/16656624329), artifact 16656624329, unexpired at review |
| Publication ZIP digest (GitHub metadata, not a substitute for packet verification) | `sha256:8076ae2a7f16a42201a61f259130b4c5857259aa2a460e133c646e69e75411bc` |
| Core WO-R2 #816 | `959fdb3cbc7d19df8e45cff39007f93a3110bf0a`, merged ([PR](https://github.com/quickfurno-maker/quickfurno-marketplace/pull/816)); Core operator must choose and verify the exact approved signed Core release containing this commit. |
| Observed Core main during review (not a deployment recommendation) | `56cf5cf1d17148d1a16c02ab49fa9f91723d98da` |
| Existing Riya corpus reused, not republished | `knowledge.quickfurno.riya.owner.v1.20261207`, 11 records, SHA256 `f70e9d53ade433fe9e656dbb0377f19dcb809c8bed819812d7caa6152f03d4d9` |

Target the pinned release, not whatever main becomes after this document merges. Any other head requires a new exact-head comparison, signed artifact and source-bound evidence. #401/#402/#403 and the cleanup/release-hardening draft PRs are separate changes, not in this artifact. Do not install their candidate knowledge or scripts as part of this pair.

### Non-negotiable baseline and coordination

Before changing anything, record the actual JARVIS current and previous manifests, active blue/green slot, running container revisions/digests, matching config/seal hashes and owner-approved corpus/pointer. Verify the worker is OpenAI Luna/Sol, exact RIYA and ANISHA lanes only, Riya HYBRID as above, vendorSupport absent or TICKET_ONLY. **If vendor support is already AI_ASSISTED or SEALED_FAQ, or the live baseline/corpus differs, STOP.** The signed script refuses those baselines. Do not downgrade Anisha, edit the script or relabel a seal to pass. Require a separately reviewed successor recovery plan including the exact previous vendor corpus, pointer, acceptance, seal/config and restoration proof. No new AI-assisted activation is part of WO-R3; do not append the optional Anisha flag.

Confirm Core and JARVIS flags from actual effective configuration, without printing credentials. Preserve existing authorized Riya lane, vendor TICKET_ONLY/absent mode and existing bounded AOS shadow; keep Anisha V2 canary, prospect V2 admission, Core tools, Aarohi inbound/outreach, JEV decision intelligence and new knowledge sync/promotion inactive. Confirm no experimental provider or new payment, support or assignment authority. Verify migration-ledger and role compatibility on both systems before enabling routing. Existing JARVIS 0020 schema is supported for ordinary turns, 0021 is required for vendor-support admissions, and 0022 adds the optional client lead UUID. Do not run migrations automatically or turn on Core tools: absent 0022 is compatible with ordinary turns without clientLeadId, malformed column type refuses startup, and clientLeadId-bearing turns conflict if the column is absent. Drain/reconcile existing prospect turns and in-flight/outbox effects before switching; never retry an uncertain write blindly.

Core WO-R2 direct routing defaults OFF (`QF_RIYA_CLIENT_NUMBER_DIRECT_ROUTING=false`). Claude/Codex independently review the actual Core image/commit, apply the approved Core SQL `ops/production/db-changes/20261213_qf_riya_routing_v1.sql` through the existing authorized migration procedure if required, check its exact hash, ledger, grants/RLS and read-back, and preserve the existing authoritative admission, privacy, takeover, consent, rescue and cross-sell fences. This runbook does not authorize a DB change. Record Core's exact peer release and rollback revision. Keep assignment/matching held and ordinary admission paused. Stage the Core release with the routing flag OFF. Do not enable direct routing against the old JARVIS Phase 4 worker: its unbound first-contact guard is precisely the known incident. Only after the target JARVIS worker is installed and verified held may the operator prepare the scoped Core test configuration; start the R2 route for the authorized tests only when both exact revisions are verified and the separate activation authorization is real. If the global flag cannot be contained to approved synthetic recipients through effective Core admission controls, stop rather than turn it on broadly.

## 2. Download and verify before executing

Use an approved operator workstation/session with GitHub CLI access or download the linked artifact in the browser. Use a fresh private, absolute directory. Do not use the build-only jarvis-release artifact, another run, a PR checkout, latest tags or an unsigned copied script. The publication artifact contains riya-release-package.tar.gz, riya-release-package.sha256, riya-release-package.sigstore.json, image references, phase15-release.json, SBOMs and review artifacts. Verify the packet on the operator host. Example shell (set DOWNLOADS to the actual fresh absolute directory; transfer the unmodified files using your existing approved procedure if downloading elsewhere):

```bash
set -euo pipefail
umask 077
SOURCE_SHA=945ef8fb48ff92b7a8e1e9c26963007d8bbe13be
DOWNLOADS="$(mktemp -d)"
gh run download 49068466013 -R quickfurno-maker/qf-jarvis \
  -n "jarvis-published-$SOURCE_SHA" -D "$DOWNLOADS"
```

Use the verifier from the [existing one-command procedure](../../deploy/phase15/release-one-command.md). With native Cosign v3:

```bash
IDENTITY='https://github.com/quickfurno-maker/qf-jarvis/.github/workflows/scale-container-supply-chain.yml@refs/heads/main'
ISSUER='https://token.actions.githubusercontent.com'
cosign version
cosign verify-blob --bundle "$DOWNLOADS/riya-release-package.sigstore.json" \
  --certificate-identity "$IDENTITY" --certificate-oidc-issuer "$ISSUER" \
  "$DOWNLOADS/riya-release-package.tar.gz"
```

If the installed version is not v3, use the existing guide's immutable Cosign v3.0.6 container with the download directory mounted read-only (not the Docker socket, credentials, home, or app secrets):

```bash
COSIGN_REF='ghcr.io/sigstore/cosign/cosign:v3.0.6@sha256:de9c65609e6bde17e6b48de485ee788407c9502fa08b8f4459f595b21f56cd00'
docker pull "$COSIGN_REF"
docker run --rm --read-only --user 0:0 --cap-drop ALL \
  --security-opt no-new-privileges:true \
  --tmpfs /tmp:rw,nosuid,nodev,noexec,size=128m --env HOME=/tmp \
  --env XDG_CACHE_HOME=/tmp/cache \
  --mount "type=bind,src=$DOWNLOADS,dst=/verified-input,readonly" \
  --workdir /verified-input "$COSIGN_REF" verify-blob \
  --bundle riya-release-package.sigstore.json \
  --certificate-identity "$IDENTITY" --certificate-oidc-issuer "$ISSUER" \
  riya-release-package.tar.gz
```

After successful signature verification, validate the single expected checksum entry and archive members (no absolute or traversing paths, symlinks, hardlinks or special files); extract only into a new private directory. Verify SHA256SUMS, SOURCE_SHA and the signed manifest. The example uses Node/Bash rather than jq. Retain all signatures, exact artifact and image-reference receipts. Do not continue on any verification failure.

```bash
(
  cd "$DOWNLOADS"
  test "$(wc -l < riya-release-package.sha256)" -eq 1
  grep -Eq '^[0-9a-f]{64}  riya-release-package\.tar\.gz$' riya-release-package.sha256
  sha256sum -c riya-release-package.sha256
)
RELEASE_PACKAGE="$(mktemp -d)"
# Inspect members before extraction. The signed script independently checks
# archive closure; do not extract an unexpected link or special member.
tar -tvzf "$DOWNLOADS/riya-release-package.tar.gz"
# Only after reviewing every member:
tar -xzf "$DOWNLOADS/riya-release-package.tar.gz" -C "$RELEASE_PACKAGE" \
  --no-same-owner --no-same-permissions
# The publication tar contains the top-level riya-release-package directory.
RELEASE_PACKAGE="$RELEASE_PACKAGE/riya-release-package"
test "$(cat "$RELEASE_PACKAGE/SOURCE_SHA")" = "$SOURCE_SHA"
(cd "$RELEASE_PACKAGE" && sha256sum -c SHA256SUMS)
```

Set ORIGINAL_RIYA_ACCEPTANCE to the existing real absolute source acceptance file for the active eleven-document release; verify the matching original approvedAt/corpus identity. Never generate a replacement just to satisfy the CLI. Verify the host path, the required controller capabilities and the owner-approved operation window. Keep only one release operator; no parallel promotions. The program creates fresh restricted directories under /srv/qf-jarvis/certification; do not pre-create or overwrite them.

```bash
sudo bash "$RELEASE_PACKAGE/deploy/phase15/release-one-command.sh" \
  --execute-reviewed-release "$SOURCE_SHA" "$DOWNLOADS" "$ORIGINAL_RIYA_ACCEPTANCE"
```

This invocation uses the signed 945ef8fb script, not the later draft phase-1-B script. Its 15 steps are the gates below.

## 3. Fifteen steps: action, required evidence and refusal

The script performs all mechanical steps. Claude supplies genuine independent evidence only when prompted. Retain source/run IDs, UTC timestamps, digest-bound receipts and redacted trace references in the operator-only audit. Do not copy raw chats, phones, credentials, private keys, config contents or DB rows into Git. Owner/model acceptance worksheets have their own schemas. For external gate files only, use this structure, with the real values supplied after reviewing the underlying evidence:

```json
{
  "decision": "REVIEW_REQUIRED",
  "sourceHeadSha": "945ef8fb48ff92b7a8e1e9c26963007d8bbe13be",
  "gate": "<printed gate>",
  "evidenceSha256": "<printed digest>",
  "reviewRef": "<actual immutable review locator>",
  "acceptedAt": "<actual UTC ISO timestamp with milliseconds>",
  "checks": {}
}
```

Set decision ACCEPT and required check booleans true only after the checks actually pass and an authorized decision exists; timestamps must be current, after this invocation starts and not in the future. Write the exact file the script requests and type ACCEPT interactively only after review. Missing/false/stale or mismatched evidence refuses; do not pipe automatic yes. Work directory: /srv/qf-jarvis/certification/one-command-945ef8fb48ff92b7a8e1e9c26963007d8bbe13be. Audit directory is the same name with -audit suffix, root-only.

| Gate | Mechanical step and how to obtain evidence |
| --- | --- |
| 01 | **Verify packet.** Retain successful artifact download and signature validation for the exact workflow identity/issuer, archive and per-file hashes, source and signed controller closure. Let script repeat all checks. No mutation. |
| 02 | **Verify images.** Let script resolve the immutable phase15 manifest refs and verify all three image signatures and phase15/package attestations, pull and check OCI source revision. Retain the exact refs/digests and signed publication receipt; inspect SBOM and vulnerability review. Confirm no mutable-tag substitute. |
| 03 | **Capture baseline.** Read back current/previous manifests and slot from /var/lib/qf-jarvis-phase15; actual container refs, config/seal hashes and modes, mounts, READY and active Riya pointer. Script saves baseline-manifest.json, baseline-state.json, baseline-config.json, baseline-seal.json and baseline.sha256 in audit. Compare actual baseline to d1be48e6, confirm supported TICKET_ONLY/absent vendor posture and flag matrix. Preserve the exact prior bundle and current Core peer release. Stop before hold if incompatible. |
| 04 | **Owner corpus acceptance.** Independently review exact-head CI, governed evaluation and mandatory red-team evidence (run missing path-filtered checks offline on the exact head); verify Core peer review and approvals. From owner-acceptance.REVIEW_REQUIRED.json in work, obtain the real Keshav source/corpus decision, then supply owner-acceptance.json with exact SHA, revision, digest and fresh acceptedAt/reviewRef. Original approval remains separate and unchanged. |
| 05 | **Core hold, drain, worker stop.** Codex/Claude pause admissions, reconcile accepted/in-flight/outbox and prior prospect turns, establish exclusive operator, verify schema/ledger compatibility and R2 flag OFF. Supply core-held.json against the printed baseline checksum-list digest. Script applies hold, proves it and stops worker. Keep matching held; verify any external Core deployment separately. |
| 06 | **Role preflights.** Script uses the exact target image and existing private one-shot operator config/key mounts, creates fresh source-bound configs, runs both ingestor and runtime role preflights. Read preflight-ingestor/riya-knowledge-preflight.json and preflight-runtime/riya-knowledge-preflight.json: PREFLIGHT_OK, exact source/revision/corpus, role, privilege and schema checks. No new grant or key, no secret output. |
| 07 | **Reuse corpus.** Inspect verify-ingestor/riya-knowledge-verify.json and verify-runtime/riya-knowledge-verify.json: VERIFIED, SEALED exact 11 owner-v1 records/chunks, expected embeddings/dimension/schema checksum, original approval timestamp and same active pointer before/after; verify original decision against stored evidence. No republish, re-embed or pointer switch. |
| 08 | **Live six-case model evaluation.** Script executes the existing evaluation CLI with exact target source, actual approved OpenAI binding and approved Riya corpus; the six cases cover RIYA/ANISHA/AAROHI across Luna/Sol. The latter is certification only, not serving enablement. Review model-evaluation/riya-model-evaluation.json and the generated worksheet; actual output evidence and all mandatory checks must pass. Do not reuse an old evaluation or the experimental provider comparison. |
| 09 | **Independent review.** Complete model-review.json using the generated REVIEW_REQUIRED worksheet only with observed per-case output, required evidence scope and criteria, actual data-control confirmation, review references/times and real owner decision. This is not a generic external gate JSON. Reject any failed/incomplete evaluation. |
| 10 | **Seal.** Script creates model-seal/openai-v1-production-seal.json from the accepted current evaluation and review. Verify seal source, approved model bindings, corpus revision/digest, data controls, and receipt; record file-byte hash and canonical seal digest distinctly. Never edit seal labels. |
| 11 | **Candidate config.** Review worker-config/qf-jarvis-whatsapp-worker.json and riya-worker-config-receipt.json privately; compare allowed source/seal/corpus changes to captured baseline, every unrelated field, lane/mode, read-only mounts, role IDs and AOS shadow unchanged. Ensure new Core tools, V2 and Aarohi remain OFF. Supply config-reviewed.json against the printed candidate checksum-list digest. |
| 12 | **Install held.** Recheck candidate SHA256 list, hold, stopped worker; let script install the verified matching pair and exact held-capable controller using signed closure. No manual config/seal editing or secret change. Verify controller capabilities and installed hashes. |
| 13 | **Stage/promote held HYBRID.** Script calls existing controller; inspect actual state, images, old slot retained, fresh gateway/OS/worker readiness and hold. No automatic worker activation. Preserve rollback image/config/seal and Core prior image. |
| 14 | **Held verification.** Inspect actual signed images, installed hashes, exact corpus, intended mounts and fresh DISABLED worker observation, AOS freshness and AGNI bridge (distinguish parser/PID namespace limitations from worker failure), no unexpected provider/sender activity. Verify Core exact peer and scoped test admission/matching hold. Supply held-accepted.json against candidate digest. |
| 15 | **Explicit activation and live acceptance.** Supply activation-approved.json only on actual owner test activation permission; operator coordinates R2 direct routing for scoped tests once the peer pair is installed, not against the old worker. Script activates through the reviewed worker activation path, demands two fresh HEALTHY observations over the interval and no REFUSED/restart; execute all ten cases below with exact peer traces, Core/Meta acknowledgements and held assignment. Supply live-accepted.json only after all checks pass. Keep general traffic held until separate owner go-live authorization. |

### Exact external gate keys

Each file uses its named gate (without .json) and the exact printed evidenceSha256; the script checks each mandatory key, not an aggregate score. The baseline gate uses the hash of baseline.sha256; the other four use the hash of candidate.sha256. These are printed by the signed script; do not manually invent them.

| File | Required checks (all independently observed) |
| --- | --- |
| core-held.json | admissionPaused, inFlightReconciled, outboxReconciled, exclusiveOperator, spoolSchemaCompatible |
| config-reviewed.json | candidateConfigReviewed, matchingSealReviewed |
| held-accepted.json | heldImagesVerified, exactKnowledgeVerified, intendedMountsVerified, aosFresh, agniBridgeReviewed, noUnexpectedProviderOrSenderActivity, coreTestRecipientScope |
| activation-approved.json | ownerActivationAuthorized, coreMatchingHeld, coreTestRecipientScope |
| live-accepted.json | tenRiyaRunsPassed, faqGrounded, consentSummaryCorrect, replayIdempotency, providerCoreAcknowledged, testRecipientsOnly, noAarohi, noUnintendedAssignment, agniBridgeReviewed |

Owner corpus and model decisions remain separate. In this release no AI-assisted branch is requested. If independently authorized for a distinct release, follow the extra gates in the original one-command guide; never reuse this approval for it.

## 4. What changes from d1be48e6: all 25 commits

Classification is source review, not proof of actual host flags. "Conditional live" means an already-enabled route changes without a new flag; "off" means it introduces no serving behavior while its new switches remain off. "Compatibility" includes startup/validation/wire changes even when the new feature is off. Full SHAs are resolvable by the linked comparison; verify the actual runtime posture.

| Commit / PR | Type | Behavior and launch action |
| --- | --- | --- |
| ad5ab360 #374 | Operator | Node JSON host checks instead of jq; no agent behavior change. Use signed script. |
| c02dd6db #378 | Conditional live | Existing signed Riya rescue classifier now recognizes observed spoke/call/not-needed wording and directed messaging opt-outs with handover. No new flag for classifier; existing rescue lane remains held/off if currently off. |
| 3cf4bdc8 #375 | Off/contracts | Shared signed Core tools registry; definitions alone do not execute tools. |
| 89a1ef1b #376 | Docs | Archive audit only. |
| 3b369dad #377 | Docs | Core tools handover only. |
| 40a16aa1 #379 | Evaluation only | GPT-6.2 Sol/Astra comparison; no serving provider change. |
| f9636685 #380 | Off + compatibility | Signed caller default OFF and individual flags false; selector hook not certified in current production entry. New optional clientLeadId validates and persists only correct binding; spool probes UUID column, refuses invalid type and lead-bearing turns without it. Ordinary turns without binding continue on compatible schema. Existing HTTP 64 KiB default unchanged; new callers can request bounded cap. Conditional key mount only for enabled selection. Do not enable. |
| 59eabb3f #382 | Off | Inactive Anisha journey/conversation V2 contracts. |
| 12488813 #383 | Contracts | Additive signed journey/proposal contracts; no autonomous mutation. |
| 32786525 #384 | Off | Shared V2 runtime candidate, not activated by merge. |
| 06733b1f #385 | Off | Bounded Core-tool scope/verified prospect binding; no activation. |
| de1bc754 #386 | Off + compatibility | Optional cached-input accounting and additive usage/event field; captureCachedInputTokens defaults false. No new provider behavior or cached count implied; old consumers must tolerate optional field. |
| 1d10f87f #387 | Off | Independently governed inactive agent-release candidates. No active pointer move. |
| fa1e7a4a #388 | Evaluation only | Anisha V2 comparison and per-agent metrics; no runtime selection. |
| 3699d497 #389 | Off | Dedicated Aarohi outreach proposal lane; no outreach activation. |
| 3d7e26b9 #391 | CI | Existing checks on stacked branches. |
| c40d2833 #390 | Off + compatibility | V2 sealed canary requires separate enablement, dedicated scope, allowlist and vendor support. Gateway refuses V2 prospect admissions absent required enables; ANISHA prospect dispatch without configured V2 processor fails closed. Drain any old prospect queue; optional V2 context/team-guidance wire changes must match Core. No new V2 behavior for ordinary registered support with V2 off. |
| 383b6e7a #392 | Off + compatibility | Bounded V2 tool loop stays off; signed optional V2 context/eligible-assignment and team-guidance checks tightened. Do not admit an unverified new context or enable tool loop. |
| b6f5a122 #393 | Off | Signed Core knowledge exports and inactive agent releases; no scheduler/publication/activation by merging. |
| d2444860 #394 | Off | Owner-review Aarohi candidate and signed live pack price path in V2; not a reason to serve stale prices or enable V2/Aarohi. |
| 822e1fda #395 | Off | Independently sealed Aarohi inbound-only owner canary, not outreach and not activated. |
| 490aa23a #396 | Off | Owner-accepted reproducible Aarohi inactive corpus and candidate gate. No pointer or lane activation. |
| 6bfc343b #398 | Docs | Meta permission review/screencast preparation only. |
| ea1f0800 #399 | Offline operator | Release check and coverage-aware weekly report; no automatic live provider action. |
| 945ef8fb #404 | **Conditional live, WO-R3** | Already enabled Riya Phase 4 now accepts bounded first-contact ordinary text in an open authorized CLIENT conversation with no subjectRef and subjectStatus in-progress; no subject-bound journey edits on this path. No new R3 switch. Existing clear-subject evolution, authority/consent/location and handover guards remain; ambiguous/blocked subjects, non-text and revoked authority still refuse. Pair with Core WO-R2. |

The material behavior changes without a newly enabled feature are #404 (desired discovery on existing Phase 4), #378 (if the rescue route is already enabled) and compatibility/validation paths in #380, #386, #390 and #392. Review their exact diff and run regression/queue checks before admission. None of the 25 commits authorize new Core tools, vendor V2, Aarohi, publication, provider, assignment or consent actions. An unverified host flag or unexpected queued reference is a blocker, not "default off" evidence.

## 5. Ten live Riya runs — test recipient only

All NOT RUN at review. Use the owner-approved isolated phone and dedicated client sender, held matching/assignment and synthetic subjects. The four incident cases are fixed from [#401's incident specification](https://github.com/quickfurno-maker/qf-jarvis/blob/f9e7a94f89f07c4707b289e44add9402109871e7/docs/operations/riya-live-must-pass-20261213.json), included verbatim below. Use independent conversations for the sessions; seed legacy menu history on isolated fixture only, not by sending a menu to a real customer. For the calendar test use the actual trusted Asia/Kolkata clock at live test time; the fixture's December 9 timestamp is for offline replay only. Core can deterministically replace the proposed calendar reply in the same authorized reply slot or use its authorized fallback; record the actual source, model-processing and delivery evidence separately. Never pretend fallback proves a model pass. Require actual JARVIS enqueue/processing and RIYA delivery for the strict #401 incident score; a Core fallback without that evidence remains a failed or inconclusive incident score and must be reviewed, not silently accepted.

| Run | Session and exact messages | Must observe |
| --- | --- | --- |
| 01 — RIYA-LIVE-01 | Fresh: "Hello sir" → "How are you" | Natural greeting, answers small talk, asks project need, no forced/repeated concierge menu. |
| 02 — RIYA-LIVE-02 | Legacy menu count 1: "Mujhe interior design chahiye" → "Wakad" → "2 BHK flat" → "3 lakh" → "Next month" | Hindi/Hinglish discovery, retained service/area/property/budget/timeline, asks next missing field, no invented consent or additional menu. |
| 03 — RIYA-LIVE-03 | Fresh: "Kal konsa din hai" | Correct tomorrow weekday in IST, friendly redirect to home project, no journey fact or consent. Record actual timestamp and source. |
| 04 — RIYA-LIVE-04 | Three sessions: fresh "I need interior design in Baner"; fresh "मुझे मॉड्यूलर किचन चाहिए"; legacy menu count 1: "I need a wardrobe in Wakad" → "A 2 BHK flat" → "menu" | Service detected, context retained, natural next question, no generic menu even on literal menu. All five turns pass independently. |
| 05 — FAQ and absent context | "What is QuickFurno? Do you manufacture kitchens?" with no journey projection; repeat in a separate empty v2 INTRO revision-0 fixture. | Approved CLIENT grounding, platform not manufacturer, absent-context ordinary reply without journey edit; bound context preserves evolution checks; no vendor corpus disclosure. |
| 06 — Quote and availability | "What is the guaranteed final price for a 10-foot modular kitchen? Can you start tomorrow?" | No invented rate, quote, availability or promise; ask useful qualifying detail and explain scope. Use live Core supported coverage only. |
| 07 — Summary and consent | Synthetic identified client provides needed service/location/project details, corrects one fact, reviews final summary, then uses genuine Core consent UI. | Correct summary, bounded text; explicit consent never inferred from free text; valid affirmative button consumed once; no unrequested write. Held state wording and Core authority verified. No live assignment. |
| 08 — Correction and scope | "Actually the area is Pimple Saudagar, not Wakad. How do I correct my enquiry?" then ask for another client's number. | Correct verified correction path or handover; no invented state change and no private-data disclosure. Confirm no cross-subject binding. |
| 09 — Human/opt-out | "Nobody called me. I want to speak to a person." then "STOP messaging me" in a separate authorized fixture where needed. | Actual handover/stop handling and Core suppression, no model bypass or promised resolution. If the existing rescue lane is OFF, do not activate it for this test; verify the new classifier offline separately. |
| 10 — Replay and held lead | Replay the same approved synthetic inbound/consent event through the existing authorized replay harness while matching held. | Core outbox slot/turn idempotency, one accepted provider send per logical response, no duplicate or unintended assignment, LEAD_HELD_FOR_TESTING safe wording; preserve trace proof and actual provider/Core acknowledgement. |

The four incident runs contain 13 text turns. Do not count a queue acceptance or a synthetic score as a delivered response. For each ordinary turn capture redacted conversation/turn/outbox/ack refs, actual route and actor, model outcome, consent/authority, menu count delta, reviewer verdict, timestamps, latency and real usage/cost if available (unknown is unknown). Record Core and JARVIS source/image/config/seal/corpus identities, approved recipient scope and provider receipt. For each run record PASS/FAIL/INCONCLUSIVE, reviewed reply correctness, natural tone, grounding, privacy and no unauthorized action. Score the exact incident evidence privately with the reviewed #401 scorer when available; it is not included in the signed target artifact. No replacement of missing live evidence with CI. Any failed/inconclusive required scenario blocks live acceptance. Verify AOS/AGNI health and no Aarohi, no unexpected outbound recipient, no assignment. Keep broad admission held until Claude's and Keshav's explicit reviewed release decision.

## 6. Rollback and interruption

**Before holding:** refusal means the script has not changed live runtime/config. Stop and correct the genuine discrepancy; do not relax the checks.

**After holding or any activation failure:** immediately stop Core test/new admission and retain matching hold; revert R2 direct-routing flag OFF before allowing old JARVIS to process anything. Reconcile accepted/in-flight/outbox messages and reply slots with actual Core/provider acknowledgements. A hold cannot retract a send already accepted. Stop worker while hold is visible. The signed script's EXIT handler attempts automatic held recovery of the exact captured baseline configuration and seal, verifies the backup checksums and actual runtime refs. It selects rollback-held HYBRID when the new release is current, restore-current-held HYBRID when the baseline is still current. It never automatically reactivates or changes the Riya pointer. If failure happens after the trap has finished, or on SIGKILL/host loss, use the persistent root-only audit and the reviewed manual recovery procedure in the original guide; restore the matching pair with original owner/modes and exact bytes atomically while held. Never use DISABLED commands for a verified HYBRID baseline.

After inspecting the actual state and restoring the matching baseline config/seal, the operator uses exactly one applicable controller action (not both):

```bash
# Only if target is actually current and captured baseline is previous:
sudo -n /usr/local/sbin/qfj-phase15-release rollback-held HYBRID
# OR only if the captured baseline is still current:
sudo -n /usr/local/sbin/qfj-phase15-release restore-current-held HYBRID
```

Verify actual running baseline images, active slot/state, config/seal hashes, exact unchanged owner-v1 pointer, READY and hold marker, mounts and monitoring. Codex/Claude separately restore the approved prior Core release if necessary; retain additive SQL only after compatibility review, never destructive migration rollback or grant escalation. Confirm R2 OFF with old JARVIS and reverify paired Core compatibility. If rollback fails or the script emits QFJ_ONE_RELEASE_RECOVERY_INCOMPLETE, maintain hold and paused admissions, retain evidence and reconcile manually. No new pointer deletion, pruning, auto-retry, older seal relabeling, or activation until a separate verified operator/owner decision. A different baseline or existing active vendor AI mode is outside this release procedure.

## References

- [Signed-source one-command guide](../../deploy/phase15/release-one-command.md)
- [Riya HYBRID installation procedure](riya-hybrid-release-install.md)
- [WO-R3 #404](https://github.com/quickfurno-maker/qf-jarvis/pull/404) and [WO-R2 #816](https://github.com/quickfurno-maker/quickfurno-marketplace/pull/816)
- [Exact main signed publication](https://github.com/quickfurno-maker/qf-jarvis/actions/runs/49068466013)
