import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { toast } from "sonner";

import { useAuth } from "@/lib/auth";
import { newTables } from "@/lib/queries";
import { ROLE_LABEL } from "@/lib/constants";
import { formatDate, friendlyError, text } from "@/lib/format";
import { Cell, DataTable, EmptyState, Field, LoadingState, PageHeader, Panel, Row, StatusBadge } from "@/components/app/ui-kit";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

export const Route = createFileRoute("/_authenticated/app/targets")({
  component: StaffTargetsAdminPage,
});

const CATEGORIES = [
  "inquiries", "calls", "appointments", "properties", "tasks", "followups", "training", "revenue", "followup_response",
];
const PERIODS = ["daily", "weekly", "monthly", "quarterly", "annually"];
const UNITS = ["count", "hours", "percent", "kes", "days", "minutes"];

type Target = {
  id: string;
  role: keyof typeof ROLE_LABEL;
  period_type: string;
  period_start: string;
  period_end: string;
  kpi_category: string;
  kpi_label: string;
  target_value: number;
  unit: string;
  is_active: boolean;
};
type Staff = { id: string; full_name: string; email: string; active: boolean };

function monthBounds() {
  const now = new Date();
  return {
    start: new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)).toISOString().slice(0, 10),
    end: new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 0)).toISOString().slice(0, 10),
  };
}

function StaffTargetsAdminPage() {
  const { profile, can } = useAuth();
  const queryClient = useQueryClient();
  const bounds = monthBounds();
  const [targetOpen, setTargetOpen] = useState(false);
  const [progressTarget, setProgressTarget] = useState<Target | null>(null);
  const [role, setRole] = useState<keyof typeof ROLE_LABEL>("capital_advisor");
  const [periodType, setPeriodType] = useState("monthly");
  const [periodStart, setPeriodStart] = useState(bounds.start);
  const [periodEnd, setPeriodEnd] = useState(bounds.end);
  const [category, setCategory] = useState("calls");
  const [kpiLabel, setKpiLabel] = useState("Completed client calls");
  const [targetValue, setTargetValue] = useState("1");
  const [unit, setUnit] = useState("count");
  const [staffId, setStaffId] = useState(profile?.id ?? "");
  const [actualValue, setActualValue] = useState("0");
  const [notes, setNotes] = useState("");

  const targets = useQuery({
    queryKey: ["manage-staff-targets"],
    queryFn: async () => {
      const { data, error } = await newTables.from("staff_targets").select("*").order("period_start", { ascending: false }).order("role").limit(300);
      if (error) throw error;
      return (data ?? []) as Target[];
    },
  });
  const staff = useQuery({
    queryKey: ["target-staff-list"],
    queryFn: async () => {
      const { data, error } = await newTables.from("profiles").select("id, full_name, email, active").eq("active", true).order("full_name");
      if (error) throw error;
      return (data ?? []) as Staff[];
    },
  });
  const staffName = useMemo(() => new Map((staff.data ?? []).map((person) => [person.id, person.full_name || person.email])), [staff.data]);

  const saveTarget = useMutation({
    mutationFn: async () => {
      const value = Number(targetValue);
      if (!Number.isFinite(value) || value < 0) throw new Error("Enter a valid non-negative target value.");
      if (!periodStart || !periodEnd || periodEnd < periodStart) throw new Error("The target period end must be on or after its start.");
      const { error } = await newTables.from("staff_targets").insert({
        role, period_type: periodType, period_start: periodStart, period_end: periodEnd,
        kpi_category: category, kpi_label: kpiLabel.trim(), target_value: value, unit,
        is_active: true, created_by: profile?.id,
      });
      if (error) throw error;
    },
    onSuccess: async () => {
      setTargetOpen(false);
      await queryClient.invalidateQueries({ queryKey: ["manage-staff-targets"] });
      queryClient.invalidateQueries({ queryKey: ["staff-targets"] });
      toast.success("Staff target added.");
    },
    onError: (error) => toast.error(friendlyError(error, "Could not save the target.")),
  });

  const saveProgress = useMutation({
    mutationFn: async () => {
      if (!progressTarget || !staffId) throw new Error("Select a staff member and target.");
      const actual = Number(actualValue);
      if (!Number.isFinite(actual) || actual < 0) throw new Error("Enter a valid actual value.");
      const { error } = await newTables.from("staff_target_progress").upsert({
        target_id: progressTarget.id, staff_id: staffId,
        period_start: progressTarget.period_start, period_end: progressTarget.period_end,
        actual_value: actual, met: actual >= progressTarget.target_value,
        recorded_by: profile?.id, recorded_at: new Date().toISOString(), notes: notes.trim() || null,
      }, { onConflict: "target_id,staff_id,period_start" });
      if (error) throw error;
    },
    onSuccess: async () => {
      setProgressTarget(null);
      setNotes("");
      setActualValue("0");
      await queryClient.invalidateQueries({ queryKey: ["staff-targets"] });
      toast.success("Target actual saved.");
    },
    onError: (error) => toast.error(friendlyError(error, "Could not record progress.")),
  });

  const setActive = useMutation({
    mutationFn: async ({ target, active }: { target: Target; active: boolean }) => {
      const { error } = await newTables.from("staff_targets").update({ is_active: active }).eq("id", target.id);
      if (error) throw error;
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["manage-staff-targets"] });
      queryClient.invalidateQueries({ queryKey: ["staff-targets"] });
    },
    onError: (error) => toast.error(friendlyError(error, "Could not update the target.")),
  });

  if (!can("targets.manage")) {
    return <EmptyState message="Management access required" hint="Ask a target administrator to assign or record staff performance KPIs." />;
  }

  return (
    <div className="space-y-5">
      <PageHeader title="Staff performance targets" description="Set role-specific expectations for clear periods and record each employee's actual performance. No quota is assumed or inferred." actions={<Button size="sm" onClick={() => setTargetOpen(true)}>Add KPI target</Button>} />
      <Panel title="How targets are used" description="Targets apply to every staff member assigned the selected role. The dashboard compares actuals with the target and period dates.">
        <div className="grid gap-3 text-xs leading-5 text-muted-foreground sm:grid-cols-3">
          <p><strong className="text-foreground">Operational activity:</strong> inquiries, calls, appointments, follow-ups, property reviews and completed tasks.</p>
          <p><strong className="text-foreground">Capability:</strong> training completion and response-time expectations, measured in the selected unit.</p>
          <p><strong className="text-foreground">Commercial outcomes:</strong> verified revenue or another management measure recorded against the target period.</p>
        </div>
      </Panel>
      {targets.isLoading ? <LoadingState label="Loading staff targets…" /> : targets.isError ? <EmptyState message="Could not load staff targets." hint={friendlyError(targets.error, "Refresh this page.")} /> : (
        <DataTable columns={["Role", "KPI", "Period", "Expectation", "Status", "Progress", ""]} empty={(targets.data ?? []).length === 0}>
          {(targets.data ?? []).map((target) => (
            <Row key={target.id}>
              <Cell muted>{ROLE_LABEL[target.role] ?? label(target.role)}</Cell>
              <Cell><p className="font-medium">{target.kpi_label}</p><p className="text-xs text-muted-foreground">{label(target.kpi_category)}</p></Cell>
              <Cell muted><p>{label(target.period_type)}</p><p className="text-xs">{formatDate(target.period_start)} – {formatDate(target.period_end)}</p></Cell>
              <Cell><span className="font-medium">{target.target_value}</span> <span className="text-muted-foreground">{target.unit}</span></Cell>
              <Cell><StatusBadge tone={target.is_active ? "success" : "neutral"}>{target.is_active ? "Active" : "Inactive"}</StatusBadge></Cell>
              <Cell><Button type="button" size="sm" variant="outline" onClick={() => setProgressTarget(target)}>Record actual</Button></Cell>
              <Cell><Button type="button" size="sm" variant="ghost" onClick={() => setActive.mutate({ target, active: !target.is_active })}>{target.is_active ? "Deactivate" : "Activate"}</Button></Cell>
            </Row>
          ))}
        </DataTable>
      )}

      <Dialog open={targetOpen} onOpenChange={setTargetOpen}>
        <DialogContent className="sm:max-w-2xl">
          <DialogHeader><DialogTitle>Add staff KPI target</DialogTitle><DialogDescription>Choose a role, measurable expectation and exact period. Staff in the role will see it on their dashboard.</DialogDescription></DialogHeader>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Staff role"><Select value={role} onValueChange={(value) => setRole(value as keyof typeof ROLE_LABEL)}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent>{Object.entries(ROLE_LABEL).map(([value, roleLabel]) => <SelectItem key={value} value={value}>{roleLabel}</SelectItem>)}</SelectContent></Select></Field>
            <Field label="KPI category"><Select value={category} onValueChange={setCategory}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent>{CATEGORIES.map((value) => <SelectItem key={value} value={value}>{label(value)}</SelectItem>)}</SelectContent></Select></Field>
            <Field label="Target label"><Input value={kpiLabel} onChange={(event) => setKpiLabel(event.target.value)} placeholder="e.g. Completed client calls" /></Field>
            <Field label="Period type"><Select value={periodType} onValueChange={setPeriodType}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent>{PERIODS.map((value) => <SelectItem key={value} value={value}>{label(value)}</SelectItem>)}</SelectContent></Select></Field>
            <Field label="Period start"><Input type="date" value={periodStart} onChange={(event) => setPeriodStart(event.target.value)} /></Field>
            <Field label="Period end"><Input type="date" value={periodEnd} onChange={(event) => setPeriodEnd(event.target.value)} /></Field>
            <Field label="Target value"><Input type="number" min="0" step="any" value={targetValue} onChange={(event) => setTargetValue(event.target.value)} /></Field>
            <Field label="Unit"><Select value={unit} onValueChange={setUnit}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent>{UNITS.map((value) => <SelectItem key={value} value={value}>{label(value)}</SelectItem>)}</SelectContent></Select></Field>
          </div>
          <DialogFooter><Button variant="outline" onClick={() => setTargetOpen(false)}>Cancel</Button><Button onClick={() => saveTarget.mutate()} disabled={saveTarget.isPending || !kpiLabel.trim()}>{saveTarget.isPending ? "Saving…" : "Add target"}</Button></DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={!!progressTarget} onOpenChange={(open) => { if (!open) setProgressTarget(null); }}>
        <DialogContent>
          <DialogHeader><DialogTitle>Record actual performance</DialogTitle><DialogDescription>{progressTarget?.kpi_label} · Target {progressTarget?.target_value} {progressTarget?.unit}</DialogDescription></DialogHeader>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Staff member"><Select value={staffId} onValueChange={setStaffId}><SelectTrigger><SelectValue placeholder="Select employee" /></SelectTrigger><SelectContent>{(staff.data ?? []).map((person) => <SelectItem key={person.id} value={person.id}>{person.full_name || person.email}</SelectItem>)}</SelectContent></Select></Field>
            <Field label={`Actual (${progressTarget?.unit ?? "count"})`}><Input type="number" min="0" step="any" value={actualValue} onChange={(event) => setActualValue(event.target.value)} /></Field>
            <Field label="Verification / measurement notes"><Textarea rows={3} value={notes} onChange={(event) => setNotes(event.target.value)} placeholder="How this actual was measured or verified." /></Field>
            {staffId ? <p className="self-end text-xs text-muted-foreground">Recording for {text(staffName.get(staffId))}</p> : null}
          </div>
          <DialogFooter><Button variant="outline" onClick={() => setProgressTarget(null)}>Cancel</Button><Button onClick={() => saveProgress.mutate()} disabled={saveProgress.isPending || !staffId}>{saveProgress.isPending ? "Saving…" : "Save actual"}</Button></DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function label(value: string): string { return value.replace(/_/g, " ").replace(/\b\w/g, (letter) => letter.toUpperCase()); }
