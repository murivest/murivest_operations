import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";

import { useAuth } from "@/lib/auth";
import { newTables } from "@/lib/queries";
import { formatDateTime, formatMoney, friendlyError, text } from "@/lib/format";
import { Cell, DataTable, EmptyState, Field, LoadingState, PageHeader, Row, SearchInput } from "@/components/app/ui-kit";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import type { InstitutionalConfig, InstitutionalField } from "./institutional-config";

export function InstitutionalRegister({ config }: { config: InstitutionalConfig }) {
  const { can, profile } = useAuth();
  const queryClient = useQueryClient();
  const [search, setSearch] = useState("");
  const [createOpen, setCreateOpen] = useState(false);
  const [form, setForm] = useState<Record<string, string>>(() => initialForm(config.fields));
  const userId = profile?.id ?? "";
  const canManage = can(config.permission);
  const canCreate = canManage || config.canSelfCreate === true;
  const canChangeStatus = canManage || config.table === "time_entries";

  const recordsQuery = useQuery({
    queryKey: ["institutional-register", config.table],
    queryFn: async () => {
      const { data, error } = await newTables.from(config.table).select("*").order("created_at", { ascending: false }).limit(250);
      if (error) throw error;
      return (data ?? []) as Record<string, unknown>[];
    },
  });

  const create = useMutation({
    mutationFn: async () => {
      if (!userId) throw new Error("Sign in again before creating a record.");
      const record = formValues(config.fields, form);
      for (const [key, value] of Object.entries(config.defaults ?? {})) record[key] = value;
      const numberKey = config.table === "help_desk_tickets" ? "ticket_number" : config.table === "expense_claims" ? "claim_number" : config.table === "purchase_orders" ? "po_number" : null;
      if (config.numberField && numberKey && !String(record[numberKey] ?? "").replace(/^PO-$/, "")) {
        record[numberKey] = config.numberField(record, userId);
      }
      applyOwnership(config.table, record, userId);
      const { error } = await newTables.from(config.table).insert(record);
      if (error) throw error;
    },
    onSuccess: async () => {
      setCreateOpen(false);
      setForm(initialForm(config.fields));
      await queryClient.invalidateQueries({ queryKey: ["institutional-register", config.table] });
      toast.success(`${capitalise(config.noun)} created.`);
    },
    onError: (error) => toast.error(friendlyError(error, `Could not create this ${config.noun}.`)),
  });

  const changeStatus = useMutation({
    mutationFn: async ({ id, value }: { id: string; value: string }) => {
      if (!config.statusField) return;
      const { error } = await newTables.from(config.table).update({ [config.statusField]: value }).eq("id", id);
      if (error) throw error;
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["institutional-register", config.table] });
      toast.success("Status updated.");
    },
    onError: (error) => toast.error(friendlyError(error, "Could not update status.")),
  });

  const rows = useMemo(() => {
    const needle = search.trim().toLowerCase();
    const records = recordsQuery.data ?? [];
    if (!needle) return records;
    return records.filter((record) => Object.values(record).some((value) => typeof value === "string" && value.toLowerCase().includes(needle)));
  }, [recordsQuery.data, search]);

  return (
    <div className="space-y-5">
      <PageHeader
        title={config.title}
        description={config.description}
        actions={canCreate ? <Button size="sm" onClick={() => setCreateOpen(true)}>New {config.noun}</Button> : null}
      />
      <div className="flex flex-wrap items-center justify-between gap-3">
        <SearchInput value={search} onChange={setSearch} placeholder={`Search ${config.title.toLowerCase()}…`} />
        <div className="flex items-center gap-2">
          <p className="text-xs text-muted-foreground">{rows.length} of {recordsQuery.data?.length ?? 0} records</p>
          <Button size="sm" variant="outline" onClick={() => recordsQuery.refetch()} disabled={recordsQuery.isFetching}>{recordsQuery.isFetching ? "Refreshing…" : "Refresh"}</Button>
        </div>
      </div>

      {recordsQuery.isLoading ? <LoadingState label={`Loading ${config.title.toLowerCase()}…`} /> : recordsQuery.isError ? (
        <EmptyState message={`Could not load ${config.title.toLowerCase()}.`} hint={friendlyError(recordsQuery.error, "Try refreshing the page.")} />
      ) : (
        <DataTable columns={[...config.columns.map((column) => column.label), ...(canChangeStatus && config.statusField ? ["Update"] : [])]} empty={rows.length === 0}>
          {rows.map((record) => {
            const id = String(record.id ?? "");
            return (
              <Row key={id}>
                {config.columns.map((column) => <Cell key={column.key} muted={column.muted}>{displayValue(record, column.key)}</Cell>)}
                {canChangeStatus && config.statusField ? (
                  <Cell>
                    <Select value={String(record[config.statusField] ?? "")} onValueChange={(value) => changeStatus.mutate({ id, value })} disabled={changeStatus.isPending}>
                      <SelectTrigger className="h-8 w-36 text-xs" aria-label={`Update ${config.noun} status`}><SelectValue /></SelectTrigger>
                      <SelectContent>{(config.statusOptions ?? []).map((value) => <SelectItem key={value} value={value}>{label(value)}</SelectItem>)}</SelectContent>
                    </Select>
                  </Cell>
                ) : null}
              </Row>
            );
          })}
        </DataTable>
      )}

      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
          <DialogHeader><DialogTitle>New {config.noun}</DialogTitle><DialogDescription>Record complete, accountable information. Required fields must be supplied before saving.</DialogDescription></DialogHeader>
          <div className="grid gap-4 sm:grid-cols-2">
            {config.fields.map((field) => (
              <Field key={field.key} label={`${field.label}${field.required ? " *" : ""}`} className={field.type === "textarea" ? "sm:col-span-2" : undefined}>
                {field.type === "textarea" ? (
                  <Textarea value={form[field.key] ?? ""} onChange={(event) => setForm((current) => ({ ...current, [field.key]: event.target.value }))} required={field.required} rows={3} />
                ) : field.type === "select" ? (
                  <Select value={form[field.key] ?? ""} onValueChange={(value) => setForm((current) => ({ ...current, [field.key]: value }))}>
                    <SelectTrigger><SelectValue placeholder={`Select ${field.label.toLowerCase()}`} /></SelectTrigger>
                    <SelectContent>{(field.options ?? []).map((option) => <SelectItem key={option} value={option}>{label(option)}</SelectItem>)}</SelectContent>
                  </Select>
                ) : (
                  <Input type={field.type === "number" ? "number" : field.type || "text"} step={field.type === "number" ? "any" : undefined} value={form[field.key] ?? ""} onChange={(event) => setForm((current) => ({ ...current, [field.key]: event.target.value }))} required={field.required} />
                )}
              </Field>
            ))}
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setCreateOpen(false)}>Cancel</Button>
            <Button type="button" onClick={() => create.mutate()} disabled={create.isPending || config.fields.some((field) => field.required && !form[field.key]?.trim())}>{create.isPending ? "Saving…" : `Create ${config.noun}`}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function initialForm(fields: InstitutionalField[]): Record<string, string> {
  const values: Record<string, string> = {};
  for (const field of fields) values[field.key] = field.key === "claim_date" || field.key === "entry_date" ? new Date().toISOString().slice(0, 10) : String(field.defaultValue ?? "");
  return values;
}

function formValues(fields: InstitutionalField[], form: Record<string, string>): Record<string, unknown> {
  const record: Record<string, unknown> = {};
  for (const field of fields) {
    const raw = form[field.key]?.trim() ?? "";
    record[field.key] = field.type === "number" ? (raw ? Number(raw) : null) : field.type === "datetime-local" ? (raw ? new Date(raw).toISOString() : null) : raw || null;
  }
  return record;
}

function applyOwnership(table: string, record: Record<string, unknown>, userId: string): void {
  const createdByTables = ["company_documents", "contracts", "vendors", "projects", "compliance_items", "board_meetings"];
  if (createdByTables.includes(table)) record.created_by = userId;
  if (["projects", "compliance_items"].includes(table)) record.owner_id = userId;
  if (table === "contracts") record.owner_id = userId;
  if (table === "purchase_orders") record.ordered_by = userId;
  if (table === "help_desk_tickets") record.requester_id = userId;
  if (table === "expense_claims") { record.staff_id = userId; record.submitted_by = userId; }
  if (table === "time_entries") record.staff_id = userId;
  if (table === "board_meetings") record.organiser_id = userId;
}

function displayValue(record: Record<string, unknown>, key: string): string {
  const value = record[columnAlias(key)] ?? record[key];
  if (["amount", "total_amount", "value", "budget", "spent"].includes(key) && typeof value === "number") return formatMoney(value, String(record.currency ?? "KES"));
  if (key.endsWith("_at") && typeof value === "string" && value) return formatDateTime(value);
  if (key === "status" && typeof value === "string") return label(value);
  if (Array.isArray(value)) return value.join(", ");
  return text(value === null || value === undefined ? null : String(value));
}

function columnAlias(key: string): string { return key; }
function label(value: string): string { return value.replace(/_/g, " ").replace(/\b\w/g, (letter) => letter.toUpperCase()); }
function capitalise(value: string): string { return value.charAt(0).toUpperCase() + value.slice(1); }
