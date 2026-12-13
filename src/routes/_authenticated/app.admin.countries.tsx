import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { toast } from "sonner";

import { useAuth } from "@/lib/auth";
import { listAllCountries, newTables } from "@/lib/queries";
import { formatDateTime, friendlyError } from "@/lib/format";
import {
  DataTable,
  EmptyState,
  LoadingState,
  PageHeader,
  Panel,
  Row,
  Cell,
  StatusBadge,
} from "@/components/app/ui-kit";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

export const Route = createFileRoute("/_authenticated/app/admin/countries")({
  component: AdminCountriesPage,
});

type CountryRow = {
  id: string;
  code: string;
  name: string;
  display_name: string;
  active: boolean;
  created_at: string;
  updated_at: string;
};

function AdminCountriesPage() {
  const { can } = useAuth();
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [countryToDeactivate, setCountryToDeactivate] = useState<CountryRow | null>(null);

  // The admin list must include inactive countries so they can be reactivated;
  // listCountries() (active-only) is for the operational dropdowns.
  const { data, isLoading } = useQuery({
    queryKey: ["admin-countries"],
    queryFn: listAllCountries,
  });

  const invalidateCountries = () => {
    queryClient.invalidateQueries({ queryKey: ["admin-countries"] });
    queryClient.invalidateQueries({ queryKey: ["countries"] });
  };

  const upsertCountry = useMutation({
    mutationFn: async () => {
      const form = document.getElementById("country-form") as HTMLFormElement;
      const fd = new FormData(form);
      const id = editingId;
      const payload = {
        name: (fd.get("name") as string).trim(),
        display_name: (fd.get("display_name") as string).trim(),
        active: fd.get("active") === "true",
        updated_at: new Date().toISOString(),
      };
      if (!payload.name || !payload.display_name) {
        throw new Error("Country name and display name are required.");
      }
      if (id) {
        const { data: updated, error } = await newTables
          .from("countries")
          .update(payload)
          .eq("id", id)
          .select("id");
        if (error) throw error;
        if (!updated || updated.length === 0) {
          throw new Error("No country was updated — you may not have permission to manage countries.");
        }
      } else {
        const code = (fd.get("code") as string).trim().toUpperCase();
        if (!code) throw new Error("Country code is required.");
        const { error } = await newTables.from("countries").insert({ ...payload, code });
        if (error) throw error;
      }
    },
    onSuccess: () => {
      toast.success("Country saved.");
      invalidateCountries();
      setOpen(false);
      setEditingId(null);
    },
    onError: (e) => toast.error(friendlyError(e, "Unable to save country.")),
  });

  // Deactivation flips the active flag — the row (and its assignments and
  // history) is kept, and the country can be reactivated at any time.
  const setCountryActive = useMutation({
    mutationFn: async ({ country, active }: { country: CountryRow; active: boolean }) => {
      const { data: updated, error } = await newTables
        .from("countries")
        .update({ active, updated_at: new Date().toISOString() })
        .eq("id", country.id)
        .select("id");
      if (error) throw error;
      if (!updated || updated.length === 0) {
        throw new Error("No country was updated — you may not have permission to manage countries.");
      }
    },
    onSuccess: (_data, { active }) => {
      toast.success(active ? "Country reactivated." : "Country deactivated.");
      setCountryToDeactivate(null);
      invalidateCountries();
    },
    onError: (e) => toast.error(friendlyError(e, "Unable to change country status.")),
  });

  if (isLoading) return <LoadingState label="Loading countries…" />;

  const rows = (data ?? []) as CountryRow[];
  const editingRow = editingId ? rows.find((r) => r.id === editingId) ?? null : null;
  const canManage = can("countries.manage");

  return (
    <div className="space-y-6">
      <PageHeader
        title="Country workspaces"
        description="Configure the countries in which Junior Capital advisors operate. Additional countries can be added here without code changes."
        actions={
          canManage ? (
            <Button onClick={() => { setEditingId(null); setOpen(true); }}>
              + Add country
            </Button>
          ) : null
        }
      />

      <Panel title="About country workspaces">
        <p className="text-sm text-muted-foreground">
          Each country workspace tracks assigned employees, supervisors, tasks, properties,
          inquiries, and content. Country assignments are enforced through database row-level
          security, not just frontend filters. Display names are configurable — do not append
          "Ltd" or "LLC" unless the legal entity has been verified. Deactivating a country hides
          it from operational dropdowns; its records are kept and it can be reactivated here.
        </p>
      </Panel>

      {rows.length === 0 ? (
        <EmptyState message="No countries configured." />
      ) : (
        <DataTable
          columns={["Code", "Name", "Display name", "Active", "Created"]}
          empty={false}
        >
          {rows.map((r) => (
            <Row key={r.id}>
              <Cell muted>{r.code}</Cell>
              <Cell>{r.name}</Cell>
              <Cell muted>{r.display_name}</Cell>
              <Cell muted>
                <StatusBadge tone={r.active ? "success" : "neutral"}>
                  {r.active ? "Active" : "Inactive"}
                </StatusBadge>
              </Cell>
              <Cell muted>{formatDateTime(r.created_at)}</Cell>
              <Cell>
                <div className="flex gap-1">
                  {canManage && (
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => { setEditingId(r.id); setOpen(true); }}
                    >
                      Edit
                    </Button>
                  )}
                  {canManage && r.active && (
                    <Button
                      size="sm"
                      variant="destructive"
                      onClick={() => setCountryToDeactivate(r)}
                    >
                      Deactivate
                    </Button>
                  )}
                  {canManage && !r.active && (
                    <Button
                      size="sm"
                      disabled={setCountryActive.isPending}
                      onClick={() => setCountryActive.mutate({ country: r, active: true })}
                    >
                      Reactivate
                    </Button>
                  )}
                </div>
              </Cell>
            </Row>
          ))}
        </DataTable>
      )}

      {canManage && (
        <Dialog
          open={open}
          onOpenChange={(o) => {
            setOpen(o);
            if (!o) setEditingId(null);
          }}
        >
          <DialogContent>
            <DialogHeader>
              <DialogTitle>
                {editingId ? "Edit country" : "Add country"}
              </DialogTitle>
              <DialogDescription>
                Configure a country workspace for Junior Capital advisor operations.
              </DialogDescription>
            </DialogHeader>
            <form
              key={editingId ?? "new"}
              id="country-form"
              onSubmit={(e) => { e.preventDefault(); upsertCountry.mutate(); }}
              className="space-y-4 p-4"
            >
              <div className="space-y-2">
                <label className="text-sm font-medium text-foreground">Country code</label>
                <input
                  name="code"
                  required={!editingId}
                  defaultValue={editingRow?.code ?? ""}
                  disabled={!!editingId}
                  placeholder="e.g. KE"
                  className="border border-border rounded-md px-3 py-2 bg-background text-sm focus:outline-none disabled:opacity-60"
                />
              </div>
              <div className="space-y-2">
                <label className="text-sm font-medium text-foreground">Country name</label>
                <input
                  name="name"
                  required
                  defaultValue={editingRow?.name ?? ""}
                  className="border border-border rounded-md px-3 py-2 bg-background text-sm focus:outline-none"
                />
              </div>
              <div className="space-y-2">
                <label className="text-sm font-medium text-foreground">Display name</label>
                <input
                  name="display_name"
                  required
                  defaultValue={editingRow?.display_name ?? ""}
                  placeholder="e.g. Murivest Kenya"
                  className="border border-border rounded-md px-3 py-2 bg-background text-sm focus:outline-none"
                />
              </div>
              <div className="space-y-2">
                <label className="text-sm font-medium text-foreground">Active</label>
                <select
                  name="active"
                  defaultValue={editingRow ? (editingRow.active ? "true" : "false") : "true"}
                  className="border border-border rounded-md px-3 py-2 bg-background text-sm focus:outline-none"
                >
                  <option value="true">Active</option>
                  <option value="false">Inactive</option>
                </select>
              </div>
              <DialogFooter>
                <Button type="button" variant="outline" onClick={() => setOpen(false)}>
                  Cancel
                </Button>
                <Button type="submit" disabled={upsertCountry.isPending}>
                  {upsertCountry.isPending ? "Saving…" : "Save country"}
                </Button>
              </DialogFooter>
            </form>
          </DialogContent>
        </Dialog>
      )}

      <Dialog
        open={!!countryToDeactivate}
        onOpenChange={(o) => !o && setCountryToDeactivate(null)}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Deactivate this country?</DialogTitle>
            <DialogDescription>
              {countryToDeactivate && (
                <>
                  <span className="font-medium text-foreground">
                    {countryToDeactivate.display_name} ({countryToDeactivate.code})
                  </span>{" "}
                  will become inactive: it disappears from operational dropdowns and new
                  assignments, but its existing records are kept and it can be reactivated at any
                  time.
                </>
              )}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setCountryToDeactivate(null)}>
              Cancel
            </Button>
            <Button
              variant="destructive"
              disabled={setCountryActive.isPending}
              onClick={() =>
                countryToDeactivate &&
                setCountryActive.mutate({ country: countryToDeactivate, active: false })
              }
            >
              {setCountryActive.isPending ? "Deactivating…" : "Deactivate country"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
