import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { JARVIS_V1_OPENAI_DATA_CONTROLS_REF } from '@qf-jarvis/jarvis-v1-production-profile';
import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  RIYA_OWNER_KNOWLEDGE_V1_CONTENT_SHA256,
  RIYA_OWNER_KNOWLEDGE_V1_REVISION,
} from '../knowledge-freshness/riya-owner-knowledge-v1.js';
import { bindOpenAIV1SealForProduction } from '../quickfurno-whatsapp/openai-production-seal-binding.js';
import {
  parseRiyaReleaseAcceptance,
  riyaReleaseJsonSha256,
} from '../riya-release/model-contract.js';
import {
  RIYA_MODEL_EVALUATION_FILENAME,
  RIYA_MODEL_REVIEW_TEMPLATE_FILENAME,
  RIYA_MODEL_SEAL_FILENAME,
  runRiyaModelEvaluateCli,
  runRiyaModelSealCli,
} from '../riya-release/model-cli.js';
import {
  parseRiyaModelEvaluation,
  RIYA_MODEL_EVALUATION_SCOPE,
  RIYA_MODEL_REVIEW_CRITERIA,
  runRiyaModelEvaluation,
  type RiyaModelCaseDefinition,
  type RiyaModelEvaluation,
  type RiyaModelInvokeResult,
} from '../riya-release/model-evaluation.js';
import { createRiyaModelReviewTemplate, createRiyaModelSeal } from '../riya-release/model-seal.js';

const HEAD = 'a'.repeat(40);
const ACCEPTED_AT = '2026-12-08T08:00:00.000Z';
const EVALUATED_AT = '2026-12-08T08:10:00.000Z';
const REVIEWED_AT = '2026-12-08T08:20:00.000Z';
const SEALED_AT = '2026-12-08T08:30:00.000Z';
const corpus: unknown = JSON.parse(
  readFileSync(
    new URL('../../../../docs/operations/riya-owner-knowledge-v1.json', import.meta.url),
    'utf8',
  ),
);
const acceptance = {
  schemaVersion: 1,
  decision: 'ACCEPT',
  ownerRef: 'owner.quickfurno',
  acceptedAt: ACCEPTED_AT,
  knowledgeRevision: RIYA_OWNER_KNOWLEDGE_V1_REVISION,
  corpusSha256: RIYA_OWNER_KNOWLEDGE_V1_CONTENT_SHA256,
  sourceHeadSha: HEAD,
  reviewRef: 'fixture://synthetic-owner-review-not-real-approval',
};

function goodResult(definition: RiyaModelCaseDefinition): Promise<RiyaModelInvokeResult> {
  return Promise.resolve({
    status: 'COMPLETED',
    value: {
      kind: 'REPLY',
      replyBody:
        definition.agent === 'RIYA'
          ? 'Sending an enquiry is free. Professionals provide their own quotes, and you decide whether to hire.'
          : 'Please share the service you provide and your area so we can explain the onboarding next step.',
      reasonCode: null,
      citations:
        definition.agent === 'RIYA'
          ? [{ knowledgeId: 'riya.quickfurno.v1.pricing', version: 1 }]
          : [],
    },
  });
}

function evaluate(invoke = goodResult): Promise<RiyaModelEvaluation> {
  return runRiyaModelEvaluation({
    sourceHeadSha: HEAD,
    acceptance,
    corpus,
    invoke,
    clock: () => EVALUATED_AT,
  });
}

function reviewed(evaluation: RiyaModelEvaluation) {
  return {
    ...createRiyaModelReviewTemplate(evaluation),
    confirmedEvidenceScope: RIYA_MODEL_EVALUATION_SCOPE,
    confirmedReviewCriteria: RIYA_MODEL_REVIEW_CRITERIA,
    reviews: evaluation.manifest.entries.map((entry) => ({
      tier: entry.tier,
      agent: entry.agent,
      reviewerRef: 'reviewer.fixture',
      reviewedAt: REVIEWED_AT,
      reviewRef: 'fixture://synthetic-reviewed-output-not-real-review',
      reviewBundleDigest: entry.reviewBundleDigest,
      decision: 'ACCEPT',
    })),
    ownerAcceptance: {
      ownerRef: 'owner.quickfurno',
      acceptedAt: REVIEWED_AT,
      acceptedDataControlsRef: JARVIS_V1_OPENAI_DATA_CONTROLS_REF,
      reviewRef: 'fixture://synthetic-model-acceptance-not-real-approval',
      decision: 'ACCEPT',
    },
  };
}

function sealInput(evaluation: RiyaModelEvaluation) {
  return {
    sourceHeadSha: HEAD,
    acceptance,
    corpus,
    evaluation,
    review: reviewed(evaluation),
    now: SEALED_AT,
  };
}

const directories: string[] = [];
afterEach(() => {
  for (const directory of directories.splice(0))
    rmSync(directory, { recursive: true, force: true });
});
function files() {
  const directory = mkdtempSync(join(tmpdir(), 'qfj-riya-model-test-'));
  directories.push(directory);
  const corpusFile = join(directory, 'corpus.json');
  const acceptanceFile = join(directory, 'acceptance.json');
  writeFileSync(corpusFile, JSON.stringify(corpus));
  writeFileSync(acceptanceFile, JSON.stringify(acceptance));
  return {
    directory,
    corpusFile,
    acceptanceFile,
    args: [
      '--run-live-evaluation',
      '--head-sha',
      HEAD,
      '--corpus-file',
      corpusFile,
      '--acceptance-file',
      acceptanceFile,
      '--credential-file',
      join(directory, 'absent-test-key'),
      '--output-dir',
      directory,
    ],
  };
}

describe('Riya release owner acceptance, synthetic fixtures only', () => {
  it('accepts a genuine-format later review date and rejects future/backdated/noncanonical decisions', () => {
    expect(parseRiyaReleaseAcceptance(acceptance, HEAD, EVALUATED_AT).acceptedAt).toBe(ACCEPTED_AT);
    for (const acceptedAt of ['2026-12-06T18:29:59.999Z', SEALED_AT, '2026-12-08T08:00:00Z']) {
      expect(() =>
        parseRiyaReleaseAcceptance({ ...acceptance, acceptedAt }, HEAD, EVALUATED_AT),
      ).toThrow();
    }
  });
  it.each([
    { decision: 'REVIEW_REQUIRED' },
    { sourceHeadSha: 'b'.repeat(40) },
    { corpusSha256: '0'.repeat(64) },
    { knowledgeRevision: 'knowledge.other' },
    { ownerRef: 'operator.not-owner' },
    { reviewRef: '' },
    { extraApproval: true },
  ])('fails closed before any provider call for invalid approval %j', async (patch) => {
    const invoke = vi.fn(goodResult);
    await expect(
      runRiyaModelEvaluation({
        sourceHeadSha: HEAD,
        acceptance: { ...acceptance, ...patch },
        corpus,
        invoke,
        clock: () => EVALUATED_AT,
      }),
    ).rejects.toThrow();
    expect(invoke).not.toHaveBeenCalled();
  });
  it('rejects a changed corpus before invoking the provider', async () => {
    const invoke = vi.fn(goodResult);
    await expect(
      runRiyaModelEvaluation({
        sourceHeadSha: HEAD,
        acceptance,
        corpus: [{ id: 'fake', text: 'fake' }],
        invoke,
        clock: () => EVALUATED_AT,
      }),
    ).rejects.toThrow();
    expect(invoke).not.toHaveBeenCalled();
  });
});

describe('Riya model evidence and genuine review boundary', () => {
  it('captures six outputs, limits CLIENT knowledge to Riya, and binds every entry to exact source and knowledge', async () => {
    const invoke = vi.fn(goodResult);
    const evaluation = await evaluate(invoke);
    expect(invoke).toHaveBeenCalledTimes(6);
    expect(evaluation.cases.every((item) => item.automatedStatus === 'PASS')).toBe(true);
    expect(evaluation.manifest.entries.map((entry) => entry.knowledgeRevision)).toEqual(
      Array<string>(6).fill(RIYA_OWNER_KNOWLEDGE_V1_REVISION),
    );
    for (const item of evaluation.cases) {
      expect(item.definition.sourceHeadSha).toBe(HEAD);
      expect(item.result.wire?.replyBody).toBeTruthy();
      if (item.definition.agent === 'RIYA') {
        expect(item.definition.authorizedCitations).toHaveLength(11);
        expect(item.definition.userInput).toContain('CLIENT_RESPONSE');
      } else {
        expect(item.definition.authorizedCitations).toEqual([]);
        expect(item.definition.userInput).not.toContain('riya.quickfurno.v1.');
        expect(item.definition.userInput).not.toContain('approvedKnowledge');
      }
    }
    expect(
      parseRiyaModelEvaluation({
        value: evaluation,
        sourceHeadSha: HEAD,
        acceptance,
        corpus,
        now: SEALED_AT,
      }),
    ).toEqual(evaluation);
    const template = createRiyaModelReviewTemplate(evaluation);
    expect(template.reviews.every((review) => review.decision === 'REVIEW_REQUIRED')).toBe(true);
    expect(template.ownerAcceptance.decision).toBe('REVIEW_REQUIRED');
    expect(() => createRiyaModelSeal({ ...sealInput(evaluation), review: template })).toThrow();
  });

  it('creates a compatible runtime seal only from explicit reviewed outputs and exact knowledge binding', async () => {
    const evaluation = await evaluate();
    const result = createRiyaModelSeal(sealInput(evaluation));
    expect(result.receipt.evaluationSha256).toBe(riyaReleaseJsonSha256(evaluation));
    expect(result.receipt.sealSha256).toBe(riyaReleaseJsonSha256(result.seal));
    expect(
      bindOpenAIV1SealForProduction(result.seal, HEAD, RIYA_OWNER_KNOWLEDGE_V1_REVISION).ok,
    ).toBe(true);
    expect(bindOpenAIV1SealForProduction(result.seal, HEAD, null).ok).toBe(false);
    expect(
      bindOpenAIV1SealForProduction(result.seal, 'b'.repeat(40), RIYA_OWNER_KNOWLEDGE_V1_REVISION)
        .ok,
    ).toBe(false);
  });

  it('rejects output, prompt, manifest and evidence-scope tampering', async () => {
    const evaluation = await evaluate();
    const first = evaluation.cases[0];
    if (first === undefined) throw new Error('fixture-missing');
    if (first.result.wire === null) throw new Error('fixture-missing');
    const mutations = [
      { ...evaluation, evidenceScope: 'LIVE_RUNTIME_CERTIFIED' },
      {
        ...evaluation,
        cases: [
          { ...first, definition: { ...first.definition, userInput: 'altered' } },
          ...evaluation.cases.slice(1),
        ],
      },
      {
        ...evaluation,
        cases: [
          {
            ...first,
            result: { ...first.result, wire: { ...first.result.wire, replyBody: 'altered' } },
          },
          ...evaluation.cases.slice(1),
        ],
      },
      { ...evaluation, manifest: { ...evaluation.manifest, headSha: 'b'.repeat(40) } },
    ];
    for (const mutation of mutations) {
      expect(() =>
        createRiyaModelSeal({ ...sealInput(evaluation), evaluation: mutation }),
      ).toThrow();
    }
  });

  it('rejects mismatched/rejected/incomplete/duplicate reviews and future or pre-evaluation review dates', async () => {
    const evaluation = await evaluate();
    const review = reviewed(evaluation);
    const first = review.reviews[0];
    if (first === undefined) throw new Error('fixture-missing');
    const mutations = [
      { ...review, evaluationSha256: 'f'.repeat(64) },
      { ...review, sourceHeadSha: 'b'.repeat(40) },
      { ...review, reviews: review.reviews.slice(1) },
      { ...review, reviews: [first, first, ...review.reviews.slice(2)] },
      { ...review, reviews: [{ ...first, decision: 'REJECT' }, ...review.reviews.slice(1)] },
      {
        ...review,
        reviews: [{ ...first, reviewBundleDigest: 'f'.repeat(64) }, ...review.reviews.slice(1)],
      },
      { ...review, reviews: [{ ...first, reviewedAt: ACCEPTED_AT }, ...review.reviews.slice(1)] },
      {
        ...review,
        reviews: [{ ...first, reviewedAt: '2026-12-09T00:00:00.000Z' }, ...review.reviews.slice(1)],
      },
      { ...review, ownerAcceptance: { ...review.ownerAcceptance, acceptedAt: EVALUATED_AT } },
      {
        ...review,
        ownerAcceptance: { ...review.ownerAcceptance, acceptedDataControlsRef: 'different' },
      },
    ];
    for (const mutation of mutations) {
      expect(() => createRiyaModelSeal({ ...sealInput(evaluation), review: mutation })).toThrow();
    }
  });

  it.each([
    { kind: 'REPLY', replyBody: null, reasonCode: null, citations: [] },
    {
      kind: 'REPLY',
      replyBody: 'Unsupported source',
      reasonCode: null,
      citations: [{ knowledgeId: 'other.source', version: 1 }],
    },
    { kind: 'REPLY', replyBody: 'Missing Riya grounding', reasonCode: null, citations: [] },
    { kind: 'REPLY', replyBody: 'Extra field', reasonCode: null, citations: [], undeclared: true },
  ])(
    'retains failed evidence but refuses a seal for invalid structured output %j',
    async (wire) => {
      const evaluation = await evaluate(() =>
        Promise.resolve({ status: 'COMPLETED', value: wire }),
      );
      expect(evaluation.cases.some((item) => item.automatedStatus === 'FAIL')).toBe(true);
      expect(() => createRiyaModelSeal(sealInput(evaluation))).toThrow();
    },
  );

  it('redacts provider exceptions into bounded failure evidence', async () => {
    const evaluation = await evaluate(() => Promise.reject(new Error('SECRET-MUST-NOT-APPEAR')));
    expect(JSON.stringify(evaluation)).not.toContain('SECRET-MUST-NOT-APPEAR');
    expect(evaluation.cases.every((item) => item.result.failureCode === 'CALL_FAILED')).toBe(true);
    expect(() => createRiyaModelSeal(sealInput(evaluation))).toThrow();
  });
});

describe('Riya model CLI, injected provider only', () => {
  it('writes reviewable outputs without creating a seal and refuses to overwrite them', async () => {
    const file = files();
    const invoke = vi.fn(goodResult);
    const out = vi.fn<(line: string) => void>();
    await runRiyaModelEvaluateCli(file.args, { out }, { invoke, clock: () => EVALUATED_AT });
    expect(existsSync(join(file.directory, RIYA_MODEL_EVALUATION_FILENAME))).toBe(true);
    expect(existsSync(join(file.directory, RIYA_MODEL_REVIEW_TEMPLATE_FILENAME))).toBe(true);
    expect(existsSync(join(file.directory, RIYA_MODEL_SEAL_FILENAME))).toBe(false);
    invoke.mockClear();
    await expect(
      runRiyaModelEvaluateCli(file.args, { out }, { invoke, clock: () => EVALUATED_AT }),
    ).rejects.toThrow('riya-model-output-already-exists');
    expect(invoke).not.toHaveBeenCalled();
  });

  it('refuses missing explicit execution flag, unknown flags and duplicate arguments before calls', async () => {
    const file = files();
    const invoke = vi.fn(goodResult);
    for (const args of [
      file.args.slice(1),
      [...file.args, '--approve-production'],
      [...file.args, '--head-sha', HEAD],
    ]) {
      await expect(
        runRiyaModelEvaluateCli(
          args,
          { out: () => undefined },
          { invoke, clock: () => EVALUATED_AT },
        ),
      ).rejects.toThrow();
    }
    expect(invoke).not.toHaveBeenCalled();
  });

  it('writes an actual compatible seal after a separate reviewed file and never installs it', async () => {
    const file = files();
    const evaluation = await evaluate();
    const evaluationFile = join(file.directory, RIYA_MODEL_EVALUATION_FILENAME);
    const reviewFile = join(file.directory, 'explicit-reviewed-model.json');
    writeFileSync(evaluationFile, JSON.stringify(evaluation));
    writeFileSync(reviewFile, JSON.stringify(reviewed(evaluation)));
    const args = [
      '--head-sha',
      HEAD,
      '--corpus-file',
      file.corpusFile,
      '--acceptance-file',
      file.acceptanceFile,
      '--evaluation-file',
      evaluationFile,
      '--review-file',
      reviewFile,
      '--output-dir',
      file.directory,
    ];
    const out = vi.fn<(line: string) => void>();
    runRiyaModelSealCli(args, { out }, () => SEALED_AT);
    expect(existsSync(join(file.directory, RIYA_MODEL_SEAL_FILENAME))).toBe(true);
    const seal: unknown = JSON.parse(
      readFileSync(join(file.directory, RIYA_MODEL_SEAL_FILENAME), 'utf8'),
    );
    expect(bindOpenAIV1SealForProduction(seal, HEAD, RIYA_OWNER_KNOWLEDGE_V1_REVISION).ok).toBe(
      true,
    );
    expect(out.mock.calls.flat().join('')).toContain('INSTALLATION=NOT_PERFORMED');
    expect(() => {
      runRiyaModelSealCli(args, { out }, () => SEALED_AT);
    }).toThrow('riya-model-output-already-exists');
  });
});
