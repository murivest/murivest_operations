import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate, useRouterState } from "@tanstack/react-router";
import {
  BadgeCheck,
  Bell,
  BookOpen,
  Building2,
  CalendarDays,
  ChartNoAxesCombined,
  ChevronDown,
  ClipboardList,
  Contact,
  Flag,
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

type NavItem = {
  to: string;
  label: string;
  icon: typeof Gauge;
  permission?: string;
};
type NavGroup = { heading: string; items: NavItem[]; direct?: boolean };

const NAV: NavGroup[] = [
  {
    heading: "Dashboard",
    direct: true,
    items: [
      { to: "/app/dashboard", label: "Dashboard", icon: Gauge, permission: "dashboard.view" },
    ],
  },
  {
    heading: "CRM & Clients",
    items: [
      { to: "/app/inquiries", label: "Internal inquiries", icon: ClipboardList, permission: "inquiries.view" },
      {
        to: "/app/website-inquiries",
        label: "Website inquiries",
        icon: ClipboardList,
        permission: "website_inquiries.view",
      },
      { to: "/app/calls", label: "Calls", icon: PhoneCall, permission: "calls.view" },
      { to: "/app/appointments", label: "Appointments", icon: CalendarDays, permission: "appointments.view" },
      { to: "/app/followups", label: "Follow-ups", icon: Timer, permission: "followups.view" },
      { to: "/app/contacts", label: "Contacts", icon: Contact, permission: "contacts.view" },
      { to: "/app/correspondence", label: "Correspondence", icon: Mail, permission: "correspondence.view" },
    ],
  },
  {
    heading: "Properties & Deals",
    items: [
      { to: "/app/properties", label: "Properties", icon: Building2, permission: "properties.view" },
      { to: "/app/lettings", label: "Lettings", icon: Building2, permission: "lettings.view" },
      { to: "/app/auctions", label: "Auction back office", icon: ClipboardList, permission: "auctions.view" },
      { to: "/app/auctions/properties", label: "Auction properties", icon: Building2, permission: "auctions.view" },
      { to: "/app/work-log", label: "Work log", icon: ClipboardCheck, permission: "worklog.view" },
      { to: "/app/admin/training", label: "Deal verification", icon: BadgeCheck, permission: "training.manage" },
    ],
  },
  {
    heading: "Finance & Commissions",
    items: [
      { to: "/app/commission", label: "Employee commission records", icon: Percent, permission: "commission.view.own" },
      { to: "/app/admin/commission", label: "Management commission records", icon: Percent, permission: "commission.manage" },
      { to: "/app/wallet", label: "Employee wallet", icon: Wallet, permission: "wallet.view" },
    ],
  },
  {
    heading: "Team & Performance",
    items: [
      { to: "/app/users", label: "Staff & roles", icon: UserRound, permission: "users.view" },
      { to: "/app/tasks", label: "Tasks", icon: Flag, permission: "tasks.view" },
      { to: "/app/escalations", label: "Escalations", icon: AlertTriangle, permission: "escalations.view" },
      { to: "/app/training", label: "Training academy", icon: GraduationCap, permission: "training.view" },
      { to: "/app/onboarding", label: "Employee onboarding", icon: UserCheck, permission: "onboarding.view.own" },
      { to: "/app/admin/onboarding", label: "Onboarding management", icon: UserCheck, permission: "onboarding.manage" },
      { to: "/app/reports", label: "Daily reports", icon: ChartNoAxesCombined, permission: "reports.view" },
    ],
  },
  {
    heading: "Knowledge & Resources",
    items: [
      { to: "/app/knowledge", label: "Knowledge guide", icon: BookOpen, permission: "knowledge.view" },
      { to: "/app/scripts", label: "Call scripts", icon: MessageSquareQuote, permission: "scripts.view" },
    ],
  },
  {
    heading: "Administration",
    items: [
      { to: "/app/admin/countries", label: "Countries & markets", icon: Globe, permission: "countries.manage" },
      { to: "/app/email-requests", label: "Company email request", icon: MailOpen, permission: "email_requests.create" },
      { to: "/app/admin/email-requests", label: "Email requests", icon: MailOpen, permission: "email_requests.manage" },
      { to: "/app/notifications", label: "Notifications", icon: Bell },
      { to: "/app/settings", label: "Settings", icon: Settings },
      { to: "/app/audit-log", label: "Audit logs", icon: ScrollText, permission: "audit.view" },
      { to: "/app/website/subscriptions", label: "Website subscriptions", icon: Mail, permission: "website_inquiries.view" },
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
  const activeSection = NAV.find(
    (section) => !section.direct && section.items.some((item) => pathname === item.to || pathname.startsWith(`${item.to}/`)),
  )?.heading;
  const [expandedSection, setExpandedSection] = useState(activeSection ?? null);

  useEffect(() => {
    setExpandedSection(activeSection ?? null);
  }, [activeSection]);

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
        <nav id="app-navigation" aria-label="Main navigation" className="flex-1 overflow-y-auto px-3 py-4">
          {groups.map((group) => {
            if (group.direct) {
              return (
              <div key={group.heading} className="mb-3">
                {group.items.map((item) => {
                  const active = pathname === item.to || pathname.startsWith(`${item.to}/`);
                  const Icon = item.icon;
                  return (
                    <Link
                      key={item.to}
                      to={item.to}
                      onClick={() => setOpen(false)}
                      title={collapsed ? item.label : undefined}
                      aria-label={collapsed ? item.label : undefined}
                      aria-current={active ? "page" : undefined}
                      className={cn(
                        "flex items-center gap-2.5 rounded-sm px-2.5 py-2 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sidebar-ring",
                        collapsed && "lg:justify-center lg:px-0",
                        active
                          ? "bg-sidebar-accent text-sidebar-accent-foreground shadow-[inset_2px_0_0_0_var(--sidebar-primary)]"
                          : "text-sidebar-foreground/75 hover:bg-sidebar-accent/60 hover:text-sidebar-accent-foreground",
                      )}
                    >
                      <Icon className="size-4 shrink-0" />
                      <span className={cn("truncate", collapsed && "lg:hidden")}>{item.label}</span>
                    </Link>
                  );
                })}
              </div>
              );
            }
            return (
              <div key={group.heading} className="mb-2">
                <button
                  type="button"
                  onClick={() => setExpandedSection((current) => current === group.heading ? null : group.heading)}
                  aria-expanded={expandedSection === group.heading}
                  aria-controls={`nav-${group.heading.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`}
                  aria-label={collapsed ? group.heading : undefined}
                  title={collapsed ? group.heading : undefined}
                  className={cn(
                    "flex w-full items-center justify-between rounded-sm px-2.5 py-2 text-left text-[11px] font-semibold uppercase tracking-[0.12em] text-sidebar-foreground/70 transition-colors hover:bg-sidebar-accent/50 hover:text-sidebar-accent-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sidebar-ring",
                    collapsed && "lg:justify-center lg:px-0",
                    activeSection === group.heading && "text-sidebar-primary",
                  )}
                >
                  <span className={cn("truncate", collapsed && "lg:hidden")}>{group.heading}</span>
                  <ChevronDown className={cn("size-3.5 shrink-0 transition-transform", expandedSection !== group.heading && "-rotate-90", collapsed && "lg:hidden")} />
                  {collapsed ? (
                    <span aria-hidden="true" className="hidden text-[9px] lg:inline">
                      {group.heading.split(/[^a-z0-9]+/i).map((word) => word[0]).join("")}
                    </span>
                  ) : null}
                </button>
                <ul
                  id={`nav-${group.heading.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`}
                  hidden={expandedSection !== group.heading}
                  className="mt-0.5 space-y-0.5"
                >
                  {group.items.map((item) => {
                    const active = pathname === item.to || pathname.startsWith(`${item.to}/`);
                    const Icon = item.icon;
                    return (
                      <li key={item.to}>
                        <Link
                          to={item.to}
                          onClick={() => setOpen(false)}
                          title={collapsed ? item.label : undefined}
                          aria-label={collapsed ? item.label : undefined}
                          aria-current={active ? "page" : undefined}
                          className={cn(
                            "flex items-center gap-2.5 rounded-sm px-2.5 py-2 text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sidebar-ring",
                            collapsed && "lg:justify-center lg:px-0",
                            active
                              ? "bg-sidebar-accent text-sidebar-accent-foreground shadow-[inset_2px_0_0_0_var(--sidebar-primary)]"
                              : "text-sidebar-foreground/75 hover:bg-sidebar-accent/60 hover:text-sidebar-accent-foreground",
                          )}
                        >
                          <Icon className="size-4 shrink-0" />
                          <span className={cn("truncate", collapsed && "lg:hidden")}>{item.label}</span>
                        </Link>
                      </li>
                    );
                  })}
                </ul>
              </div>
            );
          })}
        </nav>
        <div className={cn("border-t border-sidebar-border px-5 py-3", collapsed && "lg:hidden")}>
          <p className="text-[10px] leading-relaxed text-sidebar-foreground/50">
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
            <NotificationBell />
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button className="flex items-center gap-2.5 rounded-sm border border-border px-2 py-1.5 text-left transition-colors hover:bg-accent">
                  <span className="flex size-7 items-center justify-center rounded-sm bg-primary text-[11px] font-semibold text-primary-foreground">
                    {initials(profile?.full_name || profile?.email || "?")}
                  </span>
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
          {children}
        </main>
      </div>
    </div>
  );
}
