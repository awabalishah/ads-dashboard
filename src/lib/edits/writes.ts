import type { AdPlatform } from "@/lib/platforms";
import { isNetworkPlatform } from "@/lib/platforms";

/**
 * The HTTP call that applies one confirmed edit. Built here so the shape can
 * be tested without sending it. `executeEdit` is what actually fetches.
 */
export interface EditRequest {
  url: string;
  method: "POST" | "PUT" | "PATCH";
  headers: Record<string, string>;
  body: string;
}

export type EditCommand =
  | { type: "pause" }
  | { type: "daily_budget"; amount: number };

const json = (value: unknown) => JSON.stringify(value);

export function buildEditRequest(input: {
  platform: AdPlatform;
  campaignId: string;
  accountId: string;
  accessToken: string;
  command: EditCommand;
  currency?: string;
  /** Meta graph version, already including the leading `v`. */
  metaVersion?: string;
  /** Google Ads API version path segment, e.g. `v25`. */
  googleVersion?: string;
}): EditRequest {
  const { platform, campaignId, accountId, accessToken, command } = input;
  const auth = { Authorization: `Bearer ${accessToken}` };

  if (platform === "meta") {
    const version = input.metaVersion ?? "v25.0";
    const params = new URLSearchParams({ access_token: accessToken });
    if (command.type === "pause") params.set("status", "PAUSED");
    else params.set("daily_budget", String(Math.round(command.amount * 100)));
    return {
      url: `https://graph.facebook.com/${version}/${encodeURIComponent(campaignId)}`,
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: params.toString(),
    };
  }

  if (platform === "google") {
    const version = input.googleVersion ?? "v25";
    const customer = accountId.replace(/-/g, "");
    const resource = `customers/${customer}/campaigns/${campaignId}`;
    if (command.type === "daily_budget") {
      throw new Error("Change this budget in Google Ads. Pausing from here is supported.");
    }
    const update = { resourceName: resource, status: "PAUSED" };
    return {
      url: `https://googleads.googleapis.com/${version}/customers/${customer}/campaigns:mutate`,
      method: "POST",
      headers: { ...auth, "Content-Type": "application/json" },
      body: json({
        operations: [{ update, updateMask: "status" }],
      }),
    };
  }

  if (platform === "tiktok") {
    if (command.type === "daily_budget") {
      throw new Error("Change this budget in TikTok Ads Manager. Pausing from here is supported.");
    }
    return {
      url: "https://business-api.tiktok.com/open_api/v1.3/campaign/status/update/",
      method: "POST",
      headers: { "Access-Token": accessToken, "Content-Type": "application/json" },
      body: json({
        advertiser_id: accountId,
        campaign_ids: [campaignId],
        operation_status: "DISABLE",
      }),
    };
  }

  if (!isNetworkPlatform(platform)) {
    throw new Error(`No edit is defined for ${platform}.`);
  }

  if (platform === "linkedin") {
    const patch =
      command.type === "pause"
        ? { status: "PAUSED" }
        : { dailyBudget: { amount: String(command.amount), currencyCode: input.currency || "USD" } };
    return {
      url: `https://api.linkedin.com/rest/adCampaigns/${encodeURIComponent(campaignId)}`,
      method: "POST",
      headers: {
        ...auth,
        "Content-Type": "application/json",
        "X-RestLi-Method": "PARTIAL_UPDATE",
        "LinkedIn-Version": "202511",
      },
      body: json({ patch: { $set: patch } }),
    };
  }

  if (platform === "snapchat") {
    const campaign =
      command.type === "pause"
        ? { id: campaignId, ad_account_id: accountId, status: "PAUSED" }
        : { id: campaignId, ad_account_id: accountId, daily_budget_micro: Math.round(command.amount * 1_000_000) };
    return {
      url: "https://adsapi.snapchat.com/v1/campaigns",
      method: "PUT",
      headers: { ...auth, "Content-Type": "application/json" },
      body: json({ campaigns: [campaign] }),
    };
  }

  if (platform === "pinterest") {
    const campaign =
      command.type === "pause"
        ? { id: campaignId, status: "PAUSED" }
        : { id: campaignId, daily_spend_cap: Math.round(command.amount * 1_000_000) };
    return {
      url: `https://api.pinterest.com/v5/ad_accounts/${encodeURIComponent(accountId)}/campaigns`,
      method: "PATCH",
      headers: { ...auth, "Content-Type": "application/json" },
      body: json([campaign]),
    };
  }

  if (platform === "reddit") {
    const data =
      command.type === "pause"
        ? { configured_status: "PAUSED" }
        : { goal_value: Math.round(command.amount * 1_000_000) };
    return {
      url: `https://ads-api.reddit.com/api/v3/campaigns/${encodeURIComponent(campaignId)}`,
      method: "PATCH",
      headers: { ...auth, "Content-Type": "application/json" },
      body: json({ data }),
    };
  }

  const params = new URLSearchParams();
  if (command.type === "pause") params.set("entity_status", "PAUSED");
  else params.set("daily_budget_amount_local_micro", String(Math.round(command.amount * 1_000_000)));
  return {
    url: `https://ads-api.x.com/12/accounts/${encodeURIComponent(accountId)}/campaigns/${encodeURIComponent(campaignId)}`,
    method: "PUT",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: params.toString(),
  };
}
