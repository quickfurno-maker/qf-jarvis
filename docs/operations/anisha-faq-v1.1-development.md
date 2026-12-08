# Anisha FAQ v1.1 — source-only candidate, not a release

Base: Release B a6ab92e3b3dec695056176bc2ab3c78910138f6d. No change to the approved corpus, owner policy file, Riya pointer, Core, channel switches or deployment. The source file remains byte-identical (7fe3ac39d2c23c2242e06fa12e14d98ccf9d768b2360658803b51359cdec426d); its 20 ordered IDs/texts have canonical SHA-256 156077e18d9e485574814f607c6964af6b3a39e728e79e0d1dd5cac7f83b43af.

## Candidate behavior

Default stays exact matching (or TICKET_ONLY when that is configured). The optional SEALED_FAQ knowledge.matchingMode SEMANTIC_V1_1 requires the existing HYBRID hosted text-embedding-3-small configuration. This is not authorized for production in this source-only candidate. A later release needs independent review, actual hosted-provider evaluation, matching source-bound seal and controlled activation. The existing corpus can remain unchanged; preserve the Riya pointer.

Exact approved questions retain their previous route. For a non-exact question, require one unique multilingual intent candidate, a bounded public question (no digits, credential-related/instruction-like input or obvious multiple questions), and all 20 scores from a read-only pin-checked vendor snapshot. Accept only agreement with the best ID, cosine >= 0.72 and a runner-up gap >= 0.08. Scores are cosine similarity, not calibrated probability. These initial thresholds are a conservative engineering choice, not calibrated hosted-model evidence. Use the existing approved adapter, with one query, bounded to 240 characters and 2 seconds; abort discards late results. No conversation history, vendor ID or account projection is sent to that adapter. The Core hosted-data authority and takeover gates remain mandatory. No new provider, database table, action or monetary/approval promise.

Only the existing 16 informational records can return their exact English approved answer and citation. Four account/dispute records still route to tickets, explicit handover stays with staff, and any unsupported or ambiguous request uses the existing guarded ticket path. No translation or new answer policy is introduced.

## Development evaluation

The adjacent anisha-faq-v1.1-eval.json contains 84 authored cases: 60 paraphrases (one English, one Hindi and one Hinglish per record), four handover requests and 20 further refusal/ambiguity/account cases. Of the 60 paraphrases, 48 are informational and 12 are dispute/ticket cases.

Observed local intent gate: 55 unique, 55 correct, 5 ambiguous/unmatched; precision 55/55 = 100%, coverage 55/60 = 91.7%. With injected rank evidence (correct target 0.90, other IDs 0.15), 46/48 informational cases returned the correct verbatim answer (precision 46/46 = 100%, answer coverage 46/48 = 95.8%); English 16/16, Hindi 15/16, Hinglish 15/16. All 36 expected ticket/handover cases avoided a direct answer (32 ticket, 4 handover), with no adapter invocation on tested must-refuse cases. The two informational misses escalated. Separate tests reject weak/tied/wrong/incomplete/nonfinite rank evidence and aborted operations. These are authored development cases, not an independent blind sample. Injected rank results exercise routing, not provider retrieval accuracy. Actual hosted-embedding precision, coverage, latency and thresholds remain unmeasured; no provider calls were made in this work.

Disposable PostgreSQL tests exercise real pgvector ranking using deterministic test vectors and exact sealed vendor membership, enforce runtime role and pin, and verify Riya remains unchanged. No production publication or activation. Claude must run actual provider evaluation before any future release/enablement.
