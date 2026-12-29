// Trackers a user can sync from. Safe to import from client code.
export type Provider = "google" | "whoop" | "oura";

export const PROVIDER_NAMES: Record<Provider, string> = {
  google: "Google Health",
  whoop: "WHOOP",
  oura: "Oura",
};

/** The app that uploads the tracker's data, for "open it to sync" hints. */
export const PROVIDER_APPS: Record<Provider, string> = {
  google: "Google Health",
  whoop: "WHOOP",
  oura: "Oura",
};

export const isWearable = (p: unknown): p is Exclude<Provider, "google"> => p === "whoop" || p === "oura";
