import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { Loader2 } from "lucide-react";

import { supabase } from "@/integrations/supabase/client";
import { COMPANY } from "@/lib/constants";
import { newTables } from "@/lib/queries";
import { Button } from "@/components/ui/button";

export const Route = createFileRoute("/auth/callback")({
  ssr: false,
  head: () => ({
    meta: [
      { title: "Signing in — Murivest Internal System" },
      { name: "description", content: "Complete Google sign-in for Murivest Internal Operations." },
    ],
  }),
  component: AuthCallbackPage,
});

function AuthCallbackPage() {
  const navigate = useNavigate();
  const [error, setError] = useState<string | null>(null);
  const handledRef = useRef(false);

  useEffect(() => {
    let cancelled = false;

    const cleanUrl = () => {
      try {
        window.history.replaceState({}, "", "/auth/callback");
      } catch {
        // Ignore URL cleanup failures.
      }
    };

    const finish = async (session: Awaited<ReturnType<typeof supabase.auth.getSession>>["data"]["session"]) => {
      if (cancelled || handledRef.current || !session) return;
      handledRef.current = true;
      cleanUrl();

      const [profileRes, roleRes] = await Promise.all([
        newTables.from("profiles").select("active").eq("id", session.user.id).maybeSingle(),
        newTables.from("user_roles").select("role").eq("user_id", session.user.id).limit(1),
      ]);
      if (cancelled) return;

      const profile = profileRes.data as { active?: boolean } | null;
      const roles = (roleRes.data ?? []) as { role?: string }[];
      if (!profile?.active || roles.length === 0 || roleRes.error || profileRes.error) {
        await supabase.auth.signOut();
        if (!cancelled) {
          setError(
            "This Google account is not linked to an active Murivest staff account. Sign in with your work email and password, or ask an administrator to verify your account.",
          );
        }
        return;
      }

      navigate({ to: "/app/dashboard", replace: true });
    };

    const search = new URLSearchParams(window.location.search);
    const oauthError = search.get("error_description") || search.get("error");
    if (oauthError) {
      setError(oauthError);
      return;
    }

    const { data: sub } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === "SIGNED_IN" || event === "INITIAL_SESSION") {
        if (session) void finish(session);
      }
    });

    const run = async () => {
      const code = search.get("code");
      if (code) {
        const { data, error: exchangeError } = await supabase.auth.exchangeCodeForSession(code);
        if (!exchangeError && data.session) {
          await finish(data.session);
          return;
        }
      }
      const { data } = await supabase.auth.getSession();
      if (data.session) {
        await finish(data.session);
        return;
      }
      // Implicit hash detection can settle asynchronously; give it a moment.
      window.setTimeout(async () => {
        if (cancelled || handledRef.current) return;
        const retry = await supabase.auth.getSession();
        if (retry.data.session) {
          await finish(retry.data.session);
          return;
        }
        if (!cancelled && !handledRef.current) {
          handledRef.current = true;
          setError("Sign-in could not be completed. Please return to sign in and try again.");
        }
      }, 3500);
    };
    void run();

    return () => {
      cancelled = true;
      sub.subscription.unsubscribe();
    };
  }, [navigate]);

  return (
    <div className="grid min-h-screen place-items-center bg-background px-6 py-12">
      <div className="w-full max-w-sm text-center">
        <img src={COMPANY.logo} alt={COMPANY.name} className="mx-auto mb-4 h-12 w-auto object-contain" />
        <h1 className="text-xl font-semibold text-foreground">Signing you in</h1>
        <p className="mt-1 text-sm text-muted-foreground">{COMPANY.name} — Internal System</p>

        {error ? (
          <div className="mt-6 space-y-4">
            <p className="rounded-md border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive">
              {error}
            </p>
            <Button className="w-full" onClick={() => navigate({ to: "/auth/login", replace: true })}>
              Back to sign in
            </Button>
          </div>
        ) : (
          <div className="mt-6 flex items-center justify-center gap-2 text-sm text-muted-foreground">
            <Loader2 className="size-4 animate-spin" /> Completing Google sign-in…
          </div>
        )}
      </div>
    </div>
  );
}
