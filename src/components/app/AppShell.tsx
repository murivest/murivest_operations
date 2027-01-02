import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate, useRouterState } from "@tanstack/react-router";
import {
  BadgeCheck,
  Bell,
  BellRing,
  BookOpen,
  Building2,
  CalendarDays,
  Download,
  ChartNoAxesCombined,
  ChevronDown,
  ClipboardList,
  Contact,
  Flag,
  Folder,
  Gauge,
  LogOut,
  Mail,
  MailOpen,
  Menu,
  MessageSquareQuote,
  PhoneCall,
  PanelLeftClose,
  PanelLeftOpen,
  Percent,
  Coins,
  Landmark,
  ScrollText,
  Settings,
  ShieldCheck,
  Timer,
  X,
  AlertTriangle,
  ClipboardCheck,
  Wallet,
  GraduationCap,
  UserCheck,
  Globe,
  UserRound,
  Target,
  Compass,
  KeyRound,
  Search,
  Briefcase,
  Users,
  Megaphone,
  FileCheck,
} from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";

import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/lib/auth";
import { COMPANY, ROLE_LABEL } from "@/lib/constants";
import { formatDateTime, initials } from "@/lib/format";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { ScrollArea } from "@/components/ui/scroll-area";
import { useNotificationListener } from "@/hooks/use-desktop-notifications";
import { ensurePushSubscribed, flushPushQueue, getPushStatus, isIOS, isStandalone, subscribeToPush } from "@/lib/push";
import { WebsiteActivityListener } from "@/components/app/WebsiteActivityListener";
import { toast } from "sonner";

type NavItem = {
  to: string;
  label: string;
  icon: typeof Gauge;
  permission?: string;
};
type NavGroup = { heading: string; icon: typeof Gauge; items: NavItem[]; direct?: boolean };

// Sidebar structure — every tab lives under the dropdown title it belongs to:
//   Dashboard (pinned) · Clients & CRM · Properties & Deals ·
//   Accounts and Finance · Revenue & Performance · My Performance ·
//   Team & Work · Growth & Onboarding · People & Admin ·
//   Knowledge & Resources · Account
const NAV: NavGroup[] = [
  {
    heading: "Dashboard",
    icon: Gauge,
    direct: true,
    items: [
      { to: "/app/dashboard", label: "Dashboard", icon: Gauge, permission: "dashboard.view" },
    ],
  },
  {
    heading: "Clients & CRM",
    icon: Users,
    items: [
      { to: "/app/inquiries", label: "Internal inquiries", icon: ClipboardList, permission: "inquiries.view" },
      {
        to: "/app/website-inquiries",
        label: "Website inquiries",
        icon: ClipboardList,
        permission: "website_inquiries.view",
      },
      { to: "/app/website/subscriptions", label: "Website subscriptions", icon: Mail, permission: "website_inquiries.view" },
      { to: "/app/calls", label: "Calls", icon: PhoneCall, permission: "calls.view" },
      { to: "/app/appointments", label: "Appointments", icon: CalendarDays, permission: "appointments.view" },
      { to: "/app/followups", label: "Follow-ups", icon: Timer, permission: "followups.view" },
      { to: "/app/contacts", label: "Contacts", icon: Contact, permission: "contacts.view" },
      { to: "/app/correspondence", label: "Correspondence", icon: Mail, permission: "correspondence.view" },
    ],
  },
  {
    heading: "Properties & Deals",
    icon: Building2,
    items: [
      { to: "/app/properties", label: "Properties", icon: Building2, permission: "properties.view" },
      { to: "/studio", label: "Sanity Studio", icon: FileCheck, permission: "properties.view" },
      { to: "/app/lettings", label: "Lettings", icon: Building2, permission: "lettings.view" },
      { to: "/app/auctions", label: "Auctions", icon: ClipboardList, permission: "auctions.view" },
      { to: "/app/auctions/properties", label: "Auction properties", icon: Building2, permission: "auctions.view" },
    ],
  },
  {
    heading: "Accounts and Finance",
    icon: Landmark,
    items: [
      { to: "/app/admin/accounting", label: "Accounting & Reports", icon: ScrollText, permission: "accounting.view" },
      { to: "/app/admin/revenue-reports", label: "Financial Reports", icon: ScrollText, permission: "revenue.view_all" },
      { to: "/app/admin/revenue-collections", label: "Revenue Collection", icon: Wallet, permission: "revenue.verify" },
      { to: "/app/admin/commission", label: "Commission Management", icon: Percent, permission: "commission.view_all" },
      { to: "/app/admin/compensation", label: "Compensation & Payroll", icon: Coins, permission: "compensation.view_all" },
      { to: "/app/admin/revenue-audit", label: "Audit & Approvals", icon: ShieldCheck, permission: "revenue.audit" },
      { to: "/app/admin/revenue-settings", label: "Commission Policies & Settings", icon: Settings, permission: "revenue.manage" },
    ],
  },
  {
    heading: "Revenue & Performance",
    icon: Coins,
    items: [
      { to: "/app/admin/performance", label: "Performance Overview", icon: Gauge, permission: "revenue.view_all" },
      { to: "/app/admin/revenue-attribution", label: "Revenue Attribution", icon: Coins, permission: "attribution.view_all" },
      { to: "/app/admin/deals", label: "Transactions & Deals", icon: Briefcase, permission: "revenue.view_all" },
      { to: "/app/admin/employee-performance", label: "Employee Performance", icon: Users, permission: "performance.view_all" },
      { to: "/app/admin/targets", label: "Targets & KPIs", icon: Target, permission: "targets.manage" },
      { to: "/app/admin/career-progression", label: "Career Progression", icon: GraduationCap, permission: "career.manage" },
      { to: "/app/admin/department-performance", label: "Department Performance", icon: ChartNoAxesCombined, permission: "performance.view_all" },
    ],
  },
  {
    heading: "My Performance",
    icon: Gauge,
    items: [
      { to: "/app/my-performance", label: "My Overview", icon: Gauge },
      { to: "/app/my-performance/revenue", label: "My Revenue Contribution", icon: Coins, permission: "revenue.view_own" },
      { to: "/app/my-performance/deals", label: "My Deals & Attribution", icon: Briefcase, permission: "attribution.view_own" },
      { to: "/app/my-performance/commission", label: "My Commission", icon: Percent, permission: "commission.view_own" },
      { to: "/app/my-performance/targets", label: "My Targets", icon: Target, permission: "targets.view_own" },
      { to: "/app/my-performance/career", label: "My Career Progress", icon: GraduationCap, permission: "compensation.view_own" },
      { to: "/app/wallet", label: "My Wallet", icon: Wallet, permission: "wallet.view" },
      { to: "/app/my-performance/statements", label: "My Statements", icon: ScrollText, permission: "commission.view_own" },
    ],
  },
  {
    heading: "Team & Work",
    icon: Briefcase,
    items: [
      { to: "/app/tasks", label: "Tasks", icon: Flag, permission: "tasks.view" },
      { to: "/app/outcomes", label: "Outcome briefs", icon: Target, permission: "outcomes.view" },
      { to: "/app/escalations", label: "Escalations", icon: AlertTriangle, permission: "escalations.view" },
      { to: "/app/reports", label: "Daily reports", icon: ChartNoAxesCombined, permission: "reports.view" },
      { to: "/app/work-log", label: "Work log", icon: ClipboardCheck, permission: "worklog.view" },
      { to: "/app/social-posting", label: "Social posting", icon: Megaphone, permission: "social_posting.view" },
    ],
  },
  {
    heading: "Growth & Onboarding",
    icon: GraduationCap,
    items: [
      { to: "/app/training", label: "Murivest Academy", icon: GraduationCap, permission: "training.view" },
      { to: "/app/onboarding", label: "My onboarding", icon: UserCheck },
      { to: "/app/admin/onboarding", label: "Onboarding management", icon: UserCheck, permission: "onboarding.manage" },
      { to: "/app/admin/training", label: "Training & deal verification", icon: BadgeCheck, permission: "training.admin" },
    ],
  },
  {
    heading: "People & Admin",
    icon: ShieldCheck,
    items: [
      { to: "/app/users", label: "Staff & roles", icon: UserRound, permission: "users.view" },
      { to: "/app/interview-submissions", label: "Interview submissions", icon: FileCheck, permission: "onboarding.manage" },
      { to: "/app/admin/countries", label: "Countries & markets", icon: Globe, permission: "countries.manage" },
      { to: "/app/audit-log", label: "Audit logs", icon: ScrollText, permission: "audit.view" },
    ],
  },
  {
    heading: "Knowledge & Resources",
    icon: BookOpen,
    items: [
      { to: "/app/company-files", label: "MURIVEST_MASTER", icon: Folder, permission: "files.view" },
      { to: "/app/knowledge", label: "Knowledge guide", icon: BookOpen, permission: "knowledge.view" },
      { to: "/app/scripts", label: "Call scripts", icon: MessageSquareQuote, permission: "scripts.view" },
      { to: "/app/company-accounts", label: "Company online accounts", icon: KeyRound, permission: "company_accounts.view" },
    ],
  },
  {
    heading: "Account",
    icon: Settings,
    items: [
      { to: "/app/notifications", label: "Notifications", icon: Bell },
      { to: "/app/settings", label: "Settings", icon: Settings },
    ],
  },
];

function NotificationBell() {
  const { session } = useAuth();
  const queryClient = useQueryClient();
  const { data = [] } = useQuery({
    queryKey: ["notifications", "recent"],
    enabled: !!session,
    refetchInterval: 60_000,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("notifications")
        .select("*")
        .order("created_at", { ascending: false })
        .limit(12);
      if (error) throw error;
      return data;
    },
  });
  const unread = data.filter((n) => !n.read_at).length;

  async function markAllRead() {
    await supabase
      .from("notifications")
      .update({ read_at: new Date().toISOString() })
      .is("read_at", null);
    queryClient.invalidateQueries({ queryKey: ["notifications"] });
  }

  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button variant="ghost" size="icon" className="relative" aria-label="Notifications">
          <Bell className="size-4" />
          {unread > 0 ? (
            <span className="absolute right-1 top-1 inline-flex size-4 items-center justify-center rounded-full bg-gold text-[10px] font-semibold text-gold-foreground">
              {unread > 9 ? "9+" : unread}
            </span>
          ) : null}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-96 p-0">
        <div className="flex items-center justify-between border-b border-border px-3 py-2">
          <p className="text-sm font-semibold">Notifications</p>
          {unread > 0 ? (
            <button
              onClick={markAllRead}
              className="text-xs text-muted-foreground underline-offset-2 hover:underline"
            >
              Mark all read
            </button>
          ) : null}
        </div>
        <ScrollArea className="max-h-80">
          {data.length === 0 ? (
            <p className="px-3 py-8 text-center text-sm text-muted-foreground">No notifications.</p>
          ) : (
            <ul className="divide-y divide-border">
              {data.map((n) => (
                <li key={n.id} className={cn("px-3 py-2.5", !n.read_at && "bg-accent/50")}>
                  <p className="text-sm font-medium text-foreground">{n.title}</p>
                  {n.body ? <p className="text-xs text-muted-foreground">{n.body}</p> : null}
                  <p className="mt-1 text-[11px] text-muted-foreground">
                    {formatDateTime(n.created_at)}
                  </p>
                </li>
              ))}
            </ul>
          )}
        </ScrollArea>
      </PopoverContent>
    </Popover>
  );
}

/**
 * Standing reminder that all staff must log in regularly — escalates to an
 * amber (away 3+ days / 1 week+) or red (HR warning at 3+ weeks) banner when
 * the user has an unread login-alert notification. Dismissal is remembered
 * per day (standing banner) or per notification (alert banners).
 */
function LoginBanner() {
  const { session } = useAuth();
  const todayKey = new Date().toISOString().slice(0, 10);
  const [dismissedToday, setDismissedToday] = useState<boolean>(
    () =>
      typeof window !== "undefined" &&
      window.localStorage.getItem("mv-login-banner-dismissed") === todayKey,
  );
  const [dismissedAlertId, setDismissedAlertId] = useState<string | null>(null);

  const { data: alert } = useQuery({
    queryKey: ["notifications", "login-alert"],
    enabled: !!session,
    refetchInterval: 120_000,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("notifications")
        .select("id, type, title, body, read_at")
        .in("type", ["login_reminder", "login_reminder_weekly", "login_reminder_weekly_2", "hr_login_warning"])
        .is("read_at", null)
        .order("created_at", { ascending: false })
        .limit(1);
      if (error) throw error;
      return data?.[0] ?? null;
    },
  });

  if (alert && alert.id !== dismissedAlertId) {
    const isHrWarning = alert.type === "hr_login_warning";
    return (
      <div
        className={cn(
          "mb-4 flex items-start gap-3 rounded-md border px-4 py-3 text-sm",
          isHrWarning
            ? "border-destructive/40 bg-destructive/10 text-destructive"
            : "border-warning/40 bg-warning/10 text-warning-foreground",
        )}
        role="alert"
      >
        <AlertTriangle className="mt-0.5 size-4 shrink-0" />
        <div className="min-w-0 flex-1">
          <p className="font-semibold">{alert.title}</p>
          {alert.body ? <p className="mt-0.5 opacity-90">{alert.body}</p> : null}
          <p className="mt-1">
            <Link to="/app/notifications" className="font-medium underline underline-offset-4">
              Review your notifications
            </Link>
          </p>
        </div>
        <button
          type="button"
          aria-label="Dismiss login alert banner"
          className="rounded-sm p-1 opacity-70 transition-opacity hover:opacity-100"
          onClick={() => setDismissedAlertId(alert.id)}
        >
          <X className="size-4" />
        </button>
      </div>
    );
  }

  if (dismissedToday) return null;
  return (
    <div className="mb-4 flex items-start gap-3 rounded-md border border-primary/25 bg-primary/5 px-4 py-3 text-sm">
      <Bell className="mt-0.5 size-4 shrink-0 text-primary" />
      <p className="flex-1 text-muted-foreground">
        <span className="font-semibold text-foreground">Regular app use required:</span> all
        Murivest staff must use Internal Operations regularly and stay updated on their
        tasks, outcome briefs, training, appointments and company updates. Staying signed in
        does not count as activity. Staff with no app activity for over 3 days receive
        reminders by email; over 1 week further reminders; over 3 weeks a formal HR warning
        is issued.
      </p>
      <button
        type="button"
        aria-label="Dismiss login reminder banner for today"
        className="rounded-sm p-1 text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
        onClick={() => {
          setDismissedToday(true);
          window.localStorage.setItem("mv-login-banner-dismissed", todayKey);
        }}
      >
        <X className="size-4" />
      </button>
    </div>
  );
}

// Header actions for the installable app (PWA): install Murivest on this
// device, and enable device notifications so task/outcome/inquiry reminders
// appear in the OS notification bar/shade like social-media apps.
function DeviceActions() {
  const { profile } = useAuth();
  const [installPrompt, setInstallPrompt] = useState<any>(null);
  const [standalone] = useState(() => isStandalone());
  const [subscribed, setSubscribed] = useState<boolean | null>(null);
  const [permissionDenied, setPermissionDenied] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const onBeforeInstall = (e: Event) => {
      e.preventDefault();
      setInstallPrompt(e);
    };
    window.addEventListener("beforeinstallprompt", onBeforeInstall);
    getPushStatus()
      .then((s) => {
        setSubscribed(s.subscribed);
        setPermissionDenied(s.permission === "denied");
        // Mandatory start: if permission was already granted on this device
        // but no push subscription exists yet, subscribe silently now.
        if (s.permission === "granted" && !s.subscribed && profile?.id) {
          ensurePushSubscribed(profile.id)
            .then((ok) => {
              if (ok) setSubscribed(true);
            })
            .catch(() => {
              // Silent best-effort; the required banner still prompts.
            });
        }
      })
      .catch(() => setSubscribed(false));
    return () => window.removeEventListener("beforeinstallprompt", onBeforeInstall);
  }, []);

  // Drain queued device pushes promptly while any staff client is open, so
  // delivery does not depend solely on the cron schedule.
  useEffect(() => {
    void flushPushQueue();
    const timer = window.setInterval(() => {
      void flushPushQueue();
    }, 60_000);
    return () => window.clearInterval(timer);
  }, []);

  async function handleInstall() {
    if (installPrompt) {
      await installPrompt.prompt();
      const choice = await installPrompt.userChoice.catch(() => null);
      if (choice?.outcome === "accepted") {
        toast.success("Murivest is installing on this device.");
        setInstallPrompt(null);
      }
      return;
    }
    if (isIOS()) {
      toast.info("On iPhone/iPad: tap Share, then “Add to Home Screen” to install Murivest as an app.");
    } else {
      toast.info("Use your browser menu → “Install app” (or “Add to Home screen”) to install Murivest on this device.");
    }
  }

  async function handleEnableNotifications() {
    if (!profile?.id || busy) return;
    setBusy(true);
    try {
      await subscribeToPush(profile.id);
      setSubscribed(true);
      toast.success("Device notifications enabled — reminders will appear in your notification bar.");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Unable to enable device notifications.");
    } finally {
      setBusy(false);
    }
  }

  const showInstall = !standalone;
  const showEnable = subscribed === false && !permissionDenied && Boolean(profile?.id);
  if (!showInstall && !showEnable) return null;

  const iconBtn =
    "rounded-sm p-2 text-muted-foreground transition-colors hover:bg-accent hover:text-foreground disabled:opacity-50";

  return (
    <>
      {showInstall ? (
        <button
          type="button"
          onClick={handleInstall}
          title="Install the Murivest app on this device"
          aria-label="Install the Murivest app on this device"
          className={iconBtn}
        >
          <Download className="size-5" />
        </button>
      ) : null}
      {showEnable ? (
        <button
          type="button"
          onClick={handleEnableNotifications}
          disabled={busy}
          title="Enable device notifications for tasks, outcomes, inquiries and more"
          aria-label="Enable device notifications"
          className={iconBtn}
        >
          <BellRing className="size-5" />
        </button>
      ) : null}
    </>
  );
}

// Mandatory-start banner: device notifications are required for every staff
// member, so this stays on screen (no dismiss) until this device is
// subscribed — or the browser blocks them, in which case it explains how to
// allow them. Browsers only show the permission prompt from a user gesture,
// so the button is the one mandatory tap.
function PushRequiredBanner() {
  const { profile } = useAuth();
  const [status, setStatus] = useState<Awaited<ReturnType<typeof getPushStatus>> | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    getPushStatus().then(setStatus).catch(() => setStatus(null));
  }, []);

  if (!profile?.id || !status || !status.supported || !status.configured || status.subscribed) {
    return null;
  }

  const denied = status.permission === "denied";
  const iosNeedsInstall = isIOS() && !isStandalone();

  async function enable() {
    if (!profile?.id || busy) return;
    setBusy(true);
    try {
      await subscribeToPush(profile.id);
      setStatus(await getPushStatus());
      toast.success("Device notifications enabled — reminders will appear in your notification bar.");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Unable to enable device notifications.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-wrap items-center gap-3 rounded-lg border border-primary/40 bg-primary/5 px-4 py-3">
      <BellRing className="size-5 flex-none text-primary" />
      <p className="min-w-0 flex-1 text-sm text-foreground">
        <span className="font-semibold">Device notifications are required.</span>{" "}
        {denied
          ? "Notifications are blocked for Murivest in this browser — allow them in your browser's site settings, then reload this page so task, outcome and inquiry reminders reach this device."
          : iosNeedsInstall
            ? "Install Murivest on this iPhone/iPad first (Share → Add to Home Screen, then open it from the home screen), then enable notifications so reminders reach this device even when the app is closed."
            : "Enable notifications on this device so task, outcome, inquiry and appointment reminders appear in your notification bar — even when Murivest is closed."}
      </p>
      {iosNeedsInstall && !denied ? (
        <Button
          size="sm"
          variant="outline"
          onClick={() =>
            toast.info("On iPhone/iPad: tap Share → “Add to Home Screen”, open Murivest from the home screen, then tap Enable notifications.")
          }
        >
          How to install
        </Button>
      ) : null}
      <Button size="sm" onClick={enable} disabled={busy || denied || iosNeedsInstall}>
        {busy ? "Enabling…" : "Enable device notifications"}
      </Button>
    </div>
  );
}

export function AppShell({
  children,
  restrictTo,
}: {
  children: ReactNode;
  restrictTo?: string[] | undefined;
}) {
  const { profile, role, can } = useAuth();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const [open, setOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const [navQuery, setNavQuery] = useState("");
  const activeSection = NAV.find(
    (section) => !section.direct && section.items.some((item) => pathname === item.to || pathname.startsWith(`${item.to}/`)),
  )?.heading;
  // Groups open independently (several at once); choices persist per browser.
  const [openGroups, setOpenGroups] = useState<Set<string>>(() => {
    const initial = new Set<string>();
    if (activeSection) initial.add(activeSection);
    try {
      if (typeof window !== "undefined") {
        const stored = JSON.parse(window.localStorage.getItem("mv-sidebar-open-groups") ?? "[]") as string[];
        for (const heading of stored) initial.add(heading);
      }
    } catch {
      // Storage unavailable — start with just the active group.
    }
    return initial;
  });

  // The group containing the current page always opens (others stay as-is).
  useEffect(() => {
    if (activeSection) {
      setOpenGroups((current) => {
        if (current.has(activeSection)) return current;
        return new Set(current).add(activeSection);
      });
    }
  }, [activeSection]);

  useEffect(() => {
    try {
      window.localStorage.setItem("mv-sidebar-open-groups", JSON.stringify([...openGroups]));
    } catch {
      // Storage unavailable — preferences simply won't persist.
    }
  }, [openGroups]);

  function toggleGroup(heading: string) {
    setOpenGroups((current) => {
      const next = new Set(current);
      if (next.has(heading)) next.delete(heading);
      else next.add(heading);
      return next;
    });
  }

  // Keep the current page's tab visible inside the scrolling nav.
  useEffect(() => {
    document
      .querySelector('[data-nav-active="true"]')
      ?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [pathname]);

  // Enable desktop notifications for relevant events
  useNotificationListener();

  async function handleSignOut() {
    await queryClient.cancelQueries();
    queryClient.clear();
    await supabase.auth.signOut();
    navigate({ to: "/auth/login", replace: true });
  }

  const groups = NAV.map((group) => ({
    ...group,
    items: group.items.filter((item) => {
      if (restrictTo && !restrictTo.includes(item.to)) return false;
      return !item.permission || can(item.permission);
    }),
  })).filter((group) => group.items.length > 0);

  const navSearch = navQuery.trim().toLowerCase();
  const anySearchMatch = groups.some((group) =>
    group.items.some(
      (item) =>
        item.label.toLowerCase().includes(navSearch) ||
        group.heading.toLowerCase().includes(navSearch),
    ),
  );

  function renderNavItem(item: NavItem, expanded: boolean = true) {
    const active = pathname === item.to || pathname.startsWith(`${item.to}/`);
    const Icon = item.icon;
    return (
      <Link
        key={item.to}
        to={item.to}
        data-nav-active={active || undefined}
        tabIndex={expanded ? undefined : -1}
        onClick={() => setOpen(false)}
        title={collapsed ? item.label : undefined}
        aria-label={collapsed ? item.label : undefined}
        aria-current={active ? "page" : undefined}
        className={cn(
          "group flex items-center gap-2.5 rounded-md px-2.5 py-[7px] text-[13px] transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sidebar-ring",
          collapsed && "lg:justify-center lg:px-0 lg:hover:pl-0",
          active
            ? "bg-sidebar-accent font-semibold text-sidebar-accent-foreground shadow-[inset_2px_0_0_0_var(--sidebar-primary)]"
            : "font-medium text-sidebar-foreground/75 hover:bg-sidebar-accent/60 hover:pl-3 hover:text-sidebar-accent-foreground",
        )}
      >
        <Icon
          className={cn(
            "size-4 shrink-0",
            active ? "text-sidebar-primary" : "text-sidebar-foreground/60 group-hover:text-sidebar-foreground",
          )}
        />
        <span className={cn("truncate", collapsed && "lg:hidden")}>{item.label}</span>
        {active && !collapsed ? <span aria-hidden="true" className="ml-auto size-1.5 rounded-full bg-sidebar-primary" /> : null}
      </Link>
    );
  }

  return (
    <div className="flex min-h-screen bg-background">
      <aside
        className={cn(
          "fixed inset-y-0 left-0 z-40 flex w-64 shrink-0 flex-col bg-sidebar text-sidebar-foreground transition-[width,transform] duration-200 lg:static lg:translate-x-0",
          open ? "translate-x-0" : "-translate-x-full",
          collapsed && "lg:w-16",
        )}
      >
        <div
          className={cn(
            "flex items-center justify-between border-b border-sidebar-border px-5 py-4",
            collapsed && "lg:flex-col lg:gap-2 lg:px-1 lg:py-3",
          )}
        >
          <div className={cn("flex items-center gap-2.5", collapsed && "lg:mx-auto")}>
            <img
              src={COMPANY.logo}
              alt=""
              aria-hidden="true"
              className="size-8 shrink-0 rounded-sm object-contain"
            />
            <div className={cn(collapsed && "lg:hidden")}>
              <p className="wordmark text-base text-sidebar-primary">MURIVEST</p>
              <p className="mt-0.5 text-[10px] uppercase tracking-[0.18em] text-sidebar-foreground/60">
                Internal System
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button
              className="hidden rounded-sm p-1.5 hover:bg-sidebar-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sidebar-ring lg:inline-flex"
              onClick={() => setCollapsed((value) => !value)}
              aria-label={collapsed ? "Expand navigation" : "Collapse navigation"}
              aria-expanded={!collapsed}
              title={collapsed ? "Expand navigation" : "Collapse navigation"}
            >
              {collapsed ? <PanelLeftOpen className="size-4" /> : <PanelLeftClose className="size-4" />}
            </button>
            <button
              className="rounded-sm p-1.5 hover:bg-sidebar-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sidebar-ring lg:hidden"
              onClick={() => setOpen(false)}
              aria-label="Close navigation"
            >
              <X className="size-4" />
            </button>
          </div>
        </div>
        {!collapsed ? (
          <div className="px-3 pt-3">
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-sidebar-foreground/50" />
              <input
                value={navQuery}
                onChange={(e) => setNavQuery(e.target.value)}
                placeholder="Search sections…"
                aria-label="Search navigation sections"
                className="w-full rounded-md border border-sidebar-border bg-sidebar-accent/40 py-1.5 pl-8 pr-7 text-xs text-sidebar-foreground placeholder:text-sidebar-foreground/45 focus:outline-none focus:ring-2 focus:ring-sidebar-ring"
              />
              {navQuery ? (
                <button
                  type="button"
                  onClick={() => setNavQuery("")}
                  aria-label="Clear navigation search"
                  className="absolute right-1.5 top-1/2 -translate-y-1/2 rounded-sm p-0.5 text-sidebar-foreground/60 hover:text-sidebar-foreground"
                >
                  <X className="size-3.5" />
                </button>
              ) : null}
            </div>
          </div>
        ) : null}
        <nav id="app-navigation" aria-label="Main navigation" className="flex-1 overflow-y-auto px-3 py-4">
          {groups.map((group) => {
            const visibleItems = navSearch
              ? group.items.filter(
                  (item) =>
                    item.label.toLowerCase().includes(navSearch) ||
                    group.heading.toLowerCase().includes(navQuery.trim().toLowerCase()),
                )
              : group.items;
            if (navSearch && visibleItems.length === 0) return null;
            if (group.direct) {
              return (
                <div key={group.heading} className="mb-3 rounded-md border border-sidebar-border bg-sidebar-accent/30 p-1">
                  {visibleItems.map((item) => renderNavItem(item))}
                </div>
              );
            }
            const expanded = navSearch ? true : openGroups.has(group.heading);
            const containsActive = group.items.some(
              (item) => pathname === item.to || pathname.startsWith(`${item.to}/`),
            );
            const GroupIcon = group.icon;
            const slug = `nav-${group.heading.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`;
            return (
              <div key={group.heading} className="mb-1.5">
                <button
                  type="button"
                  onClick={() => toggleGroup(group.heading)}
                  aria-expanded={expanded}
                  aria-controls={slug}
                  aria-label={collapsed ? group.heading : undefined}
                  title={collapsed ? group.heading : undefined}
                  className={cn(
                    "flex w-full items-center gap-2.5 rounded-md px-1.5 py-1.5 transition-colors hover:bg-sidebar-accent/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sidebar-ring",
                    collapsed && "lg:justify-center lg:px-0",
                  )}
                >
                  <span
                    className={cn(
                      "flex size-7 shrink-0 items-center justify-center rounded-md",
                      containsActive
                        ? "bg-sidebar-primary text-sidebar-primary-foreground"
                        : "bg-sidebar-accent/70 text-sidebar-foreground/80",
                    )}
                  >
                    <GroupIcon className="size-4" />
                  </span>
                  <span
                    className={cn(
                      "flex-1 truncate text-left text-[13px] font-semibold",
                      containsActive ? "text-sidebar-primary" : "text-sidebar-foreground/85",
                      collapsed && "lg:hidden",
                    )}
                  >
                    {group.heading}
                  </span>
                  {!collapsed ? (
                    <span className="rounded-full bg-sidebar-accent px-1.5 py-0.5 text-[10px] font-medium leading-none text-sidebar-foreground/60">
                      {visibleItems.length}
                    </span>
                  ) : null}
                  {containsActive && !expanded ? (
                    <span aria-hidden="true" className="size-1.5 shrink-0 rounded-full bg-sidebar-primary" />
                  ) : null}
                  <ChevronDown
                    className={cn(
                      "size-3.5 shrink-0 text-sidebar-foreground/60 transition-transform duration-200",
                      !expanded && "-rotate-90",
                      collapsed && "lg:hidden",
                    )}
                  />
                </button>
                <div
                  id={slug}
                  className="grid transition-[grid-template-rows] duration-200 ease-out"
                  style={{ gridTemplateRows: expanded ? "1fr" : "0fr" }}
                >
                  <div className="overflow-hidden">
                    <ul className="mt-1 space-y-0.5">
                      {visibleItems.map((item) => (
                        <li key={item.to}>{renderNavItem(item, expanded)}</li>
                      ))}
                    </ul>
                  </div>
                </div>
              </div>
            );
          })}
          {navSearch && !anySearchMatch ? (
            <p className="px-2 py-3 text-xs text-sidebar-foreground/60">
              No sections match “{navQuery.trim()}”.
            </p>
          ) : null}
        </nav>
        <div className={cn("border-t border-sidebar-border px-4 py-3", collapsed && "lg:hidden")}>
          <button
            type="button"
            onClick={() => window.dispatchEvent(new CustomEvent("mv:start-site-guide"))}
            className="flex w-full items-center gap-2 rounded-md border border-sidebar-border bg-sidebar-accent/40 px-2.5 py-2 text-xs font-medium text-sidebar-foreground transition-colors hover:bg-sidebar-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sidebar-ring"
          >
            <Compass className="size-3.5 shrink-0 text-sidebar-primary" />
            Start site guide
          </button>
          <p className="mt-2.5 text-[10px] leading-relaxed text-sidebar-foreground/50">
            {COMPANY.name}
            <br />
            {COMPANY.subtitle}
          </p>
        </div>
      </aside>

      {open ? (
        <div
          className="fixed inset-0 z-30 bg-primary/40 lg:hidden"
          onClick={() => setOpen(false)}
        />
      ) : null}

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-20 flex items-center justify-between gap-3 border-b border-border bg-card/95 px-4 py-3 backdrop-blur lg:px-8">
          <div className="flex items-center gap-3">
            <button
              className="lg:hidden"
              onClick={() => setOpen(true)}
              aria-label="Open navigation"
              aria-controls="app-navigation"
              aria-expanded={open}
            >
              <Menu className="size-5" />
            </button>
            <div className="hidden sm:block">
              <p className="text-sm font-semibold text-foreground">{COMPANY.system}</p>
              <p className="text-[11px] text-muted-foreground">{COMPANY.subtitle}</p>
            </div>
            <img
              src={COMPANY.logo}
              alt={COMPANY.name}
              className="size-7 rounded-sm object-contain sm:hidden"
            />
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => window.dispatchEvent(new CustomEvent("mv:start-site-guide"))}
              title="Start the site guide"
              aria-label="Start the site guide"
              className="rounded-sm p-2 text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
            >
              <Compass className="size-5" />
            </button>
            <DeviceActions />
            <WebsiteActivityListener />
            <NotificationBell />
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button className="flex items-center gap-2.5 rounded-sm border border-border px-2 py-1.5 text-left transition-colors hover:bg-accent">
                  {profile?.avatar_url ? (
                    <img
                      src={profile.avatar_url}
                      alt={profile?.full_name || profile?.email || "Profile photo"}
                      className="size-7 rounded-full object-cover"
                    />
                  ) : (
                    <span className="flex size-7 items-center justify-center rounded-sm bg-primary text-[11px] font-semibold text-primary-foreground">
                      {initials(profile?.full_name || profile?.email || "?")}
                    </span>
                  )}
                  <span className="hidden leading-tight sm:block">
                    <span className="block text-xs font-medium text-foreground">
                      {profile?.full_name || profile?.email}
                    </span>
                    <span className="block text-[10px] text-muted-foreground">
                      {role ? ROLE_LABEL[role] : "No role assigned"}
                    </span>
                  </span>
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-60">
                <DropdownMenuLabel className="text-xs font-normal text-muted-foreground">
                  {profile?.email}
                </DropdownMenuLabel>
                <DropdownMenuSeparator />
                <DropdownMenuItem asChild>
                  <Link to="/app/settings">
                    <Settings className="mr-2 size-4" /> Settings
                  </Link>
                </DropdownMenuItem>
                {can("audit.view") ? (
                  <DropdownMenuItem asChild>
                    <Link to="/app/audit-log">
                      <ShieldCheck className="mr-2 size-4" /> Audit log
                    </Link>
                  </DropdownMenuItem>
                ) : null}
                <DropdownMenuSeparator />
                <DropdownMenuItem onClick={handleSignOut}>
                  <LogOut className="mr-2 size-4" /> Sign out
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </header>
        <main className="mx-auto w-full max-w-[1400px] flex-1 space-y-6 px-4 py-6 lg:px-8">
          <LoginBanner />
          <PushRequiredBanner />
          {children}
        </main>
      </div>
    </div>
  );
}
