# WO-3 — inactive prompt cache and cost/accounting foundation

The provider adapter can explicitly opt in to capturing the reported cached-input
counter. It preserves unknown versus zero and refuses impossible cached counts
without affecting inference. No new provider, cache-retention setting, secret,
model ID or endpoint is added. Existing store:false remains unchanged.

The V2 Anisha runtime can explicitly opt in to ordering its verified policy
sentences before turn-specific facts and message. This is an exact-prefix
optimization, not a cache hit guarantee. No sensitive data is inserted in the
stable policy prefix; the sealed corpus and fixed prompt remain the authority.

Per-turn counters and daily IST aggregation are pure, bounded, and OFF unless
enabled. Only approved agent/tier/model, usage, latency, date, pricing revision
and estimated nano-USD counters are accepted. Missing usage and unknown rates
remain distinguishable using coverage counters. Without reported cache detail
a priced estimate is explicitly an uncached upper estimate. No guessed rates.

The daily SQL artifact is review-only and is not registered or applied. Remaining:
approved rate-card adapter, atomic durable deduplication/write adapter, composition
of the per-turn meter and cache flag into reviewed serving configuration, and
Riya/Aarohi stable-prefix certification. No production data or configuration touched.
