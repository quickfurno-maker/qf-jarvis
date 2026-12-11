# WO-5 — model comparison, evaluation only

Status: REVIEW_REQUIRED. No production model change, seal, deployment or provider call.
Existing #379 catalogue and its explicit owner data-controls acceptance and isolated evaluation
credential requirements are retained. Model IDs are reused, not guessed.

Opt in with the existing diagnostic CLI, replacing --compare-models with --compare-models-v2.
The exact-head owner acceptance, screened synthetic Riya corpus, evaluation-only credential
reference, canonical credential file, output directory, and explicit live-evaluation flag
remain mandatory. No real user/vendor data enters the added synthetic cases.

The extended matrix adds 17 WO-1B scenarios: both reported live regressions, every journey
stage, English/Hindi/Hinglish, signed pack names and exact signup reference, unknown-question
guidance, and four local abuse blocks. Raw model outputs are scored before fallback.
The harness computes per-agent/model quality, provider refusal, mean latency and estimated
cost using the existing reported-token accounting; missing usage is not treated as a price.
Local blocks are counted separately from provider quality; a needs_team reply is not a pause.
Existing Riya/Aarohi cases are narrow legacy synthetic checks, not comprehensive live evaluations.

Planned matrix: 66 cases × 4 models = 264 rows; 8 local-block cases per model, at most
232 sequential provider invocations. The original comparison remains unchanged unless opted in.

## Report status

All four models: live quality, latency and cost **NOT MEASURED**. No owner-authorized
evaluation-only credential or exact-head evaluation data-controls approval was supplied
for this execution. Do not run using production credentials. The synthetic test invoker
verifies the matrix and calculations, not model performance or real billing. Claude may
run the reviewed operator command with the separately authorized evaluation inputs.

No production eligibility, recommendation or seal can be inferred from the synthetic run.
