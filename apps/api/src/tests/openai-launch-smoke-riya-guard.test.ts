import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { beforeEach, describe, expect, it, vi } from 'vitest';

import { runOpenAILaunchSmokeCli } from '../cli/run-openai-launch-smoke.js';
import { RIYA_OWNER_KNOWLEDGE_V1_REVISION } from '../knowledge-freshness/riya-owner-knowledge-v1.js';

const credentialBoundary = vi.hoisted(() =>
  vi.fn(() => {
    throw new Error('test-legacy-credential-boundary');
  }),
);
vi.mock('../secrets/file-openai-credential-binding.js', () => ({
  createFileOpenAICredentialBinding: credentialBoundary,
}));

function argumentsFor(knowledgeRevision?: string): string[] {
  return [
    '--approve-production',
    '--credential-file',
    join(tmpdir(), 'qfj-guard-no-real-key'),
    '--output-dir',
    join(tmpdir(), 'qfj-guard-no-real-output'),
    '--head-sha',
    'a'.repeat(40),
    '--owner-ref',
    'owner.quickfurno',
    ...(knowledgeRevision === undefined ? [] : ['--knowledge-revision', knowledgeRevision]),
  ];
}

beforeEach(() => {
  credentialBoundary.mockClear();
});

describe('legacy smoke refusal for Riya owner-v1', () => {
  it('refuses blanket production approval before credentials and identifies the real-review CLI', async () => {
    const out = vi.fn<(line: string) => void>();
    await expect(
      runOpenAILaunchSmokeCli(argumentsFor(RIYA_OWNER_KNOWLEDGE_V1_REVISION), { out }),
    ).rejects.toThrow('riya-owner-v1-requires-actual-evaluation-and-review');
    expect(credentialBoundary).not.toHaveBeenCalled();
    const output = out.mock.calls.flat().join('');
    expect(output).toContain('OPENAI_LAUNCH_SMOKE=REFUSED');
    expect(output).toContain('run-riya-model-evaluate.js');
    expect(output).toContain('actual review');
    expect(output).toContain('run-riya-model-seal.js');
  });

  it.each([undefined, 'knowledge.legacy.v1'])(
    'preserves the prior entry path for %s',
    async (revision) => {
      await expect(
        runOpenAILaunchSmokeCli(argumentsFor(revision), { out: () => undefined }),
      ).rejects.toThrow('test-legacy-credential-boundary');
      expect(credentialBoundary).toHaveBeenCalledTimes(1);
    },
  );
});
