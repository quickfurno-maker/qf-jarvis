# Anisha vendor support v1 — installation handoff (candidate)

**Signing prerequisite (10 Dec):** the vendor-support worker now requires a dedicated request signer and the gateway's public signing identity. Follow [the dedicated-signer handoff](anisha-dedicated-request-signer-20261210.md); do not reuse the ordinary QuickFurno signer. Existing Riya and gateway keys are preserved.

**For the 11 December 2026 launch, follow the current Anisha Day 1 companion installation note. Its owner work order supersedes earlier ticket-first WhatsApp and commercial guidance. Do not enable prior behaviour or an old image instead of the combined reviewed release.**

Do not enable either channel before full CI, image signing, and Core/JARVIS end-to-end acceptance. The binding owner policy dated 8 December 2026 is enforced in ticket summaries: no refunds, only reviewed replacement enquiry for approved bad leads, no pausing after pack purchase, no expiry or guaranteed delivery dates, and no request for login codes, passwords or card details. Core renders the fixed ticket receipt without adding financial or delivery promises. The current implementation is guarded ticket-first support, with a deterministic signed recent-leads lookup. Release B additionally supplies the exact accepted vendor Help Centre corpus and independent publication/activation binding; see the companion Anisha knowledge lane installation instructions. Keep TICKET_ONLY until the real stored FAQ evaluation, independent review and activation are complete. Do not use the Riya active knowledge pointer for vendor content.

## Prerequisites and preservation

- Preserve the current Riya image/config/seal/corpus pair and original knowledge approval; do not republish or reactivate it.
- Capture current JARVIS gateway/worker revisions, configuration, image references and DB migration receipts. Keep the Core dashboard switch OFF; keep vendor business WhatsApp and Aarohi OFF. No new templates, marketing or provider credentials.
- Verify the exact release artifact, signature, immutable images, SHA256SUMS and the Phase15 controller checksum list using the existing held-install procedure. This source document is not itself a signed release.
- Migration 0021 is NOT required for Riya-only activation with the worker vendorSupport block absent and gateway vendorSupportEnabled false/absent. Before enabling either vendor-support component (including TICKET_ONLY), apply the additive JARVIS event-backbone migration 0021_vendor_support_turn_binding.sql with the existing migration preflight/admin workflow, only after backup and review, both components held/stopped and admission disabled. Confirm existing 0001?0020 checksums unchanged and new migration receipt present, then restart both corrected components while held to detect the new schema. Vendor support refuses startup without 0021; partial schema is refused. Never run this migration against Core tables.

## Signing and configuration

No deployment keys are in the repository. Preserve existing signing identities; Claude enrols keys and verifies fingerprints out of band. Core request signing key and Core response signing key must be separate. Fixture public keys are for tests only.

- Gateway Core request verification key ID: REPLACE_CORE_REQUEST_KEY_ID.
- Gateway JARVIS response signing key ID: REPLACE_JARVIS_GATEWAY_RESPONSE_KEY_ID.
- Worker JARVIS request signing key ID: REPLACE_JARVIS_WORKER_REQUEST_KEY_ID.
- Worker Core response verification key ID: REPLACE_CORE_RESPONSE_KEY_ID.

Gateway config: keep `vendorSupportEnabled: false` until the approved test; this is supported only with POSTGRES turn spool. Preserve all existing gateway keys and ingress restrictions.
Worker config: omit `vendorSupport` until a held install is verified. For the isolated test, add the following to the exact private worker config; retain RIYA and ANISHA lanes only and the existing active Riya owner-v1 knowledge revision unchanged. Generate and verify the actual new-source model seal as required by the source-bound Riya procedure; do not reuse the previous source's seal.

```json
{
  "vendorSupport": {
    "mode": "TICKET_ONLY",
    "requestKey": {
      "keyId": "REPLACE_JARVIS_WORKER_REQUEST_KEY_ID",
      "privateKeyFile": "/run/secrets/vendor-support-request.key"
    },
    "gatewaySigningIdentity": {
      "keyId": "REPLACE_JARVIS_GATEWAY_RESPONSE_KEY_ID",
      "spkiSha256": "REPLACE_WITH_ACTUAL_LOWERCASE_SHA256"
    },
    "coreResponseKeys": [
      {
        "keyId": "REPLACE_CORE_RESPONSE_KEY_ID",
        "publicKeyFile": "/run/secrets/core-vendor-support-response-public.pem"
      }
    ]
  }
}
```

Mount the Core response **public** key read-only with the existing secret-file mechanism; no private Core key on JARVIS. Preserve the existing ordinary QuickFurno worker signer and gateway admission keys; use the new dedicated signer for vendor-support requests only. Match actual image revision and existing model seal before held start.

## Contract tests before live enable

Use docs/contracts/vendor-support-v1/signed-fixtures.json and README.md from the exact artifact. Run the fixture verification against pinned times, not wall time. Core should verify both sides of the raw signed exchanges and reject unknown fields, mismatched bindings, wrong keys, tampering and unsigned application responses. Test both WHATSAPP and VENDOR_DASHBOARD against isolated test identities; no marketing or real vendor traffic.

Under the held/test-recipient posture, test authenticated pending dashboard vendor, 20-per-10-min rate limit, switch OFF, 20-second terminal target, one shared conversation ID across channels, last 12 messages/6000 chars, no client PII in scoped reads, exact assignment/order links, duplicate nonclosed ticket append, actual ticket receipt and IST Sunday-excluding deadline, takeover silence and staff release, stale revision, transport timeout, lost commit reconciliation, duplicate inbound and conflicting channel. Confirm actual Core delivery on the incoming channel (QUEUED is not delivery evidence). Do not enable broader traffic from fixture tests alone.

## Vendor corpus ? accepted release B companion

The signed release B packet supplies the original exact accepted file, unchanged records projection and source-bound acceptance. Follow the companion knowledge installation guide for separate vendor migration, preflight, publish, verify, evaluate, seal and CAS activation. Until the actual evidence passes, stay TICKET_ONLY. Never change Riya?s active pointer.

## Rollback

First disable Core dashboard admissions and gateway vendor-support admission. Drain or terminally reconcile all support turns on the candidate; never leave support queue rows pending for an older worker that does not understand their metadata. Preserve Core tickets and action receipts. Restore current/previous exact image/config/seal through held controller commands; leave additive migration in place. Verify Riya baseline and vendor business WhatsApp/Aarohi OFF. No automatic activation.
