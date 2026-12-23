// client-side calendar export (.ics) for tasks and outcome briefs
// Works with Outlook, Apple Calendar, Google Calendar (import) and mobile calendars.
// Recurring records include an RRULE; reminders include VALARM alerts.

export type CalendarRecurrence =
  | "none"
  | "daily"
  | "weekly"
  | "monthly"
  | "quarterly"
  | "annual"
  | null
  | undefined;

export type CalendarEventInput = {
  uid: string;
  title: string;
  description?: string | null;
  location?: string | null;
  date?: string | null;
  recurrence?: CalendarRecurrence;
  recurrenceInterval?: number | null;
  recurrenceEndDate?: string | null;
  url?: string | null;
};

function compactDate(value: string) {
  return value.replace(/-/g, "");
}

function addOneDay(value: string) {
  const d = new Date(`${value}T00:00:00`);
  d.setDate(d.getDate() + 1);
  return d.toISOString().slice(0, 10);
}

function escapeIcs(value: string) {
  return value
    .replace(/\\/g, "\\\\")
    .replace(/\r?\n/g, "\\n")
    .replace(/;/g, "\\;")
    .replace(/,/g, "\\,");
}

function foldLine(line: string) {
  if (line.length <= 73) return line;
  const chunks: string[] = [];
  let rest = line;
  while (rest.length > 73) {
    chunks.push(rest.slice(0, 73));
    rest = rest.slice(73);
  }
  chunks.push(rest);
  return chunks.join("\r\n ");
}

function rruleFor(recurrence: CalendarRecurrence, interval: number, endDate?: string | null) {
  const freq = String(recurrence || "none").toLowerCase();
  const n = Math.max(1, Number(interval) || 1);
  let rule = "";
  switch (freq) {
    case "daily":
      rule = `FREQ=DAILY;INTERVAL=${n}`;
      break;
    case "weekly":
      rule = `FREQ=WEEKLY;INTERVAL=${n}`;
      break;
    case "monthly":
      rule = `FREQ=MONTHLY;INTERVAL=${n}`;
      break;
    case "quarterly":
      rule = `FREQ=MONTHLY;INTERVAL=${3 * n}`;
      break;
    case "annual":
      rule = `FREQ=YEARLY;INTERVAL=${n}`;
      break;
    default:
      return null;
  }
  if (endDate) rule += `;UNTIL=${compactDate(endDate)}T235959Z`;
  return rule;
}

export function calendarRecurrenceLabel(
  recurrence: CalendarRecurrence,
  interval?: number | null,
): string {
  const freq = String(recurrence || "none").toLowerCase();
  if (freq === "none" || !freq) return "One-off";
  const n = Math.max(1, Number(interval) || 1);
  const base = n > 1 ? `Every ${n} ` : "";
  if (freq === "daily") return n > 1 ? `${base}days` : "Daily";
  if (freq === "weekly") return n > 1 ? `${base}weeks` : "Weekly";
  if (freq === "monthly") return n > 1 ? `${base}months` : "Monthly";
  if (freq === "quarterly") return n > 1 ? `Every ${3 * n} months` : "Quarterly";
  if (freq === "annual") return n > 1 ? `${base}years` : "Annual";
  return freq;
}

export function downloadCalendarEvent(input: CalendarEventInput): boolean {
  if (!input.date || !/^\d{4}-\d{2}-\d{2}$/.test(input.date.slice(0, 10))) return false;
  const startDate = input.date.slice(0, 10);
  const endDate = addOneDay(startDate);
  const now = new Date();
  const stamp = now.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}Z$/, "Z");
  const descriptionParts = [
    input.description?.trim(),
    input.url ? `Open in Murivest Operations: ${input.url}` : null,
  ].filter(Boolean);
  const rrule = rruleFor(
    input.recurrence,
    input.recurrenceInterval ?? 1,
    input.recurrenceEndDate ?? null,
  );

  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Murivest Group Ltd//Murivest Operations//EN",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    "BEGIN:VEVENT",
    `UID:${escapeIcs(input.uid)}@operations.murivest.com`,
    `DTSTAMP:${stamp}`,
    `DTSTART;VALUE=DATE:${compactDate(startDate)}`,
    `DTEND;VALUE=DATE:${compactDate(endDate)}`,
    `SUMMARY:${escapeIcs(input.title)}`,
    descriptionParts.length
      ? `DESCRIPTION:${escapeIcs(descriptionParts.join("\n\n"))}`
      : "DESCRIPTION:Murivest Operations",
    input.location ? `LOCATION:${escapeIcs(input.location)}` : "",
    input.url ? `URL:${input.url}` : "",
    rrule ? `RRULE:${rrule}` : "",
    "BEGIN:VALARM",
    "ACTION:DISPLAY",
    `DESCRIPTION:${escapeIcs(`Reminder: ${input.title}`)}`,
    "TRIGGER:-P1D",
    "END:VALARM",
    "BEGIN:VALARM",
    "ACTION:DISPLAY",
    `DESCRIPTION:${escapeIcs(`Reminder: ${input.title}`)}`,
    "TRIGGER:-PT2H",
    "END:VALARM",
    "END:VEVENT",
    "END:VCALENDAR",
  ].filter(Boolean);

  const ics = lines.map(foldLine).join("\r\n") + "\r\n";
  const blob = new Blob([ics], { type: "text/calendar;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  const safeName = input.title.replace(/[^a-z0-9]+/gi, "-").replace(/^-+|-+$/g, "").slice(0, 60) || "event";
  a.href = url;
  a.download = `${safeName}.ics`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  return true;
}

export function calendarUrlForTask(taskId: string) {
  if (typeof window === "undefined") return null;
  return `${window.location.origin}/app/tasks/${taskId}`;
}

export function calendarUrlForOutcome() {
  if (typeof window === "undefined") return null;
  return `${window.location.origin}/app/outcomes`;
}
