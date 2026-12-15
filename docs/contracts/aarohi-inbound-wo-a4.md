# WO-A4 — Aarohi inbound-only AI canary (review draft)

Status: OFF. This draft implements the separate signed-turn planner and the
sealed OpenAI reply-choice adapter. It does not register an ingress endpoint,
change the production worker's existing Aarohi exclusion, open a queue lane,
start an outreach worker, or change any Core/VOX code. No production approval
or knowledge seal has been issued. The A3 exact owner-approved multilingual
reply records, reviewed evidence and Codex's Core integration remain gates.

## Codex/CTO contract for serving composition

Use a dedicated signed material/read/result/commit path for Aarohi inbound
canary turns only. Do not use a fake vendor UUID, route through Anisha's number,
or allow the existing generic specialist or outreach worker to process these
turns. Keep Stage A+ scripted intake unchanged for all noncanary senders.

Core supplies compact JSON signed by its separately enrolled Ed25519 response
role, using the strict exported aarohiInboundTurnSchema. Exact fields:

- protocol qfj.aarohi-inbound-turn.v1; issuer quickfurno-core; audience qf-jarvis
- binding: tenantId quickfurno, actor AAROHI, channel WHATSAPP, conversationId
  and inboundMessageId UUID, expectedRevision nonnegative integer, requestId
  UUID for the authenticated material request. All match the admitted queue
  reference and the request the worker actually made.
- sender: accountAlias aarohi (Core's actual alias), wabaId and phoneNumberId.
  Match the independently configured dedicated account exactly. Do not accept
  model-provided or user-provided identifiers.
- senderNumberSha256: lowercase SHA-256 of the verified canonical E.164 number,
  including + with no whitespace. The canary accepts exactly one independently
  configured test hash; do not log or forward it to the model.
- subject: kind PROSPECT, prospectRef opaque; no vendor/account data. Stage is
  UNREGISTERED, DRAFT, SUBMITTED, HELD, APPROVED, SUSPENDED or REJECTED, selected
  by Core. APPROVED is not an Aarohi reply path: Core owns the Anisha transition.
- purpose INBOUND_REPLY; intent MESSAGE or STOP; message is the minimized
  inbound text (1–600 chars). No first-contact/outreach, images, memory or tools.
- issuedAt, expiresAt, receivedAt, customerWindowExpiresAt: exact UTC ISO
  milliseconds; fresh signed material valid at most 30 seconds; inbound turn
  total 20 seconds, with commit reserve. Customer-service window must be open.
- authority: senderVerified, jarvisAllowed, customerWindowOpen, humanTakeover,
  aiPaused, suppressed booleans; subjectStatus clear/blocked/unknown;
  dataClass HOSTED_ALLOWED/LOCAL_ONLY/RESTRICTED. Refuse missing or false
  authority before catalogue or inference access.

Envelope {raw,keyId,signature}, bounded 65536 UTF-8 bytes for raw, signature
unpadded base64url Ed25519 over newline-joined:

    qfj.aarohi-inbound-turn.response.sig.v1
    quickfurno-core
    qf-jarvis
    <key ID>
    <lowercase hex SHA-256 of exact raw body UTF-8 bytes>

Use existing authenticated request signing/replay protection and an
independently enrolled public response key. The planner verifies the exact
request ID, binding, signature, freshness and dedicated account. The transport
and worker must still own the durable exclusive turn slot, read existing
result before inference, derive deterministic commit and action IDs from the
authenticated turn and reconcile a lost commit acknowledgement. No automatic
retry of an uncertain mutation. No live transport implementation in this
draft; agree the actual material/result/commit URLs with Codex first.

Planner results: OFF/LEGACY preserve the current scripted lane only for
noncanary/unconfigured routing. REFUSED no new reply. OPT_OUT is no reply:
Core's canonical STOP handling records suppression independently even with AI
off, before any call into the planner. ANISHA_REQUIRED is a routing disposition,
not proof of a completed handoff; Core owns it. REPLY carries only exact text
and needsTeam; the future worker signs a commit bound to the same request,
subject, conversation and inbound revision. If needsTeam is true, include one
pending REQUEST_TEAM_GUIDANCE action atomically with TEXT; no HANDOVER,
aiPaused, takeover, ownership change or new business action. Core rechecks
identity, STOP, suppression, manual takeover, expiry and revision at commit.

## Seal, model and commercial gates

Aarohi's separate qfj.aarohi-inbound-seal.v1 is verified against the exact
source head, reviewed prompt and schema digests, the certified base seal
digest, OpenAI data controls, distinct Luna/Sol evidence, and the exact
independently accepted AAROHI v2+ corpus and approval. Customer reply records
use three exact lines EN: ..., HI: ..., HINGLISH: ... with no internal jargon,
static currency amounts, arbitrary links or unauthorized numeric claims.
They are prepared only after the A3 owner approves the text and approves the
localized rendering. No other agent's or V1 release evidence is reused. The
artifact review binds the canonical candidate and evidence digests. The
operator must verify custody and pin the full seal file separately. The
existing sealed gateway needs the new independently accepted evaluation
bindings registered by the reviewed composition before inference.

The gateway receives only minimized safe question text, language and approved
reply choices. It uses existing adaptive complexity (Luna by default, Sol for
COMPLEX), strict closed ID selection, provenance checks, one bounded call,
no other provider, no fallback model or tool capability. Exact server
rendering of approved replies prevents a fabricated price, link or action from
model output. Sensitive/ambiguous requests produce non-pausing team guidance.
Status is rendered only from the signed stage. Price-only intent uses the
existing verified WO-4B current catalogue reader for AAROHI and the A3
deterministic multilingual renderer. No stale/static price authority, payment
link or purchase claim; absent/invalid current catalogue yields unavailability.

Tests use synthetic in-memory signing keys and simulated evidence/gateway.
No live model or Core calls, credentials, messages or production changes.
Remaining release gates: owner acceptance of the exact localized corpus,
independent real evaluation and red-team evidence; dedicated ingress/queue,
verified read and signed commit integration with Codex; production config
parser and existing sealed gateway registration, owner canary test,
and full exact-head CI. The legacy production exclusion remains unchanged.

## 14 December follow-up — checklist row 50, dedicated canary serving boundary

The new `createAarohiCanaryServing` composition is OFF by default and not
imported by any existing production worker entry. It composes the existing
Aarohi inbound planner and two independently certified model tiers; no provider
is constructed here. It checks a separately configured exact current
localized AAROHI v3+ revision and corpus digest against the operational seal,
in addition to the existing exact-head/evidence and dedicated account/hash
checks. No old v2 content-only seal can enable this processor.

The existing 12 Dec `aarohi.v2.CONTENT_SEAL.json` explicitly says
`localizedCopyReviewRequired: true`, `operationalSealIssued: false`.
It is historical owner wording evidence, not an active serving seal. The
new #402 owner-approved FAQ policy candidate is also not an operational
localized reply seal: some entries are English rubrics, and the 25-row
policy corpus is not the existing bounded three-language reply-choice set.
CTO must review exact current localized reply choices (including superseding
Aadhaar purchase gate, live coverage and claim/replacement wording), pin their
digest, and obtain real independent exact-head evaluation/red-team evidence
for both tiers. Do not translate and claim approval or issue a seal in CI.

### Proposed Core peer (not a deployed endpoint)

Core repository inspection did not find a matching signed inbound contract.
Codex/CTO must confirm or implement the following dedicated protocol before
production composition. Do not route through generic AAROHI inference or
remove Anisha's existing AAROHI exclusion to make a test pass.

- Fixed origin `https://quickfurno.in`; POST
  `/api/internal/jarvis/aarohi-inbound/v1/{result,material,commit}`.
  Contract protocol `qfj.aarohi-inbound-canary.v1`. Request contains caller,
  audience, operation, fresh requestId UUID, idempotencyKey SHA-256, queue
  (exact stable binding without requestId, senderNumberSha256, receivedAt),
  issuedAt, deadlineAt, and proposal only for commit.
- Request signature Ed25519 on newline-joined
  `qfj.aarohi-inbound-canary.request.sig.v1`, POST, exact path, qf-jarvis,
  quickfurno-core, keyId, SHA-256 of exact request body. Separate request
  key and response role; use bounded existing HTTP port, no redirect.
- Response compact signed `{raw,keyId,signature}`, signature domain
  `qfj.aarohi-inbound-canary.response.sig.v1` then exact path,
  quickfurno-core, qf-jarvis, keyId, SHA-256 of raw. Raw contains protocol,
  issuer, audience, operation, requestId, idempotencyKey, exact queue,
  issuedAt/expiresAt and a strict outcome payload. Max 128 KiB wrapper,
  5-second call/lifetime. Material payload nests the existing independently
  signed inbound-turn wire (64 KiB raw) with actual material request nonce.
  No partial results or raw diagnostics. See executable schemas for field
  order and exact types; use signed synthetic interchange tests.
- `result` precedes inference; ABSENT proves no in-progress commit,
  PENDING prevents another model call, COMMITTED returns exact receipt.
  The external queue adapter must own a durable exclusive turn lease
  across processes; no local mutex accepted. Core atomically binds and
  rechecks the same stable conversation/inbound/revision, sender hash,
  dedicated sender account, suppression/window/owner allowlist and authority
  at commit. Stable SHA-256 idempotency key excludes request nonces.
- Only bounded TEXT plus optional one deterministic REQUEST_TEAM_GUIDANCE
  action is permitted. Core receipt binds key, proposal digest, resulting
  revision, delivery QUEUED/NO_REPLY and optional teamActionId. A queued
  receipt is not a provider send/delivery claim. Lost commit acknowledgement
  triggers one result read, never a second commit. STOP and ANISHA_REQUIRED
  are dispositions owned by Core, not claimed completed actions. The current
  scripted noncanary path is unchanged; no generic fallback from a refused
  canary.
- No exact production endpoint/key custody, queue lease implementation or
  activation config was supplied or inspected live. Keep all switches OFF
  until the Core peer, signed interchange, operational seal, approved
  model gateway composition and isolated owner-number canary are reviewed.
  No migration, send, deployment or provider invocation by this draft.

## 15 December independent-main handoff

This draft carries the four #422 work commits only, based directly on main (not on #424 or the old stacked history). The governed v3 policy candidate has 25 records, REVIEW_REQUIRED, and the AAROHI golden corpus has 100 questions (48 owner directive, 29 Core-verified policy, 23 live-Core-required). These are not the independent localized operational seal or evidence of a live OpenAI evaluation. The work order now describes Aarohi as a client agent, whereas this signed contract is expressly a prospective-vendor acquisition lane. Do not silently widen PROSPECT into homeowner/customer authority or change account routing. CTO/owner must reconcile that role before enablement. RAG ingestion/read-side binding, actual dedicated-account OpenAI gateway composition, durable Core lease and signed peer, VOX action receipt, exact localized approval, real golden and red-team evaluation and an owner-only live canary remain mandatory. Keep OFF; this draft only supersedes #422's source changes, not its missing runtime gates.
