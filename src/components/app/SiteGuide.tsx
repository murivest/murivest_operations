import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { useLocation, useNavigate } from "@tanstack/react-router";
import { ChevronLeft, ChevronRight, Compass, X } from "lucide-react";

import { useAuth } from "@/lib/auth";
import {
  getActivePopup,
  releasePopup,
  requestPopup,
  subscribeActivePopup,
} from "@/lib/popupCoordinator";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

// ---------------------------------------------------------------------------
// Murivest site guide — a short popup tour that walks a new user through
// every sidebar section: what lives there, how to create in it, and how to
// operate/achieve in it. The welcome popup also auto-opens on the first
// dashboard visit; the ✕ (or Finish) dismisses it for good, and the compass
// button in the top bar re-opens it at any time.
//
// Steps are anchored to [data-tour="page-header"] (rendered by the shared
// PageHeader on every page) and to the dashboard rank-targets panel, and the
// tour navigates to each section as it goes. Steps for sections the user has
// no permission for are skipped.
// ---------------------------------------------------------------------------

export const SITE_GUIDE_EVENT = "mv:start-site-guide";

type GuideStep = {
  title: string;
  body: string;
  route?: string;
  selector?: string;
  permission?: string;
};

const PAGE_HEADER = '[data-tour="page-header"]';

const RESTRICTED_ROUTES = [
  "/app/dashboard",
  "/app/onboarding",
  "/app/training",
  "/app/settings",
  "/app/email-requests",
  "/app/commission",
];

function buildSteps(can: (permission: string) => boolean, role: string | null): GuideStep[] {
  const all: GuideStep[] = [
    {
      title: "Welcome to Murivest Operations",
      body: "This short guide shows you around every section of the system — where things live, how to create records, and how to get things done. Press Next to begin, or ✕ to skip. You can re-open this guide anytime with the compass button at the top-right.",
    },
    {
      title: "Everything lives in the sidebar",
      body: "The left sidebar is your map, organised into dropdown sections: Clients & CRM, Properties & Deals, Finance & Commissions, Team & Work, Growth & Onboarding, People & Admin, Knowledge & Resources, and your Account. Open as many as you like, use the search box to jump to a section by name, and click a group heading any time to fold it away. Only the sections your role allows are shown.",
      route: "/app/dashboard",
      selector: "#app-navigation",
    },
    {
      title: "Your targets to the next rank",
      body: "This panel is personal to you: your current career rank and exactly what you need to reach the next one — training points, verified revenue, 24 months in rank, mandatory modules, and an approved engagement form — with your live progress against each target.",
      route: "/app/dashboard",
      selector: '[data-tour="rank-targets"]',
    },
    {
      title: "Internal inquiries",
      body: "Leads and enquiries captured by the team. Create one with the button at the top-right, then work it: qualify the prospect, log calls and appointments from the record, and move it through its stages until it converts or closes.",
      route: "/app/inquiries",
      selector: PAGE_HEADER,
      permission: "inquiries.view",
    },
    {
      title: "Website inquiries",
      body: "Enquiries submitted through the public Murivest website land here automatically. Open an inquiry to see the prospect's details, reply and follow up, assign it to a staff member, and track it to conversion. Country tabs split the queue by market.",
      route: "/app/website-inquiries",
      selector: PAGE_HEADER,
      permission: "website_inquiries.view",
    },
    {
      title: "Calls, appointments & follow-ups",
      body: "Your daily CRM rhythm: log every call as it happens, schedule appointments, and set follow-ups so nothing slips. Overdue and due-today items surface on your dashboard — clear them before they age.",
      route: "/app/calls",
      selector: PAGE_HEADER,
      permission: "calls.view",
    },
    {
      title: "Appointments",
      body: "All viewings, meetings and site visits in one calendar. Create with the top-right button, confirm with the client, and update the outcome afterwards so the team sees what happened.",
      route: "/app/appointments",
      selector: PAGE_HEADER,
      permission: "appointments.view",
    },
    {
      title: "Follow-ups",
      body: "Promises you made to clients, with due dates. Add one from any client record or here, then work the pending list top-down — overdue items are flagged red on your dashboard.",
      route: "/app/followups",
      selector: PAGE_HEADER,
      permission: "followups.view",
    },
    {
      title: "Contacts & correspondence",
      body: "Your address book and every email/letter you exchange. Create contacts once and reuse them everywhere; log correspondence against the client so the full history travels with them.",
      route: "/app/contacts",
      selector: PAGE_HEADER,
      permission: "contacts.view",
    },
    {
      title: "Properties & deals",
      body: "The property pipeline. Create a property with the top-right button, complete its details and financials, then move it through internal review, verification and publishing. Only verified properties go live — corrections come back with reviewer notes.",
      route: "/app/properties",
      selector: PAGE_HEADER,
      permission: "properties.view",
    },
    {
      title: "Property portfolio",
      body: "Switch to the Property portfolio tab on the Properties page to explore read-only listings imported from Murivest's configured Sanity content projects. Filter by country, market, asset class, status, price range and currency, then open a listing for its descriptions, photos, metrics, documents and source provenance. Administrators with import permission can refresh the listings with Import latest listings; imports never change the internal property register.",
      route: "/app/properties",
      selector: PAGE_HEADER,
      permission: "properties.view",
    },
    {
      title: "Lettings & auctions",
      body: "Rental listings live under Lettings; auction mandates and bidding administration live under Auction back office and Auction properties. Each keeps its own pipeline, stages and documents separate from sales.",
      route: "/app/lettings",
      selector: PAGE_HEADER,
      permission: "lettings.view",
    },
    {
      title: "Auction properties",
      body: "The public-facing auction catalogue. Properties are prepared here, published for bidding, and their lots and bids are administered from the record.",
      route: "/app/auctions/properties",
      selector: PAGE_HEADER,
      permission: "auctions.view",
    },
    {
      title: "Work log",
      body: "Log the work you actually did — sourcing, publishing, viewings, closings. Verified work-log entries feed your training points, which drive your rank progression.",
      route: "/app/work-log",
      selector: PAGE_HEADER,
      permission: "worklog.view",
    },
    {
      title: "Your commission records",
      body: "Every commission you earn from completed deals, with the calculation behind it. Check each record after a closing; query anything that looks wrong with management before payout.",
      route: "/app/commission",
      selector: PAGE_HEADER,
      permission: "commission.view.own",
    },
    {
      title: "Your wallet",
      body: "Your earnings wallet: balances, payouts and history in one place. Keep it clean by checking records as deals close.",
      route: "/app/wallet",
      selector: PAGE_HEADER,
      permission: "wallet.view",
    },
    {
      title: "Revenue & attribution (admin)",
      body: "Administrators log deals here and allocate employee shares of Murivest's revenue by contribution role. Shares start as pending — verify them from the Deal verification page once the fee has actually been received, and the revenue then counts toward leaderboard ranks.",
      route: "/app/admin/revenue-attribution",
      selector: PAGE_HEADER,
      permission: "training.manage",
    },
    {
      title: "Tasks",
      body: "Work handed to you — or by you. Managers create tasks with the top-right button; assignees update status and comment as work progresses. Overdue tasks are flagged on the dashboard.",
      route: "/app/tasks",
      selector: PAGE_HEADER,
      permission: "tasks.view",
    },
    {
      title: "Outcome briefs",
      body: "Bigger than tasks: management hands out the outcome expected — by a date, or at a daily/weekly/monthly rhythm if create is allowed. Report progress with notes, percentages and evidence links, then submit for verification; your manager confirms the outcome is achieved or returns it.",
      route: "/app/outcomes",
      selector: PAGE_HEADER,
      permission: "outcomes.view",
    },
    {
      title: "Escalations",
      body: "Problems that need senior attention. Escalate early with context; seniors own the resolution and update the record as it moves.",
      route: "/app/escalations",
      selector: PAGE_HEADER,
      permission: "escalations.view",
    },
    {
      title: "Training academy",
      body: "Your career engine. Complete modules, pass the assessments (80%+), and earn points — points plus verified revenue move you up the ranks shown on your dashboard targets. Check the leaderboard to see where you stand firm-wide.",
      route: "/app/training",
      selector: PAGE_HEADER,
      permission: "training.view",
    },
    {
      title: "Your engagement form",
      body: "Every staff member completes the Candidate Engagement & Acceptance Form here — all details, ID/passport photos, acknowledgement and signature. If anything is missing after submission, the form re-opens so you can complete and re-submit it (your assigned manager is the only field you may leave out).",
      route: "/app/onboarding",
    },
    {
      title: "Onboarding management",
      body: "Admins: review submitted engagement forms here, confirm classification and terms in Part K, then approve onboarding and assign a country and supervisor to activate operational access.",
      route: "/app/admin/onboarding",
      selector: PAGE_HEADER,
      permission: "onboarding.manage",
    },
    {
      title: "Daily reports",
      body: "Submit your daily report and read the team's. Consistent reporting is how management sees your week — and it supports your performance record.",
      route: "/app/reports",
      selector: PAGE_HEADER,
      permission: "reports.view",
    },
    {
      title: "MURIVEST_MASTER — live company files",
      body: "The live Microsoft OneDrive company folder is connected here. Browse folders, preview or download files, upload new documents, create folders, and rename, move or delete items according to your permissions. Changes apply directly to the shared OneDrive folder, and the activity history records who changed what.",
      route: "/app/company-files",
      selector: PAGE_HEADER,
      permission: "files.view",
    },
    {
      title: "Knowledge guide & call scripts",
      body: "The playbooks: how Murivest works (Knowledge guide) and word-for-word call scripts that convert. Use them before calls, not after.",
      route: "/app/knowledge",
      selector: PAGE_HEADER,
      permission: "knowledge.view",
    },
    {
      title: "Staff & roles (admin)",
      body: "The Managing Director and administrators manage user accounts here: add users, edit staff profiles (including job title, phone and secondary login email), change roles, deactivate or delete accounts, and send password-change emails.",
      route: "/app/users",
      selector: PAGE_HEADER,
      permission: "users.view",
    },
    {
      title: "Staff performance targets",
      body: "Management defines role-specific KPI targets here — category, period (daily, weekly, monthly or quarterly), target value and unit — and records each employee's actual performance. Staff see only their own active targets and progress on the dashboard; these are performance targets, separate from the career-rank requirements in your personal next-rank panel.",
      route: "/app/targets",
      selector: PAGE_HEADER,
      permission: "targets.manage",
    },
    {
      title: "Countries & markets (admin)",
      body: "Admins configure the country workspaces analysts operate in. Deactivate a country to hide it from dropdowns without deleting its history; reactivate it any time.",
      route: "/app/admin/countries",
      selector: PAGE_HEADER,
      permission: "countries.manage",
    },
    {
      title: "Company online accounts",
      body: "The full scope of Murivest's online presence in one directory: every website, social media profile and online account with its link and username. Passwords stay hidden — only granted content workers can reveal them, and administrators manage accounts and access here.",
      route: "/app/company-accounts",
      selector: PAGE_HEADER,
      permission: "company_accounts.view",
    },
    {
      title: "Settings, secondary email & notifications",
      body: "Your profile and notification preferences live here. Add an optional secondary email (such as Gmail): you can sign in with either your work or secondary email using the same password, and email notifications are copied to both addresses. Password resets requested with either address go to your primary work email. You can also choose delivery methods (email, desktop, in-app) and which events alert you.",
      route: "/app/settings",
      selector: PAGE_HEADER,
    },
    {
      title: "You're ready",
      body: "That's the whole map: create from the top-right button on any list page, work your dashboard queues daily, and use Tasks and Outcome briefs for handed-out work. Re-open this guide anytime with the compass button at the top-right. Welcome aboard!",
    },
  ];

  const restricted = role === "junior_capital_advisor" || role === "applicant";
  return all.filter((step) => {
    if (step.permission && !can(step.permission)) return false;
    if (restricted && step.route && !RESTRICTED_ROUTES.includes(step.route)) return false;
    return true;
  });
}

type Rect = { top: number; left: number; width: number; height: number };

const wait = (ms: number) => new Promise((resolve) => window.setTimeout(resolve, ms));

export function SiteGuide() {
  const { profile, role, can } = useAuth();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const [active, setActive] = useState(false);
  const [index, setIndex] = useState(0);
  const [rect, setRect] = useState<Rect | null>(null);
  const autoCheckedRef = useRef(false);
  const activePopup = useSyncExternalStore(subscribeActivePopup, getActivePopup);
  const pendingStartRef = useRef(false);

  const steps = buildSteps(can, role);
  const step = steps[Math.min(index, steps.length - 1)];
  const storageKey = profile?.id ? `mv-site-guide-done:${profile.id}` : null;

  const quit = (save: boolean) => {
    if (save && storageKey) {
      try {
        window.localStorage.setItem(storageKey, "done");
      } catch {
        // Storage unavailable — the guide will simply show again next time.
      }
    }
    setActive(false);
    setRect(null);
    pendingStartRef.current = false;
    // Hand the popup slot to whatever queued next (e.g. the onboarding
    // reminder that was waiting while the guide was showing).
    releasePopup("site-guide");
  };

  const startTour = useCallback(() => {
    setIndex(0);
    setRect(null);
    setActive(true);
  }, []);

  // Popups take turns (see popupCoordinator): the guide only opens
  // immediately when no other popup is showing; otherwise it queues and
  // starts as soon as the showing popup is done/skipped/closed.
  const start = () => {
    if (requestPopup("site-guide")) {
      pendingStartRef.current = false;
      startTour();
    } else {
      pendingStartRef.current = true;
    }
  };

  useEffect(() => {
    if (activePopup === "site-guide" && pendingStartRef.current) {
      // Brief handoff delay so the previous popup's close animation has
      // finished before this one appears — never two popups at once.
      const timer = window.setTimeout(() => {
        pendingStartRef.current = false;
        startTour();
      }, 300);
      return () => window.clearTimeout(timer);
    }
    return undefined;
  }, [activePopup, startTour]);

  // Release the popup slot if the guide unmounts mid-tour (e.g. sign-out).
  useEffect(
    () => () => {
      releasePopup("site-guide");
    },
    [],
  );

  // Re-open on demand (compass button in the top bar).
  useEffect(() => {
    const handler = () => start();
    window.addEventListener(SITE_GUIDE_EVENT, handler);
    return () => window.removeEventListener(SITE_GUIDE_EVENT, handler);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Auto-open once, on the first dashboard visit (or the onboarding page for
  // restricted new joiners, who are routed there before the dashboard).
  useEffect(() => {
    if (autoCheckedRef.current || !profile?.id) return;
    if (pathname !== "/app/dashboard" && pathname !== "/app/onboarding") return;
    autoCheckedRef.current = true;
    let done = false;
    try {
      done = !!window.localStorage.getItem(storageKey ?? "");
    } catch {
      done = false;
    }
    if (!done) start();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pathname, profile?.id]);

  // Position the popup for the current step: navigate to the step's section,
  // then find and measure its anchor element.
  useEffect(() => {
    if (!active || !step) return;
    let cancelled = false;
    setRect(null);
    (async () => {
      if (step.route && pathname !== step.route) {
        (navigate as (opts: { to: string }) => void)({ to: step.route });
      }
      if (!step.selector) return;
      for (let attempt = 0; attempt < 50 && !cancelled; attempt += 1) {
        await wait(120);
        const el = document.querySelector(step.selector);
        if (!el) continue;
        const before = el.getBoundingClientRect();
        if (before.height === 0) continue;
        el.scrollIntoView({ block: "center", behavior: "smooth" });
        await wait(400);
        if (cancelled) return;
        const measured = el.getBoundingClientRect();
        if (measured.height > 0 && measured.left > -100) {
          setRect({
            top: measured.top,
            left: measured.left,
            width: measured.width,
            height: measured.height,
          });
        }
        return;
      }
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, index]);

  // Keep the highlight glued to its anchor while scrolling/resizing.
  useEffect(() => {
    if (!active || !step?.selector) return;
    const selector = step.selector;
    const reposition = () => {
      const el = document.querySelector(selector);
      if (!el) return;
      const measured = el.getBoundingClientRect();
      if (measured.height > 0 && measured.left > -100) {
        setRect({
          top: measured.top,
          left: measured.left,
          width: measured.width,
          height: measured.height,
        });
      }
    };
    window.addEventListener("resize", reposition);
    window.addEventListener("scroll", reposition, true);
    return () => {
      window.removeEventListener("resize", reposition);
      window.removeEventListener("scroll", reposition, true);
    };
  }, [active, step?.selector]);

  // Hard gate: the guide renders only while it owns the popup slot. Even if
  // local state ever desyncs (remount releasing the slot while a popup is
  // still open, etc.), the guide can never paint over another popup.
  if (!active || activePopup !== "site-guide" || !step) return null;

  const isFirst = index === 0;
  const isLast = index === steps.length - 1;
  const progressPct = Math.round(((index + 1) / steps.length) * 100);

  const cardStyle: React.CSSProperties = rect
    ? (() => {
        const width = Math.min(330, window.innerWidth - 24);
        const belowTop = rect.top + rect.height + 14;
        const top =
          belowTop + 260 <= window.innerHeight
            ? belowTop
            : Math.max(12, rect.top - 274);
        const left = Math.min(Math.max(12, rect.left), window.innerWidth - width - 12);
        return { top, left, width };
      })()
    : {
        top: "50%",
        left: "50%",
        transform: "translate(-50%, -50%)",
        width: Math.min(360, window.innerWidth - 24),
      };

  return (
    <>
      {rect ? (
        <div
          aria-hidden="true"
          className="pointer-events-none fixed z-[80] rounded-lg border-2 border-primary shadow-[0_0_0_9999px_rgba(0,0,0,0.45)]"
          style={{
            top: rect.top - 6,
            left: rect.left - 6,
            width: rect.width + 12,
            height: rect.height + 12,
          }}
        />
      ) : null}

      <div
        role="dialog"
        aria-modal="false"
        aria-label={`Site guide: ${step.title}`}
        className="fixed z-[90] rounded-lg border border-border bg-card p-4 shadow-2xl"
        style={cardStyle}
      >
        <div className="mb-3 h-1 w-full overflow-hidden rounded-full bg-muted">
          <div className="h-full bg-primary transition-all" style={{ width: `${progressPct}%` }} />
        </div>

        <div className="flex items-start justify-between gap-2">
          <p className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
            Step {index + 1} of {steps.length}
          </p>
          <button
            type="button"
            onClick={() => quit(true)}
            aria-label="Quit the guide"
            title="Quit the guide"
            className="rounded-sm p-1 text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
          >
            <X className="size-4" />
          </button>
        </div>

        <div className="mt-1 flex items-center gap-2">
          <Compass className="size-4 shrink-0 text-primary" />
          <h2 className="text-sm font-semibold text-foreground">{step.title}</h2>
        </div>

        <p className={cn("mt-2 text-sm leading-relaxed text-muted-foreground")}>{step.body}</p>

        <div className="mt-4 flex items-center justify-between gap-2">
          {isFirst ? (
            <Button variant="ghost" size="sm" onClick={() => quit(true)}>
              Skip guide
            </Button>
          ) : (
            <Button variant="ghost" size="sm" onClick={() => setIndex((i) => Math.max(0, i - 1))}>
              <ChevronLeft className="size-4" />
              Back
            </Button>
          )}
          {isLast ? (
            <Button size="sm" onClick={() => quit(true)}>
              Done
            </Button>
          ) : (
            <Button size="sm" onClick={() => setIndex((i) => Math.min(steps.length - 1, i + 1))}>
              {isFirst ? "Start tour" : "Next"}
              <ChevronRight className="size-4" />
            </Button>
          )}
        </div>
      </div>
    </>
  );
}
