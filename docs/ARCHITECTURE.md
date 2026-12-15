# JARVIS living architecture

Core is authoritative for identity, consent, vendor approval, credits, assignments, claims, payments, and outbound delivery. JARVIS provides proposal-only Riya homeowner and Anisha vendor replies through the signed gateway, durable PostgreSQL spool, governed knowledge/model seals and Core-owned reply commit. Aarohi remains retained and disabled outside the owner-approved launch scope. VOX is the owner surface; AGNI remains a separately governed escalation bridge. The active production provider is OpenAI only.

## Runtime lifecycle

| Component                                                              | State                     | Boundary                                                                                                                                                                                   |
| ---------------------------------------------------------------------- | ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Gateway, API WhatsApp worker, OS blue/green, PostgreSQL/Valkey         | RETAIN                    | Current signed release and rollback; no service removed.                                                                                                                                   |
| Standalone Temporal worker                                             | PARKED                    | Run entry refuses; no production startup/compose. Keep API durable client, worker builder, contracts, package, tests and lockfile.                                                         |
| LiveKit voice agent and OS voice overlay                               | PARKED                    | CLI and deployment entry refuse; compose stubs add no service or secret mount. Old controls preserved under archive/runtime.                                                               |
| Proactive worker                                                       | EMBEDDED_ONLY             | The live WhatsApp production worker already owns the AOS shadow cadence and calls runAosSupervisorShadowCycle. Keep shared library and no second scheduler.                                |
| Digital twin                                                           | OFFLINE/SHARED_PROOF_ONLY | No separate service. Preserve zero-effect regression runner, AOS/Agent Flow consumers, existing evaluation gates and image build closure. Do not delete or disable these safety consumers. |
| Kabir, Jitin, Meera, Arjun, Veer, old coordinator and founder briefing | INACTIVE_COMPATIBILITY    | No separate package or service found; preserve closed actor/system identifiers, historical fixtures and active Riya turn coordinator.                                                      |
| Groq/Nara/other non-OpenAI catalogues                                  | PARKED_FOR_PRODUCTION     | Retain historical certification, schema and local test code. Production worker entry refuses non-OpenAI; no dependency or seal migration.                                                  |

## Historical archive

See [archived ADRs and reports](archive/README.md). The prior decision history is not the serving configuration. Release source, image and knowledge seals remain independently verified. See [one-command release](../deploy/phase15/release-one-command.md) for current operator gates.

## Cleanup boundaries

No host action is part of this change. Claude inventories any stopped legacy containers, mounts, timers, queue leases and image references, confirms neither active nor rollback uses them, then explicitly reviews any removal. Never prune broad Docker resources, remove volumes, change active secrets, discard signed receipts, or remove rollback images. Dependencies that would require a separate reviewed lockfile change: Temporal SDK/client and standalone build, LiveKit SDK/UI packages, digital-twin consumers in AOS and Agent Flow, Groq smoke/certification and model-gateway provider adapters, proactive-worker imports and worker image copies. These are deliberately retained. No package manifest, pnpm-lock.yaml, root workspace or build graph change.
