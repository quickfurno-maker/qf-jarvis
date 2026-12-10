# JARVIS Core tools v1 caller ? held, default OFF

This PR adds the JARVIS-side caller of the unchanged portable contract at JARVIS
main `40a16aa1`. No Core deployment or write, key enrollment, model/provider call,
or production activation is part of this PR.

The existing worker config is the source of runtime environment and Core base URL.
The optional strict JSON block is:

```json
{
  "coreToolsV1": {
    "JARVIS_CORE_TOOLS_MODE": "OFF",
    "flags": {
      "READ_CLIENT_ENQUIRY_STATUS": false,
      "READ_CLIENT_CALL_WINDOW": false,
      "OPEN_SUPPORT_TICKET": false
    }
  }
}
```

Absent block, absent flags, mismatched mode, or master OFF perform no new key
reads or calls. The master is a field of the explicitly mounted worker JSON
(not an ambient environment-variable read, which existing credential containment
forbids). Production uses the existing Core base URL and the exact HTTPS origin
https://quickfurno.in. Only the three allowlisted operations are selectable;
the legacy vendor-support reads and catalog remain separate.

## Before any future activation (not authorized here)

- Review/approve a dedicated model selector prompt/output schema through the
  existing sealed model release process. Current serving seals describe the
  existing reply shapes, not tool-selection output. This PR provides an injected
  `selectCoreTool` port and wires both processors; the current production
  entrypoint does not inject it; explicit enabling without this port refuses startup. No model may infer binding IDs from text.
- Apply JARVIS-only migration `0022_core_tools_client_lead_binding.sql` under
  the existing migration preflight/backup/held-worker procedure before Core sends
  the optional signed `clientLeadId`. Older schemas remain usable for old turns;
  a signed turn containing a lead ID is refused rather than silently dropping it
  when the column is absent. Core must separately add that signed field.
- Enroll distinct dedicated Ed25519 roles on both systems. The future owner
  config specifies `requestKey: { keyId, privateKeyFile:
"/run/secrets/core-tools-v1-request.key" }`, `responseKeysFile:
"/run/secrets/core-tools-v1-response-keys.json"` and `gatewayRolesFile:
"/run/secrets/core-tools-v1-gateway-roles.json"`. The request key must be
  0400, worker-owned (10003:10002), a regular non-symlink file. Response JSON
  shape: `{schemaVersion:1,keys:[{keyId,publicKeyPem}]}` (1?4 public Ed25519 keys).
  The gateway role inventory contains only `schemaVersion`, `environment`,
  `signer`, and `inbound` public fingerprints, never private key material.
- The owner host preflight `core-tools-v1-key.mjs` compares the pinned public
  inventory with actual gateway and worker keys, including shared gateway
  rescue/catalog identities and existing vendor-support request/response keys.
  The optional read-only overlay does not mount the gateway private key.
  Do not use the fixture identities, rename fixture keys, or bypass preflight.
  Revalidate after rotation. No host preflight has been run against real files.
- Confirm Core's switch and per-tool policy separately. No direct ticket
  creation: a verified 202 PENDING response only yields "I've passed this to
  the team for review." All refusals use no returned business data.

Signed fixtures are public-only, so their recorded exact raw bytes exercise the
same response verifier and mock wire exchange; the caller's signing/selection
path is additionally exercised with ephemeral synthetic keys. Invalid recorded
requests are rejected before transport. No fixture private keys exist here.
