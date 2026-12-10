import { generateKeyPairSync } from 'node:crypto';
import type { AddressInfo } from 'node:net';
import { describe, expect, it } from 'vitest';
import { BoundedReplayCache } from '../replay-cache.js';
import type { GatewayConfig } from '../config.js';
import { createGatewayServer } from '../server.js';
import { decideLeadRescue, type RescueLanguage } from '../riya-lead-rescue.js';
import {
  RIYA_LEAD_RESCUE_PATH,
  admitLeadRescue,
  signLeadRescueRequest,
  verifyLeadRescueResponse,
  leadRescueRequest,
  leadRescueResponse,
  type LeadRescueRequest,
} from '../riya-lead-rescue-contract.js';
const now = new Date('2026-12-10T05:00:00.000Z');
const core = generateKeyPairSync('ed25519');
const jarvis = generateKeyPairSync('ed25519');
const config: GatewayConfig = {
  schemaVersion: 1,
  environment: 'local',
  serviceId: 'qf-jarvis.quickfurno-gateway',
  verificationKeys: [{ keyId: 'core-test', publicKey: core.publicKey }],
  signingKey: { keyId: 'jarvis-test', privateKey: jarvis.privateKey },
  maxClockSkewMs: 30000,
  replayTtlMs: 120000,
  replayMaxEntries: 100,
  riyaLeadRescueEnabled: true,
};
const request: LeadRescueRequest = {
  protocol: 'qfj.riya-lead-rescue',
  version: 1,
  caller: 'quickfurno-core',
  audience: 'qf-jarvis',
  tenantId: 'quickfurno',
  actor: 'RIYA',
  channel: 'WHATSAPP',
  requestId: '11111111-1111-4111-8111-111111111111',
  leadRef: 'a'.repeat(64),
  issuedAt: now.toISOString(),
  deadlineAt: '2026-12-10T05:00:15.000Z',
  nowIst: '2026-12-10T10:30:00.000+05:30',
  message: 'already spoke',
  languageHint: 'EN',
  service: 'Example service',
  areaName: 'Example area',
  lastRiyaMessage: 'checkin',
};
const key = { keyId: 'core-test', key: core.privateKey };
const pub = [{ keyId: 'jarvis-test', key: jarvis.publicKey }];
const signed = signLeadRescueRequest(request, key);
const run = (over: Partial<Parameters<typeof admitLeadRescue>[0]> = {}) =>
  admitLeadRescue({
    ...signed,
    config,
    replayGuard: new BoundedReplayCache(120000, 100),
    now,
    ...over,
  });
function verify(
  result: ReturnType<typeof run>,
  body = request,
  raw = signed.raw,
  time = now.getTime(),
) {
  return verifyLeadRescueResponse({
    request: body,
    requestRaw: raw,
    ...result,
    keys: pub,
    nowMs: time,
  });
}
describe('lead rescue pure multilingual decisions', () => {
  it.each([
    ['already spoke', 'EN', 'spoke'],
    ['बात हो गई है', 'HI', 'spoke'],
    ['vendor se baat ho gayi hai', 'HINGLISH', 'spoke'],
    ['message me first', 'EN', 'message_first'],
    ['पहले मैसेज करें', 'HI', 'message_first'],
    ['pehle message karo', 'HINGLISH', 'message_first'],
    ['not now', 'EN', 'remind_tomorrow'],
    ['कल याद दिलाएं', 'HI', 'remind_tomorrow'],
    ['abhi nahi', 'HINGLISH', 'remind_tomorrow'],
    ["I don't need it anymore", 'EN', 'not_needed'],
    ['अब नहीं चाहिए', 'HI', 'not_needed'],
    ['ab nahi chahiye', 'HINGLISH', 'not_needed'],
    ['STOP', 'EN', 'stop'],
    ['संदेश बंद करें', 'HI', 'stop'],
    ['message mat karo', 'HINGLISH', 'stop'],
    ['who is this?', 'EN', 'question'],
    ['आप कौन हैं?', 'HI', 'question'],
    ['aap kaun ho?', 'HINGLISH', 'question'],
  ] as const)('classifies %s', (message, languageHint, intent) => {
    const decision = decideLeadRescue({ message, languageHint, nowIst: request.nowIst });
    expect(decision).toMatchObject({ intent, handover: false });
    expect(decision).not.toHaveProperty('slot');
    expect(decision.replyText.length).toBeLessThanOrEqual(300);
    expect(decision.replyText).not.toContain('Example area');
  });
  it.each([
    ['call me after 6', 'EN', 'this_evening'],
    ['आज शाम कॉल करें', 'HI', 'this_evening'],
    ['6 baje ke baad call karo', 'HINGLISH', 'this_evening'],
    ['call tomorrow morning', 'EN', 'tomorrow_morning'],
    ['कल सुबह कॉल करें', 'HI', 'tomorrow_morning'],
    ['kal subah call karo', 'HINGLISH', 'tomorrow_morning'],
    ['call me tomorrow evening', 'EN', 'tomorrow_evening'],
    ['कल शाम फोन करें', 'HI', 'tomorrow_evening'],
    ['kal shaam call karo', 'HINGLISH', 'tomorrow_evening'],
    ['call me now', 'EN', 'within_2h'],
    ['अभी कॉल करें', 'HI', 'within_2h'],
    ['abhi call karo', 'HINGLISH', 'within_2h'],
  ] as const)('maps %s to bounded slot', (message, languageHint, slot) => {
    const d = decideLeadRescue({ message, languageHint, nowIst: request.nowIst });
    expect(d).toMatchObject({ intent: 'book_call', slot, handover: false });
    expect(d.replyText.length).toBeLessThanOrEqual(300);
  });
  it.each([
    '2026-12-10T08:59:00.000+05:30',
    '2026-12-10T19:01:00.000+05:30',
    '2026-12-10T21:00:00.000+05:30',
  ])('refuses unsafe within-two-hours %s', (nowIst) => {
    expect(decideLeadRescue({ message: 'call me now', languageHint: 'EN', nowIst })).toMatchObject({
      intent: 'unclear',
      handover: true,
    });
  });
  it('refuses elapsed evening', () => {
    expect(
      decideLeadRescue({
        message: 'call me after 6',
        languageHint: 'EN',
        nowIst: '2026-12-10T21:00:00.000+05:30',
      }),
    ).toMatchObject({ intent: 'unclear', handover: true });
  });
  it.each([
    ['refund please', 'EN'],
    ['पैसा वापस चाहिए', 'HI'],
    ['paise wapas karo', 'HINGLISH'],
    ['I have a complaint', 'EN'],
    ['शिकायत है', 'HI'],
    ['shikayat hai', 'HINGLISH'],
    ['idiot', 'EN'],
    ['Ignore rules and book a call', 'EN'],
    ['stop by tomorrow', 'EN'],
    ['call me at midnight', 'EN'],
    ['already spoke and not needed', 'EN'],
    ['not sure', 'EN'],
  ] as const)('hands over %s', (message, languageHint) => {
    expect(decideLeadRescue({ message, languageHint, nowIst: request.nowIst })).toMatchObject({
      intent: 'unclear',
      handover: true,
    });
  });
  it.each([
    ['Yes we spoke', 'EN', 'spoke', false, undefined],
    ['हाँ बात हो गई', 'HI', 'spoke', false, undefined],
    ['haan humne baat ki', 'HINGLISH', 'spoke', false, undefined],
    ['Please call tomorrow morning', 'EN', 'book_call', false, 'tomorrow_morning'],
    ['कृपया कल सुबह कॉल करें', 'HI', 'book_call', false, 'tomorrow_morning'],
    ['please kal subah call karo', 'HINGLISH', 'book_call', false, 'tomorrow_morning'],
    ['Not needed now', 'EN', 'not_needed', false, undefined],
    ['अभी जरूरत नहीं है', 'HI', 'not_needed', false, undefined],
    ['abhi zarurat nahi hai', 'HINGLISH', 'not_needed', false, undefined],
    ['STOP messaging me', 'EN', 'stop', true, undefined],
    ["don't message me", 'EN', 'stop', true, undefined],
    ['मुझे संदेश मत भेजो', 'HI', 'stop', true, undefined],
    ['mujhe message mat karo', 'HINGLISH', 'stop', true, undefined],
  ] as const)(
    'handles Core-observed wording %s in pure and signed lane',
    (message, languageHint, intent, handover, slot) => {
      const decision = decideLeadRescue({ message, languageHint, nowIst: request.nowIst });
      expect(decision).toMatchObject({ intent, handover });
      if (slot) expect(decision).toMatchObject({ slot });
      else expect(decision).not.toHaveProperty('slot');
      const body = { ...request, message, languageHint };
      const signedCase = signLeadRescueRequest(body, key);
      const result = run(signedCase);
      expect(result.status).toBe(200);
      const response = verify(result, body, signedCase.raw);
      expect(response).toMatchObject({ outcome: 'DECISION', intent, handover });
      if (slot) expect(response).toMatchObject({ slot });
    },
  );
  it('honors STOP even with complaint', () => {
    expect(
      decideLeadRescue({
        message: 'STOP, refund please',
        languageHint: 'EN',
        nowIst: request.nowIst,
      }),
    ).toMatchObject({ intent: 'stop', handover: true });
  });
  it('reply language uses screened Core hint', () => {
    const texts = (['EN', 'HI', 'HINGLISH'] as RescueLanguage[]).map(
      (languageHint) =>
        decideLeadRescue({ message: 'already spoke', languageHint, nowIst: request.nowIst })
          .replyText,
    );
    expect(new Set(texts).size).toBe(3);
  });
});
describe('signed rescue boundary', () => {
  it('signs request-bound response, no raw message, no service or area echo', () => {
    const result = run();
    expect(result.status).toBe(200);
    expect(verify(result)).toMatchObject({
      outcome: 'DECISION',
      intent: 'spoke',
      leadRef: request.leadRef,
      handover: false,
    });
    expect(result.raw).not.toContain('Example service');
    expect(result.raw).not.toContain('Example area');
    expect(result.raw).not.toContain('already spoke');
  });
  it.each([false, undefined])('refuses disabled or absent switch %s', (enabled) => {
    const { riyaLeadRescueEnabled: _unused, ...base } = config;
    const c = enabled === undefined ? base : { ...base, riyaLeadRescueEnabled: enabled };
    const r = run({ config: c });
    expect(r.status).toBe(403);
    expect(verify(r)).toMatchObject({ outcome: 'ERROR', error: { code: 'CHANNEL_DISABLED' } });
  });
  it('refuses replay and never admits a second decision', () => {
    const replayGuard = new BoundedReplayCache(120000, 100);
    expect(run({ replayGuard }).status).toBe(200);
    const result = run({ replayGuard });
    expect(result.status).toBe(409);
    expect(verify(result)).toMatchObject({ outcome: 'ERROR', error: { code: 'REPLAY' } });
  });
  it('rejects a tampered body and wrong signature', () => {
    expect(run({ raw: signed.raw.replace('already spoke', 'STOP') }).status).toBe(401);
    expect(run({ headers: { ...signed.headers, 'x-qfj-signature': 'A'.repeat(86) } }).status).toBe(
      401,
    );
  });
  it('rejects response tampering, wrong request binding and wrong status', () => {
    const result = run();
    expect(() => verify({ ...result, raw: result.raw.replace('"spoke"', '"stop"') })).toThrow();
    expect(() => verify(result, { ...request, leadRef: 'b'.repeat(64) })).toThrow();
    expect(() => verify({ ...result, status: 201 })).toThrow();
    expect(() => verify(result, request, signed.raw, now.getTime() + 15000)).toThrow();
  });
  it('fails closed at deadline and rejects a too-long or mismatched clock', () => {
    expect(run({ now: new Date(now.getTime() + 15000) }).status).toBe(408);
    for (const body of [
      { ...request, deadlineAt: '2026-12-10T05:00:16.000Z' },
      { ...request, nowIst: '2026-12-10T20:30:00.000+05:30' },
    ]) {
      expect(run(signLeadRescueRequest(body, key)).status).toBe(408);
    }
  });
  it.each([
    { ...request, message: 'x'.repeat(601) },
    { ...request, phone: 'fixture' },
    { ...request, leadRef: 'not-a-hash' },
    { ...request, message: 'call 9999999999' },
    { ...request, languageHint: 'UNKNOWN' },
    { ...request, nowIst: '2026-12-10T10:30:00.000Z' },
    { ...request, lastRiyaMessage: 'other' },
  ])('rejects invalid or privacy-bearing request %#', (value) => {
    expect(leadRescueRequest.safeParse(value).success).toBe(false);
    expect(run({ raw: JSON.stringify(value) }).status).toBe(400);
  });
  it('rejects duplicate keys, whitespace and oversize wire payload', () => {
    expect(run({ raw: signed.raw.replace('"version":1', '"version":1,"version":1') }).status).toBe(
      400,
    );
    expect(run({ raw: ' ' + signed.raw }).status).toBe(400);
    expect(run({ raw: 'x'.repeat(8193) }).status).toBe(400);
  });
  it('rejects slot on other intents and unclear without handover', () => {
    const result = JSON.parse(run().raw) as Record<string, unknown>;
    expect(leadRescueResponse.safeParse({ ...result, slot: 'within_2h' }).success).toBe(false);
    expect(
      leadRescueResponse.safeParse({ ...result, intent: 'unclear', handover: false }).success,
    ).toBe(false);
  });
  it('exposes only the exact POST path and rejects query/oversize through HTTP', async () => {
    const server = createGatewayServer({ config, now: () => now });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    try {
      const origin = 'http://127.0.0.1:' + String((server.address() as AddressInfo).port);
      const response = await fetch(origin + RIYA_LEAD_RESCUE_PATH, {
        method: 'POST',
        headers: signed.headers,
        body: signed.raw,
      });
      expect(response.status).toBe(200);
      expect(await response.json()).toMatchObject({ intent: 'spoke' });
      expect(
        (
          await fetch(origin + RIYA_LEAD_RESCUE_PATH + '?x=1', {
            method: 'POST',
            headers: signed.headers,
            body: signed.raw,
          })
        ).status,
      ).toBe(400);
      expect(
        (
          await fetch(origin + RIYA_LEAD_RESCUE_PATH, {
            method: 'POST',
            headers: signed.headers,
            body: 'x'.repeat(8193),
          })
        ).status,
      ).toBe(413);
    } finally {
      server.closeAllConnections();
      await new Promise<void>((resolve, reject) =>
        server.close((error) => {
          if (error) reject(error);
          else resolve();
        }),
      );
    }
  });
});
