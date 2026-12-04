import { createFileRoute, Link, Outlet, useLocation } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";

import { AppShell } from "@/components/app/AppShell";
import { LoadingState } from "@/components/app/ui-kit";
import { useAuth } from "@/lib/auth";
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
};

function AppLayout() {
  const { loading, role, profile, session } = useAuth();
  const location = useLocation();
  const [reminderOpen, setReminderOpen] = useState(false);
  const [remindedLogin, setRemindedLogin] = useState<string | null>(null);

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
        .select("status, approved_at, terms_accepted_at, country_id, supervisor_id, operational_access_granted_at")
        .eq("user_id", session!.user.id)
        .maybeSingle();
      if (error) throw error;
      return (data ?? null) as OnboardingRow | null;
    },
    refetchOnMount: "always",
  });

  const isOnboardingRole = role === "junior_capital_advisor" || role === "applicant";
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
      remindedLogin === loginKey
    ) {
      return;
    }

    const applicable = isOnboardingRole || !!onboarding;
    const status = onboarding?.status ?? null;
    const complete = status === "active" || !!onboarding?.operational_access_granted_at;
    const terminal = status === "suspended" || status === "offboarded";
    const needsReminder =
      applicable && !terminal && (onboardingError ? isOnboardingRole : !complete);
    const alreadyShown =
      typeof window !== "undefined" &&
      window.sessionStorage.getItem("mv-onboarding-reminder-login") === loginKey;

    setRemindedLogin(loginKey);
    if (needsReminder && !alreadyShown && typeof window !== "undefined") {
      window.sessionStorage.setItem("mv-onboarding-reminder-login", loginKey);
    }
    setReminderOpen(needsReminder && !alreadyShown);
  }, [
    isOnboardingRole,
    loading,
    loginKey,
    onboarding,
    onboardingError,
    onboardingFetching,
    onboardingLoading,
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
        <OnboardingReminderDialog open={reminderOpen} onOpenChange={setReminderOpen} />
      </>
    );
  }

  return (
    <AppShell restrictTo={isRestrictedRole ? ONBOARDING_ALLOWED_PATHS : undefined}>
      <Outlet />
      <OnboardingReminderDialog open={reminderOpen} onOpenChange={setReminderOpen} />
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
            Your onboarding is not complete yet. Please review your remaining steps, including
            required terms, training, approvals, or profile assignments.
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
