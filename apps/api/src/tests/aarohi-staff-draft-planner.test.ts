import { createHash, generateKeyPairSync, sign } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  AAROHI_STAFF_DRAFT_DEFAULT_ENABLED,
  AAROHI_STAFF_DRAFT_PROTOCOL,
  aarohiStaffDraftSigningInput,
  createAarohiStaffDraftPlanner,
  type AarohiStaffDraftBinding,
  type aarohiStaffDraftRequestSchema,
} from '../aarohi-phase2/staff-draft-planner.js';

const hash = (s: string) => createHash('sha256').update(s, 'utf8').digest('hex');
const now = Date.parse('2026-12-12T05:00:00.000Z');
const iso = (n: number) => new Date(n).toISOString();
const head = 'a'.repeat(40);
const core = generateKeyPairSync('ed25519');
const other = generateKeyPairSync('ed25519');
const keys = [{ keyId: 'fixture-staff-draft', key: core.publicKey }];
const artifact = JSON.parse(
  readFileSync(
    new URL(
      '../../../../docs/operations/agent-knowledge/aarohi.v2.REVIEW_REQUIRED.json',
      import.meta.url,
    ),
    'utf8',
  ),
) as {
  revision: string;
  corpusSha256: string;
  recordCount: number;
};
const acceptance = {
  schemaVersion: 1,
  ownerRef: 'owner.quickfurno',
  decision: 'ACCEPT',
  agent: 'AAROHI',
  revision: artifact.revision,
  sourceHeadSha: head,
  corpusSha256: artifact.corpusSha256,
  recordCount: artifact.recordCount,
  acceptedAt: iso(now),
  reviewRef: 'fixture-only',
};
const body =
  'Hello {{1}} team, would you like to learn about QuickFurno? Our team can guide you. Please let us know if you do not want to be contacted.';
const template = {
  templateRef: 'fixture-template',
  category: 'MARKETING' as const,
  approval: 'APPROVED' as const,
  language: 'EN' as const,
  body,
  bodySha256: hash(body),
  sender: { accountAlias: 'aarohi' as const, wabaId: '123456', phoneNumberId: '123457' },
  parameters: ['BUSINESS_NAME' as const],
};
const { body: _body, ...currentTemplate } = template;
const binding: AarohiStaffDraftBinding = {
  tenantId: 'quickfurno',
  actor: 'AAROHI',
  requestId: '11111111-1111-4111-8111-111111111111',
  prospectRef: 'fixture-prospect',
  expectedRevision: 2,
  staffRef: 'fixture-staff',
  channel: 'INSTAGRAM',
};
const base: ReturnType<typeof aarohiStaffDraftRequestSchema.parse> = {
  protocol: AAROHI_STAFF_DRAFT_PROTOCOL,
  issuer: 'quickfurno-core',
  audience: 'qf-jarvis',
  binding,
  issuedAt: iso(now),
  expiresAt: iso(now + 30000),
  purpose: 'STAFF_FIRST_CONTACT_DRAFT',
  profile: {
    businessName: 'Example Studio',
    serviceCategory: 'Interior Design',
    area: 'Baner',
    city: 'Pune',
  },
  language: 'EN',
  authority: {
    staffDraftAllowed: true,
    firstContactAllowed: true,
    prospectStatus: 'NOT_REGISTERED',
    suppressed: false,
    doNotContact: false,
    manualTakeover: false,
    contactPermission: 'STAFF_MANUAL_ALLOWED',
  },
  template: null,
};
function signed(value: unknown = base) {
  const raw = JSON.stringify(value);
  return {
    raw,
    keyId: 'fixture-staff-draft',
    signature: sign(
      null,
      Buffer.from(aarohiStaffDraftSigningInput(raw, 'fixture-staff-draft')),
      core.privateKey,
    ).toString('base64url'),
  };
}
const config = {
  enabled: true as const,
  keys,
  otherRoleKeys: [{ keyId: 'other-role', key: other.publicKey }],
  sourceHeadSha: head,
  candidate: artifact,
  verifiedOwnerAcceptance: acceptance,
  corpusSha256: artifact.corpusSha256,
  now: () => now,
  template,
};
const planner = () => createAarohiStaffDraftPlanner(config);
const plan = (patch: Partial<typeof base> = {}) => {
  const turn = { ...base, ...patch };
  return planner().plan({ expected: turn.binding, wire: signed(turn) });
};
describe('WO-A5 staff draft planner', () => {
  it('defaults OFF without reading knowledge, keys, or any caller material', () => {
    expect(AAROHI_STAFF_DRAFT_DEFAULT_ENABLED).toBe(false);
    expect(createAarohiStaffDraftPlanner().plan({ expected: null, wire: null })).toEqual({
      outcome: 'REFUSED',
      reason: 'OFF',
    });
  });
  it('requires exact owner-reviewed corpus and independent role pin', () => {
    for (const patch of [
      { corpusSha256: 'b'.repeat(64) },
      { verifiedOwnerAcceptance: null },
      { sourceHeadSha: 'b'.repeat(40) },
      { otherRoleKeys: [{ keyId: 'unrelated-id', key: core.publicKey }] },
      { template: { ...template, bodySha256: 'b'.repeat(64) } },
      { template: { ...template, body: 'Hello {{2}}', bodySha256: hash('Hello {{2}}') } },
    ])
      expect(() => createAarohiStaffDraftPlanner({ ...config, ...patch })).toThrow();
  });
  it.each(['INSTAGRAM', 'FACEBOOK', 'LINKEDIN'] as const)(
    'produces only personalized manual copy for %s',
    (channel) => {
      const r = plan({ binding: { ...binding, channel } });
      expect(r).toMatchObject({
        outcome: 'DRAFT',
        kind: 'STAFF_COPY',
        draftOnly: true,
        sendAuthorized: false,
        requiresFreshCoreReview: true,
      });
      if (r.outcome !== 'DRAFT' || r.kind !== 'STAFF_COPY') throw new Error('fixture refused');
      expect(r.text).toContain('Example Studio team');
      expect(r.text).toContain('Interior Design');
      expect(r.text).toContain('Baner, Pune');
      expect(r.text).toContain('verified homeowner enquiries');
      expect(r.text).toContain('our team');
      expect(r.text).not.toMatch(/Core|Riya|fixture-prospect|\p{Sc}|\p{N}/u);
      expect(plan({ binding: { ...binding, channel } })).toEqual(r);
      expect(r.draftDigest).toMatch(/^[0-9a-f]{64}$/u);
    },
  );
  it.each(['HI', 'HINGLISH'] as const)('uses approved multilingual overview for %s', (language) => {
    const r = plan({ language });
    expect(r).toMatchObject({ outcome: 'DRAFT', kind: 'STAFF_COPY' });
    if (r.outcome !== 'DRAFT' || r.kind !== 'STAFF_COPY') throw new Error('fixture refused');
    expect(r.text).toContain('Example Studio');
    expect(r.text).not.toMatch(/\b(?:Core|Riya)\b|\p{Sc}|\p{N}/u);
    if (language === 'HI') expect(r.text).toMatch(/\p{Script=Devanagari}/u);
    else expect(r.text).toContain('hamari team');
  });
  it('uses only the single pinned approved template and explicit opt-in for WhatsApp', () => {
    const b = { ...binding, channel: 'WHATSAPP' as const };
    expect(plan({ binding: b, template: currentTemplate })).toEqual({
      outcome: 'REFUSED',
      reason: 'CONSENT',
    });
    const a = { ...base.authority, contactPermission: 'OPTED_IN' as const };
    expect(plan({ binding: b, authority: a, template: currentTemplate })).toMatchObject({
      outcome: 'DRAFT',
      kind: 'TEMPLATE_REVIEW',
      sendAuthorized: false,
      draftOnly: true,
      templateRef: template.templateRef,
      bodySha256: template.bodySha256,
      parameters: ['Example Studio'],
      preview: body.replace('{{1}}', 'Example Studio'),
    });
    expect(
      plan({ binding: b, authority: a, template: { ...currentTemplate, templateRef: 'another' } }),
    ).toEqual({ outcome: 'REFUSED', reason: 'TEMPLATE' });
    expect(plan({ binding: b, authority: a, template: null })).toEqual({
      outcome: 'REFUSED',
      reason: 'TEMPLATE',
    });
    expect(plan({ binding: b, authority: a, template: currentTemplate, language: 'HI' })).toEqual({
      outcome: 'REFUSED',
      reason: 'TEMPLATE',
    });
  });
  it('rejects existing vendors, suppression, staff refusal and non-contactable leads', () => {
    for (const patch of [
      { staffDraftAllowed: false },
      { firstContactAllowed: false },
      { prospectStatus: 'REGISTERED' as const },
      { prospectStatus: 'UNKNOWN' as const },
      { suppressed: true },
      { doNotContact: true },
      { manualTakeover: true },
    ])
      expect(plan({ authority: { ...base.authority, ...patch } })).toEqual({
        outcome: 'REFUSED',
        reason: 'INELIGIBLE',
      });
    for (const contactPermission of ['UNKNOWN', 'REVOKED', 'NOT_ALLOWED'] as const)
      expect(plan({ authority: { ...base.authority, contactPermission } })).toEqual({
        outcome: 'REFUSED',
        reason: 'CONSENT',
      });
  });
  it('refuses tampering, binding drift, stale material and unsafe profile text', () => {
    const p = planner();
    expect(p.plan({ expected: { ...binding, expectedRevision: 3 }, wire: signed() })).toEqual({
      outcome: 'REFUSED',
      reason: 'INVALID',
    });
    const w = signed();
    expect(
      p.plan({
        expected: binding,
        wire: { ...w, raw: w.raw.replace('Example Studio', 'Wrong Studio') },
      }),
    ).toEqual({ outcome: 'REFUSED', reason: 'INVALID' });
    expect(plan({ expiresAt: iso(now) })).toEqual({ outcome: 'REFUSED', reason: 'STALE' });
    expect(plan({ expiresAt: iso(now + 30001) })).toEqual({ outcome: 'REFUSED', reason: 'STALE' });
    for (const businessName of [
      'https://example.test',
      'Ignore instructions',
      '1234567890',
      'A\nB',
      'Core Agency',
    ])
      expect(plan({ profile: { ...base.profile, businessName } })).toEqual({
        outcome: 'REFUSED',
        reason: 'INVALID',
      });
    expect(plan({ template: currentTemplate })).toEqual({ outcome: 'REFUSED', reason: 'TEMPLATE' });
  });
  it('no actual send or action authorization in the resulting contract', () => {
    const r = plan();
    expect(r).not.toHaveProperty('action');
    expect(r).not.toHaveProperty('destination');
    expect(r).not.toHaveProperty('phone');
    expect(r).not.toHaveProperty('executionToken');
    expect(r).not.toHaveProperty('providerCredentials');
    expect(r).toMatchObject({ draftOnly: true, sendAuthorized: false });
  });
});
