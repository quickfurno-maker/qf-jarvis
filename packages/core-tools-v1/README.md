# Core tools v1 — shared signed contract draft

Status: default OFF, no serving route or model-tool registration. This package is a proposal for independent Core review. It does not replace, edit, or retire qfj.vendor-support v1 or the current catalog/lead-rescue paths.

## Port exactly

Copy `packages/core-tools-v1/src/index.ts` and `src/projections.ts` byte-for-byte with zod 4.6.6 and Node 24. The TS declarations produced by the package build derive from the same schemas (`CoreToolBinding`, `CoreToolRequest`, `CoreToolResponse`, `CoreToolSelection<T>`, `CoreToolParameters<T>`, `CoreToolData<T>`). Copy `fixtures/schemas.json`, `fixtures/signed-fixtures.json` and the verification tests. JSON Schema describes wire fields plus per-tool parameters/results; the strict TS parser is authoritative for cross-field refinements, authenticated identity, signature, replay and freshness. The generated schemas are checked for drift in tests. Fixtures contain two ephemeral test-only public keys and signed raw UTF-8 bytes; never enroll those keys or regenerate to mask a failure.

## Wire and registry

POST /api/internal/jarvis/core-tools/v1/invoke, protocol qfj.core-tools.v1, version 1. One operation per request. Exactly compact JSON.stringify UTF-8 (no duplicate keys, alternate escape encodings, or whitespace). Max request and response 524288 bytes; caller must bound streaming before parsing and reject redirects/alternate paths/query. JARVIS caller, Core audience, requestId UUID, canonical UTC issuedAt and deadlineAt; max 15 seconds, skew 30 seconds. Response reverses direction, echoes binding, tool ID/kind/request ID, canonical issuedAt. Separate Ed25519 request and response roles with distinct IDs and canonical DER SPKI keys; no reuse across roles or existing vendor-support roles (enrollment policy must check those roles too).

| Tool ID                        | Kind    | Actor  |
| ------------------------------ | ------- | ------ |
| READ_VENDOR_APPLICATION_STATUS | READ    | ANISHA |
| READ_VENDOR_PROFILE            | READ    | ANISHA |
| READ_VENDOR_CREDITS            | READ    | ANISHA |
| READ_RECENT_LEADS              | READ    | ANISHA |
| READ_LEAD_CLAIMS               | READ    | ANISHA |
| READ_RECENT_SUPPORT_TICKETS    | READ    | ANISHA |
| READ_RECENT_PAYMENTS           | READ    | ANISHA |
| READ_VENDOR_CATALOG            | READ    | ANISHA |
| READ_CLIENT_ENQUIRY_STATUS     | READ    | RIYA   |
| READ_CLIENT_CALL_WINDOW        | READ    | RIYA   |
| OPEN_SUPPORT_TICKET            | PROPOSE | ANISHA |

Vendor projections are copied from current signed vendor-support reads and live catalog. Profiles and claims remain WhatsApp-only. No new data fields in those projections. Pagination remains bounded 1–25, claims limit required, cursor opaque; Core scopes cursor to the exact owner and query. Core must screen the existing lead/payment display labels before projection, never return contact details or raw account records. Fast responder remains a wire-compatible field, not a promised badge. The client status and call window are proposed minimal projections of existing Core lead state and call-window records: status RECEIVED/ASSIGNED/CLOSED/UNKNOWN and nullable explicit bounded UTC start/end with Asia/Kolkata timezone. Core must confirm the safe mapping against actual current state before implementation; no new persisted state, no invented appointment, no internal quality/duplicate reasons, no vendor/customer identifiers beyond the bound subject. If no authoritative current window exists, return null. All call windows within 09:00–21:00 IST same calendar day; Core owns actual decisions.

The binding is supplied by Core-authenticated conversation material, not a model. It contains tenant quickfurno, ANISHA/VENDOR/vendorId or RIYA/CLIENT/leadId, conversationId, inboundMessageId, channel and expectedRevision. Tool selection only accepts toolId and strict allowlisted parameters. No alternative vendor/lead ID, path, SQL, phone/email/GST/bank, free-form ticket summary, tools, message or direct write. Core independently re-resolves binding and authorizes current subject, channel, revision, consent, human takeover, data class and tool permission before execution. Do not trust a JARVIS-signed identity as evidence of ownership. Never expose raw receipt identity or assignment refs to user/model.

READ returns HTTP 200 outcome OK with revision, receiptId, observedAt and strictly parsed data. PROPOSE open support ticket accepts only the existing topic enum and a transport-derived idempotency hash. It creates at most a Core-side pending proposal subject to Core policy, returns HTTP 202 outcome PENDING, idempotencyKey and opaque proposalRef; not an actual ticket, send, approval, credit, payment or status write. Core owns later decisions and actual ticket creation. Enforce one pending support proposal per bound inbound turn and reject conflicting repeated payloads. No automatic execution of proposals. Signed error is HTTP 4xx/5xx outcome ERROR, closed error code, retryable false; no business facts. Unknown/malformed/unauthenticated/expired traffic fails closed. Do not silently accept alternative outcome/status combinations.

Request signature headers x-qfj-key-id, x-qfj-signature; LF-joined (no trailing newline): qfj.core-tools.v1.request.http.sig.v1, POST, path, caller, audience, requestId, issuedAt, keyId, base64url SHA256 raw bytes. Response x-qfj-key-id, x-qfj-response-issued-at, x-qfj-response-signature; LF-joined qfj.core-tools.v1.response.http.sig.v1, POST, path, request audience, request caller, requestId, request raw hash, decimal status, response issuedAt, keyId, response raw hash. Canonical 64-byte Ed25519 signature base64url, verify exact request/response bytes and status. Responses must arrive before request deadline; read observation no older than 30s, catalog generation <60s.

## Core port and acceptance checklist

- Add separate OFF-by-default Core endpoint and dedicated role enrollment; preserve existing vendor-support keys/contract unchanged.
- Implement real ownership and authorization from authenticated conversation record and current revision. Pass independently resolved binding into admitRequest. Reject other actor, foreign subject, blocked user, disabled channel, stale revision. Use atomic durable replay store keyed by tenant/request ID across replicas/restarts/key rotation. Reject capacity/DB error; do not use the fixture in-memory claim. The request guard claims after signature/binding; final Core policy must recheck in transaction.
- Map each registry ID to existing scoped read projection only. No generic database access or model-provided parameters beyond schema. Confirm client status/call-window mapping with Claude. For a proposal, validate policy and dedup transactionally; never execute existing OPEN_SUPPORT_TICKET commit action from this endpoint.
- Verify all 16 signed fixtures, negative identity/replay/expiry/privacy/role collision/page-size tests and schema generation. Enforce actual exact raw signatures. Add independent Core integration tests with two vendors and two client leads, stale revisions, key rotation, replay, and unauthorized pending proposals.
- JARVIS client has explicit enabled flag; no production config switch or tool registration is added here. Only after Core port and owner-approved release add a reviewed bounded HTTPS transport and runtime caller in a separate PR. No service activation by this contract draft.
