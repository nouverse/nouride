-- The effort a model call's request went out with (`TokenUsage.effort`): a level, `none`, or a coding CLI's own word
-- for its session's level. Empty where none was sent, and on every row there is: nothing is read back into them. Only
-- added: no row changes.
ALTER TABLE llm_usage ADD COLUMN effort TEXT;

-- A turn's calls are read from this index alone (`turns/inspection.store.ts`), every column of a call in it: made again
-- with the new one. Its rows are the table's own; the table is not written.
DROP INDEX idx_llm_usage_turn;
CREATE INDEX idx_llm_usage_turn ON llm_usage (
  turn_id, timestamp, agent_id, model, provider, input_tokens, output_tokens, cached_input_tokens,
  cache_creation_input_tokens, estimated_cost_usd, latency_ms, attempts, upstream_provider, upstream_model,
  upstream_attempts, purpose, basis, estimated, duration_ms, stop_reason, effort
) WHERE turn_id IS NOT NULL;
