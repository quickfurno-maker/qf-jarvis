import type { AgentHybridKnowledgePolicy } from '@qf-jarvis/jarvis-runtime';

import { RIYA_OWNER_KNOWLEDGE_V1_REVISION } from '../knowledge-freshness/riya-owner-knowledge-v1.js';

/**
 * Owner v1 contains eleven CLIENT reference records and no VENDOR/PROSPECT records.
 * The shared runtime explicitly supports absent per-agent reference policies: that agent
 * keeps its ordinary model/Core authority path without requesting reference retrieval.
 * This selects the policy before retrieval; a retrieval refusal is never swallowed.
 * Live Core vendor facts remain a separate authoritative input, not reference knowledge.
 */
export function selectQuickFurnoReferenceKnowledgePolicies(
  revision: string,
  configured: AgentHybridKnowledgePolicy['agents'],
): AgentHybridKnowledgePolicy['agents'] {
  if (revision !== RIYA_OWNER_KNOWLEDGE_V1_REVISION) return configured;
  if (configured.RIYA === undefined) throw new TypeError('riya-owner-reference-policy-required');
  return Object.freeze({ RIYA: configured.RIYA });
}
