# WO-1C Anisha V2 serving — draft integration contract

This change is disabled by default. Do not deploy or enable from this draft. The existing registered vendor-support worker is the first serving adapter; the prospect planner has synthetic coverage, but the preregistration transport/queue integration is not implemented pending Core routing agreement. The current synchronous preregistration endpoint is unchanged. Do not provision a model credential in the gateway, invent a vendor identity for a prospect, or route an unverified subject into the vendor support path.

## Core contract proposal

Extend the signed vendor-support material response with optional anishaV2. Use the same shape for the future signed prospect material:

- schema: qfj.anisha-v2-turn.v1
- binding: tenantId quickfurno, actor ANISHA, channel WHATSAPP, conversationId UUID, inboundMessageId UUID, expectedRevision integer, subject discriminated as VENDOR with vendorId UUID or PROSPECT with opaque prospectRef.
- senderNumberSha256: lowercase hex SHA-256 of verified canonical E.164 including the plus sign; only Core can establish this number. Treat the digest as sensitive pseudonymous data; never log or forward it to inference.
- journey: exact qfj.vendor-journey.v1; revision must match signed turn, observed_at at most 30 seconds old, at most one second future skew. Only verified number accepted. No private vendor credits, claims, tickets, lead history or purchasing for a prospect.

The outer authenticated response and inner binding must match. Core must include the extension on every opted-in canary turn; without it the current serving lane remains unchanged. An invalid extension, stale or mismatched binding for the V2 planner is refused, with no model call. No new transport signature domain is needed for this extension. For preregistration agree on a durable worker turn and signed material/commit for the opaque prospect; retain legacy synchronous replies for other numbers.

Registered support commit accepts one REQUEST_TEAM_GUIDANCE action with deterministic UUID actionId, reason UNRESOLVED, note Team guidance required. It must accompany a TEXT reply and may not be combined with legacy actions. Signed receipt: kind REQUEST_TEAM_GUIDANCE, same actionId, outcome PENDING. Core should atomically enqueue reply and pending VOX team attention, deduplicate with existing turn idempotency and action ID, and recheck manual takeover/authority at commit. Never change conversation owner, aiPaused or humanTakeover as an effect. Core should implement equivalent prospect-bound receipt. No tools are executed by this change; unhandled tool requests return safe guidance pending WO-2C.

## Canary config and V2 seal

An absent anishaV2 field or anishaV2.enabled=false preserves legacy behavior. To enable later, the worker config requires enabled=true, testNumberAllowlistEnabled=true, 1–20 distinct testNumberSha256 entries, absolute sealFile and exact sealSha256 (file bytes). V2 requires the already certified OpenAI Luna/Sol base seal, Postgres worker and support composition, ANISHA enabled, AAROHI excluded and JEV disabled. Do not store real numbers, keys or seals in Git.

Companion seal protocol qfj.anisha-v2-serving-seal.v1 has sourceHeadSha, promptDigest, schemaDigest, knowledgeRevision, corpusDigest, baseSealSha256, providerDataControlsRef, records, and evidence LUNA/SOL. Both tiers use the exact base release identities/capabilities. Evidence must be distinct from the base approval refs, bind the V2 prompt qfj.anisha.conversation.v2 version 2, the exact knowledge revision and policy revision, and the qfj.anisha-v2-serving-evaluation and qfj.anisha-v2-serving-red-team suites, with matching case-set digests. Review contains decision ACCEPT, ownerRef owner.quickfurno, reviewRef, reviewedAt, evidenceSha256 and candidateSha256. Candidate digest is SHA-256 of recursively key-sorted compact JSON of all fields excluding review; evidence digest is the same encoding of evidence. Corpus digest uses the existing anishaV2CorpusDigest (records sorted by ID). The complete file byte SHA-256 is pinned in operator config. The base seal digest is the same canonical artifact encoding. The verifier registers no synthetic or unreviewed evidence. No live evaluation evidence is minted by these synthetic tests. The sealed review is an operator custody boundary, not a new signing key or claim of cryptographic owner signature.

This draft embeds exact reviewed corpus bytes in the separately pinned companion seal rather than using the old 20-record vendor DB/choice seal. WO-4B will implement separately published and sealed knowledge releases and signed export consumption. Live price/eligibility comes from Core and must never be invented by the model. Runtime model port uses the existing sealed gateways; no new provider, model ID, retry or fallback. The test fixture uses generated in-memory test keys and fake model results only.

## Remaining before release

Agree on the prospect queue and signed material/commit contract, complete that integration in the same WO-1C PR, run prospect transport E2E and the exact-head model evaluation/review, supply an independently accepted V2 seal, and verify all CI. Full live deployment and canary activation are outside this assignment.
