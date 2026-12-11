import { describe, expect, it } from 'vitest';
import {
  AAROHI_OUTREACH_ACCOUNT_ALIAS,
  AAROHI_OUTREACH_DEFAULT_ENABLED,
  createAarohiOutreachLane,
} from '../aarohi-phase2/outreach-lane.js';

const now = Date.parse('2026-12-11T09:00:00.000Z');
const identity = {
  accountAlias: AAROHI_OUTREACH_ACCOUNT_ALIAS,
  actor: 'AAROHI',
  registered: true,
  wabaId: '100001',
  phoneNumberId: '200001',
};
const pin = {
  agent: 'AAROHI',
  revision: 'knowledge.quickfurno.aarohi.owner.v1.20261211',
  corpusSha256: '3c9820753181208052eb60f5d403ef16fc9c5d955a60333971cc79c105d80797',
  sealSha256: 'a'.repeat(64),
  sourceHeadSha: 'a'.repeat(40),
};
const config = {
  enabled: true,
  identity,
  knowledge: pin,
  anishaIdentity: { wabaId: '100002', phoneNumberId: '200002' },
  riyaIdentity: { wabaId: '100003', phoneNumberId: '200003' },
};
const turn = {
  schema: 'qfj.aarohi-outreach-turn.v1',
  tenant: 'quickfurno',
  actor: 'AAROHI',
  channel: 'WHATSAPP',
  prospectRef: 'fixture-prospect',
  conversationRef: 'fixture-conversation',
  turnRef: 'fixture-turn',
  revision: 1,
  observedAt: new Date(now).toISOString(),
  expiresAt: new Date(now + 20000).toISOString(),
  sender: identity,
  eligibility: {
    prospectRef: 'fixture-prospect',
    coreLookupRef: 'fixture-lookup',
    status: 'NOT_REGISTERED',
  },
  consent: { status: 'OPTED_IN', consentRef: 'fixture-consent' },
  suppressed: false,
  manualTakeover: false,
  coreAuthorized: true,
  firstContact: true,
  customerWindowOpen: false,
  frequency: { allowed: true, daily: { limit: 2, used: 0 }, rolling: { limit: 4, used: 1 } },
  intent: 'FIRST_CONTACT',
  inboundText: null,
  template: {
    templateRef: 'fixture-template',
    approval: 'APPROVED',
    category: 'MARKETING',
    language: 'EN',
    wabaId: identity.wabaId,
    phoneNumberId: identity.phoneNumberId,
  },
};
function run(patch: Record<string, unknown> = {}, at = now, knowledge: unknown = pin) {
  return createAarohiOutreachLane(config).plan({
    verifiedCoreTurn: { ...turn, ...patch },
    verifiedKnowledgePin: knowledge,
    now: at,
  });
}
describe('WO-6 dedicated acquisition lane — default off, proposals only', () => {
  it('is independently default off without a dedicated identity or seal', () => {
    expect(AAROHI_OUTREACH_DEFAULT_ENABLED).toBe(false);
    expect(
      createAarohiOutreachLane().plan({ verifiedCoreTurn: turn, verifiedKnowledgePin: pin, now }),
    ).toEqual({ outcome: 'REFUSED', reason: 'OFF' });
    expect(() => createAarohiOutreachLane({ enabled: true })).toThrow();
  });
  it.each([
    { ...identity, wabaId: config.anishaIdentity.wabaId },
    { ...identity, phoneNumberId: config.anishaIdentity.phoneNumberId },
    { ...identity, wabaId: config.riyaIdentity.wabaId },
    { ...identity, phoneNumberId: config.riyaIdentity.phoneNumberId },
    { ...identity, registered: false },
    { ...identity, accountAlias: 'anisha' },
  ])('refuses shared, unregistered or wrong sender configuration', (sender) => {
    expect(() => createAarohiOutreachLane({ ...config, identity: sender })).toThrow();
  });
  it('proposes an approved marketing template only, not delivery or message text', () => {
    const p = run();
    expect(p).toMatchObject({
      outcome: 'PROPOSAL',
      kind: 'REQUEST_MARKETING_TEMPLATE',
      accountAlias: AAROHI_OUTREACH_ACCOUNT_ALIAS,
      templateRef: turn.template.templateRef,
    });
    expect(p).toEqual(run());
    expect(run({ turnRef: 'second-turn' })).not.toEqual(p);
    expect(JSON.stringify(p)).not.toContain('inboundText');
    expect(JSON.stringify(p)).not.toContain('price');
  });
  it.each([
    { sender: { ...identity, phoneNumberId: config.anishaIdentity.phoneNumberId } },
    { sender: { ...identity, wabaId: config.anishaIdentity.wabaId } },
    { actor: 'ANISHA' },
    { channel: 'VENDOR_DASHBOARD' },
    { template: { ...turn.template, approval: 'PENDING' } },
    { template: { ...turn.template, category: 'UTILITY' } },
    { template: { ...turn.template, wabaId: config.anishaIdentity.wabaId } },
    { template: null },
    { intent: 'FOLLOWUP' },
    { inboundText: 'synthetic inbound' },
    { suppressed: true },
    { consent: { status: 'NOT_OPTED_IN', consentRef: null } },
    { consent: { status: 'OPTED_IN', consentRef: null } },
    { consent: { status: 'REVOKED', consentRef: 'fixture-consent' } },
    { eligibility: { ...turn.eligibility, status: 'REGISTERED' } },
    { eligibility: { ...turn.eligibility, status: 'UNKNOWN' } },
    { eligibility: { ...turn.eligibility, status: 'PREVIOUSLY_CONTACTED' } },
    { eligibility: { ...turn.eligibility, prospectRef: 'wrong-prospect' } },
    { coreAuthorized: false },
    { manualTakeover: true },
    { frequency: { ...turn.frequency, allowed: false } },
    { frequency: { ...turn.frequency, daily: { used: 2, limit: 2 } } },
    { frequency: { ...turn.frequency, rolling: { used: 4, limit: 4 } } },
    { expiresAt: new Date(now).toISOString() },
    { observedAt: new Date(now - 31000).toISOString() },
  ])('refuses invalid authority, identity, consent, time or cap: %j', (patch) => {
    expect(run(patch).outcome).toBe('REFUSED');
  });
  it('requires independently verified own-agent knowledge pin', () => {
    expect(run({}, now, null)).toEqual({ outcome: 'REFUSED', reason: 'KNOWLEDGE' });
    expect(run({}, now, { ...pin, agent: 'ANISHA' })).toEqual({
      outcome: 'REFUSED',
      reason: 'KNOWLEDGE',
    });
    expect(run({}, now, { ...pin, corpusSha256: 'b'.repeat(64) })).toEqual({
      outcome: 'REFUSED',
      reason: 'KNOWLEDGE',
    });
  });
  it.each([
    ['2026-12-11T03:29:59.000Z', false],
    ['2026-12-11T03:30:00.000Z', true],
    ['2026-12-11T15:29:59.000Z', true],
    ['2026-12-11T15:30:00.000Z', false],
  ])('enforces 09:00 inclusive to 21:00 exclusive IST: %s', (timestamp, allowed) => {
    const at = Date.parse(timestamp);
    expect(
      run({ observedAt: timestamp, expiresAt: new Date(at + 20000).toISOString() }, at).outcome,
    ).toBe(allowed ? 'PROPOSAL' : 'REFUSED');
  });
  it.each(['STOP', 'unsubscribe', 'Stop!', 'band karo', 'बंद करो'])(
    'prioritizes opt-out without any contact proposal: %s',
    (inboundText) => {
      const at = Date.parse('2026-12-11T18:00:00.000Z');
      const p = run(
        {
          firstContact: false,
          intent: 'FOLLOWUP',
          inboundText,
          observedAt: new Date(at).toISOString(),
          expiresAt: new Date(at + 20000).toISOString(),
          suppressed: true,
          consent: { status: 'REVOKED', consentRef: null },
          frequency: { ...turn.frequency, allowed: false },
          manualTakeover: true,
        },
        at,
        null,
      );
      expect(p).toMatchObject({ outcome: 'PROPOSAL', kind: 'RECORD_OPTOUT' });
      expect(JSON.stringify(p)).not.toContain(inboundText);
    },
  );
  it('hands interested prospects to Core/Anisha without building a registration link', () => {
    const p = run({
      firstContact: false,
      intent: 'INTERESTED',
      inboundText: 'I am interested',
      template: null,
      customerWindowOpen: true,
    });
    expect(p).toMatchObject({ outcome: 'PROPOSAL', kind: 'REQUEST_REGISTRATION_HANDOFF' });
    expect(JSON.stringify(p)).not.toContain('quickfurno.in');
  });
  it('uses only the existing sealed route for allowed followups, never a provider or sender fallback', () => {
    const patch = {
      firstContact: false,
      intent: 'FOLLOWUP',
      inboundText: 'What does QuickFurno do?',
      template: null,
    };
    expect(run(patch)).toEqual({ outcome: 'REFUSED', reason: 'CUSTOMER_WINDOW' });
    expect(run({ ...patch, customerWindowOpen: true })).toMatchObject({
      outcome: 'PROPOSAL',
      kind: 'REQUEST_SEALED_REPLY',
      route: 'EXISTING_SEALED_LUNA_SOL',
    });
  });
});
