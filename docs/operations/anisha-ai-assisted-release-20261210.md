# Anisha AI-assisted support — operator review required

Default remains TICKET_ONLY; no change to Core's qfj.vendor-support v1 contract or its signed fixtures. The production worker uses the existing source-bound Luna/Sol release, with an additional independently reviewed Anisha evidence section. Serving uses Luna through the existing bounded model gateway. Both tiers must pass all 26 selector cases (52 live calls in the operator-only evaluation). There is no additional provider, subscription, direct sender, financial action or new Core tool. Aarohi remains off.

## Behavior and boundaries

The model chooses a closed topic and language. It cannot write factual text, select a vendor ID, change a status, supply a cursor or create its own action. The same signed, vendor-bound read planner renders account facts and attaches the actual read receipt. For general policy, the renderer returns an exact localized line from the verified active Anisha chunk and cites that chunk. No model-generated factual sentence is served. The 670-character limit is deliberately conservative. If an answer cannot fit or the evidence is missing, the existing TICKET_ONLY behavior takes over. Core's authority checks and mandatory no-reply rules (including blocked subject, human takeover, stale/expired turn or transport failure) remain authoritative. Explicit escalation while authorized uses the existing v1 OPEN_SUPPORT_TICKET and HANDOVER_TO_HUMAN actions and SUPPORT_TICKET_RECEIPT; Core must render and deliver the receipt. Two previous vendor messages explicitly reporting unsuccessful answers also trigger escalation. No inferred complaint history or new storage.

## Separate knowledge

The signed packet includes `docs/operations/anisha-ai-seed.REVIEW_REQUIRED.json`: 20 proposed records with new immutable IDs. Seven contain localized policy answers derived from Core #745/#746, the existing owner-approved paid pack/joining/verification guidance and the 10 December correction (no Fast responder badge). Prices direct to the current vendor dashboard; no price is hard-coded. The invoice record uses the exact owner-approved EN/HI/HINGLISH wording supplied on 10 December, including the current invoice UI and 18% inclusive GST. Thirteen remaining records are marked "needs owner check" and cannot be served. The invoice text approval is not acceptance of the complete new corpus or release. Tax-rate or tax-advice questions and actual sensitive identifiers still hand over; ordinary GSTIN workflow questions do not. Review every line against current published Core rules; correct uncertainties before the owner accepts the exact bytes. Do not modify the old December 8 corpus, its acceptance, Riya's 11 records, or either other lane. No publication is performed by this PR.

Use the separate vendor knowledge CLI and its existing preflight/publish/verify/evaluate/seal/activate CAS procedure in anisha-knowledge-lane-install.md with a NEW revision (e.g. knowledge.quickfurno.anisha.owner.v1.20261210), the final 20-record array and a real source-bound owner acceptance. Use actual canonical corpus, stored and seal digests. Retain both old and new evidence. Never activate the old exact FAQ behavior with this draft. The serving renderer accepts only the new AI-specific IDs and EN/HI/HINGLISH lines and refuses any chunk still containing "needs owner check". Riya's pointer stays unchanged.

## Model evidence and activation

Claude: hold the worker and obtain a verified signed main release. Create the usual source-bound Riya model seal first (the existing mandatory checks are unchanged). After independently verifying the new vendor knowledge and its actual acceptance, prepare a private knowledge-pin.json with the exact fields revision, corpusSha256, storedSha256, sealSha256 from the verified vendor release. Run the following operator-only commands inside the exact signed worker image, using the existing one-shot credential/config mounts, as in the signed install guide. These are future authorized operator commands; the PR runs no live provider evaluation.

```bash
node apps/api/dist/bin/run-riya-model-evaluate.js --anisha-support evaluate --run-live-evaluation \
  --head-sha "$SOURCE_SHA" --base-seal /work/model-seal/openai-v1-production-seal.json \
  --knowledge-pin /work/knowledge-pin.json --corpus-file /work/anisha-records.json \
  --acceptance-file /work/anisha-owner-acceptance.json \
  --credential-file /run/secrets/openai-production.key --output-dir /work/anisha-ai-eval
```

Review all actual selector outcomes, including the isolation, privacy, payment/refund, injection, abuse, uncertainty and language cases. If even one is wrong the seal refuses. Complete the generated review worksheet with the genuine independent reviewer, reviewRef, review time, owner acceptance and decision ACCEPT. Do not relabel synthetic results, fake evidence or infer owner approval. Then:

```bash
node apps/api/dist/bin/run-riya-model-evaluate.js --anisha-support seal \
  --head-sha "$SOURCE_SHA" --base-seal /work/model-seal/openai-v1-production-seal.json \
  --knowledge-pin /work/knowledge-pin.json --corpus-file /work/anisha-records.json \
  --acceptance-file /work/anisha-owner-acceptance.json \
  --evaluation-file /work/anisha-ai-eval/anisha-support-evaluation.json \
  --review-file /work/anisha-review.json --output-dir /work/anisha-ai-sealed
```

The extended seal preserves the existing six-entry framework approval, binds the 52 additional actual case results, prompt, selection schema, independent knowledge pin, source and review, and recomputes the full seal digest. Only after independent review install that seal through the held procedure and explicitly set vendorSupport.mode=AI_ASSISTED and vendorSupport.knowledge to the verified pin. If the companion seal or knowledge cannot be proved, the worker uses the existing support path. Keep the Core registered-lane switch OFF until real acceptance of all v1 reads, owner isolation, ticket receipt/handover, fallback and provider delivery. Do not enable from synthetic evaluation alone. For rollback, restore TICKET_ONLY without the optional knowledge pin; retain immutable evidence and the Riya seal/knowledge. Core need not port any contract; verify existing receipt/action rendering and keep all admissions/recipient decisions in Core.
