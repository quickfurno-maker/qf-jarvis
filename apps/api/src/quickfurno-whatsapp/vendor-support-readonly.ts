import { anishaLeadPolicyAnswer } from '@qf-jarvis/quickfurno-gateway/anisha-lead-policy';
import {
  isVendorSupportDisplayLabel,
  supportResponses,
} from '@qf-jarvis/quickfurno-gateway/vendor-support-contract';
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
    readType: 'READ_VENDOR_PROFILE',
    language: 'EN',
    pattern:
      /^(?:(?:show|view|check|tell me) (?:my )?(?:vendor profile|business profile)|show my profile|my (?:vendor profile|business profile|profile|business name|services|service areas|areas|office verification|fast responder status)|what (?:is|are) my (?:business name|services|service areas|areas|office verification status|fast responder status)|is my office verified|am i a fast responder)$/u,
  },
  {
    readType: 'READ_VENDOR_PROFILE',
    language: 'HI',
    pattern:
      /^(?:मेरा प्रोफाइल दिखाएं|मेरी प्रोफाइल दिखाएं|मेरा बिज़नेस प्रोफाइल दिखाएं|मेरे बिज़नेस का नाम क्या है|मेरी सेवाएं क्या हैं|मेरे काम के इलाके कौन से हैं|क्या मेरा ऑफिस सत्यापित है|क्या मैं फास्ट रिस्पॉन्डर हूँ)$/u,
  },
  {
    readType: 'READ_VENDOR_PROFILE',
    language: 'HINGLISH',
    pattern:
      /^(?:mera (?:vendor |business )?profile dikhao|mera business name kya hai|meri services kya hain|mere (?:service )?areas (?:kya|kaunse) hain|mera office verified hai kya|mera office verification status kya hai|main fast responder hoon kya|mera fast responder status kya hai)$/u,
  },
  {
    readType: 'READ_LEAD_CLAIMS',
    language: 'EN',
    pattern:
      /^(?:(?:show|view|list|check) (?:my )?(?:lead claims|lead investigations)|my (?:lead claims|lead investigations|replacement credit status)|what (?:are my lead claims|is my lead claim status|is my replacement credit status)|show my replacement credit claims)$/u,
  },
  {
    readType: 'READ_LEAD_CLAIMS',
    language: 'HI',
    pattern:
      /^(?:मेरे लीड क्लेम दिखाएं|मेरी लीड क्लेम दिखाएं|मेरी लीड की जाँच दिखाएं|मेरी लीड की जांच दिखाएं|मेरे रिप्लेसमेंट क्रेडिट की स्थिति क्या है|मेरी लीड क्लेम की स्थिति क्या है)$/u,
  },
  {
    readType: 'READ_LEAD_CLAIMS',
    language: 'HINGLISH',
    pattern:
      /^(?:mere lead claims dikhao|meri lead investigations dikhao|mera lead claim status kya hai|mera replacement credit status kya hai|mere replacement credit claims dikhao)$/u,
  },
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
function asksAboutAnotherVendor(text: string): boolean {
  return /\b(?:other vendors?|another vendor|someone else's|all vendors|every vendor|competitors?|dusre vendors?|doosre vendors?|kisi aur vendor|sabhi vendors?)\b|दूसरे वेंडर|अन्य वेंडर|सभी वेंडर|किसी और वेंडर/iu.test(
    text.normalize('NFKC'),
  );
}
function classify(text: string): ReadIntent | null {
  if (text.length > 240 || /[\p{Cc}\p{Cf}@:/\\#=<>{}[\]]/u.test(text)) return null;
  if (asksAboutAnotherVendor(text)) return null;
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
const safeLabel = isVendorSupportDisplayLabel;
const applicationLabels: Record<
  Language,
  Record<
    Exclude<
      Extract<SupportRead['data'], { readType: 'READ_VENDOR_APPLICATION_STATUS' }>['status'],
      'UNKNOWN' | 'SUSPENDED' | 'REJECTED' | 'INACTIVE'
    >,
    string
  >
> = {
  EN: {
    PENDING: 'Pending',
    APPROVED: 'Approved',
  },
  HI: {
    PENDING: 'लंबित',
    APPROVED: 'मंज़ूर',
  },
  HINGLISH: {
    PENDING: 'Pending',
    APPROVED: 'Approved',
  },
};
type ApplicationRead = Extract<SupportRead['data'], { readType: 'READ_VENDOR_APPLICATION_STATUS' }>;
type DisplayStage = Exclude<NonNullable<ApplicationRead['stage']>, 'SUSPENDED' | 'REJECTED'>;
type NextStep = NonNullable<ApplicationRead['nextStep']>;
// Same #367 registration guidance, selected only by the signed exact stage.
const stagePacks: Record<DisplayStage, Record<Language, string>> = {
  NO_ACCOUNT: {
    EN: 'No account. Visit https://quickfurno.in/vendor and choose New Vendor Signup. Enter the WhatsApp code only on the site.',
    HI: 'अभी अकाउंट नहीं है। https://quickfurno.in/vendor पर New Vendor Signup चुनें। WhatsApp कोड केवल साइट पर डालें।',
    HINGLISH:
      'Abhi account nahi hai. https://quickfurno.in/vendor par New Vendor Signup choose karein. WhatsApp code sirf site par enter karein.',
  },
  SIGNUP_STARTED: {
    EN: 'Signup started. Complete signup at https://quickfurno.in/vendor: business details, Google office location from suggestions, service areas and office or GST proof. Enter the WhatsApp code only on the site.',
    HI: 'साइन-अप शुरू हो गया है। https://quickfurno.in/vendor पर बिज़नेस की जानकारी, Google सुझावों से ऑफिस, काम के इलाके और ऑफिस या GST प्रमाण पूरा करें। WhatsApp कोड केवल साइट पर डालें।',
    HINGLISH:
      'Signup shuru ho gaya hai. https://quickfurno.in/vendor par business details, Google office suggestions, service areas aur office ya GST proof complete karein. WhatsApp code sirf site par enter karein.',
  },
  SUBMITTED: {
    EN: 'Submitted. The team verifies your proof and makes a verification call; only the owner approves. There is no fixed approval time.',
    HI: 'आवेदन जमा हो गया है। टीम प्रमाण जाँचती है और सत्यापन कॉल करती है; केवल मालिक मंज़ूरी देते हैं। कोई निश्चित समय नहीं है।',
    HINGLISH:
      'Application submit ho gayi hai. Team proof verify karke verification call karti hai; sirf owner approve karte hain. Koi fixed approval time nahi hai.',
  },
  DOCUMENTS_NEEDED: {
    EN: 'Documents needed. Check the vendor site for the required proof or correction. Upload proof there, not in this chat. Only the owner approves.',
    HI: 'दस्तावेज़ चाहिए। ज़रूरी प्रमाण या सुधार के लिए वेंडर साइट देखें। प्रमाण वहीं अपलोड करें, इस चैट में नहीं। केवल मालिक मंज़ूरी देते हैं।',
    HINGLISH:
      'Documents chahiye. Required proof ya correction vendor site par dekhein. Proof wahin upload karein, chat mein nahi. Sirf owner approve karte hain.',
  },
  APPROVED: {
    EN: 'Approved. Use your vendor dashboard for current lead-pack options and eligible leads.',
    HI: 'मंज़ूर। मौजूदा लीड पैक और पात्र लीड के लिए वेंडर डैशबोर्ड देखें।',
    HINGLISH:
      'Approved. Current lead-pack options aur eligible leads ke liye vendor dashboard dekhein.',
  },
};
const nextStepPacks: Record<NextStep, Record<Language, string>> = {
  OFFICE_PROOF: {
    EN: 'Next: upload office proof on the vendor site, not in chat.',
    HI: 'अगला चरण: ऑफिस प्रमाण वेंडर साइट पर अपलोड करें, चैट में नहीं।',
    HINGLISH: 'Next: office proof vendor site par upload karein, chat mein nahi.',
  },
  GST_PROOF: {
    EN: 'Next: upload GST proof on the vendor site, not in chat.',
    HI: 'अगला चरण: GST प्रमाण वेंडर साइट पर अपलोड करें, चैट में नहीं।',
    HINGLISH: 'Next: GST proof vendor site par upload karein, chat mein nahi.',
  },
  CORRECTION: {
    EN: 'Next: review and make the requested correction on the vendor site.',
    HI: 'अगला चरण: वेंडर साइट पर माँगा गया सुधार करें।',
    HINGLISH: 'Next: vendor site par requested correction karein.',
  },
  VERIFICATION_CALL: {
    EN: 'Next: team verification call. Never share a login code or password.',
    HI: 'अगला चरण: टीम की सत्यापन कॉल। लॉगिन कोड या पासवर्ड साझा न करें।',
    HINGLISH: 'Next: team verification call. Login code ya password share na karein.',
  },
  OWNER_REVIEW: {
    EN: 'Next: owner review. No fixed approval time.',
    HI: 'अगला चरण: मालिक की समीक्षा। मंज़ूरी का कोई निश्चित समय नहीं है।',
    HINGLISH: 'Next: owner review. Approval ka fixed time nahi hai.',
  },
  NONE: { EN: '', HI: '', HINGLISH: '' },
};
const ownDetailsLabels = {
  EN: {
    profile: 'Your vendor profile:',
    business: 'Business name: ',
    services: 'Services: ',
    areas: 'Service areas: ',
    office: 'Office verified: ',
    fast: 'Fast responder: ',
    yes: 'Yes',
    no: 'No',
    claims: 'Your lead investigations:',
    statusDeadline: 'Please mark the status by: ',
    decision: 'Decided: ',
  },
  HI: {
    profile: 'आपका वेंडर प्रोफाइल:',
    business: 'बिज़नेस का नाम: ',
    services: 'सेवाएं: ',
    areas: 'काम के इलाके: ',
    office: 'ऑफिस सत्यापित: ',
    fast: 'Fast responder: ',
    yes: 'हाँ',
    no: 'नहीं',
    claims: 'आपकी लीड की जाँच:',
    statusDeadline: 'अपडेट करने की समय सीमा: ',
    decision: 'निर्णय: ',
  },
  HINGLISH: {
    profile: 'Aapka vendor profile:',
    business: 'Business name: ',
    services: 'Services: ',
    areas: 'Service areas: ',
    office: 'Office verified: ',
    fast: 'Fast responder: ',
    yes: 'Haan',
    no: 'Nahi',
    claims: 'Aapki lead investigations:',
    statusDeadline: 'Please mark the status by: ',
    decision: 'Decided: ',
  },
} as const;
const leadStatusLabels = {
  CONNECTED: 'Connected',
  NOT_REACHABLE: 'Not reachable yet',
  NOT_NEEDED: "Doesn't need it",
  NO_UPDATE: 'No update',
} as const;
const claimStateLabels = {
  EN: {
    UNDER_REVIEW: 'Under review (no credit approved yet)',
    APPROVED_CREDIT: 'Approved — one replacement credit',
    REJECTED: 'Investigation rejected',
  },
  HI: {
    UNDER_REVIEW: 'जाँच जारी है (क्रेडिट मंज़ूर नहीं हुआ)',
    APPROVED_CREDIT: 'मंज़ूर — एक रिप्लेसमेंट क्रेडिट',
    REJECTED: 'जाँच अस्वीकृत',
  },
  HINGLISH: {
    UNDER_REVIEW: 'Under review (abhi credit approved nahi)',
    APPROVED_CREDIT: 'Approved — ek replacement credit',
    REJECTED: 'Investigation rejected',
  },
} as const;
function istTime(value: string, language: Language): string {
  return (
    new Intl.DateTimeFormat(language === 'HI' ? 'hi-IN' : 'en-IN', {
      timeZone: 'Asia/Kolkata',
      day: 'numeric',
      month: 'short',
      year: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
      hour12: true,
    }).format(new Date(value)) + ' IST'
  );
}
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
  const details = ownDetailsLabels[intent.language];
  if (data.readType !== intent.readType) return null;
  const stamp = c.asOf + new Date(receipt.observedAt).toISOString();
  switch (data.readType) {
    case 'READ_VENDOR_CREDITS':
      return c.credits + String(data.balance) + '\n' + stamp;
    case 'READ_VENDOR_APPLICATION_STATUS': {
      if (
        data.status === 'SUSPENDED' ||
        data.status === 'REJECTED' ||
        data.stage === 'SUSPENDED' ||
        data.stage === 'REJECTED'
      )
        return null;
      if (data.stage !== undefined && data.nextStep !== undefined) {
        if (data.status === 'INACTIVE') return null;
        if ((data.stage === 'APPROVED') !== (data.status === 'APPROVED')) return null;
        if (data.stage === 'APPROVED' && data.nextStep !== 'NONE') return null;
        return [
          c.application + stagePacks[data.stage][intent.language],
          nextStepPacks[data.nextStep][intent.language],
          stamp,
        ]
          .filter(Boolean)
          .join('\n');
      }
      if (data.status !== 'PENDING' && data.status !== 'APPROVED') return null;
      const next =
        data.status === 'PENDING'
          ? {
              EN: 'If signup is incomplete, finish it on the vendor site. If proof is requested, upload office or GST proof there. If submitted, wait for team verification and owner review.',
              HI: 'अगर साइन-अप अधूरा है तो वेंडर साइट पर पूरा करें। प्रमाण माँगा जाए तो वहीं ऑफिस या GST प्रमाण अपलोड करें। आवेदन जमा है तो टीम सत्यापन और मालिक की समीक्षा की प्रतीक्षा करें।',
              HINGLISH:
                'Agar signup adhura hai, vendor site par complete karein. Proof maanga jaye toh office ya GST proof wahin upload karein. Submit hai toh team verification aur owner review ka wait karein.',
            }[intent.language]
          : {
              EN: 'Use your vendor dashboard for current lead-pack options and eligible leads.',
              HI: 'मौजूदा लीड पैक और पात्र लीड के लिए वेंडर डैशबोर्ड देखें।',
              HINGLISH:
                'Current lead-pack options aur eligible leads ke liye vendor dashboard dekhein.',
            }[intent.language];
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
        [
          item.service,
          item.area,
          item.assignedAt.slice(0, 10),
          item.status === undefined ? item.vendorStage : leadStatusLabels[item.status],
          item.updateBy === undefined
            ? null
            : details.statusDeadline + istTime(item.updateBy, intent.language),
        ]
          .filter((x) => x !== null)
          .join(' | '),
      );
      return [c.leads, rows.length ? rows.join('\n') : c.empty, stamp, c.more].join('\n');
    }
    case 'READ_VENDOR_PROFILE': {
      if (![data.businessName, ...data.services, ...data.areas].every(safeLabel)) return null;
      return [
        details.profile,
        details.business + data.businessName,
        details.services + (data.services.length ? data.services.join(', ') : c.empty),
        details.areas + (data.areas.length ? data.areas.join(', ') : c.empty),
        details.office + (data.officeVerified ? details.yes : details.no),
        details.fast + (data.fastResponder ? details.yes : details.no),
        stamp,
        c.more,
      ].join('\n');
    }
    case 'READ_LEAD_CLAIMS': {
      if (
        data.items.some(
          (item) => !safeLabel(item.service) || (item.area !== null && !safeLabel(item.area)),
        )
      )
        return null;
      const rows = data.items.map((item) =>
        [
          item.service,
          item.area,
          leadStatusLabels[item.reason],
          claimStateLabels[intent.language][item.state],
          item.decidedAt === undefined
            ? null
            : details.decision + istTime(item.decidedAt, intent.language),
        ]
          .filter((x) => x !== null)
          .join(' | '),
      );
      return [details.claims, rows.length ? rows.join('\n') : c.empty, stamp, c.more].join('\n');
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
  if (binding.channel === 'WHATSAPP') {
    const policy = anishaLeadPolicyAnswer(text);
    if (policy !== null)
      return {
        actions: [],
        reply: { kind: 'TEXT', text: policy.text, citations: policy.citations, readReceiptIds: [] },
      };
  }
  const intent = classify(text);
  if (intent === null || binding.channel !== 'WHATSAPP') return handover(text, key);
  const readDeadline = deadline - 3500;
  if (clock() >= readDeadline) return handover(text, key);
  try {
    const list =
      intent.readType === 'READ_RECENT_LEADS' ||
      intent.readType === 'READ_RECENT_PAYMENTS' ||
      intent.readType === 'READ_RECENT_SUPPORT_TICKETS' ||
      intent.readType === 'READ_LEAD_CLAIMS';
    const rawReceipt = await core.read(
      binding,
      readDeadline,
      intent.readType,
      list ? { limit: 10 } : {},
    );
    // Validate even a substituted/injected port response: strict schemas reject
    // extra sensitive fields, malformed times and inconsistent signed stage pairs.
    // Parsing enforces the same literal tenant (quickfurno) and actor (ANISHA)
    // as the authenticated TurnBinding; the checks below bind the variable fields.
    const receipt = supportResponses.read.parse(rawReceipt);
    // The signed transport verifies this binding too; keep the planner fail-closed
    // for stale or incorrectly scoped injected port implementations.
    if (
      receipt.caller !== 'quickfurno-core' ||
      receipt.audience !== 'qf-jarvis' ||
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
