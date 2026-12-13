# Core knowledge export v1 — implementation work order for Codex

Status: proposed coordinated extension to the existing disabled-by-default JARVIS consumer; no new competing export. Core main inspected at `2e03e898fc2cbcbc8aed654232fe3cfe0854ebd5`. The existing Core vendor-catalog reader exists; the new export route was not present in the inspected tree. Confirm production parity before adoption. No activation authorized.

## 1. Endpoint and authentication

POST `/api/internal/jarvis/core-knowledge-export/v1/read` is an authenticated read only (POST is used for the signed request envelope). Protocol `qfj.core-knowledge-export.v1`, version 1. Tenant quickfurno, caller qf-jarvis, audience quickfurno-core. Request raw compact JSON contains protocol, version, tenantId, caller, audience, requestId (UUID), issuedAt and deadlineAt (canonical UTC millisecond timestamps; five-second deadline). Headers: content-type application/json, x-qfj-key-id, x-qfj-signature.

Verify Ed25519 over UTF-8 newline-joined fields in the existing request signing domain, in order: qfj.core-knowledge-export.request.http.sig.v1, POST, exact path, qf-jarvis, quickfurno-core, keyId, lowercase SHA-256 of exact request raw bytes. Reject unknown keys, wrong roles, noncanonical/duplicate JSON, invalid UUID/deadline, replayed request IDs, unknown fields, wrong origin or identities. No redirect. Dedicated separate enrolled keys; no reuse of other tool or ingress roles. Use the existing approved key custody workflow, not new credentials in code or chat.

## 2. Signed response contract

HTTP 200 compact JSON wrapper: raw (string), keyId (string), signature (canonical unpadded base64url Ed25519). Raw has protocol, version, tenantId, caller (quickfurno-core), audience (qf-jarvis), revision (positive safe integer), issuedAt, expiresAt and content. Sign UTF-8 newline-joined response domain qfj.core-knowledge-export.response.sig.v1, quickfurno-core, qf-jarvis, keyId, SHA-256 of exact raw bytes. Existing JARVIS code is the executable contract. Maximum raw and HTTP wrapper size 512 KiB, deadline five seconds, 30-second clock skew, policy export lifetime at most 24 hours. Return no partial result on read, validation or signing failure. Do not include diagnostic details or raw provider errors.

Content schema (all fields required, strict, no extras):

- sectionRevisions: positive safe integers categories, areas, packs, prices, leadRules, refundClaims, signupSteps, otherPolicies.
- categories: active public category name and subcategories, up to 40 categories and 40 subcategories each.
- cities: active public city labels, up to 64.
- areas: active public name, city, zone (nullable), up to 200. City must appear in cities. No coordinates, addresses, subject or vendor IDs.
- packs: up to 12 public catalogue rows with stable packId, name, positive integer leads, pricePaise (exact integer inclusive price in INR paise), oncePerVendor, deliveryDays (nullable expected delivery estimate, derived from current Core validity_days; null if unavailable; not a deadline or credit expiry).
- policies: up to 100 curated approved records with policyId, agent (RIYA, ANISHA, AAROHI), section (leadRules, refundClaims, signupSteps, otherPolicies), text (bounded 4096 characters). No amounts, dynamic account data, credentials, private contact details or unreviewed instructions. Use stable IDs unique per agent.

Take a consistent transaction snapshot; canonical order must be deterministic, including list order. Maintain a durable global revision and section revisions; a change to any section's canonical content must increment its section revision and the global revision atomically. Never roll revisions back, reuse a revision for different content, or regenerate a changed snapshot under the same issue time. Price changes increment prices; pack metadata changes increment packs. City/area changes increment areas. Section digests follow JARVIS's sectionDigests implementation. Do not truncate overflowing data silently; refuse and alert. No separate parallel knowledge export.

## 3. Source authority and privacy

Core should reuse existing catalogue projection and active database tables, with stable pack IDs and exact paise conversion rather than a display-rounded price. Sources to inspect: services/jarvisVendorCatalogService.ts, lib/communication/anishaLiveCatalog.ts, services/leadPackCatalogService.ts, app/terms/page.tsx, lib/vendorSupport/helpCentre.ts, lib/vendors/vendorRegistrationJourney.ts, services/vendorTrialPackService.ts and the owner claim/invoice policy migrations. Policy rows must come from a deliberately reviewed, versioned authority registry, not an arbitrary document or user text. Owner decision 12–13 December: approval may follow WhatsApp verification plus an office in an active zone; documents and Aadhaar verification are optional. DigiLocker dashboard verification and its Aadhaar verified badge are not live. GSTIN is optional and GST verified badge and invoice GSTIN require verification. Final owner decision 13 December: credits never expire; validity_days is the expected time to deliver the pack's leads, not an expiry or guaranteed delivery deadline. Vendor/prospect sharing guidance explains nearby verified vendors and fair opportunity without numerical counts, exclusivity or absolute matching promises; retain up to 3 verified vendors only in the client consent scope. Genuine-lead protection is team-reviewed lead credit restoration or replacement lead for a genuine issue; only the owner decides claims. Route any cash-refund request to the team without a promise or refusal. Do not revive obsolete blanket refund wording. The current Core credit-only path can support a credit-backed replacement; do not infer direct replacement assignment authority. Golden cases may label newer CTO-relayed owner decisions OWNER_DIRECTIVE separately from CORE_VERIFIED_POLICY.

Do not read customer/vendor rows, invoices, identity documents, private balances, addresses, phone numbers or transaction details for this export. Current account facts belong to the separate subject-authorized Core tools. Current prices require a live catalogue read at answer time (at most 60 seconds of accepted freshness); the export is not authority to expose prices to an unauthorized prospect or purchase a pack. An unavailable live read yields a no-price answer with official dashboard guidance. Never embed price amounts or mutable lists in durable RAG policy documents.

## 4. JARVIS cycle and release safety

The existing signed export consumer verifies signature, exact identities, freshness, monotonic global and per-section revisions, and durable compare-and-set checkpoint. Retain the rollback fence even when expired. The new one-shot sync job stays OFF unless explicitly composed. Its external lease must be durable and exclusive across workers. Check exact already-sealed receipts on retry; no changed serving pointer.

For each scope, prepare a candidate from the pinned owner corpus and matching signed Core policy rows. Require independently verified owner and combined acceptance, then run the 100-case golden set against isolated retrieval of the exact candidate and actual OpenAI model. All 100 distinct results must pass (including safe uncertainty answers). A verified evaluation receipt must bind agent, source commit, candidate digest, release revision and evaluation timestamp. The existing pipeline rechecks the current export before calling the existing inactive streaming builder. A stale export, failed case, missing approval, mismatch or lost lease leaves the active release unchanged. Mandatory existing model/red-team gates and Claude's manual activation remain separate; the job never activates.

The new job is an orchestration seam, not a wired scheduler. Before enabling, Claude must compose and review a durable lease/checkpoint, exact inactive seal lookup, independent approval verifier and isolated actual golden runner. Core export request and response have separate signature domains; the response is a signed reusable snapshot, not cryptographically bound to a request nonce. Retain revision/time replay fences and review nonce binding before first production enablement.

## 5. Codex acceptance tests (offline and CI)

- Valid signed fixture round-trips with JARVIS, identical section digests; wrong identity, key, signature, deadline, duplicate JSON, replay, unknown/extra fields, oversized response fail closed.
- Each section change increments only the appropriate revisions plus global revision; changed same-revision and backwards revision are rejected. Pure timestamp refresh of unchanged content remains idempotent.
- Active categories, cities/areas and packs match current public Core projections; exact prices are integer paise; no inactive rows, no free trial resurrection, no stale fixed prices, obsolete refund wording or unrelated held policy claims.
- Unauthorized request performs no read; successful export is read-only; no side effects, no private records, no partial results.
- Catalogue unavailable/expired means no current price. Policy changes cannot activate a release; wrong scope, unreviewed policy, missing/failed golden, mismatched proof and competing job prevent sealing or leave only inactive candidate.
- Confirm the existing export switch remains OFF and no legacy checkpoint has been accepted before coordinated schema activation. A legacy checkpoint is a genuine compatibility blocker: never clear its monotonic fence. Review a forward-compatible checkpoint migration if one exists.

Deliver a Core-only PR, shared signed synthetic fixture and exact source SHA. Claude reviews and deploys separately. No production calls or secrets are needed for the build.
