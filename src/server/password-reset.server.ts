import { serverAdminClient } from "@/server/request-auth.server";

export const PASSWORD_RESET_GENERIC_MESSAGE =
  "If this login is registered, a password-change email has been sent to the primary address.";

function uniqueAddresses(values: (string | null | undefined)[]): string[] {
  const seen = new Set<string>();
  for (const value of values) {
    if (!value) continue;
    const normalized = value.trim().toLowerCase();
    if (normalized) seen.add(normalized);
  }
  return Array.from(seen);
}

/**
 * Server-side password reset delivery for staff accounts.
 *
 * Uses Supabase Admin generate_link to obtain a single-use recovery token,
 * then sends a Murivest link directly to /auth/reset-password?token_hash=...
 * rather than relying on the hosted /auth/v1/verify redirect. This avoids the
 * "Verify requires a verification type" failure and always queues email to
 * the staff member's primary and registered secondary addresses.
 */
export async function requestStaffPasswordReset(origin: string, rawEmail: string): Promise<void> {
  const email = rawEmail.trim().toLowerCase();
  if (!email || email.length > 320 || !email.includes("@")) return;

  const admin = serverAdminClient();

  // Resolve primary profile by primary work email, secondary profile email, or alias.
  let profile:
    | { id: string; email: string | null; secondary_email: string | null; full_name: string | null; active: boolean | null }
    | null = null;

  const primaryLookup = await admin
    .from("profiles")
    .select("id, email, secondary_email, full_name, active")
    .ilike("email", email)
    .maybeSingle();
  if (primaryLookup.data) profile = primaryLookup.data;

  if (!profile) {
    const secondaryLookup = await admin
      .from("profiles")
      .select("id, email, secondary_email, full_name, active")
      .ilike("secondary_email", email)
      .maybeSingle();
    if (secondaryLookup.data) profile = secondaryLookup.data;
  }

  if (!profile) {
    const aliasLookup = await admin
      .from("staff_login_aliases")
      .select("user_id")
      .eq("alias_email", email)
      .maybeSingle();
    if (aliasLookup.data?.user_id) {
      const byId = await admin
        .from("profiles")
        .select("id, email, secondary_email, full_name, active")
        .eq("id", aliasLookup.data.user_id)
        .maybeSingle();
      if (byId.data) profile = byId.data;
    }
  }

  if (!profile?.active || !profile.email) return;

  const primaryEmail = profile.email.trim().toLowerCase();
  const aliases = await admin
    .from("staff_login_aliases")
    .select("alias_email")
    .eq("user_id", profile.id);
  const addresses = uniqueAddresses([
    primaryEmail,
    profile.secondary_email,
    ...((aliases.data ?? []).map((row) => row.alias_email as string)),
  ]);

  // Basic duplicate-email protection: do not send again within 60 seconds.
  const recent = await admin
    .from("email_queue")
    .select("id")
    .eq("recipient_id", profile.id)
    .eq("type", "password_reset")
    .gte("created_at", new Date(Date.now() - 60_000).toISOString())
    .limit(1);
  if ((recent.data ?? []).length > 0) return;

  const supabaseUrl = (process.env["SUPABASE_URL"] || process.env["SUPABASE_PROJECT_URL"] || "").replace(/\/$/, "");
  const serviceKey = process.env["SUPABASE_SERVICE_ROLE_KEY"] || process.env["SUPABASE_A_SERVICE_ROLE_KEY"];
  if (!supabaseUrl || !serviceKey) {
    console.error("Password reset skipped: Supabase admin configuration is unavailable.");
    return;
  }

  const linkResponse = await fetch(`${supabaseUrl}/auth/v1/admin/generate_link`, {
    method: "POST",
    headers: {
      apikey: serviceKey,
      Authorization: `Bearer ${serviceKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      type: "recovery",
      email: primaryEmail,
      redirect_to: `${origin}/auth/reset-password`,
    }),
  });
  if (!linkResponse.ok) {
    console.error("Password reset link generation failed with status", linkResponse.status);
    return;
  }
  const linkData = (await linkResponse.json()) as {
    hashed_token?: string;
    action_link?: string;
    properties?: { hashed_token?: string; action_link?: string };
  };
  const hashedToken = linkData.properties?.hashed_token ?? linkData.hashed_token;
  const actionLink = linkData.action_link ?? linkData.properties?.action_link;
  const resetLink = hashedToken
    ? `${origin}/auth/reset-password?token_hash=${encodeURIComponent(hashedToken)}&type=recovery`
    : actionLink;
  if (!resetLink) {
    console.error("Password reset link generation returned no token.");
    return;
  }

  const body = [
    `A password reset was requested for your Murivest Operations staff account (${primaryEmail}).`,
    "",
    "Open this secure link to set a new password:",
    resetLink,
    "",
    "This link is single-use and expires shortly. If you did not request a password reset, you can ignore this email — your password will remain unchanged.",
  ].join("\n");

  const rows = addresses.map((address) => ({
    recipient_id: profile.id,
    recipient_email: address,
    recipient_name: profile.full_name ?? null,
    recipient_kind: "staff_account",
    type: "password_reset",
    title: "Reset your Murivest Operations password",
    body,
    module: "settings",
    record_id: "password-reset",
  }));
  const { error: queueError } = await admin.from("email_queue").insert(rows);
  if (queueError) {
    console.error("Password reset email queue failed", queueError.message);
  }
}
