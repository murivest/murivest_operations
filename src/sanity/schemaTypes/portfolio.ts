// Ordered projections of the schemas supplied by the portal. Internal Operations
// consumes these document types read-only; it does not redefine or edit them.
export const SANITY_PROPERTY_SCHEMAS = [
  "opportunity",
  "property",
  "ukProperty",
  "uaeProperty",
  "sgProperty",
  "usProperty",
  "auctionProperty",
] as const;

export type SanityPropertySchema = (typeof SANITY_PROPERTY_SCHEMAS)[number];
export type DiscoverSource = "all" | "off_market" | "auction" | "kenya" | "uk" | "uae" | "singapore" | "us";

export const DISCOVER_SOURCE_OPTIONS: { key: Exclude<DiscoverSource, "all">; label: string }[] = [
  { key: "off_market", label: "Off-market" },
  { key: "auction", label: "Auction" },
  { key: "kenya", label: "Kenya" },
  { key: "uk", label: "United Kingdom" },
  { key: "uae", label: "United Arab Emirates" },
  { key: "singapore", label: "Singapore" },
  { key: "us", label: "United States" },
];

export const ASSET_CLASS_LABELS: Record<string, string> = {
  office: "Office",
  industrial: "Industrial & logistics",
  Industrial: "Industrial & logistics",
  retail: "Retail",
  Retail: "Retail",
  hospitality: "Hospitality",
  Hospitality: "Hospitality",
  mixed_use: "Mixed-use",
  "Mixed-Use": "Mixed-use",
  land: "Land & development",
  Land: "Land & development",
  living: "Living / residential-income",
  alternatives: "Alternatives",
  Alternative: "Alternatives",
  Office: "Office",
};

export const PROPERTY_STATUS_LABELS: Record<string, string> = {
  off_market: "Off-market",
  marketed: "Marketed",
  auction: "Auction",
  under_offer: "Under offer",
  "under-offer": "Under offer",
  closed: "Closed",
  available: "Available",
  "for-sale": "For sale",
  "for-sale-by-auction": "For sale by auction",
  sold: "Sold",
  withdrawn: "Withdrawn",
};

export function isDiscoverSource(value: unknown): value is DiscoverSource {
  return value === "all" || DISCOVER_SOURCE_OPTIONS.some((option) => option.key === value);
}
