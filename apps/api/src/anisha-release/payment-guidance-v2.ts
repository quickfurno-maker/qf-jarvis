/** Owner policy, 13 December 2026 20:04 IST. No individual payment assertion.
 * Called only after the existing signed, scoped V2 serving admission.
 * Core owns receipt delivery, the order, credits and all financial decisions.
 */
type Language = 'EN' | 'HINGLISH';
type Topic = 'INVOICE' | 'CREDITS_MISSING' | 'PAYMENT_FAILED' | 'INVOICE_CHANGE';

const invoice = {
  EN: 'After a successful payment, Anisha sends a “Payment received” message in this chat with a bill image with the amount, leads added, invoice number and a View invoice button. You can also find invoices in the vendor dashboard > Leads & payments > My payments & bills.',
  HINGLISH:
    'Successful payment ke baad Anisha isi chat mein “Payment received” message bill image ke saath bhejti hai, jisme amount, leads added, invoice number aur View invoice button hota hai. Vendor dashboard > Leads & payments > My payments & bills mein bhi invoice milta hai.',
};
const missing = {
  EN: 'Your credits never expire. If payment was made but credits are not showing, please tell us the approximate order date and time so our team can check. Do not share bank or card details.',
  HINGLISH:
    'Aapke credits kabhi expire nahi hote. Payment ho gayi lekin credits nahi dikh rahe toh order ki approximate date aur time batayein, taaki team check kar sake. Bank ya card details share na karein.',
};
const failed = {
  EN: 'If payment failed or money was deducted but the payment is not showing, please tell us the approximate order date and time. Our team needs to check the order and payment. I cannot confirm a refund or its timing. Do not share bank or card details.',
  HINGLISH:
    'Payment fail hui ya paise kat gaye lekin payment nahi dikh rahi toh order ki approximate date aur time batayein. Team order aur payment check karegi. Refund ya uska time confirm nahi kar sakti. Bank ya card details share na karein.',
};
const change = {
  EN: 'GSTIN is optional and is auto-verified when entered. Only a verified GSTIN appears on future invoices. An issued invoice cannot be edited. For an invoice name or GSTIN correction, our team needs to review the request. Do not share your GSTIN or personal documents here.',
  HINGLISH:
    'GSTIN optional hai aur enter karne par auto-verify hota hai. Sirf verified GSTIN future invoices par aata hai. Issued invoice edit nahi ho sakta. Invoice name ya GSTIN correction ke liye team ko review karna hoga. Yahan GSTIN ya personal documents share na karein.',
};
const copy: Readonly<Record<Topic, Readonly<Record<Language, string>>>> = {
  INVOICE: invoice,
  CREDITS_MISSING: missing,
  PAYMENT_FAILED: failed,
  INVOICE_CHANGE: change,
};

// Exact whole-turn matches; unknown/mixed intents remain in the guarded runtime.
const aliases: readonly [Topic, Language, readonly string[]][] = [
  [
    'INVOICE',
    'EN',
    [
      'where is my invoice',
      'where can i find my invoice',
      'where is my gst invoice',
      'how do i download my invoice',
      'where is my payment receipt',
      'how do i view my bill',
    ],
  ],
  [
    'INVOICE',
    'HINGLISH',
    [
      'mera invoice kahan hai',
      'invoice kahan milega',
      'gst invoice kahan milega',
      'invoice kaise download karu',
      'bill kahan dikhega',
      'payment receipt kahan hai',
    ],
  ],
  [
    'CREDITS_MISSING',
    'EN',
    [
      'payment done but credits not showing',
      'payment done but credits are not showing',
      'i paid but my credits are not showing',
      'i paid but my credits are missing',
      'payment successful but leads not added',
      'i paid but the credits are not showing',
    ],
  ],
  [
    'CREDITS_MISSING',
    'HINGLISH',
    [
      'payment ho gayi par credits nahi dikh rahe',
      'payment ho gaya lekin credits nahi aaye',
      'payment successful hai par leads add nahi hui',
      'paise diye par credits nahi aaye',
    ],
  ],
  [
    'PAYMENT_FAILED',
    'EN',
    [
      'payment failed',
      'payment failed money deducted',
      'payment failed but money deducted',
      'payment failed but money was deducted',
      'money deducted but payment not showing',
      'money deducted but not shown',
    ],
  ],
  [
    'PAYMENT_FAILED',
    'HINGLISH',
    [
      'payment fail hui paise kat gaye',
      'payment fail ho gayi lekin paise kat gaye',
      'paise kat gaye par payment nahi dikh rahi',
      'payment failed hai paise kat gaye',
    ],
  ],
  [
    'INVOICE_CHANGE',
    'EN',
    [
      'gst invoice name change',
      'gst invoice gstin change',
      'gst invoice name and gstin change',
      'gst invoice name gstin change',
      'can i change the name on my gst invoice',
      'can i change gstin on my invoice',
      'can you edit my old invoice',
    ],
  ],
  [
    'INVOICE_CHANGE',
    'HINGLISH',
    [
      'gst invoice name change kaise karu',
      'invoice mein gstin change kaise karu',
      'invoice ka naam badalna hai',
      'purane invoice mein gstin add karna hai',
    ],
  ],
];

export function anishaPaymentGuidance(message: string): Readonly<{
  topic: Topic;
  text: string;
  needsTeam: boolean;
}> | null {
  if (message.length > 240 || /[\p{Cc}\p{Cf}@<>{}\\]/u.test(message)) return null;
  const normalized = message
    .normalize('NFKC')
    .trim()
    .toLowerCase()
    .replace(/[?!.,/]+/gu, ' ')
    .replace(/\s+/gu, ' ')
    .trim();
  for (const [topic, language, questions] of aliases) {
    if (questions.includes(normalized))
      return { topic, text: copy[topic][language], needsTeam: topic !== 'INVOICE' };
  }
  return null;
}
