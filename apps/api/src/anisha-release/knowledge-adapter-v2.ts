import { createHash } from 'node:crypto';
import { ANISHA_SAFE_AADHAAR_GUIDANCE } from './aadhaar-guidance-v2.js';

export const ANISHA_V2_KNOWLEDGE_ADAPTER_VERSION = 'qfj.anisha-v2-knowledge-adapter.v1';
export const ANISHA_V2_KNOWLEDGE_REVISION = 'knowledge.quickfurno.anisha.owner.v2.20261213';
export const ANISHA_V2_SOURCE_CORPUS_SHA256 =
  'f2ea8f94ce9527aa0567e3164a177fa4fe1c538f6f40a4cab367a551fdfb5a6c';

export type AnishaV2KnowledgeRecord = Readonly<{ id: string; text: string }>;
type Language = keyof typeof ANISHA_SAFE_AADHAAR_GUIDANCE;
type Copy = Readonly<Record<Language, readonly string[]>>;
const prefix = 'anisha.quickfurno.v2.faq.';

function localized(EN: string, HI: string, HINGLISH: string): Copy {
  return { EN: [EN], HI: [HI], HINGLISH: [HINGLISH] };
}

const optionalProof = localized(
  'Office proof and GST certificate are optional.',
  'ऑफिस का प्रमाण और GST प्रमाणपत्र वैकल्पिक हैं।',
  'Office proof aur GST certificate optional hain.',
);
const gst = localized(
  'GSTIN is optional and is auto-verified when entered. GST never blocks buying a pack.',
  'GSTIN वैकल्पिक है और डालने पर अपने आप सत्यापित होता है। GST पैक खरीदने से नहीं रोकता।',
  'GSTIN optional hai aur enter karne par auto-verify hota hai. GST pack kharidne se nahi rokta.',
);
const gate: Copy = {
  EN: ANISHA_SAFE_AADHAAR_GUIDANCE.EN.slice(0, 2),
  HI: ANISHA_SAFE_AADHAAR_GUIDANCE.HI.slice(0, 2),
  HINGLISH: ANISHA_SAFE_AADHAAR_GUIDANCE.HINGLISH.slice(0, 2),
};
const prices = localized(
  'Check the official vendor dashboard for current pack prices and eligibility.',
  'पैक की मौजूदा कीमतें और पात्रता आधिकारिक वेंडर डैशबोर्ड पर देखें।',
  'Current pack prices aur eligibility official vendor dashboard par dekhein.',
);
const credits = localized(
  'One credit represents one delivered lead.',
  'हर डिलीवर हुई लीड के लिए एक क्रेडिट लगता है।',
  'Har delivered lead ke liye ek credit lagta hai.',
);
const expiry = localized(
  'Your credits never expire, so nothing is lost while you wait.',
  'आपके क्रेडिट कभी समाप्त नहीं होते, इसलिए इंतज़ार में कोई नुकसान नहीं होता।',
  'Aapke credits kabhi expire nahi hote, isliye intezaar mein koi nuksaan nahi.',
);
const support = localized(
  'Use the dashboard Inbox to request help from the team.',
  'टीम की सहायता के लिए डैशबोर्ड Inbox का उपयोग करें।',
  'Team ki help ke liye dashboard Inbox use karein.',
);
const approval = localized(
  'The owner can approve a vendor at any time.',
  'मालिक वेंडर को किसी भी समय मंज़ूरी दे सकते हैं।',
  'Owner vendor ko kisi bhi samay approve kar sakte hain.',
);

/** A reviewed projection, not raw FAQ instructions. Numeric examples, unavailable
 * features, account claims and policy proposals are never treated as live facts.
 * Changing any source byte or this projection requires fresh exact-head evidence. */
const topics: Readonly<Record<string, readonly Copy[]>> = {
  registration: [
    localized(
      'Complete number verification, business details and office location in the official signup flow.',
      'आधिकारिक रजिस्ट्रेशन में नंबर सत्यापन, बिजनेस विवरण और ऑफिस लोकेशन पूरी करें।',
      'Official signup mein number verification, business details aur office location complete karein.',
    ),
    optionalProof,
    gate,
    gst,
  ],
  otp: [
    localized(
      'Enter the verification code only in the official flow. Never share it in chat.',
      'सत्यापन कोड केवल आधिकारिक प्रक्रिया में डालें। चैट में कभी साझा न करें।',
      'Verification code sirf official flow mein enter karein. Chat mein kabhi share na karein.',
    ),
  ],
  proof: [
    optionalProof,
    localized(
      'Use the official registration or dashboard flow for documents. Do not send identity documents in chat.',
      'दस्तावेज़ों के लिए आधिकारिक रजिस्ट्रेशन या डैशबोर्ड का उपयोग करें। चैट में पहचान के दस्तावेज़ न भेजें।',
      'Documents ke liye official registration ya dashboard use karein. Chat mein identity documents na bhejein.',
    ),
    approval,
    gate,
  ],
  identity: [ANISHA_SAFE_AADHAAR_GUIDANCE],
  approval: [approval, optionalProof, gate, gst],
  catalog: [
    prices,
    credits,
    expiry,
    localized(
      'There is no yearly contract. Leads match your services and areas.',
      'कोई सालाना अनुबंध नहीं है। लीड आपकी सेवाओं और क्षेत्रों से मेल खाती हैं।',
      'Koi yearly contract nahi hai. Leads aapki services aur areas se match karti hain.',
    ),
    localized(
      'High-budget lead priority and free site-visit scheduling are not available.',
      'बड़े बजट की लीड की प्राथमिकता और मुफ्त साइट विजिट शेड्यूलिंग उपलब्ध नहीं हैं।',
      'High-budget lead priority aur free site-visit scheduling available nahi hain.',
    ),
    gate,
    gst,
  ],
  intro: [
    localized(
      'The introductory pack is paid and available only once per eligible vendor.',
      'शुरुआती पैक सशुल्क है और पात्र वेंडर को केवल एक बार मिलता है।',
      'Intro pack paid hai aur eligible vendor ko sirf ek baar milta hai.',
    ),
    localized(
      'The introductory pack helps you test lead quality.',
      'शुरुआती पैक लीड की गुणवत्ता परखने में मदद करता है।',
      'Intro pack lead quality test karne mein madad karta hai.',
    ),
    prices,
    gate,
    gst,
  ],
  credits: [credits, support],
  pause: [
    localized(
      'Purchased lead packs cannot be paused. Choose pack size according to workload.',
      'खरीदे गए लीड पैक रोके नहीं जा सकते। काम के अनुसार पैक का आकार चुनें।',
      'Purchased lead packs pause nahi kar sakte. Workload ke hisaab se pack size chunein.',
    ),
  ],
  payment: [
    localized(
      'Check payment history in the official dashboard for a payment or missing credit issue.',
      'भुगतान या गायब क्रेडिट की समस्या के लिए आधिकारिक डैशबोर्ड में भुगतान इतिहास देखें।',
      'Payment ya missing credit issue ke liye official dashboard mein payment history dekhein.',
    ),
    support,
    gate,
    gst,
  ],
  invoice: [
    localized(
      'An invoice is issued for a paid and activated pack. Pack prices include GST. Existing invoices cannot be changed.',
      'भुगतान और सक्रिय पैक का इनवॉइस जारी होता है। पैक की कीमत में GST शामिल है। पुराने इनवॉइस बदल नहीं सकते।',
      'Paid aur activated pack ka invoice issue hota hai. Pack prices mein GST included hai. Existing invoices badal nahi sakte.',
    ),
  ],
  gst: [
    gst,
    localized(
      'Only verified GSTIN is printed on future invoices. The verified badge requires verification.',
      'आने वाले इनवॉइस पर केवल सत्यापित GSTIN छपता है। सत्यापन के बाद ही बैज मिलता है।',
      'Future invoices par sirf verified GSTIN print hota hai. Verification ke baad hi badge milta hai.',
    ),
  ],
  profile: [
    localized(
      'Request changes to services or work areas from Profile. Changes require review before matching is affected.',
      'सेवा या कार्य क्षेत्र में बदलाव Profile से माँगें। मैचिंग में बदलाव से पहले समीक्षा होती है।',
      'Services ya work areas mein changes Profile se request karein. Matching badalne se pehle review hota hai.',
    ),
  ],
  support: [support],
  renewal: [prices, gate, gst],
  status: [support],
  expiry: [
    expiry,
    localized(
      'Lead delivery depends on homeowner enquiries for your services and areas.',
      'लीड डिलीवरी आपकी सेवाओं और क्षेत्रों में आने वाली ग्राहक पूछताछ पर निर्भर करती है।',
      'Lead delivery aapki services aur areas mein aane wali homeowner enquiries par depend karti hai.',
    ),
    localized(
      "You'll get a alert for every new lead.",
      'हर नई लीड का अलर्ट मिलेगा।',
      'Har nayi lead ka alert aayega.',
    ),
  ],
  matching: [
    localized(
      'Homeowners usually compare a few vendors before they finalise. We share each enquiry with nearby verified vendors who do that work. A quick call and a clear quote improve your chances.',
      'ग्राहक तय करने से पहले कुछ वेंडर से बात करते हैं। पूछताछ पास के सत्यापित वेंडर को भेजी जाती है जो वह काम करते हैं। जल्दी कॉल और साफ कोटेशन मदद करते हैं।',
      'Client final karne se pehle kuch vendors se baat karta hai. Enquiry paas ke verified vendors ko bheji jaati hai jo woh kaam karte hain. Jaldi call aur saaf quote se chance badhta hai.',
    ),
  ],
  claims: [
    localized(
      'Report a wrong number, fake enquiry, different work or out-of-area lead for team review. Only the owner decides credit restoration or replacement.',
      'गलत नंबर, नकली पूछताछ, अलग काम या क्षेत्र से बाहर की लीड टीम की समीक्षा के लिए रिपोर्ट करें। क्रेडिट वापस करने या नई लीड का फैसला केवल मालिक करते हैं।',
      'Galat number, fake enquiry, alag kaam ya area se bahar ki lead team review ke liye report karein. Credit restoration ya replacement ka decision sirf owner karta hai.',
    ),
    support,
  ],
  refund: [support],
};

/** #402 uses the ordered JSON record digest. Retain the separate sorted serving
 * digest and owner-review binding; neither substitutes for this exact source pin. */
export function matchesAnishaV2SourceCorpus(records: readonly AnishaV2KnowledgeRecord[]): boolean {
  return (
    records.length === Object.keys(topics).length &&
    new Set(records.map((record) => record.id)).size === records.length &&
    records.every(
      (record) =>
        record.id.startsWith(prefix) && Object.hasOwn(topics, record.id.slice(prefix.length)),
    ) &&
    createHash('sha256')
      .update(JSON.stringify(records.map(({ id, text }) => ({ id, text }))), 'utf8')
      .digest('hex') === ANISHA_V2_SOURCE_CORPUS_SHA256
  );
}

export function projectAnishaV2Policy(
  records: readonly AnishaV2KnowledgeRecord[],
  language: Language,
): readonly Readonly<{ id: string; sentences: readonly string[] }>[] | null {
  if (!matchesAnishaV2SourceCorpus(records)) return null;
  return records.map(({ id }) => ({
    id,
    sentences: (topics[id.slice(prefix.length)] ?? [])
      .flatMap((copy) => copy[language])
      .flatMap((copy) => copy.split(/(?<=[.!?।])\s+/u)),
  }));
}
