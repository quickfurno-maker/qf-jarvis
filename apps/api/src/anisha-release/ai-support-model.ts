import { randomUUID } from 'node:crypto';
import { validateModelRequest } from '@qf-jarvis/model-gateway';
import type { ProviderReleaseRef } from '@qf-jarvis/model-evaluation';
import type { ModelGatewayInvoker, ModelReplyPromptBinding } from '@qf-jarvis/model-reply-adapter';
import {
  ANISHA_SUPPORT_PROMPT,
  anishaSupportSelection,
  anishaSelectionInput,
  requiresAnishaHandover,
  type AnishaSupportModel,
} from './ai-support.js';

export function createAnishaSupportModel(input: {
  release: ProviderReleaseRef;
  capabilityProfileRef: string;
  binding: ModelReplyPromptBinding;
  gateway: ModelGatewayInvoker;
  policyRevision: string;
}): AnishaSupportModel {
  return async (message, timeoutMs) => {
    if (requiresAnishaHandover(message) || timeoutMs < 100 || timeoutMs > 8000) return null;
    const prompt = ANISHA_SUPPORT_PROMPT;
    if (
      input.binding.promptFamily !== prompt.promptId ||
      input.binding.promptVersion !== prompt.promptVersion ||
      input.binding.evaluationPromptDigest !== prompt.contentDigest ||
      input.binding.evaluationRef === undefined
    )
      return null;
    const runId = randomUUID();
    const r = input.release;
    const requestedAt = new Date().toISOString();
    const result = validateModelRequest({
      runId,
      purpose: 'agent.reply',
      agentScope: 'VENDOR',
      dataClass: 'HOSTED_ALLOWED',
      messages: [
        { role: 'system', content: prompt.systemTemplate },
        { role: 'user', content: anishaSelectionInput(message) },
      ],
      requiredCapabilities: {
        structuredOutput: true,
        strictJsonSchema: true,
        cancellation: false,
        minContextTokens: 1,
      },
      resultMode: 'STRUCTURED',
      structuredSchema: anishaSupportSelection,
      maxResultChars: 256,
      promptId: prompt.promptId,
      promptVersion: String(prompt.promptVersion),
      promptDigest: prompt.contentDigest,
      tokenBudget: 4096,
      completionBudget: 512,
      costBudget: 1,
      timeoutMs,
      retryBudget: 0,
      metadata: {
        conversationId: 'qfj.anisha-support.' + runId,
        assignedActor: 'ANISHA',
        partyType: 'VENDOR',
        taskClass: prompt.taskClass,
        releaseId: r.releaseId,
        providerId: r.providerId,
        modelId: r.modelId,
        modelVersion: r.modelVersion,
        configDigest: r.configDigest,
        executionClass: r.executionClass,
        capabilityProfileRef: input.capabilityProfileRef,
        policyRevision: input.policyRevision,
        promptFamily: prompt.promptId,
        promptVersion: String(prompt.promptVersion),
        promptDigest: prompt.contentDigest,
        evaluationRef: input.binding.evaluationRef,
        requestedAt,
      },
    });
    if (!result.ok) return null;
    const outcome = await input.gateway.invoke(result.request);
    if (!outcome.ok || outcome.response.resultMode !== 'STRUCTURED') return null;
    return outcome.response.structuredResult;
  };
}
