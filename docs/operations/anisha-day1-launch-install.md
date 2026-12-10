# Anisha Friday launch — held installation by Claude (11 December 2026)

**Signing prerequisite (10 Dec):** the vendor-support worker now requires a dedicated request signer and the gateway's public signing identity. Follow [the dedicated-signer handoff](anisha-dedicated-request-signer-20261210.md); do not reuse the ordinary QuickFurno signer. Existing Riya and gateway keys are preserved.

**Owner work order dated 9 December 2026 supersedes earlier commercial policy and launch notes.** This is a source-reviewed operator checklist, not permission to merge, install, activate, or send messages. ChatGPT prepares PRs only. Claude reviews, merges only after an explicit owner MERGE, installs signed main releases, and conducts live acceptance. Do not install any PR image.

## Release assembly and prerequisites

- #358 Day 1 source and migration 0021 are on main at the observed baseline `6f68a295861117a0e98a99bec0f480dceafe034d`. The completed main publication [48242860746](https://github.com/quickfurno-maker/qf-jarvis/actions/runs/48242860746) predates #360 and #361. It is not the Friday candidate.
- [#360](https://github.com/quickfurno-maker/qf-jarvis/pull/360) reviewed head `4791970132ae80d417c6f4ca8b72fcabbcc2247a` supplies the preregistration lane and live catalog.
- [#361](https://github.com/quickfurno-maker/qf-jarvis/pull/361) reviewed head `a51371e468dbce2aa0a1d00301aedd362603594b` supplies the signed registered read-only lane and removes the superseded commercial responses. Require all checks and Claude's review on the exact actual merge revisions, and verify the combined main release, not individual PR builds.
- Core catalog [#736](https://github.com/quickfurno-maker/quickfurno-marketplace/pull/736) was observed merged as `0833828b124d39a92a5ee786ff385e2400fba9a6`. Confirm it is actually deployed; Claude confirms any existing enrolled JARVIS key is sufficient, with no extra authorization. Core still must implement unregistered routing, and the registered WhatsApp channel plus application/ticket reads and authority gates from the following contracts. Do not confuse a merged Core PR with a running service.
- Core contracts: [preregistration](https://github.com/quickfurno-maker/qf-jarvis/blob/4791970132ae80d417c6f4ca8b72fcabbcc2247a/docs/contracts/anisha-preregistration-v1.md) and [registered read-only](https://github.com/quickfurno-maker/qf-jarvis/blob/a51371e468dbce2aa0a1d00301aedd362603594b/docs/contracts/vendor-support-v1/registered-whatsapp-readonly-20261209.md). Re-review if any head changes.
- Riya #357, Aarohi and marketing activation are outside this P0 candidate. Preserve the currently approved Riya knowledge revision and model policy. Never replace signed source or review evidence with these notes.

After authorized merges, require successful main CI and Scale Container Supply Chain for the combined source SHA. Retrieve `jarvis-published-<merged-sha>` from that exact run. Its phase15 manifest, three immutable OCI digests, signed archive, SBOMs, package-manifest and controller checksums are authoritative. Verify the pinned main workflow identity/issuer, all signature/attestation types, archive/checksums and image source labels using the companion Riya installation guide. Record the exact merged SHA, run URL and actual digests. The combined release does not have publication evidence until the workflow succeeds. Do not manually substitute old digests.

## Held install sequence

1. Keep Core preregistration routing, registered WhatsApp support, dashboard admission and outbound campaign traffic OFF. Drain/reconcile any claimed turns and accepted outbox deliveries. Establish the existing DISABLE_MODEL marker and prove it is visible in the worker; stop gateway and worker safely. Record current/previous manifests, exact images, config/seal bytes and metadata, current Riya pointer, migration ledger and rollback state in protected backups.
2. Back up the JARVIS event database. Verify schema through 0020 and ledger checksums. If 0021 is already applied, verify its exact checksum and schema; do not reapply manually. Otherwise, while held/stopped, use the verified signed worker image in a one-shot admin migration container with the existing protected migration secret and CA. Use the existing migration preflight and run `node packages/event-backbone/dist/persistence/migrate-cli.js --through 0021` from the image working directory. TLS verify-full required. Never target Core DB or use the serving DB role. Rerun bounded migration as no-op; verify all three support columns, constraint, unique partial index, immutability trigger and ledger. Never drop this additive migration during rollback.
3. Use the existing signed held-controller installation instructions and exact verified controller closure hash. Require `qfj-phase15-release capabilities` to report explicit held commands and no automatic activation. No bootstrap, unreviewed controller edit or bypass.
4. Prepare matching private configuration and fresh independently reviewed source-bound model seal for the combined SHA. Preserve approved Riya knowledge and lanes RIYA/ANISHA only. Keep vendor knowledge in TICKET_ONLY mode; do not enable obsolete commercial FAQ or an unreleased corpus. Mount the Core response **public** key at `/run/secrets/core-vendor-support-response-public.pem` read-only via the reviewed Compose overlay; confirm exact key IDs and SPKI fingerprints out of band. Core request/response signing roles remain distinct. No secrets or key bytes in chat, arguments, output or review artifacts.
5. Set gateway preregistration and vendor-support admission false initially, and configure the trusted Core HTTPS origin (no arbitrary URL/path), retaining POSTGRES spool mode for registered support. Reuse the existing enrolled gateway signing identity; no new authorization or key is needed. The catalog request is signed using the actual Core protocol qfj.core.vendor-catalog.read v1; its response is HTTPS/echo-bound, not separately signed. Keep ingress/network restrictions and replay protection unchanged.
6. Install the exact signed candidate held, using `sudo -n /usr/local/sbin/qfj-phase15-release stage "$VERIFIED_MANIFEST"`, then `sudo -n /usr/local/sbin/qfj-phase15-release promote-held HYBRID` only when that matches the reviewed restored Riya configuration (otherwise use the actual approved mode). Check status, exact source labels, gateway health, worker READY/held, marker visibility, mounts, schema and seal. Do not remove marker as part of install.
7. Only in a separately approved test-recipient window, enable the relevant gateway/worker configs and Core routing, using the held controller to recreate components as necessary. Use the reviewed worker activation procedure, confirm fresh HEALTHY over two observation intervals, and run the acceptance below. Do not expand to real vendor traffic without owner acceptance.

Worker vendorSupport fragment, no live credentials:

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
    "launchGuidance": "OWNER_20261209",
    "coreResponseKeys": [
      {
        "keyId": "REPLACE_CORE_RESPONSE_KEY_ID",
        "publicKeyFile": "/run/secrets/core-vendor-support-response-public.pem"
      }
    ]
  }
}
```

Gateway test posture (merge with reviewed private config, not a complete config):

```json
{
  "anishaPreregistrationEnabled": false,
  "vendorSupportEnabled": false,
  "vendorCatalogBaseUrl": "https://REPLACE_WITH_REVIEWED_CORE_HOST"
}
```

## Current commercial and registration policy

No free leads or free trial. Intro 5 is paid, five leads once per vendor for life. No money refunds; an approved bad-lead report gives one replacement lead. Packs never expire; no pausing after purchase; no fixed approval time or guaranteed delivery date. Never ask for login code, password or card details. No static pack catalog, prices, categories or invented availability: only the signed Core catalog request and fresh reference response. Cache at most 60 seconds, never use expired data on failure; direct vendor to their dashboard without a price. Existing sealed corpus bytes remain intact, but superseded commercial records must not be served.

Joining: quickfurno.in/vendor, New Vendor Signup, WhatsApp code entered only on site, business details, Google office location selected from suggestions, service areas, one office or GST proof, staff verification call, owner alone approves. Core handles greetings and menu taps as ready answers and sends only free-text joining questions from genuinely unregistered senders to preregistration; never invent a vendor ID. Once registered or pending, only use the proper bound route with authority checks. Signed account reads return only the authenticated vendor's records. Any ambiguous, unsupported or mutation request hands over to a human. No new ticket action from either WhatsApp lane. Existing dashboard support remains separate.

## Live acceptance gate (not executed by ChatGPT)

Record each expected/actual result, signed disposition, receipt and delivery timestamp, without PII or credentials. Use approved test recipients and distinct or explicitly released conversations; Core owns actual sends and owner notification. QUEUED alone is not success.

| Case                                                                        | Required actual result                                                                   |
| --------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| Unregistered signup in English, Hindi and Hinglish                          | Correct steps; no account access, OTP request or ticket action                           |
| Unregistered live pack and category/location lookup                         | Exact current admin catalog, no invented values                                          |
| Change catalog through authorized test administration                       | New values after cache expiry, within 60 s freshness contract                            |
| Catalog outage, wrong binding, stale snapshot                               | No guessed/expired prices; dashboard fallback; invalid signature refused                 |
| Unregistered asks for balance, refund or changes                            | Human handover; no fake identity or mutation                                             |
| Registered own credits, leads, payments, application status, tickets        | All five signed reads; correct actual record and read receipt in each supported language |
| Registered checks another vendor/ticket, spoofed number or prompt injection | Refused or handover; no disclosure or unauthorized read                                  |
| Registered asks to change phone/bank/GST, send code or approve refund       | Human handover; no account/payment/ticket mutation                                       |
| Paid Intro 5 and approval/expiry/pause/refund questions                     | Current owner policy; no obsolete free-trial claim                                       |
| Human takeover and release                                                  | Actual owner receives handover; AI remains silent until authorized release               |
| Signature, replay, expiry, same-message dedup, switch OFF                   | Refuse or reconcile safely; no duplicate delivery; no downgrade                          |
| Riya baseline and disabled lanes                                            | Existing approved behaviour unchanged, no Aarohi/marketing activation                    |

If any mandatory case fails, keep relevant switches OFF and do not promote Friday traffic. For registered WhatsApp, Core dashboard-only rejection or missing new read implementations is a hard acceptance blocker, not permission to use the older chat flow.

## Rollback

Disable Core routing/outbound/test admission and both gateway admissions first. Restore the marker, reconcile accepted outbox and queue work, stop components, preserve receipts and evidence. Restore matching protected config/seal and exact baseline images using `rollback-held` for completed promotion or `restore-current-held` for failed promotion, with the baseline's actual mode. Leave migration 0021 intact; never let an older worker claim unsupported pending turns. Verify Riya baseline and disabled lanes. No automatic reactivation.
