import type { NetworkPlatform } from "@/lib/platforms";

/**
 * What each additional network needs in the environment, and how a lead from
 * it is recognised. Click-id names are the ones the platform appends to the
 * outbound URL itself, so they survive a UTM setup nobody finished.
 */
export interface NetworkSpec {
  id: NetworkPlatform;
  label: string;
  /** Env var holding the OAuth client id (X uses the consumer key). */
  envId: string;
  envSecret: string;
  /** Scopes requested at authorize time. X is OAuth 1.0a and has none. */
  scopes: readonly string[];
  /** utm_source / host tokens, matched exactly after lowercasing. */
  sources: readonly string[];
  /** Query parameter that carries the platform's own click id. */
  clickParams: readonly string[];
}

export const NETWORKS: Record<NetworkPlatform, NetworkSpec> = {
  linkedin: {
    id: "linkedin",
    label: "LinkedIn",
    envId: "LINKEDIN_CLIENT_ID",
    envSecret: "LINKEDIN_CLIENT_SECRET",
    scopes: ["r_ads", "r_ads_reporting", "rw_ads"],
    sources: ["linkedin", "linkedin.com", "www.linkedin.com", "lnkd.in"],
    clickParams: ["li_fat_id"],
  },
  snapchat: {
    id: "snapchat",
    label: "Snapchat",
    envId: "SNAPCHAT_CLIENT_ID",
    envSecret: "SNAPCHAT_CLIENT_SECRET",
    scopes: ["snapchat-marketing-api"],
    sources: ["snapchat", "snapchat.com", "www.snapchat.com"],
    clickParams: ["ScCid", "sccid"],
  },
  pinterest: {
    id: "pinterest",
    label: "Pinterest",
    envId: "PINTEREST_APP_ID",
    envSecret: "PINTEREST_APP_SECRET",
    scopes: ["ads:read", "ads:write", "user_accounts:read"],
    sources: ["pinterest", "pinterest.com", "www.pinterest.com"],
    clickParams: ["epik"],
  },
  x: {
    id: "x",
    label: "X",
    envId: "X_ADS_CONSUMER_KEY",
    envSecret: "X_ADS_CONSUMER_SECRET",
    scopes: [],
    sources: ["twitter", "x", "x.com", "twitter.com", "www.twitter.com", "t.co"],
    clickParams: ["twclid"],
  },
  reddit: {
    id: "reddit",
    label: "Reddit",
    envId: "REDDIT_CLIENT_ID",
    envSecret: "REDDIT_CLIENT_SECRET",
    scopes: ["adsread", "adsedit", "history"],
    sources: ["reddit", "reddit.com", "www.reddit.com", "old.reddit.com"],
    clickParams: ["rdt_cid"],
  },
};

export function networkConfigured(id: NetworkPlatform): boolean {
  const spec = NETWORKS[id];
  return Boolean(process.env[spec.envId] && process.env[spec.envSecret]);
}

export function configuredNetworks(): NetworkPlatform[] {
  return (Object.keys(NETWORKS) as NetworkPlatform[]).filter(networkConfigured);
}
