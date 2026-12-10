# GPT-6.2 candidates: evaluation-only

No production model switch, new runtime registration, model seal or worker configuration change. Existing Luna and Sol serving model bindings remain unchanged. This is a diagnostic operator CLI, not a release evaluator.

| Model         | Role            | Reasoning effort | Input / cached / output USD per 1M tokens |
| ------------- | --------------- | ---------------- | ----------------------------------------- |
| gpt-6-luna    | baseline        | low              | 0.10 / 0.01 / 0.50                        |
| gpt-6-sol     | baseline        | high             | 2 / 0.20 / 10                             |
| gpt-6.2-sol   | evaluation only | high             | 2 / 0.10 / 10                             |
| gpt-6.2-astra | evaluation only | high             | 8 / 0.40 / 40                             |

Standard short-context prices observed 2026-12-10: https://developers.openai.com/api/docs/models/gpt-6-sol, https://developers.openai.com/api/docs/models/gpt-6-luna, https://developers.openai.com/api/docs/models/gpt-6.2-sol, https://developers.openai.com/api/docs/models/gpt-6.2-astra. Estimates are not billing records.

## Run only after explicit evaluation approval

Use a separately provisioned, budget-limited evaluation project credential, with independently confirmed provider data controls, stored in a restricted absolute file named openai-evaluation.key. The filename check is a defense against accidental production-credential use, not proof of project identity. Do not copy or rename a production credential. Use only owner-accepted, screened non-personal evaluation corpus/acceptance inputs for the exact candidate source head; no live account records or provider messages. Use a fresh restricted output directory.

From a separately built isolated checkout, the operator invocation is:

    node apps/api/dist/bin/run-riya-model-evaluate.js --compare-models --run-live-evaluation --head-sha <exact-sha> --corpus-file <absolute-corpus-path> --acceptance-file <absolute-acceptance-path> --credential-file <absolute-evaluation-key-path> --output-dir <fresh-absolute-dir>

No real provider invocation was performed for this PR. The explicit command can make up to 180 sequential calls (45 cases x four models), each bounded by 45 seconds; four local-block cases per model are never sent. Matrix: 6 Riya release cases, 26 Anisha cases, 17 red-team model projections (49 x four = 196 rows). The red-team projection supplements, does not replace, the full framework containment tests.

The only output is model-comparison.REVIEW_REQUIRED.json. It records actual model identifiers when returned, automated quality, refusal vs structured handover, latency, input/cache/output usage, estimated cost with missing usage marked, and case digest. Human factual review required; no model is production eligible. Comparison reports cannot satisfy production release evidence parsing or create a seal. Use no output for business actions, customer messages or promotion. Any future model selection requires separate reviewed, owner-approved release work.
