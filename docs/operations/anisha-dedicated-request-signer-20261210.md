# Dedicated vendor-support request signer — 10 Dec 2026

This source-only change separates the worker's qfj.vendor-support request signing role from the gateway's response signer and the ordinary quickfurno worker signer. It does not rotate any live key, change the vendor-support wire contract, change Riya's signer, activate Anisha, or deploy anything.

## Owner-only key preparation (after separate owner authorization)

Run on the actual Linux JARVIS server, from the verified signed release's root-owned controller closure, with the worker held and Core vendor-support admission disabled. The following is an installation instruction, not a command executed by this PR:

```sh
sudo node /srv/qf-jarvis/release-control/deploy/quickfurno-worker/vendor-support-key.mjs generate jarvis-vendor-support-request-2026-12
```

The command requires root, the canonical non-symlink root-controlled secrets directory, and a fresh key ID. It creates only /srv/qf-jarvis/secrets/vendor-support-request.key, Ed25519 PKCS8, exclusive creation (never overwrite or follow a symlink), UID:GID 10003:10002, mode 0400. Success stdout is exactly one JSON object with keyId, publicKeyPem and spkiSha256 (SHA-256 of DER SPKI). Only this public enrollment record goes to Core. No private PEM or credential paths are printed. An existing file causes refusal; do not delete or replace it automatically. If it exists, reconcile key custody with the owner instead of regenerating. No private key transfer between hosts.

Read the existing gateway response identity (no private output):

```sh
sudo node /srv/qf-jarvis/release-control/deploy/quickfurno-worker/vendor-support-key.mjs gateway-identity
```

This outputs only keyId and spkiSha256 derived from the actual gateway signing key. No gateway private key is mounted into the worker. The worker's config requires that independent public identity so key separation is checked even if gateway and legacy worker signers differ.

## Worker configuration

When vendorSupport is absent, behavior and ordinary quickfurno key remain unchanged. When present, preserve its existing mode, launchGuidance and optional sealed-knowledge pin, and supply both new fields:

```json
{
  "vendorSupport": {
    "mode": "TICKET_ONLY",
    "launchGuidance": "OWNER_20261209",
    "requestKey": {
      "keyId": "jarvis-vendor-support-request-2026-12",
      "privateKeyFile": "/run/secrets/vendor-support-request.key"
    },
    "gatewaySigningIdentity": {
      "keyId": "REPLACE_WITH_ACTUAL_GATEWAY_SIGNER_ID",
      "spkiSha256": "REPLACE_WITH_ACTUAL_LOWERCASE_SHA256"
    },
    "coreResponseKeys": [
      {
        "keyId": "REPLACE_WITH_ACTUAL_CORE_RESPONSE_ID",
        "publicKeyFile": "/run/secrets/core-vendor-support-response-public.pem"
      }
    ]
  }
}
```

Keep quickfurno.keyId/privateKeyFile unchanged; retain RIYA and ANISHA, Aarohi OFF. The optional vendor-support Compose overlay adds only the separate request private-key file (read-only, create_host_path false) and existing Core response public file. The worker requires bounded Ed25519 material, validates the new signer against the ordinary signer, gateway public identity and every configured Core response key by BOTH ID and canonical SPKI SHA-256 (so PEM formatting and alias IDs cannot hide reuse). All errors are generic; no key bytes logged. No fallback to the legacy signer.

Before held installation, the host preflight verifies actual gateway config against gatewaySigningIdentity, verifies expected paths and key file UID/GID/mode, and rejects role collisions including the enrolled Core request verification keys. The Phase15 overlay and direct held deployment reuse this proof when vendorSupport is present. The preflight is read-only:

```sh
sudo node /srv/qf-jarvis/release-control/deploy/quickfurno-worker/vendor-support-key.mjs check-binding
```

Expected ON with valid enabled configuration; OFF for absent vendorSupport. Refusal is nonzero. The host preflight and worker loader together protect against stale public identity metadata at installation. The gateway and worker configs remain operator-managed; if any signer rotates, repeat the held binding proof and renew the public identity metadata. Core must enforce the four distinct keys/IDs at actual protocol admission and enroll the new request public key before live acceptance.

## Acceptance and rollback

Run exact-head CI, signed wire fixture verification and unsuppressed Trivy. After owner-approved merge, Claude verifies the new signed release and held controller package; enroll the new public request key in Core, preserve the other three distinct roles, verify live vendor-support request signature with the new key and actual gateway response with its old key. Verify Riya authority/material/reply and all other Core calls still use the original quickfurno key. Check refusal of reused or unknown keys, no provider actions while held, and actual test-recipient behavior before activation. No new schema migration or wire contract change.

Rollback is operator-managed: disable vendor-support Core/gateway admission, hold and reconcile turns, restore matching signed image/config/seal and public identity evidence. A Riya-only rollback omits vendorSupport and requires no dedicated key mount. Never delete or rotate existing signing credentials as part of this change. Owner must separately authorize live generation, enrollment, configuration and deployment.
