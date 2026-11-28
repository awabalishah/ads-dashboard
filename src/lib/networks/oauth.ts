import { appBaseUrl } from "@/lib/app-url";
import type { NetworkPlatform } from "@/lib/platforms";
import { NETWORKS, networkConfigured } from "./catalog";
import { oauth1Authorization } from "./oauth1";
import type { NetworkAccount } from "./rows";

export function networkRedirectUri(network: NetworkPlatform): string {
  const base = appBaseUrl();
  if (!base) throw new Error("Set NEXT_PUBLIC_APP_URL before connecting an ad network.");
  return `${base}/api/oauth/network/${network}/callback`;
}

export function isNetworkConnectConfigured(network: NetworkPlatform): boolean {
  return networkConfigured(network);
}

/** Authorize URL for the four OAuth 2 networks. X uses a request-token redirect instead. */
export function buildNetworkAuthorizeUrl(network: Exclude<NetworkPlatform, "x">, state: string): string {
  const spec = NETWORKS[network];
  const clientId = process.env[spec.envId];
  if (!clientId) throw new Error(`${spec.envId} is not set.`);
  const redirect = networkRedirectUri(network);
  if (network === "linkedin") {
    const u = new URL("https://www.linkedin.com/oauth/v2/authorization");
    u.searchParams.set("response_type", "code");
    u.searchParams.set("client_id", clientId);
    u.searchParams.set("redirect_uri", redirect);
    u.searchParams.set("state", state);
    u.searchParams.set("scope", spec.scopes.join(" "));
    return u.toString();
  }
  if (network === "snapchat") {
    const u = new URL("https://accounts.snapchat.com/login/oauth2/authorize");
    u.searchParams.set("client_id", clientId);
    u.searchParams.set("redirect_uri", redirect);
    u.searchParams.set("response_type", "code");
    u.searchParams.set("scope", spec.scopes.join(" "));
    u.searchParams.set("state", state);
    return u.toString();
  }
  if (network === "pinterest") {
    const u = new URL("https://www.pinterest.com/oauth/");
    u.searchParams.set("client_id", clientId);
    u.searchParams.set("redirect_uri", redirect);
    u.searchParams.set("response_type", "code");
    u.searchParams.set("scope", spec.scopes.join(","));
    u.searchParams.set("state", state);
    return u.toString();
  }
  const u = new URL("https://www.reddit.com/api/v1/authorize");
  u.searchParams.set("client_id", clientId);
  u.searchParams.set("redirect_uri", redirect);
  u.searchParams.set("response_type", "code");
  u.searchParams.set("duration", "permanent");
  u.searchParams.set("scope", spec.scopes.join(" "));
  u.searchParams.set("state", state);
  return u.toString();
}

export interface NetworkToken {
  accessToken: string;
  refreshToken: string | null;
  expiresAt: Date | null;
}

function expiresFrom(body: { expires_in?: unknown }): Date | null {
  const n = Number(body.expires_in);
  return Number.isFinite(n) && n > 0 ? new Date(Date.now() + n * 1000) : null;
}

export async function exchangeNetworkCode(
  network: Exclude<NetworkPlatform, "x">,
  code: string,
): Promise<NetworkToken> {
  const spec = NETWORKS[network];
  const id = process.env[spec.envId] ?? "";
  const secret = process.env[spec.envSecret] ?? "";
  const redirect = networkRedirectUri(network);
  let res: Response;
  if (network === "linkedin") {
    const body = new URLSearchParams({
      grant_type: "authorization_code",
      code,
      client_id: id,
      client_secret: secret,
      redirect_uri: redirect,
    });
    res = await fetch("https://www.linkedin.com/oauth/v2/accessToken", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body,
    });
  } else if (network === "snapchat") {
    const body = new URLSearchParams({
      grant_type: "authorization_code",
      code,
      client_id: id,
      client_secret: secret,
      redirect_uri: redirect,
    });
    res = await fetch("https://accounts.snapchat.com/login/oauth2/access_token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body,
    });
  } else if (network === "pinterest") {
    const body = new URLSearchParams({
      grant_type: "authorization_code",
      code,
      redirect_uri: redirect,
    });
    res = await fetch("https://api.pinterest.com/v5/oauth/token", {
      method: "POST",
      headers: {
        Authorization: `Basic ${Buffer.from(`${id}:${secret}`).toString("base64")}`,
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body,
    });
  } else {
    const body = new URLSearchParams({
      grant_type: "authorization_code",
      code,
      redirect_uri: redirect,
    });
    res = await fetch("https://www.reddit.com/api/v1/access_token", {
      method: "POST",
      headers: {
        Authorization: `Basic ${Buffer.from(`${id}:${secret}`).toString("base64")}`,
        "Content-Type": "application/x-www-form-urlencoded",
        "User-Agent": "ads-dashboard/1.0",
      },
      body,
    });
  }
  const json = (await res.json().catch(() => null)) as {
    access_token?: string;
    refresh_token?: string;
    expires_in?: number;
    error?: string;
  } | null;
  if (!res.ok || !json?.access_token) {
    throw new Error(json?.error || `${spec.label} did not return an access token (${res.status}).`);
  }
  return {
    accessToken: json.access_token,
    refreshToken: json.refresh_token ?? null,
    expiresAt: expiresFrom(json),
  };
}

/** Step 1 of X's 3-legged OAuth 1.0a. Returns the URL to send the operator to. */
export async function startXConnect(callback: string): Promise<{
  url: string;
  oauthToken: string;
  oauthTokenSecret: string;
}> {
  const key = process.env.X_ADS_CONSUMER_KEY ?? "";
  const secret = process.env.X_ADS_CONSUMER_SECRET ?? "";
  const url = "https://api.x.com/oauth/request_token";
  const signed = oauth1Authorization({
    method: "POST",
    url,
    consumerKey: key,
    consumerSecret: secret,
    protocol: { oauth_callback: callback },
  });
  const res = await fetch(url, {
    method: "POST",
    headers: { Authorization: signed.authorization },
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`X did not start authorization (${res.status}).`);
  const params = new URLSearchParams(text);
  const oauthToken = params.get("oauth_token");
  const oauthTokenSecret = params.get("oauth_token_secret");
  if (!oauthToken || !oauthTokenSecret) throw new Error("X did not return a request token.");
  return {
    url: `https://api.x.com/oauth/authorize?oauth_token=${encodeURIComponent(oauthToken)}`,
    oauthToken,
    oauthTokenSecret,
  };
}

export async function finishXConnect(oauthToken: string, tokenSecret: string, verifier: string): Promise<{
  accessToken: string;
  accessSecret: string;
}> {
  const url = "https://api.x.com/oauth/access_token";
  const signed = oauth1Authorization({
    method: "POST",
    url,
    consumerKey: process.env.X_ADS_CONSUMER_KEY ?? "",
    consumerSecret: process.env.X_ADS_CONSUMER_SECRET ?? "",
    token: oauthToken,
    tokenSecret,
    protocol: { oauth_verifier: verifier },
  });
  const res = await fetch(url, { method: "POST", headers: { Authorization: signed.authorization } });
  const text = await res.text();
  if (!res.ok) throw new Error(`X did not finish authorization (${res.status}).`);
  const params = new URLSearchParams(text);
  const accessToken = params.get("oauth_token");
  const accessSecret = params.get("oauth_token_secret");
  if (!accessToken || !accessSecret) throw new Error("X did not return an access token.");
  return { accessToken, accessSecret };
}

async function authed(token: string, url: string, init?: RequestInit): Promise<unknown> {
  const res = await fetch(url, {
    ...init,
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: "application/json",
      ...(init?.headers ?? {}),
    },
  });
  const body = await res.json().catch(() => null);
  if (!res.ok) {
    throw new Error(typeof body === "string" ? body : JSON.stringify(body) || `HTTP ${res.status}`);
  }
  return body;
}

export async function listNetworkAccounts(network: NetworkPlatform, token: string): Promise<NetworkAccount[]> {
  if (network === "snapchat") {
    const me = (await authed(token, "https://adsapi.snapchat.com/v1/me")) as {
      me?: { organization_id?: string };
      organizations?: Array<{ organization?: { id?: string } }>;
    };
    const org =
      me.organizations?.[0]?.organization?.id ?? me.me?.organization_id ?? "";
    if (!org) return [];
    const body = (await authed(
      token,
      `https://adsapi.snapchat.com/v1/organizations/${org}/adaccounts`,
    )) as { adaccounts?: Array<{ adaccount?: { id?: string; name?: string; currency?: string; timezone?: string } }> };
    return (body.adaccounts ?? []).map((w) => ({
      id: w.adaccount?.id ?? "",
      name: w.adaccount?.name ?? null,
      currency: w.adaccount?.currency ?? null,
      timezone: w.adaccount?.timezone ?? null,
    })).filter((a) => a.id);
  }
  if (network === "linkedin") {
    const body = (await authed(
      token,
      "https://api.linkedin.com/rest/adAccounts?q=search&search=(status:(values:List(ACTIVE,DRAFT)))",
      { headers: { "LinkedIn-Version": "202511", "X-Restli-Protocol-Version": "2.0.0" } },
    )) as { elements?: Array<{ id?: number | string; name?: string; currency?: string }> };
    return (body.elements ?? []).map((a) => ({
      id: String(a.id ?? ""),
      name: a.name ?? null,
      currency: a.currency ?? null,
      timezone: null,
    })).filter((a) => a.id);
  }
  if (network === "pinterest") {
    const body = (await authed(token, "https://api.pinterest.com/v5/ad_accounts")) as {
      items?: Array<{ id?: string; name?: string; currency?: string; country?: string }>;
    };
    return (body.items ?? []).map((a) => ({
      id: a.id ?? "",
      name: a.name ?? null,
      currency: a.currency ?? null,
      timezone: null,
    })).filter((a) => a.id);
  }
  if (network === "reddit") {
    const me = (await authed(token, "https://ads-api.reddit.com/api/v3/me")) as {
      data?: { id?: string; business_id?: string };
    };
    const business = me.data?.business_id ?? me.data?.id;
    if (!business) return [];
    const body = (await authed(
      token,
      `https://ads-api.reddit.com/api/v3/businesses/${business}/ad_accounts`,
    )) as { data?: Array<{ id?: string; name?: string; currency?: string; time_zone_id?: string }> };
    return (body.data ?? []).map((a) => ({
      id: a.id ?? "",
      name: a.name ?? null,
      currency: a.currency ?? null,
      timezone: a.time_zone_id ?? null,
    })).filter((a) => a.id);
  }
  return listXAccounts(token);
}

/** `token` is JSON `{ token, secret }` from the X access-token exchange. */
export async function listXAccounts(packed: string): Promise<NetworkAccount[]> {
  const creds = JSON.parse(packed) as { token: string; secret: string };
  const url = "https://ads-api.x.com/12/accounts";
  const signed = oauth1Authorization({
    method: "GET",
    url,
    consumerKey: process.env.X_ADS_CONSUMER_KEY ?? "",
    consumerSecret: process.env.X_ADS_CONSUMER_SECRET ?? "",
    token: creds.token,
    tokenSecret: creds.secret,
  });
  const res = await fetch(url, { headers: { Authorization: signed.authorization } });
  const body = (await res.json().catch(() => null)) as {
    data?: Array<{ id?: string; name?: string; timezone?: string }>;
  } | null;
  if (!res.ok) throw new Error(`X accounts failed (${res.status}).`);
  return (body?.data ?? []).map((a) => ({
    id: a.id ?? "",
    name: a.name ?? null,
    currency: null,
    timezone: a.timezone ?? null,
  })).filter((a) => a.id);
}
