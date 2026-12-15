/* Murivest Interview Accelerator — question bank + scoring.
   Section 1 (Q1–10) is human-screened profile data stored in `answers`.
   Sections 2–7 (Q11–100) are 90 auto-scored MCQs (15 per section). */

export type Answers = Record<string, string | number>;

export type Mcq = {
  id: string;
  number: number;
  prompt: string;
  options: string[];
  answerIndex: number;
};

export type ProfileQuestionKind =
  | "text"
  | "email"
  | "tel"
  | "long"
  | "yesno"
  | "yesno_text"
  | "scale"
  | "select";

export type ProfileQuestion = {
  id: string;
  number: number;
  label: string;
  kind: ProfileQuestionKind;
  required?: boolean;
  help?: string;
  placeholder?: string;
  maxLength?: number;
  options?: string[];
};

export type Section = {
  id: string;
  number: number;
  title: string;
  rangeLabel: string;
  intro: string;
  profile?: ProfileQuestion[];
  mcqs?: Mcq[];
};

export type ScoreResult = {
  score: number;
  total: number;
  percent: number;
  band: string;
  bandNote: string;
  perSection: { title: string; correct: number; total: number }[];
};

export const OPTION_LETTERS = ["A", "B", "C", "D"] as const;
export const TEST_MINUTES = 25;

const mcq = (number: number, prompt: string, options: string[], answerIndex: number): Mcq => ({
  id: `q${number}`,
  number,
  prompt,
  options,
  answerIndex,
});

const PROFILE: ProfileQuestion[] = [
  { id: "q1", number: 1, label: "What is your full legal name?", kind: "text", required: true, placeholder: "e.g. Jane Wanjiku Mwangi", help: "As it appears on your ID" },
  { id: "q2", number: 2, label: "What email address should we contact you on?", kind: "email", required: true, placeholder: "you@example.com" },
  { id: "q3", number: 3, label: "What is your phone number (WhatsApp preferred)?", kind: "tel", required: true, placeholder: "+254 7XX XXX XXX" },
  { id: "q4", number: 4, label: "Where are you based?", kind: "text", required: true, placeholder: "City / area, e.g. Westlands, Nairobi" },
  { id: "q5", number: 5, label: "Do you have a personal laptop that you use every day?", kind: "yesno", required: true },
  {
    id: "q6",
    number: 6,
    label: "What is your highest level of education?",
    kind: "select",
    required: true,
    options: ["Secondary school", "Diploma / certificate", "Bachelor's degree", "Master's degree or higher", "Other"],
  },
  {
    id: "q7",
    number: 7,
    label: "Have you worked in real estate, sales, marketing or publishing before?",
    kind: "yesno_text",
    required: true,
    placeholder: "If yes, briefly where and doing what…",
    maxLength: 280,
  },
  {
    id: "q8",
    number: 8,
    label: "Rate your written English confidence (1 = low, 10 = excellent).",
    kind: "scale",
    required: true,
    options: ["1", "2", "3", "4", "5", "6", "7", "8", "9", "10"],
  },
  {
    id: "q9",
    number: 9,
    label: "Describe any experience you have publishing property listings, articles or social media content.",
    kind: "long",
    required: false,
    maxLength: 600,
    placeholder: "What have you published, where, and how often?",
  },
  {
    id: "q10",
    number: 10,
    label: "Why do you want this role at Murivest?",
    kind: "long",
    required: true,
    maxLength: 800,
    placeholder: "Be specific about the work: property/article publishing, quick client responses and booked viewings.",
  },
];

export const SECTIONS: Section[] = [
  {
    id: "screening",
    number: 1,
    title: "Candidate Screening",
    rangeLabel: "Questions 1–10",
    intro: "Tell us who you are. These answers are reviewed by the hiring team and are not auto-scored.",
    profile: PROFILE,
  },
  {
    id: "cognitive",
    number: 2,
    title: "Cognitive Ability & Logic",
    rangeLabel: "Questions 11–25",
    intro: "Patterns, sequences and reasoning. Work fast — first instincts are usually right.",
    mcqs: [
      mcq(11, "What comes next in the sequence: 3, 7, 11, 15, …?", ["17", "19", "21", "23"], 1),
      mcq(12, "What comes next: 2, 6, 12, 20, 30, …?", ["40", "42", "44", "36"], 1),
      mcq(13, "Which one does NOT belong with the others?", ["Apple", "Carrot", "Mango", "Orange"], 1),
      mcq(14, "If all Bloops are Razzies and all Razzies are Lazzies, which statement must be true?", ["All Bloops are Lazzies", "No Lazzies are Bloops", "Some Bloops are not Lazzies", "All Lazzies are Bloops"], 0),
      mcq(15, "If 5 workers can make 5 products in 5 minutes, how long would 100 workers take to make 100 products?", ["100 minutes", "5 minutes", "50 minutes", "1 minute"], 1),
      mcq(16, "Which number is the odd one out?", ["144", "169", "180", "121"], 2),
      mcq(17, "What comes next: A, C, F, J, O, …?", ["T", "U", "S", "V"], 1),
      mcq(18, "Mary is taller than John. Jane is taller than Mary. Who is the shortest?", ["Jane", "Mary", "John", "Cannot be determined"], 2),
      mcq(19, "What comes next: 1, 1, 2, 3, 5, 8, 13, …?", ["20", "21", "18", "26"], 1),
      mcq(20, "Which word does NOT belong with the others?", ["Reliable", "Dependable", "Gullible", "Trustworthy"], 2),
      mcq(21, "If yesterday was Friday, what is the day after tomorrow?", ["Sunday", "Tuesday", "Monday", "Saturday"], 2),
      mcq(22, "What comes next: 8, 27, 64, 125, …?", ["216", "196", "343", "256"], 0),
      mcq(23, "A book sells for $15 after a 25% discount. What was the original price?", ["$18.75", "$20.00", "$25.00", "$11.25"], 1),
      mcq(24, "January, March, May, … — which month comes next in this pattern?", ["June", "April", "August", "July"], 3),
      mcq(25, "Some meetings are calls. No calls are emails. Which conclusion must be true?", ["Some meetings are not emails", "All meetings are emails", "No meetings are emails", "All calls are meetings"], 0),
    ],
  },
  {
    id: "grammar",
    number: 3,
    title: "English Grammar & Language",
    rangeLabel: "Questions 26–40",
    intro: "Grammar, spelling and word choice — you will write client-facing content in this role.",
    mcqs: [
      mcq(26, "Choose the correct sentence:", ["The client have arrived.", "The client has arrived.", "The client arriving.", "The client has been arrive."], 1),
      mcq(27, "Neither the agent nor the tenants ___ available for the viewing.", ["was", "is", "were", "has"], 2),
      mcq(28, "What is the closest synonym of \"meticulous\"?", ["Careless", "Detailed", "Hasty", "Vague"], 1),
      mcq(29, "What is the antonym of \"transparent\" (as in transparent fees)?", ["Opaque", "Clear", "Open", "Honest"], 0),
      mcq(30, "What is the correct plural of \"analysis\"?", ["Analysises", "Analyses", "Analysiss", "Analysis"], 1),
      mcq(31, "The property, ___ is located in Westlands, is fully let.", ["who", "which", "whom", "whose"], 1),
      mcq(32, "Choose the correct spelling:", ["Accomodation", "Acomodation", "Accommodation", "Accomodasion"], 2),
      mcq(33, "He said, \"I will call you tomorrow.\" Reported correctly, this becomes:", ["He said that he will call me tomorrow.", "He said that he would call me the next day.", "He says he would call me tomorrow.", "He said he calls me the next day."], 1),
      mcq(34, "If I ___ more time, I would publish more articles.", ["have", "had", "will have", "would have"], 1),
      mcq(35, "Choose the correct sentence:", ["The tenant's lease expire in June.", "The tenants lease expires in June.", "The tenants' lease expires in June.", "The tenants's lease expires in June."], 2),
      mcq(36, "What is the closest meaning of \"concise\"?", ["Lengthy", "Brief", "Detailed", "Wordy"], 1),
      mcq(37, "Each of the properties ___ listed on the website.", ["are", "were", "is", "have"], 2),
      mcq(38, "Choose the correctly punctuated sentence:", ["Lets meet at 9 a.m. to discuss the viewing.", "Let's meet at 9 a.m. to discuss the viewing.", "Lets meet at 9am, to discuss the viewing.", "Let's meet at 9 a.m, to discuss the viewing."], 1),
      mcq(39, "The report was written ___ the intern.", ["from", "through", "by", "with"], 2),
      mcq(40, "Murivest publishes listings daily, and consistent publishing increases enquiries. What can be inferred?", ["Publishing less often increases enquiries", "Enquiries do not depend on publishing", "Consistent publishing increases enquiries", "Listings should only be published monthly"], 2),
    ],
  },
  {
    id: "maths",
    number: 4,
    title: "Mathematics & Property Numbers",
    rangeLabel: "Questions 41–55",
    intro: "Rent, yields, service charges and percentages — the numbers you will quote to clients every day.",
    mcqs: [
      mcq(41, "Monthly rent is KSh 180,000. What is the annual rent?", ["KSh 1,800,000", "KSh 2,160,000", "KSh 1,980,000", "KSh 180,000"], 1),
      mcq(42, "Service charge is KSh 15 per sq ft per month. For a 2,000 sq ft unit, the monthly service charge is:", ["KSh 3,000", "KSh 300,000", "KSh 30,000", "KSh 15,000"], 2),
      mcq(43, "A property priced at KSh 50 million yields 8% per year. The annual income is:", ["KSh 400,000", "KSh 800,000", "KSh 4,000,000", "KSh 40,000,000"], 2),
      mcq(44, "What is 12% of KSh 250,000?", ["KSh 25,000", "KSh 3,000", "KSh 30,000", "KSh 300,000"], 2),
      mcq(45, "Monthly rent is KSh 95,000. A deposit of two months' rent equals:", ["KSh 95,000", "KSh 190,000", "KSh 285,000", "KSh 47,500"], 1),
      mcq(46, "An asking price of KSh 20 million is reduced by 5%. The new price is:", ["KSh 19,000,000", "KSh 19,500,000", "KSh 21,000,000", "KSh 15,000,000"], 0),
      mcq(47, "18 of 20 units in a building are let. The occupancy rate is:", ["80%", "85%", "90%", "95%"], 2),
      mcq(48, "An agency fee of 5% is charged on annual rent of KSh 2.4 million. The fee is:", ["KSh 120,000", "KSh 12,000", "KSh 240,000", "KSh 60,000"], 0),
      mcq(49, "Rent exclusive of VAT is KSh 100,000. VAT is 16%. The VAT-inclusive amount is:", ["KSh 160,000", "KSh 116,000", "KSh 106,000", "KSh 16,000"], 1),
      mcq(50, "Rent increases by 10% from KSh 150,000. The new rent is:", ["KSh 160,000", "KSh 150,000", "KSh 175,000", "KSh 165,000"], 3),
      mcq(51, "A property sells for KSh 80 million at 2% commission (KSh 1.6m total). If the agent earns 30% of the commission, the agent receives:", ["KSh 1,600,000", "KSh 160,000", "KSh 480,000", "KSh 800,000"], 2),
      mcq(52, "Four units rent for KSh 80,000, 120,000, 100,000 and 100,000. The average rent is:", ["KSh 110,000", "KSh 100,000", "KSh 90,000", "KSh 120,000"], 1),
      mcq(53, "A unit is 360 sq ft. At KSh 250 per sq ft per year, the annual rent is:", ["KSh 9,000", "KSh 90,000", "KSh 900,000", "KSh 36,000"], 1),
      mcq(54, "Enquiries grow from 200 to 260 in a month. The percentage increase is:", ["23%", "30%", "60%", "13%"], 1),
      mcq(55, "KSh 600,000 commission is shared in the ratio 3:2:1. The largest share is:", ["KSh 100,000", "KSh 200,000", "KSh 600,000", "KSh 300,000"], 3),
    ],
  },
  {
    id: "sales",
    number: 5,
    title: "Sales Psychology & Client Response",
    rangeLabel: "Questions 56–70",
    intro: "Booked site appointments are won by fast, smart responses. Choose the best professional action.",
    mcqs: [
      mcq(56, "A new enquiry arrives on WhatsApp at 9 p.m. What is the best action?", ["Wait until Monday morning to reply", "Reply within minutes: greet them, answer their question, ask budget/timeline, and propose viewing times", "Send 30 photos with no message", "Ignore it until they follow up"], 1),
      mcq(57, "A tenant says the rent is too high. What is the best response?", ["Immediately cut the price by 30%", "Argue that the market is the market", "Explore their needs and budget, show comparable value, then negotiate professionally", "Tell them to find something cheaper elsewhere"], 2),
      mcq(58, "A client goes silent after a viewing. What is the best follow-up?", ["Send messages every hour until they reply", "Send one polite follow-up recapping how the property fits their needs, with a clear next step and timing", "Stop contacting them forever", "Complain about them to colleagues"], 1),
      mcq(59, "A client says \"I need to think about it.\" What is the best move?", ["Accept defeat and give up", "Ask what concerns remain, recap the agreed benefits, and propose a small next step such as a second viewing", "Pressure them to pay a deposit today", "Immediately offer a big price cut"], 1),
      mcq(60, "What is the best first message to a new lead who enquired about an office in Westlands?", ["A generic copied broadcast message", "A personalised message referencing their request, with one clear question and a proposed next step", "Ask them to pay a viewing fee upfront", "Send your entire catalogue of listings"], 1),
      mcq(61, "A client asks many questions but never books a viewing. The most likely diagnosis is:", ["The property is definitely wrong", "The client is a scammer", "Urgency, budget or decision-maker is unclear — qualify these", "You must lower the price"], 2),
      mcq(62, "What is the best follow-up cadence for a warm lead?", ["Message every hour", "Daily spam messages", "Polite, spaced follow-ups, each adding new value or information", "Never follow up more than once"], 2),
      mcq(63, "Landlord and tenant offers are far apart. What is the agent's best move?", ["Split the difference immediately", "Walk away from the deal", "Trade off non-price terms — lease length, deposit, fit-out period — to close the gap", "Let them argue it out themselves"], 2),
      mcq(64, "How do you build trust with a client?", ["Exaggerate features to close the deal", "Promise what you cannot deliver", "Give accurate, verified details and only promise what you can deliver", "Hide the service charge until signing"], 2),
      mcq(65, "When is the best time to ask a happy client for a referral?", ["Before the first viewing", "After a successful signing/viewing when the client is happy", "Never — referrals are rude", "During a price negotiation"], 1),
      mcq(66, "A client is rude on a call. What should you do?", ["Match their tone", "Hang up", "Stay calm and professional, acknowledge their concern, and redirect to a solution", "Insult them back"], 2),
      mcq(67, "What is the best structure for a WhatsApp reply to an enquiry?", ["A greeting with your name, an answer to their question, one qualifying question, and a clear next step", "A long paragraph with no question", "Voice notes only, no text", "Just a price list"], 0),
      mcq(68, "You discover a property is already let after a client enquired. What do you do?", ["Ghost the client", "Tell them immediately and offer the closest available alternative", "Keep booking viewings anyway", "Blame your colleague"], 1),
      mcq(69, "How should a booked viewing be confirmed?", ["Assume they will remember", "Confirm the time and place in writing (WhatsApp/SMS/email) with a short recap", "Send only a map pin with no message", "No confirmation is ever needed"], 1),
      mcq(70, "Which set of activities should you track daily to grow sales?", ["Only closed deals at month-end", "Response time, follow-ups made, and viewings booked", "The number of photos posted", "Hours spent online"], 1),
    ],
  },
  {
    id: "property",
    number: 6,
    title: "Commercial Real Estate Knowledge",
    rangeLabel: "Questions 71–85",
    intro: "Core terms and practice for offices, retail, industrial and land.",
    mcqs: [
      mcq(71, "What is a service charge in a commercial property?", ["Part of the purchase price", "A monthly fee covering common-area maintenance, security, cleaning and similar shared costs", "Tax on rental income", "The agent's commission"], 1),
      mcq(72, "Net yield is calculated as:", ["Annual rent ÷ purchase price", "Annual income after costs ÷ purchase price", "Purchase price ÷ annual rent", "Rent per sq ft"], 1),
      mcq(73, "In a Full Repairing and Insuring (FRI) lease, who is responsible for repairs and insurance?", ["The tenant", "The landlord for everything", "Nobody", "The managing agent"], 0),
      mcq(74, "What does a letting agent do?", ["Builds new properties", "Markets property, finds tenants, negotiates terms and manages the letting process", "Buys land for developers", "Sets government policy"], 1),
      mcq(75, "Heads of terms are:", ["The final signed lease", "A non-binding outline of the key terms agreed before the lease is drafted", "A rent payment receipt", "The title deed"], 1),
      mcq(76, "A break clause gives a party the right to:", ["Raise the rent", "End the lease early at a specified point", "Keep the deposit", "Change the property use"], 1),
      mcq(77, "A rent review is:", ["An assessment of the agent's performance", "A periodic adjustment of rent according to the lease terms/formula", "A tenant inspection", "Only done when renewing"], 1),
      mcq(78, "The purpose of a rental deposit is mainly to:", ["Gift the agent", "Secure against damage and unpaid rent", "Replace the first month's rent entirely", "Pay government tax"], 1),
      mcq(79, "Occupancy rate means:", ["The share of units/spaces occupied out of those available", "The rate of rent growth", "The price per sq ft", "How long a unit stays vacant"], 0),
      mcq(80, "An \"anchor tenant\" is:", ["The tenant who owns the building", "A major tenant whose presence attracts other tenants and businesses", "The first tenant ever", "Only a government tenant"], 1),
      mcq(81, "Before buying an investment property, due diligence should include:", ["Only looking at photos", "Checking title/ownership, approvals, the tenancy schedule and any arrears", "Asking neighbours for opinions", "Comparing agent commission rates"], 1),
      mcq(82, "Which document legally binds a landlord and a tenant?", ["A verbal promise", "A WhatsApp chat", "The signed lease agreement", "A marketing brochure"], 2),
      mcq(83, "How does commercial property mainly differ from residential?", ["Commercial property is always cheaper", "Commercial property is used for business and typically has larger values and longer leases", "There is no difference", "Residential property is only for companies"], 1),
      mcq(84, "A site appointment is:", ["A meeting at the agent's office", "A physical visit to inspect a property with the client", "A phone call", "The signing meeting only"], 1),
      mcq(85, "A title deed proves:", ["The rent amount", "Legal ownership of the land/property", "The building design", "The tenant's details"], 1),
    ],
  },
  {
    id: "publishing",
    number: 7,
    title: "Publishing, SEO & Work Ethic",
    rangeLabel: "Questions 86–100",
    intro: "This role owns organic traffic: consistent property and article publishing, fast responses, booked viewings.",
    mcqs: [
      mcq(86, "What is SEO, in practical terms?", ["Only running paid adverts", "Optimising content so it appears in organic (unpaid) search results", "Buying followers", "Posting more than competitors regardless of quality"], 1),
      mcq(87, "Which listing title is best practice?", ["URGENT!!!", "Office to Let in Westlands, Nairobi — 2,500 Sq Ft", "property", "best best best office"], 1),
      mcq(88, "What is the effect of publishing listings and articles consistently?", ["No effect at all", "More organic traffic and enquiries over time", "Lower search rankings", "It only helps competitors"], 1),
      mcq(89, "Posting the same property many times as separate duplicate listings mainly causes:", ["Higher search rankings", "Confusion and duplicate-content problems", "Better trust", "More booked viewings"], 1),
      mcq(90, "Which property photos work best?", ["Dark, blurry night shots", "Bright daylight, wide, clear and uncluttered photos", "Heavily filtered dark images", "Only a distant exterior shot"], 1),
      mcq(91, "What makes a strong article/listing headline?", ["CLICK NOW OR LOSE IT!!!", "A clear, descriptive headline with the property type, location and key benefit", "A single vague word", "All-caps shouting"], 1),
      mcq(92, "Internal linking means:", ["Linking to competitors", "Linking related properties and articles to guide visitors and search engines", "Never linking anything", "Linking the same page repeatedly"], 1),
      mcq(93, "Why does response time matter in this role?", ["It has no effect", "Quick replies convert enquiries into booked viewings", "Only email replies count", "Clients prefer waiting"], 1),
      mcq(94, "What should be tracked every working day?", ["Nothing", "Enquiries, follow-ups and viewings booked (work log/CRM)", "Only month-end closed deals", "Competitor stock prices"], 1),
      mcq(95, "This role is commission-based, which means:", ["A guaranteed salary", "Income depends on deals closed — effort and consistency drive earnings", "Payment per hour worked", "Payment per post published"], 1),
      mcq(96, "It is 9 a.m. and tasks are piling up. What do you do first?", ["Reply to the new enquiry and book the viewing", "File old paperwork", "Browse the news", "Rewrite your email signature"], 0),
      mcq(97, "Before publishing a listing, you should:", ["Publish first, verify later", "Verify price, size and availability from the source", "Copy a competitor's details", "Guess any missing details"], 1),
      mcq(98, "How do you revive a stale enquiry?", ["Give up forever", "Spam them daily", "Follow up with new information — a price change or a similar available unit", "Delete the contact"], 2),
      mcq(99, "How should one good property be used across channels?", ["Copy identical text everywhere", "One property can become a listing, an article and social posts — adapted per platform", "Post it once and never reuse the photos", "Only ever post it on one platform"], 1),
      mcq(100, "What publishing discipline does this role require?", ["Publish only when leads arrive", "Publish something every working day, even without enquiries", "Publish in monthly batches only", "Wait for a manager to tell you what to post"], 1),
    ],
  },
];

const countMcqs = SECTIONS.reduce((sum, s) => sum + (s.mcqs?.length ?? 0), 0);
const countProfile = SECTIONS.reduce((sum, s) => sum + (s.profile?.length ?? 0), 0);

export const MCQ_COUNT = countMcqs;
export const QUESTION_COUNT = countMcqs + countProfile;

export const PROFILE_QUESTIONS: ProfileQuestion[] = PROFILE;

export function scoreAssessment(answers: Answers): ScoreResult {
  let score = 0;
  const perSection: ScoreResult["perSection"] = [];

  for (const section of SECTIONS) {
    if (!section.mcqs?.length) continue;
    let correct = 0;
    for (const q of section.mcqs) {
      if (answers[q.id] === q.answerIndex) correct += 1;
    }
    score += correct;
    perSection.push({ title: section.title, correct, total: section.mcqs.length });
  }

  const total = MCQ_COUNT;
  const percent = total > 0 ? Math.round((score / total) * 100) : 0;

  let band: string;
  let bandNote: string;
  if (percent >= 85) {
    band = "Outstanding";
    bandNote =
      "Outstanding — you operate at the level this role demands: fast, accurate and commercially sharp. Expect strong consideration.";
  } else if (percent >= 70) {
    band = "Strong pass";
    bandNote =
      "Strong pass — a solid result across logic, numbers, sales instinct and property knowledge. You are competitive for this role.";
  } else if (percent >= 50) {
    band = "Borderline";
    bandNote =
      "Borderline — parts of the skill set are there, but gaps in the scored sections would need coaching. The hiring team will weigh your screening answers.";
  } else {
    band = "Below the bar";
    bandNote =
      "Below the bar — this assessment targets the pace and accuracy this commission-based role requires daily. Honest feedback: more preparation would be needed before reapplying.";
  }

  return { score, total, percent, band, bandNote, perSection };
}
