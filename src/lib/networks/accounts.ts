import { and, eq, inArray, ne } from "drizzle-orm";
import { db } from "@/db";
import { networkAdAccounts, type NetworkAdAccount } from "@/db/schema";
import { NETWORK_PLATFORMS, type NetworkPlatform } from "@/lib/platforms";

/** Live accounts. `removed` is the only status that means gone. */
export async function activeNetworkAccounts(clientId: string): Promise<NetworkAdAccount[]> {
  return db
    .select()
    .from(networkAdAccounts)
    .where(and(eq(networkAdAccounts.clientId, clientId), ne(networkAdAccounts.status, "removed")));
}

export async function connectedNetworkPlatforms(clientId: string): Promise<Record<NetworkPlatform, boolean>> {
  const rows = await activeNetworkAccounts(clientId).catch((err: unknown) => {
    console.error("[networks] account list unavailable:", err);
    return [] as NetworkAdAccount[];
  });
  const out = Object.fromEntries(NETWORK_PLATFORMS.map((p) => [p, false])) as Record<NetworkPlatform, boolean>;
  for (const row of rows) {
    if ((NETWORK_PLATFORMS as readonly string[]).includes(row.network)) {
      out[row.network as NetworkPlatform] = true;
    }
  }
  return out;
}

export async function networkAccountNames(
  clientIds: readonly string[],
): Promise<Map<string, Partial<Record<NetworkPlatform, Array<string | null>>>>> {
  const out = new Map<string, Partial<Record<NetworkPlatform, Array<string | null>>>>();
  if (clientIds.length === 0) return out;
  const rows = await db
    .select({
      clientId: networkAdAccounts.clientId,
      name: networkAdAccounts.accountName,
      id: networkAdAccounts.accountId,
      network: networkAdAccounts.network,
    })
    .from(networkAdAccounts)
    .where(
      and(inArray(networkAdAccounts.clientId, [...clientIds]), ne(networkAdAccounts.status, "removed")),
    );
  for (const row of rows) {
    if (!(NETWORK_PLATFORMS as readonly string[]).includes(row.network)) continue;
    const network = row.network as NetworkPlatform;
    const byNetwork = out.get(row.clientId) ?? {};
    const list = byNetwork[network] ?? [];
    list.push(row.name ?? row.id);
    byNetwork[network] = list;
    out.set(row.clientId, byNetwork);
  }
  return out;
}

export async function networkSyncTimes(clientId: string): Promise<Date[]> {
  const rows = await activeNetworkAccounts(clientId).catch(() => []);
  return rows.map((r) => r.lastSyncedAt).filter((d): d is Date => d instanceof Date);
}

/** First currency seen per client per network. Missing table returns an empty map. */
export async function networkCurrencies(
  clientIds: readonly string[],
): Promise<Map<string, Map<string, string>>> {
  const out = new Map<string, Map<string, string>>();
  if (clientIds.length === 0) return out;
  const rows = await db
    .select({
      clientId: networkAdAccounts.clientId,
      network: networkAdAccounts.network,
      currency: networkAdAccounts.currency,
    })
    .from(networkAdAccounts)
    .where(and(inArray(networkAdAccounts.clientId, [...clientIds]), ne(networkAdAccounts.status, "removed")))
    .catch(() => []);
  for (const row of rows) {
    if (!row.currency) continue;
    const map = out.get(row.clientId) ?? new Map<string, string>();
    if (!map.has(row.network)) map.set(row.network, row.currency);
    out.set(row.clientId, map);
  }
  return out;
}

export async function networkCurrency(clientId: string, network: NetworkPlatform): Promise<{
  currency: string | null;
  lastSynced: Date | null;
}> {
  const rows = (await activeNetworkAccounts(clientId).catch(() => [])).filter((r) => r.network === network);
  let lastSynced: Date | null = null;
  for (const r of rows) {
    if (r.lastSyncedAt && (!lastSynced || r.lastSyncedAt > lastSynced)) lastSynced = r.lastSyncedAt;
  }
  return { currency: rows[0]?.currency ?? null, lastSynced };
}
