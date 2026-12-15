export const SOCIAL_PLATFORMS = [
  "Murivest Instagram",
  "Murivest LinkedIn page",
  "Murivest Facebook",
  "Murivest Twitter",
  "Quora",
  "Reddit",
  "Medium",
  "Accessily",
  "Blogger",
  "Murivest Studio Article",
  "LinkedIn Groups Commercial Property",
  "WhatsApp Groups Commercial Property",
  "Facebook Groups Commercial Property",
] as const;

export const SOCIAL_ACCOUNT_EMAIL = "murivestgroup@gmail.com";

export const NEWS_SOURCES = [
  {
    name: "Business Daily",
    description: "Business Daily Africa — Kenyan business and property news.",
    url: "https://www.businessdailyafrica.com",
  },
  {
    name: "Tuko News",
    description: "Tuko.co.ke — trending Kenyan news and property stories.",
    url: "https://www.tuko.co.ke",
  },
  {
    name: "Khusoko",
    description: "Khusoko — Kenyan business, markets and real estate news.",
    url: "https://www.khusoko.com",
  },
] as const;

export const POSTING_STEPS = [
  "Open this week's checklist below and see which platforms are still missing.",
  "Check the latest commercial real estate articles on Business Daily, Tuko News and Khusoko for a topical idea.",
  "Pick a content topic in the Content topics & AI prompts section and copy its content prompt into your AI tool.",
  "Upload the reference files named on the topic: the property image(s), the SEO manual for content, and Ogilvy copywriting strategies for captions/articles.",
  "Generate the caption/article text, then edit it yourself: check property details, prices, locations and contact details before posting.",
  "Copy the topic's image prompt and generate the image using the property image as reference. Download it.",
  "Sign in with the Murivest Google account (see Platform accounts below — the password is in the Company Accounts vault) and publish within the first hour of the day.",
  "After each successful post, copy the live post link, tick that platform here and paste the link. Repeat until all 13 platforms are ticked.",
] as const;

export function mondayOf(date: Date): string {
  const d = new Date(date);
  d.setHours(0, 0, 0, 0);
  const day = (d.getDay() + 6) % 7;
  d.setDate(d.getDate() - day);
  return d.toISOString().slice(0, 10);
}

export function addDaysISO(isoDate: string, days: number): string {
  const d = new Date(`${isoDate}T00:00:00`);
  d.setDate(d.getDate() + days);
  return d.toISOString().slice(0, 10);
}

export function isValidPostUrl(value: string): boolean {
  const trimmed = value.trim();
  if (!trimmed) return false;
  try {
    const url = new URL(trimmed);
    return url.protocol === "http:" || url.protocol === "https:";
  } catch {
    return false;
  }
}
