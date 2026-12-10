# One-command JARVIS release — owner/Claude operator only

Scope: today's already-active Riya owner-v1 HYBRID installation path, with RIYA and ANISHA only and existing vendor support TICKET_ONLY (or absent). No automatic start, publication, migration, secret change, new provider, or workflow-triggered deployment. This PR adds an operator program; it has not been run on production. It refuses any other corpus/pointer, disabled Riya, AI_ASSISTED, or SEALED_FAQ mode rather than silently selecting a different publication or rollback procedure.

## Invocation

Only after an owner-authorized merge, download the exact successful signed main artifact and verify its bundle, source and file hashes using section 1 of the current Riya HYBRID installation guide. Use the script from that verified packet, not a PR checkout or a downloaded unsigned script. Requires reviewed Cosign v3 installed on the JARVIS host, jq, Docker, Bash, node and the existing held controller. No version change is made by this script. Preserve the original actual owner acceptance for the already-active corpus.

```bash
sudo bash "$RELEASE_PACKAGE/deploy/phase15/release-one-command.sh" \
  --execute-reviewed-release "$SOURCE_SHA" "$DOWNLOADS" "$ORIGINAL_RIYA_ACCEPTANCE"
```

All three paths supplied to the command must be actual verified inputs; the latter two absolute. Use a genuine source-bound release approval. The operator must have exclusive release authority while the program runs, including a held Core admission posture. Do not start a second controller/worker release in parallel. No approval flag, auto-confirm input, reusable acceptance or bypass is provided.

The program independently repeats the Cosign v3 identity/issuer, blob, archive, checksum, controller closure, image signature and attestation checks. It requires matching exact current manifest/config/seal, actual running baseline and exact active corpus. It creates fresh private working and root-only audit directories named one-command-<SHA> and one-command-<SHA>-audit under /srv/qf-jarvis/certification; refuses existing directories. It never displays credential contents.

## Fixed order (15 steps)

| Step | Operation                                                                                                                                                                                 |
| ---- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1    | Verify signed release packet and its contents                                                                                                                                             |
| 2    | Verify all three immutable image signatures, attestations and source labels                                                                                                               |
| 3    | Capture and validate fresh baseline, back up private config/seal and manifests                                                                                                            |
| 4    | Wait for the real source-bound owner corpus acceptance file                                                                                                                               |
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

## Evidence gates

At each gate, the script prints the expected file path and bound SHA256. The owner/Claude must supply genuine evidence, not a fabricated PASS. Type ACCEPT interactively only after the real review. EOF, refusal, missing file, wrong SHA, stale time, or false/missing check refuses the next step. The owner corpus and model review files use the existing exact signed worksheets and validators.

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

- core-held.json: admissionPaused, inFlightReconciled, outboxReconciled, exclusiveOperator, spoolSchemaCompatible. Core operator confirms actual authority and compatible ledger, not just JARVIS marker visibility.
- config-reviewed.json: candidateConfigReviewed, matchingSealReviewed. Bound digest covers candidate JSON, config receipt and model seal bytes.
- held-accepted.json: heldImagesVerified, exactKnowledgeVerified, intendedMountsVerified, aosFresh, agniBridgeReviewed, noUnexpectedProviderOrSenderActivity, coreTestRecipientScope. Review AOS fresh observation and AGNI bridge, exact credential mount restrictions and actual Core admission controls as in existing install procedure.
- activation-approved.json: ownerActivationAuthorized, coreMatchingHeld, coreTestRecipientScope. Scope is real owner approval to activate matching images with test recipient controls, not inferred from corpus ACCEPT.
- live-accepted.json: tenRiyaRunsPassed, faqGrounded, consentSummaryCorrect, replayIdempotency, providerCoreAcknowledged, testRecipientsOnly, noAarohi, noUnintendedAssignment, agniBridgeReviewed. Run the ten live scenarios specified in the install guide; verify actual Core and provider results, not merely queued replies.

A local release script has no authority to alter Core or certify a provider message it did not observe. Those gates require Claude's independent evidence and real owner authorization. Signed image and automated tests alone cannot satisfy them. Audit copies preserve gate evidence; keep all private work and audit paths restricted.

## Recovery

Any refusal or failure before the hold makes no live runtime/config mutation. From the moment holding starts, the EXIT handler attempts to restore the exact backed-up config/seal with original modes and uses rollback-held HYBRID if the new release is current, otherwise restore-current-held HYBRID for the verified baseline. It verifies actual baseline container references and revisions, hold and bytes, never reactivates the old worker automatically, and never changes knowledge pointers. If recovery cannot be proved it emits QFJ_ONE_RELEASE_RECOVERY_INCOMPLETE and exits nonzero. Retain hold, stop admissions and reconcile manually; do not declare success. A SIGKILL, host loss, or power failure cannot run a shell trap: use the persisted audit backup and existing manual recovery procedure. A hold cannot retract previously accepted Core outbox sends. Claude must separately reconcile Core after any failure.

The test suite uses isolated stubbed host/provider effects to exercise all 15 steps and each failure, real acceptance refusal, and rollback dispatch. No actual release or live model evaluation was performed by this PR. First authorized run requires independent operator review against the actual host.
