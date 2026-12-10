/** Owner-fixed 10 Dec lead policy (Core #745/#746). Public rules, never an account
 * read, status mutation, ticket/credit authorization, or promise. */
export const LEAD_POLICY_CITATION = 'anisha.quickfurno.lead-policy.v1.owner-20261210';
export type LeadPolicyLanguage = 'EN' | 'HI' | 'HINGLISH';
export const leadPolicyText: Readonly<Record<LeadPolicyLanguage, string>> = {
  EN: "Call now during 9 am–9 pm IST, all seven days. Within 4 working hours, open the lead and tap Connected, Not reachable yet or Doesn't need it. Status moves forward only. Not reachable yet or Doesn't need it opens an investigation; only if approved by the owner, the remedy is one replacement credit. QuickFurno does not offer money refunds. I cannot change status or promise a credit.",
  HI: "सातों दिन सुबह 9 से रात 9 बजे IST के बीच कॉल करें। 4 कार्य घंटों में लीड खोलकर Connected, Not reachable yet या Doesn't need it चुनें। स्थिति केवल आगे बढ़ती है। Not reachable yet या Doesn't need it चुनने पर जाँच शुरू होती है; केवल मालिक की मंज़ूरी पर एक रिप्लेसमेंट क्रेडिट मिलता है, पैसे वापस नहीं। मैं स्थिति नहीं बदल सकती या क्रेडिट का वादा नहीं कर सकती।",
  HINGLISH:
    "Saaton din 9 am–9 pm IST mein call now karein. 4 working hours mein lead kholkar Connected, Not reachable yet ya Doesn't need it tap karein. Status sirf aage badhta hai. Not reachable yet ya Doesn't need it se investigation khulti hai; sirf owner approve karein toh ek replacement credit milta hai, money refund nahi. Main status change ya credit ka promise nahi kar sakti.",
};
const patterns: readonly [LeadPolicyLanguage, RegExp][] = [
  [
    'EN',
    /^(?:how (?:quickly|soon) should i (?:contact|call) (?:a |the )?client|when (?:should|can) i call (?:a |the )?client|what are the (?:lead |call )?(?:rules|working hours)|what (?:is|are) (?:the )?(?:lead response clock|lead deadline|lead status buttons|working hours|fast responder)|how (?:do|can) i update (?:a |my |the )?lead(?: status)?|how (?:do|can) i mark (?:connected|not reachable yet|doesn't need it)|what happens (?:if|when) (?:i (?:tap|mark) )?(?:not reachable yet|doesn't need it|connected)|how (?:do|can) i report a bad lead|what (?:is the bad lead policy|is the refund policy|happens if a bad lead report is approved|happens if a bad lead is approved)|can i get a refund|are (?:money )?refunds allowed|how (?:do|can) i (?:get|earn) (?:a )?fast responder(?: badge)?|how (?:long|much time) (?:do i have|to update) (?:to update )?(?:a |the )?lead(?: status)?|do i (?:have|get) 2 hours to report(?: a lead)?|is the report window 2 hours)$/u,
  ],
  [
    'HI',
    /^(?:ग्राहक को कब कॉल करें|ग्राहक को कितनी जल्दी कॉल करें|काम के घंटे क्या हैं|लीड की स्थिति कैसे बदलें|लीड स्टेटस कैसे अपडेट करें|लीड अपडेट कैसे करें|लीड अपडेट करने में कितना समय है|खराब लीड की रिपोर्ट कैसे करें|गलत लीड का नियम क्या है|गलत लीड की रिपोर्ट मंज़ूर होने पर क्या होता है|रिफंड पॉलिसी क्या है|क्या पैसे वापस मिलेंगे|क्या पैसे वापस होते हैं|फास्ट रिस्पॉन्डर कैसे बनें|फास्ट रिस्पॉन्डर क्या है)$/u,
  ],
  [
    'HINGLISH',
    /^(?:client ko kab call karu|client ko kitni jaldi call karna hai|working hours kya hain|lead status kaise update karu|lead update kaise karu|kitne time mein lead update karna hai|connected kaise mark karu|not reachable yet ka kya matlab hai|bad lead report kaise karu|fake lead report kaise karein|bad lead report approve hone par kya hota hai|refund policy kya hai|refund milta hai kya|paise wapas milenge kya|money refund hota hai kya|fast responder kya hai|fast responder kaise bane|2 ghante mein report karna hai kya)$/u,
  ],
];
export function anishaLeadPolicyAnswer(
  text: string,
  hint?: LeadPolicyLanguage,
): { text: string; citations: string[] } | null {
  if (text.length > 240 || /[\p{Cc}\p{Cf}@:/\\#=<>{}[\]]|\p{N}{6}/u.test(text)) return null;
  const question = text
    .normalize('NFKC')
    .toLowerCase()
    .trim()
    .replace(/[’‘]/gu, "'")
    .replace(/[.!?।]+$/gu, '')
    .replace(/\s+/gu, ' ')
    .trim();
  const match = patterns.find(([, pattern]) => pattern.test(question));
  if (match !== undefined && /fast responder|फास्ट रिस्पॉन्डर/u.test(question)) {
    const language = hint ?? match[0];
    const clarification = {
      EN: 'QuickFurno does not currently offer a response-speed badge.',
      HI: 'QuickFurno में अभी जवाब देने की गति का कोई बैज नहीं है।',
      HINGLISH: 'QuickFurno mein abhi response speed ka koi badge nahi hai.',
    }[language];
    return {
      text: clarification + ' ' + leadPolicyText[language],
      citations: [LEAD_POLICY_CITATION],
    };
  }
  return match === undefined
    ? null
    : { text: leadPolicyText[hint ?? match[0]], citations: [LEAD_POLICY_CITATION] };
}
