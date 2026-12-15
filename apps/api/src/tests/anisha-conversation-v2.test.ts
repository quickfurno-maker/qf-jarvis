import { hasAnishaLeadDeliveryTiming } from '@qf-jarvis/quickfurno-gateway/anisha-lead-policy';
import { describe, expect, it } from 'vitest';
import { vendorJourneySchema, verifyJourneyProjection } from '@qf-jarvis/core-tools-v1';
import { ANISHA_SAFE_AADHAAR_GUIDANCE } from '../anisha-release/aadhaar-guidance-v2.js';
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
  it('preserves a signed Pro 60 label and rejects the standalone banned plural', () => {
    const withPro = vendorJourneySchema.parse({
      ...sample,
      packs: [{ ...sample.packs[0], name: 'Pro 60', credits: 60, once_per_vendor: false }],
    });
    expect(modelJourneyProjection(withPro).pack_names).toEqual([
      { name: 'Pro 60', eligible: false },
    ]);
    expect(validateAnishaReplyV2({ ...base, reply: 'Ask about Pro 60.' }, withPro)).not.toBeNull();
    expect(validateAnishaReplyV2({ ...base, reply: 'Ask our pros.' }, withPro)).toBeNull();
    expect(validateAnishaReplyV2({ ...base, reply: 'Ask our PROS.' }, withPro)).toBeNull();
    const bad = vendorJourneySchema.parse({
      ...sample,
      packs: [{ ...sample.packs[0], name: 'Pros 60' }],
    });
    expect(modelJourneyProjection(bad).pack_names).toEqual([]);
    expect(validateAnishaReplyV2({ ...base, reply: 'Ask about Pros 60.' }, bad)).toBeNull();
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

describe('WO-1B reviewed pack-name and signup-reference exceptions', () => {
  it.each([
    'Start with Intro 5 if eligible.',
    'Ask about Intro 5.',
    'Intro 5 is an available pack name.',
    'Start with Intro 5. You have 3 available credits.',
    'To register, visit quickfurno.in/vendor.',
    'Visit quickfurno.in/vendor, then follow the signup steps.',
  ])('allows exact signed name tokens and the one bare signup path: %s', (reply) => {
    expect(validateAnishaReplyV2({ ...base, reply }, card)).not.toBeNull();
  });
  it.each([
    'Intro 5 for 999.',
    'Intro 5 for Rs 999.',
    'Intro 5 for ₹5.',
    'Intro 5 for five hundred.',
    'Intro 5 for five.',
    'Intro 5 costs five.',
    'Intro 5 for paanch.',
    'Premium-Intro 5.',
    'Intro 5-extra.',
    'Intro 5 for INR five.',
    'Intro 5 for ५.',
    'Intro 5 for ５.',
    'Intro 5 for £5.',
    'Intro 5 for ¥5.',
    'Intro 5 for Intro 50.',
    'Intro 5 for 5.',
    'Intro 50.',
    'SuperIntro 5.',
    'Intro 5x.',
    'Intro 5.99.',
    'Intro 5-999.',
    'Start with intro 5.',
    'Visit quickfurno.in/vendor/dashboard.',
    'Visit quickfurno.in/vendor/',
    'Visit quickfurno.in/vendor?x=1.',
    'Visit quickfurno.in/vendor#signup.',
    'Visit quickfurno.in/vendor?x=y.',
    'Visit quickfurno.in/vendor#x.',
    'Visit quickfurno.in/vendor.example.',
    'Visit quickfurno.in/admin.',
    'Visit https://quickfurno.in/vendor.',
    'Visit evil.quickfurno.in/vendor.',
    'Visit quickfurno.in/vendor@evil.xyz.',
    'Visit quickfurno.in/vendor or evil.xyz.',
    'Visit ｑｕｉｃｋｆｕｒｎｏ.in/vendor.',
    'Visit quickfurno.in/vendor%2Fpay.',
    'Visit example.dev.',
    'Visit example。dev.',
    'Visit /vendor.',
  ])('refuses amounts, other names, path variants and other domains: %s', (reply) => {
    expect(validateAnishaReplyV2({ ...base, reply }, card)).toBeNull();
  });
  it('does not treat a number from another pack or a standalone numeric label as a name token', () => {
    const other = vendorJourneySchema.parse({
      ...sample,
      packs: [{ ...sample.packs[0], name: 'Premium 10' }],
    });
    expect(validateAnishaReplyV2({ ...base, reply: 'Start with Intro 5.' }, other)).toBeNull();
    expect(
      validateAnishaReplyV2({ ...base, reply: 'Start with Premium 10.' }, other),
    ).not.toBeNull();
    const numeric = vendorJourneySchema.parse({
      ...sample,
      packs: [{ ...sample.packs[0], name: '999' }],
    });
    expect(validateAnishaReplyV2({ ...base, reply: 'Pay 999.' }, numeric)).toBeNull();
  });
  it('keeps signup references out of team notes', () => {
    expect(
      validateAnishaReplyV2(
        {
          ...teamGuidance('EN'),
          team_note: 'Visit quickfurno.in/vendor.',
        },
        card,
      ),
    ).toBeNull();
  });
});

describe('exact Aadhaar guidance exceptions at the foundation boundary', () => {
  it.each(['EN', 'HI', 'HINGLISH'] as const)('accepts only the approved copy in %s', (language) => {
    for (const reply of ANISHA_SAFE_AADHAAR_GUIDANCE[language]) {
      expect(validateAnishaReplyV2({ ...base, language, reply }, card)).not.toBeNull();
      expect(
        validateAnishaReplyV2({ ...base, language, reply: reply + ' Send OTP.' }, card),
      ).toBeNull();
    }
  });
  it.each([
    'Send your Aadhaar number.',
    'Aadhaar ends in 1234.',
    'आधार नंबर भेजें।',
    'Please share your DOB.',
    'Send your address.',
    'Send a photo.',
    'DigiLocker takes 2 days.',
    'Aadhaar is not required before buying.',
  ])('rejects unsafe verification text: %s', (reply) => {
    expect(validateAnishaReplyV2({ ...base, reply }, card)).toBeNull();
  });
});

describe('no lead delivery timing promise', () => {
  it.each([
    'Your leads will arrive in 3 days.',
    'Lead delivery takes about two weeks.',
    'You will get leads by Monday.',
    'You will receive leads. Within 48 hours.',
    'Your leads will arrive soon.',
    'Lead delivery time is an estimate.',
    'Leads milengi 3 din mein.',
    'Kal leads aayengi.',
    'Aapko leads agle hafte milengi.',
    'लीड तीन दिन में मिलेगी।',
    'लीड कल आएगी।',
    'Leads will be delivered 2026-12-20.',
    'Intro pack; estimated 12 days',
    'deliveryDays: 10',
  ])('blocks timing even if other text is approved: %s', (reply) => {
    expect(hasAnishaLeadDeliveryTiming(reply)).toBe(true);
    expect(validateAnishaReplyV2({ ...base, reply }, card)).toBeNull();
  });

  it.each([
    'We will complete your verification and start lead delivery at the earliest. Your credits never expire.',
    'Hum aapka verification poora karke lead delivery jald se jald shuru karenge. Aapke credits kabhi expire nahi hote.',
    'Your credits never expire.',
    'DigiLocker verification takes about 2 minutes.',
    'Within 4 working hours, open the lead and tap Connected.',
    'Your recent lead assignments:\nKitchen | Pune | 2026-12-12 | Connected',
    'One credit represents one delivered lead.',
    'Intro 5: 5 leads, ₹721',
    'Payment was received on 2026-12-12.',
  ])('does not conflate delivery with verified facts or unrelated timing: %s', (reply) => {
    expect(hasAnishaLeadDeliveryTiming(reply)).toBe(false);
  });
});
