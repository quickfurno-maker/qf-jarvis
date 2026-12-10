# Registered Anisha WhatsApp — read-only extension of vendor-support v1

**10 Dec addendum:** see [own-vendor reads](own-vendor-reads-20261210.md) for the current registered WhatsApp projection, stage pair, profile, claims pagination and lead-status fields. Original signed v1 fixtures remain compatible; the addendum appends its own signed fixtures.

Owner work order 9 Dec 2026. JARVIS implementation only. Core owns registration classification, the registered number binding, account facts, delivery, and human takeover. This is not the unregistered #360 lane, not an account-management API, and not a deployment authorization.

## Existing #354 contract retained

Keep protocol qfj.vendor-support, version 1, the same strict request envelope (tenantId, actor, vendorId, conversationId, inboundMessageId, channel=WHATSAPP, expectedRevision, requestId, issuedAt, deadlineAt, caller, audience), signed HTTP domain, paths and response binding. Every account answer requires a fresh read receipt from Core on the same authenticated vendor/conversation/message/revision. Existing READ_VENDOR_CREDITS, READ_RECENT_LEADS and READ_RECENT_PAYMENTS are unchanged.

JARVIS's production worker routes registered WHATSAPP support through the new read-only policy. No model, historical FAQ, account changes, ticket creation or payment actions. Explicit known read questions in English/Hindi/Hinglish receive only the signed record facts. Unclear, mixed, other-vendor, complaint, credential, phone/bank/GST change and mutation requests propose HANDOVER_TO_HUMAN only, with a neutral localized acknowledgement and no claimed account fact. Existing Core authority gates, idempotent commit and human-takeover silence remain. Dashboard's prior flow remains separate; two superseded commercial FAQ records are no longer served and the old launch free-trial answer is replaced. The approved old corpus bytes/digest remain unchanged, not a new seal.

## Two additive signed reads — Claude must implement in Core

Core's current service and SQL explicitly serve VENDOR_DASHBOARD only; the original read enum has only the three reads above. Before the WhatsApp lane can be enabled, Core must implement registered inbound/authority/read/commit/delivery plus these two read types in its matching strict parser and storage constraints. If a read is unavailable, JARVIS returns handover, never guessed status. This is an extension proposal using the existing v1 signing format and requires Claude's integration review; it is not a claim the existing Core endpoint already supports it.

POST /api/internal/jarvis/vendor-support/read — same #354 Ed25519 request/response signing inputs and headers. Example application status request:

```json
{
  "protocol": "qfj.vendor-support",
  "version": 1,
  "caller": "qf-jarvis",
  "audience": "quickfurno-core",
  "requestId": "44444444-4444-4444-8444-444444444444",
  "issuedAt": "2026-12-09T09:30:00.000Z",
  "deadlineAt": "2026-12-09T09:30:02.500Z",
  "tenantId": "quickfurno",
  "actor": "ANISHA",
  "vendorId": "11111111-1111-4111-8111-111111111111",
  "conversationId": "22222222-2222-4222-8222-222222222222",
  "inboundMessageId": "33333333-3333-4333-8333-333333333333",
  "channel": "WHATSAPP",
  "expectedRevision": 4,
  "readType": "READ_VENDOR_APPLICATION_STATUS",
  "parameters": {}
}
```

Response example:

```json
{
  "protocol": "qfj.vendor-support",
  "version": 1,
  "caller": "quickfurno-core",
  "audience": "qf-jarvis",
  "requestId": "44444444-4444-4444-8444-444444444444",
  "issuedAt": "2026-12-09T09:30:00.100Z",
  "tenantId": "quickfurno",
  "actor": "ANISHA",
  "vendorId": "11111111-1111-4111-8111-111111111111",
  "conversationId": "22222222-2222-4222-8222-222222222222",
  "inboundMessageId": "33333333-3333-4333-8333-333333333333",
  "channel": "WHATSAPP",
  "expectedRevision": 4,
  "outcome": "OK",
  "revision": 4,
  "readReceiptId": "55555555-5555-4555-8555-555555555555",
  "observedAt": "2026-12-09T09:30:00.100Z",
  "data": {
    "readType": "READ_VENDOR_APPLICATION_STATUS",
    "status": "PENDING"
  }
}
```

Allowed application status values: PENDING, APPROVED, REJECTED, SUSPENDED, INACTIVE, UNKNOWN. Core maps its canonical stored status to this enum, not an inferred status; UNKNOWN yields handover. Existing Core eligibility still wins; never bypass suspended/rejected/paused subject restrictions. No proof contents, reasons, contact data or promised approval time.

For ticket list, same exact request envelope, readType READ_RECENT_SUPPORT_TICKETS, parameters {"limit":10} (existing list parameters limit 1–25 and optional opaque cursor). Same response envelope; replace data with:

```json
{
  "readType": "READ_RECENT_SUPPORT_TICKETS",
  "items": [
    {
      "ticketNumber": "T-1001",
      "status": "admin_replied",
      "updatedAt": "2026-12-09T09:29:00.000Z"
    }
  ],
  "nextCursor": null
}
```

Only ticketNumber T-positive-integer, status open/admin_replied/vendor_replied/closed, and updatedAt canonical instant. No message bodies, subjects, ticket IDs, owner notes, customer information or other-vendor records. Scope to vendorId from the signed validated binding, not a ticket number in the message. For specific ticket questions, JARVIS selects a matching number from that vendor's returned recent page; if not found, hands over without asserting the ticket does not exist. Unnumbered legacy tickets should not be fabricated; omit them from the projection and preserve bounded pagination semantics.

Core must extend the read-type check constraint in its read-receipts table and verify receipt ownership/revision during commit. Core must implement WhatsApp inbound/delivery gating and keep exact number-to-vendor binding, same conversation identity, per-message deduplication, rate limits, and human takeover. No phone/bank/GST change or account mutation from this lane. Handover-only commit uses one existing HANDOVER_TO_HUMAN action with TEXT reply, empty citations and readReceiptIds, not OPEN_SUPPORT_TICKET. Core may notify the owner only after successful commit; an existing takeover suppresses replies.

## Installation and test obligations

No new JARVIS migration beyond already reviewed 0021; no new JARVIS key files. Existing registered support worker config and separate Core response verification keys are required. Ensure Core-side channel extension is implemented, tested and accepted before activating. Confirm Core accepts the revised launch citation anisha.quickfurno.launch.v1.paid-intro-policy for legacy dashboard policy responses; never serve superseded free-trial or static pack price records. Existing signed fixtures for the original three reads stay immutable. New synthetic tests sign/verify both added read shapes and test multilingual read and adversarial boundaries.

Live acceptance: for an eligible test vendor, verify credits, recent leads, payments, application status, support tickets, specific ticket ownership, failed read, wrong vendor, expired/replayed signature, Core channel disabled, existing takeover, hostile instructions and attempted changes to phone, bank or GST. Ensure no ticket or account mutation was created by JARVIS. Verify real WhatsApp reply/handover and owner receipt, not only queued proposal. Core should keep an independent kill switch and fail closed if a new read type is unavailable. Claude reviews and merges only after owner MERGE, builds/installs exact signed release, and runs live tests.
