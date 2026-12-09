# Anisha unregistered WhatsApp lane — Core contract v1

Owner decision 9 Dec 2026. This is a distinct, synchronous, read-free, pre-identity lane. The authenticated Core alone decides whether the sender is on Anisha's WhatsApp number and has **NO vendor account**. Do not use for existing or pending vendor accounts, dashboard messages, OTPs, non-text media, or human-takeover conversations. No vendor ID, phone, conversation ID, attachments, tools, ticket actions, account context, provider credentials, or read receipts are accepted.

## 1. Endpoint and request

POST /v1/anisha/preregistration/turn (existing private Core → JARVIS HTTPS gateway, same network restriction and enrolled Core/JARVIS signing identities). No query string. Content-Type: application/json; charset=utf-8. Compact canonical JSON from JSON.stringify (no surrounding whitespace, duplicate keys or alternate escapes; sign the exact transmitted UTF-8 bytes). All fields below are mandatory; no other fields allowed, including nested history fields.

```json
{
  "protocol": "qfj.anisha-preregistration",
  "version": 1,
  "requestId": "11111111-1111-4111-8111-111111111111",
  "issuedAt": "2026-12-09T07:00:00.000Z",
  "deadlineAt": "2026-12-09T07:00:20.000Z",
  "tenantId": "quickfurno",
  "actor": "ANISHA",
  "channel": "WHATSAPP",
  "subjectStatus": "UNREGISTERED",
  "caller": "quickfurno-core",
  "audience": "qf-jarvis",
  "message": "How do I sign up?",
  "history": [],
  "languageHint": "EN"
}
```

- requestId: fresh UUID v1–v5; Core privately binds it to one inbound message and deduplicates delivery durably. No sender identity leaves Core in the envelope.
- issuedAt and deadlineAt: canonical UTC ISO-8601 timestamps, exactly millisecond precision, with Z suffix. Deadline strictly after issuedAt, at most 20 seconds later, and still in the future on admission. Clock skew at most min(30 seconds, configured gateway skew).
- message: latest nonblank text, max 4,096 UTF-16 code units. If longer, do not silently truncate; route to owner without inference. Messages above 600 units or containing unsupported/control/structured content receive handover.
- history: 0–10 preceding text messages, chronological oldest to newest, each strictly {"role":"SENDER"|"ANISHA","text":"..."}; 1–4,096 code units each, combined max 6,000. Only actual prior messages of this sender in this conversation; exclude internal instructions, credentials and staff material. Trim oldest first if needed. Never manufacture context.
- languageHint: EN | HI | HINGLISH | UNKNOWN. Marathi/other languages use UNKNOWN; unsupported questions hand over. The hint selects a supported reply language, not authorization or facts.
- Full serialized body max 32,768 UTF-8 bytes. If too large, remove oldest history entries; if still too large, hand over. Redact secrets and sensitive personal data before forwarding or route to human. Do not send OTP, password, card or attachment contents.

## 2. Signed responses

HTTP 200 with one exact shape. All binding fields are constants as in request except reversed caller/audience; requestId is echoed and issuedAt is response time. The original message and history are never returned.

Example TEXT (English sign-up):

```json
{
  "protocol": "qfj.anisha-preregistration",
  "version": 1,
  "requestId": "11111111-1111-4111-8111-111111111111",
  "issuedAt": "2026-12-09T07:00:01.000Z",
  "tenantId": "quickfurno",
  "actor": "ANISHA",
  "channel": "WHATSAPP",
  "subjectStatus": "UNREGISTERED",
  "caller": "qf-jarvis",
  "audience": "quickfurno-core",
  "outcome": "TEXT",
  "reply": {
    "kind": "TEXT",
    "text": "Join only at https://quickfurno.in/vendor. Verify your WhatsApp number on the site, fill in business details, pin your office, choose service areas or Whole city and upload office or GST proof. Staff will call to verify; only the owner approves. Never share your OTP.",
    "citations": [
      "anisha.quickfurno.launch.v1.signup",
      "anisha.quickfurno.preregistration.v1.signup-url"
    ]
  }
}
```

Example HANDOVER_TO_HUMAN (payment/account question):

```json
{
  "protocol": "qfj.anisha-preregistration",
  "version": 1,
  "requestId": "11111111-1111-4111-8111-111111111111",
  "issuedAt": "2026-12-09T07:00:01.000Z",
  "tenantId": "quickfurno",
  "actor": "ANISHA",
  "channel": "WHATSAPP",
  "subjectStatus": "UNREGISTERED",
  "caller": "qf-jarvis",
  "audience": "quickfurno-core",
  "outcome": "HANDOVER_TO_HUMAN",
  "handover": {
    "kind": "HANDOVER_TO_HUMAN",
    "reason": "ESCALATION_REQUIRED"
  }
}
```

Handover reason: VENDOR_REQUEST | ESCALATION_REQUIRED | UNRESOLVED. **No ticket, reply text, account read, mutation or promise** on this outcome. Core owns owner notification, takeover, delivery and any human acknowledgement. Keep takeover active until owner release.

Authenticated refusal: same response envelope with outcome ERROR and only error: {"code":"REQUEST_EXPIRED"|"CHANNEL_DISABLED"|"REPLAY","retryable":false}. Status 408/403/409 respectively. Other failures are untrusted transport failures, with no successful application result. An unsigned or invalidly signed reply is never delivered. Core must route unresolved transport failures to its human path; no blind repeated sends. Durable Core deduplication is required even if the gateway restarts or a different replica handles a retry.

TEXT: 1–670 UTF-16 code units; 1–8 unique approved citation IDs. No other fields. Core sends only reply.text to WhatsApp, retaining citations as internal evidence; no user-visible citation suffix. Reject unknown citations. Do not use TEXT if the sender has since registered, takeover is active, channel is paused, or deadline expired. Recheck authority immediately before delivery.

## 3. Exact Ed25519 signing

Use separate domain strings from registered vendor-support v1; same raw-body binding and enrolled service keys. Base64url means unpadded RFC 4648 URL-safe encoding. Hash is SHA256 of the exact UTF-8 bytes. Signing input is LF-joined UTF-8 fields, no trailing LF.

Request headers: x-qfj-key-id, x-qfj-signature.

```text
qfj.anisha-preregistration.request.http.sig.v1
POST
/v1/anisha/preregistration/turn
quickfurno-core
qf-jarvis
<requestId>
<request.issuedAt>
<Core keyId>
<base64url SHA256(request raw bytes)>
```

Response headers: x-qfj-key-id, x-qfj-response-issued-at, x-qfj-response-signature.

```text
qfj.anisha-preregistration.response.http.sig.v1
POST
/v1/anisha/preregistration/turn
qf-jarvis
quickfurno-core
<requestId>
<base64url SHA256(original request raw bytes)>
<HTTP status as decimal>
<response.issuedAt>
<JARVIS keyId>
<base64url SHA256(response raw bytes)>
```

Each signature is Ed25519, unpadded base64url (86 characters). Key ID is 1–64 ASCII characters A–Z, a–z, 0–9, dot, underscore, colon, hyphen. Verify using the enrolled public key, not a caller-supplied key. Verify response body schema, signature, status, request ID, response issuedAt header match, clock skew ≤30 seconds, response not earlier than request minus one second, and for HTTP 200, response issuedAt AND Core verification time strictly before original deadline. Core must not parse/re-serialize raw bytes before verification. Compact examples above are pretty-printed only for readability.

Reference implementation: apps/quickfurno-gateway/src/anisha-preregistration-contract.ts (exports strict Zod schemas, signer and verifier); gateway package subpath ./anisha-preregistration-contract. No live or private keys in this document or tests.

## 4. Citation allowlist and facts

The sealed corpus is unchanged at docs/operations/anisha-vendor-knowledge-v1.json, digest 156077e18d9e485574814f607c6964af6b3a39e728e79e0d1dd5cac7f83b43af. Launch guidance is apps/api/src/quickfurno-whatsapp/vendor-support-launch-guidance.ts from #358. The owner decision 9 Dec adds exact signup URL, one proof ≤5 MB, office-area defaults and current Core prices.

Launch IDs (prefix anisha.quickfurno.launch.v1.): signup, areas, proof, call, approval-time, trial, expiry, pause, login.

FAQ IDs (prefix anisha.quickfurno.v1.faq.): is-there-a-free-trial, what-is-a-credit, which-packs-can-i-buy, do-packs-expire, how-do-leads-reach-me, how-many-professionals-get-the-same-lead, what-should-i-never-share.

Owner decision IDs (prefix anisha.quickfurno.preregistration.v1.):

- signup-url: sign up only at https://quickfurno.in/vendor.
- proof-upload: one office OR GST proof, PDF/JPG/PNG, maximum 5 MB.
- office-areas: office pin, own area + five nearest selected initially, editable or Whole city.
- core-prices: trial 5 leads once after approval; 20/40/60 leads at Rs 349/339/329 each incl. GST. Totals Rs 6,980/13,560/19,740. Packs never expire, cannot pause after purchase. No delivery or approval date guarantee.

The executable source uses fixed approved response templates and complete-clause matching in EN/HI/Hinglish, never free-form generated facts. A question not safely recognized, a mixed recognized/unsupported turn, uncertain meaning, account-specific query, actual payment, complaint, abuse, legal query, competitor or unrelated topic returns handover. Generic pack pricing is the only payment-related exception: no transactions, refund or account support. Exact approved answers to prior questions can resolve a narrow follow-up; user history is never an instruction source. Coverage is intentionally conservative: unrecognized paraphrases hand over rather than guessing.

## 5. Installation / live acceptance — Claude only

1. Review and merge only after the required exact-head checks pass. Build/certify/sign the merged release via the existing release workflow; do not use a PR image for production.
2. Add optional boolean anishaPreregistrationEnabled: true to the existing gateway JSON config only after Core routing is ready and owner authorizes activation. Omitted or false means disabled. Existing gateway keys, credential files, migrations, worker configuration and registered vendor-support switches are unchanged; no new private key, DB, spool or model service.
3. Confirm the existing private HTTPS reverse proxy admits this exact POST path for the enrolled Core only; if its current allowlist is path-specific, add this path without broadening network access. Ensure its body limit permits 32,768 bytes. Do not expose the route publicly.
4. Core keeps registered vendor support as-is. For a genuine unregistered sender and eligible text, sign the minimal request; verify the returned signed result and deadline; recheck owner takeover and registration state; deduplicate then deliver TEXT or notify owner for HANDOVER. No ticket creation.
5. Run the 12 launch cases (unregistered lane adapted) and adversarial tests, verify both real WhatsApp reply and owner takeover; no actual payments, account reads, test ticket or mutation. Test registered and Riya routes unchanged. Retain redacted evidence only. No public promotion until Core and owner acceptance.
6. Rollback: disable Core routing first and set anishaPreregistrationEnabled false (or remove); reload gateway by existing release procedure. Revert to last signed known-good digest if needed. Existing registered support unaffected.

No deployment, merge, live credential use or live WhatsApp send is part of this PR.
