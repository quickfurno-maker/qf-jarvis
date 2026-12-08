# Core PR #702 ? phase 4 golden fixtures

Synthetic offline contract fixtures only; no production access, network, model calls, lead creation or sends. The actual JARVIS material reader accepted every body, the candidate specialist drafted the phase-4 proposal, and the actual signed v4 writer emitted the exact paired request. In-memory test signatures verified. Core has not yet replayed these fixtures. Preserve UTF-8 bytes, no BOM or trailing newline.

Fixed clock: 2026-12-08T00:00:00.000Z. Material request UUID 11111111-1111-4111-8111-111111111111; reply request UUID 55555555-5555-4555-8555-555555555555 (reset harness per independent scenario). All IDs, category refs and property data synthetic. Conversation, profile, requirement and inbound revisions are in the material. ACKs from the mock transport are not Core execution evidence.

| Scenario  | Required Core behavior                                                                                                                                                                                           |
| --------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| consent   | LEAD_REQUIRED + confirmed summary -> CONSENT, summaryConfirmed true, zero sets/clears/name; summary-only <=670 chars. Core appends consent wording/buttons. No lead from this reply alone.                       |
| post-lead | Core-owned consent has already converted the held lead. COMPLETE, zero assignments; immutable v4 acknowledgement, no vendor contact promise.                                                                     |
| decline   | Core already returned to SUMMARY / LEAD_REQUIRED after decline; acknowledge without pressure and without a mutation or lead creation.                                                                            |
| locality  | User explicitly states locality; one area SET with user_stated provenance, 2?128 chars. Core checks length and provenance and persists it in the current property area; city remains the canonical location ref. |

| File                                    | Bytes | SHA-256                                                          |
| --------------------------------------- | ----: | ---------------------------------------------------------------- |
| consent.material-v2.response.json.txt   |  2458 | 59a3ea6001400fcd2aaa64c4aee8ce56d0b95f232fb0127029044c71244ff05c |
| consent.reply-v4.request.json.txt       |   950 | 0672f89c174ff198aef9a69097d2416634eb4cd7e5e715b3b686bdfaaae3b978 |
| post-lead.material-v2.response.json.txt |  2532 | 7ac80ccfa596d5abe67d08405ca7a93d29f88ac1355e0be1b057cdf982996eed |
| post-lead.reply-v4.request.json.txt     |   890 | 43a1e367fb327fec16917a035aaea4729549766daed6671ebc7868f2c7f47818 |
| decline.material-v2.response.json.txt   |  2484 | 0854fd0204b081109d3c5fa5494617814e20602e1e190dce66c1a2a3ca31e453 |
| decline.reply-v4.request.json.txt       |   836 | 9ebba93d0c52b47190fe06a0d9ddf73bb50660364492365826e2c7cbd16b54c2 |
| locality.material-v2.response.json.txt  |  2459 | 6ee7cf03312237d38ed6e1a568ea594c1912332059ab891fc48f5a848c90bf5b |
| locality.reply-v4.request.json.txt      |   888 | 73b6d1f5ade137da2900835bb922df92b18ac06e67900c5ff114e8d47ff34dd9 |

The original v2/v4 budget/timeline golden fixtures remain unchanged. No new wire endpoint, no model schema or prompt seal changes. The area adapter accepts explicit labeled locality or a direct answer to its precise prior locality question; it does not pretend to extract arbitrary free-form addresses. Core does not check area against a locality list; JARVIS must emit only clearly stated current client text. Core remains the city/service authority. Phase 5 matching is disabled in this candidate lane.
