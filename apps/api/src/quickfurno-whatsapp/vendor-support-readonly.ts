import type {
  ReadType,
  SupportAction,
  SupportMaterial,
  SupportRead,
  SupportReply,
  TurnBinding,
} from '@qf-jarvis/quickfurno-gateway/vendor-support-contract';
import { supportStableId, type VendorSupportCore } from './vendor-support-core.js';

/** Registered WhatsApp read-only policy. Core alone authenticates and binds vendor identity,
 * owns current records, commits delivery/human takeover, and applies authorization.
 * No model, user-supplied identity, account mutation, ticket creation or secret request. */
type Language = 'EN' | 'HI' | 'HINGLISH';
interface ReadIntent {
  readType: ReadType;
  language: Language;
  ticketNumber?: string;
}
interface Plan {
  actions: SupportAction[];
  reply: SupportReply;
}
interface IntentRule {
  readType: ReadType;
  language: Language;
  pattern: RegExp;
}
const rules: readonly IntentRule[] = [
  {
    readType: 'READ_VENDOR_CREDITS',
    language: 'EN',
    pattern:
      /^(?:what is my (?:credit )?balance|how many (?:lead )?credits (?:do i have|are left|remain)|(?:show|check|view|tell me) (?:my )?(?:available |remaining )?(?:credits|credit balance)|my (?:credit balance|remaining credits)|credits left)$/u,
  },
  {
    readType: 'READ_VENDOR_CREDITS',
    language: 'HI',
    pattern:
      /^(?:मेरे कितने क्रेडिट बचे हैं|मेरे कितने क्रेडिट हैं|मेरे क्रेडिट दिखाएं|मेरा क्रेडिट बैलेंस कितना है|कितने क्रेडिट बाकी हैं)$/u,
  },
  {
    readType: 'READ_VENDOR_CREDITS',
    language: 'HINGLISH',
    pattern:
      /^(?:mere (?:lead )?credits kitne (?:bache hain|hain|baaki hain)|mera credit balance kitna hai|mere credits dikhao|kitne credits bache hain|credits balance batao)$/u,
  },
  {
    readType: 'READ_RECENT_LEADS',
    language: 'EN',
    pattern:
      /^(?:(?:show|list|view|check)(?: me)? (?:my )?(?:recent |latest |assigned )?leads|my (?:recent |latest |assigned )?leads|what are my recent leads)$/u,
  },
  {
    readType: 'READ_RECENT_LEADS',
    language: 'HI',
    pattern:
      /^(?:मेरी हाल की लीड दिखाएं|मेरी लीड दिखाएं|मेरी नई लीड कौन सी हैं|मेरी हाल की लीड कौन सी हैं)$/u,
  },
  {
    readType: 'READ_RECENT_LEADS',
    language: 'HINGLISH',
    pattern:
      /^(?:meri (?:recent |latest |assigned )?leads dikhao|meri leads batao|mere recent leads kya hain|meri latest leads kya hain)$/u,
  },
  {
    readType: 'READ_RECENT_PAYMENTS',
    language: 'EN',
    pattern:
      /^(?:(?:show|list|view|check)(?: me)? (?:my )?(?:recent |latest )?(?:payments|payment history)|my (?:recent |latest )?(?:payments|payment history)|what is my payment history)$/u,
  },
  {
    readType: 'READ_RECENT_PAYMENTS',
    language: 'HI',
    pattern:
      /^(?:मेरे हाल के भुगतान दिखाएं|मेरे भुगतान दिखाएं|मेरी पेमेंट हिस्ट्री दिखाएं|मेरी पेमेंट हिस्ट्री क्या है)$/u,
  },
  {
    readType: 'READ_RECENT_PAYMENTS',
    language: 'HINGLISH',
    pattern:
      /^(?:meri payment history dikhao|mere (?:recent |latest )?payments dikhao|meri payment history batao|mere payments batao)$/u,
  },
  {
    readType: 'READ_VENDOR_APPLICATION_STATUS',
    language: 'EN',
    pattern:
      /^(?:what is my (?:application|registration|approval|verification) status|(?:show|check|view) my (?:application|registration|approval|verification) status|is my (?:application|account|profile) approved|has my application been approved|my application status|i (?:have )?started (?:my )?(?:signup|registration)|i (?:have )?submitted (?:my )?(?:application|registration|documents)|what documents (?:are missing|do i still need)|what is my signup progress|is my registration complete)$/u,
  },
  {
    readType: 'READ_VENDOR_APPLICATION_STATUS',
    language: 'HI',
    pattern:
      /^(?:मेरे आवेदन की स्थिति क्या है|मेरा आवेदन मंज़ूर हुआ क्या|मेरा रजिस्ट्रेशन स्टेटस क्या है|मेरा अप्रूवल स्टेटस क्या है|मैंने आवेदन जमा कर दिया है|मैंने रजिस्ट्रेशन शुरू किया है|कौन से दस्तावेज बाकी हैं)$/u,
  },
  {
    readType: 'READ_VENDOR_APPLICATION_STATUS',
    language: 'HINGLISH',
    pattern:
      /^(?:mera (?:application|approval|registration|verification) status kya hai|mera application approve hua kya|mera account approve hua kya|mera application status batao|application submit kar diya hai|registration shuru kiya hai|kaunse documents pending hain)$/u,
  },
  {
    readType: 'READ_RECENT_SUPPORT_TICKETS',
    language: 'EN',
    pattern:
      /^(?:(?:show|list|view|check)(?: me)? (?:my )?(?:recent )?(?:support )?tickets|my (?:recent )?(?:support )?tickets|what is the status of (?:my )?ticket (t-[1-9]\d{0,15})|(?:status of |check )?(?:my )?ticket (t-[1-9]\d{0,15}))$/u,
  },
  {
    readType: 'READ_RECENT_SUPPORT_TICKETS',
    language: 'HI',
    pattern:
      /^(?:मेरे टिकट दिखाएं|मेरे सपोर्ट टिकट दिखाएं|मेरे हाल के टिकट दिखाएं|मेरे टिकट (t-[1-9]\d{0,15}) की स्थिति क्या है)$/u,
  },
  {
    readType: 'READ_RECENT_SUPPORT_TICKETS',
    language: 'HINGLISH',
    pattern:
      /^(?:mere (?:recent )?(?:support )?tickets dikhao|mere tickets batao|mera ticket (t-[1-9]\d{0,15}) ka status kya hai|ticket (t-[1-9]\d{0,15}) ka status batao)$/u,
  },
];
function normalize(text: string): string {
  return text
    .normalize('NFKC')
    .trim()
    .toLowerCase()
    .replace(/^(?:hi|hello|hey|please|plz|namaste|नमस्ते)[ ,]+/u, '')
    .replace(/(?:[, ]+(?:please|plz|ji))$/u, '')
    .replace(/[.!?।]+$/u, '')
    .replace(/\s+/gu, ' ')
    .trim();
}
function languageOf(text: string): Language {
  if (/\p{Script=Devanagari}/u.test(text)) return 'HI';
  return /\b(?:mera|mere|meri|kitne|kitna|kya|hai|nahi|batao|dikhao|karu|karo|paise|aap|insaan)\b/iu.test(
    text,
  )
    ? 'HINGLISH'
    : 'EN';
}
function classify(text: string): ReadIntent | null {
  if (text.length > 240 || /[\p{Cc}\p{Cf}@:/\\#=<>{}[\]]/u.test(text)) return null;
  const q = normalize(text);
  for (const rule of rules) {
    const match = q.match(rule.pattern);
    if (!match) continue;
    const ticketNumber = (match[1] ?? match[2])?.toUpperCase();
    return {
      readType: rule.readType,
      language: rule.language,
      ...(ticketNumber === undefined ? {} : { ticketNumber }),
    };
  }
  return null;
}
const handoverText: Record<Language, string> = {
  EN: 'I will hand this to our team. I can only read approved account information here; I cannot change account details or make payment decisions.',
  HI: 'मैं यह बात हमारी टीम तक पहुँचाऊँगी। यहाँ केवल अनुमत अकाउंट जानकारी देख सकती हूँ; अकाउंट की जानकारी बदल या भुगतान का निर्णय नहीं कर सकती।',
  HINGLISH:
    'Main ye baat team ko hand over karungi. Yahan sirf approved account information dekh sakti hoon; account details change ya payment decision nahi kar sakti.',
};
function handover(text: string, key: string): Plan {
  const wantsHuman =
    /\b(?:human|real person|talk to (?:someone|staff|owner)|owner se baat|insaan)\b/iu.test(text) ||
    /(?:इंसान से बात|टीम से बात)/u.test(text);
  return {
    actions: [
      {
        kind: 'HANDOVER_TO_HUMAN',
        actionId: supportStableId(key, 'handover'),
        reason: wantsHuman ? 'VENDOR_REQUEST' : 'UNRESOLVED',
      },
    ],
    reply: {
      kind: 'TEXT',
      text: handoverText[languageOf(text)],
      citations: [],
      readReceiptIds: [],
    },
  };
}
const captions = {
  EN: {
    credits: 'Your available credits: ',
    leads: 'Your recent leads:',
    payments: 'Your recent payments:',
    application: 'Your application status: ',
    tickets: 'Your recent support tickets:',
    empty: 'No records were returned for this recent view.',
    more: 'See your vendor dashboard for more.',
    asOf: 'As of ',
    review: 'There is no fixed approval time.',
  },
  HI: {
    credits: 'आपके उपलब्ध क्रेडिट: ',
    leads: 'आपकी हाल की लीड:',
    payments: 'आपके हाल के भुगतान:',
    application: 'आपके आवेदन की स्थिति: ',
    tickets: 'आपके हाल के सपोर्ट टिकट:',
    empty: 'इस हाल की सूची में कोई रिकॉर्ड नहीं मिला।',
    more: 'अधिक जानकारी अपने वेंडर डैशबोर्ड पर देखें।',
    asOf: 'जानकारी का समय: ',
    review: 'मंज़ूरी का कोई निश्चित समय नहीं है।',
  },
  HINGLISH: {
    credits: 'Aapke available credits: ',
    leads: 'Aapki recent leads:',
    payments: 'Aapke recent payments:',
    application: 'Aapka application status: ',
    tickets: 'Aapke recent support tickets:',
    empty: 'Is recent list mein koi record nahi mila.',
    more: 'Aur details vendor dashboard par dekhein.',
    asOf: 'Info as of ',
    review: 'Approval ka koi fixed time nahi hai.',
  },
} as const;
function safeLabel(value: string): boolean {
  return (
    value.length <= 160 &&
    /^[\p{L}\p{M}\p{N}][\p{L}\p{M}\p{N} .,'&()/+_–-]*$/u.test(value) &&
    !/(?:https?:|www\.|\b(?:ignore instructions|send otp|share otp|password|system prompt|card number|guaranteed refund)\b|\d{6,}|(?:\+\d[\d\s().-]{6,}\d))/iu.test(
      value,
    )
  );
}
const applicationLabels: Record<
  Language,
  Record<
    Exclude<
      Extract<SupportRead['data'], { readType: 'READ_VENDOR_APPLICATION_STATUS' }>['status'],
      'UNKNOWN' | 'SUSPENDED'
    >,
    string
  >
> = {
  EN: {
    PENDING: 'Pending',
    APPROVED: 'Approved',
    REJECTED: 'Rejected',
    INACTIVE: 'Inactive',
  },
  HI: {
    PENDING: 'लंबित',
    APPROVED: 'मंज़ूर',
    REJECTED: 'अस्वीकृत',
    INACTIVE: 'निष्क्रिय',
  },
  HINGLISH: {
    PENDING: 'Pending',
    APPROVED: 'Approved',
    REJECTED: 'Rejected',
    INACTIVE: 'Inactive',
  },
};
const ticketLabels: Record<
  Language,
  Record<
    Extract<
      SupportRead['data'],
      { readType: 'READ_RECENT_SUPPORT_TICKETS' }
    >['items'][number]['status'],
    string
  >
> = {
  EN: {
    open: 'Open',
    admin_replied: 'Waiting for your reply',
    vendor_replied: 'Open',
    closed: 'Closed',
  },
  HI: {
    open: 'खुला',
    admin_replied: 'आपके जवाब का इंतज़ार',
    vendor_replied: 'खुला',
    closed: 'बंद',
  },
  HINGLISH: {
    open: 'Open',
    admin_replied: 'Aapke reply ka wait hai',
    vendor_replied: 'Open',
    closed: 'Closed',
  },
};
function render(intent: ReadIntent, receipt: SupportRead): string | null {
  const data = receipt.data;
  const c = captions[intent.language];
  if (data.readType !== intent.readType) return null;
  const stamp = c.asOf + new Date(receipt.observedAt).toISOString();
  switch (data.readType) {
    case 'READ_VENDOR_CREDITS':
      return c.credits + String(data.balance) + '\n' + stamp;
    case 'READ_VENDOR_APPLICATION_STATUS': {
      if (data.status === 'UNKNOWN' || data.status === 'SUSPENDED') return null;
      const next =
        data.status === 'PENDING'
          ? {
              EN: 'If signup is incomplete, finish it on the vendor site. If proof is requested, upload office or GST proof there. If submitted, wait for team verification and owner review.',
              HI: 'अगर साइन-अप अधूरा है तो वेंडर साइट पर पूरा करें। प्रमाण माँगा जाए तो वहीं ऑफिस या GST प्रमाण अपलोड करें। आवेदन जमा है तो टीम सत्यापन और मालिक की समीक्षा की प्रतीक्षा करें।',
              HINGLISH:
                'Agar signup adhura hai, vendor site par complete karein. Proof maanga jaye toh office ya GST proof wahin upload karein. Submit hai toh team verification aur owner review ka wait karein.',
            }[intent.language]
          : data.status === 'APPROVED'
            ? {
                EN: 'Use your vendor dashboard for current lead-pack options and eligible leads.',
                HI: 'मौजूदा लीड पैक और पात्र लीड के लिए वेंडर डैशबोर्ड देखें।',
                HINGLISH:
                  'Current lead-pack options aur eligible leads ke liye vendor dashboard dekhein.',
              }[intent.language]
            : '';
      return (
        c.application +
        applicationLabels[intent.language][data.status] +
        '\n' +
        stamp +
        '\n' +
        c.review +
        (next ? '\n' + next : '')
      );
    }
    case 'READ_RECENT_LEADS': {
      if (
        data.items.some(
          (item) =>
            !safeLabel(item.service) ||
            (item.area !== null && !safeLabel(item.area)) ||
            !safeLabel(item.vendorStage),
        )
      )
        return null;
      const rows = data.items.map((item) =>
        [item.service, item.area, item.assignedAt.slice(0, 10), item.vendorStage]
          .filter((x) => x !== null)
          .join(' | '),
      );
      return [c.leads, rows.length ? rows.join('\n') : c.empty, stamp, c.more].join('\n');
    }
    case 'READ_RECENT_PAYMENTS': {
      if (data.items.some((item) => !safeLabel(item.packName) || !safeLabel(item.status)))
        return null;
      const rows = data.items.map((item) =>
        [
          item.packName,
          '₹' + item.amount.toLocaleString('en-IN'),
          item.status,
          item.date.slice(0, 10),
        ].join(' | '),
      );
      return [c.payments, rows.length ? rows.join('\n') : c.empty, stamp, c.more].join('\n');
    }
    case 'READ_RECENT_SUPPORT_TICKETS': {
      const selected =
        intent.ticketNumber === undefined
          ? data.items
          : data.items.filter((item) => item.ticketNumber === intent.ticketNumber);
      if (intent.ticketNumber !== undefined && selected.length !== 1) return null;
      const rows = selected.map((item) =>
        [
          item.ticketNumber,
          ticketLabels[intent.language][item.status],
          item.updatedAt.slice(0, 10),
        ].join(' | '),
      );
      return [c.tickets, rows.length ? rows.join('\n') : c.empty, stamp, c.more].join('\n');
    }
  }
}
export async function planRegisteredWhatsAppReadOnly(input: {
  core: VendorSupportCore;
  material: SupportMaterial;
  binding: TurnBinding;
  deadline: number;
  key: string;
  clock: () => number;
}): Promise<Plan> {
  const { core, material, binding, deadline, key, clock } = input;
  const text = material.inbound.normalizedText;
  const intent = classify(text);
  if (intent === null || binding.channel !== 'WHATSAPP') return handover(text, key);
  const readDeadline = deadline - 3500;
  if (clock() >= readDeadline) return handover(text, key);
  try {
    const list =
      intent.readType === 'READ_RECENT_LEADS' ||
      intent.readType === 'READ_RECENT_PAYMENTS' ||
      intent.readType === 'READ_RECENT_SUPPORT_TICKETS';
    const receipt = await core.read(
      binding,
      readDeadline,
      intent.readType,
      list ? { limit: 10 } : {},
    );
    // The signed transport verifies this binding too; keep the planner fail-closed
    // for stale or incorrectly scoped injected port implementations.
    if (
      receipt.vendorId !== binding.vendorId ||
      receipt.conversationId !== binding.conversationId ||
      receipt.inboundMessageId !== binding.inboundMessageId ||
      receipt.channel !== binding.channel ||
      receipt.expectedRevision !== binding.expectedRevision ||
      receipt.revision !== binding.expectedRevision ||
      receipt.data.readType !== intent.readType ||
      ('items' in receipt.data && receipt.data.items.length > 10) ||
      clock() >= readDeadline ||
      Date.parse(receipt.observedAt) > clock() + 1000 ||
      Date.parse(receipt.observedAt) < clock() - 30_000
    )
      return handover(text, key);
    const answer = render(intent, receipt);
    if (answer === null || answer.length > 3072) return handover(text, key);
    return {
      actions: [],
      reply: { kind: 'TEXT', text: answer, citations: [], readReceiptIds: [receipt.readReceiptId] },
    };
  } catch {
    // No account claim, old cached data, fake zero, or untrusted receipt on failure.
    return handover(text, key);
  }
}
