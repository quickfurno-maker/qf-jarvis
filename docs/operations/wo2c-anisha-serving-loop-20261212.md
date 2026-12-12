# WO-2C — bounded Anisha V2 serving loop

Default OFF. This PR attaches the existing Mastra Core request tool to the separately admitted and sealed V2 canary. The original OpenAI model gateway and complexity-based LUNA/SOL choice are reused. No provider-native tools, new model IDs, automatic workflow, or retry.

## Contract and configuration

Core may include `eligibleAssignments` in the signed `anishaV2` context. Each entry has `assignmentRef` (1–80 safe identifier characters) and unique `reasons` from NOT_REACHABLE / NOT_NEEDED. Maximum 25 unique entries; prospect entries must be empty. Only server-derived aliases (claim_1, etc.) and reasons reach the model. Core still rechecks current assignment, eligibility, four-working-hour window and dedupe.

Enable only after CTO review, exact-head independent eval/red-team approval, Core key-role enrollment and a signed material integration test. The existing canary `anishaV2.toolLoop` may contain explicit booleans for READ_VENDOR_JOURNEY, REQUEST_PACK_CARDS, OPEN_SUPPORT_TICKET, REQUEST_TEAM_CALLBACK, OPEN_LEAD_CLAIM; absent means OFF, omitted individual flags false. All-false supplied object is invalid. Legacy Core selection flags are independent. The existing coreToolsV1 mode must match the worker environment and its already-authorized signing/response configuration must pass existing separation checks. No new key path.

The V2 seal must carry the exact `anishaToolLoopPolicyDigest(flags)` and independently reviewed evaluation/red-team suite IDs qfj.anisha-v2-tool-loop-evaluation and qfj.anisha-v2-tool-loop-red-team. A serving-only seal cannot authorize tool execution; a loop seal cannot be silently reused in OFF mode.

## Runtime

A single bounded scope is created after signed subject/revision, verified number, allowlist and lane gates. The original sealed model returns a validated selection. The Mastra tool's existing execute adapter calls the signed Core scope; at most three attempts, one initial and one final gateway inference, same eight-second deadline with the existing separate commit reserve. No recursive selection. A verified newer journey replaces old fact sentences; raw journey IDs/prices do not reach the model. Only matching PENDING acknowledgments add approved multilingual pending sentences; failures or invalid replies fail closed to guidance, never claim completion or retry ambiguous proposals. Scope closed in serving finally. This is a local structured tool loop, not a new Mastra model provider.

No production seal, key, rollout, server, deployment or message is created by this draft. Core wire interoperability and production evaluation remain explicit activation gates.
