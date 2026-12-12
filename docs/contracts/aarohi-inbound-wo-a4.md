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
