# Owner-gated Anisha and Aarohi RAG ingestion

Batch 1415, draft for Claude review. No live release, migration, credential access, provider call, or owner approval was executed. The existing Riya release `knowledge.quickfurno.riya.owner.v1.20261207` and legacy Anisha FAQ pointer are not changed. Existing serving workers do not read the new agent pointers. This is an explicit operator job, not a scheduler or live serving activation.

## 1. Approval input (no automatic approval)

After the owner actually approves an answer in #417 or a separately reviewed Anisha/Aarohi knowledge set, export **only the accepted final wording** (including the owner's exact Change wording) as a new private per-agent corpus. Do not pass #402 or #417 draft artifacts, unreviewed rows, live facts, user/chat data, or held questions to the job. #417 contains five Aarohi and fifty Riya held cases; it is not an approved Anisha corpus. No Anisha corpus is inferred from that sheet. Obtain Anisha's explicit acceptance of its own answers first. Preserve the source/owner review references and use one release revision per agent.

Example shape (illustrative only, not a real acceptance file):

```json
{
  "schemaVersion": 1,
  "agent": "ANISHA",
  "revision": "knowledge.quickfurno.anisha.rag.owner.v1.20261214",
  "reviewStatus": "OWNER_APPROVED",
  "records": [
    {
      "id": "anisha.quickfurno.rag.faq.expiry",
      "text": "<owner-approved exact normalized answer>",
      "sourceRef": "<actual immutable owner/source review reference>"
    }
  ],
  "corpusSha256": "<computed lowercase SHA-256>"
}
```

Use `AAROHI`, `aarohi` and the corresponding ID prefix for that agent. Versions are positive integers 1–999999; use a strictly new version for changed wording, source or approval. IDs are stable, agent-prefixed, up to 100 unique records per release. Single plain-text record/chunk, max 4000 characters; exact normalization and one-chunk equality required. The job refuses unsafe lead delivery timing and review-placeholder sentinels rather than silently rewriting approved wording. No static prices or individual account/eligibility claims should be approved for RAG; those remain Core reads. Review personal data and hosting permissions before approval.

Canonical corpus SHA-256: UTF-8 JSON.stringify of the records ordered by ascending ID, each object exactly in key order id, text, sourceRef. Row SHA-256: the same single object (without array). No final newline in the hashed bytes. These hashes attest exact content, not owner identity.

The separate actual owner acceptance, retained in the existing owner-controlled operator evidence boundary, must have this shape:

```json
{
  "schemaVersion": 1,
  "decision": "ACCEPT",
  "ownerRef": "owner.quickfurno",
  "agent": "ANISHA",
  "revision": "knowledge.quickfurno.anisha.rag.owner.v1.20261214",
  "sourceHeadSha": "<exact reviewed JARVIS source SHA>",
  "corpusSha256": "<same computed digest>",
  "acceptedAt": "<actual UTC approval timestamp with milliseconds>",
  "reviewRef": "<actual immutable owner release decision reference>",
  "approvedRows": [
    {
      "id": "anisha.quickfurno.rag.faq.expiry",
      "rowSha256": "<computed hash of final exact wording and source>",
      "decision": "APPROVE",
      "reviewRef": "<actual owner row or batch decision reference>"
    }
  ]
}
```

CHANGE is accepted only for the final changed wording and its exact hash. Every corpus record must have exactly one matching decision. There is no generator of ACCEPT, no draft reader, and no inference of approval from verification labels or merged PRs. As with existing owner-v1 operators, the authorized operator must authenticate the owner evidence and custody of these files externally; this program validates binding, not a new owner identity signature. A hand-edited file is not owner authorization.

## 2. Explicit setup

Review both PRs and the actual migration before any later approved operation. The additive SQL file is `packages/postgres-knowledge-index/src/owner-rag-migrations/0001_owner_rag_release.sql`. Apply only through the existing independently approved admin migration process after verifying the base index schema, current role/grant/RLS posture, backups and exact SHA of the SQL. It creates independent ANISHA/AAROHI registry and pointer rows with FK protection; it does not edit the original base or legacy vendor schema. The operator never applies SQL automatically. Maintain the owner-rag releases (including previous) outside automatic inactive-release pruning. Retain protected evidence and backup; no raw answer text in command receipts.

Use the existing one-shot, mounted publisher config format from the Riya HYBRID install guide (exact current source SHA, TLS verify-full, existing restricted runtime/ingestor role and existing embedding credential mount). Do not print it or share key contents. Use runtime-role config for read-only diff; use the restricted ingestor config and independently verified worker hold for writes. Do not construct a new provider or DB connection outside the existing operator. No environment toggle or automatic activation.

## 3. Commands (not executed)

Run only from the exact reviewed build. Set actual absolute private paths for CONFIG, CORPUS, ACCEPTANCE, HOLD and fresh OUTPUT. Use the chosen agent in AGENT and reviewed SOURCE_SHA.

```bash
node apps/api/dist/bin/run-anisha-knowledge.js rag-dry-run \
  --rag-enabled true --agent "$AGENT" --config "$CONFIG" \
  --head-sha "$SOURCE_SHA" --output-dir "$OUTPUT" \
  --corpus-file "$CORPUS" --acceptance-file "$ACCEPTANCE"
```

DRY_RUN: validates exact accepted corpus and reads the current verified agent release; reports sorted IDs added, changed, removed, unchanged. No embedding or database write. Missing acceptance, corrupt digest, missing schema, role mismatch or invalid record refuses. A new agent has no previous corpus. Review diff against the real owner decision, not a proposed sheet.

Use a different fresh OUTPUT directory for staging, and an actual held-worker proof:

```bash
node apps/api/dist/bin/run-anisha-knowledge.js rag-stage \
  --rag-enabled true --agent "$AGENT" --config "$CONFIG" \
  --head-sha "$SOURCE_SHA" --output-dir "$OUTPUT" \
  --corpus-file "$CORPUS" --acceptance-file "$ACCEPTANCE" --hold-file "$HOLD"
```

SEALED_INACTIVE: uses the existing text-embedding-3-small (1536-dimensional) governed writer; enforces tenant quickfurno and VENDOR/VENDOR_RESPONSE (Anisha) or PROSPECT/PROSPECT_RESPONSE (Aarohi), exact content/provenance readback, sealed document count, corpus and acceptance hashes. Does not move the existing active pointers or start the worker. Exact existing registered release is idempotently verified; partially staged revisions are never served. A sealed release with wrong content is refused and must not be reused. A crash between sealing and registration can be reconciled by exact readback and registration. Keep one exclusive operator; no concurrent staging/promotion or maintenance. The sibling quality-check PR adds the only supported operator promotion path. Without it, staged releases remain inactive.

## 4. Rollback

After a later separately authorized promotion, retain the current and previous immutable releases and review receipts. Obtain a new actual owner ROLLBACK decision, exact source/head, same agent, current and previous revision. Previous null means return to initial inactive state. Acceptance shape:

```json
{
  "schemaVersion": 1,
  "decision": "ROLLBACK",
  "ownerRef": "owner.quickfurno",
  "agent": "ANISHA",
  "sourceHeadSha": "<reviewed operator head>",
  "current": "<actual current revision>",
  "previous": "<actual previous revision or null>",
  "acceptedAt": "<actual UTC approval timestamp with milliseconds>",
  "reviewRef": "<actual owner rollback review>"
}
```

Use null as JSON null, not the string "null". Fresh output directory:

```bash
node apps/api/dist/bin/run-anisha-knowledge.js rag-rollback \
  --rag-enabled true --agent "$AGENT" --config "$CONFIG" \
  --head-sha "$SOURCE_SHA" --output-dir "$OUTPUT" \
  --acceptance-file "$ROLLBACK_ACCEPTANCE" --hold-file "$HOLD"
```

The transaction locks the selected agent, compares both pointers against the owner decision, verifies the previous sealed corpus and prior quality digest, restores only that pointer, and consumes the previous slot. Never deletes corpus or changes Riya or the other agent. Do not use it to toggle back to a rejected release. Serving integration is separate; no runtime auto-switch or model restart occurs. Reconcile uncertain operation via read-only diff/verified DB receipts; never assume success.

## 5. Review gates

Run format, lint, typecheck, unit tests and disposable database integration; verify restricted role, immutable registry, actual content readback, no side effects on refused/dry-run input, independent scopes, concurrent CAS and rollback. Keep flags OFF until both code and owner evidence are reviewed. Do not publish real #417 answers until actual owner decisions have been recorded. No live evidence is claimed by synthetic tests.
