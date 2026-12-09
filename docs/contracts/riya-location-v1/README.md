# Riya optional location v1 — Core integration contract

Status: source implementation and synthetic tests; Core implementation, real Pune boundary evidence and live acceptance are required before activation. No new database migration in JARVIS. Existing Riya HYBRID flow stays unchanged with capability absent. Vendor support and Aarohi stay off.

## Material boundary

Use the existing signed POST /api/internal/jarvis/whatsapp-turn-material (qfj.whatsapp.turn-material v2). Keep all existing identity, journey, authority and availability fields and expected revision checks. The gateway turn v1 admission continues to carry opaque IDs only; never place coordinates/address in its text, queue payload, context summary or log.

When the current requirement has a typed Pune locality and exactly one current property, Core may include clientLocation (strict object):

- version: 1; requirementId: UUID; requirementRevision: current active requirement revision; propertyId: current property UUID; area: the exact current property's area; state: NOT_ASKED, ASKED, SKIPPED or SHARED.
- acceptedPinInboundMessageId: UUID, required only in SHARED, absent otherwise. Do not include coordinates of a prior pin in subsequent material.
- validation: present only for inbound.messageType = location. Strict object {sourceInboundMessageId: current inbound UUID, boundaryRevision: stable boundary dataset revision, outcome: MATCH | OUTSIDE_SERVICE_AREA | AREA_MISMATCH | UNVERIFIED}.
- On the location turn set dataClass=LOCAL_ONLY, assignedActor=RIYA, subjectType=client, inbound.version=1, inbound.messageType=location, inbound.location={latitude,longitude,name?,address?}. Finite numbers in [-90,90] and [-180,180], optional nonblank name <=120 chars and address <=512. Omit normalizedText at both levels. No media attachment. Use the existing forwarding indicators.
- Core validates the original inbound pin against its actual Pune service polygon and canonical area membership, not a guessed bounding rectangle. MATCH means both Pune coverage and typed locality agree. Outside wins over area mismatch; unresolved boundary/locality is UNVERIFIED. JARVIS verifies the signed bound result and coordinate range; it does not have the geographic dataset and does not geocode or send raw pins to hosted models.
- Core must omit the capability on unsupported journeys and until the signed response path has been enabled for the matching JARVIS release. Existing text material without this extension remains accepted.

## Proposal boundary and transitions

Existing signed POST /api/internal/jarvis/whatsapp-reply (qfj.whatsapp.reply v4). Add optional clientJourneyProposal.locationProposal (strict object):

{version:1, action:REQUEST|ACCEPT_PIN|SKIP|USE_PIN, propertyId:UUID, sourceInboundMessageId:UUID, pinInboundMessageId?:UUID}

The outer journey proposal binds requirementId, requirementRevision, profileId and profileRevision. Existing conversation, request, idempotency and revision checks remain in force. All location actions have empty sets/clears and no name update. No raw pin coordinates or name/address in the proposal.

| Current state and event                                                    | Action     | Next phase | summaryConfirmed | Core effect (on successful commit only)                                       |
| -------------------------------------------------------------------------- | ---------- | ---------- | ---------------- | ----------------------------------------------------------------------------- |
| NOT_ASKED, SUMMARY confirmed, all required fields present, LEAD_REQUIRED   | REQUEST    | SUMMARY    | false            | ASKED; render native WhatsApp location request button using the proposed text |
| ASKED, explicit decline or ordinary confirmation without pin               | SKIP       | CONSENT    | true             | SKIPPED; render normal consent using typed locality                           |
| ASKED, original non-forwarded pin, MATCH                                   | ACCEPT_PIN | CONSENT    | true             | SHARED; retain only pin inbound reference until consent                       |
| ASKED, invalid geographic verification, outside, mismatch or forwarded pin | SKIP       | SUMMARY    | false            | SKIPPED; preserve typed locality, prompt confirm/correct                      |
| SHARED, summary confirmed again                                            | USE_PIN    | CONSENT    | true             | SHARED; bind previously accepted pin reference                                |

ACCEPT_PIN requires pinInboundMessageId equal to current sourceInboundMessageId. USE_PIN requires the earlier accepted reference. REQUEST and SKIP omit pinInboundMessageId. Core rechecks ownership, original message identity, requirement/property/area, applicable boundary revision, state and current consent authority. Duplicate deliveries cannot request again or create another lead. For an ASKED turn with other ordinary text, retain the existing governed reply/edits and mark SKIPPED atomically with that successful reply (do not change state on material read). For no user response, send nothing automatically. A separate skip button if supported uses ID riya.location.skip.v1, never a consent-button ID. Do not reset NOT_ASKED for the same requirement; edits invalidate old pin and confirmation as applicable. An unsolicited pin outside an eligible ASKED turn is refused locally.

Location sharing is not lead consent. Consent summary contains "(location shared)" for ACCEPT_PIN/USE_PIN. At the existing consent RPC, Core resolves and validates the accepted original inbound pin again and commits latitude, longitude and location_source='whatsapp_location' only on actual consent. No vendor-facing coordinates or address before consent. For skipped/unverified pins, use typed area only; never manufacture coordinates. A stale proposal or failed receipt cannot authorize lead creation. Core owns matching and disclosure.

## Response authentication

Keep the current request signature and scale signature protocols. In addition, every successful material response containing clientLocation or location inbound, and every reply response to a location action (including 409), uses a separate Core Ed25519 response key. Send lowercase headers x-qfj-key-id, x-qfj-response-issued-at (canonical UTC ISO instant), x-qfj-response-signature (base64url Ed25519 signature). Sign the UTF-8 bytes of these newline-separated fields, no trailing newline:

```
qfj.riya-location.response.http.sig.v1
POST
<request path>
quickfurno-core
qf-jarvis
<requestId>
<base64url SHA256 of exact UTF-8 request body>
<decimal HTTP status>
<response issuedAt>
<response keyId>
<base64url SHA256 of exact UTF-8 response body>
```

Response time within +/-30 seconds of current clock and not earlier than request issuedAt minus one second. Request and response keys must be distinct. Bind to exact raw bytes, not reserialized JSON. On success, existing reply v4 queued receipt also has locationReceipt={version:1,action,sourceInboundMessageId,state}; state ASKED for REQUEST, SKIPPED for SKIP, SHARED otherwise. Preserve existing signed 409 STALE_REVISION / RESPONSE_SLOT_TAKEN behavior. Never retry a stale proposal against a new revision.

## Held installation and acceptance

Claude alone installs a certified signed release, checks image identity/attestations, obtains actual source-bound acceptance/data-controls review, and performs live tests. Keep the extension absent from current worker config until Core passes its tests and the real Core response public key is enrolled. Optional config fragment (illustrative key ID/path only):

```json
{
  "riyaLocation": {
    "version": 1,
    "coreResponseKeys": [
      {
        "keyId": "core-location-response-v1",
        "publicKeyFile": "/run/secrets/core-riya-location-response-public.pem"
      }
    ]
  }
}
```

Mount actual public key read-only; no private Core key in JARVIS, no fixture keys in production. Only RIYA HYBRID accepts the extension. Existing approval/hold/revision gates still apply. AOS v2 must also be coordinated before release activation (see its separate contract). No migration 0021 or vendor enablement required. On rollback disable the Core capability first; preserve the last healthy worker. No unattended activation.

## Fixtures

signed-fixtures.json contains synthetic request/response wire bytes, public fixture keys and expected outcomes. Verify signatures at the declared fixture clock (scale deadline header is generated by the existing transport at generation time; test the scale layer independently or use a matching synthetic clock). Never deploy fixture keys or mistake coordinates for a certified polygon. Re-run the committed cases through the actual reader, specialist and reply writer in quickfurno-whatsapp-http.test.ts. Generator: after workspace build, node scripts/riya/generate-location-fixtures.mjs creates fresh synthetic keys; do not regenerate during normal tests. Live acceptance must cover share, skip, ignore, outside, mismatch, Hindi/Hinglish, no raw coordinates in logs/model inputs, one request per requirement and correct consent transaction. Existing 670-character consent summary bound is unchanged; test long real summaries.
