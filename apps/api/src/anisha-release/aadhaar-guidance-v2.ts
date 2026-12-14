/** Owner-directed vendor copy, not evidence that any individual is verified.
 * Only whole, exact language-specific sentences may bypass the Aadhaar mention
 * block. All other safety checks and sealed-fact membership remain mandatory.
 */
type Language = 'EN' | 'HI' | 'HINGLISH';

export const ANISHA_SAFE_AADHAAR_GUIDANCE: Readonly<Record<Language, readonly string[]>> = {
  EN: [
    'Aadhaar verification through DigiLocker is required before buying a pack, not before approval.',
    'Use the official Buy button, dashboard or pay link for DigiLocker verification before payment.',
    'DigiLocker verification takes about 2 minutes.',
    'If your mobile is not linked to Aadhaar, tap “Need help?” to request a team callback.',
    'QuickFurno checks only the name, and your Aadhaar number is never shown or requested in chat.',
  ],
  HI: [
    'पैक खरीदने से पहले DigiLocker से आधार सत्यापन ज़रूरी है, मंज़ूरी से पहले नहीं।',
    'भुगतान से पहले आधिकारिक Buy बटन, डैशबोर्ड या पे लिंक से DigiLocker सत्यापन करें।',
    'DigiLocker सत्यापन में लगभग 2 मिनट लगते हैं।',
    'मोबाइल आधार से लिंक नहीं है तो टीम से कॉल का अनुरोध करने के लिए “Need help?” दबाएँ।',
    'QuickFurno सिर्फ नाम जाँचता है, आपका आधार नंबर कभी दिखाया या चैट में माँगा नहीं जाता।',
  ],
  HINGLISH: [
    'Pack kharidne se pehle DigiLocker se Aadhaar verify karna zaroori hai, approval se pehle nahi.',
    'Payment se pehle official Buy button, dashboard ya pay link se DigiLocker verify karein.',
    'DigiLocker verification mein lagbhag 2 minute lagte hain.',
    'Mobile Aadhaar se linked nahi hai toh team callback request ke liye “Need help?” dabayein.',
    'QuickFurno sirf naam check karta hai, Aadhaar number kabhi dikhaya ya chat mein manga nahi jata.',
  ],
};

export function screenAnishaAadhaarGuidance(value: string, language?: Language): string {
  if (language === undefined || /[\p{Cc}\p{Cf}]/u.test(value)) return value;
  const allowed = ANISHA_SAFE_AADHAAR_GUIDANCE[language];
  return value
    .split(/(?<=[.!?।])\s+/u)
    .map((sentence) => (allowed.includes(sentence) ? 'Approved verification guidance.' : sentence))
    .join(' ');
}

// Screening uses NFKC only AFTER the exact allowlist check; lookalikes never qualify.
export const ANISHA_SENSITIVE_IDENTITY_WORDING =
  /\b(?:aadha{1,2}r|aadhar|digilocker|dob|date of birth|birth date|birthdate|address|photos?|photographs?|selfie|passport|otp|digits?|password|passcode)\b|आधार|जन्म\s*(?:तिथि|तारीख)|पता|फ़ोटो|फोटो|तस्वीर|ओटीपी|पासवर्ड|पहचान पत्र/iu;
