import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { useRef, useState } from "react";
import { toast } from "sonner";

import { useAuth } from "@/lib/auth";
import { friendlyError } from "@/lib/format";
import { listStaff, newTables } from "@/lib/queries";
import {
  EmptyState,
  Field,
  LoadingState,
  PageHeader,
  Panel,
  StatCard,
  StatusBadge,
} from "@/components/app/ui-kit";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

export const Route = createFileRoute("/_authenticated/app/company-accounts")({
  component: CompanyAccountsPage,
});

type Account = {
  id: string;
  category: string;
  name: string;
  url: string | null;
  username: string | null;
  notes: string | null;
  is_active: boolean;
  created_at: string;
};

const CATEGORIES: { value: string; label: string }[] = [
  { value: "social_media", label: "Social media" },
  { value: "website", label: "Murivest websites & platforms" },
  { value: "email_platform", label: "Email & marketing platforms" },
  { value: "advertising", label: "Advertising" },
  { value: "finance_tools", label: "Finance & business tools" },
  { value: "other", label: "Other online accounts" },
];

const categoryLabel = (value: string) =>
  CATEGORIES.find((c) => c.value === value)?.label ?? "Other online accounts";

const emptyForm = {
  category: "social_media",
  name: "",
  url: "",
  username: "",
  notes: "",
  password: "",
  isActive: true,
};

function CompanyAccountsPage() {
  const { profile, can } = useAuth();
  const queryClient = useQueryClient();
  const canManage = can("company_accounts.manage");
  const canSeeByRole = can("company_accounts.view_passwords");
  const myId = profile?.id ?? "";

  const [search, setSearch] = useState("");
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<Account | null>(null);
  const [form, setForm] = useState(emptyForm);
  const [deleting, setDeleting] = useState<Account | null>(null);
  const [revealed, setRevealed] = useState<Record<string, string>>({});
  const revealTimers = useRef<Record<string, number>>({});

  const accountsQuery = useQuery({
    queryKey: ["company-online-accounts"],
    queryFn: async () => {
      const { data, error } = await newTables
        .from("company_online_accounts")
        .select("*")
        .order("category", { ascending: true })
        .order("name", { ascending: true });
      if (error) throw error;
      return (data ?? []) as Account[];
    },
  });

  // Individual content-worker grants (role permission also grants access).
  const myGrantQuery = useQuery({
    queryKey: ["company-password-grant", myId],
    enabled: !!myId && !canSeeByRole,
    queryFn: async () => {
      const { data, error } = await newTables
        .from("company_password_grants")
        .select("user_id")
        .eq("user_id", myId)
        .maybeSingle();
      if (error) throw error;
      return !!data;
    },
  });
  const canSeePasswords = canSeeByRole || myGrantQuery.data === true;

  const grantsQuery = useQuery({
    queryKey: ["company-password-grants"],
    enabled: canManage,
    queryFn: async () => {
      const { data, error } = await newTables
        .from("company_password_grants")
        .select("user_id, granted_by, created_at");
      if (error) throw error;
      return (data ?? []) as { user_id: string; granted_by: string | null; created_at: string }[];
    },
  });
  const staffQuery = useQuery({ queryKey: ["company-accounts-staff"], queryFn: listStaff, enabled: canManage });

  const grantedUserIds = new Set((grantsQuery.data ?? []).map((g) => g.user_id));

  const invalidateAccounts = () =>
    queryClient.invalidateQueries({ queryKey: ["company-online-accounts"] });

  const saveAccount = useMutation({
    mutationFn: async () => {
      if (!profile) throw new Error("Not signed in.");
      if (!form.name.trim()) throw new Error("Enter the account name.");
      const payload = {
        category: form.category,
        name: form.name.trim(),
        url: form.url.trim() || null,
        username: form.username.trim() || null,
        notes: form.notes.trim() || null,
        is_active: form.isActive,
        updated_at: new Date().toISOString(),
      };
      let accountId = editing?.id ?? null;
      if (editing) {
        const { data, error } = await newTables
          .from("company_online_accounts")
          .update(payload)
          .eq("id", editing.id)
          .select("id");
        if (error) throw error;
        if (!data || data.length === 0) {
          throw new Error("No account was updated — you may not have permission to manage company accounts.");
        }
      } else {
        const { data, error } = await newTables
          .from("company_online_accounts")
          .insert({ ...payload, created_by: profile.id })
          .select("id")
          .single();
        if (error) throw error;
        accountId = (data as { id: string }).id;
      }
      if (accountId && form.password) {
        const { error: passwordError } = await newTables
          .from("company_account_passwords")
          .upsert(
            {
              account_id: accountId,
              password: form.password,
              updated_by: profile.id,
              updated_at: new Date().toISOString(),
            },
            { onConflict: "account_id" },
          );
        if (passwordError) throw passwordError;
      }
    },
    onSuccess: () => {
      toast.success(editing ? "Account updated." : "Account added.");
      setFormOpen(false);
      setEditing(null);
      setForm(emptyForm);
      invalidateAccounts();
    },
    onError: (e) => toast.error(friendlyError(e, "Unable to save the account.")),
  });

  const deleteAccount = useMutation({
    mutationFn: async (account: Account) => {
      const { data, error } = await newTables
        .from("company_online_accounts")
        .delete()
        .eq("id", account.id)
        .select("id");
      if (error) throw error;
      if (!data || data.length === 0) {
        throw new Error("No account was deleted — you may not have permission to manage company accounts.");
      }
    },
    onSuccess: () => {
      toast.success("Account deleted.");
      setDeleting(null);
      invalidateAccounts();
    },
    onError: (e) => toast.error(friendlyError(e, "Unable to delete the account.")),
  });

  const toggleGrant = useMutation({
    mutationFn: async ({ userId, grant }: { userId: string; grant: boolean }) => {
      if (!profile) throw new Error("Not signed in.");
      if (grant) {
        const { error } = await newTables
          .from("company_password_grants")
          .insert({ user_id: userId, granted_by: profile.id });
        if (error) throw error;
      } else {
        const { data, error } = await newTables
          .from("company_password_grants")
          .delete()
          .eq("user_id", userId)
          .select("user_id");
        if (error) throw error;
        if (!data || data.length === 0) throw new Error("No grant was removed.");
      }
    },
    onSuccess: (_data, variables) => {
      toast.success(variables.grant ? "Password access granted." : "Password access revoked.");
      queryClient.invalidateQueries({ queryKey: ["company-password-grants"] });
    },
    onError: (e) => toast.error(friendlyError(e, "Unable to update password access.")),
  });

  async function revealPassword(account: Account) {
    if (revealed[account.id]) {
      hidePassword(account.id);
      return;
    }
    try {
      const { data, error } = await newTables
        .from("company_account_passwords")
        .select("password")
        .eq("account_id", account.id)
        .maybeSingle();
      if (error) throw error;
      const password = (data as { password: string } | null)?.password;
      if (!password) {
        toast.info("No password has been stored for this account yet.");
        return;
      }
      setRevealed((current) => ({ ...current, [account.id]: password }));
      // Auto-hide after 30 seconds.
      revealTimers.current[account.id] = window.setTimeout(() => hidePassword(account.id), 30_000);
    } catch (e) {
      toast.error(friendlyError(e, "Unable to reveal the password."));
    }
  }

  function hidePassword(accountId: string) {
    const timer = revealTimers.current[accountId];
    if (timer) window.clearTimeout(timer);
    setRevealed((current) => {
      const next = { ...current };
      delete next[accountId];
      return next;
    });
  }

  async function copyText(value: string, label: string) {
    try {
      await navigator.clipboard.writeText(value);
      toast.success(`${label} copied.`);
    } catch {
      toast.error(`Could not copy — select and copy it manually: ${value}`);
    }
  }

  function openEdit(account: Account) {
    setEditing(account);
    setForm({
      category: account.category,
      name: account.name,
      url: account.url ?? "",
      username: account.username ?? "",
      notes: account.notes ?? "",
      password: "",
      isActive: account.is_active,
    });
    setFormOpen(true);
  }

  const accounts = accountsQuery.data ?? [];
  const visible = accounts.filter((a) => {
    if (!search.trim()) return true;
    const haystack = `${a.name} ${a.username ?? ""} ${categoryLabel(a.category)}`.toLowerCase();
    return haystack.includes(search.trim().toLowerCase());
  });
  const grouped = CATEGORIES.map((category) => ({
    ...category,
    items: visible.filter((a) => a.category === category.value),
  })).filter((group) => group.items.length > 0);
  const stray = visible.filter((a) => !CATEGORIES.some((c) => c.value === a.category));

  return (
    <div className="space-y-6">
      <PageHeader
        title="Company online presence"
        description="Every Murivest website, social media account and online account in one place — links and usernames for all staff; passwords only for granted content workers."
        actions={
          canManage ? (
            <Button
              size="sm"
              onClick={() => {
                setEditing(null);
                setForm(emptyForm);
                setFormOpen(true);
              }}
            >
              + Add account
            </Button>
          ) : undefined
        }
      />

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Online accounts listed" value={accounts.length} tone="info" />
        <StatCard label="Social media accounts" value={accounts.filter((a) => a.category === "social_media").length} />
        <StatCard label="Websites & platforms" value={accounts.filter((a) => a.category === "website").length} />
        <StatCard
          label="Your password access"
          value={canSeePasswords ? "Granted" : "Not granted"}
          tone={canSeePasswords ? "success" : "default"}
          hint={canSeePasswords ? "Passwords auto-hide after 30 seconds" : "Ask an administrator"}
        />
      </div>

      <Panel>
        <div className="flex flex-wrap items-center gap-2">
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search accounts, platforms or usernames…"
            className="max-w-sm"
          />
          <p className="text-xs text-muted-foreground">
            {canSeePasswords
              ? "You can reveal stored passwords (shown for 30 seconds)."
              : "Passwords are hidden — visible only to granted content workers. Links and usernames are open to all staff."}
          </p>
        </div>
      </Panel>

      {accountsQuery.isLoading ? (
        <LoadingState label="Loading company accounts…" />
      ) : accountsQuery.isError ? (
        <EmptyState
          message="Company accounts are unavailable."
          hint="If this is the first time opening this page, apply the company accounts migration (20261212000003) in Supabase."
        />
      ) : visible.length === 0 ? (
        <EmptyState
          message="No accounts match."
          hint={
            canManage
              ? "Use “Add account” to record a Murivest website, social profile or online account."
              : "Accounts are added by an administrator — check back soon."
          }
        />
      ) : (
        [...grouped, ...(stray.length ? [{ value: "other", label: "Other online accounts", items: stray }] : [])].map((group) => (
          <Panel key={group.value} title={group.label}>
            <ul className="space-y-3">
              {group.items.map((account) => {
                const password = revealed[account.id];
                return (
                  <li key={account.id} className="rounded-md border border-border p-4">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="font-medium text-foreground">
                          {account.name}
                          {!account.is_active ? (
                            <span className="ml-2"><StatusBadge tone="neutral">Inactive</StatusBadge></span>
                          ) : null}
                        </p>
                        {account.notes ? <p className="mt-0.5 text-xs text-muted-foreground">{account.notes}</p> : null}
                      </div>
                      <div className="flex flex-wrap gap-1">
                        {account.url ? (
                          <Button asChild size="sm" variant="outline">
                            <a href={account.url} target="_blank" rel="noreferrer">Open site</a>
                          </Button>
                        ) : null}
                        {canManage ? (
                          <>
                            <Button size="sm" variant="outline" onClick={() => openEdit(account)}>Edit</Button>
                            <Button size="sm" variant="destructive" onClick={() => setDeleting(account)}>Delete</Button>
                          </>
                        ) : null}
                      </div>
                    </div>

                    <div className="mt-3 grid gap-2 text-sm sm:grid-cols-2">
                      <p>
                        <span className="text-muted-foreground">Username/handle: </span>
                        {account.username ?? "—"}
                        {account.username ? (
                          <Button size="sm" variant="ghost" className="ml-2 h-6 px-2 text-xs" onClick={() => copyText(account.username as string, "Username")}>
                            Copy
                          </Button>
                        ) : null}
                      </p>
                      <p className="flex flex-wrap items-center gap-2">
                        <span className="text-muted-foreground">Password: </span>
                        {canSeePasswords ? (
                          password ? (
                            <>
                              <span className="font-mono font-medium">{password}</span>
                              <Button size="sm" variant="ghost" className="h-6 px-2 text-xs" onClick={() => copyText(password, "Password")}>
                                Copy
                              </Button>
                              <Button size="sm" variant="ghost" className="h-6 px-2 text-xs" onClick={() => hidePassword(account.id)}>
                                Hide
                              </Button>
                            </>
                          ) : (
                            <Button size="sm" variant="outline" className="h-6 px-2 text-xs" onClick={() => revealPassword(account)}>
                              Reveal
                            </Button>
                          )
                        ) : (
                          <span className="text-xs text-muted-foreground">•••••• (granted content workers only)</span>
                        )}
                      </p>
                    </div>

                    {account.url ? (
                      <p className="mt-1 truncate text-xs text-muted-foreground">
                        <a href={account.url} target="_blank" rel="noreferrer" className="underline underline-offset-4">
                          {account.url}
                        </a>
                      </p>
                    ) : null}
                  </li>
                );
              })}
            </ul>
          </Panel>
        ))
      )}

      {canManage ? (
        <Panel
          title="Password access for content workers"
          description="Grant individual staff members access to view the stored passwords above. Managing Director and Secretariat role holders already have access by role."
        >
          {staffQuery.isLoading || grantsQuery.isLoading ? (
            <p className="text-sm text-muted-foreground">Loading staff…</p>
          ) : (
            <ul className="divide-y divide-border">
              {(staffQuery.data ?? []).map((person) => {
                const byRole = canSeeByRole && person.id === myId;
                const granted = grantedUserIds.has(person.id);
                return (
                  <li key={person.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
                    <div>
                      <p className="text-sm font-medium">{person.full_name || person.email}</p>
                      <p className="text-xs text-muted-foreground">{person.email}</p>
                    </div>
                    {byRole ? (
                      <StatusBadge tone="success">Access by role (you)</StatusBadge>
                    ) : granted ? (
                      <div className="flex items-center gap-2">
                        <StatusBadge tone="success">Granted</StatusBadge>
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={toggleGrant.isPending}
                          onClick={() => toggleGrant.mutate({ userId: person.id, grant: false })}
                        >
                          Revoke
                        </Button>
                      </div>
                    ) : (
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={toggleGrant.isPending}
                        onClick={() => toggleGrant.mutate({ userId: person.id, grant: true })}
                      >
                        Grant password access
                      </Button>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </Panel>
      ) : null}

      {/* Add / edit account */}
      <Dialog open={formOpen} onOpenChange={(o) => { setFormOpen(o); if (!o) setEditing(null); }}>
        <DialogContent className="max-h-[88vh] overflow-y-auto sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>{editing ? "Edit account" : "Add company account"}</DialogTitle>
            <DialogDescription>
              Record a Murivest social profile, website or online account. The password is stored separately and is only visible to granted content workers.
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-4 p-1">
            <Field label="Category *">
              <Select value={form.category} onValueChange={(v) => setForm((f) => ({ ...f, category: v }))}>
                <SelectTrigger className="w-full"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {CATEGORIES.map((c) => (
                    <SelectItem key={c.value} value={c.value}>{c.label}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
            <Field label="Account name *">
              <Input value={form.name} onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))} placeholder="e.g. Instagram — Murivest" />
            </Field>
            <Field label="URL">
              <Input value={form.url} onChange={(e) => setForm((f) => ({ ...f, url: e.target.value }))} placeholder="https://…" />
            </Field>
            <Field label="Username / handle">
              <Input value={form.username} onChange={(e) => setForm((f) => ({ ...f, username: e.target.value }))} placeholder="@handle or login email" />
            </Field>
            <Field label={editing ? "New password (leave blank to keep current)" : "Password"}>
              <Input type="text" value={form.password} onChange={(e) => setForm((f) => ({ ...f, password: e.target.value }))} autoComplete="off" placeholder={editing ? "•••••••• (unchanged)" : "Stored securely for granted staff"} />
            </Field>
            <Field label="Notes">
              <textarea
                value={form.notes}
                onChange={(e) => setForm((f) => ({ ...f, notes: e.target.value }))}
                rows={2}
                className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-ring"
                placeholder="What this account is used for…"
              />
            </Field>
            <label className="flex items-center gap-2 text-sm text-foreground">
              <Checkbox checked={form.isActive} onCheckedChange={(checked) => setForm((f) => ({ ...f, isActive: checked === true }))} />
              <span>Active account</span>
            </label>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setFormOpen(false)}>Cancel</Button>
            <Button onClick={() => saveAccount.mutate()} disabled={saveAccount.isPending}>
              {saveAccount.isPending ? "Saving…" : editing ? "Save changes" : "Add account"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Confirm delete */}
      <Dialog open={!!deleting} onOpenChange={(o) => !o && setDeleting(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Delete this account entry?</DialogTitle>
            <DialogDescription>
              {deleting ? (
                <>
                  <span className="font-medium text-foreground">{deleting.name}</span> and its stored password will be removed from the directory. This cannot be undone.
                </>
              ) : null}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDeleting(null)}>Cancel</Button>
            <Button variant="destructive" disabled={deleteAccount.isPending} onClick={() => deleting && deleteAccount.mutate(deleting)}>
              {deleteAccount.isPending ? "Deleting…" : "Delete account"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
