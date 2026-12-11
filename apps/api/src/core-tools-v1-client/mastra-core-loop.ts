import { createTool } from '@mastra/core/tools';
import type { Agent } from '@mastra/core/agent';
import {
  coreLoopSelectionSchema,
  MAX_CORE_TOOL_STEPS,
  type CoreLoopScope,
} from './bounded-scope.js';

/** Only the turn-local signed scope is reachable from this Mastra adapter. */
export function createMastraCoreRequest(scope: CoreLoopScope) {
  return createTool({
    id: 'qfj_core_request',
    description:
      'Request a signed Core read or pending proposal. Available IDs: ' +
      scope.available.join(', ') +
      '. Claim options (aliases only): ' +
      JSON.stringify(scope.claimOptions) +
      '. Never interpret pending as executed.',
    inputSchema: coreLoopSelectionSchema,
    execute: async (selection) => scope.invoke(selection),
  });
}
export type SealedCoreMastraAgent = Pick<
  Agent,
  'generate' | 'listTools' | 'listAgents' | 'getMemory'
>;
/** The caller must supply an independently reviewed, sealed OpenAI-only agent with no
 * provider fallback, persistence or other capabilities. This adapter constructs no agent
 * or provider. Its return is still untrusted and must go through the reply validator.
 */
export async function runMastraCoreLoop(input: {
  readonly agent: SealedCoreMastraAgent;
  readonly scope: CoreLoopScope | undefined;
  readonly message: string;
  readonly clock: () => number;
}): Promise<unknown> {
  const scope = input.scope;
  if (scope === undefined) return null;
  const remaining = scope.deadlineMs - input.clock();
  if (!Number.isSafeInteger(remaining) || remaining <= 0 || remaining > 15000) {
    scope.close();
    return null;
  }
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const result = await Promise.race([
      (async () => {
        const [existing, delegates, memory] = await Promise.all([
          input.agent.listTools(),
          input.agent.listAgents(),
          input.agent.getMemory(),
        ]);
        if (
          Object.keys(existing).length !== 0 ||
          Object.keys(delegates).length !== 0 ||
          memory !== undefined ||
          controller.signal.aborted
        )
          return null;
        return input.agent.generate(input.message, {
          maxSteps: MAX_CORE_TOOL_STEPS,
          toolsets: { core: { qfj_core_request: createMastraCoreRequest(scope) } },
          abortSignal: controller.signal,
          toolChoice: 'auto',
        });
      })(),
      new Promise<null>((resolve) => {
        timer = setTimeout(() => {
          controller.abort();
          scope.close();
          resolve(null);
        }, remaining);
      }),
    ]);
    return input.clock() >= scope.deadlineMs ? null : result;
  } catch {
    return null;
  } finally {
    if (timer !== undefined) clearTimeout(timer);
    controller.abort();
    scope.close();
  }
}
