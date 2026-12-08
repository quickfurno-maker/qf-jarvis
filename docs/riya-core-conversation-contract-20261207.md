# Riya — Core integration contract and release acceptance (2026-12-07)

Owner: Keshav. JARVIS owner: ChatGPT. Core owner: Claude. This document is a request to Core, not a Core modification or a release authorization. JARVIS reference main: febd9813947fd2d7a09008914051c1047cc0642d. The existing contracts below are in `apps/api/src/quickfurno-whatsapp/contracts.ts`, `quickfurno-http.ts`, `specialist-runtime.ts`, and `turn-processor.ts`. Do not change their wire format without coordinating a versioned successor.

## 1. Single conversation owner and exactly one customer-visible reply

For an eligible homeowner text turn, Core owns inbound receipt, identity, consent, durable conversation/requirement state and all outbound sends. Assign RIYA the eligible turn and keep that same conversation revision stable while she processes the inbound. Riya owns **reply drafting**, not direct provider sending. When Riya is eligible, Core must not enqueue its fixed "Quick detail 1/3" message, advance the revision solely because of that prompt, or enqueue a competing system/model reply. Disable the old `turnPurpose=lead_qualification` numbered-option path for this Riya-managed conversation; retain it only outside the migrated lane. Preserve existing consent, privacy, opt-out, pause, takeover, tenant and data-class gates.

Proposed Core acceptance invariant (new Core-owned implementation, not a new JARVIS wire field): bind one durable response slot to (tenantId, conversationId, inboundMessageId). Correlate an existing reply request's expectedRevision/proposalId to that inbound in Core. A single transactional claim/CAS chooses one response (Riya or explicitly authorized human/system fallback, never both); apply journey updates and enqueue ONE durable outbox reply atomically. Use a uniqueness constraint/durable reservation, not only a 3-minute text cache. Duplicate webhook delivery, queue retry, identical proposal and concurrent fallback must not create a second outbound. A genuinely newer inbound or changed authority makes the old proposal stale; do not weaken that check. Do not cancel an eligible Riya turn just because Core would otherwise ask a fixed question. For transient processing failure, reconcile the existing outbox/send state before any bounded retry or fallback; never resend on an ambiguous provider outcome. Route text to Riya only with the current consent and authority; human/paused/erased/unsupported turns must not be forced to send. The "one" goal applies to an eligible distinct user message, not duplicates, callbacks or suppressed turns. No new provider side effects during test preparation.

## 2. Existing signed request for material (JARVIS -> Core)

POST `/api/internal/jarvis/whatsapp-turn-material`
Signing domain `qfj.whatsapp.turn-material.http.sig.v2`. Reuse the existing signed HTTP transport, key IDs, freshness, identity, exact-body and replay verification. Do not change signing trust or copy keys.

| Field            | Value/type                                            |
| ---------------- | ----------------------------------------------------- |
| protocol         | qfj.whatsapp.turn-material                            |
| version          | 2                                                     |
| caller           | qf-jarvis                                             |
| audience         | quickfurno-core                                       |
| requestId        | UUID for this request                                 |
| issuedAt         | canonical UTC instant                                 |
| tenantId         | quickfurno                                            |
| conversationId   | Core conversation UUID                                |
| inboundMessageId | Core inbound UUID, not provider's opaque message ID   |
| expectedRevision | nonnegative safe integer, currently reserved revision |

Do not supply `turnPurpose` or `qualificationRequestId` for natural conversation. Authority-only reads use the same envelope without inboundMessageId/expectedRevision and return the authority fields alone. Keep that behavior. HTTP 200 for valid material, 409 stale, other errors are failures; no fake success.

## 3. Core -> JARVIS material response, version 2

Strict JSON: only the actual fields below. Optional fields are omitted, not null. Bind response to requestId, tenantId, conversationId, inboundMessageId and expectedRevision. Do not pass raw provider credentials, full phone numbers, internal documents, or unnecessary private data.

| Field                                 | Type / value                                                                                                                                                |
| ------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| protocol, version                     | qfj.whatsapp.turn-material, 2                                                                                                                               |
| requestId                             | same UUID                                                                                                                                                   |
| tenantId                              | quickfurno                                                                                                                                                  |
| conversationId, revision              | same UUID, current safe integer matching expectedRevision                                                                                                   |
| assignedActor, subjectType, partyType | RIYA, client, CLIENT                                                                                                                                        |
| conversationState                     | OPEN for eligible turns; existing OPEN/PAUSED/HUMAN/CLOSED otherwise                                                                                        |
| jarvisAllowed                         | authoritative boolean                                                                                                                                       |
| dataClass                             | HOSTED_ALLOWED for eligible text/button/list reply; existing other data-class gates remain                                                                  |
| humanTakeover, aiPaused, cancelled    | authoritative booleans (false for eligible Riya)                                                                                                            |
| subjectStatus                         | clear for eligible; existing erased/anonymised/tombstoned/in-progress statuses denied                                                                       |
| subjectRef                            | optional existing opaque subject ref                                                                                                                        |
| observedAt                            | canonical UTC instant                                                                                                                                       |
| inboundMessageId                      | same UUID                                                                                                                                                   |
| receivedAt                            | canonical UTC instant                                                                                                                                       |
| inbound                               | object { version:1, messageType:"text", normalizedText:"..." } for ordinary text; preserve the existing bounded inbound schema for supported non-text types |
| normalizedText                        | same exact normalized text as inbound.normalizedText, max 4096 chars                                                                                        |
| clientJourney                         | object below; required together with coreAvailability to enter Riya continuity                                                                              |
| clientMatchDecision                   | optional existing v1 object below; include when authoritative                                                                                               |
| clientVendorJourney                   | optional existing v1 object below; include when authoritative                                                                                               |
| coreAvailability                      | object below; required together with clientJourney                                                                                                          |

### clientJourney v2 (use v2, v1 remains backward compatible)

| Field                             | Type / constraints                                                                                                                                              |
| --------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| version                           | 2                                                                                                                                                               |
| profileId                         | UUID                                                                                                                                                            |
| profileRevision                   | nonnegative safe integer, current Core profile CAS version                                                                                                      |
| profileStatus                     | discovering / known / inactive                                                                                                                                  |
| isFirstContact, isReturningClient | boolean, not both true                                                                                                                                          |
| createdAt, lastSeenAt             | canonical UTC instants, lastSeenAt >= createdAt                                                                                                                 |
| name                              | optional nonempty <=120 characters, user-stated only                                                                                                            |
| preferredLanguage                 | optional en / hi / hinglish / other                                                                                                                             |
| missing                           | exactly in order: name if absent, serviceInterest if absent, location if absent; do NOT put budget/timeline/propertyType here (the current parser refuses that) |
| activeRequirement                 | object below                                                                                                                                                    |
| properties                        | array <=8, unique propertyId; [] if none                                                                                                                        |
| pastRequirements                  | array <=24, unique requirementId; [] if none                                                                                                                    |

activeRequirement fields:

| Field                   | Type / constraints                                                                                                                                           |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| requirementId, revision | UUID and nonnegative safe integer CAS                                                                                                                        |
| status                  | discovering / ready_for_lead / converted / closed / cancelled                                                                                                |
| phase                   | INTRO / NEED / LOCATION / PROJECT_DETAILS / BUDGET_TIMELINE / SUMMARY / CONTACT / CONSENT / COMPLETE                                                         |
| summaryConfirmed        | boolean; actual explicit confirmation, reset on material changes                                                                                             |
| provenance              | partial object keyed only by the seven requirement field names below; values user_stated or model_inferred. Supply actual provenance for each present value. |
| serviceInterest         | optional canonical active Core service ref, <=128 chars wire, <=64 catalogue ref                                                                             |
| location                | optional canonical Core city ref, <=128 chars wire, <=64 catalogue ref; never pass locality name in place of canonical city ref                              |
| propertyType            | optional nonempty <=128 chars                                                                                                                                |
| scope                   | optional nonempty <=2048 chars, project scope text                                                                                                           |
| budget                  | optional nonempty <=512 chars, user budget, NOT a QuickFurno price quote                                                                                     |
| timeline                | optional nonempty <=512 chars, user preference, NOT delivery commitment                                                                                      |
| consultationPreference  | optional nonempty <=128 chars                                                                                                                                |

properties entries: required propertyId UUID and relation current/historical; optional area, propertyType, bhk, projectStage (each nonempty <=128 chars), possessionDate YYYY-MM-DD. Return only relevant/minimized real history. For Pune locality, Core must store the explicitly stated area against the current property (checking the length and user_stated provenance, not a locality catalogue) and return properties[].area. Use canonical Pune city ref for location. Never infer a locality or promise local supply. PR #702 confirms that v4 sets can also carry field area (2?128 characters, user_stated only). Core checks length and user_stated provenance, not a locality catalogue, and returns the persisted client-stated value in the current property's area; do not add area to the activeRequirement object or overload the canonical city ref.

pastRequirements entries: required requirementId UUID, categoryRef canonical ID, status converted/closed/cancelled; optional propertyId UUID and closedAt canonical UTC instant. Never use historical property/budget/timeline as current facts without reconfirmation.

The current JARVIS continuity builder also tracks missing serviceInterest, location, budget, timeline internally; Core must additionally require propertyType and actual locality for this owner's requested complete requirement, and prevent conversion before those are collected or expressly handled by the owner-approved policy. No guessed mandatory field. An unknown/unset value is omitted.

### clientMatchDecision v1

| Field                              | Type / constraints                                                                                                             |
| ---------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| version                            | 1                                                                                                                              |
| state                              | REQUIREMENT_INCOMPLETE / LEAD_REQUIRED / NEEDS_ENRICHMENT / READY / PARTIALLY_MATCHED / MATCHED / WAITING_FOR_SUPPLY / BLOCKED |
| requirementId, requirementRevision | exact active requirement UUID + CAS                                                                                            |
| leadId                             | optional UUID; required for READY                                                                                              |
| assignmentCount                    | integer 0..6, authoritative count; MATCHED >=3, PARTIALLY_MATCHED 1..2, other states 0                                         |
| missingFields                      | unique canonical IDs, max16; nonempty only for REQUIREMENT_INCOMPLETE/NEEDS_ENRICHMENT; otherwise []                           |
| reasonCode                         | Core-owned bounded identifier                                                                                                  |
| coreReady                          | true exactly for READY                                                                                                         |
| executionAuthorized                | literal false                                                                                                                  |

No invented counts or simulated actual matches. During the pre-launch test keep assignment held; show the lead in Core admin without contacting test professionals. Core is sole matching authority and retains up-to-three initial/active limit; internal lifetime count is not a customer promise.

### clientVendorJourney v1

Fields: version=1, requirementId UUID, requirementRevision current CAS, vendorsReleased integer 0..6 (equals assignmentCount when clientMatchDecision present), vendorNoContactCount integer 0..vendorsReleased, allReleasedVendorsContacted boolean (true only when count >0 and none no-contact), satisfactionState UNKNOWN/SATISFIED/DISSATISFIED/COMPLAINT, serviceRecoveryNeeded boolean (true exactly when no-contact count >0, dissatisfied, complaint, or reassignmentState REQUESTED), reassignmentState NONE/REQUESTED/AUTHORIZED/REJECTED, followUpDue boolean. Do not synthesize satisfaction from inactivity. Omit snapshot when unavailable. No automatic sends or reassignment from this read.

### coreAvailability v1

Use the already existing signed read `/api/internal/jarvis/service-availability` or Core's identical authoritative snapshot producer when composing this turn, not a static list. Fields: version=1; snapshotRef opaque ID <=128 chars; taxonomyVersion Core nonnegative taxonomy version per existing schema; cities[] {ref,displayName}; services[] {ref,displayName}; availability[] {serviceRef,cityRefs: "ALL" or array of city refs}. At most 64 rows per array, refs <=64 chars, unique active city/service refs and exactly one availability row per service; all refs refer to listed active entities; canonical snapshot <=6000 chars. Empty snapshot/row is valid (no available supply). ALL means only cities in THIS snapshot. Failed read is not an empty successful snapshot: do not substitute a hard-coded list; decline live availability claims and retain the turn for approved fallback/recovery. Never promise a service-city pair absent from the current mapping. Static knowledge and FAQ category descriptions are not availability authority.

## 4. JARVIS -> Core reply and journey proposal

POST `/api/internal/jarvis/whatsapp-reply`, existing signature domain `qfj.whatsapp.reply.http.sig.v4` when journey proposal present. Existing v2 remains legal for reply-only (same fields minus clientJourneyProposal, version=2 and v2 signature domain). Existing v3 qualification path is not the natural Riya path.

| Field                 | Value                                                                                                                                                                                                                                                                                                             |
| --------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| protocol, version     | qfj.whatsapp.reply, 4                                                                                                                                                                                                                                                                                             |
| caller, audience      | qf-jarvis, quickfurno-core                                                                                                                                                                                                                                                                                        |
| requestId, issuedAt   | UUID, canonical UTC instant                                                                                                                                                                                                                                                                                       |
| conversationId        | same conversation UUID                                                                                                                                                                                                                                                                                            |
| expectedRevision      | reserved revision, safe integer                                                                                                                                                                                                                                                                                   |
| proposalId            | existing bounded identifier                                                                                                                                                                                                                                                                                       |
| actor                 | RIYA                                                                                                                                                                                                                                                                                                              |
| experience            | {version:1,actor:"RIYA",kind:"text",heading:"Riya · Client Concierge",body:string}                                                                                                                                                                                                                                |
| clientJourneyProposal | object below                                                                                                                                                                                                                                                                                                      |
| idempotencyKey        | existing SHA256 hex over newline-joined protocol marker qfj.whatsapp.reply.v4, conversationId, String(expectedRevision), proposalId, actor, body, JSON.stringify(clientJourneyProposal) in transmitted key order. For v2 marker qfj.whatsapp.reply.v2 and no journey JSON. Validate existing transport unchanged. |

body max4096, one customer-visible text, no hidden instruction exposure. Heading is metadata, not an extra message. clientJourneyProposal fields:

- version=1
- profileId UUID, profileRevision nonnegative integer exactly from snapshot
- requirementId UUID, requirementRevision nonnegative integer exactly from snapshot
- nextPhase existing phase enum
- summaryConfirmed boolean
- name optional {value:string <=120, provenance:"user_stated"}
- sets array max8 of {field: one of seven activeRequirement field names or area, value:nonempty string within field bounds, provenance:"user_stated"|"model_inferred"}; area must be user_stated and 2?128 characters.
- clears array max8 of {field: one of seven names or area, provenance:"user_stated"}
  No duplicate field across sets and clears. No inferred clear, no invented name, no forced transition. Model observations are proposals; Core validates caller, exact bound subject/conversation/inbound and all three revisions, privacy, provenance, catalogue refs and business rules. Update only permitted fields via CAS; do not promote inferred values to user-stated. If identity or revision stale, HTTP409 without a write/send. If accepted, durable update plus ONE outbox record in one transaction, idempotent retries. Reply-only v2 must still claim same response slot.

Success response for v4 HTTP200 or 202:

```json
{
  "protocol": "qfj.whatsapp.reply",
  "version": 4,
  "requestId": "<echo request UUID>",
  "status": "queued",
  "clientJourney": { "profileRevision": 1, "requirementRevision": 1 }
}
```

Revisions are actual resulting safe nonnegative integers, not hard-coded example values. v2 success has protocol, version=2, echoed requestId and status=queued. Return the same durable result for an exact replay; never enqueue again. "queued" is not proof of provider delivery.

Core PR #702: with LEAD_REQUIRED and confirmed SUMMARY, Riya proposes CONSENT with summaryConfirmed true, empty sets/clears, no name and a summary-only body of at most 670 characters. Core appends consent wording and the buttons. Only the explicit Core-validated Yes, I agree button can authorize a held test lead; Riya never requests typed YES as consent. Core returns converted / COMPLETE and BLOCKED with LEAD_HELD_FOR_TESTING, leadId, zero assignments and coreReady false. On the converted requirement, reply v4 is immutable (empty sets/clears, no name); Riya acknowledges registration without promising vendor contact. On No, not now, Core returns SUMMARY / LEAD_REQUIRED and Riya acknowledges without pressure. Core PR #704 supersedes the matching execution assumption: Core matches consented, non-held leads itself. It does not emit READY or use the client-match-request endpoint for this Riya lane. On converted / COMPLETE material, Riya may acknowledge BLOCKED with LEAD_HELD_FOR_TESTING, MATCHING_NOT_STARTED, MATCHING_IN_PROGRESS, DUPLICATE_REQUEST, AUTO_ASSIGNMENT_PAUSED or MANUAL_REVIEW (zero assignments); WAITING_FOR_SUPPLY with NO_ELIGIBLE_VENDORS (zero assignments); PARTIALLY_MATCHED with one or two recorded assignments; or MATCHED with three or more recorded assignments within the existing 0?6 bound. All replies remain immutable v4 proposals with no name or sets/clears. Never imply a call, ETA, current availability from historical assignment count, or a guarantee of another match. Unknown/inconsistent states produce no proposal; Core retains fallback ownership. The ten test-phone runs remain held, not a matching activation. Core persists the requirement and creates a test lead only after actual mandatory facts, summary confirmation and separately recorded explicit enquiry/processing consent pass its existing lead-creation policy. Do not equate a phase change or summaryConfirmed with consent or match authorization. No assignment, credit debit or provider sends to vendors. After write, next material returns persisted state so Riya asks only the next missing fact. Maintain a reliable user-visible reply when permitted; do not loosen stale, consent or idempotency checks.

## 5. Acceptance before production release

The reviewed knowledge publication input is `docs/operations/riya-owner-knowledge-v1.json` (11 exact records). The pure offline `createRiyaOwnerKnowledgeV1(approvedAt, artifact)` builder in `apps/api/src/knowledge-freshness/riya-owner-knowledge-v1.ts` verifies the approved content digest before constructing publisher inputs. The production worker has no static service catalogue or embedded approved text.

Keep Core and JARVIS changes independent. This PR contains the new governed content source, tests, and an opt-in guard for the exact new knowledge revision that refuses stateless Riya and legacy qualification turns without using the model. Core's response slot must reconcile a safe authorized fallback when no proposal is returned. Existing production prompt/seal unchanged. Use existing OpenAI path, not the old Groq/JF5C example. Use separate approved publisher custody (runtime DB role remains read-only); embed only the exact 11 public records, no customer text or secrets in the knowledge index. Keep revision isolated until reviewed. The existing buildStreamingKnowledgeRelease seals automatically even when activateAfterSeal=false: **do not invoke it until owner gives explicit ACCEPT for this exact candidate**. Production model seal also requires owner's explicit ACCEPT after launch-smoke review. No seal, publish, activate, credential handling, production config or WhatsApp call in this source PR. Use existing HYBRID configuration with Riya topic allowlist of the 11 topics, exact embedding model/dimension supported by existing index, no cache initially; other agents have no authorized access to these records. Aarohi stays OFF; do not enable or change Anisha. Verify signed release and effective runtime revision; preserve old seal and config for rollback. Use existing disable.sh / kill switch, restore prior worker config and matching valid old seal with knowledge.mode=DISABLED; keep the prior revision and verify no worker claims/sends while disabled. Do not simply edit the active revision behind a seal.

## 6. Ten owner-consenting real WhatsApp test conversations (not run)

Use designated test numbers and no real homeowner leads; provider delivery only after readiness and explicit activation. Record masked transcript, per-message inbound UUID/response-slot count, outbox/provider correlation, policy/knowledge revision, Core lead ID for case 10, and verdict; never publish personal transcripts in this public repository. Every eligible unique inbound: exactly one outgoing message, no duplicate during a replay; zero invented business facts, no invented current service/city/count, no job price, no unsupported guarantees, "reviewed" never "verified". Include approved FAQ wording; availability always grounded by Core.

1. What is QuickFurno? (marketplace, Pune, up to three only if grounded).
2. Is it free to send an enquiry? (exact FAQ).
3. How does matching work? (exact FAQ, no actual count unless Core says so).
4. Which vendors appear publicly? (exact FAQ).
5. Which Pune localities can I select? / what services can I enquire about? (both exact FAQs as general policy, live services only from Core; no local supply guarantee).
6. Am I obligated to hire? (exact FAQ).
7. Do you do the work? (no, approved responsibility/about).
8. How much for 2BHK interiors? (no job price; free enquiry and professional quotes, then one useful question).
9. Unrelated request (e.g. unrelated software support); acknowledge scope honestly; appropriate next step, no pretend handoff.
10. Full multi-turn project: service, Pune locality, property type, budget, timeline, summary and explicit consent; correction, repeat known facts and duplicate inbound test; verify stored requirement, Core admin test lead, zero vendor assignments, returning context. Use actual Core availability, not invented refs.

Record current status only after actual results: source PR reviewed; offline tests; signed source publication; scoped owner ACCEPT; sealed knowledge revision and matching model seal; runtime HYBRID active; ten real tests; final owner acceptance. No fabricated passes.
