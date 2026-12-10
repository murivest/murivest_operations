import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import type { ReactNode } from "react";
import { toast } from "sonner";

import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/lib/auth";
import { callRpc, newTables, rpcErrorMessage } from "@/lib/queries";
import { deleteCurrentAccount } from "@/lib/account";
import { formatDateTime } from "@/lib/format";
import { COMPANY } from "@/lib/constants";
import { LoadingState, PageHeader, Panel, StatCard } from "@/components/app/ui-kit";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

export const Route = createFileRoute("/_authenticated/app/onboarding")({
  component: OnboardingPage,
});

type OnboardingStatus = {
  id: string;
  user_id: string;
  status: string;
  role: string;
  agreement_version: string | null;
  terms_accepted_at: string | null;
  terms_accepted_version: string | null;
  country_id: string | null;
  supervisor_id: string | null;
  approved_by: string | null;
  approved_at: string | null;
  operational_access_granted_at: string | null;
  suspended_at: string | null;
  offboarded_at: string | null;
  created_at: string;
  updated_at: string;
};

type EngagementForm = {
  id: string;
  user_id: string;
  full_legal_name: string;
  national_id_passport: string;
  telephone: string;
  email: string;
  residential_address: string;
  emergency_contact: string;
  proposed_commencement_date: string | null;
  reporting_manager: string | null;
  engagement_option: string;
  option2_basic_salary: number | null;
  option2_housing: string | null;
  option2_commission_schedule: string | null;
  option2_commencement_date: string | null;
  passport_photo_path: string;
  id_front_path: string;
  id_back_path: string;
  acknowledgement_accepted: boolean;
  signature_name: string;
  signed_at: string;
  status: string;
  classification_confirmed: string | null;
  approved_role: string | null;
  approved_remuneration: string | null;
  approved_commission_schedule: string | null;
  effective_date: string | null;
  manager_name: string | null;
  review_notes: string | null;
  reviewed_by: string | null;
  reviewed_at: string | null;
  created_at: string;
  updated_at: string;
};

/**
 * Presents a failure to the user without discarding the reason. Database
 * errors are the only way to diagnose a rejected action, so the detail is
 * kept; only access-control failures are rewritten for clarity.
 */
function describeFailure(error: unknown, fallback: string): string {
  const message = error instanceof Error ? error.message : String(error ?? "");
  if (!message) return fallback;
  if (/row-level security|permission denied/i.test(message)) {
    return "You do not have permission to perform this action.";
  }
  return message;
}

const DOC_BUCKET = "staff-documents";
const MAX_UPLOAD_BYTES = 5 * 1024 * 1024;

const INPUT_CLS =
  "w-full rounded-md border border-input bg-background px-3 py-2 text-sm text-foreground shadow-sm placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";
const BODY_CLS = "text-sm leading-relaxed text-muted-foreground";

const ROLE_LABELS: Record<string, string> = {
  applicant: "Applicant — role assignment pending",
  junior_capital_advisor: "Associate Capital Analyst (Junior Capital advisor)",
};

function roleTitle(role: string | null | undefined): string {
  if (!role) return "—";
  return ROLE_LABELS[role] ?? role.replace(/_/g, " ").replace(/\b\w/g, (l) => l.toUpperCase());
}

// Part D — responsibilities and expectations (from the engagement form).
const RESPONSIBILITIES = [
  "Identify potential property sellers, landlords, investors, buyers and institutional counterparties.",
  "Source suitable commercial and residential investment opportunities.",
  "Identify and introduce qualified prospects to Murivest.",
  "Conduct preliminary market and property research.",
  "Collect accurate property information and supporting documentation.",
  "Maintain accurate records of introductions, prospects and opportunities in approved company systems.",
  "Assist with property presentations, investment summaries and client communications.",
  "Support transaction coordination under the direction of authorised Murivest personnel.",
  "Maintain professional relationships with property owners, investors, agents and other stakeholders.",
  "Protect confidential company, client and transaction information.",
  "Avoid making unapproved representations about investment returns, yields, valuations or transaction terms.",
  "Comply with applicable anti-fraud, anti-bribery, data protection and confidentiality requirements.",
  "Disclose conflicts of interest and any personal financial interest in a transaction.",
  "Protect Murivest's reputation and use its brand only within the authority granted.",
  "Avoid receiving client money or signing mandates on behalf of Murivest without written authority.",
];

// Part F — confidentiality and business conduct.
const CONFIDENTIALITY = [
  "Keep client details, investor information, transaction documents and internal business information confidential.",
  "Use company information only for authorised business purposes.",
  "Avoid disclosing confidential information to competitors or unauthorised persons.",
  "Not falsify property information, client records, transaction documents or performance reports.",
  "Not collect or retain client funds without written authority.",
  "Return or securely delete company information when the engagement ends, subject to lawful record-retention requirements.",
  "Comply with the Data Protection Act, 2019 and applicable company policies.",
];

// Part G — performance and career progression.
const PROGRESSION = [
  "Completion of the required minimum period at the current level.",
  "Demonstrated commercial contribution.",
  "Qualifying transaction and revenue performance.",
  "Professional conduct and compliance.",
  "Management assessment and approval.",
  "Availability of an approved position.",
];

// Part H — statutory rights and legal compliance.
const STATUTORY_RIGHTS = [
  "Waiving an employee's statutory rights.",
  "Permitting payment below an applicable statutory minimum wage where an employment relationship exists.",
  "Removing rights to lawful wages, leave, rest days, statutory contributions or other mandatory employment benefits.",
  "Preventing a person from reporting a breach of law to a competent government authority.",
  "Preventing a person from bringing a lawful claim before a competent court or tribunal.",
];

// Part J — candidate acknowledgement.
const ACKNOWLEDGEMENTS = [
  "I have read and understood this document.",
  "I have had an opportunity to ask questions and seek independent advice.",
  "I understand the responsibilities and professional standards associated with the position stated above.",
  "I understand the applicable retainer and commission arrangements stated in the selected engagement option.",
  "I understand that commission is calculated on eligible Murivest fee revenue and is subject to the stated successful-sale conditions.",
  "I agree to comply with the confidentiality, conduct, client-protection and data-protection obligations applicable to my engagement.",
  "I understand that promotion is subject to performance, management assessment and formal approval.",
  "I understand that any formal employment relationship must be documented through a separate written employment contract or engagement letter where required.",
  "I understand that no clause in this document removes any statutory rights that apply to me under Kenyan law.",
];

/** Validates one supporting document; returns an error message or null. */
function checkDoc(file: File | null, existingPath: string | undefined, label: string): string | null {
  if (!file) return existingPath ? null : `Upload your ${label}.`;
  if (!file.type.startsWith("image/")) return `${label}: only JPG, PNG or WebP images are accepted.`;
  if (file.size > MAX_UPLOAD_BYTES) return `${label}: the file must be 5 MB or smaller.`;
  return null;
}

/** Uploads a supporting document into the private staff-documents bucket. */
async function uploadStaffDocument(userId: string, kind: string, file: File): Promise<string> {
  const ext = (file.name.split(".").pop() || "jpg").toLowerCase();
  const path = `${userId}/${kind}-${Date.now()}.${ext}`;
  const { error } = await supabase.storage.from(DOC_BUCKET).upload(path, file, {
    contentType: file.type || "image/jpeg",
  });
  if (error) throw new Error(error.message);
  return path;
}

function Field({
  label,
  required,
  hint,
  children,
}: {
  label: string;
  required?: boolean;
  hint?: string;
  children: ReactNode;
}) {
  return (
    <div className="space-y-1.5">
      <label className="text-sm font-medium text-foreground">
        {label} {required && <span className="text-destructive">*</span>}
      </label>
      {children}
      {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
    </div>
  );
}

function PartHeading({ children }: { children: ReactNode }) {
  return (
    <h3 className="mt-8 border-b border-border pb-2 text-sm font-semibold tracking-wide text-foreground first:mt-0">
      {children}
    </h3>
  );
}

function UploadSlot({
  label,
  file,
  existingPath,
  onFile,
}: {
  label: string;
  file: File | null;
  existingPath?: string | undefined;
  onFile: (file: File | null) => void;
}) {
  return (
    <div className="space-y-1.5">
      <label className="text-sm font-medium text-foreground">
        {label} <span className="text-destructive">*</span>
      </label>
      <input
        type="file"
        accept="image/png,image/jpeg,image/webp"
        onChange={(e) => onFile(e.target.files?.[0] ?? null)}
        className="block w-full text-sm text-muted-foreground file:mr-3 file:rounded-md file:border-0 file:bg-primary file:px-3 file:py-2 file:text-sm file:font-medium file:text-primary-foreground hover:file:bg-primary/90"
      />
      <p className="text-xs text-muted-foreground">
        {file
          ? `${file.name} — ${(file.size / 1024).toFixed(0)} KB (ready to upload)`
          : existingPath
            ? `Previously uploaded: ${existingPath.split("/").pop()}`
            : "JPG, PNG or WebP — max 5 MB."}
      </p>
    </div>
  );
}

function OnboardingPage() {
  const { role } = useAuth();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const [declining, setDeclining] = useState(false);

  const [form, setForm] = useState({
    fullLegalName: "",
    nationalIdPassport: "",
    telephone: "",
    email: "",
    residentialAddress: "",
    emergencyContact: "",
    proposedCommencementDate: "",
    reportingManager: "",
    engagementOption: "" as "" | "independent_referral" | "formal_employment",
    option2BasicSalary: "",
    option2Housing: "",
    option2CommissionSchedule: "",
    option2CommencementDate: "",
    acknowledgementAccepted: false,
    signatureName: "",
  });
  const [passportFile, setPassportFile] = useState<File | null>(null);
  const [idFrontFile, setIdFrontFile] = useState<File | null>(null);
  const [idBackFile, setIdBackFile] = useState<File | null>(null);
  const [hydratedFormId, setHydratedFormId] = useState<string>("");

  const upd = <K extends keyof typeof form>(key: K, value: (typeof form)[K]) =>
    setForm((f) => ({ ...f, [key]: value }));

  const { data: onboarding, isLoading: statusLoading } = useQuery({
    queryKey: ["onboarding-status"],
    queryFn: async () => {
      const { data, error } = await newTables
        .from("onboarding_status")
        .select("*")
        .eq("user_id", (await supabase.auth.getUser()).data.user?.id)
        .maybeSingle();
      if (error) throw error;
      return data as OnboardingStatus | null;
    },
  });

  const { data: engagementForm, isLoading: formLoading } = useQuery({
    queryKey: ["engagement-form"],
    queryFn: async () => {
      const { data: auth } = await supabase.auth.getUser();
      if (!auth.user) return null;
      const { data, error } = await newTables
        .from("engagement_forms")
        .select("*")
        .eq("user_id", auth.user.id)
        .maybeSingle();
      if (error) throw error;
      return (data ?? null) as EngagementForm | null;
    },
  });

  // Derived state (computed before the mutations so they can read it).
  const status = onboarding?.status ?? "applicant";
  const accepted = !!onboarding?.terms_accepted_at;
  const approved = !!onboarding?.approved_at;
  const operational = !!onboarding?.operational_access_granted_at;

  // Only the Junior Capital advisor and Applicant roles go through the
  // programme stages (terms, approval, country assignment). Everyone else
  // must never be offered the decline action, because declining deletes
  // the signed-in account. The engagement form itself applies to all
  // newly registered staff.
  const isOnboardingRole = role === "junior_capital_advisor" || role === "applicant";
  const roleLabel = roleTitle(role);

  const formStatus = engagementForm?.status ?? null;
  const formSubmitted = formStatus === "submitted" || formStatus === "verified";
  const showForm = !formSubmitted && !operational;

  // Re-hydrate the form after a management rejection so the staff member
  // can revise and resubmit without retyping everything.
  useEffect(() => {
    if (!engagementForm || engagementForm.status !== "rejected") return;
    if (hydratedFormId === engagementForm.id) return;
    setHydratedFormId(engagementForm.id);
    setForm({
      fullLegalName: engagementForm.full_legal_name,
      nationalIdPassport: engagementForm.national_id_passport,
      telephone: engagementForm.telephone,
      email: engagementForm.email,
      residentialAddress: engagementForm.residential_address,
      emergencyContact: engagementForm.emergency_contact,
      proposedCommencementDate: engagementForm.proposed_commencement_date?.slice(0, 10) ?? "",
      reportingManager: engagementForm.reporting_manager ?? "",
      engagementOption:
        engagementForm.engagement_option === "formal_employment"
          ? "formal_employment"
          : "independent_referral",
      option2BasicSalary:
        engagementForm.option2_basic_salary != null
          ? String(engagementForm.option2_basic_salary)
          : "",
      option2Housing: engagementForm.option2_housing ?? "",
      option2CommissionSchedule: engagementForm.option2_commission_schedule ?? "",
      option2CommencementDate: engagementForm.option2_commencement_date?.slice(0, 10) ?? "",
      acknowledgementAccepted: false,
      signatureName: "",
    });
  }, [engagementForm, hydratedFormId]);

  const submitForm = useMutation({
    mutationFn: async () => {
      const { data: auth } = await supabase.auth.getUser();
      if (!auth.user) throw new Error("Not signed in.");
      const uid = auth.user.id;

      // Documents: upload new files, or keep the previously uploaded ones.
      const passportPath = passportFile
        ? await uploadStaffDocument(uid, "passport-photo", passportFile)
        : engagementForm?.passport_photo_path;
      const idFrontPath = idFrontFile
        ? await uploadStaffDocument(uid, "id-front", idFrontFile)
        : engagementForm?.id_front_path;
      const idBackPath = idBackFile
        ? await uploadStaffDocument(uid, "id-back", idBackFile)
        : engagementForm?.id_back_path;
      if (!passportPath || !idFrontPath || !idBackPath) {
        throw new Error("Passport photo, ID front and ID back are all required.");
      }

      const { error } = await newTables
        .from("engagement_forms")
        .upsert(
          {
            user_id: uid,
            full_legal_name: form.fullLegalName.trim(),
            national_id_passport: form.nationalIdPassport.trim(),
            telephone: form.telephone.trim(),
            email: form.email.trim(),
            residential_address: form.residentialAddress.trim(),
            emergency_contact: form.emergencyContact.trim(),
            proposed_commencement_date: form.proposedCommencementDate || null,
            reporting_manager: form.reportingManager.trim() || null,
            engagement_option: form.engagementOption,
            option2_basic_salary:
              form.engagementOption === "formal_employment" && form.option2BasicSalary
                ? Number(form.option2BasicSalary)
                : null,
            option2_housing:
              form.engagementOption === "formal_employment"
                ? form.option2Housing.trim() || null
                : null,
            option2_commission_schedule:
              form.engagementOption === "formal_employment"
                ? form.option2CommissionSchedule.trim() || null
                : null,
            option2_commencement_date:
              form.engagementOption === "formal_employment" && form.option2CommencementDate
                ? form.option2CommencementDate
                : null,
            passport_photo_path: passportPath,
            id_front_path: idFrontPath,
            id_back_path: idBackPath,
            acknowledgement_accepted: form.acknowledgementAccepted,
            signature_name: form.signatureName.trim(),
            signed_at: new Date().toISOString(),
            status: "submitted",
            // Reset the review block — management re-verifies Part K.
            classification_confirmed: null,
            approved_role: null,
            approved_remuneration: null,
            approved_commission_schedule: null,
            effective_date: null,
            manager_name: null,
            review_notes: null,
            reviewed_by: null,
            reviewed_at: null,
            updated_at: new Date().toISOString(),
          },
          { onConflict: "user_id" },
        );
      if (error) throw error;

      // Submitting the engagement form doubles as the terms acceptance for
      // the Junior Capital advisor programme.
      if (isOnboardingRole && !accepted) {
        const { error: rpcError } = await callRpc("accept_role_terms", {
          _user_id: uid,
          _version: "1.0",
        });
        if (rpcError) {
          throw new Error(
            rpcErrorMessage(
              rpcError,
              "The form was saved, but the terms acknowledgement could not be recorded. Please submit again.",
            ),
          );
        }
      }
    },
    onSuccess: () => {
      setPassportFile(null);
      setIdFrontFile(null);
      setIdBackFile(null);
      toast.success(
        "Engagement form submitted. Murivest management will verify your details and documents.",
      );
      queryClient.invalidateQueries({ queryKey: ["engagement-form"] });
      queryClient.invalidateQueries({ queryKey: ["onboarding-status"] });
    },
    onError: (e) => toast.error(describeFailure(e, "Unable to submit the engagement form.")),
  });

  // Declining the terms withdraws the application, deletes the account and
  // notifies management. The application and the management notification are
  // handled server-side; the account deletion uses the applicant's own
  // session, so it must run from the browser.
  const declineTerms = useMutation({
    mutationFn: async () => {
      const { error } = await callRpc("withdraw_onboarding_application", {});
      if (error) throw new Error(rpcErrorMessage(error, "Unable to withdraw the application."));

      try {
        await deleteCurrentAccount();
      } catch (e) {
        // The application is already withdrawn and management notified, so the
        // only remaining step is the account itself.
        await supabase.auth.signOut();
        throw new Error(
          `Your application was withdrawn and management was notified, but the account could not be deleted automatically (${describeFailure(e, "unknown error")}). Please sign in again and contact the Managing Director to complete the deletion.`,
        );
      }
    },
    onSuccess: () => {
      setDeclining(false);
      queryClient.clear();
      toast.success(
        "Your application has been withdrawn and your account deleted. Management has been notified.",
      );
      navigate({ to: "/auth/login", replace: true });
    },
    onError: (e) => {
      setDeclining(false);
      toast.error(describeFailure(e, "Unable to withdraw the application."));
    },
  });

  if (statusLoading || formLoading) return <LoadingState label="Loading onboarding status…" />;

  const showAwaitingApproval = isOnboardingRole && accepted && !approved;
  const showAwaitingCountry = isOnboardingRole && approved && !operational && !onboarding?.country_id;
  const showComplete = isOnboardingRole && operational;

  function validateEngagementForm(): string | null {
    if (!form.fullLegalName.trim()) return "Part A: enter your full legal name.";
    if (!form.nationalIdPassport.trim()) return "Part A: enter your National ID or passport number.";
    if (!form.telephone.trim()) return "Part A: enter your telephone number.";
    if (!form.email.trim()) return "Part A: enter your email address.";
    if (!form.residentialAddress.trim()) return "Part A: enter your residential address.";
    if (!form.emergencyContact.trim()) return "Part A: enter an emergency contact.";
    if (!form.engagementOption) return "Part B: select your engagement classification.";
    if (!form.acknowledgementAccepted) return "Part J: confirm the candidate acknowledgement.";
    if (!form.signatureName.trim()) return "Part J: type your full name as your signature.";
    return (
      checkDoc(passportFile, engagementForm?.passport_photo_path, "passport photo") ??
      checkDoc(idFrontFile, engagementForm?.id_front_path, "ID front") ??
      checkDoc(idBackFile, engagementForm?.id_back_path, "ID back")
    );
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Onboarding"
        description="Your journey from application to active staff member — starting with the engagement & acceptance form."
      />

      {!isOnboardingRole && (
        <Panel title="Administrator-provisioned account">
          <p className="text-sm text-muted-foreground">
            The Junior Capital advisor onboarding programme applies to applicants and Junior
            Capital advisors. Your account is provisioned directly by an administrator. The
            engagement form below is still required — it is the first point of contact for every
            newly registered staff member, and management confirms your engagement classification
            (Part K) during verification.
          </p>
        </Panel>
      )}

      {showForm && (
        <Panel title="Engagement & Acceptance Form">
          {engagementForm?.status === "rejected" && (
            <div className="mb-4 rounded-md border border-destructive/40 bg-destructive/10 p-3 text-sm text-foreground">
              <p className="font-medium">Management returned your form for revision.</p>
              {engagementForm.review_notes && (
                <p className="mt-1 text-muted-foreground">Notes: {engagementForm.review_notes}</p>
              )}
            </div>
          )}

          <div className="rounded-md border border-border bg-muted/40 p-4 text-sm">
            <p className="font-semibold text-foreground">
              Murivest Group Ltd — Candidate Engagement & Acceptance Form
            </p>
            <div className="mt-2 grid gap-1 text-muted-foreground sm:grid-cols-2">
              <p>Company: {COMPANY.name}</p>
              <p>Position: {roleLabel}</p>
              <p>Department: Capital &amp; Investments</p>
              <p>Document status: Candidate engagement document (completed online)</p>
              <p className="sm:col-span-2">
                Engagement classification: To be confirmed before commencement
              </p>
            </div>
            <p className="mt-2 text-muted-foreground">
              Complete every part below and upload your passport photo, ID front and ID back.
              This form is the first step after a role is assigned and applies to all newly
              registered staff. System registration is completed on this platform — submitting
              the form registers your details and supporting documents for verification by the
              authorised Murivest Manager.
            </p>
          </div>

          {/* PART A */}
          <PartHeading>Part A — Candidate information</PartHeading>
          <div className="mt-4 grid gap-4 sm:grid-cols-2">
            <Field label="Full legal name" required>
              <input
                className={INPUT_CLS}
                value={form.fullLegalName}
                onChange={(e) => upd("fullLegalName", e.target.value)}
                placeholder="As shown on your National ID or passport"
              />
            </Field>
            <Field label="National ID / Passport number" required>
              <input
                className={INPUT_CLS}
                value={form.nationalIdPassport}
                onChange={(e) => upd("nationalIdPassport", e.target.value)}
              />
            </Field>
            <Field label="Telephone number" required>
              <input
                className={INPUT_CLS}
                value={form.telephone}
                onChange={(e) => upd("telephone", e.target.value)}
                placeholder="e.g. +254 7XX XXX XXX"
              />
            </Field>
            <Field label="Email address" required>
              <input
                type="email"
                className={INPUT_CLS}
                value={form.email}
                onChange={(e) => upd("email", e.target.value)}
              />
            </Field>
            <Field label="Residential address" required>
              <textarea
                className={`${INPUT_CLS} min-h-20`}
                value={form.residentialAddress}
                onChange={(e) => upd("residentialAddress", e.target.value)}
              />
            </Field>
            <Field label="Emergency contact" required>
              <input
                className={INPUT_CLS}
                value={form.emergencyContact}
                onChange={(e) => upd("emergencyContact", e.target.value)}
                placeholder="Name and phone number"
              />
            </Field>
            <Field label="Proposed commencement date">
              <input
                type="date"
                className={INPUT_CLS}
                value={form.proposedCommencementDate}
                onChange={(e) => upd("proposedCommencementDate", e.target.value)}
              />
            </Field>
            <Field label="Reporting manager" hint="Leave blank if not yet assigned — management confirms this in Part K.">
              <input
                className={INPUT_CLS}
                value={form.reportingManager}
                onChange={(e) => upd("reportingManager", e.target.value)}
              />
            </Field>
          </div>

          {/* PART B */}
          <PartHeading>Part B — Engagement classification</PartHeading>
          <p className={`${BODY_CLS} mt-3`}>
            Select the applicable arrangement. The company must confirm the classification before
            the candidate commences work.
          </p>
          <div className="mt-4 grid gap-4 lg:grid-cols-2">
            <div
              role="radio"
              aria-checked={form.engagementOption === "independent_referral"}
              tabIndex={0}
              onClick={() => upd("engagementOption", "independent_referral")}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") upd("engagementOption", "independent_referral");
              }}
              className={`cursor-pointer rounded-lg border p-4 transition-colors ${
                form.engagementOption === "independent_referral"
                  ? "border-primary bg-primary/5"
                  : "border-border hover:border-primary/50"
              }`}
            >
              <p className="text-sm font-semibold text-foreground">
                Option 1 — Independent Associate Referral Engagement
              </p>
              <p className={`${BODY_CLS} mt-1`}>
                A non-exclusive independent referral arrangement. The associate is not an employee
                where the actual working relationship satisfies the legal test for independent
                contracting.
              </p>
              <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-muted-foreground">
                <li>Proposed monthly retainer: KES 2,000.</li>
                <li>
                  Success commission: 1% of eligible Murivest fee revenue, subject to the
                  successful-sale conditions in Part E.
                </li>
              </ul>
            </div>
            <div
              role="radio"
              aria-checked={form.engagementOption === "formal_employment"}
              tabIndex={0}
              onClick={() => upd("engagementOption", "formal_employment")}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") upd("engagementOption", "formal_employment");
              }}
              className={`cursor-pointer rounded-lg border p-4 transition-colors ${
                form.engagementOption === "formal_employment"
                  ? "border-primary bg-primary/5"
                  : "border-border hover:border-primary/50"
              }`}
            >
              <p className="text-sm font-semibold text-foreground">Option 2 — Formal Employment</p>
              <p className={`${BODY_CLS} mt-1`}>
                A contract of service under the Employment Act, 2007 and applicable wage
                regulations. A formal employment contract and written employment particulars must
                be issued.
              </p>
              <p className={`${BODY_CLS} mt-2`}>
                Salary, housing, commission schedule and commencement date are indicative here and
                are confirmed by management in Part K.
              </p>
            </div>
          </div>

          {form.engagementOption === "formal_employment" && (
            <div className="mt-4 grid gap-4 rounded-md border border-border p-4 sm:grid-cols-2">
              <Field label="Basic monthly salary (KES)" hint="Indicative — management confirms the band per the career ladder in Part K.">
                <input
                  type="number"
                  min={0}
                  className={INPUT_CLS}
                  value={form.option2BasicSalary}
                  onChange={(e) => upd("option2BasicSalary", e.target.value)}
                  placeholder="e.g. 55000"
                />
              </Field>
              <Field label="Housing arrangement">
                <input
                  className={INPUT_CLS}
                  value={form.option2Housing}
                  onChange={(e) => upd("option2Housing", e.target.value)}
                  placeholder="e.g. Housing allowance per the Employment Act, 2007"
                />
              </Field>
              <Field label="Commission schedule">
                <input
                  className={INPUT_CLS}
                  value={form.option2CommissionSchedule}
                  onChange={(e) => upd("option2CommissionSchedule", e.target.value)}
                  placeholder="e.g. 3% of eligible fee revenue"
                />
              </Field>
              <Field label="Employment commencement date">
                <input
                  type="date"
                  className={INPUT_CLS}
                  value={form.option2CommencementDate}
                  onChange={(e) => upd("option2CommencementDate", e.target.value)}
                />
              </Field>
            </div>
          )}

          <div className="mt-4 rounded-md border border-amber-500/40 bg-amber-500/10 p-3 text-sm text-foreground">
            <strong>Important:</strong> The KES 2,000 retainer in Option 1 is not an alternative
            employee salary. The parties must not select Option 1 merely to avoid statutory
            employment obligations.
          </div>

          {/* PART C */}
          <PartHeading>Part C — Role purpose</PartHeading>
          <p className={`${BODY_CLS} mt-3`}>
            The {roleLabel} supports Murivest Group Ltd in identifying property investment
            opportunities, developing qualified client relationships, originating commercial real
            estate transactions and contributing to the company's investment and advisory
            activities.
          </p>
          <p className={`${BODY_CLS} mt-2`}>
            The position requires professionalism, commercial awareness, integrity, accuracy and a
            commitment to the standards of Murivest Group Ltd.
          </p>

          {/* PART D */}
          <PartHeading>Part D — Responsibilities and expectations</PartHeading>
          <p className={`${BODY_CLS} mt-3`}>
            Subject to the engagement classification and agreed scope of authority, the associate
            is expected to:
          </p>
          <ol className="mt-2 list-decimal space-y-1 pl-5 text-sm text-muted-foreground">
            {RESPONSIBILITIES.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ol>
          <p className={`${BODY_CLS} mt-3`}>
            Any employee-specific working hours, attendance, supervision, performance management
            and continuing staff duties must be set out in the formal employment terms where
            Option 2 applies.
          </p>

          {/* PART E */}
          <PartHeading>Part E — Retainer and commission</PartHeading>
          <div
            className={`mt-3 rounded-md border p-4 ${
              form.engagementOption === "independent_referral"
                ? "border-primary/50 bg-primary/5"
                : "border-border"
            }`}
          >
            <p className="text-sm font-semibold text-foreground">
              E1. Independent Associate Retainer — Option 1 only
            </p>
            <p className={`${BODY_CLS} mt-2`}>The proposed monthly retainer is:</p>
            <p className="mt-1 text-sm font-semibold text-foreground">KES 2,000 per month.</p>
            <p className={`${BODY_CLS} mt-1`}>
              The agreed payment date is the <strong>27th day of each month</strong>.
            </p>
            <p className={`${BODY_CLS} mt-2`}>
              The retainer is payable under the independent referral agreement. Any proposed
              change to the payment date must be communicated in writing and agreed in accordance
              with that agreement.
            </p>
            <p className={`${BODY_CLS} mt-2`}>
              Company cash-flow difficulties do not automatically cancel an accrued payment
              obligation.
            </p>
          </div>
          <div className="mt-4 rounded-md border border-border p-4">
            <p className="text-sm font-semibold text-foreground">E2. Success Commission</p>
            <p className={`${BODY_CLS} mt-2`}>The Associate is entitled to:</p>
            <p className="mt-1 text-sm font-semibold text-foreground">
              1% of eligible Murivest fee revenue
            </p>
            <p className={`${BODY_CLS} mt-1`}>
              attributable to the associate's qualifying introduction.
            </p>
            <p className={`${BODY_CLS} mt-2`}>
              The commission is calculated on Murivest's eligible fee revenue, not the property's
              sale price.
            </p>
            <p className={`${BODY_CLS} mt-2`}>
              For this purpose, eligible fee revenue means the fee actually received and retained
              by Murivest, excluding VAT, taxes, refunds, third-party pass-through amounts and
              amounts contractually payable to co-brokers or referral partners.
            </p>
          </div>
          <div className="mt-4 rounded-md border border-border p-4">
            <p className="text-sm font-semibold text-foreground">E3. Successful Sale Trigger</p>
            <p className={`${BODY_CLS} mt-2`}>The commission becomes earned when:</p>
            <ol className="mt-2 list-decimal space-y-1 pl-5 text-sm text-muted-foreground">
              <li>The associate made a qualifying and properly recorded introduction.</li>
              <li>The property sale transaction completes.</li>
              <li>The vendor or property owner pays the corresponding fee to Murivest.</li>
              <li>Murivest receives the payment in cleared funds.</li>
            </ol>
            <p className={`${BODY_CLS} mt-3`}>
              Where Murivest receives its fee in instalments, the commission is calculated
              proportionately on each eligible cleared receipt.
            </p>
            <p className={`${BODY_CLS} mt-2`}>
              The commission is not discretionary once the agreed conditions have been satisfied.
            </p>
          </div>
          <div className="mt-4 rounded-md border border-border p-4">
            <p className="text-sm font-semibold text-foreground">E4. Commission Payment</p>
            <p className={`${BODY_CLS} mt-2`}>
              Commission shall be calculated and paid within seven working days after Murivest
              receives the corresponding eligible fee in cleared funds, subject to the agreed
              written commission terms and applicable law.
            </p>
            <p className={`${BODY_CLS} mt-2`}>
              Murivest shall provide a calculation statement showing the relevant fee receipt and
              commission amount.
            </p>
          </div>
          <div className="mt-4 rounded-md border border-border p-4">
            <p className="text-sm font-semibold text-foreground">
              E5. No Commission on Uncompleted Transactions
            </p>
            <p className={`${BODY_CLS} mt-2`}>
              An introduction, viewing, offer, letter of intent or proposed transaction does not
              by itself constitute a successful sale.
            </p>
          </div>

          {/* PART F */}
          <PartHeading>Part F — Confidentiality and business conduct</PartHeading>
          <p className={`${BODY_CLS} mt-3`}>The associate agrees to:</p>
          <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-muted-foreground">
            {CONFIDENTIALITY.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
          <p className={`${BODY_CLS} mt-3`}>
            Confidentiality obligations continue after the engagement ends.
          </p>

          {/* PART G */}
          <PartHeading>Part G — Performance and career progression</PartHeading>
          <p className={`${BODY_CLS} mt-3`}>
            The Associate may be considered for promotion subject to:
          </p>
          <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-muted-foreground">
            {PROGRESSION.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
          <p className={`${BODY_CLS} mt-3`}>Promotion is not automatic.</p>
          <p className="mt-2 text-sm font-medium text-foreground">
            A promotion from an independent referral engagement to formal employment requires a
            new written employment contract or engagement letter. The new employment terms must be
            agreed before the promoted employee begins their employee duties.
          </p>

          {/* PART H */}
          <PartHeading>Part H — Statutory rights and legal compliance</PartHeading>
          <p className={`${BODY_CLS} mt-3`}>Nothing in this document shall be interpreted as:</p>
          <ol className="mt-2 list-decimal space-y-1 pl-5 text-sm text-muted-foreground">
            {STATUTORY_RIGHTS.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ol>
          <p className={`${BODY_CLS} mt-3`}>
            The legal status of the engagement shall be determined by the actual working
            relationship and applicable Kenyan law, not merely by the title used in this document.
          </p>
          <p className={`${BODY_CLS} mt-2`}>
            Where the arrangement constitutes employment, the Employment Act, applicable wage
            orders and statutory employment protections shall apply.
          </p>

          {/* Supporting documents */}
          <PartHeading>Supporting documents</PartHeading>
          <div className="mt-4 grid gap-4 lg:grid-cols-3">
            <UploadSlot
              label="Passport photo"
              file={passportFile}
              existingPath={engagementForm?.passport_photo_path}
              onFile={setPassportFile}
            />
            <UploadSlot
              label="ID — front"
              file={idFrontFile}
              existingPath={engagementForm?.id_front_path}
              onFile={setIdFrontFile}
            />
            <UploadSlot
              label="ID — back"
              file={idBackFile}
              existingPath={engagementForm?.id_back_path}
              onFile={setIdBackFile}
            />
          </div>

          {/* PART J */}
          <PartHeading>Part J — Candidate acknowledgement</PartHeading>
          <p className={`${BODY_CLS} mt-3`}>I confirm that:</p>
          <ol className="mt-2 list-decimal space-y-1 pl-5 text-sm text-muted-foreground">
            {ACKNOWLEDGEMENTS.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ol>

          <div className="mt-4 space-y-4 rounded-md border border-border p-4">
            <p className="text-sm">
              <span className="font-medium text-foreground">Selected engagement option:</span>{" "}
              <span className="text-muted-foreground">
                {form.engagementOption === "independent_referral"
                  ? "Option 1 — Independent Associate Referral Engagement"
                  : form.engagementOption === "formal_employment"
                    ? "Option 2 — Formal Employment"
                    : "— not yet selected"}
              </span>
            </p>
            <p className="text-sm">
              <span className="font-medium text-foreground">Candidate full name:</span>{" "}
              <span className="text-muted-foreground">{form.fullLegalName || "—"}</span>
            </p>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Signature (type your full name)" required hint="Typing your full name acts as your electronic signature.">
                <input
                  className={INPUT_CLS}
                  value={form.signatureName}
                  onChange={(e) => upd("signatureName", e.target.value)}
                />
              </Field>
              <Field label="Date">
                <input
                  className={INPUT_CLS}
                  value={new Date().toLocaleDateString("en-GB", {
                    day: "numeric",
                    month: "long",
                    year: "numeric",
                  })}
                  readOnly
                  disabled
                />
              </Field>
            </div>
            <label className="flex items-start gap-3 text-sm text-foreground">
              <input
                type="checkbox"
                className="mt-0.5 size-4 rounded border-border"
                checked={form.acknowledgementAccepted}
                onChange={(e) => upd("acknowledgementAccepted", e.target.checked)}
              />
              <span>
                I have read and accept all parts of this Candidate Engagement &amp; Acceptance
                Form, including the terms &amp; conditions (v1.0) for the selected engagement
                option.
              </span>
            </label>
          </div>

          <div className="mt-6 flex flex-wrap gap-3">
            <Button
              onClick={() => {
                const validationError = validateEngagementForm();
                if (validationError) {
                  toast.error(validationError);
                  return;
                }
                submitForm.mutate();
              }}
              disabled={submitForm.isPending || declineTerms.isPending}
              className="w-fit"
            >
              {submitForm.isPending ? "Submitting…" : "Submit engagement form & documents"}
            </Button>
            {isOnboardingRole && !accepted && (
              <Button
                variant="outline"
                onClick={() => setDeclining(true)}
                disabled={submitForm.isPending || declineTerms.isPending}
                className="w-fit"
              >
                I do not accept the terms &amp; conditions
              </Button>
            )}
          </div>
        </Panel>
      )}

      {formStatus === "submitted" && (
        <Panel title="Engagement form — under review">
          <p className="text-sm text-muted-foreground">
            Your engagement form and supporting documents have been submitted. The authorised
            Murivest Manager will verify your details, confirm your engagement classification and
            complete Part K. You will be notified once verification is complete.
          </p>
        </Panel>
      )}

      {formStatus === "verified" && engagementForm && (
        <Panel title="Engagement form — verified">
          <div className="grid gap-2 text-sm sm:grid-cols-2">
            <p>
              <span className="text-muted-foreground">Classification confirmed:</span>{" "}
              {engagementForm.classification_confirmed === "formal_employment"
                ? "Formal employment"
                : "Independent referral engagement"}
            </p>
            <p>
              <span className="text-muted-foreground">Approved role:</span>{" "}
              {engagementForm.approved_role ?? "—"}
            </p>
            <p>
              <span className="text-muted-foreground">Approved remuneration:</span>{" "}
              {engagementForm.approved_remuneration ?? "—"}
            </p>
            <p>
              <span className="text-muted-foreground">Approved commission schedule:</span>{" "}
              {engagementForm.approved_commission_schedule ?? "—"}
            </p>
            <p>
              <span className="text-muted-foreground">Effective date:</span>{" "}
              {engagementForm.effective_date ?? "—"}
            </p>
            <p>
              <span className="text-muted-foreground">Verified by:</span>{" "}
              {engagementForm.manager_name ?? "—"}
              {engagementForm.reviewed_at ? ` on ${formatDateTime(engagementForm.reviewed_at)}` : ""}
            </p>
          </div>
        </Panel>
      )}

      {operational && !formSubmitted && (
        <Panel title="Engagement form">
          <p className="text-sm text-muted-foreground">
            Your operational access is already active. The engagement &amp; acceptance form is
            completed at first sign-up; contact the Managing Director if your record requires
            updating.
          </p>
        </Panel>
      )}

      <Panel title="Your status">
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <StatCard
            label="Stage"
            value={status.replace(/_/g, " ").replace(/\b\w/g, (l) => l.toUpperCase())}
            tone={
              status === "approved" || status === "active"
                ? "success"
                : status === "suspended" || status === "offboarded"
                  ? "destructive"
                  : "default"
            }
          />
          <StatCard
            label="Terms accepted"
            value={accepted ? "Yes" : "No"}
            tone={accepted ? "success" : "warning"}
          />
          <StatCard
            label="Engagement form"
            value={
              formStatus === "verified"
                ? "Verified"
                : formStatus === "submitted"
                  ? "Under review"
                  : formStatus === "rejected"
                    ? "Rejected — revise"
                    : "Pending"
            }
            tone={
              formStatus === "verified"
                ? "success"
                : formStatus === "submitted"
                  ? "default"
                  : formStatus === "rejected"
                    ? "destructive"
                    : "warning"
            }
          />
          <StatCard
            label="Operational access"
            value={operational ? "Active" : "Restricted"}
            tone={operational ? "success" : "warning"}
          />
        </div>
      </Panel>

      <Panel title="Onboarding steps">
        <ol className="space-y-3">
          {[
            { label: "Application submitted", done: true },
            { label: "Engagement form & documents submitted", done: formSubmitted },
            { label: "Document verification by management", done: engagementForm?.status === "verified" },
            { label: "Review role description", done: status !== "applicant" },
            { label: "Accept terms & conditions", done: accepted },
            { label: "Administrator approval", done: approved },
            { label: "Country & supervisor assigned", done: !!onboarding?.country_id },
            { label: "Mandatory training", done: status === "training" || status === "active" },
            { label: "Operational access activated", done: operational },
          ].map((step, i) => (
            <li
              key={i}
              className="flex items-center gap-3 py-2 border-b border-border/50 last:border-0"
            >
              <span
                className={`size-5 rounded-full flex items-center justify-center text-[10px] font-semibold ${
                  step.done
                    ? "bg-success text-success-foreground"
                    : "bg-border text-muted-foreground border-border"
                }`}
              >
                {step.done ? "✓" : i + 1}
              </span>
              <span className={`text-sm ${step.done ? "text-foreground" : "text-muted-foreground"}`}>
                {step.label}
              </span>
            </li>
          ))}
        </ol>
      </Panel>

      {showAwaitingApproval && (
        <Panel title="Awaiting administrator approval">
          <p className="text-sm text-muted-foreground">
            Your terms have been accepted. The Managing Director will review your application and
            assign a country and supervisor. You will be notified when your account is approved.
          </p>
        </Panel>
      )}

      {showAwaitingCountry && (
        <Panel title="Awaiting country assignment">
          <p className="text-sm text-muted-foreground">
            Your application has been approved. An administrator will assign you to a country and
            supervisor before operational access is activated.
          </p>
        </Panel>
      )}

      {showComplete && (
        <Panel title="Onboarding complete">
          <p className="text-sm text-success">
            You are now an active staff member. You can access tasks, properties, inquiries, and
            training.
          </p>
          <div className="flex flex-wrap gap-2 mt-3">
            <Button asChild size="sm">
              <Link to="/app/tasks">View tasks</Link>
            </Button>
            <Button asChild size="sm" variant="outline">
              <Link to="/app/training">Training academy</Link>
            </Button>
          </div>
        </Panel>
      )}

      <Dialog open={declining} onOpenChange={(open) => !open && setDeclining(false)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Withdraw your application?</DialogTitle>
            <DialogDescription>
              Declining the Junior Capital advisor terms and conditions permanently withdraws
              your application. This cannot be undone.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-2 text-sm text-muted-foreground">
            <p>When you continue, the following happens automatically:</p>
            <ul className="list-disc space-y-1 pl-5">
              <li>Your onboarding application and training enrolments are deleted.</li>
              <li>Your user account is deleted.</li>
              <li>
                The Managing Director, Operations Administrator and Country Office Manager are
                notified that you declined the terms.
              </li>
            </ul>
            <p>
              If you change your mind later you will need to submit a new application.
            </p>
          </div>
          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => setDeclining(false)}
              disabled={declineTerms.isPending}
            >
              Keep my application
            </Button>
            <Button
              variant="destructive"
              onClick={() => declineTerms.mutate()}
              disabled={declineTerms.isPending}
            >
              {declineTerms.isPending ? "Withdrawing…" : "Withdraw and delete my account"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}