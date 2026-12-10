# Registered Anisha WhatsApp — 10 Dec 2026 own-vendor read addendum

Owner/Claude work order, 10 December 2026. This is an additive change to qfj.vendor-support v1, using the same POST /api/internal/jarvis/vendor-support/read path, Ed25519 signing domains, exact raw UTF-8 signing inputs, response envelope, deadlines, enrolled keys, identity binding, receipt and revision checks as the [original v1 contract](README.md). No change to Core, merge, deployment, credentials, or provider action. This supersedes the coarse stage guidance in the 9 Dec read-only extension and extends #367.

## Exact wire projection

All success responses contain the existing flat envelope, outcome OK, revision, readReceiptId, observedAt and data. No additional vendor identity selector, raw account object, bank, phone, email, GST number, document contents or client contact field. ISO instants are canonical UTC milliseconds, as in v1. Every new read is scoped to the authenticated messaging vendor in the existing signed binding, never a vendor ID supplied in a message.

| readType                       | parameters                                                                      | data (in addition to readType)                                                        |
| ------------------------------ | ------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------- |
| READ_VENDOR_APPLICATION_STATUS | {}                                                                              | status, stage, nextStep                                                               |
| READ_VENDOR_PROFILE            | {}                                                                              | businessName, services, areas, officeVerified, fastResponder                          |
| READ_LEAD_CLAIMS               | limit (required integer 1–25), cursor (optional opaque nonempty string max 512) | items, nextCursor (opaque string max 512 or null; required)                           |
| READ_RECENT_LEADS              | Existing optional limit 1–25, optional cursor                                   | Existing items and nextCursor; each item may additionally contain status and updateBy |

Application status retains the existing enum PENDING, APPROVED, REJECTED, SUSPENDED, INACTIVE, UNKNOWN. New stage enum is NO_ACCOUNT, SIGNUP_STARTED, SUBMITTED, DOCUMENTS_NEEDED, APPROVED, SUSPENDED, REJECTED. New nextStep enum is OFFICE_PROOF, GST_PROOF, CORRECTION, VERIFICATION_CALL, OWNER_REVIEW, NONE. Core sends stage and nextStep together. Both may be absent ONLY for legacy v1 status-only compatibility; a partial pair is rejected. A valid granular stage determines the #367 guidance; signed nextStep supplies the precise next instruction, not a claim inferred from inbound text. Blocked, suspended, rejected, inactive or contradictory positive approval information never produces account details. Existing authority gates take precedence.

```json
{
  "readType": "READ_VENDOR_APPLICATION_STATUS",
  "status": "PENDING",
  "stage": "DOCUMENTS_NEEDED",
  "nextStep": "GST_PROOF"
}
```

Profile read is WHATSAPP only; businessName is a bounded safe display label, services and areas are arrays of safe projected labels (max 64 and 200 entries respectively), officeVerified and fastResponder are booleans. Display label limit 160 characters; reject contact-shaped, financial identifier or instruction-shaped values. Core must project only safe values and enforce ownership; regex validation is defense in depth, not a substitute for Core privacy screening.

```json
{
  "readType": "READ_VENDOR_PROFILE",
  "businessName": "Example Studio",
  "services": ["Modular kitchen", "Interior design"],
  "areas": ["Baner", "Aundh"],
  "officeVerified": true,
  "fastResponder": false
}
```

Claims read is WHATSAPP only. Each item contains assignmentRef (opaque string, existing v1 opaque-token grammar, max 240), service (safe label), area (safe label or null), reason (NOT_REACHABLE or NOT_NEEDED), state (UNDER_REVIEW, APPROVED_CREDIT or REJECTED), and optional decidedAt (ISO instant). Required nextCursor is null at the end. Never show assignmentRef or cursor in a WhatsApp reply. Core must bind cursors to the same vendor and query, and reject tampered/foreign cursors. The signed transport supports a supplied opaque cursor; the conversational planner requests one recent page (limit 10) and refers to the dashboard for more, rather than trusting cursor text from a user or issuing unbounded reads.

Request additional fields:

```json
{
  "readType": "READ_LEAD_CLAIMS",
  "parameters": { "limit": 10, "cursor": "fixture-opaque-cursor" }
}
```

Response data:

```json
{
  "readType": "READ_LEAD_CLAIMS",
  "items": [
    {
      "assignmentRef": "fixture-assignment-ref-1",
      "service": "Modular kitchen",
      "area": "Baner",
      "reason": "NOT_REACHABLE",
      "state": "UNDER_REVIEW"
    },
    {
      "assignmentRef": "fixture-assignment-ref-2",
      "service": "Interior design",
      "area": null,
      "reason": "NOT_NEEDED",
      "state": "APPROVED_CREDIT",
      "decidedAt": "2026-12-10T09:30:00.000Z"
    }
  ],
  "nextCursor": null
}
```

Existing READ_RECENT_LEADS item fields remain assignmentId, service, area, assignedAt, vendorStage, reported. Add optional status CONNECTED, NOT_REACHABLE, NOT_NEEDED, NO_UPDATE and optional updateBy ISO. Use current signed status when available, otherwise the legacy stage; display updateBy in IST.

```json
{
  "readType": "READ_RECENT_LEADS",
  "items": [
    {
      "assignmentId": "44444444-4444-4444-8444-444444444444",
      "service": "Modular kitchen",
      "area": "Baner",
      "assignedAt": "2026-12-10T09:30:00.000Z",
      "vendorStage": "assigned",
      "reported": false,
      "status": "NOT_REACHABLE",
      "updateBy": "2026-12-10T13:30:00.000Z"
    }
  ],
  "nextCursor": null
}
```

## Isolation and authority

- Existing material and read receipts must match actor, tenant, vendor, conversation, inbound message, channel and revision; signature, time, HTTP status and request hash remain verified by the same transport. Reject stale or excessive receipts. No read when existing authority refuses. A foreign-vendor, mixed-identity, sensitive-field or mutation question hands over without performing an account read.
- Stage guidance and profile/claim answers are deterministic EN/HI/HINGLISH, with only fresh own-vendor data. No model, no third-party read, no account/status write, no ticket creation or credit action. A claim approved by the owner is an existing signed fact, not a promise. No money refund. Neutral handover for SUSPENDED/REJECTED, no sensitive details or read receipt IDs in that handover.
- Core must enforce the same strict schemas, channel checks, row ownership, cursor scope, eligibility, receipt-storage readType constraints, and commit/delivery recheck. No live Core integration is established by these fixtures.

## Portable evidence

The executable schema and signing helpers are in apps/quickfurno-gateway/src/vendor-support-contract.ts. Port the exact source and use the same raw strings in signed-fixtures.json (do not parse and reserialize signed wire bytes). The original 247 fixtures and their four public keys are unchanged; 34 addendum cases use two new synthetic public-only verification keys. The private keys are generated in memory and discarded. Run the existing verifier after building the gateway:

```sh
node --test scripts/vendor-support/verify-fixtures.test.mjs
```

The addendum fixture generator is append-only and refuses duplicate appends; do not rerun during verification. Signed synthetic negatives test foreign receipt, foreign parameters, privacy, invalid claims limits, invalid stage/step, absent cursor and expiry. Core must run identical fixtures against its port before owner-approved release.
