// src/lib/trainingAcademy.ts
// Murivest Group Ltd · Commercial Real Estate Associate Academy
// Revised edition — inline HTML/CSS illustrations replace AI image prompts.
// Real screenshots (imageUrl) are used only where the Associate must learn a live
// interface (Operations platform, CMS, LinkedIn, Jiji, CRM). Video walkthroughs
// (videoUrl) are attached to multi-step tasks that text cannot teach.
// Career content is aligned with the revised Career & Compensation
// Framework (December 2026): the Associate Capital Analyst is commission-based
// at 3% with no fixed salary or retainer; later grades have guideline salary
// ranges and versioned rates (3% / 5% / 8% / 10% / 15%). Promotion requires
// documented assessment and management approval, never automatic promotion.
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

  /**
   * Optional inline HTML + CSS illustration rendered inside the step card.
   * Must be self-contained — every element uses inline styles.
   * Use the Murivest palette: #17251D, #F8F7F4, #8B7355, #C9A87C, #2C2C2C, #5A5A5A, #E5E2DC.
   * Use serif (Georgia) for headings, sans-serif (Helvetica Neue / system-ui) for body.
   * Do NOT use external images, Tailwind classes, or CSS files. Inline styles only.
   */
  illustration?: string;

  /**
   * Optional real screenshot of a live interface.
   * Use only when the step teaches a specific UI (Operations platform, CMS, LinkedIn, etc.).
   * Path examples: "/training/screens/operations-login.png" or a full https:// URL.
   */
  imageUrl?: string;
  imageAltText?: string;

  /**
   * Optional video walkthrough for multi-step tasks that cannot be taught in text.
   * Path examples: "/training/videos/property-publishing.mp4" or a YouTube embed URL.
   */
  videoUrl?: string;
  videoCaption?: string;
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
/* The welcome video ships with the academy. If the file lives          */
/* elsewhere, replace the path below or paste a YouTube/Vimeo embed.    */
/* ------------------------------------------------------------------ */

export const WELCOME_VIDEO = {
  title: "Welcome to the Murivest Training Academy",
  description:
    "Watch this short introduction before you begin — it explains how the academy, points and the career ranks fit together.",
  /** e.g. "/training/welcome.mp4" or "https://www.youtube.com/embed/VIDEO_ID" */
  url: "https://youtu.be/ro9mQPewDAM?si=ZA1GunDg5yMtwG3Q",
} as const;

/* ------------------------------------------------------------------ */
/* Career ranks and leaderboard configuration                           */
/*                                                                      */
/* Aligned with the revised Career & Compensation Framework:             */
/*   · Associate Capital Analyst: commission-based engagement — no      */
/*     fixed monthly salary or retainer — 3% commission on approved     */
/*     fee; attributed revenue is used only for revenue-target tracking.                      */
/*   · Salaried grades: salary ranges are guidelines (Capital Analyst    */
/*     55–70k, Senior 75–100k, Capital Manager 100–130k, Senior         */
/*     Manager 130–180k, Principal 180k+ negotiable); actual salary is   */
/*     in the individual employment agreement.                           */
/*   · Commission rates: 3% / 3% / 5% / 8% / 10% / 15% (Principal).     */
/*   · Annual verified revenue gates remain promotion-review gates only; */
/*     promotion requires documented assessment, management approval    */
/*     and an effective date. Rates are versioned and historical         */
/*     snapshots retain the rate in force at collection.                 */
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
    employmentBasis: "Commission-based engagement — no fixed monthly salary and no retainer: 3% commission on the collected Murivest fee (eligible company revenue); attributed revenue is used only for revenue-target tracking",
  },
  {
    rank: 2,
    title: "Capital Analyst",
    icon: "📘",
    pointsMin: 500,
    pointsMax: 1499,
    revenueMin: 2_500_000,
    employmentBasis: "Formal employment — guideline salary KES 55,000–70,000 + 3% commission on eligible collected revenue; actual salary per individual agreement",
  },
  {
    rank: 3,
    title: "Senior Capital Analyst",
    icon: "📗",
    pointsMin: 1500,
    pointsMax: 2999,
    revenueMin: 5_000_000,
    employmentBasis: "Formal employment — guideline salary KES 75,000–100,000 + 5% commission on eligible collected revenue; actual salary per individual agreement",
  },
  {
    rank: 4,
    title: "Capital Manager",
    icon: "🏆",
    pointsMin: 3000,
    pointsMax: 5999,
    revenueMin: 10_000_000,
    employmentBasis: "Formal employment — guideline salary KES 100,000–130,000 + 8% commission on eligible collected revenue; actual salary per individual agreement",
  },
  {
    rank: 5,
    title: "Senior Capital Manager",
    icon: "👑",
    pointsMin: 6000,
    pointsMax: 9999,
    revenueMin: 25_000_000,
    employmentBasis: "Formal employment — guideline salary KES 130,000–180,000 + 10% commission on eligible collected revenue; actual salary per individual agreement",
  },
  {
    rank: 6,
    title: "Principal, Capital & Investments",
    icon: "💎",
    pointsMin: 10_000,
    pointsMax: null,
    revenueMin: 50_000_000,
    employmentBasis: "Executive appointment — guideline salary KES 180,000+ negotiable + 15% commission on eligible collected revenue; terms approved by management",
    appointmentOnly: true,
  },
];

export const CAREER_RANKS = RANKS.filter((rank) => !rank.appointmentOnly);
/** Highest rank in the framework: Principal, Capital & Investments. */
export const HIGHEST_RANK = RANKS[RANKS.length - 1]!;

export const LEADERBOARD_CONFIG = {
  currency: "KSh",
  /** KSh of verified company revenue attributed to an analyst per leaderboard point. */
  revenuePerPoint: 10_000,
  /** Principal, Capital & Investments is an appointment — thresholds mark eligibility only. */
  principalEligibility: { points: 10_000, revenue: 100_000_000 },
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
  // The Managing Director is assigned the highest rank in the framework.
  if (role === "managing_director") {
    return {
      rank: HIGHEST_RANK,
      next: null,
      pointsToNext: 0,
      revenueToNext: 0,
      pointsProgress: 1,
      revenueProgress: 1,
      revenueBlocked: false,
      principalEligible: true,
    };
  }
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
    points >= LEADERBOARD_CONFIG.principalEligibility.points &&
    revenueGenerated >= LEADERBOARD_CONFIG.principalEligibility.revenue;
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
  careerFramework: { id: "career-framework", type: "pdf" as const, title: "Career & Compensation Framework (revised)", url: DOC("23_Career_Compensation_Framework_v3.1.pdf"), description: "The six grades, salary ranges, commission rates (Associate 3% commission-only to Principal 15%), versioned agreements, documented promotion approvals and payroll rules." },
};

export { DOCS };

/* ------------------------------------------------------------------ */
/* The 13 modules (12 core modules + M13 revenue, commission & career system) */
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
        illustration: `<div style="padding:28px;background:#F8F7F4;border:1px solid #E5E2DC;font-family:'Helvetica Neue',system-ui,sans-serif">
  <div style="font-size:11px;letter-spacing:0.2em;text-transform:uppercase;color:#8B7355;margin-bottom:16px">THE LOCKED DESCRIPTION</div>
  <div style="background:#FFFFFF;border:1px solid #E5E2DC;padding:28px 32px;max-width:520px;margin:0 auto">
    <div style="font-family:Georgia,serif;font-size:12px;letter-spacing:0.25em;color:#8B7355;margin-bottom:14px">DICTIONARY ENTRY</div>
    <div style="width:48px;height:2px;background:#C9A87C;margin-bottom:18px"></div>
    <div style="font-family:Georgia,serif;font-size:14px;line-height:1.8;color:#17251D"><b>Murivest Group Ltd</b> — an international commercial real estate services and investment firm operating across East Africa, the United Kingdom, the United Arab Emirates and other international markets. It provides brokerage, property and asset management, and investment property services on a mandate-only, non-pooled, KYC/AML-verified basis.</div>
  </div>
  <div style="font-size:11px;color:#5A5A5A;font-style:italic;text-align:center;margin-top:16px">Not marketing copy — the legally correct statement of what the firm is.</div>
</div>`,
      },
      {
        stepNumber: 2,
        title: "Memorise the three services",
        description:
          "Brokerage, property and asset management, investment property services. These three phrases appear on every document, every signature, every property listing and every article the firm publishes. You will be asked to name them from memory at the start of the next session.",
        illustration: `<div style="padding:28px;background:#F8F7F4;border:1px solid #E5E2DC;font-family:'Helvetica Neue',system-ui,sans-serif">
  <div style="font-size:11px;letter-spacing:0.2em;text-transform:uppercase;color:#8B7355;margin-bottom:18px">THE THREE SERVICES — NAME THEM FROM MEMORY</div>
  <div style="display:flex;gap:14px">
    <div style="flex:1;background:#FFFFFF;border:1px solid #E5E2DC;border-top:3px solid #C9A87C;padding:18px 16px">
      <div style="font-size:10px;letter-spacing:0.18em;text-transform:uppercase;color:#8B7355;margin-bottom:10px">SERVICE 01</div>
      <div style="font-family:Georgia,serif;font-size:17px;color:#17251D;line-height:1.3">Brokerage</div>
      <div style="font-size:11px;color:#5A5A5A;margin-top:10px;line-height:1.5">Sales, acquisitions and leasing of Grade A commercial assets.</div>
    </div>
    <div style="flex:1;background:#FFFFFF;border:1px solid #E5E2DC;border-top:3px solid #C9A87C;padding:18px 16px">
      <div style="font-size:10px;letter-spacing:0.18em;text-transform:uppercase;color:#8B7355;margin-bottom:10px">SERVICE 02</div>
      <div style="font-family:Georgia,serif;font-size:17px;color:#17251D;line-height:1.3">Property and Asset Management</div>
      <div style="font-size:11px;color:#5A5A5A;margin-top:10px;line-height:1.5">Management of income-producing buildings and portfolios.</div>
    </div>
    <div style="flex:1;background:#FFFFFF;border:1px solid #E5E2DC;border-top:3px solid #C9A87C;padding:18px 16px">
      <div style="font-size:10px;letter-spacing:0.18em;text-transform:uppercase;color:#8B7355;margin-bottom:10px">SERVICE 03</div>
      <div style="font-family:Georgia,serif;font-size:17px;color:#17251D;line-height:1.3">Investment Property Services</div>
      <div style="font-size:11px;color:#5A5A5A;margin-top:10px;line-height:1.5">Direct, non-pooled access for institutional and private investors.</div>
    </div>
  </div>
  <div style="font-size:11px;color:#5A5A5A;font-style:italic;text-align:center;margin-top:16px">On every document, every signature, every listing, every article.</div>
</div>`,
      },
      {
        stepNumber: 3,
        title: "Memorise the five prohibited phrases",
        description:
          "There are five sentences you must never say to a client, a seller or an investor. They are listed in the module PDF. Memorise them before your first call.",
        illustration: `<div style="padding:28px;background:#F8F7F4;border:1px solid #E5E2DC;font-family:'Helvetica Neue',system-ui,sans-serif">
  <div style="font-size:11px;letter-spacing:0.2em;text-transform:uppercase;color:#8B7355;margin-bottom:18px">NEVER SAY — THE FIVE PROHIBITED PHRASES</div>
  <div style="background:#FFFFFF;border:1px solid #E5E2DC;padding:22px 26px;max-width:480px;margin:0 auto">
    <div style="display:flex;align-items:center;gap:14px;padding:11px 0;border-bottom:1px solid #E5E2DC"><span style="font-family:Georgia,serif;font-size:16px;color:#C9A87C;min-width:24px">01</span><span style="font-family:Georgia,serif;font-size:15px;color:#5A5A5A;text-decoration:line-through">"We are an advisory firm"</span></div>
    <div style="display:flex;align-items:center;gap:14px;padding:11px 0;border-bottom:1px solid #E5E2DC"><span style="font-family:Georgia,serif;font-size:16px;color:#C9A87C;min-width:24px">02</span><span style="font-family:Georgia,serif;font-size:15px;color:#5A5A5A;text-decoration:line-through">"We offer investment advisory services"</span></div>
    <div style="display:flex;align-items:center;gap:14px;padding:11px 0;border-bottom:1px solid #E5E2DC"><span style="font-family:Georgia,serif;font-size:16px;color:#C9A87C;min-width:24px">03</span><span style="font-family:Georgia,serif;font-size:15px;color:#5A5A5A;text-decoration:line-through">"We are the global leader in…"</span></div>
    <div style="display:flex;align-items:center;gap:14px;padding:11px 0;border-bottom:1px solid #E5E2DC"><span style="font-family:Georgia,serif;font-size:16px;color:#C9A87C;min-width:24px">04</span><span style="font-family:Georgia,serif;font-size:15px;color:#5A5A5A;text-decoration:line-through">"This property guarantees returns"</span></div>
    <div style="display:flex;align-items:center;gap:14px;padding:11px 0"><span style="font-family:Georgia,serif;font-size:16px;color:#C9A87C;min-width:24px">05</span><span style="font-family:Georgia,serif;font-size:15px;color:#5A5A5A;text-decoration:line-through">"Join our investment fund"</span></div>
  </div>
  <div style="font-size:11px;color:#5A5A5A;font-style:italic;text-align:center;margin-top:16px">Any sentence containing these is returned for rewrite — or ends the conversation.</div>
</div>`,
      },
      {
        stepNumber: 4,
        title: "Sign the NDA",
        description:
          "The non-disclosure agreement is a legal instrument, not a formality. It protects the client, the deal and the firm. You sign it before accessing any system, and you retain a signed copy for the duration of your association.",
        illustration: `<div style="padding:28px;background:#F8F7F4;border:1px solid #E5E2DC;font-family:'Helvetica Neue',system-ui,sans-serif">
  <div style="font-size:11px;letter-spacing:0.2em;text-transform:uppercase;color:#8B7355;margin-bottom:16px">SIGNED BEFORE ANY SYSTEM ACCESS</div>
  <div style="background:#FFFFFF;border:1px solid #E5E2DC;padding:28px 32px;max-width:480px;margin:0 auto">
    <div style="font-family:Georgia,serif;font-size:15px;letter-spacing:0.14em;color:#17251D;margin-bottom:6px">NON-DISCLOSURE AGREEMENT</div>
    <div style="width:48px;height:2px;background:#C9A87C;margin-bottom:16px"></div>
    <div style="font-size:11px;color:#5A5A5A;line-height:1.7;margin-bottom:8px">This agreement protects the client, the deal and the firm. It is binding from the date of signature and survives the end of the association.</div>
    <div style="font-size:10px;color:#5A5A5A;line-height:1.7;margin-bottom:26px">Associate name · official names · Date — completed in full before countersigning.</div>
    <div style="border-bottom:2px solid #C9A87C;width:220px;margin-bottom:6px"></div>
    <div style="font-size:10px;letter-spacing:0.15em;text-transform:uppercase;color:#8B7355">Authorised signature</div>
  </div>
  <div style="font-size:11px;color:#5A5A5A;font-style:italic;text-align:center;margin-top:16px">No signature, no access. Retain your copy for the duration of the association.</div>
</div>`,
      },
      {
        stepNumber: 5,
        title: "Review the website",
        description:
          "Open murivest.com. Read the homepage, the About page and the current property listings. Note three specific things that set it apart from a typical estate agency site. Bring those three notes to the next session.",
        illustration: `<div style="padding:28px;background:#F8F7F4;border:1px solid #E5E2DC;font-family:'Helvetica Neue',system-ui,sans-serif">
  <div style="font-size:11px;letter-spacing:0.2em;text-transform:uppercase;color:#8B7355;margin-bottom:16px">REVIEW — MURIVEST.COM</div>
  <div style="background:#17251D;border-radius:8px;padding:10px 12px 0 12px;max-width:540px;margin:0 auto">
    <div style="background:#F8F7F4;padding:22px 26px 26px 26px">
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:20px">
        <span style="font-family:Georgia,serif;font-size:14px;letter-spacing:0.22em;color:#17251D">MURIVEST</span>
        <span style="font-size:9px;letter-spacing:0.15em;text-transform:uppercase;color:#8B7355">About · Services · Properties · Contact</span>
      </div>
      <div style="border-top:2px solid #C9A87C;width:56px;margin-bottom:12px"></div>
      <div style="font-family:Georgia,serif;font-size:18px;color:#17251D;line-height:1.4;margin-bottom:8px">Commercial Real Estate Services &amp; Investment</div>
      <div style="font-size:10px;color:#5A5A5A;margin-bottom:18px">Mandate-only · Non-pooled · KYC/AML-verified</div>
      <div style="display:flex;gap:8px">
        <div style="flex:1;height:44px;background:#FFFFFF;border:1px solid #E5E2DC"></div>
        <div style="flex:1;height:44px;background:#FFFFFF;border:1px solid #E5E2DC"></div>
        <div style="flex:1;height:44px;background:#FFFFFF;border:1px solid #E5E2DC"></div>
      </div>
    </div>
  </div>
  <div style="font-size:11px;color:#5A5A5A;font-style:italic;text-align:center;margin-top:16px">Homepage · About · Current listings — note three things that set the site apart.</div>
</div>`,
      },
      {
        stepNumber: 6,
        title: "Write the three-sentence description",
        description:
          "In your own words, describe what Murivest does in three sentences. Submit it to your manager. If any sentence contains the word 'advisory', the word 'fund', or a promise of returns, it will be returned to you for rewrite.",
        illustration: `<div style="padding:28px;background:#F8F7F4;border:1px solid #E5E2DC;font-family:'Helvetica Neue',system-ui,sans-serif">
  <div style="font-size:11px;letter-spacing:0.2em;text-transform:uppercase;color:#8B7355;margin-bottom:16px">YOUR THREE SENTENCES</div>
  <div style="background:#FFFFFF;border:1px solid #E5E2DC;padding:24px 28px;max-width:500px;margin:0 auto">
    <div style="display:flex;gap:12px;align-items:baseline;padding:10px 0;border-bottom:1px solid #E5E2DC"><span style="font-family:Georgia,serif;font-size:15px;color:#C9A87C">1</span><span style="font-family:Georgia,serif;font-size:13px;color:#17251D">Murivest is …</span></div>
    <div style="display:flex;gap:12px;align-items:baseline;padding:10px 0;border-bottom:1px solid #E5E2DC"><span style="font-family:Georgia,serif;font-size:15px;color:#C9A87C">2</span><span style="font-family:Georgia,serif;font-size:13px;color:#17251D">It provides …</span></div>
    <div style="display:flex;gap:12px;align-items:baseline;padding:10px 0"><span style="font-family:Georgia,serif;font-size:15px;color:#C9A87C">3</span><span style="font-family:Georgia,serif;font-size:13px;color:#17251D">It does not …</span></div>
  </div>
  <div style="font-size:11px;color:#5A5A5A;font-style:italic;text-align:center;margin-top:16px">No "advisory". No "fund". No promise of returns — or it comes back for rewrite.</div>
</div>`,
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

**Client fees are Murivest revenue, not employee commission.** The employee's share is calculated from the fee Murivest earns, not from the property's transaction value. The contribution allocation is approved per deal and the total shares must total exactly 100%, unless management explicitly records a firm-retained unallocated share.

**Three separate figures you must never confuse.** Company revenue is the eligible fee Murivest actually collects (verified receipts only, net of refunds and reversals). Employee attributed revenue is the collected eligible company revenue multiplied by your approved attribution share. Employee commission depends on the commission basis in your approved compensation agreement: the Associate Capital Analyst earns 3% of the eligible collected Murivest fee (company revenue), not attributed revenue; their attributed revenue is used only to track revenue targets and contribution performance. Other grades follow the commission basis recorded in their approved agreement. Only verified collections generate commission — an invoice or a completed deal alone does not.

**Your personal share follows the attribution framework.** Every transaction carries a contribution record recognising six roles: origination, investor acquisition, client conversion, deal execution, negotiation and closing. One employee may hold more than one role, and multiple employees may share a role. When a lead is logged, the original originator is recorded permanently — escalation does not remove origination credit. Management approves the allocation schedule before it becomes payable; approved allocations can only be changed through a controlled, audited amendment.

**How your commission is traced.** Every article and property listing carries your name, direct contact and official names. When an investor enquires through your content, the lead is tagged to you permanently. Protect your attribution as you would protect your income.

Your commission terms follow your individual compensation agreement, which is versioned with an effective date. **The governing principle:** commissioned amounts are always based on eligible company revenue actually collected — never a percentage of the property's transaction value. Associate Capital Analysts are commission-based at 3% of the collected Murivest fee with no fixed monthly salary or retainer; their attributed revenue is used only to check revenue targets and never to calculate commission. Other grades follow the commission basis in their approved compensation agreement. Salaried grades have a separately recorded fixed salary plus commission; guidelines do not replace the individual employment agreement. Historical commission snapshots keep the rate applicable when the collection was verified, so later promotions or agreement changes do not rewrite past calculations.`,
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

**Two engagement tracks — know yours.** Associate Capital Analysts are commission-based: no fixed monthly salary, no retainer and no KES 2,000 monthly payment — earnings are 3% of the collected Murivest fee (company revenue); your attributed revenue is used only to track revenue targets, not to calculate commission. Salaried grades have a fixed salary recorded in the individual employment agreement plus variable commission. Salary guidelines are: Capital Analyst KES 55,000–70,000 at 3%; Senior Capital Analyst KES 75,000–100,000 at 5%; Capital Manager KES 100,000–130,000 at 8%; Senior Capital Manager KES 130,000–180,000 at 10%; Principal, Capital & Investments KES 180,000+ negotiable at 15%. Actual salary is always the individually approved agreement amount.

**Promotion is documented, approved and versioned.** Points and verified revenue open the promotion review, but they do not promote anyone automatically. Promotion requires a documented performance assessment, the required training, a manager recommendation, management approval (Managing Director for senior appointments) and an effective date. A promotion does not silently rewrite your commission rate — compensation terms change only through a new approved agreement version with its own effective date. Historical commission entries retain the rate in force when each verified collection occurred. The firm leaderboard ranks analysts on a combined score, refreshed continuously; competence, conduct and management approval remain essential.`,
        resources: [DOCS.kpiScorecard, DOCS.dailyWorkflow, DOCS.commissionCard, DOCS.careerFramework],
      },
    ],
    keyTerms: [
      { term: "Mandate-only", definition: "An engagement model in which the firm acts only under a written mandate, and only for verified clients." },
      { term: "Non-pooled", definition: "A model in which the firm does not pool capital or operate collective investment schemes." },
      { term: "KYC/AML", definition: "Know Your Customer and Anti-Money Laundering — the identity and source-of-funds verification required before every engagement." },
      { term: "Fiduciary standards", definition: "The standard of conduct requiring the firm to act in the client's interest, with documented reasoning and disclosure of conflicts." },
      { term: "Grade A", definition: "The highest quality band of commercial property, characterised by prime location, modern specification, strong tenant covenants and institutional ownership." },
      { term: "Attribution", definition: "The contact block on every article and listing that permanently tags the resulting enquiry to the publishing analyst's official names." },
      { term: "Commission allocation record", definition: "The per-transaction record recognising each contribution — origination, investor acquisition, client conversion, deal execution, negotiation and closing — from which personal commission shares are approved." },
      { term: "Origination", definition: "The contribution of logging a new lead or introducing the property or investment opportunity; the first contribution recognised in the allocation record." },
      { term: "Commission-based engagement", definition: "Associate Capital Analyst terms: no fixed monthly salary and no retainer; earnings are 3% commission on the collected Murivest fee from verified eligible collections; attributed revenue is used only for revenue-target tracking." },
      { term: "Commission-only (Associate)", definition: "No fixed monthly salary or retainer is payable — the Associate earns 3% commission on the collected Murivest fee (verified eligible company revenue), not on attributed revenue." },
      { term: "Eligible fee revenue", definition: "The eligible Murivest fee actually collected and verified — excluding refunds, reversals and non-commissionable amounts — never the underlying property transaction value." },
      { term: "Commission ledger snapshot", definition: "The immutable calculation entry generated for a verified collection and approved attribution, retaining the commission rate and agreement version applicable at that time." },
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
          "Through the contact block on every published article and property, which tags the resulting enquiry to the analyst's official names",
          "Through the analyst's LinkedIn profile",
          "Through a spreadsheet the analyst maintains personally",
        ],
        correctIndex: 1,
        explanation: "The contact block on every published piece carries the official names — enquiries through it are permanently tagged to that analyst in the system.",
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
      {
        id: "M1-Q13",
        question: "Under the revised Career & Compensation Framework, how is the Associate Capital Analyst engagement structured?",
        options: [
          "As a salaried employee with a KES 2,000 monthly retainer",
          "As a commission-based engagement with no fixed monthly salary or retainer — 3% commission on the collected Murivest fee (eligible company revenue), not on attributed revenue",
          "As a partner with equity in the firm",
          "As a fixed 15% commission regardless of collection",
        ],
        correctIndex: 1,
        explanation: "Associate Capital Analysts are commission-based at 3%: no fixed monthly salary and no retainer (including no KES 2,000 monthly payment). Commission is 3% of the eligible Murivest fee actually collected and verified; attributed revenue is used only for revenue-target tracking.",
      },
      {
        id: "M1-Q14",
        question: "Which statement correctly describes promotion and commission rates under the revised framework?",
        options: [
          "Reaching a revenue target automatically promotes the employee and changes their rate",
          "Promotion requires documented performance assessment and management approval with an effective date, and existing rates are not automatically changed without a new approved compensation agreement",
          "Only the leaderboard score determines promotion",
          "Commission history is recalculated using the newest rate after promotion",
        ],
        correctIndex: 1,
        explanation: "Revenue targets and training open a review, but promotion is never automatic: it requires documented assessment, management approval and an effective date. Historical commission snapshots retain the rate applicable at the time of collection; a new agreement version is required for future rate changes.",
      },
    ],
    resources: [DOCS.nda, DOCS.commissionCard, DOCS.kpiScorecard, DOCS.dailyWorkflow, DOCS.careerFramework],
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
        illustration: `<div style="padding:28px;background:#F8F7F4;border:1px solid #E5E2DC;font-family:'Helvetica Neue',system-ui,sans-serif">
  <div style="font-size:11px;letter-spacing:0.2em;text-transform:uppercase;color:#8B7355;margin-bottom:16px">THE SIX COMMERCIAL ASSET CLASSES</div>
  <div style="display:grid;grid-template-columns:repeat(3,1fr);gap:10px;max-width:520px;margin:0 auto">
    <div style="background:#FFFFFF;border:1px solid #E5E2DC;padding:14px;text-align:center"><div style="font-family:Georgia,serif;font-size:13px;color:#C9A87C;margin-bottom:6px">01</div><div style="font-family:Georgia,serif;font-size:14px;color:#17251D">Office</div></div>
    <div style="background:#FFFFFF;border:1px solid #E5E2DC;padding:14px;text-align:center"><div style="font-family:Georgia,serif;font-size:13px;color:#C9A87C;margin-bottom:6px">02</div><div style="font-family:Georgia,serif;font-size:14px;color:#17251D">Mixed-use</div></div>
    <div style="background:#FFFFFF;border:1px solid #E5E2DC;padding:14px;text-align:center"><div style="font-family:Georgia,serif;font-size:13px;color:#C9A87C;margin-bottom:6px">03</div><div style="font-family:Georgia,serif;font-size:14px;color:#17251D">Retail</div></div>
    <div style="background:#FFFFFF;border:1px solid #E5E2DC;padding:14px;text-align:center"><div style="font-family:Georgia,serif;font-size:13px;color:#C9A87C;margin-bottom:6px">04</div><div style="font-family:Georgia,serif;font-size:14px;color:#17251D">Industrial &amp; Warehousing</div></div>
    <div style="background:#FFFFFF;border:1px solid #E5E2DC;padding:14px;text-align:center"><div style="font-family:Georgia,serif;font-size:13px;color:#C9A87C;margin-bottom:6px">05</div><div style="font-family:Georgia,serif;font-size:14px;color:#17251D">Hospitality</div></div>
    <div style="background:#FFFFFF;border:1px solid #E5E2DC;padding:14px;text-align:center"><div style="font-family:Georgia,serif;font-size:13px;color:#C9A87C;margin-bottom:6px">06</div><div style="font-family:Georgia,serif;font-size:14px;color:#17251D">Land</div></div>
  </div>
  <div style="font-size:11px;color:#5A5A5A;font-style:italic;text-align:center;margin-top:16px">Confirm the class first — it sets the NOI factor and the investor profile.</div>
</div>`,
      },
      {
        stepNumber: 2,
        title: "Classify the asset",
        description:
          "Place the property in one of six classes: office, mixed-use, retail, industrial and warehousing, hospitality, or land. The class determines the NOI factor and the investor profile you publish for.",
        illustration: `<div style="padding:28px;background:#F8F7F4;border:1px solid #E5E2DC;font-family:'Helvetica Neue',system-ui,sans-serif">
  <div style="font-size:11px;letter-spacing:0.2em;text-transform:uppercase;color:#8B7355;margin-bottom:16px">CLASSIFY — ONE TILE PER PROPERTY</div>
  <div style="display:grid;grid-template-columns:repeat(3,1fr);gap:10px;max-width:520px;margin:0 auto">
    <div style="background:#17251D;border:1px solid #17251D;padding:14px;text-align:center"><div style="font-family:Georgia,serif;font-size:13px;color:#C9A87C;margin-bottom:6px">01</div><div style="font-family:Georgia,serif;font-size:14px;color:#F8F7F4">Office</div><div style="font-size:9px;color:#C9A87C;margin-top:6px">SELECTED — 0.70</div></div>
    <div style="background:#FFFFFF;border:1px solid #E5E2DC;padding:14px;text-align:center"><div style="font-family:Georgia,serif;font-size:13px;color:#C9A87C;margin-bottom:6px">02</div><div style="font-family:Georgia,serif;font-size:14px;color:#17251D">Mixed-use</div></div>
    <div style="background:#FFFFFF;border:1px solid #E5E2DC;padding:14px;text-align:center"><div style="font-family:Georgia,serif;font-size:13px;color:#C9A87C;margin-bottom:6px">03</div><div style="font-family:Georgia,serif;font-size:14px;color:#17251D">Retail</div></div>
    <div style="background:#FFFFFF;border:1px solid #E5E2DC;padding:14px;text-align:center"><div style="font-family:Georgia,serif;font-size:13px;color:#C9A87C;margin-bottom:6px">04</div><div style="font-family:Georgia,serif;font-size:14px;color:#17251D">Industrial &amp; Warehousing</div></div>
    <div style="background:#FFFFFF;border:1px solid #E5E2DC;padding:14px;text-align:center"><div style="font-family:Georgia,serif;font-size:13px;color:#C9A87C;margin-bottom:6px">05</div><div style="font-family:Georgia,serif;font-size:14px;color:#17251D">Hospitality</div></div>
    <div style="background:#FFFFFF;border:1px solid #E5E2DC;padding:14px;text-align:center"><div style="font-family:Georgia,serif;font-size:13px;color:#C9A87C;margin-bottom:6px">06</div><div style="font-family:Georgia,serif;font-size:14px;color:#17251D">Land</div></div>
  </div>
  <div style="font-size:11px;color:#5A5A5A;font-style:italic;text-align:center;margin-top:16px">The class determines the NOI factor and the investor profile you publish for.</div>
</div>`,
      },
      {
        stepNumber: 3,
        title: "Compute the NOI",
        description:
          "Net operating income is gross annual rent minus operating expenses, before debt service. For quick underwriting, apply the class NOI factor to gross rent: office 0.70, retail 0.75, industrial 0.85, hospitality 0.65, land 1.00.",
        illustration: `<div style="padding:28px;background:#F8F7F4;border:1px solid #E5E2DC;font-family:'Helvetica Neue',system-ui,sans-serif">
  <div style="font-size:11px;letter-spacing:0.2em;text-transform:uppercase;color:#8B7355;margin-bottom:16px">THE NOI CALCULATION</div>
  <div style="display:flex;align-items:center;gap:12px;margin-bottom:20px">
    <div style="flex:1;padding:14px;background:#FFFFFF;border:1px solid #E5E2DC;text-align:center"><div style="font-size:9px;letter-spacing:0.15em;text-transform:uppercase;color:#5A5A5A;margin-bottom:6px">GROSS RENT</div><div style="font-family:Georgia,serif;font-size:19px;color:#17251D">KES 45M</div></div>
    <div style="font-family:Georgia,serif;font-size:22px;color:#8B7355;font-style:italic">×</div>
    <div style="flex:1;padding:14px;background:#FFFFFF;border:1px solid #E5E2DC;text-align:center"><div style="font-size:9px;letter-spacing:0.15em;text-transform:uppercase;color:#5A5A5A;margin-bottom:6px">NOI FACTOR</div><div style="font-family:Georgia,serif;font-size:19px;color:#17251D">0.70</div></div>
    <div style="font-family:Georgia,serif;font-size:22px;color:#8B7355;font-style:italic">=</div>
    <div style="flex:1;padding:14px;background:#17251D;border:1px solid #17251D;text-align:center"><div style="font-size:9px;letter-spacing:0.15em;text-transform:uppercase;color:#C9A87C;margin-bottom:6px">NOI</div><div style="font-family:Georgia,serif;font-size:19px;color:#F8F7F4">KES 31.5M</div></div>
  </div>
  <div style="background:#FFFFFF;border:1px solid #E5E2DC;padding:6px 18px;max-width:520px;margin:0 auto">
    <div style="display:flex;justify-content:space-between;padding:7px 0;border-bottom:1px solid #E5E2DC;font-size:12px;color:#17251D"><span>Office</span><span style="font-family:Georgia,serif;color:#8B7355">0.70</span></div>
    <div style="display:flex;justify-content:space-between;padding:7px 0;border-bottom:1px solid #E5E2DC;font-size:12px;color:#17251D"><span>Retail</span><span style="font-family:Georgia,serif;color:#8B7355">0.75</span></div>
    <div style="display:flex;justify-content:space-between;padding:7px 0;border-bottom:1px solid #E5E2DC;font-size:12px;color:#17251D"><span>Industrial &amp; warehousing</span><span style="font-family:Georgia,serif;color:#8B7355">0.85</span></div>
    <div style="display:flex;justify-content:space-between;padding:7px 0;border-bottom:1px solid #E5E2DC;font-size:12px;color:#17251D"><span>Hospitality</span><span style="font-family:Georgia,serif;color:#8B7355">0.65</span></div>
    <div style="display:flex;justify-content:space-between;padding:7px 0;font-size:12px;color:#17251D"><span>Land</span><span style="font-family:Georgia,serif;color:#8B7355">1.00</span></div>
  </div>
  <div style="font-size:11px;color:#5A5A5A;font-style:italic;text-align:center;margin-top:16px">Before debt service. Memorise the factors — you will use them on live calls.</div>
</div>`,
      },
      {
        stepNumber: 4,
        title: "Compute the gross yield",
        description:
          "Gross yield = annual rental income ÷ purchase price × 100. A building producing KES 45M rent on a KES 450M price yields 10%. This is the first number an investor reads — it must be in the first two paragraphs of every listing.",
        illustration: `<div style="padding:32px;background:#F8F7F4;border:1px solid #E5E2DC;font-family:'Helvetica Neue',system-ui,sans-serif">
  <div style="font-size:11px;letter-spacing:0.2em;text-transform:uppercase;color:#8B7355;margin-bottom:20px">YIELD CALCULATION</div>
  <div style="display:flex;align-items:center;gap:16px;margin-bottom:24px">
    <div style="flex:1;padding:16px;background:#FFFFFF;border:1px solid #E5E2DC;text-align:center">
      <div style="font-size:10px;letter-spacing:0.15em;text-transform:uppercase;color:#5A5A5A;margin-bottom:8px">ANNUAL RENT</div>
      <div style="font-family:Georgia,serif;font-size:24px;color:#17251D">KES 45M</div>
    </div>
    <div style="font-family:Georgia,serif;font-size:28px;color:#8B7355;font-style:italic">÷</div>
    <div style="flex:1;padding:16px;background:#FFFFFF;border:1px solid #E5E2DC;text-align:center">
      <div style="font-size:10px;letter-spacing:0.15em;text-transform:uppercase;color:#5A5A5A;margin-bottom:8px">PURCHASE PRICE</div>
      <div style="font-family:Georgia,serif;font-size:24px;color:#17251D">KES 450M</div>
    </div>
    <div style="font-family:Georgia,serif;font-size:28px;color:#8B7355;font-style:italic">=</div>
    <div style="flex:1;padding:16px;background:#17251D;text-align:center">
      <div style="font-size:10px;letter-spacing:0.15em;text-transform:uppercase;color:#C9A87C;margin-bottom:8px">GROSS YIELD</div>
      <div style="font-family:Georgia,serif;font-size:28px;color:#F8F7F4">10%</div>
    </div>
  </div>
  <div style="font-size:11px;color:#5A5A5A;font-style:italic;text-align:center">Yield answers the first question every investor asks.</div>
</div>`,
      },
      {
        stepNumber: 5,
        title: "Compute the cap rate",
        description:
          "Cap rate = NOI ÷ property value. The KES 45M office at the 0.70 factor produces KES 31.5M NOI; at KES 450M value the cap rate is 7%. Yield and cap rate together tell the investor what the income is worth.",
        illustration: `<div style="padding:28px;background:#F8F7F4;border:1px solid #E5E2DC;font-family:'Helvetica Neue',system-ui,sans-serif">
  <div style="font-size:11px;letter-spacing:0.2em;text-transform:uppercase;color:#8B7355;margin-bottom:18px">GROSS RENT → NOI → CAP RATE</div>
  <div style="max-width:520px;margin:0 auto">
    <div style="display:flex;align-items:center;gap:12px;padding:14px 18px;background:#FFFFFF;border:1px solid #E5E2DC"><span style="font-family:Georgia,serif;font-size:13px;color:#C9A87C;min-width:22px">1</span><span style="font-size:12px;color:#5A5A5A;min-width:110px">Gross rent</span><span style="font-family:Georgia,serif;font-size:17px;color:#17251D">KES 45M</span></div>
    <div style="text-align:center;color:#C9A87C;font-size:14px;line-height:1;padding:4px 0">↓</div>
    <div style="display:flex;align-items:center;gap:12px;padding:14px 18px;background:#FFFFFF;border:1px solid #E5E2DC"><span style="font-family:Georgia,serif;font-size:13px;color:#C9A87C;min-width:22px">2</span><span style="font-size:12px;color:#5A5A5A;min-width:110px">× 0.70 factor → NOI</span><span style="font-family:Georgia,serif;font-size:17px;color:#17251D">KES 31.5M</span></div>
    <div style="text-align:center;color:#C9A87C;font-size:14px;line-height:1;padding:4px 0">↓</div>
    <div style="display:flex;align-items:center;gap:12px;padding:14px 18px;background:#17251D;border:1px solid #17251D"><span style="font-family:Georgia,serif;font-size:13px;color:#C9A87C;min-width:22px">3</span><span style="font-size:12px;color:#C9A87C;min-width:110px">÷ KES 450M value → cap rate</span><span style="font-family:Georgia,serif;font-size:19px;color:#F8F7F4">7%</span></div>
  </div>
  <div style="font-size:11px;color:#5A5A5A;font-style:italic;text-align:center;margin-top:16px">Yield and cap rate together tell the investor what the income is worth.</div>
</div>`,
      },
      {
        stepNumber: 6,
        title: "Verify the financial summary",
        description:
          "Verifiable output. Before any listing goes live, its Financial Summary must state asking price, annual gross rental income, gross yield and estimated cap rate. Never publish a number you cannot defend on a call.",
        illustration: `<div style="padding:28px;background:#F8F7F4;border:1px solid #E5E2DC;font-family:'Helvetica Neue',system-ui,sans-serif">
  <div style="font-size:11px;letter-spacing:0.2em;text-transform:uppercase;color:#8B7355;margin-bottom:16px">FINANCIAL SUMMARY — FOUR MANDATORY NUMBERS</div>
  <div style="background:#FFFFFF;border:1px solid #E5E2DC;padding:10px 24px;max-width:480px;margin:0 auto">
    <div style="display:flex;align-items:center;justify-content:space-between;padding:12px 0;border-bottom:1px solid #E5E2DC"><span style="font-size:12px;color:#17251D">Asking price</span><span style="color:#C9A87C;font-size:14px">✓</span></div>
    <div style="display:flex;align-items:center;justify-content:space-between;padding:12px 0;border-bottom:1px solid #E5E2DC"><span style="font-size:12px;color:#17251D">Annual gross rental income</span><span style="color:#C9A87C;font-size:14px">✓</span></div>
    <div style="display:flex;align-items:center;justify-content:space-between;padding:12px 0;border-bottom:1px solid #E5E2DC"><span style="font-size:12px;color:#17251D">Gross yield</span><span style="color:#C9A87C;font-size:14px">✓</span></div>
    <div style="display:flex;align-items:center;justify-content:space-between;padding:12px 0"><span style="font-size:12px;color:#17251D">Estimated cap rate</span><span style="color:#C9A87C;font-size:14px">✓</span></div>
  </div>
  <div style="font-size:11px;color:#5A5A5A;font-style:italic;text-align:center;margin-top:16px">Missing any one of the four — the listing does not ship.</div>
</div>`,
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
      "Publish the matching website listing under the same slug id.",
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
        illustration: `<div style="padding:28px;background:#F8F7F4;border:1px solid #E5E2DC;font-family:'Helvetica Neue',system-ui,sans-serif">
  <div style="font-size:11px;letter-spacing:0.2em;text-transform:uppercase;color:#8B7355;margin-bottom:16px">PROPERTY ONBOARDING CHECKLIST — COMPLETE BEFORE ANY UPLOAD</div>
  <div style="display:flex;gap:16px;max-width:560px;margin:0 auto">
    <div style="flex:1;background:#FFFFFF;border:1px solid #E5E2DC;padding:16px 18px">
      <div style="font-size:10px;letter-spacing:0.15em;text-transform:uppercase;color:#8B7355;margin-bottom:10px">IDENTITY &amp; LEGAL</div>
      <div style="font-size:12px;color:#17251D;padding:5px 0"><span style="color:#C9A87C">✓</span> Property name &amp; slug id</div>
      <div style="font-size:12px;color:#17251D;padding:5px 0"><span style="color:#C9A87C">✓</span> Title deed &amp; land reference numbers</div>
      <div style="font-size:12px;color:#17251D;padding:5px 0"><span style="color:#C9A87C">✓</span> Registered owner (matches title)</div>
      <div style="font-size:12px;color:#17251D;padding:5px 0"><span style="color:#C9A87C">✓</span> Ownership structure</div>
      <div style="font-size:12px;color:#17251D;padding:5px 0"><span style="color:#C9A87C">✓</span> Exclusivity status</div>
      <div style="font-size:12px;color:#17251D;padding:5px 0"><span style="color:#C9A87C">✓</span> Involved agent + EARB number</div>
    </div>
    <div style="flex:1;background:#FFFFFF;border:1px solid #E5E2DC;padding:16px 18px">
      <div style="font-size:10px;letter-spacing:0.15em;text-transform:uppercase;color:#8B7355;margin-bottom:10px">FINANCIAL &amp; MEDIA</div>
      <div style="font-size:12px;color:#17251D;padding:5px 0"><span style="color:#C9A87C">✓</span> Asking price &amp; annual rental income</div>
      <div style="font-size:12px;color:#17251D;padding:5px 0"><span style="color:#C9A87C">✓</span> Floor area, floors, year built</div>
      <div style="font-size:12px;color:#17251D;padding:5px 0"><span style="color:#C9A87C">✓</span> Building grade (A+ to C)</div>
      <div style="font-size:12px;color:#17251D;padding:5px 0"><span style="color:#C9A87C">✓</span> Address &amp; GPS coordinates</div>
      <div style="font-size:12px;color:#17251D;padding:5px 0"><span style="color:#C9A87C">✓</span> 5+ high-resolution exterior photos</div>
      <div style="font-size:12px;color:#17251D;padding:5px 0"><span style="color:#C9A87C">✓</span> Floor plan + seller motivation</div>
    </div>
  </div>
  <div style="font-size:11px;color:#5A5A5A;font-style:italic;text-align:center;margin-top:16px">An incomplete checklist stops the process — no exceptions.</div>
</div>`,
      },
      {
        stepNumber: 2,
        title: "Verify the legal identity fields",
        description:
          "Title deed number, land reference number and registered owner — the owner must match the title exactly. Ownership structure and any involved agent's EARB number are recorded before anything else moves.",
        illustration: `<div style="padding:28px;background:#F8F7F4;border:1px solid #E5E2DC;font-family:'Helvetica Neue',system-ui,sans-serif">
  <div style="font-size:11px;letter-spacing:0.2em;text-transform:uppercase;color:#8B7355;margin-bottom:16px">LEGAL IDENTITY — MATCHED TO THE TITLE</div>
  <div style="background:#FFFFFF;border:1px solid #E5E2DC;padding:20px 26px;max-width:500px;margin:0 auto">
    <div style="font-family:Georgia,serif;font-size:13px;letter-spacing:0.12em;color:#17251D;margin-bottom:14px">TITLE DEED — VERIFICATION</div>
    <div style="display:flex;justify-content:space-between;align-items:center;padding:10px 12px;border:1px solid #E5E2DC;margin-bottom:8px"><span style="font-size:11px;color:#5A5A5A">Title Deed No.</span><span style="font-family:Georgia,serif;font-size:13px;color:#17251D">Recorded exactly</span><span style="color:#C9A87C">✓</span></div>
    <div style="display:flex;justify-content:space-between;align-items:center;padding:10px 12px;border:1px solid #E5E2DC;margin-bottom:8px"><span style="font-size:11px;color:#5A5A5A">Land Reference No.</span><span style="font-family:Georgia,serif;font-size:13px;color:#17251D">Recorded exactly</span><span style="color:#C9A87C">✓</span></div>
    <div style="display:flex;justify-content:space-between;align-items:center;padding:10px 12px;border:1px solid #C9A87C;background:#FBF7EE;margin-bottom:10px"><span style="font-size:11px;color:#5A5A5A">Registered owner</span><span style="font-family:Georgia,serif;font-size:13px;color:#17251D">Matches the title</span><span style="font-size:10px;letter-spacing:0.12em;color:#8B7355">MATCH ✓</span></div>
    <div style="font-size:11px;color:#5A5A5A">Ownership structure and any involved agent's EARB number are recorded before anything else moves.</div>
  </div>
  <div style="font-size:11px;color:#5A5A5A;font-style:italic;text-align:center;margin-top:16px">If the owner does not match the title, the process stops here.</div>
</div>`,
      },
      {
        stepNumber: 3,
        title: "Upload to Murivest Studio",
        description:
          "Open operations.murivest.com/studio, complete every field, upload the minimum five high-resolution exterior photos and the floor plan, set the status, and assign yourself as publishing advisor.",
        imageUrl: "/training/screens/m3-property-workspace.png",
        imageAltText: "The internal operations.murivest.com/studio form: fields, media upload, status and publishing advisor assignment.",
        videoUrl: "/training/property_publishing.mp4",
        videoCaption:
          "Watch the full internal-system property upload: fields, media, status, advisor assignment.",
      },
      {
        stepNumber: 4,
        title: "Publish the website listing",
        description:
          "Publish to the Murivest website simultaneously, using the same slug id so the internal record and the public listing always match. One property, one reference, everywhere.",
        imageUrl: "/training/screens/m3-website-form.png",
        imageAltText: "The website listing form with the slug id field linking it to the internal record.",
        videoUrl: "/training/videos/m3-website-publish.mp4",
        videoCaption:
          "Watch how to publish the matching website listing under the same slug id.",
      },
      {
        stepNumber: 5,
        title: "Write the SEO title",
        description:
          "Do not write 'Uchumi House'. Write 'Uchumi House — Grade A Mixed-Use Building for Sale in Nairobi CBD, KES 450M'. Asset type + grade + location + use case + price is how organic investor search traffic is captured.",
        illustration: `<div style="padding:28px;background:#F8F7F4;border:1px solid #E5E2DC;font-family:'Helvetica Neue',system-ui,sans-serif">
  <div style="font-size:11px;letter-spacing:0.2em;text-transform:uppercase;color:#8B7355;margin-bottom:16px">SEO TITLE — WEAK VS INSTITUTIONAL</div>
  <div style="max-width:520px;margin:0 auto">
    <div style="background:#FFFFFF;border:1px solid #E5E2DC;padding:14px 18px;margin-bottom:10px"><div style="font-family:Georgia,serif;font-size:14px;color:#5A5A5A;text-decoration:line-through">Uchumi House</div><div style="font-size:10px;color:#5A5A5A;margin-top:4px">No asset type, no grade, no location, no price — invisible to search.</div></div>
    <div style="background:#FFFFFF;border:1px solid #C9A87C;padding:14px 18px"><div style="font-family:Georgia,serif;font-size:14px;color:#17251D">Uchumi House — Grade A Mixed-Use Building for Sale in Nairobi CBD, <span style="color:#8B7355">KES 450M</span></div><div style="font-size:10px;color:#5A5A5A;margin-top:4px">Asset type + grade + location + use case + price.</div></div>
  </div>
  <div style="font-size:11px;color:#5A5A5A;font-style:italic;text-align:center;margin-top:16px">The pattern captures organic investor search traffic.</div>
</div>`,
      },
      {
        stepNumber: 6,
        title: "Complete the seven-section description",
        description:
          "SEO headline, investment overview, property specifications, location and accessibility, financial summary, acquisition rationale, and call to action. Every section filled — the listing must read like an investment memorandum.",
        illustration: `<div style="padding:28px;background:#F8F7F4;border:1px solid #E5E2DC;font-family:'Helvetica Neue',system-ui,sans-serif">
  <div style="font-size:11px;letter-spacing:0.2em;text-transform:uppercase;color:#8B7355;margin-bottom:16px">THE SEVEN-SECTION LISTING</div>
  <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px 16px;max-width:540px;margin:0 auto">
    <div style="display:flex;gap:10px;align-items:baseline;padding:7px 0;border-bottom:1px solid #E5E2DC"><span style="font-family:Georgia,serif;font-size:14px;color:#C9A87C">01</span><span style="font-size:12px;color:#17251D">SEO headline</span></div>
    <div style="display:flex;gap:10px;align-items:baseline;padding:7px 0;border-bottom:1px solid #E5E2DC"><span style="font-family:Georgia,serif;font-size:14px;color:#C9A87C">05</span><span style="font-size:12px;color:#17251D">Financial summary</span></div>
    <div style="display:flex;gap:10px;align-items:baseline;padding:7px 0;border-bottom:1px solid #E5E2DC"><span style="font-family:Georgia,serif;font-size:14px;color:#C9A87C">02</span><span style="font-size:12px;color:#17251D">Investment overview</span></div>
    <div style="display:flex;gap:10px;align-items:baseline;padding:7px 0;border-bottom:1px solid #E5E2DC"><span style="font-family:Georgia,serif;font-size:14px;color:#C9A87C">06</span><span style="font-size:12px;color:#17251D">Acquisition rationale</span></div>
    <div style="display:flex;gap:10px;align-items:baseline;padding:7px 0;border-bottom:1px solid #E5E2DC"><span style="font-family:Georgia,serif;font-size:14px;color:#C9A87C">03</span><span style="font-size:12px;color:#17251D">Property specifications</span></div>
    <div style="display:flex;gap:10px;align-items:baseline;padding:7px 0;border-bottom:1px solid #E5E2DC"><span style="font-family:Georgia,serif;font-size:14px;color:#C9A87C">07</span><span style="font-size:12px;color:#17251D">Call to action</span></div>
    <div style="display:flex;gap:10px;align-items:baseline;padding:7px 0"><span style="font-family:Georgia,serif;font-size:14px;color:#C9A87C">04</span><span style="font-size:12px;color:#17251D">Location and accessibility</span></div>
    <div style="display:flex;gap:10px;align-items:baseline;padding:7px 0"><span style="font-size:11px;color:#8B7355">Every section filled</span></div>
  </div>
  <div style="font-size:11px;color:#5A5A5A;font-style:italic;text-align:center;margin-top:16px">An investment memorandum — not a classified ad.</div>
</div>`,
      },
      {
        stepNumber: 7,
        title: "Check the attribution block",
        description:
          "Verifiable output. Before the listing goes live, confirm it ends with your name, direct phone, WhatsApp, email and official names. Attribution is how the commission system traces every enquiry to you.",
        illustration: `<div style="padding:28px;background:#F8F7F4;border:1px solid #E5E2DC;font-family:'Helvetica Neue',system-ui,sans-serif">
  <div style="font-size:11px;letter-spacing:0.2em;text-transform:uppercase;color:#8B7355;margin-bottom:16px">THE ATTRIBUTION BLOCK — BASE OF EVERY LISTING</div>
  <div style="background:#FFFFFF;border:1px solid #E5E2DC;padding:20px 28px;max-width:440px;margin:0 auto">
    <div style="font-family:Georgia,serif;font-size:14px;color:#17251D">[Your name]</div>
    <div style="font-size:11px;color:#5A5A5A;margin-top:2px">Associate Capital Analyst, Murivest Group Ltd</div>
    <div style="border-top:1px solid #C9A87C;margin:12px 0"></div>
    <div style="font-size:12px;color:#17251D;line-height:1.9">Direct: +254 …<br/>WhatsApp: +254 …<br/>Email: …@murivest.com</div>
  </div>
  <div style="font-size:11px;color:#5A5A5A;font-style:italic;text-align:center;margin-top:16px">Attribution is how the commission system traces every enquiry to you.</div>
</div>`,
      },
    ],
    lessons: [
      {
        id: "M3-1",
        title: "The onboarding checklist and uploads",
        duration: "20 min",
        content: `Required before any upload: property name · slug id (generated in the system) · full address and GPS coordinates · title deed number · land reference number · registered owner (must match the title) · ownership structure · asking price in KES · annual rental income if tenanted · total floor area · number of floors · year built or renovated · building grade (A+/A/A−/B+/B/B−/C) · minimum five high-resolution exterior photos · floor plan if available · seller motivation · exclusivity status.

**In the internal system:** open the operations.murivest.com/studio → complete every field → upload media → set status → assign yourself as publishing advisor. **On the website:** publish the matching listing under the same slug id.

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
      { term: "slug id", definition: "The unique property reference generated in the internal system and reused on the website listing so records always match." },
      { term: "Onboarding checklist", definition: "The complete identity, legal, location, financial, technical and media requirements collected before any property is uploaded." },
      { term: "SEO headline", definition: "The listing title built from asset type, grade, location, use case and price to capture investor search traffic." },
      { term: "Attribution block", definition: "Your name, direct contact and official names at the end of every listing — the mechanism that traces enquiries and commission to you." },
      { term: "Exclusivity", definition: "Whether the firm holds an exclusive, co-exclusive or open mandate on the property; a field on every seller record." },
      { term: "Building grade", definition: "The quality band of a commercial building, from A+ to C, recorded on every listing." },
      { term: "Seller motivation", definition: "The recorded reason for sale — liquidity, divestment, loan due or relocation — completed within 48 hours of first contact." },
    ],
    assessmentQuestions: [
      { id: "M3-Q1", question: "When may a property be entered into the internal system?", options: ["As soon as a seller phones", "After a verbal go-ahead from any agent", "Only when every onboarding checklist item is complete", "Once photos are ready, even if legal fields are pending"], correctIndex: 2, explanation: "Nothing uploads until all identity, legal, location, financial, technical and media items are complete." },
      { id: "M3-Q2", question: "Which reference links the internal record and the website listing?", options: ["The agent's EARB number", "The slug id", "The GPS coordinates", "The seller's phone number"], correctIndex: 1, explanation: "The same slug id is used in both places so internal and public records always match." },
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

  // ── M4 — Content publishing ────────────────────────────────────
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
        illustration: `<div style="padding:28px;background:#F8F7F4;border:1px solid #E5E2DC;font-family:'Helvetica Neue',system-ui,sans-serif">
  <div style="font-size:11px;letter-spacing:0.2em;text-transform:uppercase;color:#8B7355;margin-bottom:16px">WEEKLY CONTENT CALENDAR</div>
  <div style="display:grid;grid-template-columns:repeat(5,1fr);gap:8px;max-width:540px;margin:0 auto">
    <div style="background:#FFFFFF;border:1px solid #E5E2DC;padding:10px;text-align:center"><div style="font-size:9px;letter-spacing:0.12em;text-transform:uppercase;color:#5A5A5A;margin-bottom:6px">MON</div><div style="height:26px"></div></div>
    <div style="background:#17251D;border:1px solid #17251D;padding:10px;text-align:center"><div style="font-size:9px;letter-spacing:0.12em;text-transform:uppercase;color:#C9A87C;margin-bottom:6px">TUE</div><div style="font-size:9px;color:#F8F7F4;line-height:1.4">Your article — yield analysis</div></div>
    <div style="background:#FFFFFF;border:1px solid #E5E2DC;padding:10px;text-align:center"><div style="font-size:9px;letter-spacing:0.12em;text-transform:uppercase;color:#5A5A5A;margin-bottom:6px">WED</div><div style="height:26px"></div></div>
    <div style="background:#17251D;border:1px solid #17251D;padding:10px;text-align:center"><div style="font-size:9px;letter-spacing:0.12em;text-transform:uppercase;color:#C9A87C;margin-bottom:6px">THU</div><div style="font-size:9px;color:#F8F7F4;line-height:1.4">Your article — submarket brief</div></div>
    <div style="background:#FFFFFF;border:1px solid #C9A87C;padding:10px;text-align:center"><div style="font-size:9px;letter-spacing:0.12em;text-transform:uppercase;color:#8B7355;margin-bottom:6px">FRI</div><div style="font-size:9px;color:#17251D;line-height:1.4">Deadline — report 17:00</div></div>
  </div>
  <div style="font-size:11px;color:#5A5A5A;font-style:italic;text-align:center;margin-top:16px">Note the angle, the audience and the deadline — confirm the assignment before beginning.</div>
</div>`,
      },
      {
        stepNumber: 2,
        title: "Run the master AI prompt",
        description:
          "Open the master prompt in the document library. Replace the four bracketed variables — topic, word count, angle and audience — and paste the full prompt into Claude, ChatGPT or your approved AI tool. Copy the output into a working draft.",
        illustration: `<div style="padding:28px;background:#F8F7F4;border:1px solid #E5E2DC;font-family:'Helvetica Neue',system-ui,sans-serif">
  <div style="font-size:11px;letter-spacing:0.2em;text-transform:uppercase;color:#8B7355;margin-bottom:16px">THE MASTER PROMPT — FOUR VARIABLES</div>
  <div style="background:#FFFFFF;border:1px solid #E5E2DC;padding:18px 22px;max-width:540px;margin:0 auto">
    <div style="font-size:11px;line-height:1.8;color:#5A5A5A;font-family:'Helvetica Neue',system-ui,sans-serif">"You are a senior institutional real estate analyst writing for Murivest Group Ltd… Write a <span style="color:#8B7355;font-family:Georgia,serif">[WORD COUNT]</span> article on <span style="color:#8B7355;font-family:Georgia,serif">[TOPIC]</span>… Tone: HBR editorial — analytical, measured, data-led…"</div>
    <div style="display:flex;gap:8px;margin-top:14px;flex-wrap:wrap">
      <span style="font-size:10px;letter-spacing:0.1em;padding:5px 10px;background:#17251D;color:#C9A87C">[TOPIC]</span>
      <span style="font-size:10px;letter-spacing:0.1em;padding:5px 10px;background:#17251D;color:#C9A87C">[WORD COUNT]</span>
      <span style="font-size:10px;letter-spacing:0.1em;padding:5px 10px;background:#17251D;color:#C9A87C">[ANGLE]</span>
      <span style="font-size:10px;letter-spacing:0.1em;padding:5px 10px;background:#17251D;color:#C9A87C">[AUDIENCE]</span>
    </div>
  </div>
  <div style="font-size:11px;color:#5A5A5A;font-style:italic;text-align:center;margin-top:16px">Replace the four variables — then paste the full prompt into your approved AI tool.</div>
</div>`,
      },
      {
        stepNumber: 3,
        title: "Apply the editorial review",
        description:
          "Read the AI output against the seven editorial standards. Any sentence that would not pass in front of a family office CIO is rewritten before the article leaves your desk. Remove hype, exclamation marks and any claim you cannot defend on a call.",
        illustration: `<div style="padding:28px;background:#F8F7F4;border:1px solid #E5E2DC;font-family:'Helvetica Neue',system-ui,sans-serif">
  <div style="font-size:11px;letter-spacing:0.2em;text-transform:uppercase;color:#8B7355;margin-bottom:16px">EDITORIAL REVIEW — YOU ARE THE PUBLISHER</div>
  <div style="display:flex;gap:14px;max-width:560px;margin:0 auto">
    <div style="flex:1.2;background:#FFFFFF;border:1px solid #E5E2DC;padding:16px 18px">
      <div style="font-size:11px;color:#5A5A5A;font-style:italic;line-height:1.7;text-decoration:line-through">"This incredible opportunity offers amazing returns for savvy investors!"</div>
      <div style="border-top:1px solid #C9A87C;margin:12px 0"></div>
      <div style="font-family:Georgia,serif;font-size:12px;color:#17251D;line-height:1.7">"This Grade A asset offers a 10% gross yield against a blue-chip tenancy profile."</div>
    </div>
    <div style="flex:1;background:#FFFFFF;border:1px solid #E5E2DC;padding:16px 18px">
      <div style="font-size:10px;letter-spacing:0.14em;text-transform:uppercase;color:#8B7355;margin-bottom:10px">THE SEVEN STANDARDS</div>
      <div style="font-size:11px;color:#17251D;line-height:1.9">Context before content · Data before adjectives · One primary message · No attachments to the argument · Full credentials in sign-off · No exclamation marks · No emoji</div>
    </div>
  </div>
  <div style="font-size:11px;color:#5A5A5A;font-style:italic;text-align:center;margin-top:16px">If it would not pass in front of a family office CIO, rewrite it before it ships.</div>
</div>`,
      },
      {
        stepNumber: 4,
        title: "Publish to the Murivest website",
        description:
          "Open the CMS. Paste the article, set the SEO title, meta description and five keywords, select the appropriate category, set yourself as the author, upload a featured image from the media library and publish.",
        imageUrl: "/training/screens/m4-cms-form.png",
        imageAltText: "The Murivest CMS publishing form: SEO title, meta description, keywords, category, author and hero image.",
        videoUrl: "/training/videos/m4-cms-publish.mp4",
        videoCaption:
          "Watch the full CMS publish: SEO fields, keywords, category, author, hero image.",
      },
      {
        stepNumber: 5,
        title: "Publish to Medium and Blogger",
        description:
          "Import the same article to Medium and Blogger. Add three to five relevant tags on each. Use Medium's canonical link setting to point to the Murivest website so the SEO credit stays with the firm.",
        videoUrl: "/training/videos/m4-medium-blogger.mp4",
        videoCaption:
          "Watch the Medium canonical import and the Blogger post — same article, two channels.",
        illustration: `<div style="padding:24px;background:#F8F7F4;border:1px solid #E5E2DC;font-family:'Helvetica Neue',system-ui,sans-serif">
  <div style="font-size:11px;letter-spacing:0.2em;text-transform:uppercase;color:#8B7355;margin-bottom:14px">SAME ARTICLE — TWO MORE CHANNELS</div>
  <div style="display:flex;gap:12px;max-width:520px;margin:0 auto">
    <div style="flex:1;background:#FFFFFF;border:1px solid #E5E2DC;padding:14px 16px"><div style="font-family:Georgia,serif;font-size:14px;color:#17251D;margin-bottom:6px">Medium</div><div style="font-size:10px;color:#5A5A5A;line-height:1.6">Canonical link → murivest.com · 3–5 tags</div></div>
    <div style="flex:1;background:#FFFFFF;border:1px solid #E5E2DC;padding:14px 16px"><div style="font-family:Georgia,serif;font-size:14px;color:#17251D;margin-bottom:6px">Blogger</div><div style="font-size:10px;color:#5A5A5A;line-height:1.6">Labels + link back in the first paragraph</div></div>
  </div>
  <div style="font-size:11px;color:#5A5A5A;font-style:italic;text-align:center;margin-top:14px">The canonical setting keeps the SEO credit with the firm.</div>
</div>`,
      },
      {
        stepNumber: 6,
        title: "Publish to LinkedIn as an article",
        description:
          "Publish the article as a LinkedIn article on your personal profile, not as a post. Ensure the first two lines work as a hook before the 'see more' fold. Tag the Murivest company page.",
        videoUrl: "/training/videos/m4-linkedin-article.mp4",
        videoCaption:
          "Watch how to publish as a LinkedIn Article — with the two-line fold hook — not as a post.",
        illustration: `<div style="padding:24px;background:#F8F7F4;border:1px solid #E5E2DC;font-family:'Helvetica Neue',system-ui,sans-serif">
  <div style="font-size:11px;letter-spacing:0.2em;text-transform:uppercase;color:#8B7355;margin-bottom:14px">ARTICLE, NOT A POST — THE FOLD HOOK</div>
  <div style="background:#FFFFFF;border:1px solid #E5E2DC;padding:16px 20px;max-width:480px;margin:0 auto">
    <div style="font-family:Georgia,serif;font-size:14px;color:#17251D;margin-bottom:8px">Article title</div>
    <div style="font-size:11px;color:#5A5A5A;line-height:1.6">Line one of the hook. Line two completes the hook before the fold…</div>
    <div style="border-top:1px dashed #C9A87C;margin:10px 0 6px 0"></div>
    <div style="font-size:9px;letter-spacing:0.14em;text-transform:uppercase;color:#8B7355">— see more fold — · tag: Murivest Group Ltd</div>
  </div>
  <div style="font-size:11px;color:#5A5A5A;font-style:italic;text-align:center;margin-top:14px">The first two lines must earn the click through the fold.</div>
</div>`,
      },
      {
        stepNumber: 7,
        title: "Create the Instagram caption and carousel",
        description:
          "Convert the article into an Instagram caption — the first line is the hook — plus a five to seven slide carousel summarising the key data points. Use the brand kit: cream background, deep green headings, gold accents. Link to your advisor profile in the bio.",
        videoUrl: "/training/videos/m4-instagram-carousel.mp4",
        videoCaption:
          "Watch how to convert the article into a five-slide Instagram carousel using the brand kit.",
        illustration: `<div style="padding:24px;background:#F8F7F4;border:1px solid #E5E2DC;font-family:'Helvetica Neue',system-ui,sans-serif">
  <div style="font-size:11px;letter-spacing:0.2em;text-transform:uppercase;color:#8B7355;margin-bottom:14px">FIVE-SLIDE CAROUSEL — BRAND KIT</div>
  <div style="display:flex;gap:10px;max-width:520px;margin:0 auto">
    <div style="flex:1;background:#17251D;padding:14px 10px;text-align:center"><div style="font-size:9px;color:#C9A87C;letter-spacing:0.12em;margin-bottom:6px">SLIDE 1</div><div style="font-family:Georgia,serif;font-size:11px;color:#F8F7F4">Hook headline</div></div>
    <div style="flex:1;background:#FFFFFF;border:1px solid #E5E2DC;padding:14px 10px;text-align:center"><div style="font-size:9px;color:#8B7355;letter-spacing:0.12em;margin-bottom:6px">SLIDE 2</div><div style="font-family:Georgia,serif;font-size:11px;color:#17251D">Data point <span style="color:#8B7355">10%</span></div></div>
    <div style="flex:1;background:#FFFFFF;border:1px solid #E5E2DC;padding:14px 10px;text-align:center"><div style="font-size:9px;color:#8B7355;letter-spacing:0.12em;margin-bottom:6px">SLIDE 3</div><div style="font-family:Georgia,serif;font-size:11px;color:#17251D">Data point <span style="color:#8B7355">7%</span></div></div>
    <div style="flex:1;background:#FFFFFF;border:1px solid #E5E2DC;padding:14px 10px;text-align:center"><div style="font-size:9px;color:#8B7355;letter-spacing:0.12em;margin-bottom:6px">SLIDE 4–5</div><div style="font-family:Georgia,serif;font-size:11px;color:#17251D">Insight + CTA</div></div>
  </div>
  <div style="font-size:11px;color:#5A5A5A;font-style:italic;text-align:center;margin-top:14px">Cream background, deep green headings, gold accents — first caption line is the hook.</div>
</div>`,
      },
      {
        stepNumber: 8,
        title: "Publish a Google Business Post",
        description:
          "On the Murivest Google Business Profile, publish a two to three sentence summary of the article with the hero image. These posts appear in search and Maps, providing high-intent local visibility.",
        illustration: `<div style="padding:28px;background:#F8F7F4;border:1px solid #E5E2DC;font-family:'Helvetica Neue',system-ui,sans-serif">
  <div style="font-size:11px;letter-spacing:0.2em;text-transform:uppercase;color:#8B7355;margin-bottom:16px">GOOGLE BUSINESS POST — HIGH-INTENT LOCAL VISIBILITY</div>
  <div style="background:#FFFFFF;border:1px solid #E5E2DC;padding:18px 22px;max-width:500px;margin:0 auto">
    <div style="display:flex;gap:14px">
      <div style="width:88px;height:66px;background:#E5E2DC;flex-shrink:0"></div>
      <div style="flex:1">
        <div style="font-family:Georgia,serif;font-size:13px;color:#17251D;margin-bottom:6px">Murivest Group Ltd · Post</div>
        <div style="font-size:11px;color:#5A5A5A;line-height:1.6">Two to three sentence summary of the article — one data point, one takeaway, one link.</div>
      </div>
    </div>
    <div style="display:inline-block;margin-top:14px;font-size:10px;letter-spacing:0.14em;text-transform:uppercase;padding:7px 16px;background:#17251D;color:#C9A87C">Post</div>
  </div>
  <div style="font-size:11px;color:#5A5A5A;font-style:italic;text-align:center;margin-top:16px">Appears in search and Maps — where local investor intent is highest.</div>
</div>`,
      },
      {
        stepNumber: 9,
        title: "Answer Quora and Reddit questions",
        description:
          "On Quora, find three questions matching the article's topic and write genuine 200–300 word answers with a single link to the full piece. On Reddit, contribute to r/Kenya or r/realestateinvesting with a disclosure of affiliation and a link only where the subreddit rules permit.",
        imageUrl: "/training/screens/m4-quora-reddit.png",
        imageAltText: "Side-by-side of a Quora question with a drafted answer and a Reddit thread with an affiliation disclosure.",
      },
      {
        stepNumber: 10,
        title: "Attach the attribution block",
        description:
          "Every version of the post across all nine channels must end with the analyst's full contact block: name, 'Associate Capital Analyst, Murivest Group Ltd', direct phone, WhatsApp, email and a link to the analyst's Murivest advisor page. No exceptions.",
        illustration: `<div style="padding:28px;background:#F8F7F4;border:1px solid #E5E2DC;font-family:'Helvetica Neue',system-ui,sans-serif">
  <div style="font-size:11px;letter-spacing:0.2em;text-transform:uppercase;color:#8B7355;margin-bottom:16px">EVERY POST · EVERY PLATFORM</div>
  <div style="background:#FFFFFF;border:1px solid #E5E2DC;padding:20px 28px;max-width:440px;margin:0 auto">
    <div style="font-family:Georgia,serif;font-size:14px;color:#17251D">[Your name]</div>
    <div style="font-size:11px;color:#5A5A5A;margin-top:2px">Associate Capital Analyst, Murivest Group Ltd</div>
    <div style="border-top:1px solid #C9A87C;margin:12px 0"></div>
    <div style="font-size:12px;color:#17251D;line-height:1.9">Direct: +254 … · WhatsApp: +254 …<br/>Email: …@murivest.com · Advisor page: murivest.com/advisors/<span style="color:#8B7355">your-code</span></div>
  </div>
  <div style="font-size:11px;color:#5A5A5A;font-style:italic;text-align:center;margin-top:16px">No exceptions — the block is what turns readers into tagged enquiries.</div>
</div>`,
      },
      {
        stepNumber: 11,
        title: "Capture the leads and log the evidence",
        description:
          "Any investor who replies to any post is logged in the CRM with source platform and your official names. File the article title, all nine platform links and screenshots of reach and enquiries in 09_OPERATIONS for the Friday report.",
        imageUrl: "/training/screens/m4-crm-lead.png",
        imageAltText: "The CRM lead entry form with source platform and official names fields.",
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

Every post carries your contact block. When an investor reaches out, log the enquiry in the CRM with source = the platform and your official names. The lead is now permanently tagged to you — that is **origination**.

**The flow:** your article → investor enquiry (tagged to you) → you qualify and nurture → the deal escalates and a senior analyst takes up the conversion and close → the commission allocation record recognises your origination and their conversion → sourcing and buyer credit follow your official names → your share is calculated on your contribution, per your associate agreement.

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
      { id: "M4-Q9", question: "You publish an article in January. A lead from that article closes in September. What happens?", options: ["The lead is credited to whoever closed it in September", "The lead is credited to the marketing team who assigned the topic", "The sourcing and buyer credit follow the publishing analyst's official names from January", "The commission is split evenly across the firm"], correctIndex: 2, explanation: "Attribution is permanent — the publishing analyst's official names carries through to the closing, even nine months later." },
      { id: "M4-Q10", question: "What is the correct action when the AI produces an article with exclamation marks and the word 'amazing'?", options: ["Publish as-is — those are stylistic choices", "Publish only on Reddit — the strictest platform is Medium", "Rewrite the offending sentences before the article ships", "Return it to the AI for a second draft with no further review"], correctIndex: 2, explanation: "You are the publisher — anything that would not pass in front of a family office CIO is rewritten before it ships." },
      { id: "M4-Q11", question: "How is an investor enquiry from a Medium article correctly logged?", options: ["In your personal spreadsheet", "In the CRM with source = Medium and your official names", "By emailing the Marketing team", "By adding them to a WhatsApp group"], correctIndex: 1, explanation: "Every enquiry is logged in the CRM with the source platform and the analyst's official names — otherwise it cannot be traced to you." },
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
        illustration: `<div style="padding:28px;background:#F8F7F4;border:1px solid #E5E2DC;font-family:'Helvetica Neue',system-ui,sans-serif">
  <div style="font-size:11px;letter-spacing:0.2em;text-transform:uppercase;color:#8B7355;margin-bottom:16px">PICK THE TARGET — ONE BUILDING AT A TIME</div>
  <div style="display:flex;align-items:flex-end;gap:14px;height:130px;max-width:520px;margin:0 auto;padding:0 10px">
    <div style="flex:1;background:#E5E2DC;height:80px;position:relative"><div style="position:absolute;bottom:-22px;left:0;right:0;text-align:center;font-size:10px;color:#5A5A5A">Upper Hill</div></div>
    <div style="flex:1;background:#17251D;height:120px;outline:2px solid #C9A87C;outline-offset:3px;position:relative"><div style="position:absolute;top:-20px;left:0;right:0;text-align:center;font-size:10px;color:#8B7355;letter-spacing:0.1em">TARGET</div><div style="position:absolute;bottom:-22px;left:0;right:0;text-align:center;font-size:10px;color:#5A5A5A">Westlands</div></div>
    <div style="flex:1;background:#E5E2DC;height:64px;position:relative"><div style="position:absolute;bottom:-22px;left:0;right:0;text-align:center;font-size:10px;color:#5A5A5A">Gigiri</div></div>
    <div style="flex:1;background:#E5E2DC;height:95px;position:relative"><div style="position:absolute;bottom:-22px;left:0;right:0;text-align:center;font-size:10px;color:#5A5A5A">Karen</div></div>
  </div>
  <div style="height:22px"></div>
  <div style="font-size:11px;color:#5A5A5A;font-style:italic;text-align:center;margin-top:8px">Note the name, the location and the apparent owner or manager before you call.</div>
</div>`,
      },
      {
        stepNumber: 2,
        title: "Call the owner with the opener",
        description:
          "You are not asking if it is for sale — you are asking whether they have considered it. Use the script card: introduce Murivest, name the building, then ask whether a sale has been considered in the near to medium term.",
        illustration: `<div style="padding:28px;background:#F8F7F4;border:1px solid #E5E2DC;font-family:'Helvetica Neue',system-ui,sans-serif">
  <div style="font-size:11px;letter-spacing:0.2em;text-transform:uppercase;color:#8B7355;margin-bottom:16px">THE OWNER CALL — SCRIPT CARD</div>
  <div style="background:#FFFFFF;border:1px solid #E5E2DC;padding:20px 26px;max-width:500px;margin:0 auto">
    <div style="display:flex;gap:12px;align-items:baseline;padding:10px 0;border-bottom:1px solid #E5E2DC"><span style="font-family:Georgia,serif;font-size:14px;color:#C9A87C;min-width:26px">01</span><span style="font-size:12px;color:#17251D"><b>Introduce</b> — "Good morning, my name is [Name] from Murivest Group Ltd…"</span></div>
    <div style="display:flex;gap:12px;align-items:baseline;padding:10px 0;border-bottom:1px solid #E5E2DC"><span style="font-family:Georgia,serif;font-size:14px;color:#C9A87C;min-width:26px">02</span><span style="font-size:12px;color:#17251D"><b>Name the building</b> — "[Building Name] in [Location] matches what our clients are seeking…"</span></div>
    <div style="display:flex;gap:12px;align-items:baseline;padding:10px 0"><span style="font-family:Georgia,serif;font-size:14px;color:#C9A87C;min-width:26px">03</span><span style="font-size:12px;color:#17251D"><b>Ask about consideration</b> — "Has there been any consideration of a sale in the near to medium term?"</span></div>
  </div>
  <div style="font-size:11px;color:#5A5A5A;font-style:italic;text-align:center;margin-top:16px">You are not asking if it is for sale — you are asking whether they have considered it.</div>
</div>`,
      },
      {
        stepNumber: 3,
        title: "Log the seller contact",
        description:
          "Every seller contact is logged the same day: name, phone and email, property name, address and asset type, motivation, asking price or POA, exclusivity status and the next follow-up date.",
        imageUrl: "/training/screens/m5-seller-record.png",
        imageAltText: "The seller record form: contact, property, motivation, exclusivity and next follow-up fields.",
      },
      {
        stepNumber: 4,
        title: "Scan the market channels",
        description:
          "Daily discipline: Jiji and BuyRentKenya for new commercial listings, Knight Frank and Pam Golding portals, LinkedIn for developers and fund managers, and physical canvassing of target suburbs noting For Sale and To Let boards.",
        videoUrl: "/training/videos/m5-jiji-scan.mp4",
        videoCaption:
          "Watch the daily Jiji and portal scan: how to spot new commercial listings and log them.",
        illustration: `<div style="padding:24px;background:#F8F7F4;border:1px solid #E5E2DC;font-family:'Helvetica Neue',system-ui,sans-serif">
  <div style="font-size:11px;letter-spacing:0.2em;text-transform:uppercase;color:#8B7355;margin-bottom:14px">THE DAILY SCAN — FOUR CHANNELS</div>
  <div style="display:flex;gap:10px;max-width:560px;margin:0 auto">
    <div style="flex:1;background:#FFFFFF;border:1px solid #E5E2DC;padding:12px;text-align:center"><div style="font-family:Georgia,serif;font-size:12px;color:#17251D">Jiji</div><div style="font-size:9px;color:#5A5A5A;margin-top:4px">commercial property for sale Nairobi</div></div>
    <div style="flex:1;background:#FFFFFF;border:1px solid #E5E2DC;padding:12px;text-align:center"><div style="font-family:Georgia,serif;font-size:12px;color:#17251D">Portals</div><div style="font-size:9px;color:#5A5A5A;margin-top:4px">BuyRentKenya · Knight Frank · Pam Golding</div></div>
    <div style="flex:1;background:#FFFFFF;border:1px solid #E5E2DC;padding:12px;text-align:center"><div style="font-family:Georgia,serif;font-size:12px;color:#17251D">LinkedIn</div><div style="font-size:9px;color:#5A5A5A;margin-top:4px">developers &amp; fund managers</div></div>
    <div style="flex:1;background:#FFFFFF;border:1px solid #E5E2DC;padding:12px;text-align:center"><div style="font-family:Georgia,serif;font-size:12px;color:#17251D">Canvassing</div><div style="font-size:9px;color:#5A5A5A;margin-top:4px">For Sale / To Let boards</div></div>
  </div>
  <div style="font-size:11px;color:#5A5A5A;font-style:italic;text-align:center;margin-top:14px">Daily discipline — new listings and boards are logged the day they appear.</div>
</div>`,
      },
      {
        stepNumber: 5,
        title: "Qualify the investor",
        description:
          "Five questions in every first conversation: target investment size; income now or capital growth; capital available or debt financing; prior Kenyan commercial property experience; and whether they are the final decision-maker.",
        videoUrl: "/training/videos/m5-qualification-call.mp4",
        videoCaption:
          "Watch a recorded qualification call using the five-question framework.",
        illustration: `<div style="padding:24px;background:#F8F7F4;border:1px solid #E5E2DC;font-family:'Helvetica Neue',system-ui,sans-serif">
  <div style="font-size:11px;letter-spacing:0.2em;text-transform:uppercase;color:#8B7355;margin-bottom:14px">THE FIVE QUALIFICATION QUESTIONS</div>
  <div style="background:#FFFFFF;border:1px solid #E5E2DC;padding:14px 22px;max-width:480px;margin:0 auto">
    <div style="display:flex;gap:10px;align-items:baseline;padding:6px 0"><span style="font-family:Georgia,serif;font-size:13px;color:#C9A87C">1</span><span style="font-size:12px;color:#17251D">Target investment size?</span></div>
    <div style="display:flex;gap:10px;align-items:baseline;padding:6px 0"><span style="font-family:Georgia,serif;font-size:13px;color:#C9A87C">2</span><span style="font-size:12px;color:#17251D">Income now or capital growth?</span></div>
    <div style="display:flex;gap:10px;align-items:baseline;padding:6px 0"><span style="font-family:Georgia,serif;font-size:13px;color:#C9A87C">3</span><span style="font-size:12px;color:#17251D">Capital available or debt financing?</span></div>
    <div style="display:flex;gap:10px;align-items:baseline;padding:6px 0"><span style="font-family:Georgia,serif;font-size:13px;color:#C9A87C">4</span><span style="font-size:12px;color:#17251D">Prior Kenyan commercial property experience?</span></div>
    <div style="display:flex;gap:10px;align-items:baseline;padding:6px 0"><span style="font-family:Georgia,serif;font-size:13px;color:#C9A87C">5</span><span style="font-size:12px;color:#17251D">Are you the final decision-maker?</span></div>
  </div>
  <div style="font-size:11px;color:#5A5A5A;font-style:italic;text-align:center;margin-top:14px">Five questions, every first conversation — then score Hot, Warm or Cold.</div>
</div>`,
      },
      {
        stepNumber: 6,
        title: "Enter every contact in the CRM",
        description:
          "Verifiable output. Every investor — buyer or not — gets a full entry: profile, budget, asset preference, financing status, KYC status and relationship strength. The database is a firm asset, and every name you add compounds your own book.",
        imageUrl: "/training/screens/m5-investor-record.png",
        imageAltText: "The investor profile form: budget, asset preference, financing, KYC status and relationship strength.",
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
        illustration: `<div style="padding:28px;background:#F8F7F4;border:1px solid #E5E2DC;font-family:'Helvetica Neue',system-ui,sans-serif">
  <div style="font-size:11px;letter-spacing:0.2em;text-transform:uppercase;color:#8B7355;margin-bottom:16px">CRM — MATCH THE INVESTOR TO THE ASSET</div>
  <div style="background:#FFFFFF;border:1px solid #E5E2DC;max-width:520px;margin:0 auto">
    <div style="display:flex;background:#17251D;color:#C9A87C;font-size:9px;letter-spacing:0.12em;text-transform:uppercase;padding:8px 14px"><span style="flex:1">Investor</span><span style="flex:1">Profile</span><span style="flex:0.7">Strength</span></div>
    <div style="display:flex;align-items:center;padding:10px 14px;border-bottom:1px solid #E5E2DC;font-size:12px;color:#17251D"><span style="flex:1">UK family office</span><span style="flex:1;color:#5A5A5A;font-size:11px">USD 3–5M · income</span><span style="flex:0.7"><span style="font-size:9px;padding:3px 8px;background:#17251D;color:#F8F7F4">HOT</span></span></div>
    <div style="display:flex;align-items:center;padding:10px 14px;background:#FBF7EE;border-left:3px solid #C9A87C;font-size:12px;color:#17251D"><span style="flex:1;font-family:Georgia,serif">Diaspora investor</span><span style="flex:1;color:#5A5A5A;font-size:11px">KES 100M+ · yield</span><span style="flex:0.7"><span style="font-size:9px;padding:3px 8px;background:#8B7355;color:#F8F7F4">WARM</span></span></div>
    <div style="display:flex;align-items:center;padding:10px 14px;font-size:12px;color:#17251D"><span style="flex:1">Regional fund</span><span style="flex:1;color:#5A5A5A;font-size:11px">Portfolio-grade · growth</span><span style="flex:0.7"><span style="font-size:9px;padding:3px 8px;background:#E5E2DC;color:#5A5A5A">COLD</span></span></div>
  </div>
  <div style="font-size:11px;color:#5A5A5A;font-style:italic;text-align:center;margin-top:16px">Region, ticket size, yield preference — never a generic email to an unqualified list.</div>
</div>`,
      },
      {
        stepNumber: 2,
        title: "Draft the four-element email",
        description:
          "Subject line: specific and data-driven. Opening line: a real hook, never 'I hope this email finds you well'. The offer: two to three sentences with the key financials and why it fits them. The ask: one low-commitment step.",
        illustration: `<div style="padding:28px;background:#F8F7F4;border:1px solid #E5E2DC;font-family:'Helvetica Neue',system-ui,sans-serif">
  <div style="font-size:11px;letter-spacing:0.2em;text-transform:uppercase;color:#8B7355;margin-bottom:16px">THE FOUR ELEMENTS</div>
  <div style="max-width:540px;margin:0 auto">
    <div style="background:#FFFFFF;border:1px solid #E5E2DC;padding:12px 16px;margin-bottom:8px"><div style="font-size:9px;letter-spacing:0.14em;text-transform:uppercase;color:#8B7355;margin-bottom:4px">1 · SUBJECT</div><div style="font-family:Georgia,serif;font-size:13px;color:#17251D">Grade A Office Building — Nairobi CBD — 10% Yield — KES 450M</div></div>
    <div style="background:#FFFFFF;border:1px solid #E5E2DC;padding:12px 16px;margin-bottom:8px"><div style="font-size:9px;letter-spacing:0.14em;text-transform:uppercase;color:#8B7355;margin-bottom:4px">2 · HOOK</div><div style="font-size:12px;color:#17251D">A specific, relevant reference — their market, their event, their mandate focus.</div></div>
    <div style="background:#FFFFFF;border:1px solid #E5E2DC;padding:12px 16px;margin-bottom:8px"><div style="font-size:9px;letter-spacing:0.14em;text-transform:uppercase;color:#8B7355;margin-bottom:4px">3 · OFFER</div><div style="font-size:12px;color:#17251D">Two to three sentences: the asset, the key financials, why it fits them.</div></div>
    <div style="background:#17251D;border:1px solid #17251D;padding:12px 16px"><div style="font-size:9px;letter-spacing:0.14em;text-transform:uppercase;color:#C9A87C;margin-bottom:4px">4 · ASK</div><div style="font-size:12px;color:#F8F7F4">One low-commitment step — "Would the executive summary be useful?"</div></div>
  </div>
  <div style="font-size:11px;color:#5A5A5A;font-style:italic;text-align:center;margin-top:16px">Never "I hope this email finds you well". Never "would you like to buy this?".</div>
</div>`,
      },
      {
        stepNumber: 3,
        title: "Send on Day 1",
        description:
          "Send in the investor's morning, not yours. A London principal reads at 9 AM London time. The email reaches their inbox with the asset's yield and price in the subject line.",
        illustration: `<div style="padding:28px;background:#F8F7F4;border:1px solid #E5E2DC;font-family:'Helvetica Neue',system-ui,sans-serif">
  <div style="font-size:11px;letter-spacing:0.2em;text-transform:uppercase;color:#8B7355;margin-bottom:18px">SEND IN THEIR MORNING — NOT YOURS</div>
  <div style="display:flex;align-items:center;justify-content:center;gap:18px">
    <div style="background:#17251D;padding:18px 26px;text-align:center"><div style="font-family:Georgia,serif;font-size:26px;color:#F8F7F4">09:00</div><div style="font-size:9px;letter-spacing:0.15em;text-transform:uppercase;color:#C9A87C;margin-top:6px">London</div></div>
    <div style="font-family:Georgia,serif;font-size:18px;color:#8B7355;font-style:italic">=</div>
    <div style="background:#FFFFFF;border:1px solid #E5E2DC;padding:18px 26px;text-align:center"><div style="font-family:Georgia,serif;font-size:26px;color:#17251D">12:00</div><div style="font-size:9px;letter-spacing:0.15em;text-transform:uppercase;color:#5A5A5A;margin-top:6px">Nairobi</div></div>
  </div>
  <div style="font-size:11px;color:#5A5A5A;font-style:italic;text-align:center;margin-top:18px">The email lands at the top of their inbox — yield and price in the subject line.</div>
</div>`,
      },
      {
        stepNumber: 4,
        title: "Run the four-touch cadence",
        description:
          "Day 1 cold email · Day 4 follow-up email · Day 9 LinkedIn message on a different channel · Day 14 final email closing the file. Four touches, then the record is marked and kept for future briefs.",
        illustration: `<div style="padding:28px;background:#F8F7F4;border:1px solid #E5E2DC;font-family:'Helvetica Neue',system-ui,sans-serif">
  <div style="font-size:11px;letter-spacing:0.2em;text-transform:uppercase;color:#8B7355;margin-bottom:22px">THE FOUR-TOUCH CADENCE</div>
  <div style="position:relative;max-width:560px;margin:0 auto;padding:0 6px">
    <div style="position:absolute;top:9px;left:6px;right:6px;height:1px;background:#C9A87C"></div>
    <div style="display:flex;justify-content:space-between;position:relative">
      <div style="width:24%;text-align:center"><div style="width:18px;height:18px;border-radius:50%;background:#17251D;margin:0 auto"></div><div style="font-family:Georgia,serif;font-size:15px;color:#17251D;margin-top:10px">Day 1</div><div style="font-size:10px;color:#5A5A5A;margin-top:3px">Cold email</div></div>
      <div style="width:24%;text-align:center"><div style="width:18px;height:18px;border-radius:50%;background:#17251D;margin:0 auto"></div><div style="font-family:Georgia,serif;font-size:15px;color:#17251D;margin-top:10px">Day 4</div><div style="font-size:10px;color:#5A5A5A;margin-top:3px">Follow-up email</div></div>
      <div style="width:24%;text-align:center"><div style="width:18px;height:18px;border-radius:50%;background:#8B7355;margin:0 auto"></div><div style="font-family:Georgia,serif;font-size:15px;color:#17251D;margin-top:10px">Day 9</div><div style="font-size:10px;color:#5A5A5A;margin-top:3px">LinkedIn message</div></div>
      <div style="width:24%;text-align:center"><div style="width:18px;height:18px;border-radius:50%;background:#C9A87C;margin:0 auto"></div><div style="font-family:Georgia,serif;font-size:15px;color:#17251D;margin-top:10px">Day 14</div><div style="font-size:10px;color:#5A5A5A;margin-top:3px">File-closing email</div></div>
    </div>
  </div>
  <div style="font-size:11px;color:#5A5A5A;font-style:italic;text-align:center;margin-top:20px">Four touches on two channels — then the file is marked and kept for future briefs.</div>
</div>`,
      },
      {
        stepNumber: 5,
        title: "Log every touch",
        description:
          "Verifiable output. Every touch is logged with the follow-up count. After four touches without a reply, mark No Response and keep the investor in the system for future briefs — the file is closed, not the relationship.",
        illustration: `<div style="padding:28px;background:#F8F7F4;border:1px solid #E5E2DC;font-family:'Helvetica Neue',system-ui,sans-serif">
  <div style="font-size:11px;letter-spacing:0.2em;text-transform:uppercase;color:#8B7355;margin-bottom:16px">CONTACT TIMELINE — EVERY TOUCH LOGGED</div>
  <div style="background:#FFFFFF;border:1px solid #E5E2DC;padding:8px 22px;max-width:500px;margin:0 auto">
    <div style="display:flex;justify-content:space-between;padding:9px 0;border-bottom:1px solid #E5E2DC;font-size:12px;color:#17251D"><span>Day 1 · Email sent</span><span style="font-size:10px;color:#5A5A5A">Follow-up 0</span></div>
    <div style="display:flex;justify-content:space-between;padding:9px 0;border-bottom:1px solid #E5E2DC;font-size:12px;color:#17251D"><span>Day 4 · Follow-up sent</span><span style="font-size:10px;color:#5A5A5A">Follow-up 1</span></div>
    <div style="display:flex;justify-content:space-between;padding:9px 0;border-bottom:1px solid #E5E2DC;font-size:12px;color:#17251D"><span>Day 9 · LinkedIn message</span><span style="font-size:10px;color:#5A5A5A">Follow-up 2</span></div>
    <div style="display:flex;justify-content:space-between;padding:9px 0;border-bottom:1px solid #E5E2DC;font-size:12px;color:#17251D"><span>Day 14 · File-closing email</span><span style="font-size:10px;color:#5A5A5A">Follow-up 3</span></div>
    <div style="display:flex;justify-content:space-between;align-items:center;padding:10px 0"><span style="font-size:12px;color:#17251D">Status</span><span style="font-size:10px;letter-spacing:0.12em;padding:4px 12px;background:#E5E2DC;color:#5A5A5A">NO RESPONSE — KEPT FOR FUTURE BRIEFS</span></div>
  </div>
  <div style="font-size:11px;color:#5A5A5A;font-style:italic;text-align:center;margin-top:16px">The file is closed, not the relationship.</div>
</div>`,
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
        illustration: `<div style="padding:28px;background:#F8F7F4;border:1px solid #E5E2DC;font-family:'Helvetica Neue',system-ui,sans-serif">
  <div style="font-size:11px;letter-spacing:0.2em;text-transform:uppercase;color:#8B7355;margin-bottom:16px">THE SEVENTEEN ZONES — PLUS THE ARCHIVE</div>
  <div style="display:grid;grid-template-columns:1fr 1fr;gap:4px 18px;max-width:560px;margin:0 auto;font-size:11px">
    <div style="padding:4px 0;color:#17251D"><span style="font-family:Georgia,serif;color:#C9A87C">00</span> GROUP_STRUCTURE</div>
    <div style="padding:4px 0;color:#17251D"><span style="font-family:Georgia,serif;color:#C9A87C">10</span> RESEARCH_AND_INTELLIGENCE</div>
    <div style="padding:4px 0;color:#17251D"><span style="font-family:Georgia,serif;color:#C9A87C">01</span> EXECUTIVE_COMMAND</div>
    <div style="padding:4px 0;color:#17251D"><span style="font-family:Georgia,serif;color:#C9A87C">11</span> BRAND_AND_MARKETING</div>
    <div style="padding:4px 0;color:#17251D"><span style="font-family:Georgia,serif;color:#C9A87C">02</span> STRATEGY_AND_GROWTH</div>
    <div style="padding:4px 0;color:#17251D"><span style="font-family:Georgia,serif;color:#C9A87C">12</span> SERVICES_AND_PRODUCTS</div>
    <div style="padding:4px 0;background:#17251D;color:#F8F7F4"><span style="font-family:Georgia,serif;color:#C9A87C">03</span> DEALS_AND_TRANSACTIONS</div>
    <div style="padding:4px 0;color:#17251D"><span style="font-family:Georgia,serif;color:#C9A87C">13</span> TALENT_AND_LEADERSHIP</div>
    <div style="padding:4px 0;color:#17251D"><span style="font-family:Georgia,serif;color:#C9A87C">04</span> CLIENTS_AND_CRM</div>
    <div style="padding:4px 0;color:#17251D"><span style="font-family:Georgia,serif;color:#C9A87C">14</span> SYSTEMS_AND_TECHNOLOGY</div>
    <div style="padding:4px 0;color:#17251D"><span style="font-family:Georgia,serif;color:#C9A87C">05</span> PARTNERS_AND_INTERMEDIARIES</div>
    <div style="padding:4px 0;color:#17251D"><span style="font-family:Georgia,serif;color:#C9A87C">15</span> MURIVEST_ELEARNING</div>
    <div style="padding:4px 0;color:#17251D"><span style="font-family:Georgia,serif;color:#C9A87C">06</span> PROPERTY_MANAGEMENT_AND_AUM</div>
    <div style="padding:4px 0;color:#17251D"><span style="font-family:Georgia,serif;color:#C9A87C">16</span> KEY_DOCUMENTS_AND_TEMPLATES</div>
    <div style="padding:4px 0;color:#17251D"><span style="font-family:Georgia,serif;color:#C9A87C">07</span> LEGAL_AND_COMPLIANCE</div>
    <div style="padding:4px 0;color:#5A5A5A"><span style="font-family:Georgia,serif;color:#C9A87C">99</span> ARCHIVE — never deleted</div>
    <div style="padding:4px 0;color:#17251D"><span style="font-family:Georgia,serif;color:#C9A87C">08</span> FINANCE_AND_ACCOUNTING</div>
    <div style="padding:4px 0;color:#17251D"><span style="font-family:Georgia,serif;color:#C9A87C">09</span> OPERATIONS</div>
  </div>
  <div style="font-size:11px;color:#5A5A5A;font-style:italic;text-align:center;margin-top:16px">The numbering is the filing system — learn it once, navigate it forever.</div>
</div>`,
      },
      {
        stepNumber: 2,
        title: "Navigate to the deals zone",
        description:
          "03_DEALS_AND_TRANSACTIONS is your home territory: the pipeline register, the master mandates index, active negotiations with one folder per deal, closed and lost deals, business cases and the LOI master register.",
        illustration: `<div style="padding:28px;background:#F8F7F4;border:1px solid #E5E2DC;font-family:'Helvetica Neue',system-ui,sans-serif">
  <div style="font-size:11px;letter-spacing:0.2em;text-transform:uppercase;color:#8B7355;margin-bottom:16px">INSIDE 03_DEALS_AND_TRANSACTIONS</div>
  <div style="background:#FFFFFF;border:1px solid #E5E2DC;padding:12px 18px;max-width:500px;margin:0 auto;font-size:12px">
    <div style="font-family:Georgia,serif;color:#17251D;padding:6px 0">03_DEALS_AND_TRANSACTIONS /</div>
    <div style="color:#5A5A5A;padding:4px 0 4px 22px">Pipeline register</div>
    <div style="color:#5A5A5A;padding:4px 0 4px 22px">Master mandates index</div>
    <div style="color:#5A5A5A;padding:4px 0 4px 22px">Active negotiations /</div>
    <div style="background:#17251D;color:#F8F7F4;margin:4px 0 4px 40px;padding:6px 12px;font-family:Georgia,serif">MANDATE_2026-014_UCHUMI_HOUSE <span style="color:#C9A87C;font-size:10px">← one folder per deal</span></div>
    <div style="color:#5A5A5A;padding:4px 0 4px 40px">Mandate_2026-011_WESTLANDS_TOWER</div>
    <div style="color:#5A5A5A;padding:4px 0 4px 22px">Closed and lost deals · Business cases · LOI master register</div>
  </div>
  <div style="font-size:11px;color:#5A5A5A;font-style:italic;text-align:center;margin-top:16px">Your home territory — one folder per deal, every deal.</div>
</div>`,
        imageUrl: "/training/screens/m7-deals-zone.png",
        imageAltText: "The deals zone in the file system with one mandate folder highlighted.",
      },
      {
        stepNumber: 3,
        title: "Open the mandate folder skeleton",
        description:
          "Every mandate folder follows the same eleven sections: Executive Summary, Mandate and Authority, Property Information, Financials, Marketing and Materials, Photos and Media, Due Diligence, Buyer Engagement, Offers and Negotiation, Transaction Execution, Post-Closing.",
        illustration: `<div style="padding:28px;background:#F8F7F4;border:1px solid #E5E2DC;font-family:'Helvetica Neue',system-ui,sans-serif">
  <div style="font-size:11px;letter-spacing:0.2em;text-transform:uppercase;color:#8B7355;margin-bottom:16px">THE ELEVEN-SECTION SKELETON — EVERY MANDATE, EVERY TIME</div>
  <div style="display:grid;grid-template-columns:1fr 1fr;gap:3px 18px;max-width:560px;margin:0 auto;font-size:11px">
    <div style="padding:5px 0;border-bottom:1px solid #E5E2DC;color:#17251D"><span style="font-family:Georgia,serif;color:#C9A87C">01</span> Executive Summary</div>
    <div style="padding:5px 0;border-bottom:1px solid #E5E2DC;color:#17251D"><span style="font-family:Georgia,serif;color:#C9A87C">07</span> Due Diligence</div>
    <div style="padding:5px 0;border-bottom:1px solid #E5E2DC;color:#17251D"><span style="font-family:Georgia,serif;color:#C9A87C">02</span> Mandate and Authority</div>
    <div style="padding:5px 0;border-bottom:1px solid #E5E2DC;color:#17251D"><span style="font-family:Georgia,serif;color:#C9A87C">08</span> Buyer Engagement</div>
    <div style="padding:5px 0;border-bottom:1px solid #E5E2DC;color:#17251D"><span style="font-family:Georgia,serif;color:#C9A87C">03</span> Property Information</div>
    <div style="padding:5px 0;border-bottom:1px solid #E5E2DC;color:#17251D"><span style="font-family:Georgia,serif;color:#C9A87C">09</span> Offers and Negotiation</div>
    <div style="padding:5px 0;border-bottom:1px solid #E5E2DC;color:#17251D"><span style="font-family:Georgia,serif;color:#C9A87C">04</span> Financials</div>
    <div style="padding:5px 0;border-bottom:1px solid #E5E2DC;color:#17251D"><span style="font-family:Georgia,serif;color:#C9A87C">10</span> Transaction Execution</div>
    <div style="padding:5px 0;border-bottom:1px solid #E5E2DC;color:#17251D"><span style="font-family:Georgia,serif;color:#C9A87C">05</span> Marketing and Materials</div>
    <div style="padding:5px 0;border-bottom:1px solid #E5E2DC;color:#17251D"><span style="font-family:Georgia,serif;color:#C9A87C">11</span> Post-Closing</div>
    <div style="padding:5px 0;color:#17251D"><span style="font-family:Georgia,serif;color:#C9A87C">06</span> Photos and Media</div>
    <div style="padding:5px 0;color:#8B7355;font-size:10px">Same structure on every deal — without asking.</div>
  </div>
  <div style="font-size:11px;color:#5A5A5A;font-style:italic;text-align:center;margin-top:16px">Marketing assets in 05, photos in 06, enquiry logs in 08 — always.</div>
</div>`,
      },
      {
        stepNumber: 4,
        title: "File the task evidence",
        description:
          "When you complete a task — publish an article, publish a property — the evidence goes into the correct section of the correct folder the same day. Discipline in filing is discipline in dealmaking.",
        videoUrl: "/training/videos/m7-file-evidence.mp4",
        videoCaption:
          "Watch how to file article, property and enquiry evidence in the correct section of the correct folder.",
        illustration: `<div style="padding:24px;background:#F8F7F4;border:1px solid #E5E2DC;font-family:'Helvetica Neue',system-ui,sans-serif">
  <div style="font-size:11px;letter-spacing:0.2em;text-transform:uppercase;color:#8B7355;margin-bottom:14px">WHERE THE EVIDENCE GOES — SAME DAY</div>
  <div style="max-width:520px;margin:0 auto;font-size:12px">
    <div style="display:flex;justify-content:space-between;background:#FFFFFF;border:1px solid #E5E2DC;padding:10px 14px;margin-bottom:6px"><span style="color:#17251D">Article links</span><span style="color:#8B7355;font-family:Georgia,serif">→ 11_BRAND_AND_MARKETING</span></div>
    <div style="display:flex;justify-content:space-between;background:#FFFFFF;border:1px solid #E5E2DC;padding:10px 14px;margin-bottom:6px"><span style="color:#17251D">Property files</span><span style="color:#8B7355;font-family:Georgia,serif">→ Mandate sections 05 / 06</span></div>
    <div style="display:flex;justify-content:space-between;background:#FFFFFF;border:1px solid #E5E2DC;padding:10px 14px"><span style="color:#17251D">Enquiry logs</span><span style="color:#8B7355;font-family:Georgia,serif">→ 04_CLIENTS_AND_CRM</span></div>
  </div>
  <div style="font-size:11px;color:#5A5A5A;font-style:italic;text-align:center;margin-top:14px">If it is not filed, it did not happen — and if it did not happen, it does not earn.</div>
</div>`,
      },
      {
        stepNumber: 5,
        title: "Pull article data from research",
        description:
          "10_RESEARCH_AND_INTELLIGENCE holds the Nairobi Yield Report, market research and competitor intelligence. This is where the data points in your articles come from — never invent a number.",
        illustration: `<div style="padding:28px;background:#F8F7F4;border:1px solid #E5E2DC;font-family:'Helvetica Neue',system-ui,sans-serif">
  <div style="font-size:11px;letter-spacing:0.2em;text-transform:uppercase;color:#8B7355;margin-bottom:16px">10_RESEARCH_AND_INTELLIGENCE — YOUR DATA SOURCE</div>
  <div style="background:#FFFFFF;border:1px solid #E5E2DC;padding:20px 26px;max-width:500px;margin:0 auto">
    <div style="font-family:Georgia,serif;font-size:13px;color:#17251D;margin-bottom:12px">Nairobi Yield Report — Q4 extract</div>
    <div style="display:flex;justify-content:space-between;align-items:center;padding:7px 0;border-bottom:1px solid #E5E2DC;font-size:12px;color:#17251D"><span>Westlands Grade A office yield</span><span style="border:1.5px solid #C9A87C;border-radius:50%;padding:2px 8px;font-family:Georgia,serif">7.2%</span></div>
    <div style="display:flex;justify-content:space-between;align-items:center;padding:7px 0;border-bottom:1px solid #E5E2DC;font-size:12px;color:#17251D"><span>Upper Hill prime rent / sq ft</span><span style="border:1.5px solid #C9A87C;border-radius:50%;padding:2px 8px;font-family:Georgia,serif">KES 94</span></div>
    <div style="display:flex;justify-content:space-between;align-items:center;padding:7px 0;font-size:12px;color:#17251D"><span>CBD vacancy trend</span><span style="border:1.5px solid #C9A87C;border-radius:50%;padding:2px 8px;font-family:Georgia,serif">↓ 1.4 pts</span></div>
  </div>
  <div style="font-size:11px;color:#5A5A5A;font-style:italic;text-align:center;margin-top:16px">Every data point in your articles comes from here — never invent a number.</div>
</div>`,
      },
      {
        stepNumber: 6,
        title: "Submit the weekly report",
        description:
          "Verifiable output. File the structured weekly report in 09_OPERATIONS every Friday by 17:00 — pipeline summary, buyer and seller activity, outreach numbers, KPI status, blockers, next week's priorities, plus the publishing annex.",
        videoUrl: "/training/videos/m7-weekly-report.mp4",
        videoCaption:
          "Watch how to submit the weekly report from inside 09_OPERATIONS.",
        imageUrl: "/training/screens/m7-weekly-report.png",
        imageAltText: "The weekly report filed inside the 09_OPERATIONS zone with timestamp.",
      },
      {
        stepNumber: 7,
        title: "Operations: sign in",
        description:
          "Navigate to operations.murivest.com. Enter your company email and password. If two-factor authentication is enabled, complete the code step. You land on the dashboard.",
        imageUrl: "/training/screens/operations-signin.png",
        imageAltText: "The operations.murivest.com sign-in page with company email and password fields.",
      },
      {
        stepNumber: 8,
        title: "Operations: read the dashboard",
        description:
          "The dashboard shows your KPIs, recent activity, your current rank progress, and quick actions. The sidebar on the left is your permanent map — sixteen zones mirroring the Master Folder.",
        illustration: `<div style="padding:28px;background:#F8F7F4;border:1px solid #E5E2DC;font-family:'Helvetica Neue',system-ui,sans-serif">
  <div style="font-size:11px;letter-spacing:0.2em;text-transform:uppercase;color:#8B7355;margin-bottom:16px">THE DASHBOARD — SIDEBAR IS YOUR MAP</div>
  <div style="display:flex;gap:12px;max-width:560px;margin:0 auto">
    <div style="width:170px;background:#17251D;padding:14px 14px">
      <div style="font-family:Georgia,serif;font-size:11px;letter-spacing:0.16em;color:#C9A87C;margin-bottom:10px">OPERATIONS</div>
      <div style="font-size:9px;color:#F8F7F4;line-height:2">Dashboard · Deals · Clients · Content · Research · Finance · Operations · Reports</div>
    </div>
    <div style="flex:1;display:grid;grid-template-columns:1fr 1fr;gap:8px">
      <div style="background:#FFFFFF;border:1px solid #E5E2DC;padding:12px"><div style="font-size:8px;letter-spacing:0.12em;text-transform:uppercase;color:#5A5A5A;margin-bottom:5px">THIS WEEK'S KPIs</div><div style="font-family:Georgia,serif;font-size:15px;color:#17251D">On track</div></div>
      <div style="background:#FFFFFF;border:1px solid #E5E2DC;padding:12px"><div style="font-size:8px;letter-spacing:0.12em;text-transform:uppercase;color:#5A5A5A;margin-bottom:5px">RANK PROGRESS</div><div style="font-family:Georgia,serif;font-size:15px;color:#17251D">Rank 1 → 2</div></div>
      <div style="background:#FFFFFF;border:1px solid #E5E2DC;padding:12px"><div style="font-size:8px;letter-spacing:0.12em;text-transform:uppercase;color:#5A5A5A;margin-bottom:5px">RECENT ACTIVITY</div><div style="font-family:Georgia,serif;font-size:12px;color:#17251D">Today's log</div></div>
      <div style="background:#17251D;border:1px solid #17251D;padding:12px"><div style="font-size:8px;letter-spacing:0.12em;text-transform:uppercase;color:#C9A87C;margin-bottom:5px">QUICK ACTIONS</div><div style="font-family:Georgia,serif;font-size:12px;color:#F8F7F4">Log Activity</div></div>
    </div>
  </div>
  <div style="font-size:11px;color:#5A5A5A;font-style:italic;text-align:center;margin-top:16px">Sixteen zones in the sidebar — the same architecture as the Master Folder.</div>
</div>`,
        imageUrl: "/training/screens/m7-dashboard.png",
        imageAltText: "The live Operations dashboard with KPI cards, rank progress and the zone sidebar.",
      },
      {
        stepNumber: 9,
        title: "Operations: log your daily activity",
        description:
          "Click 'Log Activity' from the dashboard or sidebar. Three fields: what you did, which deal or contact it relates to, and how long it took. Submit before end of day.",
        illustration: `<div style="padding:28px;background:#F8F7F4;border:1px solid #E5E2DC;font-family:'Helvetica Neue',system-ui,sans-serif">
  <div style="font-size:11px;letter-spacing:0.2em;text-transform:uppercase;color:#8B7355;margin-bottom:16px">LOG ACTIVITY — THREE FIELDS, BEFORE END OF DAY</div>
  <div style="background:#FFFFFF;border:1px solid #E5E2DC;padding:18px 24px;max-width:460px;margin:0 auto">
    <div style="margin-bottom:12px"><div style="font-size:9px;letter-spacing:0.14em;text-transform:uppercase;color:#8B7355;margin-bottom:5px">WHAT YOU DID</div><div style="border:1px solid #E5E2DC;padding:8px 10px;font-size:11px;color:#5A5A5A">e.g. Qualified investor call — diaspora buyer</div></div>
    <div style="margin-bottom:12px"><div style="font-size:9px;letter-spacing:0.14em;text-transform:uppercase;color:#8B7355;margin-bottom:5px">RELATED DEAL OR CONTACT</div><div style="border:1px solid #E5E2DC;padding:8px 10px;font-size:11px;color:#5A5A5A">CRM record or deal reference</div></div>
    <div style="margin-bottom:14px"><div style="font-size:9px;letter-spacing:0.14em;text-transform:uppercase;color:#8B7355;margin-bottom:5px">TIME TAKEN</div><div style="border:1px solid #E5E2DC;padding:8px 10px;font-size:11px;color:#5A5A5A">e.g. 45 minutes</div></div>
    <div style="display:inline-block;font-size:10px;letter-spacing:0.14em;text-transform:uppercase;padding:8px 18px;background:#17251D;color:#C9A87C">Submit</div>
  </div>
  <div style="font-size:11px;color:#5A5A5A;font-style:italic;text-align:center;margin-top:16px">Submitted before end of day — untracked activity does not exist.</div>
</div>`,
      },
      {
        stepNumber: 10,
        title: "Operations: open the deal pipeline",
        description:
          "Sidebar → Deals → Active Negotiations. Every open mandate sits here with its stage, owner, and next action. Click a deal to open the eleven-section mandate folder.",
        imageUrl: "/training/screens/operations-deals.png",
        imageAltText: "The Operations deal pipeline view: every open mandate with stage, owner and next action.",
      },
      {
        stepNumber: 11,
        title: "Operations: access seller and investor records",
        description:
          "Sidebar → Clients → Sellers or Clients → Investors. Search by name or property. Every record shows the full profile, KYC status, relationship strength, and last contact.",
        illustration: `<div style="padding:28px;background:#F8F7F4;border:1px solid #E5E2DC;font-family:'Helvetica Neue',system-ui,sans-serif">
  <div style="font-size:11px;letter-spacing:0.2em;text-transform:uppercase;color:#8B7355;margin-bottom:16px">CLIENTS — TWO RECORD TYPES</div>
  <div style="display:flex;gap:12px;max-width:560px;margin:0 auto">
    <div style="flex:1;background:#FFFFFF;border:1px solid #E5E2DC;padding:16px 18px">
      <div style="font-size:9px;letter-spacing:0.16em;text-transform:uppercase;color:#8B7355;margin-bottom:8px">SELLER RECORD</div>
      <div style="font-size:11px;color:#17251D;line-height:1.9">Contact &amp; property details<br/>Motivation · exclusivity<br/>Asking price or POA<br/>Next follow-up date</div>
    </div>
    <div style="flex:1;background:#FFFFFF;border:1px solid #E5E2DC;padding:16px 18px">
      <div style="font-size:9px;letter-spacing:0.16em;text-transform:uppercase;color:#8B7355;margin-bottom:8px">INVESTOR RECORD</div>
      <div style="font-size:11px;color:#17251D;line-height:1.9">Full profile &amp; budget<br/>KYC status<br/>Relationship strength (Hot/Warm/Cold)<br/>Last contact</div>
    </div>
  </div>
  <div style="font-size:11px;color:#5A5A5A;font-style:italic;text-align:center;margin-top:16px">Sidebar → Clients → Sellers or Investors — search by name or property.</div>
</div>`,
      },
      {
        stepNumber: 12,
        title: "Operations: upload a property",
        description:
          "Sidebar → Deals → Properties → New. Complete every onboarding checklist field, upload the minimum five photos, assign yourself as advisor, save.",
        videoUrl: "/training/videos/operations-property-upload.mp4",
        videoCaption:
          "Watch a full property upload inside Operations: checklist fields, media, advisor assignment.",
      },
      {
        stepNumber: 13,
        title: "Operations: publish an article",
        description:
          "Sidebar → Content → Articles → New. Paste the draft, set the SEO title, choose the category, set yourself as author, add the hero image, publish.",
        videoUrl: "/training/videos/operations-article-publish.mp4",
        videoCaption:
          "Watch a full article publish inside Operations: draft, SEO fields, category, author, hero image.",
      },
      {
        stepNumber: 14,
        title: "Operations: view your commission allocation",
        description:
          "Sidebar → Finance → My Allocations. Every deal you have contributed to shows your share of the commission allocation record and its verification status.",
        illustration: `<div style="padding:28px;background:#F8F7F4;border:1px solid #E5E2DC;font-family:'Helvetica Neue',system-ui,sans-serif">
  <div style="font-size:11px;letter-spacing:0.2em;text-transform:uppercase;color:#8B7355;margin-bottom:16px">FINANCE → MY ALLOCATIONS</div>
  <div style="background:#FFFFFF;border:1px solid #E5E2DC;max-width:520px;margin:0 auto">
    <div style="display:flex;background:#17251D;color:#C9A87C;font-size:9px;letter-spacing:0.12em;text-transform:uppercase;padding:8px 14px"><span style="flex:1.2">Deal</span><span style="flex:1">Contribution role</span><span style="flex:0.6">Share</span><span style="flex:0.8">Status</span></div>
    <div style="display:flex;padding:10px 14px;border-bottom:1px solid #E5E2DC;font-size:11px;color:#17251D"><span style="flex:1.2">Uchumi House — KES 450M</span><span style="flex:1;color:#5A5A5A">Origination</span><span style="flex:0.6;font-family:Georgia,serif">Approved %</span><span style="flex:0.8"><span style="font-size:9px;padding:3px 8px;background:#17251D;color:#F8F7F4">VERIFIED</span></span></div>
    <div style="display:flex;padding:10px 14px;font-size:11px;color:#17251D"><span style="flex:1.2">Westlands Tower — lease</span><span style="flex:1;color:#5A5A5A">Investor acquisition</span><span style="flex:0.6;font-family:Georgia,serif">Pending %</span><span style="flex:0.8"><span style="font-size:9px;padding:3px 8px;background:#E5E2DC;color:#5A5A5A">AWAITING</span></span></div>
  </div>
  <div style="font-size:11px;color:#5A5A5A;font-style:italic;text-align:center;margin-top:16px">Your contribution, your share, its verification status — visible to you at all times.</div>
</div>`,
      },
      {
        stepNumber: 15,
        title: "Operations: submit the weekly report",
        description:
          "Sidebar → Operations → Reports → New Weekly Report. The form has seven sections plus the publishing annex. Submit by Friday 17:00. You will see a confirmation and the report appears in the archive.",
        videoUrl: "/training/videos/operations-weekly-report.mp4",
        videoCaption:
          "Watch how to submit the weekly report inside the Operations platform.",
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

**Weekly report format.** 1. Pipeline summary (deals advanced, sourced, lost) · 2. Buyer activity · 3. Seller activity · 4. Outreach numbers (calls, emails, LinkedIn, WhatsApp) · 5. KPI status (Green, Amber or Red for each) · 6. Blockers · 7. Next week's top three priorities. Plus the publishing annex: articles published with all nine platform links, properties published and edited with slug ids, and screenshots of reach and enquiries.

File evidence the same day: article links to the 11 brand and content library, property files to the correct mandate sections, enquiry logs to the leads database. If it is not filed, it did not happen — and if it did not happen, it does not earn.`,
        resources: [DOCS.weeklyReport, DOCS.kpiScorecard],
      },
      {
        id: "M7-4",
        title: "The Operations platform: complete navigation flow",
        duration: "15 min",
        content: `The Operations platform at operations.murivest.com is the live twin of the Master Folder. Everything filed in the folder also lives in the platform, and everything filed in the platform is what the firm runs on — pipeline, clients, content, finance and reporting. You learned the folder architecture in the first half of this module; now you learn its living interface, zone by zone.

**Sign in and orient.** Navigate to operations.murivest.com and sign in with your company email and password. If two-factor authentication is enabled, complete the code step. You land on the dashboard: your KPIs, recent activity, your current rank progress and quick actions. The sidebar on the left is your permanent map — the same zone architecture as the Master Folder, so the mental model you built for the folder transfers one-to-one.

**The daily rhythm.** Log your activity before end of day from the dashboard or sidebar — three fields: what you did, the deal or contact it relates to, and how long it took. Open the deal pipeline under Sidebar → Deals → Active Negotiations to see every open mandate with its stage, owner and next action. Seller and investor records live under Sidebar → Clients, with the full profile, KYC status, relationship strength and last contact on every record.

**Task execution.** Upload properties under Sidebar → Deals → Properties → New: every onboarding checklist field, the minimum five photos, yourself assigned as advisor. Publish articles under Sidebar → Content → Articles → New: paste the draft, set the SEO title, choose the category, set yourself as author, add the hero image and publish.

**Money and reporting.** Your commission allocations live under Sidebar → Finance → My Allocations — every deal you contributed to, your share of the allocation record and its verification status. Submit the weekly report under Sidebar → Operations → Reports → New Weekly Report before Friday 17:00; the form carries the seven sections plus the publishing annex, you receive a confirmation, and the report appears in the archive.

The standard is the same as the folder: if it is not in the platform, it did not happen. File the same day, in the right zone, every time — and when you watch the walkthrough videos, follow along in your own account.`,
        resources: [DOCS.masterFolderMap, DOCS.weeklyReport],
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
      { id: "M7-Q8", question: "What must the weekly report include beyond the seven sections?", options: ["The publishing annex with links and screenshots", "A personal diary", "The firm's P&L", "Photos of every property"], correctIndex: 0, explanation: "The publishing annex lists articles with platform links, properties with slug ids, and reach screenshots." },
      { id: "M7-Q9", question: "By what time is the weekly report submitted?", options: ["Thursday 17:00", "Friday 17:00", "Monday 09:00", "End of month"], correctIndex: 1, explanation: "Every Friday by 17:00." },
      { id: "M7-Q10", question: "What is the golden rule of filing?", options: ["Keep everything on the desktop", "If a file exists it exists in the right section of the right folder", "Email everything to the Principal", "Store files locally for speed"], correctIndex: 1, explanation: "The right file, in the right section, in the right folder — every time." },
      {
        id: "M7-Q11",
        question: "Where in operations.murivest.com do you submit your weekly report?",
        options: [
          "Dashboard → Quick Action → New Report",
          "Sidebar → Operations → Reports → New Weekly Report",
          "Sidebar → Finance → Allocations",
          "Sidebar → Clients → My Reports"
        ],
        correctIndex: 1,
        explanation: "Weekly reports live in the Operations zone — Sidebar → Operations → Reports → New Weekly Report — submitted every Friday by 17:00."
      },
      {
        id: "M7-Q12",
        question: "Where would you check the status of your commission allocation on a closed deal?",
        options: [
          "Sidebar → Content → Articles",
          "Sidebar → Deals → Closed",
          "Sidebar → Finance → My Allocations",
          "Sidebar → Research → Reports"
        ],
        correctIndex: 2,
        explanation: "The My Allocations view lists every deal you contributed to, your share of the allocation record, and its verification status."
      },
      {
        id: "M7-Q13",
        question: "The Operations platform is best described as:",
        options: [
          "A separate system that duplicates the Master Folder",
          "The live twin of the Master Folder — everything filed in the folder also lives in the platform, and everything filed in the platform is what the firm runs on",
          "A messaging app for the team",
          "A public-facing property website"
        ],
        correctIndex: 1,
        explanation: "The Operations platform and the Master Folder are the same architecture — one is the file system, the other is the live UI that runs on top of it."
      },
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
          "Trigger. An enquiry arrives from your publishing, outreach or a referral. Log it in the CRM with source and official names — this is origination, and it is tagged to you permanently.",
        illustration: `<div style="padding:28px;background:#F8F7F4;border:1px solid #E5E2DC;font-family:'Helvetica Neue',system-ui,sans-serif">
  <div style="font-size:11px;letter-spacing:0.2em;text-transform:uppercase;color:#8B7355;margin-bottom:16px">CRM LEAD ENTRY — ORIGINATION</div>
  <div style="background:#FFFFFF;border:1px solid #E5E2DC;padding:18px 24px;max-width:460px;margin:0 auto">
    <div style="display:flex;gap:12px;margin-bottom:12px"><div style="flex:1"><div style="font-size:9px;letter-spacing:0.14em;text-transform:uppercase;color:#8B7355;margin-bottom:5px">SOURCE</div><div style="border:1px solid #C9A87C;background:#FBF7EE;padding:8px 10px;font-size:11px;color:#17251D">Website — your article</div></div><div style="flex:1"><div style="font-size:9px;letter-spacing:0.14em;text-transform:uppercase;color:#8B7355;margin-bottom:5px">official names</div><div style="border:1px solid #C9A87C;background:#FBF7EE;padding:8px 10px;font-size:11px;color:#17251D">Official Names</div></div></div>
    <div style="margin-bottom:12px"><div style="font-size:9px;letter-spacing:0.14em;text-transform:uppercase;color:#8B7355;margin-bottom:5px">LEAD NAME &amp; ENQUIRY NOTES</div><div style="border:1px solid #E5E2DC;padding:8px 10px;font-size:11px;color:#5A5A5A">Logged the same day — permanently tagged to you</div></div>
    <div style="display:inline-block;font-size:10px;letter-spacing:0.14em;text-transform:uppercase;padding:8px 18px;background:#17251D;color:#C9A87C">Save lead</div>
  </div>
  <div style="font-size:11px;color:#5A5A5A;font-style:italic;text-align:center;margin-top:16px">Source + official names = origination, tagged to you permanently.</div>
</div>`,
      },
      {
        stepNumber: 2,
        title: "Qualify against the six areas",
        description:
          "Financial capacity, decision authority, asset preference, timeline, KYC readiness, previous experience. Note the red flag for each — vague budgets, unnamed decision-makers, 'anything' preferences, no urgency, resistance to verification, unrealistic expectations.",
        illustration: `<div style="padding:28px;background:#F8F7F4;border:1px solid #E5E2DC;font-family:'Helvetica Neue',system-ui,sans-serif">
  <div style="font-size:11px;letter-spacing:0.2em;text-transform:uppercase;color:#8B7355;margin-bottom:16px">SIX QUALIFICATION AREAS — AND THEIR RED FLAGS</div>
  <div style="max-width:540px;margin:0 auto">
    <div style="background:#FFFFFF;border:1px solid #E5E2DC;padding:10px 16px;margin-bottom:6px"><span style="font-family:Georgia,serif;font-size:13px;color:#C9A87C">01</span> <span style="font-size:12px;color:#17251D"><b>Financial capacity</b></span><div style="font-size:10px;color:#5A5A5A;margin-top:3px">Red flag — vague budgets</div></div>
    <div style="background:#FFFFFF;border:1px solid #E5E2DC;padding:10px 16px;margin-bottom:6px"><span style="font-family:Georgia,serif;font-size:13px;color:#C9A87C">02</span> <span style="font-size:12px;color:#17251D"><b>Decision authority</b></span><div style="font-size:10px;color:#5A5A5A;margin-top:3px">Red flag — unnamed decision-makers</div></div>
    <div style="background:#FFFFFF;border:1px solid #E5E2DC;padding:10px 16px;margin-bottom:6px"><span style="font-family:Georgia,serif;font-size:13px;color:#C9A87C">03</span> <span style="font-size:12px;color:#17251D"><b>Asset preference</b></span><div style="font-size:10px;color:#5A5A5A;margin-top:3px">Red flag — wants "anything"</div></div>
    <div style="background:#FFFFFF;border:1px solid #E5E2DC;padding:10px 16px;margin-bottom:6px"><span style="font-family:Georgia,serif;font-size:13px;color:#C9A87C">04</span> <span style="font-size:12px;color:#17251D"><b>Timeline</b></span><div style="font-size:10px;color:#5A5A5A;margin-top:3px">Red flag — no urgency</div></div>
    <div style="background:#FFFFFF;border:1px solid #E5E2DC;padding:10px 16px;margin-bottom:6px"><span style="font-family:Georgia,serif;font-size:13px;color:#C9A87C">05</span> <span style="font-size:12px;color:#17251D"><b>KYC readiness</b></span><div style="font-size:10px;color:#5A5A5A;margin-top:3px">Red flag — resistance to verification</div></div>
    <div style="background:#FFFFFF;border:1px solid #E5E2DC;padding:10px 16px"><span style="font-family:Georgia,serif;font-size:13px;color:#C9A87C">06</span> <span style="font-size:12px;color:#17251D"><b>Previous experience</b></span><div style="font-size:10px;color:#5A5A5A;margin-top:3px">Red flag — unrealistic expectations</div></div>
  </div>
  <div style="font-size:11px;color:#5A5A5A;font-style:italic;text-align:center;margin-top:16px">A red flag in an area is a fail in that area — score honestly.</div>
</div>`,
      },
      {
        stepNumber: 3,
        title: "Score and prioritise",
        description:
          "Six of six areas passed is Priority 1 — Hot. Three or four is Warm. Under three is Cold: keep the record, do not prioritise. Work the Hot file first.",
        illustration: `<div style="padding:28px;background:#F8F7F4;border:1px solid #E5E2DC;font-family:'Helvetica Neue',system-ui,sans-serif">
  <div style="font-size:11px;letter-spacing:0.2em;text-transform:uppercase;color:#8B7355;margin-bottom:16px">HOT / WARM / COLD</div>
  <div style="max-width:480px;margin:0 auto">
    <div style="background:#17251D;padding:16px 20px;display:flex;justify-content:space-between;align-items:center;margin-bottom:6px"><span style="font-family:Georgia,serif;font-size:16px;color:#F8F7F4">Hot — Priority 1</span><span style="font-size:11px;color:#C9A87C">6 of 6 areas passed</span></div>
    <div style="background:#FFFFFF;border:1px solid #E5E2DC;padding:16px 20px;display:flex;justify-content:space-between;align-items:center;margin-bottom:6px"><span style="font-family:Georgia,serif;font-size:16px;color:#17251D">Warm</span><span style="font-size:11px;color:#5A5A5A">3–4 areas passed</span></div>
    <div style="background:#FFFFFF;border:1px solid #E5E2DC;padding:16px 20px;display:flex;justify-content:space-between;align-items:center"><span style="font-family:Georgia,serif;font-size:16px;color:#5A5A5A">Cold</span><span style="font-size:11px;color:#5A5A5A">Under 3 — keep the record, do not prioritise</span></div>
  </div>
  <div style="font-size:11px;color:#5A5A5A;font-style:italic;text-align:center;margin-top:16px">Work the Hot file first — always.</div>
</div>`,
      },
      {
        stepNumber: 4,
        title: "Confirm interest and issue the LOI",
        description:
          "When a qualified buyer confirms interest, the next step is a letter of intent: a non-binding document stating proposed price, key conditions and an exclusivity period for due diligence. LOIs run 14 to 21 days; expired ones are marked and the pipeline moves on.",
        illustration: `<div style="padding:28px;background:#F8F7F4;border:1px solid #E5E2DC;font-family:'Helvetica Neue',system-ui,sans-serif">
  <div style="font-size:11px;letter-spacing:0.2em;text-transform:uppercase;color:#8B7355;margin-bottom:16px">LETTER OF INTENT — NON-BINDING, 14–21 DAYS</div>
  <div style="background:#FFFFFF;border:1px solid #E5E2DC;padding:22px 28px;max-width:480px;margin:0 auto">
    <div style="font-family:Georgia,serif;font-size:14px;letter-spacing:0.1em;color:#17251D;margin-bottom:4px">LETTER OF INTENT</div>
    <div style="width:44px;height:2px;background:#C9A87C;margin-bottom:14px"></div>
    <div style="font-size:12px;color:#17251D;line-height:2">Proposed price: <span style="color:#5A5A5A">stated in KES</span><br/>Key conditions: <span style="color:#5A5A5A">due diligence · financing · title</span><br/>Exclusivity period: <span style="color:#8B7355;font-family:Georgia,serif">14–21 days</span></div>
    <div style="display:inline-block;margin-top:14px;font-size:9px;letter-spacing:0.14em;text-transform:uppercase;padding:5px 12px;background:#E5E2DC;color:#5A5A5A">Non-binding · tracked in the LOI register</div>
  </div>
  <div style="font-size:11px;color:#5A5A5A;font-style:italic;text-align:center;margin-top:16px">Expired LOIs are marked and the pipeline moves on.</div>
</div>`,
      },
      {
        stepNumber: 5,
        title: "Handle the objections",
        description:
          "'The price is too high' means they want justification — answer with comparable transactions and alternative structures. 'We need more time for due diligence' — facilitate access to the specific documentation. 'We are looking at another property' — note competing interest truthfully and request a meeting.",
        illustration: `<div style="padding:28px;background:#F8F7F4;border:1px solid #E5E2DC;font-family:'Helvetica Neue',system-ui,sans-serif">
  <div style="font-size:11px;letter-spacing:0.2em;text-transform:uppercase;color:#8B7355;margin-bottom:16px">THREE STANDARD OBJECTIONS</div>
  <div style="max-width:560px;margin:0 auto">
    <div style="background:#FFFFFF;border:1px solid #E5E2DC;padding:12px 18px;margin-bottom:8px"><div style="font-family:Georgia,serif;font-size:13px;color:#5A5A5A;font-style:italic">"The price is too high."</div><div style="font-size:11px;color:#17251D;margin-top:5px"><span style="color:#C9A87C">→</span> Comparables and alternative structures — they want justification.</div></div>
    <div style="background:#FFFFFF;border:1px solid #E5E2DC;padding:12px 18px;margin-bottom:8px"><div style="font-family:Georgia,serif;font-size:13px;color:#5A5A5A;font-style:italic">"We need more time for due diligence."</div><div style="font-size:11px;color:#17251D;margin-top:5px"><span style="color:#C9A87C">→</span> Facilitate access to the specific documentation they name.</div></div>
    <div style="background:#FFFFFF;border:1px solid #E5E2DC;padding:12px 18px"><div style="font-family:Georgia,serif;font-size:13px;color:#5A5A5A;font-style:italic">"We are looking at another property."</div><div style="font-size:11px;color:#17251D;margin-top:5px"><span style="color:#C9A87C">→</span> Note competing interest truthfully — request a meeting.</div></div>
  </div>
  <div style="font-size:11px;color:#5A5A5A;font-style:italic;text-align:center;margin-top:16px">Let the other party talk more than you — and never concede without a trade.</div>
</div>`,
      },
      {
        stepNumber: 6,
        title: "Escalate the conversion and close",
        description:
          "Verifiable output. When the deal escalates, the junior or senior analyst leading the deal takes up the conversion, negotiation and close. Your origination stays protected in the allocation record; the close itself is verified and attributed by management.",
        illustration: `<div style="padding:28px;background:#F8F7F4;border:1px solid #E5E2DC;font-family:'Helvetica Neue',system-ui,sans-serif">
  <div style="font-size:11px;letter-spacing:0.2em;text-transform:uppercase;color:#8B7355;margin-bottom:18px">ORIGINATION → CONVERSION → CLOSING</div>
  <div style="display:flex;align-items:center;gap:10px;max-width:540px;margin:0 auto">
    <div style="flex:1;background:#17251D;padding:16px 12px;text-align:center"><div style="font-family:Georgia,serif;font-size:14px;color:#F8F7F4">Origination</div><div style="font-size:9px;color:#C9A87C;margin-top:5px">YOUR LEAD — YOURS PERMANENTLY</div></div>
    <div style="color:#8B7355;font-size:18px">→</div>
    <div style="flex:1;background:#FFFFFF;border:1px solid #E5E2DC;padding:16px 12px;text-align:center"><div style="font-family:Georgia,serif;font-size:14px;color:#17251D">Conversion</div><div style="font-size:9px;color:#5A5A5A;margin-top:5px">SENIOR RANK LEADING THE DEAL</div></div>
    <div style="color:#8B7355;font-size:18px">→</div>
    <div style="flex:1;background:#FFFFFF;border:1px solid #E5E2DC;padding:16px 12px;text-align:center"><div style="font-family:Georgia,serif;font-size:14px;color:#17251D">Closing</div><div style="font-size:9px;color:#5A5A5A;margin-top:5px">VERIFIED &amp; ATTRIBUTED BY MANAGEMENT</div></div>
  </div>
  <div style="font-size:11px;color:#5A5A5A;font-style:italic;text-align:center;margin-top:18px">The allocation record — not memory — is what pays you.</div>
</div>`,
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

An Associate Capital Analyst logs the new lead — that is origination, tagged permanently by official names. When the deal escalates, the junior or senior analyst leading it takes up the conversion and the close. Every role is recorded in the commission allocation record, management approves the shares, and finance verifies that Murivest received the commissionable revenue before anything is paid.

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
        illustration: `<div style="padding:28px;background:#F8F7F4;border:1px solid #E5E2DC;font-family:'Helvetica Neue',system-ui,sans-serif">
  <div style="font-size:11px;letter-spacing:0.2em;text-transform:uppercase;color:#8B7355;margin-bottom:18px">THE INSTITUTIONAL COUNTERPARTIES</div>
  <div style="display:flex;gap:12px;max-width:560px;margin:0 auto">
    <div style="flex:1;background:#FFFFFF;border:1px solid #E5E2DC;border-top:3px solid #C9A87C;padding:16px 14px"><div style="font-size:9px;letter-spacing:0.16em;text-transform:uppercase;color:#8B7355;margin-bottom:8px">TYPE 01</div><div style="font-family:Georgia,serif;font-size:15px;color:#17251D;margin-bottom:8px">Family Office</div><div style="font-size:10px;color:#5A5A5A;line-height:1.6">CIO or investment committee · multi-generational horizon</div></div>
    <div style="flex:1;background:#FFFFFF;border:1px solid #E5E2DC;border-top:3px solid #C9A87C;padding:16px 14px"><div style="font-size:9px;letter-spacing:0.16em;text-transform:uppercase;color:#8B7355;margin-bottom:8px">TYPE 02</div><div style="font-family:Georgia,serif;font-size:15px;color:#17251D;margin-bottom:8px">Private Equity Fund</div><div style="font-size:10px;color:#5A5A5A;line-height:1.6">Committee processes · documented theses · portfolio logic</div></div>
    <div style="flex:1;background:#FFFFFF;border:1px solid #E5E2DC;border-top:3px solid #C9A87C;padding:16px 14px"><div style="font-size:9px;letter-spacing:0.16em;text-transform:uppercase;color:#8B7355;margin-bottom:8px">TYPE 03</div><div style="font-family:Georgia,serif;font-size:15px;color:#17251D;margin-bottom:8px">Sovereign Vehicle</div><div style="font-size:10px;color:#5A5A5A;line-height:1.6">Formal mandates · regulatory review · long cycles</div></div>
  </div>
  <div style="font-size:11px;color:#5A5A5A;font-style:italic;text-align:center;margin-top:18px">Confirm who you are dealing with — the formality of everything that follows depends on it.</div>
</div>`,
      },
      {
        stepNumber: 2,
        title: "Send the executive summary",
        description:
          "First contact is a one-page executive summary — formal, data-led, no attachments to the argument. Not a WhatsApp message, not a floor plan, not a casual email.",
        illustration: `<div style="padding:28px;background:#F8F7F4;border:1px solid #E5E2DC;font-family:'Helvetica Neue',system-ui,sans-serif">
  <div style="font-size:11px;letter-spacing:0.2em;text-transform:uppercase;color:#8B7355;margin-bottom:16px">FIRST CONTACT — THE ONE-PAGER</div>
  <div style="background:#FFFFFF;border:1px solid #E5E2DC;padding:24px 30px;max-width:460px;margin:0 auto">
    <div style="font-family:Georgia,serif;font-size:15px;color:#17251D">Executive Summary</div>
    <div style="width:44px;height:2px;background:#C9A87C;margin:10px 0 14px 0"></div>
    <div style="display:flex;justify-content:space-between;font-size:11px;color:#17251D;padding:6px 0;border-bottom:1px solid #E5E2DC"><span>Asset &amp; grade</span><span style="color:#5A5A5A">Grade A, Nairobi CBD</span></div>
    <div style="display:flex;justify-content:space-between;font-size:11px;color:#17251D;padding:6px 0;border-bottom:1px solid #E5E2DC"><span>Gross yield</span><span style="color:#8B7355;font-family:Georgia,serif">10%</span></div>
    <div style="display:flex;justify-content:space-between;font-size:11px;color:#17251D;padding:6px 0;border-bottom:1px solid #E5E2DC"><span>Cap rate</span><span style="color:#8B7355;font-family:Georgia,serif">7%</span></div>
    <div style="display:flex;justify-content:space-between;font-size:11px;color:#17251D;padding:6px 0"><span>Offered at</span><span style="color:#5A5A5A">KES 450M · off-market</span></div>
  </div>
  <div style="font-size:11px;color:#5A5A5A;font-style:italic;text-align:center;margin-top:16px">Formal, data-led, one page — not a WhatsApp message or a floor plan.</div>
</div>`,
      },
      {
        stepNumber: 3,
        title: "Issue the NDA before sensitive financials",
        description:
          "Before any sensitive financials move, the NDA is issued and signed. Institutional counterparties expect it — the firm's confidentiality standard is part of what they are buying.",
        illustration: `<div style="padding:28px;background:#F8F7F4;border:1px solid #E5E2DC;font-family:'Helvetica Neue',system-ui,sans-serif">
  <div style="font-size:11px;letter-spacing:0.2em;text-transform:uppercase;color:#8B7355;margin-bottom:18px">THE SEQUENCE — NDA BEFORE FINANCIALS</div>
  <div style="display:flex;align-items:center;gap:10px;max-width:540px;margin:0 auto">
    <div style="flex:1;background:#FFFFFF;border:1px solid #E5E2DC;padding:14px 10px;text-align:center"><div style="font-family:Georgia,serif;font-size:13px;color:#17251D">Executive summary</div><div style="font-size:9px;color:#5A5A5A;margin-top:4px">First contact</div></div>
    <div style="color:#8B7355;font-size:16px">→</div>
    <div style="flex:1;background:#17251D;padding:14px 10px;text-align:center"><div style="font-family:Georgia,serif;font-size:13px;color:#F8F7F4">NDA signed</div><div style="font-size:9px;color:#C9A87C;margin-top:4px">Before financials</div></div>
    <div style="color:#8B7355;font-size:16px">→</div>
    <div style="flex:1;background:#FFFFFF;border:1px solid #E5E2DC;padding:14px 10px;text-align:center"><div style="font-family:Georgia,serif;font-size:13px;color:#17251D">Sensitive financials</div><div style="font-size:9px;color:#5A5A5A;margin-top:4px">Unlocked</div></div>
  </div>
  <div style="font-size:11px;color:#5A5A5A;font-style:italic;text-align:center;margin-top:18px">The confidentiality standard is part of what the counterparty is buying.</div>
</div>`,
      },
      {
        stepNumber: 4,
        title: "Prepare the investment memorandum",
        description:
          "After interest is confirmed, prepare the 8–15 page investment memorandum with the market research report alongside it. Take the template from 16_KEY_DOCUMENTS_AND_TEMPLATES, input the deal data, and submit it for Principal review.",
        illustration: `<div style="padding:28px;background:#F8F7F4;border:1px solid #E5E2DC;font-family:'Helvetica Neue',system-ui,sans-serif">
  <div style="font-size:11px;letter-spacing:0.2em;text-transform:uppercase;color:#8B7355;margin-bottom:16px">THE INVESTMENT MEMORANDUM — 8–15 PAGES</div>
  <div style="display:flex;gap:10px;align-items:center;max-width:560px;margin:0 auto">
    <div style="flex:1.3;background:#FFFFFF;border:1px solid #E5E2DC;padding:16px 18px"><div style="font-family:Georgia,serif;font-size:14px;color:#17251D;margin-bottom:8px">Investment memorandum</div><div style="font-size:10px;color:#5A5A5A;line-height:1.7">Asset · market · financials · risks · thesis — from the 16_KEY_DOCUMENTS template, with the deal's data.</div></div>
    <div style="flex:1;background:#FFFFFF;border:1px solid #E5E2DC;padding:16px 18px"><div style="font-family:Georgia,serif;font-size:14px;color:#17251D;margin-bottom:8px">Market research report</div><div style="font-size:10px;color:#5A5A5A;line-height:1.7">From 10_RESEARCH — submarket yields, rents and trends alongside the memo.</div></div>
    <div style="flex:0.9;background:#17251D;padding:16px 14px;text-align:center"><div style="font-family:Georgia,serif;font-size:12px;color:#C9A87C;letter-spacing:0.1em">PRINCIPAL<br/>REVIEW</div><div style="font-size:9px;color:#F8F7F4;margin-top:6px">before it ships</div></div>
  </div>
  <div style="font-size:11px;color:#5A5A5A;font-style:italic;text-align:center;margin-top:16px">Template + deal data + Principal review — never a document from scratch.</div>
</div>`,
      },
      {
        stepNumber: 5,
        title: "Present at the formal meeting",
        description:
          "Request a formal meeting, not a call. Arrive with the underwriting memo, the market context note and a clear investment thesis. The CIO or investment committee will test the numbers.",
        illustration: `<div style="padding:28px;background:#F8F7F4;border:1px solid #E5E2DC;font-family:'Helvetica Neue',system-ui,sans-serif">
  <div style="font-size:11px;letter-spacing:0.2em;text-transform:uppercase;color:#8B7355;margin-bottom:16px">THE FORMAL MEETING — BRIEFS, NOT CHATS</div>
  <div style="display:flex;gap:14px;max-width:540px;margin:0 auto">
    <div style="flex:1;background:#FFFFFF;border:1px solid #E5E2DC;padding:16px 18px">
      <div style="font-size:9px;letter-spacing:0.16em;text-transform:uppercase;color:#8B7355;margin-bottom:10px">YOU ARRIVE WITH</div>
      <div style="font-size:11px;color:#17251D;line-height:1.9">The underwriting memo<br/>The market context note<br/>A clear investment thesis</div>
    </div>
    <div style="flex:1;background:#17251D;padding:16px 18px">
      <div style="font-size:9px;letter-spacing:0.16em;text-transform:uppercase;color:#C9A87C;margin-bottom:10px">THEY WILL DO</div>
      <div style="font-size:11px;color:#F8F7F4;line-height:1.9">Test the numbers<br/>Probe the thesis<br/>Decide over months, on process</div>
    </div>
  </div>
  <div style="font-size:11px;color:#5A5A5A;font-style:italic;text-align:center;margin-top:16px">A meeting, not a call — the CIO or investment committee tests every figure.</div>
</div>`,
      },
      {
        stepNumber: 6,
        title: "Progress to LOI under deal-team review",
        description:
          "Verifiable output. When the buyer is ready, the LOI is issued under the deal team's review. Documentation templates plus deal data plus Principal review — never a document sent to an institutional investor without it.",
        illustration: `<div style="padding:28px;background:#F8F7F4;border:1px solid #E5E2DC;font-family:'Helvetica Neue',system-ui,sans-serif">
  <div style="font-size:11px;letter-spacing:0.2em;text-transform:uppercase;color:#8B7355;margin-bottom:18px">NO DOCUMENT WITHOUT THE THREE-PART CHAIN</div>
  <div style="display:flex;align-items:center;justify-content:center;gap:10px">
    <div style="background:#FFFFFF;border:1px solid #E5E2DC;padding:14px 18px;text-align:center"><div style="font-family:Georgia,serif;font-size:13px;color:#17251D">Template</div><div style="font-size:9px;color:#5A5A5A;margin-top:3px">16_KEY_DOCUMENTS</div></div>
    <div style="color:#8B7355;font-size:16px">→</div>
    <div style="background:#FFFFFF;border:1px solid #E5E2DC;padding:14px 18px;text-align:center"><div style="font-family:Georgia,serif;font-size:13px;color:#17251D">Deal data</div><div style="font-size:9px;color:#5A5A5A;margin-top:3px">verified figures</div></div>
    <div style="color:#8B7355;font-size:16px">→</div>
    <div style="background:#17251D;padding:14px 18px;text-align:center"><div style="font-family:Georgia,serif;font-size:13px;color:#F8F7F4">Principal review</div><div style="font-size:9px;color:#C9A87C;margin-top:3px">then the LOI is issued</div></div>
  </div>
  <div style="font-size:11px;color:#5A5A5A;font-style:italic;text-align:center;margin-top:18px">The LOI moves only when the deal team has reviewed the full chain.</div>
</div>`,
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
        illustration: `<div style="padding:28px;background:#F8F7F4;border:1px solid #E5E2DC;font-family:'Helvetica Neue',system-ui,sans-serif">
  <div style="font-size:11px;letter-spacing:0.2em;text-transform:uppercase;color:#8B7355;margin-bottom:16px">TARGET A REAL SEARCH</div>
  <div style="background:#FFFFFF;border:1px solid #E5E2DC;padding:12px 16px;max-width:480px;margin:0 auto 12px auto;display:flex;align-items:center;gap:10px"><span style="color:#8B7355;font-size:14px">⌕</span><span style="font-family:Georgia,serif;font-size:14px;color:#17251D">commercial real estate Kenya</span><span style="margin-left:auto;width:10px;height:16px;background:#C9A87C"></span></div>
  <div style="display:flex;gap:8px;justify-content:center;flex-wrap:wrap">
    <span style="font-size:10px;padding:5px 12px;background:#FFFFFF;border:1px solid #E5E2DC;color:#5A5A5A">invest in Nairobi office buildings</span>
    <span style="font-size:10px;padding:5px 12px;background:#FFFFFF;border:1px solid #E5E2DC;color:#5A5A5A">Kenya family office real estate</span>
    <span style="font-size:10px;padding:5px 12px;background:#17251D;color:#C9A87C">commercial property for sale Nairobi</span>
  </div>
  <div style="font-size:11px;color:#5A5A5A;font-style:italic;text-align:center;margin-top:16px">The phrase shapes the headline and the first paragraph.</div>
</div>`,
      },
      {
        stepNumber: 2,
        title: "Publish the SEO article",
        description:
          "Run the Module 4 flow: master prompt, editorial review, website first, then the eight distribution platforms. The article is structured to rank and to route the reader to your attribution block.",
        illustration: `<div style="padding:28px;background:#F8F7F4;border:1px solid #E5E2DC;font-family:'Helvetica Neue',system-ui,sans-serif">
  <div style="font-size:11px;letter-spacing:0.2em;text-transform:uppercase;color:#8B7355;margin-bottom:18px">THE READER JOURNEY</div>
  <div style="display:flex;align-items:center;gap:8px;justify-content:center;flex-wrap:wrap">
    <div style="background:#FFFFFF;border:1px solid #E5E2DC;padding:12px 16px;text-align:center"><div style="font-family:Georgia,serif;font-size:13px;color:#17251D">Article</div><div style="font-size:9px;color:#5A5A5A;margin-top:3px">ranks on Google</div></div>
    <div style="color:#8B7355;font-size:16px">→</div>
    <div style="background:#FFFFFF;border:1px solid #E5E2DC;padding:12px 16px;text-align:center"><div style="font-family:Georgia,serif;font-size:13px;color:#17251D">Attribution block</div><div style="font-size:9px;color:#5A5A5A;margin-top:3px">your official names</div></div>
    <div style="color:#8B7355;font-size:16px">→</div>
    <div style="background:#17251D;padding:12px 16px;text-align:center"><div style="font-family:Georgia,serif;font-size:13px;color:#F8F7F4">Enquiry</div><div style="font-size:9px;color:#C9A87C;margin-top:3px">tagged to you — origination</div></div>
  </div>
  <div style="font-size:11px;color:#5A5A5A;font-style:italic;text-align:center;margin-top:18px">Website first, then the eight distribution platforms — every stage recordable.</div>
</div>`,
      },
      {
        stepNumber: 3,
        title: "Optimise the LinkedIn profile",
        description:
          "Headline: 'Associate Capital Analyst at Murivest Group Ltd | Off-Market Commercial Real Estate, Nairobi'. Brand banner. Featured section with your three best articles. Contact info visible.",
        illustration: `<div style="padding:28px;background:#F8F7F4;border:1px solid #E5E2DC;font-family:'Helvetica Neue',system-ui,sans-serif">
  <div style="font-size:11px;letter-spacing:0.2em;text-transform:uppercase;color:#8B7355;margin-bottom:16px">THE PROFILE AS A DISCOVERY ENGINE</div>
  <div style="background:#FFFFFF;border:1px solid #E5E2DC;max-width:460px;margin:0 auto">
    <div style="background:#17251D;height:44px;display:flex;align-items:center;padding:0 16px"><span style="font-family:Georgia,serif;font-size:11px;letter-spacing:0.18em;color:#C9A87C">MURIVEST · BRAND BANNER</span></div>
    <div style="padding:14px 18px">
      <div style="font-family:Georgia,serif;font-size:13px;color:#17251D;line-height:1.5;margin-bottom:8px">Associate Capital Analyst at Murivest Group Ltd | Off-Market Commercial Real Estate, Nairobi</div>
      <div style="font-size:9px;letter-spacing:0.12em;text-transform:uppercase;color:#8B7355;margin-bottom:10px">FEATURED — YOUR THREE BEST ARTICLES</div>
      <div style="display:flex;gap:8px"><div style="flex:1;height:30px;background:#F8F7F4;border:1px solid #E5E2DC"></div><div style="flex:1;height:30px;background:#F8F7F4;border:1px solid #E5E2DC"></div><div style="flex:1;height:30px;background:#F8F7F4;border:1px solid #E5E2DC"></div></div>
      <div style="font-size:10px;color:#5A5A5A;margin-top:10px">Contact info visible — investors can reach you directly.</div>
    </div>
  </div>
  <div style="font-size:11px;color:#5A5A5A;font-style:italic;text-align:center;margin-top:16px">Headline, banner, featured articles, contact — optimised for investor discovery.</div>
</div>`,
      },
      {
        stepNumber: 4,
        title: "Post twice weekly, four formats",
        description:
          "Market insight — a data point plus two supporting lines and a call to connect. Deal tease — 'advising on an off-market commercial asset in Nairobi CBD — DM for details'. Market education — cap rates, NOI, deal stages. Company content — Murivest articles with personal commentary.",
        illustration: `<div style="padding:28px;background:#F8F7F4;border:1px solid #E5E2DC;font-family:'Helvetica Neue',system-ui,sans-serif">
  <div style="font-size:11px;letter-spacing:0.2em;text-transform:uppercase;color:#8B7355;margin-bottom:16px">ROTATE FOUR FORMATS — TWICE A WEEK MINIMUM</div>
  <div style="max-width:540px;margin:0 auto">
    <div style="background:#FFFFFF;border:1px solid #E5E2DC;padding:10px 16px;margin-bottom:6px;display:flex;gap:12px;align-items:baseline"><span style="font-family:Georgia,serif;font-size:14px;color:#C9A87C">01</span><div><span style="font-size:12px;color:#17251D"><b>Market insight</b></span><div style="font-size:10px;color:#5A5A5A">A data point + two supporting lines + a call to connect</div></div></div>
    <div style="background:#FFFFFF;border:1px solid #E5E2DC;padding:10px 16px;margin-bottom:6px;display:flex;gap:12px;align-items:baseline"><span style="font-family:Georgia,serif;font-size:14px;color:#C9A87C">02</span><div><span style="font-size:12px;color:#17251D"><b>Deal tease</b></span><div style="font-size:10px;color:#5A5A5A">"Advising on an off-market commercial asset in Nairobi CBD — DM for details"</div></div></div>
    <div style="background:#FFFFFF;border:1px solid #E5E2DC;padding:10px 16px;margin-bottom:6px;display:flex;gap:12px;align-items:baseline"><span style="font-family:Georgia,serif;font-size:14px;color:#C9A87C">03</span><div><span style="font-size:12px;color:#17251D"><b>Market education</b></span><div style="font-size:10px;color:#5A5A5A">Cap rates, NOI, deal stages — advisor, not salesperson</div></div></div>
    <div style="background:#FFFFFF;border:1px solid #E5E2DC;padding:10px 16px;display:flex;gap:12px;align-items:baseline"><span style="font-family:Georgia,serif;font-size:14px;color:#C9A87C">04</span><div><span style="font-size:12px;color:#17251D"><b>Company content</b></span><div style="font-size:10px;color:#5A5A5A">Murivest articles shared with personal commentary</div></div></div>
  </div>
  <div style="font-size:11px;color:#5A5A5A;font-style:italic;text-align:center;margin-top:16px">Two or more posts per week, rotating all four.</div>
</div>`,
      },
      {
        stepNumber: 5,
        title: "Measure everything",
        description:
          "Record article reach, profile views and enquiries per platform in the weekly publishing annex. Content is a measured lead channel with your name on it — not vanity.",
        illustration: `<div style="padding:28px;background:#F8F7F4;border:1px solid #E5E2DC;font-family:'Helvetica Neue',system-ui,sans-serif">
  <div style="font-size:11px;letter-spacing:0.2em;text-transform:uppercase;color:#8B7355;margin-bottom:16px">THE WEEKLY MEASUREMENT TABLE</div>
  <div style="background:#FFFFFF;border:1px solid #E5E2DC;max-width:480px;margin:0 auto">
    <div style="display:flex;background:#17251D;color:#C9A87C;font-size:9px;letter-spacing:0.12em;text-transform:uppercase;padding:8px 14px"><span style="flex:1">Platform</span><span style="flex:1">Reach</span><span style="flex:1">Profile views</span><span style="flex:1">Enquiries</span></div>
    <div style="display:flex;padding:9px 14px;border-bottom:1px solid #E5E2DC;font-size:11px;color:#17251D"><span style="flex:1">Website</span><span style="flex:1;color:#5A5A5A">logged</span><span style="flex:1;color:#5A5A5A">logged</span><span style="flex:1;font-family:Georgia,serif;color:#8B7355">counted</span></div>
    <div style="display:flex;padding:9px 14px;border-bottom:1px solid #E5E2DC;font-size:11px;color:#17251D"><span style="flex:1">LinkedIn</span><span style="flex:1;color:#5A5A5A">logged</span><span style="flex:1;color:#5A5A5A">logged</span><span style="flex:1;font-family:Georgia,serif;color:#8B7355">counted</span></div>
    <div style="display:flex;padding:9px 14px;font-size:11px;color:#17251D"><span style="flex:1">Instagram</span><span style="flex:1;color:#5A5A5A">logged</span><span style="flex:1;color:#5A5A5A">logged</span><span style="flex:1;font-family:Georgia,serif;color:#8B7355">counted</span></div>
  </div>
  <div style="font-size:11px;color:#5A5A5A;font-style:italic;text-align:center;margin-top:16px">A measured lead channel with your name on it — not vanity.</div>
</div>`,
      },
      {
        stepNumber: 6,
        title: "Double down after ninety days",
        description:
          "Verifiable output. After ninety days of data, identify which of your channels produces the most qualified investors and concentrate effort there while maintaining the other channels.",
        illustration: `<div style="padding:28px;background:#F8F7F4;border:1px solid #E5E2DC;font-family:'Helvetica Neue',system-ui,sans-serif">
  <div style="font-size:11px;letter-spacing:0.2em;text-transform:uppercase;color:#8B7355;margin-bottom:16px">NINE CHANNELS — ONE GETS THE EXTRA EFFORT</div>
  <div style="display:grid;grid-template-columns:repeat(3,1fr);gap:8px;max-width:440px;margin:0 auto">
    <div style="background:#FFFFFF;border:1px solid #E5E2DC;height:44px"></div>
    <div style="background:#17251D;outline:2px solid #C9A87C;outline-offset:2px;height:52px;display:flex;align-items:center;justify-content:center"><span style="font-family:Georgia,serif;font-size:11px;color:#C9A87C">YOUR STRONGEST CHANNEL</span></div>
    <div style="background:#FFFFFF;border:1px solid #E5E2DC;height:44px"></div>
    <div style="background:#FFFFFF;border:1px solid #E5E2DC;height:44px"></div>
    <div style="background:#FFFFFF;border:1px solid #E5E2DC;height:44px"></div>
    <div style="background:#FFFFFF;border:1px solid #E5E2DC;height:44px"></div>
    <div style="background:#FFFFFF;border:1px solid #E5E2DC;height:44px"></div>
    <div style="background:#FFFFFF;border:1px solid #E5E2DC;height:44px"></div>
    <div style="background:#FFFFFF;border:1px solid #E5E2DC;height:44px"></div>
  </div>
  <div style="font-size:11px;color:#5A5A5A;font-style:italic;text-align:center;margin-top:18px">After ninety days of data, concentrate effort where qualified investors arrive — maintain the rest.</div>
</div>`,
      },
    ],
    lessons: [
      {
        id: "M10-1",
        title: "Content strategy and the reader journey",
        duration: "15 min",
        content: `The firm publishes SEO-optimised articles targeting searches like "commercial real estate Kenya", "invest in Nairobi office buildings" and "Kenya family office real estate". Each article is structured to rank on Google and route the reader toward a contact point — for your articles, that is your attribution block.

When an investor you have never met reads your Nairobi office yield analysis and messages you, the cold-outreach problem disappears. That is the machine Module 4 operationalises, and Module 10 makes it measurable.

**The journey:** article → attribution block → enquiry → CRM entry tagged to your official names → origination credit. Every stage is recordable, and every record strengthens your leaderboard position through verified activity and, eventually, verified revenue.`,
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
        illustration: `<div style="padding:28px;background:#F8F7F4;border:1px solid #E5E2DC;font-family:'Helvetica Neue',system-ui,sans-serif">
  <div style="font-size:11px;letter-spacing:0.2em;text-transform:uppercase;color:#8B7355;margin-bottom:16px">THE DAILY LOG — THREE MINUTES, NON-NEGOTIABLE</div>
  <div style="background:#FFFFFF;border:1px solid #E5E2DC;padding:20px 26px;max-width:480px;margin:0 auto">
    <div style="font-family:Georgia,serif;font-size:13px;color:#17251D;margin-bottom:12px">Daily activity — [date]</div>
    <div style="display:flex;justify-content:space-between;padding:8px 0;border-bottom:1px solid #E5E2DC;font-size:12px;color:#17251D"><span>Sourcing conversations</span><span style="font-family:Georgia,serif;color:#8B7355">logged</span></div>
    <div style="display:flex;justify-content:space-between;padding:8px 0;border-bottom:1px solid #E5E2DC;font-size:12px;color:#17251D"><span>Outreach messages</span><span style="font-family:Georgia,serif;color:#8B7355">logged</span></div>
    <div style="display:flex;justify-content:space-between;padding:8px 0;border-bottom:1px solid #E5E2DC;font-size:12px;color:#17251D"><span>CRM follow-ups</span><span style="font-family:Georgia,serif;color:#8B7355">logged</span></div>
    <div style="display:flex;justify-content:space-between;padding:8px 0;font-size:12px;color:#17251D"><span>Publishing / property tasks</span><span style="font-family:Georgia,serif;color:#8B7355">logged</span></div>
  </div>
  <div style="font-size:11px;color:#5A5A5A;font-style:italic;text-align:center;margin-top:16px">Before the working day ends — untracked activity does not exist.</div>
</div>`,
      },
      {
        stepNumber: 2,
        title: "Track the KPI targets",
        description:
          "Know the weekly numbers: twenty-plus sourcing calls, fifty-plus investor outreach messages, thirty-plus CRM follow-ups, three-plus meetings, five of five daily logs, two articles across nine channels, on-time report.",
        illustration: `<div style="padding:28px;background:#F8F7F4;border:1px solid #E5E2DC;font-family:'Helvetica Neue',system-ui,sans-serif">
  <div style="font-size:11px;letter-spacing:0.2em;text-transform:uppercase;color:#8B7355;margin-bottom:16px">THE WEEKLY NUMBERS</div>
  <div style="background:#FFFFFF;border:1px solid #E5E2DC;padding:8px 22px;max-width:480px;margin:0 auto">
    <div style="display:flex;justify-content:space-between;padding:8px 0;border-bottom:1px solid #E5E2DC;font-size:12px;color:#17251D"><span>Sourcing calls</span><span style="font-family:Georgia,serif;font-size:14px;color:#8B7355">20+</span></div>
    <div style="display:flex;justify-content:space-between;padding:8px 0;border-bottom:1px solid #E5E2DC;font-size:12px;color:#17251D"><span>Investor outreach messages</span><span style="font-family:Georgia,serif;font-size:14px;color:#8B7355">50+</span></div>
    <div style="display:flex;justify-content:space-between;padding:8px 0;border-bottom:1px solid #E5E2DC;font-size:12px;color:#17251D"><span>CRM follow-ups</span><span style="font-family:Georgia,serif;font-size:14px;color:#8B7355">30+</span></div>
    <div style="display:flex;justify-content:space-between;padding:8px 0;border-bottom:1px solid #E5E2DC;font-size:12px;color:#17251D"><span>Meetings booked</span><span style="font-family:Georgia,serif;font-size:14px;color:#8B7355">3+</span></div>
    <div style="display:flex;justify-content:space-between;padding:8px 0;border-bottom:1px solid #E5E2DC;font-size:12px;color:#17251D"><span>Daily logs filed</span><span style="font-family:Georgia,serif;font-size:14px;color:#8B7355">5 of 5</span></div>
    <div style="display:flex;justify-content:space-between;padding:8px 0;border-bottom:1px solid #E5E2DC;font-size:12px;color:#17251D"><span>Articles across nine channels</span><span style="font-family:Georgia,serif;font-size:14px;color:#8B7355">2</span></div>
    <div style="display:flex;justify-content:space-between;padding:8px 0;font-size:12px;color:#17251D"><span>Weekly report on time</span><span style="font-family:Georgia,serif;font-size:14px;color:#8B7355">Fri 17:00</span></div>
  </div>
  <div style="font-size:11px;color:#5A5A5A;font-style:italic;text-align:center;margin-top:16px">Know the numbers before the week starts — score honestly at the end of it.</div>
</div>`,
      },
      {
        stepNumber: 3,
        title: "Compile the weekly report",
        description:
          "Pipeline summary, buyer activity, seller activity, outreach numbers, KPI status, blockers, next week's top three priorities — plus the publishing annex with article links, slug ids and screenshots.",
        illustration: `<div style="padding:28px;background:#F8F7F4;border:1px solid #E5E2DC;font-family:'Helvetica Neue',system-ui,sans-serif">
  <div style="font-size:11px;letter-spacing:0.2em;text-transform:uppercase;color:#8B7355;margin-bottom:16px">SEVEN SECTIONS + THE PUBLISHING ANNEX</div>
  <div style="display:grid;grid-template-columns:1fr 1fr;gap:3px 18px;max-width:540px;margin:0 auto;font-size:11px">
    <div style="padding:5px 0;border-bottom:1px solid #E5E2DC;color:#17251D"><span style="font-family:Georgia,serif;color:#C9A87C">1</span> Pipeline summary</div>
    <div style="padding:5px 0;border-bottom:1px solid #E5E2DC;color:#17251D"><span style="font-family:Georgia,serif;color:#C9A87C">5</span> KPI status</div>
    <div style="padding:5px 0;border-bottom:1px solid #E5E2DC;color:#17251D"><span style="font-family:Georgia,serif;color:#C9A87C">2</span> Buyer activity</div>
    <div style="padding:5px 0;border-bottom:1px solid #E5E2DC;color:#17251D"><span style="font-family:Georgia,serif;color:#C9A87C">6</span> Blockers</div>
    <div style="padding:5px 0;border-bottom:1px solid #E5E2DC;color:#17251D"><span style="font-family:Georgia,serif;color:#C9A87C">3</span> Seller activity</div>
    <div style="padding:5px 0;border-bottom:1px solid #E5E2DC;color:#17251D"><span style="font-family:Georgia,serif;color:#C9A87C">7</span> Next week's top three</div>
    <div style="padding:5px 0;border-bottom:1px solid #E5E2DC;color:#17251D"><span style="font-family:Georgia,serif;color:#C9A87C">4</span> Outreach numbers</div>
    <div style="padding:5px 0;background:#17251D;color:#F8F7F4"><span style="font-family:Georgia,serif;color:#C9A87C">+</span> Publishing annex</div>
  </div>
  <div style="font-size:11px;color:#5A5A5A;font-style:italic;text-align:center;margin-top:16px">Article links, slug ids and enquiry screenshots ride with the report.</div>
</div>`,
      },
      {
        stepNumber: 4,
        title: "Score the traffic lights",
        description:
          "Green: at or above every target. Amber: below target. Red: under half. The scorecard is filed with the report — honest colours, every week.",
        illustration: `<div style="padding:28px;background:#F8F7F4;border:1px solid #E5E2DC;font-family:'Helvetica Neue',system-ui,sans-serif">
  <div style="font-size:11px;letter-spacing:0.2em;text-transform:uppercase;color:#8B7355;margin-bottom:18px">TRAFFIC LIGHTS — HONEST COLOURS, EVERY WEEK</div>
  <div style="display:flex;gap:12px;max-width:520px;margin:0 auto">
    <div style="flex:1;background:#FFFFFF;border:1px solid #E5E2DC;padding:16px 12px;text-align:center"><div style="width:26px;height:26px;border-radius:50%;background:#4B6B4E;margin:0 auto 10px auto"></div><div style="font-family:Georgia,serif;font-size:14px;color:#17251D">Green</div><div style="font-size:10px;color:#5A5A5A;margin-top:5px">At or above every target</div></div>
    <div style="flex:1;background:#FFFFFF;border:1px solid #E5E2DC;padding:16px 12px;text-align:center"><div style="width:26px;height:26px;border-radius:50%;background:#B08D3F;margin:0 auto 10px auto"></div><div style="font-family:Georgia,serif;font-size:14px;color:#17251D">Amber</div><div style="font-size:10px;color:#5A5A5A;margin-top:5px">Below target</div></div>
    <div style="flex:1;background:#FFFFFF;border:1px solid #E5E2DC;padding:16px 12px;text-align:center"><div style="width:26px;height:26px;border-radius:50%;background:#8C4A3F;margin:0 auto 10px auto"></div><div style="font-family:Georgia,serif;font-size:14px;color:#17251D">Red</div><div style="font-size:10px;color:#5A5A5A;margin-top:5px">Under half — triggers a structured conversation</div></div>
  </div>
  <div style="font-size:11px;color:#5A5A5A;font-style:italic;text-align:center;margin-top:18px">The scorecard is filed with the report — the colours protect your income.</div>
</div>`,
      },
      {
        stepNumber: 5,
        title: "Submit by Friday 17:00",
        description:
          "The structured written report reaches the Principal every Friday by 17:00 by email or WhatsApp. Late reports are amber by definition; missing reports are red.",
        illustration: `<div style="padding:28px;background:#F8F7F4;border:1px solid #E5E2DC;font-family:'Helvetica Neue',system-ui,sans-serif">
  <div style="font-size:11px;letter-spacing:0.2em;text-transform:uppercase;color:#8B7355;margin-bottom:18px">THE DEADLINE</div>
  <div style="display:flex;align-items:center;justify-content:center;gap:16px">
    <div style="background:#17251D;padding:18px 28px;text-align:center"><div style="font-family:Georgia,serif;font-size:26px;color:#F8F7F4">17:00</div><div style="font-size:9px;letter-spacing:0.15em;text-transform:uppercase;color:#C9A87C;margin-top:6px">Friday</div></div>
    <div style="max-width:260px">
      <div style="font-size:12px;color:#17251D;line-height:1.8">On time → scored honestly<br/>Late → <span style="color:#8B7355;font-family:Georgia,serif">Amber by definition</span><br/>Missing → <span style="font-family:Georgia,serif">Red</span></div>
    </div>
  </div>
  <div style="font-size:11px;color:#5A5A5A;font-style:italic;text-align:center;margin-top:18px">The structured written report reaches the Principal every Friday — email or WhatsApp.</div>
</div>`,
      },
      {
        stepNumber: 6,
        title: "Present the monthly review",
        description:
          "Verifiable output. A thirty-minute pipeline review call each month: you present every deal, every buyer and every KPI; the Principal responds and priorities are set together.",
        illustration: `<div style="padding:28px;background:#F8F7F4;border:1px solid #E5E2DC;font-family:'Helvetica Neue',system-ui,sans-serif">
  <div style="font-size:11px;letter-spacing:0.2em;text-transform:uppercase;color:#8B7355;margin-bottom:16px">THE MONTHLY PIPELINE REVIEW — 30 MINUTES</div>
  <div style="display:flex;gap:14px;max-width:540px;margin:0 auto">
    <div style="flex:1;background:#FFFFFF;border:1px solid #E5E2DC;padding:16px 18px">
      <div style="font-size:9px;letter-spacing:0.16em;text-transform:uppercase;color:#8B7355;margin-bottom:10px">YOU PRESENT</div>
      <div style="font-size:11px;color:#17251D;line-height:1.9">Every deal and its stage<br/>Every buyer and seller<br/>Every KPI for the month</div>
    </div>
    <div style="flex:1;background:#17251D;padding:16px 18px">
      <div style="font-size:9px;letter-spacing:0.16em;text-transform:uppercase;color:#C9A87C;margin-bottom:10px">WE DECIDE</div>
      <div style="font-size:11px;color:#F8F7F4;line-height:1.9">The Principal responds<br/>Blockers are removed<br/>Priorities are set together</div>
    </div>
  </div>
  <div style="font-size:11px;color:#5A5A5A;font-style:italic;text-align:center;margin-top:16px">Reporting is what keeps a nine-month pipeline alive.</div>
</div>`,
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
      { id: "M11-Q6", question: "What must the weekly report carry beyond the seven sections?", options: ["The publishing annex", "A doctor's note", "The firm's accounts", "A personal essay"], correctIndex: 0, explanation: "Article links, slug ids, screenshots and enquiry logs." },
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
        illustration: `<div style="padding:28px;background:#F8F7F4;border:1px solid #E5E2DC;font-family:'Helvetica Neue',system-ui,sans-serif">
  <div style="font-size:11px;letter-spacing:0.2em;text-transform:uppercase;color:#8B7355;margin-bottom:18px">THE ACCESS GATE</div>
  <div style="display:flex;align-items:center;justify-content:center;gap:12px">
    <div style="background:#FFFFFF;border:1px solid #E5E2DC;padding:16px 22px;text-align:center"><div style="font-family:Georgia,serif;font-size:13px;color:#17251D">NDA signed</div><div style="font-size:9px;color:#5A5A5A;margin-top:4px">copy retained</div></div>
    <div style="color:#8B7355;font-size:16px">→</div>
    <div style="background:#17251D;padding:16px 22px;text-align:center"><div style="font-family:Georgia,serif;font-size:13px;color:#F8F7F4">Access granted</div><div style="font-size:9px;color:#C9A87C;margin-top:4px">deals · data · systems</div></div>
  </div>
  <div style="font-size:11px;color:#5A5A5A;font-style:italic;text-align:center;margin-top:18px">No deal information, investor data or system access precedes the signed NDA.</div>
</div>`,
      },
      {
        stepNumber: 2,
        title: "Learn what must never be shared",
        description:
          "Deal details, investor names, deal values and property situations never leave the transaction — not to family, friends or other agents. Nothing about active deals on social media without authorisation.",
        illustration: `<div style="padding:28px;background:#F8F7F4;border:1px solid #E5E2DC;font-family:'Helvetica Neue',system-ui,sans-serif">
  <div style="font-size:11px;letter-spacing:0.2em;text-transform:uppercase;color:#8B7355;margin-bottom:16px">NEVER LEAVES THE TRANSACTION</div>
  <div style="background:#FFFFFF;border:1px solid #E5E2DC;padding:16px 24px;max-width:460px;margin:0 auto">
    <div style="display:flex;gap:10px;align-items:baseline;padding:7px 0;border-bottom:1px solid #E5E2DC"><span style="font-family:Georgia,serif;font-size:14px;color:#C9A87C">01</span><span style="font-size:12px;color:#17251D">Deal details</span></div>
    <div style="display:flex;gap:10px;align-items:baseline;padding:7px 0;border-bottom:1px solid #E5E2DC"><span style="font-family:Georgia,serif;font-size:14px;color:#C9A87C">02</span><span style="font-size:12px;color:#17251D">Investor names</span></div>
    <div style="display:flex;gap:10px;align-items:baseline;padding:7px 0;border-bottom:1px solid #E5E2DC"><span style="font-family:Georgia,serif;font-size:14px;color:#C9A87C">03</span><span style="font-size:12px;color:#17251D">Deal values</span></div>
    <div style="display:flex;gap:10px;align-items:baseline;padding:7px 0"><span style="font-family:Georgia,serif;font-size:14px;color:#C9A87C">04</span><span style="font-size:12px;color:#17251D">Property situations</span></div>
  </div>
  <div style="font-size:11px;color:#5A5A5A;font-style:italic;text-align:center;margin-top:16px">Not to family, friends or other agents — and nothing about active deals on social media without authorisation.</div>
</div>`,
      },
      {
        stepNumber: 3,
        title: "Apply publishing confidentiality",
        description:
          "Articles and listings may discuss markets, yields and trends. They must never name an off-market property, reveal an active mandate's exact terms, or identify a client without written clearance from the Principal.",
        illustration: `<div style="padding:28px;background:#F8F7F4;border:1px solid #E5E2DC;font-family:'Helvetica Neue',system-ui,sans-serif">
  <div style="font-size:11px;letter-spacing:0.2em;text-transform:uppercase;color:#8B7355;margin-bottom:16px">PERMITTED VS PROHIBITED — IN PRINT</div>
  <div style="display:flex;gap:12px;max-width:560px;margin:0 auto">
    <div style="flex:1;background:#FFFFFF;border:1px solid #E5E2DC;padding:16px 18px"><div style="font-size:9px;letter-spacing:0.14em;text-transform:uppercase;color:#8B7355;margin-bottom:8px">PERMITTED</div><div style="font-family:Georgia,serif;font-size:12px;color:#17251D;line-height:1.7">"Grade A office yields in Westlands have tightened to 7.2% this quarter…"</div></div>
    <div style="flex:1;background:#FFFFFF;border:1px solid #E5E2DC;padding:16px 18px"><div style="font-size:9px;letter-spacing:0.14em;text-transform:uppercase;color:#5A5A5A;margin-bottom:8px">PROHIBITED</div><div style="font-family:Georgia,serif;font-size:12px;color:#5A5A5A;line-height:1.7;text-decoration:line-through">"We are advising on the sale of Uchumi House at KES 450M…"</div><div style="font-size:10px;color:#8B7355;margin-top:8px">Names an off-market property — written clearance required.</div></div>
  </div>
  <div style="font-size:11px;color:#5A5A5A;font-style:italic;text-align:center;margin-top:16px">Markets, yields and trends — yes. Named properties and mandate terms — never without clearance.</div>
</div>`,
      },
      {
        stepNumber: 4,
        title: "Confirm non-circumvention",
        description:
          "You do not transact around the firm. Leads from your published articles are Murivest leads with your credit attached — a private side deal is a breach of the associate agreement, and legal action follows.",
        illustration: `<div style="padding:28px;background:#F8F7F4;border:1px solid #E5E2DC;font-family:'Helvetica Neue',system-ui,sans-serif">
  <div style="font-size:11px;letter-spacing:0.2em;text-transform:uppercase;color:#8B7355;margin-bottom:18px">THE SANCTIONED PATH — NO BYPASS</div>
  <div style="display:flex;align-items:center;justify-content:center;gap:10px">
    <div style="background:#FFFFFF;border:1px solid #E5E2DC;padding:14px 20px;text-align:center"><div style="font-family:Georgia,serif;font-size:13px;color:#17251D">Lead</div><div style="font-size:9px;color:#5A5A5A;margin-top:3px">from your article</div></div>
    <div style="color:#8B7355;font-size:16px">→</div>
    <div style="background:#17251D;padding:14px 20px;text-align:center"><div style="font-family:Georgia,serif;font-size:13px;color:#F8F7F4">Murivest</div><div style="font-size:9px;color:#C9A87C;margin-top:3px">your credit attached</div></div>
    <div style="color:#8B7355;font-size:16px">→</div>
    <div style="background:#FFFFFF;border:1px solid #E5E2DC;padding:14px 20px;text-align:center"><div style="font-family:Georgia,serif;font-size:13px;color:#17251D">Deal</div><div style="font-size:9px;color:#5A5A5A;margin-top:3px">allocation record pays you</div></div>
  </div>
  <div style="display:flex;align-items:center;justify-content:center;gap:10px;margin-top:14px">
    <div style="background:#F8F7F4;border:1px dashed #C9A87C;padding:10px 18px;text-align:center"><div style="font-family:Georgia,serif;font-size:12px;color:#5A5A5A;text-decoration:line-through">Side deal — around the firm</div></div>
    <span style="font-size:10px;color:#8B7355;letter-spacing:0.12em">BREACH · LEGAL ACTION</span>
  </div>
  <div style="font-size:11px;color:#5A5A5A;font-style:italic;text-align:center;margin-top:16px">Article-generated leads are Murivest leads with your credit attached.</div>
</div>`,
      },
      {
        stepNumber: 5,
        title: "Handle client data correctly",
        description:
          "Client data is handled under Kenya's Data Protection Act 2019: collect only what is needed, store it in the system, share it only inside the transaction, and delete it when the purpose ends.",
        illustration: `<div style="padding:28px;background:#F8F7F4;border:1px solid #E5E2DC;font-family:'Helvetica Neue',system-ui,sans-serif">
  <div style="font-size:11px;letter-spacing:0.2em;text-transform:uppercase;color:#8B7355;margin-bottom:16px">DATA PROTECTION ACT 2019 — FOUR RULES</div>
  <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;max-width:520px;margin:0 auto">
    <div style="background:#FFFFFF;border:1px solid #E5E2DC;padding:12px 14px"><div style="font-family:Georgia,serif;font-size:13px;color:#C9A87C;margin-bottom:4px">01</div><div style="font-size:11px;color:#17251D">Collect only what is needed</div></div>
    <div style="background:#FFFFFF;border:1px solid #E5E2DC;padding:12px 14px"><div style="font-family:Georgia,serif;font-size:13px;color:#C9A87C;margin-bottom:4px">02</div><div style="font-size:11px;color:#17251D">Store it in the system</div></div>
    <div style="background:#FFFFFF;border:1px solid #E5E2DC;padding:12px 14px"><div style="font-family:Georgia,serif;font-size:13px;color:#C9A87C;margin-bottom:4px">03</div><div style="font-size:11px;color:#17251D">Share it only inside the transaction</div></div>
    <div style="background:#FFFFFF;border:1px solid #E5E2DC;padding:12px 14px"><div style="font-family:Georgia,serif;font-size:13px;color:#C9A87C;margin-bottom:4px">04</div><div style="font-size:11px;color:#17251D">Delete it when the purpose ends</div></div>
  </div>
  <div style="font-size:11px;color:#5A5A5A;font-style:italic;text-align:center;margin-top:16px">Every piece of client data you touch is governed by the Act.</div>
</div>`,
      },
      {
        stepNumber: 6,
        title: "When in doubt, ask",
        description:
          "Verifiable output. The decision rule: do not do anything you would not be comfortable explaining to the Principal or to a client. When in doubt — ask before acting, every time.",
        illustration: `<div style="padding:36px;background:#F8F7F4;border:1px solid #E5E2DC;font-family:'Helvetica Neue',system-ui,sans-serif">
  <div style="max-width:420px;margin:0 auto;text-align:center;padding:26px 20px;background:#FFFFFF;border:1px solid #E5E2DC">
    <div style="font-family:Georgia,serif;font-size:16px;color:#5A5A5A;margin-bottom:14px">?</div>
    <div style="font-family:Georgia,serif;font-size:20px;color:#17251D;margin-bottom:14px">When in doubt, ask.</div>
    <div style="width:44px;height:2px;background:#C9A87C;margin:0 auto 14px auto"></div>
    <div style="font-size:11px;color:#5A5A5A;line-height:1.7">Do nothing you would not be comfortable explaining to the Principal or to a client — and ask before acting, every time.</div>
  </div>
</div>`,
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

  // ── M13 — Revenue, commission, compensation & career system ──
  {
    code: "M13",
    moduleNumber: 13,
    title: "Revenue attribution, commission, compensation & career management",
    subtitle: "How Murivest measures company revenue, employee contribution, commission, targets and progression",
    description:
      "This module explains the live Murivest revenue and performance system: how collected company revenue differs from attributed revenue and employee commission, how contribution shares are approved, how compensation agreements are versioned, and how every employee can inspect their own private performance record.",
    duration: "45 min",
    mandatory: true,
    passMark: 80,
    maxAttempts: 3,
    pointsBase: 100,
    pointsFirstAttemptBonus: 50,
    pointsPerfectBonus: 25,
    learningObjectives: [
      "Separate company revenue, employee attributed revenue and employee commission in every calculation.",
      "Explain why only verified eligible collections generate commission, including partial collections.",
      "Describe the six contribution roles and the 100% attribution schedule approval rule.",
      "Explain versioned compensation agreements, fixed salary vs commission, and historical rate snapshots.",
      "Use the My Performance portal to inspect personal contribution, commission, targets and career progress.",
      "Explain how approval separation, audit logs, targets/KPIs and documented promotion reviews protect financial integrity.",
    ],
    processFlow: [
      {
        stepNumber: 1,
        title: "Identify the three financial concepts",
        description:
          "Never use one figure in place of another: company revenue is the eligible fee Murivest actually collects; employee attributed revenue is collected revenue × approved attribution share and is used for revenue-target tracking; Associate Capital Analyst commission is 3% of the collected Murivest fee (not attributed revenue), while other grades follow the commission basis in their approved compensation agreement. The underlying property transaction value is not Murivest revenue.",
        illustration: `<div style="padding:24px;background:#F8F7F4;border:1px solid #E5E2DC;font-family:'Helvetica Neue',system-ui,sans-serif"><div style="font-size:11px;letter-spacing:0.18em;text-transform:uppercase;color:#8B7355;margin-bottom:12px">THREE SEPARATE MEASURES</div><div style="font-family:Georgia,serif;font-size:14px;color:#17251D;line-height:1.8">Collected Murivest fee (company revenue)<br/>× approved attribution share = attributed revenue (for revenue targets)<br/>Associate commission = 3% × collected Murivest fee<br/>Other grades = agreement basis × approved rate</div><div style="font-size:11px;color:#5A5A5A;font-style:italic;margin-top:12px">Company retained after commissions is not net profit — it is before other expenses and taxes.</div></div>`,
      },
      {
        stepNumber: 2,
        title: "Verify collections before commission",
        description:
          "A completed deal or an issued invoice is not collected revenue. Finance records invoices and receipts, then verifies each receipt. Partial collections recognise only the collected portion and generate a proportional ledger snapshot; later receipts generate additional snapshots without duplicating earlier ones. Refunds and reversals create new auditable adjustment entries.",
      },
      {
        stepNumber: 3,
        title: "Approve the full attribution schedule",
        description:
          "Every deal records an originator, client/property and revenue source. Contributions are allocated across origination, investor acquisition, client conversion, deal execution, negotiation and closing. Shares must total exactly 100% unless management explicitly records a firm-retained unallocated share. Approved allocations are immutable except through a controlled amendment that logs previous value, new value, reason, user and timestamp.",
      },
      {
        stepNumber: 4,
        title: "Approve commission and record payment",
        description:
          "Verified collections matched to approved attribution and an approved compensation agreement create commission ledger snapshots with the rate and agreement version in force. Commission approval is a separate permission from payment; you cannot approve your own commission. Finance can record partial or full payments with an M-Pesa/bank reference and reverse a payment with an audit trail.",
      },
      {
        stepNumber: 5,
        title: "Use your private performance portal",
        description:
          "Open My Performance to see My Overview, My Revenue Contribution, My Deals & Attribution, My Commission, My Targets, My Career Progress and My Statements. You can register a lead, track your originating and assigned deals, request an attribution correction, and download or print your personal statements. You cannot see another employee's confidential compensation or commission.",
      },
      {
        stepNumber: 6,
        title: "Connect targets, career and compensation",
        description:
          "Management sets group, department and individual targets and configures scorecard weights per position. Promotion requires documented performance assessment, training, recommendation, management approval and an effective date. Promotions never automatically rewrite historical commission or change an existing rate without a new approved compensation agreement version. Associates remain commission-based at 3% with no fixed monthly salary; salaried grades have guideline salary ranges and recorded fixed salary in their individual agreement.",
      },
    ],
    lessons: [
      {
        id: "M13-1",
        title: "Revenue recognition, attribution and commission formulas",
        duration: "12 min",
        content: `**Company revenue** is the eligible fee Murivest actually collects and that finance verifies. A property's transaction value is never Murivest revenue. For example, a KES 100,000,000 sale at a KES 2,000,000 fee produces KES 2,000,000 company revenue only when collected; if only KES 1,000,000 has been received, only KES 1,000,000 is recognised for commission at that stage.

**Employee attributed revenue** = verified eligible collected company revenue × approved attribution share. If an employee has 40% attribution of KES 1,000,000 collected, their attributed revenue is KES 400,000.

**Employee commission** follows the commission basis in the approved compensation agreement. For an Associate Capital Analyst at 3%, commission is KES 30,000 on KES 1,000,000 collected Murivest fee — not 3% of attributed revenue; their KES 400,000 attributed revenue (with 40% attribution) is used only to measure revenue targets. Other grades use attributed revenue × the applicable agreement rate. Total employee commissions deducted from collected company revenue shows the amount retained by Murivest before other operating expenses and taxes — it is not net profit.

**Rates by grade:** Associate Capital Analyst 3% commission-based with no fixed salary or retainer; Capital Analyst 3% (salary guideline KES 55,000–70,000); Senior Capital Analyst 5% (75,000–100,000); Capital Manager 8% (100,000–130,000); Senior Capital Manager 10% (130,000–180,000); Principal, Capital & Investments 15% (180,000+ negotiable). Actual salary is always the individually approved agreement amount.

**Versioning:** each compensation agreement has an agreement version and effective date. Commission snapshots keep the rate and version in force at the collection date, so later promotions or new agreements never overwrite history.`,
      },
      {
        id: "M13-2",
        title: "Contribution roles, approvals and controlled amendments",
        duration: "12 min",
        content: `Every deal uses six contribution roles: **origination, investor acquisition, client conversion, deal execution, negotiation and closing**. The starting reference weights are 25%, 10%, 20%, 20%, 10% and 15%, but they are allocation guidance — management approves the actual schedule for each transaction. Multiple employees can share a role and one employee can hold multiple roles, provided the approved schedule is valid.

The original originator is recorded permanently on the deal and must not lose origination credit when a deal is escalated. The analyst handling the escalated transaction is recorded separately for conversion, execution, negotiation or closing.

**Approval rule:** proposed shares include every contributor's role and share. Approved shares must total exactly 100%, unless management explicitly records a firm-retained unallocated share, which is displayed separately. The system does not silently clamp shares by iteration order.

**Immutability:** once approved, allocations cannot be silently edited. A controlled amendment requires the previous value, new value, reason, user and timestamp and is written to the audit log. Employees can request an attribution correction from My Deals & Attribution; management decides whether to approve an amendment.`,
      },
      {
        id: "M13-3",
        title: "Collections, commission ledger, approvals and payments",
        duration: "11 min",
        content: `**Invoices, collections and reconciliation.** Finance creates invoice records and records each receipt (bank transfer, M-Pesa, cash, cheque or other) with amount, currency, exchange rate, reporting value, reference and proof reference. Receipts begin as pending verification. Only verified eligible collections generate commission; disputed receipts do not.

**Partial collections** create proportional commission snapshots. A second receipt creates a separate snapshot for the remaining amount; idempotency prevents duplicating the same collection calculation. Refunds and reversals are recorded as new auditable entries rather than silently deleting history.

**Commission statuses** show the workflow: draft, pending attribution approval, pending collection, eligible, pending commission approval, approved, partially paid, paid, rejected, reversed or disputed. Approval and payment are separate permissions; an employee cannot approve their own commission. Payment records support partial or full payouts with a reference and reversal history.

**Separation of records:** deal commissions live in the commission ledger and payment history; fixed salary, bonuses, other compensation and deductions live in compensation records; work-log rate-card earnings remain in the existing work-log/wallet system. The three categories are displayed separately and never double-counted.`,
      },
      {
        id: "M13-4",
        title: "Using the portal, targets and career progression",
        duration: "10 min",
        content: `**My Performance** is your private employee portal. My Overview summarises attributed revenue, commission earned/approved/paid/outstanding, target achievement, active and completed deals, leads originated, clients converted, current grade and next milestone with month/quarter/year/lifetime filters. My Revenue Contribution shows the transaction-by-transaction breakdown by role; My Commission contains your commission statement and status explanations; My Statements combines commission and compensation payment records, while My Wallet keeps work-log earnings separate. You can export CSV or print/save PDF statements.

**My Deals & Attribution** lets you register a lead or opportunity (permanent origination credit is recorded) and request attribution corrections. Employees cannot edit approved revenue figures or another employee's attribution.

**Targets & KPIs** support group, department and individual targets across monthly, quarterly and annual periods, plus lead generation, client conversion, transaction completion and property-management service targets. Management keeps target history by suspending or archiving instead of deleting. Performance scorecards use configurable weights (default revenue 40%, new business 20%, conversion/execution 15%, client retention/service 15%, reporting/operations 10%) that must total 100%.

**Career progression** tracks current grade, appointment date, salary range and commission rate, performance history, training, recommendations, MD approval and effective date. Promotion is never automatic and existing rates are not changed without a new approved agreement.`,
      },
    ],
    keyTerms: [
      { term: "Company revenue", definition: "Eligible Murivest fee actually collected and verified — never the property transaction value." },
      { term: "Employee attributed revenue", definition: "Verified collected eligible company revenue multiplied by the employee's approved attribution share; used for revenue-target tracking and contribution performance." },
      { term: "Employee commission", definition: "Associate Capital Analyst: collected Murivest fee × the approved commission rate (not attributed revenue). Other grades: the commission basis recorded in their approved compensation agreement × the applicable rate." },
      { term: "Compensation agreement version", definition: "A dated version of employment classification, fixed salary, commission rate and basis; historical commission snapshots retain the version in force." },
      { term: "Attribution schedule", definition: "The complete set of employee contribution roles and shares for a deal, which must total 100% or 100% less an explicit firm-retained share." },
      { term: "Commission ledger snapshot", definition: "An immutable per-collection calculation record generated from verified collections, approved attribution and approved compensation terms." },
      { term: "Partial collection", definition: "A verified payment of part of an invoice; only the collected portion generates proportional attribution and commission." },
      { term: "Controlled amendment", definition: "An authorised, audited change to an approved attribution or financial record that records previous value, new value, reason, user and timestamp." },
      { term: "Approval separation", definition: "Creation, revenue verification, attribution approval, commission approval and payment are controlled by separate permissions; an employee cannot approve their own commission." },
    ],
    assessmentQuestions: [
      { id: "M13-Q1", question: "A property sells for KES 100,000,000 and Murivest's agreed fee is KES 2,000,000. What is Murivest's commissionable company revenue before collection?", options: ["KES 100,000,000", "KES 2,000,000 when eligible fee is collected and verified", "KES 50,000,000", "The employee's salary"], correctIndex: 1, explanation: "Company revenue is the eligible fee actually collected and verified, never the transaction value. Before collection it is only expected/contracted revenue." },
      { id: "M13-Q2", question: "Murivest collects KES 1,000,000. An Associate Capital Analyst has 40% approved attribution and a 3% rate. What is their commission?", options: ["KES 400,000", "KES 12,000", "KES 30,000", "KES 40,000"], correctIndex: 2, explanation: "Associate commission = 3% × collected Murivest fee KES 1,000,000 = KES 30,000. Their attributed revenue (KES 400,000) is used only to check revenue targets, not to calculate commission." },
      { id: "M13-Q3", question: "Murivest invoices KES 2,000,000 but has received and verified only KES 1,000,000. What commission is generated at this stage?", options: ["Commission on the full KES 2,000,000", "No commission until the invoice is issued", "Commission proportionally on the collected KES 1,000,000 only", "Commission on the property transaction value"], correctIndex: 2, explanation: "Only verified eligible collections generate commission; partial collections recognise only the collected portion and later receipts generate additional snapshots without duplication." },
      { id: "M13-Q4", question: "What is the Associate Capital Analyst compensation structure?", options: ["KES 2,000 monthly salary plus 1%", "Commission-based at 3%, with no fixed monthly salary or retainer", "KES 55,000 basic salary plus 15%", "Fixed salary only with no commission"], correctIndex: 1, explanation: "Associates are commission-based at 3% with no fixed monthly salary and no retainer; any KES 2,000 monthly payment is prohibited." },
      { id: "M13-Q5", question: "What must an approved attribution schedule total?", options: ["Any amount up to 100% with silent clamping", "Exactly 100%, unless management explicitly records a firm-retained unallocated share", "Always less than 50%", "Whatever balances the leaderboard"], correctIndex: 1, explanation: "Allocations must be validated against the full schedule: 100%, or 100% less an explicitly authorised unallocated firm-retained share." },
      { id: "M13-Q6", question: "An Associate originates a lead that is later escalated to a senior analyst. What happens to origination credit?", options: ["It is deleted automatically", "The senior analyst takes 100%", "The original originator remains permanently recorded while the handler is separately recorded for their roles", "It moves to the client"], correctIndex: 2, explanation: "Origination credit never disappears on escalation; the original originator is permanent and the escalated handler is separately recorded." },
      { id: "M13-Q7", question: "Which statement about commission rates and history is correct?", options: ["A promotion automatically rewrites all previous commission entries", "Historical ledger snapshots retain the rate and agreement version in force when the collection was verified", "Rates are never recorded anywhere", "Every employee automatically receives 15%"], correctIndex: 1, explanation: "Compensation is versioned; historical snapshots retain the applicable rate and agreement version. New terms require a new approved agreement version." },
      { id: "M13-Q8", question: "Who may approve and pay a commission entry?", options: ["The same employee who earned it, without restriction", "Approval and payment are separate permissions, and an employee cannot approve their own commission", "Any staff member by editing the ledger directly", "The client who paid the fee"], correctIndex: 1, explanation: "Approval is gated by commission.approve, payment by commission.pay, and self-approval is blocked; ledger writes are controlled server-side." },
      { id: "M13-Q9", question: "Which of these is a valid source of commission entitlement?", options: ["A completed deal even if unpaid", "An issued invoice not yet collected", "A verified eligible collection matched to approved attribution and approved compensation", "An expected pipeline fee"], correctIndex: 2, explanation: "Only eligible, verified collections matched to approved attribution and approved compensation generate commission ledger entries." },
      { id: "M13-Q10", question: "What is required for a promotion under the revised framework?", options: ["Reaching a target automatically promotes the employee", "Documented performance assessment, training, recommendation, management approval and an effective date", "Only a leaderboard score", "A verbal request at any time"], correctIndex: 1, explanation: "Promotion is never automatic: it requires documented performance assessment, training, a recommendation, management approval and an effective date; compensation changes separately through a new agreement version." },
    ],
    resources: [DOCS.commissionCard, DOCS.careerFramework],
    completionBadge: "📊 Revenue & Performance Certified",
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