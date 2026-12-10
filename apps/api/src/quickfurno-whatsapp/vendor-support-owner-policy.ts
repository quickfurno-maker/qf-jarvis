/** The owner's 10 December policy. These are immutable response constraints, not
 * a substitute for the separately accepted vendor FAQ corpus. No action authority. */
export const ANISHA_OWNER_POLICY = Object.freeze({
  NO_REFUNDS: 'QuickFurno does not offer refunds.',
  BAD_LEAD:
    "Call now during 9 am–9 pm IST, all seven days. Within 4 working hours, tap Connected, Not reachable yet or Doesn't need it on the lead card. Status moves forward only. The last two options open an investigation, not an instant refund. Only the owner approves; the remedy is one replacement credit, never money. A replacement is not guaranteed before review. Anisha cannot change status or promise credit.",
  NO_PAUSE:
    'Once a pack is purchased, leads cannot be paused. Leads keep arriving until its credits are used.',
  NO_EXPIRY: 'Packs do not expire. Lead delivery times are estimates only.',
  NO_SECRETS: 'Please do not share login codes, passwords or card details.',
});
type PolicyKey = keyof typeof ANISHA_OWNER_POLICY;

const refund =
  /\b(?:refunds?|money back|cash back|return my money|reimburse(?:ment)?|chargeback|paisa wapas|paise wapas)\b|रिफंड|पैसे वापस|पैसा वापस/iu;
const badLead =
  /\b(?:bad lead|fake lead|wrong (?:lead|number)|invalid lead|not responding|client.*(?:fake|wrong|unreachable)|lead.*(?:replace|refund|bad|fake|wrong|invalid|report)|replacement enquiry|farzi lead|bekar lead)\b|फर्जी लीड|गलत लीड|लीड.*(?:बदल|रिपोर्ट)/iu;
const pause =
  /\b(?:pause|stop|freeze|hold|suspend|disable|restart|resume|band kar|rok do)\b.*\b(?:leads?|enquir(?:y|ies)|pack(?:age)?s?)\b|\b(?:leads?|enquir(?:y|ies)|pack(?:age)?s?)\b.*\b(?:pause|stop|freeze|hold|suspend|disable|restart|resume|band|rok)\b|लीड.*(?:रोक|बंद)|(?:रोक|बंद).*लीड/iu;
const expiry =
  /\b(?:expir(?:e|es|ed|y|ation)|validity|valid (?:for|until)|guaranteed delivery|delivery (?:time|date|estimate)|how (?:long|soon).*lead|when.*(?:lead|enquiry))\b|एक्सपायर|वैधता|लीड कब/iu;
const secrets =
  /\b(?:otp|one[- ]time (?:code|password)|login code|verification code|passcode|password|card (?:number|details|pin|cvv)|cvv|cvc|api[- ]?key|access token|secret)\b|ओटीपी|पासवर्ड|कार्ड नंबर/iu;
const longNumber = /(?:\d[ .()-]?){12,19}/u;
export function vendorPolicyKeys(text: string): readonly PolicyKey[] {
  const result: PolicyKey[] = [];
  if (refund.test(text)) result.push('NO_REFUNDS');
  if (badLead.test(text)) result.push('BAD_LEAD');
  if (pause.test(text)) result.push('NO_PAUSE');
  if (expiry.test(text)) result.push('NO_EXPIRY');
  if (
    secrets.test(text) ||
    longNumber.test(
      text.replace(/\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/giu, ''),
    )
  )
    result.push('NO_SECRETS');
  return result;
}
/** No model draft is authorized to generate policy promises. Future grounded retrieval
 * must use the exact accepted corpus; policy-related questions route to a ticket. */
export function vendorPolicyNotice(text: string): string {
  return vendorPolicyKeys(text)
    .map((key) => ANISHA_OWNER_POLICY[key])
    .join(' ');
}
