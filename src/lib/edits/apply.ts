import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import {
  adEdits,
  googleAdAccounts,
  metaAdAccounts,
  networkAdAccounts,
  tiktokAdAccounts,
  type Client,
} from "@/db/schema";
import { decrypt } from "@/lib/crypto";
import { getAccessToken } from "@/lib/google/oauth";
import { isNetworkPlatform, type AdPlatform } from "@/lib/platforms";
import { oauth1Authorization } from "@/lib/networks/oauth1";
import { editSummary, planEdits, type EditProposal } from "./plan";
import { loadEditCampaigns } from "./load";
import { buildEditRequest, type EditRequest } from "./writes";

const BUDGET_CAP = 1_000_000;

export async function editsFor(
  client: Pick<Client, "id" | "timezone" | "metaCurrency">,
  platform: AdPlatform,
  startKey: string,
  endKey: string,
): Promise<{ proposals: EditProposal[]; summary: string | null; currency: string }> {
  const campaigns = await loadEditCampaigns(client.id, platform, startKey, endKey);
  const currency = client.metaCurrency || "USD";
  const proposals = planEdits(platform, campaigns, currency);
  return { proposals, summary: editSummary(proposals), currency };
}

async function metaToken(clientId: string): Promise<string> {
  const [row] = await db
    .select({ token: metaAdAccounts.tokenEncrypted })
    .from(metaAdAccounts)
    .where(and(eq(metaAdAccounts.clientId, clientId), eq(metaAdAccounts.status, "active")))
    .limit(1);
  if (row?.token) return decrypt(row.token);
  const env = process.env.META_SYSTEM_USER_TOKEN;
  if (!env) throw new Error("No Meta token is stored for this client.");
  return env;
}

async function accessFor(
  clientId: string,
  platform: AdPlatform,
  accountId: string,
): Promise<{ token: string; headers: Record<string, string> }> {
  if (platform === "meta") return { token: await metaToken(clientId), headers: {} };
  if (platform === "google") {
    const [row] = await db
      .select()
      .from(googleAdAccounts)
      .where(and(eq(googleAdAccounts.clientId, clientId), eq(googleAdAccounts.customerId, accountId)));
    const refresh = row?.refreshTokenEncrypted
      ? decrypt(row.refreshTokenEncrypted)
      : undefined;
    const token = await getAccessToken(refresh);
    const headers: Record<string, string> = {};
    const dev = process.env.GOOGLE_ADS_DEVELOPER_TOKEN;
    if (dev) headers["developer-token"] = dev;
    const login = row?.loginCustomerId || process.env.GOOGLE_ADS_LOGIN_CUSTOMER_ID;
    if (login) headers["login-customer-id"] = login.replace(/-/g, "");
    return { token, headers };
  }
  if (platform === "tiktok") {
    const [row] = await db
      .select({ token: tiktokAdAccounts.accessTokenEncrypted })
      .from(tiktokAdAccounts)
      .where(and(eq(tiktokAdAccounts.clientId, clientId), eq(tiktokAdAccounts.advertiserId, accountId)));
    if (!row?.token) throw new Error("No TikTok token is stored for that advertiser.");
    return { token: decrypt(row.token), headers: {} };
  }
  const [row] = await db
    .select()
    .from(networkAdAccounts)
    .where(
      and(
        eq(networkAdAccounts.clientId, clientId),
        eq(networkAdAccounts.network, platform),
        eq(networkAdAccounts.accountId, accountId),
      ),
    );
  if (!row?.accessTokenEncrypted) throw new Error(`No ${platform} token is stored for that account.`);
  return { token: decrypt(row.accessTokenEncrypted), headers: {} };
}

function signX(req: EditRequest, packed: string): EditRequest {
  const creds = JSON.parse(packed) as { token: string; secret: string };
  const body = Object.fromEntries(new URLSearchParams(req.body));
  const signed = oauth1Authorization({
    method: req.method,
    url: req.url,
    consumerKey: process.env.X_ADS_CONSUMER_KEY ?? "",
    consumerSecret: process.env.X_ADS_CONSUMER_SECRET ?? "",
    token: creds.token,
    tokenSecret: creds.secret,
    body,
  });
  return { ...req, headers: { ...req.headers, Authorization: signed.authorization } };
}

export async function applyEdit(input: {
  client: Pick<Client, "id" | "timezone" | "metaCurrency">;
  platform: AdPlatform;
  proposalId: string;
  startKey: string;
  endKey: string;
  dailyBudget?: number;
}): Promise<{ ok: true } | { ok: false; error: string }> {
  const campaigns = await loadEditCampaigns(input.client.id, input.platform, input.startKey, input.endKey);
  const currency = input.client.metaCurrency || "USD";
  const proposal = planEdits(input.platform, campaigns, currency).find((p) => p.id === input.proposalId);
  if (!proposal) return { ok: false, error: "That recommendation is no longer current. Reload and read it again." };
  const campaign = campaigns.find((c) => c.campaignId === proposal.campaignId);

  if (proposal.kind !== "pause" && proposal.budgetFactor == null) {
    await db.insert(adEdits).values({
      clientId: input.client.id,
      platform: input.platform,
      campaignId: proposal.campaignId,
      kind: proposal.kind,
      proposalId: proposal.id,
      status: "noted",
      detail: { change: proposal.change },
    });
    return { ok: true };
  }

  if (proposal.kind !== "pause") {
    const amount = input.dailyBudget;
    if (amount == null || !Number.isFinite(amount) || amount <= 0 || amount > BUDGET_CAP) {
      return { ok: false, error: "Enter the new daily budget. It has to be greater than zero." };
    }
  }

  const accountId = campaign?.accountId ?? "";
  if (input.platform !== "meta" && !accountId) {
    return { ok: false, error: "This campaign is not tied to an ad account we can write to." };
  }

  try {
    const { token, headers } = await accessFor(input.client.id, input.platform, accountId);
    let req = buildEditRequest({
      platform: input.platform,
      campaignId: proposal.campaignId,
      accountId,
      accessToken: token,
      currency,
      command:
        proposal.kind === "pause"
          ? { type: "pause" }
          : { type: "daily_budget", amount: input.dailyBudget! },
    });
    if (input.platform === "x") req = signX(req, token);
    const res = await fetch(req.url, {
      method: req.method,
      headers: { ...req.headers, ...headers },
      body: req.body,
    });
    const text = await res.text();
    if (!res.ok) {
      await db.insert(adEdits).values({
        clientId: input.client.id,
        platform: input.platform,
        campaignId: proposal.campaignId,
        kind: proposal.kind,
        proposalId: proposal.id,
        status: "failed",
        error: text.slice(0, 500),
      });
      return { ok: false, error: "The ad platform refused the change. Nothing else was sent." };
    }
    await db.insert(adEdits).values({
      clientId: input.client.id,
      platform: input.platform,
      campaignId: proposal.campaignId,
      kind: proposal.kind,
      proposalId: proposal.id,
      status: "applied",
      detail: { change: proposal.change, dailyBudget: input.dailyBudget ?? null },
    });
    return { ok: true };
  } catch (err) {
    const message = err instanceof Error ? err.message : "The change could not be sent.";
    return { ok: false, error: message };
  }
}

export function isEditablePlatform(platform: string): platform is AdPlatform {
  return (
    platform === "meta" ||
    platform === "google" ||
    platform === "tiktok" ||
    isNetworkPlatform(platform as AdPlatform)
  );
}
