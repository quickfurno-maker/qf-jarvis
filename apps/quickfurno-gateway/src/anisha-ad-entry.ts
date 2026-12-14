import { z } from 'zod';

/** Core #833 projects only the optional flag and bounded referral identifiers.
 * No ad headline or creative content belongs to this inbound contract. */
export const adReferralSchema = z
  .strictObject({
    sourceType: z
      .string()
      .regex(/^[a-z_]{1,40}$/iu)
      .optional(),
    sourceId: z
      .string()
      .regex(/^[A-Za-z0-9._:-]{1,128}$/u)
      .optional(),
  })
  .refine((value) => value.sourceType !== undefined || value.sourceId !== undefined);
export const adEntryFields = {
  ad_entry: z.literal(true).optional(),
  referral: adReferralSchema.optional(),
};

type Language = 'EN' | 'HI' | 'HINGLISH';
export const AD_ENTRY_SIGNUP_CITATIONS = [
  'anisha.quickfurno.launch.v1.signup',
  'anisha.quickfurno.preregistration.v1.signup-url',
] as const;
const copy: Readonly<Record<Language, string>> = {
  EN: 'Welcome to QuickFurno! I am Anisha. To get started, open quickfurno.in/vendor and choose New Vendor Signup. Verify your number on the site and complete your business details and office location. Your credits never expire.',
  HI: 'QuickFurno में आपका स्वागत है! मैं Anisha हूँ। शुरू करने के लिए quickfurno.in/vendor पर New Vendor Signup चुनें। साइट पर अपना नंबर सत्यापित करें और बिज़नेस की जानकारी व ऑफिस लोकेशन भरें। आपके क्रेडिट कभी समाप्त नहीं होते।',
  HINGLISH:
    'QuickFurno mein aapka swagat hai! Main Anisha hoon. Shuru karne ke liye quickfurno.in/vendor par New Vendor Signup choose karein. Site par number verify karke business details aur office location complete karein. Aapke credits kabhi expire nahi hote.',
};

function normalized(message: string): string {
  return message
    .normalize('NFKC')
    .toLowerCase()
    .trim()
    .replace(/[.!?।]+$/gu, '')
    .replace(/\s+/gu, ' ')
    .trim();
}

export function adEntryLanguage(message: string, hint?: Language): Language {
  if (hint !== undefined) return hint;
  if (/\p{Script=Devanagari}/u.test(message)) return 'HI';
  return /\b(?:namaste|mujhe|main|mein|karna|karu|kaise|chahiye|hai|hoon|aap|pe|par|karo|registration kar)\b/iu.test(
    message,
  )
    ? 'HINGLISH'
    : 'EN';
}

/** Closed greeting/signup lane. A flag never overrides a complaint, opt-out,
 * sensitive message, explicit price question, or a request for account facts. */
export function adEntrySignupWelcome(
  message: string,
  language: Language,
): { text: string; citations: string[] } | null {
  if (message.length > 240 || /[\p{Cc}\p{Cf}@:/\\#=<>{}[\]]|\p{N}{6}/u.test(message)) return null;
  const question = normalized(message).replace(/^(?:hi|hello|hey|namaste)[!,]\s*/u, '');
  if (
    !/^(?:(?:hi|hello|hey|namaste|नमस्ते)(?: anisha)?|i(?: am|'m) interested(?: in (?:joining|quickfurno|your ad))?|interested|can i get more info(?:rmation)?(?: on this)?|i want to (?:join|register|sign up|become a vendor)(?: (?:as a vendor|on quickfurno))?|how (?:can|do) i (?:join|register|sign up)(?: (?:as a vendor|on quickfurno))?|(?:vendor )?(?:registration|signup)(?: link| process)?|मुझे रजिस्टर करना है|मुझे वेंडर बनना है|रजिस्ट्रेशन कैसे करें|मुझे जानकारी चाहिए|mujhe (?:vendor banna hai|register karna hai|registration karna hai|join karna hai|details chahiye|jaankari chahiye)|(?:registration|register|join|signup) kaise kar(?:u|un|e|ein)|quickfurno pe vendor kaise ban(?:u|e)|interested hu|interested hoon)$/u.test(
      question,
    )
  )
    return null;
  return { text: copy[language], citations: [...AD_ENTRY_SIGNUP_CITATIONS] };
}
