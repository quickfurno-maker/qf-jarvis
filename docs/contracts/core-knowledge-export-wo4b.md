# WO-4B — signed Core knowledge export and inactive release build

Default OFF. This adds a shared export consumer and per-agent inactive release
pipeline. It does not change any running agent, knowledge release, model seal,
or Aarohi lane. Do not enable, install, or publish from this draft.

## Proposed Core wire contract (for CTO implementation)

Read-only POST `/api/internal/jarvis/core-knowledge-export/v1/read`. Existing
bounded internal HTTP transport; no provider-native capability, mutation, or
retry. Production origin is exactly https://quickfurno.in. The request uses
compact UTF-8 JSON with these fields: protocol qfj.core-knowledge-export.v1,
version 1, tenantId quickfurno, caller qf-jarvis, audience quickfurno-core,
requestId UUID, issuedAt and deadlineAt UTC millisecond ISO timestamps (maximum
5 seconds). Headers x-qfj-key-id, x-qfj-signature. Signature is Ed25519,
unpadded base64url, over newline-joined fields:

    qfj.core-knowledge-export.request.http.sig.v1
    POST
    /api/internal/jarvis/core-knowledge-export/v1/read
    qf-jarvis
    quickfurno-core
    <key id>
    <lowercase hex SHA-256 of exact request body UTF-8 bytes>

Core authenticates caller, dedicated key role, request freshness and replay
before reading data. Do not accept a vendor/client or model-supplied identity.

HTTP 200 returns compact JSON envelope `{raw,keyId,signature}`; raw is a
string containing the exact compact export JSON. Response signature is over
newline-joined fields:

    qfj.core-knowledge-export.response.sig.v1
    quickfurno-core
    qf-jarvis
    <key id>
    <lowercase hex SHA-256 of raw UTF-8 bytes>

Raw fields: protocol qfj.core-knowledge-export.v1, version 1, tenantId
quickfurno, caller quickfurno-core, audience qf-jarvis, revision (positive
safe integer), issuedAt/expiresAt (UTC milliseconds), content.

Content exact fields:

- packs (0–12): packId safe reference, name, leads integer, pricePaise
  positive integer, oncePerVendor boolean, deliveryDays integer or null.
  No per-vendor eligibility or account data.
- categories (0–40): name and subcategories array (0–40).
- cities (0–64): names.
- policies (0–100): policyId, agent RIYA/ANISHA/AAROHI, text (non-price
  policy only, max 4096 chars). No credentials, user data or authority
  to approve/publish. Existing Aarohi vocabulary is retained for shared
  schema compatibility, not an Aarohi activation task.

Strict machine schema: coreKnowledgeExportSchema in
apps/api/src/knowledge-freshness/core-knowledge-export.ts. Envelopes max
512 KiB, no duplicate keys, no unknown fields; labels and IDs bounded.
Dedicated export public keys and request key must not share key ID or SPKI
with one another or the supplied other enrolled roles. Core must reject
same-revision content changes and increment revision for any content change,
including array ordering. Maximum validity 24 hours, 30 seconds future skew.
Same-content refresh may have a later issuedAt/expiry; same issuedAt cannot
alter expiry. Response has no per-request personalization; cached signed
snapshots are deliberately replayable only until expiry and only forward
through the durable monotonic checkpoint.

## Inactive pipeline and operator gates

The consumer checks signatures every read. It compares against the highest
accepted signed export even after expiry; atomic compare-and-set must be
implemented by a reviewed durable store, not a read-then-write race or
in-memory cache. Missing/untrusted store, CAS loss, stale export, invalid
signature, rollback or revision equivocation fails closed. Do not discard the
checkpoint when it expires. Key rotation must retain verification of the last
accepted signed checkpoint or use a separately reviewed transition. The
draft uses an injected storage contract and tests CAS behavior in memory;
production storage enrollment and transport composition remain review gates.

Only a fresh export can expose catalogue prices to the trusted Anisha
catalogue consumer. No prices are added to static knowledge or model
messages. Core's signed per-turn pack cards still own eligibility and
rendering. Categories/cities are read from the fresh verified catalogue,
not baked into the owner corpus.

The pipeline combines the existing exact owner-candidate digest with the
fresh export revision/content digest and only matching-agent policies. The
combined release revision and candidate digest bind exact source head and
agent. It requires independently authenticated owner acceptance of the base
and combined candidate plus evaluation evidence from the existing governance
boundary. The supplied proofs are binding checks, not signatures minted by
this PR. The existing inactive-only streaming candidate builder may stage
the scoped documents; no auto-activation, shared cross-agent corpus or
serving integration is permitted. Current Riya release and its original
digest stay unchanged. Live activation, actual durable checkpoint adapter,
exact operational acceptance/evaluation and per-agent serving seal selection
require separate CTO review. No changes to other agent functionality.

## Superseding coordinated extension

See [the Core export v1 work order](core-knowledge-export-v1-work-order.md) for required section revisions, areas, the durable checkpoint and default-OFF catalogue poller. The original v1 description above is historical; do not serve the legacy shape or reset a previous rollback fence. Mutable catalogue facts expire independently of policy and are not embedded; vendor/prospect projections omit legacy delivery days. Separate owner and evaluation evidence still gates inactive policy candidates.
