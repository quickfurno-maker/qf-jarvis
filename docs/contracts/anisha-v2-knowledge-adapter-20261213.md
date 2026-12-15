# Anisha V2 source-pinned adapter proposal

Default OFF. Depends on #411 (safe Aadhaar wording), not the legacy FAQ IDs.
Source: #402 head `d52a4cfb1078348e1e6c76b1106254e731ba3c8b`, exact ordered Anisha corpus SHA-256
`f2ea8f94ce9527aa0567e3164a177fa4fe1c538f6f40a4cab367a551fdfb5a6c`.
The candidate remains REVIEW_REQUIRED until the owner accepts it and the CTO
verifies the exact release. Test-only snapshots are copied unchanged from #402;
production reads only the independently accepted serving seal.

The adapter version is `qfj.anisha-v2-knowledge-adapter.v1`. The serving seal
protocol is bumped to `qfj.anisha-v2-serving-seal.v2` and binds
`knowledgeRevision`, `knowledgeAdapterVersion`, `sourceCorpusSha256` and the
existing sorted `corpusDigest`, prompt, schema, release and owner review.
Old V1 FAQ IDs, partial/mutated candidate content and old seal protocols refuse.
No automatic acceptance, deployment or live flag change.

The language-specific projection contains proposed safe sentences only, not raw
instructions, conditional static prices, timing promises, or unreviewed rows.
Core remains authoritative for current state, eligibility, pricing and claims.
Owner approval is required before sealing the new wording.

The #402 golden set is 100 Anisha, 100 Riya and 100 Aarohi questions.
CI checks coverage and isolation for all 300, and synthetic V2 reply admission
for the 100 Anisha questions, with safety refusal where appropriate. The 55
held cases remain excluded. These checks do NOT establish semantic answer
quality or live provider certification; exact-head LUNA and SOL evaluations
against the respective answer rubrics and owner review remain required.
