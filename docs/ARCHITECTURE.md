# JARVIS architecture

Living overview. Historical decisions remain evidence, not an instruction to operate every historical component.

## Product boundary

JARVIS assists QuickFurno's customer, vendor and prospect conversations. Riya is CLIENT, Anisha is VENDOR and Aarohi is PROSPECT. Core is the authority for registration, money, assignments and claims. No agent may grant business authority merely because a model recommends it. Serving scope and provider identity are set by the reviewed release, not by this document.

The intended provider is OpenAI only. Existing non-OpenAI research and certification paths are historical until their references have been audited and removed; no new provider is authorized by this PR.

## Runtime and governance

- Gateway: authenticated channel ingress and durable turn spool; worker: lane dispatch, turn processing and bounded Core reads; OS: operator observation and review.
- Core tools: signed, narrowly scoped reads; account information requires a subject-bound authorization. No write is introduced by a knowledge export.
- RAG: governed source documents and versions, authorization by tenant/scope/purpose/data class, hybrid retrieval with versioned citations. Build immutable releases, verify approved sources and evaluate before sealing; activate only through the reviewed operator workflow.
- Memory: subject-scoped governed memory, not a replacement for Core facts. Preserve deletion and privacy controls. Empty projections are not evidence that these capabilities can be deleted.
- Evaluation: deterministic evaluation and mandatory red-team checks; model observations require an actual model run. Human review is needed for factual correctness and natural tone.
- Release: signed source/artifact and immutable image verification, role preflight, sealed model and knowledge bindings, held blue/green promotion, explicit activation, health verification and rollback.

## Cleanup safety

Archive candidates: temporal worker, LiveKit voice agent, digital twin and unused research/provider paths. Identify dropped agent implementations by actual package or source ownership, not guessed folder names. Proactive-worker responsibilities must be mapped to one main-worker or Core job owner, with durable leases, idempotency and equivalent authorization. Do not simply start the same job twice.

The root workspace includes apps and packages; the TypeScript project references, lockfile, container contracts, workflows and containment assertions must agree. The continuous-evaluation workflow still references digital-twin tests. Model-evaluation containment reads an ADR from docs/decisions by exact path. Blind moves would break gates. Do not move all ADRs or reports until their consumers are migrated without relaxing assertions.

See [launch review](operations/launch-chat-evaluation-20261213.md) for the release and evaluation boundary. No runtime setting is changed by this document.
