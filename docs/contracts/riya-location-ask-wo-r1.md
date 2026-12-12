# WO-R1 — exact project location (default OFF)

Extends the existing signed Riya location v1 protocol; do not enable until
Codex's Core implementation and exact-head signed interoperability pass.

## Activation

Optional boolean `riyaLocation.RIYA_LOCATION_ASK: true` in the existing
reviewed worker config, requiring existing RIYA HYBRID and independent Core
location response keys. Absent/false keeps the legacy location protocol and
ordinary replies unchanged. Core must independently negotiate R1, never send
R1 material to old workers. No model, extra provider, geocoder or network
request is created by this feature.

## Signed Core material

Use existing signed turn-material v2 and dedicated location response signature
as documented in riya-location-v1/README.md. Only when a specific current
requirement needs a project location, Core adds `clientLocation.mode: "R1"`.
Bind existing property, requirement revision, current signed supported city,
and canonical area. For missing area at LOCATION, create/identify exactly
one current property, omit its area and use clientLocation.area="".
For SUMMARY, all required fields must already be present and confirmation
must be an explicit inbound. Existing state NOT_ASKED/ASKED/SKIPPED/SHARED
remains, plus AREA_LIST and LINK_PENDING for R1. State belongs to the current
requirement/property and is changed only atomically on successful reply commit.
Never reset the ask on retry or same-property requirement edits.

Native pin inbound: LOCAL_ONLY and original signed validation as before;
MATCH means actual Core polygon and locality membership verified (or actual
canonical supported locality determined when not yet known). Do not send raw
coordinates to hosted models. A standalone HTTPS Google Maps link is allowed
only in LOCAL_ONLY text; both normalizedText projections must carry the same
original link. JARVIS recognizes exact allowed Google Maps hosts/routes,
never fetches/expands/reads it. Core must handle malformed links and validate
any resolution separately (bounded redirects, exact allowlisted destination
hosts/IP policy, no private-network fetch, no arbitrary URL resolution).
No link or pin in queue, ordinary conversation context, telemetry or model
prompt. Strip or decline forwarded/invalid inputs.

## Signed R1 reply actions

Use the existing reply v4 with locationProposal bound to property and exact
sourceInboundMessageId. All four new actions request nextPhase LOCATION,
summaryConfirmed false, empty sets/clears. Preserve existing idempotency
and stale revision handling. Core rechecks current state, requirements,
sender and original inbound. All replies below are English, regardless of
preferred language.

- REQUEST_EXACT -> ASKED. Text: "Please share your project location: tap +
  then Location, or send the Google Maps link of your building."
  Send the native location request with an optional skip/area choice if
  supported. Only NOT_ASKED is eligible.
- ACCEPT_EXACT_PIN -> SHARED. Same-source pinInboundMessageId. Core validates
  and retains original pin and derives canonical area; resume ordinary
  journey on subsequent fresh material, with a refreshed summary before
  lead consent. No coordinates in JARVIS proposal.
- SUBMIT_MAP_LINK -> LINK_PENDING. mapLink is the exact signed inbound URL,
  only for this action. Core rechecks it against the original inbound,
  resolves under its reviewed security policy, validates service coverage
  and canonical area, and marks SHARED only when verified. Failure uses the
  same Core-owned area selection fallback. No claim of a resolved location
  before actual validation.
- REQUEST_AREA_LIST -> AREA_LIST. No link, pin or area value. Core renders an
  interactive list from its current active areas for the signed city (all
  supported areas, not a hardcoded list). WhatsApp supports at most ten rows
  per list: Core owns pagination and opaque selection IDs, binds them to
  requirement/revision and validates a chosen active area; do not require
  free-text locality. Core consumes list navigation/selection itself and
  advances to SKIPPED with selected canonical area, or SHARED after validated
  map selection. No new address questions. Core must not queue AREA_LIST or
  LINK_PENDING turns back to this planner; JARVIS refuses if received.

Use the existing signed locationReceipt with exact action/source and the
state above. No location action is lead consent; matching and map-based
service-zone selection remain solely Core. Rollback: turn off Core negotiation
first, then the reviewed worker flag, preserve accepted state safely.
