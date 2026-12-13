// Shared completeness check for a submitted Candidate Engagement &
// Acceptance Form. Every field is required EXCEPT the reporting (assigned)
// manager, which management confirms in Part K.
//
// A form that was submitted before all of these rules were enforced can be
// missing details. Such forms are treated as incomplete everywhere:
//   · the staff member must complete and re-submit them (my onboarding page
//     shows the form again instead of the under-review panel),
//   · management cannot approve them until they are complete, and
//   · the login reminder keeps prompting until they are complete.

export interface EngagementFormCompletenessInput {
  full_legal_name?: string | null;
  national_id_passport?: string | null;
  telephone?: string | null;
  email?: string | null;
  residential_address?: string | null;
  emergency_contact?: string | null;
  proposed_commencement_date?: string | null;
  reporting_manager?: string | null;
  engagement_option?: string | null;
  option2_basic_salary?: number | string | null;
  option2_housing?: string | null;
  option2_commission_schedule?: string | null;
  option2_commencement_date?: string | null;
  passport_photo_path?: string | null;
  id_front_path?: string | null;
  id_back_path?: string | null;
  acknowledgement_accepted?: boolean | null;
  signature_name?: string | null;
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function blank(value: string | null | undefined): boolean {
  return value == null || String(value).trim() === "";
}

/** Human-readable labels of the required details missing from a saved form. */
export function missingEngagementFields(
  form: EngagementFormCompletenessInput | null | undefined,
): string[] {
  if (!form) {
    return ["Engagement form (not submitted)"];
  }
  const missing: string[] = [];
  if (blank(form.full_legal_name)) missing.push("Full legal name");
  if (blank(form.national_id_passport)) missing.push("National ID / passport number");
  if (blank(form.telephone)) missing.push("Telephone number");
  if (blank(form.email)) missing.push("Email address");
  else if (!EMAIL_RE.test(String(form.email).trim())) missing.push("Valid email address");
  if (blank(form.residential_address)) missing.push("Residential address");
  if (blank(form.emergency_contact)) missing.push("Emergency contact");
  if (blank(form.proposed_commencement_date)) missing.push("Proposed commencement date");
  if (blank(form.engagement_option)) missing.push("Engagement classification");
  if (form.engagement_option === "formal_employment") {
    const salary =
      form.option2_basic_salary == null || form.option2_basic_salary === ""
        ? NaN
        : Number(form.option2_basic_salary);
    if (!Number.isFinite(salary) || salary <= 0) missing.push("Basic monthly salary (KES)");
    if (blank(form.option2_housing)) missing.push("Housing arrangement");
    if (blank(form.option2_commission_schedule)) missing.push("Commission schedule");
    if (blank(form.option2_commencement_date)) missing.push("Employment commencement date");
  }
  if (!form.acknowledgement_accepted) missing.push("Candidate acknowledgement");
  if (blank(form.signature_name)) missing.push("Signature");
  if (blank(form.passport_photo_path)) missing.push("Passport photo");
  if (blank(form.id_front_path)) missing.push("ID front");
  if (blank(form.id_back_path)) missing.push("ID back");
  return missing;
}

export function isEngagementFormComplete(
  form: EngagementFormCompletenessInput | null | undefined,
): boolean {
  return missingEngagementFields(form).length === 0;
}
