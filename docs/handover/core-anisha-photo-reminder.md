# WO-AN-PHOTO — Core signed vendor photo reminder contract

**Handoff to Codex (owner decision 14 December 2026, 09:49 IST; CTO batch 1200).** Implement in quickfurno-marketplace as a separate draft PR, default OFF. Do not merge, deploy, apply production migrations, send test messages to real vendors, change keys, or change existing signed admission/commit authority. JARVIS counterpart: [qf-jarvis #419](https://github.com/quickfurno-maker/qf-jarvis/pull/419), contract originally reviewed at `668355aa53da0c03d7f0b22f9f821fca357559e0`. Recheck exact reviewed heads before integration.

## 1. Scope and feature gates

Only an already approved, eligible Anisha vendor's next naturally generated reply to a genuine inbound message, inside the authorized open 24-hour customer-service window. Fewer than three work photos; once per vendor in a rolling seven-day interval. No separate outgoing message, template, scheduled reminder, cold outreach, new route, new conversation, model/tool authorization, or new photo mutation.

JARVIS flag: `vendorSupport.photoReminderEnabled`, optional boolean, absent/false OFF. Proposed Core flag: `QF_ANISHA_PHOTO_REMINDER_ENABLED=false` (new server-only boolean; accept only literal true through existing config conventions). Core must not advertise the optional context below until the complete commit and delivery transaction is implemented and the paired JARVIS schema is deployed. With either side OFF or unsupported, the existing ordinary reply path is unchanged. Turning OFF must suppress an already queued but not sent tip at delivery, preserving the base reply where existing authority allows it.

Existing owner facts: one profile photo; up to 12 work photos; JPEG/PNG/WebP up to 8 MB; location metadata is removed from uploaded photos; photos go live after team review. Do not add numeric lead-volume or conversion claims, promises of more leads, or delivery timelines. No extra photo FAQ or knowledge activation is authorized by this work order.

## 2. Exact signed material response extension

Use existing `POST /api/internal/jarvis/vendor-support/turn-material`, protocol `qfj.vendor-support`, version 1, with existing full-body signatures and all current checks. Do not create a separate endpoint or alter signing bytes, key roles, canonicalization, timestamp/replay checks, binding, subject scope, or error codes. Mirror the schema in [JARVIS vendor-support-contract.ts](https://github.com/quickfurno-maker/qf-jarvis/blob/668355aa53da0c03d7f0b22f9f821fca357559e0/apps/quickfurno-gateway/src/vendor-support-contract.ts). Inspect Core's current `lib/jarvis/vendorSupportContract.ts`, `services/vendorSupportChatService.ts`, existing profile/media sources and the reviewed commit/delivery SQL. These names are existing integration seams, not permission to change unrelated flows.

The extension is one optional top-level strict object on the successful signed material response, alongside `authority`, `inbound`, `history`, `revision` (not inside history or message text):

```json
{
  "workPhotoReminder": {
    "policy": "qfj.anisha-work-photo-reminder.v1",
    "approvalStatus": "APPROVED",
    "workPhotoCount": 2,
    "observedAt": "2026-12-14T04:19:00.000Z",
    "serviceWindowExpiresAt": "2026-12-15T04:19:00.000Z",
    "lastReminderAt": null,
    "pendingReservation": false
  }
}
```

All seven keys required when present; no extra keys, no defaults. Shape example only, not actual evidence.

- `policy`: exact literal `qfj.anisha-work-photo-reminder.v1`. Presence attests that the paired conditional commit and delivery capability is implemented. Omit the entire object when OFF, unsupported or any required fact is uncertain.
- `approvalStatus`: exact enum `APPROVED` or `NOT_APPROVED`. Only the Core's actual APPROVED vendor, also satisfying all existing active/eligible/clear/channel/authority checks, qualifies. Pending, held, rejected, inactive, suspended and unknown must not qualify.
- `workPhotoCount`: integer 0–12, authoritative count of distinct actual work/portfolio photos attached to this vendor's profile. Exclude avatar/profile/cover photos, temporary unattached uploads, deleted or rejected work photos, other vendors and duplicates. Count submitted-for-review attached work photos toward the threshold to avoid nagging a vendor whose work is pending team review; this does not publish them. If canonical data is inconsistent, missing, ambiguous, or exceeds bounds, omit projection rather than clamp or assume zero. Derive using Core's current persisted profile/media schema; confirm actual column and review-status semantics in tests.
- `observedAt`: UTC ISO timestamp with milliseconds and terminal Z (canonical `Date.toISOString()`), from the authoritative snapshot. JARVIS checks age at decoration <=30,000 ms, no more than 1,000 ms future skew, and observation not earlier than the bound inbound receipt.
- `serviceWindowExpiresAt`: canonical UTC timestamp or null when closed/ineligible. Bound to the same genuine customer inbound and authorized Anisha service window, no later than `inbound.receivedAt + 86,400,000 ms`. Do not extend it from a model reply, a different conversation, template or worker clock. Project a conservative expiry if the current service window is longer than the bound inbound's 24-hour limit. JARVIS requires expiry > current time + 250 ms; Core must recheck the actual window again at commit and delivery.
- `lastReminderAt`: canonical UTC timestamp of latest acknowledged tip-containing send for this tenant/vendor/policy, or null only if no confirmed previous reminder exists. Never greater than observation time. A queue receipt alone is not a provider send.
- `pendingReservation`: boolean; true if any unresolved reservation, queued/in-flight tip, send uncertainty or provider outcome requiring reconciliation exists for this vendor/policy. Unknown state is not false. JARVIS suppresses when true or when last reminder is less than 604,800,000 ms ago.

The existing response envelope must bind `tenantId=quickfurno`, `actor=ANISHA`, `vendorId`, `conversationId`, `inboundMessageId`, `channel=WHATSAPP`, `expectedRevision`, current `revision`, request ID, caller/audience and actual issuedAt. Preserve all existing signature/revision checks. Compute facts after the existing authoritative bound-turn read; no photo URL, photo binary, metadata, name, phone, user-asserted count, free text, history-derived count or queue hint in this projection. Non-Anisha, prospect, dashboard and unbound channels do not use it.

## 3. Exact conditional commit wire

Reuse `POST /api/internal/jarvis/vendor-support/commit` with the existing request schema, deterministic proposal ID, idempotency key, and signed response. JARVIS appends one newline and exactly one approved tip to the original natural TEXT reply. It proposes the following optional strict marker inside that reply. Example EN reply fragment:

```json
{
  "kind": "TEXT",
  "text": "How can I help you?\nTip: add at least 3 photos of your work in Dashboard > Profile. Clients choose vendors with real work photos.",
  "citations": [],
  "readReceiptIds": [],
  "workPhotoReminder": {
    "policy": "qfj.anisha-work-photo-reminder.v1",
    "language": "EN"
  }
}
```

Exact suffix strings (no rephrasing, no extra claims):

```text
Tip: add at least 3 photos of your work in Dashboard > Profile. Clients choose vendors with real work photos.
Tip: Dashboard > Profile mein apne kaam ki kam se kam 3 photos add karein. Clients asli work photos wale vendors ko choose karte hain.
```

First line EN, second HINGLISH. Marker language enum is exactly EN/HINGLISH. Hindi-only remains ordinary reply, no reminder. Require WHATSAPP channel, existing signed vendor binding and `actions: []`, nonblank base text, exactly one matching suffix at end, no occurrence of either exact tip within the base, total text length <=670 characters (JS string length). Preserve original base byte-for-byte by removing only the terminal newline and matched tip. Retain original citations/read receipts. Marker must be absent from NONE, ticket receipt, dashboard, prospect, template or action-bearing replies. Invalid marker/suffix is an existing invalid input refusal; no partial send. Ordinary legacy reply contracts remain unchanged. Do not accept a standalone reminder from a user/model or create a separate action type.

For a marked proposal, when the ordinary reply is queued, extend only the existing signed `result.delivery` object:

```json
{
  "kind": "QUEUED",
  "channel": "WHATSAPP",
  "replyId": "55555555-5555-4555-8555-555555555555",
  "workPhotoReminderOutcome": "INCLUDED"
}
```

Exact enum INCLUDED/SUPPRESSED. INCLUDED means conditional tip reserved in the queued reply; SUPPRESSED means only the original reply queued. Not proof of provider delivery. Omit `workPhotoReminderOutcome` on unmarked replies and NO_REPLY. A marker with missing outcome, or an unmarked reply with unsolicited outcome, is an invalid response to JARVIS. Preserve the same response in the durable result by idempotency key (`/api/internal/jarvis/vendor-support/result`), including on replay. Existing reply-authority rejection remains an existing error, not a successful queued receipt.

## 4. Durable seven-day ledger and atomicity

Implement a Core-owned private persistent ledger keyed by (tenant, vendor, policy), not by conversation, day/week bucket, phone number, worker or in-memory cache. A new migration can use the existing compatible private schema and service-role-only/RLS pattern. Proposed logical fields below are required semantics; select actual naming consistent with existing database conventions and review migration/rollback.

- Composite primary/unique key: tenantId, vendorId, policy (literal above).
- Last confirmed tip-containing send instant (nullable); retain across worker restart, conversation rollover and release changes.
- At most one unresolved reservation: original idempotency key, reply ID, bound conversation/inbound/revision, creation instant, and durable state such as RESERVED, SENDING, UNCERTAIN. Use opaque identifiers only. Do not store photo or ad data.
- Durable delivery reconciliation/reference for the existing outbox/provider acknowledgment. If a reservation is cleared, retain existing commit/outbox idempotency evidence and last confirmed send. Apply retention/erasure per reviewed Core lifecycle; no new unauthorized read access.

In the same transaction as the existing vendor-support commit and outbox insertion: acquire a row/transaction lock for the ledger key, safely create absent row with uniqueness enforcement, check/replay existing idempotent commit first, re-evaluate bound reply authority and current photo count/approval/window/consent plus the ledger. Use the Core database clock. An eligible reservation requires no pending reservation and no confirmed reminder in the preceding 604,800,000 ms (exactly seven 24-hour days, not calendar weeks). At the boundary equality qualifies. Never expire an unresolved reservation just because seven days passed. If eligible, reserve and queue the single original reply with tip; otherwise queue only the original base with SUPPRESSED, provided ordinary reply authority still holds. On transaction failure neither reservation nor reply may remain committed alone. On duplicate idempotency key return exact original commit result, never reserve or enqueue again.

At dispatch, under the existing outbox claim and durable reservation: recheck same bound vendor, current approved/eligible state, photo count, live window, opt-out/takeover, consent and Core flag. A failed reminder-specific check strips the tip before dispatch, without changing base text or existing base-reply authority. Never convert it to a template. A revoked ordinary reply authority blocks the whole send. If there is proven successful provider acknowledgment of the tip-containing message, persist the acknowledgment timestamp as lastReminderAt and settle reservation atomically with the delivery record; it must never move backward. If proven suppression or terminal non-delivery, settle/clear reservation without recording a successful tip. If outcome is indeterminate, retain blocked reservation until existing reconciliation establishes delivered/not-delivered; never retry an uncertain provider send blindly. Recheck outbox idempotency and same recipient so concurrent workers cannot send the tip twice. No new scheduler or provider call path.

## 5. Required tests and acceptance

Run in disposable Core test infrastructure with actual transaction concurrency and signed JARVIS fixtures. Do not run on production.

- Both EN and HINGLISH: approved photo count 0, 2 includes tip; 3, 12 and NOT_APPROVED do not. Profile/avatar-only is zero work photos; duplicates, removed/rejected and pending review cases tested against actual stored profile data.
- Context absent/OFF/malformed/stale/cross-vendor/forged/unknown; no tip on false authority, closed service window, at expiry, other channel, opt-out, takeover, action-bearing or invalid marker. A user saying "I have 0 photos" cannot change signed count. Old peers continue ordinary replies.
- Seven-day boundary: null with no reservation qualifies, 7 days minus 1 ms suppresses, exactly 7 days qualifies; future time, unresolved send and invalid observation suppress. Test across conversations and workers.
- Two simultaneous eligible turns for one vendor: exactly one reservation and tip; each ordinary authorized reply has its own existing durable slot. Verify actual atomic DB transaction, not mock-only locking. Two unrelated vendors do not block each other. Replay, restart and lost commit response never create a second tip. Failed transaction leaves neither orphan reservation nor reply.
- Change count to 3, approval or window between material, commit and dispatch. Ensure correct suppression, base preserved, no new template; true revoked authority still refuses the send. Core flag OFF before dispatch suppresses queued tip.
- Provider success, confirmed failure, suppressed delivery, indeterminate response/reconciliation and restart: actual ledger timestamps/locks, no duplicate send or premature unlock. Signed result carries original outcome, no fabricated delivered receipt.
- Cross-repo wire parity: sign material through actual Core signer, verify with JARVIS verifier, verify signed marked commit and both outcomes; reject tamper, mismatched binding, missing marker outcome, unsolicited outcome, headline/PII/additional fields and wrong language. No new secrets or vocabulary exceptions.

Record exact PR/source heads, migration and schema review, RLS/grants, default-OFF configuration, unit/type/lint/format/transaction tests and signed compatibility receipts. Report any unverified boundary. No real owner acceptance, release, migration application, live sends or enablement is implied. Both sides remain OFF until separately reviewed by Claude.
