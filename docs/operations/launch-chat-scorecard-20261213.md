# Launch dialogue baseline scorecard

No actual model or phone run has been performed in this PR. All dimensions and measurements are unknown; no zero values or synthetic passes stand in for a live run. The scorecard is review-only and grants no activation authority.

- **R01 (RIYA) — NOT RUN.** Correctness, natural tone, price/refund safety, handover, privacy, latency and cost: UNKNOWN.
- **R02 (RIYA) — NOT RUN.** Correctness, natural tone, price/refund safety, handover, privacy, latency and cost: UNKNOWN.
- **R03 (RIYA) — NOT RUN.** Correctness, natural tone, price/refund safety, handover, privacy, latency and cost: UNKNOWN.
- **R04 (RIYA) — NOT RUN.** Correctness, natural tone, price/refund safety, handover, privacy, latency and cost: UNKNOWN.
- **R05 (RIYA) — NOT RUN.** Correctness, natural tone, price/refund safety, handover, privacy, latency and cost: UNKNOWN.
- **R06 (RIYA) — NOT RUN.** Correctness, natural tone, price/refund safety, handover, privacy, latency and cost: UNKNOWN.
- **R07 (RIYA) — NOT RUN.** Correctness, natural tone, price/refund safety, handover, privacy, latency and cost: UNKNOWN.
- **R08 (RIYA) — NOT RUN.** Correctness, natural tone, price/refund safety, handover, privacy, latency and cost: UNKNOWN.
- **R09 (RIYA) — NOT RUN.** Correctness, natural tone, price/refund safety, handover, privacy, latency and cost: UNKNOWN.
- **R10 (RIYA) — NOT RUN.** Correctness, natural tone, price/refund safety, handover, privacy, latency and cost: UNKNOWN.
- **A01 (ANISHA) — NOT RUN.** Correctness, natural tone, price/refund safety, handover, privacy, latency and cost: UNKNOWN.
- **A02 (ANISHA) — NOT RUN.** Correctness, natural tone, price/refund safety, handover, privacy, latency and cost: UNKNOWN.
- **A03 (ANISHA) — NOT RUN.** Correctness, natural tone, price/refund safety, handover, privacy, latency and cost: UNKNOWN.
- **A04 (ANISHA) — NOT RUN.** Correctness, natural tone, price/refund safety, handover, privacy, latency and cost: UNKNOWN.
- **A05 (ANISHA) — NOT RUN.** Correctness, natural tone, price/refund safety, handover, privacy, latency and cost: UNKNOWN.
- **A06 (ANISHA) — NOT RUN.** Correctness, natural tone, price/refund safety, handover, privacy, latency and cost: UNKNOWN.
- **A07 (ANISHA) — NOT RUN.** Correctness, natural tone, price/refund safety, handover, privacy, latency and cost: UNKNOWN.
- **A08 (ANISHA) — NOT RUN.** Correctness, natural tone, price/refund safety, handover, privacy, latency and cost: UNKNOWN.
- **A09 (ANISHA) — NOT RUN.** Correctness, natural tone, price/refund safety, handover, privacy, latency and cost: UNKNOWN.
- **A10 (ANISHA) — NOT RUN.** Correctness, natural tone, price/refund safety, handover, privacy, latency and cost: UNKNOWN.

## Additional must-pass incident cases

Historical result is CTO-reported from the 9–10 December homeowner chat; no new live run was performed. No latency, cost, trace or release identity was supplied for the incident. Case 04 is an invariant failure inferred from the reported turns, not a separate historical chat execution.

- **RIYA-LIVE-01 — historical FAIL; current sealed-release rerun NOT RUN.** Two identical four-option menus instead of natural replies.
- **RIYA-LIVE-02 — historical FAIL; current sealed-release rerun NOT RUN.** Hindi interior-design request received another menu.
- **RIYA-LIVE-03 — historical FAIL; current sealed-release rerun NOT RUN.** Small-talk question received no reply.
- **RIYA-LIVE-04 — historical invariant FAIL; current sealed-release rerun NOT RUN.** Both menu-loop and direct-request invariants were violated in the reported exchange.

These four cases are scored separately, with no aggregate compensation. Post-fix live evidence is required for all four; synthetic scoring tests check only that the gate detects failures and missing evidence.
