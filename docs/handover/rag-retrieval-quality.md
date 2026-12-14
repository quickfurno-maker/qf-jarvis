# Agent RAG quality gate — owner thresholds, no automatic promotion

Batch 1415. Companion to the [ingestion runbook](rag-anisha-aarohi-ingestion.md). This is an operator-only evaluation and promotion candidate. No provider, migration, release, owner decision or live evaluation has been executed. The three-agent question-only fixture is derived from [#402 exact source](https://github.com/quickfurno-maker/qf-jarvis/tree/d52a4cfb1078348e1e6c76b1106254e731ba3c8b/docs/operations/agent-knowledge/golden). The 300 stable IDs, questions, verification classes and proposed source knowledge IDs are preserved; proposed answers are not copied into retrieval or ingested. The fixture is `docs/evaluation/fixtures/rag-golden-20261213.questions.json`. Canonical JSON SHA-256 (no newline): `684af479589250fdbad21bbe6ce1934ef9c3749bf38db1d4340d6885d1334c9f`.

- RIYA: 100 questions; 35 static, 15 live Core, 50 held.
- ANISHA: 100 questions; 80 static, 20 live Core, none held.
- AAROHI: 100 questions; 72 static, 23 live Core, 5 held.

No unapproved answer is promoted from these labels. Core-dependent questions are excluded from static RAG hit rate; test those in their existing live-read suites. Held questions remain excluded unless the owner separately approves the answer, ingests it, and explicitly maps the question in the owner-approved evaluation plan. The source knowledge ID is a review hint, not an automatic mapping (Riya's current v1 IDs differ from #402's draft v2).

## Owner evaluation plan

For each agent obtain the real owner decision on the exact reviewed source head, sealed corpus/revision, golden hash, expected parent knowledge IDs and threshold. Use the existing authenticated owner evidence custody; no generated ACCEPT. Example shape only:

```json
{
  "schemaVersion": 1,
  "decision": "ACCEPT_EVALUATION",
  "ownerRef": "owner.quickfurno",
  "agent": "ANISHA",
  "revision": "<exact staged registered revision>",
  "corpusSha256": "<exact registered corpus SHA-256>",
  "sourceHeadSha": "<exact reviewed source SHA>",
  "goldenSha256": "684af479589250fdbad21bbe6ce1934ef9c3749bf38db1d4340d6885d1334c9f",
  "acceptedAt": "<actual approval instant>",
  "reviewRef": "<actual owner evaluation review>",
  "topK": "<owner chooses integer 1-16>",
  "minHitRate": "<owner chooses number greater than 0 and at most 1>",
  "cases": [
    {
      "caseId": "anisha-001",
      "expectedKnowledgeIds": ["<one or more actual approved corpus parent IDs>"],
      "reviewRef": "<actual owner mapping review>"
    }
  ]
}
```

The numeric placeholders must be JSON numbers, not strings. No threshold defaults. Every mapping is bound to the selected agent and actual approved record membership. Unknown/duplicate/cross-agent/live-Core mappings refuse. Do not assume all v2 knowledge IDs exist in v1. Unmapped static cases count as misses in the full denominator, not silently removed; a tiny cherry-picked set cannot inflate hit rate. Report mapped coverage, top-K hit rate, mapped-only hit rate, missing cases, held and live exclusions, faults, and isolation failures. A hit is a verified expected parent ID in the actual top K with exact version, source, content and citation digest. Provider/retrieval faults or cross-agent/incorrect-content hits block the gate regardless of score. This tests retrieval, not generated answer correctness.

## Operator commands

Use the exact reviewed build, existing private operator config, held-worker proof and fresh output directory. Riya evaluation is read-only and uses its original 11-record owner corpus, verified against the actual sealed active revision; no Riya promotion is available. Anisha/Aarohi evaluation uses only the exact registered sealed release, with the same lexical + vector search and governed reranker; inactive evaluation cannot fall through to the Riya singleton. Real embedding calls would be made only in an explicitly authorized evaluation window, on the reviewed synthetic queries. No raw chat data.

```bash
node apps/api/dist/bin/run-anisha-knowledge.js rag-evaluate \
  --rag-enabled true --agent "$AGENT" --config "$CONFIG" \
  --head-sha "$SOURCE_SHA" --output-dir "$OUTPUT" --revision "$REVISION" \
  --golden-file "$GOLDEN" --acceptance-file "$EVALUATION_ACCEPTANCE" --hold-file "$HOLD"
```

For RIYA only, append `--corpus-file "$ORIGINAL_RIYA_CORPUS"`; use `knowledge.quickfurno.riya.owner.v1.20261207` and its approved corpus SHA `f70e9d53ade433fe9e656dbb0377f19dcb809c8bed819812d7caa6152f03d4d9`. For other agents no extra corpus file is read; the registered release is verified from the index. On below-threshold or other gate failure, receipt is QUALITY_REFUSED and CLI exits nonzero. No pointer writes. Successful quality report alone is not activation authority.

A later independently authorized promotion requires a separate actual owner decision, same corpus/plan/head and expected current pointer. Example shape only:

```json
{
  "schemaVersion": 1,
  "decision": "PROMOTE",
  "ownerRef": "owner.quickfurno",
  "agent": "ANISHA",
  "revision": "<exact staged revision>",
  "corpusSha256": "<exact staged digest>",
  "sourceHeadSha": "<exact reviewed source SHA>",
  "planSha256": "<planSha256 from actual evaluated report>",
  "expectedCurrent": null,
  "acceptedAt": "<actual approval timestamp>",
  "reviewRef": "<actual owner promotion decision>"
}
```

Use actual current revision string instead of null if already promoted. Run the same command with `rag-promote` instead of `rag-evaluate`, restricted ingestor config, new OUTPUT, and append `--promotion-file "$PROMOTION_ACCEPTANCE"`. The job re-runs actual retrieval against the same accepted plan before a transactional CAS pointer switch; the previous release and quality digest are retained. Below-threshold or failed isolation leaves pointers untouched. No cached report or manual PASS boolean authorizes a switch. The report hash is bound to the pointer receipt, with the full report retained privately by the operator. Existing serving workers are not changed; an explicit separate serving review is needed to consume the new active-lane adapter. All flags remain default OFF. No actual owner evidence or live scores are supplied in this draft.
