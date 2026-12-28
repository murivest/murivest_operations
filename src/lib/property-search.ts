import type { DiscoverSource } from "@/sanity/schemaTypes/portfolio";

export type PropertyView = "internal" | "portfolio";
export type PropertiesSearch = {
  view: PropertyView;
  market: DiscoverSource;
  q: string;
  assetClass: string;
  importedStatus: string;
  currency: string;
  minPrice: string;
  maxPrice: string;
  internalStatus: string;
  internalType: string;
};

export function propertySearch(view: PropertyView = "portfolio"): PropertiesSearch {
  return {
    view,
    market: "all",
    q: "",
    assetClass: "all",
    importedStatus: "all",
    currency: "all",
    minPrice: "",
    maxPrice: "",
    internalStatus: "all",
    internalType: "all",
  };
}
