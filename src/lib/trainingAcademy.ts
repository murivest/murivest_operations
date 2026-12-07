// src/lib/trainingAcademy.ts
// Murivest Group Ltd · Commercial Real Estate Associate Academy
// Revised structure — no video, no Zoom, no slide deck prompts.
// Process is taught through numbered image flows.
//
// Content lives here (not in the DB) so lessons, process flows, key terms and
// assessment questions can be edited directly in code.
// Drop supporting files in:  public/training/documents/
//
// ─────────────────────────────────────────────────────────────────────────────
// CAREER RANKS · LEADERBOARD
// The leaderboard ranks analysts on leaderboard_score = verified points +
// floor(verified revenue generated / 10,000). Verified revenue generated is
// ALSO a gate on rank advancement: a points threshold alone never moves an
// analyst up a rank (see resolveRank below and the training_leaderboard SQL
// view, which mirrors these thresholds — keep the two in sync).
//
// ─────────────────────────────────────────────────────────────────────────────

export type ResourceType = "pdf" | "doc" | "sheet" | "link" | "folder";

export interface AcademyResource {
  id: string;
  type: ResourceType;
  title: string;
  url: string;
  description?: string;
}

export interface ProcessStep {
  stepNumber: number;
  title: string;
  description: string;
  imagePrompt: string;
  imageAltText: string;
  /** Optional real image for this step. Drop files in public/training/images/ or use a full URL. */
  imageUrl?: string;
}

export interface KeyTerm {
  term: string;
  definition: string;
}

export interface AssessmentQuestion {
  id: string;
  question: string;
  options: string[]; // 4 options
  correctIndex: number; // 0–3
  explanation: string;
}

export interface AcademyLesson {
  id: string;
  title: string;
  duration: string;
  content: string; // markdown-lite: **bold**, paragraphs separated by blank lines
  stepImages?: ProcessStep[]; // optional in-lesson flow (subset of module processFlow)
  resources?: AcademyResource[];
}

export interface AcademyModule {
  code: string; // "M1" … "M12"
  moduleNumber: number;
  title: string;
  subtitle: string;
  description: string;
  duration: string;
  mandatory: boolean;
  passMark: number; // 80 (90 for compliance modules)
  maxAttempts: number;
  pointsBase: number; // 100
  pointsFirstAttemptBonus: number; // 50
  pointsPerfectBonus: number; // 25
  learningObjectives: string[];
  processFlow: ProcessStep[];
  lessons: AcademyLesson[];
  keyTerms: KeyTerm[];
  assessmentQuestions: AssessmentQuestion[];
  resources: AcademyResource[];
  completionBadge: string;
}

/* ------------------------------------------------------------------ */
/* Welcome video (shown once as a popup on the Academy landing page)    */
/* Set url to "" to disable the popup. Drop files in public/training/  */
/* or use a full URL (YouTube/Vimeo embed links work too).             */
/* ------------------------------------------------------------------ */

export const WELCOME_VIDEO = {
  title: "Welcome to the Murivest Training Academy",
  description:
    "Watch this short introduction before you begin — it explains how the academy, points and the career ranks fit together.",
  /** e.g. "/training/welcome.mp4" or "https://www.youtube.com/embed/VIDEO_ID" */
  url: "",
} as const;

/* ------------------------------------------------------------------ */
/* Career ranks and leaderboard configuration                           */
/* ------------------------------------------------------------------ */

export interface CareerRank {
  rank: number;
  title: string;
  icon: string;
  pointsMin: number;
  pointsMax: number | null;
  /** Verified company revenue (KSh) attributed to the analyst, required to move up to THIS rank. */
  revenueMin: number;
  employmentBasis: string;
  /** Principal is an executive appointment, never an automatic points promotion. */
  appointmentOnly?: boolean;
}

export const RANKS: CareerRank[] = [
  {
    rank: 1,
    title: "Associate Capital Analyst",
    icon: "🌱",
    pointsMin: 0,
    pointsMax: 499,
    revenueMin: 0,
    employmentBasis: "Commission + approved work payments",
  },
  {
    rank: 2,
    title: "Capital Analyst",
    icon: "📘",
    pointsMin: 500,
    pointsMax: 1499,
    revenueMin: 2_500_000,
    employmentBasis: "Fixed salary + commission + incentives",
  },
  {
    rank: 3,
    title: "Senior Capital Analyst",
    icon: "📗",
    pointsMin: 1500,
    pointsMax: 2999,
    revenueMin: 10_000_000,
    employmentBasis: "Higher salary + enhanced commission + bonuses",
  },
  {
    rank: 4,
    title: "Capital Manager",
    icon: "🏆",
    pointsMin: 3000,
    pointsMax: 5999,
    revenueMin: 25_000_000,
    employmentBasis: "Management salary + enhanced commission + deal bonuses",
  },
  {
    rank: 5,
    title: "Senior Capital Manager",
    icon: "👑",
    pointsMin: 6000,
    pointsMax: 9999,
    revenueMin: 50_000_000,
    employmentBasis: "Leadership salary + strategic incentives + team bonuses",
  },
  {
    rank: 6,
    title: "Principal, Capital & Investments",
    icon: "💎",
    pointsMin: 10_000,
    pointsMax: null,
    revenueMin: 250_000_000,
    employmentBasis: "Executive remuneration + strategic bonuses",
    appointmentOnly: true,
  },
];

export const CAREER_RANKS = RANKS.filter((rank) => !rank.appointmentOnly);

export const LEADERBOARD_CONFIG = {
  currency: "KSh",
  /** KSh of verified company revenue attributed to an analyst per leaderboard point. */
  revenuePerPoint: 10_000,
  /** Principal, Capital & Investments is an appointment — thresholds mark eligibility only. */
  principalEligibility: { points: 10_000, revenue: 5_000_000 },
} as const;

export interface RankProgress {
  rank: CareerRank;
  next: CareerRank | null;
  pointsToNext: number;
  revenueToNext: number;
  pointsProgress: number; // 0–1 toward the next rank's points threshold
  revenueProgress: number; // 0–1 toward the next rank's revenue threshold
  /** Points threshold met but revenue short — the message the leaderboard must show. */
  revenueBlocked: boolean;
  principalEligible: boolean;
}

/** Highest rank whose points AND verified revenue thresholds are both met. */
export function resolveRank(points: number, revenueGenerated: number, role?: string): RankProgress {
  let rank = CAREER_RANKS[0]!;
  for (const r of CAREER_RANKS) {
    if (points >= r.pointsMin && revenueGenerated >= r.revenueMin) rank = r;
  }
  const next = CAREER_RANKS.find((r) => r.rank === rank.rank + 1) ?? null;
  const pointsToNext = next ? Math.max(0, next.pointsMin - points) : 0;
  const revenueToNext = next ? Math.max(0, next.revenueMin - revenueGenerated) : 0;
  const pointsProgress = next ? Math.min(1, points / Math.max(1, next.pointsMin)) : 1;
  const revenueProgress = next ? Math.min(1, revenueGenerated / Math.max(1, next.revenueMin)) : 1;
  const revenueBlocked = !!next && points >= next.pointsMin && revenueGenerated < next.revenueMin;
  const principalEligible =
    role === "managing_director" ||
    (points >= LEADERBOARD_CONFIG.principalEligibility.points &&
      revenueGenerated >= LEADERBOARD_CONFIG.principalEligibility.revenue);
  return { rank, next, pointsToNext, revenueToNext, pointsProgress, revenueProgress, revenueBlocked, principalEligible };
}

/** Leaderboard score: verified points + verified revenue converted at the configured rate. */
export function leaderboardScore(points: number, revenueGenerated: number): number {
  return points + Math.floor(Math.max(0, revenueGenerated) / LEADERBOARD_CONFIG.revenuePerPoint);
}

export const rankByNumber = (n: number): CareerRank | undefined => RANKS.find((r) => r.rank === n);

export const rankByTitle = (title: string): CareerRank | undefined =>
  RANKS.find((r) => r.title.toLowerCase() === title.toLowerCase());

/* ------------------------------------------------------------------ */
/* Shared documents (referenced across modules)                        */
/* ------------------------------------------------------------------ */

const DOC = (file: string) => `/training/documents/${file}`;

const DOCS = {
  nda: { id: "nda", type: "pdf" as const, title: "Associate NDA", url: DOC("01_Associate_NDA.pdf"), description: "Sign and return before system access." },
  commissionCard: { id: "commission-card", type: "pdf" as const, title: "Commission Structure Reference Card", url: DOC("02_Commission_Structure.pdf"), description: "Service-specific client fees, Murivest revenue and employee allocation policy." },
  kpiScorecard: { id: "kpi-scorecard", type: "pdf" as const, title: "KPI Scorecard (Traffic Light)", url: DOC("03_KPI_Scorecard.pdf"), description: "Weekly self-assessment — Green / Amber / Red." },
  dailyWorkflow: { id: "daily-workflow", type: "pdf" as const, title: "Daily Workflow Chart", url: DOC("04_Daily_Workflow_Chart.pdf"), description: "07:30 to 18:00 operating rhythm." },
  assetClassGuide: { id: "asset-class-guide", type: "pdf" as const, title: "Asset Class Reference Guide", url: DOC("05_Asset_Class_Reference.pdf"), description: "Asset types, NOI factors, value drivers." },
  yieldWorksheet: { id: "yield-worksheet", type: "pdf" as const, title: "Yield & Cap Rate Worksheet", url: DOC("06_Yield_CapRate_Worksheet.pdf"), description: "Training exercise with model answers." },
  onboardingChecklist: { id: "onboarding-checklist", type: "pdf" as const, title: "Property Onboarding Checklist", url: DOC("07_Property_Onboarding_Checklist.pdf"), description: "Complete before any property goes live." },
  listingTemplate: { id: "listing-template", type: "pdf" as const, title: "Listing Description Template", url: DOC("08_Listing_Description_Template.pdf"), description: "7-section institutional listing structure." },
  outreachTemplates: { id: "outreach-templates", type: "pdf" as const, title: "Outreach Message Templates", url: DOC("09_Outreach_Message_Templates.pdf"), description: "WhatsApp, LinkedIn, email scripts." },
  sellerCallScript: { id: "seller-call-script", type: "pdf" as const, title: "Seller Cold Call Script Card", url: DOC("10_Seller_Cold_Call_Script.pdf"), description: "Quick reference during live calls." },
  investorQualification: { id: "investor-qualification", type: "pdf" as const, title: "Investor Qualification Framework", url: DOC("11_Investor_Qualification_Framework.pdf"), description: "The 5 qualification questions + scoring." },
  emailPack: { id: "email-pack", type: "pdf" as const, title: "Email Templates Pack", url: DOC("12_Email_Templates_Pack.pdf"), description: "Ready-to-use investor emails." },
  masterFolderMap: { id: "master-folder-map", type: "pdf" as const, title: "Master Folder — Navigation Map", url: DOC("13_Master_Folder_Map.pdf"), description: "Every folder, what lives in it, who owns it." },
  weeklyReport: { id: "weekly-report", type: "pdf" as const, title: "Weekly Report Template", url: DOC("14_Weekly_Report_Template.pdf"), description: "Submit every Friday by 17:00." },
  buyerScorecard: { id: "buyer-scorecard", type: "pdf" as const, title: "Buyer Qualification Scorecard", url: DOC("15_Buyer_Qualification_Scorecard.pdf"), description: "Use on every buyer call." },
  objectionCard: { id: "objection-card", type: "pdf" as const, title: "Objection Handling Quick Reference", url: DOC("16_Objection_Handling_Card.pdf"), description: "Pocket reference — price, DD, KYC, commission." },
  institutionalChecklist: { id: "institutional-checklist", type: "pdf" as const, title: "Institutional Documentation Checklist", url: DOC("17_Institutional_Documentation_Checklist.pdf"), description: "Full document stack for family office and fund deals." },
  linkedinCalendar: { id: "linkedin-calendar", type: "pdf" as const, title: "LinkedIn Content Calendar Template", url: DOC("18_LinkedIn_Content_Calendar.pdf"), description: "Plan weekly content in advance." },
  conductStandards: { id: "conduct-standards", type: "pdf" as const, title: "Professional Conduct Standards", url: DOC("19_Professional_Conduct_Standards.pdf"), description: "Sign and retain. EARB + Data Protection Act 2019." },
  articlePrompt: { id: "article-prompt", type: "doc" as const, title: "Master AI Article Prompt", url: DOC("20_Master_AI_Article_Prompt.docx"), description: "The exact prompt used to generate publishable articles." },
  publishingSOP: { id: "publishing-sop", type: "pdf" as const, title: "Multi-Platform Publishing SOP", url: DOC("21_Multi_Platform_Publishing_SOP.pdf"), description: "Step-by-step posting sequence for all nine channels." },
  propertySOP: { id: "property-sop", type: "pdf" as const, title: "Property Publishing SOP (Internal System)", url: DOC("22_Property_Publishing_SOP.pdf"), description: "How to publish and edit assigned properties." },
};

export { DOCS };

/* ------------------------------------------------------------------ */
/* The 12 modules                                                      */
/* ------------------------------------------------------------------ */

export const MODULES: AcademyModule[] = [
  // ── M1 — Orientation ────────────────────────────────────────────
  {
    code: "M1",
    moduleNumber: 1,
    title: "Murivest orientation and institutional positioning",
    subtitle: "What the firm is, what it stands for, and what your role means",
    description:
      "Murivest Group Ltd is an international commercial real estate services and investment firm operating across East Africa, the United Kingdom, the United Arab Emirates and other international markets. This module establishes the firm's identity, its three services, its operating model, its fee and allocation policy, and the standard every subsequent module is measured against.",
    duration: "45 min",
    mandatory: true,
    passMark: 80,
    maxAttempts: 3,
    pointsBase: 100,
    pointsFirstAttemptBonus: 50,
    pointsPerfectBonus: 25,
    learningObjectives: [
      "Identify the three services Murivest provides and distinguish them from what the firm does not do.",
      "Explain the firm's operating model: mandate-only, non-pooled, KYC/AML-verified, fiduciary standards.",
      "Demonstrate working knowledge of the five prohibited phrases no associate may ever use.",
      "Explain how service-specific client fees become Murivest revenue and how employee shares are allocated.",
      "Distinguish the associate's core mandates — publishing and property — from investment advice.",
      "Produce a three-sentence self-description that passes brand compliance review.",
    ],
    processFlow: [
      {
        stepNumber: 1,
        title: "Read the locked description",
        description:
          "Every session begins with the firm's dictionary entry. Read it once aloud and once silently. The description is not marketing copy — it is the legally correct statement of what Murivest is and what it does.",
        imagePrompt:
          "Square editorial photograph, top-down view of a single sheet of cream #F5F2ED paper on a dark walnut desk, the printed text of a company dictionary entry visible but not legible, a single gold #8B6C2A fountain pen resting parallel to the page, deep green #1C2B1E leather desk mat at the edges, soft window light from the upper left. Style: Harvard Business Review opening spread, no people, no hands.",
        imageAltText:
          "A single sheet of cream paper with printed text on a dark desk, a gold pen beside it, lit from the upper left.",
        imageUrl:"/training/1.png",
      },
      {
        stepNumber: 2,
        title: "Memorise the three services",
        description:
          "Brokerage, property and asset management, investment property services. These three phrases appear on every document, every signature, every property listing and every article the firm publishes. You will be asked to name them from memory at the start of the next session.",
        imagePrompt:
          "Wide flat infographic, cream #F5F2ED background, three equal vertical columns separated by thin sand #C4B49A hairlines. Each column contains a gold #8B6C2A uppercase eyebrow and a deep green #1C2B1E serif heading: 'Brokerage', 'Property and Asset Management', 'Investment Property Services'. Below each heading, two lines of muted charcoal #5A5A5A body text. No icons, no illustrations. Style: institutional annual report spread.",
        imageAltText:
          "Three columns on a cream background, each with a gold eyebrow and a deep green heading naming one of the three services.",
      },
      {
        stepNumber: 3,
        title: "Memorise the five prohibited phrases",
        description:
          "There are five sentences you must never say to a client, a seller or an investor. They are listed in the module PDF. Memorise them before your first call.",
        imagePrompt:
          "Portrait editorial photograph of a printed A5 card, cream #F5F2ED stock, mounted on a deep green #1C2B1E leather surface. Five numbered lines of serif text visible but not legible, each preceded by a gold #8B6C2A numeral. A sand #C4B49A hairline rule separates the header from the list. Soft directional lighting from the right. Style: private bank welcome pack.",
        imageAltText:
          "A printed card on a green leather surface listing five numbered lines, lit from the right.",
      },
      {
        stepNumber: 4,
        title: "Sign the NDA",
        description:
          "The non-disclosure agreement is a legal instrument, not a formality. It protects the client, the deal and the firm. You sign it before accessing any system, and you retain a signed copy for the duration of your association.",
        imagePrompt:
          "Square editorial photograph, close crop of a signature being made in black ink on the signature line of a cream #F5F2ED document, the word 'NON-DISCLOSURE AGREEMENT' legible in the document header in a small serif face, a gold #8B6C2A pen barrel visible in the frame, deep green #1C2B1E desk surface beneath. Style: legal document photography, natural window light, no faces.",
        imageAltText:
          "A hand signing a non-disclosure agreement on cream paper, with a gold pen and a green desk visible.",
      },
      {
        stepNumber: 5,
        title: "Review the website",
        description:
          "Open murivest.com. Read the homepage, the About page and the current property listings. Note three specific things that set it apart from a typical estate agency site. Bring those three notes to the next session.",
        imagePrompt:
          "Wide editorial photograph of a laptop screen viewed over the shoulder of a person seated at a desk, the screen showing a cream and deep green website homepage with a serif headline, the desk surface in the foreground showing a cream notebook and a pen. The screen content is legible enough to identify the layout but not the small text. Style: Wallpaper magazine workspace photography.",
        imageAltText:
          "A laptop screen showing a cream and green website homepage, viewed from behind the seated viewer.",
      },
      {
        stepNumber: 6,
        title: "Write the three-sentence description",
        description:
          "In your own words, describe what Murivest does in three sentences. Submit it to your manager. If any sentence contains the word 'advisory', the word 'fund', or a promise of returns, it will be returned to you for rewrite.",
        imagePrompt:
          "Square photograph of an open cream #F5F2ED notebook with three handwritten lines in dark ink, a gold #8B6C2A pen laid diagonally across the page, the handwriting not legible but the three-sentence structure visible. Deep green #1C2B1E notebook cover edges visible. Style: desk detail, morning light.",
        imageAltText:
          "An open notebook with three handwritten lines and a gold pen laid diagonally across the page.",
      },
    ],
    lessons: [
      {
        id: "M1-1",
        title: "Welcome to Murivest Group Ltd",
        duration: "12 min",
        content: `Murivest Group Ltd is an international commercial real estate services and investment firm operating across East Africa, the United Kingdom, the United Arab Emirates and other international markets.

The firm provides **brokerage, property and asset management, and investment property services** in respect of Grade A income-producing commercial assets. It connects institutional firms, institutional investors and retail investors to those assets on a direct, non-pooled, mandate-only basis.

Every engagement is conducted under fiduciary standards and applicable KYC/AML requirements. The firm does not pool capital, operate collective investment schemes or offer unlicensed financial products.

That description is not marketing copy. It is the legally correct statement of what the firm is and what it does. You will be asked to reproduce it without embellishment.

**What you are not**

You are not an investment adviser. You are not authorised to give investment, legal or tax advice. If a client asks whether a property is a good investment, you gather the information and escalate to the deal team. The deal team responds under mandate.

**What you are**

You are an Associate Capital Analyst. Your two core mandates are **publishing** — AI-assisted articles across nine channels with your attribution — and **property** — publishing and editing assigned properties to institutional standard.

Everything in this academy supports those two mandates.`,
        resources: [DOCS.nda],
      },
      {
        id: "M1-2",
        title: "The business model and where your commission comes from",
        duration: "15 min",
        content: `Murivest's fee depends on the revenue source and the agreed terms for that transaction. Property-sale commission percentages are set for each property and owner; there is no rank-based client-fee cap. For leases, Murivest charges one month's rent less any service charge included in that rent. If the owner does not pay an agent, the tenant pays the agreed representation fee. Viewing fees are KSh 500 for tenants and KSh 10,000 for buyers. Buyer representation for auctions is 2% of the transaction value; other unique buyer services are priced for the specific engagement.

**Client fees are Murivest revenue, not employee commission.** The employee's share is calculated from the fee Murivest earns, not from the property's transaction value. The contribution allocation is approved per deal and the total shares cannot exceed Murivest's collected fee.

**Your personal share follows the allocation policy.** Every transaction carries a commission allocation record recognising six contributions: origination, investor acquisition, client conversion, deal execution, negotiation and closing. One analyst may hold more than one role. When you log a new lead, that is **origination** — the lead is tagged to you permanently. When the deal escalates, a junior or senior analyst takes up the **conversion** and the **close**, and the allocation record reflects both contributions.

**How your commission is traced.** Every article you publish and every property you publish carries your name, your direct contact and your advisor code. When an investor enquires through your content, the lead is tagged to you in the system — permanently. Sourcing credit and buyer credit follow you. Protect your attribution as you would protect your income, because that is what it is.

Your commission structure is set out in your associate agreement. It covers sourcing credit for properties you bring, publishing credit for content that generates qualified inbound leads, and buyer credit for investors you qualify who close.`,
        resources: [DOCS.commissionCard],
      },
      {
        id: "M1-3",
        title: "Expectations, career path and the leaderboard",
        duration: "12 min",
        content: `This is not a passive role. The analysts who succeed treat it as a business, because it is.

**Weekly minimum activity.** Twenty or more property sourcing conversations. Fifty or more investor outreach messages. Thirty or more CRM follow-ups. Twenty or more LinkedIn actions. Daily content publishing or property tasks as assigned. Three to five meetings booked. Daily activity log submitted every working day. Weekly report every Friday by 17:00.

**Primary mandates for an Associate Capital Analyst.** First, publish AI-assisted articles to the Murivest website, Medium, Blogger, LinkedIn, Instagram, Google Posts, Quora and Reddit — always with your contact attribution. Second, publish and edit properties assigned to you on the internal system to institutional standard.

**The career path.** The five analyst ranks are Associate Capital Analyst → Capital Analyst → Senior Capital Analyst → Capital Manager → Senior Capital Manager. Principal, Capital & Investments is an executive appointment, not an analyst career rank.
**Points and revenue move analysts up.** Analysts earn points for verified work — completing modules, publishing, sourcing and closing — and the firm records the verified revenue they generate. Both count: points open the promotion review, and **verified revenue generated is required to move up the analyst ranks**. The firm leaderboard ranks analysts on a combined score, refreshed continuously. Points establish eligibility; they never replace competence, conduct or management approval.`,
        resources: [DOCS.kpiScorecard, DOCS.dailyWorkflow, DOCS.commissionCard],
      },
    ],
    keyTerms: [
      { term: "Mandate-only", definition: "An engagement model in which the firm acts only under a written mandate, and only for verified clients." },
      { term: "Non-pooled", definition: "A model in which the firm does not pool capital or operate collective investment schemes." },
      { term: "KYC/AML", definition: "Know Your Customer and Anti-Money Laundering — the identity and source-of-funds verification required before every engagement." },
      { term: "Fiduciary standards", definition: "The standard of conduct requiring the firm to act in the client's interest, with documented reasoning and disclosure of conflicts." },
      { term: "Grade A", definition: "The highest quality band of commercial property, characterised by prime location, modern specification, strong tenant covenants and institutional ownership." },
      { term: "Attribution", definition: "The contact block on every article and listing that permanently tags the resulting enquiry to the publishing analyst's advisor code." },
      { term: "Commission allocation record", definition: "The per-transaction record recognising each contribution — origination, investor acquisition, client conversion, deal execution, negotiation and closing — from which personal commission shares are approved." },
      { term: "Origination", definition: "The contribution of logging a new lead or introducing the property or investment opportunity; the first contribution recognised in the allocation record." },
    ],
    assessmentQuestions: [
      {
        id: "M1-Q1",
        question: "Which of the following best describes Murivest Group Ltd?",
        options: [
          "A residential estate agency headquartered in Nairobi",
          "An international commercial real estate services and investment firm operating across East Africa, the UK, the UAE and other markets",
          "A property development company",
          "A collective investment fund",
        ],
        correctIndex: 1,
        explanation: "The firm's dictionary description states it is an international commercial real estate services and investment firm, not an estate agency, developer or fund.",
      },
      {
        id: "M1-Q2",
        question: "Which three services does Murivest provide?",
        options: [
          "Valuation, auctioneering and conveyancing",
          "Brokerage, property and asset management, and investment property services",
          "Development, construction and sales",
          "Insurance, banking and leasing",
        ],
        correctIndex: 1,
        explanation: "The three services are brokerage, property and asset management, and investment property services.",
      },
      {
        id: "M1-Q3",
        question: "Which phrase is prohibited as a firm descriptor?",
        options: [
          "Commercial real estate services",
          "Investment property services",
          "Advisory firm",
          "Property and asset management",
        ],
        correctIndex: 2,
        explanation: "The firm does not describe itself as an 'advisory firm' — that phrase is reserved for professional firms that provide regulated financial advice.",
      },
      {
        id: "M1-Q4",
        question: "A client asks whether a commercial property is a good investment. What do you do?",
        options: [
          "Give your personal opinion based on the numbers",
          "Tell the client it is an excellent opportunity",
          "Gather the information and escalate to the deal team, who respond under mandate",
          "Recommend that they speak to a lawyer",
        ],
        correctIndex: 2,
        explanation: "You are not authorised to give investment advice. The deal team responds under mandate after documented analysis.",
      },
      {
        id: "M1-Q5",
        question: "What determines the client-facing fee Murivest earns?",
        options: [
          "The employee's career rank",
          "The revenue source and agreed terms for that transaction",
          "A fixed percentage of every property's value",
          "The employee's allocation share",
        ],
        correctIndex: 1,
        explanation: "Client-facing fees depend on the service and its agreed terms; employee shares are calculated separately from Murivest's revenue.",
      },
      {
        id: "M1-Q6",
        question: "An Associate Capital Analyst logs a new lead, and the deal later escalates to a Senior Capital Analyst who converts the client and closes. Who holds origination credit?",
        options: [
          "The Senior Capital Analyst, because they closed the deal",
          "The Associate Capital Analyst, because they logged the lead — origination is recognised separately from conversion and closing",
          "Credit is split evenly regardless of contribution",
          "The Principal, because all credit flows to the deal lead",
        ],
        correctIndex: 1,
        explanation: "Logging the lead is origination and belongs to the analyst who logged it; conversion and closing are recognised separately in the allocation record.",
      },
      {
        id: "M1-Q7",
        question: "What is the purpose of the NDA?",
        options: [
          "To protect the analyst from liability",
          "To protect clients, deals and the firm's business through a legally binding confidentiality instrument",
          "To give the analyst access to public property listings",
          "To meet a tax filing requirement",
        ],
        correctIndex: 1,
        explanation: "The NDA is a legal instrument that protects the client, the deal and the firm — not the analyst personally.",
      },
      {
        id: "M1-Q8",
        question: "What does 'mandate-only' engagement mean?",
        options: [
          "Any client can engage with the firm informally",
          "The firm only acts under a written mandate, and only for verified clients",
          "The firm takes only written instructions from other agents",
          "The firm does not accept commissions",
        ],
        correctIndex: 1,
        explanation: "A mandate-only engagement model means the firm acts only under a written mandate and only for clients who have passed KYC/AML verification.",
      },
      {
        id: "M1-Q9",
        question: "How is an analyst's commission traced to them?",
        options: [
          "Through a manual ledger kept by the Principal",
          "Through the contact block on every published article and property, which tags the resulting enquiry to the analyst's advisor code",
          "Through the analyst's LinkedIn profile",
          "Through a spreadsheet the analyst maintains personally",
        ],
        correctIndex: 1,
        explanation: "The contact block on every published piece carries the advisor code — enquiries through it are permanently tagged to that analyst in the system.",
      },
      {
        id: "M1-Q10",
        question: "What is the correct term for an Associate's title at Murivest?",
        options: [
          "Associate Investment Advisor",
          "Associate Capital Advisor",
          "Associate Capital Analyst",
          "Junior Property Broker",
        ],
        correctIndex: 2,
        explanation: "The title is 'Associate Capital Analyst'. 'Advisor' is not used as an associate title because it carries regulatory implications in some jurisdictions.",
      },
      {
        id: "M1-Q11",
        question: "Which of the following is a prohibited action for an Associate?",
        options: [
          "Publishing a market commentary article on Medium with your attribution block",
          "Sharing an off-market property's exact address and pricing on Reddit",
          "Reading the firm's website homepage to understand its positioning",
          "Asking a client to complete KYC verification",
        ],
        correctIndex: 1,
        explanation: "Publishing an off-market property's exact details on any public platform — including Reddit — breaches the firm's confidentiality and non-circumvention rules.",
      },
      {
        id: "M1-Q12",
        question: "What happens if a self-description contains the word 'advisory' when describing Murivest?",
        options: [
          "It is accepted as a harmless synonym",
          "It is returned for rewrite because the firm does not describe itself as an advisory firm",
          "It is published only if approved by the deal team",
          "It is accepted if the sentence also contains 'commercial real estate'",
        ],
        correctIndex: 1,
        explanation: "The word 'advisory' as a firm descriptor is prohibited. Any self-description containing it is returned for rewrite.",
      },
    ],
    resources: [DOCS.nda, DOCS.commissionCard, DOCS.kpiScorecard, DOCS.dailyWorkflow],
    completionBadge: "🎓 Orientation Complete",
  },

  // ── M2 — Fundamentals ───────────────────────────────────────────
  {
    code: "M2",
    moduleNumber: 2,
    title: "Real estate fundamentals",
    subtitle: "Asset classes, yield, cap rates and NOI",
    description:
      "Before you can publish a property or speak to an investor, you must know what type of asset you are dealing with and what drives its value. Every serious investor asks two questions immediately: what is the yield, and what is the cap rate? This module teaches you to answer both within sixty seconds.",
    duration: "55 min",
    mandatory: true,
    passMark: 80,
    maxAttempts: 3,
    pointsBase: 100,
    pointsFirstAttemptBonus: 50,
    pointsPerfectBonus: 25,
    learningObjectives: [
      "Identify the six commercial asset classes and give one Nairobi example of each.",
      "Calculate net operating income using the standard NOI factors.",
      "Compute gross yield and cap rate for any priced asset within sixty seconds.",
      "Distinguish asset classes by NOI factor and operational burden.",
      "Explain why yield answers the first question every investor asks.",
      "Apply the publishing rule: no listing ships without gross rent, NOI, cap rate and yield.",
    ],
    processFlow: [
      {
        stepNumber: 1,
        title: "Open the asset class reference",
        description:
          "Trigger. Every valuation conversation starts from the Asset Class Reference Guide. Open it, confirm the asset type, and note the NOI factor before touching any numbers.",
        imagePrompt:
          "Wide top-down photograph of a printed asset class reference guide open on a cream #F5F2ED desk pad, a data table visible but not legible, a gold #8B6C2A ruler at the page edge, deep green #1C2B1E notebook beside it. Style: HBR workspace photography.",
        imageAltText: "A printed reference guide with a table open on a cream desk pad beside a notebook.",
      },
      {
        stepNumber: 2,
        title: "Classify the asset",
        description:
          "Place the property in one of six classes: office, mixed-use, retail, industrial and warehousing, hospitality, or land. The class determines the NOI factor and the investor profile you publish for.",
        imagePrompt:
          "Flat infographic on cream #F5F2ED background, six square tiles in two rows separated by sand #C4B49A hairlines, each tile headed in deep green #1C2B1E serif with a gold #8B6C2A numeral: Office, Mixed-use, Retail, Industrial, Hospitality, Land. No illustrations. Style: institutional annual report.",
        imageAltText: "A two-row grid of six labelled tiles, one per commercial asset class.",
      },
      {
        stepNumber: 3,
        title: "Compute the NOI",
        description:
          "Net operating income is gross annual rent minus operating expenses, before debt service. For quick underwriting, apply the class NOI factor to gross rent: office 0.70, retail 0.75, industrial 0.85, hospitality 0.65, land 1.00.",
        imagePrompt:
          "Wide flat infographic, cream #F5F2ED background, a single calculation strip: 'Gross rent × NOI factor = NOI' in deep green #1C2B1E serif, with the NOI factor table beneath in charcoal #5A5A5A and one row highlighted in gold #8B6C2A. Style: institutional data spread.",
        imageAltText: "A calculation strip showing gross rent multiplied by an NOI factor, with the factor table beneath.",
      },
      {
        stepNumber: 4,
        title: "Compute the gross yield",
        description:
          "Gross yield = annual rental income ÷ purchase price × 100. A building producing KES 45M rent on a KES 450M price yields 10%. This is the first number an investor reads — it must be in the first two paragraphs of every listing.",
        imagePrompt:
          "Square flat infographic on cream #F5F2ED, the yield formula in deep green #1C2B1E serif across the centre, a worked example beneath — 'KES 45M ÷ KES 450M = 10%' — with the result emphasised in gold #8B6C2A. Style: institutional data card.",
        imageAltText: "A yield formula card with the worked example KES 45M over KES 450M equal to ten percent.",
      },
      {
        stepNumber: 5,
        title: "Compute the cap rate",
        description:
          "Cap rate = NOI ÷ property value. The KES 45M office at the 0.70 factor produces KES 31.5M NOI; at KES 450M value the cap rate is 7%. Yield and cap rate together tell the investor what the income is worth.",
        imagePrompt:
          "Wide flat infographic on cream #F5F2ED, a two-line waterfall in deep green #1C2B1E serif — gross rent to NOI to cap rate — each step separated by a sand #C4B49A hairline, the final 7% figure in gold #8B6C2A. Style: institutional analytics spread.",
        imageAltText: "A two-line waterfall from gross rent to NOI to a seven percent cap rate.",
      },
      {
        stepNumber: 6,
        title: "Verify the financial summary",
        description:
          "Verifiable output. Before any listing goes live, its Financial Summary must state asking price, annual gross rental income, gross yield and estimated cap rate. Never publish a number you cannot defend on a call.",
        imagePrompt:
          "Square screenshot-style image of a property financial summary panel on cream background: four labelled rows — asking price, annual gross rental income, gross yield, estimated cap rate — each with a gold #8B6C2A tick mark, deep green #1C2B1E heading. Style: institutional CMS screenshot.",
        imageAltText: "A financial summary panel with four labelled rows, each marked with a tick.",
      },
    ],
    lessons: [
      {
        id: "M2-1",
        title: "Commercial property types and asset classes",
        duration: "25 min",
        content: `**Offices** are valued on net leasable area, lease terms and occupancy. Grade A offices in Westlands or Upper Hill command premium rents. Nairobi reference assets: Rahimtulla Trust, Absa Towers, Uchumi House.

**Mixed-use** combines retail, office and sometimes residential space. Common in the CBD, with diverse tenant profiles and high commission potential. Examples: Absa Towers, BASL House.

**Retail** — shopping centres, strips and standalone shops — is valued on tenant quality and foot traffic. **Industrial and warehousing** — logistics, manufacturing, cold storage — is booming on East African regional trade and carries the most efficient NOI factor at 0.85.

**Hospitality** — hotels, serviced apartments, lodges — involves complex underwriting with RevPAR and occupancy, an NOI factor of 0.65 and the highest operational burden. **Land** is the purest play: NOI factor 1.0, pure capital value with no income, and critically important in Nairobi and coastal markets through the firm's dedicated land desk.

**Student housing and seniors housing** are emerging classes with growing family office interest.

The first question any investor asks is: what is the yield? Your published listings must answer it in the first two paragraphs.`,
        resources: [DOCS.assetClassGuide],
      },
      {
        id: "M2-2",
        title: "Yield, cap rates and NOI",
        duration: "20 min",
        content: `**Yield = annual rental income ÷ purchase price × 100.** KES 45M rent on a KES 450M price is a 10% yield.

**Cap rate = NOI ÷ property value.** NOI is gross rent minus operating expenses, before debt service.

**NOI factors — memorise:** Office 0.70 · Retail 0.75 · Industrial 0.85 · Residential 0.70 · Mixed-use 0.70 · Hospitality 0.65 · Land 1.00.

**Worked example.** Office building, KES 45M gross rent, 0.70 factor → KES 31.5M NOI → at KES 450M value, cap rate = 7%.

Run this calculation mentally within sixty seconds for any asset. Investors will test the numbers on the first call, and credibility lost in print is lost permanently.`,
        resources: [DOCS.yieldWorksheet],
      },
      {
        id: "M2-3",
        title: "The publishing rule",
        duration: "10 min",
        content: `When you publish any property listing, four numbers must be present and correct in the Financial Summary: **asking price, annual gross rental income, gross yield, and estimated cap rate.**

Never publish a yield you cannot defend on a call. If the rent roll is unverified, say so and show the basis. If the NOI is estimated, label it as an estimate. Investors reward precision and punish guesswork — and the firm's fee scale assumes the numbers you publish survive due diligence.`,
        resources: [DOCS.yieldWorksheet, DOCS.listingTemplate],
      },
    ],
    keyTerms: [
      { term: "NOI", definition: "Net operating income — gross rental income minus operating expenses, before debt service." },
      { term: "NOI factor", definition: "The standard ratio applied to gross rent to estimate NOI for an asset class, e.g. 0.70 for offices." },
      { term: "Gross yield", definition: "Annual rental income divided by purchase price, expressed as a percentage." },
      { term: "Cap rate", definition: "Net operating income divided by property value, expressed as a percentage." },
      { term: "Net leasable area", definition: "The floor area a tenant actually occupies and pays for — the basis of office valuation." },
      { term: "RevPAR", definition: "Revenue per available room — the core underwriting metric for hospitality assets." },
      { term: "Grade A", definition: "The highest quality band of commercial building: prime location, modern specification, strong covenants." },
    ],
    assessmentQuestions: [
      { id: "M2-Q1", question: "Which asset class carries the highest standard NOI factor?", options: ["Hospitality", "Industrial and warehousing", "Office", "Retail"], correctIndex: 1, explanation: "Industrial carries a 0.85 NOI factor — the most efficient of the income-producing classes." },
      { id: "M2-Q2", question: "A building produces KES 45M gross rent on a KES 450M price. What is the gross yield?", options: ["7%", "10%", "12.5%", "15%"], correctIndex: 1, explanation: "45 ÷ 450 × 100 = 10%." },
      { id: "M2-Q3", question: "Using the 0.70 office factor, what is the NOI on KES 45M gross rent?", options: ["KES 27M", "KES 31.5M", "KES 35M", "KES 45M"], correctIndex: 1, explanation: "45 × 0.70 = 31.5M." },
      { id: "M2-Q4", question: "At KES 450M value, what cap rate does KES 31.5M NOI produce?", options: ["5%", "7%", "10%", "12%"], correctIndex: 1, explanation: "31.5 ÷ 450 = 7%." },
      { id: "M2-Q5", question: "What is the NOI factor for land?", options: ["0.65", "0.70", "0.85", "1.00"], correctIndex: 3, explanation: "Land produces no income, so the factor is 1.00 — pure capital value." },
      { id: "M2-Q6", question: "Which metric is central to hospitality underwriting?", options: ["Net leasable area", "RevPAR", "Foot traffic", "Gross floor area"], correctIndex: 1, explanation: "Revenue per available room (RevPAR) together with occupancy drives hotel valuation." },
      { id: "M2-Q7", question: "Which four numbers must every published listing's Financial Summary state?", options: ["Asking price, gross rental income, gross yield, estimated cap rate", "Price, mortgage, title number and rates", "Rent, service charge, insurance and tax", "Asking price, photos, floor plan and GPS"], correctIndex: 0, explanation: "Asking price, annual gross rental income, gross yield and estimated cap rate are mandatory on every listing." },
      { id: "M2-Q8", question: "What is the first question almost every investor asks?", options: ["Who is the architect?", "What is the yield?", "How old is the building?", "Who manages the property?"], correctIndex: 1, explanation: "Yield is the first question — which is why every listing answers it in the first two paragraphs." },
      { id: "M2-Q9", question: "Why does industrial and warehousing carry the most efficient NOI factor?", options: ["Single large tenants and simple operations on regional trade growth", "It is the newest asset class", "Banks finance it more cheaply", "It requires no maintenance"], correctIndex: 0, explanation: "Long leases to single large tenants and simple operations make industrial the most efficient income class at 0.85." },
      { id: "M2-Q10", question: "The NOI factor is applied to gross rent to estimate what?", options: ["Debt service", "Net operating income", "Purchase price", "Gross yield"], correctIndex: 1, explanation: "NOI = gross rent × NOI factor, before debt service." },
    ],
    resources: [DOCS.assetClassGuide, DOCS.yieldWorksheet],
    completionBadge: "📐 Fundamentals Certified",
  },

  // ── M3 — Property publishing ────────────────────────────────────
  {
    code: "M3",
    moduleNumber: 3,
    title: "Property publishing on the internal system",
    subtitle: "Onboarding checklist, uploads, institutional listing descriptions and SEO",
    description:
      "Every property that enters the pipeline is published in two places: the internal system and the Murivest website. Nothing goes live without the complete onboarding checklist, and every listing reads like an investment memorandum — not a classified ad.",
    duration: "50 min",
    mandatory: true,
    passMark: 80,
    maxAttempts: 3,
    pointsBase: 100,
    pointsFirstAttemptBonus: 50,
    pointsPerfectBonus: 25,
    learningObjectives: [
      "List every field required by the Property Onboarding Checklist before an upload.",
      "Complete an internal system property upload with correct media and status.",
      "Publish the matching website listing under the same PRT reference.",
      "Write an SEO title that captures investor search traffic.",
      "Produce the seven-section institutional listing description.",
      "Attach your attribution block to every listing you publish.",
    ],
    processFlow: [
      {
        stepNumber: 1,
        title: "Collect the onboarding checklist",
        description:
          "Trigger. Nothing uploads without the complete Property Onboarding Checklist: identity, legal, location, financial, technical and media items. An incomplete checklist stops the process until it is complete.",
        imagePrompt:
          "Wide top-down photograph of a printed checklist on cream #F5F2ED paper clipped to a deep green #1C2B1E folder, several boxes ticked in gold #8B6C2A ink, a fountain pen resting at the top margin, soft window light. Style: institutional operations photography.",
        imageAltText: "A printed checklist clipped to a green folder with several boxes ticked in gold ink.",
      },
      {
        stepNumber: 2,
        title: "Verify the legal identity fields",
        description:
          "Title deed number, land reference number and registered owner — the owner must match the title exactly. Ownership structure and any involved agent's EARB number are recorded before anything else moves.",
        imagePrompt:
          "Square editorial photograph, close crop of a title deed document on cream #F5F2ED paper with a gold #8B6C2A paperclip, header text legible but body text not, a magnifying glass at the corner, deep green #1C2B1E surface beneath. Style: legal due diligence photography.",
        imageAltText: "A title deed on cream paper with a paperclip and magnifying glass on a green surface.",
      },
      {
        stepNumber: 3,
        title: "Upload to the internal system",
        description:
          "Open the property workspace, complete every field, upload the minimum five high-resolution exterior photos and the floor plan, set the status, and assign yourself as publishing advisor.",
        imagePrompt:
          "Square screenshot-style image of a property workspace form on cream background: fields for name, address, price and floor area visible, a media upload area with five photo thumbnails, status dropdown and publishing advisor field, deep green #1C2B1E save button. Style: institutional CMS screenshot.",
        imageAltText: "A property workspace form with fields, photo thumbnails, status and advisor fields.",
      },
      {
        stepNumber: 4,
        title: "Publish the website listing",
        description:
          "Publish to the Murivest website simultaneously, using the same PRT reference so the internal record and the public listing always match. One property, one reference, everywhere.",
        imagePrompt:
          "Wide split-screen screenshot composition, left half showing an internal property record with a PRT reference field highlighted in gold #8B6C2A, right half showing the matching website listing form with the same reference, both on cream #F5F2ED background. Style: institutional side-by-side comparison.",
        imageAltText: "Two side-by-side forms — internal record and website listing — sharing the same reference number.",
      },
      {
        stepNumber: 5,
        title: "Write the SEO title",
        description:
          "Do not write 'Uchumi House'. Write 'Uchumi House — Grade A Mixed-Use Building for Sale in Nairobi CBD, KES 450M'. Asset type + grade + location + use case + price is how organic investor search traffic is captured.",
        imagePrompt:
          "Square flat infographic on cream #F5F2ED, a search results mock-up: one weak title struck through in charcoal #5A5A5A and one strong institutional title beneath it in deep green #1C2B1E serif with the price in gold #8B6C2A. Style: search engine results annotated editorially.",
        imageAltText: "A search results mock-up with a weak title struck through and a strong institutional title beneath.",
      },
      {
        stepNumber: 6,
        title: "Complete the seven-section description",
        description:
          "SEO headline, investment overview, property specifications, location and accessibility, financial summary, acquisition rationale, and call to action. Every section filled — the listing must read like an investment memorandum.",
        imagePrompt:
          "Wide flat infographic on cream #F5F2ED, seven numbered rows separated by sand #C4B49A hairlines, each row with a gold #8B6C2A numeral and a deep green #1C2B1E serif heading naming one section of the listing template. Style: institutional document architecture.",
        imageAltText: "Seven numbered rows naming the sections of the institutional listing template.",
      },
      {
        stepNumber: 7,
        title: "Check the attribution block",
        description:
          "Verifiable output. Before the listing goes live, confirm it ends with your name, direct phone, WhatsApp, email and advisor code. Attribution is how the commission system traces every enquiry to you.",
        imagePrompt:
          "Square editorial photograph of the base of a printed listing page on cream #F5F2ED stock, a contact block of five serif lines above a gold #8B6C2A hairline rule, deep green #1C2B1E desk beneath. Style: business stationery close-up.",
        imageAltText: "The base of a printed listing showing a five-line contact block above a gold rule.",
      },
    ],
    lessons: [
      {
        id: "M3-1",
        title: "The onboarding checklist and uploads",
        duration: "20 min",
        content: `Required before any upload: property name · PRT reference (generated in the system) · full address and GPS coordinates · title deed number · land reference number · registered owner (must match the title) · ownership structure · asking price in KES · annual rental income if tenanted · total floor area · number of floors · year built or renovated · building grade (A+/A/A−/B+/B/B−/C) · minimum five high-resolution exterior photos · floor plan if available · seller motivation · exclusivity status.

**In the internal system:** open the property workspace → complete every field → upload media → set status → assign yourself as publishing advisor. **On the website:** publish the matching listing under the same PRT reference.

**Deal context is completed within 48 hours of first seller contact:** motivation (liquidity, divestment, loan due, relocation), exclusivity (exclusive, co-exclusive, open), any involved agent with EARB number, seller timeline, and previous marketing history.

Do not enter a property into the website or internal system until all identity, legal, location, financial, technical and media items are complete.`,
        resources: [DOCS.onboardingChecklist, DOCS.propertySOP],
      },
      {
        id: "M3-2",
        title: "Institutional listing descriptions and SEO",
        duration: "20 min",
        content: `Most listings in Kenya read "nice property, good location, call for info". That is not how we operate. Our listings read like investment memoranda — clear, data-driven, institutional.

**The seven-section template.** (1) SEO headline — asset type + grade + location + use case + price, e.g. "Grade A Mixed-Use Commercial Building — Nairobi CBD — KES 450M — Institutional Investment Opportunity". (2) Investment overview — two to three sentences leading with the financial case. (3) Property specifications. (4) Location and accessibility. (5) Financial summary — asking price, gross income, gross yield, estimated cap rate. (6) Acquisition rationale — why an institutional buyer or family office would acquire it. (7) Call to action — your name, direct phone, WhatsApp and email.

**SEO.** Target phrases investors actually search — "commercial property for sale Nairobi", "office building for sale Westlands", "KES 500M real estate investment Kenya" — used naturally in the title and first paragraph.

Every listing ends with your contact block. When an investor enquires, the system tags that lead to you. Your published portfolio is a lead engine that pays you for years.`,
        resources: [DOCS.listingTemplate],
      },
    ],
    keyTerms: [
      { term: "PRT reference", definition: "The unique property reference generated in the internal system and reused on the website listing so records always match." },
      { term: "Onboarding checklist", definition: "The complete identity, legal, location, financial, technical and media requirements collected before any property is uploaded." },
      { term: "SEO headline", definition: "The listing title built from asset type, grade, location, use case and price to capture investor search traffic." },
      { term: "Attribution block", definition: "Your name, direct contact and advisor code at the end of every listing — the mechanism that traces enquiries and commission to you." },
      { term: "Exclusivity", definition: "Whether the firm holds an exclusive, co-exclusive or open mandate on the property; a field on every seller record." },
      { term: "Building grade", definition: "The quality band of a commercial building, from A+ to C, recorded on every listing." },
      { term: "Seller motivation", definition: "The recorded reason for sale — liquidity, divestment, loan due or relocation — completed within 48 hours of first contact." },
    ],
    assessmentQuestions: [
      { id: "M3-Q1", question: "When may a property be entered into the internal system?", options: ["As soon as a seller phones", "After a verbal go-ahead from any agent", "Only when every onboarding checklist item is complete", "Once photos are ready, even if legal fields are pending"], correctIndex: 2, explanation: "Nothing uploads until all identity, legal, location, financial, technical and media items are complete." },
      { id: "M3-Q2", question: "Which reference links the internal record and the website listing?", options: ["The agent's EARB number", "The PRT reference", "The GPS coordinates", "The seller's phone number"], correctIndex: 1, explanation: "The same PRT reference is used in both places so internal and public records always match." },
      { id: "M3-Q3", question: "Which is the correct institutional SEO title pattern?", options: ["'Great investment opportunity in town'", "'Uchumi House'", "'Uchumi House — Grade A Mixed-Use Building for Sale in Nairobi CBD, KES 450M'", "'Cheap building for sale, call now'"], correctIndex: 2, explanation: "Asset type + grade + location + use case + price captures organic investor search traffic." },
      { id: "M3-Q4", question: "Within how many hours of first seller contact must deal context be completed?", options: ["12 hours", "24 hours", "48 hours", "One week"], correctIndex: 2, explanation: "Motivation, exclusivity, involved agents, timeline and marketing history are completed within 48 hours." },
      { id: "M3-Q5", question: "How many high-resolution exterior photos are the minimum for upload?", options: ["Two", "Three", "Five", "Ten"], correctIndex: 2, explanation: "A minimum of five high-resolution exterior photos is required." },
      { id: "M3-Q6", question: "What are the seven sections of the institutional listing description?", options: ["Headline, story, gallery, map, price, agent, footer", "SEO headline, investment overview, specifications, location, financial summary, acquisition rationale, call to action", "Title, subtitle, body, tags, images, links, author", "Overview, rent, yield, cap rate, photos, plan, contact"], correctIndex: 1, explanation: "The seven-section template runs from SEO headline to call to action." },
      { id: "M3-Q7", question: "Which fields appear in the Financial Summary section?", options: ["Asking price, gross income, gross yield, estimated cap rate", "Owner name, title number, LR number", "Photos, floor plan, GPS", "Agent code, EARB number, commission"], correctIndex: 0, explanation: "The financial summary carries the four mandatory numbers from Module 2." },
      { id: "M3-Q8", question: "Why does every listing end with your attribution block?", options: ["It is a legal requirement from EARB", "It traces every enquiry and its commission to you in the system", "It improves page loading speed", "It replaces the need for SEO"], correctIndex: 1, explanation: "Attribution is how the system permanently tags enquiries — and therefore credit — to the publishing analyst." },
      { id: "M3-Q9", question: "The registered owner field must match what?", options: ["The seller's phone account name", "The title deed exactly", "The property's postal address", "The previous agent's records"], correctIndex: 1, explanation: "The registered owner must match the title before the property enters the pipeline." },
      { id: "M3-Q10", question: "Which SEO phrases should the title and first paragraph target?", options: ["Latin legal terms", "Phrases investors actually search, used naturally", "The firm's internal folder codes", "The seller's full name"], correctIndex: 1, explanation: "Target real search phrases — 'commercial property for sale Nairobi' — used naturally, never stuffed." },
    ],
    resources: [DOCS.onboardingChecklist, DOCS.listingTemplate, DOCS.propertySOP],
    completionBadge: "🏢 Property Publisher",
  },

  // ── M4 — Content publishing (repatterned, no video) ─────────────
  {
    code: "M4",
    moduleNumber: 4,
    title: "AI content publishing and multi-platform distribution",
    subtitle: "Your core mandate — publish AI-assisted articles across nine channels with your attribution",
    description:
      "This is the analyst's primary revenue-generating mandate. You will use the master AI prompt to produce institutional-grade articles, review them against the editorial standard, and publish them across nine channels. Every post carries your contact block so every enquiry is tagged to you.",
    duration: "65 min",
    mandatory: true,
    passMark: 85,
    maxAttempts: 3,
    pointsBase: 100,
    pointsFirstAttemptBonus: 50,
    pointsPerfectBonus: 25,
    learningObjectives: [
      "Produce a publishable article from an assigned topic using the master AI prompt.",
      "Apply the seven editorial standards to any draft the AI produces before it ships.",
      "Publish a single article across the Murivest website, Medium, Blogger and LinkedIn.",
      "Adapt the same article for Instagram, Google Business Posts, Quora and Reddit without violating platform rules.",
      "Attach the correct attribution block to every post across all nine channels.",
      "Explain how attribution, lead capture and commission tracing work end-to-end.",
    ],
    processFlow: [
      {
        stepNumber: 1,
        title: "Receive the assigned topic",
        description:
          "Marketing and strategy produce a weekly content calendar. Open your assigned topic in the calendar, note the angle, the audience and the deadline, and confirm the assignment before beginning.",
        imagePrompt:
          "Wide top-down photograph of an open notebook with a weekly content calendar printed on cream #F5F2ED paper, three lines highlighted in gold #8B6C2A highlighter, the dates visible, a black ink pen at the margin, deep green #1C2B1E desk mat beneath. Style: HBR workspace photography.",
        imageAltText:
          "An open notebook showing a printed weekly content calendar with three lines highlighted in gold.",
      },
      {
        stepNumber: 2,
        title: "Run the master AI prompt",
        description:
          "Open the master prompt in the document library. Replace the four bracketed variables — topic, word count, angle and audience — and paste the full prompt into Claude, ChatGPT or your approved AI tool. Copy the output into a working draft.",
        imagePrompt:
          "Square screenshot-style image of a laptop screen showing a text editor with a long prompt visible at the top and generated article text below, cream background of the app, deep green #1C2B1E cursor highlight, a gold #8B6C2A prompt template document open in the adjacent window. Style: editorial tech screenshot, no desktop clutter.",
        imageAltText:
          "A laptop screen showing a prompt at the top of a text editor with generated article text beneath it.",
      },
      {
        stepNumber: 3,
        title: "Apply the editorial review",
        description:
          "Read the AI output against the seven editorial standards. Any sentence that would not pass in front of a family office CIO is rewritten before the article leaves your desk. Remove hype, exclamation marks and any claim you cannot defend on a call.",
        imagePrompt:
          "Wide editorial photograph of a printed article draft on cream #F5F2ED paper with several paragraphs crossed out in graphite and one paragraph rewritten in the margin in black ink, a gold #8B6C2A pen resting across the page, natural window light from the left. Style: editor's desk.",
        imageAltText:
          "A printed article draft with paragraphs crossed out and one paragraph rewritten in the margin.",
      },
      {
        stepNumber: 4,
        title: "Publish to the Murivest website",
        description:
          "Open the CMS. Paste the article, set the SEO title, meta description and five keywords, select the appropriate category, set yourself as the author, upload a featured image from the media library and publish.",
        imagePrompt:
          "Square screenshot-style image of a CMS publishing form on cream background, showing SEO title field, meta description field, five keyword tags in gold #8B6C2A chips, a category dropdown set to 'Market Commentary', an author field set to the analyst's name, and a large upload area with a hero image thumbnail. Deep green #1C2B1E accent buttons. Style: institutional CMS screenshot.",
        imageAltText:
          "A CMS publishing form with SEO fields, keyword chips, category and author selection, and a hero image upload area.",
      },
      {
        stepNumber: 5,
        title: "Publish to Medium and Blogger",
        description:
          "Import the same article to Medium and Blogger. Add three to five relevant tags on each. Use Medium's canonical link setting to point to the Murivest website so the SEO credit stays with the firm.",
        imagePrompt:
          "Wide split-screen screenshot composition, left half showing a Medium editor with a serif article and tags below, right half showing a Blogger compose window with the same article and labels in a sidebar. Both on cream #F5F2ED background, gold #8B6C2A tags, deep green #1C2B1E publish buttons. Style: institutional side-by-side comparison.",
        imageAltText:
          "Two side-by-side publishing screens, Medium on the left and Blogger on the right, with the same article and tags.",
      },
      {
        stepNumber: 6,
        title: "Publish to LinkedIn as an article",
        description:
          "Publish the article as a LinkedIn article on your personal profile, not as a post. Ensure the first two lines work as a hook before the 'see more' fold. Tag the Murivest company page.",
        imagePrompt:
          "Portrait screenshot-style image of a LinkedIn article editor on cream background, the article title and first two lines visible, a 'see more' fold line indicated, the Murivest company page name in a small tag chip at the bottom, gold #8B6C2A post button. Style: professional networking screenshot.",
        imageAltText:
          "A LinkedIn article editor showing the title, two opening lines and a tag to the Murivest company page.",
      },
      {
        stepNumber: 7,
        title: "Create the Instagram caption and carousel",
        description:
          "Convert the article into an Instagram caption — the first line is the hook — plus a five to seven slide carousel summarising the key data points. Use the brand kit: cream background, deep green headings, gold accents. Link to your advisor profile in the bio.",
        imagePrompt:
          "Square composition showing a stylised Instagram carousel preview — three overlapping square slides visible, each with a cream #F5F2ED background, a deep green #1C2B1E serif headline, one gold #8B6C2A data point number, and a small attribution line at the base of each slide. Style: institutional social asset preview.",
        imageAltText:
          "Three overlapping Instagram carousel slides with cream backgrounds, green serif headlines and gold accents.",
      },
      {
        stepNumber: 8,
        title: "Publish a Google Business Post",
        description:
          "On the Murivest Google Business Profile, publish a two to three sentence summary of the article with the hero image. These posts appear in search and Maps, providing high-intent local visibility.",
        imagePrompt:
          "Wide screenshot-style image of the Google Business Profile posting interface on cream background, a two-sentence summary visible, a hero image upload area with the article image thumbnail, a 'Post' button in gold #8B6C2A. Style: Google Business Profile screenshot, no Google chrome or logos visible.",
        imageAltText:
          "A Google Business Profile posting form with a two-sentence summary and a hero image upload area.",
      },
      {
        stepNumber: 9,
        title: "Answer Quora and Reddit questions",
        description:
          "On Quora, find three questions matching the article's topic and write genuine 200–300 word answers with a single link to the full piece. On Reddit, contribute to r/Kenya or r/realestateinvesting with a disclosure of affiliation and a link only where the subreddit rules permit.",
        imagePrompt:
          "Wide split-screen screenshot composition, left half showing a Quora question page with an answer being typed, right half showing a Reddit thread with a thoughtful comment and a disclosure line. Both on cream #F5F2ED background with muted charcoal #5A5A5A body text. Style: editorial platform comparison.",
        imageAltText:
          "Two side-by-side screens, a Quora answer being typed on the left and a Reddit comment on the right.",
      },
      {
        stepNumber: 10,
        title: "Attach the attribution block",
        description:
          "Every version of the post across all nine channels must end with the analyst's full contact block: name, 'Associate Capital Analyst, Murivest Group Ltd', direct phone, WhatsApp, email and a link to the analyst's Murivest advisor page. No exceptions.",
        imagePrompt:
          "Wide editorial photograph of a printed attribution card on cream #F5F2ED stock, five lines of serif text visible but not legible, a gold #8B6C2A hairline rule separating the name line from the contact lines, deep green #1C2B1E surface beneath the card. Style: business card close-up.",
        imageAltText:
          "A printed attribution card on cream paper with a gold hairline rule separating name and contact lines.",
      },
      {
        stepNumber: 11,
        title: "Capture the leads and log the evidence",
        description:
          "Any investor who replies to any post is logged in the CRM with source platform and your advisor code. File the article title, all nine platform links and screenshots of reach and enquiries in 09_OPERATIONS for the Friday report.",
        imagePrompt:
          "Square screenshot-style image of a CRM lead entry form on cream background, showing Source field set to 'Medium', Advisor Code field set to the analyst's code in gold #8B6C2A, Lead Name and Contact fields, a Notes box, and a Save button in deep green #1C2B1E. Style: institutional CRM screenshot.",
        imageAltText:
          "A CRM lead entry form with source, advisor code, contact fields and notes.",
      },
    ],
    lessons: [
      {
        id: "M4-1",
        title: "The master AI prompt and the editorial standard",
        duration: "15 min",
        content: `The master prompt is provided in the document library. Use it exactly, replacing the bracketed variables: topic, word count, angle and audience.

**The seven editorial standards.** Context before content. Data before adjectives. One primary message per article. No attachments to the argument. Full credentials in the sign-off. No exclamation marks. No emoji.

**Prohibited words.** "Amazing" · "unbelievable" · "cheap" · "commission" · "just checking in". None of these appear in a Murivest article.

**You are the publisher, not the AI.** Anything the AI produces that you would not say to a family office CIO is rewritten before it ships. The AI is your research assistant. You are the brand.`,
        resources: [DOCS.articlePrompt],
      },
      {
        id: "M4-2",
        title: "Publishing to the website, Medium, Blogger and LinkedIn",
        duration: "20 min",
        content: `The first four channels take 45 to 60 minutes in total when you are disciplined.

**Murivest website.** CMS publish with SEO title, meta description, five keywords, category, author set to you, hero image from the media library. This is the canonical home of the article.

**Medium.** Your profile bio reads "Associate Capital Analyst at Murivest Group Ltd". Import the article or paste it. Add three to five tags. Use Medium's canonical import to point to the Murivest site — the SEO credit stays with the firm.

**Blogger.** Same article on your Murivest-branded Blogger site. Keep formatting clean, add labels, and link back to the Murivest website in the first paragraph.

**LinkedIn Articles.** Publish as an article on your personal profile, not as a post. The first two lines are the hook before the fold. Tag the Murivest company page. LinkedIn articles carry more authority than posts and rank in search.`,
        resources: [DOCS.publishingSOP],
      },
      {
        id: "M4-3",
        title: "Instagram, Google Posts, Quora and Reddit",
        duration: "20 min",
        content: `The discovery channels.

**Instagram.** Convert the article into a caption — first line is the hook — plus a carousel of five to seven slides. Use the brand kit. Contact in the caption, link in bio.

**Google Business Posts.** Two to three sentence summary on the Murivest Google Business Profile. High-intent local visibility.

**Quora.** Find three questions matching your topic. Write genuine 200–300 word answers with one insight from the article, then link to the full piece. Never paste the whole article — Quora penalises it.

**Reddit.** r/Kenya, r/realestateinvesting, r/Africa. Become a genuine contributor first. Disclose affiliation. Follow each subreddit's self-promotion rules. One thoughtful post per article, maximum.`,
        resources: [DOCS.publishingSOP],
      },
      {
        id: "M4-4",
        title: "Attribution, lead capture and commission tracing",
        duration: "10 min",
        content: `This is how content pays you.

Every post carries your contact block. When an investor reaches out, log the enquiry in the CRM with source = the platform and your advisor code. The lead is now permanently tagged to you — that is **origination**.

**The flow:** your article → investor enquiry (tagged to you) → you qualify and nurture → the deal escalates and a senior analyst takes up the conversion and close → the commission allocation record recognises your origination and their conversion → sourcing and buyer credit follow your advisor code → your share is calculated on your contribution, per your associate agreement.

**Content compounds.** An article you publish in Month 1 can generate a closing in Month 9. Track publishing credit in your weekly report: article title, platforms published, reach screenshots and enquiries generated. Top content analysts are promoted fastest because they build the firm's inbound pipeline and their own book simultaneously.`,
        resources: [DOCS.publishingSOP, DOCS.kpiScorecard],
      },
    ],
    keyTerms: [
      { term: "Master AI prompt", definition: "The standard prompt in the document library used to generate every Murivest article, with four replaceable variables." },
      { term: "Editorial standard", definition: "The seven rules every article must pass before it ships — including no exclamation marks, no emoji, no prohibited words." },
      { term: "Canonical link", definition: "A technical instruction to a search engine indicating which version of an article is the original, used to preserve SEO credit on multi-platform publishing." },
      { term: "Attribution block", definition: "The contact block at the end of every post that permanently tags resulting enquiries to the publishing analyst." },
      { term: "Nine channels", definition: "The Murivest website, Medium, Blogger, LinkedIn, Instagram, Google Business Posts, Quora and Reddit — eight publishing platforms plus the firm's website." },
    ],
    assessmentQuestions: [
      { id: "M4-Q1", question: "What are the four bracketed variables you replace in the master AI prompt?", options: ["Topic, word count, angle and audience", "Author, date, category and image", "Keywords, metadata, tags and links", "Client, price, property and yield"], correctIndex: 0, explanation: "The prompt requires the topic, the word count, the specific angle and the audience." },
      { id: "M4-Q2", question: "Which of the following is NOT one of the seven editorial standards?", options: ["Context before content", "Data before adjectives", "One primary message per article", "Maximise word count to improve SEO"], correctIndex: 3, explanation: "Article length is dictated by the topic; word count is not an editorial standard." },
      { id: "M4-Q3", question: "How many publishing channels does every article go out to?", options: ["Three", "Five", "Nine", "Twelve"], correctIndex: 2, explanation: "Every article is published across the Murivest website, Medium, Blogger, LinkedIn, Instagram, Google Business Posts, Quora and Reddit — eight platforms plus the site." },
      { id: "M4-Q4", question: "What is the correct method for publishing on Medium to preserve SEO credit?", options: ["Paste the article with no canonical link", "Use Medium's canonical import to point to the Murivest website", "Publish only the first paragraph and link to the site", "Publish as an image"], correctIndex: 1, explanation: "Medium's canonical import preserves SEO credit to the Murivest website by indicating the original source." },
      { id: "M4-Q5", question: "What must every post, on every platform, carry?", options: ["A property listing", "A client testimonial", "The analyst's full attribution block with contact details", "The firm's registration number"], correctIndex: 2, explanation: "The attribution block is mandatory on every post — it is how enquiries are tagged and commission is traced." },
      { id: "M4-Q6", question: "How many Quora answers should you write per article?", options: ["None — Quora is not a Murivest channel", "One answer only", "Two to three answers linking to the full piece", "Ten or more answers to maximise reach"], correctIndex: 2, explanation: "Two to three genuine 200–300 word answers per article, each linking to the full piece once." },
      { id: "M4-Q7", question: "What is the correct LinkedIn format for an article?", options: ["A regular post with the article text", "A LinkedIn Article on your personal profile, with a two-line hook above the fold", "A direct message to potential investors", "A comment on the Murivest company page"], correctIndex: 1, explanation: "LinkedIn Articles carry more authority than posts and rank in search — the format is an article, not a post." },
      { id: "M4-Q8", question: "What is the first line of an Instagram caption?", options: ["The analyst's name", "The hook — a data point or a question", "The Murivest slogan", "The article URL"], correctIndex: 1, explanation: "The first line of the caption is the hook — a data point, question or striking statement that stops the scroll." },
      { id: "M4-Q9", question: "You publish an article in January. A lead from that article closes in September. What happens?", options: ["The lead is credited to whoever closed it in September", "The lead is credited to the marketing team who assigned the topic", "The sourcing and buyer credit follow the publishing analyst's advisor code from January", "The commission is split evenly across the firm"], correctIndex: 2, explanation: "Attribution is permanent — the publishing analyst's advisor code carries through to the closing, even nine months later." },
      { id: "M4-Q10", question: "What is the correct action when the AI produces an article with exclamation marks and the word 'amazing'?", options: ["Publish as-is — those are stylistic choices", "Publish only on Reddit — the strictest platform is Medium", "Rewrite the offending sentences before the article ships", "Return it to the AI for a second draft with no further review"], correctIndex: 2, explanation: "You are the publisher — anything that would not pass in front of a family office CIO is rewritten before it ships." },
      { id: "M4-Q11", question: "How is an investor enquiry from a Medium article correctly logged?", options: ["In your personal spreadsheet", "In the CRM with source = Medium and your advisor code", "By emailing the Marketing team", "By adding them to a WhatsApp group"], correctIndex: 1, explanation: "Every enquiry is logged in the CRM with the source platform and the analyst's advisor code — otherwise it cannot be traced to you." },
      { id: "M4-Q12", question: "What is the correct approach to Reddit self-promotion?", options: ["Post the full article on as many relevant subreddits as possible", "Disclose affiliation, follow each subreddit's rules, and one thoughtful post per article maximum", "Never use Reddit — it is not a Murivest channel", "Post a link with no commentary — Reddit users prefer brevity"], correctIndex: 1, explanation: "Reddit rules vary — disclose affiliation, follow each subreddit's rules, and one thoughtful post per article maximum." },
    ],
    resources: [DOCS.articlePrompt, DOCS.publishingSOP],
    completionBadge: "✍️ Content Engine",
  },

  // ── M5 — Lead generation ────────────────────────────────────────
  {
    code: "M5",
    moduleNumber: 5,
    title: "Lead generation systems",
    subtitle: "Sourcing off-market properties and building the HNW and international buyer pipeline",
    description:
      "The most valuable skill in commercial real estate is finding properties before they are publicly listed. Off-market deals give the firm exclusivity, protect fees, and give investors access nobody else has. On the other side, every deal needs a buyer — ideally found before the deal.",
    duration: "60 min",
    mandatory: true,
    passMark: 80,
    maxAttempts: 3,
    pointsBase: 100,
    pointsFirstAttemptBonus: 50,
    pointsPerfectBonus: 25,
    learningObjectives: [
      "Name the three sourcing channels for off-market properties.",
      "Deliver the 'considered a sale' owner call opener from memory.",
      "Log a complete seller contact record with motivation and exclusivity.",
      "Name the investor profiles and the five qualification questions.",
      "Enter every investor contact in the CRM with a full profile and KYC status.",
      "Meet the weekly sourcing KPIs that feed the leaderboard.",
    ],
    processFlow: [
      {
        stepNumber: 1,
        title: "Identify the target building",
        description:
          "Trigger. Pick the target: a building in Upper Hill, Westlands, Gigiri or Karen identified through canvassing, portals or the broker network. Note the name, location and apparent owner or manager.",
        imagePrompt:
          "Wide editorial photograph of a Nairobi commercial street scene with modern office towers, shot from vehicle window height, muted charcoal #5A5A5A sky, one building emphasised with a thin gold #8B6C2A outline overlay, cream #F5F2ED border frame. Style: editorial reportage, no people close to camera.",
        imageAltText: "A Nairobi commercial street with one office tower outlined in gold.",
      },
      {
        stepNumber: 2,
        title: "Call the owner with the opener",
        description:
          "You are not asking if it is for sale — you are asking whether they have considered it. Use the script card: introduce Murivest, name the building, then ask whether a sale has been considered in the near to medium term.",
        imagePrompt:
          "Square editorial photograph of a person's hands holding a phone at a cream #F5F2ED desk, a printed call script card in deep green #1C2B1E sleeve lying beside the phone, a gold #8B6C2A pen across the notes. Style: over-the-shoulder workspace, no faces.",
        imageAltText: "Hands holding a phone at a desk beside a printed call script card.",
      },
      {
        stepNumber: 3,
        title: "Log the seller contact",
        description:
          "Every seller contact is logged the same day: name, phone and email, property name, address and asset type, motivation, asking price or POA, exclusivity status and the next follow-up date.",
        imagePrompt:
          "Square screenshot-style image of a seller record form on cream background: fields for name, contact, property, motivation dropdown, exclusivity dropdown and next follow-up date, the advisor code field filled in gold #8B6C2A, deep green #1C2B1E save button. Style: institutional CRM screenshot.",
        imageAltText: "A seller record form with contact, property, motivation, exclusivity and follow-up fields.",
      },
      {
        stepNumber: 4,
        title: "Scan the market channels",
        description:
          "Daily discipline: Jiji and BuyRentKenya for new commercial listings, Knight Frank and Pam Golding portals, LinkedIn for developers and fund managers, and physical canvassing of target suburbs noting For Sale and To Let boards.",
        imagePrompt:
          "Wide flat infographic on cream #F5F2ED, four columns separated by sand #C4B49A hairlines headed in deep green #1C2B1E serif with gold #8B6C2A numerals: Portals, Listings, LinkedIn, Canvassing — each with two lines of charcoal #5A5A5A text. Style: institutional annual report.",
        imageAltText: "Four columns naming the daily market scanning channels.",
      },
      {
        stepNumber: 5,
        title: "Qualify the investor",
        description:
          "Five questions in every first conversation: target investment size; income now or capital growth; capital available or debt financing; prior Kenyan commercial property experience; and whether they are the final decision-maker.",
        imagePrompt:
          "Square flat infographic on cream #F5F2ED, five numbered rows with gold #8B6C2A numerals and deep green #1C2B1E serif questions, a thin sand #C4B49A hairline between rows. Style: qualification framework card.",
        imageAltText: "A card listing the five investor qualification questions.",
      },
      {
        stepNumber: 6,
        title: "Enter every contact in the CRM",
        description:
          "Verifiable output. Every investor — buyer or not — gets a full entry: profile, budget, asset preference, financing status, KYC status and relationship strength. The database is a firm asset, and every name you add compounds your own book.",
        imagePrompt:
          "Square screenshot-style image of an investor profile form on cream background: budget, asset preference, financing, KYC status and relationship strength fields visible, a gold #8B6C2A advisor code chip, deep green #1C2B1E header. Style: institutional CRM screenshot.",
        imageAltText: "An investor profile form with budget, preference, financing, KYC and relationship fields.",
      },
    ],
    lessons: [
      {
        id: "M5-1",
        title: "Property sourcing: finding off-market sellers",
        duration: "25 min",
        content: `**Cold owner call.** "Good morning, my name is [Name] from Murivest Group Ltd. We are a commercial real estate services and investment firm working with high-net-worth buyers and family offices seeking commercial assets in Nairobi. I am reaching out because [Building Name] in [Location] matches the profile of what our clients are currently seeking. Has there been any consideration of a sale in the near to medium term?"

You are not asking if it is for sale. You are asking if they have considered it. A softer opener that produces honest answers — and one you can deliver without reading.

**Broker network.** Every EARB-registered agent in Nairobi is a potential source. Assess broker deals against the Onboarding Checklist; if the deal qualifies, initiate the co-brokerage conversation immediately and log it in the sellers tracker.

**Market scanning.** Jiji ("commercial property for sale Nairobi") daily · BuyRentKenya new listings · Knight Frank and Pam Golding portals · LinkedIn ("commercial real estate Kenya") · physical canvassing of Upper Hill, Westlands, Gigiri and Karen noting For Sale and To Let boards.

Every seller contact is logged: name, phone and email, property name, address and asset type, motivation (liquidity, divestment, loan due, relocation), asking price or POA, exclusivity status, next follow-up date. When a sourced lead is verified, it earns **origination** credit to you — the first contribution in the commission allocation record.`,
        resources: [DOCS.sellerCallScript, DOCS.onboardingChecklist],
      },
      {
        id: "M5-2",
        title: "Investor sourcing: the HNW and international buyer pipeline",
        duration: "25 min",
        content: `**The investor profiles.** Local HNWI — KES 100M+, found through referrals, WhatsApp and events; they want yield and preservation. Kenyan family office — reached through direct introductions and LinkedIn; income and diversification. Diaspora — Kenyans in the UK, UAE and US, reached through LinkedIn and community groups; home-country exposure and passive income. International — UK, UAE and Singapore family offices and private equity; emerging-market yield. Developer — reached through the broker network; margin and land. REITs and funds — direct outreach; portfolio-grade assets.

**The five qualification questions.** What is your target investment size? Income now or medium-term capital growth? Capital available or debt financing? Prior Kenyan commercial property experience? Are you the final decision-maker?

Every investor — buyer or not — gets a full entry in the system: profile, budget, asset preference, financing status, KYC status, relationship strength (Hot, Warm, Cold). This database becomes one of Murivest's most valuable assets, and every name you add compounds your own book.`,
        resources: [DOCS.investorQualification, DOCS.outreachTemplates],
      },
    ],
    keyTerms: [
      { term: "Off-market", definition: "A property for sale without public advertising — sourced through direct owner outreach, brokers or scanning." },
      { term: "Exclusivity", definition: "Whether the firm holds an exclusive, co-exclusive or open mandate; exclusivity protects the firm's fee." },
      { term: "Co-brokerage", definition: "A transaction shared with another registered agent under an agreed split, initiated when a broker brings a qualified deal." },
      { term: "EARB", definition: "The Estate Agents Registration Board — the regulator of licensed agents in Kenya; agent registration numbers are recorded on shared deals." },
      { term: "Seller motivation", definition: "The recorded reason for sale — liquidity, divestment, loan due or relocation — logged with every seller contact." },
      { term: "Relationship strength", definition: "The Hot, Warm or Cold rating assigned to every investor record after qualification." },
      { term: "Origination", definition: "Credit for logging a lead or introducing an opportunity; the first contribution recognised in the commission allocation record." },
    ],
    assessmentQuestions: [
      { id: "M5-Q1", question: "What are the three property sourcing channels?", options: ["Direct owner outreach, broker network, market scanning", "Radio adverts, billboards, referrals", "Auctions, banks, county offices", "WhatsApp groups only"], correctIndex: 0, explanation: "The three channels are direct landowner outreach, the broker network and daily market scanning." },
      { id: "M5-Q2", question: "Why does the opener ask 'has there been any consideration of a sale?' rather than 'is it for sale?'", options: ["It is a legal requirement", "It is a softer opener that produces honest answers from owners not yet ready to sell", "It avoids mentioning Murivest", "It shortens the call"], correctIndex: 1, explanation: "Asking about consideration opens a conversation with owners who have not listed — the heart of off-market sourcing." },
      { id: "M5-Q3", question: "Which is NOT one of the five investor qualification questions?", options: ["Target investment size", "Income now or capital growth", "Are you the final decision-maker?", "What is your favourite asset class?"], correctIndex: 3, explanation: "The five questions cover size, income versus growth, capital versus debt, prior experience and decision authority." },
      { id: "M5-Q4", question: "What relationship strengths are assigned to investor records?", options: ["A, B, C", "Hot, Warm, Cold", "Gold, Silver, Bronze", "Active, Passive, Dormant"], correctIndex: 1, explanation: "Every investor is rated Hot, Warm or Cold after qualification." },
      { id: "M5-Q5", question: "Which suburbs are canvassed physically for commercial stock?", options: ["Kilimani, Kileleshwa, Lavington only", "Upper Hill, Westlands, Gigiri, Karen", "Thika, Nakuru, Mombasa", "Industrial Area only"], correctIndex: 1, explanation: "Physical canvassing targets Upper Hill, Westlands, Gigiri and Karen, noting For Sale and To Let boards." },
      { id: "M5-Q6", question: "When a broker brings a deal that passes the Onboarding Checklist, what happens next?", options: ["Ignore it — brokers are competitors", "Initiate the co-brokerage conversation immediately and log it", "Wait for the seller to call", "Publish it directly to the website"], correctIndex: 1, explanation: "Qualified broker deals move straight into a co-brokerage conversation and the sellers tracker." },
      { id: "M5-Q7", question: "What must every seller contact record contain?", options: ["Name, contact, property details, motivation, price, exclusivity, next follow-up", "Only the phone number", "Only the property address", "A signed mandate"], correctIndex: 0, explanation: "A complete seller record carries contact, property, motivation, price or POA, exclusivity and the next follow-up date." },
      { id: "M5-Q8", question: "What KYC status field exists on every investor record?", options: ["None — KYC is only for closings", "KYC status is recorded on every investor entry, buyer or not", "KYC is recorded only for diaspora investors", "KYC is recorded by the bank"], correctIndex: 1, explanation: "Every investor entry carries KYC status alongside profile, budget, preference and financing." },
      { id: "M5-Q9", question: "An analyst logs a sourced property lead that the firm later verifies. What credit does the analyst earn?", options: ["None — credit belongs to the closer", "Origination credit in the commission allocation record", "A bonus only if they also close it", "Half the commission automatically"], correctIndex: 1, explanation: "Logging the lead is origination — recognised separately from conversion and closing in the allocation record." },
      { id: "M5-Q10", question: "Why is the investor database described as a firm asset?", options: ["It can be sold to competitors", "Every verified contact compounds the firm's pipeline and the analyst's own book", "It replaces the website", "It stores property photos"], correctIndex: 1, explanation: "Qualified investor records feed every future deal — and every name an analyst adds carries their credit." },
    ],
    resources: [DOCS.sellerCallScript, DOCS.investorQualification],
    completionBadge: "🔍 Sourcing Specialist",
  },

  // ── M6 — Outreach ───────────────────────────────────────────────
  {
    code: "M6",
    moduleNumber: 6,
    title: "Cold email and investor outreach",
    subtitle: "Email fundamentals, investor psychology and the four-touch cadence",
    description:
      "Cold email is the highest-leverage outreach tool for international investors. A well-written email reaches a London family office principal at 9 AM their time and generates a response within hours. A poorly written one gets deleted in three seconds.",
    duration: "25 min",
    mandatory: true,
    passMark: 80,
    maxAttempts: 3,
    pointsBase: 100,
    pointsFirstAttemptBonus: 50,
    pointsPerfectBonus: 25,
    learningObjectives: [
      "Apply the four elements of a cold email that gets answered.",
      "Write subject lines that are specific and data-driven.",
      "State the offer in two to three sentences with key financials.",
      "Make one clear, low-commitment ask per email.",
      "Run the four-touch cadence across email and LinkedIn.",
      "Log every touch and mark No Response correctly.",
    ],
    processFlow: [
      {
        stepNumber: 1,
        title: "Select the investor and the asset",
        description:
          "Trigger. Pull a qualified investor from the CRM whose profile matches the asset — region, ticket size, yield preference. Never send a generic email to an unqualified list.",
        imagePrompt:
          "Square screenshot-style image of a CRM investor list on cream background, three rows visible with relationship strength chips, one row highlighted in gold #8B6C2A, deep green #1C2B1E header bar. Style: institutional CRM screenshot.",
        imageAltText: "A CRM investor list with one highlighted row.",
      },
      {
        stepNumber: 2,
        title: "Draft the four-element email",
        description:
          "Subject line: specific and data-driven. Opening line: a real hook, never 'I hope this email finds you well'. The offer: two to three sentences with the key financials and why it fits them. The ask: one low-commitment step.",
        imagePrompt:
          "Wide flat infographic on cream #F5F2ED, four stacked rows separated by sand #C4B49A hairlines, each with a gold #8B6C2A numeral and deep green #1C2B1E serif heading — Subject, Hook, Offer, Ask. Style: framework card.",
        imageAltText: "A four-row card naming the elements of a cold email.",
      },
      {
        stepNumber: 3,
        title: "Send on Day 1",
        description:
          "Send in the investor's morning, not yours. A London principal reads at 9 AM London time. The email reaches their inbox with the asset's yield and price in the subject line.",
        imagePrompt:
          "Square editorial photograph of a laptop with an email compose window on cream background, a world clock widget showing London time, deep green #1C2B1E desk mat, gold #8B6C2A send button. Style: workspace detail.",
        imageAltText: "A laptop compose window beside a world clock showing London time.",
      },
      {
        stepNumber: 4,
        title: "Run the four-touch cadence",
        description:
          "Day 1 cold email · Day 4 follow-up email · Day 9 LinkedIn message on a different channel · Day 14 final email closing the file. Four touches, then the record is marked and kept for future briefs.",
        imagePrompt:
          "Wide flat timeline infographic on cream #F5F2ED, four markers on a horizontal sand #C4B49A line labelled Day 1, Day 4, Day 9, Day 14 in deep green #1C2B1E serif with gold #8B6C2A day numerals, two lines of charcoal #5A5A5A text under each. Style: institutional timeline.",
        imageAltText: "A timeline showing the four touches at days one, four, nine and fourteen.",
      },
      {
        stepNumber: 5,
        title: "Log every touch",
        description:
          "Verifiable output. Every touch is logged with the follow-up count. After four touches without a reply, mark No Response and keep the investor in the system for future briefs — the file is closed, not the relationship.",
        imagePrompt:
          "Square screenshot-style image of a contact timeline panel on cream background showing four logged touches with dates and channels, a 'No Response' status chip in charcoal #5A5A5A, gold #8B6C2A follow-up counter. Style: institutional CRM screenshot.",
        imageAltText: "A contact timeline showing four logged touches and a No Response status.",
      },
    ],
    lessons: [
      {
        id: "M6-1",
        title: "Email fundamentals and investor psychology",
        duration: "15 min",
        content: `**Element one — the subject line.** Specific and data-driven: "Grade A Office Building — Nairobi CBD — 10% Yield — KES 450M" beats "Investment Opportunity in Kenya" every time.

**Element two — the opening line.** Reference a specific, relevant hook: their industry, a recent event, a mutual connection. Never "I hope this email finds you well".

**Element three — the offer.** Two to three sentences: what you have, the key financials, and why it is relevant to them specifically.

**Element four — the ask.** One clear, low-commitment step: "Would you like me to send the executive summary?" — never "would you like to buy this?"

**Full sample.** "Dear [Name], I am reaching out from Murivest Group Ltd, a commercial real estate services and investment firm in Nairobi. I am advising on the off-market sale of a Grade A mixed-use building in Nairobi's CBD, offered at KES 450 million (approximately USD 3.5M) with a current gross yield of 10% against a blue-chip tenancy profile. Given your focus on sub-Saharan Africa, I thought this might be of interest. I can send an executive summary and underwriting memo for your initial review — no commitment required. Would that be useful? Best regards, [Name], Associate Capital Analyst, Murivest Group Ltd."`,
        resources: [DOCS.emailPack],
      },
      {
        id: "M6-2",
        title: "The four-touch cadence",
        duration: "10 min",
        content: `**Day 1** — cold email. **Day 4** — follow-up email. **Day 9** — LinkedIn message on a different channel. **Day 14** — final email: "I am closing my file on this; happy to keep you posted on future deals."

After four touches without a response, mark the record **No Response** and keep the investor in the system for future briefs. Every touch is logged with its follow-up count — untracked outreach does not exist.

Escalation matters here too: when an outreach-generated investor engages seriously, the conversion and closing work moves to the senior rank leading the deal, and your origination is protected in the allocation record.`,
        resources: [DOCS.outreachTemplates],
      },
    ],
    keyTerms: [
      { term: "Subject line", definition: "The first filter — specific, data-driven, carrying asset grade, location, yield and price." },
      { term: "Hook", definition: "The specific, relevant opening reference that proves the email is not a mass blast." },
      { term: "Low-commitment ask", definition: "A single, easy next step such as receiving an executive summary — never a request to buy." },
      { term: "Four-touch cadence", definition: "Day 1 email, Day 4 follow-up, Day 9 LinkedIn, Day 14 file-closing email." },
      { term: "No Response", definition: "The status applied after four unanswered touches; the record is kept for future briefs." },
    ],
    assessmentQuestions: [
      { id: "M6-Q1", question: "Which subject line follows the Murivest standard?", options: ["'Investment Opportunity in Kenya'", "'Grade A Office Building — Nairobi CBD — 10% Yield — KES 450M'", "'Quick question'", "'Partnership proposal'"], correctIndex: 1, explanation: "Subject lines are specific and data-driven: grade, location, yield and price." },
      { id: "M6-Q2", question: "Which opening line is banned?", options: ["A reference to the investor's recent event", "'I hope this email finds you well'", "A mutual connection mention", "A data point about the asset"], correctIndex: 1, explanation: "'I hope this email finds you well' is the hallmark of a mass blast — it is banned." },
      { id: "M6-Q3", question: "How long should the offer section be?", options: ["One paragraph of background on Murivest", "Two to three sentences with key financials and relevance", "A full property description", "Bullet points of every listing"], correctIndex: 1, explanation: "The offer is two to three sentences: what you have, the key financials, why it fits them." },
      { id: "M6-Q4", question: "What is the correct ask?", options: ["'Would you like to buy this building?'", "'Would you like me to send you the executive summary?'", "'Can we meet tomorrow at 8 AM?'", "'What is your budget?'"], correctIndex: 1, explanation: "The ask is one clear, low-commitment step — the executive summary, not a purchase decision." },
      { id: "M6-Q5", question: "What are the four touches of the cadence?", options: ["Day 1 email, Day 4 email, Day 9 LinkedIn, Day 14 closing email", "Weekly emails for a month", "Day 1 call, Day 2 call, Day 3 call, Day 4 call", "Monthly newsletters indefinitely"], correctIndex: 0, explanation: "Day 1 email, Day 4 follow-up, Day 9 LinkedIn, Day 14 file-closing email." },
      { id: "M6-Q6", question: "What happens after four unanswered touches?", options: ["Delete the record", "Mark No Response and keep the investor in the system for future briefs", "Escalate to the Principal immediately", "Reduce the price"], correctIndex: 1, explanation: "The file is closed, not the relationship — the record is marked No Response and retained." },
      { id: "M6-Q7", question: "When should the email land in the investor's inbox?", options: ["Any time — timing does not matter", "Their morning — a London principal reads at 9 AM London time", "Friday evening", "At midnight Nairobi time"], correctIndex: 1, explanation: "Send in the investor's morning, not yours." },
      { id: "M6-Q8", question: "An investor from your outreach engages seriously. Who takes up the conversion and close?", options: ["You always close your own leads regardless of rank", "The senior rank leading the deal takes up conversion and close; your origination is protected", "The marketing team", "Nobody — the lead is dropped"], correctIndex: 1, explanation: "On escalation, a junior or senior analyst takes up conversion and closing; origination credit stays with the analyst who generated the lead." },
    ],
    resources: [DOCS.emailPack, DOCS.outreachTemplates],
    completionBadge: "✉️ Outreach Certified",
  },

  // ── M7 — Systems ────────────────────────────────────────────────
  {
    code: "M7",
    moduleNumber: 7,
    title: "The Murivest Master Folder and deal file system",
    subtitle: "Your operating system — the full company file architecture",
    description:
      "The Murivest Master Folder is the central nervous system of the operation — every deal, mandate, property file, client record and report lives here. Analysts navigate it daily, file evidence the same day, and source article data from the research zones.",
    duration: "65 min",
    mandatory: true,
    passMark: 80,
    maxAttempts: 3,
    pointsBase: 100,
    pointsFirstAttemptBonus: 50,
    pointsPerfectBonus: 25,
    learningObjectives: [
      "Describe the seventeen-zone Master Folder architecture.",
      "Navigate 03_DEALS_AND_TRANSACTIONS and the mandate folder skeleton.",
      "Name the eleven sections of every mandate folder.",
      "File task evidence in the correct section on the same day.",
      "Source article data points from the research zone.",
      "Submit the structured weekly report into the operations zone.",
    ],
    processFlow: [
      {
        stepNumber: 1,
        title: "Open the Master Folder root",
        description:
          "Trigger. Open the root and read it like a map: 00 group structure through 16 templates, plus 99 archive. The numbering is the filing system — learn it once, navigate it forever.",
        imagePrompt:
          "Wide flat infographic of a folder tree on cream #F5F2ED, seventeen numbered rows with sand #C4B49A hairlines, deep green #1C2B1E serif folder names with gold #8B6C2A numerals. Style: institutional systems map.",
        imageAltText: "A folder tree diagram listing seventeen numbered zones.",
      },
      {
        stepNumber: 2,
        title: "Navigate to the deals zone",
        description:
          "03_DEALS_AND_TRANSACTIONS is your home territory: the pipeline register, the master mandates index, active negotiations with one folder per deal, closed and lost deals, business cases and the LOI master register.",
        imagePrompt:
          "Square screenshot-style image of a file explorer window showing the 03_DEALS_AND_TRANSACTIONS folder expanded, subfolders visible, one mandate folder highlighted in gold #8B6C2A, cream background, deep green #1C2B1E sidebar. Style: annotated systems screenshot.",
        imageAltText: "A file explorer view of the deals zone with one mandate folder highlighted.",
      },
      {
        stepNumber: 3,
        title: "Open the mandate folder skeleton",
        description:
          "Every mandate folder follows the same eleven sections: Executive Summary, Mandate and Authority, Property Information, Financials, Marketing and Materials, Photos and Media, Due Diligence, Buyer Engagement, Offers and Negotiation, Transaction Execution, Post-Closing.",
        imagePrompt:
          "Wide flat infographic on cream #F5F2ED, eleven numbered rows separated by sand #C4B49A hairlines with gold #8B6C2A numerals and deep green #1C2B1E serif headings. Style: document architecture card.",
        imageAltText: "A card listing the eleven sections of a mandate folder.",
      },
      {
        stepNumber: 4,
        title: "File the task evidence",
        description:
          "When you complete a task — publish an article, publish a property — the evidence goes into the correct section of the correct folder the same day. Discipline in filing is discipline in dealmaking.",
        imagePrompt:
          "Square photograph of a document being dropped into a deep green #1C2B1E lever-arch file labelled in gold #8B6C2A serif, cream #F5F2ED desk beneath, morning light. Style: operations still life.",
        imageAltText: "A document being filed into a green lever-arch file with a gold label.",
      },
      {
        stepNumber: 5,
        title: "Pull article data from research",
        description:
          "10_RESEARCH_AND_INTELLIGENCE holds the Nairobi Yield Report, market research and competitor intelligence. This is where the data points in your articles come from — never invent a number.",
        imagePrompt:
          "Wide photograph of a printed market research report open to a data table on cream #F5F2ED paper, three figures circled in gold #8B6C2A ink, deep green #1C2B1E folder beneath. Style: research desk detail.",
        imageAltText: "A research report open to a table with three figures circled in gold ink.",
      },
      {
        stepNumber: 6,
        title: "Submit the weekly report",
        description:
          "Verifiable output. File the structured weekly report in 09_OPERATIONS every Friday by 17:00 — pipeline summary, buyer and seller activity, outreach numbers, KPI status, blockers, next week's priorities, plus the publishing annex.",
        imagePrompt:
          "Square screenshot-style image of a document named 'Weekly Report' saved inside a 09_OPERATIONS folder view, timestamp visible, deep green #1C2B1E toolbar, gold #8B6C2A highlight on the file row. Style: systems screenshot.",
        imageAltText: "A weekly report file saved inside the operations folder.",
      },
    ],
    lessons: [
      {
        id: "M7-1",
        title: "Master Folder architecture: the full walkthrough",
        duration: "30 min",
        content: `**The seventeen zones.**

**00_GROUP_STRUCTURE** — corporate entities, registrations, board resolutions. **01_EXECUTIVE_COMMAND** — vision, board materials, strategic decisions, investor relations, the KPI dashboard. **02_STRATEGY_AND_GROWTH** — business strategy, market expansion, partnerships, revenue and capital-raising plans.

**03_DEALS_AND_TRANSACTIONS** — pipeline register, master mandates index, active negotiations (each deal its own folder), closed and lost deals, business cases, LOI master register. **04_CLIENTS_AND_CRM** — buyers, sellers and vendors, investors, tenants, leads database. **05_PARTNERS_AND_INTERMEDIARIES** — partners, brokers, lawyers, valuers, banks.

**06_PROPERTY_MANAGEMENT_AND_AUM** — managed properties, leases, rent collections, maintenance, inspections, reporting. **07_LEGAL_AND_COMPLIANCE** — contracts, NDAs, the Authority to Sell master index, commission agreements, compliance filings. **08_FINANCE_AND_ACCOUNTING** — financials, P&L, cashflow, budgets, commissions, invoices, tax.

**09_OPERATIONS** — daily execution, SOPs, lead management, and your weekly and monthly reports. **10_RESEARCH_AND_INTELLIGENCE** — the Nairobi Yield Report and market research; your article data points come from here. **11_BRAND_AND_MARKETING** — brand assets, property marketing, the content library. **12_SERVICES_AND_PRODUCTS**, **13_TALENT_AND_LEADERSHIP**, **14_SYSTEMS_AND_TECHNOLOGY**, **15_MURIVEST_ELEARNING**, **16_KEY_DOCUMENTS_AND_TEMPLATES**, and **99_ARCHIVE** — superseded files, never deleted.

**The golden rule:** if a file exists, it exists in the right section of the right folder.`,
        resources: [DOCS.masterFolderMap],
      },
      {
        id: "M7-2",
        title: "The mandate folder skeleton",
        duration: "20 min",
        content: `Every mandate folder follows the same eleven-section skeleton, in order:

01 Executive Summary · 02 Mandate and Authority · 03 Property Information · 04 Financials · 05 Marketing and Materials · 06 Photos and Media · 07 Due Diligence · 08 Buyer Engagement · 09 Offers and Negotiation · 10 Transaction Execution · 11 Post-Closing.

When you publish a property or an article, the supporting files belong in these sections — marketing assets in section 05, photos in section 06, enquiry logs in section 08. A deal team member opening any mandate folder should find the same structure every time, on every deal, without asking.`,
        resources: [DOCS.masterFolderMap],
      },
      {
        id: "M7-3",
        title: "Daily log and weekly reporting",
        duration: "15 min",
        content: `Accountability lives in 09_OPERATIONS. Every working day you file your activity evidence; every Friday by 17:00 you submit the structured weekly report.

**Weekly report format.** 1. Pipeline summary (deals advanced, sourced, lost) · 2. Buyer activity · 3. Seller activity · 4. Outreach numbers (calls, emails, LinkedIn, WhatsApp) · 5. KPI status (Green, Amber or Red for each) · 6. Blockers · 7. Next week's top three priorities. Plus the publishing annex: articles published with all nine platform links, properties published and edited with PRT references, and screenshots of reach and enquiries.

File evidence the same day: article links to the 11 brand and content library, property files to the correct mandate sections, enquiry logs to the leads database. If it is not filed, it did not happen — and if it did not happen, it does not earn.`,
        resources: [DOCS.weeklyReport, DOCS.kpiScorecard],
      },
    ],
    keyTerms: [
      { term: "Master Folder", definition: "The firm's seventeen-zone file architecture holding every deal, mandate, client record and report." },
      { term: "Mandate skeleton", definition: "The eleven fixed sections of every mandate folder, from Executive Summary to Post-Closing." },
      { term: "Authority to Sell index", definition: "The master register of signed selling authorities held in the legal and compliance zone." },
      { term: "Evidence filing", definition: "Filing the proof of a completed task in the correct folder section on the same day." },
      { term: "10_RESEARCH_AND_INTELLIGENCE", definition: "The zone holding the Nairobi Yield Report and market research — the source of every data point used in articles." },
      { term: "09_OPERATIONS", definition: "The zone holding SOPs, lead management and the weekly and monthly reports." },
    ],
    assessmentQuestions: [
      { id: "M7-Q1", question: "Which zone is the analyst's home territory?", options: ["01_EXECUTIVE_COMMAND", "03_DEALS_AND_TRANSACTIONS", "08_FINANCE_AND_ACCOUNTING", "99_ARCHIVE"], correctIndex: 1, explanation: "03_DEALS_AND_TRANSACTIONS holds the pipeline register, mandates index and negotiation folders." },
      { id: "M7-Q2", question: "How many sections does the mandate folder skeleton have?", options: ["Seven", "Nine", "Eleven", "Fourteen"], correctIndex: 2, explanation: "Eleven, from Executive Summary through Post-Closing." },
      { id: "M7-Q3", question: "Where do your weekly reports live?", options: ["01_EXECUTIVE_COMMAND", "09_OPERATIONS", "11_BRAND_AND_MARKETING", "00_GROUP_STRUCTURE"], correctIndex: 1, explanation: "Weekly, monthly and quarterly reports are filed in 09_OPERATIONS." },
      { id: "M7-Q4", question: "Where do article data points come from?", options: ["Whatever you remember", "10_RESEARCH_AND_INTELLIGENCE", "The CRM", "Competitor websites only"], correctIndex: 1, explanation: "The research zone holds the Nairobi Yield Report and market research — never invent a number." },
      { id: "M7-Q5", question: "When must task evidence be filed?", options: ["At the end of the month", "The same day the task is completed", "Whenever convenient", "Only for closed deals"], correctIndex: 1, explanation: "Evidence is filed the same day — discipline in filing is discipline in dealmaking." },
      { id: "M7-Q6", question: "What happens to files in 99_ARCHIVE?", options: ["They are deleted monthly", "They are superseded files, never deleted", "They are emailed to clients", "They hold templates"], correctIndex: 1, explanation: "The archive holds superseded and deprecated files — nothing is deleted." },
      { id: "M7-Q7", question: "Which zone holds the Authority to Sell master index?", options: ["07_LEGAL_AND_COMPLIANCE", "03_DEALS_AND_TRANSACTIONS", "05_PARTNERS_AND_INTERMEDIARIES", "12_SERVICES_AND_PRODUCTS"], correctIndex: 0, explanation: "The ATS index lives in the legal and compliance zone." },
      { id: "M7-Q8", question: "What must the weekly report include beyond the seven sections?", options: ["The publishing annex with links and screenshots", "A personal diary", "The firm's P&L", "Photos of every property"], correctIndex: 0, explanation: "The publishing annex lists articles with platform links, properties with PRT references, and reach screenshots." },
      { id: "M7-Q9", question: "By what time is the weekly report submitted?", options: ["Thursday 17:00", "Friday 17:00", "Monday 09:00", "End of month"], correctIndex: 1, explanation: "Every Friday by 17:00." },
      { id: "M7-Q10", question: "What is the golden rule of filing?", options: ["Keep everything on the desktop", "If a file exists it exists in the right section of the right folder", "Email everything to the Principal", "Store files locally for speed"], correctIndex: 1, explanation: "The right file, in the right section, in the right folder — every time." },
    ],
    resources: [DOCS.masterFolderMap, DOCS.weeklyReport],
    completionBadge: "🗂️ Systems Navigator",
  },

  // ── M8 — Sales ──────────────────────────────────────────────────
  {
    code: "M8",
    moduleNumber: 8,
    title: "Commercial real estate sales",
    subtitle: "Buyer qualification, deal structuring, negotiation, objections and closing",
    description:
      "The fastest way to waste time in commercial real estate is spending it on unqualified buyers. Before an underwriting memo, a site visit or an LOI, you must know the buyer is serious, has capacity and is genuinely interested. Associates qualify and originate; conversion and closing escalate to the senior rank leading the deal.",
    duration: "60 min",
    mandatory: true,
    passMark: 80,
    maxAttempts: 3,
    pointsBase: 100,
    pointsFirstAttemptBonus: 50,
    pointsPerfectBonus: 25,
    learningObjectives: [
      "Apply the six buyer qualification areas and spot the red flags.",
      "Score buyers Hot, Warm or Cold and prioritise accordingly.",
      "Explain the purpose, terms and expiry of a letter of intent.",
      "Answer the three standard objections with comparables and structures.",
      "Run the three-step close.",
      "Escalate conversion and closing to the senior rank leading the deal.",
    ],
    processFlow: [
      {
        stepNumber: 1,
        title: "Receive the enquiry",
        description:
          "Trigger. An enquiry arrives from your publishing, outreach or a referral. Log it in the CRM with source and advisor code — this is origination, and it is tagged to you permanently.",
        imagePrompt:
          "Square screenshot-style image of a CRM lead entry on cream background with source dropdown set to 'Website', advisor code in gold #8B6C2A, lead name and enquiry notes visible, deep green #1C2B1E header. Style: institutional CRM screenshot.",
        imageAltText: "A CRM lead entry showing source, advisor code and enquiry notes.",
      },
      {
        stepNumber: 2,
        title: "Qualify against the six areas",
        description:
          "Financial capacity, decision authority, asset preference, timeline, KYC readiness, previous experience. Note the red flag for each — vague budgets, unnamed decision-makers, 'anything' preferences, no urgency, resistance to verification, unrealistic expectations.",
        imagePrompt:
          "Wide flat infographic on cream #F5F2ED, six rows with gold #8B6C2A numerals and deep green #1C2B1E serif area names, a charcoal #5A5A5A red-flag note under each, sand #C4B49A hairlines between rows. Style: scorecard spread.",
        imageAltText: "A scorecard listing six qualification areas with red flags.",
      },
      {
        stepNumber: 3,
        title: "Score and prioritise",
        description:
          "Six of six areas passed is Priority 1 — Hot. Three or four is Warm. Under three is Cold: keep the record, do not prioritise. Work the Hot file first.",
        imagePrompt:
          "Square flat infographic on cream #F5F2ED, three horizontal bands labelled Hot, Warm, Cold in deep green #1C2B1E serif with gold #8B6C2A score ranges, one band highlighted. Style: prioritisation card.",
        imageAltText: "A three-band card scoring buyers Hot, Warm and Cold.",
      },
      {
        stepNumber: 4,
        title: "Confirm interest and issue the LOI",
        description:
          "When a qualified buyer confirms interest, the next step is a letter of intent: a non-binding document stating proposed price, key conditions and an exclusivity period for due diligence. LOIs run 14 to 21 days; expired ones are marked and the pipeline moves on.",
        imagePrompt:
          "Square editorial photograph of a letter of intent document on cream #F5F2ED paper, header legible, a calendar page showing a two-week window beside it, gold #8B6C2A pen at the signature block. Style: transaction document photography.",
        imageAltText: "A letter of intent beside a calendar showing a two-week exclusivity window.",
      },
      {
        stepNumber: 5,
        title: "Handle the objections",
        description:
          "'The price is too high' means they want justification — answer with comparable transactions and alternative structures. 'We need more time for due diligence' — facilitate access to the specific documentation. 'We are looking at another property' — note competing interest truthfully and request a meeting.",
        imagePrompt:
          "Wide flat infographic on cream #F5F2ED, three speech bubbles in sand #C4B49A with charcoal #5A5A5A objections, each answered beneath in deep green #1C2B1E serif, gold #8B6C2A key phrases. Style: negotiation reference card.",
        imageAltText: "Three objections each paired with the institutional response.",
      },
      {
        stepNumber: 6,
        title: "Escalate the conversion and close",
        description:
          "Verifiable output. When the deal escalates, the junior or senior analyst leading the deal takes up the conversion, negotiation and close. Your origination stays protected in the allocation record; the close itself is verified and attributed by management.",
        imagePrompt:
          "Square flat infographic on cream #F5F2ED, a three-stage arrow — Origination to Conversion to Closing — with a gold #8B6C2A origination chip at the first stage and a deep green #1C2B1E note that credit follows the allocation record. Style: process handoff card.",
        imageAltText: "A handoff diagram from origination through conversion to closing.",
      },
    ],
    lessons: [
      {
        id: "M8-1",
        title: "Buyer qualification and deal structuring",
        duration: "25 min",
        content: `**The six qualification areas.** Financial capacity — what is the budget, capital or financing; the red flag is vague answers. Decision authority — are they the decision-maker; the red flag is multiple unnamed decision-makers. Asset preference — class, location, grade, income or growth; the red flag is wanting "anything". Timeline — target completion date; the red flag is no urgency. KYC readiness — resistance to identity verification is itself a red flag. Previous experience — first-time buyers with unrealistic expectations need managing.

**Scoring.** Six of six passed: Priority 1, relationship strength Hot. Three to four: Warm. Under three: Cold — keep in the system, do not prioritise.

**The LOI.** A non-binding statement of intent: proposed price, key conditions, exclusivity period for due diligence. Fourteen to twenty-one day expiry, tracked in the LOI register within the deal folder; expired LOIs are marked and the pipeline moves on.`,
        resources: [DOCS.buyerScorecard],
      },
      {
        id: "M8-2",
        title: "Negotiation, objections and closing",
        duration: "25 min",
        content: `"**The price is too high**" → they want to buy but need internal justification: "Understood. Let me share the comparable transactions in this submarket that support the pricing — and if there is a structure that works better, I am happy to present it to the seller."

"**We need more time for due diligence**" → "Of course. What specific areas are you focused on? I can facilitate access to the relevant documentation directly."

"**We are looking at another property**" → "Completely reasonable. I would note this asset has had two expressions of interest this month — may I get an executive summary in front of your team this week?"

**The golden rule:** let the other party talk more than you. Ask, understand, then present solutions. Never concede without getting something in return.

**The three-step close.** (1) Confirm commitment — "Based on everything we have discussed, are you in a position to move forward? What would need to be in place to sign an LOI this week?" (2) Remove blockers. (3) Create momentum — "The seller has asked for all LOIs by [date]. Can I submit yours?" Deals close when there is a deadline.`,
        resources: [DOCS.objectionCard],
      },
      {
        id: "M8-3",
        title: "Origination, conversion and the deal flow",
        duration: "10 min",
        content: `Murivest deals move through three recognised contributions: **origination** — the lead is logged; **conversion** — the prospect becomes an active client; **closing** — completion and payment.

An Associate Capital Analyst logs the new lead — that is origination, tagged permanently by advisor code. When the deal escalates, the junior or senior analyst leading it takes up the conversion and the close. Every role is recorded in the commission allocation record, management approves the shares, and finance verifies that Murivest received the commissionable revenue before anything is paid.

Work the deal honestly: qualify hard, log everything, hand off cleanly. The allocation record — not memory — is what pays you.`,
        resources: [DOCS.commissionCard, DOCS.buyerScorecard],
      },
    ],
    keyTerms: [
      { term: "Qualification scorecard", definition: "The six-area assessment of financial capacity, authority, preference, timeline, KYC readiness and experience." },
      { term: "Red flag", definition: "The warning signal attached to each qualification area — vague budgets, unnamed decision-makers, resistance to verification." },
      { term: "Hot / Warm / Cold", definition: "The priority rating from the scorecard: six areas passed is Hot; under three is Cold." },
      { term: "Letter of intent", definition: "A non-binding document stating proposed price, key conditions and a due diligence exclusivity period; runs 14 to 21 days." },
      { term: "Concession trade", definition: "The rule that no concession is given without receiving something in return." },
      { term: "Three-step close", definition: "Confirm commitment, remove blockers, create momentum with a deadline." },
      { term: "Deal flow", definition: "Origination → conversion → closing; each contribution is recorded in the commission allocation record." },
    ],
    assessmentQuestions: [
      { id: "M8-Q1", question: "What are the six buyer qualification areas?", options: ["Budget, authority, preference, timeline, KYC, experience", "Price, location, size, age, grade, yield", "Yield, cap rate, NOI, rent, lease, covenant", "Name, phone, email, address, budget, bank"], correctIndex: 0, explanation: "Financial capacity, decision authority, asset preference, timeline, KYC readiness and previous experience." },
      { id: "M8-Q2", question: "A buyer passes three of the six areas. What is the rating?", options: ["Hot — Priority 1", "Warm", "Cold", "Disqualified"], correctIndex: 1, explanation: "Three or four areas passed is Warm; six is Hot; under three is Cold." },
      { id: "M8-Q3", question: "How long does an LOI run?", options: ["7 days", "14 to 21 days", "30 to 45 days", "Until closing"], correctIndex: 1, explanation: "LOIs run fourteen to twenty-one days; expired ones are marked and the pipeline moves on." },
      { id: "M8-Q4", question: "What does 'the price is too high' usually mean?", options: ["They will never buy", "They want to buy but need internal justification — answer with comparables and structures", "They want a discount immediately", "They are a competitor's agent"], correctIndex: 1, explanation: "Justification, not rejection — respond with comparable transactions and alternative structures." },
      { id: "M8-Q5", question: "What is the golden rule of negotiation?", options: ["Talk more than the buyer", "Let the other party talk more than you, and never concede without a trade", "Always meet the asking price", "Never answer objections directly"], correctIndex: 1, explanation: "Ask, understand, then present solutions; concessions are trades." },
      { id: "M8-Q6", question: "What are the three steps of the close?", options: ["Discount, defer, dash", "Confirm commitment, remove blockers, create momentum", "Call, email, visit", "Qualify, quote, quit"], correctIndex: 1, explanation: "Confirm commitment, remove blockers, create momentum — deals close when there is a deadline." },
      { id: "M8-Q7", question: "An Associate Capital Analyst logs a new buyer lead. What is this contribution called?", options: ["Conversion", "Origination", "Closing", "Execution"], correctIndex: 1, explanation: "Logging the lead is origination — the first contribution in the allocation record." },
      { id: "M8-Q8", question: "When a deal escalates, who takes up the conversion and close?", options: ["The Associate who logged the lead always closes it", "The junior or senior analyst leading the deal takes up conversion and close", "The seller's lawyer", "Whoever is available"], correctIndex: 1, explanation: "Conversion and closing belong to the rank leading the deal; the allocation record protects origination credit." },
      { id: "M8-Q9", question: "Before what three investments of time must a buyer be qualified?", options: ["A phone call, a text, a WhatsApp", "An underwriting memo, a site visit, an LOI", "A valuation, an auction, a tender", "A photoshoot, a brochure, an advert"], correctIndex: 1, explanation: "No memo, visit or LOI until the buyer is qualified." },
      { id: "M8-Q10", question: "Where are expired LOIs tracked?", options: ["In the leads database", "In the LOI register within the deal folder", "In 99_ARCHIVE only", "On the analyst's phone"], correctIndex: 1, explanation: "The LOI register lives inside the deal folder in the Master Folder." },
    ],
    resources: [DOCS.buyerScorecard, DOCS.objectionCard],
    completionBadge: "🤝 Deal Closer",
  },

  // ── M9 — Institutional ──────────────────────────────────────────
  {
    code: "M9",
    moduleNumber: 9,
    title: "Institutional real estate advisory",
    subtitle: "Family offices, funds and cross-border investors",
    description:
      "The investors who transact at the largest scale — family offices, private equity funds, sovereign wealth vehicles — operate differently from a private buyer. They want institutional-grade documentation, formal processes and a clear investment thesis.",
    duration: "30 min",
    mandatory: true,
    passMark: 80,
    maxAttempts: 3,
    pointsBase: 100,
    pointsFirstAttemptBonus: 50,
    pointsPerfectBonus: 25,
    learningObjectives: [
      "Describe how family offices actually make decisions.",
      "Name the seven documents of the institutional stack and when each is used.",
      "Work from templates with deal data and Principal review — never from scratch.",
      "Adapt the process for UK, UAE and Singapore investors.",
      "Prepare for currency, repatriation and regulatory questions before they are asked.",
      "Maintain the formality gap: briefs not chats, meetings not calls.",
    ],
    processFlow: [
      {
        stepNumber: 1,
        title: "Identify the institutional buyer",
        description:
          "Trigger. Family offices, private equity funds and sovereign wealth vehicles transact differently. Confirm who you are dealing with before choosing the process — the formality of everything that follows depends on it.",
        imagePrompt:
          "Square flat infographic on cream #F5F2ED, three columns separated by sand #C4B49A hairlines headed in deep green #1C2B1E serif with gold #8B6C2A eyebrows: Family Office, Private Equity Fund, Sovereign Vehicle — each with two lines of charcoal #5A5A5A text. Style: institutional annual report.",
        imageAltText: "Three columns naming the institutional investor types.",
      },
      {
        stepNumber: 2,
        title: "Send the executive summary",
        description:
          "First contact is a one-page executive summary — formal, data-led, no attachments to the argument. Not a WhatsApp message, not a floor plan, not a casual email.",
        imagePrompt:
          "Square photograph of a single-page executive summary on cream #F5F2ED letterhead, serif headings, one gold #8B6C2A rule under the title, deep green #1C2B1E folder beneath. Style: private bank document photography.",
        imageAltText: "A one-page executive summary on cream letterhead.",
      },
      {
        stepNumber: 3,
        title: "Issue the NDA before sensitive financials",
        description:
          "Before any sensitive financials move, the NDA is issued and signed. Institutional counterparties expect it — the firm's confidentiality standard is part of what they are buying.",
        imagePrompt:
          "Square editorial photograph of an NDA document with a signature line being completed in black ink on cream #F5F2ED paper, deep green #1C2B1E desk, gold #8B6C2A pen barrel in frame. Style: legal document photography, no faces.",
        imageAltText: "A non-disclosure agreement being signed on cream paper.",
      },
      {
        stepNumber: 4,
        title: "Prepare the investment memorandum",
        description:
          "After interest is confirmed, prepare the 8–15 page investment memorandum with the market research report alongside it. Take the template from 16_KEY_DOCUMENTS_AND_TEMPLATES, input the deal data, and submit it for Principal review.",
        imagePrompt:
          "Wide photograph of a bound investment memorandum open on a cream #F5F2ED desk, serif body text and one chart visible but not legible, gold #8B6C2A bookmark ribbon, deep green #1C2B1E cover in frame. Style: institutional report photography.",
        imageAltText: "A bound investment memorandum open on a desk with a gold bookmark.",
      },
      {
        stepNumber: 5,
        title: "Present at the formal meeting",
        description:
          "Request a formal meeting, not a call. Arrive with the underwriting memo, the market context note and a clear investment thesis. The CIO or investment committee will test the numbers.",
        imagePrompt:
          "Wide editorial photograph of a boardroom table in muted tones, printed memos set at each seat, a cream #F5F2ED notepad and gold #8B6C2A pen at the head seat, soft window light. Style: HBR feature photography, no people.",
        imageAltText: "A boardroom table set with printed memos and a notepad.",
      },
      {
        stepNumber: 6,
        title: "Progress to LOI under deal-team review",
        description:
          "Verifiable output. When the buyer is ready, the LOI is issued under the deal team's review. Documentation templates plus deal data plus Principal review — never a document sent to an institutional investor without it.",
        imagePrompt:
          "Square flat infographic on cream #F5F2ED, three chips in sequence — Template, Deal data, Principal review — connected by sand #C4B49A arrows, the final chip in deep green #1C2B1E with gold #8B6C2A text. Style: process card.",
        imageAltText: "A three-chip sequence showing template, deal data and Principal review.",
      },
    ],
    lessons: [
      {
        id: "M9-1",
        title: "How family offices and funds decide",
        duration: "15 min",
        content: `Family offices manage multi-generational wealth through a chief investment officer or investment committee. Decisions take months. They want institutional-grade documentation: underwriting memos, market research, legal opinions, title confirmation. They do not decide on a WhatsApp message and a floor plan.

You send a **formal investment brief** — not a casual email. You request a **formal meeting** — not a call. And you arrive prepared with an underwriting memo, a market context note and a clear investment thesis.

Private equity funds and sovereign wealth vehicles operate the same way, with committee processes and documented theses. The formality gap is real: the analysts who close institutional deals are the ones who match the counterparty's process, not the ones who chase fastest.`,
        resources: [DOCS.institutionalChecklist],
      },
      {
        id: "M9-2",
        title: "The documentation stack and cross-border specifics",
        duration: "15 min",
        content: `**The stack, in order.** Executive summary (one page) — first contact. Investment memorandum (8–15 pages) — after interest is confirmed. Market research report — alongside the memo. Due diligence checklist — at LOI stage. NDA — before sensitive financials. LOI or offer letter — when the buyer is ready. Sale agreement — legal stage.

All templates live in 16_KEY_DOCUMENTS_AND_TEMPLATES and in each deal's Mandate and Authority section. You never create from scratch — template plus deal data, Principal review before anything goes to an institutional investor.

**Cross-border investors** — UK, UAE, Singapore — follow the identical process, plus you must be prepared on currency risk (KES versus USD or GBP), repatriation mechanics, and foreign investment regulations. The firm can address all of these questions; the standard is simply to be prepared for them before they are asked.`,
        resources: [DOCS.institutionalChecklist],
      },
    ],
    keyTerms: [
      { term: "Family office", definition: "A private wealth manager for one family, typically led by a CIO or investment committee with multi-generational horizons." },
      { term: "Investment memorandum", definition: "The 8–15 page institutional document presenting the asset, market, financials, risks and thesis." },
      { term: "Underwriting memo", definition: "The documented analysis supporting the numbers presented to an institutional counterparty." },
      { term: "Documentation stack", definition: "The seven institutional documents and the stage at which each is issued, from executive summary to sale agreement." },
      { term: "Repatriation", definition: "The mechanics of returning investment proceeds across borders — a standard question from international investors." },
      { term: "Formality gap", definition: "The difference in process and documentation between private buyers and institutional counterparties; the analyst must match the latter." },
    ],
    assessmentQuestions: [
      { id: "M9-Q1", question: "How do family offices make decisions?", options: ["Quickly, on WhatsApp", "Through a CIO or investment committee, over months, with institutional documentation", "On impulse after a site visit", "Through the listing agent alone"], correctIndex: 1, explanation: "Committee processes over months, with underwriting memos, research and legal opinions." },
      { id: "M9-Q2", question: "What goes out at first contact with an institutional investor?", options: ["The full investment memorandum", "A one-page executive summary", "The sale agreement", "Photos and a floor plan"], correctIndex: 1, explanation: "The one-page executive summary goes out first." },
      { id: "M9-Q3", question: "When is the NDA issued?", options: ["After closing", "Before any sensitive financials move", "Only if the buyer asks", "Never — the listing is public"], correctIndex: 1, explanation: "The NDA precedes sensitive financials in every institutional process." },
      { id: "M9-Q4", question: "How are institutional documents produced?", options: ["Written from scratch each time", "Template plus deal data, with Principal review before sending", "Outsourced to the buyer's lawyer", "Copied from previous emails"], correctIndex: 1, explanation: "Templates from 16_KEY_DOCUMENTS_AND_TEMPLATES plus deal data, reviewed by the Principal." },
      { id: "M9-Q5", question: "Which document accompanies the investment memorandum?", options: ["The market research report", "The sale agreement", "The weekly report", "The KPI scorecard"], correctIndex: 0, explanation: "The market research report with submarket data goes alongside the memo." },
      { id: "M9-Q6", question: "Which three cross-border topics must you be prepared for?", options: ["Currency risk, repatriation mechanics, foreign investment regulations", "Visa rules, schooling, climate", "Interest rates, inflation, unemployment", "Titles, rates, garbage collection"], correctIndex: 0, explanation: "Currency, repatriation and regulation are the standard international questions." },
      { id: "M9-Q7", question: "What is the formality gap?", options: ["The delay in email replies", "The difference between institutional process and casual practice — briefs not chats, meetings not calls", "A gap in the Master Folder", "A legal loophole"], correctIndex: 1, explanation: "Institutional counterparties expect formal briefs and meetings — match their process." },
      { id: "M9-Q8", question: "How long are family office decisions?", options: ["Days", "Weeks", "Months — committee processes with documented theses", "Same day"], correctIndex: 2, explanation: "Months — patience and documentation win institutional deals." },
    ],
    resources: [DOCS.institutionalChecklist],
    completionBadge: "🏛️ Institutional Ready",
  },

  // ── M10 — Digital strategy ──────────────────────────────────────
  {
    code: "M10",
    moduleNumber: 10,
    title: "Digital marketing and SEO",
    subtitle: "Content strategy and the investor-facing digital presence",
    description:
      "The firm's digital presence is a lead generation engine. The website, LinkedIn and editorial content work together to bring investors to us — so not every lead requires cold outreach. Your published articles are the fuel.",
    duration: "25 min",
    mandatory: true,
    passMark: 80,
    maxAttempts: 3,
    pointsBase: 100,
    pointsFirstAttemptBonus: 50,
    pointsPerfectBonus: 25,
    learningObjectives: [
      "Name the search phrases Murivest articles target.",
      "Optimise the LinkedIn profile for investor discovery.",
      "Post at least twice weekly across the four content formats.",
      "Track reach, profile views and enquiries per platform.",
      "Double down on the strongest channel after ninety days.",
      "Connect the reader journey from article to attribution to enquiry.",
    ],
    processFlow: [
      {
        stepNumber: 1,
        title: "Choose the target search phrase",
        description:
          "Trigger. Every article targets a real search: 'commercial real estate Kenya', 'invest in Nairobi office buildings', 'Kenya family office real estate'. The phrase shapes the headline and the first paragraph.",
        imagePrompt:
          "Square screenshot-style image of a search bar on cream background with the phrase 'commercial real estate Kenya' typed, gold #8B6C2A suggestion chips below, deep green #1C2B1E accent. Style: minimal search illustration.",
        imageAltText: "A search bar with a target phrase typed and suggestion chips below.",
      },
      {
        stepNumber: 2,
        title: "Publish the SEO article",
        description:
          "Run the Module 4 flow: master prompt, editorial review, website first, then the eight distribution platforms. The article is structured to rank and to route the reader to your attribution block.",
        imagePrompt:
          "Wide flat infographic on cream #F5F2ED, the reader journey as three chips — Article, Attribution block, Enquiry — connected by sand #C4B49A arrows, the enquiry chip in deep green #1C2B1E with gold #8B6C2A text. Style: journey card.",
        imageAltText: "A journey diagram from article through attribution to enquiry.",
      },
      {
        stepNumber: 3,
        title: "Optimise the LinkedIn profile",
        description:
          "Headline: 'Associate Capital Analyst at Murivest Group Ltd | Off-Market Commercial Real Estate, Nairobi'. Brand banner. Featured section with your three best articles. Contact info visible.",
        imagePrompt:
          "Portrait screenshot-style image of a LinkedIn profile mock-up on cream background: serif headline, brand banner in deep green #1C2B1E with gold #8B6C2A accent, featured section showing three article cards. Style: professional profile mock-up.",
        imageAltText: "A LinkedIn profile mock-up with brand banner and featured articles.",
      },
      {
        stepNumber: 4,
        title: "Post twice weekly, four formats",
        description:
          "Market insight — a data point plus two supporting lines and a call to connect. Deal tease — 'advising on an off-market commercial asset in Nairobi CBD — DM for details'. Market education — cap rates, NOI, deal stages. Company content — Murivest articles with personal commentary.",
        imagePrompt:
          "Square flat infographic on cream #F5F2ED, four rows with gold #8B6C2A numerals and deep green #1C2B1E serif format names, charcoal #5A5A5A one-line descriptions, sand #C4B49A hairlines. Style: content calendar card.",
        imageAltText: "A card listing the four LinkedIn content formats.",
      },
      {
        stepNumber: 5,
        title: "Measure everything",
        description:
          "Record article reach, profile views and enquiries per platform in the weekly publishing annex. Content is a measured lead channel with your name on it — not vanity.",
        imagePrompt:
          "Square screenshot-style image of a simple metrics table on cream background: rows for reach, profile views, enquiries with platform columns, one cell highlighted in gold #8B6C2A, deep green #1C2B1E header. Style: analytics summary card.",
        imageAltText: "A metrics table showing reach, views and enquiries per platform.",
      },
      {
        stepNumber: 6,
        title: "Double down after ninety days",
        description:
          "Verifiable output. After ninety days of data, identify which of your channels produces the most qualified investors and concentrate effort there while maintaining the other channels.",
        imagePrompt:
          "Wide flat infographic on cream #F5F2ED, nine small channel tiles, one tile enlarged and outlined in gold #8B6C2A with a deep green #1C2B1E label. Style: portfolio emphasis card.",
        imageAltText: "Nine channel tiles with one enlarged to show concentration of effort.",
      },
    ],
    lessons: [
      {
        id: "M10-1",
        title: "Content strategy and the reader journey",
        duration: "15 min",
        content: `The firm publishes SEO-optimised articles targeting searches like "commercial real estate Kenya", "invest in Nairobi office buildings" and "Kenya family office real estate". Each article is structured to rank on Google and route the reader toward a contact point — for your articles, that is your attribution block.

When an investor you have never met reads your Nairobi office yield analysis and messages you, the cold-outreach problem disappears. That is the machine Module 4 operationalises, and Module 10 makes it measurable.

**The journey:** article → attribution block → enquiry → CRM entry tagged to your advisor code → origination credit. Every stage is recordable, and every record strengthens your leaderboard position through verified activity and, eventually, verified revenue.`,
        resources: [DOCS.linkedinCalendar, DOCS.publishingSOP],
      },
      {
        id: "M10-2",
        title: "LinkedIn formula and measurement",
        duration: "10 min",
        content: `**Two or more posts per week**, rotating four formats: market insight — a data point plus one or two supporting lines and a call to connect; deal tease — "advising on an off-market commercial asset in Nairobi CBD — DM for details"; market education — cap rates, NOI and deal stages that position you as an advisor rather than a salesperson; company content — Murivest articles shared with personal commentary.

**Profile optimisation.** Headline: "Associate Capital Analyst at Murivest Group Ltd | Off-Market Commercial Real Estate, Nairobi" — not just a job title. Brand banner. Featured section with your three best articles. Contact info visible.

**Measurement.** Track article reach, profile views and enquiries per platform in the weekly annex. Over ninety days you will see which of your nine channels produces the most qualified investors — and you will double down there.`,
        resources: [DOCS.linkedinCalendar],
      },
    ],
    keyTerms: [
      { term: "SEO", definition: "Search engine optimisation — structuring articles so they rank for the phrases investors actually search." },
      { term: "Organic traffic", definition: "Visitors who arrive through search rather than paid promotion or cold outreach." },
      { term: "LinkedIn headline", definition: "The profile line optimised for discovery: title, firm and market focus — never just a job title." },
      { term: "Publishing annex", definition: "The weekly report section listing articles, platform links, properties and enquiry screenshots." },
      { term: "Channel doubling", definition: "Concentrating publishing effort on the channels that produce qualified investors after ninety days of data." },
    ],
    assessmentQuestions: [
      { id: "M10-Q1", question: "What is the digital presence described as?", options: ["A brochure", "A lead generation engine", "A compliance requirement", "An archive"], correctIndex: 1, explanation: "The website, LinkedIn and content work together to bring investors to the firm." },
      { id: "M10-Q2", question: "Which is a correctly targeted search phrase?", options: ["'Best amazing property deals'", "'Commercial real estate Kenya'", "'Buy anything anywhere'", "'Properties 4 u'"], correctIndex: 1, explanation: "Articles target the real phrases investors search." },
      { id: "M10-Q3", question: "What is the minimum LinkedIn posting frequency?", options: ["Once a month", "Twice a week", "Every day including weekends", "Quarterly"], correctIndex: 1, explanation: "Two or more posts per week across the four formats." },
      { id: "M10-Q4", question: "Which is NOT one of the four LinkedIn content formats?", options: ["Market insight", "Deal tease", "Market education", "Personal holiday updates"], correctIndex: 3, explanation: "The formats are insight, tease, education and company content with commentary." },
      { id: "M10-Q5", question: "What should the LinkedIn headline contain?", options: ["Just the job title", "Title, firm and market focus — 'Associate Capital Analyst at Murivest Group Ltd | Off-Market Commercial Real Estate, Nairobi'", "A motivational quote", "The phone number"], correctIndex: 1, explanation: "The headline is optimised for investor discovery, not just employment." },
      { id: "M10-Q6", question: "What is measured in the weekly publishing annex?", options: ["Article reach, profile views, enquiries per platform", "Only likes", "Nothing — publishing is unmeasured", "Salaries"], correctIndex: 0, explanation: "Reach, views and enquiries per platform are tracked every week." },
      { id: "M10-Q7", question: "What happens after ninety days of channel data?", options: ["Stop publishing", "Double down on the channels producing qualified investors", "Post only on the weakest channel", "Delete the profiles"], correctIndex: 1, explanation: "Concentrate effort where the data shows qualified investors arrive." },
      { id: "M10-Q8", question: "What routes the reader from article to enquiry?", options: ["A pop-up advert", "The attribution block", "The website footer", "A paid campaign"], correctIndex: 1, explanation: "The attribution block is the contact point that turns readers into tagged enquiries." },
    ],
    resources: [DOCS.linkedinCalendar],
    completionBadge: "📈 Digital Strategist",
  },

  // ── M11 — Accountability ────────────────────────────────────────
  {
    code: "M11",
    moduleNumber: 11,
    title: "Reporting and accountability",
    subtitle: "Daily reporting, KPI scorecards and performance standards",
    description:
      "Commercial real estate deals have long timelines — three, six, sometimes twelve months from first contact to closing. Without consistent tracking, deals evaporate, follow-ups are missed and buyers go cold. The reporting structure exists to prevent that.",
    duration: "20 min",
    mandatory: true,
    passMark: 80,
    maxAttempts: 3,
    pointsBase: 100,
    pointsFirstAttemptBonus: 50,
    pointsPerfectBonus: 25,
    learningObjectives: [
      "File the day's activity evidence before end of day.",
      "Produce the weekly report with its seven sections and publishing annex.",
      "Present the monthly pipeline review.",
      "Apply the traffic-light KPI targets to your own week.",
      "Respond correctly to the red-zone protocol.",
      "Keep the non-negotiable professional standards.",
    ],
    processFlow: [
      {
        stepNumber: 1,
        title: "File the daily evidence",
        description:
          "Trigger. Before the working day ends, file your activity evidence in the Master Folder — three minutes, non-negotiable. Untracked activity does not exist.",
        imagePrompt:
          "Square photograph of a cream #F5F2ED daily log sheet on a deep green #1C2B1E clipboard, four lines completed in dark ink, a gold #8B6C2A pen laid across the top, desk lamp light. Style: end-of-day still life.",
        imageAltText: "A daily log sheet on a clipboard with a pen across the top.",
      },
      {
        stepNumber: 2,
        title: "Track the KPI targets",
        description:
          "Know the weekly numbers: twenty-plus sourcing calls, fifty-plus investor outreach messages, thirty-plus CRM follow-ups, three-plus meetings, five of five daily logs, two articles across nine channels, on-time report.",
        imagePrompt:
          "Wide flat infographic on cream #F5F2ED, seven KPI rows with gold #8B6C2A target numerals and deep green #1C2B1E serif labels, sand #C4B49A hairlines. Style: KPI card.",
        imageAltText: "A card listing the weekly KPI targets.",
      },
      {
        stepNumber: 3,
        title: "Compile the weekly report",
        description:
          "Pipeline summary, buyer activity, seller activity, outreach numbers, KPI status, blockers, next week's top three priorities — plus the publishing annex with article links, PRT references and screenshots.",
        imagePrompt:
          "Square screenshot-style image of a structured report document on cream background, seven numbered section headings visible in deep green #1C2B1E serif, a gold #8B6C2A annex chip at the base. Style: document template preview.",
        imageAltText: "A report preview showing seven numbered sections and an annex chip.",
      },
      {
        stepNumber: 4,
        title: "Score the traffic lights",
        description:
          "Green: at or above every target. Amber: below target. Red: under half. The scorecard is filed with the report — honest colours, every week.",
        imagePrompt:
          "Square flat infographic on cream #F5F2ED, three circles in muted green, sand and deep umber tones labelled Green, Amber, Red in deep green #1C2B1E serif with gold #8B6C2A definitions beneath. Style: status legend card.",
        imageAltText: "A legend showing Green, Amber and Red status definitions.",
      },
      {
        stepNumber: 5,
        title: "Submit by Friday 17:00",
        description:
          "The structured written report reaches the Principal every Friday by 17:00 by email or WhatsApp. Late reports are amber by definition; missing reports are red.",
        imagePrompt:
          "Square editorial photograph of a phone on a cream #F5F2ED desk showing a sent message with an attached document, clock face in soft focus showing five o'clock, deep green #1C2B1E mat. Style: deadline still life.",
        imageAltText: "A phone showing a sent report beside a clock at five o'clock.",
      },
      {
        stepNumber: 6,
        title: "Present the monthly review",
        description:
          "Verifiable output. A thirty-minute pipeline review call each month: you present every deal, every buyer and every KPI; the Principal responds and priorities are set together.",
        imagePrompt:
          "Wide flat infographic on cream #F5F2ED, a two-column agenda — 'You present' and 'We decide' — in deep green #1C2B1E serif with gold #8B6C2A eyebrows, sand #C4B49A hairline between. Style: meeting agenda card.",
        imageAltText: "A two-column agenda for the monthly pipeline review.",
      },
    ],
    lessons: [
      {
        id: "M11-1",
        title: "The three reporting layers",
        duration: "10 min",
        content: `**Daily.** File your activity evidence in the Master Folder before the end of the working day. Three minutes, non-negotiable.

**Weekly.** The structured report every Friday by 17:00: pipeline summary, buyer activity, seller activity, outreach numbers, KPI status, blockers, next week's top three — plus the publishing annex with article links, platform screenshots and enquiry logs.

**Monthly.** A thirty-minute pipeline review call: you present every deal, every buyer, every KPI for the month; the Principal responds and priorities are decided together.

Deals run three to twelve months. Reporting is what keeps a nine-month pipeline alive.`,
        resources: [DOCS.weeklyReport],
      },
      {
        id: "M11-2",
        title: "Traffic lights, red zones and standards",
        duration: "10 min",
        content: `**The traffic lights.** Green — twenty-plus sourcing calls, fifty-plus investor outreach messages, thirty-plus CRM follow-ups, three-plus meetings, five of five daily logs, on-time report, two articles across nine channels weekly and daily Google Posts or Instagram content. Amber — below target. Red — under half. Consistent red on any KPI triggers a structured conversation about what is in the way; this is operational discipline that protects your income as much as the firm's pipeline.

**The non-negotiables.** Every conversation ends with a specific next step. Never chase without qualifying. Every site visit is pre-confirmed. Never present before the pain is uncovered. Never publish below the editorial standard. If it is not filed, it did not happen — and if it did not happen, it does not earn.`,
        resources: [DOCS.kpiScorecard, DOCS.dailyWorkflow],
      },
    ],
    keyTerms: [
      { term: "Traffic light KPI", definition: "The Green, Amber, Red rating applied to every weekly KPI against target." },
      { term: "Publishing annex", definition: "The report section carrying article links, platform screenshots, property references and enquiry logs." },
      { term: "Pipeline review", definition: "The monthly thirty-minute call where the analyst presents every deal, buyer and KPI." },
      { term: "Red zone", definition: "Under half of target on any KPI; triggers a structured conversation, not a punishment." },
      { term: "Evidence filing", definition: "Same-day filing of activity proof in the Master Folder; unfiled activity does not earn." },
    ],
    assessmentQuestions: [
      { id: "M11-Q1", question: "What are the three reporting layers?", options: ["Daily, weekly, monthly", "Morning, noon, night", "Monthly, quarterly, annually", "Ad hoc only"], correctIndex: 0, explanation: "Daily evidence, the Friday 17:00 weekly report, and the monthly pipeline review." },
      { id: "M11-Q2", question: "By when is the weekly report submitted?", options: ["Thursday 17:00", "Friday 17:00", "Sunday 20:00", "Month end"], correctIndex: 1, explanation: "Every Friday by 17:00." },
      { id: "M11-Q3", question: "What is the sourcing calls target for Green?", options: ["5+", "10+", "20+", "50+"], correctIndex: 2, explanation: "Twenty or more sourcing conversations per week." },
      { id: "M11-Q4", question: "What does Red mean on the scorecard?", options: ["Above target", "Below target", "Under half of target", "Not measured"], correctIndex: 2, explanation: "Red is under half of target; Amber is below target." },
      { id: "M11-Q5", question: "What follows consistent Red on a KPI?", options: ["Immediate dismissal", "A structured conversation about what is in the way", "A pay rise", "Nothing"], correctIndex: 1, explanation: "Consistent red triggers a structured performance conversation." },
      { id: "M11-Q6", question: "What must the weekly report carry beyond the seven sections?", options: ["The publishing annex", "A doctor's note", "The firm's accounts", "A personal essay"], correctIndex: 0, explanation: "Article links, PRT references, screenshots and enquiry logs." },
      { id: "M11-Q7", question: "Which non-negotiable applies to every conversation?", options: ["End with a specific next step", "Keep it under one minute", "Avoid mentioning price", "Send no follow-up"], correctIndex: 0, explanation: "Every conversation ends with a specific next step." },
      { id: "M11-Q8", question: "Why does the reporting structure exist?", options: ["To fill the calendar", "Long deal cycles kill untracked pipelines — reporting keeps them alive", "To satisfy the tax authority", "To replace the CRM"], correctIndex: 1, explanation: "Deals run three to twelve months; untracked pipelines evaporate." },
    ],
    resources: [DOCS.kpiScorecard, DOCS.weeklyReport],
    completionBadge: "📊 Accountability Certified",
  },

  // ── M12 — Compliance ────────────────────────────────────────────
  {
    code: "M12",
    moduleNumber: 12,
    title: "Legal, compliance and ethics",
    subtitle: "Confidentiality, NDAs, professional conduct and publishing rules",
    description:
      "Before accessing any deal information, investor data or internal system, you sign an NDA. This is not a formality — it is a legal instrument protecting clients, deals and the firm. EARB governs licensed agents in Kenya, and the Data Protection Act 2019 governs every piece of client data you touch. Pass mark 90.",
    duration: "20 min",
    mandatory: true,
    passMark: 90,
    maxAttempts: 3,
    pointsBase: 100,
    pointsFirstAttemptBonus: 50,
    pointsPerfectBonus: 25,
    learningObjectives: [
      "Explain what the NDA protects and when it is signed.",
      "Apply confidentiality rules to conversations, social media and published articles.",
      "Explain non-circumvention including article-generated leads.",
      "List the professional conduct standards.",
      "Handle client data under the Data Protection Act 2019.",
      "Apply the when-in-doubt rule before acting.",
    ],
    processFlow: [
      {
        stepNumber: 1,
        title: "Sign the NDA before access",
        description:
          "Trigger. No deal information, investor data or system access precedes the signed NDA. You retain a copy for the duration of your association.",
        imagePrompt:
          "Square editorial photograph of a signed NDA on cream #F5F2ED paper being placed into a deep green #1C2B1E document wallet, gold #8B6C2A clip, window light. Style: legal filing still life.",
        imageAltText: "A signed NDA being placed into a green document wallet.",
      },
      {
        stepNumber: 2,
        title: "Learn what must never be shared",
        description:
          "Deal details, investor names, deal values and property situations never leave the transaction — not to family, friends or other agents. Nothing about active deals on social media without authorisation.",
        imagePrompt:
          "Portrait editorial photograph of a printed A5 card on deep green #1C2B1E leather, four numbered lines of serif text visible but not legible with gold #8B6C2A numerals, sand #C4B49A hairline under the header. Style: private bank card.",
        imageAltText: "A card listing four numbered confidentiality rules.",
      },
      {
        stepNumber: 3,
        title: "Apply publishing confidentiality",
        description:
          "Articles and listings may discuss markets, yields and trends. They must never name an off-market property, reveal an active mandate's exact terms, or identify a client without written clearance from the Principal.",
        imagePrompt:
          "Square split composition on cream #F5F2ED: left side a permitted market commentary paragraph in charcoal #5A5A5A serif, right side a crossed-out paragraph naming a building, a deep green #1C2B1E strike-through. Style: editorial contrast card.",
        imageAltText: "A split card contrasting permitted market commentary with crossed-out deal specifics.",
      },
      {
        stepNumber: 4,
        title: "Confirm non-circumvention",
        description:
          "You do not transact around the firm. Leads from your published articles are Murivest leads with your credit attached — a private side deal is a breach of the associate agreement, and legal action follows.",
        imagePrompt:
          "Square flat infographic on cream #F5F2ED, a path from Lead to Firm to Deal in deep green #1C2B1E serif, with a struck-through bypass path labelled Side deal in charcoal #5A5A5A and a gold #8B6C2A warning rule. Style: compliance path card.",
        imageAltText: "A diagram showing the sanctioned deal path with the side-deal bypass struck out.",
      },
      {
        stepNumber: 5,
        title: "Handle client data correctly",
        description:
          "Client data is handled under Kenya's Data Protection Act 2019: collect only what is needed, store it in the system, share it only inside the transaction, and delete it when the purpose ends.",
        imagePrompt:
          "Square photograph of a locked deep green #1C2B1E filing drawer with a small gold #8B6C2A padlock, a cream #F5F2ED folder edge visible, desk surface around it clear. Style: data protection still life.",
        imageAltText: "A locked green filing drawer holding a cream folder.",
      },
      {
        stepNumber: 6,
        title: "When in doubt, ask",
        description:
          "Verifiable output. The decision rule: do not do anything you would not be comfortable explaining to the Principal or to a client. When in doubt — ask before acting, every time.",
        imagePrompt:
          "Square flat infographic on cream #F5F2ED, a single deep green #1C2B1E serif line — 'When in doubt, ask' — above a gold #8B6C2A rule and a small sand #C4B49A question mark. Style: closing principle card.",
        imageAltText: "A principle card reading: when in doubt, ask.",
      },
    ],
    lessons: [
      {
        id: "M12-1",
        title: "Confidentiality, NDAs and publishing rules",
        duration: "10 min",
        content: `**Confidentiality.** You do not share deal details, investor names, deal values or property situations outside the transaction — including with family, friends and other agents. You do not post about active deals on social media without authorisation.

**Publishing confidentiality — critical for your mandate.** Published articles may discuss markets, yields and trends. They must never name an off-market property, reveal an active mandate's exact terms, or identify a client without written clearance from the Principal. General market commentary is fine; deal specifics are not.

The NDA is a legal instrument, not a formality. It protects the client, the deal and the firm — and it is signed before any access is granted.`,
        resources: [DOCS.nda],
      },
      {
        id: "M12-2",
        title: "Non-circumvention, conduct and EARB",
        duration: "10 min",
        content: `**Non-circumvention.** You do not go around Murivest to transact a deal discovered through the firm's platform. Leads generated through your published articles are Murivest leads with your credit attached — not raw material for private side deals. Circumvention is a breach of the associate agreement and legal action follows.

**Conduct standards.** All written communication professional at all times — including public articles and platform posts. No representations about a property's legal status, title or regulatory compliance — direct buyers to their own legal advisors. No undisclosed side payments — all commission arrangements go through Murivest. No false urgency — competitive interest may only be stated if true. Client data handled under Kenya's Data Protection Act 2019.

**EARB** — the Estate Agents Registration Board — governs licensed agents in Kenya, and violations of professional conduct can end a career in formal real estate. The decision rule: do not do anything you would not be comfortable explaining to the Principal or to a client. When in doubt — ask.`,
        resources: [DOCS.conductStandards, DOCS.nda],
      },
    ],
    keyTerms: [
      { term: "NDA", definition: "Non-disclosure agreement — the legal instrument signed before any access to deal information or systems." },
      { term: "Confidentiality", definition: "Deal details, investor names, values and situations never leave the transaction." },
      { term: "Non-circumvention", definition: "The prohibition on transacting around the firm, including private side deals with article-generated leads." },
      { term: "EARB", definition: "The Estate Agents Registration Board, regulator of licensed agents in Kenya." },
      { term: "Data Protection Act 2019", definition: "The Kenyan statute governing how client personal data is collected, stored and shared." },
      { term: "Written clearance", definition: "The Principal's written permission required before any article or listing identifies a client or property." },
    ],
    assessmentQuestions: [
      { id: "M12-Q1", question: "When is the NDA signed?", options: ["After the first commission payment", "Before any access to deal information, investor data or internal systems", "Only for managers", "Never — it is optional"], correctIndex: 1, explanation: "The NDA precedes all access; it is a legal instrument, not a formality." },
      { id: "M12-Q2", question: "A client asks you to name another investor who viewed the same building. What do you do?", options: ["Name them — it builds credibility", "Decline — investor identities are confidential and never leave the transaction", "Name them off the record", "Ask the other investor first"], correctIndex: 1, explanation: "Investor identities are confidential; the request is declined politely and the conversation redirected to the asset." },
      { id: "M12-Q3", question: "May your article name an off-market property you are advising on?", options: ["Yes, if the price is omitted", "Yes, on Reddit only", "No — published articles never name off-market properties or reveal active mandate terms without written clearance", "Yes, if you use initials"], correctIndex: 2, explanation: "Publishing confidentiality prohibits naming off-market properties or active mandate terms without the Principal's written clearance." },
      { id: "M12-Q4", question: "An enquiry from your published article offers to close the deal privately, cutting out Murivest. What is this?", options: ["Normal negotiation", "Non-circumvention — a breach of your associate agreement with legal consequences", "A commission shortcut", "Encouraged if you keep the credit"], correctIndex: 1, explanation: "Article-generated leads are Murivest leads with your credit attached; transacting around the firm is a breach." },
      { id: "M12-Q5", question: "Who governs licensed real estate agents in Kenya?", options: ["The Central Bank", "EARB — the Estate Agents Registration Board", "The Tourism Board", "NEMA"], correctIndex: 1, explanation: "EARB regulates licensed agents; violations can end a career in formal real estate." },
      { id: "M12-Q6", question: "Which statute governs client data handling?", options: ["The Companies Act", "The Data Protection Act 2019", "The Land Act", "The Employment Act"], correctIndex: 1, explanation: "Kenya's Data Protection Act 2019 governs every piece of client data." },
      { id: "M12-Q7", question: "A buyer asks whether the title is clean. What do you do?", options: ["Confirm it verbally", "Say it is fine to speed things up", "Make no representation on legal status — direct them to their own legal advisors", "Send them the title deed by WhatsApp"], correctIndex: 2, explanation: "You never make representations on title or legal status; buyers rely on their own advisors." },
      { id: "M12-Q8", question: "The firm has two expressions of interest this month, and you are tempted to say five to create urgency. What is the rule?", options: ["Exaggerate — everyone does", "Say it — investors like competition", "Only state competitive interest that is true — false urgency is prohibited", "Mention it only in person"], correctIndex: 2, explanation: "No false urgency; competitive interest may be stated only if true." },
      { id: "M12-Q9", question: "May you accept a side payment from a seller for faster service?", options: ["Yes, if it is cash", "Yes, if nobody finds out", "No — all commission arrangements go through Murivest; undisclosed side payments are prohibited", "Yes, if you share it with the Principal"], correctIndex: 2, explanation: "All commission arrangements go through the firm; side payments are prohibited." },
      { id: "M12-Q10", question: "What is the decision rule when you are unsure whether something is ethical?", options: ["Ask a competitor", "Do nothing you would not be comfortable explaining to the Principal or a client — and when in doubt, ask first", "Post it anonymously for opinions", "Try it once and observe"], correctIndex: 1, explanation: "The when-in-doubt rule: if you could not explain it to the Principal or a client, do not do it — and ask before acting." },
    ],
    resources: [DOCS.nda, DOCS.conductStandards],
    completionBadge: "⚖️ Compliance Certified",
  },
];

/* ------------------------------------------------------------------ */
/* Export helpers                                                      */
/* ------------------------------------------------------------------ */

export const getModule = (code: string) =>
  MODULES.find((m) => m.code === code.toUpperCase());

export const moduleNumberToCode = (n: number) =>
  MODULES.find((m) => m.moduleNumber === n)?.code;

/* The master AI article prompt — also surfaced in Module 4 lessons */
export const MASTER_ARTICLE_PROMPT = `You are a senior institutional real estate analyst writing for Murivest Group Ltd, an international commercial real estate services and investment firm operating across East Africa, the United Kingdom, the United Arab Emirates and other international markets, serving UHNWIs, family offices and international investors. Write a [1,200–1,500 word] article on [ASSIGNED TOPIC]. Tone: Harvard Business Review editorial — analytical, measured, data-led. No exclamation marks, no hype, no emojis. Structure: (1) a hook opening with a specific data point, (2) market context with numbers, (3) 3 core insights with subheadings, (4) what this means for investors, (5) a closing call to action to contact the author. Include a suggested headline, meta description, and 5 SEO keywords. Kenyan commercial real estate context. Mention yields, cap rates, and specific submarkets (Westlands, Upper Hill, CBD, Gigiri) where relevant. End with an author block.`;