# WO-1A: Anisha journey and conversational output foundation

Proposed to Core, not a serving change. No feature activation, model change, release seal,
server, secret, key or transport change. The shared schema is in core-tools-v1; the
unwired reply gate and tests are in apps/api. Core must authenticate the signed turn
and independently resolve subject, revision, freshness and eligibility before a
card is used. The model must never receive raw identifiers, prices, client data or secrets.

Core to confirm actual registration item/hold codes and exact stage semantics.
The conservative defaults require approved status, completed profile and verified WhatsApp
for purchases; the card uses null for unknown/unavailable values. Low-credit is 0–3
inclusive and active is above 3. Core chooses next action. Verified prospects may see
pack cards; the model cannot construct links or prices. Existing catalog/receipt schema
is untouched. Prospect identity is not yet part of the signed tool binding.

WO-1B must wire both lanes behind a real default-OFF flag and the existing seal/routing
path, add sealed evidence validation (including non-numeric claims), language checks,
untrusted user-input redaction, no-pause handling for ALL v2 failure paths including
the legacy HANDOVER renderer, and stage-specific evaluations. The current conservative
validator is NOT sufficient alone to prove semantic or privacy safety; no serving
registration is added. Numeric sentences are exact deterministic balance/step text;
the initial gate intentionally falls back for prices, arbitrary URLs and other numeric
claims. Team notes need a controlled data-minimized Core mapping. Claims remain blocked
until the signed eligible assignment reference projection and Core authorization exist.

WO-2A extends the existing registry, not its signing format. Proposed new tools:
READ_VENDOR_JOURNEY (READ, empty), REQUEST_PACK_CARDS (PROPOSE, empty),
REQUEST_TEAM_CALLBACK (PROPOSE, closed reason), OPEN_LEAD_CLAIM (PROPOSE, authorized
assignmentRef and NOT_REACHABLE/NOT_NEEDED). All proposals are pending, never executed
by JARVIS. OPEN_SUPPORT_TICKET and both Riya reads already exist. Core needs a
verified prospect subject scoped to the journey and pricing tools; never fake vendor IDs.
