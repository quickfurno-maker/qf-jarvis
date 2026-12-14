import { mkdtemp, readFile, readdir, rm, stat, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

import { createFileDurableTurnSpool } from '../durable-turn-spool.js';
import { parseWhatsAppTurn, type WhatsAppTurnV1 } from '../whatsapp-turn-protocol.js';

const roots: string[] = [];
afterEach(async () => {
  await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
});

async function spoolRoot(): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), 'qfj-turn-spool-'));
  roots.push(root);
  return root;
}

function turn(over: Partial<WhatsAppTurnV1> = {}): WhatsAppTurnV1 {
  return {
    protocol: 'qfj.whatsapp.turn',
    version: 1,
    caller: 'quickfurno-core',
    audience: 'qf-jarvis',
    requestId: '11111111-1111-4111-8111-111111111111',
    issuedAt: '2026-09-18T12:00:00.000Z',
    conversationId: '22222222-2222-4222-8222-222222222222',
    conversationRevision: 4,
    inboundMessageId: '33333333-3333-4333-8333-333333333333',
    receivedAt: '2026-09-18T12:00:00.000Z',
    assignedActor: 'RIYA',
    subjectType: 'client',
    normalizedText: 'sensitive customer sentence',
    ...over,
  };
}
describe('durable WhatsApp turn spool', () => {
  it('persists signed client lead and rejects replacement on replay', async () => {
    const spool = await createFileDurableTurnSpool(await spoolRoot());
    const lead = '66666666-6666-4666-8666-666666666666';
    const at = '2026-09-18T12:00:01.000Z';
    const item = turn({ clientLeadId: lead });
    expect((await spool.accept(item, at)).outcome).toBe('accepted');
    expect((await spool.accept(item, at)).outcome).toBe('replay');
    expect(
      (await spool.accept(turn({ clientLeadId: '77777777-7777-4777-8777-777777777777' }), at))
        .outcome,
    ).toBe('conflict');
    expect((await spool.claimNext())?.clientLeadId).toBe(lead);
  });

  it('fsync-backed record contains only opaque turn references and routing facts', async () => {
    const root = await spoolRoot();
    const spool = await createFileDurableTurnSpool(root);
    const result = await spool.accept(turn(), '2026-09-18T12:00:01.000Z');
    expect(result.outcome).toBe('accepted');
    const files = await readdir(join(root, 'pending'));
    expect(files).toEqual(['33333333-3333-4333-8333-333333333333.json']);
    const pendingFile = files[0];
    if (pendingFile === undefined) throw new Error('pending fixture missing');
    const raw = await readFile(join(root, 'pending', pendingFile), 'utf8');
    expect(raw).not.toContain('sensitive customer sentence');
    expect(raw).not.toContain('normalizedText');
    expect(JSON.parse(raw)).toMatchObject({
      requestId: '11111111-1111-4111-8111-111111111111',
      assignedActor: 'RIYA',
      subjectType: 'client',
    });
  });

  it.skipIf(process.platform === 'win32')(
    'creates shared-group directories and records despite a restrictive process umask',
    async () => {
      const root = await spoolRoot();
      const priorUmask = process.umask(0o022);
      try {
        const spool = await createFileDurableTurnSpool(root);
        for (const name of ['pending', 'processing', 'completed', 'failed']) {
          expect((await stat(join(root, name))).mode & 0o777).toBe(0o770);
        }
        await spool.accept(turn(), '2026-09-18T12:00:01.000Z');
        expect(
          (await stat(join(root, 'pending', '33333333-3333-4333-8333-333333333333.json'))).mode &
            0o777,
        ).toBe(0o660);
      } finally {
        process.umask(priorUmask);
      }
    },
  );

  it('converges a duplicate logical turn and rejects changed identity', async () => {
    const root = await spoolRoot();
    const spool = await createFileDurableTurnSpool(root);
    expect((await spool.accept(turn(), '2026-09-18T12:00:01.000Z')).outcome).toBe('accepted');
    expect((await spool.accept(turn(), '2026-09-18T12:00:01.500Z')).outcome).toBe('replay');
    expect(
      (
        await spool.accept(
          turn({ requestId: '44444444-4444-4444-8444-444444444444' }),
          '2026-09-18T12:00:02.000Z',
        )
      ).outcome,
    ).toBe('duplicate');
    expect(
      (await spool.accept(turn({ conversationRevision: 5 }), '2026-09-18T12:00:03.000Z')).outcome,
    ).toBe('conflict');
  });

  it('keeps legacy durable records readable and treats a new request id as a duplicate', async () => {
    const root = await spoolRoot();
    const spool = await createFileDurableTurnSpool(root);
    await writeFile(
      join(root, 'pending', '33333333-3333-4333-8333-333333333333.json'),
      JSON.stringify({
        version: 1,
        conversationId: '22222222-2222-4222-8222-222222222222',
        conversationRevision: 4,
        inboundMessageId: '33333333-3333-4333-8333-333333333333',
        receivedAt: '2026-09-18T12:00:00.000Z',
        assignedActor: 'RIYA',
        subjectType: 'client',
        acceptedAt: '2026-09-18T12:00:01.000Z',
      }),
      'utf8',
    );
    expect(
      (
        await spool.accept(
          turn({ requestId: '44444444-4444-4444-8444-444444444444' }),
          '2026-09-18T12:00:02.000Z',
        )
      ).outcome,
    ).toBe('duplicate');
  });

  it('persists bounded W3C trace context across a durable file claim', async () => {
    const root = await spoolRoot();
    const spool = await createFileDurableTurnSpool(root);
    const traceparent = '00-0123456789abcdef0123456789abcdef-0123456789abcdef-01';
    const tracestate = 'qf=s:1';
    await spool.accept(turn(), '2026-09-18T12:00:01.000Z', { traceparent, tracestate });
    const claimed = await spool.claimNext();
    expect(claimed?.traceparent).toBe(traceparent);
    expect(claimed?.tracestate).toBe(tracestate);
    await expect(
      spool.accept(
        turn({
          requestId: '44444444-4444-4444-8444-444444444444',
          inboundMessageId: '55555555-5555-4555-8555-555555555555',
        }),
        '2026-09-18T12:00:02.000Z',
        { traceparent: '00-00000000000000000000000000000000-0123456789abcdef-01' },
      ),
    ).rejects.toThrow('turn_spool_trace_context_invalid');
  });

  it('atomically claims, releases, completes, and retains completion identity', async () => {
    const root = await spoolRoot();
    const spool = await createFileDurableTurnSpool(root);
    await spool.accept(turn(), '2026-09-18T12:00:01.000Z');
    expect((await spool.claimNext())?.inboundMessageId).toBe(turn().inboundMessageId);
    await spool.release(turn().inboundMessageId);
    expect((await spool.claimNext())?.inboundMessageId).toBe(turn().inboundMessageId);
    await spool.complete(turn().inboundMessageId);
    expect(await readdir(join(root, 'completed'))).toEqual([
      '33333333-3333-4333-8333-333333333333.json',
    ]);
    expect(
      (
        await spool.accept(
          turn({ requestId: '44444444-4444-4444-8444-444444444444' }),
          '2026-09-18T12:00:10.000Z',
        )
      ).outcome,
    ).toBe('duplicate');
  });
  it('recovers a stale processing claim without losing the turn', async () => {
    const root = await spoolRoot();
    const spool = await createFileDurableTurnSpool(root);
    await spool.accept(turn(), '2026-09-18T12:00:01.000Z');
    await spool.claimNext();
    const processing = join(root, 'processing', '33333333-3333-4333-8333-333333333333.json');
    const old = new Date('2026-09-18T11:00:00.000Z');
    await utimes(processing, old, old);
    expect(await spool.recoverStale(60_000, Date.parse('2026-09-18T12:00:00.000Z'))).toBe(1);
    expect((await spool.claimNext())?.inboundMessageId).toBe(turn().inboundMessageId);
  });

  it('selectively claims an agent lane while excluding an active conversation', async () => {
    const root = await spoolRoot();
    const spool = await createFileDurableTurnSpool(root);
    const activeConversation = '22222222-2222-4222-8222-222222222222';
    const otherConversation = '55555555-5555-4555-8555-555555555555';
    await spool.accept(turn(), '2026-09-18T12:00:01.000Z');
    await spool.accept(
      turn({
        requestId: '66666666-6666-4666-8666-666666666666',
        conversationId: otherConversation,
        inboundMessageId: '77777777-7777-4777-8777-777777777777',
        assignedActor: 'ANISHA',
        subjectType: 'vendor',
      }),
      '2026-09-18T12:00:02.000Z',
    );
    await spool.accept(
      turn({
        requestId: '88888888-8888-4888-8888-888888888888',
        conversationId: '99999999-9999-4999-8999-999999999999',
        inboundMessageId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
        assignedActor: 'RIYA',
      }),
      '2026-09-18T12:00:03.000Z',
    );

    const claimed = await spool.claimNext({
      allowedActors: ['RIYA'],
      excludedConversationIds: [activeConversation],
    });
    expect(claimed?.assignedActor).toBe('RIYA');
    expect(claimed?.conversationId).toBe('99999999-9999-4999-8999-999999999999');

    const anisha = await spool.claimNext({ allowedActors: ['ANISHA'] });
    expect(anisha?.conversationId).toBe(otherConversation);
  });
});

it('reports only aggregate spool counts and oldest pending age', async () => {
  const root = await spoolRoot();
  const spool = await createFileDurableTurnSpool(root);
  await spool.accept(turn(), '2026-09-18T12:00:01.000Z');
  const pending = join(root, 'pending', '33333333-3333-4333-8333-333333333333.json');
  const old = new Date('2026-09-18T11:59:00.000Z');
  await utimes(pending, old, old);

  const snapshot = await spool.snapshot(Date.parse('2026-09-18T12:00:00.000Z'));
  expect(snapshot).toEqual({
    pending: 1,
    processing: 0,
    completed: 0,
    failed: 0,
    oldestPendingAgeMs: 60_000,
  });
  expect(JSON.stringify(snapshot)).not.toContain(turn().conversationId);
  expect(JSON.stringify(snapshot)).not.toContain(turn().inboundMessageId);
});

describe('Core WO-AD1 signed admission shape', () => {
  it('accepts the literal Anisha flag without trusting it as material authority', async () => {
    const body = turn({ assignedActor: 'ANISHA', subjectType: 'vendor', ad_entry: true });
    expect(parseWhatsAppTurn(body)).toMatchObject({ ad_entry: true });
    expect(parseWhatsAppTurn({ ...body, ad_entry: false })).toBeNull();
    expect(parseWhatsAppTurn({ ...body, ad_entry: 'true' })).toBeNull();
    expect(parseWhatsAppTurn({ ...body, assignedActor: 'RIYA', subjectType: 'client' })).toBeNull();
    expect(parseWhatsAppTurn({ ...body, referral: { sourceId: 'ad-123' } })).toBeNull();
    const spool = await createFileDurableTurnSpool(await spoolRoot());
    expect((await spool.accept(body, '2026-09-18T12:00:01.000Z')).outcome).toBe('accepted');
    expect(await spool.claimNext()).not.toHaveProperty('ad_entry');
  });
});
