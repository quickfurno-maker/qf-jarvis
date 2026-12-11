-- Inactive review artifact. Not registered in any migration runner.
-- Apply only after CTO review and owner-authorized release. No raw content or subject identifiers.
CREATE TABLE qfj_model_usage_daily (
  day_ist date NOT NULL,
  agent text NOT NULL CHECK (agent IN ('RIYA','ANISHA','AAROHI')),
  tier text NOT NULL CHECK (tier IN ('LUNA','SOL')),
  model_id text NOT NULL,
  pricing_revision text NOT NULL,
  turns bigint NOT NULL CHECK (turns >= 0),
  invocations bigint NOT NULL CHECK (invocations >= 0),
  failed_invocations bigint NOT NULL CHECK (failed_invocations BETWEEN 0 AND invocations),
  input_tokens bigint NOT NULL CHECK (input_tokens >= 0),
  cached_input_tokens bigint NOT NULL CHECK (cached_input_tokens BETWEEN 0 AND input_tokens),
  output_tokens bigint NOT NULL CHECK (output_tokens >= 0),
  token_reported_invocations bigint NOT NULL CHECK (token_reported_invocations BETWEEN 0 AND invocations),
  cache_reported_invocations bigint NOT NULL CHECK (cache_reported_invocations BETWEEN 0 AND token_reported_invocations),
  estimated_nano_usd bigint NOT NULL CHECK (estimated_nano_usd >= 0),
  cost_reported_invocations bigint NOT NULL CHECK (cost_reported_invocations BETWEEN 0 AND token_reported_invocations),
  upper_estimate_invocations bigint NOT NULL CHECK (upper_estimate_invocations BETWEEN 0 AND cost_reported_invocations),
  latency_ms bigint NOT NULL CHECK (latency_ms >= 0),
  PRIMARY KEY (day_ist, agent, tier, model_id, pricing_revision)
);
-- UNPRICED is a reserved storage value for a null pricing revision.
-- The durable writer must atomically deduplicate a content-free logical-turn receipt
-- before incrementing the daily row; no blind retry or replay may double-count.
