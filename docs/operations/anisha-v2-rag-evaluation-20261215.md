# Anisha V2 owner-number RAG evaluation (HOLD)

This is read-only evaluation, not a release. No message delivery, commit, action execution, activation or seal minting. A real run needs separately authorized evaluation data controls and the exact owner-number fingerprint. Use an isolated test deployment with the approved RAG revision active in that isolated database; do not promote the production pointer just for evaluation. The signed material must correspond to all 100 actual owner-number inbound golden questions, with distinct Core inbound IDs. No fabricated material or production-key fallback.

From a clean checkout of the approved source commit, build using the repository build command. Claude supplies private absolute-path files outside the checkout:

- config: plan (sourceHeadSha, ownerNumberSha256, ownerRag exact pin with reviewed mapping, bindings of golden ID to Core TurnBinding), capMicroUsd (e.g. 5000000), credentialFile (isolated openai-evaluation.key), core (HTTPS baseUrl, requestKey {keyId,file}, responseKeys [{keyId,file}]), database (connectionString for qf_jarvis_runtime, caFile). No secrets in git.
- approval: {configSha256, ownerNumberSha256, decision:"ACCEPT", dataControls: the existing EVALUATION_ONLY owner acceptance for this exact head/key, expiring within 24 hours}. Hash the exact config bytes and attest the number and cost with the owner.
- output: a new absolute private file path in a restricted directory; never commit it.

Run on the authorized operator host from repo root:

```bash
node apps/api/dist/bin/run-anisha-rag-evaluation.js "$CONFIG" "$ACCEPTANCE" "$NEW_PRIVATE_EVIDENCE"
```

Preflight prints the authorized cap and maximum reserved amount before network calls. The 100 x two-tier matrix reserves at most USD 4.548700 at the pinned uncached rate assumptions (100 calls per tier and 200 embedding attempts, 16,384 input / 1,024 output model tokens and up to 8,192 embedding tokens per call). Each attempted request reserves budget before network access; no refunds for failure. Confirm actual provider pricing and independently restrict the isolated project budget; the estimated cap is not a guarantee of the invoice. No retries. Review expiry, source head, material signature/authority, owner fingerprint and RAG revision are mandatory.

The private JSON records raw result digests, validated replies, model usage, retrieval policy IDs, failures, and a case-set and suite-result digest, with whole-file SHA256 printed. A raw validated reply is NOT a semantic pass, and a handoff proposal is NOT a handoff receipt. Review every expected answer against the golden rubric, verify live-only facts, and run the separate actual serving/delivery/VOX and red-team canaries. Deterministic live-price, wait and payment paths need separate serving coverage. Claude can reference the exact evidence digest in the reviewed companion seal only once actual evaluation, independent semantic review and required receipts pass. This command does not mint or alter the seal. Leave Phase 15 V2 OFF; the existing controller still refuses activation, and a paired-scope release successor remains necessary.
