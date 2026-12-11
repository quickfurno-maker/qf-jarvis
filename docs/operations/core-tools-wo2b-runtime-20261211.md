# WO-2B checkpoint — bounded signed Core loop

The per-turn closure is independently default OFF, requires a trusted signed binding
and explicit per-tool flags, and permits at most three total attempts, including invalid,
duplicate and concurrent requests. No retry after indeterminate transport. The signed
client is the existing qfj.core-tools.v1 verifier/caller; the model sees neither subject
IDs nor raw receipts, prices, proposal references or claim references. A signed eligible
assignment maps to a turn-local alias; Core still rechecks ownership and the
four-working-hour claim window. Proposals are pending only.

The Mastra adapter uses a single scope-bound request function and maxSteps=3. It accepts
only an injected, separately sealed OpenAI-only agent; no provider instantiation,
default capabilities, memory, agent delegation or persistence are added. The
independent scope hard cap also covers multiple requests within one Mastra step.
No production composition or runtime flags are enabled. Core integration,
a V2-specific model seal, and the final natural-reply validator remain required
before connecting the adapter to either live lane.
