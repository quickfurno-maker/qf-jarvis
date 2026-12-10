/** Pure, deterministic lead-rescue classification. Never sends, reads account data or
 * authorizes a change. Core owns delivery, opt-out, vendor actions and the actual call window. */
export type RescueLanguage = 'EN' | 'HI' | 'HINGLISH';
export type RescueSlot = 'within_2h' | 'this_evening' | 'tomorrow_morning' | 'tomorrow_evening';
export type RescueIntent =
  | 'spoke'
  | 'book_call'
  | 'message_first'
  | 'remind_tomorrow'
  | 'not_needed'
  | 'stop'
  | 'question'
  | 'unclear';
export type RescueDecision =
  | { intent: 'book_call'; slot: RescueSlot; replyText: string; handover: false }
  | { intent: Exclude<RescueIntent, 'book_call'>; replyText: string; handover: boolean };
const replies = {
  spoke: [
    'Thank you for confirming you have spoken with a vendor.',
    'धन्यवाद, आपने वेंडर से बात होने की पुष्टि की।',
    'Thank you, aapne confirm kiya ki vendor se baat ho gayi hai.',
  ],
  message_first: [
    'I have noted that you prefer a message before a call.',
    'मैंने नोट किया है कि आप कॉल से पहले मैसेज चाहते हैं।',
    'Maine note kiya hai ki aap call se pehle message chahte hain.',
  ],
  remind_tomorrow: [
    'I have noted your preference to follow up tomorrow.',
    'मैंने कल संपर्क करने की आपकी पसंद नोट की है।',
    'Maine kal follow-up karne ki aapki preference note ki hai.',
  ],
  not_needed: [
    'Thank you for letting us know you no longer need this service.',
    'बताने के लिए धन्यवाद कि अब आपको इस सेवा की जरूरत नहीं है।',
    'Batane ke liye thank you ki ab aapko ye service nahi chahiye.',
  ],
  stop: [
    'I have noted your request to stop messages.',
    'मैंने संदेश बंद करने का आपका अनुरोध नोट कर लिया है।',
    'Messages band karne ki aapki request maine note kar li hai.',
  ],
  question: [
    'I am Riya from QuickFurno, checking whether you connected with a vendor for your request.',
    'मैं QuickFurno से रिया हूँ। जानना चाहती हूँ कि आपके अनुरोध पर वेंडर से बात हुई या नहीं।',
    'Main QuickFurno se Riya hoon. Check kar rahi hoon ki aapki request par vendor se baat hui ya nahi.',
  ],
  unclear: [
    'I will ask the QuickFurno team to review your reply.',
    'मैं QuickFurno टीम से आपके जवाब की समीक्षा करने को कहूँगी।',
    'Main QuickFurno team se aapka reply review karne ko kahungi.',
  ],
  book_call: [
    'I have noted your preferred call window. QuickFurno will review it; a call time is not confirmed.',
    'मैंने कॉल के लिए आपकी पसंद नोट की है। QuickFurno इसकी समीक्षा करेगा; समय अभी तय नहीं है।',
    'Maine aapki call window preference note ki hai. QuickFurno review karega; call time confirm nahi hai.',
  ],
} as const;

const normalize = (value: string) =>
  value
    .normalize('NFKC')
    .toLowerCase()
    .trim()
    .replace(/[’‘]/gu, "'")
    .replace(/[.!?।]+$/gu, '')
    .replace(/\s+/gu, ' ')
    .trim();

const escalation =
  /(?:\b(?:refund|money|cash|payment|paid|rupees?|charge|complaint|fraud|scam|cheat(?:ed|ing)?|harass(?:ed|ment)?|abuse|abusive|fuck|idiot|stupid|bastard|paisa|paise|rupaye|shikayat|dhokha|gaali|gali)\b|[₹$€]|पैस[ाे]|रुप[यए]|रिफंड|शिकायत|धोख|गाली|भुगतान|बदतमीज|परेशान)/iu;
// An explicit opt-out takes precedence over non-STOP classification. Mixed
// STOP + complaint remains STOP with handover; Core must honor the opt-out.
const stop =
  /^(?:stop(?: all)?(?: messages| calls| contacting me)?|unsubscribe|opt out|do not (?:contact|message|call) me(?: again)?|don't (?:contact|message|call) me(?: again)?|no more (?:messages|calls)|(?:message|call|messages|calls) (?:mat karo|band karo|band karein)|mujhe (?:message|call) mat karo|मैसेज बंद करो|संदेश बंद करें|मुझे (?:कॉल|मैसेज|संदेश) मत (?:करो|करें)|बंद करो)(?:[,;.!?।]+\s*.*)?$/u;
const spoke =
  /^(?:yes[,]? (?:we|i) (?:spoke|talked)|haan (?:humne )?baat (?:ki|ho gayi(?: hai)?)|हाँ बात हो गई(?: है)?|already (?:spoke|talked)(?: to (?:the )?vendor)?|(?:i )?(?:spoke|talked)(?: to (?:the )?vendor)? already|(?:i )?have (?:already )?spoken(?: to (?:the )?vendor)?|(?:yes )?(?:i )?(?:spoke|talked) to (?:the )?vendor|baat ho gayi(?: hai)?|vendor se baat ho gayi(?: hai)?|haan baat hui|बात हो गई(?: है)?|वेंडर से बात हो गई(?: है)?|हाँ बात हुई)$/u;
const notNeeded =
  /^(?:not needed(?: anymore| now)?|abhi zarurat nahi(?: hai)?|अभी (?:ज़रूरत|जरूरत) नहीं(?: है)?|no longer need it|(?:i )?do not need it(?: anymore)?|(?:i )?don't need it(?: anymore)?|cancel (?:my |the )?request|no need(?: now)?|ab nahi chahiye|zarurat nahi(?: hai)?|ab zarurat nahi(?: hai)?|अब नहीं चाहिए|ज़रूरत नहीं(?: है)?|जरूरत नहीं(?: है)?|अब जरूरत नहीं है|मेरा अनुरोध रद्द करें)$/u;
const messageFirst =
  /^(?:message (?:me )?first|text (?:me )?first|whatsapp (?:me )?first|please (?:message|text) me first|pehle message (?:karo|karein)|pehle whatsapp karo|पहले मैसेज (?:करो|करें)|पहले संदेश भेजें)$/u;
const remind =
  /^(?:not now|remind me tomorrow|follow up tomorrow|check tomorrow|please remind me tomorrow|abhi nahi|kal yaad dilana|kal follow up karo|अभी नहीं|कल याद दिलाना|कल याद दिलाएं|कल संपर्क करें)$/u;
const question =
  /^(?:who (?:is this|are you)|who is riya|why (?:are you messaging me|did you message me)|what is quickfurno|aap kaun hain|aap kaun ho|ye kaun hai|kaun hai|आप कौन हैं|आप कौन हो|कौन है|यह कौन है)$/u;
const morning =
  /^(?:(?:please )?call (?:me )?tomorrow morning|please kal subah (?:call|phone) (?:karo|karein)|कृपया कल सुबह (?:कॉल|फोन) करें|tomorrow morning(?: please)?|kal subah (?:call|phone) (?:karo|karein)|कल सुबह (?:कॉल|फोन) (?:करो|करें))$/u;
const tomorrowEvening =
  /^(?:call (?:me )?tomorrow evening|tomorrow evening(?: please)?|kal shaam (?:call|phone) (?:karo|karein)|कल शाम (?:कॉल|फोन) (?:करो|करें))$/u;
const evening =
  /^(?:call (?:me )?(?:after 6(?: pm)?|this evening|at 6(?: pm)?)|this evening(?: please)?|(?:aaj )?shaam (?:ko )?(?:call|phone) (?:karo|karein)|6 baje ke baad call karo|आज शाम (?:कॉल|फोन) (?:करो|करें)|6 बजे के बाद कॉल करें|६ बजे के बाद कॉल करें)$/u;
const soon =
  /^(?:call (?:me )?(?:now|within (?:2|two) hours)|please call me now|abhi call (?:karo|karein)|अभी कॉल (?:करो|करें))$/u;

export function decideLeadRescue(input: {
  message: string;
  languageHint: RescueLanguage;
  nowIst: string;
}): RescueDecision {
  const lang = { EN: 0, HI: 1, HINGLISH: 2 }[input.languageHint] as 0 | 1 | 2;
  const msg = normalize(input.message);
  const sensitive = escalation.test(msg);
  const simple = (
    intent: Exclude<RescueIntent, 'book_call'>,
    handover = false,
  ): RescueDecision => ({ intent, replyText: replies[intent][lang], handover });
  // Explicit directed messaging opt-outs require handover even without a complaint.
  if (
    /^(?:(?:please )?stop messaging me|(?:please )?(?:do not|don't) message me(?: again)?|mujhe (?:message|msg) mat (?:karo|bhejo)|मुझे (?:मैसेज|मेसेज|संदेश) मत (?:करो|भेजो))(?:[,;.!?।]+\s*.*)?$/u.test(
      msg,
    )
  )
    return simple('stop', true);
  if (stop.test(msg)) return simple('stop', sensitive);
  if (sensitive) return simple('unclear', true);
  if (spoke.test(msg)) return simple('spoke');
  if (notNeeded.test(msg)) return simple('not_needed');
  if (messageFirst.test(msg)) return simple('message_first');
  if (remind.test(msg)) return simple('remind_tomorrow');
  if (question.test(msg)) return simple('question');
  // Slot tokens are bounds, not appointments. Use verified current IST time.
  const minutes =
    Number(input.nowIst.slice(11, 13)) * 60 +
    Number(input.nowIst.slice(14, 16)) +
    Number(input.nowIst.slice(17, 19)) / 60 +
    Number(input.nowIst.slice(20, 23)) / 60000;
  const booking = (slot: RescueSlot): RescueDecision => ({
    intent: 'book_call',
    slot,
    replyText: replies.book_call[lang],
    handover: false,
  });
  if (morning.test(msg)) return booking('tomorrow_morning');
  if (tomorrowEvening.test(msg)) return booking('tomorrow_evening');
  if (evening.test(msg) && minutes < 21 * 60) return booking('this_evening');
  if (soon.test(msg) && minutes >= 9 * 60 && minutes <= 19 * 60) return booking('within_2h');
  return simple('unclear', true);
}
