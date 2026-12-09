/** Source-reviewed public Day 1 guidance, separate from the sealed FAQ corpus.
 * Facts from the owner-approved 9 Dec launch plan and existing 8 Dec policies.
 * No account lookup, model call, new corpus approval or execution authority.
 * Exact normalized phrases only; anything else is routed to Core's owner handover. */
const guidance = [
  {
    id: 'signup',
    en: [
      'How do I sign up',
      'How do I register',
      'How to register on QuickFurno',
      'How do I become a vendor',
      'How do I join QuickFurno',
      'How to sign up as a vendor',
    ],
    hi: ['मैं रजिस्टर कैसे करूँ', 'रजिस्ट्रेशन कैसे करें', 'साइन अप कैसे करें'],
    hinglish: [
      'Registration kaise karu',
      'Register kaise karein',
      'QuickFurno pe vendor kaise bane',
      'Sign up kaise karun',
    ],
    answer: [
      'Open https://quickfurno.in/vendor and choose New Vendor Signup. Verify your WhatsApp number using the one-time code in the sign-up screen, enter your business details, search your office on Google and pick it from the suggestions, choose Areas you work in (or Whole city), and upload office or GST proof. Staff will make a verification call. Only the owner can approve your vendor account. Never share your code with anyone.',
      'QuickFurno के वेंडर साइन-अप में अपना WhatsApp नंबर पर आए कोड को साइन-अप स्क्रीन पर डालकर सत्यापित करें। बिज़नेस की जानकारी भरें, Google पर अपना ऑफिस खोजें और सुझावों में से चुनें और काम करने के इलाके (या Whole city) चुनें। ऑफिस या GST का प्रमाण अपलोड करें। टीम सत्यापन के लिए कॉल करेगी। केवल मालिक आपका अकाउंट मंज़ूर कर सकते हैं। कोड किसी से साझा न करें।',
      'QuickFurno vendor sign-up kholen. WhatsApp number ko sign-up screen par code se verify karein, business details bharein, Google par apna office search karke suggestion se choose karein, Areas you work in ya Whole city choose karein aur office ya GST proof upload karein. Team verification call karegi. Approval sirf owner de sakte hain. Code kisi ko share na karein.',
    ],
  },
  {
    id: 'areas',
    en: [
      'What are Areas you work in',
      'How can I pick my service areas',
      'How do I choose my service areas',
      'What does Whole city mean',
      'Can I work in the whole city',
      'How does area matching work',
      'How do leads reach me',
    ],
    hi: ['काम करने के इलाके कैसे चुनें', 'पूरे शहर में काम कर सकते हैं', 'होल सिटी क्या है'],
    hinglish: [
      'Area kaise choose karu',
      'Areas kaise choose karein',
      'Whole city kya hai',
      'Pure city mein kaam kar sakta hoon',
    ],
    answer: [
      "Choose the areas where you actually work. The sign-up screen starts with your office area and five nearby areas; edit those selections or choose Whole city. Leads go only to vendors covering the client's area, with nearer eligible vendors ranked first.",
      'जहाँ आप काम करते हैं, वे इलाके चुनें। शुरुआत में आपके ऑफिस का इलाका और पाँच नज़दीकी इलाके चुने होते हैं। इन्हें बदल सकते हैं या Whole city चुन सकते हैं। ग्राहक का इलाका कवर करने वाले योग्य वेंडर को ही लीड जाती है, नज़दीकी वेंडर पहले आते हैं।',
      'Apne kaam ke areas choose karein. Shuru mein office area aur paanch nearby areas selected hote hain. Unhe edit karein ya Whole city choose karein. Client ke area ko cover karne wale eligible vendors ko hi lead milti hai; nearer vendor pehle.',
    ],
  },
  {
    id: 'proof',
    en: [
      'What proof do I upload',
      'Which documents are needed for registration',
      'How do I upload office proof',
      'Can I upload GST proof',
      'What documents do I need',
    ],
    hi: ['कौन सा प्रमाण अपलोड करना है', 'कौन से दस्तावेज़ चाहिए', 'ऑफिस का प्रमाण कैसे अपलोड करें'],
    hinglish: [
      'Office proof kya upload karna hai',
      'GST proof chalega',
      'Kaunse documents chahiye',
    ],
    answer: [
      "In vendor sign-up, upload office proof or GST proof using the proof-upload step. Staff verify it before the owner's approval. Aadhaar is not required for this initial approval flow. Do not send passwords, codes or card details in chat.",
      'वेंडर साइन-अप के प्रमाण अपलोड करने वाले चरण में ऑफिस या GST का प्रमाण अपलोड करें। मालिक की मंज़ूरी से पहले टीम इसकी जाँच करेगी। शुरुआती मंज़ूरी के इस चरण में आधार आवश्यक नहीं है। कोड, पासवर्ड या कार्ड की जानकारी चैट में न भेजें।',
      'Vendor sign-up ke proof upload step par office ya GST proof upload karein. Owner approval se pehle staff verification karegi. Initial approval ke liye Aadhaar abhi required nahi hai. Chat mein code, password ya card details share na karein.',
    ],
  },
  {
    id: 'call',
    en: [
      'What is the verification call',
      'Why is there a verification call',
      'Who approves vendors',
      'Who approves my vendor account',
    ],
    hi: ['वेरिफिकेशन कॉल क्या है', 'कौन मंज़ूरी देता है', 'सत्यापन कॉल क्यों होती है'],
    hinglish: [
      'Verification call kya hai',
      'Approval kaun karta hai',
      'Verification call kyun hoti hai',
    ],
    answer: [
      'Staff make a verification call to check your business and submitted proof. Only the QuickFurno owner approves vendors. Approval is not automatic, and I cannot promise a review time. Staff will never ask for your login code, password or card details.',
      'टीम आपके बिज़नेस और जमा किए गए प्रमाण की जाँच के लिए कॉल करती है। केवल QuickFurno के मालिक वेंडर को मंज़ूरी देते हैं। मंज़ूरी अपने आप नहीं होती और मैं समय का वादा नहीं कर सकती। टीम कभी लॉगिन कोड, पासवर्ड या कार्ड की जानकारी नहीं माँगेगी।',
      'Team business aur submitted proof verify karne ke liye call karti hai. Sirf QuickFurno owner vendor ko approve karte hain. Approval automatic nahi hai aur main review ka time promise nahi kar sakti. Staff login code, password ya card details kabhi nahi maangti.',
    ],
  },
  {
    id: 'approval-time',
    en: [
      'How long does approval take',
      'How long for approval',
      'When will my account be approved',
      'How long will verification take',
      'How many days for approval',
    ],
    hi: ['मंज़ूरी में कितना समय लगेगा', 'अप्रूवल कब होगा', 'सत्यापन में कितना समय लगेगा'],
    hinglish: [
      'Approval kab hoga',
      'Approval mein kitna time lagega',
      'Verification kitne din mein hoga',
    ],
    answer: [
      'The owner reviews and approves vendors after staff verification. I cannot promise a review or approval time. If you need help with your own pending application, I can route it to the owner.',
      'टीम के सत्यापन के बाद मालिक आवेदन की समीक्षा करके मंज़ूरी देते हैं। मैं समीक्षा या मंज़ूरी का समय तय नहीं बता सकती। अपने लंबित आवेदन में मदद चाहिए तो उसे मालिक तक पहुँचा सकती हूँ।',
      'Staff verification ke baad owner application review aur approve karte hain. Main review ya approval ka fixed time promise nahi kar sakti. Pending application mein madad chahiye toh owner tak baat pahunch sakti hai.',
    ],
  },
  {
    id: 'trial',
    en: [
      'Is there a free trial',
      'What happens after approval',
      'How many free leads do I get',
      'How do I get the free trial',
    ],
    hi: ['मंज़ूरी के बाद क्या मिलेगा', 'मुफ्त ट्रायल में कितनी लीड मिलेंगी', 'फ्री ट्रायल है'],
    hinglish: [
      'Approval ke baad kya milega',
      'Free trial mein kitni leads milti hain',
      'Free trial kaise milega',
    ],
    answer: [
      'After your profile is approved, you can claim a one-time free trial pack of 5 lead credits. A credit is used when a lead is delivered. Leads depend on eligible enquiries for your services and chosen areas; no delivery date is guaranteed.',
      'प्रोफ़ाइल मंज़ूर होने के बाद आप एक बार 5 लीड क्रेडिट वाला मुफ्त ट्रायल पैक ले सकते हैं। लीड मिलने पर एक क्रेडिट इस्तेमाल होता है। लीड आपके काम और चुने हुए इलाकों की योग्य पूछताछ पर निर्भर हैं; कोई तय तारीख की गारंटी नहीं है।',
      'Profile approve hone ke baad ek baar 5 lead credits ka free trial pack claim kar sakte hain. Lead deliver hone par ek credit use hota hai. Leads aapke services aur selected areas ki eligible enquiries par depend karti hain; delivery date guaranteed nahi hai.',
    ],
  },
  {
    id: 'expiry',
    en: [
      'Do packs expire',
      'When do packs expire',
      'What is the pack validity',
      'Do my credits expire',
    ],
    hi: ['पैक कब खत्म होता है', 'पैक की वैधता कितनी है'],
    hinglish: [
      'Pack expire hota hai kya',
      'Pack ki validity kitni hai',
      'Credits expire hote hain kya',
    ],
    answer: [
      'Packs never expire. Leads keep arriving until credits are used. Delivery times are estimates only.',
      'पैक की वैधता खत्म नहीं होती। क्रेडिट इस्तेमाल होने तक लीड आती रहती हैं। डिलीवरी का समय केवल अनुमान है।',
      'Packs kabhi expire nahi hote. Credits use hone tak leads aati rehti hain. Delivery time sirf estimate hai.',
    ],
  },
  {
    id: 'payment-help',
    en: [
      'How do I check my payments',
      'Where is payment history',
      'How do I check payment history',
    ],
    hi: ['पेमेंट हिस्ट्री कहाँ है', 'भुगतान कैसे देखें'],
    hinglish: ['Payment history kahan hai', 'Payment kaise check karu'],
    answer: [
      'Open Credits and check Payment history. For a missing payment or credits, raise a Payment & credits ticket so the owner can review your account. Do not share card details, passwords or login codes.',
      'Credits में Payment history देखें। भुगतान या क्रेडिट न दिखे तो Payment & credits टिकट बनाकर मालिक से मदद लें। कार्ड की जानकारी, पासवर्ड या लॉगिन कोड साझा न करें।',
      'Credits mein Payment history check karein. Payment ya credits missing ho toh Payment & credits ticket raise karein, owner account review kar sakte hain. Card details, password ya login code share na karein.',
    ],
  },
  {
    id: 'login',
    en: [
      'How do I log in',
      'How do I verify my WhatsApp number',
      'How do I use the WhatsApp code',
      'Where do I enter the OTP',
    ],
    hi: ['लॉगिन कैसे करें', 'ओटीपी कहाँ डालें'],
    hinglish: ['Login kaise karein', 'OTP kahan dalna hai', 'WhatsApp number verify kaise karu'],
    answer: [
      "Use your registered WhatsApp number and enter the one-time code only on QuickFurno's sign-up or login screen. Never share it with Anisha or any staff member.",
      'अपने रजिस्टर्ड WhatsApp नंबर का उपयोग करें और एक बार वाला कोड केवल QuickFurno की साइन-अप या लॉगिन स्क्रीन पर डालें। Anisha या टीम के किसी सदस्य को कोड न दें।',
      'Registered WhatsApp number use karein aur one-time code sirf QuickFurno sign-up ya login screen par enter karein. Anisha ya kisi staff ko code share na karein.',
    ],
  },
  {
    id: 'refund',
    en: ['Can I get a refund', 'Are refunds allowed', 'What is the refund policy'],
    hi: ['क्या पैसे वापस मिलेंगे', 'रिफंड पॉलिसी क्या है'],
    hinglish: ['Refund milta hai kya', 'Paise wapas milenge kya'],
    answer: [
      'QuickFurno does not offer money refunds. If staff approve a bad-lead report, the only remedy is one lead credit back for a replacement enquiry. Nothing is guaranteed before review.',
      'QuickFurno पैसे वापस नहीं करता। गलत लीड की रिपोर्ट टीम मंज़ूर करती है तो सिर्फ एक लीड क्रेडिट वापस मिलता है, जिससे दूसरी पूछताछ मिलेगी। समीक्षा से पहले कोई गारंटी नहीं है।',
      'QuickFurno money refund nahi deta. Bad lead report staff approve kare toh sirf ek lead credit wapas milta hai replacement enquiry ke liye. Review se pehle guarantee nahi hai.',
    ],
  },
  {
    id: 'bad-lead',
    en: [
      'How do I report a bad lead',
      'What happens if a bad lead is approved',
      'What is the bad lead policy',
    ],
    hi: ['खराब लीड की रिपोर्ट कैसे करें', 'गलत लीड का नियम क्या है'],
    hinglish: ['Bad lead report kaise karu', 'Fake lead report kaise karein'],
    answer: [
      'Report a bad lead from its lead card or raise a ticket. Staff review the report; only if approved, one lead credit is returned for a replacement enquiry. No money refund or replacement is promised before review.',
      'लीड कार्ड से खराब लीड की रिपोर्ट करें या टिकट बनाएं। टीम समीक्षा करेगी; मंज़ूरी मिलने पर ही दूसरी पूछताछ के लिए एक लीड क्रेडिट लौटाया जाता है। समीक्षा से पहले पैसे वापस या रिप्लेसमेंट का वादा नहीं है।',
      'Lead card se bad lead report karein ya ticket raise karein. Staff review karegi; approve hone par hi ek lead credit wapas milta hai replacement enquiry ke liye. Review se pehle refund ya replacement ka promise nahi hai.',
    ],
  },
  {
    id: 'pause',
    en: [
      'Can I pause leads',
      'Can I pause leads during a holiday',
      'Can I stop leads after buying a pack',
    ],
    hi: ['क्या लीड रोक सकते हैं', 'पैक लेने के बाद लीड रोक सकते हैं'],
    hinglish: ['Leads pause kar sakte hain kya', 'Pack lene ke baad leads rok sakte hain kya'],
    answer: [
      'Once a pack is bought, leads cannot be paused. Leads continue until credits are used. Packs never expire.',
      'पैक खरीदने के बाद लीड रोक नहीं सकते। क्रेडिट इस्तेमाल होने तक लीड आती रहती हैं। पैक की वैधता खत्म नहीं होती।',
      'Pack kharidne ke baad leads pause nahi kar sakte. Credits use hone tak leads aati rehti hain. Pack expire nahi hota.',
    ],
  },
] as const;

function normalizeQuestion(text: string): string {
  return text
    .normalize('NFKC')
    .trim()
    .toLowerCase()
    .replace(/[?!।.]+$/u, '')
    .trim()
    .replace(/\s+/gu, ' ');
}
export function launchGuidanceAnswer(
  text: string,
): { readonly text: string; readonly citations: readonly string[] } | null {
  // No fragments, credentials, multi-question inference, or model-generated policy.
  if (text.length > 240 || /[\p{N}\p{Cc}\p{Cf}@:/\\#=<>]/u.test(text)) return null;
  const q = normalizeQuestion(text);
  for (const row of guidance) {
    const index = [row.en, row.hi, row.hinglish].findIndex((aliases) =>
      aliases.some((alias) => normalizeQuestion(alias) === q),
    );
    const answer = row.answer[index];
    if (index >= 0 && answer !== undefined)
      return { text: answer, citations: ['anisha.quickfurno.launch.v1.' + row.id] };
  }
  return null;
}
