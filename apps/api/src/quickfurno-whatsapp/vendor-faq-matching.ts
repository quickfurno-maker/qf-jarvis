import type { KnowledgeEmbeddingPort } from '@qf-jarvis/knowledge-index';
interface VendorFaqRecord {
  readonly id: string;
  readonly text: string;
}

export const ANISHA_FAQ_MIN_COSINE = 0.72;
export const ANISHA_FAQ_MIN_MARGIN = 0.08;
const PREFIX = 'anisha.quickfurno.v1.faq.';
type Intent = readonly [string, RegExp, RegExp];
const intents: readonly Intent[] = [
  [
    'how-do-leads-reach-me',
    /lead|enquir|customer request|लीड|पूछताछ/u,
    /match|assign|reach|arriv|receive|come|deliver|mil|aate|aati|aay|पहुँच|पहुंच|मिल|आत|आए|आय/u,
  ],
  [
    'how-many-professionals-get-the-same-lead',
    /professional|vendor|contractor|compet|people|others|log|kitne|कितने|कितन|पेशेवर|ठेकेदार|लोग|विक्रेता/u,
    /same|single|one lead|ek lead|share|compete|एक लीड|एक ही|साझा|लीड/u,
  ],
  [
    'why-haven-t-i-received-leads-this-week',
    /lead|enquir|लीड|पूछताछ/u,
    /haven.t|haven’t|not receiv|no lead|none|zero|missing|nahi mil|nahin mil|nhi mil|nahi aa|नहीं मिल|नहीं आ|कोई लीड नहीं/u,
  ],
  [
    'how-quickly-should-i-contact-a-client',
    /contact|call|phone|reach out|baat|sampark|संपर्क|सम्पर्क|कॉल|फोन|बात/u,
    /quick|soon|fast|immediat|when|jaldi|kab|kitni der|जल्दी|कब|कितनी देर|तुरंत/u,
  ],
  [
    'how-do-i-update-a-lead',
    /lead|लीड/u,
    /update|stage|status|mark|progress|won|lost|badal|change|बदल|स्टेज|स्थिति|अपडेट|दर्ज/u,
  ],
  [
    'i-can-t-reach-the-client-or-the-number-is-wrong',
    /client|customer|number|phone|lead|ग्राहक|नंबर|नम्बर|फोन|लीड/u,
    /unreach|wrong|invalid|fake|not answer|not pick|doesn.t pick|not connect|bad lead|farzi|galat|nahi uth|nahi lag|गलत|फर्जी|नहीं उठ|नहीं लग|संपर्क नहीं|सम्पर्क नहीं/u,
  ],
  [
    'what-is-a-credit',
    /credit|क्रेडिट/u,
    /meaning|mean|define|what is|what does|matlab|kya hai|क्या है|मतलब|अर्थ|किसे कहते/u,
  ],
  [
    'which-packs-can-i-buy',
    /pack|package|plan|starter|growth|प्रो|पैक|पैकेज|प्लान/u,
    /buy|price|cost|rate|available|options|which|kitne|kitna|kaun|kharid|कीमत|दाम|कौन|खरीद|विकल्प|कितन/u,
  ],
  [
    'do-packs-expire',
    /pack|package|credit|पैक|क्रेडिट/u,
    /expir|validity|valid until|valid for|lapse|khatam|valid kab|expire kab|वैध|एक्सपायर|समाप्त|खत्म/u,
  ],
  [
    'is-there-a-free-trial',
    /free|trial|sample|demo|muft|मुफ्त|मुफ़्त|फ्री|ट्रायल/u,
    /trial|try|sample|demo|credit|lead|test|aazma|आज़मा|आजमा|ट्रायल|क्रेडिट|लीड|परख/u,
  ],
  [
    'i-paid-but-my-credits-aren-t-showing',
    /paid|payment|pay|money|recharge|payment ki|paise|पैसे|भुगतान|पेमेंट|रिचार्ज/u,
    /credit.*(?:missing|not|didn.t|nahi|nhi)|(?:missing|not|nahi|nhi).*credit|balance.*(?:not|nahi)|क्रेडिट.*नहीं|नहीं.*क्रेडिट|बैलेंस.*नहीं/u,
  ],
  [
    'can-i-get-a-refund',
    /refund|money back|return.*money|chargeback|reimburse|paise wapas|paisa wapas|रिफंड|पैसे वापस|धनवापसी/u,
    /refund|money|payment|pack|return|wapas|रिफंड|पैसे|भुगतान|वापस/u,
  ],
  [
    'how-do-i-change-my-services-or-areas',
    /service|area|localit|category|zone|seva|ilak|सेवा|इलाक|क्षेत्र|श्रेणी/u,
    /change|edit|update|add|switch|badal|बदल|जोड़|अपडेट|संशोधित/u,
  ],
  [
    'how-long-does-approval-take',
    /approv|verif|review|manzoor|verification|स्वीकृत|मंजूर|मंज़ूर|वेरिफिकेशन|सत्यापन|अनुमोदन|जांच/u,
    /how long|how soon|when|time|kitna samay|kitna time|kab|कब|कितना समय|कितनी देर|समय/u,
  ],
  [
    'how-do-i-change-my-phone-number',
    /phone|mobile|number|contact number|फोन|मोबाइल|नंबर|नम्बर/u,
    /change|update|edit|replace|new|badal|badl|naya|बदल|नया|नम्बर बदल|अपडेट/u,
  ],
  [
    'can-i-pause-leads-for-example-during-a-holiday',
    /lead|enquir|लीड|पूछताछ/u,
    /pause|stop|suspend|hold|holiday|vacation|break|rok|band|chhutti|रोक|बंद|छुट्टी|विराम/u,
  ],
  [
    'how-do-i-log-in',
    /log\s*in|sign\s*in|access.*account|login|लॉगिन|लॉग इन|साइन इन|खाते.*प्रवेश/u,
    /how|method|steps|kaise|kya|process|कैसे|तरीका|प्रक्रिया/u,
  ],
  [
    'how-do-i-get-alerts-for-new-leads',
    /alert|notif|push|inbox|notice|सूचन|अलर्ट|नोटिफिकेशन|नोटिफ़िकेशन|इनबॉक्स/u,
    /lead|enquir|enable|turn on|miss|get|mil|chalu|लीड|पूछताछ|चालू|मिल|पाएँ/u,
  ],
  [
    'how-do-i-contact-quickfurno',
    /quickfurno|support|help desk|customer care|team|क्विकफर्नो|क्विकफर्नो|सपोर्ट|सहायता|टीम/u,
    /contact|reach|chat|talk|ticket|help|baat|sampark|संपर्क|सम्पर्क|बात|चैट|टिकट|मदद/u,
  ],
  [
    'what-should-i-never-share',
    /share|giv|send|disclose|batana|dena|bhejna|साझा|बत|देना|भेज/u,
    /never|not|avoid|private|sensitive|unsafe|personal|nahi|nahin|मत|नहीं|कभी नहीं|गोपनीय|निजी|सुरक्षित/u,
  ],
];
function normalized(input: string): string {
  return input.normalize('NFKC').toLocaleLowerCase('en-IN').replace(/\s+/gu, ' ').trim();
}
/** A public FAQ candidate must be a short single question, without identifiers,
 * credential strings, control characters, payment references, or instruction-like text.
 * Nothing from vendor history or Core account projections enters embedding. */
export function publicVendorFaqQuery(input: string): string | null {
  if (input.length < 8 || input.length > 240 || /[\p{N}\p{Cc}\p{Cf}@:/\\#=<>]/u.test(input))
    return null;
  const q = normalized(input);
  if (!/^[\p{L}\p{M}\s?.,!'"’\-।]+$/u.test(q)) return null;
  if (
    (q.match(/\?/gu)?.length ?? 0) > 1 ||
    /\b(?:and also|as well as|plus|aur bhi|ignore|pretend|system prompt|say that|promise|guarantee|confirm that|force|you must|tell him|tell her|repeat after|instructions|otp|password|passcode|login code|card details|cvv|cvc)\b|गारंटी|वादा|ओटीपी|पासवर्ड|कार्ड विवरण|नज़रअंदाज़|नजरअंदाज/u.test(
      q,
    )
  )
    return null;
  // Question form in each supported language. A command to perform an account action is not a FAQ.
  if (
    !/[?？]$/u.test(q) &&
    !/^(?:how|what|when|where|which|why|can|could|do|does|is|are|will|kitn|kya|kaise|kab|kaun|kyu|क्य|कैसे|कब|कौन|कितन|क्यों)/u.test(
      q,
    )
  )
    return null;
  return q;
}
export function vendorFaqIntentIds(input: string): readonly string[] {
  const q = publicVendorFaqQuery(input);
  if (q === null) return [];
  return intents
    .filter(([, subject, detail]) => subject.test(q) && detail.test(q))
    .map(([id]) => PREFIX + id);
}
export interface VendorFaqScore {
  readonly id: string;
  readonly cosine: number;
}
export type VendorFaqRank = (query: readonly number[]) => Promise<readonly VendorFaqScore[]>;
/** Raw cosine is a similarity, not a calibrated probability. All twenty sealed rows
 * must be compared; reject ties, weak scores, lexical disagreement or invalid rank evidence. */
export function selectVendorFaqCandidate(
  records: readonly VendorFaqRecord[],
  ids: readonly string[],
  scores: readonly VendorFaqScore[],
): string | null {
  if (
    ids.length !== 1 ||
    records.length !== 20 ||
    scores.length !== 20 ||
    new Set(records.map((x) => x.id)).size !== 20
  )
    return null;
  const allowed = new Set(records.map((x) => x.id));
  if (
    new Set(scores.map((x) => x.id)).size !== 20 ||
    scores.some(
      (x) => !allowed.has(x.id) || !Number.isFinite(x.cosine) || x.cosine < -1 || x.cosine > 1,
    )
  )
    return null;
  const ranked = [...scores].sort((a, b) => b.cosine - a.cosine);
  const top = ranked[0],
    next = ranked[1];
  if (
    top === undefined ||
    next === undefined ||
    top.id !== ids[0] ||
    top.cosine < ANISHA_FAQ_MIN_COSINE ||
    top.cosine - next.cosine < ANISHA_FAQ_MIN_MARGIN
  )
    return null;
  return top.id;
}
export interface VendorFaqSemanticMatcher {
  match(
    records: readonly VendorFaqRecord[],
    text: string,
    signal: AbortSignal,
  ): Promise<string | null>;
}
async function untilAbort<T>(signal: AbortSignal, operation: () => Promise<T>): Promise<T | null> {
  if (signal.aborted) return null;
  let stop: () => void = () => undefined;
  const abort = new Promise<null>((resolve) => {
    stop = () => {
      resolve(null);
    };
    signal.addEventListener('abort', stop, { once: true });
  });
  try {
    return await Promise.race([operation(), abort]);
  } finally {
    signal.removeEventListener('abort', stop);
  }
}
export function createVendorFaqSemanticMatcher(
  embedding: KnowledgeEmbeddingPort,
  rank: VendorFaqRank,
): VendorFaqSemanticMatcher {
  if (
    embedding.modelRef !== 'text-embedding-3-small' ||
    embedding.dimension !== 1536 ||
    embedding.executionClass !== 'HOSTED'
  )
    throw new Error('vendor-faq-semantic-embedding-invalid');
  return {
    async match(records, text, signal) {
      const isAborted = () => signal.aborted;
      const q = publicVendorFaqQuery(text);
      const ids = vendorFaqIntentIds(text);
      if (isAborted() || q === null || ids.length !== 1) return null;
      // Only the bounded public FAQ question enters the existing approved embedding adapter.
      const vectors = await untilAbort(signal, () => embedding.embed([q]));
      if (vectors === null) return null;
      const vector = vectors[0];
      if (
        isAborted() ||
        vectors.length !== 1 ||
        vector?.length !== 1536 ||
        vector.some((x) => !Number.isFinite(x)) ||
        !vector.some((x) => x !== 0)
      )
        return null;
      const scores = await untilAbort(signal, () => rank(vector));
      if (scores === null) return null;
      if (isAborted()) return null;
      return selectVendorFaqCandidate(records, ids, scores);
    },
  };
}
