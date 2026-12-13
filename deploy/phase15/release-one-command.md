# One-command JARVIS release — owner/Claude operator only

Scope: today's already-active Riya owner-v1 HYBRID installation path, with RIYA and ANISHA only and existing vendor support TICKET_ONLY (or absent). The separate Anisha AI-assisted release is an explicit opt-in from an existing correctly enrolled TICKET_ONLY baseline. No automatic start, publication, migration, secret change, new provider, or workflow-triggered deployment. This PR adds an operator program; it has not been run on production. It refuses a different Riya corpus/pointer, disabled Riya, or an already AI_ASSISTED/SEALED_FAQ baseline rather than silently selecting a different recovery procedure. The opt-in path preserves the original Riya release and requires a fresh separately accepted vendor release. Successive AI_ASSISTED-to-AI_ASSISTED releases need a separately reviewed recovery path.

## Invocation

Only after an owner-authorized merge, download the exact successful signed main artifact and verify its bundle, source and file hashes using section 1 of the current Riya HYBRID installation guide. Use the script from that verified packet, not a PR checkout or a downloaded unsigned script. Requires Bash, Docker, Node, sha256sum, tar, awk, flock, stat, realpath and the existing held controller. JSON checks use Node; no native JSON CLI is required. Native Cosign is used only if its reported version is v3. Otherwise, including the reported v2.4.3 host, the script uses the exact pinned Cosign v3.0.6 OCI image below. No host package/version change is made. Preserve the original actual owner acceptance for the already-active corpus.

```bash
sudo bash "$RELEASE_PACKAGE/deploy/phase15/release-one-command.sh" \
  --execute-reviewed-release "$SOURCE_SHA" "$DOWNLOADS" "$ORIGINAL_RIYA_ACCEPTANCE"
```

The optional flag is absent by default; to use the separate Anisha release path append `--anisha-ai-assisted` to the same command. The exact merged signed packet must include #371 and #372 (the new seed and evaluation code plus this script). It refuses a missing seed before the hold. It does not turn on Core admission, generate keys, apply migrations, or perform broad enablement.

All three paths supplied to the command must be actual verified inputs; the latter two absolute. Use a genuine source-bound release approval. The operator must have exclusive release authority while the program runs, including a held Core admission posture. Do not start a second controller/worker release in parallel. No approval flag, auto-confirm input, reusable acceptance or bypass is provided.

The program independently repeats the Cosign v3 identity/issuer, blob, archive, checksum, controller closure, image signature and attestation checks. The verifier mode and version are recorded; fallback also records the immutable image reference. It requires matching exact current manifest/config/seal, actual running baseline and exact active corpus. It creates fresh private working and root-only audit directories named one-command-<SHA> and one-command-<SHA>-audit under /srv/qf-jarvis/certification; refuses existing directories. It never displays credential contents.

## Cosign v3 fallback (including initial packet verification)

Pinned OCI index resolved from the actual registry tag `v3.0.6` on 10 December:

`ghcr.io/sigstore/cosign/cosign:v3.0.6@sha256:de9c65609e6bde17e6b48de485ee788407c9502fa08b8f4459f595b21f56cd00`

On the host with v2, verify the downloaded packet **before** extracting/executing the packaged script using this same immutable image. For the initial bundle verification use the absolute download directory as a read-only mount, and the exact existing workflow identity and issuer:

```bash
COSIGN_REF='ghcr.io/sigstore/cosign/cosign:v3.0.6@sha256:de9c65609e6bde17e6b48de485ee788407c9502fa08b8f4459f595b21f56cd00'
docker pull "$COSIGN_REF"
docker run --rm --read-only --user 0:0 --cap-drop ALL --security-opt no-new-privileges:true \
  --tmpfs /tmp:rw,nosuid,nodev,noexec,size=128m --env HOME=/tmp --env XDG_CACHE_HOME=/tmp/cache \
  --mount "type=bind,src=$DOWNLOADS,dst=/verified-input,readonly" --workdir /verified-input "$COSIGN_REF" \
  verify-blob --bundle riya-release-package.sigstore.json \
  --certificate-identity 'https://github.com/quickfurno-maker/qf-jarvis/.github/workflows/scale-container-supply-chain.yml@refs/heads/main' \
  --certificate-oidc-issuer 'https://token.actions.githubusercontent.com' riya-release-package.tar.gz
```

Then verify archive SHA256, extract into a fresh directory and check all package hashes and exact source before executing. The orchestrator repeats the checks. For the image/attestation verifies only, its fallback may mount the existing root Docker registry config file read-only if present; never the Docker socket, app secrets or whole home. The container root FS is read-only; its temporary cache uses tmpfs. Registry access must already be authorized; if the credential helper is unavailable inside the container, stop rather than exporting tokens or disabling signature checks. A verification failure on native v3 never triggers a second weaker verification path.

## Fixed order (15 steps)

| Step | Operation                                                                                                                                                                                 |
| ---- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1    | Verify signed release packet and its contents                                                                                                                                             |
| 2    | Verify all three immutable image signatures, attestations and source labels                                                                                                               |
| 3    | Capture and validate fresh baseline, back up private config/seal and manifests                                                                                                            |
| 4    | Require exact-head CI/red-team/Core-peer evidence and real source-bound owner corpus acceptance file                                                                                                                               |
| 5    | Wait for Core admission pause/drain and spool compatibility evidence; hold, prove hold and stop worker                                                                                    |
| 6    | Repeat both role preflights with exact signed worker image and source-bound one-shot operator configs                                                                                     |
| 7    | Verify and reuse the same active SEALED eleven-document corpus and original approval with both roles                                                                                      |
| 8    | Run actual six-case model evaluation through existing operator CLI                                                                                                                        |
| 9    | Stop for genuine independent model review and owner acceptance                                                                                                                            |
| 10   | Create matching seal using the existing review-gated command                                                                                                                              |
| 11   | Build worker config candidate, verify unchanged unrelated fields, obtain config review                                                                                                    |
| 12   | Install candidate and verified held controller while stopped and held                                                                                                                     |
| 13   | Stage and promote-held HYBRID using existing controller                                                                                                                                   |
| 14   | Verify exact images, mounts, config, seal, fresh DISABLED observation; require held acceptance evidence                                                                                   |
| 15   | Require separate explicit activation authority, activate via existing worker script, verify two fresh HEALTHY observations and no refusal/restart, then require actual live test evidence |

## Explicit AI-assisted branch within the same 15 steps

Use the separate Anisha owner acceptance worksheet generated from the exact signed 20-record seed. Review all records and choose a new immutable vendor revision. The GST invoice wording is owner-approved; the entire new corpus still needs actual acceptance, and marked uncertain chunks cannot be served. Changing the seed requires a new signed source. The original Riya 11 records and acceptance are untouched.

- Step 3 verifies that the existing vendor-support request/gateway/Core response keys remain separate and the baseline is TICKET_ONLY. It never generates or enrolls credentials.
- Steps 4–6 add a separate owner ACCEPT and both vendor-role preflights. The existing vendor migration must already be present. Both preflights must agree on the prior vendor pointer, the unchanged Riya pointer and the exact vendor migration checksum.
- Step 7 requires `anisha-publication-approved` and publishes the new vendor release inactive. Both roles verify the exact 20 records and stored digest, then evaluate and independently review/seal the FAQ corpus through the existing vendor knowledge CLI. The knowledge pin is derived from the actual reviewed seal, not manually relabeled. No Riya pointer changes.
- Step 10 creates the ordinary reviewed Riya model seal first, then evaluates all 26 Anisha cases on both Luna and Sol (52 actual calls), pauses for the independent reviewed Anisha evidence, and constructs the extended source-bound model seal. No fabricated pass or provider output.
- Step 11 preserves the original generated config and receipt, separately creates the AI candidate (only vendorSupport.mode and vendorSupport.knowledge differ in addition to the existing Riya patch), and validates its config and both seal bindings in the exact signed worker image, offline. The reviewed candidate digest covers the config, seal, corpus, acceptance and evidence.
- Step 12 requires `anisha-knowledge-activation-approved` and uses the existing held transactional compare-and-swap with the observed prior pointer. Both roles reverify. Install the matched config/seal under hold; all original controller/activation gates still apply.
- Steps 14–15 reverify active knowledge, the extended seal, exact image and hold, and require additional scoped Core test/actual model-path/receipt/handover/invoice evidence. A scoped Core test authorization does not enable general registered-lane traffic. Core remains authoritative for admission and delivery.

The default path skips all Anisha publication, evaluation and pointer actions.

## Evidence gates

At each gate, the script prints the expected file path and bound SHA256. The owner/Claude must supply genuine evidence, not a fabricated PASS. Type ACCEPT interactively only after the real review. EOF, refusal, missing file, wrong SHA, stale time, or false/missing check refuses the next step. The owner corpus and model review files use the existing exact signed worksheets and validators. In AI mode the new files are anisha-owner-acceptance.json, anisha-knowledge-review.json and anisha-model-review.json; the script generates corresponding review-required worksheets but never creates ACCEPT.

For the external operational gates only, use this shape (placeholders are not acceptance):

```json
{
  "decision": "REVIEW_REQUIRED",
  "sourceHeadSha": "<exact merged source>",
  "gate": "<name printed by script>",
  "evidenceSha256": "<digest printed by script>",
  "reviewRef": "<actual immutable review/evidence locator>",
  "acceptedAt": "<actual canonical UTC timestamp>",
  "checks": {}
}
```

Required independently verified evidence for each gate:

- release-ci-reviewed.json: signedPublicationPassed, exactHeadCiGreen, governedEvaluationGreen, mandatoryRedTeamGreen, corePeerCompatibilityReviewed, noNewDefaultOnLanes. Digest is the verified package-manifest.json byte hash. Review successful exact-head workflow receipts and mandatory red-team/evaluation evidence (run any missing path-filtered check through the authorized offline gate); record the exact reviewed Core peer SHA and compatibility trace in the review locator. Signed publication is not a substitute.
- core-held.json: admissionPaused, inFlightReconciled, outboxReconciled, exclusiveOperator, spoolSchemaCompatible. Core operator confirms actual authority and compatible ledger, not just JARVIS marker visibility.
- config-reviewed.json: candidateConfigReviewed, matchingSealReviewed. Bound digest covers candidate JSON, config receipt and model seal bytes.
- held-accepted.json: heldImagesVerified, exactKnowledgeVerified, intendedMountsVerified, aosFresh, agniBridgeReviewed, noUnexpectedProviderOrSenderActivity, coreTestRecipientScope. Review AOS fresh observation and AGNI bridge, exact credential mount restrictions and actual Core admission controls as in existing install procedure.
- activation-approved.json: ownerActivationAuthorized, coreMatchingHeld, coreTestRecipientScope. Scope is real owner approval to activate matching images with test recipient controls, not inferred from corpus ACCEPT.
- live-accepted.json: tenRiyaRunsPassed, faqGrounded, consentSummaryCorrect, replayIdempotency, providerCoreAcknowledged, testRecipientsOnly, noAarohi, noUnintendedAssignment, agniBridgeReviewed, riyaLive01GreetingPassed, riyaLive02HindiDiscoveryPassed, riyaLive03SmallTalkPassed, riyaLive04NoMenuLoopPassed, coreRiyaFreeTextRouteVerified, riyaFirstContactTextOnlyVerified. Keep a distinct reviewed observation/trace for each incident; do not average failures. Run the ten live scenarios specified in the install guide; verify actual Core and provider results, not merely queued replies.

In explicit AI mode, the following additional fields/gates are mandatory; the earlier fields remain mandatory too:

- core-held: anishaAdmissionPaused, anishaVendorKeyBindingVerified.
- anisha-publication-approved: ownerKnowledgeAccepted, separateVendorReleaseApproved, vendorMigrationVerified, priorPointerReviewed, noRiyaPointerChange.
- config-reviewed: anishaModeAndPinReviewed, anishaModelSealReviewed.
- anisha-knowledge-activation-approved: ownerVendorPointerAuthorized, reviewedVendorKnowledge, exactPriorPointer, separateRiyaUnchanged.
- held-accepted: anishaKnowledgeActiveVerified, anishaSealVerified, anishaTestRecipientsOnly, anishaDedicatedSignerVerified.
- activation-approved: anishaScopedTestAuthorized, anishaCoreLaneControlVerified.
- live-accepted: anishaActualModelPathVerified, anishaSignedReadsVerified, anishaVendorIsolationVerified, anishaInvoiceGrounded, anishaTicketHandoverVerified, anishaFailureFallbackVerified, anishaTestRecipientsOnly.

A local release script has no authority to alter Core or certify a provider message it did not observe. Those gates require Claude's independent evidence and real owner authorization. Signed image and automated tests alone cannot satisfy them. Audit copies preserve gate evidence; keep all private work and audit paths restricted.

Before the hold mutation, the script now rechecks the captured audit checksums, current and previous manifests, controller state, config, seal, and actual running baseline after the operator review. Any drift refuses without changing the hold. Baseline and candidate must preserve the launch posture: no Anisha V2 canary, no Core tools, no decision-intelligence mode (absent/OFF/DISABLED as applicable), no Aarohi. This is not authority to turn off an already serving capability; a different baseline remains refused. Successive AI_ASSISTED or SEALED_FAQ release/pointer restoration still needs the exact prior corpus, original approval, prior FAQ/model seals and a reviewed held CAS restore procedure. Do not bypass this refusal.

## Recovery

Any refusal or failure before the hold makes no live runtime/config mutation. From the moment holding starts, the EXIT handler attempts to restore the exact backed-up config/seal with original modes and uses rollback-held HYBRID if the new release is current, otherwise restore-current-held HYBRID for the verified baseline. It verifies actual baseline container references and revisions, hold and bytes, never reactivates the old worker automatically, and never changes Riya's knowledge pointer. If the opt-in Anisha pointer CAS was attempted, restore the baseline TICKET_ONLY serving configuration and seal; read back the vendor pointer and require it to be either the prior or reviewed new revision. Retain any newly sealed/activated vendor release as unused by the restored TICKET_ONLY worker. The existing ingestor role cannot DELETE a pointer; do not add a privilege or pretend the previous pointer was restored. Keep held and reconcile Core. A distinct historical AI baseline is refused before mutation. If recovery cannot be proved it emits QFJ_ONE_RELEASE_RECOVERY_INCOMPLETE and exits nonzero. Retain hold, stop admissions and reconcile manually; do not declare success. A SIGKILL, host loss, or power failure cannot run a shell trap: use the persisted audit backup and existing manual recovery procedure. A hold cannot retract previously accepted Core outbox sends. Claude must separately reconcile Core after any failure.

The test suite uses isolated stubbed host/provider effects to exercise all 15 steps and each failure, real acceptance refusal, and rollback dispatch. No actual release or live model evaluation was performed by this PR. First authorized run requires independent operator review against the actual host.
