import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import { networkAdAccounts, networkDailyMetrics, syncRuns, type Client } from "@/db/schema";
import { decrypt } from "@/lib/crypto";
import { shiftDateKey, todayKey } from "@/lib/dates";
import { NETWORK_PLATFORMS, type NetworkPlatform } from "@/lib/platforms";
import { oauth1Authorization } from "./oauth1";
import {
  parseLinkedinAnalytics,
  parsePinterestAnalytics,
  parseRedditReport,
  parseSnapchatStats,
  parseXStats,
  type NetworkDay,
} from "./rows";

const STALE_MS = 15 * 60_000;

function kind(network: NetworkPlatform, backfill: boolean) {
  const value = `${network}_${backfill ? "backfill" : "daily"}`;
  return value as (typeof syncRuns.$inferInsert)["kind"];
}

async function pull(
  network: NetworkPlatform,
  token: string,
  accountId: string,
  start: string,
  end: string,
): Promise<NetworkDay[]> {
  if (network === "snapchat") {
    const u = new URL(`https://adsapi.snapchat.com/v1/adaccounts/${accountId}/stats`);
    u.searchParams.set("granularity", "DAY");
    u.searchParams.set("breakdown", "campaign");
    u.searchParams.set("fields", "impressions,swipes,spend,conversion_purchases,conversion_sign_ups");
    u.searchParams.set("start_time", `${start}T00:00:00.000Z`);
    u.searchParams.set("end_time", `${end}T00:00:00.000Z`);
    const res = await fetch(u, { headers: { Authorization: `Bearer ${token}` } });
    const body = await res.json().catch(() => null);
    if (!res.ok) throw new Error(`Snapchat stats ${res.status}`);
    return parseSnapchatStats(body);
  }
  if (network === "linkedin") {
    const u = new URL("https://api.linkedin.com/rest/adAnalytics");
    u.searchParams.set("q", "analytics");
    u.searchParams.set("pivot", "CAMPAIGN");
    u.searchParams.set("timeGranularity", "DAILY");
    const [sy, sm, sd] = start.split("-").map(Number);
    const [ey, em, ed] = end.split("-").map(Number);
    u.searchParams.set("dateRange", `(start:(year:${sy},month:${sm},day:${sd}),end:(year:${ey},month:${em},day:${ed}))`);
    u.searchParams.set("accounts", `List(urn:li:sponsoredAccount:${accountId})`);
    u.searchParams.set("fields", "impressions,clicks,costInLocalCurrency,externalWebsiteConversions,dateRange,pivotValues");
    const res = await fetch(u, {
      headers: {
        Authorization: `Bearer ${token}`,
        "LinkedIn-Version": "202511",
        "X-Restli-Protocol-Version": "2.0.0",
      },
    });
    const body = await res.json().catch(() => null);
    if (!res.ok) throw new Error(`LinkedIn analytics ${res.status}`);
    return parseLinkedinAnalytics(body);
  }
  if (network === "pinterest") {
    const u = new URL(`https://api.pinterest.com/v5/ad_accounts/${accountId}/campaigns/analytics`);
    u.searchParams.set("start_date", start);
    u.searchParams.set("end_date", end);
    u.searchParams.set("granularity", "DAY");
    u.searchParams.set("columns", "CAMPAIGN_ID,CAMPAIGN_NAME,SPEND_IN_DOLLAR,IMPRESSION,CLICKTHROUGH,TOTAL_CONVERSIONS");
    const res = await fetch(u, { headers: { Authorization: `Bearer ${token}` } });
    const body = await res.json().catch(() => null);
    if (!res.ok) throw new Error(`Pinterest analytics ${res.status}`);
    return parsePinterestAnalytics(body);
  }
  if (network === "reddit") {
    const res = await fetch(`https://ads-api.reddit.com/api/v3/ad_accounts/${accountId}/reports`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
        "User-Agent": "ads-dashboard/1.0",
      },
      body: JSON.stringify({
        data: {
          starts_at: `${start}T00:00:00Z`,
          ends_at: `${end}T00:00:00Z`,
          fields: ["IMPRESSIONS", "CLICKS", "SPEND"],
          breakdowns: ["DATE", "CAMPAIGN_ID"],
        },
      }),
    });
    const body = await res.json().catch(() => null);
    if (!res.ok) throw new Error(`Reddit report ${res.status}`);
    return parseRedditReport(body);
  }
  const creds = JSON.parse(token) as { token: string; secret: string };
  const sign = (url: string) =>
    oauth1Authorization({
      method: "GET",
      url,
      consumerKey: process.env.X_ADS_CONSUMER_KEY ?? "",
      consumerSecret: process.env.X_ADS_CONSUMER_SECRET ?? "",
      token: creds.token,
      tokenSecret: creds.secret,
    });
  const listUrl = `https://ads-api.x.com/12/accounts/${accountId}/campaigns`;
  const listed = await fetch(listUrl, { headers: { Authorization: sign(listUrl).authorization } });
  const campaigns = (await listed.json().catch(() => null)) as { data?: Array<{ id?: string }> } | null;
  if (!listed.ok) throw new Error(`X campaigns ${listed.status}`);
  const ids = (campaigns?.data ?? []).map((c) => c.id).filter((id): id is string => Boolean(id));
  const days: NetworkDay[] = [];
  for (let i = 0; i < ids.length; i += 20) {
    const slice = ids.slice(i, i + 20);
    let cursor = start;
    while (cursor < end) {
      const next = shiftDateKey(cursor, 7);
      const until = next < end ? next : end;
      const u = new URL(`https://ads-api.x.com/12/stats/accounts/${accountId}`);
      u.searchParams.set("entity", "CAMPAIGN");
      u.searchParams.set("entity_ids", slice.join(","));
      u.searchParams.set("granularity", "DAY");
      u.searchParams.set("metric_groups", "ENGAGEMENT,BILLING");
      u.searchParams.set("placement", "ALL_ON_TWITTER");
      u.searchParams.set("start_time", `${cursor}T00:00:00Z`);
      u.searchParams.set("end_time", `${until}T00:00:00Z`);
      const signed = sign(u.toString());
      const res = await fetch(u, { headers: { Authorization: signed.authorization } });
      const body = await res.json().catch(() => null);
      if (!res.ok) throw new Error(`X stats ${res.status}`);
      days.push(...parseXStats(body, cursor));
      cursor = until;
    }
  }
  return days;
}

async function upsert(clientId: string, network: NetworkPlatform, accountId: string, rows: NetworkDay[]) {
  let written = 0;
  for (const row of rows) {
    if (!row.date) continue;
    await db
      .insert(networkDailyMetrics)
      .values({
        clientId,
        network,
        accountId,
        date: row.date,
        campaignId: row.campaignId || "",
        campaignName: row.campaignName,
        impressions: Math.round(row.impressions),
        clicks: Math.round(row.clicks),
        spend: row.spend.toFixed(4),
        conversions: row.conversions.toFixed(2),
      })
      .onConflictDoUpdate({
        target: [
          networkDailyMetrics.clientId,
          networkDailyMetrics.network,
          networkDailyMetrics.accountId,
          networkDailyMetrics.date,
          networkDailyMetrics.campaignId,
        ],
        set: {
          campaignName: row.campaignName,
          impressions: Math.round(row.impressions),
          clicks: Math.round(row.clicks),
          spend: row.spend.toFixed(4),
          conversions: row.conversions.toFixed(2),
          syncedAt: new Date(),
        },
      });
    written += 1;
  }
  return written;
}

export async function syncClientNetworks(
  client: Pick<Client, "id" | "timezone">,
  days: number,
  backfill = false,
  only?: NetworkPlatform,
): Promise<{ written: number; errors: string[] }> {
  const accounts = await db
    .select()
    .from(networkAdAccounts)
    .where(and(eq(networkAdAccounts.clientId, client.id), eq(networkAdAccounts.status, "active")));
  const end = todayKey(client.timezone || "UTC");
  const start = shiftDateKey(end, -(days - 1));
  let written = 0;
  const errors: string[] = [];
  for (const account of accounts) {
    const network = account.network as NetworkPlatform;
    if (!(NETWORK_PLATFORMS as readonly string[]).includes(network)) continue;
    if (only && network !== only) continue;
    const token = account.accessTokenEncrypted ? decrypt(account.accessTokenEncrypted) : "";
    if (!token) {
      errors.push(`${network}: no token`);
      continue;
    }
    const [run] = await db
      .insert(syncRuns)
      .values({ clientId: client.id, kind: kind(network, backfill), status: "running" })
      .returning({ id: syncRuns.id });
    try {
      const rows = await pull(network, token, account.accountId, start, end);
      const n = await upsert(client.id, network, account.accountId, rows);
      written += n;
      await db
        .update(networkAdAccounts)
        .set({ lastSyncedAt: new Date(), lastError: null, updatedAt: new Date() })
        .where(eq(networkAdAccounts.id, account.id));
      await db
        .update(syncRuns)
        .set({ status: "success", finishedAt: new Date(), rowsWritten: n })
        .where(eq(syncRuns.id, run.id));
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      errors.push(`${network}: ${message}`);
      await db
        .update(networkAdAccounts)
        .set({ lastError: message.slice(0, 500), updatedAt: new Date() })
        .where(eq(networkAdAccounts.id, account.id));
      await db
        .update(syncRuns)
        .set({ status: "failed", finishedAt: new Date(), error: message.slice(0, 500) })
        .where(eq(syncRuns.id, run.id));
    }
  }
  return { written, errors };
}

/** Today's figures, when the newest account sync is older than 15 minutes. */
export async function refreshNetworksIfStale(client: Pick<Client, "id" | "timezone">): Promise<void> {
  const accounts = await db
    .select({ at: networkAdAccounts.lastSyncedAt })
    .from(networkAdAccounts)
    .where(and(eq(networkAdAccounts.clientId, client.id), eq(networkAdAccounts.status, "active")));
  if (accounts.length === 0) return;
  const newest = accounts.reduce<Date | null>((best, a) => {
    if (!a.at) return best;
    return !best || a.at > best ? a.at : best;
  }, null);
  if (newest && Date.now() - newest.getTime() < STALE_MS) return;
  await syncClientNetworks(client, 2, false);
}

export async function backfillClientNetworks(
  client: Pick<Client, "id" | "timezone">,
  days: number,
  only?: NetworkPlatform,
) {
  return syncClientNetworks(client, days, true, only);
}
