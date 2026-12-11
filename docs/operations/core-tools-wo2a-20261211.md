# WO-2A: additive Core tools v1 registered vendor contract

Stacked on WO-1A. The existing endpoint, protocol, signing inputs, role keys, replay,
idempotency, deadline and authorization boundaries are retained. No worker registration
or new transport route. Core must explicitly enable and authorize each new capability.

New tools are restricted to the existing registered vendor WhatsApp binding:

| Tool                  | Kind    | Parameters                                             | Receipt data                              |
| --------------------- | ------- | ------------------------------------------------------ | ----------------------------------------- |
| READ_VENDOR_JOURNEY   | READ    | {}                                                     | { readType, journey }                     |
| REQUEST_PACK_CARDS    | PROPOSE | {}                                                     | { readType, state: PENDING, proposalRef } |
| REQUEST_TEAM_CALLBACK | PROPOSE | { reason: ticket topic }                               | same pending shape                        |
| OPEN_LEAD_CLAIM       | PROPOSE | { assignmentRef, reason: NOT_REACHABLE or NOT_NEEDED } | same pending shape                        |

The journey projection must match the signed turn revision and freshness window.
Core must independently check WhatsApp verification, pack availability, and
claim assignment ownership/eligibility against its trusted records. Existing open
claim references do not authorize new claims. Core must handle execution and
deduplicate proposals; PENDING is not a delivery, approval, refund or credit promise.
No runtime availability or model tool registration is added by this PR.

Remaining WO-2B: real per-tool flags, Mastra loop (maximum three calls, total
deadline, signed-turn scope, deduplication, no unverified receipts), redacted
typed read projection, approved claim references, and prospect subject binding
with explicit tool subset after Core confirms the identity contract. Existing
registered vendor and Riya caller behavior remains unchanged. Existing recorded
signed fixtures are not regenerated; tests for the four additive tools exercise
the existing synthetic test signer and verifier.
