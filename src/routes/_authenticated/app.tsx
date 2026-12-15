import { createFileRoute, Link, Outlet, useLocation } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";

import { AppShell } from "@/components/app/AppShell";
import { SiteGuide } from "@/components/app/SiteGuide";
import { LoadingState } from "@/components/app/ui-kit";
import { useAuth } from "@/lib/auth";
import { missingEngagementFields, type EngagementFormCompletenessInput } from "@/lib/engagementForm";
import { runNotificationCron } from "@/lib/email-dispatch";
import {
  getActivePopup,
  releasePopup,
  requestPopup,
  subscribeActivePopup,
} from "@/lib/popupCoordinator";
import { syncPassportPhotoToProfile } from "@/lib/profilePhoto";
import { newTables } from "@/lib/queries";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

export const Route = createFileRoute("/_authenticated/app")({
  component: AppLayout,
});

const ONBOARDING_ALLOWED_PATHS = ["/app/onboarding", "/app/training", "/app/settings", "/app/email-requests", "/app/commission"];

type OnboardingRow = {
  status: string | null;
  approved_at: string | null;
  terms_accepted_at: string | null;
  country_id: string | null;
  supervisor_id: string | null;
  operational_access_granted_at: string | null;
  linkedin_profile_url: string | null;
  linkedin_position_confirmed_at: string | null;
  social_follow_confirmed_at: string | null;
};

function AppLayout() {
  const { loading, role, profile, session } = useAuth();
  const location = useLocation();
  const queryClient = useQueryClient();
  const [reminderOpen, setReminderOpen] = useState(false);
  const [reminderPending, setReminderPending] = useState(false);
  const [remindedLogin, setRemindedLogin] = useState<string | null>(null);
  const activePopup = useSyncExternalStore(subscribeActivePopup, getActivePopup);

  // Popups take turns (see popupCoordinator): when the site guide finishes
  // or is skipped, a queued onboarding reminder opens immediately after.
  useEffect(() => {
    if (activePopup === "onboarding-reminder" && reminderPending) {
      // Brief handoff delay so the previous popup's close animation has
      // finished before this one appears — never two popups at once.
      const timer = window.setTimeout(() => {
        setReminderPending(false);
        setReminderOpen(true);
      }, 300);
      return () => window.clearTimeout(timer);
    }
    return undefined;
  }, [activePopup, reminderPending]);

  // Release the popup slot if the layout unmounts (e.g. sign-out).
  useEffect(
    () => () => {
      releasePopup("onboarding-reminder");
    },
    [],
  );

  const handleReminderOpenChange = (open: boolean) => {
    setReminderOpen(open);
    if (!open) releasePopup("onboarding-reminder");
  };

  // Hard gate: the reminder dialog only renders while it owns the popup slot,
  // so it can never paint over (or under) the site guide even if local state
  // desyncs (e.g. a remount releasing the slot while the dialog is open).
  const reminderVisible = reminderOpen && activePopup === "onboarding-reminder";

  const {
    data: onboarding,
    isLoading: onboardingLoading,
    isFetching: onboardingFetching,
    isError: onboardingError,
  } = useQuery({
    queryKey: ["onboarding-status", session?.user.id],
    enabled: !!session?.user.id,
    queryFn: async () => {
      const { data, error } = await newTables
        .from("onboarding_status")
        .select(
          "status, approved_at, terms_accepted_at, country_id, supervisor_id, operational_access_granted_at, linkedin_profile_url, linkedin_position_confirmed_at, social_follow_confirmed_at",
        )
        .eq("user_id", session!.user.id)
        .maybeSingle();
      if (error) throw error;
      return (data ?? null) as OnboardingRow | null;
    },
    refetchOnMount: "always",
  });

  // The engagement & acceptance form is required from every staff member, not
  // only the Junior Capital advisor programme roles, so the login reminder
  // below also checks whether this user still owes a (complete) form — a form
  // submitted with missing details must be completed and re-submitted.
  const {
    data: engagementForm,
    isLoading: engagementLoading,
    isFetching: engagementFetching,
    isError: engagementError,
  } = useQuery({
    queryKey: ["engagement-form-status", session?.user.id],
    enabled: !!session?.user.id,
    queryFn: async () => {
      const { data, error } = await newTables
        .from("engagement_forms")
        .select(
          "status, full_legal_name, national_id_passport, telephone, email, residential_address, emergency_contact, proposed_commencement_date, engagement_option, option2_basic_salary, option2_housing, option2_commission_schedule, option2_commencement_date, passport_photo_path, id_front_path, id_back_path, acknowledgement_accepted, signature_name",
        )
        .eq("user_id", session!.user.id)
        .maybeSingle();
      if (error) throw error;
      return (data ?? null) as (EngagementFormCompletenessInput & { status: string }) | null;
    },
    refetchOnMount: "always",
  });

  const isOnboardingRole = role === "junior_capital_advisor" || role === "applicant";

  // Backfill: staff who submitted their passport photo before profile photos
  // existed get it copied to their profile photo automatically (once per
  // session). New submissions sync at submit time in app.onboarding.tsx.
  const avatarSyncAttempted = useRef(false);
  useEffect(() => {
    const userId = session?.user.id;
    const passportPath = engagementForm?.passport_photo_path;
    if (!userId || !passportPath || profile?.avatar_url || avatarSyncAttempted.current) return;
    avatarSyncAttempted.current = true;
    syncPassportPhotoToProfile(userId, passportPath)
      .then(() => queryClient.invalidateQueries({ queryKey: ["identity"] }))
      .catch(() => {
        avatarSyncAttempted.current = false;
      });
  }, [session?.user.id, engagementForm?.passport_photo_path, profile?.avatar_url, queryClient]);

  // Keep profiles.last_login_at current (drives the login-reminder emails):
  // refresh it when it is missing or more than 12 hours old.
  useEffect(() => {
    const userId = session?.user.id;
    if (!userId || !profile || profile.id !== userId) return;
    const lastLogin = profile.last_login_at ? new Date(profile.last_login_at).getTime() : 0;
    if (Date.now() - lastLogin < 12 * 60 * 60 * 1000) return;
    void newTables
      .from("profiles")
      .update({ last_login_at: new Date().toISOString() })
      .eq("id", userId)
      .then(({ error }: { error: unknown }) => {
        if (!error) queryClient.invalidateQueries({ queryKey: ["identity"] });
      });
  }, [session?.user.id, profile, queryClient]);

  // Trigger the scheduled notification pipeline (staff login reminders, email
  // + push drains) on app open, throttled to once per 50 minutes per browser,
  // so time-based alerts send even if the hosted cron schedule is delayed.
  const cronTriggeredRef = useRef(false);
  useEffect(() => {
    if (!session?.user.id || cronTriggeredRef.current) return;
    cronTriggeredRef.current = true;
    const KEY = "mv-notification-cron-at";
    let last = 0;
    try {
      last = Number(window.localStorage.getItem(KEY) ?? 0) || 0;
    } catch {
      /* storage unavailable */
    }
    if (Date.now() - last < 50 * 60 * 1000) return;
    try {
      window.localStorage.setItem(KEY, String(Date.now()));
    } catch {
      /* storage unavailable */
    }
    void runNotificationCron();
  }, [session?.user.id]);

  const loginKey = session
    ? `${session.user.id}:${session.user.last_sign_in_at ?? session.user.created_at}`
    : null;

  useEffect(() => {
    if (
      loading ||
      !role ||
      !loginKey ||
      onboardingLoading ||
      onboardingFetching ||
      engagementLoading ||
      engagementFetching ||
      remindedLogin === loginKey
    ) {
      return;
    }

    const status = onboarding?.status ?? null;
    const complete = status === "active" || !!onboarding?.operational_access_granted_at;
    const terminal = status === "suspended" || status === "offboarded";
    // The programme stages (terms/approval/access) only gate the onboarding
    // roles themselves; other staff may hold an onboarding_status row purely
    // from their LinkedIn attestation, which must not look perpetually
    // "incomplete" here.
    const onboardingIncomplete =
      isOnboardingRole && (onboardingError ? true : !complete);
    // Missing, rejected, or incomplete engagement form — applies to all staff
    // roles. On a query error the form is unknown, so do not remind on that
    // basis.
    const formPending =
      !engagementError &&
      (!engagementForm ||
        engagementForm.status === "rejected" ||
        missingEngagementFields(engagementForm).length > 0);
    // Mandatory LinkedIn position + social-following attestation (all staff).
    const linkedinPending =
      !onboardingError &&
      !(
        onboarding?.linkedin_position_confirmed_at &&
        onboarding?.social_follow_confirmed_at &&
        onboarding?.linkedin_profile_url
      );
    const needsReminder = !terminal && (onboardingIncomplete || formPending || linkedinPending);
    const alreadyShown =
      typeof window !== "undefined" &&
      window.sessionStorage.getItem("mv-onboarding-reminder-login") === loginKey;

    setRemindedLogin(loginKey);
    if (needsReminder && !alreadyShown && typeof window !== "undefined") {
      window.sessionStorage.setItem("mv-onboarding-reminder-login", loginKey);
      // Never overlap the site guide (or another popup): show now only when
      // the popup slot is free, otherwise queue — the reminder opens as
      // soon as the showing popup is finished/skipped/closed.
      if (requestPopup("onboarding-reminder")) {
        setReminderOpen(true);
      } else {
        setReminderPending(true);
      }
    }
  }, [
    isOnboardingRole,
    loading,
    loginKey,
    onboarding,
    onboardingError,
    onboardingFetching,
    onboardingLoading,
    engagementForm,
    engagementError,
    engagementFetching,
    engagementLoading,
    remindedLogin,
    role,
  ]);

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center">
        <LoadingState label="Loading your workspace…" />
      </div>
    );
  }

  if (profile && profile.active === false) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-background px-6">
        <div className="surface max-w-md rounded-md p-8 text-center">
          <p className="wordmark text-lg text-foreground">MURIVEST</p>
          <h1 className="mt-4 text-lg font-semibold text-foreground">
            Account deactivated
          </h1>
          <p className="mt-2 text-sm text-muted-foreground">
            Your account ({profile.email}) has been deactivated by an administrator
            (Staff &amp; roles). Please contact the Managing Director if you believe this is a
            mistake.
          </p>
          <Button
            variant="outline"
            className="mt-6"
            onClick={async () => {
              await supabase.auth.signOut();
              window.location.href = "/auth/login";
            }}
          >
            Sign out
          </Button>
        </div>
      </div>
    );
  }

  if (!role) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-background px-6">
        <div className="surface max-w-md rounded-md p-8 text-center">
          <p className="wordmark text-lg text-foreground">MURIVEST</p>
          <h1 className="mt-4 text-lg font-semibold text-foreground">
            Awaiting role assignment
          </h1>
          <p className="mt-2 text-sm text-muted-foreground">
            Your account ({profile?.email}) has been created but no role has been assigned
            yet. The Managing Director must assign your role before you can access the
            internal system.
          </p>
          <Button
            variant="outline"
            className="mt-6"
            onClick={async () => {
              await supabase.auth.signOut();
              window.location.href = "/auth/login";
            }}
          >
            Sign out
          </Button>
        </div>
      </div>
    );
  }

  // Access gate: the Junior Capital advisor and Applicant roles must complete
  // onboarding and mandatory training before accessing operational tools.
  // The gate lifts once an advisor is approved or operational access is granted.
  const onboardingStatus = onboarding?.status ?? null;
  const onboardingComplete =
    onboardingStatus === "approved" ||
    onboardingStatus === "active" ||
    !!onboarding?.operational_access_granted_at;
  const isRestrictedRole =
    role === "applicant" || (role === "junior_capital_advisor" && !onboardingComplete);
  const isOnAllowedPath = ONBOARDING_ALLOWED_PATHS.some(
    (p) => location.pathname === p || location.pathname.startsWith(`${p}/`),
  );

  // While the onboarding record is still loading, wait rather than flashing
  // the "Onboarding required" screen at an already-onboarded advisor.
  if (role === "junior_capital_advisor" && onboardingLoading) {
    return (
      <div className="flex min-h-screen items-center justify-center">
        <LoadingState label="Loading your workspace…" />
      </div>
    );
  }

  if (isRestrictedRole && !isOnAllowedPath) {
    return (
      <>
        <div className="flex min-h-screen items-center justify-center bg-background px-6">
          <div className="surface max-w-md rounded-md p-8 text-center">
            <p className="wordmark text-lg text-foreground">MURIVEST</p>
            <h1 className="mt-4 text-lg font-semibold text-foreground">
              Onboarding required
            </h1>
            <p className="mt-2 text-sm text-muted-foreground">
              Your account ({profile?.email}) is assigned the {role.replace(/_/g, " ")} role,
              but onboarding and mandatory training must be completed before you can access
              operational tools.
            </p>
            <Button
              variant="outline"
              className="mt-6"
              onClick={() => {
                window.location.href = "/app/onboarding";
              }}
            >
              Go to onboarding
            </Button>
          </div>
        </div>
        <OnboardingReminderDialog open={reminderVisible} onOpenChange={handleReminderOpenChange} />
      </>
    );
  }

  return (
    <AppShell restrictTo={isRestrictedRole ? ONBOARDING_ALLOWED_PATHS : undefined}>
      <Outlet />
      <SiteGuide />
      <OnboardingReminderDialog open={reminderVisible} onOpenChange={handleReminderOpenChange} />
    </AppShell>
  );
}

function OnboardingReminderDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  if (!open) return null;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Complete your onboarding</DialogTitle>
          <DialogDescription>
            Your onboarding is not complete yet. Please submit your engagement &amp; acceptance
            form if you have not already — or complete any missing details and re-submit it — add
            your Murivest position on LinkedIn and follow Murivest on all platforms, and review
            your remaining steps, including required terms, training, approvals, or profile assignments.
          </DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Remind me later
          </Button>
          <Button asChild onClick={() => onOpenChange(false)}>
            <Link to="/app/onboarding">Continue onboarding</Link>
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
