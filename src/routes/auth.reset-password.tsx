import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Loader2 } from "lucide-react";

import { supabase } from "@/integrations/supabase/client";
import { COMPANY } from "@/lib/constants";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Field } from "@/components/app/ui-kit";

export const Route = createFileRoute("/auth/reset-password")({
  ssr: false,
  head: () => ({
    meta: [
      { title: "Reset password — Murivest Internal System" },
      {
        name: "description",
        content: "Set a new password for your Murivest Internal System staff account.",
      },
    ],
  }),
  component: ResetPasswordPage,
});

function ResetPasswordPage() {
  const navigate = useNavigate();
  const [ready, setReady] = useState(false);
  const [hasSession, setHasSession] = useState(false);
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let cancelled = false;
    const { data: sub } = supabase.auth.onAuthStateChange((event, session) => {
      if (cancelled) return;
      if (event === "PASSWORD_RECOVERY" || session) {
        setHasSession(true);
        setReady(true);
      }
    });

    const search = new URLSearchParams(window.location.search);
    const tokenHash = search.get("token_hash");
    const type = search.get("type");
    const code = search.get("code");

    if (tokenHash && type === "recovery") {
      // Direct Murivest recovery link: verify the single-use token hash.
      void supabase.auth
        .verifyOtp({ token_hash: tokenHash, type: "recovery" })
        .then(({ data: verified, error }) => {
          if (cancelled) return;
          if (!error && verified.session) setHasSession(true);
          if (error) console.warn("Reset link verification failed:", error.message);
          // Remove the single-use token from the visible URL.
          window.history.replaceState({}, "", "/auth/reset-password");
          setReady(true);
        })
        .catch(() => {
          if (!cancelled) setReady(true);
        });
    } else if (code) {
      // PKCE callback fallback.
      void supabase.auth
        .exchangeCodeForSession(code)
        .then(({ data: exchanged, error }) => {
          if (cancelled) return;
          if (!error && exchanged.session) setHasSession(true);
          window.history.replaceState({}, "", "/auth/reset-password");
          setReady(true);
        })
        .catch(() => {
          if (!cancelled) setReady(true);
        });
    } else {
      supabase.auth.getSession().then(({ data }) => {
        if (cancelled) return;
        if (data.session) setHasSession(true);
        setReady(true);
      });
    }

    return () => {
      cancelled = true;
      sub.subscription.unsubscribe();
    };
  }, []);

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    if (busy) return;
    if (password.length < 8) {
      toast.error("Password must be at least 8 characters.");
      return;
    }
    if (password !== confirmPassword) {
      toast.error("Passwords do not match.");
      return;
    }
    setBusy(true);
    try {
      const { error } = await supabase.auth.updateUser({ password });
      if (error) {
        toast.error(error.message);
        return;
      }
      toast.success("Password changed. Please sign in with your new password.");
      await supabase.auth.signOut();
      navigate({ to: "/auth/login", replace: true });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="grid min-h-screen place-items-center bg-background px-6 py-12">
      <div className="w-full max-w-sm">
        <div className="mb-8 text-center">
          <img src={COMPANY.logo} alt={COMPANY.name} className="mx-auto mb-4 h-12 w-auto object-contain" />
          <h1 className="text-xl font-semibold text-foreground">Set a new password</h1>
          <p className="mt-1 text-sm text-muted-foreground">{COMPANY.name} — Internal System</p>
        </div>

        {!ready ? (
          <p className="text-center text-sm text-muted-foreground">Verifying your reset link…</p>
        ) : hasSession ? (
          <form onSubmit={handleSubmit} className="space-y-4">
            <Field label="New password">
              <Input
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
                minLength={8}
                autoComplete="new-password"
              />
            </Field>
            <Field label="Confirm new password">
              <Input
                type="password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                required
                minLength={8}
                autoComplete="new-password"
              />
            </Field>
            <Button type="submit" className="w-full" disabled={busy}>
              {busy ? <Loader2 className="mr-2 size-4 animate-spin" /> : null}
              Change password
            </Button>
          </form>
        ) : (
          <div className="space-y-4 text-center">
            <p className="text-sm text-muted-foreground">
              This reset link is missing, invalid or has expired. Request a new password-change
              email — from the sign-in page, or ask an administrator to send one from Staff &amp;
              roles.
            </p>
            <Button className="w-full" onClick={() => navigate({ to: "/auth/login" })}>
              Back to sign in
            </Button>
          </div>
        )}
      </div>
    </div>
  );
}
