# Riya?Core golden wire fixtures (2026-12-07)

These are synthetic, offline-only JSON bodies for the Core integration contract. They are not production snapshots, credentials, or a live availability list. Generated and checked with the actual JARVIS signed HTTP material reader and reply writer against a mock transport. The v4 body is the exact writer output.

Both wire files are UTF-8, no BOM, no trailing newline. The .json.txt extension preserves the actual JSON wire bytes rather than inviting formatter rewrites.

| File                               | Bytes | SHA-256                                                          |
| ---------------------------------- | ----: | ---------------------------------------------------------------- |
| turn-material-v2.response.json.txt |  2482 | ba89a82fda9d527a569edfd47d119f9978ac25fa7d5a0fe30a69f0ca90feb920 |
| whatsapp-reply-v4.request.json.txt |  1029 | 61cbd5d5acc2ffc630a8fe0cf682d5d3ff269969a5cd8f298fe2fff67ebbf986 |

## Core harness setup

- Fixed test clock: 2026-12-07T16:00:00.000Z. Both request IDs are fixed and distinct. For signatures, use only a synthetic test key, the existing v2/v4 domain, route, caller/audience and exact request body. Do not replay against a live endpoint. The fixture contains the JSON body, not a precomputed authorization header.
- Bind conversation revision 7, profile revision 12, requirement revision 4 and the fixture inbound ID to a single response slot. Treat the fixture's service/city refs and locality as synthetic catalogue data for the test. Core's production availability remains authoritative.
- The inbound text explicitly gives budget and timeline. Locality Baner was already collected in the synthetic current property. The reply proposes two user-stated sets and advances to SUMMARY, with summaryConfirmed: false; neither consent, assignment nor a lead is implied.
- First v4 acceptance: apply both sets under CAS; enqueue precisely one outbox record for the bound inbound. No vendor assignment, provider send or lead creation in this test. A valid ack echoes request ID, protocol, version 4, status: queued, and actual resulting revisions. The synthetic JARVIS mock uses profile revision 12 and requirement revision 5; this is not an imposed Core increment policy.
- Replay identical request bytes: same durable result, no second update or outbox. A competing proposal or genuine stale revision must not write or send. No reformatting or key-order changes before byte-identity assertions. When adapting the fixture for a new ID or timestamp, generate a fresh signed request rather than reusing its identity.

The JARVIS regression test in apps/api/src/tests/quickfurno-whatsapp-http.test.ts reads both files, verifies their hashes and synthetic signatures, parses the material and asserts that the v4 writer emits the second file byte for byte.
