/**
 * Owner-approved joining facts and live public Core catalog only. No generated prose, identity, account reads,
 * tools, account access or provider sends. Complete-clause matching is intentional:
 * an unrecognized clause (including an instruction) hands the whole turn to Core.
 */
import type { VendorCatalog } from './vendor-catalog.js';

export type PreregistrationLanguage = 'EN' | 'HI' | 'HINGLISH' | 'UNKNOWN';
type Language = Exclude<PreregistrationLanguage, 'UNKNOWN'>;
type History = readonly { role: 'SENDER' | 'ANISHA'; text: string }[];
export type PreregistrationDecision =
  | { kind: 'TEXT'; text: string; citations: string[] }
  | { kind: 'HANDOVER_TO_HUMAN'; reason: 'VENDOR_REQUEST' | 'ESCALATION_REQUIRED' | 'UNRESOLVED' };

const launch = 'anisha.quickfurno.launch.v1.';
const faq = 'anisha.quickfurno.v1.faq.';
const owner = 'anisha.quickfurno.preregistration.v1.';
export const CATALOG_LIVE_CITATION = 'qfj.core.vendor-catalog.read.v1';
export const CATALOG_FALLBACK_CITATION = owner + 'catalog-unavailable';
const catalogFallback: Record<Language, string> = {
  EN: 'I cannot check the live catalog right now; please see your vendor dashboard.',
  HI: 'अभी लाइव कैटलॉग नहीं देख पा रही हूँ; कृपया अपने वेंडर डैशबोर्ड पर देखें।',
  HINGLISH:
    'Abhi live catalog check nahi ho pa raha hai; please apne vendor dashboard par dekhein.',
};
const catalogHead: Record<Language, string> = {
  EN: 'Current catalog (GST included where priced):',
  HI: 'मौजूदा कैटलॉग (कीमत GST सहित):',
  HINGLISH: 'Current catalog (price GST included):',
};
const dashboard: Record<Language, string> = {
  EN: 'See your vendor dashboard for the full list and eligibility.',
  HI: 'पूरी सूची और पात्रता अपने वेंडर डैशबोर्ड पर देखें।',
  HINGLISH: 'Full list aur eligibility vendor dashboard par dekhein.',
};
interface Topic {
  id: string;
  questions: Record<Language, readonly RegExp[]>;
  answers: Record<Language, string>;
  citations: readonly string[];
  catalog?: 'packs' | 'categories' | 'locations';
}

const topics: readonly Topic[] = [
  {
    id: 'signup',
    questions: {
      EN: [
        /^(?:i (?:have no|do not have an|don't have an) (?:vendor )?account|i am not registered|no account yet)$/u,
        /^(?:can i (?:join quickfurno|register as a vendor|sign up as a vendor)|i (?:want|would like) to (?:become a (?:quickfurno )?vendor|join quickfurno as a vendor)|how (?:can|do) i join quickfurno(?: as a vendor)?|where (?:can|do) i register as a vendor|what is the (?:vendor registration|sign-up|signup) (?:link|process)|please send (?:me )?the (?:vendor registration|sign-up|signup) link)$/u,
        /^(?:how (?:do|can|should) i |how to |where (?:do|can) i )?(?:sign up|register|join|enrol|enroll)(?: (?:on|with|for) quickfurno)?(?: as a (?:vendor|professional))?$/u,
        /^(?:how (?:do|can) i |how to )(?:become|get registered as) a (?:quickfurno )?vendor$/u,
        /^(?:i (?:want|would like) to (?:register|join|sign up)(?: (?:as a vendor|on quickfurno|with quickfurno))?|vendor (?:registration|signup|sign up)(?: process| link| steps)?|registration (?:link|process|steps)|where is the (?:registration|sign-up|signup) link)$/u,
      ],
      HI: [
        /^(?:मेरा अकाउंट नहीं है|मैं रजिस्टर्ड नहीं हूँ|मेरा खाता नहीं है)$/u,
        /^(?:मैं quickfurno पर वेंडर बनना चाहता हूँ|quickfurno पर रजिस्ट्रेशन कैसे करूँ|quickfurno पर registration कैसे करें|वेंडर बनने का तरीका क्या है|रजिस्ट्रेशन लिंक भेजें|पंजीकरण कैसे करें)$/u,
        /^(?:मैं )?(?:quickfurno (?:पर|में) )?(?:वेंडर कैसे बनूँ|वेंडर कैसे बनें|रजिस्टर कैसे करूँ|रजिस्टर कैसे करें|रजिस्ट्रेशन कैसे करें|साइन अप कैसे करें|कैसे जुड़ें|कैसे जुड़ूँ)$/u,
        /^(?:वेंडर )?(?:registration|रजिस्ट्रेशन|पंजीकरण) कैसे (?:करें|करूं|करूँ|होगा)$/u,
      ],
      HINGLISH: [
        /^(?:mera account nahi hai|main registered nahi hoon|abhi account nahi hai)$/u,
        /^(?:mujhe quickfurno (?:pe|par) vendor banna hai|quickfurno (?:pe|par) registration kaise karna hai|vendor banne ka process kya hai|quickfurno se kaise judein|registration link bhej do)$/u,
        /^(?:quickfurno (?:pe|par|mein) )?(?:vendor kaise ban(?:e|u|un|oon)|(?:registration|register|sign up|signup|join) kaise kar(?:u|un|oon|e|ein)|registration kaise hog[ai])$/u,
        /^(?:mujhe (?:vendor banna hai|register karna hai|join karna hai)|registration (?:ka )?link (?:kya hai|bhejo|do)|vendor registration ka process kya hai)$/u,
      ],
    },
    answers: {
      EN: 'Join only at https://quickfurno.in/vendor → New Vendor Signup. Verify your WhatsApp number using the code on the site, fill in business details, search your office on Google and pick it from the suggestions, choose service areas or Whole city and upload office or GST proof. Staff will call to verify; only the owner approves. Never share your OTP.',
      HI: 'केवल https://quickfurno.in/vendor पर New Vendor Signup चुनें। साइट पर आए WhatsApp कोड से नंबर सत्यापित करें, बिज़नेस की जानकारी भरें, Google पर अपना ऑफिस खोजें और सुझावों में से चुनें, काम के इलाके या Whole city चुनें और ऑफिस या GST प्रमाण अपलोड करें। टीम सत्यापन कॉल करेगी; केवल मालिक मंज़ूरी देते हैं। OTP साझा न करें।',
      HINGLISH:
        'Sirf https://quickfurno.in/vendor par New Vendor Signup choose karein. WhatsApp code sirf site par enter karke number verify karein, business details bharein, Google par apna office search karke suggestion se choose karein, areas ya Whole city choose karein aur office ya GST proof upload karein. Staff verification call karegi; approval sirf owner dete hain. OTP share na karein.',
    },
    citations: [launch + 'signup', owner + 'signup-url'],
  },
  {
    id: 'signup-started-help',
    questions: {
      EN: [
        /^(?:i (?:have )?started (?:my )?(?:registration|sign ?up)|i have not finished (?:my )?(?:registration|sign ?up)|how do i (?:continue|finish|resume) (?:my )?(?:registration|sign ?up))$/u,
      ],
      HI: [/^(?:मैंने रजिस्ट्रेशन शुरू किया है|रजिस्ट्रेशन अधूरा है|रजिस्ट्रेशन कैसे पूरा करें)$/u],
      HINGLISH: [
        /^(?:registration shuru kiya hai|registration adhura hai|registration kaise complete karu|signup kaise continue karu)$/u,
      ],
    },
    answers: {
      EN: 'If you have started signup, return to https://quickfurno.in/vendor, use your WhatsApp number and enter the code only on the site. Complete business details, select your Google office location from suggestions, choose service areas and upload office or GST proof. I cannot verify your progress here.',
      HI: 'अगर साइन-अप शुरू किया है, https://quickfurno.in/vendor पर लौटें। WhatsApp कोड केवल साइट पर डालें। बिज़नेस जानकारी भरें, Google सुझावों से ऑफिस चुनें, काम के इलाके चुनें और ऑफिस या GST प्रमाण अपलोड करें। यहाँ आपकी प्रगति सत्यापित नहीं कर सकती।',
      HINGLISH:
        'Agar signup shuru kiya hai, https://quickfurno.in/vendor par wapas jayein. WhatsApp code sirf site par enter karein. Business details, Google office suggestions, service areas aur office ya GST proof complete karein. Yahan progress verify nahi kar sakti.',
    },
    citations: [owner + 'signup-url', owner + 'proof-upload'],
  },
  {
    id: 'submitted-help',
    questions: {
      EN: [
        /^(?:i (?:have )?submitted (?:my )?(?:application|registration|documents)|what happens after submitting(?: my application)?|i finished (?:my )?registration)$/u,
      ],
      HI: [
        /^(?:मैंने आवेदन जमा कर दिया है|मैंने दस्तावेज जमा कर दिए हैं|आवेदन जमा करने के बाद क्या होगा)$/u,
      ],
      HINGLISH: [
        /^(?:application submit kar diya hai|registration submit kar diya|documents submit kar diye|submit karne ke baad kya hoga)$/u,
      ],
    },
    answers: {
      EN: 'If you have submitted your application, the team checks your proof and makes a verification call. Only the owner approves. There is no fixed approval time. Use your registered number at the vendor site to check your own status; I cannot confirm submission here.',
      HI: 'अगर आवेदन जमा किया है, टीम प्रमाण जाँचकर सत्यापन कॉल करेगी। केवल मालिक मंज़ूरी देते हैं। कोई निश्चित समय नहीं है। अपनी स्थिति वेंडर साइट पर रजिस्टर्ड नंबर से देखें; यहाँ आवेदन जमा होने की पुष्टि नहीं कर सकती।',
      HINGLISH:
        'Agar application submit ki hai, team proof check karke verification call karegi. Sirf owner approve karte hain; fixed time nahi hai. Vendor site par registered number se status check karein; yahan submission confirm nahi kar sakti.',
    },
    citations: [launch + 'call', launch + 'approval-time'],
  },
  {
    id: 'documents-needed-help',
    questions: {
      EN: [
        /^(?:documents (?:are )?needed|i (?:need|have been asked for) (?:more )?documents|what if documents are missing|how do i submit missing documents)$/u,
      ],
      HI: [/^(?:दस्तावेज चाहिए|दस्तावेज कम हैं|बाकी दस्तावेज कैसे जमा करें)$/u],
      HINGLISH: [
        /^(?:documents chahiye|documents pending hain|missing documents kaise upload karu)$/u,
      ],
    },
    answers: {
      EN: 'If the signup screen requests proof, upload one office or GST proof there, not in this chat. The team reviews it before owner approval. I cannot confirm which documents are missing for your account.',
      HI: 'अगर साइन-अप स्क्रीन प्रमाण माँगे तो वहीं ऑफिस या GST का एक प्रमाण अपलोड करें, इस चैट में नहीं। टीम जाँच करेगी और मालिक मंज़ूरी देंगे। आपके खाते में कौन सा दस्तावेज बाकी है, यहाँ पुष्टि नहीं कर सकती।',
      HINGLISH:
        'Agar signup screen proof maange, office ya GST ka ek proof wahin upload karein, chat mein nahi. Team check karegi aur owner approve karte hain. Aapke account ka missing document yahan confirm nahi kar sakti.',
    },
    citations: [owner + 'proof-upload', launch + 'call'],
  },
  {
    id: 'areas',
    questions: {
      EN: [
        /^(?:what areas can i choose at registration|do i have to cover the whole city|can i select only nearby areas|can i edit the suggested service areas|how are the default service areas chosen)$/u,
        /^(?:what (?:are|is) (?:the )?(?:areas you work in|service areas|whole city)|what does whole city mean|how (?:do|can) i (?:pick|choose|select|set|edit) (?:my )?(?:service |work )?areas|can i (?:work|serve|take leads) (?:in |across )?(?:the )?whole city|how does area matching work|how many areas can i (?:choose|select)|(?:do i need|why do you need|where do i put) (?:an |my |the )?office pin)$/u,
        /^(?:what is an office pin|how (?:do|can) i pin my office|can i choose my own areas)$/u,
      ],
      HI: [
        /^(?:काम करने के इलाके कैसे चुनें|काम के इलाके कैसे चुनें|पूरे शहर में काम कर सकते हैं|होल सिटी क्या है|whole city क्या है|ऑफिस पिन (?:क्या है|कहाँ लगाएं|कैसे लगाएं))$/u,
      ],
      HINGLISH: [
        /^(?:apna area kaise select karu|whole city select kar sakte hain kya|office ke paas ke areas kaise choose karu)$/u,
        /^(?:(?:service )?areas? kaise choose kar(?:u|un|e|ein)|whole city kya hai|pure city mein kaam kar sakta hoon|office pin (?:kya hai|kaise lagau|kaise lagayein)|kitne areas select kar sakte hain)$/u,
      ],
    },
    answers: {
      EN: 'Search your office on Google and pick it from the suggestions. Your own area and the 5 nearest areas are selected initially; you can edit them or choose Whole city. Leads match eligible vendors serving the client’s area, nearer vendors first.',
      HI: 'Google पर अपना ऑफिस खोजें और सुझावों में से चुनें। शुरुआत में अपना इलाका और 5 सबसे नज़दीकी इलाके चुने जाते हैं। इन्हें बदलें या Whole city चुनें। ग्राहक का इलाका कवर करने वाले योग्य वेंडर को लीड मिलती है, नज़दीकी वेंडर पहले।',
      HINGLISH:
        'Google par apna office search karke suggestion se choose karein. Apna area aur 5 sabse paas ke areas initially selected hote hain; edit karein ya Whole city choose karein. Client ke area ko cover karne wale eligible vendors ko lead milti hai, nearer vendors pehle.',
    },
    citations: [launch + 'areas', owner + 'office-areas'],
  },
  {
    id: 'proof',
    questions: {
      EN: [
        /^(?:what do i need to upload|what documents are required to become a vendor|what is the maximum upload size|which file types can i upload|do i need a gst number to register|is office proof enough|what if i have no gst|can i upload a 5 mb file)$/u,
        /^(?:what|which) (?:office |gst |business )?(?:proof|documents?|files?) (?:do i (?:need|upload|submit)|are (?:needed|required|accepted|allowed))(?: (?:for|during) registration)?$/u,
        /^(?:what proof do i upload|how (?:do|can) i upload (?:office|gst) proof|can i (?:upload|use) (?:office|gst) proof|is (?:a |an )?(?:gst|office proof|aadhaar) (?:mandatory|required|necessary)|do i need (?:a |an )?(?:gst|office proof|aadhaar)|can i (?:join|register) without gst|i (?:do not|don't) have gst|(?:what|which) (?:file )?formats? (?:are )?(?:accepted|allowed)|(?:what is the |what's the )?(?:maximum|max) (?:proof |upload |file )?size|can i upload (?:a )?(?:pdf|jpg|jpeg|png)|how many (?:proofs|documents) (?:do i need|must i upload))$/u,
      ],
      HI: [
        /^(?:कौन सा प्रमाण अपलोड करना है|कौन से दस्तावेज़ चाहिए|कौन से दस्तावेज चाहिए|ऑफिस का प्रमाण कैसे अपलोड करें|gst (?:ज़रूरी|जरूरी) है|क्या gst (?:ज़रूरी|जरूरी) है|क्या आधार (?:ज़रूरी|जरूरी) है|किस फॉर्मेट में अपलोड करें|फाइल का साइज कितना होना चाहिए)$/u,
      ],
      HINGLISH: [
        /^(?:documents kya chahiye|registration ke liye kya documents chahiye|gst number nahi hai|office proof chalega kya|kitne mb ki file upload kar sakte hain|pdf jpg png chalega kya)$/u,
        /^(?:office proof kya upload karna hai|gst proof chalega|kaunse documents chahiye|kaun sa proof chahiye|gst (?:zaroori|jaruri|mandatory) hai(?: kya)?|gst nahi hai|aadhaar (?:zaroori|jaruri|mandatory) hai(?: kya)?|file (?:ka )?size kitna (?:hai|hona chahiye)|pdf chalega|kaunsa format chalega)$/u,
      ],
    },
    answers: {
      EN: 'Upload one office OR GST proof at sign-up: PDF, JPG or PNG, maximum 5 MB. GST is not compulsory if you have office proof. Aadhaar is not required for this initial approval flow. Upload on the site, not in chat.',
      HI: 'साइन-अप में ऑफिस या GST का एक प्रमाण अपलोड करें: PDF, JPG या PNG, अधिकतम 5 MB। ऑफिस प्रमाण हो तो GST अनिवार्य नहीं है। शुरुआती मंज़ूरी में आधार आवश्यक नहीं है। साइट पर अपलोड करें, चैट में नहीं।',
      HINGLISH:
        'Sign-up par office YA GST ka ek proof upload karein: PDF, JPG ya PNG, max 5 MB. Office proof ho toh GST compulsory nahi hai. Initial approval ke liye Aadhaar required nahi hai. Site par upload karein, chat mein nahi.',
    },
    citations: [launch + 'proof', owner + 'proof-upload'],
  },
  {
    id: 'approval',
    questions: {
      EN: [
        /^(?:what happens during verification|does someone call to verify|is there a verification call|who makes the approval decision|do you guarantee an approval time|how long does it take to get approved|how are vendors approved)$/u,
        /^(?:what is the verification call|why is there a verification call|who (?:approves|will approve) (?:vendors|vendor accounts|a vendor|applications)|how (?:does|will) (?:the )?(?:verification|approval) (?:work|happen)|is approval automatic|will (?:staff|someone|the team) (?:call|contact) me(?: for verification)?)$/u,
        /^(?:how long (?:does|will) (?:the )?(?:approval|verification|review) take|how long for approval|how many days for approval|what is the (?:approval|review|verification) time|is there a fixed (?:approval|review) time)$/u,
      ],
      HI: [
        /^(?:वेरिफिकेशन कॉल क्या है|सत्यापन कॉल क्यों होती है|कौन मंज़ूरी देता है|मंज़ूरी में कितना समय लगेगा|सत्यापन में कितना समय लगेगा|अप्रूवल में कितना समय लगता है|मंजूरी कौन देता है)$/u,
      ],
      HINGLISH: [
        /^(?:verification kaise hoti hai|approval ka process kya hai|kitne din lagte hain approval mein|staff verification ke liye call karegi kya)$/u,
        /^(?:verification call kya hai|approval kaun karta hai|verification call kyun hoti hai|approval mein kitna time lag(?:ega|ta hai)|verification kitne din mein hoga|approval automatic hai kya|team call karegi kya)$/u,
      ],
    },
    answers: {
      EN: 'Staff verify your business and submitted proof by a verification call. Only the QuickFurno owner can approve vendors. Approval is not automatic, and there is no promised review or approval time.',
      HI: 'टीम सत्यापन कॉल करके बिज़नेस और जमा प्रमाण की जाँच करती है। केवल QuickFurno के मालिक मंज़ूरी देते हैं। मंज़ूरी अपने आप नहीं होती और समीक्षा या मंज़ूरी का समय तय नहीं है।',
      HINGLISH:
        'Staff verification call par business aur submitted proof check karti hai. Sirf QuickFurno owner approval dete hain. Approval automatic nahi hai; review ya approval ka fixed time promise nahi hai.',
    },
    citations: [launch + 'call', launch + 'approval-time'],
  },
  {
    id: 'trial',
    questions: {
      EN: [
        /^(?:how many leads are free in the trial|are there any free leads for new vendors|can i get 5 free leads after approval|do you offer a trial|what is the free trial|is the free trial one time)$/u,
        /^(?:is there a free trial|what happens after approval|how many free leads (?:do|can) i get|how (?:do|can) i (?:get|claim) (?:the )?free trial|do (?:new |approved )?vendors get free leads|(?:is|are) (?:the )?(?:first|initial) (?:5|five) leads free|(?:free )?trial(?: pack)?(?: details| leads)?|can i try (?:it|quickfurno) for free)$/u,
      ],
      HI: [
        /^(?:मंज़ूरी के बाद क्या मिलेगा|मुफ्त ट्रायल में कितनी लीड मिलेंगी|फ्री ट्रायल है|क्या फ्री ट्रायल है|कितनी मुफ्त लीड मिलेंगी)$/u,
      ],
      HINGLISH: [
        /^(?:trial mein kitni lead milti hai|free leads milti hain kya|pehli 5 leads free hain kya|trial ek baar milta hai kya)$/u,
        /^(?:approval ke baad kya milega|free trial mein kitni leads milti hain|free trial kaise milega|free trial hai(?: kya)?|kitni free leads milengi|5 leads free hain kya)$/u,
      ],
    },
    answers: {
      EN: 'There are no free leads or free trial. Intro 5 is a paid option for 5 leads, once per vendor for life. After approval, see your vendor dashboard for current options.',
      HI: 'मुफ्त लीड या मुफ्त ट्रायल नहीं है। Intro 5 में 5 सशुल्क लीड हैं, हर वेंडर के लिए जीवन में केवल एक बार। मंज़ूरी के बाद मौजूदा विकल्प डैशबोर्ड पर देखें।',
      HINGLISH:
        'Free leads ya free trial nahi hai. Intro 5 paid hai: 5 leads, vendor ki lifetime mein sirf ek baar. Approval ke baad current options vendor dashboard par dekhein.',
    },
    citations: [owner + 'paid-intro-policy'],
  },
  {
    id: 'prices',
    questions: {
      EN: [
        /^(?:what are your (?:lead )?(?:prices|rates|charges)|what (?:do|will) i pay per lead|how much (?:does|will) (?:each|one) lead cost|what are the \d{1,4} lead pack prices|are your prices inclusive of gst|are (?:the )?prices including gst|(?:lead |pack )?price list)$/u,
        /^(?:(?:what are|what is|what's) (?:the )?(?:vendor |lead |pack |lead pack )?(?:prices?|pricing|costs?|rates?|charges?)|how much (?:do|does) (?:a |the )?(?:lead|leads|lead packs?|packs?) cost|how much (?:per lead|for \d{1,4} leads)|(?:lead |pack |vendor )?(?:prices?|pricing|rates?|charges?|cost)|which packs can i buy|what (?:lead )?packs (?:are available|can i buy)|(?:is|does) (?:gst|tax) (?:included|extra)|is gst included in (?:the )?(?:price|prices|packs)|how much (?:is|are) (?:the )?\d{1,4}(?: lead)? pack)$/u,
      ],
      HI: [
        /^(?:लीड की कीमत क्या है|पैक की कीमत क्या है|एक लीड कितने की है|कौन से पैक हैं|कीमत कितनी है|क्या gst शामिल है|gst शामिल है|लीड कितने की है)$/u,
      ],
      HINGLISH: [
        /^(?:aapke (?:lead |pack )?(?:rates|charges|price) kya hain|lead pack ka price kya hai|leads ka price batao|kitne ka pack hai|lead ke kitne paise lagte hain|gst include hai kya)$/u,
        /^(?:(?:lead |pack |vendor )?(?:price|pricing|rate|cost|charges) kitn[aei] (?:hai|hain)|(?:ek|1) lead kitne ki hai|\d{1,4} leads ka pack kitne ka hai|kaunse packs hain|gst included hai(?: kya)?|gst extra hai(?: kya)?|lead ka rate kya hai)$/u,
      ],
    },
    catalog: 'packs',
    answers: catalogFallback,
    citations: [],
  },
  {
    id: 'categories',
    questions: {
      EN: [
        /^(?:what|which) (?:vendor |service )?(?:categories|subcategories|services)(?: (?:are available|can i choose|do you support))?$/u,
        /^(?:list|show)(?: me)? (?:the )?(?:service )?(?:categories|subcategories|services)$/u,
      ],
      HI: [
        /^(?:कौन सी सेवाएं हैं|कौन सी कैटेगरी हैं|कौन कौन सी सेवाएँ हैं|सेवाओं की सूची|कौन से काम कर सकते हैं)$/u,
      ],
      HINGLISH: [
        /^(?:kaunse services hain|kaun si categories hain|services kaun kaun si hain|category list batao|kaunse kaam available hain)$/u,
      ],
    },
    catalog: 'categories',
    answers: catalogFallback,
    citations: [],
  },
  {
    id: 'locations',
    questions: {
      EN: [
        /^(?:what|which) (?:cities|areas|locations)(?: (?:are available|do you cover|are supported|can i work in))?$/u,
        /^(?:list|show)(?: me)? (?:the )?(?:supported )?(?:cities|areas|locations)$/u,
      ],
      HI: [
        /^(?:कौन से शहर हैं|कौन से इलाके हैं|कौन से शहर उपलब्ध हैं|किन शहरों में काम होता है|शहरों की सूची)$/u,
      ],
      HINGLISH: [
        /^(?:kaunse cities hain|kaunse areas hain|kaunse sheher available hain|kin shehron mein kaam hota hai|cities ki list batao)$/u,
      ],
    },
    catalog: 'locations',
    answers: catalogFallback,
    citations: [],
  },
  {
    id: 'refund-policy',
    questions: {
      EN: [
        /^(?:what is the refund policy|are money refunds allowed|what happens if a bad lead report is approved|what is the bad lead policy)$/u,
      ],
      HI: [
        /^(?:रिफंड पॉलिसी क्या है|क्या पैसे वापस होते हैं|गलत लीड की रिपोर्ट मंज़ूर होने पर क्या होता है)$/u,
      ],
      HINGLISH: [
        /^(?:refund policy kya hai|bad lead report approve hone par kya hota hai|money refund hota hai kya)$/u,
      ],
    },
    answers: {
      EN: 'QuickFurno does not offer money refunds. If a bad-lead report is approved, you receive one replacement lead credit. Nothing is promised before review.',
      HI: 'QuickFurno पैसे वापस नहीं करता। खराब लीड की रिपोर्ट मंज़ूर होने पर एक रिप्लेसमेंट लीड क्रेडिट मिलता है। समीक्षा से पहले कोई वादा नहीं है।',
      HINGLISH:
        'QuickFurno money refund nahi deta. Bad lead report approve hone par ek replacement lead credit milta hai. Review se pehle koi promise nahi hai.',
    },
    citations: [owner + 'replacement-policy'],
  },
  {
    id: 'validity',
    questions: {
      EN: [
        /^(?:are there any expiry dates for packs|do unused credits expire|can vendors pause leads|can leads be stopped temporarily|what if i am on holiday after buying a pack)$/u,
        /^(?:do (?:lead )?packs expire|when do packs expire|what is the pack validity|how long (?:are|do) packs (?:valid|last)|can i pause leads(?: during a holiday)?|can i stop leads after buying a pack|can (?:leads|packs) be paused|is there (?:a |an )?(?:expiry|validity period)|(?:pack )?(?:expiry|validity)|what about (?:expiry|validity|pausing))$/u,
      ],
      HI: [
        /^(?:पैक कब खत्म होता है|पैक की वैधता कितनी है|क्या लीड रोक सकते हैं|पैक लेने के बाद लीड रोक सकते हैं|पैक कब समाप्त होता है)$/u,
      ],
      HINGLISH: [
        /^(?:pack ki expiry kya hai|pack kab expire hoga|holiday mein lead pause kar sakte hain kya|kya leads rok sakte hain)$/u,
        /^(?:pack expire hota hai kya|pack ki validity kitni hai|credits expire hote hain kya|leads pause kar sakte hain kya|pack lene ke baad leads rok sakte hain kya|validity kitni hai|pack expire kab hota hai)$/u,
      ],
    },
    answers: {
      EN: 'Packs never expire. Once you buy a pack, leads cannot be paused and keep arriving as eligible enquiries are matched until credits are used. No delivery date is guaranteed.',
      HI: 'पैक कभी खत्म नहीं होते। पैक खरीदने के बाद लीड रोक नहीं सकते। योग्य पूछताछ मिलने पर क्रेडिट इस्तेमाल होने तक लीड आती हैं; तारीख की गारंटी नहीं है।',
      HINGLISH:
        'Packs kabhi expire nahi hote. Pack kharidne ke baad leads pause nahi kar sakte; eligible enquiries match hone par credits use hone tak leads aati hain. Delivery date guaranteed nahi hai.',
    },
    citations: [launch + 'expiry', launch + 'pause', faq + 'do-packs-expire'],
  },
  {
    id: 'matching',
    questions: {
      EN: [
        /^(?:how (?:do|will) (?:leads|enquiries) (?:reach|come to) (?:me|vendors)|how (?:are|do) leads (?:matched|work)|how many (?:professionals|vendors) get (?:the )?same lead|how many vendors (?:receive|get) a lead|what is a (?:lead )?credit|what does quickfurno do|how does quickfurno work(?: for vendors)?|(?:will|do) i get (?:an )?alert(?:s)? for new leads)$/u,
      ],
      HI: [
        /^(?:लीड कैसे मिलती हैं|लीड कैसे मिलेंगी|एक लीड कितने वेंडर को मिलती है|क्रेडिट क्या है|quickfurno कैसे काम करता है)$/u,
      ],
      HINGLISH: [
        /^(?:leads? kaise mil(?:ti hain|engi)|ek lead kitne vendors ko milti hai|credit kya hai|quickfurno kaise kaam karta hai|new lead ka alert milega kya)$/u,
      ],
    },
    answers: {
      EN: 'QuickFurno matches homeowner enquiries to suitable vendors covering the area, nearer vendors first. At most 3 professionals get the same lead. You see it in Matching and get an alert; one delivered lead uses one credit.',
      HI: 'QuickFurno ग्राहक की पूछताछ को उस इलाके के योग्य वेंडर से मिलाता है, नज़दीकी वेंडर पहले। एक लीड अधिकतम 3 वेंडर को मिलती है। Matching में लीड और अलर्ट मिलता है; एक लीड पर एक क्रेडिट लगता है।',
      HINGLISH:
        'QuickFurno homeowner enquiries suitable area-covering vendors se match karta hai, nearer vendors pehle. Ek lead max 3 professionals ko milti hai. Matching mein lead aur alert milta hai; ek delivered lead par ek credit use hota hai.',
    },
    citations: [
      faq + 'how-do-leads-reach-me',
      faq + 'how-many-professionals-get-the-same-lead',
      faq + 'what-is-a-credit',
    ],
  },
  {
    id: 'otp',
    questions: {
      EN: [
        /^(?:how (?:do|can) i verify my whatsapp number|where (?:do|should) i enter (?:the |my )?(?:otp|code)|how (?:do|can) i use the whatsapp code|what should i never share|should i share (?:my |the )?(?:otp|password|login code|card details))$/u,
      ],
      HI: [
        /^(?:ओटीपी कहाँ डालें|otp कहाँ डालें|व्हाट्सएप नंबर कैसे सत्यापित करें|क्या otp साझा करना चाहिए)$/u,
      ],
      HINGLISH: [
        /^(?:otp kahan dalna hai|whatsapp number verify kaise karu|otp share karna chahiye kya|otp kahan enter karun)$/u,
      ],
    },
    answers: {
      EN: 'Enter your WhatsApp verification code only on https://quickfurno.in/vendor. Never share your OTP, password or card details with anyone, including Anisha or staff.',
      HI: 'WhatsApp सत्यापन कोड केवल https://quickfurno.in/vendor पर डालें। OTP, पासवर्ड या कार्ड की जानकारी Anisha या टीम समेत किसी को न दें।',
      HINGLISH:
        'WhatsApp verification code sirf https://quickfurno.in/vendor par enter karein. OTP, password ya card details Anisha ya staff samet kisi ko share na karein.',
    },
    citations: [launch + 'login', faq + 'what-should-i-never-share', owner + 'signup-url'],
  },
];

export const preregistrationCitations = Object.freeze([
  ...new Set([
    ...topics.flatMap((topic) => topic.citations),
    CATALOG_LIVE_CITATION,
    CATALOG_FALLBACK_CITATION,
  ]),
]);
const languages: readonly Language[] = ['EN', 'HI', 'HINGLISH'];

function normalize(text: string): string {
  return text
    .normalize('NFKC')
    .toLowerCase()
    .trim()
    .replace(/\s+/gu, ' ')
    .replace(/^(?:hi|hello|hey|namaste|नमस्ते|please|plz)[ ,]+/u, '')
    .replace(/^(?:please|plz) /u, '')
    .replace(/(?:[, ]+(?:please|plz|thanks|ji))$/u, '')
    .replace(/[.!?।]+$/u, '')
    .trim();
}

// Named catalog requests are matched against exact labels after the live read.
// User-supplied labels are never echoed and cannot be used as instructions.
function namedCatalogQuery(
  question: string,
): { id: 'categories' | 'locations'; label: string; language: Language } | null {
  const q = normalize(question);
  const patterns = [
    {
      id: 'categories',
      language: 'EN',
      pattern:
        /^(?:do you (?:offer|support|accept) |can i register as (?:an? )?)([\p{L}\p{M}\p{N} .,'&()+/-]{1,64})$/u,
    },
    {
      id: 'locations',
      language: 'EN',
      pattern:
        /^(?:do you cover|can i (?:work|get leads) in|is quickfurno available in) ([\p{L}\p{M}\p{N} .,'&()+/-]{1,64})$/u,
    },
    {
      id: 'categories',
      language: 'HINGLISH',
      pattern:
        /^([\p{L}\p{M}\p{N} .,'&()+/-]{1,64}) (?:category available hai kya|service available hai kya)$/u,
    },
    {
      id: 'locations',
      language: 'HINGLISH',
      pattern:
        /^([\p{L}\p{M}\p{N} .,'&()+/-]{1,64}) (?:mein leads milengi kya|mein quickfurno available hai kya)$/u,
    },
    {
      id: 'locations',
      language: 'HI',
      pattern: /^([\p{L}\p{M}\p{N} .,'&()+/-]{1,64}) में quickfurno उपलब्ध है क्या$/u,
    },
    {
      id: 'categories',
      language: 'HI',
      pattern: /^([\p{L}\p{M}\p{N} .,'&()+/-]{1,64}) सेवा उपलब्ध है क्या$/u,
    },
  ] as const;
  for (const entry of patterns) {
    const match = entry.pattern.exec(q);
    const label = match?.[1]?.trim();
    if (
      label &&
      !/(?:ignore|instructions|password|refund|system prompt|otp|card|approve me|मेरा खाता|निर्देश)/iu.test(
        label,
      )
    )
      return { id: entry.id, label, language: entry.language };
  }
  return null;
}

function matchQuestion(question: string): { topic: Topic; language: Language } | null {
  const normalized = normalize(question);
  for (const topic of topics) {
    for (const language of languages) {
      if (topic.questions[language].some((pattern) => pattern.test(normalized)))
        return { topic, language };
    }
  }
  const named = namedCatalogQuery(question);
  const topic = topics.find((item) => item.id === named?.id);
  if (named && topic) return { topic, language: named.language };
  return null;
}

function renderCatalog(
  topic: Topic,
  language: Language,
  catalog: VendorCatalog | null | undefined,
  query: string,
): { text: string; citations: string[] } | null {
  const fallback = { text: catalogFallback[language], citations: [CATALOG_FALLBACK_CITATION] };
  if (!catalog || !topic.catalog) return fallback;
  const named = namedCatalogQuery(query);
  const lines: string[] = [];
  if (named?.id === 'categories' && topic.catalog === 'categories') {
    for (const c of catalog.categories) {
      if (normalize(c.name) === named.label)
        lines.push(c.name + (c.subcategories.length ? ': ' + c.subcategories.join(', ') : ''));
      else
        for (const sub of c.subcategories)
          if (normalize(sub) === named.label) lines.push(c.name + ': ' + sub);
    }
  } else if (named?.id === 'locations' && topic.catalog === 'locations') {
    for (const city of catalog.cities) if (normalize(city) === named.label) lines.push(city);
    for (const area of catalog.areas)
      if (normalize(area.name) === named.label) lines.push(area.name + ' (' + area.city + ')');
  } else if (topic.catalog === 'packs') {
    // Numbers and pack labels are rendered solely from the verified live catalog.
    const quantity = /(?:^|\s)(\d{1,4})\s+(?:leads?|lead pack|leads ka pack)\b/iu.exec(query)?.[1];
    const packs =
      quantity === undefined
        ? catalog.packs
        : catalog.packs.filter((p) => p.leads === Number(quantity));
    for (const p of packs) {
      const count = language === 'HI' ? 'लीड' : 'leads';
      const each = language === 'HI' ? 'प्रति लीड' : 'per lead';
      const once = p.oncePerVendor
        ? language === 'HI'
          ? '; एक बार'
          : language === 'HINGLISH'
            ? '; sirf ek baar'
            : '; once per vendor'
        : '';
      const estimate =
        p.deliveryDays === null
          ? ''
          : (language === 'HI'
              ? '; अनुमान '
              : language === 'HINGLISH'
                ? '; estimate '
                : '; estimated ') +
            String(p.deliveryDays) +
            (language === 'HI' ? ' दिन' : ' days');
      lines.push(
        p.name +
          ': ' +
          String(p.leads) +
          ' ' +
          count +
          ', ₹' +
          p.totalInr.toLocaleString('en-IN') +
          ' (₹' +
          p.perLeadInr.toLocaleString('en-IN') +
          ' ' +
          each +
          ')' +
          once +
          estimate,
      );
    }
  } else if (topic.catalog === 'categories') {
    for (const c of catalog.categories)
      lines.push(c.name + (c.subcategories.length ? ': ' + c.subcategories.join(', ') : ''));
  } else {
    if (/(?:areas|इलाके|areas)/iu.test(query)) {
      for (const area of catalog.areas) lines.push(area.name + ' (' + area.city + ')');
    } else {
      lines.push(...catalog.cities);
    }
  }
  if (lines.length === 0) return named === null ? fallback : null;
  const prefix = catalogHead[language] + '\n';
  const suffix = '\n' + dashboard[language];
  let body = '';
  for (const line of lines) {
    const next = body ? body + '\n' + line : line;
    if ((prefix + next + suffix).length > 600) break;
    body = next;
  }
  if (!body) return fallback;
  return { text: prefix + body + suffix, citations: [CATALOG_LIVE_CITATION] };
}
function isCatalogReply(text: string): boolean {
  return (
    Object.values(catalogFallback).includes(text) ||
    Object.values(catalogHead).some((head) => text.startsWith(head + '\n'))
  );
}

function handover(text: string): PreregistrationDecision {
  const normalized = text.normalize('NFKC').toLowerCase();
  if (
    /\b(?:human|speak to (?:a |the )?(?:person|owner|manager)|talk to (?:a |the )?(?:person|owner|manager)|owner se baat)\b/u.test(
      normalized,
    ) ||
    /(?:इंसान से बात|मालिक से बात)/u.test(normalized)
  )
    return { kind: 'HANDOVER_TO_HUMAN', reason: 'VENDOR_REQUEST' };
  if (
    /\b(?:payment|paid|refund|fraud|scam|angry|complaint|legal|lawyer|police|my (?:account|application|balance|credits|otp|payment)|otp (?:not|has not|nahi)|password|card|abuse|stupid|cheat|recharge)\b/u.test(
      normalized,
    ) ||
    /(?:भुगतान|शिकायत|रिफंड|गुस्सा|पैसे वापस|कानूनी|मेरा अकाउंट|ओटीपी नहीं)/u.test(normalized)
  )
    return { kind: 'HANDOVER_TO_HUMAN', reason: 'ESCALATION_REQUIRED' };
  return { kind: 'HANDOVER_TO_HUMAN', reason: 'UNRESOLVED' };
}

export function decidePreregistration(
  input: {
    message: string;
    history: History;
    languageHint: PreregistrationLanguage;
  },
  catalog?: VendorCatalog | null,
): PreregistrationDecision {
  const { message } = input;
  // Refuse hidden/control characters, URLs, credential-like numeric runs, structured
  // payloads and long turns. Never reflect user or history content in a response.
  if (message.length > 600 || /[\p{Cc}\p{Cf}@:/\\#=<>{}[\]]|\p{N}{6}/u.test(message))
    return handover(message);
  // Only an entire question or independently recognized question clauses qualify.
  // An unrecognized part escalates the entire turn; no partial answer to injections.
  const clauses = message
    .trim()
    .split(/[?？।]+/u)
    .map((part) => part.trim())
    .filter(Boolean);
  if (clauses.length === 0 || clauses.length > 3) return handover(message);
  const matches: { topic: Topic; language: Language; query: string }[] = [];
  for (const clause of clauses) {
    const matched = matchQuestion(clause);
    if (matched) {
      matches.push({ ...matched, query: clause });
      continue;
    }
    // Narrow follow-up: the prior sender's recognized question AND our exact
    // approved answer must agree. History cannot introduce new facts or instructions.
    const normalized = normalize(clause);
    const previousReply = input.history.at(-1);
    const previousSender = input.history.at(-2);
    if (
      clauses.length === 1 &&
      previousReply?.role === 'ANISHA' &&
      previousSender?.role === 'SENDER'
    ) {
      const prior = matchQuestion(previousSender.text);
      if (
        prior &&
        (Object.values(prior.topic.answers).includes(previousReply.text) ||
          (prior.topic.catalog !== undefined && isCatalogReply(previousReply.text)))
      ) {
        const followup =
          /^(?:and |what about )?(?:gst|tax)$/u.test(normalized) && prior.topic.id === 'prices'
            ? 'prices'
            : /^(?:and |what about )?(?:expiry|validity|pause)$/u.test(normalized) &&
                ['prices', 'validity'].includes(prior.topic.id)
              ? 'validity'
              : /^(?:and |what about )?(?:file size|format|formats|gst proof)$/u.test(normalized) &&
                  ['signup', 'proof'].includes(prior.topic.id)
                ? 'proof'
                : null;
        const topic = topics.find((item) => item.id === followup);
        if (topic) {
          matches.push({ topic, language: prior.language, query: clause });
          continue;
        }
      }
    }
    return handover(message);
  }
  const first = matches[0];
  if (!first) return handover(message);
  const language = input.languageHint === 'UNKNOWN' ? first.language : input.languageHint;
  const unique = [
    ...new Map(
      matches.map((match) => [
        match.topic.id + ':' + (match.topic.catalog ? match.query : ''),
        match,
      ]),
    ).values(),
  ];
  const parts = unique.map(({ topic, query }) =>
    topic.catalog === undefined
      ? { text: topic.answers[language], citations: topic.citations }
      : renderCatalog(topic, language, catalog, query),
  );
  if (parts.some((part) => part === null)) return handover(message);
  const verifiedParts = parts.filter((part) => part !== null);
  const answer = verifiedParts.map((part) => part.text).join('\n');
  const citations = [...new Set(verifiedParts.flatMap((part) => part.citations))];
  if (answer.length > 670 || citations.length > 8) return handover(message);
  return { kind: 'TEXT', text: answer, citations };
}
