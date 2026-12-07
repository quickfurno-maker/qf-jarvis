# Proposed Riya reply v4 outcomes ? owner relay to Claude

PROPOSAL ONLY. Update after Claude's PR #699 report: use the reported lower-case error names stale, slot_taken, journey_mismatch, journey_proposal_invalid, and not_sendable (last spelling proposed, not confirmed). The exact JSON envelope and presence of currentRevision still require Claude confirmation. PR #699's successful ack and reported DB probe are accepted as reported, not independently audited. The earlier uppercase examples are superseded. Do not activate before Claude confirms the contract and owner ACCEPT. No new endpoint. Reuse existing signed transport and the current response slot. The explicit v4 conflicts are opt-in with the unactivated owner knowledge revision.

HTTP 202 (or accepted existing 200): protocol qfj.whatsapp.reply, version 4, requestId echo, status queued, clientJourney {profileRevision, requirementRevision}. Replays of the exact request return the same durable result (identical ack bytes in the fixed-clock fixture). Core must not update state or enqueue twice. JARVIS treats both as terminal queued, not as a delivery receipt.

HTTP 409: protocol qfj.whatsapp.reply, version 4, requestId echo, status conflict, code stale plus currentRevision (safe integer, >= requested revision; may be equal when only a nested revision changed). Core guarantees the rejected attempt made no write/send. JARVIS re-reads exact inbound material once at currentRevision; stops the obsolete turn without re-running the model or resending. A new eligible reservation, if needed, is Core-owned and must reconcile existing inbound/spool identity. Until that behavior is separately agreed, Core may use its authorized atomic fallback instead.

HTTP 409 slot already taken: same bound envelope, code slot_taken, omit currentRevision. No reread, retry, model rerun or resend. journey_mismatch and unknown/malformed/unbound conflicts are failed-indeterminate, never automatic retry. HTTP 422 and 403 are terminal failures, with no automatic retry; JARVIS makes no fallback send. Existing v2/v3 behavior remains untouched.

Null proposal is not proof of permission to send. JARVIS records an eligible no-proposal observation and completes without calling the reply writer. Core must independently time out/reconcile the reservation and atomically claim an approved fallback only if still eligible, current, permitted and unsent. No fallback when paused, opted out, killed, human takeover, authority uncertain, or provider outcome ambiguous. No new provider call in JARVIS. The no-proposal fixture is a LOCAL expectation, not an HTTP message.

| Fixture                                     | Bytes | SHA-256                                                          |
| ------------------------------------------- | ----: | ---------------------------------------------------------------- |
| reply-v4-queued.response.json.txt           |   177 | 8646cd75a06241f36b1c91acd4a5a2714c6ba7e78f370932ccd57090873f26d1 |
| reply-v4-replay.response.json.txt           |   177 | 8646cd75a06241f36b1c91acd4a5a2714c6ba7e78f370932ccd57090873f26d1 |
| reply-v4-stale.response.json.txt            |   151 | 4b1347b947c86e6be6256abe07ed235befa98c671969e14792037393a90ad4ec |
| reply-v4-slot-taken.response.json.txt       |   136 | 066cbdfa087cc6e8081b91f0c5ed612571c9fdc9c1d7dac5d77a5c1d5c034b80 |
| reply-v4-journey-mismatch.response.json.txt |   142 | 5d5461be4fe8e5966e36a34bf916b489d0c874633b92a3c324d5eeeac6a1c14e |
| reply-v4-unbound-conflict.response.json.txt |   151 | 4b5e9486d5b17c32e2f4a93e6cb921d89baa8775b668b364944d466e95bdc06d |
| reply-v4-invalid.response.json.txt          |   150 | 7728383dc893a9d89ad035916303ef902a9309f07b903560f0634c1637b40fe3 |
| reply-v4-forbidden.response.json.txt        |   138 | 0e5c2df332145679f11b04c7bb2bd5d8ae466e661b1da7b6aa301133c66cd4b7 |
| reply-v4-no-proposal.expectation.json.txt   |   193 | 993652089e28cd044e33041b8d2096c197b3d7ee37238baa9298d3a1273f1110 |

All bodies are synthetic and preserve exact bytes. The proposed error envelopes are not a claim about Core's current wire shape. Core holds remain in force.
