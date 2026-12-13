// src/lib/creTerms.ts
// Murivest · Commercial Real Estate Terms — revised course data
// Used by the Commercial Real Estate Terms course page
// (/app/training/commercial-real-estate-terms) and the courses landing
// card on /app/training.
//
// Revised course model:
//   • CRE_TERMS — all 24 terms, each now carrying a Murivest worked
//     example, a formula pill where the term is a calculation, and a
//     self-contained branded HTML showcase (rendered on the course page
//     with dangerouslySetInnerHTML — no external CSS or images needed).
//   • CRE_MODULE_INTROS — a presentation banner for each of the 4 modules.
//   • CRE_QUIZZES — 5 quiz questions per module (20 total) with answer
//     explanations and a related term card to revise.
//   • MODULE_ORDER — canonical module order, shared with the page.

// ── SHOWCASE HELPERS ──────────────────────────────────────────────
// Tiny string builders for the inline HTML showcases. Brand tokens
// match the Murivest design system (deep green / cream / gold).
const MV = {
  deep: "#1C2B1E",
  green: "#17251D",
  cream: "#F5F2ED",
  paper: "#FAF8F3",
  gold: "#8B6C2A",
  goldL: "#C9A87C",
  sand: "#C4B49A",
  line: "#DDD6C8",
  dim: "#2E4033",
} as const;

const mvLabel = (text: string) =>
  `<div style="font-size:9px;font-weight:700;letter-spacing:.16em;text-transform:uppercase;color:${MV.goldL};margin-bottom:10px;">${text}</div>`;

const mvBox = (kicker: string, value: string, accent = false) =>
  `<div style="flex:1;min-width:0;background:${accent ? MV.cream : MV.paper};border:${accent ? `1px solid ${MV.goldL}` : "1px solid transparent"};border-radius:8px;padding:8px 10px;text-align:center;">` +
  `<div style="font-size:9px;font-weight:700;letter-spacing:.1em;text-transform:uppercase;color:${MV.gold};">${kicker}</div>` +
  `<div style="font-size:14px;font-weight:700;margin-top:2px;color:${accent ? MV.gold : MV.deep};">${value}</div>` +
  `</div>`;

const mvOp = (symbol: string) =>
  `<div style="align-self:center;flex:none;font-size:16px;font-weight:700;color:${MV.goldL};padding:0 2px;">${symbol}</div>`;

const mvRow = (cells: string) =>
  `<div style="display:flex;align-items:stretch;gap:6px;">${cells}</div>`;

const mvBar = (name: string, pct: number, value: string) =>
  `<div style="margin-top:6px;">` +
  `<div style="display:flex;justify-content:space-between;gap:8px;font-size:10px;"><span style="color:${MV.sand};">${name}</span><span style="flex:none;font-weight:700;color:${MV.cream};">${value}</span></div>` +
  `<div style="margin-top:3px;height:8px;border-radius:99px;background:${MV.dim};overflow:hidden;"><div style="width:${pct}%;height:8px;background:${MV.goldL};"></div></div>` +
  `</div>`;

const mvPill = (text: string) =>
  `<span style="display:inline-block;background:${MV.goldL};color:${MV.deep};border-radius:99px;padding:3px 10px;font-size:11px;font-weight:700;">${text}</span>`;

const mvChips = (chips: string[]) =>
  `<div style="display:flex;flex-wrap:wrap;gap:5px;">${chips
    .map(
      (c) =>
        `<span style="background:${MV.dim};border-radius:99px;padding:2px 9px;font-size:10px;font-weight:600;color:${MV.cream};">${c}</span>`,
    )
    .join("")}</div>`;

const mvCol = (name: string, value: string, heightPx: number) =>
  `<div style="flex:1;display:flex;flex-direction:column;justify-content:flex-end;text-align:center;min-width:0;">` +
  `<div style="font-size:10px;font-weight:700;color:${MV.goldL};">${value}</div>` +
  `<div style="height:${heightPx}px;margin-top:2px;background:${MV.dim};border-top:3px solid ${MV.goldL};border-radius:4px 4px 0 0;"></div>` +
  `<div style="font-size:9px;color:${MV.sand};margin-top:4px;">${name}</div>` +
  `</div>`;

const mvFrame = (title: string, body: string, note?: string) =>
  `<div style="background:${MV.green};border:1px solid ${MV.line};border-radius:12px;padding:14px;color:${MV.cream};font-size:12px;line-height:1.45;">` +
  mvLabel(title) +
  body +
  (note ? `<div style="margin-top:10px;font-size:10.5px;color:${MV.sand};">${note}</div>` : "") +
  `</div>`;

const mvBanner = (num: string, title: string, tagline: string, chips: string[]) =>
  `<div style="background:${MV.green};border:1px solid ${MV.line};border-radius:12px;padding:14px 16px;color:${MV.cream};display:flex;flex-wrap:wrap;align-items:center;gap:14px;">` +
  `<div style="font-size:26px;font-weight:700;line-height:1;color:${MV.goldL};">${num}</div>` +
  `<div style="flex:1;min-width:180px;"><div style="font-size:13px;font-weight:700;">${title}</div><div style="font-size:11px;color:${MV.sand};margin-top:2px;">${tagline}</div></div>` +
  mvChips(chips) +
  `</div>`;

// ── TYPES ─────────────────────────────────────────────────────────
export interface CreTerm {
  term: string;
  category: string;
  definition: string;
  /** One-line formula where the term is a calculation (shown as a code pill). */
  formula?: string;
  /** Murivest-flavoured worked example shown under the definition. */
  example?: string;
  /** Self-contained branded HTML showcase rendered under the card content. */
  illustration: string;
}

export interface CreQuizQuestion {
  id: string;
  category: string;
  prompt: string;
  options: string[];
  correctIndex: number;
  explanation: string;
  /** Term card to revise when the answer was missed. */
  relatedTerm: string;
}

export const MODULE_ORDER = [
  "Investment",
  "Leasing",
  "Valuation & Market",
  "Tenure & Legal",
];

// ── COMMERCIAL REAL ESTATE TERMS ──────────────────────────────────
// Quick-reference glossary every Murivest analyst should know cold —
// investment maths, lease structures, market measures and Kenyan tenure.
export const CRE_TERMS: CreTerm[] = [
  // ── Investment ────────────────────────────────────────────────
  {
    term: "Net Operating Income (NOI)",
    category: "Investment",
    definition: "The income a property produces after operating expenses (management, maintenance, insurance, vacant-unit costs) but before debt payments and depreciation. The starting point of every commercial valuation.",
    formula: "NOI = gross rent − operating expenses",
    example: "Rent of KSh 100m less KSh 25m of management, maintenance, insurance and vacant-unit costs gives NOI of KSh 75m — debt service never touches it.",
    illustration: mvFrame(
      "NOI · from gross rent to operating income",
      mvRow(mvBox("Gross rent", "100") + mvOp("−") + mvBox("Operating costs", "25") + mvOp("=") + mvBox("NOI", "75", true)),
      "Before debt service and depreciation — the starting point of every commercial valuation.",
    ),
  },
  {
    term: "Capitalisation Rate (Cap Rate)",
    category: "Investment",
    definition: "NOI divided by the property's value. It is the yield investors accept for that risk class — prime offices command lower cap rates than secondary retail.",
    formula: "Cap rate = NOI ÷ value × 100",
    example: "NOI of KSh 8m on a KSh 100m value is an 8% cap rate; a prime office node might trade at 6.5% while secondary retail sits near 9.5%.",
    illustration: mvFrame(
      "Cap rate · NOI ÷ value",
      mvRow(
        mvBox("NOI", "KSh 8m") +
          mvOp("÷") +
          mvBox("Value", "KSh 100m") +
          mvOp("=") +
          `<div style="align-self:center;flex:none;">${mvPill("8.0%")}</div>`,
      ) +
        mvBar("Prime offices — lower cap, higher value", 45, "6.5%") +
        mvBar("Secondary retail — higher cap", 70, "9.5%"),
      "Lower cap rate means investors accept less yield for a safer asset — and pay more for it.",
    ),
  },
  {
    term: "Gross Rent Multiplier (GRM)",
    category: "Investment",
    definition: "Purchase price divided by gross annual rent. A fast cross-check of value: a KSh 50m building renting at KSh 5m a year has a GRM of 10 — roughly a 10% gross yield before costs.",
    formula: "GRM = purchase price ÷ gross annual rent",
    example: "KSh 50m purchase ÷ KSh 5m gross annual rent = GRM 10 — roughly a 10% gross yield before costs.",
    illustration: mvFrame(
      "GRM · price ÷ gross rent",
      mvRow(
        mvBox("Purchase price", "KSh 50m") +
          mvOp("÷") +
          mvBox("Gross annual rent", "KSh 5m") +
          mvOp("=") +
          `<div style="align-self:center;flex:none;">${mvPill("GRM 10")}</div>`,
      ) + mvBar("Roughly a gross yield before costs", 50, "10%"),
      "A fast cross-check of value — never a substitute for NOI maths.",
    ),
  },
  {
    term: "Yield",
    category: "Investment",
    definition: "Return expressed as a percentage of value or cost. Passing yield uses current rent; reversionary yield uses the market rent once leases reset — the gap between them is where value is made or lost.",
    example: "Contract rent implies a 7.5% passing yield; leases resetting to market push reversionary to 9% — that 1.5-point gap is the deal's embedded upside.",
    illustration: mvFrame(
      "Passing vs reversionary yield",
      mvBar("Passing — current contract rent", 62, "7.5%") +
        mvBar("Reversionary — market rent after leases reset", 78, "9.0%"),
      "The gap between the bars is the reversionary upside — where value is made or lost.",
    ),
  },
  {
    term: "Cash-on-Cash Return",
    category: "Investment",
    definition: "Annual pre-tax cash flow divided by the cash actually invested (deposit plus costs). It measures the return on the investor's own money, separate from borrowing effects.",
    formula: "Cash-on-cash = annual pre-tax cash flow ÷ cash invested",
    example: "KSh 10m of deposit and costs throwing off KSh 2m a year pre-tax is a 20% cash-on-cash return.",
    illustration: mvFrame(
      "Cash-on-cash return",
      mvRow(
        mvBox("Annual pre-tax cash flow", "KSh 2m") +
          mvOp("÷") +
          mvBox("Cash invested · deposit + costs", "KSh 10m") +
          mvOp("=") +
          `<div style="align-self:center;flex:none;">${mvPill("20%")}</div>`,
      ),
      "Return on the investor's own money — kept separate from borrowing effects.",
    ),
  },
  {
    term: "Internal Rate of Return (IRR)",
    category: "Investment",
    definition: "The annualised discount rate that makes a project's net present value zero over the whole hold period, counting every rent, cost and the eventual sale price.",
    example: "KSh 100m in, KSh 12m net rent for five years, KSh 145m exit — IRR is the single rate that makes all of it net to zero NPV.",
    illustration: mvFrame(
      "IRR · the whole-hold return",
      mvRow(mvBox("Year 0 · Invest", "−100") + mvBox("Years 1–4 · Net rent", "+12 / yr") + mvBox("Year 5 · Sale", "+145", true)),
      "One annualised rate sets every rent, cost and the eventual sale against the outlay to a zero NPV.",
    ),
  },
  // ── Leasing ───────────────────────────────────────────────────
  {
    term: "Gross Lease",
    category: "Leasing",
    definition: "The tenant pays one rent figure and the landlord carries most outgoings — property rates, insurance and structural costs. Simpler for tenants, riskier for landlords when costs rise.",
    example: "Older gross leases leave the landlord carrying rates, insurance and structure — when service costs spike, net income takes the hit.",
    illustration: mvFrame(
      "Gross lease · one rent, landlord carries",
      mvRow(mvBox("Tenant pays", "One rent figure") + mvOp("→") + mvBox("Landlord carries", "Rates · insurance · structure")),
      "Simpler for tenants, riskier for landlords when service costs rise.",
    ),
  },
  {
    term: "Net Lease (Triple Net / NNN)",
    category: "Leasing",
    definition: "The tenant pays the base rent plus taxes, insurance and maintenance on top. In Kenyan practice this is usually collected as rent plus a service charge, keeping the landlord's income cleaner.",
    example: "Modern Kenyan commercial leases are effectively net: rent plus service charge billed together and reconciled to actual spend.",
    illustration: mvFrame(
      "Net lease (NNN) · tenant carries the extras",
      mvRow(mvBox("Base rent", "KSh 100") + mvOp("+") + mvBox("Taxes · insurance · maintenance", "On top")),
      "In Kenyan practice usually collected as rent plus a service charge — the landlord's income stays cleaner.",
    ),
  },
  {
    term: "Service Charge",
    category: "Leasing",
    definition: "The tenant's contribution to shared costs — security, lighting, lifts, cleaning, common-area repairs — usually reconciled periodically against actual spend. Murivest's lease fee basis is one month's rent less any service charge already included in it.",
    example: "Rent quoted at KSh 350,000 with KSh 50,000 service charge inside it — the Murivest lease fee is one month's rent less that KSh 50,000.",
    illustration: mvFrame(
      "Service charge · shared costs",
      mvChips(["Security", "Cleaning", "Lifts", "Lighting", "Common-area repairs"]) +
        `<div style="margin-top:8px;">${mvPill("Billed with rent · reconciled to actual spend")}</div>`,
      "Murivest fee basis: one month's rent less any service charge already included in it.",
    ),
  },
  {
    term: "Rent Review & Escalation",
    category: "Leasing",
    definition: "How rent increases during a lease: a fixed percentage, a CPI-style index link, or an open-market review at set intervals. Escalation clauses protect the landlord's real income over long leases.",
    example: "KSh 100,000 rent escalating 8% a year reaches about KSh 136,000 by year five, protecting the landlord's real income.",
    illustration: mvFrame(
      "Rent review & escalation",
      `<div style="display:flex;align-items:flex-end;gap:10px;">` +
        mvCol("Yr 1 · KSh 100k", "100", 30) +
        mvCol("Yr 2 · +10%", "110", 42) +
        mvCol("Yr 3 · +10%", "121", 54) +
        `</div>` +
        `<div style="margin-top:10px;">${mvChips(["Fixed %", "CPI index", "Open-market review"])}</div>`,
      "Escalation clauses protect the landlord's real income over long leases.",
    ),
  },
  {
    term: "Lock-in & Break Clause",
    category: "Leasing",
    definition: "A lock-in bars early exit for a minimum period; a break clause is the tenant's (or landlord's) right to end the lease early at a defined date, usually after notice and sometimes a penalty.",
    example: "A three-year lock-in followed by a break clause on six months' notice — flexibility with a defined price.",
    illustration: mvFrame(
      "Lock-in & break clause",
      `<div style="display:flex;height:14px;margin-top:2px;">` +
        `<div style="flex:3;background:${MV.goldL};border-radius:6px 0 0 6px;"></div>` +
        `<div style="flex:2;background:${MV.dim};border-left:2px dashed ${MV.paper};border-radius:0 6px 6px 0;"></div>` +
        `</div>` +
        `<div style="display:flex;font-size:9.5px;font-weight:700;letter-spacing:.06em;margin-top:5px;"><div style="flex:3;color:${MV.goldL};">LOCK-IN — NO EXIT</div><div style="flex:2;color:${MV.sand};">BREAK POINT · NOTICE</div></div>`,
      "A lock-in bars early exit; a break clause ends the lease at a defined date — usually on notice, sometimes with a penalty.",
    ),
  },
  {
    term: "Tenancy vs Licence to Occupy",
    category: "Leasing",
    definition: "A tenancy grants an exclusive right to occupy for a term; a licence is only a personal permission to use space. The distinction decides security of tenure, registrability and lender comfort.",
    example: "A co-working desk is a licence; a five-year lease of an entire floor is a tenancy — different security, different lender comfort.",
    illustration: mvFrame(
      "Tenancy vs licence to occupy",
      `<div style="display:flex;align-items:stretch;gap:6px;">` +
        `<div style="flex:1;background:${MV.paper};color:${MV.deep};border-radius:8px;padding:9px;"><div style="font-size:9px;font-weight:700;letter-spacing:.08em;color:${MV.gold};">TENANCY</div><div style="font-size:10.5px;margin-top:3px;">Exclusive possession · fixed term · registrable · lender-friendly</div></div>` +
        `<div style="align-self:center;flex:none;font-weight:700;color:${MV.goldL};">vs</div>` +
        `<div style="flex:1;border:1px dashed ${MV.sand};border-radius:8px;padding:9px;"><div style="font-size:9px;font-weight:700;letter-spacing:.08em;color:${MV.sand};">LICENCE</div><div style="font-size:10.5px;margin-top:3px;">Personal permission only · revocable · no security of tenure</div></div>` +
        `</div>`,
      "The distinction decides security of tenure, registrability and lender comfort.",
    ),
  },
  // ── Valuation & market ────────────────────────────────────────
  {
    term: "Market Rent (ERV)",
    category: "Valuation & Market",
    definition: "The estimated open-market rent for the space — the Estimated Rental Value used in valuations and rent reviews. Contract rent below market rent means reversionary growth is built in.",
    example: "A tenant paying KSh 90 against a node ERV of KSh 115 has reversionary growth waiting at the next review.",
    illustration: mvFrame(
      "Market rent (ERV)",
      mvBar("Contract rent — in place today", 58, "KSh 90") +
        mvBar("ERV — the open market today", 78, "KSh 115"),
      "Contract rent below ERV means reversionary growth is already built into the lease.",
    ),
  },
  {
    term: "Occupancy & Vacancy Rate",
    category: "Valuation & Market",
    definition: "Occupied space as a share of total lettable area. A 90% office occupancy in a node signals landlords can push rents; rising vacancy shifts it to a tenants' market.",
    example: "A node holding 90% occupancy with no new completions hands landlords the confidence to push asking rents.",
    illustration: mvFrame(
      "Occupancy & vacancy",
      `<div style="display:flex;gap:5px;margin-top:2px;">${Array.from({ length: 10 })
        .map((_, i) =>
          i < 9
            ? `<div style="flex:1;height:26px;border-radius:6px;background:${MV.goldL};"></div>`
            : `<div style="flex:1;height:26px;border-radius:6px;border:1px dashed ${MV.sand};"></div>`,
        )
        .join("")}</div>` +
        `<div style="display:flex;justify-content:space-between;font-size:10px;font-weight:700;margin-top:6px;"><span style="color:${MV.goldL};">90% OCCUPIED</span><span style="color:${MV.sand};">10% VACANT</span></div>`,
      "High occupancy against thin supply hands landlords pricing power; rising vacancy flips it to a tenants' market.",
    ),
  },
  {
    term: "Absorption",
    category: "Valuation & Market",
    definition: "The rate at which space is leased or sold in a period, usually square metres per quarter. Strong absorption against thin new supply reliably lifts rents.",
    example: "A quarter absorbing 12,000 m² against 4,000 m² of new supply is tightening — expect rents to lift.",
    illustration: mvFrame(
      "Absorption · space taken per quarter",
      `<div style="display:flex;align-items:flex-end;gap:10px;">` +
        mvCol("Q1", "6.0k m²", 24) +
        mvCol("Q2", "8.2k m²", 32) +
        mvCol("Q3", "9.6k m²", 40) +
        mvCol("Q4", "12.0k m²", 48) +
        `</div>`,
      "Strong take-up against thin new supply reliably lifts rents.",
    ),
  },
  {
    term: "WALE / WALT",
    category: "Valuation & Market",
    definition: "Weighted Average Lease Expiry — the average years remaining on leases, weighted by rent. Investors pay premiums for long WALE because the income is secure for longer.",
    formula: "WALE = Σ (lease term remaining × rent share)",
    example: "Leases of 3 years (60% of rent) and 7 years (40%) give a WALE of 4.6 years — weighted by rent, not lease count.",
    illustration: mvFrame(
      "WALE · weighted by rent, not by count",
      mvBar("Lease A · 3 yrs remaining · 60% of rent", 60, "3 yrs") +
        mvBar("Lease B · 7 yrs remaining · 40% of rent", 40, "7 yrs") +
        `<div style="margin-top:8px;">${mvPill("3 × 0.6 + 7 × 0.4 = 4.6 years")}</div>`,
      "Investors pay premiums for long WALE — the income is secure for longer.",
    ),
  },
  {
    term: "Floor Efficiency",
    category: "Valuation & Market",
    definition: "Lettable area divided by gross floor area. Columns, cores and common areas eat into it — 80–85% is efficient for offices; below that, tenants pay for space they cannot use.",
    formula: "Efficiency = lettable area ÷ gross floor area × 100",
    example: "1,000 m² gross with 820 m² lettable is 82% efficient — healthy; 65% means tenants are funding cores and columns.",
    illustration: mvFrame(
      "Floor efficiency",
      `<div style="border:1px dashed ${MV.sand};border-radius:8px;padding:10px;margin-top:2px;">` +
        `<div style="font-size:9px;font-weight:700;letter-spacing:.1em;color:${MV.sand};">GROSS FLOOR AREA · 1,000 M²</div>` +
        `<div style="margin-top:6px;background:${MV.paper};color:${MV.deep};border-radius:6px;padding:8px;">` +
        `<div style="font-size:9px;font-weight:700;letter-spacing:.1em;color:${MV.gold};">NET LETTABLE · 820 M²</div>` +
        `<div style="margin-top:6px;border:1px dashed ${MV.goldL};border-radius:4px;padding:4px 6px;font-size:9.5px;font-weight:700;color:${MV.gold};">DEAD SPACE — CORE · COLUMNS · CIRCULATION</div>` +
        `</div></div>`,
      "Efficient offices run 80–85%; below that tenants are paying for space they cannot use.",
    ),
  },
  {
    term: "Prime Frontage",
    category: "Valuation & Market",
    definition: "Visibility and passing footfall on the best street frontage. Ground-floor retail with prime frontage lets at large premiums over identical space set back or on upper floors.",
    example: "Ground-floor retail on a busy frontage can let at double the rate of identical space on the third floor.",
    illustration: mvFrame(
      "Prime frontage",
      `<div style="display:flex;align-items:stretch;gap:6px;margin-top:2px;">` +
        `<div style="flex:1;background:${MV.paper};color:${MV.deep};border-radius:8px;padding:9px;text-align:center;"><div style="font-size:9px;font-weight:700;letter-spacing:.08em;color:${MV.gold};">GROUND FLOOR · PRIME FRONTAGE</div><div style="font-size:13px;font-weight:700;margin-top:3px;">+ premium</div></div>` +
        `<div style="align-self:center;flex:none;font-weight:700;color:${MV.goldL};">vs</div>` +
        `<div style="flex:1;border:1px dashed ${MV.sand};border-radius:8px;padding:9px;text-align:center;"><div style="font-size:9px;font-weight:700;letter-spacing:.08em;color:${MV.sand};">UPPER FLOOR · SAME BUILDING</div><div style="font-size:13px;font-weight:700;margin-top:3px;">discount</div></div>` +
        `</div>`,
      "Ground-floor retail on the best frontage lets at large premiums over identical space set back or above.",
    ),
  },
  // ── Tenure & legal ────────────────────────────────────────────
  {
    term: "Freehold",
    category: "Tenure & Legal",
    definition: "Absolute ownership of land and improvements, subject to law and planning controls. The strongest tenure — but in Kenyan cities most commercial land is leasehold from the state or county.",
    example: "Freehold is absolute ownership — but most Nairobi commercial parcels are state or county leasehold, so value turns on remaining term.",
    illustration: mvFrame(
      "Freehold · absolute ownership",
      `<div style="background:${MV.paper};color:${MV.deep};border-radius:8px;padding:9px;margin-top:2px;">` +
        `<div style="font-size:9px;font-weight:700;letter-spacing:.08em;color:${MV.gold};">FREEHOLD TITLE</div>` +
        `<div style="font-size:10.5px;margin-top:3px;">Land and improvements owned outright — subject only to law and planning controls</div></div>`,
      "The strongest tenure — but most Kenyan urban commercial land is leasehold from the state or county.",
    ),
  },
  {
    term: "Leasehold",
    category: "Tenure & Legal",
    definition: "Ownership for a fixed term (commonly 99 or 66 years) granted by the government or a freeholder. Remaining term matters: lenders and buyers discount leases with short unexpired terms.",
    example: "A 99-year lease with 62 years unexpired finances easily; one with 20 left invites lender discounts.",
    illustration: mvFrame(
      "Leasehold · remaining term is value",
      `<div style="margin-top:2px;">` +
        `<div style="font-size:10px;color:${MV.sand};">99-YEAR TERM</div>` +
        `<div style="display:flex;height:14px;border-radius:99px;overflow:hidden;margin-top:4px;background:${MV.dim};">` +
        `<div style="flex:37;"></div><div style="flex:62;background:${MV.goldL};"></div></div>` +
        `<div style="display:flex;justify-content:space-between;font-size:9.5px;margin-top:4px;"><span style="color:${MV.sand};">37 yrs used</span><span style="font-weight:700;color:${MV.goldL};">62 yrs unexpired</span></div></div>`,
      "Lenders and buyers discount short unexpired terms — remaining term is a value input, not a footnote.",
    ),
  },
  {
    term: "Ground Rent",
    category: "Tenure & Legal",
    definition: "The annual payment a leasehold owner makes to the freeholder or state for the land itself, separate from council rates. Arrears can put the lease at risk, so buyers check for a clearance certificate.",
    example: "Annual ground rent to the state sits outside council rates; arrears risk the lease, so searches confirm a clearance certificate.",
    illustration: mvFrame(
      "Ground rent",
      mvRow(mvBox("Leasehold owner", "Pays annually") + mvOp("→") + mvBox("Freeholder / state", "For the land itself")) +
        `<div style="margin-top:8px;">${mvChips(["Separate from council rates", "Arrears risk the lease"])}</div>`,
      "Buyers check a ground-rent clearance certificate before completion.",
    ),
  },
  {
    term: "Title Deed & Title Search",
    category: "Tenure & Legal",
    definition: "Kenya's registered proof of ownership, verified through an official search at the lands registry. A search confirms the owner, size, tenure — and any charges or encumbrances before money changes hands.",
    example: "Before any money moves, run the official search — owner, size, tenure and every charge. Undisclosed encumbrances kill deals.",
    illustration: mvFrame(
      "Title deed & official search",
      (
        [
          ["Owner", "Verified"],
          ["Size", "Verified"],
          ["Tenure", "Verified"],
          ["Charges & encumbrances", "Listed"],
        ] as [string, string][]
      )
        .map(
          ([k, v]) =>
            `<div style="display:flex;justify-content:space-between;background:${MV.dim};border-radius:6px;padding:5px 9px;font-size:10.5px;margin-top:4px;"><span>${k}</span><span style="font-weight:700;color:${MV.goldL};">${v}</span></div>`,
        )
        .join(""),
      "Verified at the lands registry before money changes hands — the search shows every charge on the title.",
    ),
  },
  {
    term: "Sectional Title",
    category: "Tenure & Legal",
    definition: "Individual ownership of a unit (office, shop, apartment) within a multi-unit development under the Sectional Properties Act, plus a share of the common areas. It is how strata/commercial units are sold separately.",
    example: "An office suite sold as sectional title carries its own title plus a share of common areas under the Sectional Properties Act.",
    illustration: mvFrame(
      "Sectional title",
      `<div style="display:grid;grid-template-columns:1fr 1fr;gap:5px;margin-top:2px;">` +
        Array.from({ length: 4 })
          .map(
            (_, i) =>
              `<div style="background:${MV.paper};color:${MV.deep};border-radius:6px;padding:7px;text-align:center;font-size:10.5px;font-weight:700;">Unit ${i + 1} · owned</div>`,
          )
          .join("") +
        `</div>` +
        `<div style="margin-top:5px;background:${MV.dim};border-radius:6px;padding:6px;text-align:center;font-size:10.5px;">Common areas — owned in share</div>`,
      "Under the Sectional Properties Act — how strata and commercial units are sold separately.",
    ),
  },
  {
    term: "Charge / Encumbrance",
    category: "Tenure & Legal",
    definition: "A mortgage or legal claim registered against a title — typically a bank loan secured on the property. It must be discharged on repayment; undisclosed encumbrances are a classic deal-breaker.",
    example: "A bank charge on the title must be discharged on repayment — the official search shows it before money changes hands.",
    illustration: mvFrame(
      "Charge / encumbrance",
      `<div style="display:flex;align-items:stretch;gap:6px;margin-top:2px;">` +
        `<div style="flex:1;background:${MV.paper};color:${MV.deep};border-radius:8px;padding:9px;"><div style="font-size:9px;font-weight:700;letter-spacing:.08em;color:${MV.gold};">TITLE</div><div style="font-size:10.5px;margin-top:3px;">Ownership registered at the lands registry</div></div>` +
        `<div style="flex:1;border:1px solid ${MV.goldL};border-radius:8px;padding:9px;"><div style="font-size:9px;font-weight:700;letter-spacing:.08em;color:${MV.goldL};">+ BANK CHARGE</div><div style="font-size:10.5px;margin-top:3px;">Loan secured on the property</div></div>` +
        `</div>`,
      "Discharged on repayment — searched for before money changes hands. Undisclosed encumbrances kill deals.",
    ),
  },
];

// ── MODULE PRESENTATION BANNERS ───────────────────────────────────
// One branded showcase banner per module, rendered at the top of each panel.
export const CRE_MODULE_INTROS: Record<string, { illustration: string }> = {
  Investment: {
    illustration: mvBanner(
      "01",
      "Investment Maths",
      "NOI, cap rates, GRM, yields and IRR — the numbers every deal is judged by.",
      ["NOI", "Cap rate", "GRM", "Yield", "IRR"],
    ),
  },
  Leasing: {
    illustration: mvBanner(
      "02",
      "Lease Structures",
      "How rent is packed, escalated, charged — and how tenants exit.",
      ["Gross", "Net NNN", "Service charge", "Escalation", "Breaks"],
    ),
  },
  "Valuation & Market": {
    illustration: mvBanner(
      "03",
      "Market Measures",
      "Reading a node — rents, occupancy, absorption, WALE and efficiency.",
      ["ERV", "Occupancy", "Absorption", "WALE", "Efficiency"],
    ),
  },
  "Tenure & Legal": {
    illustration: mvBanner(
      "04",
      "Kenyan Tenure & Legal",
      "Titles, terms, ground rent and charges under Kenyan law.",
      ["Freehold", "Leasehold", "Ground rent", "Searches", "Sectional title"],
    ),
  },
};

// ── QUIZZES ───────────────────────────────────────────────────────
// 5 questions per module (20 total). The course page shuffles both the
// question order and the option order on every attempt, and records the
// best score per module (plus the full-course exam) in localStorage.
export const CRE_QUIZZES: Record<string, CreQuizQuestion[]> = {
  Investment: [
    {
      id: "inv-1",
      category: "Investment",
      prompt: "Net Operating Income (NOI) is calculated…",
      options: [
        "After operating expenses but before debt payments and depreciation",
        "After debt payments and depreciation",
        "Before any operating expenses are deducted",
        "After income tax and depreciation",
      ],
      correctIndex: 0,
      explanation: "NOI strips operating costs — management, maintenance, insurance, vacant-unit costs — but stops before debt service and depreciation. It is a property-level measure, not an investor-cash measure.",
      relatedTerm: "Net Operating Income (NOI)",
    },
    {
      id: "inv-2",
      category: "Investment",
      prompt: "A building produces NOI of KSh 12m and is valued at KSh 160m. What is its cap rate?",
      options: ["5.0%", "7.5%", "10.0%", "12.0%"],
      correctIndex: 1,
      explanation: "12 ÷ 160 = 7.5% — the yield investors accept for that risk class. Prime assets trade at lower cap rates, secondary at higher.",
      relatedTerm: "Capitalisation Rate (Cap Rate)",
    },
    {
      id: "inv-3",
      category: "Investment",
      prompt: "A building was bought at KSh 50m and rents for KSh 5m gross a year. Its GRM is…",
      options: ["5", "10", "15", "50"],
      correctIndex: 1,
      explanation: "50 ÷ 5 = GRM 10 — roughly a 10% gross yield before costs. GRM is a fast screen, not a valuation.",
      relatedTerm: "Gross Rent Multiplier (GRM)",
    },
    {
      id: "inv-4",
      category: "Investment",
      prompt: "A passing yield is calculated using…",
      options: [
        "The current contract rent in place",
        "The market rent once leases reset",
        "Last year's audited rent",
        "Rent including service-charge recoveries",
      ],
      correctIndex: 0,
      explanation: "Passing yield uses current rent; reversionary yield uses the market rent after leases reset. The gap between them is where value is made or lost.",
      relatedTerm: "Yield",
    },
    {
      id: "inv-5",
      category: "Investment",
      prompt: "A deal generates KSh 2m annual pre-tax cash flow on KSh 10m of cash invested. The cash-on-cash return is…",
      options: ["2%", "10%", "20%", "50%"],
      correctIndex: 2,
      explanation: "2 ÷ 10 = 20% — the return on the investor's own money (deposit plus costs), separate from any borrowing effects.",
      relatedTerm: "Cash-on-Cash Return",
    },
  ],
  Leasing: [
    {
      id: "lea-1",
      category: "Leasing",
      prompt: "Under a triple-net (NNN) lease the tenant pays…",
      options: [
        "One all-in rent figure and nothing else",
        "Base rent plus taxes, insurance and maintenance on top",
        "Base rent only; the landlord pays everything",
        "Rent plus the landlord's debt service",
      ],
      correctIndex: 1,
      explanation: "NNN stacks taxes, insurance and maintenance on the base rent. In Kenyan practice it is usually collected as rent plus a service charge, keeping the landlord's income cleaner.",
      relatedTerm: "Net Lease (Triple Net / NNN)",
    },
    {
      id: "lea-2",
      category: "Leasing",
      prompt: "A service charge is best described as…",
      options: [
        "The landlord's profit margin on a lease",
        "A rent discount for reliable tenants",
        "The tenant's contribution to shared costs like security, cleaning and lifts",
        "A statutory tax paid to the county",
      ],
      correctIndex: 2,
      explanation: "It covers shared costs — security, lighting, lifts, cleaning, common-area repairs — and is usually reconciled periodically against actual spend.",
      relatedTerm: "Service Charge",
    },
    {
      id: "lea-3",
      category: "Leasing",
      prompt: "Murivest's lease fee basis is…",
      options: [
        "One month's rent less any service charge already included in it",
        "Two months' rent flat on every deal",
        "A percentage of the tenant's fit-out budget",
        "One month's rent plus the annual service charge",
      ],
      correctIndex: 0,
      explanation: "The fee is one month's rent less any service charge already included in that rent — always check the quotation before quoting a fee.",
      relatedTerm: "Service Charge",
    },
    {
      id: "lea-4",
      category: "Leasing",
      prompt: "The main purpose of an escalation clause in a long lease is to…",
      options: [
        "Let the tenant exit early without penalty",
        "Protect the landlord's real income as costs and inflation rise",
        "Cap the landlord's returns over the term",
        "Transfer insurance obligations to the tenant",
      ],
      correctIndex: 1,
      explanation: "Escalation — a fixed percentage, a CPI-style index, or an open-market review — keeps rent rising with costs over long leases.",
      relatedTerm: "Rent Review & Escalation",
    },
    {
      id: "lea-5",
      category: "Leasing",
      prompt: "The key difference between a tenancy and a licence to occupy is that…",
      options: [
        "A licence grants exclusive possession for a fixed term",
        "A tenancy is always the cheaper option",
        "A licence is only a personal permission to use space, without exclusive possession",
        "They are identical in Kenyan law",
      ],
      correctIndex: 2,
      explanation: "A tenancy grants exclusive possession for a term and carries security of tenure; a licence is only a personal permission — the distinction decides registrability and lender comfort.",
      relatedTerm: "Tenancy vs Licence to Occupy",
    },
  ],
  "Valuation & Market": [
    {
      id: "val-1",
      category: "Valuation & Market",
      prompt: "In Kenyan valuation practice, ERV stands for…",
      options: [
        "Estimated Rental Value — the open-market rent for the space",
        "Effective Rate of Valuation",
        "Encumbrance and Rent Verification",
        "Expected Revenue per Year",
      ],
      correctIndex: 0,
      explanation: "ERV is the estimated open-market rent used in valuations and rent reviews. Contract rent below ERV means reversionary growth is built in.",
      relatedTerm: "Market Rent (ERV)",
    },
    {
      id: "val-2",
      category: "Valuation & Market",
      prompt: "Office occupancy in a node rises to 90%. What does that typically signal?",
      options: [
        "Landlords can push rents",
        "A tenants' market is forming",
        "Rents must fall to fill the remaining space",
        "The node is in structural decline",
      ],
      correctIndex: 0,
      explanation: "High occupancy against thin supply hands landlords pricing power; rising vacancy shifts leverage to tenants.",
      relatedTerm: "Occupancy & Vacancy Rate",
    },
    {
      id: "val-3",
      category: "Valuation & Market",
      prompt: "Lease A has 3 years remaining and pays 60% of a building's rent; Lease B has 7 years and pays 40%. The WALE is…",
      options: ["4.2 years", "4.6 years", "5.0 years", "10.0 years"],
      correctIndex: 1,
      explanation: "(3 × 0.6) + (7 × 0.4) = 4.6 years — WALE is weighted by rent, not by counting leases.",
      relatedTerm: "WALE / WALT",
    },
    {
      id: "val-4",
      category: "Valuation & Market",
      prompt: "A floor is considered efficient for offices when lettable area ÷ gross floor area is roughly…",
      options: ["50–60%", "65–70%", "80–85%", "100%"],
      correctIndex: 2,
      explanation: "80–85% is efficient for offices; below that, tenants are paying for cores, columns and circulation they cannot use.",
      relatedTerm: "Floor Efficiency",
    },
    {
      id: "val-5",
      category: "Valuation & Market",
      prompt: "Absorption measures…",
      options: [
        "The rate at which space is leased or sold in a period",
        "The landlord's net income after costs",
        "The number of tenants who broke their lease",
        "The share of parking bays occupied",
      ],
      correctIndex: 0,
      explanation: "It is the take-up of space per period, usually square metres per quarter. Strong absorption against thin new supply reliably lifts rents.",
      relatedTerm: "Absorption",
    },
  ],
  "Tenure & Legal": [
    {
      id: "ten-1",
      category: "Tenure & Legal",
      prompt: "Most commercial land in Kenyan cities is held as…",
      options: [
        "Freehold granted by the county",
        "Leasehold — commonly 99 or 66 years from the state or a freeholder",
        "Customary tenure",
        "Sectional title by default",
      ],
      correctIndex: 1,
      explanation: "Freehold exists but is rare for urban commercial parcels — most are state or county leaseholds, so remaining term becomes a value input.",
      relatedTerm: "Leasehold",
    },
    {
      id: "ten-2",
      category: "Tenure & Legal",
      prompt: "Buyers check for a ground-rent clearance certificate because…",
      options: [
        "It registers a new charge on the title",
        "Ground-rent arrears can put the lease at risk",
        "It converts leasehold to freehold",
        "It is needed to pay stamp duty",
      ],
      correctIndex: 1,
      explanation: "Ground rent is the annual payment for the land itself, separate from council rates — arrears can put the lease at risk, so a clearance certificate is confirmed before completion.",
      relatedTerm: "Ground Rent",
    },
    {
      id: "ten-3",
      category: "Tenure & Legal",
      prompt: "An official title search at the lands registry confirms…",
      options: [
        "Only the registered owner's name",
        "Owner, size, tenure — and any charges or encumbrances",
        "The property's current market value",
        "The tenant's rent payment history",
      ],
      correctIndex: 1,
      explanation: "The search verifies ownership, size and tenure and lists every charge or encumbrance — before money changes hands.",
      relatedTerm: "Title Deed & Title Search",
    },
    {
      id: "ten-4",
      category: "Tenure & Legal",
      prompt: "Sectional title in Kenya is governed by…",
      options: [
        "The Sectional Properties Act",
        "The Land Control Act",
        "The Employment Act",
        "The Valuers Act",
      ],
      correctIndex: 0,
      explanation: "The Sectional Properties Act allows individual ownership of a unit within a multi-unit development plus a share of the common areas.",
      relatedTerm: "Sectional Title",
    },
    {
      id: "ten-5",
      category: "Tenure & Legal",
      prompt: "A charge registered against a title must be…",
      options: [
        "Renewed annually with the registry",
        "Discharged when the loan is repaid",
        "Transferred to the incoming tenant",
        "Left in place if the owner agrees",
      ],
      correctIndex: 1,
      explanation: "A charge — typically a bank loan secured on the property — must be discharged on repayment. Undisclosed encumbrances are a classic deal-breaker.",
      relatedTerm: "Charge / Encumbrance",
    },
  ],
};

// Leaderboard / rank points awarded per term marked learned on the
// Commercial Real Estate Terms course (see training_course_lesson_progress).
export const CRE_POINTS_PER_LESSON = 5;