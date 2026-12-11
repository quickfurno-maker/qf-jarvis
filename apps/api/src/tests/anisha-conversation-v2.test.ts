import { describe, expect, it } from 'vitest';
import { vendorJourneySchema, verifyJourneyProjection } from '@qf-jarvis/core-tools-v1';
import {
  ANISHA_CONVERSATIONAL_V2_DEFAULT_ENABLED,
  modelJourneyProjection,
  teamGuidance,
  validateAnishaReplyV2,
} from '../anisha-release/conversation-v2.js';
const observed_at = '2026-12-11T09:00:00.000Z';
const sample = {
  schema: 'qfj.vendor-journey.v1',
  revision: 7,
  observed_at,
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
  open_claims: [{ reference: 'claim_fixture', state: 'UNDER_REVIEW' }],
  open_tickets: [],
  packs: [
    {
      pack_id: 'intro',
      name: 'Intro 5',
      credits: 5,
      price_paise: 50000,
      eligible: false,
      once_per_vendor: true,
    },
  ],
  purchase_allowed: true,
  next_best_action: 'RENEW_PACK',
};
const card = vendorJourneySchema.parse(sample);
const base = {
  reply: 'You have 3 available credits.',
  language: 'EN',
  next_step: 'NONE',
  tool_requests: [],
  needs_team: false,
  team_note: '',
};
describe('Anisha conversational v2 foundation, never activated', () => {
  it('is default off and verifies revision and freshness', () => {
    expect(ANISHA_CONVERSATIONAL_V2_DEFAULT_ENABLED).toBe(false);
    expect(verifyJourneyProjection(sample, 7, Date.parse(observed_at))).toEqual(card);
    expect(verifyJourneyProjection(sample, 8, Date.parse(observed_at))).toBeNull();
    expect(verifyJourneyProjection(sample, 7, Date.parse(observed_at) + 30_001)).toBeNull();
  });
  it('fails closed for contradictory eligibility, stage and prospect-private data', () => {
    expect(vendorJourneySchema.safeParse({ ...sample, stage: 'UNREGISTERED' }).success).toBe(false);
    expect(vendorJourneySchema.safeParse({ ...sample, whatsapp_verified: false }).success).toBe(
      false,
    );
    expect(vendorJourneySchema.safeParse({ ...sample, stage: 'ACTIVE' }).success).toBe(false);
    expect(vendorJourneySchema.safeParse({ ...sample, phone: 'private-fixture' }).success).toBe(
      false,
    );
  });
  it('keeps identifiers and prices outside the model projection', () => {
    const projected = JSON.stringify(modelJourneyProjection(card));
    expect(projected).not.toContain('claim_fixture');
    expect(projected).not.toContain('50000');
    expect(projected).not.toContain('pack_id');
  });
  it('accepts exact current balance in three languages', () => {
    for (const [language, reply] of [
      ['EN', 'You have 3 available credits.'],
      ['HI', 'आपके पास 3 क्रेडिट उपलब्ध हैं।'],
      ['HINGLISH', 'Aapke paas 3 credits available hain.'],
    ])
      expect(validateAnishaReplyV2({ ...base, language, reply }, card)).not.toBeNull();
  });
  it.each([
    'You have 5 available credits.',
    'You have ३ available credits.',
    'You do not have 3 available credits.',
    'You have 3 available credits. Send OTP.',
    'Pay ₹500.',
    'Pay Rs 500.',
    'Visit https://quickfurno.in/vendor.',
    'Guaranteed refund.',
    'Client phone number is available.',
    'A'.repeat(671),
  ])('refuses unsafe or ungrounded output: %s', (reply) => {
    expect(validateAnishaReplyV2({ ...base, reply }, card)).toBeNull();
  });
  it('requires the team message, has no pause, and disallows claim opening until authorization is wired', () => {
    expect(validateAnishaReplyV2(teamGuidance('EN'), card)).not.toBeNull();
    expect(
      validateAnishaReplyV2({ ...base, needs_team: true, team_note: 'Review' }, card),
    ).toBeNull();
    expect(validateAnishaReplyV2({ ...base, pause: true }, card)).toBeNull();
    expect(
      validateAnishaReplyV2(
        {
          ...base,
          tool_requests: [
            {
              toolId: 'OPEN_LEAD_CLAIM',
              parameters: { assignmentRef: 'claim_fixture', reason: 'NOT_NEEDED' },
            },
          ],
        },
        card,
      ),
    ).toBeNull();
  });
});
