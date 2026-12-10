# qfj.vendor-support v1 — Core/JARVIS interoperability

**10 Dec addendum:** see [own-vendor reads](own-vendor-reads-20261210.md) for the current registered WhatsApp projection, stage pair, profile, claims pagination and lead-status fields. Original signed v1 fixtures remain compatible; the addendum appends its own signed fixtures.

Status: APPROVED interface, implementation in progress. This contract/fixture package is not a production activation or signed deployment release.

## Fixed wire contract

All paths use POST, application/json, UTF-8 raw body. See `apps/quickfurno-gateway/src/vendor-support-contract.ts` for strict executable schemas. All envelopes are flat (not a nested binding). Requests use protocol=qfj.vendor-support, version=1, caller/audience, requestId (UUID), issuedAt and deadlineAt (canonical ISO UTC with milliseconds), tenantId=quickfurno, actor=ANISHA, vendorId, conversationId, inboundMessageId (Core UUIDs), channel (WHATSAPP or VENDOR_DASHBOARD), expectedRevision (nonnegative safe integer). Replies echo the binding and requestId, reverse caller/audience, have their own issuedAt and outcome; unknown fields are rejected. Response signatures are bound to the raw original request digest and HTTP status. Core request and response keys are distinct. No unsigned application success is accepted.

| Endpoint                                          | Additional request fields                                     | Success response                                                                 |
| ------------------------------------------------- | ------------------------------------------------------------- | -------------------------------------------------------------------------------- |
| /v1/vendor-support/turns                          | receivedAt                                                    | outcome ACCEPTED (202) or ALREADY_ACCEPTED (200)                                 |
| /api/internal/jarvis/vendor-support/turn-material | none                                                          | outcome OK, revision, authority, inbound, history                                |
| /api/internal/jarvis/vendor-support/read          | readType, parameters                                          | outcome OK, revision, readReceiptId, observedAt, data                            |
| /api/internal/jarvis/vendor-support/commit        | proposalId, idempotencyKey (64 lowercase hex), actions, reply | outcome COMMITTED or REPLAYED, result                                            |
| /api/internal/jarvis/vendor-support/result        | idempotencyKey                                                | outcome COMMITTED with result, or PENDING/NOT_FOUND/REJECTED with idempotencyKey |

### Core decisions

- Canonical identity: vendors.id; communication_conversations.id (one per vendor); communication_inbound_messages.id for either channel. Core alone binds identity and creates dashboard-only conversations. History is chronological, max 12 messages / 6000 characters, newest retained. Dashboard eligible for authenticated pending vendors; Core switch defaults OFF. Core rate-limits dashboard at 20 turns/vendor/10 min; reject RATE_LIMITED before inference. Dashboard 20-second reply/terminal target, not a WhatsApp window.
- Material authority: humanTakeover, jarvisAllowed, aiPaused, conversationState, subjectStatus, dataClass, channelDeliveryEligible, vendorEligible. inbound: messageType TEXT, normalizedText (max 4096), receivedAt. History rows: role VENDOR/ANISHA/STAFF, channel, text, occurredAt.
- READ_VENDOR_CREDITS returns data {readType,balance} and top-level observedAt. READ_RECENT_LEADS data {readType,items,nextCursor}; item fields assignmentId, service, area (nullable), assignedAt, vendorStage, reported. READ_RECENT_PAYMENTS data {readType,items,nextCursor}; item fields orderId, packName, amount (INR major units), currency=INR, status, date. Parameters {} for credits; optional limit (default 10, max 25) and cursor for lists. No raw lead ID, client name or phone. Core checks scope.
- OPEN_SUPPORT_TICKET: kind, actionId, topic, vendor-readable summary max 1000, optional link {kind:LEAD|PAYMENT,id}. LEAD=id of assignment; PAYMENT=id of package order. Topic mapping PAYMENT_CREDITS/payments; BAD_LEAD/bad_lead; PROFILE_VERIFICATION/profile; TECHNICAL_PROBLEM/technical; OTHER/other. Core owns duplicate lookup (same topic and link, non-closed); append summary and EXISTING, else CREATED. HANDOVER_TO_HUMAN: kind, actionId, reason VENDOR_REQUEST|ESCALATION_REQUIRED|UNRESOLVED. Only staff release takeover. Open ticket alone does not disable agent.
- Reply kinds TEXT(text,citations,readReceiptIds), SUPPORT_TICKET_RECEIPT (no model text), NONE(reasonCode). No action with NONE; at most one ticket and one handover. Core commits atomically and creates the actual receipt, ticket number T-1001 format, responseDueAt UTC milliseconds, Asia/Kolkata, 24 clock hours excluding Sunday IST. No promise of refunds/credits. Delivery QUEUED (channel,replyId) is not delivery proof; NO_REPLY carries reasonCode.
- Core authority and revision checks precede mutation and dispatch; same key/different proposal is conflict. Reconcile unknown commit with /result; never regenerate a proposal solely because a commit timed out. Authentication or malformed/unbound proxy errors without trustworthy binding are not application successes; discard.

### Signing input

Exactly LF-separated, no trailing LF, raw UTF-8 SHA256 as unpadded base64url. Signature is Ed25519, unpadded base64url. Request fields: domain qfj.vendor-support.request.http.sig.v1, POST, path, caller, audience, requestId, issuedAt, keyId, request body hash. Response fields: domain qfj.vendor-support.response.http.sig.v1, POST, path, responder, requester, requestId, request body hash, decimal HTTP status, response issuedAt, keyId, response body hash. Request headers x-qfj-key-id/x-qfj-signature. Response headers x-qfj-key-id/x-qfj-response-issued-at/x-qfj-response-signature. Verify signature, exact binding, timestamps and deadline. No private or live keys in this directory.

### Interoperability fixtures

`signed-fixtures.json` contains synthetic raw request/response strings (do not parse and reserialize before signature verification), headers, status, exact paths, pinned verification time, public-only fixture verification keys, and expected verifier outcomes. Every endpoint/channel includes every defined signed application error, plus success cases and negative tampering/expiry cases. Error fixtures exercise wire shape and cryptography, not a claim that every operation can logically emit every error. Never enroll fixture keys in production; generator creates disposable private keys in process memory and discards them. Test fixture timestamps against verificationTime, not the wall clock.

From the repository root, after the gateway build:

```sh
node --test scripts/vendor-support/verify-fixtures.test.mjs
```

Regeneration is explicit and produces new synthetic keys; do not regenerate an already shared fixture artifact during verification.

## Deferred installation decisions

The vendor Help Centre content and owner acceptance are pending. The existing Riya knowledge index has a single active pointer; do not overwrite it with a vendor release. A distinct VENDOR/VENDOR_RESPONSE release binding must preserve the active Riya corpus. Production wiring must enforce dashboard switch, support-channel routing and no marketing; Aarohi and vendor business WhatsApp stay OFF. No Core or OneDecore changes, no live traffic, and no deployment are performed by JARVIS-side development.
