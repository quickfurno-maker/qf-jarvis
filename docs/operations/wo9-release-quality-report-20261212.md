# WO-9 — offline JARVIS release verification and weekly quality report

Default OFF / operator-invoked only. No timer, scheduler, server access,
database connection, live model call, provider credentials, migration,
installation, deployment or release activation. No production setting changes.

## One command — dry-run release check

From a clean checkout of the exact reviewed source head, with dependencies
already installed:

```text
node scripts/jarvis-release-check.mjs --packet <absolute-reviewed-packet.json> --sha256 <expected-file-sha256>
```

The packet is compact UTF-8 JSON without duplicate keys or trailing whitespace.
The operator independently confirms the packet's origin and expected digest,
including CI evidence and model/knowledge acceptance. No credential values,
environment snapshots or production config may be included. Do not use a
synthetic packet as operational evidence. The packet schema is
qfj.release-check.v1 in apps/api/src/observability/release-check.ts:

- sourceHeadSha: exact 40-character checked-out commit.
- expectedKnowledgeRevision: exact approved base knowledge revision or null
  where the existing base binder requires that posture.
- policyRevision: exact reviewed policy identifier.
- baseSeal: actual independently accepted existing base model seal.
- anishaV2: enabled false, or enabled true with the separately verified V2
  seal and exact optional toolLoop flag set.
- aarohiInbound: enabled false. Enabled true must pass the separate seal
  verifier but still returns HOLD while the actual A4 serving composition
  remains uncertified. The old generic Aarohi lane is not an allowed fallback.
- ciEvidence: repository quickfurno-maker/qf-jarvis, same sourceHeadSha, runId,
  qualityGate PASS, integration PASS, reviewedAt canonical UTC milliseconds.
  These are reviewed operator evidence bindings; this command does not query
  GitHub, assert cryptographic CI provenance or mint approval evidence.

The command runs fixed local steps: typecheck, workspace build, unit tests,
release-check regression tests, built-artifact containment, targeted existing
offline evaluation suites, then exact base and enabled companion seal
verification. It refuses a dirty or changed checkout before and after checks.
Only the fixed process-environment allowlist is forwarded to subprocesses;
no user-provided commands or arguments come from the packet. Tests run offline;
integration/database certification remains the independently reviewed
exact-head CI requirement, not a network operation here.

Output is content-free per-step PASS/HOLD, then JARVIS_RELEASE_CHECK=PASS
(exit 0) or HOLD (exit 1). A PASS is evidence of the offline checks, not
deployment permission. Failure output intentionally omits packet content;
rerun the named fixed check locally to investigate. Claude owns review,
merge with owner approval, installation and live testing.

## Weekly quality report

After building the same reviewed checkout:

```text
node scripts/jarvis-weekly-quality-report.mjs --input <absolute-aggregate-export.json>
```

Use only already-authorized aggregate data. The input must be compact UTF-8
JSON with protocol qfj.weekly-quality-input.v1 and weekStartIst (YYYY-MM-DD,
Monday). Window is Monday 00:00 IST inclusive to the next Monday 00:00 IST
exclusive. The exporter must supply:

- usageRows: existing WO-3 dailyModelUsageRowSchema aggregates, keyed by
  dayIst, agent, tier, model and pricingRevision. The CLI pins model IDs from
  the existing reviewed production profile. No message content, account IDs,
  raw requests, provider payloads or inferred usage. Integer nano-USD
  estimatedNanoUsd stays separate from actual invoices.
- dailyCoverage: one explicit row per agent/day when known. Fields dayIst,
  agent, observedTurns (unique authenticated turns), usageCoveredTurns,
  fallbackKnownTurns, fallbackTurns, needsTeamKnownTurns, needsTeamTurns.
  Zero requires an explicit zero row. Missing rows remain missing; group
  membership counts cannot establish unique turns across model or price
  groups. A turn that used both tiers counts once in observedTurns.
- evaluations: agent, sourceHeadSha, suiteId, caseSetDigest, evidenceRef,
  completedAt (UTC milliseconds in the same window), synthetic, passed,
  failed. No case text, user data or model output. Keep each run separate;
  do not combine incompatible case sets into a global pass score.

The report shows per-agent turn totals, observed-day coverage, missing usage,
recorded LUNA/SOL invocation share, cache-token share when fully measured,
known estimated cost and partial/missing/upper-estimate status, fallback and
needs-team counts/rates with explicit denominators and evidence summaries.
It rejects duplicate group/eval rows, out-of-week data, inconsistent coverage,
unapproved models, invalid counters and extra fields. Missing values are
null, not zero. Recorded invocations and known costs may be partial; neither
is represented as a full weekly total if coverage is incomplete.

Output is JSON to stdout only, or JARVIS_WEEKLY_QUALITY_REPORT=HOLD. No raw
messages, user identifiers, credentials, server connections or output
mutation. No actual business metrics are manufactured by the tests.

## Remaining integration

WO-3's production durable usage/coverage writer, approved rate card and
evaluation export are not wired by this PR. Codex/CTO must provide the
authorized daily unique-turn/outcome aggregate and evaluation receipts.
The report cannot reconstruct fallback or needs-team rates from token
counters. No real usage data or actual operational packet was available for
this draft; only synthetic fixtures were checked. Scheduling or automatic
delivery is outside this work order.
