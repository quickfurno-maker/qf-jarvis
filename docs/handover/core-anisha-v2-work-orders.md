# Core handover — Anisha V2 work orders C-A1–C-A8

**Status: proposed implementation orders for Claude/Codex; default OFF; no activation or production evidence.** Transcribed from JARVIS [#407](https://github.com/quickfurno-maker/qf-jarvis/pull/407) at `9bf28201c7778cd0833595098b2d6626218b758c`, checked against JARVIS main `dc7ecb45909f1937a7d37bf2aa31b8ad6a989f61` and the Core source baseline `56cf5cf1d17148d1a16c02ab49fa9f91723d98da` cited there. Reconcile against the exact current Core head before implementation. Do not change JARVIS's existing bridge, keys or deployed configuration. This is not a claim of deployed behavior or owner approval.

## Shared authority and contract

Core exclusively owns identity, sender verification, authorization, account/lead facts, approval, payment eligibility, actual prices, claims, outbox and delivery. JARVIS proposes only. Admit exactly one explicitly approved verified WhatsApp test sender. Separate default-off flags; missing, empty or invalid test scope refuses V2. Other senders and dashboard use existing lanes. No synthetic vendor UUID for a prospect, broad actor enabling, direct provider send by JARVIS, legacy selector workaround or secret material in Git.

Exact normative schemas and signing functions, pinned at the JARVIS baseline:

- [Vendor support and prospect contracts](https://github.com/quickfurno-maker/qf-jarvis/blob/dc7ecb45909f1937a7d37bf2aa31b8ad6a989f61/apps/quickfurno-gateway/src/vendor-support-contract.ts): `supportRequests`, `supportResponses`, `prospectRequests`, `prospectResponses`, `anishaV2TurnContextSchema`, signature functions and closed error/no-reply enums.
- [Signed Core tools envelope](https://github.com/quickfurno-maker/qf-jarvis/blob/dc7ecb45909f1937a7d37bf2aa31b8ad6a989f61/packages/core-tools-v1/src/index.ts): `requestSchema`, `responseSchema`, `buildRequest`, `verifyRequest`, `signResponse`, `verifyResponse` and replay checks.
- [Registry/binding](https://github.com/quickfurno-maker/qf-jarvis/blob/dc7ecb45909f1937a7d37bf2aa31b8ad6a989f61/packages/core-tools-v1/src/projections.ts) and [journey schema](https://github.com/quickfurno-maker/qf-jarvis/blob/dc7ecb45909f1937a7d37bf2aa31b8ad6a989f61/packages/core-tools-v1/src/vendor-journey.ts).
- [Commit identity and stable UUIDs](https://github.com/quickfurno-maker/qf-jarvis/blob/dc7ecb45909f1937a7d37bf2aa31b8ad6a989f61/apps/api/src/quickfurno-whatsapp/vendor-support-core.ts).
- [WO-1C integration contract](../contracts/anisha-v2-serving-wo1c.md) and [WO-2C bounded loop](../operations/wo2c-anisha-serving-loop-20261212.md).

All shapes below are strict; fields marked optional are omitted when absent, never replaced with null unless specifically nullable. UUID = RFC variant UUID versions 1–5; instant = canonical UTC millisecond ISO string; digest = lowercase 64 hex SHA-256; revision = nonnegative safe integer; opaque = 1–240 ASCII characters from A–Z, a–z, 0–9, period, underscore, colon, hyphen. Use the machine schemas for exact enum/length checks and canonical signed bytes, not permissive reinterpretation.

### Shared tool envelope (C-A2, C-A4–C-A6, C-A8)

POST `/api/internal/jarvis/core-tools/v1/invoke`. Request fields: protocol `qfj.core-tools.v1`, version 1, requestId UUID, issuedAt instant, caller `qf-jarvis`, audience `quickfurno-core`, binding, toolId, kind READ or PROPOSE, parameters (tool-specific strict object), deadlineAt instant, idempotencyKey digest only for PROPOSE.

Binding fields: tenantId `quickfurno`, actor `ANISHA`, subject `{kind: VENDOR, vendorId: UUID}` or `{kind: PROSPECT, prospectRef: opaque}`, conversationId UUID, inboundMessageId UUID, channel `WHATSAPP`, expectedRevision revision. For this canary only the VENDOR binding may propose callback, claim or support ticket. Prospect may read journey or request pack cards only. Recheck subject/channel/actor/turn/sender, test flag, current authority, revision and deadline before effect.

Response common fields: protocol, version, requestId, issuedAt, exact echoed binding, toolId; caller `quickfurno-core`, audience `qf-jarvis`. READ success adds outcome OK, kind READ, revision, receiptId UUID, observedAt instant, data. PROPOSE success HTTP 202 adds outcome PENDING, kind PROPOSE, revision, receiptId, observedAt, echoed idempotencyKey, data. Refusal adds outcome ERROR, kind, error `{code, retryable: false}`; code from exact errorCode enum (INVALID_CONTRACT, AUTHENTICATION_FAILED, CHANNEL_DISABLED, IDENTITY_MISMATCH, SUBJECT_BLOCKED, STALE_REVISION, REQUEST_EXPIRED, REPLAY, RATE_LIMITED, UNAVAILABLE, POLICY_REFUSED). Never return PENDING on refusal.

For a proposal, compute SHA-256 hex over UTF-8 JSON.stringify of the array `[PROTOCOL, tenantId, actor, subject, conversationId, inboundMessageId, toolId, parameters]` with subject and parameters parsed by the canonical schemas before serialization. Do not include requestId or model tier in this key. Enforce signed request replay protection separately; an identical business retry must never repeat an effect. Persist effect and response receipt atomically or reconcile indeterminate outcome before any new write. Validate response binding/revision/receipt/idempotency. Dedicated role-separated Ed25519 request/response keys; exact method/path/domain and canonical bytes as in source. Maximum wire 524288 bytes, deadline <=15s, issuedAt skew <=30s. No legacy caller authority implied by a V2 signature.

### Shared registered/prospect material and commit envelopes (C-A1, C-A3, C-A7)

Registered common fields: protocol `qfj.vendor-support`, version 1, requestId, issuedAt, caller, audience, tenantId `quickfurno`, actor `ANISHA`, vendorId UUID, conversationId, inboundMessageId, channel `WHATSAPP`, expectedRevision. Prospect common fields: protocol `qfj.anisha-prospect-support`, version 1, requestId, issuedAt, caller, audience, tenantId, actor, channel `WHATSAPP`, subjectKind `PROSPECT`, conversationId, inboundMessageId, expectedRevision (no vendorId). Requests: caller `qf-jarvis`, audience `quickfurno-core`, add deadlineAt. Responses: reverse roles, same identity binding; do not add deadlineAt. All use source-defined signature domains and exact endpoints.

- Material request: common request fields only. Material response: common response fields plus outcome OK, revision, authority, inbound, anishaV2; registered also history. Authority fields: humanTakeover, jarvisAllowed, aiPaused, channelDeliveryEligible, vendorEligible (prospect instead prospectEligible), all booleans; conversationState OPEN/PAUSED/HUMAN/CLOSED; subjectStatus clear/erased/anonymised/tombstoned/in-progress; dataClass HOSTED_ALLOWED/LOCAL_ONLY/HUMAN_ONLY. Inbound = messageType TEXT, normalizedText (1–4096), receivedAt instant. Registered history max 12 chronological records (role VENDOR/ANISHA/STAFF, channel WHATSAPP/VENDOR_DASHBOARD, text, occurredAt), total text <=6000.
- anishaV2 = schema `qfj.anisha-v2-turn.v1`, binding (same V2 tool binding), senderNumberSha256 (verified canonical E.164 including +; pseudonymous, never logged/model-visible), journey (exact schema below), eligibleAssignments optional array max 25 unique assignmentRef values (1–80 safe ASCII alphanumeric/underscore/hyphen) and reasons (one or two distinct NOT_REACHABLE/NOT_NEEDED). Prospect assignments empty or absent. Inner and outer binding/revision must match; V2 material required on every admitted canary turn.
- Result request: common request + idempotencyKey. Response common + outcome NOT_FOUND/PENDING/REJECTED and same idempotencyKey, or outcome COMMITTED and result. Commit request: common request + proposalId UUID, idempotencyKey, actions, reply; prospect adds verified opaque prospectRef. Commit response: common + outcome COMMITTED/REPLAYED and result; prospect echoes prospectRef. Result fields: idempotencyKey, resultingRevision (>= expectedRevision), actionReceipts, delivery. For V2 guidance only, actionReceipts is empty or one exact receipt; delivery is `{kind: QUEUED, channel: WHATSAPP, replyId: UUID}` or `{kind: NO_REPLY, reasonCode: NO_REPLY_CODES}`.
- V2 reply: `{kind: TEXT, text, citations, readReceiptIds}` (max 670 text, max 8 opaque citations, max 8 UUID readReceiptIds registered; empty prospect), or `{kind: NONE, reasonCode}` with zero actions. V2 actions zero or one `{kind: REQUEST_TEAM_GUIDANCE, actionId: UUID, reason: UNRESOLVED, note: "Team guidance required."}` only alongside TEXT. Receipt exactly `{kind: REQUEST_TEAM_GUIDANCE, actionId, outcome: PENDING}`. Legacy registered schema remains unchanged. ERROR response: common response + outcome ERROR, error `{code: SUPPORT_ERROR_CODES, retryable: boolean}` (registered optionally retryAfterMs 1–600000; prospect no extra field).
- Registered commit key SHA-256 hex of newline-joined `qfj.vendor-support.commit.v1, tenantId, vendorId, conversationId, inboundMessageId, channel`. Prospect commit key SHA-256 hex of newline-joined `qfj.anisha-prospect-support.commit.v1, tenantId, conversationId, inboundMessageId, channel`. Stable IDs: SHA-256 bytes of `qfj.vendor-support.id.v1\n` + key + newline + purpose, first 16 bytes; byte 6 low nibble retained with high nibble 0x50, byte 8 low six bits retained with high bits 0x80, standard lowercase UUID formatting. Purpose `proposal` for proposalId and `needs-team-v2` for guidance actionId. Persist by commit key and action ID. PENDING result triggers reconciliation, not new inference or duplicate proposal. Recheck manual takeover, revocation, current revision and delivery eligibility transactionally.
- Prospect wire <=65536 compact JSON bytes; request deadline <=20s from original signed receivedAt; result reconciliation fresh <=2.5s. Reserve separate commit window, no new effects when deadline/authority invalid. Use exact role-separated vendor support signing helpers; never trust queue payload for current authority.

### Exact journey v1 fields

- schema `qfj.vendor-journey.v1`; revision; observed_at instant; whatsapp_verified boolean; stage UNREGISTERED/DRAFT/SUBMITTED/HELD/APPROVED_NO_PACK/ACTIVE/LOW_CREDIT/SUSPENDED.
- registration = current_step nullable (WHATSAPP_VERIFIED/BUSINESS_SERVICES/OFFICE_COVERAGE/BUSINESS_DETAILS/REVIEW_SUBMIT), missing_items max 20 closed code-format strings, hold_reason nullable code-format string, profile_complete boolean.
- credits nullable `{available: count, intro5_used: boolean}`; recent_leads nullable `{assigned, connected, not_reachable, not_needed, no_update}` (all counts). Count integer 0–1000000.
- open_claims max 25 unique `{reference, state: UNDER_REVIEW}`; open_tickets max 25 unique `{reference, state: OPEN | ADMIN_REPLIED | VENDOR_REPLIED}`; reference 1–80 safe ASCII alphanumeric/underscore/hyphen.
- packs max 12 unique pack_id, each `{pack_id, name, credits, price_paise, eligible, once_per_vendor}`; name 1–64 safe letters/marks/numbers/spaces/hyphens, credits positive count, price_paise integer 1–999999999, booleans for eligibility and once-only.
- purchase_allowed boolean; next_best_action NONE/REGISTER/COMPLETE_PROFILE/WAIT_FOR_REVIEW/VIEW_PACKS/OPEN_DASHBOARD/UPDATE_LEAD/REPORT_BAD_LEAD/RENEW_PACK/TEAM_GUIDANCE. Strict schema consistency checks: DRAFT iff current_step present, HELD iff hold_reason present, purchase_allowed only for approved/verified/complete profiles, no eligible pack when purchase not allowed, no packs if WhatsApp unverified; LOW_CREDIT <=3 and ACTIVE >3. Prospect only UNREGISTERED/DRAFT, no private credits/recent leads/claims/tickets or purchase eligibility. Match revision; observed_at <=30s old and <=1s future. Do not add raw trust fields to strict v1: agree a versioned trust projection and paired JARVIS reader before enabling; status booleans and closed next steps only.

## Work orders

### C-A1: signed journey

**Implementation:** Extend registered /api/internal/jarvis/vendor-support/turn-material using existing signed qfj.vendor-support response with optional anishaV2; every canary turn MUST contain qfj.anisha-v2-turn.v1. Bind quickfurno/ANISHA/WHATSAPP, exact conversationId/inboundMessageId/expectedRevision, VENDOR vendorId or verified opaque PROSPECT prospectRef, canonical senderNumberSha256, and signed qfj.vendor-journey.v1. All identity from Core, no model IDs.

**Acceptance:** Positive and negative signed roundtrip tests with exact outer/inner binding, same revision, observed_at <=30s old and <=1s future; revoked authority, wrong sender, stale revision, unknown/held/inactive subject, takeover and paused state refuse. Existing noncanary and dashboard responses unchanged.

### C-A2: journey read

**Implementation:** Port exact reviewed JARVIS registry/projections (packages/core-tools-v1/src/vendor-journey.ts and projections.ts) to Core lib/jarvis/coreTools. Implement READ_VENDOR_JOURNEY {} -> signed OK READ {readType, journey}; stage UNREGISTERED/DRAFT/SUBMITTED/HELD/APPROVED_NO_PACK/ACTIVE/LOW_CREDIT/SUSPENDED, current step/missing items/hold reason/profile complete, credits/intro-used, recent lead counts, open claims/tickets, packs (pack_id/name/credits/price_paise/eligible/once_per_vendor), purchase_allowed and next_best_action. Low credit 0–3; active >3. Unknown values null; prospective lane never receives private credits/leads/claims/tickets or purchase eligibility. Coordinate strict schema version for new trust readiness; no date/day count.

**Acceptance:** Exact signed fixture parity; fresh own-account facts, live price/eligibility, approved but Aadhaar-unverified blocked, GST absent/failed not purchase blocker, no unsupported profile/hold assumptions. Never construct raw identities from user text.

### C-A3: prospect transport

**Implementation:** Add exact verified sender test-only route to signed /internal/v1/quickfurno/whatsapp-turn (ANISHA/prospect, original receivedAt, no normalizedText). Implement signed POST /api/internal/jarvis/anisha-prospect/turn-material, /result, /commit, protocol qfj.anisha-prospect-support v1; machine schema apps/quickfurno-gateway/src/vendor-support-contract.ts prospectRequests/prospectResponses. Use existing role-separated vendor-support signature domains bound to exact endpoint and canonical compact bytes <=65536.

**Acceptance:** Core dedupe by exact subject/turn/revision; 20s deadline from receivedAt, result reconciliation with fresh 2.5s bound. Commit idempotency SHA256 of newline-joined protocol qfj.anisha-prospect-support.commit.v1, tenant, conversation, inbound, channel. Result NOT_FOUND/PENDING/REJECTED/COMMITTED. Only safe TEXT <=670 or NONE plus optional single guidance. No fabricated vendor IDs; no noncanary enqueue or cross-sender access.

### C-A4: REQUEST_PACK_CARDS

**Implementation:** Through /api/internal/jarvis/core-tools/v1/invoke using signed PROPOSE {} -> 202 PENDING with data {readType:"REQUEST_PACK_CARDS",state:"PENDING",proposalRef}; verified vendor or prospect, matching idempotencyKey, receiptId, revision and observation time. Reuse services/anishaPackCardService.ts and current official pack renderer on the authorized Core delivery path.

**Acceptance:** One durable proposal/outbox effect on replay, current catalogue/eligibility, Intro once, no delivery days, no priority/site-visit claims, prospect public cards only, owner-approved vendor official link gated by Aadhaar before payment. Do not put private pay-link tokens or raw prices into model input; Core generates provider payload. Pending means pending, never claim sent before receipt.

### C-A5: REQUEST_TEAM_CALLBACK

**Implementation:** Signed PROPOSE {reason} using existing closed topic enum PAYMENT_CREDITS/BAD_LEAD/PROFILE_VERIFICATION/TECHNICAL_PROBLEM/OTHER -> 202 PENDING matching proposalRef. Vendor-bound only in current registry; for verified prospects the only allowed tools are READ_VENDOR_JOURNEY and REQUEST_PACK_CARDS. Prospect Need help? / callback must use existing guidance/team path or separately reviewed signed contract expansion.

**Acceptance:** Durable VOX team queue with correct vendor/turn/reason and dedupe; no automatic outbound call or promised callback time. Prove no other vendor's data and no duplicate callback on retry.

### C-A6: OPEN_LEAD_CLAIM

**Implementation:** Registered-vendor signed PROPOSE {assignmentRef,reason:NOT_REACHABLE or NOT_NEEDED} -> 202 PENDING matching proposalRef. Include eligibleAssignments in signed anishaV2 only for that vendor (max 25 unique safe refs 1–80 chars, closed unique allowed reasons). JARVIS exposes turn-local claim aliases only.

**Acceptance:** Recheck exact delivered assignment ownership, current claim eligibility and four-working-hour window, status progression, duplicates, review reason and current authority at Core. Use existing bad-lead report/owner decision path and reviewed credit or replacement remedy. Agent never approves, restores credit, assigns replacement or refunds cash. Invalid/stale/cross-vendor/late/duplicate cases cannot create second claim.

### C-A7: needs_team -> VOX

**Implementation:** Registered support and prospect commit accept one REQUEST_TEAM_GUIDANCE action (deterministic UUID actionId, reason UNRESOLVED, note Team guidance required.), accompanying TEXT, no combined legacy actions. Signed action receipt kind REQUEST_TEAM_GUIDANCE, same actionId, outcome PENDING. Extend existing qf_vendor_support_commit_v1 or reviewed equivalent atomically to enqueue response plus pending team attention; add prospect equivalent.

**Acceptance:** Read back one durable VOX item and one Core-authorized reply, same turn idempotency and action ID, not just a sentence. Do not change owner, aiPaused, humanTakeover, or agent assignment. Manual takeover/revocation during the race must block reply and pending effect as appropriate.

### C-A8: support, feedback, renewal and trust

**Implementation:** Retain signed OPEN_SUPPORT_TICKET with topic and pending receipt; bridge to existing dashboard/VOX support without duplicate ticket. Project current lead status and balance; direct vendor to official lead status update path, no new V2 status mutation tool. Verify current buy readiness in Buy/dashboard/pay-link order creation and payment admission/activation: approval distinct from live mandatory Aadhaar verification; GST optional, verified badge/invoice only. Need help? handled via team.

**Acceptance:** Pending or unverified Aadhaar prevents payment on every entry path (not approval). Verified Aadhaar plus all actual authorized readiness permits official checkout; no GST still permits. Confirm one credit per delivered lead, one WhatsApp alert via Core, status options and forward-only updates, claim/review and current renewal. Use synthetic/no-charge or owner separately authorized transaction fixture; no real purchase just to test chat.

## Owner policy and release acceptance

Owner direction: no lead delivery dates or day counts, credits never expire, GST optional and auto-verified if entered, never a buying blocker. Approved profile and completed Aadhaar verification are distinct; Aadhaar required before buying, never before approval. DigiLocker guidance only, about two minutes for verification (not guaranteed), Need help? requests team callback without promised timing, name check only, never ask for or show Aadhaar digits, DOB, address, photos or OTP. Vendor-facing language uses interior, not pro. No unverified numeric price, high-budget priority or free site-visit promise. No cash refund promises; owner decides remedies. These are content requirements, not proof that Core's deployed gates are implemented.

Every action requires an exact signed test fixture, positive and negative contract parity, authentication/role separation, replay and idempotency (including crash after effect before reply), stale/wrong revision, wrong sender/cross-subject, disabled flags, takeover/revocation race and durable VOX/outbox/readback evidence. Verify actual payment admission on every path; use synthetic/no-charge fixtures only unless separately authorized. For the V2 bounded loop, at most three total tool attempts, one SELECT and one FINAL model call, eight-second bound with separate commit reserve. No retry after ambiguous writes; reconcile by exact durable key. No raw receipts, identity material, prices or private IDs into model. A pending proposal remains pending.

Run the 21 English/Hindi/Hinglish canary cases and negative controls from #407 only after exact-head green CI, independent security review, signed release and separately approved held activation. Record actual evidence; missing is inconclusive, never a pass. Core owns the rollout and rollback; Claude alone reviews, merges and deploys. All flags remain off until authorized. No production access, owner approval or deployment is implied by this handover.
