import { createClient } from "@supabase/supabase-js";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { toast } from "sonner";

import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/lib/auth";
import { ROLE_LABEL, optionsOf } from "@/lib/constants";
import { formatDate, friendlyError, text } from "@/lib/format";
import { callRpc, newTables, rpcErrorMessage } from "@/lib/queries";
import { requestPasswordReset } from "@/lib/server-api";
import { flushEmailQueue } from "@/lib/email-dispatch";
import {
  Cell,
  DataTable,
  Field,
  LoadingState,
  PageHeader,
  Panel,
  Row,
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

export const Route = createFileRoute("/_authenticated/app/users")({
  component: UsersPage,
});

type UserRow = {
  id: string;
  full_name: string;
  email: string;
  secondary_email: string | null;
  job_title: string;
  phone: string | null;
  active: boolean;
  created_at: string;
  role: string | null;
};

function UsersPage() {
  const { can, profile } = useAuth();
  const queryClient = useQueryClient();
  const canManage = can("users.manage");

  const [editingUser, setEditingUser] = useState<UserRow | null>(null);
  const [editForm, setEditForm] = useState({
    fullName: "",
    jobTitle: "",
    phone: "",
    secondaryEmail: "",
    active: true,
  });
  const [creating, setCreating] = useState(false);
  const [createForm, setCreateForm] = useState({
    fullName: "",
    email: "",
    jobTitle: "",
    password: "",
    role: "",
  });
  const [deletingUser, setDeletingUser] = useState<UserRow | null>(null);
  const [resettingUser, setResettingUser] = useState<UserRow | null>(null);

  const { data, isLoading } = useQuery({
    queryKey: ["users-with-roles"],
    queryFn: async () => {
      const [{ data: profiles, error }, { data: roles, error: roleError }] = await Promise.all([
        supabase.from("profiles").select("*").order("full_name"),
        supabase.from("user_roles").select("user_id, role"),
      ]);
      if (error) throw error;
      if (roleError) throw roleError;
      return (profiles ?? []).map((p) => ({
        ...p,
        role: roles?.find((r) => r.user_id === p.id)?.role ?? null,
      })) as unknown as UserRow[];
    },
  });

  const invalidateUsers = () =>
    queryClient.invalidateQueries({ queryKey: ["users-with-roles"] });

  const setRole = useMutation({
    mutationFn: async ({ userId, role }: { userId: string; role: string }) => {
      const { error } = await supabase.rpc("set_user_role", {
        _user_id: userId,
        _role: role as never,
      });
      if (error) throw error;
    },
    onSuccess: () => {
      toast.success("Role updated.");
      queryClient.invalidateQueries();
    },
    onError: (e) => toast.error(friendlyError(e, "Unable to change the role.")),
  });

  const updateUser = useMutation({
    mutationFn: async () => {
      if (!editingUser) throw new Error("No user selected.");
      if (!editForm.fullName.trim()) throw new Error("Full name is required.");
      if (editingUser.id === profile?.id && !editForm.active) {
        throw new Error("You cannot deactivate your own account.");
      }
      const primaryEmail = editingUser.email.trim().toLowerCase();
      const secondaryEmail = editForm.secondaryEmail.trim().toLowerCase();
      if (secondaryEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(secondaryEmail)) {
        throw new Error("Enter a valid secondary email address.");
      }
      if (secondaryEmail && secondaryEmail === primaryEmail) {
        throw new Error("The secondary email must be different from the primary work email.");
      }
      const { data: updated, error } = await newTables
        .from("profiles")
        .update({
          full_name: editForm.fullName.trim(),
          job_title: editForm.jobTitle.trim(),
          phone: editForm.phone.trim() || null,
          secondary_email: secondaryEmail || null,
          active: editForm.active,
          updated_at: new Date().toISOString(),
        })
        .eq("id", editingUser.id)
        .select("id");
      if (error) throw error;
      if (!updated || updated.length === 0) {
        throw new Error("No profile was updated — you may not have permission to manage users.");
      }
    },
    onSuccess: () => {
      toast.success("User updated.");
      setEditingUser(null);
      invalidateUsers();
    },
    onError: (e) => {
      const message = e instanceof Error ? e.message : "";
      if (
        /^(Full name is required|You cannot deactivate your own account|Enter a valid secondary email address|The secondary email|This email is already)/i.test(
          message,
        )
      ) {
        toast.error(message);
        return;
      }
      toast.error(friendlyError(e, "Unable to update the user."));
    },
  });

  const createUser = useMutation({
    mutationFn: async () => {
      const email = createForm.email.trim().toLowerCase();
      if (!createForm.fullName.trim()) throw new Error("Full name is required.");
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error("Enter a valid email address.");
      if (createForm.password.length < 8) throw new Error("Password must be at least 8 characters.");

      const url = import.meta.env["VITE_SUPABASE_URL"] as string | undefined;
      const key = import.meta.env["VITE_SUPABASE_PUBLISHABLE_KEY"] as string | undefined;
      if (!url || !key) throw new Error("Supabase is not configured, so users cannot be created here.");

      // A throwaway secondary client creates the account without touching the
      // signed-in administrator's session. The profile row is created by the
      // on_auth_user_created trigger; the role is assigned afterwards with
      // the administrator's own (users.manage) session.
      const temp = createClient(url, key, {
        auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
      });
      const { data: created, error } = await temp.auth.signUp({
        email,
        password: createForm.password,
        options: {
          emailRedirectTo: `${window.location.origin}/app/dashboard`,
          data: { full_name: createForm.fullName.trim(), job_title: createForm.jobTitle.trim() },
        },
      });
      if (error) throw error;
      const newUserId = created.user?.id;
      const sessionCreated = !!created.session;
      await temp.auth.signOut();
      if (!newUserId || (created.user?.identities?.length ?? 1) === 0) {
        throw new Error("That email address is already registered. Use Edit on the existing user instead.");
      }
      if (createForm.role) {
        const { error: roleError } = await supabase.rpc("set_user_role", {
          _user_id: newUserId,
          _role: createForm.role as never,
        });
        if (roleError) {
          throw new Error(
            `User created, but the role could not be assigned (${roleError.message}). Assign it from the list.`,
          );
        }
      }
      return sessionCreated;
    },
    onSuccess: (sessionCreated) => {
      toast.success(
        sessionCreated
          ? "User created. Share the temporary password securely or send them a password-reset email."
          : "User created. They will receive a confirmation email and must confirm before signing in.",
      );
      setCreating(false);
      setCreateForm({ fullName: "", email: "", jobTitle: "", password: "", role: "" });
      invalidateUsers();
    },
    onError: (e) => toast.error(friendlyError(e, "Unable to create the user.")),
  });

  const deleteUser = useMutation({
    mutationFn: async (user: UserRow) => {
      const { error } = await callRpc("admin_delete_user", { _user_id: user.id });
      if (error) {
        throw new Error(rpcErrorMessage(error, "Unable to delete the user."));
      }
    },
    onSuccess: () => {
      toast.success("User deleted.");
      setDeletingUser(null);
      invalidateUsers();
    },
    onError: (e) => toast.error(friendlyError(e, "Unable to delete the user.")),
  });

  const sendPasswordReset = useMutation({
    mutationFn: async (user: UserRow) => {
      await requestPasswordReset(user.email);
      await flushEmailQueue();
    },
    onSuccess: (_data, user) => {
      toast.success(`Password-change email sent to ${user.email}.`);
      setResettingUser(null);
    },
    onError: (e) => toast.error(friendlyError(e, "Unable to send the password-change email.")),
  });

  function openEdit(user: UserRow) {
    setEditForm({
      fullName: user.full_name ?? "",
      jobTitle: user.job_title ?? "",
      phone: user.phone ?? "",
      secondaryEmail: user.secondary_email ?? "",
      active: user.active,
    });
    setEditingUser(user);
  }

  return (
    <div className="space-y-5">
      <PageHeader
        title="Users & Roles"
        description="Staff accounts and the role that determines what each person can see and do. The Managing Director and administrators can create, edit and deactivate accounts, set secondary login emails, and send password-change emails."
        actions={
          canManage ? (
            <Button
              size="sm"
              onClick={() => {
                setCreateForm({ fullName: "", email: "", jobTitle: "", password: "", role: "" });
                setCreating(true);
              }}
            >
              + Add user
            </Button>
          ) : undefined
        }
      />

      <Panel>
        <p className="text-xs leading-relaxed text-muted-foreground">
          Roles are enforced in the database. Changing a role here immediately changes what that
          person can read and write, including confidential property information. Deactivating a
          user blocks their access at sign-in; deleting a user permanently removes their account
          and records.
        </p>
      </Panel>

      {isLoading ? (
        <LoadingState label="Loading users…" />
      ) : (
        <DataTable
          columns={["Name", "Email", "Job title", "Joined", "Status", "Role", "Actions"]}
          empty={(data ?? []).length === 0}
        >
          {(data ?? []).map((u) => {
            const isSelf = u.id === profile?.id;
            return (
              <Row key={u.id}>
                <Cell>
                  <p className="font-medium">
                    {text(u.full_name)}
                    {isSelf ? (
                      <span className="ml-2 text-xs font-normal text-muted-foreground">(you)</span>
                    ) : null}
                  </p>
                </Cell>
                <Cell muted>
                  <p>{u.email}</p>
                  {u.secondary_email ? (
                    <p className="text-xs text-muted-foreground">Secondary: {u.secondary_email}</p>
                  ) : null}
                </Cell>
                <Cell muted>{text(u.job_title)}</Cell>
                <Cell muted>{formatDate(u.created_at)}</Cell>
                <Cell>
                  <StatusBadge tone={u.active ? "success" : "neutral"}>
                    {u.active ? "Active" : "Inactive"}
                  </StatusBadge>
                </Cell>
                <Cell>
                  {canManage ? (
                    <Select
                      value={u.role ?? "none"}
                      onValueChange={(v) => setRole.mutate({ userId: u.id, role: v })}
                    >
                      <SelectTrigger className="h-8 w-64 text-xs">
                        <SelectValue placeholder="No role" />
                      </SelectTrigger>
                      <SelectContent>
                        {optionsOf(ROLE_LABEL).map((o) => (
                          <SelectItem key={o.value} value={o.value}>
                            {o.label}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  ) : (
                    <span className="text-xs text-muted-foreground">
                      {u.role ? ROLE_LABEL[u.role as keyof typeof ROLE_LABEL] : "No role"}
                    </span>
                  )}
                </Cell>
                <Cell>
                  {canManage ? (
                    <div className="flex flex-wrap gap-1">
                      <Button size="sm" variant="outline" onClick={() => openEdit(u)}>
                        Edit
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={sendPasswordReset.isPending}
                        onClick={() => setResettingUser(u)}
                      >
                        Send password-reset email
                      </Button>
                      <Button
                        size="sm"
                        variant="destructive"
                        disabled={isSelf}
                        title={isSelf ? "You cannot delete your own account here" : undefined}
                        onClick={() => setDeletingUser(u)}
                      >
                        Delete
                      </Button>
                    </div>
                  ) : (
                    <span className="text-xs text-muted-foreground">—</span>
                  )}
                </Cell>
              </Row>
            );
          })}
        </DataTable>
      )}

      {/* Edit user */}
      <Dialog open={!!editingUser} onOpenChange={(o) => !o && setEditingUser(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Edit user</DialogTitle>
            <DialogDescription>
              Update {editingUser?.email}&apos;s profile details and account status.
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-4 p-1">
            <Field label="Full name *">
              <Input
                value={editForm.fullName}
                onChange={(e) => setEditForm((f) => ({ ...f, fullName: e.target.value }))}
              />
            </Field>
            <Field label="Job title">
              <Input
                value={editForm.jobTitle}
                onChange={(e) => setEditForm((f) => ({ ...f, jobTitle: e.target.value }))}
              />
            </Field>
            <Field label="Phone">
              <Input
                value={editForm.phone}
                onChange={(e) => setEditForm((f) => ({ ...f, phone: e.target.value }))}
                placeholder="e.g. +254 7XX XXX XXX"
              />
            </Field>
            <Field label="Secondary email (login + notifications copy)">
              <Input
                type="email"
                value={editForm.secondaryEmail}
                onChange={(e) =>
                  setEditForm((f) => ({ ...f, secondaryEmail: e.target.value }))
                }
                placeholder="you@gmail.com"
              />
              <p className="text-xs text-muted-foreground">
                Optional second email (e.g. Gmail). The staff member can sign in with either
                address using the same password, and notifications are copied to both addresses.
                Leave blank to remove it.
              </p>
            </Field>
            <label className="flex items-center gap-2 text-sm text-foreground">
              <Checkbox
                checked={editForm.active}
                onCheckedChange={(checked) =>
                  setEditForm((f) => ({ ...f, active: checked === true }))
                }
              />
              <span>Active account (deactivating blocks this user at sign-in)</span>
            </label>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setEditingUser(null)}>
              Cancel
            </Button>
            <Button onClick={() => updateUser.mutate()} disabled={updateUser.isPending}>
              {updateUser.isPending ? "Saving…" : "Save changes"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Create user */}
      <Dialog open={creating} onOpenChange={(o) => !o && setCreating(false)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Add user</DialogTitle>
            <DialogDescription>
              Creates a staff account with a temporary password. The user should change it straight
              after signing in — or use “Send password-reset email” on their row.
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-4 p-1">
            <Field label="Full name *">
              <Input
                value={createForm.fullName}
                onChange={(e) => setCreateForm((f) => ({ ...f, fullName: e.target.value }))}
                autoComplete="name"
              />
            </Field>
            <Field label="Email *">
              <Input
                type="email"
                value={createForm.email}
                onChange={(e) => setCreateForm((f) => ({ ...f, email: e.target.value }))}
                autoComplete="email"
              />
            </Field>
            <Field label="Job title">
              <Input
                value={createForm.jobTitle}
                onChange={(e) => setCreateForm((f) => ({ ...f, jobTitle: e.target.value }))}
                placeholder="e.g. Secretariat & Client Relations Officer"
              />
            </Field>
            <Field label="Temporary password *" hint="At least 8 characters.">
              <Input
                type="password"
                value={createForm.password}
                onChange={(e) => setCreateForm((f) => ({ ...f, password: e.target.value }))}
                autoComplete="new-password"
              />
            </Field>
            <Field label="Role">
              <Select
                value={createForm.role || "none"}
                onValueChange={(v) => setCreateForm((f) => ({ ...f, role: v === "none" ? "" : v }))}
              >
                <SelectTrigger className="w-full">
                  <SelectValue placeholder="No role yet" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">No role yet</SelectItem>
                  {optionsOf(ROLE_LABEL).map((o) => (
                    <SelectItem key={o.value} value={o.value}>
                      {o.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setCreating(false)}>
              Cancel
            </Button>
            <Button onClick={() => createUser.mutate()} disabled={createUser.isPending}>
              {createUser.isPending ? "Creating…" : "Create user"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Confirm password-reset email */}
      <Dialog open={!!resettingUser} onOpenChange={(o) => !o && setResettingUser(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Send password-change email?</DialogTitle>
            <DialogDescription>
              {resettingUser && (
                <>
                  A password-reset link will be emailed to{" "}
                  <span className="font-medium text-foreground">{resettingUser.email}</span>. The
                  link lets them set a new password and expires after a short time.
                </>
              )}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setResettingUser(null)}>
              Cancel
            </Button>
            <Button
              onClick={() => resettingUser && sendPasswordReset.mutate(resettingUser)}
              disabled={sendPasswordReset.isPending}
            >
              {sendPasswordReset.isPending ? "Sending…" : "Send email"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Confirm delete */}
      <Dialog open={!!deletingUser} onOpenChange={(o) => !o && setDeletingUser(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Delete this user?</DialogTitle>
            <DialogDescription>
              {deletingUser && (
                <>
                  <span className="font-medium text-foreground">
                    {deletingUser.full_name || deletingUser.email}
                  </span>{" "}
                  ({deletingUser.email}) will be permanently deleted, including their engagement
                  form, onboarding record, training progress and country assignments. This cannot
                  be undone.
                </>
              )}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDeletingUser(null)}>
              Cancel
            </Button>
            <Button
              variant="destructive"
              onClick={() => deletingUser && deleteUser.mutate(deletingUser)}
              disabled={deleteUser.isPending}
            >
              {deleteUser.isPending ? "Deleting…" : "Delete user"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
