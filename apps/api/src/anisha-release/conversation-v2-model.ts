import { randomUUID } from 'node:crypto';
import { validateModelRequest } from '@qf-jarvis/model-gateway';
import type { ModelGatewayInvoker } from '@qf-jarvis/model-reply-adapter';
import {
  ANISHA_V2_PROMPT_DIGEST,
  ANISHA_V2_SYSTEM_PROMPT,
  type AnishaV2RuntimeConfig,
} from './conversation-v2-runtime.js';
import { anishaReplyV2Schema } from './conversation-v2.js';
import {
  ANISHA_V2_PROMPT_ID,
  ANISHA_V2_PROMPT_VERSION,
  type AnishaV2ServingSeal,
} from './conversation-v2-seal.js';

const aborted = (signal: AbortSignal) => signal.aborted;

/** No provider construction, credential resolution, new model identity, retry or fallback.
 * The existing sealed composition supplies the two exact gateway invokers. */
export function createAnishaV2ModelPort(input: {
  readonly seal: AnishaV2ServingSeal;
  readonly gateways: Readonly<Record<'LUNA' | 'SOL', ModelGatewayInvoker>>;
  readonly clock: () => number;
}): AnishaV2RuntimeConfig['model'] {
  return async (turn) => {
    const now = input.clock();
    const timeoutMs = Math.min(8000, turn.deadlineMs - now);
    if (
      aborted(turn.signal) ||
      turn.system !== ANISHA_V2_SYSTEM_PROMPT ||
      !Number.isSafeInteger(timeoutMs) ||
      timeoutMs < 100
    )
      return null;
    const evidence = input.seal.evidence[turn.tier];
    const binding = evidence.binding;
    const release = binding.release;
    const runId = randomUUID();
    const result = validateModelRequest({
      runId,
      purpose: 'agent.reply',
      agentScope: turn.lane,
      dataClass: 'HOSTED_ALLOWED',
      messages: [
        { role: 'system', content: turn.system },
        { role: 'user', content: turn.message },
      ],
      requiredCapabilities: {
        structuredOutput: true,
        strictJsonSchema: true,
        cancellation: false,
        minContextTokens: 1,
      },
      resultMode: 'STRUCTURED',
      structuredSchema: anishaReplyV2Schema,
      maxResultChars: 2048,
      promptId: ANISHA_V2_PROMPT_ID,
      promptVersion: String(ANISHA_V2_PROMPT_VERSION),
      promptDigest: ANISHA_V2_PROMPT_DIGEST,
      tokenBudget: 16384,
      completionBudget: 1024,
      costBudget: 1,
      timeoutMs,
      retryBudget: 0,
      metadata: {
        conversationId: 'qfj.anisha-v2.' + runId,
        assignedActor: 'ANISHA',
        partyType: turn.lane,
        taskClass: 'RESPONSE_GENERATION',
        releaseId: release.releaseId,
        providerId: release.providerId,
        modelId: release.modelId,
        modelVersion: release.modelVersion,
        configDigest: release.configDigest,
        executionClass: release.executionClass,
        capabilityProfileRef: binding.capabilityProfileRef,
        policyRevision: binding.policyContractRevision,
        promptFamily: ANISHA_V2_PROMPT_ID,
        promptVersion: String(ANISHA_V2_PROMPT_VERSION),
        promptDigest: ANISHA_V2_PROMPT_DIGEST,
        evaluationRef: evidence.evaluationRef,
        requestedAt: new Date(now).toISOString(),
      },
    });
    if (!result.ok) return null;
    const outcome = await input.gateways[turn.tier].invoke(result.request);
    if (
      !outcome.ok ||
      outcome.response.resultMode !== 'STRUCTURED' ||
      aborted(turn.signal) ||
      input.clock() >= turn.deadlineMs
    )
      return null;
    const p = outcome.response.provenance;
    if (
      outcome.response.runId !== runId ||
      p.providerId !== release.providerId ||
      p.modelId !== release.modelId ||
      p.modelVersion !== release.modelVersion ||
      p.promptId !== ANISHA_V2_PROMPT_ID ||
      p.promptVersion !== String(ANISHA_V2_PROMPT_VERSION) ||
      p.promptDigest !== ANISHA_V2_PROMPT_DIGEST ||
      p.usedFallback ||
      p.attempts !== 1 ||
      p.mode !== 'ACTIVE'
    )
      return null;
    return outcome.response.structuredResult;
  };
}
