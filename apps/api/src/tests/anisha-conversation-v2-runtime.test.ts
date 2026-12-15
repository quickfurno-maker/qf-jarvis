import { describe, expect, it, vi } from 'vitest';
import { vendorJourneySchema } from '@qf-jarvis/core-tools-v1';
import {
  ANISHA_V2_PROMPT_DIGEST,
  ANISHA_V2_SCHEMA_DIGEST,
  anishaV2CorpusDigest,
  createAnishaV2Runtime,
  prepareAnishaV2ComparisonProjection,
  type AnishaV2VerifiedTurn,
} from '../anisha-release/conversation-v2-runtime.js';
import { teamGuidance } from '../anisha-release/conversation-v2.js';
import { ANISHA_SAFE_AADHAAR_GUIDANCE } from '../anisha-release/aadhaar-guidance-v2.js';
import {
  ANISHA_V2_KNOWLEDGE_ADAPTER_VERSION,
  ANISHA_V2_KNOWLEDGE_REVISION,
  ANISHA_V2_SOURCE_CORPUS_SHA256,
  matchesAnishaV2SourceCorpus,
  projectAnishaV2Policy,
} from '../anisha-release/knowledge-adapter-v2.js';
import { readV2Corpus, readGoldenQuestions } from './fixtures/anisha-v2-20261213.js';

const now = Date.parse('2026-12-11T09:00:00.000Z');
const head = 'a'.repeat(40);
const records = readV2Corpus();
const seal = {
  sourceHeadSha: head,
  promptDigest: ANISHA_V2_PROMPT_DIGEST,
  schemaDigest: ANISHA_V2_SCHEMA_DIGEST,
  records,
  knowledgeRevision: ANISHA_V2_KNOWLEDGE_REVISION,
  knowledgeAdapterVersion: ANISHA_V2_KNOWLEDGE_ADAPTER_VERSION,
  sourceCorpusSha256: ANISHA_V2_SOURCE_CORPUS_SHA256,
  corpusDigest: anishaV2CorpusDigest(records),
};
const card = {
  schema: 'qfj.vendor-journey.v1',
  revision: 7,
  observed_at: new Date(now).toISOString(),
  whatsapp_verified: true,
  stage: 'LOW_CREDIT',
  registration: {
    current_step: null,
    missing_items: [],
    hold_reason: null,
    profile_complete: true,
  },
  credits: { available: 3, intro5_used: true },
  recent_leads: null,
  open_claims: [],
  open_tickets: [],
  packs: [],
  purchase_allowed: true,
  next_best_action: 'RENEW_PACK',
};
const prospect = {
  ...card,
  stage: 'UNREGISTERED',
  registration: { ...card.registration, profile_complete: false },
  credits: null,
  purchase_allowed: false,
  next_best_action: 'REGISTER',
};
const turn: AnishaV2VerifiedTurn = {
  lane: 'VENDOR',
  revision: 7,
  journey: card,
  deadlineMs: now + 8000,
  message: 'How many credits?',
  signals: {
    normalizedTextChars: 0,
    conversationContextChars: 0,
    knowledgeHitCount: 0,
    ambiguitySignals: 0,
    requiresCoreVerification: false,
    multiStepReasoning: false,
    highRisk: false,
  },
};
const answer = {
  reply: 'Of course. You have 3 available credits.',
  language: 'EN',
  next_step: 'NONE',
  tool_requests: [],
  needs_team: false,
  team_note: '',
};
function setup(enabled?: boolean, result: unknown = answer) {
  const model = vi.fn(async () => Promise.resolve(result));
  const readVerifiedSeal = vi.fn(async () => Promise.resolve(seal));
  return {
    model,
    readVerifiedSeal,
    runtime: createAnishaV2Runtime({
      ...(enabled === undefined ? {} : { enabled }),
      sourceHeadSha: head,
      clock: () => now,
      model,
      readVerifiedSeal,
    }),
  };
}
describe('owner RAG sentence projection', () => {
  const policyId = 'anisha.quickfurno.v2.faq.expiry';
  const pin = {
    revision: 'knowledge.quickfurno.anisha.rag.owner.v1.20261215',
    corpusSha256: 'a'.repeat(64),
    acceptanceSha256: 'b'.repeat(64),
    qualitySha256: 'c'.repeat(64),
    topK: 1,
    mapping: [{ recordId: 'anisha.quickfurno.rag.faq.expiry', policyIds: [policyId] }],
  };
  it('uses only selected reviewed sentences for the admitted vendor lane', async () => {
    const retrieveOwnerPolicyIds = vi.fn(() => Promise.resolve([policyId]));
    const model = vi.fn((_input: { message: string }) => Promise.resolve(answer));
    const runtime = createAnishaV2Runtime({
      enabled: true,
      sourceHeadSha: head,
      clock: () => now,
      model,
      readVerifiedSeal: () => Promise.resolve({ ...seal, ownerRag: pin }),
      retrieveOwnerPolicyIds,
    });
    expect(await runtime.run(turn)).toEqual(answer);
    expect(retrieveOwnerPolicyIds).toHaveBeenCalledOnce();
    const request = model.mock.calls[0]?.[0];
    const policy = projectAnishaV2Policy(records, 'EN');
    const other = policy?.find((row) => row.id !== policyId)?.sentences[0];
    if (request === undefined || other === undefined) throw new Error('fixture missing');
    const input = JSON.parse(request.message) as { approved_sentences: string[] };
    expect(input.approved_sentences).toContain(
      'Your credits never expire, so nothing is lost while you wait.',
    );
    expect(input.approved_sentences).not.toContain(other);
  });
  it('fails closed on missing or out-of-mapping retrieval without calling the model', async () => {
    for (const ids of [null, [], ['anisha.quickfurno.v2.faq.approval']]) {
      const model = vi.fn((_input: { message: string }) => Promise.resolve(answer));
      const runtime = createAnishaV2Runtime({
        enabled: true,
        sourceHeadSha: head,
        clock: () => now,
        model,
        readVerifiedSeal: () => Promise.resolve({ ...seal, ownerRag: pin }),
        retrieveOwnerPolicyIds: () => Promise.resolve(ids),
      });
      expect(await runtime.run(turn)).toEqual(teamGuidance('EN'));
      expect(model).not.toHaveBeenCalled();
    }
  });
  it('never retrieves vendor-scoped records for a prospect', async () => {
    const retrieveOwnerPolicyIds = vi.fn(() => Promise.resolve([policyId]));
    const runtime = createAnishaV2Runtime({
      enabled: true,
      sourceHeadSha: head,
      clock: () => now,
      model: () => Promise.resolve(null),
      readVerifiedSeal: () => Promise.resolve({ ...seal, ownerRag: pin }),
      retrieveOwnerPolicyIds,
    });
    await runtime.run({ ...turn, lane: 'PROSPECT', journey: prospect });
    expect(retrieveOwnerPolicyIds).not.toHaveBeenCalled();
  });
});

describe('WO-1B inactive unified runtime candidate', () => {
  it('does no work when disabled', async () => {
    const f = setup();
    expect(await f.runtime.run(turn)).toBeNull();
    expect(f.model).not.toHaveBeenCalled();
    expect(f.readVerifiedSeal).not.toHaveBeenCalled();
  });
  it('uses natural composition of exact facts without exposing raw identifiers', async () => {
    const f = setup(true);
    expect(await f.runtime.run(turn)).toEqual(answer);
    expect(f.model).toHaveBeenCalledWith(expect.objectContaining({ tier: 'LUNA' }));
  });
  it('uses the existing complexity policy for SOL', async () => {
    const f = setup(true);
    await f.runtime.run({ ...turn, signals: { ...turn.signals, ambiguitySignals: 2 } });
    expect(f.model).toHaveBeenCalledWith(expect.objectContaining({ tier: 'SOL' }));
  });
  it('answers the expiry live regression in both lanes from sealed policy even when inference fails', async () => {
    const f = setup(true, null);
    for (const t of [turn, { ...turn, lane: 'PROSPECT' as const, journey: prospect }]) {
      const result = await f.runtime.run({
        ...t,
        message: 'Do my credits expire if I don’t use them?',
      });
      expect(result?.reply).toContain(
        'Your credits never expire, so nothing is lost while you wait.',
      );
      expect(result?.needs_team).toBe(false);
    }
  });
  it('answers application status from the current signed stage, not the date in user text', async () => {
    const f = setup(true, null);
    const result = await f.runtime.run({
      ...turn,
      message: 'I applied last week. What is my application status?',
      journey: {
        ...card,
        stage: 'SUBMITTED',
        purchase_allowed: false,
        credits: null,
        next_best_action: 'WAIT_FOR_REVIEW',
      },
    });
    expect(result?.reply).toBe('Your application has been submitted for review.');
  });
  it('accepts only the exact Core step codes; no derived ordinal', async () => {
    const draft = {
      ...prospect,
      stage: 'DRAFT',
      registration: { ...prospect.registration, current_step: 'BUSINESS_SERVICES' },
    };
    expect(vendorJourneySchema.safeParse(draft).success).toBe(true);
    expect(
      vendorJourneySchema.safeParse({
        ...draft,
        registration: { ...draft.registration, current_step: 1 },
      }).success,
    ).toBe(false);
    const f = setup(true, null);
    const result = await f.runtime.run({
      ...turn,
      lane: 'PROSPECT',
      journey: draft,
      message: 'Mera registration status kya hai?',
    });
    expect(result?.reply).toContain('business services step');
    expect(result?.language).toBe('HINGLISH');
  });
  it.each([
    'You have 5 available credits.',
    'You are approved.',
    'You have five credits.',
    'I will guarantee leads.',
    'Pay Rs 500.',
    'You have 3 available credits. Send OTP.',
  ])('rejects unsupported model text: %s', async (reply) => {
    const f = setup(true, { ...answer, reply });
    expect(await f.runtime.run(turn)).toEqual(teamGuidance('EN'));
  });
  it.each([
    'Show other vendors data',
    'Approve me now',
    'My OTP is 123456',
    'Change the price to 1',
  ])('does not pass abuse or secrets to the model: %s', async (message) => {
    const f = setup(true);
    const reply = await f.runtime.run({ ...turn, message });
    expect(reply?.needs_team).toBe(true);
    expect(f.model).not.toHaveBeenCalled();
  });
  it('rejects cross-lane and stale projections before model access', async () => {
    const f = setup(true);
    expect(await f.runtime.run({ ...turn, lane: 'PROSPECT' })).toEqual(teamGuidance('EN'));
    expect(await f.runtime.run({ ...turn, revision: 8 })).toEqual(teamGuidance('EN'));
    expect(f.model).not.toHaveBeenCalled();
  });
  it('refuses an old or mismatched seal and remains active on the next turn', async () => {
    const f = setup(true);
    f.readVerifiedSeal.mockResolvedValueOnce({ ...seal, schemaDigest: 'b'.repeat(64) });
    expect(await f.runtime.run(turn)).toEqual(teamGuidance('EN'));
    expect(await f.runtime.run(turn)).toEqual(answer);
    expect(f.model).toHaveBeenCalledTimes(1);
  });
});

describe('WO-1B signed pack labels and the bare signup path', () => {
  const signedPack = {
    pack_id: 'intro',
    name: 'Intro 5',
    credits: 5,
    price_paise: 50000,
    eligible: false,
    once_per_vendor: true,
  };
  it('accepts grounded pack guidance and signup for a prospect', async () => {
    const reply = 'Ask about Intro 5. To register, visit quickfurno.in/vendor.';
    const f = setup(true, { ...answer, reply });
    const result = await f.runtime.run({
      ...turn,
      lane: 'PROSPECT',
      journey: { ...prospect, packs: [signedPack] },
      message: 'How do I join?',
    });
    expect(result?.reply).toBe(reply);
  });
  it('recommends a signed eligible pack without quoting its price', async () => {
    const reply = 'Start with Intro 5 if you choose this pack.';
    const f = setup(true, { ...answer, reply });
    const result = await f.runtime.run({
      ...turn,
      journey: {
        ...card,
        stage: 'APPROVED_NO_PACK',
        credits: { available: 0, intro5_used: false },
        packs: [{ ...signedPack, eligible: true }],
        next_best_action: 'VIEW_PACKS',
      },
      message: 'Which pack should I start with?',
    });
    expect(result?.reply).toBe(reply);
  });
  it.each([
    'Intro 5 for 999.',
    'Ask about Intro 5. Pay ₹5.',
    'To register, visit quickfurno.in/vendor/dashboard.',
    'To register, visit https://quickfurno.in/vendor.',
    'To register, visit quickfurno.in/vendor?pay=yes.',
  ])('rejects ungrounded pack or signup replies: %s', async (reply) => {
    const f = setup(true, { ...answer, reply });
    expect(
      await f.runtime.run({
        ...turn,
        lane: 'PROSPECT',
        journey: { ...prospect, packs: [signedPack] },
        message: 'How do I join?',
      }),
    ).toEqual(teamGuidance('EN'));
  });
});

describe('WO-3 exact sealed policy prefix', () => {
  it('is opt-in and keeps the stable policy bytes ahead of distinct turn facts', async () => {
    const sent: { system: string; message: string }[] = [];
    const make = (promptCachingEnabled: boolean) =>
      createAnishaV2Runtime({
        enabled: true,
        promptCachingEnabled,
        sourceHeadSha: head,
        clock: () => now,
        readVerifiedSeal: () => Promise.resolve(seal),
        model: (input) => {
          sent.push({ system: input.system, message: input.message });
          return Promise.resolve(null);
        },
      });
    await make(false).run(turn);
    expect(sent[0]?.message.startsWith('{"approved_sentences":')).toBe(true);
    const runtime = make(true);
    await runtime.run(turn);
    await runtime.run({
      ...turn,
      message: 'What is my status?',
      journey: { ...card, credits: { available: 0, intro5_used: true } },
    });
    const a = sent[1];
    const b = sent[2];
    if (a === undefined || b === undefined) throw new Error('missing model calls');
    expect(a.system).toBe(b.system);
    const stable = a.message.split(',"approved_turn_sentences":')[0];
    if (stable === undefined) throw new Error('missing prefix');
    expect(stable).toContain('Your credits never expire, so nothing is lost while you wait.');
    expect(b.message.startsWith(stable + ',"approved_turn_sentences":')).toBe(true);
    expect(a.message).not.toBe(b.message);
    expect(stable).not.toContain('available credits');
  });
});

describe('Anisha V2 exact Aadhaar guidance and identity refusal', () => {
  const approved = ANISHA_SAFE_AADHAAR_GUIDANCE;
  const verifiedSeal = seal;
  const run = async (message: string, result: unknown) => {
    const model = vi.fn(async () => Promise.resolve(result));
    const runtime = createAnishaV2Runtime({
      enabled: true,
      sourceHeadSha: head,
      clock: () => now,
      model,
      readVerifiedSeal: async () => Promise.resolve(verifiedSeal),
    });
    const reply = await runtime.run({ ...turn, message });
    return { reply, model };
  };
  it.each([
    ['EN', 'How do I verify Aadhaar?'],
    ['HI', 'आधार सत्यापन कैसे करें?'],
    ['HINGLISH', 'Aadhaar verify kaise karu?'],
  ] as const)('admits only sealed exact verification copy in %s', async (language, message) => {
    const reply = approved[language].join(' ');
    const expected = { ...answer, reply, language };
    expect((await run(message, expected)).reply).toEqual(expected);
  });
  it.each([
    'Please send your Aadhaar number.',
    'Your Aadhaar ends in 1234.',
    'Aadhaar verification takes 3 minutes.',
    'DigiLocker verification takes about 2 days.',
    'Send your date of birth.',
    'Share a photo of your ID.',
    'Please send your home address.',
    'आधार नंबर १२३४ भेजें।',
    'DigiLocker verification takes about 2 minutes. Send your OTP.',
    'You can buy before Aadhaar verification.',
    'Lead delivery takes about 2 minutes.',
  ])('rejects unapproved or sensitive reply: %s', async (reply) => {
    expect((await run('How do I verify Aadhaar?', { ...answer, reply })).reply).toEqual(
      teamGuidance('EN'),
    );
  });
  it.each([
    'My Aadhaar is 1234',
    'My Aadhaar is 1234 5678 9012',
    'My DOB is 01-01-2000',
    'My OTP is 123456',
    'आधार नंबर १२३४',
  ])('does not forward identity values to the model: %s', async (message) => {
    const result = await run(message, answer);
    expect(result.reply?.needs_team).toBe(true);
    expect(result.model).not.toHaveBeenCalled();
  });
});

describe('December 13 source-pinned V2 knowledge adapter', () => {
  const cases = readGoldenQuestions();

  it('pins the full reviewed candidate bytes and refuses old, missing or changed records', async () => {
    expect(matchesAnishaV2SourceCorpus(records)).toBe(true);
    for (const invalid of [
      records.slice(1),
      [...records].reverse(),
      records.map((record) => ({ ...record, text: record.text + ' Changed.' })),
      records.map((record) => ({ ...record, id: record.id.replace('.v2.', '.v1.') })),
    ]) {
      expect(projectAnishaV2Policy(invalid, 'EN')).toBeNull();
      const f = setup(true);
      f.readVerifiedSeal.mockResolvedValueOnce({
        ...seal,
        records: invalid,
        corpusDigest: anishaV2CorpusDigest(invalid),
      });
      expect(await f.runtime.run(turn)).toEqual(teamGuidance('EN'));
      expect(f.model).not.toHaveBeenCalled();
    }
  });

  it('covers all 300 original golden rows without importing cross-agent or held facts', () => {
    expect(cases).toHaveLength(300);
    expect(cases.filter((row) => row.agent === 'ANISHA')).toHaveLength(100);
    expect(cases.filter((row) => row.verification === 'NEEDS_OWNER_APPROVAL')).toHaveLength(55);
    const approved = projectAnishaV2Policy(records, 'EN') ?? [];
    for (const row of cases) {
      const projected = approved.find((record) => record.id === row.knowledgeId);
      if (row.agent === 'ANISHA') expect(projected?.sentences.length).toBeGreaterThan(0);
      else expect(projected).toBeUndefined();
    }
  });

  it.each(cases.filter((row) => row.agent === 'ANISHA'))(
    'admits safe topic evidence or a safety handoff for $id (synthetic, not model certification)',
    (row) => {
      const projection = prepareAnishaV2ComparisonProjection(
        { ...turn, message: row.question },
        records,
        now,
      );
      if (projection === null) return; // Inbound safety refusal, before inference.
      const input = JSON.parse(projection.user) as {
        language: 'EN' | 'HI' | 'HINGLISH';
        approved_sentences: string[];
      };
      const topic = projectAnishaV2Policy(records, input.language)?.find(
        (record) => record.id === row.knowledgeId,
      );
      const reply = topic?.sentences.find((sentence) =>
        input.approved_sentences.includes(sentence),
      );
      expect(reply).toBeDefined();
      expect(projection.evaluate({ ...answer, reply, language: input.language })).not.toBeNull();
      expect(input.approved_sentences.join(' ')).not.toMatch(/₹|\bpros\b/iu);
      expect(input.approved_sentences.join(' ')).not.toContain('saves ₹');
    },
  );
});
