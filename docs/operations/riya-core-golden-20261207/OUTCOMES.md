# Riya reply v4 outcomes ? confirmed Core PR #700

Core confirmed this wire contract through the owner on 7 December 2026. Supersedes the provisional lowercase codes from PR #699. The JARVIS behavior is prepared in the review branch, not active in production. Core fallback and the remaining Core phases still need deployment and verification before activation. No new endpoint or change to the accepted v4 request is required.

HTTP 202 queued: protocol qfj.whatsapp.reply, version 4, requestId echo, status queued, clientJourney {profileRevision, requirementRevision}. Exact replay returns the same 202 body with no additional outbox. JARVIS terminalizes the successful result, not a delivery receipt. Existing compatible HTTP 200 handling is preserved; 202 is the confirmed Core response.

HTTP 409 stale: protocol qfj.whatsapp.reply, version 4, requestId echo, status conflict, code STALE_REVISION, currentRevision. The revision is the current Core conversation revision (nonnegative safe integer, at least the attempted revision). A moved-on profile or requirement also returns STALE_REVISION, even when currentRevision equals the attempted revision. JARVIS refreshes the same inbound material once at that revision, discards the obsolete draft, and terminates without re-running the model or resending. If the refresh cannot be validated or has an indeterminate outcome, fail closed. No new reservation is invented.

HTTP 409 slot taken: identical bound envelope with code RESPONSE_SLOT_TAKEN and no currentRevision field. Stop, no refresh, retry or resend. The previous lowercase codes, missing/unsafe/backwards revision, unexpected field, unbound identity, and unknown conflict are terminal indeterminate outcomes. The 422 body uses status journey_proposal_invalid; 403 uses a Core-owned not-sendable reason in status. Both are terminal, with no retry. The illustrative 403 fixture reason is not an enumeration of Core reasons. Existing v2/v3 behavior is preserved.

No proposal: JARVIS sends nothing. Core will own the fallback as SYSTEM through the same durable response slot after rechecking consent, current inbound, conversation state and slot ownership. Never send a fallback when another reply owns the slot. Core builds this before activation. The local no-proposal fixture is not an HTTP message or permission to send. Core-owned fallback must preserve the kill switch, opt-out, human takeover, and uncertainty handling.

| Fixture                                              | Bytes | SHA-256                                                          |
| ---------------------------------------------------- | ----: | ---------------------------------------------------------------- |
| reply-v4-queued.response.json.txt                    |   177 | 8646cd75a06241f36b1c91acd4a5a2714c6ba7e78f370932ccd57090873f26d1 |
| reply-v4-replay.response.json.txt                    |   177 | 8646cd75a06241f36b1c91acd4a5a2714c6ba7e78f370932ccd57090873f26d1 |
| reply-v4-stale.response.json.txt                     |   160 | c7275c565e1152667af309a3d8ac33e60270d44d572063375174fbf4cafab910 |
| reply-v4-slot-taken.response.json.txt                |   145 | 7e3ec55350bb631cba31041efc1bdd8453094f6818ff954f3f0e6aaa1f421122 |
| reply-v4-journey-mismatch.response.json.txt          |   160 | 4e9be77fb742b368dad015bda8051191f46ee45b8308895bf45cc6305055acfc |
| reply-v4-unbound-conflict.response.json.txt          |   160 | f784a9402aede70f2bc224523c98baa051d538c9645f6d2f6e84916db1c5e541 |
| reply-v4-invalid.response.json.txt                   |   132 | b5d3830fbed681574db5f710a9394add9a2a964eadb00d8e99b8dd2b09996a52 |
| reply-v4-forbidden.response.json.txt                 |   120 | c7c25dbe10187b488bc74940997ba439508b732a7d9a0b0d6f3ce29291fcc825 |
| reply-v4-stale-missing-revision.response.json.txt    |   140 | 4cfc3a609e422c47d0f6ccea1698aeb5cbed85521c97f82d52b379d9c001f698 |
| reply-v4-stale-backwards-revision.response.json.txt  |   160 | 8b7383899fc8bc0e8ba8bcb7142026d887682898a52c6e6032f3ce7952598114 |
| reply-v4-stale-unsafe-revision.response.json.txt     |   175 | b1ddeca14d3e7ac8181bd2c53a30d0e6e5cf8d0fa6dfff1338f0bbb1b1bf6ac6 |
| reply-v4-slot-with-revision.response.json.txt        |   165 | e813a6421e8cd7d2ac8cf2113dd7aa3e09d1665e318ca3b429953acc7ce32862 |
| reply-v4-unknown-conflict.response.json.txt          |   142 | 268580d5aeef5d4b44f4bd06d5a7d003c00c5a495af756441f93a29ad3e95b49 |
| reply-v4-legacy-lowercase-conflict.response.json.txt |   151 | 4b1347b947c86e6be6256abe07ed235befa98c671969e14792037393a90ad4ec |
| reply-v4-no-proposal.expectation.json.txt            |   193 | 993652089e28cd044e33041b8d2096c197b3d7ee37238baa9298d3a1273f1110 |

All fixtures are synthetic exact UTF-8 JSON bodies (no BOM or trailing newline). Reuse the original golden request and fixed clock. Negative malformed fixtures deliberately violate the confirmed contract. No live endpoint replay, provider calls, approval, assignments or seal.
